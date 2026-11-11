import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { blocoDePreload, blocoAtual } from '../scripts/modulepreload.mjs';

test('modulepreload do index.html em dia com os imports estáticos', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(blocoAtual(html), blocoDePreload(), 'rode node scripts/modulepreload.mjs');
});
