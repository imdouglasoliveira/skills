---
name: rest-api-standard
description: "Design, review, evolve or audit a REST API: endpoints, OpenAPI, errors, pagination, idempotency. 29 checkable rules. Triggers: API REST, rota HTTP, contrato OpenAPI, auditar API."
argument-hint: "[design|review|evolve|audit] [route or API]"
use-when:
  - creating or reviewing an HTTP route, its OpenAPI contract, error format, pagination or safe writes
  - auditing every route of an API against numbered rules, with proof for each finding
do-not-use-for:
  - MCP servers (the tool surface is another contract)
  - Worker runtime setup with no new route
  - database schema design
metadata:
  version: "1.0.0"
  license: MIT
---

# REST API: contract standard

One API, one contract. The skill says **how to design and check** HTTP routes; the project brings the facts (domain,
stack, consumers). Answer in the user's language; keep route, field, enum, error code and `detail` in English.

## Modes

| Mode | When | Output |
|---|---|---|
| design | new route or API | contract first (resource, method, status, error), then the code |
| review | finished route or diff | findings that cite rule R-xx, the file and the line |
| evolve | published API that changes | what breaks, what only adds, notice and new version |
| audit | every route of an API | report per route: rule, proof, severity. Read-only, changes no file |

Severity: `blocks` (breaks a numbered rule), `fix`, `suggestion`. A finding with no proof (file and line, or route) stays out.

## Base from the stack (R-28)

There is no framework menu. Infer the base and state it with its evidence in one line.

1. Evidence, in this order: a decision recorded in the project documentation; a framework installed and in use; the
   deployment target (`wrangler.*`, `Dockerfile`, server configuration); the language.
2. The table decides:

| The stack shows | Base |
|---|---|
| An API that already exists, with a framework in use | the same one |
| Cloudflare Workers | Hono with `@hono/zod-openapi` |
| Long-running Node server | Fastify with `@fastify/swagger` |

Python: the project's framework; with none, FastAPI.

3. Ask only when the deployment target is missing, and it is one question: **where will the API run?** Never ask which framework to use.
4. An installed framework that does not fit the deployment target: show the conflict and the cost; do not migrate.
5. An explicit choice by the project owner wins, with the risk stated once.

## Precedence

A project contract with a consumer in production wins over this skill: record the deviation with its reason and follow
the project contract. In an API under construction, the skill points out where each item differs from the rules below
and the owner decides.

## Rules

Check: `automatic` (auditor or lint), `test` (API test), `review` (read by a person or an agent).

