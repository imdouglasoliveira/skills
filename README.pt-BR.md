# Skills

Skills gratuitas e open source para assistentes de IA que programam, escritas em Markdown. Funcionam com Claude Code, Codex, Gemini CLI, Antigravity, OpenCode e qualquer outra ferramenta que leia instruções em Markdown.

Doze skills cobrem contrato de API, desenho de sistema, servidor MCP remoto, API oficial do WhatsApp, revisão de código, texto e trabalho feitos por IA, protótipo e texto de interface, git e componentes Vue.js/WeWeb.

Versão em inglês: [README.md](README.md).

---

## O que tem aqui

### Skills

#### APIs, servidores e arquitetura

| Skill | O que faz |
|-------|-----------|
| [rest-api-standard](skills/rest-api-standard/SKILL.md) | Desenha, revisa, evolui e audita API HTTP: um formato de erro só (RFC 9457), 29 regras numeradas e conferíveis, e a base deduzida da stack (Hono em Cloudflare Workers, Fastify em servidor Node). Quatro modos: `design`, `review`, `evolve` e `audit`. Traz código inicial testado para as duas bases e um auditor de OpenAPI 3.1 (exige Node.js, sem dependências). |
| [system-design](skills/system-design/SKILL.md) | Desenha um sistema a partir de números: requisitos com unidade e rótulo, estimativa de carga, armazenamento e disponibilidade, o menor conjunto de componentes que atende, o que cada decisão piora e quando revisitar, e como cada peça falha e volta. Quatro modos: `design`, `estimate`, `review` e `evolve`. Traz uma calculadora de estimativa, um verificador que aponta o que falta no documento (exigem Node.js), um modelo e dois exemplos. O texto é em inglês, e a skill responde no idioma de quem pergunta. |
| [mcp-remote-server](skills/mcp-remote-server/SKILL.md) | Constrói um servidor MCP remoto ao qual vários usuários de um app existente se conectam, com permissão de leitura e escrita por usuário, tela de gestão de acesso e trilha de uso, em Supabase Edge Functions, proxy fechado ou Cloudflare Workers. Cobre a confirmação obrigatória de ação sensível (prévia e uso único, confirmada numa página com código do autenticador ou no próprio chat), o MCP agregador que republica as ferramentas de outro MCP com a credencial da própria pessoa (catálogo inteiro, subconjunto por perfil ou busca de ferramenta com despachante, sempre pelo mesmo pipeline de autorização), a expiração de conexão sem uso, o limite de chamadas que freia sem recusar, arquivos privados, a publicação e o filtro de robôs da CDN na frente do servidor (como liberar o ChatGPT sem desligar o Bot Fight Mode da Cloudflare). |
| [whatsapp-cloud-api-setup](skills/whatsapp-cloud-api-setup/SKILL.md) | Configura a API oficial do WhatsApp (Cloud API) na Meta na ordem que funciona: portfólio verificado, app, webhook, usuário do sistema, conta do WhatsApp, pagamento e número descartável. Cobre limites de números e de envio, o passo escondido que liga o número ao app e como conduzir as telas com um agente de navegador. |

#### Revisão do que a IA produz

| Skill | O que faz |
|-------|-----------|
| [ai-code-vices](skills/ai-code-vices/SKILL.md) | Revisa código gerado contra 13 vícios, cada um com sintoma, correção e um detector portátil que roda em qualquer repositório git. |
| [ai-agent-vices](skills/ai-agent-vices/SKILL.md) | Revisa o processo que um agente de IA segue contra 18 vícios que deixam um resultado errado passar como pronto, do gate verde sobre conjunto vazio à espiral de correção. |
| [ai-writing-patterns](skills/ai-writing-patterns/SKILL.md) | Detecta e remove 47 padrões de escrita de IA em prosa em inglês e pt-BR, e corrige a escrita (acentuação, crase, concordância, regência, vírgula, hífen, homófonos; erros comuns do inglês). O modo detect cita o padrão, a linha e o trecho, sem inferir autoria; o modo correct lista cada correção com linha, regra, nível e motivo, sem mexer em código, citação, dado ou nome próprio. |

#### Interface

