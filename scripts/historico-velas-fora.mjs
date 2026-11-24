// Velas da ação lá fora de cada BDR, para o gráfico avançado do site (research/#/acao/<BDR>, botão "Gráfico
// avançado", chave entre o BDR e a ação). Pedido do dono em 23/11/2026: "a opção de ver o gráfico não só de todas
// as BDRs lá, mas também de suas respectivas stocks, no preço lá fora".
//
//   node scripts/historico-velas-fora.mjs             (npm run historico:velas-fora; tarefa da noite, depois do bdrs:sec)
//   node scripts/historico-velas-fora.mjs --renovar   baixa o histórico inteiro de todas
//
// Lista: os BDRs de cache/bdrs-sec.json (scripts/bdrs-sec.mjs) com o ticker lá fora (`tickerEua`), o mesmo campo
// que a página recebe como `us`. Um arquivo por ação em historico/velas-fora/<TICKER>.json (pasta pública do
// deploy), em dólares, na bolsa de lá.
//
// Fonte: gráfico diário do Yahoo (v8/finance/chart), o mesmo do Brent, do ouro e do S&P 500 da home. Abertura,
// máxima, mínima e fechamento de `indicators.quote`, que vêm ajustados por desdobramento e grupamento, como as
// velas do BDR; o `adjclose` desconta também os dividendos e não é usado. Volume em ações (em ADR, nas que
// negociam ADR), também na escala de hoje.
//
// O calendário de lá não é o da B3 (20/11/2026 foi feriado aqui e pregão lá): cada arquivo leva as próprias
// datas, a primeira inteira (`d0`) e as seguintes como dias desde a anterior (`dd`).
//
// A noite baixa só as últimas semanas e emenda: o trecho em comum tem de bater com o guardado (0,5%). Não bateu
// (desdobramento novo, que muda o passado inteiro, ou correção do Yahoo), baixa tudo de novo; tudo de novo
// também a cada 30 dias. O Yahoo devolve a vela do último pregão com o fechamento vazio por horas depois do fim
// (em 23/11/2026, ainda às 23h17 de Brasília): com o pregão encerrado, vale o preço final dele (regularMarketPrice);
// fora isso, linha com fechamento nulo é pulada, nunca vira zero.
//
// Conferência antes de gravar: o fechamento de lá vezes o dólar e dividido pela paridade tem de dar o fechamento
// do BDR, a 10%, na MEDIANA dos últimos 10 pregões em comum (velas do site e PTAX do dia, cache/valor-mercado.json);
// sem 3 dias em comum, o dia da PTAX do cache/bdrs-sec.json. Um dia só não serve: BDR de pouco negócio fica parado
// enquanto a ação anda lá fora (P1DD34 em 19/11/2026, 12,4%). O que ela pega é grosseiro (ticker trocado, ADR com
// outra razão, desdobramento que o Yahoo ainda não aplicou): não passou, fica o arquivo anterior e o caso vai para o
// relatório. Falhou o Yahoo, também fica o anterior. Relatório em cache/historico-velas-fora-relatorio.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { arredondar } from './historico-velas.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const SAIDA = process.env.VELAS_FORA_SAIDA ? path.resolve(process.env.VELAS_FORA_SAIDA) : path.join(RAIZ, 'historico', 'velas-fora');
const RELATORIO = process.env.VELAS_FORA_SAIDA ? path.join(SAIDA, 'relatorio.json') : path.join(CACHE, 'historico-velas-fora-relatorio.json');
const RENOVAR = process.argv.includes('--renovar');
const DESDE = '2000-01-01';
const COMPLETO_A_CADA = 30;   // dias entre duas baixas do histórico inteiro
const JANELA_NOITE = 25;      // dias corridos de sobreposição na baixa da noite
const TOLERANCIA_EMENDA = 0.005;
const TOLERANCIA_CONFERENCIA = 0.10;
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const DIA = 864e5;
const somarDias = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DIA);

/** Nome da bolsa pelo cadastro do Yahoo (exchangeName e fullExchangeName). */
export function bolsaDoYahoo(meta) {
  const curto = String(meta?.exchangeName || '').toUpperCase();
  const cheio = String(meta?.fullExchangeName || '');
  if (['NMS', 'NGM', 'NCM', 'NAS'].includes(curto) || /^nasdaq/i.test(cheio)) return 'Nasdaq';
  if (curto === 'NYQ' || /^nyse$/i.test(cheio)) return 'NYSE';
  if (curto === 'PCX' || /arca/i.test(cheio)) return 'NYSE Arca';
  if (curto === 'ASE' || /american/i.test(cheio)) return 'NYSE American';
  return cheio || curto || null;
}

