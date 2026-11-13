// Ranking "Mais baratas contra a própria história": cálculo (api/_valor.js) e regras (app/js/valor-regras.js).
import test from 'node:test';
import assert from 'node:assert/strict';

import { historicoDeFimDeExercicio, projecoesParaValor, valorDaEmpresa } from '../api/_valor.js';
import {
  regrasPadrao, normalizarRegras, errosDasRegras, grupoDe, avaliar, ranking, diferencasDeRegras, historiaDaRegua, PARAMETROS_PADRAO,
} from '../app/js/valor-regras.js';

const perto = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

// Exercícios de 2021 a 2025, lucro em R$; patrimônio e dívida simples.
const exercicio = (ano, lucro, extra = {}) => ({
  fim: `${ano}-12-31`, mesesDoFluxo: 12, lucroLiquido: lucro, lucroControladores: lucro, lucroNaoControladores: 0,
  patrimonioLiquido: 1000, naoControladores: 0, dividaCurto: 100, dividaLongo: 300, caixa: 200, aplicacoesCurto: 0,
  // `valorAdicionado` é a âncora que o `ebitdaDe` exige para confiar na depreciação da DVA.
  ebit: 150, depreciacaoAmortizacao: -50, valorAdicionado: 500, ...extra,
});

// Preço: 10 no fim de cada ano de 2021 a 2024, 20 em 2025 e 40 hoje; valor de mercado de hoje 4.000.
const ajustada = {
  d: ['2021-12-30', '2022-12-29', '2023-12-28', '2024-12-30', '2025-12-30', '2026-11-12'],
  c: [10, 10, 10, 10, 20, 40],
};

test('múltiplo de fim de exercício: valor de mercado na data sobre o lucro do próprio exercício', () => {
  const anuais = [2021, 2022, 2023, 2024, 2025].map((a) => exercicio(a, 100));
  const h = historicoDeFimDeExercicio({ anuais, ajustada, valorDeMercado: 4000, precoEm: '2026-11-12' });
  assert.equal(h.length, 5);
  // 2021: valor de mercado 4.000 x 10/40 = 1.000; lucro 100 -> 10x. 2025: 2.000 / 100 = 20x.
  perto(h[0].pl, 10);
  perto(h[4].pl, 20);
  // P/VP sobre o patrimônio dos controladores; EV/EBITDA com a dívida líquida (400 - 200 = 200) e EBITDA 200.
  perto(h[0].pvp, 1);
  perto(h[0].evEbitda, (1000 + 200) / 200);
});

test('ano de prejuízo fica sem P/L; ano sem pregão no mês do fechamento fica marcado sem preço', () => {
  const anuais = [exercicio(2020, 100), exercicio(2021, -50), exercicio(2022, 100), exercicio(2023, 100), exercicio(2024, 100), exercicio(2025, 100)];
  const h = historicoDeFimDeExercicio({ anuais, ajustada, valorDeMercado: 4000, precoEm: '2026-11-12' });
  assert.deepEqual(h.map((x) => x.ano), [2021, 2022, 2023, 2024, 2025], 'só os cinco últimos exercícios');
  assert.equal(h[0].pl, null);
  assert.equal(h[0].lucro, -50);
  const semDezembro = { d: ['2021-11-30', '2026-11-12'], c: [10, 40] };
  const h2 = historicoDeFimDeExercicio({ anuais: [exercicio(2021, 100)], ajustada: semDezembro, valorDeMercado: 4000, precoEm: '2026-11-12' });
  assert.equal(h2[0].semPreco, true);
  assert.equal(h2[0].pl, null);
});

test('banco não tem EV/EBITDA; exercício fiscal de março usa o preço de março', () => {
  const h = historicoDeFimDeExercicio({ anuais: [exercicio(2025, 100)], ajustada, valorDeMercado: 4000, precoEm: '2026-11-12', financeira: true });
  assert.equal(h[0].evEbitda, null);
  const marco = { d: ['2025-03-31', '2026-11-12'], c: [10, 40] };
  const h2 = historicoDeFimDeExercicio({ anuais: [{ ...exercicio(2025, 100), fim: '2025-03-31' }], ajustada: marco, valorDeMercado: 4000, precoEm: '2026-11-12' });
  perto(h2[0].pl, 10);
});

