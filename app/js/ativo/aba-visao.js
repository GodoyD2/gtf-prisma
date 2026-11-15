// Aba Visão geral da página da empresa.
//
// Quatro perguntas, nesta ordem: o que os números dizem (raio-X), como o preço
// andou contra o índice e o CDI, quanto a empresa custa e rende contra o setor
// (os oito indicadores-chave com a mediana ao lado) e onde ela cai no mercado
// em cada fator. Um bloco por pergunta, cada um com o seu número herói; o
// detalhe de cada assunto mora na aba dele.

import * as fmt from '../fmt.js';
import { esc } from '../ui.js';
import { graficoTempo } from '../charts.js';
import { lerPreferencia, gravarPreferencia, nomeSetor, recado, traco, ajudaHtml, ligarAjudas } from './comum.js';
import {
  destaquesPara, FATORES, PERIODOS_RETORNO, indicadorHtml, rotuloHtml, medianaDe, percentilDe,
  contraMediana, classeContraMediana, formatarIndicador, valorDaLinha, indicador,
} from './catalogo.js';
import { radar, corDoTema, visualNovo } from './graficos.js';

const fin = Number.isFinite;

// ===========================================================================
// Datas e janelas (espelho de api/_indicadores.js)
// ===========================================================================

/*
 * Os retornos do papel principal chegam prontos (`linha.retornos`). Faltam
 * dois tipos de número, e os dois saem da série que a própria resposta traz:
 * o Ibovespa e o CDI no mesmo período (o servidor manda os níveis alinhados
 * ao calendário do papel, não os retornos) e o papel de outra classe (PETR3),
 * que não é o da linha. A regra é a MESMA de `retornosDaSerie` no servidor:
 * início no último pregão até a data da janela, sem número quando esse
 * pregão está mais de 15 dias antes dela (o "1 mês" do ilíquido seria de
 * dois), e fim com no máximo 10 dias de atraso. Com a mesma régua, o retorno
 * do PETR4 calculado aqui é idêntico ao do servidor, e o do índice ao lado
 * compara a mesma janela.
 */
const JANELAS = { m1: 1, m3: 3, m6: 6, a1: 12, a2: 24, a5: 60 };
const FOLGA_INICIO_DIAS = 15;
const FOLGA_FIM_DIAS = 10;

const pad = (n) => String(n).padStart(2, '0');

function somarDias(iso, dias) {
  const t = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) + dias * 864e5;
  return new Date(t).toISOString().slice(0, 10);
}

// Mês corrido, com o dia preso ao último dia do mês de destino (31/03 menos um mês é 28/02).
function menosMeses(iso, meses) {
  let m = Number(iso.slice(5, 7)) - 1 - meses;
  const a = Number(iso.slice(0, 4)) + Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  const ultimoDia = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return `${a}-${pad(m + 1)}-${pad(Math.min(Number(iso.slice(8, 10)), ultimoDia))}`;
}

/** Último índice com data <= alvo, ou -1. */
function indiceAte(datas, alvo) {
  let baixo = 0;
  let alto = datas.length - 1;
  let resposta = -1;
  while (baixo <= alto) {
    const meio = (baixo + alto) >> 1;
    if (datas[meio] <= alvo) { resposta = meio; baixo = meio + 1; } else alto = meio - 1;
  }
  return resposta;
}

function retornoDesde(datas, valores, inicio, iFim) {
  const i0 = indiceAte(datas, inicio);
  if (i0 < 0 || i0 >= iFim) return null;
  if (datas[i0] < somarDias(inicio, -FOLGA_INICIO_DIAS)) return null;
  const a = valores[i0];
  const b = valores[iFim];
  return a > 0 && b > 0 ? b / a - 1 : null;
}

function retornosDaSerie(datas, valores, hoje) {
  const r = { m1: null, m3: null, m6: null, ytd: null, a1: null, a2: null, a5: null };
  if (!datas?.length || !valores?.length || !hoje) return r;
  const iFim = indiceAte(datas, hoje);
  if (iFim < 0 || datas[iFim] < somarDias(hoje, -FOLGA_FIM_DIAS)) return r;
  for (const [k, meses] of Object.entries(JANELAS)) r[k] = retornoDesde(datas, valores, menosMeses(hoje, meses), iFim);
  // Ano corrente: a partir do último fechamento do ano anterior.
  r.ytd = retornoDesde(datas, valores, `${Number(hoje.slice(0, 4)) - 1}-12-31`, iFim);
  return r;
}

// ===========================================================================
// Texto
// ===========================================================================

/*
 * O raio-X do servidor escreve o nome do segmento como a base grava
 * ("Exploração. Refino e Distribuição"). Só os nomes de setor da própria
 * empresa são trocados, e inteiros: corrigir todo ponto seguido de
 * maiúscula na frase estragaria frase com duas orações.
 */
function corrigirSetores(texto, d) {
  let saida = String(texto ?? '');
  const nomes = [...new Set([d.linha?.setor, d.linha?.subsetor, d.linha?.segmento, d.setor?.nome].filter(Boolean))]
    .sort((a, b) => b.length - a.length);
  for (const nome of nomes) {
    const certo = nomeSetor(nome);
    if (certo !== nome) saida = saida.split(nome).join(certo);
  }
  return saida;
}

function baseDosIndicadores(linha) {
  const b = linha?.baseIndicadores;
  if (!b?.fim) return '';
  return b.tipo === '12 meses' ? `12 meses até ${fmt.data(b.fim)}` : `exercício de ${String(b.fim).slice(0, 4)}`;
}

/*
 * Um trimestre fora da curva sequestra o múltiplo, e o múltiplo não avisa.
 * O número continua na tela, marcado: o aviso inteiro já está no cabeçalho.
 */
const DO_LUCRO = new Set(['pl', 'peg', 'lpa', 'roe', 'roa', 'margemLiquida']);
const DO_EBIT = new Set(['evEbitda', 'evEbit', 'pEbitda', 'pEbit', 'margemEbit', 'margemEbitda', 'divLiqEbitda', 'divLiqEbit', 'roic']);

