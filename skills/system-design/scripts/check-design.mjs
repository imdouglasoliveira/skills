#!/usr/bin/env node
// Completeness checker for a SYSTEM-DESIGN.md. It proves the document is complete (number, label, requirement,
// coverage, trigger, failure row), not that the architecture is good. Warnings never change the exit code.
// No network, no writes, only node: modules.
//
// Usage: node check-design.mjs <SYSTEM-DESIGN.md> [--json]
// Exit: 0 no findings, 1 findings, 2 file missing, unreadable, empty, no recognized table or no requirement rows.

import { readFileSync } from "node:fs";

const SECTIONS = {
  1: "1. Context",
  2: "2. Requirements",
  3: "3. Estimates",
  4: "4. Components",
  5: "5. Decisions",
  6: "6. Failure modes",
  7: "7. Trust boundaries",
  8: "8. Operations and rollback",
  9: "9. Left out",
  10: "10. Open questions",
};

const TABLES = {
  requirements: { section: "2", headers: ["ID", "Type", "Requirement", "Number", "Unit", "Label", "Need"] },
  estimates: { section: "3", headers: ["Quantity", "Value", "Unit", "Label", "Source"] },
  components: { section: "4", headers: ["Component", "Kind", "Requirement IDs", "Existing", "Notes"] },
  decisions: { section: "5", headers: ["ID", "Decision", "Requirement IDs", "Gets worse", "Revisit when"] },
  failures: { section: "6", headers: ["Dependency", "Detection", "Impact", "Mitigation", "Recovery"] },
  boundaries: { section: "7", headers: ["Boundary", "What can go wrong", "Control"] },
  leftOut: { section: "9", headers: ["Item", "Why not now", "Add when"] },
};

const TYPES = ["functional", "nonfunctional"];
const LABELS = ["target", "estimated", "measured", "assumed"];
const NEEDS = ["now", "soon", "nice", "speculative"];
const KINDS = ["internal", "external"];
const EXISTING = ["yes", "no"];
const NUMBER_RE = /^[0-9]+(\.[0-9]+)?$/;

function fail(message) {
  process.stderr.write(`check-design: error: ${message}\n`);
  process.exit(2);
}

function readDocument(file) {
  let raw;
  try {
    raw = readFileSync(file, "utf8");
  } catch (err) {
    if (err && err.code === "ENOENT") fail(`file not found: ${file}`);
    fail(`cannot read ${file}: ${err && err.code ? err.code : "unknown error"}`);
  }
  const text = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  if (text.trim() === "") fail(`file is empty: ${file}`);
  return text;
}

// A cell that is empty or only a mark counts as empty.
function isEmptyCell(value) {
  const v = value.trim();
  if (v === "") return true;
  if (/^(TODO|TBD)$/i.test(v)) return true;
  if (/^<.*>$/.test(v) || /^\[.*\]$/.test(v)) return true;
  return v.includes("<...>") || v.includes("[...]");
}

function splitRow(line) {
  let body = line.trim();
  body = body.replace(/^\|/, "");
  const cells = [];
  let current = "";
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch === "\\" && body[i + 1] === "|") {
      current += "|";
      i += 1;
    } else if (ch === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim() !== "") cells.push(current.trim());
  return cells;
}

function isSeparator(cells) {
  return cells.length > 0 && cells.every((c) => /^:?-+:?$/.test(c));
}

// Splits the text into H2 sections, ignoring headings inside code fences.
function parseSections(text) {
  const sections = new Map();
  let current = null;
  let fence = false;
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    // [^\n] (not .) keeps a trailing \r in the group so trimEnd drops it, as the old lazy \s* did.
    const heading = !fence && /^## ([^\n]*)$/.exec(line);
    if (heading) {
      const name = heading[1].trimEnd();
      current = { name, lines: [] };
      if (!sections.has(name)) sections.set(name, current);
      continue;
    }
    if (current) current.lines.push(line);
  }
  return sections;
}

