// Estado do app e persistência.
//
// Grava no servidor (/api/data -> data/db.json local, ou Supabase se configurado).
// Se o servidor não tiver onde gravar, cai pro navegador sem quebrar nada.

import { hoje } from './fmt.js';
import { cabecalho } from './auth.js';
import { toast } from './ui.js';
import { razao } from './engine.js';

const CHAVE_LOCAL = 'prisma.base.v1';

const BASE_VAZIA = {
  versao: 1,
  carteiras: [],
  transacoes: [],
  preferencias: { tema: 'escuro', carteiraAtual: null, periodo: 'completo', benchmarksPadrao: ['ibov', 'cdi'] },
};

export const CORES_CARTEIRA = [
  '#5c6bf5', '#4ea8f5', '#35d6a4', '#e3b341', '#f2724b', '#c86bf5', '#e35d8f', '#48c5c5',
  '#8b95f8', '#2b7fb8', '#2f9e6b', '#a3c94a', '#c08a4a', '#9e4a6b', '#d65fc4', '#6e7fa3',
];

let base = structuredClone(BASE_VAZIA);
let destino = 'navegador';
let abas = {};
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
    /*
     * As duas marcas de acesso PRECISAM sobreviver aqui. A normalização reconstrói
     * cada carteira campo a campo, e sem elas a privada voltava ao servidor sem a
     * flag e caía na base compartilhada na primeira gravação (aconteceu em
     * 29/09/2026 com a primeira carteira privada).
     */
    // `false` explícito também sobrevive: é o que diz ao servidor "tornar pública"
    // (sem ele, a privacidade pegajosa do servidor manteria a carteira privada).
    ...(typeof c.privada === 'boolean' ? { privada: c.privada } : {}),
    ...(c.somenteLeitura ? { somenteLeitura: true } : {}),
    // Saldo em conta calculado pelas operações (ver `comCaixa`) e papéis que são
    // caixa/renda fixa e ficam fora do placar de operações.
    ...(c.caixaAutomatico === true ? { caixaAutomatico: true } : {}),
    ...(Array.isArray(c.rendaFixa) && c.rendaFixa.length ? { rendaFixa: c.rendaFixa.map(String) } : {}),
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
    // Contrapartida no saldo em conta: aponta para a transação que a gerou.
    ...(t.par ? { par: String(t.par) } : {}),
    // Venda a descoberto (posição vendida): sem a marca o motor trava a venda na posição.
    ...(t.descoberto === true ? { descoberto: true } : {}),
    // Compra que cobre vendido e crédito do resultado dele: não são fluxo (engine.semFluxo).
    ...(t.cobre === true ? { cobre: true } : {}),
    ...(t.semFluxo === true ? { semFluxo: true } : {}),
  })).filter((t) => t.dt && t.carteiraId);
  limpa.preferencias = { ...BASE_VAZIA.preferencias, ...(limpa.preferencias || {}) };
  return limpa;
}

function avisar() { for (const fn of ouvintes) fn(base); }

/** Aba com versão velha: avisa e recarrega, em vez de gravar por cima. */
function avisarDesatualizado(mensagem) {
  console.warn('[prisma]', mensagem);
  if (typeof window === 'undefined') return;
  // Sem alert e sem recarregar: o que está na tela fica, e a cópia vai para o navegador.
  try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(base)); } catch { /* cheio */ }
  toast('Não deu para gravar agora: a base mudou em outra sessão. Suas alterações estão guardadas neste navegador; recarregue quando puder.', 'alerta', 9000);
}

/**
 * Busca a base atual do servidor e refaz por cima dela as edições pendentes.
 * Devolve true quando deu para rebasear e vale tentar gravar de novo.
 */
async function rebasear() {
  try {
    const resposta = await fetch('/api/data', { headers: await cabecalho() });
    if (!resposta.ok) return false;
    const corpo = await resposta.json();
    const nova = normalizar(corpo);
    for (const refazer of pendentes) {
      try { refazer(nova); } catch (erro) { console.warn('[prisma] edição não reaplicada:', erro); }
    }
    base = nova;
    carimbo = corpo.atualizadoEm ?? null;
    carimboPrivada = corpo.atualizadoEmPrivada ?? null;
    abas = corpo.abas || abas;
    acesso = corpo.acesso || acesso;
    avisar();
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('prisma:base-mesclada'));
    return true;
  } catch {
    return false;
  }
}

