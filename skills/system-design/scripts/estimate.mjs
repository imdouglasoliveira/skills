#!/usr/bin/env node
// Back-of-envelope calculator: volume by default, availability when the first argument is `availability`.
// Exact rational arithmetic on BigInt; no floating point anywhere. Rounding happens only when a value is displayed.
// Reads flags, prints to stdout/stderr. No network, no file writes.

const SCHEMA = "system-design.estimate.v1";
const AVAILABILITY_SCHEMA = "system-design.availability.v1";
const SECONDS_PER_DAY = 86400n;
const MINUTES_PER_DAY = 1440n;
const LABELS = ["target", "estimated", "measured", "assumed"];
const UNITS = ["B", "KB", "MB", "GB", "TB", "PB", "EB", "ZB", "YB"];

// name -> [kind, example]
const FLAGS = {
  "writes-per-day": ["number", "--writes-per-day 100000000"],
  "read-write-ratio": ["number", "--read-write-ratio 10"],
  "bytes-per-record": ["number", "--bytes-per-record 100"],
  years: ["number", "--years 10"],
  "days-per-year": ["number", "--days-per-year 365"],
  replicas: ["integer", "--replicas 3"],
  "response-bytes": ["number", "--response-bytes 100"],
  alphabet: ["alphabet", "--alphabet 62"],
  "peak-factor": ["number", "--peak-factor 3"],
  "peak-source": ["source", "--peak-source measured"],
  label: ["label", "--label bytes-per-record=measured"],
  lang: ["lang", "--lang pt"],
};
const REQUIRED = ["writes-per-day", "read-write-ratio", "bytes-per-record", "years"];
const LABELABLE = [
  "writes-per-day", "read-write-ratio", "bytes-per-record", "years",
  "days-per-year", "replicas", "response-bytes", "alphabet", "peak-factor",
];

const AVAILABILITY_FLAGS = {
  component: "availability --component api=99.5x2 --component store=99.95",
  target: "availability --component api=99.5 --target 99.9",
  "period-days": "availability --component api=99.5 --period-days 30",
  label: "availability --component api=99.5 --label api=measured",
  lang: "availability --component api=99.5 --lang pt",
};

class UsageError extends Error {}

function fail(message, example) {
  throw new UsageError(`error: ${message}. Example: ${example}`);
}

// ---- rationals: { n, d } with d > 0, always reduced ----

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

function rat(n, d = 1n) {
  const g = gcd(n < 0n ? -n : n, d) || 1n;
  return { n: n / g, d: d / g };
}

const mul = (a, b) => rat(a.n * b.n, a.d * b.d);
const div = (a, b) => rat(a.n * b.d, a.d * b.n);
const cmp = (a, b) => {
  const x = a.n * b.d;
  const y = b.n * a.d;
  return x < y ? -1 : x > y ? 1 : 0;
};
const ceil = (a) => rat((a.n + a.d - 1n) / a.d);
const exact = (a) => `${a.n}/${a.d}`;

// Larger numbers make the exact arithmetic take seconds; 10^30 has 31 digits.
const MAX_DIGITS = 100;
// Copies multiply the digits of the exact fraction; past this the output is unreadable and the run takes minutes.
const MAX_FRACTION_DIGITS = 1000;

function parseDecimal(text) {
  const m = /^([0-9]+)(?:\.([0-9]+))?$/.exec(text);
  if (!m) return null;
  const frac = m[2] || "";
  return { value: rat(BigInt(m[1] + frac), 10n ** BigInt(frac.length)), decimals: frac.length };
}

// Round half up to `decimals` places; returns the digits as a string with a point.
function roundDigits(a, decimals) {
  const scale = 10n ** BigInt(decimals);
  const q = (2n * a.n * scale + a.d) / (2n * a.d);
  const s = q.toString().padStart(decimals + 1, "0");
  const int = decimals ? s.slice(0, -decimals) : s;
  return { int, frac: decimals ? s.slice(-decimals) : "" };
}

function fmt(a, decimals, lang) {
  const { int, frac } = roundDigits(a, decimals);
  const group = lang === "pt" ? "." : ",";
  const point = lang === "pt" ? "," : ".";
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return frac ? `${grouped}${point}${frac}` : grouped;
}

