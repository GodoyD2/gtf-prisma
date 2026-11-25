#!/usr/bin/env node
/*
 * Mercados do site público (historico/mercados/, páginas #/mercados e #/mercados/<ID>), desde 24/11/2026. Pedido do
 * dono: índices globais, câmbio contra o real, commodities, VIX e os índices da B3 como ativos, cada um com página no
 * molde da página da ação (cotação, gráfico, gráfico avançado, desempenho por janela).
 *
 * Fontes (registradas em docs/fontes-e-licencas.md; a licença comercial está pendente):
 * - Yahoo Finance, gráfico diário (v8/finance/chart) pelo buscador do macOS (scripts/_yahoo-apple.mjs), para índices
 *   de fora, câmbio, DXY, commodities e VIX. Velas desde 2000, refeitas inteiras a cada noite (uns 35 pedidos, um
 *   por segundo): emendar não compensa e evita a série guardada divergir da de lá.
 * - B3, indexStatisticsProxy (fechamento diário de cada índice, por ano) e indexProxy/GetPortfolioDay (carteira teórica
 *   do dia), para IFIX, SMLL, IDIV, IBrX 100, IMOB, IFNC, UTIL, IMAT e ICON. Os anos fechados ficam guardados em
 *   cache/site-indices-b3.json; a noite só pede o ano corrente e o anterior.
 * - BCB, SGS 1 (PTAX de venda do dólar), oficial, para a referência do câmbio.
 *
 * Armadilhas, todas tratadas aqui:
 * - A DATA de cada vela é a da bolsa de lá (meta.exchangeTimezoneName), não a do instante em UTC: a vela de Tóquio
 *   começa às 15h UTC do dia anterior e sairia com a data de ontem. O velasDoYahoo das velas lá fora usa UTC e só serve
 *   para Nova York.
 * - Câmbio de moeda fraca (JPY, ARS) tem preço abaixo de 0,05: o arredondamento é por algarismos significativos.
 * - Commodity "=F" é o primeiro vencimento contínuo, sem ajuste de rolagem: o salto do dia da troca é da série. Soja,
 *   milho, café e açúcar são cotados em centavos de dólar (USX): a unidade vai no arquivo e na tela.
 * - A vela do dia ainda aberto sai (o pregão de lá não fechou); fechamento vazio na última vela, com o pregão
 *   encerrado, é o regularMarketPrice.
 * - Série que não volta (429, código que sumiu) fica com o arquivo da noite anterior; a lista diz de quando é cada uma.
 *
 * Ensaio: SITE_MERCADOS_SAIDA=<pasta> grava lá; SITE_MERCADOS_SO=VIX,IFIX limita; SITE_MERCADOS_SEM_REDE=1 só refaz a
 * lista com os arquivos que existem. PRISMA_RAIZ_DADOS=<pasta> lê o cache de outra cópia do projeto.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsonDoYahoo, caminhoDoYahoo } from './_yahoo-apple.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SITE_MERCADOS_SAIDA ? path.resolve(process.env.SITE_MERCADOS_SAIDA) : path.join(RAIZ, 'historico', 'mercados');
const CACHE_B3 = path.join(DADOS, 'cache', 'site-indices-b3.json');
const SO = new Set(String(process.env.SITE_MERCADOS_SO || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean));
const SEM_REDE = process.env.SITE_MERCADOS_SEM_REDE === '1';
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const DESDE = '2000-01-01';

/*
 * O catálogo. `y`: código no Yahoo. `b3`: código do índice na B3. `u`: unidade de cotação. `g`: grupo da página.
 * `pais` e `bolsa` só para a linha de baixo do nome. Ativo novo entra aqui e na tela não muda nada.
 */
