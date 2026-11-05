import test from 'node:test';
import assert from 'node:assert/strict';
import { cotacoesDaB3 } from '../api/_core.js';
import { carregarPrecos } from '../app/js/api.js';

test('opções de oito caracteres recebem cotação da B3 e preservam o fechamento quando não há negócio', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-14T15:28:49Z') });
  const consultas = [];
  const series = {
    AZZAK242: { d: ['2026-10-13'], c: [3.07] },
    YDUQK115: { d: ['2026-10-13'], c: [2.5] },
  };

  t.mock.method(globalThis, 'fetch', async (url) => {
    const endereco = new URL(url, 'http://prisma.test');
    if (endereco.hostname === 'cotacao.b3.com.br') {
      const ticker = endereco.pathname.split('/').at(-1);
      consultas.push(ticker);
      assert.ok(['AZZAK242', 'YDUQK115'].includes(ticker), `Ticker inesperado: ${ticker}`);
      return Response.json({
        Msg: { dtTm: '2026-10-14 12:28:49' },
        Trad: [{
          ttlQty: ticker === 'AZZAK242' ? 2 : 0,
          scty: {
            desc: ticker === 'AZZAK242' ? 'AZZAE       ON   24,28' : 'YDUQ        ON   11,56',
            // Um último preço sem negócio hoje não deve substituir o fechamento.
            SctyQtn: ticker === 'AZZAK242'
              ? { curPrc: 2.5, prcFlcn: -18.5667752 }
              : { curPrc: 2.4, prcFlcn: 0 },
          },
        }],
      });
    }
    if (endereco.pathname === '/api/estado') return Response.json({ brapiToken: false });
    if (endereco.pathname === '/api/cotacao-b3') {
      return Response.json(await cotacoesDaB3(endereco.searchParams.get('tickers')));
    }
    if (endereco.pathname === '/api/historico') return Response.json({ series, eventos: {} });
    throw new Error(`Chamada inesperada: ${endereco.pathname}`);
  });

  const resposta = await cotacoesDaB3('azzak242,YDUQK115,AZZAK242,AZZAK2429,INVALIDO!');
  assert.deepEqual(consultas.sort(), ['AZZAK242', 'YDUQK115']);
  assert.equal(resposta.cotacoes.AZZAK242.data.regularMarketPrice, 2.5);
  assert.equal(resposta.cotacoes.AZZAK242.data.regularMarketTime, '2026-10-14T12:28:49-03:00');
  assert.equal(resposta.cotacoes.AZZAK242.fonte, 'b3');
  assert.equal(resposta.cotacoes.YDUQK115, undefined);
  assert.deepEqual(resposta.falhas, [{ ticker: 'YDUQK115', motivo: 'sem negócio hoje na B3' }]);

  const precos = await carregarPrecos(['AZZAK242', 'YDUQK115'], { forcar: true });
  assert.equal(precos.cotacoes.AZZAK242.preco, 2.5);
  assert.equal(precos.cotacoes.AZZAK242.fonte, 'b3');
  assert.equal(precos.cotacoes.AZZAK242.atualizadoEm, '2026-10-14T12:28:49-03:00');
  assert.equal(precos.cotacoes.YDUQK115.preco, 2.5);
  assert.equal(precos.cotacoes.YDUQK115.fechamento, true);
  assert.equal(precos.cotacoes.YDUQK115.atualizadoEm, '2026-10-13');
  assert.deepEqual(precos.porFechamento, [{ ticker: 'YDUQK115', dt: '2026-10-13' }]);
  assert.deepEqual(precos.falhas, []);
  assert.deepEqual(precos.series, series);
});