const count = (a, lang) => fmt(a, 0, lang);
const rate = (a, lang) => fmt(a, 1, lang);

// Largest decimal unit that keeps the value >= 1; YB is the ceiling.
function size(bytes, lang, suffix = "") {
  let i = 0;
  while (i < UNITS.length - 1 && cmp(bytes, rat(1000n ** BigInt(i + 1))) >= 0) i += 1;
  const value = div(bytes, rat(1000n ** BigInt(i)));
  return `${fmt(value, 1, lang)} ${UNITS[i]}${suffix}`;
}

// ---- arguments ----

// Yields [name, value] in the order given; --json comes as ["json", true].
function* readFlags(argv, flags, example) {
  const exampleOf = (name) => (Array.isArray(flags[name]) ? flags[name][1] : flags[name]);
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    let token = argv[i];
    if (!token.startsWith("--")) {
      fail(`unexpected argument "${token}"`, example);
    }
    let value;
    const eq = token.indexOf("=");
    if (eq > 0) {
      value = token.slice(eq + 1);
      token = token.slice(0, eq);
    }
    const name = token.slice(2);
    if (name === "json") {
      if (value !== undefined) fail("--json takes no value", "--json");
      if (json) fail("--json given more than once", "--json");
      json = true;
      yield [name, true];
      continue;
    }
    if (!Object.hasOwn(flags, name)) {
      const valid = [...Object.keys(flags), "json"].map((f) => `--${f}`).join(", ");
      fail(`unknown flag ${token}. Valid flags: ${valid}`, example);
    }
    if (value === undefined) {
      if (i + 1 >= argv.length) fail(`${token} needs a value`, exampleOf(name));
      i += 1;
      value = argv[i];
    }
    yield [name, value];
  }
}

function parseArgs(argv) {
  const seen = new Map();
  const labels = new Map();
  let json = false;
  for (const [name, value] of readFlags(argv, FLAGS, FLAGS.years[1])) {
    if (name === "json") {
      json = true;
      continue;
    }
    const example = FLAGS[name][1];
    if (name === "label") {
      const m = /^([a-z-]+)=([a-z]+)$/.exec(value);
      if (!m || !LABELABLE.includes(m[1]) || !LABELS.includes(m[2])) {
        fail(`--label must be <input>=<${LABELS.join("|")}> with a known input, got "${value}"`, example);
      }
      if (labels.has(m[1])) fail(`--label for ${m[1]} given more than once`, example);
      labels.set(m[1], m[2]);
      continue;
    }
    if (seen.has(name)) fail(`--${name} given more than once`, example);
    seen.set(name, value);
  }

  const inputs = {};
  for (const [name, text] of seen) {
    const [kind, example] = FLAGS[name];
    if (kind === "lang") {
      if (text !== "en" && text !== "pt") fail(`--lang must be en or pt, got "${text}"`, example);
    } else if (kind === "source") {
      if (text !== "measured" && text !== "assumed") {
        fail(`--peak-source must be measured or assumed, got "${text}"`, example);
      }
    } else {
      const digits = text.replace(".", "");
      if (/^[0-9]+$/.test(digits) && digits.length > MAX_DIGITS) {
        fail(`--${name} must have at most ${MAX_DIGITS} digits, got ${digits.length}`, example);
      }
      const parsed = parseDecimal(text);
      if (!parsed || parsed.value.n === 0n) {
        fail(`--${name} must be a positive number, got "${text}"`, example);
      }
      if ((kind === "integer" || kind === "alphabet") && parsed.value.d !== 1n) {
        fail(`--${name} must be a whole number, got "${text}"`, example);
      }
      if (kind === "alphabet" && (parsed.value.n < 2n || parsed.value.n > 256n)) {
        fail(`--alphabet must be between 2 and 256, got "${text}"`, example);
      }
      inputs[name] = parsed;
    }
  }
  for (const name of REQUIRED) {
    if (!seen.has(name)) fail(`--${name} is required`, FLAGS[name][1]);
  }
  if (seen.has("peak-source") && !seen.has("peak-factor")) {
    fail("--peak-source needs --peak-factor", "--peak-factor 3 --peak-source measured");
  }
  inputs["days-per-year"] ||= parseDecimal("365");
  inputs.replicas ||= parseDecimal("1");
  inputs["response-bytes"] ||= inputs["bytes-per-record"];

  const labelOf = {};
  for (const name of LABELABLE) {
    labelOf[name] = labels.get(name) || "assumed";
  }
  if (seen.has("peak-factor")) {
    labelOf["peak-factor"] = seen.get("peak-source") || labels.get("peak-factor") || "assumed";
  }
  const peakUnsourced = seen.has("peak-factor") && !seen.has("peak-source") && !labels.has("peak-factor");
  return { inputs, labelOf, json, lang: seen.get("lang") || "en", peakUnsourced, hasAlphabet: seen.has("alphabet") };
}

