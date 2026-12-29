# Auditoria

Modo auditar: confere todas as rotas de uma API contra as regras R-01 a R-29 e entrega um relatorio por rota. E so leitura. O auditor automatico ([auditar-openapi.mjs](../templates/auditar-openapi.mjs)) cobre o que se confere no contrato; o resto vem da leitura do codigo e dos testes.

## Roteiro

1. Gerar o OpenAPI e listar as rotas. Gere o contrato a partir do codigo, para uma pasta temporaria (nunca para dentro do projeto auditado), e liste `METODO caminho`. O total tem de bater com as rotas registradas no codigo; contrato com rota a menos nao vale como auditoria.
2. Rodar o auditor. Comando e saida na secao "Auditor automatico", abaixo.
3. Ler o codigo para as regras de revisao e procurar o teste das regras de teste. A coluna Conferencia do `SKILL.md` diz o que cada regra pede.
4. Escrever o relatorio por rota: regra, prova, gravidade, correcao. Uma linha por achado, na tabela da secao "Relatorio".
5. Agrupar por causa: uma mudanca que resolve varios achados e uma linha so. Agrupe as correcoes por causa, nao por rota.

Nenhum arquivo do projeto auditado muda. O relatorio vai na resposta ou em arquivo fora do projeto, e a correcao fica para o time do projeto, em outra tarefa.

## Gravidade

| Gravidade | Quando |
|---|---|
| `bloqueia` | fere uma regra numerada e o achado tem prova; nao deve seguir para producao |
| `corrigir` | fere uma regra numerada com efeito menor; entra na proxima entrega |
| `sugestao` | melhoria fora da numeracao (as recomendadas do `SKILL.md`) ou de estilo; nunca bloqueia |

So bloqueia o que fere regra numerada. Opiniao, gosto e "eu faria diferente" sao `sugestao`, e sem regra o achado nao tem como bloquear.

Achado sem prova (arquivo e linha, ou rota) nao entra no relatorio. Palpite, lembranca e "deve haver" ficam de fora.

- Regra de teste ou de revisao: `bloqueia` quando o codigo mostra a violacao (arquivo e linha); `corrigir` quando so falta o teste.
- Prova de ausencia: escreva a busca feita (por exemplo `grep -rn "confirmationToken" tests/`) e que ela voltou sem resultado. Dizer "nao achei" sem a busca nao e prova.

| Conferencia | Prova |
|---|---|
| `automatica` | a linha do auditor ou do lint: regra, metodo e rota |
| `teste` | arquivo e nome do caso do teste, ou a prova de ausencia |
| `revisao` | arquivo e linha do codigo lido |

## Relatorio

| Rota | Regra | Prova | Gravidade | Correcao |
|---|---|---|---|---|
| `GET /v1/orders` | `R-07` | auditor: parametro `limit` sem `maximum` | `bloqueia` | declarar `maximum: 100` e recusar acima dele com `400` |
| `POST /v1/orders` | `R-05` | auditor: `201` sem o cabecalho `Location` | `corrigir` | declarar e enviar `Location` com a URL do pedido |
| `PATCH /v1/orders/{orderId}` | `R-11` | `src/orders/routes.ts:88`, sem leitura de `If-Match` | `bloqueia` | exigir `If-Match` e responder `412` e `428` |
| `POST /v1/orders/{orderId}/cancellations` | `R-20` | `grep -rn "confirmationToken" tests/` sem resultado | `corrigir` | escrever o teste da previa e da confirmacao |
| `GET /v1/suppliers` | recomendada | resposta de 40 campos por item, sem selecao de campos | `sugestao` | aceitar `fields` e devolver o essencial por padrao |

Depois, a mesma lista por causa. Cada causa leva a regra e a correcao unica:

| Causa | Regra | Rotas | Correcao |
|---|---|---|---|
| lista sem `limit` com `maximum` | `R-07` | `GET /v1/orders`, `GET /v1/suppliers`, `GET /v1/items` | usar o helper de paginacao compartilhado nas tres |
| rota sem `security` declarado | `R-21` | `GET /v1/items`, `GET /v1/reports` | declarar `security` em cada rota, `security: []` so em `GET /health` e nenhum `security` global; conferir no codigo que a autenticacao roda em cada uma |

## Auditor automatico

```bash
node auditar-openapi.mjs <openapi.json> [--config <arquivo.json>] [--json]
```

