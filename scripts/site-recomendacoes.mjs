#!/usr/bin/env node
/*
 * Histórico das recomendações da equipe no site público (historico/recomendacoes/<livro>.json, página
 * #/historico-recomendacoes e seção da página da ação), desde 24/11/2026. Pedido do dono: cada mudança de recomendação e de
 * alvo dos Guias, com a data, e o retorno desde então contra o Ibovespa, TODAS as recomendações, sem filtro (a regra do
 * placar das Trade Ideas: mostrar só as que deram certo seria material de venda). Calculado sozinho toda noite.
 *
 * - FONTE: o que o site público mostra de cada Guia (coberturaPublica do api/_guia.js: a última edição publicada ou,
 *   sem nenhuma, o rascunho) e todas as edições publicadas (edicoesPublicas). Só leitura no Supabase.
 * - REGISTRO: dados/recomendacoes/<livro>.json, no repositório, como o arquivo diário do aluguel: cada noite compara o
 *   estado público de cada papel com a última entrada dele e acrescenta uma entrada quando a recomendação muda ou o alvo
 *   anda 1% ou mais. Edição publicada vale com a data da publicação. Até 24/11/2026 nenhum Guia tinha sido publicado e
 *   não havia histórico guardado: o registro começa na primeira rodada, e a página diz a data.
 * - RETORNO: preço ajustado por desdobramento e bonificação (historico/precos/), sem proventos, do fechamento da data da
 *   entrada até o da entrada seguinte do mesmo papel (ou o último pregão), contra o Ibovespa no mesmo período. O
 *   Ibovespa reinveste os proventos das ações dele e a ação aqui não: a comparação favorece o índice, e a página diz.
 *
 * Ensaio: SITE_RECOMENDACOES_SAIDA=<pasta> e SITE_RECOMENDACOES_REGISTRO=<pasta> (não toca no registro de verdade).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cobrancaLigada } from './_site-separar.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SITE_RECOMENDACOES_SAIDA ? path.resolve(process.env.SITE_RECOMENDACOES_SAIDA) : path.join(RAIZ, 'historico', 'recomendacoes');
const REGISTRO = process.env.SITE_RECOMENDACOES_REGISTRO ? path.resolve(process.env.SITE_RECOMENDACOES_REGISTRO) : path.join(RAIZ, 'dados', 'recomendacoes');
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const lerJson = (arq) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } };
export const LIMIAR_ALVO = 0.01;

/** Acrescenta ao registro as mudanças do estado de hoje: recomendação diferente ou alvo que andou 1% ou mais. */
export function registrar(registro, linhas, { data, fonte }) {
  const ultimo = new Map();
  for (const x of registro) ultimo.set(x.t, x);
  const novas = [];
  for (const l0 of linhas) {
    const l = l0 && { ...l0, rec: String(l0.rec || '').toLowerCase() || null };
    if (!l?.t || !l.rec) continue;
    const u = ultimo.get(l.t);
    const mudouAlvo = fin(l.alvo) && (!u || !fin(u.alvo) || Math.abs(l.alvo / u.alvo - 1) >= LIMIAR_ALVO);
    if (u && !u.fim && u.rec === l.rec && !mudouAlvo && !(fin(u.alvo) && !fin(l.alvo))) continue;
    if (u && u.data > data) continue; // edição mais velha que o registro: já está nele
    if (u && u.data === data) { Object.assign(u, { rec: l.rec, alvo: fin(l.alvo) ? l.alvo : null, faixa: l.faixa || null, fonte }); continue; }
    const e = { t: l.t, data, rec: l.rec, alvo: fin(l.alvo) ? l.alvo : null, faixa: l.faixa || null, fonte, antes: u ? { rec: u.rec, alvo: u.alvo } : null };
    novas.push(e); registro.push(e);
  }
  return novas;
}

/**
 * Papel que saiu do Guia (ou ficou sem recomendação): a última entrada dele ganha `fim`, a data em que deixou de
 * valer. Sem isso a recomendação de um papel retirado da cobertura seguia "vigente" na página para sempre
 * (Datadog, Fortinet e Cloudflare saíram do Guia de BDRs em 25/11/2026). Se o papel voltar, `registrar` abre
 * entrada nova. Lista vazia é leitura que falhou, não o guia inteiro saindo: nada é encerrado.
 */
export function encerrar(registro, linhas, { data }) {
  const comRec = new Set((linhas || []).filter((l) => l?.t && l.rec).map((l) => l.t));
  if (!comRec.size) return [];
  const ultimo = new Map();
  for (const x of registro) ultimo.set(x.t, x);
  const saem = [...ultimo.values()].filter((u) => !u.fim && !comRec.has(u.t) && u.data <= data);
  for (const u of saem) u.fim = data;
  return saem;
}