// ---- calculation ----

function compute(inputs, hasAlphabet) {
  const v = (name) => inputs[name].value;
  const writesPerSecond = div(v("writes-per-day"), rat(SECONDS_PER_DAY));
  const readsPerSecond = mul(writesPerSecond, v("read-write-ratio"));
  const records = ceil(mul(mul(v("writes-per-day"), v("days-per-year")), v("years")));
  const storageOneCopy = mul(records, v("bytes-per-record"));
  const storageAllCopies = mul(storageOneCopy, v("replicas"));
  const ingress = mul(writesPerSecond, v("bytes-per-record"));
  const egress = mul(readsPerSecond, v("response-bytes"));
  const out = { writesPerSecond, readsPerSecond, records, storageOneCopy, storageAllCopies, ingress, egress };
  if (inputs["peak-factor"]) {
    out.peakWritesPerSecond = mul(writesPerSecond, v("peak-factor"));
    out.peakReadsPerSecond = mul(readsPerSecond, v("peak-factor"));
  }
  if (hasAlphabet) {
    const base = v("alphabet");
    let length = 0;
    let power = rat(1n);
    let previous = rat(1n);
    while (length < 1 || cmp(power, records) < 0) {
      previous = power;
      power = mul(power, base);
      length += 1;
    }
    out.code = { base, length, power, previous };
  }
  return out;
}

// ---- text ----

const TEXT = {
  en: {
    title: "System design estimate",
    inputs: "Inputs:",
    results: "Results:",
    notIncludedTitle: "Not included in storage:",
    assumptionsTitle: "Assumptions:",
    notIncluded: [
      "application code and static data",
      "indexes",
      "metadata and per-record overhead",
      "backups",
      "growth beyond the stated years",
    ],
    peakNone: "peak: not computed (no factor given)",
    peakWarn: "warning: the peak factor is assumed; replace it with a measured value when one exists",
    perDay: "per day",
    writesPerS: "writes/s",
    readsPerS: "reads/s",
    records: "records",
    bytes: "bytes",
    rows: {
      writesPerSecond: "writes per second",
      readsPerSecond: "reads per second",
      records: "records",
      storageOneCopy: "storage, one copy",
      storageAllCopies: "storage, all copies",
      ingress: "ingress",
      egress: "egress",
      peakWritesPerSecond: "peak writes per second",
      peakReadsPerSecond: "peak reads per second",
    },
    exactBytes: "exact bytes",
    codeHead: (b, n) => `code length (base ${b}): ${n} characters`,
    notEnough: (n, p, r) => `${n} characters are not enough: ${p} < ${r} records`,
    enough: (n, p) => `${n} characters suffice: ${p}`,
  },
  pt: {
    title: "Estimativa de volumetria",
    inputs: "Entradas:",
    results: "Resultados:",
    notIncludedTitle: "Nao incluido no armazenamento:",
    assumptionsTitle: "Premissas:",
    notIncluded: [
      "codigo da aplicacao e dados estaticos",
      "indices",
      "metadados e custo por registro",
      "copias de seguranca",
      "crescimento alem dos anos informados",
    ],
    peakNone: "pico: nao calculado (nenhum fator informado)",
    peakWarn: "aviso: o fator de pico e suposto; troque por um valor medido quando houver",
    perDay: "por dia",
    writesPerS: "escritas/s",
    readsPerS: "leituras/s",
    records: "registros",
    bytes: "bytes",
    rows: {
      writesPerSecond: "escritas por segundo",
      readsPerSecond: "leituras por segundo",
      records: "registros",
      storageOneCopy: "armazenamento, uma copia",
      storageAllCopies: "armazenamento, todas as copias",
      ingress: "entrada",
      egress: "saida",
      peakWritesPerSecond: "escritas por segundo no pico",
      peakReadsPerSecond: "leituras por segundo no pico",
    },
    exactBytes: "bytes exatos",
    codeHead: (b, n) => `tamanho do codigo (base ${b}): ${n} caracteres`,
    notEnough: (n, p, r) => `${n} caracteres nao bastam: ${p} < ${r} registros`,
    enough: (n, p) => `${n} caracteres bastam: ${p}`,
  },
};

