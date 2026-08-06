// Resumo da carteira: o retrato de hoje.

import { graficoTempo, rosca, treemap } from '../charts.js';
import { moeda, moedaCurta, pct, numero, quantidade, dataCurta, data as fmtData } from '../fmt.js';
import { indicadores } from '../metrics.js';
import { esc, icone, estadoVazio, $ } from '../ui.js';
import { recortar, faixaPeriodo, periodoAtual, ir } from '../main.js';
import { abrirFormularioTransacao } from './transacoes.js';

const PALETA = [
  '#5c6bf5', '#4ea8f5', '#35d6a4', '#e3b341', '#f2724b', '#c86bf5', '#e35d8f', '#48c5c5',
  '#7a6ee0', '#3d8fd6', '#59c98a', '#d9a441', '#e0855f', '#a97ae0', '#d67a9c', '#5fb8b8',
];

export function corDoAtivo(indice) { return PALETA[indice % PALETA.length]; }

function linhaDecomposicao(rotulo, valor, cor, nota = '') {
  return `<div class="decomposicao-linha" data-cor="${cor}">
    <span class="empilha" style="gap:1px">
      ${esc(rotulo)}
      ${nota ? `<small class="mudo-2" style="font-size:10.5px;letter-spacing:0.02em">${esc(nota)}</small>` : ''}
    </span>
    <span>${moeda(valor)}</span>
  </div>`;
}

