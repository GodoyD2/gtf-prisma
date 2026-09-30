import test from 'node:test';
import assert from 'node:assert/strict';
import { consolidar, operacoesDeTrading } from '../app/js/engine.js';

const tx = (dt, tipo, ticker, qtd, preco, extra = {}) => ({ dt, tipo, ticker, qtd, preco, taxas: 0, valor: null, ...extra });

test('saldo em conta pode ficar negativo e custo a preço zero vira perda', () => {
  const lista = [
    tx('2026-01-01', 'compra', 'CAIXA', 1000, 1),
    tx('2026-01-02', 'compra', 'A', 150, 10), tx('2026-01-02', 'venda', 'CAIXA', 1500, 1),   // saldo -500
    tx('2026-01-05', 'venda', 'A', 100, 12), tx('2026-01-05', 'compra', 'CAIXA', 1200, 1),   // saldo 700
    tx('2026-01-06', 'venda', 'CAIXA', 30, 0),                                              // custo
  ];
  const c = consolidar(lista, { A: { preco: 11 }, CAIXA: { preco: 1 } });
  const caixa = c.abertas.find((p) => p.ticker === 'CAIXA');
  assert.equal(caixa.qtd, 670);
  assert.equal(c.patrimonio, 670 + 50 * 11);
  const ops = operacoesDeTrading(lista);
  assert.equal(ops.encerradas.length, 1);
  assert.equal(ops.realizado, 200);
  assert.equal(ops.encerradas[0].zerou, false);
  assert.equal(ops.taxaAcerto, 1);
});
