#!/usr/bin/env node
/*
 * Prêmio de ADR e de BDR do site público (historico/mercados/premios.json, página #/mercados/premios), desde 24/11/2026.
 * Pedido do dono: o prêmio (ou desconto) das ADRs brasileiras em Nova York contra a ação daqui (PBR, VALE, ITUB...) e
 * de cada BDR contra a ação lá fora.
 *
 * Conta, nos dois casos, no mesmo dia:  preço de lá x dólar / ações por recibo  contra  o preço daqui.
 * - ADR: prêmio = ADR x dólar / razão ÷ ação daqui - 1. Positivo: a ADR está mais cara que a ação daqui.
 * - BDR: prêmio = BDR ÷ (ação lá fora x dólar / paridade) - 1. Positivo: o BDR está mais caro que a ação lá fora.
 * - Dólar: o BRL=X do Yahoo do mesmo dia (historico/mercados/USDBRL.json, do site-mercados.mjs). Os fechamentos não são
 *   simultâneos (B3 às 17h ou 18h, Nova York às 18h de Brasília, o câmbio à meia-noite de Londres): um ou dois pontos de
 *   diferença num dia são horário, não oportunidade. Por isso a página mostra a mediana de 60 pregões ao lado.
 * - A RAZÃO da ADR é escrita à mão (RAZOES, do programa de cada uma) e CONFERIDA pelo preço: a mediana dos últimos 60
 *   pregões de ADR x dólar ÷ ação daqui tem de ficar a 15% da razão escrita; senão a ADR sai, com o motivo.
 * - A PARIDADE do BDR é a do cache/bdrs-sec.json (scripts/bdrs-sec.mjs, conferida lá pela cotação e pela B3).
 * - Preço daqui: historico/precos/ (ajustado por desdobramento, como o do Yahoo). Preço de lá dos BDRs:
 *   historico/velas-fora/. As ADRs são baixadas aqui, do Yahoo, uma por segundo.
 *
 * Ensaio: SITE_PREMIOS_SAIDA=<arquivo>. PRISMA_RAIZ_DADOS=<pasta> lê cache/ e historico/ de outra cópia do projeto.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsonDoYahoo } from './_yahoo-apple.mjs';
import { velasDoGrafico, decodificar } from './site-mercados.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SITE_PREMIOS_SAIDA ? path.resolve(process.env.SITE_PREMIOS_SAIDA) : path.join(RAIZ, 'historico', 'mercados', 'premios.json');
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

/* ADR -> ação daqui e quantas ações cada ADR representa (programa de cada uma; conferido pelo preço a cada rodada). */
export const RAZOES = [
  { adr: 'PBR', local: 'PETR3', razao: 2, n: 'Petrobras ON' },
  { adr: 'PBR-A', local: 'PETR4', razao: 2, n: 'Petrobras PN' },
  { adr: 'VALE', local: 'VALE3', razao: 1, n: 'Vale' },
  { adr: 'ITUB', local: 'ITUB4', razao: 1, n: 'Itaú Unibanco' },
  { adr: 'BBD', local: 'BBDC4', razao: 1, n: 'Bradesco PN' },
  { adr: 'BBDO', local: 'BBDC3', razao: 1, n: 'Bradesco ON' },
  { adr: 'ABEV', local: 'ABEV3', razao: 1, n: 'Ambev' },
  { adr: 'SBS', local: 'SBSP3', razao: 1, n: 'Sabesp' },
  { adr: 'EMBJ', local: 'EMBJ3', razao: 4, n: 'Embraer' },
  { adr: 'GGB', local: 'GGBR4', razao: 1, n: 'Gerdau' },
  { adr: 'SID', local: 'CSNA3', razao: 1, n: 'CSN' },
  { adr: 'CIG', local: 'CMIG4', razao: 1, n: 'Cemig' },
  { adr: 'UGP', local: 'UGPA3', razao: 1, n: 'Ultrapar' },
  { adr: 'BSBR', local: 'SANB11', razao: 1, n: 'Santander Brasil' },
  { adr: 'SUZ', local: 'SUZB3', razao: 1, n: 'Suzano' },
  { adr: 'TIMB', local: 'TIMS3', razao: 5, n: 'TIM' },
  { adr: 'VIV', local: 'VIVT3', razao: 2, n: 'Vivo' }, // 1,99 pela cotação em 24/11/2026, depois do desdobramento da VIVT3
  { adr: 'BAK', local: 'BRKM5', razao: 2, n: 'Braskem' },
  { adr: 'EBR', local: 'AXIA3', razao: 1, n: 'Axia (Eletrobras)' },
  { adr: 'BDORY', local: 'BBAS3', razao: 1, n: 'Banco do Brasil' },
];

const mediana = (xs) => { const a = xs.filter(fin).sort((x, y) => x - y); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const lerJson = (arq) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } };

