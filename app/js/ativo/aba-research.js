// Aba Research da página da empresa: o que as casas de análise dizem.
//
// É o conteúdo da tela Ativo antiga (app/js/views/ativo.js) para empresa com
// research, trazido para a página nova sem perder regra nenhuma. A ordem
// continua a de importância: primeiro o consenso das casas hoje, depois como
// esse consenso se moveu ao longo do tempo contra o preço, o lucro que elas
// projetam e, por fim, a palavra de cada casa e os relatórios. É a ordem em
// que a pergunta costuma ser feita na mesa. Os comentários de cada regra
// vieram junto, porque são eles que dizem por que o número é esse.
//
// O que era da tela antiga e mudou de lugar: múltiplos correntes, EBITDA e
// dívida líquida estão na aba Indicadores (com o motivo da financeira no
// catálogo), a tabela de pares na aba Pares e os fundamentos na aba
// Resultados. Aqui fica o P/L corrente só como régua do P/L projetado.

import * as fmt from '../fmt.js';
import { esc, toast } from '../ui.js';
import { abrirRelatorio as abrirDocumento } from './relatorios.js';
import { graficoTempo } from '../charts.js';
import { corDoTema } from './graficos.js';
import { indicadorHtml, formatarIndicador } from './catalogo.js';
import { recado } from './comum.js';

const fin = Number.isFinite;

/*
 * Uma cor por casa, por variável do tema (--ac-casa-1 a 8, definidas em
 * ativo-research.css). A tela antiga gravava hexadecimal fixo e desenhava o
 * preço quase branco, que some no fundo do tema claro. O graficoTempo grava a
 * cor em atributo, onde variável CSS não vale: ela é resolvida na hora de
 * desenhar, e a troca de tema redesenha a tela inteira.
 */
const CORES_DAS_CASAS = 8;
const RESERVA_DAS_CASAS = ['#5c6bf5', '#35d6a4', '#e3b341', '#f2724b', '#c8385a', '#8b7cf6', '#3ba9d4', '#9aa4bf'];
const varDaCasa = (i) => `--ac-casa-${(i % CORES_DAS_CASAS) + 1}`;

/*
 * O preço-alvo vale até ser revisado, então a série é em degrau.
 *
 * Ligar os pontos de duas publicações com uma reta inventaria uma trajetória
 * que a casa nunca disse. O degrau mostra o que ela de fato sustentava em cada
 * dia: o último número publicado, até publicar outro.
 */
function serieEmDegrau(datas, publicacoes) {
  // As publicações já chegam encaixadas no calendário por `alinharAoCalendario`.
  const porData = new Map(publicacoes.map((p) => [p.dt, p.precoAlvo]));
  const valores = [];
  let atual = null;
  for (const d of datas) {
    if (porData.has(d)) atual = porData.get(d);
    valores.push(atual);
  }
  return valores;
}

/** Alinha as publicações ao calendário do preço, empurrando para o pregão seguinte. */
function alinharAoCalendario(datas, publicacoes) {
  const ordenadas = [...publicacoes].sort((a, b) => (a.dt < b.dt ? -1 : 1));
  const saida = [];
  let i = 0;
  for (const p of ordenadas) {
    while (i < datas.length && datas[i] < p.dt) i++;
    if (i >= datas.length) break;
    saida.push({ dt: datas[i], precoAlvo: p.precoAlvo });
  }
  return saida;
}

/*
 * A base de preço parada é dita no cabeçalho da página (pagina.js), com a
 * mesma tolerância de três pregões da tela antiga: vale para o potencial e o
 * P/L projetado daqui e para todo o resto da página, então não se repete em
 * cada aba.
 */

