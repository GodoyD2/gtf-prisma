// Guia de Ações (prévia): a cobertura mensal da casa, numa tela só.
// A mesma tela serve o Guia de BDRs (#/guia-bdrs, desde 13/11/2026): o que muda entre os dois
// está em LIVROS (colunas, indicadores, rota e ação da API); todo o resto é o mesmo código.
//
// Quatro abas sobre o mesmo rascunho: Cobertura (tabela por setor, três
// conjuntos de colunas), A revisar (fila com foco numa empresa por vez),
// Alterações (registro e comparação com a edição anterior) e PDF (o documento
// A4 paisagem que sai do rascunho ou de uma edição publicada).
//
// Preço, consenso e indicadores vêm prontos de /api/data?acao=guia (api/_guia.js). A
// recomendação é sempre de uma pessoa: não há regra automática. Cada mudança
// vai para /api/data?acao=guia-editar e entra no registro; a tela pinta antes de o
// servidor responder e relê tudo se ele recusar.
//
// O desenho é o aprovado em guia-previa.html, com as classes prefixadas por
// gui- (app/css/guia.css). O cabeçalho da casca some nesta rota: título, edição
// e ações são do guia e rolam com ele.
//
// Endereços (a tela troca de aba sem recarregar e acerta o hash por
// replaceState; abrir o endereço direto cai no mesmo estado):
//   #/guia                      cobertura      #/guia/revisar[/TICKER]
//   #/guia/alteracoes           registro       #/guia/pdf[/N]
//   #/guia/gaveta/TICKER        ficha aberta   #/guia/essencial|valuation|completo
//   #/guia/publicar | colar | edicoes          #/guia/edicao/AAAA-MM[/aba]
//   #/guia/imprimir[/AAAA-MM]   deixa as folhas prontas para impressão (confere a paginação)

import { cabecalho } from '../auth.js';
import { imprimirPaginas } from '../impressao.js';
import {
  REC, RECS, REC_DA_TECLA, MOTIVO, ok, T, n0, casas, dataBR, fPreco, fPct, fVm, fLiq, fMi, fX, fX2, mediana, soma, lerNumero,
  valorDe, temProprio, alvoDe, potencialDe, diasDoAlvo, sinais, fila as filaDe, contagens as contar, mudancas as comparar, agrupar,
  LIMITES, fonteDe, fonteLimpa, mesmaFonte, rotuloDeFonte, rotuloDaFonte, fontePorExtenso, CAMPOS_MANUAIS, CAMPOS_MANUAIS_BDRS,
} from '../guia-regras.js';
import { paginasDoGuia, folhasHtml } from '../guia-pdf.js';
import { ANALISTAS, SEM_ANALISTA, analistaDe } from '../guia-analistas.js';
import { abrirRelatorio } from '../ativo/relatorios.js';
import * as movimento from '../motion.js';

