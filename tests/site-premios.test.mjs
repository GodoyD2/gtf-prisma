// Prêmio de ADR e de BDR: a conta do mesmo dia, o sentido de cada um e o filtro do dia com preço errado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serieDoPremio, resumoDoPremio, mapaDoLongo, RAZOES } from '../scripts/site-premios.mjs';

test('ADR: lá x dólar ÷ razão contra o daqui; BDR: o inverso', () => {
  const la = new Map([['2026-11-24', 20]]); const dolar = new Map([['2026-11-24', 5]]); const daqui = new Map([['2026-11-24', 49]]);
  const adr = serieDoPremio({ la, dolar, daqui, razao: 2 });
  assert.ok(Math.abs(adr[0][1] - (50 / 49 - 1)) < 1e-12, 'ADR a 50 contra 49: prêmio positivo');
  const bdr = serieDoPremio({ la, dolar, daqui: new Map([['2026-11-24', 2.04]]), razao: 50, bdr: true });
  assert.ok(Math.abs(bdr[0][1] - (2.04 / 2 - 1)) < 1e-12, 'BDR a 2,04 contra 2 justos: prêmio positivo');
});

test('dia com preço errado numa ponta sai da série', () => {
  const dias = Array.from({ length: 30 }, (x, k) => new Date(Date.UTC(2026, 9, 1 + k)).toISOString().slice(0, 10));
  const la = new Map(dias.map((d, k) => [d, k === 29 ? 5 : 20]));
  const s = serieDoPremio({ la, dolar: new Map(dias.map((d) => [d, 5])), daqui: new Map(dias.map((d) => [d, 100])), razao: 1 });
  assert.equal(s.length, 29);
  const r = resumoDoPremio(s);
  assert.equal(r.premio, 0);
  assert.equal(r.med60, 0);
});

test('série longa no calendário e catálogo sem ADR repetida', () => {
  const m = mapaDoLongo({ i: 1, c: [10, null, 12] }, ['2026-01-01', '2026-01-02', '2026-01-05', '2026-01-06']);
  assert.deepEqual([...m.entries()], [['2026-01-02', 10], ['2026-01-06', 12]]);
  assert.equal(new Set(RAZOES.map((r) => r.adr)).size, RAZOES.length);
});
