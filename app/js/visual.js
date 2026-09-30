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