/** O preço de fechamento na data ou no último pregão antes dela, por um Map data -> preço em ordem. */
export function precoAte(datas, mapa, dia) {
  let lo = 0; let hi = datas.length - 1; let r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (datas[m] <= dia) { r = m; lo = m + 1; } else hi = m - 1; }
  for (let k = r; k >= 0 && k > r - 10; k--) { const v = mapa.get(datas[k]); if (fin(v)) return { d: datas[k], v }; }
  return null;
}
/** Retorno de cada entrada até a seguinte do mesmo papel (ou o último pregão), e o do Ibovespa no mesmo período. */
export function comRetornos(registro, { datas, precoDe, ibov, ultimo }) {
  const porT = new Map();
  for (const e of registro) { if (!porT.has(e.t)) porT.set(e.t, []); porT.get(e.t).push(e); }
  const out = [];
  for (const [t, es] of porT) {
    es.sort((a, b) => (a.data < b.data ? -1 : 1));
    const mapa = precoDe(t);
    es.forEach((e, k) => {
      const fim = es[k + 1]?.data || e.fim || ultimo;
      const a = precoAte(datas, mapa, e.data); const b = precoAte(datas, mapa, fim);
      const ia = precoAte(datas, ibov, e.data); const ib = precoAte(datas, ibov, fim);
      const ret = a && b && b.d > a.d ? b.v / a.v - 1 : null;
      const retIbov = ia && ib && ib.d > ia.d ? ib.v / ia.v - 1 : null;
      out.push({ ...e, ate: fim, vigente: k === es.length - 1 && !e.fim, precoInicio: a?.v ?? null, ret, retIbov, contraIbov: fin(ret) && fin(retIbov) ? ret - retIbov : null });
    });
  }
  return out.sort((a, b) => (a.data > b.data ? -1 : a.data < b.data ? 1 : a.t.localeCompare(b.t)));
}
/** Placar por recomendação, das entradas com pelo menos um pregão: quantas, média contra o Ibovespa, quantas acima. */
export function placar(entradas) {
  const out = {};
  for (const rec of ['compra', 'neutro', 'venda']) {
    const xs = entradas.filter((e) => e.rec === rec && fin(e.contraIbov));
    out[rec] = { n: entradas.filter((e) => e.rec === rec).length, comRetorno: xs.length, mediaContraIbov: xs.length ? xs.reduce((s, e) => s + e.contraIbov, 0) / xs.length : null, acimaDoIbov: xs.filter((e) => e.contraIbov > 0).length };
  }
  return out;
}

async function main() {
  const { coberturaPublica, edicoesPublicas } = await import('../api/_guia.js');
  const cal = lerJson(path.join(DADOS, 'historico', 'precos', 'datas.json'));
  const datas = cal?.datas || [];
  if (!datas.length) throw new Error('sem historico/precos/datas.json');
  const longo = (t) => { const a = lerJson(path.join(DADOS, 'historico', 'precos', `${t}.json`)); const m = new Map(); a?.c?.forEach((v, k) => { const d = datas[(a.i || 0) + k]; if (d && fin(v)) m.set(d, v); }); return m; };
  const ibov = longo('IBOV');
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  fs.mkdirSync(REGISTRO, { recursive: true }); fs.mkdirSync(SAIDA, { recursive: true });
  // Com a cobrança ligada, recomendação e alvo por papel são do lado pago (o mesmo corte do research/dados.js): o arquivo
  // público fica só com o placar agregado. Desligada, sai inteiro, como o resto do site.
  const cobr = await cobrancaLigada({ guardado: lerJson(path.join(RAIZ, 'cache', 'site-cobranca.json')) });
  for (const livro of ['acoes', 'bdrs']) {
    const arqReg = path.join(REGISTRO, `${livro}.json`);
    const reg = lerJson(arqReg) || { livro, comecaEm: hoje, entradas: [] };
    // Edições publicadas primeiro, na ordem, com a data da publicação; depois o estado público de hoje.
    let edicoes = [];
    try { edicoes = await edicoesPublicas(livro); } catch (e) { console.error(`  ${livro}: edições não lidas (${e.message})`); }
    for (const ed of edicoes) registrar(reg.entradas, ed.linhas, { data: String(ed.em || hoje).slice(0, 10), fonte: `edição ${ed.mes}` });
    const atual = await coberturaPublica(livro);
    const novas = registrar(reg.entradas, atual.linhas, { data: hoje, fonte: atual.fonte === 'edicao' ? `edição ${atual.mes}` : `Guia de ${atual.mes} em edição` });
    const saem = encerrar(reg.entradas, atual.linhas, { data: hoje });
    if (saem.length) console.log(`  ${livro}: ${saem.length} saíram do guia (${saem.map((x) => x.t).join(', ')})`);
    reg.atualizadoEm = new Date().toISOString();
    fs.writeFileSync(`${arqReg}.parcial`, `${JSON.stringify(reg, null, 1)}\n`); fs.renameSync(`${arqReg}.parcial`, arqReg);
    const entradas = comRetornos(reg.entradas, { datas, precoDe: longo, ibov, ultimo: datas.at(-1) });
    const pub = { geradoEm: new Date().toISOString(), livro, comecaEm: reg.comecaEm, ultimoPregao: datas.at(-1), guiaAtual: { fonte: atual.fonte, mes: atual.mes, em: atual.em }, placar: placar(entradas), ...(cobr.ligada ? { vitrine: true, entradas: [], quantas: entradas.length } : { entradas }) };
    const arq = path.join(SAIDA, `${livro}.json`);
    fs.writeFileSync(`${arq}.parcial`, JSON.stringify(pub)); fs.renameSync(`${arq}.parcial`, arq);
    console.log(`recomendações ${livro}: ${reg.entradas.length} no registro (desde ${reg.comecaEm}), ${novas.length} novas hoje`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(`site-recomendacoes: ${e.message}`); process.exit(1); });
}
