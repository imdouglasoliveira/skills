# Hono on Workers

The base for when the stack shows Cloudflare Workers (R-28). The code lives in `templates/hono/app.ts` and the tests in `templates/hono/app.test.ts`: the same contract as `templates/fastify/`, with no database (in memory) and with `createApp(deps)` separate from the server. It was run with Hono 4.13.27, `@hono/zod-openapi` 1.6.4 and Zod 4.6.7; in the project, pin the exact version of each package, without `^`.

## Assembly separate from the server

`createApp(deps)` returns the app and does not listen on a port. Authentication, store, clock, log and documentation come in through `deps`, so the test swaps each one without mocking a module. The Worker exports the app's `{ fetch }`; the test calls `app.request(url, init)`.

```ts
export function createApp(deps: Deps) {
  const app = buildApp(deps);
  assertAccessDeclared(app); // R-21: the API does not start with a route that has no declared access
  return app;
}
```

Erasable TypeScript only (no `enum`, no parameter properties): Node 22.18 and later runs the `.ts` directly, without compiling.

## Strict input

In Zod 4, `z.object` silently drops a field the schema does not know; `z.strictObject` rejects it. Use `strictObject` on the body, on nested items and on the query, and the OpenAPI comes out with `additionalProperties: false` (R-23):

```ts
const NewOrder = z
  .strictObject({
    supplierId: z.string().min(1).max(64),
    items: z.array(Item).min(1).max(100),
    note: z.string().max(500).nullable().optional(),
  })
  .openapi("NewOrder");
```

- A header name in the schema goes in lowercase (`"idempotency-key"`): Hono delivers headers that way and the contract shows the same name.
- A malformed body never reaches the schema: Hono's validator throws `HTTPException` with `400`, which `onError` converts into `MALFORMED_JSON`.

## Validation error: `defaultHook` throws

The `OpenAPIHono` `defaultHook` runs on every route. It does not build a response: it throws the validation error, and `onError` is the only place that turns it into `application/problem+json`.

```ts
const app = new OpenAPIHono<AppEnv>({
  defaultHook: (result, c) => {
    if (!result.success) throw validationError(result.target, result.error.issues as Issue[], c);
  },
});
```

- A body that breaks the schema: `422` `VALIDATION_FAILED` with `errors[]` and `pointer` (one item per field; an unknown field becomes one item per key, `Unknown field.`).
- Invalid query: `400`; `limit` above the maximum is `LIMIT_ABOVE_MAXIMUM` with `maximum` and `received` in `params`.
- Missing `If-Match` header: `428`; any other invalid header: `400`.
- The text of each item comes from a function of our own (`describeIssue`). The Zod message never reaches the client (R-06).

## Central `onError` and `notFound`

```ts
app.onError((error, c) => {
  if (error instanceof ApiError) return problem(c, error);
  if (error instanceof HTTPException && error.status === 400) return problem(c, new ApiError("MALFORMED_JSON", "..."));
  log({ level: "error", requestId: c.get("requestId"), message: error.message, stack: error.stack });
  return problem(c, new ApiError("INTERNAL_ERROR", "Something went wrong on our side. Share the requestId with support."));
});
```

- An expected failure is an `ApiError` with its own `code`, thrown from any layer. An unknown failure becomes a generic `500`; the cause goes to the log with the `requestId`.
- `notFound` answers `404` with `type` `about:blank`. When the path exists with another method, it answers `405` with `Allow`, read from `app.openAPIRegistry.definitions`; Hono on its own answers `404` in that case.
- The `requestId` enters once, in the first middleware: it accepts a well-formed `X-Request-Id`, generates another one otherwise, and returns it in the header and in every error body (R-15).

## Access declared per route (R-21)

