// Prisma by The Link Research (research/, o site público): o pacote de dados do dia.
//
//   npm run site:dados        grava research/dados.js (gerado, fora do git, vai no deploy pela lista GERADOS)
//   node scripts/site-dados.mjs --ao-vivo=abertura|fechamento
//                             o mesmo com o último negócio da B3 de hoje (rodadas do pregão, site-agendado.sh)
//
// Regra do site público, decidida em 13/11/2026: nada de relatório, recomendação ou alvo de outra
// casa. Entram os dados oficiais (B3, CVM, BCB, IBGE, Tesouro), o Sistema de valor, a recomendação e
// os alvos que a equipe colocou no Guia de Ações (qualquer origem: quem decidiu foi a equipe), os
// textos de abertura e fechamento (montados aqui a partir dos números) e manchetes da imprensa só com
// título, veículo e link. Carteira de cliente nunca entra: só as três da casa.
//
// Fontes que dependem de rede (Supabase, CVM, imprensa) falham sem derrubar nada: fica a cópia
// anterior em cache/site-*.json e o aviso sai no log.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { carregarEnv } from '../api/_core.js';
import { responderAtivo, ajustesDoPapel, aplicarAjustes } from '../api/_ativo-servico.js';
import { ranking, regrasPadrao, normalizarRegras, cenarioVigente } from '../app/js/valor-regras.js';
import { posicoesAtuais, serieDiaria } from '../app/js/engine.js';
import { criarColetor } from '../api/_noticias-fontes.js';
import { NOMES_BDR, mencionaMetaEmpresa } from '../api/_noticias-bdrs.js';
import { aplicarTextos } from './site-textos.mjs';
import { focusDoBcb } from './_focus.mjs';
import { proximoPregao, temPregao, feriadosB3 } from './_feriados-b3.mjs';
import { panoramaDoDia, panoramaGuardado } from './site-panorama.mjs';
import { coberturaPublica } from '../api/_guia.js';
import { consultarFundamentos } from '../api/_fundamentos.js';
import { nomeDaEmpresa } from '../app/js/nomes.js';
import { doSite, LIQUIDEZ_DO_SITE } from './_site-regras.mjs';
import { jsonDoYahoo } from './_yahoo-apple.mjs';
import { separar, moduloPago, cobrancaLigada } from './_site-separar.mjs';

carregarEnv();
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ler = (f) => JSON.parse(fs.readFileSync(path.join(RAIZ, f), 'utf8'));
const lerOu = (f, padrao) => { try { return ler(f); } catch { return padrao; } };
const gravar = (f, obj) => fs.writeFileSync(path.join(RAIZ, f), JSON.stringify(obj));
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const rd = (x, c = 2) => (fin(x) ? Number(x.toFixed(c)) : null);
const avisos = [];
const avisar = (m) => { avisos.push(m); console.log(`aviso: ${m}`); };
const DA_CASA = ['gtf-dividendos', 'gtf-agressiva', 'gtf-bdrs'];

const uni = ler('cache/universo.json');
const fichas = ler('cache/fichas.json');
// Segundas classes (PETR3 ao lado da PETR4), do universo; sem o arquivo, só as linhas principais.
const classesUni = (() => { try { return ler('cache/universo-classes.json').classes || {}; } catch { return {}; } })();
const precos = ler('cache/simulador-precos.json');
const eventos = ler('cache/simulador-eventos.json');
const cdi = ler('cache/simulador-cdi.json');
const indices = ler('cache/simulador-indices.json');
const macro = ler('cache/bw-macro.json');
const cotahist = ler('cache/cotahist.json');
const vmerc = ler('cache/valor-mercado.json');

const DATA = uni.dataPreco;
const ANO = Number(DATA.slice(0, 4));
const hojeBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const somaDias = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// Próximo dia com pregão na B3: pula fim de semana e os feriados de scripts/_feriados-b3.mjs (16/11/2026).
function proximoDiaUtil(iso) { return proximoPregao(iso); }
const HOJE = hojeBR() > DATA ? hojeBR() : DATA;
const PROXIMO = proximoDiaUtil(DATA);

// Rodadas do pregão (scripts/site-agendado.sh, de 30 em 30 min das 10h20 às 18h20 em dia útil): `--ao-vivo=abertura` ou
// `--ao-vivo=fechamento` põe no pacote o último negócio da B3 de hoje. Sem pregão hoje, ou com a
// base local sem o pregão anterior, sai com código 3 sem gravar nada, e a rodada não publica.
const MODO = (process.argv.find((a) => a.startsWith('--ao-vivo=')) || '').slice('--ao-vivo='.length) || null;
if (MODO && !['abertura', 'fechamento'].includes(MODO)) { console.error(`--ao-vivo=${MODO}: use abertura ou fechamento`); process.exit(2); }
// Dia sem pregão na B3 (scripts/site-panorama.mjs, desde 20/11/2026): `--panorama` faz o texto do dia, uma vez por
// turno; sem panorama a fazer agora, sai com código 3 sem gravar nada.
const PANORAMA = process.argv.includes('--panorama');
if (PANORAMA && MODO) { console.error('--panorama não vai com --ao-vivo'); process.exit(2); }
// O pregão que os textos e o preço descrevem: o do COTAHIST, ou hoje no fechamento ao vivo.
let DIA = DATA;
let PROX = PROXIMO;
// A abertura é sempre a de hoje quando hoje tem pregão (08/12/2026): com a base parada (o COTAHIST da noite falhou em
// 02 e 03/12), PROX saía do último fechamento da base e a rodada de 04/12 redigiu a "abertura de 03/12", enquanto a
// de hoje nunca era tentada. O texto continua falando do pregão anterior que a base tem, com a data dele.
if (!PANORAMA && PROXIMO < hojeBR() && temPregao(hojeBR())) PROX = hojeBR();

// ------------------------------------------------------------------ Supabase (só leitura)
async function linhaDoBanco(id) {
  const url = process.env.SUPABASE_URL; const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !chave) throw new Error('sem credencial do Supabase no ambiente');
  const r = await fetch(`${url}/rest/v1/sx_base?id=eq.${encodeURIComponent(id)}&select=payload,atualizado_em`, {
    headers: { apikey: chave, Authorization: `Bearer ${chave}` }, signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`Supabase HTTP ${r.status} ao ler ${id}`);
  return (await r.json())?.[0] || null;
}
/** `opcional`: a linha pode não existir (regras que a equipe nunca editou) e aí não é aviso. */
async function daNuvem(id, cache, extrair, { opcional = false } = {}) {
  try {
    const linha = await linhaDoBanco(id);
    if (!linha?.payload && opcional) return null;
    if (!linha?.payload) throw new Error(`linha ${id} vazia`);
    const valor = extrair(linha.payload, linha.atualizado_em);
    gravar(cache, valor);
    return valor;
  } catch (e) {
    avisar(`${id}: ${e.message}; uso a cópia anterior`);
    return lerOu(cache, null);
  }
}

// Guia de Ações pelo módulo do próprio Prisma (api/_guia.js): a última edição publicada ou, enquanto
// não houver nenhuma, o rascunho. Vem só recomendação, alvo que a equipe escolheu (de qualquer
// origem: quem decidiu foi a equipe) e faixa; nunca a nota interna nem o consenso automático.
const REC = { COMPRA: 'compra', NEUTRO: 'neutro', VENDA: 'venda' };
let guia;
try {
  guia = await coberturaPublica('acoes');
  if (!guia.linhas?.length) throw new Error('cobertura vazia');
  gravar('cache/site-guia.json', guia);
} catch (e) {
  avisar(`Guia de Ações: ${e.message}; uso a cópia anterior`);
  guia = lerOu('cache/site-guia.json', { linhas: [] });
}
// Guia de BDRs (desde 16/11/2026 os BDRs estão no site como as ações, pedido do dono): a mesma regra.
// Os BDRs que o Guia de Ações cobre (ROXO34, INBR34, XPBR31, AURA33) não estão no de BDRs, então
// cada papel tem uma recomendação só.
let guiaBdrs;
try {
  guiaBdrs = await coberturaPublica('bdrs');
  gravar('cache/site-guia-bdrs.json', guiaBdrs);
} catch (e) {
  avisar(`Guia de BDRs: ${e.message}; uso a cópia anterior`);
  guiaBdrs = lerOu('cache/site-guia-bdrs.json', { linhas: [] });
}
const guiaPor = new Map([...(guia.linhas || []).map((x) => ({ ...x, livro: 'acoes' })), ...(guiaBdrs.linhas || []).map((x) => ({ ...x, livro: 'bdrs' }))]
  .filter((x) => x.rec || fin(x.alvo)).map((x) => [x.t, x]));
// BDR: o código da ação lá fora e o balanço da companhia (SEC), do passo 8b do universo (scripts/bdrs-sec.mjs).
const cacheBdrs = lerOu('cache/bdrs-sec.json', { bdrs: {} });
const bdrsSec = cacheBdrs.bdrs || {};
/*
 * BDR com balanço na CVM (Inter, Aura, JBS N.V.): os trimestres isolados do módulo de fundamentos
 * (mesesDoFluxo 3; o 4T é a DFP menos os três ITR), num campo só por companhia, o da base do lucro do
 * universo (controladores no Inter, consolidado na Aura e na JBS). Misturar os dois campos entre
 * trimestres tirava a JBS de 9,17 para 8,68 bi. Só entram se os quatro últimos somarem o lucro de 12
 * meses da tela (até 0,5%) e terminarem na mesma data; senão ficam os exercícios.
 */
const triCvm = new Map();
for (const l of Object.values(uni.empresas)) {
  const b = l.tipo === 'bdr' ? bdrsSec[l.ticker] : null;
  if (b?.fonte !== 'CVM' || !b.prefixoCvm) continue;
  try {
    const fu = await consultarFundamentos(b.prefixoCvm);
    const campo = l.baseDoLucro === 'consolidado' ? 'lucroLiquido' : 'lucroControladores';
    const tq = (fu?.trimestrais || []).filter((q) => q.mesesDoFluxo === 3).sort((x, y) => x.fim.localeCompare(y.fim));
    const u4 = tq.slice(-4);
    const soma = u4.length === 4 && u4.every((q) => fin(q[campo])) ? u4.reduce((t, q) => t + q[campo], 0) : null;
    const l12 = l.indicadores?.lucro12m;
    if (fin(soma) && fin(l12) && Math.abs(soma - l12) <= 0.005 * Math.abs(l12) && tq[tq.length - 1].fim === l.baseIndicadores?.fim) {
      // Oito trimestres, a partir do primeiro depois do último sem o lucro (o 4T24 do Inter não tem o dos controladores).
      const oito = tq.slice(-8);
      const buraco = oito.map((q) => fin(q[campo])).lastIndexOf(false);
      triCvm.set(l.ticker, oito.slice(buraco + 1).map((q) => ({ fim: q.fim, receita: q.receita ?? q.receitaIntermediacao ?? null, lucro: q[campo] })));
    } else avisar(`${l.ticker}: os trimestres da CVM não fecham com o lucro de 12 meses; ficam os exercícios`);
  } catch (e) { avisar(`${l.ticker}: fundamentos da CVM (${e.message})`); }
}
// Segmento do BDR em português: a faixa do Guia de BDRs ("Semicondutores", "Hardware e armazenamento").
const faixaGuiaBdr = new Map((guiaBdrs.linhas || []).filter((x) => x.t && x.faixa).map((x) => [x.t, x.faixa]));
/*
 * O que o BDR leva além do que a ação daqui leva (pedido do dono, 16/11/2026: "os BDRs tão praticamente
 * sem dados"). Lucro por trimestre em reais (o câmbio do dia, o mesmo do lucro de 12 meses), o último
 * trimestre contra o mesmo do ano anterior, proventos pagos ao BDR na B3 (em reais por BDR), o consenso
 * de lá fora com o preço de hoje, o cadastro na SEC, as ações da companhia e a paridade (antes ia só o
 * produto das duas, "1,16 trilhão de ações" na NVDC34) e quanto do retorno de 12 meses veio do dólar.
 */
// Múltiplo mês a mês do BDR (bdrs-sec.mjs, `multiplosNoTempoSec`): a série conferida contra o P/L de hoje.
function mtDoBdr(sec) {
  const m = sec?.multiplosNoTempo;
  if (!m?.d?.length) return null;
  const de = Math.max(0, m.d.length - 61);
  return { d: m.d.slice(de), pl: m.pl.slice(de).map((x) => rd(x, 1)), pvp: m.pvp.slice(de).map((x) => rd(x, 2)), evEbitda: m.evEbitda.slice(de).map((x) => rd(x, 1)), fonte: 'SEC' };
}
/*
 * BDR com balanço na CVM (Inter, Aura, JBS N.V.): os exercícios fechados da DFP, no campo da base do lucro
 * (o mesmo dos trimestres de `triCvm`). Barras anuais só na falta dos trimestres.
 */
const fundCvm = ler('cache/fundamentos.json');
function anosNaCvm(prefixo, campo = 'lucroControladores') {
  return ((prefixo && fundCvm?.empresas?.[prefixo]?.periodos) || []).filter((p) => p.tipo === 'DFP' && fin(p[campo]))
    .slice(-6).map((p) => ({ fim: p.fim, lucro: p[campo], receita: p.receita ?? null }));
}
function extrasDoBdr(l, sec, laFora, cvmTri = null) {
  const fx = sec?.cambio?.valor ?? (sec?.moeda === 'BRL' ? 1 : null);
  const emReais = (v) => (fin(v) && fin(fx) ? Math.round(v * fx) : null);
  // Os da CVM já vêm em reais (`triCvm`); os da SEC, na moeda da companhia, ao câmbio do dia.
  const t = cvmTri || laFora?.trimestral || [];
  const tri = cvmTri ? cvmTri.slice(-8) : t.slice(-8).map((q) => ({ fim: q.fim, receita: emReais(q.receita), lucro: emReais(q.lucro) }));
  const umAnoEntre = (a, b) => { const d = (Date.parse(b) - Date.parse(a)) / 864e5; return d > 340 && d < 390; };
  let triLaFora = null;
  const ult = t[t.length - 1]; const ant = t[t.length - 5];
  if (ult && ant && umAnoEntre(ant.fim, ult.fim) && fin(ult.lucro) && fin(ant.lucro)) {
    triLaFora = { fim: ult.fim, base: 'trimestre', lucroVar: ant.lucro > 0 && ult.lucro >= 0 ? rd(ult.lucro / ant.lucro - 1, 4) : null, sinal: ult.lucro < 0 ? 'prejuizo' : ant.lucro <= 0 ? 'virouLucro' : null };
  } else {
    const a = laFora?.anual?.length ? laFora.anual : anosNaCvm(sec?.fonte === 'CVM' ? sec.prefixoCvm : null, l.baseDoLucro === 'consolidado' ? 'lucroLiquido' : 'lucroControladores');
    const ua = a[a.length - 1]; const aa = a[a.length - 2];
    if (ua && aa && fin(ua.lucro) && fin(aa.lucro)) triLaFora = { fim: ua.fim, base: 'exercício', lucroVar: aa.lucro > 0 && ua.lucro >= 0 ? rd(ua.lucro / aa.lucro - 1, 4) : null, sinal: ua.lucro < 0 ? 'prejuizo' : aa.lucro <= 0 ? 'virouLucro' : null };
  }
  // Lucro dos últimos exercícios em reais (câmbio do dia, como os trimestres): a lente de lucro de quem só tem o anual (20-F).
  const lucroAnos = laFora?.anual?.length ? laFora.anual.filter((a) => fin(a.lucro)).slice(-6).map((a) => ({ fim: a.fim, lucro: emReais(a.lucro) }))
    : anosNaCvm(sec?.fonte === 'CVM' ? sec.prefixoCvm : null, l.baseDoLucro === 'consolidado' ? 'lucroLiquido' : 'lucroControladores').map((a) => ({ fim: a.fim, lucro: Math.round(a.lucro) }));
  const pb = sec?.proventosB3 || null;
  // `aj`: valor da B3 levado à unidade de hoje do BDR (data-com antes de desdobramento ou grupamento).
  const item = (p) => ({ dataCom: p.dataCom, pagamento: p.pagamento || null, valor: rd(p.valor, 6), tipo: p.tipo, ...(p.fator ? { aj: 1 } : {}) });
  const prov = (pb || []).filter((p) => p.dataCom >= `${ANO - 2}-01-01`).slice(0, 12).map(item);
  const provFut = (pb || []).filter((p) => p.dataCom >= somaDias(DATA, -7) || (p.pagamento && p.pagamento >= HOJE)).map(item);
  const pj = l.projecaoLaFora;
  const projLaFora = pj?.ntm || pj?.anos?.length ? {
    fonte: pj.fonte, em: pj.em, preco: rd(pj.precoLaFora, 2),
    ntm: pj.ntm ? { eps: rd(pj.ntm.eps, 2), pl: rd(pj.ntm.pl, 1), ate: pj.ntm.ate, n: pj.ntm.estimativas } : null,
    anos: (pj.anos || []).map((x) => ({ fim: x.fim, eps: rd(x.eps, 2), pl: rd(x.pl, 1), n: x.estimativas })),
  } : null;
  const dh = cacheBdrs.dolar?.hoje?.[1]; const da = cacheBdrs.dolar?.umAno?.[1];
  const a1 = l.retornos?.a1;
  const dolar = fin(dh) && fin(da) ? dh / da - 1 : null;
  const retLaFora = fin(a1) && fin(dolar) ? { a1: rd(a1, 4), laFora: rd((1 + a1) / (1 + dolar) - 1, 4), dolar: rd(dolar, 4), de: cacheBdrs.dolar.umAno[0], ate: cacheBdrs.dolar.hoje[0] } : null;
  const c = sec?.cadastro || null;
  return {
    campos: {
      acoesLaFora: sec?.acoes?.valor ?? null, paridade: sec?.paridade?.valor ?? l.paridade ?? null, acoesFonte: sec?.acoes?.fonte || null,
      cadastro: c ? { nome: c.nome, atividade: c.atividade, sic: c.sic, bolsas: c.bolsas, fimExercicio: c.fimExercicio, constituida: c.constituida, sede: c.sede } : null,
      fonteBalanco: sec?.fonte ? { fonte: sec.fonte, exercicioNasdaq: sec.nasdaq?.exercicio || null, ...(sec.fonte === 'CVM' && sec.prefixoCvm ? { prefixoCvm: sec.prefixoCvm } : {}) } : null,
      triLaFora, lucroAnos, projLaFora, retLaFora, provB3: !!sec?.proventosB3Ok && Array.isArray(pb), fatEntre: l.fatoresEntre || null,
      // Comunicados à SEC dos últimos 90 dias (8-K pelo assunto, 6-K, balanços entregues), como os da CVM.
      secDocs: (sec?.comunicadosSec || []).slice(0, 8).map((x) => ({ dt: x.dt, form: x.form, titulo: x.titulo, link: x.link })),
    },
    ss: faixaGuiaBdr.get(l.ticker) || null,
    tri, prov, provFut,
  };
}
// Regras do Sistema de valor como a equipe deixou (vereditos e pesos editados na tela).
const regrasNuvem = await daNuvem('valor:regras', 'cache/site-valor-regras.json', (p) => p.regras || null, { opcional: true });
const regras = regrasNuvem ? normalizarRegras(regrasNuvem) : regrasPadrao();
// As três carteiras da casa, da base de produção; nunca as de cliente.
const casa = await daNuvem('default', 'cache/site-carteiras.json', (p) => ({
  carteiras: (p.carteiras || []).filter((c) => DA_CASA.includes(c.id)),
  transacoes: (p.transacoes || []).filter((t) => DA_CASA.includes(t.carteiraId)),
})) || (() => { const db = lerOu('data/db.json', { carteiras: [], transacoes: [] }); return { carteiras: db.carteiras.filter((c) => DA_CASA.includes(c.id)), transacoes: db.transacoes.filter((t) => DA_CASA.includes(t.carteiraId)) }; })();

