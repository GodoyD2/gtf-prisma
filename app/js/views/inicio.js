// Tela Início (prévia): a página inicial calma, alternativa à Hoje (#/hoje).
//
// Uma coisa por vez: a saudação com a frase do dia, as carteiras em cartões
// grandes, UMA linha de atenção que só existe quando há o que resolver, a faixa
// de mercado, de onde a pessoa parou e três atalhos. O detalhe (saúde dos dados,
// lista de research, acessos) mora nas telas próprias, a um clique.
//
// Mesmas fontes da Hoje e nenhuma conta nova: carteira vem do `contextoDe` (o
// retorno do dia é o `retorno` do último ponto da série do motor), mercado e
// pendências de /api/hoje, a contagem de research do catálogo de /api/ativo. O
// que não tem dado some; nada é preenchido por estimativa.

import * as store from '../store.js';
import { moeda, pct, numero, data as dataBr, hoje as hojeIso, somaDias } from '../fmt.js';
import { esc } from '../ui.js';
import { corDaCarteira } from '../charts.js';
import { pegarAtivo, linkEmpresa, lerRecentes, nomesJaCarregados, pegarNomesDosPapeis, nomeBonito } from '../ativo/comum.js';
import { DA_CASA, AREAS, papel, pegarHoje } from '../casca.js';
import { contextoDe } from '../main.js';
import { recursosLocais } from '../casca-bandeira.js';
import { primeiraVez, animarNumeros, entradaEmCascata, desenharCurva, rolarPara, alturaNaMola, umAUm, chegou } from '../motion.js';

// ------------------------------------------------------------------- peças

