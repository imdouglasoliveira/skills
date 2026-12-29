# Audit

Audit mode: checks every route of an API against rules R-01 to R-29 and delivers a report per route. It is read-only. The automatic auditor ([audit-openapi.mjs](../templates/audit-openapi.mjs)) covers what can be checked in the contract; the rest comes from reading the code and the tests.

## Procedure

1. Generate the OpenAPI and list the routes. Generate the contract from the code, into a temporary folder (never into the audited project), and list `METHOD path`. The total has to match the routes registered in the code; a contract missing a route does not count as an audit.
2. Run the auditor. Command and output in the "Automatic auditor" section, below.
3. Read the code for the review rules and look for the test of the test rules. The Check column of `SKILL.md` says what each rule asks for.
4. Write the report per route: rule, proof, severity, fix. One line per finding, in the table of the "Report" section.
5. Group by cause: one change that resolves several findings is a single line. Group the fixes by cause, not by route.

No file of the audited project changes. The report goes in the response or in a file outside the project, and the fix is left to the project team, in another task.

## Severity

| Severity | When |
|---|---|
| `blocks` | breaks a numbered rule and the finding has proof; should not go to production |
| `fix` | breaks a numbered rule with a smaller effect; goes into the next delivery |
| `suggestion` | an improvement outside the numbering (the recommended items in `SKILL.md`) or a style one; never blocks |

A finding only blocks when it breaks a numbered rule. Opinion, taste and "I would do it differently" are `suggestion`, and with no rule a finding has no way to block.

A finding without proof (file and line, or route) does not go into the report. Guesses, memory and "there must be" stay out.

- Test or review rule: `blocks` when the code shows the violation (file and line); `fix` when only the test is missing.
- Proof of absence: write down the search you ran (for example `grep -rn "confirmationToken" tests/`) and that it came back with no result. Saying "I did not find it" without the search is not proof.

| Check | Proof |
|---|---|
| `automatic` | the auditor or lint line: rule, method and route |
| `test` | file and name of the test case, or the proof of absence |
| `review` | file and line of the code read |

## Report

| Route | Rule | Proof | Severity | Fix |
|---|---|---|---|---|
| `GET /v1/orders` | `R-07` | auditor: `limit` parameter without `maximum` | `blocks` | declare `maximum: 100` and reject above it with `400` |
| `POST /v1/orders` | `R-05` | auditor: `201` without the `Location` header | `fix` | declare and send `Location` with the order URL |
| `PATCH /v1/orders/{orderId}` | `R-11` | `src/orders/routes.ts:88`, no `If-Match` read | `blocks` | require `If-Match` and answer `412` and `428` |
| `POST /v1/orders/{orderId}/cancellations` | `R-20` | `grep -rn "confirmationToken" tests/` with no result | `fix` | write the test for the preview and the confirmation |
| `GET /v1/suppliers` | recommended | response with 40 fields per item, no field selection | `suggestion` | accept `fields` and return the essentials by default |

Then the same list by cause. Each cause carries the rule and the single fix:

| Cause | Rule | Routes | Fix |
|---|---|---|---|
| list without `limit` with `maximum` | `R-07` | `GET /v1/orders`, `GET /v1/suppliers`, `GET /v1/items` | use the shared pagination helper in all three |
| route without declared `security` | `R-21` | `GET /v1/items`, `GET /v1/reports` | declare `security` on each route, `security: []` only on `GET /health` and no global `security`; check in the code that authentication runs on each one |

## Automatic auditor

```bash
node audit-openapi.mjs <openapi.json> [--config <file.json>] [--json]
```

- It uses only native Node modules, reads JSON and resolves local `$ref` (`#/components/...`), with cycle protection.
- It does not access the network and does not write any file.
- Text: one line per finding, `<severity> <rule> <METHOD> <route>: <message>`, and the last line sums up. `--json` prints `{ routes, findings: [{ rule, severity, method, route, message }], exceptions }` instead of the text.
- Exit `0` with no `blocks`; `1` with `blocks`; `2` for wrong usage, unreadable JSON, invalid configuration, a `$ref` that does not resolve or a contract with zero routes.

```text
blocks R-07 GET /v1/orders: list without a `limit` parameter with `maximum`
fix R-05 POST /v1/orders: `201` without the `Location` header
audit: 12 routes, 1 blocks, 1 fix, 0 exceptions
```

What the auditor checks, and the severity of each finding:

| Rule | Fails when | Severity |
|---|---|---|
| `R-01` | `openapi` does not start with `3.1.` | `fix` |
| `R-02` | `operationId` missing or repeated | `blocks` |
| `R-03` | `description` missing, empty or equal to `summary` | `fix` |
| `R-04` | operation with no `4xx` or `default` response, error with no declared body (except on `HEAD`), without the configured media type or without the required fields | `blocks` |
| `R-05` | `POST` with `201` without the `Location` header declared | `fix` |
| `R-07` | list `GET` without `limit` with `maximum`, without a cursor parameter, or with a top-level array | `blocks` |
| `R-21` | operation with no own or global `security`, or with the empty requirement `{}`; public access only with `security: []` | `blocks` |
| `R-23` | object `application/json` body without `additionalProperties: false` | `fix` |

### What the auditor does not see

It reads the contract, not the code. `0 blocks` does not prove any of these points, which are covered by reading the code:

- Whether the authentication declared in `security` actually runs, and whether a route that exists in the code is in the contract (hidden route or one registered on the side).
- Global `security`: it is accepted, and with it a route that forgot the declaration passes.
- A list outside `list.data`: only the missing `limit` warning, without checking `maximum` or cursor. A nested list (`data.orders`), a path that ends in a parameter (`/v1/orders/by-status/{status}`) and a search by `POST` pass silently. The warning on a resource without a parameter that is not a list (`/v1/me` with `roles`) calls for an exception with a reason.
- An error the code returns and the contract does not declare, and the body that actually goes out.
- A nested object in the body open to unknown fields (`R-23` looks at the top-level object).
- Next to a `$ref`, only `maximum` and `exclusiveMaximum` are read; any other keyword there is ignored.

`R-07` has a lighter finding: a collection `GET` with an array in a property outside `list.data` and without `limit` comes out as `fix`, because the property name does not prove it is a list.

### Configuration

The default serves an API that follows this skill. A project contract with its own error format and a consumer in production wins (the `SKILL.md` precedence): declare the format in `error` or an exception with a reason, in `--config`.

```json
{
  "error": { "mediaType": "application/problem+json", "fields": ["type", "title", "status", "code"] },
  "list": { "data": ["data", "items"], "limit": "limit", "cursor": ["cursor", "pageToken"] },
  "exceptions": [{ "rule": "R-07", "route": "GET /v1/currencies", "reason": "fixed table with 12 items" }]
}
```

An exception without `reason`, with a nonexistent rule or with a route that does not exist in the contract is a usage error (exit `2`). A used exception appears in the report, with its reason, and does not become a finding. The template for recording the project's exceptions: [API-CONTRACT.md](../templates/API-CONTRACT.md); the lint check of the same contract: [redocly.yaml](../templates/redocly.yaml).