export function marcaDeDistorcao(linha, chave) {
  const dist = linha?.distorcoes;
  const qual = DO_LUCRO.has(chave) ? dist?.lucro : DO_EBIT.has(chave) ? dist?.ebit : null;
  if (!qual?.fim || !fin(qual.fatia)) return '';
  const base = DO_LUCRO.has(chave) ? 'lucro' : 'EBIT';
  const titulo = `O trimestre de ${fmt.data(qual.fim)} responde por ${fmt.pct(qual.fatia, 0, false)} do ${base} de 12 meses: o número diz mais sobre esse trimestre do que sobre a empresa.`;
  return `<span class="ac-vg-distorcido" title="${esc(titulo)}">*</span>`;
}

// ===========================================================================
// Gráfico de preço
// ===========================================================================

/*
 * Os mesmos períodos e rótulos do Comparador (PERIODOS_RETORNO do catálogo):
 * o retorno de 12 meses era "1A" aqui e "12M" lá. "No ano" corta no último
 * pregão do ano anterior, como o servidor faz no ytd.
 */
const MESES_DO_PERIODO = { m1: 1, m3: 3, m6: 6, a1: 12, a2: 24, a5: 60 };
/*
 * 10A e Máx saem do histórico longo (historico/precos/, regerado toda noite por
 * scripts/historico-precos.mjs, desde 1995): a base do servidor começa em 2020. Os
 * arquivos só são baixados quando alguém escolhe uma dessas janelas.
 */
const PERIODOS_LONGOS = [
  { id: '10A', chave: 'a10', meses: 120, longo: true },
  { id: 'Máx', chave: 'max', meses: null, longo: true },
];
const PERIODOS_GRAFICO = [
  ...PERIODOS_RETORNO.map((p) => ({ id: p.rotulo, chave: p.chave, meses: MESES_DO_PERIODO[p.chave] ?? null })),
  ...PERIODOS_LONGOS,
];
const PADRAO_PERIODO = '12M';
// Preferência gravada antes da troca de rótulo.
const PERIODO_ANTIGO = { '1A': '12M' };

/** Data de corte do período: meses para trás, ou o fim do ano anterior no "No ano". */
function corteDoPeriodo(fim, p) {
  if (p.chave === 'max') return '0000-01-01';
  if (p.chave === 'ytd') return `${Number(fim.slice(0, 4)) - 1}-12-31`;
  return menosMeses(fim, p.meses);
}

const EXTRAS = [
  { id: 'total', rotulo: 'Com proventos', cor: 'var(--acento)', variavel: '--acento' },
  { id: 'ibov', rotulo: 'Ibovespa', cor: 'var(--ouro)', variavel: '--ouro' },
  { id: 'cdi', rotulo: 'CDI', cor: 'var(--txt-3)', variavel: '--txt-3' },
];

/*
 * Visual novo (SPEC 4.4): o papel é a tinta, "com proventos" é a primeira
 * série extra (azul), o Ibovespa é o benchmark principal em grafite tracejado
 * e o CDI é referência em grafite pontilhado.
 */
const EXTRAS_NOVO = [
  { id: 'total', rotulo: 'Com proventos', cor: 'var(--serie-2)', variavel: '--serie-2' },
  { id: 'ibov', rotulo: 'Ibovespa', cor: 'var(--serie-6)', variavel: '--serie-6', tracejada: true },
  { id: 'cdi', rotulo: 'CDI', cor: 'var(--serie-6)', variavel: '--serie-6', tracejada: 'pontos' },
];
const extrasDoVisual = () => (visualNovo() ? EXTRAS_NOVO : EXTRAS);

/** O que cada extra tem na resposta: sem a série, o botão nem aparece. */
function seriesExtras(d) {
  const n = d.precoAjustado?.d?.length || 0;
  const alinhada = (v) => (Array.isArray(v) && v.length === n && v.some(fin) ? v : null);
  // O Ibovespa daqui é o BOVA11 ajustado: na página do próprio BOVA11 desenharia a mesma curva.
  const ehOIndice = (d.precoAjustado?.ticker || d.precos?.ticker) === 'BOVA11';
  return { total: alinhada(d.precoAjustado?.total), ibov: ehOIndice ? null : alinhada(d.bench?.ibov), cdi: alinhada(d.bench?.cdi) };
}

/** Período que o histórico cobre: "5A" num papel listado há dois anos fica desligado. */
function periodoCabe(datas, p) {
  if (!datas?.length) return false;
  // O alcance do histórico longo só se sabe com o arquivo; sem ele, a janela diz desde quando desenha.
  if (p.longo) return datas.length > 1;
  const fim = datas[datas.length - 1];
  return datas[0] <= somarDias(corteDoPeriodo(fim, p), FOLGA_INICIO_DIAS);
}

// Eixo em reais só com as casas que as marcas pedem: "R$ 30", "R$ 2,5", "R$ 0,25".
function casasDaMarca(v) {
  if (Math.abs(v - Math.round(v)) < 1e-6) return 0;
  if (Math.abs(v * 10 - Math.round(v * 10)) < 1e-6) return 1;
  return 2;
}
const eixoPreco = (v) => (Math.abs(v) >= 1e4 ? fmt.moedaCurta(v) : `R$ ${fmt.numero(v, casasDaMarca(v))}`);
const eixoBase = (v) => fmt.numero(v, casasDaMarca(v));
const dicaBase = (v) => `${fmt.numero(v, 1)} <span class="mudo-2">${fmt.pct(v / 100 - 1, 1)}</span>`;

// ---- Histórico longo

const longos = new Map();
/** Arquivo de historico/precos/. Só o "não existe" (404) fica guardado; falha de rede tenta de novo. */
function baixarLongo(nome) {
  if (!longos.has(nome)) {
    longos.set(nome, fetch(`/historico/precos/${encodeURIComponent(nome)}.json`)
      .then((r) => { if (r.ok) return r.json(); if (r.status !== 404) longos.delete(nome); return null; })
      .catch(() => { longos.delete(nome); return null; }));
  }
  return longos.get(nome);
}
let calendarioLongo = null;
async function calendario() {
  if (calendarioLongo) return calendarioLongo;
  const arq = await baixarLongo('datas');
  if (!arq?.datas?.length) return null;
  calendarioLongo = { datas: arq.datas, pos: new Map(arq.datas.map((x, k) => [x, k])) };
  return calendarioLongo;
}