const plain = (a) => (a.d === 1n ? a.n.toString() : exact(a));

// A nonzero value that shows as 0.0 must say so, with the exact fraction beside it.
function roundedToZero(a, decimals) {
  const { int, frac } = roundDigits(a, decimals);
  return a.n !== 0n && /^0*$/.test(int + frac);
}

function displayOf(key, value, lang) {
  if (key === "records") return count(value, lang);
  const sized = key.startsWith("storage") || key === "ingress" || key === "egress";
  const shown = sized ? size(value, lang, key.startsWith("storage") ? "" : "/s") : rate(value, lang);
  return roundedToZero(value, 1) ? `${shown} (rounded; exact: ${exact(value)})` : shown;
}

function buildResults(inputs, calc, lang) {
  const results = {};
  for (const key of Object.keys(calc)) {
    if (key === "code") continue;
    results[key] = { display: displayOf(key, calc[key], lang), exact: exact(calc[key]) };
  }
  if (calc.code) {
    const { base, length, power, previous } = calc.code;
    results.codeLength = {
      display: count(rat(BigInt(length)), lang),
      exact: `${length}/1`,
      base: count(base, lang),
      power: { display: count(power, lang), exact: exact(power) },
    };
    // previousPower is absent when the minimum length is 1: nothing shorter exists.
    if (length > 1) {
      results.codeLength.previousPower = { display: count(previous, lang), exact: exact(previous) };
    }
  }
  return results;
}

function inputRows(parsed) {
  return LABELABLE.filter((name) => parsed.inputs[name] && (name !== "alphabet" || parsed.hasAlphabet)).map((name) => ({
    name,
    value: parsed.inputs[name],
    label: parsed.labelOf[name],
  }));
}

function renderText(parsed, calc) {
  const t = TEXT[parsed.lang];
  const lang = parsed.lang;
  const r = buildResults(parsed.inputs, calc, lang);
  const v = (name) => plain(parsed.inputs[name].value);
  const lines = [t.title, "", t.inputs];
  for (const row of inputRows(parsed)) {
    lines.push(`  ${row.name}: ${fmt(row.value.value, row.value.decimals, lang)} [${row.label}]`);
  }
  lines.push("", t.results);
  const conta = {
    writesPerSecond: () => `${v("writes-per-day")} ${t.perDay} / ${SECONDS_PER_DAY} s`,
    readsPerSecond: () => `${plain(calc.writesPerSecond)} ${t.writesPerS} x ${v("read-write-ratio")}`,
    records: () => `${v("writes-per-day")} ${t.perDay} x ${v("days-per-year")} x ${v("years")}`,
    storageOneCopy: () => `${plain(calc.records)} ${t.records} x ${v("bytes-per-record")} ${t.bytes}`,
    storageAllCopies: () => `${plain(calc.storageOneCopy)} ${t.bytes} x ${v("replicas")}`,
    ingress: () => `${plain(calc.writesPerSecond)} ${t.writesPerS} x ${v("bytes-per-record")} ${t.bytes}`,
    egress: () => `${plain(calc.readsPerSecond)} ${t.readsPerS} x ${v("response-bytes")} ${t.bytes}`,
    peakWritesPerSecond: () => `${plain(calc.writesPerSecond)} x ${v("peak-factor")}`,
    peakReadsPerSecond: () => `${plain(calc.readsPerSecond)} x ${v("peak-factor")}`,
  };
  for (const key of Object.keys(calc)) {
    if (key === "code") continue;
    lines.push(`  ${t.rows[key]}: ${r[key].display} (= ${conta[key]()})`);
    if (key === "storageOneCopy" || key === "storageAllCopies") {
      lines.push(`    ${t.exactBytes}: ${count(calc[key], lang)}`);
    }
  }
  if (!calc.peakWritesPerSecond) lines.push(`  ${t.peakNone}`);
  if (calc.code) {
    const c = calc.code;
    const b = c.base.n;
    lines.push(`  ${t.codeHead(b, c.length)}`);
    // With a minimum of 1 character there is no shorter code to rule out.
    if (c.length > 1) {
      lines.push(`    ${t.notEnough(c.length - 1, `${b}^${c.length - 1} = ${count(c.previous, lang)}`, count(calc.records, lang))}`);
    }
    lines.push(`    ${t.enough(c.length, `${b}^${c.length} = ${count(c.power, lang)}`)}`);
  }
  if (parsed.peakUnsourced) lines.push("", t.peakWarn);
  lines.push("", t.notIncludedTitle);
  for (const item of t.notIncluded) lines.push(`  - ${item}`);
  lines.push("", t.assumptionsTitle);
  for (const row of inputRows(parsed)) {
    lines.push(`  - ${row.name} = ${fmt(row.value.value, row.value.decimals, lang)} [${row.label}]`);
  }
  return `${lines.join("\n")}\n`;
}

