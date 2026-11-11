// Layout em cartões: a Início (#/inicio) como grade "bento". A prévia #/inicio-bento redireciona
// para cá; o Resumo em cartões (`resumoBento`) fica no código, sem rota.
// Cada cartão responde UMA pergunta, com pouco texto e número grande.
//
// Nenhuma conta nova: carteira vem do `contextoDe` (motor), mercado de /api/hoje, setores e
// placar de operações das mesmas funções do Resumo, mês, ano e meses contra o índice das mesmas
// janelas da Rentabilidade (`retornosPorCalendario`/`retornosPorRebalanceamento` +
// `retornosDaSeriePorJanela`), cada carteira contra o SEU benchmark principal. Destaques do dia
// saem da cotação das posições (ao vivo ou o último pregão, dito na tela) e a agenda, de
// /api/data?acao=agenda (calendários oficiais e o PDF do Research, scripts/agenda.mjs); o cartão
// leva à semana inteira (#/agenda). Cartão sem dado some.
//
// Cor: cada carteira usa a SUA cor do Prisma (`corDaCarteira`) em ponto, curva, selo e pontos
// da sequência; o resto usa o índigo do Prisma. O azul da The Link fica para os documentos.
// Movimento só na chegada e nas trocas (motion.js); nada fica girando sozinho.

import * as store from '../store.js';
import { moeda, pct, numero, hoje as hojeIso, somaDias } from '../fmt.js';
import { esc } from '../ui.js';
import { graficoTempo, corDaCarteira } from '../charts.js';
import { retornosPorCalendario, retornosPorRebalanceamento, retornosDaSeriePorJanela } from '../metrics.js';
import { operacoesDeTrading } from '../engine.js';
import { pegarAtivo, pegarNomesDosPapeis } from '../ativo/comum.js';
import * as auth from '../auth.js';
import { DA_CASA, papel, pegarHoje } from '../casca.js';
import { contextoDe } from '../main.js';
import { carregarSetores, alocacaoPorSetor, nomeDaPosicaoNaTela } from './resumo-v5.js';
import { blocoAtencao } from './inicio.js';
import * as mo from '../motion.js';

// A folha entra junto com o módulo: a prévia não mexe no index.html nem na lista de folhas da casca.
if (typeof document !== 'undefined' && !document.querySelector('link[data-bento-css]')) {
  const folha = document.createElement('link');
  folha.rel = 'stylesheet';
  folha.href = '/app/css/bento.css';
  folha.dataset.bentoCss = '1';
  document.head.appendChild(folha);
}

// -------------------------------------------------------------------- tema
/*
 * Estas rotas nascem ESCURAS (pedido do dono: o foco é o modo escuro; o claro fica no botão).
 * O tema do app (data-tema no <html>) é trocado só enquanto a pessoa está numa rota bento e volta
 * ao que era quando ela sai; a preferência do app não é regravada. O botão do cabeçalho guarda a
 * escolha destas telas à parte.
 */
const CHAVE_TEMA = 'prisma.bento.tema';
let temaDeFora = null;
// A semana da agenda (#/agenda, views/agenda.js) usa o mesmo tema: sair da Início para ela não troca a cor.
const ehBento = () => /^#\/(?:inicio|agenda)(?:[/?]|$)/.test(location.hash);
const temaBento = () => { try { return localStorage.getItem(CHAVE_TEMA) === 'claro' ? 'claro' : 'escuro'; } catch { return 'escuro'; } };
export function vestirTema() {
  const raiz = document.documentElement;
  if (temaDeFora === null) temaDeFora = raiz.dataset.tema || 'escuro';
  raiz.dataset.tema = temaBento();
}
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    if (temaDeFora === null || ehBento()) return;
    document.documentElement.dataset.tema = temaDeFora;
    temaDeFora = null;
  });
}

// ------------------------------------------------------------------- peças

const IC = {
  seta: '<path d="m9 6 6 6-6 6"/>',
  doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h7M9 17h5"/>',
  moedas: '<ellipse cx="12" cy="6.5" rx="7.5" ry="3"/><path d="M4.5 6.5v5c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-5"/><path d="M4.5 11.5v5c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-5"/>',
  alta: '<path d="M3 17.5 9 11l4 4 8-8.5"/><path d="M16.5 6.5H21v4.5"/>',
  lua: '<path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9Z"/>',
  sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19"/>',
};
const ic = (d, t = 16, traco = 1.8) => `<svg class="bn-ic" width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${traco}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

const sinal = (v) => (v > 0 ? 'sobe' : v < 0 ? 'cai' : '');
const diaMes = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
const nomeDoMes = (iso) => new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 7)}-01T00:00:00Z`));
const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const posicoesDe = (ctx) => ctx.consolidado.abertas.filter((p) => p.ticker !== 'CAIXA' && p.qtd > 0);

/** Cartão da grade. `tipo`: bandeja (padrão), branco ou escuro. */
function cartao(area, html, { tipo = '', href = '', rotulo = '' } = {}) {
  if (!html) return '';
  const tag = href ? 'a' : 'section';
  return `<${tag} class="bn-c${tipo ? ` ${tipo}` : ''}" data-bn="${area}"${href ? ` href="${esc(href)}"` : ''}${rotulo ? ` aria-label="${esc(rotulo)}"` : ''}>${html}</${tag}>`;
}
const cabeca = (titulo, nota = '') => `<header class="bn-cab"><h2>${esc(titulo)}</h2>${nota ? `<span class="bn-rot">${nota}</span>` : ''}</header>`;

// ------------------------------------------------------------- curva pequena

