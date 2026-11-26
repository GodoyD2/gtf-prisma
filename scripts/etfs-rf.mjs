#!/usr/bin/env node
/*
 * ETFs de renda fixa e FI-Infra do site (historico/etfs/rf.json e historico/etfs/rf/<TICKER>.json, grupos "Renda fixa" e
 * "FI-Infra" da página #/etf), desde 24/11/2026. Pedido do dono: incluir os ETFs de renda fixa e os FI-Infra, que não
 * estão no COTAHIST (a B3 publica renda fixa em arquivo separado; ver "ETF de renda fixa não está no COTAHIST" no
 * CLAUDE.md), com a série do Yahoo.
 *
 * - LISTA: as listas oficiais da B3 (ETF-RF e FI-INFRA) que o etfs-dados.mjs já guarda em cache/etfs-b3-listas.json.
 *   Nada escrito à mão: fundo novo na lista da B3 entra sozinho na noite seguinte.
 * - SÉRIE: gráfico diário do Yahoo, <CÓDIGO>11.SA, pelo buscador do macOS (scripts/_yahoo-apple.mjs), em reais, ajustado
 *   por desdobramento e não por rendimento (o FI-Infra distribui; o retorno da página é só do preço, e ela diz isso).
 * - ENTRA quem tem giro mediano de dois meses de R$ 200 mil por dia (a régua do site, LIQUIDEZ_DO_SITE), pelo volume em
 *   cotas do próprio Yahoo vezes o fechamento. Quem não passa fica em `fora`, com o motivo.
 * - Arquivo à parte da lista.json de propósito, como o fora.json: a página junta os três; sem este, fica o resto.
 *
 * Ensaio: ETFS_RF_SAIDA=<pasta>; ETFS_RF_SO=B5P2,IMAB limita. PRISMA_RAIZ_DADOS=<pasta> lê o cache de outra cópia.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsonDoYahoo, caminhoDoYahoo } from './_yahoo-apple.mjs';
import { LIQUIDEZ_DO_SITE } from './_site-regras.mjs';
import { nomeDeExibicao } from './etfs-dados.mjs';
import { velasDoGrafico, codificar } from './site-mercados.mjs';
import { resumoDasVelas } from './etfs-fora.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.ETFS_RF_SAIDA ? path.resolve(process.env.ETFS_RF_SAIDA) : path.join(RAIZ, 'historico', 'etfs');
const SO = new Set(String(process.env.ETFS_RF_SO || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean));
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
export const LISTAS = { 'ETF-RF': 'rf', 'FI-INFRA': 'infra' };

/** Mediana do giro financeiro (fechamento x volume) dos últimos `n` pregões com negócio. */
export function giroMediano(dias, n = 42) {
  const g = dias.slice(-n).map((x) => (fin(x.v) && fin(x.c) ? x.v * x.c : null)).filter((x) => fin(x) && x > 0).sort((a, b) => a - b);
  if (g.length < 10) return null;
  const m = Math.floor(g.length / 2);
  return g.length % 2 ? g[m] : (g[m - 1] + g[m]) / 2;
}

/*
 * O Yahoo tem buracos nestes fundos: o B5P211, o IMAB11 e o IRFM11 ficaram com o preço parado (71,25 no B5P211) de
 * meados de 2025 até 08/01/2026, com um dia solto no preço de verdade no meio, e a série saía com +61% em 12 meses. Um
 * fundo de renda fixa não anda 15% num pregão, e dez fechamentos idênticos em seguida é preço que não foi atualizado.
 * A série começa depois do último desses sinais; o arquivo diz desde quando (`cortadoEm`).
 */
export function cortarSerieRuim(dias, { salto = 0.15, parado = 10 } = {}) {
  let inicio = 0; let iguais = 1;
  for (let k = 1; k < dias.length; k++) {
    const r = dias[k - 1].c > 0 ? dias[k].c / dias[k - 1].c - 1 : 0;
    iguais = dias[k].c === dias[k - 1].c ? iguais + 1 : 1;
    if (Math.abs(r) > salto) inicio = k;
    if (iguais >= parado) inicio = k + 1;
  }
  return { dias: dias.slice(inicio), cortadoEm: inicio > 0 ? dias[Math.min(inicio, dias.length - 1)]?.d || null : null };
}

