// Trimestres de quem só entrega o 20-F à SEC, pelo Yahoo: leitura, conferência com a SEC e união. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lerSeriesDoYahoo, conferirComSec, trimestresConferidos, unirTrimestres, urlsDoYahoo } from '../scripts/_trimestres-yahoo.mjs';

const ponto = (fim, v, periodo = '3M', moeda = 'TWD') => ({ asOfDate: fim, periodType: periodo, currencyCode: moeda, reportedValue: { raw: v } });
const serie = (nome, pontos) => ({ meta: { type: [nome] }, [nome]: pontos });
const resposta = (series) => ({ timeseries: { result: series } });

const exemplo = () => resposta([
  serie('quarterlyTotalRevenue', [ponto('2026-03-31', 1000), ponto('2026-06-30', 1100), null, ponto('2026-09-30', 1200)]),
  serie('quarterlyNetIncomeCommonStockholders', [ponto('2026-03-31', 400), ponto('2026-06-30', 450), ponto('2026-09-30', 500)]),
  serie('quarterlyNetIncome', [ponto('2026-03-31', 410), ponto('2026-06-30', 460), ponto('2026-09-30', 510)]),
  serie('annualTotalRevenue', [ponto('2023-12-31', 3000, '12M'), ponto('2024-12-31', 3500, '12M')]),
  serie('annualNetIncomeCommonStockholders', [ponto('2023-12-31', 1200, '12M'), ponto('2024-12-31', 1400, '12M')]),
  serie('annualNetIncome', [ponto('2023-12-31', 1230, '12M'), ponto('2024-12-31', 1440, '12M')]),
]);
const sec = [{ fim: '2023-12-31', receita: 3000, lucro: 1200 }, { fim: '2024-12-31', receita: 3500, lucro: 1401 }];

test('lê trimestres de 3 meses e exercícios de 12, por data', () => {
  const s = lerSeriesDoYahoo(exemplo());
  assert.deepEqual(s.trimestres.map((t) => t.fim), ['2026-03-31', '2026-06-30', '2026-09-30']);
  assert.equal(s.trimestres[2].NetIncomeCommonStockholders, 500);
  assert.equal(s.anos.length, 2);
  assert.deepEqual(lerSeriesDoYahoo(null), { trimestres: [], anos: [] });
  assert.deepEqual(lerSeriesDoYahoo({ timeseries: { result: [] } }), { trimestres: [], anos: [] });
});

test('período que não é trimestre (semestre) não entra como trimestre', () => {
  const s = lerSeriesDoYahoo(resposta([serie('quarterlyNetIncome', [ponto('2026-06-30', 900, '6M')])]));
  assert.equal(s.trimestres.length, 0);
});

test('exercícios batendo com a SEC: entra, com a linha de lucro que bate', () => {
  const s = lerSeriesDoYahoo(exemplo());
  const c = conferirComSec({ anos: s.anos, anualSec: sec, moeda: 'TWD' });
  assert.equal(c.campoLucro, 'NetIncomeCommonStockholders');
  assert.equal(c.receitaOk, true);
  assert.deepEqual(trimestresConferidos({ trimestres: s.trimestres, moeda: 'TWD', ...c }).at(-1), { fim: '2026-09-30', receita: 1200, lucro: 500 });
});

test('a SEC pelo lucro líquido total: vale a outra linha do Yahoo', () => {
  const s = lerSeriesDoYahoo(exemplo());
  const c = conferirComSec({ anos: s.anos, anualSec: [{ fim: '2023-12-31', receita: 3000, lucro: 1230 }, { fim: '2024-12-31', receita: 3500, lucro: 1440 }], moeda: 'TWD' });
  assert.equal(c.campoLucro, 'NetIncome');
  assert.equal(trimestresConferidos({ trimestres: s.trimestres, moeda: 'TWD', ...c })[0].lucro, 410);
});

test('lucro que não bate em nenhuma linha: fica sem trimestre, com o motivo', () => {
  const s = lerSeriesDoYahoo(exemplo());
  const c = conferirComSec({ anos: s.anos, anualSec: [{ fim: '2024-12-31', receita: 3500, lucro: 1600 }], moeda: 'TWD' });
  assert.match(c.erro, /não bate/);
});

test('receita que não bate (banco): o lucro entra e a receita sai vazia', () => {
  const s = lerSeriesDoYahoo(exemplo());
  const c = conferirComSec({ anos: s.anos, anualSec: sec.map((x) => ({ ...x, receita: x.receita * 2 })), moeda: 'TWD' });
  assert.equal(c.receitaOk, false);
  assert.deepEqual(trimestresConferidos({ trimestres: s.trimestres, moeda: 'TWD', ...c })[0], { fim: '2026-03-31', receita: null, lucro: 400 });
});

test('moeda diferente da SEC: recusado', () => {
  const s = lerSeriesDoYahoo(exemplo());
  assert.match(conferirComSec({ anos: s.anos, anualSec: sec, moeda: 'CAD' }).erro, /TWD.*CAD/);
});

test('o exercício que veio da Nasdaq não serve de gabarito', () => {
  const s = lerSeriesDoYahoo(exemplo());
  // 2024 "da Nasdaq" não bate, mas está fora; 2023, da SEC, bate.
  const c = conferirComSec({ anos: s.anos, anualSec: [{ fim: '2023-12-31', receita: 3000, lucro: 1200 }, { fim: '2024-12-31', receita: 3500, lucro: 1500 }], moeda: 'TWD', fora: ['2024-12-31'] });
  assert.deepEqual(c.conferido.anos, ['2023-12-31']);
  assert.match(conferirComSec({ anos: s.anos, anualSec: [], moeda: 'TWD' }).erro, /sem exercício em comum/);
});

test('união: o histórico cresce e o novo vence o guardado da mesma data', () => {
  const u = unirTrimestres([{ fim: '2025-12-31', receita: 1, lucro: 1 }, { fim: '2026-03-31', receita: 2, lucro: 2 }], [{ fim: '2026-03-31', receita: 3, lucro: 3 }, { fim: '2026-06-30', receita: 4, lucro: 4 }]);
  assert.deepEqual(u.map((t) => [t.fim, t.lucro]), [['2025-12-31', 1], ['2026-03-31', 3], ['2026-06-30', 4]]);
  assert.deepEqual(unirTrimestres(null, null), []);
});

test('urls: os dois hosts, com trimestre e exercício no mesmo pedido', () => {
  const [a, b] = urlsDoYahoo('TSM', { desde: '2020-01-01', ate: '2026-11-25' });
  assert.match(a, /query1.*\/TSM\?type=quarterlyTotalRevenue.*annualNetIncome&period1=1577836800/);
  assert.match(b, /query2/);
});
