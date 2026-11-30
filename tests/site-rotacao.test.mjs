import { test } from 'node:test';
import assert from 'node:assert/strict';
import { segunda, semanal, zMovel, rotacao, quadrante, cesta } from '../scripts/_rotacao.mjs';
import '../research/rotacao.js';
import '../research/grafico-avancado.js';
const GA = globalThis.PrismaGraficoAvancado; const R = globalThis.PrismaRotacao;
const perto = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} x ${b}`);

test('a semana guarda o último fechamento dela, com a data do pregão', () => {
  assert.equal(segunda('2026-11-29'), '2026-11-23');
  assert.deepEqual([...semanal(['2026-11-23', '2026-11-27', '2026-11-30'], [1, 2, 3])], [['2026-11-23', ['2026-11-27', 2]], ['2026-11-30', ['2026-11-30', 3]]]);
});
test('z-score só com as observações da janela, e o futuro não muda o passado', () => {
  perto(zMovel([1, 2, 3], 3)[2], 1);
  const v = Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i / 3) * 5); const ref = v.map(() => 100);
  const par = { suav: 2, z: 8, mom: 2 };
  assert.deepEqual(rotacao([...v, 900], [...ref, 100], par).slice(0, 40), rotacao(v, ref, par));
});
test('setor que dispara contra o índice fica na frente; quadrantes', () => {
  const sobe = Array.from({ length: 60 }, (_, i) => 100 + (i > 56 ? (i - 56) ** 2 : Math.sin(i)));
  const p = rotacao(sobe, sobe.map(() => 100), { suav: 2, z: 20, mom: 2 }).at(-1);
  assert.equal(quadrante(p), 'frente');
  assert.deepEqual([[101, 99], [99, 99], [99, 101], [100, 100]].map(quadrante), ['perdendo', 'atras', 'ganhando', 'frente']);
});
test('cesta de pesos iguais: média dos retornos, com o provento no pregão depois da data com', () => {
  const c = cesta(['a', 'b', 'c'], [{ c: [10, 11, 11] }, { c: [20, 20, 18], prov: new Map([['b', 2]]) }]);
  perto(c[1], 105); perto(c[2], 105);
  assert.deepEqual(cesta(['a', 'b'], [{ c: [10, null] }]), [100, 100]);
});
test('a escala do gráfico é simétrica em 100 e cobre a cauda', () => {
  perto(R.escala([{ p: [[90, 100], [103, 100]] }], 1), 3 * 1.12);
  perto(R.escala([{ p: [[90, 100], [103, 100]] }], 2), 10 * 1.12);
});
test('ADX de Wilder contra a conta feita de outro jeito', () => {
  const n = 3; const h = [10, 12, 11, 13, 15, 14, 16, 18]; const l = [8, 9, 9, 10, 12, 12, 13, 15]; const c = [9, 11, 10, 12, 14, 13, 15, 17];
  const tr = []; const p = []; const m = [];
  for (let i = 1; i < 8; i++) { tr.push(Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]))); const u = h[i] - h[i - 1]; const d = l[i - 1] - l[i]; p.push(u > d && u > 0 ? u : 0); m.push(d > u && d > 0 ? d : 0); }
  const suave = (x) => { let a = (x[0] + x[1] + x[2]) / 3; const o = [a]; for (const y of x.slice(3)) { a = (a * 2 + y) / 3; o.push(a); } return o; };
  const [t, a, b] = [tr, p, m].map(suave); const dx = t.map((_, i) => (100 * Math.abs(a[i] - b[i])) / (a[i] + b[i]));
  let e = (dx[0] + dx[1] + dx[2]) / 3; const r = GA.adx(h, l, c, n);
  assert.equal(r[4], null); perto(r[5], e); e = (e * 2 + dx[3]) / 3; perto(r[6], e);
});
test('Choppiness: alta reta dá perto de zero, vai e volta dá alto; a ordem da classificação', () => {
  const x = [...Array(20).keys()];
  perto(GA.choppiness(x.map((i) => i + 1), x, x.map((i) => i + 1), 10).at(-1), (100 * Math.log10(10 / 10)) / Math.log10(10));
  perto(GA.choppiness(x.map(() => 2), x.map(() => 1), x.map((i) => (i % 2 ? 2 : 1)), 10).at(-1), 100);
  assert.deepEqual([GA.regime(30, 40), GA.regime(30, 70), GA.regime(20, 70), GA.regime(10, 70), GA.regime(10, 40), GA.regime(null, 40)], ['forte', 'fraca', 'fraca', 'lateral', 'transicao', 'transicao']);
});
