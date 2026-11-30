// Posições lá fora: contas sem rede do COT da CFTC (scripts/site-cot.mjs) e do short interest da FINRA
// (scripts/vendidos-eua.mjs). Testes em tests/posicoes.test.mjs. Ideia dos provedores cftc e finra/nasdaq do OpenBB
// (github.com/OpenBB-finance/OpenBB, Apache License 2.0), sem código copiado.
const n = (x) => { const v = x === null || x === undefined || x === '' ? NaN : Number(x); return Number.isFinite(v) ? v : null; };

/*
 * Contratos, com o código conferido pelo nome no próprio dataset em 30/11/2026 (market_and_exchange_names). `alta`: o que
 * significa estar comprado, escrito na tela, porque em câmbio e juros o sentido engana.
 */
export const CONTRATOS = [
  { c: '102741', id: 'real', n: 'Real', g: 'Câmbio', bolsa: 'CME', alta: 'comprado em real, contra o dólar' },
  { c: '098662', id: 'dxy', n: 'Índice do dólar (DXY)', g: 'Câmbio', bolsa: 'ICE', alta: 'comprado em dólar, contra seis moedas' },
  { c: '099741', id: 'euro', n: 'Euro', g: 'Câmbio', bolsa: 'CME', alta: 'comprado em euro, contra o dólar' },
  { c: '097741', id: 'iene', n: 'Iene', g: 'Câmbio', bolsa: 'CME', alta: 'comprado em iene, contra o dólar' },
  { c: '13874A', id: 'sp500', n: 'S&P 500', g: 'Bolsa e juros', bolsa: 'CME', alta: 'comprado no índice' },
  { c: '209742', id: 'nasdaq', n: 'Nasdaq-100', g: 'Bolsa e juros', bolsa: 'CME', alta: 'comprado no índice' },
  { c: '1170E1', id: 'vix', n: 'VIX', g: 'Bolsa e juros', bolsa: 'Cboe', alta: 'comprado em volatilidade' },
  { c: '043602', id: 'ust10', n: 'Treasury de 10 anos', g: 'Bolsa e juros', bolsa: 'CBOT', alta: 'comprado no título, que sobe quando o juro cai' },
  { c: '067651', id: 'wti', n: 'Petróleo WTI', g: 'Commodities', bolsa: 'NYMEX', alta: 'comprado em petróleo' },
  { c: '088691', id: 'ouro', n: 'Ouro', g: 'Commodities', bolsa: 'COMEX', alta: 'comprado em ouro' },
  { c: '085692', id: 'cobre', n: 'Cobre', g: 'Commodities', bolsa: 'COMEX', alta: 'comprado em cobre' },
  { c: '005602', id: 'soja', n: 'Soja', g: 'Commodities', bolsa: 'CBOT', alta: 'comprado em soja' },
  { c: '002602', id: 'milho', n: 'Milho', g: 'Commodities', bolsa: 'CBOT', alta: 'comprado em milho' },
  { c: '083731', id: 'cafe', n: 'Café', g: 'Commodities', bolsa: 'ICE', alta: 'comprado em café' },
  { c: '080732', id: 'acucar', n: 'Açúcar', g: 'Commodities', bolsa: 'ICE', alta: 'comprado em açúcar' },
  { c: '133741', id: 'bitcoin', n: 'Bitcoin', g: 'Cripto', bolsa: 'CME', alta: 'comprado em bitcoin' },
];

/** Linha do dataset (tudo texto) -> [data da terça, contratos em aberto, comprado, vendido dos não comerciais]; nula se falta número. */
export function linhaCot(r) {
  const x = [String(r.report_date_as_yyyy_mm_dd || '').slice(0, 10), n(r.open_interest_all), n(r.noncomm_positions_long_all), n(r.noncomm_positions_short_all)];
  return /^\d{4}-\d{2}-\d{2}$/.test(x[0]) && x.slice(1).every((v) => v !== null) && x[1] > 0 ? x : null;
}
/** Onde o último valor está entre os das últimas `janela` semanas, de 0 (o menor) a 1 (o maior), por contagem. */
export function percentil(v, janela = 156) {
  const x = v.slice(-janela);
  if (x.length < 52) return null;
  return x.slice(0, -1).filter((y) => y < x.at(-1)).length / (x.length - 1);
}
/** O resumo de um contrato: líquido, variação da semana (só se o relatório anterior é da semana anterior), fatia e percentil. */
export function resumoCot(linhas) {
  const u = linhas.at(-1); const a = linhas.at(-2); const liq = (l) => l[2] - l[3];
  const dias = a ? (Date.parse(u[0]) - Date.parse(a[0])) / 864e5 : null;
  return { data: u[0], aberto: u[1], compra: u[2], venda: u[3], liq: liq(u), d1: dias !== null && dias <= 9 ? liq(u) - liq(a) : null, fatia: liq(u) / u[1], perc: percentil(linhas.map((l) => liq(l) / l[1])) };
}

/**
 * Short interest de um papel: [[data, vendido, volume médio por dia]] na escala de HOJE. A FINRA publica na escala da data:
 * posição de antes de um desdobramento é multiplicada pela razão dele (Booking 25 por 1 em abril de 2026, KLA 10 por 1).
 * Salto de mais de 4 vezes que sobra depois disso é desdobramento que falta na lista: o que vem antes dele sai.
 */
export function serieDeVendidos(linhas, splits = []) {
  const xs = linhas.map((r) => [String(r.settlementDate).slice(0, 10), n(r.currentShortPositionQuantity), n(r.averageDailyVolumeQuantity)])
    .filter((x) => x[1] !== null && x[1] > 0).sort((a, b) => a[0].localeCompare(b[0]))
    .map(([d, q, v]) => { const f = splits.filter((s) => s.em > d).reduce((p, s) => p * s.razao, 1); return [d, Math.round(q * f), v !== null ? Math.round(v * f) : null]; });
  let i0 = 0;
  for (let k = 1; k < xs.length; k++) { const r = xs[k][1] / xs[k - 1][1]; if (r > 4 || r < 0.25) i0 = k; }
  return xs.slice(i0);
}
/** Dias para cobrir: vendido sobre o volume médio. A FINRA arredonda para cima quando dá menos de 1; aqui não. */
export const diasParaCobrir = (q, v) => (v > 0 ? q / v : null);
