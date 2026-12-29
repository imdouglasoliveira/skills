// Contract tests for the Fastify base. Run: node --test app.test.ts
// Same cases as the Hono base: the HTTP contract is one. Every error answer goes through expectProblem.
import assert from "node:assert/strict";
import test from "node:test";
import { assertAccessDeclared, buildApp, createApp, createMemoryStore, mayServeDocs } from "./app.ts";
import type { Deps, LogEntry, OrderStore } from "./app.ts";

const TYPE_BASE = "https://api.example.com/problems/";
const ACTORS: Record<string, { actorId: string; tenantId: string }> = {
  "token-a": { actorId: "u1", tenantId: "t1" },
  "token-a2": { actorId: "u2", tenantId: "t1" },
  "token-b": { actorId: "u3", tenantId: "t2" },
  "token-c": { actorId: "u1", tenantId: "t2" }, // same actor id as token-a, other tenant
};
const GOOD = { supplierId: "sup_1", items: [{ sku: "A-100", quantity: 2 }] };
const MiB = 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;

type Reply = { status: number; headers: Record<string, string | string[] | number | undefined>; json: any; text: string };
type Options = { token?: string | null; headers?: Record<string, string>; body?: unknown; raw?: string; contentType?: string };

const header = (reply: Reply, name: string) => (reply.headers[name] === undefined ? null : String(reply.headers[name]));

async function setup(overrides: Partial<Deps> = {}) {
  const logs: LogEntry[] = [];
  let seconds = 0;
  let sequence = 0;
  const deps: Deps = {
    authenticate: (token) => ACTORS[token] ?? null,
    cursorSecret: "test-only-secret",
    now: () => new Date(Date.UTC(2027, 0, 1, 10, 0, seconds++)),
    newId: () => `ord_${String(++sequence).padStart(4, "0")}`,
    log: (entry) => logs.push(entry),
    environment: "production",
    ...overrides,
  };
  const app = await createApp(deps);
  async function call(method: string, path: string, options: Options = {}): Promise<Reply> {
    const headers: Record<string, string> = { ...options.headers };
    if (options.token !== null) headers.authorization = `Bearer ${options.token ?? "token-a"}`;
    let payload: string | undefined;
    if (options.raw !== undefined) payload = options.raw;
    else if (options.body !== undefined) payload = JSON.stringify(options.body);
    if (payload !== undefined) headers["content-type"] = options.contentType ?? "application/json";
    const response = await app.inject({ method: method as "GET", url: path, headers, payload });
    let json: any;
    try {
      json = JSON.parse(response.body);
    } catch {
      json = undefined;
    }
    return { status: response.statusCode, headers: response.headers, json, text: response.body };
  }
  let keys = 0;
  const create = (body: unknown = GOOD, key = `key-${++keys}-abcdef`, options: Options = {}) =>
    call("POST", "/v1/orders", { ...options, body, headers: { "idempotency-key": key, ...options.headers } });
  return { app, call, create, logs, deps };
}

// RFC 9457 in the shape of the skill: about:blank has no code and no detail; the others have both.
function expectProblem(reply: Reply, status: number, code?: string) {
  assert.equal(reply.status, status, reply.text);
  assert.match(header(reply, "content-type") ?? "", /^application\/problem\+json(; charset=utf-8)?$/, `content-type of ${status}`);
  const body = reply.json;
  assert.equal(body.status, status);
  assert.equal(typeof body.title, "string");
  assert.equal(body.requestId, header(reply, "x-request-id"));
  if (code === undefined) {
    assert.equal(body.type, "about:blank");
    assert.deepEqual(Object.keys(body).sort(), ["requestId", "status", "title", "type"]);
    return body;
  }
  assert.equal(body.code, code);
  assert.equal(body.type, TYPE_BASE + code.toLowerCase().replaceAll("_", "-"));
  assert.ok(typeof body.detail === "string" && body.detail.length > 0, "detail");
  assert.doesNotMatch(body.detail, /ajv|must NOT have|FST_ERR|ECONN|stack/i, "no library or internal text in detail");
  return body;
}

// ---------------------------------------------------------------------------------------------
// Access (R-21) and authentication

test("GET /health is public and declares security: []", async () => {
  const { call } = await setup();
  const reply = await call("GET", "/health", { token: null });
  assert.equal(reply.status, 200);
  assert.deepEqual(reply.json, { status: "ok" });
});

