#!/usr/bin/env node
// OpenAPI contract auditor: checks, route by route, the automatic rules of the REST API standard.
//
// Usage:
//   node audit-openapi.mjs <openapi.json> [--config <file.json>] [--json]
//
// Native Node modules only. It reads JSON, resolves local `$ref` ("#/components/...") with cycle
// protection, does not access the network and does not write any file. An external reference (http or file) is a usage error.
//
// Exit: 0 with no blocking finding; 1 with a blocking finding; 2 for wrong usage, unreadable JSON,
// invalid configuration, a `$ref` that does not resolve or a contract with zero routes.
//
// Configuration (`--config`), all fields optional; whatever is missing takes the default below:
//   {
//     "error": { "mediaType": "application/problem+json", "fields": ["type", "title", "status", "code"] },
//     "list": { "data": ["data", "items"], "limit": "limit", "cursor": ["cursor", "pageToken"] },
//     "exceptions": [{ "rule": "R-07", "route": "GET /v1/currencies", "reason": "fixed table with 12 items" }]
//   }
// An exception without `reason`, for a nonexistent rule or for a route that does not exist in the contract is a usage error.
// A used exception appears in the report. An exception that released no finding appears only in text mode, on a line
// `unused-exception <rule> <METHOD /path>: <reason>`; with `--json` the output is `{ routes, findings, exceptions }`, with
// `exceptions` listing only the used ones.
//
// R-04 (error): each 4xx, 5xx or default response declares a body (except on HEAD), uses the media type in `error.mediaType` and the schema carries the
// fields in `error.fields`. `allOf` merges the branches; in `oneOf` and `anyOf` each branch is checked on its own and every branch
// needs the fields. Waiver of `code`: the schema (or branch) whose `type` property declares `about:blank` through
// `const`, through a single-item `enum` or through `default: "about:blank"` with an `enum` that contains it does not need
// `code` (the status already says it all); the other fields are still required. An error schema with neither `code` nor `type`
// `about:blank` blocks. A schema with more than 1000 branch combinations is a usage error (inconclusive audit).
//
// R-07 (list): only GET with a 200 response. A top-level array in the 200 (also inside allOf, oneOf or anyOf) always
// blocks, on any GET. Detection by data property (`data`, `items`) does NOT apply to a GET of a single
// resource, that is, one whose last path segment is a parameter (`/v1/orders/{orderId}` with the order `items`);
// `/v1/orders/{orderId}/lines` ends in a fixed segment and is still a list candidate. The limit counts with a numeric
// `maximum` or `exclusiveMaximum`. A collection GET with an array in another first-level property and without
// the limit parameter comes out as `fix`: the name does not prove it is a list.
//
// R-21 (access): `security: [{}]` (or `{}` next to another requirement) accepts an anonymous request and fails.

import { readFileSync } from "node:fs";
import process from "node:process";

const METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

const SEVERITY = {
  "R-01": "fix",
  "R-02": "blocks",
  "R-03": "fix",
  "R-04": "blocks",
  "R-05": "fix",
  "R-07": "blocks",
  "R-21": "blocks",
  "R-23": "fix",
};

const DEFAULTS = {
  error: { mediaType: "application/problem+json", fields: ["type", "title", "status", "code"] },
  list: { data: ["data", "items"], limit: "limit", cursor: ["cursor", "pageToken"] },
};

const USAGE = "usage: node audit-openapi.mjs <openapi.json> [--config <file.json>] [--json]";

class UsageError extends Error {}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyText(value) {
  return typeof value === "string" && value.trim() !== "";
}

function normalizedMediaType(key) {
  return String(key).split(";")[0].trim().toLowerCase();
}

// ---------------------------------------------------------------------------------------------
// Reading and resolving `$ref`

function readJson(file, role) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    throw new UsageError(`${role}: could not read ${file} (${err.code || err.message})`);
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (err) {
    throw new UsageError(`${role}: ${file} is not readable JSON (${err.message}); the auditor reads only JSON, export the contract as JSON`);
  }
}