export const ATIVOS = [
  { id: 'SPX', y: '^GSPC', n: 'S&P 500', g: 'globais', u: 'pontos', pais: 'EUA', sub: 'As 500 maiores empresas americanas' },
  { id: 'DJI', y: '^DJI', n: 'Dow Jones', g: 'globais', u: 'pontos', pais: 'EUA', sub: '30 grandes empresas americanas' },
  { id: 'NASDAQ', y: '^IXIC', n: 'Nasdaq Composite', g: 'globais', u: 'pontos', pais: 'EUA', sub: 'As ações da bolsa Nasdaq' },
  { id: 'RUT', y: '^RUT', n: 'Russell 2000', g: 'globais', u: 'pontos', pais: 'EUA', sub: 'Empresas americanas menores' },
  { id: 'SX5E', y: '^STOXX50E', n: 'Euro Stoxx 50', g: 'globais', u: 'pontos', pais: 'Zona do euro', sub: '50 maiores da zona do euro' },
  { id: 'DAX', y: '^GDAXI', n: 'DAX', g: 'globais', u: 'pontos', pais: 'Alemanha', sub: '40 maiores da bolsa de Frankfurt' },
  { id: 'FTSE', y: '^FTSE', n: 'FTSE 100', g: 'globais', u: 'pontos', pais: 'Reino Unido', sub: '100 maiores da bolsa de Londres' },
  { id: 'N225', y: '^N225', n: 'Nikkei 225', g: 'globais', u: 'pontos', pais: 'Japão', sub: '225 empresas da bolsa de Tóquio' },
  { id: 'HSI', y: '^HSI', n: 'Hang Seng', g: 'globais', u: 'pontos', pais: 'Hong Kong', sub: 'As maiores da bolsa de Hong Kong' },
  { id: 'SSEC', y: '000001.SS', n: 'Xangai Composto', g: 'globais', u: 'pontos', pais: 'China', sub: 'As ações da bolsa de Xangai' },
  { id: 'VIX', y: '^VIX', n: 'VIX', g: 'globais', u: 'pontos', pais: 'EUA', sub: 'Volatilidade esperada do S&P 500 em 30 dias (Cboe)', subirRuim: true },
  { id: 'USDBRL', y: 'BRL=X', n: 'Dólar', g: 'cambio', u: 'R$', sub: 'Real por dólar americano, mercado internacional' },
  { id: 'PTAX', bcb: 1, n: 'Dólar PTAX', g: 'cambio', u: 'R$', sub: 'Taxa oficial do Banco Central, venda', soFechamento: true },
  { id: 'EURBRL', y: 'EURBRL=X', n: 'Euro', g: 'cambio', u: 'R$', sub: 'Real por euro' },
  { id: 'GBPBRL', y: 'GBPBRL=X', n: 'Libra', g: 'cambio', u: 'R$', sub: 'Real por libra esterlina' },
  { id: 'CHFBRL', y: 'CHFBRL=X', n: 'Franco suíço', g: 'cambio', u: 'R$', sub: 'Real por franco suíço' },
  { id: 'JPYBRL', y: 'JPYBRL=X', n: 'Iene', g: 'cambio', u: 'R$', sub: 'Real por iene japonês' },
  { id: 'MXNBRL', y: 'MXNBRL=X', n: 'Peso mexicano', g: 'cambio', u: 'R$', sub: 'Real por peso mexicano' },
  { id: 'ARSBRL', y: 'ARSBRL=X', n: 'Peso argentino', g: 'cambio', u: 'R$', sub: 'Real por peso argentino' },
  { id: 'EURUSD', y: 'EURUSD=X', n: 'Euro contra o dólar', g: 'cambio', u: 'US$', sub: 'Dólar por euro' },
  { id: 'DXY', y: 'DX-Y.NYB', n: 'DXY', g: 'cambio', u: 'pontos', sub: 'O dólar contra seis moedas fortes (ICE)' },
  // Futuros (bloco 7 das melhorias, 25/11/2026): os de índice e o de juros dos EUA, que negociam quase 24 horas e dizem
  // antes da abertura o que Nova York deve fazer. Os da B3 (índice, dólar e DI) não têm série aberta: o DI está em Juros.
  { id: 'ES', y: 'ES=F', n: 'S&P 500 futuro', g: 'futuros', u: 'pontos', pais: 'EUA', sub: 'Futuro do S&P 500 na CME, primeiro vencimento' },
  { id: 'NQ', y: 'NQ=F', n: 'Nasdaq-100 futuro', g: 'futuros', u: 'pontos', pais: 'EUA', sub: 'Futuro do Nasdaq-100 na CME, primeiro vencimento' },
  { id: 'YM', y: 'YM=F', n: 'Dow Jones futuro', g: 'futuros', u: 'pontos', pais: 'EUA', sub: 'Futuro do Dow Jones na CBOT, primeiro vencimento' },
  { id: 'RTY', y: 'RTY=F', n: 'Russell 2000 futuro', g: 'futuros', u: 'pontos', pais: 'EUA', sub: 'Futuro do Russell 2000 na CME, primeiro vencimento' },
  { id: 'ZN', y: 'ZN=F', n: 'Treasury de 10 anos futuro', g: 'futuros', u: 'preço', pais: 'EUA', sub: 'Futuro da nota de 10 anos do Tesouro americano na CBOT: o preço sobe quando a taxa cai' },
  { id: 'BRENT', y: 'BZ=F', n: 'Petróleo Brent', g: 'commodities', u: 'US$/barril', sub: 'Futuro, primeiro vencimento' },
  { id: 'WTI', y: 'CL=F', n: 'Petróleo WTI', g: 'commodities', u: 'US$/barril', sub: 'Futuro, primeiro vencimento' },
  { id: 'GAS', y: 'NG=F', n: 'Gás natural', g: 'commodities', u: 'US$/MMBtu', sub: 'Henry Hub, futuro, primeiro vencimento' },
  { id: 'OURO', y: 'GC=F', n: 'Ouro', g: 'commodities', u: 'US$/onça', sub: 'COMEX, futuro, primeiro vencimento' },
  { id: 'PRATA', y: 'SI=F', n: 'Prata', g: 'commodities', u: 'US$/onça', sub: 'COMEX, futuro, primeiro vencimento' },
  { id: 'COBRE', y: 'HG=F', n: 'Cobre', g: 'commodities', u: 'US$/libra-peso', sub: 'COMEX, futuro, primeiro vencimento' },
  { id: 'MINERIO', y: 'TIO=F', n: 'Minério de ferro', g: 'commodities', u: 'US$/tonelada', sub: '62% Fe, futuro, primeiro vencimento' },
  { id: 'SOJA', y: 'ZS=F', n: 'Soja', g: 'commodities', u: 'US¢/bushel', sub: 'Chicago, futuro, primeiro vencimento' },
  { id: 'MILHO', y: 'ZC=F', n: 'Milho', g: 'commodities', u: 'US¢/bushel', sub: 'Chicago, futuro, primeiro vencimento' },
  { id: 'CAFE', y: 'KC=F', n: 'Café arábica', g: 'commodities', u: 'US¢/libra-peso', sub: 'ICE, futuro, primeiro vencimento' },
  { id: 'ACUCAR', y: 'SB=F', n: 'Açúcar', g: 'commodities', u: 'US¢/libra-peso', sub: 'ICE, contrato nº 11, primeiro vencimento' },
  { id: 'IFIX', b3: 'IFIX', n: 'IFIX', g: 'b3', u: 'pontos', sub: 'Fundos imobiliários' },
  { id: 'SMLL', b3: 'SMLL', n: 'Small Caps', g: 'b3', u: 'pontos', sub: 'Empresas menores da B3 (SMLL)' },
  { id: 'IDIV', b3: 'IDIV', n: 'Índice Dividendos', g: 'b3', u: 'pontos', sub: 'As maiores pagadoras de proventos (IDIV)' },
  { id: 'IBXX', b3: 'IBXX', n: 'IBrX 100', g: 'b3', u: 'pontos', sub: 'As 100 ações mais negociadas' },
  { id: 'IFNC', b3: 'IFNC', n: 'Financeiro', g: 'b3', u: 'pontos', sub: 'Bancos, seguradoras e serviços financeiros (IFNC)' },
  { id: 'IMAT', b3: 'IMAT', n: 'Materiais Básicos', g: 'b3', u: 'pontos', sub: 'Mineração, siderurgia, papel e química (IMAT)' },
  { id: 'UTIL', b3: 'UTIL', n: 'Utilidade Pública', g: 'b3', u: 'pontos', sub: 'Energia elétrica, água e gás (UTIL)' },
  { id: 'ICON', b3: 'ICON', n: 'Consumo', g: 'b3', u: 'pontos', sub: 'Consumo cíclico e não cíclico (ICON)' },
  { id: 'IMOB', b3: 'IMOB', n: 'Imobiliário', g: 'b3', u: 'pontos', sub: 'Construção, incorporação e shoppings (IMOB)' },
];
export const GRUPOS = { globais: 'Índices globais', futuros: 'Futuros', cambio: 'Câmbio', commodities: 'Commodities', b3: 'Índices da B3' };

