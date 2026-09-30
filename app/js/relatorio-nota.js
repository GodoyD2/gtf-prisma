// Relatório mensal em formato de nota de research, A4 retrato.
//
// Mesmos dados do deck 16:9: os dois consomem o objeto que sai de
// `montarRelatorio`. O que muda é a diagramação, e só ela. Se um número
// aparecer diferente entre os dois formatos, é bug, não escolha editorial.
//
// Aqui o conteúdo é **um fluxo só**, não uma lista de páginas. O navegador
// quebra onde precisa e o texto não tem como transbordar; o que se controla é
// onde NÃO pode quebrar (dentro de um quadro, dentro de uma tese). A versão
// anterior paginava à mão e bastou um racional mais longo para o texto invadir
// o rodapé.

import * as fmt from './fmt.js';
import {
  linhaAcumulada, barrasAtivos, miniLinha,
  esc, sinal, mesPorExtenso, rotuloBench, MOSTRA_YIELD, NOMES_LONGOS, CAPAS,
} from './relatorio.js';

const MARCA = '#202456';
/** Largura útil da coluna: 794 px de folha menos as duas margens de 58. */
const COLUNA = 678;

let quadro = 0;
const proximoQuadro = () => ++quadro;

/**
 * Bloco "Quadro N: título" com a peça dentro e a fonte declarada embaixo.
 *
 * `inteiro` diz se o quadro pode virar a página no meio. Gráfico não pode:
 * metade de uma curva não é informação. Tabela longa pode e deve, repetindo o
 * cabeçalho, senão ela é empurrada inteira para a página seguinte e deixa meia
 * folha em branco atrás.
 */
function bloco(titulo, conteudo, fonte, inteiro = true) {
  return `<div class="nota-quadro${inteiro ? ' inteiro' : ''}">
    <h4><span>Quadro ${proximoQuadro()}:</span> ${esc(titulo)}</h4>
    ${conteudo}
    ${fonte ? `<div class="nota-fonte">Fonte: ${esc(fonte)}</div>` : ''}
  </div>`;
}

const FONTE_PRECO = 'B3, série histórica oficial, ajustada por evento societário. Cálculo do Prisma.';
const FONTE_CALC = 'Cálculo do Prisma sobre a série diária da carteira.';

// ------------------------------------------------------------------ capa

function capa(d) {
  const nome = NOMES_LONGOS[d.carteira?.id] || d.carteira?.nome || '';
  const arte = CAPAS[d.carteira?.id];
  return `<div class="nota-capa">
    ${arte ? `<div class="arte" style="background-image:url('${arte}')"></div>` : ''}
    <div class="veu"></div>
    <div class="txt">
      <div class="eyebrow">Carteira recomendada</div>
      <h1>${esc(nome)}</h1>
      <div class="mes">${esc(mesPorExtenso(d.corte))}</div>
    </div>
    <div class="ficha">
      <div>Fechamento em <b>${esc(fmt.data(d.corte))}</b>, com as cotações de encerramento do pregão</div>
      <div>Frequência de atualização: <b>mensal</b> &middot; Perfil: <b>${esc(d.carteira?.perfil || 'agressivo')}</b></div>
      <div>Analista: <b>Eduardo Augusto Stumpp Curvo, CNPI</b></div>
    </div>
  </div>`;
}

// --------------------------------------------------------------- resumo

