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
import { jsonDoYahoo } from './_yahoo-apple.mjs';
import { BALANCOS_6K, lerBalanco6k, trimestresDos6k, candidatos6k } from './_trimestres-6k.mjs';
import { carregarEnv } from '../api/_core.js';
import { urlsDoYahoo, lerSeriesDoYahoo, conferirComSec, trimestresConferidos, unirTrimestres } from './_trimestres-yahoo.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const PASTA = path.join(CACHE, 'sec');
// BDRS_SAIDA: ensaio numa saída à parte. As rodadas do site de 30 em 30 minutos leem o cache de verdade e
// publicam o pacote por cima do código no ar: experimento não grava aqui.
const SAIDA = process.env.BDRS_SAIDA ? path.resolve(process.env.BDRS_SAIDA) : path.join(CACHE, 'bdrs-sec.json');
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
  // 23/11/2026 (pedido do dono: "pq não temos space x?"): os BDRs que entraram com a base nova (estreia recente ou
  // liquidez de agora) e os de R$ 200 mil/dia ou mais que não tinham ticker lá fora. Cada um conferido na busca
  // da EDGAR pelo nome do pregão; a busca automática errava S&P Global (Spire), AT&T (Attovia), Texas Instruments
  // (Entergy Texas), Applied Digital (Apollomics) e Santander (o do Chile). GOGL35 (classe C) fica de fora: a
  // Alphabet já é o GOGL34, e o universo tem um papel por empresa.
  ANTH34: 'ANT', SPCX34: 'SPCX', SKHY34: 'SKHY', O1KT34: 'OKTA', A1KA34: 'AKAM', Z2SC34: 'ZS', SPGI34: 'SPGI',
  U1AL34: 'UAL', R2PD34: 'RPD', AALL34: 'AAL', RYTT34: 'RTX', A1PL34: 'APLD', HOME34: 'HD', E1TN34: 'ETN',
  AXPB34: 'AXP', ATTB34: 'T', A1PH34: 'APH', FSLR34: 'FSLR', NEXT34: 'NEE', A2FY34: 'AFYA', NOKI34: 'NOK',
  TXSA34: 'TX', F1MC34: 'FMC', TEXA34: 'TXN', BCSA34: 'SAN', BOEI34: 'BA',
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
  // A Rio Tinto marca a linha do fluxo de caixa (6,6 bi de dólares) em AdjustmentsFor...; o conceito com
  // a baixa contábil, que vem depois, ela usa para outra coisa (0,6 bi).
  depreciacao: [g('DepreciationDepletionAndAmortization'), g('DepreciationAndAmortization'), g('DepreciationAmortizationAndAccretionNet'), ifrs('DepreciationAndAmortisationExpense'), ifrs('AdjustmentsForDepreciationAndAmortisationExpense'), ifrs('DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss')],
  /*
   * Para quem não dá o operacional nem o lucro bruto (KLA, Johnson & Johnson, Chevron, Lilly e Amazon
   * marcaram esses conceitos só até 2009-2015): lucro antes do imposto + despesa de juros, que é o "EBIT"
   * da Nasdaq, e receita - custo das vendas.
   */
  lair: [g('IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest'), g('IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'), ifrs('ProfitLossBeforeTax')],
  juros: [g('InterestExpense'), g('InterestExpenseNonoperating'), g('InterestExpenseDebt'), g('InterestAndDebtExpense')],
  custo: [g('CostOfRevenue'), g('CostOfGoodsAndServicesSold'), ifrs('CostOfSales')],
  caixaOperacional: [g('NetCashProvidedByUsedInOperatingActivities'), ifrs('CashFlowsFromUsedInOperatingActivities')],
  capex: [g('PaymentsToAcquirePropertyPlantAndEquipment'), g('PaymentsToAcquireProductiveAssets'), ifrs('PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities')],
  // PaymentsOfOrdinaryDividends: o conceito que Alphabet, Qualcomm, ASML e Occidental usam desde 2024-2025.
  dividendosPagos: [g('PaymentsOfDividendsCommonStock'), g('PaymentsOfOrdinaryDividends'), g('PaymentsOfDividends'), ifrs('DividendsPaidClassifiedAsFinancingActivities'), ifrs('DividendsPaid')],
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

/*
 * Dívida bruta numa data, dos saldos de cada campo (Map fim -> fato, com a prioridade do conceito). A
 * total, quando a companhia a dá: LongTermDebt (o longo prazo com a parcela corrente) leva o curto prazo
 * somado; a que já é a dívida inteira (DebtLongtermAndShorttermCombinedAmount, Borrowings do IFRS) vai
 * sozinha. Sem a total, só com o longo prazo presente: somar o que aparecesse enganava (a Chevron marca
 * na SEC só o curto prazo, 0,7 bilhão de dólares contra 33,5, e saía com caixa líquido).
 */
function dividaBrutaEm(fim, d) {
  const total = d.total.get(fim);
  if (total) return total.prio === 0 ? total.valor + (d.curto.get(fim)?.valor || 0) : total.valor;
  const longo = d.longo.get(fim)?.valor;
  if (!fin(longo)) return null;
  return longo + (d.longoC.get(fim)?.valor || 0) + (d.curto.get(fim)?.valor || 0);
}
function saldosDeDivida(f, moeda) {
  const m = (lista) => new Map(fatosDoCampo(f, lista, moeda, { instante: true }).map((x) => [x.fim, x]));
  return {
    total: m(SALDOS.dividaTotal), curto: m(SALDOS.dividaCurto), longo: m(SALDOS.dividaLongo), longoC: m(SALDOS.dividaLongoCorrente),
    inteira: m([g('DebtLongtermAndShorttermCombinedAmount'), ifrs('Borrowings')]), ltd: m([g('LongTermDebt')]), circulante: m([g('DebtCurrent')]),
    // Dívida com o arrendamento financeiro, não circulante e circulante (Exxon, Coca-Cola, Lam Research).
    arrend: m([g('LongTermDebtAndCapitalLeaseObligations')]), arrendC: m([g('LongTermDebtAndCapitalLeaseObligationsCurrent')]),
    // O saldo contábil dos títulos de dívida somados (a Western Digital, que só tem os conversíveis: 0,79 bi).
    instrumentos: m([g('DebtInstrumentCarryingAmount')]),
    pecasEm: (fim) => pecasDeDivida(f, moeda, fim),
  };
}
/*
 * Dívida por instrumento, para quem não marca nenhuma das linhas da padrão (PDD, Sea, Rigetti): os
 * conversíveis, os empréstimos de banco, as notas, cada grupo uma vez (o maior conceito do grupo, que são
 * nomes do mesmo instrumento), separados em curto e longo prazo. Linha que some do balanço também conta:
 * a entrega que traz a linha numa data e o balanço da data seguinte sem ela zerou a linha (a PDD quitou os
 * conversíveis em 2025, a Rigetti o empréstimo em 2024), e o último valor zero, sem nada depois, segue zero.
 */
const PECAS_DIVIDA = {
  curto: [['ConvertibleNotesPayableCurrent', 'ConvertibleDebtCurrent'], ['ShortTermBankLoansAndNotesPayable', 'LoansPayableToBankCurrent', 'OtherShortTermBorrowings', 'LoansPayableCurrent']],
  longo: [['ConvertibleLongTermNotesPayable', 'ConvertibleDebtNoncurrent'], ['SecuredLongTermDebt', 'LongTermLoansFromBank', 'LongTermLoansPayable'], ['SeniorLongTermNotes', 'UnsecuredLongTermDebt', 'LongTermNotesPayable']],
};
function pecasDeDivida(f, moeda, fim) {
  const fatosDe = (nome) => (f?.facts?.['us-gaap']?.[nome]?.units?.[moeda] || []).filter((x) => !x.start && fin(x.val) && FORMAS.test(x.form || ''));
  const balancos = SALDOS.patrimonio.flatMap(([tax, n]) => (f?.facts?.[tax]?.[n]?.units?.[moeda] || []).filter((x) => !x.start && FORMAS.test(x.form || '')));
  const valorEm = (nome) => {
    const fatos = fatosDe(nome);
    if (!fatos.length) return undefined;
    const noFim = fatos.filter((x) => x.end === fim).sort((a, b) => (a.filed < b.filed ? 1 : -1))[0];
    if (noFim) return noFim.val;
    if (fatos.some((x) => x.end > fim)) return undefined;
    const ult = fatos.reduce((m, x) => (x.end > m ? x.end : m), '');
    const comLinha = new Set(fatos.map((x) => x.accn));
    if (balancos.some((b) => comLinha.has(b.accn) && b.end > ult && b.end <= fim && !fatos.some((x) => x.accn === b.accn && x.end === b.end))) return 0;
    const ultimo = fatos.filter((x) => x.end === ult).sort((a, b) => (a.filed < b.filed ? 1 : -1))[0];
    return ultimo.val === 0 ? 0 : undefined;
  };
  let conhecidas = 0;
  const soma = (grupos) => grupos.reduce((t, grupo) => { const vs = grupo.map(valorEm).filter((v) => v !== undefined); if (!vs.length) return t; conhecidas += 1; return t + Math.max(...vs.map(Math.abs)); }, 0);
  const curto = soma(PECAS_DIVIDA.curto); const longo = soma(PECAS_DIVIDA.longo);
  return conhecidas ? { curto, longo, conhecidas } : null;
}
/*
 * As peças valem conferidas pela Nasdaq do mesmo balanço: o longo prazo dela igual ao das peças (15%, ou 1%
 * do passivo), e o curto prazo das peças não acima do dela, que leva o que se deve a lojistas e clientes
 * (107,5 bi de yuans na PDD, que não tem dívida; os depósitos do banco da Sea).
 */
const pecasConfirmadas = (p, curto, longo, passivo) => {
  if (!p) return false;
  const folga = 0.01 * (fin(passivo) && passivo > 0 ? passivo : 0);
  const L = fin(longo) ? longo : 0; const C = fin(curto) ? curto : 0;
  return Math.abs(p.longo - L) <= Math.max(0.15 * Math.max(p.longo, L), folga) && p.curto <= 1.15 * C + folga;
};
/*
 * Cada companhia marca a dívida de um jeito: a Qualcomm chama de LongTermDebt só o não circulante, o
 * "combinado" do Walmart deixa fora os 10,5 bilhões de curto prazo, P&G, Cisco e Adobe dão o curto prazo
 * inteiro (papel comercial e parcela corrente) em DebtCurrent. Estas são as composições que a SEC permite
 * numa data; fora a padrão (dividaBrutaEm), só valem escolhidas pela Nasdaq do mesmo trimestre, e a
 * escolhida vale também para o histórico do EV/EBITDA.
 */
const COMPOSICOES_DE_DIVIDA = {
  padrao: (d, fim) => dividaBrutaEm(fim, d),
  inteira: (d, fim) => d.inteira.get(fim)?.valor ?? null,
  inteiraMaisCurto: (d, fim) => (fin(d.inteira.get(fim)?.valor) && fin(d.curto.get(fim)?.valor) ? d.inteira.get(fim).valor + d.curto.get(fim).valor : null),
  ltdMaisCorrente: (d, fim) => (fin(d.ltd.get(fim)?.valor) && fin(d.longoC.get(fim)?.valor) ? d.ltd.get(fim).valor + d.longoC.get(fim).valor + (d.curto.get(fim)?.valor || 0) : null),
  ltdMaisCirculante: (d, fim) => (fin(d.ltd.get(fim)?.valor) && fin(d.circulante.get(fim)?.valor) ? d.ltd.get(fim).valor + d.circulante.get(fim).valor : null),
  longoMaisCirculante: (d, fim) => (fin(d.longo.get(fim)?.valor) && fin(d.circulante.get(fim)?.valor) ? d.longo.get(fim).valor + d.circulante.get(fim).valor : null),
  longoMaisCurto: (d, fim) => (fin(d.longo.get(fim)?.valor) && fin(d.curto.get(fim)?.valor) ? d.longo.get(fim).valor + d.curto.get(fim).valor : null),
  arrendMaisCirculante: (d, fim) => (fin(d.arrend.get(fim)?.valor) && fin(d.circulante.get(fim)?.valor) ? d.arrend.get(fim).valor + d.circulante.get(fim).valor : null),
  arrendMaisCorrente: (d, fim) => (fin(d.arrend.get(fim)?.valor) && fin(d.arrendC.get(fim)?.valor) ? d.arrend.get(fim).valor + d.arrendC.get(fim).valor + (d.curto.get(fim)?.valor || 0) : null),
  instrumentos: (d, fim) => d.instrumentos.get(fim)?.valor ?? null,
  // Quem a Nasdaq dá sem dívida e a SEC sem linha nenhuma (Palantir): zero no histórico, ou a padrão onde ela houver.
  semDivida: (d, fim) => dividaBrutaEm(fim, d) ?? 0,
  pecas: (d, fim) => { const p = d.pecasEm(fim); return p ? p.curto + p.longo : null; },
};
const dividaPorComposicao = (d, fim, como) => (COMPOSICOES_DE_DIVIDA[como] || COMPOSICOES_DE_DIVIDA.padrao)(d, fim);
// Com arrendamento, pelo saldo dos títulos ou pelas peças: só para quem não tem a padrão.
const soSemPadrao = (como) => como.startsWith('arrend') || como === 'instrumentos' || como === 'pecas' || como === 'semDivida';
/*
 * Depreciação e amortização: o mesmo problema. O McDonald's marca em DepreciationDepletionAndAmortization
 * só uma parte (0,46 contra 2,2 bilhões do DepreciationAndAmortization), a Intel e a AMD separam a
 * depreciação da amortização de intangíveis. Alternativas, escolhidas pela Nasdaq do mesmo período.
 */
const DEPRECIACAO_ALTERNATIVAS = [
  ['DepreciationDepletionAndAmortization'], ['DepreciationAndAmortization'], ['DepreciationAmortizationAndAccretionNet'], ['Depreciation'], ['OtherDepreciationAndAmortization'],
  ['Depreciation', 'AmortizationOfIntangibleAssets'], ['DepreciationDepletionAndAmortization', 'AmortizationOfIntangibleAssets'],
  ['DepreciationAndAmortization', 'AmortizationOfIntangibleAssets'], ['OtherDepreciationAndAmortization', 'AmortizationOfIntangibleAssets'],
  ['CostDepreciationAmortizationAndDepletion'],
  ['ifrs:DepreciationAndAmortisationExpense'], ['ifrs:AdjustmentsForDepreciationAndAmortisationExpense'],
  ['ifrs:DepreciationPropertyPlantAndEquipmentIncludingRightofuseAssets', 'ifrs:AmortisationIntangibleAssetsOtherThanGoodwill'],
  ['ifrs:DepreciationPropertyPlantAndEquipment', 'ifrs:DepreciationRightofuseAssets', 'ifrs:AmortisationIntangibleAssetsOtherThanGoodwill'],
];
/** Conceito pelo nome das listas acima: "ifrs:" é do plano IFRS, o resto do us-gaap. */
const conceito = (nome) => (nome.startsWith('ifrs:') ? ifrs(nome.slice(5)) : g(nome));
// As que são a linha inteira do fluxo de caixa (depreciação e amortização juntas), quando a companhia a dá.
const DEPRECIACAO_TOTAIS = new Set(['DepreciationDepletionAndAmortization', 'DepreciationAndAmortization', 'DepreciationAmortizationAndAccretionNet', 'CostDepreciationAmortizationAndDepletion', 'ifrs:DepreciationAndAmortisationExpense', 'ifrs:AdjustmentsForDepreciationAndAmortisationExpense']);
// Partes: a depreciação do imobilizado e a amortização de intangíveis. A total não pode ser menor que uma delas.
const DEPRECIACAO_PARTES = ['Depreciation', 'AmortizationOfIntangibleAssets', 'ifrs:DepreciationPropertyPlantAndEquipment', 'ifrs:AmortisationIntangibleAssetsOtherThanGoodwill'];
/*
 * O que a Nasdaq soma à depreciação e a SEC marca à parte: o custo de obter contratos (Fortinet, Cisco,
 * Cloudflare, Salesforce), o arrendamento operacional (PepsiCo, PDD), o software, a baixa contábil
 * (Novo Nordisk). Não entram no EBITDA: servem para explicar a diferença.
 */
const DEPRECIACAO_EXTRAS = {
  CapitalizedContractCostAmortization: 'o custo de obter contratos', OperatingLeaseRightOfUseAssetAmortizationExpense: 'o arrendamento operacional',
  FinanceLeaseRightOfUseAssetAmortization: 'o arrendamento financeiro', CapitalizedComputerSoftwareAmortization1: 'o software', ImpairmentOfLongLivedAssetsHeldForUse: 'a baixa contábil',
  AssetImpairmentCharges: 'a baixa contábil', GoodwillImpairmentLoss: 'a baixa do ágio', 'ifrs:ImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss': 'a baixa contábil',
};
/*
 * Depreciação de 12 meses conferida pela da Nasdaq (nDep), entre as da SEC. Em ordem:
 *   1. a padrão, se perto da Nasdaq (15%);
 *   2. a composição da SEC mais perto da Nasdaq (15%), também quando a padrão falta (Microsoft, Alphabet,
 *      Oracle, Broadcom): com o nome dela, o histórico do EV/EBITDA sai na mesma régua;
 *   3. a diferença explicada: uma composição mais uma ou duas linhas que a SEC marca à parte e a Nasdaq
 *      soma (DEPRECIACAO_EXTRAS), a 5% da Nasdaq. Fortinet: 0,16 + 0,38 de contratos = 0,54 contra 0,52;
 *      PepsiCo: 3,67 + 0,77 de arrendamento = 4,44 contra 4,44; Novo: 14,7 + 7,3 de baixa = 22,0 contra 22,0;
 *   4. a linha inteira da SEC (DEPRECIACAO_TOTAIS), se não for menor que a depreciação do imobilizado nem
 *      que a amortização de intangíveis: a Nasdaq soma o que a companhia não chama de depreciação (o
 *      conteúdo da Netflix, 17,9 contra 0,4 bi) ou deixa parte de fora (Uber, Sea). Das linhas inteiras, a
 *      maior: a do McDonald's em DepreciationDepletionAndAmortization é parcial;
 *   5. sem a linha inteira na SEC, só com a depreciação do imobilizado: a da Nasdaq, se ficar entre ela e
 *      1,5 vez ela (a Tesla marca a linha do fluxo de caixa num conceito próprio: 6,7 contra 5,7 bi);
 *   6. senão, sem depreciação, e sem EBITDA.
 */
