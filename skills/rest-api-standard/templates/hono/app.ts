// Orders API base for Cloudflare Workers: Hono + @hono/zod-openapi, OpenAPI 3.1, in-memory store.
//
// createApp(deps) builds the app and never listens; the Worker entry is `export default { fetch: app.fetch }`.
// Every dependency (auth, store, clock, log, docs) comes through `deps`, so tests swap them without mocks.
// TypeScript here is erasable only (no enum, no parameter property): Node 22.18+ runs it as is.
import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { RouteConfig } from "@hono/zod-openapi";
import { Scalar } from "@scalar/hono-api-reference";
import type { Context, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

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

// Thrown anywhere in the app; onError is the only place that turns it into a response.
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

// Same titles as Node's STATUS_CODES, so both bases answer the same about:blank body.
const STATUS_TITLES: Record<number, string> = { 404: "Not Found", 405: "Method Not Allowed", 413: "Payload Too Large" };

// about:blank when the status says it all: no code and no detail.
function blankProblem(c: Context<AppEnv>, status: 404 | 405 | 413, headers: Record<string, string> = {}) {
  const body = { type: "about:blank", title: STATUS_TITLES[status], status, requestId: c.get("requestId") };
  return c.body(JSON.stringify(body), status, { "Content-Type": "application/problem+json", ...headers });
}

function problem(c: Context<AppEnv>, error: ApiError) {
  const status = PROBLEMS[error.code][0];
  const body = {
    type: typeOf(error.code),
    title: PROBLEMS[error.code][1],
    status,
    code: error.code,
    detail: error.message,
    ...(error.extra.params ? { params: error.extra.params } : {}),
    ...(error.extra.errors ? { errors: error.extra.errors } : {}),
    requestId: c.get("requestId"),
  };
  return c.body(JSON.stringify(body), status as ContentfulStatusCode, {
    "Content-Type": "application/problem+json",
    ...error.extra.headers,
  });
}

// Public wording for a validation issue. Library messages never reach the client.
type Issue = { code: string; path: PropertyKey[]; origin?: string; minimum?: unknown; maximum?: unknown; values?: unknown[]; keys?: string[]; expected?: string };

const plural = (n: unknown, word: string) => `${n} ${word}${n === 1 || n === 1n ? "" : "s"}`;

function describeIssue(issue: Issue): string {
  const unit = issue.origin === "array" ? "item" : issue.origin === "string" ? "character" : "";
  if (issue.code === "too_small") return unit ? `Must have at least ${plural(issue.minimum, unit)}.` : `Must be at least ${issue.minimum}.`;
  if (issue.code === "too_big") return unit ? `Must have at most ${plural(issue.maximum, unit)}.` : `Must be at most ${issue.maximum}.`;
  if (issue.code === "invalid_value") return `Must be one of: ${(issue.values ?? []).join(", ")}.`;
  if (issue.code === "invalid_type") return `Must be of type ${issue.expected}.`;
  return "Invalid value.";
}

const pointerOf = (path: PropertyKey[]) => path.map((p) => `/${String(p).replaceAll("~", "~0").replaceAll("/", "~1")}`).join("");

// One entry per field; an unknown field (strict object) becomes one entry per unknown key.
function fieldErrors(issues: Issue[]): FieldError[] {
  return issues.flatMap((issue) =>
    issue.code === "unrecognized_keys"
      ? (issue.keys ?? []).map((key) => ({ pointer: pointerOf([...issue.path, key]), detail: "Unknown field." }))
      : [{ pointer: pointerOf(issue.path), detail: describeIssue(issue) }],
  );
}

// The defaultHook throws what this returns; onError renders it.
function validationError(target: string, issues: Issue[], c: Context<AppEnv>): ApiError {
  const errors = fieldErrors(issues);
  if (target === "json") {
    return new ApiError("VALIDATION_FAILED", `The request body has ${plural(errors.length, "invalid field")}. Fix them and send the request again.`, { errors });
  }
  if (target === "query") {
    const tooBig = issues.find((i) => i.code === "too_big" && i.path[0] === "limit");
    if (tooBig) {
      return new ApiError(
        "LIMIT_ABOVE_MAXIMUM",
        `The limit parameter accepts at most ${tooBig.maximum} items per page. Send a smaller limit and use nextCursor to read the rest.`,
        { params: { parameter: "limit", maximum: tooBig.maximum, received: Number(c.req.query("limit")) } },
      );
    }
    const list = errors.map((e) => `${e.pointer.slice(1)}: ${e.detail}`).join(" ");
    return new ApiError("INVALID_QUERY_PARAMETER", `Fix the query parameters and try again. ${list}`, { params: { allowed: ["limit", "cursor", "status"] } });
  }
  if (target === "header") {
    const name = String(issues[0]?.path[0] ?? "header");
    if (name === "if-match") return new ApiError("PRECONDITION_REQUIRED", "Send the current version of the order in the If-Match header.");
    return new ApiError("INVALID_HEADER", `The ${name} header is missing or invalid.`, { params: { header: name } });
  }
  return new ApiError("ORDER_NOT_FOUND", "No order with this id is visible to you. Check the id and try again.");
}

// ---------------------------------------------------------------------------------------------
// Domain and store (memory). A real store keeps the same contract in SQL: unique keys and
// compare-and-set updates are what make writes safe, not the code around them.

const Item = z.strictObject({ sku: z.string().min(1).max(64), quantity: z.number().int().min(1).max(1000) }).openapi("OrderItem");

const Order = z
  .strictObject({
    id: z.string().openapi({ example: "ord_0001" }),
    supplierId: z.string(),
    items: z.array(Item),
    status: z.enum(["open", "cancelled"]),
    note: z.string().nullable(),
    version: z.number().int(),
    createdAt: z.string().openapi({ description: "ISO 8601 UTC instant." }),
    cancelledAt: z.string().nullable(),
  })
  .openapi("Order");

export type Order = z.infer<typeof Order>;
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
  // Contents of dist/browser/standalone.js of the pinned @scalar/api-reference package.
  scalarScript: () => string | Promise<string>;
};

