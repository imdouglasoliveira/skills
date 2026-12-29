# Internal documentation

OpenAPI, the Scalar page and `llms.txt` describe the whole API, including admin routes and internal fields: they are for internal use (R-01, R-29). R-29: the docs page, OpenAPI contract and `llms.txt` require login in a published environment; with no access configured, they answer `404`. The bases in `templates/hono/` and `templates/fastify/` bring this contract and the three tests in the last section.

## Closed by default

- Without `docs`, `/docs`, `/openapi.json` and `/llms.txt` answer `404`: `createApp({ docs })` only mounts the three paths when it receives `docs`. A local environment turns `docs` on deliberately; a published environment only turns it on with access configured.
- With `docs`, an access function decides each request; a refusal is `404`, never `401` or `403`, so as not to confirm that the path exists. Everything under `/docs` goes through the same function.
- On Workers, the edge barrier is Cloudflare Access on the three paths (`/docs`, `/openapi.json`, `/llms.txt`), and the code checks access again: the edge alone is not enough, because a new route, or a forgotten test domain, falls outside the edge rule. The check in code validates the `Cf-Access-Jwt-Assertion` header (signature, audience and expiry).
- The path the guard checks is the one the router uses, already decoded: in Hono the middleware compares `c.req.path` (`/%6Fpenapi.json` arrives as `/openapi.json`), because `new URL(request.url).pathname` keeps the `%6F` and would let the encoded form through unchecked. In Fastify the guard is the `onRequest` of each documentation route, which runs after the router resolves the path.
- Each of these is a denial, always `404` and never `500`: the absence of `docs`, a refusal, an error thrown by the access function and any return value that is not exactly `true` (an object, `1`, a string).

```ts
type Docs = { canAccess: (request: Request) => boolean | Promise<boolean> };

export const DOCS_PATHS = ["/docs", "/openapi.json", "/llms.txt"];

// pathname is the path the router decoded (Hono: c.req.path), never new URL(request.url).pathname.
export const isDocsPath = (pathname: string) =>
  DOCS_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

// false: answer 404 through the central notFound, like any unknown route.
export async function mayServeDocs(request: Request, docs?: Docs): Promise<boolean> {
  if (!docs) return false;
  try {
    return (await docs.canAccess(request)) === true;
  } catch {
    return false;
  }
}
```

## Scalar

- Scalar pinned to an exact version, with the file served by the project itself: pin the exact version of the Scalar package (no `^`, no `latest`) and serve the page file from the project itself, under `/docs`, never from a CDN. A loose version changes the page, and a third-party script runs inside a page that holds the whole contract.
- `agent: { disabled: true }`: the Scalar AI assistant sends the contract with the first message; turned off, the contract does not leave the project.
- No remote `proxyUrl`: the page's test request goes straight from the browser to the API, not through a third-party server.
- `persistAuth` turned off: the token typed on the page is not kept in the browser after the tab closes.
- `hideTestRequestButton: true` in production: in production the page only documents; testing a route is something for a development environment.

```ts
const scalarConfig = {
  url: "/openapi.json",
  agent: { disabled: true },
  persistAuth: false,
  hideTestRequestButton: env.ENVIRONMENT === "production",
};
```

## The three tests

Each base proves, in a test, the behavior of the three paths:

| Case | Response |
|---|---|
| Without `docs`: the three paths | `404` |
| With `docs` and access denied | `404` |
| With `docs` and access granted | `200` |

- The first case walks `/docs`, `/openapi.json` and `/llms.txt`, one by one: the route that escapes the check is the one that leaks.
- The refusal `404` is identical to the nonexistent route one, so that whoever tries cannot tell "closed" from "does not exist".
