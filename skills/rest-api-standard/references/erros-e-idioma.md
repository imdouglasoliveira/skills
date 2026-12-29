# Erros e idioma

Um formato de erro na API inteira (R-04, R-06, R-15, R-19, R-26), o da RFC 9457. Qual status usar em cada caso: [recursos-e-metodos.md](recursos-e-metodos.md).

## Formato

Toda resposta `4xx` e `5xx` usa `application/problem+json` no `Content-Type` e este corpo:

```json
{
  "type": "https://api.example.com/problems/supplier-version-conflict",
  "title": "Supplier version conflict",
  "status": 412,
  "code": "SUPPLIER_VERSION_CONFLICT",
  "detail": "The supplier was changed after you read it. Read it again and retry with the new version.",
  "params": { "supplierId": "8fb50ef2" },
  "requestId": "req_01"
}
```

- `type`, `title`, o status, `code`, `detail` e `requestId` vem sempre, com duas excecoes: `about:blank` leva so `type`, `title`, o status e `requestId`, sem `code` nem `detail`; o erro de item de lote nao repete o `requestId`, que vem uma vez no corpo do lote. O status no corpo e igual ao da linha de status. `params` leva os valores que a tela usa para montar o texto traduzido.
- `type` e `code` sao um par fixo: o ultimo segmento do `type` e o `code` em minusculas com hifen (`SUPPLIER_VERSION_CONFLICT` vira `supplier-version-conflict`). Um par para cada problema; nunca reuse um `code` para outro problema.
- Use `type` `about:blank` so quando o status ja diz tudo (um `405`, por exemplo); ai o corpo fica sem `code`.
- O `detail` ensina a corrigir e nunca traz mensagem de biblioteca, SQL ou pilha.
- `title` e igual para todo erro do mesmo `type`; o que muda de um pedido para outro vai em `detail` e `params`.

Exemplo de `about:blank`, para um `405`:

```json
{ "type": "about:blank", "title": "Method Not Allowed", "status": 405, "requestId": "req_02" }
```

## Erro de validacao

`errors[]` lista cada campo invalido; `pointer` e um JSON Pointer (RFC 6901) para o campo no corpo:

```http
POST /v1/orders HTTP/1.1
Host: api.example.com
Content-Type: application/json

{"supplierId": "8fb50ef2", "items": [], "color": "red"}
```

```http
HTTP/1.1 422 Unprocessable Content
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/validation-failed",
  "title": "Validation failed",
  "status": 422,
  "code": "VALIDATION_FAILED",
  "detail": "The request body has 2 invalid fields. Fix them and send the request again.",
  "errors": [
    { "pointer": "/items", "detail": "Must have at least 1 item." },
    { "pointer": "/color", "detail": "Unknown field." }
  ],
  "requestId": "req_03"
}
```

## Catalogo de codigos

O catalogo do projeto cresce com um `code` por problema. Estes sao os transversais:

| Code | Status | Quando |
|---|---|---|
| `MALFORMED_JSON` | 400 | o corpo nao e JSON valido |
| `UNAUTHENTICATED` | 401 | credencial ausente, invalida ou vencida |
| `PERMISSION_DENIED` | 403 | credencial valida, sem permissao para a acao |
| `ORDER_NOT_FOUND` | 404 | o recurso nao existe ou nao e visivel ao ator (um `<RECURSO>_NOT_FOUND` por recurso) |
| `ORDER_ALREADY_CANCELLED` | 409 | transicao invalida para o estado atual |
| `SUPPLIER_NAME_TAKEN` | 409 | chave unica violada, traduzida pela regra de negocio |
| `SUPPLIER_VERSION_CONFLICT` | 412 | `If-Match` com versao antiga |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | `Content-Type` que a rota nao aceita |
| `VALIDATION_FAILED` | 422 | o corpo viola schema ou regra |
| `PRECONDITION_REQUIRED` | 428 | `If-Match` ausente onde e exigido |
| `RATE_LIMITED` | 429 | consumo acima do limite |
| `INTERNAL_ERROR` | 500 | falha nao prevista |
| `SERVICE_UNAVAILABLE` | 503 | dependencia fora do ar ou manutencao |

## Detalhe publico: lista permitida

So o que esta na lista permitida vai no `detail` e em `errors[]`:

- o que o cliente fez de errado e como corrigir, em ingles;
- limites e formatos aceitos (`limit` maximo, campos de ordenacao permitidos);
- o identificador publico do recurso envolvido, nunca chave interna do banco;
- o proximo passo: ler de novo, repetir com `If-Match`, esperar o `Retry-After`.

Fora da lista: mensagem de biblioteca, SQL, pilha, caminho de arquivo, nome de tabela, segredo e dado pessoal.

## Erro tratado num lugar so

Trate erro em um lugar so (um `onError` central): falha prevista tem `code` proprio e teste; falha desconhecida vira `500` generico, com o detalhe e o `requestId` gravados no registro e nada interno na resposta:

```http
HTTP/1.1 500 Internal Server Error
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/internal-error",
  "title": "Internal error",
  "status": 500,
  "code": "INTERNAL_ERROR",
  "detail": "Something went wrong on our side. Share the requestId with support.",
  "requestId": "req_04"
}
```

- Unicidade e concorrencia sao do banco: a violacao de chave unica vira erro de negocio (`409`, como `SUPPLIER_NAME_TAKEN`), nunca `500`.
- O `requestId` entra uma vez (na borda, que aceita um `X-Request-Id` valido ou gera um), vai para o log e volta no corpo do erro e no cabecalho `X-Request-Id`.

## Idioma e traducao

- A API e em ingles: rota, campo, enum, `code` e `detail`. O `detail` e para quem desenvolve e nao e mostrado como esta.
- A traducao fica na interface e e feita pelo `code`, com `params` para os valores. A API nao negocia idioma.
- Codigo sem traducao nao quebra a tela: ela mostra o texto geral e o `requestId`, para o suporte achar o registro.
- Teste de cobertura: reprova o build quando algum `code` do catalogo nao tem traducao em cada idioma da interface.

```json
{
  "SUPPLIER_VERSION_CONFLICT": "O fornecedor foi alterado depois que voce o abriu. Abra de novo e repita.",
  "ORDER_NOT_FOUND": "Pedido nao encontrado.",
  "_fallback": "Nao foi possivel concluir. Informe o codigo {requestId} ao suporte."
}
```
