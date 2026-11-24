// Ação lá fora do BDR no gráfico avançado: o gerador (scripts/historico-velas-fora.mjs) e a leitura da página
// (research/grafico-avancado.js, velasForaDoArquivo). Dado fictício e nenhuma chamada à rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bolsaDoYahoo, velasDoYahoo, codificar, decodificar, emendar, conferir, conferirJanela, serieDoBdr, fechamentoDoBdr } from '../scripts/historico-velas-fora.mjs';
import '../research/grafico-avancado.js';

const GA = globalThis.PrismaGraficoAvancado;
// O Yahoo carimba a vela com a hora da abertura do pregão, em UTC (14h30 no horário de inverno de Nova York).
const ts = (d, h = 14) => Date.parse(`${d}T${String(h).padStart(2, '0')}:30:00Z`) / 1000;
function respostaYahoo(linhas, meta = {}) {
  return {
    chart: {
      error: null,
      result: [{
        meta: { currency: 'USD', exchangeName: 'NMS', fullExchangeName: 'NasdaqGS', longName: 'Empresa Fictícia Inc.', ...meta },
        timestamp: linhas.map((x) => ts(x[0], x[6] ?? 14)),
        indicators: { quote: [{ open: linhas.map((x) => x[1]), high: linhas.map((x) => x[2]), low: linhas.map((x) => x[3]), close: linhas.map((x) => x[4]), volume: linhas.map((x) => x[5]) }] },
      }],
    },
  };
}

test('Yahoo: fechamento nulo sai, data repetida fica uma, ordem crescente, abertura/máxima/mínima completadas', () => {
  const r = velasDoYahoo(respostaYahoo([
    ['2026-11-19', 152.92, 158.13, 145.71, 145.98, 322940100],
    ['2026-11-18', 159.19000244140625, 159.6999969482422, 150.39999389648438, 150.9600067138672, 349791400],
    ['2026-11-20', 143.52, 143.73, 124.5, 125.53, 626373200],
    ['2026-11-20', 143.52, 143.73, 124.5, 125.53, 626373200, 15], // a mesma vela de novo
    ['2026-11-23', 167.04, 171.5, 156.93, null, 776225888], // o pregão de hoje, com o fechamento ainda vazio
    ['2026-11-24', null, null, null, 0.123456, null], // só o fechamento, abaixo de 1 dólar
  ]));
  assert.deepEqual(r.dias.map((x) => x.d), ['2026-11-18', '2026-11-19', '2026-11-20', '2026-11-24']);
  assert.deepEqual(r.dias[0], { d: '2026-11-18', o: 159.19, h: 159.7, l: 150.4, c: 150.96, v: 349791400 });
  assert.deepEqual(r.dias[3], { d: '2026-11-24', o: 0.1235, h: 0.1235, l: 0.1235, c: 0.1235, v: null });
  assert.equal(r.moeda, 'USD'); assert.equal(r.bolsa, 'Nasdaq'); assert.equal(r.nome, 'Empresa Fictícia Inc.');
  assert.deepEqual(velasDoYahoo({ chart: { result: null, error: { code: 'Not Found' } } }).dias, []);
});

test('Yahoo: com o pregão de lá aberto, a vela do dia (preço do momento) sai; fechado, entra', () => {
  const linhas = [['2026-11-20', 143.52, 143.73, 124.5, 125.53, 626373200], ['2026-11-23', 167.04, 171.5, 156.93, 165.05, 776225888]];
  const regular = { start: ts('2026-11-23'), end: ts('2026-11-23') + 6.5 * 3600 };
  const resp = respostaYahoo(linhas, { currentTradingPeriod: { regular } });
  assert.deepEqual(velasDoYahoo(resp, regular.start + 3600).dias.map((x) => x.d), ['2026-11-20'], 'uma hora depois da abertura');
  assert.deepEqual(velasDoYahoo(resp, regular.end + 60).dias.map((x) => x.d), ['2026-11-20', '2026-11-23'], 'depois do fechamento');
  assert.deepEqual(velasDoYahoo(respostaYahoo(linhas), regular.start + 3600).dias.length, 2, 'sem o período no cadastro, nada sai');
});

test('Yahoo: última vela com o fechamento vazio depois do pregão vale o preço final dele; antes de parar, sai', () => {
  const linhas = [['2026-11-20', 143.52, 143.73, 124.5, 125.53, 626373200], ['2026-11-23', 167.04, 171.5, 156.93, null, 776225888]];
  const fim = ts('2026-11-23') + 6.5 * 3600; // 16h em Nova York
  const resp = respostaYahoo(linhas, { regularMarketPrice: 165.05, regularMarketTime: fim + 1, currentTradingPeriod: { regular: { start: ts('2026-11-23'), end: fim } } });
  const noite = velasDoYahoo(resp, fim + 5.5 * 3600); // 21h30 de Brasília
  assert.deepEqual(noite.dias.at(-1), { d: '2026-11-23', o: 167.04, h: 171.5, l: 156.93, c: 165.05, v: 776225888 });
  assert.deepEqual(velasDoYahoo(resp, fim + 300).dias.map((x) => x.d), ['2026-11-20'], 'cinco minutos depois: espera o preço parar');
  // Preço de um pregão anterior ao da vela vazia não serve.
  const velho = respostaYahoo(linhas, { regularMarketPrice: 125.53, regularMarketTime: ts('2026-11-20') + 6.5 * 3600 });
  assert.deepEqual(velasDoYahoo(velho, fim + 5.5 * 3600).dias.map((x) => x.d), ['2026-11-20']);
});

