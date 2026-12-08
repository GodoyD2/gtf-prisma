// Resumo da carteira: o retrato de hoje.
//
// Corpo da tela conforme o quadro aprovado (Carteira): faixa de números, evolução
// do patrimônio com "comparar com", posições em tabela enxuta (ou blocos), alocação
// por setor em barras e o placar de operações. Todo número sai do motor: nada é
// calculado aqui além de proporção de barra e da linha de comparação do gráfico.

import { graficoTempo } from '../charts.js';
import { moeda, sinalMoeda, pct, numero, quantidade, dataCurta, data as fmtData } from '../fmt.js';
import { indicadores } from '../metrics.js';
import { operacoesDeTrading } from '../engine.js';
import { BENCHMARKS, carregarBenchmarks, rotuloBenchmark } from '../benchmarks.js';
import { FORA_DA_B3, serieBcb } from '../api.js';
import { esc, icone, estadoVazio, $ } from '../ui.js';
import { recortar, faixaPeriodo, periodoAtual, ir } from '../main.js';
import { temAba, pref } from '../store.js';
import { cabecalho } from '../auth.js';
import { pegarNomesDosPapeis, nomesJaCarregados, nomeSetor, nomeBonito } from '../ativo/comum.js';
import { abrirFormularioTransacao } from './transacoes.js';
import * as movimento from '../motion.js';
import { NOMES_ESPECIAIS } from './operacoes.js';
import { decomporDia, htmlDoDia } from '../dia-detalhe.js';

/*
 * Vinte e quatro cores por papel. O Resumo não pinta mais por papel (a alocação
 * virou barras por setor), mas a tela de Proventos segue usando esta paleta.
 */
const PALETA = [
  '#5c6bf5', '#4ea8f5', '#35d6a4', '#e3b341', '#f2724b', '#c86bf5', '#e35d8f', '#48c5c5',
  '#7064dc', '#4899e0', '#59c98a', '#d9a441', '#e0855f', '#a97ae0', '#d67a9c', '#5fb8b8',
  '#8f9bff', '#7cc4ff', '#7ee8c4', '#f0cf77', '#ff9a7a', '#dc9bff', '#f28fb3', '#7fdcdc',
];

export function corDoAtivo(indice) { return PALETA[indice % PALETA.length]; }

// A escolha entre tabela e blocos é conforto de quem olha, não dado da carteira:
// fica no navegador. `store.pref` gravaria na base compartilhada do servidor e
// trocaria a tela de todo mundo.
// ':v2' (11/11/2026): o dono pediu Tabela como padrão para todos, inclusive quem tinha escolhido
// Blocos; a chave nova faz todo mundo recomeçar na tabela, e a escolha feita daqui em diante vale.
const CHAVE_MODO = 'prisma.resumo.posicoes:v2';
const MODOS = [['tabela', 'Tabela'], ['blocos', 'Blocos']];

function lerModo() {
  // A tabela é o padrão; quem escolher blocos (na chave nova) continua em blocos.
  try { return localStorage.getItem(CHAVE_MODO) === 'blocos' ? 'blocos' : 'tabela'; } catch { return 'tabela'; }
}

function gravarModo(modo) {
  try { localStorage.setItem(CHAVE_MODO, modo); } catch { /* aba anônima ou cota cheia: vale até recarregar */ }
}

// "Comparar com" do gráfico: o que a pessoa ligou continua ligado na troca de período e de carteira.
const CHAVE_COMPARAR = 'prisma.resumo.comparar';
function lerComparar() {
  try {
    const lista = JSON.parse(localStorage.getItem(CHAVE_COMPARAR) || 'null');
    return new Set(Array.isArray(lista) ? lista.map(String) : ['capital']);
  } catch { return new Set(['capital']); }
}
function gravarComparar(ligados) {
  try { localStorage.setItem(CHAVE_COMPARAR, JSON.stringify([...ligados])); } catch { /* vale até recarregar */ }
}

/*
 * Setor de cada papel, para a alocação.
 *
 * Vem de `/api/ativo?setoresDe=`, que devolve a classificação da B3 só dos
 * papéis pedidos e NÃO exige a área de ações: login que só vê uma carteira
 * também tem a alocação por setor (antes lia o hub, que exige a área, e nesses
 * logins tudo virava "Exterior" e "Outros"). Falhou, o BDR vira "Exterior" e o
 * resto "Outros": a tela nunca espera o setor para existir.
 */
const setoresPedidos = new Map();
export function carregarSetores(tickers) {
  const lista = [...new Set(tickers)].filter((t) => t && t !== 'CAIXA' && !FORA_DA_B3.has(t)).sort();
  if (!lista.length) return Promise.resolve(new Map());
  const chave = lista.join(',');
  if (!setoresPedidos.has(chave)) {
    setoresPedidos.set(chave, (async () => {
      try {
        const r = await fetch(`/api/ativo?setoresDe=${encodeURIComponent(chave)}`, { headers: await cabecalho() });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const { setores = {} } = await r.json();
        return new Map(Object.entries(setores).map(([t, nome]) => [t, nomeSetor(nome)]));
      } catch {
        setoresPedidos.delete(chave);
        return new Map();
      }
    })());
  }
  return setoresPedidos.get(chave);
}

function setorDoPapel(ticker, setores) {
  if (ticker === 'CAIXA') return 'Caixa';
  const doHub = setores?.get(ticker);
  if (doHub) return doHub;
  if (/3[2-5]$/.test(ticker)) return 'Exterior';
  return 'Outros';
}

// As seis cores de série do visual novo, na ordem do quadro; com mais de seis setores a paleta dá a volta.
const VARS_SETOR = ['--serie-1', '--serie-2', '--serie-3', '--serie-4', '--serie-5', '--serie-6'];

