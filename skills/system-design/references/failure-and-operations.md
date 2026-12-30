# Failure and operations

A design is judged by how it behaves when something breaks. Write this part with the same care as the happy path.

## Failure table

One row per external dependency (and per internal piece whose loss hurts). Five columns, all filled:

| Dependency | Detection | Impact | Mitigation | Recovery |
|---|---|---|---|---|
| payment provider | timeout or error rate over a stated threshold for a stated window | orders cannot be paid | queue the charge, show "pending" to the user | replay the queue when the provider answers |
| primary store | failed health check several times in a row | no writes | serve reads from a replica, refuse writes with a clear error | promote a replica, check for lost writes |

Detection says how you notice (a metric and a threshold, not "monitoring"). Impact says what the user loses.
Mitigation is what runs while it is broken. Recovery is how it comes back and how you know nothing was lost.

## External writes: done, refused or unknown

A write to another system ends in one of three states:

- **done**: the other side confirmed.
- **refused**: the other side said no, clearly.
- **unknown**: a timeout, a dropped connection, a crash between sending and hearing back.

Design the unknown path on purpose. The design breaks between two steps: after you send and before you record, and
after you record and before you send. For each, say how the system finds out the truth later (ask the other side with
an idempotency key, reconcile on a schedule) and what the user sees meanwhile. Never treat unknown as refused, and
never retry a write that is not safe to repeat.

## Fault tolerance

- List single points of failure and decide, one by one, whether to accept, duplicate or work around them.
- Set timeouts on every call out of the process; no timeout means an unbounded wait.
- Retry with a limit and spacing, only for operations that are safe to repeat.
- Degrade on purpose: decide which features go dark first when a dependency is gone.
- Test the failure path at least once: a failover nobody has rehearsed is a hope.

How a cache, a queue, a call or a contended record fails, and how data comes back (RPO and RTO), is in
[failure patterns](failure-patterns.md).

## Trust boundaries

A short threat view: for each place where data or control crosses from one trust level to another, ask what can go
wrong and name the control. This is the security part of the design.

| Boundary | What can go wrong | Control |
|---|---|---|
| internet to public API | abusive volume, malformed input, stolen credentials | rate limit, input validation, short-lived credentials |
| service to data store | reading or writing data it should not touch | private network, a scoped credential per service |
| service to third-party vendor | data leaves your control, vendor outage | send only needed fields, contract terms, failure row above |

## Observability

Measure what tells you the estimated numbers hold, not everything you can. For each estimated number in the document,
name the metric that would show it is wrong: writes per second, reads per second, record count, storage growth, cache
hit rate, p95 latency, queue backlog age, error rate per dependency. Each alert needs an owner and an action. Logs and
traces must let you follow one unit of work from start to end.

## Cost of the design itself

Every component costs money, attention and failure modes. For each one, estimate the running cost (compute, storage,
transfer, vendor fees, with the source and date of any price) and the cost of operating it (on-call, upgrades,
learning). If a component's cost is larger than the requirement it serves, take it out or defer it.

## Deployment and rollback

Write how the design goes to production and how it goes back:

- Release in steps (a small share of traffic, then more), with the metric that stops the rollout.
- Data changes that can run both old and new code: add before you remove, backfill before you switch reads.
- Rollback: redeploy the previous version; say what happens to data written meanwhile, and which changes cannot be
  undone (name them before you ship, and give them extra review).
- Feature switches for risky paths, with an owner and a date to remove them.

If you cannot write the way back, the design is not ready to ship.
