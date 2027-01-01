---
name: ui-poc
description: >
  Scopes, builds and reviews an interface POC (proof of concept, prototype, mockup)
  that a person will click through to approve behavior before any product code. Finds
  the decision the POC must settle, chooses how much of the product to rebuild (one
  piece, one flow, one area or the whole app), interviews only when an answer changes
  what gets built, and delivers a clean screen with the controls out of sight. Use on
  "POC", "protótipo", "proposta de tela", "mockup", "quero ver a tela antes".
use-when:
  - someone asks for a POC, prototype, mockup or screen proposal to approve
  - a plan or task has a screen whose behavior needs approval before the code
  - a previous POC was rejected or came back with "too much on the screen"
  - fazer uma POC, protótipo ou proposta de tela para aprovar antes de implementar
do-not-use-for:
  - production components or pages
  - turning an approved design into code
  - a technical proof of concept with no screen (API, database, library, performance)
  - reviewing a screen that already ships
  - the wording of one blocked field or error (use guidance-messages)
  - a question that reading the code or running a command settles
metadata:
  version: "1.0.0"
  license: MIT
---

# UI POC

A POC exists so a person can decide. They open it, use it for a minute and say yes, no or "change this". Everything on the screen that does not help that decision is in the way, and everything missing from it comes back as another round.

## 1. Name the decision

Write one sentence before anything else: **"With this POC, <person> decides <what>."**

- No decision to make: say so and go straight to the plan or the code.
- Two unrelated decisions: two POCs, or one after the other.
- A fact (does it fit at 280 px, does the API return this) is not a decision. Check it yourself.

## 2. Look before asking

Read what already answers the question, and do not ask the person what a file says:

- the screen as it is today: the running app or its code, on every surface where it exists (web, editor extension, mobile);
- the last approved POC and what was rejected, with the reason;
- the interface standard of the project: design system, component plan, `DESIGN.md`, interface premises, approved texts;
- the plan or specification, with its names and states.

Note three lists: what already exists, what is new, and the component that already solves each part.

## 3. Choose how much to rebuild

| Scope | What works | Choose it when the decision is about |
|---|---|---|
| **Piece** | one component inside its real page; the controls around it open what they open today, or are left out | a detail: placement, density, one control |
| **Flow** | every menu opens; one task works end to end | a new function inside a product that exists |
| **Area** | every menu opens; the flows that touch each other work end to end | functions that share lists, states or navigation |
| **Whole product** | all current and new screens navigate and respond | consistency, navigation or the feel of the whole, or the person asked for it |

Take the **smallest scope that does not fake what is being decided**. A new function is judged next to the real header, the real data and the real density, never alone on an empty page.

What is outside the scope still has a rule: a control that is visible responds. Show the current screen behind it, or do not draw the control. "This opens the form that exists today" is not a response.

## 4. Ask only what changes the build

Ask when two answers would lead to different POCs and nothing you read settles it. One round, up to four questions, each with a short example, your recommendation and what changes with each answer. Pick from:

1. What do you need to decide when you see it?
2. Is it only the new part, or the whole product with the new part in place?
3. Which behavior do you want to try, and which one is enough to see?
4. One proposal, or two or three different directions to compare?
5. What in the current screen must stay, and what bothers you?
6. Where will it be used: web, extension, phone?

Do not ask when the request already answers, when the project standard answers, or when the person asked for autonomy. Then take your recommendation, say it in one line ("I am rebuilding the whole panel, since the decision is consistency") and go on.

**Direction check.** When the layout is new or the scope is an area or larger, send a text sketch of the main screen in the conversation before building: groups, real labels and two or three example rows, in up to 15 lines. It costs a minute and catches the wrong direction. If the person is not there to answer, keep going and keep the sketch on record.

Variations are for an open direction. Two or three that differ in structure, not in color, behind the same switch. A settled direction gets one proposal.

## 5. Build it clean

- **It opens on the interface**, and only on it: no title bar, list of links, legend, numbered marker or explanation around the product.
- **Configuration out of sight.** Width, theme, state, variation and markers live in a drawer behind one discreet button. The same states also open by address (`#state+dark`), for tests and screenshots.
- **Local and throwaway.** One HTML file with CSS and plain JavaScript that opens by double click, unless the project says otherwise. No network, no real data, no production code touched.
- **Believable data.** Real lengths, real quantities, a long name, an empty list, a failure. Fictitious people and customers.
- **Same component, same look.** Copy the component the product already has. When two surfaces use different technologies, build it twice and keep the two alike.
- **Every state that changes the decision:** empty, loading, failed, in progress, done, and the way back from each dangerous action.

## 6. Make it readable at a glance

- **One thing, one place.** The same item in two lists makes the reader compare. Merge the lists and put the difference on the row.
- **A group title says the state of what is inside.** "Running now" and "Waiting in line" can be read without help. "Jobs" or "Tests" cannot: is it running or waiting?
- **What depends on the person comes first.** Then what is happening, then what waits.
- **Each number, badge and column must change what the person does.** If not, it goes to the detail or leaves.
- **Label, placeholder, state and message** follow `guidance-messages`: the word the person already uses, one name per concept, sentence case. A placeholder is an example, never the label.

Test: cover everything except one group title and one row. Someone who never saw the screen must say what it is and whether it is happening now.

## 7. Review before the person sees it

Reviewers with little context, each with one job, and never the one who built it:

| Review | Looks for |
|---|---|
| Use | what confuses, repeats, is excessive or has no way back |
| Consistency | component, name or text that differs from the product |
| Browser | every visible control clicked, each width and theme, keyboard, contrast, no error |

Give them the decision from step 1 and the person's own words, as a list. They answer rule by rule, with evidence. Fix, then check again only what changed. Look at the main screenshots yourself before handing over.

## 8. Hand over and record

- Send one link or path, what the person decides, and up to five open points, each with an example and a recommendation. Do not describe how it was built.
- Rejected: write down what was said, in the person's words, before changing anything. What holds for any screen goes to the project standard, so nobody has to repeat it.
- Approved: copy texts, layout per width and choices to the specification. Whoever implements reads the specification, not the POC.
- The POC never becomes the product. It stays on its own branch as evidence.

## Signs that it went wrong

- The person asks "what is this?" about a label.
- The first answer is about the frame around the product, not about the product.
- A button answers with a notice that it would open something.
- The same round of feedback arrives twice.
- The POC shows only the new part, and the person cannot tell where it lives.

## Sources

What came from where, and what was left out, is in `references/sources.md`.