const IC = {
  seta: '<path d="m9 6 6 6-6 6"/>',
  abre: '<path d="m6 9 6 6 6-6"/>',
  guia: '<path d="M12 6.5C10.5 5 8 4.5 4 4.5v13c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2v-13c-4 0-6.5.5-8 2z"/><path d="M12 6.5v13"/>',
  research: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h7M9 17h5"/>',
  macro: '<path d="M3 20h18"/><path d="m5 16 4-5 4 3 6-8"/>',
  papel: '<path d="M9 4v5M9 15v5M15 3v4M15 17v4"/><rect x="7" y="9" width="4" height="6" rx="1"/><rect x="13" y="7" width="4" height="10" rx="1"/>',
  tela: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9.5h18"/>',
  carteira: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  volta: '<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4.5V9h4.5"/>',
};
function ic(d, t = 18, traco = 1.75) {
  return `<svg class="ini-ic" width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${traco}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}

const classe = (v) => (v > 0 ? 'alta' : v < 0 ? 'baixa' : '');
const diaMes = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
const POR_EXTENSO = ['', 'A carteira', 'As duas carteiras', 'As três carteiras', 'As quatro carteiras', 'As cinco carteiras', 'As seis carteiras'];
const COR = { erro: 'var(--baixa)', aviso: 'var(--aviso)', neutro: 'var(--txt-3)' };
const CHAVE_RECENTES = 'prisma.casca.recentes';
const ATALHOS_FIXOS = ['#/guia', '#/research', '#/bw'];

/** Posições de verdade: sem o saldo em conta e sem o vendido. */
const posicoes = (ctx) => ctx.consolidado.abertas.filter((p) => p.ticker !== 'CAIXA' && p.qtd > 0);

// ---------------------------------------------------------------- saudação

function saudacao(agora = new Date()) {
  const h = agora.getHours();
  return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}
function dataPorExtenso(agora = new Date()) {
  const texto = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(agora);
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/**
 * A frase do dia: como as carteiras andam hoje, em uma linha.
 *
 * O número é o `retorno` do último ponto da série diária (o mesmo que compõe a
 * curva da Rentabilidade): a variação do dia já descontada de aporte e resgate.
 */
function fraseDoDia({ carteiras, mercado, quem }) {
  const prontas = carteiras
    .filter((c) => c.ctx && c.ctx.pontos.length > 1)
    .map((c) => ({ nome: c.carteira.nome, ponto: c.ctx.pontos[c.ctx.pontos.length - 1] }))
    .filter((c) => Number.isFinite(c.ponto.retorno));
  const ate = prontas.map((c) => c.ponto.dt).sort().pop();
  const doDia = prontas.filter((c) => c.ponto.dt === ate);

  if (doDia.length) {
    const quando = ate >= hojeIso() ? 'hoje' : `em ${diaMes(ate)}`;
    const dono = quem === 'admin' ? 'da casa' : 'que você acompanha';
    const sujeito = `${POR_EXTENSO[doDia.length] || `As ${doDia.length} carteiras`} ${dono}`;
    const ordenadas = [...doDia].sort((a, b) => b.ponto.retorno - a.ponto.retorno);
    const melhor = ordenadas[0];
    const pior = ordenadas[ordenadas.length - 1];
    const n = (c) => `<b class="${classe(c.ponto.retorno)}">${pct(c.ponto.retorno)}</b>`;
    const parado = (c) => Math.abs(c.ponto.retorno) < 0.00005;
    const um = doDia.length === 1;

    if (doDia.every(parado)) return `${sujeito} ${um ? 'segue' : 'seguem'} sem variação ${quando}.`;
    if (um) return `A carteira ${esc(melhor.nome)} ${melhor.ponto.retorno > 0 ? 'sobe' : 'recua'} ${n(melhor)} ${quando}.`;
    if (pior.ponto.retorno >= 0) return `${sujeito} sobem ${quando}, com a ${esc(melhor.nome)} à frente (${n(melhor)}).`;
    if (melhor.ponto.retorno <= 0) return `${sujeito} recuam ${quando}; a ${esc(pior.nome)} é a que mais cede (${n(pior)}).`;
    return `Dia misto nas carteiras ${dono}: a ${esc(melhor.nome)} sobe ${n(melhor)} e a ${esc(pior.nome)} recua ${n(pior)}.`;
  }

  const ib = mercado?.ibovespa;
  if (ib) return `Ibovespa em ${numero(ib.valor, 0)} pontos${ib.semana ? `, ${pct(ib.semana.variacao)} na semana` : ''}.`;
  return '';
}

// ------------------------------------------------------------------ atenção

export function blocoAtencao(pendencias) {
  const itens = (pendencias || []).filter((p) => !p.area || store.temAba(p.area));
  if (!itens.length) return '';
  const falhas = itens.filter((p) => p.cor === 'erro').length;
  const pior = falhas ? 'erro' : itens.some((p) => p.cor === 'aviso') ? 'aviso' : 'neutro';
  const LIMITE = 6;
  const mostradas = itens.slice(0, LIMITE);
  const resto = itens.length - mostradas.length;
  return `<div class="ini-atencao" data-pior="${pior}">
    <button type="button" class="ini-pilula" aria-expanded="false" aria-controls="ini-atencao-lista" data-ini-atencao>
      <i style="background:${COR[pior]}"></i>
      <span><b>${itens.length} ${itens.length === 1 ? 'ponto pede' : 'pontos pedem'} atenção</b>${falhas ? `<small>${falhas} ${falhas === 1 ? 'falha' : 'falhas'}</small>` : ''}</span>
      ${ic(IC.abre, 16, 2)}
    </button>
    <div class="ini-atencao-corpo" id="ini-atencao-lista"><div inert>
      <ul>${mostradas.map((p) => `<li><a class="ini-pend" href="${esc(p.href)}">
        <i style="background:${COR[p.cor] || COR.neutro}"></i>
        <span class="ini-pend-txt"><b>${esc(p.titulo)}</b><span>${esc(p.detalhe)}</span></span>
        <span class="ini-pend-acao">${esc(p.acao)}</span>${ic(IC.seta, 16, 2)}</a></li>`).join('')}</ul>
      ${resto > 0 && recursosLocais() ? `<a class="ini-link" href="#/saude">Mais ${resto} em Saúde dos dados</a>` : ''}
    </div></div>
  </div>`;
}

// ---------------------------------------------------------------- carteiras

const LARGURA = 300;
const ALTURA = 64;
const FOLGA = 7;
/** Cada curva desenhada, para o passeio do mouse ler data e retorno do ponto. */
const curvas = new Map();

function curva(carteira, pontos, cor) {
  const serie = pontos.filter((p) => Number.isFinite(p.acumulado));
  if (serie.length < 2) return '';
  const passo = Math.max(1, Math.ceil(serie.length / 90));
  const amostra = serie.filter((_, i) => i % passo === 0 || i === serie.length - 1);
  const valores = amostra.map((p) => p.acumulado);
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  const amplitude = max - min || 1;
  const y = (v) => FOLGA + (1 - (v - min) / amplitude) * (ALTURA - 2 * FOLGA);
  const xy = amostra.map((p, i) => [(i / (amostra.length - 1)) * LARGURA, y(p.acumulado)]);
  // Suavizada pelos pontos médios (quadrática): tira o serrilhado sem criar pico que a série não tem.
  const f = (n) => n.toFixed(1);
  let linha = `M${f(xy[0][0])},${f(xy[0][1])}`;
  for (let i = 1; i < xy.length - 1; i++) linha += `Q${f(xy[i][0])},${f(xy[i][1])} ${f((xy[i][0] + xy[i + 1][0]) / 2)},${f((xy[i][1] + xy[i + 1][1]) / 2)}`;
  linha += `L${f(xy[xy.length - 1][0])},${f(xy[xy.length - 1][1])}`;
  const ultimo = xy[xy.length - 1];
  const id = `ini-g-${carteira.id.replace(/[^a-z0-9_-]/gi, '')}`;
  curvas.set(carteira.id, amostra.map((p, i) => ({ dt: p.dt, v: p.acumulado, topo: (xy[i][1] / ALTURA) * 100 })));
  return `<span class="ini-graf" data-ini-graf="${esc(carteira.id)}" style="--cor:${cor}">
    <svg aria-hidden="true" viewBox="0 0 ${LARGURA} ${ALTURA}" preserveAspectRatio="none">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${cor};stop-opacity:0.22"/><stop offset="1" style="stop-color:${cor};stop-opacity:0"/></linearGradient></defs>
      <path d="${linha}L${LARGURA},${ALTURA}L0,${ALTURA}Z" fill="url(#${id})"/>
      <path d="${linha}" fill="none" style="stroke:${cor}" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    </svg>
    <i class="ini-ponta" style="top:${((ultimo[1] / ALTURA) * 100).toFixed(1)}%"></i>
    <i class="ini-mira" hidden></i>
  </span>`;
}

function cartao({ carteira, ctx, erro }) {
  const cor = esc(corDaCarteira(carteira.cor) || 'var(--txt-3)');
  const link = `#/${encodeURIComponent(carteira.id)}/resumo`;
  const topo = `<span class="ini-cart-nome"><i style="background:${cor}"></i><b>${esc(carteira.nome)}</b></span>`;
  if (!ctx) {
    return `<a class="ini-cart ini-cart-vazia" href="${link}">${topo}
      <span class="ini-cart-falha">Não deu pra montar: ${esc(erro || 'sem dados')}</span></a>`;
  }
  const pts = ctx.pontos;
  const ultimo = pts[pts.length - 1] || null;
  const retorno = ultimo ? ultimo.acumulado : null;
  const dia = pts.length > 1 && Number.isFinite(ultimo.retorno) ? ultimo.retorno : null;
  const quando = ultimo && ultimo.dt >= hojeIso() ? 'hoje' : ultimo ? `em ${diaMes(ultimo.dt)}` : '';
  const ativos = posicoes(ctx).length;
  // Chave do odômetro: o número só rola quando muda para esta carteira (motion.js).
  const mo = (qual) => `data-mo-num="ini:${esc(carteira.id)}:${qual}"`;
  return `<a class="ini-cart" href="${link}" aria-label="${esc(carteira.nome)}: ${moeda(ctx.consolidado.patrimonio, true)}${retorno == null ? '' : `, ${pct(retorno)} desde o início`}">
    ${topo}
    <span class="ini-cart-valor" ${mo('valor')}>${moeda(ctx.consolidado.patrimonio, true)}</span>
    <span class="ini-cart-dia">${dia == null ? `${ativos} ${ativos === 1 ? 'ativo' : 'ativos'}` : `<b class="${classe(dia)}" ${mo('dia')}>${pct(dia)}</b> ${quando}`}</span>
    ${curva(carteira, pts, cor)}
    <span class="ini-cart-pe" data-ini-pe><span data-ini-pe-rotulo>desde o início</span>${retorno == null ? '' : `<b class="${classe(retorno)}" data-ini-pe-valor ${mo('desde')} data-fixo="${esc(pct(retorno))}" data-classe="${classe(retorno)}">${pct(retorno)}</b>`}</span>
  </a>`;
}

