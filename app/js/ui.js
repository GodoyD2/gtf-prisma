// Helpers de interface: HTML seguro, toasts, modais, delegação de eventos.
//
// No visual Novo, modal e toast andam por mola (app/js/movimento.js): o modal
// nasce do botão que o abriu e volta para ele, o toast materializa e sai
// arrastado. No Clássico as chamadas ao movimento devolvem cedo.

import { ehNovo, entrarModal, sairModal, mostrarToast, tirarToast } from './movimento.js';

export function esc(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function icone(nome, classe = '') {
  return `<svg class="${classe}"><use href="#i-${nome}"/></svg>`;
}

export function criar(html) {
  const molde = document.createElement('template');
  molde.innerHTML = html.trim();
  return molde.content.firstElementChild;
}

export function $(seletor, raiz = document) { return raiz.querySelector(seletor); }
export function $$(seletor, raiz = document) { return [...raiz.querySelectorAll(seletor)]; }

export function delegar(raiz, evento, seletor, manipulador) {
  raiz.addEventListener(evento, (ev) => {
    const alvo = ev.target.closest(seletor);
    if (alvo && raiz.contains(alvo)) manipulador(ev, alvo);
  });
}

// ------------------------------------------------------------------ toasts

const ICONE_TOAST = { ok: 'info', erro: 'alerta', alerta: 'alerta', info: 'info' };

export function toast(mensagem, tipo = 'info', duracao = 4200) {
  // O cliente não vê aviso de sistema (token, modo leitura, base): só confirmação e erro de ação dele.
  if (document.documentElement.dataset.papel === 'cliente' && (tipo === 'info' || tipo === 'alerta')) return;
  const caixa = document.getElementById('toasts');
  const item = criar(`
    <div class="toast ${tipo}">
      ${icone(ICONE_TOAST[tipo] || 'info', '')}
      <div class="cresce">${esc(mensagem)}</div>
    </div>`);
  item.querySelector('svg').style.cssText = 'width:15px;height:15px;flex-shrink:0;margin-top:1px';
  if (ehNovo()) {
    mostrarToast(caixa, item);
    setTimeout(() => tirarToast(item), duracao);
    return item;
  }
  caixa.appendChild(item);
  setTimeout(() => {
    item.classList.add('saindo');
    setTimeout(() => item.remove(), 200);
  }, duracao);
  return item;
}

// ------------------------------------------------------------------- modal

let modalAberto = null;

export function abrirModal({ titulo, corpo, pe = '', largo = false, aoMontar }) {
  fecharModal();

  const fundo = criar(`
    <div class="modal-fundo">
      <div class="modal ${largo ? 'largo' : ''}" role="dialog" aria-modal="true">
        <div class="modal-cabeca">
          <h2>${esc(titulo)}</h2>
          <button class="btn btn-fantasma btn-icone btn-p" data-fechar aria-label="Fechar">${icone('fechar')}</button>
        </div>
        <div class="modal-corpo">${corpo}</div>
        ${pe ? `<div class="modal-pe">${pe}</div>` : ''}
      </div>
    </div>`);

  fundo.addEventListener('mousedown', (ev) => { if (ev.target === fundo) fecharModal(); });
  fundo.querySelector('[data-fechar]').addEventListener('click', fecharModal);

  document.getElementById('modais').appendChild(fundo);
  modalAberto = fundo;
  entrarModal(fundo, { fechar: fecharModal });

  const primeiro = fundo.querySelector('.modal-corpo input, .modal-corpo select, .modal-corpo textarea');
  if (primeiro) setTimeout(() => primeiro.focus(), 60);

  aoMontar?.(fundo);
  return fundo;
}

export function fecharModal() {
  const fundo = modalAberto;
  modalAberto = null;
  if (!fundo) return;
  // Quem espera resposta (confirmar) sabe na hora, não quando a saída termina.
  fundo.dispatchEvent(new CustomEvent('fechando'));
  if (ehNovo()) sairModal(fundo);
  else fundo.remove();
}

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && modalAberto) fecharModal();
});

export function confirmar(mensagem, { textoOk = 'Confirmar', perigo = true, titulo = 'Confirmar' } = {}) {
  return new Promise((resolve) => {
    const fundo = abrirModal({
      titulo,
      corpo: `<p style="font-size:13.5px;line-height:1.65;color:var(--txt-2)">${esc(mensagem)}</p>`,
      pe: `<button class="btn" data-nao>Cancelar</button>
           <button class="btn ${perigo ? 'btn-perigo' : 'btn-primario'}" data-sim>${esc(textoOk)}</button>`,
    });
    let respondido = false;
    const responder = (valor) => { if (respondido) return; respondido = true; resolve(valor); fecharModal(); };
    fundo.querySelector('[data-sim]').addEventListener('click', () => responder(true));
    fundo.querySelector('[data-nao]').addEventListener('click', () => responder(false));
    fundo.addEventListener('mousedown', (ev) => { if (ev.target === fundo) responder(false); });
    fundo.addEventListener('fechando', () => responder(false));
    new MutationObserver(() => { if (!document.body.contains(fundo)) responder(false); })
      .observe(document.getElementById('modais'), { childList: true });
  });
}

// ------------------------------------------------------------------- outros

export function baixarArquivo(nome, conteudo, tipo = 'application/json') {
  const url = URL.createObjectURL(new Blob([conteudo], { type: `${tipo};charset=utf-8` }));
  const ancora = document.createElement('a');
  ancora.href = url;
  ancora.download = nome;
  ancora.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function escolherArquivo(aceita = '.json,.csv,.txt') {
  return new Promise((resolve) => {
    const entrada = document.createElement('input');
    entrada.type = 'file';
    entrada.accept = aceita;
    entrada.onchange = () => {
      const arquivo = entrada.files?.[0];
      if (!arquivo) return resolve(null);
      const leitor = new FileReader();
      leitor.onload = () => resolve({ nome: arquivo.name, texto: String(leitor.result) });
      leitor.readAsText(arquivo, 'utf-8');
    };
    entrada.click();
  });
}

export function estadoVazio({ titulo, texto, acao = '' }) {
  return `<div class="vazio">
    ${icone('vazio')}
    <h3>${esc(titulo)}</h3>
    ${texto ? `<p>${esc(texto)}</p>` : ''}
    ${acao}
  </div>`;
}

export function marcarEstado(id, situacao, texto) {
  const alvo = document.getElementById(id);
  if (!alvo) return;
  alvo.querySelector('.ponto').className = `ponto ${situacao}`;
  alvo.querySelector('span:last-child').textContent = texto;
}
