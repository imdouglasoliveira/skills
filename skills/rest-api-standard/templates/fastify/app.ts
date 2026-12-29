// Orders API base for a long-running Node server: Fastify + @fastify/swagger, OpenAPI 3.1, in-memory store.
//
// createApp(deps) builds the app and never listens; the server file does `await app.listen({ port })`.
// Same HTTP contract as the Hono base; every dependency (auth, store, clock, log, docs) comes through `deps`.
// TypeScript here is erasable only (no enum, no parameter property): Node 22.18+ runs it as is.
import { STATUS_CODES } from "node:http";
import swagger from "@fastify/swagger";
import scalar from "@scalar/fastify-api-reference";
import Fastify from "fastify";
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteOptions } from "fastify";

// ---------------------------------------------------------------------------------------------
// Problem details (RFC 9457): one format for the whole API, built in one place.

const TYPE_BASE = "https://api.example.com/problems/";

const PROBLEMS = {
  MALFORMED_JSON: [400, "Malformed JSON"],
  INVALID_QUERY_PARAMETER: [400, "Invalid query parameter"],
  LIMIT_ABOVE_MAXIMUM: [400, "Limit above maximum"],
  INVALID_CURSOR: [400, "Invalid cursor"],
  INVALID_HEADER: [400, "Invalid header"],
  UNAUTHENTICATED: [401, "Unauthenticated"],
  PERMISSION_DENIED: [403, "Permission denied"],
  ORDER_NOT_FOUND: [404, "Order not found"],
  ORDER_ALREADY_CANCELLED: [409, "Order already cancelled"],
  IDEMPOTENCY_KEY_REUSED: [409, "Idempotency key reused"],
  IDEMPOTENCY_REQUEST_IN_PROGRESS: [409, "Idempotency request in progress"],
  ORDER_VERSION_CONFLICT: [412, "Order version conflict"],
  UNSUPPORTED_MEDIA_TYPE: [415, "Unsupported media type"],
  VALIDATION_FAILED: [422, "Validation failed"],
  PRECONDITION_REQUIRED: [428, "Precondition required"],
  RATE_LIMITED: [429, "Rate limited"],
  INTERNAL_ERROR: [500, "Internal error"],
} as const;

type ProblemCode = keyof typeof PROBLEMS;
type FieldError = { pointer: string; detail: string };
type ApiErrorExtra = { params?: Record<string, unknown>; errors?: FieldError[]; headers?: Record<string, string> };

// Thrown anywhere in the app; the error handler is the only place that turns it into a response.
export class ApiError extends Error {
  code: ProblemCode;
  extra: ApiErrorExtra;
  constructor(code: ProblemCode, detail: string, extra: ApiErrorExtra = {}) {
    super(detail);
    this.code = code;
    this.extra = extra;
  }
}

const typeOf = (code: ProblemCode) => TYPE_BASE + code.toLowerCase().replaceAll("_", "-");

function sendProblem(reply: FastifyReply, requestId: string, error: ApiError) {
  const status = PROBLEMS[error.code][0];
  const body = {
    type: typeOf(error.code),
    title: PROBLEMS[error.code][1],
    status,
    code: error.code,
    detail: error.message,
    ...(error.extra.params ? { params: error.extra.params } : {}),
    ...(error.extra.errors ? { errors: error.extra.errors } : {}),
    requestId,
  };
  return reply.code(status).headers(error.extra.headers ?? {}).type("application/problem+json").send(JSON.stringify(body));
}

// about:blank when the status says it all: no code and no detail.
function sendBlank(reply: FastifyReply, requestId: string, status: number, headers: Record<string, string> = {}) {
  const body = { type: "about:blank", title: STATUS_CODES[status] ?? "Error", status, requestId };
  return reply.code(status).headers(headers).type("application/problem+json").send(JSON.stringify(body));
}

// Public wording for a validation error. Library messages never reach the client.
type AjvError = { keyword: string; instancePath: string; params: Record<string, any> };

