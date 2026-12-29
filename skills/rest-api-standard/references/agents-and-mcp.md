# API used by an agent or MCP

An API that an agent calls, directly or through the tools of an MCP server, has the same rules as an API for a screen (R-18): the difference is that the agent decides on its own, with only what the contract says. Seven points of care.

## The description picks the route

The `description` is the selection criterion: the agent reads it, and little else, to decide whether to call the route. Say when to use it, when not to use it, the effect, the permission and the implicit filter (R-03). A `summary` repeated in the `description` does not help.

```json
{
  "operationId": "listSuppliers",
  "summary": "List suppliers",
  "description": "Use to find suppliers by name or city. Does not create or change anything. Requires the suppliers:read permission and only returns suppliers of your tenant. Do not use to read one supplier by id: call getSupplier."
}
```

## Lean response and search by name

Lean response: return only the fields the next decision uses. The rest sits behind a `GET` by id (or field selection, from the recommended items). A large response spends the agent's context and hides the field that matters.

A search by name returns candidates: a short list, never a result chosen by the API. Each candidate carries `id`, the name and one field that helps tell them apart (city, code). With no candidate, the response is `200` with an empty list, and the agent decides whether to ask or give up.

```http
GET /v1/suppliers?name=north&limit=5 HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "data": [
    { "id": "sup_01", "name": "Northwind Parts", "city": "Austin" },
    { "id": "sup_02", "name": "North Coast Supply", "city": "Boston" }
  ],
  "nextCursor": null
}
```

## Not every route becomes a tool

Not every route becomes a tool: expose to the agent only the use cases it needs, one tool for each. Do not mirror CRUD table by table, and leave out what is administrative or destructive, unless it has a preview. Fewer tools, better choice: with 40 similar tools the agent picks wrong.

## Preview, log and error

- Preview and confirmation: a high-impact action first returns a preview with no effect, with a `confirmationToken`; only the confirmation tied to that token executes (R-20, format in [safe-writes.md](safe-writes.md)). The agent shows the preview to a person before confirming.
- Actor and agent log: record who asked (the actor, a person or service) and which agent it went through, in separate fields, with the `requestId` and the before and after of the change. The agent gets its own credential, with a narrower scope than the person's.
- Error with a next step: `detail` says what to do next (read again, fix the field, wait for `Retry-After`) and `params` carries the accepted values, so the agent can fix it without guessing (format in [errors-and-language.md](errors-and-language.md)).

```http
HTTP/1.1 409 Conflict
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/order-already-cancelled",
  "title": "Order already cancelled",
  "status": 409,
  "code": "ORDER_ALREADY_CANCELLED",
  "detail": "The order is already cancelled, so nothing was changed. Read it with GET /v1/orders/ord_01 to confirm its status; do not retry.",
  "params": { "orderId": "ord_01" },
  "requestId": "req_40"
}
```
