import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTRATOS, linhaCot, resumoCot, percentil, serieDeVendidos, diasParaCobrir } from '../scripts/_posicoes.mjs';
import '../research/posicoes.js';
const r = (d, oi, l, s) => ({ report_date_as_yyyy_mm_dd: `${d}T00:00:00.000`, open_interest_all: oi, noncomm_positions_long_all: l, noncomm_positions_short_all: s });
test('linha do COT: texto vira número; campo vazio não vira zero', () => {
  assert.deepEqual(linhaCot(r('2026-11-17', '100', '70', '20')), ['2026-11-17', 100, 70, 20]);
  assert.equal(linhaCot(r('2026-11-17', '100', null, '20')), null);
  assert.equal(linhaCot(r('2026-11-17', '0', '0', '0')), null);
});
test('resumo: saldo, fatia e a variação só contra a semana anterior', () => {
  const a = resumoCot([['2026-11-10', 100, 60, 30], ['2026-11-17', 200, 70, 20]]);
  assert.equal(a.liq, 50); assert.equal(a.d1, 20); assert.equal(a.fatia, 0.25); assert.equal(a.perc, null);
  assert.equal(resumoCot([['2026-10-01', 100, 60, 30], ['2026-11-17', 200, 70, 20]]).d1, null);
});
test('percentil de 0 (menor) a 1 (maior)', () => {
  const v = Array.from({ length: 60 }, (_, i) => i);
  assert.equal(percentil(v), 1); assert.equal(percentil([...v.slice(1), -1]), 0);
});
test('códigos e ids dos contratos sem repetição', () => {
  assert.equal(new Set(CONTRATOS.map((x) => x.c)).size, CONTRATOS.length); assert.equal(new Set(CONTRATOS.map((x) => x.id)).size, CONTRATOS.length);
});
const v = (d, q, m = 10) => ({ settlementDate: d, currentShortPositionQuantity: q, averageDailyVolumeQuantity: m });
test('vendidos: desdobramento põe o passado na escala de hoje', () => {
  assert.deepEqual(serieDeVendidos([v('2026-04-15', 110), v('2026-03-31', 10)], [{ em: '2026-04-02', razao: 10 }]), [['2026-03-31', 100, 100], ['2026-04-15', 110, 10]]);
});
test('vendidos: salto sem desdobramento na lista corta o que vem antes; zero e vazio saem', () => {
  assert.deepEqual(serieDeVendidos([v('2026-01-15', 10), v('2026-01-30', 250), v('2026-02-13', 260), v('2026-02-27', null), v('2026-03-13', 0)]).map((x) => x[1]), [250, 260]);
});
test('dias para cobrir', () => { assert.equal(diasParaCobrir(30, 10), 3); assert.equal(diasParaCobrir(30, 0), null); });
test('o lugar da posição em palavras', () => {
  const { lugar } = globalThis.PrismaPosicoes;
  assert.match(lugar(0.95), /mais compradas/); assert.match(lugar(0.05), /mais vendidas/); assert.match(lugar(0.5), /50% das semanas/); assert.match(lugar(null), /sem três anos/);
});
