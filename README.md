# Skills

Free, open-source skills for AI coding assistants, written in plain Markdown. They work with Claude Code, Codex, Gemini CLI, Antigravity, OpenCode and any other tool that reads Markdown instructions.

Twelve skills cover API contracts, system design, remote MCP servers, the official WhatsApp API, review of AI-generated code, prose and agent work, interface prototypes and text, git, and Vue.js/WeWeb components.

Portuguese version: [README.pt-BR.md](README.pt-BR.md).

---

## What's Inside

### Skills

#### APIs, servers and architecture

| Skill | What it does |
|-------|-------------|
| [rest-api-standard](skills/rest-api-standard/SKILL.md) | Design, review, evolve and audit HTTP APIs: one error format (RFC 9457), 29 numbered rules you can check, and a framework deduced from the stack (Hono on Cloudflare Workers, Fastify on a Node server). Four modes: `design`, `review`, `evolve` and `audit`. Ships tested starting code for both frameworks and an OpenAPI 3.1 auditor (needs Node.js, no dependencies). |
| [system-design](skills/system-design/SKILL.md) | Design a system from its numbers: requirements with a unit and a label, load, storage and availability estimates, the smallest set of components that meets them, what each decision makes worse and when to revisit it, and how each piece fails and recovers. Four modes: `design`, `estimate`, `review` and `evolve`. Ships an estimate calculator, a checker that points out what is missing from the document (both need Node.js), a template and two worked examples. |
| [mcp-remote-server](skills/mcp-remote-server/SKILL.md) | Build a remote MCP server that several users of an existing app connect to, with per-user read/write permissions, an access admin screen and a usage log, on Supabase Edge Functions, a closed proxy or Cloudflare Workers. Covers mandatory human confirmation of sensitive tools (preview and single use, confirmed on a page with an authenticator code or in the chat), an aggregator MCP that republishes another MCP's tools with the person's own credential (full catalog, per-profile subset, or tool search plus dispatcher, all through one authorization pipeline), idle connection expiry, rate limits that brake instead of refusing, private files, deployment and the CDN bot filter in front of the host (letting ChatGPT through without turning Cloudflare Bot Fight Mode off). |
| [whatsapp-cloud-api-setup](skills/whatsapp-cloud-api-setup/SKILL.md) | Set up the official WhatsApp Business Platform (Cloud API) on Meta in the order that works: verified portfolio, app, webhook, system user, WhatsApp account, payment and a disposable phone number. Covers number limits and send levels, the hidden step that ties a number to the app, and how to drive the screens with a browser agent. |

#### Reviewing AI output

| Skill | What it does |
|-------|-------------|
| [ai-code-vices](skills/ai-code-vices/SKILL.md) | Review generated source code for 13 vices, each with a symptom, a fix and a portable detector that runs on any git repository. |
| [ai-agent-vices](skills/ai-agent-vices/SKILL.md) | Review the process an AI agent follows for 18 vices that let a wrong result pass as done, from a green check over an empty set to a fix spiral. |
| [ai-writing-patterns](skills/ai-writing-patterns/SKILL.md) | Detect and remove 47 AI writing patterns in English and pt-BR prose, and correct the writing itself (pt-BR accents, crase, agreement, regência, commas, hyphens, homophones; common English errors). Detect mode names the pattern, the line and the excerpt without inferring authorship; correct mode lists each fix with line, rule, tier and reason, and leaves code, quotes, data and proper nouns alone. |

#### Interface

| Skill | What it does |
|-------|-------------|
| [ui-poc](skills/ui-poc/SKILL.md) | Build the prototype a person clicks through to approve a screen before any product code: find the decision it must settle, choose how much of the product to rebuild (one piece, one flow, one area or the whole), ask only what changes the build, and hand over a clean screen that somebody else reviewed first. |
| [guidance-messages](skills/guidance-messages/SKILL.md) | Write and review interface text that is understood at a glance: field and button labels, group titles, placeholders, states, empty screens, failures and the message that helps someone who is stuck. Group titles say what runs now and what waits, one name per concept, and each place has its size. Examples in English and Brazilian Portuguese. |

#### Git

| Skill | What it does |
|-------|-------------|
| [conventional-commits](skills/conventional-commits/SKILL.md) | Structured git workflow following the Conventional Commits standard. Commit types, PR creation via `gh` CLI, conflict resolution, cherry-pick, bisect, worktrees, repo archaeology, and branch cleanup. |

#### Vue.js and WeWeb

| Skill | What it does |
|-------|-------------|
| [vue-weweb-dev](skills/vue-weweb-dev/SKILL.md) | Build and modify Vue.js components and WeWeb custom elements. Covers architecture patterns (feature-folders, service layer, state hierarchy), WeWeb platform rules, and the dual-script pattern. |
| [weweb-debug](skills/weweb-debug/SKILL.md) | Diagnose and fix WeWeb components that fail to build or render. Four-phase protocol: dependencies first, then component structure, config, and build validation. Includes a common errors reference table. |