/** Soma do valor de mercado por setor, do maior para o menor ("Outros" e "Caixa" por último). */
export function alocacaoPorSetor(posicoes, setores) {
  /*
   * Posição vendida (venda a descoberto) entra pelo tamanho da exposição, num grupo
   * próprio "(vendido)". Filtrar só valor positivo fazia a carteira vendida
   * aparecer como 100% caixa e "0 ativos", com seis shorts abertos.
   */
  const comValor = posicoes
    // A marca NÃO pode se chamar `vendido`: a posição do engine já tem `vendido` com o total
    // vendido em reais, e qualquer papel com venda parcial virava "(vendido)" na legenda.
    .map((p) => (p.qtd < 0 && p.ticker !== 'CAIXA' ? { ...p, valorMercado: Math.abs(p.exposicao ?? p.valorMercado), aDescoberto: true } : p))
    .filter((p) => p.valorMercado > 0);
  const total = comValor.reduce((t, p) => t + p.valorMercado, 0) || 1;
  const mapa = new Map();
  for (const p of comValor) {
    const nome = `${setorDoPapel(p.ticker, setores)}${p.aDescoberto ? ' (vendido)' : ''}`;
    if (!mapa.has(nome)) mapa.set(nome, { nome, valor: 0, itens: [] });
    const s = mapa.get(nome);
    s.valor += p.valorMercado;
    s.itens.push(p);
  }
  const genericos = new Set(['Outros', 'Caixa']);
  const lista = [...mapa.values()].sort((a, b) => (genericos.has(a.nome) - genericos.has(b.nome)) || (b.valor - a.valor));
  for (const [indice, s] of lista.entries()) {
    s.peso = s.valor / total;
    s.variavel = VARS_SETOR[indice % VARS_SETOR.length];
    s.itens.sort((a, b) => b.valorMercado - a.valorMercado);
  }
  return { total, setores: lista };
}

/*
 * Um número de proventos só na tela: o total recebido. O de doze meses fica no
 * title, e embaixo vai só o que ele acrescenta, o rendimento sobre o custo.
 */
function apoioDosProventos(proventos, custo) {
  const doze = proventos?.ultimos12;
  if (!Number.isFinite(doze) || doze <= 0) return { nota: '', apoio: '' };
  const rendimento = custo > 0 ? doze / custo : null;
  return {
    nota: `${moeda(doze)} nos últimos 12 meses${rendimento !== null ? `, ${pct(rendimento, 1, false)} do custo das posições` : ''}`,
    apoio: rendimento !== null ? `${pct(rendimento, 1, false)} do custo em 12 meses` : '',
  };
}

/** Uma célula da faixa de números: rótulo, valor e a linha de apoio. */
function celula(rotulo, valor, apoio = '', { cor = '', dica = '', largura = '', chave = '' } = {}) {
  return `<div class="rs-num${largura ? ` rs-num-${largura}` : ''}"${dica ? ` title="${esc(dica)}"` : ''}>
    <span class="rs-num-rotulo">${esc(rotulo)}</span>
    <b class="rs-num-valor${cor ? ` ${cor}` : ''}"${chave ? ` data-mo-num="${esc(chave)}"` : ''}>${valor}</b>
    <span class="rs-num-apoio">${apoio ? esc(apoio) : '&nbsp;'}</span>
  </div>`;
}

const sinalDe = (v) => (v > 0 ? 'alta' : v < 0 ? 'baixa' : '');

/*
 * Linha de comparação do gráfico, em reais.
 *
 * O gráfico é de patrimônio, então comparar com um índice pede a mesma régua: o
 * mesmo dinheiro, entrando e saindo nas mesmas datas, rendendo o índice. Parte do
 * patrimônio do primeiro dia do período e segue a conta do motor para o dia
 * (`serieDiaria`): o valor de ontem rende, e o fluxo do dia entra no fechamento.
 * Antes de o índice ter cotação a linha não existe, em vez de ficar parada.
 */
export function patrimonioNoIndice(pontos, serie) {
  const nivel = new Map((serie?.d || []).map((d, i) => [d, serie.c[i]]));
  const valores = [];
  let valor = null;
  let anterior = null;
  for (const p of pontos) {
    const n = nivel.get(p.dt);
    if (!(n > 0)) { valores.push(NaN); continue; }
    valor = valor === null ? p.patrimonio : valor * (n / anterior) + ((p.entradas || 0) - (p.saidas || 0));
    anterior = n;
    valores.push(valor);
  }
  return valores;
}

/*
 * Os botões de "comparar com": capital investido, Ibovespa, o benchmark da
 * carteira e o CDI. O benchmark leva o nome do ETF, que é como a mesa o chama
 * (DIVO11, IVVB11); quando ele É o Ibovespa ou o CDI, não repete o botão.
 */
