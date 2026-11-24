// Velas de 5 min e de 1 h do modo Pro: a leitura do Yahoo (api/_core.js) e o que o gráfico faz com elas
// (research/grafico-avancado.js). Respostas no formato real do Yahoo, com números FICTÍCIOS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { velasIntradiariasDoYahoo, horaDaBolsa, cotacoesIntradiarias } from '../api/_core.js';
import '../research/grafico-avancado.js';

const GA = globalThis.PrismaGraficoAvancado;
const DZ = globalThis.PrismaGraficoDesenho;
const utc = (iso) => Date.parse(`${iso}Z`) / 1000;
const comoUtc = (s) => new Date(s * 1000).toISOString().slice(0, 16).replace('T', ' ');

function resposta({ fuso = 'America/Sao_Paulo', gmtoffset = -10800, ts, quote, aberta = false }) {
  const agora = utc('2026-11-24T15:00:00');
  return {
    chart: {
      result: [{
        meta: {
          currency: 'BRL', exchangeName: 'SAO', fullExchangeName: 'São Paulo', exchangeTimezoneName: fuso, gmtoffset,
          regularMarketPrice: quote.close.at(-1), regularMarketTime: agora,
          currentTradingPeriod: { regular: aberta ? { start: agora - 3600, end: agora + 3600 } : { start: agora - 7200, end: agora - 3600 } },
        },
        timestamp: ts,
        indicators: { quote: [quote] },
      }],
      error: null,
    },
  };
}

test('B3 em 5 min: hora de Brasília, vela sem preço fora, vela em curso fora da grade junta com a dela', () => {
  const ts = [utc('2026-11-24T13:00:00'), utc('2026-11-24T13:05:00'), utc('2026-11-24T13:10:00'), utc('2026-11-24T13:10:00'), utc('2026-11-24T13:12:41')];
  const quote = {
    open: [10, 10.2, null, 10.3, 10.31], high: [10.25, 10.4, null, 10.35, 10.5], low: [9.95, 10.1, null, 10.2, 10.3],
    close: [10.2, 10.3, null, 10.32, 10.45], volume: [1000, 800, null, 500, 700],
  };
  const r = velasIntradiariasDoYahoo(resposta({ ts, quote, aberta: true }), '5m', utc('2026-11-24T15:00:00'));
  assert.deepEqual(r.t.map(comoUtc), ['2026-11-24 10:00', '2026-11-24 10:05', '2026-11-24 10:10'], 'a vela das 13h12m41 UTC é a das 10h10');
  assert.deepEqual([r.o[2], r.h[2], r.l[2], r.c[2], r.v[2]], [10.3, 10.5, 10.2, 10.45, 700], 'a das 10h10 leva a máxima, a mínima e o último da vela em curso');
  assert.equal(r.fuso, 'America/Sao_Paulo');
  assert.equal(r.aberta, true);
  assert.equal(velasIntradiariasDoYahoo(resposta({ ts, quote }), '2m'), null, 'intervalo fora da lista');
});

test('Nova York em 5 min: a abertura das 9h30 fica às 9h30 antes e depois do fim do horário de verão', () => {
  // O horário de verão de lá acabou em 01/11/2026: 9h30 era 13h30 UTC e passou a 14h30 UTC.
  const ts = [utc('2026-10-30T13:30:00'), utc('2026-10-30T13:35:00'), utc('2026-11-02T14:30:00'), utc('2026-11-02T14:35:00')];
  const quote = { open: [100, 101, 99, 98.5], high: [101.5, 101.2, 99.4, 99], low: [99.8, 100.6, 98.7, 98.1], close: [101, 100.9, 98.8, 98.9], volume: [5, 4, 6, 3] };
  const r = velasIntradiariasDoYahoo(resposta({ fuso: 'America/New_York', gmtoffset: -18000, ts, quote }), '5m');
  assert.deepEqual(r.t.map(comoUtc), ['2026-10-30 09:30', '2026-10-30 09:35', '2026-11-02 09:30', '2026-11-02 09:35']);
  const local = horaDaBolsa('America/New_York');
  assert.equal(comoUtc(local(utc('2026-07-01T13:30:00'))), '2026-07-01 09:30');
  assert.equal(comoUtc(horaDaBolsa('Fuso/Inexistente', -10800)(utc('2026-11-24T13:00:00'))), '2026-11-24 10:00', 'fuso desconhecido: o deslocamento fixo');
});

