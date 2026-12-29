# API usada por agente ou MCP

Uma API que um agente chama, direto ou por ferramentas de um servidor MCP, tem as mesmas regras de uma API para tela (R-18): a diferenca e que o agente decide sozinho, so com o que o contrato diz. Sete cuidados.

## A description escolhe a rota

A `description` e o criterio de escolha: o agente le ela, e pouco mais, para decidir se chama a rota. Diga quando usar, quando nao usar, o efeito, a permissao e o filtro implicito (R-03). `summary` repetido na `description` nao ajuda.

```json
{
  "operationId": "listSuppliers",
  "summary": "List suppliers",
  "description": "Use to find suppliers by name or city. Does not create or change anything. Requires the suppliers:read permission and only returns suppliers of your tenant. Do not use to read one supplier by id: call getSupplier."
}
```

## Resposta enxuta e busca por nome

Resposta enxuta: devolva so os campos que a decisao seguinte usa. O resto fica atras de um `GET` por id (ou de selecao de campos, nas recomendadas). Resposta grande gasta o contexto do agente e esconde o campo que importa.

Busca por nome devolve candidatos: uma lista curta, nunca um resultado escolhido pela API. Cada candidato traz `id`, o nome e um campo que ajuda a distinguir (cidade, codigo). Sem candidato, a resposta e `200` com a lista vazia, e o agente decide se pergunta ou desiste.

```http
GET /v1/suppliers?name=north&limit=5 HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "data": [
    { "id": "sup_01", "name": "Northwind Parts", "city": "Austin" },
    { "id": "sup_02", "name": "North Coast Supply", "city": "Boston" }
  ],
  "nextCursor": null
}
```

## Nem toda rota vira ferramenta

Nem toda rota vira ferramenta: exponha ao agente so os casos de uso que ele precisa, uma ferramenta para cada um. Sem espelhar o CRUD tabela a tabela, e deixe de fora o que e administrativo ou destrutivo, a nao ser com previa. Menos ferramentas, melhor a escolha: com 40 ferramentas parecidas o agente erra a escolha.

## Previa, registro e erro

- Previa e confirmacao: acao de alto impacto devolve primeiro uma previa sem efeito, com `confirmationToken`; so a confirmacao presa a esse token executa (R-20, formato em [escrita-segura.md](escrita-segura.md)). O agente mostra a previa a uma pessoa antes de confirmar.
- Registro de ator e agente: grave quem pediu (o ator, pessoa ou servico) e por qual agente passou, em campos separados, com o `requestId` e o antes e o depois da mudanca. O agente recebe credencial propria, com escopo menor que o da pessoa.
- Erro com proximo passo: o `detail` diz o que fazer em seguida (ler de novo, corrigir o campo, esperar o `Retry-After`) e `params` traz os valores aceitos, para o agente corrigir sem adivinhar (formato em [erros-e-idioma.md](erros-e-idioma.md)).

```http
HTTP/1.1 409 Conflict
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/order-already-cancelled",
  "title": "Order already cancelled",
  "status": 409,
  "code": "ORDER_ALREADY_CANCELLED",
  "detail": "The order is already cancelled, so nothing was changed. Read it with GET /v1/orders/ord_01 to confirm its status; do not retry.",
  "params": { "orderId": "ord_01" },
  "requestId": "req_40"
}
```
