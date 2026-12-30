# System design: <project name>

Suggested path: `docs/SYSTEM-DESIGN.md`. Check completeness with the skill's checker: `node <skill folder>/scripts/check-design.mjs <this file>`.
A cell that is empty or holds `TODO`, `TBD`, `<...>` or `[...]` counts as empty. Replace every mark in the table rows
below, then add one row per item. Keep the table headers exactly as written: the checker finds tables by them.

## 1. Context

<One sentence: the problem this system solves.>

- Users: <who uses it>
- In scope: <what the system does>
- Out of scope: <what it does not do>
- Unit of work followed from start to end: <one order, one job, one request>

## 2. Requirements

Closed sets. `Type`: `functional` or `nonfunctional`. `Label`: `target`, `estimated`, `measured` or `assumed`.
`Need`: `now`, `soon`, `nice` or `speculative`. A `nonfunctional` row needs `Number` (plain decimal such as `250` or
`99.9`: no thousands separator, no `%`, no range, no `<=`) and `Unit` (put `%` in `Unit`; a range becomes two rows).
A `speculative` need gets no component.

| ID | Type | Requirement | Number | Unit | Label | Need |
|---|---|---|---|---|---|---|
| <R-01> | <functional or nonfunctional> | <what the system must do or hold> | <number> | <unit> | <label> | <need> |

## 3. Estimates

Every number carries a label from the set above. Run `node <skill folder>/scripts/estimate.mjs` for the arithmetic and paste the
result here, with the assumptions it prints.

| Quantity | Value | Unit | Label | Source |
|---|---|---|---|---|
| <quantity> | <value> | <unit> | <label> | <where the number comes from> |

## 4. Components

A component enters only if a requirement fails without it. `Kind`: `internal` or `external`. `Existing`: `yes` or `no`.
`Requirement IDs`: comma separated IDs from section 2, never only `speculative` ones. Every `external` component needs a
row in section 6.

```mermaid
flowchart LR
  client[Client] --> service[Service]
```

| Component | Kind | Requirement IDs | Existing | Notes |
|---|---|---|---|---|
| <component> | <internal or external> | <R-01> | <yes or no> | <notes> |

## 5. Decisions

Each decision states what it makes worse and a concrete trigger to revisit it, with a number in it (for example
"when p95 read latency passes 200 ms for 7 days"). A decision with 3 or more real options or a lasting consequence
gets its own record, and this table keeps one row with the link.

| ID | Decision | Requirement IDs | Gets worse | Revisit when |
|---|---|---|---|---|
| <D-01> | <what was chosen over what> | <R-01> | <what this makes worse> | <trigger with a number> |

## 6. Failure modes

One row per external dependency: how you notice, what breaks, how you soften it, how you recover. The `Dependency` name
matches the component name in section 4 (case and surrounding spaces are ignored). For an external write, design the path
where the answer is "unknown": done, refused or unknown. An internal piece that holds data, state or a backlog gets a
row too, even if its recovery is "restart it"; the checker warns when an internal component has none.
Keep all rows in this one table: the checker reads only the first table with these headers.

| Dependency | Detection | Impact | Mitigation | Recovery |
|---|---|---|---|---|
| <dependency> | <how it is noticed> | <what breaks> | <how it is softened> | <how it comes back> |

## 7. Trust boundaries

| Boundary | What can go wrong | Control |
|---|---|---|
| <boundary> | <what can go wrong> | <control> |

## 8. Operations and rollback

- How it goes to production: <steps>
- What is measured to know the estimated numbers hold: <metrics>
- How to go back: <steps>
- Recovery: <how much data may be lost, how long it takes to come back, date of the last rehearsed restore>

## 9. Left out

| Item | Why not now | Add when |
|---|---|---|
| <item> | <why not now> | <trigger with a number> |

## 10. Open questions

- <question> (owner: <name>, date: <YYYY-MM-DD>)