### Reference Libraries

| Library | What it covers |
|---------|---------------|
| [vue-weweb-patterns.md](libraries/vue-weweb-patterns.md) | Vue 3 Composition API patterns (composables, services, Pinia stores, component structure) and WeWeb custom component reference (platform architecture, ww-config.js, trigger events, dropzones, CSS variables, build/deploy). |
| [weweb-local-dev.md](libraries/weweb-local-dev.md) | Quick guide for developing WeWeb components locally with Vite, without uploading to the WeWeb editor during early iterations. |

---

## Installation

The blocks below run from the root of the cloned repository. Each one reads its destination from a variable you set first: `T` for a project directory, `OUT` for a single instructions file.

Every tool with a skills directory receives the whole skill folder, with the libraries placed beside `skills/`. A skill that points at `../../libraries/<file>.md` resolves it to `<ide>/libraries/<file>.md`.

| IDE | Skills directory | Libraries directory | Path source |
|-----|------------------|---------------------|-------------|
| Claude Code | `.claude/skills/<slug>/` | `.claude/libraries/` | docs.claude.com (skills) |
| Codex, Antigravity, Gemini CLI | `.agents/skills/<slug>/` | `.agents/libraries/` | IDE adapter reference |
| OpenCode | `.opencode/skills/<slug>/` | `.opencode/libraries/` | IDE adapter reference |
| Other tools | body appended to an instructions file | appended to the same file | no documented path |

To install a single skill, copy only its folder: replace `skills/*` with `skills/<slug>` in the block for your tool. The two Vue.js/WeWeb skills also need the libraries; the others do not.

### Claude Code

<!-- install:claude -->
```bash
: "${T:?set T to your project path}"
mkdir -p "$T/.claude/skills" "$T/.claude/libraries"
cp -r skills/* "$T/.claude/skills/"
cp libraries/*.md "$T/.claude/libraries/"
```

The skills become available as `/vue-weweb-dev`, `/weweb-debug`, `/conventional-commits`, `/ai-writing-patterns`, `/ai-code-vices`, `/ai-agent-vices`, `/mcp-remote-server`, `/whatsapp-cloud-api-setup`, `/system-design`, `/rest-api-standard`, `/guidance-messages` and `/ui-poc`.

### Codex, Antigravity and Gemini CLI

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

### Other tools

For a tool with no skills directory, append the skill bodies to a single instructions file. The block strips the frontmatter and replaces the `$ARGUMENTS` placeholder.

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

## How Skills Work

Each skill is a Markdown file with YAML frontmatter. The keys are `name`, `description`, `argument-hint`, `use-when` and `do-not-use-for`. Only `name` and `description` are read by every tool; the rest guide activation in the tools that understand them. Tools that do not read the frontmatter treat the Markdown body as plain instructions.

The `$ARGUMENTS` placeholder in each skill gets replaced with whatever you type after the skill name. For tools that don't support this, just paste your task description where `$ARGUMENTS` appears.

Libraries are reference documents that skills point to. Place them alongside the skills so the relative paths resolve correctly.

---

## Credits

The pattern taxonomy in `ai-writing-patterns` was inspired by [Wikipedia:Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing). No text from that page was reproduced; the catalog is an original rewrite under the MIT license.

Version 1.1.0 of `ai-writing-patterns` took ideas from five MIT-licensed skills, restated in our own words:

