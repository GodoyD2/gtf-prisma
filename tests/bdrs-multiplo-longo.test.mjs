// Múltiplo do BDR além dos 5 anos: a série da ação lá fora emendada antes da do BDR. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { emendaDoLongo, mesesDasVelasFora } from '../scripts/bdrs-sec.mjs';

const meses = (ano0, n) => Array.from({ length: n }, (_, k) => { const a = ano0 + Math.floor(k / 12); const m = String((k % 12) + 1).padStart(2, '0'); return `${a}-${m}-28`; });
const serie = (ds, f) => ({ d: ds, pl: ds.map((_, k) => f(k)), pvp: ds.map((_, k) => f(k) / 5), evEbitda: ds.map(() => null) });

test('último fechamento de cada mês, pulando dia sem preço', () => {
  const arq = { d0: '2020-01-30', dd: [0, 1, 3, 1, 25, 1], c: [10, 11, 12, null, 13, 14] };
  // 30/01, 31/01, 03/02, 04/02 (sem preço), 29/02, 01/03
  assert.deepEqual(mesesDasVelasFora(arq), [['2020-01-31', 11], ['2020-02-29', 13], ['2020-03-01', 14]]);
  assert.deepEqual(mesesDasVelasFora(null), []);
});

test('emenda: o passado vem da ação lá fora e os meses do BDR ficam intactos', () => {
  const curta = serie(meses(2022, 24), (k) => 20 + k * 0.1);
  const dl = meses(2015, 108);
  const longa = serie(dl, (k) => (k < 84 ? 30 : (20 + (k - 84) * 0.1) * 1.01));
  const e = emendaDoLongo(curta, longa);
  assert.ok(e.serie);
  assert.equal(e.meses, 84);
  assert.equal(e.serie.d.length, 84 + 24);
  assert.equal(e.serie.d[84], curta.d[0]);
  assert.deepEqual(e.serie.pl.slice(84), curta.pl);
  assert.equal(e.serie.pl[0], 30);
});

test('série de lá que não reproduz a do BDR é recusada', () => {
  const curta = serie(meses(2022, 24), () => 20);
  const longa = serie(meses(2015, 108), () => 23);
  assert.match(emendaDoLongo(curta, longa).erro, /% da do BDR/);
});

test('poucos meses em comum, ou nada a acrescentar: recusa com o motivo', () => {
  const curta = serie(meses(2022, 24), () => 20);
  assert.match(emendaDoLongo(curta, serie(meses(2015, 80), () => 20)).erro, /em comum/);
  assert.match(emendaDoLongo(curta, serie(meses(2021, 36).slice(9), () => 20)).erro, /não acrescenta/);
  assert.match(emendaDoLongo(curta, null).erro, /sem a série/);
});

test('meses só de prejuízo no começo não entram', () => {
  const curta = serie(meses(2022, 24), () => 20);
  const dl = meses(2015, 108);
  const longa = { d: dl, pl: dl.map((_, k) => (k < 12 ? null : 20)), pvp: dl.map((_, k) => (k < 12 ? null : 4)), evEbitda: dl.map(() => null) };
  const e = emendaDoLongo(curta, longa);
  assert.equal(e.serie.d[0], dl[12]);
});

test('limite dos saltos: tudo casado não corta; o que não casa corta na data mais nova', async () => {
  const { limiteDosSaltos } = await import('../scripts/bdrs-sec.mjs');
  const s = (em, razao) => ({ em, razao });
  // 4 por 1 em 2020 e 7 por 1 em 2014, com o salto de 2014 aparecendo antes (médias reapresentadas)
  assert.equal(limiteDosSaltos([s('2020-09-26', 4), s('2012-09-29', 7)], [s('2014-06-09', 7), s('2020-08-31', 4)]), null);
  // desdobramento de 3 por 2 que a regra não leu: nada antes dele
  assert.equal(limiteDosSaltos([s('2020-09-26', 4)], [s('2020-08-31', 4), s('2011-05-10', 1.5)]), '2011-05-10');
  // salto que não foi desdobramento (emissão): nada antes dele
  assert.equal(limiteDosSaltos([s('2018-12-31', 2)], []), '2018-12-31');
  // razão diferente: corta na mais nova das duas datas
  assert.equal(limiteDosSaltos([s('2019-12-31', 2)], [s('2019-06-01', 3)]), '2019-12-31');
  // desdobramento de antes do começo da série não conta
  assert.equal(limiteDosSaltos([], [s('2005-02-28', 2)], '2009-06-30'), null);
});

test('degrau no mês da emenda: recusa', () => {
  const ds = meses(2022, 24);
  const curta = serie(ds, (k) => (k < 3 ? 40 : 20));
  const longa = serie(meses(2015, 108), () => 20);
  assert.match(emendaDoLongo(curta, longa).erro, /degrau na emenda/);
});