function renderJson(parsed, calc) {
  const lang = parsed.lang;
  const inputs = {};
  const assumptions = [];
  for (const row of inputRows(parsed)) {
    const display = fmt(row.value.value, row.value.decimals, lang);
    inputs[row.name] = { display, exact: exact(row.value.value), label: row.label };
    assumptions.push({ input: row.name, value: display, label: row.label });
  }
  return `${JSON.stringify({
    schema: SCHEMA,
    inputs,
    results: buildResults(parsed.inputs, calc, lang),
    assumptions,
    notIncluded: TEXT[lang].notIncluded,
  }, null, 2)}\n`;
}

// ---- availability mode ----

function parsePercent(text, what, example) {
  const digits = text.replace(".", "");
  if (/^[0-9]+$/.test(digits) && digits.length > MAX_FRACTION_DIGITS) {
    fail(`${what} must have at most ${MAX_FRACTION_DIGITS} digits, got ${digits.length}`, example);
  }
  const parsed = parseDecimal(text);
  if (!parsed || parsed.value.n === 0n || cmp(parsed.value, rat(100n)) >= 0) {
    fail(`${what} must be a percentage above 0 and below 100, got "${text}"`, example);
  }
  return parsed;
}

function parseAvailabilityArgs(argv) {
  const components = new Map();
  const labels = new Map();
  const seen = new Map();
  let json = false;
  for (const [name, value] of readFlags(argv, AVAILABILITY_FLAGS, AVAILABILITY_FLAGS.component)) {
    const example = AVAILABILITY_FLAGS[name];
    if (name === "json") {
      json = true;
    } else if (name === "component") {
      const m = /^([A-Za-z0-9_-]+)=([^x]+)(?:x([0-9]+))?$/.exec(value);
      if (!m) fail(`--component must be <name>=<percent>[x<copies>], got "${value}"`, example);
      if (components.has(m[1])) fail(`--component ${m[1]} given more than once`, example);
      const percent = parsePercent(m[2], `--component ${value.slice(0, 40)}`, example);
      const copies = BigInt(m[3] ?? 1);
      if (copies < 1n || copies > 100n) fail(`--component ${value} must have 1 to 100 copies`, example);
      components.set(m[1], { name: m[1], percent, copies });
    } else if (name === "label") {
      const m = /^([A-Za-z0-9_-]+)=([a-z]+)$/.exec(value);
      if (!m || !LABELS.includes(m[2])) fail(`--label must be <component>=<${LABELS.join("|")}>, got "${value}"`, example);
      if (labels.has(m[1])) fail(`--label for ${m[1]} given more than once`, example);
      labels.set(m[1], m[2]);
    } else {
      if (seen.has(name)) fail(`--${name} given more than once`, example);
      seen.set(name, value);
    }
  }
  if (components.size === 0) fail("--component is required", AVAILABILITY_FLAGS.component);
  for (const name of labels.keys()) {
    if (!components.has(name)) fail(`--label names an unknown component "${name}"`, AVAILABILITY_FLAGS.label);
  }
  const list = [...components.values()].map((c) => ({ ...c, label: labels.get(c.name) || "assumed" }));
  const digits = list.reduce((sum, c) => sum + (c.percent.decimals + 2) * Number(c.copies), 0);
  if (digits > MAX_FRACTION_DIGITS) {
    fail(`the exact result needs more than ${MAX_FRACTION_DIGITS} digits: use fewer copies or decimals`, AVAILABILITY_FLAGS.component);
  }
  const lang = seen.get("lang") ?? "en";
  if (lang !== "en" && lang !== "pt") fail(`--lang must be en or pt, got "${lang}"`, AVAILABILITY_FLAGS.lang);
  const days = seen.get("period-days") ?? "365";
  if (!/^[0-9]{1,100}$/.test(days) || BigInt(days) === 0n) {
    fail(`--period-days must be a positive whole number of up to 100 digits, got "${days.slice(0, 40)}"`, AVAILABILITY_FLAGS["period-days"]);
  }
  const target = seen.has("target") ? parsePercent(seen.get("target"), "--target", AVAILABILITY_FLAGS.target) : null;
  return { components: list, target, days: rat(BigInt(days)), lang, json };
}

