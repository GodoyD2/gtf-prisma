// Ibovespa no tempo (scripts/ibov-historico.mjs): peso com a quantidade de hoje, proventos no pregão ex, retorno
// "sem" as empresas escolhidas e o P/L agregado. Dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pesosComQuantidadeDeHoje, proventosPorPregao, retornoSem, plAgregado, foraPorTroca, somarMeses, inicioDoPl, indiceAte,
} from '../scripts/ibov-historico.mjs';

const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

test('peso com a quantidade de hoje: exato no dia da carteira, pelo preço antes dele', () => {
  // Papel A estreia no pregão 1; B tem preço desde o 0. Hoje (T = 3): A 60%, B 40%.
  const papeis = [
    { W: 0.6, i0: 1, c: [10, 12, 20] },
    { W: 0.4, i0: 0, c: [5, 5, 5, 10] },
  ];
  const { pesos, cobertura } = pesosComQuantidadeDeHoje(papeis, 3);
  perto(pesos[0][3], 0.6); perto(pesos[1][3], 0.4);
  // Quantidades: A 0,6/20 = 0,03; B 0,4/10 = 0,04. No pregão 1: A 0,03×10 = 0,3; B 0,04×5 = 0,2.
  perto(pesos[0][1], 0.6); perto(pesos[1][1], 0.4);
  // No pregão 0 só B tem preço: 100%, e a cobertura é o peso de hoje de quem tinha preço.
  assert.ok(Number.isNaN(pesos[0][0]));
  perto(pesos[1][0], 1);
  perto(cobertura[0], 0.4); perto(cobertura[3], 1);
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
