# System design: example URL shortener

Worked example of the template. Input: 100 million new URLs per day, 10 reads per write, 100 bytes per record, kept for
10 years of 365 days. All arithmetic comes from `scripts/estimate.mjs`.

## 1. Context

A service that turns a long URL into a short code and redirects the short code back to the long URL.

- Users: people who share links, and anyone who opens a shared link.
- In scope: create a short link, redirect it, keep it for 10 years.
- Out of scope: custom aliases, click analytics, accounts.
- Unit of work followed from start to end: one short link, from creation to the redirect that uses it.

## 2. Requirements

| ID | Type | Requirement | Number | Unit | Label | Need |
|---|---|---|---|---|---|---|
| R-01 | functional | Create a short code for a long URL | | | target | now |
| R-02 | functional | Redirect a short code to its long URL | | | target | now |
| R-03 | nonfunctional | Redirect latency, p95 | 100 | ms | target | now |
| R-04 | nonfunctional | Redirect availability | 99.9 | % | target | now |
| R-05 | nonfunctional | Retention of every link | 10 | years | target | now |
| R-06 | functional | Custom aliases chosen by the user | | | assumed | speculative |
| R-07 | functional | Click analytics per link | | | assumed | speculative |
| R-08 | functional | Refuse to create a link to a URL flagged as unsafe | | | target | now |
| R-09 | nonfunctional | Recovery point (RPO): new links that may be lost if every live copy of the store is lost | 5 | minutes | target | now |
| R-10 | nonfunctional | Recovery time (RTO): time until redirects work again after losing one copy of the store | 60 | minutes | target | now |

## 3. Estimates

| Quantity | Value | Unit | Label | Source |
|---|---|---|---|---|
| New URLs per day | 100,000,000 | URLs/day | assumed | stated input |
| Reads per write | 10 | ratio | assumed | stated input |
| Bytes per record | 100 | bytes | assumed | stated input |
| Retention | 10 | years of 365 days | target | R-05 |
| Availability of one Redirect API instance | 99.5 | % | assumed | stated input |
| Availability of the Key-value store | 99.95 | % | assumed | stated input, replica included |
| Reads one Redirect API instance carries | 11,574.1 | reads/s | assumed | all reads; measure before launch, together with 1,157.4 creates/s |
| Reads the Key-value store carries with no cache | 11,574.1 | reads/s | assumed | all reads; measure before launch, together with 1,157.4 creates/s |
| Writes per second | 1,157.4 | writes/s | estimated | 100,000,000 / 86,400 |
| Reads per second | 11,574.1 | reads/s | estimated | writes per second x 10 |
| Records in 10 years | 365,000,000,000 | records | estimated | 100,000,000 x 365 x 10 |
| Storage, one copy | 36.5 TB | TB (1 TB = 10^12 bytes) | estimated | 365,000,000,000 x 100 bytes |
| Redirect path availability | 99.9475 | % | estimated | `estimate.mjs availability --component api=99.5x2 --component store=99.95 --target 99.9`; meets R-04 |
| Codes in use after 10 years | 10.4 | % | estimated | 365,000,000,000 / 3,521,614,606,208 |
| Code length, base 62 | 7 | characters | estimated | 62^6 = 56,800,235,584 is below the record count, 62^7 = 3,521,614,606,208 is above |

Note: 36.5 TB does not include code, dates, indexes or replicas. With 6 characters the codes run out: 62^6 =
56,800,235,584 is smaller than 365,000,000,000. No peak factor was given, so no peak is computed.

The availability chain counts only what a redirect cannot do without. The cache stays out because the API reads the
store when the cache is down (D-04), and the Reputation API stays out because it is called on create, not on redirect.
The two API copies are assumed to fail independently.

Two things can undo that number. If one instance, or the store without the cache, does not carry the whole load, the
second copy or the direct read no longer counts: one API instance and the store give 99.4502 %, which misses R-04. And
the traffic entry that takes a failed instance out belongs to the hosting platform and is not in the chain: R-04 still
holds only if that entry offers 99.9525 % or more.

## 4. Components

```mermaid
flowchart LR
  user[Client] --> api[Redirect API]
  api --> cache[Read cache]
  api -->|creates, and reads when the cache is down| store
  cache --> store[Key-value store]
  api --> rep[Reputation API]
```

