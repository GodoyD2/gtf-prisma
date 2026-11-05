// Rentabilidade: a carteira contra os benchmarks.

import { graficoTempo, dispersao, tabelaMensal, barras, ehNovo } from '../charts.js';
import { desvio, retornosDaSerie, indicadores, retornosPorRebalanceamento, retornosPorCalendario, retornosDaSeriePorJanela } from '../metrics.js';
import { retornoPorAtivo, ajustarSeriesPorEvento, contribuicaoPorAtivo } from '../engine.js';
import { pct, numero, dataCurta, data as fmtData, fracaoParaCampo, hoje } from '../fmt.js';
import { esc, icone, estadoVazio, $, toast, delegar, abrirModal, fecharModal } from '../ui.js';
import { listarBenchmarks, GRUPOS, rotuloBenchmark } from '../benchmarks.js';
import * as store from '../store.js';

/** Carteiras da casa: remontadas todo primeiro pregão, e por isso medidas de giro a giro. */
const CARTEIRAS_COM_GIRO_MENSAL = new Set(['gtf-dividendos', 'gtf-agressiva', 'gtf-bdrs']);
import { recortar, recortarSerie, faixaPeriodo, invalidarContexto, recarregar } from '../main.js';

const PALETA_ATIVOS = ['#5c6bf5', '#4ea8f5', '#35d6a4', '#e3b341', '#f2724b', '#c86bf5', '#e35d8f', '#48c5c5'];

// Retorno mensal de uma série de níveis, pra coluna do benchmark no heatmap.
function celulaIndicador(rotulo, valor, { ajuda = '', classe = '', nota = '' } = {}) {
  return `<div class="kpi">
    <span class="kpi-rotulo ${ajuda ? 'indicador-ajuda' : ''}" ${ajuda ? `title="${esc(ajuda)}"` : ''}>${esc(rotulo)}</span>
    <span class="kpi-valor ${classe}">${valor}</span>
    ${nota ? `<span class="kpi-nota">${esc(nota)}</span>` : ''}
  </div>`;
}

const MESES_LONGOS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

/**
 * De onde veio o retorno de um mês.
 *
 * O heatmap responde "quanto"; isto responde "por causa de quem". A soma das
 * contribuições fecha com o número da célula, e quando não fecha a diferença
 * aparece declarada em vez de ser distribuída no meio das linhas: resíduo
 * escondido é o jeito mais rápido de uma tela de auditoria virar decoração.
 */