/** Série de preço, papel e último fechamento, com o que a página já resolveu em `ctx`. */
function contexto(d, ctx) {
  // A série bruta da B3, e não a ajustada: o preço-alvo é publicado na escala
  // de preço da data, e é contra essa escala que ele tem de ser desenhado.
  const serie = d?.precos?.d?.length ? d.precos : { d: [], c: [] };
  const ultimo = serie.c?.length ? serie.c[serie.c.length - 1] : null;
  return {
    serie,
    papel: serie.ticker || ctx?.papel || d?.linha?.ticker || null,
    precoAtual: fin(ctx?.precoAtual) ? ctx.precoAtual : (fin(ultimo) ? ultimo : null),
    precoEm: serie.ultimaData || d?.dataPreco || null,
    // Na PETR3 os relatórios são da PETR4 (ativo.principal): o alvo é de outro papel.
    principal: d?.ativo?.principal && serie.ticker && d.ativo.principal !== serie.ticker ? d.ativo.principal : null,
  };
}

/** Casas com preço-alvo em real no gráfico, na ordem da primeira publicação: define a cor de cada uma. */
function casasDoGrafico(a) {
  return [...new Set((a.alvoNoTempo || []).map((p) => p.casa))];
}

// ===========================================================================
// Consenso
// ===========================================================================

function faixaConsenso(a, precoAtual, precoEm, principal) {
  const c = a.consenso;
  const upside = fin(c.alvoMediano) && precoAtual ? c.alvoMediano / precoAtual - 1 : null;
  const total = c.compra + c.neutro + c.venda;
  const barra = (n, classe) => (total ? `<span class="ati-fatia ${classe}" style="flex:${n}"></span>` : '');
  /*
   * O que ficou fora da mediana é dito ao lado dela: alvo em dólar (ADR) e
   * alvo fora da escala do papel (atribuição errada no acervo). Os dois
   * continuam na tabela por casa; só não entram na conta.
   */
  const fora = [
    c.alvoEmOutraMoeda ? `${c.alvoEmOutraMoeda} em dólar, fora` : '',
    c.foraDeEscala ? `${c.foraDeEscala} fora de escala, fora` : '',
  ].filter(Boolean).map((t) => ` · ${t}`).join('');

  /*
   * Alvo e potencial já estão no cabeçalho: aqui o potencial é o herói e o
   * resto (dispersão, placar, cobertura) vai numa linha só, de peso menor.
   */
  const secundarios = [
    fin(c.alvoMinimo) ? `alvos de ${fmt.moeda(c.alvoMinimo)} a ${fmt.moeda(c.alvoMaximo)}` : '',
    `${c.compra} compra, ${c.neutro} neutro, ${c.venda} venda`,
    `${fmt.numero(a.cobertura.documentos, 0)} relatórios de ${a.cobertura.casas.length} casas desde ${fmt.data(a.cobertura.primeiro)}`,
    c.maisRecente ? `último em ${fmt.data(c.maisRecente)}` : '',
  ].filter(Boolean).join(' · ');

  return `<div class="cartao">
    <div class="cartao-cabeca"><h3>Consenso</h3>
      <span class="rotulo">a última palavra de cada casa, dentro de um ano</span></div>
    <div class="faixa-kpi">
      <div class="kpi ac-rs-heroi"><span class="kpi-rotulo">Potencial</span>
        <span class="kpi-valor ${upside === null ? '' : fmt.classeSinal(upside)}">${upside === null ? '–' : fmt.pct(upside, 1)}</span>
        <span class="kpi-nota">${fin(c.alvoMediano) ? `alvo mediano ${fmt.moeda(c.alvoMediano)}` : 'sem alvo'}${precoAtual ? ` sobre ${fmt.moeda(precoAtual)}${precoEm ? ` (${fmt.dataCurta(precoEm)})` : ''}` : ', sem cotação'}</span>
        <span class="kpi-nota">${c.comPrecoAlvo} de ${c.casas} casas com alvo${fora}</span></div>
    </div>
    <p class="ac-rs-secundario">${esc(secundarios)}</p>
    ${principal ? recado(`Os relatórios cobrem ${principal}: os alvos são desse papel.`) : ''}
    ${total ? `<div class="ati-barra" title="${esc(`${c.compra} compra, ${c.neutro} neutro, ${c.venda} venda`)}">${barra(c.compra, 'compra')}${barra(c.neutro, 'neutro')}${barra(c.venda, 'venda')}</div>` : ''}
  </div>`;
}

