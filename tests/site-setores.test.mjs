// Guias setoriais e temporada: medianas por setor (uma por empresa) e o resumo de modelo fixo do trimestre.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../research/setores.js';
import { resumoDoTrimestre, rotuloTri, trimestreDaTemporada, reais } from '../scripts/site-temporada.mjs';

const S = globalThis.PrismaSetores;

test('setores: BDR fora, uma linha por empresa (a classe mais líquida), mediana só de positivos onde pedido', () => {
  const lista = [{ t: 'ITUB4', s: 'Financeiro', liq: 10, vm: 3, ind: { pl: 8 } }, { t: 'ITUB3', s: 'Financeiro', liq: 1, vm: 3, ind: { pl: 9 } }, { t: 'BBAS3', s: 'Financeiro', liq: 5, vm: 2, ind: { pl: -4 } }, { t: 'JPMC34', tipo: 'bdr', s: 'Financeiro', ind: { pl: 12 } }];
  const [fin] = S.setoresDe(lista);
  assert.deepEqual(fin.emps.map((e) => e.t), ['ITUB4', 'BBAS3']);
  assert.equal(S.medianaDe(fin.emps, (e) => e.ind.pl, { positivo: true }), 8);
  assert.equal(S.slug('Petróleo, Gás e Biocombustíveis'), 'petroleo-gas-e-biocombustiveis');
});

test('temporada: trimestre, frases sem opinião e prejuízo dito como prejuízo', () => {
  assert.equal(rotuloTri('2026-09-30'), '3T26');
  assert.equal(trimestreDaTemporada(['2026-09-30', '2026-06-30', '2026-06-30', '2026-09-30', '2026-09-30']), '2026-09-30');
  const q = { fim: '2026-09-30', receita: 1.1e9, ebitda: 2.2e8, margemEbitda: 0.2, lucroControladores: -5e7, margemLiquida: -0.045 };
  const a = { fim: '2025-09-30', receita: 1e9, ebitda: 2e8, margemEbitda: 0.2, lucroControladores: 8e7 };
  const r = resumoDoTrimestre(q, a, { fim: '2026-06-30', receita: 1.1e9 });
  assert.match(r.texto, /receita foi de R\$ 1,1 bi no 3T26; subiu 10,0% sobre o 3T25 e ficou estável sobre o 2T26/);
  assert.match(r.texto, /prejuízo de R\$ 50 mi, contra lucro de R\$ 80 mi no 3T25/);
  assert.doesNotMatch(r.texto, /compra|venda|recomend|bom|ruim|forte|fraco/i);
  assert.equal(r.varLucro, null);
  assert.equal(resumoDoTrimestre({ ...q, ebitda: 5 }, a, null, { financeira: true }).numeros.ebitda, null);
  assert.equal(reais(-2.5e9), '-R$ 2,5 bi');
});