/*
 * Série das janelas longas: da emenda (índice j da série da base) em diante, a própria base;
 * antes, o histórico longo multiplicado pela razão entre os dois no primeiro pregão em comum, com o
 * último preço repetido nos dias sem negócio (o papel ilíquido dos anos 90 viraria tracejado).
 * Sem o arquivo, só a base, e a janela começa nela.
 */
function emendaLonga(cal, arq, datas, valores, j) {
  let nAntes = cal.datas.findIndex((x) => x >= datas[j]);
  if (nAntes < 0) nAntes = cal.datas.length;
  const doArquivo = (k) => { const v = arq ? arq.c[k - arq.i] : null; return fin(v) && v > 0 ? v : null; };
  let f = null;
  for (let k = j; k < datas.length && f == null; k++) {
    const p = cal.pos.get(datas[k]);
    const v = p == null ? null : doArquivo(p);
    if (valores[k] > 0 && v) f = valores[k] / v;
  }
  const antes = [];
  let ultimo = null;
  for (let k = 0; k < nAntes; k++) { const v = f == null ? null : doArquivo(k); if (v != null) ultimo = v * f; antes.push(ultimo); }
  return { datas: [...cal.datas.slice(0, nAntes), ...datas.slice(j)], valores: [...antes, ...valores.slice(j)] };
}

/*
 * Ibovespa das janelas longas: o índice da B3 até o último pregão do arquivo e, depois dele, a
 * variação do BOVA11 da base. Emendar no começo, como no preço, trocaria anos do índice pelo ETF.
 */
function indiceLongo(cal, arq, datasLongas, datas, curta, j) {
  if (!arq) return emendaLonga(cal, null, datas, curta, j).valores;
  const out = datasLongas.map((x) => { const p = cal.pos.get(x); const v = p == null ? null : arq.c[p - arq.i]; return fin(v) && v > 0 ? v : null; });
  let k = out.length - 1;
  while (k >= 0 && out[k] == null) k -= 1;
  const curtaPor = new Map(datas.map((x, i) => [x, curta[i]]));
  const base = k >= 0 ? curtaPor.get(datasLongas[k]) : null;
  if (base > 0) for (let i = k + 1; i < out.length; i++) { const v = curtaPor.get(datasLongas[i]); out[i] = v > 0 ? (out[k] * v) / base : null; }
  return out;
}

/*
 * Emenda no começo da janela de 5A (ou no da base, se ela é mais curta): de 1M a 5A o gráfico
 * desenha a base, e o 10A e o Máx mostram o mesmo trecho igual. Antes disso vale o histórico longo,
 * que tem o que a lista de eventos da B3 não traz em 2020 e 2021 (as bonificações do Bradesco, os
 * desdobramentos de BDR); emendar no começo da base mostraria esses saltos falsos.
 */
async function serieLonga(pa, extras, ligados) {
  const datas = pa.d;
  const j = Math.max(0, indiceAte(datas, menosMeses(datas[datas.length - 1], 60)));
  const [cal, arq, ibov, cdi] = await Promise.all([
    calendario(),
    baixarLongo(pa.ticker),
    ligados.has('ibov') && extras.ibov ? baixarLongo('IBOV') : null,
    ligados.has('cdi') && extras.cdi ? baixarLongo('CDI') : null,
  ]);
  if (!cal) return null;
  const preco = emendaLonga(cal, arq, datas, pa.c, j);
  return {
    datas: preco.datas,
    c: preco.valores,
    arq,
    emenda: datas[j],
    extras: {
      total: null,
      ibov: extras.ibov ? indiceLongo(cal, ibov, preco.datas, datas, extras.ibov, j) : null,
      cdi: extras.cdi ? emendaLonga(cal, cdi, datas, extras.cdi, j).valores : null,
    },
  };
}

/** Trecho herdado de outro papel dentro da janela: a ITUB4 de 1995 é a ITAU4. */
const herdados = (arq, desde) => (arq?.h || []).filter((x) => x.ate >= desde)
  .map((x) => (x.de <= desde ? `até ${fmt.data(x.ate)}, cotação da ${x.t}` : `de ${fmt.data(x.de)} a ${fmt.data(x.ate)}, cotação da ${x.t}`));

function cartaoPreco(d, ctx) {
  const datas = d.precoAjustado?.d || [];
  if (datas.length < 2) {
    const motivo = d.linha?.semCotacao
      ? 'Sem cotação na base da B3: a empresa não negocia aqui ou ficou fora do corte de liquidez.'
      : 'Sem série de preço para este papel na base da B3.';
    return `<section class="cartao ac-vg-preco">
      <div class="cartao-cabeca"><h3>Preço</h3></div>
      <div class="vazio ac-vg-vazio"><p>${esc(motivo)}</p></div>
    </section>`;
  }
  const extras = seriesExtras(d);
  const periodos = PERIODOS_GRAFICO.map((p) => {
    const cabe = periodoCabe(datas, p);
    return `<button type="button" data-ac-vg-periodo="${p.id}"${cabe ? '' : ` disabled title="o histórico começa em ${fmt.data(datas[0])}"`}>${p.id}</button>`;
  }).join('');
  const botoes = extrasDoVisual().filter((x) => extras[x.id]).map((x) => `<button type="button" class="pilula ac-vg-extra" data-ac-vg-extra="${x.id}"
    aria-pressed="false" style="--cor:${x.cor}"><span class="marca-cor"></span>${x.rotulo}</button>`).join('');

  return `<section class="cartao ac-vg-preco">
    <div class="cartao-cabeca ac-vg-cabeca">
      <div class="ac-vg-titulo"><h3>Preço</h3><span class="rotulo">ajustado por desdobramento e grupamento</span></div>
      <div class="segmento ac-vg-periodos" role="group" aria-label="Período do gráfico">${periodos}</div>
    </div>
    <div class="cartao-corpo">
      <div class="ac-vg-preco-topo">
        <div class="ac-vg-heroi">
          <span class="ac-vg-heroi-valor num" data-ac-vg-var>–</span>
          <span class="ac-vg-heroi-nota" data-ac-vg-var-nota></span>
        </div>
        ${botoes ? `<div class="pilulas ac-vg-extras" role="group" aria-label="Comparar com">${botoes}</div>` : ''}
      </div>
      <div class="ac-vg-grafico" data-ac-vg-grafico></div>
      <div data-ac-vg-base>${recado(['Base 100 no primeiro pregão do período.',
        extras.ibov ? 'Ibovespa pelo BOVA11 ajustado por evento.' : '',
        // Só cita a série com proventos quando ela existe (BDR e ETF não têm).
        extras.total ? `${ctx.papel} com proventos reinvestidos na data-com.` : ''].filter(Boolean).join(' '))}</div>
    </div>
  </section>`;
}

