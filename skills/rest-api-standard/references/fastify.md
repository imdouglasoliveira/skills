# Fastify em servidor Node

Base para quando a stack mostra um servidor Node de longa duracao (R-28). O codigo vive em `templates/fastify/app.ts` e os testes em `templates/fastify/app.test.ts`: o mesmo contrato do `templates/hono/`, sem banco (memoria) e com `createApp(deps)` separado do servidor, que so faz `await app.listen(...)`. Foi executado com Fastify 5.12.9, `@fastify/swagger` 9.10.0 e `@scalar/fastify-api-reference` 1.88.0; no projeto, fixe a versao exata de cada pacote, sem `^`.

## Montagem separada do servidor

`createApp(deps)` e assincrona (registra os plugins) e devolve a instancia sem escutar porta. Autenticacao, store, relogio, log e documentacao entram por `deps`; o teste usa `app.inject(...)`, sem rede.

```ts
export async function createApp(deps: Deps) {
  const app = await buildApp(deps);
  assertAccessDeclared(app); // R-21: a API nao sobe com rota sem acesso declarado
  return app;
}
```

TypeScript apenas apagavel (sem `enum`, sem propriedade de parametro): o Node 22.18 em diante roda o `.ts` direto, sem compilar.

## Schema de entrada e de resposta

Cada rota declara `body`, `querystring`, `params`, `headers` e `response` em JSON Schema. Nao ha dependencia alem do Fastify: o mesmo schema valida, serializa e alimenta o OpenAPI.

- Schema repetido (`Order`, `Problem`) entra por `app.addSchema({ $id })` e e usado com `{ $ref: "Order#" }`. Sem `refResolver`, o plugin de OpenAPI nomeia o componente `def-0`; com `buildLocalReference` devolvendo o `$id`, ele sai como `Order`.
- A resposta e serializada pelo schema da resposta: campo que o schema nao lista nao sai, o que protege contra vazar coluna interna. Declare cada status que a rota devolve, `default` com o erro, e os cabecalhos (`Location`, `ETag`) no schema do status.
- Nulo no corpo: `type: ["string", "null"]`. Em 3.1 isso e o certo; `nullable: true` e do 3.0.
- Query e cabecalho tambem tem schema: `limit` com `minimum`, `maximum` e `default`, o filtro com `enum`, `"idempotency-key"` e `"if-match"` como cabecalhos obrigatorios.

## Ajv: `removeAdditional: false` com `additionalProperties: false`

O padrao do Fastify e `removeAdditional: true`: com `additionalProperties: false` no schema, o campo desconhecido e apagado em silencio e o pedido passa. Isso anula R-23. Desligue:

```ts
const app = Fastify({
  ajv: { customOptions: { removeAdditional: false, allErrors: true, coerceTypes: "array", useDefaults: true } },
});
```

- `allErrors: true` lista todos os campos invalidos de uma vez (um item de `errors[]` por campo). Em API exposta a quem nao e confiavel, pese o custo de validar tudo antes de recusar.
- Corpo, itens aninhados e query levam `additionalProperties: false`. Cabecalho nao: o cliente sempre manda outros.
- Fastify aceita `text/plain` por padrao; a base remove esse parser, e qualquer corpo que nao seja JSON responde `415`.

## `setErrorHandler`

Um unico handler transforma tudo em `application/problem+json`:

- `ApiError` lancado de qualquer camada vira o erro do seu `code`.
- `FST_ERR_VALIDATION` (`error.validation` com `error.validationContext`: `body`, `querystring`, `params` ou `headers`) vira o erro de validacao: corpo `422` com `errors[]` e `pointer`; query `400` (`limit` acima do maximo e `LIMIT_ABOVE_MAXIMUM`); `If-Match` ausente `428`.
- `FST_ERR_CTP_INVALID_JSON_BODY` e `FST_ERR_CTP_EMPTY_JSON_BODY` viram `MALFORMED_JSON`; `FST_ERR_CTP_INVALID_MEDIA_TYPE` vira `UNSUPPORTED_MEDIA_TYPE`.
- So o erro do proprio Fastify (`code` que comeca com `FST_`) mantem o 4xx: o que nao tem `code` proprio no catalogo sai `about:blank`, sem `code` nem `detail`. O resto vira `500` generico, com a causa no log e o `requestId`: um SDK que lanca `statusCode: 401` e falha nossa, nao do cliente. Plugin que recusa o pedido com erro sem `FST_` (um limite de consumo, por exemplo) deve lancar `ApiError`.
- Limite de corpo: `bodyLimit` de 1 MiB; acima disso o Fastify recusa o pedido e a resposta e `413` `about:blank`, nunca `500`.
- `frameworkErrors` cobre o que o Fastify recusa antes de achar a rota, como a URL que ele nao decodifica (`GET /v1/orders/%`, `FST_ERR_BAD_URL`): `400` `about:blank` com o `x-request-id` na propria resposta, porque o hook `onSend` nao roda nesse caminho.

