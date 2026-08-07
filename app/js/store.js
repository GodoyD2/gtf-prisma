// Estado do app e persistência.
//
// Grava no servidor (/api/data -> data/db.json local, ou Supabase se configurado).
// Se o servidor não tiver onde gravar, cai pro navegador sem quebrar nada.

import { hoje } from './fmt.js';
import { cabecalho } from './auth.js';

const CHAVE_LOCAL = 'prisma.base.v1';

const BASE_VAZIA = {
  versao: 1,
  carteiras: [],
  transacoes: [],
  preferencias: { tema: 'escuro', carteiraAtual: null, periodo: 'completo', benchmarksPadrao: ['ibov', 'cdi'] },
};

export const CORES_CARTEIRA = ['#5c6bf5', '#4ea8f5', '#35d6a4', '#e3b341', '#f2724b', '#c86bf5', '#e35d8f', '#48c5c5'];

let base = structuredClone(BASE_VAZIA);
let destino = 'navegador';
const ouvintes = new Set();

// --------------------------------------------------------------- utilidades

function novoId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// Cuidado: Number(null) é 0 e Number.isFinite(0) é true. Sem esta guarda,
// "sem valor informado" viraria "valor zero" e zeraria a carteira inteira.
function numeroOuNulo(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const convertido = Number(valor);
  return Number.isFinite(convertido) ? convertido : null;
}

function normalizar(bruta) {
  const limpa = { ...structuredClone(BASE_VAZIA), ...(bruta || {}) };
  limpa.carteiras = (limpa.carteiras || []).map((c, i) => ({
    id: c.id || novoId(),
    nome: c.nome || `Carteira ${i + 1}`,
    cor: c.cor || CORES_CARTEIRA[i % CORES_CARTEIRA.length],
    descricao: c.descricao || '',
    benchmarks: Array.isArray(c.benchmarks) && c.benchmarks.length ? c.benchmarks : ['ibov', 'cdi'],
    criadaEm: c.criadaEm || hoje(),
    ordem: Number.isFinite(c.ordem) ? c.ordem : i,
  }));
  limpa.transacoes = (limpa.transacoes || []).map((t) => ({
    id: t.id || novoId(),
    carteiraId: t.carteiraId,
    dt: String(t.dt || '').slice(0, 10),
    tipo: t.tipo || 'compra',
    ticker: String(t.ticker || '').toUpperCase(),
    qtd: Number(t.qtd) || 0,
    preco: Number(t.preco) || 0,
    taxas: Number(t.taxas) || 0,
    valor: numeroOuNulo(t.valor),
    provTipo: t.provTipo || null,
    fator: numeroOuNulo(t.fator),
    obs: t.obs || '',
  })).filter((t) => t.dt && t.carteiraId);
  limpa.preferencias = { ...BASE_VAZIA.preferencias, ...(limpa.preferencias || {}) };
  return limpa;
}

function avisar() { for (const fn of ouvintes) fn(base); }

export function aoMudar(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); }

// --------------------------------------------------------------- ciclo de vida

export async function carregar() {
  try {
    const resposta = await fetch('/api/data', { headers: await cabecalho() });
    if (resposta.ok) {
      const corpo = await resposta.json();
      base = normalizar(corpo);
      // Em produção a base vem do repositório e não tem onde gravar. O servidor
      // manda a verdade; guardar edição local aqui só criaria divergência
      // silenciosa entre o que cada um vê.
      destino = corpo.somenteLeitura ? 'leitura' : 'servidor';
      return base;
    }
    if (resposta.status === 401) { destino = 'sem-acesso'; base = structuredClone(BASE_VAZIA); return base; }
    if (resposta.status !== 501) throw new Error(`HTTP ${resposta.status}`);
  } catch { /* cai pro navegador */ }

  destino = 'navegador';
  try {
    const guardado = localStorage.getItem(CHAVE_LOCAL);
    base = normalizar(guardado ? JSON.parse(guardado) : null);
  } catch { base = structuredClone(BASE_VAZIA); }
  return base;
}

let agendado = null;
let gravando = false;

export function salvar({ imediato = false } = {}) {
  clearTimeout(agendado);
  if (imediato) return gravar();
  agendado = setTimeout(gravar, 400);
  return Promise.resolve();
}

async function gravar() {
  if (destino === 'leitura') return;
  if (gravando) { agendado = setTimeout(gravar, 300); return; }
  gravando = true;
  try {
    if (destino === 'servidor') {
      const resposta = await fetch('/api/data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(await cabecalho()) },
        body: JSON.stringify(base),
      });
      if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    } else {
      localStorage.setItem(CHAVE_LOCAL, JSON.stringify(base));
    }
  } catch (erro) {
    // Nunca perder dado: se o servidor falhar, guarda no navegador do mesmo jeito.
    try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(base)); } catch { /* cheio */ }
    console.error('[prisma] falha ao gravar:', erro);
  } finally {
    gravando = false;
  }
}

