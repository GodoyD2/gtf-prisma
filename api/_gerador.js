// Dados do gerador usam registros próprios no mesmo banco do Prisma.
// Uma edição de proposta nunca regrava o razão ou outra proposta de cliente.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { autenticacaoConfigurada, usuarioDoToken, DATA_DIR, barrarArea } from './_core.js';

export const PREFIXO_GERADOR = 'gerador:';
const arquivo = () => process.env.PRISMA_GERADOR_ARQUIVO || path.join(DATA_DIR, 'gerador.json');
const nuvem = () => !process.env.PRISMA_GERADOR_ARQUIVO && !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const headers = () => ({ apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' });
const falha = (status, mensagem) => Object.assign(new Error(mensagem), { status });
const url = (query) => `${process.env.SUPABASE_URL}/rest/v1/sx_base?${query}`;
const filtro = (id) => `id=eq.${encodeURIComponent(PREFIXO_GERADOR + id)}`;

function lerArquivo() {
  try { return JSON.parse(fs.readFileSync(arquivo(), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
}

export async function listarRegistrosGerador() {
  if (!nuvem()) return Object.values(lerArquivo());
  const rows = [];
  // Não pressupõe o limite de 1.000 linhas do PostgREST.
  for (let offset = 0; ; offset += 500) {
    const r = await fetch(url(`id=like.gerador:*&select=*&order=id&limit=500&offset=${offset}`), { headers: headers() });
    if (!r.ok) throw falha(502, 'Não foi possível carregar o gerador no banco do Prisma.');
    const pagina = await r.json(); rows.push(...pagina);
    if (pagina.length < 500) return rows;
  }
}

export async function lerRegistroGerador(id) {
  if (!nuvem()) return lerArquivo()[PREFIXO_GERADOR + id] || null;
  const r = await fetch(url(`${filtro(id)}&select=*`), { headers: headers() });
  if (!r.ok) throw falha(502, 'Não foi possível ler os dados do gerador.');
  return (await r.json())[0] || null;
}

// Comparação e gravação acontecem no mesmo PATCH: duas abas não se sobrescrevem.
export async function gravarRegistroGerador(id, payload, versao, { excluir = false } = {}) {
  if (versao === undefined) throw falha(428, 'Carregue a versão atual antes de salvar.');
  const stamp = new Date(Math.max(Date.now(), (Date.parse(versao) || 0) + 1)).toISOString();
  const row = { id: PREFIXO_GERADOR + id, payload, atualizado_em: stamp };
  if (nuvem()) {
    if (!versao && excluir) throw falha(409, 'O registro já foi excluído.');
    const query = versao ? `${filtro(id)}&atualizado_em=eq.${encodeURIComponent(versao)}` : '';
    const r = await fetch(url(query), {
      method: excluir ? 'DELETE' : versao ? 'PATCH' : 'POST',
      headers: { ...headers(), Prefer: 'return=representation' },
      ...(excluir ? {} : { body: JSON.stringify(row) }),
    });
    if (r.status === 409) throw falha(409, 'Este registro já existe. Recarregue para ver a versão atual.');
    if (!r.ok) throw falha(502, 'Não foi possível salvar no banco do Prisma.');
    const retorno = await r.json();
    if (!retorno.length) throw falha(409, 'Outra sessão alterou este registro. Exporte seu rascunho e recarregue antes de salvar.');
    return retorno[0];
  }
  if (process.env.VERCEL) throw falha(503, 'Banco do gerador não configurado.');
  // Não há await entre a comparação e o rename no servidor local.
  const registros = lerArquivo();
  const anterior = registros[row.id];
  if ((anterior?.atualizado_em || null) !== versao) throw falha(409, 'Outra sessão alterou este registro. Recarregue antes de salvar.');
  if (excluir) delete registros[row.id]; else registros[row.id] = row;
  fs.mkdirSync(path.dirname(arquivo()), { recursive: true });
  const tmp = `${arquivo()}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(registros), { mode: 0o600 });
  fs.renameSync(tmp, arquivo());
  return row;
}

function objeto(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function validarConfig(d) {
  if (!objeto(d) || !objeto(d.params) || !Array.isArray(d.recommended) || !Array.isArray(d.classification)) throw falha(400, 'Configuração incompleta.');
  for (const k of ['maxGroup', 'maxStock', 'maxTurnaround']) {
    if (!Number.isFinite(d.params[k]) || d.params[k] < 0 || d.params[k] > 100) throw falha(400, 'Limite percentual inválido.');
  }
  if (!(d.params.maxStock > 0) || !(d.params.maxGroup > 0) || !Number.isInteger(d.params.minSectors) || d.params.minSectors < 1) throw falha(400, 'Parâmetros de diversificação inválidos.');
}

export async function executarGerador({ method = 'GET', query = {}, body = {}, token = null } = {}) {
  try {
    if (autenticacaoConfigurada()) {
      if (!await usuarioDoToken(token)) return { status: 401, body: { erro: 'Faça login no Prisma para acessar o gerador.', precisaLogin: true } };
      const barrado = await barrarArea({ token, area: 'gerador', usuarioDoToken, autenticacaoConfigurada });
      if (barrado) return barrado;
    } else if (process.env.VERCEL) {
      return { status: 503, body: { erro: 'Login do Prisma não configurado.' } };
    }
    const acao = query.acao || 'config';
    if (!['GET', 'PUT', 'DELETE'].includes(method)) throw falha(405, 'Método não permitido.');
    const ok = (body) => ({ status: 200, body });

    if (acao === 'config') {
      if (method === 'GET') { const r = await lerRegistroGerador('config'); return ok(r ? { data: r.payload, updated_at: r.atualizado_em } : null); }
      if (method !== 'PUT') throw falha(405, 'Método não permitido.');
      validarConfig(body.data);
      const r = await gravarRegistroGerador('config', body.data, body.versao);
      return ok({ updated_at: r.atualizado_em });
    }
    if (acao === 'carteiras') {
      if (method !== 'GET') throw falha(405, 'Método não permitido.');
      return ok((await listarRegistrosGerador()).filter(r => r.id.startsWith('gerador:carteira:')).map(r => {
        const { data, ...meta } = r.payload;
        return { ...meta, updated_at: r.atualizado_em };
      }).sort((a,b) => b.updated_at.localeCompare(a.updated_at)));
    }
    if (acao === 'carteira') {
      const id = query.id || body.id || (method === 'PUT' ? randomUUID() : '');
      if (!/^[a-zA-Z0-9-]{1,100}$/.test(id)) throw falha(400, 'Identificador de carteira inválido.');
      const chave = 'carteira:' + id;
      if (method === 'GET') { const r = await lerRegistroGerador(chave); return ok(r ? { ...r.payload, updated_at: r.atualizado_em } : null); }
      if (method === 'DELETE') { await gravarRegistroGerador(chave, null, body.versao, { excluir: true }); return ok({ ok: true }); }
      const rec = body.rec;
      if (!objeto(rec) || !String(rec.name || '').trim() || !objeto(rec.data) || !Array.isArray(rec.data.prev) || !Array.isArray(rec.data.next)) throw falha(400, 'Preencha o nome e os dados da carteira.');
      const atual = await lerRegistroGerador(chave);
      const payload = { ...rec, id, created_at: atual?.payload.created_at || new Date().toISOString() };
      const r = await gravarRegistroGerador(chave, payload, body.versao);
      return ok({ id, updated_at: r.atualizado_em });
    }
    if (method !== 'GET') throw falha(405, 'Método não permitido.');
    if (acao === 'casa') {
      const r = await lerRegistroGerador('casa'); const todos = r?.payload || {};
      return ok({ meses: Object.keys(todos).sort().reverse(), todos });
    }
    if (acao === 'clientes' || acao === 'cliente') {
      const rows = (await listarRegistrosGerador()).filter(r => r.id.startsWith('gerador:cliente:'));
      const clientes = rows.map(r => ({ slug: r.payload.config.slug, nome: r.payload.config.cliente, temSenha: false }));
      if (acao === 'clientes') return ok({ clientes });
      const r = rows.find(r => r.payload.config.slug === query.c) || (!query.c ? rows[0] : null);
      if (!r) throw falha(404, 'Cliente não encontrado.');
      return ok({ ...r.payload, papel: 'assessor', clientes });
    }
    if (acao === 'backup') return ok({ versao: 1, exportadoEm: new Date().toISOString(), registros: await listarRegistrosGerador() });
    if (acao === 'quote' || acao === 'cotacoes') {
      const tickers = String(query.tickers || '').split(',').filter(t => /^[A-Z][A-Z0-9]{2,11}$/.test(t));
      if (!tickers.length || tickers.length > 80) throw falha(400, 'Informe de 1 a 80 tickers.');
      const { default: cotar } = acao === 'quote' ? await import('./_gerador-quote.cjs') : await import('./_gerador-cotacoes.cjs');
      let resposta;
      await cotar({ query: { tickers: tickers.join(',') } }, { setHeader() {}, status(s) { this.statusCode=s; return this; }, json(b) { resposta={status:this.statusCode || 200, body:b}; } });
      return resposta;
    }
    throw falha(404, 'Ação não encontrada.');
  } catch (e) { return { status: e.status || 500, body: { erro: e.status ? e.message : 'Não foi possível acessar o gerador.' } }; }
}
