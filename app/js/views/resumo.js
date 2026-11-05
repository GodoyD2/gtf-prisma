// Resumo da carteira: o retrato de hoje.

import { graficoTempo, treemap, rosca, ehNovo } from '../charts.js';
import { moeda, moedaCurta, sinalMoeda, pct, numero, quantidade, dataCurta, data as fmtData } from '../fmt.js';
import { indicadores } from '../metrics.js';
import { FORA_DA_B3 } from '../api.js';
import { esc, icone, estadoVazio, $ } from '../ui.js';
import { recortar, faixaPeriodo, periodoAtual, ir } from '../main.js';
import { temAba } from '../store.js';
import { cabecalho } from '../auth.js';
import { pegarNomesDosPapeis, nomesJaCarregados, pegarAtivo, nomeSetor } from '../ativo/comum.js';
import { abrirFormularioTransacao } from './transacoes.js';

/*
 * Vinte e quatro cores: com dezesseis, a 17ª posição da carteira de
 * dividendos saía com a cor da 1ª, lado a lado no mapa de alocação.
 *
 * O rótulo do mapa escolhe a tinta pela luminância da peça, e essa escolha
 * mora no resumo.css pelo valor da cor: no tema escuro, só as peças escuras
 * (#5c6bf5 e #7064dc) levam tinta clara. Trocar ou acrescentar cor aqui pede
 * conferir o contraste lá. O violeta e o azul da segunda linha foram ajustados
 * para passar de 4,5:1 com a tinta que recebem.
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
const CHAVE_MODO = 'prisma.resumo.posicoes';
const MODOS = [['tabela', 'Tabela'], ['blocos', 'Blocos']];

function lerModo() {
  // Blocos é o padrão; a tabela fica para quem escolher (e a escolha é lembrada).
  try { return localStorage.getItem(CHAVE_MODO) === 'tabela' ? 'tabela' : 'blocos'; } catch { return 'blocos'; }
}

// Alocação: rosca (padrão, o dono gosta dela) ou mapa, lembrado no navegador como as posições.
const CHAVE_ALOCACAO = 'prisma.resumo.alocacao';
function lerAlocacao() {
  try { return localStorage.getItem(CHAVE_ALOCACAO) === 'mapa' ? 'mapa' : 'rosca'; } catch { return 'rosca'; }
}
function gravarAlocacao(v) {
  try { localStorage.setItem(CHAVE_ALOCACAO, v); } catch { /* vale até recarregar */ }
}

// Visual novo: a alocação é "Donut | Blocos", os dois por setor, e o donut é o padrão
// (pedido do dono, 02/10/2026; na tela o nome é Donut, no código segue `rosca`). Chave própria:
// o Clássico guarda rosca/mapa e o padrão dele (rosca) não muda.
const CHAVE_ALOCACAO_NOVO = 'prisma.resumo.alocacao.novo';
function lerAlocacaoNovo() {
  try { return localStorage.getItem(CHAVE_ALOCACAO_NOVO) === 'blocos' ? 'blocos' : 'rosca'; } catch { return 'rosca'; }
}
function gravarAlocacaoNovo(v) {
  try { localStorage.setItem(CHAVE_ALOCACAO_NOVO, v); } catch { /* vale até recarregar */ }
}

/*
 * Setor de cada papel, para a alocação do visual novo.
 *
 * Vem de `/api/ativo?setoresDe=`, que devolve a classificação da B3 só dos
 * papéis pedidos e NÃO exige a área de ações: login que só vê uma carteira
 * também tem a alocação colorida (antes lia o hub, que exige a área, e nesses
 * logins tudo virava "Exterior" e "Outros"). Falhou, o BDR vira "Exterior" e o
 * resto "Outros": a tela nunca espera o setor para existir.
 */