export function aoMudar(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); }

// --------------------------------------------------------------- ciclo de vida

export async function carregar() {
  try {
    const resposta = await fetch('/api/data', { headers: await cabecalho() });
    if (resposta.ok) {
      const corpo = await resposta.json();
      base = normalizar(corpo);
      // Carimbo da versão carregada: o servidor recusa gravação de aba velha.
      carimbo = corpo.atualizadoEm ?? null;
      carimboPrivada = corpo.atualizadoEmPrivada ?? null;
      // Em produção a base vem do repositório e não tem onde gravar. O servidor
      // manda a verdade; guardar edição local aqui só criaria divergência
      // silenciosa entre o que cada um vê.
      destino = corpo.somenteLeitura ? 'leitura' : 'servidor';
      // Quais áreas restritas este usuário enxerga. É dica de navegação, não
      // controle: quem decide é o gate do endpoint de cada área.
      abas = corpo.abas || {};
      acesso = corpo.acesso || null;
      return base;
    }
    if (resposta.status === 401 || resposta.status === 403) { destino = 'sem-acesso'; base = structuredClone(BASE_VAZIA); return base; }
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
let emVoo = null;

/*
 * Diário das edições ainda não confirmadas pelo servidor.
 *
 * Cada edição guarda, além do efeito na base, uma função que refaz o mesmo
 * efeito sobre outra cópia da base. Quando o servidor recusa a gravação porque
 * alguém gravou antes (409), a aba busca a versão nova, refaz por cima dela o
 * que a pessoa editou e grava de novo. Antes disso a aba dava alert e
 * recarregava, e quem estava no meio de um lançamento perdia o trabalho.
 */
let pendentes = [];
function registrar(refazer) { pendentes.push(refazer); }
let carimbo = null;
let carimboPrivada = null;

export function salvar({ imediato = false } = {}) {
  clearTimeout(agendado);
  if (imediato) return gravar();
  agendado = setTimeout(gravar, 400);
  return Promise.resolve();
}

/**
 * Descarrega a gravação pendente e espera terminar.
 *
 * Toda edição agenda a gravação com 400 ms de espera, para não mandar a base
 * inteira a cada tecla. Quem recarrega a página logo depois de editar precisa
 * chamar isto antes: apagar uma carteira e recarregar na sequência descartava a
 * exclusão, que ainda estava na fila, e ela voltava do servidor intacta.
 */
export async function garantirGravado() {
  clearTimeout(agendado);
  agendado = null;
  await gravar();
}

async function gravar() {
  if (destino === 'leitura') return;
  // Uma gravação de cada vez: a segunda espera a primeira em vez de se reagendar.
  if (emVoo) await emVoo.catch(() => {});
  emVoo = enviar();
  try { await emVoo; } finally { emVoo = null; }
}

async function enviar(tentativa = 0) {
  try {
    if (destino === 'servidor') {
      const enviados = pendentes.length;
      const resposta = await fetch('/api/data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(await cabecalho()) },
        body: JSON.stringify({ ...base, atualizadoEm: carimbo, atualizadoEmPrivada: carimboPrivada }),
      });

      /*
       * 409: alguém gravou depois que esta aba carregou.
       *
       * Insistir sobrescreveria o trabalho do outro. A aba avisa e recarrega,
       * que é a única saída correta: o que está na tela é uma versão velha.
       */
      if (resposta.status === 409) {
        const corpo = await resposta.json().catch(() => ({}));
        if (tentativa < 3 && await rebasear()) return enviar(tentativa + 1);
        avisarDesatualizado(corpo?.erro || 'A base mudou em outra sessão.');
        return;
      }
      if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
      pendentes.splice(0, enviados);
      const corpo = await resposta.json().catch(() => ({}));
      carimbo = corpo?.atualizadoEm ?? carimbo;
      if (corpo && 'atualizadoEmPrivada' in corpo) carimboPrivada = corpo.atualizadoEmPrivada;
    } else {
      localStorage.setItem(CHAVE_LOCAL, JSON.stringify(base));
    }
  } catch (erro) {
    // Nunca perder dado: se o servidor falhar, guarda no navegador do mesmo jeito.
    try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(base)); } catch { /* cheio */ }
    console.error('[prisma] falha ao gravar:', erro);
  }
}

