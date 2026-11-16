// Balanços dos BDRs pela SEC, a CVM dos Estados Unidos (desde 15/11/2026).
//
//   node scripts/bdrs-sec.mjs              baixa o que tem mais de 6 dias e refaz cache/bdrs-sec.json
//   node scripts/bdrs-sec.mjs --renovar    baixa tudo de novo
//
// O BDR não entrega balanço à CVM (fora os patrocinados, como Inter e Aura): a companhia lá fora
// entrega à SEC. A SEC publica de graça, já estruturado (XBRL), tudo o que está no 10-K, no 10-Q e
// no 20-F de cada companhia: é a fonte primária, a mesma que a CVM é para as daqui.
//
// Três peças, cada uma de fonte oficial:
//   1. BDR -> ticker lá fora: a tabela TICKER_LA_FORA, escrita à mão (os nomes do pregão vêm
//      abreviados, "TAIWANSMFAC", e casar por nome errava metade). O CIK de cada ticker vem da busca
//      da EDGAR (efts.sec.gov) e é conferido: o ticker tem de estar na lista do próprio CIK.
//   2. Balanço: companyfacts do data.sec.gov (um JSON por companhia, cache/sec/CIK<n>.json).
//   3. Paridade (BDRs por ação lá fora): a carteira do índice de BDRs da B3 (BDRX). A quantidade
//      teórica de cada BDR é a quantidade de ações da companhia vezes a paridade, dividida por 100
//      (NVDC34: 24,2 bilhões de ações x 48 / 100 = 11,616 bilhões, o número da carteira). Com as
//      ações da SEC, a paridade sai e é arredondada para o número limpo mais perto.
//
// Sem dado pessoal no pedido: o data.sec.gov e a busca da EDGAR aceitam um nome de cliente genérico
// no User-Agent. Os arquivos do www.sec.gov (company_tickers.json) exigem contato e não são usados.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const PASTA = path.join(CACHE, 'sec');
const SAIDA = path.join(CACHE, 'bdrs-sec.json');
const RENOVAR = process.argv.includes('--renovar');
const UA = { 'User-Agent': 'Prisma research data client', 'Accept-Encoding': 'gzip, deflate', Accept: 'application/json' };
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const dias = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

/**
 * BDR -> ticker da companhia lá fora. Escrita à mão de propósito, como a tabela de sucessões: cada
 * linha é conferida pelo script contra a lista de tickers do CIK na SEC.
 */
export const TICKER_LA_FORA = {
  XPBR31: 'XP', NVDC34: 'NVDA', ROXO34: 'NU', MELI34: 'MELI', JBSS32: 'JBS', AURA33: 'AUGO',
  INBR34: 'INTR', MUTC34: 'MU', TSLA34: 'TSLA', GOGL34: 'GOOGL', AMZO34: 'AMZN', M1TA34: 'META',
  MSFT34: 'MSFT', TSMC34: 'TSM', ITLC34: 'INTC', AAPL34: 'AAPL', A1MD34: 'AMD', M2ST34: 'MSTR',
  STOC34: 'STNE', ORCL34: 'ORCL', P2LT34: 'PLTR', AVGO34: 'AVGO', M2RV34: 'MRVL', C2RW34: 'CRWD',
  BERK34: 'BRK-B', LILY34: 'LLY', ASML34: 'ASML', M1RN34: 'MRNA', BABA34: 'BABA', NFLX34: 'NFLX',
  P2AN34: 'PANW', JPMC34: 'JPM', N2ET34: 'NET', C2OI34: 'COIN', D1EL34: 'DELL', D1DG34: 'DDOG',
  W1DC34: 'WDC', PAGS34: 'PAGS', F1TN34: 'FTNT', BOAC34: 'BAC', COCA34: 'KO', QCOM34: 'QCOM',
  S1TX34: 'STX', CTGP34: 'C', A1MT34: 'AMAT', FCXO34: 'FCX', VISA34: 'V', EXXO34: 'XOM',
  U1BE34: 'UBER', GSGI34: 'GS', L1RC34: 'LRCX', NIKE34: 'NKE', BKNG34: 'BKNG', CHVX34: 'CVX',
  S1NP34: 'SNPS', N1TA34: 'NTAP', G1LW34: 'GLW', DISB34: 'DIS', MSCD34: 'MA', S2NW34: 'SNOW',
  WALM34: 'WMT', CATP34: 'CAT', VERZ34: 'VZ', A1NE34: 'ANET', C1DN34: 'CDNS', K1LA34: 'KLAC',
  MCDC34: 'MCD', T1TW34: 'TTWO', WFCO34: 'WFC', S2GM34: 'SGML', N1OW34: 'NOW', JNJB34: 'JNJ',
  N1VO34: 'NVO', SSFO34: 'CRM', V1ST34: 'VST', UNHH34: 'UNH', PYPL34: 'PYPL', N1EM34: 'NEM',
  PEPB34: 'PEP', RGTI34: 'RGTI', ADBE34: 'ADBE', MRCK34: 'MRK', V1RT34: 'VRT', AIRB34: 'ABNB',
  G2EV34: 'GEV', BLAK34: 'BLK', IBMB34: 'IBM', S1PO34: 'SPOT', PGCO34: 'PG', PFIZ34: 'PFE',
  MSBR34: 'MS', RIOT34: 'RIO', COWC34: 'COST', DEEC34: 'DE', CSCO34: 'CSCO', S2EA34: 'SE',
  A1PP34: 'APP', M2PM34: 'MP', BIDU34: 'BIDU', S1BS34: 'SBSW', MOSC34: 'MOS', EVEB31: 'EVEX',
  S2HO34: 'SHOP', P1DD34: 'PDD', R2BL34: 'RBLX', COPH34: 'COP', OXYP34: 'OXY', Q2SC34: 'QS',
};

async function pegarJson(url) {
  let ultimo;
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { ultimo = e; await espera(1500 * (k + 1)); }
  }
  throw ultimo;
}

/** CIK pela busca da EDGAR, conferido: o ticker tem de estar entre os do próprio cadastro. */
async function cikDe(ticker) {
  const j = await pegarJson(`https://efts.sec.gov/LATEST/search-index?keysTyped=${encodeURIComponent(ticker)}`);
  const alvo = ticker.toUpperCase();
  for (const h of j?.hits?.hits || []) {
    const lista = String(h._source?.tickers || '').split(/[,\s]+/).map((x) => x.toUpperCase());
    if (lista.includes(alvo)) return { cik: Number(h._id), nome: String(h._source.entity).replace(/\s*\([^)]*\)\s*$/, ''), tickers: lista };
  }
  return null;
}