export function ondeGrava() { return destino; }
export function somenteLeitura() { return destino === 'leitura'; }
export function tudo() { return base; }

// ---------------------------------------------------------------- carteiras

export function carteiras() {
  return [...base.carteiras].sort((a, b) => a.ordem - b.ordem);
}

export function carteira(id) {
  return base.carteiras.find((c) => c.id === id) || null;
}

export function criarCarteira({ nome, descricao = '', cor, benchmarks }) {
  const nova = {
    id: novoId(),
    nome: nome.trim(),
    descricao,
    cor: cor || CORES_CARTEIRA[base.carteiras.length % CORES_CARTEIRA.length],
    benchmarks: benchmarks?.length ? benchmarks : [...base.preferencias.benchmarksPadrao],
    criadaEm: hoje(),
    ordem: base.carteiras.length,
  };
  base.carteiras.push(nova);
  salvar();
  avisar();
  return nova;
}

export function atualizarCarteira(id, mudancas) {
  const alvo = carteira(id);
  if (!alvo) return null;
  Object.assign(alvo, mudancas);
  salvar();
  avisar();
  return alvo;
}

export function removerCarteira(id) {
  base.carteiras = base.carteiras.filter((c) => c.id !== id);
  base.transacoes = base.transacoes.filter((t) => t.carteiraId !== id);
  if (base.preferencias.carteiraAtual === id) base.preferencias.carteiraAtual = null;
  salvar();
  avisar();
}

// --------------------------------------------------------------- transações

export function transacoes(carteiraId) {
  const lista = carteiraId ? base.transacoes.filter((t) => t.carteiraId === carteiraId) : base.transacoes;
  return [...lista].sort((a, b) => (a.dt < b.dt ? -1 : a.dt > b.dt ? 1 : 0));
}

export function adicionarTransacao(tx) {
  const nova = { ...tx, id: tx.id || novoId() };
  base.transacoes.push(nova);
  salvar();
  avisar();
  return nova;
}

export function adicionarTransacoes(lista) {
  const novas = lista.map((tx) => ({ ...tx, id: tx.id || novoId() }));
  base.transacoes.push(...novas);
  salvar();
  avisar();
  return novas;
}

export function atualizarTransacao(id, mudancas) {
  const alvo = base.transacoes.find((t) => t.id === id);
  if (!alvo) return null;
  Object.assign(alvo, mudancas);
  salvar();
  avisar();
  return alvo;
}

export function removerTransacao(id) {
  base.transacoes = base.transacoes.filter((t) => t.id !== id);
  salvar();
  avisar();
}

export function removerTransacoes(ids) {
  const conjunto = new Set(ids);
  base.transacoes = base.transacoes.filter((t) => !conjunto.has(t.id));
  salvar();
  avisar();
}

// -------------------------------------------------------------- preferências

export function pref(chave, valor) {
  if (valor === undefined) return base.preferencias[chave];
  if (base.preferencias[chave] === valor) return valor;
  base.preferencias[chave] = valor;
  salvar();
  return valor;
}

// ------------------------------------------------------------ import/export

export function exportar() {
  return JSON.stringify({ ...base, exportadoEm: new Date().toISOString(), app: 'prisma' }, null, 2);
}

export async function importar(texto, { substituir = false } = {}) {
  const entrada = normalizar(JSON.parse(texto));
  if (substituir) {
    base = entrada;
  } else {
    const idsExistentes = new Set(base.carteiras.map((c) => c.id));
    const mapaNomes = new Map(base.carteiras.map((c) => [c.nome.toLowerCase(), c.id]));
    const remapa = new Map();

    for (const nova of entrada.carteiras) {
      const jaExiste = mapaNomes.get(nova.nome.toLowerCase());
      if (jaExiste) { remapa.set(nova.id, jaExiste); continue; }
      const id = idsExistentes.has(nova.id) ? novoId() : nova.id;
      remapa.set(nova.id, id);
      base.carteiras.push({ ...nova, id, ordem: base.carteiras.length });
    }

    const chaves = new Set(base.transacoes.map(chaveTransacao));
    for (const tx of entrada.transacoes) {
      const carteiraId = remapa.get(tx.carteiraId) || tx.carteiraId;
      const candidata = { ...tx, carteiraId, id: novoId() };
      if (chaves.has(chaveTransacao(candidata))) continue;
      chaves.add(chaveTransacao(candidata));
      base.transacoes.push(candidata);
    }
  }
  await salvar({ imediato: true });
  avisar();
  return { carteiras: entrada.carteiras.length, transacoes: entrada.transacoes.length };
}

function chaveTransacao(tx) {
  return [tx.carteiraId, tx.dt, tx.tipo, tx.ticker, tx.qtd, tx.preco, tx.valor].join('|');
}

export function limparTudo() {
  base = structuredClone(BASE_VAZIA);
  return salvar({ imediato: true }).then(avisar);
}
