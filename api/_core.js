// Núcleo compartilhado entre o servidor local (server.js) e as Functions da Vercel.
// Nada aqui depende de framework: cada função recebe parâmetros simples e devolve
// { status, body } pra quem chamou serializar.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NA_VERCEL = !!process.env.VERCEL;

// Na Vercel o disco é somente leitura fora do /tmp.
const CACHE_DIR = NA_VERCEL ? path.join(os.tmpdir(), 'prisma-cache') : path.join(ROOT, 'cache');
const DATA_DIR = NA_VERCEL ? path.join(os.tmpdir(), 'prisma-data') : path.join(ROOT, 'data');

for (const dir of [CACHE_DIR, DATA_DIR]) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ok */ }
}

// ---------------------------------------------------------------------------
// .env.local (o servidor local lê na mão; na Vercel as variáveis já vêm do env)
// ---------------------------------------------------------------------------

export function carregarEnv() {
  const arquivo = path.join(ROOT, '.env.local');
  if (!fs.existsSync(arquivo)) return;
  const texto = fs.readFileSync(arquivo, 'utf8');
  for (const linha of texto.split('\n')) {
    const limpa = linha.trim();
    if (!limpa || limpa.startsWith('#')) continue;
    const igual = limpa.indexOf('=');
    if (igual < 0) continue;
    const chave = limpa.slice(0, igual).trim();
    let valor = limpa.slice(igual + 1).trim();
    if ((valor.startsWith('"') && valor.endsWith('"')) || (valor.startsWith("'") && valor.endsWith("'"))) {
      valor = valor.slice(1, -1);
    }
    if (valor && !process.env[chave]) process.env[chave] = valor;
  }
}

// ---------------------------------------------------------------------------
// Cache em disco. Preço passado é imutável: buscar uma vez, guardar, reusar.
// ---------------------------------------------------------------------------

const memoria = new Map();

function caminhoCache(chave) {
  const seguro = chave.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 180);
  return path.join(CACHE_DIR, `${seguro}.json`);
}

export function cacheLer(chave, ttlMs) {
  const naMemoria = memoria.get(chave);
  if (naMemoria && Date.now() - naMemoria.ts < ttlMs) return naMemoria.data;
  try {
    const bruto = fs.readFileSync(caminhoCache(chave), 'utf8');
    const item = JSON.parse(bruto);
    if (Date.now() - item.ts < ttlMs) {
      memoria.set(chave, item);
      return item.data;
    }
  } catch { /* sem cache */ }
  return null;
}

export function cacheGravar(chave, data) {
  const item = { ts: Date.now(), data };
  memoria.set(chave, item);
  try { fs.writeFileSync(caminhoCache(chave), JSON.stringify(item)); } catch { /* ok */ }
}

const TTL = {
  quote: 5 * 60 * 1000,
  historical: 6 * 60 * 60 * 1000,
  dividends: 12 * 60 * 60 * 1000,
  tickers: 7 * 24 * 60 * 60 * 1000,
  macro: 6 * 60 * 60 * 1000,
  padrao: 60 * 60 * 1000,
};

function ttlDoCaminho(caminho) {
  if (caminho.includes('quote')) return TTL.quote;
  if (caminho.includes('historical')) return TTL.historical;
  if (caminho.includes('dividends')) return TTL.dividends;
  if (caminho.includes('tickers')) return TTL.tickers;
  if (caminho.includes('macro')) return TTL.macro;
  return TTL.padrao;
}

// ---------------------------------------------------------------------------
// brapi.dev
// ---------------------------------------------------------------------------

const CAMINHO_VALIDO = /^[a-zA-Z0-9/^._,%-]+$/;