function opcoesDeComparacao(ctx) {
  const principal = ctx.benchmarkPrincipal;
  const ids = ['ibov', ...(principal && principal !== 'ibov' && principal !== 'cdi' ? [principal] : []), 'cdi'];
  // Longe do violeta do patrimônio e uma da outra: verde-água, terracota e oliva.
  const cores = { ibov: 'var(--serie-3)', cdi: 'var(--serie-5)' };
  return [
    { id: 'capital', rotulo: 'Capital investido', cor: 'var(--txt-3)', dica: 'Compras menos vendas menos proventos' },
    ...ids.filter((id) => BENCHMARKS[id]).map((id) => {
      const meta = BENCHMARKS[id];
      const rotulo = meta.fonte === 'etf' && id !== 'ibov' ? meta.ticker : (id === 'ibov' ? meta.nome : rotuloBenchmark(id, pref('metas') || {}));
      return {
        id, rotulo, benchmark: true, cor: cores[id] || 'var(--carteira-terracota)',
        dica: `O mesmo dinheiro, nas mesmas datas, rendendo ${rotulo}${meta.nota && !meta.nota.includes(rotulo) ? ` (${meta.nota})` : ''}`,
      };
    }),
  ];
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
    <button class="btn btn-primario" data-nova-tx title="Nova transação">${icone('mais')} Nova transação</button>`,

  async montar(raiz, ctx) {
    document.querySelector('[data-nova-tx]')?.addEventListener('click', () => abrirFormularioTransacao(ctx.carteira.id));

    if (!ctx.transacoes.length) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({
        titulo: 'Carteira sem lançamentos',
        texto: 'Lance as compras, vendas e proventos. Com histórico de transação o Prisma monta a evolução do patrimônio, a rentabilidade e a comparação com os benchmarks.',
        acao: '<button class="btn btn-primario" data-primeira>Lançar primeira transação</button>',
      })}</div>`;
      raiz.querySelector('[data-primeira]').addEventListener('click', () => abrirFormularioTransacao(ctx.carteira.id));
      return [];
    }

    const { carteira, consolidado, proventos, taxaInterna } = ctx;
    const pontos = recortar(ctx.pontos, periodoAtual());

    // Volatilidade, Sharpe e drawdown falam do período escolhido, igual ao gráfico.
    const ind = pontos.length > 2
      ? indicadores(pontos, ctx.benchmarks[ctx.benchmarkPrincipal]?.serie || { d: [], c: [] }, ctx.benchmarks.cdi?.serie || { d: [], c: [] })
      : ctx.indicadores;
    const retornoPeriodo = pontos.length ? pontos[pontos.length - 1].acumulado : 0;
    const limpezas = [];
    const modo = lerModo();
    let vivo = true;
    limpezas.push(() => { vivo = false; });

    // ----------------------------------------------------------------- avisos
    // No topo só entra problema. A data de referência dos preços é informação,
    // e vai miúda no cabeçalho das posições, que são os números que ela carimba.
    const avisos = [];
    if (ctx.falhasCotacao.length) {
      avisos.push(`<div class="filete">${icone('alerta')}
        <span>Sem preço de <b>${ctx.falhasCotacao.map((f) => esc(f.ticker)).join(', ')}</b>.
        ${esc(ctx.falhasCotacao[0]?.dica || 'Esses papéis estão marcados pelo preço médio.')}</span></div>`);
    }
    if (ctx.semHistorico.length) {
      avisos.push(`<div class="filete info">${icone('info')}
        <span>Sem série histórica de <b>${ctx.semHistorico.map(esc).join(', ')}</b>.
        Rode <code>npm run cotahist</code> pra puxar o histórico completo da B3.</span></div>`);
    }
    const referencia = carimboDosPrecos(ctx.porFechamento, consolidado.abertas);
    const proventosApoio = apoioDosProventos(proventos, consolidado.custoDasAbertas);

    // Nome das empresas (ver `nomeDaPosicao`): com a área de ações, a lista do
    // hub manda, e enquanto ela não chega a posição fica só com o ticker.
    const precisaLista = temAba('ativo') && consolidado.abertas.some((p) => !FORA_DA_B3.has(p.ticker) && p.ticker !== 'CAIXA');
    const listaPronta = precisaLista ? nomesJaCarregados() : null;
    const nomes = listaPronta || (precisaLista ? AGUARDANDO_NOMES : null);

    const daCasa = nomesDaCasa(carteira.id);
    // Linha e bloco abrem as transações, que o cliente não tem entre as abas dele: para ele são só leitura.
    const abreTransacoes = document.documentElement.dataset.papel !== 'cliente';

    // ----------------------------------------------------------------- números
    // O recorte termina antes de hoje só no intervalo escolhido à mão: aí "desde" mentiria.
    const ateHoje = !pontos.length || pontos[pontos.length - 1].dt === ctx.pontos[ctx.pontos.length - 1].dt;
    const janela = !pontos.length ? '' : ateHoje
      ? `desde ${fmtData(pontos[0].dt)}`
      : `${dataCurta(pontos[0].dt)} a ${dataCurta(pontos[pontos.length - 1].dt)}`;
    // Odômetro por carteira e por número: troca de período rola só o que mudou (motion.js).
    const mo = (qual) => `rs:${carteira.id}:${qual}`;
    const fundo = ind?.drawdown?.fundo ? `, com o fundo em ${fmtData(ind.drawdown.fundo)}` : '';

    const numeros = [
      celula('Patrimônio', moeda(consolidado.patrimonio), `capital investido ${moeda(consolidado.fluxoCaixa)}`,
        { largura: 'g', chave: mo('patrimonio'), dica: `Capital investido: compras menos vendas menos proventos.${referencia ? `\n${referencia.titulo}` : ''}` }),
      celula('No período', pct(retornoPeriodo), janela,
        { cor: sinalDe(retornoPeriodo), chave: mo('periodo'), dica: 'Retorno do período, ponderado pelo tempo (desconta aportes e retiradas)' }),
      taxaInterna !== null ? celula('TIR anualizada', pct(taxaInterna), 'com aportes e proventos',
        { cor: sinalDe(taxaInterna), chave: mo('tir'), dica: 'Taxa interna de retorno: o retorno anualizado do seu dinheiro, considerando quando cada aporte entrou.' }) : '',
      celula('Proventos', moeda(consolidado.proventos), proventosApoio.apoio, { largura: 'm', chave: mo('proventos'), dica: proventosApoio.nota }),
      ind ? celula('Volatilidade', pct(ind.volatilidade, 1, false), `Sharpe ${Number.isFinite(ind.sharpe) ? numero(ind.sharpe, 2) : '–'}`,
        { largura: 'p', chave: mo('vol'), dica: 'Desvio-padrão dos retornos diários do período, anualizado. Sharpe: retorno acima do CDI dividido pela volatilidade.' }) : '',
      ind ? celula('Drawdown máximo', pct(ind.drawdownMaximo, 1, false), 'pior queda do pico',
        { largura: 'p', chave: mo('drawdown'), cor: ind.drawdownMaximo < 0 ? 'baixa' : '', dica: `Maior queda do pico ao fundo no período${fundo}.` }) : '',
    ].join('');

    // -------------------------------------------------------------- operações
    // O mesmo placar da tela Operações: cada venda contra o preço médio, caixa e renda fixa fora.
    const foraDoPlacar = carteira.rendaFixa || [];
    const ops = operacoesDeTrading(ctx.transacoes, { excluir: foraDoPlacar });
    const emAberto = consolidado.abertas.filter((p) => p.ticker !== 'CAIXA' && !foraDoPlacar.includes(p.ticker));
    const resultadoAberto = emAberto.reduce((t, p) => t + p.naoRealizado, 0);
    const caixa = consolidado.abertas.find((p) => p.ticker === 'CAIXA');
    const saldo = carteira.caixaAutomatico ? (caixa?.valorMercado || 0) : null;
    const nVendas = ops.encerradas.length;
    const linhaPlacar = (rotulo, valor, cor = '') => `<div class="rs-par"><span>${esc(rotulo)}</span><b${cor ? ` class="${cor}"` : ''}>${valor}</b></div>`;
    const placar = !emAberto.length && !nVendas ? '' : `<section class="rs-cartao rs-operacoes" aria-label="Operações">
        <h2>Operações</h2>
        ${linhaPlacar(`Realizado, ${nVendas} ${nVendas === 1 ? 'venda' : 'vendas'}`, moeda(ops.realizado), sinalDe(ops.realizado))}
        ${linhaPlacar(`Em aberto, ${emAberto.length} ${emAberto.length === 1 ? 'posição' : 'posições'}`, moeda(resultadoAberto), sinalDe(resultadoAberto))}
        ${ops.taxaAcerto === null ? '' : linhaPlacar('Taxa de acerto', `${pct(ops.taxaAcerto, 0, false)}, ${ops.acertos} de ${nVendas}`)}
        ${saldo === null ? '' : linhaPlacar('Saldo em conta', moeda(saldo))}
      </section>`;

    // ---------------------------------------------------------------- desenho
    const nPapeis = consolidado.abertas.filter((p) => p.ticker !== 'CAIXA').length;
    const nFechadas = consolidado.fechadas.length;
    const opcoes = opcoesDeComparacao(ctx);

    raiz.innerHTML = `<div class="rs">
      ${avisos.join('')}

      <section class="rs-faixa" aria-label="Números da carteira">${numeros}</section>

      <section class="rs-cartao rs-evolucao" aria-label="Evolução do patrimônio">
        <div class="rs-cabeca">
          <h2>Evolução do patrimônio</h2>
          <span class="rs-nota">${pontos.length ? `${fmtData(pontos[0].dt)} a ${fmtData(pontos[pontos.length - 1].dt)}` : ''}</span>
          <span class="rs-cresce"></span>
          <span class="rs-comparar-rotulo">comparar com</span>
          ${opcoes.map((o) => `<button type="button" class="rs-chip" data-rs-comparar="${esc(o.id)}" aria-pressed="false" title="${esc(o.dica)}"${o.benchmark ? ' disabled' : ''}><i style="background:${o.cor}" aria-hidden="true"></i>${esc(o.rotulo)}</button>`).join('')}
        </div>
        <div id="g-patrimonio"></div>
        <p class="rs-nota rs-comparar-nota" hidden>Índice em reais: o mesmo dinheiro da carteira, entrando e saindo nas mesmas datas, rendendo o índice.</p>
        <div class="dd" id="rs-dia" aria-live="polite"></div>
      </section>

      <div class="rs-duas" data-rs-modo-atual="${modo}">
        <section class="rs-cartao rs-posicoes" id="rs-posicoes" aria-label="Posições">
          <div class="rs-cabeca">
            <h2>Posições</h2>
            <span class="rs-nota"${referencia ? ` title="${esc(referencia.titulo)}"` : ''}>${nPapeis} ${nPapeis === 1 ? 'papel' : 'papéis'}${referencia ? `, ${esc(referencia.texto)}` : ''}</span>
            <span class="rs-cresce"></span>
            <div class="segmento rs-modo" role="group" aria-label="Exibição das posições">
              ${MODOS.map(([id, rotulo]) => `<button type="button" data-rs-modo="${id}" class="${id === modo ? 'ativo' : ''}" aria-pressed="${id === modo}">${rotulo}</button>`).join('')}
            </div>
          </div>
          <div class="${modo === 'tabela' ? '' : 'esconde'}" data-rs-painel="tabela">${tabelaPosicoes(consolidado.abertas, nomes, daCasa, abreTransacoes, `rs:${carteira.id}:pos`)}</div>
          <div class="${modo === 'blocos' ? '' : 'esconde'}" data-rs-painel="blocos">${blocosPosicoes(consolidado.abertas, nomes, daCasa, abreTransacoes)}</div>
          ${nFechadas ? `<div class="rs-pe"><button type="button" class="rs-link" data-ver-encerradas aria-expanded="false">${nFechadas} ${nFechadas === 1 ? 'encerrada' : 'encerradas'}</button></div>` : ''}
        </section>

        <div class="rs-lado">
          <section class="rs-cartao rs-setores-cartao" aria-label="Alocação por setor">
            <h2>Alocação por setor</h2>
            <ul class="rs-setor-lista" id="rs-setores"><li class="esqueleto" style="height:132px"></li></ul>
          </section>
          ${placar}
        </div>
      </div>

      ${nFechadas ? `<div class="cartao esconde" id="cartao-encerradas">
        <div class="cartao-cabeca"><h3>Posições encerradas</h3><span class="rotulo">resultado já realizado</span></div>
        <div class="cartao-corpo sem-respiro"><div class="tabela-envolve">${tabelaEncerradas(consolidado.fechadas)}</div></div>
      </div>` : ''}
    </div>`;

    // ------------------------------------------------------------- movimento
    // Primeira pintura desta carteira na sessão: cascata, curva que se desenha e barras que
    // crescem. Troca de período redesenha a tela inteira: aí só os números que mudaram rolam e
    // o gráfico troca por esmaecimento.
    const primeira = movimento.primeiraVez(`resumo:${carteira.id}`);
    const chaveGrafico = `rs:${carteira.id}:grafico`;
    movimento.animarNumeros(raiz.querySelector('.rs-faixa'));
    if (primeira) {
      const blocos = raiz.querySelector('.rs');
      movimento.entradaEmCascata(blocos, [...blocos.querySelectorAll('.rs-num, .rs-evolucao, .rs-posicoes, .rs-lado > .rs-cartao')]);
    }

    // --------------------------------------------------------------- gráfico
    const datas = pontos.map((p) => p.dt);
    const alvoPatrimonio = $('#g-patrimonio', raiz);
    const cartaoGrafico = alvoPatrimonio.closest('.rs-evolucao');
    const notaComparar = cartaoGrafico.querySelector('.rs-comparar-nota');
    const ligados = lerComparar();
    // Série de cada índice no calendário da carteira. Os da carteira já vêm no contexto; o resto é pedido aqui.
    const seriesDeIndice = new Map(opcoes.filter((o) => o.benchmark && ctx.benchmarks[o.id]).map((o) => [o.id, ctx.benchmarks[o.id].serie]));
    const disponivel = (o) => !o.benchmark || seriesDeIndice.has(o.id);

    // Em poucos meses o eixo por mês repetiria "set/26" três vezes: aí a marca é o dia.
    const eixoPorDia = datas.length > 1 && datas.length < 170;
    const diaMes = (iso) => fmtData(iso).slice(0, 5);

    // O que mexeu num dia: abre no último ponto e troca com o clique no gráfico.
    const alvoDia = $('#rs-dia', raiz);
    let dolarDoDia = null;
    // Fechado até o clique: abre só quando alguém pergunta por um dia.
    let diaEscolhido = null;
    const mostrarDia = (dt) => {
      if (!dt || !vivo) return;
      diaEscolhido = dt;
      alvoDia.innerHTML = htmlDoDia(decomporDia(ctx, ctx.pontos, dt, dolarDoDia), NOMES_ESPECIAIS);
    };
    alvoDia.innerHTML = htmlDoDia(null);
    if (ctx.datas?.length && ctx.consolidado.abertas.some((p) => p.ticker !== 'CAIXA')) {
      // PTAX crua, sem o reindexar dos benchmarks: ele repetiria a de ontem num dia sem PTAX ainda.
      const de = ctx.datas[Math.max(0, ctx.datas.length - 400)];
      serieBcb('dolar', { de }).catch(() => null).then((corpo) => {
        if (!vivo || !corpo?.pontos?.length) return;
        dolarDoDia = { d: corpo.pontos.map((p) => p.data), c: corpo.pontos.map((p) => p.valor) };
        if (diaEscolhido) mostrarDia(diaEscolhido);
      });
    }

    let limparGrafico = () => {};
    const desenharGrafico = () => {
      limparGrafico();
      const visiveis = opcoes.filter((o) => ligados.has(o.id) && disponivel(o));
      const series = [
        { id: 'patrimonio', nome: 'Patrimônio', cor: 'var(--vivo)', valores: pontos.map((p) => p.patrimonio), area: true, largura: 2 },
        ...visiveis.map((o) => (o.benchmark
          ? { id: o.id, nome: o.rotulo, cor: o.cor, valores: patrimonioNoIndice(pontos, seriesDeIndice.get(o.id)), largura: 1.5 }
          : { id: o.id, nome: o.rotulo, cor: o.cor, valores: pontos.map((p) => p.fluxo), tracejada: true, largura: 1.3 })),
      ];
      limparGrafico = graficoTempo(alvoPatrimonio, { datas, series, altura: 232, aoClicar: (_i, dt) => mostrarDia(dt), ...(eixoPorDia ? { formatarData: diaMes } : {}) });
      for (const botao of cartaoGrafico.querySelectorAll('[data-rs-comparar]')) {
        const o = opcoes.find((x) => x.id === botao.dataset.rsComparar);
        botao.disabled = !disponivel(o);
        botao.setAttribute('aria-pressed', String(ligados.has(o.id) && disponivel(o)));
      }
      notaComparar.hidden = !visiveis.some((o) => o.benchmark);
    };
    desenharGrafico();
    if (!movimento.trocarGrafico(chaveGrafico, alvoPatrimonio) && primeira) movimento.animarGrafico(alvoPatrimonio);
    // Guardado ANTES de limpar: se a próxima tela for esta mesma (troca de período), ela esmaece dele.
    limpezas.push(() => movimento.guardarParaTroca(chaveGrafico, alvoPatrimonio));
    limpezas.push(() => limparGrafico());

    cartaoGrafico.addEventListener('click', (ev) => {
      const botao = ev.target.closest('[data-rs-comparar]');
      if (!botao || botao.disabled) return;
      const id = botao.dataset.rsComparar;
      if (ligados.has(id)) ligados.delete(id); else ligados.add(id);
      gravarComparar(ligados);
      movimento.guardarParaTroca(chaveGrafico, alvoPatrimonio);
      desenharGrafico();
      movimento.trocarGrafico(chaveGrafico, alvoPatrimonio);
    });

    const faltam = opcoes.filter((o) => o.benchmark && !seriesDeIndice.has(o.id)).map((o) => o.id);
    if (faltam.length && ctx.datas?.length) {
      carregarBenchmarks(faltam, ctx.datas, pref('metas') || {}).catch(() => ({})).then((extras) => {
        if (!vivo) return;
        for (const id of faltam) if (extras[id]) seriesDeIndice.set(id, extras[id].serie);
        // Índice sem série (fonte fora do ar) some da lista em vez de ficar como botão morto.
        for (const id of faltam) if (!extras[id]) cartaoGrafico.querySelector(`[data-rs-comparar="${id}"]`)?.remove();
        desenharGrafico();
      });
    }

    // ---------------------------------------------------- alocação por setor
    carregarSetores(consolidado.abertas.map((p) => p.ticker)).then((setores) => {
      if (!vivo) return;
      const alvo = $('#rs-setores', raiz);
      const { setores: lista } = alocacaoPorSetor(consolidado.abertas, setores);
      if (!lista.length) { alvo.innerHTML = '<li class="rs-nota">Nenhuma posição aberta.</li>'; return; }
      const maior = lista.reduce((m, s) => Math.max(m, s.peso), 0) || 1;
      alvo.innerHTML = lista.map((s) => `
        <li title="${esc(s.itens.map((p) => p.ticker).join(', '))}">
          <span class="rs-setor-linha"><span>${esc(s.nome)}</span><b>${pct(s.peso, 1, false)}</b></span>
          <span class="rs-barra"><i style="width:${(s.peso / maior * 100).toFixed(1)}%;background:var(${s.variavel})"></i></span>
        </li>`).join('');
      if (primeira) movimento.crescerBarras(alvo.querySelectorAll('.rs-barra > i'));
      else movimento.chegou(alvo);
    });

    // ---------------------------------------------------------------- posições
    const cartaoPosicoes = $('#rs-posicoes', raiz);
    const duas = cartaoPosicoes.closest('.rs-duas');
    // Linhas da tabela: valor e resultado rolam (e acendem) quando a cotação muda; a ordem por
    // peso que mudou desliza (FLIP) em vez de pular. Só tabela pequena: até 30 posições.
    const linhasDaTabela = () => [...cartaoPosicoes.querySelectorAll('[data-rs-painel="tabela"] .rs-linha')];
    const chaveFlip = `rs:${carteira.id}:linhas`;
    movimento.animarNumeros(cartaoPosicoes.querySelector('[data-rs-painel="tabela"]'));
    if (linhasDaTabela().length <= 30) movimento.flip(chaveFlip, linhasDaTabela(), (el) => el.dataset.ticker, { novosAcendem: false });
    limpezas.push(() => { const l = linhasDaTabela(); if (l.length <= 30) movimento.guardarPosicoes(chaveFlip, l, (el) => el.dataset.ticker); });
    const abrirTransacoes = () => ir('transacoes', ctx.carteira.id);

    const aplicarModo = (escolhido) => {
      for (const botao of cartaoPosicoes.querySelectorAll('[data-rs-modo]')) {
        const ativo = botao.dataset.rsModo === escolhido;
        botao.classList.toggle('ativo', ativo);
        botao.setAttribute('aria-pressed', String(ativo));
      }
      for (const painel of cartaoPosicoes.querySelectorAll('[data-rs-painel]')) {
        const era = painel.classList.contains('esconde');
        painel.classList.toggle('esconde', painel.dataset.rsPainel !== escolhido);
        if (era && painel.dataset.rsPainel === escolhido) movimento.trocaSuave(painel);
      }
      // Em blocos as posições pedem a largura toda, e alocação e operações descem para baixo delas.
      duas.dataset.rsModoAtual = escolhido;
      gravarModo(escolhido);
    };

    cartaoPosicoes.addEventListener('click', (ev) => {
      const botaoModo = ev.target.closest('[data-rs-modo]');
      if (botaoModo) { aplicarModo(botaoModo.dataset.rsModo); return; }
      const encerradas = ev.target.closest('[data-ver-encerradas]');
      if (encerradas) {
        const cartao = $('#cartao-encerradas', raiz);
        const aberto = cartao.classList.toggle('esconde') === false;
        encerradas.setAttribute('aria-expanded', String(aberto));
        if (aberto) cartao.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }
      if (ev.target.closest('[data-rs-linha], [data-rs-bloco]')) abrirTransacoes();
    });

    cartaoPosicoes.addEventListener('keydown', (ev) => {
      if ((ev.key !== 'Enter' && ev.key !== ' ') || !ev.target.matches?.('[data-rs-linha], [data-rs-bloco]')) return;
      ev.preventDefault();
      abrirTransacoes();
    });

    if (precisaLista && !listaPronta) {
      pegarNomesDosPapeis()
        .catch(() => null) // sem a lista (403 fora da área de ações), vale o nome da cotação
        .then((lista) => {
          if (!vivo) return;
          cartaoPosicoes.querySelector('[data-rs-painel="tabela"]').innerHTML = tabelaPosicoes(consolidado.abertas, lista, daCasa, abreTransacoes, `rs:${carteira.id}:pos`);
          movimento.animarNumeros(cartaoPosicoes.querySelector('[data-rs-painel="tabela"]'));
          cartaoPosicoes.querySelector('[data-rs-painel="blocos"]').innerHTML = blocosPosicoes(consolidado.abertas, lista, daCasa, abreTransacoes);
        });
    }

    return limpezas;
  },
};