function resolvePointer(root, ref) {
  if (!ref.startsWith("#")) {
    throw new UsageError(`external $ref is not supported (local "#/..." reference only), no network and no other file: ${ref}`);
  }
  if (ref === "#") return root;
  if (!ref.startsWith("#/")) throw new UsageError(`malformed $ref: ${ref}`);
  let node = root;
  for (const raw of ref.slice(2).split("/")) {
    let part;
    try {
      part = decodeURIComponent(raw);
    } catch {
      throw new UsageError(`malformed $ref: ${ref}`);
    }
    part = part.replace(/~1/g, "/").replace(/~0/g, "~");
    if (node === null || typeof node !== "object" || !Object.prototype.hasOwnProperty.call(node, part)) {
      throw new UsageError(`$ref does not resolve: ${ref}`);
    }
    node = node[part];
  }
  return node;
}

// Follows the `$ref` chain down to a node that is not a reference. A chain that loops back to itself has no destination.
function resolve(root, node) {
  const seen = new Set();
  let current = node;
  while (isObject(current) && typeof current.$ref === "string") {
    if (seen.has(current.$ref)) throw new UsageError(`cyclic $ref with no destination: ${current.$ref}`);
    seen.add(current.$ref);
    current = resolvePointer(root, current.$ref);
  }
  return current;
}

// Keys whose value is a map of names chosen by the API: an `example` name there is not the keyword.
const NAME_MAPS = new Set([
  "properties", "patternProperties", "$defs", "definitions", "schemas", "responses", "parameters", "headers",
  "content", "requestBodies", "securitySchemes", "links", "callbacks", "pathItems", "paths", "webhooks",
]);

