---
name: guidance-messages
description: >
  Writes and reviews guidance messages (mensagens de orientação): the text that
  helps someone who is stuck on a screen because something is missing or the action
  cannot go on. Covers required field, error message, validation, toast, inline
  notice, footer hint, one-line banner in a sidebar and help text. Pattern: name
  what is missing with the control's own verb and end on the person's criterion
  (pt-BR opens with "Falta", English opens with the verb).
use-when:
  - writing or reviewing a required-field, error or validation message in an interface
  - a screen blocks or refuses to continue without saying what is missing
  - defining a toast, an inline notice, a footer hint or a banner for a narrow panel
  - reviewing state and action text in a web app, editor extension, mobile app or CLI form
  - escrever ou revisar mensagens de orientação, campo obrigatório e texto de validação
do-not-use-for:
  - marketing copy or long-form text
  - visual and UX review of a whole screen
  - error handling in code, such as exceptions and logs
  - the business rule of what is required (it lives in the backend, this skill only explains it)
metadata:
  version: "1.0.0"
  license: MIT
---

# Guidance messages

The reader is in the middle of a task and got stuck. In one read they need to know what is missing and how to fix it, without feeling they did something wrong. This applies to any project and any interface: web app, VS Code extension, mobile app, CLI form.

## The pattern

Name **what** is missing, with the **verb of the control** the person will press, and end on **their criterion**. Each language has its own opening:

| Language | Form | Example |
|---|---|---|
| pt-BR | **Falta** + control verb + what + criterion | Falta escolher o voo de ida que melhor atende você |
| English (GOV.UK style) | control verb + what + criterion | Choose the outbound flight that suits you best |

The rules below say how to apply the pattern in the language of the interface. Both forms are the same message: the control verb, the exact thing, the person's criterion.

Alternatives that lost, and why:

- "Falta selecionar a opção de voo de ida mais adequada": the verb "selecionar" is not on the screen, "opção de voo" repeats the idea and "adequada" sounds like a bank form. English equivalent: "Select the most appropriate outbound flight option".
- "Falta escolher seu voo de ida" / "Choose your outbound flight": short, but it does not say the person should compare the options.

## State and action

Premise for any interface text: say the state and the action, short, without explaining how it works inside. Do not repeat the normal state on every line: "connected" on every row informs nothing. Only the exception gets text ("Disconnected. Connect").

## Rules

1. **The verb is the one on the screen.** If the button says "Choose", the message says "choose". If the way out is called "None of these suit me", the message repeats "suit". Never a synonym the person cannot find on the screen.
2. **Name the exact field or part.** "the return flight", never "required field" nor a technical label.
3. **One message per state.** Blank and "picked Other without writing anything" are different states and need different texts ("Falta escolher..." / "Choose..." versus "Falta contar qual voo de volta atende você" / "Tell us which return flight suits you").
4. **Give the way out** when the person may want none of the options: "Se nenhum servir ou se não precisar dele, marque uma opção no fim da lista." / "If none suits you or you do not need one, pick the last option in the list."
5. **No blame and no noise:** no "invalid", "incorrect", "error", "please", "Required field:" as an opening, no codes. In pt-BR, no "inválido", "incorreto", "erro", "por favor". Address the person directly ("você" / "you"), like the rest of the product.
6. **Each place has its size.** The footer is a summary and does not follow the opening of the pattern:

   | Place | Form | Example (pt-BR / English) |
   |---|---|---|
   | Top notice (toast) | full sentence, no final period | Falta escolher o voo de volta que melhor atende você / Choose the return flight that suits you best |
   | Top notice in an interface without toast (sidebar, narrow panel) | one-line banner with the action | Falta escolher o voo de volta. Escolher / Choose the return flight. Choose |
   | Next to the field | **bold title.** detail with the way out | **Falta escolher o voo de volta que melhor atende você.** Se nenhum servir ou se não precisar dele, marque uma opção no fim da lista. / **Choose the return flight that suits you best.** If none suits you or you do not need one, pick the last option in the list. |
   | Footer, above the button | short summary, without repeating the top | Falta o voo de volta / Return flight missing |

7. **Plural joins, it does not stack:** with two missing, one sentence ("Falta escolher os voos de ida e de volta que melhor atendem você" / "Choose the outbound and return flights that suit you best"; footer "Faltam os voos de ida e de volta" / "Outbound and return flights missing").

## Behavior that goes with the message

- Take the person to where it is fixed: the page, tab or part that is missing, in screen order (outbound before return).
- Scroll to the question title without leaving it under a fixed header; when what is missing is text, put the cursor in the field.
- Mark what is missing with text too ("Falta responder" / "Needs an answer" on the tab), never with color alone.
- The message disappears as soon as the person answers.

## Where it lives and how to test it

- The text of each state comes from one function in the domain of the feature (for example `noticeForLeg`, `summaryForLeg`, `guidanceForLeg`), never written loose in three components.
- The test asserts the exact text of each state and of each place (top, next to the field, footer).
- The rule of what is required stays in the backend (database, RPC, API). The message only explains it.

## Review before delivering

- Show the owner 2 to 4 options per state, with the reading of each, before applying.
- Take a screenshot of each state on desktop and on mobile (390 px) and check that the message shows without scrolling.

## Sources

Origin: a pattern approved by the owner in a project skill, generalized here.

- GOV.UK Design System, Radios: a specific message per state; "Select [what it is]" for a choice among several options.
- Nielsen Norman Group, Error-Message Guidelines: close to the source, the person's language, problem and solution, no-blame tone, never color alone.