// ===========================================================================
// Faixa de cartões do topo
// ===========================================================================

const SETA_ALTA = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.2 10 7H7.2v2.8H4.8V7H2z"/></svg>';
const SETA_BAIXA = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 9.8 2 5h2.8V2.2h2.4V5H10z"/></svg>';

/*
 * P/L do ano corrente pelas casas: preço de hoje sobre a MEDIANA do lucro por
 * ação que o acervo sell-side projeta para o ano (`d.ativo.projecoes`, a mesma
 * conta do cartão "P/L projetado" da aba Research, com as mesmas recusas: só
 * a última palavra de cada casa, só real, base conferida pelo P/E da casa).
 * Sem projeção para o ano, não há número: nada é estimado aqui.
 */
export function plProjetadoDoAno(d, preco, ano) {
  if (!fin(preco) || preco <= 0) return null;
  const p = (d?.ativo?.projecoes || []).find((x) => x?.ano === ano && fin(x.epsMediano) && x.epsMediano > 0);
  if (!p) return null;
  return { ano, pl: preco / p.epsMediano, eps: p.epsMediano, casas: p.casas, porCasa: p.porCasa || [] };
}

export function textoDaProjecao(proj, preco) {
  const quem = proj.porCasa
    .filter((c) => fin(c.eps))
    .map((c) => `${c.casa} ${fmt.moeda(c.eps)}${c.dt ? ` (${fmt.data(c.dt)})` : ''}`)
    .join('; ');
  return `P/L ${proj.ano} projetado: preço de hoje, ${fmt.moeda(preco)}, sobre o lucro por ação estimado para ${proj.ano}, `
    + `${fmt.moeda(proj.eps)}, ${proj.casas === 1 ? 'de uma casa só' : `mediana de ${proj.casas} casas`}. `
    + `Fonte: tabelas de projeção dos relatórios sell-side do acervo, a última de cada casa nos últimos 12 meses${quem ? `: ${quem}` : ''}.`;
}

function cartaoFaixa({ rotulo, ajuda, valor, extra = '', nota = '', classe = '' }) {
  return `<div class="cartao ac-vg-fx${classe ? ` ${classe}` : ''}">
    <div class="ac-vg-fx-topo"><span class="ac-vg-fx-rot">${esc(rotulo)}</span>${ajudaHtml(ajuda, rotulo)}</div>
    <div class="ac-vg-fx-linha"><span class="ac-vg-fx-valor">${valor}</span>${extra}</div>
    ${nota ? `<span class="ac-vg-fx-nota">${nota}</span>` : ''}
  </div>`;
}

