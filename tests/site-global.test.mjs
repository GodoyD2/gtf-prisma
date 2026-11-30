import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerCli, lerFmi, lerVix, resumoRota, media7 } from '../scripts/_global.mjs';
import '../research/global.js';
const { rumo, formaDaCurva } = globalThis.PrismaGlobal;
test('OCDE: série por país em ordem; valor vazio não vira zero; cabeçalho diferente é erro', () => {
  assert.deepEqual(lerCli('DATAFLOW,REF_AREA,TIME_PERIOD,OBS_VALUE\nx,BRA,2026-02,101\nx,BRA,2026-01,100\nx,BRA,2026-03,\n'), { BRA: [['2026-01', 100], ['2026-02', 101]] });
  assert.throws(() => lerCli('a,b\n1,2'));
});
test('FMI: SDMX-JSON em país, indicador e ano', () => {
  const j = { data: { structures: [{ dimensions: { series: [{ values: [{ id: 'BRA' }, { id: 'USA' }] }, { values: [{ id: 'NGDP_RPCH' }] }, { values: [{ id: 'A' }] }], observation: [{ values: [{ value: '2026' }, { value: '2027' }] }] } }], dataSets: [{ series: { '1:0:0': { observations: { 1: ['2.5'], 0: [''] } } } }] } };
  assert.deepEqual(lerFmi(j), { USA: { NGDP_RPCH: { 2027: 2.5 } } });
});
test('VIX: só os vencimentos mensais, em ordem', () => {
  assert.deepEqual(lerVix('Product,Symbol,Expiration Date,Price\nVX,VX48/Z6,2026-12-01,22\nVX,VX/F7,2027-01-20,23\nVX,VX/Z6,2026-12-16,22.5\nVXM,VXM/Z6,2026-12-16,22\nVX,VX/G7,2027-02-17,0'), [['2026-12-16', 22.5], ['2027-01-20', 23]]);
});
test('rotas: média de 7 dias com 5 ou mais, e um ano antes pelos mesmos dias da semana', () => {
  const d = Array.from({ length: 800 }, (_, i) => [new Date(Date.UTC(2023, 0, 1) + i * 864e5).toISOString().slice(0, 10), i < 365 ? 10 : 20]);
  const r = resumoRota(d); assert.equal(r.m7, 20); assert.equal(r.m2023, 10); assert.equal(r.m7ano, 20);
  assert.equal(resumoRota(d.slice(-3)).m7, null); assert.equal(resumoRota(d.slice(-3)).m2023, null);
  assert.deepEqual(media7(d.slice(0, 6)), [[d[4][0], 10], [d[5][0], 10]]);
});
test('leituras em palavras', () => {
  assert.equal(rumo([['a', 99], ['b', 99], ['c', 99], ['d', 101]]), 'acima da tendência, subindo');
  assert.equal(rumo([['a', 99], ['b', 99], ['c', 99], ['d', 99.01]]), 'abaixo da tendência, estável');
  assert.match(formaDaCurva([[0, 20], [0, 21], [0, 22], [0, 23]]).txt, /subindo/); assert.match(formaDaCurva([[0, 23], [0, 21], [0, 22], [0, 20]]).txt, /invertida/); assert.equal(formaDaCurva([[0, 1]]), null);
});
