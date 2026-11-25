// ETFs de renda fixa e FI-Infra do site: a série do Yahoo começa depois do último preço parado ou salto, e o giro é a mediana.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cortarSerieRuim, giroMediano, LISTAS } from '../scripts/etfs-rf.mjs';

const dia = (k) => new Date(Date.UTC(2026, 0, 1 + k)).toISOString().slice(0, 10);

test('preço parado por dez pregões e o salto de volta: a série começa no primeiro preço de verdade depois deles', () => {
  const c = [100, 100.1, ...Array(12).fill(71.25), 99.4, 71.25, 101.9, 102, 102.1];
  const r = cortarSerieRuim(c.map((v, k) => ({ d: dia(k), c: v })));
  assert.equal(r.dias[0].c, 101.9);
  assert.equal(r.cortadoEm, r.dias[0].d);
});

test('série limpa fica inteira', () => {
  const r = cortarSerieRuim([100, 100.05, 100.1, 99.9].map((v, k) => ({ d: dia(k), c: v })));
  assert.equal(r.dias.length, 4);
  assert.equal(r.cortadoEm, null);
});

test('giro: mediana de fechamento vezes volume, e nada com menos de dez pregões', () => {
  const dias = Array.from({ length: 12 }, (x, k) => ({ d: dia(k), c: 10, v: k < 6 ? 1000 : 3000 }));
  assert.equal(giroMediano(dias), 20000);
  assert.equal(giroMediano(dias.slice(0, 5)), null);
  assert.deepEqual(Object.values(LISTAS), ['rf', 'infra']);
});