test('projeções: só do ano corrente em diante e com lucro positivo', () => {
  const p = projecoesParaValor([
    { ano: 2025, epsMediano: 1, casas: 2, porCasa: [] },
    { ano: 2026, epsMediano: 2, casas: 3, epsMinimo: 1.5, epsMaximo: 2.5, porCasa: [{ casa: 'BTG', eps: 2, dt: '2026-10-01' }] },
    { ano: 2027, epsMediano: -1, casas: 1, porCasa: [] },
  ], { anoCorrente: 2026 });
  assert.deepEqual(p.map((x) => x.ano), [2026]);
  assert.equal(p[0].porCasa[0].casa, 'BTG');
  assert.equal(valorDaEmpresa({ anuais: [], ajustada: { d: [], c: [] }, valorDeMercado: null, projecoes: [] }), null);
});

// ------------------------------------------------------------------ regras

const linha = (extra = {}) => ({
  prefixo: 'TEST', ticker: 'TEST3', nome: 'Teste', setor: 'Consumo Cíclico', subsetor: 'Comércio', segmento: 'Produtos Diversos',
  preco: 10, liquidez: 5_000_000, pl: 8, pvp: 1, evEbitda: 5, lucro12m: 100, roe: 0.15,
  historia: [2021, 2022, 2023, 2024, 2025].map((ano, i) => ({ ano, pl: [10, 12, 14, 16, 18][i], pvp: 2, evEbitda: 8, lucro: 100 })),
  proj: [{ ano: 2026, eps: 2, casas: 3, porCasa: [] }, { ano: 2027, eps: 2.5, casas: 3, porCasa: [] }],
  ...extra,
});

test('grupo pela classificação da B3, do mais específico ao mais geral', () => {
  const r = regrasPadrao();
  assert.equal(grupoDe(linha({ segmento: 'Incorporações', subsetor: 'Construção Civil' }), r).id, 'incorporacao');
  assert.equal(grupoDe(linha({ segmento: 'Aluguel de carros', subsetor: 'Diversos' }), r).id, 'locadoras');
  assert.equal(grupoDe(linha(), r).id, 'consumo');
  assert.equal(grupoDe(linha({ setor: 'Financeiro', subsetor: 'Intermediários Financeiros', segmento: 'Bancos' }), r).id, 'bancos');
  assert.equal(grupoDe(linha({ setor: 'Materiais Básicos', subsetor: 'Mineração', segmento: 'Minerais Metálicos' }), r).id, 'commodities');
  assert.equal(grupoDe(linha({ setor: 'Comunicações', subsetor: 'Telecomunicações', segmento: 'Telecomunicações' }), r).id, 'demais');
});

test('desconto pelo P/L do ano contra a mediana; corte no lucro do ano seguinte', () => {
  const r = regrasPadrao();
  const a = avaliar(linha(), r, { anoCorrente: 2026, base: 'A' });
  // P/L 2026E = 10 / 2 = 5; mediana de 10, 12, 14, 16, 18 = 14.
  perto(a.plA, 5);
  perto(a.mediana, 14);
  perto(a.desconto, 5 / 14 - 1);
  // Consumo corta 15% no lucro de 2027: P/L 2027E = 4, com corte 4 / 0,85.
  perto(a.plBc, 4 / 0.85);
  const b = avaliar(linha(), r, { anoCorrente: 2026, base: 'Bc' });
  perto(b.desconto, 4 / 0.85 / 14 - 1);
  const c = avaliar(linha(), r, { anoCorrente: 2026, base: '12m' });
  perto(c.desconto, 8 / 14 - 1);
});

test('corte do papel vence o do grupo; mediana manual vence a calculada', () => {
  const r = regrasPadrao();
  r.papeis.TEST3 = { corte: 0.5, mediana: 20, medianaOrigem: 'BTG' };
  const a = avaliar(linha(), r, { anoCorrente: 2026 });
  perto(a.plBc, 4 / 0.5);
  assert.equal(a.corteDe, 'papel');
  assert.equal(a.medianaManual, true);
  perto(a.desconto, 5 / 20 - 1);
});

test('P/L acima do teto e prejuízo saem da mediana; pouca história tira da régua', () => {
  const r = regrasPadrao();
  const h = historiaDaRegua(linha({ historia: [{ ano: 2021, pl: 900, lucro: 1 }, { ano: 2022, pl: null, lucro: -5 }, { ano: 2023, pl: 10, lucro: 100 }, { ano: 2024, pl: 12, lucro: 100 }, { ano: 2025, pl: 14, lucro: 100 }] }), 'pl', PARAMETROS_PADRAO);
  assert.equal(h.validos.length, 3);
  perto(h.mediana, 12);
  const a = avaliar(linha({ historia: [{ ano: 2024, pl: 10, lucro: 100 }, { ano: 2025, pl: 12, lucro: 100 }] }), r, { anoCorrente: 2026 });
  assert.equal(a.fora[0].chave, 'semHistoria');
  const b = avaliar(linha({ historia: [{ ano: 2021, pl: null, lucro: -5 }, ...linha().historia.slice(1)] }), r, { anoCorrente: 2026 });
  assert.equal(b.fora.length, 0, 'ano de prejuízo vira aviso, não exclusão');
  assert.ok(b.avisos.some((x) => /Prejuízo em 2021/.test(x)));
});