// Checks every `$ref` of the document, used or not, before any rule. The value of `example` and of
// `examples` is data, not contract: a `$ref` key there points to nothing.
function validateRefs(root) {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      // a loop, not `push(...node)`: the spread overflows the call stack with an array of hundreds of thousands of items
      for (const child of node) stack.push(child);
    } else if (isObject(node)) {
      if (typeof node.$ref === "string") resolve(root, node);
      for (const [key, child] of Object.entries(node)) {
        if (NAME_MAPS.has(key) && isObject(child) && typeof child.$ref !== "string") {
          for (const item of Object.values(child)) stack.push(item);
        } else if (key === "examples") {
          // a map of Example Objects (each one may be a `$ref`) or, in a schema, a list of values
          if (isObject(child)) for (const example of Object.values(child)) resolve(root, example);
        } else if (key !== "example") {
          stack.push(child);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Schema reading with cycle protection: `onPath` keeps the current path, so legitimate recursion
// (a node that points to itself through a property) ends, and the same schema used in two branches does not count as a cycle.

function typeIncludes(schema, type) {
  return schema.type === type || (Array.isArray(schema.type) && schema.type.includes(type));
}

// Schema properties, joining allOf; in oneOf and anyOf, only those present in every branch.
function propertiesOf(ctx, schema, onPath = new Set()) {
  const s = resolve(ctx.root, schema);
  const map = new Map();
  if (!isObject(s) || onPath.has(s)) return map;
  onPath.add(s);
  try {
    if (isObject(s.properties)) {
      for (const [name, value] of Object.entries(s.properties)) map.set(name, value);
    }
    if (Array.isArray(s.allOf)) {
      for (const branch of s.allOf) {
        for (const [name, value] of propertiesOf(ctx, branch, onPath)) {
          if (!map.has(name)) map.set(name, value);
        }
      }
    }
    for (const key of ["oneOf", "anyOf"]) {
      if (!Array.isArray(s[key]) || s[key].length === 0) continue;
      const branches = s[key].map((branch) => propertiesOf(ctx, branch, onPath));
      for (const [name, value] of branches[0]) {
        if (branches.every((branchMap) => branchMap.has(name)) && !map.has(name)) map.set(name, value);
      }
    }
  } finally {
    onPath.delete(s);
  }
  return map;
}

// R-04: alternatives of the error schema, each one a Map name -> list of schemas of the property. allOf goes into the
// product (all parts apply together); each oneOf or anyOf branch becomes an alternative of its own.
const MAX_ALTERNATIVES = 1000;

function mergeAlternatives(left, right) {
  const out = [];
  for (const a of left) {
    for (const b of right) {
      const joined = new Map(a);
      for (const [name, list] of b) joined.set(name, [...(joined.get(name) || []), ...list]);
      out.push(joined);
      if (out.length > MAX_ALTERNATIVES) {
        throw new UsageError(`error schema with more than ${MAX_ALTERNATIVES} oneOf/anyOf combinations: inconclusive audit`);
      }
    }
  }
  return out;
}

function errorAlternatives(ctx, schema, onPath = new Set()) {
  const s = resolve(ctx.root, schema);
  if (!isObject(s) || onPath.has(s)) return [new Map()];
  onPath.add(s);
  try {
    const own = new Map();
    if (isObject(s.properties)) {
      for (const [name, value] of Object.entries(s.properties)) own.set(name, [value]);
    }
    let alternatives = [own];
    if (Array.isArray(s.allOf)) {
      for (const branch of s.allOf) alternatives = mergeAlternatives(alternatives, errorAlternatives(ctx, branch, onPath));
    }
    for (const key of ["oneOf", "anyOf"]) {
      if (!Array.isArray(s[key]) || s[key].length === 0) continue;
      const branches = s[key].flatMap((branch) => errorAlternatives(ctx, branch, onPath));
      alternatives = mergeAlternatives(alternatives, branches);
    }
    return alternatives;
  } finally {
    onPath.delete(s);
  }
}

// The error `type` property pinned to `about:blank`.
function isAboutBlank(ctx, typeSchema) {
  const t = resolve(ctx.root, typeSchema);
  if (!isObject(t)) return false;
  if (t.const === "about:blank") return true;
  if (Array.isArray(t.enum) && t.enum.length === 1 && t.enum[0] === "about:blank") return true;
  if (t.default === "about:blank" && Array.isArray(t.enum) && t.enum.includes("about:blank")) return true;
  return false;
}

// Array in the schema or in any allOf, oneOf or anyOf branch (a branch that may be the array already counts as an array).
function isArraySchema(ctx, schema, onPath = new Set()) {
  const s = resolve(ctx.root, schema);
  if (!isObject(s) || onPath.has(s)) return false;
  if (typeIncludes(s, "array") || Object.hasOwn(s, "items")) return true;
  onPath.add(s);
  try {
    return ["allOf", "oneOf", "anyOf"].some(
      (key) => Array.isArray(s[key]) && s[key].some((branch) => isArraySchema(ctx, branch, onPath)),
    );
  } finally {
    onPath.delete(s);
  }
}

function isObjectSchema(ctx, schema, onPath = new Set()) {
  const s = resolve(ctx.root, schema);
  if (!isObject(s) || onPath.has(s)) return false;
  if (typeIncludes(s, "object") || isObject(s.properties)) return true;
  onPath.add(s);
  try {
    return ["allOf", "oneOf", "anyOf"].some(
      (key) => Array.isArray(s[key]) && s[key].some((branch) => isObjectSchema(ctx, branch, onPath)),
    );
  } finally {
    onPath.delete(s);
  }
}

// Schema closed to unknown fields. A cycle counts as closed, so the finding is not duplicated.
function isClosed(ctx, schema, onPath = new Set()) {
  const s = resolve(ctx.root, schema);
  if (!isObject(s)) return false;
  if (onPath.has(s)) return true;
  if (s.additionalProperties === false || s.unevaluatedProperties === false) return true;
  onPath.add(s);
  try {
    if (Array.isArray(s.allOf) && s.allOf.some((branch) => isClosed(ctx, branch, onPath))) return true;
    for (const key of ["oneOf", "anyOf"]) {
      if (!Array.isArray(s[key])) continue;
      const objectBranches = s[key].filter((branch) => isObjectSchema(ctx, branch));
      if (objectBranches.length > 0 && objectBranches.every((branch) => isClosed(ctx, branch, onPath))) return true;
    }
    return false;
  } finally {
    onPath.delete(s);
  }
}

// In 3.1 what sits next to `$ref` also applies: the node is read before following the reference.
function maximumOf(ctx, s, onPath = new Set()) {
  if (!isObject(s) || onPath.has(s)) return undefined;
  if (typeof s.maximum === "number") return s.maximum;
  // OpenAPI 3.1 (JSON Schema 2020-12): exclusiveMaximum is a number and also limits; the 3.0 boolean does not.
  if (typeof s.exclusiveMaximum === "number") return s.exclusiveMaximum;
  onPath.add(s);
  try {
    const branches = Array.isArray(s.allOf) ? [...s.allOf] : [];
    if (typeof s.$ref === "string") branches.push(resolvePointer(ctx.root, s.$ref));
    for (const branch of branches) {
      const found = maximumOf(ctx, branch, onPath);
      if (found !== undefined) return found;
    }
    return undefined;
  } finally {
    onPath.delete(s);
  }
}

// ---------------------------------------------------------------------------------------------
// Operations

function listOperations(root) {
  const operations = [];
  for (const [path, raw] of Object.entries(root.paths)) {
    if (!path.startsWith("/")) continue;
    const item = resolve(root, raw);
    if (!isObject(item)) continue;
    for (const method of METHODS) {
      if (isObject(item[method])) operations.push({ method: method.toUpperCase(), path, item, op: item[method] });
    }
  }
  return operations;
}

// Path parameters apply to the operations; the operation one with the same name and location wins.
function effectiveParameters(ctx, route) {
  const map = new Map();
  for (const list of [route.item.parameters, route.op.parameters]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const p = resolve(ctx.root, raw);
      if (isObject(p) && typeof p.name === "string" && typeof p.in === "string") map.set(`${p.in}:${p.name}`, p);
    }
  }
  return [...map.values()];
}

function responsesOf(ctx, route) {
  const map = new Map();
  if (!isObject(route.op.responses)) return map;
  for (const [code, raw] of Object.entries(route.op.responses)) {
    const response = resolve(ctx.root, raw);
    if (isObject(response)) map.set(String(code), response);
  }
  return map;
}

const isErrorResponse = (code) => /^[45](\d\d|XX)$/i.test(code) || code === "default";
const is4xxOrDefault = (code) => /^4(\d\d|XX)$/i.test(code) || code === "default";

// ---------------------------------------------------------------------------------------------
// Rules: each one takes the context and the route and returns the list of what fails: the message (rule severity) or
// { message, severity } when the finding weighs less.

function ruleR01(ctx) {
  const version = ctx.root.openapi;
  if (typeof version === "string" && version.startsWith("3.1.")) return [];
  return [`openapi ${typeof version === "string" ? `"${version}"` : "missing"}: the contract must be OpenAPI 3.1.x`];
}

function ruleR02(ctx, route) {
  const id = route.op.operationId;
  if (!isNonEmptyText(id)) return ["operationId missing"];
  const owners = ctx.operationIdOwners.get(id) || [];
  if (owners.length > 1) {
    const others = owners.filter((owner) => owner !== `${route.method} ${route.path}`);
    return [`operationId "${id}" repeated in ${others.join(", ")}`];
  }
  return [];
}

function ruleR03(ctx, route) {
  const { description, summary } = route.op;
  if (!isNonEmptyText(description)) return ["description missing or empty: say when to use it, the effect, the permission and the implicit filter"];
  if (isNonEmptyText(summary) && description.trim() === summary.trim()) {
    return ["description equals summary: say when to use it, the effect, the permission and the implicit filter"];
  }
  return [];
}

function ruleR04(ctx, route) {
  const messages = [];
  const responses = responsesOf(ctx, route);
  if (![...responses.keys()].some(is4xxOrDefault)) {
    messages.push("operation with no 4xx or default response declared");
  }
  const { mediaType, fields } = ctx.config.error;
  for (const [code, response] of responses) {
    if (!isErrorResponse(code)) continue;
    const content = response.content;
    if (!isObject(content) || Object.keys(content).length === 0) {
      // a response to HEAD never has a body; otherwise, the error goes out in the API format
      if (route.method !== "HEAD") messages.push(`response ${code} without a declared body: the error goes out as ${mediaType}`);
      continue;
    }
    const key = Object.keys(content).find((k) => normalizedMediaType(k) === normalizedMediaType(mediaType));
    if (key === undefined) {
      messages.push(`response ${code} without the media type ${mediaType} (declares ${Object.keys(content).join(", ")})`);
      continue;
    }
    const schema = isObject(content[key]) ? content[key].schema : undefined;
    const alternatives = errorAlternatives(ctx, schema);
    const absent = new Set();
    for (const present of alternatives) {
      const blank = (present.get("type") || []).some((t) => isAboutBlank(ctx, t));
      const required = blank ? fields.filter((field) => field !== "code") : fields;
      for (const field of required) if (!present.has(field)) absent.add(field);
    }
    const missing = fields.filter((field) => absent.has(field));
    const where = alternatives.length > 1 ? " (in a oneOf/anyOf branch)" : "";
    if (missing.length > 0) messages.push(`error schema of response ${code} without the fields ${missing.join(", ")}${where}`);
  }
  return messages;
}

function ruleR05(ctx, route) {
  if (route.method !== "POST") return [];
  const created = responsesOf(ctx, route).get("201");
  if (!created) return [];
  const headers = isObject(created.headers) ? Object.keys(created.headers) : [];
  if (headers.some((name) => name.toLowerCase() === "location")) return [];
  return ["POST with a 201 response without the Location header declared"];
}

// Single resource: the last path segment is a whole parameter (`/v1/orders/{orderId}`).
function isSingleResource(path) {
  return /(^|\/)\{[^/{}]+\}$/.test(path.replace(/\/+$/, ""));
}

function ruleR07(ctx, route) {
  if (route.method !== "GET") return [];
  const ok = responsesOf(ctx, route).get("200");
  if (!ok || !isObject(ok.content)) return [];
  const { data, limit, cursor } = ctx.config.list;
  const singleResource = isSingleResource(route.path);
  let topLevelArray = false;
  let isList = false;
  const otherArrays = new Set(); // first-level arrays outside `list.data`
  for (const media of Object.values(ok.content)) {
    const schema = isObject(media) ? media.schema : undefined;
    if (schema === undefined) continue;
    if (isArraySchema(ctx, schema)) {
      topLevelArray = true;
      isList = true;
      continue;
    }
    // A GET of a single resource is not a list candidate by data property (an order with `items`);
    // a top-level array, above, blocks on any GET.
    if (!singleResource) {
      const properties = propertiesOf(ctx, schema);
      for (const [name, value] of properties) {
        if (!isArraySchema(ctx, value)) continue;
        if (data.includes(name)) isList = true;
        else otherArrays.add(name);
      }
    }
  }
  const parameters = effectiveParameters(ctx, route);
  const limitParameter = parameters.find((p) => p.in === "query" && p.name === limit);
  if (!isList) {
    if (otherArrays.size === 0 || limitParameter) return [];
    const names = [...otherArrays].join(", ");
    return [{ severity: "fix", message: `response 200 carries an array in ${names} and the route has no ${limit}: if it is a list, paginate and return it in ${data.join(" or ")}` }];
  }

  const messages = [];
  if (topLevelArray) messages.push("response 200 is a top-level array: return an object with the list in a data property and the cursor");
  if (!limitParameter) {
    messages.push(`list without a ${limit} parameter`);
  } else if (maximumOf(ctx, limitParameter.schema) === undefined) {
    messages.push(`parameter ${limit} without maximum`);
  }
  if (!parameters.some((p) => p.in === "query" && cursor.includes(p.name))) {
    messages.push(`list without a cursor parameter (${cursor.join(" or ")})`);
  }
  return messages;
}

function ruleR21(ctx, route) {
  const own = Array.isArray(route.op.security);
  const security = own ? route.op.security : ctx.root.security;
  if (!own && !(Array.isArray(security) && security.length > 0)) {
    return ["operation with no own or global security; a public route declares security: [] on the operation"];
  }
  if (security.some((requirement) => isObject(requirement) && Object.keys(requirement).length === 0)) {
    return ["security accepts an anonymous request ({}); a public route declares security: [] on the operation"];
  }
  return [];
}

function ruleR23(ctx, route) {
  const body = resolve(ctx.root, route.op.requestBody);
  if (!isObject(body) || !isObject(body.content)) return [];
  const key = Object.keys(body.content).find((k) => normalizedMediaType(k) === "application/json");
  if (key === undefined || !isObject(body.content[key])) return [];
  const schema = body.content[key].schema;
  if (!isObjectSchema(ctx, schema) || isClosed(ctx, schema)) return [];
  return ["application/json body accepts unknown fields: missing additionalProperties: false (with allOf, or unevaluatedProperties: false)"];
}

const RULES = [
  ["R-01", ruleR01],
  ["R-02", ruleR02],
  ["R-03", ruleR03],
  ["R-04", ruleR04],
  ["R-05", ruleR05],
  ["R-07", ruleR07],
  ["R-21", ruleR21],
  ["R-23", ruleR23],
];

// ---------------------------------------------------------------------------------------------
// Configuration

function textList(value, name) {
  if (!Array.isArray(value) || value.length === 0 || !value.every(isNonEmptyText)) {
    throw new UsageError(`config: ${name} must be a non-empty list of strings`);
  }
  return value;
}

function requireOnlyKeys(object, allowed, where) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) throw new UsageError(`config: unknown key "${key}" in ${where}`);
  }
}

