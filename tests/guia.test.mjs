// Guia de Ações e Guia de BDRs em produção: rascunho e edições no sx_base, com as três áreas de acesso.
// Supabase e Auth simulados por fetch; nada sai desta máquina.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executarGuia, podeNoGuia, coberturaPublica } from '../api/_guia.js';
import { esquecerPermissoes, abasDo, PADRAO_INICIAL } from '../api/_permissoes.js';

const URL_BASE = 'https://guia.example.test';
const USUARIOS = {
  'tok-sem': 'semguia@exemplo.com',
  'tok-leitor': 'leitor@exemplo.com',
  'tok-editor': 'editor@exemplo.com',
  'tok-editor2': 'editora2@exemplo.com',
  'tok-pub': 'publicador@exemplo.com',
  'tok-adm': 'admin@exemplo.com',
  'tok-dono': 'asouza@brazilwealth.com.br',
  'tok-bloq': 'bloqueado@exemplo.com',
};
const PERMISSOES = {
  versao: 1,
  padrao: { ...PADRAO_INICIAL },
  usuarios: {
    'leitor@exemplo.com': { areas: { guia: true } },
    'editor@exemplo.com': { areas: { guiaEditar: true } },
    'editora2@exemplo.com': { areas: { guiaEditar: true } },
    'publicador@exemplo.com': { areas: { guiaPublicar: true } },
    'admin@exemplo.com': { admin: true },
    'bloqueado@exemplo.com': { bloqueado: true, areas: { guia: true, guiaEditar: true, guiaPublicar: true } },
  },
};

/** sx_base em memória, com o comportamento do PostgREST que o guia usa. */
const linhas = new Map();
const chamadas = [];
/** Antes de aplicar um PATCH no rascunho: simula outra sessão gravando no intervalo. */
let antesDoPatch = null;

const valorDoFiltro = (u, campo) => {
  const v = u.searchParams.get(campo);
  return v == null ? null : v.replace(/^(eq|like)\./, '');
};
function selecionar(linha, select) {
  if (!select || select === '*') return linha;
  const saida = {};
  for (const parte of select.split(',')) {
    const [alias, expr] = parte.includes(':') ? parte.split(':') : [parte, parte];
    if (expr === 'payload') saida[alias] = linha.payload;
    else if (expr === 'atualizado_em') saida[alias] = linha.atualizado_em;
    else if (expr === 'id') saida[alias] = linha.id;
    else if (expr.startsWith('payload->>')) { const v = linha.payload?.[expr.slice(10)]; saida[alias] = v == null ? null : String(v); }
    else if (expr.startsWith('payload->')) saida[alias] = linha.payload?.[expr.slice(9)] ?? null;
  }
  return saida;
}

async function fetchFalso(url, opcoes = {}) {
  const metodo = opcoes.method || 'GET';
  if (url.endsWith('/auth/v1/user')) {
    const token = opcoes.headers?.Authorization?.replace('Bearer ', '');
    return USUARIOS[token] ? Response.json({ id: `id-${token}`, email: USUARIOS[token] }) : Response.json({ error: 'invalid' }, { status: 401 });
  }
  const u = new URL(url);
  if (!u.pathname.endsWith('/rest/v1/sx_base')) throw new Error(`Chamada inesperada: ${url}`);
  chamadas.push({ metodo, url, prefer: opcoes.headers?.Prefer || '', corpo: opcoes.body ? JSON.parse(opcoes.body) : null });
  const id = valorDoFiltro(u, 'id');
  if (metodo === 'GET') {
    if (id === 'permissoes') return Response.json([{ payload: PERMISSOES }]);
    if (u.searchParams.get('id')?.startsWith('like.')) {
      const prefixo = id.replace(/\*$/, '');
      return Response.json([...linhas.values()].filter((l) => l.id.startsWith(prefixo)).map((l) => selecionar(l, u.searchParams.get('select'))));
    }
    const l = linhas.get(id);
    return Response.json(l ? [selecionar(l, u.searchParams.get('select'))] : []);
  }
  if (metodo === 'POST') {
    const corpo = JSON.parse(opcoes.body);
    const upsert = /merge-duplicates/.test(opcoes.headers?.Prefer || '');
    if (linhas.has(corpo.id) && !upsert) return Response.json({ code: '23505', message: 'duplicate key' }, { status: 409 });
    linhas.set(corpo.id, structuredClone(corpo));
    return /return=representation/.test(opcoes.headers?.Prefer || '') ? Response.json([corpo], { status: 201 }) : new Response(null, { status: 201 });
  }
  if (metodo === 'PATCH') {
    if (antesDoPatch && id === 'guia:rascunho') antesDoPatch();
    const l = linhas.get(id);
    const carimbo = valorDoFiltro(u, 'atualizado_em');
    if (!l || (carimbo !== null && l.atualizado_em !== carimbo)) return Response.json([]);
    const corpo = JSON.parse(opcoes.body);
    const nova = { ...l, ...structuredClone(corpo) };
    linhas.set(id, nova);
    return Response.json([nova]);
  }
  return Response.json({ message: 'método não simulado' }, { status: 405 });
}