function computeAvailability({ components, target, days }) {
  const one = rat(1n);
  const complement = (a) => rat(one.n * a.d - a.n, a.d);
  const downtime = (a) => mul(mul(complement(a), days), rat(MINUTES_PER_DAY));
  const groups = components.map(({ percent, copies }) => {
    const down = complement(div(percent.value, rat(100n)));
    return complement(rat(down.n ** copies, down.d ** copies));
  });
  const total = groups.reduce(mul, one);
  const calc = { groups, total, downtime: downtime(total) };
  if (target) {
    const wanted = div(target.value, rat(100n));
    calc.allowed = downtime(wanted);
    calc.met = cmp(total, wanted) >= 0;
  }
  return calc;
}

const AVAILABILITY_TEXT = {
  en: {
    title: "System design availability",
    names: { target: "target", days: "period-days" },
    copies: (n) => `${n} copies in parallel`,
    total: "total, in series",
    downtime: "expected downtime",
    allowed: "allowed downtime",
    period: (days) => `in ${days} ${days === "1" ? "day" : "days"}`,
    met: "meets the target",
    notMet: "does not meet the target",
    noTarget: "target: not given, no verdict",
    truncated: "truncated; exact",
    rounded: "rounded; exact",
    note: "copies in parallel assume independent failures; a shared region, deploy or credential breaks that assumption",
    notePrefix: "note",
  },
  pt: {
    title: "Disponibilidade do desenho",
    names: { target: "meta", days: "periodo em dias" },
    copies: (n) => `${n} copias em paralelo`,
    total: "total, em serie",
    downtime: "tempo fora do ar esperado",
    allowed: "tempo fora do ar permitido",
    period: (days) => `em ${days} ${days === "1" ? "dia" : "dias"}`,
    met: "atende a meta",
    notMet: "nao atende a meta",
    noTarget: "meta: nao informada, sem veredito",
    truncated: "truncado; exato",
    rounded: "arredondado; exato",
    note: "copias em paralelo supoem falhas independentes; regiao, publicacao ou credencial em comum quebra essa premissa",
    notePrefix: "nota",
  },
};

// Truncated, never rounded: 99.99999 % must not show up as 100 %.
function percentText(a, lang) {
  const scaled = a.n * 1000000n;
  const shown = `${fmt(rat(scaled / a.d, 10000n), 4, lang)} %`;
  return scaled % a.d === 0n ? shown : `${shown} (${AVAILABILITY_TEXT[lang].truncated}: ${exact(a)})`;
}

function minutesText(a, lang, withExact = roundedToZero(a, 1)) {
  const shown = `${rate(a, lang)} min`;
  return withExact ? `${shown} (${AVAILABILITY_TEXT[lang].rounded}: ${exact(a)})` : shown;
}