/** Arredonda com 6 algarismos significativos (o iene custa R$ 0,0371; o Dow, 48.147). */
export function arredondar(v) {
  if (!fin(v) || v === 0) return v;
  const casas = Math.max(0, 6 - Math.ceil(Math.log10(Math.abs(v))));
  return Number(v.toFixed(Math.min(casas, 10)));
}
/** Data local de um instante num fuso (o da bolsa), em ISO. */
export function dataNoFuso(ms, fuso) {
  try {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: fuso || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
    return /^\d{4}-\d{2}-\d{2}$/.test(p) ? p : new Date(ms).toISOString().slice(0, 10);
  } catch { return new Date(ms).toISOString().slice(0, 10); }
}

/** As velas diárias de uma resposta do gráfico do Yahoo, com a data da bolsa de lá. */
export function velasDoGrafico(json, agora = Date.now() / 1000) {
  const r = json?.chart?.result?.[0];
  const ts = r?.timestamp || [];
  const q = r?.indicators?.quote?.[0] || {};
  const m = r?.meta || {};
  const fuso = m.exchangeTimezoneName || 'UTC';
  const reg = m.currentTradingPeriod?.regular;
  const aberto = fin(reg?.start) && fin(reg?.end) && agora >= reg.start && agora < reg.end;
  const ultimo = ts.length - 1;
  const precoDoFim = !aberto && ultimo >= 0 && fin(m.regularMarketPrice) && m.regularMarketPrice > 0 && fin(m.regularMarketTime)
    && m.regularMarketTime >= ts[ultimo] && agora - m.regularMarketTime >= 1200 ? m.regularMarketPrice : null;
  const porData = new Map();
  for (let k = 0; k < ts.length; k++) {
    let c = q.close?.[k];
    if ((!fin(c) || !(c > 0)) && k === ultimo && precoDoFim) c = precoDoFim;
    if (!fin(c) || !(c > 0)) continue;
    // Só a última vela é a do pregão em curso: nos futuros o período "regular" do Yahoo começa às 18h da véspera e
    // cobre a vela de ontem, já fechada (o Brent de 24/11 sumia às 21h de Brasília).
    if (aberto && k === ultimo && ts[k] >= reg.start) continue;
    const d = dataNoFuso(ts[k] * 1000, fuso);
    if (d < DESDE) continue;
    const ok = (x) => (fin(x) && x > 0 ? x : c);
    const o = ok(q.open?.[k]);
    const h = Math.max(ok(q.high?.[k]), o, c); const l = Math.min(ok(q.low?.[k]), o, c);
    porData.set(d, { d, o: arredondar(o), h: arredondar(h), l: arredondar(l), c: arredondar(c) });
  }
  const dias = [...porData.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
  return { dias, moeda: m.currency || null, fuso };
}

/** O arquivo de cada ativo: primeira data e a diferença em dias de cada uma para a anterior (o formato das velas lá fora). */
export function codificar(dias, cab) {
  const out = { ...cab, d0: dias[0]?.d || null, ate: dias.at(-1)?.d || null, dd: [], c: [] };
  const velas = dias.some((x) => fin(x.o) && (x.o !== x.c || x.h !== x.c || x.l !== x.c));
  if (velas) { out.o = []; out.h = []; out.l = []; }
  let ant = null;
  for (const x of dias) {
    out.dd.push(ant ? Math.round((Date.parse(`${x.d}T00:00:00Z`) - Date.parse(`${ant}T00:00:00Z`)) / 86400000) : 0); ant = x.d;
    out.c.push(x.c);
    if (velas) { out.o.push(x.o ?? x.c); out.h.push(x.h ?? x.c); out.l.push(x.l ?? x.c); }
  }
  return out;
}
export function decodificar(arq) {
  if (!arq?.d0 || !Array.isArray(arq.dd) || !Array.isArray(arq.c)) return [];
  let t = Date.parse(`${arq.d0}T00:00:00Z`);
  return arq.dd.map((dd, k) => { t += dd * 86400000; return { d: new Date(t).toISOString().slice(0, 10), c: arq.c[k], o: arq.o?.[k], h: arq.h?.[k], l: arq.l?.[k] }; });
}

/** Variação do fechamento de `limite` (o último até ela) até o último. */
function variacaoDesde(dias, limite) {
  let base = null;
  for (const x of dias) { if (x.d <= limite) base = x; else break; }
  const fim = dias.at(-1);
  return base && fim && base !== fim && base.c > 0 ? fim.c / base.c - 1 : null;
}
const mesesAntes = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 10); };
/** Linha da lista: último, variação do dia e por janela, e os últimos 60 fechamentos para a miniatura. */
export function resumo(a, dias) {
  const n = dias.length; const fim = dias[n - 1];
  if (!fim) return null;
  const ant = dias[n - 2];
  const ano = fim.d.slice(0, 4);
  const ultAnoAnt = [...dias].reverse().find((x) => x.d < `${ano}-01-01`);
  return {
    id: a.id, n: a.n, g: a.g, u: a.u, sub: a.sub, pais: a.pais || null, y: a.y || null, b3: a.b3 || null, subirRuim: !!a.subirRuim,
    ult: fim.c, data: fim.d, d1: ant && ant.c > 0 ? fim.c / ant.c - 1 : null,
    ret: { m1: variacaoDesde(dias, mesesAntes(fim.d, 1)), ano: ultAnoAnt && ultAnoAnt.c > 0 ? fim.c / ultAnoAnt.c - 1 : null, a1: variacaoDesde(dias, mesesAntes(fim.d, 12)), a5: variacaoDesde(dias, mesesAntes(fim.d, 60)) },
    desde: dias[0].d, spark: dias.slice(-60).map((x) => x.c),
  };
}

