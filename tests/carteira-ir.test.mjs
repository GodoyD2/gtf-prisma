// Imposto de renda da Minha Carteira (research/carteira-ir.js). Números conferidos à mão em cada caso.
import test from 'node:test';
import assert from 'node:assert/strict';
import { apurarIR, vencimentoDarf } from '../research/carteira-ir.js';

const CLASSES = { PETR4: 'acao', TAEE11: 'unit', IVVB11: 'etf', AAPL34: 'bdr', HGLG11: 'fii', XPTO3: 'acao' };
const EV = { XPTO3: [['2025-06-30', 0.5]] }; // desdobramento 2:1 depois de 30/06/2025
const op = { classe: (t) => CLASSES[t], fatorAte: (t, dt) => (EV[t] || []).filter(([ate]) => dt <= ate).reduce((f, [, x]) => f * x, 1) };
const L = (dt, tipo, t, qtd, preco, taxas = 0) => ({ dt, tipo, t, qtd, preco, ...(taxas ? { taxas } : {}) });
const mes = (r, m) => r.meses.find((x) => x.mes === m);

test('ações com vendas até R$ 20 mil no mês: lucro isento, sem DARF', () => {
  const r = apurarIR([L('2025-03-03', 'compra', 'PETR4', 100, 10, 5), L('2025-03-20', 'venda', 'PETR4', 100, 12, 5)], op);
  const m = mes(r, '2025-03');
  assert.equal(m.isento, true);
  assert.equal(Math.round(m.ganhoIsento * 100) / 100, 190); // 1.200 − 5 − 1.005
  assert.equal(m.imposto, 0);
  assert.equal(m.darf, 0);
});

test('ações acima de R$ 20 mil: 15% do lucro, menos o IRRF de 0,005%, vencimento no último dia útil do mês seguinte', () => {
  const r = apurarIR([L('2025-03-03', 'compra', 'PETR4', 2000, 10), L('2025-03-20', 'venda', 'PETR4', 2000, 12)], op);
  const m = mes(r, '2025-03');
  assert.equal(m.isento, false);
  assert.equal(m.imposto, 600);
  assert.equal(m.irrf, 1.2);
  assert.equal(m.darf, 598.8);
  assert.equal(m.vencimento, '2025-04-30');
  assert.equal(vencimentoDarf('2025-07'), '2025-08-29'); // 31/08/2025 é domingo
});

test('ETF e BDR não têm a isenção; DARF abaixo de R$ 10 acumula para o mês seguinte', () => {
  const r = apurarIR([
    L('2025-01-02', 'compra', 'IVVB11', 10, 100), L('2025-01-20', 'venda', 'IVVB11', 5, 110), // lucro 50 → 7,50
    L('2025-02-20', 'venda', 'IVVB11', 5, 110), // mais 50 → 7,50 + 7,50 acumulado
  ], op);
  const jan = mes(r, '2025-01'); const fev = mes(r, '2025-02');
  assert.equal(jan.isento, false);
  assert.equal(jan.imposto, 7.5);
  assert.equal(jan.darf, 0);
  assert.ok(jan.acumulado > 7 && jan.acumulado < 7.5);
  assert.ok(fev.darf > 14.9 && fev.darf < 15);
});

test('prejuízo compensa o lucro dos meses seguintes no mesmo grupo', () => {
  const r = apurarIR([
    L('2025-01-02', 'compra', 'PETR4', 2500, 10), L('2025-01-20', 'venda', 'PETR4', 2500, 9.6), // vende 24.000, perde 1.000
    L('2025-02-03', 'compra', 'PETR4', 3000, 10), L('2025-02-20', 'venda', 'PETR4', 3000, 11), // vende 33.000, ganha 3.000
  ], op);
  assert.equal(mes(r, '2025-01').prejuizo.comum, 1000);
  const fev = mes(r, '2025-02');
  assert.equal(fev.compensado, 1000);
  assert.equal(fev.imposto, 300); // 15% de 2.000
  assert.equal(fev.prejuizo.comum, 0);
});

test('prejuízo de mês isento também fica para compensar', () => {
  const r = apurarIR([L('2025-01-02', 'compra', 'PETR4', 100, 10), L('2025-01-20', 'venda', 'PETR4', 100, 8)], op);
  const jan = mes(r, '2025-01');
  assert.equal(jan.isento, true);
  assert.equal(jan.prejuizo.comum, 200);
});

test('day trade: 20% do lucro, IRRF de 1%, separado do preço médio', () => {
  const r = apurarIR([
    L('2025-04-01', 'compra', 'PETR4', 50, 9), // posição
    L('2025-04-10', 'compra', 'PETR4', 100, 10), L('2025-04-10', 'venda', 'PETR4', 100, 11), // day trade de 100
  ], op);
  const m = mes(r, '2025-04');
  assert.equal(Math.round(m.lucroDT), 100);
  assert.equal(m.imposto, 20);
  assert.equal(m.irrf, 1);
  assert.equal(m.darf, 19);
  assert.equal(r.posicoes.PETR4.q, 50);
  assert.equal(r.posicoes.PETR4.custo, 450); // o preço médio da posição não muda
});

test('FII paga 20% sem isenção; desdobramento mantém o custo', () => {
  const r = apurarIR([
    L('2025-01-02', 'compra', 'HGLG11', 10, 150), L('2025-05-20', 'venda', 'HGLG11', 10, 160),
    L('2025-03-01', 'compra', 'XPTO3', 100, 20), L('2025-08-01', 'venda', 'XPTO3', 200, 12), // 2:1 em 30/06: custo 2.000 por 200 ações
  ], op);
  assert.equal(mes(r, '2025-05').imposto, 20); // 20% de 100
  const ago = mes(r, '2025-08');
  assert.equal(Math.round(ago.lucroAcoes), 400); // 2.400 − 2.000
  assert.equal(ago.isento, true);
});

test('fotografia de 31 de dezembro de cada ano, para a declaração', () => {
  const r = apurarIR([L('2024-05-02', 'compra', 'PETR4', 100, 30, 10), L('2025-02-02', 'compra', 'PETR4', 100, 40), L('2026-01-10', 'venda', 'PETR4', 50, 45)], op);
  assert.deepEqual(r.anos['2024'].PETR4, { q: 100, custo: 3010 });
  assert.deepEqual(r.anos['2025'].PETR4, { q: 200, custo: 7010 });
  assert.equal(r.anos['2026'].PETR4.q, 150);
});
