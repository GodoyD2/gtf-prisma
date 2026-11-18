// Ranking das empresas comparadas e destaque de cada linha da tabela do comparador do site
// (research/comparar-ranking.js). O arquivo não tem export: carrega como script comum no site e aqui entra
// só pelo efeito, deixando as funções em globalThis.PrismaRanking.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../research/comparar-ranking.js';

const { filaDaLinha, melhoresDaLinha, rankingDasComparadas } = globalThis.PrismaRanking;
const fin = Number.isFinite;

// As linhas da tabela que importam para a conta, no formato do GRUPOS_CMP do research/app.js (sem os
// formatadores). Mudou a regra de uma linha lá (dir, pos, naFin, fim, rank), muda aqui.
const GRUPOS = [
  { nome: 'Cotação', rank: true, linhas: [
    { rot: 'Preço', v: (e) => e.preco },
    { rot: 'No ano', dir: 1, v: (e) => e.ytd },
    { rot: '12 meses', dir: 1, v: (e) => e.a1 },
    { rot: '12 meses com proventos', dir: 1, v: (e) => e.a1T },
  ] },
  { nome: 'Recomendação da equipe', pro: true, linhas: [{ rot: 'Potencial até o alvo', dir: 1, v: (e) => e.potencial }] },
  { nome: 'Sistema de valor', pro: true, linhas: [{ rot: 'Contra a mediana de 5 anos', dir: -1, v: (e) => e.contraMediana }] },
  { nome: 'Múltiplos', rank: true, linhas: [
    { rot: 'P/L', dir: -1, pos: true, v: (e) => e.pl, fim: (e) => fin(e.lucro12m) && e.lucro12m <= 0 },
    { rot: 'P/VP', dir: -1, pos: true, v: (e) => e.pvp, fim: (e) => fin(e.vpa) && e.vpa <= 0 },
    { rot: 'EV/EBITDA', dir: -1, pos: true, naFin: true, v: (e) => e.evEbitda, fim: (e) => fin(e.ebitda12m) && e.ebitda12m <= 0 },
    { rot: 'Dividend yield 12 meses', dir: 1, v: (e) => e.dy },
  ] },
  { nome: 'Rentabilidade', rank: true, linhas: [
    { rot: 'ROE', dir: 1, v: (e) => e.roe },
    { rot: 'ROIC', dir: 1, naFin: true, v: (e) => e.roic },
    { rot: 'Margem EBITDA', dir: 1, naFin: true, v: (e) => e.mEbitda },
    { rot: 'Margem líquida', dir: 1, v: (e) => e.mLiq },
  ] },
  { nome: 'Dívida e crescimento', rank: true, linhas: [
    { rot: 'Dívida líquida/EBITDA', dir: -1, naFin: true, v: (e) => e.dle },
    { rot: 'Liquidez corrente', dir: 1, naFin: true, v: (e) => e.liqCorrente },
    { rot: 'Receita: crescimento ao ano em 5 anos', dir: 1, v: (e) => e.cagrR5 },
    { rot: 'Lucro: crescimento ao ano em 5 anos', dir: 1, v: (e) => e.cagrL5 },
  ] },
  { nome: 'Risco', rank: true, linhas: [
    { rot: 'Volatilidade 1 ano', dir: -1, v: (e) => e.vol1a },
    { rot: 'Beta 1 ano', v: (e) => e.beta1a },
  ] },
  { nome: 'Prisma, percentil no mercado', linhas: [{ rot: 'Valor', dir: 1, v: (e) => e.fatValor }] },
];
const linha = (rot) => GRUPOS.flatMap((g) => g.linhas).find((l) => l.rot === rot);

