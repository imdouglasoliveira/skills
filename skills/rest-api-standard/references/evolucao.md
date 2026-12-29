# Evolucao

Mudar uma API publicada sem quebrar quem a consome (R-14). Erro segue [erros-e-idioma.md](erros-e-idioma.md); a versao no caminho esta em [recursos-e-metodos.md](recursos-e-metodos.md).

Depois de publicada, a API so recebe adicao. Quebra pede versao nova e aviso ao consumidor, com prazo. Campo novo na resposta nao quebra porque o cliente ignora o que nao conhece; valor novo de enum so e adicao se o enum e extensivel.

## O que quebra

| Mudanca | Quebra? |
|---|---|
| Remover rota, campo de resposta ou valor de enum | sim |
| Renomear rota, campo ou `code` de erro | sim |
| Mudar o tipo ou o formato de um campo | sim |
| Tornar obrigatorio um campo de entrada que era opcional | sim |
| Apertar a validacao (limite menor, formato novo) | sim |
| Mudar o status ou o significado de um erro que ja existe | sim |
| Adicionar rota | nao |
| Adicionar campo opcional na entrada | nao |
| Adicionar campo na resposta | nao |
| Adicionar valor de enum | depende |
| Adicionar `code` de erro para uma falha nova | nao |

## Enum extensivel

Enum diz se pode ganhar valores. Declare na `description` do schema: extensivel (o cliente trata valor desconhecido com um caminho seguro) ou fechado (valor novo e quebra). Em resposta, prefira extensivel e escreva isso no contrato; em entrada, o servidor recusa o valor que nao conhece.

```json
{
  "status": {
    "type": "string",
    "enum": ["open", "shipped", "cancelled"],
    "description": "Extensible set. Clients must handle unknown values with a safe default."
  }
}
```

## Aviso: Deprecation e Sunset

- `Deprecation: @<segundos>` (RFC 9745) marca a rota como obsoleta a partir de um instante, em segundos Unix. O `Link` com `rel="deprecation"` aponta a pagina que explica a migracao.
- `Sunset` (RFC 8594) traz a data HTTP em que a rota sai do ar e tem de vir depois do `Deprecation`.
- Os dois cabecalhos vao em toda resposta da rota obsoleta, no erro tambem.

```http
GET /v1/orders HTTP/1.1
Host: api.example.com
```

```http
HTTP/1.1 200 OK
Content-Type: application/json
Deprecation: @1798761600
Sunset: Thu, 01 Jul 2027 23:59:59 GMT
Link: <https://api.example.com/docs/orders-v2>; rel="deprecation"; type="text/html", <https://api.example.com/v2/orders>; rel="successor-version"

{"data": [], "nextCursor": null}
```

## Versao nova ao lado da antiga

1. Publique `/v2` ao lado de `/v1`; o contrato antigo e mantido sobre o novo: `/v1` vira uma camada fina que traduz para a mesma regra de negocio de `/v2`, sem segunda copia da regra.
2. Marque `/v1` com `Deprecation` e `Sunset`, e avise os consumidores com a data.
3. Meca o uso de `/v1` por consumidor, no log; quem ainda chama perto da data recebe contato.
4. Tire `/v1` do ar so depois do `Sunset`.

## Conferencia no CI

No CI, `oasdiff breaking` compara o contrato da base com o da mudanca e reprova quando ha quebra. Quebra aceita de proposito vira `/v2`, nao excecao da checagem.

```bash
oasdiff breaking openapi.base.json openapi.json --fail-on ERR
```
