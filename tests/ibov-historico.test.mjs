// Ibovespa no tempo (scripts/ibov-historico.mjs e scripts/ibov-carteiras.mjs): carteiras publicadas, peso rolado,
// proventos no pregão ex, retorno "sem" as empresas escolhidas e o P/L agregado. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  proventosPorPregao, retornoSem, plAgregado, foraPorTroca, somarMeses, inicioDoPl, indiceAte,
  quadrimestreDe, pregaoDaCarteira, planoDasCarteiras, rolarPeso, lucroDoUltimoExercicio, comExercicioAnterior,
} from '../scripts/ibov-historico.mjs';
import { lerPagina, lerApi, textoDaPagina, empresaDoPapel } from '../scripts/ibov-carteiras.mjs';

const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

test('carteira publicada: pregão do peso, quadrimestre e plano entre carteiras', () => {
  const datas = ['2003-12-30', '2004-01-02', '2004-01-05', '2004-04-30', '2004-05-03', '2004-05-04', '2004-09-01', '2004-09-02'];
  assert.equal(quadrimestreDe('2004-04-30'), '2004-1');
  assert.equal(quadrimestreDe('2004-05-03'), '2004-2');
  assert.equal(quadrimestreDe('2004-12-30'), '2004-3');
  // Quadrimestre: o fechamento antes do primeiro pregão do mês; dia: o fechamento antes da abertura daquele pregão.
  assert.equal(pregaoDaCarteira(datas, { tipo: 'quadrimestre', ref: '2004-01' }), 0);
  assert.equal(pregaoDaCarteira(datas, { tipo: 'dia', ref: '2004-01-05' }), 1);
  assert.equal(pregaoDaCarteira(datas, { tipo: 'quadrimestre', ref: '2004-09' }), 5);
  // Carteiras em 0 (jan-abr) e 5 (set-dez); o quadrimestre mai-ago (pregões 3 e 4) não tem: as duas vizinhas, pela distância.
  const quad = (k) => quadrimestreDe(datas[Math.min(k + 1, datas.length - 1)]);
  const plano = planoDasCarteiras([0, 5], [quad(0), quad(5)], quad, 0, 7);
  assert.deepEqual(plano[0], [[0, 1]]);
  // O fechamento de 05/01 vale para a abertura de 30/04 (jan-abr); o de 30/04, para a de 03/05 (mai-ago, sem carteira).
  assert.deepEqual(plano[2], [[0, 1]]);
  assert.equal(quad(2), '2004-1'); assert.equal(quad(3), '2004-2');
  assert.deepEqual(plano[3], [[0, 1 - 3 / 5], [1, 3 / 5]]);
  assert.deepEqual(plano[5], [[1, 1]]);
  assert.deepEqual(plano[7], [[1, 1]]);
});

test('peso rolado: participação vezes o retorno do papel sobre o do índice', () => {
  // Papel subiu 10% e o índice 5%: 10% vira 10 × 1,10 / 1,05.
  const X = [1, 1.1]; const I = [100, 105];
  assert.ok(Math.abs(rolarPeso(0.1, X, I, 0, 1) - 0.1 * 1.1 / 1.05) < 1e-12);
  assert.equal(rolarPeso(0, X, I, 0, 1), 0, 'fora da carteira, peso zero');
  assert.equal(rolarPeso(0.1, [NaN, 1.1], I, 0, 1), null, 'sem preço numa ponta, sem peso');
});

test('lucro do último exercício publicável: prazo da DFP e idade máxima', () => {
  const anuais = [{ fim: '2010-12-31', lucroLiquido: 100 }, { fim: '2011-12-31', lucroLiquido: 120, lucroControladores: 110, lucroNaoControladores: 10 }];
  assert.equal(lucroDoUltimoExercicio(anuais, '2011-03-15'), null, 'o de 2010 só vale 90 dias depois do fim');
  assert.deepEqual(lucroDoUltimoExercicio(anuais, '2011-08-31'), { fim: '2010-12-31', lucro: 100 });
  assert.deepEqual(lucroDoUltimoExercicio(anuais, '2012-04-30'), { fim: '2011-12-31', lucro: 110 }, 'controladores quando a identidade fecha');
  assert.equal(lucroDoUltimoExercicio([{ fim: '2010-12-31', lucroLiquido: 100 }], '2012-05-31'), null, 'mais de 15 meses: velho demais');
});