// ===========================================================================
// Preço-alvo no tempo
// ===========================================================================

function blocoAlvos(grafico, papel, temSerie) {
  // Sem o que desenhar, o cartão diz por quê, e a explicação do degrau e da legenda não tem a que se referir.
  const corpo = grafico.vazio
    ? `<div class="vazio ac-grafico-vazio"><p>${esc(grafico.vazio)}</p></div>`
    : `<div class="ac-rs-alvos"></div>
      <div class="legenda ac-legenda ac-rs-legenda"></div>
      ${recado('Alvos em degrau: cada um vale até a revisão.')}`;
  // Degrau e não reta: ligar duas publicações inventaria uma trajetória que a casa nunca disse.
  return `<div class="cartao">
    <div class="cartao-cabeca"><h3>Preço-alvo de cada casa contra o preço</h3>
      <span class="rotulo">${temSerie && papel ? `preço de ${esc(papel)}` : 'sem série de preço'}</span></div>
    <div class="cartao-corpo">${corpo}</div>
  </div>`;
}

/** Datas e séries do gráfico, com a cor como variável do tema (resolvida ao desenhar). */
function dadosDoGrafico(a, serie, papel) {
  if (!serie?.d?.length) return { vazio: 'Sem série de preço para este papel no COTAHIST.' };
  if (!a.alvoNoTempo?.length) {
    return { vazio: 'Nenhuma casa com preço-alvo em real no acervo: alvo em dólar e alvo fora de escala não entram no gráfico, que tem eixo em reais.' };
  }
  const desde = a.alvoNoTempo[0]?.dt || serie.d[0];
  const corte = serie.d.findIndex((d) => d >= desde);
  // Cinco pregões antes da primeira publicação, para o primeiro degrau não nascer colado na borda.
  const inicio = corte < 0 ? Math.max(0, serie.d.length - 5) : Math.max(0, corte - 5);
  const datas = serie.d.slice(inicio);
  const precos = serie.c.slice(inicio);

  const series = [
    { nome: papel || 'Preço', variavel: '--txt', reserva: '#e6e9f5', valores: precos, largura: 2.2 },
    ...casasDoGrafico(a).map((casa, i) => ({
      nome: casa,
      variavel: varDaCasa(i),
      reserva: RESERVA_DAS_CASAS[i % CORES_DAS_CASAS],
      valores: serieEmDegrau(datas, alinharAoCalendario(datas, a.alvoNoTempo.filter((p) => p.casa === casa))),
      tracejada: true,
    })),
  ];
  return { datas, series };
}

function legendaDoGrafico(series, ocultas) {
  return series.map((s, i) => `<button type="button" class="legenda-item${ocultas.has(i) ? ' desligado' : ''}" data-serie="${i}" aria-pressed="${ocultas.has(i) ? 'false' : 'true'}">
      <span class="legenda-marca${s.tracejada ? ' ac-marca-tracejada' : ''}" style="background:var(${s.variavel})"></span>${esc(s.nome)}</button>`).join('');
}

// ===========================================================================
// P/L projetado
// ===========================================================================

/*
 * Múltiplos: o que a empresa custa hoje e o que custa contra o que projetam.
 *
 * O P/L corrente vem dos últimos doze meses publicados, não do último ano
 * fechado, que pode estar oito meses atrás. O P/L projetado é o preço de hoje
 * dividido pelo lucro por ação que as casas esperam para cada ano: é a conta
 * que responde "quanto estou pagando pelo lucro que ainda vem".
 */