const setoresPedidos = new Map();
function carregarSetores(tickers) {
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

/*
 * Cor por setor, tom pelo peso.
 *
 * Os oito maiores setores levam as cores de setor (--setor-1 a 8); o resto
 * fica grafite (--setor-outros). Cada ativo é a cor do setor misturada à
 * superfície do cartão, e o mais pesado do setor é o tom mais cheio. A rosca
 * e os pontos da lista não levam texto por cima e podem ser um pouco mais
 * cheios (`realce`) que os blocos, onde o nome precisa de contraste.
 */
const VARS_SETOR = ['--setor-1', '--setor-2', '--setor-3', '--setor-4', '--setor-5', '--setor-6', '--setor-7', '--setor-8'];
/*
 * Na rosca cada papel do setor ganha a sua variação da cor do setor, por POSIÇÃO.
 *
 * Pelo peso relativo (como nos blocos), dois papéis de peso parecido saíam com
 * a mesma cor, e o intervalo inteiro cabia em 16 pontos de mistura: uma carteira
 * com um setor dominante virava um anel de uma cor só. Só escurecer também ficou
 * pouco. Agora o matiz gira um pouco para cada lado (no máximo 24 graus, para não
 * invadir a cor do setor vizinho) e a luminosidade alterna entre mais escuro e
 * mais claro: vizinhos de anel nunca ficam parecidos, e a família do setor ainda
 * se reconhece. A fatia não leva texto por cima, então pode ser cor cheia.
 *
 * Navegador sem cor relativa (`oklch(from ...)`) cai na mistura com a superfície.
 */
const DEGRAUS_DA_FATIA = [[0, 0], [-0.11, 16], [0.09, -16], [-0.2, 24], [0.15, -24], [-0.27, 8], [0.2, -8], [-0.32, 0]];
let corRelativa = null;
const temCorRelativa = () => {
  if (corRelativa === null) {
    try { corRelativa = CSS.supports('color', 'oklch(from red l c h)'); } catch { corRelativa = false; }
  }
  return corRelativa;
};
const tintaDaFatia = (variavel, posicao, quantos) => {
  if (!temCorRelativa()) {
    const passo = quantos > 1 ? Math.min(0.17, 0.6 / (quantos - 1)) : 0;
    return `color-mix(in oklab, var(${variavel}) ${Math.round((1 - passo * posicao) * 100)}%, var(--superficie))`;
  }
  const [dl, dh] = DEGRAUS_DA_FATIA[posicao % DEGRAUS_DA_FATIA.length];
  if (!dl && !dh) return `var(${variavel})`;
  return `oklch(from var(${variavel}) clamp(0.36, calc(l + ${dl}), 0.86) c calc(h + ${dh}))`;
};
const tintaDoSetor = (variavel, relativo, realce = false) =>
  `color-mix(in oklab, var(${variavel}) calc((var(--aloc-k) + var(--aloc-passo) * ${relativo.toFixed(3)}${realce ? ' + var(--aloc-realce)' : ''}) * 100%), var(--superficie))`;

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
  /*
   * Todo setor leva cor, inclusive "Outros" e "Caixa" (que só vão para o fim).
   * O grafite repetido era o que deixava a rosca sem graça; passando de oito
   * setores a paleta dá a volta, e a segunda volta começa noutro degrau para
   * não repetir a cor exata da primeira.
   */
  const genericos = new Set(['Outros', 'Caixa']);
  const lista = [...mapa.values()].sort((a, b) => (genericos.has(a.nome) - genericos.has(b.nome)) || (b.valor - a.valor));
  const ordem = [];
  for (const [indice, s] of lista.entries()) {
    s.peso = s.valor / total;
    s.variavel = VARS_SETOR[indice % VARS_SETOR.length];
    const volta = Math.floor(indice / VARS_SETOR.length) * 3;
    s.itens.sort((a, b) => b.valorMercado - a.valorMercado);
    const maior = s.itens[0].valorMercado;
    const menor = s.itens[s.itens.length - 1].valorMercado;
    for (const [posicao, p] of s.itens.entries()) {
      const relativo = maior > menor ? (p.valorMercado - menor) / (maior - menor) : 1;
      ordem.push({
        ticker: p.ticker,
        setor: s.nome,
        valor: p.valorMercado,
        peso: p.valorMercado / total,
        extra: p.naoRealizadoPct,
        cor: tintaDoSetor(s.variavel, relativo),
        corForte: tintaDaFatia(s.variavel, posicao + volta, s.itens.length),
      });
    }
  }
  const coloridos = lista.filter((s) => s.variavel !== '--setor-outros');
  const cinzas = lista.filter((s) => s.variavel === '--setor-outros');
  const legenda = coloridos.map((s) => ({ nome: s.nome, peso: s.peso, variavel: s.variavel }));
  if (cinzas.length === 1) legenda.push({ nome: cinzas[0].nome, peso: cinzas[0].peso, variavel: '--setor-outros' });
  else if (cinzas.length > 1) {
    legenda.push({
      nome: 'Outros setores',
      peso: cinzas.reduce((t, s) => t + s.peso, 0),
      variavel: '--setor-outros',
      dica: cinzas.map((s) => s.nome).join(', '),
    });
  }
  return { total, setores: lista, legenda, ordem };
}

