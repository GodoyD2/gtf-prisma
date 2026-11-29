// Casca nova (prévia): trilho de áreas, menu da área, barra de topo, cabeçalho
// da tela com as abas da carteira e o Carlos encaixado à direita.
//
// Segue o canvas aprovado (Main, Equipe, Carteira). O que a casca NÃO faz:
// nenhum número é calculado aqui. O retorno ao lado de cada carteira vem do
// `contextoDe` do main.js, a saúde e o mercado de /api/hoje, e a permissão de
// cada item é a mesma do menu antigo (`store.temAba`). Abaixo de 701 px a casca
// não liga (CSS) e vale o menu antigo com a barra de abas do celular.
//
// Papel ("Ver como"): administrador, equipe ou cliente. Só muda o desenho; o
// servidor continua barrando pelo login de verdade.

import * as store from './store.js';
import * as auth from './auth.js';
import { esc } from './ui.js';
import { nomeDaEmpresa } from './nomes.js';
import { pct, data as dataBr } from './fmt.js';
import { abrirPaleta } from './movimento.js';
import { corDaCarteira } from './charts.js';
import { abrirAssistente, assistenteAberto, aoAbrirAssistente, encaixarAssistente, vendoNoAssistente } from './assistente.js';
import { lerFavoritos, nomesJaCarregados, pegarNomesDosPapeis, linkEmpresa } from './ativo/comum.js';
import { montarCelular } from './casca-celular.js';
import { recursosLocais } from './casca-bandeira.js';

/** As três carteiras da casa, na ordem em que a casa as apresenta. */
export const DA_CASA = ['gtf-dividendos', 'gtf-agressiva', 'gtf-bdrs'];

const ABAS_DA_CARTEIRA = [
  { rota: 'resumo', rotulo: 'Resumo' },
  { rota: 'rentabilidade', rotulo: 'Rentabilidade' },
  { rota: 'proventos', rotulo: 'Proventos' },
  { rota: 'operacoes', rotulo: 'Operações' },
  { rota: 'transacoes', rotulo: 'Transações' },
  { rota: 'relatorio', rotulo: 'Relatório' },
];
const ROTAS_DE_CARTEIRA = new Set(ABAS_DA_CARTEIRA.map((a) => a.rota));
/** As duas páginas iniciais: a Hoje e a Início (prévia, #/inicio). Para a casca, valem como a mesma tela. */
const ENTRADA = new Set(['hoje', 'inicio']);
/** O cliente não lança nem edita: a aba de transações não é dele. */
const ABAS_DO_CLIENTE = new Set(['resumo', 'rentabilidade', 'proventos', 'operacoes', 'relatorio']);