function blocoProjecoes(d, precoAtual) {
  const a = d.ativo;
  const linha = d.linha || null;
  const indicadores = linha?.indicadores || {};
  const base = linha?.baseIndicadores;

  const futuros = (a.projecoes || [])
    .filter((p) => fin(p.epsMediano) && p.epsMediano > 0 && fin(precoAtual))
    .slice(0, 3);
  const cartoesFuturos = futuros.map((p) => {
    // Quem sustenta a mediana vai no hover: com uma casa só, é a opinião dela, não um consenso.
    const quem = (p.porCasa || [])
      .filter((c) => fin(c.eps))
      .map((c) => `${c.casa}: ${fmt.moeda(c.eps)} por ação${c.dt ? `, em ${fmt.data(c.dt)}` : ''}`)
      .join('; ');
    return `<div class="kpi"${quem ? ` title="${esc(quem)}"` : ''}><span class="kpi-rotulo">P/L ${p.ano}E</span>
      <span class="kpi-valor">${formatarIndicador('pl', precoAtual / p.epsMediano)}</span>
      <span class="kpi-nota">lucro de ${fmt.moeda(p.epsMediano)} por ação, ${p.casas} ${p.casas === 1 ? 'casa' : 'casas'}</span></div>`;
  }).join('');

  /*
   * Um trimestre fora da curva sequestra o múltiplo, e o múltiplo não avisa.
   *
   * A Klabin aparece a 43 vezes lucro por causa de um trimestre de perda
   * cambial, e a Vitru a 1,9 por causa de um ganho não recorrente. Os dois
   * números estão certos e nenhum dos dois descreve a empresa; quem lê
   * precisa saber disso sem ter que abrir a tabela trimestral. Aqui só o
   * aviso do lucro, que é o do P/L; o do EBIT acompanha o EV/EBITDA, na aba
   * Indicadores.
   */
  const dist = linha?.distorcoes?.lucro;
  const distorcido = dist && fin(dist.fatia)
    ? `O trimestre encerrado em ${fmt.data(dist.fim)} responde por ${fmt.pct(dist.fatia, 0, false)} do lucro dos doze meses, então o P/L do período diz mais sobre esse trimestre do que sobre a empresa.`
    : '';

  // Projeção existe mas não há fechamento: dizer que ninguém projeta seria falso.
  const projetam = (a.projecoes || []).some((p) => fin(p.epsMediano) && p.epsMediano > 0);
  // Sem P/L corrente e sem projeção, o cartão seria um traço e uma frase: não entra.
  /*
   * indicadores.pl é valor de mercado sobre lucro, ou seja, preço sobre o LPA
   * do papel cotado (lpaPapel). O EPS das casas é por ação em circulação, a base
   * de indicadores.lpa: pôr os dois lado a lado exige o corrente nessa base.
   */
  const plCorrente = fin(indicadores.lpa) && indicadores.lpa > 0 && fin(precoAtual)
    ? precoAtual / indicadores.lpa
    : indicadores.pl;
  if (!fin(plCorrente) && !projetam) return '';

  const lucro = indicadores.lucro12m;
  const notaCorrente = fin(lucro)
    ? `lucro de ${formatarIndicador('lucro12m', lucro)}`
    : linha?.temFundamentos === false ? 'sem demonstrações na CVM' : 'sem lucro publicado no período';
  const rotuloBase = base?.tipo === '12 meses'
    ? `últimos 12 meses publicados${base.fim ? ` até ${fmt.data(base.fim)}` : ''}`
    : base?.tipo ? `último exercício${base.fim ? `, encerrado em ${fmt.data(base.fim)}` : ''}` : '';

  const textos = [
    fin(plCorrente) && plCorrente !== indicadores.pl
      ? `P/L corrente: ${fmt.moeda(precoAtual)} sobre o lucro por ação de ${fmt.moeda(indicadores.lpa)}, a mesma base das projeções.`
      : fin(plCorrente) ? 'P/L corrente sobre o lucro dos controladores publicado na CVM.' : '',
    futuros.length
      ? `O P/L projetado usa o lucro por ação mediano das casas que publicam projeção, contra o fechamento de ${fmt.moeda(precoAtual)}.`
      : projetam
        ? 'As casas publicam projeção de lucro por ação, mas não há fechamento na base para dividir.'
        : 'Nenhuma casa do acervo publica projeção de lucro por ação para este papel.',
    distorcido,
  ].filter(Boolean).join(' ');

  return `<div class="cartao">
    <div class="cartao-cabeca"><h3>P/L projetado</h3>
      ${rotuloBase ? `<span class="rotulo">corrente: ${esc(rotuloBase)}</span>` : ''}</div>
    <div class="faixa-kpi">
      <div class="kpi"><span class="kpi-rotulo">P/L corrente</span>
        <span class="kpi-valor">${plCorrente !== indicadores.pl ? formatarIndicador('pl', plCorrente) : indicadorHtml('pl', indicadores.pl, { linha, motivos: d.ficha?.motivos })}</span>
        <span class="kpi-nota">${esc(notaCorrente)}</span></div>
      ${cartoesFuturos}
    </div>
    <div class="ac-rs-rodape">${recado(textos)}</div>
  </div>`;
}

