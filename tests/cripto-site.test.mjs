// Criptomoedas do site: a lista e a série que o script grava (scripts/historico-cripto.mjs) e as contas da página
// (research/cripto.js, que não tem export: entra pelo efeito e deixa tudo em globalThis.PrismaCripto).
// Dado fictício, no formato das fontes (CoinGecko /coins/markets, Yahoo /v8/finance/chart, velas da Binance), e
// nenhuma chamada à rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { escolherDez, serieDoYahoo, serieDaBinance, recusaDaSerie, FORA } from '../scripts/historico-cripto.mjs';
import '../research/cripto.js';

const C = globalThis.PrismaCripto;
const DIA = 86400000;
const moeda = (id, symbol, name, cap, preco = 1, extra = {}) => ({ id, symbol, name, market_cap: cap, current_price: preco, market_cap_rank: null, image: `https://img.exemplo/${id}.png`, price_change_percentage_24h: -1.5, total_volume: cap / 50, last_updated: '2026-11-24T13:00:00.000Z', ...extra });

test('a lista: as dez maiores sem stablecoin nem token de outro ativo, na ordem do valor de mercado', () => {
  const mercado = [
    moeda('alfa', 'alf', 'Alfa', 900e9, 60000),
    moeda('dolar-digital', 'usdx', 'Dólar Digital', 800e9, 1), // nome com usd: stablecoin pela regra do símbolo
    moeda('beta', 'bet', 'Beta', 700e9, 1700),
    moeda('estavel', 'stb', 'Estável', 650e9, 1), // só a categoria da CoinGecko sabe
    moeda('emprestimo', 'figr_heloc', 'Empréstimo Tokenizado', 600e9, 1.04),
    moeda('embrulhado', 'wbtc', 'Wrapped Alfa', 550e9, 60000),
    ...Array.from({ length: 12 }, (_, i) => moeda(`m${i}`, `m${i}`, `Moeda ${i}`, (500 - i) * 1e9, 2 + i)),
    moeda('sem-valor', 'sv', 'Sem Valor', null, 1),
  ];
  const { dez, fora } = escolherDez(mercado.reverse(), new Set(['estavel']), 10);
  assert.equal(dez.length, 10);
  assert.deepEqual(dez.map((x) => x.s), ['ALF', 'BET', 'M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7']);
  assert.deepEqual(dez.map((x) => x.pos), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(fora.map((x) => `${x.s}:${x.motivo}`), ['USDX:stablecoin', 'STB:stablecoin', 'FIGR_HELOC:token de outro ativo', 'WBTC:token de outro ativo']);
  assert.equal(dez[0].d1, -0.015);
  assert.ok(FORA.has('figr_heloc') && FORA.has('xaut'));
});

test('a lista: símbolo repetido fica com o de maior valor, e imagem só https', () => {
  const { dez } = escolherDez([moeda('a1', 'abc', 'Abc Um', 10e9, 5), moeda('a2', 'abc', 'Abc Dois', 9e9, 7), moeda('b', 'b', 'B', 8e9, 1, { image: 'http://inseguro/b.png' })], new Set(), 10);
  assert.deepEqual(dez.map((x) => x.id), ['a1', 'b']);
  assert.equal(dez[1].img, null);
});

test('série do Yahoo: só dias UTC fechados, sem fechamento nulo', () => {
  const agora = Date.parse('2026-11-24T13:40:00Z');
  const t = [Date.parse('2026-11-21T00:00:00Z'), Date.parse('2026-11-22T00:00:00Z'), Date.parse('2026-11-23T00:00:00Z'), Date.parse('2026-11-24T00:00:00Z')].map((x) => x / 1000);
  const j = { chart: { result: [{ meta: { regularMarketPrice: 60064.4, instrumentType: 'CRYPTOCURRENCY', currency: 'USD', symbol: 'ALF-USD' }, timestamp: t, indicators: { quote: [{ close: [61000.123456789, null, 61210.98, 60064.4] }] } }] } };
  const s = serieDoYahoo(j, agora);
  assert.deepEqual(s.d, ['2026-11-21', '2026-11-23']); // o 24 ainda está aberto; o 22 veio nulo
  assert.deepEqual(s.c, [61000.12, 61210.98]);
  assert.equal(s.preco, 60064.4);
  // Sem abertura, máxima, mínima e volume na resposta, as velas ficam null (quem lê usa o fechamento).
  assert.deepEqual([s.o, s.h, s.l, s.v], [[null, null], [null, null], [null, null], [null, null]]);
  const comVelas = { chart: { result: [{ ...j.chart.result[0], indicators: { quote: [{ close: [61000.12, null, 61210.98, 60064.4], open: [60000, 1, 61000.5, 61210], high: [61500, 1, null, 61300], low: [59800, 1, 60900, 60000], volume: [3.2e10, 1, 2.9e10, 1e9] }] } }] } };
  const v = serieDoYahoo(comVelas, agora);
  assert.deepEqual([v.o, v.h, v.l, v.v], [[60000, 61000.5], [61500, null], [59800, 60900], [3.2e10, 2.9e10]]);
  assert.equal(serieDoYahoo({ chart: { result: null, error: { code: 'Not Found' } } }, agora), null);
});

test('série da Binance: a vela aberta é o preço de agora, não fechamento', () => {
  const agora = Date.parse('2026-11-24T13:40:00Z');
  const vela = (dia, c) => { const a = Date.parse(`${dia}T00:00:00Z`); return [a, String(c - 1), String(c + 2), String(c - 3), String(c), '1', a + DIA - 1, String(c * 1000)]; };
  const s = serieDaBinance([vela('2026-11-22', 63.13), vela('2026-11-23', 63.74), vela('2026-11-24', 62.29)], agora);
  assert.deepEqual(s.d, ['2026-11-22', '2026-11-23']);
  assert.equal(s.preco, 62.29);
  // Abertura, máxima e mínima da vela; volume em USDT (o oitavo campo), não na moeda.
  assert.deepEqual([s.o, s.h, s.l, s.v], [[62.13, 62.74], [65.13, 65.74], [60.13, 60.74], [63130, 63740]]);
});

test('gráfico avançado: velas do arquivo, linha no arquivo antigo e a vela de hoje só depois do último dia', () => {
  const arq = { d: ['2026-11-21', '2026-11-22', '2026-11-23'], c: [100, 102, 101], o: [99, 100, null], h: [101, 101, 103], l: [98, 99, 100], v: [5, null, 7] };
  const dia = C.diarioDaMoeda(arq);
  assert.equal(dia.soFechamento, false);
  assert.deepEqual(dia.o, [99, 100, 101]); // abertura que faltou: o fechamento
  assert.deepEqual(dia.h, [101, 102, 103]); // máxima nunca abaixo da abertura e do fechamento
  assert.deepEqual(dia.l, [98, 99, 100]);
  assert.deepEqual(dia.v, [5, null, 7]);
  // Arquivo de antes das velas (só d e c): a linha do fechamento.
  const so = C.diarioDaMoeda({ d: arq.d, c: arq.c });
  assert.equal(so.soFechamento, true);
  assert.deepEqual([so.o, so.h, so.l, so.v], [arq.c, arq.c, arq.c, null]);
  // A vela de hoje entra no fim; a de um dia que o arquivo já tem, ou incompleta, não.
  const comHoje = C.diarioDaMoeda(arq, { d: '2026-11-24', o: 101, h: 104, l: 100.5, c: 103 });
  assert.deepEqual([comHoje.d.at(-1), comHoje.o.at(-1), comHoje.h.at(-1), comHoje.l.at(-1), comHoje.c.at(-1), comHoje.v.at(-1)], ['2026-11-24', 101, 104, 100.5, 103, null]);
  assert.deepEqual(comHoje.doDia, { d: '2026-11-24' });
  assert.equal(C.diarioDaMoeda(arq, { d: '2026-11-23', o: 1, h: 1, l: 1, c: 1 }).d.length, 3);
  assert.equal(C.diarioDaMoeda(arq, { d: '2026-11-24', o: 101, h: null, l: 100, c: 103 }).d.length, 3);
  assert.equal(C.diarioDaMoeda(null), null);
});

test('conferência da série: curta, parada ou de outra moeda é recusada', () => {
  const agora = Date.parse('2026-11-24T13:40:00Z');
  const dias = (n, ate) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${ate}T00:00:00Z`) - (n - 1 - i) * DIA).toISOString().slice(0, 10));
  const boa = { d: dias(40, '2026-11-23'), c: Array(40).fill(100), preco: 101 };
  assert.equal(recusaDaSerie(boa, 100, agora), null);
  assert.match(recusaDaSerie({ ...boa, d: boa.d.slice(-10), c: boa.c.slice(-10) }, 100, agora), /só 10 dias/);
  assert.match(recusaDaSerie({ ...boa, d: dias(40, '2024-02-20') }, 100, agora), /parou em 2024-02-20/); // o XMRUSDT
  assert.match(recusaDaSerie({ ...boa, preco: 3.1 }, 100, agora), /preço/); // mesmo símbolo, outra moeda
});

const LISTA = [
  { pos: 1, id: 'bitcoin', s: 'BTC', n: 'Bitcoin' }, { pos: 2, id: 'ethereum', s: 'ETH', n: 'Ethereum' },
  { pos: 5, id: 'solana', s: 'SOL', n: 'Solana' }, { pos: 7, id: 'hyperliquid', s: 'HYPE', n: 'Hyperliquid' },
  { pos: 9, id: 'monero', s: 'XMR', n: 'Monero' }, { pos: 4, id: 'ripple', s: 'XRP', n: 'XRP' },
];

test('busca: símbolo e nome inteiros são exatos e sobem; começo do nome também acha', () => {
  assert.deepEqual(C.achar('btc', 10, LISTA).map((x) => [x.s, x.exata]), [['BTC', true]]);
  assert.deepEqual(C.achar('Bitcoin', 10, LISTA).map((x) => [x.s, x.exata]), [['BTC', true]]);
  assert.deepEqual(C.achar('ether', 10, LISTA).map((x) => [x.s, x.exata]), [['ETH', false]]);
  assert.deepEqual(C.achar('hyper', 10, LISTA).map((x) => x.s), ['HYPE']);
  assert.deepEqual(C.achar('ripple', 10, LISTA).map((x) => x.s), ['XRP']); // pelo id da CoinGecko
  assert.deepEqual(C.achar('petr', 10, LISTA), []);
  assert.deepEqual(C.achar('', 10, LISTA), []);
});

test('busca: "cripto" e "criptomoeda" trazem a lista inteira, na ordem dela', () => {
  for (const q of ['cripto', 'Criptomoedas', 'crip', 'crypto']) assert.equal(C.achar(q, 10, LISTA).length, LISTA.length, q);
  assert.ok(C.achar('cripto', 10, LISTA).every((x) => x.exata));
  assert.deepEqual(C.achar('cri', 10, LISTA), []); // três letras ainda não é a categoria
});

test('casas do preço e do eixo', () => {
  assert.equal(C.casasDoPreco(60077), 0);
  assert.equal(C.casasDoPreco(1692.28), 2);
  assert.equal(C.casasDoPreco(0.920208), 4); // 0,9202
  assert.equal(C.casasDoPreco(0.055091), 5); // 0,05509
  assert.equal(C.casasDosTicks([0.06, 0.07, 0.08]), 2);
  assert.equal(C.casasDosTicks([0.05, 0.075, 0.1]), 3);
  assert.equal(C.casasDosTicks([0, 50000, 100000]), 0);
  assert.equal(C.casasDosTicks([0.0000025, 0.000005]), 7);
});

test('preço de agora vira o último ponto só num dia UTC depois do último fechamento', () => {
  const d = ['2026-11-22', '2026-11-23']; const c = [100, 101];
  const r = C.comPrecoDeAgora(d, c, { preco: 99, em: Date.parse('2026-11-24T13:40:00Z') });
  assert.deepEqual([r.d, r.c, r.agora], [[...d, '2026-11-24'], [100, 101, 99], true]);
  assert.equal(C.comPrecoDeAgora(d, c, { preco: 99, em: Date.parse('2026-11-23T20:00:00Z') }).agora, false);
  assert.equal(C.comPrecoDeAgora(d, c, null).agora, false);
});

test('no ano: contra o último fechamento do ano anterior; série deste ano não tem', () => {
  assert.ok(Math.abs(C.noAno(['2025-12-30', '2025-12-31', '2026-01-01', '2026-11-23'], [80, 100, 101, 120]) - 0.2) < 1e-12);
  assert.equal(C.noAno(['2026-02-01', '2026-11-23'], [10, 20]), null);
  assert.equal(C.variacaoEm([10, 15], 0), 0.5);
  assert.equal(C.variacaoEm([10], 0), null);
});

test('fonte legível', () => {
  assert.equal(C.fonteLegivel('Yahoo Finance · HYPE32196-USD'), 'Yahoo Finance (HYPE32196-USD)');
  assert.equal(C.fonteLegivel('Binance · XMR/USDT'), 'Binance (XMR/USDT)');
});

test('a série começa depois da pré-história: buraco longo ou salto de mais de 20 vezes', async () => {
  const { semPreHistoria } = await import('../scripts/historico-cripto.mjs');
  const s = { d: ['2023-07-01', '2023-07-02', '2023-07-20', '2023-07-21', '2023-07-22'], c: [0.01, 0.011, 2.3, 2.4, 2.2], o: [1, 2, 3, 4, 5], preco: 2.2 };
  const r = semPreHistoria(s);
  assert.deepEqual(r.d, ['2023-07-20', '2023-07-21', '2023-07-22']);
  assert.deepEqual(r.o, [3, 4, 5]);
  assert.equal(r.preco, 2.2);
  const salto = semPreHistoria({ d: ['2025-12-09', '2025-12-10', '2025-12-11'], c: [0.000004, 0.043, 0.04] });
  assert.deepEqual(salto.d, ['2025-12-10', '2025-12-11']);
  const normal = { d: ['2026-01-01', '2026-01-02'], c: [10, 14] };
  assert.equal(semPreHistoria(normal), normal);
});
