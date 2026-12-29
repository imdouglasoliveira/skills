# Escrita segura

Repeticao, edicao simultanea, lote, operacao longa e acao de alto impacto (R-10, R-11, R-13, R-20, R-27). Status em [recursos-e-metodos.md](recursos-e-metodos.md); corpo de erro em [erros-e-idioma.md](erros-e-idioma.md).

## Repeticao segura: Idempotency-Key

- `Idempotency-Key` e rascunho do IETF (`draft-ietf-httpapi-idempotency-key-header`), ainda sem RFC: o cabecalho e a pratica se repetem em muitas APIs, mas o texto pode mudar. Registre no contrato do projeto o que foi adotado.
- Use em escrita que nao pode repetir efeito (pagamento, pedido, envio). O cliente gera uma chave por tentativa de negocio e reenvia a mesma no retry.
- Escopo da chave: ator, tenant e operacao (`POST /v1/orders`). A mesma chave em outra operacao, ou em outro tenant, e outra chave.
- Reserva atomica: grave a chave com restricao de unicidade no banco antes de executar. Quem perde a corrida le a reserva e nao executa.
- Corpo diferente com a mesma chave e `409` (`IDEMPOTENCY_KEY_REUSED`): guarde um hash do corpo junto da chave e compare. O rascunho do IETF sugere `422` para este caso; esta skill adota `409` para manter um status so nos conflitos de repeticao. Registre a escolha no contrato do projeto.
- Repeticao simultanea, com a primeira ainda em curso, tambem e `409` (`IDEMPOTENCY_REQUEST_IN_PROGRESS`), com `Retry-After`; o cliente espera e repete.
- Repeticao depois do sucesso devolve o mesmo status e o mesmo corpo da primeira, sem executar de novo.
- Resultado desconhecido: se o processo caiu depois da reserva, nao assuma sucesso nem falha. Confira o efeito no banco antes de liberar a chave e, ate la, responda `409` com `Retry-After`.
- Prazo: guarde a chave e a resposta por pelo menos 24 horas e documente o prazo; depois dele a chave pode ser reusada.
- A repeticao tambem passa por autorizacao: o resultado guardado so volta para o mesmo ator e tenant que o criou, e permissao revogada entre as tentativas nega.

```http
POST /v1/orders HTTP/1.1
Host: api.example.com
Content-Type: application/json
Idempotency-Key: "50b14a73-0ea0-45bd-86b5-9439f96ca901"

{"supplierId": "8fb50ef2", "items": [{"sku": "A-100", "quantity": 2}]}
```

Mesma chave com outro corpo:

```http
HTTP/1.1 409 Conflict
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/idempotency-key-reused",
  "title": "Idempotency key reused",
  "status": 409,
  "code": "IDEMPOTENCY_KEY_REUSED",
  "detail": "This key was already used with a different request body. Use a new key for a new request.",
  "requestId": "req_20"
}
```

## Edicao simultanea: ETag e If-Match

- Todo recurso que se edita devolve um `ETag` forte (sem `W/`); o cliente o devolve em `If-Match` no `PATCH` ou `PUT`.
- `If-Match` com versao antiga da `412` (`SUPPLIER_VERSION_CONFLICT`): o cliente le de novo e repete.
- `If-Match` ausente em rota que o exige da `428` (`PRECONDITION_REQUIRED`).
- Quando a versao vem no corpo (`"version": 7`) e nao em cabecalho, o conflito e `409`, nao `412`.

```http
HTTP/1.1 200 OK
Content-Type: application/json
ETag: "v3"

{"id": "8fb50ef2", "name": "North Parts", "version": 3}
```

```http
PATCH /v1/suppliers/8fb50ef2 HTTP/1.1
Host: api.example.com
Content-Type: application/json
If-Match: "v2"

{"name": "North Parts Ltd"}
```

```http
HTTP/1.1 412 Precondition Failed
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/supplier-version-conflict",
  "title": "Supplier version conflict",
  "status": 412,
  "code": "SUPPLIER_VERSION_CONFLICT",
  "detail": "The supplier was changed after you read it. Read it again and retry with the new version.",
  "params": { "supplierId": "8fb50ef2" },
  "requestId": "req_21"
}
```

```http
HTTP/1.1 428 Precondition Required
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/precondition-required",
  "title": "Precondition required",
  "status": 428,
  "code": "PRECONDITION_REQUIRED",
  "detail": "Send the current version of the supplier in the If-Match header.",
  "requestId": "req_22"
}
```

## Lote

Lote declara se e tudo ou nada: tudo ou nada responde um status so, e nada e gravado se um item falha. Item a item responde `207` com o resultado e o erro de cada um:

```http
HTTP/1.1 207 Multi-Status
Content-Type: application/json

{
  "results": [
    { "index": 0, "status": 201, "id": "ord_10" },
    {
      "index": 1,
      "status": 422,
      "error": {
        "type": "https://api.example.com/problems/validation-failed",
        "title": "Validation failed",
        "status": 422,
        "code": "VALIDATION_FAILED",
        "detail": "The item has 1 invalid field. Fix it and send only this item again."
      }
    }
  ],
  "requestId": "req_23"
}
```

## Operacao longa

Operacao longa responde `202` com `Location` de um recurso de acompanhamento. O cliente consulta esse recurso ate o campo de situacao dele ser `succeeded` ou `failed`:

```http
HTTP/1.1 202 Accepted
Content-Type: application/json
Location: https://api.example.com/v1/exports/exp_01

{"id": "exp_01", "status": "running"}
```

## Previa e confirmacao

Acao de alto impacto tem previa sem efeito e confirmacao presa a ela: a previa devolve o que mudaria e um `confirmationToken` valido so para aquela acao, aquele ator e aqueles parametros. Somente a confirmacao com o token executa:

```json
{
  "orderId": "ord_01",
  "effects": ["Refund 129.90 USD", "Notify the supplier"],
  "confirmationToken": "ct_9f1c",
  "expiresAt": "2027-01-01T10:05:00Z"
}
```

```http
POST /v1/orders/ord_01/cancellations HTTP/1.1
Host: api.example.com
Content-Type: application/json

{"reason": "supplier-delay", "confirmationToken": "ct_9f1c"}
```
