# Evolution

Changing a published API without breaking its consumers (R-14). Errors follow [errors-and-language.md](errors-and-language.md); the version in the path is in [resources-and-methods.md](resources-and-methods.md).

Once published, the API only receives additions. A breaking change needs a new version and notice to the consumer, with a deadline. A new response field does not break because the client ignores what it does not know; a new enum value is only an addition if the enum is extensible.

## What breaks

| Change | Breaks? |
|---|---|
| Remove a route, a response field or an enum value | yes |
| Rename a route, a field or an error `code` | yes |
| Change the type or format of a field | yes |
| Make required an input field that was optional | yes |
| Tighten validation (lower limit, new format) | yes |
| Change the status or meaning of an existing error | yes |
| Add a route | no |
| Add an optional input field | no |
| Add a response field | no |
| Add an enum value | depends |
| Add an error `code` for a new failure | no |

## Extensible enum

An enum says whether it can gain values. Declare it in the schema's `description`: extensible (the client handles an unknown value through a safe path) or closed (a new value breaks). In responses, prefer extensible and write that in the contract; on input, the server rejects a value it does not know.

```json
{
  "status": {
    "type": "string",
    "enum": ["open", "shipped", "cancelled"],
    "description": "Extensible set. Clients must handle unknown values with a safe default."
  }
}
```

## Notice: Deprecation and Sunset

- `Deprecation: @<seconds>` (RFC 9745) marks the route as deprecated from a given instant, in Unix seconds. A `Link` with `rel="deprecation"` points to the page that explains the migration.
- `Sunset` (RFC 8594) carries the HTTP date on which the route goes offline and has to come after `Deprecation`.
- Both headers go on every response of the deprecated route, errors too.

```http
GET /v1/orders HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 200 OK
Content-Type: application/json
Deprecation: @1798761600
Sunset: Thu, 01 Jul 2027 23:59:59 GMT
Link: <https://api.example.com/docs/orders-v2>; rel="deprecation"; type="text/html", <https://api.example.com/v2/orders>; rel="successor-version"

{"data": [], "nextCursor": null}
```

## New version next to the old one

1. Publish `/v2` next to `/v1`; the old contract is kept on top of the new one: `/v1` becomes a thin layer that translates to the same business rule as `/v2`, with no second copy of the rule.
2. Mark `/v1` with `Deprecation` and `Sunset`, and notify consumers of the date.
3. Measure `/v1` usage per consumer, in the log; whoever still calls it close to the date gets contacted.
4. Take `/v1` offline only after the `Sunset`.

## CI check

In CI, `oasdiff breaking` compares the base contract with the changed one and fails when there is a breaking change. A break accepted on purpose becomes `/v2`, not an exception to the check.

```bash
oasdiff breaking openapi.base.json openapi.json --fail-on ERR
```