// ------------------------------------------------------------------ séries de preço
const DIAS = 760;
const datasTodas = precos.datas;
const fimIdx = datasTodas.lastIndexOf(DATA) >= 0 ? datasTodas.lastIndexOf(DATA) : datasTodas.length - 1;
const datas = datasTodas.slice(Math.max(0, fimIdx - DIAS + 1), fimIdx + 1);
function serieBruta(t) {
  const s = precos.series[t];
  if (s?.c?.length) return { d: datasTodas.slice(s.i, s.i + s.c.length), c: s.c };
  const h = cotahist.series[t];
  return h?.c?.length ? { d: h.d, c: h.c } : null;
}
const serieAjustada = (t) => { const b = serieBruta(t); return b ? aplicarAjustes(b, ajustesDoPapel(eventos.series[t])) : null; };
function alinhada(t) {
  const s = serieAjustada(t);
  if (!s) return null;
  const mapa = new Map(s.d.map((d, i) => [d, s.c[i]]));
  let ult = null;
  const out = datas.map((d) => { const v = mapa.get(d); if (fin(v)) ult = v; return ult == null ? null : rd(ult, 2); });
  return out.some((v) => v != null) ? out : null;
}
const d1De = (t) => { const s = serieAjustada(t); if (!s || s.c.length < 2 || s.d[s.c.length - 1] !== DATA) return null; return rd(s.c[s.c.length - 1] / s.c[s.c.length - 2] - 1, 5); };

// ------------------------------------------------------------------ cotação do dia (--ao-vivo)
// O COTAHIST do dia só sai por volta das 20h50, e o site passava o pregão inteiro com o fechamento
// da véspera. Aqui entra o último negócio da B3 (o endpoint do cotahist-hoje.mjs, com atraso de 15
// min): preço, variação e retornos das ações, Ibovespa e DI de jan/31, mais a PTAX do dia no SGS 1
// (sai por volta das 13h). Indicadores, Sistema de valor e carteiras ficam no fechamento oficial:
// a rodada da noite refaz tudo pelo COTAHIST.
// IVVB11 é o S&P 500 em reais (índice + câmbio). O nome diz isso porque o material de divulgação dos
// BDRs usa o S&P 500 em dólar (pedido do dono, 16/11/2026). O S&P da faixa do topo é o índice em dólar.
const BENCH = { BOVA11: 'Ibovespa', DIVO11: 'IDIV', IVVB11: 'S&P 500 em reais', SMAL11: 'Small caps' };
// Quem tem página no site: ação, unit e BDR (desde 16/11/2026) com giro de R$ 1 milhão por dia.
// Quem tem página: a regra única de scripts/_site-regras.mjs (R$ 200 mil por dia desde 23/11/2026).
async function negocioDeHoje(ticker) {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const r = await fetch(`https://cotacao.b3.com.br/mds/api/v1/instrumentQuotation/${encodeURIComponent(ticker)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma-gtf/0.1', Accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) return null;
      const j = await r.json();
      const n = j?.Trad?.[0];
      const q = n?.scty?.SctyQtn;
      const em = String(j?.Msg?.dtTm || '');
      // Sem negócio no dia, `curPrc` é o último preço de outro pregão.
      if (!fin(q?.curPrc) || q.curPrc <= 0 || !fin(q.prcFlcn) || !(n?.ttlQty > 0) || !em.startsWith(hojeBR())) return null;
      // Abertura, máxima e mínima do dia: a vela de hoje do gráfico avançado, até o COTAHIST da noite.
      const ohl = [q.opngPric, q.maxPric, q.minPric].every((v) => fin(v) && v > 0) ? { o: q.opngPric, h: q.maxPric, l: q.minPric } : {};
      return { preco: q.curPrc, d1: q.prcFlcn / 100, em: em.slice(11, 16), ...ohl };
    } catch { /* rede: tenta mais uma vez */ }
  }
  return null;
}
/** PTAX de venda observada nos últimos pregões (SGS 1), por data ISO. Vazio se o BCB falhar. */
async function ptaxRecentes() {
  try {
    const r = await fetch('https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados/ultimos/10?formato=json', { signal: AbortSignal.timeout(20000) });
    const lista = r.ok ? await r.json() : [];
    return new Map(lista.map((x) => { const [d, m, a] = String(x?.data || '').split('/'); return [`${a}-${m}-${d}`, Number(x?.valor)]; })
      .filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && v > 0));
  } catch { return new Map(); }
}
const ptaxDeHoje = async () => (await ptaxRecentes()).get(hojeBR()) ?? null;
async function cotacaoDoDia() {
  const relogio = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const parte = (tipo) => relogio.find((p) => p.type === tipo)?.value;
  if (['Sat', 'Sun'].includes(parte('weekday')) || Number(parte('hour')) < 10) return { motivo: 'fora do horário de pregão' };
  if (HOJE <= DATA) return { motivo: `a base local já tem o pregão de ${DATA}` };
  const liquidas = Object.values(uni.empresas).filter(doSite).map((l) => l.ticker);
  const ibov = (indices.indices?.IBOV?.papeis || []).map((p) => p.ticker);
  const lista = [...new Set([...liquidas, ...ibov, ...Object.keys(BENCH), 'IBOV', 'DI1F31'])];
  const q = new Map();
  let i = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (i < lista.length) { const t = lista[i++]; const x = await negocioDeHoje(t); if (x) q.set(t, x); }
  }));
  /*
   * A referência da B3 (preço / (1 + variação)) tem de ser o nosso último fechamento: é o que prova
   * que a base está no pregão anterior e que houve pregão hoje. Em feriado a B3 devolve o pregão
   * anterior com a hora de hoje, e aí o preço é o do nosso último fechamento.
   */
  let comCotacao = 0; let batem = 0; let parados = 0;
  for (const t of liquidas) {
    const x = q.get(t); const b = serieBruta(t);
    if (!x || !b?.c?.length || b.d[b.d.length - 1] !== DATA) continue;
    comCotacao += 1;
    const ultimo = b.c[b.c.length - 1];
    if (Math.abs(x.preco / (1 + x.d1) / ultimo - 1) < 0.001) batem += 1;
    if (Math.abs(x.preco / ultimo - 1) < 1e-9 && Math.abs(x.d1) > 0.0005) parados += 1;
  }
  if (!q.has('IBOV') || comCotacao < liquidas.length * 0.6) return { motivo: `a B3 cotou ${comCotacao} de ${liquidas.length} ações hoje` };
  if (parados > comCotacao / 2) return { motivo: 'a B3 devolveu o pregão anterior (feriado?)' };
  if (batem < comCotacao * 0.7) return { motivo: `a referência da B3 bate com o fechamento de ${DATA} em só ${batem} de ${comCotacao} ações (falta pregão na base?)` };
  const di = q.get('DI1F31');
  q.delete('DI1F31');
  const em = [...q.values()].map((x) => x.em).sort().pop();
  return { q, di31: di ? di.preco : null, ptax: await ptaxDeHoje(), em, papeis: comCotacao };
}
const vivo = MODO ? await cotacaoDoDia() : null;
if (vivo && !vivo.q) { console.log(`sem cotação do dia (${MODO}): ${vivo.motivo}; nada gravado`); process.exit(3); }

// ------------------------------------------------------------------ nomes e textos
const nf = (c) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
const pctT = (v, c = 1) => `${nf(c).format(Math.abs(v) * 100)}%`;
const pctS = (v, c = 1) => `${v > 0.00005 ? '+' : v < -0.00005 ? '−' : ''}${nf(c).format(Math.abs(v) * 100)}%`;
const numT = (v, c = 0) => nf(c).format(v);
const brlT = (v, c = 2) => `R$ ${nf(c).format(v)}`;
const listaE = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`);
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
// A B3 escreve o nome de pregão em caixa alta e abreviado.
const NOMES = Object.fromEntries(`ABCB4:ABC Brasil|ABEV3:Ambev|AGRO3:BrasilAgro|ALPA4:Alpargatas|ALUP11:Alupar|ANIM3:Ânima|B3SA3:B3|BBAS3:Banco do Brasil|BBDC4:Bradesco|BBSE3:BB Seguridade|BEEF3:Minerva|BMEB4:Mercantil do Brasil|BMGB4:Banco BMG|BPAC11:BTG Pactual|BRAP4:Bradespar|BRKM5:Braskem|BRSR6:Banrisul|CAML3:Camil|CEAB3:C&A|CLSC4:Celesc|CMIG4:Cemig|COGN3:Cogna|CPFE3:CPFL Energia|CPLE3:Copel|CSAN3:Cosan|CSMG3:Copasa|CSNA3:CSN|CVCB3:CVC|CYRE3:Cyrela|DASA3:Dasa|DIRR3:Direcional|ECOR3:EcoRodovias|EGIE3:Engie Brasil|ENEV3:Eneva|ENGI11:Energisa|EQTL3:Equatorial|EUCA4:Eucatex|EVEN3:Even|EZTC3:EZTec|FESA4:Ferbasa|FLRY3:Fleury|FRAS3:Fras-le|GFSA3:Gafisa|GGBR4:Gerdau|GOAU4:Metalúrgica Gerdau|GRND3:Grendene|HAPV3:Hapvida|HBOR3:Helbor|HYPE3:Hypera|IRBR3:IRB(Re)|ITSA4:Itaúsa|ITUB4:Itaú Unibanco|JHSF3:JHSF|JSLG3:JSL|KEPL3:Kepler Weber|KLBN11:Klabin|LEVE3:Mahle Metal Leve|LIGT3:Light|LOGG3:LOG|LREN3:Lojas Renner|MDIA3:M. Dias Branco|MGLU3:Magazine Luiza|MILS3:Mills|MOVI3:Movida|MRVE3:MRV|MULT3:Multiplan|MYPK3:Iochpe-Maxion|PETR4:Petrobras|PFRM3:Profarma|PINE4:Pine|PMAM3:Paranapanema|POMO4:Marcopolo|POSI3:Positivo|PRIO3:PRIO|PSSA3:Porto Seguro|PTBL3:Portobello|QUAL3:Qualicorp|RADL3:Raia Drogasil|RAIL3:Rumo|RANI3:Irani|RAPT4:Randoncorp|RCSL4:Recrusul|RENT3:Localiza|ROMI3:Romi|SANB11:Santander Brasil|SAPR11:Sanepar|SBSP3:Sabesp|SEER3:Ser Educacional|SHUL4:Schulz|SLCE3:SLC Agrícola|SMTO3:São Martinho|SUZB3:Suzano|TAEE11:Taesa|TASA4:Taurus|TEND3:Tenda|TGMA3:Tegma|TOTS3:Totvs|TRIS3:Trisul|TUPY3:Tupy|UGPA3:Ultrapar|UNIP6:Unipar|USIM5:Usiminas|VALE3:Vale|VIVA3:Vivara|VIVT3:Vivo|VLID3:Valid|VULC3:Vulcabras|WEGE3:WEG|YDUQ3:Yduqs|AZEV3:Azevedo & Travassos|PNVL3:Panvel|PCAR3:GPA|MTRE3:Mitre Realty|LWSA3:Locaweb|MDNE3:Moura Dubeux|PRNR3:Priner|LJQQ3:Quero-Quero|LAVV3:Lavvi|PGMN3:Pague Menos|CURY3:Cury|PLPL3:Plano&Plano|SIMH3:Simpar|HBSA3:Hidrovias do Brasil|MELK3:Melnick|GMAT3:Grupo Mateus|TIMS3:TIM|TFCO4:Track & Field|CASH3:Méliuz|ENJU3:Enjoei|RDOR3:Rede D'Or|HBRE3:HBR Realty|BMOB3:Bemobi|CSED3:Cruzeiro do Sul Educacional|VAMO3:Vamos|ESPA3:Espaçolaser|INTB3:Intelbras|JALL3:Jalles Machado|OPCT3:OceanPact|ORVR3:Orizon|CMIN3:CSN Mineração|ASAI3:Assaí|ALLD3:Allied|SBFG3:Grupo SBF|MATD3:Mater Dei|BLAU3:Blau Farmacêutica|GGPS3:GPS|CXSE3:Caixa Seguridade|RECV3:PetroReconcavo|SOJA3:Boa Safra|DEXP3:Dexxos|BRBI11:BR Partners|AMER3:Americanas|ARML3:Armac|CBAV3:CBA|DESK3:Desktop|DXCO3:Dexco|FIQE3:Unifique|IGTI11:Iguatemi|MLAS3:Multilaser|ONCO3:Oncoclínicas|RAIZ4:Raízen|SMFT3:Smart Fit|SYNE3:SYN|VITT3:Vittia|VBBR3:Vibra|VVEO3:Viveo|TTEN3:3tentos|AURE3:Auren|CSUD3:CSU Digital|WIZC3:Wiz Co|BHIA3:Casas Bahia|ALOS3:Allos|VTRU3:Vitru|AZZA3:Azzas 2154|BRAV3:Brava|ISAE4:ISA Energia|BRST3:Brisanet|AMOB3:Automob|MOTV3:Motiva|NATU3:Natura|MBRF3:MBRF|OBTC3:OranjeBTC|EMBJ3:Embraer|AXIA3:Axia Energia|AUAU3:PetzCobasi|SAUD3:Bradsaúde|RIAA3:Riachuelo`.split('|').map((x) => x.split(':')));
const tituloDe = (s) => String(s || '').toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/ S\/a$| S\.a\.?$/i, '');
const limpoSetor = (s) => (s ? String(s).replace(/\s*\.\s+/g, ', ') : s);
// Qualquer frase que cite casa, consenso ou alvo de terceiro fica fora do site público.
const deTerceiro = (s) => /\bcasas?\b|consenso|pre[çc]o-alvo|alvo mediano|relat[óo]rio|BTG|Ita[úu] BBA|XP\b|Safra|UBS|Santander|BBI|Goldman|JPMorgan|Morgan|leitura/i.test(String(s || ''));