function faixaDoTopo(d, ctx) {
  const linha = d.linha;
  const preco = ctx.precoAtual;
  const cartoes = [];

  // Cotação, com o selo da variação do último pregão.
  const d1 = ctx.mercado?.d1;
  const dataPreco = ctx.dataDoPreco || d.dataPreco;
  cartoes.push(cartaoFaixa({
    rotulo: 'Cotação',
    classe: 'ac-vg-fx-cotacao',
    ajuda: `Último fechamento de ${ctx.papel} na base da B3${dataPreco ? `, de ${fmt.data(dataPreco)}` : ''}. O selo é a variação sobre o fechamento do pregão anterior.`,
    valor: fin(preco) ? `<span class="num">${fmt.moeda(preco)}</span>` : traco('sem cotação na base da B3'),
    extra: fin(preco) && fin(d1) ? `<span class="ac-vg-fx-selo ${d1 > 0 ? 'ac-vg-fx-alta' : d1 < 0 ? 'ac-vg-fx-baixa' : ''} num">${fmt.pct(d1, 2)}</span>` : '',
    nota: dataPreco ? `fechamento de ${fmt.data(dataPreco)}` : '',
  }));

  // Variação de 12 meses: a do servidor no papel principal, a da série própria na outra classe.
  const pa = d.precoAjustado;
  const hoje = d.dataPreco || pa?.d?.[pa.d.length - 1] || null;
  const doPrincipal = linha && linha.ticker === ctx.papel && linha.retornos;
  const a1 = doPrincipal ? linha.retornos.a1 : retornosDaSerie(pa?.d, pa?.c, hoje).a1;
  if (fin(preco) || fin(a1)) {
    cartoes.push(cartaoFaixa({
      rotulo: 'Variação 12M',
      ajuda: 'Variação do preço nos últimos 12 meses, ajustado por desdobramento e grupamento. Não inclui proventos: o retorno com eles está no quadro Retornos, mais abaixo.',
      valor: fin(a1)
        ? `<span class="num ${fmt.classeSinal(a1)} ac-vg-fx-seta">${a1 > 0 ? SETA_ALTA : a1 < 0 ? SETA_BAIXA : ''}${fmt.pct(a1, 2)}</span>`
        : traco('sem pregão há 12 meses: histórico mais curto que a janela'),
      nota: hoje ? `até ${fmt.data(hoje)}` : '',
    }));
  }

  /*
   * Múltiplos só onde há demonstração: BDR, ETF e emissor de fora ficariam
   * com três cartões de traço, que não dizem nada que o cabeçalho não diga.
   */
  const temNumeros = !!linha?.indicadores;
  const motivos = d.ficha?.motivos || null;
  const multiplo = (chave, extra = '') => {
    const e = indicador(chave);
    const v = valorDaLinha(linha, chave);
    // BDR sem balanço recente (Nubank, XP) ainda mostra o cartão quando tem o P/L projetado de lá.
    if (!temNumeros && !fin(v) && !extra) return;
    cartoes.push(cartaoFaixa({
      rotulo: e.rotulo,
      ajuda: e.explicacao,
      valor: `${indicadorHtml(chave, v, { linha, motivos, casas: 2 })}${marcaDeDistorcao(linha, chave)}`,
      extra,
    }));
  };

  const ano = Number(String(dataPreco || hoje || new Date().toISOString()).slice(0, 4));
  // Ano corrente e o seguinte, cada um só quando as casas publicaram o lucro por ação daquele ano.
  const projs = [ano, ano + 1].map((x) => plProjetadoDoAno(d, preco, x)).filter(Boolean);
  /*
   * BDR sem projeção das casas daqui: o consenso de lá fora (Zacks, publicado pela Nasdaq) com o preço
   * do BDR de hoje. Doze meses à frente (NTM, o "forward" mais usado lá fora) e os dois anos fiscais
   * seguintes, rotulados pelo ano em que fecham (o da Nvidia fecha em janeiro).
   */
  const lf = !projs.length ? linha?.projecaoLaFora : null;
  const comoChega = lf && fin(preco) && linha?.paridade && lf.dolar
    ? `Preço do BDR hoje, ${fmt.moeda(preco)}, vezes ${fmt.numero(linha.paridade, 0)} BDR${linha.paridade === 1 ? '' : 's'} por ação lá fora e dividido pela PTAX de ${fmt.data(lf.dolar.data)} (${fmt.numero(lf.dolar.valor, 4)}): US$ ${fmt.numero(lf.precoLaFora, 2)} por ação. `
    : '';
  const fonteLf = lf ? ` Fonte: ${lf.fonte}, consulta de ${fmt.data(lf.em)}.` : '';
  const projsLaFora = lf ? [
    ...(lf.ntm?.pl > 0 ? [{ rotulo: '12m', pl: lf.ntm.pl, titulo: 'P/L dos próximos 12 meses', texto: `${comoChega}Sobre US$ ${fmt.numero(lf.ntm.eps, 2)} de lucro por ação que o consenso projeta para os quatro trimestres até ${fmt.mesAno(`${lf.ntm.ate}-01`)}${lf.ntm.estimativas ? ` (${lf.ntm.estimativas} estimativas)` : ''}: o P/L "forward" mais usado lá fora.${fonteLf}` }] : []),
    ...(lf.anos || []).filter((x) => x.pl > 0).slice(0, 2).map((x) => ({ rotulo: x.fim.slice(0, 4), pl: x.pl, titulo: `P/L ${x.fim.slice(0, 4)} projetado`, texto: `${comoChega}Sobre US$ ${fmt.numero(x.eps, 2)} de lucro por ação que o consenso projeta para o ano fiscal que fecha em ${fmt.mesAno(`${x.fim}-01`)}${x.estimativas ? ` (${x.estimativas} estimativas)` : ''}.${fonteLf}` })),
  ] : [];
  const extraPl = projs.length
    ? `<span class="ac-vg-fx-projs">${projs.map((proj) => `<span class="ac-vg-fx-proj"><span class="num">${proj.ano}: ${formatarIndicador('pl', proj.pl, { casas: 2 })}</span>${ajudaHtml(textoDaProjecao(proj, preco), `P/L ${proj.ano} projetado`)}</span>`).join('')}</span>`
    : projsLaFora.length
      ? `<span class="ac-vg-fx-projs">${projsLaFora.map((x) => `<span class="ac-vg-fx-proj"><span class="num">${x.rotulo}: ${formatarIndicador('pl', x.pl, { casas: 2 })}</span>${ajudaHtml(x.texto, x.titulo)}</span>`).join('')}</span>`
      : '';
  multiplo('pl', extraPl);
  multiplo('pvp');
  multiplo('dy');

  return `<div class="ac-vg-faixa ac-vg-faixa-${cartoes.length}">${cartoes.join('')}</div>`;
}

// ===========================================================================
// Blocos em HTML
// ===========================================================================

const ROTULO_DO_TOM = { positivo: 'a favor', negativo: 'contra', neutro: 'neutro' };

/*
 * Seis frases à vista, e as neutras são as que esperam atrás do "mais".
 *
 * O servidor escreve até dez, e dez frases empurram o resto da aba para
 * baixo. "P/L em linha com a média" é regra cumprida, que não informa; o que
 * destoa, para cima ou para baixo, fica sempre à vista. A ordem do servidor
 * (por assunto) é mantida entre as que aparecem.
 */
const FRASES_A_VISTA = 6;

/*
 * Frase "X contra a mediana do segmento" repete o cartão Indicadores-chave,
 * logo abaixo, com outra precisão. Ela vai para trás do "mais"; à vista ficam
 * as que o resto da aba não diz: história própria, crescimento, research,
 * momento e risco.
 */
const CONTRA_A_MEDIANA = /\bmediana de\b/i;

function cartaoRaioX(itens, d) {
  const frases = itens.filter((x) => x?.texto).map((x) => ({ ...x, tom: ROTULO_DO_TOM[x.tom] ? x.tom : 'neutro' }));
  const temDestaques = !!d.linha?.indicadores;
  const repete = (x) => temDestaques && CONTRA_A_MEDIANA.test(x.texto);
  const visiveis = new Set();
  for (const quer of [(x) => !repete(x) && x.tom !== 'neutro', (x) => !repete(x)]) {
    for (const x of frases) if (visiveis.size < FRASES_A_VISTA && quer(x)) visiveis.add(x);
  }
  // Só sobraram comparações com a mediana: melhor mostrá-las que um cartão vazio.
  if (!visiveis.size) frases.slice(0, FRASES_A_VISTA).forEach((x) => visiveis.add(x));
  const escondidas = frases.length - visiveis.size;
  const lista = frases.map((x) => `<li class="ac-vg-raio-item"${visiveis.has(x) ? '' : ' hidden data-ac-vg-raio-extra'}>
      <span class="ac-vg-tom ac-vg-tom-${x.tom}" role="img" aria-label="${ROTULO_DO_TOM[x.tom]}" title="${ROTULO_DO_TOM[x.tom]}"></span>
      <span>${esc(corrigirSetores(x.texto, d))}</span>
    </li>`).join('');
  return `<section class="cartao ac-vg-raio">
    <div class="cartao-cabeca"><div class="ac-vg-titulo"><h3>Raio-X</h3><span class="rotulo">o que os números dizem</span></div></div>
    <ul class="ac-vg-raio-lista">${lista}</ul>
    ${escondidas ? `<button type="button" class="ac-vg-raio-mais" data-ac-vg-raio aria-expanded="false"
      data-mais="Mais ${escondidas} ${escondidas === 1 ? 'leitura' : 'leituras'}" data-menos="Mostrar menos">Mais ${escondidas} ${escondidas === 1 ? 'leitura' : 'leituras'}</button>` : ''}
  </section>`;
}