/** A série longa de historico/precos (`{i, c}`) no calendário: Map data -> preço. */
export function mapaDoLongo(arq, datas) {
  const m = new Map();
  if (!arq || !Array.isArray(arq.c) || !Array.isArray(datas)) return m;
  arq.c.forEach((v, k) => { const d = datas[(arq.i || 0) + k]; if (d && fin(v) && v > 0) m.set(d, v); });
  return m;
}
/** Prêmio dia a dia nas datas em que as três séries têm preço: lá x dólar / razão ÷ daqui - 1 (ou o inverso no BDR). */
export function serieDoPremio({ la, dolar, daqui, razao, bdr = false }) {
  const out = [];
  for (const [d, p] of la) {
    const fx = dolar.get(d); const q = daqui.get(d);
    if (!fin(fx) || !fin(q) || !(q > 0) || !(p > 0)) continue;
    const justo = (p * fx) / razao;
    out.push([d, bdr ? q / justo - 1 : justo / q - 1]);
  }
  out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  // Dia com preço errado numa das pontas (a EMBJ saiu com -75% em 24/11/2026, o Yahoo com a ADR de outro dia): ponto a
  // mais de 25 pontos da mediana dos 21 dias em volta sai.
  return out.filter(([, v], k) => { const viz = out.slice(Math.max(0, k - 10), k + 11).map((x) => x[1]); return Math.abs(v - mediana(viz)) <= 0.25; });
}
/** Resumo de uma série de prêmio: último, mediana de 60 pregões e de um ano, e os últimos 260 pontos. */
export function resumoDoPremio(serie) {
  if (serie.length < 20) return null;
  const ult = serie[serie.length - 1];
  return { data: ult[0], premio: ult[1], med60: mediana(serie.slice(-60).map((x) => x[1])), med250: mediana(serie.slice(-250).map((x) => x[1])), serie: serie.slice(-260).map(([d, v]) => [d, Number(v.toFixed(5))]) };
}

async function main() {
  const cal = lerJson(path.join(DADOS, 'historico', 'precos', 'datas.json'));
  const datas = cal?.datas;
  if (!Array.isArray(datas)) throw new Error('sem historico/precos/datas.json');
  const usd = lerJson(path.join(RAIZ, 'historico', 'mercados', 'USDBRL.json')) || lerJson(path.join(DADOS, 'historico', 'mercados', 'USDBRL.json'));
  if (!usd) throw new Error('sem historico/mercados/USDBRL.json (rode o site:mercados antes)');
  const dolar = new Map(decodificar(usd).map((x) => [x.d, x.c]));
  const longo = (t) => mapaDoLongo(lerJson(path.join(DADOS, 'historico', 'precos', `${t}.json`)), datas);
  const p1 = Math.floor((Date.now() - 3 * 366 * 86400000) / 1000); const p2 = Math.floor(Date.now() / 1000);

  const adrs = []; const foraAdr = {};
  for (const a of RAZOES) {
    try {
      const j = await jsonDoYahoo(['query1', 'query2'].map((h) => `https://${h}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(a.adr)}?interval=1d&period1=${p1}&period2=${p2}`), { tentativas: 2, espera: 2500 });
      const la = new Map(velasDoGrafico(j).dias.map((x) => [x.d, x.c]));
      const daqui = longo(a.local);
      // Conferência da razão pelo preço: a razão implícita de 60 pregões tem de ficar a 15% da escrita.
      const implicita = mediana(serieDoPremio({ la, dolar, daqui, razao: 1 }).slice(-60).map(([, v]) => v + 1));
      if (!fin(implicita) || Math.abs(implicita / a.razao - 1) > 0.15) { foraAdr[a.adr] = fin(implicita) ? `razão pelo preço ${implicita.toFixed(2)} contra ${a.razao} escrita` : 'sem preço em comum'; continue; }
      const r = resumoDoPremio(serieDoPremio({ la, dolar, daqui, razao: a.razao }));
      if (r) adrs.push({ adr: a.adr, local: a.local, n: a.n, razao: a.razao, adrPreco: [...la.values()].at(-1), ...r });
    } catch (e) { foraAdr[a.adr] = e.definitivo ? 'o Yahoo não conhece o código' : `Yahoo: ${e.message}`; }
    await pausa(900);
  }

  const sec = lerJson(path.join(DADOS, 'cache', 'bdrs-sec.json'));
  const bdrs = []; const foraBdr = {};
  for (const b of Object.values(sec?.bdrs || {})) {
    const par = b.paridade?.valor; const us = b.tickerEua;
    if (!fin(par) || !us) continue;
    const vf = lerJson(path.join(DADOS, 'historico', 'velas-fora', `${us}.json`));
    if (!vf) { foraBdr[b.t] = 'sem as velas lá fora'; continue; }
    const la = new Map(decodificar(vf).map((x) => [x.d, x.c]));
    const r = resumoDoPremio(serieDoPremio({ la, dolar, daqui: longo(b.t), razao: par, bdr: true }));
    // BDR com prêmio mediano acima de 25% para qualquer lado é paridade velha ou série emendada errada: fica de fora.
    if (!r) { foraBdr[b.t] = 'menos de 20 pregões em comum'; continue; }
    if (Math.abs(r.med60) > 0.25) { foraBdr[b.t] = `prêmio mediano de ${(r.med60 * 100).toFixed(0)}%: paridade a conferir`; continue; }
    bdrs.push({ bdr: b.t, us, n: b.nome, paridade: par, ...r, serie: r.serie.slice(-130) });
  }
  if (!adrs.length && !bdrs.length) throw new Error('nenhum prêmio calculado; arquivo anterior mantido');
  adrs.sort((a, b) => b.premio - a.premio); bdrs.sort((a, b) => b.premio - a.premio);
  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  fs.writeFileSync(`${SAIDA}.parcial`, JSON.stringify({ geradoEm: new Date().toISOString(), adrs, bdrs, fora: { adrs: foraAdr, bdrs: foraBdr }, fonte: 'Yahoo Finance (ADRs e dólar BRL=X), B3 (ações e BDRs), Yahoo pelas velas lá fora (ação dos BDRs); paridade dos BDRs conferida pela B3 e pela cotação (bdrs-sec.mjs)' }));
  fs.renameSync(`${SAIDA}.parcial`, SAIDA);
  console.log(`prêmios: ${adrs.length} ADRs e ${bdrs.length} BDRs; fora: ${Object.keys(foraAdr).length} ADRs e ${Object.keys(foraBdr).length} BDRs`);
  if (Object.keys(foraAdr).length > RAZOES.length / 3) process.exitCode = 3;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(`site-premios: ${e.message}`); process.exit(1); });
}
