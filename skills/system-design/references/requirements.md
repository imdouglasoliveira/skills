# Requirements

Read this before estimating or drawing anything. A design is only as good as the requirements it answers, and a
requirement without a number cannot be checked later.

## Functional and nonfunctional

- **Functional**: what the system does ("create a short code for a long URL"). No number needed.
- **Nonfunctional**: how well it does it: latency, availability, durability, retention, throughput, freshness, cost.
  Each one needs a number, a unit and a label.

A sentence such as "it must be fast" is not a requirement. "p95 redirect latency 100 ms" is: number `100`, unit `ms`,
label `target`.

## Number, unit and label

| Part | Rule |
|---|---|
| Number | plain decimal: `250`, `99.9`. No thousands separator, no range, no `%` sign, no `<=` |
| Unit | always present; a percentage goes here (`%`); a range becomes two rows (a floor and a ceiling) |
| Label | one of the four below |

| Label | Meaning | Who can set it |
|---|---|---|
| `target` | what we want to hold | the owner of the requirement |
| `estimated` | computed from other numbers, with the arithmetic shown | the author of the design |
| `measured` | observed in a real system, with date and place | whoever measured |
| `assumed` | taken without evidence, to be confirmed | anyone, but it stays visible |

An `assumed` number is allowed. A number with no label is not: the reader cannot tell a measurement from a guess.

## Classes of need

Classify every requirement. The class decides whether it earns a component.

| Need | Meaning | Gets a component? |
|---|---|---|
| `now` | the first release fails without it | yes, if nothing existing covers it |
| `soon` | named, dated, expected in the next cycle | design the seam, build later |
| `nice` | wanted, nothing breaks without it | no; list it under what was left out |
| `speculative` | "we might need it one day" | never; list it under what was left out, with a trigger |

## Inventory before adding

List what already exists: services, stores, queues, vendors, scale already carried. A requirement that an existing
piece already meets needs no new component. Mark each component `existing` or new in the document.

## Where a recommendation comes from

Every recommendation says where it comes from, so the reader knows how hard to lean on it:

- `official`: a vendor page or a standard, with the date read.
- `deduction`: follows from the numbers in this document by shown reasoning.
- `experience`: seen to work or fail before; it is an opinion, so say so.

## Minimum questions by size of change

| Size | Ask |
|---|---|
| Small change, no new data | what is needed, which number matters, what gets worse; answer in up to 10 lines |
| New feature on existing data | the above, plus the new write or read volume and whether the old paths slow down |
| New service, hard-to-change data, relevant load | users, unit of work, volume per day, ratio of reads to writes, size per record, retention, latency target, availability target, what must never be lost, how much data may be lost (RPO) and how long recovery may take (RTO), which dependencies are external |

Ask only for what is missing to produce a number. When the user does not know a number, take an `assumed` one from
them and keep the label. Never invent a default for them.

## Follow one unit of work

Pick the unit the business cares about (one order, one job, one request) and follow it from start to end. State load
and limits in that same unit, so "5 orders per second" and "a worker handles 2 jobs per second" can be compared without
conversion.
