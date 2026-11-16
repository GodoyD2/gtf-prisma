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

test('múltiplo de fim de exercício com a quantidade de ações da época', () => {
  const anuais = [2021, 2022, 2023, 2024, 2025].map((a) => exercicio(a, 100));
  // Metade das ações de hoje até a fusão de jan/2024 (a composição de 31/12 vale para o pregão de 30/12).
  const acoes = [['2021-12-31', 0.5], ['2024-01-31', 1]];
  const h = historicoDeFimDeExercicio({ anuais, ajustada, valorDeMercado: 4000, precoEm: '2026-11-12', acoes });
  perto(h[0].pl, 5);
  perto(h[2].pl, 5);
  perto(h[3].pl, 10);
  perto(h[4].pl, 20);
  perto(h[0].pvp, 0.5);
  perto(h[0].evEbitda, (500 + 200) / 200);
  // Último degrau abaixo de 1 (definição de tesouraria): a referência normaliza, e o passado sai na mesma régua.
  const h2 = historicoDeFimDeExercicio({ anuais, ajustada, valorDeMercado: 4000, precoEm: '2026-11-12', acoes: [['2021-12-31', 0.49], ['2024-01-31', 0.98]] });
  perto(h2[0].pl, 10 * (0.49 / 0.98));
  perto(h2[4].pl, 20);
  // valorDaEmpresa passa a série adiante.
  const v = valorDaEmpresa({ anuais, ajustada, valorDeMercado: 4000, precoEm: '2026-11-12', projecoes: [], acoes });
  perto(v.historia[0].pl, 5);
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

test('lucro de outro patamar: mediana dos anos comparáveis, aviso com poucos, fora sem nenhum', () => {
  const r = regrasPadrao();
  // Lucro de hoje 10 vezes o da história e nenhum exercício com 40% dele: a empresa mudou (o caso SAUD3).
  const a = avaliar(linha({ lucro12m: 1000 }), r, { anoCorrente: 2026 });
  assert.equal(a.fora[0].chave, 'semHistoria');
  assert.ok(/10,0 vezes/.test(a.fora[0].texto));
  // Dois comparáveis (2024 e 2025) com o mínimo de 3 anos: fica a mediana inteira, com o aviso para
  // conferir (DIRR3, MDNE3 no estudo). Com 5 exercícios, quem dispara o aviso nunca tem 3 comparáveis.
  const hist2 = [10, 12, 14, 18, 20].map((pl, i) => ({ ano: 2021 + i, pl, lucro: [50, 60, 70, 450, 500][i] }));
  const c = avaliar(linha({ lucro12m: 1000, historia: hist2 }), r, { anoCorrente: 2026 });
  assert.equal(c.fora.length, 0);
  perto(c.mediana, 14);
  assert.ok(c.avisos.some((x) => /Confira/.test(x)));
  // Com o mínimo de 2 anos, os comparáveis bastam e a mediana é só deles.
  const r2 = regrasPadrao();
  r2.parametros.anosMinimos = 2;
  const b = avaliar(linha({ lucro12m: 1000, historia: hist2 }), r2, { anoCorrente: 2026 });
  perto(b.mediana, 19);
  assert.ok(b.avisos.some((x) => /usa só 2024, 2025/.test(x)));
  r.fora.TEST3 = { motivo: 'Fusão' };
  const d = avaliar(linha(), r, { anoCorrente: 2026 });
  assert.equal(d.fora[0].chave, 'manual');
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

// ------------------------------------------------------------------ sistema de valor (13/11/2026)

import { cenarioVigente, choques, impacto, sinaisDeLucro } from '../app/js/valor-regras.js';

const mercadoHoje = { di: { DI1F31: 15.1 }, usd: 5.6, selic: 13.75, diData: '2026-11-12', usdData: '2026-11-12' };
const sinaisVazios = (extra = {}) => ({
  consenso: { casas: 4, compra: 3, neutro: 1, venda: 0, alvoMediano: 15, alvoCasas: 4, upside: 0.5, porCasa: [] },
  alvo: { variacao: null, casas: 0, sobe: 0, desce: 0, porCasa: [] },
  lucroAno: { ano: 2026, variacao: null, casas: 0, sobe: 0, desce: 0, porCasa: [] },
  lucroSeguinte: { ano: 2027, variacao: null, casas: 0, sobe: 0, desce: 0, porCasa: [] },
  mudancas: [], documentos: [], ...extra,
});

test('desconto composto: média ponderada das réguas do grupo e do alvo das casas', () => {
  const r = regrasPadrao();
  const a = avaliar(linha({ sinais: sinaisVazios() }), r, { anoCorrente: 2026 });
  // Consumo: P/L 60% (5 contra 14), EV/EBITDA 15% (5 contra 8), alvo 25% (potencial de 50% = -33,3%).
  const esperado = (0.6 * (5 / 14 - 1) + 0.15 * (5 / 8 - 1) + 0.25 * (1 / 1.5 - 1)) / 1.0;
  perto(a.barateza, esperado);
  assert.deepEqual(a.medidas.map((m) => m.id), ['pl', 'evEbitda', 'alvo']);
  // Banco: P/VP é a principal e pesa 50%.
  const banco = avaliar(linha({ setor: 'Financeiro', subsetor: 'Intermediários Financeiros', segmento: 'Bancos', pvp: 1, sinais: sinaisVazios() }), r, { anoCorrente: 2026 });
  assert.equal(banco.medidas.find((m) => m.principal).id, 'pvp');
  // Sem a régua principal não há desconto composto (vai para fora com o motivo).
  const semProj = avaliar(linha({ proj: [] }), r, { anoCorrente: 2026 });
  assert.equal(semProj.barateza, null);
});

test('armadilha é lucro: revisão forte de duas casas ou dois sinais contra; compra quando o lucro confirma', () => {
  const r = regrasPadrao();
  const sens = { semanas: 156, juros: { beta: -0.03, t: -3 }, dolar: { beta: -0.3, t: -1 }, r2: 0.2 };
  const corte = sinaisVazios({ lucroSeguinte: { ano: 2027, variacao: -0.12, casas: 2, sobe: 0, desce: 2, porCasa: [] } });
  const a = avaliar(linha({ sinais: corte, sensibilidade: sens }), r, { anoCorrente: 2026 });
  assert.equal(a.sugerido, 'armadilha');
  assert.ok(a.sinais.some((x) => x.chave === 'revisao' && x.forte));
  // Uma casa só não faz revisão forte.
  const umaCasa = sinaisVazios({ lucroSeguinte: { ano: 2027, variacao: -0.12, casas: 1, sobe: 0, desce: 1, porCasa: [] } });
  assert.notEqual(avaliar(linha({ sinais: umaCasa, sensibilidade: sens }), r, { anoCorrente: 2026 }).sugerido, 'armadilha');
  // Trimestre forte contra (lucro -40%) basta.
  const tri = { periodo: '3T26', fim: '2026-09-30', lucroVar: -0.4, diasDesdeOFim: 43 };
  assert.equal(avaliar(linha({ sinais: sinaisVazios(), trimestre: tri, sensibilidade: sens }), r, { anoCorrente: 2026 }).sugerido, 'armadilha');
  // Lucro confirmando (revisão para cima e trimestre +20%): compra.
  const sobe = sinaisVazios({ lucroSeguinte: { ano: 2027, variacao: 0.05, casas: 3, sobe: 3, desce: 0, porCasa: [] } });
  const b = avaliar(linha({ sinais: sobe, trimestre: { ...tri, lucroVar: 0.2 }, sensibilidade: sens }), r, { anoCorrente: 2026 });
  assert.equal(b.sugerido, 'compra');
  // Lucro que mais que dobrou sobre base fraca não confirma.
  const base = avaliar(linha({ sinais: sinaisVazios(), trimestre: { ...tri, lucroVar: 3 }, sensibilidade: sens }), r, { anoCorrente: 2026 });
  assert.ok(!base.sinais.some((x) => x.chave === 'trimestre'));
});

test('cenário A é juro: barata, sem armadilha, sem confirmação e muito sensível a juros', () => {
  const r = regrasPadrao();
  const sensivel = { semanas: 156, juros: { beta: Math.log(1 - 0.09), t: -4.5 }, dolar: { beta: -1, t: -2 }, r2: 0.3 };
  const a = avaliar(linha({ sinais: sinaisVazios(), sensibilidade: sensivel }), r, { anoCorrente: 2026, mercado: mercadoHoje });
  assert.equal(a.sensivel, true);
  assert.equal(a.sugerido, 'cenarioA');
  // Impacto: DI de 15,10 a 14,44 (−0,66 ponto) com −9% por ponto = +6,4%.
  perto(a.cenarios.A, (1 - 0.09) ** -0.66 - 1, 1e-9);
  // No C (DI 17, dólar 6): juros +1,9 ponto e dólar ln(6/5,6).
  perto(a.cenarios.C, Math.exp(Math.log(0.91) * 1.9 - Math.log(6 / 5.6)) - 1, 1e-9);
  assert.equal(a.caiNoC, true);
  // A mesma ação com lucro confirmando vira compra: o lucro carrega mesmo sem o A.
  const sobe = sinaisVazios({ lucroSeguinte: { ano: 2027, variacao: 0.05, casas: 3, sobe: 3, desce: 0, porCasa: [] } });
  assert.equal(avaliar(linha({ sinais: sobe, sensibilidade: sensivel }), r, { anoCorrente: 2026, mercado: mercadoHoje }).sugerido, 'compra');
});

test('sem desconto abaixo do mínimo; veredito da equipe vence e a divergência fica marcada', () => {
  const r = regrasPadrao();
  const cara = avaliar(linha({ preco: 30, sinais: sinaisVazios({ consenso: { ...sinaisVazios().consenso, upside: 0 } }) }), r, { anoCorrente: 2026 });
  assert.equal(cara.sugerido, 'semDesconto');
  r.papeis.TEST3 = { veredito: 'compra', em: '2026-11-12', origem: 'teste' };
  const a = avaliar(linha({ preco: 30, sinais: sinaisVazios() }), r, { anoCorrente: 2026 });
  assert.equal(a.veredito, 'compra');
  assert.equal(a.equipe, 'compra');
  assert.equal(a.divergente, true);
});

test('cenário vigente pelos gatilhos, fixado pela equipe, e choques contra hoje', () => {
  const r = regrasPadrao();
  assert.equal(cenarioVigente(mercadoHoje, r.cenarios).atual, 'B');
  perto(cenarioVigente(mercadoHoje, r.cenarios).paraA, 15.1 - 14.44);
  assert.equal(cenarioVigente({ di: { DI1F31: 14.3 }, usd: 5.5 }, r.cenarios).atual, 'A');
  assert.equal(cenarioVigente({ di: { DI1F31: 17.2 }, usd: 6.1 }, r.cenarios).atual, 'C');
  // DI acima de 17 com dólar abaixo de 6 não é o C do estudo (os dois juntos).
  assert.equal(cenarioVigente({ di: { DI1F31: 17.2 }, usd: 5.9 }, r.cenarios).atual, 'B');
  assert.equal(cenarioVigente(mercadoHoje, { ...r.cenarios, atual: 'C' }).atual, 'C');
  const ch = choques(mercadoHoje, r.cenarios);
  perto(ch.A.juros, 14.44 - 15.1);
  assert.equal(ch.A.dolar, 0);
  assert.equal(ch.B.juros, 0);
  assert.equal(impacto(null, ch.A), null);
});

test('regras da versão 1 ganham cenários e pesos; cenário inválido é recusado; mudança vira frase', () => {
  const v1 = { versao: 1, parametros: { tetoPl: 80 }, grupos: [{ id: 'consumo', nome: 'Consumo', regua: 'pl', corte: 0.15, casa: { setor: ['Consumo Cíclico'] } }], papeis: {}, fora: {} };
  const n = normalizarRegras(v1);
  assert.equal(n.versao, 2);
  assert.equal(n.cenarios.A.di, 14.44);
  assert.deepEqual(Object.keys(n.grupos[0].pesos).sort(), ['alvo', 'evEbitda', 'pl', 'pvp']);
  assert.equal(n.parametros.descontoMinimo, 0.15);
  const r = regrasPadrao();
  assert.ok(errosDasRegras({ ...r, cenarios: { ...r.cenarios, A: { ...r.cenarios.A, di: 18 } } }).some((x) => /abaixo do DI do cenário C/.test(x)));
  assert.ok(errosDasRegras({ ...r, cenarios: { ...r.cenarios, C: { ...r.cenarios.C, dolar: 50 } } }).some((x) => /dólar de R\$ 2 a R\$ 15/.test(x)));
  const depois = normalizarRegras(JSON.parse(JSON.stringify(r)));
  depois.cenarios.A.di = 14.2;
  depois.cenarios.atual = 'A';
  depois.grupos.find((g) => g.id === 'bancos').pesos.alvo = 0.4;
  const d = diferencasDeRegras(r, depois);
  assert.ok(d.includes('cenário A: DI 14,44% → 14,2%'));
  assert.ok(d.includes('cenário vigente: automático → A'));
  assert.ok(d.some((x) => x.startsWith('Bancos: peso de Alvo mediano das casas')));
  // A leitura de baixa confiança sozinha não faz armadilha.
  const s = sinaisDeLucro({ analise: { veredito: 'armadilha', confianca: 'baixa' } }, r.parametros);
  assert.equal(s.length, 1);
  assert.equal(s[0].forte, false);
});
