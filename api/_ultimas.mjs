/* Últimas notícias, recebidas por webhook do bot do Felipe Corleta (desde 02/12/2026).
 * O bot envia por POST; o formato do corpo não é conhecido, então a leitura é tolerante: JSON (objeto ou lista),
 * mensagens no jeito do Slack ou do Discord, formulário ou texto. O corpo bruto fica sempre guardado.
 *
 * - Autenticação: o segredo NOTICIAS_WEBHOOK_SECRET em `Authorization: Bearer`, `X-Webhook-Secret`, `?token=` ou
 *   assinatura HMAC-SHA256 do corpo cru (`X-Signature` ou `X-Hub-Signature-256`). Sem ele, 401. Sem o segredo
 *   configurado, só a lista pública (GET ?acao=lista) responde.
 * - Banco: tabela noticias_recebidas do Supabase do Prisma (projeto sextante). Esta cópia não tem a chave de serviço:
 *   fala só pelas funções noticias_gravar e noticias_listar, com a chave pública (SUPABASE_PUBLISHABLE_KEY ou, no Prisma,
 *   a SUPABASE_ANON_KEY que o app já usa) e o NOTICIAS_DB_TOKEN (o banco guarda
 *   só o sha256, em noticias_privado.config).
 * - Sem banco configurado (no Mac e nos testes), guarda em memória. Na Vercel sem banco, responde 503.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/* Trava contra nome de terceiro na tela (dono, 02/12/2026: "não pode ter nada chamado disso"). Não é rastro do nome
 * antigo, é proteção, e continua depois do lançamento: na lista pública (GET ?acao=lista),
 * fonte e categoria com a palavra saem vazias e a etiqueta [TAG] do começo do título sai. Texto corrido não muda. */
export const MARCA_PROIBIDA = /\bmover\b/i;

export const LIMITE_CORPO = 1024 * 1024;
const CABECALHOS_GUARDADOS = ['content-type', 'content-length', 'user-agent', 'x-request-id', 'x-event-type', 'x-github-event', 'x-forwarded-for'];

export const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status });

/* ------------------------------------------------------------------ corpo e autenticação */

export async function lerCorpo(req, limite = LIMITE_CORPO) {
  const partes = [];
  let total = 0;
  for await (const p of req) {
    total += p.length;
    if (total > limite) throw erro(413, 'corpo grande demais');
    partes.push(p);
  }
  return Buffer.concat(partes);
}

const resumo = (x) => createHash('sha256').update(String(x)).digest();
// Compara em tempo constante mesmo com tamanhos diferentes: compara os sha256 dos dois.
const iguais = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length > 0 && timingSafeEqual(resumo(a), resumo(b));

function assinaturaConfere(cru, segredo, recebida) {
  if (!recebida) return false;
  const v = String(recebida).trim().replace(/^sha256=/i, '');
  const mac = createHmac('sha256', segredo).update(cru).digest();
  return iguais(v.toLowerCase(), mac.toString('hex')) || iguais(v, mac.toString('base64'));
}

/** A forma de autenticação que passou ('bearer', 'x-webhook-secret', 'token' ou 'hmac'), ou null.
 * Só o nome vai para o registro bruto, nunca o valor. */
export function autorizado(req, url, cru, segredo) {
  if (!segredo) return null;
  const h = req.headers;
  const bearer = /^Bearer\s+(.+)$/i.exec(h.authorization || '')?.[1]?.trim();
  if (iguais(bearer, segredo)) return 'bearer';
  if (iguais(h['x-webhook-secret'], segredo)) return 'x-webhook-secret';
  if (iguais(url.searchParams.get('token'), segredo)) return 'token';
  if (cru?.length && assinaturaConfere(cru, segredo, h['x-hub-signature-256'] || h['x-signature'])) return 'hmac';
  return null;
}

/** Uma notícia da lista pública sem o nome de terceiro (MARCA_PROIBIDA) em fonte, categoria e etiqueta do título. */
export function semMarca(n) {
  const fora = (v) => (typeof v === 'string' && MARCA_PROIBIDA.test(v) ? null : v);
  let titulo = n.titulo;
  const et = typeof titulo === 'string' && /^\s*\[([^\]]{1,40})\]\s*(.+)$/s.exec(titulo);
  if (et && MARCA_PROIBIDA.test(et[1])) titulo = et[2].trim();
  return { ...n, titulo, fonte: fora(n.fonte), categoria: fora(n.categoria) };
}

