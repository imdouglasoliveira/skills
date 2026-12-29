# Safe writes

Replay, concurrent edits, batches, long-running operations and high-impact actions (R-10, R-11, R-13, R-20, R-27). Status codes in [resources-and-methods.md](resources-and-methods.md); the error body in [errors-and-language.md](errors-and-language.md).

## Safe replay: Idempotency-Key

- `Idempotency-Key` is an IETF draft (`draft-ietf-httpapi-idempotency-key-header`), with no RFC yet: the header and the practice repeat across many APIs, but the text can change. Record in the project contract what was adopted.
- Use it on writes that must not repeat their effect (payment, order, send). The client generates one key per business attempt and sends the same one again on retry.
- Key scope: actor, tenant and operation (`POST /v1/orders`). The same key on another operation, or in another tenant, is another key.
- Atomic reservation: store the key with a unique constraint in the database before executing. Whoever loses the race reads the reservation and does not execute.
- A different body with the same key is `409` (`IDEMPOTENCY_KEY_REUSED`): store a hash of the body with the key and compare. The IETF draft suggests `422` for this case; this skill adopts `409` to keep a single status for replay conflicts. Record the choice in the project contract.
- A concurrent replay, with the first still in progress, is also `409` (`IDEMPOTENCY_REQUEST_IN_PROGRESS`), with `Retry-After`; the client waits and retries.
- A replay after success returns the same status and the same body as the first, without executing again.
- Unknown outcome: if the process died after the reservation, assume neither success nor failure. Check the effect in the database before releasing the key and, until then, answer `409` with `Retry-After`.
- Retention: keep the key and the response for at least 24 hours and document the period; after it the key can be reused.
- A replay also goes through authorization: the stored result only returns to the same actor and tenant that created it, and a permission revoked between attempts denies.

```http
POST /v1/orders HTTP/1.1
Host: api.example.com
Content-Type: application/json
Idempotency-Key: "50b14a73-0ea0-45bd-86b5-9439f96ca901"

{"supplierId": "8fb50ef2", "items": [{"sku": "A-100", "quantity": 2}]}
```

The same key with another body:

```http
HTTP/1.1 409 Conflict
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/idempotency-key-reused",
  "title": "Idempotency key reused",
  "status": 409,
  "code": "IDEMPOTENCY_KEY_REUSED",
  "detail": "This key was already used with a different request body. Use a new key for a new request.",
  "requestId": "req_20"
}
```

## Concurrent edits: ETag and If-Match

- Every editable resource returns a strong `ETag` (without `W/`); the client sends it back in `If-Match` on `PATCH` or `PUT`.
- `If-Match` with an old version gets `412` (`SUPPLIER_VERSION_CONFLICT`): the client reads again and retries.
- `If-Match` missing on a route that requires it gets `428` (`PRECONDITION_REQUIRED`).
- When the version comes in the body (`"version": 7`) and not in a header, the conflict is `409`, not `412`.

```http
HTTP/1.1 200 OK
Content-Type: application/json
ETag: "v3"

{"id": "8fb50ef2", "name": "North Parts", "version": 3}
```

```http
PATCH /v1/suppliers/8fb50ef2 HTTP/1.1
Host: api.example.com
Content-Type: application/json
If-Match: "v2"

{"name": "North Parts Ltd"}
```

```http
HTTP/1.1 412 Precondition Failed
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/supplier-version-conflict",
  "title": "Supplier version conflict",
  "status": 412,
  "code": "SUPPLIER_VERSION_CONFLICT",
  "detail": "The supplier was changed after you read it. Read it again and retry with the new version.",
  "params": { "supplierId": "8fb50ef2" },
  "requestId": "req_21"
}
```

```http
HTTP/1.1 428 Precondition Required
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/precondition-required",
  "title": "Precondition required",
  "status": 428,
  "code": "PRECONDITION_REQUIRED",
  "detail": "Send the current version of the supplier in the If-Match header.",
  "requestId": "req_22"
}
```

## Batch

A batch states whether it is all or nothing: all or nothing answers a single status, and nothing is written if one item fails. Item by item, the batch answers `207` with the result and error of each one:

```http
HTTP/1.1 207 Multi-Status
Content-Type: application/json

{
  "results": [
    { "index": 0, "status": 201, "id": "ord_10" },
    {
      "index": 1,
      "status": 422,
      "error": {
        "type": "https://api.example.com/problems/validation-failed",
        "title": "Validation failed",
        "status": 422,
        "code": "VALIDATION_FAILED",
        "detail": "The item has 1 invalid field. Fix it and send only this item again."
      }
    }
  ],
  "requestId": "req_23"
}
```

## Long-running operation

A long-running operation answers `202` with the `Location` of a status resource. The client polls that resource until its status field is `succeeded` or `failed`:

```http
HTTP/1.1 202 Accepted
Content-Type: application/json
Location: https://api.example.com/v1/exports/exp_01

{"id": "exp_01", "status": "running"}
```

## Preview and confirmation

A high-impact action has a preview with no effect and a confirmation tied to it: the preview returns what would change and a `confirmationToken` valid only for that action, that actor and those parameters. Only the confirmation with the token executes:

```json
{
  "orderId": "ord_01",
  "effects": ["Refund 129.90 USD", "Notify the supplier"],
  "confirmationToken": "ct_9f1c",
  "expiresAt": "2027-01-01T10:05:00Z"
}
```

```http
POST /v1/orders/ord_01/cancellations HTTP/1.1
Host: api.example.com
Content-Type: application/json

{"reason": "supplier-delay", "confirmationToken": "ct_9f1c"}
```