// ---------------------------------------------------------------------------

/**
 * Legenda miúda da data dos preços, ao lado do patrimônio.
 *
 * Quando algum papel está com preço do dia, "preços de 28/09" mentiria sobre
 * os outros; aí a legenda conta quantos estão pelo fechamento. CDI, BTC e
 * CAIXA não entram em nenhuma das duas contas: são séries próprias, não
 * "preço atrasado". O detalhe por ativo fica no title.
 */
export function legendaDosPrecos(porFechamento, abertas = []) {
  if (!porFechamento?.length) return null;

  const porData = new Map();
  for (const { ticker, dt } of porFechamento) {
    if (!porData.has(dt)) porData.set(dt, []);
    porData.get(dt).push(ticker);
  }
  const datas = [...porData.keys()].sort((a, b) => String(b).localeCompare(String(a)));
  const diaMes = (dt) => fmtData(dt).slice(0, 5);

  const titulo = datas.map((dt) => `Fechamento de ${fmtData(dt)}: ${porData.get(dt).join(', ')}`).join('\n');
  const comPrecoDoDia = abertas.some((p) => p.temPreco && !p.fechamento && !FORA_DA_B3.has(p.ticker));

  let texto;
  if (comPrecoDoDia) {
    const n = porFechamento.length;
    texto = `${n} ${n === 1 ? 'ativo' : 'ativos'} pelo fechamento${datas.length === 1 ? ` de ${diaMes(datas[0])}` : ''}`;
  } else if (datas.length === 1) {
    texto = `preços de ${diaMes(datas[0])}`;
  } else if (datas.length === 2) {
    texto = `preços de ${diaMes(datas[0])} e ${diaMes(datas[1])}`;
  } else {
    texto = `preços de ${diaMes(datas[0])} e anteriores`;
  }
  return { texto, titulo };
}