/* ------------------------------------------------------------------ leitura tolerante */

/** O corpo como dado: JSON, formulário (com `payload` em JSON, como o Slack manda) ou texto. */
export function interpretar(cru, tipo = '') {
  const txt = cru.toString('utf8').replace(/^﻿/, '');
  const t = tipo.toLowerCase();
  const pareceJson = /^\s*[[{]/.test(txt);
  if (t.includes('json') || pareceJson) {
    try { return { dados: JSON.parse(txt), texto: txt }; } catch { /* segue como texto */ }
  }
  if (t.includes('x-www-form-urlencoded')) {
    const o = Object.fromEntries(new URLSearchParams(txt));
    if (typeof o.payload === 'string' && /^\s*[[{]/.test(o.payload)) {
      try { return { dados: JSON.parse(o.payload), texto: txt }; } catch { /* fica o formulário */ }
    }
    return { dados: o, texto: txt };
  }
  return { dados: txt.trim() ? { text: txt.trim() } : null, texto: txt };
}

const CHAVES = {
  titulo: ['title', 'titulo', 'título', 'headline', 'manchete', 'subject', 'assunto', 'name'],
  texto: ['body', 'text', 'texto', 'content', 'conteudo', 'conteúdo', 'summary', 'resumo', 'message', 'mensagem', 'description', 'descricao', 'descrição', 'snippet', 'excerpt'],
  lead: ['lead', 'linha_fina', 'subtitulo', 'subtítulo', 'subtitle', 'dek', 'standfirst'],
  porQue: ['nut_graph', 'nutgraph', 'por_que', 'por_que_importa', 'why_it_matters', 'whyitmatters', 'why'],
  categoria: ['category', 'categoria', 'editoria', 'section', 'secao', 'seção', 'tag', 'topic', 'tema'],
  atualizacao: ['is_update', 'isupdate', 'atualizacao', 'atualização', 'update'],
  link: ['url', 'link', 'href', 'permalink', 'source_url', 'article_url', 'title_link', 'news_url'],
  fonte: ['source', 'fonte', 'publisher', 'veiculo', 'veículo', 'site', 'outlet', 'provider', 'author', 'autor', 'channel', 'canal', 'footer'],
  data: ['published_at', 'publishedat', 'publicado_em', 'published', 'pubdate', 'pub_date', 'date', 'data', 'datetime', 'timestamp', 'time', 'hora', 'created_at', 'createdat', 'ts'],
  tickers: ['tickers', 'ticker', 'symbols', 'symbol', 'ativos', 'ativo', 'codigos', 'stocks', 'acoes', 'ações', 'papeis', 'papéis', 'assets'],
  imagem: ['image', 'imagem', 'image_url', 'imageurl', 'img', 'thumbnail', 'thumb', 'picture', 'foto', 'thumb_url'],
  id: ['id', 'uuid', 'guid', 'message_id', 'messageid', 'news_id', 'noticia_id', 'external_id'],
};
const LISTAS = ['noticias', 'notícias', 'news', 'items', 'itens', 'articles', 'artigos', 'data', 'results', 'entries', 'messages', 'mensagens', 'posts'];
const UNICO = ['noticia', 'notícia', 'news_item', 'article', 'artigo', 'item', 'post', 'data', 'payload'];

const ehObjeto = (x) => x && typeof x === 'object' && !Array.isArray(x);
function pegar(o, nomes) {
  if (!ehObjeto(o)) return undefined;
  const mapa = new Map(Object.keys(o).map((k) => [k.toLowerCase(), k]));
  for (const n of nomes) {
    const k = mapa.get(n);
    if (k !== undefined && o[k] !== null && o[k] !== undefined && o[k] !== '') return o[k];
  }
  return undefined;
}
const texto = (v) => {
  if (v == null) return null;
  if (typeof v === 'string' || typeof v === 'number') return String(v).trim() || null;
  if (ehObjeto(v)) return texto(pegar(v, ['name', 'nome', 'text', 'title', 'url', 'href']));
  return null;
};
const url = (v) => {
  const s = texto(ehObjeto(v) ? pegar(v, ['url', 'href', 'src', 'link']) : v);
  if (!s) return null;
  try { const u = new URL(s); return ['http:', 'https:'].includes(u.protocol) ? u.href : null; } catch { return null; }
};

/** Data em ISO (UTC). Aceita ISO, epoch em segundos ou milissegundos e DD/MM/AAAA [HH:MM] (horário de Brasília). */
export function data(v) {
  if (v == null || v === '') return null;
  let ms = null;
  if (typeof v === 'number' || /^\d{9,13}(\.\d+)?$/.test(String(v).trim())) {
    const n = Number(v);
    ms = n < 1e12 ? n * 1000 : n;
  } else {
    const s = String(v).trim();
    const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,T]+(\d{1,2})[:h](\d{2})(?::(\d{2}))?)?$/.exec(s);
    if (br) ms = Date.parse(`${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}T${(br[4] || '00').padStart(2, '0')}:${br[5] || '00'}:${br[6] || '00'}-03:00`);
    else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) ms = Date.parse(`${s}-03:00`); // sem fuso: Brasília
    else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) ms = Date.parse(`${s}T00:00:00-03:00`);
    else ms = Date.parse(s);
  }
  if (!Number.isFinite(ms)) return null;
  const y = new Date(ms).getUTCFullYear();
  return y >= 2000 && y <= 2100 ? new Date(ms).toISOString() : null;
}