function resumo(d) {
  const nome = NOMES_LONGOS[d.carteira?.id] || d.carteira?.nome || '';
  const bench = rotuloBench(d);
  const mostraYield = MOSTRA_YIELD.has(d.carteira?.id);
  const lista = (arr) => arr.map((t) => esc(t)).join(', ');

  const bullets = [
    `A carteira ${esc(nome)} ${d.doMes >= 0 ? 'avançou' : 'recuou'} <strong>${fmt.pct(Math.abs(d.doMes), 2, false)}</strong>
     no período encerrado em ${esc(fmt.data(d.corte))}, contra ${d.doMesBench === null ? 'n/d' : fmt.pct(d.doMesBench, 2)} do ${esc(bench)}.
     No acumulado desde ${esc(fmt.data(d.pontos[0]?.dt))} o retorno é de <strong>${fmt.pct(d.acumulado, 2)}</strong>${
       d.spread === null ? '' : `, ${d.spread >= 0 ? 'à frente' : 'atrás'} do índice de referência em <strong>${fmt.numero(Math.abs(d.spread) * 100, 2)}pp</strong>`}.`,

    d.entrou.length || d.saiu.length
      ? `No rebalanceamento do mês ${d.entrou.length ? `entram <strong>${lista(d.entrou)}</strong>` : 'não houve entrada'}
         e ${d.saiu.length ? `saem <strong>${lista(d.saiu)}</strong>` : 'não houve saída'}.
         A carteira segue com ${d.composicao.length} ativos, reconstruída integralmente com as cotações de fechamento do dia.`
      : `A composição foi mantida sem alteração, com ${d.composicao.length} ativos.`,

    mostraYield
      ? `O dividend yield dos últimos doze meses é de <strong>${fmt.pct(d.dy12m, 2, false)}</strong>, equivalente a
         ${fmt.moeda(d.proventos12m, true)} recebidos no período, dos quais ${fmt.moeda(d.proventosNoMes, true)} no mês.`
      : `A volatilidade anualizada é de ${Number.isFinite(d.painel?.volatilidade) ? fmt.pct(d.painel.volatilidade, 1, false) : 'n/d'},
         com índice de Sharpe de ${Number.isFinite(d.painel?.sharpe) ? fmt.numero(d.painel.sharpe) : 'n/d'} e queda máxima de
         ${Number.isFinite(d.quedaMaxima) ? fmt.pct(d.quedaMaxima, 1) : 'n/d'} desde o início.`,
  ];

  return `<h2 class="nota-secao">Resumo</h2>
    <ul class="nota-bullets">${bullets.map((b) => `<li>${b}</li>`).join('')}</ul>`;
}

// ----------------------------------------------------------- desempenho

function desempenho(d) {
  const datas = d.pontos.map((p) => p.dt);
  const series = [{ nome: 'Carteira', cor: MARCA, valores: d.pontos.map((p) => p.acumulado), grossa: true }];
  if (d.bench?.serie?.c?.length) {
    const base = d.bench.serie.c[0];
    const porData = new Map(d.bench.serie.d.map((dt, i) => [dt, d.bench.serie.c[i]]));
    let ultimo = base;
    series.push({
      nome: rotuloBench(d),
      cor: '#c8385a',
      valores: datas.map((dt) => { const v = porData.get(dt); if (Number.isFinite(v)) ultimo = v; return ultimo / base - 1; }),
    });
  }

  return `<h2 class="nota-secao">Desempenho</h2>
    <div class="nota-numeros" style="grid-template-columns:repeat(${d.acumBench === null ? 2 : 3},1fr)">
      <div><div class="rot">No mês</div><div class="val ${sinal(d.doMes)}">${fmt.pct(d.doMes)}</div></div>
      <div><div class="rot">Acumulado</div><div class="val ${sinal(d.acumulado)}">${fmt.pct(d.acumulado)}</div></div>
      ${d.acumBench === null ? '' : `<div><div class="rot">${esc(rotuloBench(d))} no mesmo período</div><div class="val ${sinal(d.acumBench)}">${fmt.pct(d.acumBench)}</div></div>`}
    </div>
    <div class="nota-texto">
      <p>O gráfico compara a evolução da carteira com a do índice de referência desde a data de início, com proventos
      reinvestidos na data com. O retorno é time-weighted: o giro do rebalanceamento não entra como resultado.</p>
    </div>
    ${bloco('Retorno acumulado da carteira e do índice de referência',
      `<div class="nota-grafico" style="height:390px">${linhaAcumulada({
        datas, series, largura: COLUNA, altura: 390, janela: { de: d.anterior, ate: d.corte }, janelas: d.mensais,
      })}</div>`,
      `${FONTE_PRECO} As faixas alternadas são os meses, do rebalanceamento ao seguinte; a mais escura é o período deste relatório, e a linha tracejada horizontal fica no nível em que ele começou.`)}`;
}