function blocoCarteiras({ carteiras, quem, haMais }) {
  if (!carteiras.length) return '';
  return `<section class="ini-secao" aria-labelledby="ini-cart-t">
    <div class="ini-cab"><h2 id="ini-cart-t">${quem === 'admin' ? 'Carteiras da casa' : 'Carteiras que acompanho'}</h2>
      ${haMais || quem === 'admin' ? `<a class="ini-link" href="#/carteiras">Todas as carteiras${ic(IC.seta, 14, 2)}</a>` : ''}</div>
    <div class="ini-carts" data-n="${carteiras.length}">${carteiras.map(cartao).join('')}</div>
  </section>`;
}

/** Passeio do mouse pela curva: data e retorno acumulado daquele dia, no rodapé do cartão. */
function ligarCurvas(raiz) {
  const soltar = (graf) => {
    const cart = graf.closest('.ini-cart');
    graf.querySelector('.ini-mira').hidden = true;
    graf.classList.remove('lendo');
    const rotulo = cart.querySelector('[data-ini-pe-rotulo]');
    const valor = cart.querySelector('[data-ini-pe-valor]');
    if (rotulo) rotulo.textContent = 'desde o início';
    if (valor) { rolarPara(valor, valor.dataset.fixo, { de: valor.textContent }); valor.className = valor.dataset.classe; }
  };
  const mover = (ev) => {
    if (ev.pointerType && ev.pointerType !== 'mouse') return;
    const graf = ev.target.closest?.('[data-ini-graf]');
    if (!graf) return;
    const serie = curvas.get(graf.dataset.iniGraf);
    if (!serie) return;
    const caixa = graf.getBoundingClientRect();
    const fracao = Math.min(1, Math.max(0, (ev.clientX - caixa.left) / caixa.width));
    const i = Math.round(fracao * (serie.length - 1));
    const ponto = serie[i];
    const mira = graf.querySelector('.ini-mira');
    mira.hidden = false;
    mira.style.left = `${(i / (serie.length - 1)) * 100}%`;
    mira.style.setProperty('--topo', `${ponto.topo}%`);
    graf.classList.add('lendo');
    const cart = graf.closest('.ini-cart');
    const rotulo = cart.querySelector('[data-ini-pe-rotulo]');
    const valor = cart.querySelector('[data-ini-pe-valor]');
    if (rotulo) rotulo.textContent = dataBr(ponto.dt);
    // O retorno do dia apontado rola curto, como a dica do gráfico grande.
    if (valor) { rolarPara(valor, pct(ponto.v), { de: valor.textContent }); valor.className = classe(ponto.v); }
  };
  const sair = (ev) => {
    const graf = ev.target.closest?.('[data-ini-graf]');
    if (graf && !graf.contains(ev.relatedTarget)) soltar(graf);
  };
  raiz.addEventListener('pointermove', mover);
  raiz.addEventListener('pointerout', sair);
}

