import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../app/js/metrics.js';
import '../research/risco.js';
const R = globalThis.PrismaRisco;
const perto = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} x ${b}`);
const d = Array.from({ length: 90 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10));
const serie = (f) => { let v = 100; return { d, c: d.map((_, i) => (v *= 1 + (i ? f(i) : 0))) }; };
const ref = serie((i) => 0.01 * Math.sin(i)); const A = ref; const B = serie((i) => 0.02 * Math.cos(i * 1.7)); const C = serie((i) => -0.01 * Math.sin(i));
const dec = (pos, series, o = {}) => R.decompor({ posicoes: pos, series, ref, M, ...o });

test('as contribuições somam 100% e o beta da carteira é a média ponderada', () => {
  const r = dec([{ id: 'A', valor: 60 }, { id: 'B', valor: 40 }], { A, B });
  perto(r.itens.reduce((s, x) => s + x.contrib, 0), 1);
  perto(r.itens.find((x) => x.id === 'A').beta, 1);
  perto(r.beta, r.itens.reduce((s, x) => s + x.peso * x.beta, 0)); assert.equal(r.pregoes, 89);
});
test('um papel só: 100% do risco e a volatilidade dele', () => {
  const r = dec([{ id: 'B', valor: 5 }], { B });
  perto(r.itens[0].contrib, 1); perto(r.vol, r.itens[0].vol); perto(r.reducao, 0);
});
test('papel que anda ao contrário do resto tem contribuição negativa', () => {
  const r = dec([{ id: 'A', valor: 80 }, { id: 'C', valor: 20 }], { A, C });
  assert.ok(r.itens.find((x) => x.id === 'C').contrib < 0); perto(r.beta, 0.6, 1e-3);
});
test('papel sem série ou com poucos pregões fica fora, e o peso dele é dito', () => {
  const r = dec([{ id: 'A', valor: 75 }, { id: 'X', valor: 20 }, { id: 'N', valor: 5 }], { A, N: { d: d.slice(-10), c: B.c.slice(-10) } });
  assert.deepEqual(r.fora, ['X', 'N']); perto(r.pesoFora, 0.25); perto(r.itens[0].peso, 1);
});
test('janela é a do papel mais novo entre os que entram; feriado de um lado repete o preço', () => {
  assert.equal(dec([{ id: 'A', valor: 1 }, { id: 'N', valor: 1 }], { A, N: { d: d.slice(-70), c: B.c.slice(-70) } }).pregoes, 69);
  assert.deepEqual(R.nasDatas({ d: ['b', 'd'], c: [1, 2] }, ['a', 'b', 'c', 'd']), [null, 1, 1, 2]);
});
test('sem nada que sirva, nulo', () => { assert.equal(dec([{ id: 'X', valor: 1 }], {}), null); assert.match(R.html(null, {}), /Faltam pregões/); });
