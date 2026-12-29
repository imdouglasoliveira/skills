# System design: example URL shortener

Worked example of the template. Input: 100 million new URLs per day, 10 reads per write, 100 bytes per record, kept for
10 years of 365 days. All arithmetic comes from `scripts/estimate.mjs`.

## 1. Context

A service that turns a long URL into a short code and redirects the short code back to the long URL.

- Users: people who share links, and anyone who opens a shared link.
- In scope: create a short link, redirect it, expire it after 10 years.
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
| R-08 | functional | Refuse to redirect to a URL flagged as unsafe | | | target | now |

## 3. Estimates

| Quantity | Value | Unit | Label | Source |
|---|---|---|---|---|
| New URLs per day | 100,000,000 | URLs/day | assumed | stated input |
| Reads per write | 10 | ratio | assumed | stated input |
| Bytes per record | 100 | bytes | assumed | stated input |
| Retention | 10 | years of 365 days | target | R-05 |
| Writes per second | 1,157.4 | writes/s | estimated | 100,000,000 / 86,400 |
| Reads per second | 11,574.1 | reads/s | estimated | writes per second x 10 |
| Records in 10 years | 365,000,000,000 | records | estimated | 100,000,000 x 365 x 10 |
| Storage, one copy | 36.5 TB | TB (1 TB = 10^12 bytes) | estimated | 365,000,000,000 x 100 bytes |
| Code length, base 62 | 7 | characters | estimated | 62^6 = 56,800,235,584 is below the record count, 62^7 = 3,521,614,606,208 is above |

Note: 36.5 TB does not include code, dates, indexes or replicas. With 6 characters the codes run out: 62^6 =
56,800,235,584 is smaller than 365,000,000,000. No peak factor was given, so no peak is computed.

## 4. Components

```mermaid
flowchart LR
  user[Client] --> api[Redirect API]
  api --> cache[Read cache]
  cache --> store[Key-value store]
  api --> rep[Reputation API]
```

| Component | Kind | Requirement IDs | Existing | Notes |
|---|---|---|---|---|
| Redirect API | internal | R-01, R-02, R-03 | no | stateless, one unit of work per request |
| Key-value store | internal | R-01, R-02, R-05 | no | short code as key, long URL as value |
| Read cache | internal | R-02, R-03 | no | holds recent redirects only |
| Reputation API | external | R-08 | no | rejects URLs flagged as unsafe before a code is issued |

## 5. Decisions

| ID | Decision | Requirement IDs | Gets worse | Revisit when |
|---|---|---|---|---|
| D-01 | Key-value store instead of a relational database | R-01, R-02, R-05 | no joins or range queries over links | a requirement needs queries over more than 1 field |
| D-02 | Read cache in front of the store | R-02, R-03 | stale redirects after a change, and one more component to run | cache hit rate stays under 80 % for 7 days, or p95 redirect latency passes 100 ms |
| D-03 | 7 characters in base 62 | R-01, R-05 | codes are long to type by hand | records pass 3,000,000,000,000 (62^7 is 3,521,614,606,208) |

## 6. Failure modes

| Dependency | Detection | Impact | Mitigation | Recovery |
|---|---|---|---|---|
| Reputation API | timeout above 2 s or error rate above 5 % over 1 minute | new links cannot be checked | queue the check, issue the link as pending and block redirects until checked | replay the queue when the API answers again |
| Key-value store | health check fails 3 times in a row | no creates and no cache-miss redirects | serve cached redirects, refuse creates with a clear error | restore the replica and refill the cache |

## 7. Trust boundaries

| Boundary | What can go wrong | Control |
|---|---|---|
| Internet to Redirect API | abusive volume, links to unsafe pages | rate limit per client, reputation check on create |
| Redirect API to Key-value store | unauthorized reads or writes | private network and a scoped credential |

## 8. Operations and rollback

- How it goes to production: deploy one region, send 5 % of traffic, then raise to 100 % in steps.
- What is measured to know the estimated numbers hold: writes per second, reads per second, record count, cache hit rate, p95 latency.
- How to go back: redeploy the previous version; links already created stay valid because the code format does not change.

## 9. Left out

| Item | Why not now | Add when |
|---|---|---|
| Custom aliases | R-06 is speculative | 3 customers ask for it in writing |
| Click analytics | R-07 is speculative | the product owner sets a target for it with a number |

## 10. Open questions

- Which retention applies to expired links? (owner: example owner, date: 2026-01-31)