export async function chamarBrapi(caminho, params, opcoes = {}) {
  const token = process.env.BRAPI_TOKEN || '';
  const limpo = String(caminho || '').replace(/^\/+/, '').replace(/^api\//, '');

  if (!limpo || !CAMINHO_VALIDO.test(limpo) || limpo.includes('..')) {
    return { status: 400, body: { erro: 'Caminho inválido para a brapi.' } };
  }

  const url = new URL(`https://brapi.dev/api/${limpo}`);
  for (const [chave, valor] of Object.entries(params || {})) {
    if (valor === undefined || valor === null || valor === '') continue;
    if (chave === 'token' || chave === 'path' || chave === '_') continue;
    url.searchParams.set(chave, String(valor));
  }

  const chaveCache = `brapi_${limpo}_${url.searchParams.toString()}`;
  const ttl = opcoes.ttl ?? ttlDoCaminho(limpo);
  if (!opcoes.semCache) {
    const guardado = cacheLer(chaveCache, ttl);
    if (guardado) return { status: 200, body: guardado, cache: true };
  }

  const cabecalhos = { Accept: 'application/json', 'User-Agent': 'prisma-gtf/0.1' };
  if (token) cabecalhos.Authorization = `Bearer ${token}`;

  let resposta;
  try {
    resposta = await fetch(url, { headers: cabecalhos, signal: AbortSignal.timeout(25000) });
  } catch (erro) {
    return { status: 502, body: { erro: `Falha ao falar com a brapi: ${erro.message}` } };
  }

  const texto = await resposta.text();
  let corpo;
  try { corpo = JSON.parse(texto); } catch { corpo = { erro: 'Resposta não-JSON da brapi', bruto: texto.slice(0, 400) }; }

  if (!resposta.ok) {
    const mensagem = corpo?.message || corpo?.error || `HTTP ${resposta.status}`;
    return {
      status: resposta.status,
      body: {
        erro: mensagem,
        dica: resposta.status === 401 || resposta.status === 403
          ? 'Token da brapi ausente ou sem permissão. Preencha BRAPI_TOKEN no .env.local e reinicie o servidor.'
          : resposta.status === 402 || /plano/i.test(String(mensagem))
            ? 'O plano gratuito da brapi limita o histórico a 3 meses e 1 ticker por requisição. Use o importador COTAHIST para histórico longo.'
            : undefined,
      },
    };
  }

  cacheGravar(chaveCache, corpo);
  return { status: 200, body: corpo };
}

// ---------------------------------------------------------------------------
// Banco Central (SGS). Público, sem token. Serve CDI, Selic, IPCA, dólar, Ibovespa.
// ---------------------------------------------------------------------------

export const SERIES_BCB = {
  cdi: { codigo: 12, nome: 'CDI', tipo: 'taxa_diaria', frequencia: 'diaria' },
  selic: { codigo: 11, nome: 'Selic', tipo: 'taxa_diaria', frequencia: 'diaria' },
  ipca: { codigo: 433, nome: 'IPCA', tipo: 'variacao_mensal', frequencia: 'mensal' },
  igpm: { codigo: 189, nome: 'IGP-M', tipo: 'variacao_mensal', frequencia: 'mensal' },
  dolar: { codigo: 1, nome: 'Dólar', tipo: 'nivel', frequencia: 'diaria' },
  ibov: { codigo: 7, nome: 'Ibovespa', tipo: 'nivel', frequencia: 'mensal' },
  poupanca: { codigo: 195, nome: 'Poupança', tipo: 'variacao_mensal', frequencia: 'mensal' },
};

export async function chamarBcb(serie, inicio, fim) {
  const meta = SERIES_BCB[serie];
  if (!meta) return { status: 400, body: { erro: `Série desconhecida: ${serie}` } };

  const de = formatarDataBr(inicio) || '01/01/2015';
  const ate = formatarDataBr(fim) || formatarDataBr(new Date().toISOString().slice(0, 10));

  const chaveCache = `bcb_${serie}_${de}_${ate}`;
  const guardado = cacheLer(chaveCache, TTL.macro);
  if (guardado) return { status: 200, body: guardado, cache: true };

  const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${meta.codigo}/dados?formato=json&dataInicial=${de}&dataFinal=${ate}`;

  let resposta;
  try {
    resposta = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'prisma-gtf/0.1' },
      signal: AbortSignal.timeout(25000),
    });
  } catch (erro) {
    return { status: 502, body: { erro: `Falha ao falar com o Banco Central: ${erro.message}` } };
  }

  if (!resposta.ok) return { status: resposta.status, body: { erro: `Banco Central respondeu HTTP ${resposta.status}` } };

  let bruto;
  try { bruto = JSON.parse(await resposta.text()); } catch { return { status: 502, body: { erro: 'Resposta inválida do Banco Central' } }; }

  const pontos = (Array.isArray(bruto) ? bruto : [])
    .map((item) => ({ data: paraIso(item.data), valor: Number(String(item.valor).replace(',', '.')) }))
    .filter((item) => item.data && Number.isFinite(item.valor));

  const corpo = { serie, ...meta, pontos };
  cacheGravar(chaveCache, corpo);
  return { status: 200, body: corpo };
}

function formatarDataBr(valor) {
  if (!valor) return null;
  const texto = String(valor);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(texto)) return texto;
  const casa = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return casa ? `${casa[3]}/${casa[2]}/${casa[1]}` : null;
}

function paraIso(valor) {
  const casa = String(valor || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return casa ? `${casa[3]}-${casa[2]}-${casa[1]}` : null;
}

// ---------------------------------------------------------------------------
// Histórico local vindo do COTAHIST (scripts/cotahist.mjs)
// ---------------------------------------------------------------------------

// O cotahist.json vai versionado e é servido do bundle. O CACHE_DIR (/tmp na
// Vercel) só serve para o que o servidor escreve em runtime.
function caminhoCotahist() {
  const noRepo = path.join(ROOT, 'cache', 'cotahist.json');
  if (fs.existsSync(noRepo)) return noRepo;
  return path.join(CACHE_DIR, 'cotahist.json');
}

export function lerHistoricoLocal(tickers) {
  let base = {};
  try { base = JSON.parse(fs.readFileSync(caminhoCotahist(), 'utf8')); } catch { return { series: {}, disponivel: false }; }

  const pedidos = (tickers || '').split(',').map((t) => t.trim().toUpperCase()).filter(Boolean);
  const series = {};
  const fonte = base.series || {};
  for (const ticker of (pedidos.length ? pedidos : Object.keys(fonte))) {
    if (fonte[ticker]) series[ticker] = fonte[ticker];
  }
  return { series, disponivel: true, anos: base.anos || [], geradoEm: base.geradoEm || null };
}

// ---------------------------------------------------------------------------
// Autenticação (Supabase Auth)
//
// O domínio de produção da Vercel é público. Em vez de esconder os dados, o
// endpoint que serve a base exige um token válido e o servidor confere com o
// Supabase. As contas são as mesmas do Dashboard de Operações da GTF.
// ---------------------------------------------------------------------------

export function autenticacaoConfigurada() {
  return !!(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY);
}

const usuariosEmCache = new Map();
const TTL_USUARIO = 60 * 1000;

export async function usuarioDoToken(token) {
  if (!autenticacaoConfigurada()) return null;
  if (!token) return null;

  const guardado = usuariosEmCache.get(token);
  if (guardado && Date.now() - guardado.ts < TTL_USUARIO) return guardado.usuario;

  try {
    const resposta = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: process.env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000),
    });
    if (!resposta.ok) return null;
    const corpo = await resposta.json();
    if (!corpo?.id) return null;
    const usuario = { id: corpo.id, email: corpo.email };
    usuariosEmCache.set(token, { ts: Date.now(), usuario });
    return usuario;
  } catch {
    return null;
  }
}

/** Lê o Bearer do cabeçalho, seja objeto de headers ou Headers do fetch. */
export function tokenDoCabecalho(cabecalhos) {
  const bruto = cabecalhos?.authorization || cabecalhos?.Authorization
    || (typeof cabecalhos?.get === 'function' ? cabecalhos.get('authorization') : null);
  const casa = String(bruto || '').match(/^Bearer\s+(.+)$/i);
  return casa ? casa[1].trim() : null;
}

// ---------------------------------------------------------------------------
// Persistência: arquivo local, ou Supabase se estiver configurado.
// ---------------------------------------------------------------------------

const ARQUIVO_DB = path.join(DATA_DIR, 'db.json');
const BASE_VAZIA = { versao: 1, carteiras: [], transacoes: [], preferencias: {} };

function supabaseConfigurado() {
  return !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export async function lerBase({ token = null } = {}) {
  // Com login ligado, a base só sai para quem está autenticado.
  if (autenticacaoConfigurada() && !(await usuarioDoToken(token))) {
    return { status: 401, body: { erro: 'Faça login para ver as carteiras.', precisaLogin: true } };
  }

  if (supabaseConfigurado()) {
    const url = `${process.env.SUPABASE_URL}/rest/v1/sx_base?id=eq.default&select=payload`;
    const resposta = await fetch(url, {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
    });
    if (!resposta.ok) return { status: 502, body: { erro: `Supabase HTTP ${resposta.status}` } };
    const linhas = await resposta.json();
    return { status: 200, body: linhas?.[0]?.payload || BASE_VAZIA };
  }

  if (NA_VERCEL) {
    // Sem Supabase não dá pra gravar na Vercel, mas dá pra LER: a base vai
    // versionada no repositório. Vira painel de leitura, atualizado por push.
    //
    // Falha fechada de propósito: o domínio de produção é público, então a base
    // só sai se o login estiver configurado. Esquecer de definir SUPABASE_URL
    // não pode virar exposição silenciosa.
    if (!autenticacaoConfigurada()) {
      return {
        status: 503,
        body: {
          erro: 'Login não configurado neste ambiente, e sem ele a base não é servida.',
          dica: 'Defina SUPABASE_URL e SUPABASE_ANON_KEY nas variáveis do projeto.',
        },
      };
    }
    try {
      // Import dinâmico: o módulo só existe depois de scripts/publicar-base.mjs.
      const { default: doBundle } = await import('./_base.js');
      return { status: 200, body: { ...doBundle, somenteLeitura: true } };
    } catch {
      return { status: 501, body: { erro: 'Persistência no servidor não configurada.', modo: 'navegador' } };
    }
  }

  try {
    return { status: 200, body: JSON.parse(fs.readFileSync(ARQUIVO_DB, 'utf8')) };
  } catch {
    return { status: 200, body: BASE_VAZIA };
  }
}

export async function gravarBase(payload) {
  if (!payload || typeof payload !== 'object') return { status: 400, body: { erro: 'Payload inválido.' } };

  if (supabaseConfigurado()) {
    const url = `${process.env.SUPABASE_URL}/rest/v1/sx_base?on_conflict=id`;
    const resposta = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({ id: 'default', payload, atualizado_em: new Date().toISOString() }),
    });
    if (!resposta.ok) return { status: 502, body: { erro: `Supabase HTTP ${resposta.status}: ${await resposta.text()}` } };
    return { status: 200, body: { ok: true, destino: 'supabase' } };
  }

  if (NA_VERCEL) return { status: 501, body: { erro: 'Persistência no servidor não configurada.', modo: 'navegador' } };

  // Grava atômico: escreve temporário e renomeia, pra nunca deixar db.json pela metade.
  const temporario = `${ARQUIVO_DB}.tmp`;
  fs.writeFileSync(temporario, JSON.stringify(payload, null, 2));
  fs.renameSync(temporario, ARQUIVO_DB);
  return { status: 200, body: { ok: true, destino: 'arquivo', caminho: ARQUIVO_DB } };
}

export function estadoDoAmbiente() {
  // A URL e a chave publicável do Supabase são feitas para ficar no navegador.
  // A service role key nunca aparece aqui.
  // Na Vercel só é "leitura" se a base realmente veio no bundle. Sem ela o app
  // cai no navegador, e dizer outra coisa na tela seria mentira.
  const baseNoBundle = NA_VERCEL && fs.existsSync(path.join(ROOT, 'api', '_base.js'));
  return {
    brapiToken: !!process.env.BRAPI_TOKEN,
    supabase: supabaseConfigurado(),
    persistencia: supabaseConfigurado() ? 'supabase'
      : NA_VERCEL ? (baseNoBundle && autenticacaoConfigurada() ? 'leitura' : 'navegador')
      : 'arquivo',
    vercel: NA_VERCEL,
    cotahist: fs.existsSync(caminhoCotahist()),
    login: autenticacaoConfigurada(),
    supabaseUrl: process.env.SUPABASE_URL || null,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || null,
  };
}

export { ROOT, CACHE_DIR, DATA_DIR };