// Returns the rows (as objects keyed by header) of the table with exactly these headers, or null.
function findTable(lines, headers) {
  let fence = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*```/.test(lines[i])) fence = !fence;
    if (fence || !lines[i].trim().startsWith("|")) continue;
    const head = splitRow(lines[i]);
    if (head.length !== headers.length || !head.every((h, k) => h === headers[k])) continue;
    if (!lines[i + 1] || !isSeparator(splitRow(lines[i + 1]))) continue;
    const rows = [];
    for (let j = i + 2; j < lines.length && lines[j].trim().startsWith("|"); j += 1) {
      const cells = splitRow(lines[j]);
      const row = {};
      headers.forEach((h, k) => {
        row[h] = cells[k] === undefined ? "" : cells[k];
      });
      rows.push(row);
    }
    return rows;
  }
  return null;
}

function hasMermaid(lines) {
  return lines.some((l) => /^\s*```mermaid\b/.test(l));
}

function splitIds(value) {
  if (isEmptyCell(value)) return [];
  return value.split(",").map((s) => s.trim()).filter((s) => s !== "");
}

const norm = (s) => s.trim().toLowerCase();

function rowId(row, key, index) {
  return isEmptyCell(row[key]) && row[key].trim() === "" ? `row ${index + 1}` : row[key].trim();
}