// ------------------------------------------------------------------ Sistema de valor
const resp = await responderAtivo({ valor: '1' });
const dv = resp.body;
const agora = dv.mercado?.agora || null;
const rk = ranking(dv.empresas, regras, { anoCorrente: ANO, base: 'A', mercado: agora });
const vigente = cenarioVigente(agora, regras.cenarios);
const avaliadas = new Map(rk.todas.map((a) => [a.ticker, a]));
// Contagem por leitura do jeito que o site mostra (o sugerido), para as abas baterem com as listas.
const resumoPublico = (() => {
  const { daEquipe, divergentes, descontoMedianoPorVeredito, ...resto } = rk.resumo;
  const naRegua = rk.todas.filter((a) => !a.fora.length && a.barateza != null);
  return { ...resto, vereditos: Object.fromEntries(Object.keys(rk.resumo.vereditos).map((k) => [k, naRegua.filter((a) => (a.sugerido || 'semDesconto') === k).length])) };
})();
const NOME_REGUA = { pl: 'P/L', pvp: 'P/VP', evEbitda: 'EV/EBITDA' };
function explicacao(a) {
  if (!a) return null;
  const mult = (v) => `${nf(1).format(v)}x`;
  const medida = (a.medidas || []).find((m) => m.principal) || (a.medidas || []).find((m) => m.id === a.regua);
  const rot = String(a.rotuloAtual || NOME_REGUA[a.regua] || '').replace(/(\d{4})E/, 'projetado para $1');
  const base = medida && fin(medida.atual) && fin(medida.mediana) ? `${rot} de ${mult(medida.atual)} contra ${mult(medida.mediana)} de mediana entre ${ANO - 5} e ${ANO - 1}` : null;
  const t = a.trimestre;
  const tri = t && fin(t.lucroVar) ? `o lucro do ${t.periodo} ${t.lucroVar >= 0 ? 'subiu' : 'caiu'} ${pctT(t.lucroVar, 0)} sobre um ano antes`
    : t?.sinal === 'prejuizo' ? `o ${t.periodo} teve prejuízo` : t?.sinal === 'prejuizoDeNovo' ? `o ${t.periodo} teve prejuízo de novo` : t?.sinal === 'virouLucro' ? `o ${t.periodo} voltou ao lucro` : null;
  const juros = fin(a.juros) ? `${pctS(a.juros, 1)} a cada ponto a mais no juro de 5 anos` : null;
  // Lucro piorando sem trimestre ruim: quem pesou foi a expectativa (revisões e a leitura dos
  // relatórios). O texto diz isso sem citar casa, e não fica só o trimestre bom contra o título.
  const triCaiu = t && ((fin(t.lucroVar) && t.lucroVar < 0) || t.sinal === 'prejuizo' || t.sinal === 'prejuizoDeNovo');
  if (a.fora?.length) return { titulo: 'Fora da régua', texto: 'Sem base comparável na própria história para medir desconto. Os números da empresa seguem abaixo.' };
  switch (a.sugerido) {
    case 'compra': return { titulo: 'Barata, e o lucro confirma', texto: `${[base, tri].filter(Boolean).join('; ')}.` };
    case 'cenarioA': return { titulo: 'Barata, mas depende do juro cair', texto: `${[base, juros ? `a ação reage ${juros}` : tri].filter(Boolean).join('; ')}.` };
    case 'armadilha': return { titulo: 'Barata, mas o lucro está piorando', texto: `${[base, triCaiu ? tri : `${tri ? `${tri}, mas ` : ''}a expectativa para o lucro à frente piorou`].filter(Boolean).join('; ')}.` };
    default: return { titulo: 'Sem desconto', texto: `${base || 'Negocia perto da própria história'}.` };
  }
}

// ------------------------------------------------------------------ agenda, CVM, imprensa
const agenda = [];
for (const f of fs.readdirSync(path.join(RAIZ, 'dados/agenda')).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort()) {
  if (f.slice(0, 10) < somaDias(DATA, -7) || f.slice(0, 10) > somaDias(DATA, 10)) continue;
  try { agenda.push(...JSON.parse(fs.readFileSync(path.join(RAIZ, 'dados/agenda', f), 'utf8'))); } catch { /* semana ilegível */ }
}
const balancoDe = new Map(agenda.filter((e) => e.tipo === 'balanco' && e.ticker && e.data >= DATA).sort((a, b) => a.data.localeCompare(b.data)).map((e) => [e.ticker, e]).reverse());

/*
 * CVM (base aberta IPE do ano): fatos relevantes, comunicados e avisos aos acionistas, dos últimos 25
 * dias. A CVM remonta o arquivo uma vez por semana (domingo, 7h, com a entrega até a sexta). A cada 6
 * horas o site confere a data da versão dela (Last-Modified) e baixa quando é mais nova que a nossa.
 * Antes baixava só com a cópia passando de 6 dias: a de 13/11 era a versão de 08/11, e o card ficou
 * "atualizado até 06/11" até 19/11, com a de 15/11 (até 13/11) já publicada.
 */
