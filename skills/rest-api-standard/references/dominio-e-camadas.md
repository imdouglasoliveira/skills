# Dominio e camadas

Onde cada decisao mora e quando um padrao de projeto compensa (R-12, R-18, R-25, R-26). E criterio de decisao, escrito para esta skill: nao resume livro nem cria catalogo. Unicidade e concorrencia como erro de negocio: [erros-e-idioma.md](erros-e-idioma.md).

## Tres camadas

Rota traduz HTTP, caso de uso decide, banco garante.

| Camada | Faz | Nao faz |
|---|---|---|
| Rota | le o pedido HTTP, confere a forma, chama o caso de uso, escolhe status e cabecalho, monta o erro do padrao | regra de negocio, SQL, decisao de fluxo |
| Caso de uso | aplica a regra de negocio, decide o que acontece e devolve um resultado ou um erro com `code` | conhecer HTTP: status, cabecalho, corpo de resposta |
| Banco | garante o que nao pode ser violado nem em corrida: unicidade, chave estrangeira, restricao, transacao | escolher o fluxo ou montar a resposta |

- Troque o framework e so a rota muda. Troque a tela por um agente e o caso de uso e o mesmo (R-18).
- A regra que a rota repete "so para garantir" some do banco ou do caso de uso em algum momento: escreva-a uma vez, onde ela decide.
- O banco e a ultima palavra em corrida: o caso de uso confere antes para dar boa mensagem, e a restricao do banco impede o duplicado quando dois pedidos chegam juntos.

```ts
type Order = { id: string; status: "paid" | "cancelled" };

// Transition table: which status can move to which.
const canMove: Record<Order["status"], Order["status"][]> = {
  paid: ["cancelled"],
  cancelled: [],
};

// Use case: no HTTP here, only the decision and its result.
export function cancelOrder(order: Order) {
  if (!canMove[order.status].includes("cancelled")) return { ok: false, code: "ORDER_ALREADY_CANCELLED" } as const;
  return { ok: true, value: { ...order, status: "cancelled" } } as const;
}
```

A rota chama `cancelOrder`, responde `200` com o pedido cancelado quando `ok` (quem guarda o cancelamento como registro proprio responde `201` com o `Location` dele) e, quando nao, devolve o `409` do catalogo com o `code` recebido. A unicidade fica no banco:

```sql
CREATE UNIQUE INDEX suppliers_name_key ON suppliers (tenant_id, lower(name));
```

## Vocabulario do negocio antes do codigo

- Escreva o vocabulario do negocio antes do codigo: os termos que as pessoas do negocio usam, uma frase por termo, no contrato ou ao lado dele.
- Rota, campo e enum usam esses termos, em ingles (R-19, R-25). Nome de tabela e coluna e detalhe de implementacao e nao entra no contrato.
- Dois nomes para a mesma coisa, ou um nome para duas coisas: resolva com quem conhece o negocio antes de publicar. Depois de publicado o nome e contrato (R-14).

| Termo do negocio | Rota ou campo | Nao use |
|---|---|---|
| cancelar um pedido | `POST /v1/orders/{orderId}/cancellations` | `PATCH /v1/orders/{orderId}` com `status: "cancelled"` |
| fornecedor | `/v1/suppliers`, `supplierId` | `vendor_tbl`, `tbl_id` |
| prazo de entrega | `deliveryDueAt` | `delivery_date_2` |

## Padroes: usar quando e nao usar quando

Sete padroes bastam para uma API de negocio. Se a duvida e "preciso disso?", a coluna da direita decide.

| Padrao | Usar quando | Nao usar quando |
|---|---|---|
| agregado | um grupo de dados muda junto e obedece a uma regra so (pedido e suas linhas, com total igual a soma); a API expoe o grupo como um recurso | as partes mudam sozinhas, em ritmos diferentes, ou o grupo e tao grande que trava a escrita; so para espelhar tabelas |
| objeto de valor | o valor tem regra propria e vale pelo conteudo (dinheiro com moeda, periodo, endereco); nasce valido e nao muda | a coisa tem identidade e historico (e entidade) ou nenhuma regra confere o valor |
| repositorio | o caso de uso carrega e grava um agregado sem saber de SQL, e voce quer testar sem banco | a leitura e lista com filtro ou relatorio (consulta direta serve), ou a camada so repassa chamadas de CRUD |
| adaptador | voce fala com um sistema de fora (pagamento, e-mail, fila) e quer que erro e formato dele fiquem do lado de fora do caso de uso | a biblioteca e estavel e usada em um lugar so, ou a troca de fornecedor e um "talvez um dia" |
| tabela de transicoes | o recurso tem etapas e so alguns caminhos sao validos (pago, enviado; cancelar so antes de enviar) | ha dois estados sem regra de passagem (ativo e inativo) ou o estado e livre |
| estrategia | a mesma decisao tem variantes escolhidas em execucao (frete por transportadora, imposto por regiao) e aparecem variantes novas | existe uma variante so, ou duas estaveis em que um `if` e mais claro |
| evento de dominio | algo que aconteceu interessa a outra parte (avisar o fornecedor, baixar estoque) e quem faz nao deve conhecer quem reage | o efeito e da mesma regra e da mesma transacao (chame direto), ou o chamador precisa da resposta na hora |

- CRUD de cadastro simples dispensa todos os sete: a rota chama o repositorio ou o banco direto (R-12).
- Um padrao entra quando a regra do negocio pede, nunca para a pasta parecer completa.

## Onde cada coisa fica

```text
src/
  shared/      errors, pagination, money, request-id
  orders/      routes, use-cases, repository
  suppliers/   routes, use-cases, repository
```

- Peca comum fica em pasta comum, nunca dentro de um modulo: formato de erro, paginacao, dinheiro e identificador da requisicao ficam em `src/shared/`. Dentro de `orders/`, outro modulo teria de importar pedidos so para formatar um erro.
- Modulos sem dependencia circular: se `orders` importa `suppliers`, `suppliers` nao importa `orders`. O que os dois usam sobe para `src/shared/`, ou uma chamada vira evento de dominio.
- Confira o ciclo no CI com uma ferramenta de importacao circular (por exemplo `madge --circular src`), e nao na revisao.