let nCurva = 0;
function faisca(pontos) {
  const serie = pontos.filter((p) => Number.isFinite(p.acumulado));
  if (serie.length < 2) return '';
  const W = 300; const H = 72; const F = 8;
  const passo = Math.max(1, Math.ceil(serie.length / 80));
  const amostra = serie.filter((_, i) => i % passo === 0 || i === serie.length - 1);
  const v = amostra.map((p) => p.acumulado);
  const min = Math.min(...v); const amp = (Math.max(...v) - min) || 1;
  const xy = amostra.map((p, i) => [(i / (amostra.length - 1)) * W, F + (1 - (p.acumulado - min) / amp) * (H - 2 * F)]);
  const f = (n) => n.toFixed(1);
  let d = `M${f(xy[0][0])},${f(xy[0][1])}`;
  for (let i = 1; i < xy.length - 1; i++) d += `Q${f(xy[i][0])},${f(xy[i][1])} ${f((xy[i][0] + xy[i + 1][0]) / 2)},${f((xy[i][1] + xy[i + 1][1]) / 2)}`;
  const fim = xy[xy.length - 1];
  d += `L${f(fim[0])},${f(fim[1])}`;
  const id = `bn-g-${++nCurva}`;
  return `<span class="bn-graf"><svg aria-hidden="true" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="bn-g0"/><stop offset="1" class="bn-g1"/></linearGradient></defs>
    <path d="${d}L${W},${H}L0,${H}Z" fill="url(#${id})"/>
    <path d="${d}" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
  </svg><i class="ini-ponta" style="top:${((fim[1] / H) * 100).toFixed(1)}%"></i></span>`;
}

// -------------------------------------------------------------------- anéis

const TONS = ['var(--bn-acento)', 'var(--bn-acento-claro)', 'var(--bn-anel-3)'];
/** Anéis concêntricos: cada fatia é um arco que parte do alto, do tamanho do peso. */
function aneis(fatias) {
  const C = 80;
  const arcos = fatias.slice(0, 3).map((x, i) => {
    const r = 66 - i * 17;
    const p = Math.min(0.9999, Math.max(0.004, x.peso));
    const a = p * 2 * Math.PI;
    const meio = `A${r},${r} 0 0 1 ${C},${C + r}`;
    const d = p > 0.5
      ? `M${C},${C - r} ${meio} A${r},${r} 0 0 1 ${(C + r * Math.sin(a)).toFixed(2)},${(C - r * Math.cos(a)).toFixed(2)}`
      : `M${C},${C - r} A${r},${r} 0 0 1 ${(C + r * Math.sin(a)).toFixed(2)},${(C - r * Math.cos(a)).toFixed(2)}`;
    return `<circle cx="${C}" cy="${C}" r="${r}" class="bn-anel-trilho"/><path class="bn-anel" d="${d}" style="stroke:${TONS[i]}"/>`;
  }).join('');
  return `<div class="bn-aneis"><svg viewBox="0 0 160 160" aria-hidden="true">${arcos}</svg>
    <ul>${fatias.slice(0, 3).map((x, i) => `<li><i style="background:${TONS[i]}"></i><span>${esc(x.nome)}</span><b>${pct(x.peso, 0, false)}</b></li>`).join('')}</ul></div>`;
}

// --------------------------------------------------- meses contra o índice

/*
 * Os meses da carteira, com a MESMA regra da Rentabilidade: nas três carteiras da casa o mês é a
 * janela entre dois giros (primeiro pregão), nas demais é o do calendário. O índice é medido
 * nas mesmas janelas.
 */
function mensaisDe(ctx) {
  if (!DA_CASA.includes(ctx.carteira?.id)) return retornosPorCalendario(ctx.pontos, hojeIso());
  const cortes = [...new Set((ctx.transacoes || []).filter((t) => t.tipo === 'compra' || t.tipo === 'venda').map((t) => t.dt))].sort();
  return retornosPorRebalanceamento(ctx.pontos, cortes);
}

/** O nome do índice como a mesa fala: IDIV, Ibovespa, S&P 500 em reais (a Rentabilidade usa o curto). */
const NOME_DO_INDICE = { ibov: 'Ibovespa', sp500: 'S&P 500 em reais', sp500usd: 'S&P 500 em dólar', cdi: 'CDI' };
const nomeDoIndice = (b) => NOME_DO_INDICE[b.id] || b.curto || b.nome;
const corDe = (carteira) => corDaCarteira(carteira?.cor) || 'var(--bn-acento)';

/** Últimos 12 meses fechados: a carteira rendeu mais que o índice principal? Janelas da Rentabilidade. */
function sequencia(ctx) {
  const b = ctx.benchmarks?.[ctx.benchmarkPrincipal];
  if (!b) return null;
  const meses = mensaisDe(ctx).filter((m) => !m.parcial);
  const doIndice = retornosDaSeriePorJanela(b.serie, meses);
  const pares = meses.map((m, i) => ({ mes: m.mes, bateu: m.retorno > doIndice[i]?.retorno, ok: Number.isFinite(doIndice[i]?.retorno) })).filter((x) => x.ok).slice(-12);
  if (!pares.length) return null;
  return { indice: nomeDoIndice(b), meses: pares, n: pares.filter((x) => x.bateu).length };
}
const pontosDaSequencia = (s) => `<span class="bn-seq" role="img" aria-label="${s.n} de ${s.meses.length} meses acima do ${esc(s.indice)}">${s.meses.map((m) => `<i class="${m.bateu ? 'on' : ''}" title="${esc(maiuscula(nomeDoMes(m.mes)))} de ${m.mes.slice(0, 4)}: ${m.bateu ? 'acima' : 'abaixo'} do ${esc(s.indice)}"></i>`).join('')}</span>`;

// --------------------------------------------- mês e ano contra o benchmark

/*
 * O mês em curso e o ano até hoje, da carteira e de um benchmark, nas MESMAS janelas da
 * Rentabilidade (giro nas três da casa, calendário nas demais). O ano é o composto das janelas
 * que começam nele. `idBench` padrão é o principal da carteira (IDIV, Ibovespa, S&P 500 em reais).
 */
