// ETFs de fora no site público (research/etf.js, grupos "BDRs de ETF" e "EUA"), refeitos toda noite. Pedidos do dono,
// 24/11/2026: "Sim, coloque" (os BDRs de ETF americano da B3) e "eu quero também os ETFs lá de fora em si, como QQQ,
// IVV.. ou ao menos os maiores".
//
//   npm run etfs:fora                           grava historico/etfs/fora.json e historico/etfs/eua/<TICKER>.json
//   ETFS_FORA_SAIDA=<pasta> npm run etfs:fora   ensaio: grava fora.json e eua/ nessa pasta (as rodadas do site sobem
//                                               historico/); os caches em cache/ são gravados igual (não vão ao ar)
//   ETFS_SEM_REDE=1                             só o que está guardado
//   ETFS_SEM_FILTRO=1                           ensaia a rodada com o filtro do Yahoo recusado (a lista pela cotação)
//   ETFS_EUA_N=60                               quantos dos maiores ETFs americanos (padrão 60)
//
// Arquivos à parte da lista dos ETFs da B3 (historico/etfs/lista.json, scripts/etfs-dados.mjs) de propósito: a pasta
// historico/ sobe a cada 30 minutos, antes do código, e a página velha lê a lista como se tudo fosse em reais e da B3.
//
// BDRS DE ETF: a linha `etf` do universo terminada em 39 (o código que a B3 dá ao BDR de ETF), com o giro de página do
// site (LIQUIDEZ_DO_SITE). Preço, giro, retornos e risco do universo, como os ETFs da B3; a série é a de sempre
// (historico/precos/). Fica de fora, com o motivo, o que tem salto de preço sem evento no histórico (`saltoSemEvento`).
// - O ETF lá fora de cada um NÃO é escrito à mão: o candidato vem pelo nome (o da B3 igual ao do Yahoo, sem as palavras
//   genéricas: "ISHARES BITCOIN TRUST" e "iShares Bitcoin Trust ETF"), da lista dos maiores ou da busca do Yahoo, e só
//   vale se o preço confirmar: o de lá vezes o dólar (PTAX do dia, cache/valor-mercado.json) sobre o do BDR é estável
//   nos últimos 60 pregões em comum (`ligacaoPelaParidade`). Não confirmou: a página sai sem a ligação.
// - Rendimentos: o complemento do emissor na B3 (GetListedSupplementCompany, o mesmo do bdrs-sec), em reais por BDR, já
//   sem o imposto retido lá fora, na unidade do BDR da data com (levado à escala de hoje por `escalaNaData`).
//   Guardado 7 dias (cache/etfs-bdr-proventos.json); as consultas dividem com as dos fundos (etfs-dados) o orçamento de
//   40 por noite na B3 (cache/etfs-b3-orcamento.json), e a primeira falha para as da rodada.
//
// ETFS AMERICANOS: os N maiores por patrimônio (o filtro do Yahoo Finance, todos os ETFs dos EUA ordenados por
// `fundnetassets`, que pede cookie e "crumb" do próprio Yahoo; com o User-Agent de Chrome inteiro ele responde 429),
// mais os que têm BDR confirmado na B3. Nome, patrimônio, taxa de administração e dividend yield (bruto) do Yahoo, como
// ele dá. O filtro é um POST e vai pelo Node; recusado (desde 24/11/2026 o Yahoo responde 429 ao crumb do Node), a lista
// guardada (cache/etfs-eua-lista.json) é refeita pela cotação de hoje, pelo buscador do macOS (`listaDaCotacao`), e
// sem as duas fica a anterior.
// - Velas diárias desde 2000 (gráfico do Yahoo, `velasDoYahoo`, `codificar` e `emendar` do historico-velas-fora.mjs),
//   em historico/etfs/eua/<TICKER>.json; a noite emenda as últimas semanas, e a cada 30 dias baixa tudo. Uma consulta
//   por segundo, e o primeiro 429 para as do Yahoo na rodada (o mesmo IP busca o exterior do fechamento das 18h20).
//   Gráfico e busca vão pelo buscador do macOS (scripts/_yahoo-apple.mjs): o Yahoo passou a responder 429 ao Node deste
//   Mac na tarde de 24/11/2026. O filtro dos maiores (POST com cookie e crumb) segue pelo Node; recusado, fica a lista
//   guardada.
//
// As contas são funções sem rede, testadas em tests/etfs-fora.test.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LIQUIDEZ_DO_SITE } from './_site-regras.mjs';
import { velasDoYahoo, codificar, decodificar, emendar } from './historico-velas-fora.mjs';
import { jsonDoYahoo, pedirPeloMacOS, caminhoDoYahoo } from './_yahoo-apple.mjs';
import { escalaNaData, diaSp, paraIso, paraNumero, somaDe12Meses, filaDeRendimentos, nomeDeExibicao, lerOrcamento, ORCAMENTO_B3 } from './etfs-dados.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const PASTA = process.env.ETFS_FORA_SAIDA ? path.resolve(process.env.ETFS_FORA_SAIDA) : path.join(RAIZ, 'historico', 'etfs');
const SAIDA = path.join(PASTA, 'fora.json');
const PASTA_EUA = path.join(PASTA, 'eua');
const CACHE_LISTA = path.join(CACHE, 'etfs-eua-lista.json');
const CACHE_PROV = path.join(CACHE, 'etfs-bdr-proventos.json');
const CACHE_BUSCA = path.join(CACHE, 'etfs-bdr-busca.json');
const SEM_REDE = process.env.ETFS_SEM_REDE === '1';
const SEM_FILTRO = process.env.ETFS_SEM_FILTRO === '1';
const N_EUA = Number(process.env.ETFS_EUA_N ?? 60);
const MAX_B3 = Number(process.env.ETFS_B3_MAX ?? 40);
const DESDE = '2000-01-01';
const COMPLETO_A_CADA = 30;
const JANELA_NOITE = 25;
const PAUSA_YAHOO = 1100;
const UA = 'Mozilla/5.0';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const rd = (x, c) => (fin(x) ? Number(x.toFixed(c)) : null);
const lerJson = (f, padrao = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return padrao; } };
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const DIA = 864e5;
const somarDias = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);
const horasDesde = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 36e5 : Infinity);
const gravar = (arq, obj) => { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(`${arq}.tmp`, JSON.stringify(obj)); fs.renameSync(`${arq}.tmp`, arq); };