function tickers(v) {
  if (v == null) return [];
  const lista = Array.isArray(v) ? v : String(v).split(/[\s,;|]+/);
  const out = [];
  for (const x of lista) {
    const s = texto(ehObjeto(x) ? pegar(x, ['ticker', 'symbol', 'codigo', 'code', 'name']) : x);
    const t = s && s.replace(/^\$/, '').toUpperCase();
    if (t && /^[A-Z0-9.^=\-]{1,15}$/.test(t) && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 30);
}

// Formatação simples do Slack e do Discord vira texto: <url|rótulo> -> rótulo, **negrito** -> negrito.
const limpar = (s) => s && s.replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2').replace(/<(https?:[^>]+)>/g, '$1').replace(/\*\*(.+?)\*\*/g, '$1').trim();

function campos(o, extra = {}) {
  const ninho = ehObjeto(pegar(o, UNICO)) ? pegar(o, UNICO) : null;
  const de = (k) => pegar(o, CHAVES[k]) ?? (ninho ? pegar(ninho, CHAVES[k]) : undefined);
  // "[CÂMBIO] Fluxo cambial ..." (formato do MEMO, 02/12/2026): a etiqueta entre colchetes vira a categoria.
  let titulo = limpar(texto(de('titulo')));
  const etiqueta = titulo && /^\[([^\]]{1,40})\]\s*(.+)$/s.exec(titulo);
  if (etiqueta) titulo = etiqueta[2].trim();
  const lead = limpar(texto(de('lead')));
  // Com título, lead ou corpo estruturados, o "message" (a mesma notícia formatada para chat) fica de fora.
  const semMensagem = (titulo || lead) && o && Object.keys(o).some((k) => ['body', 'text', 'texto', 'content', 'conteudo', 'conteúdo'].includes(k.toLowerCase()))
    ? Object.fromEntries(Object.entries(o).filter(([k]) => !['message', 'mensagem'].includes(k.toLowerCase()))) : o;
  const corpoBruto = limpar(texto(pegar(semMensagem, CHAVES.texto) ?? (ninho ? pegar(ninho, CHAVES.texto) : undefined)));
  const partes = [lead, corpoBruto].filter((x, i, a) => x && x !== titulo && a.indexOf(x) === i);
  const corpo = partes.length ? partes.join('\n\n') : null;
  const at = de('atualizacao');
  return {
    titulo: titulo || null,
    texto: corpo,
    categoria: (etiqueta ? etiqueta[1].trim() : texto(de('categoria'))) || null,
    por_que: limpar(texto(de('porQue'))) || null,
    atualizacao: at === true || /^(true|sim|1|yes)$/i.test(String(at ?? '')),
    link: url(de('link')) || extra.link || null,
    fonte: texto(de('fonte')) || extra.fonte || null,
    publicado_em: data(de('data')) || extra.publicado_em || null,
    tickers: tickers(de('tickers')),
    imagem: url(de('imagem')) || null,
    idOrigem: texto(de('id')),
  };
}