/** Mesma célula de cotação da tabela: esmaecida no fechamento, asterisco sem preço. */
function cotacaoDoBloco(p) {
  if (!p.temPreco) return `<span class="mudo-2" title="Sem preço: usando o preço médio">${moeda(p.preco)}*</span>`;
  if (p.fechamento) return `<span class="mudo" title="Fechamento de ${fmtData(p.atualizadoEm)}">${moeda(p.preco)}</span>`;
  return moeda(p.preco);
}

function valorizacaoDoBloco(p) {
  const v = p.naoRealizadoPct;
  // Abaixo de meio décimo de ponto o número arredonda para 0,0% e a seta mentiria.
  if (!Number.isFinite(v) || Math.abs(v) < 0.0005) {
    return `<span class="mudo">${pct(0, 1, false)}</span><span class="rs-secundario">${sinalMoeda(p.naoRealizado, true)}</span>`;
  }
  const alta = v > 0;
  return `<span class="${alta ? 'alta' : 'baixa'}"><span class="rs-seta" role="img" aria-label="${alta ? 'alta' : 'queda'}">${alta ? '▲' : '▼'}</span>${pct(Math.abs(v), 1, false)}</span><span class="rs-secundario">${sinalMoeda(p.naoRealizado, true)}</span>`;
}