const CHAVES = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'GUIA_DIR', 'VERCEL'];
const antes = Object.fromEntries(CHAVES.map((c) => [c, process.env[c]]));
const fetchOriginal = globalThis.fetch;

test.before(() => {
  process.env.SUPABASE_URL = URL_BASE;
  process.env.SUPABASE_ANON_KEY = 'anon-teste';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'servico-teste';
  delete process.env.GUIA_DIR;
  delete process.env.VERCEL;
  globalThis.fetch = fetchFalso;
});
test.after(() => {
  globalThis.fetch = fetchOriginal;
  for (const c of CHAVES) { if (antes[c] === undefined) delete process.env[c]; else process.env[c] = antes[c]; }
});
test.beforeEach(() => { linhas.clear(); chamadas.length = 0; antesDoPatch = null; esquecerPermissoes(); });

const ler = (token, query = {}) => executarGuia({ acao: 'ler', method: 'GET', query, token });
const editar = (token, ops, extra = {}) => executarGuia({ acao: 'editar', method: 'POST', body: { ops, ...extra }, token });
const publicar = (token, body = {}) => executarGuia({ acao: 'publicar', method: 'POST', body, token });
const rascunho = () => linhas.get('guia:rascunho')?.payload;

test('as três áreas do guia nascem fechadas e o menu acompanha quem edita ou publica', () => {
  assert.equal(PADRAO_INICIAL.areas.guia, false);
  assert.equal(PADRAO_INICIAL.areas.guiaEditar, false);
  assert.equal(PADRAO_INICIAL.areas.guiaPublicar, false);
  assert.equal(abasDo({ areas: { guiaEditar: true } }).guia, true);
  assert.equal(abasDo({ areas: {} }).guia, false);
  assert.equal(abasDo({ admin: true }).guiaPublicar, true);
  assert.deepEqual(podeNoGuia({ areas: { guia: true } }), { ver: true, rascunho: false, editar: false, publicar: false });
  assert.deepEqual(podeNoGuia({ areas: { guiaPublicar: true } }), { ver: true, rascunho: true, editar: false, publicar: true });
  assert.deepEqual(podeNoGuia({ fixo: true, admin: true, areas: {} }), { ver: true, rascunho: true, editar: true, publicar: true });
  assert.equal(podeNoGuia({ bloqueado: true, admin: true }).ver, false);
});

