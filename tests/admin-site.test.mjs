// Painel de usuários do site (api/_admin-site.js): quem entra, o que a tela recebe e o que cada ação grava.
import test from 'node:test';
import assert from 'node:assert/strict';
import { executarAdmin, montarPainel, fimDoDia } from '../api/_admin-site.js';
import { executarAssinatura, temAcesso, nivelDe } from '../api/_assinaturas.js';

const servico = `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.y`;
const ENV = { MEUPRISMA_SUPABASE_URL: 'https://sb.test', MEUPRISMA_SUPABASE_ANON: 'anon', MEUPRISMA_SUPABASE_SERVICE: servico };
const AGORA = new Date('2026-11-26T15:00:00Z');
const UID_ADMIN = '11111111-1111-4111-8111-111111111111';
const UID_B = '22222222-2222-4222-8222-222222222222';

function banco({ admins = ['dono@x.com'], contas = [], linhas = [], usuarios = {} } = {}) {
  const gravados = [];
  const fetch = async (url, op = {}) => {
    const u = new URL(url);
    const json = (j, status = 200) => ({ ok: status < 300, status, json: async () => j });
    if (u.pathname === '/auth/v1/user') {
      const tok = (op.headers.Authorization || '').replace('Bearer ', '');
      return usuarios[tok] ? json(usuarios[tok]) : json({}, 401);
    }
    if (u.pathname === '/auth/v1/admin/users') return json({ users: contas });
    if (u.pathname === '/rest/v1/site_admins') {
      if (op.method === 'POST' || op.method === 'DELETE') { gravados.push({ tabela: 'site_admins', metodo: op.method, url, corpo: op.body && JSON.parse(op.body) }); return json(null, 201); }
      const eq = u.searchParams.get('email');
      const lista = admins.map((email) => ({ email }));
      return json(eq ? lista.filter((a) => `eq.${a.email}` === eq) : lista);
    }
    if (u.pathname === '/rest/v1/assinaturas') {
      if (op.method === 'POST' || op.method === 'PATCH') { gravados.push({ tabela: 'assinaturas', metodo: op.method, url, corpo: JSON.parse(op.body) }); return json(null, 201); }
      const eq = u.searchParams.get('guru_id');
      return json(eq ? linhas.filter((l) => `eq.${l.guru_id}` === eq) : linhas);
    }
    return json({}, 404);
  };
  return { fetch, gravados };
}
const pessoa = (id, email) => ({ id, email, email_confirmed_at: '2026-11-01T00:00:00Z' });
const USUARIOS = { tdono: pessoa(UID_ADMIN, 'dono@x.com'), toutro: pessoa(UID_B, 'outro@x.com') };

test('sem token, token inválido e quem não é administrador ficam de fora', async () => {
  const { fetch } = banco({ usuarios: USUARIOS });
  const pedir = (tok) => executarAdmin({ acao: 'admin-usuarios', cabecalhos: tok ? { authorization: `Bearer ${tok}` } : {} }, { env: ENV, fetch, agora: () => AGORA });
  assert.equal((await pedir(null)).status, 401);
  assert.equal((await pedir('nada')).status, 401);
  assert.equal((await pedir('toutro')).status, 403);
  assert.equal((await pedir('tdono')).status, 200);
});

test('e-mail não confirmado não vale como administrador, nem na lista fixa', async () => {
  const { fetch } = banco({ usuarios: { t: { id: UID_ADMIN, email: 'dono@x.com' } } });
  const r = await executarAdmin({ acao: 'admin-usuarios', cabecalhos: { authorization: 'Bearer t' } }, { env: { ...ENV, MEUPRISMA_ADMINS: 'dono@x.com' }, fetch, agora: () => AGORA });
  assert.equal(r.status, 403);
});

test('a rota de assinatura desvia as ações admin- para o painel', async () => {
  const { fetch } = banco({ usuarios: USUARIOS });
  const r = await executarAssinatura({ url: '/api/assinatura?acao=admin-usuarios', cabecalhos: { authorization: 'Bearer toutro' } }, { env: ENV, fetch, agora: () => AGORA });
  assert.equal(r.status, 403);
});

test('admin-eu: só o booleano, nunca erro; true só para administrador confirmado', async () => {
  const { fetch } = banco({ usuarios: { ...USUARIOS, tnc: { id: UID_B, email: 'dono@x.com' } } });
  const eu = (tok, env = ENV, f = fetch) => executarAssinatura({ url: '/api/assinatura?acao=admin-eu', cabecalhos: tok ? { authorization: `Bearer ${tok}` } : {} }, { env, fetch: f, agora: () => AGORA });
  for (const [tok, esperado] of [[null, false], ['nada', false], ['toutro', false], ['tnc', false], ['tdono', true]]) {
    const r = await eu(tok);
    assert.equal(r.status, 200);
    assert.deepEqual(r.corpo, { admin: esperado });
    assert.equal(r.cache, 'private, no-store');
  }
  // Sem a chave de serviço, ou com o banco fora do ar: falso, sem erro.
  const { MEUPRISMA_SUPABASE_SERVICE, ...semServico } = ENV;
  assert.deepEqual((await eu('tdono', semServico)).corpo, { admin: false });
  assert.deepEqual((await eu('tdono', ENV, async () => { throw new Error('fora'); })).corpo, { admin: false });
});