export default {
  precisaCarteira: true,

  titulo: (ctx) => `
    <h1>${esc(ctx.carteira.nome)}</h1>
    <span class="rotulo">Resumo</span>`,

  acoes: (ctx, estado) => `
    ${faixaPeriodo(estado.periodo)}
    <button class="btn btn-fantasma btn-icone" data-acao="atualizar" title="Atualizar cotações">${icone('atualizar')}</button>
    <button class="btn btn-fantasma btn-icone" data-acao="tema" title="Alternar tema">${icone('tema')}</button>
    <button class="btn btn-primario" data-nova-tx>${icone('mais')} Nova transação</button>`,

  async montar(raiz, ctx) {
    document.querySelector('[data-nova-tx]')?.addEventListener('click', () => abrirFormularioTransacao(ctx.carteira.id));

    if (!ctx.transacoes.length) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({
        titulo: 'Carteira sem lançamentos',
        texto: 'Lance as compras, vendas e proventos. Com histórico de transação o Sextante monta a evolução do patrimônio, a rentabilidade e a comparação com os benchmarks.',
        acao: '<button class="btn btn-primario" data-primeira>Lançar primeira transação</button>',
      })}</div>`;
      raiz.querySelector('[data-primeira]').addEventListener('click', () => abrirFormularioTransacao(ctx.carteira.id));
      return [];
    }

    const { consolidado, proventos, taxaInterna } = ctx;
    const pontos = recortar(ctx.pontos, periodoAtual());

    // Volatilidade, Sharpe e drawdown falam do período escolhido, igual ao gráfico.
    const ind = pontos.length > 2
      ? indicadores(pontos, ctx.benchmarks[ctx.benchmarkPrincipal]?.serie || { d: [], c: [] }, ctx.benchmarks.cdi?.serie || { d: [], c: [] })
      : ctx.indicadores;
    const retornoPeriodo = pontos.length ? pontos[pontos.length - 1].acumulado : 0;
    const limpezas = [];

    // ----------------------------------------------------------------- avisos
    const avisos = [];
    if (ctx.falhasCotacao.length) {
      avisos.push(`<div class="filete">${icone('alerta')}
        <span>Sem preço de <b>${ctx.falhasCotacao.map((f) => esc(f.ticker)).join(', ')}</b>.
        ${esc(ctx.falhasCotacao[0]?.dica || 'Esses papéis estão marcados pelo preço médio.')}</span></div>`);
    }
    if (ctx.porFechamento?.length) {
      const dataFechamento = ctx.porFechamento[0].dt;
      avisos.push(`<div class="filete">${icone('alerta')}
        <span>${ctx.porFechamento.length} papéis marcados pelo <b>fechamento de ${fmtData(dataFechamento)}</b>,
        não pela cotação do momento. ${esc(ctx.falhasCotacao[0]?.dica || 'Configure o token da brapi em Ajustes para preço ao vivo.')}</span></div>`);
    }
    if (ctx.semHistorico.length) {
      avisos.push(`<div class="filete info">${icone('info')}
        <span>Sem série histórica de <b>${ctx.semHistorico.map(esc).join(', ')}</b>.
        Rode <code>npm run cotahist</code> pra puxar o histórico completo da B3.</span></div>`);
    }

    raiz.innerHTML = `
      ${avisos.join('')}

      <div class="grade g-principal">
        <div class="cartao">
          <div class="heroi">
            <div class="empilha" style="gap:9px">
              <span class="rotulo">Patrimônio</span>
              <span class="heroi-valor">${moeda(consolidado.patrimonio)}</span>
              <span class="heroi-delta ${retornoPeriodo > 0 ? 'pos' : retornoPeriodo < 0 ? 'neg' : 'zero'}">
                ${pct(retornoPeriodo)} <span style="opacity:.65">no período</span>
              </span>
            </div>

            <div class="decomposicao">
              ${linhaDecomposicao('Soma dos ativos', consolidado.patrimonio, 'ativos', `${consolidado.abertas.length} papéis`)}
              ${linhaDecomposicao('Capital investido', consolidado.fluxoCaixa, 'caixa', 'compras − vendas − proventos')}
              ${linhaDecomposicao('Custo das posições', consolidado.custoDasAbertas, 'custo', 'preço médio')}
              ${linhaDecomposicao('Proventos recebidos', consolidado.proventos, 'provento')}
            </div>

            <div style="margin-top:auto;padding-top:14px;border-top:1px solid var(--linha-suave)" class="chave-valor">
              <div><span>Rendimento bruto</span>
                <span class="${consolidado.rendimento >= 0 ? 'alta' : 'baixa'}">${moeda(consolidado.rendimento)}</span></div>
              <div><span>Retorno sobre o capital</span>
                <span class="${consolidado.retornoSobreCapital >= 0 ? 'alta' : 'baixa'}">${pct(consolidado.retornoSobreCapital)}</span></div>
              ${taxaInterna !== null ? `<div><span class="indicador-ajuda" title="Taxa interna de retorno: o retorno anualizado do seu dinheiro, considerando quando cada aporte entrou.">TIR anualizada</span>
                <span class="${taxaInterna >= 0 ? 'alta' : 'baixa'}">${pct(taxaInterna)}</span></div>` : ''}
            </div>
          </div>
        </div>

        <div class="cartao">
          <div class="cartao-cabeca">
            <div>
              <h3>Evolução do patrimônio</h3>
              <div class="rotulo">${pontos.length ? `${fmtData(pontos[0].dt)} a ${fmtData(pontos[pontos.length - 1].dt)}` : ''}</div>
            </div>
            <div class="legenda" id="legenda-patrimonio"></div>
          </div>
          <div class="cartao-corpo"><div id="g-patrimonio"></div></div>
        </div>
      </div>

      ${ind ? `
      <div class="cartao">
        <div class="faixa-kpi">
          <div class="kpi"><span class="kpi-rotulo">Retorno no período</span>
            <span class="kpi-valor ${retornoPeriodo >= 0 ? 'alta' : 'baixa'}">${pct(retornoPeriodo)}</span>
            <span class="kpi-nota">time-weighted</span></div>
          <div class="kpi"><span class="kpi-rotulo">Volatilidade</span>
            <span class="kpi-valor">${pct(ind.volatilidade, 1, false)}</span>
            <span class="kpi-nota">anualizada</span></div>
          <div class="kpi"><span class="kpi-rotulo">Sharpe</span>
            <span class="kpi-valor">${ind.sharpe === null ? '–' : numero(ind.sharpe, 2)}</span>
            <span class="kpi-nota">sobre o CDI</span></div>
          <div class="kpi"><span class="kpi-rotulo">Drawdown máximo</span>
            <span class="kpi-valor baixa">${pct(ind.drawdownMaximo, 1, false)}</span>
            <span class="kpi-nota">${ind.drawdown.fundo ? dataCurta(ind.drawdown.fundo) : ''}</span></div>
          <div class="kpi"><span class="kpi-rotulo">Meses positivos</span>
            <span class="kpi-valor">${ind.estatisticasMensais.positivos}<span class="mudo-2" style="font-size:14px"> / ${ind.mensais.length}</span></span>
            <span class="kpi-nota">${pct(ind.estatisticasMensais.acerto, 0, false)} de acerto</span></div>
          <div class="kpi"><span class="kpi-rotulo">Proventos 12 meses</span>
            <span class="kpi-valor ouro">${moedaCurta(proventos.ultimos12)}</span>
            <span class="kpi-nota">${consolidado.custoDasAbertas > 0 ? `${pct(proventos.ultimos12 / consolidado.custoDasAbertas, 1, false)} do custo` : ''}</span></div>
        </div>
      </div>` : ''}

      <div class="grade g-1-2">
        <div class="cartao">
          <div class="cartao-cabeca"><h3>Composição</h3></div>
          <div class="cartao-corpo">
            <div id="g-rosca"></div>
            <div class="legenda" id="legenda-rosca" style="margin-top:14px;flex-direction:column;align-items:stretch;gap:7px"></div>
          </div>
        </div>

        <div class="cartao">
          <div class="cartao-cabeca">
            <h3>Alocação do patrimônio</h3>
            <span class="rotulo">área proporcional ao valor de mercado</span>
          </div>
          <div class="cartao-corpo sem-respiro" style="padding:12px"><div id="g-treemap"></div></div>
        </div>
      </div>

      <div class="cartao">
        <div class="cartao-cabeca">
          <div><h3>Posições</h3><div class="rotulo">${consolidado.abertas.length} papéis em carteira</div></div>
          <div class="linha-flex">
            <button class="btn btn-p" data-ver-encerradas>${consolidado.fechadas.length} encerradas</button>
          </div>
        </div>
        <div class="cartao-corpo sem-respiro">
          <div class="tabela-envolve">${tabelaPosicoes(consolidado.abertas, consolidado.patrimonio)}</div>
        </div>
      </div>

      <div class="cartao esconde" id="cartao-encerradas">
        <div class="cartao-cabeca"><h3>Posições encerradas</h3><span class="rotulo">resultado já realizado</span></div>
        <div class="cartao-corpo sem-respiro"><div class="tabela-envolve">${tabelaEncerradas(consolidado.fechadas)}</div></div>
      </div>`;

    // -------------------------------------------------------------- gráficos
    const datas = pontos.map((p) => p.dt);
    const seriesGrafico = [
      { id: 'patrimonio', nome: 'Patrimônio', cor: 'var(--brand-vivo)', corReal: '#5c6bf5', valores: pontos.map((p) => p.patrimonio), area: true, largura: 2 },
      { id: 'fluxo', nome: 'Capital investido', cor: '#8b95f8', valores: pontos.map((p) => p.fluxo), largura: 1.5 },
      { id: 'custo', nome: 'Custo das posições', cor: '#e3b341', valores: pontos.map((p) => p.custo), tracejada: true, largura: 1.3, oculta: true },
    ].map((s) => ({ ...s, cor: s.corReal || s.cor }));

    const alvoPatrimonio = $('#g-patrimonio', raiz);
    let desenharPatrimonio = graficoTempo(alvoPatrimonio, { datas, series: seriesGrafico, altura: 288 });
    limpezas.push(() => desenharPatrimonio());

    const legenda = $('#legenda-patrimonio', raiz);
    legenda.innerHTML = seriesGrafico.map((s) => `
      <span class="legenda-item ${s.oculta ? 'desligado' : ''}" data-serie="${s.id}">
        <span class="legenda-marca" style="background:${s.cor}"></span>${esc(s.nome)}
      </span>`).join('');

    legenda.addEventListener('click', (ev) => {
      const item = ev.target.closest('[data-serie]');
      if (!item) return;
      const serie = seriesGrafico.find((s) => s.id === item.dataset.serie);
      const visiveis = seriesGrafico.filter((s) => !s.oculta).length;
      if (!serie.oculta && visiveis === 1) return;
      serie.oculta = !serie.oculta;
      item.classList.toggle('desligado', serie.oculta);
      desenharPatrimonio();
      desenharPatrimonio = graficoTempo(alvoPatrimonio, { datas, series: seriesGrafico, altura: 288 });
    });

    // Composição
    const comAtivos = consolidado.abertas.map((p, i) => ({
      nome: p.ticker,
      valor: p.valorMercado,
      peso: p.peso,
      cor: corDoAtivo(i),
      extra: p.naoRealizadoPct,
    }));

    limpezas.push(rosca($('#g-rosca', raiz), {
      itens: comAtivos,
      altura: 214,
      centro: { valor: moedaCurta(consolidado.patrimonio), rotulo: 'patrimônio' },
    }));

    $('#legenda-rosca', raiz).innerHTML = comAtivos.slice(0, 12).map((item) => `
      <span class="legenda-item" style="justify-content:space-between;cursor:default">
        <span class="linha-flex" style="gap:7px;min-width:0">
          <span class="legenda-marca" style="background:${item.cor};width:9px;height:9px;border-radius:2px"></span>
          <span class="num" style="font-size:12px">${esc(item.nome)}</span>
        </span>
        <span class="legenda-valor" style="font-size:12px">${pct(item.peso, 1, false)}</span>
      </span>`).join('')
      + (comAtivos.length > 12 ? `<span class="mudo-2" style="font-size:11.5px">e mais ${comAtivos.length - 12} papéis</span>` : '');

    limpezas.push(treemap($('#g-treemap', raiz), { itens: comAtivos, altura: 292 }));

    // Encerradas
    raiz.querySelector('[data-ver-encerradas]')?.addEventListener('click', (ev) => {
      const cartao = $('#cartao-encerradas', raiz);
      cartao.classList.toggle('esconde');
      if (!cartao.classList.contains('esconde')) cartao.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    raiz.querySelector('.tabela-envolve')?.addEventListener('click', (ev) => {
      const linha = ev.target.closest('tr[data-ticker]');
      if (linha) ir('transacoes', ctx.carteira.id);
    });

    return limpezas;
  },
};

// ---------------------------------------------------------------------------

function tabelaPosicoes(posicoes, patrimonio) {
  if (!posicoes.length) return estadoVazio({ titulo: 'Nenhuma posição aberta' });

  const totais = posicoes.reduce((acumulado, p) => ({
    custo: acumulado.custo + p.custoTotal,
    valor: acumulado.valor + p.valorMercado,
    naoRealizado: acumulado.naoRealizado + p.naoRealizado,
    proventos: acumulado.proventos + p.proventos,
  }), { custo: 0, valor: 0, naoRealizado: 0, proventos: 0 });

  return `<table class="tabela">
    <thead><tr>
      <th>Ativo</th><th>Qtd</th><th>PM</th><th>Cotação</th><th>Dia</th>
      <th>Custo</th><th>Valor</th><th>Resultado</th><th>%</th><th>Proventos</th><th>Peso</th>
    </tr></thead>
    <tbody>
      ${posicoes.map((p) => `
        <tr data-ticker="${esc(p.ticker)}" style="cursor:pointer">
          <td class="texto peso-fundo" style="--peso:${(p.peso * 100).toFixed(1)}%">
            <div class="papel"><b>${esc(p.ticker)}</b>${p.nome ? `<small>${esc(p.nome)}</small>` : ''}</div>
          </td>
          <td>${quantidade(p.qtd)}</td>
          <td>${numero(p.pm, 2)}</td>
          <td>${p.temPreco
            ? `<span ${p.fechamento ? `class="mudo" title="Fechamento de ${fmtData(p.atualizadoEm)}"` : ''}>${numero(p.preco, 2)}</span>`
            : `<span class="mudo-2" title="Sem preço: usando o preço médio">${numero(p.preco, 2)}*</span>`}</td>
          <td class="${p.variacaoDia === null ? 'mudo-2' : p.variacaoDia >= 0 ? 'alta' : 'baixa'}">${p.variacaoDia === null ? '–' : pct(p.variacaoDia, 2)}</td>
          <td class="mudo">${moeda(p.custoTotal, true)}</td>
          <td>${moeda(p.valorMercado, true)}</td>
          <td class="${p.naoRealizado >= 0 ? 'alta' : 'baixa'}">${moeda(p.naoRealizado, true)}</td>
          <td class="${p.naoRealizado >= 0 ? 'alta' : 'baixa'}">${pct(p.naoRealizadoPct, 1)}</td>
          <td class="${p.proventos > 0 ? 'ouro' : 'mudo-2'}">${p.proventos > 0 ? moeda(p.proventos, true) : '–'}</td>
          <td class="mudo">${pct(p.peso, 1, false)}</td>
        </tr>`).join('')}
    </tbody>
    <tfoot><tr>
      <td>Total</td><td></td><td></td><td></td><td></td>
      <td>${moeda(totais.custo, true)}</td>
      <td>${moeda(totais.valor, true)}</td>
      <td class="${totais.naoRealizado >= 0 ? 'alta' : 'baixa'}">${moeda(totais.naoRealizado, true)}</td>
      <td class="${totais.naoRealizado >= 0 ? 'alta' : 'baixa'}">${pct(totais.custo > 0 ? totais.naoRealizado / totais.custo : 0, 1)}</td>
      <td class="ouro">${moeda(totais.proventos, true)}</td>
      <td>${pct(patrimonio > 0 ? 1 : 0, 0, false)}</td>
    </tr></tfoot>
  </table>`;
}

function tabelaEncerradas(posicoes) {
  if (!posicoes.length) return estadoVazio({ titulo: 'Nenhuma posição encerrada' });
  return `<table class="tabela">
    <thead><tr><th>Ativo</th><th>Comprado</th><th>Vendido</th><th>Resultado</th><th>Proventos</th><th>Total</th><th>Último evento</th></tr></thead>
    <tbody>
      ${posicoes.map((p) => `
        <tr>
          <td class="texto"><div class="papel"><b>${esc(p.ticker)}</b></div></td>
          <td class="mudo">${moeda(p.comprado, true)}</td>
          <td class="mudo">${moeda(p.vendido, true)}</td>
          <td class="${p.realizado >= 0 ? 'alta' : 'baixa'}">${moeda(p.realizado, true)}</td>
          <td class="${p.proventos > 0 ? 'ouro' : 'mudo-2'}">${p.proventos > 0 ? moeda(p.proventos, true) : '–'}</td>
          <td class="${p.realizado + p.proventos >= 0 ? 'alta' : 'baixa'}">${moeda(p.realizado + p.proventos, true)}</td>
          <td class="mudo-2">${dataCurta(p.ultimoEvento)}</td>
        </tr>`).join('')}
    </tbody>
  </table>`;
}
