import test from 'node:test';
import assert from 'node:assert/strict';
import { retornosPorCalendario, retornosDaSeriePorJanela } from '../app/js/metrics.js';

const pontos = [
  { dt: '2026-07-30', retorno: 0 },
  { dt: '2026-07-31', retorno: 0.01 },
  { dt: '2026-08-03', retorno: 0.02 },
  { dt: '2026-08-31', retorno: -0.01 },
  { dt: '2026-09-01', retorno: 0.03 },
  { dt: '2026-09-30', retorno: 0.01 },
  { dt: '2026-10-01', retorno: 0.005 },
];

test('mês de calendário: fronteira no último fechamento do mês, e o composto fecha', () => {
  const m = retornosPorCalendario(pontos, '2026-10-02');
  assert.deepEqual(m.map((x) => x.mes), ['2026-07', '2026-08', '2026-09', '2026-10']);
  assert.deepEqual(m.map((x) => [x.de, x.ate]), [
    ['2026-07-30', '2026-07-31'], ['2026-07-31', '2026-08-31'], ['2026-08-31', '2026-09-30'], ['2026-09-30', '2026-10-01'],
  ]);
  assert.ok(Math.abs(m[1].retorno - (1.02 * 0.99 - 1)) < 1e-12);
  assert.deepEqual(m.map((x) => x.parcial), [false, false, false, true]);
  const composto = m.reduce((f, x) => f * (1 + x.retorno), 1);
  const total = pontos.slice(1).reduce((f, p) => f * (1 + p.retorno), 1);
  assert.ok(Math.abs(composto - total) < 1e-12);
});

test('benchmark nas mesmas fronteiras do calendário', () => {
  const serie = { d: pontos.map((p) => p.dt), c: [100, 101, 102, 110, 111, 121, 122] };
  const b = retornosDaSeriePorJanela(serie, retornosPorCalendario(pontos, '2026-10-02'));
  assert.ok(Math.abs(b.find((x) => x.mes === '2026-09').retorno - (121 / 110 - 1)) < 1e-12);
});

test('série de um ponto só não inventa mês', () => {
  assert.deepEqual(retornosPorCalendario([{ dt: '2026-10-01', retorno: 0 }], '2026-10-02'), []);
});