| # | Rule | Check |
|---|---|---|
| R-01 | OpenAPI 3.1 contract generated from the code, with lint and a Scalar page | automatic |
| R-02 | A unique `operationId` on every route | automatic |
| R-03 | `description` says when to use it, the effect, the permission and the implicit filter | presence automatic, quality in review |
| R-04 | One error format across the whole API (`application/problem+json`), with stable `type` and `code`, one pair per problem | automatic |
| R-05 | Correct status and headers (`Location`, `Allow`, `WWW-Authenticate`); never `200` with an error inside | partly automatic |
| R-06 | Errors handled in one place, with no internal detail; an expected failure has a test, an unknown one becomes a generic `500` and is logged | test |
| R-07 | Lists paginated from the start, with a maximum and a stable order | partly automatic |
| R-08 | Filtering and sorting only on allowed fields | test |
| R-09 | Authorization per object and per tenant on the server, with a denial test | test |
| R-10 | A write that must not repeat requires an `Idempotency-Key` stored atomically; the replay also goes through authorization | test |
| R-11 | A `PATCH` exposed to concurrent edits uses a strong `ETag` and `If-Match`: an old version gets `412`, a missing header gets `428` | test |
| R-12 | A business action is its own resource, named with a noun (`/cancellations`), never a free status edit; plain CRUD only for simple records | review |
| R-13 | A long-running operation answers `202` with a status resource | review |
| R-14 | Once published, additions only; a breaking change needs a new version and notice. An enum says whether it can gain values | automatic, with `oasdiff` |
| R-15 | The request identifier enters once, goes to the log and comes back in the response | test |
| R-16 | Money as a string or in minor units; an instant in ISO 8601 UTC, with the `At` suffix | review |
| R-17 | Personal data stays out of the URL; a search by it goes in the body of a `POST` documented as a read | review |
| R-18 | Business rules and permissions live in the API, the same for the UI, MCP and agents | review |
| R-19 | Route, field, enum, error code and `detail` in English; translation in the UI, with a coverage test | review |
| R-20 | A high-impact action has a preview with no effect and a confirmation tied to it | test |
| R-21 | Every route declares its access; without a declaration the API does not start, and a failure to authorize denies | partly automatic |
| R-22 | A webhook checks the signature on the raw body, stores the event under a unique key and only then acknowledges | test |
| R-23 | Input has a schema and rejects unknown fields; the body does not go straight to the database, and SQL does not come from the client | partly automatic |
| R-24 | An address from outside is fetched or used in a redirect only after it is checked | review |
| R-25 | The contract uses business terms and does not copy tables | review |
| R-26 | Uniqueness and concurrency are guaranteed by the database and become business errors, never `500` | test |
| R-27 | A batch states whether it is all or nothing; item by item answers `207` with the result and error of each | test |
| R-28 | The base is inferred from the stack and recorded with its evidence; no menu | review |
| R-29 | The docs page, OpenAPI contract and `llms.txt` require login in a published environment; with no access configured, they answer `404` | test |

Recommended, outside the numbering: `Retry-After` on `429`, field selection in large responses, the actions allowed now
in the response of a resource with stages, a list total only when someone needs it.

## Error (R-04), minimum shape

```json
{
  "type": "https://api.example.com/problems/supplier-version-conflict",
  "title": "Supplier version conflict",
  "status": 412,
  "code": "SUPPLIER_VERSION_CONFLICT",
  "detail": "The supplier was changed after you read it. Read it again and retry with the new version.",
  "requestId": "req_01"
}
```

`type` and `code` are a fixed pair: the last segment of `type` is `code` in lowercase with hyphens. `detail` teaches
how to fix it and never carries a library message, SQL or a stack trace.

## References

Open only what the question needs, in `references/`:

| Question | File |
|---|---|
| URL, method, status | [resources-and-methods.md](references/resources-and-methods.md) |
| error format, catalog, language | [errors-and-language.md](references/errors-and-language.md) |
| pagination, filtering, sorting | [lists.md](references/lists.md) |
| replay, `ETag`, batch, long-running operation | [safe-writes.md](references/safe-writes.md) |
| what breaks the contract | [evolution.md](references/evolution.md) |
| object, tenant, key, webhook | [security.md](references/security.md) |
| layers, aggregate, business vocabulary | [domain-and-layers.md](references/domain-and-layers.md) |
| API used by an agent or MCP | [agents-and-mcp.md](references/agents-and-mcp.md) |
| audit procedure and report | [audit.md](references/audit.md) |
| internal OpenAPI and Scalar | [internal-docs.md](references/internal-docs.md) |
| Hono on Workers | [hono-workers.md](references/hono-workers.md) |
| Fastify on a Node server | [fastify.md](references/fastify.md) |

## Closing checklist

- [ ] base stated with its evidence, with no menu
- [ ] OpenAPI 3.1 contract generated from the code and lint clean
- [ ] one error format, each expected failure with its own `code`
- [ ] every list paginated, with filtering and sorting on allowed fields
- [ ] access declared on each route, with a denial test
- [ ] repeatable write with `Idempotency-Key`, or justified
- [ ] a change to a published API only adds, or brings a new version and notice
- [ ] each audit finding cites the rule, the proof and the severity
