import test from 'node:test';
import assert from 'node:assert/strict';
import { serieDiaria } from '../app/js/engine.js';

// Giro publicado no próprio dia: a série já traz o fechamento, e a cotação ao vivo da B3 pode ter parado antes do leilão.
const tx = [
  { id: '1', carteiraId: 'c', dt: '2026-11-03', tipo: 'compra', ticker: 'VELH3', qtd: 100, preco: 10, taxas: 0 },
  { id: '2', carteiraId: 'c', dt: '2026-12-01', tipo: 'venda', ticker: 'VELH3', qtd: 100, preco: 11, taxas: 0 },
  { id: '3', carteiraId: 'c', dt: '2026-12-01', tipo: 'compra', ticker: 'NOVO3', qtd: 50, preco: 22, taxas: 0 },
];
const serie = (fim) => ({
  VELH3: { d: ['2026-11-03', '2026-11-30', '2026-12-01'].slice(0, fim), c: [10, 10.5, 11].slice(0, fim) },
  NOVO3: { d: ['2026-11-03', '2026-11-30', '2026-12-01'].slice(0, fim), c: [20, 21, 22].slice(0, fim) },
});

test('com o fechamento do próprio dia na série, ele vale mais que a cotação ao vivo', () => {
  const { pontos } = serieDiaria(tx, serie(3), { ate: '2026-12-01', precosAtuais: { NOVO3: 21.5, VELH3: 11 } });
  assert.equal(pontos.at(-1).patrimonio, 1100);
  assert.ok(Math.abs(pontos.at(-1).acumulado - 0.1) < 1e-12);
});

test('sem o fechamento do dia, a cotação ao vivo continua mandando', () => {
  const { pontos } = serieDiaria(tx, serie(2), { ate: '2026-12-01', precosAtuais: { NOVO3: 21.5, VELH3: 11 } });
  assert.equal(pontos.at(-1).patrimonio, 1075);
});

test('no dia seguinte, o fechamento de ontem não é mexido e hoje usa a cotação ao vivo', () => {
  const { pontos } = serieDiaria(tx, serie(3), { ate: '2026-12-02', precosAtuais: { NOVO3: 23 } });
  assert.equal(pontos.find((p) => p.dt === '2026-12-01').patrimonio, 1100);
  assert.equal(pontos.at(-1).patrimonio, 1150);
});