| Skill | O que faz |
|-------|-----------|
| [ui-poc](skills/ui-poc/SKILL.md) | Constrói o protótipo em que a pessoa clica para aprovar uma tela antes de qualquer código do produto: acha a decisão que ele precisa destravar, escolhe quanto do produto reconstruir (uma peça, um fluxo, uma área ou tudo), pergunta só o que muda a construção e entrega a tela limpa, já revisada por quem não a fez. O texto é em inglês, e a skill responde no idioma de quem pergunta. |
| [guidance-messages](skills/guidance-messages/SKILL.md) | Escreve e revisa texto de interface que se entende batendo o olho: rótulo de campo e de botão, título de grupo, placeholder, estado, tela vazia, falha e a mensagem que ajuda quem travou. O título do grupo diz o que roda agora e o que espera, cada conceito tem um nome só e cada lugar tem um tamanho. Exemplos em inglês e em pt-BR. |

#### Git

| Skill | O que faz |
|-------|-----------|
| [conventional-commits](skills/conventional-commits/SKILL.md) | Workflow git estruturado seguindo o padrão Conventional Commits. Tipos de commit, criação de PRs via `gh` CLI, resolução de conflitos, cherry-pick, bisect, worktrees, arqueologia de repositório e limpeza de branches. |

#### Vue.js e WeWeb

| Skill | O que faz |
|-------|-----------|
| [vue-weweb-dev](skills/vue-weweb-dev/SKILL.md) | Constrói e modifica componentes Vue.js e elementos custom do WeWeb. Cobre padrões de arquitetura (feature-folders, service layer, hierarquia de estado), regras da plataforma WeWeb e o dual-script pattern. |
| [weweb-debug](skills/weweb-debug/SKILL.md) | Diagnostica e corrige componentes WeWeb que falham no build ou não renderizam. Protocolo em quatro fases: dependências primeiro, depois estrutura do componente, config e validação de build. Inclui tabela de erros comuns. |

### Bibliotecas de Referência

| Biblioteca | O que cobre |
|------------|-------------|
| [vue-weweb-patterns.md](libraries/vue-weweb-patterns.md) | Padrões Vue 3 Composition API (composables, services, Pinia stores, estrutura de componentes) e referência completa de componentes custom WeWeb (arquitetura da plataforma, ww-config.js, trigger events, dropzones, CSS variables, build/deploy). |
| [weweb-local-dev.md](libraries/weweb-local-dev.md) | Guia rápido para desenvolver componentes WeWeb localmente com Vite, sem fazer upload no editor WeWeb nas iterações iniciais. |

---

## Instalação

Os blocos abaixo rodam da raiz do repositório clonado. Cada um lê o destino de uma variável que você define antes: `T` para um diretório de projeto, `OUT` para um arquivo de instruções único.

Toda ferramenta com diretório de skills recebe a pasta inteira da skill, com as bibliotecas ao lado de `skills/`. Uma skill que aponta para `../../libraries/<arquivo>.md` resolve para `<ide>/libraries/<arquivo>.md`.

| IDE | Diretório de skills | Diretório de bibliotecas | Fonte do caminho |
|-----|---------------------|--------------------------|------------------|
| Claude Code | `.claude/skills/<slug>/` | `.claude/libraries/` | docs.claude.com (skills) |
| Codex, Antigravity, Gemini CLI | `.agents/skills/<slug>/` | `.agents/libraries/` | referência do adaptador da IDE |
| OpenCode | `.opencode/skills/<slug>/` | `.opencode/libraries/` | referência do adaptador da IDE |
| Outras ferramentas | corpo anexado a um arquivo de instruções | anexadas ao mesmo arquivo | não há caminho documentado |

Para instalar uma skill só, copie apenas a pasta dela: troque `skills/*` por `skills/<slug>` no bloco da sua ferramenta. As duas skills de Vue.js/WeWeb também precisam das bibliotecas; as outras, não.

### Claude Code

<!-- install:claude -->
```bash
: "${T:?set T to your project path}"
mkdir -p "$T/.claude/skills" "$T/.claude/libraries"
cp -r skills/* "$T/.claude/skills/"
cp libraries/*.md "$T/.claude/libraries/"
```

As skills ficam disponíveis como `/vue-weweb-dev`, `/weweb-debug`, `/conventional-commits`, `/ai-writing-patterns`, `/ai-code-vices`, `/ai-agent-vices`, `/mcp-remote-server`, `/whatsapp-cloud-api-setup`, `/system-design`, `/rest-api-standard`, `/guidance-messages` e `/ui-poc`.

### Codex, Antigravity e Gemini CLI

<!-- install:agents -->
```bash
: "${T:?set T to your project path}"
mkdir -p "$T/.agents/skills" "$T/.agents/libraries"
cp -r skills/* "$T/.agents/skills/"
cp libraries/*.md "$T/.agents/libraries/"
```

