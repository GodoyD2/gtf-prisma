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

test('venda a descoberto: caixa no capital, vendido vale o resultado, cobertura sem fluxo', async () => {
  const { serieDiaria } = await import('../app/js/engine.js');
  const { xirr, fluxosParaXirr } = await import('../app/js/metrics.js');
  const lista = [
    tx('2026-10-29', 'compra', 'CAIXA', 100000, 1),
    tx('2026-10-29', 'venda', 'XPTO3', 1000, 10, { descoberto: true }),
  ];
  // Caiu para 8: o vendido ganha 2 por ação, e vale exatamente isso.
  const c = consolidar(lista, { XPTO3: { preco: 8 }, CAIXA: { preco: 1 } });
  const x = c.abertas.find((p) => p.ticker === 'XPTO3');
  assert.equal(x.qtd, -1000);
  assert.equal(x.pm, 10);
  assert.equal(x.valorMercado, 2000);
  assert.equal(x.exposicao, -8000);
  assert.equal(c.patrimonio, 102000);
  assert.equal(c.fluxoCaixa, 100000, 'a venda a descoberto não é retirada');
  // Venda sem a marca continua travada na posição (não vira short por engano).
  assert.equal(consolidar([tx('2026-10-29', 'venda', 'ABCD3', 10, 5)], {}).abertas.length, 0);
  // Série diária: no segundo dia o papel cai 20% e a carteira sobe 2%.
  const series = { XPTO3: { d: ['2026-10-29', '2026-10-30'], c: [10, 8] }, CAIXA: { d: ['2026-10-29', '2026-10-30'], c: [1, 1] } };
  const { pontos } = serieDiaria(lista, series, { ate: '2026-10-30' });
  const ultimo = pontos[pontos.length - 1];
  assert.ok(Math.abs(ultimo.patrimonio - 102000) < 1e-6, `patrimônio ${ultimo.patrimonio}`);
  assert.ok(Math.abs(ultimo.acumulado - 0.02) < 1e-9, `acumulado ${ultimo.acumulado}`);
  // Cobertura a 8: realiza 2.000, o saldo recebe o resultado e nada disso é fluxo.
  const coberta = [...lista, tx('2026-10-30', 'compra', 'XPTO3', 1000, 8, { cobre: true }), tx('2026-10-30', 'compra', 'CAIXA', 2000, 1, { semFluxo: true })];
  const d = consolidar(coberta, {});
  assert.equal(d.abertas.some((p) => p.ticker === 'XPTO3'), false);
  assert.equal(d.realizado, 2000);
  assert.equal(d.patrimonio, 102000);
  assert.equal(d.fluxoCaixa, 100000);
  const s2 = serieDiaria(coberta, series, { ate: '2026-10-30' }).pontos.at(-1);
  assert.ok(Math.abs(s2.acumulado - 0.02) < 1e-9);
  assert.equal(fluxosParaXirr(coberta, 102000, '2026-10-30').length, 2);
  const ops = operacoesDeTrading(coberta);
  assert.equal(ops.encerradas.length, 1);
  assert.equal(ops.encerradas[0].resultado, 2000);
  assert.ok(ops.encerradas[0].vendido);
});
