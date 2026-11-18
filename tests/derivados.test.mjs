// Arquivo por papel do site com o aluguel e as opções (scripts/derivados.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { arquivoDoPapel, doSite } from '../scripts/derivados.mjs';

test('papel do site: ação, unit ou BDR com liquidez de R$ 1 milhão, e não sucedido', () => {
  assert.equal(doSite({ tipo: 'acao', liquidez: 2e6 }), true);
  assert.equal(doSite({ tipo: 'etf', liquidez: 2e9 }), false);
  assert.equal(doSite({ tipo: 'acao', liquidez: 5e5 }), false);
  assert.equal(doSite({ tipo: 'acao', liquidez: 2e6, sucedidaPor: 'XXXX3' }), false);
});

test('dias para cobrir: saldo x preço sobre a liquidez média; sem nada, sem arquivo', () => {
  const l = { ticker: 'PETR4', preco: 44, liquidez: 2.2e9 };
  const aluguel = { papeis: { PETR4: { d: '2026-11-16', saldo: 2e8, valor: 8.8e9, taxa: null, float: { qtd: 4e9 }, pctFloat: 0.05, serie: [] } } };
  const opcoes = { d: '2026-11-17', dPosicoes: '2026-11-16', colunas: ['serie'], papeis: { PETR4: { preco: 44, resumo: {}, venc: [] } } };
  const arq = arquivoDoPapel(l, aluguel, opcoes);
  assert.equal(arq.aluguel.diasParaCobrir, 4);
  assert.equal(arq.opcoes.d, '2026-11-17');
  assert.equal(arq.opcoes.dPosicoes, '2026-11-16');
  assert.equal(arquivoDoPapel({ ticker: 'XXXX3' }, aluguel, opcoes), null);
  assert.equal(arquivoDoPapel({ ticker: 'PETR4', preco: 44, liquidez: 0 }, aluguel, null).aluguel.diasParaCobrir, null);
});