/**
 * As velas diárias da resposta do Yahoo, em ordem e sem data repetida (o motor do gráfico recusa as duas
 * coisas). Fechamento nulo ou não positivo: a linha sai. Abertura, máxima ou mínima faltando: o fechamento.
 * Com o pregão de lá aberto (rodada feita à mão de dia), a vela do dia traz o preço do momento no lugar do
 * fechamento: ela também sai, e entra na rodada da noite.
 */
export function velasDoYahoo(json, agora = Date.now() / 1000) {
  const r = json?.chart?.result?.[0];
  const ts = r?.timestamp || [];
  const q = r?.indicators?.quote?.[0] || {};
  const reg = r?.meta?.currentTradingPeriod?.regular;
  const aberto = fin(reg?.start) && fin(reg?.end) && agora >= reg.start && agora < reg.end;
  // A vela do último pregão chega com o fechamento vazio por horas: em 23/11/2026 ainda estava vazia às 23h17 de
  // Brasília, cinco horas depois do pregão, e a rodada que publica nos dias normais é a das 21h30. Com o pregão
  // encerrado (o preço de lá do mesmo pregão e parado há 20 minutos), o fechamento é o regularMarketPrice; se ele
  // divergir do oficial, a emenda da noite seguinte (0,5%) baixa tudo de novo.
  const m = r?.meta || {};
  const ultimo = ts.length - 1;
  const precoDoFim = !aberto && ultimo >= 0 && fin(m.regularMarketPrice) && m.regularMarketPrice > 0 && fin(m.regularMarketTime)
    && m.regularMarketTime >= ts[ultimo] && agora - m.regularMarketTime >= 1200 ? m.regularMarketPrice : null;
  const porData = new Map();
  for (let k = 0; k < ts.length; k++) {
    let c = q.close?.[k];
    if ((!fin(c) || !(c > 0)) && k === ultimo && precoDoFim) c = precoDoFim;
    if (!fin(c) || !(c > 0)) continue;
    if (aberto && ts[k] >= reg.start) continue;
    const d = new Date(ts[k] * 1000).toISOString().slice(0, 10);
    if (d < DESDE) continue;
    const ok = (x) => (fin(x) && x > 0 ? x : c);
    const o = ok(q.open?.[k]);
    const h = Math.max(ok(q.high?.[k]), o, c); const l = Math.min(ok(q.low?.[k]), o, c);
    const v = fin(q.volume?.[k]) && q.volume[k] >= 0 ? Math.round(q.volume[k]) : null;
    porData.set(d, { d, o: arredondar(o), h: arredondar(h), l: arredondar(l), c: arredondar(c), v });
  }
  const dias = [...porData.values()].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  const meta = r?.meta || {};
  return { dias, moeda: meta.currency || null, bolsa: bolsaDoYahoo(meta), nome: meta.longName || meta.shortName || null };
}

/** O arquivo da pasta: datas como a primeira mais a diferença em dias de cada uma para a anterior. */
export function codificar(dias, cab) {
  const out = { ...cab, ate: dias.at(-1)?.d || null, d0: dias[0]?.d || null, dd: [], o: [], h: [], l: [], c: [], v: [] };
  let ant = null;
  for (const x of dias) {
    out.dd.push(ant ? diasEntre(ant, x.d) : 0); ant = x.d;
    out.o.push(x.o); out.h.push(x.h); out.l.push(x.l); out.c.push(x.c); out.v.push(x.v ?? null);
  }
  return out;
}

/** O inverso de codificar (o navegador faz a mesma conta em research/grafico-avancado.js, velasForaDoArquivo). */
export function decodificar(arq) {
  if (!arq || !arq.d0 || !Array.isArray(arq.dd) || !Array.isArray(arq.c)) return [];
  const dias = [];
  let d = arq.d0;
  for (let k = 0; k < arq.c.length; k++) {
    if (k) d = somarDias(d, arq.dd[k]);
    dias.push({ d, o: arq.o[k], h: arq.h[k], l: arq.l[k], c: arq.c[k], v: arq.v?.[k] ?? null });
  }
  return dias;
}

/**
 * Emenda a baixa da noite no que estava guardado. O trecho em comum tem de bater no fechamento: quando não
 * bate, o passado mudou (desdobramento, correção) e a resposta é `refazer`, nunca misturar escalas.
 */