const IC = {
  hoje: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  carteiras: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  estudo: '<path d="M9 4v5M9 15v5M15 3v4M15 17v4"/><rect x="7" y="9" width="4" height="6" rx="1"/><rect x="13" y="7" width="4" height="10" rx="1"/>',
  bw: '<path d="M3 21h18M5 21V10M19 21V10M9.5 21V10M14.5 21V10M2 10l10-6 10 6z"/>',
  mesa: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  sistema: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  lupa: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  carlos: '<rect x="4" y="8" width="16" height="11" rx="2"/><path d="M12 8V4M9 13v2M15 13v2"/>',
  conta: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  fixar: '<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/>',
};
const svg = (d, t = 20, traco = 1.75) => `<svg class="ic" width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${traco}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

/** Área -> itens do menu. `rota` é sempre uma rota que existe no main.js. */
export const AREAS = [
  { id: 'hoje', nome: 'Hoje', itens: [{ rota: 'hoje', rotulo: 'Hoje' }, { rota: 'agenda', rotulo: 'Agenda' }] },
  {
    id: 'carteiras', nome: 'Carteiras', itens: [
      { rota: 'carteiras', rotulo: 'Todas as carteiras' },
      ...ABAS_DA_CARTEIRA.map((a) => ({ ...a, carteira: true })),
    ],
  },
  {
    id: 'estudo', nome: 'Estudo', itens: [
      { rota: 'ativo', rotulo: 'Mercado', aba: 'ativo' },
      { rota: 'acoes', rotulo: 'Encontrar ações', aba: 'ativo' },
      // Vistas de Encontrar ações (mapa de setores, comparação da seleção): rotas vivas, fora do menu.
      { rota: 'setores', rotulo: 'Mapa de setores', aba: 'ativo', oculto: true, como: 'acoes' },
      { rota: 'comparar', rotulo: 'Comparar', aba: 'ativo', oculto: true, como: 'acoes' },
      // Área própria (`guia`, fechada por padrão): quem edita ou publica também a recebe em `abas`.
      { rota: 'guia', rotulo: 'Guia de Ações', aba: 'guia' },
      // Mesma área do Guia de Ações (desde 13/11/2026): quem cuida de um cuida do outro.
      { rota: 'guia-bdrs', rotulo: 'Guia de BDRs', aba: 'guia' },
      { rota: 'valor', rotulo: 'Sistema de valor', aba: 'ativo' },
      { rota: 'research', rotulo: 'Research', aba: 'ativo' },
      { rota: 'simulador', rotulo: 'Simulador', aba: 'simulador' },
      { rota: 'aprender', rotulo: 'Aprender', aba: 'ativo' },
    ],
  },
  {
    id: 'bw', nome: 'Brazil Wealth', rodape: 'Área fechada. Só entra quem o administrador liberou.', itens: [
      { rota: 'bw-visao', rotulo: 'Visão geral', aba: 'bw' },
      { rota: 'bw', rotulo: 'Painel macro', aba: 'bw' },
      { rota: 'bw-carta', rotulo: 'Carta Macro', aba: 'bw' },
      { rota: 'bw-propostas', rotulo: 'Propostas', aba: 'bw' },
      { rota: 'bw-rf', rotulo: 'Renda fixa', aba: 'bw' },
      { rota: 'bw-regras', rotulo: 'Regras do motor', aba: 'bw' },
    ],
  },
  {
    id: 'mesa', nome: 'Mesa', itens: [
      { rota: 'trade-ideas', rotulo: 'Trade Ideas', aba: 'tradeIdeas' },
      { rota: 'noticias', rotulo: 'Notícias', aba: 'noticias' },
      { rota: 'gerador', rotulo: 'Assessoria', aba: 'gerador' },
    ],
  },
  {
    id: 'sistema', nome: 'Sistema', noPe: true, soAdmin: true, rodape: 'Só administrador vê esta área.', itens: [
      { rota: 'saude', rotulo: 'Saúde dos dados', aba: 'acessos', local: true },
      { rota: 'acessos', rotulo: 'Acessos', aba: 'acessos' },
      { rota: 'ajustes', rotulo: 'Ajustes' },
    ],
  },
];

const AREA_DA_ROTA = {};
const ITEM_DA_ROTA = {};
for (const area of AREAS) for (const item of area.itens) { AREA_DA_ROTA[item.rota] = area; ITEM_DA_ROTA[item.rota] = item; }

// ------------------------------------------------------- preferências locais
// Conforto do navegador, nunca dado: papel da prévia, Carlos aberto, recentes e fixados.

const CHAVE_PAPEL = 'prisma.casca.verComo';
const CHAVE_CARLOS = 'prisma.casca.carlos';
const CHAVE_RECENTES = 'prisma.casca.recentes';
const CHAVE_FIXADOS = 'prisma.casca.fixados';
const ler = (chave) => { try { return localStorage.getItem(chave); } catch { return null; } };
const gravar = (chave, valor) => { try { if (valor == null) localStorage.removeItem(chave); else localStorage.setItem(chave, valor); } catch { /* vale até recarregar */ } };
/** A única página inicial é a Início (#/hoje redireciona para ela). */
export const rotaDeEntrada = () => 'inicio';
const lerLista = (chave) => { try { const l = JSON.parse(ler(chave) || '[]'); return Array.isArray(l) ? l.filter((x) => x && typeof x.h === 'string' && typeof x.r === 'string') : []; } catch { return []; } };

// ------------------------------------------------------------------- papel

/** Sem login (modo local) não há acesso para ler: a prévia trata como administrador. */
export function ehAdminDeVerdade() {
  const acesso = store.meuAcesso();
  return acesso ? !!acesso.admin : true;
}

/** 'admin' | 'equipe' | 'cliente'. Para o administrador, o que ele escolheu em "Ver como". */
export function papel() {
  if (ehAdminDeVerdade()) {
    const visto = ler(CHAVE_PAPEL);
    return visto === 'equipe' || visto === 'cliente' ? visto : 'admin';
  }
  const perfil = perfilDe(store.meuAcesso());
  return perfil === 'cliente' ? 'cliente' : 'equipe';
}

/**
 * A entrada de uma regra de Acessos: 'admin', 'cliente' ou 'equipe'. O perfil gravado na
 * tela Acessos manda; sem ele, cliente é quem tem carteira de entrada e não edita. Mesma
 * conta do `perfilDe` de api/_permissoes.js (o servidor não depende desta).
 */
export function perfilDe(r) {
  if (!r) return 'equipe';
  if (r.admin) return 'admin';
  if (r.perfil === 'cliente' || r.perfil === 'equipe') return r.perfil;
  return r.inicial && r.editar === false ? 'cliente' : 'equipe';
}

/** "Ver como" vindo de outra tela (Acessos): grava o papel e abre o destino, ou a entrada dele. */
export function verComo(papelPedido, destino = null) {
  if (!ehAdminDeVerdade()) return;
  gravar(CHAVE_PAPEL, papelPedido === 'admin' ? null : papelPedido);
  const alvo = destino || desvioDoPapel(rotaDeEntrada()) || `#/${rotaDeEntrada()}`;
  if (location.hash === alvo) opcoes.redesenhar?.(); else location.hash = alvo;
}

function carteiraDoCliente() {
  const lista = store.carteiras();
  const inicial = store.meuAcesso()?.inicial;
  const guardada = store.pref('carteiraAtual');
  return [inicial, guardada, lista[0]?.id].find((id) => id && store.carteira(id)) || null;
}

/** Cliente entra direto na carteira dele: Hoje e a lista de carteiras não são telas dele. */
export function desvioDoPapel(rota) {
  if (papel() !== 'cliente' || (!ENTRADA.has(rota) && rota !== 'carteiras')) return null;
  const id = carteiraDoCliente();
  return id ? `#/${encodeURIComponent(id)}/resumo` : null;
}

// ------------------------------------------------------------ dados do topo

