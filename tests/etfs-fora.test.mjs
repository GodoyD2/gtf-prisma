// ETFs de fora: as contas do gerador (scripts/etfs-fora.mjs: BDRs de ETF e ETFs americanos) e as da página que tratam
// deles (research/etf.js, em globalThis.PrismaEtf). Dado fictício, no formato das fontes (filtro e velas do Yahoo,
// cotação da CNBC), e nenhuma chamada à rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chaveDeEtf, mediana, ligacaoPelaParidade, saltoSemEvento, menosMeses, resumoDasVelas, enxutoDoYahoo, escolherEua, listaDaCotacao } from '../scripts/etfs-fora.mjs';
import '../research/etf.js';

const E = globalThis.PrismaEtf;
const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} contra ${b}`);

test('nome do ETF: o da B3 casa com o do Yahoo sem as palavras genéricas, e nome parecido não casa', () => {
  assert.equal(chaveDeEtf('ISHARES BITCOIN TRUST'), chaveDeEtf('iShares Bitcoin Trust ETF'));
  assert.equal(chaveDeEtf('ISHARES 20 YEAR TREASURY BOND ETF'), chaveDeEtf('iShares 20+ Year Treasury Bond ETF'));
  assert.equal(chaveDeEtf('ISHARES US TREASURY BOND ETF'), chaveDeEtf('iShares U.S. Treasury Bond ETF'));
  assert.equal(chaveDeEtf('GLOBAL X ROBOTICS & ARTIFICIAL INTELLIGENCE ETF'), chaveDeEtf('Global X Robotics & Artificial Intelligence ETF'));
  assert.notEqual(chaveDeEtf('ISHARES GOLD TRUST'), chaveDeEtf('SPDR Gold Shares'));
  assert.notEqual(chaveDeEtf('ISHARES CORE S&P 500 ETF'), chaveDeEtf('iShares S&P 500 Growth ETF'));
});

test('ligação BDR -> ETF lá fora: razão estável confirma; razão que anda, ou poucos pregões, não', () => {
  const dias = Array.from({ length: 70 }, (_, k) => new Date(Date.UTC(2026, 7, 1) + k * 864e5).toISOString().slice(0, 10));
  const ptax = new Map(dias.map((d, k) => [d, 5.4 + 0.01 * Math.sin(k)]));
  const eua = new Map(dias.map((d, k) => [d, 700 + 3 * k]));
  // O mesmo ativo: 40 BDRs por cota, com um ruído de meio por cento.
  const bdr = new Map(dias.map((d, k) => [d, ((700 + 3 * k) * ptax.get(d)) / 40 * (1 + 0.005 * Math.cos(k))]));
  const ok = ligacaoPelaParidade(bdr, eua, ptax);
  assert.equal(ok.ok, true); perto(ok.razao, 40, 0.5); assert.equal(ok.n, 60);
  // Outro ETF: a cotação daqui não acompanha a de lá.
  const outro = new Map(dias.map((d, k) => [d, 100 + 0.1 * k]));
  const nao = ligacaoPelaParidade(outro, eua, ptax);
  assert.equal(nao.ok, false); assert.match(nao.motivo, /razão instável/);
  // Pregão sem PTAX ou sem preço de um lado não conta; com menos de 20 em comum, não confirma.
  const pouco = ligacaoPelaParidade(new Map(dias.slice(0, 15).map((d) => [d, bdr.get(d)])), eua, ptax);
  assert.equal(pouco.ok, false); assert.match(pouco.motivo, /15 pregões/);
  assert.equal(mediana([3, 1, 2]), 2); assert.equal(mediana([4, 1, 2, 3]), 2.5); assert.equal(mediana([]), null);
});

test('salto de preço sem evento: um pregão que move mais de 35% a série ajustada', () => {
  assert.deepEqual(saltoSemEvento([10, 10.2, 10.1, 30.3, 30], ['a', 'b', 'c', 'd', 'e']), { d: 'd', v: 2 });
  assert.equal(saltoSemEvento([10, 10.2, 12, 11.5], ['a', 'b', 'c', 'd']), null);
});

test('resumo das velas: retornos pela régua do site, 52 semanas e volatilidade', () => {
  assert.equal(menosMeses('2026-03-31', 1), '2026-02-28');
  assert.equal(menosMeses('2026-11-23', 12), '2025-11-23');
  const dias = [];
  let d = Date.UTC(2024, 0, 2); let c = 100;
  while (d <= Date.UTC(2026, 10, 23)) {
    const iso = new Date(d).toISOString().slice(0, 10);
    const sem = new Date(d).getUTCDay();
    if (sem !== 0 && sem !== 6) { c *= 1.001; dias.push({ d: iso, o: c, h: c * 1.01, l: c * 0.99, c }); }
    d += 864e5;
  }
  const r = resumoDasVelas(dias);
  assert.equal(r.dataPreco, '2026-11-23');
  perto(r.ret.d1, 0.001, 1e-6);
  // 12 meses: do último pregão até 23/11/2025 (domingo: vale sexta, 21/11/2025).
  const k = dias.findLastIndex((x) => x.d <= '2025-11-23');
  perto(r.ret.a1, dias.at(-1).c / dias[k].c - 1, 1e-6);
  assert.equal(r.ret.a5, null);
  assert.ok(r.risco.max52 > r.risco.min52);
  assert.ok(r.risco.vol1a < 0.01);
  assert.equal(resumoDasVelas([{ d: '2026-01-02', c: 1 }]), null);
});

test('filtro do Yahoo: taxa e yield em fração, e a lista dos maiores com os ETFs dos BDRs no fim', () => {
  const q = { symbol: 'QQQ', longName: 'Invesco QQQ Trust', fullExchangeName: 'NasdaqGM', netAssets: 4.6e11, netExpenseRatio: 0.18, yieldTTM: 0.45, averageDailyVolume3Month: 4e7, firstTradeDateMilliseconds: Date.UTC(1999, 2, 10, 14, 30) };
  assert.deepEqual(enxutoDoYahoo(q), { t: 'QQQ', n: 'Invesco QQQ Trust', bolsa: 'NasdaqGM', aum: 4.6e11, taxa: 0.0018, yield: 0.0045, volume: 4e7, desde: '1999-03-10' });
  assert.equal(enxutoDoYahoo({ symbol: 'X' }).taxa, null);
  const lista = [{ t: 'VTI' }, { t: 'VOO' }, { t: 'IVV' }, { t: 'EWZ' }];
  assert.deepEqual(escolherEua(lista, 2, [{ t: 'IVV', n: 'IVV' }, { t: 'VOO', n: 'VOO' }, { t: 'COPX', n: 'Global X Copper Miners' }]).map((x) => `${x.t}:${x.maiores}`), ['VTI:true', 'VOO:true', 'IVV:false', 'COPX:false']);
});

test('lista pela cotação: números de hoje na ordem do patrimônio; lote que não veio fica como estava', () => {
  const guardada = { em: '2026-11-23T20:00:00.000Z', total: 4100, etfs: [
    { t: 'AAA', n: 'Fundo A', aum: 30e9, taxa: 0.0009, yield: 0.012 }, { t: 'BBB', n: 'Fundo B', aum: 20e9, taxa: 0.0003, yield: 0.011 },
    { t: 'CCC', n: 'Fundo C', aum: 10e9, taxa: 0.002, yield: 0 }, { t: 'DDD', n: 'Fundo D', aum: 5e9, taxa: 0.0005, yield: 0.02 },
    { t: 'EEE', n: 'Fundo E', aum: 4e9, taxa: 0.0004, yield: 0.03 },
  ] };
  const q = (symbol, netAssets, extra = {}) => ({ symbol, quoteType: 'ETF', currency: 'USD', longName: `Fundo ${symbol[0]}`, netAssets, netExpenseRatio: 0.03, dividendYield: 1.5, ...extra });
  const lotes = [
    // BBB passou o AAA; CCC sumiu (saiu da bolsa); o AAA veio sem patrimônio e fica com o guardado.
    { tickers: ['AAA', 'BBB', 'CCC'], quotes: [q('AAA', undefined), q('BBB', 40e9), { symbol: 'XXX', quoteType: 'EQUITY', currency: 'USD' }] },
    { tickers: ['DDD', 'EEE'], quotes: null }, // não veio: os dois como estavam
  ];
  const l = listaDaCotacao(guardada, lotes, '2026-11-24T21:00:00.000Z');
  assert.deepEqual(l.etfs.map((x) => x.t), ['BBB', 'AAA', 'DDD', 'EEE']);
  assert.equal(l.etfs[0].aum, 40e9); perto(l.etfs[0].taxa, 0.0003); perto(l.etfs[0].yield, 0.015);
  assert.equal(l.etfs[1].aum, 30e9); // vazio hoje: o guardado
  assert.equal(l.etfs[2].taxa, 0.0005); // lote que não veio
  assert.equal(l.em, '2026-11-24T21:00:00.000Z'); assert.equal(l.filtroEm, guardada.em); assert.equal(l.total, 4100);
  // Lote que voltou com menos da metade é resposta pela metade, não ETF fechando: fica como estava.
  const meia = listaDaCotacao(guardada, [{ tickers: ['AAA', 'BBB', 'CCC'], quotes: [q('BBB', 40e9)] }, { tickers: ['DDD', 'EEE'], quotes: [q('DDD', 6e9), q('EEE', 1e9)] }]);
  assert.deepEqual(meia.etfs.map((x) => x.t), ['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
  assert.equal(meia.etfs[1].aum, 20e9);
  assert.equal(meia.filtroEm, guardada.em); // a data do filtro passa adiante
  assert.equal(listaDaCotacao({ ...guardada, filtroEm: '2026-11-20T20:00:00.000Z' }, []).filtroEm, '2026-11-20T20:00:00.000Z');
});

test('página: as duas listas viram uma, com os grupos certos, e sem a de fora fica a da B3', () => {
  const l = { etfs: [{ t: 'BOVA11', g: 'rv' }], fora: { IBIT39: 'BDR de ETF lá fora (a B3 lista como BDR)' }, regra: 'x' };
  const f = { bdrs: [{ t: 'BIVB39', us: 'IVV' }], etfs: [{ t: 'IVV', bdr: 'BIVB39' }], fora: { SIVR39: 'giro abaixo de R$ 200 mil por dia' }, regraEua: 'Os 60 maiores', regraBdrs: 'BDRs de ETF' };
  const j = E.juntar(l, f);
  assert.deepEqual(j.etfs.map((e) => `${e.t}:${e.g}`), ['BOVA11:rv', 'BIVB39:bdr', 'IVV:eua']);
  assert.equal(j.fora.SIVR39, 'giro abaixo de R$ 200 mil por dia');
  assert.equal(j.foraInfo.regraEua, 'Os 60 maiores');
  assert.deepEqual(E.juntar(l, null).etfs.map((e) => e.t), ['BOVA11']);
  assert.deepEqual(E.juntar(null, f).etfs.map((e) => e.t), ['BIVB39', 'IVV']);
  assert.equal(E.juntar(null, null), null);
  // "Na B3" junta os três grupos daqui; EUA fica só.
  assert.deepEqual(E.filtrar(j.etfs, 'b3', '').map((e) => e.t), ['BOVA11', 'BIVB39']);
  assert.deepEqual(E.filtrar(j.etfs, 'eua', '').map((e) => e.t), ['IVV']);
});

test('página: velas dos EUA decodificadas, e a cotação da CNBC só depois do último pregão e a 1% dele', () => {
  const v = E.serieDasVelas({ d0: '2026-11-19', dd: [0, 1, 3, 1], o: [10, 11, 12, 13], h: [10.5, 11.5, 12.5, 13.5], l: [9.5, 10.5, 11.5, 12.5], c: [10, 11, 12, 13], v: [1, 2, 3, 4] });
  assert.deepEqual(v.d, ['2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24']);
  assert.deepEqual(v.c, [10, 11, 12, 13]);
  assert.equal(E.serieDasVelas({ d0: 'x', dd: [], c: [] }), null);
  // [último, variação] da CNBC, a hora de lá: pregão de 24/11, fechamento anterior 13 (o último das velas é o de 23/11).
  const ok = E.vivaDaCnbc([13.13, 0.01], '2026-11-24T13:05:00.000-0500', 13, '2026-11-23', '15h05');
  assert.deepEqual([ok.d, ok.preco, ok.d1, ok.hora], ['2026-11-24', 13.13, 0.01, '15h05']);
  // A cotação do mesmo pregão do último das velas (fim de semana, antes da abertura) não entra.
  assert.equal(E.vivaDaCnbc([13, 0.02], '2026-11-23T16:00:00.000-0500', 13, '2026-11-23'), null);
  // Fechamento anterior longe do nosso (desdobramento que as velas ainda não têm): não entra.
  assert.equal(E.vivaDaCnbc([6.6, 0.01], '2026-11-24T13:05:00.000-0500', 13, '2026-11-23'), null);
  assert.equal(E.vivaDaCnbc(null, '2026-11-24T13:05:00.000-0500', 13, '2026-11-23'), null);
});

test('página: o logo é o do código nos daqui e o da marca nos americanos', () => {
  assert.equal(E.marcaEua('iShares Core S&P 500 ETF'), 'ishares');
  assert.equal(E.marcaEua('State Street SPDR S&P 500 ETF Trust'), 'spdr');
  assert.equal(E.marcaEua('SPDR Gold Shares'), 'spdr');
  assert.equal(E.marcaEua('DFA U.S. Core Equity 2 Portfolio-ETF Class Shares'), 'dimensional');
  assert.equal(E.marcaEua('JPMorgan Equity Premium Income ETF'), null);
  assert.equal(E.logoDe({ t: 'BOVA11', g: 'rv' }), '/research/logos/etf/BOVA11.svg');
  assert.equal(E.logoDe({ t: 'BIVB39', g: 'bdr' }), '/research/logos/etf/BIVB39.svg');
  assert.equal(E.logoDe({ t: 'VOO', g: 'eua', n: 'Vanguard S&P 500 ETF' }), '/research/logos/etf/marca-vanguard.svg');
  assert.equal(E.logoDe({ t: 'JEPI', g: 'eua', n: 'JPMorgan Equity Premium Income ETF' }), null);
});

test('página: dinheiro na moeda do grupo, paridade, yield e a busca entre os quatro grupos', () => {
  assert.equal(E.usd(725.49), 'US$ 725,49');
  assert.equal(E.usdGrande(8.7e11), 'US$ 870,0 bi');
  assert.equal(E.usdGrande(1.736e12), 'US$ 1,74 tri');
  assert.equal(E.paridadeTxt(39.8782), '40');
  assert.equal(E.paridadeTxt(39.4631), '39,5');
  assert.equal(E.paridadeTxt(null), null);
  assert.equal(E.yieldDe({ g: 'eua', yield: 0.0111 }), 0.0111);
  assert.equal(E.yieldDe({ g: 'bdr', preco: 100, rend: { n12m: 4, soma12m: 0.75 } }), 0.0075);
  const etfs = [
    { t: 'IVVB11', g: 'rv', n: 'iShares S&P 500', liq: 1e8 },
    { t: 'BIVB39', g: 'bdr', n: 'iShares Core S&P 500 ETF', liq: 3e6 },
    { t: 'IVV', g: 'eua', n: 'iShares Core S&P 500 ETF', aum: 8.7e11 },
    { t: 'VOO', g: 'eua', n: 'Vanguard S&P 500 ETF', aum: 1.7e12 },
  ];
  // "ivv": o americano é o código inteiro e vem primeiro, com o grupo na frente das ações.
  assert.deepEqual(E.achar('ivv', 6, etfs).map((x) => [x.t, x.exata]), [['IVV', true], ['IVVB11', false]]);
  // Pelo nome: na B3 pelo giro, os americanos pelo patrimônio, depois.
  assert.deepEqual(E.achar('s&p 500', 6, etfs).map((x) => x.t), ['IVVB11', 'BIVB39', 'VOO', 'IVV']);
  // A ordem pela coluna de patrimônio usa o do Yahoo nos americanos.
  assert.deepEqual(E.ordenar(etfs.filter((e) => e.g === 'eua'), 'pl', -1).map((e) => e.t), ['VOO', 'IVV']);
});
