# Hono em Workers

Base para quando a stack mostra Cloudflare Workers (R-28). O codigo vive em `templates/hono/app.ts` e os testes em `templates/hono/app.test.ts`: o mesmo contrato do `templates/fastify/`, sem banco (memoria) e com `createApp(deps)` separado do servidor. Foi executado com Hono 4.13.27, `@hono/zod-openapi` 1.6.4 e Zod 4.6.7; no projeto, fixe a versao exata de cada pacote, sem `^`.

## Montagem separada do servidor

`createApp(deps)` devolve o app e nao escuta porta. Autenticacao, store, relogio, log e documentacao entram por `deps`, entao o teste troca cada um sem simular modulo. O Worker exporta `{ fetch }` do app; o teste chama `app.request(url, init)`.

```ts
export function createApp(deps: Deps) {
  const app = buildApp(deps);
  assertAccessDeclared(app); // R-21: a API nao sobe com rota sem acesso declarado
  return app;
}
```

TypeScript apenas apagavel (sem `enum`, sem propriedade de parametro): o Node 22.18 em diante roda o `.ts` direto, sem compilar.

## Entrada estrita

No Zod 4, `z.object` descarta em silencio o campo que o schema nao conhece; `z.strictObject` recusa. Use `strictObject` no corpo, nos itens aninhados e na query, e o OpenAPI sai com `additionalProperties: false` (R-23):

```ts
const NewOrder = z
  .strictObject({
    supplierId: z.string().min(1).max(64),
    items: z.array(Item).min(1).max(100),
    note: z.string().max(500).nullable().optional(),
  })
  .openapi("NewOrder");
```

- Nome de cabecalho no schema vai em minusculas (`"idempotency-key"`): o Hono entrega os cabecalhos assim e o contrato mostra o mesmo nome.
- Corpo malformado nem chega ao schema: o validador do Hono lanca `HTTPException` com `400`, que o `onError` converte em `MALFORMED_JSON`.

## Erro de validacao: `defaultHook` lanca

O `defaultHook` do `OpenAPIHono` roda em toda rota. Ele nao monta resposta: lanca o erro de validacao, e o `onError` e o unico lugar que a transforma em `application/problem+json`.

```ts
const app = new OpenAPIHono<AppEnv>({
  defaultHook: (result, c) => {
    if (!result.success) throw validationError(result.target, result.error.issues as Issue[], c);
  },
});
```

- Corpo que viola o schema: `422` `VALIDATION_FAILED` com `errors[]` e `pointer` (um item por campo; campo desconhecido vira um item por chave, `Unknown field.`).
- Query invalida: `400`; `limit` acima do maximo e `LIMIT_ABOVE_MAXIMUM` com `maximum` e `received` em `params`.
- Cabecalho `If-Match` ausente: `428`; outro cabecalho invalido: `400`.
- O texto de cada item vem de uma funcao propria (`describeIssue`). A mensagem do Zod nunca chega ao cliente (R-06).

## `onError` e `notFound` centrais

```ts
app.onError((error, c) => {
  if (error instanceof ApiError) return problem(c, error);
  if (error instanceof HTTPException && error.status === 400) return problem(c, new ApiError("MALFORMED_JSON", "..."));
  log({ level: "error", requestId: c.get("requestId"), message: error.message, stack: error.stack });
  return problem(c, new ApiError("INTERNAL_ERROR", "Something went wrong on our side. Share the requestId with support."));
});
```

- Falha prevista e um `ApiError` com `code` proprio, lancado de qualquer camada. Falha desconhecida vira `500` generico; a causa vai ao log com o `requestId`.
- `notFound` responde `404` com `type` `about:blank`. Quando o caminho existe com outro metodo, responde `405` com `Allow`, lido de `app.openAPIRegistry.definitions`; o Hono sozinho responde `404` nesse caso.
- O `requestId` entra uma vez, no primeiro middleware: aceita um `X-Request-Id` bem formado, gera outro se nao, e o devolve no cabecalho e em todo corpo de erro (R-15).

## Acesso declarado por rota (R-21)