// ------------------------------------------------------------ carteira

function carteira(d) {
  /*
   * A tabela da carteira nova não traz retorno do período.
   *
   * A coluna media o papel entre os dois rebalanceamentos, mas esta é a
   * composição que passa a valer agora: a maioria das linhas não estava na
   * carteira naquela janela, e o número aparecia colado a peso e preço da
   * posição, como se fosse resultado dela. O desempenho do período está na
   * seção de desempenho, medido sobre quem de fato o viveu.
   */
  const linhas = d.composicao.map((p) => `<tr>
      <td class="ticker">${esc(p.ticker)}</td>
      <td class="txt">${esc(p.nome || '')}</td>
      <td>${fmt.pct(p.peso, 1, false)}</td>
      <td>${fmt.moeda(p.preco ?? p.pm)}</td>
    </tr>`).join('');

  /*
   * O nome da empresa vem do `nomeDoTicker`, não da composição.
   *
   * A composição é a carteira NOVA: quem saiu não está nela e aparecia só com
   * o código, enquanto as entradas vinham com o nome por extenso. Uma lista
   * pela metade num documento que circula para cliente.
   */
  const troca = (arr, cor) => (arr.length
    ? `<ul class="nota-troca">${arr.map((t) => `<li>
        <b style="color:${cor}">${esc(t)}</b><span>${esc(d.nomeDoTicker?.(t) || '')}</span></li>`).join('')}</ul>`
    : '<p class="nota-troca-vazia">Nenhuma</p>');

  return `<h2 class="nota-secao nova-pagina">Carteira do mês</h2>
    <div class="nota-texto">
      <p>A carteira é reconstruída integralmente a cada primeiro dia útil do mês. As posições vigentes são encerradas
      no fechamento e a nova composição é montada com as cotações de encerramento do mesmo pregão.</p>
    </div>
    <div class="nota-trocas">
      <div><h5 class="entra">Entra</h5>${troca(d.entrou, 'var(--alta)')}</div>
      <div><h5 class="sai">Sai</h5>${troca(d.saiu, 'var(--baixa)')}</div>
    </div>
    ${bloco('Composição e peso alvo',
      `<table class="nota-tabela">
        <thead><tr><th>Ativo</th><th style="text-align:left">Empresa</th><th>Peso</th><th>Preço de entrada</th></tr></thead>
        <tbody>${linhas}</tbody>
        <tfoot><tr><td>Total</td><td></td><td>100,0%</td><td></td></tr></tfoot>
      </table>`, FONTE_PRECO, false)}`;
}

// ---------------------------------------------------------------- risco