async function velas(t) {
  const p2 = Math.floor(Date.now() / 1000); const p1 = Math.floor(Date.parse('2010-01-01T00:00:00Z') / 1000);
  const j = await jsonDoYahoo(['query1', 'query2'].map((h) => `https://${h}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(`${t}.SA`)}?interval=1d&period1=${p1}&period2=${p2}&includePrePost=false`), { tentativas: 2, espera: 2500 });
  const r = velasDoGrafico(j);
  // O velasDoGrafico não guarda volume: ele vem do próprio JSON, pela data.
  const q = j?.chart?.result?.[0]; const ts = q?.timestamp || []; const vol = q?.indicators?.quote?.[0]?.volume || [];
  const fuso = q?.meta?.exchangeTimezoneName || 'America/Sao_Paulo';
  const porDia = new Map();
  ts.forEach((x, k) => { const d = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(x * 1000)); if (fin(vol[k])) porDia.set(d, vol[k]); });
  return r.dias.map((x) => ({ ...x, v: porDia.has(x.d) ? porDia.get(x.d) : null }));
}

async function main() {
  const listas = JSON.parse(fs.readFileSync(path.join(DADOS, 'cache', 'etfs-b3-listas.json'), 'utf8')).listas || {};
  const candidatos = [];
  for (const [lista, g] of Object.entries(LISTAS)) for (const x of listas[lista] || []) candidatos.push({ t: `${x.acronym}11`, a: x.acronym, g, oficial: x.fundName, pregao: x.tradingName });
  if (candidatos.length < 30) throw new Error(`listas da B3 com só ${candidatos.length} fundos: nada a fazer`);
  const etfs = []; const fora = {}; let falhas = 0;
  fs.mkdirSync(path.join(SAIDA, 'rf'), { recursive: true });
  for (const c of candidatos) {
    if (SO.size && !SO.has(c.a)) continue;
    let dias;
    try { dias = await velas(c.t); } catch (e) { fora[c.t] = e.definitivo ? 'sem série no Yahoo' : `Yahoo: ${e.message}`; if (!e.definitivo) falhas++; await pausa(900); continue; }
    await pausa(900);
    const corte = cortarSerieRuim(dias); dias = corte.dias;
    if (dias.length < 20) { fora[c.t] = corte.cortadoEm ? 'série do Yahoo com preço parado ou salto recente' : 'menos de 20 pregões no Yahoo'; continue; }
    const liq = giroMediano(dias);
    if (!fin(liq) || liq < LIQUIDEZ_DO_SITE) { fora[c.t] = `giro abaixo de R$ ${LIQUIDEZ_DO_SITE / 1000} mil por dia`; continue; }
    const r = resumoDasVelas(dias);
    if (!r) continue;
    const destino = path.join(SAIDA, 'rf', `${c.t}.json`);
    fs.writeFileSync(`${destino}.parcial`, JSON.stringify({ ...codificar(dias, { t: c.t, fonte: `Yahoo Finance · ${c.t}.SA`, moeda: 'BRL', cortadoEm: corte.cortadoEm }), v: dias.map((x) => x.v ?? null) }));
    fs.renameSync(`${destino}.parcial`, destino);
    etfs.push({ t: c.t, a: c.a, g: c.g, n: nomeDeExibicao(c.oficial), oficial: c.oficial, pregao: c.pregao, liq: Math.round(liq), desde: dias[0].d, cortadoEm: corte.cortadoEm, fonte: 'yahoo', ...r });
  }
  etfs.sort((a, b) => b.liq - a.liq);
  if (!etfs.length || (falhas > candidatos.length / 2)) throw new Error(`só ${etfs.length} com página e ${falhas} falhas no Yahoo: lista anterior mantida`);
  const destino = path.join(SAIDA, 'rf.json');
  fs.writeFileSync(`${destino}.parcial`, JSON.stringify({ geradoEm: new Date().toISOString(), regra: `Listas ETF-RF e FI-INFRA da B3, com giro mediano de dois meses de R$ ${LIQUIDEZ_DO_SITE / 1000} mil por dia ou mais; série do Yahoo Finance.`, caminho: caminhoDoYahoo(), etfs, fora }));
  fs.renameSync(`${destino}.parcial`, destino);
  console.log(`etfs-rf: ${etfs.filter((x) => x.g === 'rf').length} de renda fixa e ${etfs.filter((x) => x.g === 'infra').length} FI-Infra com página; ${Object.keys(fora).length} de fora${falhas ? `; ${falhas} falhas no Yahoo` : ''}`);
  if (falhas) process.exitCode = 3;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(`etfs-rf: ${e.message}`); process.exit(1); });
}
