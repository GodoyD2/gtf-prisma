import test from 'node:test';
import assert from 'node:assert/strict';

// Supabase simulado: tabela sx_base em memória e dois usuários de Auth.
const linhas = new Map();
const usuarios = { 'tok-ana': { id: 'u-ana', email: 'ana@x' }, 'tok-bia': { id: 'u-bia', email: 'bia@x' }, 'tok-adm': { id: 'u-adm', email: 'asouza@brazilwealth.com.br' }, 'tok-cai': { id: 'u-cai', email: 'cai@x' } };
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
  if (u.pathname === '/auth/v1/admin/users') return ok({ users: Object.values(usuarios).map((x) => ({ ...x, created_at: null })) });
  if (u.pathname === '/rest/v1/sx_base') {
    if (op.method === 'POST') { const b = JSON.parse(op.body); linhas.set(b.id, b); return ok(null); }
    const id = decodeURIComponent(u.searchParams.get('id').replace(/^eq\./, ''));
    const l = linhas.get(id);
    return ok(l ? [{ payload: l.payload, atualizado_em: l.atualizado_em }] : []);
  }
  throw new Error(`fetch inesperado ${url}`);
};

const { lerBase, gravarBase, executarAcessos, barrarArea, usuarioDoToken, autenticacaoConfigurada } = await import('../api/_core.js');
const { esquecerPermissoes } = await import('../api/_permissoes.js');

test('carteira privada só volta para o dono, e a compartilhada para todos', async () => {
  const daAna = {
    carteiras: [{ id: 'div', nome: 'Dividendos' }, { id: 'minha', nome: 'Minha', privada: true }],
    transacoes: [{ id: 't1', carteiraId: 'div' }, { id: 't2', carteiraId: 'minha' }],
    preferencias: { relatorioTextos: { minha: { x: 1 }, div: { y: 2 } } },
  };
  assert.equal((await gravarBase(daAna, { token: 'tok-ana' })).status, 200);

  // A linha compartilhada não carrega nada da privada.
  const comum = linhas.get('default').payload;
  assert.deepEqual(comum.carteiras.map((c) => c.id), ['div']);
  assert.deepEqual(comum.transacoes.map((t) => t.id), ['t1']);
  assert.equal(comum.preferencias.relatorioTextos.minha, undefined);

  const ana = (await lerBase({ token: 'tok-ana' })).body;
  assert.deepEqual(ana.carteiras.map((c) => c.id).sort(), ['div', 'minha']);
  assert.ok(ana.carteiras.find((c) => c.id === 'minha').privada);
  assert.equal(ana.transacoes.length, 2);

  const bia = (await lerBase({ token: 'tok-bia' })).body;
  assert.deepEqual(bia.carteiras.map((c) => c.id), ['div']);
  assert.equal(bia.transacoes.length, 1);

  // Bia grava a base dela (sem a da Ana) e a privada da Ana continua intacta.
  bia.carteiras.push({ id: 'dela', nome: 'Dela', privada: true });
  assert.equal((await gravarBase(bia, { token: 'tok-bia' })).status, 200);
  const anaDepois = (await lerBase({ token: 'tok-ana' })).body;
  assert.deepEqual(anaDepois.carteiras.map((c) => c.id).sort(), ['div', 'minha']);
  assert.deepEqual((await lerBase({ token: 'tok-bia' })).body.carteiras.map((c) => c.id).sort(), ['dela', 'div']);

  // Sem login não lê nada.
  assert.equal((await lerBase({ token: 'tok-falso' })).status, 401);
});