test('bolsa pelo cadastro do Yahoo', () => {
  assert.equal(bolsaDoYahoo({ exchangeName: 'NMS', fullExchangeName: 'NasdaqGS' }), 'Nasdaq');
  assert.equal(bolsaDoYahoo({ exchangeName: 'NGM', fullExchangeName: 'NasdaqGM' }), 'Nasdaq');
  assert.equal(bolsaDoYahoo({ exchangeName: 'NYQ', fullExchangeName: 'NYSE' }), 'NYSE');
  assert.equal(bolsaDoYahoo({ exchangeName: 'PCX', fullExchangeName: 'NYSEArca' }), 'NYSE Arca');
  assert.equal(bolsaDoYahoo({}), null);
});

test('arquivo: datas pela primeira e pelos dias de diferença, ida e volta, e a leitura da página igual', () => {
  const dias = [
    { d: '2026-11-18', o: 159.19, h: 159.7, l: 150.4, c: 150.96, v: 349791400 },
    { d: '2026-11-19', o: 152.92, h: 158.13, l: 145.71, c: 145.98, v: 322940100 },
    { d: '2026-11-20', o: 143.52, h: 143.73, l: 124.5, c: 125.53, v: null },
    { d: '2026-11-23', o: 167.04, h: 171.5, l: 156.93, c: 165.05, v: 776225888 },
    { d: '2026-11-25', o: 166, h: 168, l: 160, c: 161, v: 1 }, // 26/11, Ação de Graças: sem pregão lá
  ];
  const arq = codificar(dias, { t: 'XYZ', moeda: 'USD' });
  assert.equal(arq.t, 'XYZ'); assert.equal(arq.d0, '2026-11-18'); assert.equal(arq.ate, '2026-11-25');
  assert.deepEqual(arq.dd, [0, 1, 1, 3, 2]);
  assert.deepEqual(decodificar(arq), dias);
  const pagina = GA.velasForaDoArquivo(JSON.parse(JSON.stringify(arq)));
  assert.deepEqual(pagina.d, dias.map((x) => x.d));
  assert.deepEqual(pagina.o, dias.map((x) => x.o));
  assert.deepEqual(pagina.c, dias.map((x) => x.c));
  assert.deepEqual(pagina.v, [349791400, 322940100, null, 776225888, 1]);
  assert.equal(pagina.soFechamento, false);
});

test('página: arquivo inválido é null; vela sem fechamento ou repetida sai sem desalinhar as datas seguintes', () => {
  assert.equal(GA.velasForaDoArquivo(null), null);
  assert.equal(GA.velasForaDoArquivo('<!doctype html>'), null); // arquivo que falta chega na Vercel como a página
  assert.equal(GA.velasForaDoArquivo({ d0: 'ontem', dd: [0], c: [1] }), null);
  const v = GA.velasForaDoArquivo({ d0: '2024-02-28', dd: [0, 1, 1, 0, 4], o: [1, 2, null, 4, 5], h: [1, 2, 3, 4, 6], l: [1, 2, 3, 4, 4], c: [1, null, 3, 4, 5], v: [10, 20, 30, 40, null] });
  assert.deepEqual(v.d, ['2024-02-28', '2024-03-01', '2024-03-05']); // 29/02 sem fechamento; 01/03 repetida (dd 0) sai
  assert.deepEqual(v.c, [1, 3, 5]);
  assert.deepEqual(v.o, [1, 3, 5]);
  assert.deepEqual(v.h, [1, 3, 6]);
  assert.deepEqual(v.l, [1, 3, 4]);
  assert.deepEqual(v.v, [10, 30, null]);
});

