import test from 'node:test';
import assert from 'node:assert/strict';
import { lerBase, lerTradeIdeas, gravarTradeIdeas } from '../api/_core.js';

test('Trade Ideas aceita qualquer usuário autenticado e recusa sessões ausentes ou inválidas', async () => {
  const chaves = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
  const antes = Object.fromEntries(chaves.map(chave => [chave, process.env[chave]]));
  const fetchOriginal = globalThis.fetch;
  const gravacoes = [];

  process.env.SUPABASE_URL = 'https://auth.example.test';
  process.env.SUPABASE_ANON_KEY = 'anon-teste';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'servico-teste';
  globalThis.fetch = async (url, options = {}) => {
    if (url.endsWith('/auth/v1/user')) {
      const token = options.headers.Authorization?.replace('Bearer ', '');
      const usuarios = { usuarioA: 'assessor@exemplo.com', usuarioB: 'analista@outraempresa.com' };
      return usuarios[token]
        ? Response.json({ id: token, email: usuarios[token] })
        : Response.json({ error: 'invalid_token' }, { status: 401 });
    }
    if (url.includes('id=eq.default')) return Response.json([{ payload: { carteiras: [], transacoes: [] } }]);
    // Linha das carteiras privadas do usuário: vazia neste teste.
    if (url.includes('id=eq.privado')) return Response.json([]);
    // Sem lista de permissões gravada: vale o padrão (tudo liberado).
    if (url.includes('id=eq.permissoes')) return Response.json([]);
    if (url.includes('id=eq.trade-ideas')) return Response.json([{ payload: { versao: 1, ideias: [{ id: 'exemplo' }] } }]);
    if (url.includes('on_conflict=id')) {
      gravacoes.push(JSON.parse(options.body));
      return new Response(null, { status: 204 });
    }
    throw new Error(`Chamada inesperada: ${url}`);
  };

  try {
    for (const token of ['usuarioA', 'usuarioB']) {
      const base = await lerBase({ token });
      assert.equal(base.status, 200);
      assert.equal(base.body.abas.tradeIdeas, true);
      assert.equal((await lerTradeIdeas({ token })).status, 200);
      assert.equal((await gravarTradeIdeas({ versao: 1, ideias: [] }, { token })).status, 200);
    }
    for (const token of [null, 'invalido']) {
      assert.equal((await lerBase({ token })).status, 401);
      assert.equal((await lerTradeIdeas({ token })).status, 401);
      assert.equal((await gravarTradeIdeas({ versao: 1, ideias: [] }, { token })).status, 401);
    }
    assert.equal(gravacoes.length, 2);
  } finally {
    globalThis.fetch = fetchOriginal;
    for (const chave of chaves) {
      if (antes[chave] === undefined) delete process.env[chave];
      else process.env[chave] = antes[chave];
    }
  }
});