function loadConfig(file) {
  const config = {
    error: { ...DEFAULTS.error },
    list: { ...DEFAULTS.list },
    exceptions: [],
  };
  if (file === null) return config;
  const loaded = readJson(file, "config");
  if (!isObject(loaded)) throw new UsageError("config: the file must contain a JSON object");
  requireOnlyKeys(loaded, ["error", "list", "exceptions"], "the root");

  if (loaded.error !== undefined) {
    if (!isObject(loaded.error)) throw new UsageError("config: error must be an object");
    requireOnlyKeys(loaded.error, ["mediaType", "fields"], "error");
    if (loaded.error.mediaType !== undefined) {
      if (!isNonEmptyText(loaded.error.mediaType)) throw new UsageError("config: error.mediaType must be a non-empty string");
      config.error.mediaType = loaded.error.mediaType;
    }
    if (loaded.error.fields !== undefined) config.error.fields = textList(loaded.error.fields, "error.fields");
  }

  if (loaded.list !== undefined) {
    if (!isObject(loaded.list)) throw new UsageError("config: list must be an object");
    requireOnlyKeys(loaded.list, ["data", "limit", "cursor"], "list");
    if (loaded.list.data !== undefined) config.list.data = textList(loaded.list.data, "list.data");
    if (loaded.list.limit !== undefined) {
      if (!isNonEmptyText(loaded.list.limit)) throw new UsageError("config: list.limit must be a non-empty string");
      config.list.limit = loaded.list.limit;
    }
    if (loaded.list.cursor !== undefined) config.list.cursor = textList(loaded.list.cursor, "list.cursor");
  }

  if (loaded.exceptions !== undefined) {
    if (!Array.isArray(loaded.exceptions)) throw new UsageError("config: exceptions must be a list");
    loaded.exceptions.forEach((exception, i) => {
      const name = `exception #${i + 1}`;
      if (!isObject(exception)) throw new UsageError(`config: ${name} must be an object with rule, route and reason`);
      requireOnlyKeys(exception, ["rule", "route", "reason"], name);
      const citation = `(rule ${JSON.stringify(exception.rule)}, route ${JSON.stringify(exception.route)})`;
      if (!isNonEmptyText(exception.rule) || !Object.hasOwn(SEVERITY, exception.rule)) {
        throw new UsageError(`config: ${name} with a nonexistent rule ${citation}; rules: ${Object.keys(SEVERITY).join(", ")}`);
      }
      const parts = isNonEmptyText(exception.route) ? exception.route.trim().split(/\s+/) : [];
      if (parts.length !== 2 || !parts[1].startsWith("/")) {
        throw new UsageError(`config: ${name} with a route outside the "METHOD /path" format ${citation}`);
      }
      if (!isNonEmptyText(exception.reason)) {
        throw new UsageError(`config: ${name} without reason ${citation}; an exception requires the reason in writing`);
      }
      config.exceptions.push({ rule: exception.rule, route: `${parts[0].toUpperCase()} ${parts[1]}`, reason: exception.reason.trim() });
    });
  }
  return config;
}

