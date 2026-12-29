# Seguranca

Autorizacao, acesso por rota, chave de API, webhook, URL externa, consumo e dado pessoal (R-09, R-17, R-21 a R-24). O corpo de erro esta em [erros-e-idioma.md](erros-e-idioma.md).

## Objeto, campo e tenant

- Autorize em tres niveis, no servidor, a cada pedido: objeto (este recurso e deste ator?), campo (este campo pode ser lido ou escrito por ele?) e tenant (e da mesma organizacao?). Esconder o botao na tela nao conta.
- O tenant sai da credencial (token ou chave), nunca do corpo, da URL ou de cabecalho livre; o filtro de tenant entra em toda consulta.
- Objeto de outro tenant responde `404`, nao `403`: o `403` confirmaria que ele existe. Dentro do mesmo tenant, sem permissao, e `403`.
- Todo recurso com identificador tem teste de negacao: o ator A pede o objeto do ator B e recebe `404`.

```http
GET /v1/orders/ord_99 HTTP/1.1
Host: api.example.com
Authorization: Bearer <token>
```

```http
HTTP/1.1 404 Not Found
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/order-not-found",
  "title": "Order not found",
  "status": 404,
  "code": "ORDER_NOT_FOUND",
  "detail": "No order with this id is visible to you. Check the id and try again.",
  "requestId": "req_30"
}
```

```http
HTTP/1.1 403 Forbidden
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/permission-denied",
  "title": "Permission denied",
  "status": 403,
  "code": "PERMISSION_DENIED",
  "detail": "Your role cannot cancel orders. Ask an administrator for the orders:cancel permission.",
  "requestId": "req_31"
}
```

## Acesso declarado por rota

- Toda rota tem o acesso declarado no contrato; sem declaracao a API nao sobe, e o teste de inicializacao percorre as rotas e reprova a que nao declarou.
- Rota publica declara `security: []`, como o `GET /health`. E a excecao escrita, nao o ponto de partida.
- Quando a checagem de permissao falha ao carregar (banco fora, cache vazio), a resposta nega: nunca libera por padrao.

```json
{
  "paths": {
    "/health": {
      "get": {
        "operationId": "getHealth",
        "summary": "Health check",
        "description": "Public liveness probe. Returns 200 while the process runs.",
        "security": []
      }
    }
  }
}
```

## Chave de API

Chave de API: guarde so o hash (SHA-256 de um segredo aleatorio longo), com prefixo publico para achar a chave e mostrar na tela, escopo (o que ela pode fazer), validade e rotacao (duas chaves ativas ao mesmo tempo ate a troca). O segredo aparece uma vez, na criacao.

```text
sk_a1b2c3d4.<segredo aleatorio de 32 bytes>
^ prefixo     ^ so o hash disto fica no banco
```

## Webhook recebido

- Webhook confere a assinatura (HMAC) sobre o corpo bruto, byte a byte, antes de ler o JSON: reserializar muda os bytes e a assinatura nao bate. O conteudo assinado e o carimbo `X-Timestamp`, um ponto e o corpo bruto (`timestamp + "." + corpo`), para o carimbo nao ser trocado sem quebrar a assinatura.
- Compare a assinatura em tempo constante e confira a janela de tolerancia: recuse carimbo fora da janela de 5 minutos. No exemplo abaixo o segredo e `whsec_example`.
- Guarde o evento com chave unica (`id` do evento) e so entao confirme com `2xx`. Evento repetido responde `2xx` sem processar de novo.
- Em falha de processamento o webhook nunca responde `2xx`: devolva `5xx` para o remetente reenviar.

```http
POST /webhooks/payments HTTP/1.1
Host: api.example.com
Content-Type: application/json
X-Timestamp: 1798848000
X-Signature: sha256=bd876c6270dc78c58ca8c663869767154d48fc79b31f7ea274b3c198bfae188c

{"id": "evt_01", "type": "payment.succeeded", "createdAt": "2027-01-01T00:00:00Z"}
```

```http
HTTP/1.1 204 No Content
```

## URL externa

Toda URL vinda de fora (importacao, imagem, webhook de saida) so e buscada, ou usada em redirecionamento, depois de conferida. A conferencia vale a cada salto de redirecionamento, nao so para a primeira URL: esquema `https`, host na lista permitida ou resolvido para endereco publico (nunca loopback, rede privada nem `169.254.0.0/16`), com a conexao feita no endereco que foi conferido.

## Consumo

- Limite de consumo por chave e por tenant: acima dele a resposta e `429` com `Retry-After`, em segundos ate poder tentar de novo.
- Os cabecalhos `RateLimit` (e `RateLimit-Policy`) sao rascunho do IETF, ainda sem RFC; so o `Retry-After` e padrao publicado (RFC 9110). Ao usar o rascunho, confira a versao e documente a sintaxe adotada.

```http
HTTP/1.1 429 Too Many Requests
Content-Type: application/problem+json
Retry-After: 30

{
  "type": "https://api.example.com/problems/rate-limited",
  "title": "Rate limited",
  "status": 429,
  "code": "RATE_LIMITED",
  "detail": "Too many requests for this key. Wait for the Retry-After seconds and try again.",
  "requestId": "req_32"
}
```

## Dado pessoal

- Dado pessoal (e-mail, documento, telefone) fica fora da URL e do log: a URL vai para historico, proxy e log de acesso. Ao registrar, mascare o campo.
- Busca por dado pessoal vai no corpo de um `POST`, documentado como leitura: responde `200`, nao cria nada e nao pede chave de repeticao.

```http
POST /v1/customers/searches HTTP/1.1
Host: api.example.com
Content-Type: application/json

{"email": "user@example.com"}
```

## Entrada

- Entrada tem schema (tipo, tamanho, formato) e recusa campo desconhecido com `422` e `pointer`: campo a mais e erro do cliente, ou tentativa de gravar o que nao pode.
- O corpo nunca vai direto ao banco (copie campo a campo para o modelo de entrada) e SQL nunca vem do cliente: filtro e ordenacao viram parametros de consulta preparada, com o nome do campo conferido na lista permitida (ver [listagens.md](listagens.md)).