let hojeGuardado = null;
let hojeEm = 0;
let ultimoHoje = null;
/** /api/hoje (mercado; para administrador, saúde, pendências e acessos). Um pedido a cada dois minutos. */
export function pegarHoje({ forcar = false } = {}) {
  if (!forcar && hojeGuardado && Date.now() - hojeEm < 120000) return hojeGuardado;
  hojeEm = Date.now();
  const pedido = (async () => {
    const r = await fetch('/api/data?acao=hoje', { headers: await auth.cabecalho() });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const corpo = await r.json();
    ultimoHoje = corpo;
    return corpo;
  })();
  hojeGuardado = pedido;
  pedido.then(() => { pintarEstado(); pintarSelo(); }, () => { if (hojeGuardado === pedido) hojeGuardado = null; });
  return pedido;
}

let cotacoesAte = null;
/** O main.js avisa a data do último ponto de cada carteira montada: é o "Cotações de DD/MM" da equipe. */
export function informarDados(ate) {
  if (!ate || (cotacoesAte && ate <= cotacoesAte)) return;
  cotacoesAte = ate;
  pintarEstado();
}

// ------------------------------------------------------------------ estado

let montada = false;
let opcoes = {};
let trilho; let menu; let topo; let abas; let linha;
let atual = { rota: 'hoje', carteiraId: null, ticker: null, href: (r) => `#/${r}` };
let aposDesenhar = null;
let carlosAutomatico = false;
const retornos = new Map();

const largo = () => window.matchMedia('(min-width: 701px)').matches;
const diaMes = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
const classeDoSinal = (v) => (v > 0 ? 'alta' : v < 0 ? 'baixa' : '');

export function esquecerRetornos(id = null) {
  if (id) retornos.delete(id); else retornos.clear();
}

function pedirRetorno(id) {
  if (retornos.has(id) || !opcoes.retornoDaCarteira) return;
  retornos.set(id, undefined);
  Promise.resolve(opcoes.retornoDaCarteira(id)).then((v) => {
    if (!retornos.has(id)) return;
    retornos.set(id, Number.isFinite(v) ? v : null);
    for (const alvo of menu.querySelectorAll(`[data-cs-ret="${CSS.escape(id)}"]`)) pintarRetorno(alvo, id);
  }, () => retornos.delete(id));
}
function pintarRetorno(alvo, id) {
  const v = retornos.get(id);
  alvo.textContent = Number.isFinite(v) ? pct(v) : '';
  alvo.className = `cs-ret ${Number.isFinite(v) ? classeDoSinal(v) : ''}`;
}

// --------------------------------------------------------------- montagem

/** O Carlos encaixa ao lado da tela na casca larga. Para o cliente ele flutua: a tela dele é centrada. */
function encaixar() {
  encaixarAssistente(largo() && papel() !== 'cliente' ? linha : null);
}