// ---------------------------------------------------------------------------------------------
// Audit

function auditContract(root, config) {
  if (!isObject(root)) throw new UsageError("contract: the JSON must be an OpenAPI object");
  validateRefs(root);
  if (!isObject(root.paths)) throw new UsageError("contract with no routes: paths is missing or is not an object");
  const operations = listOperations(root);
  if (operations.length === 0) throw new UsageError("contract with no routes: no operation in paths; an empty audit does not count");

  const existing = new Set(operations.map((o) => `${o.method} ${o.path}`));
  for (const exception of config.exceptions) {
    if (!existing.has(exception.route)) {
      throw new UsageError(`config: ${exception.rule} exception for a route that does not exist in the contract: ${exception.route}`);
    }
  }

  const operationIdOwners = new Map();
  for (const route of operations) {
    if (!isNonEmptyText(route.op.operationId)) continue;
    const owners = operationIdOwners.get(route.op.operationId) || [];
    owners.push(`${route.method} ${route.path}`);
    operationIdOwners.set(route.op.operationId, owners);
  }
  const ctx = { root, config, operationIdOwners };

  const findings = [];
  const used = new Set();
  for (const route of operations) {
    const routeKey = `${route.method} ${route.path}`;
    for (const [rule, check] of RULES) {
      for (const finding of check(ctx, route)) {
        const { message, severity = SEVERITY[rule] } = typeof finding === "string" ? { message: finding } : finding;
        const exception = config.exceptions.find((e) => e.rule === rule && e.route === routeKey);
        if (exception) {
          used.add(exception);
          continue;
        }
        findings.push({ rule, severity, method: route.method, route: route.path, message });
      }
    }
  }
  const exceptions = config.exceptions.filter((e) => used.has(e));
  const unused = config.exceptions.filter((e) => !used.has(e));
  return { result: { routes: operations.length, findings, exceptions }, unused };
}