export type Deps = {
  authenticate: (token: string) => Promise<Actor | null> | Actor | null;
  cursorSecret: string;
  store?: OrderStore;
  now?: () => Date;
  newId?: () => string;
  log?: (entry: LogEntry) => void;
  environment?: "production" | "development";
  docs?: Docs; // absent: the three documentation paths do not exist
  // Origin for an absolute Location (https://api.example.com). Absent: Location is a path (RFC 9110 allows a
  // relative reference). Never derived from the request, whose URL in Workers comes from the client's Host.
  publicBaseUrl?: string;
  // Idempotency-Key: deadline (default 24 h) and live keys per actor and tenant (default 1000; above it, 429).
  idempotency?: { ttlMs?: number; maxKeysPerActor?: number };
  // R-09: the one place that decides what an actor may do with one order of their own tenant (another tenant's is
  // already a 404 in the store). Absent: every actor of the tenant may. A throw is a 500, so it denies too.
  can?: (actor: Actor, action: "update" | "cancel", order: Order) => boolean | Promise<boolean>;
};

type AppEnv = { Variables: { requestId: string; actor: Actor } };

const DAY_MS = 24 * 60 * 60 * 1000;
const BODY_LIMIT = 1024 * 1024; // 1 MiB, the same default as Fastify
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
const isDocsPath = (path: string) => DOCS_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

// What protects each app, kept so assertAccessDeclared can compare the declaration with what the router runs.
type Protection = { auth: unknown; docsGate?: unknown; everyRequest: unknown[] };
const protections = new WeakMap<object, Protection>();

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
// Small helpers: ids, hashing, signed cursor (WebCrypto only, so it runs in Workers and Node).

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
// OpenAPI schemas shared by the routes

const Problem = z
  .strictObject({
    type: z.string().openapi({ example: "https://api.example.com/problems/order-not-found" }),
    title: z.string(),
    status: z.number().int(),
    code: z.string().openapi({ example: "ORDER_NOT_FOUND" }),
    detail: z.string(),
    params: z.record(z.string(), z.unknown()).optional(),
    errors: z.array(z.strictObject({ pointer: z.string(), detail: z.string() })).optional(),
    requestId: z.string(),
  })
  .openapi("Problem");

// The other shape the code sends: about:blank carries no code and no detail (404, 405 and 413 are answered this way).
const BlankProblem = z
  .strictObject({
    type: z.literal("about:blank"),
    title: z.string(),
    status: z.number().int(),
    requestId: z.string(),
  })
  .openapi("BlankProblem");