test("401 with WWW-Authenticate when the token is missing, malformed or unknown", async () => {
  const { call } = await setup();
  for (const options of [{ token: null }, { token: null, headers: { authorization: "Basic abc" } }, { token: "nope" }]) {
    const reply = await call("GET", "/v1/orders", options);
    expectProblem(reply, 401, "UNAUTHENTICATED");
    assert.match(header(reply, "www-authenticate") ?? "", /^Bearer realm="/);
  }
});

test("the Bearer scheme is matched without regard to case (RFC 9110)", async () => {
  const { call } = await setup();
  for (const authorization of ["bearer token-a", "BEARER token-a", "Bearer token-a"]) {
    assert.equal((await call("GET", "/v1/orders", { token: null, headers: { authorization } })).status, 200, authorization);
  }
});

test("failing to authorize denies: the handler never runs", async () => {
  let reads = 0;
  const store = createMemoryStore();
  const counting: OrderStore = { ...store, list: async (...args) => (reads++, store.list(...args)) };
  const { call, logs } = await setup({
    authenticate: () => {
      throw new Error("permission cache unavailable");
    },
    store: counting,
  });
  const reply = await call("GET", "/v1/orders");
  expectProblem(reply, 403, "PERMISSION_DENIED");
  assert.equal(reads, 0);
  assert.ok(!reply.text.includes("permission cache"), "internal cause stays out of the answer");
  assert.ok(logs.some((l) => l.level === "error" && /permission cache/.test(l.message ?? "")), "and goes to the log");
});

test("an app with a route that declares no access does not start (R-21)", async () => {
  const app = await buildApp({ authenticate: () => null, cursorSecret: "x" });
  assert.doesNotThrow(() => assertAccessDeclared(app));
  app.route({ method: "GET", url: "/v1/loose", handler: async () => ({}) });
  assert.throws(() => assertAccessDeclared(app), /R-21.*GET \/v1\/loose/);
});

test("a route that declares a bearer token but does not check it refuses the start (R-21)", async () => {
  const app = await buildApp({ authenticate: () => null, cursorSecret: "x" });
  app.get("/v1/declared", { schema: { security: [{ bearerAuth: [] }] } }, async () => ({}));
  assert.throws(() => assertAccessDeclared(app), /R-21.*GET \/v1\/declared/);
});

test("an outside error carrying a 4xx statusCode or a validation list is our 500, with the cause in the log", async () => {
  for (const extra of [{ statusCode: 401, code: "api_key_expired" }, { statusCode: 404 }, { statusCode: 400, validation: [] }]) {
    const failure = Object.assign(new Error("upstream credential expired"), extra);
    const { call, logs } = await setup({ store: { ...createMemoryStore(), get: async () => Promise.reject(failure) } });
    const reply = await call("GET", "/v1/orders/ord_0001");
    expectProblem(reply, 500, "INTERNAL_ERROR");
    assert.ok(!reply.text.includes("credential expired"), "internal cause stays out of the answer");
    assert.ok(logs.some((entry) => entry.level === "error" && entry.message === "upstream credential expired"), JSON.stringify(extra));
  }
});

test("every operation of the emitted OpenAPI declares access; only /health is public; no global security", async () => {
  const { call } = await setup({ docs: { canAccess: () => true } });
  const reply = await call("GET", "/openapi.json", { token: null });
  assert.equal(reply.status, 200);
  assert.match(reply.json.openapi, /^3\.1\./);
  assert.equal(reply.json.security, undefined, "no global security: each route declares its own");
  const seen: string[] = [];
  for (const [path, item] of Object.entries<any>(reply.json.paths)) {
    for (const [method, operation] of Object.entries<any>(item)) {
      seen.push(`${method.toUpperCase()} ${path}`);
      assert.ok(Array.isArray(operation.security), `${method} ${path} declares access`);
      assert.equal(operation.security.length === 0, path === "/health", `${method} ${path}`);
    }
  }
  assert.deepEqual(seen.sort(), ["GET /health", "GET /v1/orders", "GET /v1/orders/{orderId}", "PATCH /v1/orders/{orderId}", "POST /v1/orders", "POST /v1/orders/{orderId}/cancellations"]);
});

test("the permission point refuses an action on one order with 403 and changes nothing (R-09)", async () => {
  const { create, call } = await setup({ can: (actor) => actor.actorId === "u1" });
  await create();
  const headers = { "if-match": '"v1"' };
  expectProblem(await call("PATCH", "/v1/orders/ord_0001", { token: "token-a2", body: { note: "x" }, headers }), 403, "PERMISSION_DENIED");
  expectProblem(await call("POST", "/v1/orders/ord_0001/cancellations", { token: "token-a2", body: { reason: "x" } }), 403, "PERMISSION_DENIED");
  const order = (await call("GET", "/v1/orders/ord_0001", { token: "token-a2" })).json;
  assert.deepEqual([order.version, order.status, order.note], [1, "open", null]);
  assert.equal((await call("PATCH", "/v1/orders/ord_0001", { body: { note: "x" }, headers })).status, 200);
  assert.equal((await call("POST", "/v1/orders/ord_0001/cancellations", { body: { reason: "x" } })).status, 200);
});

// ---------------------------------------------------------------------------------------------
// POST /v1/orders

test("POST /v1/orders: 201 with Location and a strong ETag", async () => {
  const { create, call } = await setup();
  const reply = await create();
  assert.equal(reply.status, 201, reply.text);
  assert.equal(header(reply, "location"), "/v1/orders/ord_0001");
  assert.match(header(reply, "etag") ?? "", /^"[^"]+"$/);
  assert.equal(reply.json.status, "open");
  assert.equal(reply.json.version, 1);
  assert.equal((await call("GET", "/v1/orders/ord_0001")).status, 200);
});

test("POST /v1/orders: Location is a relative path by default, absolute only from publicBaseUrl, never from the Host header", async () => {
  const plain = await setup();
  const evil = await plain.create(GOOD, "host-key-0001", { headers: { host: "evil.example.com" } });
  assert.equal(evil.status, 201, evil.text);
  assert.equal(header(evil, "location"), "/v1/orders/ord_0001");
  const based = await setup({ publicBaseUrl: "https://api.example.com" });
  const reply = await based.create(GOOD, "host-key-0002", { headers: { host: "evil.example.com" } });
  assert.equal(header(reply, "location"), "https://api.example.com/v1/orders/ord_0001");
  for (const bad of ["not a url", "ftp://api.example.com", "https://api.example.com/v1", "https://api.example.com?x=1", "https://user:secret@api.example.com"]) {
    await assert.rejects(setup({ publicBaseUrl: bad }), /publicBaseUrl/, bad);
  }
});

// A malformed Host used to make the Location throw after the insert: 500, key released, and the retry created a duplicate.
test("POST /v1/orders: a malformed Host neither fails the write nor releases the key", async () => {
  const { create, call } = await setup();
  const first = await create(GOOD, "host-key-0003", { headers: { host: "a b" } });
  assert.equal(first.status, 201, first.text);
  assert.equal(header(first, "location"), "/v1/orders/ord_0001");
  const retry = await create(GOOD, "host-key-0003");
  assert.equal(retry.status, 201);
  assert.equal(retry.json.id, first.json.id, "the retry is a replay");
  assert.equal((await call("GET", "/v1/orders")).json.data.length, 1, "no duplicate");
});

test("a body above 1 MiB is 413 about:blank; just below the limit it is read and validated", async () => {
  const { create, call } = await setup();
  expectProblem(await create({ ...GOOD, note: "x".repeat(MiB) }), 413);
  expectProblem(await create({ ...GOOD, note: "x".repeat(MiB - 200) }), 422, "VALIDATION_FAILED");
  await create();
  expectProblem(await call("POST", "/v1/orders/ord_0001/cancellations", { body: { reason: "x".repeat(MiB) } }), 413);
});

test("POST /v1/orders: unknown field is refused with 422 and a pointer (R-23)", async () => {
  const { create } = await setup();
  const reply = await create({ ...GOOD, color: "red", items: [{ sku: "A", quantity: 1, extra: true }] });
  const body = expectProblem(reply, 422, "VALIDATION_FAILED");
  assert.deepEqual(body.errors.map((e: any) => e.pointer).sort(), ["/color", "/items/0/extra"]);
  assert.ok(body.errors.every((e: any) => e.detail === "Unknown field."));
});

test("POST /v1/orders: schema violations list each field; library wording never shows", async () => {
  const { create } = await setup();
  const body = expectProblem(await create({ supplierId: "", items: [] }), 422, "VALIDATION_FAILED");
  assert.deepEqual(body.errors.map((e: any) => e.pointer).sort(), ["/items", "/supplierId"]);
  assert.ok(body.errors.find((e: any) => e.pointer === "/items").detail.includes("at least 1 item"));
});

test("POST /v1/orders: Idempotency-Key is required (400)", async () => {
  const { call } = await setup();
  const reply = await call("POST", "/v1/orders", { body: GOOD });
  expectProblem(reply, 400, "INVALID_HEADER");
});

test("Idempotency-Key: same key and body replays the first result without a second order", async () => {
  const { create, call } = await setup();
  const first = await create(GOOD, "retry-key-0001");
  const again = await create(GOOD, "retry-key-0001");
  assert.equal(again.status, 201);
  assert.deepEqual(again.json, first.json);
  assert.equal(header(again, "location"), header(first, "location"));
  assert.equal((await call("GET", "/v1/orders")).json.data.length, 1);
});

test("Idempotency-Key: same key with another body is 409", async () => {
  const { create } = await setup();
  await create(GOOD, "retry-key-0002");
  expectProblem(await create({ ...GOOD, supplierId: "sup_2" }, "retry-key-0002"), 409, "IDEMPOTENCY_KEY_REUSED");
});

test("Idempotency-Key: the key is scoped by tenant, so another tenant is another key", async () => {
  const { create } = await setup();
  const mine = await create(GOOD, "shared-key-0001");
  const theirs = await create({ ...GOOD, supplierId: "sup_9" }, "shared-key-0001", { token: "token-b" });
  assert.equal(mine.status, 201);
  assert.equal(theirs.status, 201);
  assert.notEqual(mine.json.id, theirs.json.id);
});

test("Idempotency-Key: the same actor id in another tenant, same key and body, is a new order and never a replay", async () => {
  const { create, call } = await setup();
  const mine = await create(GOOD, "tenant-key-0001");
  const theirs = await create(GOOD, "tenant-key-0001", { token: "token-c" });
  assert.equal(theirs.status, 201, theirs.text);
  assert.notEqual(theirs.json.id, mine.json.id);
  assert.equal((await call("GET", `/v1/orders/${theirs.json.id}`, { token: "token-c" })).status, 200);
  assert.equal((await call("GET", "/v1/orders")).json.data.length, 1, "the first tenant still has one order");
});

test("Idempotency-Key: kept for 24 hours by default, then the key may be reused", async () => {
  let clock = Date.UTC(2027, 0, 1, 10, 0, 0);
  const { create } = await setup({ now: () => new Date(clock) });
  const first = await create(GOOD, "ttl-key-0001");
  clock += DAY - 1;
  expectProblem(await create({ ...GOOD, supplierId: "sup_2" }, "ttl-key-0001"), 409, "IDEMPOTENCY_KEY_REUSED");
  assert.deepEqual((await create(GOOD, "ttl-key-0001")).json, first.json, "still a replay just before the deadline");
  clock += 1;
  const reused = await create({ ...GOOD, supplierId: "sup_2" }, "ttl-key-0001");
  assert.equal(reused.status, 201, reused.text);
  assert.notEqual(reused.json.id, first.json.id);
});

test("Idempotency-Key: the deadline and the cap come from deps; above the cap 429 RATE_LIMITED with Retry-After", async () => {
  let clock = Date.UTC(2027, 0, 1, 10, 0, 0);
  const { create } = await setup({ now: () => new Date(clock), idempotency: { ttlMs: 60_000, maxKeysPerActor: 2 } });
  await create(GOOD, "cap-key-0001");
  clock += 10_000;
  await create(GOOD, "cap-key-0002");
  const over = await create(GOOD, "cap-key-0003");
  expectProblem(over, 429, "RATE_LIMITED");
  assert.equal(header(over, "retry-after"), "50", "seconds until the oldest key expires");
  assert.equal((await create(GOOD, "cap-key-0001")).status, 201, "a replay is not a new key");
  assert.equal((await create(GOOD, "cap-key-0009", { token: "token-a2" })).status, 201, "the cap is per actor");
  clock += 50_000;
  assert.equal((await create(GOOD, "cap-key-0003")).status, 201, "after ttlMs the oldest key expired and freed a place");
  expectProblem(await create({ ...GOOD, supplierId: "sup_2" }, "cap-key-0002"), 409, "IDEMPOTENCY_KEY_REUSED");
});

// A concurrent case can wait forever on a gate when the guard it proves is removed: the timeout turns that into a red test.
test("Idempotency-Key: a simultaneous repeat is 409 with Retry-After, then the result is replayed", { timeout: 5000 }, async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let inserting: () => void = () => {};
  const started = new Promise<void>((resolve) => (inserting = resolve));
  const memory = createMemoryStore();
  const slow: OrderStore = {
    ...memory,
    insert: async (tenantId, order) => {
      inserting();
      await gate;
      return memory.insert(tenantId, order);
    },
  };
  const { create, call } = await setup({ store: slow });
  const first = create(GOOD, "slow-key-0001");
  await started;
  const second = await create(GOOD, "slow-key-0001");
  const body = expectProblem(second, 409, "IDEMPOTENCY_REQUEST_IN_PROGRESS");
  assert.ok(body.detail);
  assert.equal(header(second, "retry-after"), "1");
  release();
  assert.equal((await first).status, 201);
  const replay = await create(GOOD, "slow-key-0001");
  assert.equal(replay.status, 201);
  assert.equal((await call("GET", "/v1/orders")).json.data.length, 1);
});

