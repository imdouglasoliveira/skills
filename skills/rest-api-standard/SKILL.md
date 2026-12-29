---
name: rest-api-standard
description: "Use ao desenhar, revisar, evoluir ou auditar API REST: endpoint, rota HTTP, contrato OpenAPI, erro, paginacao, idempotencia. Traz 29 regras conferiveis e a base deduzida pela stack."
argument-hint: "[desenhar|revisar|evoluir|auditar] [rota ou API]"
use-when:
  - creating or reviewing an HTTP route, its OpenAPI contract, error format, pagination or safe writes
  - auditing every route of an API against numbered rules, with proof for each finding
do-not-use-for:
  - MCP servers (the tool surface is another contract)
  - Worker runtime setup with no new route
  - database schema design
metadata:
  version: "1.0.0"
  license: MIT
---

# REST API: padrao de contrato

Uma API, um contrato. A skill diz **como desenhar e conferir** rotas HTTP; o projeto traz os fatos (dominio, stack,
consumidores). Prosa em pt-BR; rota, campo, enum, codigo de erro e `detail` em ingles.

## Modos

| Modo | Quando | Saida |
|---|---|---|
| desenhar | rota ou API nova | contrato primeiro (recurso, metodo, status, erro), depois o codigo |
| revisar | rota ou diff pronto | achados citando a regra R-xx e o arquivo e linha |
| evoluir | API publicada que muda | o que quebra, o que so adiciona, aviso e versao nova |
| auditar | todas as rotas de uma API | relatorio por rota: regra, prova, gravidade. So leitura, nao altera arquivo |

Gravidade: `bloqueia` (fere regra numerada), `corrigir`, `sugestao`. Achado sem prova (arquivo e linha, ou rota) nao entra.

## Base pela stack (R-28)

Nao ha menu de frameworks. Deduza e informe a base e a evidencia em uma linha.

1. Evidencia, nesta ordem: decisao registrada na documentacao do projeto; framework instalado e em uso; lugar de
   publicacao (`wrangler.*`, `Dockerfile`, configuracao de servidor); linguagem.
2. A tabela decide:

| A stack mostra | Base |
|---|---|
| API que ja existe, com framework em uso | o mesmo |
| Cloudflare Workers | Hono com `@hono/zod-openapi` |
| Servidor Node de longa duracao | Fastify com `@fastify/swagger` |

Python: o framework do projeto; sem um, FastAPI.

3. Pergunte so quando falta o lugar de publicacao, e a pergunta e uma: **onde a API vai rodar?** Nunca pergunte qual framework usar.
4. Framework instalado que nao combina com a publicacao: mostre o conflito e o custo; nao migre.
5. Escolha explicita do dono do projeto vence, com o risco dito uma vez.

## Precedencia

Contrato do projeto com consumidor em producao vence esta skill: registre o desvio com motivo e siga o contrato do
projeto. Em API em construcao, a skill aponta a diferenca de cada ponto para as regras abaixo e o dono decide.

## Regras

Conferencia: `automatica` (auditor ou lint), `teste` (teste da API), `revisao` (leitura humana ou do agente).

