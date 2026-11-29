// Casca do celular (abaixo de 701 px), do board "Equipe no celular" do canvas:
// topo compacto (título, busca, Carlos e conta), barra de áreas no pé e o menu de
// cada área numa folha que sobe de baixo. Substitui, com a casca nova ligada, o menu
// antigo com a barra de abas (celular.css e celular.js seguem valendo para tabela
// virando cartão e para o tamanho de letra dos campos).
//
// Não conhece permissão nem rota: as áreas, os menus e o papel vêm da casca
// (`paraOCelular` em casca.js), que é quem já decide isso para a tela larga.
// O cliente ganha a barra com as telas da carteira dele e não vê o Carlos.

import { abrirPaleta } from './movimento.js';
import { abrirAssistente, assistenteAberto } from './assistente.js';
import { esc } from './ui.js';

const largo = () => window.matchMedia('(min-width: 701px)').matches;
const ic = (d, t = 20, traco = 1.75) => `<svg aria-hidden="true" width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${traco}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const LUPA = '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>';
const CARLOS = '<rect x="4" y="8" width="16" height="11" rx="2"/><path d="M12 8V4M9 13v2M15 13v2"/>';
const CONTA = '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>';
const FECHAR = '<path d="M6 6l12 12M18 6L6 18"/>';
/** Ícones das telas da carteira, na barra do cliente. */
const IC_ABA = {
  resumo: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  rentabilidade: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  proventos: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
  operacoes: '<path d="M7 7h13l-3-3M17 17H4l3 3"/>',
  relatorio: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h7M9 17h5"/>',
};

export function montarCelular({ app, principal, casca }) {
  const topo = document.createElement('header');
  topo.className = 'cc-topo';
  principal.insertBefore(topo, principal.firstChild);

  const barra = document.createElement('nav');
  barra.className = 'cc-barra';
  app.appendChild(barra);

  const folha = document.createElement('div');
  folha.className = 'cc-folha';
  folha.hidden = true;
  folha.innerHTML = '<div class="cc-veu" data-cc-fechar></div><section class="cc-painel" role="dialog" aria-modal="true"><header class="cc-folha-cab"><h2></h2><button type="button" class="cc-bt" data-cc-fechar aria-label="Fechar">' + ic(FECHAR, 20, 2) + '</button></header><div class="cc-miolo"></div></section>';
  document.body.appendChild(folha);
  let aberta = null;

  function fechar() {
    if (folha.hidden) return;
    folha.hidden = true;
    aberta = null;
    document.documentElement.classList.remove('cc-com-folha');
    for (const b of barra.querySelectorAll('[aria-expanded]')) b.setAttribute('aria-expanded', 'false');
  }
  function abrir(id, titulo, html) {
    if (aberta === id) { fechar(); return; }
    aberta = id;
    folha.querySelector('h2').textContent = titulo;
    folha.querySelector('.cc-miolo').innerHTML = html;
    folha.hidden = false;
    document.documentElement.classList.add('cc-com-folha');
    for (const b of barra.querySelectorAll('[data-cc-area]')) b.setAttribute('aria-expanded', String(b.dataset.ccArea === id));
    folha.querySelector('.cc-miolo a, .cc-miolo button')?.focus({ preventScroll: true });
  }

  function folhaDaConta() {
    const admin = casca.ehAdmin();
    const papel = casca.papel();
    const email = casca.email();
    const claro = document.documentElement.dataset.tema === 'claro';
    const vercomo = admin
      ? `<div class="cs-secao">Ver como</div><div class="cc-papeis">${[['admin', 'Administrador'], ['equipe', 'Equipe'], ['cliente', 'Cliente']]
        .map(([id, rot]) => `<button type="button" data-cs-papel="${id}" class="${id === papel ? 'on' : ''}" aria-pressed="${id === papel}">${rot}</button>`).join('')}</div>`
      : '';
    const sistema = casca.sistema();
    return `<div class="cs-dica">${esc(email || 'Sem login nesta cópia local')}</div>
      ${vercomo}
      ${sistema.length ? `<div class="cs-secao cs-seguinte">Sistema</div>${sistema.map((i) => `<a href="${i.href}">${esc(i.rotulo)}</a>`).join('')}` : '<a href="#/ajustes">Ajustes</a>'}
      <div class="cs-secao cs-seguinte">Aparência</div>
      <button type="button" data-acao="tema">${claro ? 'Tema escuro' : 'Tema claro'}</button>
      ${email ? '<button type="button" data-cc-sair>Sair</button>' : ''}`;
  }

  barra.addEventListener('click', (ev) => {
    const alvo = ev.target.closest('[data-cc-area]');
    if (!alvo || alvo.dataset.ccDireto === '1') { fechar(); return; }
    ev.preventDefault();
    abrir(alvo.dataset.ccArea, alvo.dataset.ccTitulo, casca.miolo(alvo.dataset.ccArea));
  });

  topo.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-cc-busca]')) { fechar(); abrirPaleta(); return; }
    if (ev.target.closest('[data-cc-carlos]')) { fechar(); abrirAssistente(!assistenteAberto()); return; }
    if (ev.target.closest('[data-cc-conta]')) abrir('conta', 'Conta', folhaDaConta());
  });

  folha.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-cc-fechar]')) { fechar(); return; }
    const papel = ev.target.closest('[data-cs-papel]')?.dataset.csPapel;
    if (papel) { fechar(); casca.trocarPapel(papel); return; }
    if (ev.target.closest('[data-cc-sair]')) { casca.sair(); return; }
    // Tema é tratado por delegação no body (main.js): fecha depois de o clique subir.
    if (ev.target.closest('[data-acao="tema"]')) { setTimeout(fechar, 0); return; }
    casca.aoClicarNoMenu(ev);
    if (ev.target.closest('[data-cs-fixar], [data-cs-soltar]')) { folha.querySelector('.cc-miolo').innerHTML = casca.miolo(aberta); return; }
    if (ev.target.closest('a[href], [data-cs-nova-carteira]')) fechar();
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') fechar(); });
  window.addEventListener('hashchange', fechar);
  window.matchMedia('(min-width: 701px)').addEventListener('change', () => { if (largo()) fechar(); });

  function desenharTopo() {
    const atual = casca.atual();
    const papel = casca.papel();
    const conta = `<button type="button" class="cc-bt" data-cc-conta aria-label="Conta">${ic(CONTA)}</button>`;
    if (papel === 'cliente') {
      topo.innerHTML = `<a class="cc-marca" href="#/" aria-label="Prisma Interno"><svg width="28" height="28" aria-hidden="true"><use href="#i-prisma-novo"/></svg><b>PRISMA <span class="cc-interno">INTERNO</span></b></a><span class="cc-cresce"></span>${conta}`;
      return;
    }
    const areas = casca.areas();
    const area = areas.find((a) => a.on);
    const emHoje = atual.rota === 'hoje' || atual.rota === 'inicio';
    const dia = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()).replace('-feira', '');
    const titulo = emHoje
      ? `<div class="cc-tit"><h1>Hoje</h1><span>${esc(dia)}</span></div>`
      : `<div class="cc-tit cc-tit-area"><span>${esc(area?.titulo || 'Sistema')}</span></div>`;
    topo.innerHTML = `${titulo}
      <button type="button" class="cc-bt" data-cc-busca aria-label="Buscar">${ic(LUPA, 20, 2)}</button>
      <button type="button" class="cc-bt cc-carlos" data-cc-carlos aria-label="Abrir o Carlos">${ic(CARLOS)}</button>
      ${conta}`;
  }

  function desenharBarra() {
    if (casca.papel() === 'cliente') {
      const abas = casca.abasDoCliente();
      barra.setAttribute('aria-label', 'Telas da carteira');
      barra.innerHTML = abas.map((a) => `<a href="${a.href}" data-cc-area="${a.rota}" data-cc-direto="1" class="${a.on ? 'on' : ''}"${a.on ? ' aria-current="page"' : ''}>${ic(IC_ABA[a.rota] || '', 22)}<span>${esc(a.rotulo)}</span></a>`).join('');
      return;
    }
    barra.setAttribute('aria-label', 'Áreas');
    barra.innerHTML = casca.areas().map((a) => `<a href="${a.href}" data-cc-area="${a.id}" data-cc-titulo="${esc(a.titulo)}" data-cc-direto="${a.direto ? 1 : 0}" class="${a.on ? 'on' : ''}"${a.on ? ' aria-current="page"' : ''}${a.direto ? '' : ' aria-haspopup="dialog" aria-expanded="false"'}>${casca.icone(a.id, 22)}<span>${esc(a.nome)}</span></a>`).join('');
  }

  return {
    atualizar() {
      fechar();
      desenharTopo();
      desenharBarra();
    },
  };
}