// Discord: cada embed é uma notícia; o `content` da mensagem entra quando não há embed.
function doDiscord(o) {
  return o.embeds.filter(ehObjeto).map((e) => ({
    titulo: limpar(texto(e.title)) || null,
    texto: limpar(texto(e.description)) || (e.fields || []).map((f) => `${f.name}: ${f.value}`).join('\n') || limpar(texto(o.content)) || null,
    link: url(e.url),
    fonte: texto(e.author?.name) || texto(e.footer?.text) || texto(o.username) || null,
    publicado_em: data(e.timestamp),
    tickers: [],
    imagem: url(e.image?.url) || url(e.thumbnail?.url),
    categoria: null, por_que: null, atualizacao: false,
    idOrigem: null,
  }));
}
// Slack: anexos com título e texto, ou a mensagem.
function doSlack(o) {
  const at = (o.attachments || []).filter(ehObjeto).map((a) => ({
    titulo: limpar(texto(a.title)) || null,
    texto: limpar(texto(a.text)) || limpar(texto(a.pretext)) || limpar(texto(a.fallback)) || null,
    link: url(a.title_link) || url(a.from_url),
    fonte: texto(a.author_name) || texto(a.footer) || texto(o.username) || null,
    publicado_em: data(a.ts),
    tickers: [],
    imagem: url(a.image_url) || url(a.thumb_url),
    categoria: null, por_que: null, atualizacao: false,
    idOrigem: null,
  })).filter((x) => x.titulo || x.texto);
  return at;
}

/** As notícias de um corpo já interpretado, cada uma com os campos limpos e o pedaço bruto dela. */
export function extrair(dados) {
  if (dados == null) return [];
  if (Array.isArray(dados)) return dados.flatMap((x) => (ehObjeto(x) ? extrair(x) : typeof x === 'string' && x.trim() ? [{ ...campos({ text: x }), cru: x }] : []));
  if (!ehObjeto(dados)) return [];
  const lista = LISTAS.map((k) => pegar(dados, [k])).find((v) => Array.isArray(v) && v.some(ehObjeto));
  if (lista) {
    const fonte = texto(pegar(dados, CHAVES.fonte));
    return lista.filter(ehObjeto).flatMap((x) => extrair(x).map((n) => ({ ...n, fonte: n.fonte || fonte })));
  }
  if (Array.isArray(dados.embeds) && dados.embeds.some(ehObjeto)) return doDiscord(dados).map((n) => ({ ...n, cru: dados }));
  if (Array.isArray(dados.attachments) && dados.attachments.some(ehObjeto)) {
    const s = doSlack(dados);
    if (s.length) return s.map((n) => ({ ...n, cru: dados }));
  }
  const c = campos(dados);
  return [{ ...c, cru: dados }];
}

/** As linhas que vão para o banco: campos limpos, o bruto e o hash que deduplica. */
export function linhas(cru, req, agora = new Date(), autenticacao = null) {
  const tipo = String(req.headers['content-type'] || '');
  const { dados, texto: corpoTxt } = interpretar(cru, tipo);
  const cabecalhos = {};
  for (const k of CABECALHOS_GUARDADOS) if (req.headers[k]) cabecalhos[k] = String(req.headers[k]).slice(0, 500);
  const recebido = agora.toISOString();
  let itens = extrair(dados);
  const comAlgo = itens.filter((n) => n.titulo || n.texto || n.link);
  // Sem nada reconhecível, o corpo fica guardado do mesmo jeito (uma linha sem título, fora da lista do site).
  if (!comAlgo.length) itens = [{ titulo: null, texto: null, categoria: null, por_que: null, atualizacao: false, link: null, fonte: null, publicado_em: null, tickers: [], imagem: null, idOrigem: null, cru: dados ?? corpoTxt }];
  else itens = comAlgo;
  const vistos = new Set();
  const saida = [];
  for (const n of itens) {
    const base = n.idOrigem ? `id:${n.fonte || ''}:${n.idOrigem}`
      : n.titulo || n.texto || n.link ? `c:${n.titulo || ''}\n${n.texto || ''}\n${n.link || ''}`
        : `b:${corpoTxt}`;
    const hash = createHash('sha256').update(base).digest('hex');
    if (vistos.has(hash)) continue;
    vistos.add(hash);
    const bruto = { corpo: n.cru ?? null, content_type: tipo || null, cabecalhos, autenticacao, recebido_em: recebido };
    if (itens.length > 1) bruto.lote = itens.length;
    if (typeof n.cru !== 'object' || n.cru === null) bruto.corpo_texto = corpoTxt.slice(0, LIMITE_CORPO);
    saida.push({ titulo: n.titulo, texto: n.texto, categoria: n.categoria ?? null, por_que: n.por_que ?? null, atualizacao: !!n.atualizacao, link: n.link, fonte: n.fonte, publicado_em: n.publicado_em, tickers: n.tickers, imagem: n.imagem, bruto, hash });
  }
  return saida;
}

