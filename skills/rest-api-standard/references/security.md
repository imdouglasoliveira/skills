# Security

Authorization, access per route, API keys, webhooks, external URLs, usage limits and personal data (R-09, R-17, R-21 to R-24). The error body is in [errors-and-language.md](errors-and-language.md).

## Object, field and tenant

- Authorize at three levels, on the server, on every request: object (does this resource belong to this actor?), field (can this actor read or write this field?) and tenant (is it the same organization?). Hiding the button on screen does not count.
- The tenant comes from the credential (token or key), never from the body, the URL or a free header; the tenant filter goes into every query.
- Another tenant's object answers `404`, not `403`: a `403` would confirm that it exists. Within the same tenant, without permission, it is `403`.
- Every resource with an identifier has a denial test: actor A asks for actor B's object and gets `404`.

```http
GET /v1/orders/ord_99 HTTP/1.1
Host: api.example.com
Authorization: Bearer <token>
```

```http
HTTP/1.1 404 Not Found
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/order-not-found",
  "title": "Order not found",
  "status": 404,
  "code": "ORDER_NOT_FOUND",
  "detail": "No order with this id is visible to you. Check the id and try again.",
  "requestId": "req_30"
}
```

```http
HTTP/1.1 403 Forbidden
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/permission-denied",
  "title": "Permission denied",
  "status": 403,
  "code": "PERMISSION_DENIED",
  "detail": "Your role cannot cancel orders. Ask an administrator for the orders:cancel permission.",
  "requestId": "req_31"
}
```

## Access declared per route

- Every route has its access declared in the contract; without a declaration the API does not start, and the startup test walks the routes and fails the one that did not declare.
- A public route declares `security: []`, like `GET /health`. It is the written exception, not the starting point.
- When the permission check fails to load (database down, empty cache), the response denies: it never grants by default.

```json
{
  "paths": {
    "/health": {
      "get": {
        "operationId": "getHealth",
        "summary": "Health check",
        "description": "Public liveness probe. Returns 200 while the process runs.",
        "security": []
      }
    }
  }
}
```

## API key

API key: store only the hash (SHA-256 of a long random secret), with a public prefix to find the key and show it on screen, a scope (what it can do), an expiry and rotation (two keys active at the same time until the switch). The secret appears once, on creation.

```text
sk_a1b2c3d4.<32-byte random secret>
^ prefix      ^ only the hash of this is stored in the database
```

## Incoming webhook

- A webhook checks the signature (HMAC) over the raw body, byte for byte, before reading the JSON: reserializing changes the bytes and the signature no longer matches. The signed content is the `X-Timestamp` timestamp, a dot and the raw body (`timestamp + "." + body`), so that the timestamp cannot be swapped without breaking the signature.
- Compare the signature in constant time and check the tolerance window: reject a timestamp outside the 5-minute window. In the example below the secret is `whsec_example`.
- Store the event under a unique key (the event `id`) and only then acknowledge with `2xx`. A repeated event answers `2xx` without processing again.
- On a processing failure the webhook never answers `2xx`: return `5xx` so the sender resends.

```http
POST /webhooks/payments HTTP/1.1
Host: api.example.com
Content-Type: application/json
X-Timestamp: 1798848000
X-Signature: sha256=bd876c6270dc78c58ca8c663869767154d48fc79b31f7ea274b3c198bfae188c

{"id": "evt_01", "type": "payment.succeeded", "createdAt": "2027-01-01T00:00:00Z"}
```

```http
HTTP/1.1 204 No Content
```

## External URL

Every URL coming from outside (import, image, outgoing webhook) is only fetched, or used in a redirect, after it is checked. The check applies at each redirect hop, not just to the first URL: `https` scheme, host on the allowlist or resolved to a public address (never loopback, a private network or `169.254.0.0/16`), with the connection made to the address that was checked.

## Usage limits

- A usage limit per key and per tenant: above it the response is `429` with `Retry-After`, in seconds until another attempt is allowed.
- The `RateLimit` (and `RateLimit-Policy`) headers are an IETF draft, with no RFC yet; only `Retry-After` is a published standard (RFC 9110). When using the draft, check the version and document the syntax adopted.

```http
HTTP/1.1 429 Too Many Requests
Content-Type: application/problem+json
Retry-After: 30

{
  "type": "https://api.example.com/problems/rate-limited",
  "title": "Rate limited",
  "status": 429,
  "code": "RATE_LIMITED",
  "detail": "Too many requests for this key. Wait for the Retry-After seconds and try again.",
  "requestId": "req_32"
}
```

## Personal data

- Personal data (email, ID document, phone) stays out of the URL and the log: the URL goes into history, proxies and access logs. When logging it, mask the field.
- A search by personal data goes in the body of a `POST`, documented as a read: it answers `200`, creates nothing and requires no idempotency key.

```http
POST /v1/customers/searches HTTP/1.1
Host: api.example.com
Content-Type: application/json

{"email": "user@example.com"}
```

## Input

- Input has a schema (type, size, format) and rejects an unknown field with `422` and `pointer`: an extra field is a client error, or an attempt to write what is not allowed.
- The body never goes straight to the database (copy field by field into the input model) and SQL never comes from the client: filtering and sorting become prepared statement parameters, with the field name checked against the allowlist (see [lists.md](lists.md)).
