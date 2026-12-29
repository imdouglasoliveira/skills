# Errors and language

One error format across the whole API (R-04, R-06, R-15, R-19, R-26), the one from RFC 9457. Which status to use in each case: [resources-and-methods.md](resources-and-methods.md).

## Format

Every `4xx` and `5xx` response uses `application/problem+json` in `Content-Type` and this body:

```json
{
  "type": "https://api.example.com/problems/supplier-version-conflict",
  "title": "Supplier version conflict",
  "status": 412,
  "code": "SUPPLIER_VERSION_CONFLICT",
  "detail": "The supplier was changed after you read it. Read it again and retry with the new version.",
  "params": { "supplierId": "8fb50ef2" },
  "requestId": "req_01"
}
```

- `type`, `title`, the status, `code`, `detail` and `requestId` are always present, with two exceptions: `about:blank` carries only `type`, `title`, the status and `requestId`, without `code` or `detail`; a batch item error does not repeat the `requestId`, which comes once in the batch body. The status in the body matches the one in the status line. `params` carries the values the UI uses to build the translated text.
- `type` and `code` are a fixed pair: the last segment of `type` is `code` in lowercase with hyphens (`SUPPLIER_VERSION_CONFLICT` becomes `supplier-version-conflict`). One pair for each problem; never reuse a `code` for another problem.
- Use `type` `about:blank` only when the status already says it all (a `405`, for example); the body then goes without `code`.
- `detail` teaches how to fix it and never carries a library message, SQL or a stack trace.
- `title` is the same for every error of the same `type`; what changes from one request to another goes in `detail` and `params`.

An `about:blank` example, for a `405`:

```json
{ "type": "about:blank", "title": "Method Not Allowed", "status": 405, "requestId": "req_02" }
```

## Validation error

`errors[]` lists each invalid field; `pointer` is a JSON Pointer (RFC 6901) to the field in the body:

```http
POST /v1/orders HTTP/1.1
Host: api.example.com
Content-Type: application/json

{"supplierId": "8fb50ef2", "items": [], "color": "red"}
```

```http
HTTP/1.1 422 Unprocessable Content
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/validation-failed",
  "title": "Validation failed",
  "status": 422,
  "code": "VALIDATION_FAILED",
  "detail": "The request body has 2 invalid fields. Fix them and send the request again.",
  "errors": [
    { "pointer": "/items", "detail": "Must have at least 1 item." },
    { "pointer": "/color", "detail": "Unknown field." }
  ],
  "requestId": "req_03"
}
```

## Code catalog

The project catalog grows by one `code` per problem. These are the cross-cutting ones:

| Code | Status | When |
|---|---|---|
| `MALFORMED_JSON` | 400 | the body is not valid JSON |
| `UNAUTHENTICATED` | 401 | missing, invalid or expired credential |
| `PERMISSION_DENIED` | 403 | valid credential, no permission for the action |
| `ORDER_NOT_FOUND` | 404 | the resource does not exist or is not visible to the actor (one `<RESOURCE>_NOT_FOUND` per resource) |
| `ORDER_ALREADY_CANCELLED` | 409 | invalid transition for the current state |
| `SUPPLIER_NAME_TAKEN` | 409 | unique key violated, translated by the business rule |
| `SUPPLIER_VERSION_CONFLICT` | 412 | `If-Match` with an old version |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | a `Content-Type` the route does not accept |
| `VALIDATION_FAILED` | 422 | the body breaks a schema or rule |
| `PRECONDITION_REQUIRED` | 428 | `If-Match` missing where it is required |
| `RATE_LIMITED` | 429 | usage above the limit |
| `INTERNAL_ERROR` | 500 | unexpected failure |
| `SERVICE_UNAVAILABLE` | 503 | dependency down or maintenance |

## Public detail: allowlist

Only what is on the allowlist goes into `detail` and `errors[]`:

- what the client did wrong and how to fix it, in English;
- accepted limits and formats (maximum `limit`, allowed sort fields);
- the public identifier of the resource involved, never a database internal key;
- the next step: read again, retry with `If-Match`, wait for `Retry-After`.

Off the list: library messages, SQL, stack traces, file paths, table names, secrets and personal data.

## Errors handled in one place

Handle errors in one place (a central `onError`): an expected failure has its own `code` and a test; an unknown failure becomes a generic `500`, with the detail and the `requestId` written to the log and nothing internal in the response:

```http
HTTP/1.1 500 Internal Server Error
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/internal-error",
  "title": "Internal error",
  "status": 500,
  "code": "INTERNAL_ERROR",
  "detail": "Something went wrong on our side. Share the requestId with support.",
  "requestId": "req_04"
}
```

- Uniqueness and concurrency belong to the database: a unique key violation becomes a business error (`409`, like `SUPPLIER_NAME_TAKEN`), never `500`.
- The `requestId` enters once (at the edge, which accepts a valid `X-Request-Id` or generates one), goes to the log and comes back in the error body and in the `X-Request-Id` header.

## Language and translation

- The API is in English: route, field, enum, `code` and `detail`. `detail` is for developers and is not shown as is.
- Translation lives in the UI and is done by `code`, with `params` for the values. The API does not negotiate language.
- A code with no translation does not break the screen: it shows the generic text and the `requestId`, so support can find the log entry.
- Coverage test: it fails the build when some `code` in the catalog has no translation in each UI language.

A pt-BR translation catalog, for example:

```json
{
  "SUPPLIER_VERSION_CONFLICT": "O fornecedor foi alterado depois que voce o abriu. Abra de novo e repita.",
  "ORDER_NOT_FOUND": "Pedido nao encontrado.",
  "_fallback": "Nao foi possivel concluir. Informe o codigo {requestId} ao suporte."
}
```
