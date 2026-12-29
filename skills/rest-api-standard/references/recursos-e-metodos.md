# Recursos e metodos

Como nomear o recurso, escolher o metodo e responder o status (R-05, R-12, R-16, R-25). O corpo de erro fica em [erros-e-idioma.md](erros-e-idioma.md); repeticao e edicao simultanea, em [escrita-segura.md](escrita-segura.md).

## URL e JSON

- Recurso em plural e `kebab-case` na URL: `/v1/purchase-orders`, nunca `/getOrder` nem `/PurchaseOrder`.
- Campo de JSON em `camelCase`: `createdAt`, `supplierId`.
- A versao maior vai no caminho: `/v1`. Mudanca que quebra vira `/v2` (ver [evolucao.md](evolucao.md)).
- Ate 2 niveis de recurso: `/v1/orders/{orderId}/items` e o limite. Mais fundo, o item vira recurso de topo com filtro: `/v1/shipments?orderId=ord_01`.
- O contrato usa os termos do negocio (`orders`, `suppliers`) e nao copia o nome de tabela nem de coluna.
- Acao de negocio e recurso proprio, em substantivo: `POST /v1/orders/{orderId}/cancellations`, nunca um `PATCH` livre com `{ "status": "cancelled" }`. CRUD puro so em cadastro simples, sem etapas.
- Dinheiro em texto (`"129.90"`) ou na menor unidade (`12990`), sempre com `currency`; nunca ponto flutuante.
- Instante em ISO 8601 UTC, com sufixo `At` no nome: `createdAt`, `shippedAt`.

```json
{
  "id": "ord_01",
  "supplierId": "8fb50ef2",
  "status": "open",
  "total": { "amount": "129.90", "currency": "USD" },
  "createdAt": "2027-01-01T10:00:00Z",
  "note": null
}
```

## Metodos

| Metodo | Uso | Seguro | Idempotente |
|---|---|---|---|
| `GET` | ler um recurso ou uma lista | sim | sim |
| `POST` | criar, ou executar uma acao | nao | nao |
| `PUT` | substituir o recurso inteiro | nao | sim |
| `PATCH` | alterar parte do recurso | nao | nao |
| `DELETE` | remover | nao | sim |

Seguro e idempotente seguem a RFC 9110: repetir `PUT` ou `DELETE` termina no mesmo estado, repetir `POST` ou `PATCH` pode repetir o efeito. Escrita que nao pode repetir pede `Idempotency-Key`.

## Status

| Status | Quando | Cabecalho ou corpo |
|---|---|---|
| `200` | leitura ou alteracao com corpo; lista vazia tambem | o recurso ou a lista |
| `201` | recurso criado | `Location` com o endereco do novo recurso |
| `202` | aceito, o trabalho termina depois | `Location` do recurso de acompanhamento |
| `204` | sucesso sem corpo, como `DELETE` | sem corpo |
| `207` | lote com resultado item a item | `results[]` com o status de cada item |
| `400` | pedido malformado: JSON invalido, parametro de consulta invalido | erro |
| `401` | credencial ausente, invalida ou vencida | `WWW-Authenticate` |
| `403` | credencial valida, sem permissao para a acao | erro |
| `404` | recurso nao existe ou nao e visivel ao ator | erro |
| `405` | o metodo nao existe nesta rota | `Allow` com os metodos aceitos |
| `409` | conflito com o estado atual: duplicado, transicao invalida, versao no corpo desatualizada | erro |
| `412` | condicao falsa de `If-Match` (versao antiga) | erro |
| `415` | `Content-Type` que a rota nao aceita | erro |
| `422` | corpo bem formado que viola schema ou regra | `errors[]` com `pointer` |
| `428` | a rota exige `If-Match` e ele nao veio | erro |
| `429` | consumo acima do limite | `Retry-After` |
| `500` | falha nao prevista | erro generico, sem detalhe interno |
| `503` | indisponivel por manutencao ou dependencia | `Retry-After` quando houver previsao |

- `400` e sintaxe (o servidor nao conseguiu ler o pedido); `422` e regra (leu, entendeu e recusou).
- Nunca `200` com erro dentro: o status e o corpo dizem a mesma coisa.
- Lista vazia e `200` com `data: []`; `404` e para recurso que nao existe.
- Campo ausente e igual a nulo, na entrada e na saida. So no `PATCH` eles diferem: ausente nao muda o campo e `null` o limpa.

## Exemplos

Criar devolve `201` e o endereco do recurso novo:

```http
POST /v1/orders HTTP/1.1
Host: api.example.com
Content-Type: application/json

{"supplierId": "8fb50ef2", "items": [{"sku": "A-100", "quantity": 2}]}
```

```http
HTTP/1.1 201 Created
Content-Type: application/json
Location: https://api.example.com/v1/orders/ord_01

{"id": "ord_01", "supplierId": "8fb50ef2", "createdAt": "2027-01-01T10:00:00Z"}
```

`{ "note": null }` limpa a observacao; `{}` nao muda nada:

```http
PATCH /v1/orders/ord_01 HTTP/1.1
Host: api.example.com
Content-Type: application/json
If-Match: "v3"

{"note": null}
```

Metodo que a rota nao tem responde `405` com `Allow`; o status ja diz tudo, entao o `type` e `about:blank`:

```http
DELETE /v1/orders HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 405 Method Not Allowed
Content-Type: application/problem+json
Allow: GET, POST

{"type": "about:blank", "title": "Method Not Allowed", "status": 405, "requestId": "req_02"}
```

Lista vazia:

```http
GET /v1/orders?status=archived HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{"data": [], "nextCursor": null}
```