/* ------------------------------------------------------------ coletas */
async function doYahoo(a) {
  const p2 = Math.floor(Date.now() / 1000); const p1 = Math.floor(Date.parse(`${DESDE}T00:00:00Z`) / 1000);
  const j = await jsonDoYahoo(['query1', 'query2'].map((h) => `https://${h}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(a.y)}?interval=1d&period1=${p1}&period2=${p2}&includePrePost=false`), { tentativas: 3, espera: 2500 });
  const r = velasDoGrafico(j);
  if (r.dias.length < 50) throw new Error(`só ${r.dias.length} velas`);
  return { dias: r.dias, cab: { fonte: `Yahoo Finance · ${a.y}`, moeda: r.moeda, fuso: r.fuso } };
}

/** Fechamento diário de um índice da B3, por ano (GetDownloadPortfolioDay): tabela dia x mês, número com vírgula. */
export function lerAnoDaB3(texto, ano) {
  const out = [];
  for (const l of String(texto).split(/\r?\n/)) {
    const c = l.split(';');
    const dia = Number(c[0]);
    if (!Number.isInteger(dia) || dia < 1 || dia > 31) continue;
    for (let m = 1; m <= 12; m++) {
      const v = Number(String(c[m] || '').replace(/\./g, '').replace(',', '.'));
      if (v > 0) out.push({ d: `${ano}-${String(m).padStart(2, '0')}-${String(dia).padStart(2, '0')}`, c: v });
    }
  }
  return out.sort((a, b) => (a.d < b.d ? -1 : 1));
}
async function doB3(a, guardado) {
  const anoAtual = new Date().getFullYear();
  const meu = guardado[a.b3] || (guardado[a.b3] = {});
  const dias = [];
  for (let ano = 2000; ano <= anoAtual; ano++) {
    const fechado = ano < anoAtual - 1;
    if (fechado && Array.isArray(meu[ano])) { dias.push(...meu[ano].map(([d, c]) => ({ d, c }))); continue; }
    const pedido = Buffer.from(JSON.stringify({ index: a.b3, language: 'pt-br', year: String(ano) })).toString('base64');
    let doAno = [];
    try {
      const r = await fetch(`https://sistemaswebb3-listados.b3.com.br/indexStatisticsProxy/IndexCall/GetDownloadPortfolioDay/${pedido}`, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma/0.1' }, signal: AbortSignal.timeout(30000) });
      if (r.ok) doAno = lerAnoDaB3(Buffer.from((await r.text()).replace(/"/g, ''), 'base64').toString('latin1'), ano);
    } catch { /* ano que falhou: fica a cópia, se houver */ }
    if (!doAno.length && Array.isArray(meu[ano]) && meu[ano].length) doAno = meu[ano].map(([d, c]) => ({ d, c }));
    // Ano fechado sem nada é antes de o índice existir: guardado vazio, para não perguntar de novo.
    if (doAno.length || fechado) meu[ano] = doAno.map((x) => [x.d, x.c]);
    dias.push(...doAno);
    await pausa(250);
  }
  if (dias.length < 50) throw new Error(`só ${dias.length} pregões`);
  return { dias, cab: { fonte: `B3 · índice ${a.b3}, fechamento diário`, moeda: 'BRL', fuso: 'America/Sao_Paulo', soFechamento: true } };
}
/** Carteira teórica do dia (GetPortfolioDay): código, nome e participação. */
async function carteiraDaB3(codigo) {
  const pedido = Buffer.from(JSON.stringify({ language: 'pt-br', pageNumber: 1, pageSize: 200, index: codigo, segment: '1' })).toString('base64');
  const r = await fetch(`https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/${pedido}`, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  const num = (s) => Number(String(s ?? '').replace(/\./g, '').replace(',', '.'));
  const papeis = (j?.results || []).map((x) => ({ t: String(x.cod || '').trim().toUpperCase(), n: String(x.asset || '').trim(), p: num(x.part) }))
    .filter((x) => x.t && fin(x.p) && x.p > 0).sort((a, b) => b.p - a.p);
  const soma = papeis.reduce((s, x) => s + x.p, 0);
  if (papeis.length < 5 || Math.abs(soma - 100) > 1.5) throw new Error(`carteira com ${papeis.length} papéis e ${soma.toFixed(1)}%`);
  const m = /^(\d{2})\/(\d{2})\/(\d{2,4})$/.exec(String(j?.header?.date || ''));
  return { data: m ? `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2]}-${m[1]}` : null, papeis };
}
async function doBcb(a) {
  const dias = [];
  const fmt = (d) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  // O SGS aceita no máximo 10 anos por pedido.
  for (let ano = 2000; ano <= new Date().getFullYear(); ano += 9) {
    const de = new Date(Date.UTC(ano, 0, 1)); const ate = new Date(Date.UTC(Math.min(ano + 8, new Date().getFullYear()), 11, 31));
    const r = await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${a.bcb}/dados?formato=json&dataInicial=${fmt(de)}&dataFinal=${fmt(ate)}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(45000) });
    if (!r.ok) throw new Error(`SGS HTTP ${r.status}`);
    for (const x of await r.json()) {
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(x.data); const v = Number(String(x.valor).replace(',', '.'));
      if (m && v > 0) dias.push({ d: `${m[3]}-${m[2]}-${m[1]}`, c: v });
    }
    await pausa(300);
  }
  dias.sort((x, y) => (x.d < y.d ? -1 : 1));
  if (dias.length < 50) throw new Error(`só ${dias.length} dias`);
  return { dias, cab: { fonte: `BCB · SGS ${a.bcb} (PTAX venda)`, moeda: 'BRL', fuso: 'America/Sao_Paulo', soFechamento: true } };
}

function gravarJson(destino, obj) {
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const tmp = `${destino}.parcial`;
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, destino);
}
const lerJson = (arq) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } };

async function main() {
  let guardadoB3 = lerJson(CACHE_B3) || {};
  const linhas = []; const falhas = []; const anterior = lerJson(path.join(SAIDA, 'lista.json'));
  const comps = {};
  for (const a of ATIVOS) {
    const arq = path.join(SAIDA, `${a.id}.json`);
    let r = null;
    if (!SEM_REDE && (!SO.size || SO.has(a.id))) {
      try {
        r = a.y ? await doYahoo(a) : a.b3 ? await doB3(a, guardadoB3) : await doBcb(a);
        if (a.b3) {
          try { comps[a.id] = await carteiraDaB3(a.b3); } catch (e) { comps[a.id] = anterior?.ativos?.find((x) => x.id === a.id)?.carteira || null; if (!comps[a.id]) falhas.push(`${a.id} (carteira: ${e.message})`); }
          await pausa(300);
        }
        gravarJson(arq, codificar(r.dias, { id: a.id, n: a.n, u: a.u, ...r.cab, geradoEm: new Date().toISOString(), carteira: comps[a.id] || undefined }));
      } catch (e) { falhas.push(`${a.id} (${e.message})`); r = null; }
      if (a.y) await pausa(900);
    }
    const salvo = lerJson(arq);
    if (!salvo) continue;
    const dias = decodificar(salvo);
    const l = resumo(a, dias);
    if (!l) continue;
    l.fonte = salvo.fonte; l.moeda = salvo.moeda || null;
    if (salvo.carteira) l.carteira = { data: salvo.carteira.data, n: salvo.carteira.papeis.length, maiores: salvo.carteira.papeis.slice(0, 5) };
    linhas.push(l);
  }
  if (!SEM_REDE) gravarJson(CACHE_B3, guardadoB3);
  if (linhas.length < ATIVOS.length * 0.6) throw new Error(`só ${linhas.length} de ${ATIVOS.length} ativos; lista anterior mantida. Falhas: ${falhas.join('; ')}`);
  gravarJson(path.join(SAIDA, 'lista.json'), { geradoEm: new Date().toISOString(), grupos: GRUPOS, ativos: linhas, falhas, caminho: caminhoDoYahoo() });
  console.log(`mercados: ${linhas.length} de ${ATIVOS.length} ativos${falhas.length ? `; falharam: ${falhas.join('; ')}` : ''}`);
  if (falhas.length) process.exitCode = 3;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(`site-mercados: ${e.message}`); process.exit(1); });
}