test("Idempotency-Key: a failed write releases the key", async () => {
  let fail = true;
  const memory = createMemoryStore();
  const flaky: OrderStore = {
    ...memory,
    insert: async (tenantId, order) => {
      if (fail) throw new Error("connection lost");
      return memory.insert(tenantId, order);
    },
  };
  const { create } = await setup({ store: flaky });
  expectProblem(await create(GOOD, "flaky-key-0001"), 500, "INTERNAL_ERROR");
  fail = false;
  assert.equal((await create(GOOD, "flaky-key-0001")).status, 201);
});

// ---------------------------------------------------------------------------------------------
// GET /v1/orders (R-07, R-08) and GET /v1/orders/{orderId}

test("GET /v1/orders: cursor pages in a stable order and ends with nextCursor: null", async () => {
  const { create, call } = await setup();
  for (let i = 0; i < 5; i += 1) await create({ ...GOOD, supplierId: `sup_${i}` });
  const seen: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const reply: Reply = await call("GET", `/v1/orders?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    assert.equal(reply.status, 200, reply.text);
    seen.push(...reply.json.data.map((o: any) => o.id));
    cursor = reply.json.nextCursor;
    pages += 1;
    assert.ok("nextCursor" in reply.json, "nextCursor always present");
  } while (cursor);
  assert.equal(pages, 3);
  assert.deepEqual(seen, ["ord_0005", "ord_0004", "ord_0003", "ord_0002", "ord_0001"]);
});

test("GET /v1/orders: the maximum limit is 100 and above it is 400 with the limit in params", async () => {
  const { call } = await setup();
  assert.equal((await call("GET", "/v1/orders?limit=100")).status, 200);
  const body = expectProblem(await call("GET", "/v1/orders?limit=101"), 400, "LIMIT_ABOVE_MAXIMUM");
  assert.deepEqual(body.params, { parameter: "limit", maximum: 100, received: 101 });
  expectProblem(await call("GET", "/v1/orders?limit=1000"), 400, "LIMIT_ABOVE_MAXIMUM");
  expectProblem(await call("GET", "/v1/orders?limit=0"), 400, "INVALID_QUERY_PARAMETER");
});

test("GET /v1/orders: filter by allowed field; unknown parameter or value is 400", async () => {
  const { create, call } = await setup();
  const first = await create();
  await create();
  await call("POST", `/v1/orders/${first.json.id}/cancellations`, { body: { reason: "supplier-delay" } });
  const open = await call("GET", "/v1/orders?status=open");
  assert.equal(open.json.data.length, 1);
  assert.equal(open.json.data[0].status, "open");
  assert.equal((await call("GET", "/v1/orders?status=cancelled")).json.data.length, 1);
  const body = expectProblem(await call("GET", "/v1/orders?color=red"), 400, "INVALID_QUERY_PARAMETER");
  assert.deepEqual(body.params.allowed, ["limit", "cursor", "status"]);
  expectProblem(await call("GET", "/v1/orders?status=archived"), 400, "INVALID_QUERY_PARAMETER");
});

test("GET /v1/orders: a forged cursor, or one from another tenant or actor, is refused", async () => {
  const { create, call } = await setup();
  await create();
  await create();
  const page = await call("GET", "/v1/orders?limit=1");
  const cursor = encodeURIComponent(page.json.nextCursor);
  expectProblem(await call("GET", `/v1/orders?cursor=${cursor}`, { token: "token-b" }), 400, "INVALID_CURSOR");
  expectProblem(await call("GET", `/v1/orders?cursor=${cursor}`, { token: "token-a2" }), 400, "INVALID_CURSOR"); // same tenant, other actor
  expectProblem(await call("GET", `/v1/orders?cursor=${cursor}x`), 400, "INVALID_CURSOR");
  expectProblem(await call("GET", "/v1/orders?cursor=garbage"), 400, "INVALID_CURSOR");
  assert.equal((await call("GET", `/v1/orders?cursor=${cursor}`)).status, 200, "the same actor and filter continues the listing");
});

test("GET /v1/orders: the cursor has a maximum length, checked before any signature work", async () => {
  const { create, call } = await setup();
  await create();
  await create();
  const issued = (await call("GET", "/v1/orders?limit=1")).json.nextCursor;
  assert.ok(issued.length <= 1024, "an issued cursor fits the limit");
  const body = expectProblem(await call("GET", `/v1/orders?cursor=${"a".repeat(1025)}`), 400, "INVALID_QUERY_PARAMETER");
  assert.match(body.detail, /cursor: Must have at most 1024 characters\./);
});

test("GET /v1/orders: a cursor only continues the filter it was issued for", async () => {
  const { create, call } = await setup();
  for (let i = 0; i < 3; i += 1) await create();
  await call("POST", "/v1/orders/ord_0001/cancellations", { body: { reason: "supplier-delay" } });
  await call("POST", "/v1/orders/ord_0002/cancellations", { body: { reason: "supplier-delay" } });
  const open = await call("GET", "/v1/orders?status=open&limit=1");
  const all = await call("GET", "/v1/orders?limit=1");
  const cancelled = await call("GET", "/v1/orders?status=cancelled&limit=1");
  assert.ok(open.json.nextCursor === null && all.json.nextCursor && cancelled.json.nextCursor, "setup: the unfiltered and cancelled lists have a next page");
  const withCursor = (query: string, issued: string) => call("GET", `/v1/orders?${query}&cursor=${encodeURIComponent(issued)}`);
  expectProblem(await withCursor("status=open", cancelled.json.nextCursor), 400, "INVALID_CURSOR");
  expectProblem(await withCursor("status=cancelled", all.json.nextCursor), 400, "INVALID_CURSOR");
  expectProblem(await withCursor("limit=1", cancelled.json.nextCursor), 400, "INVALID_CURSOR");
  assert.equal((await withCursor("status=cancelled&limit=1", cancelled.json.nextCursor)).status, 200, "same filter: valid");
});

// Re-signs a real cursor with one claim changed: the signature is valid, so only the claim check can refuse it.
async function resign(cursor: string, change: Record<string, unknown>) {
  const data = JSON.parse(Buffer.from(cursor.split(".")[0], "base64url").toString());
  const payload = Buffer.from(JSON.stringify({ ...data, ...change })).toString("base64url");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("test-only-secret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload))).toString("base64url");
  return `${payload}.${signature}`;
}

test("GET /v1/orders: a validly signed cursor is refused when its tenant, actor, filter or order differs", async () => {
  const { create, call } = await setup();
  for (let i = 0; i < 3; i += 1) await create();
  const page = await call("GET", "/v1/orders?limit=1");
  const use = async (change: Record<string, unknown>) => call("GET", `/v1/orders?limit=1&cursor=${encodeURIComponent(await resign(page.json.nextCursor, change))}`);
  assert.equal((await use({})).status, 200, "control: re-signing without a change is valid");
  for (const change of [{ t: "t2" }, { a: "u2" }, { f: "open" }, { o: "createdAt:asc,id:asc" }]) {
    expectProblem(await use(change), 400, "INVALID_CURSOR");
  }
});

test("GET /v1/orders/{orderId}: strong ETag; another tenant's order is 404 (R-09)", async () => {
  const { create, call } = await setup();
  await create();
  const reply = await call("GET", "/v1/orders/ord_0001");
  assert.equal(reply.status, 200);
  assert.match(header(reply, "etag") ?? "", /^"[^"]+"$/);
  assert.ok(!(header(reply, "etag") ?? "").startsWith("W/"), "never weak");
  expectProblem(await call("GET", "/v1/orders/ord_0001", { token: "token-b" }), 404, "ORDER_NOT_FOUND");
  expectProblem(await call("GET", "/v1/orders/ord_9999"), 404, "ORDER_NOT_FOUND");
  assert.equal((await call("GET", "/v1/orders", { token: "token-b" })).json.data.length, 0, "the list is scoped to the tenant");
});

// ---------------------------------------------------------------------------------------------
// PATCH /v1/orders/{orderId} (R-11)

test("PATCH: 428 without If-Match, 412 with an old or weak version, 200 with the current one", async () => {
  const { create, call } = await setup();
  await create();
  const etag = header(await call("GET", "/v1/orders/ord_0001"), "etag") ?? "";
  expectProblem(await call("PATCH", "/v1/orders/ord_0001", { body: { note: "x" } }), 428, "PRECONDITION_REQUIRED");

  const ok = await call("PATCH", "/v1/orders/ord_0001", { body: { note: "fragile" }, headers: { "if-match": etag } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.note, "fragile");
  assert.equal(ok.json.version, 2);
  assert.notEqual(header(ok, "etag"), etag);

  const stale = await call("PATCH", "/v1/orders/ord_0001", { body: { note: "again" }, headers: { "if-match": etag } });
  const body = expectProblem(stale, 412, "ORDER_VERSION_CONFLICT");
  assert.deepEqual(body.params, { orderId: "ord_0001" });
  const weak = await call("PATCH", "/v1/orders/ord_0001", { body: { note: "again" }, headers: { "if-match": `W/${header(ok, "etag")}` } });
  expectProblem(weak, 412, "ORDER_VERSION_CONFLICT");
});

test("PATCH: null clears the note, an absent field changes nothing, status is not editable", async () => {
  const { create, call } = await setup();
  await create({ ...GOOD, note: "first" });
  let etag = header(await call("GET", "/v1/orders/ord_0001"), "etag") ?? "";
  const same = await call("PATCH", "/v1/orders/ord_0001", { body: {}, headers: { "if-match": etag } });
  assert.equal(same.json.version, 1);
  assert.equal(same.json.note, "first");
  const cleared = await call("PATCH", "/v1/orders/ord_0001", { body: { note: null }, headers: { "if-match": etag } });
  assert.equal(cleared.json.note, null);
  etag = header(cleared, "etag") ?? "";
  const body = expectProblem(await call("PATCH", "/v1/orders/ord_0001", { body: { status: "cancelled" }, headers: { "if-match": etag } }), 422, "VALIDATION_FAILED");
  assert.equal(body.errors[0].pointer, "/status");
  expectProblem(await call("PATCH", "/v1/orders/ord_9999", { body: { note: "x" }, headers: { "if-match": etag } }), 404, "ORDER_NOT_FOUND");
});

// ---------------------------------------------------------------------------------------------
// POST /v1/orders/{orderId}/cancellations (R-12)

test("cancellations: the first cancels, the second is 409, and the version moves", async () => {
  const { create, call } = await setup();
  await create();
  const first = await call("POST", "/v1/orders/ord_0001/cancellations", { body: { reason: "supplier-delay" } });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.status, "cancelled");
  assert.equal(first.json.version, 2);
  assert.ok(first.json.cancelledAt);
  const second = await call("POST", "/v1/orders/ord_0001/cancellations", { body: { reason: "supplier-delay" } });
  const body = expectProblem(second, 409, "ORDER_ALREADY_CANCELLED");
  assert.deepEqual(body.params, { orderId: "ord_0001" });
  expectProblem(await call("POST", "/v1/orders/ord_9999/cancellations", { body: { reason: "x" } }), 404, "ORDER_NOT_FOUND");
  expectProblem(await call("POST", "/v1/orders/ord_0001/cancellations", { body: { reason: "x" }, token: "token-b" }), 404, "ORDER_NOT_FOUND");
});

// A real race: both requests read the open order before either writes, so only the compare-and-set can stop the second.
test("cancellations: two simultaneous requests cancel once", { timeout: 5000 }, async () => {
  const memory = createMemoryStore();
  let reads = 0;
  let bothRead: () => void = () => {};
  const barrier = new Promise<void>((resolve) => (bothRead = resolve));
  const racing: OrderStore = {
    ...memory,
    get: async (tenantId, id) => {
      const row = await memory.get(tenantId, id);
      reads += 1;
      if (reads === 2) bothRead();
      if (reads <= 2) await barrier;
      return row;
    },
  };
  const { create, call } = await setup({ store: racing });
  await create();
  const replies = await Promise.all([1, 2].map(() => call("POST", "/v1/orders/ord_0001/cancellations", { body: { reason: "dup" } })));
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  assert.equal(reads, 3, "the loser read again after its compare-and-set failed");
  expectProblem(replies.find((r) => r.status === 409) as Reply, 409, "ORDER_ALREADY_CANCELLED");
});

test("cancellations: unknown field is 422", async () => {
  const { create, call } = await setup();
  await create();
  expectProblem(await call("POST", "/v1/orders/ord_0001/cancellations", { body: { reason: "x", refund: true } }), 422, "VALIDATION_FAILED");
});

// ---------------------------------------------------------------------------------------------
// Central errors, request id, log

test("400 for malformed JSON and 415 for another content type", async () => {
  const { call } = await setup();
  expectProblem(await call("POST", "/v1/orders", { raw: '{"supplierId":', headers: { "idempotency-key": "key-malformed-1" } }), 400, "MALFORMED_JSON");
  expectProblem(await call("POST", "/v1/orders", { raw: "supplierId=1", contentType: "text/plain", headers: { "idempotency-key": "key-malformed-2" } }), 415, "UNSUPPORTED_MEDIA_TYPE");
});

test("a body route without Content-Type and without body is 415 in every base, never 422", async () => {
  const { call, create } = await setup();
  expectProblem(await call("POST", "/v1/orders", { headers: { "idempotency-key": "key-no-type-1" } }), 415, "UNSUPPORTED_MEDIA_TYPE");
  expectProblem(await call("PATCH", "/v1/orders/ord_0001", { headers: { "if-match": '"v1"' } }), 415, "UNSUPPORTED_MEDIA_TYPE");
  await create();
  expectProblem(await call("POST", "/v1/orders/ord_0001/cancellations"), 415, "UNSUPPORTED_MEDIA_TYPE");
  expectProblem(await call("POST", "/v1/orders", { raw: "", headers: { "idempotency-key": "key-empty-json-1" } }), 400, "MALFORMED_JSON"); // JSON declared, nothing sent: malformed
});

test("404 for an unknown route and 405 with Allow, both about:blank", async () => {
  const { call } = await setup();
  expectProblem(await call("GET", "/v1/nothing"), 404);
  const wrong = await call("DELETE", "/v1/orders");
  expectProblem(wrong, 405);
  assert.equal(header(wrong, "allow"), "GET, POST");
  const one = await call("DELETE", "/v1/orders/ord_0001");
  expectProblem(one, 405);
  assert.equal(header(one, "allow"), "GET, PATCH");
});

test("500 is generic: the original message goes to the log with the request id, never to the client", async () => {
  const memory = createMemoryStore();
  const broken: OrderStore = { ...memory, list: async () => { throw new Error("connection refused: db.internal:5432 password=hunter2"); } };
  const { call, logs } = await setup({ store: broken });
  const reply = await call("GET", "/v1/orders");
  const body = expectProblem(reply, 500, "INTERNAL_ERROR");
  assert.ok(!reply.text.includes("connection refused") && !reply.text.includes("hunter2") && !reply.text.includes("db.internal"));
  assert.equal(body.detail, "Something went wrong on our side. Share the requestId with support.");
  const entry = logs.find((l) => l.level === "error" && /connection refused/.test(l.message ?? ""));
  assert.ok(entry, "the cause is logged");
  assert.equal(entry.requestId, body.requestId);
});

test("request id: a valid X-Request-Id is kept, a bad one is replaced, and it reaches the log and the body once", async () => {
  const { call, logs } = await setup();
  const kept = await call("GET", "/v1/orders/ord_1", { headers: { "x-request-id": "client-req-0001" } });
  assert.equal(header(kept, "x-request-id"), "client-req-0001");
  assert.equal(kept.json.requestId, "client-req-0001");
  assert.equal(logs.filter((l) => l.requestId === "client-req-0001" && l.status === 404).length, 1, "one access log line");
  const replaced = await call("GET", "/health", { token: null, headers: { "x-request-id": "bad id with spaces!" } });
  assert.match(header(replaced, "x-request-id") ?? "", /^req_[0-9a-f-]{36}$/);
  const generated = await call("GET", "/v1/nothing");
  assert.equal(generated.json.requestId, header(generated, "x-request-id"));
});

// ---------------------------------------------------------------------------------------------
// The emitted contract describes what the code sends (R-04): every error body is checked against the schema the
// OpenAPI declares for its status, or for `default` when the operation does not name the status.

// A small JSON Schema check, enough for the schemas the contract emits for errors: $ref, anyOf and oneOf (exactly one
// branch matches: the two problem shapes never overlap), type, const, enum, required, properties, additionalProperties.
function conforms(spec: any, schema: any, value: any): boolean {
  if (schema.$ref) return conforms(spec, schema.$ref.split("/").slice(1).reduce((node: any, key: string) => node[key], spec), value);
  for (const key of ["anyOf", "oneOf"]) {
    if (schema[key]) return schema[key].filter((branch: any) => conforms(spec, branch, value)).length === 1;
  }
  if (schema.const !== undefined && value !== schema.const) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;
  const kind = value === null ? "null" : Array.isArray(value) ? "array" : Number.isInteger(value) ? "integer" : typeof value;
  if (schema.type && ![schema.type].flat().some((type: string) => type === kind || (type === "number" && kind === "integer"))) return false;
  if (kind === "array") return schema.items === undefined || value.every((item: any) => conforms(spec, schema.items, item));
  if (kind !== "object") return true;
  const known = schema.properties ?? {};
  if (!(schema.required ?? []).every((name: string) => name in value)) return false;
  return Object.entries(value).every(([name, item]) => {
    if (known[name]) return conforms(spec, known[name], item);
    return typeof schema.additionalProperties === "object" ? conforms(spec, schema.additionalProperties, item) : schema.additionalProperties !== false;
  });
}

const ERROR_STATUSES = [400, 401, 403, 404, 405, 409, 412, 413, 415, 422, 428, 429, 500];
const PROBLEM = { $ref: "#/components/schemas/Problem" };
const BLANK_PROBLEM = { $ref: "#/components/schemas/BlankProblem" };

test("every error status the code sends validates against the schema the emitted OpenAPI declares for it", async () => {
  const spec = (await (await setup({ docs: { canAccess: () => true } })).call("GET", "/openapi.json", { token: null })).json;
  const broken: OrderStore = { ...createMemoryStore(), list: async () => { throw new Error("connection refused"); } };
  const denied = () => { throw new Error("permission cache unavailable"); };
  // [status, the operation that declares it or whose `default` covers it, deps, how to provoke it]
  const cases: [number, string, Partial<Deps>, (s: Awaited<ReturnType<typeof setup>>) => Promise<Reply>][] = [
    [400, "POST /v1/orders", {}, ({ call }) => call("POST", "/v1/orders", { body: GOOD })],
    [400, "POST /v1/orders", {}, ({ call }) => call("POST", "/v1/orders", { body: GOOD, headers: { "idempotency-key": "key-length-0001", "content-length": "3" } })], // Fastify itself: about:blank
    [401, "GET /v1/orders", {}, ({ call }) => call("GET", "/v1/orders", { token: null })],
    [403, "GET /v1/orders", { authenticate: denied }, ({ call }) => call("GET", "/v1/orders")],
    [404, "GET /v1/orders/{orderId}", {}, ({ call }) => call("GET", "/v1/orders/ord_9999")],
    [404, "GET /v1/orders", {}, ({ call }) => call("GET", "/v1/nothing")],
    [405, "GET /v1/orders", {}, ({ call }) => call("DELETE", "/v1/orders")],
    [409, "POST /v1/orders/{orderId}/cancellations", {}, async ({ create, call }) => (await create(), await call("POST", "/v1/orders/ord_0001/cancellations", { body: { reason: "x" } }), call("POST", "/v1/orders/ord_0001/cancellations", { body: { reason: "x" } }))],
    [412, "PATCH /v1/orders/{orderId}", {}, async ({ create, call }) => (await create(), call("PATCH", "/v1/orders/ord_0001", { body: { note: "x" }, headers: { "if-match": '"v9"' } }))],
    [413, "POST /v1/orders", {}, ({ create }) => create({ ...GOOD, note: "x".repeat(MiB) })],
    [415, "POST /v1/orders", {}, ({ call }) => call("POST", "/v1/orders", { raw: "supplierId=1", contentType: "text/plain", headers: { "idempotency-key": "key-media-0001" } })],
    [422, "POST /v1/orders", {}, ({ create }) => create({ supplierId: "", items: [] })],
    [428, "PATCH /v1/orders/{orderId}", {}, ({ call }) => call("PATCH", "/v1/orders/ord_0001", { body: { note: "x" } })],
    [429, "POST /v1/orders", { idempotency: { maxKeysPerActor: 1 } }, async ({ create }) => (await create(GOOD, "cap-key-0001"), create(GOOD, "cap-key-0002"))],
    [500, "GET /v1/orders", { store: broken }, ({ call }) => call("GET", "/v1/orders")],
  ];
  assert.deepEqual([...new Set(cases.map(([status]) => status))], ERROR_STATUSES, "every error status the base sends has a case");
  const replies: { status: number; reply: Reply }[] = [];
  for (const [status, operation, overrides, provoke] of cases) {
    const reply = await provoke(await setup(overrides));
    assert.equal(reply.status, status, `${operation}: ${reply.text}`);
    const [method, path] = operation.split(" ");
    const responses = spec.paths[path][method.toLowerCase()].responses;
    const declared = (responses[String(status)] ?? responses.default)?.content?.["application/problem+json"]?.schema;
    assert.ok(declared, `${operation} declares an application/problem+json answer for ${status}, by status or by default`);
    assert.ok(conforms(spec, declared, reply.json), `${status} ${operation}: the body ${reply.text} is not what the contract declares: ${JSON.stringify(declared)}`);
    replies.push({ status, reply });
  }
  // The check can tell the two shapes apart: a blank body is not a coded problem and the other way round.
  const coded = replies.find((r) => r.status === 404 && r.reply.json.code)?.reply.json;
  const blank = replies.find((r) => r.status === 404 && !r.reply.json.code)?.reply.json;
  assert.ok(coded && blank, "one 404 of each shape");
  assert.deepEqual([conforms(spec, PROBLEM, coded), conforms(spec, BLANK_PROBLEM, coded), conforms(spec, PROBLEM, blank), conforms(spec, BLANK_PROBLEM, blank)], [true, false, false, true]);
});

// Fastify raises this before routing and, left alone, answers in its own format (error, code, message, statusCode).
test("a URL Fastify cannot decode is about:blank 400 with the request id, in the one format of the API", async () => {
  const { call } = await setup();
  for (const path of ["/v1/orders/%", "/v1/orders/%E0%A4%A"]) expectProblem(await call("GET", path), 400);
});

// ---------------------------------------------------------------------------------------------
// Documentation (R-29): closed unless `docs`, decided on every request

const DOC_PATHS = ["/docs", "/docs/", "/openapi.json", "/llms.txt", "/docs/js/scalar.js"];

test("without docs, the documentation paths are 404", async () => {
  const { call } = await setup();
  for (const path of DOC_PATHS) expectProblem(await call("GET", path, { token: null }), 404);
});

test("with docs and access denied, 404 identical to an unknown route; a throwing check also denies", async () => {
  for (const canAccess of [() => false, () => { throw new Error("session store down"); }, async () => false]) {
    const { call } = await setup({ docs: { canAccess } });
    const unknown = await call("GET", "/v1/nothing", { token: null });
    for (const path of DOC_PATHS) {
      const reply = await call("GET", path, { token: null });
      expectProblem(reply, 404);
      assert.deepEqual({ ...reply.json, requestId: "" }, { ...unknown.json, requestId: "" });
    }
  }
});

test("with docs and access granted, the paths answer 200 and the access function sees each request", async () => {
  const seen: string[] = [];
  const { call } = await setup({ docs: { canAccess: (request) => (seen.push(new URL(request.url).pathname), true) } });
  const redirect = await call("GET", "/docs", { token: null });
  const page = await call("GET", "/docs/", { token: null });
  const spec = await call("GET", "/openapi.json", { token: null });
  const llms = await call("GET", "/llms.txt", { token: null });
  const script = await call("GET", "/docs/js/scalar.js", { token: null });
  assert.equal(redirect.status, 301);
  assert.equal(header(redirect, "location"), "/docs/");
  assert.deepEqual([page.status, spec.status, llms.status, script.status], [200, 200, 200, 200]);
  assert.deepEqual(seen, ["/docs", "/docs/", "/openapi.json", "/llms.txt", "/docs/js/scalar.js"]);
  assert.match(spec.json.openapi, /^3\.1\./);
  assert.match(llms.text, /GET \/v1\/orders: listOrders/);
  assert.ok(script.text.length > 100_000, "the Scalar bundle is served by this project");
  assert.equal((await call("GET", "/docs/other", { token: null })).status, 404, "granted, but nothing there");
  assert.equal((await call("GET", "/docs/openapi.json", { token: null })).status, 404, "the contract has one address only");
});

// The router decodes the path before matching (/%6Fpenapi.json reaches /openapi.json): the guard sits on the route itself.
const ENCODED_DOC_PATHS = ["/%6Fpenapi.json", "/%6Cl%6Ds.txt", "/%64ocs", "/%64ocs/", "/%64ocs/js/scalar.js"];
const ODD_DOC_PATHS = [...ENCODED_DOC_PATHS, "/%64ocs/scalar.js", "/DOCS", "/OpenAPI.json", "/docs/", "/docs//", "/docs/%2e%2e/openapi.json", "/docs%2Fjs%2Fscalar.js", "/%6F%70enapi.json?x=1"];

test("documentation guard: encoded, upper case and dotted paths never reach the documentation without canAccess", async () => {
  let denials = 0;
  const denied = await setup({ docs: { canAccess: () => (denials++, false) } });
  const unknown = await denied.call("GET", "/v1/nothing", { token: null });
  for (const path of ODD_DOC_PATHS) {
    const before = denials;
    const reply = await denied.call("GET", path, { token: null });
    expectProblem(reply, 404);
    assert.deepEqual({ ...reply.json, requestId: "" }, { ...unknown.json, requestId: "" }, path);
    if (ENCODED_DOC_PATHS.includes(path)) assert.equal(denials, before + 1, `canAccess decides ${path}`);
  }
  let grants = 0;
  const granted = await setup({ docs: { canAccess: () => (grants++, true) } });
  for (const path of ODD_DOC_PATHS) {
    const before = grants;
    const reply = await granted.call("GET", path, { token: null });
    if (reply.status < 400) assert.equal(grants, before + 1, `${path} was served without asking canAccess`);
    else expectProblem(reply, 404);
  }
  assert.equal((await granted.call("GET", "/%6Fpenapi.json", { token: null })).status, 200, "control: the encoded path does reach the contract");
  const odd = await granted.call("GET", "/openapi.json", { token: null, headers: { host: "a b" } });
  assert.equal(odd.status, 200, "a malformed Host does not break the access check");
});

test("Scalar is served by the project with the agent off, no remote proxy, no stored auth", async () => {
  const { call } = await setup({ docs: { canAccess: () => true } });
  const html = (await call("GET", "/docs/", { token: null })).text;
  assert.match(html, /<script src="js\/scalar\.js">/);
  assert.doesNotMatch(html, /https?:\/\//, "no external script or proxy");
  assert.doesNotMatch(html, /proxyUrl/);
  assert.match(html, /"agent": \{\s*"disabled": true\s*\}/);
  assert.match(html, /"persistAuth": false/);
  assert.match(html, /"hideTestRequestButton": true/);
});

test("hideTestRequestButton is true in production and false in development", async () => {
  for (const [environment, expected] of [["production", "true"], ["development", "false"]] as const) {
    const { call } = await setup({ environment, docs: { canAccess: () => true } });
    assert.match((await call("GET", "/docs/", { token: null })).text, new RegExp(`"hideTestRequestButton": ${expected}`));
  }
});

test("mayServeDocs: no docs, a false answer and a throw all deny", async () => {
  const request = new Request("http://localhost/docs");
  assert.equal(await mayServeDocs(request, undefined), false);
  assert.equal(await mayServeDocs(request, { canAccess: () => false }), false);
  assert.equal(await mayServeDocs(request, { canAccess: () => { throw new Error("x"); } }), false);
  assert.equal(await mayServeDocs(request, { canAccess: () => true }), true);
});
