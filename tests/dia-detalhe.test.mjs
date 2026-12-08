import test from 'node:test';
import assert from 'node:assert/strict';
import { serieDiaria } from '../app/js/engine.js';
import { decomporDia, htmlDoDia } from '../app/js/dia-detalhe.js';

// Carteira fictícia: um ETF de bolsa daqui e um em dólar, três pregões.
const tx = [
  { id: 1, dt: '2026-01-05', tipo: 'compra', ticker: 'BOVA11', qtd: 10, preco: 100 },
  { id: 2, dt: '2026-01-05', tipo: 'compra', ticker: 'IVVB11', qtd: 2, preco: 500 },
];
const series = {
  BOVA11: { d: ['2026-01-05', '2026-01-06', '2026-01-07'], c: [100, 98, 99] },
  IVVB11: { d: ['2026-01-05', '2026-01-06'], c: [500, 510] },
};
const { pontos } = serieDiaria(tx, series, {});
const ctx = { transacoes: tx, series, cotacoes: {}, porFechamento: [] };

test('a soma das linhas fecha com o retorno do dia', () => {
  const r = decomporDia(ctx, pontos, '2026-01-06', null);
  assert.ok(Math.abs(r.naoExplicado) < 1e-9);
  const bova = r.linhas.find((x) => x.ticker === 'BOVA11');
  assert.ok(Math.abs(bova.resultado - -20) < 1e-6);
  assert.equal(r.linhas.find((x) => x.ticker === 'IVVB11').cambio, null); // sem PTAX, sem divisão
});

test('câmbio: exposição anterior vezes a PTAX, e o resto é o ativo', () => {
  const dolar = { d: ['2026-01-05', '2026-01-06'], c: [5, 5.1] };
  const r = decomporDia(ctx, pontos, '2026-01-06', dolar);
  const ivvb = r.linhas.find((x) => x.ticker === 'IVVB11');
  assert.ok(Math.abs(ivvb.cambio - 1000 * 0.02) < 1e-6);
  assert.ok(Math.abs(ivvb.cambio + ivvb.doAtivo - ivvb.resultado) < 1e-9);
});

test('PTAX do dia ainda não publicada: sem divisão, mesmo com a de ontem', () => {
  const dolar = { d: ['2026-01-05', '2026-01-06'], c: [5, 5.1] };
  const r = decomporDia(ctx, pontos, '2026-01-07', dolar);
  assert.equal(r.dolarDia, null);
});

test('papel sem preço do dia é marcado, e hoje usa a cotação de agora', () => {
  const r = decomporDia(ctx, pontos, '2026-01-07', null);
  assert.equal(r.linhas.find((x) => x.ticker === 'IVVB11').precoDe, '2026-01-06');
  assert.match(htmlDoDia(r), /sem preço de 07\/01\/2026/);
  // O motor fecha a série em hoje: é aí que a cotação de agora entra.
  const hoje = pontos[pontos.length - 1].dt;
  const vivo = { ...ctx, cotacoes: { IVVB11: { preco: 520 }, BOVA11: { preco: 99 } } };
  const r2 = decomporDia(vivo, pontos, hoje, null);
  assert.equal(r2.linhas.find((x) => x.ticker === 'IVVB11').precoDe, null);
  assert.ok(Math.abs(r2.linhas.find((x) => x.ticker === 'IVVB11').resultado - 20) < 1e-6);
});
