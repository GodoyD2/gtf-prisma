import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bancosPublicos, resumoDaCota, nomeDoFundo } from '../scripts/site-rendafixa.mjs';

test('bancos: só os números, sem o nível do Research', () => {
  const g = { instituicoes: [
    { nome: 'Banco A', ativo: 10, basileia: 0.15, tier: 'Tier 1', nivel: 1, sinais: ['x'] },
    { nome: 'Banco B', ativo: 50, basileia: 0.12, tier: 'Tier 2' },
    { ativo: 99 },
  ] };
  const r = bancosPublicos(g);
  assert.deepEqual(r.map((b) => b.nome), ['Banco B', 'Banco A']);
  for (const b of r) for (const k of ['tier', 'nivel', 'sinais']) assert.ok(!(k in b), `vazou ${k}`);
  assert.equal(r[1].basileia, 0.15);
});

test('cota: retornos por janela e maior queda', () => {
  const d = []; const c = [];
  const t0 = Date.UTC(2025, 0, 2);
  for (let k = 0; k < 400; k++) { d.push(new Date(t0 + k * 86400000).toISOString().slice(0, 10)); c.push(k === 200 ? 80 : 100 + k * 0.1); }
  const r = resumoDaCota(d, c);
  assert.ok(r.a1 > 0 && r.m1 > 0);
  assert.ok(Math.abs(r.quedaMax - (80 / 119.9 - 1)) < 1e-9);
  assert.equal(r.ate, d.at(-1));
  assert.equal(resumoDaCota(['2026-01-01'], [1]), null);
});

test('nome do fundo sem o sufixo jurídico', () => {
  assert.equal(nomeDoFundo('DYNAMO COUGAR FUNDO DE INVESTIMENTO FINANCEIRO EM AÇÕES - RESPONSABILIDADE LIMITADA'), 'Dynamo Cougar');
  assert.equal(nomeDoFundo('SPX FALCON FIC DE FIF AÇÕES'), 'SPX Falcon');
});
