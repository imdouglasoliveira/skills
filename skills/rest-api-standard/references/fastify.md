# Fastify on a Node server

The base for when the stack shows a long-running Node server (R-28). The code lives in `templates/fastify/app.ts` and the tests in `templates/fastify/app.test.ts`: the same contract as `templates/hono/`, with no database (in memory) and with `createApp(deps)` separate from the server, which only does `await app.listen(...)`. It was run with Fastify 5.12.9, `@fastify/swagger` 9.10.0 and `@scalar/fastify-api-reference` 1.88.0; in the project, pin the exact version of each package, without `^`.

## Assembly separate from the server

`createApp(deps)` is async (it registers the plugins) and returns the instance without listening on a port. Authentication, store, clock, log and documentation come in through `deps`; the test uses `app.inject(...)`, with no network.

```ts
export async function createApp(deps: Deps) {
  const app = await buildApp(deps);
  assertAccessDeclared(app); // R-21: the API does not start with a route that has no declared access
  return app;
}
```

Erasable TypeScript only (no `enum`, no parameter properties): Node 22.18 and later runs the `.ts` directly, without compiling.

## Input and response schemas

Each route declares `body`, `querystring`, `params`, `headers` and `response` in JSON Schema. There is no dependency beyond Fastify: the same schema validates, serializes and feeds the OpenAPI.

- A repeated schema (`Order`, `Problem`) comes in through `app.addSchema({ $id })` and is used with `{ $ref: "Order#" }`. Without `refResolver`, the OpenAPI plugin names the component `def-0`; with `buildLocalReference` returning the `$id`, it comes out as `Order`.
- The response is serialized by the response schema: a field the schema does not list does not go out, which protects against leaking an internal column. Declare each status the route returns, `default` with the error, and the headers (`Location`, `ETag`) in the status schema.
- Null in the body: `type: ["string", "null"]`. In 3.1 that is the right way; `nullable: true` belongs to 3.0.
- Query and headers have schemas too: `limit` with `minimum`, `maximum` and `default`, the filter with `enum`, `"idempotency-key"` and `"if-match"` as required headers.

## Ajv: `removeAdditional: false` with `additionalProperties: false`

The Fastify default is `removeAdditional: true`: with `additionalProperties: false` in the schema, the unknown field is silently deleted and the request passes. That voids R-23. Turn it off:

```ts
const app = Fastify({
  ajv: { customOptions: { removeAdditional: false, allErrors: true, coerceTypes: "array", useDefaults: true } },
});
```

- `allErrors: true` lists all invalid fields at once (one `errors[]` item per field). In an API exposed to untrusted callers, weigh the cost of validating everything before refusing.
- Body, nested items and query take `additionalProperties: false`. Headers do not: the client always sends others.
- Fastify accepts `text/plain` by default; the base removes that parser, and any body that is not JSON answers `415`.

## `setErrorHandler`

A single handler turns everything into `application/problem+json`:

- An `ApiError` thrown from any layer becomes the error of its `code`.
- `FST_ERR_VALIDATION` (`error.validation` with `error.validationContext`: `body`, `querystring`, `params` or `headers`) becomes the validation error: body `422` with `errors[]` and `pointer`; query `400` (`limit` above the maximum is `LIMIT_ABOVE_MAXIMUM`); missing `If-Match` `428`.
- `FST_ERR_CTP_INVALID_JSON_BODY` and `FST_ERR_CTP_EMPTY_JSON_BODY` become `MALFORMED_JSON`; `FST_ERR_CTP_INVALID_MEDIA_TYPE` becomes `UNSUPPORTED_MEDIA_TYPE`.
- Only an error from Fastify itself (`code` starting with `FST_`) keeps its 4xx: one that has no `code` of its own in the catalog goes out as `about:blank`, without `code` or `detail`. Everything else becomes a generic `500`, with the cause in the log and the `requestId`: an SDK that throws `statusCode: 401` is our failure, not the client's. A plugin that refuses a request with a non-`FST_` error (a usage limit, for example) should throw `ApiError`.
- Body limit: `bodyLimit` of 1 MiB; above that Fastify refuses the request and the response is `413` `about:blank`, never `500`.
- `frameworkErrors` covers what Fastify refuses before finding the route, such as a URL it cannot decode (`GET /v1/orders/%`, `FST_ERR_BAD_URL`): `400` `about:blank` with `x-request-id` on the response itself, because the `onSend` hook does not run on that path.