function janelas(ctx, idBench = ctx.benchmarkPrincipal) {
  const meses = mensaisDe(ctx);
  if (!meses.length) return null;
  const b = ctx.benchmarks?.[idBench] || null;
  const doIndice = b ? retornosDaSeriePorJanela(b.serie, meses) : [];
  const ultimo = meses[meses.length - 1];
  const ano = ultimo.mes.slice(0, 4);
  const compor = (lista) => lista.reduce((fator, x) => fator * (1 + x.retorno), 1) - 1;
  const indiceDoAno = doIndice.filter((x) => x.mes.startsWith(ano));
  const ultimoIndice = doIndice[doIndice.length - 1]?.retorno;
  return {
    indice: b ? nomeDoIndice(b) : '',
    mes: { rotulo: nomeDoMes(ultimo.mes), v: ultimo.retorno, b: Number.isFinite(ultimoIndice) ? ultimoIndice : null },
    ano: { rotulo: ano, v: compor(meses.filter((x) => x.mes.startsWith(ano))), b: indiceDoAno.length && indiceDoAno.every((x) => Number.isFinite(x.retorno)) ? compor(indiceDoAno) : null },
  };
}

/** Diferença em pontos percentuais: +0,94 p.p. */
const pp = (d) => pct(d).replace('%', ' p.p.');

// ----------------------------------------------------------- semana de proventos

/** Data com e pagamento de cada provento lançado (o pagamento vem da observação do lançamento). */
function eventosDeProventos(ctxs) {
  const vistos = new Set();
  const lista = [];
  const por = (dia, tipo, ticker) => { const k = `${dia}|${tipo}|${ticker}`; if (!vistos.has(k)) { vistos.add(k); lista.push({ dia, tipo, ticker }); } };
  for (const ctx of ctxs) {
    for (const p of ctx.proventos?.lista || []) {
      const com = /data com (\d{4}-\d{2}-\d{2})/.exec(p.obs || '');
      const pg = /pgto (\d{4}-\d{2}-\d{2})/.exec(p.obs || '');
      if (com) por(com[1], 'com', p.ticker);
      if (pg) por(pg[1], 'pg', p.ticker);
      if (!com && !pg) por(p.dt, 'pg', p.ticker);
    }
  }
  return lista;
}
function semanaIso(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const jan4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
}
/** O calendário de proventos da semana (Resumo em cartões). */
function cartaoSemana(ctxs) {
  const eventos = eventosDeProventos(ctxs);
  const hoje = hojeIso();
  const dow = (new Date(`${hoje}T00:00:00Z`).getUTCDay() + 6) % 7;
  const dias = [...Array(7)].map((_, i) => somaDias(hoje, i - dow));
  const naSemana = eventos.filter((e) => dias.includes(e.dia));
  const proximo = eventos.filter((e) => e.tipo === 'pg' && e.dia >= hoje).sort((a, b) => (a.dia < b.dia ? -1 : 1))[0];
  if (!naSemana.length && !proximo) return '';
  const doDia = (dia, tipo) => [...new Set(naSemana.filter((e) => e.dia === dia && e.tipo === tipo).map((e) => e.ticker))];
  const pe = proximo
    ? `<span>Próximo pagamento</span><b>${esc(proximo.ticker)} · ${proximo.dia === hoje ? 'hoje' : diaMes(proximo.dia)}</b>`
    : `<span>${naSemana.length} ${naSemana.length === 1 ? 'evento' : 'eventos'} na semana</span>`;
  return `${cabeca(maiuscula(nomeDoMes(hoje)), `Semana ${semanaIso(hoje)}`)}
    <div class="bn-semana">${dias.map((dia, i) => {
    const pg = doDia(dia, 'pg'); const com = doDia(dia, 'com');
    const dica = [pg.length ? `Pagamento: ${pg.join(', ')}` : '', com.length ? `Data com: ${com.join(', ')}` : ''].filter(Boolean).join(' · ');
    return `<span class="bn-dia${dia === hoje ? ' hoje' : ''}"${dica ? ` title="${esc(dica)}"` : ''}><small>${'STQQSSD'[i]}</small><b>${Number(dia.slice(8, 10))}</b><span>${pg.length ? '<i class="pg"></i>' : ''}${com.length ? '<i class="com"></i>' : ''}</span></span>`;
  }).join('')}</div>
    <footer class="bn-semana-pe">${pe}<span class="bn-cresce"></span><span class="bn-legenda"><i class="pg"></i>pagamento<i class="com"></i>data com</span></footer>`;
}

/** Proventos lançados no mês corrente (a mesma soma por mês da tela Proventos). */
function proventosDoMes(ctxs) {
  const mes = hojeIso().slice(0, 7);
  return ctxs.reduce((t, ctx) => t + (ctx.proventos?.meses.find((m) => m.mes === mes)?.valor || 0), 0);
}
function cartaoContador(ctxs) {
  const total = proventosDoMes(ctxs);
  if (total > 0) {
    return `<span class="bn-bola">${ic(IC.moedas, 20)}</span><div><b class="bn-num" data-mo-num="bn:pv:${ctxs.map((c) => c.carteira.id).join('+')}">${moeda(total)}</b><span class="bn-rot">proventos em ${esc(nomeDoMes(hojeIso()))}</span></div>`;
  }
  // Sem provento no mês, o contador mostra a maior alta do último pregão entre as posições.
  const melhor = ctxs.flatMap(posicoesDe).filter((p) => Number.isFinite(p.variacaoDia) && p.variacaoDia > 0).sort((a, b) => b.variacaoDia - a.variacaoDia)[0];
  if (!melhor) return '';
  return `<span class="bn-bola">${ic(IC.alta, 20)}</span><div><b class="bn-num">${pct(melhor.variacaoDia)}</b><span class="bn-rot">${esc(melhor.ticker)}, a maior alta do último pregão</span></div>`;
}

// -------------------------------------------------------------------- telas

