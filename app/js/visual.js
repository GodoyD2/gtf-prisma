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
 * sem escolha, o Novo.
 */
export function sincronizarVisual() {
  // O Novo é o padrão: só fica no Clássico quem escolheu o Clássico neste navegador.
  const valor = lerLocal() || 'novo';
  aplicarVisual(valor);
  return valor;
}

/** Escolha explícita do usuário (Ajustes). */
export function definirVisual(valor) {
  const escolhido = valido(valor) || 'novo';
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
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#1c2150"/><path d="M1.5 16.2L15 15.4L15 16.9L1.5 18Z" fill="#fff"/><path d="M19 14.2L30.5 9.5L30.5 13.4L19.6 15.8Z" fill="#4d5cf0"/><path d="M19.8 16.4L30.5 16L30.5 19.6L20.3 17.8Z" fill="#22b3b0"/><path d="M20.5 18.6L30.5 22.4L30.5 26L21 19.9Z" fill="#a58cff"/><path d="M14.3 4.5L3.5 26.5L15 16.2Z" fill="#3949c9"/><path d="M3.5 26.5L15 16.2L20.2 26.5Z" fill="#171b48"/><path d="M14.3 4.5L25 26.5L20.2 26.5L15 16.2Z" fill="#6f84ff"/></svg>',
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