// Números do pacote do site de 18/11/2026 (research/dados.js), como estavam na tela do dono.
const CMIN3 = { t: 'CMIN3', fin: false, preco: 5.17, ytd: -0.0513761, a1: -0.0913884, a1T: -0.0520741, pl: 19.92, pvp: 3.83, evEbitda: 7.28, dy: 0.0462, roe: 0.1924, roic: 0.0678, mEbitda: 0.2472, mLiq: 0.0822, dle: 0.66, liqCorrente: 0.84, cagrR5: 0.055, cagrL5: -0.1636, vol1a: 0.4624, beta1a: 0.76, potencial: 0.18, contraMediana: 0.74, fatValor: 30 };
const VALE3 = { t: 'VALE3', fin: false, preco: 59.15, ytd: -0.1766259, a1: -0.0915363, a1T: -0.0175858, pl: 117.36, pvp: 1.32, evEbitda: 7.44, dy: 0.093, roe: 0.0112, roic: 0.0419, mEbitda: 0.2022, mLiq: 0.0026, dle: 1.55, liqCorrente: 1.1, cagrR5: 0.0048, cagrL5: -0.1236, vol1a: 0.2922, beta1a: 0.9, potencial: 0.44, contraMediana: 0.73, fatValor: 55 };
const CBAV3 = { t: 'CBAV3', fin: false, preco: 11.32, ytd: 0.5779944, a1: 1.2128906, a1T: 1.2221266, pl: 6.88, pvp: 1.3, evEbitda: 5.34, dy: 0.0039, roe: 0.1892, roic: 0.0615, mEbitda: 0.2003, mLiq: 0.1238, dle: 1.54, liqCorrente: 2.11, cagrR5: 0.1019, cagrL5: null, vol1a: 0.2168, beta1a: 0.6, potencial: 0.01, contraMediana: 0.03, fatValor: 80 };
const ITUB4 = { t: 'ITUB4', fin: true, preco: 40.19, ytd: 0.0244711, a1: 0.0271886, a1T: 0.1102529, pl: 9.93, pvp: 2.07, evEbitda: null, dy: 0.0758, roe: 0.2083, roic: null, mEbitda: null, mLiq: 0.3305, dle: null, liqCorrente: null, cagrR5: 0.0676, cagrL5: 0.1888, vol1a: 0.3179 };
const PETR4 = { t: 'PETR4', fin: false, preco: 43.02, ytd: 0.3958469, a1: 0.3083942, a1T: 0.4343402, pl: 4.37, pvp: 1.22, evEbitda: 3.15, dy: 0.0823, roe: 0.2782, roic: 0.1085, mEbitda: 0.4913, mLiq: 0.2385, dle: 1.03, liqCorrente: 0.9, cagrR5: 0.1283, cagrL5: 0.7299, vol1a: 0.3197 };

const de = (r, t) => r.empresas.find((x) => x.t === t);
const resumo = (x) => ({ nota: x.nota, posicao: x.posicao, linhas: x.linhas, lidera: x.lidera });
const grupo = (x, n) => [x.grupos[n].nota, x.grupos[n].posicao, x.grupos[n].linhas];

test('as três do pedido do dono (CMIN3, VALE3, CBAV3): nota, posição e grupos conferidos à mão', () => {
  const r = rankingDasComparadas([CMIN3, VALE3, CBAV3], GRUPOS);
  // 16 linhas com seta nos cinco grupos; recomendação, Sistema de valor e Prisma ficam de fora.
  assert.equal(r.indicadores, 16);
  assert.deepEqual(r.grupos, ['Cotação', 'Múltiplos', 'Rentabilidade', 'Dívida e crescimento', 'Risco']);
  assert.deepEqual(r.empresas.map((x) => x.t), ['CBAV3', 'CMIN3', 'VALE3']);
  // CBAV3: 11,5 pontos em 15 linhas (sem o crescimento do lucro, que é traço) = 76,7.
  assert.deepEqual(resumo(de(r, 'CBAV3')), { nota: 77, posicao: 1, linhas: 15, lidera: 10 });
  // CMIN3: 7,5 em 16 = 46,9. VALE3: 4,5 em 16 = 28,1.
  assert.deepEqual(resumo(de(r, 'CMIN3')), { nota: 47, posicao: 2, linhas: 16, lidera: 4 });
  assert.deepEqual(resumo(de(r, 'VALE3')), { nota: 28, posicao: 3, linhas: 16, lidera: 2 });
  // Cada linha tem uma líder só nesta comparação: 10 + 4 + 2 = 16.
  assert.equal(r.empresas.reduce((s, x) => s + x.lidera, 0), r.indicadores);

  assert.deepEqual(grupo(de(r, 'CBAV3'), 'Cotação'), [100, 1, 3]);
  assert.deepEqual(grupo(de(r, 'CMIN3'), 'Cotação'), [33, 2, 3]);      // 1 ponto em 3 linhas
  assert.deepEqual(grupo(de(r, 'VALE3'), 'Cotação'), [17, 3, 3]);      // 0,5 em 3
  assert.deepEqual(grupo(de(r, 'CBAV3'), 'Múltiplos'), [75, 1, 4]);
  assert.deepEqual(grupo(de(r, 'CMIN3'), 'Múltiplos'), [38, 2, 4]);    // 1,5 em 4 = 37,5: empata com a Vale
  assert.deepEqual(grupo(de(r, 'VALE3'), 'Múltiplos'), [38, 2, 4]);
  assert.deepEqual(grupo(de(r, 'CMIN3'), 'Rentabilidade'), [88, 1, 4]);
  assert.deepEqual(grupo(de(r, 'CBAV3'), 'Rentabilidade'), [50, 2, 4]);
  assert.deepEqual(grupo(de(r, 'VALE3'), 'Rentabilidade'), [13, 3, 4]);
  assert.deepEqual(grupo(de(r, 'CBAV3'), 'Dívida e crescimento'), [83, 1, 3]);   // 2,5 em 3 linhas
  assert.deepEqual(grupo(de(r, 'CMIN3'), 'Dívida e crescimento'), [38, 2, 4]);
  assert.deepEqual(grupo(de(r, 'VALE3'), 'Dívida e crescimento'), [38, 2, 4]);
  assert.deepEqual(grupo(de(r, 'CBAV3'), 'Risco'), [100, 1, 1]);
  assert.deepEqual(grupo(de(r, 'VALE3'), 'Risco'), [50, 2, 1]);
  assert.deepEqual(grupo(de(r, 'CMIN3'), 'Risco'), [0, 3, 1]);
});