export function cabecalhoDaTela({ sobre, titulo }) {
  const escuro = document.documentElement.dataset.tema === 'escuro';
  return `<header class="bn-topo">
    <div><span class="bn-rot">${esc(sobre)}</span>${titulo ? `<h1>${esc(titulo)}</h1>` : ''}</div>
    <span class="bn-cresce"></span>
    <button type="button" class="bn-pilula bn-so-icone" data-bn-tema aria-label="Alternar tema claro e escuro" title="Alternar tema">${ic(escuro ? IC.sol : IC.lua, 16)}</button>
  </header>`;
}
export function ligarTema(raiz) {
  raiz.querySelector('[data-bn-tema]')?.addEventListener('click', (ev) => {
    const novo = document.documentElement.dataset.tema === 'escuro' ? 'claro' : 'escuro';
    try { localStorage.setItem(CHAVE_TEMA, novo); } catch { /* sem armazenamento, vale só nesta visita */ }
    mo.trocarTema(() => { document.documentElement.dataset.tema = novo; });
    ev.currentTarget.innerHTML = ic(novo === 'escuro' ? IC.sol : IC.lua, 16);
  });
}

/** A chegada: cartões em cascata, curvas e anéis que se desenham, barras que crescem, números que rolam. */
function chegar(raiz, chave) {
  const grade = raiz.querySelector('.bn-grade');
  if (!grade) return;
  if (!mo.primeiraVez(chave)) { mo.animarNumeros(grade); mo.chegou(grade); return; }
  mo.entradaEmCascata(grade, grade.querySelectorAll('.bn-c'), { atrasoMax: 220 });
  mo.animarNumeros(grade);
  [...grade.querySelectorAll('.bn-graf')].forEach((g, i) => mo.desenharCurva(g, { atraso: 140 + i * 70 }));
  [...grade.querySelectorAll('.bn-anel')].forEach((a, i) => mo.desenharLinha(a, { dur: 900, atraso: 260 + i * 120 }));
  mo.crescerBarras(grade.querySelectorAll('.bn-trilho > i'));
  for (const s of grade.querySelectorAll('.bn-seq')) mo.umAUm(s.children, { passo: 28, atraso: 300 });
  mo.umAUm(grade.querySelectorAll('.bn-aviso'), { passo: 70, atraso: 260 });
  mo.umAUm(grade.querySelectorAll('.bn-ag-i'), { passo: 45, atraso: 240 });
  const grafico = grade.querySelector('#bn-evolucao');
  if (grafico) mo.animarGrafico(grafico);
}

const esqueleto = (n) => `<div class="bn-grade solta" aria-hidden="true">${'<span class="bn-c bn-espera esqueleto"></span>'.repeat(n)}</div>`;

// ================================================================== Início

function cartaoCarteira({ carteira, ctx }) {
  const pts = ctx.pontos;
  const ultimo = pts[pts.length - 1];
  const dia = pts.length > 1 && Number.isFinite(ultimo.retorno) ? ultimo.retorno : null;
  const chave = (q) => `data-mo-num="bn:${esc(carteira.id)}:${q}"`;
  return `<a class="bn-c branco bn-cart" style="--bn-cor:${esc(corDe(carteira))}" href="#/${encodeURIComponent(carteira.id)}/resumo" aria-label="${esc(carteira.nome)}: ${moeda(ctx.consolidado.patrimonio, true)}">
    <header class="bn-cab"><h2><i class="bn-ponto" aria-hidden="true"></i>${esc(carteira.nome)}</h2>${dia == null ? '' : `<span class="bn-selo${dia > 0 ? ' sobe' : dia < 0 ? ' cai' : ''}">${pct(dia)} ${ultimo.dt >= hojeIso() ? 'hoje' : `em ${diaMes(ultimo.dt)}`}</span>`}</header>
    <b class="bn-num bn-g" ${chave('valor')}>${moeda(ctx.consolidado.patrimonio, true)}</b>
    ${faisca(pts)}
    <footer class="bn-par"><span>desde o início</span><b class="${sinal(ultimo.acumulado)}" ${chave('desde')}>${pct(ultimo.acumulado)}</b></footer>
  </a>`;
}

/** Mercado num cartão só: quatro números pequenos em dois por dois. */
function cartaoMercado(m) {
  if (!m) return '';
  const itens = [];
  if (m.ibovespa) itens.push(['Ibovespa', numero(m.ibovespa.valor, 0), m.ibovespa.semana ? `${pct(m.ibovespa.semana.variacao)} na semana` : 'pontos', m.ibovespa.semana ? sinal(m.ibovespa.semana.variacao) : '']);
  if (m.ptax) itens.push(['Dólar', `R$ ${numero(m.ptax.valor, 2)}`, m.ptax.mes ? `${pct(m.ptax.mes.variacao)} no mês` : 'PTAX', '']);
  if (m.selic) itens.push(['Selic', `${numero(m.selic.valor, 2)}%`, 'ao ano', '']);
  if (m.real5) itens.push(['Juro real 5a', `${numero(m.real5.valor, 2)}%`, 'ao ano', '']);
  if (!itens.length) return '';
  return `${cabeca('Mercado')}
    <ul class="bn-merc">${itens.map(([rotulo, valor, nota, cor]) => `<li><span class="bn-rot">${rotulo}</span><b class="bn-num" data-mo-num="bn:merc:${esc(rotulo)}">${valor}</b><small class="${cor}">${esc(nota)}</small></li>`).join('')}</ul>`;
}

/*
 * Desempenho: cada carteira contra o SEU benchmark (o principal da carteira, o mesmo da
 * Rentabilidade e do relatório), no mês em curso ou no ano. Linha: retorno, retorno do índice e a
 * diferença em pontos percentuais, com o selo "acima do IDIV" / "abaixo do Ibovespa".
 */