### OpenCode

<!-- install:opencode -->
```bash
: "${T:?set T to your project path}"
mkdir -p "$T/.opencode/skills" "$T/.opencode/libraries"
cp -r skills/* "$T/.opencode/skills/"
cp libraries/*.md "$T/.opencode/libraries/"
```

### Outras ferramentas

Para uma ferramenta sem diretório de skills, anexe o corpo das skills a um arquivo de instruções único. O bloco remove o frontmatter e substitui o placeholder `$ARGUMENTS`.

<!-- install:other -->
```bash
: "${OUT:?set OUT to your instructions file}"
for s in skills/*/SKILL.md; do
  awk 'NR==1 && /^---$/ {fm=1; next} fm && /^---$/ {fm=0; next} !fm' "$s" \
    | sed 's/\$ARGUMENTS/(describe your task here)/g' >> "$OUT"
done
cat libraries/*.md >> "$OUT"
```

---

## Como as skills funcionam

Cada skill é um arquivo Markdown com frontmatter YAML. As chaves são `name`, `description`, `argument-hint`, `use-when` e `do-not-use-for`. Apenas `name` e `description` são lidas por todas as ferramentas; as demais orientam a ativação nas ferramentas que as entendem. Ferramentas que não leem o frontmatter tratam o corpo do Markdown como instruções.

O placeholder `$ARGUMENTS` em cada skill é substituído pelo que você digitar após o nome da skill. Em ferramentas que não suportam isso, basta colar a descrição da tarefa onde `$ARGUMENTS` aparece.

As bibliotecas são documentos de referência para os quais as skills apontam. Coloque-as junto com as skills para que os caminhos relativos funcionem.

---

## Créditos

A taxonomia de padrões do `ai-writing-patterns` foi inspirada em [Wikipedia:Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing). Nenhum texto daquela página foi reproduzido; o catálogo é uma reescrita original sob a licença MIT.

A versão 1.1.0 do `ai-writing-patterns` tomou ideias de cinco skills MIT, reescritas com palavras próprias:

