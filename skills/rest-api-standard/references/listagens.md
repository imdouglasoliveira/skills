# Listagens

Paginacao, filtro e ordenacao (R-07, R-08). O erro segue [erros-e-idioma.md](erros-e-idioma.md); o status, [recursos-e-metodos.md](recursos-e-metodos.md).

## Paginacao por cursor

- Toda lista e paginada desde a primeira versao: lista sem pagina trava quando a tabela cresce, e acrescentar pagina depois muda o contrato.
- O `cursor` e opaco: texto que o cliente devolve sem ler nem montar. Por baixo e a posicao do ultimo item, codificada e assinada; a forma pode mudar sem quebrar o contrato.
- O `limit` aceita de 1 a 100: padrao 25, maximo 100. Declare o `maximum` no parametro do contrato.
- Acima do maximo e erro: `limit=500` responde `400`. Cortar em silencio faz o cliente crer que recebeu tudo.
- Ordem estavel: ordene por um campo e feche com desempate por ID, senao item repete ou some entre uma pagina e outra.
- No fim da lista, `nextCursor: null`. O campo sempre existe; pagina cheia nao quer dizer que ha mais.
- O total custa uma contagem por pagina: so devolva quando a tela precisa, e a pedido (`?include=total`).

```json
{
  "name": "limit",
  "in": "query",
  "description": "Page size.",
  "schema": { "type": "integer", "minimum": 1, "maximum": 100, "default": 25 }
}
```

```http
GET /v1/orders?status=open&limit=25 HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "data": [
    { "id": "ord_01", "status": "open", "createdAt": "2027-01-01T10:00:00Z" },
    { "id": "ord_02", "status": "open", "createdAt": "2027-01-01T09:30:00Z" }
  ],
  "nextCursor": "eyJpZCI6Im9yZF8wMiJ9"
}
```

O cliente devolve o `nextCursor` no pedido seguinte, com os mesmos filtros. Na ultima pagina o campo vem nulo:

```http
GET /v1/orders?status=open&limit=25&cursor=eyJpZCI6Im9yZF8wMiJ9 HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "data": [{ "id": "ord_03", "status": "open", "createdAt": "2027-01-01T08:00:00Z" }],
  "nextCursor": null
}
```

Pedido acima do maximo:

```http
GET /v1/orders?limit=500 HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 400 Bad Request
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/limit-above-maximum",
  "title": "Limit above maximum",
  "status": 400,
  "code": "LIMIT_ABOVE_MAXIMUM",
  "detail": "The limit parameter accepts at most 100 items per page. Send a smaller limit and use nextCursor to read the rest.",
  "params": { "parameter": "limit", "maximum": 100, "received": 500 },
  "requestId": "req_10"
}
```

## Filtro e ordenacao

- Filtro e ordenacao so por lista permitida de campos, declarada no contrato. Campo fora dela e `400` que diz quais sao aceitos, em `params.allowed`.
- Filtro simples e `campo=valor` (`status=open`); ordenacao e `sort=campo`, com `-` na frente para decrescente (`sort=-createdAt`).
- O filtro entra como parametro da consulta, nunca como trecho de SQL: o nome do campo e conferido na lista antes de virar coluna.
- Se a lista ja vem filtrada pelo ator (so os pedidos do tenant dele), diga isso na `description` da rota.

```http
GET /v1/orders?sort=color HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 400 Bad Request
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/sort-field-not-allowed",
  "title": "Sort field not allowed",
  "status": 400,
  "code": "SORT_FIELD_NOT_ALLOWED",
  "detail": "Orders cannot be sorted by color. Use one of the allowed fields.",
  "params": { "field": "color", "allowed": ["createdAt", "total"] },
  "requestId": "req_11"
}
```

## Acesso a cada pagina

Revalide o acesso a cada pagina: o cursor nao e permissao. Quem perdeu o acesso entre duas paginas recebe `403` (ou `404`, quando o recurso deixou de ser visivel) no pedido seguinte, e o cursor de um ator nao vale para outro.
