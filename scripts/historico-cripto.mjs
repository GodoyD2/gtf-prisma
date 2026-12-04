// As dez maiores criptomoedas do site público (busca do topo e página #/cripto/<SÍMBOLO>), refeitas toda noite.
// Pedido do dono, 24/11/2026: "adicionar as principais criptos também pra conseguirmos pesquisar e ver gráfico.
// bota top 10 marketcap".
//
//   npm run historico:cripto
//
// Grava historico/cripto/lista.json (as dez, com o retrato do mercado da CoinGecko) e historico/cripto/<SÍMBOLO>.json
// (as velas diárias em dólares, um arquivo por moeda: `d` e `c`, e desde 24/11/2026 também `o`, `h`, `l` e `v`). A pasta sobe com o resto de historico/ (GERADOS_PASTAS
// do cotacoes-diarias.sh) e roda na tarefa da noite, ao lado dos mapas dos EUA.
//
// Regras:
// - A LISTA sai do valor de mercado da CoinGecko (/coins/markets), nunca escrita à mão: as dez maiores SEM
//   stablecoin (preço preso ao dólar não é cripto, é câmbio) e sem token de outro ativo (ouro, empréstimo
//   imobiliário, moeda embrulhada ou em staking), a regra que a faixa do topo do site já seguia. Stablecoin vem da
//   própria categoria da CoinGecko ("stablecoins"); os tokens de outro ativo, do conjunto FORA abaixo (a categoria
//   de ativos reais da CoinGecko não serve: tem Chainlink e Stellar). Lista com menos de dez, ou CoinGecko sem
//   resposta: fica a lista da noite anterior, com as séries refeitas.
// - A SÉRIE é a do Yahoo Finance (<SÍMBOLO>-USD, em dólares; a mais longa grátis: o bitcoin desde 2014). Código
//   que o Yahoo não conhece sai da busca dele (a Hyperliquid é HYPE32196-USD), e só vale código de cripto em
//   dólar com o preço de agora a menos de 8% do da CoinGecko: a busca devolve também ETFs tokenizados com o tipo
//   de cripto. O código achado fica guardado na lista e é o primeiro tentado na noite seguinte.
// - Fonte que falhou não troca a série: fica o arquivo da noite anterior. A Binance (par contra USDT) só entra
//   para moeda nova, sem arquivo, quando o Yahoo não responde, e com a mesma conferência (o XMRUSDT parou em
//   fevereiro de 2024, quando a Binance tirou o Monero).
// - Só dia fechado: a vela do dia UTC ainda aberto sai (o último ponto do Yahoo é o preço de agora).
// - O Yahoo vai pelo buscador do macOS (scripts/_yahoo-apple.mjs) desde 24/11/2026, quando passou a responder 429 ao
//   fetch do Node deste Mac, também no gráfico. CoinGecko e Binance continuam pelo Node.
//
// As contas são funções sem rede, testadas em tests/historico-cripto.test.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsonDoYahoo, caminhoDoYahoo } from './_yahoo-apple.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA = path.join(RAIZ, 'historico', 'cripto');
const DIA = 86400000;
// As 50 maiores desde 25/11/2026 (bloco 7 das melhorias; eram 10). CRIPTO_QUANTAS troca no ensaio.
const QUANTAS = Number(process.env.CRIPTO_QUANTAS) || 50;
const TOLERANCIA = 0.08; // preço da fonte da série contra o da CoinGecko, na mesma hora
const MIN_PONTOS = 30;

/** Tokens que representam outro ativo (os mesmos da faixa do topo, research/app.js, mais os de ouro). */
export const FORA = new Set(['steth', 'wsteth', 'wbtc', 'weth', 'weeth', 'cbbtc', 'figr_heloc', 'bsc-usd', 'buidl', 'leo', 'xaut', 'paxg', 'usdy', 'usyc']);
/** Stablecoins que a faixa já tirava, para a noite em que a categoria da CoinGecko não responder. */
const STABLE_CONHECIDAS = new Set(['usdt', 'usdc', 'usds', 'dai', 'usde', 'fdusd', 'tusd', 'pyusd', 'usd1', 'busd', 'usdtb', 'susde', 'rlusd', 'usdg']);