test('a ordem das empresas na tela não muda nota nem posição', () => {
  const a = rankingDasComparadas([CMIN3, VALE3, CBAV3], GRUPOS);
  const b = rankingDasComparadas([CBAV3, VALE3, CMIN3], GRUPOS);
  for (const t of ['CMIN3', 'VALE3', 'CBAV3']) assert.deepEqual(de(a, t), de(b, t));
});

test('banco entre não bancos: as linhas que não se aplicam a banco não contam para ninguém do par', () => {
  const r = rankingDasComparadas([PETR4, ITUB4], GRUPOS);
  // Das 16, saem EV/EBITDA, ROIC, margem EBITDA, dívida/EBITDA e liquidez corrente: sobra só a Petrobras nelas.
  assert.equal(r.indicadores, 11);
  assert.equal(filaDaLinha(linha('EV/EBITDA'), [PETR4, ITUB4]), null);
  // A Petrobras leva 9 das 11 (o Itaú, a margem líquida e a volatilidade).
  assert.deepEqual(resumo(de(r, 'PETR4')), { nota: 82, posicao: 1, linhas: 11, lidera: 9 });
  assert.deepEqual(resumo(de(r, 'ITUB4')), { nota: 18, posicao: 2, linhas: 11, lidera: 2 });
  // Rentabilidade com duas linhas, uma para cada: empate, as duas em 1º.
  assert.deepEqual(grupo(de(r, 'PETR4'), 'Rentabilidade'), [50, 1, 2]);
  assert.deepEqual(grupo(de(r, 'ITUB4'), 'Rentabilidade'), [50, 1, 2]);
  assert.deepEqual(grupo(de(r, 'ITUB4'), 'Risco'), [100, 1, 1]);
  assert.deepEqual(grupo(de(r, 'PETR4'), 'Risco'), [0, 2, 1]);
});

test('banco entre três: fica fora só das linhas dele, e as outras duas continuam sendo comparadas nelas', () => {
  const fila = filaDaLinha(linha('EV/EBITDA'), [PETR4, ITUB4, CMIN3]);
  assert.deepEqual(fila.map((p) => [p.t, p.pontos]), [['PETR4', 1], ['CMIN3', 0]]);
  const r = rankingDasComparadas([PETR4, ITUB4, CMIN3], GRUPOS);
  assert.equal(r.indicadores, 16);
  assert.equal(de(r, 'ITUB4').linhas, 11);
  assert.equal(de(r, 'PETR4').linhas, 16);
});