/** Valor do herói do Novo: R$ pequeno, inteiro cheio, centavos atenuados. */
function moedaHeroi(valor) {
  const texto = moeda(valor);
  const partes = /^(-?)R\$\s*([\d.]+),(\d+)$/.exec(texto.replace(/\u00a0/g, ' '));
  if (!partes) return esc(texto);
  const [, sinal, inteiro, centavos] = partes;
  return `<span class="moeda"><span class="moeda-simbolo">${sinal ? '−' : ''}R$</span><span class="moeda-inteiro">${inteiro}</span><span class="moeda-centavos">,${centavos}</span></span>`;
}

function gravarModo(modo) {
  try { localStorage.setItem(CHAVE_MODO, modo); } catch { /* aba anônima ou cota cheia: vale até recarregar */ }
}

// A nota de como o número é feito fica no title: na tela ela era uma segunda
// linha em cada item, explicando o que o rótulo já diz. `apoio` é a exceção,
// um dado que o rótulo não diz, miúdo embaixo dele.
function linhaDecomposicao(rotulo, valor, cor, nota = '', apoio = '') {
  return `<div class="decomposicao-linha" data-cor="${cor}">
    <span${nota ? ` title="${esc(nota)}"` : ''}>${esc(rotulo)}${apoio ? `<small class="rs-decomp-apoio">${esc(apoio)}</small>` : ''}</span>
    <span>${moeda(valor)}</span>
  </div>`;
}

/*
 * Um número de proventos só na tela. A faixa de indicadores mostrava
 * "Proventos 12 meses R$ 12.615" logo abaixo dos "Proventos recebidos
 * R$ 12.696,98" do herói: dois valores quase iguais em blocos vizinhos. O de
 * doze meses fica no title, e na tela vai só o que ele acrescenta, o rendimento
 * sobre o custo.
 */