/* ------------------------------------------------------------------ banco */

const memoria = new Map();
export const _memoria = memoria; // para os testes

function supabase() {
  const u = process.env.SUPABASE_URL;
  const k = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  const t = process.env.NOTICIAS_DB_TOKEN;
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

export async function gravar(ls) {
  if (!ls.length) return 0;
  if (supabase()) return Number(await rpc('noticias_gravar', { p_linhas: ls })) || 0;
  if (process.env.VERCEL) throw erro(503, 'banco não configurado');
  let n = 0;
  for (const l of ls) if (!memoria.has(l.hash)) { memoria.set(l.hash, { id: memoria.size + 1, recebido_em: l.bruto.recebido_em, ...l }); n++; }
  return n;
}

export async function listar(limite = 100) {
  if (supabase()) return rpc('noticias_listar', { p_limite: limite });
  if (process.env.VERCEL) throw erro(503, 'banco não configurado');
  return [...memoria.values()].filter((l) => (l.titulo || l.texto) && l.bruto?.corpo?.tipo !== 'teste')
    .sort((a, b) => (b.publicado_em || b.recebido_em).localeCompare(a.publicado_em || a.recebido_em) || b.id - a.id)
    .slice(0, limite)
    .map(({ id, recebido_em, titulo, texto, categoria, por_que, atualizacao, link, fonte, publicado_em, tickers, imagem }) => ({ id, recebido_em, titulo, texto, categoria, por_que, atualizacao, link, fonte, publicado_em, tickers, imagem }));
}

/* ------------------------------------------------------------------ a rota */

function responder(res, status, obj, cache = 'no-store') {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', cache);
  res.end(JSON.stringify(obj));
}

/** /api/ultimas. POST com o segredo grava; GET com o segredo responde {ok:true}; GET ?acao=lista devolve as últimas. */
export default async function handler(req, res) {
  try {
    const u = new URL(req.url, 'http://local');
    const segredo = process.env.NOTICIAS_WEBHOOK_SECRET || '';
    if (req.method === 'GET' && u.searchParams.get('acao') === 'lista') {
      const lim = Math.min(200, Math.max(1, Number(u.searchParams.get('n')) || 100));
      const noticias = (await listar(lim)).map(semMarca);
      return responder(res, 200, { ok: true, noticias }, 'public, max-age=0, s-maxage=30, stale-while-revalidate=300');
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (!autorizado(req, u, null, segredo)) return responder(res, 401, { ok: false, erro: 'não autorizado' });
      return responder(res, 200, { ok: true });
    }
    if (req.method !== 'POST' && req.method !== 'PUT') { res.setHeader('allow', 'GET, POST'); return responder(res, 405, { ok: false, erro: 'método não aceito' }); }
    const cru = await lerCorpo(req);
    const forma = autorizado(req, u, cru, segredo);
    if (!forma) return responder(res, 401, { ok: false, erro: 'não autorizado' });
    const ls = linhas(cru, req, new Date(), forma);
    const novas = await gravar(ls);
    return responder(res, 200, { ok: true, recebidas: ls.length, novas });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error('ultimas:', e.message);
    if (status === 413) res.setHeader('connection', 'close');
    return responder(res, status, { ok: false, erro: status === 413 ? 'corpo maior que 1 MB' : status === 503 ? 'banco não configurado' : 'falha ao gravar' });
  }
}
