// Metas de alocação e aporte da Minha Carteira (research/carteira-metas.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { planoDeAporte } from '../research/carteira-metas.js';

const porT = (r) => Object.fromEntries(r.linhas.map((l) => [l.t, l]));

test('aporte só de compra: vai para quem está abaixo da meta, em ações inteiras, sem passar do dinheiro', () => {
  // Hoje: A 6.000 (60%), B 4.000 (40%); metas 50/50; aporte de 2.000 → total 12.000, alvo 6.000 cada.
  const r = planoDeAporte([{ t: 'A', valor: 6000, preco: 30, meta: 50 }, { t: 'B', valor: 4000, preco: 25, meta: 50 }], 2000);
  const p = porT(r);
  assert.equal(p.A.qtd, 0);
  assert.equal(p.B.qtd, 80); // 80 x 25 = 2.000, B chega a 6.000
  assert.ok(r.investido <= 2000 + 1e-9);
  assert.equal(Math.round(r.sobra * 100) / 100, 0);
});

test('aporte maior que o que falta: o resto vai na proporção das metas, e o troco compra uma a uma', () => {
  const r = planoDeAporte([{ t: 'A', valor: 1000, preco: 33, meta: 70 }, { t: 'B', valor: 1000, preco: 47, meta: 30 }], 3000);
  assert.ok(r.investido <= 3000 + 1e-9);
  assert.ok(r.sobra < 33); // o troco não compra nem mais uma do papel mais barato
  const p = porT(r);
  assert.ok(p.A.qtd > p.B.qtd);
  assert.ok(Math.abs(p.A.depois - 0.7) < 0.03);
});

test('metas que não somam 100 são lidas na proporção; papel sem preço fica de fora, avisado', () => {
  const r = planoDeAporte([{ t: 'A', valor: 0, preco: 10, meta: 30 }, { t: 'B', valor: 0, preco: 10, meta: 30 }, { t: 'C', valor: 0, preco: null, meta: 40 }], 1000);
  assert.equal(r.somaMetas, 60);
  assert.deepEqual(r.semPreco, ['C']);
  const p = porT(r);
  assert.equal(p.A.qtd + p.B.qtd, 100);
  assert.equal(p.A.qtd, 50);
});

test('rebalanceamento com vendas: zera o papel sem meta e as compras cabem no caixa', () => {
  const r = planoDeAporte([{ t: 'A', valor: 5000, preco: 50, meta: 0, qtd: 100 }, { t: 'B', valor: 5000, preco: 20, meta: 100, qtd: 250 }], 0, true);
  const p = porT(r);
  assert.equal(p.A.qtd, -100);
  assert.equal(p.B.qtd, 250);
  assert.ok(r.investido <= r.vendido + 1e-9);
});

test('papel novo (sem posição) entra pelo preço de hoje', () => {
  const r = planoDeAporte([{ t: 'A', valor: 900, preco: 9, meta: 50 }, { t: 'NOVO', valor: 0, preco: 15, meta: 50 }], 900);
  const p = porT(r);
  assert.equal(p.NOVO.qtd, 60); // 900 / 15
});