/** Fração de cota (ETF, FII) em até duas casas no bloco; o número exato fica no title. */
function quantidadeDoBloco(qtd) {
  if (!Number.isFinite(qtd) || Number.isInteger(qtd)) return quantidade(qtd);
  return `<span title="${quantidade(qtd)}">${numero(qtd, 2)}</span>`;
}

/*
 * Um formato de nome para a lista inteira.
 *
 * O nome que chega com a cotação muda com a fonte do preço: o longName da
 * brapi ("Itaú Unibanco Holding S.A."), a descrição da B3 ou vazio no
 * fechamento do COTAHIST. Lido primeiro, ele fazia a mesma lista misturar
 * formatos em produção, os papéis com preço do dia de um jeito e os do
 * fechamento de outro. O nome de pregão da lista do hub vale para todos; o da
 * cotação é reserva de quem não está nela, sem o "S.A." e em caixa alta como
 * os outros.
 * `AGUARDANDO_NOMES` é a lista pedida e ainda não chegada: nenhum nome, para
 * não trocar um formato pelo outro na frente de quem olha.
 */
const AGUARDANDO_NOMES = Symbol('aguardando nomes');

function nomeDaPosicao(p, nomes) {
  if (nomes === AGUARDANDO_NOMES) return '';
  const daLista = nomes?.get(p.ticker);
  if (daLista) return daLista;
  return String(p.nome || '').replace(/\s+/g, ' ').replace(/[\s,-]+S\.?\/?A\.?$/i, '').trim().toLocaleUpperCase('pt-BR');
}