function periodoDaLinha(j, v) {
  const x = j[v];
  const temIndice = x.b != null;
  return {
    num: pct(x.v), sinal: sinal(x.v),
    vs: temIndice ? `vs ${j.indice} ${pct(x.b)}` : '',
    dif: temIndice ? pp(x.v - x.b) : '', difSinal: temIndice ? sinal(x.v - x.b) : '',
    selo: temIndice ? `${x.v > x.b ? 'acima' : 'abaixo'} do ${j.indice}` : '', acima: temIndice ? (x.v > x.b ? '1' : '0') : '',
  };
}
function cartaoRetornos(prontas) {
  const linhas = prontas.map((c) => ({ c, j: janelas(c.ctx) })).filter((x) => x.j);
  if (!linhas.length) return '';
  return `<header class="bn-cab bn-cab-seg"><h2>Desempenho</h2><div class="bn-seg" role="group" aria-label="Período dos retornos" data-bn-seg="ret">
      <i aria-hidden="true"></i><button type="button" data-v="mes" aria-pressed="true">No mês</button><button type="button" data-v="ano" aria-pressed="false">No ano</button></div></header>
    <ul class="bn-ret">${linhas.map(({ c, j }) => {
    const m = periodoDaLinha(j, 'mes');
    const dados = ['mes', 'ano'].map((v) => `data-${v}="${esc(JSON.stringify(periodoDaLinha(j, v)))}"`).join(' ');
    return `<li style="--bn-cor:${esc(corDe(c.carteira))}" ${dados}>
      <span class="bn-ret-nome"><i class="bn-ponto" aria-hidden="true"></i>${esc(c.carteira.nome)}</span>
      <span class="bn-selo${m.acima === '1' ? ' cor' : m.acima === '0' ? ' abaixo' : ''}"${m.selo ? '' : ' hidden'}>${esc(m.selo)}</span>
      <b class="bn-num ${m.sinal}">${m.num}</b>
      <span class="bn-ret-vs"><span data-vs>${esc(m.vs)}</span>${m.dif ? '<span aria-hidden="true">·</span>' : ''}<b class="${m.difSinal}" data-dif>${esc(m.dif)}</b></span></li>`;
  }).join('')}</ul>
    <footer class="bn-rot bn-ret-pe" data-bn-ret-pe data-mes="${esc(linhas[0].j.mes.rotulo)}" data-ano="${esc(linhas[0].j.ano.rotulo)}">${esc(maiuscula(linhas[0].j.mes.rotulo))}, até agora</footer>`;
}
function ligarRetornos(raiz) {
  const seg = raiz.querySelector('[data-bn-seg="ret"]');
  if (!seg) return;
  seg.addEventListener('click', (ev) => {
    const botao = ev.target.closest('button[data-v]');
    if (!botao || botao.getAttribute('aria-pressed') === 'true') return;
    const v = botao.dataset.v;
    for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === botao));
    seg.dataset.em = v;
    const cartaoRet = seg.closest('.bn-c');
    for (const li of cartaoRet.querySelectorAll('.bn-ret li')) {
      const d = JSON.parse(li.dataset[v]);
      const num = li.querySelector('.bn-num');
      num.classList.remove('sobe', 'cai');
      if (d.sinal) num.classList.add(d.sinal);
      mo.rolarPara(num, d.num, { de: num.textContent, dur: 0.45, stagger: 0.03 });
      const selo = li.querySelector('.bn-selo');
      selo.hidden = !d.selo;
      selo.classList.toggle('cor', d.acima === '1');
      selo.classList.toggle('abaixo', d.acima === '0');
      selo.textContent = d.selo;
      mo.trocaSuave(selo);
      const vs = li.querySelector('.bn-ret-vs');
      vs.querySelector('[data-vs]').textContent = d.vs;
      const dif = vs.querySelector('[data-dif]');
      dif.textContent = d.dif;
      dif.className = d.difSinal;
      mo.trocaSuave(vs);
    }
    const pe = cartaoRet.querySelector('[data-bn-ret-pe]');
    pe.textContent = v === 'ano' ? `${pe.dataset.ano}, até agora` : `${maiuscula(pe.dataset.mes)}, até agora`;
  });
}

/** Meses acima do índice, as três carteiras em linhas compactas, na cor de cada uma. */
function cartaoSequencias(prontas) {
  const linhas = prontas.map((c) => ({ c, s: sequencia(c.ctx) })).filter((x) => x.s);
  if (!linhas.length) return '';
  return `${cabeca('Meses acima do índice', 'últimos 12')}
    <ul class="bn-seqs">${linhas.map(({ c, s }) => `<li style="--bn-cor:${esc(corDe(c.carteira))}"><span>${esc(c.carteira.nome)}<small>${esc(s.indice)}</small></span>${pontosDaSequencia(s)}<b class="bn-num">${s.n}<small>/${s.meses.length}</small></b></li>`).join('')}</ul>`;
}

// ------------------------------------------------------------ destaques do dia

const FORA_DA_BOLSA = new Set(['CAIXA', 'CDI', 'BTC']);

/*
 * Maior alta e maior queda do dia entre as posições das carteiras da casa. A variação é a da
 * cotação ao vivo quando há; sem ela, a do último pregão (fechamento contra o anterior), e o
 * cartão diz qual. Papel em mais de uma carteira aparece uma vez, com o peso em cada uma.
 */
function destaquesDoDia(prontas) {
  const porTicker = new Map();
  for (const { carteira, ctx } of prontas) {
    for (const p of posicoesDe(ctx)) {
      if (FORA_DA_BOLSA.has(p.ticker) || !Number.isFinite(p.variacaoDia) || !p.temPreco) continue;
      const item = porTicker.get(p.ticker) || { ticker: p.ticker, variacao: p.variacaoDia, nome: nomeDaPosicaoNaTela(p, carteira.id) || '', ao: p.atualizadoEm, fechamento: p.fechamento, onde: [] };
      item.onde.push({ carteira, peso: p.peso || 0 });
      porTicker.set(p.ticker, item);
    }
  }
  const lista = [...porTicker.values()].sort((a, b) => b.variacao - a.variacao);
  if (lista.length < 2) return null;
  const alta = lista[0]; const queda = lista[lista.length - 1];
  const ao = lista.reduce((m, x) => (x.ao && x.ao > m ? x.ao : m), '');
  const aoVivo = ao >= hojeIso() && lista.some((x) => !x.fechamento);
  return { alta, queda, quando: aoVivo ? 'hoje' : ao ? `pregão de ${diaMes(ao)}` : 'último pregão' };
}
function cartaoDestaques(prontas) {
  const d = destaquesDoDia(prontas);
  if (!d) return '';
  const bloco = (x, rotulo, classe) => `<div class="bn-dest-i">
    <span class="bn-rot">${rotulo}</span>
    <div class="bn-dest-num"><b class="bn-dest-tk">${esc(x.ticker)}</b><b class="bn-num ${classe}" data-mo-num="bn:dest:${esc(rotulo)}">${pct(x.variacao)}</b></div>
    <span class="bn-dest-nome">${esc(x.nome)}</span>
    <ul class="bn-dest-onde">${x.onde.map((o) => `<li style="--bn-cor:${esc(corDe(o.carteira))}"><i class="bn-ponto" aria-hidden="true"></i>${esc(o.carteira.nome)}<b>${pct(o.peso, 1, false)}</b></li>`).join('')}</ul>
  </div>`;
  return `${cabeca('Destaques do dia', esc(d.quando))}
    <div class="bn-dest">${bloco(d.alta, 'Maior alta', sinal(d.alta.variacao))}${bloco(d.queda, 'Maior queda', sinal(d.queda.variacao))}</div>`;
}

