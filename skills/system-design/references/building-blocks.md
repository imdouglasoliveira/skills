# Building blocks

Each block below is a tool, not a default. A block enters the design only when a requirement fails without it. "Enters
when" depends on a requirement you measured or stated, so it is written as a trigger shape ("when read p95 passes the
target measured on the real path"), never as a fixed value. Fill the trigger with your own number and label.

Start from the smallest design that meets the requirements: one process, one store, no extra layer. Scale means more
load than one instance carries at the target latency, and you find that out by measuring, not by guessing.

## Blocks

| Block | Enters when | Gets worse | Revisit when |
|---|---|---|---|
| Load balancing | one instance cannot carry the measured load, or a single instance is a failure you cannot accept | one more hop and one more thing to keep healthy; sticky state becomes a problem | the balancer itself shows saturation or becomes the main failure source in the incident log |
| Cache | reads repeat and read latency or store load misses its target without it | stale data, invalidation bugs, one more component to run, a cold-start cost | hit rate falls below the value the design assumed for a stated window, or staleness complaints appear |
| CDN | static or cacheable responses travel far and edge latency misses its target | purge delay, cost per transfer, harder debugging of what a user saw | the share of cacheable traffic changes, or cost per transfer passes the budget |
| Relational database | data has relations, needs transactions, or queries are not known in advance | harder to spread writes across machines; schema changes need care | write volume or data size outgrows one primary at the target latency, measured |
| Key-value and document stores | access is by one key or by whole documents, and the shape of data changes often | no joins, weak ad hoc queries, consistency is the store's to define | a requirement needs queries over more than one field, or integrity across records |
| Replication | reads must scale, or the system must survive losing a machine or a zone | replicas lag; writes still go to one place; failover must be rehearsed | replica lag passes the freshness target, or failover time passes the availability target |
| Partitioning (sharding) | data or write volume no longer fits one machine, even after the cheaper fixes | cross-partition queries and transactions get hard; rebalancing is real work; hot keys appear | one partition carries a skewed share of load, or a query now spans partitions often |
| Queue | work can be done later, bursts must be smoothed, or a slow dependency must not block the caller | delay, duplicates, ordering questions, a backlog to watch | backlog age passes the delay the product accepts, or retries create duplicates you cannot undo |
| Monolith and services | see below | see below | see below |
| Client (front-end) | the work or data must live near the user: offline use, instant response, a rich view | many more devices and versions to support; state kept in two places | the client logic needs a release faster than users update, or the same logic is copied on several clients |

### Monolith and services

Start with one deployable unit with clear internal modules. Split a service out only when a requirement fails without
the split: a part must scale on its own, fail without taking the rest down, or be owned and released by a different
team. The split costs network calls, partial failures, versioned contracts and distributed tracing.

| Choice | Enters when | Gets worse | Revisit when |
|---|---|---|---|
| Monolith with modules | the default, while one team and one release rhythm fit | one deploy carries everything; one bug can stop everything | deploy waits on another team, or one module needs its own scaling |
| Separate services | a measured need for independent scale, failure isolation or ownership | calls can fail, data is duplicated, versions must stay compatible | cross-service calls dominate latency, or most changes touch several services at once |

### Client block

The client is part of the system: it holds state, retries, caches and can be offline. Name what the client may keep
(and for how long), what it may do without the server, and how it recovers when the server answers "unknown". Visual
design and component libraries are out of scope here.

## Consistency

Pick it per operation, not once for the whole system.

| Level | What the reader sees | Use when | Gets worse |
|---|---|---|---|
| Strong | the latest committed write, always | money, stock, uniqueness, anything where a stale read causes harm | latency and availability under partition; harder to spread |
| Eventual | the latest write soon, not at once | feeds, counters, search, caches, anything a short delay does not hurt | readers may see old data; conflicts need a rule |
| Per operation | strong where it matters, eventual elsewhere | most real systems: a payment is strong, the activity feed is eventual | two models to explain and test |

For each entry in the document, say which level applies and what the user sees during the delay. Revisit when the delay
you can tolerate (a number with a label) is shorter than the delay you measure.

## Order to consider

1. One process and one store, with the data model in the open.
2. Cache and CDN for repeated reads, if a read target fails.
3. Queue for slow or bursty work.
4. Replication for read scale and survival.
5. Partitioning last: it is the hardest to undo.

Whatever you add, write the three columns in the decision table: what it solves, what it makes worse, when to revisit.
