import test from 'node:test';
import assert from 'node:assert/strict';
import { modelo } from '../scripts/_doc-cobertura.mjs';
import { disclaimer, ANALISTAS, pct, bi } from '../scripts/_doc-research.mjs';

test('fluxo de caixa descontado: perpetuidade de Gordon e caminho até o valor por ação', () => {
  const p = { crescimento: [0, 0, 0], margemEbit: [0.2, 0.2, 0.2], daReceita: 0, capexReceita: [0, 0, 0], giroDaVariacao: 0, aliquota: 0, resultadoFinanceiroReceita: 0, minoritariosLucro: 0, payout: 0, wacc: 0.1, g: 0 };
  const base = { ano: 2025, receita: 100, dividaLiquida: 10, minoritarios: 0 };
  const m = modelo(p, base, 10);
  // fluxo constante de 20: o valor da firma é 20 / 10% = 200, menos 10 de dívida, 19 por ação
  assert.equal(m.dataAlvo, 2027);
  assert.ok(Math.abs(m.central.ev - 200) < 1e-9);
  assert.ok(Math.abs(m.central.porAcao - 19) < 1e-9);
  assert.equal(m.sensibilidade.length, 5);
});

test('disclaimer leva o nome do registro e só o CNPI-T ganha o parágrafo técnico', () => {
  assert.match(disclaimer({ analista: ANALISTAS.arthur, data: '2026-12-10' }), /Arthur Godoy Bezerra de Souza, CNPI-T/);
  assert.match(disclaimer({ analista: ANALISTAS.arthur, data: '2026-12-10' }), /habilitação em análise técnica/);
  assert.doesNotMatch(disclaimer({ analista: ANALISTAS.sandra, data: '2026-12-10' }), /análise técnica/);
});

test('formatos', () => {
  assert.equal(pct(0.123, 1, true), '+12,3%');
  assert.equal(bi(2.5e9), 'R$ 2,5 bi');
  assert.equal(bi(0), 'R$ 0');
});
