import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../research/deribit.js';
const D = globalThis.PrismaDeribit;
const em = Date.parse('2026-11-30T08:00:00Z');
test('vencimento da Deribit em data', () => {
  assert.equal(D.dataDe('25DEC26'), '2026-12-25'); assert.equal(D.dataDe('2DEC26'), '2026-12-02'); assert.equal(D.dataDe('PERPETUAL'), null);
});
test('curva: prêmio sobre o à vista e taxa ao ano, sem taxa a dias do vencimento; perpétuo à parte', () => {
  const r = D.resumo([{ instrument_name: 'BTC-30NOV27', mark_price: 110, open_interest: 5 }, { instrument_name: 'BTC-2DEC26', mark_price: 101, open_interest: 1 }, { instrument_name: 'BTC-PERPETUAL', mark_price: 100, open_interest: 9 }], [], 100, em);
  assert.deepEqual(r.curva.map((x) => x.d), ['2026-12-02', '2027-11-30']);
  assert.equal(r.curva[0].aa, null); assert.ok(Math.abs(r.curva[1].aa - 0.1) < 1e-9); assert.equal(r.perp.aberto, 9); assert.equal(r.opcoes, null);
  assert.equal(D.resumo([], [], 0, em), null);
});
test('opções: soma por lado, vencimento principal, vencida fora', () => {
  const o = (n, q) => ({ instrument_name: n, open_interest: q, volume: 0 });
  const r = D.resumo([], [o('BTC-25DEC26-90-P', 10), o('BTC-25DEC26-110-C', 30), o('BTC-29JAN27-100-C', 5), o('BTC-29NOV26-100-C', 999)], 100, em).opcoes;
  assert.equal(r.calls, 35); assert.equal(r.puts, 10); assert.equal(r.principal.d, '2026-12-25'); assert.equal(r.venc.length, 2);
});
test('dor máxima: o strike em que o total pago no vencimento é menor', () => {
  assert.equal(D.dorMaxima([{ k: 90, c: 10, p: 0 }, { k: 100, c: 0, p: 0 }, { k: 110, c: 0, p: 10 }]), 90);
  assert.equal(D.dorMaxima([{ k: 90, c: 0, p: 5 }, { k: 110, c: 5, p: 0 }]), 90);
});
test('strikes perto do preço, no máximo n, em ordem', () => {
  const s = [10, 80, 90, 100, 110, 900].map((k) => ({ k, c: k === 80 ? 0 : 1, p: 0 }));
  assert.deepEqual(D.strikesPerto(s, 100, 3).map((x) => x.k), [90, 100, 110]);
});
test('funding do dia é a soma das horas, e dia incompleto não entra', () => {
  const h = (d, n) => Array.from({ length: n }, (_, i) => [Date.parse(`${d}T00:00:00Z`) + i * 36e5, 0.001]);
  assert.deepEqual(D.fundingPorDia([...h('2026-11-28', 24), ...h('2026-11-29', 5)]), [['2026-11-28', 0.024]]);
});