export function ondeGrava() { return destino; }
let acesso = null;
/** O que este login pode fazer (vem do servidor em /api/data). Null no modo local. */
export function meuAcesso() { return acesso; }
/*
 * Carteira que o login vê mas não edita chega marcada `somenteLeitura`. A trava
 * aqui evita a edição que o servidor ia ignorar na gravação, e que sumiria da
 * tela no próximo carregamento sem explicação.
 */
export function podeEditar(carteiraId) {
  if (destino === 'leitura') return false;
  const c = base.carteiras.find((x) => x.id === carteiraId);
  return !c?.somenteLeitura;
}
function barrar(carteiraId) {
  if (podeEditar(carteiraId)) return false;
  toast('Você tem acesso só de leitura a esta carteira.', 'alerta');
  return true;
}
export function temAba(nome) {
  // Sem resposta do servidor (modo navegador) não há login nem permissão: só as áreas restritas somem.
  if (!(nome in abas)) return !['acessos', 'tradeIdeas'].includes(nome);
  return !!abas[nome];
}
export function somenteLeitura() { return destino === 'leitura'; }
export function tudo() { return base; }

// ---------------------------------------------------------------- carteiras

export function carteiras() {
  return [...base.carteiras].sort((a, b) => a.ordem - b.ordem);
}

export function carteira(id) {
  return base.carteiras.find((c) => c.id === id) || null;
}

export function criarCarteira({ nome, descricao = '', cor, benchmarks, privada = false }) {
  const nova = {
    id: novoId(),
    nome: nome.trim(),
    descricao,
    cor: cor || CORES_CARTEIRA[base.carteiras.length % CORES_CARTEIRA.length],
    benchmarks: benchmarks?.length ? benchmarks : [...base.preferencias.benchmarksPadrao],
    criadaEm: hoje(),
    ordem: base.carteiras.length,
    ...(privada ? { privada: true } : {}),
  };
  base.carteiras.push(nova);
  registrar((b) => { if (!b.carteiras.some((c) => c.id === nova.id)) b.carteiras.push(structuredClone(nova)); });
  salvar();
  avisar();
  return nova;
}

export function atualizarCarteira(id, mudancas) {
  const alvo = carteira(id);
  if (!alvo || barrar(id)) return null;
  Object.assign(alvo, mudancas);
  const copia = structuredClone(mudancas);
  registrar((b) => { const c = b.carteiras.find((x) => x.id === id); if (c) Object.assign(c, structuredClone(copia)); });
  salvar();
  avisar();
  return alvo;
}

export function removerCarteira(id) {
  if (barrar(id)) return;
  base.carteiras = base.carteiras.filter((c) => c.id !== id);
  base.transacoes = base.transacoes.filter((t) => t.carteiraId !== id);
  if (base.preferencias.carteiraAtual === id) base.preferencias.carteiraAtual = null;
  registrar((b) => {
    b.carteiras = b.carteiras.filter((c) => c.id !== id);
    b.transacoes = b.transacoes.filter((t) => t.carteiraId !== id);
  });
  salvar();
  avisar();
}

// --------------------------------------------------------------- transações

export function transacoes(carteiraId) {
  const lista = carteiraId ? base.transacoes.filter((t) => t.carteiraId === carteiraId) : base.transacoes;
  return [...lista].sort((a, b) => (a.dt < b.dt ? -1 : a.dt > b.dt ? 1 : 0));
}