// ------------------------------------------------------------- utilidades

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const el = (id) => document.getElementById(`gui-${id}`);
// Na Vercel o guia entra pela Function do /api/data (não há /api/guia); o server.js aceita os dois.
const API = '/api/data?acao=';
const I = {
  baixo: '<path d="m6 9 6 6 6-6"/>', direita: '<path d="m9 6 6 6-6 6"/>', esquerda: '<path d="m15 6-6 6 6 6"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', alerta: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.1"/>',
  fora: '<path d="M7 17 17 7M9 7h8v8"/>', lapis: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', voltar: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  seta: '<path d="M5 12h14M13 6l6 6-6 6"/>', imprimir: '<path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/>',
  cadeado: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', mais: '<path d="M12 5v14M5 12h14"/>', menos: '<path d="M5 12h14"/>',
  sobe: '<path d="M12 19V5M6 11l6-6 6 6"/>', desce: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  lupa: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', escudo: '<path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z"/>',
  colar: '<rect x="8" y="3" width="8" height="4" rx="1"/><path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 13h6M9 17h4"/>',
  recolher: '<path d="m7 15 5 5 5-5M7 9l5-5 5 5"/>',
};
const ic = (n, s = 16, traco = 1.9) => `<svg class="gui-ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${traco}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;

const PAPEIS = {
  leitor: { r: 'Leitor', d: 'Vê o painel e baixa o PDF publicado.' },
  editor: { r: 'Editor', d: 'Edita o rascunho: recomendação, alvo e notas.' },
  publicador: { r: 'Publicador', d: 'Tudo do editor, e congela a edição.' },
};
const NIVEL_DO_PAPEL = { leitor: 0, editor: 1, publicador: 2 };

const COLS_COMUNS = { preco: { r: 'Preço' }, alvo: { r: 'Preço-alvo', rc: 'Alvo' }, pot: { r: 'Potencial' }, rec: { r: 'Recomendação', esq: true } };
const COLS = {
  ...COLS_COMUNS,
  // no conjunto Completo as três grandezas saem em R$ milhões, como no PDF
  vm: { r: 'Valor de mercado', rc: 'Valor merc.', u: 'R$ mi', f: (v, c) => (c ? fMi(v, 0) : fVm(v)), ag: 'soma' },
  liq: { r: 'Volume médio', rc: 'Vol. médio', u: 'R$ mi', f: (v, c) => (c ? fMi(v, 1) : fLiq(v)), ag: 'soma' },
  l: { r: 'Lucro 12m', u: 'R$ mi', f: (v, c) => (c ? fMi(v, 0) : fVm(v)), ag: 'soma', sinal: true },
  roe: { r: 'ROE', f: (v) => fPct(v, false), ag: 'med', sinal: true },
  // Endividamento (11/11/2026, no lugar do LPA): não existe para banco e seguradora.
  dle: { r: 'Dív. líq./EBITDA', rc: 'DL/EBITDA', f: fX, ag: 'med' },
  dbp: { r: 'Dív. bruta/PL', rc: 'DB/PL', f: fX2, ag: 'med' },
  pl: { r: 'P/L', f: fX, ag: 'med' }, pvp: { r: 'P/VPA', f: fX2, ag: 'med' }, ev: { r: 'EV/EBITDA', f: fX, ag: 'med' },
  dy: { r: 'DY', f: (v) => fPct(v, false), ag: 'med' },
  ytd: { r: 'No ano', f: (v) => fPct(v), ag: 'med', cor: true }, a1: { r: '12 meses', f: (v) => fPct(v), ag: 'med', cor: true },
};
/*
 * `emp` é o mínimo da coluna da empresa; ela fica com o que sobrar (1fr). No
 * desenho o mínimo era 210, mas o miolo da casca numa janela de 1440 tem 1088
 * px e a tabela Essencial pedia 1106: com 160 de mínimo ela cabe sem rolar, e
 * onde há espaço o resultado é o mesmo do desenho.
 */
const PRESETS = {
  // O alvo leva a origem ao lado ("BTG · 26/10", "mediana · 6 casas"): a coluna cresce e o potencial cede.
  essencial: { rot: 'Essencial', cols: ['preco', 'alvo', 'pot', 'rec', 'vm', 'pl', 'dy', 'ytd', 'a1'], w: { preco: 68, alvo: 178, pot: 118, rec: 116, vm: 106, pl: 62, dy: 62, ytd: 76, a1: 76 }, emp: 160 },
  valuation: { rot: 'Valuation', cols: ['preco', 'alvo', 'pot', 'rec', 'pl', 'ev', 'pvp', 'roe', 'dy', 'dle', 'dbp', 'vm'], w: { preco: 68, alvo: 84, pot: 78, rec: 116, pl: 64, ev: 88, pvp: 72, roe: 68, dy: 62, dle: 118, dbp: 100, vm: 112 }, emp: 160 },
  completo: { rot: 'Completo', dica: 'As mesmas colunas do PDF', cols: ['preco', 'alvo', 'pot', 'rec', 'vm', 'liq', 'l', 'roe', 'pl', 'pvp', 'ev', 'dy', 'dle', 'dbp', 'ytd', 'a1'], w: { preco: 54, alvo: 62, pot: 66, rec: 88, vm: 76, liq: 66, l: 70, roe: 56, pl: 52, pvp: 54, ev: 68, dy: 52, dle: 66, dbp: 54, ytd: 60, a1: 62 }, emp: 140 },
};
// campo, rótulo, origem, unidade, divisor para digitar, casas
const INDS = [['vm', 'Valor de mercado', 'B3, fechamento', 'R$ mi', 1e6, 0], ['liq', 'Volume médio diário', 'B3, média de 2 meses', 'R$ mi', 1e6, 1], ['l', 'Lucro líquido 12m', 'CVM, 12 meses', 'R$ mi', 1e6, 0], ['roe', 'ROE', 'CVM, 12 meses', '%', 0.01, 1], ['pl', 'P/L', 'preço sobre LPA', 'x', 1, 1], ['pvp', 'P/VPA', 'CVM', 'x', 1, 2], ['ev', 'EV/EBITDA', 'CVM, 12 meses', 'x', 1, 1], ['dle', 'Dív. líq./EBITDA', 'CVM, 12 meses', 'x', 1, 1], ['dbp', 'Dív. bruta/PL', 'CVM, último balanço', 'x', 1, 2], ['dy', 'Dividend yield', 'proventos de 12 meses', '%', 0.01, 1], ['ytd', 'No ano', 'B3', '%', 0.01, 1], ['a1', 'Em 12 meses', 'B3', '%', 0.01, 1]];

/*
 * Guia de BDRs (desde 13/11/2026): preço, volume e desempenho da B3, em reais (o desempenho
 * carrega o câmbio). Desde 15/11/2026, valor de mercado e múltiplos da companhia lá fora (balanço
 * da SEC; Inter, Aura e JBS pela CVM), com o preço do BDR e a paridade, e o P/L dos próximos 12
 * meses pelo consenso de lá. Nenhum indicador aceita valor digitado (CAMPOS_MANUAIS_BDRS).
 */
const COLS_BDRS = {
  ...COLS_COMUNS,
  vm: COLS.vm,
  pl: COLS.pl,
  plf: { r: 'P/L 12m à frente', rc: 'P/L proj.', f: fX, ag: 'med' },
  pvp: COLS.pvp,
  ev: COLS.ev,
  roe: COLS.roe,
  dy: COLS.dy,
  liq: COLS.liq,
  m1: { r: '1 mês', f: (v) => fPct(v), ag: 'med', cor: true },
  ytd: COLS.ytd,
  a1: COLS.a1,
  vol: { r: 'Volatilidade', rc: 'Volat.', f: (v) => fPct(v, false), ag: 'med' },
  dmax: { r: 'Da máxima', rc: 'Da máx.', f: (v) => fPct(v), ag: 'med' },
};
const PRESETS_BDRS = {
  essencial: { rot: 'Essencial', cols: ['preco', 'alvo', 'pot', 'rec', 'liq', 'ytd', 'a1'], w: { preco: 68, alvo: 178, pot: 118, rec: 116, liq: 106, ytd: 76, a1: 76 }, emp: 190 },
  desempenho: { rot: 'Desempenho', cols: ['preco', 'alvo', 'pot', 'rec', 'm1', 'ytd', 'a1', 'vol', 'dmax'], w: { preco: 68, alvo: 84, pot: 78, rec: 116, m1: 70, ytd: 76, a1: 76, vol: 92, dmax: 92 }, emp: 190 },
  valuation: { rot: 'Valuation', cols: ['preco', 'alvo', 'pot', 'rec', 'pl', 'plf', 'ev', 'pvp', 'roe', 'dy', 'vm'], w: { preco: 68, alvo: 84, pot: 78, rec: 116, pl: 64, plf: 84, ev: 88, pvp: 72, roe: 68, dy: 62, vm: 112 }, emp: 170 },
  completo: { rot: 'Completo', dica: 'As mesmas colunas do PDF', cols: ['preco', 'alvo', 'pot', 'rec', 'liq', 'm1', 'ytd', 'a1', 'vol', 'dmax'], w: { preco: 58, alvo: 64, pot: 68, rec: 92, liq: 70, m1: 60, ytd: 64, a1: 64, vol: 64, dmax: 64 }, emp: 170 },
};
const INDS_BDRS = [['vm', 'Valor de mercado', 'preço do BDR x paridade x ações (SEC)', 'R$ mi', 1e6, 0], ['pl', 'P/L', 'balanço da SEC, 12 meses', 'x', 1, 1], ['plf', 'P/L 12m à frente', 'consenso Zacks (Nasdaq)', 'x', 1, 1], ['pvp', 'P/VPA', 'balanço da SEC', 'x', 1, 2], ['ev', 'EV/EBITDA', 'balanço da SEC, 12 meses', 'x', 1, 1], ['roe', 'ROE', 'balanço da SEC, 12 meses', '%', 0.01, 1], ['dy', 'Dividend yield', 'dividendos pagos pela companhia, 12 meses', '%', 0.01, 1], ['liq', 'Volume médio diário', 'B3, média de 2 meses', 'R$ mi', 1e6, 1], ['m1', 'Em 1 mês', 'B3, em reais', '%', 0.01, 1], ['ytd', 'No ano', 'B3, em reais', '%', 0.01, 1], ['a1', 'Em 12 meses', 'B3, em reais', '%', 0.01, 1], ['vol', 'Volatilidade', 'B3, 12 meses, anualizada', '%', 0.01, 1], ['dmax', 'Da máxima de 52 semanas', 'B3', '%', 0.01, 1]];

/*
 * O que muda entre os dois guias na tela. Rota e ação da API andam juntas (#/guia-bdrs fala com
 * /api/data?acao=guia-bdrs...); o resto é o mesmo código.
 */
const LIVROS = {
  acoes: {
    id: 'acoes', nome: 'Guia de Ações', rota: 'guia', api: 'guia', cols: COLS, presets: PRESETS, inds: INDS, campos: CAMPOS_MANUAIS, analistas: true,
    // Indicadores ao lado da empresa em foco na fila de revisão, e o pé do quadro "No setor".
    met: [['pl', 'P/L'], ['ev', 'EV/EBITDA'], ['pvp', 'P/VPA'], ['roe', 'ROE'], ['dy', 'Dividend yield'], ['l', 'Lucro 12 meses'], ['ytd', 'No ano'], ['a1', 'Em 12 meses']],
    peSetor: (g) => `P/L mediano <b>${fX(mediana(g.linhas.map((x) => valorDe(x, 'pl'))))}</b> · DY mediano <b>${fPct(mediana(g.linhas.map((x) => valorDe(x, 'dy'))), false)}</b>`,
    subGaveta: (r) => [r.faixa, r.s, String(r.seg || '').replace(/\s*\.\s*/g, ', ').replace(/,\s*$/, '')].filter(Boolean).join(' · '),
    subFila: (r) => `${r.faixa} · vale ${fVm(r.vm)} · gira ${fLiq(r.liq)} por dia`,
    notaTabela: 'Na faixa do setor: potencial, múltiplos e desempenho são medianas; valor de mercado, volume e lucro são somas.',
    exemplo: 'ITUB4\tCOMPRA\t52,00\nBBDC4\tNEUTRO\t\nWEGE3\tCOMPRA\t\nVALE3\tCOMPRA\t70,00\nBHIA3\t\t1,20\nTUPY3\tVENDA\t15,00',
  },
  bdrs: {
    id: 'bdrs', nome: 'Guia de BDRs', rota: 'guia-bdrs', api: 'guia-bdrs', cols: COLS_BDRS, presets: PRESETS_BDRS, inds: INDS_BDRS, campos: CAMPOS_MANUAIS_BDRS, analistas: false,
    met: [['pl', 'P/L'], ['plf', 'P/L 12m à frente'], ['ev', 'EV/EBITDA'], ['roe', 'ROE'], ['liq', 'Volume médio'], ['ytd', 'No ano'], ['a1', 'Em 12 meses'], ['dmax', 'Da máxima de 52 semanas']],
    peSetor: (g) => `P/L mediano <b>${fX(mediana(g.linhas.map((x) => x.pl)))}</b> · 12 meses mediano <b>${fPct(mediana(g.linhas.map((x) => x.a1)))}</b>`,
    subGaveta: (r) => `${r.faixa}${r.us ? ` · BDR de ${r.us}` : ''}`,
    subFila: (r) => `${r.faixa}${r.us ? ` · BDR de ${r.us}` : ''} · gira ${fLiq(r.liq)} por dia`,
    notaTabela: 'Na faixa do setor: potencial, múltiplos e desempenho são medianas; valor de mercado e volume são somas. Preço e desempenho em reais, com o câmbio dentro; múltiplos da companhia lá fora (balanço da SEC).',
    exemplo: 'NVDC34\tCOMPRA\t\nAAPL34\tNEUTRO\t\nMSFT34\tCOMPRA\t\nTSLA34\tVENDA\t',
  },
};

/** Conforto que atravessa a troca de tela, um por guia: o conjunto de colunas e os setores recolhidos. */
const MEMORIAS = {};
const memoriaDe = (id) => (MEMORIAS[id] ||= { preset: 'essencial', fechadas: new Set(), avisoFechado: false, analista: id === 'acoes' ? lerAnalista() : '' });
/** O analista escolhido fica no navegador: cada um abre o guia já nos seus setores. */
function lerAnalista() { try { return localStorage.getItem('prisma.guia.analista') || ''; } catch { return ''; } }
function gravarAnalista(v) { try { localStorage.setItem('prisma.guia.analista', v); } catch { /* sem armazenamento */ } }

// ------------------------------------------------------------------ a tela

function montarGuia(raiz, estadoDaRota, L = LIVROS.acoes) {
  const memoria = memoriaDe(L.id);
  const COLS = L.cols;
  const PRESETS = L.presets;
  const INDS = L.inds;
  if (!PRESETS[memoria.preset]) memoria.preset = 'essencial';
  let vivo = true;
  const limpezas = [];
  const ouvir = (alvo, tipo, fn, opcoes) => { alvo.addEventListener(tipo, fn, opcoes); limpezas.push(() => alvo.removeEventListener(tipo, fn, opcoes)); };
  const rolagem = raiz.closest('.tela') || document.scrollingElement;

  /** Tudo que a tela sabe. `d` é a resposta de /api/guia. */
  const S = {
    d: null, linhas: [], por: {}, grupos: [], log: [], salvoEm: null,
    aba: 'cobertura', preset: memoria.preset, busca: '', setor: '', analista: memoria.analista, rec: 'todas', fechadas: memoria.fechadas,
    gaveta: null, foco: null, rv: null, filtroFila: 'todas', papelVisto: null, feitas: 0, pop: null, modal: null,
    pdfSujo: true, salvando: 0, imprimindo: false,
    // Alvos das casas por papel, pedidos quando a empresa abre: { d } | { carregando } | { erro }.
    casas: {},
  };

  // Peças penduradas no body: precisam da classe dos tokens e saem na limpeza.
  const pendurar = (tag, classe, atributos = {}) => {
    const no = document.createElement(tag);
    no.className = `gui-raiz ${classe}`;
    for (const [k, v] of Object.entries(atributos)) no.setAttribute(k, v);
    document.body.appendChild(no);
    limpezas.push(() => no.remove());
    return no;
  };
  const veu = pendurar('div', 'gui-veu');
  const gaveta = pendurar('aside', 'gui-gaveta', { 'aria-label': 'Detalhe da empresa' });
  const modal = pendurar('div', 'gui-modal', { role: 'dialog', 'aria-modal': 'true' });

  const topoDaCasca = document.querySelector('.principal .topo');
  topoDaCasca?.classList.add('gui-topo-oculto');
  limpezas.push(() => topoDaCasca?.classList.remove('gui-topo-oculto'));
  limpezas.push(() => { delete document.documentElement.dataset.guiPapel; delete document.documentElement.dataset.guiPdf; });

  raiz.classList.add('gui-raiz', 'gui-tela');
  raiz.innerHTML = '<div class="gui-conteudo"><div class="gui-carregando"></div></div>';

  // ---------------------------------------------------------------- estado

  const publicada = () => S.d?.estado === 'publicada';
  const papel = () => {
    const real = S.d?.papel || 'leitor';
    return S.papelVisto && NIVEL_DO_PAPEL[S.papelVisto] <= NIVEL_DO_PAPEL[real] ? S.papelVisto : real;
  };
  // `pode` vem do servidor (áreas guia, guiaEditar e guiaPublicar); quem publica sem editar não edita.
  const podeEditar = () => !publicada() && papel() !== 'leitor' && S.d?.pode?.editar !== false;
  /** Quem só tem a área `guia` vê as edições publicadas: o rascunho tem notas internas e o registro. */
  const veRascunho = () => S.d?.pode?.rascunho !== false;
  const hoje = () => S.d.hoje;
  const dias = (r) => diasDoAlvo(r, hoje());
  const flags = (r) => (publicada() ? [] : sinais(r, hoje()));
  /** Linhas do analista escolhido (todas quando nenhum). O Guia de BDRs não tem divisão por analista. */
  const doAnalista = (linhas) => (L.analistas && S.analista ? linhas.filter((r) => analistaDe(r) === S.analista) : linhas);
  const filaToda = () => (publicada() ? [] : filaDe(doAnalista(S.linhas), hoje()));
  const contagens = () => {
    const c = contar(S.linhas, hoje());
    if (publicada()) { c.fila = 0; c.rec = 0; c.alto = 0; c.antigo = 0; c.acima = 0; }
    return c;
  };
  const mudancas = () => (publicada() && S.d.diff ? S.d.diff : comparar(S.linhas, S.d.anterior));
  const todas = () => S.grupos.flatMap((g) => g.linhas);

  function receber(d) {
    S.d = d;
    S.linhas = d.linhas;
    S.por = Object.fromEntries(d.linhas.map((r) => [r.t, r]));
    S.grupos = agrupar(d.linhas);
    S.log = d.log || [];
    S.salvoEm = d.salvoEm || null;
    S.pdfSujo = true;
    if (S.gaveta && !S.por[S.gaveta]) S.gaveta = null;
    if (S.setor && !S.grupos.some((g) => g.nome === S.setor)) S.setor = '';
    // Analista guardado que não tem mais nenhum papel (ex.: "Sem analista" depois de distribuir os setores)
    // filtraria tudo com o seletor mostrando "Todos": volta para todos.
    if (L.analistas && S.analista && !d.linhas.some((r) => analistaDe(r) === S.analista)) { S.analista = ''; memoria.analista = ''; gravarAnalista(''); }
  }

  async function pedir(caminho, corpo) {
    const r = await fetch(caminho, {
      method: corpo ? 'POST' : 'GET',
      headers: { ...(await cabecalho()), ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const resposta = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(resposta.erro || `HTTP ${r.status}`), { status: r.status, corpo: resposta });
    return resposta;
  }

  async function carregar(edicao = null) {
    const d = await pedir(edicao ? `${API}${L.api}&edicao=${encodeURIComponent(edicao)}` : `${API}${L.api}`);
    if (!vivo) return false;
    receber(d);
    return true;
  }

  // ------------------------------------------------------------ gravação

  /*
   * A tela muda na hora e a gravação segue em fila, uma chamada de cada vez
   * para o registro sair na ordem em que as coisas foram feitas. Se o servidor
   * recusar, o rascunho é relido: melhor perder a pintura otimista do que
   * mostrar o que não foi salvo.
   */
  let filaDeGravacao = Promise.resolve();
  function gravar(ops) {
    if (!ops.length) return;
    S.salvando += 1;
    pintarSub();
    filaDeGravacao = filaDeGravacao.then(async () => {
      try {
        const r = await pedir(`${API}${L.api}-editar`, { ops });
        if (!vivo) return;
        for (const [t, e] of Object.entries(r.papeis || {})) if (S.por[t]) Object.assign(S.por[t], e);
        if (r.log?.length) S.log = [...r.log, ...S.log];
        if (r.salvoEm) S.salvoEm = r.salvoEm;
        S.salvando -= 1;
        aposGravar();
      } catch (erro) {
        if (!vivo) return;
        S.salvando = 0;
        toast(`Não foi salvo: ${esc(erro.message)}`);
        try { await carregar(); } catch { /* fica o que está na tela */ }
        if (vivo) atualizar();
      }
    });
  }
  /** Depois da resposta só se repinta o que é registro: a tela já mudou, e redesenhar o foco tiraria o cursor do campo. */
  function aposGravar() {
    pintarSub();
    const ct = el('ctAlt'); if (ct) ct.textContent = S.log.length;
    if (S.aba === 'alteracoes') renderAlteracoes();
    const hist = el('gvHist'); if (hist && S.gaveta) hist.innerHTML = historicoHtml(S.gaveta);
    if (S.gaveta) pintarAlvoDaGaveta();
    if (!S.d.anterior) pintarTerceiroCartao();
  }

  // `lote`: quando vem, a operação entra nele em vez de ser gravada sozinha (quem chama grava tudo junto).
  const mandar = (lote, op) => { if (lote) lote.push(op); else gravar([op]); };
  function definirRec(t, rec, quieto, lote) {
    rec = rec || null;
    const r = S.por[t];
    const de = r.rec || null;
    if (de === rec) return false;
    r.rec = rec;
    S.pdfSujo = true;
    mandar(lote, { p: t, campo: 'rec', valor: rec });
    if (!quieto) toast(`${t}: recomendação ${rec ? `<b>${REC[rec].r}</b>` : 'removida'}`, () => { definirRec(t, de, true); });
    return true;
  }
  /** `fonte`: de onde vem o alvo ({ tipo: 'casa' | 'media' | ... }); sem fonte é digitado. O servidor confere no acervo antes de gravar. */
  function definirAlvo(t, v, quieto, lote, fonte) {
    const r = S.por[t];
    const de = temProprio(r) ? r.alvoProprio.v : null;
    const fonteAntes = fonteDe(r);
    const nova = v == null ? null : fonteLimpa(fonte) || { tipo: 'proprio' };
    // Digitar o próprio consenso não cria alvo próprio. Escolher uma casa que coincide com ele cria: a origem muda.
    if (v != null && nova.tipo === 'proprio' && de == null && ok(r.a) && Math.abs(v - r.a) < 0.005) return false;
    if ((v ?? null) === (de ?? null) && mesmaFonte(fonteAntes, nova)) return false;
    r.alvoProprio = v == null ? null : { v, em: new Date().toISOString(), por: null, fonte: nova };
    S.pdfSujo = true;
    mandar(lote, { p: t, campo: 'alvo', valor: v, ...(nova ? { fonte: nova } : {}) });
    if (!quieto) toast(v != null ? `${t}: alvo de <b>R$ ${fPreco(v)}</b>, ${esc(rotuloDeFonte(nova))}` : `${t}: alvo voltou à mediana das casas`, () => { definirAlvo(t, de, true, null, fonteAntes); });
    return true;
  }
  function definirNota(t, texto, lote) {
    const r = S.por[t];
    const para = String(texto || '').trim();
    if ((r.nota || '') === para) return false;
    r.nota = para;
    mandar(lote, { p: t, campo: 'nota', valor: para });
    return true;
  }
  function definirConf(t, conf, lote) {
    const r = S.por[t];
    if (!!r.conf === !!conf) return false;
    r.conf = !!conf;
    mandar(lote, { p: t, campo: 'conf', valor: !!conf });
    return true;
  }
  function definirManual(t, c, v) {
    const r = S.por[t];
    r.manual = { ...(r.manual || {}) };
    if (v == null) delete r.manual[c]; else r.manual[c] = v;
    S.pdfSujo = true;
    gravar([{ p: t, campo: `manual.${c}`, valor: v }]);
  }

  // -------------------------------------------------------- toast e popover

  let relogioDoToast = null;
  let toastAtual = null;
  function toast(msg, desfazer) {
    toastAtual?.remove();
    clearTimeout(relogioDoToast);
    const no = document.createElement('div');
    no.className = 'gui-raiz gui-toast';
    no.innerHTML = `<span>${msg}</span>${desfazer ? '<button type="button">Desfazer</button>' : ''}`;
    if (desfazer) no.querySelector('button').onclick = () => { desfazer(); no.remove(); atualizar(); };
    document.body.appendChild(no);
    toastAtual = no;
    relogioDoToast = setTimeout(() => no.remove(), 4500);
  }
  limpezas.push(() => { clearTimeout(relogioDoToast); toastAtual?.remove(); });

  function fecharPop() { if (S.pop) { S.pop.no.remove(); S.pop = null; } }
  limpezas.push(fecharPop);
  function abrirPop(ancora, html, aoClicar, extra = {}) {
    fecharPop();
    const no = document.createElement('div');
    no.className = 'gui-raiz gui-pop';
    no.innerHTML = html;
    document.body.appendChild(no);
    const a = ancora.getBoundingClientRect();
    const w = no.offsetWidth;
    const h = no.offsetHeight;
    let x = extra.direita ? a.right - w : a.left;
    let y = a.bottom + 6;
    if (y + h > innerHeight - 8) y = Math.max(8, a.top - h - 6);
    x = Math.max(8, Math.min(x, innerWidth - w - 8));
    no.style.left = `${x}px`;
    no.style.top = `${y}px`;
    no.addEventListener('click', (ev) => { ev.stopPropagation(); const b = ev.target.closest('button'); if (b) aoClicar(b); });
    S.pop = { no, ...extra };
    return no;
  }

  // ---------------------------------------------------------------- tabela

  function chipRec(rec, botao) {
    const tag = botao && podeEditar() ? 'button' : 'span';
    const at = tag === 'button' ? ' type="button" data-gui-acao="rec" tabindex="-1"' : '';
    if (!rec) return `<${tag} class="gui-chip gui-vazio"${at}>${tag === 'button' ? 'Definir' : 'A definir'}</${tag}>`;
    return `<${tag} class="gui-chip gui-${REC[rec].c}"${at}>${REC[rec].r}</${tag}>`;
  }
  const chipP = (rec) => chipRec(rec, false).replace('class="gui-chip', 'class="gui-chip gui-p');

  function celula(r, c, modo) {
    const curto = modo === 'completo';
    if (c === 'preco') return `<div class="gui-c gui-num gui-c-preco">${fPreco(r.p)}</div>`;
    if (c === 'alvo') {
      const prop = temProprio(r);
      const d = dias(r);
      const velho = !prop && d > 90;
      const dica = prop ? `Alvo escolhido: ${fontePorExtenso(fonteDe(r))}. Mediana das casas: R$ ${fPreco(r.a)} (${r.nc} casas)` : `Mediana de ${r.nc} casas, último relatório em ${dataBR(r.ult)}`;
      const tag = podeEditar() ? 'button' : 'span';
      const v = `<${tag} class="gui-ed"${tag === 'button' ? ' type="button" data-gui-acao="alvo" tabindex="-1"' : ''} title="${esc(dica)}">${prop ? '<i class="gui-dm"></i>' : ''}${fPreco(alvoDe(r))}</${tag}>`;
      if (modo !== 'essencial') return `<div class="gui-c gui-num gui-c-alvo">${v}</div>`;
      // No Guia de BDRs quase nenhum papel tem casa com alvo em reais: o vazio é "sem alvo", não falta de consenso.
      const cap = !prop && !ok(r.a) ? (L.id === 'bdrs' ? 'sem alvo' : 'sem consenso') : velho ? `mediana · há ${d} dias` : rotuloDaFonte(r);
      return `<div class="gui-c gui-num gui-c-alvo">${v}<span class="gui-cap${prop ? ' gui-prop' : velho ? ' gui-velho' : ''}" title="${esc(dica)}">${esc(cap)}</span></div>`;
    }
    if (c === 'pot') {
      const up = potencialDe(r);
      if (up == null) return `<div class="gui-c gui-num gui-c-pot gui-apag">${T}</div>`;
      const sus = flags(r).includes('alto');
      const cls = sus ? 'gui-sus' : up < 0 ? 'gui-neg' : 'gui-pos';
      const barra = modo === 'essencial' ? `<span class="gui-pb ${cls}"><i style="width:${Math.max(4, Math.min(Math.abs(up), 1) * 100).toFixed(0)}%"></i></span>` : '';
      return `<div class="gui-c gui-num gui-c-pot" ${sus ? 'title="Potencial acima de 80%: confira se o alvo de consenso não está defasado"' : ''}>${barra}<span class="gui-pv ${cls}">${fPct(up)}</span></div>`;
    }
    if (c === 'rec') return `<div class="gui-c gui-c-rec">${chipRec(r.rec, true)}</div>`;
    const d = COLS[c];
    const v = valorDe(r, c);
    const man = r.manual && c in r.manual;
    let cls = '';
    if (!ok(v)) cls = ' gui-apag'; else if (d.cor) cls = v < 0 ? ' gui-neg' : v > 0 ? ' gui-pos' : ''; else if (d.sinal && v < 0) cls = ' gui-neg';
    return `<div class="gui-c gui-num gui-c-${c}${cls}">${man ? '<span class="gui-man"><i class="gui-dm"></i>' : ''}${d.f(v, curto)}${man ? '</span>' : ''}</div>`;
  }
  function agregado(c, linhas, modo) {
    const curto = modo === 'completo';
    if (c === 'pot') return `<div class="gui-c gui-num" title="Potencial mediano do setor">${fPct(mediana(linhas.map(potencialDe)))}</div>`;
    if (c === 'rec') {
      const k = { COMPRA: 0, NEUTRO: 0, VENDA: 0, z: 0 };
      for (const r of linhas) { if (r.rec) k[r.rec] += 1; else k.z += 1; }
      const parte = (n, cor) => (n ? `<i class="gui-cor-${cor}" style="flex:${n}"></i>` : '');
      return `<div class="gui-c" title="${k.COMPRA} compra, ${k.NEUTRO} neutro, ${k.VENDA} venda, ${k.z} a definir"><span class="gui-mini">${parte(k.COMPRA, 'compra')}${parte(k.NEUTRO, 'neutro')}${parte(k.VENDA, 'venda')}${parte(k.z, 'vazio')}</span></div>`;
    }
    const d = COLS[c];
    if (!d.ag) return '<div class="gui-c"></div>';
    const vs = linhas.map((r) => valorDe(r, c));
    const v = d.ag === 'soma' ? soma(vs) : mediana(vs);
    return `<div class="gui-c gui-num" title="${d.ag === 'soma' ? 'Soma' : 'Mediana'} do setor">${d.f(v, curto)}</div>`;
  }
  function linhaHtml(r, modo, cols) {
    const f = flags(r);
    const dica = f.length ? `Na fila de revisão: ${f.map((k) => MOTIVO[k].r.toLowerCase()).join(', ')}` : '';
    return `<div class="gui-ln${f.length ? ' gui-pend' : ''}${S.gaveta === r.t ? ' gui-ativa' : ''}" data-t="${r.t}" role="row" tabindex="0"><div class="gui-c gui-c-emp"><span class="gui-sinal" title="${dica}"><i></i></span><b class="gui-tk">${r.t}</b><span class="gui-nm">${esc(r.nome)}</span></div>${cols.map((c) => celula(r, c, modo)).join('')}<div class="gui-c gui-c-ir">${ic('direita', 14)}</div></div>`;
  }
  function opcoesDeAnalista() {
    const n = (a) => S.linhas.filter((r) => analistaDe(r) === a).length;
    const sem = n(SEM_ANALISTA);
    return `<option value="">Todos os analistas</option>${ANALISTAS.map((a) => `<option value="${a}"${S.analista === a ? ' selected' : ''}>${a} (${n(a)})</option>`).join('')}${sem ? `<option value="${SEM_ANALISTA}"${S.analista === SEM_ANALISTA ? ' selected' : ''}>${SEM_ANALISTA} (${sem})</option>` : ''}`;
  }
  function opcoesDeSetor() {
    return `<option value="">Todos os setores</option>${S.grupos.map((g) => [g, doAnalista(g.linhas).length]).filter(([, n]) => n).map(([g, n]) => `<option value="${esc(g.nome)}"${S.setor === g.nome ? ' selected' : ''}>${esc(g.nome)} (${n})</option>`).join('')}`;
  }
  function filtradas(linhas) {
    const b = norm(S.busca.trim());
    return doAnalista(linhas).filter((r) => (!b || norm(r.t).includes(b) || norm(r.nome).includes(b) || norm(r.n || '').includes(b))
      && (S.rec === 'todas' || (S.rec === 'vazio' ? !r.rec : r.rec === S.rec)));
  }
  /*
   * A grade da tabela para a largura que há.
   *
   * Sobra espaço: as colunas ficam na medida do desenho e a da empresa leva o
   * resto. Falta pouco (até 10%, o caso do conjunto Completo numa janela de
   * 1440): as colunas encolhem na mesma proporção e tudo continua à vista.
   * Falta muito (Carlos aberto ao lado, janela estreita): medida cheia e a
   * tabela rola de lado.
   */
  function acertarLargura() {
    const tb = el('tb');
    if (!tb) return;
    const p = PRESETS[S.preset];
    const fixo = 22 + 32; // a coluna da seta e o recuo lateral das linhas
    const pedido = p.emp + p.cols.reduce((soma1, c) => soma1 + p.w[c], 0);
    const cabe = tb.clientWidth > 0 ? (tb.clientWidth - fixo) / pedido : 1;
    const escala = cabe >= 1 ? 1 : cabe >= 0.9 ? cabe : 1;
    const px = (v) => `${Math.floor(v * escala * 10) / 10}px`;
    tb.style.setProperty('--g', `minmax(${px(p.emp)},1fr) ${p.cols.map((c) => px(p.w[c])).join(' ')} 22px`);
    tb.style.setProperty('--larg', `${pedido + fixo}px`);
    tb.classList.toggle('gui-rola', cabe < 0.9);
  }
  function renderTabela() {
    const p = PRESETS[S.preset];
    const modo = S.preset;
    const cols = p.cols;
    const tb = el('tb');
    if (!tb) return;
    tb.className = `gui-tb gui-${modo}`;
    const cab = `<div class="gui-tb-cab" role="row"><div>Empresa</div>${cols.map((c) => {
      const d = COLS[c];
      const st = c === 'alvo' && modo === 'essencial' ? ' style="padding-right:110px"' : '';
      return `<div class="gui-c${d.esq ? '' : ' gui-num'}"${st}>${modo === 'completo' && d.rc ? d.rc : d.r}${modo === 'completo' && d.u ? `<small>${d.u}</small>` : ''}</div>`;
    }).join('')}<div></div></div>`;
    let n = 0;
    const corpo = S.grupos.filter((g) => !S.setor || g.nome === S.setor).map((g) => {
      const ls = filtradas(g.linhas);
      if (!ls.length) return '';
      n += ls.length;
      const fechada = S.fechadas.has(g.nome) && !S.busca;
      return `<section class="gui-fx${fechada ? ' gui-fechada' : ''}" data-fx="${esc(g.nome)}"><div class="gui-fx-cab" role="button" aria-expanded="${!fechada}"><div class="gui-c gui-c-emp"><span class="gui-fx-seta">${ic('baixo', 14)}</span><b>${esc(g.nome)}</b><span class="gui-fx-n">${ls.length}</span></div>${cols.map((c) => agregado(c, ls, modo)).join('')}<div></div></div><div class="gui-fx-corpo">${ls.map((r) => linhaHtml(r, modo, cols)).join('')}</div></section>`;
    }).join('');
    tb.innerHTML = cab + (corpo || '<div class="gui-vazio-msg">Nenhuma empresa com esse filtro.</div>');
    el('ctCob').textContent = n;
    acertarLargura();
  }

  // ------------------------------------------------------- estado da edição

  function textoDoSalvo() {
    if (publicada()) return `publicada em ${dataBR(String(S.d.edicao.publicadaEm || '').slice(0, 10))}, imutável`;
    if (S.salvando > 0) return 'salvando…';
    if (!S.salvoEm) return 'sem alterações';
    const min = Math.floor((Date.now() - Date.parse(S.salvoEm)) / 60000);
    if (min < 1) return 'salvo agora';
    if (min < 60) return `salvo há ${min} min`;
    const q = new Date(S.salvoEm);
    const mesmoDia = q.toDateString() === new Date().toDateString();
    const hora = `${String(q.getHours()).padStart(2, '0')}h${String(q.getMinutes()).padStart(2, '0')}`;
    return mesmoDia ? `salvo às ${hora}` : `salvo em ${String(q.getDate()).padStart(2, '0')}/${String(q.getMonth() + 1).padStart(2, '0')} às ${hora}`;
  }
  // Acabou de gravar (salvando foi a zero): o "salvo agora" ganha um visto que se desenha.
  let salvandoAntes = 0;
  function pintarSub() {
    const sub = el('cabSub');
    if (sub && S.d) sub.innerHTML = `${S.linhas.length} empresas em ${S.grupos.length} setores <span>·</span> preços de ${dataBR(S.d.precosDe)} <span>·</span> ${textoDoSalvo()}`;
    const acabou = salvandoAntes > 0 && S.salvando === 0 && S.salvoEm && !publicada();
    salvandoAntes = S.salvando;
    if (acabou && sub) {
      sub.insertAdjacentHTML('beforeend', '<svg class="mo-visto" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>');
      movimento.vistoDesenhado(sub.lastElementChild);
    }
  }
  function terceiroCartao() {
    const m = mudancas();
    if (m.primeira) {
      const c = contagens();
      return `<div class="gui-rot">Primeira edição</div>
        <div class="gui-muda-n"><b>${S.log.length}</b><span>${S.log.length === 1 ? 'alteração' : 'alterações'} ${publicada() ? 'até a publicação' : 'no rascunho'}</span></div>
        <div class="gui-muda-l"><span><b>${c.def}</b> ${c.def === 1 ? 'recomendação definida' : 'recomendações definidas'}</span><span><b>${c.proprios}</b> ${c.proprios === 1 ? 'alvo próprio' : 'alvos próprios'}</span></div>`;
    }
    const sobem = m.sobe.length + m.nova.length;
    return `<div class="gui-rot">Desde ${esc(S.d.anterior.mes)}</div>
      <div class="gui-muda-n"><b>${m.total}</b><span>${publicada() ? 'mudanças na edição' : 'mudanças no rascunho'}</span></div>
      <div class="gui-muda-l">${sobem ? `<span><b>${sobem}</b> elevadas ou novas</span>` : ''}${m.desce.length ? `<span><b>${m.desce.length}</b> rebaixadas</span>` : ''}${m.alvo.length ? `<span><b>${m.alvo.length}</b> alvos próprios</span>` : ''}${m.entra.length ? `<span><b>${m.entra.length}</b> entradas</span>` : ''}${m.sai.length ? `<span><b>${m.sai.length}</b> saídas</span>` : ''}</div>`;
  }
  function pintarTerceiroCartao() { const no = el('estado3'); if (no) no.innerHTML = terceiroCartao(); }
  function renderEstado() {
    const c = contagens();
    const tot = S.linhas.length;
    const leg = (k, cls, rot, n) => `<button type="button" data-frec="${k}" class="${S.rec === k ? 'gui-on' : ''}"><b>${n}</b><span><i class="gui-${cls}"></i>${rot}</span></button>`;
    const parte = (n, cor) => (n ? `<i class="gui-cor-${cor}" style="flex:${n}"></i>` : '');
    // A barra de distribuição cresce do zero na primeira pintura e, depois, da proporção anterior.
    const segAntes = [...el('estado').querySelectorAll('.gui-dist-barra > i')];
    const flexAntes = new Map(segAntes.map((x) => [x.className, getComputedStyle(x).flexGrow]));
    el('estado').innerHTML = `
    <div>
      <div class="gui-rot">Recomendações da edição <em><b>${c.def}</b> de ${tot} definidas · ${tot ? n0.format((c.def / tot) * 100) : 0}%</em></div>
      <div class="gui-dist-barra">${parte(c.COMPRA, 'compra')}${parte(c.NEUTRO, 'neutro')}${parte(c.VENDA, 'venda')}${parte(c.vazio, 'vazio')}</div>
      <div class="gui-dist-leg">${leg('COMPRA', 'cor-compra', 'Compra', c.COMPRA)}${leg('NEUTRO', 'cor-neutro', 'Neutro', c.NEUTRO)}${leg('VENDA', 'cor-venda', 'Venda', c.VENDA)}${leg('vazio', 'cor-vazio', 'A definir', c.vazio)}</div>
    </div>
    <div>
      <div class="gui-rot">Fila de revisão <em>${publicada() ? 'edição fechada' : `<a class="gui-link" role="button" tabindex="0" data-ir="revisar">Revisar agora ${ic('seta', 13)}</a>`}</em></div>
      <div class="gui-fila-res">
        <div class="gui-fila-n"><b>${c.fila}</b><span>empresas</span></div>
        <ul class="gui-motivos">${['rec', 'alto', 'antigo', 'acima'].map((k) => `<li data-motivo="${k}"><i class="${MOTIVO[k].c}"></i>${MOTIVO[k].r}<b>${c[k]}</b></li>`).join('')}</ul>
      </div>
    </div>
    <div id="gui-estado3">${terceiroCartao()}</div>`;
    const segs = [...el('estado').querySelectorAll('.gui-dist-barra > i')];
    movimento.crescerFlex(segs, segAntes.length ? segs.map((x) => flexAntes.get(x.className) ?? 0) : null);
    el('ctFila').textContent = filaToda().length;
    el('ctAlt').textContent = S.log.length;
    pintarSub();
    el('segRec').innerHTML = [['todas', 'Todas'], ['COMPRA', 'Compra'], ['NEUTRO', 'Neutro'], ['VENDA', 'Venda'], ['vazio', 'A definir']].map(([k, r]) => `<button type="button" data-frec="${k}" class="${S.rec === k ? 'gui-on' : ''}">${r}</button>`).join('');
  }
  function atualizar() {
    if (!vivo || !S.d) return;
    renderEstado();
    renderTabela();
    if (S.gaveta) renderGaveta();
    if (S.aba === 'revisar') renderFila();
    if (S.aba === 'alteracoes') renderAlteracoes();
    if (S.aba === 'pdf') renderPdf();
  }

  // ---------------------------------------------------------------- gaveta

  function vizFaixa(r, prop = temProprio(r) ? r.alvoProprio.v : null, rotulo = temProprio(r) ? rotuloNaFaixa(fonteDe(r)) : 'Alvo próprio') {
    const p = r.p;
    const cons = r.a;
    const eff = prop ?? cons;
    if (!ok(p) || !ok(eff)) return '';
    const max = Math.max(p, cons || 0, prop || 0) * 1.08;
    const fr = (v) => v / max;
    const pc = (v) => `${(fr(v) * 100).toFixed(2)}%`;
    const lado = (v) => (fr(v) < 0.5 ? 'gui-d' : 'gui-e');
    const dir = eff >= p ? 1 : -1;
    let consPos = `gui-baixo ${lado(cons)}`;
    if (prop != null) consPos = Math.abs(cons - p) / max > 0.3 ? `gui-cima ${lado(cons)}` : `gui-baixo ${prop < cons ? 'gui-d' : 'gui-e'}`;
    return `<div class="gui-rv"><i class="gui-rv-t"></i><i class="gui-rv-seg ${dir > 0 ? 'gui-pos' : 'gui-neg'}" style="left:${pc(Math.min(p, eff))};width:${((Math.abs(eff - p) / max) * 100).toFixed(2)}%"></i>
      ${ok(cons) ? `<span class="gui-rv-m gui-rv-cons ${consPos}${prop != null ? ' gui-apagado' : ''}" style="left:${pc(cons)}"><em>Mediana<b>R$ ${fPreco(cons)}</b></em></span>` : ''}
      ${prop != null ? `<span class="gui-rv-m gui-rv-prop gui-baixo ${lado(prop)}" style="left:${pc(prop)}"><em>${esc(rotulo)}<b>R$ ${fPreco(prop)}</b></em></span>` : ''}
      <span class="gui-rv-m gui-rv-preco gui-cima ${lado(p)}" style="left:${pc(p)}"><em>Preço<b>R$ ${fPreco(p)}</b></em></span></div>`;
  }
  function motivosHtml(r, f) {
    const up = potencialDe(r);
    const d = dias(r);
    const t = [];
    if (f.includes('alto')) t.push(`<div><i class="gui-m-alto"></i><span><b>Potencial de ${fPct(up)}.</b> O alvo de consenso de R$ ${fPreco(r.a)} vem de ${r.nc} casas, a mais recente de ${dataBR(r.ult)}, há ${d} dias. Acima de 80% costuma ser alvo defasado.</span></div>`);
    if (f.includes('acima')) t.push(`<div><i class="gui-m-acima"></i><span><b>Preço acima do alvo.</b> O papel fechou a R$ ${fPreco(r.p)} e o consenso é R$ ${fPreco(r.a)}, o que implica ${fPct(up)}.</span></div>`);
    if (f.includes('antigo')) t.push(`<div><i class="gui-m-antigo"></i><span><b>Alvo com ${d} dias.</b> Nenhuma das ${r.nc} casas publicou desde ${dataBR(r.ult)}.</span></div>`);
    if (f.includes('rec')) t.push('<div><i class="gui-m-rec"></i><span><b>Sem recomendação.</b> Sai com traço no PDF até alguém definir.</span></div>');
    return t.join('');
  }

  // O registro guarda o valor cru; o texto é montado aqui.
  const rotuloDoCampo = (campo) => (campo === 'rec' ? 'Recomendação' : campo === 'alvo' ? 'Preço-alvo' : campo === 'nota' ? 'Nota interna' : campo === 'conf' ? 'Conferência'
    : campo.startsWith('manual.') ? (INDS.find((x) => x[0] === campo.slice(7))?.[1] || campo.slice(7)) : campo);
  function dePara(x) {
    if (x.campo === 'rec') { const n = (v) => (v && REC[v] ? REC[v].r : 'a definir'); return [n(x.de), n(x.para)]; }
    if (x.campo === 'alvo') { const n = (v, f) => (v != null ? `R$ ${fPreco(v)}, ${rotuloDeFonte(f)}` : `mediana R$ ${fPreco(x.cons)}`); return [n(x.de, x.fonteDe), n(x.para, x.fonte)]; }
    if (x.campo === 'nota') return ['', String(x.para || '')];
    if (x.campo === 'conf') return ['', x.para ? 'conferida nesta edição' : 'conferência desfeita'];
    if (x.campo.startsWith('manual.')) { const d = COLS[x.campo.slice(7)]; const f = (v) => (d ? d.f(v) : String(v)); const n = (v) => (v != null ? `digitado ${f(v)}` : `automático ${f(x.auto)}`); return [n(x.de), n(x.para)]; }
    return [String(x.de ?? ''), String(x.para ?? '')];
  }
  const linhaLog = (x) => { const [de, para] = dePara(x); return `<span class="gui-de-para">${de ? `${esc(de)} → ` : ''}<b>${esc(para)}</b></span>`; };
  const dp = (n) => String(n).padStart(2, '0');
  const diaLocal = (iso) => { const q = new Date(iso); return `${q.getFullYear()}-${dp(q.getMonth() + 1)}-${dp(q.getDate())}`; };
  const horaLocal = (iso) => { const q = new Date(iso); return `${dp(q.getHours())}:${dp(q.getMinutes())}`; };
  const quandoBR = (iso) => `${dataBR(diaLocal(iso))} às ${horaLocal(iso).replace(':', 'h')}`;
  const nomeDeQuem = (por) => String(por || 'preview').split('@')[0];
  function historicoHtml(t) {
    const h = S.log.filter((x) => x.p === t);
    return h.length ? `<ul class="gui-hist">${h.map((x) => `<li><div class="gui-m"><b>${esc(rotuloDoCampo(x.campo))}</b> · ${linhaLog(x)}</div><div class="gui-q">${esc(nomeDeQuem(x.por))}, ${quandoBR(x.em)}</div></li>`).join('')}</ul>`
      : `<div class="gui-dica" style="margin:0">Nenhuma alteração registrada ${publicada() ? 'nesta edição' : 'neste rascunho'}.</div>`;
  }

  // ------------------------------------------------------- alvos das casas

  /*
   * O alvo de cada casa (12 meses) vem de ?acao=guia-casas, pedido quando a
   * empresa abre na fila ou na ficha e guardado enquanto a tela vive. Só alvo
   * em real e dentro da escala se escolhe; o resto aparece marcado.
   *
   * A escolha é { tipo, casa, dt, v }: `v` só existe quando a escolha já está
   * gravada (ou é uma linha da tabela), e aí vale o número gravado mesmo que a
   * casa tenha revisado depois. Escolha nova de média ou mais recente usa o
   * número de agora. "Mediana" sem `v` é seguir o consenso: nada fica gravado.
   */
  function casasDe(t) {
    if (S.casas[t]) return S.casas[t];
    S.casas[t] = { carregando: true };
    pedir(`${API}${L.api}-casas&ticker=${encodeURIComponent(t)}`)
      .then((d) => { S.casas[t] = { d }; })
      .catch((erro) => { S.casas[t] = { erro: erro.message }; })
      .finally(() => { if (vivo) aoChegarCasas(t); });
    return S.casas[t];
  }
  const dadosDasCasas = (t) => S.casas[t]?.d || null;
  const casasTxt = (n) => `${n} ${n === 1 ? 'casa' : 'casas'}`;
  const diaMes = (iso) => dataBR(iso).slice(0, 5);
  const rotuloNaFaixa = (f) => (!f || f.tipo === 'proprio' ? 'Alvo próprio' : rotuloDeFonte(f));

  function escolhaDe(r) {
    if (!temProprio(r)) return { tipo: 'mediana' };
    return { ...fonteDe(r), v: r.alvoProprio.v };
  }
  function novaEscolha(tipo, dc) {
    if (tipo === 'recente') { const x = dc?.consenso?.recente; return x ? { tipo, casa: x.casa, dt: x.dt } : null; }
    if (tipo === 'media') return ok(dc?.consenso?.media) ? { tipo } : null;
    return { tipo };
  }
  /** O número que a escolha dá; null quando ainda não dá para saber. Digitado fica de fora (vem do campo). */
  function valorDaEscolha(r, e, dc) {
    if (ok(e.v)) return e.v;
    const c = dc?.consenso;
    if (e.tipo === 'mediana') return r.a;
    if (e.tipo === 'media') return c?.media ?? null;
    if (e.tipo === 'recente') return c?.recente?.alvo ?? null;
    return null;
  }
  /** O que vai para definirAlvo: { v, fonte } ou { erro }. */
  function alvoDaEscolha(r, e, texto, dc) {
    if (e.tipo === 'proprio') {
      const v = lerNumero(texto);
      return v > 0 ? { v, fonte: { tipo: 'proprio' } } : { erro: 'Digite o alvo próprio ou escolha outra origem.' };
    }
    if (e.tipo === 'mediana' && !ok(e.v)) return { v: null, fonte: null };
    const v = valorDaEscolha(r, e, dc);
    if (!ok(v)) return { erro: 'Os alvos das casas ainda não chegaram.' };
    // Média e mediana levam quantas casas e a última revisão, como o servidor grava depois de conferir.
    const c = dc?.consenso;
    const conta = ['media', 'mediana'].includes(e.tipo) && !ok(e.v) && c ? { n: c.comAlvo, dt: c.ultima } : { n: e.n, dt: e.dt };
    return { v, fonte: fonteLimpa({ tipo: e.tipo, casa: e.casa, ...conta }) };
  }
  const emUso = (e, x) => ['casa', 'recente'].includes(e.tipo) && e.casa === x.casa && (!e.dt || e.dt === x.dt);

  /*
   * As opções de alvo. `onde` é o prefixo dos atributos e ids: 'rf' na fila
   * (a escolha é rascunho até salvar) e 'gv' na ficha (o clique já grava).
   */
  function opcoesDoAlvo(r, e, texto, dc, onde) {
    const c = dc?.consenso;
    const at = (tipo) => e.tipo === tipo;
    const op = (tipo, titulo, sub, vl, desligada) => `<div class="gui-opc${at(tipo) ? ' gui-on' : ''}${desligada ? ' gui-desl' : ''}" data-${onde}="esc" data-tipo="${tipo}"${desligada ? ' aria-disabled="true"' : ''}><span class="gui-radio"></span><span class="gui-tx"><b>${titulo}</b><small>${sub}</small></span><span class="gui-vl">${vl}</span></div>`;
    const reais = (v) => (ok(v) ? `R$ ${fPreco(v)}` : T);
    const espera = S.casas[r.t]?.erro ? 'sem os alvos das casas' : 'carregando';
    const fixada = at('mediana') && ok(e.v);
    const med = op('mediana', fixada ? 'Mediana fixada' : 'Mediana', fixada ? esc(fontePorExtenso(e)) : `${casasTxt(r.nc)}, padrão`, reais(fixada ? e.v : r.a), !ok(r.a) && !fixada);
    const mediaGravada = at('media') && ok(e.v);
    const media = op('media', 'Média', mediaGravada ? `${e.n ? casasTxt(e.n) : 'das casas'}${e.dt ? ` até ${diaMes(e.dt)}` : ''}, gravada` : c ? `${casasTxt(c.comAlvo)} em reais` : espera,
      reais(mediaGravada ? e.v : c?.media), !mediaGravada && !ok(c?.media));
    let recente;
    if (at('recente') && ok(e.v)) recente = op('recente', 'Mais recente', `${esc(e.casa || '')}, ${diaMes(String(e.dt || ''))}`, reais(e.v));
    else if (c?.recente) recente = op('recente', 'Mais recente', `${esc(c.recente.casa)}, ${diaMes(c.recente.dt)}`, reais(c.recente.alvo));
    else recente = op('recente', 'Mais recente', c ? (c.empatadas.length ? `${esc(c.empatadas.join(' e '))} no mesmo dia: escolha na tabela` : 'nenhuma casa com alvo em reais') : espera, T, true);
    const proprio = `<div class="gui-opc${at('proprio') ? ' gui-on' : ''}" data-${onde}="esc" data-tipo="proprio"><span class="gui-radio"></span><span class="gui-tx"><b><i class="gui-dm"></i>Próprio</b><small>${onde === 'gv' ? 'digite e tecle Enter' : 'digitado pela casa'}</small></span><input class="gui-in-m${onde === 'gv' ? ' gui-so-editor' : ''}" id="gui-${onde}Alvo" inputmode="decimal" placeholder="R$ 0,00" value="${esc(texto)}" aria-label="Alvo próprio"></div>`;
    const casa = at('casa') ? `<div class="gui-opc gui-on gui-opc-casa" data-${onde}="esc" data-tipo="casa"><span class="gui-radio"></span><span class="gui-tx"><b>${esc(e.casa || 'Casa')}</b><small>${e.dt ? `relatório de ${dataBR(e.dt)}, ` : ''}escolhido na tabela das casas</small></span><span class="gui-vl">${reais(e.v)}</span></div>` : '';
    return `<div class="gui-opc2${onde === 'gv' ? ' gui-opc2-gv' : ''}">${med}${media}${recente}${proprio}${casa}</div>`;
  }

  /** Mínimo e máximo das casas, a mediana, o preço e o alvo escolhido numa régua só. */
  function faixaDasCasas(r, dc, escolhido, rotulo) {
    const c = dc?.consenso;
    if (!c || !ok(c.minimo)) return vizFaixa(r, escolhido, rotulo);
    const pts = [c.minimo, c.maximo, r.p, escolhido].filter(ok);
    let lo = Math.min(...pts);
    let hi = Math.max(...pts);
    const folga = (hi - lo) * 0.05 || hi * 0.05;
    lo -= folga; hi += folga;
    const pc = (v) => `${(((v - lo) / (hi - lo)) * 100).toFixed(2)}%`;
    const alvos = dc.casas.filter((x) => x.conta);
    return `<div class="gui-ca-faixa">
      <div class="gui-ca-trilho"><i class="gui-ca-banda" style="left:${pc(c.minimo)};width:${(((c.maximo - c.minimo) / (hi - lo)) * 100).toFixed(2)}%"></i>
        ${alvos.map((x) => `<i class="gui-ca-pt" style="left:${pc(x.alvo)}" title="${esc(x.casa)}: R$ ${fPreco(x.alvo)}"></i>`).join('')}
        ${ok(c.mediana) ? `<i class="gui-ca-med" style="left:${pc(c.mediana)}"></i>` : ''}
        ${ok(r.p) ? `<i class="gui-ca-preco" style="left:${pc(r.p)}"></i>` : ''}
        ${ok(escolhido) ? `<i class="gui-ca-esc" style="left:${pc(escolhido)}"></i>` : ''}</div>
      <div class="gui-ca-leg"><span><i class="gui-ca-k-preco"></i>Preço <b>R$ ${fPreco(r.p)}</b></span><span><i class="gui-ca-k-med"></i>Mediana <b>R$ ${fPreco(c.mediana)}</b></span>${ok(escolhido) ? `<span><i class="gui-ca-k-esc"></i>${esc(rotulo)} <b>R$ ${fPreco(escolhido)}</b></span>` : ''}<span class="gui-ca-leg-fx"><i class="gui-ca-k-banda"></i>Casas <b>R$ ${fPreco(c.minimo)}</b> a <b>R$ ${fPreco(c.maximo)}</b></span></div>
    </div>`;
  }

  const capitalizar = (s) => (s && s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s);
  function linhaDaCasa(x, e, onde) {
    const recK = x.rec ? String(x.rec).toUpperCase() : null;
    // Na célula vai a leitura comum (Compra, Neutro, Venda); a palavra da casa ("Outperform") fica na dica.
    const recTxt = recK && REC[recK] ? REC[recK].r : x.recBruta ? capitalizar(x.recBruta) : T;
    const recDica = x.recBruta ? `${capitalizar(x.recBruta)}, nas palavras da casa` : recTxt;
    let alvo = x.alvo == null ? T : x.moeda !== 'BRL' ? `${x.moeda === 'USD' ? 'US$' : esc(x.moeda)} ${fPreco(x.alvo)}` : fPreco(x.alvo);
    if (x.alvo != null && x.moeda !== 'BRL') alvo += '<em class="gui-ca-tag">ADR</em>';
    else if (x.fora) alvo += `<em class="gui-ca-tag" title="Alvo ${n0.format(x.fora.razao)} vezes o preço da data do relatório (R$ ${fPreco(x.fora.precoNaData)}): atribuição errada no acervo, fora da conta">escala</em>`;
    const velho = x.dias > LIMITES.diasAlvoAntigo;
    let acao;
    if (!x.conta) acao = `<span class="gui-ca-nao">${x.alvo == null ? 'sem alvo' : x.moeda !== 'BRL' ? 'em dólar' : 'fora de escala'}</span>`;
    else if (emUso(e, x)) acao = `<span class="gui-ca-uso">${ic('ok', 13, 2.2)}Em uso</span>`;
    else acao = `<button type="button" class="gui-bt gui-p gui-so-editor" data-${onde}="casa" data-casa="${esc(x.casa)}" data-dt="${x.dt}" data-v="${x.alvo}">Usar este alvo</button>`;
    return `<div class="gui-ca-l${x.conta ? '' : ' gui-ca-fora'}${emUso(e, x) ? ' gui-on' : ''}">
      <span class="gui-ca-casa"><span class="gui-ca-nome"><b>${esc(x.casa)}</b>${x.chave ? `<button type="button" class="gui-ca-doc" data-${onde}="doc" data-chave="${esc(x.chave)}" title="Abrir o relatório de ${esc(x.casa)} de ${dataBR(x.dt)}" aria-label="Abrir o relatório">${ic('doc', 13, 1.8)}</button>` : ''}</span>
        <span class="gui-ca-rec" title="${esc(recDica)}">${recK && REC[recK] ? `<i class="gui-cor-${REC[recK].c}"></i>` : ''}<span>${esc(recTxt)}</span></span></span>
      <span class="gui-num">${alvo}</span>
      <span class="gui-num ${x.pot == null ? 'gui-apag' : x.pot < 0 ? 'gui-neg' : 'gui-pos'}">${fPct(x.pot)}</span>
      <span class="gui-ca-dt"><b>${dataBR(x.dt)}</b><small class="${velho ? 'gui-velho' : ''}">há ${x.dias} ${x.dias === 1 ? 'dia' : 'dias'}</small></span>
      <span class="gui-ca-acao">${acao}</span></div>`;
  }
  /** A tabela "Alvos das casas", com os avisos de quando o acervo e a tabela do guia não falam da mesma coisa. */
  function casasHtml(r, e, onde) {
    const q = S.casas[r.t];
    if (!q || q.carregando) return '<div class="gui-dica" style="margin:0">Carregando os alvos das casas…</div>';
    if (q.erro) return `<div class="gui-dica" style="margin:0">Os alvos das casas não carregaram: ${esc(q.erro)}. <a role="button" tabindex="0" data-${onde}="casas-de-novo">Tentar de novo</a></div>`;
    const dc = q.d;
    if (!dc.casas.length) return '<div class="gui-dica" style="margin:0">Nenhuma casa publicou sobre a empresa nos últimos 12 meses.</div>';
    const c = dc.consenso;
    const avisos = [];
    if (dc.principal && dc.principal !== r.t) avisos.push(`As casas cobrem a ${esc(dc.principal)}; o alvo vale para a empresa.`);
    const tab = dc.consensoDaTabela || {};
    if (ok(c.mediana) && ok(tab.a) && Math.abs(c.mediana - tab.a) >= 0.005) avisos.push(`No acervo de hoje a mediana é R$ ${fPreco(c.mediana)} (${casasTxt(c.comAlvo)}); a tabela do guia usa R$ ${fPreco(tab.a)} até a base da noite.`);
    if (c.emOutraMoeda) avisos.push(`${casasTxt(c.emOutraMoeda)} com alvo em dólar (ADR): fica na lista e fora da conta.`);
    if (c.foraDeEscala) avisos.push(`${casasTxt(c.foraDeEscala)} com alvo fora da escala do papel, provável relatório de outra empresa: fora da conta.`);
    return `<div class="gui-ca-tb">
      <div class="gui-ca-l gui-ca-cab"><span>Casa e recomendação</span><span class="gui-num">Alvo</span><span class="gui-num" title="Alvo da casa sobre o fechamento">Potencial</span><span>Revisado em</span><span></span></div>
      ${dc.casas.map((x) => linhaDaCasa(x, e, onde)).join('')}</div>
      ${avisos.length ? `<div class="gui-dica">${avisos.join(' ')}</div>` : ''}`;
  }
  const subDasCasas = (t) => {
    const dc = dadosDasCasas(t);
    if (!dc) return '12 meses';
    return `${dc.consenso.comAlvo} de ${casasTxt(dc.consenso.casas)} com alvo em reais, 12 meses`;
  };

  /** Chegaram os alvos de `t`: repinta só os blocos que dependem deles, sem tirar o cursor do campo. */
  function repor(no, html) {
    if (!no) return;
    const ativo = document.activeElement;
    const id = ativo && no.contains(ativo) ? ativo.id : null;
    const pos = id ? ativo.selectionStart : null;
    no.innerHTML = html;
    if (id) { const x = document.getElementById(id); if (x) { x.focus(); try { x.setSelectionRange(pos, pos); } catch { /* campo sem cursor */ } } }
  }
  function aoChegarCasas(t) {
    if (S.aba === 'revisar' && S.foco === t && S.rv?.t === t) pintarAlvoDoFoco();
    if (S.gaveta === t) pintarAlvoDaGaveta();
  }

  function renderGaveta() {
    const t = S.gaveta;
    gaveta.classList.toggle('gui-on', !!t);
    veu.classList.toggle('gui-on', !!t || !!S.modal);
    if (!t) return;
    const r = S.por[t];
    const up = potencialDe(r);
    const f = flags(r);
    const prop = temProprio(r);
    const d = dias(r);
    const rola = gaveta.querySelector('.gui-gv-corpo')?.scrollTop || 0;
    gaveta.innerHTML = `
    <header class="gui-gv-topo">
      <div class="gui-gv-l1"><b>${t}</b><span>${esc(r.nome)}</span>
        <div class="gui-gv-nav"><button type="button" data-gv="ant" title="Anterior">${ic('esquerda', 16)}</button><button type="button" data-gv="prox" title="Próxima">${ic('direita', 16)}</button><button type="button" data-gv="fechar" title="Fechar (Esc)">${ic('x', 16)}</button></div></div>
      <div class="gui-gv-sub">${esc(L.subGaveta(r))}</div>
    </header>
    <div class="gui-gv-corpo">
      <section class="gui-gv-s">
        <div class="gui-trio">
          <div><small>Preço</small><b>R$ ${fPreco(r.p)}</b><em>fechamento de ${dataBR(r.dp || S.d.precosDe).slice(0, 5)}</em></div>
          <div><small>Preço-alvo</small><b>${prop ? '<i class="gui-dm" style="display:inline-block;vertical-align:3px;margin-right:6px"></i>' : ''}R$ ${fPreco(alvoDe(r))}</b><em title="${esc(prop ? fontePorExtenso(fonteDe(r)) : '')}">${esc(prop ? rotuloDaFonte(r) : `mediana de ${casasTxt(r.nc)}`)}</em></div>
          <div><small>Potencial</small><b class="${up < 0 ? 'gui-neg' : 'gui-pos'}">${fPct(up)}</b><em>sobre o fechamento</em></div>
        </div>
        <div id="gui-gvViz">${vizDaGaveta(r)}</div>
        ${f.length ? `<div class="gui-pend-cx">${motivosHtml(r, f)}</div>` : ''}
      </section>
      <section class="gui-gv-s">
        <div class="gui-t3">Recomendação <small>definida pelo analista, sem regra automática</small></div>
        <div class="gui-rec3">${RECS.map((k) => `<button type="button" data-gv="rec" data-rec="${k}" class="gui-${REC[k].c}${r.rec === k ? ' gui-on' : ''}">${REC[k].r}</button>`).join('')}</div>
        ${r.rec ? '<div class="gui-dica gui-so-editor"><a role="button" tabindex="0" data-gv="rec" data-rec="">Deixar a definir</a></div>' : ''}
      </section>
      <section class="gui-gv-s">
        <div class="gui-t3">Preço-alvo <small>${r.ult ? `último relatório em ${dataBR(r.ult)}, há ${d} dias` : 'nenhuma casa com alvo em reais: o alvo é o da equipe'}</small></div>
        <div id="gui-gvAlvoOpc">${opcoesDaGaveta(r)}</div>
      </section>
      ${publicada() ? '' : `<section class="gui-gv-s">
        <div class="gui-t3">Alvos das casas <small id="gui-gvCasasSub">${subDasCasas(t)}</small></div>
        <div id="gui-gvCasas">${casasHtml(r, escolhaDe(r), 'gv')}</div>
      </section>`}
      <section class="gui-gv-s">
        <div class="gui-t3">Indicadores <small>automáticos do Prisma, base de ${dataBR(S.d.precosDe)}</small></div>
        <div class="gui-inds">${INDS.map(([c, rot, origem]) => {
          const man = r.manual && c in r.manual;
          const v = valorDe(r, c);
          const dd = COLS[c];
          let cls = '';
          if (ok(v) && dd.cor) cls = v < 0 ? 'gui-neg' : 'gui-pos'; else if (ok(v) && dd.sinal && v < 0) cls = 'gui-neg';
          // Só sobrepõe quem o livro deixa (o Guia de BDRs não deixa nenhum); o digitado antigo ainda volta ao automático.
          const botao = man ? `<button type="button" class="gui-vt gui-so-editor" data-gv="ind-auto" title="Voltar ao automático">${ic('voltar', 13)}</button>`
            : L.campos.includes(c) ? `<button type="button" class="gui-lp gui-so-editor" data-gv="ind-ed" title="Sobrepor o valor automático">${ic('lapis', 13)}</button>` : '';
          return `<div class="gui-ind" data-campo="${c}" title="${man ? `Valor digitado. Automático: ${dd.f(r[c])}` : `Automático: ${origem}`}"><span class="gui-r">${rot}</span><span class="gui-v ${cls}">${man ? '<i class="gui-dm"></i>' : ''}${dd.f(v)}</span>${botao}</div>`;
        }).join('')}</div>
        ${L.campos.length ? '<div class="gui-dica">Passe o mouse num indicador para sobrepor. Valor digitado fica marcado com <i class="gui-dm" style="display:inline-block;margin:0 2px"></i> e volta ao automático com um clique.</div>' : '<div class="gui-dica">Preço e desempenho em reais, com o câmbio dentro. Valor de mercado e múltiplos da companhia lá fora: balanço da SEC (Inter, Aura e JBS pela CVM) com o preço do BDR e a paridade; o P/L 12m à frente é o consenso Zacks publicado pela Nasdaq.</div>'}
      </section>
      <section class="gui-gv-s">
        <div class="gui-t3">Nota interna <small>não sai no PDF</small></div>
        <textarea class="gui-nota" id="gui-gvNota" placeholder="O que justifica a recomendação, o que revisar no próximo mês" ${podeEditar() ? '' : 'readonly'}>${esc(r.nota || '')}</textarea>
      </section>
      <section class="gui-gv-s">
        <div class="gui-t3">Histórico</div>
        <div id="gui-gvHist">${historicoHtml(t)}</div>
      </section>
    </div>
    <footer class="gui-gv-pe">
      <label class="gui-chk gui-so-editor"><input type="checkbox" id="gui-gvConf" ${r.conf ? 'checked' : ''}> Conferida nesta edição</label>
      <span style="flex:1"></span>
      <a class="gui-link" href="#/ativo/${encodeURIComponent(t)}">Página da empresa ${ic('fora', 13)}</a>
    </footer>`;
    gaveta.querySelector('.gui-gv-corpo').scrollTop = rola;
    if (!publicada()) casasDe(t);
  }
  /** Com os alvos das casas na mão, a régua mostra a faixa delas; antes disso (e em edição publicada), a régua de sempre. */
  const vizDaGaveta = (r) => (publicada() || !dadosDasCasas(r.t) ? vizFaixa(r) : faixaDasCasas(r, dadosDasCasas(r.t), temProprio(r) ? r.alvoProprio.v : null, rotuloNaFaixa(fonteDe(r))));
  /** Na ficha a escolha é a gravada: cada clique já vai para o rascunho. */
  function opcoesDaGaveta(r) {
    const e = escolhaDe(r);
    return opcoesDoAlvo(r, e, e.tipo === 'proprio' ? fPreco(r.alvoProprio.v) : '', dadosDasCasas(r.t), 'gv');
  }
  function pintarAlvoDaGaveta() {
    const r = S.por[S.gaveta];
    if (!r || publicada()) return;
    const viz = el('gvViz'); if (viz) viz.innerHTML = vizDaGaveta(r);
    repor(el('gvAlvoOpc'), opcoesDaGaveta(r));
    repor(el('gvCasas'), casasHtml(r, escolhaDe(r), 'gv'));
    const sub = el('gvCasasSub'); if (sub) sub.textContent = subDasCasas(r.t);
  }
  const marcarLinhaAtiva = () => {
    for (const x of raiz.querySelectorAll('.gui-ln.gui-ativa')) x.classList.remove('gui-ativa');
    if (S.gaveta) raiz.querySelector(`.gui-ln[data-t="${S.gaveta}"]`)?.classList.add('gui-ativa');
  };
  /*
   * A nota só dispara `change` quando o campo perde o foco, e fechar a gaveta
   * com Esc ou pular para a empresa seguinte não tira o foco antes de o campo
   * sumir: sem colher aqui, o que foi digitado se perdia calado.
   */
  function colherNota() {
    const campo = el('gvNota');
    if (campo && S.gaveta && S.por[S.gaveta] && podeEditar()) definirNota(S.gaveta, campo.value);
  }
  function abrirGaveta(t) { if (!S.por[t]) return; colherNota(); S.gaveta = t; renderGaveta(); marcarLinhaAtiva(); }
  function fecharGaveta() { colherNota(); S.gaveta = null; renderGaveta(); marcarLinhaAtiva(); }
  function vizinha(d) {
    const vis = [...raiz.querySelectorAll('#gui-tb .gui-ln')].map((x) => x.dataset.t);
    const lista = vis.length ? vis : todas().map((r) => r.t);
    const i = lista.indexOf(S.gaveta);
    const n = lista[(i + d + lista.length) % lista.length];
    abrirGaveta(n);
    raiz.querySelector(`.gui-ln[data-t="${n}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  ouvir(gaveta, 'click', (ev) => {
    const a = ev.target.closest('[data-gv]');
    if (!a) return;
    const k = a.dataset.gv;
    const t = S.gaveta;
    if (k === 'fechar') return fecharGaveta();
    if (k === 'ant') return vizinha(-1);
    if (k === 'prox') return vizinha(1);
    if (k === 'doc') { abrirRelatorio(a.dataset.chave).catch((erro) => toast(esc(erro.message))); return undefined; }
    if (k === 'casas-de-novo') { delete S.casas[t]; casasDe(t); return pintarAlvoDaGaveta(); }
    if (!podeEditar()) return undefined;
    if (k === 'rec') { definirRec(t, a.dataset.rec); return atualizar(); }
    if (k === 'esc') {
      const tipo = a.dataset.tipo;
      if (tipo === 'proprio') { if (ev.target.id !== 'gui-gvAlvo') el('gvAlvo')?.focus(); return undefined; }
      if (tipo === 'casa' || a.getAttribute('aria-disabled') === 'true') return undefined;
      const r = S.por[t];
      const dc = dadosDasCasas(t);
      const e = novaEscolha(tipo, dc);
      const alvo = e ? alvoDaEscolha(r, e, '', dc) : { erro: 'Essa origem não tem alvo para esta empresa.' };
      if (alvo.erro) { toast(esc(alvo.erro)); return undefined; }
      if (definirAlvo(t, alvo.v, false, null, alvo.fonte)) atualizar();
      return undefined;
    }
    if (k === 'casa') { if (definirAlvo(t, Number(a.dataset.v), false, null, { tipo: 'casa', casa: a.dataset.casa, dt: a.dataset.dt })) atualizar(); return undefined; }
    if (k === 'ind-auto') { definirManual(t, a.closest('.gui-ind').dataset.campo, null); return atualizar(); }
    if (k === 'ind-ed') {
      const linha = a.closest('.gui-ind');
      const c = linha.dataset.campo;
      const d = INDS.find((x) => x[0] === c);
      const v = valorDe(S.por[t], c);
      linha.querySelector('.gui-v').outerHTML = `<span class="gui-v"><input inputmode="decimal" value="${ok(v) ? casas(d[5]).format(v / d[4]) : ''}" aria-label="${esc(d[1])}"><span class="gui-un">${d[3]}</span></span>`;
      a.remove();
      const campo = linha.querySelector('input');
      campo.focus();
      campo.select();
      let feito = false;
      campo.addEventListener('keydown', (e2) => {
        e2.stopPropagation();
        if (e2.key === 'Escape') { feito = true; renderGaveta(); }
        if (e2.key === 'Enter') {
          feito = true;
          const n = lerNumero(campo.value);
          if (n == null) return renderGaveta();
          definirManual(t, c, n * d[4]);
          atualizar();
        }
        return undefined;
      });
      campo.addEventListener('blur', () => setTimeout(() => { if (!feito && vivo) renderGaveta(); }, 0));
    }
    return undefined;
  });
  ouvir(gaveta, 'keydown', (ev) => {
    if (ev.target.id === 'gui-gvAlvo') {
      ev.stopPropagation();
      if (ev.key === 'Enter') {
        const txt = ev.target.value.trim();
        const v = lerNumero(txt);
        if (txt === '') definirAlvo(S.gaveta, null); else if (v > 0) definirAlvo(S.gaveta, v, false, null, { tipo: 'proprio' }); else { toast('Valor inválido. Use o formato 48,00.'); return; }
        atualizar();
      }
      if (ev.key === 'Escape') ev.target.blur();
    }
    if (ev.target.id === 'gui-gvNota') ev.stopPropagation();
  });
  ouvir(gaveta, 'change', (ev) => {
    const t = S.gaveta;
    if (!podeEditar()) return;
    if (ev.target.id === 'gui-gvConf') { definirConf(t, ev.target.checked); atualizar(); }
    if (ev.target.id === 'gui-gvNota') { if (definirNota(t, ev.target.value)) atualizar(); }
  });
  ouvir(veu, 'click', () => { if (S.modal) fecharModal(); else fecharGaveta(); });

  // ------------------------------------------------------------ abas e rota

  const prefixoDoHash = () => (publicada() ? `edicao/${S.d.edicao.id}/` : '');
  function marcarHash(sub) {
    const caminho = `${prefixoDoHash()}${sub || ''}`.replace(/\/$/, '');
    try { history.replaceState(null, '', `#/${L.rota}${caminho ? `/${caminho}` : ''}`); } catch { /* sem histórico */ }
  }
  function rolarAte(no, folga = 0) {
    if (!no || !rolagem) return;
    const antes = rolagem.style.scrollBehavior;
    rolagem.style.scrollBehavior = 'auto';
    rolagem.scrollTop += no.getBoundingClientRect().top - rolagem.getBoundingClientRect().top - folga;
    rolagem.style.scrollBehavior = antes;
  }
  function irAba(a, { rolar = true } = {}) {
    if (a === 'revisar' && publicada()) a = 'cobertura';
    S.aba = a;
    for (const b of raiz.querySelectorAll('#gui-abas button')) b.classList.toggle('gui-on', b.dataset.aba === a);
    for (const p of raiz.querySelectorAll('.gui-painel')) p.classList.toggle('gui-on', p.id === `gui-p-${a}`);
    if (a === 'revisar') renderFila();
    if (a === 'alteracoes') renderAlteracoes();
    if (a === 'pdf') renderPdf();
    if (rolar && rolagem) rolagem.scrollTop = 0;
  }
  const sincPreset = () => { for (const b of raiz.querySelectorAll('#gui-segCols button')) b.classList.toggle('gui-on', b.dataset.preset === S.preset); };

  /** Estado pedido pelo endereço, depois de `edicao/AAAA-MM/` já ter sido tirado. */
  function aplicarRota(partes) {
    const [a, b] = partes;
    if (!a) return irAba('cobertura');
    if (a === 'gaveta' && b) { irAba('cobertura'); abrirGaveta(b.toUpperCase()); rolarAte(raiz.querySelector(`.gui-ln[data-t="${S.gaveta}"]`), 330); return undefined; }
    if (Object.hasOwn(PRESETS, a)) { S.preset = a; memoria.preset = a; sincPreset(); renderTabela(); irAba('cobertura'); rolarAte(el('tb'), 70); return undefined; }
    if (a === 'revisar') { if (b) S.foco = b.toUpperCase(); return irAba('revisar'); }
    if (a === 'alteracoes') return irAba('alteracoes');
    if (a === 'pdf' || a === 'imprimir') {
      irAba('pdf');
      const n = Number(b);
      if (a === 'pdf' && n) rolarAte(raiz.querySelectorAll('#gui-p-pdf .gui-pg-cx')[n - 1], 12);
      if (a === 'imprimir') prepararImpressao();
      return undefined;
    }
    irAba('cobertura');
    if (a === 'publicar') abrirPublicar();
    if (a === 'colar') abrirColar(true);
    if (a === 'edicoes') popEdicoes();
    if (a === 'papel') popPapel();
    if (a === 'rec' && b) { const ln = raiz.querySelector(`.gui-ln[data-t="${b.toUpperCase()}"]`); const bt = ln?.querySelector('[data-gui-acao="rec"]'); if (bt) { rolarAte(ln, 420); popRec(bt, ln.dataset.t); } }
    if (a === 'setor' && b) { const s = S.grupos.find((g) => norm(g.nome).startsWith(norm(b))); if (s) rolarAte(raiz.querySelector(`.gui-fx[data-fx="${CSS.escape(s.nome)}"]`), 40); }
    return undefined;
  }

  function popRec(ancora, t) {
    const at = S.por[t].rec;
    abrirPop(ancora, `<div class="gui-pop-t">${t} · recomendação</div>${RECS.map((k) => `<button type="button" data-rec="${k}" class="${at === k ? 'gui-at' : ''}"><span class="gui-chip gui-${REC[k].c}">${REC[k].r}</span><kbd>${REC[k].k}</kbd></button>`).join('')}<hr><button type="button" data-rec=""><span style="color:var(--txt-2)">Deixar a definir</span><kbd>⌫</kbd></button>`,
      (b) => { definirRec(t, b.dataset.rec); fecharPop(); atualizar(); }, { t, tipo: 'rec' });
  }
  function editarAlvo(botao, t) {
    if (!podeEditar()) return;
    const r = S.por[t];
    const campo = document.createElement('input');
    campo.className = 'gui-in-alvo';
    campo.inputMode = 'decimal';
    campo.value = fPreco(alvoDe(r));
    campo.setAttribute('aria-label', `Preço-alvo de ${t}`);
    botao.replaceWith(campo);
    campo.focus();
    campo.select();
    let feito = false;
    const fim = (salvar) => {
      if (feito) return;
      feito = true;
      if (salvar) {
        const txt = campo.value.trim();
        const v = lerNumero(txt);
        if (txt === '') definirAlvo(t, null); else if (v != null && v > 0) definirAlvo(t, v); else toast('Valor inválido. Use o formato 48,00.');
      }
      atualizar();
    };
    campo.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); fim(true); } if (ev.key === 'Escape') fim(false); });
    campo.addEventListener('blur', () => fim(false));
    campo.addEventListener('click', (ev) => ev.stopPropagation());
  }

  function popEdicoes() {
    const lista = [...(S.d.edicoes || [])].reverse();
    const idAtual = publicada() ? S.d.edicao.id : null;
    // Vendo uma edição publicada, o mês do rascunho não vem na resposta: basta dizer que ele existe.
    const linhaDoRascunho = `<button type="button" class="gui-it2${idAtual ? '' : ' gui-at'}" data-ed=""><i class="gui-pt gui-rasc"></i><span><b>${publicada() ? 'Rascunho' : esc(S.d.edicao.mes)}</b><small>${publicada() ? 'Segue vivo para a próxima edição' : `Rascunho, ${textoDoSalvo()}`}</small></span>${idAtual ? '' : `<span class="gui-mk">${ic('ok', 15)}</span>`}</button>`;
    const no = abrirPop(el('btEdicao'), `<div class="gui-pop-t">Edições</div>${veRascunho() ? linhaDoRascunho : ''}
      ${lista.map((e) => `<button type="button" class="gui-it2${idAtual === e.id ? ' gui-at' : ''}" data-ed="${e.id}"><i class="gui-pt"></i><span><b>${esc(e.mes)}</b><small>Publicada em ${dataBR(String(e.publicadaEm || '').slice(0, 10))}, imutável</small></span>${idAtual === e.id ? `<span class="gui-mk">${ic('ok', 15)}</span>` : ic('cadeado', 14)}</button>`).join('')}
      ${lista.length ? '' : '<div class="gui-pop-t" style="text-transform:none;letter-spacing:0;font-weight:400">Nenhuma edição publicada ainda.</div>'}
      <hr><button type="button" data-ed="comp"><span style="color:var(--txt-2)">Ver mudanças desde a edição anterior</span></button>`,
      (b) => { fecharPop(); if (b.dataset.ed === 'comp') { irAba('alteracoes'); marcarHash('alteracoes'); return; } trocarEdicao(b.dataset.ed || null); }, { tipo: 'ed' });
    no.style.minWidth = '290px';
  }
  function popPapel() {
    const real = S.d.papel;
    const opcoes = Object.entries(PAPEIS).filter(([k]) => NIVEL_DO_PAPEL[k] <= NIVEL_DO_PAPEL[real]);
    const no = abrirPop(el('btPapel'), `<div class="gui-pop-t">Ver a tela como</div>${opcoes.map(([k, p]) => `<button type="button" class="gui-it2${papel() === k ? ' gui-at' : ''}" data-papel="${k}"><span><b>${p.r}</b><small>${p.d}</small></span>${papel() === k ? `<span class="gui-mk">${ic('ok', 15)}</span>` : ''}</button>`).join('')}`,
      (b) => { S.papelVisto = b.dataset.papel; fecharPop(); pintarPapel(); atualizar(); }, { direita: true, tipo: 'papel' });
    no.style.minWidth = '300px';
  }
  function pintarPapel() {
    document.documentElement.dataset.guiPapel = podeEditar() ? papel() : 'leitor';
    const nome = el('papelNome'); if (nome) nome.textContent = PAPEIS[papel()].r;
  }

  async function trocarEdicao(id) {
    fecharGaveta();
    try {
      if (!(await carregar(id))) return;
    } catch (erro) { toast(`Não abriu: ${esc(erro.message)}`); return; }
    S.foco = null; S.rv = null; S.filtroFila = 'todas';
    desenharCasca();
    irAba(S.aba === 'revisar' && publicada() ? 'cobertura' : S.aba);
    marcarHash(S.aba === 'cobertura' ? '' : S.aba);
    pintarMenu();
  }

  // -------------------------------------------------------- fila de revisão

  const listaFila = () => { const t = filaToda(); return S.filtroFila === 'todas' ? t : t.filter((x) => x.f.includes(S.filtroFila)); };
  function rascunhoFoco() {
    const t = S.foco;
    if (!t) { S.rv = null; return; }
    if (S.rv?.t !== t) {
      const r = S.por[t];
      const e = escolhaDe(r);
      S.rv = { t, rec: r.rec || null, esc: e, texto: e.tipo === 'proprio' ? fPreco(r.alvoProprio.v) : '', nota: r.nota || '' };
    }
  }
  /** O alvo que o rascunho da fila escolheu, com o rótulo da origem; v null quando segue a mediana. */
  function alvoDoRascunho() {
    const d = S.rv;
    if (!d) return { v: null };
    const a = alvoDaEscolha(S.por[d.t], d.esc, d.texto, dadosDasCasas(d.t));
    if (a.erro || a.v == null) return { v: null };
    return { v: a.v, rotulo: rotuloNaFaixa(a.fonte) };
  }
  const vizDoFoco = () => { const a = alvoDoRascunho(); return faixaDasCasas(S.por[S.foco], dadosDasCasas(S.foco), a.v, a.rotulo); };
  function pintarAlvoDoFoco() {
    const r = S.por[S.foco];
    if (!r || !S.rv) return;
    const dc = dadosDasCasas(r.t);
    repor(el('rfOpc'), opcoesDoAlvo(r, S.rv.esc, S.rv.texto, dc, 'rf'));
    const viz = el('rfViz'); if (viz) viz.innerHTML = vizDoFoco();
    repor(el('rfCasas'), casasHtml(r, S.rv.esc, 'rf'));
    const sub = el('rfCasasSub'); if (sub) sub.textContent = subDasCasas(r.t);
  }
  function metHtml(r) {
    return L.met.map(([c, rot]) => {
      const v = valorDe(r, c);
      const d = COLS[c];
      let cls = '';
      if (!ok(v)) cls = 'gui-apag'; else if (d.cor) cls = v < 0 ? 'gui-neg' : 'gui-pos'; else if (d.sinal && v < 0) cls = 'gui-neg';
      return `<div class="gui-rs-l" style="cursor:default"><span style="color:var(--txt-2)">${rot}</span><span class="gui-u ${cls}">${d.f(v)}</span></div>`;
    }).join('');
  }
  // Direção da troca de empresa na fila (1 avança, -1 volta), posta por quem moveu o foco.
  let dirFila = 0;
  function renderFila() {
    const pane = el('p-revisar');
    // O que estava na tela, para a troca andar (motion.js): empresa, recomendação e progresso.
    const focoAntes = pane.querySelector('.gui-rev-foco');
    const antes = {
      t: focoAntes?.dataset.moFoco || null,
      rec: focoAntes?.querySelector('.gui-rec3 .gui-on')?.dataset.rec || null,
      prog: pane.querySelector('.gui-prog i')?.style.width || null,
      copia: focoAntes ? focoAntes.cloneNode(true) : null,
      i: focoAntes ? listaFila().findIndex((x) => x.r.t === focoAntes.dataset.moFoco) : -1,
    };
    antes.copia?.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    const c = S.analista && !publicada() ? contar(doAnalista(S.linhas), hoje()) : contagens();
    const todos = filaToda();
    const lista = listaFila();
    const tot = doAnalista(S.linhas).length;
    if (!lista.some((x) => x.r.t === S.foco)) S.foco = lista[0]?.r.t || null;
    rascunhoFoco();
    if (S.foco && !publicada()) {
      casasDe(S.foco);
      const i = lista.findIndex((x) => x.r.t === S.foco);
      if (lista[i + 1]) casasDe(lista[i + 1].r.t);
    }
    const rolaL = pane.querySelector('.gui-rev-itens')?.scrollTop || 0;
    const topo = `<div class="gui-rev-topo"><div class="gui-rev-prog"><b>Fila de revisão</b><span>${tot - c.fila} de ${tot} conferidas${S.feitas ? `, ${S.feitas} nesta sessão` : ''}</span><div class="gui-prog"><i style="width:${tot ? (((tot - c.fila) / tot) * 100).toFixed(1) : 0}%"></i></div></div>
      <div class="gui-rev-at gui-so-editor"><kbd>C</kbd><kbd>N</kbd><kbd>V</kbd><span>recomendação</span><kbd>↵</kbd><span>salvar e seguir</span><kbd>→</kbd><span>pular</span></div></div>`;
    if (!todos.length) { pane.innerHTML = `${topo}<div class="gui-rev"><section class="gui-cartao gui-rev-vazia"><span class="gui-ico">${ic('ok', 22)}</span><b>Fila zerada</b>Todas as empresas têm recomendação e alvo conferido. A edição está pronta para publicar.</section></div>`; return; }
    const fch = (k, rot, n, cls) => `<button type="button" class="gui-fch${S.filtroFila === k ? ' gui-on' : ''}" data-ff="${k}">${cls ? `<i class="${cls}"></i>` : ''}${rot}<b>${n}</b></button>`;
    const itens = lista.map(({ r, f }) => {
      const up = potencialDe(r);
      const txt = f.map((k) => ({ rec: 'a definir', alto: 'potencial alto', antigo: `alvo de ${dias(r)} dias`, acima: 'preço acima do alvo' }[k])).join(', ');
      return `<button type="button" class="gui-rit${r.t === S.foco ? ' gui-on' : ''}" data-foco="${r.t}"><span class="gui-a"><div class="gui-l1"><b>${r.t}</b><span>${esc(r.nome)}</span></div><div class="gui-l2">${f.map((k) => `<i class="${MOTIVO[k].c}"></i>`).join('')}&nbsp;${txt}</div></span><span class="gui-u ${f.includes('alto') ? 'gui-sus' : up < 0 ? 'gui-neg' : 'gui-pos'}">${fPct(up)}</span></button>`;
    }).join('');
    let foco = '';
    if (S.foco) {
      const r = S.por[S.foco];
      const d = S.rv;
      const f = flags(r);
      const i = lista.findIndex((x) => x.r.t === S.foco);
      const g = S.grupos.find((x) => x.nome === r.faixa);
      foco = `<section class="gui-cartao gui-rev-foco" data-mo-foco="${r.t}">
        <div class="gui-rf-topo"><div><div class="gui-t2" role="heading" aria-level="2">${r.t}<span>${esc(r.nome)}</span></div><div class="gui-sub">${esc(L.subFila(r))}</div></div>
          <div class="gui-rf-pos">${i + 1} de ${lista.length}<button type="button" class="gui-bt-ic gui-p" data-rf="ant" title="Anterior">${ic('esquerda', 15)}</button><button type="button" class="gui-bt-ic gui-p" data-rf="prox" title="Próxima">${ic('direita', 15)}</button></div></div>
        <div class="gui-pend-cx">${motivosHtml(r, f)}</div>
        <div class="gui-rf-casas">
          <div class="gui-h-rot">Alvos das casas <small id="gui-rfCasasSub">${subDasCasas(r.t)}</small></div>
          <div id="gui-rfViz">${vizDoFoco()}</div>
          <div id="gui-rfCasas">${casasHtml(r, d.esc, 'rf')}</div>
        </div>
        <div class="gui-rf-dec">
          <div class="gui-h-rot">Recomendação</div>
          <div class="gui-rec3">${RECS.map((k) => `<button type="button" data-rf="rec" data-rec="${k}" class="gui-${REC[k].c}${d.rec === k ? ' gui-on' : ''}">${REC[k].r}<kbd>${REC[k].k}</kbd></button>`).join('')}</div>
          <div class="gui-h-rot" style="margin-top:16px">Preço-alvo <small>a escolha sai na tabela e no PDF com a origem</small></div>
          <div id="gui-rfOpc">${opcoesDoAlvo(r, d.esc, d.texto, dadosDasCasas(r.t), 'rf')}</div>
          <input class="gui-nota-l" id="gui-rfNota" placeholder="Nota interna, opcional. Não sai no PDF." value="${esc(d.nota)}">
        </div>
        <div class="gui-rf-acoes"><button type="button" class="gui-bt gui-fantasma" data-rf="pular">Pular <kbd>→</kbd></button><button type="button" class="gui-bt gui-fantasma" data-rf="ficha">Abrir ficha completa</button><span style="flex:1"></span><button type="button" class="gui-bt gui-prim gui-so-editor" data-rf="salvar">Salvar e ir para a próxima <kbd>↵</kbd></button></div>
      </section>
      <aside class="gui-rev-lado"><section class="gui-cartao gui-rev-setor gui-rev-ind"><div class="gui-h-rot">Indicadores <small>base de ${dataBR(S.d.precosDe).slice(0, 5)}</small></div>${metHtml(r)}</section>
      <section class="gui-cartao gui-rev-setor"><div class="gui-h-rot">No setor <small>${g.linhas.length} ${g.linhas.length === 1 ? 'empresa' : 'empresas'}</small></div><div class="gui-rs-nome">${esc(g.nome)}</div>
        ${g.linhas.map((x) => { const u = potencialDe(x); return `<button type="button" class="gui-rs-l${x.t === r.t ? ' gui-eu' : ''}" data-par="${x.t}" title="${esc(x.nome)}"><b>${x.t}</b>${chipP(x.rec)}<span class="gui-u ${u < 0 ? 'gui-neg' : 'gui-pos'}">${fPct(u)}</span></button>`; }).join('')}
        <div class="gui-rs-pe">Potencial mediano <b>${fPct(mediana(g.linhas.map(potencialDe)))}</b><br>${L.peSetor(g)}</div>
      </section></aside>`;
    } else foco = `<section class="gui-cartao gui-rev-vazia" style="grid-column:2/-1"><span class="gui-ico">${ic('ok', 22)}</span><b>Nada neste filtro</b>Escolha outro motivo na lista ao lado.</section>`;
    pane.innerHTML = `${topo}<div class="gui-rev"><aside class="gui-cartao gui-rev-lista"><div class="gui-rev-f">${fch('todas', 'Todas', todos.length)}${fch('rec', 'Sem recomendação', c.rec, 'gui-m-rec')}${fch('alto', 'Potencial alto', c.alto, 'gui-m-alto')}${fch('antigo', 'Alvo antigo', c.antigo, 'gui-m-antigo')}${fch('acima', 'Acima do alvo', c.acima, 'gui-m-acima')}</div><div class="gui-rev-itens">${itens}</div></aside>${foco}</div>`;
    // Progresso na mola; empresa nova desliza (a velha sai para o lado oposto); C, N ou V
    // escolhido na mesma empresa dá um estalo.
    movimento.larguraNaMola(pane.querySelector('.gui-prog i'), antes.prog);
    const focoNovo = pane.querySelector('.gui-rev-foco');
    if (focoNovo && antes.t && antes.t !== S.foco) {
      const iNovo = lista.findIndex((x) => x.r.t === S.foco);
      movimento.deslizarTroca(focoNovo, antes.copia, dirFila || (iNovo < antes.i ? -1 : 1));
    } else if (focoNovo && antes.t === S.foco) {
      const on = focoNovo.querySelector('.gui-rec3 .gui-on');
      if (on && on.dataset.rec !== antes.rec) movimento.estalo(on);
    }
    dirFila = 0;
    const li = pane.querySelector('.gui-rev-itens');
    if (li) {
      li.scrollTop = rolaL;
      const on = li.querySelector('.gui-rit.gui-on');
      if (on) { const a = on.offsetTop - li.offsetTop; if (a < li.scrollTop || a > li.scrollTop + li.clientHeight - 60) li.scrollTop = Math.max(0, a - 80); }
    }
  }
  function moverFoco(d) { dirFila = d; const l = listaFila(); const i = l.findIndex((x) => x.r.t === S.foco); if (!l.length) return; S.foco = l[(i + d + l.length) % l.length].r.t; renderFila(); }
  function salvarFoco() {
    if (!podeEditar()) return toast('Seu acesso é de leitura.');
    const t = S.foco;
    const d = S.rv;
    if (!t) return undefined;
    const alvo = alvoDaEscolha(S.por[t], d.esc, d.texto, dadosDasCasas(t));
    if (alvo.erro) return toast(esc(alvo.erro));
    const l = listaFila();
    const i = l.findIndex((x) => x.r.t === t);
    const prox = l[i + 1]?.r.t || l[i - 1]?.r.t || null;
    // Uma chamada só: a conferência de uma empresa entra inteira ou não entra.
    const lote = [];
    definirAlvo(t, alvo.v, true, lote, alvo.fonte);
    definirRec(t, d.rec, true, lote);
    definirNota(t, d.nota, lote);
    definirConf(t, true, lote);
    gravar(lote);
    S.feitas += 1; S.foco = prox; S.rv = null; dirFila = 1;
    toast(`${t} conferida${d.rec ? `: <b>${REC[d.rec].r}</b>` : ', ainda sem recomendação'}`);
    atualizar();
    return undefined;
  }
  function teclaFila(ev) {
    if (!S.foco || S.modal || S.gaveta) return;
    const k = ev.key.toUpperCase();
    if (REC_DA_TECLA[k] && podeEditar()) { const rec = REC_DA_TECLA[k]; S.rv.rec = S.rv.rec === rec ? null : rec; renderFila(); }
    else if (ev.key === 'Enter') { ev.preventDefault(); salvarFoco(); }
    else if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown' || k === 'J') { ev.preventDefault(); moverFoco(1); }
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' || k === 'K') { ev.preventDefault(); moverFoco(-1); }
  }

  // ------------------------------------------------------------ alterações

  function difHtml(m) {
    if (m.primeira) return '<div class="gui-dif"><div class="gui-dif-vazio">Esta é a primeira edição do guia. A comparação aparece a partir da segunda.</div></div>';
    const lin = (x, texto) => `<div class="gui-dif-l"><b>${esc(x.t)}</b><span class="gui-n">${esc(x.nome)}</span><span class="gui-dp">${texto}</span></div>`;
    const rec = (x) => lin(x, `${chipP(x.de)} → ${chipP(x.para)}`);
    const alvo = (x) => lin(x, `${x.de != null ? `R$ ${fPreco(x.de)}` : `consenso R$ ${fPreco(x.a)}`} → <b>${x.para != null ? `<i class="gui-dm" style="display:inline-block;margin-right:5px;vertical-align:1px"></i>R$ ${fPreco(x.para)}` : `consenso R$ ${fPreco(x.a)}`}</b>`);
    let s = '';
    const sobe = [...m.sobe, ...m.nova];
    if (sobe.length) s += `<div class="gui-t4 gui-s">${ic('sobe', 13)}Elevadas ou novas</div>${sobe.map(rec).join('')}`;
    if (m.desce.length) s += `<div class="gui-t4 gui-d">${ic('desce', 13)}Rebaixadas</div>${m.desce.map(rec).join('')}`;
    if (m.alvo.length) s += `<div class="gui-t4 gui-a">${ic('lapis', 13)}Preço-alvo próprio</div>${m.alvo.map(alvo).join('')}`;
    if (m.entra.length) s += `<div class="gui-t4">${ic('mais', 13)}Entraram na cobertura</div>${m.entra.map((x) => lin(x, chipP(x.rec))).join('')}`;
    if (m.sai?.length) s += `<div class="gui-t4">${ic('menos', 13)}Saíram da cobertura</div>${m.sai.map((x) => lin(x, chipP(x.rec))).join('')}`;
    return `<div class="gui-dif">${s || '<div class="gui-dif-vazio">Nenhuma mudança em relação à edição anterior.</div>'}</div>`;
  }
  function renderAlteracoes() {
    const pane = el('p-alteracoes');
    const m = mudancas();
    let dia = '';
    let linhas = '';
    for (const x of S.log) {
      const d = diaLocal(x.em);
      if (d !== dia) { dia = d; linhas += `<div class="gui-alt-dia">${d === hoje() ? 'Hoje, ' : ''}${dataBR(d)}</div>`; }
      const quem = nomeDeQuem(x.por);
      linhas += `<div class="gui-alt-l" data-t="${esc(x.p)}"><span class="gui-h">${horaLocal(x.em)}</span><span class="gui-q"><i class="gui-av${x.por === meuNome() ? ' gui-eu' : ''}" style="font-style:normal">${esc(quem.charAt(0).toUpperCase())}</i>${esc(quem)}</span><span class="gui-pp"><b>${esc(x.p)}</b><span>${esc(S.por[x.p]?.nome || '')}</span></span><span class="gui-cp">${esc(rotuloDoCampo(x.campo))}</span>${linhaLog(x)}</div>`;
    }
    const pubs = [...(S.d.edicoes || [])].reverse();
    pane.innerHTML = `<div class="gui-alt">
      <section class="gui-cartao" style="overflow:hidden"><div class="gui-alt-cab"><div class="gui-t2" role="heading" aria-level="2">Registro de alterações</div><span>quem mudou o quê ${publicada() ? 'até a publicação' : 'neste rascunho'}, do mais recente ao mais antigo</span></div>${linhas || `<div class="gui-vazio-msg">${publicada() ? 'Esta edição foi publicada sem alterações registradas.' : 'Nenhuma alteração ainda. Defina uma recomendação na Cobertura ou na fila de revisão e ela aparece aqui.'}</div>`}</section>
      <div class="gui-alt-lado">
        <section class="gui-cartao"><div class="gui-h-rot">${m.primeira ? 'Edição anterior' : `Desde ${esc(S.d.anterior.mes)}`}<small>${m.primeira ? 'não há' : `${m.total} ${m.total === 1 ? 'mudança' : 'mudanças'}`}</small></div>${difHtml(m)}<div class="gui-dica" style="margin-top:12px">É o que o publicador confere antes de congelar a edição.</div></section>
        <section class="gui-cartao"><div class="gui-h-rot">Edições</div><ul class="gui-eds">
          ${!veRascunho() ? '' : publicada() ? `<li data-ed="" style="cursor:pointer"><i class="gui-pt gui-rasc"></i><div><b>Rascunho</b><small>Segue vivo para a próxima edição</small></div><span class="gui-dir">abrir</span></li>` : `<li><i class="gui-pt gui-rasc"></i><div><b>${esc(S.d.edicao.mes)}</b><small>Rascunho, ${textoDoSalvo()}</small></div><span class="gui-dir">em edição</span></li>`}
          ${pubs.map((e) => `<li data-ed="${e.id}" style="cursor:pointer"><i class="gui-pt"></i><div><b>${esc(e.mes)}</b><small>Publicada em ${dataBR(String(e.publicadaEm || '').slice(0, 10))}</small></div><span class="gui-dir">${ic('cadeado', 13)}imutável</span></li>`).join('')}
          ${pubs.length ? '' : '<li><i class="gui-pt"></i><div><b>Nenhuma edição publicada</b><small>A primeira nasce quando este rascunho for publicado</small></div></li>'}</ul></section>
      </div></div>`;
  }
  const meuNome = () => (S.d.local ? 'preview' : null);

  // ---------------------------------------------------------------- modais

  function abrirModal(html, nome) {
    modal.innerHTML = html; modal.classList.add('gui-on'); S.modal = nome; veu.classList.add('gui-on');
    // A janela materializa; na de publicar, a conferência entra item a item e cada visto se desenha.
    movimento.materializa(modal.querySelector('.gui-md') || modal.firstElementChild);
    if (nome === 'publicar') {
      const itens = [...modal.querySelectorAll('.gui-chk-l li')];
      movimento.umAUm(itens, { passo: 70, atraso: 140 });
      itens.forEach((li, i) => { const v = li.querySelector('.gui-ico.gui-ok svg'); if (v) movimento.vistoDesenhado(v, { atraso: 200 + i * 70 }); });
    }
  }
  function fecharModal() { if (!S.modal) return; modal.classList.remove('gui-on'); modal.innerHTML = ''; S.modal = null; veu.classList.toggle('gui-on', !!S.gaveta); }

  function abrirPublicar() {
    if (publicada()) return;
    const c = contagens();
    const m = mudancas();
    const itens = [
      ['ok', `Preços de fechamento de ${dataBR(S.d.precosDe)}`, 'Último pregão disponível na base da B3.'],
      ['ok', `Relatório elaborado em ${dataBR(hoje())}`, 'A data sai no topo de cada página e no disclaimer, como pede a autorregulação.'],
      ['ok', 'Disclaimer completo na última página', 'Texto da compliance, sem assinatura individual por enquanto.'],
      [c.rec ? 'at' : 'ok', c.rec ? `${c.rec} empresas sem recomendação` : 'Todas as empresas têm recomendação', c.rec ? 'Saem com traço na coluna de recomendação.' : '', 'rec'],
      [c.alto ? 'at' : 'ok', c.alto ? `${c.alto} potenciais acima de 80% sem conferência` : 'Nenhum potencial acima de 80% sem conferência', c.alto ? 'O alvo de consenso pode estar defasado.' : '', 'alto'],
      [c.antigo ? 'at' : 'ok', c.antigo ? `${c.antigo} alvos de consenso com mais de 90 dias` : 'Nenhum alvo de consenso com mais de 90 dias', '', 'antigo'],
      [c.acima ? 'at' : 'ok', c.acima ? `${c.acima} empresas com preço acima do alvo` : 'Nenhuma empresa com preço acima do alvo', '', 'acima'],
    ];
    const avisos = itens.filter((x) => x[0] === 'at').length;
    const pode = papel() === 'publicador';
    const mes = esc(S.d.edicao.mes);
    abrirModal(`<div class="gui-md"><div class="gui-md-cab"><div><div class="gui-t2" role="heading" aria-level="2">Publicar a edição ${mes}</div><div class="gui-par">A edição publicada fica congelada. O rascunho continua vivo para o mês seguinte.</div></div><button type="button" class="gui-fechar" data-md="fechar" aria-label="Fechar">${ic('x', 16)}</button></div>
      <div class="gui-md-corpo">
        <div><div class="gui-h-rot">Conferência <small>${itens.length - avisos} certas, ${avisos} avisos</small></div><ul class="gui-chk-l">${itens.map((x) => `<li><span class="gui-ico gui-${x[0]}">${ic(x[0] === 'ok' ? 'ok' : 'alerta', 12)}</span><div><b>${x[1]}</b>${x[2] ? `<small>${x[2]}</small>` : ''}</div>${x[0] === 'at' ? `<a role="button" tabindex="0" data-md="fila" data-m="${x[3]}">Revisar</a>` : ''}</li>`).join('')}</ul></div>
        <div><div class="gui-h-rot">${m.primeira ? 'Mudanças desde a edição anterior' : `Mudanças desde ${esc(S.d.anterior.mes)}`}<small>${m.primeira ? '' : m.total}</small></div>${difHtml(m)}</div>
      </div>
      <div class="gui-md-pe"><div class="gui-txt">${pode ? `Ao publicar, tabela, alvos, recomendações e PDF de <b>${mes}</b> não mudam mais. Aviso não impede a publicação.` : `Seu acesso é de <b>${PAPEIS[papel()].r.toLowerCase()}</b>. Só quem tem acesso de publicador congela a edição.`}</div>
        <button type="button" class="gui-bt" data-md="pdf">Ver o PDF</button><button type="button" class="gui-bt gui-prim" data-md="publicar" ${pode ? '' : 'disabled'}>${ic('cadeado', 14)}${avisos ? `Publicar com ${avisos} avisos` : 'Publicar edição'}</button></div></div>`, 'publicar');
  }
  async function publicar(botao) {
    botao.disabled = true;
    try {
      // Espera a fila de gravação: o que foi digitado por último precisa estar no rascunho que vai congelar.
      await filaDeGravacao;
      const r = await pedir(`${API}${L.api}-publicar`, { id: S.d.edicao.id });
      if (!vivo) return;
      fecharModal();
      await carregar();
      if (!vivo) return;
      desenharCasca();
      irAba('cobertura');
      marcarHash('');
      pintarMenu();
      toast(`Edição <b>${esc(r.edicao.mes)}</b> publicada e congelada. O rascunho agora é ${esc(S.d.edicao.mes)}.`);
    } catch (erro) {
      if (!vivo) return;
      botao.disabled = false;
      toast(`Não foi publicada: ${esc(erro.message)}`);
    }
  }

  const EX_COLAR = L.exemplo;
  function lerColagem(txt) {
    return txt.split(/\n/).map((l) => l.replace(/\r/g, '')).filter((l) => l.trim()).map((l) => {
      const p = l.includes('\t') ? l.split('\t') : l.includes(';') ? l.split(';') : l.trim().split(/\s{1,}/);
      const t = (p[0] || '').trim().toUpperCase();
      const rt = norm((p[1] || '').trim());
      const at = (p[2] || '').trim();
      const r = S.por[t];
      if (!r) return { t, ruim: 'fora da cobertura' };
      let rec;
      if (rt === '') rec = undefined; else if (rt.startsWith('compra')) rec = 'COMPRA'; else if (rt.startsWith('neutr') || rt === 'manter') rec = 'NEUTRO'; else if (rt.startsWith('vend')) rec = 'VENDA'; else return { t, r, ruim: 'recomendação não reconhecida' };
      let alvo;
      if (at === '') alvo = undefined; else { alvo = lerNumero(at); if (!(alvo > 0)) return { t, r, ruim: 'alvo inválido' }; }
      const mRec = rec !== undefined && rec !== (r.rec || null);
      const mAlvo = alvo !== undefined && Math.abs(alvo - alvoDe(r)) > 0.004;
      return { t, r, rec, alvo, mRec, mAlvo };
    });
  }
  function previaColar() {
    const ls = lerColagem(el('colarTa').value);
    const mud = ls.filter((x) => x.mRec || x.mAlvo).length;
    const ruins = ls.filter((x) => x.ruim).length;
    el('colarPrev').innerHTML = ls.length ? ls.map((x) => {
      if (x.ruim) return `<div class="gui-cl-l gui-ruim"><b>${esc(x.t || '?')}</b><span class="gui-m">${x.r ? esc(x.r.nome) : ''}</span><span class="gui-stt">${x.ruim}</span></div>`;
      const ps = [];
      if (x.mRec) ps.push(`${chipP(x.r.rec)} → ${chipP(x.rec)}`);
      if (x.mAlvo) ps.push(`alvo ${fPreco(alvoDe(x.r))} → <b>${fPreco(x.alvo)}</b>`);
      return `<div class="gui-cl-l${ps.length ? ' gui-muda' : ''}"><b>${x.t}</b><span class="gui-m">${ps.join('<span>·</span>') || esc(x.r.nome)}</span><span class="gui-stt">${ps.length ? 'altera' : 'sem mudança'}</span></div>`;
    }).join('') : '<div class="gui-dif-vazio">Cole as linhas ao lado para ver o que muda antes de aplicar.</div>';
    el('colarRes').innerHTML = ls.length ? `<b>${mud}</b> ${mud === 1 ? 'linha altera' : 'linhas alteram'} o rascunho${ruins ? `, <b>${ruins}</b> ${ruins === 1 ? 'ignorada' : 'ignoradas'}` : ''}. Coluna vazia não mexe no valor atual.` : 'Três colunas, nesta ordem: código, recomendação e preço-alvo.';
    const b = el('colarAplicar');
    b.disabled = !mud || !podeEditar();
    b.textContent = mud ? `Aplicar ${mud} ${mud === 1 ? 'alteração' : 'alterações'}` : 'Aplicar';
  }
  function abrirColar(comExemplo) {
    if (publicada()) return;
    abrirModal(`<div class="gui-md"><div class="gui-md-cab"><div><div class="gui-t2" role="heading" aria-level="2">Colar da planilha</div><div class="gui-par">Copie do Excel as colunas de código, recomendação e preço-alvo e cole aqui. Nada muda antes de você conferir.</div></div><button type="button" class="gui-fechar" data-md="fechar" aria-label="Fechar">${ic('x', 16)}</button></div>
      <div class="gui-md-corpo">
        <div><div class="gui-h-rot">Colado <small><a role="button" tabindex="0" data-md="exemplo">usar um exemplo</a></small></div><textarea class="gui-colar-ta" id="gui-colarTa" spellcheck="false" placeholder="${esc(EX_COLAR.split('\n').slice(0, 3).join('\n')).replace(/\t/g, '&#9;').replace(/\n/g, '&#10;')}">${comExemplo ? EX_COLAR : ''}</textarea></div>
        <div><div class="gui-h-rot">O que vai mudar</div><div id="gui-colarPrev"></div></div>
      </div>
      <div class="gui-md-pe"><div class="gui-txt" id="gui-colarRes"></div><button type="button" class="gui-bt" data-md="fechar">Cancelar</button><button type="button" class="gui-bt gui-prim" id="gui-colarAplicar" data-md="aplicar">Aplicar</button></div></div>`, 'colar');
    previaColar();
    if (!comExemplo) el('colarTa').focus();
  }
  ouvir(modal, 'click', (ev) => {
    if (ev.target === modal) return fecharModal();
    const a = ev.target.closest('[data-md]');
    if (!a) return undefined;
    const k = a.dataset.md;
    if (k === 'fechar') return fecharModal();
    if (k === 'fila') { fecharModal(); S.filtroFila = a.dataset.m; S.foco = null; irAba('revisar'); return marcarHash('revisar'); }
    if (k === 'pdf') { fecharModal(); irAba('pdf'); return marcarHash('pdf'); }
    if (k === 'publicar') return publicar(a);
    if (k === 'exemplo') { el('colarTa').value = EX_COLAR; return previaColar(); }
    if (k === 'aplicar') {
      // Uma chamada só: a colagem inteira entra ou não entra.
      const ls = lerColagem(el('colarTa').value).filter((x) => x.mRec || x.mAlvo);
      const ops = [];
      for (const x of ls) {
        if (x.mAlvo) { x.r.alvoProprio = { v: x.alvo, em: new Date().toISOString(), por: null, fonte: { tipo: 'proprio' } }; ops.push({ p: x.t, campo: 'alvo', valor: x.alvo, fonte: { tipo: 'proprio' } }); }
        if (x.mRec) { x.r.rec = x.rec; ops.push({ p: x.t, campo: 'rec', valor: x.rec }); }
      }
      S.pdfSujo = true;
      gravar(ops);
      fecharModal();
      toast(`${ls.length} ${ls.length === 1 ? 'linha aplicada' : 'linhas aplicadas'} da planilha`);
      atualizar();
    }
    return undefined;
  });
  ouvir(modal, 'input', (ev) => { if (ev.target.id === 'gui-colarTa') previaColar(); });
  ouvir(modal, 'keydown', (ev) => { if (ev.target.id === 'gui-colarTa' && ev.key !== 'Escape') ev.stopPropagation(); });

  // ------------------------------------------------------------------- PDF

  function dadosDoPdf() {
    return { livro: L.id, linhas: S.linhas, edicao: S.d.edicao, hoje: hoje(), precosDe: S.d.precosDe, anterior: S.d.anterior, mudancas: mudancas(), rascunho: !publicada() };
  }
  function ajustarZoom() {
    const mesa = raiz.querySelector('#gui-p-pdf .gui-pdf-mesa');
    const caixa = raiz.querySelector('.gui-conteudo');
    if (!mesa || !caixa) return;
    mesa.style.setProperty('--pz', Math.min(1, caixa.clientWidth / 1123).toFixed(4));
  }
  /** Conferência da paginação: roda com a aba visível e grava o resultado em <html data-gui-pdf>. */
  function conferirPdf() {
    const pane = el('p-pdf');
    const cs = [...pane.querySelectorAll('.gui-pg-corpo')];
    if (!cs.length || !cs[0].getBoundingClientRect().height) return;
    const est = cs.map((x) => x.scrollHeight - x.clientHeight).filter((d) => d > 0.5);
    document.documentElement.dataset.guiPdf = `${pane.querySelectorAll('.gui-pg-cx').length} páginas, ${cs.length} de tabela, linhas ${pane.querySelectorAll('.gui-pl').length}, estouro ${est.length ? est.join('/') : 'nenhum'}`;
  }
  function renderPdf() {
    const pane = el('p-pdf');
    if (!S.pdfSujo && pane.firstChild) { ajustarZoom(); conferirPdf(); return; }
    const { paginas, total, comCapa } = paginasDoGuia(dadosDoPdf());
    const mes = esc(S.d.edicao.mes);
    pane.innerHTML = `<div class="gui-pdf-barra"><div class="gui-tt"><b>${L.nome} · ${mes}</b><span>A4 paisagem, ${total} páginas, ${publicada() ? 'edição publicada' : 'gerado do rascunho atual'}</span></div>
        <div class="gui-pdf-saltos">${[...(comCapa ? [['Capa', 1]] : []), ['Tabela', comCapa ? 2 : 1], ['Glossário', total - 1], ['Disclaimer', total]].map(([r, n]) => `<button type="button" data-pg="${n}">${r}</button>`).join('')}</div>
        <button type="button" class="gui-bt" id="gui-btImprimir">${ic('imprimir', 15)}Imprimir ou salvar em PDF</button></div>
      <div class="gui-pdf-nota">${publicada()
    ? `Edição publicada em ${dataBR(String(S.d.edicao.publicadaEm || '').slice(0, 10))}: o documento é o que foi congelado e não muda mais.`
    : 'O rascunho sai com a marca d\'água; a edição publicada, sem ela. O disclaimer é o texto da compliance usado nos relatórios do Prisma, adaptado sem nome de analista: validar a redação final.'}</div>
      ${folhasHtml(paginas)}`;
    el('ctPdf').textContent = `${total} pág.`;
    S.pdfSujo = false;
    ajustarZoom();
    conferirPdf();
  }
  const PESOS = [400, 500, 600, 700, 800];
  /** A Inter só é baixada quando alguma folha aparece: pede antes, para a impressão não sair na fonte de reserva. */
  const fontesProntas = () => Promise.all(PESOS.map((p) => document.fonts?.load(`${p} 9px Inter`).catch(() => null))).then(() => document.fonts?.ready).catch(() => null);
  const tituloDoArquivo = () => `${L.nome} - ${S.d.edicao.mes}${publicada() ? '' : ' (rascunho)'}`;
  // Ids próprios do símbolo: a aba PDF pode estar montada ao mesmo tempo (ver guia-pdf.js).
  const folhasParaImprimir = () => `<div class="gui-raiz">${folhasHtml(paginasDoGuia({ ...dadosDoPdf(), ids: 'guip' }).paginas, 'guip')}</div>`;
  async function imprimir() {
    if (S.imprimindo) return;
    S.imprimindo = true;
    try {
      desfazerImpressao();
      await Promise.race([fontesProntas(), new Promise((r) => setTimeout(r, 2500))]);
      if (!vivo) return;
      imprimirPaginas({ classe: 'gui-impressao', html: folhasParaImprimir(), page: 'A4 landscape', margem: '0', titulo: tituloDoArquivo() });
    } finally { S.imprimindo = false; }
  }
  /*
   * #/guia/imprimir: deixa a cópia de impressão pendurada, sem abrir o diálogo.
   * É o mesmo arranjo de `imprimirPaginas` (cópia no body, classe no body, @page
   * injetado), só que parado, para um navegador sem tela (`--print-to-pdf`)
   * gerar o arquivo e a paginação poder ser conferida.
   */
  let impressaoParada = null;
  function desfazerImpressao() {
    if (!impressaoParada) return;
    impressaoParada.caixa.remove();
    impressaoParada.regra.remove();
    document.body.classList.remove('rel-imprimindo');
    impressaoParada = null;
  }
  limpezas.push(desfazerImpressao);
  function prepararImpressao() {
    desfazerImpressao();
    const regra = document.createElement('style');
    regra.textContent = '@page { size: A4 landscape; margin: 0; }';
    document.head.appendChild(regra);
    const caixa = document.createElement('div');
    caixa.className = 'gui-impressao rel-impressao';
    caixa.innerHTML = folhasParaImprimir();
    document.body.appendChild(caixa);
    document.body.classList.add('rel-imprimindo');
    impressaoParada = { caixa, regra };
    fontesProntas();
  }

  // ------------------------------------------------------ menu da área

  /*
   * "Edições do guia" no menu da área, como no desenho. A casca redesenha o
   * menu inteiro a cada navegação, então a seção é pendurada daqui e sai na
   * limpeza; se a casca redesenhar com a tela aberta, o observador repõe.
   */
  const menuDaCasca = document.querySelector('.cs-menu');
  function pintarMenu() {
    if (!menuDaCasca || !S.d) return;
    for (const no of menuDaCasca.querySelectorAll('[data-gui-menu]')) no.remove();
    const pubs = [...(S.d.edicoes || [])].reverse().slice(0, 6);
    const idAtual = publicada() ? S.d.edicao.id : null;
    const dm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
    const lista = document.createElement('div');
    lista.dataset.guiMenu = 'lista';
    lista.style.display = 'contents';
    lista.innerHTML = `<div class="cs-secao cs-seguinte">Edições do ${L.id === 'bdrs' ? 'guia de BDRs' : 'guia'}</div>
      ${veRascunho() ? `<a href="#/${L.rota}" class="gui-menu-ed"><i class="gui-pt gui-rasc"></i><span class="cs-nome">${publicada() ? 'Rascunho' : esc(S.d.edicao.mes)}</span><span class="gui-tag">${publicada() ? 'em edição' : 'rascunho'}</span></a>` : ''}
      ${pubs.map((e) => `<a href="#/${L.rota}/edicao/${e.id}" class="gui-menu-ed"${idAtual === e.id ? ' style="color:var(--txt)"' : ''}><i class="gui-pt"></i><span class="cs-nome">${esc(e.mes)}</span><span class="gui-tag">${dm(String(e.publicadaEm || '').slice(0, 10))}</span></a>`).join('')}
      ${pubs.length ? '' : '<div class="gui-menu-nota">Nenhuma edição publicada ainda.</div>'}`;
    const depois = menuDaCasca.querySelector('.cs-secao.cs-seguinte');
    if (depois) menuDaCasca.insertBefore(lista, depois); else menuDaCasca.appendChild(lista);
    const pe = document.createElement('div');
    pe.dataset.guiMenu = 'pe';
    pe.style.display = 'contents';
    pe.innerHTML = '<span class="cs-cresce"></span><div class="cs-pe">Edição publicada não muda mais. O rascunho é um só e segue vivo.</div>';
    menuDaCasca.appendChild(pe);
  }
  if (menuDaCasca) {
    const observador = new MutationObserver(() => { if (vivo && S.d && !menuDaCasca.querySelector('[data-gui-menu]')) pintarMenu(); });
    observador.observe(menuDaCasca, { childList: true });
    limpezas.push(() => { observador.disconnect(); for (const no of menuDaCasca.querySelectorAll('[data-gui-menu]')) no.remove(); });
  }

  // -------------------------------------------------------- casca da tela

  function desenharCasca() {
    const pub = publicada();
    const tot = S.linhas.length;
    const aviso = S.d.local && !pub && !memoria.avisoFechado
      ? `<div class="gui-previa" id="gui-previa"><span class="gui-selo">Prévia</span><span>Preços, consenso e indicadores são os <b>reais do Prisma em ${dataBR(S.d.precosDe)}</b>. Recomendações e alvos próprios começam vazios e ficam <b>gravados nesta cópia local</b>.</span><button type="button" aria-label="Fechar aviso" data-fechar-aviso>${ic('x', 14, 2)}</button></div>`
      : '';
    raiz.innerHTML = `<div class="gui-conteudo">
      ${aviso}
      <div class="gui-cab">
        <div class="gui-cab-esq">
          <div class="gui-cab-tit">
            <div class="gui-t1" role="heading" aria-level="1">${L.nome}</div>
            <button type="button" class="gui-ed-sel" id="gui-btEdicao" aria-haspopup="true"><span>${esc(S.d.edicao.mes)}</span>${ic('baixo', 14, 2.2)}</button>
            ${pub ? '<span class="gui-st gui-pub"><i></i>Publicada</span>' : '<span class="gui-st gui-rasc"><i></i>Rascunho</span>'}
          </div>
          <div class="gui-cab-sub" id="gui-cabSub"></div>
        </div>
        <div class="gui-cab-dir">
          <button type="button" class="gui-papel" id="gui-btPapel" title="Seu acesso a esta tela.${S.d.papel !== 'leitor' ? ' Clique para ver como um acesso menor.' : ''}">${ic('escudo', 15, 1.75)}Acesso: <b id="gui-papelNome">${PAPEIS[papel()].r}</b></button>
          ${pub && !veRascunho() ? '' : pub ? `<button type="button" class="gui-bt" id="gui-btRascunho">${ic('voltar', 15, 1.75)}Voltar ao rascunho</button>` : `<button type="button" class="gui-bt gui-so-editor" id="gui-btColar">${ic('colar', 15, 1.75)}Colar da planilha</button>`}
          <button type="button" class="gui-bt" id="gui-btGerar">${ic('doc', 15, 1.75)}Gerar PDF</button>
          ${pub ? '' : '<button type="button" class="gui-bt gui-prim" id="gui-btPublicar">Publicar edição</button>'}
        </div>
      </div>

      <nav class="gui-abas" id="gui-abas">
        <button type="button" data-aba="cobertura" class="gui-on">Cobertura <span class="gui-ct" id="gui-ctCob">${tot}</span></button>
        <button type="button" data-aba="revisar"${pub ? ' hidden' : ''}>A revisar <span class="gui-ct gui-av" id="gui-ctFila">0</span></button>
        <button type="button" data-aba="alteracoes">Alterações <span class="gui-ct" id="gui-ctAlt">0</span></button>
        <button type="button" data-aba="pdf">PDF <span class="gui-ct" id="gui-ctPdf">8 pág.</span></button>
        <span class="gui-nota" id="gui-abasNota"></span>
      </nav>

      <section class="gui-painel gui-on" id="gui-p-cobertura">
        <div class="gui-estado" id="gui-estado"></div>
        <div class="gui-filtros">
          <label class="gui-campo-b">${ic('lupa', 15, 2)}<input id="gui-busca" type="text" placeholder="Buscar empresa ou código" autocomplete="off" value="${esc(S.busca)}"><kbd>/</kbd></label>
          ${L.analistas ? `<select class="gui-sel" id="gui-selAnalista" aria-label="Analista">${opcoesDeAnalista()}</select>` : ''}
          <select class="gui-sel" id="gui-selSetor" aria-label="Setor">${opcoesDeSetor()}</select>
          <div class="gui-seg" id="gui-segRec" role="group" aria-label="Recomendação"></div>
          <span class="gui-cresce"></span>
          <div class="gui-seg" id="gui-segCols" role="group" aria-label="Colunas">
            ${Object.entries(PRESETS).map(([k, p]) => `<button type="button" data-preset="${k}"${p.dica ? ` title="${esc(p.dica)}"` : ''}>${esc(p.rot)}</button>`).join('')}
          </div>
          <button type="button" class="gui-bt-ic" id="gui-btRecolher" title="Recolher ou abrir todos os setores">${ic('recolher', 16, 1.75)}</button>
        </div>
        <div class="gui-tb" id="gui-tb"></div>
        <div class="gui-tb-pe">
          <span><i class="gui-dm"></i>escolhido pela equipe: alvo de uma casa, média, mais recente, próprio ou indicador digitado</span>
          <span><i style="width:6px;height:6px;border-radius:50%;background:var(--aviso)"></i>está na fila de revisão</span>
          <span>${esc(L.notaTabela)}</span>
        </div>
      </section>

      <section class="gui-painel" id="gui-p-revisar"></section>
      <section class="gui-painel" id="gui-p-alteracoes"></section>
      <section class="gui-painel" id="gui-p-pdf"></section>
    </div>`;
    S.pdfSujo = true;
    pintarPapel();
    sincPreset();
    renderEstado();
    renderTabela();
    // O número de páginas da aba PDF sem montar as folhas.
    el('ctPdf').textContent = `${paginasDoGuia(dadosDoPdf()).total} pág.`;
    S.pdfSujo = true;
  }

  // ------------------------------------------------------------- eventos

  ouvir(raiz, 'click', (ev) => {
    const alvo = ev.target;
    if (alvo.closest('[data-fechar-aviso]')) { memoria.avisoFechado = true; el('previa')?.remove(); return; }
    // tabela
    const tb = alvo.closest('#gui-tb');
    if (tb) {
      const cab = alvo.closest('.gui-fx-cab');
      if (cab) { const n = cab.parentNode.dataset.fx; if (S.fechadas.has(n)) S.fechadas.delete(n); else S.fechadas.add(n); cab.parentNode.classList.toggle('gui-fechada'); return; }
      const ln = alvo.closest('.gui-ln');
      if (!ln) return;
      const t = ln.dataset.t;
      const ac = alvo.closest('[data-gui-acao]');
      if (ac && podeEditar()) { ev.stopPropagation(); if (ac.dataset.guiAcao === 'rec') { if (S.pop?.tipo === 'rec' && S.pop.t === t) fecharPop(); else popRec(ac, t); return; } if (ac.dataset.guiAcao === 'alvo') { editarAlvo(ac, t); return; } }
      abrirGaveta(t);
      return;
    }
    // filtros e estado
    const frec = alvo.closest('[data-frec]');
    const motivo = alvo.closest('[data-motivo]');
    if (motivo && !publicada()) { S.filtroFila = motivo.dataset.motivo; S.foco = null; irAba('revisar'); marcarHash('revisar'); return; }
    if (alvo.closest('[data-ir="revisar"]')) { irAba('revisar'); marcarHash('revisar'); return; }
    if (frec) { S.rec = (S.rec === frec.dataset.frec && frec.closest('.gui-dist-leg')) ? 'todas' : frec.dataset.frec; renderEstado(); renderTabela(); return; }
    const preset = alvo.closest('#gui-segCols button');
    if (preset) { S.preset = preset.dataset.preset; memoria.preset = S.preset; sincPreset(); renderTabela(); return; }
    if (alvo.closest('#gui-btRecolher')) { if (S.fechadas.size) S.fechadas.clear(); else for (const g of S.grupos) S.fechadas.add(g.nome); renderTabela(); return; }
    const aba = alvo.closest('#gui-abas button');
    if (aba) { irAba(aba.dataset.aba); marcarHash(aba.dataset.aba === 'cobertura' ? '' : aba.dataset.aba); return; }
    if (alvo.closest('#gui-btEdicao')) { ev.stopPropagation(); if (S.pop?.tipo === 'ed') fecharPop(); else popEdicoes(); return; }
    if (alvo.closest('#gui-btPapel')) { ev.stopPropagation(); if (S.d.papel === 'leitor') return; if (S.pop?.tipo === 'papel') fecharPop(); else popPapel(); return; }
    if (alvo.closest('#gui-btGerar')) { irAba('pdf'); marcarHash('pdf'); imprimir(); return; }
    if (alvo.closest('#gui-btColar')) { abrirColar(false); return; }
    if (alvo.closest('#gui-btPublicar')) { abrirPublicar(); return; }
    if (alvo.closest('#gui-btRascunho')) { trocarEdicao(null); return; }
    // fila de revisão
    if (alvo.closest('#gui-p-revisar')) {
      const ff = alvo.closest('[data-ff]');
      if (ff) { S.filtroFila = ff.dataset.ff; S.foco = null; renderFila(); return; }
      const it = alvo.closest('[data-foco]');
      if (it) { S.foco = it.dataset.foco; renderFila(); return; }
      const par = alvo.closest('[data-par]');
      if (par) { const t = par.dataset.par; if (filaToda().some((x) => x.r.t === t)) { S.filtroFila = 'todas'; S.foco = t; renderFila(); return; } abrirGaveta(t); return; }
      const a = alvo.closest('[data-rf]');
      if (!a) return;
      const k = a.dataset.rf;
      if (k === 'ant') { moverFoco(-1); return; }
      if (k === 'prox' || k === 'pular') { moverFoco(1); return; }
      if (k === 'ficha') { abrirGaveta(S.foco); return; }
      if (k === 'salvar') { salvarFoco(); return; }
      if (k === 'doc') { abrirRelatorio(a.dataset.chave).catch((erro) => toast(esc(erro.message))); return; }
      if (k === 'casas-de-novo') { delete S.casas[S.foco]; casasDe(S.foco); pintarAlvoDoFoco(); return; }
      if (!podeEditar()) return;
      if (k === 'rec') { S.rv.rec = S.rv.rec === a.dataset.rec ? null : a.dataset.rec; renderFila(); return; }
      if (k === 'esc') {
        const tipo = a.dataset.tipo;
        if (tipo === 'proprio') { if (S.rv.esc.tipo !== 'proprio') { S.rv.esc = { tipo }; pintarAlvoDoFoco(); } if (alvo.id !== 'gui-rfAlvo') el('rfAlvo')?.focus(); return; }
        if (tipo === 'casa' || a.getAttribute('aria-disabled') === 'true') return;
        // Clicar na opção que já está marcada mantém a escolha gravada (com o número dela).
        if (S.rv.esc.tipo === tipo) return;
        const e = novaEscolha(tipo, dadosDasCasas(S.foco));
        if (e) { S.rv.esc = e; pintarAlvoDoFoco(); }
        return;
      }
      if (k === 'casa') { S.rv.esc = { tipo: 'casa', casa: a.dataset.casa, dt: a.dataset.dt, v: Number(a.dataset.v) }; pintarAlvoDoFoco(); return; }
      return;
    }
    // alterações
    if (alvo.closest('#gui-p-alteracoes')) {
      const ed = alvo.closest('[data-ed]');
      if (ed) { trocarEdicao(ed.dataset.ed || null); return; }
      const l = alvo.closest('.gui-alt-l');
      if (l) abrirGaveta(l.dataset.t);
      return;
    }
    // PDF
    const salto = alvo.closest('[data-pg]');
    if (salto) { rolarAte(raiz.querySelectorAll('#gui-p-pdf .gui-pg-cx')[Number(salto.dataset.pg) - 1], 56); return; }
    if (alvo.closest('#gui-btImprimir')) imprimir();
  });
  ouvir(raiz, 'input', (ev) => {
    if (ev.target.id === 'gui-busca') { S.busca = ev.target.value; renderTabela(); }
    if (ev.target.id === 'gui-rfAlvo') {
      S.rv.texto = ev.target.value;
      if (S.rv.esc.tipo !== 'proprio') { S.rv.esc = { tipo: 'proprio' }; pintarAlvoDoFoco(); return; }
      el('rfViz').innerHTML = vizDoFoco();
    }
    if (ev.target.id === 'gui-rfNota') S.rv.nota = ev.target.value;
  });
  ouvir(raiz, 'change', (ev) => {
    if (ev.target.id === 'gui-selSetor') { S.setor = ev.target.value; renderTabela(); }
    if (ev.target.id === 'gui-selAnalista') {
      S.analista = ev.target.value; memoria.analista = S.analista; gravarAnalista(S.analista);
      if (S.setor && !doAnalista(S.grupos.find((g) => g.nome === S.setor)?.linhas || []).length) S.setor = '';
      el('selSetor').innerHTML = opcoesDeSetor();
      S.foco = null;
      renderTabela();
      if (S.aba === 'revisar') renderFila();
      el('ctFila').textContent = filaToda().length;
    }
  });
  ouvir(raiz, 'keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.classList?.contains('gui-ln')) { abrirGaveta(ev.target.dataset.t); return; }
    if (ev.target.id === 'gui-rfAlvo' || ev.target.id === 'gui-rfNota') {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); salvarFoco(); }
      if (ev.key === 'Escape') ev.target.blur();
    }
  });
  ouvir(document, 'click', () => fecharPop());
  ouvir(document, 'keydown', (ev) => {
    if (!S.d || ev.defaultPrevented) return;
    // Atalho com Cmd, Ctrl ou Alt é do navegador ou da casca (Cmd+K, Cmd+C): não é C de Compra.
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const emCampo = /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName) || ev.target.isContentEditable;
    if (S.pop?.tipo === 'rec' && !emCampo) {
      const rec = REC_DA_TECLA[ev.key.toUpperCase()];
      if (rec) { definirRec(S.pop.t, rec); fecharPop(); atualizar(); return; }
      if (ev.key === 'Backspace') { definirRec(S.pop.t, null); fecharPop(); atualizar(); return; }
    }
    if (ev.key === 'Escape') { if (S.pop) { fecharPop(); return; } if (S.modal) { fecharModal(); return; } if (S.gaveta) { fecharGaveta(); return; } }
    if (emCampo) return;
    // Paleta, modal do painel ou o Carlos por cima: a tecla não é da tela.
    if (document.querySelector('.paleta, .modal-fundo')) return;
    if (ev.key === '/' && S.aba === 'cobertura') { ev.preventDefault(); el('busca')?.focus(); }
    if (S.aba === 'revisar') teclaFila(ev);
  });
  ouvir(window, 'resize', () => { ajustarZoom(); acertarLargura(); });
  if (typeof ResizeObserver === 'function') {
    // O Carlos abre e fecha ao lado sem a janela mudar de tamanho.
    const medidor = new ResizeObserver(() => { ajustarZoom(); acertarLargura(); });
    medidor.observe(raiz);
    limpezas.push(() => medidor.disconnect());
  }
  const relogioDoSub = setInterval(pintarSub, 30000);
  limpezas.push(() => clearInterval(relogioDoSub));

  // ---------------------------------------------------------------- início

  (async () => {
    const partes = String(estadoDaRota?.alvo || '').split('/').filter(Boolean);
    let edicao = null;
    if (partes[0] === 'edicao' && partes[1]) { edicao = partes[1]; partes.splice(0, 2); }
    if (partes[0] === 'imprimir' && partes[1]) { edicao = partes[1]; partes.splice(1, 1); }
    try {
      if (!(await carregar(edicao))) return;
    } catch (erro) {
      if (!vivo) return;
      const semEdicao = erro.status === 404 && erro.corpo?.semEdicao;
      const titulo = semEdicao ? L.nome : erro.status === 404 ? 'Edição não encontrada' : erro.status === 403 ? 'Sem acesso ao guia' : 'O guia não abriu';
      raiz.innerHTML = `<div class="gui-conteudo"><div class="gui-erro"><b>${titulo}</b>${esc(erro.message)}${erro.status === 404 && !semEdicao ? `<div style="margin-top:14px"><a href="#/${L.rota}">Abrir o guia</a></div>` : ''}</div></div>`;
      return;
    }
    desenharCasca();
    pintarMenu();
    aplicarRota(partes);
    document.documentElement.dataset.guiOk = `${S.linhas.length} linhas em ${S.grupos.length} faixas`;
    fontesProntas();
  })();
  limpezas.push(() => { delete document.documentElement.dataset.guiOk; });

  return () => {
    vivo = false;
    for (const fn of limpezas.reverse()) { try { fn(); } catch { /* segue limpando */ } }
    raiz.classList.remove('gui-raiz', 'gui-tela');
  };
}

export default {
  precisaCarteira: false,
  // O cabeçalho da casca fica escondido nesta rota; o título serve ao menu antigo do celular.
  titulo: () => '<h1>Guia de Ações</h1>',
  acoes: () => '',
  montar(raiz, ctx, estado) {
    // Volta a limpeza na hora, sem esperar a rede: sair da tela no meio da carga não deixa nada pendurado.
    return montarGuia(raiz, estado, LIVROS.acoes);
  },
};

/** #/guia-bdrs: a mesma tela, com o livro de BDRs. */
export const guiaBdrs = {
  precisaCarteira: false,
  titulo: () => '<h1>Guia de BDRs</h1>',
  acoes: () => '',
  montar(raiz, ctx, estado) {
    return montarGuia(raiz, estado, LIVROS.bdrs);
  },
};