test('prejuízo vai para o fim da fila do P/L, não para fora dela', () => {
  // O pacote do site manda P/L nulo para quem tem prejuízo. Fora da fila, a empresa no vermelho pulava a
  // linha e ficava com a nota de quem não foi comparado: na frente de quem tem lucro e múltiplo alto.
  const A = { t: 'A', pl: 10, lucro12m: 100 }; const B = { t: 'B', pl: 117, lucro12m: 5 }; const C = { t: 'C', pl: null, lucro12m: -50 };
  const fila = filaDaLinha(linha('P/L'), [A, B, C]);
  assert.deepEqual(fila.map((p) => [p.t, p.posicao, p.pontos]), [['A', 1, 1], ['B', 2, 0.5], ['C', 3, 0]]);
  assert.deepEqual([...melhoresDaLinha(linha('P/L'), [A, B, C])], ['A']);
  // Só duas, uma com lucro e outra no vermelho: a de lucro leva a linha (e o verde da tabela).
  assert.deepEqual(filaDaLinha(linha('P/L'), [B, C]).map((p) => [p.t, p.pontos]), [['B', 1], ['C', 0]]);
  assert.deepEqual([...melhoresDaLinha(linha('P/L'), [B, C])], ['B']);
  // Sem P/L e sem saber do lucro (dado que falta): fora da fila, sem punição.
  const D = { t: 'D', pl: null };
  assert.deepEqual(filaDaLinha(linha('P/L'), [A, B, D]).map((p) => p.t), ['A', 'B']);
  assert.equal(filaDaLinha(linha('P/L'), [A, D]), null);
});

test('número negativo em linha de múltiplo e duas no vermelho: empatam no fim', () => {
  const A = { t: 'A', pl: 8 }; const N = { t: 'N', pl: -3 }; const C = { t: 'C', pl: null, lucro12m: -1 }; const B = { t: 'B', pl: 20 };
  // -3 não é "o menor P/L".
  assert.deepEqual(filaDaLinha(linha('P/L'), [N, A]).map((p) => [p.t, p.pontos]), [['N', 0], ['A', 1]]);
  // A em 1º, B em 2º, e as duas no vermelho dividem o 3º e o 4º (posição 3,5): (4 - 3,5) / 3.
  const fila = filaDaLinha(linha('P/L'), [A, N, C, B]);
  assert.deepEqual(fila.map((p) => [p.t, p.posicao]), [['A', 1], ['N', 3.5], ['C', 3.5], ['B', 2]]);
  assert.ok(Math.abs(fila[1].pontos - 1 / 6) < 1e-12 && Math.abs(fila[2].pontos - 1 / 6) < 1e-12);
  // Todas no vermelho: a linha não diz nada.
  assert.equal(filaDaLinha(linha('P/L'), [N, C]), null);
  assert.equal(melhoresDaLinha(linha('P/L'), [N, C]).size, 0);
  // Patrimônio negativo no P/VP e EBITDA negativo no EV/EBITDA seguem a mesma regra.
  assert.deepEqual(filaDaLinha(linha('P/VP'), [{ t: 'X', pvp: 2 }, { t: 'Y', pvp: null, vpa: -1.2 }]).map((p) => [p.t, p.pontos]), [['X', 1], ['Y', 0]]);
  assert.deepEqual(filaDaLinha(linha('EV/EBITDA'), [{ t: 'X', evEbitda: 9 }, { t: 'Y', evEbitda: null, ebitda12m: -10 }]).map((p) => [p.t, p.pontos]), [['X', 1], ['Y', 0]]);
});

test('empate divide a posição; linha com todas iguais, com uma só ou sem direção não conta', () => {
  const l = { dir: 1, v: (e) => e.x };
  const fila = filaDaLinha(l, [{ t: 'A', x: 5 }, { t: 'B', x: 5 }, { t: 'C', x: 3 }]);
  assert.deepEqual(fila.map((p) => [p.t, p.posicao, p.pontos]), [['A', 1.5, 0.75], ['B', 1.5, 0.75], ['C', 3, 0]]);
  assert.deepEqual([...melhoresDaLinha(l, [{ t: 'A', x: 5 }, { t: 'B', x: 5 }, { t: 'C', x: 3 }])].sort(), ['A', 'B']);
  assert.equal(filaDaLinha(l, [{ t: 'A', x: 5 }, { t: 'B', x: 5 }]), null);
  assert.equal(filaDaLinha(l, [{ t: 'A', x: 5 }, { t: 'B', x: null }]), null);
  assert.equal(filaDaLinha({ v: (e) => e.x }, [{ t: 'A', x: 5 }, { t: 'B', x: 3 }]), null);
  // Menor é melhor.
  assert.deepEqual(filaDaLinha({ dir: -1, v: (e) => e.x }, [{ t: 'A', x: 5 }, { t: 'B', x: 3 }]).map((p) => [p.t, p.pontos]), [['A', 0], ['B', 1]]);
  // Quatro em degraus iguais: 1, 2/3, 1/3 e 0.
  const quatro = filaDaLinha(l, [{ t: 'A', x: 4 }, { t: 'B', x: 3 }, { t: 'C', x: 2 }, { t: 'D', x: 1 }]).map((p) => p.pontos);
  assert.ok(quatro.every((p, i) => Math.abs(p - (3 - i) / 3) < 1e-12));
});