export function emendar(guardados, novos, tolerancia = TOLERANCIA_EMENDA) {
  if (!novos.length) return { dias: guardados, refazer: false, novos: 0 };
  const inicio = novos[0].d;
  const comuns = new Map(novos.map((x) => [x.d, x]));
  let comparados = 0;
  for (const g of guardados) {
    if (g.d < inicio) continue;
    const n = comuns.get(g.d);
    if (!n) continue;
    comparados++;
    if (Math.abs(n.c / g.c - 1) > tolerancia) return { dias: guardados, refazer: true, motivo: `fechamento de ${g.d}: ${g.c} guardado, ${n.c} agora` };
  }
  // Sem nenhum dia em comum não há como saber se a escala é a mesma.
  if (!comparados && guardados.length && guardados.at(-1).d >= inicio) return { dias: guardados, refazer: true, motivo: 'nenhum dia em comum para conferir' };
  if (!comparados && guardados.length && diasEntre(guardados.at(-1).d, inicio) > 7) return { dias: guardados, refazer: true, motivo: 'buraco entre o guardado e o novo' };
  const dias = [...guardados.filter((x) => x.d < inicio), ...novos];
  const ultimoAntes = guardados.at(-1)?.d || '';
  return { dias, refazer: false, novos: novos.filter((x) => x.d > ultimoAntes).length };
}

/**
 * Fechamento de lá vezes o dólar, dividido pela paridade, contra o do BDR no mesmo dia (ou no último pregão de lá
 * até ele). Devolve o desvio, ou null sem dado para conferir.
 */
export function conferir(dias, bdr) {
  if (!dias.length || !bdr?.data || !fin(bdr.preco) || !fin(bdr.dolar) || !fin(bdr.paridade) || !(bdr.paridade > 0)) return null;
  let x = null;
  for (let k = dias.length - 1; k >= 0; k--) if (dias[k].d <= bdr.data) { x = dias[k]; break; }
  if (!x || diasEntre(x.d, bdr.data) > 5) return null;
  const implicito = (x.c * bdr.dolar) / bdr.paridade;
  return { data: bdr.data, dataLaFora: x.d, laFora: x.c, implicito: Math.round(implicito * 100) / 100, precoBdr: bdr.preco, desvio: Math.round((implicito / bdr.preco - 1) * 1e4) / 1e4 };
}

/**
 * A conferência pelos últimos pregões em comum (até n): a mediana dos desvios, com a PTAX de cada dia. Um dia de
 * BDR parado enquanto a ação anda lá fora não derruba a conferência: em 19/11/2026 a PDD subiu 11% no resultado e
 * o P1DD34 fechou no preço da véspera (12,4% de desvio naquele dia), e só alcançou no pregão seguinte. Ticker ou
 * paridade errados desviam todos os dias. Com menos de 3 dias em comum, null (vale a conferência de um dia).
 */
export function conferirJanela(dias, serieBdr, ptax, paridade, n = 10) {
  if (!dias?.length || !serieBdr?.size || !ptax?.size || !fin(paridade) || !(paridade > 0)) return null;
  const fora = new Map(dias.map((x) => [x.d, x.c]));
  const desvios = [];
  for (const d of [...serieBdr.keys()].sort().reverse()) {
    const b = serieBdr.get(d); const u = fora.get(d); const p = ptax.get(d);
    if (!fin(b) || !(b > 0) || !fin(u) || !fin(p) || !(p > 0)) continue;
    desvios.push({ d, x: (u * p) / paridade / b - 1 });
    if (desvios.length >= n) break;
  }
  if (desvios.length < 3) return null;
  const ord = desvios.map((y) => y.x).sort((a, b) => a - b);
  const meio = ord.length >> 1;
  const med = ord.length % 2 ? ord[meio] : (ord[meio - 1] + ord[meio]) / 2;
  const maior = desvios.reduce((m, y) => (Math.abs(y.x) > Math.abs(m.x) ? y : m));
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  return { de: desvios.at(-1).d, ate: desvios[0].d, dias: desvios.length, desvio: r4(med), maiorDia: maior.d, maiorDesvio: r4(maior.x) };
}

/** Os últimos pregões do BDR nas velas do site (data -> fechamento, na escala de hoje). */
export function serieDoBdr(velas, datas, n = 15) {
  const out = new Map();
  if (!velas || !Array.isArray(velas.c) || !fin(velas.i) || !Array.isArray(datas)) return out;
  for (let k = velas.c.length - 1; k >= 0 && out.size < n; k--) {
    const c = velas.c[k]; const d = datas[velas.i + k];
    if (fin(c) && c > 0 && d) out.set(d, c);
  }
  return out;
}

