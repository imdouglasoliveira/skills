# Contrato da API

Modelo vazio. Copie para a raiz do projeto, preencha cada campo e mantenha junto do codigo. Campo que nao se aplica
leva `nao se aplica` e o motivo; campo em branco e contrato nao decidido.

## 1. Base e evidencia

- Base (framework): `<nome e versao>`
- Evidencia: `<decisao registrada, framework instalado e em uso, lugar de publicacao ou linguagem>`
- Lugar de publicacao: `<onde a API roda>`

## 2. Versao

- Prefixo na URL: `/v1`
- Politica de mudanca: depois de publicada, so adicao. Quebra pede versao nova e aviso com `Deprecation` e `Sunset`.
- Enum: `<pode ganhar valores novos? sim ou nao, por enum>`

## 3. Erro

- Formato: `application/problem+json` (RFC 9457), com `type`, `title`, `status`, `code`, `detail`, `params`, `requestId`.
- Par `type` e `code`: o ultimo segmento do `type` e o `code` em minusculas com hifen.
- Base do `type`: `<https://api.example.com/problems/>`
- Catalogo de codigos: `<arquivo ou secao onde ficam os codigos e o que cada um diz>`

## 4. Idioma

- API em ingles: rotas, campos, enums, codigos de erro e `detail`.
- Traducao: `<onde fica, por code, e qual teste reprova codigo sem traducao>`

## 5. Paginacao

- Estilo: cursor opaco, com `nextCursor: null` no fim.
- Parametros: `limit` (padrao `<n>`, maximo `<n>`) e `cursor`.
- Ordem estavel, com desempate por ID: `<campos>`
- Total da lista: `<so quando alguem precisa; quem e por que>`

## 6. Acesso

- Autenticacao: `<esquema>`
- Toda rota declara o acesso. Rota publica leva `security: []` na operacao: `<lista de rotas publicas e motivo>`
- Autorizacao por objeto e por tenant no servidor; o tenant sai da credencial: `<como>`

## 7. Idempotencia e concorrencia

- Escrita que nao pode repetir: `Idempotency-Key` gravada de forma atomica: `<rotas>`
- Edicao simultanea: `ETag` forte e `If-Match`, com `412` e `428`: `<rotas>`

## 8. Documentacao interna

- OpenAPI gerado do codigo, versao `3.1.x`. Tela, contrato e `llms.txt` exigem login em ambiente publicado.
- Quem acessa e como: `<funcao de acesso e barreira de borda>`

## 9. Excecoes

Cada excecao tem regra, rota e motivo, e vai igual na configuracao do auditor (`--config`). Sem motivo, nao vale.

| Regra | Rota | Motivo |
|---|---|---|
| `<R-nn>` | `<METODO /caminho>` | `<por que esta rota foge da regra>` |

```json
{
  "excecoes": [{ "regra": "R-nn", "rota": "GET /v1/example", "motivo": "<motivo>" }]
}
```

## 10. Vocabulario

Termos do negocio usados no contrato, um por linha. O contrato usa estes termos e nao copia tabela.

| Termo | Significado | Recurso ou campo |
|---|---|---|
| `<termo>` | `<definicao em uma frase>` | `<onde aparece>` |
