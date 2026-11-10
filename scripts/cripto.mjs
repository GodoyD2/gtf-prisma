// Cotação diária do bitcoin em reais, para carteira com cripto direto (fora da B3).
// Grava cache/cripto.json.
//
//   npm run cripto               acrescenta os dias que faltam à série existente
//   node scripts/cripto.mjs --completo   refaz a série inteira desde 2020
//
// Fontes, na ordem: Binance (par BTCBRL, candle diário em real, sem cadastro; o espelho
// data-api.binance.vision serve quando api.binance.com recusa), CoinGecko (preço diário em BRL,
// só o último ano no plano grátis) e o Mercado Bitcoin.
//
// O Mercado Bitcoin foi a fonte até 30/10/2026. Desde então a API dele responde HTTP 403 (página do
// Cloudflare, com qualquer User-Agent) e a tarefa noturna ficou avisando "bitcoin não atualizou"
// por dez dias. Ele fica por último: é o único que tem 2020 inteiro, e a Binance só cota BTCBRL
// desde 13/10/2020.
//
// ACRESCENTA, não reescreve: o histórico gravado é o que as carteiras já mostraram, e trocar de
// fonte não pode mexer em rentabilidade passada. Conferido em out/2026: o fechamento da Binance
// difere do Mercado Bitcoin em até 0,05% nos mesmos dias (o 30/10 gravado é a exceção, 1,1%, porque
// o MB foi lido uma hora depois da virada do dia).
//
// Só entram dias úteis: o resto do Prisma anda no calendário da B3, e um ponto de sábado viraria
// um dia a mais na série da carteira. O fechamento de sexta vale até segunda, como qualquer ativo.
// Candle ainda aberto não é fechamento e fica de fora.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'cache', 'cripto.json');
const INICIO = Date.UTC(2020, 0, 1);
const DIA = 86400000;
const COMPLETO = process.argv.includes('--completo');

async function json(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'prisma-gtf/0.1', Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const diaDe = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Binance: kline = [abertura, o, h, l, fechamento, v, fim do candle, ...], dia em UTC. */
async function binance(host, desde) {
  const pontos = [];
  for (let de = desde; de < Date.now();) {
    const lote = await json(`${host}/api/v3/klines?symbol=BTCBRL&interval=1d&startTime=${de}&limit=1000`);
    if (!Array.isArray(lote) || !lote.length) break;
    for (const k of lote) if (k[6] < Date.now()) pontos.push([diaDe(k[0]), Number(k[4])]);
    de = lote.at(-1)[0] + DIA;
    if (lote.length < 1000) break;
  }
  return pontos;
}

/**
 * CoinGecko: o ponto de 00:00 UTC do dia X é o preço na virada, ou seja o fechamento de X-1. O
 * último ponto da lista é o preço de agora e não cai na meia-noite, por isso sai.
 */
async function coingecko(desde) {
  const dias = Math.min(365, Math.ceil((Date.now() - desde) / DIA) + 2);
  const j = await json(`https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=brl&days=${dias}&interval=daily`);
  return (j.prices || []).filter(([t]) => t % DIA === 0).map(([t, c]) => [diaDe(t - DIA), Number(c)]);
}

async function mercadoBitcoin(desde) {
  const pontos = [];
  const agora = Math.floor(Date.now() / 1000);
  // Janelas de 300 dias: a API limita a quantidade de candles por pedido.
  for (let de = Math.floor(desde / 1000); de < agora; de += 300 * 86400) {
    const j = await json(`https://api.mercadobitcoin.net/api/v4/candles?symbol=BTC-BRL&resolution=1d&from=${de}&to=${Math.min(agora, de + 300 * 86400)}`);
    (j.t || []).forEach((t, i) => pontos.push([diaDe(t * 1000), Number(j.c[i])]));
  }
  return pontos;
}

const FONTES = [
  { nome: 'Binance · BTCBRL', buscar: (d) => binance('https://api.binance.com', d), desde: Date.UTC(2020, 9, 13) },
  { nome: 'Binance · BTCBRL', buscar: (d) => binance('https://data-api.binance.vision', d), desde: Date.UTC(2020, 9, 13) },
  { nome: 'CoinGecko · BRL', buscar: coingecko, desde: Date.now() - 364 * DIA },
  { nome: 'Mercado Bitcoin · BTC-BRL', buscar: mercadoBitcoin, desde: INICIO },
];

function lerAnterior() {
  try {
    const j = JSON.parse(fs.readFileSync(SAIDA, 'utf8'));
    return j.series?.BTC?.d?.length ? j : null;
  } catch { return null; }
}

async function principal() {
  const hoje = diaDe(Date.now());
  const anterior = COMPLETO ? null : lerAnterior();
  const serie = anterior?.series.BTC || { d: [], c: [] };
  const ultimo = serie.d.at(-1) || null;
  const desde = ultimo ? Date.parse(`${ultimo}T00:00:00Z`) + DIA : INICIO;
  const trechos = anterior?.trechos || (anterior ? [{ fonte: anterior.fonte, de: serie.d[0], ate: ultimo }] : []);

  let novos = null, usada = null;
  const recusas = [];
  for (const fonte of FONTES) {
    // Série vazia precisa de 2020 inteiro: fonte que não chega lá não serve para refazer.
    if (!ultimo && fonte.desde > INICIO + 7 * DIA) continue;
    if (desde < fonte.desde) continue;
    try {
      const pontos = await fonte.buscar(desde);
      novos = pontos.filter(([d, c]) => {
        const dia = new Date(`${d}T12:00:00Z`).getUTCDay();
        return dia !== 0 && dia !== 6 && Number.isFinite(c) && c > 0 && d < hoje && (!ultimo || d > ultimo);
      });
      usada = fonte.nome;
      break;
    } catch (e) {
      recusas.push(`${fonte.nome}: ${e.message}`);
    }
  }
  if (!usada) throw new Error(`nenhuma fonte respondeu (${recusas.join('; ')})`);
  if (recusas.length) console.log(`  recusaram antes: ${recusas.join('; ')}`);

  const mapa = new Map(novos);
  const dias = [...mapa.keys()].sort();
  const d = [...serie.d, ...dias];
  const c = [...serie.c, ...dias.map((x) => mapa.get(x))];
  if (!d.length) throw new Error('nenhum candle recebido');

  if (dias.length) {
    const ultimoTrecho = trechos.at(-1);
    if (ultimoTrecho?.fonte === usada) ultimoTrecho.ate = dias.at(-1);
    else trechos.push({ fonte: usada, de: dias[0], ate: dias.at(-1) });
  }
  console.log(`  BTC: ${dias.length} dias novos pela ${usada}; série de ${d[0]} a ${d.at(-1)}, último R$ ${c.at(-1)}`);

  const fonte = trechos.map((t) => `${t.fonte} (${t.de} a ${t.ate})`).join('; ');
  fs.writeFileSync(`${SAIDA}.tmp`, JSON.stringify({ geradoEm: new Date().toISOString(), fonte, trechos, series: { BTC: { d, c } } }));
  fs.renameSync(`${SAIDA}.tmp`, SAIDA);
}

principal().catch((e) => { console.error('\n  Falhou:', e.message, '\n'); process.exit(1); });
