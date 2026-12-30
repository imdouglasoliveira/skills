---
name: system-design
description: "Use before proposing how to design a service or system (desenhar um servico, system design, arquitetura do sistema) or estimating its load (volumetria): requirements, numbers, trade-offs, failures."
argument-hint: "[design|estimate|review|evolve] [service, feature or SYSTEM-DESIGN.md path]"
use-when:
  - designing a new service, or a change that adds data that is hard to change or a relevant load (system design, arquitetura do sistema, requisitos nao funcionais)
  - estimating writes, reads and storage from a stated input (volumetria, estimativa de carga)
  - reviewing or evolving an existing design against its numbers and against the code
do-not-use-for:
  - user interface, screens and visual design system work
  - detailed relational schema, keys, indexes and migrations
  - REST API schema, routes and response codes
  - mapping, scoring or documenting an existing codebase's architecture
  - a small change that adds no new data and no new load (answer in a few lines, no document)
metadata:
  version: "1.1.0"
  license: MIT
---

# System design

Turn a need into a small design whose every number has a unit and a label, and whose every component exists because a
requirement fails without it. Answer in the user's language; keep file names, labels and codes in English.

Paths in this file and in `references/` (`scripts/`, `templates/`, `references/`) are relative to this skill's folder.

## Modes

- `design`: from requirement to document (`templates/SYSTEM-DESIGN.md`). Ask only what is missing for a number.
- `estimate`: run `scripts/estimate.mjs`, show the arithmetic and the assumptions, and stop at the number. For an
  availability target, run `scripts/estimate.mjs availability` with the pieces the request cannot do without.
- `review`: read-only. Run `scripts/check-design.mjs`; compare the document with the code in both directions (what the
  document promises and the code lacks, what the code has and the document does not say). For a complete document, an
  optional step is the reading proof: an agent with no context gets only the document and answers 5 questions the
  implementer would ask; a wrong answer or "not in the document" is a gap in the document.
- `evolve`: existing system. Measure first (real load, real size), then repeat the loop only for what changes.

## Depth

- A small change gets an answer of up to 10 lines: the need, the one number that matters, what gets worse.
- A full document is for a new service, data that is hard to change, or relevant load. Nothing else earns one.
- Unsure which one applies: start with the short answer and offer the document.

## Loop

1. Requirements: functional and nonfunctional, each with number, unit and label (`references/requirements.md`).
2. Estimate: only what changes a decision (`references/estimation.md`).
3. Design: the smallest design that meets the requirements (`references/building-blocks.md`).
4. Trade-offs: what each choice makes worse and when to revisit it (`references/decisions.md`).
5. Failures: dependencies, external writes, trust boundaries, rollout (`references/failure-and-operations.md`); with a
   cache, a queue, a call to another service, a contended record or data that cannot be rebuilt, also
   `references/failure-patterns.md`.
6. Review: run the checker, then compare with the code.

Build one thin path from end to end first, then widen it.

## Rules

| # | Rule | Check |
|---|---|---|
| S-01 | A nonfunctional requirement has a number, a unit and a label (`target`, `estimated`, `measured`, `assumed`) | script |
| S-02 | Every need is classed `now`, `soon`, `nice` or `speculative`; a speculative need gets no component | script |
| S-03 | Take inventory of what already exists before adding anything | review |
| S-04 | The smallest design that meets the requirements; a component enters only if a requirement fails without it | script |
| S-05 | Estimate only what changes a decision; every number carries a label | script |
| S-06 | Peak over average: use the measured ratio; with no measurement the factor comes from the user and is `assumed`; the skill ships no default factor | script |
| S-07 | No made-up capacity limit: it comes from a measurement or the vendor page, with a date | review |
| S-08 | Follow one unit of work (an order, a job) from start to end; load and limit in the same unit | review |
| S-09 | Each block states what it solves, what it makes worse and when to revisit, with a concrete trigger | script |
| S-10 | An external dependency has detection, impact, mitigation and recovery | script |
| S-11 | An external write ends in done, refused or unknown; design the unknown path, and the design breaks between two steps | review |
| S-12 | First the thin path from end to end, then the rest | review |
| S-13 | A recommendation carries its source: `official`, `deduction` or `experience` | review |
| S-14 | Existing system: measure before proposing | review |
| S-15 | Threats per trust boundary: what can go wrong there, and the control | script (section present) |
| S-16 | How it ships and how it goes back is written down | script (section present) |
| S-17 | Every `now` requirement is covered by a component or a decision | script |
| S-18 | A piece that holds data, state or a backlog says how it fails, even when it is internal | script (warning) |
| S-19 | An availability target is compared with the chain it depends on, copies and serial dependencies included | review |
| S-20 | Data that cannot be rebuilt has a recovery point and a recovery time, with a rehearsed restore | review |

## References

| Question | Open |
|---|---|
| What is required, and how sure are we of each number? | [requirements](references/requirements.md) |
| How much write, read and storage? | [estimation](references/estimation.md) |
| Which block, when does it enter, what gets worse? | [building blocks](references/building-blocks.md) |
| What fails, who can attack it, how does it ship and go back? | [failure and operations](references/failure-and-operations.md) |
| How do a cache, a queue, a call or a contended record fail, and how does data come back? | [failure patterns](references/failure-patterns.md) |
| How to record a choice and what was left out? | [decisions](references/decisions.md) |

Template: `templates/SYSTEM-DESIGN.md`. Worked examples: [url shortener](examples/url-shortener.md) (many reads) and
[batch notifications](examples/batch-notifications.md) (batch work with an external write). The examples show the
format. Take requirements, components and numbers from the case at hand, never from an example. A number nobody gave
you, such as a recovery time, is a question to the user or an `assumed` value you say is yours.

## What the checker proves

`scripts/check-design.mjs` proves completeness, not quality: it checks that the document has its number, label,
requirement, coverage, trigger and failure row, and says nothing on whether the architecture is good. A `WARN` line
does not fail the run: it names an internal piece with no complete failure row. If the piece holds data, state or a
backlog, write how it fails; if it holds none, a row that ends in "restart it" is enough. A decision trigger passes when it holds any digit: the digit is a heuristic for "concrete", so read the trigger
yourself. A green run means nothing is missing, not that the choices are good.

## Close

- [ ] Every nonfunctional requirement has number, unit and label.
- [ ] Every component points to a requirement that is not `speculative`, and every `now` requirement is covered.
- [ ] Every decision says what gets worse and when to revisit it, with a number.
- [ ] Every external dependency, and every piece that holds data, has a failure row; external writes cover "unknown".
- [ ] Rollout and the way back are written.
- [ ] The checker was run, and its findings and warnings are fixed or explained.
