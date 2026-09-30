// Visual do painel: Clássico (o de sempre) ou Novo (rebranding, etapa 1).
//
// É só roupa: nenhum número, rota ou dado muda com a escolha. O atributo
// `data-visual="novo"` no <html> liga o `app/css/visual-novo.css`; sem ele o
// painel fica exatamente como era.
//
// A escolha mora em dois lugares. `localStorage` é o que permite aplicar o
// visual ANTES da primeira pintura (script curto no <head> do index.html) e é
// o único que persiste em produção, onde a base é somente leitura. A
// preferência da base (`store.pref('visual')`) acompanha o mecanismo que o tema
// já usa, para quem roda com base gravável.

import * as store from './store.js';
import { iniciarMovimento } from './movimento.js';

export const CHAVE_VISUAL = 'prisma.visual';
export const VISUAIS = ['classico', 'novo'];

function valido(valor) { return VISUAIS.includes(valor) ? valor : null; }

function lerLocal() {
  try { return valido(localStorage.getItem(CHAVE_VISUAL)); } catch { return null; }
}

function gravarLocal(valor) {
  try { localStorage.setItem(CHAVE_VISUAL, valor); } catch { /* navegador sem espaço */ }
}

/** Liga ou desliga o atributo no <html>. Clássico é a ausência do atributo. */
export function aplicarVisual(valor) {
  const raiz = document.documentElement;
  if (valor === 'novo') raiz.dataset.visual = 'novo';
  else delete raiz.dataset.visual;
}

export function visualAtual() {
  return document.documentElement.dataset.visual === 'novo' ? 'novo' : 'classico';
}

/**
 * Chamada depois de a base carregar. O navegador vence (é o que já foi pintado);
 * sem escolha local, vale a da base; sem nenhuma, Clássico.
 */
export function sincronizarVisual() {
  const local = lerLocal();
  const daBase = valido(store.pref('visual'));
  const valor = local || daBase || 'classico';
  if (!local && daBase) gravarLocal(daBase);
  aplicarVisual(valor);
  return valor;
}

/** Escolha explícita do usuário (Ajustes). */
export function definirVisual(valor) {
  const escolhido = valido(valor) || 'classico';
  gravarLocal(escolhido);
  aplicarVisual(escolhido);
  store.pref('visual', escolhido);
  return escolhido;
}

// ------------------------------------------------- favicon e cor do navegador

/*
 * O Novo traz o próprio favicon (SPEC 3.5: ladrilho de tinta com o prisma e os
 * três raios, e o inverso quando o sistema está escuro) e pinta a barra do
 * navegador com o papel do tema. O Clássico volta ao que o index.html declara,
 * lido uma vez na carga para não duplicar o valor aqui.
 */
const FAVICON_NOVO = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><style>.q{fill:#202456}.p{fill:#F5F5F2}.r1{stroke:#F5F5F2}.r2{stroke:#A0A1B4}.r3{stroke:#6B6D8D}@media (prefers-color-scheme:dark){.q{fill:#DCDFF5}.p{fill:#202456}.r1{stroke:#202456}.r2{stroke:#6B6F96}.r3{stroke:#9A9EBD}}</style><rect class="q" width="32" height="32" rx="7"/><path class="p" d="M3.6 23.07L11.6 6.07A1 1 0 0 1 13.4 6.07L21.4 23.07A1 1 0 0 1 20.5 24.5L4.5 24.5A1 1 0 0 1 3.6 23.07Z"/><g fill="none" stroke-width="2.4" stroke-linecap="round"><path class="r3" d="M19.38 14.89L27.8 21.01"/><path class="r2" d="M19.38 14.89L27.8 15.78"/><path class="r1" d="M19.38 14.89L27.8 11.14"/></g></svg>',
)}`;
const COR_NOVO = { claro: '#f5f5f2', escuro: '#0a0c1a' };
const original = { icone: null, cor: null };

function aplicarMarca() {
  if (typeof document === 'undefined') return;
  const icone = document.querySelector('link[rel="icon"]');
  const cor = document.querySelector('meta[name="theme-color"]');
  if (original.icone === null && icone) original.icone = icone.getAttribute('href');
  if (original.cor === null && cor) original.cor = cor.getAttribute('content');
  const novo = visualAtual() === 'novo';
  const tema = document.documentElement.dataset.tema === 'claro' ? 'claro' : 'escuro';
  const querIcone = novo ? FAVICON_NOVO : original.icone;
  const querCor = novo ? COR_NOVO[tema] : original.cor;
  if (icone && querIcone && icone.getAttribute('href') !== querIcone) icone.setAttribute('href', querIcone);
  if (cor && querCor && cor.getAttribute('content') !== querCor) cor.setAttribute('content', querCor);
}

if (typeof document !== 'undefined') {
  // O script do <head> já pôs o atributo: favicon e cor certos desde a entrada.
  aplicarMarca();
  new MutationObserver(aplicarMarca).observe(document.documentElement, { attributes: true, attributeFilter: ['data-visual', 'data-tema'] });
  iniciarMovimento();
}