/*
 * Saldo em conta: carteira com `caixaAutomatico` tem o ticker CAIXA (cota fixa de
 * R$ 1,00), e cada compra, venda ou provento gera a contrapartida nele, ligada por
 * `par`. Assim o dinheiro que sai numa compra sai do saldo, em vez de parecer
 * aporte novo, e o patrimônio é ativos mais saldo, como no extrato da corretora.
 * Editar ou apagar a transação refaz ou apaga a contrapartida.
 */
function contrapartida(tx) {
  const c = base.carteiras.find((x) => x.id === tx.carteiraId);
  if (!c?.caixaAutomatico || tx.ticker === 'CAIXA' || tx.par) return null;
  /*
   * Vendido: a venda a descoberto não mexe no saldo (o recebido é garantia), e a
   * compra que cobre credita no saldo só o RESULTADO, sem ser fluxo. Ver semFluxo
   * no engine.
   */
  if (tx.tipo === 'venda' && tx.descoberto) return null;
  if (tx.tipo === 'compra') {
    const anteriores = base.transacoes.filter((t) => t.carteiraId === tx.carteiraId && t.id !== tx.id && t.dt <= tx.dt);
    const p = razao(anteriores).get(tx.ticker);
    if (p && p.qtd < 0) {
      const qtd = Number(tx.qtd) || 0;
      const cobertas = Math.min(qtd, -p.qtd);
      const pago = ((Number.isFinite(tx.valor) && tx.valor !== null ? tx.valor : qtd * (Number(tx.preco) || 0)) + (Number(tx.taxas) || 0)) * (qtd ? cobertas / qtd : 0);
      const resultado = p.pm * cobertas - pago;
      tx.cobre = true;
      if (Math.abs(resultado) < 0.005) return null;
      return { id: `${tx.id}-caixa`, carteiraId: tx.carteiraId, dt: tx.dt, tipo: resultado > 0 ? 'compra' : 'venda', ticker: 'CAIXA', qtd: Math.abs(resultado), preco: 1, taxas: 0, valor: null, provTipo: null, fator: null, obs: `resultado do vendido em ${tx.ticker}`, par: tx.id, semFluxo: true };
    }
  }
  const bruto = Number.isFinite(tx.valor) && tx.valor !== null ? tx.valor : (Number(tx.qtd) || 0) * (Number(tx.preco) || 0);
  const taxas = Number(tx.taxas) || 0;
  let tipo = null;
  let valor = 0;
  if (tx.tipo === 'compra' || tx.tipo === 'subscricao') { tipo = 'venda'; valor = bruto + taxas; }
  else if (tx.tipo === 'venda') { tipo = 'compra'; valor = bruto - taxas; }
  else if (tx.tipo === 'provento' || tx.tipo === 'amortizacao') { tipo = 'compra'; valor = bruto; }
  if (!tipo || !(valor > 0)) return null;
  return { id: `${tx.id}-caixa`, carteiraId: tx.carteiraId, dt: tx.dt, tipo, ticker: 'CAIXA', qtd: valor, preco: 1, taxas: 0, valor: null, provTipo: null, fator: null, obs: `saldo: ${tx.tipo} de ${tx.ticker}`, par: tx.id };
}
function registrarInsercao(inseridas) {
  const copia = structuredClone(inseridas);
  registrar((b) => {
    const ids = new Set(b.transacoes.map((t) => t.id));
    b.transacoes.push(...structuredClone(copia.filter((t) => !ids.has(t.id))));
  });
}
function comCaixa(lista) {
  const saida = [];
  for (const tx of lista) { saida.push(tx); const par = contrapartida(tx); if (par) saida.push(par); }
  return saida;
}

export function adicionarTransacao(tx) {
  if (barrar(tx.carteiraId)) return null;
  const nova = { ...tx, id: tx.id || novoId() };
  const inseridas = comCaixa([nova]);
  base.transacoes.push(...inseridas);
  registrarInsercao(inseridas);
  salvar();
  avisar();
  return nova;
}

export function adicionarTransacoes(lista) {
  if (lista.some((tx) => barrar(tx.carteiraId))) return [];
  const novas = lista.map((tx) => ({ ...tx, id: tx.id || novoId() }));
  const inseridas = comCaixa(novas);
  base.transacoes.push(...inseridas);
  registrarInsercao(inseridas);
  salvar();
  avisar();
  return novas;
}

