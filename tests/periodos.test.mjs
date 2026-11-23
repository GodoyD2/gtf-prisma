// Períodos de balanço do site (research/periodos.js): a grade de colunas da seção Resultados da página da ação.
// Pedido do dono em 23/11/2026, no gráfico da Micron: "quando coloco o anual, ele aparece 2 barras pra cada ano,
// mesma coisa pro lucro líquido. No trimestral também tá com algum bug". O exercício de 53 semanas fechou em
// 03/09/2026 e os outros em agosto; pelo mês da data, a grade desencontrava. Datas reais da SEC (cache/fichas.json).
// O arquivo não tem export: carrega como script comum no site e aqui entra só pelo efeito (globalThis.PrismaPeriodos).
import test from 'node:test';
import assert from 'node:assert/strict';
import '../research/periodos.js';

const { mesDoPeriodo, anoDoPeriodo, trimestreDoPeriodo, gradeDePeriodos, trimestresSeguidos } = globalThis.PrismaPeriodos;

const anual = (datas) => gradeDePeriodos(datas.map((fim) => ({ fim })), 12).map(({ p }) => `${anoDoPeriodo(p.fim)}${p.falta ? '·' : ''}`);
const tri = (datas) => gradeDePeriodos(datas.map((fim) => ({ fim })), 3).map(({ p }) => `${trimestreDoPeriodo(p.fim)}${p.falta ? '·' : ''}`);

test('Micron: um exercício por ano e um trimestre por coluna, sem coluna vazia', () => {
  assert.deepEqual(anual(['2017-08-31', '2018-08-30', '2019-08-29', '2020-09-03', '2021-09-02', '2022-09-01', '2023-08-31', '2024-08-29', '2025-08-28', '2026-09-03']),
    ['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2019', '2018', '2017']);
  assert.deepEqual(tri(['2023-11-30', '2024-02-29', '2024-05-30', '2024-08-29', '2024-11-28', '2025-02-27', '2025-05-29', '2025-08-28', '2025-11-27', '2026-02-26', '2026-05-28', '2026-09-03']),
    ['3T26', '2T26', '1T26', '4T25', '3T25', '2T25', '1T25', '4T24', '3T24', '2T24', '1T24', '4T23']);
  // A coluna leva o período inteiro, com os números dele.
  const [ult] = gradeDePeriodos([{ fim: '2025-08-28', receita: 37.38e9 }, { fim: '2026-09-03', receita: 133.19e9 }], 12);
  assert.equal(ult.p.receita, 133.19e9);
});

test('Cadence: o exercício que fechou em 02/01/2021 é o de 2020, e o de 01/01/2022, o de 2021', () => {
  assert.deepEqual(anual(['2016-12-31', '2017-12-30', '2018-12-29', '2019-12-28', '2021-01-02', '2022-01-01', '2022-12-31', '2023-12-31', '2024-12-31', '2025-12-31']),
    ['2025', '2024', '2023', '2022', '2021', '2020', '2019', '2018', '2017', '2016']);
  assert.equal(trimestreDoPeriodo('2021-01-02'), '4T20');
});

test('trimestres de 12 e 16 semanas (PepsiCo, Costco) e exercício que fecha em fevereiro (Dell) entram cada um na sua coluna', () => {
  // PepsiCo: o terceiro trimestre fecha em 05 a 07/09, e o último período é um deles.
  assert.deepEqual(tri(['2023-12-30', '2024-03-23', '2024-06-15', '2024-09-07', '2024-12-28', '2025-03-22', '2025-06-14', '2025-09-06', '2025-12-27', '2026-03-21', '2026-06-13', '2026-09-05']),
    ['3T26', '2T26', '1T26', '4T25', '3T25', '2T25', '1T25', '4T24', '3T24', '2T24', '1T24', '4T23']);
  // Costco: o quarto trimestre, de 16 semanas, fecha em 01/09 ou 30 e 31/08.
  assert.deepEqual(tri(['2023-11-26', '2024-02-18', '2024-05-12', '2024-09-01', '2024-11-24', '2025-02-16', '2025-05-11', '2025-08-31']),
    ['3T25', '2T25', '1T25', '4T24', '3T24', '2T24', '1T24', '4T23']);
  // Dell: exercício na sexta mais perto de 31/01, às vezes em fevereiro.
  assert.deepEqual(anual(['2022-01-28', '2023-02-03', '2024-02-02', '2025-01-31', '2026-01-30']), ['2026', '2025', '2024', '2023', '2022']);
});

test('como antes: trimestre que falta vira coluna vazia, e troca de exercício social fica na própria coluna', () => {
  assert.deepEqual(tri(['2025-03-31', '2025-09-30', '2025-12-31']), ['4T25', '3T25', '2T25·', '1T25']);
  assert.deepEqual(anual(['2022-12-31', '2024-12-31']), ['2024', '2023·', '2022']);
  // Exercício que passou de março para dezembro: os de março não são o exercício de dezembro de antes.
  assert.deepEqual(anual(['2019-03-31', '2020-03-31', '2020-12-31', '2021-12-31']), ['2021', '2020', '2020', '2019·', '2019']);
  const vazia = gradeDePeriodos([{ fim: '2025-03-31' }, { fim: '2025-09-30' }], 3)[1].p;
  assert.deepEqual(vazia, { fim: '2025-06-30', falta: true });
  assert.deepEqual(gradeDePeriodos([], 3), []);
});

test('mês, ano e trimestre do período: com o dia até 10, vale o mês anterior; sem o dia, o mês', () => {
  assert.equal(mesDoPeriodo('2026-09-03'), mesDoPeriodo('2026-08-31'));
  assert.equal(mesDoPeriodo('2026-09-11'), mesDoPeriodo('2026-09-30'));
  assert.equal(anoDoPeriodo('2026-09-03'), '2026');
  assert.equal(trimestreDoPeriodo('2025-10-02'), '3T25', 'Seagate');
  assert.equal(trimestreDoPeriodo('2025-09-30'), '3T25');
  assert.equal(trimestreDoPeriodo('2026-01-25'), '1T26');
  assert.equal(trimestreDoPeriodo('2026-09'), '3T26');
});

test('trimestres seguidos: um trimestre de 12 a 16 semanas não é buraco, um trimestre faltando é', () => {
  assert.ok(trimestresSeguidos('2026-05-28', '2026-09-03'), 'Micron, 14 semanas');
  assert.ok(trimestresSeguidos('2026-06-13', '2026-09-05'), 'PepsiCo, 12 semanas');
  assert.ok(trimestresSeguidos('2025-05-11', '2025-08-31'), 'Costco, 16 semanas');
  assert.ok(trimestresSeguidos('2026-01-30', '2026-05-01'), 'Dell');
  assert.ok(trimestresSeguidos('2025-12-31', '2026-03-31'));
  assert.ok(!trimestresSeguidos('2025-12-31', '2026-06-30'), 'falta o 1T');
  assert.ok(!trimestresSeguidos('2026-03-31', '2026-03-31'));
});
