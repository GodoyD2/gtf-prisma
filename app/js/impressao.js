// Salvar em PDF pelo diálogo do navegador: o que cada motor faz com a página.
//
// O Chromium lê o `@page` que a gente injeta na hora de imprimir e a folha sai
// do tamanho do slide (13,333 x 7,5 pol). O Safari não implementa `@page {
// size }`: imprime no papel escolhido no diálogo, que por padrão é A4 em pé, e
// o slide de 1280 px sai encolhido no alto de uma folha em pé com metade em
// branco. Mas ele RESPEITA o papel do diálogo, e um papel personalizado de
// 33,87 x 19,05 cm (960 x 540 pt) produz o mesmo PDF que o Chrome, página por
// página. Conferido em 01/09/2026 com o motor do Safari fora do diálogo
// (`scripts/webkit-print.swift`): 25 páginas, 960 x 540 pt, mesmo texto do
// Chrome; "Imprimir fundos" desmarcado não muda nada porque o CSS já pede
// `print-color-adjust: exact`; redimensionamento em 100% serve; orientação
// tem de ser Horizontal, porque em Vertical o motor vira o papel e sai 540 x
// 960. O que não dá para fazer é escolher o papel pelo documento, então no
// Safari o botão explica o cadastro do papel antes de abrir o diálogo.

import { abrirModal, fecharModal } from './ui.js';

export const ehChromium = /Chrome|Chromium|Edg/.test(navigator.userAgent) && !/OPR/.test(navigator.userAgent);

/** Filete discreto ao lado do botão, para quem lê antes de clicar. */
export function avisoDoNavegador() {
  return ehChromium
    ? 'Salvar em PDF abre o diálogo do navegador. Escolha "Salvar como PDF" e mantenha "Gráficos de fundo" marcado.'
    : 'No Safari, escolha o papel "Slide 16:9" no diálogo (33,87 x 19,05 cm, Horizontal). O botão explica o cadastro.';
}

/**
 * No Safari, explica o papel antes de abrir o diálogo. Resolve `true` quando a
 * pessoa segue para o diálogo. No Chromium resolve direto, sem modal.
 */
export function prepararNavegador() {
  if (ehChromium) return Promise.resolve(true);
  return new Promise((resolver) => {
    let seguiu = false;
    const modal = abrirModal({
      titulo: 'Salvar em PDF no Safari',
      corpo: `
        <div class="impressao">
          <p>O Safari não lê o tamanho de página que o documento declara: imprime no papel escolhido no diálogo, que por padrão é A4 em pé, e o slide sai encolhido no alto da folha.</p>
          <p>Ele respeita o papel do diálogo. Cadastre o papel do slide uma vez:</p>
          <ol class="impressao-passos">
            <li>Em <b>Tamanho do Papel</b>, escolha <b>Gerenciar Tamanhos Personalizados…</b></li>
            <li>Clique em <b>+</b>, dê o nome <b>Slide 16:9</b>, largura <b>33,87 cm</b>, altura <b>19,05 cm</b>, e as quatro margens em <b>0</b>.</li>
            <li>Confirme, escolha <b>Slide 16:9</b> como papel e <b>Horizontal</b> como orientação. Nas próximas vezes o papel já estará na lista.</li>
          </ol>
          <p class="impressao-miudo">Redimensionamento em 100%. "Imprimir fundos" não faz diferença. No Chrome nada disso é preciso.</p>
        </div>`,
      pe: `<button class="btn btn-fantasma" data-fechar>Cancelar</button><button class="btn btn-primario" data-seguir>Abrir o diálogo</button>`,
    });
    modal.querySelector('[data-seguir]').addEventListener('click', () => { seguiu = true; fecharModal(); resolver(true); });
    modal.querySelector('.modal-pe [data-fechar]').addEventListener('click', fecharModal);
    // Fechar por qualquer outro caminho (Esc, clique fora) é cancelar.
    const observador = new MutationObserver(() => { if (!document.contains(modal)) { observador.disconnect(); if (!seguiu) resolver(false); } });
    observador.observe(document.getElementById('modais'), { childList: true });
  });
}

/**
 * Copia as páginas para um filho direto do body e chama o diálogo.
 *
 * O palco vive dentro da moldura do app, e `body > *` não chega nele: a regra
 * de impressão precisa de um irmão do cabeçalho e da navegação para poder
 * esconder os dois. A cópia é descartada logo depois.
 *
 * O tamanho do papel entra por `<style>` na hora: `@page` não aceita seletor,
 * então não dá para dizer "A4 quando for nota" numa folha estática.
 *
 * O título do documento vira o nome sugerido no salvamento, e volta ao normal
 * na limpeza, senão a aba fica batizada com o nome do último arquivo.
 */
export function imprimirPaginas({ classe, html, page, margem = '0', primeiraSemMargem = false, titulo, dentroDaPagina = '', depoisDaPagina = '' }) {
  document.querySelector('body > .rel-impressao')?.remove();

  const regra = document.createElement('style');
  regra.dataset.papel = 'page';
  // `dentroDaPagina`: caixas de margem (@bottom-left etc.), para rodapé com número de página.
  regra.textContent = `@page { size: ${page}; margin: ${margem}; ${dentroDaPagina} }${primeiraSemMargem ? ' @page :first { margin: 0; }' : ''} ${depoisDaPagina}`;
  document.head.appendChild(regra);

  const tituloAntigo = document.title;
  if (titulo) document.title = titulo;

  const caixa = document.createElement('div');
  caixa.className = `${classe} rel-impressao`;
  caixa.innerHTML = html;
  document.body.appendChild(caixa);
  document.body.classList.add('rel-imprimindo');

  const limpar = () => {
    document.body.classList.remove('rel-imprimindo');
    caixa.remove();
    regra.remove();
    document.title = tituloAntigo;
    window.removeEventListener('afterprint', limpar);
  };
  window.addEventListener('afterprint', limpar);
  window.print();
  // Safari nem sempre dispara afterprint; a rede de segurança evita deixar a
  // cópia pendurada no DOM.
  setTimeout(limpar, 60_000);
}