test('matriz de permissões: cada ação conferida no servidor', async () => {
  // Sem login, login sem a área e login bloqueado não chegam a nada.
  for (const [token, status] of [[null, 401], ['invalido', 401], ['tok-sem', 403], ['tok-bloq', 403]]) {
    assert.equal((await ler(token)).status, status, `ler ${token}`);
    assert.equal((await editar(token, [{ p: 'ITUB4', campo: 'rec', valor: 'COMPRA' }])).status, status, `editar ${token}`);
    assert.equal((await publicar(token)).status, status, `publicar ${token}`);
    assert.equal((await executarGuia({ acao: 'casas', method: 'GET', query: { ticker: 'ITUB4' }, token })).status, status, `casas ${token}`);
  }
  assert.equal(linhas.size, 0, 'nada gravado por quem foi barrado');
  // A resposta barrada não traz dado do guia.
  const barrada = await ler('tok-sem');
  assert.deepEqual(Object.keys(barrada.body).sort(), ['erro', 'semAcesso']);

  // Leitor: sem edição publicada, 404 declarado; não lê o rascunho nem edita nem publica.
  const semEdicao = await ler('tok-leitor');
  assert.equal(semEdicao.status, 404);
  assert.equal(semEdicao.body.semEdicao, true);
  assert.equal((await editar('tok-leitor', [{ p: 'ITUB4', campo: 'rec', valor: 'COMPRA' }])).status, 403);
  assert.equal((await publicar('tok-leitor')).status, 403);

  // Editor lê o rascunho e edita, mas não publica.
  const doEditor = await ler('tok-editor');
  assert.equal(doEditor.status, 200);
  assert.equal(doEditor.body.estado, 'rascunho');
  assert.equal(doEditor.body.papel, 'editor');
  assert.ok(doEditor.body.linhas.length > 50);
  assert.equal((await editar('tok-editor', [{ p: 'ITUB4', campo: 'rec', valor: 'COMPRA' }, { p: 'ITUB4', campo: 'nota', valor: 'interna' }])).status, 200);
  assert.equal((await publicar('tok-editor')).status, 403);
  assert.ok(!linhas.has('guia:edicao:2026-11') && ![...linhas.keys()].some((k) => k.startsWith('guia:edicao:')));

  // Publicador sem guiaEditar: vê o rascunho e publica, não edita.
  const doPublicador = await ler('tok-pub');
  assert.equal(doPublicador.body.papel, 'publicador');
  assert.equal(doPublicador.body.pode.editar, false);
  assert.equal((await editar('tok-pub', [{ p: 'ITUB4', campo: 'rec', valor: 'VENDA' }])).status, 403);
  const pub = await publicar('tok-pub');
  assert.equal(pub.status, 200, JSON.stringify(pub.body));
  const id = pub.body.edicao.id;
  assert.equal(linhas.get(`guia:edicao:${id}`).payload.por, 'publicador@exemplo.com');

  // Leitor agora vê a edição publicada, sem nota interna, sem registro e sem e-mail de quem editou.
  const doLeitor = await ler('tok-leitor');
  assert.equal(doLeitor.status, 200);
  assert.equal(doLeitor.body.estado, 'publicada');
  assert.equal(doLeitor.body.papel, 'leitor');
  assert.equal(doLeitor.body.pode.rascunho, false);
  assert.deepEqual(doLeitor.body.log, []);
  const itub = doLeitor.body.linhas.find((l) => l.t === 'ITUB4');
  assert.equal(itub.rec, 'COMPRA');
  assert.equal(itub.nota, '');
  assert.ok(!JSON.stringify(doLeitor.body).includes('interna'));
  assert.ok(!JSON.stringify(doLeitor.body).includes('editor@exemplo.com'));
  // E a pedida explícita da edição sai igual.
  assert.equal((await ler('tok-leitor', { edicao: id })).body.linhas.find((l) => l.t === 'ITUB4').nota, '');
  // Quem edita vê a mesma edição com a nota.
  assert.equal((await ler('tok-editor', { edicao: id })).body.linhas.find((l) => l.t === 'ITUB4').nota, 'interna');

  // Administrador e o dono (fixo) têm as três, sem regra própria de guia.
  for (const token of ['tok-adm', 'tok-dono']) {
    const r = await ler(token);
    assert.equal(r.status, 200, token);
    assert.equal(r.body.papel, 'publicador', token);
    assert.equal(r.body.estado, 'rascunho', token);
    assert.equal((await editar(token, [{ p: 'BBDC4', campo: 'rec', valor: 'NEUTRO' }])).status, 200, token);
  }
});