function abrirMes({ mes, ctx, pontos, mensais, mensaisBench, rotuloBench }) {
  const janela = mensais.find((m) => m.mes === mes);
  if (!janela) return;
  const { de, ate } = janela;
  const dias = pontos.filter((p) => p.dt > de && p.dt <= ate);
  if (!dias.length) return;

  const doMes = janela.retorno ?? 0;
  const doBench = mensaisBench?.find((m) => m.mes === mes)?.retorno;
  const { itens, total } = contribuicaoPorAtivo(ctx.transacoes || [], ctx.series || {}, { de, ate });

  const maior = Math.max(...itens.map((x) => Math.abs(x.contribuicao)), 1e-6);
  const positivos = itens.filter((x) => x.contribuicao > 0);
  const negativos = itens.filter((x) => x.contribuicao < 0);
  const soma = (lista) => lista.reduce((a, x) => a + x.contribuicao, 0);

  const linha = (x) => {
    const largura = (Math.abs(x.contribuicao) / maior) * 50;
    const positivo = x.contribuicao >= 0;
    return `<div class="abre-linha">
      <span class="tk">${esc(x.ticker)}</span>
      <span class="abre-barra">
        <span class="eixo" style="left:50%"></span>
        <i class="${positivo ? 'mais' : 'menos'}" style="${positivo ? `left:50%;width:${largura.toFixed(2)}%` : `right:50%;width:${largura.toFixed(2)}%`}"></i>
      </span>
      <span class="num peso">${pct(x.retorno, 1)}</span>
      <span class="num pp ${positivo ? 'alta' : 'baixa'}">${(x.contribuicao >= 0 ? '+' : '') + numero(x.contribuicao * 100, 2)}</span>
    </div>`;
  };

  // Quem mandou no mês, em uma frase.
  const puxou = negativos.slice(-3).reverse();
  const segurou = positivos.slice(0, 3);
  const nomes = (lista) => lista.map((x) => `<b>${esc(x.ticker)}</b>`).join(', ');
  /*
   * "3,33 dos 3,15 pontos" era a frase antiga, e ela se lê errado: as três
   * piores somam mais que o resultado porque as altas compensam parte. O texto
   * agora dá os dois lados como parcelas, sem fingir que uma é fração da outra.
   */
  const frase = doMes < 0
    ? `${puxou.length ? `${nomes(puxou)} tiraram <b>${numero(Math.abs(soma(puxou)) * 100, 2)} pontos</b> do mês.` : ''}
       ${segurou.length ? ` Do outro lado, ${nomes(segurou)} devolveram <b>${numero(soma(segurou) * 100, 2)}</b>.` : ''}
       ${` O saldo é <b>${numero(total * 100, 2)}pp</b>.`}`
    : `${segurou.length ? `${nomes(segurou)} somaram <b>${numero(soma(segurou) * 100, 2)} pontos</b> ao mês.` : ''}
       ${puxou.length ? ` Do outro lado, ${nomes(puxou)} tiraram <b>${numero(Math.abs(soma(puxou)) * 100, 2)}</b>.` : ''}
       ${` O saldo é <b>+${numero(total * 100, 2)}pp</b>.`}`;

  const residuo = doMes - total;

  abrirModal({
    largo: true,
    titulo: `${MESES_LONGOS[Number(mes.slice(5)) - 1]} de ${mes.slice(0, 4)}`,
    corpo: `<div class="abre-mes">
      <div class="abre-cabeca">
        <div class="abre-numero ${doMes >= 0 ? 'alta' : 'baixa'}">${pct(doMes, 2)}</div>
        <div class="abre-contexto">
          <span>${dias.length} pregões, do fechamento de ${fmtData(de)} ao de ${fmtData(ate)}${janela.parcial ? ' · mês em curso' : ''}</span>
          ${Number.isFinite(doBench) ? `<span>${esc(rotuloBench || 'benchmark')} no mesmo período: <b>${pct(doBench, 2)}</b>, diferença de <b>${numero((doMes - doBench) * 100, 2)}pp</b></span>` : ''}
          <span>${itens.length} papéis passaram pela carteira</span>
        </div>
      </div>

      <p class="abre-frase">${frase}</p>

      <div>
        <div class="abre-cabecalho-lista">
          <span>Ativo</span><span></span><span>Retorno</span><span>Contribuição</span>
        </div>
        <div class="abre-lista">${itens.map(linha).join('')}</div>
        <div class="abre-soma">
          <span>Soma das contribuições</span>
          <b class="${total >= 0 ? 'alta' : 'baixa'}">${numero(total * 100, 2)}pp</b>
        </div>
        ${Math.abs(residuo) > 0.0001 ? `<div class="abre-residuo">
          Sobram ${numero(residuo * 100, 2)}pp não explicados. Acontece quando algum lançamento do mês
          foi registrado a um preço diferente do fechamento do dia, e o valor fica declarado aqui em vez
          de ser diluído nas linhas acima.</div>` : ''}
      </div>
    </div>`,
    pe: '<button class="btn" data-fechar-abre>Fechar</button>',
    aoMontar: (fundo) => fundo.querySelector('[data-fechar-abre]').addEventListener('click', fecharModal),
  });
}