/*
 * Rótulo à esquerda, valor à direita, os mesmos nomes da tabela. O peso fica
 * como par, sem a barrinha no pé que repetia o número e o mapa de alocação;
 * os proventos por papel ficam na tabela.
 */
/** Do maior para o menor peso na carteira, sem depender da ordem em que a lista chegou. */
const porPeso = (posicoes) => [...posicoes].sort((a, b) => (b.peso ?? 0) - (a.peso ?? 0) || (b.valorMercado ?? 0) - (a.valorMercado ?? 0));

function blocoPosicao(p, nomes, daCasa, clicavel) {
  const nome = nomeNaTela(p, nomes, daCasa);
  return `<article class="rs-bloco" data-ticker="${esc(p.ticker)}"${clicavel ? ` data-rs-bloco tabindex="0" role="link" aria-label="${esc(p.ticker)}: abrir transações"` : ''}>
    <div class="rs-bloco-topo">
      <b class="rs-bloco-ticker">${esc(p.ticker)}</b>
      ${nome ? `<span class="rs-bloco-nome" title="${esc(nome)}">${esc(nome)}</span>` : ''}
    </div>
    <div class="rs-bloco-valor">${moeda(p.valorMercado, true)}</div>
    <dl class="rs-bloco-pares">
      <div><dt>Quantidade</dt><dd>${quantidadeDoBloco(p.qtd)}</dd></div>
      <div><dt>Preço médio</dt><dd>${moeda(p.pm)}</dd></div>
      <div><dt>Cotação</dt><dd>${cotacaoDoBloco(p)}</dd></div>
      <div><dt>Resultado</dt><dd>${valorizacaoDoBloco(p)}</dd></div>
      <div><dt>Peso</dt><dd>${pct(p.peso, 1, false)}</dd></div>
    </dl>
  </article>`;
}

/** Posições abertas em cartões, na mesma ordem da tabela. */
export function blocosPosicoes(posicoes, nomes = null, daCasa = null, clicavel = true) {
  if (!posicoes.length) return estadoVazio({ titulo: 'Nenhuma posição aberta' });
  return `<div class="rs-blocos">${porPeso(posicoes).map((p) => blocoPosicao(p, nomes, daCasa, clicavel)).join('')}</div>`;
}