// ------------------------------------------------------------------ mercado

function blocoMercado(m) {
  if (!m) return '';
  const itens = [];
  if (m.ibovespa) itens.push(['Ibovespa', numero(m.ibovespa.valor, 0), m.ibovespa.semana ? `${pct(m.ibovespa.semana.variacao)} na semana` : 'pontos', m.ibovespa.semana ? classe(m.ibovespa.semana.variacao) : '']);
  if (m.ptax) itens.push(['Dólar', `R$ ${numero(m.ptax.valor, 2)}`, m.ptax.mes ? `${pct(m.ptax.mes.variacao)} no mês` : 'PTAX', '']);
  if (m.selic) itens.push(['Selic', `${numero(m.selic.valor, 2)}%`, 'ao ano', '']);
  if (m.real5) itens.push(['Juro real de 5 anos', `${numero(m.real5.valor, 2)}%`, `limiar da casa em ${numero(m.real5.limiar, 0)}%`, '']);
  if (!itens.length) return '';
  const fechamento = m.ibovespa?.data || m.ptax?.data || null;
  return `<section class="ini-secao" aria-labelledby="ini-merc-t">
    <div class="ini-cab"><h2 id="ini-merc-t">Mercado</h2>${fechamento ? `<span class="ini-nota">fechamento de ${dataBr(fechamento)}</span>` : ''}</div>
    <dl class="ini-mercado">${itens.map(([rotulo, valor, nota, cor]) => `<div><dt>${rotulo}</dt><dd><b data-mo-num="ini:mercado:${esc(rotulo)}">${valor}</b><small class="${cor}">${esc(nota)}</small></dd></div>`).join('')}</dl>
  </section>`;
}