// ===========================================================================
// A palavra de cada casa
// ===========================================================================

/*
 * Link para o relatório original.
 *
 * Com o Drive para Desktop montado, a rota serve o PDF direto; em produção ela
 * redireciona para a busca do Drive pelo nome do arquivo, e quem abre é a conta
 * de quem clicou. O acervo é research de terceiros e não vira arquivo público
 * em nenhum dos dois casos.
 */
const abrirRelatorio = (chave, rotulo = 'abrir') => (chave
  ? `<button type="button" class="btn btn-p btn-fantasma ati-abrir" data-relatorio="${esc(chave)}" title="Abrir relatório original">${rotulo}</button>`
  : '');

function tabelaCasas(a, principal) {
  if (!a.porCasa?.length) return '';
  /*
   * A moeda do relatório aparece na linha, e a que não é real fica marcada.
   *
   * Casa que cobre a ADR publica em dólar: o Itaú deu à Vale alvo 18 contra
   * preço 13,78, que são dólares do papel em Nova York. Escrever "R$ 18" ali
   * seria mentira, e o número já fica de fora da mediana por isso. A linha
   * continua na tabela porque a opinião vale; só não se soma com as outras.
   */
  const emReais = (c) => (c.moeda || 'BRL') === 'BRL';
  const valor = (v, c) => {
    if (!fin(v)) return '–';
    return emReais(c) ? fmt.moeda(v) : `US$ ${fmt.numero(v)}`;
  };
  // Recomendação em texto neutro; a cor fica só para a casa que destoa da maioria.
  const placar = { compra: a.consenso?.compra || 0, neutro: a.consenso?.neutro || 0, venda: a.consenso?.venda || 0 };
  const maioria = Object.keys(placar).sort((x, y) => placar[y] - placar[x])[0];
  const cores = new Map(casasDoGrafico(a).map((casa, i) => [casa, varDaCasa(i)]));

  /*
   * O preço da linha é o fechamento da B3 na data, não o que a casa imprimiu.
   *
   * Um em cada vinte relatórios traz preço mal extraído, e o erro caía inteiro
   * no potencial. Em papel sem série na base (ADR, empresa de fora) sobra o
   * número do documento, que ali é a única fonte que existe.
   */
  const linhas = a.porCasa.map((c) => {
    const ref = emReais(c) ? (c.precoNaData ?? c.preco) : c.preco;
    /*
     * Alvo fora da escala do papel é atribuição errada, não opinião.
     *
     * O servidor já o tira do consenso e do gráfico (faixa aceita de 0,25 a 6
     * vezes o fechamento da data). Aqui a linha fica, esmaecida, com o alvo
     * que o documento traz; o potencial vira traço, porque um -75% calculado
     * sobre um relatório de outra empresa é número errado com cara de certo.
     */
    const fora = c.foraDeEscala;
    // Alvo de outro papel contra o fechamento deste não é potencial de nada.
    const up = !fora && !principal && fin(c.precoAlvo) && fin(ref) ? c.precoAlvo / ref - 1 : null;
    const rot = { compra: 'Compra', neutro: 'Neutro', venda: 'Venda' }[c.rating] || '–';
    const classe = !emReais(c) ? 'ati-outra-moeda' : fora ? 'ac-rs-fora' : '';
    const cor = cores.get(c.casa);
    const motivoFora = fora
      ? `alvo de ${valor(c.precoAlvo, c)} contra ${fmt.moeda(fora.precoNaData ?? ref)} de fechamento na data, fora da faixa de 0,25 a 6 vezes que o acervo aceita: provável atribuição errada, fica fora do consenso e do gráfico`
      : '';
    return `<tr${classe ? ` class="${classe}"` : ''}>
      <td class="txt texto">${cor ? `<span class="ac-rs-cor" style="background:var(${cor})"></span>` : '<span class="ac-rs-cor"></span>'}<b>${esc(c.casa)}</b>${emReais(c) ? '' : '<span class="ac-rs-marca" title="publicado em dólar, sobre a ADR: fica fora da mediana">ADR</span>'}${fora ? `<span class="ac-rs-marca" title="${esc(motivoFora)}">fora de escala</span>` : ''}</td>
      <td class="txt texto"><span class="ati-selo ${c.rating && c.rating !== maioria ? c.rating : 'sem'}">${rot}</span>${c.ratingBruto && rot !== c.ratingBruto ? `<span class="ac-rs-bruto">${esc(c.ratingBruto)}</span>` : ''}</td>
      <td>${valor(c.precoAlvo, c)}</td>
      <td>${valor(ref, c)}</td>
      <td class="${up === null ? '' : fmt.classeSinal(up)}">${up === null ? (fora ? `<span class="ac-traco" title="${esc(motivoFora)}">–</span>` : principal ? `<span class="ac-traco" title="${esc(`alvo de ${principal}, preço deste papel`)}">–</span>` : '–') : fmt.pct(up, 1)}</td>
      <td>${fmt.data(c.dt)}</td>
      <td>${abrirRelatorio(c.chave)}</td>
    </tr>`;
  }).join('');

  return `<div class="cartao">
    <div class="cartao-cabeca"><h3>A palavra mais recente de cada casa</h3>
      <span class="rotulo">potencial sobre o fechamento da B3 na data</span></div>
    <div class="tabela-envolve"><table class="tabela">
      <thead><tr><th class="txt">Casa</th><th class="txt">Recomendação</th><th>Preço-alvo</th><th>Preço na data</th><th>Potencial</th><th>Data</th><th></th></tr></thead>
      <tbody>${linhas}</tbody>
    </table></div>
  </div>`;
}

