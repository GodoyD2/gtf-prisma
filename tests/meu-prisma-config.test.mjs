// Configuração pública da conta do site (api/meu-prisma-config.js): login em teste, chave pública e a
// exigência de conta para a Minha Carteira (desligada por padrão).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/meu-prisma-config.js';

const ANON = `x.${Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url')}.y`;
const SERVICO = `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.y`;
const NOMES = ['MEUPRISMA_SUPABASE_URL', 'MEUPRISMA_SUPABASE_ANON', 'MEUPRISMA_LOGIN_ABERTO', 'MEUPRISMA_EXIGIR_CONTA'];

function pedir(env, url = '/api/meu-prisma-config') {
  const antes = Object.fromEntries(NOMES.map((k) => [k, process.env[k]]));
  for (const k of NOMES) delete process.env[k];
  Object.assign(process.env, env);
  let corpo = null;
  const res = { setHeader() {}, status() { return this; }, json(j) { corpo = j; return this; } };
  try { handler({ url }, res); } finally {
    for (const k of NOMES) { if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; }
  }
  return corpo;
}
const BASE = { MEUPRISMA_SUPABASE_URL: 'https://exemplo.supabase.co/', MEUPRISMA_SUPABASE_ANON: ANON };

test('sem as variáveis, a página segue sem login', () => {
  assert.deepEqual(pedir({}), {});
});

test('login em teste: a configuração só sai para quem pede', () => {
  assert.deepEqual(pedir(BASE), { semLogin: 'login em teste' });
  assert.deepEqual(pedir(BASE, '/api/meu-prisma-config?teste=1'), { url: 'https://exemplo.supabase.co', anon: ANON, exigirConta: true });
  assert.deepEqual(pedir({ ...BASE, MEUPRISMA_LOGIN_ABERTO: '1', MEUPRISMA_EXIGIR_CONTA: '0' }), { url: 'https://exemplo.supabase.co', anon: ANON });
});

test('a chave de serviço nunca sai', () => {
  const r = pedir({ ...BASE, MEUPRISMA_SUPABASE_ANON: SERVICO, MEUPRISMA_LOGIN_ABERTO: '1' });
  assert.equal(r.anon, undefined);
  assert.ok(r.semLogin);
});

test('exigir conta: é o padrão com o login disponível, e a variável em 0 desliga', () => {
  assert.equal(pedir({ ...BASE, MEUPRISMA_LOGIN_ABERTO: '1' }).exigirConta, true);
  assert.equal(pedir({ ...BASE, MEUPRISMA_LOGIN_ABERTO: '1', MEUPRISMA_EXIGIR_CONTA: '0' }).exigirConta, undefined);
  // Login em teste e sem pedir: não vem configuração, então a página não tem como exigir nada.
  assert.equal(pedir({ ...BASE, MEUPRISMA_EXIGIR_CONTA: '1' }).exigirConta, undefined);
  assert.equal(pedir({ MEUPRISMA_EXIGIR_CONTA: '1' }).exigirConta, undefined);
});
