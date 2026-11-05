import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL = 'https://research.teste';
process.env.SUPABASE_ANON_KEY = 'anon-teste';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'servico-teste';
process.env.PRISMA_SELLSIDE_PASTA = '/tmp/prisma-research-teste-sem-drive';
process.env.VERCEL = '1';
const chave = '2099-01/BTG/Cosan - BTG - 01-01-99.txt';
const macro = '2099-01/BTG/Macro/Brasil - BTG - 01-01-99.txt';
const usuarios = {
  autorizado: { id: 'a', email: 'asouza@brazilwealth.com.br' },
  restrito: { id: 'r', email: 'restrito@teste' },
};
globalThis.fetch = async (url, op = {}) => {
  const u = new URL(url);
  const ok = (dados) => ({ ok: true, status: 200, json: async () => dados });
  if (u.pathname === '/auth/v1/user') {
    const usuario = usuarios[String(op.headers?.Authorization || '').replace('Bearer ', '')];
    return usuario ? ok(usuario) : { ok: false, status: 401 };
  }
  if (u.searchParams.get('id') === 'eq.permissoes') return ok([{ payload: {
    usuarios: { 'restrito@teste': { areas: { ativo: false } } },
  } }]);
  if (u.searchParams.get('id') === 'eq.research:catalogo') return ok([{ payload: {
    geradoEm: '2099-01-02T00:00:00Z',
    itens: [
      { chave, tipo: 'empresa', alvo: 'Cosan', ticker: 'CSAN3', casa: 'BTG', dt: '2099-01-01' },
      { chave: macro, tipo: 'macro', alvo: 'Brasil', casa: 'BTG', dt: '2099-01-01' },
    ],
  } }]);
  throw new Error('Consulta inesperada no teste.');
};
const { default: relatorio } = await import('../api/relatorio-sellside.js');
const { default: ativo } = await import('../api/ativo.js');

async function executar(handler, query, token, method = 'GET') {
  const resultado = { headers: {} };
  const res = {
    setHeader(nome, valor) { resultado.headers[nome] = valor; },
    status(status) { resultado.status = status; return this; },
    json(body) { resultado.body = body; return this; },
    send(body) { resultado.body = body; return this; },
    redirect(status, url) { resultado.status = status; resultado.url = url; return this; },
  };
  await handler({ method, query, headers: token ? { authorization: `Bearer ${token}` } : {} }, res);
  return resultado;
}

test('biblioteca e abertura respeitam login e permissão da área de ações', async () => {
  for (const [handler, query] of [[ativo, { relatorios: '1' }], [relatorio, { chave, formato: 'json' }]]) {
    assert.equal((await executar(handler, query)).status, 401);
    assert.equal((await executar(handler, query, 'falso')).status, 401);
    assert.equal((await executar(handler, query, 'restrito')).status, 403);
    assert.equal((await executar(handler, query, 'autorizado')).status, 200);
  }
});

test('abertura autenticada resolve o Drive sem token na URL e inclui o ramo Macro', async () => {
  for (const k of [chave, macro]) {
    const r = await executar(relatorio, { chave: k, formato: 'json' }, 'autorizado');
    assert.equal(r.status, 200);
    assert.equal(r.body.tipo, 'drive');
    const u = new URL(r.body.url);
    assert.equal(u.hostname, 'drive.google.com');
    assert.ok(u.searchParams.get('q').includes(k.split('/').at(-1).replace('.txt', '')));
    assert.ok(!r.body.url.includes('autorizado'));
    assert.equal(r.body.caminho, undefined);
    assert.equal(r.headers['Cache-Control'], 'private, no-store');
  }
  assert.equal((await executar(relatorio, { chave }, 'autorizado')).status, 302);
});

test('arquivo fora do catálogo e travessia não abrem, mesmo com login', async () => {
  assert.equal((await executar(relatorio, { chave: chave.replace('Cosan', 'Inexistente') }, 'autorizado')).status, 404);
  for (const k of ['../../.env.local', '2099-01/BTG/../segredo.txt', '2099-01/BTG/Macro/../../segredo.txt', '/etc/segredo.txt']) {
    assert.equal((await executar(relatorio, { chave: k }, 'autorizado')).status, 400);
  }
  assert.equal((await executar(relatorio, { chave }, 'autorizado', 'POST')).status, 405);
});