const problemContent = (schema: z.ZodType) => ({ "application/problem+json": { schema } });

// A status the code answers with a coded problem, always (`code` and `detail` present).
const problemResponse = (description: string) => ({ description, content: problemContent(Problem) });
// A status the code answers with about:blank, always.
const blankResponse = (description: string) => ({ description, content: problemContent(BlankProblem) });
// Either shape, told apart by `type` (a coded problem is never about:blank): `default`, for what no status names.
const eitherResponse = (description: string) => ({ description, content: problemContent(z.union([Problem, BlankProblem])) });

const OrderPage = z.strictObject({ data: z.array(Order), nextCursor: z.string().nullable() }).openapi("OrderPage");
const NewOrder = z
  .strictObject({
    supplierId: z.string().min(1).max(64),
    items: z.array(Item).min(1).max(100),
    note: z.string().max(500).nullable().optional(),
  })
  .openapi("NewOrder");
const OrderPatch = z.strictObject({ note: z.string().max(500).nullable().optional() }).openapi("OrderPatch");
const Cancellation = z.strictObject({ reason: z.string().min(1).max(200) }).openapi("Cancellation");

const OrderIdParam = z.object({ orderId: z.string().min(1).max(64) });
const bearer = [{ bearerAuth: [] }];

const ORDERS = "/v1/orders";
const OPENAPI_INFO = { title: "Orders API", version: "1.0.0", description: "Internal contract of the orders service." };

// ---------------------------------------------------------------------------------------------
// The app