test('emenda da noite: o trecho em comum batendo emenda; desdobramento muda o passado e pede tudo de novo', () => {
  const guardados = [{ d: '2026-11-17', c: 100 }, { d: '2026-11-18', c: 101 }, { d: '2026-11-19', c: 102 }];
  const r = emendar(guardados, [{ d: '2026-11-18', c: 101.2 }, { d: '2026-11-19', c: 102 }, { d: '2026-11-20', c: 103 }]);
  assert.equal(r.refazer, false); assert.equal(r.novos, 1);
  assert.deepEqual(r.dias.map((x) => x.d), ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20']);
  assert.equal(r.dias[1].c, 101.2, 'no trecho em comum vale o número de agora');
  // Desdobramento de 10 para 1 depois do último guardado: o Yahoo devolve o passado dividido por 10.
  assert.equal(emendar(guardados, [{ d: '2026-11-18', c: 10.1 }, { d: '2026-11-19', c: 10.2 }, { d: '2026-11-20', c: 10.3 }]).refazer, true);
  // Nenhum dia em comum para conferir a escala, e buraco entre o guardado e o novo.
  assert.equal(emendar(guardados, [{ d: '2026-12-10', c: 50 }]).refazer, true);
  assert.deepEqual(emendar(guardados, []), { dias: guardados, refazer: false, novos: 0 });
});

test('conferência: fechamento de lá vezes o dólar, dividido pela paridade, contra o BDR', () => {
  const dias = [{ d: '2026-11-17', c: 140 }, { d: '2026-11-18', c: 150.96 }];
  const r = conferir(dias, { data: '2026-11-18', preco: 18.34, paridade: 48, dolar: 5.8102 }); // NVDA e NVDC34
  assert.equal(r.implicito, 18.27); assert.equal(r.dataLaFora, '2026-11-18'); assert.ok(Math.abs(r.desvio) < 0.01);
  // Feriado lá e pregão aqui: vale o último pregão de lá até o dia.
  assert.equal(conferir(dias, { data: '2026-11-19', preco: 18, paridade: 48, dolar: 5.8 }).dataLaFora, '2026-11-18');
  // Razão de ADR ou ticker trocado aparece como desvio grande.
  assert.ok(Math.abs(conferir(dias, { data: '2026-11-18', preco: 18.34, paridade: 8, dolar: 5.8102 }).desvio) > 0.1);
  assert.equal(conferir(dias, null), null);
  assert.equal(conferir(dias, { data: '2026-12-30', preco: 18, paridade: 48, dolar: 5.8 }), null, 'mais de 5 dias sem pregão de lá');
});

test('conferência pela mediana dos últimos pregões: um dia de BDR parado não derruba; paridade errada, sim', () => {
  // Os números da PDD e do P1DD34 (paridade 10): em 19/11/2026 a ação subiu 11% lá e o BDR fechou parado.
  const dias = [{ d: '2026-11-13', c: 77.4 }, { d: '2026-11-16', c: 78.11 }, { d: '2026-11-17', c: 77.39 }, { d: '2026-11-18', c: 77.45 }, { d: '2026-11-19', c: 86 }, { d: '2026-11-20', c: 83.68 }, { d: '2026-11-23', c: 87.14 }];
  const velas = { i: 0, c: [44.8, 45.12, 44.66, 45.01, 45.06, 51.4] };
  const datas = ['2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-23']; // 20/11: feriado aqui
  const serie = serieDoBdr(velas, datas);
  assert.equal(serie.size, 6); assert.equal(serie.get('2026-11-23'), 51.4);
  const ptax = new Map([['2026-11-13', 5.79], ['2026-11-16', 5.80], ['2026-11-17', 5.79], ['2026-11-18', 5.8102], ['2026-11-19', 5.8889], ['2026-11-23', 5.90]]);
  assert.ok(Math.abs(conferir(dias, { data: '2026-11-19', preco: 45.06, paridade: 10, dolar: 5.8889 }).desvio) > 0.1, 'o dia sozinho passava de 10%');
  const r = conferirJanela(dias, serie, ptax, 10);
  assert.equal(r.dias, 6); assert.equal(r.de, '2026-11-13'); assert.equal(r.ate, '2026-11-23');
  assert.ok(Math.abs(r.desvio) < 0.02, `mediana ${r.desvio}`);
  assert.equal(r.maiorDia, '2026-11-19');
  assert.ok(Math.abs(conferirJanela(dias, serie, ptax, 5).desvio) > 0.5, 'paridade errada desvia todos os dias');
  assert.equal(conferirJanela(dias, serieDoBdr({ i: 4, c: [45.06, 51.4] }, datas), ptax, 10), null, 'menos de 3 dias em comum');
  assert.equal(conferirJanela(dias, serie, new Map(), 10), null);
});

test('fechamento do BDR para a conferência: o das velas do site no dia da PTAX, ou até três pregões antes', () => {
  const datas = ['2026-11-13', '2026-11-14', '2026-11-17', '2026-11-18'];
  assert.deepEqual(fechamentoDoBdr({ i: 1, c: [18.0, null, 18.34] }, datas, '2026-11-18'), { data: '2026-11-18', preco: 18.34 });
  assert.deepEqual(fechamentoDoBdr({ i: 1, c: [18.0, null, null] }, datas, '2026-11-18'), { data: '2026-11-14', preco: 18.0 });
  assert.deepEqual(fechamentoDoBdr(null, datas, '2026-11-18', { bdr: 18.5, data: '2026-11-18' }), { data: '2026-11-18', preco: 18.5 });
  assert.equal(fechamentoDoBdr(null, datas, '2026-11-18'), null);
});