// ------------------------------------------------- continue de onde parou

function lerRecentesDaCasca() {
  try {
    const lista = JSON.parse(localStorage.getItem(CHAVE_RECENTES) || '[]');
    return Array.isArray(lista) ? lista.filter((x) => x && typeof x.h === 'string' && typeof x.r === 'string') : [];
  } catch { return []; }
}

/** A área e o item de uma rota do menu, se o papel de agora enxerga a tela. */
function telaVisivel(rota) {
  for (const area of AREAS) {
    const item = area.itens.find((i) => i.rota === rota);
    if (!item) continue;
    if (item.aba && !store.temAba(item.aba)) return null;
    if (area.soAdmin && item.aba && papel() !== 'admin') return null;
    return { area, item };
  }
  return null;
}

function recentes(mostradas) {
  const itens = [];
  // O que já é atalho fixo na coluna ao lado não se repete aqui.
  const visto = new Set(ATALHOS_FIXOS);
  const por = (item) => { if (!visto.has(item.h)) { visto.add(item.h); itens.push(item); } };
  const nomes = nomesJaCarregados();
  const papelHtml = (t) => ({ h: linkEmpresa(t), titulo: t, sub: nomes?.get(t) ? nomeBonito(nomes.get(t)) : 'Página da empresa', icone: IC.papel });

  for (const x of lerRecentesDaCasca()) {
    if (x.t) { if (store.temAba('ativo')) por(papelHtml(x.r)); continue; }
    const achada = telaVisivel(x.h.replace(/^#\//, ''));
    if (achada) por({ h: x.h, titulo: achada.item.rotulo, sub: achada.area.nome, icone: IC.tela });
  }
  // A carteira aberta por último, quando não é uma das que já estão nos cartões.
  const guardada = store.pref('carteiraAtual');
  const carteira = guardada && !mostradas.includes(guardada) ? store.carteira(guardada) : null;
  if (carteira) por({ h: `#/${encodeURIComponent(carteira.id)}/resumo`, titulo: carteira.nome, sub: 'Carteira', icone: IC.carteira });
  if (store.temAba('ativo')) for (const t of lerRecentes()) por(papelHtml(t));
  return itens.slice(0, 4);
}

const linha = ({ h, titulo, sub, icone, selo }) => `<li><a class="ini-linha" href="${esc(h)}">
  <span class="ini-linha-ic">${ic(icone)}</span>
  <span class="ini-linha-txt"><b>${esc(titulo)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</span>
  ${selo ? `<span class="ini-selo">${esc(selo)}</span>` : ''}${ic(IC.seta, 16, 2)}</a></li>`;

function blocoContinuar(mostradas) {
  const itens = recentes(mostradas);
  if (!itens.length) return '';
  return `<section class="ini-secao" aria-labelledby="ini-cont-t">
    <div class="ini-cab"><h2 id="ini-cont-t">Continue de onde parou</h2></div>
    <ul class="ini-lista">${itens.map(linha).join('')}</ul>
  </section>`;
}

// ------------------------------------------------------------------ atalhos

/** Quantos relatórios entraram no acervo nos últimos sete dias (ou a data do último, se nenhum). */
async function researchNovo() {
  if (!store.temAba('ativo')) return null;
  const base = { relatorios: 1, busca: '', setor: '', casa: '', tipo: '', ate: '', pagina: 1, porPagina: 12 };
  try {
    const semana = await pegarAtivo({ ...base, de: somaDias(hojeIso(), -7) });
    if (Number.isFinite(semana?.total) && semana.total > 0) return { novos: semana.total };
    const tudo = await pegarAtivo({ ...base, de: '' });
    const ultima = (tudo?.itens || []).map((r) => r.data).filter(Boolean).sort().pop();
    return ultima ? { ultima } : null;
  } catch { return null; }
}

function blocoAtalhos(research) {
  const itens = [];
  if (store.temAba('guia')) itens.push({ h: '#/guia', titulo: 'Guia de Ações', sub: 'A cobertura mensal da casa', icone: IC.guia });
  if (store.temAba('ativo')) {
    itens.push({
      h: '#/research', titulo: 'Research', icone: IC.research,
      sub: research?.novos ? 'Relatórios dos últimos 7 dias' : research?.ultima ? `Último relatório em ${dataBr(research.ultima)}` : 'O acervo de relatórios',
      selo: research?.novos ? `${numero(research.novos, 0)} ${research.novos === 1 ? 'novo' : 'novos'}` : '',
    });
  }
  if (store.temAba('bw')) itens.push({ h: '#/bw', titulo: 'Painel macro', sub: 'Juros, inflação e câmbio da Brazil Wealth', icone: IC.macro });
  if (!itens.length) return '';
  return `<section class="ini-secao" aria-labelledby="ini-atal-t">
    <div class="ini-cab"><h2 id="ini-atal-t">Atalhos</h2></div>
    <ul class="ini-lista">${itens.map(linha).join('')}</ul>
  </section>`;
}

// ------------------------------------------------------------------- rodapé

function rodape({ carteiras, mercado, saude, quem }) {
  const ate = carteiras.filter((c) => c.ctx).map((c) => c.ctx.datas[c.ctx.datas.length - 1]).filter(Boolean).sort().pop();
  const fechamento = mercado?.ibovespa?.data || null;
  const carimbo = ate && ate >= hojeIso()
    ? `Carteiras com as cotações de hoje${fechamento ? `, mercado no fechamento de ${diaMes(fechamento)}` : ''}.`
    : [ate, fechamento].filter(Boolean).length ? `Dados do fechamento de ${dataBr([ate, fechamento].filter(Boolean).sort().pop())}.` : '';
  const links = [];
  if (quem === 'admin' && store.temAba('acessos')) {
    if (recursosLocais()) links.push(`<a href="#/saude">Saúde dos dados</a>`);
    links.push('<a href="#/acessos">Acessos</a>');
  }
  // Prévia do layout em cartões (views/bento.js): a porta de entrada fica discreta, no rodapé.
  links.unshift('<a href="#/inicio-bento">Experimentar layout em cartões</a>');
  return `<span class="ini-nota">${esc(carimbo)}</span><span class="ini-cresce"></span>${links.join('')}`;
}

// ---------------------------------------------------------------------- tela

export default {
  precisaCarteira: false,
  // No celular a barra antiga mostra este título; na casca nova o cabeçalho some e a saudação é o título.
  titulo: () => '<h1>Início</h1>',
  acoes: () => '',

  async montar(raiz) {
    const quem = papel() === 'admin' ? 'admin' : 'equipe';
    const todas = store.carteiras();
    const daCasa = DA_CASA.map((id) => todas.find((c) => c.id === id)).filter(Boolean);
    const escolhidas = quem === 'admin' ? daCasa : todas.slice(0, 3);
    const haMais = todas.length > escolhidas.length;
    const ids = escolhidas.map((c) => c.id);
    curvas.clear();
    // Cascata e curvas que se desenham só na primeira vez que a Início aparece nesta sessão.
    const primeira = primeiraVez('inicio');

    raiz.innerHTML = `<div class="ini" data-papel="${quem}">
      <header class="ini-topo">
        <div class="ini-sobre"><span>${esc(dataPorExtenso())}</span></div>
        <h1>${saudacao()}.</h1>
        <p class="ini-frase" data-ini="frase"><span class="ini-espera" style="width:min(420px,80%)"></span></p>
        <div data-ini="atencao"></div>
      </header>
      <div data-ini="carteiras">${escolhidas.length ? `<section class="ini-secao"><div class="ini-cab"><h2>${quem === 'admin' ? 'Carteiras da casa' : 'Carteiras que acompanho'}</h2></div>
        <div class="ini-carts">${escolhidas.map(() => '<span class="ini-cart ini-cart-espera esqueleto"></span>').join('')}</div></section>` : ''}</div>
      <div data-ini="mercado"><div class="mo-esq-mercado" aria-hidden="true">${'<i class="esqueleto"></i>'.repeat(4)}</div></div>
      <div class="ini-duo">
        <div data-ini="continuar">${blocoContinuar(ids)}</div>
        <div data-ini="atalhos">${blocoAtalhos(null)}</div>
      </div>
      <footer class="ini-pe" data-ini="rodape"></footer>
    </div>`;

    const por = (nome, html) => { const alvo = raiz.querySelector(`[data-ini="${nome}"]`); if (alvo && raiz.isConnected) alvo.innerHTML = html || ''; };
    const acertarDuo = () => {
      const duo = raiz.querySelector('.ini-duo');
      if (duo) duo.dataset.colunas = String(duo.querySelectorAll(':scope > [data-ini] > section').length);
    };
    acertarDuo();

    raiz.addEventListener('click', (ev) => {
      const pilula = ev.target.closest('[data-ini-atencao]');
      if (!pilula) return;
      const aberta = pilula.getAttribute('aria-expanded') !== 'true';
      pilula.setAttribute('aria-expanded', String(aberta));
      const miolo = pilula.parentElement.querySelector('.ini-atencao-corpo > div');
      const corpo = pilula.parentElement.querySelector('.ini-atencao-corpo');
      const alturaAntes = corpo?.getBoundingClientRect().height ?? 0;
      pilula.parentElement.classList.toggle('aberta', aberta);
      if (miolo) miolo.inert = !aberta;
      // Altura na mola e itens um a um ao abrir (motion.js); fechar é curto e suave.
      alturaNaMola(corpo, aberta, { de: alturaAntes });
      if (aberta) umAUm(corpo?.querySelectorAll('li'), { passo: 35, atraso: 60 });
    });
    ligarCurvas(raiz);

    const carteirasProntas = Promise.all(escolhidas.map(async (carteira) => {
      try { return { carteira, ctx: await contextoDe(carteira.id) }; } catch (erro) { return { carteira, ctx: null, erro: erro.message }; }
    }));
    const doServidor = pegarHoje().catch(() => null);

    doServidor.then((h) => {
      por('mercado', blocoMercado(h?.mercado));
      const mercado = raiz.querySelector('[data-ini="mercado"]');
      animarNumeros(mercado, { tique: true });
      if (primeira) entradaEmCascata(mercado.querySelector('.ini-mercado'), mercado.querySelectorAll('.ini-mercado > div'));
      else chegou(mercado);
      if (quem === 'admin') por('atencao', blocoAtencao(h?.pendencias));
    });
    carteirasProntas.then((carteiras) => {
      por('carteiras', blocoCarteiras({ carteiras, quem, haMais }));
      const secao = raiz.querySelector('[data-ini="carteiras"]');
      if (!secao || !raiz.isConnected) return;
      animarNumeros(secao, { tique: true });
      if (!primeira) { chegou(secao); return; }
      const cartoes = [...secao.querySelectorAll('.ini-cart')];
      entradaEmCascata(secao.querySelector('.ini-carts'), cartoes);
      cartoes.forEach((c, i) => desenharCurva(c.querySelector('.ini-graf'), { atraso: 120 + i * 60 }));
    });
    researchNovo().then((research) => { if (research) { por('atalhos', blocoAtalhos(research)); acertarDuo(); } });
    // O nome da empresa ao lado do papel chega depois; a lista se redesenha uma vez.
    if (store.temAba('ativo') && !nomesJaCarregados()) {
      pegarNomesDosPapeis().then(() => { por('continuar', blocoContinuar(ids)); acertarDuo(); }).catch(() => {});
    }

    const [carteiras, h] = await Promise.all([carteirasProntas, doServidor]);
    por('frase', fraseDoDia({ carteiras, mercado: h?.mercado || null, quem }));
    por('rodape', rodape({ carteiras, mercado: h?.mercado || null, saude: quem === 'admin' ? h?.saude : null, quem }));
  },
};