Toda rota passa por um unico `route()` que deriva o middleware da declaracao `security`: `security: []` e publica (so o `GET /health`), qualquer outra coisa exige token. Esquecer a declaracao nega em runtime, e `assertAccessDeclared` impede o app de subir: confere o registro do contrato e `app.routes`, o que o roteador executa. Rota criada por `app.get()`, `app.all()` ou `createRoute()` fora do `route()` reprova, mesmo com `security` declarado; middleware seu para todo pedido entra na lista `everyRequest`. Permissao por objeto passa por `deps.can`, depois de achar o pedido: a recusa e `403`. Limites da base: sem `can`, todo ator do tenant altera e cancela; `can` nao cobre leitura nem criacao. Permissao de criar se confere antes de consultar a `Idempotency-Key`, para a repeticao tambem passar por ela. Declare toda rota dentro do `buildApp`: a que entra no app ja devolvido por `createApp` nao e conferida.

```ts
// bodyLimit e o do Hono (hono/body-limit); blankProblem monta o 413 about:blank, sem code nem detail.
const limitBody = bodyLimit({ maxSize: 1024 * 1024, onError: (c) => blankProblem(c, 413) });

function route<P extends string, R extends Omit<RouteConfig, "path" | "middleware"> & { path: P }>(config: R) {
  const open = Array.isArray(config.security) && config.security.length === 0;
  const withBody = config.request?.body !== undefined;
  return createRoute({ ...config, middleware: [...(open ? [] : [requireAuth]), ...(withBody ? [requireJson, limitBody] : [])] });
}
```

- Limite de corpo: o Hono le o corpo de qualquer tamanho. Toda rota com corpo passa por `limitBody` (1 MiB, o mesmo padrao do Fastify), e acima disso o pedido para ali com `413` `application/problem+json` `about:blank`, antes de qualquer leitura pelo schema.
- Nao ponha `security` global no documento: com ele o auditor nao enxerga a rota que esqueceu a declaracao.
- Se a funcao que valida a credencial lancar (cache de permissao fora, por exemplo), a resposta e `403` e o handler nao roda: falhar ao autorizar nega.
- O tenant vem do ator autenticado, nunca do corpo; toda consulta ao store leva o tenant (R-09).

## OpenAPI 3.1: `doc31`, nao `doc`

- `app.doc31(path, config)` e `app.getOpenAPI31Document(config)` geram 3.1 de verdade (`type: ["string", "null"]`).
- `app.doc(path, config)` (e `getOpenAPIDocument`, tipado como 3.0) repassa o `openapi` que voce configurou mas gera o esquema 3.0 (`nullable: true`): com `openapi: "3.1.0"` o documento se declara 3.1 sem ser. Medido com as versoes acima; confira sempre o documento servido, nao so o campo `openapi`.
- Registre o esquema de acesso com `app.openAPIRegistry.registerComponent("securitySchemes", "bearerAuth", { type: "http", scheme: "bearer" })`.

## Documentacao interna fechada (R-29)

Sem `docs` em `createApp`, nada e registrado e `/docs`, `/openapi.json` e `/llms.txt` caem no `404` central. Com `docs`, um middleware chama `canAccess(request)` em cada pedido a esses caminhos e a recusa, ou um erro na funcao, e o mesmo `404` de rota inexistente.

- `@scalar/hono-api-reference` carrega o script da tela de uma CDN por padrao (`cdn.jsdelivr.net`, lido no codigo do pacote). A base passa `cdn: "/docs/scalar.js"` e serve o arquivo por `docs.scalarScript()`: o conteudo de `dist/browser/standalone.js` do pacote `@scalar/api-reference`, em versao exata, embutido no bundle como texto.
- A configuracao fixa `agent: { disabled: true }`, `persistAuth: false`, nenhum `proxyUrl` e `hideTestRequestButton: true` quando `environment` e `production` (o padrao). `telemetry: false` tambem.
- A barreira de borda (Cloudflare Access nos tres caminhos) nao dispensa essa conferencia: o codigo confere de novo, com o cabecalho `Cf-Access-Jwt-Assertion` validado dentro de `canAccess`.

## Custom Domain

Publique o Worker num Custom Domain proprio e desligue o endereco `workers.dev` dele: assim o Access da borda cobre todo caminho de entrada e a API so responde no nome que o contrato declara. Uma rota nova ou um dominio de teste esquecido ficam de fora da regra de borda, e e por isso que o acesso tambem e conferido no codigo.

## Como conferir

Num projeto com as versoes fixas instaladas, `node --test app.test.ts` roda os casos de cada linha do contrato. Grave o documento servido em `/openapi.json`, confira que `openapi` comeca com `3.1.` e rode `node templates/auditar-openapi.mjs openapi.json`: a base de pedidos fecha com `auditoria: 6 rotas, 0 bloqueia`. Tirar o `security` de uma rota faz o app recusar subir e o auditor apontar `R-21` com o nome da rota.