function cartaoDestaques(d, ctx) {
  const linha = d.linha;
  const motivos = d.ficha?.motivos || null;
  const grupo = ctx.grupo;
  // O nível vem do dado ('segmento', 'subsetor', 'setor'): escapado como qualquer texto de fora.
  const onde = esc(grupo ? grupo.nivel : 'setor');
  const kpis = destaquesPara(linha).map((chave) => {
    const v = valorDaLinha(linha, chave);
    const mediana = medianaDe(d.setor, chave);
    const pctl = percentilDe(linha, chave, 'setor');
    let nota = '';
    let tom = '';
    // O cabeçalho do cartão já diz qual grupo: a nota fica só "med." e neutra; o tom vai no valor.
    if (fin(mediana)) {
      const comp = contraMediana(chave, v, mediana);
      tom = classeContraMediana(chave, v, mediana);
      const leitura = comp && comp.rel !== 'em linha' ? `${comp.rel} da mediana do ${onde}` : `mediana do ${onde}`;
      nota = `<span class="ac-vg-med" title="${leitura}">med. ${formatarIndicador(chave, mediana)}</span>`;
    } else if (fin(pctl)) {
      nota = `<span class="ac-vg-med" title="percentil no ${onde}, 100 = melhor">percentil ${fmt.numero(pctl, 0)}</span>`;
    }
    return `<div class="kpi ac-vg-kpi">
      <span class="kpi-rotulo">${rotuloHtml(chave)}</span>
      <span class="kpi-valor${tom ? ` ${tom}` : ''}">${indicadorHtml(chave, v, { linha, motivos })}${marcaDeDistorcao(linha, chave)}</span>
      ${nota || '<span class="ac-vg-med">&nbsp;</span>'}
    </div>`;
  }).join('');
  const base = baseDosIndicadores(linha);
  const contra = grupo ? `contra a mediana do ${grupo.nivel} ${grupo.nome}` : '';
  return `<section class="cartao ac-vg-destaques">
    <div class="cartao-cabeca">
      <div class="ac-vg-titulo"><h3>Indicadores-chave</h3><span class="rotulo">${esc([base, contra].filter(Boolean).join(' · '))}</span></div>
      <button type="button" class="btn btn-p btn-fantasma" data-ac-vg-ir="indicadores">Todos os indicadores</button>
    </div>
    <div class="ac-vg-kpis">${kpis}</div>
  </section>`;
}

function celulaRetorno(v, { cor = true, motivo } = {}) {
  if (!fin(v)) return `<td>${traco(motivo)}</td>`;
  return `<td class="${cor ? fmt.classeSinal(v) : 'mudo'}">${fmt.pct(v, 1)}</td>`;
}

function cartaoRetornos(d, ctx) {
  const pa = d.precoAjustado;
  const linha = d.linha;
  const hoje = d.dataPreco || pa?.d?.[pa.d.length - 1] || null;
  const temSerie = pa?.d?.length > 1;
  const doPrincipal = linha && linha.ticker === ctx.papel;
  if (!temSerie && !doPrincipal) return '';

  // O principal lê o que o servidor calculou; outra classe usa a própria série, com a mesma régua.
  const preco = doPrincipal && linha.retornos ? linha.retornos : retornosDaSerie(pa?.d, pa?.c, hoje);
  const extras = seriesExtras(d);
  let total = null;
  if (doPrincipal && linha.retornosTotais) total = linha.retornosTotais;
  else if (extras.total) total = retornosDaSerie(pa.d, extras.total, hoje);
  // Papel sem cotação (a linha existe, a série não): uma tabela só de traços não diz nada.
  if (!PERIODOS_RETORNO.some((p) => fin(preco?.[p.chave]))) return '';
  const ibov = extras.ibov ? retornosDaSerie(pa.d, extras.ibov, hoje) : null;
  const cdi = extras.cdi ? retornosDaSerie(pa.d, extras.cdi, hoje) : null;

  const motivo = 'sem pregão perto do início da janela: histórico mais curto ou papel sem negócio';
  const linhaHtml = (rotulo, r, { cor = true, classe = '', titulo = '' } = {}) => `<tr${classe ? ` class="${classe}"` : ''}>
    <td class="txt"${titulo ? ` title="${esc(titulo)}"` : ''}>${rotulo}</td>
    ${PERIODOS_RETORNO.map((p) => celulaRetorno(r?.[p.chave], { cor, motivo })).join('')}
  </tr>`;

  const linhas = [
    linhaHtml(`<b class="num">${esc(ctx.papel)}</b> <span class="mudo-2">preço</span>`, preco, { titulo: 'preço ajustado por desdobramento e grupamento, sem proventos' }),
    total ? linhaHtml('<span class="ac-vg-recuo">com proventos</span>', total, { titulo: 'proventos reinvestidos na data-com' }) : '',
    ibov ? linhaHtml('Ibovespa', ibov, { cor: false, classe: 'ac-vg-ref', titulo: 'BOVA11 ajustado por evento, nas datas do papel' }) : '',
    cdi ? linhaHtml('CDI', cdi, { cor: false, classe: 'ac-vg-ref', titulo: 'CDI diário do Banco Central' }) : '',
  ].join('');

  const recados = [];
  // Repetir o retorno de preço como total diria que o papel não distribuiu nada: melhor não ter a linha.
  if (!total) recados.push('Sem retorno com proventos: a base não cobre BDR, ETF e fundo.');
  if (!doPrincipal && linha) recados.push(`Retornos de ${ctx.papel} sobre a série do próprio papel; o universo e os rankings usam o ${linha.ticker}.`);

  return `<section class="cartao ac-vg-retornos">
    <div class="cartao-cabeca"><div class="ac-vg-titulo"><h3>Retornos</h3><span class="rotulo">${hoje ? `até ${fmt.data(hoje)}` : ''}</span></div></div>
    <div class="tabela-envolve"><table class="tabela ac-vg-ret">
      <thead><tr><th class="txt"></th>${PERIODOS_RETORNO.map((p) => `<th>${esc(p.rotulo)}</th>`).join('')}</tr></thead>
      <tbody>${linhas}</tbody>
    </table></div>
    ${recados.length ? `<div class="cartao-corpo ac-vg-rodape">${recados.map((t) => recado(t)).join('')}</div>` : ''}
  </section>`;
}