| Component | Kind | Requirement IDs | Existing | Notes |
|---|---|---|---|---|
| Redirect API | internal | R-01, R-02, R-03, R-04 | no | stateless, two instances, one unit of work per request |
| Key-value store | internal | R-01, R-02, R-04, R-05 | no | short code as key, long URL as value |
| Read cache | internal | R-02, R-03 | no | holds recent redirects only |
| Reputation API | external | R-08 | no | rejects URLs flagged as unsafe before a code is issued |

## 5. Decisions

| ID | Decision | Requirement IDs | Gets worse | Revisit when |
|---|---|---|---|---|
| D-01 | Key-value store instead of a relational database | R-01, R-02, R-05 | no joins or range queries over links | a requirement needs queries over more than 1 field |
| D-02 | Read cache in front of the store | R-02, R-03 | stale redirects after a change, and one more component to run | cache hit rate stays under 80 % for 7 days, or p95 redirect latency passes 100 ms |
| D-03 | 7 characters in base 62, drawn at random and written only if the code is free | R-01, R-05 | codes are long to type by hand, and by year 10 about 1 create in 10 needs another draw | records pass 3,000,000,000,000 (62^7 is 3,521,614,606,208) |
| D-04 | Two Redirect API instances, and a direct read from the store when the cache is down | R-02, R-04 | one more instance to pay for, idle most of the time, and more load on the store while the cache is out | measured redirect availability stays under 99.9 % for 30 days, or p95 redirect latency passes 100 ms during a cache outage |
| D-05 | One replica of the store that can take over, with a create confirmed only after the replica has it, plus a weekly full copy and the log copied every 5 minutes or less to separate storage | R-05, R-09, R-10 | creates are slower and stop while the replica is out; three full copies to pay for: 109.5 TB after 10 years, before logs and indexes | a rehearsed takeover takes more than 45 minutes |

## 6. Failure modes

| Dependency | Detection | Impact | Mitigation | Recovery |
|---|---|---|---|---|
| Reputation API | timeout above 2 s or error rate above 5 % over 1 minute | new links cannot be checked, so none is created; redirects are not affected | refuse creates with a clear error | accept creates again when the API answers |
| Key-value store | health check fails 3 times in a row | no creates and no cache-miss redirects | serve cached redirects, refuse creates with a clear error | the replica takes over with every confirmed link; links deleted by mistake come back one by one from the separate copy, because the replica repeats the delete |
| Read cache | error rate above 5 % over 1 minute | slower redirects and more load on the store | read from the store directly, with a time limit on the cache call | restart it empty and let reads refill it, watching the load on the store |
| Redirect API | health check of one instance fails 3 times in a row | none while the other instance carries the whole load; no redirects if both fail | the platform's traffic entry sends everything to the other instance | restart the instance; it holds no data to restore |

## 7. Trust boundaries

| Boundary | What can go wrong | Control |
|---|---|---|
| Internet to Redirect API | abusive volume, links to unsafe pages | rate limit per client, reputation check on create |
| Redirect API to Key-value store | unauthorized reads or writes | private network and a scoped credential |
| Redirect API to Reputation API | a long URL can carry a token or personal data to a third party | send only the URL, never who created it, and say so in the terms of use |

## 8. Operations and rollback

- How it goes to production: deploy one region, send 5 % of traffic, then raise to 100 % in steps.
- What is measured to know the estimated numbers hold: writes per second, reads per second, record count, cache hit rate, p95 latency.
- How to go back: redeploy the previous version; links already created stay valid because the code format does not change.
- Recovery: losing one copy of the store loses no confirmed link, and redirects are back within 60 minutes. Losing both loses up to 5 minutes of new links, whose codes may later point somewhere else, and takes far longer: 36.5 TB in 60 minutes would need 10.1 GB/s. Neither the takeover nor the restore of a sample of links has been rehearsed yet; both come before launch.

## 9. Left out

| Item | Why not now | Add when |
|---|---|---|
| Custom aliases | R-06 is speculative | 3 customers ask for it in writing |
| Click analytics | R-07 is speculative | the product owner sets a target for it with a number |

## 10. Open questions

- What availability does the hosting platform offer for its traffic entry? (owner: example owner, date: 2026-01-31)
- What happens to a link after its 10 years: is it deleted, or does it answer "expired"? (owner: example owner, date: 2026-01-31)