const CATS = { 'Fato Relevante': 'Fato relevante', 'Comunicado ao Mercado': 'Comunicado', 'Aviso aos Acionistas': 'Aviso aos acionistas' };
const zipCvm = path.join(RAIZ, `cache/cvm_ipe_${ANO}.zip`);
try {
  const local = fs.existsSync(zipCvm) ? fs.statSync(zipCvm).mtimeMs : 0;
  if (Date.now() - local > 6 * 3600e3) {
    const urlCvm = `https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/IPE/DADOS/ipe_cia_aberta_${ANO}.zip`;
    const cab = await fetch(urlCvm, { method: 'HEAD', signal: AbortSignal.timeout(20000) }).catch(() => null);
    const daCvm = Date.parse(cab?.ok ? cab.headers.get('last-modified') || '' : '') || null;
    if (!local || !daCvm || daCvm > local) {
      const r = await fetch(urlCvm, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`CVM HTTP ${r.status}`);
      fs.writeFileSync(zipCvm, Buffer.from(await r.arrayBuffer()));
    } else fs.utimesSync(zipCvm, new Date(), new Date()); // conferida agora: a próxima conferência é daqui a 6 horas
  }
} catch (e) { avisar(`base de comunicados da CVM não baixou (${e.message})`); }
const cvmPorCnpj = new Map();
let cvmAte = null;
try {
  const bruto = execFileSync('unzip', ['-p', zipCvm, `ipe_cia_aberta_${ANO}.csv`], { maxBuffer: 80 * 1024 * 1024 }).toString('latin1');
  const linhas = bruto.split(/\r?\n/);
  const cab = linhas[0].split(';');
  const [iC, iCat, iA, iE, iL] = ['CNPJ_Companhia', 'Categoria', 'Assunto', 'Data_Entrega', 'Link_Download'].map((n) => cab.indexOf(n));
  const desde = somaDias(DATA, -25);
  for (const ln of linhas.slice(1)) {
    const c = ln.split(';');
    if (!CATS[c[iCat]] || !c[iE] || c[iE] < desde) continue;
    if (!cvmAte || c[iE] > cvmAte) cvmAte = c[iE];
    const cnpj = String(c[iC]).replace(/\D/g, '');
    if (!cvmPorCnpj.has(cnpj)) cvmPorCnpj.set(cnpj, []);
    cvmPorCnpj.get(cnpj).push({ dt: c[iE], cat: CATS[c[iCat]], assunto: String(c[iA] || '').trim(), link: /^https:\/\/www\.rad\.cvm\.gov\.br\//.test(c[iL]) ? c[iL] : null });
  }
} catch (e) { avisar(`comunicados da CVM fora (${e.message.split('\n')[0]})`); }

/*
 * Plantão de notícias da B3 (17/11/2026, pedido do dono: o card parava na versão semanal da CVM, de dois
 * a nove dias atrás). Os dias depois da base da CVM vêm da lista pública do plantão (agência 18, as
 * companhias), no minuto em que a B3 publica: "PETROBRAS (PETR-N2) - Outros Comunicados ao Mercado -
 * 16/11/26". O código entre parênteses é o prefixo do ticker, ligado à empresa pelo CNPJ do universo.
 * Ficam as categorias que a CVM chama de fato relevante, comunicado ao mercado e aviso aos acionistas
 * (press-release e ata ficam de fora, como na base da CVM). O título da B3 não traz o assunto: a categoria
 * dela, mais específica que a da CVM, vai no lugar ("Apresentação a analistas"). O link é o do documento
 * na CVM, lido da página do item uma vez (cache/b3-plantao.json); sem ele, a página do item na B3.
 * Cancelamento: a B3 publica o aviso "(C)" com o mesmo título, e ele tira a publicação mais recente desse
 * título antes dele (a Caixa Seguridade publicou, cancelou e republicou a apresentação de 16/11 no mesmo
 * minuto). A consulta da B3 vai até 30 dias.
 */
const CATS_B3 = [
  [/^Fato Relevante$/i, 'Fato relevante', ''],
  [/^Aviso aos Acionistas$/i, 'Aviso aos acionistas', ''],
  [/^Aviso aos Acionistas:\s*Subscricao privada$/i, 'Aviso aos acionistas', 'Aviso aos acionistas: subscrição privada'],
  [/^Outros Comunicados ao Mercado$/i, 'Comunicado', ''],
  [/^Apresentacao a analistas/i, 'Comunicado', 'Apresentação a analistas'],
  [/^Esclarecimentos de questionamentos/i, 'Comunicado', 'Esclarecimento sobre questionamento da CVM ou da B3'],
  [/^Alienacao de Participacao Acionaria$/i, 'Comunicado', 'Alienação de participação acionária'],
  [/^Aquisicao de Participacao Acionaria$/i, 'Comunicado', 'Aquisição de participação acionária'],
  [/^Transacao entre Partes Relacionadas$/i, 'Comunicado', 'Transação entre partes relacionadas'],
];
const UA_B3 = { 'User-Agent': 'Mozilla/5.0 (compatible; Prisma research data client)' };
const paginaDoPlantao = (id, quando) => `https://sistemasweb.b3.com.br/PlantaoNoticias/Noticias/Detail?idNoticia=${id}&agencia=18&dataNoticia=${encodeURIComponent(quando)}`;
const cnpjPorPrefixo = new Map(Object.values(uni.empresas).filter((l) => l.cnpj && l.prefixo).map((l) => [l.prefixo, String(l.cnpj).replace(/\D/g, '')]));
const plantao = lerOu('cache/b3-plantao.json', { itens: {} });
plantao.cancelados ||= {};
let plantaoAte = null;
try {
  const de = cvmAte ? somaDias(cvmAte, 1) : somaDias(HOJE, -10);
  if (de <= HOJE) {
    const r = await fetch(`https://sistemasweb.b3.com.br/PlantaoNoticias/Noticias/ListarTitulosNoticias?agencia=18&palavra=&dataInicial=${de}&dataFinal=${HOJE}`, { headers: { ...UA_B3, Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`B3 HTTP ${r.status}`);
    const lista = await r.json();
    if (!Array.isArray(lista)) throw new Error('a B3 não devolveu a lista');
    // A hora da última consulta que deu certo, em Brasília: é até quando o card está em dia.
    plantao.consultadoEm = new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    for (const { NwsMsg: n } of lista) {
      if (!n?.id || plantao.itens[n.id] || !n.dateTime) continue;
      const m = /^(.*?)\s*\(([A-Z][A-Z0-9]{3})(?:-[A-Z0-9]+)?\)\s*-?\s*(.*)$/.exec(String(n.headline || '').trim());
      if (!m || !cnpjPorPrefixo.has(m[2])) continue;
      const catTxt = m[3].replace(/\s*-?\s*\d{2}\/\d{2}\/\d{2,4}.*$/, '').trim();
      const regra = CATS_B3.find(([re]) => re.test(catTxt));
      if (!regra) continue;
      // O título sem as marcas (R), (C) e (N): o aviso de cancelamento repete o do documento cancelado.
      const tit = `${m[2]}|${m[3].replace(/\s*\([RCN]\)/g, '').trim()}`;
      if (/\(C\)/.test(m[3])) { const c = (plantao.cancelados[tit] ||= []); if (!c.includes(n.id)) c.push(n.id); continue; }
      const [dt, hora] = String(n.dateTime).split(' ');
      plantao.itens[n.id] = { id: n.id, quando: n.dateTime, dt, h: String(hora || '').slice(0, 5), cod: m[2], tit, cat: regra[1], assunto: regra[2], link: null };
    }
  }
  // O link do documento na CVM, na página de cada item novo: até 40 por rodada, 4 de cada vez.
  const semLink = Object.values(plantao.itens).filter((x) => !x.link && !x.semLink).sort((a, b) => b.quando.localeCompare(a.quando)).slice(0, 40);
  for (let k = 0; k < semLink.length; k += 4) {
    await Promise.all(semLink.slice(k, k + 4).map(async (x) => {
      try {
        const r = await fetch(paginaDoPlantao(x.id, x.quando), { headers: UA_B3, signal: AbortSignal.timeout(15000) });
        if (!r.ok) return;
        const l = /https:\/\/www\.rad\.cvm\.gov\.br\/ENETWEB\/frmExibirArquivoIPEExterno\.aspx\?ID=\d+(?:&amp;|&)flnk/.exec(await r.text());
        if (l) x.link = l[0].replace(/&amp;/g, '&'); else x.semLink = true;
      } catch { /* fica para a próxima rodada */ }
    }));
  }
  for (const [id, x] of Object.entries(plantao.itens)) if (x.dt < somaDias(HOJE, -30)) delete plantao.itens[id];
  for (const [tit, ids] of Object.entries(plantao.cancelados)) if (!Object.values(plantao.itens).some((x) => x.tit === tit)) delete plantao.cancelados[tit];
  plantao.buscadoEm = new Date().toISOString();
  gravar('cache/b3-plantao.json', plantao);
} catch (e) { avisar(`plantão de notícias da B3 fora (${e.message.split('\n')[0]}); fica o da rodada anterior`); }
// Cada aviso de cancelamento tira a publicação mais recente do mesmo título antes dele.
const canceladosB3 = new Set();
for (const [tit, ids] of Object.entries(plantao.cancelados)) {
  for (const idC of [...ids].sort((a, b) => a - b)) {
    const alvo = Object.values(plantao.itens).filter((x) => x.tit === tit && x.id < idC && !canceladosB3.has(x.id)).sort((a, b) => b.id - a.id)[0];
    if (alvo) canceladosB3.add(alvo.id);
  }
}
// Só os dias que a base da CVM ainda não cobre: os dela têm o assunto. A B3 às vezes reenvia o aviso do
// mesmo documento (o da Cambuci às 19h26 de 16/11 e às 10h25 de 17/11): ele entra uma vez, na primeira.
const docsB3 = new Set();
for (const x of Object.values(plantao.itens).sort((a, b) => a.quando.localeCompare(b.quando) || a.id - b.id)) {
  const cnpj = cnpjPorPrefixo.get(x.cod);
  if (!cnpj || canceladosB3.has(x.id) || (cvmAte && x.dt <= cvmAte) || x.dt < somaDias(HOJE, -25)) continue;
  if (x.link && docsB3.has(x.link)) continue;
  if (x.link) docsB3.add(x.link);
  if (!cvmPorCnpj.has(cnpj)) cvmPorCnpj.set(cnpj, []);
  cvmPorCnpj.get(cnpj).push({ dt: x.dt, h: x.h, cat: x.cat, assunto: x.assunto, link: x.link || paginaDoPlantao(x.id, x.quando), fonte: 'B3' });
  if (!plantaoAte || x.quando > plantaoAte) plantaoAte = x.quando;
}
if (plantaoAte && plantao.consultadoEm > plantaoAte) plantaoAte = plantao.consultadoEm;

// Imprensa: o coletor do Prisma, nas 45 ações mais negociadas, desde dois dias úteis antes. Leva até
// 3 minutos; SITE_SEM_IMPRENSA=1 pula a coleta e usa a anterior (para conferir a tela sem esperar).
let imprensa = lerOu('cache/site-imprensa.json', { itens: [] });
const SEM_IMPRENSA = process.env.SITE_SEM_IMPRENSA === '1';
if (!SEM_IMPRENSA) try {
  const ativos = Object.values(uni.empresas).filter((l) => !l.sucedidaPor && (l.tipo === 'acao' || l.tipo === 'unit') && (l.liquidez || 0) >= 5e7)
    .sort((a, b) => (b.liquidez || 0) - (a.liquidez || 0)).slice(0, 45).map((l) => ({ ticker: l.ticker, nome: l.nome }));
  const coletor = criarColetor({ agora: new Date() });
  const bruto = await Promise.race([coletor.coletar(ativos, new Date(`${somaDias(DATA, -3)}T00:00:00-03:00`)), new Promise((_, rej) => setTimeout(() => rej(new Error('tempo esgotado')), 180000))]);
  const vistos = new Set();
  const itens = (Array.isArray(bruto) ? bruto : []).map((x) => ({ t: x.ticker || x.ativo?.ticker, titulo: String(x.titulo || x.title || '').replace(/\s+/g, ' ').trim(), url: x.url || x.link || '', fonte: x.fonte || '', em: (() => { const d = new Date(x.data || x.dt || ''); return Number.isNaN(d.getTime()) ? null : d.toISOString(); })() }))
    .filter((x) => x.t && x.titulo && /^https:\/\//.test(x.url) && x.em && !vistos.has(x.url.split('?')[0]) && vistos.add(x.url.split('?')[0]));
  if (itens.length) { imprensa = { coletadoEm: new Date().toISOString(), itens }; gravar('cache/site-imprensa.json', imprensa); }
  else avisar('imprensa: nenhuma manchete nova; fica a coleta anterior');
} catch (e) { avisar(`imprensa não coletada (${e.message}); fica a anterior`); }
const imprensaPor = new Map();
for (const x of imprensa.itens || []) { if (!imprensaPor.has(x.t)) imprensaPor.set(x.t, []); imprensaPor.get(x.t).push(x); }
/*
 * Imprensa dos BDRs (16/11/2026): o mesmo coletor, que trata BDR pelo nome da empresa, num passe à parte
 * com tempo e cache próprios (cache/site-imprensa-bdrs.json, refeito a cada 3 horas): um estouro aqui não
 * derruba as manchetes das ações, e as do BDR vão só para a página dele (nem home, nem #/noticias). Fica
 * só veículo brasileiro (o feed da Nasdaq vem em inglês) e só manchete com o nome da empresa no título:
 * "Produtos proibidos pela Anvisa seguem disponíveis em sites de compras" não é do Mercado Livre. Nome
 * que é palavra comum em português (Visa, Moderna) fica sem; "Meta" só com contexto de empresa.
 */
const AMBIGUOS_BDR = new Set(['visa', 'moderna', 'arista', 'sea', 'block', 'target', 'strategy', 'snap']);
const semAcentoS = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function nomeNoTitulo(titulo, termo) {
  const t = semAcentoS(termo).trim();
  if (t.length < 3) return false;
  if (t.toLowerCase() === 'meta') return mencionaMetaEmpresa(titulo);
  const texto = semAcentoS(titulo);
  const borda = (x, flags) => new RegExp(`(?<![\\p{L}\\p{N}])${escRe(x)}(?![\\p{L}\\p{N}])`, flags).test(texto);
  // Uma palavra só: como o nome se escreve, ou em maiúsculas ("NVIDIA"); nome composto, sem distinção.
  return /\s/.test(t) ? borda(t, 'iu') : borda(t, 'u') || borda(t.toUpperCase(), 'u');
}
/*
 * Nome ambíguo com contexto e casa de análise sem a recomendação (pedido do dono, 16/11/2026: "o que ficou
 * sem número"). Visa e Moderna entram com o nome em maiúscula e um contexto de empresa no título ("Arte
 * Moderna" fica de fora); Inter e Stone também ("Inter" sozinho é o time de futebol). Banco lá fora e a XP
 * entram só com notícia deles (lucro, resultado, executivo, aquisição, processo) e sem verbo de recomendação
 * ou de projeção: "JPMorgan mantém Embraer entre preferidas" e "JPMorgan corta previsão" da Pague Menos não
 * são do JPMorgan. Os testes são sobre o título sem acento.
 */
const EMPRESA_RE = /\b(?:lucr\w*|prejuizo|receita|resultado\w*|balanc\w*|trimestre|acao|acoes|CEO|presidente|executiv\w*|demite|demiss\w*|contrata\w*|multa\w*|acordo|processo|investiga\w*|compra|adquire|aquisicao|vende|venda|fusao|dividendos?|recompra|anuncia|lanca|investe|amplia|Nasdaq|NYSE|Wall Street|bolsa|BDRs?)\b/i;
const ouRe = (...rs) => new RegExp(rs.map((r) => r.source).join('|'), 'i');
const REGRAS_BDR = {
  VISA34: { termos: ['Visa'], exige: ouRe(EMPRESA_RE, /\b(?:Mastercard|cartao|cartoes|bandeira|pagamentos?)\b/) },
  M1RN34: { termos: ['Moderna'], exige: ouRe(EMPRESA_RE, /\b(?:vacinas?|imunizantes?|mRNA|farmaceutic\w*|biotec\w*|covid|cancer|Pfizer|FDA)\b/), nega: /\b(?:Arte|Semana|Era|Idade|Musica|Literatura|Arquitetura|Filosofia|Historia) Moderna\b/i },
  STOC34: { termos: ['StoneCo', 'Stone'], exige: ouRe(EMPRESA_RE, /\b(?:StoneCo|STOC34|STNE|maquininhas?|credenciadoras?|adquirencia|pagamentos?|lojistas?)\b/), nega: /\b(?:Rolling|Emma|Sharon|Oliver) Stone\b|\bStone (?:Temple|Roses)\b/i },
  INBR34: { termos: ['Banco Inter', 'Inter&Co', 'Inter'], exige: /\b(?:INBR34|Inter&Co|banco|bancos|inadimplencia|credito|clientes|lucr\w*|resultado\w*|trimestre|ROE|fintech|acoes|Nasdaq)\b/i, nega: /\b(?:Gremio|gremista|colorado|Beira-Rio|Internacional|Brasileirao|Libertadores|Copa|gols?|tecnico|Milao|Serie A|campeonato|partida|jogo|torcida|escalacao|zagueiro|atacante|elenco)\b/i },
  M2ST34: { termos: ['MicroStrategy', 'Michael Saylor'] },
  JPMC34: { termos: ['JPMorgan', 'JP Morgan', 'J.P. Morgan'] }, BOAC34: { termos: ['Bank of America', 'BofA'] }, CTGP34: { termos: ['Citigroup', 'Citi'] },
  GSGI34: { termos: ['Goldman Sachs'] }, XPBR31: { termos: ['XP Inc', 'XP Investimentos', 'XP'] },
  ROXO34: { termos: ['Nubank', 'Nu Holdings'] }, PAGS34: { termos: ['PagSeguro', 'PagBank'] }, BERK34: { termos: ['Berkshire', 'Buffett'] },
};
const CASAS_DE_ANALISE = new Set(['JPMC34', 'BOAC34', 'CTGP34', 'GSGI34', 'MSBR34', 'WFCO34', 'XPBR31']);
const NOTICIA_PROPRIA_RE = /\b(?:lucr\w*|prejuizo|receita|resultado\w*|balanc\w*|trimestre|CEO|presidente|executiv\w*|demite|demiss\w*|contrata\w*|multa\w*|acordo|processo|investiga\w*|adquire|aquisicao|fusao|dividendos?|recompra|acoes d[oa]|Dimon|Solomon|Moynihan|Fraser)\b/i;
const RECOMENDA_RE = /\b(?:recomenda\w*|eleva|rebaixa|reduz|aumenta|mantem|reitera|inicia|ve|preve|previs\w*|projeta|projec\w*|estima|estimativ\w*|espera|calcula|diz|dizem|avalia|aponta|alerta|destaca|indica|elege|escolhe|prefer\w*|otimista|pessimista|preco-alvo|alvo|carteira|segundo|aposta|sugere|top picks?|overweight|underweight|neutr[oa])\b/i;
function manchetePassa(t, titulo) {
  const s = semAcentoS(titulo); const r = REGRAS_BDR[t];
  if (r?.exige && !r.exige.test(s)) return false;
  if (r?.nega && r.nega.test(s)) return false;
  return !CASAS_DE_ANALISE.has(t) || (NOTICIA_PROPRIA_RE.test(s) && !RECOMENDA_RE.test(s));
}
const termosDoBdr = (l) => REGRAS_BDR[l.ticker]?.termos || [...new Set([nomeDaEmpresa(l.ticker, l.nome), ...(NOMES_BDR[l.ticker] || [])].filter(Boolean))]
  .filter((x) => !AMBIGUOS_BDR.has(semAcentoS(x).toLowerCase()));
let imprensaBdr = lerOu('cache/site-imprensa-bdrs.json', { itens: [] });
// Banco lá fora entra com as regras de casa de análise de REGRAS_BDR: até 16/11/2026 ficava de fora.
const bdrsDoSite = Object.values(uni.empresas).filter((l) => l.tipo === 'bdr' && doSite(l) && termosDoBdr(l).length);
if (!SEM_IMPRENSA && (!imprensaBdr.coletadoEm || Date.now() - Date.parse(imprensaBdr.coletadoEm) > 3 * 3600e3)) try {
  const termosPor = new Map(bdrsDoSite.map((l) => [l.ticker, termosDoBdr(l)]));
  const ativos = bdrsDoSite.map((l) => ({ ticker: l.ticker, nome: termosPor.get(l.ticker)[0], aliases: termosPor.get(l.ticker) }));
  const bruto = await Promise.race([criarColetor({ agora: new Date() }).coletar(ativos, new Date(`${somaDias(DATA, -10)}T00:00:00-03:00`)), new Promise((_, rej) => setTimeout(() => rej(new Error('tempo esgotado')), 120000))]);
  const vistos = new Set();
  const itens = (Array.isArray(bruto) ? bruto : []).map((x) => ({ t: x.ticker || x.ativo?.ticker, titulo: String(x.titulo || x.title || '').replace(/\s+/g, ' ').trim(), url: x.url || x.link || '', fonte: x.fonte || '', em: (() => { const d = new Date(x.data || x.dt || ''); return Number.isNaN(d.getTime()) ? null : d.toISOString(); })() }))
    .filter((x) => x.t && x.titulo && /^https:\/\//.test(x.url) && x.em && x.fonte && !/^nasdaq$/i.test(x.fonte) && (termosPor.get(x.t) || []).some((tm) => nomeNoTitulo(x.titulo, tm)) && manchetePassa(x.t, x.titulo)
      && !vistos.has(x.url.split('?')[0]) && vistos.add(x.url.split('?')[0]));
  imprensaBdr = { coletadoEm: new Date().toISOString(), itens };
  gravar('cache/site-imprensa-bdrs.json', imprensaBdr);
} catch (e) { avisar(`imprensa dos BDRs não coletada (${e.message}); fica a anterior`); }
for (const x of imprensaBdr.itens || []) { if (!imprensaPor.has(x.t)) imprensaPor.set(x.t, []); imprensaPor.get(x.t).push(x); }

// ------------------------------------------------------------------ empresas
const IDX = { IBOV: 'Ibovespa', IDIV: 'IDIV', SMLL: 'Small Caps', IBXX: 'IBrX 100' };
const pesoEm = {};
for (const id of Object.keys(IDX)) for (const p of indices.indices?.[id]?.papeis || []) (pesoEm[p.ticker] ||= []).push({ id, nome: IDX[id], peso: rd(p.peso, 3) });
const trimestres = (f) => (f?.historico?.trimestral || []).filter((q) => q.mesesDoFluxo === 3).slice(-8).map((q) => ({ fim: q.fim, receita: q.receita ?? null, lucro: q.lucroControladores ?? q.lucroLiquido ?? null, mEbitda: rd(q.margemEbitda, 4), mLiq: rd(q.margemLiquida, 4) }));
const anuais = (f) => (f?.historico?.anual || []).slice(-6).map((a) => ({
  ano: Number(String(a.fim).slice(0, 4)), receita: a.receita ?? null, lucro: a.lucroControladores ?? a.lucroLiquido ?? null,
  roe: rd(a.roe, 4), mLiq: rd(a.margemLiquida, 4), dle: rd(a.divLiqEbitda, 2), dividaLiquida: a.dividaLiquida ?? null, patrimonio: a.patrimonioLiquido ?? null,
}));
function multiplosNoTempo(f) {
  const m = f?.multiplosNoTempo;
  if (!m?.datas?.length) return null;
  const de = Math.max(0, m.datas.length - 60);
  return { d: m.datas.slice(de), pl: (m.pl || []).slice(de).map((x) => rd(x, 1)), pvp: (m.pvp || []).slice(de).map((x) => rd(x, 2)), evEbitda: (m.evEbitda || []).slice(de).map((x) => rd(x, 1)) };
}
/*
 * Proventos da janela das séries (de datas[0] em diante), [data-com, valor por ação na escala de hoje,
 * pagamento ou null, natureza]: o retorno com proventos e os créditos da carteira do visitante no Meu
 * Prisma (research/meu-prisma.js). O `prov` da tela guarda só os 12 últimos, e num pagador mensal (ITUB4)
 * isso cobre um ano. BDR: os da B3, já na unidade de hoje e sem o imposto de lá; sem eles, os da ficha,
 * como no `prov`. Natureza na chave do engine.js (TIPOS_PROVENTO); subscrição não é dinheiro e fica fora.
 * As duas primeiras posições não mudam de lugar: a página publicada lê [0] e [1].
 */
const NATUREZA_PV = { DIVIDENDO: 'dividendo', JCP: 'jcp', 'REST CAP DIN': 'restituicao' };
function proventosDaJanela(f, ticker, daB3) {
  const linha = (x, valor) => [x.dataCom, rd(valor, 6), x.pagamento || null, NATUREZA_PV[x.tipo]];
  const b3 = (daB3 || []).filter((x) => x.dataCom >= datas[0] && fin(x.valor) && x.valor > 0 && NATUREZA_PV[x.tipo]).map((x) => linha(x, x.valor));
  const ficha = (f?.proventos || []).filter((x) => x.ticker === ticker && x.dataCom >= datas[0] && NATUREZA_PV[x.tipo])
    .map((x) => linha(x, x.valorAjustado ?? x.valor)).filter((x) => fin(x[1]) && x[1] > 0);
  return (b3.length ? b3 : ficha).sort((a, b) => a[0].localeCompare(b[0]));
}
function proventos(f, ticker) {
  const todos = (f?.proventos || []).filter((p) => p.ticker === ticker);
  return {
    hist: todos.filter((p) => p.dataCom >= `${ANO - 2}-01-01`).slice(-12).reverse().map((p) => ({ dataCom: p.dataCom, pagamento: p.pagamento || null, valor: rd(p.valorAjustado ?? p.valor, 4), tipo: p.tipo })),
    fut: todos.filter((p) => p.dataCom >= somaDias(DATA, -7) || (p.pagamento && p.pagamento >= HOJE)).map((p) => ({ dataCom: p.dataCom, pagamento: p.pagamento || null, valor: rd(p.valor, 4), tipo: p.tipo })),
  };
}

const empresas = {};
const seriesPorTicker = {};
/*
 * Uma página do site. A linha é a do universo (a empresa pelo papel mais líquido) ou, desde 24/11/2026, a de
 * uma segunda classe (`l.principal`, de cache/universo-classes.json): nela o preço, os retornos, o risco, os
 * proventos e o DY são da classe; balanços, múltiplos e fatores são da empresa (`fatDe` diz por qual papel os
 * fatores foram medidos), e frases do raio-X, que falam do preço do papel principal, ficam de fora.
 */
function montarEntrada(l) {
  const classe = !!l.principal;
  const f = fichas[l.prefixo];
  const bdr = l.tipo === 'bdr';
  const sec = bdr ? bdrsSec[l.ticker] : null;
  // Balanço da companhia lá fora (SEC, na moeda dela), o resumo que a ficha guarda para o BDR.
  const laFora = bdr && f?.historicoLaFora ? {
    moeda: f.historicoLaFora.moeda || 'USD',
    anual: (f.historicoLaFora.anual || []).map((x) => ({ fim: x.fim, receita: x.receita ?? null, lucro: x.lucro ?? null, ebit: x.ebit ?? null, patrimonio: x.patrimonio ?? null, margemLiquida: rd(x.margemLiquida, 4), roe: rd(x.roe, 4) })),
    trimestral: (f.historicoLaFora.trimestral || []).map((x) => ({ fim: x.fim, receita: x.receita ?? null, lucro: x.lucro ?? null })),
    // Quem só entrega o anual à SEC (20-F): os trimestres vêm de outra fonte, e a página diz qual.
    ...(f.historicoLaFora.trimestralFonte ? { triFonte: { fonte: f.historicoLaFora.trimestralFonte.fonte, anos: f.historicoLaFora.trimestralFonte.conferidoNosExercicios || [], ...(f.historicoLaFora.trimestralFonte.tipo ? { tipo: f.historicoLaFora.trimestralFonte.tipo } : {}) } } : {}),
  } : null;
  const i = l.indicadores || {};
  const a = avaliadas.get(l.ticker);
  const g = guiaPor.get(l.ticker) || null;
  const prov = proventos(f, l.ticker);
  const xb = bdr ? extrasDoBdr(l, sec, laFora, triCvm.get(l.ticker) || null) : null;
  const medida = a ? (a.medidas || []).find((m) => m.principal) || (a.medidas || []).find((m) => m.id === a.regua) : null;
  const balanco = balancoDe.get(l.ticker) || (classe ? balancoDe.get(l.principal) : null);
  const rk2 = l.risco || {};
  empresas[l.ticker] = {
    t: l.ticker, p: l.prefixo, n: (bdr ? nomeDaEmpresa(l.ticker, l.nome) : NOMES[l.ticker] || (classe && NOMES[l.principal])) || tituloDe(l.nome), pregao: l.nome, razao: l.razao, cnpj: l.cnpj,
    ...(classe ? { principal: l.principal, fatDe: l.fatoresDe || l.principal } : {}),
    tipo: l.tipo, ...(bdr ? { us: sec?.tickerEua || null, laFora, ...xb.campos } : {}),
    s: limpoSetor(l.setor), ss: bdr ? xb.ss : limpoSetor(l.subsetor), sg: bdr ? null : limpoSetor(l.segmento), fin: !!l.financeira,
    preco: l.preco, vm: l.valorDeMercado, liq: l.liquidez, acoes: l.acoes, ret: l.retornos || null, retT: l.retornosTotais || null,
    ind: {
      pl: rd(i.pl, 2), pvp: rd(i.pvp, 2), evEbitda: rd(i.evEbitda, 2), dy: rd(i.dy, 4), roe: rd(i.roe, 4), roic: rd(i.roic, 4),
      mLiq: rd(i.margemLiquida, 4), mEbitda: rd(i.margemEbitda, 4), mBruta: rd(i.margemBruta, 4), dle: rd(i.divLiqEbitda, 2), divLiqPl: rd(i.divLiqPl, 2),
      cagrL5: rd(i.cagrLucro5, 4), cagrR5: rd(i.cagrReceita5, 4), payout: rd(i.payout, 4), lpa: rd(i.lpa, 2), vpa: rd(i.vpa, 2), liqCorrente: rd(i.liquidezCorrente, 2),
      receita12m: i.receita12m ?? null, lucro12m: i.lucro12m ?? null, ebitda12m: i.ebitda12m ?? null, dividaLiquida: i.dividaLiquida ?? null, proventos12m: rd(i.proventos12m, 4),
      // Financeira: o ativo sobre o patrimônio (no lugar da dívida sobre EBITDA). Patrimônio negativo
      // (McDonald's, Booking): a marca e o retorno sobre o ativo, no lugar do ROE.
      ...(l.financeira && i.patrimonio > 0 && i.ativoTotal > 0 ? { alav: rd(i.ativoTotal / i.patrimonio, 1) } : {}),
      ...(i.patrimonio < 0 ? { pln: 1, roa: rd(i.roa, 4) } : {}),
    },
    base: l.baseIndicadores || null,
    risco: l.risco ? { vol1a: rd(rk2.vol1a, 4), beta1a: rd(rk2.beta1a, 2), min52: rk2.min52, max52: rk2.max52, dd: rd(rk2.drawdownAtual, 4), ddMax: rd(rk2.drawdownMax5a, 4), mm200: rk2.mm200, acimaMm200: rk2.acimaMm200 } : null,
    fat: l.fatores || null,
    sc: l.scores ? { piotroski: l.scores.piotroski, piotroskiMax: l.scores.piotroskiMax, altman: rd(l.scores.altman, 2), altmanZona: l.scores.altmanZona } : null,
    pctSetor: classe ? null : l.percentisSetor || null,
    v: a ? {
      // O site mostra o cálculo do Sistema (o sugerido), sem o veredito que a equipe grava por cima
      // na tela do Sistema: no público a palavra da equipe é a recomendação do Guia, e as duas
      // juntas davam "compra" e "armadilha" da mesma casa para a mesma ação (16/11/2026).
      veredito: a.fora?.length ? null : a.sugerido, regua: a.regua, rotulo: String(a.rotuloAtual || '').replace(/(\d{4})E/, '$1 projetado'),
      atual: rd(medida?.atual ?? a.atual, 2), mediana: rd(medida?.mediana ?? a.mediana, 2), desconto: rd(medida?.desconto ?? a.desconto, 4),
      historia: a.historia, trimestre: a.trimestre, lucro: a.lucro, juros: rd(a.juros, 4), dolar: rd(a.dolar, 4), sensivel: a.sensivel, cenarios: a.cenarios,
      fora: !!a.fora?.length, explicacao: explicacao(a),
    } : null,
    guia: g ? { livro: g.livro, rec: REC[g.rec] || null, alvo: g.alvo, alvoEm: g.alvoEm, faixa: g.faixa, potencial: fin(g.alvo) && l.preco > 0 ? rd(g.alvo / l.preco - 1, 4) : null } : null,
    tri: bdr ? xb.tri : trimestres(f), anual: bdr ? [] : anuais(f), mt: bdr ? mtDoBdr(sec) : multiplosNoTempo(f),
    dyAno: ((classe ? l.dyPorAno : f?.dyPorAno) || []).slice(-6).map((x) => ({ ano: x.ano, dy: rd(x.dy, 4), valor: rd(x.valor, 4), parcial: !!x.parcial })),
    // BDR: os proventos da B3; a AURA33 tinha os da ficha e fica com eles se a B3 não trouxer nada.
    prov: bdr && (xb.prov.length || !prov.hist.length) ? xb.prov : prov.hist, provFut: bdr && (xb.provFut.length || !prov.fut.length) ? xb.provFut : prov.fut,
    pv: proventosDaJanela(f, l.ticker, bdr ? sec?.proventosB3 : null),
    // Desdobramento, grupamento e bonificação, [data-limite, fator, descrição], na regra do aplicarAjustes:
    // até a data-limite o preço vezes o fator está na escala de hoje (e a quantidade dividida por ele). A
    // Minha Carteira leva a compra antiga para a escala da série com isso. Vão TODOS os da base, não só os
    // da janela (17/11/2026): a importação junta os negócios de antes da janela numa posição inicial no
    // primeiro pregão dela, e a quantidade e o preço médio dependem dos eventos entre um e outro.
    ev: ajustesDoPapel(eventos.series[l.ticker]).map((a) => [a.ate, a.fator, a.descricao || null]),
    raioX: classe ? [] : (f?.raioX || []).filter((x) => !deTerceiro(x.texto)).slice(0, 7),
    piotroski: f?.piotroski?.criterios ? f.piotroski.criterios.map((c) => ({ rotulo: c.rotulo, ok: !!c.ok })) : null,
    indices: pesoEm[l.ticker] || [],
    cvm: (cvmPorCnpj.get(String(l.cnpj || '').replace(/\D/g, '')) || []).filter((x) => x.link).sort((x, y) => `${y.dt} ${y.h || ''}`.localeCompare(`${x.dt} ${x.h || ''}`)).slice(0, 8)
      .map((x) => ({ ...x, nome: l.razao || l.nome })),
    imprensa: (imprensaPor.get(l.ticker) || (classe ? imprensaPor.get(l.principal) : null) || []).sort((x, y) => String(y.em).localeCompare(String(x.em))).slice(0, 6),
    proximoBalanco: balanco ? { data: balanco.data, hora: balanco.hora || null, periodo: balanco.periodo || null } : null,
  };
  const s = alinhada(l.ticker);
  if (s) seriesPorTicker[l.ticker] = s;
}
for (const l of Object.values(uni.empresas)) if (doSite(l)) montarEntrada(l);
// Segundas classes com liquidez de página e a empresa no site; cada classe aponta para as outras.
for (const c of Object.values(classesUni)) if (doSite(c) && !empresas[c.ticker] && empresas[c.principal]) montarEntrada(c);
{
  const porEmpresa = new Map();
  for (const e of Object.values(empresas)) if (e.tipo !== 'bdr') { if (!porEmpresa.has(e.p)) porEmpresa.set(e.p, []); porEmpresa.get(e.p).push(e.t); }
  for (const ts of porEmpresa.values()) {
    if (ts.length < 2) continue;
    for (const t of ts) {
      empresas[t].outras = ts.filter((x) => x !== t);
      // "ON NM", "PN N1", "UNT N2": a classe, sem o segmento de listagem.
      const esp = String(uni.papeis?.[t]?.especi || classesUni[t]?.especi || '').trim().split(/\s+/)[0];
      if (esp) empresas[t].classe = esp === 'UNT' ? 'Unit' : esp;
    }
  }
}

// ------------------------------------------------------------------ benchmarks e mercado
const benchmarks = {};
for (const t of Object.keys(BENCH)) { const s = alinhada(t); if (s) benchmarks[t] = { nome: BENCH[t], c: s }; }
{
  const taxa = new Map(cdi.d.map((d, i) => [d, cdi.t[i]]));
  let idx = 1;
  benchmarks.CDI = { nome: 'CDI', c: datas.map((d, k) => { if (k > 0) idx *= 1 + (taxa.get(d) || 0); return rd(idx * 100, 4); }) };
}
const mapaIbov = (indices.indices?.IBOV?.papeis || []).map((x) => ({ t: x.ticker, n: NOMES[x.ticker] || tituloDe(uni.empresas[x.ticker.slice(0, 4)]?.nome || x.nome), peso: x.peso, d1: d1De(x.ticker), s: limpoSetor(uni.empresas[x.ticker.slice(0, 4)]?.setor || null) }));
const setores = {};
for (const l of Object.values(uni.empresas)) {
  if (l.sucedidaPor || !(l.tipo === 'acao' || l.tipo === 'unit') || !l.setor || !fin(l.valorDeMercado) || !((l.liquidez || 0) >= 1e6)) continue;
  const s = (setores[l.setor] ||= { setor: limpoSetor(l.setor), vm: 0, d1: 0, m1: 0, a1: 0, n: 0 });
  const w = l.valorDeMercado;
  s.vm += w; s.n += 1; s.d1 += w * (l.retornos?.d1 || 0); s.m1 += w * (l.retornos?.m1 || 0); s.a1 += w * (l.retornos?.a1 || 0);
}
const listaSetores = Object.values(setores).map((s) => ({ setor: s.setor, n: s.n, vm: s.vm, d1: rd(s.d1 / s.vm, 5), m1: rd(s.m1 / s.vm, 4), a1: rd(s.a1 / s.vm, 4) })).sort((a, b) => b.vm - a.vm);
const diario = vmerc.diario || {};
const nd = (diario.datas || []).length;
const deD = Math.max(0, nd - 260);
const ibovSerie = macro.bolsa?.serie || [];
// `let`: a cotação do dia (aplicarCotacaoDoDia) troca estes pelos de hoje.
let ibovNivel = macro.bolsa?.ibovespa?.valor ?? null;
let ibovD1 = ibovNivel && ibovSerie.length > 1 ? ibovNivel / ibovSerie[ibovSerie.length - 2].valor - 1 : null;
const diSerie = (agora?.diSerie || []).map((x) => ({ data: x.data, f31: x.contratos?.DI1F31 ?? null }));
let di31 = agora?.di?.DI1F31 ?? null;
let di31D = fin(di31) && diSerie.length > 1 && fin(diSerie[diSerie.length - 2].f31) ? di31 - diSerie[diSerie.length - 2].f31 : null;
const usdSer = (diario.usd || []).filter(fin);
/*
 * Dólar do pregão DATA, só de PTAX observada. A série diária do Sistema de valor anda com o arquivo
 * do Tesouro: costuma terminar um dia antes e repete o valor anterior em dia sem PTAX. Por ela, o
 * fechamento de 13/11/2026 saiu com a PTAX e a variação de 12/11 ("avançou 0,97%, a R$ 5,61"; foi
 * 0,67% a R$ 5,65). Fonte: as últimas PTAX do SGS 1; com o BCB fora, a do painel da BW, e a anterior
 * da série (repetir o valor ali não atrapalha: é a última PTAX antes do pregão). Sem PTAX do
 * pregão, o texto não dá variação do dólar.
 */
const ptax = await ptaxRecentes();
if (!ptax.has(DATA) && macro.cambio?.ptax?.data === DATA && fin(macro.cambio.ptax.valor)) ptax.set(DATA, macro.cambio.ptax.valor);
const usdDoDia = ptax.get(DATA) ?? null;
const usdAntes = [...ptax.keys()].filter((d) => d < DATA).sort().map((d) => ptax.get(d)).pop()
  ?? (diario.datas || []).map((d, i) => [d, diario.usd?.[i]]).filter(([d, v]) => d < DATA && fin(v)).pop()?.[1] ?? null;
let usd = usdDoDia ?? usdSer[usdSer.length - 1] ?? vigente?.usd;
let usdD1 = fin(usdDoDia) && fin(usdAntes) ? usdDoDia / usdAntes - 1 : null;
/*
 * S&P 500 da faixa do topo: o índice, não o IVVB11 (que é o ETF em reais e mistura dólar). Yahoo
 * (^GSPC, atraso de 15 min no pregão, fechamento depois), com o FRED do painel da BW de reserva, que
 * chega um dia atrás. Sem os dois, a faixa fica sem o S&P. O Yahoo vai pelo buscador do macOS
 * (scripts/_yahoo-apple.mjs) desde 24/11/2026: o fetch do Node levava 429 e a faixa caía no FRED.
 */
async function sp500() {
  try {
    const url = (host) => `https://${host}.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=1d&range=5d`;
    const res = (await jsonDoYahoo([url('query1'), url('query2')], { tentativas: 2, espera: 500 }))?.chart?.result?.[0];
    const m = res?.meta;
    // `chartPreviousClose` é o fechamento de ANTES da janela de 5 dias, não o da véspera (dava +2,51%
    // num dia de -0,40%). A véspera é o último fechamento diário de data anterior à da cotação.
    const dia = fin(m?.regularMarketTime) ? new Date(m.regularMarketTime * 1000).toISOString().slice(0, 10) : null;
    const fech = (res?.timestamp || []).map((t, i) => [new Date(t * 1000).toISOString().slice(0, 10), res.indicators?.quote?.[0]?.close?.[i]]);
    const vespera = fech.filter(([d, v]) => d < dia && fin(v)).pop()?.[1];
    if (fin(m?.regularMarketPrice) && fin(vespera) && vespera > 0) {
      return { valor: m.regularMarketPrice, d1: m.regularMarketPrice / vespera - 1, data: dia, fonte: 'Yahoo' };
    }
  } catch { /* reserva abaixo */ }
  const ser = macro.internacional?.sp500?.serie || [];
  if (ser.length > 1) return { valor: ser.at(-1).valor, d1: ser.at(-1).valor / ser.at(-2).valor - 1, data: ser.at(-1).data, fonte: 'FRED' };
  return null;
}
const spx = await sp500();
// Focus: o do painel da BW é o da rodada da noite; o boletim de segunda sai às 8h30 (16/11/2026: a
// abertura e as rodadas do dia usavam o da semana anterior). Busca o mais novo e fica com ele se for
// mais recente; sem rede, fica o do painel.
let focusNovo = null;
try {
  const f = await focusDoBcb(HOJE, { tentativas: 1, tempo: 20000 });
  if (f?.datas?.hoje && (!macro.focus?.datas?.hoje || f.datas.hoje > macro.focus.datas.hoje)) focusNovo = f;
} catch (e) { avisar(`Focus do BCB não veio (${e.message}); fica o do painel`); }

const mercado = {
  data: DATA, selic: macro.juros?.selic?.valor ?? null, ipca12: macro.inflacao?.ipca12?.valor ?? null,
  // O IPCA do mês vem com a data de referência: a tela escreve o nome do mês a partir dela.
  ipcaMes: macro.inflacao?.ipcaMes?.valor ?? null, ipcaMesRef: macro.inflacao?.ipcaMes?.data || null,
  focus: focusNovo || macro.focus || null, pib: macro.atividade?.pib || null, curva: macro.juros?.curvaAtual || null,
  di: agora?.di || null, di31, di31D, diSerie, usd, usdD1,
  sp500: spx ? { valor: rd(spx.valor, 2), d1: rd(spx.d1, 5), data: spx.data } : null,
  diario: nd ? { d: diario.datas.slice(deD), pre5: (diario.pre5 || []).slice(deD).map((x) => rd(x, 3)), usd: (diario.usd || []).slice(deD).map((x) => rd(x, 4)) } : null,
  ibovNivel, ibovD1: rd(ibovD1, 5), ibovSerie: ibovSerie.map((x) => [x.data, x.valor]), ibovMaxima: macro.bolsa?.maxima || null,
  amplitude: uni.mercado?.amplitude || null, ibov: mapaIbov, setores: listaSetores, resumoValor: resumoPublico,
  cenario: vigente,
  // Gatilho do cenário A (DI de jan/2031) e a janela da história da régua, para os textos da tela.
  gatilhoA: fin(regras.cenarios?.A?.di) ? regras.cenarios.A.di : null,
  historiaDe: ANO - 5, historiaAte: ANO - 1,
};

/**
 * Põe a cotação do dia (`vivo`) no que o site mostra: preço, variação e retornos das ações (os de
 * prazo compostos com o dia), valor de mercado e potencial do alvo; mapa do Ibovespa, setores,
 * amplitude, Ibovespa, DI e PTAX; e um ponto de hoje em todas as séries alinhadas a `datas`.
 */
function aplicarCotacaoDoDia() {
  const daB3 = (t) => vivo.q.get(t) || null;
  for (const e of Object.values(empresas)) {
    const x = daB3(e.t);
    if (!x) continue;
    const fator = 1 + x.d1;
    e.preco = x.preco;
    // Vela de hoje do gráfico avançado (comVelaDoDia, research/app.js): abertura, máxima, mínima, último e o
    // fechamento anterior da B3, juntos, porque o navegador troca `preco` e `ret.d1` de 5 em 5 minutos.
    if (fin(x.o)) e.vela = [x.o, x.h, x.l, x.preco, rd(x.preco / fator, 4)];
    // `ret` e `retT` são os objetos do universo: troca por cópias em vez de mexer neles.
    if (e.ret) e.ret = Object.fromEntries(Object.entries(e.ret).map(([k, v]) => [k, k === 'd1' ? x.d1 : fin(v) ? (1 + v) * fator - 1 : v]));
    if (e.retT) e.retT = Object.fromEntries(Object.entries(e.retT).map(([k, v]) => [k, fin(v) ? (1 + v) * fator - 1 : v]));
    if (fin(e.vm)) e.vm = Math.round(e.vm * fator);
    if (e.guia && fin(e.guia.alvo)) e.guia.potencial = rd(e.guia.alvo / e.preco - 1, 4);
  }
  if (datas[datas.length - 1] < HOJE) {
    datas.push(HOJE);
    for (const [t, s] of Object.entries(seriesPorTicker)) { const x = daB3(t); const ult = s[s.length - 1]; s.push(ult == null ? null : rd(x ? ult * (1 + x.d1) : ult, 2)); }
    for (const [t, b] of Object.entries(benchmarks)) {
      const ult = b.c[b.c.length - 1];
      if (t === 'CDI') { b.c.push(rd(ult * (1 + (cdi.t[cdi.t.length - 1] || 0)), 4)); continue; }
      const x = daB3(t);
      b.c.push(rd(x ? ult * (1 + x.d1) : ult, 2));
    }
  }
  for (const m of mapaIbov) { const x = daB3(m.t); m.d1 = x ? rd(x.d1, 5) : null; }
  // Setores e amplitude refeitos com a variação de hoje, entre as mesmas líquidas de antes.
  const soma = new Map();
  for (const l of Object.values(uni.empresas)) {
    if (l.sucedidaPor || !(l.tipo === 'acao' || l.tipo === 'unit') || !l.setor || !fin(l.valorDeMercado) || !((l.liquidez || 0) >= 1e6)) continue;
    const a = soma.get(limpoSetor(l.setor)) || { vm: 0, d1: 0 };
    a.vm += l.valorDeMercado; a.d1 += l.valorDeMercado * (daB3(l.ticker)?.d1 || 0);
    soma.set(limpoSetor(l.setor), a);
  }
  for (const s of listaSetores) { const a = soma.get(s.setor); if (a?.vm) s.d1 = rd(a.d1 / a.vm, 5); }
  // Amplitude é da bolsa brasileira: as mesmas ações e units de antes, sem BDR.
  const noPregao = Object.values(empresas).filter((e) => e.tipo !== 'bdr').map((e) => daB3(e.t)).filter(Boolean);
  mercado.amplitude = {
    data: HOJE, papeis: noPregao.length, altas: noPregao.filter((x) => x.d1 > 0).length, baixas: noPregao.filter((x) => x.d1 < 0).length,
    estaveis: noPregao.filter((x) => x.d1 === 0).length, acimaMm200Pct: uni.mercado?.amplitude?.acimaMm200Pct ?? null,
  };
  const ib = daB3('IBOV');
  // Contra o nosso último nível quando a referência da B3 é ele: a variação do índice lá vem com duas casas.
  const variacao = fin(ibovNivel) && Math.abs(ib.preco / (1 + ib.d1) / ibovNivel - 1) < 0.001 ? ib.preco / ibovNivel - 1 : ib.d1;
  ibovNivel = ib.preco; ibovD1 = variacao;
  mercado.ibovNivel = ibovNivel; mercado.ibovD1 = rd(ibovD1, 5);
  if (mercado.ibovSerie.length && mercado.ibovSerie[mercado.ibovSerie.length - 1][0] < HOJE) mercado.ibovSerie.push([HOJE, ibovNivel]);
  if (fin(vivo.di31)) {
    // O painel da BW também guarda o último negócio do DI: pontos-base contra o dia anterior dele.
    const antes = [...diSerie].reverse().find((x) => x.data < HOJE && fin(x.f31));
    di31 = vivo.di31; di31D = antes ? di31 - antes.f31 : null;
    if (!diSerie.length || diSerie[diSerie.length - 1].data < HOJE) diSerie.push({ data: HOJE, f31: di31 });
    mercado.di31 = di31; mercado.di31D = di31D;
  }
  if (fin(vivo.ptax)) { usdD1 = fin(usd) ? vivo.ptax / usd - 1 : null; usd = vivo.ptax; mercado.usd = usd; mercado.usdD1 = usdD1; }
}
if (vivo && MODO === 'fechamento') {
  aplicarCotacaoDoDia();
  // Sem o DI ou a PTAX de hoje, o fechamento não pode contar a variação de ontem como a de hoje.
  if (!fin(vivo.di31)) { di31D = null; mercado.di31D = null; }
  if (!fin(vivo.ptax)) { usdD1 = null; mercado.usdD1 = null; }
  DIA = HOJE; PROX = proximoDiaUtil(HOJE); mercado.data = HOJE;
}

// ------------------------------------------------------------------ carteiras da casa
const cdiTaxa = new Map(cdi.d.map((d, i) => [d, cdi.t[i]]));
const carteiras = [];
const mesSeguinte = (m) => { const [a, mm] = m.split('-').map(Number); return mm === 12 ? `${a + 1}-01` : `${a}-${String(mm + 1).padStart(2, '0')}`; };
for (const c of casa.carteiras) {
  const tx = casa.transacoes.filter((t) => t.carteiraId === c.id);
  // Proventos de 12 meses pela data com, a mesma janela do número do topo (365 dias corridos): o mês a
  // mês tem as duas pontas parciais, e as somas por mês e por papel fecham com o total.
  const p12 = tx.filter((t) => t.tipo === 'provento' && t.dt > somaDias(DATA, -365) && t.dt <= DATA)
    .map((t) => ({ t: t.ticker, m: t.dt.slice(0, 7), v: fin(t.valor) ? t.valor : (t.qtd || 0) * (t.preco || 0) }));
  const total12 = p12.reduce((s, p) => s + p.v, 0);
  const meses12 = [];
  for (let m = somaDias(DATA, -364).slice(0, 7); m <= DATA.slice(0, 7); m = mesSeguinte(m)) meses12.push(m);
  const porPapel12 = new Map();
  for (const p of p12) porPapel12.set(p.t, (porPapel12.get(p.t) || 0) + p.v);
  const series = {}; const cot = {};
  for (const t of new Set(tx.map((x) => x.ticker).filter(Boolean))) { const h = cotahist.series[t] || serieBruta(t); if (!h) continue; series[t] = { d: h.d, c: h.c }; cot[t] = { ticker: t, preco: h.c[h.c.length - 1] }; }
  const { pontos } = serieDiaria(tx, series, { ate: DATA, precosAtuais: Object.fromEntries(Object.entries(cot).map(([t, x]) => [t, x.preco])) });
  const pos = posicoesAtuais(tx, cot);
  const pts = pontos.filter((p) => p.dt <= DATA).map((p) => ({ d: p.dt, a: rd(p.acumulado, 5), v: rd(p.patrimonio, 2) }));
  if (!pts.length) continue;
  const mensais = []; let base = 0; let mes = null; let ultimo = 0;
  for (const p of pts) { const m = p.d.slice(0, 7); if (mes && m !== mes) { mensais.push({ mes, r: rd((1 + ultimo) / (1 + base) - 1, 5) }); base = ultimo; } mes = m; ultimo = p.a; }
  if (mes) mensais.push({ mes, r: rd((1 + ultimo) / (1 + base) - 1, 5), parcial: true });
  const bench = {};
  for (const b of c.benchmarks || []) {
    if (b === 'cdi') { let idx = 1; const out = []; for (const p of pts) { if (out.length) idx *= 1 + (cdiTaxa.get(p.d) || 0); out.push(rd(idx - 1, 5)); } bench.cdi = { nome: 'CDI', a: out }; continue; }
    const etf = { ibov: 'BOVA11', idiv: 'DIVO11', sp500: 'IVVB11' }[b];
    const s = etf && serieAjustada(etf); if (!s) continue;
    const m = new Map(s.d.map((d, i) => [d, s.c[i]])); let b0 = null; let ult = null;
    bench[b] = { nome: { ibov: 'Ibovespa', idiv: 'IDIV', sp500: BENCH.IVVB11 }[b], a: pts.map((p) => { const v = m.get(p.d); if (fin(v)) ult = v; if (b0 == null && ult != null) b0 = ult; return b0 ? rd(ult / b0 - 1, 5) : 0; }) };
  }
  carteiras.push({
    id: c.id, nome: c.nome, cor: c.cor, criadaEm: c.criadaEm, desde: pts[0].d, patrimonio: rd(pts[pts.length - 1].v, 2), acumulado: pts[pts.length - 1].a,
    pontos: pts.map((p) => [p.d, p.a]), bench, mensais,
    composicao: (pos.abertas || []).filter((p) => p.qtd > 1e-9 && p.ticker !== 'CAIXA').map((p) => ({ t: p.ticker, peso: rd(p.peso, 4), resultado: rd(p.retornoTotalPct, 4) })).sort((a, b) => b.peso - a.peso),
    proventos12m: rd(total12, 2),
    // dy: proventos de 12 meses sobre o patrimônio de hoje, como o relatório da casa publica.
    prov12: { de: somaDias(DATA, -364), ate: DATA, n: p12.length, dy: pts[pts.length - 1].v > 0 ? rd(total12 / pts[pts.length - 1].v, 4) : null,
      meses: meses12.map((m) => [m, rd(p12.filter((p) => p.m === m).reduce((s, p) => s + p.v, 0), 2)]),
      papeis: [...porPapel12].sort((a, b) => b[1] - a[1]).map(([t, v]) => [t, rd(v, 2)]) },
    ultimoRebalanceamento: tx.filter((t) => t.tipo === 'compra' || t.tipo === 'venda').map((t) => t.dt).sort().pop() || null,
  });
}

// ------------------------------------------------------------------ abertura e fechamento (automáticos)
// O fechamento fala da bolsa brasileira: BDR fica fora das maiores altas e baixas do dia.
const liquidas = Object.values(empresas).filter((e) => e.tipo !== 'bdr' && fin(e.ret?.d1) && (e.liq || 0) >= 5e6 && e.preco >= 1);
const altas = [...liquidas].sort((a, b) => b.ret.d1 - a.ret.d1).slice(0, 5);
const baixas = [...liquidas].sort((a, b) => a.ret.d1 - b.ret.d1).slice(0, 5);
const setoresDia = listaSetores.filter((s) => fin(s.d1)).sort((a, b) => b.d1 - a.d1);
const amp = mercado.amplitude || {};
const doDia = (d) => agenda.filter((e) => e.data === d);
const balancosDia = doDia(DIA).filter((e) => e.tipo === 'balanco' && e.pais === 'BR');
const aposFechamento = balancosDia.filter((e) => /após/.test(e.hora || ''));
const agendaProx = doDia(PROX);
const minusculo = (t) => (/^\p{Lu}\p{Ll}/u.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
// Nome curto de indicador para o título ("Varejo, PPI americano e Cosan no radar").
function noTitulo(e) {
  const t = e.titulo;
  if (/Ata do Copom/i.test(t)) return 'Ata do Copom';
  if (/Copom/i.test(t)) return 'Copom';
  if (/FOMC|\bFed\b/i.test(t)) return /Ata/i.test(t) ? 'Ata do Fed' : 'Fed';
  if (/varejo/i.test(t)) return 'Varejo';
  if (/PPI/.test(t)) return 'PPI americano';
  if (/CPI/.test(t)) return 'CPI americano';
  if (/payroll/i.test(t) || (/emprego/i.test(t) && e.pais === 'US')) return 'Payroll';
  if (/IPCA-15/.test(t)) return 'IPCA-15';
  if (/IPCA/.test(t)) return 'IPCA';
  if (/Focus/i.test(t)) return 'Focus';
  if (/IBC-Br/i.test(t)) return 'IBC-Br';
  if (/PIB|GDP/i.test(t)) return e.pais === 'US' ? 'PIB americano' : 'PIB';
  return t.replace(/ de (janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)( de \d{4})?$/i, '');
}
/** "09:00" vira "9h", "10:30" vira "10h30"; horário que não é de relógio fica de fora. */
const hora = (h) => (/^\d{1,2}:\d{2}$/.test(h || '') ? `${Number(h.slice(0, 2))}h${h.slice(3) === '00' ? '' : h.slice(3)}` : null);
const ondeE = (e) => (e.pais === 'US' ? 'EUA' : e.fonte || 'Brasil');
// Balanço da maior empresa primeiro: é por ela que o leitor procura.
const vmDe = (e) => (e.ticker && empresas[e.ticker]?.vm) || 0;
const porTamanho = (lista) => [...lista].sort((a, b) => vmDe(b) - vmDe(a));
const sobeOuCai = (v, sobe, cai) => (v >= 0 ? sobe : cai);
function fraseSetores() {
  const sobe = setoresDia.filter((x) => x.d1 > 0.0005);
  const piores = setoresDia.filter((x) => x.d1 < -0.0005).slice(-2).reverse();
  const cai = piores.length ? `${listaE(piores.map((x) => `${x.setor} (${pctS(x.d1, 1)})`))} ${piores.length > 1 ? 'foram os que mais caíram' : 'foi o que mais caiu'}` : '';
  if (!sobe.length) return `Nenhum setor fechou no positivo${cai ? `; ${cai}` : ''}.`;
  if (sobe.length === 1) {
    // BDR usa a mesma classificação da B3, mas não puxa setor da bolsa brasileira.
    const doSetor = Object.values(empresas).filter((e) => e.tipo !== 'bdr' && e.s === sobe[0].setor && fin(e.ret?.d1));
    const lider = doSetor.sort((a, b) => (b.vm || 0) * b.ret.d1 - (a.vm || 0) * a.ret.d1)[0];
    return `Só ${sobe[0].setor} fechou no positivo (${pctS(sobe[0].d1, 1)})${lider ? `, puxado por ${lider.n} (${pctS(lider.ret.d1, 1)})` : ''}${cai ? `; ${cai}` : ''}.`;
  }
  return `${listaE(sobe.slice(0, 2).map((x) => `${x.setor} (${pctS(x.d1, 1)})`))} foram os setores que mais subiram${cai ? `; ${cai}` : ''}.`;
}
// O IPCA divulgado no dia, se o mês do título bater com o dado do Banco Central.
function frasePrecos() {
  const ipca = doDia(DIA).find((e) => /^IPCA de/i.test(e.titulo));
  const m = ipca && MESES.indexOf(ipca.titulo.replace(/^IPCA de\s+/i, '').toLowerCase());
  if (!ipca || m < 0 || !mercado.ipcaMesRef || !fin(mercado.ipcaMes) || Number(mercado.ipcaMesRef.slice(5, 7)) !== m + 1) return '';
  return ` Pela manhã, o IBGE divulgou o IPCA de ${MESES[m]}: ${nf(2).format(mercado.ipcaMes)}% no mês e ${nf(2).format(mercado.ipca12)}% em 12 meses.`;
}
const lider = altas[0];
const macroProx = agendaProx.filter((e) => e.tipo !== 'balanco');
const balProx = porTamanho(agendaProx.filter((e) => e.tipo === 'balanco' && e.pais === 'BR'));
const durante = porTamanho(balancosDia.filter((e) => !/após/.test(e.hora || '')));
const depois = porTamanho(aposFechamento);
/*
 * Os números do pregão de que o texto fala, guardados no próprio post (17/11/2026: a capa do fechamento de
 * segunda saiu com o Ibovespa de terça, +0,46%, debaixo do título "Ibovespa cai 1,83%"). Durante o pregão as
 * rodadas do site e o navegador trocam `mercado` pelo de hoje, ao vivo; a capa desenha com isto, não com ele.
 * Tirada na hora em que o post é montado: o fechamento ao vivo já tem a cotação de hoje (é o dia dele), e a
 * abertura das rodadas do dia é montada antes de a cotação de hoje entrar (fala do pregão anterior).
 */
const numerosDoPregao = () => ({
  data: DIA, ibovNivel: rd(ibovNivel, 2), ibovD1: rd(ibovD1, 5),
  di31: fin(di31) ? rd(di31, 3) : null, di31D: fin(di31D) ? rd(di31D, 3) : null,
  usd: fin(usd) ? rd(usd, 4) : null, usdD1: fin(usdD1) ? rd(usdD1, 5) : null,
  amplitude: mercado.amplitude ? { altas: mercado.amplitude.altas, baixas: mercado.amplitude.baixas, papeis: mercado.amplitude.papeis } : null,
  serie: (mercado.ibovSerie || []).filter(([d]) => d <= DIA).slice(-60),
});
const fechamento = {
  id: `fechamento-${DIA}`, tipo: 'Fechamento', data: DIA, hora: '18:30', mercado: numerosDoPregao(),
  titulo: `Ibovespa ${sobeOuCai(ibovD1, 'avança', 'recua')} ${pctT(ibovD1, 1)}${fin(di31D) && Math.abs(di31D) >= 0.1 ? (di31D > 0 ? ' com juros em alta' : ' com juros em queda') : ''}; ${lider.n} ${lider.ret.d1 >= 0.08 ? 'dispara' : 'sobe'} ${pctT(lider.ret.d1, 0)}`,
  // A PTAX do dia sai por volta das 13h; sem ela (fechamento ao vivo com o BCB fora), o dólar fica de fora.
  // Até 18/11/2026 eram só nível, juros e dólar; com as quatro linhas do quadro da home, a amplitude e os extremos do dia.
  linhaFina: `O índice fechou aos ${numT(ibovNivel)} pontos${amp.altas || amp.baixas ? `, com ${amp.altas} ações em alta e ${amp.baixas} em queda` : ''}.${fin(di31D) ? ` O DI de janeiro de 2031 ${sobeOuCai(di31D, 'subiu', 'caiu')} ${numT(Math.abs(di31D) * 100)} pontos-base, para ${nf(2).format(di31)}%${fin(usdD1) ? ',' : '.'}` : ''}${fin(usdD1) ? `${fin(di31D) ? ' e o dólar' : ' O dólar'} ${sobeOuCai(usdD1, 'avançou', 'recuou')} ${pctT(usdD1, 2)}, a ${brlT(usd, 2)}.` : ''}${altas.length && baixas.length ? ` A maior alta foi de ${altas[0].n} (${pctS(altas[0].ret.d1, 1)}), e a maior queda, de ${baixas[0].n} (${pctS(baixas[0].ret.d1, 1)}).` : ''}`,
  corpo: [
    `${amp.baixas > amp.altas * 1.5 ? 'A bolsa teve um dia de queda espalhada' : amp.altas > amp.baixas * 1.5 ? 'A bolsa teve um dia de alta espalhada' : 'A bolsa teve um dia dividido'}: ${amp.altas} ações subiram e ${amp.baixas} caíram, entre as ${amp.papeis} com liquidez acima de R$ 1 milhão por dia. ${fraseSetores()}`,
    `${fin(di31D) ? `Nos juros, o DI de janeiro de 2031 fechou em ${nf(2).format(di31)}%, ${numT(Math.abs(di31D) * 100)} pontos ${di31D >= 0 ? 'acima' : 'abaixo'} da véspera.` : ''}${frasePrecos()} A Selic segue em ${nf(2).format(mercado.selic)}%.`.trim(),
    `Entre as maiores altas do dia, ${listaE(altas.slice(0, 3).map((e) => `${e.n} (${e.t}, ${pctS(e.ret.d1, 1)})`))}. Do outro lado, ${listaE(baixas.slice(0, 3).map((e) => `${e.n} (${e.t}, ${pctS(e.ret.d1, 1)})`))}.`,
    balancosDia.length ? `${balancosDia.length} ${balancosDia.length === 1 ? 'empresa brasileira tinha' : 'empresas brasileiras tinham'} resultado na agenda do dia${durante.length ? `, entre elas ${listaE(durante.slice(0, 5).map((e) => e.titulo))}` : ''}.${depois.length ? ` Depois do fechamento saem os números de ${listaE(depois.slice(0, 6).map((e) => e.titulo))}.` : ''}` : null,
    agendaProx.length ? `No próximo pregão, a agenda traz ${listaE(macroProx.map((e) => `${minusculo(e.titulo)} (${[hora(e.hora), ondeE(e)].filter(Boolean).join(', ')})`)) || 'poucos indicadores'}${balProx.length ? `, além dos balanços de ${listaE(balProx.slice(0, 6).map((e) => e.titulo))}` : ''}.` : null,
  ].filter(Boolean),
  altas: altas.map((e) => ({ t: e.t, n: e.n, d1: e.ret.d1, preco: e.preco })),
  baixas: baixas.map((e) => ({ t: e.t, n: e.n, d1: e.ret.d1, preco: e.preco })),
};
const destaqueProx = [...macroProx.filter((e) => e.destaque), ...macroProx.filter((e) => !e.destaque)].slice(0, 2).map(noTitulo);
const balDestaque = balProx.find((e) => /após/.test(e.hora || '')) || balProx[0];
const noRadar = [...destaqueProx, ...(balDestaque ? [balDestaque.titulo] : [])];
/*
 * Manchete e linha fina automáticas da abertura: a reserva do texto do Claude e o que o site mostra à noite,
 * antes da redação da manhã. Pedido do dono, 17/11/2026 ("mais cara de notícia, e agenda, do que AI"): o
 * título é fato (como o Ibovespa fechou, e o nível redondo que cruzou, ou o que a agenda traz) e a linha
 * fina diz o que acontece hoje e nos próximos dias, em vez de repetir os números que a arte já mostra.
 * Dia sem pregão é agenda: "a B3 não abre na sexta" entra no texto e na arte (`semPregao` no pacote).
 */
const SEM_NOME = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const diaSem = (d) => SEM_NOME[new Date(`${d}T12:00:00Z`).getUTCDay()];
const naDia = (d) => `${/^(sábado|domingo)$/.test(diaSem(d)) ? 'no' : 'na'} ${diaSem(d)}`;
const capPrim = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
// Pelo dia da semana, nunca "ontem": a abertura de amanhã aparece no site desde a noite anterior.
const quandoPregao = naDia(DIA);
const semPregao = [];
for (let d = somaDias(DIA, 1); d <= somaDias(DIA, 16); d = somaDias(d, 1)) {
  const s = new Date(`${d}T12:00:00Z`).getUTCDay();
  if (s > 0 && s < 6 && !temPregao(d)) semPregao.push({ data: d, nome: (feriadosB3(Number(d.slice(0, 4))).get(d) || 'sem pregão').replace(/ \(sem pregão\)$/, '') });
}
// O nível redondo (múltiplo de 5 mil pontos) que o índice cruzou no último pregão: o mais perto do fechamento.
function marcoDoIbov() {
  if (!fin(ibovNivel) || !fin(ibovD1) || !ibovD1) return null;
  const a = Math.floor(ibovNivel / (1 + ibovD1) / 5000); const b = Math.floor(ibovNivel / 5000);
  if (a === b) return null;
  return ibovD1 < 0 ? `abaixo dos ${numT((b + 1) * 5)} mil pontos` : `acima dos ${numT(b * 5)} mil pontos`;
}
const marcoIbov = marcoDoIbov();
const fatoIbov = Math.abs(ibovD1) < 0.0005 ? `Ibovespa fechou estável ${quandoPregao}`
  : `Ibovespa ${ibovD1 > 0 ? 'subiu' : 'caiu'} ${pctT(ibovD1, 1)} ${quandoPregao}${marcoIbov ? ` e fechou ${marcoIbov}` : ''}`;
// Os próximos dias: agenda dos 6 dias depois de hoje, por data e hora.
const proxDias = agenda.filter((e) => e.data > PROX && e.data <= somaDias(PROX, 6))
  .sort((a, b) => a.data.localeCompare(b.data) || String(a.hora || '99').localeCompare(String(b.hora || '99')));
const ehBancoCentral = (e) => e.tipo !== 'balanco' && (e.tipo === 'banco-central' || /Copom|FOMC|\bFed\b/i.test(e.titulo));
const destaqueSemana = proxDias.find(ehBancoCentral) || proxDias.find((e) => e.tipo !== 'balanco' && e.destaque)
  || porTamanho(proxDias.filter((e) => e.tipo === 'balanco' && e.pais === 'BR'))[0] || proxDias.find((e) => e.tipo !== 'balanco');
const feriadoProx = semPregao.find((f) => f.data > PROX && f.data <= somaDias(PROX, 6));
// "feriado da Consciência Negra", "feriado de Tiradentes", "feriado do Dia do Trabalho", "véspera de Natal".
const feriadoNaFrase = (n) => (/^V[eé]spera/.test(n) ? minusculo(n) : `feriado ${/^(Confraterniza|Independ|Proclama|Sexta-feira|Consci)/.test(n) ? 'da' : /^Dia /.test(n) ? 'do' : 'de'} ${n}`);
function fraseDoEvento(e, quando) {
  const nome = noTitulo(e);
  if (e.tipo === 'balanco') return `${e.titulo} divulga resultado ${quando}`;
  if (/^(Copom|Fed)$/.test(nome)) return `${nome} decide os juros ${quando}`;
  if (/^Ata d/.test(nome)) return `${minusculo(nome)} sai ${quando}`;
  return `${nome} sai ${quando}`;
}
const tituloAbertura = depois.length
  ? `Mercado digere resultados de ${listaE(depois.slice(0, 3).map((e) => e.titulo))}${noRadar.length ? `; ${listaE(noRadar)} no radar` : ''}`
  : noRadar.length ? `${listaE(noRadar)} no radar; ${fatoIbov}`
  : `${fatoIbov}${destaqueSemana ? `; ${fraseDoEvento(destaqueSemana, naDia(destaqueSemana.data))}` : feriadoProx ? `; B3 não abre ${naDia(feriadoProx.data)}` : ''}`;
// Linha fina: frases em ordem de importância, até ~380 caracteres, as quatro linhas do quadro da home (eram
// duas e ~190 até 18/11/2026, pedido do dono: "aumentar um pouco essa parte do texto"). O pregão anterior com
// dólar e juros, o dia (indicadores, balanços e o provento pago hoje) e os próximos dias. Chamada depois dos
// proventos do dia (`pagaHoje`), que são montados mais abaixo.
const eventoCurto = (e) => `${minusculo(e.titulo)}${hora(e.hora) ? ` às ${hora(e.hora)}` : ''} (${ondeE(e)})`;
function linhaFinaDaAbertura() {
  const mercadoAnterior = `O Ibovespa ${Math.abs(ibovD1) < 0.0005 ? 'ficou estável' : `${sobeOuCai(ibovD1, 'subiu', 'caiu')} ${pctT(ibovD1, 2)}`} ${quandoPregao}, aos ${numT(ibovNivel)} pontos`
    + `${fin(usdD1) ? `; o dólar ${sobeOuCai(usdD1, 'subiu', 'caiu')} ${pctT(usdD1, 2)}, a ${brlT(usd, 2)}` : ''}`
    + `${fin(di31D) ? `${fin(usdD1) ? ',' : ';'} e o DI de janeiro de 2031 ${di31D > 0 ? 'subiu' : 'recuou'} ${numT(Math.abs(di31D) * 100)} pontos-base` : ''}.`;
  const hoje = [
    ...macroProx.slice(0, 2).map(eventoCurto),
    balProx.length ? `resultado de ${listaE(balProx.slice(0, 2).map((e) => e.titulo))}${balProx.length > 2 ? ` e mais ${balProx.length - 2}` : ''}` : null,
    pagaHoje.length ? `${pagaHoje[0].n} paga ${valorProv(pagaHoje[0].valor)} por ação em ${nomeProv(pagaHoje[0].tipo)}` : null,
  ].filter(Boolean);
  // Em ordem de data: "na sexta, feriado; na segunda, Focus", não o contrário.
  const proximos = [destaqueSemana && destaqueSemana.tipo !== 'balanco' ? [destaqueSemana.data, `${naDia(destaqueSemana.data)}, ${eventoCurto(destaqueSemana)}`] : null,
    feriadoProx ? [feriadoProx.data, `${naDia(feriadoProx.data)}, ${feriadoNaFrase(feriadoProx.nome)}, a B3 não abre`] : null]
    .filter(Boolean).sort((a, b) => a[0].localeCompare(b[0])).map(([, s], i) => (i ? s : capPrim(s))).join('; ');
  const frases = [mercadoAnterior, hoje.length ? `Hoje: ${hoje.join('; ')}.` : 'Nenhum indicador na agenda de hoje.', proximos ? `${proximos}.` : null].filter(Boolean);
  let linha = '';
  for (const f of frases) if (!linha || `${linha} ${f}`.length <= 380) linha = linha ? `${linha} ${f}` : f;
  return linha;
}
// Proventos do dia e dos próximos dias, das empresas daqui, pelo giro na bolsa.
const valorProv = (v) => brlT(v, v >= 0.1 ? 2 : 4);
const nomeProv = (tp) => (/JCP|JUROS/i.test(tp || '') ? 'JCP' : /REST/i.test(tp || '') ? 'restituição de capital' : /REND/i.test(tp || '') ? 'rendimento' : 'dividendo');
const provAgenda = Object.values(empresas).filter((e) => e.tipo !== 'bdr' && !e.principal).flatMap((e) => (e.provFut || []).map((p) => ({ t: e.t, n: e.n, liq: e.liq || 0, ...p })))
  .filter((p) => fin(p.valor) && p.valor > 0 && ((p.dataCom >= PROX && p.dataCom <= somaDias(PROX, 6)) || (p.pagamento && p.pagamento >= PROX && p.pagamento <= somaDias(PROX, 6))))
  .sort((a, b) => b.liq - a.liq);
const comHoje = provAgenda.filter((p) => p.dataCom === PROX);
const pagaHoje = provAgenda.filter((p) => p.pagamento === PROX);
/*
 * Corpo automático da abertura em forma de notícia (17/11/2026: o dono leu o automático e perguntou se "essa
 * bosta" era IA; não era, a redação do Claude tinha falhado e ficou esta reserva, que lia como lista). Lide com
 * o pregão anterior (e o nível redondo, com "pela primeira vez desde" quando faz 20 pregões ou mais), o dia,
 * as empresas (balanços e proventos), os juros e as maiores altas e baixas. Só fato do pacote, sem previsão.
 */
const dataExtenso = (iso) => `${Number(iso.slice(8, 10))} de ${MESES[Number(iso.slice(5, 7)) - 1]}${iso.slice(0, 4) !== PROX.slice(0, 4) ? ` de ${iso.slice(0, 4)}` : ''}`;
/** O último pregão antes do último fechamento em que o índice fechou abaixo (ou acima) de `nivel`. */
function ultimoAlem(nivel, abaixo) {
  const ant = ibovSerie.slice(0, -1);
  for (let i = ant.length - 1; i >= 0; i--) {
    const v = ant[i].valor;
    if (fin(v) && (abaixo ? v < nivel : v > nivel)) return { data: ant[i].data, pregoes: ant.length - i };
  }
  return null;
}
function lideAbertura() {
  const hojeSem = diaSem(PROX);
  if (!fin(ibovNivel) || !fin(ibovD1)) return null;
  let fato;
  if (Math.abs(ibovD1) < 0.0005) fato = `O Ibovespa chega a esta ${hojeSem} depois de fechar estável ${quandoPregao}, aos ${numT(ibovNivel)} pontos`;
  else {
    const caiu = ibovD1 < 0;
    const passo = 5000;
    const a = Math.floor(ibovNivel / (1 + ibovD1) / passo); const b = Math.floor(ibovNivel / passo);
    const marco = a !== b ? (caiu ? (b + 1) * passo : b * passo) : null;
    let detalhe = '';
    if (marco) {
      const antes = ultimoAlem(marco, caiu);
      detalhe = `, ${caiu ? 'abaixo' : 'acima'} dos ${numT(marco / 1000)} mil${antes && antes.pregoes >= 20 ? ` pela primeira vez desde ${dataExtenso(antes.data)}` : ''}`;
    } else {
      const antes = ultimoAlem(ibovNivel, caiu);
      if (antes && antes.pregoes >= 20) detalhe = `, o ${caiu ? 'menor' : 'maior'} fechamento desde ${dataExtenso(antes.data)}`;
    }
    fato = `O Ibovespa chega a esta ${hojeSem} depois de ${caiu ? 'cair' : 'subir'} ${pctT(ibovD1, 2)} ${quandoPregao} e fechar aos ${numT(ibovNivel)} pontos${detalhe}`;
  }
  const resto = [
    fin(usd) && fin(usdD1) ? `o dólar ${usdD1 >= 0 ? 'subiu' : 'caiu'} ${pctT(usdD1, 2)}, a ${brlT(usd, 2)}` : null,
    fin(di31) && fin(di31D) && Math.abs(di31D) >= 0.005 ? `o DI de janeiro de 2031 ${di31D > 0 ? 'avançou' : 'recuou'} ${numT(Math.abs(di31D) * 100)} pontos-base, a ${nf(2).format(di31)}%` : null,
  ].filter(Boolean);
  // As duas partes têm vírgula dentro ("subiu 1,43%, a R$ 5,73"): a vírgula antes do "e" separa as duas.
  return `${fato}.${resto.length ? ` No mesmo pregão, ${resto.join(', e ')}.` : ''}`;
}
/** O evento como se escreve numa notícia: "a ata da última reunião do Fed", "o boletim Focus". */
function eventoNaFrase(e) {
  const t = e.titulo || '';
  if (/Ata do FOMC|Ata do Fed/i.test(t)) return 'a ata da última reunião do Fed';
  if (/Ata do Copom/i.test(t)) return 'a ata da última reunião do Copom';
  if (/Copom/i.test(t)) return 'a decisão de juros do Copom';
  if (/FOMC|\bFed\b/i.test(t)) return 'a decisão de juros do Fed';
  if (/Focus/i.test(t)) return 'o boletim Focus';
  return minusculo(t);
}
function agendaDoDia() {
  const hojeSem = diaSem(PROX);
  const hoje = macroProx.length
    ? `Na agenda desta ${hojeSem}: ${macroProx.slice(0, 4).map((e) => `${minusculo(e.titulo)}${hora(e.hora) ? `, às ${hora(e.hora)}` : ''} (${ondeE(e)})`).join('; ')}.`
    : `A agenda desta ${hojeSem} não tem indicador de peso no Brasil nem nos Estados Unidos.`;
  const semana = [];
  if (destaqueSemana && destaqueSemana.tipo !== 'balanco') semana.push(`O destaque da semana é ${eventoNaFrase(destaqueSemana)}, ${naDia(destaqueSemana.data)}${hora(destaqueSemana.hora) ? `, às ${hora(destaqueSemana.hora)}` : ''}.`);
  else if (destaqueSemana) semana.push(`${capPrim(naDia(destaqueSemana.data))}, ${destaqueSemana.titulo} divulga o resultado${destaqueSemana.periodo ? ` do ${destaqueSemana.periodo}` : ''}.`);
  if (feriadoProx) semana.push(`${capPrim(naDia(feriadoProx.data))}, ${feriadoNaFrase(feriadoProx.nome)}, a B3 não abre.`);
  return [hoje, ...semana].join(' ');
}
function empresasDoDia() {
  const frases = [];
  if (depois.length) frases.push(`Depois do fechamento ${quandoPregao.replace(/^(na|no) /, 'de ')} saíram os resultados de ${listaE(depois.slice(0, 5).map((e) => `${e.titulo}${e.ticker ? ` (${e.ticker})` : ''}`))}.`);
  if (balProx.length) frases.push(`Divulgam resultado hoje ${listaE(balProx.slice(0, 5).map((e) => `${e.titulo}${e.ticker ? ` (${e.ticker})` : ''}`))}.`);
  if (comHoje.length) frases.push(`Hoje é o último dia para comprar ${listaE(comHoje.slice(0, 3).map((p) => `${p.n} (${p.t})`))} com direito ao provento: ${listaE(comHoje.slice(0, 3).map((p) => `${valorProv(p.valor)} por ação em ${nomeProv(p.tipo)}`))}.`);
  const plural = (x) => (x === 'dividendo' ? 'dividendos' : x === 'rendimento' ? 'rendimentos' : x);
  if (pagaHoje.length === 1) frases.push(`${pagaHoje[0].n} (${pagaHoje[0].t}) paga hoje ${valorProv(pagaHoje[0].valor)} por ação em ${plural(nomeProv(pagaHoje[0].tipo))}.`);
  else if (pagaHoje.length) frases.push(`Pagam proventos hoje ${listaE(pagaHoje.slice(0, 4).map((p) => `${p.n} (${p.t}, ${valorProv(p.valor)} por ação)`))}.`);
  const proxCom = provAgenda.filter((p) => p.dataCom > PROX && p.dataCom <= somaDias(PROX, 6)).slice(0, 3);
  if (proxCom.length) frases.push(`Nos próximos dias têm data-com ${listaE(proxCom.map((p) => `${p.n} (${p.t}, ${naDia(p.dataCom)})`))}.`);
  return frases.length ? frases.join(' ') : null;
}
const corpoAbertura = [
  lideAbertura(),
  agendaDoDia(),
  empresasDoDia(),
  vigente && fin(vigente.paraA) && vigente.atual === 'B' ? `Pelo Sistema de valor da The Link, o DI longo ainda precisa cair ${numT(vigente.paraA * 100)} pontos-base para as ações mais sensíveis a juros passarem a compra.` : null,
  altas.length && baixas.length ? `${capPrim(quandoPregao)}, as maiores altas foram de ${listaE(altas.slice(0, 2).map((e) => `${e.n} (${e.t}, ${pctS(e.ret.d1, 1)})`))}; as maiores quedas, de ${listaE(baixas.slice(0, 2).map((e) => `${e.n} (${e.t}, ${pctS(e.ret.d1, 1)})`))}.` : null,
].filter(Boolean);
const abertura = {
  id: `abertura-${PROX}`, tipo: 'Abertura', data: PROX, hora: '08:30', mercado: numerosDoPregao(),
  titulo: tituloAbertura,
  linhaFina: linhaFinaDaAbertura(),
  corpo: corpoAbertura,
  agenda: agendaProx,
};
// Na abertura os textos continuam os do último fechamento; só o que o site mostra como "hoje" muda.
if (vivo && MODO === 'abertura') aplicarCotacaoDoDia();

// Textos redigidos pelo Claude (scripts/site-textos.mjs): do cache quando já existem para o id, ou
// redigidos agora para os tipos de `--redigir=` (abertura na rodada da manhã, fechamento na das
// 18h20 e na da noite). Falhou, fica o automático montado acima.
{
  const REDIGIR = new Set((process.argv.find((a) => a.startsWith('--redigir=')) || '').slice('--redigir='.length).split(',').filter((x) => ['abertura', 'fechamento'].includes(x)));
  // Na rodada da abertura ao vivo o mercado já é o de hoje; o pacote da abertura fala do pregão
  // anterior, então só a manhã (sem --ao-vivo) e o fechamento redigem.
  if (MODO === 'abertura') REDIGIR.delete('abertura');
  // SITE_SEM_TEXTOS=1: ensaio do texto automático, sem trocar pelo do Claude que está no cache.
  if (process.env.SITE_SEM_TEXTOS !== '1') await aplicarTextos({
    posts: { abertura, fechamento }, redigir: REDIGIR, avisar,
    ctx: { mercado, empresas, setoresDia, altas, baixas, agenda: { dia: doDia(DIA), prox: agendaProx, proxDias }, semPregao, provAgenda, DIA, PROX, depois, balProx, vigente, somaDias },
  });
}

// Panorama (dia sem pregão): o de hoje, feito agora com `--panorama`, ou o mais novo do cache, se for de depois do
// último pregão. Vai antes da abertura e do fechamento na lista: é o texto mais novo da casa.
let panorama = null;
if (PANORAMA) {
  panorama = await panoramaDoDia({ ctx: { mercado, empresas, agenda, DIA, PROX, somaDias, series: seriesPorTicker, datas }, avisar, forcar: process.env.SITE_PANORAMA_FORCAR === '1' });
  if (!panorama) { console.log('sem panorama a fazer agora (dia com pregão, antes do horário ou turno já feito); nada gravado'); process.exit(3); }
} else if (process.env.SITE_SEM_TEXTOS !== '1') panorama = panoramaGuardado({ depoisDe: DIA, ate: HOJE });

// ------------------------------------------------------------------ proventos, CVM, saída
const proventosAVista = [];
for (const e of Object.values(empresas)) for (const p of e.provFut) proventosAVista.push({ t: e.t, ...p, dy: e.preco > 0 && fin(p.valor) ? rd(p.valor / e.preco, 4) : null });
proventosAVista.sort((a, b) => String(a.pagamento || a.dataCom).localeCompare(String(b.pagamento || b.dataCom)));
const cvm = [];
// O comunicado é da empresa: a segunda classe não o repete.
for (const e of Object.values(empresas)) if (!e.principal) for (const x of e.cvm) cvm.push({ t: e.t, ...x });
cvm.sort((a, b) => `${b.dt} ${b.h || ''}`.localeCompare(`${a.dt} ${a.h || ''}`) || a.t.localeCompare(b.t));

// As casas de análise do acervo saíram do site em 24/11/2026, a pedido do dono ("não precisa ter essa sessão 'casas'..
// tá errado isso, não quero"): o que ele queria eram os bancos lá fora na página do BDR (historico/bancos-fora/,
// scripts/bancos-fora.mjs). A versão com o bloco e a página #/casas está no commit 8187c94.
const saida = {
  geradoEm: new Date().toISOString(), dataPreco: DATA, dataPregao: DIA, hoje: HOJE, proximoPregao: PROX, datas, mercado, empresas, series: seriesPorTicker, benchmarks, carteiras,
  // Rodada do pregão: de quando é o preço que o site mostra (indicadores e carteiras seguem em `dataPreco`).
  aoVivo: vivo ? { modo: MODO, dia: HOJE, em: vivo.em, papeis: vivo.papeis } : null,
  // 12 dias: a arte da abertura mostra os quatro dias úteis seguintes, e um feriado no meio empurra o último.
  agenda: agenda.filter((e) => e.data >= DIA && e.data <= somaDias(DIA, 12)).map((e) => ({ ...e, temPagina: !!(e.ticker && empresas[e.ticker]) })),
  semPregao,
  proventos: proventosAVista, cvm: cvm.slice(0, 80), cvmAte, plantaoAte,
  imprensa: (imprensa.itens || []).filter((x) => empresas[x.t]).sort((a, b) => String(b.em).localeCompare(String(a.em))).slice(0, 60),
  posts: [panorama, abertura, fechamento].filter(Boolean),
  // De onde vêm as recomendações: a edição publicada do Guia ou, enquanto não houver, o rascunho.
  guia: { fonte: guia.fonte || null, mes: guia.mes || null, em: guia.em || null, cobertas: [...guiaPor.values()].filter((x) => x.livro === 'acoes').length },
  guiaBdrs: { fonte: guiaBdrs.fonte || null, mes: guiaBdrs.mes || null, em: guiaBdrs.em || null, cobertas: [...guiaPor.values()].filter((x) => x.livro === 'bdrs').length },
  busca: Object.values(empresas).map((e) => ({ t: e.t, n: e.n, s: e.s })),
  // O piso de liquidez de quem tem página, para os textos do site ("N ações com liquidez acima de ...").
  liquidezDoSite: LIQUIDEZ_DO_SITE,
};
// Funil de assinatura (scripts/_site-separar.mjs): o lado pago (recomendação, alvo, composição das carteiras) é
// gravado sempre em api/_site-pago.js, que só sai pela rota conferido o plano. Com a cobrança ligada o pacote
// público vira vitrine; desligada, sai campo a campo como sempre.
const cobranca = await cobrancaLigada({ guardado: lerOu('cache/site-cobranca.json', null) });
if (cobranca.guardar && !process.env.SITE_SAIDA) gravar('cache/site-cobranca.json', cobranca.guardar);
const { publico, pago } = separar(saida, { vitrine: cobranca.ligada });
const js = `/* Prisma by The Link Research · pacote do dia, gerado por scripts/site-dados.mjs em ${saida.geradoEm}. */\nwindow.PRISMA = ${JSON.stringify(publico)};\n`;
// SITE_SAIDA: ensaio num arquivo à parte (o research/dados.js da pasta de trabalho é o que as rodadas e o SO_DEPLOY sobem);
// o lado pago do ensaio vai ao lado dele, com o sufixo .pago.js.
const destino = process.env.SITE_SAIDA ? path.resolve(process.env.SITE_SAIDA) : path.join(RAIZ, 'research/dados.js');
fs.writeFileSync(process.env.SITE_SAIDA ? `${destino}.pago.js` : path.join(RAIZ, 'api/_site-pago.js'), moduloPago(pago));
fs.writeFileSync(destino, js);
console.log(`cobrança ${cobranca.ligada ? 'LIGADA: pacote público de vitrine' : 'desligada: pacote público completo'} (${cobranca.de}) · lado pago: ${Object.keys(pago.guia).length} recomendações, ${Object.keys(pago.carteiras).length} carteiras`);
const comGuia = Object.values(empresas).filter((e) => e.guia);
console.log(`research/dados.js ${(js.length / 1e6).toFixed(2)} MB · pregão ${DATA}${vivo ? ` · ${MODO} ao vivo: B3 às ${vivo.em}, ${vivo.papeis} ações${fin(vivo.di31) ? '' : ', sem DI'}${fin(vivo.ptax) ? ', PTAX de hoje' : ''}` : ''} · ${Object.keys(empresas).length} empresas · guia ${comGuia.length} (alvo ${comGuia.filter((e) => fin(e.guia.alvo)).length}) · carteiras ${carteiras.length} · cvm ${cvm.length} (até ${cvmAte || '—'}${plantaoAte ? `, plantão da B3 até ${plantaoAte.slice(0, 16)}` : ''}) · imprensa ${saida.imprensa.length}${avisos.length ? ` · avisos: ${avisos.length}` : ''}`);