function risco(d) {
  const p = d.painel || {};
  const rets = d.mensais.map((m) => m.retorno).filter(Number.isFinite);
  const positivos = rets.filter((r) => r > 0).length;

  // Quem esteve na carteira no período, não a composição nova: ver relatorio.js.
  const contrib = (d.decomposicao?.itens || [])
    .map((x) => ({ rotulo: x.ticker, valor: x.contribuicao }))
    .filter((x) => Math.abs(x.valor) > 1e-6)
    .sort((a, b) => b.valor - a.valor);

  /*
   * Teto de altura para os dois quadros caberem na mesma página.
   *
   * A folha útil tem 987 px; tirando título, números, texto e as duas legendas
   * sobram cerca de 660 para os dois gráficos. Sem o teto, uma carteira com
   * dezesseis períodos empurrava o segundo quadro para a página seguinte.
   */
  const alt = (n) => Math.min(320, Math.max(120, n * 26));

  return `<h2 class="nota-secao nova-pagina">Risco e atribuição</h2>
    <div class="nota-numeros" style="grid-template-columns:repeat(4,1fr)">
      <div><div class="rot">Volatilidade a.a.</div><div class="val">${Number.isFinite(p.volatilidade) ? fmt.pct(p.volatilidade, 1, false) : '–'}</div></div>
      <div><div class="rot">Sharpe</div><div class="val">${Number.isFinite(p.sharpe) ? fmt.numero(p.sharpe) : '–'}</div></div>
      <div><div class="rot">Queda máxima</div><div class="val">${Number.isFinite(d.quedaMaxima) ? fmt.pct(d.quedaMaxima, 1) : '–'}</div></div>
      <div><div class="rot">Períodos positivos</div><div class="val">${positivos}/${rets.length}</div></div>
    </div>
    <div class="nota-texto">
      <p>A volatilidade é o desvio dos retornos diários anualizado. O índice de Sharpe divide o retorno acima do CDI por
      essa oscilação. A queda máxima é o pior caminho de topo a fundo já percorrido pela carteira e serve de referência
      de tolerância, não de limite.</p>
    </div>
    ${bloco('Retorno de cada período de rebalanceamento',
      `<div class="nota-grafico" style="height:${alt(d.mensais.length)}px">${
        barrasAtivos({ itens: d.mensais.map((m) => ({ rotulo: m.rotulo, valor: m.retorno })), largura: COLUNA, alturaAlvo: alt(d.mensais.length) })}</div>`,
      FONTE_CALC)}
    ${bloco('Contribuição de cada ativo para o resultado do mês',
      `<div class="nota-grafico" style="height:${alt(contrib.length)}px">${
        barrasAtivos({ itens: contrib, largura: COLUNA, alturaAlvo: alt(contrib.length) })}</div>`,
      'Retorno do papel no período multiplicado pelo peso na carteira. Não inclui provento nem o giro do rebalanceamento.')}`;
}

// ---------------------------------------------------------------- teses

function tese(d, posicao) {
  const s = d.ajustadas?.[posicao.ticker] || d.series?.[posicao.ticker];
  const ate = s?.d ? s.d.findLastIndex((dt) => dt <= d.corte) + 1 : 0;
  const valores = s?.c ? s.c.slice(0, ate).slice(-252) : [];
  const datas = s?.d ? s.d.slice(0, ate).slice(-252) : [];
  const texto = d.textos[posicao.ticker] || {};
  const noMes = d.doPapelNaJanela.get(posicao.ticker);
  const doze = valores.length > 1 ? valores[valores.length - 1] / valores[0] - 1 : null;
  const paragrafos = (t) => esc(t).split('\n').filter((x) => x.trim()).map((x) => `<p>${x}</p>`).join('');

  /*
   * Cabeçalho, gráfico e faixa de números andam juntos; o texto flui livre.
   *
   * Travar a tese inteira contra quebra empurrava cada uma para uma página só
   * dela e deixava um terço da folha em branco. Travar só o topo mantém o
   * gráfico inteiro e o papel identificado, e deixa o texto ocupar o que sobra.
   */
  return `<div class="nota-ativo">
    <div class="nota-ativo-topo">
      <div class="cabeca">
        <span class="tk">${esc(posicao.ticker)}</span>
        <span class="nome">${esc(posicao.nome || '')}</span>
        <span class="peso">${fmt.pct(posicao.peso, 1, false)} da carteira</span>
      </div>
      <div class="nota-grafico" style="height:270px">${miniLinha({ valores, datas, largura: COLUNA, altura: 270 })}</div>
      <div class="faixa" style="grid-template-columns:repeat(4,1fr)">
      <div><div class="rot">No mês</div><div class="val ${Number.isFinite(noMes) ? sinal(noMes) : ''}">${Number.isFinite(noMes) ? fmt.pct(noMes, 1) : '–'}</div></div>
      <div><div class="rot">12 meses</div><div class="val ${doze === null ? '' : sinal(doze)}">${doze === null ? '–' : fmt.pct(doze, 1)}</div></div>
      <div><div class="rot">Preço</div><div class="val">${fmt.numero(posicao.preco ?? posicao.pm)}</div></div>
        <div><div class="rot">Peso</div><div class="val">${fmt.pct(posicao.peso, 1, false)}</div></div>
      </div>
    </div>
    <div class="nota-texto">
      ${texto.historico ? `<p><strong>Histórico da companhia.</strong></p>${paragrafos(texto.historico)}` : ''}
      ${texto.tese ? `<p><strong>Racional da tese.</strong></p>${paragrafos(texto.tese)}` : ''}
      ${!texto.historico && !texto.tese ? '<p style="color:#b6bccd">Sem texto cadastrado.</p>' : ''}
    </div>
  </div>`;
}