export function atualizarTransacao(id, mudancas) {
  const alvo = base.transacoes.find((t) => t.id === id);
  if (!alvo || barrar(alvo.carteiraId)) return null;
  Object.assign(alvo, mudancas);
  base.transacoes = base.transacoes.filter((t) => t.par !== alvo.id);
  const par = contrapartida(alvo);
  if (par) base.transacoes.push(par);
  const final = structuredClone([alvo, ...(par ? [par] : [])]);
  registrar((b) => {
    b.transacoes = b.transacoes.filter((t) => t.id !== id && t.par !== id);
    b.transacoes.push(...structuredClone(final));
  });
  salvar();
  avisar();
  return alvo;
}

export function removerTransacao(id) {
  const alvo = base.transacoes.find((t) => t.id === id);
  if (alvo && barrar(alvo.carteiraId)) return;
  base.transacoes = base.transacoes.filter((t) => t.id !== id && t.par !== id);
  registrar((b) => { b.transacoes = b.transacoes.filter((t) => t.id !== id && t.par !== id); });
  salvar();
  avisar();
}

export function removerTransacoes(ids) {
  const conjunto = new Set(ids);
  if (base.transacoes.some((t) => conjunto.has(t.id) && barrar(t.carteiraId))) return;
  base.transacoes = base.transacoes.filter((t) => !conjunto.has(t.id) && !conjunto.has(t.par));
  registrar((b) => { b.transacoes = b.transacoes.filter((t) => !conjunto.has(t.id) && !conjunto.has(t.par)); });
  salvar();
  avisar();
}

// -------------------------------------------------------------- preferências

/*
 * Preferências de tela ficam no navegador de cada um.
 *
 * Elas moravam na base compartilhada, então trocar o período ou o tema gravava
 * a base inteira e mudava o carimbo para todo mundo: a aba de outra pessoa
 * levava 409 na gravação seguinte sem ter feito nada de errado. Só o que é
 * decisão da casa (benchmarks padrão e metas) continua na base.
 */
const PREF_LOCAIS = new Set(['tema', 'visual', 'periodo', 'periodoCustom', 'carteiraAtual', 'simulador']);
const chaveLocal = (chave) => `prisma.pref.${chave}`;

export function pref(chave, valor) {
  if (PREF_LOCAIS.has(chave)) {
    if (valor === undefined) {
      try {
        const guardado = localStorage.getItem(chaveLocal(chave));
        if (guardado !== null) return JSON.parse(guardado);
      } catch { /* sem armazenamento */ }
      return base.preferencias[chave];
    }
    try { localStorage.setItem(chaveLocal(chave), JSON.stringify(valor)); } catch { /* cheio */ }
    return valor;
  }
  if (valor === undefined) return base.preferencias[chave];
  if (base.preferencias[chave] === valor) return valor;
  base.preferencias[chave] = valor;
  const copia = valor === undefined ? valor : structuredClone(valor);
  registrar((b) => { b.preferencias[chave] = copia; });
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
    { const copia = structuredClone(entrada); registrar((b) => { Object.keys(b).forEach((k) => delete b[k]); Object.assign(b, structuredClone(copia)); }); }
  } else {
    const antesCarteiras = new Set(base.carteiras.map((c) => c.id));
    const antesTransacoes = new Set(base.transacoes.map((t) => t.id));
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
    const carteirasNovas = structuredClone(base.carteiras.filter((c) => !antesCarteiras.has(c.id)));
    registrar((b) => {
      const ids = new Set(b.carteiras.map((c) => c.id));
      b.carteiras.push(...structuredClone(carteirasNovas.filter((c) => !ids.has(c.id))));
    });
    registrarInsercao(base.transacoes.filter((t) => !antesTransacoes.has(t.id)));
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
  registrar((b) => { Object.keys(b).forEach((k) => delete b[k]); Object.assign(b, structuredClone(BASE_VAZIA)); });
  return salvar({ imediato: true }).then(avisar);
}
