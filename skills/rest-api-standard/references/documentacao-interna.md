# Documentacao interna

OpenAPI, tela Scalar e `llms.txt` descrevem a API inteira, com rota administrativa e campo interno: sao para uso interno (R-01, R-29). R-29: tela, contrato OpenAPI e `llms.txt` exigem login em ambiente publicado; sem acesso configurado, respondem `404`. As bases em `templates/hono/` e `templates/fastify/` trazem este contrato e os tres testes da ultima secao.

## Fechada por padrao

- Sem `docs`, `/docs`, `/openapi.json` e `/llms.txt` respondem `404`: `createApp({ docs })` so monta os tres caminhos quando recebe `docs`. Ambiente local liga `docs` de proposito; ambiente publicado so liga com acesso configurado.
- Com `docs`, uma funcao de acesso decide cada pedido; a recusa e `404`, nunca `401` nem `403`, para nao confirmar que o caminho existe. Tudo abaixo de `/docs` passa pela mesma funcao.
- Em Workers, a barreira de borda e o Cloudflare Access nos tres caminhos (`/docs`, `/openapi.json`, `/llms.txt`), e o codigo confere o acesso de novo: a borda sozinha nao basta, porque uma rota nova, ou um dominio de teste esquecido, fica de fora da regra de borda. A conferencia no codigo valida o cabecalho `Cf-Access-Jwt-Assertion` (assinatura, audiencia e validade).
- O caminho que a guarda confere e o que o roteador usa, ja decodificado: no Hono o middleware compara `c.req.path` (`/%6Fpenapi.json` chega como `/openapi.json`), porque `new URL(request.url).pathname` mantem o `%6F` e deixaria a forma codificada passar sem conferencia. No Fastify a guarda e o `onRequest` de cada rota de documentacao, que roda depois de o roteador resolver o caminho.
- Negam, sempre com `404` e nunca `500`: a ausencia de `docs`, a recusa, o erro lancado pela funcao de acesso e qualquer retorno que nao seja exatamente `true` (um objeto, `1`, uma string).

```ts
type Docs = { canAccess: (request: Request) => boolean | Promise<boolean> };

export const DOCS_PATHS = ["/docs", "/openapi.json", "/llms.txt"];

// pathname is the path the router decoded (Hono: c.req.path), never new URL(request.url).pathname.
export const isDocsPath = (pathname: string) =>
  DOCS_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

// false: answer 404 through the central notFound, like any unknown route.
export async function mayServeDocs(request: Request, docs?: Docs): Promise<boolean> {
  if (!docs) return false;
  try {
    return (await docs.canAccess(request)) === true;
  } catch {
    return false;
  }
}
```

## Scalar

- Scalar com versao fixa e arquivo servido pelo proprio projeto: fixe a versao exata do pacote do Scalar (sem `^`, sem `latest`) e sirva o arquivo da tela do proprio projeto, sob `/docs`, nunca de CDN. Versao solta muda a tela, e script de terceiro roda dentro de uma pagina que tem o contrato inteiro.
- `agent: { disabled: true }`: o assistente de IA do Scalar envia o contrato na primeira mensagem; desligado, o contrato nao sai do projeto.
- Sem `proxyUrl` remoto: o pedido de teste da tela vai direto do navegador para a API, e nao por um servidor de terceiros.
- `persistAuth` desligado: o token digitado na tela nao fica guardado no navegador depois de fechar a aba.
- `hideTestRequestButton: true` em producao: em producao a tela so documenta; testar uma rota e coisa de ambiente de desenvolvimento.

```ts
const scalarConfig = {
  url: "/openapi.json",
  agent: { disabled: true },
  persistAuth: false,
  hideTestRequestButton: env.ENVIRONMENT === "production",
};
```

## Os tres testes

Cada base prova, no teste, o comportamento dos tres caminhos:

| Caso | Resposta |
|---|---|
| Sem `docs`: os tres caminhos | `404` |
| Com `docs` e acesso negado | `404` |
| Com `docs` e acesso liberado | `200` |

- O primeiro caso percorre `/docs`, `/openapi.json` e `/llms.txt`, um por um: a rota que escapa da conferencia e a que vaza.
- O `404` de recusa e igual ao de rota inexistente, para quem tenta nao distinguir "fechada" de "nao existe".