test('página da carteira (cópia do Internet Archive) e resposta da API da B3', () => {
  const linhas = (n0) => Array.from({ length: 40 }, (_, i) => `PAP${String.fromCharCode(65 + (i % 26))}${i < 26 ? 3 : 4} EMPRESA ${i} ON NM ${n0 + i}.000.000 2,500`).join(' ');
  const quad = textoDaPagina(Buffer.from(`<html><p>Carteira Te&oacute;rica para o Quadrimestre Jan./Abr. 2004</p><table>C&oacute;digo A&ccedil;&atilde;o Tipo Qtde. Te&oacute;rica Part. (%) ${linhas(10)}</table></html>`, 'latin1'));
  const pq = lerPagina(quad);
  assert.equal(pq.tipo, 'quadrimestre'); assert.equal(pq.ref, '2004-01'); assert.equal(Object.keys(pq.pesos).length, 40); assert.equal(pq.pesos.PAPA3, 2.5);
  const dia = lerPagina(textoDaPagina(Buffer.from(`Carteira Teórica do Ibovespa válida para 05/09/11 Código Ação Tipo Qtde. Teórica Part. (%) ${linhas(5)}`, 'utf8')));
  assert.equal(dia.tipo, 'dia'); assert.equal(dia.ref, '2011-09-05');
  assert.equal(lerPagina(textoDaPagina(Buffer.from(`válida para 05/09/11 Part. ${linhas(5).replace(/2,500/g, '2,000')}`))), null, 'soma longe de 100: fora');
  // API: JSON em português (DD/MM/AA, vírgula) e em inglês (MM/DD/AA, ponto); download em CSV base64.
  const res = Array.from({ length: 40 }, (_, i) => ({ cod: `PAP${String.fromCharCode(65 + (i % 26))}${i < 26 ? 3 : 4}`, part: '2,500' }));
  assert.equal(lerApi(JSON.stringify({ header: { date: '15/08/24', text: 'Quantidade Teórica Total' }, results: res })).ref, '2024-08-15');
  const en = lerApi(JSON.stringify({ header: { date: '03/31/25', text: 'Total Theoretical Quantity' }, results: res.map((r) => ({ ...r, part: '2.500' })) }));
  assert.equal(en.ref, '2025-03-31'); assert.equal(en.pesos.PAPB3, 2.5);
  const csv = `IBOV - Carteira do Dia 24/04/23\r\nCódigo;Ação;Tipo;Qtde. Teórica;Part. (%)\r\n${res.map((r) => `${r.cod};EMPRESA;ON;1.000;2,500;`).join('\r\n')}\r\nQuantidade Teórica Total;;;40.000;100,000;`;
  const dl = lerApi(Buffer.from(csv, 'latin1').toString('base64'));
  assert.equal(dl.ref, '2023-04-24'); assert.equal(Object.keys(dl.pesos).length, 40);
  // Papel antigo vai para a empresa de hoje.
  assert.equal(empresaDoPapel('VALE5'), 'VALE'); assert.equal(empresaDoPapel('ITAU4'), 'ITUB'); assert.equal(empresaDoPapel('ELET6'), 'AXIA'); assert.equal(empresaDoPapel('PETR4'), 'PETR');
});

test('proventos no pregão ex, na escala de hoje; JCP líquido; subscrição fora', () => {
  const datas = ['2025-01-02', '2025-01-03', '2025-01-06', '2026-02-02', '2026-02-03'];
  // Um desdobramento de 2 para 1 depois do primeiro provento: o ajustado vale metade do bruto até ali.
  const b = [20, 20, 10, 10, 10];
  const c = [10, 10, 10, 10, 10];
  const prov = { d: ['2025-01-02', '2025-01-03', '2026-02-02', '2025-01-06'], v: [1, 2, 1, 5], t: ['DIVIDENDO', 'JCP', 'JCP', 'SUBSCRICAO'] };
  const por = proventosPorPregao({ prov, datas, b, c, i0: 0 });
  perto(por[1], 1 * 0.5); // dividendo de R$ 1 na data com 02/01, ex no pregão seguinte, na escala de hoje
  perto(por[2], 2 * 0.85 * 0.5); // JCP de 2025 líquido de 15%
  perto(por[4], 1 * 0.825); // JCP de 2026 líquido de 17,5%
  assert.equal(Object.keys(por).length, 3, 'a subscrição não entra');
});

