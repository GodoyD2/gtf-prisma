import test from 'node:test';
import assert from 'node:assert/strict';

// O "Apagar tudo" de Ajustes manda a base vazia. Vindo de quem não é administrador,
// o servidor só pode apagar o que aquele login tem direito de editar.
const linhas = new Map();
const usuarios = { 'tok-adm': { id: 'u-adm', email: 'asouza@brazilwealth.com.br' }, 'tok-cliente': { id: 'u-cliente', email: 'cliente@x' }, 'tok-edu': { id: 'u-edu', email: 'edu@x' } };
process.env.SUPABASE_URL = 'https://sb.teste';
process.env.SUPABASE_ANON_KEY = 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
globalThis.fetch = async (url, op = {}) => {
  const u = new URL(url);
  const ok = (corpo) => ({ ok: true, status: 200, json: async () => corpo, text: async () => '' });
  if (u.pathname === '/auth/v1/user') {
    const eu = usuarios[String(op.headers?.Authorization || '').replace('Bearer ', '')];
    return eu ? ok(eu) : { ok: false, status: 401, json: async () => ({}), text: async () => '' };
  }
  if (u.pathname === '/rest/v1/sx_base') {
    if (op.method === 'POST') { const b = JSON.parse(op.body); linhas.set(b.id, b); return ok(null); }
    const l = linhas.get(decodeURIComponent(u.searchParams.get('id').replace(/^eq\./, '')));
    return ok(l ? [{ payload: l.payload, atualizado_em: l.atualizado_em }] : []);
  }
  throw new Error(`fetch inesperado ${url}`);
};

const { lerBase, gravarBase } = await import('../api/_core.js');
const { esquecerPermissoes, PADRAO_INICIAL } = await import('../api/_permissoes.js');

const VAZIA = { versao: 1, carteiras: [], transacoes: [], preferencias: {} };

test('base vazia enviada por login restrito não apaga a base compartilhada', async () => {
  linhas.set('permissoes', { id: 'permissoes', payload: {
    versao: 1,
    padrao: { ...PADRAO_INICIAL, carteiras: [], editar: false, criar: false },
    usuarios: {
      'cliente@x': { ...PADRAO_INICIAL, carteiras: ['a'], editar: false, criar: false },
      'edu@x': { ...PADRAO_INICIAL, carteiras: ['a'], editar: true, criar: false },
    },
  } });
  esquecerPermissoes();

  const cheia = {
    carteiras: [{ id: 'a', nome: 'A' }, { id: 'b', nome: 'B' }],
    transacoes: [{ id: 't1', carteiraId: 'a' }, { id: 't2', carteiraId: 'b' }],
    preferencias: { metas: { metaCdi: 0.02 }, relatorioTextos: { a: { X: { tese: 'x' } }, b: { Y: { tese: 'y' } } } },
  };
  assert.equal((await gravarBase(cheia, { token: 'tok-adm' })).status, 200);

  // Só leitura: o "Apagar tudo" dela não muda nada.
  const cliente = (await lerBase({ token: 'tok-cliente' })).body;
  assert.deepEqual(cliente.carteiras.map((c) => c.id), ['a']);
  await gravarBase({ ...VAZIA, atualizadoEm: cliente.atualizadoEm, atualizadoEmPrivada: cliente.atualizadoEmPrivada }, { token: 'tok-cliente' });
  let guardada = linhas.get('default').payload;
  assert.deepEqual(guardada.carteiras.map((c) => c.id).sort(), ['a', 'b']);
  assert.deepEqual(guardada.transacoes.map((t) => t.id).sort(), ['t1', 't2']);
  assert.equal(guardada.preferencias.metas.metaCdi, 0.02);
  assert.ok(guardada.preferencias.relatorioTextos.a.X && guardada.preferencias.relatorioTextos.b.Y);

  // Quem edita só a carteira A consegue apagar a A, e nada além dela.
  const edu = (await lerBase({ token: 'tok-edu' })).body;
  await gravarBase({ ...VAZIA, atualizadoEm: edu.atualizadoEm, atualizadoEmPrivada: edu.atualizadoEmPrivada }, { token: 'tok-edu' });
  guardada = linhas.get('default').payload;
  assert.deepEqual(guardada.carteiras.map((c) => c.id), ['b']);
  assert.deepEqual(guardada.transacoes.map((t) => t.id), ['t2']);
  assert.equal(guardada.preferencias.metas.metaCdi, 0.02);
  assert.ok(guardada.preferencias.relatorioTextos.b.Y);
});