function availabilityAssumptions({ components, target, days, lang }) {
  const percent = (p) => `${fmt(p.value, p.decimals, lang)} %`;
  const rows = components.map((c) => ({
    input: c.name,
    value: c.copies > 1n ? `${percent(c.percent)} x${c.copies}` : percent(c.percent),
    label: c.label,
  }));
  if (target) rows.push({ input: "target", value: percent(target), label: "target" });
  rows.push({ input: "period-days", value: count(days, lang), label: "assumed" });
  return rows;
}

function renderAvailabilityText(parsed, calc) {
  const { components, target, days, lang } = parsed;
  const t = AVAILABILITY_TEXT[lang];
  const names = { target: t.names.target, "period-days": t.names.days };
  // A component may be called "target" too: only the last rows are the mode's own inputs.
  const rows = availabilityAssumptions(parsed).map((row, i) => ({ ...row, input: i < components.length ? row.input : names[row.input] }));
  const period = t.period(count(days, lang));
  const lines = [t.title, "", TEXT[lang].inputs];
  for (const row of rows) lines.push(`  ${row.input}: ${row.value} [${row.label}]`);
  lines.push("", TEXT[lang].results);
  components.forEach((c, i) => {
    if (c.copies > 1n) lines.push(`  ${c.name}, ${t.copies(c.copies)}: ${percentText(calc.groups[i], lang)}`);
  });
  lines.push(`  ${t.total}: ${percentText(calc.total, lang)}`);
  // Two different values that round to the same text would contradict the verdict below them.
  const tied = target && cmp(calc.downtime, calc.allowed) !== 0 && rate(calc.downtime, lang) === rate(calc.allowed, lang);
  lines.push(`  ${t.downtime} ${period}: ${minutesText(calc.downtime, lang, tied || undefined)}`);
  if (target) {
    lines.push(`  ${t.allowed} ${period}: ${minutesText(calc.allowed, lang, tied || undefined)}`, `  ${calc.met ? t.met : t.notMet}`);
  } else {
    lines.push(`  ${t.noTarget}`);
  }
  lines.push("", TEXT[lang].assumptionsTitle);
  for (const row of rows) lines.push(`  - ${row.input} = ${row.value} [${row.label}]`);
  if (components.some((c) => c.copies > 1n)) lines.push("", `${t.notePrefix}: ${t.note}`);
  return `${lines.join("\n")}\n`;
}

function renderAvailabilityJson(parsed, calc) {
  const { components, target, lang } = parsed;
  const percent = (a) => ({ display: percentText(a, lang), exact: exact(a) });
  const minutes = (a) => ({ display: minutesText(a, lang), exact: exact(a) });
  return `${JSON.stringify({
    schema: AVAILABILITY_SCHEMA,
    components: components.map((c, i) => ({
      name: c.name,
      ...percent(div(c.percent.value, rat(100n))),
      copies: Number(c.copies),
      label: c.label,
      group: percent(calc.groups[i]),
    })),
    total: percent(calc.total),
    downtimeMinutes: minutes(calc.downtime),
    target: target && {
      ...percent(div(target.value, rat(100n))),
      label: "target",
      allowedDowntimeMinutes: minutes(calc.allowed),
      met: calc.met,
    },
    assumptions: availabilityAssumptions(parsed),
    notes: components.some((c) => c.copies > 1n) ? [AVAILABILITY_TEXT[lang].note] : [],
  }, null, 2)}\n`;
}

function runAvailability(argv) {
  const parsed = parseAvailabilityArgs(argv);
  const calc = computeAvailability(parsed);
  return parsed.json ? renderAvailabilityJson(parsed, calc) : renderAvailabilityText(parsed, calc);
}

function runVolume(argv) {
  const parsed = parseArgs(argv);
  const calc = compute(parsed.inputs, parsed.hasAlphabet);
  return parsed.json ? renderJson(parsed, calc) : renderText(parsed, calc);
}

function main(argv) {
  try {
    process.stdout.write(argv[0] === "availability" ? runAvailability(argv.slice(1)) : runVolume(argv));
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    process.stderr.write(`${e.message}\n`);
    process.exitCode = 2;
  }
}

main(process.argv.slice(2));