/** Dia de Brasília de um instante: `atualizadoEm` vem em UTC, e depois das 21h já seria amanhã. */
function diaEmBrasilia(instante) {
  const texto = String(instante || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;
  const quando = new Date(texto);
  return Number.isNaN(quando.getTime()) ? '' : quando.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

/**
 * Carimbo dos preços para o cabeçalho das posições. Com uma data só e nenhum
 * papel com preço do dia, é o "fechamento de DD/MM/AAAA" do quadro; com todos
 * no preço do dia, a data da cotação; misturado, vale a legenda de sempre, que
 * conta quantos estão pelo fechamento.
 */
function carimboDosPrecos(porFechamento, abertas) {
  const legenda = legendaDosPrecos(porFechamento, abertas);
  const doDia = abertas.filter((p) => p.temPreco && !p.fechamento && !FORA_DA_B3.has(p.ticker) && p.ticker !== 'CAIXA');
  if (!legenda) {
    const dia = doDia.map((p) => diaEmBrasilia(p.atualizadoEm)).filter(Boolean).sort().pop();
    return dia ? { texto: `cotação de ${fmtData(dia)}`, titulo: 'Último negócio de cada papel no dia' } : null;
  }
  const datas = [...new Set(porFechamento.map((f) => f.dt))];
  if (datas.length === 1 && !doDia.length) return { texto: `fechamento de ${fmtData(datas[0])}`, titulo: legenda.titulo };
  return legenda;
}

/*
 * Nome da empresa como a casa escreve ("BB Seguridade", "Itaú Unibanco"): o do
 * texto do relatório, cadastrado quando o papel entrou. Vale primeiro o desta
 * carteira e depois o de qualquer outra que o login enxerga. Quem não tem texto
 * fica com o nome de pregão da B3 em caixa de leitura.
 */
function nomesDaCasa(carteiraId) {
  const textos = pref('relatorioTextos') || {};
  const nomes = new Map();
  for (const id of [...Object.keys(textos).filter((x) => x !== carteiraId), carteiraId]) {
    for (const [ticker, texto] of Object.entries(textos[id] || {})) {
      if (texto?.nome && !ticker.startsWith('__')) nomes.set(ticker, String(texto.nome));
    }
  }
  return nomes;
}

/** O nome que vai na tela, igual na tabela e nos blocos: o da casa, senão o de pregão em caixa de leitura. */
function nomeNaTela(p, nomes, daCasa) {
  return NOMES_ESPECIAIS[p.ticker] || daCasa?.get(p.ticker) || nomeBonito(nomeDaPosicao(p, nomes), p.ticker);
}

/** O nome da posição como a tabela mostra, para a tela do cliente (views/cliente.js). */
export function nomeDaPosicaoNaTela(p, carteiraId) {
  return nomeNaTela(p, nomesJaCarregados(), nomesDaCasa(carteiraId));
}

/** O que a tabela enxuta não mostra (quantidade, preço médio, cotação, dia, proventos) vai na dica da linha. */
function detalheDaPosicao(p) {
  const partes = [
    `quantidade ${Number.isInteger(p.qtd) ? quantidade(p.qtd) : numero(p.qtd, 2)}`,
    `preço médio ${moeda(p.pm)}`,
    p.temPreco ? `cotação ${moeda(p.preco)}${p.fechamento ? ` (fechamento de ${fmtData(p.atualizadoEm)})` : ''}` : 'sem preço: marcado pelo preço médio',
    Number.isFinite(p.variacaoDia) ? `no dia ${pct(p.variacaoDia, 2)}` : '',
    `resultado ${sinalMoeda(p.naoRealizado, true)}`,
    p.proventos > 0 ? `proventos ${moeda(p.proventos, true)}` : '',
  ];
  return partes.filter(Boolean).join(' · ');
}

/**
 * Posições como no quadro: papel e nome, barra de peso, valor e o resultado
 * contra o preço médio. A barra é relativa à maior posição, não a 100%: numa
 * carteira de quinze papéis a maior tem 13% e todas as barras seriam um toco.
 */
// `chave`: prefixo do odômetro das linhas (motion.js). Linha de tabela não rola na primeira
// pintura; quando valor ou resultado mudam (cotação nova), rola e acende para cima ou para baixo.
function tabelaPosicoes(posicoes, nomes = null, daCasa = null, clicavel = true, chave = '') {
  if (!posicoes.length) return estadoVazio({ titulo: 'Nenhuma posição aberta' });
  const lista = porPeso(posicoes);
  const maior = lista.reduce((m, p) => Math.max(m, p.peso || 0), 0) || 1;

  return `<div class="rs-tabela">
    <div class="rs-tabela-cabeca" aria-hidden="true"><span>Papel</span><span>Peso</span><span>Valor</span><span>Resultado</span></div>
    <ul>
      ${lista.map((p) => {
        const nome = nomeNaTela(p, nomes, daCasa);
        // Caixa e saldo não têm preço médio contra o qual medir: o resultado fica em branco.
        const semResultado = p.ticker === 'CAIXA' || !Number.isFinite(p.naoRealizadoPct) || !(Math.abs(p.custoTotal) > 0);
        // Abaixo de meio décimo de ponto o número arredonda para 0,0%, e sinal ou cor mentiriam.
        const zerado = Math.abs(p.naoRealizadoPct) < 0.0005;
        return `<li class="rs-linha" data-ticker="${esc(p.ticker)}" title="${esc(detalheDaPosicao(p))}"${clicavel
          ? ` data-rs-linha tabindex="0" role="link" aria-label="${esc(p.ticker)}: abrir transações"` : ''}>
          <span class="rs-papel"><b>${esc(p.ticker)}</b>${nome ? ` <span>${esc(nome)}</span>` : ''}${p.qtd < 0 && p.ticker !== 'CAIXA' ? ' <span>(vendido)</span>' : ''}</span>
          <span class="rs-peso"><span class="rs-barra"><i style="width:${(Math.max(0, p.peso || 0) / maior * 100).toFixed(1)}%"></i></span><span>${pct(p.peso, 1, false)}</span></span>
          <span class="rs-dir"${chave ? ` data-mo-num="${esc(`${chave}:${p.ticker}:valor`)}" data-mo-tique` : ''}>${moeda(p.valorMercado, true)}${p.temPreco ? '' : '*'}</span>
          <span class="rs-dir ${semResultado || zerado ? '' : sinalDe(p.naoRealizadoPct)}"${chave ? ` data-mo-num="${esc(`${chave}:${p.ticker}:res`)}" data-mo-tique` : ''}>${semResultado ? '–' : pct(zerado ? 0 : p.naoRealizadoPct, 1)}</span>
        </li>`;
      }).join('')}
    </ul>
  </div>`;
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