export function buildApp(deps: Deps) {
  const store = deps.store ?? createMemoryStore();
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => `ord_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`);
  const log = deps.log ?? ((entry: LogEntry) => console.log(JSON.stringify(entry)));
  const production = (deps.environment ?? "production") === "production";
  const origin = deps.publicBaseUrl === undefined ? "" : originOf(deps.publicBaseUrl);
  const locationOf = (order: Order) => `${origin}${ORDERS}/${order.id}`; // pure: cannot fail after the write
  const ttlMs = deps.idempotency?.ttlMs ?? DAY_MS;
  const maxKeys = deps.idempotency?.maxKeysPerActor ?? 1000;

  // Idempotency-Key reservations, per owner (tenant and actor), then per operation and key. Memory is the example:
  // in production the reservation is a unique key in the database with the same deadline. In Workers a Map lives
  // per isolate, so it gives no atomic reservation across instances; use a database or a Durable Object there.
  type Reservation = { hash: string; state: "running" | "done"; order?: Order; expiresAt: number };
  const idempotency = new Map<string, Map<string, Reservation>>();
  const reservationsOf = (owner: string, at: number) => {
    let entries = idempotency.get(owner);
    if (!entries) idempotency.set(owner, (entries = new Map()));
    for (const [key, entry] of entries) if (entry.expiresAt <= at) entries.delete(key); // past the deadline: reusable
    return entries;
  };

  const app = new OpenAPIHono<AppEnv>({
    // Validation failures are thrown as ApiError and rendered by onError, like every other failure.
    defaultHook: (result, c) => {
      if (!result.success) throw validationError(result.target, result.error.issues as Issue[], c);
    },
  });
  app.openAPIRegistry.registerComponent("securitySchemes", "bearerAuth", { type: "http", scheme: "bearer" });

  // Request id: accepted when well formed, generated otherwise; it is the only place that sets it.
  const assignRequestId: MiddlewareHandler<AppEnv> = async (c, next) => {
    const incoming = c.req.header("x-request-id");
    const requestId = incoming && /^[A-Za-z0-9_-]{8,64}$/.test(incoming) ? incoming : `req_${crypto.randomUUID()}`;
    c.set("requestId", requestId);
    await next();
    c.res.headers.set("X-Request-Id", requestId);
    log({ level: c.res.status >= 500 ? "error" : "info", requestId, method: c.req.method, path: new URL(c.req.url).pathname, status: c.res.status });
  };
  app.use("*", assignRequestId);

  // Access (R-21): a route is public only with `security: []`. Anything else, declared or not, needs a valid token.
  const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
    const token = /^Bearer +(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1]; // the scheme ignores case (RFC 9110)
    const unauthenticated = () =>
      new ApiError("UNAUTHENTICATED", "Send a valid bearer token in the Authorization header.", { headers: { "WWW-Authenticate": 'Bearer realm="api.example.com"' } });
    if (!token) throw unauthenticated();
    let actor: Actor | null;
    try {
      actor = await deps.authenticate(token);
    } catch (error) {
      log({ level: "error", requestId: c.get("requestId"), message: `authorization failed: ${error instanceof Error ? error.message : String(error)}` });
      throw new ApiError("PERMISSION_DENIED", "Access could not be verified. Try again later."); // failing to authorize denies
    }
    if (!actor) throw unauthenticated();
    c.set("actor", actor);
    await next();
  };

  const requireJson: MiddlewareHandler<AppEnv> = async (c, next) => {
    if (!/^application\/json\s*(;|$)/i.test(c.req.header("content-type") ?? "")) {
      throw new ApiError("UNSUPPORTED_MEDIA_TYPE", "Send the body as application/json.");
    }
    await next();
  };

  // Hono reads any body size by default: above 1 MiB the request stops here with 413, before parsing.
  const limitBody = bodyLimit({ maxSize: BODY_LIMIT, onError: (c) => blankProblem(c as Context<AppEnv>, 413) });

  // Every route goes through here: the middleware is derived from the declared access, so a route that forgets
  // `security` is denied at runtime, and assertAccessDeclared refuses to start the app.
  function route<P extends string, R extends Omit<RouteConfig, "path" | "middleware"> & { path: P }>(config: R) {
    const open = Array.isArray(config.security) && config.security.length === 0;
    const withBody = config.request?.body !== undefined;
    return createRoute({ ...config, middleware: [...(open ? [] : [requireAuth]), ...(withBody ? [requireJson, limitBody] : [])] });
  }

  const ensureCan = async (actor: Actor, action: "update" | "cancel", order: Order) => {
    if (deps.can && (await deps.can(actor, action, order)) !== true) throw new ApiError("PERMISSION_DENIED", "You are not allowed to do this with this order.");
  };

  // ---- GET /health: public by declaration -------------------------------------------------
  app.openapi(
    route({
      method: "get",
      path: "/health",
      operationId: "getHealth",
      summary: "Health check",
      description: "Public liveness probe. Returns 200 while the process runs and exposes no data.",
      security: [],
      responses: {
        200: { description: "The service is running.", content: { "application/json": { schema: z.strictObject({ status: z.literal("ok") }) } } },
        default: eitherResponse("Unexpected error, or an about:blank answer."),
      },
    }),
    (c) => c.json({ status: "ok" as const }, 200),
  );

  // ---- GET /v1/orders ---------------------------------------------------------------------
  app.openapi(
    route({
      method: "get",
      path: ORDERS,
      operationId: "listOrders",
      summary: "List orders",
      description:
        "Lists the orders of the caller's tenant, newest first, one page at a time. Use when you need to browse orders; use getOrder for one. Requires a bearer token. Only orders of the caller's tenant are returned.",
      security: bearer,
      request: {
        query: z.strictObject({
          limit: z.coerce.number().int().min(1).max(100).default(25).openapi({ description: "Page size: 1 to 100." }),
          cursor: z.string().max(CURSOR_MAX).optional().openapi({ description: "Opaque cursor from the previous page's nextCursor." }),
          status: z.enum(["open", "cancelled"]).optional().openapi({ description: "Filter by order status." }),
        }),
      },
      responses: {
        200: { description: "One page of orders.", content: { "application/json": { schema: OrderPage } } },
        400: problemResponse("Invalid query parameter, limit above the maximum or invalid cursor."),
        401: problemResponse("Missing or invalid credentials."),
        403: problemResponse("Access could not be verified."),
        default: eitherResponse("Unexpected error, or an about:blank answer."),
      },
    }),
    async (c) => {
      const actor = c.get("actor");
      const { limit, cursor, status } = c.req.valid("query");
      const scope: CursorScope = { tenantId: actor.tenantId, actorId: actor.actorId, status };
      const after = cursor ? await readCursor(deps.cursorSecret, scope, cursor) : undefined;
      const rows = await store.list(actor.tenantId, { status, after, limit: limit + 1 });
      const page = rows.slice(0, limit);
      const nextCursor = rows.length > limit ? await signCursor(deps.cursorSecret, scope, page[page.length - 1]) : null;
      return c.json({ data: page, nextCursor }, 200);
    },
  );

  // ---- POST /v1/orders --------------------------------------------------------------------
  app.openapi(
    route({
      method: "post",
      path: ORDERS,
      operationId: "createOrder",
      summary: "Create an order",
      description:
        "Creates an order for the caller's tenant. Requires a bearer token and an Idempotency-Key: repeating the same key with the same body returns the first result, the same key with another body is a conflict.",
      security: bearer,
      request: {
        headers: z.object({ "idempotency-key": z.string().min(8).max(128).openapi({ description: "Unique key per business attempt." }) }),
        body: { required: true, content: { "application/json": { schema: NewOrder } } },
      },
      responses: {
        201: {
          description: "Order created.",
          headers: z.object({ Location: z.string().openapi({ description: "Path of the new order (absolute with publicBaseUrl)." }), ETag: z.string() }),
          content: { "application/json": { schema: Order } },
        },
        400: problemResponse("Malformed JSON or invalid Idempotency-Key header."),
        401: problemResponse("Missing or invalid credentials."),
        403: problemResponse("Access could not be verified."),
        409: problemResponse("Idempotency key reused with another body, or request still in progress."),
        413: blankResponse("The body is above 1 MiB."),
        415: problemResponse("The body is not application/json."),
        422: problemResponse("The body violates the schema, including unknown fields."),
        429: { ...problemResponse("Too many live idempotency keys for this caller."), headers: z.object({ "Retry-After": z.string() }) },
        default: eitherResponse("Unexpected error, or an about:blank answer."),
      },
    }),
    async (c) => {
      const actor = c.get("actor");
      const body = c.req.valid("json");
      const key = c.req.valid("header")["idempotency-key"];
      const owner = `${actor.tenantId}|${actor.actorId}`;
      const scope = `POST ${ORDERS}|${key}`;
      const hash = await sha256Hex(JSON.stringify(body));
      const created = (order: Order) => c.json(order, 201, { Location: locationOf(order), ETag: etagOf(order) });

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
  app.openapi(
    route({
      method: "get",
      path: `${ORDERS}/{orderId}`,
      operationId: "getOrder",
      summary: "Get an order",
      description: "Reads one order of the caller's tenant and returns its strong ETag, to be sent back in If-Match on updates. Requires a bearer token. An order of another tenant answers 404.",
      security: bearer,
      request: { params: OrderIdParam },
      responses: {
        200: { description: "The order.", headers: z.object({ ETag: z.string() }), content: { "application/json": { schema: Order } } },
        401: problemResponse("Missing or invalid credentials."),
        403: problemResponse("Access could not be verified."),
        404: problemResponse("No order with this id is visible to the caller."),
        default: eitherResponse("Unexpected error, or an about:blank answer."),
      },
    }),
    async (c) => {
      const { orderId } = c.req.valid("param");
      const order = await store.get(c.get("actor").tenantId, orderId);
      if (!order) throw orderNotFound();
      return c.json(order, 200, { ETag: etagOf(order) });
    },
  );

  // ---- PATCH /v1/orders/{orderId} ---------------------------------------------------------
  app.openapi(
    route({
      method: "patch",
      path: `${ORDERS}/{orderId}`,
      operationId: "updateOrder",
      summary: "Update an order",
      description:
        "Changes the note of an order. The status is not editable here: cancel with createOrderCancellation. Requires a bearer token and If-Match with the ETag read from getOrder: an old version answers 412, a missing header 428.",
      security: bearer,
      request: {
        params: OrderIdParam,
        headers: z.object({ "if-match": z.string().min(1).openapi({ description: "Strong ETag of the version being edited." }) }),
        body: { required: true, content: { "application/json": { schema: OrderPatch } } },
      },
      responses: {
        200: { description: "The updated order.", headers: z.object({ ETag: z.string() }), content: { "application/json": { schema: Order } } },
        400: problemResponse("Malformed JSON."),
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
    }),
    async (c) => {
      const actor = c.get("actor");
      const { orderId } = c.req.valid("param");
      const body = c.req.valid("json");
      const ifMatch = c.req.valid("header")["if-match"];
      const order = await store.get(actor.tenantId, orderId);
      if (!order) throw orderNotFound();
      await ensureCan(actor, "update", order);
      const conflict = () => new ApiError("ORDER_VERSION_CONFLICT", "The order was changed after you read it. Read it again and retry with the new version.", { params: { orderId } });
      if (!ifMatchAccepts(ifMatch, etagOf(order))) throw conflict();
      if (body.note === undefined) return c.json(order, 200, { ETag: etagOf(order) }); // absent field: nothing changes
      const updated: Order = { ...order, note: body.note, version: order.version + 1 };
      if (!(await store.replace(actor.tenantId, updated, order.version))) throw conflict();
      return c.json(updated, 200, { ETag: etagOf(updated) });
    },
  );

  // ---- POST /v1/orders/{orderId}/cancellations --------------------------------------------
  app.openapi(
    route({
      method: "post",
      path: `${ORDERS}/{orderId}/cancellations`,
      operationId: "createOrderCancellation",
      summary: "Cancel an order",
      description:
        "Cancels an open order of the caller's tenant and returns it. A business action is its own resource, not an edit of status. Requires a bearer token. An order already cancelled answers 409.",
      security: bearer,
      request: {
        params: OrderIdParam,
        body: { required: true, content: { "application/json": { schema: Cancellation } } },
      },
      responses: {
        200: { description: "The cancelled order.", headers: z.object({ ETag: z.string() }), content: { "application/json": { schema: Order } } },
        400: problemResponse("Malformed JSON."),
        401: problemResponse("Missing or invalid credentials."),
        403: problemResponse("Not allowed on this order, or access could not be verified."),
        404: problemResponse("No order with this id is visible to the caller."),
        409: problemResponse("The order is already cancelled."),
        413: blankResponse("The body is above 1 MiB."),
        415: problemResponse("The body is not application/json."),
        422: problemResponse("The body violates the schema, including unknown fields."),
        default: eitherResponse("Unexpected error, or an about:blank answer."),
      },
    }),
    async (c) => {
      const actor = c.get("actor");
      const { orderId } = c.req.valid("param");
      c.req.valid("json");
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const order = await store.get(actor.tenantId, orderId);
        if (!order) throw orderNotFound();
        await ensureCan(actor, "cancel", order); // before the state: a refused actor learns nothing about it
        if (order.status === "cancelled") {
          throw new ApiError("ORDER_ALREADY_CANCELLED", "The order is already cancelled. Read it to see the current state.", { params: { orderId } });
        }
        const cancelled: Order = { ...order, status: "cancelled", cancelledAt: now().toISOString(), version: order.version + 1 };
        // A concurrent change makes the compare-and-set fail: read again and decide on the fresh state.
        if (await store.replace(actor.tenantId, cancelled, order.version)) return c.json(cancelled, 200, { ETag: etagOf(cancelled) });
      }
      throw new ApiError("ORDER_VERSION_CONFLICT", "The order keeps changing. Read it again and retry.", { params: { orderId } });
    },
  );

  // ---- Documentation (R-29): closed unless `docs` is given --------------------------------
  // The server comes from configuration, like Location, never from the Host of the request.
  const apiDocument = (_c?: Context<AppEnv>) => ({ openapi: "3.1.0" as const, info: OPENAPI_INFO, servers: [{ url: origin || "/" }] });

  let docsGate: MiddlewareHandler<AppEnv> | undefined;
  if (deps.docs) {
    const docs = deps.docs;
    // Registered before the routes below, so it runs first. Refusal is the central 404, same as an unknown route.
    // c.req.path is the path the router matches: already percent-decoded (/%6Fpenapi.json is /openapi.json), while
    // new URL(c.req.url).pathname keeps the encoding and would let the encoded form skip the check.
    docsGate = async (c, next) => {
      if (isDocsPath(c.req.path) && !(await mayServeDocs(c.req.raw, docs))) return c.notFound();
      await next();
    };
    app.use("*", docsGate);
    app.doc31("/openapi.json", apiDocument);
    app.get("/llms.txt", (c) => {
      const spec = app.getOpenAPI31Document(apiDocument(c));
      const lines = Object.entries(spec.paths ?? {}).flatMap(([path, item]) =>
        Object.entries(item as Record<string, { operationId?: string; summary?: string }>).map(([method, op]) => `- ${method.toUpperCase()} ${path}: ${op.operationId} (${op.summary})`),
      );
      return c.text(`# ${spec.info.title}\n\n> ${spec.info.description}\n\n## Routes\n\n${lines.join("\n")}\n`);
    });
    app.get(
      "/docs",
      Scalar({
        url: "/openapi.json",
        pageTitle: OPENAPI_INFO.title,
        cdn: "/docs/scalar.js", // the script comes from this project, never from a CDN
        agent: { disabled: true },
        persistAuth: false,
        hideTestRequestButton: production,
        telemetry: false,
      }),
    );
    app.get("/docs/scalar.js", async (c) => c.body(await docs.scalarScript(), 200, { "Content-Type": "application/javascript; charset=utf-8" }));
  }

  // ---- Central error handling -------------------------------------------------------------
  app.onError((error, c) => {
    if (error instanceof ApiError) return problem(c, error);
    if (error instanceof HTTPException && error.status === 400) return problem(c, new ApiError("MALFORMED_JSON", "The request body is not valid JSON. Fix the syntax and send it again."));
    // Unknown failure: the cause goes to the log with the request id; the client gets nothing internal.
    log({ level: "error", requestId: c.get("requestId"), message: error.message, stack: error.stack });
    return problem(c, new ApiError("INTERNAL_ERROR", "Something went wrong on our side. Share the requestId with support."));
  });

  // 404 for an unknown route, 405 with Allow when the path exists under other methods.
  app.notFound((c) => {
    const path = c.req.path; // the decoded path the router saw
    const allow = new Set<string>();
    for (const definition of app.openAPIRegistry.definitions) {
      if (definition.type !== "route") continue;
      const pattern = new RegExp(`^${definition.route.path.replace(/\{[^/]+\}/g, "[^/]+")}$`);
      if (pattern.test(path)) allow.add(definition.route.method.toUpperCase());
    }
    return allow.size > 0 ? blankProblem(c, 405, { Allow: [...allow].join(", ") }) : blankProblem(c, 404);
  });

  // A middleware of your own for every request goes in this list: any other use() or all() refuses the start.
  protections.set(app, { auth: requireAuth, docsGate, everyRequest: [assignRequestId] });
  return app;
}

const orderNotFound = () => new ApiError("ORDER_NOT_FOUND", "No order with this id is visible to you. Check the id and try again.");

// R-21: every route declares its access (`security` or `security: []`) and is really protected as declared;
// otherwise the app does not start. It reads app.routes, what the router runs, not only the OpenAPI registry, so
// app.get(), app.all() or createRoute() outside route() are refused too.
export function assertAccessDeclared(app: ReturnType<typeof buildApp>) {
  const { auth, docsGate, everyRequest } = protections.get(app) as Protection;
  const declared = new Map<string, unknown>();
  const missing = new Set<string>();
  for (const definition of app.openAPIRegistry.definitions) {
    if (definition.type !== "route") continue;
    const { method, path, security } = definition.route;
    const key = `${method.toUpperCase()} ${path.replace(/\{([^/}]+)\}/g, ":$1")}`;
    declared.set(key, security);
    if (!Array.isArray(security)) missing.add(key);
  }
  const seen = new Set<string>();
  let gated = false;
  for (const { method, path, handler } of app.routes) {
    if (method === "ALL") {
      if (docsGate && handler === docsGate) gated = true;
      else if (!everyRequest.includes(handler)) missing.add(`ALL ${path}`);
      continue;
    }
    const key = `${method} ${path}`;
    if (seen.has(key)) continue; // the first handler of a chain runs before the others: it is the one that protects
    seen.add(key);
    if (gated && method === "GET" && isDocsPath(path)) continue; // behind the documentation gate
    const security = declared.get(key);
    if (!Array.isArray(security) || (security.length > 0 && handler !== auth)) missing.add(key);
  }
  if (missing.size > 0) throw new Error(`R-21: route without access declaration (security or security: []) or without the protection it declares: ${[...missing].join(", ")}. Middleware for every request goes in everyRequest.`);
}

export function createApp(deps: Deps) {
  const app = buildApp(deps);
  assertAccessDeclared(app);
  return app;
}