test('painel junta contas e assinaturas pelo id ou pelo e-mail confirmado', () => {
  const contas = [pessoa(UID_ADMIN, 'dono@x.com'), { ...pessoa(UID_B, 'b@x.com'), email_confirmed_at: null }];
  const linhas = [
    { guru_id: 'sub_1', email: 'dono@x.com', user_id: null, plano: 'pro', status: 'active', ate: null },
    { guru_id: 'sub_2', email: 'b@x.com', user_id: null, plano: 'investidor', status: 'active', ate: null },
    { guru_id: 'cortesia-1', email: 'c@x.com', plano: 'investidor', status: 'cortesia', ate: '2026-12-31T00:00:00Z', origem: 'manual' },
  ];
  const p = montarPainel(contas, linhas, [{ email: 'dono@x.com' }], new Set(), AGORA);
  const dono = p.usuarios.find((u) => u.email === 'dono@x.com');
  assert.equal(dono.nivel, 'pro');
  assert.equal(dono.admin, true);
  // E-mail não confirmado não casa pelo e-mail: a assinatura fica como "sem conta".
  assert.equal(p.usuarios.find((u) => u.id === UID_B).nivel, 'essencial');
  assert.equal(p.usuarios.filter((u) => u.semConta).length, 2);
  assert.deepEqual({ contas: p.resumo.contas, guru: p.resumo.guruAtivas, cortesias: p.resumo.cortesias }, { contas: 2, guru: 2, cortesias: 1 });
});

test('dar acesso grava uma cortesia na tabela de assinaturas, que o site lê como plano', async () => {
  const { fetch, gravados } = banco({ usuarios: USUARIOS });
  const r = await executarAdmin({ metodo: 'POST', acao: 'admin-conceder', cabecalhos: { authorization: 'Bearer tdono' }, corpo: { email: ' Fulano@X.com ', plano: 'pro', ate: '2026-12-31', nota: 'lançamento' } }, { env: ENV, fetch, agora: () => AGORA });
  assert.equal(r.status, 200);
  const l = gravados[0].corpo[0];
  assert.match(l.guru_id, /^cortesia-/);
  assert.equal(l.email, 'fulano@x.com');
  assert.equal(l.origem, 'manual');
  assert.equal(l.por, 'dono@x.com');
  assert.equal(l.ate, '2027-01-01T02:59:59.000Z');
  assert.equal(nivelDe([l], AGORA), 'pro');
  assert.equal(nivelDe([l], new Date('2027-01-02T00:00:00Z')), 'essencial');
  assert.equal(temAcesso({ ...l, ate: null }, AGORA), true);
});

test('dar acesso recusa plano, e-mail e data ruins', async () => {
  const { fetch } = banco({ usuarios: USUARIOS });
  const dar = (corpo) => executarAdmin({ metodo: 'POST', acao: 'admin-conceder', cabecalhos: { authorization: 'Bearer tdono' }, corpo }, { env: ENV, fetch, agora: () => AGORA });
  assert.equal((await dar({ email: 'a@x.com', plano: 'essencial' })).status, 422);
  assert.equal((await dar({ email: 'nao-e-email', plano: 'pro' })).status, 422);
  assert.equal((await dar({ email: 'a@x.com', plano: 'pro', ate: '2026-01-01' })).status, 422);
  assert.equal((await dar({ email: 'a@x.com', plano: 'pro', ate: '31/12/2026' })).status, 422);
});

test('encerrar só vale para cortesia; assinatura da Guru é bloqueada, e bloqueada não dá acesso', async () => {
  const linhas = [
    { guru_id: 'cortesia-1', email: 'a@x.com', plano: 'pro', status: 'cortesia', origem: 'manual' },
    { guru_id: 'sub_9', email: 'b@x.com', plano: 'pro', status: 'active', origem: 'guru' },
  ];
  const { fetch, gravados } = banco({ usuarios: USUARIOS, linhas });
  const agir = (acao, corpo) => executarAdmin({ metodo: 'POST', acao, cabecalhos: { authorization: 'Bearer tdono' }, corpo }, { env: ENV, fetch, agora: () => AGORA });
  assert.equal((await agir('admin-encerrar', { guruId: 'sub_9' })).status, 422);
  assert.equal((await agir('admin-encerrar', { guruId: 'cortesia-1' })).status, 200);
  assert.equal(gravados.at(-1).corpo.status, 'revogada');
  assert.equal((await agir('admin-bloquear', { guruId: 'sub_9', bloquear: true })).status, 200);
  assert.equal(gravados.at(-1).corpo.bloqueada, true);
  assert.equal(temAcesso({ ...linhas[1], bloqueada: true }, AGORA), false);
  assert.equal((await agir('admin-bloquear', { guruId: 'nao existe' })).status, 422);
});

test('administradores: inclui, não se remove a si mesmo nem o fixo', async () => {
  const { fetch, gravados } = banco({ usuarios: USUARIOS });
  const env = { ...ENV, MEUPRISMA_ADMINS: 'fixo@x.com' };
  const agir = (corpo) => executarAdmin({ metodo: 'POST', acao: 'admin-admins', cabecalhos: { authorization: 'Bearer tdono' }, corpo }, { env, fetch, agora: () => AGORA });
  assert.equal((await agir({ email: 'novo@x.com' })).status, 200);
  assert.equal(gravados.at(-1).corpo[0].email, 'novo@x.com');
  assert.equal((await agir({ email: 'dono@x.com', remover: true })).status, 422);
  assert.equal((await agir({ email: 'fixo@x.com', remover: true })).status, 422);
  assert.equal((await agir({ email: 'novo@x.com', remover: true })).status, 200);
});

test('fimDoDia: fim do dia em Brasília, vazio sem prazo, formato errado recusado', () => {
  assert.equal(fimDoDia(''), null);
  assert.equal(fimDoDia('2026-12-31'), '2027-01-01T02:59:59.000Z');
  assert.equal(fimDoDia('31/12/2026'), undefined);
});
