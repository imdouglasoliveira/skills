# Patterns by type of text

Each row shows what to avoid and what to write, in pt-BR and English. The examples come from real reviews, with fictitious names.

## Names

| Type | Avoid | pt-BR | English | Why |
|---|---|---|---|---|
| Field label | Valor, Entrada / Value, Input | O que fazer | What to do | says what goes in the field |
| Group title | Trabalhos / Jobs | Rodando agora; Na fila | Running now; Waiting in line | "Jobs" mixes what runs with what waits |
| Group that depends on the person | Pendências / Pending | Falta sua decisão | Your decision needed | says whose turn it is |
| Tab | Fila (with running items inside) / Queue | Em andamento | In progress | the name fits everything inside it |
| Counter | 4 de 4 vagas em uso / 4 of 4 slots in use | Falta sua decisão 3 | Your decision needed 3 | the first one does not change what the person does |
| Object | trabalho, job, demanda for the same thing | tarefa, in everything | task, in everything | three names read as three things |

## States

| Situation | Avoid | pt-BR | English |
|---|---|---|---|
| Running | Ativo / Active | Testando há 3 min | Testing for 3 min |
| Waiting for a turn | Pendente / Pending | Esperando a vez de testar, 1ª da fila | Waiting its turn to test, 1st in line |
| Waiting for something else | Bloqueado / Blocked | Depois de "Busca no catálogo" | After "Catalog search" |
| Stopping | Parando / Stopping | Pausando, faltam 2 min | Pausing, 2 min left |
| No sign of life | Processo travado / Worker stalled | Sem resposta há 21 min | No answer for 21 min |
| Normal | Conectado, on every row / Connected | no text | no text |

## When it did not work

Say what did not happen and the way out. No code, no internal name, no apology.

| Situation | Avoid | pt-BR | English |
|---|---|---|---|
| Could not load | Erro 502 / Error 502 | Não foi possível carregar as tarefas. Tentar de novo | Could not load the tasks. Try again |
| Server silent | Timeout | O servidor não respondeu. Tentar de novo | The server did not answer. Try again |
| Old data on screen | Offline | Última leitura às 14:52 | Last read at 2:52 PM |
| Rejected value | Token inválido / Invalid token | Esse código não serviu. Copie de novo na página | That code did not work. Copy it again from the page |
| No permission | Acesso negado / Access denied | Só a equipe do evento pode editar. Pedir acesso | Only the event team can edit. Ask for access |
| The action arrived late | Conflito / Conflict | Esta tarefa já saiu da fila | This task already left the line |

## Empty, loading and done

| Situation | Avoid | pt-BR | English |
|---|---|---|---|
| Empty, first use | Nenhum registro encontrado / No records found | Nenhuma tarefa ainda. Criar tarefa | No tasks yet. Create task |
| Empty, all done | Lista vazia / Empty list | Nada na fila | Nothing in line |
| Empty search | Sem resultados / No results | Nada com "cupom". Limpar a busca | Nothing with "coupon". Clear the search |
| Short wait | Carregando... on everything / Loading... | no text, keep the place of the content | no text, keep the place of the content |
| Long wait | Processando / Processing | Salvando o que foi feito, até 5 min | Saving the work, up to 5 min |
| Done | Operação realizada com sucesso / Operation successful | Tarefa criada | Task created |
| Done and reversible | the same | Tarefa cancelada. Desfazer | Task canceled. Undo |

## Confirmation

Reversible action: do it and offer "Undo". Confirm only what cannot be undone or reaches more than one item.

| Part | Avoid | pt-BR | English |
|---|---|---|---|
| Title | Tem certeza? / Are you sure? | Cancelar 4 tarefas de loja-web? | Cancel 4 tasks of loja-web? |
| Body | Esta ação é irreversível / This action is irreversible | O que ainda não foi enviado se perde. | What was not sent yet is lost. |
| Button that does it | Sim, OK / Yes, OK | Cancelar 4 tarefas | Cancel 4 tasks |
| Way out | Não / No | Voltar | Back |

When the action itself is "cancel", the way out is "Back" ("Voltar"), so the two buttons are not read as the same thing. In other cases it is "Cancel".

## Placeholder

It disappears when the person types, has low contrast and can pass for a filled field. Use it only for an example, and leave the field empty when the label is enough. Format rules and limits stay visible, outside the field.

| Avoid | pt-BR | English |
|---|---|---|
| Digite aqui / Type here | Ex.: corrigir o cupom que não aplica | E.g. fix the coupon that is not applied |
| Campo obrigatório / Required | no placeholder; the label says it | no placeholder; the label says it |

## Sources

- Nielsen Norman Group: [Placeholders in Form Fields Are Harmful](https://www.nngroup.com/articles/form-design-placeholders/), [Avoiding Confusing Category Names](https://www.nngroup.com/articles/category-names-suck/), [Visibility of System Status](https://www.nngroup.com/articles/visibility-system-status/) and Error-Message Guidelines.
- GOV.UK Design System, Radios: a specific message per state.
- Apple, [Writing](https://developer.apple.com/design/human-interface-guidelines/writing) and [Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts): no alert for a common action that can be undone.
- IBM Carbon, [Empty states](https://v10.carbondesignsystem.com/patterns/empty-states-pattern/) and [Form](https://www.carbondesignsystem.com/building-blocks/core/components/form/guidelines).
- GitHub Primer, [Confirmation dialog](https://primer.style/product/components/confirmation-dialog/guidelines/).
- Public skills read on 2026-12-31, method rewritten, no file copied: [better-writing](https://www.skills.sh/jakubkrehel/skills/better-writing) (list the existing strings first) and [supabase, copywriting](https://github.com/supabase/supabase/tree/master/.agents/skills/copywriting) (omit what the screen already says).