test('a rota: papel e intervalo conferidos, resposta guardada um minuto, erro do Yahoo devolvido como erro', async (t) => {
  assert.equal((await cotacoesIntradiarias('PETR4', '1m')).status, 400);
  assert.equal((await cotacoesIntradiarias('../x', '5m')).status, 400);
  const ts = [utc('2026-11-24T13:00:00'), utc('2026-11-24T14:00:00')];
  const quote = { open: [10, 10.2], high: [10.3, 10.4], low: [9.9, 10.1], close: [10.2, 10.3], volume: [1, 2] };
  const pedidos = [];
  t.mock.method(globalThis, 'fetch', async (url) => { pedidos.push(String(url)); return { ok: true, json: async () => resposta({ ts, quote }) }; });
  const r = await cotacoesIntradiarias('ficT3', '60m');
  assert.equal(r.papel, 'FICT3');
  assert.match(pedidos[0], /FICT3\.SA\?interval=60m&range=730d/);
  await cotacoesIntradiarias('FICT3', '60m');
  assert.equal(pedidos.length, 1, 'a segunda vem da memória');
  await cotacoesIntradiarias('FICU', '5m', { laFora: true });
  assert.match(pedidos[1], /chart\/FICU\?interval=5m&range=60d/, 'lá fora, o código como está');
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 429, json: async () => ({}) }));
  const e = await cotacoesIntradiarias('FICV3', '5m');
  assert.equal(e.status, 502);
  assert.match(e.erro, /429/);
});

test('gráfico: velas na ordem, e a escala cortada onde o Yahoo não ajustou o evento', () => {
  const h = (dia, hora) => utc(`${dia}T${hora}:00`);
  const brutas = GA.velasIntradiarias({ t: [h('2026-11-20', '10:00'), h('2026-11-20', '10:00'), h('2026-11-20', '11:00'), h('2026-11-23', '10:00')], o: [20, 1, 20.5, 17], h: [20.6, 1, 20.8, 17.4], l: [19.8, 1, 20.1, 16.9], c: [20.5, 1, 20.6, 17.2], v: [10, 1, 20, 30] });
  assert.deepEqual(brutas.map((b) => b.time), [h('2026-11-20', '10:00'), h('2026-11-20', '11:00'), h('2026-11-23', '10:00')], 'tempo repetido sai');
  // Diário ajustado do Prisma: em 20/11 a escala é a de depois de uma bonificação de 19% (o Yahoo não ajustou).
  const diario = { d: ['2026-11-20', '2026-11-23'], o: [17.2, 17], h: [17.48, 17.4], l: [16.6, 16.9], c: [17.31, 17.2], soFechamento: false };
  const r = GA.cortarPelaEscala(brutas, diario);
  assert.deepEqual(r.barras.map((b) => b.time), [h('2026-11-23', '10:00')]);
  assert.equal(r.desde, '2026-11-23');
  // Só o fechamento diferente (leilão, papel pouco líquido) não é outra escala.
  const ruido = { ...diario, h: [20.8, 17.4], l: [19.8, 16.9], c: [19.9, 17.2] };
  assert.equal(GA.cortarPelaEscala(brutas, ruido).barras.length, 3);
  assert.equal(GA.cortarPelaEscala(brutas, { ...diario, soFechamento: true }).barras.length, 3, 'sem velas no diário, nada a conferir');
  assert.equal(GA.diaDoTempo(h('2026-11-23', '16:55')), '2026-11-23');
  assert.equal(GA.rotuloDeTempo(h('2026-11-23', '16:55')), '23/11/2026 16:55');
  assert.equal(GA.rotuloDeTempo('2026-11-23'), '23/11/2026');
});

test('régua nas velas de 5 min: horas e minutos no mesmo dia, dias quando passa dele', () => {
  const a = { d: utc('2026-11-24T10:00:00'), p: 10, i: 0 };
  const b = { d: utc('2026-11-24T12:35:00'), p: 11, i: 31 };
  assert.equal(DZ.rotuloDaMedida(DZ.medir(a, b), '5').tempo, '31 velas · 2 h 35 min');
  assert.equal(DZ.rotuloDaMedida(DZ.medir(a, { ...b, d: utc('2026-11-24T10:40:00'), i: 8 }), '5').tempo, '8 velas · 40 min');
  assert.equal(DZ.rotuloDaMedida(DZ.medir(a, { ...b, d: utc('2026-11-26T11:00:00'), i: 177 }), '5').tempo, '177 velas · 2 dias');
  // O diário continua igual.
  assert.equal(DZ.rotuloDaMedida(DZ.medir({ d: '2026-11-03', p: 10, i: 0 }, { d: '2026-11-24', p: 12, i: 15 }), 'D').tempo, '15 pregões · 21 dias');
});