- [ItsssssJack/SlopMonster](https://github.com/ItsssssJack/SlopMonster): leitor e objetivo antes da edição, caso que precisa continuar limpo para cada regra, marcador no lugar de prova inventada.
- [blader/humanizer](https://github.com/blader/humanizer): texto revisado nunca é instrução, leitura integral do arquivo, amostra de voz acima das regras, padrões de abertura que anuncia, fecho que ecoa e título repetido.
- [harshaneel/humanize](https://github.com/harshaneel/humanize): calibração para texto curto, técnico ou de não nativo, e contagem dos acertos restantes em vez de lembrança. O objetivo de enganar detector não foi adotado.
- [lguz/humanize-writing-skill](https://github.com/lguz/humanize-writing-skill): conferir que a correção não vira o próximo clichê.
- [haidrrrry/humanize-ai-writing](https://github.com/haidrrrry/humanize-ai-writing): marcação de provedor e links rastreados, e a regra de não corrigir demais.

O modo de correção e os sinais em pt-BR são próprios desta skill.

O `mcp-remote-server` resume a [especificação MCP](https://modelcontextprotocol.io/specification) e a documentação da Cloudflare e do Supabase por link. Nenhum texto dessas fontes foi reproduzido.

A versão 1.2.0 do `mcp-remote-server` (modos de exposição do agregador, busca de ferramenta, despachante, perfis, camadas de cache, disjuntor por origem e registro de nomes) tomou ideias do [decocms/studio](https://github.com/decocms/studio) (MCPs virtuais, busca e chamada de ferramentas, isolamento por origem) e do [mcp-use/mcp-use](https://github.com/mcp-use/mcp-use) (proxy que federa ferramentas, transporte separado da política). Nenhum código nem texto deles foi copiado, e nenhum dos dois é dependência.

O `system-design` tomou ideias dos repositórios abaixo, reescritas com palavras próprias. Nenhum texto nem código deles foi copiado, e nenhum é dependência:

- [proyecto26/system-design-skills](https://github.com/proyecto26/system-design-skills): o ciclo de requisitos, estimativa, desenho, trocas e falhas, e o que cada bloco piora.
- [yarlson/yarstack](https://github.com/yarlson/yarstack): o menor desenho que atende, e um gatilho para o que ficou de fora.
- [noobygains/godmode](https://github.com/noobygains/godmode): classificar cada necessidade e inventariar antes de acrescentar.
- [wondelai/skills](https://github.com/wondelai/skills): seguir uma unidade de trabalho, carga e limite na mesma unidade, e o resultado desconhecido de uma escrita externa.
- [HalxDocs/my-engineering-skills](https://github.com/HalxDocs/my-engineering-skills): a tabela de falhas com detecção, impacto, mitigação e recuperação.
- [HoangNguyen0403/agent-skills-standard](https://github.com/HoangNguyen0403/agent-skills-standard): rotular cada número e estimar só o que muda uma decisão.
- [peterhdd/agent-skills](https://github.com/peterhdd/agent-skills): medir um sistema existente antes de propor.
- [ml-systemdesign/mlsystemdesign](https://github.com/ml-systemdesign/mlsystemdesign): comparar o documento com o código nos dois sentidos.
- [clickhouse/agent-skills](https://github.com/clickhouse/agent-skills): rotular a origem de uma recomendação.
- [securityskills/skills](https://github.com/securityskills/skills): ameaças por fronteira de confiança.
- [jwynia/agent-skills](https://github.com/jwynia/agent-skills): primeiro um caminho fino de ponta a ponta.
- [anthropics/skills](https://github.com/anthropics/skills): a prova de leitura por um agente sem contexto.
- [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer): a conta de disponibilidade em série e em paralelo, e a fila que freia quem produz.
- [karanpratapsingh/system-design](https://github.com/karanpratapsingh/system-design): o consumidor que aguenta mensagem repetida, o disjuntor, RPO e RTO.
- [ByteByteGoHq/system-design-101](https://github.com/ByteByteGoHq/system-design-101): como o cache falha, e o registro muito disputado.

O `rest-api-standard` segue as RFCs 9457, 9110, 6585, 9745 e 8594, o OpenAPI 3.1 e o rascunho do IETF para `Idempotency-Key`. Também tomou ideias das fontes abaixo, reescritas com palavras próprias. Nenhum texto nem código delas foi copiado, e nenhuma é dependência:

- [psenger/Best-Practices-For-Rest-API](https://github.com/psenger/Best-Practices-For-Rest-API), de Philip A Senger, sob licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): a API mostra o que o negócio faz, enum que pode ganhar valores, e medir uma skill com e sem ela.
- [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (MIT): o que uma repetição segura precisa gravar e responder.
- [samber/developer-platform-skills](https://github.com/samber/developer-platform-skills) (MIT): achado que bloqueia cita a regra, e a lista escrita do que quebra um contrato.
- [SBB API Principles](https://schweizerischebundesbahnen.github.io/api-principles/): `412` e `428` em edição simultânea, `207` em lote, chave natural única e o sufixo `At` em data.
- [Google AIP-193](https://google.aip.dev/193) e [orientação da Microsoft para API em microsserviços](https://learn.microsoft.com/en-us/azure/architecture/microservices/design/api-design): código de erro estável, e API que modela o domínio em vez do banco.
- [CRUD APIs are Poor Design](https://codeopinion.com/crud-apis-are-poor-design/), de Derek Comartin: quando CRUD basta e quando um processo pede ação própria.

O `ui-poc` tomou ideias das fontes abaixo, reescritas com palavras próprias. Nenhum texto nem código delas foi copiado, e nenhuma é dependência:

- [Nielsen Norman Group, IA-Based View of Prototype Fidelity](https://www.nngroup.com/articles/ia-view-prototype/): quanto de um produto o protótipo cobre, em largura e em profundidade.
- [everyinc/compound-engineering-plugin](https://github.com/everyinc/compound-engineering-plugin) (MIT): não fingir o que está em decisão, e recriar só o que a pergunta pede.
- [mattpocock/skills](https://github.com/mattpocock/skills) (MIT): a pergunta decide a forma, e a proposta se julga dentro da página real.
- [gmickel/flow-next](https://github.com/gmickel/flow-next) (MIT): fato se testa; preferência se pergunta, uma vez.
- [pwguler/skills](https://github.com/pwguler/skills) (MIT): rótulo curto, sem explicação na tela, componente real.
- [anthropics/skills](https://github.com/anthropics/skills): nome pelo lado de quem usa a tela, e rascunho em texto antes do código.
- [GOV.UK, Making prototypes](https://www.gov.uk/service-manual/design/making-prototypes): código de protótipo não vai para produção.

---

## Licença

MIT. Use como quiser.
