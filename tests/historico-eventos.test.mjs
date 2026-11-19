// Regras do arquivo de eventos do gráfico de cotação do site (scripts/historico-eventos.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frase, rotuloResultado, rotuloDoAjuste, ajustesDoPapel } from '../scripts/historico-eventos.mjs';

test('assunto em caixa alta vira frase; longo é cortado na palavra', () => {
  assert.equal(frase('CONTINUAÇÃO DO PLANO DE TRANSFORMAÇÃO DA ESTRUTURA DE CAPITAL'), 'Continuação do plano de transformação da estrutura de capital');
  assert.equal(frase('Pedido de Recuperação Judicial'), 'Pedido de Recuperação Judicial');
  assert.equal(frase('  - aumento de capital ; '), 'Aumento de capital');
  assert.equal(frase(''), '');
  const longo = frase('Aquisição '.repeat(30));
  assert.ok(longo.length <= 141 && longo.endsWith('…'));
});

test('resultado: trimestre no exercício de dezembro, data em quem fecha em outro mês', () => {
  assert.equal(rotuloResultado('2026-06-30', 'ITR'), 'Resultado do 2T26');
  assert.equal(rotuloResultado('2025-12-31', 'DFP'), 'Resultado do 4T25 e do ano');
  // São Martinho fecha em março: o 31/03 é o exercício, e o 31/12 não é "4T".
  assert.equal(rotuloResultado('2026-03-31', 'DFP', '03'), 'Resultado do exercício até 31/03/2026');
  assert.equal(rotuloResultado('2025-12-31', 'ITR', '03'), 'Resultado do trimestre até 31/12/2025');
});

test('evento de capital pela razão de preço do dia ex', () => {
  assert.equal(rotuloDoAjuste(0.25), 'Desdobramento de 1 para 4');
  assert.equal(rotuloDoAjuste(10), 'Grupamento de 10 para 1');
  assert.equal(rotuloDoAjuste(25), 'Grupamento de 25 para 1');
  assert.equal(rotuloDoAjuste(1 / 1.05), 'Bonificação de 5% em ações');
  assert.equal(rotuloDoAjuste(1 / 1.1), 'Bonificação de 10% em ações');
  assert.equal(rotuloDoAjuste(2 / 3), 'Bonificação de 50% em ações');
  assert.equal(rotuloDoAjuste(0.4), 'Desdobramento de 1 para 2,5');
  // Razão que não é redonda é emenda de papel herdado ou relação de troca, não evento.
  assert.equal(rotuloDoAjuste(1.0634), null);
  assert.equal(rotuloDoAjuste(0.937), null);
  assert.equal(rotuloDoAjuste(1), null);
});

test('os eventos que o histórico aplicou saem do salto do ajuste; perto da emenda ficam de fora', () => {
  const datas = ['2020-01-02', '2020-01-03', '2020-01-06', '2020-01-07', '2020-01-08', '2020-03-02', '2020-03-03'];
  // Desdobramento de 1 para 4 em 06/01: antes o ajuste é 0,25, depois 1. Em 03/03 uma emenda com razão torta.
  const serie = { i: 0, b: [40, 40, 10, 10, 10, 10, 9.4], c: [10, 10, 10, 10, 10, 10, 10], h: [{ t: 'XXXX3', de: '2019-01-01', ate: '2020-03-02' }] };
  assert.deepEqual(ajustesDoPapel(datas, serie).map(({ d, rotulo }) => [d, rotulo]), [['2020-01-06', 'Desdobramento de 1 para 4']]);
  assert.deepEqual(ajustesDoPapel(datas, null), []);
});