function apoioDosProventos(proventos, custo) {
  const doze = proventos?.ultimos12;
  if (!Number.isFinite(doze) || doze <= 0) return { nota: '', apoio: '' };
  const rendimento = custo > 0 ? doze / custo : null;
  return {
    nota: `${moeda(doze)} nos últimos 12 meses${rendimento !== null ? `, ${pct(rendimento, 1, false)} do custo das posições` : ''}`,
    apoio: rendimento !== null ? `12 meses: ${pct(rendimento, 1, false)} do custo` : '',
  };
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

    const { consolidado, proventos, taxaInterna } = ctx;
    const pontos = recortar(ctx.pontos, periodoAtual());

    // Volatilidade e drawdown falam do período escolhido, igual ao gráfico. Moram no pé do cartão do
    // patrimônio: numa faixa própria, os dois números sozinhos ocupavam a largura da tela.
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
    // e vai miúda junto do patrimônio, que é o número que ela carimba.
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
    const referencia = legendaDosPrecos(ctx.porFechamento, consolidado.abertas);
    const novo = ehNovo();
    const proventosApoio = apoioDosProventos(proventos, consolidado.custoDasAbertas);

    // Nome das empresas (ver `nomeDaPosicao`): com a área de ações, a lista do
    // hub manda, e enquanto ela não chega a posição fica só com o ticker.
    const precisaLista = temAba('ativo') && consolidado.abertas.some((p) => !FORA_DA_B3.has(p.ticker) && p.ticker !== 'CAIXA');
    const listaPronta = precisaLista ? nomesJaCarregados() : null;
    const nomes = listaPronta || (precisaLista ? AGUARDANDO_NOMES : null);

    /*
     * No pé do herói só a TIR. Rendimento bruto e retorno sobre o capital
     * saíram: são o patrimônio menos o capital investido e essa diferença sobre
     * ele, contas dos números logo acima, e no período completo o retorno
     * ficava ao lado do retorno do selo, quase igual.
     */
    raiz.innerHTML = `
      ${avisos.join('')}

      <div class="grade g-principal">
        <div class="cartao rs-heroi-cartao">
          <div class="heroi">
            <div class="empilha" style="gap:9px">
              <div class="rs-patrimonio-cabeca">
                <span class="rotulo">Patrimônio</span>
                ${referencia ? `<span class="rs-referencia" title="${esc(referencia.titulo)}">${esc(referencia.texto)}</span>` : ''}
              </div>
              <span class="heroi-valor">${novo ? moedaHeroi(consolidado.patrimonio) : moeda(consolidado.patrimonio)}</span>
              <span class="heroi-delta ${retornoPeriodo > 0 ? 'pos' : retornoPeriodo < 0 ? 'neg' : 'zero'}" title="Retorno do período, ponderado pelo tempo (desconta aportes e retiradas)">
                ${novo && retornoPeriodo !== 0 ? `<span class="rs-seta" aria-hidden="true">${retornoPeriodo > 0 ? '▲' : '▼'}</span>` : ''}${pct(retornoPeriodo)} <span style="opacity:.65">no período</span>
              </span>
            </div>

            <div class="decomposicao">
              ${linhaDecomposicao('Capital investido', consolidado.fluxoCaixa, 'caixa', 'Compras menos vendas menos proventos')}
              ${linhaDecomposicao('Custo das posições', consolidado.custoDasAbertas, 'custo', 'Quantidade vezes preço médio de cada posição aberta')}
              ${linhaDecomposicao('Proventos recebidos', consolidado.proventos, 'provento', proventosApoio.nota, proventosApoio.apoio)}
            </div>

            ${taxaInterna !== null || ind ? `<div class="chave-valor rs-heroi-pe">
              ${taxaInterna !== null ? `<div><span class="indicador-ajuda" title="Taxa interna de retorno: o retorno anualizado do seu dinheiro, considerando quando cada aporte entrou.">TIR anualizada</span>
                <span class="${taxaInterna >= 0 ? 'alta' : 'baixa'}">${pct(taxaInterna)}</span></div>` : ''}
              ${ind ? `<div><span class="indicador-ajuda" title="Desvio-padrão dos retornos diários do período, anualizado.">Volatilidade</span>
                <span>${pct(ind.volatilidade, 1, false)}</span></div>
              <div><span class="indicador-ajuda" title="${esc(`Maior queda do pico ao fundo no período${ind.drawdown.fundo ? `, com o fundo em ${fmtData(ind.drawdown.fundo)}` : ''}.`)}">Drawdown máximo</span>
                <span class="baixa">${pct(ind.drawdownMaximo, 1, false)}</span></div>` : ''}
            </div>` : ''}
          </div>
        </div>

        <div class="cartao rs-evolucao">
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


      ${novo ? `<div class="cartao" id="rs-alocacao">
        <div class="cartao-cabeca">
          <div><h3>Alocação</h3><div class="rotulo">por valor de mercado · cor pelo setor</div></div>
          <div class="segmento rs-modo" role="group" aria-label="Forma da alocação">
            ${[['rosca', 'Donut'], ['blocos', 'Blocos']].map(([id, r]) => `<button type="button" data-rs-alocacao="${id}" class="${id === lerAlocacaoNovo() ? 'ativo' : ''}" aria-pressed="${id === lerAlocacaoNovo()}">${r}</button>`).join('')}
          </div></div>
        <div class="cartao-corpo rs-aloc-novo">
          <ul class="rs-setores" aria-label="Setores"></ul>
          <div id="g-alocacao"><div class="esqueleto" style="height:280px"></div></div>
        </div>
      </div>` : `<div class="cartao" id="rs-alocacao">
        <div class="cartao-cabeca"><h3>Alocação do patrimônio</h3>
          <div class="segmento rs-modo" role="group" aria-label="Exibição da alocação">
            ${[['rosca', 'Donut'], ['mapa', 'Mapa']].map(([id, r]) => `<button type="button" data-rs-alocacao="${id}" class="${id === lerAlocacao() ? 'ativo' : ''}" aria-pressed="${id === lerAlocacao()}">${r}</button>`).join('')}
          </div></div>
        <div class="cartao-corpo rs-mapa"><div id="g-alocacao"></div></div>
      </div>`}

      <div class="cartao rs-posicoes" id="rs-posicoes">
        <div class="cartao-cabeca">
          <div><h3>Posições</h3><div class="rotulo">${consolidado.abertas.length} papéis em carteira</div></div>
          <div class="linha-flex rs-posicoes-acoes">
            <div class="segmento rs-modo" role="group" aria-label="Exibição das posições">
              ${MODOS.map(([id, rotulo]) => `<button type="button" data-rs-modo="${id}" class="${id === modo ? 'ativo' : ''}" aria-pressed="${id === modo}">${rotulo}</button>`).join('')}
            </div>
            ${consolidado.fechadas.length ? `<button class="btn btn-p" data-ver-encerradas>${consolidado.fechadas.length} ${consolidado.fechadas.length === 1 ? 'encerrada' : 'encerradas'}</button>` : ''}
          </div>
        </div>
        <div class="cartao-corpo sem-respiro">
          <div class="tabela-envolve ${modo === 'tabela' ? '' : 'esconde'}" data-rs-painel="tabela">${tabelaPosicoes(consolidado.abertas, consolidado.patrimonio, nomes)}</div>
          <div class="${modo === 'blocos' ? '' : 'esconde'}" data-rs-painel="blocos">${blocosPosicoes(consolidado.abertas, nomes)}</div>
        </div>
      </div>

      ${consolidado.fechadas.length ? `<div class="cartao esconde" id="cartao-encerradas">
        <div class="cartao-cabeca"><h3>Posições encerradas</h3><span class="rotulo">resultado já realizado</span></div>
        <div class="cartao-corpo sem-respiro"><div class="tabela-envolve">${tabelaEncerradas(consolidado.fechadas)}</div></div>
      </div>` : ''}`;

    // -------------------------------------------------------------- gráficos
    const datas = pontos.map((p) => p.dt);
    // Novo: patrimônio no acento com área, capital em grafite, custo em grafite pontilhado (como no preview).
    const seriesGrafico = novo ? [
      { id: 'patrimonio', nome: 'Patrimônio', cor: 'var(--vivo)', valores: pontos.map((p) => p.patrimonio), area: true, largura: 2 },
      { id: 'fluxo', nome: 'Capital investido', cor: 'var(--serie-6)', valores: pontos.map((p) => p.fluxo), largura: 1.5 },
      { id: 'custo', nome: 'Custo das posições', cor: 'var(--serie-6)', valores: pontos.map((p) => p.custo), tracejada: 'pontos', largura: 1.6, oculta: true },
    ] : [
      { id: 'patrimonio', nome: 'Patrimônio', cor: 'var(--brand-vivo)', corReal: '#5c6bf5', valores: pontos.map((p) => p.patrimonio), area: true, largura: 2 },
      { id: 'fluxo', nome: 'Capital investido', cor: '#8b95f8', valores: pontos.map((p) => p.fluxo), largura: 1.5 },
      { id: 'custo', nome: 'Custo das posições', cor: '#e3b341', valores: pontos.map((p) => p.custo), tracejada: true, largura: 1.3, oculta: true },
    ].map((s) => ({ ...s, cor: s.corReal || s.cor }));

    const alvoPatrimonio = $('#g-patrimonio', raiz);
    const cartaoGrafico = alvoPatrimonio.closest('.cartao');
    const cartaoHeroi = cartaoGrafico.previousElementSibling;
    /*
     * O cartão do gráfico estica até a altura do herói ao lado, e com 288 px
     * fixos sobrava vão: embaixo do eixo em tela cheia, no meio do herói
     * quando a legenda desce para a segunda linha. A medida é feita com o
     * gráfico fora da conta, para quem mandar na altura da linha ser o herói.
     * Empilhados (janela estreita), fica a altura de sempre.
     */
    const alturaDoGrafico = () => {
      if (Math.abs(cartaoHeroi.getBoundingClientRect().top - cartaoGrafico.getBoundingClientRect().top) > 1) return 288;
      alvoPatrimonio.style.height = '0px';
      const livre = cartaoGrafico.clientHeight - cartaoGrafico.querySelector('.cartao-cabeca').offsetHeight - alvoPatrimonio.parentElement.offsetHeight;
      alvoPatrimonio.style.height = '';
      return Math.round(Math.min(420, Math.max(240, livre)));
    };
    let alturaGrafico = alturaDoGrafico();
    let desenharPatrimonio = graficoTempo(alvoPatrimonio, { datas, series: seriesGrafico, altura: alturaGrafico });
    limpezas.push(() => desenharPatrimonio());
    // A fonte da web que chega depois da primeira medida muda a altura do herói.
    document.fonts?.ready.then(() => {
      if (!vivo) return;
      const nova = alturaDoGrafico();
      if (Math.abs(nova - alturaGrafico) < 4) return;
      alturaGrafico = nova;
      desenharPatrimonio();
      desenharPatrimonio = graficoTempo(alvoPatrimonio, { datas, series: seriesGrafico, altura: alturaGrafico });
    });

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
      desenharPatrimonio = graficoTempo(alvoPatrimonio, { datas, series: seriesGrafico, altura: alturaGrafico });
    });

    // Alocação: rosca com legenda curta (os maiores e "outros") ou mapa, um de cada vez.
    const comAtivos = consolidado.abertas.map((p, i) => ({
      nome: p.ticker,
      valor: p.valorMercado,
      peso: p.peso,
      cor: corDoAtivo(i),
      extra: p.naoRealizadoPct,
    }));

    let limparAlocacao = () => {};
    const desenharAlocacao = (tipo) => {
      limparAlocacao();
      const alvo = $('#g-alocacao', raiz);
      // O mapa deixa altura e classe no contêiner; sem limpar, a rosca herdava a caixa dele e sobrava vão.
      alvo.className = '';
      alvo.removeAttribute('style');
      alvo.innerHTML = '';
      alvo.closest('.cartao-corpo')?.classList.toggle('rs-corpo-rosca', tipo !== 'mapa');
      if (tipo === 'mapa') { limparAlocacao = treemap(alvo, { itens: comAtivos, altura: 292 }); return; }
      // Legenda com os oito maiores e o resto somado: a lista de 17 linhas era o que poluía.
      const MAX = 8;
      const principais = comAtivos.slice(0, MAX);
      const resto = comAtivos.slice(MAX);
      const pesoResto = resto.reduce((t, x) => t + (x.peso || 0), 0);
      alvo.innerHTML = `<div class="rs-rosca"><div class="rs-rosca-grafico"></div>
        <div class="rs-rosca-legenda">
          ${principais.map((x) => `<div><span class="rs-cor" style="background:${x.cor}"></span><b>${esc(x.nome)}</b><span>${pct(x.peso, 1, false)}</span></div>`).join('')}
          ${resto.length ? `<div class="rs-outros" title="${esc(resto.map((x) => x.nome).join(', '))}"><span class="rs-cor"></span><b>Outros ${resto.length}</b><span>${pct(pesoResto, 1, false)}</span></div>` : ''}
        </div></div>`;
      limparAlocacao = rosca(alvo.querySelector('.rs-rosca-grafico'), {
        itens: comAtivos, altura: 250,
        centro: { valor: moedaCurta(consolidado.patrimonio), rotulo: 'patrimônio' },
      });
    };
    if (novo) {
      limpezas.push(montarAlocacaoNovo(raiz, consolidado, () => vivo));
    } else {
    desenharAlocacao(lerAlocacao());
    limpezas.push(() => limparAlocacao());
    $('#rs-alocacao', raiz).addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-rs-alocacao]');
      if (!b) return;
      gravarAlocacao(b.dataset.rsAlocacao);
      for (const x of $('#rs-alocacao', raiz).querySelectorAll('[data-rs-alocacao]')) {
        const ativo = x === b; x.classList.toggle('ativo', ativo); x.setAttribute('aria-pressed', ativo);
      }
      desenharAlocacao(b.dataset.rsAlocacao);
    });
    }

    // Encerradas
    raiz.querySelector('[data-ver-encerradas]')?.addEventListener('click', (ev) => {
      const cartao = $('#cartao-encerradas', raiz);
      cartao.classList.toggle('esconde');
      if (!cartao.classList.contains('esconde')) cartao.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    // Posições: alternância tabela/blocos, e linha ou bloco abrem as transações.
    const cartaoPosicoes = $('#rs-posicoes', raiz);
    const abrirTransacoes = () => ir('transacoes', ctx.carteira.id);

    const aplicarModo = (escolhido) => {
      for (const botao of cartaoPosicoes.querySelectorAll('[data-rs-modo]')) {
        const ativo = botao.dataset.rsModo === escolhido;
        botao.classList.toggle('ativo', ativo);
        botao.setAttribute('aria-pressed', String(ativo));
      }
      for (const painel of cartaoPosicoes.querySelectorAll('[data-rs-painel]')) {
        painel.classList.toggle('esconde', painel.dataset.rsPainel !== escolhido);
      }
      gravarModo(escolhido);
    };

    cartaoPosicoes.addEventListener('click', (ev) => {
      const botaoModo = ev.target.closest('[data-rs-modo]');
      if (botaoModo) { aplicarModo(botaoModo.dataset.rsModo); return; }
      if (ev.target.closest('tr[data-ticker], [data-rs-bloco]')) abrirTransacoes();
    });

    cartaoPosicoes.addEventListener('keydown', (ev) => {
      if ((ev.key !== 'Enter' && ev.key !== ' ') || !ev.target.matches?.('[data-rs-bloco]')) return;
      ev.preventDefault();
      abrirTransacoes();
    });

    if (precisaLista && !listaPronta) {
      pegarNomesDosPapeis()
        .catch(() => null) // sem a lista (403 fora da área de ações), vale o nome da cotação
        .then((lista) => {
          if (!vivo) return;
          cartaoPosicoes.querySelector('[data-rs-painel="tabela"]').innerHTML = tabelaPosicoes(consolidado.abertas, consolidado.patrimonio, lista);
          cartaoPosicoes.querySelector('[data-rs-painel="blocos"]').innerHTML = blocosPosicoes(consolidado.abertas, lista);
        });
    }

    return limpezas;
  },
};