/** companyfacts guardado em cache/sec; renovado com mais de 6 dias (o 10-Q sai uma vez por trimestre). */
async function fatosDe(cik) {
  const arq = path.join(PASTA, `CIK${String(cik).padStart(10, '0')}.json`);
  const idade = fs.existsSync(arq) ? dias(new Date(fs.statSync(arq).mtimeMs).toISOString(), new Date().toISOString()) : Infinity;
  if (!RENOVAR && idade < 6) return JSON.parse(fs.readFileSync(arq, 'utf8'));
  try {
    const j = await pegarJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`);
    if (j) fs.writeFileSync(arq, JSON.stringify(j));
    await espera(150);
    return j;
  } catch (e) {
    if (fs.existsSync(arq)) return JSON.parse(fs.readFileSync(arq, 'utf8'));
    throw e;
  }
}

/** Quantidade teórica de cada BDR na carteira do BDRX do dia (B3). */
async function carteiraBdrx() {
  const pedido = Buffer.from(JSON.stringify({ language: 'pt-br', pageNumber: 1, pageSize: 250, index: 'BDRX', segment: '1' })).toString('base64');
  const r = await fetch(`https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/${pedido}`, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`BDRX: HTTP ${r.status}`);
  const j = await r.json();
  const num = (s) => Number(String(s || '').replace(/\./g, '').replace(',', '.'));
  const [d, m, a] = String(j?.header?.date || '').split('/');
  return { data: a ? `20${a}-${m}-${d}` : null, qtd: new Map((j.results || []).map((x) => [x.cod, num(x.theoricalQty)])) };
}

// ---------------------------------------------------------------- leitura do XBRL

const FORMAS = /^(10-K|10-Q|20-F|40-F|10-KT|10-QT)(\/A)?$/;
const g = (nome) => ['us-gaap', nome];
const ifrs = (nome) => ['ifrs-full', nome];

/*
 * Conceitos por campo, em ordem de preferência, nos dois planos (us-gaap das americanas, ifrs-full
 * de quem entrega 20-F em IFRS). Período a período vale o primeiro que existe: a Apple troca
 * SalesRevenueNet por RevenueFromContractWithCustomer em 2018, e a série segue emendada.
 */
const FLUXOS = {
  receita: [g('Revenues'), g('RevenueFromContractWithCustomerExcludingAssessedTax'), g('SalesRevenueNet'), g('RevenueFromContractWithCustomerIncludingAssessedTax'), g('RevenuesNetOfInterestExpense'), ifrs('Revenue'), ifrs('RevenueFromContractsWithCustomers')],
  lucroBruto: [g('GrossProfit'), ifrs('GrossProfit')],
  ebit: [g('OperatingIncomeLoss'), ifrs('ProfitLossFromOperatingActivities')],
  // O do acionista da companhia (controlador); o consolidado só na falta dele.
  lucro: [g('NetIncomeLoss'), g('NetIncomeLossAvailableToCommonStockholdersBasic'), ifrs('ProfitLossAttributableToOwnersOfParent'), g('ProfitLoss'), ifrs('ProfitLoss')],
  depreciacao: [g('DepreciationDepletionAndAmortization'), g('DepreciationAndAmortization'), g('DepreciationAmortizationAndAccretionNet'), ifrs('DepreciationAndAmortisationExpense'), ifrs('DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss')],
  caixaOperacional: [g('NetCashProvidedByUsedInOperatingActivities'), ifrs('CashFlowsFromUsedInOperatingActivities')],
  capex: [g('PaymentsToAcquirePropertyPlantAndEquipment'), g('PaymentsToAcquireProductiveAssets'), ifrs('PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities')],
  dividendosPagos: [g('PaymentsOfDividendsCommonStock'), g('PaymentsOfDividends'), ifrs('DividendsPaidClassifiedAsFinancingActivities'), ifrs('DividendsPaid')],
};
const SALDOS = {
  patrimonio: [g('StockholdersEquity'), ifrs('EquityAttributableToOwnersOfParent'), g('StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'), ifrs('Equity')],
  ativoTotal: [g('Assets'), ifrs('Assets')],
  ativoCirculante: [g('AssetsCurrent'), ifrs('CurrentAssets')],
  passivoCirculante: [g('LiabilitiesCurrent'), ifrs('CurrentLiabilities')],
  caixa: [g('CashAndCashEquivalentsAtCarryingValue'), g('CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'), ifrs('CashAndCashEquivalents')],
  aplicacoes: [g('ShortTermInvestments'), g('MarketableSecuritiesCurrent'), g('AvailableForSaleSecuritiesDebtSecuritiesCurrent')],
  // Dívida financeira (sem arrendamento, como a daqui): a total quando a companhia a dá, senão as partes.
  dividaTotal: [g('LongTermDebt'), g('DebtLongtermAndShorttermCombinedAmount'), ifrs('Borrowings')],
  dividaLongo: [g('LongTermDebtNoncurrent'), ifrs('NoncurrentPortionOfNoncurrentBorrowings'), ifrs('LongtermBorrowings')],
  dividaLongoCorrente: [g('LongTermDebtCurrent'), ifrs('CurrentPortionOfLongtermBorrowings')],
  dividaCurto: [g('ShortTermBorrowings'), g('CommercialPaper'), ifrs('ShorttermBorrowings')],
};

/** Moeda da companhia: a unidade com mais fatos de receita e lucro (USD, BRL, EUR, TWD...). */
function moedaDe(f) {
  const conta = new Map();
  for (const [tax, nome] of [...FLUXOS.receita, ...FLUXOS.lucro]) {
    for (const [u, lista] of Object.entries(f?.facts?.[tax]?.[nome]?.units || {})) if (/^[A-Z]{3}$/.test(u)) conta.set(u, (conta.get(u) || 0) + lista.length);
  }
  return [...conta].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

/** Por (início, fim) ou por data: o valor do conceito de maior preferência, da entrega mais recente. */
function fatosDoCampo(f, lista, moeda, { instante = false } = {}) {
  const por = new Map();
  lista.forEach(([tax, nome], prio) => {
    for (const x of f?.facts?.[tax]?.[nome]?.units?.[moeda] || []) {
      if (!FORMAS.test(x.form || '') || !fin(x.val)) continue;
      if (instante ? x.start : !x.start) continue;
      if (!instante && /^10-Q/.test(x.form) && dias(x.start, x.end) > 300) continue;
      const k = instante ? x.end : `${x.start}|${x.end}`;
      const atual = por.get(k);
      if (!atual || prio < atual.prio || (prio === atual.prio && x.filed > atual.filed)) por.set(k, { inicio: x.start || null, fim: x.end, valor: x.val, prio, filed: x.filed, form: x.form });
    }
  });
  return [...por.values()].sort((a, b) => (a.fim < b.fim ? -1 : a.fim > b.fim ? 1 : 0));
}

const umDiaDepois = (iso) => new Date(Date.parse(`${iso}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
// Até 125 dias: a Pepsi fecha o ano com um quarto trimestre de 16 semanas.
const ehTrimestre = (v) => { const d = dias(v.inicio, v.fim); return d >= 80 && d <= 125; };
const ehAno = (v) => { const d = dias(v.inicio, v.fim); return d >= 350 && d <= 380 && !/^10-Q/.test(v.form || ''); };

/*
 * Trimestre isolado. O 10-Q traz a DRE do trimestre (três meses) e o acumulado do ano, mas o fluxo de
 * caixa só acumulado: o trimestre sai da diferença entre acumulados do mesmo início, e o quarto, do
 * ano menos os nove meses. O que vem publicado isolado vale antes do que sai de conta.
 */
function trimestresDe(vaos) {
  const q = new Map();
  for (const v of vaos) if (ehTrimestre(v)) q.set(v.fim, { inicio: v.inicio, fim: v.fim, valor: v.valor });
  const porInicio = new Map();
  for (const v of vaos) { const d = dias(v.inicio, v.fim); if (d >= 80 && d <= 380 && !(/^10-Q/.test(v.form || '') && d > 300)) (porInicio.get(v.inicio) || porInicio.set(v.inicio, []).get(v.inicio)).push(v); }
  for (const lista of porInicio.values()) {
    lista.sort((a, b) => (a.fim < b.fim ? -1 : 1));
    for (let k = 1; k < lista.length; k++) {
      const a = lista[k - 1]; const b = lista[k];
      const vao = dias(a.fim, b.fim);
      if (vao < 80 || vao > 125 || q.has(b.fim)) continue;
      q.set(b.fim, { inicio: umDiaDepois(a.fim), fim: b.fim, valor: b.valor - a.valor, derivado: true });
    }
  }
  return [...q.values()].sort((a, b) => (a.fim < b.fim ? -1 : 1));
}

/** Doze meses até o último trimestre: o exercício, se termina nele; senão quatro trimestres seguidos. */
function dozeMeses(vaos) {
  const anos = vaos.filter(ehAno);
  const tri = trimestresDe(vaos);
  const ultimoAno = anos[anos.length - 1] || null;
  const ultimoTri = tri[tri.length - 1] || null;
  if (ultimoAno && (!ultimoTri || ultimoTri.fim <= ultimoAno.fim)) return { valor: ultimoAno.valor, fim: ultimoAno.fim, base: 'exercício' };
  if (tri.length >= 4) {
    const quatro = tri.slice(-4);
    const seguidos = quatro.every((x, k) => k === 0 || Math.abs(dias(quatro[k - 1].fim, x.inicio)) <= 7);
    if (seguidos) return { valor: quatro.reduce((t, x) => t + x.valor, 0), fim: quatro[3].fim, base: '4 trimestres' };
  }
  return ultimoAno ? { valor: ultimoAno.valor, fim: ultimoAno.fim, base: 'exercício' } : null;
}

/** Ações em circulação: a capa do último 10-K/10-Q (dei) se recente; senão a média diluída do último trimestre. */
function acoesDe(f, hoje) {
  const capa = (f?.facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares || []).filter((x) => fin(x.val));
  if (capa.length) {
    const fim = capa.map((x) => x.end).sort().pop();
    if (dias(fim, hoje) < 550) {
      const doFim = capa.filter((x) => x.end === fim);
      const ultimaEntrega = doFim.filter((x) => x.accn === doFim[doFim.length - 1].accn);
      return { valor: ultimaEntrega.reduce((t, x) => t + x.val, 0), em: fim, fonte: 'capa do relatório (dei)' };
    }
  }
  for (const [tax, nome] of [g('WeightedAverageNumberOfDilutedSharesOutstanding'), ifrs('AdjustedWeightedAverageShares'), ifrs('WeightedAverageShares')]) {
    const lista = (f?.facts?.[tax]?.[nome]?.units?.shares || []).filter((x) => fin(x.val) && x.start && FORMAS.test(x.form || ''));
    const tri = lista.filter((x) => ehTrimestre({ inicio: x.start, fim: x.end })).sort((a, b) => (a.end < b.end ? -1 : 1));
    const ano = lista.filter((x) => ehAno({ inicio: x.start, fim: x.end })).sort((a, b) => (a.end < b.end ? -1 : 1));
    const ult = [tri[tri.length - 1], ano[ano.length - 1]].filter(Boolean).sort((a, b) => (a.end < b.end ? -1 : 1)).pop();
    if (ult && dias(ult.end, hoje) < 550) return { valor: ult.val, em: ult.end, fonte: `média diluída (${nome})` };
  }
  /*
   * Sem contagem de ações estruturada (a Visa publica por classe, "as-converted"): lucro dividido pelo
   * lucro por ação diluído do mesmo período, os dois publicados pela companhia.
   */
  const moeda = moedaDe(f);
  const lucros = new Map(fatosDoCampo(f, FLUXOS.lucro, moeda).map((v) => [`${v.inicio}|${v.fim}`, v]));
  const lpas = [g('EarningsPerShareDiluted'), ifrs('DilutedEarningsLossPerShare')]
    .flatMap(([tax, nome]) => f?.facts?.[tax]?.[nome]?.units?.[`${moeda}/shares`] || [])
    .filter((x) => x.start && fin(x.val) && x.val !== 0 && FORMAS.test(x.form || ''))
    .sort((a, b) => (a.end < b.end ? -1 : 1));
  for (let k = lpas.length - 1; k >= 0; k--) {
    const x = lpas[k]; const l = lucros.get(`${x.start}|${x.end}`);
    if (l && dias(x.end, hoje) < 550 && Math.sign(l.valor) === Math.sign(x.val)) return { valor: Math.round(l.valor / x.val), em: x.end, fonte: 'lucro dividido pelo lucro por ação diluído do período' };
  }
  return null;
}

/** Valor de mercado em circulação de 30 de junho (dei:EntityPublicFloat), o último. */
function floatDe(f) {
  const lista = (f?.facts?.dei?.EntityPublicFloat?.units?.USD || []).filter((x) => fin(x.val) && x.val > 0);
  const ult = lista.sort((a, b) => (a.end < b.end ? -1 : 1)).pop();
  return ult ? { valor: ult.val, em: ult.end } : null;
}

// ---------------------------------------------------------------- paridade

/*
 * Paridade pela carteira do BDRX: quantidade teórica x 100 / ações. Candidatos limpos (inteiros e
 * 1/2 a 1/20) até 6% da estimativa; vale o que divide a quantidade da B3 sem resto (a B3 multiplica
 * uma contagem de ações redonda pela paridade: BKNG34 dá 176,8 com as ações da SEC e 175 exato com
 * as da B3), e na falta dele o mais perto, até 2%.
 */
const LIMPOS = [...Array.from({ length: 2000 }, (_, i) => i + 1), ...[2, 3, 4, 5, 8, 10, 20].map((k) => 1 / k)];
function paridadePeloBdrx(q, acoes) {
  if (!fin(q) || !fin(acoes) || acoes <= 0) return null;
  const est = (q * 100) / acoes;
  const perto = LIMPOS.map((x) => ({ x, erro: Math.abs(Math.log(est / x)) })).filter((c) => c.erro < 0.06).sort((a, b) => a.erro - b.erro);
  const exato = (x) => Math.abs((q * 100) / x - Math.round((q * 100) / x)) < 1e-6;
  const divide = perto.filter((c) => exato(c.x));
  const escolhido = divide[0] || (perto[0]?.erro < 0.02 ? perto[0] : null);
  return escolhido ? { valor: escolhido.x, estimativa: Number(est.toFixed(3)), erro: Number(escolhido.erro.toFixed(4)) } : { valor: null, estimativa: Number(est.toFixed(3)) };
}

/*
 * Conferência pelo valor de mercado em circulação (dei:EntityPublicFloat, último dia útil de junho):
 * preço do BDR na data (ajustado à escala de hoje) x paridade x ações / dólar tem de dar o float ou
 * um pouco mais (o float exclui o que está com controlador e diretoria). Paridade errada por um
 * fator inteiro sai longe: no ROXO34 a carteira da B3 sugere 1 e o BDR vale 1/6 de ação.
 */
function conferirPeloFloat({ paridade, acoes, float, precoNaData, dolarNaData }) {
  if (!fin(paridade) || !fin(acoes) || !float || !fin(precoNaData) || !fin(dolarNaData)) return null;
  const razao = (precoNaData * paridade * acoes / dolarNaData) / float.valor;
  return { razao: Number(razao.toFixed(3)), ok: razao > 0.85 && razao < 2.2 };
}

export { pegarJson, cikDe, fatosDe, carteiraBdrx, PASTA, SAIDA, FLUXOS, SALDOS, moedaDe, fatosDoCampo, trimestresDe, dozeMeses, acoesDe, floatDe, ehAno, paridadePeloBdrx, conferirPeloFloat };

// ---------------------------------------------------------------- cotação lá fora (só para a paridade)

/*
 * Fechamento atrasado da CBOE (cdn-api.cboe.com, JSON público, sem chave), usado só para descobrir a
 * paridade: dólar x PTAX / preço do BDR no mesmo pregão, arredondado para o número limpo mais perto.
 * Nenhum número da tela sai daqui: o preço do BDR é o da B3, todo dia.
 */
async function fechamentoLaFora(ticker) {
  let r;
  // A CBOE limita a umas 35 consultas seguidas (HTTP 429): espera o que ela pede e tenta de novo.
  for (let k = 0; k < 4; k++) {
    r = await fetch(`https://cdn-api.cboe.com/api/global/delayed_quotes/quotes/${encodeURIComponent(ticker.replace('-', '.'))}.json`, { headers: { 'User-Agent': UA['User-Agent'], Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
    if (r.status !== 429) break;
    await espera((Number(r.headers.get('retry-after')) || 20) * 1000);
  }
  if (!r.ok) return null;
  const d = (await r.json())?.data;
  const preco = fin(d?.close) && d.close > 0 ? d.close : fin(d?.current_price) ? d.current_price : null;
  const quando = String(d?.last_trade_time || '').slice(0, 10);
  return preco && quando ? { preco, data: quando } : null;
}

const MES = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
const fimFiscal = (txt) => { const [m, a] = String(txt || '').split(' '); return MES[m] && /^\d{4}$/.test(a) ? `${a}-${MES[m]}` : null; };

/*
 * Consenso de lucro por ação da Zacks, que a Nasdaq publica por trimestre fiscal (os cinco próximos) e
 * por ano fiscal (os quatro próximos), em dólar por ação listada lá fora (por ADR, no ADR). Lá fora o
 * P/L "forward" mais usado é o dos próximos doze meses (NTM, o do S&P 500 da FactSet): soma dos quatro
 * próximos trimestres. O do ano fiscal (FY1, FY2) vai junto, que é o "P/L 2027" daqui. Projeção não
 * é documento público: a SEC não tem, e a fonte vai escrita ao lado do número.
 */
async function consensoLaFora(ticker) {
  let r;
  for (let k = 0; k < 3; k++) {
    r = await fetch(`https://api.nasdaq.com/api/analyst/${encodeURIComponent(ticker.replace('-', '.'))}/earnings-forecast`, { headers: { 'User-Agent': UA['User-Agent'], Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
    if (r.status !== 429) break;
    await espera(20000);
  }
  if (!r.ok) return null;
  const d = (await r.json())?.data;
  const linhas = (lista) => (lista || []).map((x) => ({ fim: fimFiscal(x.fiscalEnd), eps: fin(x.consensusEPSForecast) ? x.consensusEPSForecast : null, estimativas: x.noOfEstimates ?? null })).filter((x) => x.fim && fin(x.eps));
  const tri = linhas(d?.quarterlyForecast?.rows);
  const anos = linhas(d?.yearlyForecast?.rows);
  if (!tri.length && !anos.length) return null;
  const quatro = tri.slice(0, 4);
  return {
    ntm: quatro.length === 4 ? { eps: quatro.reduce((t, x) => t + x.eps, 0), ate: quatro[3].fim, estimativas: Math.min(...quatro.map((x) => x.estimativas ?? 0)) } : null,
    anos,
    fonte: 'consenso Zacks publicado pela Nasdaq',
  };
}

/**
 * Candidato limpo mais perto da estimativa pelo preço (até 5%). Com a carteira do BDRX, desempata quem
 * divide a quantidade dela sem resto (a B3 multiplica uma contagem de ações inteira pela paridade);
 * sem ela, só aceita quando o vizinho está longe: paridade alta tem vizinho a menos de 1%.
 */
function paridadePeloPreco(est, q) {
  if (!fin(est) || est <= 0) return null;
  const perto = LIMPOS.map((x) => ({ x, erro: Math.abs(Math.log(est / x)) })).filter((c) => c.erro < 0.05).sort((a, b) => a.erro - b.erro);
  if (!perto.length) return null;
  if (fin(q)) {
    const exatos = perto.filter((c) => { const a = (q * 100) / c.x; return Math.abs(a - Math.round(a)) < 1e-6; });
    if (exatos.length) return { valor: exatos[0].x, erro: exatos[0].erro, desempate: 'BDRX' };
  }
  if (perto.length > 1 && perto[1].erro - perto[0].erro < 0.01) return null;
  return { valor: perto[0].x, erro: perto[0].erro, desempate: null };
}

/** PTAX de venda do BCB (Olinda) dos últimos dias, por data: USD, EUR, DKK, CAD e as outras do boletim. */
async function cambioBcb(moeda, hoje) {
  const br = (iso) => `${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}`;
  const de = new Date(Date.parse(`${hoje}T12:00:00Z`) - 20 * 864e5).toISOString().slice(0, 10);
  const url = `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@moeda='${moeda}'&@dataInicial='${br(de)}'&@dataFinalCotacao='${br(hoje)}'&$format=json`;
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) return null;
  const mapa = new Map();
  for (const x of (await r.json()).value || []) if (x.tipoBoletim === 'Fechamento' || !mapa.has(String(x.dataHoraCotacao).slice(0, 10))) mapa.set(String(x.dataHoraCotacao).slice(0, 10), x.cotacaoVenda);
  return mapa.size ? mapa : null;
}
const ateA = (mapa, d) => { let melhor = null; for (const [k, v] of mapa || []) if (k <= d && fin(v) && (!melhor || k > melhor[0])) melhor = [k, v]; return melhor; };

// ---------------------------------------------------------------- reserva: o 20-F que a SEC não estruturou

const numNasdaq = (s) => { if (s == null || s === '' || s === '--') return null; const n = Number(String(s).replace(/[$,]/g, '')); return Number.isFinite(n) ? n : null; };
const isoNasdaq = (s) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s || '').trim()); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null; };
async function nasdaqJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA['User-Agent'], Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  return r.ok ? r.json() : null;
}
/*
 * Quem entrega o 20-F em IFRS parou de aparecer na API estruturada da SEC (companyfacts) depois do
 * exercício de 2024: a XP protocolou o 20-F de 2025 com XBRL em 29/04/2026 e a API continua em
 * 31/12/2024, e o mesmo com a Nu. O arquivo original fica no www.sec.gov, que exige e-mail de contato.
 * A reserva é a tabela anual da Nasdaq (`company/<T>/financials?frequency=1`, em milhares de dólares),
 * que reproduz o 20-F: o 2024 da Nu bate com a SEC ao dólar (lucro de 1.972.112 mil, patrimônio de
 * 7.646.289 mil). Quem reporta em real aparece convertido pelo dólar do fim do exercício e volta para o
 * real pela PTAX do mesmo dia (a XP de 2024 fica 0,3% acima da SEC). O lucro é o do acionista da
 * companhia (a linha "Net Income" já vem depois dos minoritários).
 */
async function exerciciosNasdaq(ticker) {
  const d = (await nasdaqJson(`https://api.nasdaq.com/api/company/${encodeURIComponent(ticker)}/financials?frequency=1`))?.data;
  const inc = d?.incomeStatementTable; const bal = d?.balanceSheetTable; const cx = d?.cashFlowTable;
  if (!inc?.headers || !Array.isArray(inc.rows)) return [];
  const linha = (tab, rotulo, col) => { const n = numNasdaq((tab?.rows || []).find((x) => x.value1 === rotulo)?.[col]); return n === null ? null : n * 1000; };
  return Object.entries(inc.headers).filter(([col]) => col !== 'value1').map(([col, rot]) => {
    const fim = isoNasdaq(rot);
    if (!fim) return null;
    const curto = linha(bal, 'Short-Term Debt / Current Portion of Long-Term Debt', col); const longo = linha(bal, 'Long-Term Debt', col);
    return {
      fim, receita: linha(inc, 'Total Revenue', col), lucro: linha(inc, 'Net Income', col),
      patrimonio: linha(bal, 'Total Equity', col), ativoTotal: linha(bal, 'Total Assets', col), caixa: linha(bal, 'Cash and Cash Equivalents', col),
      dividaBruta: fin(curto) || fin(longo) ? (curto || 0) + (longo || 0) : null,
      caixaOperacional: linha(cx, 'Net Cash Flow-Operating', col), capex: linha(cx, 'Capital Expenditures', col), depreciacao: linha(cx, 'Depreciation', col),
    };
  }).filter((x) => x && fin(x.lucro));
}
/*
 * Ações das duas classes somadas: o valor de mercado da Nasdaq dividido pelo último preço dela.
 * Conferido na NVIDIA: dá as 24,1 bilhões da capa do 10-Q, exatas. O "Total Shares Outstanding" da
 * mesma Nasdaq conta só a classe listada (Nu: 3,8 bilhões, contra 4,86 bilhões com a classe B).
 */
async function acoesNasdaq(ticker) {
  const [s, i] = await Promise.all([
    nasdaqJson(`https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker)}/summary?assetclass=stocks`),
    nasdaqJson(`https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker)}/info?assetclass=stocks`),
  ]);
  const mcap = numNasdaq(s?.data?.summaryData?.MarketCap?.value);
  const preco = numNasdaq(i?.data?.primaryData?.lastSalePrice);
  if (!(mcap > 0 && preco > 0)) return null;
  const m = /([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/.exec(String(i?.data?.primaryData?.lastTradeTimestamp || ''));
  return { valor: Math.round(mcap / preco), em: m ? `${m[3]}-${MES[m[1]]}-${m[2].padStart(2, '0')}` : null, fonte: 'Nasdaq: valor de mercado dividido pelo último preço (as classes somadas)' };
}
/** O exercício mais novo que o da SEC, na moeda da companhia, se o ano em comum bater com a SEC. */
async function reservaNasdaq(r, hoje) {
  const anos = await exerciciosNasdaq(r.tickerEua);
  if (!anos.length) return { erro: 'a Nasdaq não tem os exercícios' };
  const convertidos = [];
  for (const a of anos) {
    let f = r.moeda === 'USD' ? 1 : null;
    if (r.moeda === 'BRL') f = ateA(await cambioBcb('USD', a.fim), a.fim)?.[1] ?? null;
    if (!fin(f)) continue;
    convertidos.push(Object.fromEntries(Object.entries(a).map(([k, v]) => [k, k === 'fim' ? v : fin(v) ? v * f : null])));
  }
  const comum = convertidos.find((a) => (r.anual || []).some((x) => x.fim === a.fim && fin(x.lucro) && fin(x.patrimonio)));
  if (!comum) return { erro: 'sem exercício em comum com a SEC para conferir' };
  const sec = r.anual.find((x) => x.fim === comum.fim);
  const conferido = { fim: comum.fim, lucro: comum.lucro / sec.lucro - 1, patrimonio: comum.patrimonio / sec.patrimonio - 1 };
  if (Math.abs(conferido.lucro) > 0.015 || Math.abs(conferido.patrimonio) > 0.015) {
    return { erro: `a Nasdaq não bate com a SEC em ${comum.fim} (lucro ${(conferido.lucro * 100).toFixed(1)}%, patrimônio ${(conferido.patrimonio * 100).toFixed(1)}%)` };
  }
  const novo = convertidos.filter((a) => a.fim > (r.doze?.fim || '')).sort((a, b) => a.fim.localeCompare(b.fim)).pop();
  if (!novo) return { erro: 'a Nasdaq também não tem exercício mais novo' };
  if (dias(novo.fim, hoje) > 480) return { erro: `o exercício mais novo na Nasdaq é de ${novo.fim}` };
  return { novo, conferido };
}

// ---------------------------------------------------------------- montagem

/** Companhias que mudaram de CIK: o histórico fica no antigo (ExxonMobil virou holding em 2026). */
const CIKS_ANTIGOS = { EXXO34: [34088] };
/** Banco, corretora e seguradora: dívida é matéria-prima, e EV e dívida/EBITDA não se aplicam. */
const FINANCEIRAS = new Set(['JPMC34', 'BOAC34', 'CTGP34', 'WFCO34', 'GSGI34', 'MSBR34', 'ROXO34', 'XPBR31', 'INBR34', 'BERK34']);
/** Balanço na CVM (trimestral, em real): ficam com a base de lá, não com o 20-F anual da SEC. */
const PELA_CVM = new Set(['INBR34', 'AURA33', 'JBSS32']);

function juntarFatos(principal, antigos) {
  if (!antigos.length) return principal;
  const out = JSON.parse(JSON.stringify(principal));
  for (const f of antigos) {
    for (const [tax, conceitos] of Object.entries(f.facts || {})) {
      for (const [nome, c] of Object.entries(conceitos)) {
        const destino = ((out.facts[tax] ||= {})[nome] ||= { units: {} });
        for (const [u, lista] of Object.entries(c.units || {})) (destino.units[u] ||= []).push(...lista);
      }
    }
  }
  return out;
}

function montarBalanco(f, hoje) {
  const moeda = moedaDe(f);
  if (!moeda) return null;
  const fluxo = {};
  const anuaisPor = {};
  const trimestraisPor = {};
  for (const [campo, lista] of Object.entries(FLUXOS)) {
    const vaos = fatosDoCampo(f, lista, moeda);
    fluxo[campo] = dozeMeses(vaos);
    anuaisPor[campo] = new Map(vaos.filter(ehAno).map((v) => [v.fim, v.valor]));
    trimestraisPor[campo] = new Map(trimestresDe(vaos).map((v) => [v.fim, v.valor]));
  }
  const saldos = {};
  const saldosPor = {};
  for (const [campo, lista] of Object.entries(SALDOS)) {
    const v = fatosDoCampo(f, lista, moeda, { instante: true });
    saldosPor[campo] = new Map(v.map((x) => [x.fim, x.valor]));
    saldos[campo] = v[v.length - 1] || null;
  }
  const fimBal = saldos.patrimonio?.fim || saldos.ativoTotal?.fim || null;
  const noFim = (campo) => (fimBal ? saldosPor[campo].get(fimBal) ?? null : null);
  const dividaBruta = (() => {
    const total = noFim('dividaTotal');
    const curto = noFim('dividaCurto') || 0;
    if (fin(total)) return total + curto;
    const partes = [noFim('dividaLongo'), noFim('dividaLongoCorrente'), noFim('dividaCurto')].filter(fin);
    return partes.length ? partes.reduce((a, b) => a + b, 0) : null;
  })();
  const balanco = {
    em: fimBal, patrimonio: noFim('patrimonio'), ativoTotal: noFim('ativoTotal'), ativoCirculante: noFim('ativoCirculante'),
    passivoCirculante: noFim('passivoCirculante'), caixa: noFim('caixa'), aplicacoes: noFim('aplicacoes'), dividaBruta,
  };
  balanco.dividaLiquida = fin(dividaBruta) ? dividaBruta - (balanco.caixa || 0) - (balanco.aplicacoes || 0) : null;
  const doze = Object.fromEntries(Object.entries(fluxo).map(([k, v]) => [k, v?.valor ?? null]));
  doze.fim = fluxo.lucro?.fim || fluxo.receita?.fim || null;
  doze.base = fluxo.lucro?.base || fluxo.receita?.base || null;
  doze.ebitda = fin(doze.ebit) && fin(doze.depreciacao) ? doze.ebit + Math.abs(doze.depreciacao) : null;
  // Exercícios: os dez últimos, com margem e ROE do ano.
  const anos = [...anuaisPor.receita.keys(), ...anuaisPor.lucro.keys()].filter((x, i, a) => a.indexOf(x) === i).sort().slice(-10);
  const anual = anos.map((fim) => {
    const receita = anuaisPor.receita.get(fim) ?? null;
    const lucro = anuaisPor.lucro.get(fim) ?? null;
    const pl = saldosPor.patrimonio.get(fim) ?? null;
    return { fim, receita, lucro, ebit: anuaisPor.ebit.get(fim) ?? null, patrimonio: pl,
      margemLiquida: fin(lucro) && receita > 0 ? lucro / receita : null, roe: fin(lucro) && pl > 0 ? lucro / pl : null };
  });
  const tri = [...trimestraisPor.receita.keys(), ...trimestraisPor.lucro.keys()].filter((x, i, a) => a.indexOf(x) === i).sort().slice(-12);
  const trimestral = tri.map((fim) => ({ fim, receita: trimestraisPor.receita.get(fim) ?? null, lucro: trimestraisPor.lucro.get(fim) ?? null }));
  const cagr = (campo) => {
    const a = anual.filter((x) => fin(x[campo]));
    if (a.length < 6) return null;
    const ini = a[a.length - 6][campo]; const fim = a[a.length - 1][campo];
    return ini > 0 && fim > 0 ? (fim / ini) ** (1 / 5) - 1 : null;
  };
  /*
   * Doze meses de até 16 meses atrás valem, com a data na tela: quem só entrega o anual (20-F) tem o
   * exercício, e a Citi tem os trimestres de 2026 fora da API da SEC. Mais velho que isso, não.
   */
  const soAnual = doze.base === 'exercício' && trimestraisPor.lucro.size === 0;
  const velho = doze.fim ? dias(doze.fim, hoje) > 480 : true;
  return { moeda, doze, balanco, anual, trimestral, cagrReceita5: cagr('receita'), cagrLucro5: cagr('lucro'), defasado: velho, soAnual };
}

/** Indicadores do BDR com o preço da B3 e o câmbio do dia (moeda da companhia em reais). */
export function indicadoresDoBdr(b, { precoBdr, cambio }) {
  const { doze, balanco } = b;
  const fin2 = (num, den) => (fin(num) && fin(den) && den > 0 ? num / den : null);
  const acoes = b.acoes?.valor; const par = b.paridade?.valor;
  const vmMoeda = fin(precoBdr) && fin(par) && fin(acoes) && fin(cambio) && cambio > 0 ? (precoBdr * par * acoes) / cambio : null;
  const fina = b.financeira;
  const ev = !fina && fin(vmMoeda) && fin(balanco.dividaLiquida) ? vmMoeda + balanco.dividaLiquida : null;
  const emReais = (x) => (fin(x) && fin(cambio) ? x * cambio : null);
  return {
    pl: doze.lucro > 0 ? fin2(vmMoeda, doze.lucro) : null,
    pvp: fin2(vmMoeda, balanco.patrimonio),
    psr: fina ? null : fin2(vmMoeda, doze.receita),
    pAtivo: fin2(vmMoeda, balanco.ativoTotal),
    evEbitda: fina || !(doze.ebitda > 0) ? null : fin2(ev, doze.ebitda),
    evEbit: fina || !(doze.ebit > 0) ? null : fin2(ev, doze.ebit),
    pEbitda: fina || !(doze.ebitda > 0) ? null : fin2(vmMoeda, doze.ebitda),
    pEbit: fina || !(doze.ebit > 0) ? null : fin2(vmMoeda, doze.ebit),
    // Por BDR, em reais: o lucro e o patrimônio da companhia divididos pelos BDRs que ela equivaleria.
    lpaPapel: fin(acoes) && fin(par) ? emReais(doze.lucro) / (acoes * par) : null,
    vpaPapel: fin(acoes) && fin(par) ? emReais(balanco.patrimonio) / (acoes * par) : null,
    dy: fin(doze.dividendosPagos) && fin(vmMoeda) && vmMoeda > 0 ? Math.abs(doze.dividendosPagos) / vmMoeda : null,
    payout: fin(doze.dividendosPagos) && doze.lucro > 0 ? Math.abs(doze.dividendosPagos) / doze.lucro : null,
    margemBruta: fina ? null : fin2(doze.lucroBruto, doze.receita),
    margemEbitda: fina ? null : fin2(doze.ebitda, doze.receita),
    margemEbit: fina ? null : fin2(doze.ebit, doze.receita),
    margemLiquida: fin2(doze.lucro, doze.receita),
    roe: balanco.patrimonio > 0 && fin(doze.lucro) ? doze.lucro / balanco.patrimonio : null,
    roa: balanco.ativoTotal > 0 && fin(doze.lucro) ? doze.lucro / balanco.ativoTotal : null,
    giroAtivos: fina ? null : fin2(doze.receita, balanco.ativoTotal),
    liquidezCorrente: fina ? null : fin2(balanco.ativoCirculante, balanco.passivoCirculante),
    dividaLiquida: fina ? null : emReais(balanco.dividaLiquida),
    divLiqPl: fina ? null : (fin(balanco.dividaLiquida) && balanco.patrimonio > 0 ? balanco.dividaLiquida / balanco.patrimonio : null),
    divLiqEbitda: fina || !(doze.ebitda > 0) ? null : (fin(balanco.dividaLiquida) ? balanco.dividaLiquida / doze.ebitda : null),
    divLiqEbit: fina || !(doze.ebit > 0) ? null : (fin(balanco.dividaLiquida) ? balanco.dividaLiquida / doze.ebit : null),
    cagrReceita5: b.cagrReceita5, cagrLucro5: b.cagrLucro5,
    receita12m: emReais(doze.receita), ebitda12m: fina ? null : emReais(doze.ebitda), ebit12m: fina ? null : emReais(doze.ebit), lucro12m: emReais(doze.lucro),
    patrimonio: emReais(balanco.patrimonio), ativoTotal: emReais(balanco.ativoTotal),
    ev: emReais(ev), valorDeMercado: emReais(vmMoeda),
  };
}

/** Ações em circulação das emissoras que entregam ITR à CVM (composição do capital, menos tesouraria). */
async function acoesNaCvm(cnpjs) {
  const { execFileSync } = await import('node:child_process');
  const out = new Map();
  for (const ano of [new Date().getFullYear(), new Date().getFullYear() - 1]) {
    const zip = path.join(CACHE, `cvm_itr_${ano}.zip`);
    if (!fs.existsSync(zip)) continue;
    let texto;
    try { texto = execFileSync('unzip', ['-p', zip, `itr_cia_aberta_composicao_capital_${ano}.csv`], { maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).toString('latin1'); } catch { continue; }
    const [cab, ...linhas] = texto.split(/\r?\n/);
    const i = Object.fromEntries(cab.split(';').map((n, k) => [n, k]));
    for (const l of linhas) {
      const c = l.split(';');
      const cnpj = String(c[i.CNPJ_CIA] || '').replace(/\D/g, '');
      if (!cnpjs.has(cnpj)) continue;
      const data = c[i.DT_REFER];
      const total = Number(c[i.QT_ACAO_TOTAL_CAP_INTEGR]) - (Number(c[i.QT_ACAO_TOTAL_TESOURO]) || 0);
      if (total > 0 && (!out.has(cnpj) || out.get(cnpj).em < data)) out.set(cnpj, { valor: total, em: data, fonte: 'composição do capital no ITR (CVM), sem tesouraria' });
    }
  }
  return out;
}

const lerJson = (arq, padrao = null) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return padrao; } };

async function principal() {
  fs.mkdirSync(PASTA, { recursive: true });
  const hoje = new Date().toISOString().slice(0, 10);
  const anterior = lerJson(SAIDA, {});
  const u = lerJson(path.join(CACHE, 'universo.json'), { empresas: {} });
  const linhaDe = new Map(Object.values(u.empresas).flatMap((l) => (l.tickers || [l.ticker]).map((t) => [t, l])));
  const precos = lerJson(path.join(CACHE, 'simulador-precos.json'));
  // Fechamento do BDR no pregão da cotação lá fora; papel que não negociou no dia fica com o último dos 5 anteriores.
  const fechamentoBdr = (t, data) => {
    const s = precos?.series?.[t];
    if (!s) return null;
    const fim = precos.datas.lastIndexOf(data) >= 0 ? precos.datas.lastIndexOf(data) : precos.datas.filter((d) => d <= data).length - 1;
    for (let k = fim - s.i; k >= Math.max(0, fim - s.i - 5); k--) if (k < s.c.length && fin(s.c[k])) return s.c[k];
    return null;
  };
  const fund = lerJson(path.join(CACHE, 'fundamentos.json'), { empresas: {} });

  // CIK de cada ticker lá fora: guardado e refeito a cada 30 dias.
  const arqCiks = path.join(PASTA, 'ciks.json');
  const ciks = lerJson(arqCiks, {});
  for (const [bdr, t] of Object.entries(TICKER_LA_FORA)) {
    const g = ciks[bdr];
    if (g?.ticker === t && g.cik && dias(g.em, hoje) < 30) continue;
    try { const c = await cikDe(t); if (c) ciks[bdr] = { ticker: t, cik: c.cik, nome: c.nome, em: hoje }; } catch { /* fica o guardado */ }
    await espera(200);
  }
  fs.writeFileSync(arqCiks, JSON.stringify(ciks, null, 1));

  let bdrx;
  try { bdrx = await carteiraBdrx(); } catch (e) {
    bdrx = { data: anterior.bdrx?.data || null, qtd: new Map(Object.entries(anterior.bdrx?.qtd || {})) };
    console.log(`  BDRX: ${e.message}; fica a carteira de ${bdrx.data}`);
  }

  // Fechamento lá fora (só para a paridade), guardado por 6 dias.
  const arqCot = path.join(PASTA, 'fechamentos-eua.json');
  const cot = lerJson(arqCot, {});
  for (const [bdr, t] of Object.entries(TICKER_LA_FORA)) {
    if (cot[bdr] && dias(cot[bdr].buscadoEm, hoje) < 6) continue;
    try { const x = await fechamentoLaFora(t); if (x) cot[bdr] = { ...x, buscadoEm: hoje }; } catch { /* fica o anterior */ }
    await espera(1200);
  }
  fs.writeFileSync(arqCot, JSON.stringify(cot, null, 1));
  const arqCons = path.join(PASTA, 'consenso-eua.json');
  const cons = lerJson(arqCons, {});
  for (const [bdr, t] of Object.entries(TICKER_LA_FORA)) {
    if (cons[bdr] && dias(cons[bdr].buscadoEm, hoje) < 6) continue;
    try { const x = await consensoLaFora(t); cons[bdr] = x ? { ...x, buscadoEm: hoje } : { vazio: true, buscadoEm: hoje }; } catch { /* fica o anterior */ }
    await espera(1200);
  }
  fs.writeFileSync(arqCons, JSON.stringify(cons, null, 1));

  const moedas = new Map();
  const cambio = async (moeda) => {
    if (moeda === 'BRL') return new Map([['1900-01-01', 1]]);
    if (!moedas.has(moeda)) moedas.set(moeda, await cambioBcb(moeda, hoje).catch(() => null));
    return moedas.get(moeda);
  };
  const usd = await cambio('USD');

  const cnpjsCvm = new Map([['INBR34', 'INBR'], ['AURA33', 'AURA'], ['JBSS32', 'JBSS']].map(([b, p]) => [b, String(fund.empresas[p]?.cnpj || '').replace(/\D/g, '')]));
  const acoesCvm = await acoesNaCvm(new Set([...cnpjsCvm.values()].filter(Boolean)));

  const bdrs = {};
  const relatorio = { semCik: [], semParidade: [], defasados: [], pelaNasdaq: [], semMoeda: [], conferidosPeloBdrx: 0, divergentesDoBdrx: [] };
  for (const [bdr, t] of Object.entries(TICKER_LA_FORA)) {
    const linha = linhaDe.get(bdr);
    const r = { t: bdr, tickerEua: t, nome: ciks[bdr]?.nome || null, cik: ciks[bdr]?.cik || null, financeira: FINANCEIRAS.has(bdr), avisos: [] };
    // Paridade: fechamento lá fora x PTAX do dia / fechamento do BDR no mesmo pregão.
    const c = cot[bdr];
    const dolar = c ? ateA(usd, c.data) : null;
    const pBdr = c ? fechamentoBdr(bdr, c.data) : null;
    const q = bdrx.qtd.get(bdr);
    const est = c && dolar && pBdr ? (c.preco * dolar[1]) / pBdr : null;
    const par = paridadePeloPreco(est, q);
    r.paridade = par ? { valor: par.valor, pelaCotacao: Number(est.toFixed(3)), data: c.data, desempate: par.desempate } : null;

    const cs = cons[bdr];
    const dolarHoje = ateA(usd, linha?.dataPreco || hoje);
    if (cs && !cs.vazio && fin(linha?.preco) && r.paridade?.valor && dolarHoje) {
      const precoLaFora = (linha.preco * r.paridade.valor) / dolarHoje[1];
      const pl = (eps) => (eps > 0 ? precoLaFora / eps : null);
      r.projecao = {
        fonte: cs.fonte, em: cs.buscadoEm, precoLaFora: Number(precoLaFora.toFixed(4)), dolar: { valor: dolarHoje[1], data: dolarHoje[0] },
        ntm: cs.ntm ? { ...cs.ntm, pl: pl(cs.ntm.eps) } : null,
        anos: cs.anos.map((x) => ({ ...x, pl: pl(x.eps) })),
      };
    }
    if (PELA_CVM.has(bdr)) {
      const cnpj = cnpjsCvm.get(bdr);
      r.fonte = 'CVM';
      r.prefixoCvm = { INBR34: 'INBR', AURA33: 'AURA', JBSS32: 'JBSS' }[bdr];
      r.acoes = acoesCvm.get(cnpj) || null;
      r.moeda = 'BRL';
      if (!r.paridade?.valor) relatorio.semParidade.push(bdr);
      bdrs[bdr] = r;
      continue;
    }
    if (!r.cik) { relatorio.semCik.push(bdr); bdrs[bdr] = r; continue; }
    let f;
    try {
      f = await fatosDe(r.cik);
      const antigos = [];
      for (const cik of CIKS_ANTIGOS[bdr] || []) antigos.push(await fatosDe(cik));
      f = juntarFatos(f, antigos.filter(Boolean));
    } catch (e) { r.avisos.push(`SEC não respondeu (${e.message})`); bdrs[bdr] = r; continue; }
    const bal = montarBalanco(f, hoje);
    if (!bal) { relatorio.semMoeda.push(bdr); r.avisos.push('sem demonstração estruturada na SEC'); bdrs[bdr] = r; continue; }
    Object.assign(r, bal, { fonte: 'SEC', acoes: acoesDe(f, hoje), float: floatDe(f) });
    /*
     * A carteira do BDRX confere por outro caminho. Perto da cotação (até 4%), a dela vale: com as
     * ações da SEC ela erra menos que um pregão de diferença entre lá e cá (AVGO34: 70 pelo BDRX,
     * 71,5 pela cotação). Longe, a B3 contou outra base de ações e a coincidência engana: na Meta, com
     * as ações das duas classes, o BDRX dá 24 redondo, e a B3 conta só a classe A (paridade 28).
     */
    const peloBdrx = q ? paridadePeloBdrx(q, r.acoes?.valor) : null;
    if (peloBdrx?.valor && fin(est) && Math.abs(Math.log(est / peloBdrx.valor)) < 0.04) {
      if (r.paridade?.valor === peloBdrx.valor) relatorio.conferidosPeloBdrx += 1;
      else relatorio.divergentesDoBdrx.push(`${bdr} cotação ${r.paridade?.valor ?? '—'} (${est.toFixed(1)}), vale o BDRX ${peloBdrx.valor}`);
      r.paridade = { valor: peloBdrx.valor, pelaCotacao: Number(est.toFixed(3)), data: c.data, desempate: 'BDRX com as ações da SEC' };
    } else if (peloBdrx?.valor && r.paridade?.valor && peloBdrx.valor !== r.paridade.valor) {
      relatorio.divergentesDoBdrx.push(`${bdr} vale a cotação ${r.paridade.valor} (BDRX daria ${peloBdrx.valor}: outra base de ações)`);
    }
    if (!r.paridade?.valor) relatorio.semParidade.push(bdr);
    let defasado = bal.defasado;
    if (defasado && r.tickerEua) {
      // Balanço velho na SEC: o exercício seguinte pela Nasdaq (reservaNasdaq), conferido no ano em comum.
      const res = await reservaNasdaq(r, hoje).catch((e) => ({ erro: e.message }));
      if (res.novo) {
        const n = res.novo;
        r.doze = { receita: n.receita, lucroBruto: null, ebit: null, lucro: n.lucro, depreciacao: n.depreciacao, caixaOperacional: n.caixaOperacional, capex: n.capex, dividendosPagos: null, fim: n.fim, base: 'exercício', ebitda: null };
        r.balanco = { em: n.fim, patrimonio: n.patrimonio, ativoTotal: n.ativoTotal, ativoCirculante: null, passivoCirculante: null, caixa: n.caixa, aplicacoes: null, dividaBruta: n.dividaBruta, dividaLiquida: fin(n.dividaBruta) ? n.dividaBruta - (n.caixa || 0) : null };
        r.anual = [...(r.anual || []).filter((x) => x.fim !== n.fim), { fim: n.fim, receita: n.receita, lucro: n.lucro, ebit: null, patrimonio: n.patrimonio, margemLiquida: fin(n.lucro) && n.receita > 0 ? n.lucro / n.receita : null, roe: fin(n.lucro) && n.patrimonio > 0 ? n.lucro / n.patrimonio : null }].slice(-10);
        r.fonte = 'SEC e Nasdaq';
        r.nasdaq = { exercicio: n.fim, conferidoCom: res.conferido };
        r.defasado = false;
        defasado = false;
        if (!r.acoes?.valor) r.acoes = await acoesNasdaq(r.tickerEua);
        r.avisos.push(`exercício de ${n.fim.slice(0, 4)} pela Nasdaq: a SEC não estruturou o 20-F (conferido contra a SEC em ${res.conferido.fim.slice(0, 4)}: lucro ${(res.conferido.lucro * 100).toFixed(2)}%, patrimônio ${(res.conferido.patrimonio * 100).toFixed(2)}%)`);
        relatorio.pelaNasdaq.push(`${bdr} (${n.fim})`);
      } else r.avisos.push(`reserva da Nasdaq: ${res.erro}`);
    }
    if (defasado) { relatorio.defasados.push(`${bdr} (${bal.doze.fim})`); r.avisos.push(`último balanço estruturado na SEC é de ${bal.doze.fim}`); }
    else if (r.doze.fim && dias(r.doze.fim, hoje) > 200) r.avisos.push(`doze meses até ${r.doze.fim} (${r.doze.base}): ${r.nasdaq ? 'o 20-F do exercício pela Nasdaq' : 'a SEC ainda não tem os trimestres seguintes estruturados'}`);
    // Indicadores com o preço de hoje do BDR e o câmbio da moeda da companhia.
    const fx = ateA(await cambio(r.moeda), linha?.dataPreco || hoje);
    if (!fx) { relatorio.semMoeda.push(`${bdr} (${r.moeda})`); r.avisos.push(`sem PTAX do BCB para ${r.moeda}`); }
    if (!defasado && fx && r.paridade?.valor) {
      r.cambio = { moeda: r.moeda, valor: fx[1], data: fx[0] };
      r.preco = { bdr: linha?.preco ?? null, data: linha?.dataPreco ?? null };
      r.indicadores = indicadoresDoBdr(r, { precoBdr: linha?.preco, cambio: fx[1] });
    }
    bdrs[bdr] = r;
  }

  const saida = {
    geradoEm: new Date().toISOString(),
    fonte: 'SEC (data.sec.gov, XBRL do 10-K, 10-Q e 20-F); CVM para quem entrega ITR aqui (Inter, Aura, JBS N.V.); paridade pela cotação de fechamento lá fora (CBOE) e a PTAX do BCB, conferida pela carteira do BDRX da B3',
    bdrx: { data: bdrx.data, qtd: Object.fromEntries(bdrx.qtd) },
    bdrs,
    relatorio,
  };
  fs.writeFileSync(`${SAIDA}.parcial`, JSON.stringify(saida));
  fs.renameSync(`${SAIDA}.parcial`, SAIDA);
  const com = Object.values(bdrs).filter((b) => b.indicadores?.pl != null || b.fonte === 'CVM');
  console.log(`\n  BDRs: ${Object.keys(bdrs).length} na tabela · ${Object.values(bdrs).filter((b) => b.indicadores).length} com indicadores da SEC · ${[...PELA_CVM].length} pela CVM`);
  console.log(`  paridade: ${Object.values(bdrs).filter((b) => b.paridade?.valor).length} pela cotação, ${relatorio.conferidosPeloBdrx} conferidas também pela carteira do BDRX${relatorio.divergentesDoBdrx.length ? `; diferem do BDRX: ${relatorio.divergentesDoBdrx.join(' · ')}` : ''}`);
  if (relatorio.semParidade.length) console.log(`  sem paridade: ${relatorio.semParidade.join(' ')}`);
  if (relatorio.pelaNasdaq.length) console.log(`  exercício pela Nasdaq (a SEC parou no anterior): ${relatorio.pelaNasdaq.join(' ')}`);
  if (relatorio.defasados.length) console.log(`  balanço velho na SEC: ${relatorio.defasados.join(' ')}`);
  if (relatorio.semMoeda.length) console.log(`  sem moeda ou câmbio: ${relatorio.semMoeda.join(' ')}`);
  console.log(`  ${com.length} com P/L ou balanço da CVM · gravado em ${path.relative(RAIZ, SAIDA)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((e) => { console.error('\n  Falhou:', e.stack || e.message, '\n'); process.exit(1); });
}

/** O P/L projetado refeito com o preço do BDR do dia (o consenso e a paridade ficam os da coleta). */
export function projecaoComPreco(b, preco) {
  const p = b?.projecao;
  const par = b?.paridade?.valor;
  const dolar = p?.dolar?.valor;
  if (!p || !fin(preco) || !fin(par) || !fin(dolar)) return p || null;
  const laFora = (preco * par) / dolar;
  const pl = (eps) => (eps > 0 ? laFora / eps : null);
  return { ...p, precoLaFora: Number(laFora.toFixed(4)), ntm: p.ntm ? { ...p.ntm, pl: pl(p.ntm.eps) } : null, anos: (p.anos || []).map((x) => ({ ...x, pl: pl(x.eps) })) };
}