function escolherDepreciacao(doze, nDep, ebit = doze.ebit) {
  const bi = (x) => `${(Math.abs(x) / 1e9).toFixed(1)} bi`;
  const sDep = fin(doze.depreciacao) ? Math.abs(doze.depreciacao) : null;
  const semSec = !fin(sDep) && !(doze.depreciacoes || []).length && !(doze.partesDepreciacao || []).length;
  // A SEC sem depreciação nenhuma e a da Nasdaq pequena perto do operacional (até 10%: Spotify 0,1 contra
  // 2,2 bi, Airbnb zero): o erro possível no EBITDA é desse tamanho, e ela vale.
  if (semSec && fin(nDep) && nDep >= 0 && fin(ebit) && ebit > 0 && nDep <= 0.1 * ebit) return { valor: nDep, como: 'nasdaq', nota: `depreciação pela Nasdaq (${bi(nDep)}, pequena perto do operacional de ${bi(ebit)}): a SEC não tem a do período` };
  if (!(fin(nDep) && nDep > 0)) return { valor: sDep, como: fin(sDep) ? 'padrao' : null };
  const erro = (v) => (fin(v) && v > 0 ? Math.abs(Math.log(v / nDep)) : Infinity);
  const alts = doze.depreciacoes || [];
  const maiorParte = (doze.partesDepreciacao || []).reduce((m, p) => Math.max(m, p.valor), 0);
  if (erro(sDep) <= Math.log(1.15)) return { valor: sDep, como: 'padrao' };
  const perto = alts.map((c) => ({ ...c, e: erro(c.valor) })).filter((c) => c.e <= Math.log(1.15)).sort((a, b) => a.e - b.e)[0];
  if (perto) return { valor: perto.valor, como: perto.como, nota: `depreciação em ${perto.como}${fin(sDep) ? ` (a padrão dava ${bi(sDep)})` : ''}` };
  const cands = [...(fin(sDep) ? [{ como: 'padrao', valor: sDep }] : []), ...alts].filter((c) => c.valor >= 0.95 * maiorParte);
  const ex = doze.extrasDepreciacao || [];
  const grupos = [...ex.map((x) => [x]), ...ex.flatMap((x, i) => ex.slice(i + 1).map((y) => [x, y]))];
  let expl = null;
  for (const c of cands) for (const s of grupos) { const e = erro(c.valor + s.reduce((t, x) => t + x.valor, 0)); if (e <= Math.log(1.05) && (!expl || e < expl.e)) expl = { ...c, e, s }; }
  if (expl) return { valor: expl.valor, como: expl.como, nota: `depreciação de ${bi(expl.valor)} (${expl.como === 'padrao' ? 'a padrão' : expl.como}): a da Nasdaq, ${bi(nDep)}, soma ${[...new Set(expl.s.map((x) => DEPRECIACAO_EXTRAS[x.como]))].join(' e ')}` };
  const total = alts.filter((c) => DEPRECIACAO_TOTAIS.has(c.como) && c.valor >= 0.95 * maiorParte).sort((a, b) => b.valor - a.valor)[0];
  if (total) return { valor: total.valor, como: total.como, nota: `depreciação na linha inteira da SEC (${total.como}, ${bi(total.valor)}): a da Nasdaq, ${bi(nDep)}, soma ou deixa de fora outra coisa` };
  if (!fin(sDep) && maiorParte > 0 && nDep >= 0.95 * maiorParte && nDep <= 1.5 * maiorParte) return { valor: nDep, como: 'nasdaq', nota: `depreciação pela Nasdaq (${bi(nDep)}): a SEC só tem a do imobilizado, ${bi(maiorParte)}` };
  return { valor: null, como: null, nota: `depreciação: a SEC dá ${fin(sDep) ? bi(sDep) : 'nada'} e a Nasdaq ${bi(nDep)}, nenhuma composição bate nem se explica; sem EBITDA` };
}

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
  /*
   * Sem os quatro trimestres seguidos: o exercício + o acumulado do ano até o último fim - o acumulado do
   * ano anterior de mesma duração. A Disney não marca o dividendo do 1º trimestre (paga em janeiro e julho),
   * e o semestre e os nove meses sozinhos não viram trimestres.
   */
  const acum = vaos.filter((v) => { const d = dias(v.inicio, v.fim); return d > 125 && d < 300 && (!ultimoAno || v.fim > ultimoAno.fim); }).sort((a, b) => (a.fim < b.fim ? -1 : 1)).pop();
  if (acum && ultimoAno && Math.abs(dias(ultimoAno.fim, acum.inicio) - 1) <= 7) {
    const dur = dias(acum.inicio, acum.fim);
    const antes = vaos.find((v) => Math.abs(dias(v.inicio, ultimoAno.inicio)) <= 7 && Math.abs(dias(v.inicio, v.fim) - dur) <= 7);
    if (antes) return { valor: ultimoAno.valor + acum.valor - antes.valor, fim: acum.fim, base: 'exercício + acumulado do ano' };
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
  // Nem isso (a Visa desde 2024): as ações equivalentes pelo dividendo, se os dois últimos trimestres baterem (2%).
  if (moeda === 'USD') {
    const pd = acoesPeloDividendo(f);
    const [a, b] = pd.slice(-2);
    if (a && b && dias(b.em, hoje) < 550 && Math.abs(b.valor / a.valor - 1) < 0.02) return { valor: Math.round(b.valor), em: b.em, fonte: 'dividendos pagos sobre o dividendo por ação (ações equivalentes)' };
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

export { pegarJson, cikDe, fatosDe, carteiraBdrx, PASTA, SAIDA, FLUXOS, SALDOS, moedaDe, fatosDoCampo, trimestresDe, dozeMeses, acoesDe, floatDe, ehAno, paridadePeloBdrx, conferirPeloFloat, acoesNoTempoSec };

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

/** Reais por unidade da moeda da companhia, dia a dia, para o múltiplo no tempo de quem não reporta em dólar. */
const fxLongoCache = new Map();
function fxLongo(moeda, ptaxLonga, de, ate) {
  if (moeda === 'USD' || moeda === 'BRL') return Promise.resolve(null);
  if (!fxLongoCache.has(moeda)) {
    fxLongoCache.set(moeda, (async () => {
      if (FRED_POR_DOLAR[moeda]) {
        const fr = await fredSerie(FRED_POR_DOLAR[moeda]);
        if (!fr || !ptaxLonga) return null;
        const fredOrd = [...fr.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
        const out = new Map(); let ultimo = null; let j = 0;
        for (const [d, p] of [...ptaxLonga.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
          while (j < fredOrd.length && fredOrd[j][0] <= d) { ultimo = fredOrd[j][1]; j += 1; }
          if (ultimo) out.set(d, p / ultimo);
        }
        return out.size ? out : null;
      }
      return ptaxPeriodo(moeda, de, ate);
    })().catch(() => null));
  }
  return fxLongoCache.get(moeda);
}
/** Fechamentos dos últimos ~60 pregões lá fora (Nasdaq), por data, para a paridade por mediana. */
async function fechamentosNasdaq(ticker, de, ate) {
  const d = (await nasdaqJson(`https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker.replace('-', '.'))}/historical?assetclass=stocks&fromdate=${de}&todate=${ate}&limit=80`))?.data;
  return new Map((d?.tradesTable?.rows || []).map((x) => [isoNasdaq(x.date), numNasdaq(x.close)]).filter(([k, v]) => k && fin(v) && v > 0));
}

/** PTAX de venda do BCB (Olinda) dos últimos dias, por data: USD, EUR, DKK, CAD e as outras do boletim. */
/*
 * Moeda que a PTAX do BCB não cota (dólar de Taiwan, yuan, rand): a cotação contra o dólar do Fed (H.10,
 * pelo FRED, sem User-Agent de navegador, que o FRED recusa), cruzada com a PTAX do dólar. Sem ela,
 * TSMC, Alibaba, Baidu, PDD e Sibanye ficavam sem indicador nenhum. O H.10 sai com cerca de uma semana
 * de atraso: vale a última cotação até a data.
 */
const FRED_POR_DOLAR = { TWD: 'DEXTAUS', CNY: 'DEXCHUS', ZAR: 'DEXSFUS', KRW: 'DEXKOUS', HKD: 'DEXHKUS', INR: 'DEXINUS', MXN: 'DEXMXUS', SGD: 'DEXSIUS' };
const fredCache = new Map();
async function fredSerie(id) {
  if (!fredCache.has(id)) {
    fredCache.set(id, (async () => {
      const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) return null;
      const m = new Map();
      for (const l of (await r.text()).trim().split(/\r?\n/).slice(1)) { const [d, v] = l.split(','); const n = Number(v); if (d && Number.isFinite(n) && n > 0) m.set(d, n); }
      return m.size ? m : null;
    })().catch(() => null));
  }
  return fredCache.get(id);
}
export async function cambioBcb(moeda, hoje) {
  const br = (iso) => `${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}`;
  const de = new Date(Date.parse(`${hoje}T12:00:00Z`) - 20 * 864e5).toISOString().slice(0, 10);
  const url = `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@moeda='${moeda}'&@dataInicial='${br(de)}'&@dataFinalCotacao='${br(hoje)}'&$format=json`;
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) return null;
  const mapa = new Map();
  for (const x of (await r.json()).value || []) if (x.tipoBoletim === 'Fechamento' || !mapa.has(String(x.dataHoraCotacao).slice(0, 10))) mapa.set(String(x.dataHoraCotacao).slice(0, 10), x.cotacaoVenda);
  return mapa.size ? mapa : null;
}
export const ateA = (mapa, d) => { let melhor = null; for (const [k, v] of mapa || []) if (k <= d && fin(v) && (!melhor || k > melhor[0])) melhor = [k, v]; return melhor; };

// ---------------------------------------------------------------- cadastro e proventos

/*
 * Cadastro da companhia na SEC (data.sec.gov/submissions, o mesmo nome de cliente genérico): nome,
 * atividade (SIC), bolsa, sede e fim do exercício. Guardado por 30 dias. É o "A empresa" do BDR, que
 * sem isso saía com razão social, CNPJ, subsetor e segmento em branco.
 */
async function cadastroSec(cik) {
  const arq = path.join(PASTA, `sub-CIK${String(cik).padStart(10, '0')}.json`);
  const idade = fs.existsSync(arq) ? dias(new Date(fs.statSync(arq).mtimeMs).toISOString(), new Date().toISOString()) : Infinity;
  let j = null;
  if (!RENOVAR && idade < 30) j = JSON.parse(fs.readFileSync(arq, 'utf8'));
  else {
    try {
      const bruto = await pegarJson(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`);
      if (bruto) {
        const e = bruto.addresses?.business || {};
        j = { nome: bruto.name || null, sic: bruto.sic || null, atividade: bruto.sicDescription || null, bolsas: bruto.exchanges || [], tickers: bruto.tickers || [],
          fimExercicio: bruto.fiscalYearEnd || null, constituida: bruto.stateOfIncorporationDescription || bruto.stateOfIncorporation || null,
          sede: { cidade: e.city || null, estado: e.stateOrCountryDescription || e.stateOrCountry || null, exterior: !!e.isForeignLocation, pais: e.country || null } };
        fs.writeFileSync(arq, JSON.stringify(j));
      }
      await espera(150);
    } catch { if (fs.existsSync(arq)) j = JSON.parse(fs.readFileSync(arq, 'utf8')); }
  }
  return j;
}
/*
 * Comunicados à SEC dos últimos 90 dias, o equivalente lá fora dos comunicados à CVM: o mesmo arquivo do
 * cadastro (data.sec.gov/submissions), baixado uma vez por dia. 8-K com o assunto pelo item (o mais
 * importante quando vêm vários), 6-K de quem entrega 20-F, e os balanços entregues. O link é a página do
 * documento no www.sec.gov, aberta por quem clica (o script não a busca).
 */
const ITENS_8K = [
  ['2.02', 'Resultado do trimestre divulgado'], ['1.01', 'Acordo relevante assinado'], ['2.01', 'Compra ou venda de ativos concluída'],
  ['5.01', 'Mudança de controle'], ['4.02', 'Demonstrações anteriores deixam de valer'], ['2.05', 'Plano de reestruturação'],
  ['2.06', 'Baixa contábil relevante'], ['2.03', 'Nova dívida ou obrigação'], ['1.02', 'Acordo relevante encerrado'],
  ['5.02', 'Mudança na diretoria ou no conselho'], ['3.03', 'Mudança nos direitos dos acionistas'], ['5.03', 'Mudança no estatuto'],
  ['4.01', 'Troca de auditor'], ['3.01', 'Aviso sobre a listagem'], ['3.02', 'Venda de ações sem registro'],
  ['5.07', 'Resultado de votação dos acionistas'], ['8.01', 'Outro evento relevante'], ['7.01', 'Comunicado ao mercado'],
];
const FORMAS_COMUNICADO = { '10-Q': 'Balanço do trimestre entregue à SEC', '10-K': 'Balanço anual entregue à SEC', '20-F': 'Relatório anual entregue à SEC', '40-F': 'Relatório anual entregue à SEC', '6-K': 'Comunicado ao mercado' };
async function comunicadosSec(cik, hoje) {
  const arq = path.join(PASTA, `com-CIK${String(cik).padStart(10, '0')}.json`);
  const idade = fs.existsSync(arq) ? dias(new Date(fs.statSync(arq).mtimeMs).toISOString(), new Date().toISOString()) : Infinity;
  if (idade < 0.8) return JSON.parse(fs.readFileSync(arq, 'utf8'));
  try {
    const bruto = await pegarJson(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`);
    await espera(150);
    const rc = bruto?.filings?.recent;
    if (!rc?.form) throw new Error('sem filings');
    const desde = new Date(Date.parse(`${hoje}T12:00:00Z`) - 90 * 864e5).toISOString().slice(0, 10);
    const lista = [];
    for (let k = 0; k < rc.form.length && lista.length < 12; k++) {
      const form = rc.form[k]; const dt = rc.filingDate[k];
      if (!dt || dt < desde) continue;
      let titulo = null;
      if (form === '8-K') {
        const itens = String(rc.items?.[k] || '').split(',').map((x) => x.trim());
        titulo = ITENS_8K.find(([c]) => itens.includes(c))?.[1] || null;
      } else titulo = FORMAS_COMUNICADO[form] || null;
      if (!titulo || !rc.primaryDocument?.[k]) continue;
      lista.push({ dt, form, titulo, link: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${String(rc.accessionNumber[k]).replace(/-/g, '')}/${rc.primaryDocument[k]}` });
    }
    // 6-K vem às dezenas (receita do mês, aviso de assembleia): ficam os três mais novos.
    let seisK = 0;
    const out = lista.filter((x) => x.form !== '6-K' || ++seisK <= 3);
    fs.writeFileSync(arq, JSON.stringify(out));
    return out;
  } catch { return fs.existsSync(arq) ? JSON.parse(fs.readFileSync(arq, 'utf8')) : null; }
}
/*
 * Proventos pagos ao BDR, em reais por BDR, como a B3 os publica (complemento do emissor, mesmo proxy
 * das ações daqui). A B3 só mostra o último ano: cada rodada SOMA ao que já estava guardado
 * (cache/bdrs-proventos.json), e o histórico cresce a partir daqui. É o que o investidor do BDR recebe,
 * já sem o imposto retido lá fora; o DY da companhia (dividendos pagos sobre o valor de mercado, da SEC)
 * é bruto. Emissor com mais de um BDR (GOGL34 e GOGL35) mistura os dois na mesma lista e fica de fora.
 */
async function proventosB3(codigo) {
  const pedido = Buffer.from(JSON.stringify({ issuingCompany: codigo, language: 'pt-br' })).toString('base64');
  const r = await fetch(`https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetListedSupplementCompany/${pedido}`, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`B3 ${r.status}`);
  // Com "Accept: application/json" a B3 devolve o JSON dentro de uma string (o corpo começa com aspas).
  let j = await r.json();
  if (typeof j === 'string') j = JSON.parse(j);
  const x = Array.isArray(j) ? j[0] : j;
  const iso = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s || '').trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
  const lista = (x?.cashDividends || []).map((p) => ({ isin: p.isinCode || p.assetIssued || null, dataCom: iso(p.lastDatePrior), pagamento: iso(p.paymentDate), valor: Number(String(p.rate || '').replace(/\./g, '').replace(',', '.')), tipo: String(p.label || '').trim(), relativo: p.relatedTo || null }))
    .filter((p) => p.dataCom && Number.isFinite(p.valor) && p.valor > 0);
  // Código que a B3 não conhece volta no mesmo formato, sem provento e com codeCVM "0": sem isso, um
  // código errado passaria por BDR que não paga.
  return { lista, isins: [...new Set(lista.map((p) => p.isin).filter(Boolean))], achou: Number(x?.codeCVM) > 0 };
}

// ---------------------------------------------------------------- múltiplos no tempo

/** PTAX de fechamento dia a dia num período longo (Olinda devolve os boletins do dia; vale o de fechamento). */
async function ptaxPeriodo(moeda, de, ate) {
  const br = (iso) => `${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}`;
  const url = `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@moeda='${moeda}'&@dataInicial='${br(de)}'&@dataFinalCotacao='${br(ate)}'&$format=json&$select=cotacaoVenda,dataHoraCotacao,tipoBoletim`;
  const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) return null;
  const mapa = new Map();
  for (const x of (await r.json()).value || []) if (x.tipoBoletim === 'Fechamento' || !mapa.has(String(x.dataHoraCotacao).slice(0, 10))) mapa.set(String(x.dataHoraCotacao).slice(0, 10), x.cotacaoVenda);
  return mapa.size ? mapa : null;
}
/*
 * Ações na escala de hoje, data a data. A SEC guarda a contagem como publicada: a NVIDIA tinha 2,5
 * bilhões antes do desdobramento de 10 para 1 de 2024 e 24,5 depois. Salto de razão redonda entre duas
 * entregas seguidas (de 2 para 1 a 50 para 1, ou o inverso) é desdobramento ou grupamento, e o que vem
 * antes é multiplicado por ele; recompra e emissão mexem poucos por cento por ano.
 */
/*
 * Ações equivalentes pelo dividendo: o que a companhia pagou no trimestre dividido pelo dividendo por ação
 * pago no trimestre. A Visa publica a contagem só por classe (A, B-1, B-2, C, cada uma com a sua taxa de
 * conversão): pelo dividendo saem as ações equivalentes à classe A, 1,93 bilhão no fim de 2025, a base do
 * lucro por ação dela. A Nasdaq soma as classes sem a conversão e conta 1,80.
 */
function acoesPeloDividendo(f) {
  const div = trimestresDe(fatosDoCampo(f, FLUXOS.dividendosPagos.filter(([tax]) => tax === 'us-gaap'), 'USD'));
  const dps = new Map(fatosDoCampo(f, [g('CommonStockDividendsPerShareCashPaid')], 'USD/shares').filter((v) => ehTrimestre(v)).map((v) => [v.fim, v.valor]));
  return div.filter((v) => dps.get(v.fim) > 0 && Math.abs(v.valor) > 0).map((v) => ({ em: v.fim, valor: Math.abs(v.valor) / dps.get(v.fim) }));
}
/*
 * A série para o histórico, na base da contagem de hoje. A capa do relatório (dei), se for atual: a da
 * Tesla conta as 424 milhões de ações restritas do plano do Musk, que a média ponderada não conta, e é ela
 * que dá o valor de mercado de hoje. O último ponto da capa que despenca ou dispara sem a média acompanhar
 * é erro de marcação e sai (o da Alibaba de 2026 veio dez vezes menor: 1,86 bilhão de ações contra 18,6
 * da média). A capa velha não vale: a do Mastercard parou em 2010 e a da Nike em 2015 (só a classe B), e
 * com ela o P/L de hoje saía 4,6 contra 33. Sem capa atual, a média ponderada, na base de hoje (a diluída
 * para quem tem a contagem de hoje pela média diluída, como a Strategy; senão a básica, que na Coinbase não
 * pula 10% nos trimestres de lucro com as conversíveis), do trimestre e depois a do exercício (a do IFRS
 * para quem entrega 20-F, como a PagSeguro); por último as ações pelo dividendo (Visa). A média que não
 * tem a escala da capa (a do McDonald's veio em milhões: 710 ações) não vale. Volta com a base escolhida,
 * para o teste do lucro por ação usar a mesma.
 */
function acoesNoTempoSec(f, refFim, preferir = 'basica') {
  /*
   * Por data, a entrega mais nova, com o erro de escala corrigido: o 20-F de 2024 da PDD deu as ações em
   * milhares (5,1 milhões no lugar de 5,06 bilhões, para 2022 a 2024), e o P/L de 2023 saía 0,02; os da
   * PagSeguro até 2024, mil vezes a mais (330 bilhões de ações). A régua é a entrega mais nova: valor mil
   * ou um milhão de vezes fora dela volta para a escala, e na data vale antes o que veio certo.
   */
  const porData = (lista) => {
    const ref = lista.reduce((m, x) => (!m || (x.filed || '') > (m.filed || '') ? x : m), null)?.valor;
    const escala = (v) => { if (!ref) return [v, false]; for (const k of [1e6, 1e3]) { if (Math.abs(Math.log(v / k / ref)) < Math.log(5)) return [v / k, true]; if (Math.abs(Math.log((v * k) / ref)) < Math.log(5)) return [v * k, true]; } return [v, false]; };
    const grupos = new Map();
    for (const x of lista) { const [valor, corrigido] = escala(x.valor); (grupos.get(x.em) || grupos.set(x.em, []).get(x.em)).push({ ...x, valor, corrigido }); }
    const pts = [...grupos.entries()].map(([em, xs]) => { const bons = xs.sort((a, b) => (a.corrigido !== b.corrigido ? (a.corrigido ? 1 : -1) : (a.filed || '') < (b.filed || '') ? 1 : -1)); return { em, valor: bons[0].valor }; }).sort((a, b) => a.em.localeCompare(b.em));
    const fora = (a, b) => Math.abs(Math.log(a / b)) > Math.log(500);
    return pts.filter((p, k) => !(k > 0 && k < pts.length - 1 && fora(p.valor, pts[k - 1].valor) && fora(p.valor, pts[k + 1].valor)));
  };
  const capa = (f?.facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares || []).filter((x) => fin(x.val) && x.val > 0);
  const porEntrega = new Map();
  for (const x of capa) { const k = `${x.accn}|${x.end}`; const a = porEntrega.get(k); porEntrega.set(k, { em: x.end, valor: (a?.valor || 0) + x.val, filed: x.filed }); }
  const pCapa = porData([...porEntrega.values()]);
  const media = (nome, filtro) => porData((f?.facts?.['us-gaap']?.[nome]?.units?.shares || []).filter((x) => fin(x.val) && x.val > 0 && x.start && FORMAS.test(x.form || '') && filtro({ inicio: x.start, fim: x.end, form: x.form })).map((x) => ({ em: x.end, valor: x.val, filed: x.filed })));
  const mediaIfrs = (nome) => porData((f?.facts?.['ifrs-full']?.[nome]?.units?.shares || []).filter((x) => fin(x.val) && x.val > 0 && x.start && FORMAS.test(x.form || '') && ehAno({ inicio: x.start, fim: x.end, form: x.form })).map((x) => ({ em: x.end, valor: x.val, filed: x.filed })));
  const basicas = [['basica', media('WeightedAverageNumberOfSharesOutstandingBasic', ehTrimestre)], ['basica', media('WeightedAverageNumberOfSharesOutstandingBasic', ehAno)], ['basica', mediaIfrs('WeightedAverageShares')]];
  const diluidas = [['diluida', media('WeightedAverageNumberOfDilutedSharesOutstanding', ehTrimestre)], ['diluida', media('WeightedAverageNumberOfDilutedSharesOutstanding', ehAno)], ['diluida', mediaIfrs('AdjustedWeightedAverageShares')]];
  const series = [...(preferir === 'diluida' ? [...diluidas, ...basicas] : [...basicas, ...diluidas]), ['dividendos', acoesPeloDividendo(f)]];
  const atual = (p) => p.length >= 2 && (!refFim || dias(p[p.length - 1].em, refFim) < 400);
  const ultimo = (p) => p[p.length - 1].valor;
  const mediaAtual = series.find(([, p]) => atual(p));
  // O último ponto da capa fora de [1/2, 2] do anterior, com a média estável (até 25%) no mesmo tempo: erro, sai.
  const capaOk = [...pCapa];
  const mediaEstavel = mediaAtual && mediaAtual[1].length >= 2 && Math.abs(Math.log(ultimo(mediaAtual[1]) / mediaAtual[1][mediaAtual[1].length - 2].valor)) < Math.log(1.25);
  while (capaOk.length >= 2 && mediaEstavel && Math.abs(Math.log(capaOk[capaOk.length - 1].valor / capaOk[capaOk.length - 2].valor)) > Math.log(2)) capaOk.pop();
  // Média fora da escala da capa (mil ou um milhão de vezes): a capa basta, a média não serve.
  const escalaOk = (p) => !atual(capaOk) || Math.abs(Math.log(ultimo(p) / ultimo(capaOk))) < Math.log(3);
  let base; let pontos;
  if (atual(capaOk)) { base = 'capa'; pontos = capaOk; }
  else if (mediaAtual && escalaOk(mediaAtual[1])) [base, pontos] = mediaAtual;
  else return null;
  // 7 entrou em 26/11/2026: o 7 por 1 da Apple (2014) ficava de fora e o P/L de antes dele saía sete vezes menor.
  const REDONDOS = [2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 30, 40, 50];
  const fatores = pontos.map(() => 1);
  const saltos = [];
  for (let k = pontos.length - 1; k > 0; k--) {
    const r = pontos[k].valor / pontos[k - 1].valor;
    const n = r >= 1.7 ? REDONDOS.find((x) => Math.abs(r / x - 1) < 0.07) : r <= 0.6 ? REDONDOS.find((x) => Math.abs(r * x - 1) < 0.07) && 1 / REDONDOS.find((x) => Math.abs(r * x - 1) < 0.07) : null;
    if (n) { for (let j = 0; j < k; j++) fatores[j] *= n; saltos.push({ em: pontos[k].em, razao: n }); }
  }
  const out = pontos.map((p, k) => ({ em: p.em, valor: p.valor * fatores[k] }));
  Object.defineProperty(out, 'base', { value: base, enumerable: false });
  // Os saltos lidos como desdobramento, do mais novo para o mais velho (limiteDosSaltos os confere com os do Yahoo).
  Object.defineProperty(out, 'saltos', { value: saltos, enumerable: false });
  return out;
}
/*
 * P/L, P/VP e EV/EBITDA mês a mês (pedido do dono, 16/11/2026: a página do BDR "praticamente sem
 * dados"). Valor de mercado = fechamento ajustado do BDR x paridade de hoje / PTAX do dia x ações na
 * escala de hoje; lucro e EBITDA de 12 meses e o balanço do último trimestre JÁ PUBLICADO no mês
 * (fim do trimestre + 45 dias; exercício + 75; 20-F + 120), a mesma regra do múltiplo das ações daqui.
 * Só para quem reporta em dólar e tem os trimestres na SEC. Quem não fecha com o P/L de hoje (a 2%)
 * fica sem a série: número de mercado errado não sai.
 */
function multiplosNoTempoSec(r, f, { serie, datas, ptax, fxMapa = null, hoje, precoHoje, eventos = [], comoDivida = 'padrao', comoDepreciacao = 'padrao', fora = null }) {
  const moeda = r.moeda;
  // Câmbio em reais por unidade da moeda da companhia: PTAX do dólar; euro e coroa pela PTAX deles; dólar
  // de Taiwan, yuan e rand pelo FRED cruzado com a PTAX do dólar (fxLongo).
  const mapaFx = moeda === 'USD' ? ptax : fxMapa;
  if (!r.paridade?.valor || !serie || (moeda !== 'BRL' && !mapaFx)) return null;
  const trimestral = (lista) => new Map(trimestresDe(fatosDoCampo(f, lista, moeda)).map((v) => [v.fim, v.valor]));
  const lucroQ = trimestral(FLUXOS.lucro);
  // O operacional na régua dos 12 meses: pelo lucro antes do imposto + juros quando é de lá que ele vem hoje.
  const ebitQ = r.doze?.ebitDe ? (() => { const a = trimestral(FLUXOS.lair); const j = trimestral(FLUXOS.juros); return new Map([...a].filter(([k]) => fin(j.get(k))).map(([k, v]) => [k, v + Math.abs(j.get(k))])); })() : trimestral(FLUXOS.ebit);
  // A depreciação na composição de hoje; sem composição da SEC (veio da Nasdaq, ou não bateu), o histórico fica sem EV/EBITDA.
  const deprQ = comoDepreciacao === 'padrao' ? trimestral(FLUXOS.depreciacao) : !comoDepreciacao ? new Map() : (() => {
    const partes = comoDepreciacao.split(' + ').map((n) => trimestral([conceito(n)]));
    return new Map([...partes[0].keys()].filter((k) => partes.every((m) => fin(m.get(k)))).map((k) => [k, partes.reduce((t, m) => t + Math.abs(m.get(k)), 0)]));
  })();
  const saldo = (lista) => new Map(fatosDoCampo(f, lista, moeda, { instante: true }).map((x) => [x.fim, x.valor]));
  const pat = saldo(SALDOS.patrimonio); const caixa = saldo(SALDOS.caixa); const aplic = saldo(SALDOS.aplicacoes);
  const div = saldosDeDivida(f, moeda);
  const fins = [...lucroQ.keys()].sort();
  // Publicado: o fim do trimestre + 45 dias ou a data da entrega, o que vier antes (o último trimestre
  // já entregue vale hoje, mesmo antes dos 45 dias, como na conta do P/L da tela).
  const entregue = new Map();
  for (const v of fatosDoCampo(f, FLUXOS.lucro, moeda)) if (v.filed && (!entregue.has(v.fim) || v.filed < entregue.get(v.fim))) entregue.set(v.fim, v.filed);
  const pontos = [];
  for (let k = 3; k < fins.length; k++) {
    const q = fins.slice(k - 3, k + 1);
    if (dias(q[0], q[3]) < 250 || dias(q[0], q[3]) > 300) continue;
    const soma = (m) => (q.every((x) => fin(m.get(x))) ? q.reduce((t, x) => t + m.get(x), 0) : null);
    const fim = q[3];
    const bruta = dividaPorComposicao(div, fim, comoDivida);
    const ebit = soma(ebitQ); const depr = soma(deprQ);
    const prazo = new Date(Date.parse(`${fim}T12:00:00Z`) + 45 * 864e5).toISOString().slice(0, 10);
    pontos.push({ fim, pub: entregue.has(fim) && entregue.get(fim) < prazo ? entregue.get(fim) : prazo, lucro: soma(lucroQ), patrimonio: pat.get(fim) ?? null,
      ebitda: fin(ebit) && fin(depr) ? ebit + Math.abs(depr) : null, dividaLiquida: fin(bruta) ? bruta - (caixa.get(fim) || 0) - (aplic.get(fim) || 0) : null });
  }
  /*
   * Quem só entrega o anual (20-F: TSMC, ASML, Novo, Spotify): os exercícios, cada um a partir da entrega
   * do relatório (ou fim + 120 dias), sem EV/EBITDA. O último exercício vale até 520 dias depois do fim.
   */
  let anual = false;
  if (pontos.length < 4) {
    pontos.length = 0;
    for (const a of r.anual || []) {
      if (!fin(a.lucro)) continue;
      const prazo = new Date(Date.parse(`${a.fim}T12:00:00Z`) + 120 * 864e5).toISOString().slice(0, 10);
      pontos.push({ fim: a.fim, pub: entregue.has(a.fim) && entregue.get(a.fim) < prazo ? entregue.get(a.fim) : prazo, lucro: a.lucro, patrimonio: a.patrimonio ?? null, ebitda: null, dividaLiquida: null });
    }
    if (pontos.length < 2) return null;
    anual = true;
  }
  const acoes = acoesNoTempoSec(f, r.balanco?.em || hoje, /média diluída/.test(r.acoes?.fonte || '') ? 'diluida' : 'basica');
  if (!acoes) return null;
  const acoesEm = (d) => { let v = null; for (const a of acoes) { if (a.em <= d) v = a.valor; else break; } return v ?? acoes[0].valor; };
  /*
   * Contagem de hoje que não é a da SEC (a da Nasdaq: em ADR, com as classes somadas, ou no lugar da média
   * diluída): a série da SEC vai para a escala de hoje, mas só com escala explicável, perto de 1 (diluição)
   * ou uma razão de ADR redonda (TSMC: 1 ADR = 5 ações), e com um teste que não depende dela: o lucro por
   * ação implícito sobre o publicado tem de ser o mesmo em todos os exercícios (6%). Alibaba (0,77) e PDD
   * (4,17) não passam.
   */
  let escalaAcoes = 1;
  if (/^Nasdaq/.test(r.acoes?.fonte || '')) {
    const k = r.acoes.valor / acoesEm(hoje);
    // ADR de razão redonda até 5%: na Alibaba, 1 ADR = 8 ações e a Nasdaq conta 4% a mais que a média do exercício.
    const redondo = (x) => [2, 3, 4, 5, 6, 8, 10, 15, 20, 25, 30, 40, 50, 100].some((n) => Math.abs(x / n - 1) < 0.05);
    if (!(Math.abs(k - 1) < 0.15 || redondo(1 / k))) return { erro: `a contagem de hoje é ${k.toFixed(3)} vezes a da SEC, sem explicação` };
    if (acoes.base !== 'dividendos') {
      const lpaBasico = [g('EarningsPerShareBasic'), ifrs('BasicEarningsLossPerShare'), g('EarningsPerShareDiluted'), ifrs('DilutedEarningsLossPerShare')];
      const lpaDiluido = [g('EarningsPerShareDiluted'), ifrs('DilutedEarningsLossPerShare'), g('EarningsPerShareBasic'), ifrs('BasicEarningsLossPerShare')];
      const lpa = new Map(fatosDoCampo(f, acoes.base === 'basica' ? lpaBasico : lpaDiluido, moeda === 'USD' ? 'USD/shares' : `${moeda}/shares`).filter(ehAno).map((v) => [v.fim, v.valor]));
      const razoes = (r.anual || []).filter((a) => fin(a.lucro) && a.lucro > 0 && lpa.get(a.fim) > 0).slice(-3).map((a) => (a.lucro / (acoesEm(a.fim) * k)) / lpa.get(a.fim));
      if (razoes.length < 2) return { erro: 'sem lucro por ação publicado para conferir a escala das ações' };
      if (Math.max(...razoes) / Math.min(...razoes) > 1.06) return { erro: `lucro por ação implícito sobre o publicado varia de ${Math.min(...razoes).toFixed(2)} a ${Math.max(...razoes).toFixed(2)} entre exercícios` };
    }
    escalaAcoes = k;
  }
  const fxEm = (d) => { if (moeda === 'BRL') return 1; let melhor = null; for (const [k, v] of mapaFx) if (k <= d && (!melhor || k > melhor[0])) melhor = [k, v]; return melhor?.[1] ?? null; };
  const par = r.paridade.valor;
  // `precoNaMoeda`: o preço de uma ação lá fora (na escala de hoje), na moeda em que a companhia reporta.
  const multiplosEm = (d, precoNaMoeda) => {
    const b = [...pontos].reverse().find((x) => x.pub <= d);
    const n0 = acoesEm(d); const n = fin(n0) ? n0 * escalaAcoes : null;
    if (!b || dias(b.fim, d) > (anual ? 520 : 460) || !fin(n) || !fin(precoNaMoeda)) return null;
    const vm = precoNaMoeda * n;
    return {
      pl: b.lucro > 0 ? vm / b.lucro : null, pvp: b.patrimonio > 0 ? vm / b.patrimonio : null,
      evEbitda: !r.financeira && b.ebitda > 0 && fin(b.dividaLiquida) ? (vm + b.dividaLiquida) / b.ebitda : null,
    };
  };
  const ponto = (d, precoBdr) => { const fx = fxEm(d); return fin(fx) && fin(precoBdr) ? multiplosEm(d, (precoBdr * par) / fx) : null; };
  // Último pregão de cada mês, nos últimos 5 anos, na escala de hoje: a base do simulador guarda o preço
  // negociado e os eventos à parte (razão de preço, a partir do primeiro pregão na escala nova). Sem
  // isso a NVDC34 saía a 606 vezes lucro em dez/2022, dez vezes o certo, pelo desdobramento de 2024.
  const escala = (d) => eventos.reduce((t, e) => (e.dt > d && fin(e.razao) && e.razao > 0 ? t * e.razao : t), 1);
  const ultimos = new Map();
  for (let k = 0; k < serie.c.length; k++) { const d = datas[serie.i + k]; if (d && fin(serie.c[k])) ultimos.set(d.slice(0, 7), [d, serie.c[k] * escala(d)]); }
  const meses = [...ultimos.values()].filter(([d]) => d >= `${Number(hoje.slice(0, 4)) - 5}${hoje.slice(4, 7)}`);
  const out = { d: [], pl: [], pvp: [], evEbitda: [] };
  for (const [d, p] of meses) {
    const x = ponto(d, p);
    if (!x) continue;
    out.d.push(d); out.pl.push(x.pl); out.pvp.push(x.pvp); out.evEbitda.push(x.evEbitda);
  }
  if (out.d.length < 12) return null;
  // A conferência: a mesma conta com o preço e o câmbio de hoje tem de dar o P/L e o P/VP da tela.
  const agora = ponto(hoje, precoHoje);
  const ok = (a, b) => !fin(a) || !fin(b) || Math.abs(a / b - 1) < 0.02;
  if (!agora || !ok(agora.pl, r.indicadores?.pl) || !ok(agora.pvp, r.indicadores?.pvp)) return { erro: `não fecha com hoje (P/L ${agora?.pl?.toFixed(2)} contra ${r.indicadores?.pl?.toFixed(2)}, P/VP ${agora?.pvp?.toFixed(2)} contra ${r.indicadores?.pvp?.toFixed(2)})` };
  /*
   * O passado além dos 5 anos (pedido do dono, 26/11/2026: "aumentar o histórico do P/L das empresas lá de
   * fora"). O BDR quase nunca existia antes de 2020, mas a ação lá fora sim: o mesmo múltiplo com o preço DELA
   * (Yahoo, já na escala de hoje), levado à moeda do balanço. Só vale se, nos meses em que as duas séries
   * existem, a de lá reproduzir a do BDR (`emendaDoLongo`); então entram os meses de antes do primeiro do BDR.
   */
  if (fora?.meses?.length) {
    const taxaEm = (d) => { if (moeda === 'USD') return 1; if (!fora.porDolar) return null; let v = null; for (const [k, x] of fora.porDolar) { if (k <= d) v = x; else break; } return v; };
    // Só até onde os desdobramentos que a contagem de ações supôs são os que a ação teve de fato.
    const limite = limiteDosSaltos(acoes.saltos || [], fora.splits || [], acoes[0]?.em);
    const longa = { d: [], pl: [], pvp: [], evEbitda: [] };
    for (const [d, pUsd] of fora.meses) {
      if (limite && d <= limite) continue;
      const taxa = taxaEm(d);
      const x = fin(taxa) ? multiplosEm(d, pUsd * taxa) : null;
      if (!x) continue;
      longa.d.push(d); longa.pl.push(x.pl); longa.pvp.push(x.pvp); longa.evEbitda.push(x.evEbitda);
    }
    Object.defineProperty(out, 'longo', { value: emendaDoLongo(out, longa), enumerable: false });
  }
  return out;
}

/**
 * Junta a série da ação lá fora (`longa`) à do BDR (`curta`, a conferida contra hoje): os meses de antes do
 * primeiro mês da curta vêm da longa; daí em diante, a curta, intacta. Só com a longa reproduzindo a curta nos
 * meses em comum: mediana do desvio de até 4% (o BDR fecha 16h55 de Brasília e a ação lá fora às 18h, e o
 * último pregão do mês nem sempre é o mesmo dia) e pelo menos 12 comparações. Devolve { serie } ou { erro }.
 */
export function emendaDoLongo(curta, longa, { tolerancia = 0.04, minimo = 12 } = {}) {
  if (!curta?.d?.length || !longa?.d?.length) return { erro: 'sem a série da ação lá fora' };
  const mesDe = (d) => d.slice(0, 7);
  const idx = new Map(longa.d.map((d, k) => [mesDe(d), k]));
  const desvios = [];
  for (const campo of ['pl', 'pvp']) {
    curta.d.forEach((d, k) => { const j = idx.get(mesDe(d)); const a = curta[campo][k]; const b = j === undefined ? null : longa[campo][j]; if (fin(a) && fin(b) && a > 0 && b > 0) desvios.push(Math.abs(Math.log(b / a))); });
  }
  if (desvios.length < minimo) return { erro: `só ${desvios.length} meses em comum com a série do BDR para conferir` };
  desvios.sort((a, b) => a - b);
  const mediana = desvios[Math.floor(desvios.length / 2)];
  if (mediana > tolerancia) return { erro: `a série da ação lá fora fica a ${(mediana * 100).toFixed(1)}% da do BDR nos meses em comum` };
  // No mês da emenda as duas têm de se encontrar: degrau ali apareceria no gráfico como queda ou alta que não houve
  // (a Amphenol, com o começo da série do BDR no dobro da de lá, em 26/11/2026).
  const j0 = idx.get(mesDe(curta.d[0]));
  for (const campo of ['pl', 'pvp']) {
    const a = curta[campo][0]; const b = j0 === undefined ? null : longa[campo][j0];
    if (fin(a) && fin(b) && a > 0 && b > 0 && Math.abs(Math.log(b / a)) > Math.log(1.2)) return { erro: `degrau na emenda: ${campo === 'pl' ? 'P/L' : 'P/VP'} de ${b.toFixed(1)} pela ação lá fora e ${a.toFixed(1)} pelo BDR em ${mesDe(curta.d[0])}` };
  }
  const corte = mesDe(curta.d[0]);
  const antes = longa.d.map((d, k) => k).filter((k) => mesDe(longa.d[k]) < corte);
  // Começa no primeiro mês com algum múltiplo: meses só de prejuízo no começo não esticam o eixo à toa.
  const primeiro = antes.findIndex((k) => fin(longa.pl[k]) || fin(longa.pvp[k]) || fin(longa.evEbitda[k]));
  const uso = primeiro < 0 ? [] : antes.slice(primeiro);
  if (uso.length < 6) return { erro: 'a ação lá fora não acrescenta passado ao BDR' };
  const serie = {};
  for (const campo of ['d', 'pl', 'pvp', 'evEbitda']) serie[campo] = [...uso.map((k) => longa[campo][k]), ...curta[campo]];
  return { serie, mediana, meses: uso.length };
}

/**
 * Até onde a série de ações no tempo é confiável para o passado longo. A contagem da SEC é levada à escala de
 * hoje por saltos de razão redonda (`saltos`, do mais novo para o mais velho), sem saber se houve desdobramento;
 * o Yahoo sabe (`splits`: [{ em, razao }]). Os dois são casados do mais novo para o mais velho, pela razão (7%):
 * o salto pode aparecer antes da data do desdobramento, porque a companhia reapresenta as médias dos anos
 * anteriores. No primeiro par que não casa (desdobramento de 3 por 2 que a regra não lê, salto que foi emissão,
 * troca da razão do ADR), devolve a data mais nova entre os dois: de lá para trás o múltiplo não sai.
 * Desdobramento de antes do primeiro ponto da série (`desde`) não conta. Tudo casado: null.
 */
export function limiteDosSaltos(saltos, splits, desde = null) {
  const a = [...saltos].sort((x, y) => (x.em < y.em ? 1 : -1));
  const b = [...splits].filter((x) => !desde || x.em > desde).sort((x, y) => (x.em < y.em ? 1 : -1));
  for (let k = 0; k < Math.max(a.length, b.length); k++) {
    const x = a[k]; const y = b[k];
    if (x && y && Math.abs(Math.log(x.razao / y.razao)) < 0.07) continue;
    return [x?.em, y?.em].filter(Boolean).sort().pop();
  }
  return null;
}

/** Último fechamento de cada mês de um arquivo de velas lá fora (historico/velas-fora): [[data, preço em dólar]]. */
export function mesesDasVelasFora(arq) {
  if (!arq?.d0 || !Array.isArray(arq.dd) || !Array.isArray(arq.c)) return [];
  const por = new Map();
  let t = Date.parse(`${arq.d0}T00:00:00Z`);
  for (let k = 0; k < arq.c.length; k++) {
    if (k) t += arq.dd[k] * 864e5;
    if (!fin(arq.c[k]) || !(arq.c[k] > 0)) continue;
    const d = new Date(t).toISOString().slice(0, 10);
    por.set(d.slice(0, 7), [d, arq.c[k]]);
  }
  return [...por.values()];
}

// ---------------------------------------------------------------- reserva: o 20-F que a SEC não estruturou

const numNasdaq = (s) => { if (s == null || s === '' || s === '--') return null; const n = Number(String(s).replace(/[$,]/g, '')); return Number.isFinite(n) ? n : null; };
const isoNasdaq = (s) => { const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s || '').trim()); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null; };
async function nasdaqJson(url) {
  // BDRS_SEM_NASDAQ=1: ensaio da rodada com a Nasdaq fora do ar.
  if (process.env.BDRS_SEM_NASDAQ === '1') return null;
  const r = await fetch(url, { headers: { 'User-Agent': UA['User-Agent'], Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  return r.ok ? r.json() : null;
}
/*
 * A contagem de ações e os exercícios da Nasdaq ficam guardados (cache/sec/nasdaq-guardado.json) e valem
 * quando a consulta falha: sem isso, uma noite com a Nasdaq fora do ar devolvia a TSMC à contagem da SEC
 * em ações comuns (R$ 58 trilhões de valor de mercado), e a conferência do histórico não pega, porque os
 * dois lados usam a mesma contagem; e a reserva do 20-F (Nu, XP, TSMC) caía para o balanço velho.
 */
let guardadoNq = null;
const arqGuardadoNq = () => path.join(PASTA, 'nasdaq-guardado.json');
const guardado = () => { if (!guardadoNq) { try { guardadoNq = JSON.parse(fs.readFileSync(arqGuardadoNq(), 'utf8')); } catch { guardadoNq = { acoes: {}, anos: {} }; } } return guardadoNq; };
async function acoesNasdaqGuardadas(ticker, hoje) {
  const n = await acoesNasdaq(ticker).catch(() => null);
  if (n?.valor) { guardado().acoes[ticker] = { ...n, buscadoEm: hoje }; return n; }
  const g = guardado().acoes[ticker];
  return g?.valor && dias(g.buscadoEm, hoje) <= 30 ? { valor: g.valor, em: g.em, fonte: `${g.fonte} (consulta de ${g.buscadoEm})`, guardada: true } : null;
}
async function exerciciosNasdaqGuardados(ticker, hoje) {
  const anos = await exerciciosNasdaq(ticker).catch(() => []);
  if (anos.length) { guardado().anos[ticker] = { buscadoEm: hoje, anos }; return anos; }
  const g = guardado().anos[ticker];
  return g?.anos?.length && dias(g.buscadoEm, hoje) <= 30 ? g.anos : [];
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
  const d = (await nasdaqJson(`https://api.nasdaq.com/api/company/${encodeURIComponent(ticker.replace('-', '.'))}/financials?frequency=1`))?.data;
  const inc = d?.incomeStatementTable; const bal = d?.balanceSheetTable; const cx = d?.cashFlowTable;
  if (!inc?.headers || !Array.isArray(inc.rows)) return [];
  const linha = (tab, rotulo, col) => { const n = numNasdaq((tab?.rows || []).find((x) => x.value1 === rotulo)?.[col]); return n === null ? null : n * 1000; };
  return Object.entries(inc.headers).filter(([col]) => col !== 'value1').map(([col, rot]) => {
    const fim = isoNasdaq(rot);
    if (!fim) return null;
    const curto = linha(bal, 'Short-Term Debt / Current Portion of Long-Term Debt', col); const longo = linha(bal, 'Long-Term Debt', col);
    return {
      fim, receita: linha(inc, 'Total Revenue', col), lucro: linha(inc, 'Net Income', col), bruto: linha(inc, 'Gross Profit', col),
      patrimonio: linha(bal, 'Total Equity', col), ativoTotal: linha(bal, 'Total Assets', col), caixa: linha(bal, 'Cash and Cash Equivalents', col),
      ativoCirculante: linha(bal, 'Total Current Assets', col), passivoCirculante: linha(bal, 'Total Current Liabilities', col),
      dividaBruta: fin(curto) || fin(longo) ? (curto || 0) + (longo || 0) : null, curto, longo,
      caixaOperacional: linha(cx, 'Net Cash Flow-Operating', col), capex: linha(cx, 'Capital Expenditures', col), depreciacao: linha(cx, 'Depreciation', col),
      ebit: linha(inc, 'Earnings Before Interest and Tax', col), passivo: linha(bal, 'Total Liabilities', col),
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
    nasdaqJson(`https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker.replace('-', '.'))}/summary?assetclass=stocks`),
    nasdaqJson(`https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker.replace('-', '.'))}/info?assetclass=stocks`),
  ]);
  const mcap = numNasdaq(s?.data?.summaryData?.MarketCap?.value);
  const preco = numNasdaq(i?.data?.primaryData?.lastSalePrice);
  if (!(mcap > 0 && preco > 0)) return null;
  const m = /([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/.exec(String(i?.data?.primaryData?.lastTradeTimestamp || ''));
  return { valor: Math.round(mcap / preco), em: m ? `${m[3]}-${MES[m[1]]}-${m[2].padStart(2, '0')}` : null, fonte: 'Nasdaq: valor de mercado dividido pelo último preço (as classes somadas)' };
}
/*
 * Os quatro últimos trimestres pela Nasdaq (`financials?frequency=2`, em milhares de dólares, cada coluna
 * um trimestre isolado). Conferem e completam o balanço da SEC de quem reporta em dólar: a dívida que a
 * companhia só marca por segmento (Caterpillar) ou em conceito que a lista não cobre (Oracle, Coca-Cola,
 * Exxon), e a depreciação de quem a separa da amortização (Microsoft, Alphabet). A dívida da Nasdaq leva
 * o arrendamento financeiro (a da Chevron é a LongTermDebtAndCapitalLeaseObligations), não o operacional.
 * O "Earnings Before Interest and Tax" dela é lucro antes de juros e impostos, não o operacional: fica de
 * 8% a 16% acima do OperatingIncomeLoss (Microsoft, Oracle, Caterpillar) e só entra no EBITDA de quem não
 * tem o operacional na SEC (petroleiras e farmacêuticas).
 */
async function trimestresNasdaq(ticker) {
  const d = (await nasdaqJson(`https://api.nasdaq.com/api/company/${encodeURIComponent(ticker.replace('-', '.'))}/financials?frequency=2`))?.data;
  const inc = d?.incomeStatementTable; const bal = d?.balanceSheetTable; const cx = d?.cashFlowTable;
  if (!inc?.headers || !Array.isArray(inc.rows) || !Array.isArray(bal?.rows)) return null;
  const linha = (tab, rotulo, col) => { const n = numNasdaq((tab?.rows || []).find((x) => x.value1 === rotulo)?.[col]); return n === null ? null : n * 1000; };
  return Object.entries(inc.headers).filter(([col]) => col !== 'value1').map(([col, rot]) => {
    const fim = isoNasdaq(rot);
    if (!fim) return null;
    return {
      fim, lucro: linha(inc, 'Net Income', col), ebit: linha(inc, 'Earnings Before Interest and Tax', col),
      receita: linha(inc, 'Total Revenue', col), bruto: linha(inc, 'Gross Profit', col),
      patrimonio: linha(bal, 'Total Equity', col), passivo: linha(bal, 'Total Liabilities', col),
      curto: linha(bal, 'Short-Term Debt / Current Portion of Long-Term Debt', col), longo: linha(bal, 'Long-Term Debt', col),
      depreciacao: linha(cx, 'Depreciation', col),
    };
  }).filter((x) => x && fin(x.lucro)).sort((a, b) => a.fim.localeCompare(b.fim));
}
/*
 * O trimestre da Nasdaq vale se for o mesmo do último balanço da SEC e o lucro dele bater com o da SEC
 * (até 2%), ou o patrimônio. Devolve a dívida bruta do fim do trimestre e as somas de 12 meses.
 */
function complementoNasdaq(r, linhas) {
  if (!linhas?.length) return { erro: 'a Nasdaq não tem os trimestres' };
  const ult = linhas[linhas.length - 1];
  if (!r.balanco?.em) return { erro: 'sem balanço da SEC' };
  /*
   * Nasdaq um trimestre atrás da SEC (Exxon em 16/11/2026: a Nasdaq no 2T26, a SEC no 3T26): a escolha da
   * dívida é feita no último trimestre das duas, conferido pelo lucro, e a composição escolhida vale no
   * trimestre novo. Depreciação e EBIT não: a janela de 12 meses é outra.
   */
  const atrasada = ult.fim < r.balanco.em && Math.abs(dias(ult.fim, r.balanco.em)) > 7;
  if (!atrasada && Math.abs(dias(ult.fim, r.balanco.em)) > 7) return { erro: `o último trimestre na Nasdaq é de ${ult.fim}, o balanço da SEC de ${r.balanco.em}` };
  const tq = (r.trimestral || []).find((x) => Math.abs(dias(x.fim, ult.fim)) <= 7);
  const dl = fin(tq?.lucro) && tq.lucro !== 0 ? ult.lucro / tq.lucro - 1 : null;
  const dp = !atrasada && fin(ult.patrimonio) && r.balanco.patrimonio > 0 ? ult.patrimonio / r.balanco.patrimonio - 1 : null;
  const p1 = (x) => (fin(x) ? `${(x * 100).toFixed(1)}%` : 'sem');
  if (!((fin(dl) && Math.abs(dl) <= 0.02) || (fin(dp) && Math.abs(dp) <= 0.02))) return { erro: `a Nasdaq não bate com a SEC em ${ult.fim} (lucro ${p1(dl)}, patrimônio ${p1(dp)})` };
  if (atrasada) {
    const dividaRef = fin(ult.curto) || fin(ult.longo) ? (ult.curto || 0) + (ult.longo || 0) : null;
    return { fim: ult.fim, atrasada: true, conferido: { lucro: dl }, dividaBruta: dividaRef, curto: ult.curto, longo: ult.longo, passivo: ult.passivo, depreciacao: null, ebit: null };
  }
  const quatro = linhas.slice(-4);
  const seguidos = quatro.length === 4 && quatro.every((x, k) => k === 0 || (dias(quatro[k - 1].fim, x.fim) >= 80 && dias(quatro[k - 1].fim, x.fim) <= 125));
  const soma = (campo) => (seguidos && quatro.every((x) => fin(x[campo])) ? quatro.reduce((t, x) => t + x[campo], 0) : null);
  // "--" nas duas linhas de dívida de um balanço que veio (passivo presente) é dívida nenhuma: Arista, Palantir.
  const dividaBruta = fin(ult.curto) || fin(ult.longo) ? (ult.curto || 0) + (ult.longo || 0) : fin(ult.passivo) ? 0 : null;
  return { fim: ult.fim, conferido: { lucro: dl, patrimonio: dp }, dividaBruta, curto: ult.curto, longo: ult.longo, passivo: ult.passivo, depreciacao: soma('depreciacao'), ebit: soma('ebit'), receita: soma('receita'), bruto: soma('bruto') };
}
/*
 * Dívida só pela Nasdaq (a SEC sem nenhuma composição): só com a de longo prazo presente e o curto prazo
 * não maior que ela, ou com as duas linhas vazias num balanço que veio (dívida nenhuma). O "curto prazo"
 * da Nasdaq leva o que a companhia deve a lojistas e clientes: 15,4 bi de dólares na PDD, que não tem
 * dívida, e o dinheiro de clientes do PayPal e do Airbnb.
 */
const dividaSoNasdaqServe = (curto, longo, passivo) => (fin(longo) && longo > 0 ? !(curto > longo) : !fin(curto) && !fin(longo) && fin(passivo));
/** Depreciação e amortização do exercício no IFRS quando não vêm numa linha só (TSMC: depreciação + amortização). */
function depreciacaoDoAnoIfrs(f, moeda, fim) {
  const ano = (nome) => fatosDoCampo(f, [ifrs(nome)], moeda).filter(ehAno).find((v) => v.fim === fim)?.valor;
  for (const nome of ['DepreciationAndAmortisationExpense', 'AdjustmentsForDepreciationAndAmortisationExpense']) { const v = ano(nome); if (fin(v)) return Math.abs(v); }
  const dep = ano('DepreciationExpense'); const amo = ano('AmortisationExpense');
  return fin(dep) ? Math.abs(dep) + Math.abs(amo || 0) : null;
}
/** O exercício mais novo que o da SEC, na moeda da companhia, se o ano em comum bater com a SEC. */
/** Unidades da moeda da companhia por dólar numa data: PTAX (real e as moedas que ela cota) ou FRED. */
async function porDolarEm(moeda, data) {
  if (moeda === 'USD') return 1;
  if (FRED_POR_DOLAR[moeda]) return ateA(await fredSerie(FRED_POR_DOLAR[moeda]), data)?.[1] ?? null;
  const usd = ateA(await cambioBcb('USD', data), data)?.[1];
  if (moeda === 'BRL') return usd ?? null;
  const x = ateA(await cambioBcb(moeda, data), data)?.[1];
  return fin(usd) && fin(x) && x > 0 ? usd / x : null;
}
async function reservaNasdaq(r, hoje) {
  const anos = await exerciciosNasdaqGuardados(r.tickerEua, hoje);
  if (!anos.length) return { erro: 'a Nasdaq não tem os exercícios' };
  const convertidos = [];
  for (const a of anos) {
    const f = await porDolarEm(r.moeda, a.fim).catch(() => null);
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
  return { novo, conferido, comum };
}

// ---------------------------------------------------------------- montagem

/** Companhias que mudaram de CIK: o histórico fica no antigo (ExxonMobil virou holding em 2026). */
const CIKS_ANTIGOS = { EXXO34: [34088] };
/** Banco, corretora e seguradora: dívida é matéria-prima, e EV e dívida/EBITDA não se aplicam. */
/*
 * Bancos, corretora, seguradora e as credenciadoras com banco (StoneCo e PagSeguro, desde 16/11/2026): o juro
 * e a captação são a operação. Na StoneCo, a despesa financeira é o custo de antecipar recebíveis aos
 * lojistas: somada de volta, dava um EBITDA de 7,1 bi de reais e EV/EBITDA de 3. Sem EBITDA e sem dívida
 * líquida; no site, a alavancagem é o ativo sobre o patrimônio.
 */
const FINANCEIRAS = new Set(['JPMC34', 'BOAC34', 'CTGP34', 'WFCO34', 'GSGI34', 'MSBR34', 'ROXO34', 'XPBR31', 'INBR34', 'BERK34', 'STOC34', 'PAGS34']);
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
  /*
   * Doze meses de outro período não valem. Quando a companhia deixa de usar um conceito, o último valor
   * dele fica de anos atrás, e a conta misturava épocas: o lucro bruto da Amazon de 2009 dava margem bruta
   * de 0,7%, o operacional da KLA de 2015 dava EV/EBITDA de 200, a Qualcomm pagava os dividendos de 2013.
   * Vale o primeiro conceito da lista que tenha os doze meses do lucro; nenhum, o campo fica vazio.
   */
  const fimRef = fluxo.lucro?.fim || fluxo.receita?.fim || null;
  const velhos = [];
  if (fimRef) {
    for (const [campo, lista] of Object.entries(FLUXOS)) {
      const v = fluxo[campo];
      if (!v || Math.abs(dias(v.fim, fimRef)) <= 7) continue;
      let novo = null;
      for (const c of lista) { const u = dozeMeses(fatosDoCampo(f, [c], moeda)); if (u && Math.abs(dias(u.fim, fimRef)) <= 7) { novo = u; break; } }
      if (!novo && !['lair', 'juros', 'custo'].includes(campo)) velhos.push(`${campo} de ${v.fim}`);
      fluxo[campo] = novo;
    }
  }
  // Sem o lucro bruto ou o operacional no período: receita - custo das vendas, e lucro antes do imposto + juros.
  const mesmoFim = (a, b) => a && b && Math.abs(dias(a.fim, b.fim)) <= 7;
  const brutoDerivado = !fluxo.lucroBruto && mesmoFim(fluxo.receita, fluxo.custo);
  if (brutoDerivado) fluxo.lucroBruto = { valor: fluxo.receita.valor - Math.abs(fluxo.custo.valor), fim: fluxo.receita.fim, base: fluxo.receita.base };
  const ebitPeloLair = !fluxo.ebit && mesmoFim(fluxo.lair, fluxo.juros);
  if (ebitPeloLair) fluxo.ebit = { valor: fluxo.lair.valor + Math.abs(fluxo.juros.valor), fim: fluxo.lair.fim, base: fluxo.lair.base };
  const saldos = {};
  const saldosPor = {};
  for (const [campo, lista] of Object.entries(SALDOS)) {
    const v = fatosDoCampo(f, lista, moeda, { instante: true });
    saldosPor[campo] = new Map(v.map((x) => [x.fim, x.valor]));
    saldos[campo] = v[v.length - 1] || null;
  }
  const fimBal = saldos.patrimonio?.fim || saldos.ativoTotal?.fim || null;
  const noFim = (campo) => (fimBal ? saldosPor[campo].get(fimBal) ?? null : null);
  const div = saldosDeDivida(f, moeda);
  const dividaBruta = fimBal ? dividaBrutaEm(fimBal, div) : null;
  const composicoes = fimBal ? Object.keys(COMPOSICOES_DE_DIVIDA).map((como) => ({ como, valor: dividaPorComposicao(div, fimBal, como) })).filter((c) => fin(c.valor) && c.valor > 0) : [];
  const balanco = {
    em: fimBal, patrimonio: noFim('patrimonio'), ativoTotal: noFim('ativoTotal'), ativoCirculante: noFim('ativoCirculante'),
    passivoCirculante: noFim('passivoCirculante'), caixa: noFim('caixa'), aplicacoes: noFim('aplicacoes'), dividaBruta,
  };
  Object.defineProperty(balanco, 'composicoes', { value: composicoes, enumerable: false });
  Object.defineProperty(balanco, 'pecasDivida', { value: fimBal ? pecasDeDivida(f, moeda, fimBal) : null, enumerable: false });
  /*
   * Piso: as peças de dívida que a SEC marca por instrumento (empréstimo bancário, notas sêniores,
   * conversíveis). A da Alibaba soma 221 bi de yuans: um número da Nasdaq abaixo disso está incompleto.
   */
  const pecas = fimBal ? ['LongTermLoansFromBank', 'SeniorLongTermNotes', 'ConvertibleDebtNoncurrent', 'ConvertibleLongTermNotesPayable', 'LongTermNotesAndLoans']
    .map((nome) => fatosDoCampo(f, [g(nome)], moeda, { instante: true }).find((x) => x.fim === fimBal)?.valor).filter(fin) : [];
  Object.defineProperty(balanco, 'pisoDivida', { value: pecas.length ? pecas.reduce((a, b) => a + b, 0) : null, enumerable: false });
  // As mesmas composições numa data anterior: a escolha da Nasdaq quando ela ainda não tem o trimestre novo.
  Object.defineProperty(balanco, 'composicoesEm', { value: (fim) => Object.keys(COMPOSICOES_DE_DIVIDA).map((como) => ({ como, valor: dividaPorComposicao(div, fim, como) })).filter((c) => fin(c.valor) && c.valor > 0), enumerable: false });
  balanco.dividaLiquida = fin(dividaBruta) ? dividaBruta - (balanco.caixa || 0) - (balanco.aplicacoes || 0) : null;
  const doze = Object.fromEntries(Object.entries(fluxo).map(([k, v]) => [k, v?.valor ?? null]));
  doze.fim = fluxo.lucro?.fim || fluxo.receita?.fim || null;
  doze.base = fluxo.lucro?.base || fluxo.receita?.base || null;
  delete doze.lair; delete doze.juros; delete doze.custo;
  if (ebitPeloLair) doze.ebitDe = 'lucro antes do imposto + juros';
  // O custo das vendas não é o mesmo em toda companhia (o da UnitedHealth é só o de produtos, 12% da
  // receita): o lucro bruto que sai dele só vale conferido pela margem bruta da Nasdaq (até 2 pontos).
  if (brutoDerivado) doze.lucroBrutoDe = 'receita - custo das vendas';
  doze.ebitda = fin(doze.ebit) && fin(doze.depreciacao) ? doze.ebit + Math.abs(doze.depreciacao) : null;
  const dozeDe = new Map();
  const dozeDoConceito = (nome) => {
    if (!dozeDe.has(nome)) { const v = doze.fim ? dozeMeses(fatosDoCampo(f, [conceito(nome)], moeda)) : null; dozeDe.set(nome, v && Math.abs(dias(v.fim, doze.fim)) <= 7 ? Math.abs(v.valor) : null); }
    return dozeDe.get(nome);
  };
  const depreciacoes = DEPRECIACAO_ALTERNATIVAS.map((nomes) => { const vs = nomes.map(dozeDoConceito); return vs.every(fin) ? { como: nomes.join(' + '), valor: vs.reduce((a, b) => a + b, 0) } : null; }).filter((c) => c && c.valor > 0);
  Object.defineProperty(doze, 'depreciacoes', { value: depreciacoes, enumerable: false });
  const comValor = (nomes) => nomes.map((como) => ({ como, valor: dozeDoConceito(como) })).filter((c) => fin(c.valor) && c.valor > 0);
  Object.defineProperty(doze, 'partesDepreciacao', { value: comValor(DEPRECIACAO_PARTES), enumerable: false });
  Object.defineProperty(doze, 'extrasDepreciacao', { value: comValor(Object.keys(DEPRECIACAO_EXTRAS)), enumerable: false });
  // Exercícios: os dez últimos, com margem e ROE do ano. O operacional do ano na mesma régua dos 12 meses.
  const ebitDoAno = (fim) => (ebitPeloLair ? (fin(anuaisPor.lair.get(fim)) && fin(anuaisPor.juros.get(fim)) ? anuaisPor.lair.get(fim) + Math.abs(anuaisPor.juros.get(fim)) : null) : anuaisPor.ebit.get(fim) ?? null);
  const anos = [...anuaisPor.receita.keys(), ...anuaisPor.lucro.keys()].filter((x, i, a) => a.indexOf(x) === i).sort().slice(-10);
  const anual = anos.map((fim) => {
    const receita = anuaisPor.receita.get(fim) ?? null;
    const lucro = anuaisPor.lucro.get(fim) ?? null;
    const pl = saldosPor.patrimonio.get(fim) ?? null;
    return { fim, receita, lucro, ebit: ebitDoAno(fim), depreciacao: anuaisPor.depreciacao.get(fim) ?? null, patrimonio: pl,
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
  const out = { moeda, doze, balanco, anual, trimestral, cagrReceita5: cagr('receita'), cagrLucro5: cagr('lucro'), defasado: velho, soAnual };
  Object.defineProperty(out, 'velhos', { value: velhos, enumerable: false });
  return out;
}

/*
 * Dividend yield do BDR: o que a B3 pagou ao BDR nos 12 meses até o preço (data-com dentro da janela,
 * na unidade de hoje), sobre o preço do BDR. É o que chega a quem tem o BDR, sem o imposto retido lá
 * fora (30% na americana: fica em 0,6 a 0,7 do yield bruto da SEC em 27 das 39 que têm os dois; nada na
 * das Ilhas Cayman). A da SEC (dividendos pagos sobre o valor de mercado) pegava só os dividendos das
 * preferenciais do Bank of America (0,4% contra 2%) e saía zero para quem entrega 20-F em IFRS. Sem a
 * consulta da B3, ou com as duas classes da Alphabet misturadas, vale a da SEC. Zero é "não pagou".
 */
export function dyDoBdr(b, { precoBdr, dataPreco }) {
  if (!b?.proventosB3Ok || !Array.isArray(b.proventosB3) || !(precoBdr > 0) || !dataPreco) return null;
  const ini = new Date(Date.parse(`${dataPreco}T12:00:00Z`) - 365 * 864e5).toISOString().slice(0, 10);
  const soma = b.proventosB3.filter((p) => p.dataCom > ini && p.dataCom <= dataPreco && fin(p.valor) && !/RESTITUI|AMORTIZ/i.test(p.tipo || '')).reduce((t, p) => t + p.valor, 0);
  return soma / precoBdr;
}

/** Indicadores do BDR com o preço da B3 e o câmbio do dia (moeda da companhia em reais). */
export function indicadoresDoBdr(b, { precoBdr, cambio, dataPreco = b?.preco?.data }) {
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
    dy: dyDoBdr(b, { precoBdr, dataPreco }) ?? (fin(doze.dividendosPagos) && fin(vmMoeda) && vmMoeda > 0 ? Math.abs(doze.dividendosPagos) / vmMoeda : null),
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

/*
 * O preço da ação lá fora mês a mês (historico/velas-fora, da rodada da noite anterior) e, para quem não
 * reporta em dólar, quantas unidades da moeda do balanço valem um dólar em cada dia: FRED (dólar de Taiwan,
 * yuan, rand), PTAX do dólar (quem reporta em real) ou a PTAX do dólar sobre a da moeda (euro, coroa).
 */
const PASTA_VELAS_FORA = path.join(RAIZ, 'historico', 'velas-fora');
const porDolarLongoCache = new Map();
function porDolarLongo(moeda, hoje) {
  if (moeda === 'USD') return Promise.resolve(null);
  if (!porDolarLongoCache.has(moeda)) {
    porDolarLongoCache.set(moeda, (async () => {
      const ordenar = (m) => (m ? [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)) : null);
      if (FRED_POR_DOLAR[moeda]) return ordenar(await fredSerie(FRED_POR_DOLAR[moeda]));
      if (!porDolarLongoCache.has('__usd')) porDolarLongoCache.set('__usd', ptaxPeriodo('USD', '2005-01-01', hoje).catch(() => null));
      const usd = await porDolarLongoCache.get('__usd');
      if (!usd) return null;
      if (moeda === 'BRL') return ordenar(usd);
      const outra = await ptaxPeriodo(moeda, '2005-01-01', hoje).catch(() => null);
      if (!outra) return null;
      return ordenar(new Map([...usd].filter(([d]) => outra.get(d) > 0).map(([d, v]) => [d, v / outra.get(d)])));
    })().catch(() => null));
  }
  return porDolarLongoCache.get(moeda);
}
/*
 * Desdobramentos da ação lá fora pelo gráfico do Yahoo (events=split), guardados 7 dias em
 * cache/sec/yahoo-splits.json. Sem resposta e sem guardado, o BDR fica sem o passado longo: lista vazia
 * seria "nunca desdobrou", e é null.
 */
let splitsGuardados = null;
const arqSplits = () => path.join(PASTA, 'yahoo-splits.json');
async function splitsDoYahoo(ticker, hoje) {
  if (!splitsGuardados) splitsGuardados = lerJson(arqSplits(), {});
  const g = splitsGuardados[ticker];
  if (g && dias(g.buscadoEm, hoje) < 7) return g.splits;
  if (process.env.BDRS_SEM_YAHOO === '1') return g?.splits ?? null;
  try {
    const t = encodeURIComponent(ticker);
    const q = `interval=3mo&period1=0&period2=${Math.floor(Date.now() / 1000)}&events=split`;
    const j = await jsonDoYahoo(['query1', 'query2'].map((h) => `https://${h}.finance.yahoo.com/v8/finance/chart/${t}?${q}`));
    const res = j?.chart?.result?.[0];
    if (!res?.meta) return g?.splits ?? null;
    const splits = Object.values(res.events?.splits || {}).filter((x) => x.numerator > 0 && x.denominator > 0)
      .map((x) => ({ em: new Date(x.date * 1000).toISOString().slice(0, 10), razao: x.numerator / x.denominator })).sort((x, y) => (x.em < y.em ? -1 : 1));
    splitsGuardados[ticker] = { buscadoEm: hoje, splits };
    return splits;
  } catch { return g?.splits ?? null; }
}
async function foraDoBdr(r, hoje) {
  if (!r.tickerEua || !r.moeda) return null;
  const arq = lerJson(path.join(PASTA_VELAS_FORA, `${r.tickerEua}.json`), null);
  if (arq?.moeda && arq.moeda !== 'USD') return { erro: `a ação lá fora é cotada em ${arq.moeda}` };
  const meses = mesesDasVelasFora(arq);
  if (!meses.length) return { erro: 'sem as velas da ação lá fora' };
  const porDolar = await porDolarLongo(r.moeda, hoje);
  if (r.moeda !== 'USD' && !porDolar) return { erro: `sem o câmbio longo de ${r.moeda}` };
  const splits = await splitsDoYahoo(r.tickerEua, hoje);
  if (!splits) return { erro: 'sem os desdobramentos da ação lá fora' };
  return { meses, porDolar, splits };
}

/*
 * historico/bdrs/<BDR>.json: o múltiplo mês a mês desde que há balanço na SEC, para as janelas de 10 anos e
 * Máx do site (a página do BDR baixa só este arquivo; o pacote do dia continua com os 5 anos). A pasta é
 * montada ao lado e trocada no fim. Em ensaio (BDRS_SAIDA), vai para uma pasta ao lado da saída.
 */
function gravarMultiplosLongos(bdrs) {
  const destino = process.env.BDRS_SAIDA ? `${SAIDA}-longos` : path.join(RAIZ, 'historico', 'bdrs');
  const rd = (x, n) => (fin(x) ? Number(x.toFixed(n)) : null);
  const com = Object.values(bdrs).filter((b) => b.multiplosLongo?.d?.length);
  if (!com.length) return;
  // A pasta de troca fica em cache/, fora de historico/: carga que cai no meio não vai no deploy.
  const nova = process.env.BDRS_SAIDA ? `${destino}.novo` : path.join(CACHE, '.historico-bdrs-novo');
  const velha = process.env.BDRS_SAIDA ? `${destino}.velho` : path.join(CACHE, '.historico-bdrs-velho');
  fs.rmSync(nova, { recursive: true, force: true });
  fs.mkdirSync(nova, { recursive: true });
  for (const b of com) {
    const m = b.multiplosLongo;
    fs.writeFileSync(path.join(nova, `${b.t}.json`), JSON.stringify({ t: b.t, us: b.tickerEua, moeda: b.moeda, fonte: 'SEC (balanços) e Yahoo Finance (preço da ação lá fora)', emenda: m.emenda,
      multiplos: { d: m.d, pl: m.pl.map((x) => rd(x, 1)), pvp: m.pvp.map((x) => rd(x, 2)), evEbitda: m.evEbitda.map((x) => rd(x, 1)) } }));
  }
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.rmSync(velha, { recursive: true, force: true });
  if (fs.existsSync(destino)) fs.renameSync(destino, velha);
  fs.renameSync(nova, destino);
  fs.rmSync(velha, { recursive: true, force: true });
}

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
    if (!moedas.has(moeda)) {
      if (FRED_POR_DOLAR[moeda]) {
        const usdMapa = await cambioBcb('USD', hoje).catch(() => null);
        const f = await fredSerie(FRED_POR_DOLAR[moeda]);
        moedas.set(moeda, usdMapa && f ? new Map([...usdMapa].map(([d, v]) => { const x = ateA(f, d); return x ? [d, v / x[1]] : null; }).filter(Boolean)) : null);
      } else moedas.set(moeda, await cambioBcb(moeda, hoje).catch(() => null));
    }
    return moedas.get(moeda);
  };
  const usd = await cambio('USD');
  // O dólar na data do preço do BDR e um ano antes dela: separa o que o BDR rendeu lá fora do câmbio.
  const dataPreco = u.dataPreco || hoje;
  const umAno = new Date(Date.parse(`${dataPreco}T12:00:00Z`) - 365 * 864e5).toISOString().slice(0, 10);
  const usdAno = await cambioBcb('USD', umAno).catch(() => null);
  const dolarHoje = ateA(usd, dataPreco);
  const ptaxLonga = await ptaxPeriodo('USD', `${Number(hoje.slice(0, 4)) - 6}-01-01`, hoje).catch(() => null);
  const eventosBase = lerJson(path.join(CACHE, 'simulador-eventos.json'), { series: {} }).series || {};
  const dolarAno = ateA(usdAno, umAno);

  const cadastros = {};
  const comunicados = {};
  for (const bdr of Object.keys(TICKER_LA_FORA)) {
    const cik = ciks[bdr]?.cik;
    if (cik) cadastros[bdr] = await cadastroSec(cik).catch(() => null);
    if (cik && linhaDe.get(bdr)) comunicados[bdr] = await comunicadosSec(cik, hoje).catch(() => null);
  }
  // Proventos na B3, só dos BDRs do site (giro acima de R$ 1 milhão) e no máximo a cada 3 dias por BDR:
  // a B3 corta o IP depois de algumas centenas de consultas ao proxy.
  const arqProv = path.join(CACHE, 'bdrs-proventos.json');
  const provs = lerJson(arqProv, {});
  let consultasB3 = 0;
  // Todos os BDRs da tabela, não só os líquidos: o DY entra no prisma entre os BDRs, e base única
  // (pago ao BDR, pela B3) para todos; o da SEC é bruto.
  for (const bdr of Object.keys(TICKER_LA_FORA)) {
    const l = linhaDe.get(bdr);
    if (!l) continue;
    const g = provs[bdr] || { itens: [] };
    if (g.buscadoEm && dias(g.buscadoEm, hoje) < 3 && 'achou' in g) continue;
    try {
      const { lista, isins, achou } = await proventosB3(bdr.slice(0, 4));
      consultasB3 += 1;
      // Duas classes no mesmo código (Alphabet: GOGL34 e GOGL35). Se cada pagamento tem o mesmo valor por BDR
      // nas duas (até 0,01%), é o mesmo provento: fica um. Valor diferente entre elas: misturado, sem DY da B3.
      let lista2 = lista;
      if (isins.length > 1) {
        const grupos = new Map();
        for (const p of lista) { const k = `${p.dataCom}|${p.pagamento}`; (grupos.get(k) || grupos.set(k, []).get(k)).push(p); }
        const iguais = [...grupos.values()].every((gr) => gr.length === isins.length && gr.every((p) => Math.abs(p.valor / gr[0].valor - 1) < 1e-4));
        if (!iguais) { provs[bdr] = { ...g, buscadoEm: hoje, achou, misturado: isins }; await espera(600); continue; }
        lista2 = [...grupos.values()].map((gr) => gr[0]);
      }
      const chave = (p) => `${p.dataCom}|${p.pagamento}|${p.valor}`;
      const juntos = new Map([...(g.itens || []), ...lista2].map((p) => [chave(p), p]));
      provs[bdr] = { buscadoEm: hoje, achou, isin: isins[0] || g.isin || null, ...(isins.length > 1 ? { classes: isins } : {}), itens: [...juntos.values()].sort((a, b) => b.dataCom.localeCompare(a.dataCom)).slice(0, 60) };
    } catch (e) { provs[bdr] = { ...g, erro: e.message }; }
    await espera(600);
  }
  fs.writeFileSync(arqProv, JSON.stringify(provs, null, 1));

  const cnpjsCvm = new Map([['INBR34', 'INBR'], ['AURA33', 'AURA'], ['JBSS32', 'JBSS']].map(([b, p]) => [b, String(fund.empresas[p]?.cnpj || '').replace(/\D/g, '')]));
  const acoesCvm = await acoesNaCvm(new Set([...cnpjsCvm.values()].filter(Boolean)));

  // Trimestres da Nasdaq: guardados por 6 dias, ou até a SEC ter um trimestre mais novo que o guardado.
  const arqTriNasdaq = path.join(PASTA, 'nasdaq-trimestres.json');
  const triNasdaq = lerJson(arqTriNasdaq, {});
  const bdrs = {};
  const relatorio = { semCik: [], semParidade: [], defasados: [], pelaNasdaq: [], semMoeda: [], semHistorico: [], conferidosPeloBdrx: 0, divergentesDoBdrx: [], trimestreNasdaq: [], nasdaqNaoBate: [], dividaDiverge: [], semEbitda: [], trimestresYahoo: [], semTrimestres: [], multiploLongo: [], semMultiploLongo: [] };
  // Trimestres do Yahoo já conferidos, guardados: ele só devolve cinco, e a união faz o histórico crescer.
  const arqTriYahoo = path.join(PASTA, 'yahoo-trimestres.json');
  const triYahoo = lerJson(arqTriYahoo, {});
  for (const [bdr, t] of Object.entries(TICKER_LA_FORA)) {
    const linha = linhaDe.get(bdr);
    const r = { t: bdr, tickerEua: t, nome: ciks[bdr]?.nome || null, cik: ciks[bdr]?.cik || null, financeira: FINANCEIRAS.has(bdr), avisos: [] };
    r.cadastro = cadastros[bdr] || null;
    r.comunicadosSec = comunicados[bdr] || null;
    /*
     * A B3 publica o provento na unidade do BDR da data-com, e muitos BDRs foram desdobrados em 2026
     * (Seagate 55:1, Dell 25:1, Booking 25:1, KLA 10:1 e 5:1; a Nike teve grupamento 5:1): sem ajuste,
     * o pagamento de junho da Seagate saía 55 vezes o de setembro. Data-com antes do evento leva a razão
     * dele (a mesma do preço, cache/simulador-eventos.json); o publicado fica em `valorPublicado`.
     */
    const pv = provs[bdr];
    r.proventosB3Ok = !!pv?.achou && !pv.erro && !pv.misturado && Array.isArray(pv.itens);
    r.proventosB3 = pv?.misturado ? null : (pv?.itens || null)?.map((p) => {
      const fator = (eventosBase[bdr] || []).reduce((f, e) => (e.dt > p.dataCom && fin(e.razao) && e.razao > 0 ? f * e.razao : f), 1);
      return Math.abs(fator - 1) < 1e-9 ? p : { ...p, valor: Number((p.valor * fator).toFixed(8)), valorPublicado: p.valor, fator: Number(fator.toPrecision(8)) };
    }) ?? null;
    // Paridade: fechamento lá fora x PTAX do dia / fechamento do BDR no mesmo pregão.
    const c = cot[bdr];
    const dolar = c ? ateA(usd, c.data) : null;
    const pBdr = c ? fechamentoBdr(bdr, c.data) : null;
    const q = bdrx.qtd.get(bdr);
    const est = c && dolar && pBdr ? (c.preco * dolar[1]) / pBdr : null;
    let par = paridadePeloPreco(est, q);
    r.paridade = par ? { valor: par.valor, pelaCotacao: Number(est.toFixed(3)), data: c.data, desempate: par.desempate } : null;
    /*
     * Um pregão só pode cair entre duas paridades: em 13/11/2026 a Fortinet dava 11,50 (o BDR subiu 4% no
     * dia), e 11 e 12 ficam a 4,4% e 4,3%. Aí vale a mediana dos últimos ~50 pregões, com o fechamento
     * de lá pela Nasdaq e a PTAX de cada dia: a da Fortinet dá 12,03.
     */
    if (!par && t && ptaxLonga) {
      const ate = linha?.dataPreco || hoje;
      const de = new Date(Date.parse(`${ate}T12:00:00Z`) - 80 * 864e5).toISOString().slice(0, 10);
      const fora = await fechamentosNasdaq(t, de, ate).catch(() => new Map());
      const ests = [...fora].map(([d, pUs]) => { const b2 = fechamentoBdr(bdr, d); const x = ptaxLonga.get(d); return fin(b2) && fin(x) && b2 > 0 ? (pUs * x) / b2 : null; }).filter(fin).sort((a, b) => a - b);
      await espera(300);
      if (ests.length >= 20) {
        const med = ests[Math.floor(ests.length / 2)];
        par = paridadePeloPreco(med, q);
        if (par) {
          r.paridade = { valor: par.valor, pelaMediana: Number(med.toFixed(3)), pregoes: ests.length, data: ate, desempate: par.desempate || 'mediana dos pregões' };
          r.avisos.push(`paridade ${par.valor} pela mediana de ${ests.length} pregões (${med.toFixed(2)}); o último pregão dava ${fin(est) ? est.toFixed(2) : 'nada'}`);
        }
      }
      // Sem a mediana (a Nasdaq fora do ar): a paridade da coleta anterior, que só muda em evento do BDR.
      const ant = anterior?.bdrs?.[bdr]?.paridade;
      if (!par && ant?.valor && !(eventosBase[bdr] || []).some((e) => e.dt > (ant.data || ''))) {
        r.paridade = { ...ant, desempate: 'da coleta anterior' };
        r.avisos.push(`paridade ${ant.valor} da coleta anterior (${ant.data}): o último pregão dava ${fin(est) ? est.toFixed(2) : 'nada'} e sem a mediana dos pregões`);
      }
    }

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
    if (bal.velhos.length) r.avisos.push(`doze meses de outro período descartados: ${bal.velhos.join(', ')}`);
    // Em banco e seguradora o juro é a operação: o lucro antes do imposto + juros não é o operacional.
    if (r.doze.ebitDe && r.financeira) { r.doze.ebit = null; r.doze.ebitda = null; delete r.doze.ebitDe; for (const a of r.anual || []) a.ebit = null; }
    if (r.doze.ebitDe) r.avisos.push(`operacional pelo ${r.doze.ebitDe}: a SEC não tem o operacional nos doze meses`);
    /*
     * Companhia que reporta fora do dólar é negociada lá fora por ADR, e a paridade do BDR é contra o preço
     * do ADR: a contagem tem de ser em ADR. A da SEC vem em ações comuns (TSMC: 25,9 bilhões, 1 ADR = 5
     * ações; Sibanye 4; PDD 4,17), ou nem é de ações comuns (Alibaba). Divergindo mais de 3% da contagem
     * da Nasdaq (valor de mercado dividido pelo último preço do ADR), vale a da Nasdaq: sem isso a TSMC
     * saía com R$ 58 trilhões de valor de mercado e 200 vezes lucro.
     */
    // Sem contagem na SEC (Visa e Berkshire publicam por classe), também vale a da Nasdaq, das classes somadas.
    // Com só a média diluída do período na SEC, idem se ela divergir mais de 3%: a da Coinbase, com as
    // conversíveis, dava 17% a mais de valor de mercado; a da Strategy, 10%.
    const soDiluida = /média diluída/.test(r.acoes?.fonte || '');
    if (r.moeda !== 'USD' || !r.acoes?.valor || soDiluida) {
      const n = await acoesNasdaqGuardadas(t, hoje);
      if (n?.guardada) r.avisos.push(`ações pela Nasdaq guardadas: a consulta de hoje falhou (${n.fonte})`);
      // Fora do dólar, sem a contagem da Nasdaq (nem a guardada): a da SEC pode estar em ações comuns, e o
      // ADR é outra unidade. Sem contagem, sem indicador: número de mercado errado não sai.
      if (!n?.valor && r.moeda !== 'USD') { r.acoes = null; r.avisos.push('sem a contagem em ADR da Nasdaq (nem guardada): fica sem indicadores'); }
      const razao = n?.valor && r.acoes?.valor ? r.acoes.valor / n.valor : null;
      if (n?.valor && razao && Math.abs(razao - 1) > 0.03 && r.moeda !== 'USD') {
        const k = Math.round(razao);
        r.acoes = { ...n, fonte: `${n.fonte}, em ADR${k >= 2 && Math.abs(razao - k) < 0.02 ? ` (1 ADR = ${k} ações)` : ''}` };
        r.avisos.push(`ações em ADR pela Nasdaq: ${(n.valor / 1e6).toFixed(0)} milhões (a SEC conta ${razao.toFixed(2)} vezes isso)`);
      } else if (n?.valor && razao && Math.abs(razao - 1) > 0.03) {
        r.acoes = n;
        r.avisos.push(`ações pela Nasdaq: ${(n.valor / 1e6).toFixed(0)} milhões (a média diluída da SEC dava ${razao.toFixed(2)} vezes isso)`);
      } else if (n?.valor && !r.acoes?.valor) r.acoes = n;
      await espera(300);
    }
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
        // O lucro bruto e o circulante também da tabela da Nasdaq, conferida no ano em comum (a TSMC ganha a margem bruta e a liquidez).
        r.doze = { receita: n.receita, lucroBruto: fin(n.bruto) ? n.bruto : null, ebit: null, lucro: n.lucro, depreciacao: n.depreciacao, caixaOperacional: n.caixaOperacional, capex: n.capex, dividendosPagos: null, fim: n.fim, base: 'exercício', ebitda: null };
        r.balanco = { em: n.fim, patrimonio: n.patrimonio, ativoTotal: n.ativoTotal, ativoCirculante: n.ativoCirculante ?? null, passivoCirculante: n.passivoCirculante ?? null, caixa: n.caixa, aplicacoes: null, dividaBruta: n.dividaBruta, dividaLiquida: fin(n.dividaBruta) ? n.dividaBruta - (n.caixa || 0) : null };
        r.anual = [...(r.anual || []).filter((x) => x.fim !== n.fim), { fim: n.fim, receita: n.receita, lucro: n.lucro, ebit: null, patrimonio: n.patrimonio, margemLiquida: fin(n.lucro) && n.receita > 0 ? n.lucro / n.receita : null, roe: fin(n.lucro) && n.patrimonio > 0 ? n.lucro / n.patrimonio : null }].slice(-10);
        r.fonte = 'SEC e Nasdaq';
        r.nasdaq = { exercicio: n.fim, conferidoCom: res.conferido };
        /*
         * EBITDA do exercício da Nasdaq. O "EBIT" dela é lucro antes de juros e impostos, e a depreciação dela
         * soma outras amortizações: vale só se, no ano em comum, EBIT + depreciação da Nasdaq bater com o
         * operacional + depreciação da SEC a 15% (TSMC, StoneCo, PagSeguro). Senão, sem EBITDA.
         */
        if (!r.financeira) {
          const secC = (r.anual || []).find((x) => x.fim === res.conferido.fim);
          const depC = fin(secC?.depreciacao) ? Math.abs(secC.depreciacao) : depreciacaoDoAnoIfrs(f, r.moeda, res.conferido.fim);
          const eSec = fin(secC?.ebit) && fin(depC) ? secC.ebit + depC : null;
          const eNq = fin(res.comum?.ebit) && fin(res.comum?.depreciacao) ? res.comum.ebit + Math.abs(res.comum.depreciacao) : null;
          if (eSec > 0 && eNq > 0 && Math.abs(Math.log(eNq / eSec)) <= Math.log(1.15) && fin(n.ebit) && fin(n.depreciacao) && n.ebit + Math.abs(n.depreciacao) > 0) {
            r.doze.ebitda = n.ebit + Math.abs(n.depreciacao);
            r.avisos.push(`EBITDA de ${n.fim.slice(0, 4)} pela Nasdaq: no ano em comum o dela fica a ${((eNq / eSec - 1) * 100).toFixed(1)}% do da SEC`);
          } else r.avisos.push(`EBITDA de ${n.fim.slice(0, 4)}: o da Nasdaq não confere com o da SEC no ano em comum (SEC ${fin(eSec) ? (eSec / 1e9).toFixed(1) : 'sem'}, Nasdaq ${fin(eNq) ? (eNq / 1e9).toFixed(1) : 'sem'} bi)`);
        }
        r.defasado = false;
        defasado = false;
        if (!r.acoes?.valor) r.acoes = await acoesNasdaqGuardadas(r.tickerEua, hoje);
        r.avisos.push(`exercício de ${n.fim.slice(0, 4)} pela Nasdaq: a SEC não estruturou o 20-F (conferido contra a SEC em ${res.conferido.fim.slice(0, 4)}: lucro ${(res.conferido.lucro * 100).toFixed(2)}%, patrimônio ${(res.conferido.patrimonio * 100).toFixed(2)}%)`);
        relatorio.pelaNasdaq.push(`${bdr} (${n.fim})`);
      } else r.avisos.push(`reserva da Nasdaq: ${res.erro}`);
    }
    if (defasado) { relatorio.defasados.push(`${bdr} (${bal.doze.fim})`); r.avisos.push(`último balanço estruturado na SEC é de ${bal.doze.fim}`); }
    else if (r.doze.fim && dias(r.doze.fim, hoje) > 200) r.avisos.push(`doze meses até ${r.doze.fim} (${r.doze.base}): ${r.nasdaq ? 'o 20-F do exercício pela Nasdaq' : 'a SEC ainda não tem os trimestres seguintes estruturados'}`);
    if (!defasado && r.fonte === 'SEC' && r.moeda === 'USD' && r.tickerEua && r.balanco && !r.financeira) {
      let g = triNasdaq[bdr];
      // Sem a receita e o lucro bruto da Nasdaq (o cache de antes de 16/11/2026): busca de novo.
      if (!g || dias(g.buscadoEm, hoje) >= 6 || (g.linhas?.length && g.linhas[g.linhas.length - 1].fim < r.balanco.em) || (g.linhas?.length && !('bruto' in g.linhas[0]))) {
        const linhas = await trimestresNasdaq(r.tickerEua).catch(() => null);
        if (linhas?.length) triNasdaq[bdr] = g = { buscadoEm: hoje, linhas };
        await espera(300);
      }
      const comp = complementoNasdaq(r, g?.linhas);
      if (comp.erro) {
        r.avisos.push(`trimestre da Nasdaq: ${comp.erro}`); relatorio.nasdaqNaoBate.push(`${bdr} (${comp.erro})`);
        /*
         * A SEC com trimestre novo antes da Nasdaq (dias depois do 10-Q): valem as escolhas da última
         * conferência, aplicadas aos números novos da SEC. Sem elas, voltavam os errados (a dívida do
         * Walmart sem os 10,5 bi de curto prazo, a depreciação de 0,2 bi da Intel). O que a Nasdaq dava
         * sozinha fica de fora até ela publicar o trimestre.
         */
        const esc = g?.escolhas;
        if (esc) {
          const ant = { divida: r.balanco.dividaBruta, depreciacao: r.doze.depreciacao };
          if (esc.comoDivida === 'nasdaq') r.balanco.dividaBruta = null;
          else if (esc.comoDivida && esc.comoDivida !== 'padrao') {
            const c = (r.balanco.composicoes || []).find((x) => x.como === esc.comoDivida);
            r.balanco.dividaBruta = c ? c.valor : null;
          }
          if (esc.comoDepreciacao === null) r.doze.depreciacao = null;
          else if (esc.comoDepreciacao && esc.comoDepreciacao !== 'padrao') {
            const c = (r.doze.depreciacoes || []).find((x) => x.como === esc.comoDepreciacao);
            r.doze.depreciacao = c ? c.valor : null;
          }
          r.comoDivida = esc.comoDivida === 'nasdaq' ? 'padrao' : esc.comoDivida; r.comoDepreciacao = esc.comoDepreciacao;
          r.balanco.dividaLiquida = fin(r.balanco.dividaBruta) ? r.balanco.dividaBruta - (r.balanco.caixa || 0) - (r.balanco.aplicacoes || 0) : null;
          r.doze.ebitda = fin(r.doze.ebit) && fin(r.doze.depreciacao) ? r.doze.ebit + Math.abs(r.doze.depreciacao) : null;
          if (ant.divida !== r.balanco.dividaBruta || ant.depreciacao !== r.doze.depreciacao) r.avisos.push(`escolhas da conferência de ${esc.em} aplicadas ao trimestre novo da SEC (dívida ${esc.comoDivida}, depreciação ${esc.comoDepreciacao ?? 'nenhuma'})`);
        }
      } else {
        const usados = [];
        const bi = (x) => `${(x / 1e9).toFixed(1)} bi`;
        const sd = r.balanco.dividaBruta; const nd = comp.dividaBruta;
        // A composição da SEC mais perto da Nasdaq (até 15%); nenhuma perto, fica a padrão, e sem a padrão,
        // a da Nasdaq. Longe de tudo é a Nasdaq que soma outra coisa (o dinheiro de clientes do PayPal e
        // do Airbnb, o arrendamento da Micron).
        // Nasdaq atrasada: a escolha é no trimestre dela (composições da SEC naquela data) e vale no novo pelo nome.
        const naRef0 = comp.atrasada ? (r.balanco.composicoesEm?.(comp.fim) || []) : (r.balanco.composicoes || []);
        const padraoRef = naRef0.find((c) => c.como === 'padrao')?.valor;
        // As com arrendamento financeiro só preenchem quem não tem a padrão (Exxon, Coca-Cola): onde a dívida
        // financeira existe, ela fica (Micron 2,8 bi sem os 2,4 de arrendamento; Occidental 10,9).
        const naRef = fin(padraoRef) ? naRef0.filter((c) => !soSemPadrao(c.como)) : naRef0;
        const melhor = nd > 0 ? naRef.map((c) => ({ ...c, erro: Math.abs(Math.log(c.valor / nd)) })).sort((a, b) => a.erro - b.erro)[0] : null;
        if (melhor && melhor.erro <= Math.log(1.15)) {
          const hoje2 = comp.atrasada ? (r.balanco.composicoes || []).find((c) => c.como === melhor.como)?.valor : melhor.valor;
          if (melhor.como !== 'padrao' && fin(hoje2) && hoje2 !== sd) {
            r.balanco.dividaBruta = hoje2; r.comoDivida = melhor.como;
            usados.push(`dívida na composição ${melhor.como} da SEC${comp.atrasada ? `, escolhida no trimestre de ${comp.fim}` : ''} (a padrão dava ${fin(sd) ? bi(sd) : 'nada'})`);
          } else if (melhor.como === 'padrao') r.comoDivida = 'padrao';
        } else if (fin(nd) && !fin(comp.atrasada ? padraoRef : sd)) {
          const p = r.balanco.pecasDivida;
          if (!comp.atrasada && pecasConfirmadas(p, comp.curto, comp.longo, comp.passivo)) { r.balanco.dividaBruta = p.curto + p.longo; r.comoDivida = 'pecas'; usados.push(`dívida pelos instrumentos da SEC, ${bi(p.curto + p.longo)} (curto ${bi(p.curto)}, longo ${bi(p.longo)}), conferidos pelo longo prazo da Nasdaq`); }
          else if (!comp.atrasada && dividaSoNasdaqServe(comp.curto, comp.longo, comp.passivo)) { r.balanco.dividaBruta = nd; r.comoDivida = 'nasdaq'; usados.push('dívida'); }
          else if (!comp.atrasada) r.avisos.push(`dívida só pela Nasdaq recusada: curto prazo de ${bi(comp.curto || 0)} contra longo de ${bi(comp.longo || 0)}`);
        }
        else if (fin(nd)) relatorio.dividaDiverge.push(`${bdr} SEC ${bi(comp.atrasada ? padraoRef : sd)} x Nasdaq ${bi(nd)}${comp.atrasada ? ` em ${comp.fim}` : ''}`);
        r.balanco.dividaLiquida = fin(r.balanco.dividaBruta) ? r.balanco.dividaBruta - (r.balanco.caixa || 0) - (r.balanco.aplicacoes || 0) : null;
        /*
         * Depreciação de 12 meses. A linha da Nasdaq bate com a da SEC na maioria (Caterpillar 2,42 contra
         * 2,4 bi, Chevron 24,05 contra 24,0), mas soma o que a companhia amortiza além do ativo: o conteúdo
         * da Netflix (17,9 contra 0,3 bi), os custos de contrato da Salesforce e da Cisco. Por isso ela só
         * escolhe entre as alternativas da SEC (até 15%) e só vale sozinha para quem não tem depreciação
         * nenhuma na SEC (Microsoft, Alphabet, Oracle, Broadcom). Nenhuma alternativa perto: sem EBITDA.
         */
        const sDep = r.doze.depreciacao; const nDep = comp.depreciacao;
        r.comoDepreciacao = fin(sDep) ? 'padrao' : null;
        // Nasdaq atrasada: a depreciação fica a da última conferência, se houver (a janela de 12 meses é outra).
        const escDep = comp.atrasada ? g?.escolhas?.comoDepreciacao : undefined;
        if (comp.atrasada && escDep !== undefined) {
          if (escDep === null || escDep === 'nasdaq') r.doze.depreciacao = null;
          else if (escDep !== 'padrao') r.doze.depreciacao = (r.doze.depreciacoes || []).find((x) => x.como === escDep)?.valor ?? null;
          r.comoDepreciacao = escDep === 'nasdaq' ? null : escDep;
        }
        if (!comp.atrasada && fin(nDep) && nDep >= 0) {
          const esc = escolherDepreciacao(r.doze, nDep, fin(r.doze.ebit) ? r.doze.ebit : comp.ebit);
          r.doze.depreciacao = esc.valor; r.comoDepreciacao = esc.como;
          if (esc.nota && fin(esc.valor)) usados.push(esc.nota);
          else if (esc.nota) { r.avisos.push(esc.nota); relatorio.semEbitda.push(bdr); }
        }
        let ebit = r.doze.ebit;
        if (!fin(ebit) && fin(comp.ebit)) { ebit = comp.ebit; usados.push('lucro antes de juros e impostos no EBITDA (a SEC não tem o operacional)'); }
        r.doze.ebitda = fin(ebit) && fin(r.doze.depreciacao) ? ebit + Math.abs(r.doze.depreciacao) : null;
        r.nasdaqTrimestre = { fim: comp.fim, conferido: comp.conferido, usados, margemBruta: fin(comp.bruto) && comp.receita > 0 ? comp.bruto / comp.receita : null };
        if (triNasdaq[bdr] && !comp.atrasada) triNasdaq[bdr].escolhas = { em: comp.fim, comoDivida: r.comoDivida || 'padrao', comoDepreciacao: r.comoDepreciacao ?? null };
        if (usados.length) { r.avisos.push(`pela Nasdaq, no trimestre de ${comp.fim}: ${usados.join(', ')}`); relatorio.trimestreNasdaq.push(`${bdr} (${usados.map((u) => u.split(' ')[0]).join('+')})`); }
      }
    }
    /*
     * Quem só entrega o anual (20-F) e está em dia na SEC (Alibaba, Sea, PDD, Spotify): a tabela anual da
     * Nasdaq do mesmo exercício, na moeda da companhia (dólar do fim do exercício, PTAX ou FRED), conferida
     * pelo lucro ou pelo patrimônio (2%), com as regras do trimestre: a composição da dívida da SEC mais
     * perto (15%), a da Nasdaq só sem a padrão e acima das peças da SEC; a depreciação escolhida entre as
     * da SEC; o EBIT dela só para quem não tem o operacional.
     */
    if (!defasado && r.fonte === 'SEC' && r.soAnual && !r.financeira && r.tickerEua && r.balanco) {
      const anosNq = await exerciciosNasdaqGuardados(r.tickerEua, hoje);
      await espera(300);
      const ref0 = anosNq.find((a) => Math.abs(dias(a.fim, r.balanco.em)) <= 7);
      const fxRef = ref0 ? await porDolarEm(r.moeda, ref0.fim).catch(() => null) : null;
      if (!ref0 || !fin(fxRef)) r.avisos.push(`exercício da Nasdaq: ${ref0 ? 'sem câmbio do fim do exercício' : `não tem o de ${r.balanco.em}`}`);
      else {
        const ref = Object.fromEntries(Object.entries(ref0).map(([k, v]) => [k, k === 'fim' ? v : fin(v) ? v * fxRef : null]));
        const p1 = (x) => (fin(x) ? `${(x * 100).toFixed(1)}%` : 'sem');
        const dl = fin(r.doze?.lucro) && r.doze.lucro !== 0 && Math.abs(dias(r.doze.fim || '', ref.fim)) <= 7 ? ref.lucro / r.doze.lucro - 1 : null;
        const dp = fin(ref.patrimonio) && r.balanco.patrimonio > 0 ? ref.patrimonio / r.balanco.patrimonio - 1 : null;
        if (!((fin(dl) && Math.abs(dl) <= 0.02) || (fin(dp) && Math.abs(dp) <= 0.02))) { r.avisos.push(`exercício da Nasdaq não bate com a SEC em ${ref.fim} (lucro ${p1(dl)}, patrimônio ${p1(dp)})`); relatorio.nasdaqNaoBate.push(`${bdr} (anual: lucro ${p1(dl)}, patrimônio ${p1(dp)})`); }
        else {
          const usados = [];
          const bi = (x) => `${(x / 1e9).toFixed(1)} bi`;
          const sd = r.balanco.dividaBruta;
          const nd = fin(ref.dividaBruta) ? ref.dividaBruta : fin(ref.passivo) ? 0 : null;
          const comps = fin(sd) ? (r.balanco.composicoes || []).filter((c) => !soSemPadrao(c.como)) : (r.balanco.composicoes || []);
          const melhor = nd > 0 ? comps.map((c) => ({ ...c, erro: Math.abs(Math.log(c.valor / nd)) })).sort((a, b) => a.erro - b.erro)[0] : null;
          if (melhor && melhor.erro <= Math.log(1.15)) {
            if (melhor.como !== 'padrao' && melhor.valor !== sd) { r.balanco.dividaBruta = melhor.valor; r.comoDivida = melhor.como; usados.push(`dívida na composição ${melhor.como} da SEC`); }
          } else if (fin(nd) && !fin(sd)) {
            const piso = r.balanco.pisoDivida; const p = r.balanco.pecasDivida;
            if (pecasConfirmadas(p, ref.curto, ref.longo, ref.passivo)) { r.balanco.dividaBruta = p.curto + p.longo; r.comoDivida = 'pecas'; usados.push(`dívida pelos instrumentos da SEC, ${bi(p.curto + p.longo)} (curto ${bi(p.curto)}, longo ${bi(p.longo)}), conferidos pelo longo prazo da Nasdaq`); }
            else if (fin(piso) && nd < 0.95 * piso) r.avisos.push(`dívida da Nasdaq (${bi(nd)}) abaixo das peças que a SEC marca (${bi(piso)}): fica sem`);
            else if (!dividaSoNasdaqServe(ref.curto, ref.longo, ref.passivo)) r.avisos.push(`dívida só pela Nasdaq recusada: curto prazo de ${bi(ref.curto || 0)} contra longo de ${bi(ref.longo || 0)}`);
            else { r.balanco.dividaBruta = nd; r.comoDivida = 'nasdaq'; usados.push('dívida'); }
          } else if (fin(nd)) relatorio.dividaDiverge.push(`${bdr} SEC ${bi(sd)} x Nasdaq ${bi(nd)} (anual)`);
          r.balanco.dividaLiquida = fin(r.balanco.dividaBruta) ? r.balanco.dividaBruta - (r.balanco.caixa || 0) - (r.balanco.aplicacoes || 0) : null;
          if (fin(ref.depreciacao) && ref.depreciacao >= 0) {
            const esc = escolherDepreciacao(r.doze, ref.depreciacao, fin(r.doze.ebit) ? r.doze.ebit : ref.ebit);
            r.doze.depreciacao = esc.valor; r.comoDepreciacao = esc.como;
            if (esc.nota && fin(esc.valor)) usados.push(esc.nota);
            else if (esc.nota) { r.avisos.push(esc.nota); relatorio.semEbitda.push(bdr); }
          }
          let ebit = r.doze.ebit;
          if (!fin(ebit) && fin(ref.ebit)) { ebit = ref.ebit; usados.push('lucro antes de juros e impostos no EBITDA'); }
          r.doze.ebitda = fin(ebit) && fin(r.doze.depreciacao) ? ebit + Math.abs(r.doze.depreciacao) : null;
          r.nasdaqAnual = { fim: ref.fim, conferido: { lucro: dl, patrimonio: dp }, usados, margemBruta: fin(ref.bruto) && ref.receita > 0 ? ref.bruto / ref.receita : null };
          if (usados.length) { r.avisos.push(`pela Nasdaq, no exercício de ${ref.fim}: ${usados.join(', ')}`); relatorio.trimestreNasdaq.push(`${bdr} (anual: ${usados.map((u) => u.split(' ')[0]).join('+')})`); }
        }
      }
    }
    // Lucro bruto da receita - custo das vendas: vale só a 2 pontos da margem bruta da Nasdaq no mesmo período.
    if (r.doze?.lucroBrutoDe) {
      const mNq = r.nasdaqTrimestre?.margemBruta ?? r.nasdaqAnual?.margemBruta;
      const mSec = fin(r.doze.lucroBruto) && r.doze.receita > 0 ? r.doze.lucroBruto / r.doze.receita : null;
      const pc = (x) => (fin(x) ? `${(x * 100).toFixed(1)}%` : 'nada');
      if (fin(mNq) && fin(mSec) && Math.abs(mNq - mSec) <= 0.02) r.avisos.push(`lucro bruto pela ${r.doze.lucroBrutoDe}: margem de ${pc(mSec)}, a da Nasdaq ${pc(mNq)}`);
      else { r.avisos.push(`lucro bruto pela ${r.doze.lucroBrutoDe} recusado: margem de ${pc(mSec)} contra ${pc(mNq)} da Nasdaq`); r.doze.lucroBruto = null; }
    }
    // Indicadores com o preço de hoje do BDR e o câmbio da moeda da companhia.
    const fx = ateA(await cambio(r.moeda), linha?.dataPreco || hoje);
    if (!fx) { relatorio.semMoeda.push(`${bdr} (${r.moeda})`); r.avisos.push(`sem PTAX do BCB para ${r.moeda}`); }
    if (!defasado && fx && r.paridade?.valor) {
      r.cambio = { moeda: r.moeda, valor: fx[1], data: fx[0] };
      r.preco = { bdr: linha?.preco ?? null, data: linha?.dataPreco ?? null };
      r.indicadores = indicadoresDoBdr(r, { precoBdr: linha?.preco, cambio: fx[1], dataPreco: linha?.dataPreco });
      const fxMapa = await fxLongo(r.moeda, ptaxLonga, `${Number(hoje.slice(0, 4)) - 6}-01-01`, hoje);
      const fora = await foraDoBdr(r, hoje).catch(() => null);
      const mt = multiplosNoTempoSec(r, f, { fora, serie: precos?.series?.[bdr], datas: precos?.datas || [], ptax: ptaxLonga, fxMapa, hoje: linha?.dataPreco || hoje, precoHoje: linha?.preco, eventos: eventosBase[bdr] || [], comoDivida: r.comoDivida === 'nasdaq' ? (r.balanco?.dividaBruta === 0 ? 'semDivida' : 'padrao') : r.comoDivida || 'padrao', comoDepreciacao: r.comoDepreciacao === undefined ? 'padrao' : r.comoDepreciacao === 'nasdaq' ? null : r.comoDepreciacao });
      if (mt?.erro) { r.avisos.push(`múltiplo no tempo: ${mt.erro}`); relatorio.semHistorico.push(`${bdr} (${mt.erro})`); }
      else if (mt) {
        r.multiplosNoTempo = mt;
        if (mt.longo?.serie) { r.multiplosLongo = { ...mt.longo.serie, emenda: mt.d[0], conferido: { mediana: mt.longo.mediana, meses: mt.longo.meses } }; relatorio.multiploLongo.push(bdr); }
        else relatorio.semMultiploLongo.push(`${bdr} (${mt.longo?.erro || fora?.erro || 'sem as velas da ação lá fora'})`);
      }
    }
    /*
     * Trimestres de quem só entrega o anual à SEC (20-F): o trimestre sai em 6-K, sem dado estruturado, e a
     * tabela trimestral da Nasdaq volta vazia. Vêm do Yahoo, só com os exercícios dele batendo com os da SEC
     * (scripts/_trimestres-yahoo.mjs). Fica no FIM de propósito: é só o que a tela mostra. `soAnual`, os doze
     * meses, o balanço e os múltiplos continuam os do exercício; nada do que foi escolhido acima lê estes números.
     */
    if (r.soAnual && r.tickerEua && r.moeda && (r.anual || []).length && String(r.fonte || '').startsWith('SEC')) {
      const g = triYahoo[r.tickerEua];
      let novos = null; let conf = null; let motivo = null;
      if (process.env.BDRS_SEM_YAHOO === '1') motivo = 'ensaio sem o Yahoo';
      else {
        try {
          const s = lerSeriesDoYahoo(await jsonDoYahoo(urlsDoYahoo(r.tickerEua, { desde: `${Number(hoje.slice(0, 4)) - 6}-01-01`, ate: hoje })));
          if (!s.anos.length && !s.trimestres.length) motivo = 'o Yahoo não respondeu';
          else {
            conf = conferirComSec({ anos: s.anos, anualSec: r.anual, moeda: r.moeda, fora: r.nasdaq?.exercicio ? [r.nasdaq.exercicio] : [] });
            if (conf.erro) motivo = conf.erro;
            else { novos = trimestresConferidos({ trimestres: s.trimestres, moeda: r.moeda, ...conf }); if (!novos.length) motivo = 'o Yahoo não tem trimestre: a companhia divulga por semestre'; }
          }
        } catch (e) { motivo = `o Yahoo não respondeu (${e.message})`; }
      }
      if (novos?.length) {
        triYahoo[r.tickerEua] = { buscadoEm: hoje, moeda: r.moeda, linhaDoLucro: conf.campoLucro, receitaOk: conf.receitaOk, conferido: conf.conferido, trimestres: unirTrimestres(g?.moeda === r.moeda ? g.trimestres : [], novos) };
      } else if (conf?.erro && g) {
        // Hoje o Yahoo respondeu e NÃO bateu com a SEC: o guardado sai, em vez de ficar valendo sem conferência.
        delete triYahoo[r.tickerEua];
      }
      const vale = triYahoo[r.tickerEua];
      if (vale?.trimestres?.length && vale.moeda === r.moeda) {
        r.trimestral = vale.trimestres.slice(-12).map((t) => ({ fim: t.fim, receita: t.receita ?? null, lucro: t.lucro ?? null }));
        r.trimestralFonte = { fonte: 'Yahoo Finance', buscadoEm: vale.buscadoEm, conferidoNosExercicios: (vale.conferido?.anos || []).map((x) => x.slice(0, 4)), semReceita: !vale.receitaOk };
        r.avisos.push(`trimestres pelo Yahoo (a SEC só tem o 20-F anual): ${r.trimestral.length}, até ${r.trimestral[r.trimestral.length - 1].fim}; exercícios de ${r.trimestralFonte.conferidoNosExercicios.join(', ')} conferidos com a SEC${vale.receitaOk ? '' : ', sem a receita'}${vale.buscadoEm !== hoje ? ` (consulta de ${vale.buscadoEm}: ${motivo})` : ''}`);
        relatorio.trimestresYahoo.push(bdr);
      } else {
        r.avisos.push(`sem trimestres: a SEC só tem o 20-F anual, e ${motivo}`);
        relatorio.semTrimestres.push(`${bdr} (${motivo})`);
      }
      await espera(300);
      // Balanço trimestral do 6-K (scripts/_trimestres-6k.mjs), no lugar do Yahoo: só a Nu por ora. Documento lido não
      // muda e fica em cache/sec/6k-<TICKER>.json; sem SEC_CONTATO ou sem resposta, vale o que já foi lido.
      const regra6k = BALANCOS_6K[r.tickerEua];
      if (regra6k) {
        const t6 = await trimestresDo6k(r, regra6k, hoje);
        if (t6?.trimestres.some((t) => fin(t.receita))) {
          r.trimestral = t6.trimestres.slice(-20);
          r.trimestralFonte = { fonte: 'balanço trimestral, 6-K', tipo: '6k', buscadoEm: hoje, conferidoNosExercicios: t6.conferencia.filter((c) => c.receita.ok && !c.receita.emCurso).map((c) => c.ano), semReceita: false };
          r.avisos.push(`trimestres pelo balanço do 6-K: ${r.trimestral.length}, até ${r.trimestral[r.trimestral.length - 1].fim}`);
          (relatorio.trimestres6k ||= []).push(`${bdr} (${t6.conferencia.map((c) => `${c.ano}: ${c.receita.emCurso ? 'em curso' : c.receita.ok ? `soma ${((c.receita.soma / c.receita.sec - 1) * 100).toFixed(1)}% do exercício` : 'não bate'}`).join(', ')})`);
        } else r.avisos.push('o balanço do 6-K não fechou com o exercício: ficam os trimestres do Yahoo');
      }
    }
    bdrs[bdr] = r;
  }

  if (process.env.BDRS_SEM_YAHOO !== '1') fs.writeFileSync(arqTriYahoo, JSON.stringify(triYahoo));
  if (splitsGuardados) fs.writeFileSync(arqSplits(), JSON.stringify(splitsGuardados));
  fs.writeFileSync(arqTriNasdaq, JSON.stringify(triNasdaq));
  if (process.env.BDRS_SEM_NASDAQ !== '1') fs.writeFileSync(arqGuardadoNq(), JSON.stringify(guardado()));
  const saida = {
    geradoEm: new Date().toISOString(),
    fonte: 'SEC (data.sec.gov, XBRL do 10-K, 10-Q e 20-F); CVM para quem entrega ITR aqui (Inter, Aura, JBS N.V.); paridade pela cotação de fechamento lá fora (CBOE) e a PTAX do BCB, conferida pela carteira do BDRX da B3',
    bdrx: { data: bdrx.data, qtd: Object.fromEntries(bdrx.qtd) },
    dolar: { hoje: dolarHoje, umAno: dolarAno },
    bdrs,
    relatorio,
  };
  fs.writeFileSync(`${SAIDA}.parcial`, JSON.stringify(saida));
  fs.renameSync(`${SAIDA}.parcial`, SAIDA);
  gravarMultiplosLongos(bdrs);
  const com = Object.values(bdrs).filter((b) => b.indicadores?.pl != null || b.fonte === 'CVM');
  console.log(`\n  BDRs: ${Object.keys(bdrs).length} na tabela · ${Object.values(bdrs).filter((b) => b.indicadores).length} com indicadores da SEC · ${[...PELA_CVM].length} pela CVM`);
  console.log(`  paridade: ${Object.values(bdrs).filter((b) => b.paridade?.valor).length} pela cotação, ${relatorio.conferidosPeloBdrx} conferidas também pela carteira do BDRX${relatorio.divergentesDoBdrx.length ? `; diferem do BDRX: ${relatorio.divergentesDoBdrx.join(' · ')}` : ''}`);
  if (relatorio.semParidade.length) console.log(`  sem paridade: ${relatorio.semParidade.join(' ')}`);
  if (relatorio.pelaNasdaq.length) console.log(`  exercício pela Nasdaq (a SEC parou no anterior): ${relatorio.pelaNasdaq.join(' ')}`);
  if (relatorio.defasados.length) console.log(`  balanço velho na SEC: ${relatorio.defasados.join(' ')}`);
  if (relatorio.trimestreNasdaq.length) console.log(`  completados pelo trimestre da Nasdaq: ${relatorio.trimestreNasdaq.join(' ')}`);
  if (relatorio.trimestresYahoo.length) console.log(`  trimestres pelo Yahoo (só 20-F na SEC): ${relatorio.trimestresYahoo.join(' ')}`);
  if (relatorio.trimestres6k?.length) console.log(`  trimestres pelo balanço do 6-K: ${relatorio.trimestres6k.join(' · ')}`);
  if (relatorio.semTrimestres.length) console.log(`  só 20-F na SEC e sem trimestres: ${relatorio.semTrimestres.join(' · ')}`);
  console.log(`  múltiplo além dos 5 anos (pela ação lá fora): ${relatorio.multiploLongo.length} BDRs${relatorio.semMultiploLongo.length ? `; sem: ${relatorio.semMultiploLongo.join(' · ')}` : ''}`);
  if (relatorio.nasdaqNaoBate.length) console.log(`  trimestre da Nasdaq não usado: ${relatorio.nasdaqNaoBate.join(' · ')}`);
  if (relatorio.dividaDiverge.length) console.log(`  dívida SEC x Nasdaq (fica a SEC): ${relatorio.dividaDiverge.join(' · ')}`);
  if (relatorio.semEbitda.length) console.log(`  sem EBITDA (depreciação da SEC e da Nasdaq não batem): ${relatorio.semEbitda.join(' ')}`);
  if (relatorio.semMoeda.length) console.log(`  sem moeda ou câmbio: ${relatorio.semMoeda.join(' ')}`);
  console.log(`  múltiplo no tempo: ${Object.values(bdrs).filter((b) => b.multiplosNoTempo).length} BDRs${relatorio.semHistorico.length ? `; não fecham com hoje: ${relatorio.semHistorico.join(' · ')}` : ''}`);
  console.log(`  comunicados à SEC em 90 dias: ${Object.values(bdrs).filter((b) => b.comunicadosSec?.length).length} BDRs, ${Object.values(bdrs).reduce((t, b) => t + (b.comunicadosSec?.length || 0), 0)} documentos`);
  console.log(`  cadastro na SEC: ${Object.values(bdrs).filter((b) => b.cadastro).length} · proventos na B3: ${Object.values(bdrs).filter((b) => b.proventosB3?.length).length} com pagamento (${consultasB3} consultas hoje)`);
  console.log(`  ${com.length} com P/L ou balanço da CVM · gravado em ${path.relative(RAIZ, SAIDA)}\n`);
}

/** Lê os balanços novos do 6-K e devolve os trimestres conferidos; null sem nenhum lido. O contato nunca é impresso nem gravado. */
async function trimestresDo6k(r, regra, hoje) {
  const arq = path.join(PASTA, `6k-${r.tickerEua}.json`);
  const g = lerJson(arq, { docs: {} });
  carregarEnv();
  const contato = String(process.env.SEC_CONTATO || '').trim();
  if (contato) {
    try {
      const cab = { 'User-Agent': `Prisma Research ${contato}` };
      const sub = await fetch(`https://data.sec.gov/submissions/CIK${String(r.cik).padStart(10, '0')}.json`, { headers: cab, signal: AbortSignal.timeout(60000) }).then((x) => (x.ok ? x.json() : null));
      for (const c of candidatos6k(sub?.filings?.recent, regra, g.docs, hoje)) {
        const resp = await fetch(`https://www.sec.gov/Archives/edgar/data/${Number(r.cik)}/${c.acc.replace(/-/g, '')}/${c.doc}`, { headers: cab, signal: AbortSignal.timeout(90000) });
        if (!resp.ok) break; // limite da SEC: o resto fica para a próxima noite
        g.docs[c.acc] = { em: c.em, doc: c.doc, linhas: lerBalanco6k(await resp.text()) };
        await espera(300);
      }
      fs.writeFileSync(arq, JSON.stringify(g));
    } catch { r.avisos.push('o 6-K da SEC não respondeu: valem os balanços já lidos'); }
  }
  const docs = Object.values(g.docs).filter((d) => d.linhas).sort((a, b) => a.em.localeCompare(b.em)).map((d) => d.linhas);
  return docs.length ? trimestresDos6k(docs, r.anual) : null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((e) => { console.error('\n  Falhou:', e.stack || e.message, '\n'); process.exit(1); });
}

/** O P/L projetado refeito com o preço do BDR do dia (o consenso e a paridade ficam os da coleta). */
export function projecaoComPreco(b, preco, dolarDoPreco = null) {
  const p = b?.projecao;
  const par = b?.paridade?.valor;
  // O dólar tem de ser o do mesmo dia do preço do BDR; o da coleta do consenso fica só como reserva.
  const dolar = fin(dolarDoPreco) ? dolarDoPreco : p?.dolar?.valor;
  if (!p || !fin(preco) || !fin(par) || !fin(dolar)) return p || null;
  const laFora = (preco * par) / dolar;
  const pl = (eps) => (eps > 0 ? laFora / eps : null);
  return { ...p, precoLaFora: Number(laFora.toFixed(4)), ntm: p.ntm ? { ...p.ntm, pl: pl(p.ntm.eps) } : null, anos: (p.anos || []).map((x) => ({ ...x, pl: pl(x.eps) })) };
}
