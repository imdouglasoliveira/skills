# Failure patterns

Open this when the design has a cache, a queue, a call to another service, a record that many writers fight over, or
data that cannot be rebuilt. It names how each one tends to fail and what the design can answer. The failure table and
the unknown path are in [failure and operations](failure-and-operations.md).

Pick the rows that match a requirement, write the answer in section 5 or 6 of the document, and put your own number
and label on it. No row here carries a default time, size or limit.

## Cache

| Pattern | Sign | Design answer | Gets worse |
|---|---|---|---|
| Many keys expire together | store load jumps at a regular interval, usually right after a bulk load | add a random part to each expiry time, or refresh in the background before it ends | entries live for different times, so staleness is harder to state |
| A hot key expires | many identical reads reach the store in the same instant | let one request rebuild the value while the others wait or get the old one for a stated time | a slow rebuild holds the waiting requests, or readers see old data for longer |
| Lookups for a key that does not exist | misses that never turn into hits, often from a scan or a broken client | remember "not found" for a short stated time; reject malformed keys before the lookup | a record created just now can look missing until that time ends |
| The cache is down | cache errors, and every read goes to the store | time limit on the cache call, read from the store, and shed load the store cannot carry | slower reads; the store needs room for that load, or some users are refused |
| Cold cache after a restart | low hit rate and high store load after a deploy or a failover | load the most read keys first, or let traffic in by steps | start takes longer and there is a warm-up list to maintain |

If the store cannot survive without the cache, the cache is not an optimization: it is a dependency, and it needs its
own availability number and a row in section 6.

## Queue

| Pattern | Sign | Design answer | Gets worse |
|---|---|---|---|
| The same message arrives twice | duplicate effects, usually after a consumer stops between doing the work and confirming it | make the effect safe to repeat with a unique key per unit of work: in your own store, save the key together with the effect; in another service, send the key along, or ask by key before repeating | one more key to store, and a rule for how long to keep it |
| A message always fails | the same message comes back and blocks or slows the ones behind it | limit the attempts, then move it to a separate place with an owner and a way to replay it | someone has to look at that place, and order is lost for the moved message |
| The backlog grows without limit | more goes in than comes out for longer than a burst | cap the queue and slow down or refuse the producer; decide which work can be dropped | producers see refusals and need their own answer to them |
| Order matters | a later event is applied before an earlier one | order only within one key, or carry a version and ignore older ones | less parallel work, and one slow item holds its key |
| Nobody notices the delay | the message count looks normal while users wait | measure the age of the oldest message and compare it with the delay the product accepts | one more alert that needs an owner |

Message count alone says little: a long queue that drains fast is fine, and a short one that is stuck is not.

## Calls to another service

| Pattern | Sign | Design answer | Gets worse |
|---|---|---|---|
| A call with no time limit | workers all busy waiting, while the machine looks idle | a time limit on every call, shorter than the one the caller above has | some slow answers that would have arrived are thrown away as unknown |
| Immediate retry | the failing service gets more traffic exactly when it is weakest | limited attempts, a growing wait and a random part in it, only for operations safe to repeat | the caller waits longer before hearing "no" |
| Retries at several layers | one user action turns into many calls, since each layer multiplies the one above | retry in one layer only, and let the others pass the error up | the chosen layer must know which errors are worth repeating |
| The dependency stays down | every request waits the full time limit before failing | circuit breaker: after repeated failures, stop calling for a while, answer at once, then test with a few calls | a wrong threshold cuts off a healthy service; one more state to watch |
| One slow dependency takes everything | features that do not use it stop too | separate pools of workers or connections per dependency | capacity sits idle in one pool while another is full |

## Contended record

| Pattern | Sign | Design answer | Gets worse |
|---|---|---|---|
| Two writers overwrite each other | an update disappears with no error | conditional write: send the version that was read, and refuse the write if it changed | the loser reads again and repeats, which costs more as contention rises |
| One counter takes every write | lock waits on one row while the rest of the store is idle | split the record into parts and add them up on read | reads cost more, and a limit such as "never below zero" is harder to hold |
| Writers must act one at a time | failed conditional writes keep growing | a queue per key, with a single consumer for each key | the answer is no longer immediate, and the consumer is one more piece that can stop |

## Reads after a write

| Pattern | Sign | Design answer | Gets worse |
|---|---|---|---|
| The author does not see their own change | "I saved it and it is gone", then it shows up later | send that user's reads to the primary for a stated time after a write | more load on the primary, and the time must cover the replica lag you measure |
| The delay varies too much for a fixed time | the complaint returns when replicas fall behind | return a version with the write, and read from a replica only when it has reached that version | the client or session carries the version, and a read may wait |

## Recovery

Two numbers, each with a unit and a label, set by the owner of the data:

- **RPO** (recovery point objective): how much data may be lost, as time before the failure.
- **RTO** (recovery time objective): how long until the service works again.

They are requirements, so they go in section 2 and need a component or a decision that covers them.

| Pattern | Sign | Design answer | Gets worse |
|---|---|---|---|
| A replica is treated as a backup | the plan for a wrong delete is "we have a replica" | keep copies from earlier points in time: a replica repeats a mistaken delete within its lag | storage for the copies, and rules for who can delete them |
| A backup is treated as high availability | losing one machine means waiting for a full restore | a replica ready to take over when RTO is shorter than a restore | one more copy running, and a failover to rehearse |
| Everything is backed up the same way | copies of data that another source can produce | rebuild derived data from its source, and measure how long that takes against RTO | the rebuild loads the source at a bad moment |
| The restore was never tried | nobody can say how long it takes or who does it | rehearse the restore, and write down the date, the time it took and the point it came back to | hours of work at each rehearsal, on a date someone has to keep |

After a restore, the outside world is ahead of your data: messages were sent and payments were taken in the lost
interval. Say how the design finds that out before it repeats any of them.

## Before adding any of this

Each answer above is a piece to build, watch and explain. It enters the design only if a requirement fails without it
(S-04); otherwise it goes to "Left out" with a trigger.

