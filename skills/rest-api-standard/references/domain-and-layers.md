# Domain and layers

Where each decision lives and when a design pattern pays off (R-12, R-18, R-25, R-26). These are decision criteria, written for this skill: they do not summarize a book or build a catalog. Uniqueness and concurrency as business errors: [errors-and-language.md](errors-and-language.md).

## Three layers

The route translates HTTP, the use case decides, the database guarantees.

| Layer | Does | Does not |
|---|---|---|
| Route | reads the HTTP request, checks its shape, calls the use case, picks status and headers, builds the standard error | business rules, SQL, flow decisions |
| Use case | applies the business rule, decides what happens and returns a result or an error with `code` | know HTTP: status, headers, response body |
| Database | guarantees what cannot be violated even in a race: uniqueness, foreign key, constraint, transaction | choose the flow or build the response |

- Swap the framework and only the route changes. Swap the screen for an agent and the use case is the same (R-18).
- A rule the route repeats "just to be safe" will at some point go missing from the database or the use case: write it once, where it decides.
- The database has the last word in a race: the use case checks first to give a good message, and the database constraint prevents the duplicate when two requests arrive together.

```ts
type Order = { id: string; status: "paid" | "cancelled" };

// Transition table: which status can move to which.
const canMove: Record<Order["status"], Order["status"][]> = {
  paid: ["cancelled"],
  cancelled: [],
};

// Use case: no HTTP here, only the decision and its result.
export function cancelOrder(order: Order) {
  if (!canMove[order.status].includes("cancelled")) return { ok: false, code: "ORDER_ALREADY_CANCELLED" } as const;
  return { ok: true, value: { ...order, status: "cancelled" } } as const;
}
```

The route calls `cancelOrder`, answers `200` with the cancelled order when `ok` (if you store the cancellation as its own record, answer `201` with its `Location`) and, when not, returns the catalog `409` with the `code` it received. Uniqueness stays in the database:

```sql
CREATE UNIQUE INDEX suppliers_name_key ON suppliers (tenant_id, lower(name));
```

## Business vocabulary before code

- Write the business vocabulary before the code: the terms business people use, one sentence per term, in the contract or next to it.
- Routes, fields and enums use those terms, in English (R-19, R-25). A table or column name is an implementation detail and does not go into the contract.
- Two names for the same thing, or one name for two things: settle it with someone who knows the business before publishing. Once published, the name is contract (R-14).

| Business term | Route or field | Do not use |
|---|---|---|
| cancel an order | `POST /v1/orders/{orderId}/cancellations` | `PATCH /v1/orders/{orderId}` with `status: "cancelled"` |
| supplier | `/v1/suppliers`, `supplierId` | `vendor_tbl`, `tbl_id` |
| delivery deadline | `deliveryDueAt` | `delivery_date_2` |

## Patterns: when to use and when not to use

Seven patterns are enough for a business API. If the question is "do I need this?", the right-hand column decides.

| Pattern | Use when | Do not use when |
|---|---|---|
| aggregate | a group of data changes together and obeys a single rule (an order and its lines, with the total equal to the sum); the API exposes the group as one resource | the parts change on their own, at different paces, or the group is so large that it stalls writes; only to mirror tables |
| value object | the value has its own rule and matters for its content (money with currency, period, address); it is born valid and does not change | the thing has identity and history (it is an entity) or no rule checks the value |
| repository | the use case loads and saves an aggregate without knowing SQL, and you want to test without a database | the read is a filtered list or a report (a direct query will do), or the layer only passes CRUD calls through |
| adapter | you talk to an outside system (payment, email, queue) and want its errors and formats to stay outside the use case | the library is stable and used in one place, or changing vendors is a "maybe someday" |
| transition table | the resource has stages and only some paths are valid (paid, shipped; cancel only before shipping) | there are two states with no rule for moving between them (active and inactive) or the status is free |
| strategy | the same decision has variants chosen at runtime (shipping by carrier, tax by region) and new variants keep appearing | there is only one variant, or two stable ones where an `if` is clearer |
| domain event | something that happened matters to another part (notify the supplier, reduce stock) and whoever does it should not know who reacts | the effect belongs to the same rule and the same transaction (call it directly), or the caller needs the answer right away |

- CRUD on a simple record needs none of the seven: the route calls the repository or the database directly (R-12).
- A pattern comes in when the business rule asks for it, never to make the folder look complete.

## Where each thing goes

```text
src/
  shared/      errors, pagination, money, request-id
  orders/      routes, use-cases, repository
  suppliers/   routes, use-cases, repository
```

- A shared piece lives in a shared folder, never inside a module: error format, pagination, money and request identifier live in `src/shared/`. Inside `orders/`, another module would have to import orders just to format an error.
- Modules without circular dependencies: if `orders` imports `suppliers`, `suppliers` does not import `orders`. What both use moves up to `src/shared/`, or a call becomes a domain event.
- Check for cycles in CI with a circular import tool (for example `madge --circular src`), not in review.