| # | Regra | Conferencia |
|---|---|---|
| R-01 | Contrato OpenAPI 3.1 gerado do codigo, com lint e tela Scalar | automatica |
| R-02 | `operationId` unico em toda rota | automatica |
| R-03 | `description` diz quando usar, efeito, permissao e filtro implicito | presenca automatica, qualidade na revisao |
| R-04 | Um formato de erro na API inteira (`application/problem+json`), com `type` e `code` estaveis, um para cada problema | automatica |
| R-05 | Status e cabecalhos corretos (`Location`, `Allow`, `WWW-Authenticate`); nunca `200` com erro dentro | automatica em parte |
| R-06 | Erro tratado num lugar so, sem detalhe interno; falha prevista tem teste, desconhecida vira `500` generico com registro | teste |
| R-07 | Lista paginada desde o inicio, com maximo e ordem estavel | automatica em parte |
| R-08 | Filtro e ordenacao so por campos permitidos | teste |
| R-09 | Autorizacao por objeto e por tenant no servidor, com teste de negacao | teste |
| R-10 | Escrita que nao pode repetir exige `Idempotency-Key` gravada de forma atomica; a repeticao tambem passa por autorizacao | teste |
| R-11 | `PATCH` sujeito a edicao simultanea usa `ETag` forte e `If-Match`: versao antiga da `412`, cabecalho ausente da `428` | teste |
| R-12 | Acao de negocio e recurso proprio, em substantivo (`/cancellations`), nunca edicao livre de status; CRUD puro so em cadastro simples | revisao |
| R-13 | Operacao longa responde `202` com recurso de acompanhamento | revisao |
| R-14 | Depois de publicada, so adicao; quebra pede versao nova e aviso. Enum diz se pode ganhar valores | automatica, com `oasdiff` |
| R-15 | Identificador da requisicao entra uma vez, vai para o log e volta na resposta | teste |
| R-16 | Dinheiro em texto ou menor unidade; instante em ISO 8601 UTC, com sufixo `At` | revisao |
| R-17 | Dado pessoal fora da URL; busca por ele vai no corpo de `POST` documentado como leitura | revisao |
| R-18 | Regra de negocio e permissao na API, iguais para tela, MCP e agente | revisao |
| R-19 | Rota, campo, enum, codigo de erro e `detail` em ingles; traducao na interface, com teste de cobertura | revisao |
| R-20 | Acao de alto impacto tem previa sem efeito e confirmacao presa a ela | teste |
| R-21 | Toda rota declara o acesso; sem declaracao a API nao sobe, e falha ao autorizar nega | automatica em parte |
| R-22 | Webhook confere a assinatura no corpo bruto, guarda o evento com chave unica e so entao confirma | teste |
| R-23 | Entrada tem schema e recusa campo desconhecido; corpo nao vai direto ao banco, e SQL nao vem do cliente | automatica em parte |
| R-24 | Endereco vindo de fora so e buscado ou usado em redirecionamento depois de conferido | revisao |
| R-25 | O contrato usa os termos do negocio e nao copia tabela | revisao |
| R-26 | Unicidade e concorrencia sao garantidas pelo banco e viram erro de negocio, nunca `500` | teste |
| R-27 | Lote declara se e tudo ou nada; item a item responde `207` com resultado e erro de cada um | teste |
| R-28 | A base e deduzida da stack e registrada com a evidencia; sem menu | revisao |
| R-29 | Tela, contrato OpenAPI e `llms.txt` exigem login em ambiente publicado; sem acesso configurado, respondem `404` | teste |

Recomendadas, fora da numeracao: `Retry-After` no `429`, selecao de campos em resposta grande, acoes permitidas agora na
resposta de recurso com etapas, total da lista so quando alguem precisa.

## Erro (R-04), forma minima

```json
{
  "type": "https://api.example.com/problems/supplier-version-conflict",
  "title": "Supplier version conflict",
  "status": 412,
  "code": "SUPPLIER_VERSION_CONFLICT",
  "detail": "The supplier was changed after you read it. Read it again and retry with the new version.",
  "requestId": "req_01"
}
```

`type` e `code` sao um par fixo: o ultimo segmento do `type` e o `code` em minusculas com hifen. `detail` ensina a
corrigir e nunca traz mensagem de biblioteca, SQL ou pilha.

## Referencias

Abra so o que a pergunta pede, em `references/`:

| Pergunta | Arquivo |
|---|---|
| URL, metodo, status | [recursos-e-metodos.md](references/recursos-e-metodos.md) |
| formato de erro, catalogo, idioma | [erros-e-idioma.md](references/erros-e-idioma.md) |
| paginacao, filtro, ordenacao | [listagens.md](references/listagens.md) |
| repeticao, `ETag`, lote, operacao longa | [escrita-segura.md](references/escrita-segura.md) |
| o que quebra o contrato | [evolucao.md](references/evolucao.md) |
| objeto, tenant, chave, webhook | [seguranca.md](references/seguranca.md) |
| camadas, agregado, vocabulario do negocio | [dominio-e-camadas.md](references/dominio-e-camadas.md) |
| API usada por agente ou MCP | [agentes-e-mcp.md](references/agentes-e-mcp.md) |
| roteiro e relatorio de auditoria | [auditoria.md](references/auditoria.md) |
| OpenAPI e Scalar de uso interno | [documentacao-interna.md](references/documentacao-interna.md) |
| Hono em Workers | [hono-workers.md](references/hono-workers.md) |
| Fastify em servidor Node | [fastify.md](references/fastify.md) |

## Checklist de fechamento

- [ ] base informada com a evidencia, sem menu
- [ ] contrato OpenAPI 3.1 gerado do codigo e com lint limpo
- [ ] um formato de erro, cada falha prevista com `code` proprio
- [ ] toda lista paginada, com filtro e ordenacao por campos permitidos
- [ ] acesso declarado em cada rota, com teste de negacao
- [ ] escrita repetivel com `Idempotency-Key`, ou justificada
- [ ] mudanca em API publicada so adiciona, ou traz versao nova e aviso
- [ ] cada achado de auditoria cita regra, prova e gravidade
