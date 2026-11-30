// Trimestre lido do balanço em 6-K (scripts/_trimestres-6k.mjs), com a DRE da Nu do 3T26 entregue à SEC em 12/11/2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lerBalanco6k, trimestresDos6k, candidatos6k, BALANCOS_6K } from '../scripts/_trimestres-6k.mjs';
const HTML = fs.readFileSync(new URL('./fixtures/nu-6k-3t26.html', import.meta.url), 'utf8');

test('lê a receita total e o lucro do acionista do 3T26', () => {
  const l = lerBalanco6k(HTML);
  assert.deepEqual(l.map((c) => [c.fim, c.meses, c.receita, c.lucro]), [['2026-09-30', 3, 5820364000, 1090836000], ['2025-09-30', 3, 4172716000, 782473000], ['2026-09-30', 9, 16301539000, 3023091000], ['2025-09-30', 9, 11088875000, 1976514000]]);
});
test('documento que não é o balanço devolve null', () => {
  assert.equal(lerBalanco6k('<p>In thousands</p><table><tr><td>Total revenue</td><td>1,000</td><td>2,000</td></tr></table>'), null);
  assert.equal(lerBalanco6k(HTML.replace(/thousands/i, 'millions')), null);
  assert.equal(lerBalanco6k(HTML.replace(/Nine-month/g, 'Other')), null);
});
const ano = (a, q, doze) => [[{ fim: `${a}-03-31`, meses: 3, receita: q, lucro: 1 }], [{ fim: `${a}-06-30`, meses: 3, receita: q, lucro: 1 }, { fim: `${a}-06-30`, meses: 6, receita: 2 * q, lucro: 2 }], [{ fim: `${a}-09-30`, meses: 3, receita: q, lucro: 1 }, { fim: `${a}-09-30`, meses: 9, receita: 3 * q, lucro: 3 }], [{ fim: `${a}-12-31`, meses: 12, receita: doze, lucro: 4 }]];
const sec = (a, r) => ({ fim: `${a}-12-31`, receita: r, lucro: 4 });
test('4T pela diferença; exercício que não bate sai; ano em curso só com dois conferidos', () => {
  const docs = [...ano(2023, 100, 410), ...ano(2024, 200, 820), ...ano(2025, 300, 1300), ...ano(2026, 400, 0).slice(0, 2)];
  const r = trimestresDos6k(docs, [sec(2023, 410), sec(2024, 820), sec(2025, 1200)]);
  const por = Object.fromEntries(r.trimestres.map((t) => [t.fim, t]));
  assert.equal(por['2023-12-31'].receita, 110); assert.equal(por['2025-06-30'].receita, null); assert.equal(por['2025-06-30'].lucro, 1);
  assert.equal(por['2026-06-30'].receita, 400);
  const s = trimestresDos6k([...ano(2024, 200, 820), ...ano(2026, 400, 0).slice(0, 1)], [sec(2024, 820)]);
  assert.ok(s.trimestres.every((t) => t.receita === null));
});
test('acumulado que não fecha derruba o ano', () => {
  const d = ano(2024, 200, 820); d[2][1].receita = 700;
  assert.ok(trimestresDos6k([...ano(2022, 1, 4), ...ano(2023, 1, 4), ...d], [sec(2022, 4), sec(2023, 4), sec(2024, 820)]).trimestres.filter((t) => t.fim.startsWith('2024')).every((t) => t.receita === null));
});
test('candidatos: pelo nome, ou recente com tamanho de balanço, e nunca o já lido', () => {
  const rec = { form: ['6-K', '6-K', '6-K', '20-F'], filingDate: ['2026-11-12', '2026-11-12', '2024-01-01', '2026-11-12'], accessionNumber: ['a', 'b', 'c', 'd'], primaryDocument: ['nufs3q26_6k.htm', 'x.htm', 'y.htm', 'nufs3q26_6k.htm'], size: [2e6, 2e6, 2e6, 2e6] };
  assert.deepEqual(candidatos6k(rec, BALANCOS_6K.NU, {}, '2026-11-30').map((x) => x.acc), ['a', 'b']);
  assert.deepEqual(candidatos6k(rec, BALANCOS_6K.NU, { a: 1 }, '2026-11-30').map((x) => x.acc), ['b']);
});