test('quem assina o registro é o login do token, nunca o corpo', async () => {
  const r = await editar('tok-editor', [
    { p: 'VIVT3', campo: 'rec', valor: 'COMPRA', por: 'forjado@x.com' },
    { p: 'VIVT3', campo: 'alvo', valor: 40, fonte: { tipo: 'proprio' }, por: 'forjado@x.com' },
  ], { por: 'forjado@x.com', email: 'forjado@x.com' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const salvo = rascunho();
  assert.ok(salvo.log.length >= 2);
  assert.ok(salvo.log.every((e) => e.por === 'editor@exemplo.com'));
  assert.equal(salvo.papeis.VIVT3.alvo.por, 'editor@exemplo.com');
  assert.ok(!JSON.stringify(linhas.get('guia:rascunho')).includes('forjado'));
});

test('gravação carimbada: a primeira insere, as seguintes só com o carimbo lido', async () => {
  assert.equal((await editar('tok-editor', [{ p: 'ITUB4', campo: 'rec', valor: 'COMPRA' }])).status, 200);
  const criacao = chamadas.find((c) => c.metodo === 'POST' && c.corpo?.id === 'guia:rascunho');
  assert.ok(criacao, 'rascunho novo entra por POST');
  assert.ok(!/merge-duplicates/.test(criacao.prefer), 'sem upsert: criação concorrente leva 409 do banco');
  const carimbo1 = linhas.get('guia:rascunho').atualizado_em;

  assert.equal((await editar('tok-editor', [{ p: 'BBDC4', campo: 'rec', valor: 'VENDA' }])).status, 200);
  const patch = chamadas.filter((c) => c.metodo === 'PATCH').at(-1);
  assert.ok(patch.url.includes(`atualizado_em=eq.${encodeURIComponent(carimbo1)}`), 'PATCH condicionado ao carimbo lido');
  assert.ok(linhas.get('guia:rascunho').atualizado_em > carimbo1, 'carimbo novo depois do lido');
  // Nunca há gravação de rascunho por upsert.
  assert.ok(!chamadas.some((c) => c.metodo === 'POST' && c.corpo?.id === 'guia:rascunho' && /merge-duplicates/.test(c.prefer)));
});

test('outra sessão gravou no intervalo: reaplica sobre o novo e não desfaz a gravação dela', async () => {
  assert.equal((await editar('tok-editor', [{ p: 'ITUB4', campo: 'rec', valor: 'COMPRA' }])).status, 200);
  let vezes = 0;
  antesDoPatch = () => {
    if (vezes++) return;
    // A editora 2 grava SBSP3 entre a leitura e a gravação do editor.
    const l = linhas.get('guia:rascunho');
    const payload = structuredClone(l.payload);
    payload.papeis.SBSP3 = { rec: 'NEUTRO', alvo: null, nota: '', conf: false, manual: {} };
    payload.log.unshift({ em: new Date().toISOString(), por: 'editora2@exemplo.com', p: 'SBSP3', campo: 'rec', de: null, para: 'NEUTRO' });
    linhas.set('guia:rascunho', { ...l, payload, atualizado_em: new Date(Date.parse(l.atualizado_em) + 5000).toISOString() });
  };
  const r = await editar('tok-editor', [{ p: 'BBDC4', campo: 'rec', valor: 'VENDA' }]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const salvo = rascunho();
  assert.equal(salvo.papeis.SBSP3.rec, 'NEUTRO', 'a gravação da outra sessão ficou');
  assert.equal(salvo.papeis.BBDC4.rec, 'VENDA');
  assert.equal(salvo.papeis.ITUB4.rec, 'COMPRA');
  assert.deepEqual(salvo.log.map((e) => e.p), ['BBDC4', 'SBSP3', 'ITUB4']);
  assert.ok(vezes >= 2, 'houve uma segunda tentativa');
});

test('conflito que não passa: 409 e nada gravado por cima', async () => {
  assert.equal((await editar('tok-editor', [{ p: 'ITUB4', campo: 'rec', valor: 'COMPRA' }])).status, 200);
  antesDoPatch = () => {
    const l = linhas.get('guia:rascunho');
    linhas.set('guia:rascunho', { ...l, atualizado_em: new Date(Date.parse(l.atualizado_em) + 1000).toISOString() });
  };
  const r = await editar('tok-editor', [{ p: 'ITUB4', campo: 'rec', valor: 'VENDA' }]);
  assert.equal(r.status, 409);
  assert.equal(rascunho().papeis.ITUB4.rec, 'COMPRA');

  // Rascunho criado por outra sessão entre a leitura (vazia) e o POST: 409 do banco, sem sobrescrever.
  linhas.clear();
  const fetchAntes = globalThis.fetch;
  let criouNoMeio = false;
  globalThis.fetch = async (url, opcoes = {}) => {
    if ((opcoes.method || 'GET') === 'POST' && !criouNoMeio && String(url).includes('/rest/v1/sx_base') && JSON.parse(opcoes.body).id === 'guia:rascunho') {
      criouNoMeio = true;
      linhas.set('guia:rascunho', { id: 'guia:rascunho', payload: { versao: 1, papeis: { SBSP3: { rec: 'NEUTRO' } }, log: [] }, atualizado_em: '2026-11-10T12:00:00.000Z' });
      antesDoPatch = () => { const l = linhas.get('guia:rascunho'); linhas.set('guia:rascunho', { ...l, atualizado_em: new Date(Date.parse(l.atualizado_em) + 1000).toISOString() }); };
    }
    return fetchAntes(url, opcoes);
  };
  try {
    const r2 = await editar('tok-editor', [{ p: 'ITUB4', campo: 'rec', valor: 'VENDA' }]);
    assert.equal(r2.status, 409);
    assert.equal(rascunho().papeis.SBSP3.rec, 'NEUTRO');
    assert.equal(rascunho().papeis.ITUB4, undefined);
  } finally {
    globalThis.fetch = fetchAntes;
  }
});

test('edição publicada só se insere: id repetido é 409 e o congelado não muda', async () => {
  assert.equal((await editar('tok-adm', [{ p: 'ITUB4', campo: 'rec', valor: 'COMPRA' }, { p: 'ITUB4', campo: 'conf', valor: true }])).status, 200);
  const r = await publicar('tok-adm');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.edicao.id;
  const chave = `guia:edicao:${id}`;
  const congelada = structuredClone(linhas.get(chave));
  assert.equal(congelada.payload.linhas.find((l) => l.t === 'ITUB4').rec, 'COMPRA');
  assert.equal(congelada.payload.resumo.companhias, congelada.payload.linhas.length);
  // O rascunho segue: recomendação fica, marca de conferida e registro recomeçam.
  assert.equal(rascunho().papeis.ITUB4.rec, 'COMPRA');
  assert.equal(rascunho().papeis.ITUB4.conf, false);
  assert.deepEqual(rascunho().log, []);

  // Mudar o rascunho e publicar de novo o MESMO mês: o banco recusa.
  assert.equal((await editar('tok-adm', [{ p: 'ITUB4', campo: 'rec', valor: 'VENDA' }])).status, 200);
  const repetida = await publicar('tok-adm', { id });
  assert.equal(repetida.status, 409);
  assert.equal(repetida.body.edicao, id);
  assert.deepEqual(linhas.get(chave), congelada, 'a edição congelada continua byte a byte');

  // Edição anterior à última também é recusada, e revisão fora de sequência também.
  const [ano, mes] = id.split('-').map(Number);
  const antesDela = mes === 1 ? `${ano - 1}-12` : `${ano}-${String(mes - 1).padStart(2, '0')}`;
  assert.equal((await publicar('tok-adm', { id: antesDela })).status, 409);
  assert.equal((await publicar('tok-adm', { id: `${id}-r3` })).status, 409);
  // A revisão seguinte da última entra como linha nova, sem tocar a original.
  const rev = await publicar('tok-adm', { id: `${id}-r2` });
  assert.equal(rev.status, 200, JSON.stringify(rev.body));
  assert.equal(linhas.get(`${chave}-r2`).payload.linhas.find((l) => l.t === 'ITUB4').rec, 'VENDA');
  assert.deepEqual(linhas.get(chave), congelada);
  assert.equal((await ler('tok-leitor')).body.edicao.id, `${id}-r2`, 'leitor vê a revisão mais nova');

  // Edições: só POST sem merge, nunca PATCH nem DELETE.
  const nasEdicoes = chamadas.filter((c) => c.url.includes(encodeURIComponent('guia:edicao:')) || c.corpo?.id?.startsWith?.('guia:edicao:'));
  assert.ok(nasEdicoes.some((c) => c.metodo === 'POST'));
  assert.ok(nasEdicoes.every((c) => c.metodo === 'GET' || (c.metodo === 'POST' && !/merge-duplicates/.test(c.prefer))));
});

test('sem Supabase (servidor local) grava em arquivo, com as mesmas travas', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'guia-teste-'));
  const salvos = Object.fromEntries(['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'].map((c) => [c, process.env[c]]));
  for (const c of Object.keys(salvos)) delete process.env[c];
  process.env.GUIA_DIR = pasta;
  try {
    const r = await editar(null, [{ p: 'ITUB4', campo: 'rec', valor: 'COMPRA' }]);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const local = JSON.parse(fs.readFileSync(path.join(pasta, 'guia.json'), 'utf8'));
    assert.equal(local.papeis.ITUB4.rec, 'COMPRA');
    assert.equal(local.log[0].por, 'preview');
    const p1 = await publicar(null);
    assert.equal(p1.status, 200, JSON.stringify(p1.body));
    assert.equal((await publicar(null, { id: p1.body.edicao.id })).status, 409);
    assert.equal((await ler(null, { edicao: p1.body.edicao.id })).body.estado, 'publicada');
  } finally {
    delete process.env.GUIA_DIR;
    for (const [c, v] of Object.entries(salvos)) process.env[c] = v;
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------ Guia de BDRs (13/11/2026)

const lerB = (token, query = {}) => executarGuia({ acao: 'ler', livro: 'bdrs', method: 'GET', query, token });
const editarB = (token, ops) => executarGuia({ acao: 'editar', livro: 'bdrs', method: 'POST', body: { ops }, token });
const publicarB = (token, body = {}) => executarGuia({ acao: 'publicar', livro: 'bdrs', method: 'POST', body, token });

test('Guia de BDRs: todo BDR com página no site, as mesmas áreas e linhas próprias no sx_base', async (t) => {
  // O universo versionado pode ser de antes da regra nova da base (23/11/2026); a rodada da noite o regrava na pasta de trabalho.
  const deHoje = JSON.parse(fs.readFileSync(new URL('../cache/universo.json', import.meta.url), 'utf8')).empresas;
  const papeis = new Set(Object.values(deHoje).map((e) => e.ticker));
  if (!papeis.has('SPCX34') || !papeis.has('ANTH34')) return t.skip('cache/universo.json desta cópia é de antes de 23/11/2026 (sem SPCX34 e ANTH34): rode npm run universo ou copie o da pasta de trabalho');
  const r = await lerB('tok-adm');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.livro, 'bdrs');
  // Desde 25/11/2026 a cobertura é a regra do site (volume médio de R$ 200 mil por dia), não a lista dos 50.
  assert.ok(r.body.linhas.length > 80, `${r.body.linhas.length} linhas`);
  // Os que o dono tirou em 25/11/2026 não voltam nem com volume nem com recomendação gravada.
  for (const t of ['D1DG34', 'F1TN34', 'N2ET34', 'N1OW34', 'RYTT34', 'BCSA34']) assert.equal(r.body.linhas.some((l) => l.t === t), false, t);
  const tickers = new Set(r.body.linhas.map((l) => l.t));
  for (const t of ['NVDC34', 'DISB34', 'MSCD34', 'WALM34', 'JNJB34', 'SPCX34', 'ANTH34']) assert.equal(tickers.has(t), true, t);
  assert.ok(r.body.linhas.every((l) => l.liq >= 200_000), 'sem posição da equipe, só entra quem passa do piso');
  assert.ok(r.body.linhas.every((l) => l.faixa !== 'Outros'), 'todo BDR de hoje tem faixa escrita na tabela');
  for (const [t, us, faixa] of [['T2ER34', 'TER', 'Semicondutores'], ['ARNC34', 'HWM', 'Indústria, defesa e transporte'], ['I1SR34', 'ISRG', 'Saúde']]) {
    const linha = r.body.linhas.find((l) => l.t === t);
    if (linha) assert.deepEqual([linha.us, linha.faixa], [us, faixa], t);
  }
  // Os BDRs que o Guia de Ações já cobre ficam lá, para a mesma empresa não ter duas recomendações.
  for (const t of ['ROXO34', 'INBR34', 'XPBR31', 'AURA33']) assert.equal(tickers.has(t), false, t);
  // Desde 15/11/2026 o valor de mercado é o da companhia lá fora (balanço da SEC, preço do BDR x
  // paridade): vazio quando não há balanço, nunca o do programa de BDR da B3.
  assert.ok(r.body.linhas.every((l) => l.us && l.faixa && (l.vm === null || l.vm > 0)), 'código lá fora e faixa em toda linha, valor de mercado vazio ou da companhia');

  // BDR abaixo do piso só entra, e fica, com posição da equipe gravada: a cobertura não muda no meio do
  // mês porque o volume caiu.
  const universo = JSON.parse(fs.readFileSync(new URL('../cache/universo.json', import.meta.url), 'utf8'));
  const fraco = Object.values(universo.empresas).find((e) => e.tipo === 'bdr' && e.liquidez > 0 && e.liquidez < 200_000);
  if (fraco) {
    assert.equal(tickers.has(fraco.ticker), false, `${fraco.ticker} abaixo do piso`);
    linhas.set('guia-bdrs:rascunho', { id: 'guia-bdrs:rascunho', payload: { versao: 1, papeis: { [fraco.ticker]: { rec: 'NEUTRO' } }, registro: [] }, atualizado_em: new Date().toISOString() });
    const comPosicao = await lerB('tok-adm');
    assert.equal(comPosicao.status, 200, JSON.stringify(comPosicao.body).slice(0, 300));
    assert.equal(comPosicao.body.linhas.some((l) => l.t === fraco.ticker && l.rec === 'NEUTRO'), true, `${fraco.ticker} fica com a recomendação`);
    linhas.delete('guia-bdrs:rascunho');
  }

  // Mesmas áreas do Guia de Ações.
  assert.equal((await lerB('tok-sem')).status, 403);
  assert.equal((await editarB('tok-leitor', [{ p: 'NVDC34', campo: 'rec', valor: 'COMPRA' }])).status, 403);
  assert.equal((await publicarB('tok-editor')).status, 403);

  // O rascunho é outro: editar o de BDRs não cria nem toca o de ações.
  assert.equal((await editarB('tok-editor', [{ p: 'NVDC34', campo: 'rec', valor: 'COMPRA' }, { p: 'NVDC34', campo: 'alvo', valor: 130 }, { p: 'NVDC34', campo: 'nota', valor: 'só da equipe' }])).status, 200);
  assert.equal(linhas.get('guia-bdrs:rascunho').payload.papeis.NVDC34.rec, 'COMPRA');
  assert.equal(linhas.has('guia:rascunho'), false);

  // Papel de um guia é fora da cobertura do outro; BDR não aceita indicador digitado.
  assert.equal((await editarB('tok-editor', [{ p: 'ITUB4', campo: 'rec', valor: 'COMPRA' }])).status, 400);
  assert.equal((await editar('tok-editor', [{ p: 'NVDC34', campo: 'rec', valor: 'COMPRA' }])).status, 400);
  assert.equal((await editarB('tok-editor', [{ p: 'NVDC34', campo: 'manual.liq', valor: 1e6 }])).status, 400);

  // O site público recebe recomendação, alvo e faixa; nunca a nota nem quem editou.
  const doRascunho = await coberturaPublica('bdrs');
  assert.equal(doRascunho.fonte, 'rascunho');
  const nv = doRascunho.linhas.find((l) => l.t === 'NVDC34');
  assert.deepEqual(Object.keys(nv).sort(), ['alvo', 'alvoEm', 'faixa', 'rec', 't']);
  assert.equal(nv.alvo, 130);

  // Publicar congela em guia-bdrs:edicao:<id>; o Guia de Ações continua sem edição.
  const p = await publicarB('tok-adm');
  assert.equal(p.status, 200, JSON.stringify(p.body));
  assert.ok(linhas.has(`guia-bdrs:edicao:${p.body.edicao.id}`));
  assert.equal(linhas.has(`guia:edicao:${p.body.edicao.id}`), false);
  assert.equal((await ler('tok-leitor')).status, 404, 'o Guia de Ações segue sem edição publicada');
  assert.equal((await lerB('tok-leitor')).body.edicao.id, p.body.edicao.id);
  assert.equal((await coberturaPublica('bdrs')).fonte, 'edicao', 'com edição publicada, o site mostra a edição');
});

test('PDF do Guia de BDRs: colunas próprias, sem múltiplos', async () => {
  const { paginasDoGuia } = await import('../app/js/guia-pdf.js');
  const r = await lerB('tok-adm');
  const d = { livro: 'bdrs', linhas: r.body.linhas, edicao: r.body.edicao, hoje: r.body.hoje, precosDe: r.body.precosDe, anterior: null, mudancas: { primeira: true, sobe: [], desce: [], nova: [], alvo: [], entra: [], sai: [], total: 0 }, rascunho: true };
  const { paginas } = paginasDoGuia(d);
  const html = paginas.map((p) => p.html).join('');
  assert.match(html, /Guia de BDRs/);
  assert.match(html, /Lá fora/);
  assert.doesNotMatch(html, /EV\/EBITDA|P\/VPA|Guia de Ações/);
  assert.equal((html.match(/class="gui-pl"/g) || []).length, r.body.linhas.length);
});