test('o verde da tabela é sempre a primeira da fila do ranking, em toda linha', () => {
  const emps = [CMIN3, VALE3, CBAV3, ITUB4, PETR4];
  for (const l of GRUPOS.flatMap((g) => g.linhas)) {
    const fila = filaDaLinha(l, emps); const melhores = melhoresDaLinha(l, emps);
    if (!fila) { assert.equal(melhores.size, 0, l.rot); continue; }
    const maior = Math.max(...fila.map((p) => p.pontos));
    assert.deepEqual([...melhores].sort(), fila.filter((p) => p.pontos === maior).map((p) => p.t).sort(), l.rot);
  }
});

test('poucos indicadores: sem nota, sem posição e no fim da lista, sem tirar as outras do lugar', () => {
  const POUCO = { t: 'NOVA3', fin: false, ytd: 0.9, a1: 2, pl: 3 };   // três indicadores só
  const r = rankingDasComparadas([POUCO, CMIN3, VALE3, CBAV3], GRUPOS);
  assert.deepEqual(r.empresas.map((x) => x.t), ['CBAV3', 'CMIN3', 'VALE3', 'NOVA3']);
  assert.deepEqual(resumo(de(r, 'NOVA3')), { nota: null, posicao: null, linhas: 3, lidera: 3 });
  assert.deepEqual(r.empresas.slice(0, 3).map((x) => x.posicao), [1, 2, 3]);
  // Nos grupos, a posição é só entre quem tem nota geral.
  assert.equal(de(r, 'NOVA3').grupos['Cotação'].posicao, null);
  assert.equal(de(r, 'CBAV3').grupos['Cotação'].posicao, 1);
  // Pedindo menos linhas, ela entra.
  assert.equal(de(rankingDasComparadas([POUCO, CMIN3, VALE3, CBAV3], GRUPOS, { minLinhas: 3 }), 'NOVA3').posicao, 1);
});

test('nota igual depois de arredondar divide a posição, e a seguinte pula', () => {
  // Quatro linhas em roda: cada empresa é 1ª, 2ª, 3ª e 4ª uma vez, e todas fecham em 50.
  const l = (k) => ({ dir: 1, v: (e) => e[k] });
  const g = [{ nome: 'Roda', rank: true, linhas: [l('a'), l('b'), l('c'), l('d')] }];
  const emps = [{ t: 'A', a: 4, b: 1, c: 2, d: 3 }, { t: 'B', a: 3, b: 4, c: 1, d: 2 }, { t: 'C', a: 2, b: 3, c: 4, d: 1 }, { t: 'D', a: 1, b: 2, c: 3, d: 4 }];
  const r = rankingDasComparadas(emps, g, { minLinhas: 4 });
  assert.deepEqual(r.empresas.map((x) => [x.t, x.nota, x.posicao]), [['A', 50, 1], ['B', 50, 1], ['C', 50, 1], ['D', 50, 1]]);
  // Duas em 1º, a terceira é 3ª (não 2ª).
  const g2 = [{ nome: 'G', rank: true, linhas: [l('a'), l('b')] }];
  const r2 = rankingDasComparadas([{ t: 'A', a: 3, b: 1 }, { t: 'B', a: 1, b: 3 }, { t: 'C', a: 2, b: 2 }, { t: 'D', a: 0, b: 0 }], g2, { minLinhas: 2 });
  assert.deepEqual(r2.empresas.map((x) => [x.t, x.nota, x.posicao]), [['A', 67, 1], ['B', 67, 1], ['C', 67, 1], ['D', 0, 4]]);
});

test('comparação sem linha que conte: ninguém tem nota', () => {
  const r = rankingDasComparadas([{ t: 'A' }, { t: 'B' }], GRUPOS);
  assert.equal(r.indicadores, 0);
  assert.deepEqual(r.grupos, []);
  assert.deepEqual(r.empresas.map((x) => [x.t, x.nota, x.posicao, x.linhas]), [['A', null, null, 0], ['B', null, null, 0]]);
});
