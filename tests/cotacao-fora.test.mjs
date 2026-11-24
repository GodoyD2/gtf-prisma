import test from 'node:test';
import assert from 'node:assert/strict';
import { cotacoesLaFora, velasDoDiaDoYahoo } from '../api/_core.js';

// Resposta do gráfico diário do Yahoo no formato real, com números FICTÍCIOS. Nova York (gmtoffset -18000):
// os carimbos são as 9h30 de lá, 14h30 em UTC.
const s = (d) => Date.parse(`${d}T14:30:00Z`) / 1000;
function respostaYahoo({ ultimoFechamento = 105, precoAgora = 105.5, duplicado = false, aberto = true } = {}) {
  const ts = [s('2026-11-20'), s('2026-11-23'), s('2026-11-24')];
  const quote = { open: [98, 100, 104], high: [101, 104, 106], low: [97, 99.5, 103], close: [100, 103, ultimoFechamento], volume: [1000, 2000, 300] };
  if (duplicado) { // o Yahoo às vezes manda uma segunda linha do dia de hoje, com o carimbo do último negócio
    ts.push(s('2026-11-24') + 5400);
    quote.open.push(104.5); quote.high.push(107); quote.low.push(102.5); quote.close.push(106); quote.volume.push(450);
  }
  const agora = Date.parse('2026-11-24T16:00:00Z') / 1000;
  return {
    chart: {
      result: [{
        meta: {
          currency: 'USD', exchangeName: 'NMS', fullExchangeName: 'NasdaqGS', gmtoffset: -18000,
          regularMarketPrice: precoAgora, regularMarketTime: agora,
          currentTradingPeriod: { regular: { start: s('2026-11-24'), end: s('2026-11-24') + 23400 } },
        },
        timestamp: ts,
        indicators: { quote: [quote] },
      }],
      error: null,
    },
  };
}

test('velas do Yahoo: dia da bolsa de lá, vela de hoje sem fechamento leva o último preço, linha repetida vira uma', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-24T16:00:00Z') });
  const r = velasDoDiaDoYahoo(respostaYahoo());
  assert.deepEqual(r.velas.map((x) => x.d), ['2026-11-20', '2026-11-23', '2026-11-24']);
  assert.equal(r.velas[2].c, 105);
  assert.equal(r.aberta, true);
  assert.equal(r.bolsa, 'NasdaqGS');
  assert.equal(r.em, '2026-11-24T16:00:00.000Z');

  // Fechamento vazio na vela de hoje: vale o último preço do dia.
  const semFechamento = velasDoDiaDoYahoo(respostaYahoo({ ultimoFechamento: null, precoAgora: 104.2 }));
  assert.equal(semFechamento.velas[2].c, 104.2);

  // Duas linhas no mesmo dia: abertura da primeira, máxima e mínima das duas, fechamento da última.
  const dup = velasDoDiaDoYahoo(respostaYahoo({ duplicado: true }));
  assert.equal(dup.velas.length, 3);
  assert.deepEqual(dup.velas[2], { d: '2026-11-24', o: 104, h: 107, l: 102.5, c: 106, v: 450 });

  assert.equal(velasDoDiaDoYahoo({ chart: { result: null, error: { code: 'Not Found' } } }), null);
});

test('cotacoesLaFora: ticker inválido fica de fora, o 429 de um host passa para o outro, e a resposta fica guardada', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-24T16:00:00Z') });
  const pedidos = [];
  t.mock.method(globalThis, 'fetch', async (url, op) => {
    const u = new URL(url);
    pedidos.push(`${u.hostname.split('.')[0]} ${decodeURIComponent(u.pathname.split('/').at(-1))}`);
    assert.equal(op.headers['User-Agent'], 'Mozilla/5.0');
    if (u.hostname.startsWith('query1')) return new Response('Too Many Requests', { status: 429 });
    return Response.json(respostaYahoo());
  });
  const r = await cotacoesLaFora('zzfa, ZZFA,BRK-B,INVALIDO!!,1ABC');
  assert.deepEqual(Object.keys(r.cotacoes).sort(), ['BRK-B', 'ZZFA']);
  assert.deepEqual(r.falhas, []);
  assert.deepEqual(pedidos.sort(), ['query1 BRK-B', 'query1 ZZFA', 'query2 BRK-B', 'query2 ZZFA']);
  assert.equal(r.cotacoes.ZZFA.velas.at(-1).c, 105);

  // Menos de um minuto depois: a memória responde, sem ir ao Yahoo.
  pedidos.length = 0;
  t.mock.timers.setTime(Date.parse('2026-11-24T16:00:30Z'));
  const r2 = await cotacoesLaFora('ZZFA');
  assert.deepEqual(pedidos, []);
  assert.equal(r2.cotacoes.ZZFA.velas.at(-1).c, 105);
});

test('cotacoesLaFora: os dois hosts falhando viram falha com o motivo', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('Too Many Requests', { status: 429 }));
  const r = await cotacoesLaFora('ZZFB');
  assert.deepEqual(r.cotacoes, {});
  assert.deepEqual(r.falhas, [{ ticker: 'ZZFB', motivo: 'Yahoo: HTTP 429' }]);
});
