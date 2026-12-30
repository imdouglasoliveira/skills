# System design: example batch notifications

Worked example of the template, for work that runs in a batch and ends in an external write. Input: 240,000
notifications per day, 2 reads per write, 500 bytes per record, kept for 1 year of 365 days. Volume comes from
`scripts/estimate.mjs`; the batch arithmetic is written in the source column.

## 1. Context

A service that sends one batch of e-mail notifications per day through an external provider and records what happened
to each one.

- Users: the team that prepares the batch, and the people who receive the e-mails.
- In scope: send a batch, record the outcome per recipient, recover after a failure without sending twice.
- Out of scope: writing the message, choosing the recipients, other channels.
- Unit of work followed from start to end: one notification, from the row in the batch to its recorded outcome.

## 2. Requirements

| ID | Type | Requirement | Number | Unit | Label | Need |
|---|---|---|---|---|---|---|
| R-01 | functional | Send every notification of a batch by e-mail | | | target | now |
| R-02 | functional | Record the outcome per recipient: sent, refused or unknown | | | target | now |
| R-03 | nonfunctional | Time to finish a batch, on a day without a restore | 120 | minutes | target | now |
| R-04 | nonfunctional | Repeated e-mails for the same batch and recipient | 0 | e-mails | target | now |
| R-05 | nonfunctional | Recovery point (RPO): data that may be lost | 5 | minutes | target | now |
| R-06 | nonfunctional | Recovery time (RTO): time until sending works again | 60 | minutes | target | now |
| R-07 | nonfunctional | Retention of outcomes | 1 | years | target | now |
| R-08 | functional | Send through other channels | | | assumed | speculative |

## 3. Estimates

| Quantity | Value | Unit | Label | Source |
|---|---|---|---|---|
| Notifications per day | 240,000 | notifications/day | assumed | stated input |
| Reads per write | 2 | ratio | assumed | stated input |
| Bytes per record | 500 | bytes | assumed | stated input |
| Provider limit | 50 | sends/s | assumed | stated input, to be replaced by the limit in the contract, with its date |
| New rows per second, average | 2.8 | writes/s | estimated | 240,000 / 86,400 |
| Reads per second, average | 5.6 | reads/s | estimated | new rows per second x 2 |
| Records in 1 year | 87,600,000 | records | estimated | 240,000 x 365 x 1 |
| Storage, one copy | 43.8 GB | GB (1 GB = 10^9 bytes) | estimated | 87,600,000 x 500 bytes |
| Send rate needed for R-03 | 33.3 | sends/s | estimated | 240,000 / 7,200 s |
| Batch time at the provider limit | 80 | minutes | estimated | 240,000 / 50 = 4,800 s |
| Batch time with a lookup before each send | 160 | minutes | estimated | 240,000 x 2 calls / 50 = 9,600 s, if lookups share the provider limit |

Note: 43.8 GB does not include indexes, replicas or backups. The daily average hides the batch: while it runs, each
send costs two updates, one to claim the row and one to record the outcome, so the store takes up to 100 updates per
second. Sending at the provider limit leaves 40 minutes of slack against R-03. After a restore every send is preceded by
a lookup (section 6), so that day can take 60 + 160 = 220 minutes, which is why R-03 excludes it.

## 4. Components

```mermaid
flowchart LR
  app[Existing application] -->|inserts the batch| store[Relational database]
  worker[Sending worker] -->|claims rows, records outcomes| store
  worker -->|sends, looks up by key| provider[E-mail provider]
```

| Component | Kind | Requirement IDs | Existing | Notes |
|---|---|---|---|---|
| Relational database | internal | R-01, R-02, R-04, R-05, R-07 | yes | holds the batch table, which is also the queue; a batch stays on hold until a person releases it |
| Sending worker | internal | R-01, R-02, R-03, R-04 | no | one process, claims only released rows, keeps no state of its own |
| E-mail provider | external | R-01, R-03 | no | accepts our key with each send and answers lookups by it |

