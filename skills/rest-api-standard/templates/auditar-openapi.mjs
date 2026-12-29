#!/usr/bin/env node
// Auditor de contrato OpenAPI: confere, rota por rota, as regras automaticas do padrao de API REST.
//
// Uso:
//   node auditar-openapi.mjs <openapi.json> [--config <arquivo.json>] [--json]
//
// So modulos nativos do Node. Le JSON, resolve `$ref` local ("#/components/...") com protecao contra
// ciclo, nao acessa a rede e nao escreve arquivo. Referencia externa (http ou arquivo) e erro de uso.
//
// Exit: 0 sem achado que bloqueia; 1 com achado que bloqueia; 2 para uso errado, JSON ilegivel,
// configuracao invalida, `$ref` que nao resolve ou contrato com zero rotas.
//
// Configuracao (`--config`), todos os campos opcionais; o que faltar vale o padrao abaixo:
//   {
//     "erro": { "mediaType": "application/problem+json", "campos": ["type", "title", "status", "code"] },
//     "lista": { "dados": ["data", "items"], "limite": "limit", "cursor": ["cursor", "pageToken"] },
//     "excecoes": [{ "regra": "R-07", "rota": "GET /v1/currencies", "motivo": "tabela fixa com 12 itens" }]
//   }
// Excecao sem `motivo`, de regra inexistente ou de rota que nao existe no contrato e erro de uso.
// Excecao usada aparece no relatorio. Excecao que nao liberou nenhum achado aparece so no modo texto, numa linha
// `excecao-sem-uso <regra> <METODO /caminho>: <motivo>`; no `--json` a saida e `{ rotas, achados, excecoes }`, com
// `excecoes` listando so as usadas.
//
// R-04 (erro): cada resposta 4xx, 5xx ou default declara corpo (menos em HEAD), usa o media type de `erro.mediaType` e o schema traz os
// campos de `erro.campos`. `allOf` mescla os ramos; em `oneOf` e `anyOf` cada ramo e conferido sozinho e todo ramo
// precisa dos campos. Dispensa de `code`: o schema (ou o ramo) cuja propriedade `type` declara `about:blank` por
// `const`, por `enum` de um item so ou por `default: "about:blank"` com um `enum` que o contem nao precisa de
// `code` (o status ja diz tudo); os demais campos continuam exigidos. Schema de erro sem `code` e sem `type`
// `about:blank` bloqueia. Schema com mais de 1000 combinacoes de ramos e erro de uso (auditoria nao conclusiva).
//
// R-07 (lista): so GET com resposta 200. Array no topo do 200 (tambem dentro de allOf, oneOf ou anyOf) bloqueia
// sempre, em qualquer GET. A deteccao por propriedade de dados (`data`, `items`) NAO vale para GET de recurso
// unico, isto e, cujo ultimo segmento do caminho e um parametro (`/v1/orders/{orderId}` com `items` do pedido);
// `/v1/orders/{orderId}/lines` termina em segmento fixo e continua candidato a lista. O limite conta com
// `maximum` ou `exclusiveMaximum` numerico. GET de colecao com array em outra propriedade de primeiro nivel e sem
// o parametro de limite sai como `corrigir`: o nome nao prova que e lista.
//
// R-21 (acesso): `security: [{}]` (ou `{}` junto de outro requisito) aceita pedido anonimo e reprova.

import { readFileSync } from "node:fs";
import process from "node:process";

const METODOS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

const GRAVIDADE = {
  "R-01": "corrigir",
  "R-02": "bloqueia",
  "R-03": "corrigir",
  "R-04": "bloqueia",
  "R-05": "corrigir",
  "R-07": "bloqueia",
  "R-21": "bloqueia",
  "R-23": "corrigir",
};

const PADRAO = {
  erro: { mediaType: "application/problem+json", campos: ["type", "title", "status", "code"] },
  lista: { dados: ["data", "items"], limite: "limit", cursor: ["cursor", "pageToken"] },
};

const USO = "uso: node auditar-openapi.mjs <openapi.json> [--config <arquivo.json>] [--json]";

class ErroUso extends Error {}

function ehObjeto(valor) {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor);
}

function textoNaoVazio(valor) {
  return typeof valor === "string" && valor.trim() !== "";
}

function mediaTypeNormal(chave) {
  return String(chave).split(";")[0].trim().toLowerCase();
}