const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const diaUtc = (ms) => new Date(ms).toISOString().slice(0, 10);
const arred = (x) => Number(x.toPrecision(7));

/**
 * As dez da lista, em ordem de valor de mercado. `mercado`: a resposta do /coins/markets; `stable`: ids da categoria
 * stablecoins (Set, pode vir vazio). Devolve { dez, fora } (fora: as que ficaram de fora acima da décima, com o motivo).
 */
export function escolherDez(mercado, stable = new Set(), n = QUANTAS) {
  const ordenado = [...(mercado || [])].filter((c) => c && fin(c.market_cap) && c.market_cap > 0 && fin(c.current_price) && c.symbol && c.id)
    .sort((a, b) => b.market_cap - a.market_cap);
  const dez = []; const fora = [];
  for (const c of ordenado) {
    if (dez.length >= n) break;
    const s = String(c.symbol).toLowerCase();
    const motivo = stable.has(c.id) || STABLE_CONHECIDAS.has(s) || /^(usd|eur|brl)|(usd|eur|brl)$/.test(s) ? 'stablecoin'
      : FORA.has(s) || /^(wrapped|bridged|staked)/i.test(c.name || '') ? 'token de outro ativo' : null;
    if (motivo) { fora.push({ s: s.toUpperCase(), n: c.name, motivo }); continue; }
    // Símbolo repetido (dois tokens "ABC"): fica o de maior valor, que veio antes. O símbolo vira nome de arquivo.
    if (!/^[a-z0-9]{1,12}$/.test(s) || dez.some((x) => String(x.symbol).toLowerCase() === s)) continue;
    dez.push(c);
  }
  return { dez: dez.map((c, i) => ({ pos: i + 1, rankCg: c.market_cap_rank || null, id: c.id, s: String(c.symbol).toUpperCase(), n: c.name, img: /^https:\/\//.test(c.image || '') ? c.image : null, vm: c.market_cap, preco: c.current_price, d1: fin(c.price_change_percentage_24h) ? c.price_change_percentage_24h / 100 : null, vol: fin(c.total_volume) ? c.total_volume : null, em: c.last_updated || null })), fora };
}

/*
 * As velas (abertura, máxima, mínima e volume em dólares) vão junto do fechamento, alinhadas com `d`, para o gráfico
 * avançado da página da moeda (pedido do dono, 24/11/2026: "pq não tem gráfico de vela pras criptos?"). Valor que a
 * fonte não deu fica null, e quem lê usa o fechamento no lugar.
 */
const ouNulo = (x) => (fin(x) && x > 0 ? arred(x) : null);
function comVelas(d, porDia) {
  const x = d.map((k) => porDia.get(k));
  return { d, c: x.map((p) => arred(p.c)), o: x.map((p) => ouNulo(p.o)), h: x.map((p) => ouNulo(p.h)), l: x.map((p) => ouNulo(p.l)), v: x.map((p) => ouNulo(p.v)) };
}

/** Série do /v8/finance/chart do Yahoo: { d, c, o, h, l, v, preco, tipo, moeda }, só com os dias UTC já fechados. */
export function serieDoYahoo(j, agora = Date.now()) {
  const r = j?.chart?.result?.[0];
  if (!r) return null;
  const hoje = diaUtc(agora);
  const t = r.timestamp || []; const q = r.indicators?.quote?.[0] || {}; const fech = q.close || [];
  const porDia = new Map();
  t.forEach((s, i) => { const d = diaUtc(s * 1000); const c = fech[i]; if (d < hoje && fin(c) && c > 0) porDia.set(d, { c, o: q.open?.[i], h: q.high?.[i], l: q.low?.[i], v: q.volume?.[i] }); });
  return { ...comVelas([...porDia.keys()].sort(), porDia), preco: r.meta?.regularMarketPrice, tipo: r.meta?.instrumentType, moeda: r.meta?.currency, simbolo: r.meta?.symbol };
}

/** Velas diárias da Binance ([abertura, o, h, l, c, v, fim, volume em USDT, ...]): { d, c, o, h, l, v, preco }, preço = o fechamento da vela aberta. */
export function serieDaBinance(velas, agora = Date.now()) {
  const porDia = new Map(); let preco = null;
  for (const k of velas || []) {
    const c = Number(k[4]);
    if (!(c > 0)) continue;
    if (k[6] >= agora) { preco = c; continue; }
    porDia.set(diaUtc(k[0]), { c, o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), v: Number(k[7]) });
  }
  const d = [...porDia.keys()].sort();
  return { ...comVelas(d, porDia), preco: preco ?? (d.length ? porDia.get(d[d.length - 1]).c : null) };
}

/*
 * Corta a pré-história da série (pedido do dono, 04/12/2026: "corrige os buracos das outras criptos"). O Yahoo
 * guarda, antes do lançamento, preços de pré-venda ou de outro token com o mesmo código, em frações de centavo, e
 * emenda no preço de verdade depois de um buraco: o AVAX tinha 69 dias vazios em 2020, o WLD saltava 312 vezes em
 * 02/08/2023, a GRAM 1.254 vezes depois de 35 dias sem preço e a NIGHT ia e voltava de 0,000003 a 0,04 em dezembro
 * de 2025. A série começa no último ponto que vem depois de um buraco de mais de 3 dias ou de um salto de mais de 20
 * vezes, para cima ou para baixo, em um dia.
 */
export function semPreHistoria(serie) {
  if (!serie?.d?.length) return serie;
  const dia = (x) => Date.parse(`${x}T00:00:00Z`) / DIA;
  let k = 0;
  for (let i = 1; i < serie.d.length; i++) {
    const r = serie.c[i] / serie.c[i - 1];
    if (dia(serie.d[i]) - dia(serie.d[i - 1]) > 4 || !(r < 20 && r > 1 / 20)) k = i;
  }
  if (!k) return serie;
  const corta = (v) => (Array.isArray(v) && v.length === serie.d.length ? v.slice(k) : v);
  return Object.fromEntries(Object.entries(serie).map(([x, v]) => [x, corta(v)]));
}

/** A série é da moeda certa e está em dia? Devolve null (serve) ou o motivo da recusa. */
export function recusaDaSerie(serie, precoCg, agora = Date.now()) {
  if (!serie || serie.d.length < MIN_PONTOS) return `só ${serie?.d.length || 0} dias`;
  if (serie.d[serie.d.length - 1] < diaUtc(agora - 4 * DIA)) return `parou em ${serie.d[serie.d.length - 1]}`;
  if (!fin(serie.preco) || !fin(precoCg) || Math.abs(serie.preco / precoCg - 1) > TOLERANCIA) return `preço ${serie.preco} contra ${precoCg} da CoinGecko`;
  return null;
}

async function json(url, { tentativas = 3, espera = 20000, cab = {} } = {}) {
  let ultimo = 'sem resposta';
  for (let k = 0; k < tentativas; k++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json', ...cab }, signal: AbortSignal.timeout(45000) });
      if (r.status === 404) throw Object.assign(new Error('HTTP 404'), { definitivo: true });
      if (r.ok) return await r.json();
      ultimo = `HTTP ${r.status}`;
    } catch (e) {
      if (e.definitivo) throw e;
      ultimo = e.message;
    }
    if (k < tentativas - 1) await pausa(espera * (k + 1)); // 429 pede espera, não desistência
  }
  throw new Error(ultimo);
}

const CG = 'https://api.coingecko.com/api/v3';
async function mercadoDaCoinGecko() {
  return json(`${CG}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1&price_change_percentage=24h`, { espera: 30000 });
}
async function stablecoins() {
  const lista = await json(`${CG}/coins/markets?vs_currency=usd&category=stablecoins&order=market_cap_desc&per_page=250&page=1`, { espera: 30000 });
  return new Set((lista || []).map((c) => c.id));
}

async function yahooSerie(simbolo) {
  const url = (host) => `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?interval=1d&period1=0&period2=${Math.floor(Date.now() / 1000) + 86400}&includePrePost=false`;
  try {
    // Quatro tentativas alternando query1 e query2: o limite é por host.
    return serieDoYahoo(await jsonDoYahoo([url('query1'), url('query2')], { tentativas: 4, espera: 3000 }));
  } catch (e) {
    if (e.definitivo) return null;
    throw e;
  }
}
/** Códigos do Yahoo para a moeda: o guardado, <SÍMBOLO>-USD e os de cripto em dólar da busca pelo nome. */
async function candidatosYahoo(m, guardado) {
  const c = [guardado, `${m.s}-USD`].filter(Boolean);
  try {
    const j = await jsonDoYahoo(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(m.n)}&quotesCount=10&newsCount=0`, { tentativas: 2, espera: 5000 });
    for (const q of j?.quotes || []) if (q.quoteType === 'CRYPTOCURRENCY' && new RegExp(`^${m.s}\\d*-USD$`).test(q.symbol || '')) c.push(q.symbol);
  } catch { /* sem a busca, ficam os dois primeiros */ }
  return [...new Set(c)];
}
async function binanceSerie(s) {
  const velas = [];
  for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
    try {
      for (let de = Date.UTC(2017, 0, 1); de < Date.now();) {
        const lote = await json(`${host}/api/v3/klines?symbol=${s}USDT&interval=1d&startTime=${de}&limit=1000`, { tentativas: 2, espera: 3000 });
        if (!Array.isArray(lote) || !lote.length) break;
        velas.push(...lote);
        de = lote[lote.length - 1][0] + DIA;
        if (lote.length < 1000) break;
      }
      return serieDaBinance(velas);
    } catch { velas.length = 0; }
  }
  return null;
}

const lerJson = (arq) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } };
function gravar(arq, obj) {
  fs.writeFileSync(`${arq}.tmp`, JSON.stringify(obj));
  fs.renameSync(`${arq}.tmp`, arq);
}

async function principal() {
  fs.mkdirSync(PASTA, { recursive: true });
  const anterior = lerJson(path.join(PASTA, 'lista.json'));
  const guardadoDe = new Map((anterior?.criptos || []).map((x) => [x.id, x]));

  let dez = null; let fora = []; let mercadoEm = null; let avisoLista = null;
  try {
    const mercado = await mercadoDaCoinGecko();
    await pausa(8000); // o plano grátis da CoinGecko recusa (429) a quarta chamada em poucos segundos
    let stable = new Set();
    try { stable = await stablecoins(); } catch (e) { console.log(`  categoria stablecoins não veio (${e.message}): fica a regra do nome`); }
    ({ dez, fora } = escolherDez(mercado, stable));
    if (dez.length < QUANTAS) throw new Error(`só ${dez.length} na lista`);
    mercadoEm = dez.map((x) => x.em).filter(Boolean).sort().pop() || new Date().toISOString();
  } catch (e) {
    if (!anterior?.criptos?.length) throw new Error(`lista da CoinGecko não veio (${e.message}) e não há lista anterior`);
    avisoLista = `lista da CoinGecko não veio (${e.message}): fica a de ${anterior.mercadoEm}`;
    console.log(`  ${avisoLista}`);
    dez = anterior.criptos; fora = anterior.fora || []; mercadoEm = anterior.mercadoEm;
  }

  const saida = [];
  for (const m of dez) {
    const g = guardadoDe.get(m.id);
    const arq = path.join(PASTA, `${m.s}.json`);
    const antes = lerJson(arq);
    let serie = null; let fonte = null; let simbolo = null; const recusas = [];
    try {
      for (const cand of await candidatosYahoo(m, g?.simbolo)) {
        const s = await yahooSerie(cand);
        const motivo = s ? (s.tipo !== 'CRYPTOCURRENCY' || s.moeda !== 'USD' ? `${s.tipo} em ${s.moeda}` : recusaDaSerie(s, m.preco)) : 'não existe';
        if (!motivo) { serie = s; simbolo = cand; fonte = `Yahoo Finance · ${cand}`; break; }
        recusas.push(`${cand}: ${motivo}`);
        await pausa(400);
      }
    } catch (e) { recusas.push(`Yahoo: ${e.message}`); }
    if (!serie && antes?.d?.length) {
      console.log(`  ${m.s}: fica a série anterior (${antes.fonte}, até ${antes.d[antes.d.length - 1]}); ${recusas.join('; ')}`);
      saida.push({ ...m, fonte: antes.fonte, simbolo: antes.simbolo || g?.simbolo || null, de: antes.d[0], ate: antes.d[antes.d.length - 1], ult: antes.c[antes.c.length - 1], velha: true });
      continue;
    }
    if (!serie) {
      const b = await binanceSerie(m.s);
      const motivo = recusaDaSerie(b, m.preco);
      if (!motivo) { serie = b; simbolo = `${m.s}USDT`; fonte = `Binance · ${m.s}/USDT`; } else recusas.push(`Binance ${m.s}USDT: ${motivo}`);
    }
    if (!serie) {
      console.log(`  ${m.s}: SEM SÉRIE (${recusas.join('; ')})`);
      saida.push({ ...m, fonte: null, simbolo: null, de: null, ate: null, ult: null });
      continue;
    }
    serie = semPreHistoria(serie);
    gravar(arq, { s: m.s, id: m.id, n: m.n, fonte, simbolo, moeda: fonte.startsWith('Binance') ? 'USDT' : 'USD', geradoEm: new Date().toISOString(), d: serie.d, c: serie.c, o: serie.o, h: serie.h, l: serie.l, v: serie.v });
    saida.push({ ...m, fonte, simbolo, de: serie.d[0], ate: serie.d[serie.d.length - 1], ult: serie.c[serie.c.length - 1] });
    console.log(`  ${String(m.pos).padStart(2)} ${m.s.padEnd(5)} ${m.n.padEnd(14)} ${fonte.padEnd(32)} ${serie.d[0]} a ${serie.d[serie.d.length - 1]} (${serie.d.length} dias), último US$ ${serie.c[serie.c.length - 1]}${recusas.length ? ` · recusados: ${recusas.join('; ')}` : ''}`);
    await pausa(500);
  }

  const lista = {
    geradoEm: new Date().toISOString(),
    mercadoEm,
    fonteLista: 'CoinGecko',
    regra: 'As dez maiores por valor de mercado na CoinGecko, sem stablecoins e sem tokens de outro ativo',
    fora,
    criptos: saida,
  };
  gravar(path.join(PASTA, 'lista.json'), lista);
  // Moeda que saiu da lista sai da pasta: a página dela diz que não está entre as dez.
  const ficam = new Set(saida.map((x) => `${x.s}.json`).concat('lista.json'));
  for (const f of fs.readdirSync(PASTA)) if (f.endsWith('.json') && !ficam.has(f)) fs.rmSync(path.join(PASTA, f));
  const semSerie = saida.filter((x) => !x.ate).map((x) => x.s);
  console.log(`  lista: ${saida.map((x) => x.s).join(', ')}${fora.length ? ` (fora: ${fora.map((x) => `${x.s} ${x.motivo}`).join(', ')})` : ''} · Yahoo pelo ${caminhoDoYahoo()}`);
  if (avisoLista || semSerie.length) { console.error(`  aviso: ${[avisoLista, semSerie.length ? `sem série: ${semSerie.join(', ')}` : null].filter(Boolean).join('; ')}`); process.exitCode = 3; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((e) => { console.error('\n  Falhou:', e.message, '\n'); process.exit(1); });
}