- [ItsssssJack/SlopMonster](https://github.com/ItsssssJack/SlopMonster): reader and purpose before editing, a must-stay-clean case for every rule, placeholders instead of invented proof.
- [blader/humanizer](https://github.com/blader/humanizer): reviewed text is never instructions, full-file reads, a voice sample outranks the rules, and the announcement-opener, echo-closer and heading-echo patterns.
- [harshaneel/humanize](https://github.com/harshaneel/humanize): calibration for short, technical and non-native text, and counting remaining hits instead of recalling them. Its detector-evasion goal was not adopted.
- [lguz/humanize-writing-skill](https://github.com/lguz/humanize-writing-skill): checking that a fix does not become the next stock phrase.
- [haidrrrry/humanize-ai-writing](https://github.com/haidrrrry/humanize-ai-writing): provider markup and tracked links, and the do-not-overcorrect rule.

The correction mode and the pt-BR signals are original to this skill.

`mcp-remote-server` summarizes the [MCP specification](https://modelcontextprotocol.io/specification) and the Cloudflare and Supabase documentation by link. No text from those sources was reproduced.

Version 1.2.0 of `mcp-remote-server` (aggregator exposure modes, tool search, dispatcher, profiles, cache layers, per-origin circuit breaker and naming registry) took ideas from [decocms/studio](https://github.com/decocms/studio) (virtual MCPs, tool search and call, per-origin isolation) and [mcp-use/mcp-use](https://github.com/mcp-use/mcp-use) (a proxy that federates tools, transport kept apart from policy). No code or text from them was copied, and neither is a dependency.

`system-design` took ideas from the repositories below, restated in our own words. No text or code from them was copied, and none is a dependency:

- [proyecto26/system-design-skills](https://github.com/proyecto26/system-design-skills): the requirements, estimate, design, trade-offs and failures loop, and what each block makes worse.
- [yarlson/yarstack](https://github.com/yarlson/yarstack): the smallest design that meets the need, and a trigger for whatever was left out.
- [noobygains/godmode](https://github.com/noobygains/godmode): classing each need, and taking inventory before adding.
- [wondelai/skills](https://github.com/wondelai/skills): following one unit of work, load and limit in the same unit, and the unknown outcome of an external write.
- [HalxDocs/my-engineering-skills](https://github.com/HalxDocs/my-engineering-skills): the failure table with detection, impact, mitigation and recovery.
- [HoangNguyen0403/agent-skills-standard](https://github.com/HoangNguyen0403/agent-skills-standard): labeling each number, and estimating only what changes a decision.
- [peterhdd/agent-skills](https://github.com/peterhdd/agent-skills): measuring an existing system before proposing.
- [ml-systemdesign/mlsystemdesign](https://github.com/ml-systemdesign/mlsystemdesign): comparing the document with the code in both directions.
- [clickhouse/agent-skills](https://github.com/clickhouse/agent-skills): labeling the source of a recommendation.
- [securityskills/skills](https://github.com/securityskills/skills): threats per trust boundary.
- [jwynia/agent-skills](https://github.com/jwynia/agent-skills): one thin path from end to end first.
- [anthropics/skills](https://github.com/anthropics/skills): the reading proof by an agent with no context.
- [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer): the availability arithmetic in series and in parallel, and a queue that slows the producer down.
- [karanpratapsingh/system-design](https://github.com/karanpratapsingh/system-design): consumers that survive a repeated message, the circuit breaker, RPO and RTO.
- [ByteByteGoHq/system-design-101](https://github.com/ByteByteGoHq/system-design-101): how a cache fails, and the contended record.

`rest-api-standard` follows RFC 9457, RFC 9110, RFC 6585, RFC 9745, RFC 8594, OpenAPI 3.1 and the IETF draft for `Idempotency-Key`. It also took ideas from the sources below, restated in our own words. No text or code from them was copied, and none is a dependency:

- [psenger/Best-Practices-For-Rest-API](https://github.com/psenger/Best-Practices-For-Rest-API) by Philip A Senger, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): API as a view of the business, enum values that may grow, and measuring a skill with and without it.
- [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) (MIT): what a safe retry has to record and answer.
- [samber/developer-platform-skills](https://github.com/samber/developer-platform-skills) (MIT): a blocking finding cites its rule, and a written list of what breaks a contract.
- [SBB API Principles](https://schweizerischebundesbahnen.github.io/api-principles/): `412` and `428` on concurrent edits, `207` for batches, natural unique keys and the `At` suffix on timestamps.
- [Google AIP-193](https://google.aip.dev/193) and [Microsoft's API design guidance for microservices](https://learn.microsoft.com/en-us/azure/architecture/microservices/design/api-design): a stable error code, and an API that models the domain instead of the database.
- [CRUD APIs are Poor Design](https://codeopinion.com/crud-apis-are-poor-design/), by Derek Comartin: when CRUD is enough and when a process deserves its own action.

`ui-poc` took ideas from the sources below, restated in our own words. No text or code from them was copied, and none is a dependency:

- [Nielsen Norman Group, IA-Based View of Prototype Fidelity](https://www.nngroup.com/articles/ia-view-prototype/): how much of a product a prototype covers, in breadth and in depth.
- [everyinc/compound-engineering-plugin](https://github.com/everyinc/compound-engineering-plugin) (MIT): do not fake what is being decided, and rebuild only what the question needs.
- [mattpocock/skills](https://github.com/mattpocock/skills) (MIT): the question decides the shape, and the proposal is judged inside the real page.
- [gmickel/flow-next](https://github.com/gmickel/flow-next) (MIT): a fact is tested; a preference is asked, once.
- [pwguler/skills](https://github.com/pwguler/skills) (MIT): short labels, no explanation on the screen, real components.
- [anthropics/skills](https://github.com/anthropics/skills): names from the side of the person who uses the screen, and a text sketch before the code.
- [GOV.UK, Making prototypes](https://www.gov.uk/service-manual/design/making-prototypes): prototype code does not go to production.

---

## License

MIT. Use however you want.
