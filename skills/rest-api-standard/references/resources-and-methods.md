# Resources and methods

How to name the resource, choose the method and return the right status (R-05, R-12, R-16, R-25). The error body is in [errors-and-language.md](errors-and-language.md); replay and concurrent edits are in [safe-writes.md](safe-writes.md).

## URL and JSON

- Plural, `kebab-case` resources in the URL: `/v1/purchase-orders`, never `/getOrder` or `/PurchaseOrder`.
- JSON fields in `camelCase`: `createdAt`, `supplierId`.
- The major version goes in the path: `/v1`. A breaking change becomes `/v2` (see [evolution.md](evolution.md)).
- Up to 2 resource levels: `/v1/orders/{orderId}/items` is the limit. Any deeper, and the item becomes a top-level resource with a filter: `/v1/shipments?orderId=ord_01`.
- The contract uses business terms (`orders`, `suppliers`) and does not copy table or column names.
- A business action is its own resource, named with a noun: `POST /v1/orders/{orderId}/cancellations`, never an open `PATCH` with `{ "status": "cancelled" }`. Plain CRUD only for simple records with no stages.
- Money as a string (`"129.90"`) or in minor units (`12990`), always with `currency`; never floating point.
- An instant in ISO 8601 UTC, with the `At` suffix in the name: `createdAt`, `shippedAt`.

```json
{
  "id": "ord_01",
  "supplierId": "8fb50ef2",
  "status": "open",
  "total": { "amount": "129.90", "currency": "USD" },
  "createdAt": "2027-01-01T10:00:00Z",
  "note": null
}
```

## Methods

| Method | Use | Safe | Idempotent |
|---|---|---|---|
| `GET` | read a resource or a list | yes | yes |
| `POST` | create, or run an action | no | no |
| `PUT` | replace the whole resource | no | yes |
| `PATCH` | change part of the resource | no | no |
| `DELETE` | remove | no | yes |

Safe and idempotent follow RFC 9110: repeating a `PUT` or `DELETE` ends in the same state, repeating a `POST` or `PATCH` can repeat the effect. A write that must not repeat calls for an `Idempotency-Key`.

## Status

| Status | When | Header or body |
|---|---|---|
| `200` | read or change with a body; an empty list too | the resource or the list |
| `201` | resource created | `Location` with the address of the new resource |
| `202` | accepted, the work finishes later | `Location` of the status resource |
| `204` | success with no body, such as `DELETE` | no body |
| `207` | batch with a result per item | `results[]` with the status of each item |
| `400` | malformed request: invalid JSON, invalid query parameter | error |
| `401` | missing, invalid or expired credential | `WWW-Authenticate` |
| `403` | valid credential, no permission for the action | error |
| `404` | the resource does not exist or is not visible to the actor | error |
| `405` | the method does not exist on this route | `Allow` with the accepted methods |
| `409` | conflict with the current state: duplicate, invalid transition, outdated version in the body | error |
| `412` | false `If-Match` condition (old version) | error |
| `415` | a `Content-Type` the route does not accept | error |
| `422` | well-formed body that breaks a schema or rule | `errors[]` with `pointer` |
| `428` | the route requires `If-Match` and it did not come | error |
| `429` | usage above the limit | `Retry-After` |
| `500` | unexpected failure | generic error, with no internal detail |
| `503` | unavailable due to maintenance or a dependency | `Retry-After` when there is an estimate |

- `400` is syntax (the server could not read the request); `422` is a rule (it read it, understood it and refused).
- Never `200` with an error inside: the status and the body say the same thing.
- An empty list is `200` with `data: []`; `404` is for a resource that does not exist.
- A missing field is the same as null, on input and on output. Only in `PATCH` do they differ: missing leaves the field unchanged and `null` clears it.

## Examples

Creating returns `201` and the address of the new resource:

```http
POST /v1/orders HTTP/1.1
Host: api.example.com
Content-Type: application/json

{"supplierId": "8fb50ef2", "items": [{"sku": "A-100", "quantity": 2}]}
```

```http
HTTP/1.1 201 Created
Content-Type: application/json
Location: https://api.example.com/v1/orders/ord_01

{"id": "ord_01", "supplierId": "8fb50ef2", "createdAt": "2027-01-01T10:00:00Z"}
```

`{ "note": null }` clears the note; `{}` changes nothing:

```http
PATCH /v1/orders/ord_01 HTTP/1.1
Host: api.example.com
Content-Type: application/json
If-Match: "v3"

{"note": null}
```

A method the route does not have answers `405` with `Allow`; the status already says it all, so `type` is `about:blank`:

```http
DELETE /v1/orders HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 405 Method Not Allowed
Content-Type: application/problem+json
Allow: GET, POST

{"type": "about:blank", "title": "Method Not Allowed", "status": 405, "requestId": "req_02"}
```

An empty list:

```http
GET /v1/orders?status=archived HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{"data": [], "nextCursor": null}
```