const plural = (n: unknown, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const escapePointer = (segment: string) => segment.replaceAll("~", "~0").replaceAll("/", "~1");

function describe(error: AjvError): string {
  const { keyword, params } = error;
  if (keyword === "minItems") return `Must have at least ${plural(params.limit, "item")}.`;
  if (keyword === "maxItems") return `Must have at most ${plural(params.limit, "item")}.`;
  if (keyword === "minLength") return `Must have at least ${plural(params.limit, "character")}.`;
  if (keyword === "maxLength") return `Must have at most ${plural(params.limit, "character")}.`;
  if (keyword === "minimum") return `Must be at least ${params.limit}.`;
  if (keyword === "maximum") return `Must be at most ${params.limit}.`;
  if (keyword === "enum") return `Must be one of: ${params.allowedValues.join(", ")}.`;
  if (keyword === "type") return `Must be of type ${params.type}.`;
  if (keyword === "required") return "Required.";
  return "Invalid value.";
}

function fieldErrors(errors: AjvError[]): FieldError[] {
  return errors.map((error) => {
    const extra = error.keyword === "additionalProperties" ? error.params.additionalProperty : error.keyword === "required" ? error.params.missingProperty : undefined;
    const pointer = extra === undefined ? error.instancePath : `${error.instancePath}/${escapePointer(String(extra))}`;
    return { pointer, detail: error.keyword === "additionalProperties" ? "Unknown field." : describe(error) };
  });
}

// `context` is where Fastify validated: body, querystring, params or headers.
function validationError(context: string, errors: AjvError[], request: FastifyRequest): ApiError {
  const fields = fieldErrors(errors);
  if (context === "body") {
    return new ApiError("VALIDATION_FAILED", `The request body has ${plural(fields.length, "invalid field")}. Fix them and send the request again.`, { errors: fields });
  }
  if (context === "querystring") {
    const tooBig = errors.find((e) => e.keyword === "maximum" && e.instancePath === "/limit");
    if (tooBig) {
      return new ApiError(
        "LIMIT_ABOVE_MAXIMUM",
        `The limit parameter accepts at most ${tooBig.params.limit} items per page. Send a smaller limit and use nextCursor to read the rest.`,
        { params: { parameter: "limit", maximum: tooBig.params.limit, received: Number((request.query as { limit?: unknown }).limit) } },
      );
    }
    const list = fields.map((e) => `${e.pointer.slice(1)}: ${e.detail}`).join(" ");
    return new ApiError("INVALID_QUERY_PARAMETER", `Fix the query parameters and try again. ${list}`, { params: { allowed: ["limit", "cursor", "status"] } });
  }
  if (context === "headers") {
    const name = fields[0]?.pointer.slice(1) ?? "header";
    if (name === "if-match") return new ApiError("PRECONDITION_REQUIRED", "Send the current version of the order in the If-Match header.");
    return new ApiError("INVALID_HEADER", `The ${name} header is missing or invalid.`, { params: { header: name } });
  }
  return orderNotFound();
}

const orderNotFound = () => new ApiError("ORDER_NOT_FOUND", "No order with this id is visible to you. Check the id and try again.");

// ---------------------------------------------------------------------------------------------
// Domain and store (memory). A real store keeps the same contract in SQL: unique keys and
// compare-and-set updates are what make writes safe, not the code around them.

export type Order = {
  id: string;
  supplierId: string;
  items: { sku: string; quantity: number }[];
  status: "open" | "cancelled";
  note: string | null;
  version: number;
  createdAt: string;
  cancelledAt: string | null;
};
type Position = { createdAt: string; id: string };

export type OrderStore = {
  insert(tenantId: string, order: Order): Promise<void>;
  get(tenantId: string, id: string): Promise<Order | undefined>;
  // Compare-and-set: false when the stored version is not `expectedVersion`.
  replace(tenantId: string, order: Order, expectedVersion: number): Promise<boolean>;
  // Newest first, ties broken by id; up to `limit` items after `after`, always scoped to the tenant.
  list(tenantId: string, query: { status?: Order["status"]; after?: Position; limit: number }): Promise<Order[]>;
};

export function createMemoryStore(): OrderStore {
  const rows = new Map<string, Order>();
  const key = (tenantId: string, id: string) => `${tenantId}/${id}`;
  return {
    async insert(tenantId, order) {
      rows.set(key(tenantId, order.id), structuredClone(order));
    },
    async get(tenantId, id) {
      const row = rows.get(key(tenantId, id));
      return row ? structuredClone(row) : undefined;
    },
    async replace(tenantId, order, expectedVersion) {
      const current = rows.get(key(tenantId, order.id));
      if (!current || current.version !== expectedVersion) return false;
      rows.set(key(tenantId, order.id), structuredClone(order));
      return true;
    },
    async list(tenantId, { status, after, limit }) {
      const mine = [...rows.entries()].filter(([k, o]) => k.startsWith(`${tenantId}/`) && (!status || o.status === status)).map(([, o]) => o);
      mine.sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
      const rest = after ? mine.filter((o) => o.createdAt < after.createdAt || (o.createdAt === after.createdAt && o.id < after.id)) : mine;
      return rest.slice(0, limit).map((o) => structuredClone(o));
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Dependencies

export type Actor = { actorId: string; tenantId: string };
export type LogEntry = { level: "info" | "error"; requestId: string; method?: string; path?: string; status?: number; message?: string; stack?: string };

export type Docs = {
  // Decides every request to /docs, /openapi.json and /llms.txt. Refusal is a 404; a throw is a refusal.
  canAccess: (request: Request) => boolean | Promise<boolean>;
};

export type Deps = {
  authenticate: (token: string) => Promise<Actor | null> | Actor | null;
  cursorSecret: string;
  store?: OrderStore;
  now?: () => Date;
  newId?: () => string;
  log?: (entry: LogEntry) => void;
  environment?: "production" | "development";
  docs?: Docs; // absent: the documentation paths do not exist
  // Origin for an absolute Location (https://api.example.com). Absent: Location is a path (RFC 9110 allows a
  // relative reference). Never derived from the request: the Host header is whatever the client sent.
  publicBaseUrl?: string;
  // Idempotency-Key: deadline (default 24 h) and live keys per actor and tenant (default 1000; above it, 429).
  idempotency?: { ttlMs?: number; maxKeysPerActor?: number };
  // R-09: the one place that decides what an actor may do with one order of their own tenant (another tenant's is
  // already a 404 in the store). Absent: every actor of the tenant may. A throw is a 500, so it denies too.
  can?: (actor: Actor, action: "update" | "cancel", order: Order) => boolean | Promise<boolean>;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const BODY_LIMIT = 1024 * 1024; // 1 MiB: Fastify's default, written out so it is part of the contract
const CURSOR_MAX = 1024;

// Validated when the app is built: a bad value stops the start instead of failing a write later.
export function originOf(publicBaseUrl: string): string {
  let url: URL;
  try {
    url = new URL(publicBaseUrl);
  } catch {
    throw new Error(`publicBaseUrl is not a URL: ${publicBaseUrl}`);
  }
  const bare = url.pathname === "/" && !url.search && !url.hash && !url.username && !url.password;
  if (!/^https?:$/.test(url.protocol) || !bare) throw new Error(`publicBaseUrl must be an http(s) origin without path, query or credentials: ${publicBaseUrl}`);
  return url.origin;
}

export const DOCS_PATHS = ["/docs", "/openapi.json", "/llms.txt"];

// R-29: no `docs` means closed. With `docs`, the access function decides each request; a throw denies.
export async function mayServeDocs(request: Request, docs?: Docs): Promise<boolean> {
  if (!docs) return false;
  try {
    return (await docs.canAccess(request)) === true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Small helpers: hashing, signed cursor (WebCrypto only).

const encoder = new TextEncoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromB64url = (text: string) => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (ch) => ch.charCodeAt(0));

async function sha256Hex(text: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const hmacKey = (secret: string, usage: "sign" | "verify") =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [usage]);

// The cursor is opaque to the client: last position plus everything the page depends on (tenant, actor, active filter
// and order), signed so it cannot be forged and only continues the listing it came from.
const ORDER_BY = "createdAt:desc,id:desc";
type CursorScope = { tenantId: string; actorId: string; status?: Order["status"] };
const scopeOf = (scope: CursorScope) => ({ t: scope.tenantId, a: scope.actorId, f: scope.status ?? null, o: ORDER_BY });

async function signCursor(secret: string, scope: CursorScope, order: Order) {
  const payload = b64url(encoder.encode(JSON.stringify({ ...scopeOf(scope), c: order.createdAt, i: order.id })));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret, "sign"), encoder.encode(payload)));
  return `${payload}.${b64url(signature)}`;
}

async function readCursor(secret: string, scope: CursorScope, cursor: string): Promise<Position> {
  const invalid = () => new ApiError("INVALID_CURSOR", "The cursor is not valid. Start again without a cursor.");
  try {
    const [payload, signature] = cursor.split(".");
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret, "verify"), fromB64url(signature), encoder.encode(payload));
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    const expected = scopeOf(scope);
    if (!ok || data.t !== expected.t || data.a !== expected.a || data.f !== expected.f || data.o !== expected.o) throw invalid();
    return { createdAt: String(data.c), id: String(data.i) };
  } catch {
    throw invalid();
  }
}

const etagOf = (order: Order) => `"v${order.version}"`;

// If-Match uses strong comparison: a weak validator (W/"v1") never matches.
const ifMatchAccepts = (header: string, etag: string) => header.trim() === "*" || header.split(",").some((part) => part.trim() === etag);

// ---------------------------------------------------------------------------------------------
// JSON Schemas (shared ones are registered by $id, so @fastify/swagger emits them as components).

const ITEM = {
  $id: "OrderItem",
  type: "object",
  additionalProperties: false,
  required: ["sku", "quantity"],
  properties: { sku: { type: "string", minLength: 1, maxLength: 64 }, quantity: { type: "integer", minimum: 1, maximum: 1000 } },
} as const;

const ORDER = {
  $id: "Order",
  type: "object",
  additionalProperties: false,
  required: ["id", "supplierId", "items", "status", "note", "version", "createdAt", "cancelledAt"],
  properties: {
    id: { type: "string", examples: ["ord_0001"] },
    supplierId: { type: "string" },
    items: { type: "array", items: { $ref: "OrderItem#" } },
    status: { type: "string", enum: ["open", "cancelled"] },
    note: { type: ["string", "null"] },
    version: { type: "integer" },
    createdAt: { type: "string", description: "ISO 8601 UTC instant." },
    cancelledAt: { type: ["string", "null"] },
  },
} as const;

const ORDER_PAGE = {
  $id: "OrderPage",
  type: "object",
  additionalProperties: false,
  required: ["data", "nextCursor"],
  properties: { data: { type: "array", items: { $ref: "Order#" } }, nextCursor: { type: ["string", "null"] } },
} as const;

const PROBLEM = {
  $id: "Problem",
  type: "object",
  additionalProperties: false,
  required: ["type", "title", "status", "code", "detail", "requestId"],
  properties: {
    type: { type: "string", examples: ["https://api.example.com/problems/order-not-found"] },
    title: { type: "string" },
    status: { type: "integer" },
    code: { type: "string", examples: ["ORDER_NOT_FOUND"] },
    detail: { type: "string" },
    params: { type: "object", additionalProperties: true },
    errors: { type: "array", items: { type: "object", additionalProperties: false, required: ["pointer", "detail"], properties: { pointer: { type: "string" }, detail: { type: "string" } } } },
    requestId: { type: "string" },
  },
} as const;

// The other shape the code sends: about:blank carries no code and no detail (404, 405 and 413 are answered this way).
const BLANK_PROBLEM = {
  $id: "BlankProblem",
  type: "object",
  additionalProperties: false,
  required: ["type", "title", "status", "requestId"],
  properties: {
    type: { type: "string", const: "about:blank" },
    title: { type: "string" },
    status: { type: "integer" },
    requestId: { type: "string" },
  },
} as const;

const problemContent = (schema: Record<string, unknown>) => ({ "application/problem+json": { schema } });

// A status the code answers with a coded problem, always (`code` and `detail` present).
const problemResponse = (description: string) => ({ description, content: problemContent({ $ref: "Problem#" }) });
// A status the code answers with about:blank, always.
const blankResponse = (description: string) => ({ description, content: problemContent({ $ref: "BlankProblem#" }) });
// Either shape, told apart by `type` (a coded problem is never about:blank): `default`, for what no status names, and
// the 400 of a route with a body, where Fastify itself answers about:blank (a Content-Length that does not match the body).
const eitherResponse = (description: string) => ({ description, content: problemContent({ oneOf: [{ $ref: "Problem#" }, { $ref: "BlankProblem#" }] }) });
const orderResponse = (description: string, headers: Record<string, unknown>) => ({ description, $ref: "Order#", headers });

const NEW_ORDER = {
  type: "object",
  additionalProperties: false,
  required: ["supplierId", "items"],
  properties: {
    supplierId: { type: "string", minLength: 1, maxLength: 64 },
    items: { type: "array", minItems: 1, maxItems: 100, items: { $ref: "OrderItem#" } },
    note: { type: ["string", "null"], maxLength: 500 },
  },
} as const;

const ORDER_ID_PARAMS = { type: "object", required: ["orderId"], properties: { orderId: { type: "string", minLength: 1, maxLength: 64 } } } as const;
const bearer = [{ bearerAuth: [] }];

const ORDERS = "/v1/orders";
const OPENAPI_INFO = { title: "Orders API", version: "1.0.0", description: "Internal contract of the orders service." };

// ---------------------------------------------------------------------------------------------
// The app

type Handler = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
const violations = new WeakMap<FastifyInstance, string[]>();

export async function buildApp(deps: Deps) {
  const store = deps.store ?? createMemoryStore();
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => `ord_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`);
  const log = deps.log ?? ((entry: LogEntry) => console.log(JSON.stringify(entry)));
  const production = (deps.environment ?? "production") === "production";
  const origin = deps.publicBaseUrl === undefined ? "" : originOf(deps.publicBaseUrl);
  const locationOf = (order: Order) => `${origin}${ORDERS}/${order.id}`; // pure: cannot fail after the write
  const ttlMs = deps.idempotency?.ttlMs ?? DAY_MS;
  const maxKeys = deps.idempotency?.maxKeysPerActor ?? 1000;
  const actors = new WeakMap<FastifyRequest, Actor>();

  // Idempotency-Key reservations, per owner (tenant and actor), then per operation and key. Memory is the example:
  // in production the reservation is a unique key in the database with the same deadline, shared by every instance.
  type Reservation = { hash: string; state: "running" | "done"; order?: Order; expiresAt: number };
  const idempotency = new Map<string, Map<string, Reservation>>();
  const reservationsOf = (owner: string, at: number) => {
    let entries = idempotency.get(owner);
    if (!entries) idempotency.set(owner, (entries = new Map()));
    for (const [key, entry] of entries) if (entry.expiresAt <= at) entries.delete(key); // past the deadline: reusable
    return entries;
  };

  const app = Fastify({
    logger: false,
    bodyLimit: BODY_LIMIT, // above it Fastify answers 413 (FST_ERR_CTP_BODY_TOO_LARGE), rendered as about:blank
    exposeHeadRoutes: false,
    // Raised before any route (a URL Fastify cannot decode): without this it would leave in Fastify's own format, and
    // the onSend hook does not run for it, so the request id header is set here.
    frameworkErrors: (error, request, reply) => sendBlank(reply, request.id, error.statusCode ?? 400, { "x-request-id": request.id }),
    // The request id is accepted when well formed and generated otherwise; this is the only place that decides it.
    requestIdHeader: false,
    genReqId: (request) => {
      const incoming = request.headers["x-request-id"];
      return typeof incoming === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(incoming) ? incoming : `req_${crypto.randomUUID()}`;
    },
    // removeAdditional: false keeps `additionalProperties: false` a refusal; the default (true) would strip the field silently.
    ajv: { customOptions: { removeAdditional: false, allErrors: true, coerceTypes: "array", useDefaults: true } },
  });
  const missing: string[] = [];
  violations.set(app, missing);
  const docsGuards = new Set<unknown>();
  const authHooks = new Set<unknown>();

  // R-21: a route declares `security` (or `security: []`) and carries the onRequest that the declaration promises:
  // app.get() with `security: bearer` outside route() would answer with no check. A hidden route sits behind a docs guard.
  app.addHook("onRoute", (route: RouteOptions) => {
    const schema = (route.schema ?? {}) as { security?: unknown[]; hide?: boolean };
    const hooks = [route.onRequest].flat();
    const has = (guards: Set<unknown>) => hooks.some((hook) => guards.has(hook));
    const declared = Array.isArray(schema.security) && (schema.security.length === 0 || has(authHooks));
    if (!declared && !(schema.hide === true && has(docsGuards))) missing.push(`${[route.method].flat().join("|")} ${route.url}`);
  });

  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0", // explicit: the plugin only emits 3.1 when asked
      info: OPENAPI_INFO,
      components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } } },
    },
    refResolver: { buildLocalReference: (json, _baseUri, _fragment, index) => (typeof json.$id === "string" ? json.$id : `def-${index}`) },
  });
  for (const schema of [ITEM, ORDER, ORDER_PAGE, PROBLEM, BLANK_PROBLEM]) app.addSchema(schema);

  app.removeContentTypeParser("text/plain"); // Fastify accepts text by default; this API reads JSON only (415 otherwise)

  app.addHook("onSend", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });
  app.addHook("onResponse", async (request, reply) => {
    log({ level: reply.statusCode >= 500 ? "error" : "info", requestId: request.id, method: request.method, path: request.url.split("?")[0], status: reply.statusCode });
  });

  // ---- Central error handling -------------------------------------------------------------
  app.setErrorHandler((error: Error & { code?: string; statusCode?: number; validation?: AjvError[]; validationContext?: string }, request, reply) => {
    // Only Fastify's own errors say something about the request. An SDK error with statusCode 401 is our failure.
    const fromFastify = typeof error.code === "string" && error.code.startsWith("FST_");
    let apiError: ApiError | undefined;
    if (error instanceof ApiError) apiError = error;
    else if (fromFastify && error.validation) apiError = validationError(error.validationContext ?? "body", error.validation, request);
    else if (error.code === "FST_ERR_CTP_INVALID_JSON_BODY" || error.code === "FST_ERR_CTP_EMPTY_JSON_BODY") {
      apiError = new ApiError("MALFORMED_JSON", "The request body is not valid JSON. Fix the syntax and send it again.");
    } else if (error.code === "FST_ERR_CTP_INVALID_MEDIA_TYPE") apiError = new ApiError("UNSUPPORTED_MEDIA_TYPE", "Send the body as application/json.");
    if (apiError) return sendProblem(reply, request.id, apiError);
    if (fromFastify && error.statusCode && error.statusCode >= 400 && error.statusCode < 500) return sendBlank(reply, request.id, error.statusCode);
    // Unknown failure: the cause goes to the log with the request id; the client gets nothing internal.
    log({ level: "error", requestId: request.id, message: error.message, stack: error.stack });
    return sendProblem(reply, request.id, new ApiError("INTERNAL_ERROR", "Something went wrong on our side. Share the requestId with support."));
  });

  // 404 for an unknown route, 405 with Allow when the path exists under other methods.
  const known: { method: string; pattern: RegExp }[] = [];
  app.addHook("onRoute", (route: RouteOptions) => {
    if (!(route.schema as { hide?: boolean } | undefined)?.hide) {
      for (const method of [route.method].flat()) known.push({ method, pattern: new RegExp(`^${route.url.replace(/:[^/]+/g, "[^/]+")}$`) });
    }
  });
  app.setNotFoundHandler((request, reply) => {
    const allow = [...new Set(known.filter((r) => r.pattern.test(request.url.split("?")[0])).map((r) => r.method))];
    return allow.length > 0 ? sendBlank(reply, request.id, 405, { Allow: allow.join(", ") }) : sendBlank(reply, request.id, 404);
  });

  // ---- Access (R-21): a route is public only with `security: []`. Anything else needs a valid token.
  const requireAuth = async (request: FastifyRequest) => {
    const token = /^Bearer +(\S+)$/i.exec(request.headers.authorization ?? "")?.[1]; // the scheme ignores case (RFC 9110)
    const unauthenticated = () =>
      new ApiError("UNAUTHENTICATED", "Send a valid bearer token in the Authorization header.", { headers: { "WWW-Authenticate": 'Bearer realm="api.example.com"' } });
    if (!token) throw unauthenticated();
    let actor: Actor | null;
    try {
      actor = await deps.authenticate(token);
    } catch (error) {
      log({ level: "error", requestId: request.id, message: `authorization failed: ${error instanceof Error ? error.message : String(error)}` });
      throw new ApiError("PERMISSION_DENIED", "Access could not be verified. Try again later."); // failing to authorize denies
    }
    if (!actor) throw unauthenticated();
    actors.set(request, actor);
  };
  const actorOf = (request: FastifyRequest) => actors.get(request) as Actor;
  authHooks.add(requireAuth);

  // Every route goes through here: the hook is derived from the declared access, so a route that forgets
  // `security` is denied at runtime, and assertAccessDeclared refuses to start the app.
  // A route with a body also requires application/json, the same as the Hono base: Fastify skips the parser when the
  // request has no body, and without this a missing Content-Type would reach validation as 422 instead of 415.
  const requireJson = async (request: FastifyRequest) => {
    if (!/^application\/json\s*(;|$)/i.test(request.headers["content-type"] ?? "")) throw new ApiError("UNSUPPORTED_MEDIA_TYPE", "Send the body as application/json.");
  };
  function route(method: string, url: string, schema: Record<string, unknown>, handler: Handler) {
    const open = Array.isArray(schema.security) && schema.security.length === 0;
    const withBody = schema.body !== undefined;
    app.route({ method, url, schema, onRequest: open ? [] : [requireAuth], ...(withBody ? { preValidation: [requireJson] } : {}), handler } as RouteOptions);
  }

  const ensureCan = async (actor: Actor, action: "update" | "cancel", order: Order) => {
    if (deps.can && (await deps.can(actor, action, order)) !== true) throw new ApiError("PERMISSION_DENIED", "You are not allowed to do this with this order.");
  };

  // ---- GET /health: public by declaration -------------------------------------------------
  route(
    "GET",
    "/health",
    {
      operationId: "getHealth",
      summary: "Health check",
      description: "Public liveness probe. Returns 200 while the process runs and exposes no data.",
      security: [],
      response: {
        200: { description: "The service is running.", type: "object", additionalProperties: false, required: ["status"], properties: { status: { type: "string", enum: ["ok"] } } },
        default: eitherResponse("Unexpected error, or an about:blank answer."),
      },
    },
    async () => ({ status: "ok" }),
  );

  // ---- GET /v1/orders ---------------------------------------------------------------------
  route(
    "GET",
    ORDERS,
    {
      operationId: "listOrders",
      summary: "List orders",
      description:
        "Lists the orders of the caller's tenant, newest first, one page at a time. Use when you need to browse orders; use getOrder for one. Requires a bearer token. Only orders of the caller's tenant are returned.",
      security: bearer,
      querystring: {
        type: "object",
        additionalProperties: false,
        properties: {
          limit: { type: "integer", minimum: 1, maximum: 100, default: 25, description: "Page size: 1 to 100." },
          cursor: { type: "string", maxLength: CURSOR_MAX, description: "Opaque cursor from the previous page's nextCursor." },
          status: { type: "string", enum: ["open", "cancelled"], description: "Filter by order status." },
        },
      },
      response: {
        200: { description: "One page of orders.", $ref: "OrderPage#" },
        400: problemResponse("Invalid query parameter, limit above the maximum or invalid cursor."),
        401: problemResponse("Missing or invalid credentials."),
        403: problemResponse("Access could not be verified."),
        default: eitherResponse("Unexpected error, or an about:blank answer."),
      },
    },
    async (request) => {
      const actor = actorOf(request);
      const { limit, cursor, status } = request.query as { limit: number; cursor?: string; status?: Order["status"] };
      const scope: CursorScope = { tenantId: actor.tenantId, actorId: actor.actorId, status };
      const after = cursor ? await readCursor(deps.cursorSecret, scope, cursor) : undefined;
      const rows = await store.list(actor.tenantId, { status, after, limit: limit + 1 });
      const page = rows.slice(0, limit);
      const nextCursor = rows.length > limit ? await signCursor(deps.cursorSecret, scope, page[page.length - 1]) : null;
      return { data: page, nextCursor };
    },
  );

  // ---- POST /v1/orders --------------------------------------------------------------------
  route(
    "POST",
    ORDERS,
    {
      operationId: "createOrder",
      summary: "Create an order",
      description:
        "Creates an order for the caller's tenant. Requires a bearer token and an Idempotency-Key: repeating the same key with the same body returns the first result, the same key with another body is a conflict.",
      security: bearer,
      headers: {
        type: "object",
        required: ["idempotency-key"],
        properties: { "idempotency-key": { type: "string", minLength: 8, maxLength: 128, description: "Unique key per business attempt." } },
      },
      body: NEW_ORDER,
      response: {
        201: orderResponse("Order created.", { Location: { type: "string", description: "Path of the new order (absolute with publicBaseUrl)." }, ETag: { type: "string" } }),
        400: eitherResponse("Malformed JSON, invalid Idempotency-Key header, or a Content-Length that does not match the body."),
        401: problemResponse("Missing or invalid credentials."),
        403: problemResponse("Access could not be verified."),
        409: problemResponse("Idempotency key reused with another body, or request still in progress."),
        413: blankResponse("The body is above 1 MiB."),
        415: problemResponse("The body is not application/json."),
        422: problemResponse("The body violates the schema, including unknown fields."),
        429: { ...problemResponse("Too many live idempotency keys for this caller."), headers: { "Retry-After": { type: "string" } } },
        default: eitherResponse("Unexpected error, or an about:blank answer."),
      },
    },
    async (request, reply) => {
      const actor = actorOf(request);
      const body = request.body as { supplierId: string; items: Order["items"]; note?: string | null };
      const key = request.headers["idempotency-key"] as string;
      const owner = `${actor.tenantId}|${actor.actorId}`;
      const scope = `POST ${ORDERS}|${key}`;
      const hash = await sha256Hex(JSON.stringify(body));
      const created = (order: Order) => reply.code(201).header("Location", locationOf(order)).header("ETag", etagOf(order)).send(order);

      // Reserve the key before any further await: check and set happen in the same tick, so only one request wins.
      const at = now().getTime();
      const entries = reservationsOf(owner, at);
      const seen = entries.get(scope);
      if (seen && seen.hash !== hash) throw new ApiError("IDEMPOTENCY_KEY_REUSED", "This key was already used with a different request body. Use a new key for a new request.");
      if (seen && seen.state === "running") {
        throw new ApiError("IDEMPOTENCY_REQUEST_IN_PROGRESS", "The first request with this key is still running. Wait and send it again.", { headers: { "Retry-After": "1" } });
      }
      if (seen?.order) return created(seen.order);
      if (entries.size >= maxKeys) {
        const wait = Math.max(1, Math.ceil((Math.min(...[...entries.values()].map((e) => e.expiresAt)) - at) / 1000));
        throw new ApiError("RATE_LIMITED", "Too many idempotency keys in use for this caller. Wait for the Retry-After seconds and try again.", { headers: { "Retry-After": String(wait) } });
      }
      entries.set(scope, { hash, state: "running", expiresAt: at + ttlMs });

      let order: Order;
      try {
        order = {
          id: newId(),
          supplierId: body.supplierId,
          items: body.items,
          status: "open",
          note: body.note ?? null,
          version: 1,
          createdAt: now().toISOString(),
          cancelledAt: null,
        };
        await store.insert(actor.tenantId, order);
      } catch (error) {
        entries.delete(scope); // nothing was stored: the client may retry with the same key
        throw error;
      }
      // Stored: from here on nothing releases the key, so a retry replays instead of writing twice.
      entries.set(scope, { hash, state: "done", order, expiresAt: at + ttlMs });
      return created(order);
    },
  );

  // ---- GET /v1/orders/{orderId} -----------------------------------------------------------
  route(
    "GET",
    `${ORDERS}/:orderId`,
    {
      operationId: "getOrder",
      summary: "Get an order",
      description: "Reads one order of the caller's tenant and returns its strong ETag, to be sent back in If-Match on updates. Requires a bearer token. An order of another tenant answers 404.",
      security: bearer,
      params: ORDER_ID_PARAMS,
      response: {
        200: orderResponse("The order.", { ETag: { type: "string" } }),
        401: problemResponse("Missing or invalid credentials."),
        403: problemResponse("Access could not be verified."),
        404: problemResponse("No order with this id is visible to the caller."),
        default: eitherResponse("Unexpected error, or an about:blank answer."),
      },
    },
    async (request, reply) => {
      const order = await store.get(actorOf(request).tenantId, (request.params as { orderId: string }).orderId);
      if (!order) throw orderNotFound();
      return reply.header("ETag", etagOf(order)).send(order);
    },
  );

  // ---- PATCH /v1/orders/{orderId} ---------------------------------------------------------
  route(
    "PATCH",
    `${ORDERS}/:orderId`,
    {
      operationId: "updateOrder",
      summary: "Update an order",
      description:
        "Changes the note of an order. The status is not editable here: cancel with createOrderCancellation. Requires a bearer token and If-Match with the ETag read from getOrder: an old version answers 412, a missing header 428.",
      security: bearer,
      params: ORDER_ID_PARAMS,
      headers: {
        type: "object",
        required: ["if-match"],
        properties: { "if-match": { type: "string", minLength: 1, description: "Strong ETag of the version being edited." } },
      },
      body: { type: "object", additionalProperties: false, properties: { note: { type: ["string", "null"], maxLength: 500 } } },
      response: {
        200: orderResponse("The updated order.", { ETag: { type: "string" } }),
        400: eitherResponse("Malformed JSON, or a Content-Length that does not match the body."),
        401: problemResponse("Missing or invalid credentials."),
        403: problemResponse("Not allowed on this order, or access could not be verified."),
        404: problemResponse("No order with this id is visible to the caller."),
        412: problemResponse("The order changed after it was read."),
        413: blankResponse("The body is above 1 MiB."),
        415: problemResponse("The body is not application/json."),
        422: problemResponse("The body violates the schema, including unknown fields."),
        428: problemResponse("If-Match is required."),
        default: eitherResponse("Unexpected error, or an about:blank answer."),
      },
    },
    async (request, reply) => {
      const actor = actorOf(request);
      const { orderId } = request.params as { orderId: string };
      const body = request.body as { note?: string | null };
      const order = await store.get(actor.tenantId, orderId);
      if (!order) throw orderNotFound();
      await ensureCan(actor, "update", order);
      const conflict = () => new ApiError("ORDER_VERSION_CONFLICT", "The order was changed after you read it. Read it again and retry with the new version.", { params: { orderId } });
      if (!ifMatchAccepts(request.headers["if-match"] as string, etagOf(order))) throw conflict();
      if (body.note === undefined) return reply.header("ETag", etagOf(order)).send(order); // absent field: nothing changes
      const updated: Order = { ...order, note: body.note, version: order.version + 1 };
      if (!(await store.replace(actor.tenantId, updated, order.version))) throw conflict();
      return reply.header("ETag", etagOf(updated)).send(updated);
    },
  );

  // ---- POST /v1/orders/{orderId}/cancellations --------------------------------------------
  route(
    "POST",
    `${ORDERS}/:orderId/cancellations`,
    {
      operationId: "createOrderCancellation",
      summary: "Cancel an order",
      description:
        "Cancels an open order of the caller's tenant and returns it. A business action is its own resource, not an edit of status. Requires a bearer token. An order already cancelled answers 409.",
      security: bearer,
      params: ORDER_ID_PARAMS,
      body: { type: "object", additionalProperties: false, required: ["reason"], properties: { reason: { type: "string", minLength: 1, maxLength: 200 } } },
      response: {
        200: orderResponse("The cancelled order.", { ETag: { type: "string" } }),
        400: eitherResponse("Malformed JSON, or a Content-Length that does not match the body."),
        401: problemResponse("Missing or invalid credentials."),
        403: problemResponse("Not allowed on this order, or access could not be verified."),
        404: problemResponse("No order with this id is visible to the caller."),
        409: problemResponse("The order is already cancelled."),
        413: blankResponse("The body is above 1 MiB."),
        415: problemResponse("The body is not application/json."),
        422: problemResponse("The body violates the schema, including unknown fields."),
        default: eitherResponse("Unexpected error, or an about:blank answer."),
      },
    },
    async (request, reply) => {
      const actor = actorOf(request);
      const { orderId } = request.params as { orderId: string };
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const order = await store.get(actor.tenantId, orderId);
        if (!order) throw orderNotFound();
        await ensureCan(actor, "cancel", order); // before the state: a refused actor learns nothing about it
        if (order.status === "cancelled") {
          throw new ApiError("ORDER_ALREADY_CANCELLED", "The order is already cancelled. Read it to see the current state.", { params: { orderId } });
        }
        const cancelled: Order = { ...order, status: "cancelled", cancelledAt: now().toISOString(), version: order.version + 1 };
        // A concurrent change makes the compare-and-set fail: read again and decide on the fresh state.
        if (await store.replace(actor.tenantId, cancelled, order.version)) return reply.header("ETag", etagOf(cancelled)).send(cancelled);
      }
      throw new ApiError("ORDER_VERSION_CONFLICT", "The order keeps changing. Read it again and retry.", { params: { orderId } });
    },
  );

  // ---- Documentation (R-29): closed unless `docs` is given --------------------------------
  if (deps.docs) {
    const docs = deps.docs;
    // Refusal is the central 404, same as an unknown route. The guard is onRequest of each documentation route, so
    // it runs on whatever path the router decoded to reach it. The URL base is fixed, not the Host the client sent
    // (canAccess still sees every header); a request that cannot be rebuilt is a refusal.
    const docsGuard = async (request: FastifyRequest, reply: FastifyReply) => {
      let web: Request;
      try {
        const headers = new Headers();
        for (const [name, value] of Object.entries(request.headers)) if (value !== undefined) headers.set(name, [value].flat().join(", "));
        web = new Request(`${origin || "http://localhost"}${request.url}`, { method: request.method, headers });
      } catch {
        return reply.callNotFound();
      }
      if (!(await mayServeDocs(web, docs))) return reply.callNotFound();
    };
    docsGuards.add(docsGuard);

    // The plugin serves its own pinned bundle under /docs/js/scalar.js: no CDN. With `url` set it does not
    // expose a second copy of the contract (and its CORS headers) under /docs.
    await app.register(scalar, {
      routePrefix: "/docs",
      configuration: {
        url: "/openapi.json",
        pageTitle: OPENAPI_INFO.title,
        agent: { disabled: true },
        persistAuth: false,
        hideTestRequestButton: production,
        telemetry: false,
      },
      hooks: { onRequest: docsGuard },
    });
    app.get("/openapi.json", { schema: { hide: true }, onRequest: docsGuard }, async () => app.swagger());
    app.get("/llms.txt", { schema: { hide: true }, onRequest: docsGuard }, async (_request, reply) => {
      const spec = app.swagger() as { info: { title: string; description?: string }; paths?: Record<string, Record<string, { operationId?: string; summary?: string }>> };
      const lines = Object.entries(spec.paths ?? {}).flatMap(([path, item]) =>
        Object.entries(item).map(([method, op]) => `- ${method.toUpperCase()} ${path.replace(/\{(\w+)\}/g, "{$1}")}: ${op.operationId} (${op.summary})`),
      );
      return reply.type("text/plain; charset=utf-8").send(`# ${spec.info.title}\n\n> ${spec.info.description}\n\n## Routes\n\n${lines.join("\n")}\n`);
    });
  }

  return app;
}

// R-21: every route declares its access (`security` or `security: []`) and is really protected as declared;
// otherwise the app does not start.
export function assertAccessDeclared(app: FastifyInstance) {
  const missing = violations.get(app) ?? [];
  if (missing.length > 0) throw new Error(`R-21: route without access declaration (security or security: []) or without the protection it declares: ${missing.join(", ")}`);
}

export async function createApp(deps: Deps) {
  const app = await buildApp(deps);
  assertAccessDeclared(app);
  return app;
}