test('retorno sem as empresas: tira a parte delas pelo peso do fechamento anterior', () => {
  // Ibovespa +1%, uma empresa de 20% subiu 5%: o resto do índice ficou parado.
  perto(retornoSem(0.01, [{ w: 0.2, r: 0.05 }]), 0);
  // Duas empresas: (0,02 − 0,1×0,1 − 0,1×(−0,1)) / 0,8 = 0,025.
  perto(retornoSem(0.02, [{ w: 0.1, r: 0.1 }, { w: 0.1, r: -0.1 }]), 0.025);
  assert.equal(retornoSem(0.01, [{ w: 0.96, r: 0.01 }]), null, 'sobra pouco índice: não estima');
  perto(retornoSem(0.01, [{ w: null, r: 0.05 }]), 0.01); // sem peso no dia, fica o índice
});

test('P/L agregado: soma do valor sobre soma do lucro; prejuízo negativo; trava de peso', () => {
  // a = φ × valor, e = φ × lucro: (100 + 50) / (10 + 5) = 10.
  perto(plAgregado([{ W: 0.5, a: 100, e: 10 }, { W: 0.5, a: 50, e: 5 }]).pl, 10);
  // Um prejuízo entra negativo: 150 / (10 − 5) = 30.
  perto(plAgregado([{ W: 0.5, a: 100, e: 10 }, { W: 0.5, a: 50, e: -5 }]).pl, 30);
  assert.equal(plAgregado([{ W: 0.5, a: 100, e: -10 }, { W: 0.5, a: 50, e: 5 }]).pl, null, 'lucro somado negativo: sem P/L');
  // Peso hoje de 1% e 50% do valor no mês: sai, e o P/L é o do resto.
  const r = plAgregado([{ emp: 'X', W: 0.01, a: 100, e: 1 }, { emp: 'Y', W: 0.6, a: 60, e: 6 }, { emp: 'Z', W: 0.39, a: 40, e: 4 }]);
  assert.deepEqual(r.fora.map((x) => x.emp), ['X']);
  perto(r.pl, 10);
});

test('troca de CNPJ, meses e começo do P/L', () => {
  assert.equal(somarMeses('2013-11', 6), '2014-05');
  assert.equal(somarMeses('2025-07-01', 6), '2026-01');
  const ambev = { ate: '2013-11-08' };
  assert.equal(foraPorTroca(ambev, '2013-04'), true);
  assert.equal(foraPorTroca(ambev, '2014-05'), true);
  assert.equal(foraPorTroca(ambev, '2014-06'), false);
  const natura = { de: '2019-12-18', ate: '2025-07-01' };
  assert.equal(foraPorTroca(natura, '2019-11'), false);
  assert.equal(foraPorTroca(natura, '2022-01'), true);
  assert.equal(foraPorTroca(null, '2022-01'), false);
  // Começa onde nove dos doze meses seguintes têm 70% (o script ainda avança até o primeiro mês com número).
  const cob = [0.8, 0, 0, 0, 0.8, 0.8, 0.8, 0.8, 0.75, 0.6, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8];
  assert.equal(inicioDoPl(cob), 2);
  assert.equal(inicioDoPl([0, 0, 0, 0, ...new Array(12).fill(0.8)]), 1);
  assert.equal(inicioDoPl([0.5, 0.5]), -1);
  assert.equal(indiceAte(['2026-01-02', '2026-01-05'], '2026-01-04'), 0);
  assert.equal(indiceAte(['2026-01-02'], '2025-12-31'), -1);
});

test('exercício de 2009 entra na frente da base, só com o mesmo CNPJ e sem mexer na original', () => {
  const bruto = { empresas: { AAAA: { cnpj: '1', periodos: [{ fim: '2010-12-31', tipo: 'DFP' }] }, BBBB: { cnpj: '2', periodos: [{ fim: '2010-12-31' }] }, CCCC: { cnpj: '3', periodos: [{ fim: '2010-12-31' }] } } };
  const anterior = { empresas: { AAAA: { cnpj: '1', periodos: [{ fim: '2009-12-31', tipo: 'DFP' }] }, BBBB: { cnpj: '9', periodos: [{ fim: '2009-12-31' }] } } };
  const r = comExercicioAnterior(bruto, anterior);
  assert.deepEqual(r.empresas.AAAA.periodos.map((p) => p.fim), ['2009-12-31', '2010-12-31']);
  assert.deepEqual(r.empresas.BBBB.periodos.map((p) => p.fim), ['2010-12-31'], 'outro CNPJ no mesmo prefixo: fica de fora');
  assert.equal(r.empresas.CCCC, bruto.empresas.CCCC);
  assert.equal(bruto.empresas.AAAA.periodos.length, 1, 'a base original não muda');
  assert.equal(comExercicioAnterior(bruto, null), bruto, 'sem o arquivo de 2009, a base como está');
});