// --------------------------------------------------------------- agenda de hoje

async function pegarAgenda() {
  try {
    const r = await fetch('/api/data?acao=agenda', { headers: await auth.cabecalho() });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
const HORA_CURTA = { 'após o fechamento': 'após fech.', 'antes da abertura': 'antes abert.', 'horário a confirmar': 'a confirmar', 'durante o pregão': 'no pregão' };
const NOME_DO_DIA = (iso) => new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`)).replace('-feira', '');

/*
 * Agenda do dia: decisões e atas de banco central em negrito, depois os indicadores, e os balanços
 * juntos numa linha por país e horário (são muitos e a tela pede pouca coisa por bloco).
 * Sem nada hoje, mostra o próximo dia com a data escrita.
 */
function cartaoAgenda(agenda) {
  if (!agenda?.dia || !agenda.itens?.length) return '';
  const linhas = [];
  const balancos = new Map();
  for (const e of agenda.itens) {
    if (e.tipo !== 'balanco') { linhas.push(e); continue; }
    const k = `${e.pais}|${e.hora || ''}`;
    if (!balancos.has(k)) { const g = { tipo: 'balanco', pais: e.pais, hora: e.hora, empresas: [] }; balancos.set(k, g); linhas.push(g); }
    balancos.get(k).empresas.push(e.titulo);
  }
  const MAX = 6;
  const visiveis = linhas.slice(0, MAX);
  const hora = (e) => (e.titulo?.startsWith('Feriado') ? 'feriado' : HORA_CURTA[e.hora] || e.hora || 'a confirmar');
  const texto = (e) => {
    if (e.tipo !== 'balanco') return esc(e.titulo.replace(/^Feriado:\s*/, ''));
    const n = e.empresas.length;
    const nomes = n > 3 ? `${e.empresas.slice(0, 3).join(', ')} e mais ${n - 3}` : e.empresas.join(', ').replace(/, ([^,]*)$/, ' e $1');
    return `<span class="bn-ag-tag">${n === 1 ? 'Balanço' : 'Balanços'}</span>${esc(nomes)}`;
  };
  const dica = (e) => (e.tipo === 'balanco' ? e.empresas.join(', ') : `${e.titulo}${e.fonte ? ` (${e.fonte})` : ''}`);
  const quando = `${NOME_DO_DIA(agenda.dia)}, ${diaMes(agenda.dia)}`;
  const resto = linhas.length - visiveis.length;
  const nota = `${esc(agenda.hoje ? quando : maiuscula(quando))}<span class="bn-ag-ver">ver semana →</span>`;
  return `${cabeca(agenda.hoje ? 'Agenda de hoje' : 'Próxima agenda', nota)}
    <ul class="bn-ag">${visiveis.map((e) => `<li class="bn-ag-i${e.tipo === 'banco-central' ? ' bc' : ''}${e.destaque ? ' forte' : ''}" title="${esc(dica(e))}">
      <time>${esc(hora(e))}</time><span class="bn-pais" data-pais="${esc(e.pais)}">${e.pais === 'US' ? 'EUA' : 'BR'}</span><span class="bn-ag-txt">${texto(e)}</span></li>`).join('')}</ul>
    ${resto > 0 ? `<footer class="bn-rot bn-ag-pe">e mais ${resto} ${resto === 1 ? 'evento' : 'eventos'}</footer>` : ''}`;
}

async function pegarResearch() {
  if (!store.temAba('ativo')) return [];
  try {
    const r = await pegarAtivo({ relatorios: 1, busca: '', setor: '', casa: '', tipo: '', de: '', ate: '', pagina: 1, porPagina: 3 });
    return (r?.itens || []).slice(0, 3);
  } catch { return []; }
}
function cartaoResearch(itens) {
  if (!itens.length) return '';
  return `${cabeca('Research novo', '<a href="#/research">ver acervo</a>')}
    <ul class="bn-pilha">${itens.map((r, i) => `<li><a class="bn-aviso" href="#/research">
      <span class="bn-aviso-ic${i === 0 ? ' on' : ''}">${ic(IC.doc, 15)}</span>
      <span class="bn-aviso-txt"><b>${esc(r.casa || 'Research')}</b><span>${esc(r.titulo || r.ticker || '')}</span></span>
      <time>${diaMes(r.data)}</time></a></li>`).join('')}</ul>`;
}

export const inicioBento = {
  precisaCarteira: false,
  titulo: () => '<h1>Início</h1>',
  acoes: () => '',

  async montar(raiz) {
    vestirTema();
    const admin = papel() === 'admin';
    const todas = store.carteiras();
    const escolhidas = admin ? DA_CASA.map((id) => todas.find((c) => c.id === id)).filter(Boolean) : todas.slice(0, 3);
    const agora = new Date();
    const h = agora.getHours();
    const topo = cabecalhoDaTela({
      sobre: maiuscula(new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(agora)),
      titulo: `${h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}.`,
    });
    raiz.innerHTML = `<div class="bn bn-calma">${topo}${esqueleto(6)}</div>`;
    ligarTema(raiz);

    const [carteiras, hoje, research, agenda] = await Promise.all([
      Promise.all(escolhidas.map(async (carteira) => { try { return { carteira, ctx: await contextoDe(carteira.id) }; } catch { return { carteira, ctx: null }; } })),
      pegarHoje().catch(() => null),
      pegarResearch(),
      pegarAgenda(),
      // Nomes das empresas para os destaques do dia (sem a área de ações fica o nome da casa ou o ticker).
      store.temAba('ativo') ? pegarNomesDosPapeis().catch(() => null) : null,
    ]);
    if (!raiz.isConnected) return;
    const prontas = carteiras.filter((c) => c.ctx && c.ctx.pontos.length > 1);

    // Quatro faixas: carteiras; mercado, agenda do dia e research; desempenho contra o índice de
    // cada carteira, destaques do dia e meses acima do índice. Setores e Guia ficam fora: moram
    // no Resumo e na tela da Guia.
    const pecas = [
      prontas.length ? `<div class="bn-sub bn-carts" data-bn="carts" data-n="${prontas.length}">${prontas.map(cartaoCarteira).join('')}</div>` : '',
      cartao('merc', cartaoMercado(hoje?.mercado), { tipo: 'branco' }),
      cartao('ag', cartaoAgenda(agenda), { tipo: 'branco', href: '#/agenda', rotulo: 'Agenda da semana' }),
      cartao('res', cartaoResearch(research)),
      cartao('ret', cartaoRetornos(prontas), { tipo: 'branco' }),
      cartao('dest', cartaoDestaques(prontas), { tipo: 'branco' }),
      cartao('seq', cartaoSequencias(prontas)),
    ];
    const completa = pecas.every(Boolean);
    // Pendências só para o dono, recolhidas numa pílula (a mesma da Início atual).
    const atencao = admin ? blocoAtencao(hoje?.pendencias) : '';
    raiz.innerHTML = `<div class="bn bn-calma">${topo}${atencao ? `<div class="bn-atencao">${atencao}</div>` : ''}<div class="bn-grade${completa ? '' : ' solta'}" data-bn-grade="inicio">${pecas.join('')}</div></div>`;
    ligarTema(raiz);
    ligarRetornos(raiz);
    raiz.querySelector('[data-ini-atencao]')?.addEventListener('click', (ev) => {
      const pilula = ev.currentTarget;
      const aberta = pilula.getAttribute('aria-expanded') !== 'true';
      pilula.setAttribute('aria-expanded', String(aberta));
      const corpo = pilula.parentElement.querySelector('.ini-atencao-corpo');
      const alturaAntes = corpo?.getBoundingClientRect().height ?? 0;
      pilula.parentElement.classList.toggle('aberta', aberta);
      const miolo = corpo?.firstElementChild;
      if (miolo) miolo.inert = !aberta;
      mo.alturaNaMola(corpo, aberta, { de: alturaAntes });
      if (aberta) mo.umAUm(corpo?.querySelectorAll('li'), { passo: 35, atraso: 60 });
    });
    chegar(raiz, 'bento:inicio');
  },
};

// ================================================================== Resumo

function azulejo(rotulo, valor, { cor = '', nota = '', chave = '' } = {}) {
  return `<section class="bn-c branco bn-azulejo"><span class="bn-rot">${esc(rotulo)}</span><b class="bn-num ${cor}"${chave ? ` data-mo-num="${esc(chave)}"` : ''}>${valor}</b>${nota ? `<small>${esc(nota)}</small>` : ''}</section>`;
}

export const resumoBento = {
  precisaCarteira: true,
  titulo: (ctx) => `<h1>${esc(ctx.carteira.nome)}</h1><span class="rotulo">Resumo</span>`,
  acoes: () => '',

  async montar(raiz, ctx) {
    vestirTema();
    const { carteira, consolidado, pontos, taxaInterna, indicadores: ind } = ctx;
    const voltar = `#/${encodeURIComponent(carteira.id)}/resumo`;
    const topo = cabecalhoDaTela({ sobre: 'Resumo em cartões', titulo: '' });
    if (!ctx.transacoes.length || pontos.length < 2) {
      raiz.innerHTML = `<div class="bn">${topo}<div class="bn-grade solta"><section class="bn-c"><p class="bn-rot">Carteira sem histórico suficiente para os cartões. O layout atual mostra o que já existe.</p></section></div></div>`;
      ligarTema(raiz);
      return [];
    }
    const mo$ = (q) => `bn:${carteira.id}:${q}`;
    const ultimo = pontos[pontos.length - 1];
    const j = janelas(ctx);
    const posicoes = posicoesDe(ctx).sort((a, b) => (b.peso ?? 0) - (a.peso ?? 0));
    const setoresDosPapeis = await carregarSetores(posicoes.map((p) => p.ticker));
    if (!raiz.isConnected) return [];

    const heroi = `<span class="bn-rot">Patrimônio</span>
      <b class="bn-num bn-gg" data-mo-num="${esc(mo$('patrimonio'))}">${moeda(consolidado.patrimonio, true)}</b>
      <span class="bn-selo on" title="Retorno ponderado pelo tempo, desde ${diaMes(pontos[0].dt)}/${pontos[0].dt.slice(0, 4)}">${pct(ultimo.acumulado)} desde o início</span>
      <span class="bn-cresce"></span>
      <footer class="bn-duo"><div><span class="bn-rot">Capital investido</span><b class="bn-num">${moeda(consolidado.fluxoCaixa, true)}</b></div>
        <div><span class="bn-rot">Ativos</span><b class="bn-num">${posicoes.length}</b></div></footer>`;

    const kpis = [
      Number.isFinite(ultimo.retorno) ? azulejo(ultimo.dt >= hojeIso() ? 'Hoje' : `Em ${diaMes(ultimo.dt)}`, pct(ultimo.retorno), { cor: sinal(ultimo.retorno), chave: mo$('dia') }) : '',
      j ? azulejo(`Em ${j.mes.rotulo}`, pct(j.mes.v), { cor: sinal(j.mes.v), chave: mo$('mes') }) : '',
      j ? azulejo(`Em ${j.ano.rotulo}`, pct(j.ano.v), { cor: sinal(j.ano.v), chave: mo$('ano') }) : '',
      taxaInterna !== null ? azulejo('TIR ao ano', pct(taxaInterna), { cor: sinal(taxaInterna), chave: mo$('tir') }) : '',
      azulejo('Proventos', moeda(consolidado.proventos, true), { chave: mo$('prov') }),
      ind ? azulejo('Volatilidade', pct(ind.volatilidade, 1, false), { chave: mo$('vol') }) : '',
      ind && Number.isFinite(ind.sharpe) ? azulejo('Sharpe', numero(ind.sharpe, 2), { chave: mo$('sharpe') }) : '',
      ind ? azulejo('Queda máxima', pct(ind.drawdownMaximo, 1, false), { cor: ind.drawdownMaximo < 0 ? 'cai' : '', chave: mo$('dd') }) : '',
    ].filter(Boolean);

    const alocacao = alocacaoPorSetor(consolidado.abertas, setoresDosPapeis).setores;
    const seq = sequencia(ctx);
    const TOPO = 8;
    const listaPosicoes = posicoes.slice(0, TOPO).map((p) => `<li><b>${esc(p.ticker)}</b><span>${esc(nomeDaPosicaoNaTela(p, carteira.id) || '')}</span>
      <span class="bn-trilho"><i style="width:${Math.max(2, Math.min(100, ((p.peso || 0) / (posicoes[0].peso || 1)) * 100)).toFixed(1)}%"></i></span><b class="bn-num">${pct(p.peso || 0, 1, false)}</b></li>`).join('');

    const fora = carteira.rendaFixa || [];
    const ops = operacoesDeTrading(ctx.transacoes, { excluir: fora });
    const emAberto = consolidado.abertas.filter((p) => p.ticker !== 'CAIXA' && !fora.includes(p.ticker));
    const resultadoAberto = emAberto.reduce((t, p) => t + p.naoRealizado, 0);
    const nVendas = ops.encerradas.length;
    const operacoes = !emAberto.length && !nVendas ? '' : `${cabeca('Operações', `<a href="#/${encodeURIComponent(carteira.id)}/operacoes">ver placar</a>`)}
      <div class="bn-duo"><div><span class="bn-rot">Em aberto</span><b class="bn-num ${sinal(resultadoAberto)}" data-mo-num="${esc(mo$('aberto'))}">${moeda(resultadoAberto, true)}</b></div>
        <div><span class="bn-rot">Realizado</span><b class="bn-num ${sinal(ops.realizado)}" data-mo-num="${esc(mo$('realizado'))}">${moeda(ops.realizado, true)}</b></div></div>
      ${ops.taxaAcerto === null ? '' : `<ul class="bn-bat"><li><span>Taxa de acerto</span><b>${ops.acertos} de ${nVendas}</b><span class="bn-trilho"><i style="width:${(ops.taxaAcerto * 100).toFixed(1)}%"></i></span></li></ul>`}`;

    const pecas = [
      cartao('heroi', heroi, { tipo: 'escuro bn-heroi' }),
      `<div class="bn-sub bn-kp" data-bn="kp" data-n="${kpis.length}">${kpis.join('')}</div>`,
      cartao('evo', `${cabeca('Evolução do patrimônio', `${diaMes(pontos[0].dt)}/${pontos[0].dt.slice(2, 4)} a ${diaMes(ultimo.dt)}/${ultimo.dt.slice(2, 4)}`)}<div id="bn-evolucao"></div>`, { tipo: 'branco' }),
      cartao('an', alocacao.length > 1 ? `${cabeca('Maiores setores')}${aneis(alocacao.map((s) => ({ nome: s.nome, peso: s.peso })))}` : '', { tipo: 'escuro' }),
      cartao('seq', seq ? `${cabeca(`Meses acima do ${seq.indice}`)}
        <div class="bn-seq-g"><b class="bn-num bn-g">${seq.n}<small> de ${seq.meses.length}</small></b>${pontosDaSequencia(seq)}</div>` : ''),
      cartao('pos', `${cabeca('Maiores posições', posicoes.length > TOPO ? `<a href="${esc(voltar)}">ver as ${posicoes.length}</a>` : `${posicoes.length} ${posicoes.length === 1 ? 'papel' : 'papéis'}`)}<ul class="bn-pos">${listaPosicoes}</ul>`),
      cartao('cal', cartaoSemana([ctx]), { tipo: 'branco' }),
      cartao('ops', operacoes),
      cartao('pv', cartaoContador([ctx]), { tipo: 'bn-contador' }),
    ];
    // O que faltou (sem dado) decide o desenho: os casos previstos têm áreas próprias, o resto se encaixa sozinho.
    const NOMES = ['heroi', 'kp', 'evo', 'an', 'seq', 'pos', 'cal', 'ops', 'pv'];
    const falta = NOMES.filter((_, i) => !pecas[i]).join(',');
    const previsto = falta === '' || falta === 'cal' || falta === 'cal,pv';
    raiz.innerHTML = `<div class="bn">${topo}<div class="bn-grade${previsto ? '' : ' solta'}" data-bn-grade="resumo"${falta ? ` data-falta="${falta}"` : ''}>${pecas.join('')}</div></div>`;
    ligarTema(raiz);

    const alvo = raiz.querySelector('#bn-evolucao');
    const datas = pontos.map((p) => p.dt);
    const limpar = graficoTempo(alvo, {
      datas, altura: Math.max(236, Math.floor(alvo.clientHeight) - 4),
      series: [{ id: 'patrimonio', nome: 'Patrimônio', cor: 'var(--bn-acento)', valores: pontos.map((p) => p.patrimonio), area: true, largura: 2 }],
      ...(datas.length < 170 ? { formatarData: diaMes } : {}),
    });
    chegar(raiz, `bento:resumo:${carteira.id}`);
    return [() => limpar?.()];
  },
};
