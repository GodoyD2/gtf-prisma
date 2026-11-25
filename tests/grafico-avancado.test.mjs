// Gráfico avançado da página da ação: as contas da página (research/grafico-avancado.js, que entra só pelo
// efeito e deixa tudo em globalThis.PrismaGraficoAvancado) e as do gerador das velas (scripts/historico-velas.mjs).
// Dado fictício e nenhuma chamada à rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { arredondar, lerLinha, velaDoDia } from '../scripts/historico-velas.mjs';
import '../research/grafico-avancado.js';

const GA = globalThis.PrismaGraficoAvancado;
const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} devia ser ${b}`);

test('médias: simples e exponencial começando pela simples dos n primeiros', () => {
  assert.deepEqual(GA.sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  assert.deepEqual(GA.ema([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  // Nulos no começo (o sinal do MACD) não entram na semente.
  assert.deepEqual(GA.ema([null, null, 2, 4, 6], 2), [null, null, null, 3, 5]);
});

test('IFR de Wilder: o exemplo clássico (70,53 no 15º fechamento e a sequência da tabela)', () => {
  const c = [44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.6140, 46.2820, 46.2820, 46.0028, 46.0328, 46.4116, 46.2222, 45.6439];
  const r = GA.rsi(c, 14);
  assert.equal(r[13], null);
  [70.53, 66.32, 66.55, 69.41, 66.36, 57.97].forEach((x, k) => perto(r[14 + k], x, 0.005));
  assert.equal(GA.rsi([1, 2, 3, 4, 5, 6], 3)[5], 100, 'só alta: 100');
});

test('Bollinger e MACD de uma série parada: bandas no preço, MACD zero', () => {
  const c = new Array(40).fill(10);
  const bb = GA.bollinger(c, 20, 2);
  assert.equal(bb.m[19], 10); assert.equal(bb.sup[19], 10); assert.equal(bb.inf[19], 10); assert.equal(bb.m[18], null);
  const m = GA.macd(c);
  assert.equal(m.linha[25], 0); assert.equal(m.linha[24], null);
  assert.equal(m.sinal[33], 0); assert.equal(m.hist[33], 0); assert.equal(m.sinal[32], null);
});

test('semana começa na segunda; vela semanal e mensal com abertura, máxima, mínima, fechamento e volume', () => {
  assert.equal(GA.inicioDaSemana('2026-11-19'), '2026-11-16'); // quinta
  assert.equal(GA.inicioDaSemana('2026-11-16'), '2026-11-16');
  assert.equal(GA.inicioDaSemana('2026-11-22'), '2026-11-16'); // domingo fica na semana que começou na segunda
  const v = {
    d: ['2026-10-29', '2026-10-30', '2026-11-03', '2026-11-04', '2026-11-10'],
    o: [10, 11, 12, 13, 14], h: [11, 13, 12.5, 16, 15], l: [9, 10, 11, 12, 13], c: [11, 12, 12, 15, 14], v: [100, 200, 300, 400, 500],
  };
  const s = GA.agregar(v, 'S');
  assert.deepEqual(s.map((x) => x.time), ['2026-10-29', '2026-11-03', '2026-11-10'], 'a vela leva a data do primeiro pregão da semana');
  assert.deepEqual(s[0], { time: '2026-10-29', open: 10, high: 13, low: 9, close: 12, v: 300 });
  assert.deepEqual(s[1], { time: '2026-11-03', open: 12, high: 16, low: 11, close: 15, v: 700 });
  const m = GA.agregar(v, 'M');
  assert.deepEqual(m.map((x) => [x.time, x.open, x.high, x.low, x.close, x.v]), [['2026-10-29', 10, 13, 9, 12, 300], ['2026-11-03', 12, 16, 11, 14, 1200]]);
  assert.equal(GA.agregar(v, 'D').length, 5);
});

test('arquivo de velas no calendário: dia sem negócio sai, máxima e mínima cobrem abertura e fechamento', () => {
  const datas = ['2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18'];
  const arq = { t: 'TEST3', i: 1, o: [10, null, 11, 12.5], h: [10.5, null, 11.2, 12], l: [9.8, null, 10.9, 12.2], c: [10.2, null, 11.1, 12.4], v: [1000, null, 2000, null] };
  const v = GA.velasDoArquivo(arq, datas);
  assert.deepEqual(v.d, ['2026-11-13', '2026-11-17', '2026-11-18']);
  assert.deepEqual(v.h, [10.5, 11.2, 12.5], 'máxima nunca abaixo da abertura');
  assert.deepEqual(v.l, [9.8, 10.9, 12.2]);
  assert.deepEqual(v.v, [1000, 2000, null]);
  assert.equal(v.soFechamento, false);
  assert.equal(GA.velasDoArquivo(null, datas), null, 'sem arquivo: o site cai no fechamento');
  assert.equal(GA.velasDoArquivo({ i: 0, c: [null, null] }, datas), null);
  const f = GA.fechamentoDoArquivo({ i: 0, c: [9, null, 10, 0, 11] }, datas, '2026-11-13');
  assert.deepEqual(f.d, ['2026-11-16', '2026-11-18']);
  assert.deepEqual([f.o, f.h, f.l, f.c], [[10, 11], [10, 11], [10, 11], [10, 11]]);
  assert.equal(f.soFechamento, true); assert.equal(f.v, null);
});

/** Uma linha de cotação do COTAHIST (layout da B3, 245 posições), com dado fictício. */
function linhaCotahist({ data, cod, o, h, l, m, c, vf, fat = 1 }) {
  const n = (x, tam) => String(Math.round(x)).padStart(tam, '0');
  const p = (x) => n(x * 100, 13);
  return ['01', data.replace(/-/g, ''), '02', cod.padEnd(12, ' '), '010', 'EMPRESA TESTE'.padEnd(12).slice(0, 12), 'PN N2'.padEnd(10), '   ', 'R$  ',
    p(o), p(h), p(l), p(m), p(c), p(c), p(c), n(100, 5), n(0, 18), n(vf * 100, 18), n(0, 13), '0', '99991231', n(fat, 7), n(0, 13), 'BRTESTACNPR1', '123'].join('');
}

test('linha do COTAHIST: preço por ação divide pelo fator de cotação (lote de mil em 2000)', () => {
  const l = linhaCotahist({ data: '2026-11-19', cod: 'TEST4', o: 10.5, h: 11, l: 10, m: 10.6, c: 10.8, vf: 1234567.89 });
  assert.equal(l.length, 245);
  const x = lerLinha(l);
  assert.deepEqual([x.data, x.cod, x.mercado, x.o, x.h, x.l, x.m, x.c, x.vf], ['2026-11-19', 'TEST4', '010', 10.5, 11, 10, 10.6, 10.8, 1234567.89]);
  const lote = lerLinha(linhaCotahist({ data: '2000-03-01', cod: 'TEST4', o: 50, h: 52, l: 49, m: 51, c: 51.5, vf: 1000, fat: 1000 }));
  perto(lote.c, 0.0515); perto(lote.o, 0.05);
});

test('vela do dia: fechamento que bate com o bruto do site, fator do ajuste e relação de troca do antecessor', () => {
  // Desdobramento de 2 para 1 depois do dia: ajustado é a metade do bruto; o volume em ações dobra.
  const hoje = { atual: true, mult: 1, o: 20, h: 22, l: 19, m: 21, c: 21, vf: 2100 };
  const v = velaDoDia([hoje], { b: 21, c: 10.5 });
  assert.deepEqual([v.o, v.h, v.l, v.c, v.v, v.antecessor], [10, 11, 9.5, 10.5, 200, false]);
  // Antecessor com troca de 1 para 5 (AMBV4 virou ABEV3): o preço velho entra multiplicado por 0,2.
  const velho = { atual: false, mult: 0.2, o: 100, h: 110, l: 95, m: 105, c: 105, vf: 10500 };
  const a = velaDoDia([velho], { b: 21, c: 21 });
  assert.deepEqual([a.o, a.h, a.l, a.c, a.v, a.antecessor], [20, 22, 19, 21, 500, true]);
  // Nenhuma linha bate com o bruto (0,5%): sem vela, para não desenhar preço errado.
  assert.equal(velaDoDia([{ ...hoje, c: 22 }], { b: 21, c: 21 }), null);
  // Dois códigos no mesmo dia: vale o de hoje, que bate.
  const dois = velaDoDia([velho, { ...hoje, c: 21.05 }], { b: 21.05, c: 21.05 });
  assert.equal(dois.antecessor, false);
  // Abertura zerada no arquivo (acontece) vira o fechamento, e a máxima e a mínima cobrem os dois.
  const semAbertura = velaDoDia([{ ...hoje, o: 0, h: 20.9, l: 21.2 }], { b: 21, c: 21 });
  assert.deepEqual([semAbertura.o, semAbertura.h, semAbertura.l], [21, 21, 21]);
});

test('arredondamento: duas casas de 1 real para cima, quatro abaixo (preço ajustado antigo)', () => {
  assert.equal(arredondar(12.3456), 12.35);
  assert.equal(arredondar(0.012345), 0.0123);
  assert.equal(arredondar(1), 1);
});

test('desenhos: distância ao segmento e a parte sob o ponto (ponta, linha, horizontal, nível do Fibonacci)', () => {
  perto(GA.distanciaAoSegmento(5, 5, 0, 0, 10, 0), 5);
  perto(GA.distanciaAoSegmento(-3, 4, 0, 0, 10, 0), 5, 1e-9); // antes da ponta: mede até ela
  const linha = { tipo: 'tendencia', a: { x: 0, y: 0 }, b: { x: 100, y: 100 }, niveis: [] };
  assert.equal(GA.parteNoPonto(linha, 2, 1, 7)?.parte, 'a');
  assert.equal(GA.parteNoPonto(linha, 99, 101, 7)?.parte, 'b');
  assert.equal(GA.parteNoPonto(linha, 50, 54, 7)?.parte, 'corpo');
  assert.equal(GA.parteNoPonto(linha, 50, 70, 7), null);
  assert.equal(GA.parteNoPonto({ tipo: 'horizontal', y: 40 }, 999, 45, 7)?.parte, 'corpo');
  assert.equal(GA.parteNoPonto({ tipo: 'horizontal', y: 40 }, 0, 50, 7), null);
  const fibo = { tipo: 'fibo', a: { x: 10, y: 10 }, b: { x: 20, y: 90 }, niveis: [10, 30, 50, 90] };
  assert.equal(GA.parteNoPonto(fibo, 300, 31, 7)?.parte, 'corpo', 'o nível longe da diagonal também pega');
  assert.equal(GA.parteNoPonto(null, 0, 0, 7), null);
});

test('opções no gráfico: o vencimento com mais contratos em aberto e o em aberto de cada strike (vindo do modo Pro)', () => {
  // Grade fictícia no formato de historico/derivados/<papel>.json (colunas e uma linha por série).
  const o = {
    colunas: ['serie', 'tipo', 'strike', 'emAberto'],
    venc: [
      { d: '2026-12-18', series: [['XC10', 'C', 10, 300], ['XP10', 'P', 10, 50], ['XC12', 'C', 12, 100], ['XP12', 'P', 12, 900], ['XC12B', 'C', 12, 20], ['XP14', 'P', 14, null]] },
      { d: '2027-01-15', series: [['YC10', 'C', 10, 200], ['YP11', 'P', 11, 100]] },
    ],
  };
  assert.equal(GA.vencPrincipal(o).d, '2026-12-18', '1.370 contratos contra 300');
  const L = GA.porStrike(o, GA.vencPrincipal(o));
  assert.deepEqual(L.map((r) => [r.strike, r.C, r.P]), [[10, 300, 50], [12, 120, 900], [14, 0, 0]], 'strike em ordem, duas séries no mesmo strike somadas, em aberto vazio vale zero');
  assert.deepEqual(GA.perfilDeOpcoes(o), { venc: '2026-12-18', linhas: L });
  assert.equal(GA.perfilDeOpcoes({ colunas: o.colunas, venc: [] }), null);
  assert.equal(GA.perfilDeOpcoes(null), null);
});

test('ATR de Wilder: amplitude verdadeira com o fechamento anterior, semente simples e passo (n − 1)/n', () => {
  const h = [10, 11, 12, 11]; const l = [9, 10, 10.5, 9]; const c = [9.5, 10.8, 11, 9.5];
  // TR: 1; max(1, 1,5, 0,5) = 1,5; max(1,5, 1,2, 0,3) = 1,5; max(2, 0, 2) = 2
  const a = GA.atr(h, l, c, 3);
  assert.equal(a[1], null);
  perto(a[2], (1 + 1.5 + 1.5) / 3);
  perto(a[3], (a[2] * 2 + 2) / 3);
});

test('Estocástico lento: %K suavizado e %D; papel parado dá 50', () => {
  const h = [5, 6, 7, 8, 9, 10]; const l = [1, 2, 3, 4, 5, 6]; const c = [3, 4, 7, 8, 5, 6];
  const e = GA.estocastico(h, l, c, 3, 1, 2);
  // i=2: máx 7, mín 1 → (7−1)/6 = 100; i=3: máx 8, mín 2 → 100; i=4: máx 9, mín 3 → (5−3)/6 = 33,33
  perto(e.k[2], 100); perto(e.k[3], 100); perto(e.k[4], 100 / 3);
  assert.equal(e.d[2], null); perto(e.d[3], 100); perto(e.d[4], (100 + 100 / 3) / 2);
  const p = GA.estocastico([2, 2, 2], [2, 2, 2], [2, 2, 2], 3, 1, 1);
  assert.equal(p.k[2], 50);
});

test('OBV: soma no dia de alta, subtrai no de baixa; sem volume fica nulo', () => {
  assert.deepEqual(GA.obv([10, 11, 11, 9, 12], [100, 50, 40, 30, null]), [0, 50, 50, 20, 20]);
  assert.deepEqual(GA.obv([1, 2], [null, null]), [null, null]);
});

test('VWAP: zera a cada pregão, a primeira vela é o preço típico, vela sem volume não pesa', () => {
  const dia1 = Date.UTC(2026, 10, 23, 10) / 1000; const dia2 = Date.UTC(2026, 10, 24, 10) / 1000;
  const b = [
    { time: dia1, high: 12, low: 9, close: 12, v: 100 }, // típico 11
    { time: dia1 + 300, high: 14, low: 11, close: 14, v: 300 }, // típico 13
    { time: dia1 + 600, high: 20, low: 20, close: 20, v: null }, // leilão sem volume
    { time: dia2, high: 6, low: 3, close: 3, v: 10 }, // típico 4, dia novo
  ];
  const w = GA.vwap(b, GA.diaDoTempo);
  perto(w[0], 11); perto(w[1], (11 * 100 + 13 * 300) / 400); perto(w[2], w[1]); perto(w[3], 4);
});

test('indicadores configuráveis: escolhas antigas viram lista, instância lida é conferida, busca sem acento', () => {
  const l = GA.listaDasEscolhas(undefined, { mme9: true, mms200: true, rsi: true, macd: false });
  assert.deepEqual(l.map(GA.rotuloDaInstancia), ['MME 9', 'MMS 200', 'IFR 14']);
  // Uma segunda média exponencial pega o próximo período e uma cor ainda livre.
  const nova = GA.instanciaNova('mme', l);
  assert.equal(nova.p.n, 21);
  assert.ok(!l.some((x) => x.cor === nova.cor));
  const v = GA.instanciaValida({ tipo: 'ifr', p: { n: 9999, sup: 75, inf: 25 }, cor: '#ff0000', esp: 9, fonte: 'h' });
  assert.deepEqual([v.p.n, v.p.sup, v.p.inf, v.cor, v.esp, v.fonte], [14, 75, 25, '--e1', 1, 'h']);
  assert.equal(GA.instanciaValida({ tipo: 'nada' }), null);
  assert.equal(GA.rotuloDaInstancia({ tipo: 'bb', p: { n: 20, k: 2.5 }, fonte: 'l' }), 'Bollinger 20 2,5 mín.');
  assert.deepEqual(GA.tiposDaBusca('estocastico'), ['esto']);
  assert.deepEqual(GA.tiposDaBusca('RSI'), ['ifr']);
  assert.ok(GA.tiposDaBusca('média').includes('mme') && GA.tiposDaBusca('média').includes('mms'));
});

test('velas de 15 min, 30 min e 4 h a partir das de 5 min e de 1 h, sem cruzar o pregão', () => {
  const t0 = Date.UTC(2026, 10, 24, 10) / 1000;
  const cinco = Array.from({ length: 12 }, (_, i) => ({ time: t0 + i * 300, open: i, high: i + 1, low: i - 1, close: i + 0.5, v: 10 }));
  const q = GA.agregarIntra(cinco, 15);
  assert.equal(q.length, 4);
  assert.deepEqual(q[0], { time: t0, open: 0, high: 3, low: -1, close: 2.5, v: 30 });
  assert.equal(q[1].time, t0 + 900);
  assert.equal(GA.agregarIntra(cinco, 30).length, 2);
  // 4 h: de quatro em quatro velas de 1 h dentro do mesmo dia; o dia seguinte recomeça.
  const hora = [];
  for (let d = 0; d < 2; d++) for (let i = 0; i < 7; i++) hora.push({ time: t0 + d * 86400 + i * 3600, open: i, high: i + 1, low: i - 1, close: i, v: null });
  const h4 = GA.agregarIntra(hora, 240);
  assert.equal(h4.length, 4);
  assert.deepEqual([h4[0].open, h4[0].close, h4[1].open, h4[1].close], [0, 3, 4, 6]);
  assert.equal(h4[2].time, t0 + 86400);
  assert.equal(h4[0].v, null);
});

test('comparar: série alinhada às velas e levada à escala do papel na base', () => {
  const sem = ['2026-01-05', '2026-01-12', '2026-01-19'].map((time) => ({ time }));
  const al = GA.alinharComparacao(sem, { d: ['2026-01-06', '2026-01-09', '2026-01-13', '2026-01-20'], c: [10, 11, 12, 13] });
  assert.deepEqual(al, [11, 12, 13]); // o último valor de cada semana
  assert.deepEqual(GA.alinharComparacao(sem, { d: ['2026-01-14'], c: [5] }), [null, 5, 5]); // antes da série, nulo
  const b = GA.baseDaComparacao([100, 110, 121], [null, 50, 55], 0);
  assert.equal(b.i, 1); assert.equal(b.base, 110);
  perto(b.escala[1], 110); perto(b.escala[2], 121); // +10% nos dois a partir da base
  assert.equal(b.escala[0], null);
  assert.equal(GA.baseDaComparacao([1, 2], [null, null]), null);
});