export function iniciarCasca(o = {}) {
  if (montada) return;
  const app = document.querySelector('.app');
  const principal = app?.querySelector('.principal');
  const topoDaTela = principal?.querySelector('.topo');
  const tela = principal?.querySelector('.tela');
  if (!principal || !topoDaTela || !tela) return;
  montada = true;
  opcoes = o;
  document.documentElement.dataset.casca = 'nova';

  trilho = document.createElement('nav');
  trilho.className = 'cs-trilho';
  trilho.setAttribute('aria-label', 'Áreas');
  menu = document.createElement('nav');
  menu.className = 'cs-menu';
  app.insertBefore(trilho, principal);
  app.insertBefore(menu, principal);

  topo = document.createElement('header');
  topo.className = 'cs-topo';
  principal.insertBefore(topo, principal.firstChild);

  // O cabeçalho da tela e a tela ficam numa coluna; o Carlos encaixa ao lado dela, abaixo do topo.
  linha = document.createElement('div');
  linha.className = 'cs-linha';
  const corpo = document.createElement('div');
  corpo.className = 'cs-corpo';
  principal.insertBefore(linha, topoDaTela);
  linha.appendChild(corpo);
  corpo.appendChild(topoDaTela);
  corpo.appendChild(tela);

  abas = document.createElement('nav');
  abas.className = 'cs-abas';
  abas.id = 'cs-abas';
  abas.setAttribute('aria-label', 'Telas da carteira');
  abas.hidden = true;
  topoDaTela.appendChild(abas);

  encaixar();
  window.matchMedia('(min-width: 701px)').addEventListener('change', encaixar);
  aoAbrirAssistente((aberto) => {
    document.documentElement.dataset.carlos = aberto ? 'aberto' : 'fechado';
    topo.querySelector('[data-cs-carlos]')?.setAttribute('aria-pressed', String(aberto));
  });
  // Quem já escolheu, vale a escolha; quem nunca mexeu, o Carlos acompanha as telas de carteira.
  if (ler(CHAVE_CARLOS) === '1' && largo()) abrirAssistente(true, { foco: false });

  topo.addEventListener('click', aoClicarNoTopo);
  menu.addEventListener('click', aoClicarNoMenu);
  document.addEventListener('click', (ev) => { if (!ev.target.closest('.cs-conta-menu, [data-cs-conta]')) fecharConta(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') fecharConta(); });
  celular = montarCelular({ app, principal, casca: paraOCelular });

  pegarHoje().catch(() => {});
}

function aoClicarNoTopo(ev) {
  if (ev.target.closest('[data-cs-busca]')) { abrirPaleta(); return; }
  if (ev.target.closest('[data-cs-carlos]')) {
    const abrir = !assistenteAberto();
    carlosAutomatico = false;
    gravar(CHAVE_CARLOS, abrir ? '1' : '0');
    abrirAssistente(abrir);
    return;
  }
  const papelPedido = ev.target.closest('[data-cs-papel]')?.dataset.csPapel;
  if (papelPedido) { trocarPapel(papelPedido); return; }
  if (ev.target.closest('[data-cs-conta]')) { alternarConta(); return; }
  if (ev.target.closest('[data-cs-sair]')) { auth.sair().then(() => location.reload()); return; }
  // Fecha depois de o clique terminar de subir: o tema é tratado por delegação no body, e item já removido não chega lá.
  if (ev.target.closest('.cs-conta-menu a, .cs-conta-menu button')) setTimeout(fecharConta, 0);
}

function trocarPapel(papelPedido) {
  gravar(CHAVE_PAPEL, papelPedido === 'admin' ? null : papelPedido);
  const desvio = desvioDoPapel(atual.rota);
  if (desvio) location.hash = desvio;
  else if (papelPedido !== 'cliente' && !ENTRADA.has(atual.rota)) location.hash = `#/${rotaDeEntrada()}`;
  else opcoes.redesenhar?.();
}

function aoClicarNoMenu(ev) {
  const fixar = ev.target.closest('[data-cs-fixar]');
  if (fixar) {
    const h = fixar.dataset.csFixar;
    const fixados = lerLista(CHAVE_FIXADOS);
    const item = lerLista(CHAVE_RECENTES).find((x) => x.h === h);
    if (item && !fixados.some((x) => x.h === h)) gravar(CHAVE_FIXADOS, JSON.stringify([...fixados, item].slice(0, 8)));
    desenharMenu();
    return;
  }
  const soltar = ev.target.closest('[data-cs-soltar]');
  if (soltar) {
    gravar(CHAVE_FIXADOS, JSON.stringify(lerLista(CHAVE_FIXADOS).filter((x) => x.h !== soltar.dataset.csSoltar)));
    desenharMenu();
    return;
  }
  if (ev.target.closest('[data-cs-nova-carteira]')) {
    const clicar = () => document.querySelector('#topo-acoes [data-nova]')?.click();
    if (atual.rota === 'carteiras') clicar();
    else { aposDesenhar = clicar; location.hash = '#/carteiras'; }
  }
}

/** O main.js chama no fim de cada desenho: ação que dependia da tela seguinte existir. */
export function depoisDeDesenhar() {
  const fn = aposDesenhar;
  aposDesenhar = null;
  if (fn) fn();
}

// ------------------------------------------------------------------- conta

function fecharConta() {
  topo?.querySelector('.cs-conta-menu')?.remove();
  topo?.querySelector('[data-cs-conta]')?.setAttribute('aria-expanded', 'false');
}
function alternarConta() {
  if (topo.querySelector('.cs-conta-menu')) { fecharConta(); return; }
  const quem = auth.usuario();
  const admin = papel() === 'admin';
  const claro = document.documentElement.dataset.tema === 'claro';
  const caixa = document.createElement('div');
  caixa.className = 'cs-conta-menu';
  caixa.setAttribute('role', 'menu');
  caixa.innerHTML = `
    ${quem?.email ? `<div class="cs-conta-quem">${esc(quem.email)}</div>` : '<div class="cs-conta-quem">Sem login nesta cópia local</div>'}
    ${admin && store.temAba('acessos') ? `<a role="menuitem" href="#/acessos">Acessos</a>${recursosLocais() ? '<a role="menuitem" href="#/saude">Saúde dos dados</a>' : ''}` : ''}
    <a role="menuitem" href="#/ajustes">Ajustes</a>
    <button role="menuitem" type="button" data-acao="tema">${claro ? 'Tema escuro' : 'Tema claro'}</button>
    ${quem?.email ? '<button role="menuitem" type="button" data-cs-sair>Sair</button>' : ''}`;
  topo.appendChild(caixa);
  topo.querySelector('[data-cs-conta]').setAttribute('aria-expanded', 'true');
}

// ---------------------------------------------------------------- recentes

const nomeBonito = (nome, ticker) => nomeDaEmpresa(ticker, nome);

function registrarRecente({ rota, ticker }) {
  if (rota === 'hoje' || rota === 'carteiras' || ROTAS_DE_CARTEIRA.has(rota)) return;
  const item = ITEM_DA_ROTA[rota];
  let novo = null;
  if (rota === 'ativo' && ticker) novo = { h: linkEmpresa(ticker), r: ticker, t: 1 };
  else if (item) novo = { h: `#/${rota}`, r: item.rotulo };
  if (!novo) return;
  const lista = lerLista(CHAVE_RECENTES).filter((x) => x.h !== novo.h);
  gravar(CHAVE_RECENTES, JSON.stringify([novo, ...lista].slice(0, 8)));
}

/** Atalho guardado só aparece se o papel de agora enxerga a tela dele. */
function atalhoVisivel(x) {
  if (x.t) return store.temAba('ativo');
  const rota = x.h.replace(/^#\//, '');
  const area = AREA_DA_ROTA[rota];
  return !!area && visiveis(area, false).some((i) => i.rota === rota);
}

let pedindoNomes = false;
function atalho(x, botao) {
  const nomes = nomesJaCarregados();
  const nome = x.t ? nomes?.get(x.r) : null;
  if (x.t && !nomes && !pedindoNomes && store.temAba('ativo')) {
    pedindoNomes = true;
    pegarNomesDosPapeis().then(() => { if (AREA_DA_ROTA[atual.rota]?.id === 'hoje') desenharMenu(); }).catch(() => {});
  }
  return `<div class="cs-atalho"><a href="${esc(x.h)}">${x.t ? `<b>${esc(x.r)}</b>${nome ? `<span>${esc(nomeBonito(nome, x.r))}</span>` : ''}` : `<span>${esc(x.r)}</span>`}</a>${botao}</div>`;
}

// -------------------------------------------------------------------- menu

function itemVisivel(item, temCarteira) {
  if (item.oculto) return false;
  if (item.local && !recursosLocais()) return false;
  if (item.aba && !store.temAba(item.aba)) return false;
  if (item.carteira && !temCarteira) return false;
  return true;
}
/** Fora do papel de administrador, da área Sistema sobra só o que é de todo login (Ajustes, pelo menu da conta). */
const visiveis = (area, temCarteira) => area.itens.filter((i) => itemVisivel(i, temCarteira) && !(area.soAdmin && i.aba && papel() !== 'admin'));

function linhaDaCarteira(c, { sel = false } = {}) {
  const destino = ROTAS_DE_CARTEIRA.has(atual.rota) ? atual.rota : 'resumo';
  pedirRetorno(c.id);
  const v = retornos.get(c.id);
  return `<a href="#/${encodeURIComponent(c.id)}/${destino}" class="cs-cart${sel ? ' on' : ''}"${sel ? ' aria-current="page"' : ''}>
    <i style="background:${esc(corDaCarteira(c.cor) || 'var(--txt-3)')}"></i><span class="cs-nome">${esc(c.nome)}</span>
    <span class="cs-ret ${Number.isFinite(v) ? classeDoSinal(v) : ''}" data-cs-ret="${esc(c.id)}">${Number.isFinite(v) ? pct(v) : ''}</span></a>`;
}

function menuDeHoje() {
  const lista = store.carteiras();
  const daCasa = DA_CASA.map((id) => lista.find((c) => c.id === id)).filter(Boolean);
  const admin = papel() === 'admin';
  const mostradas = admin ? daCasa : lista.slice(0, 8);
  const outras = admin ? lista.filter((c) => !DA_CASA.includes(c.id)).slice(0, 6) : [];
  const fixados = [...lerFavoritos().slice(0, 6).map((t) => ({ h: linkEmpresa(t), r: t, t: 1, fav: 1 })), ...lerLista(CHAVE_FIXADOS)];
  const recentes = lerLista(CHAVE_RECENTES).filter((x) => !fixados.some((f) => f.h === x.h) && atalhoVisivel(x)).slice(0, 3);
  const fixar = (x) => `<button type="button" class="cs-mini" data-cs-fixar="${esc(x.h)}" aria-label="Fixar ${esc(x.r)}" title="Fixar">${svg(IC.fixar, 14, 2)}</button>`;
  const soltar = (x) => (x.fav ? '' : `<button type="button" class="cs-mini on" data-cs-soltar="${esc(x.h)}" aria-label="Soltar ${esc(x.r)}" title="Soltar">${svg(IC.fixar, 14, 2)}</button>`);
  const naAgenda = atual.rota === 'agenda';
  return `
    <a href="#/agenda" class="${naAgenda ? 'on' : ''}"${naAgenda ? ' aria-current="page"' : ''}>Agenda da semana</a>
    ${mostradas.length ? `<div class="cs-secao cs-seguinte">${admin ? 'Carteiras da casa' : 'Carteiras que acompanho'}</div>${mostradas.map((c) => linhaDaCarteira(c)).join('')}` : ''}
    ${outras.length ? `<div class="cs-secao cs-seguinte">Privadas e de cliente</div>${outras.map((c) => linhaDaCarteira(c)).join('')}` : ''}
    ${fixados.length ? `<div class="cs-secao cs-seguinte">Fixados</div>${fixados.map((x) => atalho(x, soltar(x))).join('')}` : ''}
    <div class="cs-secao cs-seguinte">Abertos por último</div>
    ${recentes.length ? recentes.map((x) => atalho(x, fixar(x))).join('') : '<div class="cs-dica">O que você abrir aparece aqui.</div>'}
    <span class="cs-cresce"></span>
    ${fixados.length ? '' : '<div class="cs-pe">Fixe aqui a tela ou o papel que você abre todo dia.</div>'}`;
}

function menuDeCarteiras() {
  const lista = store.carteiras();
  const emCarteira = ROTAS_DE_CARTEIRA.has(atual.rota);
  const sel = (c) => emCarteira && c.id === atual.carteiraId;
  const daCasa = DA_CASA.map((id) => lista.find((c) => c.id === id)).filter(Boolean);
  const outras = lista.filter((c) => !DA_CASA.includes(c.id));
  const podeCriar = !store.somenteLeitura() && store.meuAcesso()?.criar !== false && papel() !== 'cliente';
  return `
    <a href="#/carteiras" class="${atual.rota === 'carteiras' ? 'on' : ''}"${atual.rota === 'carteiras' ? ' aria-current="page"' : ''}>Todas as carteiras</a>
    ${daCasa.length ? `<div class="cs-secao cs-meio">Da casa</div>${daCasa.map((c) => linhaDaCarteira(c, { sel: sel(c) })).join('')}` : ''}
    <div class="cs-secao cs-seguinte">Privadas e de cliente</div>
    ${outras.length ? outras.map((c) => linhaDaCarteira(c, { sel: sel(c) })).join('') : '<div class="cs-dica">Só aparecem para quem tem acesso.</div>'}
    <span class="cs-cresce"></span>
    ${podeCriar ? '<button type="button" class="cs-nova" data-cs-nova-carteira>Nova carteira</button>' : ''}`;
}

function menuDaArea(area, temCarteira) {
  const itens = visiveis(area, temCarteira);
  const ativo = atual.rota === 'ativo' && atual.ticker ? null : (ITEM_DA_ROTA[atual.rota]?.como || atual.rota);
  const problemas = ultimoHoje?.saude?.problemas || 0;
  const linhas = itens.map((i) => {
    const on = i.rota === ativo;
    const selo = i.rota === 'saude' ? `<span class="cs-selo" data-cs-selo${problemas ? '' : ' hidden'}>${problemas || ''}</span>` : '';
    return `<a href="${atual.href(i.rota)}" class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}><span class="cs-nome">${esc(i.rotulo)}</span>${selo}</a>`;
  }).join('');
  let extra = '';
  if (area.id === 'estudo') {
    const favoritos = lerFavoritos().slice(0, 8);
    const nomes = nomesJaCarregados();
    extra = `<div class="cs-secao cs-seguinte">Favoritos</div>${favoritos.length
      ? favoritos.map((t) => `<div class="cs-atalho"><a href="${esc(linkEmpresa(t))}"${atual.ticker === t ? ' class="on"' : ''}><b>${esc(t)}</b>${nomes?.get(t) ? `<span>${esc(nomeBonito(nomes.get(t), t))}</span>` : ''}</a></div>`).join('')
      : '<div class="cs-dica">Marque a estrela num papel para ele ficar aqui.</div>'}`;
  }
  return `<div class="cs-secao">${esc(area.nome)}</div>${linhas}${extra}${area.rodape && !(area.soAdmin && papel() !== 'admin') ? `<span class="cs-cresce"></span><div class="cs-pe">${esc(area.rodape)}</div>` : ''}`;
}

function desenharMenu() {
  const temCarteira = !!(atual.carteiraId && store.carteira(atual.carteiraId));
  const area = areaAtual();
  const miolo = area.id === 'hoje' ? menuDeHoje() : area.id === 'carteiras' ? menuDeCarteiras() : menuDaArea(area, temCarteira);
  menu.innerHTML = `<div class="cs-marca">PRISMA <span class="cs-interno">INTERNO</span></div>${miolo}`;
  menu.setAttribute('aria-label', area.id === 'hoje' ? 'Atalhos' : area.nome);
}

const areaAtual = () => AREA_DA_ROTA[atual.rota] || AREAS[0];

function pintarSelo() {
  const selo = menu?.querySelector('[data-cs-selo]');
  if (!selo) return;
  const n = ultimoHoje?.saude?.problemas || 0;
  selo.textContent = n || '';
  selo.hidden = !n;
}

// -------------------------------------------------------------------- topo

function estadoHtml() {
  const quem = papel();
  const saude = ultimoHoje?.saude;
  if (quem === 'admin' && saude) {
    const ate = saude.dadosAte ? `Dados até ${diaMes(saude.dadosAte)}` : '';
    return ate ? `<span class="cs-estado ok"><i></i>${ate}</span>` : '';
  }
  const ate = saude?.dadosAte || cotacoesAte;
  if (!ate) return '';
  return quem === 'cliente'
    ? `<span class="cs-fechamento">Dados do fechamento de ${dataBr(ate)}</span>`
    : `<span class="cs-estado ok"><i></i>Cotações de ${diaMes(ate)}</span>`;
}
function pintarEstado() {
  const alvo = topo?.querySelector('[data-cs-estado]');
  if (alvo) alvo.innerHTML = estadoHtml();
}

function desenharTopo() {
  const quem = papel();
  const area = areaAtual();
  const emHoje = atual.rota === 'hoje';
  const aberto = assistenteAberto();
  const verComo = ehAdminDeVerdade() && (emHoje || quem !== 'admin')
    ? `<div class="cs-vercomo" role="group" aria-label="Ver como"><span>Ver como</span>${[['admin', 'Administrador'], ['equipe', 'Equipe'], ['cliente', 'Cliente']]
      .map(([id, rotulo]) => `<button type="button" data-cs-papel="${id}"${id === quem ? ' aria-pressed="true" class="on"' : ' aria-pressed="false"'}>${rotulo}</button>`).join('')}</div>`
    : '';
  const conta = `<button type="button" class="cs-conta" data-cs-conta aria-label="Conta e acessos" aria-haspopup="menu" aria-expanded="false">${svg(IC.conta, 18)}</button>`;

  if (quem === 'cliente') {
    topo.innerHTML = `<div class="cs-topo-miolo">
      <svg class="cs-logo" width="30" height="30" role="img" aria-label="Prisma Interno"><use href="#i-prisma-novo"/></svg>
      <div class="cs-casa"><b>PRISMA INTERNO</b><span>GTF Capital</span></div>
      <span class="cs-cresce"></span>
      <span data-cs-estado>${estadoHtml()}</span>
      ${verComo}
      ${conta}</div>`;
    return;
  }

  const hojeTexto = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  const esquerda = emHoje
    ? `<h1>Hoje</h1>${quem === 'equipe' ? `<span class="cs-data">${esc(hojeTexto)}</span>` : ''}`
    : `<span class="cs-area">${esc(area.nome)}</span>`;
  const busca = area.id === 'estudo' ? 'Ir direto a um papel: PETR4, Itaú' : 'Buscar ou perguntar';
  topo.innerHTML = `${esquerda}<span class="cs-cresce"></span>
    <button type="button" class="cs-busca${verComo ? ' curta' : ''}" data-cs-busca>${svg(IC.lupa, 16, 2)}<span>${busca}</span><kbd>⌘K</kbd></button>
    <span data-cs-estado>${estadoHtml()}</span>
    ${verComo}
    <button type="button" class="cs-bt" data-cs-carlos aria-pressed="${aberto}">${svg(IC.carlos, 18)}<span>Carlos</span></button>
    ${conta}`;
}

/** Para onde leva o atalho de uma área (trilho largo e barra do celular). */
function destinoDaArea(a, temCarteira) {
  if (a.id === 'hoje') return `#/${rotaDeEntrada()}`;
  if (a.id === 'carteiras') {
    const idDaCarteira = [atual.carteiraId, store.pref('carteiraAtual')].find((id) => id && store.carteira(id));
    return idDaCarteira ? `#/${encodeURIComponent(idDaCarteira)}/resumo` : '#/carteiras';
  }
  return atual.href(visiveis(a, temCarteira)[0].rota);
}

function desenharTrilho() {
  const temCarteira = !!(atual.carteiraId && store.carteira(atual.carteiraId));
  const area = areaAtual();
  const destino = (a) => destinoDaArea(a, temCarteira);
  const link = (a) => {
    const on = a === area;
    return `<a href="${destino(a)}" class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}>${svg(IC[a.id])}<span>${esc(a.nome)}</span></a>`;
  };
  const comItens = AREAS.filter((a) => visiveis(a, temCarteira).length && !(a.soAdmin && papel() !== 'admin'));
  trilho.innerHTML = `<a class="cs-logo" href="#/${rotaDeEntrada()}" aria-label="Prisma Interno"><svg width="30" height="30" role="img" aria-label="Prisma Interno"><use href="#i-prisma-novo"/></svg></a>
    ${comItens.filter((a) => !a.noPe).map(link).join('')}<span class="cs-cresce"></span>${comItens.filter((a) => a.noPe).map(link).join('')}`;
}

/** Redesenha trilho, menu e topo para a rota atual. Chamado no começo de cada `desenhar()`. */
export function atualizarCasca({ rota, carteiraId, ticker, href }) {
  if (!montada) return;
  atual = { rota, carteiraId, ticker: ticker || null, href };
  const raiz = document.documentElement;
  raiz.dataset.papel = papel();
  raiz.dataset.area = areaAtual().id;
  registrarRecente(atual);
  fecharConta();
  encaixar();
  desenharTrilho();
  desenharMenu();
  desenharTopo();
  celular?.atualizar();

  // Carlos só abre quando a pessoa clica: nada de abrir sozinho nas carteiras.

  const carteira = carteiraId ? store.carteira(carteiraId) : null;
  const item = ITEM_DA_ROTA[rota];
  const vendo = ROTAS_DE_CARTEIRA.has(rota) && carteira ? `${carteira.nome}, ${item?.rotulo || ''}`
    : rota === 'ativo' && ticker ? ticker
    : item?.rotulo || '';
  vendoNoAssistente(vendo ? `vendo ${vendo}` : '');
}

// ----------------------------------------------------------------- celular
// Abaixo de 701 px a casca vira barra de áreas no pé, topo compacto e folhas de menu
// (app/js/casca-celular.js). As áreas, os menus e o papel são os mesmos da casca larga.

let celular = null;
const paraOCelular = {
  papel: () => papel(),
  ehAdmin: () => ehAdminDeVerdade(),
  atual: () => atual,
  icone: (nome, t = 22) => svg(IC[nome], t),
  /** Áreas da barra: as do trilho, menos a Sistema, que mora na folha da conta. */
  areas() {
    const temCarteira = !!(atual.carteiraId && store.carteira(atual.carteiraId));
    const daVez = areaAtual();
    return AREAS.filter((a) => !a.noPe && visiveis(a, temCarteira).length && !(a.soAdmin && papel() !== 'admin'))
      .map((a) => ({ id: a.id, nome: a.id === 'bw' ? 'BW' : a.nome, titulo: a.nome, href: destinoDaArea(a, temCarteira), on: a === daVez, direto: a.id === 'hoje' }));
  },
  /** O mesmo miolo do menu da área, para a folha. */
  miolo(id) {
    const temCarteira = !!(atual.carteiraId && store.carteira(atual.carteiraId));
    const area = AREAS.find((a) => a.id === id) || AREAS[0];
    return area.id === 'hoje' ? menuDeHoje() : area.id === 'carteiras' ? menuDeCarteiras() : menuDaArea(area, temCarteira);
  },
  sistema: () => (papel() === 'admin' ? visiveis(AREAS.find((a) => a.id === 'sistema'), false).map((i) => ({ href: atual.href(i.rota), rotulo: i.rotulo })) : []),
  /** Telas da carteira do cliente, para a barra dele. */
  abasDoCliente() {
    const id = atual.carteiraId && store.carteira(atual.carteiraId) ? atual.carteiraId : carteiraDoCliente();
    if (!id) return [];
    return ABAS_DA_CARTEIRA.filter((a) => ABAS_DO_CLIENTE.has(a.rota))
      .map((a) => ({ rota: a.rota, rotulo: a.rota === 'relatorio' ? 'Documentos' : a.rotulo, href: `#/${encodeURIComponent(id)}/${a.rota}`, on: a.rota === atual.rota }));
  },
  aoClicarNoMenu: (ev) => aoClicarNoMenu(ev),
  trocarPapel: (p) => trocarPapel(p),
  sair: () => auth.sair().then(() => location.reload()),
  email: () => auth.usuario()?.email || null,
};

// ------------------------------------------------------ cabeçalho da tela

const TITULO_DA_ROTA = { agenda: 'Agenda', ativo: 'Mercado', acoes: 'Encontrar ações', setores: 'Encontrar ações', comparar: 'Comparar', research: 'Research', valor: 'Sistema de valor', 'bw-regras': 'Regras do motor', 'bw-rf': 'Renda fixa' };

function ultimoGiro(carteiraId) {
  let ultimo = null;
  for (const t of store.transacoes(carteiraId)) {
    if ((t.tipo === 'compra' || t.tipo === 'venda') && t.ticker !== 'CAIXA' && (!ultimo || t.dt > ultimo)) ultimo = t.dt;
  }
  return ultimo;
}

/*
 * Período maior que o histórico da carteira é o mesmo recorte de "Completo"
 * (`recortar` no main.js devolve a série inteira quando o corte cai antes do
 * primeiro ponto). O botão repetido sai da faixa, a não ser que seja o escolhido.
 */
const MESES_DO_PERIODO = { '3m': 3, '6m': 6, '1a': 12, '2a': 24, '3a': 36 };
function enxugarPeriodos(acoes, ctx) {
  const datas = ctx?.datas;
  if (!acoes || !datas || datas.length < 2) return;
  const primeira = datas[0];
  const ultima = datas[datas.length - 1];
  for (const botao of acoes.querySelectorAll('.segmento [data-periodo]')) {
    const meses = MESES_DO_PERIODO[botao.dataset.periodo];
    if (!meses || botao.classList.contains('ativo')) continue;
    const corte = new Date(`${ultima}T00:00:00Z`);
    corte.setUTCMonth(corte.getUTCMonth() - meses);
    if (corte.toISOString().slice(0, 10) <= primeira) botao.hidden = true;
  }
}

/**
 * Um cabeçalho só por tela. O main.js escreve o título e as ações da tela em
 * `#topo-titulo` e `#topo-acoes`, como sempre; aqui a casca troca o título das
 * telas de carteira pelo nome com as etiquetas, põe as abas embaixo e esconde
 * o cabeçalho onde ele repetiria o que a tela já diz (Hoje, página da empresa).
 */
export function vestirCabecalho({ rota, carteiraId, ticker, ctx = null }) {
  if (!montada) return;
  const cabeca = document.querySelector('.principal .topo');
  const titulo = document.getElementById('topo-titulo');
  const acoes = document.getElementById('topo-acoes');
  if (!cabeca || !titulo) return;
  const carteira = carteiraId ? store.carteira(carteiraId) : null;
  const deCarteira = ROTAS_DE_CARTEIRA.has(rota) && !!carteira;
  const cliente = papel() === 'cliente';
  cabeca.classList.toggle('cs-oculto', ENTRADA.has(rota) || rota === 'agenda' || rota === 'comparar' || rota === 'bw-visao' || (rota === 'ativo' && !!ticker));
  cabeca.classList.toggle('cs-de-carteira', deCarteira);
  acoes?.querySelector('[data-cs-relatorio]')?.remove();
  enxugarPeriodos(acoes, ctx);

  if (!deCarteira) {
    abas.hidden = true;
    abas.innerHTML = '';
    const h1 = titulo.querySelector('h1');
    if (h1 && TITULO_DA_ROTA[rota]) h1.textContent = TITULO_DA_ROTA[rota];
    return;
  }

  const etiquetas = [];
  if (!cliente) {
    if (DA_CASA.includes(carteira.id)) etiquetas.push('carteira da casa');
    else if (carteira.privada) etiquetas.push('privada');
    if (carteira.somenteLeitura) etiquetas.push('somente leitura');
    const giro = ultimoGiro(carteira.id);
    if (giro) etiquetas.push(DA_CASA.includes(carteira.id) ? `giro mensal, último em ${dataBr(giro)}` : `última operação em ${dataBr(giro)}`);
  }
  titulo.innerHTML = `${cliente ? '' : `<i class="cs-ponto" style="background:${esc(corDaCarteira(carteira.cor) || 'var(--txt-3)')}"></i>`}
    <h1>${cliente ? 'Carteira ' : ''}${esc(carteira.nome)}</h1>${etiquetas.map((e) => `<span class="cs-chip">${esc(e)}</span>`).join('')}`;
  // O "Baixar o relatório do mês" do cliente vem da tela dele (views/cliente.js), só quando há PDF publicado.

  const lista = cliente ? ABAS_DA_CARTEIRA.filter((a) => ABAS_DO_CLIENTE.has(a.rota)) : ABAS_DA_CARTEIRA;
  // Para o cliente a aba Relatório é a dos documentos publicados (views/cliente.js).
  const rotuloDa = (a) => (cliente && a.rota === 'relatorio' ? 'Documentos' : a.rotulo);
  abas.innerHTML = lista.map((a) => `<a href="#/${encodeURIComponent(carteira.id)}/${a.rota}"${a.rota === rota ? ' aria-current="page" class="on"' : ''}>${rotuloDa(a)}</a>`).join('');
  abas.hidden = false;
}