/**
 * O fechamento do BDR para a conferência: o das velas do site (historico/velas/<BDR>.json, na escala de hoje,
 * como as de lá) no dia da PTAX ou até três pregões antes; sem o arquivo, o preço guardado pelo bdrs:sec.
 */
export function fechamentoDoBdr(velas, datas, dia, guardado) {
  const k = Array.isArray(datas) ? datas.lastIndexOf(dia) : -1;
  if (velas && Array.isArray(velas.c) && fin(velas.i) && k >= 0) {
    for (let j = k; j >= Math.max(0, k - 3); j--) {
      const c = velas.c[j - velas.i];
      if (fin(c) && c > 0) return { data: datas[j], preco: c };
    }
  }
  if (fin(guardado?.bdr) && guardado?.data) return { data: guardado.data, preco: guardado.bdr };
  return null;
}

async function yahoo(ticker, de) {
  const p1 = Math.floor(Date.parse(`${de}T00:00:00Z`) / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  let ultimo = 'sem resposta';
  for (let k = 0; k < 6; k++) {
    const host = k % 2 ? 'query2' : 'query1';
    try {
      const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&period1=${p1}&period2=${p2}&includePrePost=false`, {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(45000),
      });
      if (r.status === 404) throw Object.assign(new Error('HTTP 404 (o Yahoo não conhece o ticker)'), { definitivo: true });
      if (r.ok) {
        const j = await r.json();
        if (j?.chart?.error) throw new Error(`Yahoo: ${j.chart.error.description || j.chart.error.code}`);
        return velasDoYahoo(j);
      }
      ultimo = `HTTP ${r.status}`;
    } catch (e) {
      if (e.definitivo) throw e;
      ultimo = e.message;
    }
    await pausa(3000 * (k + 1)); // 429 pede espera, não desistência; o limite é por host, e os dois se alternam
  }
  throw new Error(ultimo);
}

function lerGuardado(arquivo) {
  try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return null; }
}

async function principal() {
  const t0 = Date.now();
  const hoje = new Date().toISOString().slice(0, 10);
  const sec = JSON.parse(fs.readFileSync(path.join(CACHE, 'bdrs-sec.json'), 'utf8'));
  const dolar = sec.dolar?.hoje || [];
  const datasB3 = lerGuardado(path.join(RAIZ, 'historico', 'precos', 'datas.json'))?.datas || null;
  // PTAX de cada dia (scripts/valor-mercado.mjs, desde 2021), para a conferência pelos últimos pregões.
  const vm = lerGuardado(path.join(CACHE, 'valor-mercado.json'));
  const ptax = new Map((vm?.diario?.datas || []).map((d, i) => [d, vm.diario.usd?.[i]]).filter(([, v]) => fin(v) && v > 0));
  // Ticker lá fora -> BDRs que o usam e os dados da conferência (o primeiro BDR com velas e paridade).
  const acoes = new Map();
  for (const b of Object.values(sec.bdrs || {})) {
    const us = String(b.tickerEua || '').trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(us)) continue;
    if (!acoes.has(us)) acoes.set(us, { us, bdrs: [], confere: null, janela: null });
    const a = acoes.get(us);
    a.bdrs.push(b.t);
    const par = b.paridade?.valor;
    if (a.janela || a.confere || !fin(par)) continue;
    const velas = lerGuardado(path.join(RAIZ, 'historico', 'velas', `${b.t}.json`));
    const serie = serieDoBdr(velas, datasB3);
    if (serie.size) a.janela = { bdr: b.t, serie, paridade: par };
    if (!dolar[0] || !fin(dolar[1])) continue;
    const f = fechamentoDoBdr(velas, datasB3, dolar[0], b.preco);
    if (f && Math.abs(diasEntre(f.data, dolar[0])) <= 7) a.confere = { bdr: b.t, data: f.data, preco: f.preco, paridade: par, dolar: dolar[1] };
  }
  if (acoes.size < 50) throw new Error(`só ${acoes.size} ações lá fora em cache/bdrs-sec.json: lista com cara de quebrada, nada é tocado`);

  fs.mkdirSync(SAIDA, { recursive: true });
  const rel = { geradoEm: new Date().toISOString(), fonte: 'Yahoo Finance (v8/finance/chart, diário)', total: acoes.size, gravados: 0, completos: 0, emendados: 0, mantidos: [], falhas: [], naoConferidos: [], semConferencia: [], refeitos: [], conferencia: [] };
  let bytes = 0;
  const lista = [...acoes.values()].sort((a, b) => a.us.localeCompare(b.us));
  for (const a of lista) {
    const destino = path.join(SAIDA, `${a.us}.json`);
    const guardado = lerGuardado(destino);
    const guardados = decodificar(guardado);
    try {
      const velho = !guardado?.completoEm || diasEntre(guardado.completoEm, hoje) >= COMPLETO_A_CADA;
      let completo = RENOVAR || !guardados.length || velho;
      let resp; let dias;
      if (!completo) {
        resp = await yahoo(a.us, somarDias(guardados.at(-1).d, -JANELA_NOITE));
        const em = emendar(guardados, resp.dias);
        if (em.refazer) { rel.refeitos.push({ us: a.us, motivo: em.motivo }); completo = true; } else dias = em.dias;
        await pausa(250);
      }
      if (completo) { resp = await yahoo(a.us, DESDE); dias = resp.dias; await pausa(350); }
      if (!dias.length) throw new Error('o Yahoo não devolveu nenhum pregão');
      if (resp.moeda && resp.moeda !== 'USD') throw new Error(`moeda ${resp.moeda}, não dólar`);
      // A mediana dos últimos pregões em comum; sem 3 dias em comum, a do dia da PTAX do bdrs:sec.
      const pelaJanela = a.janela ? conferirJanela(dias, a.janela.serie, ptax, a.janela.paridade) : null;
      const conf = pelaJanela || conferir(dias, a.confere);
      const bdrConferido = pelaJanela ? a.janela.bdr : a.confere?.bdr;
      if (conf) rel.conferencia.push({ us: a.us, bdr: bdrConferido, modo: pelaJanela ? 'mediana' : 'um dia', ...conf });
      else rel.semConferencia.push(a.us);
      if (conf && Math.abs(conf.desvio) > TOLERANCIA_CONFERENCIA) {
        rel.naoConferidos.push({ us: a.us, bdr: bdrConferido, ...conf, ficou: guardado ? 'o arquivo anterior' : 'sem arquivo' });
        continue;
      }
      const cab = {
        t: a.us, bdrs: a.bdrs, nome: resp.nome || guardado?.nome || null, bolsa: resp.bolsa || guardado?.bolsa || null, moeda: 'USD',
        fonte: 'Yahoo Finance', completoEm: completo ? hoje : guardado.completoEm,
      };
      const txt = JSON.stringify(codificar(dias, cab));
      fs.writeFileSync(`${destino}.tmp`, txt);
      fs.renameSync(`${destino}.tmp`, destino);
      rel.gravados++; bytes += txt.length;
      if (completo) rel.completos++; else rel.emendados++;
    } catch (e) {
      rel.falhas.push({ us: a.us, erro: e.message, ficou: guardado ? 'o arquivo anterior' : 'sem arquivo' });
    }
  }
  // Arquivo de ação que saiu da lista (BDR deslistado) sai da pasta; com a lista inteira, nunca com uma parcial.
  for (const f of fs.readdirSync(SAIDA)) {
    if (!f.endsWith('.json') || f === 'relatorio.json') continue;
    if (!acoes.has(f.slice(0, -5))) { fs.rmSync(path.join(SAIDA, f), { force: true }); rel.mantidos.push(`removido ${f}`); }
  }
  rel.conferencia.sort((x, y) => Math.abs(y.desvio) - Math.abs(x.desvio));
  fs.writeFileSync(RELATORIO, JSON.stringify(rel, null, 1));
  const pior = rel.conferencia[0];
  console.log(`velas lá fora: ${rel.gravados} de ${rel.total} ações (${rel.completos} com o histórico inteiro, ${rel.emendados} emendadas; ${(bytes / 1e6).toFixed(1)} MB) em ${Math.round((Date.now() - t0) / 1000)} s; ` +
    `${rel.falhas.length} falhas${rel.falhas.length ? ` (${rel.falhas.slice(0, 6).map((x) => `${x.us}: ${x.erro}`).join('; ')})` : ''}; ` +
    `${rel.naoConferidos.length} fora da conferência${rel.naoConferidos.length ? ` (${rel.naoConferidos.map((x) => `${x.us} ${(x.desvio * 100).toFixed(1)}%`).join(', ')})` : ''}; ` +
    `${rel.semConferencia.length} sem dado para conferir; maior desvio ${pior ? `${pior.us} ${(pior.desvio * 100).toFixed(1)}%` : '—'}.`);
  // Muita coisa de fora é sinal de Yahoo bloqueando ou cache quebrado: sai com erro para a rodada avisar (os
  // arquivos anteriores ficam).
  if (rel.falhas.length + rel.naoConferidos.length > rel.total * 0.1) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((e) => { console.error(`ERRO: ${e.message}`); process.exit(1); });
}