The error response is sent as JSON text with `Content-Type` set: that way the response schema does not reserialize it. Fastify appends `; charset=utf-8` to the type.

## `setNotFoundHandler`

Answers `404` with `type` `about:blank`. If the path exists with another method, it answers `405` with `Allow`, read from a table built in the `onRoute` hook; the base turns off `exposeHeadRoutes` so that the method list matches the contract. The documentation refusal uses `reply.callNotFound()` and lands in this same handler.

The `requestId` is born in `genReqId` (accepts a well-formed `X-Request-Id`, generates another one otherwise), goes to the log in the `onResponse` hook and comes back in the header and in the body of every error (R-15).

## Access declared per route (R-21)

The `onRoute` hook records a route that has no `security` (or `security: []`), and one that declares a scheme without the `onRequest` that enforces it (an `app.get()` outside `route()`); `assertAccessDeclared` fails startup if there is any. Per-object permission goes through `deps.can`, after finding the order: a refusal is `403`. Limits of the base: without `can`, every actor of the tenant updates and cancels; `can` does not cover reads or creation. Permission to create is checked before looking up the `Idempotency-Key`, so that the replay goes through it too. Declare every route inside `buildApp`: one added to the app already returned by `createApp` is not checked. All routes go through a `route()` that derives the `onRequest` from the declaration: `security: []` is public (only `GET /health`), anything else requires a token, and forgetting the declaration denies at runtime. If the function that validates the credential throws, the response is `403` and the handler does not run. The tenant comes from the authenticated actor, and every store query takes the tenant (R-09).

## Explicit OpenAPI 3.1

```ts
await app.register(swagger, {
  openapi: {
    openapi: "3.1.0",
    info: { title: "Orders API", version: "1.0.0" },
    components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } } },
  },
});
```

Without the `openapi` field, the plugin emits `3.0.3` with `nullable: true` (measured with the version above). With `openapi: "3.1.0"`, it emits real 3.1. Do not put global `security`: with it the auditor cannot see the route that forgot the declaration. Serving the document is the project's responsibility: the base exposes `app.swagger()` at `/openapi.json`, inside the documentation access rule.

## Closed internal documentation (R-29)

Without `docs` in `createApp`, nothing is registered and `/docs`, `/openapi.json` and `/llms.txt` fall into the central `404`. With `docs`, the same `onRequest` protects the three paths and the page plugin: `canAccess(request)` decides each request, and a refusal, or an error in the function, is the nonexistent route `404`.

- The `@scalar/fastify-api-reference` plugin embeds its own script and serves it at `/docs/js/scalar.js`: nothing comes from a CDN, and the version is that of the pinned package. `/docs` without a slash redirects to `/docs/`.
- With `configuration.url` pointing to `/openapi.json`, the plugin does not create a second copy of the contract at `/docs/openapi.json` (which would go out with open CORS headers).
- The configuration pins `agent: { disabled: true }`, `persistAuth: false`, no `proxyUrl` and `hideTestRequestButton: true` when `environment` is `production` (the default). `telemetry: false` too.

## Limit on Workers

Fastify compiles the validators and serializers of the schemas at startup, with code generation (`new Function`). On Workers, code generation is only allowed at startup, and startup has 1 second. An API with many routes can blow past that time, and that is why the base for Workers is Hono ([hono-workers.md](hono-workers.md)). If the project insists on Fastify in a Worker, measure the time of `await app.ready()` with all routes before publishing.

## How to check

In a project with the pinned versions installed, `node --test app.test.ts` runs the cases for each line of the contract. Save the document served at `/openapi.json`, check that `openapi` starts with `3.1.` and run `node templates/audit-openapi.mjs openapi.json`: the orders base closes with `audit: 6 routes, 0 blocks`.