// ------------------------------------------------------------ encerramento

function encerramento() {
  return `<h2 class="nota-secao nova-pagina">Metodologia</h2>
    <div class="nota-texto">
      <p><strong>Preços.</strong> Série histórica oficial da B3, ajustada por desdobramento, grupamento e bonificação
      com a lista oficial de eventos societários. Papel que muda de código tem o histórico emendado ao do antecessor.</p>
      <p><strong>Rentabilidade.</strong> Time-weighted, calculada sobre a série diária da carteira, com provento
      creditado na data com e reinvestido. Cada período da tabela é o intervalo entre dois rebalanceamentos,
      identificado pelo mês em que começa.</p>
      <p><strong>Índice de referência.</strong> Medido no mesmo intervalo de datas da carteira. Índice sem série
      pública longa entra pelo ETF que o replica, e isso está declarado na fonte de cada quadro.</p>
      <p><strong>Rebalanceamento.</strong> Todo primeiro dia útil do mês, no fechamento. As posições vigentes são
      encerradas e a nova composição é montada com as cotações de encerramento do mesmo pregão.</p>
    </div>
    <h2 class="nota-secao">Disclaimer</h2>
    <div class="nota-disc">
      <p>Este documento foi elaborado pelo analista Eduardo Augusto Stumpp Curvo unicamente para uso do destinatário
      original, e tem como objetivo somente informar os investidores, não constituindo oferta de compra ou venda de
      qualquer título ou valor mobiliário.</p>
      <p>As informações contidas neste relatório são consideradas confiáveis na data de sua publicação. Entretanto, não
      representam garantia de exatidão ou de completude, e podem sofrer alteração sem aviso prévio.</p>
      <p>As opiniões aqui expressas refletem o julgamento do analista na data de emissão e podem ser revistas a
      qualquer momento em função de novas informações ou mudança nas condições de mercado.</p>
      <p>Rentabilidade passada não representa garantia de rentabilidade futura. Investimentos em renda variável estão
      sujeitos a perdas, inclusive superiores ao capital aplicado no caso de operações alavancadas.</p>
      <p>O analista responsável declara, nos termos da Resolução CVM 20, que as recomendações aqui apresentadas
      refletem única e exclusivamente sua opinião pessoal e foram elaboradas de forma independente.</p>
      <p>Antes de investir, leia atentamente as informações do produto, avalie sua adequação ao seu perfil de risco e,
      se necessário, consulte seu assessor de investimentos.</p>
    </div>`;
}

/**
 * A nota inteira, ou só uma parte dela.
 *
 * `parte` existe porque a capa e o corpo são impressos com margens de página
 * diferentes: a arte da capa precisa sangrar até a borda, e conteúdo não pinta
 * dentro da margem do @page. Quem gera o PDF renderiza as duas e junta.
 */
export function paginasDaNota(d, { parte = 'tudo' } = {}) {
  quadro = 0;
  const nome = NOMES_LONGOS[d.carteira?.id] || d.carteira?.nome || '';
  if (parte === 'capa') return capa(d);
  const abre = parte === 'corpo' ? '' : capa(d);
  return `<div class="nota-cab">
      <span>Carteira Recomendada</span>
      <span class="dir">${esc(nome)} &middot; ${esc(mesPorExtenso(d.corte))}</span>
    </div>
    <div class="nota-pe">
      <span>Fechamento de ${esc(fmt.data(d.corte))}</span>
      <span class="dir">Uso exclusivo do destinatário. Leia o disclaimer ao final.</span>
    </div>
    ${abre}
    ${resumo(d)}
    ${desempenho(d)}
    ${carteira(d)}
    ${risco(d)}
    <h2 class="nota-secao nova-pagina">Teses de investimento</h2>
    ${d.composicao.map((p) => tese(d, p)).join('')}
    ${encerramento()}`;
}
