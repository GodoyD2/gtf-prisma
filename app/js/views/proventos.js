// Proventos: dividendos, JCP, rendimentos e amortizações.

import * as store from '../store.js';
import * as api from '../api.js';
import { barras } from '../charts.js';
import { razao, TIPOS_PROVENTO } from '../engine.js';
import { moeda, moedaCurta, numero, pct, quantidade as fmtQtd, data as fmtData, mesAno, mesAnoLongo, somaDias, hoje } from '../fmt.js';
import { abrirModal, fecharModal, toast, esc, icone, estadoVazio, delegar, $ } from '../ui.js';
import { corDoAtivo } from './resumo.js';
import { invalidarContexto, recarregar } from '../main.js';
import { abrirFormularioTransacao } from './transacoes.js';

const COR_TIPO = { dividendo: '#e3b341', jcp: '#4ea8f5', rendimento: '#35d6a4', restituicao: '#c86bf5' };

export default {
  precisaCarteira: true,

  titulo: (ctx) => `<h1>${esc(ctx.carteira.nome)}</h1><span class="rotulo">Proventos</span>`,

  acoes: () => `
    <button class="btn" data-buscar-proventos>${icone('lupa')} Buscar anunciados</button>
    <button class="btn btn-primario" data-novo-provento>${icone('mais')} Lançar provento</button>`,

  async montar(raiz, ctx) {
    document.querySelector('[data-novo-provento]')?.addEventListener('click', () =>
      abrirFormularioTransacao(ctx.carteira.id, { dt: hoje(), tipo: 'provento', ticker: '', qtd: null, preco: null, taxas: 0, provTipo: 'dividendo' }));
    document.querySelector('[data-buscar-proventos]')?.addEventListener('click', () => buscarAnunciados(ctx));

    const { proventos, consolidado } = ctx;

    if (!proventos.lista.length) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({
        titulo: 'Nenhum provento lançado',
        texto: 'Lance na mão ou use "Buscar anunciados": o Sextante consulta a brapi, cruza com a quantidade que você tinha na data com e propõe os lançamentos.',
        acao: '<button class="btn btn-primario" data-buscar-vazio>Buscar anunciados</button>',
      })}</div>`;
      raiz.querySelector('[data-buscar-vazio]').addEventListener('click', () => buscarAnunciados(ctx));
      return [];
    }

    const limpezas = [];
    const custoTotal = consolidado.custoDasAbertas;
    const maiorPagador = proventos.ativos[0];

    // Últimos 36 meses, sem buraco no meio.
    const mesesCheios = preencherMeses(proventos.meses, 36);
    const porTipo = Object.entries(proventos.porTipo).sort((a, b) => b[1] - a[1]);

    // Yield on cost por ativo.
    const posicoes = new Map(consolidado.abertas.map((p) => [p.ticker, p]));
    const porAtivo = proventos.ativos.map((item, i) => {
      const posicao = posicoes.get(item.ticker);
      const ultimos = proventos.lista.filter((p) => p.ticker === item.ticker);
      return {
        ...item,
        cor: corDoAtivo(i),
        peso: proventos.total > 0 ? item.valor / proventos.total : 0,
        yieldSobreCusto: posicao && posicao.custoTotal > 0 ? item.valor / posicao.custoTotal : null,
        ultimo: ultimos[0] || null,
        quantos: ultimos.length,
        aberta: !!posicao,
      };
    });

    raiz.innerHTML = `
      <div class="cartao">
        <div class="faixa-kpi">
          <div class="kpi"><span class="kpi-rotulo">Total recebido</span>
            <span class="kpi-valor ouro">${moeda(proventos.total)}</span>
            <span class="kpi-nota">${proventos.lista.length} créditos</span></div>
          <div class="kpi"><span class="kpi-rotulo">Últimos 12 meses</span>
            <span class="kpi-valor">${moeda(proventos.ultimos12)}</span>
            <span class="kpi-nota">${custoTotal > 0 ? `${pct(proventos.ultimos12 / custoTotal, 2, false)} sobre o custo` : ''}</span></div>
          <div class="kpi"><span class="kpi-rotulo">Média mensal</span>
            <span class="kpi-valor">${moeda(proventos.mediaMensal)}</span>
            <span class="kpi-nota">últimos 24 meses</span></div>
          <div class="kpi"><span class="kpi-rotulo">Yield sobre o custo</span>
            <span class="kpi-valor">${custoTotal > 0 ? pct(proventos.total / custoTotal, 2, false) : '–'}</span>
            <span class="kpi-nota">acumulado na carteira</span></div>
          <div class="kpi"><span class="kpi-rotulo">Maior pagador</span>
            <span class="kpi-valor">${esc(maiorPagador?.ticker || '–')}</span>
            <span class="kpi-nota">${maiorPagador ? moeda(maiorPagador.valor, true) : ''}</span></div>
        </div>
      </div>

      <div class="cartao">
        <div class="cartao-cabeca">
          <div><h3>Recebido por mês</h3><div class="rotulo">últimos 36 meses</div></div>
          <div class="legenda">
            ${porTipo.map(([tipo, valor]) => `
              <span class="legenda-item" style="cursor:default">
                <span class="legenda-marca" style="background:${COR_TIPO[tipo] || '#7b86ad'}"></span>
                ${esc(TIPOS_PROVENTO[tipo]?.rotulo || tipo)}
                <span class="legenda-valor">${moedaCurta(valor)}</span>
              </span>`).join('')}
          </div>
        </div>
        <div class="cartao-corpo"><div id="g-proventos"></div></div>
      </div>

      <div class="grade g-1-2">
        <div class="cartao">
          <div class="cartao-cabeca"><h3>Por ativo</h3></div>
          <div class="cartao-corpo sem-respiro">
            <div class="tabela-envolve"><table class="tabela">
              <thead><tr><th>Ativo</th><th>Recebido</th><th>% total</th><th>YoC</th></tr></thead>
              <tbody>
                ${porAtivo.map((item) => `
                  <tr>
                    <td class="texto peso-fundo" style="--peso:${(item.peso * 100).toFixed(1)}%">
                      <div class="papel"><b>${esc(item.ticker)}</b>
                        <small>${item.quantos} crédito${item.quantos > 1 ? 's' : ''}${item.aberta ? '' : ' · encerrada'}</small></div>
                    </td>
                    <td class="ouro">${moeda(item.valor, true)}</td>
                    <td class="mudo">${pct(item.peso, 1, false)}</td>
                    <td>${item.yieldSobreCusto === null ? '<span class="mudo-2">–</span>' : pct(item.yieldSobreCusto, 2, false)}</td>
                  </tr>`).join('')}
              </tbody>
            </table></div>
          </div>
        </div>

        <div class="cartao">
          <div class="cartao-cabeca">
            <div><h3>Créditos</h3><div class="rotulo">${proventos.lista.length} lançamentos</div></div>
            <select class="entrada" id="f-ano" style="width:auto">
              <option value="">Todos os anos</option>
              ${[...new Set(proventos.lista.map((p) => p.dt.slice(0, 4)))].sort().reverse()
                .map((ano) => `<option value="${ano}">${ano}</option>`).join('')}
            </select>
          </div>
          <div class="cartao-corpo sem-respiro"><div class="tabela-envolve" id="lista-proventos"></div></div>
        </div>
      </div>`;

    // Cada barra é empilhada pela natureza do provento, pra bater com a legenda.
    const porMesTipo = new Map();
    for (const item of proventos.lista) {
      const mes = item.dt.slice(0, 7);
      if (!porMesTipo.has(mes)) porMesTipo.set(mes, {});
      const alvo = porMesTipo.get(mes);
      alvo[item.provTipo] = (alvo[item.provTipo] || 0) + item.total;
    }

    limpezas.push(barras($('#g-proventos', raiz), {
      itens: mesesCheios.map((m) => ({
        rotulo: mesAno(`${m.mes}-01`),
        rotuloLongo: mesAnoLongo(`${m.mes}-01`),
        valor: m.valor,
        partes: porTipo.map(([tipo]) => ({
          nome: TIPOS_PROVENTO[tipo]?.rotulo || tipo,
          cor: COR_TIPO[tipo] || '#7b86ad',
          valor: porMesTipo.get(m.mes)?.[tipo] || 0,
        })),
      })),
      altura: 236,
    }));

    const lista = $('#lista-proventos', raiz);
    const desenharLista = () => {
      const ano = $('#f-ano', raiz).value;
      const filtrados = ano ? proventos.lista.filter((p) => p.dt.startsWith(ano)) : proventos.lista;
      lista.innerHTML = `<table class="tabela">
        <thead><tr><th>Pagamento</th><th>Ativo</th><th>Natureza</th><th>Qtd</th><th>Por cota</th><th>Total</th></tr></thead>
        <tbody>
          ${filtrados.slice(0, 300).map((p) => `
            <tr>
              <td class="texto mudo">${fmtData(p.dt)}</td>
              <td class="texto"><b>${esc(p.ticker)}</b></td>
              <td class="texto"><span class="tag" style="background:${COR_TIPO[p.provTipo]}22;color:${COR_TIPO[p.provTipo]}">${esc(TIPOS_PROVENTO[p.provTipo]?.rotulo || p.provTipo)}</span></td>
              <td class="mudo-2">${p.qtd ? fmtQtd(p.qtd) : '–'}</td>
              <td class="mudo-2">${p.preco ? numero(p.preco, 4) : '–'}</td>
              <td class="ouro">${moeda(p.total)}</td>
            </tr>`).join('')}
        </tbody>
        ${filtrados.length > 300 ? `<tfoot><tr><td colspan="6" class="mudo-2">mostrando 300 de ${filtrados.length}</td></tr></tfoot>` : ''}
      </table>`;
    };

    desenharLista();
    $('#f-ano', raiz).addEventListener('change', desenharLista);

    return limpezas;
  },
};

// ---------------------------------------------------------------------------

function preencherMeses(meses, quantos) {
  if (!meses.length) return [];
  const porMes = new Map(meses.map((m) => [m.mes, m.valor]));
  const fim = meses[meses.length - 1].mes;
  const saida = [];
  let cursor = new Date(`${fim}-01T00:00:00Z`);
  for (let i = 0; i < quantos; i++) {
    const chave = cursor.toISOString().slice(0, 7);
    if (chave < meses[0].mes) break;
    saida.unshift({ mes: chave, valor: porMes.get(chave) || 0 });
    cursor.setUTCMonth(cursor.getUTCMonth() - 1);
  }
  return saida;
}

/**
 * Puxa os proventos anunciados na brapi, cruza com a quantidade que a carteira
 * tinha na data com e propõe os lançamentos que ainda faltam.
 */
async function buscarAnunciados(ctx) {
  const tickers = ctx.consolidado.abertas.map((p) => p.ticker);
  if (!tickers.length) { toast('Sem posições abertas para consultar.', 'alerta'); return; }

  const fundo = abrirModal({
    titulo: 'Proventos anunciados',
    largo: true,
    corpo: `<div class="linha-flex" style="gap:10px;padding:8px 0">
        <span class="carregando"></span>
        <span class="mudo">Consultando ${tickers.length} ativos na brapi...</span>
      </div>`,
    pe: `<button class="btn" data-cancelar>Fechar</button>`,
  });
  fundo.querySelector('[data-cancelar]').addEventListener('click', fecharModal);

  const jaLancados = new Set(ctx.transacoes
    .filter((t) => t.tipo === 'provento')
    .map((t) => `${t.ticker}|${t.dt}`));

  const primeiraTransacao = ctx.transacoes[0]?.dt || '2015-01-01';
  const propostas = [];
  const erros = [];

  for (const ticker of tickers) {
    const resposta = await api.proventosDoAtivo(ticker, { de: primeiraTransacao });
    if (resposta?.erro) { erros.push(`${ticker}: ${resposta.erro}`); continue; }

    for (const anuncio of resposta) {
      if (!anuncio.pagamento || anuncio.pagamento > hoje()) continue;
      if (anuncio.pagamento < primeiraTransacao) continue;
      if (jaLancados.has(`${ticker}|${anuncio.pagamento}`)) continue;

      // Quantidade na data com (ou no dia anterior à data com, se informada).
      const referencia = anuncio.dataCom || somaDias(anuncio.pagamento, -30);
      const posicao = razao(ctx.transacoes.filter((t) => t.ticker === ticker), referencia).get(ticker);
      const qtd = posicao?.qtd || 0;
      if (qtd <= 0) continue;

      propostas.push({
        ticker,
        dt: anuncio.pagamento,
        dataCom: anuncio.dataCom,
        qtd,
        preco: anuncio.valorPorCota,
        total: qtd * anuncio.valorPorCota,
        provTipo: anuncio.tipo,
        rotulo: anuncio.rotulo,
      });
    }
  }

  propostas.sort((a, b) => (a.dt < b.dt ? 1 : -1));

  const corpo = fundo.querySelector('.modal-corpo');

  if (!propostas.length) {
    corpo.innerHTML = `<div class="vazio" style="padding:30px">
      ${icone('vazio')}
      <h3>Nada novo para lançar</h3>
      <p>Todos os proventos anunciados no período já estão na carteira${erros.length ? ', ou a brapi não respondeu para alguns ativos' : ''}.</p>
      ${erros.length ? `<p class="mudo-2" style="font-size:11.5px">${esc(erros.slice(0, 3).join(' · '))}</p>` : ''}
    </div>`;
    return;
  }

  corpo.innerHTML = `
    <div class="filete info">${icone('info')}<span>
      <b>${propostas.length}</b> proventos anunciados que ainda não estão lançados. A quantidade vem da posição na data com.
      Confira antes de lançar: a brapi nem sempre traz o IR do JCP descontado.</span></div>
    <div class="tabela-envolve" style="max-height:340px;overflow-y:auto;border:1px solid var(--linha);border-radius:var(--r-p)">
      <table class="tabela">
        <thead><tr><th style="width:38px"><input type="checkbox" id="p-todos" checked></th>
          <th>Pagamento</th><th>Ativo</th><th>Natureza</th><th>Qtd</th><th>Por cota</th><th>Total</th></tr></thead>
        <tbody>
          ${propostas.map((p, i) => `
            <tr>
              <td class="texto"><input type="checkbox" class="p-item" data-i="${i}" checked></td>
              <td class="texto mudo">${fmtData(p.dt)}</td>
              <td class="texto"><b>${esc(p.ticker)}</b></td>
              <td class="texto"><span class="tag" style="background:${COR_TIPO[p.provTipo]}22;color:${COR_TIPO[p.provTipo]}">${esc(p.rotulo)}</span></td>
              <td>${fmtQtd(p.qtd)}</td>
              <td>${numero(p.preco, 4)}</td>
              <td class="ouro">${moeda(p.total)}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;

  fundo.querySelector('.modal-pe').innerHTML = `
    <div class="cresce mudo-2" style="font-size:12px;align-items:center" id="p-resumo"></div>
    <button class="btn" data-cancelar>Cancelar</button>
    <button class="btn btn-primario" data-lancar>Lançar selecionados</button>`;

  const atualizarResumo = () => {
    const marcados = [...fundo.querySelectorAll('.p-item:checked')].map((i) => propostas[Number(i.dataset.i)]);
    const soma = marcados.reduce((s, p) => s + p.total, 0);
    fundo.querySelector('#p-resumo').textContent = `${marcados.length} selecionados · ${moeda(soma)}`;
    return marcados;
  };
  atualizarResumo();

  delegar(fundo, 'change', '.p-item', atualizarResumo);
  fundo.querySelector('#p-todos').addEventListener('change', (ev) => {
    for (const item of fundo.querySelectorAll('.p-item')) item.checked = ev.target.checked;
    atualizarResumo();
  });

  fundo.querySelector('[data-cancelar]').addEventListener('click', fecharModal);
  fundo.querySelector('[data-lancar]').addEventListener('click', async () => {
    const marcados = atualizarResumo();
    if (!marcados.length) { toast('Nada selecionado.', 'alerta'); return; }

    store.adicionarTransacoes(marcados.map((p) => ({
      carteiraId: ctx.carteira.id,
      dt: p.dt,
      tipo: 'provento',
      ticker: p.ticker,
      qtd: p.qtd,
      preco: p.preco,
      taxas: 0,
      valor: null,
      provTipo: p.provTipo,
      fator: null,
      obs: `importado da brapi${p.dataCom ? ` · data com ${fmtData(p.dataCom)}` : ''}`,
    })));

    invalidarContexto(ctx.carteira.id);
    fecharModal();
    toast(`${marcados.length} proventos lançados.`, 'ok', 3000);
    await recarregar();
  });
}