function check(text) {
  const findings = [];
  const warnings = [];
  const add = (code, section, id, message) => findings.push({ code, section, id, message });
  const sections = parseSections(text);
  const found = {};
  let recognized = 0;

  for (const [num, name] of Object.entries(SECTIONS)) {
    if (!sections.has(name)) add("SD-06", num, "-", `section "## ${name}" is missing`);
  }

  for (const [key, def] of Object.entries(TABLES)) {
    const section = sections.get(SECTIONS[def.section]);
    if (!section) {
      found[key] = null;
      continue;
    }
    found[key] = findTable(section.lines, def.headers);
    if (found[key]) recognized += 1;
    else add("SD-06", def.section, "-", `no table with headers | ${def.headers.join(" | ")} | in "## ${SECTIONS[def.section]}"`);
  }

  if (recognized === 0) fail("no recognized table: headers must match the template exactly");
  if (found.requirements && found.requirements.length === 0) fail("no requirement rows: the table in section 2 has no data row");

  const requirements = found.requirements || [];
  const components = found.components || [];

  // Requirements: SD-01, SD-02, SD-06, SD-08
  const needById = new Map();
  const seenReq = new Set();
  requirements.forEach((row, index) => {
    const id = rowId(row, "ID", index);
    const idEmpty = isEmptyCell(row.ID);
    const type = row.Type.trim();
    if (!TYPES.includes(type)) add("SD-06", "2", id, `Type "${row.Type}" is outside ${TYPES.join(", ")}`);
    if (!NEEDS.includes(row.Need.trim())) add("SD-06", "2", id, `Need "${row.Need}" is outside ${NEEDS.join(", ")}`);
    if (!LABELS.includes(row.Label.trim())) add("SD-02", "2", id, `Label "${row.Label}" is outside ${LABELS.join(", ")}`);
    // Only a `functional` row may go without a number; a mark or unknown Type is treated as nonfunctional.
    if (type !== "functional") {
      if (!NUMBER_RE.test(row.Number.trim())) add("SD-01", "2", id, `Number "${row.Number}" is not a plain decimal (no separator, %, range or <=)`);
      if (isEmptyCell(row.Unit)) add("SD-01", "2", id, "Unit is empty");
    }
    if (!idEmpty) {
      if (seenReq.has(id)) add("SD-08", "2", id, `requirement ID "${id}" is repeated`);
      seenReq.add(id);
      needById.set(id, row.Need.trim());
    }
  });

  // Estimates: SD-02
  (found.estimates || []).forEach((row, index) => {
    if (!LABELS.includes(row.Label.trim())) {
      add("SD-02", "3", rowId(row, "Quantity", index), `Label "${row.Label}" is outside ${LABELS.join(", ")}`);
    }
  });

  // Components: SD-03, SD-06
  components.forEach((row, index) => {
    const id = rowId(row, "Component", index);
    if (!KINDS.includes(row.Kind.trim())) add("SD-06", "4", id, `Kind "${row.Kind}" is outside ${KINDS.join(", ")}`);
    if (!EXISTING.includes(row.Existing.trim())) add("SD-06", "4", id, `Existing "${row.Existing}" is outside ${EXISTING.join(", ")}`);
    const ids = splitIds(row["Requirement IDs"]);
    if (ids.length === 0) {
      add("SD-03", "4", id, "component has no Requirement IDs");
      return;
    }
    const unknown = ids.filter((r) => !needById.has(r));
    if (unknown.length > 0) {
      add("SD-03", "4", id, `Requirement IDs not found in section 2: ${unknown.join(", ")}`);
      return;
    }
    if (ids.every((r) => needById.get(r) === "speculative")) {
      add("SD-03", "4", id, "component cites only speculative requirements");
    }
  });

  // Decisions: SD-04, SD-08
  const seenDec = new Set();
  (found.decisions || []).forEach((row, index) => {
    const id = rowId(row, "ID", index);
    if (isEmptyCell(row["Gets worse"])) add("SD-04", "5", id, "Gets worse is empty");
    if (isEmptyCell(row["Revisit when"])) add("SD-04", "5", id, "Revisit when is empty");
    else if (!/[0-9]/.test(row["Revisit when"])) add("SD-04", "5", id, "Revisit when has no number (a concrete trigger needs one)");
    if (!isEmptyCell(row.ID)) {
      if (seenDec.has(id)) add("SD-08", "5", id, `decision ID "${id}" is repeated`);
      seenDec.add(id);
    }
  });

  // Requirements without an owner: SD-09. Without one of the two tables, SD-06 already names the cause.
  if (found.components && found.decisions) {
    const covered = new Set([...found.components, ...found.decisions].flatMap((row) => splitIds(row["Requirement IDs"])));
    for (const [id, need] of needById) {
      if (need === "now" && !covered.has(id)) {
        add("SD-09", "2", id, 'no component or decision covers this "now" requirement: cite it in section 4 or 5, or change its Need');
      }
    }
  }

  // Failure rows: SD-05 (external, finding) and SD-10 (internal, warning)
  if (components.length > 0) {
    const failures = found.failures || [];
    components.forEach((row, index) => {
      const kind = row.Kind.trim();
      const id = rowId(row, "Component", index);
      const match = failures.find((f) => norm(f.Dependency) === norm(row.Component));
      if (kind === "internal" && found.failures && !isEmptyCell(row.Component)) {
        if (!match || TABLES.failures.headers.some((h) => isEmptyCell(match[h]))) {
          warnings.push({
            code: "SD-10",
            section: "6",
            id,
            message: 'internal component has no complete row in section 6: say how it fails, even if the answer is "restart it"',
          });
        }
      }
      if (kind !== "external") return;
      if (!match) {
        add("SD-05", "6", id, "external component has no row in section 6");
        return;
      }
      const empty = TABLES.failures.headers.filter((h) => isEmptyCell(match[h]));
      if (empty.length > 0) add("SD-05", "6", id, `failure row has empty column(s): ${empty.join(", ")}`);
    });
  }

  // Diagram: SD-07
  const section4 = sections.get(SECTIONS[4]);
  if (section4 && !hasMermaid(section4.lines)) add("SD-07", "4", "-", "section 4 has no mermaid block");

  return { requirements: requirements.length, components: components.length, findings, warnings };
}

function main(argv) {
  const args = argv.slice(2);
  const json = args.includes("--json");
  const rest = args.filter((a) => a !== "--json");
  const unknownFlag = rest.find((a) => a.startsWith("--"));
  if (unknownFlag) fail(`unknown flag ${unknownFlag}. Usage: node check-design.mjs <SYSTEM-DESIGN.md> [--json]`);
  if (rest.length !== 1) fail("expected one file. Usage: node check-design.mjs <SYSTEM-DESIGN.md> [--json]");

  const result = check(readDocument(rest[0]));
  if (json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    const line = (f) => `${f.code} ${f.section} ${f.id}: ${f.message}`;
    const lines = [...result.findings.map(line), ...result.warnings.map((w) => `WARN ${line(w)}`)];
    const warned = result.warnings.length > 0 ? `, ${result.warnings.length} warnings` : "";
    lines.push(`check-design: ${result.requirements} requirements, ${result.components} components, ${result.findings.length} findings${warned}`);
    process.stdout.write(`${lines.join("\n")}\n`);
  }
  process.exit(result.findings.length === 0 ? 0 : 1);
}

main(process.argv);
