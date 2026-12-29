# API contract

Blank template. Copy it to the project root, fill in each field and keep it with the code. A field that does not apply
gets `not applicable` and the reason; a blank field is an undecided contract.

## 1. Base and evidence

- Base (framework): `<name and version>`
- Evidence: `<recorded decision, framework installed and in use, deployment target or language>`
- Deployment target: `<where the API runs>`

## 2. Version

- URL prefix: `/v1`
- Change policy: once published, additions only. A breaking change needs a new version and notice with `Deprecation` and `Sunset`.
- Enum: `<can it gain new values? yes or no, per enum>`

## 3. Error

- Format: `application/problem+json` (RFC 9457), with `type`, `title`, `status`, `code`, `detail`, `params`, `requestId`.
- `type` and `code` pair: the last segment of `type` is `code` in lowercase with hyphens.
- `type` base: `<https://api.example.com/problems/>`
- Code catalog: `<file or section where the codes and what each one says are kept>`

## 4. Language

- API in English: routes, fields, enums, error codes and `detail`.
- Translation: `<where it lives, by code, and which test fails a code with no translation>`

## 5. Pagination

- Style: opaque cursor, with `nextCursor: null` at the end.
- Parameters: `limit` (default `<n>`, maximum `<n>`) and `cursor`.
- Stable order, with an ID tiebreaker: `<fields>`
- List total: `<only when someone needs it; who and why>`

## 6. Access

- Authentication: `<scheme>`
- Every route declares its access. A public route carries `security: []` on the operation: `<list of public routes and reason>`
- Authorization per object and per tenant on the server; the tenant comes from the credential: `<how>`

## 7. Idempotency and concurrency

- A write that must not repeat: `Idempotency-Key` stored atomically: `<routes>`
- Concurrent edits: strong `ETag` and `If-Match`, with `412` and `428`: `<routes>`

## 8. Internal documentation

- OpenAPI generated from the code, version `3.1.x`. The docs page, contract and `llms.txt` require login in a published environment.
- Who gets access and how: `<access function and edge barrier>`

## 9. Exceptions

Each exception has a rule, a route and a reason, and goes the same way into the auditor configuration (`--config`). Without a reason, it does not count.

| Rule | Route | Reason |
|---|---|---|
| `<R-nn>` | `<METHOD /path>` | `<why this route departs from the rule>` |

```json
{
  "exceptions": [{ "rule": "R-nn", "route": "GET /v1/example", "reason": "<reason>" }]
}
```

## 10. Vocabulary

Business terms used in the contract, one per line. The contract uses these terms and does not copy tables.

| Term | Meaning | Resource or field |
|---|---|---|
| `<term>` | `<one-sentence definition>` | `<where it appears>` |