test('lucro de hoje muito acima do da história é aviso; exclusão é decisão da equipe', () => {
  const r = regrasPadrao();
  const a = avaliar(linha({ lucro12m: 1000 }), r, { anoCorrente: 2026 });
  assert.equal(a.fora.length, 0);
  assert.ok(a.avisos.some((x) => /10,0 vezes/.test(x)));
  r.fora.TEST3 = { motivo: 'Fusão' };
  const b = avaliar(linha(), r, { anoCorrente: 2026 });
  assert.equal(b.fora[0].chave, 'manual');
});

test('sem lucro projetado sai com o motivo; banco usa P/VP e commodity EV/EBITDA', () => {
  const r = regrasPadrao();
  const a = avaliar(linha({ proj: [] }), r, { anoCorrente: 2026 });
  assert.equal(a.fora[0].chave, 'semEstimativa');
  const banco = avaliar(linha({ setor: 'Financeiro', subsetor: 'Intermediários Financeiros', segmento: 'Bancos', pvp: 1 }), r, { anoCorrente: 2026 });
  assert.equal(banco.regua, 'pvp');
  perto(banco.desconto, 1 / 2 - 1);
  const vale = avaliar(linha({ setor: 'Materiais Básicos', subsetor: 'Mineração', segmento: 'Minerais Metálicos', evEbitda: 4 }), r, { anoCorrente: 2026 });
  assert.equal(vale.regua, 'evEbitda');
  perto(vale.desconto, 4 / 8 - 1);
});

test('ranking: só papéis líquidos, do maior desconto ao menor, e quem sai tem motivo', () => {
  const r = regrasPadrao();
  const lista = [
    linha({ ticker: 'AAAA3', preco: 7 }),
    linha({ ticker: 'BBBB3', preco: 4 }),
    linha({ ticker: 'CCCC3', preco: 4, liquidez: 10_000 }),
    linha({ ticker: 'DDDD3', proj: [] }),
  ];
  const k = ranking(lista, r, { anoCorrente: 2026 });
  assert.deepEqual(k.porRegua.pl.map((a) => a.ticker), ['BBBB3', 'AAAA3']);
  assert.deepEqual(k.fora.map((a) => a.ticker), ['DDDD3']);
  assert.equal(k.resumo.liquidas, 3);
});

test('regras: inválido é recusado com a lista; o que muda vira frase do histórico', () => {
  const r = regrasPadrao();
  assert.deepEqual(errosDasRegras(r), []);
  assert.ok(errosDasRegras({ ...r, grupos: [{ id: 'x', nome: 'X', corte: 1.5 }] })[0].includes('Corte do grupo X'));
  assert.ok(errosDasRegras({ ...r, fora: { ABCD3: { motivo: '' } } }).some((x) => /precisa do motivo/.test(x)));
  const depois = normalizarRegras(JSON.parse(JSON.stringify(r)));
  depois.grupos.find((g) => g.id === 'consumo').corte = 0.2;
  depois.papeis.CURY3.veredito = 'armadilha';
  depois.fora.WEGE3 = { motivo: 'teste' };
  const d = diferencasDeRegras(r, depois);
  assert.ok(d.includes('Consumo: corte 15% → 20%'));
  assert.ok(d.includes('CURY3: Compra → Armadilha'));
  assert.ok(d.some((x) => x.startsWith('WEGE3 sai da régua')));
  assert.deepEqual(diferencasDeRegras(r, r), []);
});

test('regras padrão trazem os 30 papéis e as exclusões do estudo de 12/11', () => {
  const r = regrasPadrao();
  assert.equal(Object.keys(r.papeis).length, 30);
  const contagem = Object.values(r.papeis).reduce((m, p) => ({ ...m, [p.veredito]: (m[p.veredito] || 0) + 1 }), {});
  assert.deepEqual(contagem, { compra: 3, cenarioA: 12, armadilha: 15 });
  assert.equal(r.papeis.CURY3.corte, 0.03);
  assert.equal(r.papeis.TEND3.mediana, 9.5);
  assert.ok(r.fora.AZZA3 && r.fora.RAIL3 && r.fora.YDUQ3);
});
