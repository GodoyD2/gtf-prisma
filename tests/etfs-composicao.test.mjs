import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composicaoDoYahoo } from '../scripts/_composicao-etf.mjs';
import '../research/composicao.js';
const C = globalThis.PrismaComposicao;
const r = (raw) => ({ raw });
const resp = (t) => ({ quoteSummary: { result: [{ topHoldings: t }] } });

test('posições, setores e classes em fração, do maior para o menor', () => {
  const c = composicaoDoYahoo(resp({ stockPosition: r(0.99), cashPosition: r(0.01), bondPosition: r(0), holdings: [{ symbol: 'BBB', holdingName: 'B', holdingPercent: r(0.1) }, { symbol: 'AAA', holdingName: 'A', holdingPercent: r(0.3) }],
    sectorWeightings: [{ energy: r(0.2) }, { technology: r(0.8) }, { utilities: r(0) }] }));
  assert.deepEqual(c.posicoes.map((x) => x.s), ['AAA', 'BBB']);
  assert.equal(c.soma, 0.4);
  assert.deepEqual(c.setores.map((x) => x.n), ['Tecnologia', 'Energia']);
  assert.deepEqual(c.classes, { acoes: 0.99, caixa: 0.01 });
});
test('fundo de ouro volta zerado e não tem composição; posição acima de 100% não sai', () => {
  assert.equal(composicaoDoYahoo(resp({ stockPosition: r(0), holdings: [], sectorWeightings: [] })), null);
  assert.deepEqual(composicaoDoYahoo(resp({ stockPosition: r(1), holdings: [{ holdingName: 'A', holdingPercent: r(0.9) }, { holdingName: 'B', holdingPercent: r(0.9) }] })).posicoes, []);
  assert.equal(composicaoDoYahoo({}), null);
});
test('só o código americano igual ao de um BDR vira link, e bônus não mostra setor', () => {
  const por = C.papeisPorUs({ empresas: { NVDC34: { t: 'NVDC34', tipo: 'bdr', us: 'NVDA' }, VALE3: { t: 'VALE3', tipo: 'acao', us: 'VALE' } } });
  assert.deepEqual([...por], [['NVDA', 'NVDC34']]);
  const dd = { esc: (x) => x, num: (v, c) => v.toFixed(c), dataBr: (x) => x, t: 'X', linkAcao: (t) => `#/acao/${t}`, por };
  const h = C.html({ em: '2026-11-30T00:00:00Z', posicoes: [{ s: 'NVDA', n: 'NVIDIA', p: 0.1 }, { s: 'NVDA.X', n: 'Outra', p: 0.05 }], soma: 0.15, setores: [], classes: { acoes: 1 } }, dd);
  assert.equal((h.match(/#\/acao\//g) || []).length, 1);
  assert.ok(!C.html({ em: '2026-11-30', posicoes: [], setores: [{ n: 'Energia', p: 1 }], classes: { bonus: 0.98 } }, dd).includes('Setores'));
  assert.equal(C.html({ vazio: true }, dd), '');
});