const temRadar = (fatores) => FATORES.filter((f) => fin(fatores?.[f.chave])).length >= 3;

/*
 * Na Visão geral fica só o radar, com o valor de cada eixo no hover: as barras
 * com a explicação moram na aba Qualidade, e repetir os seis números aqui
 * esticava o cartão ao lado de Retornos. Com menos de três fatores o radar
 * não tem forma, e o cartão sai (ETF, BDR).
 */
function cartaoFatores(d) {
  const fatores = d.linha?.fatores;
  if (!temRadar(fatores)) return '';
  return `<section class="cartao ac-vg-fatores">
    <div class="cartao-cabeca"><div class="ac-vg-titulo"><h3>Fatores</h3><span class="rotulo">percentil no mercado, 100 = melhor</span></div></div>
    <div class="cartao-corpo"><div class="ac-vg-radar" data-ac-vg-radar></div></div>
  </section>`;
}

// ===========================================================================
// Aba
// ===========================================================================

export default {
  id: 'visao',
  rotulo: 'Visão geral',

  // Sempre existe: até o papel sem cotação e sem CVM tem o que mostrar (nome, research).
  disponivel: () => true,

  html(d, ctx) {
    const raio = Array.isArray(d.ficha?.raioX) ? d.ficha.raioX.filter((x) => x?.texto) : [];
    const preco = cartaoPreco(d, ctx);
    const topo = raio.length ? `<div class="grade g-2-1 ac-vg-topo">${preco}${cartaoRaioX(raio, d)}</div>` : preco;
    const destaques = d.linha?.indicadores ? cartaoDestaques(d, ctx) : '';
    const baixo = [cartaoRetornos(d, ctx), cartaoFatores(d)].filter(Boolean);
    const rodape = baixo.length === 2 ? `<div class="grade g-2-1 ac-vg-baixo">${baixo.join('')}</div>` : baixo.join('');
    return `<div class="ac-vg">${faixaDoTopo(d, ctx)}${topo}${destaques}${rodape}</div>`;
  },

  montar(raiz, d, ctx) {
    const limpezas = [ligarAjudas(raiz)];

    // ---- Radar de fatores.
    const lugarDoRadar = raiz.querySelector('[data-ac-vg-radar]');
    if (lugarDoRadar) {
      limpezas.push(radar(lugarDoRadar, {
        eixos: FATORES,
        series: [{ nome: ctx.papel, cor: 'var(--brand-vivo)', valores: d.linha.fatores }],
        altura: 250,
      }));
    }

    // ---- Gráfico de preço.
    const lugar = raiz.querySelector('[data-ac-vg-grafico]');
    const pa = d.precoAjustado;
    let limparGrafico = null;
    if (lugar && pa?.d?.length > 1) {
      const datas = pa.d;
      const extras = seriesExtras(d);
      const periodoValido = (id) => {
        const p = PERIODOS_GRAFICO.find((x) => x.id === id);
        return p && periodoCabe(datas, p) ? p : null;
      };
      // Sem o período lembrado no histórico, vale o maior que cabe; sem nenhum, a série inteira.
      const lembrado = lerPreferencia('visao.periodo', PADRAO_PERIODO);
      let periodo = periodoValido(PERIODO_ANTIGO[lembrado] || lembrado)
        || [...PERIODOS_GRAFICO].reverse().find((p) => periodoCabe(datas, p))
        || null;
      const guardados = lerPreferencia('visao.extras', []);
      const ligados = new Set((Array.isArray(guardados) ? guardados : []).filter((x) => extras[x]));

      const campoVar = raiz.querySelector('[data-ac-vg-var]');
      const campoNota = raiz.querySelector('[data-ac-vg-var-nota]');
      const campoBase = raiz.querySelector('[data-ac-vg-base]');

      const recadoCurto = campoBase?.innerHTML || '';
      // Cada desenho tem a sua vez: o 10A que ainda baixa não desenha por cima do 1M clicado depois.
      let vez = 0;
      const desenhar = async () => {
        const minha = ++vez;
        const longo = !!periodo?.longo;
        let fonte = { datas, c: pa.c, extras, arq: null, emenda: null };
        if (longo) {
          if (campoNota) campoNota.textContent = 'carregando o histórico…';
          const longa = await serieLonga(pa, extras, ligados);
          if (minha !== vez || !lugar.isConnected) return;
          if (longa) fonte = longa;
        }
        const D = fonte.datas;
        const C = fonte.c;
        const fim = D.length - 1;
        // O início é o mesmo pregão que o servidor usa para o retorno da janela.
        let i0 = 0;
        if (periodo) i0 = Math.max(0, indiceAte(D, corteDoPeriodo(D[fim], periodo)));
        // Na janela longa o papel pode estrear depois do corte: começa no primeiro pregão com preço.
        if (longo) while (i0 < fim && !(C[i0] > 0)) i0 += 1;
        const janela = D.slice(i0);
        const recorte = (v) => v.slice(i0);
        // "Com proventos" é da base (2020 em diante): fora das janelas longas.
        const ativos = extrasDoVisual().filter((x) => ligados.has(x.id) && fonte.extras[x.id]);
        const base100 = ativos.length > 0;
        const rebase = (v) => {
          const primeiro = v.find((x) => x > 0);
          return primeiro ? v.map((x) => (x > 0 ? (x / primeiro) * 100 : null)) : v.map(() => null);
        };

        const series = [{
          nome: ctx.papel,
          cor: corDoTema('--brand-vivo', '#5c6bf5'),
          valores: base100 ? rebase(recorte(C)) : recorte(C),
          largura: 2,
          // Visual novo: a série em foco ganha a área do preview (degradê da tinta a zero).
          area: visualNovo(),
          formatar: base100 ? dicaBase : (v) => fmt.moeda(v),
        }];
        for (const x of ativos) {
          series.push({
            nome: x.id === 'total' ? `${ctx.papel} com proventos` : x.id === 'ibov' ? (longo ? 'Ibovespa' : 'Ibovespa (BOVA11)') : 'CDI',
            cor: corDoTema(x.variavel),
            valores: rebase(recorte(fonte.extras[x.id])),
            tracejada: x.tracejada ?? x.id === 'cdi',
            formatar: dicaBase,
          });
        }

        limparGrafico?.();
        limparGrafico = graficoTempo(lugar, {
          datas: janela,
          series,
          altura: 300,
          formatar: base100 ? dicaBase : (v) => fmt.moeda(v),
          formatarEixo: base100 ? eixoBase : eixoPreco,
          // Em meses curtos o eixo repetiria "set/26": vai a data; em dez anos ou mais, só o ano.
          formatarData: longo ? (iso) => String(iso).slice(0, 4) : periodo && periodo.meses != null && periodo.meses <= 3 ? fmt.dataCurta : fmt.mesAno,
        });

        // Número herói: a variação do papel no período desenhado.
        const a = C[i0];
        const b = C[fim];
        const variacao = a > 0 && b > 0 ? b / a - 1 : null;
        if (campoVar) {
          campoVar.textContent = fin(variacao) ? fmt.pct(variacao, 2) : '–';
          campoVar.className = `ac-vg-heroi-valor num ${fin(variacao) ? fmt.classeSinal(variacao) : 'mudo-2'}`;
        }
        if (campoNota) {
          // Janela longa que o histórico não alcança (estreia depois do corte, ou arquivo que não veio): diz desde quando.
          const corte = periodo ? corteDoPeriodo(D[fim], periodo) : null;
          const desde = longo && (periodo.chave === 'max' || D[i0] > somarDias(corte, FOLGA_INICIO_DIAS));
          const notas = longo ? herdados(fonte.arq, D[i0]) : [];
          campoNota.textContent = fin(variacao)
            ? [`${desde ? `desde ${fmt.data(D[i0])}` : periodo ? `em ${periodo.id}` : 'no histórico'} · ${fmt.moeda(a)} em ${fmt.data(D[i0])}`, ...notas].join(' · ')
            : '';
        }
        if (campoBase) {
          campoBase.hidden = !base100;
          campoBase.innerHTML = longo && fonte.emenda
            ? recado(`Base 100 no primeiro pregão do período. Antes de ${fmt.data(fonte.emenda)}, preço do histórico desde 1995 (COTAHIST da B3), na escala da base. Ibovespa pelo índice da B3. Sem a série com proventos, que começa em 2020.`)
            : recadoCurto;
        }

        for (const botao of raiz.querySelectorAll('[data-ac-vg-periodo]')) {
          botao.classList.toggle('ativo', !!periodo && botao.dataset.acVgPeriodo === periodo.id);
        }
        for (const botao of raiz.querySelectorAll('[data-ac-vg-extra]')) {
          const id = botao.dataset.acVgExtra;
          const ligado = ligados.has(id) && !!fonte.extras[id];
          botao.classList.toggle('ativa', ligado);
          botao.setAttribute('aria-pressed', String(ligado));
          const fora = longo && id === 'total';
          botao.disabled = fora;
          botao.title = fora ? 'A série com proventos começa em 2020: fica de fora no 10A e no Máx' : '';
        }
      };

      const aoClicarNoGrafico = (ev) => {
        const p = ev.target.closest('[data-ac-vg-periodo]');
        if (p && !p.disabled) {
          periodo = periodoValido(p.dataset.acVgPeriodo) || periodo;
          gravarPreferencia('visao.periodo', periodo?.id || null);
          desenhar();
          return;
        }
        const x = ev.target.closest('[data-ac-vg-extra]');
        if (x && !x.disabled) {
          const id = x.dataset.acVgExtra;
          if (ligados.has(id)) ligados.delete(id); else ligados.add(id);
          gravarPreferencia('visao.extras', [...ligados]);
          desenhar();
        }
      };
      const cartao = lugar.closest('.ac-vg-preco');
      cartao.addEventListener('click', aoClicarNoGrafico);
      limpezas.push(() => cartao.removeEventListener('click', aoClicarNoGrafico));
      desenhar();
    }

    // ---- Atalho para a aba de indicadores e as frases neutras do raio-X.
    const aoIr = (ev) => {
      const ir = ev.target.closest('[data-ac-vg-ir]');
      if (ir && raiz.contains(ir)) { ctx.irParaAba?.(ir.dataset.acVgIr); return; }
      const mais = ev.target.closest('[data-ac-vg-raio]');
      if (mais && raiz.contains(mais)) {
        const abrir = mais.getAttribute('aria-expanded') !== 'true';
        for (const li of raiz.querySelectorAll('[data-ac-vg-raio-extra]')) li.hidden = !abrir;
        mais.setAttribute('aria-expanded', String(abrir));
        mais.textContent = abrir ? mais.dataset.menos : mais.dataset.mais;
      }
    };
    raiz.addEventListener('click', aoIr);
    limpezas.push(() => raiz.removeEventListener('click', aoIr));

    return () => {
      limparGrafico?.();
      for (const fn of limpezas) { try { fn?.(); } catch { /* ok */ } }
    };
  },
};

// Para o teste e para quem precisar da mesma régua dos retornos.
export { retornosDaSerie, menosMeses, indiceAte };