// ---------------------------------------------------------------------------------------------
// Leitura e resolucao de `$ref`

function lerJson(arquivo, papel) {
  let texto;
  try {
    texto = readFileSync(arquivo, "utf8");
  } catch (err) {
    throw new ErroUso(`${papel}: nao consegui ler ${arquivo} (${err.code || err.message})`);
  }
  try {
    return JSON.parse(texto.replace(/^﻿/, ""));
  } catch (err) {
    throw new ErroUso(`${papel}: ${arquivo} nao e JSON legivel (${err.message}); o auditor le so JSON, exporte o contrato em JSON`);
  }
}

function resolverPonteiro(raiz, ref) {
  if (!ref.startsWith("#")) {
    throw new ErroUso(`$ref externa nao e suportada (so referencia local "#/..."), sem rede e sem outro arquivo: ${ref}`);
  }
  if (ref === "#") return raiz;
  if (!ref.startsWith("#/")) throw new ErroUso(`$ref malformada: ${ref}`);
  let no = raiz;
  for (const bruto of ref.slice(2).split("/")) {
    let parte;
    try {
      parte = decodeURIComponent(bruto);
    } catch {
      throw new ErroUso(`$ref malformada: ${ref}`);
    }
    parte = parte.replace(/~1/g, "/").replace(/~0/g, "~");
    if (no === null || typeof no !== "object" || !Object.prototype.hasOwnProperty.call(no, parte)) {
      throw new ErroUso(`$ref nao resolve: ${ref}`);
    }
    no = no[parte];
  }
  return no;
}

// Segue a cadeia de `$ref` ate um no que nao e referencia. Cadeia que volta a si mesma nao tem destino.
function resolver(raiz, no) {
  const vistos = new Set();
  let atual = no;
  while (ehObjeto(atual) && typeof atual.$ref === "string") {
    if (vistos.has(atual.$ref)) throw new ErroUso(`$ref em ciclo, sem destino: ${atual.$ref}`);
    vistos.add(atual.$ref);
    atual = resolverPonteiro(raiz, atual.$ref);
  }
  return atual;
}

// Chaves cujo valor e um mapa de nomes escolhidos pela API: um nome `example` ali nao e a palavra-chave.
const MAPAS_DE_NOMES = new Set([
  "properties", "patternProperties", "$defs", "definitions", "schemas", "responses", "parameters", "headers",
  "content", "requestBodies", "securitySchemes", "links", "callbacks", "pathItems", "paths", "webhooks",
]);

