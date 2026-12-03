/* A sala do dia do Trading Floor (desde 03/12/2026).
 * Todo dia o Zoom manda para o e-mail do Arthur na BW (Google Workspace) o lembrete do webinar "Trading Floor - Sala ao
 * Vivo", e cada dia é um webinar diferente. O Apps Script `scripts/sala-zoom.gs` lê esse e-mail na própria conta e envia
 * aqui só o que pode sair: o ID do webinar, o início e o link de INSCRIÇÃO (…/webinar/register/WN_…), sem parâmetros.
 * O link de entrada do e-mail (…/w/<id>?tk=…) é pessoal do Arthur e nunca sai da caixa dele: esta rota recusa qualquer
 * link que não seja o de inscrição limpo.
 *
 * - POST com o segredo SALA_WEBHOOK_SECRET (`Authorization: Bearer`) grava. GET com o segredo responde {ok:true}.
 * - GET ?acao=hoje devolve a sala de hoje (ou a próxima) só para quem está logado na conta do site: o token da sessão
 *   do Supabase em `Authorization: Bearer`, conferido em /auth/v1/user. Sem sessão, 401.
 * - Banco: tabela sala_ao_vivo no Supabase do Prisma (projeto sextante), sem acesso público, pelas funções sala_gravar e
 *   sala_proxima, com a chave pública e o SALA_DB_TOKEN (o banco guarda só o sha256). SQL em scripts/sala-ao-vivo.sql.
 * - Sem banco configurado (no Mac e nos testes), guarda em memória. Na Vercel sem banco, 503.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

export const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status });
const LIMITE = 16 * 1024;
// Quanto tempo depois do início a sala ainda é "a de hoje" (o pregão da manhã).
export const DURACAO_MS = 4 * 60 * 60 * 1000;

const resumo = (x) => createHash('sha256').update(String(x)).digest();
const iguais = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length > 0 && timingSafeEqual(resumo(a), resumo(b));
const bearer = (req) => /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1]?.trim() || '';

/** Só o link de inscrição, limpo: https://<sub>.zoom.us/webinar/register/WN_<código>, sem consulta nem fragmento. */
export function inscricaoLimpa(x) {
  let u;
  try { u = new URL(String(x || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || !/^([a-z0-9-]+\.)?zoom\.us$/i.test(u.hostname)) return null;
  const m = /^\/webinar\/register\/(WN_[A-Za-z0-9_-]{6,})\/?$/.exec(u.pathname);
  return m ? `https://${u.hostname.toLowerCase()}/webinar/register/${m[1]}` : null;
}

/** Confere o que o Apps Script mandou e devolve a linha a gravar. */
export function linha(corpo) {
  let j;
  try { j = JSON.parse(Buffer.isBuffer(corpo) ? corpo.toString('utf8') : String(corpo)); } catch { throw erro(400, 'JSON inválido'); }
  const webinar = String(j?.webinar ?? '').replace(/\D/g, '');
  if (!/^\d{9,12}$/.test(webinar)) throw erro(400, 'webinar inválido');
  const inicio = new Date(j?.inicio);
  if (Number.isNaN(inicio.getTime())) throw erro(400, 'início inválido');
  const inscricao = inscricaoLimpa(j?.inscricao);
  if (!inscricao) throw erro(400, 'link de inscrição inválido');
  return { webinar, inicio: inicio.toISOString(), inscricao };
}

/* ------------------------------------------------------------------ banco */

const memoria = new Map();
export const _memoria = memoria; // para os testes

function supabase() {
  const u = process.env.SUPABASE_URL;
  const k = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY; // no Prisma, a chave pública que o app já usa
  const t = process.env.SALA_DB_TOKEN;
  return u && k && t ? { u, k, t } : null;
}

async function rpc(nome, corpo) {
  const s = supabase();
  const r = await fetch(`${s.u}/rest/v1/rpc/${nome}`, {
    method: 'POST',
    headers: { apikey: s.k, authorization: `Bearer ${s.k}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_token: s.t, ...corpo }),
  });
  if (!r.ok) throw erro(502, `banco ${r.status}`);
  return r.json();
}

export async function gravar(l) {
  if (supabase()) return rpc('sala_gravar', { p_webinar: l.webinar, p_inicio: l.inicio, p_inscricao: l.inscricao });
  if (process.env.VERCEL) throw erro(503, 'banco não configurado');
  memoria.set(`${l.webinar} ${l.inicio}`, l); // o webinar tem o mesmo número todo dia
  return true;
}

/** A sala que ainda não acabou e começa primeiro (a de hoje, ou a próxima), ou null. */
export async function proxima(agora = new Date()) {
  const desde = new Date(agora.getTime() - DURACAO_MS).toISOString();
  if (supabase()) { const r = await rpc('sala_proxima', { p_desde: desde }); return (Array.isArray(r) ? r[0] : r) || null; }
  if (process.env.VERCEL) throw erro(503, 'banco não configurado');
  return [...memoria.values()].filter((l) => l.inicio >= desde).sort((a, b) => a.inicio.localeCompare(b.inicio))[0] || null;
}

/* ------------------------------------------------------------------ quem pede */

/** A sessão da conta do site vale? Confere o token no Supabase Auth. No Mac sem Supabase, qualquer token serve. */
export async function logado(token) {
  if (!token) return false;
  const u = process.env.SUPABASE_URL, k = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!u || !k) { if (process.env.VERCEL) throw erro(503, 'conta não configurada'); return true; }
  const r = await fetch(`${u}/auth/v1/user`, { headers: { apikey: k, authorization: `Bearer ${token}` } });
  if (r.ok) return true;
  if (r.status === 401 || r.status === 403) return false;
  throw erro(502, `auth ${r.status}`);
}

/* ------------------------------------------------------------------ a rota */

async function lerCorpo(req) {
  const partes = [];
  let total = 0;
  for await (const p of req) { total += p.length; if (total > LIMITE) throw erro(413, 'corpo grande demais'); partes.push(p); }
  return Buffer.concat(partes);
}

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'private, no-store');
  res.end(JSON.stringify(obj));
}

export default async function handler(req, res) {
  try {
    const u = new URL(req.url, 'http://local');
    const segredo = process.env.SALA_WEBHOOK_SECRET || '';
    if (req.method === 'GET' && u.searchParams.get('acao') === 'hoje') {
      if (!(await logado(bearer(req)))) return responder(res, 401, { ok: false, erro: 'entre na sua conta' });
      const s = await proxima();
      return responder(res, 200, { ok: true, sala: s ? { inicio: s.inicio, inscricao: s.inscricao } : null });
    }
    if (req.method === 'GET') return responder(res, iguais(bearer(req), segredo) ? 200 : 401, { ok: iguais(bearer(req), segredo) });
    if (req.method !== 'POST') { res.setHeader('allow', 'GET, POST'); return responder(res, 405, { ok: false, erro: 'método não aceito' }); }
    if (!iguais(bearer(req), segredo)) return responder(res, 401, { ok: false, erro: 'não autorizado' });
    const l = linha(await lerCorpo(req));
    await gravar(l);
    return responder(res, 200, { ok: true, webinar: l.webinar, inicio: l.inicio });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error('sala:', e.message);
    return responder(res, status, { ok: false, erro: status < 500 ? e.message : 'falha' });
  }
}