/* ------------------------------------------------------------------ contas sem rede */

/**
 * Chave do nome de um ETF para casar o da B3 com o do Yahoo: sem acento, pontuação e as palavras genéricas
 * ("etf", "trust", "fund", "shares", "index"). "ISHARES 20 YEAR TREASURY BOND ETF" e "iShares 20+ Year Treasury
 * Bond ETF" dão a mesma; "ISHARES GOLD TRUST" e "SPDR Gold Shares" não.
 */
export const chaveDeEtf = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ')
  .replace(/\b(etf|trust|fund|shares|index|the)\b/g, ' ').replace(/\s+/g, ' ').trim();

/** Mediana de uma lista de números. */
export function mediana(xs) {
  const a = xs.filter(fin).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/**
 * Confirma que o BDR é do ETF lá fora pelo preço: em cada pregão em comum (BDR, ETF e PTAX do dia), o preço de lá
 * vezes o dólar sobre o do BDR (quantos BDRs fazem uma cota de lá). O mesmo ativo dá uma razão estável; outro ETF,
 * uma razão que anda. Vale com pelo menos 20 pregões em comum, e com a razão de cada um dos últimos 60 a no máximo
 * `tolerancia` (5%) da mediana deles. Devolve { ok, razao (mediana dos 10 últimos), n, desvio } ou o motivo.
 */
export function ligacaoPelaParidade(bdr, eua, ptax, { janela = 60, tolerancia = 0.05, minimo = 20 } = {}) {
  const comuns = [...bdr.keys()].filter((d) => fin(bdr.get(d)) && bdr.get(d) > 0 && fin(eua.get(d)) && eua.get(d) > 0 && fin(ptax.get(d)) && ptax.get(d) > 0)
    .sort().slice(-janela);
  if (comuns.length < minimo) return { ok: false, motivo: `${comuns.length} pregões em comum`, n: comuns.length };
  const razoes = comuns.map((d) => (eua.get(d) * ptax.get(d)) / bdr.get(d));
  const med = mediana(razoes);
  const desvio = Math.max(...razoes.map((r) => Math.abs(r / med - 1)));
  const razao = mediana(razoes.slice(-10));
  if (desvio > tolerancia) return { ok: false, motivo: `razão instável (${rd(desvio * 100, 1)}% da mediana)`, n: comuns.length, razao: rd(razao, 4), desvio: rd(desvio, 4) };
  return { ok: true, razao: rd(razao, 4), n: comuns.length, desvio: rd(desvio, 4) };
}

/**
 * Salto de preço sem evento: um pregão que move mais de `limite` (35%) a série ajustada (desdobramento que o histórico
 * não viu, ou preço errado). Devolve a data e a variação do maior, ou null.
 */
export function saltoSemEvento(c, d, limite = 0.35) {
  let pior = null;
  for (let k = 1; k < c.length; k++) {
    if (!fin(c[k]) || !fin(c[k - 1]) || !(c[k - 1] > 0)) continue;
    const v = c[k] / c[k - 1] - 1;
    if (Math.abs(v) > limite && (!pior || Math.abs(v) > Math.abs(pior.v))) pior = { d: d[k], v: rd(v, 4) };
  }
  return pior;
}

/** N meses de calendário antes, com o dia cortado no fim do mês (a régua do site, `menosMeses` do app.js). */
export function menosMeses(iso, meses) {
  let m = Number(iso.slice(5, 7)) - 1 - meses;
  const a = Number(iso.slice(0, 4)) + Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return `${a}-${String(m + 1).padStart(2, '0')}-${String(Math.min(Number(iso.slice(8, 10)), ultimo)).padStart(2, '0')}`;
}

/**
 * O resumo das velas que a lista precisa: último fechamento e data, variação do último pregão, retornos de 1 e 6
 * meses, no ano, 12 meses, 3 e 5 anos (pela régua do site: o último pregão até N meses antes), mínima e máxima de 52
 * semanas e volatilidade de 12 meses (desvio dos retornos diários, anualizado por 252). Só preço.
 */
export function resumoDasVelas(dias) {
  const n = dias.length;
  if (n < 2) return null;
  const ult = dias[n - 1];
  const antes = (iso) => { let k = -1; for (let j = 0; j < n && dias[j].d <= iso; j++) k = j; return k; };
  const ret = (k) => (k >= 0 && k < n - 1 && dias[k].c > 0 ? rd(ult.c / dias[k].c - 1, 6) : null);
  const ano = `${ult.d.slice(0, 4)}-01-01`;
  const kAno = dias.findIndex((x) => x.d >= ano);
  const corte52 = somarDias(ult.d, -365);
  const ult52 = dias.filter((x) => x.d > corte52);
  const corteVol = somarDias(ult.d, -365);
  const logs = [];
  for (let k = 1; k < n; k++) if (dias[k].d > corteVol && dias[k - 1].c > 0) logs.push(Math.log(dias[k].c / dias[k - 1].c));
  const media = logs.reduce((s, x) => s + x, 0) / (logs.length || 1);
  const vol = logs.length > 20 ? Math.sqrt(logs.reduce((s, x) => s + (x - media) ** 2, 0) / (logs.length - 1)) * Math.sqrt(252) : null;
  return {
    preco: ult.c, dataPreco: ult.d,
    ret: {
      d1: ret(n - 2), m1: ret(antes(menosMeses(ult.d, 1))), m6: ret(antes(menosMeses(ult.d, 6))), ytd: kAno > 0 ? ret(kAno - 1) : null,
      a1: ret(antes(menosMeses(ult.d, 12))), a3: ret(antes(menosMeses(ult.d, 36))), a5: ret(antes(menosMeses(ult.d, 60))),
    },
    risco: { min52: Math.min(...ult52.map((x) => x.l ?? x.c)), max52: Math.max(...ult52.map((x) => x.h ?? x.c)), vol1a: rd(vol, 4) },
  };
}

/** O ETF americano do filtro do Yahoo, só os campos que a página usa. */
export function enxutoDoYahoo(q) {
  const p = (x) => (fin(x) ? x : null);
  return {
    t: q.symbol, n: q.longName || q.shortName || q.symbol, bolsa: q.fullExchangeName || null, aum: p(q.netAssets),
    // O Yahoo dá a taxa e o yield em pontos percentuais (0,18 = 0,18% ao ano); aqui ficam em fração, como no resto do site.
    taxa: fin(q.netExpenseRatio) ? rd(q.netExpenseRatio / 100, 6) : null, yield: fin(q.yieldTTM ?? q.dividendYield) ? rd((q.yieldTTM ?? q.dividendYield) / 100, 6) : null,
    volume: p(q.averageDailyVolume3Month),
    desde: fin(q.firstTradeDateMilliseconds) ? new Date(q.firstTradeDateMilliseconds).toISOString().slice(0, 10) : null,
  };
}

/**
 * A lista guardada com os números de hoje, pela cotação do Yahoo (v7: os mesmos campos do filtro, e os mesmos valores
 * no mesmo dia, conferido em QQQ, IVV, VOO, IBIT e SCHD em 24/11/2026), na ordem do patrimônio de hoje. `lotes` é
 * [{ tickers, quotes }], com `quotes` nulo no lote que não veio, e esse lote fica com os números guardados (também o que
 * voltou com menos da metade: resposta pela metade não é bolsa fechando ETF). Quem falta num lote que veio saiu da
 * bolsa, ou deixou de ser ETF em dólar, e sai da lista; campo que veio vazio hoje fica com o guardado.
 */
export function listaDaCotacao(guardada, lotes, em = new Date().toISOString()) {
  const porTicker = new Map((guardada?.etfs || []).map((x) => [x.t, x]));
  const etfs = [];
  for (const { tickers, quotes } of lotes) {
    const hoje = new Map((quotes || []).filter((q) => q?.symbol && q.quoteType === 'ETF' && q.currency === 'USD').map((q) => [q.symbol, enxutoDoYahoo(q)]));
    if (hoje.size < tickers.length / 2) { for (const t of tickers) if (porTicker.has(t)) etfs.push(porTicker.get(t)); continue; }
    for (const t of tickers) {
      const h = hoje.get(t);
      if (h) etfs.push({ ...porTicker.get(t), ...Object.fromEntries(Object.entries(h).filter(([, v]) => v != null)) });
    }
  }
  const pl = (x) => (fin(x.aum) ? x.aum : -1);
  etfs.sort((a, b) => pl(b) - pl(a));
  return { em, filtroEm: guardada?.filtroEm || guardada?.em || null, total: guardada?.total ?? null, pelaCotacao: true, etfs };
}

/** Os N maiores por patrimônio, mais os ETFs com BDR confirmado (na ordem do patrimônio, os de fora da lista no fim). */
export function escolherEua(lista, n, comBdr = []) {
  const porTicker = new Map(lista.map((x) => [x.t, x]));
  const out = lista.slice(0, n).map((x) => ({ ...x, maiores: true }));
  const ja = new Set(out.map((x) => x.t));
  for (const b of comBdr) if (!ja.has(b.t)) { out.push({ ...(porTicker.get(b.t) || b), maiores: false }); ja.add(b.t); }
  return out;
}

/* ------------------------------------------------------------------ rede */

const limite = (e) => Object.assign(e, { limite: true });

/** Cookie e "crumb" do Yahoo: o filtro de ETFs pede os dois (o gráfico e a busca, não). */
async function sessaoYahoo() {
  const r = await fetch('https://fc.yahoo.com/', { headers: { 'User-Agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(20000) }).catch(() => null);
  const cookie = (r?.headers?.getSetCookie?.() || []).map((c) => c.split(';')[0]).filter(Boolean).join('; ');
  if (!cookie) throw new Error('o Yahoo não deu cookie');
  const c = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': UA, Cookie: cookie }, signal: AbortSignal.timeout(20000) });
  const crumb = (await c.text()).trim();
  if (c.status === 429) throw limite(new Error('Yahoo: 429 no crumb'));
  if (!c.ok || !crumb || crumb.length > 40 || /[<\s]/.test(crumb)) throw new Error(`Yahoo sem crumb (HTTP ${c.status})`);
  return { cookie, crumb };
}

/** Os ETFs dos EUA no filtro do Yahoo, do maior patrimônio para o menor (os `quantos` primeiros, 250 por pedido). */
async function listaDoYahoo(quantos) {
  const s = await sessaoYahoo();
  const etfs = []; let total = null;
  for (let offset = 0; offset < quantos; offset += 250) {
    await espera(PAUSA_YAHOO);
    const corpo = { size: Math.min(250, quantos - offset), offset, sortField: 'fundnetassets', sortType: 'DESC', quoteType: 'ETF', query: { operator: 'AND', operands: [{ operator: 'eq', operands: ['region', 'us'] }] }, userId: '', userIdType: 'guid' };
    const r = await fetch(`https://query1.finance.yahoo.com/v1/finance/screener?crumb=${encodeURIComponent(s.crumb)}&lang=en-US&region=US&formatted=false`, {
      method: 'POST', headers: { 'User-Agent': UA, Cookie: s.cookie, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(30000),
    });
    if (r.status === 429) throw limite(new Error('Yahoo: 429 no filtro'));
    if (!r.ok) throw new Error(`filtro do Yahoo: HTTP ${r.status}`);
    const res = (await r.json())?.finance?.result?.[0];
    total = res?.total ?? total;
    etfs.push(...(res?.quotes || []).filter((q) => q.symbol && q.quoteType === 'ETF' && q.currency === 'USD' && !String(q.symbol).includes('.')).map(enxutoDoYahoo));
  }
  if (etfs.length < Math.min(quantos, 50)) throw new Error(`filtro do Yahoo com ${etfs.length} ETFs`);
  const em = new Date().toISOString();
  return { em, filtroEm: em, total, etfs };
}

/** A lista guardada refeita pela cotação de hoje (GET com crumb, pelo buscador do macOS, numa chamada só), 100 por pedido. */
function listaPelaCotacao(guardada) {
  const tickers = (guardada?.etfs || []).map((x) => x.t);
  if (!tickers.length) throw new Error('sem lista guardada');
  const lotes = [];
  for (let i = 0; i < tickers.length; i += 100) lotes.push({ tickers: tickers.slice(i, i + 100) });
  const r = pedirPeloMacOS(lotes.map((l, k) => ({ nome: `cotacao-${k}`, url: `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${l.tickers.map(encodeURIComponent).join(',')}&formatted=false&lang=en-US&region=US&crumb={crumb}` })), { pausaMs: PAUSA_YAHOO, timeoutMs: 5 * 60e3 });
  let vieram = 0;
  lotes.forEach((l, k) => {
    const x = r.get(`cotacao-${k}`);
    try { l.quotes = x?.status === 200 && x.corpo ? JSON.parse(x.corpo)?.quoteResponse?.result || null : null; } catch { l.quotes = null; }
    if (l.quotes?.length) vieram += 1;
  });
  if (!vieram) throw new Error(`cotação do Yahoo sem resposta (HTTP ${[...r.values()].map((x) => x.status).join(', ')})`);
  return listaDaCotacao(guardada, lotes);
}

/*
 * O gráfico e a busca vão pelo buscador do macOS (scripts/_yahoo-apple.mjs, o da sessão das velas lá fora): desde a tarde
 * de 24/11/2026 o Yahoo responde 429 ao Node deste Mac também no gráfico, e as velas da noite ficariam paradas. Sem o
 * buscador (outra máquina), o módulo cai no fetch do Node. Um 429 que sobra depois das novas tentativas para a rodada.
 */
const doYahoo = async (caminho) => {
  try { return await jsonDoYahoo([`https://query1.finance.yahoo.com${caminho}`, `https://query2.finance.yahoo.com${caminho}`], { tentativas: 2, espera: 3000 }); } catch (e) {
    if (/429/.test(e.message)) throw limite(new Error(`Yahoo: ${e.message}`));
    throw e;
  }
};

/** ETFs americanos que a busca do Yahoo acha por um nome. */
async function buscaDoYahoo(q) {
  const j = await doYahoo(`/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0&listsCount=0&enableFuzzyQuery=false`);
  return (j?.quotes || []).filter((x) => x.quoteType === 'ETF' && x.symbol && !String(x.symbol).includes('.')).map((x) => ({ t: x.symbol, n: x.longname || x.shortname || x.symbol }));
}

/** Velas diárias do Yahoo a partir de `de`. */
async function velasDoYahooDesde(t, de) {
  const p1 = Math.floor(Date.parse(`${de}T00:00:00Z`) / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  return velasDoYahoo(await doYahoo(`/v8/finance/chart/${encodeURIComponent(t)}?interval=1d&period1=${p1}&period2=${p2}&includePrePost=false`));
}

/** Proventos pagos ao BDR na B3 (o complemento do emissor; a mesma consulta do bdrs-sec.mjs). */
async function proventosDoBdr(codigo) {
  const pedido = Buffer.from(JSON.stringify({ issuingCompany: codigo, language: 'pt-br' })).toString('base64');
  const r = await fetch(`https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetListedSupplementCompany/${pedido}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`B3 ${r.status}`);
  let j = await r.json();
  if (typeof j === 'string') j = JSON.parse(j);
  const x = Array.isArray(j) ? j[0] : j;
  const lista = (x?.cashDividends || []).map((p) => [paraIso(p.lastDatePrior), paraIso(p.paymentDate), paraNumero(p.rate), /AMORT|REST/i.test(p.label || '') ? 'restituicao' : 'rendimento', p.isinCode || p.assetIssued || null])
    .filter(([dc, , v]) => dc && fin(v) && v > 0);
  // Código que a B3 não conhece volta no mesmo formato, com um nome qualquer ("MARTINELLI" para ZZQX) e codeCVM "0".
  return { achou: Number(x?.codeCVM) > 0, lista };
}

/* ------------------------------------------------------------------ rodada */

async function main() {
  const avisos = [];
  const uni = lerJson(path.join(CACHE, 'universo.json'));
  if (!uni?.empresas) throw new Error('sem cache/universo.json');
  const cal = lerJson(path.join(RAIZ, 'historico', 'precos', 'datas.json'));
  const vm = lerJson(path.join(CACHE, 'valor-mercado.json'));
  const ptax = new Map((vm?.diario?.datas || []).map((d, i) => [d, vm.diario.usd?.[i]]).filter(([, v]) => fin(v) && v > 0));
  let yahooParado = SEM_REDE ? 'sem rede' : null;
  const pararYahoo = (e) => { if (e?.limite) yahooParado = e.message; };

  // 1. A lista dos maiores ETFs americanos. O filtro vai pelo Node (é um POST, e o buscador do macOS só faz GET); recusado,
  //    a lista guardada é refeita pela cotação de hoje, pelo buscador. Nenhum dos dois para o Yahoo da rodada: o crumb do
  //    Node leva 429 desde 24/11/2026 e as velas, que vão pelo buscador, ficariam paradas; o 429 delas as para sozinho.
  let lista = lerJson(CACHE_LISTA);
  if (!yahooParado && (SEM_FILTRO || horasDesde(lista?.em) > 20 || (lista?.etfs?.length || 0) < Math.max(N_EUA, 500) * 0.9 || lista?.etfs?.some((x) => x.taxa > 0.05))) {
    let recusa = SEM_FILTRO ? 'ETFS_SEM_FILTRO' : null;
    if (!recusa) {
      try { lista = await listaDoYahoo(Math.max(N_EUA, 500)); gravar(CACHE_LISTA, lista); console.log(`  filtro do Yahoo: ${lista.etfs.length} ETFs de ${lista.total} (os maiores por patrimônio)`); } catch (e) { recusa = e.message; }
    }
    if (recusa) {
      try {
        lista = listaPelaCotacao(lista); gravar(CACHE_LISTA, lista);
        console.log(`  filtro do Yahoo recusado (${recusa}): a lista do filtro de ${String(lista.filtroEm).slice(0, 10)} com os números de hoje, ${lista.etfs.length} ETFs, pela cotação no buscador do macOS`);
      } catch (e) {
        avisos.push(`lista dos ETFs americanos não veio (filtro: ${recusa}; cotação: ${e.message})${lista?.em ? `: fica a de ${lista.em.slice(0, 10)}` : ''}`);
      }
    }
    await espera(PAUSA_YAHOO);
  }
  const listaEua = lista?.etfs || [];
  const porChave = new Map(listaEua.map((x) => [chaveDeEtf(x.n), x]));

  // 2. Os BDRs de ETF da B3.
  const fora = {};
  const bdrs = [];
  for (const l of Object.values(uni.empresas)) {
    if (l.tipo !== 'etf' || !/3[1-9]$/.test(l.ticker) || l.sucedidaPor) continue;
    if (!((l.liquidez || 0) >= LIQUIDEZ_DO_SITE)) { fora[l.ticker] = `giro abaixo de R$ ${Math.round(LIQUIDEZ_DO_SITE / 1000)} mil por dia`; continue; }
    const arq = lerJson(path.join(RAIZ, 'historico', 'precos', `${l.ticker}.json`));
    const d = arq && cal?.datas ? arq.c.map((_, k) => cal.datas[arq.i + k]) : [];
    if (!arq || d.length < 2) { fora[l.ticker] = 'sem histórico de preço'; continue; }
    const salto = saltoSemEvento(arq.c.slice(-750), d.slice(-750));
    if (salto) { fora[l.ticker] = `salto de preço sem evento (${salto.d}, ${rd(salto.v * 100, 1)}%)`; continue; }
    bdrs.push({ l, arq, d });
  }

  // 3. O ETF lá fora de cada BDR: candidato pelo nome (lista dos maiores; sem ela, a busca do Yahoo), confirmado pelo preço.
  const busca = lerJson(CACHE_BUSCA, {});
  for (const b of bdrs) {
    const chave = chaveDeEtf(b.l.razao || b.l.nome);
    let cand = porChave.get(chave) || null;
    if (!cand && busca[b.l.ticker]?.t !== undefined && horasDesde(busca[b.l.ticker].em) < 24 * 30) cand = busca[b.l.ticker].t ? { t: busca[b.l.ticker].t, n: busca[b.l.ticker].n } : null;
    else if (!cand && !yahooParado) {
      try {
        const achados = await buscaDoYahoo(b.l.razao || b.l.nome);
        const igual = achados.find((x) => chaveDeEtf(x.n) === chave) || null;
        busca[b.l.ticker] = { em: new Date().toISOString(), t: igual?.t || null, n: igual?.n || null };
        cand = igual;
      } catch (e) { pararYahoo(e); }
      await espera(PAUSA_YAHOO);
    }
    b.cand = cand;
  }
  gravar(CACHE_BUSCA, busca);

  // 4. Velas dos ETFs americanos: os maiores e os candidatos dos BDRs.
  const alvos = escolherEua(listaEua, N_EUA, bdrs.filter((b) => b.cand).map((b) => b.cand));
  const velas = new Map();
  let baixados = 0;
  for (const e of alvos) {
    const arq = path.join(PASTA_EUA, `${e.t}.json`);
    const antes = lerJson(arq) || lerJson(path.join(RAIZ, 'historico', 'etfs', 'eua', `${e.t}.json`));
    let dias = antes ? decodificar(antes) : [];
    let meta = { nome: antes?.nome || null, moeda: antes?.moeda || 'USD', bolsa: antes?.bolsa || null };
    let completoEm = antes?.completoEm || null;
    if (!yahooParado) {
      try {
        const completo = !dias.length || horasDesde(completoEm) > 24 * COMPLETO_A_CADA;
        if (!completo) {
          const novo = await velasDoYahooDesde(e.t, somarDias(diaSp(), -JANELA_NOITE));
          const em = emendar(dias, novo.dias);
          if (em.refazer) { await espera(PAUSA_YAHOO); const tudo = await velasDoYahooDesde(e.t, DESDE); dias = tudo.dias; meta = tudo; completoEm = new Date().toISOString(); } else { dias = em.dias; meta = { ...meta, ...novo, dias: undefined }; }
        } else { const tudo = await velasDoYahooDesde(e.t, DESDE); dias = tudo.dias; meta = tudo; completoEm = new Date().toISOString(); }
        baixados += 1;
      } catch (err) { pararYahoo(err); if (!err.limite) avisos.push(`${e.t}: ${err.message}`); }
      await espera(PAUSA_YAHOO);
    }
    if (dias.length < 2) continue;
    if (meta.moeda && meta.moeda !== 'USD') { fora[e.t] = `cotado em ${meta.moeda}`; continue; }
    gravar(arq, codificar(dias, { t: e.t, nome: meta.nome || e.n, moeda: 'USD', bolsa: meta.bolsa || e.bolsa, geradoEm: new Date().toISOString(), completoEm }));
    velas.set(e.t, dias);
  }

  // 5. Ligação BDR -> ETF lá fora, pelo preço.
  for (const b of bdrs) {
    if (!b.cand) { b.motivo = 'sem ETF de mesmo nome no Yahoo'; continue; }
    const dias = velas.get(b.cand.t);
    if (!dias) { b.motivo = `sem as velas de ${b.cand.t}`; continue; }
    const lig = ligacaoPelaParidade(new Map(b.d.map((x, k) => [x, b.arq.c[k]])), new Map(dias.map((x) => [x.d, x.c])), ptax);
    if (lig.ok) { b.us = b.cand.t; b.paridade = lig.razao; } else b.motivo = `${b.cand.t}: ${lig.motivo}`;
  }

  // 6. Rendimentos dos BDRs na B3, poucos por rodada e no orçamento dividido com os fundos.
  const guardProv = lerJson(CACHE_PROV, {});
  const orc = lerOrcamento();
  const consultas = { feitas: 0, parou: null };
  if (!SEM_REDE && MAX_B3 - orc.usadas > 0) {
    const fila = filaDeRendimentos(bdrs.map((b) => ({ a: b.l.ticker.slice(0, 4), t: b.l.ticker, liq: b.l.liquidez })), guardProv).slice(0, MAX_B3 - orc.usadas);
    for (const e of fila) {
      try { guardProv[e.a] = { em: new Date().toISOString(), ...(await proventosDoBdr(e.a)) }; consultas.feitas += 1; } catch (err) { consultas.parou = `${e.t}: ${err.message}`; break; }
      await espera(2000);
    }
    gravar(CACHE_PROV, guardProv);
    gravar(ORCAMENTO_B3, { dia: orc.dia, usadas: orc.usadas + consultas.feitas });
  }
  const historico = bdrs.some((b) => guardProv[b.l.ticker.slice(0, 4)]?.lista?.length) ? lerJson(path.join(CACHE, 'historico-precos.json')) : null;

  // 7. O arquivo da página.
  const nomeEua = new Map(listaEua.map((x) => [x.t, x.n]));
  const bdrDe = new Map(bdrs.filter((b) => b.us).map((b) => [b.us, b.l.ticker]));
  const saidaBdrs = bdrs.map((b) => {
    const l = b.l; const a = l.ticker.slice(0, 4);
    const g = guardProv[a];
    const isins = new Set((g?.lista || []).map((x) => x[4]).filter(Boolean));
    // Emissor com mais de uma série na mesma lista mistura os pagamentos: fica sem rendimento.
    const confiavel = g && g.achou && isins.size <= 1;
    const serie = historico?.series?.[l.ticker];
    const lista = confiavel ? g.lista.map(([dc, pg, v, tp]) => [dc, pg, rd(v * escalaNaData(serie, historico?.datas, dc), 8), tp]) : [];
    const r = confiavel ? somaDe12Meses(lista, l.dataPreco || diaSp()) : null;
    const rk = l.risco || {};
    return {
      t: l.ticker, a, g: 'bdr', n: b.us ? nomeEua.get(b.us) || b.cand?.n || nomeDeExibicao(l.razao) : nomeDeExibicao(l.razao || l.nome), oficial: l.razao || null, pregao: l.nome,
      preco: l.preco, dataPreco: l.dataPreco, liq: Math.round(l.liquidez || 0), ret: l.retornos || null,
      risco: { vol1a: rd(rk.vol1a, 4), dd: rd(rk.drawdownAtual, 4), ddMax: rd(rk.drawdownMax5a, 4), min52: rk.min52 ?? null, max52: rk.max52 ?? null },
      desde: b.d[0] || null, us: b.us || null, paridade: b.paridade ?? null, semLigacao: b.us ? null : b.motivo || null,
      rend: confiavel ? { em: diaSp(Date.parse(g.em)), lista: lista.slice(0, 24), soma12m: r?.soma ?? 0, n12m: r?.n ?? 0 } : null,
    };
  }).sort((x, y) => y.liq - x.liq);
  const saidaEua = alvos.filter((e) => velas.has(e.t)).map((e) => {
    const res = resumoDasVelas(velas.get(e.t));
    return {
      t: e.t, g: 'eua', n: e.n, bolsa: e.bolsa, aum: e.aum ?? null, taxa: e.taxa ?? null, yield: e.yield ?? null, desde: e.desde || null, maiores: e.maiores,
      volUsd: fin(e.volume) && res ? Math.round(e.volume * res.preco) : null, bdr: bdrDe.get(e.t) || null, ...res,
    };
  });
  const saida = {
    geradoEm: new Date().toISOString(),
    listaEm: lista?.em || null,
    regraEua: `Os ${N_EUA} maiores ETFs americanos por patrimônio (filtro do Yahoo Finance, ${lista?.total ?? '?'} ETFs dos EUA), mais os que têm BDR na B3`,
    regraBdrs: `BDRs de ETF da B3 (código terminado em 39) com giro de R$ ${Math.round(LIQUIDEZ_DO_SITE / 1000)} mil por dia na média de dois meses`,
    ptax: [...ptax.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).pop() || null,
    bdrs: saidaBdrs,
    etfs: saidaEua,
    fora,
  };
  gravar(SAIDA, saida);

  // Velas de ETF que saiu da lista saem da pasta (a página dele diz que não está entre os maiores).
  const ficam = new Set(saidaEua.map((e) => `${e.t}.json`));
  if (fs.existsSync(PASTA_EUA)) for (const f of fs.readdirSync(PASTA_EUA)) if (f.endsWith('.json') && !ficam.has(f)) fs.unlinkSync(path.join(PASTA_EUA, f));

  console.log(`  ${saidaBdrs.length} BDRs de ETF (${saidaBdrs.filter((b) => b.us).length} ligados ao ETF lá fora) e ${saidaEua.length} ETFs americanos em ${path.relative(RAIZ, SAIDA)}`);
  const semLig = saidaBdrs.filter((b) => !b.us);
  if (semLig.length) console.log(`  BDRs sem a ligação: ${semLig.map((b) => `${b.t} (${b.semLigacao})`).join('; ')}`);
  for (const b of saidaBdrs.filter((x) => x.us)) console.log(`    ${b.t} -> ${b.us} (${b.paridade} BDRs por cota)`);
  const porMotivo = {};
  for (const [t, m] of Object.entries(fora)) (porMotivo[m] ||= []).push(t);
  for (const [m, ts] of Object.entries(porMotivo)) console.log(`  de fora, ${m}: ${ts.join(' ')}`);
  console.log(`  Yahoo: ${baixados} gráficos nesta rodada, pelo ${caminhoDoYahoo()}${yahooParado ? ` (parou: ${yahooParado})` : ''}`);
  console.log(`  B3: ${consultas.feitas} consultas de rendimento de BDR nesta rodada${consultas.parou ? ` (parou em ${consultas.parou})` : ''}; ${saidaBdrs.filter((b) => b.rend?.n12m).length} pagaram nos 12 meses`);
  for (const a of avisos) console.log(`  AVISO: ${a}`);
  return avisos.length || consultas.parou || (yahooParado && !SEM_REDE) ? 3 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().then((codigo) => process.exit(codigo)).catch((e) => { console.error(`  etfs-fora: ${e.message}`); process.exit(1); });
}