// Confere todas as `$ref` do documento, usadas ou nao, antes de qualquer regra. O valor de `example` e de
// `examples` e dado, nao contrato: uma chave `$ref` ali nao aponta para nada.
function validarReferencias(raiz) {
  const pilha = [raiz];
  while (pilha.length > 0) {
    const no = pilha.pop();
    if (Array.isArray(no)) {
      // laco, nao `push(...no)`: o spread estoura a pilha de chamadas com array de centenas de milhares de itens
      for (const filho of no) pilha.push(filho);
    } else if (ehObjeto(no)) {
      if (typeof no.$ref === "string") resolver(raiz, no);
      for (const [chave, filho] of Object.entries(no)) {
        if (MAPAS_DE_NOMES.has(chave) && ehObjeto(filho) && typeof filho.$ref !== "string") {
          for (const item of Object.values(filho)) pilha.push(item);
        } else if (chave === "examples") {
          // mapa de Example Object (cada um pode ser `$ref`) ou, no schema, lista de valores
          if (ehObjeto(filho)) for (const exemplo of Object.values(filho)) resolver(raiz, exemplo);
        } else if (chave !== "example") {
          pilha.push(filho);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Leitura de schema com protecao de ciclo: `emPasso` guarda o caminho atual, entao recursao legitima
// (um no que aponta para si por uma propriedade) termina e o mesmo schema usado em dois ramos nao conta como ciclo.

function tipoInclui(schema, tipo) {
  return schema.type === tipo || (Array.isArray(schema.type) && schema.type.includes(tipo));
}

// Propriedades do schema, juntando allOf; em oneOf e anyOf, so as presentes em todos os ramos.
function propriedadesDe(ctx, schema, emPasso = new Set()) {
  const s = resolver(ctx.raiz, schema);
  const mapa = new Map();
  if (!ehObjeto(s) || emPasso.has(s)) return mapa;
  emPasso.add(s);
  try {
    if (ehObjeto(s.properties)) {
      for (const [nome, valor] of Object.entries(s.properties)) mapa.set(nome, valor);
    }
    if (Array.isArray(s.allOf)) {
      for (const ramo of s.allOf) {
        for (const [nome, valor] of propriedadesDe(ctx, ramo, emPasso)) {
          if (!mapa.has(nome)) mapa.set(nome, valor);
        }
      }
    }
    for (const chave of ["oneOf", "anyOf"]) {
      if (!Array.isArray(s[chave]) || s[chave].length === 0) continue;
      const ramos = s[chave].map((ramo) => propriedadesDe(ctx, ramo, emPasso));
      for (const [nome, valor] of ramos[0]) {
        if (ramos.every((mapaRamo) => mapaRamo.has(nome)) && !mapa.has(nome)) mapa.set(nome, valor);
      }
    }
  } finally {
    emPasso.delete(s);
  }
  return mapa;
}

// R-04: alternativas do schema de erro, cada uma um Map nome -> lista de schemas da propriedade. allOf entra no
// produto (todas as partes valem juntas); cada ramo de oneOf ou anyOf vira uma alternativa propria.
const TETO_ALTERNATIVAS = 1000;

function mesclarAlternativas(esquerda, direita) {
  const saida = [];
  for (const a of esquerda) {
    for (const b of direita) {
      const junta = new Map(a);
      for (const [nome, lista] of b) junta.set(nome, [...(junta.get(nome) || []), ...lista]);
      saida.push(junta);
      if (saida.length > TETO_ALTERNATIVAS) {
        throw new ErroUso(`schema de erro com mais de ${TETO_ALTERNATIVAS} combinacoes de oneOf/anyOf: auditoria nao conclusiva`);
      }
    }
  }
  return saida;
}

function alternativasDeErro(ctx, schema, emPasso = new Set()) {
  const s = resolver(ctx.raiz, schema);
  if (!ehObjeto(s) || emPasso.has(s)) return [new Map()];
  emPasso.add(s);
  try {
    const proprias = new Map();
    if (ehObjeto(s.properties)) {
      for (const [nome, valor] of Object.entries(s.properties)) proprias.set(nome, [valor]);
    }
    let alternativas = [proprias];
    if (Array.isArray(s.allOf)) {
      for (const ramo of s.allOf) alternativas = mesclarAlternativas(alternativas, alternativasDeErro(ctx, ramo, emPasso));
    }
    for (const chave of ["oneOf", "anyOf"]) {
      if (!Array.isArray(s[chave]) || s[chave].length === 0) continue;
      const ramos = s[chave].flatMap((ramo) => alternativasDeErro(ctx, ramo, emPasso));
      alternativas = mesclarAlternativas(alternativas, ramos);
    }
    return alternativas;
  } finally {
    emPasso.delete(s);
  }
}

// Propriedade `type` do erro presa a `about:blank`.
function ehAboutBlank(ctx, schemaDoType) {
  const t = resolver(ctx.raiz, schemaDoType);
  if (!ehObjeto(t)) return false;
  if (t.const === "about:blank") return true;
  if (Array.isArray(t.enum) && t.enum.length === 1 && t.enum[0] === "about:blank") return true;
  if (t.default === "about:blank" && Array.isArray(t.enum) && t.enum.includes("about:blank")) return true;
  return false;
}

// Array no schema ou em qualquer ramo de allOf, oneOf e anyOf (um ramo que pode ser o array ja conta como array).
function ehArray(ctx, schema, emPasso = new Set()) {
  const s = resolver(ctx.raiz, schema);
  if (!ehObjeto(s) || emPasso.has(s)) return false;
  if (tipoInclui(s, "array") || Object.hasOwn(s, "items")) return true;
  emPasso.add(s);
  try {
    return ["allOf", "oneOf", "anyOf"].some(
      (chave) => Array.isArray(s[chave]) && s[chave].some((ramo) => ehArray(ctx, ramo, emPasso)),
    );
  } finally {
    emPasso.delete(s);
  }
}

function ehObjetoSchema(ctx, schema, emPasso = new Set()) {
  const s = resolver(ctx.raiz, schema);
  if (!ehObjeto(s) || emPasso.has(s)) return false;
  if (tipoInclui(s, "object") || ehObjeto(s.properties)) return true;
  emPasso.add(s);
  try {
    return ["allOf", "oneOf", "anyOf"].some(
      (chave) => Array.isArray(s[chave]) && s[chave].some((ramo) => ehObjetoSchema(ctx, ramo, emPasso)),
    );
  } finally {
    emPasso.delete(s);
  }
}

// Schema fechado a campo desconhecido. Ciclo conta como fechado, para nao duplicar o achado.
function fechado(ctx, schema, emPasso = new Set()) {
  const s = resolver(ctx.raiz, schema);
  if (!ehObjeto(s)) return false;
  if (emPasso.has(s)) return true;
  if (s.additionalProperties === false || s.unevaluatedProperties === false) return true;
  emPasso.add(s);
  try {
    if (Array.isArray(s.allOf) && s.allOf.some((ramo) => fechado(ctx, ramo, emPasso))) return true;
    for (const chave of ["oneOf", "anyOf"]) {
      if (!Array.isArray(s[chave])) continue;
      const ramosDeObjeto = s[chave].filter((ramo) => ehObjetoSchema(ctx, ramo));
      if (ramosDeObjeto.length > 0 && ramosDeObjeto.every((ramo) => fechado(ctx, ramo, emPasso))) return true;
    }
    return false;
  } finally {
    emPasso.delete(s);
  }
}

// Em 3.1 o que esta ao lado de `$ref` tambem vale: o no e lido antes de seguir a referencia.
function maximoDe(ctx, s, emPasso = new Set()) {
  if (!ehObjeto(s) || emPasso.has(s)) return undefined;
  if (typeof s.maximum === "number") return s.maximum;
  // OpenAPI 3.1 (JSON Schema 2020-12): exclusiveMaximum e um numero e tambem limita; o booleano do 3.0 nao.
  if (typeof s.exclusiveMaximum === "number") return s.exclusiveMaximum;
  emPasso.add(s);
  try {
    const ramos = Array.isArray(s.allOf) ? [...s.allOf] : [];
    if (typeof s.$ref === "string") ramos.push(resolverPonteiro(ctx.raiz, s.$ref));
    for (const ramo of ramos) {
      const achado = maximoDe(ctx, ramo, emPasso);
      if (achado !== undefined) return achado;
    }
    return undefined;
  } finally {
    emPasso.delete(s);
  }
}

// ---------------------------------------------------------------------------------------------
// Operacoes

function listarOperacoes(raiz) {
  const operacoes = [];
  for (const [caminho, bruto] of Object.entries(raiz.paths)) {
    if (!caminho.startsWith("/")) continue;
    const item = resolver(raiz, bruto);
    if (!ehObjeto(item)) continue;
    for (const metodo of METODOS) {
      if (ehObjeto(item[metodo])) operacoes.push({ metodo: metodo.toUpperCase(), caminho, item, op: item[metodo] });
    }
  }
  return operacoes;
}

// Parametros do caminho valem para as operacoes; o da operacao com o mesmo nome e local vence.
function parametrosEfetivos(ctx, rota) {
  const mapa = new Map();
  for (const lista of [rota.item.parameters, rota.op.parameters]) {
    if (!Array.isArray(lista)) continue;
    for (const bruto of lista) {
      const p = resolver(ctx.raiz, bruto);
      if (ehObjeto(p) && typeof p.name === "string" && typeof p.in === "string") mapa.set(`${p.in}:${p.name}`, p);
    }
  }
  return [...mapa.values()];
}

function respostasDe(ctx, rota) {
  const mapa = new Map();
  if (!ehObjeto(rota.op.responses)) return mapa;
  for (const [codigo, bruta] of Object.entries(rota.op.responses)) {
    const resposta = resolver(ctx.raiz, bruta);
    if (ehObjeto(resposta)) mapa.set(String(codigo), resposta);
  }
  return mapa;
}

const ehRespostaDeErro = (codigo) => /^[45](\d\d|XX)$/i.test(codigo) || codigo === "default";
const ehResposta4xxOuDefault = (codigo) => /^4(\d\d|XX)$/i.test(codigo) || codigo === "default";

// ---------------------------------------------------------------------------------------------
// Regras: cada uma recebe o contexto e a rota e devolve a lista do que reprova: a mensagem (gravidade da regra) ou
// { mensagem, gravidade } quando o achado pesa menos.

function regraR01(ctx) {
  const versao = ctx.raiz.openapi;
  if (typeof versao === "string" && versao.startsWith("3.1.")) return [];
  return [`openapi ${typeof versao === "string" ? `"${versao}"` : "ausente"}: o contrato deve ser OpenAPI 3.1.x`];
}

function regraR02(ctx, rota) {
  const id = rota.op.operationId;
  if (!textoNaoVazio(id)) return ["operationId ausente"];
  const donos = ctx.donosDeOperationId.get(id) || [];
  if (donos.length > 1) {
    const outros = donos.filter((dono) => dono !== `${rota.metodo} ${rota.caminho}`);
    return [`operationId "${id}" repetido em ${outros.join(", ")}`];
  }
  return [];
}

function regraR03(ctx, rota) {
  const { description, summary } = rota.op;
  if (!textoNaoVazio(description)) return ["description ausente ou vazia: diga quando usar, o efeito, a permissao e o filtro implicito"];
  if (textoNaoVazio(summary) && description.trim() === summary.trim()) {
    return ["description igual ao summary: diga quando usar, o efeito, a permissao e o filtro implicito"];
  }
  return [];
}

function regraR04(ctx, rota) {
  const mensagens = [];
  const respostas = respostasDe(ctx, rota);
  if (![...respostas.keys()].some(ehResposta4xxOuDefault)) {
    mensagens.push("operacao sem nenhuma resposta 4xx nem default declarada");
  }
  const { mediaType, campos } = ctx.config.erro;
  for (const [codigo, resposta] of respostas) {
    if (!ehRespostaDeErro(codigo)) continue;
    const conteudo = resposta.content;
    if (!ehObjeto(conteudo) || Object.keys(conteudo).length === 0) {
      // resposta a HEAD nunca tem corpo; fora disso, o erro sai no formato da API
      if (rota.metodo !== "HEAD") mensagens.push(`resposta ${codigo} sem corpo declarado: o erro sai em ${mediaType}`);
      continue;
    }
    const chave = Object.keys(conteudo).find((k) => mediaTypeNormal(k) === mediaTypeNormal(mediaType));
    if (chave === undefined) {
      mensagens.push(`resposta ${codigo} sem o media type ${mediaType} (declara ${Object.keys(conteudo).join(", ")})`);
      continue;
    }
    const schema = ehObjeto(conteudo[chave]) ? conteudo[chave].schema : undefined;
    const alternativas = alternativasDeErro(ctx, schema);
    const ausentes = new Set();
    for (const presentes of alternativas) {
      const blank = (presentes.get("type") || []).some((t) => ehAboutBlank(ctx, t));
      const exigidos = blank ? campos.filter((campo) => campo !== "code") : campos;
      for (const campo of exigidos) if (!presentes.has(campo)) ausentes.add(campo);
    }
    const faltam = campos.filter((campo) => ausentes.has(campo));
    const onde = alternativas.length > 1 ? " (em ramo de oneOf/anyOf)" : "";
    if (faltam.length > 0) mensagens.push(`schema de erro da resposta ${codigo} sem os campos ${faltam.join(", ")}${onde}`);
  }
  return mensagens;
}

function regraR05(ctx, rota) {
  if (rota.metodo !== "POST") return [];
  const criada = respostasDe(ctx, rota).get("201");
  if (!criada) return [];
  const cabecalhos = ehObjeto(criada.headers) ? Object.keys(criada.headers) : [];
  if (cabecalhos.some((nome) => nome.toLowerCase() === "location")) return [];
  return ["POST com resposta 201 sem o cabecalho Location declarado"];
}

// Recurso unico: o ultimo segmento do caminho e um parametro inteiro (`/v1/orders/{orderId}`).
function ehRecursoUnico(caminho) {
  return /(^|\/)\{[^/{}]+\}$/.test(caminho.replace(/\/+$/, ""));
}

function regraR07(ctx, rota) {
  if (rota.metodo !== "GET") return [];
  const ok = respostasDe(ctx, rota).get("200");
  if (!ok || !ehObjeto(ok.content)) return [];
  const { dados, limite, cursor } = ctx.config.lista;
  const recursoUnico = ehRecursoUnico(rota.caminho);
  let arrayNoTopo = false;
  let ehLista = false;
  const outrosArrays = new Set(); // arrays de primeiro nivel fora de `lista.dados`
  for (const midia of Object.values(ok.content)) {
    const schema = ehObjeto(midia) ? midia.schema : undefined;
    if (schema === undefined) continue;
    if (ehArray(ctx, schema)) {
      arrayNoTopo = true;
      ehLista = true;
      continue;
    }
    // GET de recurso unico nao e candidato a lista pela propriedade de dados (um pedido com `items`);
    // array no topo, acima, bloqueia em qualquer GET.
    if (!recursoUnico) {
      const propriedades = propriedadesDe(ctx, schema);
      for (const [nome, valor] of propriedades) {
        if (!ehArray(ctx, valor)) continue;
        if (dados.includes(nome)) ehLista = true;
        else outrosArrays.add(nome);
      }
    }
  }
  const parametros = parametrosEfetivos(ctx, rota);
  const parametroLimite = parametros.find((p) => p.in === "query" && p.name === limite);
  if (!ehLista) {
    if (outrosArrays.size === 0 || parametroLimite) return [];
    const nomes = [...outrosArrays].join(", ");
    return [{ gravidade: "corrigir", mensagem: `resposta 200 traz array em ${nomes} e a rota nao tem ${limite}: se for lista, pagine e devolva em ${dados.join(" ou ")}` }];
  }

  const mensagens = [];
  if (arrayNoTopo) mensagens.push("resposta 200 e array no topo: devolva um objeto com a lista em uma propriedade de dados e o cursor");
  if (!parametroLimite) {
    mensagens.push(`lista sem parametro ${limite}`);
  } else if (maximoDe(ctx, parametroLimite.schema) === undefined) {
    mensagens.push(`parametro ${limite} sem maximum`);
  }
  if (!parametros.some((p) => p.in === "query" && cursor.includes(p.name))) {
    mensagens.push(`lista sem parametro de cursor (${cursor.join(" ou ")})`);
  }
  return mensagens;
}

function regraR21(ctx, rota) {
  const propria = Array.isArray(rota.op.security);
  const security = propria ? rota.op.security : ctx.raiz.security;
  if (!propria && !(Array.isArray(security) && security.length > 0)) {
    return ["operacao sem security propria nem global; rota publica declara security: [] na operacao"];
  }
  if (security.some((requisito) => ehObjeto(requisito) && Object.keys(requisito).length === 0)) {
    return ["security aceita pedido anonimo ({}); rota publica declara security: [] na operacao"];
  }
  return [];
}

function regraR23(ctx, rota) {
  const corpo = resolver(ctx.raiz, rota.op.requestBody);
  if (!ehObjeto(corpo) || !ehObjeto(corpo.content)) return [];
  const chave = Object.keys(corpo.content).find((k) => mediaTypeNormal(k) === "application/json");
  if (chave === undefined || !ehObjeto(corpo.content[chave])) return [];
  const schema = corpo.content[chave].schema;
  if (!ehObjetoSchema(ctx, schema) || fechado(ctx, schema)) return [];
  return ["corpo application/json aceita campo desconhecido: falta additionalProperties: false (em allOf, ou unevaluatedProperties: false)"];
}

const REGRAS = [
  ["R-01", regraR01],
  ["R-02", regraR02],
  ["R-03", regraR03],
  ["R-04", regraR04],
  ["R-05", regraR05],
  ["R-07", regraR07],
  ["R-21", regraR21],
  ["R-23", regraR23],
];

// ---------------------------------------------------------------------------------------------
// Configuracao

function listaDeTextos(valor, nome) {
  if (!Array.isArray(valor) || valor.length === 0 || !valor.every(textoNaoVazio)) {
    throw new ErroUso(`configuracao: ${nome} deve ser uma lista nao vazia de textos`);
  }
  return valor;
}

function exigirSoChaves(objeto, permitidas, onde) {
  for (const chave of Object.keys(objeto)) {
    if (!permitidas.includes(chave)) throw new ErroUso(`configuracao: chave desconhecida "${chave}" em ${onde}`);
  }
}

function carregarConfig(arquivo) {
  const config = {
    erro: { ...PADRAO.erro },
    lista: { ...PADRAO.lista },
    excecoes: [],
  };
  if (arquivo === null) return config;
  const lido = lerJson(arquivo, "configuracao");
  if (!ehObjeto(lido)) throw new ErroUso("configuracao: o arquivo deve conter um objeto JSON");
  exigirSoChaves(lido, ["erro", "lista", "excecoes"], "a raiz");

  if (lido.erro !== undefined) {
    if (!ehObjeto(lido.erro)) throw new ErroUso("configuracao: erro deve ser um objeto");
    exigirSoChaves(lido.erro, ["mediaType", "campos"], "erro");
    if (lido.erro.mediaType !== undefined) {
      if (!textoNaoVazio(lido.erro.mediaType)) throw new ErroUso("configuracao: erro.mediaType deve ser um texto nao vazio");
      config.erro.mediaType = lido.erro.mediaType;
    }
    if (lido.erro.campos !== undefined) config.erro.campos = listaDeTextos(lido.erro.campos, "erro.campos");
  }

  if (lido.lista !== undefined) {
    if (!ehObjeto(lido.lista)) throw new ErroUso("configuracao: lista deve ser um objeto");
    exigirSoChaves(lido.lista, ["dados", "limite", "cursor"], "lista");
    if (lido.lista.dados !== undefined) config.lista.dados = listaDeTextos(lido.lista.dados, "lista.dados");
    if (lido.lista.limite !== undefined) {
      if (!textoNaoVazio(lido.lista.limite)) throw new ErroUso("configuracao: lista.limite deve ser um texto nao vazio");
      config.lista.limite = lido.lista.limite;
    }
    if (lido.lista.cursor !== undefined) config.lista.cursor = listaDeTextos(lido.lista.cursor, "lista.cursor");
  }

  if (lido.excecoes !== undefined) {
    if (!Array.isArray(lido.excecoes)) throw new ErroUso("configuracao: excecoes deve ser uma lista");
    lido.excecoes.forEach((excecao, i) => {
      const nome = `excecao #${i + 1}`;
      if (!ehObjeto(excecao)) throw new ErroUso(`configuracao: ${nome} deve ser um objeto com regra, rota e motivo`);
      exigirSoChaves(excecao, ["regra", "rota", "motivo"], nome);
      const citacao = `(regra ${JSON.stringify(excecao.regra)}, rota ${JSON.stringify(excecao.rota)})`;
      if (!textoNaoVazio(excecao.regra) || !Object.hasOwn(GRAVIDADE, excecao.regra)) {
        throw new ErroUso(`configuracao: ${nome} com regra inexistente ${citacao}; regras: ${Object.keys(GRAVIDADE).join(", ")}`);
      }
      const partes = textoNaoVazio(excecao.rota) ? excecao.rota.trim().split(/\s+/) : [];
      if (partes.length !== 2 || !partes[1].startsWith("/")) {
        throw new ErroUso(`configuracao: ${nome} com rota fora do formato "METODO /caminho" ${citacao}`);
      }
      if (!textoNaoVazio(excecao.motivo)) {
        throw new ErroUso(`configuracao: ${nome} sem motivo ${citacao}; excecao exige o motivo por escrito`);
      }
      config.excecoes.push({ regra: excecao.regra, rota: `${partes[0].toUpperCase()} ${partes[1]}`, motivo: excecao.motivo.trim() });
    });
  }
  return config;
}

// ---------------------------------------------------------------------------------------------
// Auditoria

function auditarContrato(raiz, config) {
  if (!ehObjeto(raiz)) throw new ErroUso("contrato: o JSON deve ser um objeto OpenAPI");
  validarReferencias(raiz);
  if (!ehObjeto(raiz.paths)) throw new ErroUso("contrato sem rotas: paths ausente ou nao e um objeto");
  const operacoes = listarOperacoes(raiz);
  if (operacoes.length === 0) throw new ErroUso("contrato sem rotas: nenhuma operacao em paths; auditoria vazia nao vale");

  const existentes = new Set(operacoes.map((o) => `${o.metodo} ${o.caminho}`));
  for (const excecao of config.excecoes) {
    if (!existentes.has(excecao.rota)) {
      throw new ErroUso(`configuracao: excecao de ${excecao.regra} para rota que nao existe no contrato: ${excecao.rota}`);
    }
  }

  const donosDeOperationId = new Map();
  for (const rota of operacoes) {
    if (!textoNaoVazio(rota.op.operationId)) continue;
    const donos = donosDeOperationId.get(rota.op.operationId) || [];
    donos.push(`${rota.metodo} ${rota.caminho}`);
    donosDeOperationId.set(rota.op.operationId, donos);
  }
  const ctx = { raiz, config, donosDeOperationId };

  const achados = [];
  const usadas = new Set();
  for (const rota of operacoes) {
    const chaveRota = `${rota.metodo} ${rota.caminho}`;
    for (const [regra, conferir] of REGRAS) {
      for (const achado of conferir(ctx, rota)) {
        const { mensagem, gravidade = GRAVIDADE[regra] } = typeof achado === "string" ? { mensagem: achado } : achado;
        const excecao = config.excecoes.find((e) => e.regra === regra && e.rota === chaveRota);
        if (excecao) {
          usadas.add(excecao);
          continue;
        }
        achados.push({ regra, gravidade, metodo: rota.metodo, rota: rota.caminho, mensagem });
      }
    }
  }
  const excecoes = config.excecoes.filter((e) => usadas.has(e));
  const semUso = config.excecoes.filter((e) => !usadas.has(e));
  return { resultado: { rotas: operacoes.length, achados, excecoes }, semUso };
}

function contar(achados, gravidade) {
  return achados.filter((a) => a.gravidade === gravidade).length;
}

function relatorioTexto(resultado, semUso) {
  const linhas = resultado.achados.map((a) => `${a.gravidade} ${a.regra} ${a.metodo} ${a.rota}: ${a.mensagem}`);
  for (const e of resultado.excecoes) linhas.push(`excecao ${e.regra} ${e.rota}: ${e.motivo}`);
  for (const e of semUso) linhas.push(`excecao-sem-uso ${e.regra} ${e.rota}: ${e.motivo}`);
  linhas.push(
    `auditoria: ${resultado.rotas} rotas, ${contar(resultado.achados, "bloqueia")} bloqueia, ${contar(resultado.achados, "corrigir")} corrigir, ${resultado.excecoes.length} excecoes`,
  );
  return linhas.join("\n");
}

function lerArgumentos(argv) {
  const opcoes = { arquivo: null, config: null, json: false, ajuda: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") {
      opcoes.json = true;
    } else if (arg === "--help" || arg === "-h") {
      opcoes.ajuda = true;
    } else if (arg === "--config") {
      i += 1;
      if (i >= argv.length || argv[i].startsWith("--")) throw new ErroUso(`--config exige o caminho de um arquivo JSON\n${USO}`);
      opcoes.config = argv[i];
    } else if (arg.startsWith("--config=")) {
      opcoes.config = arg.slice("--config=".length);
      if (opcoes.config === "") throw new ErroUso(`--config exige o caminho de um arquivo JSON\n${USO}`);
    } else if (arg.startsWith("-")) {
      throw new ErroUso(`opcao desconhecida: ${arg}\n${USO}`);
    } else if (opcoes.arquivo === null) {
      opcoes.arquivo = arg;
    } else {
      throw new ErroUso(`mais de um arquivo de contrato: ${opcoes.arquivo} e ${arg}\n${USO}`);
    }
  }
  if (!opcoes.ajuda && opcoes.arquivo === null) throw new ErroUso(`falta o arquivo do contrato OpenAPI (JSON)\n${USO}`);
  return opcoes;
}

function main(argv) {
  const opcoes = lerArgumentos(argv);
  if (opcoes.ajuda) {
    process.stdout.write(`${USO}\n`);
    return 0;
  }
  const config = carregarConfig(opcoes.config);
  const raiz = lerJson(opcoes.arquivo, "contrato");
  const { resultado, semUso } = auditarContrato(raiz, config);
  const temBloqueio = contar(resultado.achados, "bloqueia") > 0;
  if (opcoes.json) {
    process.stdout.write(`${JSON.stringify(resultado, null, 2)}\n`);
  } else {
    process.stdout.write(`${relatorioTexto(resultado, semUso)}\n`);
  }
  return temBloqueio ? 1 : 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  const interno = !(err instanceof ErroUso);
  process.stderr.write(`erro: ${interno ? `falha interna do auditor (${err && err.message ? err.message : err})` : err.message}\n`);
  process.exitCode = 2;
}