A resposta de erro e enviada como texto JSON com o `Content-Type` definido: assim o schema de resposta nao a reserializa. O Fastify acrescenta `; charset=utf-8` ao tipo.

## `setNotFoundHandler`

Responde `404` com `type` `about:blank`. Se o caminho existe com outro metodo, responde `405` com `Allow`, lido de uma tabela montada no hook `onRoute`; a base desliga `exposeHeadRoutes` para a lista de metodos bater com o contrato. A recusa da documentacao usa `reply.callNotFound()` e cai neste mesmo handler.

O `requestId` nasce em `genReqId` (aceita um `X-Request-Id` bem formado, gera outro se nao), vai ao log no hook `onResponse` e volta no cabecalho e no corpo de todo erro (R-15).

## Acesso declarado por rota (R-21)

O hook `onRoute` registra a rota que nao traz `security` (ou `security: []`), e a que declara um esquema sem o `onRequest` que o cobra (um `app.get()` fora do `route()`); `assertAccessDeclared` reprova a subida se houver alguma. Permissao por objeto passa por `deps.can`, depois de achar o pedido: a recusa e `403`. Limites da base: sem `can`, todo ator do tenant altera e cancela; `can` nao cobre leitura nem criacao. Permissao de criar se confere antes de consultar a `Idempotency-Key`, para a repeticao tambem passar por ela. Declare toda rota dentro do `buildApp`: a que entra no app ja devolvido por `createApp` nao e conferida. Todas as rotas passam por um `route()` que deriva o `onRequest` da declaracao: `security: []` e publica (so o `GET /health`), qualquer outra coisa exige token, e esquecer a declaracao nega em runtime. Se a funcao que valida a credencial lancar, a resposta e `403` e o handler nao roda. O tenant vem do ator autenticado, e toda consulta ao store leva o tenant (R-09).

## OpenAPI 3.1 explicito

```ts
await app.register(swagger, {
  openapi: {
    openapi: "3.1.0",
    info: { title: "Orders API", version: "1.0.0" },
    components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } } },
  },
});
```

Sem o campo `openapi`, o plugin emite `3.0.3` com `nullable: true` (medido com a versao acima). Com `openapi: "3.1.0"`, emite 3.1 de verdade. Nao ponha `security` global: com ele o auditor nao enxerga a rota que esqueceu a declaracao. Servir o documento e responsabilidade do projeto: a base expoe `app.swagger()` em `/openapi.json`, dentro da regra de acesso da documentacao.

## Documentacao interna fechada (R-29)

Sem `docs` em `createApp`, nada e registrado e `/docs`, `/openapi.json` e `/llms.txt` caem no `404` central. Com `docs`, o mesmo `onRequest` protege os tres caminhos e o plugin da tela: `canAccess(request)` decide cada pedido, e a recusa, ou um erro na funcao, e o `404` de rota inexistente.

- O plugin `@scalar/fastify-api-reference` embute o proprio script e o serve em `/docs/js/scalar.js`: nada vem de CDN, e a versao e a do pacote fixado. `/docs` sem barra redireciona para `/docs/`.
- Com `configuration.url` apontando para `/openapi.json`, o plugin nao cria uma segunda copia do contrato em `/docs/openapi.json` (que sairia com cabecalhos CORS abertos).
- A configuracao fixa `agent: { disabled: true }`, `persistAuth: false`, nenhum `proxyUrl` e `hideTestRequestButton: true` quando `environment` e `production` (o padrao). `telemetry: false` tambem.

## Limite em Workers

Fastify compila os validadores e serializadores dos schemas na inicializacao, com geracao de codigo (`new Function`). No Workers, geracao de codigo so e aceita na inicializacao, e a inicializacao tem 1 segundo. Uma API com muitas rotas pode estourar esse tempo, e por isso a base para Workers e o Hono ([hono-workers.md](hono-workers.md)). Se o projeto insiste em Fastify num Worker, meca o tempo de `await app.ready()` com todas as rotas antes de publicar.

## Como conferir

Num projeto com as versoes fixas instaladas, `node --test app.test.ts` roda os casos de cada linha do contrato. Grave o documento servido em `/openapi.json`, confira que `openapi` comeca com `3.1.` e rode `node templates/auditar-openapi.mjs openapi.json`: a base de pedidos fecha com `auditoria: 6 rotas, 0 bloqueia`.