// ===========================================================================
// Relatórios
// ===========================================================================

// Dez abrem a lista sem empurrar a página; o resto fica a um clique.
const DOCUMENTOS_VISIVEIS = 10;

function linhasDocumentos(docs) {
  return docs.map((d) => `<tr>
    <td>${fmt.data(d.dt)}</td>
    <td class="txt texto"><b>${esc(d.casa)}</b></td>
    <td class="txt texto">${esc(d.alvo)}</td>
    <td>${abrirRelatorio(d.chave)}</td>
  </tr>`).join('');
}

function listaDocumentos(a) {
  const todos = a.documentos || [];
  const docs = todos.slice(0, DOCUMENTOS_VISIVEIS);
  const sobra = todos.length - docs.length;
  return `<div class="cartao">
    <div class="cartao-cabeca"><h3>Relatórios no acervo</h3>
      <span class="rotulo">${a.cobertura.documentos} documentos, de ${fmt.data(a.cobertura.primeiro)} a ${fmt.data(a.cobertura.ultimo)}</span></div>
    <div class="tabela-envolve"><table class="tabela">
      <thead><tr><th>Data</th><th class="txt">Casa</th><th class="txt">Documento</th><th></th></tr></thead>
      <tbody class="ac-rs-docs">${linhasDocumentos(docs)}</tbody>
    </table></div>
    ${sobra > 0 ? `<div class="ac-rs-rodape ac-rs-rodape-docs">
      <span class="ac-rs-contagem">Mostrando os ${docs.length} mais recentes.</span>
      <button type="button" class="btn btn-p btn-fantasma ac-rs-mais">Mostrar todos os ${fmt.numero(todos.length, 0)}</button>
    </div>` : ''}
  </div>`;
}