// ---------------------------------------------------------------------------

/*
 * Alocação do visual novo: legenda de setores em cima e, embaixo, blocos ou
 * rosca, os dois coloridos pelo setor. A rosca vem com a lista de ativos ao
 * lado (ponto, ticker, peso, valor), e passar numa fatia acende a linha dela.
 * Devolve a limpeza.
 */
function montarAlocacaoNovo(raiz, consolidado, aindaVivo) {
  const cartao = $('#rs-alocacao', raiz);
  const alvo = $('#g-alocacao', raiz);
  const listaSetores = cartao.querySelector('.rs-setores');
  let dados = null;
  let limpar = () => {};
  let desligado = false;

  const desenhar = (tipo) => {
    limpar();
    limpar = () => {};
    alvo.className = '';
    alvo.removeAttribute('style');
    alvo.innerHTML = '';
    if (!dados?.ordem.length) { alvo.innerHTML = estadoVazio({ titulo: 'Nenhuma posição aberta' }); return; }
    const { ordem, total, setores } = dados;
    if (tipo === 'rosca') {
      const ativos = ordem.filter((p) => p.ticker !== 'CAIXA').length;
      alvo.innerHTML = `<div class="rs-aloc-rosca">
        <div class="rs-aloc-rosca-grafico"><div></div></div>
        <ol class="rs-aloc-lista" aria-label="Ativos por peso">${[...ordem].sort((a, b) => b.valor - a.valor).map((p) => `
          <li class="rs-aloc-item" data-ticker="${esc(p.ticker)}" title="${esc(`${p.ticker} · ${p.setor}`)}">
            <span class="rs-aloc-ponto" style="background:${p.corForte}" aria-hidden="true"></span>
            <span class="rs-aloc-nome">${esc(p.ticker)}</span>
            <span class="rs-aloc-peso">${pct(p.peso, 1, false)}</span>
            <span class="rs-aloc-valor">${moeda(p.valor, true)}</span>
          </li>`).join('')}</ol>
      </div>`;
      const linhas = [...alvo.querySelectorAll('.rs-aloc-item')];
      limpar = rosca(alvo.querySelector('.rs-aloc-rosca-grafico > div'), {
        itens: ordem.map((p) => ({ nome: p.ticker, valor: p.valor, peso: p.peso, cor: p.corForte, texto: moedaCurta(p.valor) })),
        altura: 236,
        centro: {
          valor: moedaCurta(total),
          rotulo: `${ativos} ${ativos === 1 ? 'ativo' : 'ativos'} · ${setores.length} ${setores.length === 1 ? 'setor' : 'setores'}`,
        },
        aoLer: (item) => {
          for (const li of linhas) li.toggleAttribute('data-lida', !!item && li.dataset.ticker === item.nome);
        },
      });
      return;
    }
    limpar = treemap(alvo, {
      itens: ordem.map((p) => ({ nome: p.ticker, valor: p.valor, peso: p.peso, cor: p.cor, grupo: p.setor, extra: p.extra })),
      // Ordem de peso na carteira inteira (pedido do dono): o setor fica na cor e na dica.
      agrupar: false,
      altura: alvo.clientWidth && alvo.clientWidth < 520 ? 340 : 292,
    });
  };

  carregarSetores(consolidado.abertas.map((p) => p.ticker)).then((setores) => {
    if (desligado || !aindaVivo()) return;
    dados = alocacaoPorSetor(consolidado.abertas, setores);
    listaSetores.innerHTML = dados.legenda.map((s) => `
      <li class="rs-setor"${s.dica ? ` title="${esc(s.dica)}"` : ''}>
        <span class="rs-setor-marca" style="background:var(${s.variavel})" aria-hidden="true"></span>${esc(s.nome)} <b>${pct(s.peso, 1, false)}</b>
      </li>`).join('');
    desenhar(lerAlocacaoNovo());
  });

  const aoClicar = (ev) => {
    const b = ev.target.closest('[data-rs-alocacao]');
    if (!b) return;
    gravarAlocacaoNovo(b.dataset.rsAlocacao);
    for (const x of cartao.querySelectorAll('[data-rs-alocacao]')) {
      const ativo = x === b; x.classList.toggle('ativo', ativo); x.setAttribute('aria-pressed', ativo);
    }
    if (dados) desenhar(b.dataset.rsAlocacao);
  };
  cartao.addEventListener('click', aoClicar);

  return () => { desligado = true; limpar(); cartao.removeEventListener('click', aoClicar); };
}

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

function blocoPosicao(p, nomes) {
  const nome = nomeDaPosicao(p, nomes);
  return `<article class="rs-bloco" data-rs-bloco data-ticker="${esc(p.ticker)}" tabindex="0" role="link" aria-label="${esc(p.ticker)}: abrir transações">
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
export function blocosPosicoes(posicoes, nomes = null) {
  if (!posicoes.length) return estadoVazio({ titulo: 'Nenhuma posição aberta' });
  return `<div class="rs-blocos">${porPeso(posicoes).map((p) => blocoPosicao(p, nomes)).join('')}</div>`;
}

function tabelaPosicoes(posicoes, patrimonio, nomes = null) {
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
      ${porPeso(posicoes).map((p) => `
        <tr data-ticker="${esc(p.ticker)}" style="cursor:pointer">
          <td class="texto peso-fundo" style="--peso:${(p.peso * 100).toFixed(1)}%">
            <div class="papel"><b>${esc(p.ticker)}</b>${nomeDaPosicao(p, nomes) ? `<small>${esc(nomeDaPosicao(p, nomes))}</small>` : ''}</div>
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
