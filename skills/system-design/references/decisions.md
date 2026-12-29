# Decisions

A decision is a choice between real options that has a price. Record the price and the moment to look again.

## Decision format

| Field | What to write |
|---|---|
| Options | the real alternatives (at least two), including "do nothing" when it is real |
| Choice | what was picked, in one sentence, tied to requirement IDs |
| Gets worse | what this choice makes worse: latency, cost, flexibility, a failure mode |
| Revisit when | a concrete trigger with a number and a label, such as "p95 read latency passes 200 ms for 7 days" |

A trigger without a number is a wish. The checker only looks for a digit, which is a heuristic: read the trigger and
ask whether someone could tell, from a dashboard, that it has fired.

Short example, for a shortener that puts a cache in front of its store:

- Options: no cache; a read cache; a larger store.
- Choice: a read cache, for the read latency target.
- Gets worse: stale redirects after a change, and one more component to run.
- Revisit when: hit rate stays under 80 % for 7 days.

## What was left out

Write down what you did not build, each with a trigger to add it:

| Item | Why not now | Add when |
|---|---|---|
| partitioning | one store carries the estimated volume | storage passes the measured limit of one machine, or one key takes a skewed share of load |
| custom aliases | the need is `speculative` | 3 customers ask for it in writing |

Leaving something out on purpose is a decision. Without a trigger it is an omission, and nobody will know when to
bring it back.

## Relation to the stack in use

The design says what to build; the record of what the project already uses says what exists. Point to that record in
one line and never copy it, because two copies drift apart. When the design adds a technology, say so in the decisions
table and let the stack record be updated by whoever owns it. Inventory first: a piece that already exists and meets the
requirement beats a new one.

## Reading proof

Use it on a complete document, as an optional step in `review` mode. It checks that the document stands on its own.

1. Give an agent with no other context only the document, not the code and not the conversation.
2. Ask it 5 questions the implementer would ask, for example:
   - What is the unit of work and what is its volume per day?
   - Which component serves each non-speculative requirement?
   - What happens when the main external dependency answers "unknown"?
   - How does this ship, and how does it go back?
   - Which items were left out, and what would bring them back?
3. Compare the answers with what the author knows to be true.
4. A wrong answer, or an answer of "not in the document", is a gap in the document. Fix the document, not the answer.

The proof finds missing and unclear text. It does not show the design is right: a document can be clear and still wrong.
