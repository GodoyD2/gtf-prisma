// Simulador no site público atrás da conta grátis: o /api/simular aceita o token do site (Supabase "meu-prisma") além do
// login interno, e só ele aceita.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { autorizado } from '../api/simular.js';
import { usuarioDoSite } from '../api/_conta-site.js';

const req = (token) => ({ headers: token ? { authorization: `Bearer ${token}` } : {} });
const interno = async ({ token }) => (token === 'interno' ? null : { status: 401 }); // barrarArea: null é passar
const site = async (token) => (token === 'site' ? { id: 'x' } : null);
const deps = { autenticacaoConfigurada: () => true, barrarArea: interno, usuarioDoSite: site };

test('sem token: recusado', async () => {
  assert.equal(await autorizado(req(null), deps), false);
});
test('login interno: aceito', async () => {
  assert.equal(await autorizado(req('interno'), deps), true);
});
test('token da conta do site: aceito no simular', async () => {
  assert.equal(await autorizado(req('site'), deps), true);
});
test('token que nenhum dos dois reconhece: recusado', async () => {
  assert.equal(await autorizado(req('qualquer'), deps), false);
});

test('usuarioDoSite pergunta ao Supabase do site e exige id válido', async () => {
  const env = { MEUPRISMA_SUPABASE_URL: 'https://exemplo.supabase.co/', MEUPRISMA_SUPABASE_ANON: 'anon' };
  let pedido = null;
  const ok = async (url, op) => { pedido = { url, op }; return { ok: true, json: async () => ({ id: '0b3f2e1a-1111-4222-8333-944455556666', email: 'A@B.COM' }) }; };
  const u = await usuarioDoSite('tk', { env, fetchFn: ok });
  assert.deepEqual([u.id, u.email], ['0b3f2e1a-1111-4222-8333-944455556666', 'a@b.com']);
  assert.equal(pedido.url, 'https://exemplo.supabase.co/auth/v1/user');
  assert.equal(pedido.op.headers.Authorization, 'Bearer tk');
  assert.equal(await usuarioDoSite('tk', { env, fetchFn: async () => ({ ok: false }) }), null);
  assert.equal(await usuarioDoSite('tk', { env: {}, fetchFn: ok }), null, 'sem configuração, ninguém');
  assert.equal(await usuarioDoSite('', { env, fetchFn: ok }), null);
});

test('token do site em outra rota interna continua recusado: só o simular.js importa a conta do site', () => {
  const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const quem = [];
  for (const pasta of ['api', '.']) {
    for (const nome of fs.readdirSync(path.join(raiz, pasta))) {
      if (!/\.(m?js|cjs)$/.test(nome) || nome === '_conta-site.js') continue;
      const corpo = fs.readFileSync(path.join(raiz, pasta, nome), 'utf8');
      if (/_conta-site/.test(corpo)) quem.push(`${pasta}/${nome}`);
    }
  }
  assert.deepEqual(quem, ['api/simular.js']);
});