- Usa so modulos nativos do Node, le JSON e resolve `$ref` local (`#/components/...`), com protecao contra ciclo.
- Nao acessa a rede e nao escreve arquivo.
- Texto: uma linha por achado, `<gravidade> <regra> <METODO> <rota>: <mensagem>`, e a ultima linha resume. `--json` imprime `{ rotas, achados: [{ regra, gravidade, metodo, rota, mensagem }], excecoes }` no lugar do texto.
- Exit `0` sem `bloqueia`; `1` com `bloqueia`; `2` para uso errado, JSON ilegivel, configuracao invalida, `$ref` que nao resolve ou contrato com zero rotas.

```text
bloqueia R-07 GET /v1/orders: lista sem parametro `limit` com `maximum`
corrigir R-05 POST /v1/orders: `201` sem o cabecalho `Location`
auditoria: 12 rotas, 1 bloqueia, 1 corrigir, 0 excecoes
```

O que o auditor confere, e a gravidade de cada achado:

| Regra | Reprova quando | Gravidade |
|---|---|---|
| `R-01` | `openapi` nao comeca com `3.1.` | `corrigir` |
| `R-02` | `operationId` ausente ou repetido | `bloqueia` |
| `R-03` | `description` ausente, vazia ou igual ao `summary` | `corrigir` |
| `R-04` | operacao sem resposta `4xx` ou `default`, erro sem corpo declarado (menos em `HEAD`), sem o media type configurado ou sem os campos exigidos | `bloqueia` |
| `R-05` | `POST` com `201` sem o cabecalho `Location` declarado | `corrigir` |
| `R-07` | `GET` de lista sem `limit` com `maximum`, sem parametro de cursor, ou com array no topo | `bloqueia` |
| `R-21` | operacao sem `security` propria nem global, ou com o requisito vazio `{}`; acesso publico so com `security: []` | `bloqueia` |
| `R-23` | corpo `application/json` de objeto sem `additionalProperties: false` | `corrigir` |

### O que o auditor nao enxerga

Ele le o contrato, nao o codigo. `0 bloqueia` nao prova nenhum destes pontos, que entram pela leitura do codigo:

- Se a autenticacao declarada em `security` roda de fato, e se a rota que existe no codigo esta no contrato (rota oculta ou registrada por fora).
- `security` global: e aceito, e com ele a rota que esqueceu a declaracao passa.
- Lista fora de `lista.dados`: so o aviso de falta de `limit`, sem conferir `maximum` nem cursor. Lista aninhada (`data.orders`), caminho que termina em parametro (`/v1/orders/by-status/{status}`) e busca por `POST` passam calados. O aviso em recurso sem parametro que nao e lista (`/v1/me` com `roles`) pede excecao com motivo.
- Erro que o codigo devolve e o contrato nao declara, e o corpo que sai de fato.
- Objeto aninhado no corpo aberto a campo desconhecido (`R-23` olha o objeto do topo).
- Ao lado de `$ref`, so o `maximum` e o `exclusiveMaximum` sao lidos; outra palavra-chave ali e ignorada.

A `R-07` tem um achado mais leve: `GET` de colecao com array em propriedade fora de `lista.dados` e sem `limit` sai como `corrigir`, porque o nome da propriedade nao prova que e lista.

### Configuracao

O padrao serve a API que segue esta skill. Contrato do projeto com formato de erro proprio e consumidor em producao vence (precedencia do `SKILL.md`): declare o formato em `erro` ou uma excecao com motivo, em `--config`.

```json
{
  "erro": { "mediaType": "application/problem+json", "campos": ["type", "title", "status", "code"] },
  "lista": { "dados": ["data", "items"], "limite": "limit", "cursor": ["cursor", "pageToken"] },
  "excecoes": [{ "regra": "R-07", "rota": "GET /v1/currencies", "motivo": "tabela fixa com 12 itens" }]
}
```

Excecao sem `motivo`, com regra inexistente ou com rota que nao existe no contrato e erro de uso (exit `2`). Excecao usada aparece no relatorio, com o motivo, e nao vira achado. O modelo de registro das excecoes do projeto: [CONTRATO-API.md](../templates/CONTRATO-API.md); a conferencia de lint do mesmo contrato: [redocly.yaml](../templates/redocly.yaml).