export default {
  precisaCarteira: true,

  titulo: (ctx) => `<h1>${esc(ctx.carteira.nome)}</h1><span class="rotulo">Rentabilidade</span>`,

  acoes: (ctx, estado) => `
    ${faixaPeriodo(estado.periodo)}
    <button class="btn btn-fantasma btn-icone" data-acao="atualizar" title="Atualizar cotações">${icone('atualizar')}</button>
    <button class="btn" data-editar-bench>${icone('ajustes')} Benchmarks</button>`,

  async montar(raiz, ctx, estado) {
    const limpezas = [];

    document.querySelector('[data-editar-bench]')?.addEventListener('click', () => abrirSeletorBenchmarks(ctx));

    if (ctx.pontos.length < 3) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({
        titulo: 'Histórico curto demais',
        texto: 'A rentabilidade precisa de pelo menos alguns pregões. Lance as transações e, se quiser anos de histórico, rode npm run cotahist.',
      })}</div>`;
      return [];
    }

    const pontos = recortar(ctx.pontos, store.pref('periodo') || 'completo');
    const datas = pontos.map((p) => p.dt);
    const metas = store.pref('metas') || {};
    const escolhidos = (ctx.carteira.benchmarks || []).filter((id) => ctx.benchmarks[id]);

    const retornoCarteira = pontos[pontos.length - 1].acumulado;

    // Indicador tem que falar do período escolhido. Reaproveitar o cálculo da
    // série inteira faria o painel contradizer o gráfico logo acima.
    const principalId = escolhidos[0] || 'cdi';
    const ind = pontos.length > 2
      ? indicadores(pontos, ctx.benchmarks[principalId]?.serie || { d: [], c: [] }, ctx.benchmarks.cdi?.serie || { d: [], c: [] })
      : ctx.indicadores;

    // A carteira tem cor própria. Se um benchmark cair na mesma cor, as duas
    // linhas ficam indistinguíveis, então o benchmark cede e pega outra.
    const RESERVA = ['#5c6bf5', '#4ea8f5', '#e3b341', '#f2724b', '#c86bf5', '#48c5c5', '#e35d8f', '#9d8cf0', '#8fa3c8'];
    const usadas = new Set([ctx.carteira.cor.toLowerCase()]);
    /*
     * Novo: a carteira é o acento índigo; o benchmark principal é grafite
     * tracejado, renda fixa grafite pontilhada, e os outros giram pelas
     * séries 2 a 5. Nenhum deles pode repetir o acento, então a colisão que o
     * Clássico resolve com RESERVA não acontece.
     */
    const novo = ehNovo();
    let proximaSerie = 2;
    const estiloNovo = (id, indice) => {
      if (indice === 0) return { cor: 'var(--serie-6)', tracejada: true };
      if (ctx.benchmarks[id]?.grupo === 'Renda fixa') return { cor: 'var(--serie-6)', tracejada: 'pontos' };
      const cor = `var(--serie-${proximaSerie})`;
      proximaSerie = proximaSerie >= 5 ? 2 : proximaSerie + 1;
      return { cor, tracejada: false };
    };
    const corDoBenchmark = (padrao) => {
      let cor = padrao;
      if (usadas.has(cor.toLowerCase())) cor = RESERVA.find((c) => !usadas.has(c.toLowerCase())) || padrao;
      usadas.add(cor.toLowerCase());
      return cor;
    };

    // Séries do gráfico: carteira + cada benchmark, tudo rebaseado no início do período.
    const seriesGrafico = [
      {
        id: 'carteira',
        nome: ctx.carteira.nome,
        cor: novo ? 'var(--vivo)' : ctx.carteira.cor,
        valores: pontos.map((p) => p.acumulado),
        area: true,
        largura: 2.2,
      },
      ...escolhidos.map((id, indice) => {
        const bench = ctx.benchmarks[id];
        const cortada = recortarSerie(bench.serie, datas);
        const porData = new Map(cortada.d.map((dt, i) => [dt, cortada.c[i]]));
        return {
          id,
          nome: rotuloBenchmark(id, metas),
          ...(novo ? estiloNovo(id, indice) : { cor: corDoBenchmark(bench.cor) }),
          valores: datas.map((dt) => (porData.has(dt) ? porData.get(dt) : null)),
          largura: 1.5,
          /*
           * Só o índice de referência da carteira aparece de saída.
           *
           * A carteira guarda quatro benchmarks e o gráfico virava um feixe de
           * linhas em que a curva que interessa se perde. Os outros continuam
           * ali, a um clique na legenda.
           */
          oculta: id !== escolhidos[0],
        };
      }),
    ];

    const comparativo = seriesGrafico.map((s) => {
      const ultimos = s.valores.filter(Number.isFinite);
      return { ...s, total: ultimos.length ? ultimos[ultimos.length - 1] : null };
    });

    /*
     * Ativos para o gráfico de risco x retorno.
     *
     * Série ajustada por evento societário: sem isso o dia do desdobramento
     * entra como retorno diário gigante e contamina retorno e volatilidade. A
     * Dell aparecia com -86% e 165% de volatilidade por causa do 25:1.
     */
    const seriesAjustadas = ajustarSeriesPorEvento(store.transacoes(estado.carteiraId), ctx.series || {});
    const pontosDispersao = [];
    for (const [i, posicao] of ctx.consolidado.abertas.entries()) {
      const serie = seriesAjustadas[posicao.ticker];
      if (!serie?.d?.length) continue;
      const dentro = { d: [], c: [] };
      for (let j = 0; j < serie.d.length; j++) {
        if (serie.d[j] < datas[0] || serie.d[j] > datas[datas.length - 1]) continue;
        dentro.d.push(serie.d[j]);
        dentro.c.push(serie.c[j]);
      }
      if (dentro.c.length < 20) continue;
      const diarios = [];
      for (let j = 1; j < dentro.c.length; j++) diarios.push(dentro.c[j] / dentro.c[j - 1] - 1);
      pontosDispersao.push({
        nome: posicao.ticker,
        x: desvio(diarios) * Math.sqrt(252),
        y: dentro.c[dentro.c.length - 1] / dentro.c[0] - 1,
        cor: novo ? 'var(--serie-6)' : PALETA_ATIVOS[i % PALETA_ATIVOS.length],
      });
    }
    pontosDispersao.push({
      nome: ctx.carteira.nome,
      x: ind ? ind.volatilidade : 0,
      y: retornoCarteira,
      cor: novo ? 'var(--vivo)' : ctx.carteira.cor,
      destaque: true,
    });

    const drawdownPontos = pontos.map((p, i) => {
      const ate = pontos.slice(0, i + 1);
      const pico = Math.max(...ate.map((q) => 1 + q.acumulado));
      return pico > 0 ? (1 + p.acumulado) / pico - 1 : 0;
    });

    /*
     * O mês da tabela é a janela entre dois rebalanceamentos, não o calendário.
     *
     * A carteira é remontada no fechamento do primeiro pregão e é essa
     * composição que vive o mês. De 1º a 31 os primeiros pregões ainda são da
     * carteira anterior, e o número mistura dois portfólios: em agosto de 2026
     * a diferença foi de 2,9 pontos nos BDR.
     */
    const cortes = [...new Set((ctx.transacoes || [])
      .filter((t) => t.tipo === 'compra' || t.tipo === 'venda')
      .map((t) => t.dt))].sort();
    /*
     * Isso vale só para as três carteiras da casa, que giram todo primeiro pregão.
     * As outras (cliente, proposta) operam quando a mesa decide: nelas a data de
     * uma compra não é fronteira de mês, e o mês é o do calendário.
     */
    const giroMensal = CARTEIRAS_COM_GIRO_MENSAL.has(ctx.carteira?.id);
    const mensaisCarteira = giroMensal ? retornosPorRebalanceamento(pontos, cortes) : retornosPorCalendario(pontos, hoje());
    const benchPrincipal = escolhidos[0] ? ctx.benchmarks[escolhidos[0]] : null;
    /*
     * O recorte do benchmark leva um pregão a mais para trás.
     *
     * O retorno de um dia é a razão contra o fechamento anterior. Cortando a
     * série exatamente em `datas[0]`, o primeiro dia da janela fica sem véspera
     * e o movimento dele some da conta: com o período em 1 mês, agosto de 2026
     * aparecia como -0,07% em vez de -0,14%, porque a queda de 31/07 para 03/08
     * não entrava em mês nenhum. O erro é sempre no primeiro mês da janela, que
     * é justamente o mês que se está olhando quando se aperta "1M".
     */
    // O benchmark usa as MESMAS janelas: comparar lado a lado períodos
    // diferentes seria pior do que não comparar.
    const mensaisBench = benchPrincipal ? retornosDaSeriePorJanela(benchPrincipal.serie, mensaisCarteira) : null;

    raiz.innerHTML = `
      <div class="cartao">
        <div class="cartao-cabeca">
          <div>
            <h3>Rentabilidade acumulada</h3>
            <div class="rotulo">${fmtData(datas[0])} a ${fmtData(datas[datas.length - 1])} · time-weighted</div>
          </div>
          <button class="btn btn-p" data-editar-bench-2>${icone('mais')} Comparar com</button>
        </div>
        <div class="cartao-corpo">
          <div class="legenda" id="legenda-comparativo" style="margin-bottom:14px;gap:8px 22px"></div>
          <div id="g-comparativo"></div>
        </div>
      </div>

      ${ind ? `
      <div class="cartao">
        <div class="cartao-cabeca"><h3>Indicadores</h3>
          <span class="rotulo">${ind.dias} pregões · base ${escolhidos[0] ? esc(rotuloBenchmark(escolhidos[0], metas)) : 'CDI'}</span>
        </div>
        <div class="faixa-kpi">
          ${celulaIndicador('Retorno', pct(ind.retornoTotal), { classe: ind.retornoTotal >= 0 ? 'alta' : 'baixa', nota: 'no período' })}
          ${celulaIndicador('Retorno anualizado', pct(ind.retornoAnualizado), { classe: ind.retornoAnualizado >= 0 ? 'alta' : 'baixa' })}
          ${celulaIndicador('Volatilidade', pct(ind.volatilidade, 1, false), { ajuda: 'Desvio padrão dos retornos diários, anualizado em 252 pregões.' })}
          ${celulaIndicador('Sharpe', ind.sharpe === null ? '–' : numero(ind.sharpe, 2), { ajuda: 'Retorno acima do CDI dividido pela volatilidade. Quanto de prêmio por unidade de risco.' })}
          ${celulaIndicador('Sortino', ind.sortino === null ? '–' : numero(ind.sortino, 2), { ajuda: 'Como o Sharpe, mas só penaliza a oscilação para baixo.' })}
          ${celulaIndicador('Beta', ind.beta === null ? '–' : numero(ind.beta, 2), { ajuda: 'Sensibilidade da carteira ao benchmark. 1,00 = anda junto.' })}
          ${celulaIndicador('Alfa de Jensen', ind.alfa === null ? '–' : pct(ind.alfa, 2), { classe: (ind.alfa ?? 0) >= 0 ? 'alta' : 'baixa', ajuda: 'Retorno acima do que o beta explicaria. É o que sobra de gestão.' })}
          ${celulaIndicador('Treynor', ind.treynor === null ? '–' : numero(ind.treynor, 2), { ajuda: 'Prêmio sobre o CDI por unidade de risco de mercado (beta).' })}
          ${celulaIndicador('Tracking error', ind.trackingError === null ? '–' : pct(ind.trackingError, 1, false), { ajuda: 'O quanto a carteira se descola do benchmark.' })}
          ${celulaIndicador('Information ratio', ind.informationRatio === null ? '–' : numero(ind.informationRatio, 2), { ajuda: 'Retorno acima do benchmark dividido pelo tracking error.' })}
          ${celulaIndicador('Correlação', ind.correlacao === null ? '–' : numero(ind.correlacao, 2), { ajuda: 'De -1 a 1. Perto de 1, a carteira e o benchmark andam juntos.' })}
          ${celulaIndicador('% do CDI', ind.percentualDoCdi === null ? '–' : `${numero(ind.percentualDoCdi * 100, 0)}%`, { ajuda: 'Quanto o retorno da carteira representa do CDI no mesmo período.' })}
        </div>
      </div>` : ''}

      <div class="grade g-2-1 alinha-topo rt-mensais">
        <div class="cartao">
          <div class="cartao-cabeca"><h3>Retornos mensais</h3>
            ${benchPrincipal ? `<span class="rotulo">número menor: ${esc(benchPrincipal.curto)}</span>` : ''}</div>
          <div class="cartao-corpo">${tabelaMensal(mensaisCarteira, { benchmark: mensaisBench, rotuloBenchmark: benchPrincipal?.curto || '' })}
            <p class="meses-legenda">
              ${giroMensal
                ? 'Cada mês vai do rebalanceamento ao seguinte: agosto é do fechamento de 03/08 ao do primeiro pregão de setembro.'
                : 'Mês de calendário: do último fechamento do mês anterior ao último do mês.'}
              Clique num mês para ver de onde veio o número.
              ${mensaisCarteira.some((m) => m.parcial) ? `<span class="meses-legenda-marca">tracejado</span> marca o mês em curso${giroMensal ? ', cuja janela ainda não fechou' : ''}.` : ''}
            </p>
          </div>
        </div>

        <div class="cartao">
          <div class="cartao-cabeca"><h3>Estatísticas mensais</h3></div>
          <div class="cartao-corpo chave-valor">
            <div><span>Meses positivos</span><span class="alta">${ind?.estatisticasMensais.positivos ?? 0}</span></div>
            <div><span>Meses negativos</span><span class="baixa">${ind?.estatisticasMensais.negativos ?? 0}</span></div>
            <div><span>Maior retorno mensal</span><span class="alta">${pct(ind?.estatisticasMensais.maior ?? 0)}</span></div>
            <div><span>Menor retorno mensal</span><span class="baixa">${pct(ind?.estatisticasMensais.menor ?? 0)}</span></div>
            <div><span>Média mensal</span><span>${pct(ind?.estatisticasMensais.mediaMensal ?? 0)}</span></div>
            <div><span>Melhor dia</span><span class="alta">${pct(ind?.melhorDia ?? 0)}</span></div>
            <div><span>Pior dia</span><span class="baixa">${pct(ind?.piorDia ?? 0)}</span></div>
            <div style="border-top:1px solid var(--linha-suave);padding-top:10px">
              <span>Drawdown máximo</span><span class="baixa">${pct(ind?.drawdownMaximo ?? 0, 2, false)}</span></div>
            ${ind?.drawdown.inicio ? `<div><span>Período do drawdown</span>
              <span class="mudo-2" style="font-size:12px">${dataCurta(ind.drawdown.inicio)} → ${dataCurta(ind.drawdown.fundo)}</span></div>` : ''}
          </div>
        </div>
      </div>

      <div class="cartao">
        <div class="cartao-cabeca"><h3>Retorno por ativo</h3>
          <span class="rotulo">só os dias em que o papel esteve na carteira</span></div>
        <div class="cartao-corpo"><div class="rola-x"><div id="g-por-ativo"></div></div></div>
      </div>

      <div class="grade g-2">
        <div class="cartao">
          <div class="cartao-cabeca"><h3>Drawdown</h3><span class="rotulo">queda desde o topo anterior</span></div>
          <div class="cartao-corpo"><div id="g-drawdown"></div></div>
        </div>

        <div class="cartao">
          <div class="cartao-cabeca"><h3>Risco x retorno</h3><span class="rotulo">losango = carteira</span></div>
          <div class="cartao-corpo"><div id="g-dispersao"></div></div>
        </div>
      </div>`;

    // ------------------------------------------------------------- gráficos
    const alvoComparativo = $('#g-comparativo', raiz);
    let desenhar = graficoTempo(alvoComparativo, {
      datas,
      series: seriesGrafico,
      altura: 330,
      zeroBase: true,
      formatar: (v) => pct(v),
      formatarEixo: (v) => pct(v, 0, false),
    });
    limpezas.push(() => desenhar());

    const legenda = $('#legenda-comparativo', raiz);
    legenda.innerHTML = comparativo.map((s) => `
      <span class="legenda-item${seriesGrafico.find((g) => g.id === s.id)?.oculta ? ' desligado' : ''}" data-serie="${esc(s.id)}">
        <span class="legenda-marca" style="background:${s.cor}"></span>
        ${esc(s.nome)}
        <span class="legenda-valor ${(s.total ?? 0) >= 0 ? 'alta' : 'baixa'}">${s.total === null ? '–' : pct(s.total)}</span>
      </span>`).join('');

    legenda.addEventListener('click', (ev) => {
      const item = ev.target.closest('[data-serie]');
      if (!item) return;
      const serie = seriesGrafico.find((s) => String(s.id) === item.dataset.serie);
      if (!serie) return;
      if (!serie.oculta && seriesGrafico.filter((s) => !s.oculta).length === 1) return;
      serie.oculta = !serie.oculta;
      item.classList.toggle('desligado', serie.oculta);
      desenhar();
      desenhar = graficoTempo(alvoComparativo, {
        datas, series: seriesGrafico, altura: 330, zeroBase: true,
        formatar: (v) => pct(v), formatarEixo: (v) => pct(v, 0, false),
      });
    });

    // Retorno por ativo, na mesma janela que o resto da tela usa.
    const alvoPorAtivo = $('#g-por-ativo', raiz);
    if (alvoPorAtivo && pontos.length) {
      const porAtivo = retornoPorAtivo(store.transacoes(estado.carteiraId), ctx.series || {}, {
        de: pontos[0].dt,
        ate: pontos[pontos.length - 1].dt,
      });

      if (porAtivo.length) {
        // 46px por barra é o mínimo em que o ticker cabe sem encostar no
        // vizinho. Com muitos papéis o cartão rola em vez de espremer tudo.
        alvoPorAtivo.style.minWidth = `${Math.max(320, porAtivo.length * 46)}px`;
        limpezas.push(barras(alvoPorAtivo, {
          itens: porAtivo.map((a) => ({
            rotulo: a.ticker,
            valor: a.retorno,
            cor: a.retorno >= 0 ? 'var(--alta)' : 'var(--baixa)',
          })),
          altura: 260,
          rotularTodos: true,
          formatar: (v) => pct(v),
          formatarEixo: (v) => pct(v, 0, false),
        }));
      } else {
        alvoPorAtivo.innerHTML = '<div class="vazio"><p>Sem papel com preço no período.</p></div>';
      }
    }

    limpezas.push(graficoTempo($('#g-drawdown', raiz), {
      datas,
      series: [{ id: 'dd', nome: 'Drawdown', cor: novo ? 'var(--baixa)' : '#ff6b7a', valores: drawdownPontos, area: true, largura: 1.6 }],
      altura: 252,
      zeroBase: true,
      formatar: (v) => pct(v, 2, false),
      formatarEixo: (v) => pct(v, 0, false),
    }));

    limpezas.push(dispersao($('#g-dispersao', raiz), { pontos: pontosDispersao, altura: 252 }));

    raiz.querySelector('[data-editar-bench-2]')?.addEventListener('click', () => abrirSeletorBenchmarks(ctx));

    // Clique numa célula do mês abre a decomposição daquele retorno.
    // O ouvinte vive na raiz da tela, que é descartada na navegação: não entra
    // na lista de limpezas, e `delegar` não devolve função de desmonte.
    delegar(raiz, 'click', '[data-mes]', (ev, alvo) => {
      abrirMes({
        mes: alvo.dataset.mes,
        ctx,
        pontos,
        mensais: mensaisCarteira,
        mensaisBench,
        rotuloBench: benchPrincipal?.curto || '',
      });
    });

    return limpezas;
  },
};

// ---------------------------------------------------------------------------

function abrirSeletorBenchmarks(ctx) {
  const metas = store.pref('metas') || {};
  const selecionados = [...(ctx.carteira.benchmarks || [])];
  const lista = listarBenchmarks();

  const corpo = `
    <div class="ajuda mudo" style="font-size:12.5px;line-height:1.6">
      Índice de bolsa não tem série histórica gratuita e longa, então cada índice aqui é o ETF que o replica.
      A diferença de tracking é pequena e o histórico cobre anos. Renda fixa e inflação vêm do Banco Central.
    </div>
    <form id="form-bench" class="empilha" style="gap:16px">
      ${GRUPOS.map((grupo) => {
        const doGrupo = lista.filter((b) => b.grupo === grupo);
        return `<div>
          <div class="rotulo" style="margin-bottom:8px">${esc(grupo)}</div>
          <div class="pilulas">
            ${doGrupo.map((b) => `
              <label class="pilula ${selecionados.includes(b.id) ? 'ativa' : ''}" style="--cor:${b.cor}" title="${esc(b.nome)}${b.nota ? ` (${b.nota})` : ''}">
                <input type="checkbox" name="bench" value="${b.id}" ${selecionados.includes(b.id) ? 'checked' : ''} hidden>
                <span class="marca-cor"></span>${esc(b.curto)}
              </label>`).join('')}
          </div>
        </div>`;
      }).join('')}

      <div style="border-top:1px solid var(--linha-suave);padding-top:14px" class="empilha">
        <div class="rotulo" style="margin-bottom:10px">Parâmetros das metas</div>
        <div class="grade g-3" style="gap:12px">
          <div class="campo"><label>IPCA + (% a.a.)</label>
            <input class="entrada num" name="metaIpca" value="${fracaoParaCampo(metas.metaIpca, 0.06)}"></div>
          <div class="campo"><label>CDI + (% a.a.)</label>
            <input class="entrada num" name="metaCdi" value="${fracaoParaCampo(metas.metaCdi, 0.02)}"></div>
          <div class="campo"><label>% do CDI</label>
            <input class="entrada num" name="metaPctCdi" value="${fracaoParaCampo(metas.metaPctCdi, 1.1)}"></div>
        </div>
      </div>
    </form>`;

  const fundo = abrirModal({
    titulo: 'Comparar com',
    largo: true,
    corpo,
    pe: `<button class="btn" data-cancelar>Cancelar</button>
         <button class="btn btn-primario" data-salvar>Aplicar</button>`,
  });

  delegar(fundo, 'change', 'input[type=checkbox]', (ev, campo) => {
    campo.closest('.pilula')?.classList.toggle('ativa', campo.checked);
  });

  fundo.querySelector('[data-cancelar]').addEventListener('click', fecharModal);
  fundo.querySelector('[data-salvar]').addEventListener('click', async () => {
    const form = fundo.querySelector('#form-bench');
    const marcados = [...form.querySelectorAll('input[name=bench]:checked')].map((i) => i.value);
    if (!marcados.length) { toast('Escolha pelo menos um benchmark.', 'alerta'); return; }

    const lerPercentual = (nome, padrao) => {
      const lido = Number(String(form[nome].value).replace(',', '.'));
      return Number.isFinite(lido) ? lido / 100 : padrao;
    };

    store.pref('metas', {
      metaIpca: lerPercentual('metaIpca', 0.06),
      metaCdi: lerPercentual('metaCdi', 0.02),
      metaPctCdi: lerPercentual('metaPctCdi', 1.1),
    });
    store.atualizarCarteira(ctx.carteira.id, { benchmarks: marcados });

    fecharModal();
    invalidarContexto(ctx.carteira.id);
    await recarregar();
    toast('Benchmarks atualizados.', 'ok', 2200);
  });
}