test('permissões: recorte de carteiras, só leitura, criação, bloqueio, áreas e tela de acessos', async () => {
  linhas.set('default', { id: 'default', payload: {
    carteiras: [{ id: 'a', nome: 'A' }, { id: 'b', nome: 'B' }, { id: 'c', nome: 'C' }],
    transacoes: [{ id: 'ta', carteiraId: 'a', qtd: 1 }, { id: 'tb', carteiraId: 'b', qtd: 1 }, { id: 'tc', carteiraId: 'c', qtd: 1 }],
    preferencias: {},
  }, atualizado_em: 'x1' });
  // Só administrador grava permissões.
  assert.equal((await executarAcessos({ method: 'PUT', body: {}, token: 'tok-ana' })).status, 403);
  const regra = {
    padrao: { carteiras: 'todas', editar: true, criar: true, areas: { carteiras: true, ativo: true, noticias: true, gerador: true, simulador: true, tradeIdeas: true } },
    usuarios: {
      'bia@x': { carteiras: ['a', 'b'], editar: false, criar: false, areas: { ativo: false } },
      'cai@x': { carteiras: ['a'], editar: true, criar: true },
      'ana@x': { bloqueado: true },
    },
  };
  assert.equal((await executarAcessos({ method: 'PUT', body: regra, token: 'tok-adm' })).status, 200);
  esquecerPermissoes();

  // Bloqueado não lê nada.
  assert.equal((await lerBase({ token: 'tok-ana' })).status, 403);

  // Bia vê A e B, só leitura; C nem chega.
  const bia = (await lerBase({ token: 'tok-bia' })).body;
  const compartilhadas = bia.carteiras.filter((c) => !c.privada);
  assert.deepEqual(compartilhadas.map((c) => c.id), ['a', 'b']);
  assert.ok(compartilhadas.every((c) => c.somenteLeitura));
  assert.ok(bia.carteiras.some((c) => c.id === 'dela' && !c.somenteLeitura), 'a privada dela continua editável');
  assert.deepEqual(bia.transacoes.map((t) => t.id), ['ta', 'tb']);
  assert.equal(bia.abas.ativo, false);
  assert.equal(bia.abas.acessos, false);
  // Tentativa de apagar e editar é ignorada; C continua intacta.
  await gravarBase({ ...bia, carteiras: bia.carteiras.filter((c) => c.privada), transacoes: [], atualizadoEm: 'x1' }, { token: 'tok-bia' });
  const depoisBia = linhas.get('default').payload;
  assert.deepEqual(depoisBia.carteiras.map((c) => c.id).sort(), ['a', 'b', 'c']);
  assert.equal(depoisBia.transacoes.length, 3);
  // Área barrada no servidor.
  assert.equal((await barrarArea({ token: 'tok-bia', area: 'ativo', usuarioDoToken, autenticacaoConfigurada })).status, 403);
  assert.equal(await barrarArea({ token: 'tok-bia', area: 'noticias', usuarioDoToken, autenticacaoConfigurada }), null);

  // Cai edita A e cria D; B e C ficam como estavam e D entra na lista dele.
  const carimbo = linhas.get('default').atualizado_em;
  const cai = (await lerBase({ token: 'tok-cai' })).body;
  assert.deepEqual(cai.carteiras.map((c) => c.id), ['a']);
  await gravarBase({ ...cai, atualizadoEm: carimbo, carteiras: [{ id: 'a', nome: 'A2' }, { id: 'd', nome: 'D' }], transacoes: [{ id: 'td', carteiraId: 'd' }] }, { token: 'tok-cai' });
  const depoisCai = linhas.get('default').payload;
  assert.deepEqual(depoisCai.carteiras.map((c) => `${c.id}:${c.nome}`).sort(), ['a:A2', 'b:B', 'c:C', 'd:D']);
  assert.deepEqual(depoisCai.transacoes.map((t) => t.id).sort(), ['tb', 'tc', 'td']);
  esquecerPermissoes();
  assert.deepEqual((await lerBase({ token: 'tok-cai' })).body.carteiras.map((c) => c.id).sort(), ['a', 'd']);

  // Administrador vê tudo e recebe a lista de logins.
  const tela = await executarAcessos({ method: 'GET', token: 'tok-adm' });
  assert.equal(tela.status, 200);
  assert.equal((await lerBase({ token: 'tok-adm' })).body.carteiras.length, 4);
});

test('aba desatualizada não apaga carteira privada importada por fora', async () => {
  const ana = (await lerBase({ token: 'tok-adm' })).body;
  // Importação direta no Supabase depois que a aba carregou (o caso da C1).
  const linha = [...linhas.keys()].find((k) => k === 'privado:u-adm');
  linhas.set('privado:u-adm', { id: 'privado:u-adm', payload: { versao: 1, carteiras: [{ id: 'c1', nome: 'C1' }], transacoes: [] }, atualizado_em: 'depois-da-importacao' });
  const r = await gravarBase({ ...ana, carteiras: ana.carteiras.filter((c) => !c.privada) }, { token: 'tok-adm' });
  assert.equal(r.status, 409);
  assert.equal(linhas.get('privado:u-adm').payload.carteiras[0].id, 'c1');
  // Recarregando, a aba pega o carimbo novo e grava normalmente.
  const nova = (await lerBase({ token: 'tok-adm' })).body;
  assert.ok(nova.carteiras.some((c) => c.id === 'c1'));
  assert.equal((await gravarBase(nova, { token: 'tok-adm' })).status, 200);
  assert.equal(linhas.get('privado:u-adm').payload.carteiras[0].id, 'c1');
  void linha;
});

test('carteira privada continua privada quando a gravação vem sem a marca (aba com código velho)', async () => {
  // Os dois carimbos (compartilhado e privado) vêm de uma leitura fresca, como numa aba recém-carregada:
  // o que se testa aqui é a marca que falta, não a aba desatualizada, que o carimbo já barra.
  const carimbos = async () => { const b = (await lerBase({ token: 'tok-adm' })).body; return { atualizadoEm: b.atualizadoEm, atualizadoEmPrivada: b.atualizadoEmPrivada }; };
  const ana = (await lerBase({ token: 'tok-adm' })).body;
  const base = { carteiras: [...ana.carteiras.filter((c) => !c.privada), { id: 'sigilo', nome: 'Sigilo', privada: true }], transacoes: [{ id: 's1', carteiraId: 'sigilo' }], preferencias: {} };
  assert.equal((await gravarBase({ ...base, ...(await carimbos()) }, { token: 'tok-adm' })).status, 200);
  // A aba velha manda a mesma carteira sem `privada`.
  const velha = { ...base, carteiras: base.carteiras.map(({ privada, ...c }) => c) };
  assert.equal((await gravarBase({ ...velha, ...(await carimbos()) }, { token: 'tok-adm' })).status, 200);
  assert.ok(!linhas.get('default').payload.carteiras.some((c) => c.id === 'sigilo'), 'não pode vazar para a compartilhada');
  assert.ok(linhas.get('privado:u-adm').payload.carteiras.some((c) => c.id === 'sigilo'));
  // `privada: false` explícito torna pública, e a marca não fica gravada na linha compartilhada.
  const publica = { ...base, carteiras: base.carteiras.map((c) => (c.id === 'sigilo' ? { ...c, privada: false } : c)) };
  assert.equal((await gravarBase({ ...publica, ...(await carimbos()) }, { token: 'tok-adm' })).status, 200);
  const naComum = linhas.get('default').payload.carteiras.find((c) => c.id === 'sigilo');
  assert.ok(naComum && !('privada' in naComum));
  assert.ok(!linhas.get('privado:u-adm').payload.carteiras.some((c) => c.id === 'sigilo'));
});