Every route goes through a single `route()` that derives the middleware from the `security` declaration: `security: []` is public (only `GET /health`), anything else requires a token. Forgetting the declaration denies at runtime, and `assertAccessDeclared` stops the app from starting: it checks the contract registry and `app.routes`, which is what the router executes. A route created by `app.get()`, `app.all()` or `createRoute()` outside `route()` fails, even with `security` declared; your own middleware for every request goes on the `everyRequest` list. Per-object permission goes through `deps.can`, after finding the order: a refusal is `403`. Limits of the base: without `can`, every actor of the tenant updates and cancels; `can` does not cover reads or creation. Permission to create is checked before looking up the `Idempotency-Key`, so that the replay goes through it too. Declare every route inside `buildApp`: one added to the app already returned by `createApp` is not checked.

```ts
// bodyLimit is Hono's (hono/body-limit); blankProblem builds the about:blank 413, with no code or detail.
const limitBody = bodyLimit({ maxSize: 1024 * 1024, onError: (c) => blankProblem(c, 413) });

function route<P extends string, R extends Omit<RouteConfig, "path" | "middleware"> & { path: P }>(config: R) {
  const open = Array.isArray(config.security) && config.security.length === 0;
  const withBody = config.request?.body !== undefined;
  return createRoute({ ...config, middleware: [...(open ? [] : [requireAuth]), ...(withBody ? [requireJson, limitBody] : [])] });
}
```

- Body limit: Hono reads a body of any size. Every route with a body goes through `limitBody` (1 MiB, the same default as Fastify), and above that the request stops there with `413` `application/problem+json` `about:blank`, before any read by the schema.
- Do not put global `security` in the document: with it the auditor cannot see the route that forgot the declaration.
- If the function that validates the credential throws (permission cache down, for example), the response is `403` and the handler does not run: failing to authorize denies.
- The tenant comes from the authenticated actor, never from the body; every store query takes the tenant (R-09).

## OpenAPI 3.1: `doc31`, not `doc`

- `app.doc31(path, config)` and `app.getOpenAPI31Document(config)` generate real 3.1 (`type: ["string", "null"]`).
- `app.doc(path, config)` (and `getOpenAPIDocument`, typed as 3.0) passes through the `openapi` you configured but generates the 3.0 schema (`nullable: true`): with `openapi: "3.1.0"` the document declares itself 3.1 without being it. Measured with the versions above; always check the served document, not just the `openapi` field.
- Register the security scheme with `app.openAPIRegistry.registerComponent("securitySchemes", "bearerAuth", { type: "http", scheme: "bearer" })`.

## Closed internal documentation (R-29)

Without `docs` in `createApp`, nothing is registered and `/docs`, `/openapi.json` and `/llms.txt` fall into the central `404`. With `docs`, a middleware calls `canAccess(request)` on each request to those paths, and a refusal, or an error in the function, is the same `404` as a nonexistent route.

- `@scalar/hono-api-reference` loads the page script from a CDN by default (`cdn.jsdelivr.net`, read in the package code). The base passes `cdn: "/docs/scalar.js"` and serves the file through `docs.scalarScript()`: the content of `dist/browser/standalone.js` from the `@scalar/api-reference` package, at an exact version, embedded in the bundle as text.
- The configuration pins `agent: { disabled: true }`, `persistAuth: false`, no `proxyUrl` and `hideTestRequestButton: true` when `environment` is `production` (the default). `telemetry: false` too.
- The edge barrier (Cloudflare Access on the three paths) does not remove the need for this check: the code checks again, with the `Cf-Access-Jwt-Assertion` header validated inside `canAccess`.

## Custom Domain

Publish the Worker on its own Custom Domain and turn off its `workers.dev` address: that way the edge Access covers every way in and the API only answers on the name the contract declares. A new route or a forgotten test domain falls outside the edge rule, and that is why access is also checked in code.

## How to check

In a project with the pinned versions installed, `node --test app.test.ts` runs the cases for each line of the contract. Save the document served at `/openapi.json`, check that `openapi` starts with `3.1.` and run `node templates/audit-openapi.mjs openapi.json`: the orders base closes with `audit: 6 routes, 0 blocks`. Removing the `security` from a route makes the app refuse to start and the auditor point to `R-21` with the route name.