function count(findings, severity) {
  return findings.filter((f) => f.severity === severity).length;
}

function textReport(result, unused) {
  const lines = result.findings.map((f) => `${f.severity} ${f.rule} ${f.method} ${f.route}: ${f.message}`);
  for (const e of result.exceptions) lines.push(`exception ${e.rule} ${e.route}: ${e.reason}`);
  for (const e of unused) lines.push(`unused-exception ${e.rule} ${e.route}: ${e.reason}`);
  lines.push(
    `audit: ${result.routes} routes, ${count(result.findings, "blocks")} blocks, ${count(result.findings, "fix")} fix, ${result.exceptions.length} exceptions`,
  );
  return lines.join("\n");
}

function readArguments(argv) {
  const options = { file: null, config: null, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--config") {
      i += 1;
      if (i >= argv.length || argv[i].startsWith("--")) throw new UsageError(`--config requires the path of a JSON file\n${USAGE}`);
      options.config = argv[i];
    } else if (arg.startsWith("--config=")) {
      options.config = arg.slice("--config=".length);
      if (options.config === "") throw new UsageError(`--config requires the path of a JSON file\n${USAGE}`);
    } else if (arg.startsWith("-")) {
      throw new UsageError(`unknown option: ${arg}\n${USAGE}`);
    } else if (options.file === null) {
      options.file = arg;
    } else {
      throw new UsageError(`more than one contract file: ${options.file} and ${arg}\n${USAGE}`);
    }
  }
  if (!options.help && options.file === null) throw new UsageError(`missing the OpenAPI contract file (JSON)\n${USAGE}`);
  return options;
}

function main(argv) {
  const options = readArguments(argv);
  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const config = loadConfig(options.config);
  const root = readJson(options.file, "contract");
  const { result, unused } = auditContract(root, config);
  const hasBlocker = count(result.findings, "blocks") > 0;
  if (options.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    process.stdout.write(`${textReport(result, unused)}\n`);
  }
  return hasBlocker ? 1 : 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  const internal = !(err instanceof UsageError);
  process.stderr.write(`error: ${internal ? `internal auditor failure (${err && err.message ? err.message : err})` : err.message}\n`);
  process.exitCode = 2;
}