// ===========================================================================
// Aba
// ===========================================================================

function ouvir(elemento, evento, manipulador) {
  if (!elemento) return () => {};
  elemento.addEventListener(evento, manipulador);
  return () => elemento.removeEventListener(evento, manipulador);
}

export default {
  id: 'research',
  rotulo: 'Research',

  // Empresa sem nenhum relatório atribuído no acervo: a aba some.
  disponivel: (d) => !!d?.ativo?.encontrado,

  html(d, ctx) {
    const a = d?.ativo;
    if (!a?.encontrado) return '';
    const { serie, papel, precoAtual, precoEm, principal } = contexto(d, ctx);
    return `<div class="grade ac-rs">
      ${faixaConsenso(a, precoAtual, precoEm, principal)}
      ${blocoAlvos(dadosDoGrafico(a, serie, papel), papel, !!serie.d.length)}
      ${blocoProjecoes(d, precoAtual)}
      ${tabelaCasas(a, principal)}
      ${listaDocumentos(a)}
    </div>`;
  },

  montar(raiz, d, ctx) {
    const a = d?.ativo;
    const caixa = raiz?.querySelector('.ac-rs');
    if (!a?.encontrado || !caixa) return () => {};
    const limpezas = [];
    limpezas.push(ouvir(caixa, 'click', async (ev) => {
      const botao = ev.target.closest('[data-relatorio]');
      if (!botao || botao.disabled) return;
      botao.disabled = true;
      try { await abrirDocumento(botao.dataset.relatorio); }
      catch (erro) { toast(erro.message, 'erro'); }
      finally { botao.disabled = false; }
    }));
    const { serie, papel } = contexto(d, ctx);

    const alvo = caixa.querySelector('.ac-rs-alvos');
    const legenda = caixa.querySelector('.ac-rs-legenda');
    const grafico = dadosDoGrafico(a, serie, papel);
    let limparGrafico = null;

    if (!grafico.vazio && alvo) {
      /*
       * Esconder uma casa redesenha o gráfico, e o eixo acompanha as linhas
       * visíveis: a casa com alvo fora da curva das outras deixa de achatar
       * o resto quando sai.
       */
      const ocultas = new Set();
      const desenhar = () => {
        limparGrafico?.();
        limparGrafico = graficoTempo(alvo, {
          datas: grafico.datas,
          series: grafico.series.map((s, i) => ({ ...s, cor: corDoTema(s.variavel, s.reserva), oculta: ocultas.has(i) })),
          altura: 320,
          formatar: (v) => fmt.moeda(v),
          formatarEixo: (v) => fmt.moedaCurta(v),
        });
        if (legenda) legenda.innerHTML = legendaDoGrafico(grafico.series, ocultas);
      };
      desenhar();
      limpezas.push(ouvir(legenda, 'click', (ev) => {
        const botao = ev.target.closest('[data-serie]');
        if (!botao) return;
        const i = Number(botao.dataset.serie);
        if (ocultas.has(i)) ocultas.delete(i); else ocultas.add(i);
        desenhar();
        // A legenda foi reescrita: o foco volta ao mesmo botão, para quem navega pelo teclado.
        legenda.querySelector(`[data-serie="${i}"]`)?.focus();
      }));
    }

    // "Mostrar todos" completa a lista no lugar, sem redesenhar a aba.
    const mais = caixa.querySelector('.ac-rs-mais');
    limpezas.push(ouvir(mais, 'click', () => {
      const corpo = caixa.querySelector('.ac-rs-docs');
      if (corpo) corpo.innerHTML = linhasDocumentos(a.documentos || []);
      mais.closest('.ac-rs-rodape-docs')?.remove();
    }));

    return () => {
      limparGrafico?.();
      limpezas.forEach((f) => f());
    };
  },
};
