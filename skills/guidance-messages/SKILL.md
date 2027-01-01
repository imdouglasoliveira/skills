---
name: guidance-messages
description: >
  Writes and reviews the text inside an interface so a person understands it at a
  glance: field label, group title, state, counter, placeholder, button, empty list,
  loading, failure, confirmation, success and the message for someone who is stuck
  (mensagens de orientação). Starts from the words the product already uses, keeps one
  name per concept and cuts text that does not help. For what is missing, pt-BR opens
  with "Falta" and English opens with the verb.
use-when:
  - writing or reviewing a required-field, error or validation message in an interface
  - a screen blocks or refuses to continue without saying what is missing
  - naming a field, a group of items, a state, a tab or a counter, or writing a placeholder
  - defining a toast, an inline notice, a footer hint, an empty state or a confirmation
  - reviewing all the text of a screen, or the same concept appears with two names
  - escrever ou revisar mensagens de orientação, campo obrigatório e texto de validação
  - escolher rótulo, título de grupo, placeholder ou nome de estado de uma tela
do-not-use-for:
  - marketing copy or long-form text
  - visual and UX review of a whole screen
  - error handling in code, such as exceptions and logs
  - the business rule of what is required (it lives in the backend, this skill only explains it)
metadata:
  version: "2.0.0"
  license: MIT
---

# Guidance messages

The reader is in the middle of a task. They do not read the screen, they scan it. Each piece of text has one job: say what this is, what is happening, or what to do next. This applies to any interface: web app, editor extension, mobile app, CLI form.

## Order of work

1. **List the words that already exist.** Before writing, search the product for the object and the action: labels, states, buttons, messages, on every surface. Keep the word in use. Two words for the same thing is a finding, whoever wrote it.
2. **Delete first.** For each text, ask what the person would do differently without it. Nothing: it leaves. Title and help text that say the same thing become one.
3. **Classify what is left** by the table below and write it by the pattern of its type.
4. **Run the glance test.**
5. **Deliver** the table of changes, and ask only about the names that appear on many screens.

## Which text is this?

| Type | The question it answers | Pattern |
|---|---|---|
| Field label | What goes here? | the thing, in the person's word, always visible |
| Group title, tab | What is in here, and is it happening now? | the state of what is inside |
| State on a row | What is going on with this? | what it is doing and since when, or what it waits for |
| Counter | How many need me? | only if the number changes what the person does |
| Placeholder | What does a good answer look like? | an example, never the label nor a rule |
| Button | What happens if I press? | verb and object, repeated in the result |
| Missing something | What do I still have to do? | **Falta** + control verb + what (pt-BR); control verb + what (English) |
| System failure | What did not work, and now? | what did not happen + the way out |
| Waiting | Is it working? | the action in progress + how much is left, when known |
| Empty list | Is this right, and what now? | what will show here, or the first action |
| Confirmation | What exactly will I lose? | the action and the object + the consequence + the same verb on the button |
| Success | Did it work? | what was done, and "Undo" when it can be undone |

Examples of each type in pt-BR and English, with what to avoid: `references/patterns.md`. Read it when writing more than one type or reviewing a whole screen.

## Rules for every text

1. **One name per concept, in the whole product.** Group, row, button, notice, message and every surface use the same word. A synonym reads as a second thing.
2. **The state in the name.** A title that fits both what runs and what waits tells nothing. "Running now" and "Waiting in line" need no help; "Jobs" and "Tests" do.
3. **Only the exception gets text.** "Connected" on every row informs nothing. Write "Disconnected. Connect" on the one that failed.
4. **The person's word, not the system's.** No internal name, code, status number or explanation of how it works inside.
5. **The verb on the screen.** If the button says "Choose", the message says "choose" and the result says "chosen".
6. **No blame and no noise.** No "invalid", "incorrect", "error", "please", "Required field:", "Are you sure?". In pt-BR, no "inválido", "incorreto", "erro", "por favor", "Tem certeza?". Address the person directly ("você" / "you").
7. **The important word first,** because narrow panels cut the end. In a 280 px column, count on about 30 characters per line.
8. **If a label needs help text, change the label.**

## When something is missing

Name **what** is missing with the **verb of the control** the person will press. pt-BR opens with "Falta"; English opens with the verb, GOV.UK style.

| Situation | pt-BR | English |
|---|---|---|
| Something to fill in | Falta escrever o título | Write the title |
| Something to connect | Falta conectar a conta | Connect the account |
| A choice among options to compare | Falta escolher o voo de ida que melhor atende você | Choose the outbound flight that suits you best |

The person's criterion at the end ("que melhor atende você") is **only for a choice among options they should compare**. In a text field it is filler.

- **Name the exact field or part:** "the return flight", never "required field".
- **One message per state.** Blank and "picked Other without writing anything" need different texts.
- **Give the way out** when the person may want none of the options: "If none suits you, pick the last option in the list."
- **Plural joins, it does not stack:** two missing, one sentence ("Falta escolher os voos de ida e de volta que melhor atendem você" / "Choose the outbound and return flights that suit you best"; footer "Faltam os voos de ida e de volta" / "Outbound and return flights missing").
- **Each place has its size.** The footer is a summary and does not follow the opening of the pattern:

  | Place | Form | Example (pt-BR / English) |
  |---|---|---|
  | Top notice (toast) | full sentence, no final period | Falta escolher o voo de volta que melhor atende você / Choose the return flight that suits you best |
  | Narrow panel without toast | one line with the action | Falta escolher o voo de volta. Escolher / Return flight missing. Choose |
  | Next to the field | **bold title.** detail with the way out | **Falta escolher o voo de volta que melhor atende você.** Se nenhum servir ou se não precisar dele, marque uma opção no fim da lista. / **Choose the return flight that suits you best.** If none suits you, pick the last option in the list. |
  | Footer, above the button | short summary, without repeating the top | Falta o voo de volta / Return flight missing |

- Take the person to where it is fixed, in screen order, without hiding the question under a fixed header; when what is missing is text, put the cursor in the field. Mark it with text too ("Needs an answer"), never with color alone. The message disappears as soon as they answer.

## The glance test

Show one group title and one row to someone who never saw the screen (or to an agent that receives only those lines, without the code or the plan). They must answer, without guessing:

1. What is this?
2. Is it happening now, waiting, or finished?
3. Is there anything for me to do?

A wrong answer or an "it depends" means the name is wrong. Change the name, do not add an explanation.

## Reviewing a screen

Deliver one table: where, current text, problem, new text, and the type. Order by damage: first what makes the person act wrong, then what makes them stop, then two names for one thing, then what can be deleted. Say how many texts left the screen.

Ask the owner only about a **name that appears on many screens** or a **new pattern**: two or three options, how each one reads, and your recommendation. Everything else, apply and report. Asking state by state costs more rounds than it saves.

## Where it lives and how to test it

- The text of each state comes from one place in the domain of the feature (for example `noticeForLeg`, `summaryForLeg`), never loose in three components.
- Tests assert the exact text of each state and place. One test per product checks the banned words of rule 6 and the names of rule 1 over all the texts.
- The rule of what is required stays in the backend. The message only explains it.
- Take a screenshot of each state at the widest and the narrowest size and check that the message shows without scrolling.

## Sources

The pattern for what is missing was approved by the owner in a project skill and generalized here. The rest comes from reviewing real screens and from the guides listed in `references/patterns.md`.

