# Lists

Pagination, filtering and sorting (R-07, R-08). Errors follow [errors-and-language.md](errors-and-language.md); status codes, [resources-and-methods.md](resources-and-methods.md).

## Cursor pagination

- Every list is paginated from the first version: a list without pages stalls when the table grows, and adding pages later changes the contract.
- The `cursor` is opaque: a string the client sends back without reading or building it. Underneath, it is the position of the last item, encoded and signed; its shape can change without breaking the contract.
- `limit` accepts 1 to 100: default 25, maximum 100. Declare `maximum` on the parameter in the contract.
- Above the maximum is an error: `limit=500` answers `400`. Truncating silently makes the client believe it got everything.
- Stable order: sort by a field and close with an ID tiebreaker, otherwise items repeat or disappear between one page and the next.
- At the end of the list, `nextCursor: null`. The field always exists; a full page does not mean there is more.
- A total costs one count per page: return it only when the screen needs it, and on request (`?include=total`).

```json
{
  "name": "limit",
  "in": "query",
  "description": "Page size.",
  "schema": { "type": "integer", "minimum": 1, "maximum": 100, "default": 25 }
}
```

```http
GET /v1/orders?status=open&limit=25 HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "data": [
    { "id": "ord_01", "status": "open", "createdAt": "2027-01-01T10:00:00Z" },
    { "id": "ord_02", "status": "open", "createdAt": "2027-01-01T09:30:00Z" }
  ],
  "nextCursor": "eyJpZCI6Im9yZF8wMiJ9"
}
```

The client sends `nextCursor` back in the next request, with the same filters. On the last page the field is null:

```http
GET /v1/orders?status=open&limit=25&cursor=eyJpZCI6Im9yZF8wMiJ9 HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "data": [{ "id": "ord_03", "status": "open", "createdAt": "2027-01-01T08:00:00Z" }],
  "nextCursor": null
}
```

A request above the maximum:

```http
GET /v1/orders?limit=500 HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 400 Bad Request
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/limit-above-maximum",
  "title": "Limit above maximum",
  "status": 400,
  "code": "LIMIT_ABOVE_MAXIMUM",
  "detail": "The limit parameter accepts at most 100 items per page. Send a smaller limit and use nextCursor to read the rest.",
  "params": { "parameter": "limit", "maximum": 100, "received": 500 },
  "requestId": "req_10"
}
```

## Filtering and sorting

- Filtering and sorting only through an allowlist of fields, declared in the contract. A field outside it is a `400` that says which ones are accepted, in `params.allowed`.
- A simple filter is `field=value` (`status=open`); sorting is `sort=field`, with a leading `-` for descending (`sort=-createdAt`).
- A filter enters as a query parameter, never as a piece of SQL: the field name is checked against the list before it becomes a column.
- If the list already comes filtered by the actor (only the orders of their tenant), say so in the route's `description`.

```http
GET /v1/orders?sort=color HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 400 Bad Request
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/sort-field-not-allowed",
  "title": "Sort field not allowed",
  "status": 400,
  "code": "SORT_FIELD_NOT_ALLOWED",
  "detail": "Orders cannot be sorted by color. Use one of the allowed fields.",
  "params": { "field": "color", "allowed": ["createdAt", "total"] },
  "requestId": "req_11"
}
```

## Access on each page

Revalidate access on each page: the cursor is not permission. Whoever lost access between two pages gets `403` (or `404`, when the resource is no longer visible) on the next request, and one actor's cursor does not work for another.