## 5. Decisions

| ID | Decision | Requirement IDs | Gets worse | Revisit when |
|---|---|---|---|---|
| D-01 | The queue is a table in the database that already exists, not a dedicated queue | R-01, R-02 | the batch competes with the application for the same database | claiming and recording take more than 20 % of the batch time, or application p95 grows more than 20 % while a batch runs |
| D-02 | Unique key of batch plus recipient, sent to the provider with each e-mail; the application creates the batch identifier and repeats it if it inserts the batch again; a row with an unknown result is looked up by that key and never resent blindly | R-02, R-04 | unknown rows finish later, and some wait for a person | unknown rows pass 0.1 % of a batch |
| D-03 | One sending process, with parallel sends held at the provider limit | R-03 | if the process stops, the batch stops until it restarts | a batch takes more than 100 minutes on 3 days in a month |
| D-04 | Daily full copy plus the database log copied every 5 minutes or less, outside the database machine | R-05, R-06 | storage for the copies, and hours of work for each rehearsal | a rehearsed restore takes more than 45 minutes |

## 6. Failure modes

| Dependency | Detection | Impact | Mitigation | Recovery |
|---|---|---|---|---|
| E-mail provider | time limit on the call, or error rate above 5 % over 1 minute | the batch stops moving | refused for good (invalid address): record it and go on; "try later" (rate limit): wait longer each time, up to 5 attempts, then leave the row for a person; no clear answer: mark it unknown and do not repeat it | 10 minutes after the last attempt, look up unknown rows by key, resend only those the provider says it never got, then resume |
| Relational database | failed connection 3 times in a row | nothing can be claimed or recorded, so nothing is sent | the worker stops sending when it cannot record the outcome | restore the copy; the sends of the lost minutes are not recorded, so sending resumes 10 minutes after the failure and, until the current batch ends, every row without an outcome is looked up by key right before it is sent; a batch lost in those minutes is inserted again with the same identifier and goes through the same lookups |
| Sending worker | no row gets an outcome for 5 minutes while released rows are unsent | the batch is late; rows claimed at the time of the stop have an unknown result | restart it automatically, with the old process stopped first | go on with unclaimed rows; treat claimed rows with no outcome as unknown and look them up 10 minutes after they were claimed |

## 7. Trust boundaries

| Boundary | What can go wrong | Control |
|---|---|---|
| Existing application to Relational database | a wrong batch goes out to everyone | the batch is inserted on hold; a person sees the count and a sample, and releases it |
| Sending worker to E-mail provider | leaked credential, more personal data sent than needed | scoped credential kept outside the code; only the address, the message and our key leave |

## 8. Operations and rollback

- How it goes to production: one batch of 100 internal recipients, then 5 % of a real batch, then the whole batch.
- What is measured to know the estimated numbers hold: sends per second, batch duration, minutes since the last recorded outcome, unknown rows per batch, storage growth.
- How to go back: stop the worker; the previous way of sending takes only rows never claimed; claimed rows with no outcome are looked up by key first, 10 minutes after they were claimed.
- Recovery: up to 5 minutes of data may be lost and sending is back within 60 minutes; the restore has not been rehearsed yet, and the first rehearsal comes before the first full batch.

## 9. Left out

| Item | Why not now | Add when |
|---|---|---|
| Dedicated queue | the table carries the batch, and R-03 holds with 40 minutes of slack | the trigger of D-01 is met |
| Second e-mail provider | no requirement asks for sending during a provider outage | provider outages make 2 batches miss R-03 in a quarter |
| Other channels | R-08 is speculative | the product owner sets a target for it with a number |

## 10. Open questions

- What is the send limit in the contract, and do lookups count against it? (owner: example owner, date: 2026-01-31)
- For how long does the provider answer lookups by key, and how late can it still accept a request that timed out? The 10 minutes in section 6 are `assumed` until then. (owner: example owner, date: 2026-01-31)
