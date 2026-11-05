// Tela Ações (#/ativo e #/ativo/PETR4).
//
// Sem ticker é o hub: a busca por qualquer papel do universo, os favoritos e
// os vistos por último, o humor do último pregão, os rankings do mercado e o
// estado do acervo de research. Com ticker, a tela só abre a página da
// empresa, que mora em app/js/ativo/pagina.js com as abas.
//
// O hub responde a pergunta de quem chega sem papel em mente ("o que está
// barato, o que pagou dividendo, o que andou hoje") com cinco linhas por
// assunto e o caminho para a lista inteira na busca avançada. Não recalcula
// nada: rankings, amplitude e critérios vêm prontos de /api/ativo.

import * as fmt from '../fmt.js';
import { esc, estadoVazio, delegar } from '../ui.js';
import {
  pegarAtivo, campoDeBusca, lerFavoritos, alternarFavorito, lerRecentes, itemDaBusca, papelHtml, traco, recado,
  linkEmpresa, linkComparar, limparTicker, MAXIMO_COMPARAR, comAbasDeAcoes,
} from '../ativo/comum.js';
import { formatarIndicador, classeDoValor, leitorDoUniverso } from '../ativo/catalogo.js';
import { pedirBuscaAvancada } from './acoes.js';

const fin = Number.isFinite;

// ===========================================================================
// Rankings
// ===========================================================================

/*
 * Cada ranking do servidor ligado à chave do catálogo que o ordena.
 *
 * A chave dá o formato do número e a coluna da busca avançada no "ver todos";
 * os filtros extras reproduzem lá o recorte que o servidor fez aqui (a
 * liquidez mínima vale para todos e vem de `criterios`). `aproximado` marca o
 * ranking com um corte que a tabela do universo não tem como repetir (o
 * trimestre que sequestra o lucro, as três casas com alvo em real): a lista
 * de lá pode trazer quem o ranking deixou fora, e a nota diz isso em vez de
 * prometer "a mesma lista".
 *
 * `marcaDistorcao` liga o asterisco do trimestre que sequestra o lucro. Só o
 * DY o mostra: P/L, ROE, margem e Fórmula Mágica já tiram esses papéis no
 * servidor, e em preço, valor de mercado e consenso o número não depende do
 * lucro, então a marca ali seria ruído ao lado de um número que está certo.
 */
const RANKINGS = {
  maioresDy: { titulo: 'Maiores dividend yields', chave: 'dy', dir: 'desc', marcaDistorcao: true },
  menoresPl: { titulo: 'Menores P/L', chave: 'pl', dir: 'asc', aproximado: true },
  maioresRoe: { titulo: 'Maiores ROE', chave: 'roe', dir: 'desc', aproximado: true },
  maioresMargens: {
    titulo: 'Maiores margens líquidas', chave: 'margemLiquida', dir: 'desc', aproximado: true,
    pedido: { excluirFinanceiras: true, faixas: [{ chave: 'margemLiquida', max: 1 }] },
  },
  maioresAltasDia: { titulo: 'Maiores altas', chave: 'd1', dir: 'desc' },
  maioresBaixasDia: { titulo: 'Maiores baixas', chave: 'd1', dir: 'asc' },
  maioresAltasAno: { titulo: 'Maiores altas', chave: 'ytd', dir: 'desc' },
  maioresBaixasAno: { titulo: 'Maiores baixas', chave: 'ytd', dir: 'asc' },
  maioresValor: { titulo: 'Valor de mercado', chave: 'valorDeMercado', dir: 'desc' },
  maisCobertos: { titulo: 'Mais cobertas pelo research', chave: 'casas', dir: 'desc', pedido: { soResearch: true } },
  maiorUpside: {
    titulo: 'Potencial pelo consenso', chave: 'upside', dir: 'desc', aproximado: true,
    pedido: { soResearch: true, faixas: [{ chave: 'casas', min: 3 }] },
  },
  formulaMagica: {
    titulo: 'Fórmula Mágica', chave: 'magicRank', dir: 'asc',
    pedido: { faixas: [{ chave: 'magicRank', min: 1 }] },
  },
};

/*
 * Seções por função, na ordem da pergunta: o que o mercado fez, o que os
 * números dizem, o que as casas dizem. Altas e baixas dividem um cartão com
 * alternância: são a mesma pergunta lida dos dois lados, e dois cartões
 * vizinhos repetiriam o título.
 */
const SECOES = [
  {
    id: 'movimento', titulo: 'Movimento',
    cartoes: [
      { tipo: 'amplitude' },
      { id: 'dia', titulo: 'Último pregão', pares: ['maioresAltasDia', 'maioresBaixasDia'] },
      { id: 'ano', titulo: 'No ano', pares: ['maioresAltasAno', 'maioresBaixasAno'] },
    ],
  },
  {
    id: 'fundamentos', titulo: 'Fundamentos',
    // Margens e "mais cobertas" saíram do hub (ficam na busca avançada): eram cartões além do contrato.
    cartoes: ['maioresDy', 'menoresPl', 'maioresRoe', 'formulaMagica', 'maioresValor'].map((id) => ({ id, ranking: id })),
  },
  {
    id: 'research', titulo: 'Research',
    cartoes: [{ id: 'maiorUpside', ranking: 'maiorUpside' }, { tipo: 'acervo' }],
  },
];

const LINHAS_POR_RANKING = 5;

// Lado escolhido nos cartões de altas e baixas: vale enquanto a aba estiver aberta.
const ladoDoCartao = { dia: 0, ano: 0 };

// ===========================================================================
// Base de preço
// ===========================================================================

/* A tolerância de sempre da tela: mais de três pregões é base parada. */
const PREGOES_DE_TOLERANCIA = 3;

function pregoesDesde(iso) {
  if (!iso) return null;
  const fim = new Date();
  let n = 0;
  for (const d = new Date(`${iso}T12:00:00`); d < fim; d.setDate(d.getDate() + 1)) {
    const dia = d.getDay();
    if (dia !== 0 && dia !== 6) n++;
  }
  // O próprio dia do fechamento não conta como atraso.
  return Math.max(0, n - 1);
}

function avisoDeBase(dataPreco) {
  const atraso = pregoesDesde(dataPreco);
  if (atraso === null || atraso <= PREGOES_DE_TOLERANCIA) return '';
  return recado(`Base de preços no fechamento de ${fmt.data(dataPreco)}, há ${atraso} pregões: rankings, retornos e múltiplos usam esse fechamento até a próxima atualização.`);
}


/** "R$ 1 milhão", "R$ 500 mil": o corte de liquidez escrito como se fala. */
function reaisPorExtenso(v) {
  if (!fin(v) || v <= 0) return null;
  if (v >= 1e9) return `R$ ${fmt.numero(v / 1e9, v % 1e9 ? 1 : 0)} ${v >= 2e9 ? 'bilhões' : 'bilhão'}`;
  if (v >= 1e6) return `R$ ${fmt.numero(v / 1e6, v % 1e6 ? 1 : 0)} ${v >= 2e6 ? 'milhões' : 'milhão'}`;
  if (v >= 1e3) return `R$ ${fmt.numero(v / 1e3, 0)} mil`;
  return fmt.moeda(v, true);
}

/** Data e hora locais de um carimbo ISO: "28/09/2026 às 11:43". */
function dataHora(iso) {
  const d = new Date(iso ?? '');
  if (Number.isNaN(d.getTime())) return '–';
  return `${fmt.data(d.toLocaleDateString('sv-SE'))} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

// ===========================================================================
// Topo: busca, favoritos e vistos
// ===========================================================================

function chipHtml(ticker, item, cotacao, { removivel = false } = {}) {
  const nome = item?.n || '';
  const d1 = cotacao?.d1;
  const variacao = fin(d1)
    ? `<span class="ac-hub-chip-var num ${fmt.classeSinal(d1)}" title="variação no último pregão">${fmt.pct(d1, 1)}</span>`
    : '';
  const tirar = removivel
    ? `<button type="button" class="ac-hub-chip-tirar" data-desfavoritar="${esc(ticker)}" aria-label="Tirar ${esc(ticker)} dos favoritos" title="Tirar dos favoritos"><svg><use href="#i-fechar"/></svg></button>`
    : '';
  return `<span class="ac-hub-chip">
    <a class="ac-hub-chip-link" href="${linkEmpresa(ticker)}">${papelHtml(ticker, nome)}${variacao}</a>${tirar}
  </span>`;
}

/*
 * Ticker guardado que não está mais no universo (digitado errado, papel que
 * saiu da bolsa) não vira chip: um atalho que abre uma página vazia é pior do
 * que atalho nenhum. Com a lista ainda desconhecida, todos entram.
 */
function listaDeChips(tickers, busca, cotacoes, opcoes) {
  return tickers
    .map((t) => ({ t, item: itemDaBusca(busca, t) }))
    .filter(({ item }) => item || !busca?.length)
    .map(({ t, item }) => chipHtml(t, item, cotacoes?.get(t), opcoes))
    .join('');
}

/*
 * Os favoritos lado a lado, na ponta da própria lista.
 *
 * Era um dos três cartões de atalho do topo do hub; os outros dois (busca
 * avançada, setores) viraram abas da área e este é o único que dizia algo que
 * a aba não diz. Só os favoritos que existem no universo: código guardado
 * errado abriria o comparador com um buraco.
 */
function compararFavoritos(favoritos, busca) {
  const validos = favoritos.filter((t) => !busca?.length || itemDaBusca(busca, t));
  if (validos.length < 2) return '';
  const lista = validos.slice(0, MAXIMO_COMPARAR);
  const texto = validos.length > MAXIMO_COMPARAR ? `comparar os ${MAXIMO_COMPARAR} primeiros` : `comparar os ${validos.length}`;
  return `<a class="ac-hub-rank-mais" href="${esc(linkComparar(lista))}" title="${esc(lista.join(', '))}">${texto}</a>`;
}

/*
 * Lista vazia não aparece: a instrução "nenhum favorito ainda" ocupava uma
 * seção inteira para dizer o que a estrela da página da empresa já diz.
 */
function blocoPessoal(busca, cotacoes) {
  const favoritos = lerFavoritos();
  const recentes = lerRecentes().filter((t) => !favoritos.includes(t));
  const chipsFav = listaDeChips(favoritos, busca, cotacoes, { removivel: true });
  const chipsRec = listaDeChips(recentes, busca, cotacoes);
  return `${chipsFav ? `<div class="ac-hub-lista">
      <span class="rotulo">Favoritos</span>
      <div class="ac-hub-chips">${chipsFav}${compararFavoritos(favoritos, busca)}</div>
    </div>` : ''}
    ${chipsRec ? `<div class="ac-hub-lista">
      <span class="rotulo">Vistos recentemente</span>
      <div class="ac-hub-chips">${chipsRec}</div>
    </div>` : ''}`;
}

/*
 * A busca ocupa a largura toda. A coluna de atalhos que ficava ao lado
 * (busca avançada, setores, comparador) saiu: é a faixa de abas da área,
 * logo acima, dizendo a mesma coisa.
 */
function topoHtml() {
  return `<div class="cartao ac-hub-busca">
      <div class="cartao-corpo">
        <div id="ac-hub-campo"></div>
        <div class="ac-hub-pessoal esconde" id="ac-hub-pessoal"></div>
      </div>
    </div>`;
}

/*
 * O tamanho do universo saiu de baixo da busca, onde era uma frase fixa que
 * ninguém lia duas vezes, e foi para o title do campo.
 */
function tamanhoDoUniverso(busca = []) {
  const comResearch = busca.filter((i) => i.r).length;
  const porTipo = busca.reduce((acc, i) => ({ ...acc, [i.k]: (acc[i.k] || 0) + 1 }), {});
  const partes = [
    porTipo.acao || porTipo.unit ? `${fmt.numero((porTipo.acao || 0) + (porTipo.unit || 0), 0)} ações e units` : '',
    porTipo.bdr ? `${fmt.numero(porTipo.bdr, 0)} BDRs` : '',
    porTipo.etf ? `${fmt.numero(porTipo.etf, 0)} ETFs` : '',
  ].filter(Boolean);
  if (!partes.length) return 'Universo de papéis indisponível';
  return `${partes.join(', ')} com preço na B3${comResearch ? `, ${fmt.numero(comResearch, 0)} com research no acervo` : ''}`;
}

// ===========================================================================
// Cartões
// ===========================================================================

function amplitudeHtml(mercado) {
  const a = mercado?.amplitude;
  const criterios = mercado?.criterios;
  const cabeca = `<div class="cartao-cabeca"><h3>Amplitude</h3><span class="rotulo">${a?.data ? `pregão de ${fmt.dataCurta(a.data)}` : ''}</span></div>`;
  if (!a || !fin(a.altas) || !fin(a.baixas)) {
    return `<div class="cartao ac-hub-amp">${cabeca}<div class="cartao-corpo">${recado('Sem amplitude calculada para o último pregão.')}</div></div>`;
  }
  const estaveis = fin(a.estaveis) ? a.estaveis : 0;
  const total = a.altas + a.baixas + estaveis;
  const mm = a.acimaMm200Pct;
  const liquidez = reaisPorExtenso(criterios?.liquidezMinima);
  return `<div class="cartao ac-hub-amp">
    ${cabeca}
    <div class="cartao-corpo ac-hub-amp-corpo">
      <div class="ac-hub-amp-heroi">
        <span><b class="num alta">${fmt.numero(a.altas, 0)}</b> altas</span>
        <span><b class="num baixa">${fmt.numero(a.baixas, 0)}</b> baixas</span>
      </div>
      <div class="ac-hub-amp-barra" role="img" aria-label="${a.altas} altas, ${estaveis} estáveis e ${a.baixas} baixas">
        <span class="ac-hub-amp-alta" style="flex:${a.altas}"></span>
        ${estaveis ? `<span class="ac-hub-amp-estavel" style="flex:${estaveis}"></span>` : ''}
        <span class="ac-hub-amp-baixa" style="flex:${a.baixas}"></span>
      </div>
      <dl class="ac-hub-amp-linhas">
        <div><dt>Estáveis</dt><dd class="num">${fmt.numero(estaveis, 0)}</dd></div>
        <div><dt title="último fechamento acima da média móvel de 200 pregões">Acima da MM200</dt>
          <dd>${fin(mm) ? `<span class="num">${fmt.pct(mm, 1, false)}</span>` : traco('sem média de 200 pregões calculada')}</dd></div>
        <div><dt${liquidez ? ` title="${esc(`ações e units com liquidez média acima de ${liquidez} por dia`)}"` : ''}>Papéis contados</dt><dd class="num">${fmt.numero(fin(a.papeis) ? a.papeis : total, 0)}</dd></div>
      </dl>
    </div>
  </div>`;
}

function valorDoRanking(nome, item, universo) {
  const cfg = RANKINGS[nome];
  /*
   * Na Fórmula Mágica a posição já é o número da própria linha: repetir "1º"
   * ao lado do "1" era a mesma informação duas vezes. O EY sozinho lia como
   * ranking quebrado (25,5%, 25,1%, 19,4%, 20,2%), então ele vai com o ROIC,
   * os dois postos que a posição soma, em segundo plano.
   */
  if (nome === 'formulaMagica') {
    const ey = universo?.valor(item.t, 'ey');
    const roic = universo?.valor(item.t, 'roic');
    const apoio = [fin(ey) ? `EY ${formatarIndicador('ey', ey)}` : '', fin(roic) ? `ROIC ${formatarIndicador('roic', roic)}` : ''].filter(Boolean).join(' · ');
    return apoio ? `<span class="mudo-2 ac-hub-rank-apoio" title="earnings yield (EBIT sobre valor da firma) e retorno sobre capital">${apoio}</span>` : '';
  }
  if (!fin(item.v)) return traco('sem o número no universo');
  if (nome === 'maisCobertos') return `<span class="num">${fmt.numero(item.v, 0)}</span> <span class="mudo-2">${item.v === 1 ? 'casa' : 'casas'}</span>`;
  const cor = classeDoValor(cfg.chave, item.v);
  return `<span class="num${cor ? ` ${cor}` : ''}">${formatarIndicador(cfg.chave, item.v)}</span>`;
}

function linhasDoRanking(nome, lista, universo) {
  if (!lista?.length) return `<div class="ac-hub-rank-vazio">${recado('Nenhum papel passa no critério hoje.')}</div>`;
  const linhas = lista.slice(0, LINHAS_POR_RANKING).map((item, i) => `<li class="ac-hub-rank-linha">
      <span class="ac-hub-rank-pos num">${i + 1}</span>
      ${papelHtml(item.t || item.p, item.n, { link: true, classe: 'ac-hub-rank-papel' })}
      <span class="ac-hub-rank-valor">${valorDoRanking(nome, item, universo)}${item.d && RANKINGS[nome]?.marcaDistorcao ? '<span class="ac-hub-rank-marca" title="um trimestre responde por boa parte do lucro ou do EBIT de doze meses: o provento pode ter saído de um resultado que não se repete">*</span>' : ''}</span>
    </li>`).join('');
  return `<ol class="ac-hub-rank-lista">${linhas}</ol>`;
}

function rankingHtml(cartao, mercado, universo) {
  const rankings = mercado?.rankings || {};
  const criterios = mercado?.criterios?.rankings || {};
  const pares = cartao.pares || [cartao.ranking];
  const lado = cartao.pares ? (ladoDoCartao[cartao.id] || 0) : 0;
  const nome = pares[lado];
  const cfg = RANKINGS[nome];
  const titulo = cartao.titulo || cfg.titulo;
  const descricao = criterios[nome]?.descricao || '';
  /*
   * Só o segmento Altas/Baixas fica à direita do título. O rótulo da coluna
   * que ficava ali (DY, P/L, ROE, VALOR DE MERCADO) repetia o título do
   * cartão e espremia o cabeçalho: "Maiores valores de m…" com o "ver todos"
   * quebrado em duas linhas.
   */
  const direita = cartao.pares
    ? `<div class="segmento ac-hub-rank-lado" role="group" aria-label="Lado do ranking">${pares.map((n, i) => `<button type="button" data-lado="${cartao.id}:${i}" class="${i === lado ? 'ativo' : ''}">${i === 0 ? 'Altas' : 'Baixas'}</button>`).join('')}</div>`
    : '';
  return `<div class="cartao ac-hub-rank" data-cartao="${esc(cartao.id)}">
    <div class="cartao-cabeca"><div class="ac-hub-rank-tit"><h3${descricao ? ` title="${esc(descricao)}"` : ''}>${esc(titulo)}</h3>
      <button type="button" class="ac-hub-rank-mais" data-ver="${nome}" title="Ver todos na busca avançada">ver todos</button></div>${direita}</div>
    ${linhasDoRanking(nome, rankings[nome], universo)}
  </div>`;
}

function acervoHtml(hub) {
  const acervo = hub.acervo || {};
  const tipos = acervo.porTipo || {};
  const sinc = acervo.sincronizacao;
  const ultimo = (hub.cobertos || []).map((c) => c.ultimo).filter(Boolean).sort().pop() || null;
  const numeros = [
    tipos.empresa ? [tipos.empresa, 'de empresa'] : null,
    tipos.setorial ? [tipos.setorial, 'setoriais'] : null,
    tipos.macro ? [tipos.macro, 'macro'] : null,
    fin(acervo.empresas) ? [acervo.empresas, 'empresas cobertas'] : null,
    acervo.casas?.length ? [acervo.casas.length, 'casas'] : null,
  ].filter(Boolean);

  /*
   * "Sincronizou" não é "tem relatório novo".
   *
   * A sincronização diária pode rodar certinho enquanto quem alimenta a pasta
   * do Drive parou (em 28/09 o mais recente era de 18/09). As duas datas lado
   * a lado deixam isso visível sem ninguém precisar abrir o log.
   */
  const recados = [];
  if (sinc?.verificadoEm) {
    recados.push(`Drive sincronizado em ${dataHora(sinc.verificadoEm)}.${sinc.pendentesPdf ? ` ${fmt.numero(sinc.pendentesPdf, 0)} PDFs aguardando extração.` : ''}`);
  } else if (acervo.geradoEm) {
    recados.push(`Acervo lido em ${fmt.data(String(acervo.geradoEm).slice(0, 10))}.`);
  }
  if (ultimo) recados.push(`Relatório mais recente de ${fmt.data(ultimo)}.`);
  if (acervo.pendencias) recados.push(`${fmt.numero(acervo.pendencias, 0)} documentos com extração pendente.`);
  if (sinc?.ilegiveisPdf) recados.push(`${fmt.numero(sinc.ilegiveisPdf, 0)} arquivos ilegíveis fora da fila.`);

  return `<div class="cartao ac-hub-acervo">
    <div class="cartao-cabeca"><h3>Acervo de research</h3><span class="rotulo">Google Drive</span></div>
    <div class="cartao-corpo ac-hub-acervo-corpo">
      <div class="ac-hub-acervo-heroi"><b class="num">${fin(acervo.documentos) ? fmt.numero(acervo.documentos, 0) : '–'}</b><span>relatórios</span></div>
      ${numeros.length ? `<dl class="ac-hub-acervo-numeros">${numeros.map(([n, r]) => `<div><dt>${esc(r)}</dt><dd class="num">${fmt.numero(n, 0)}</dd></div>`).join('')}</dl>` : ''}
      <div class="ac-hub-acervo-recados">${recados.map((t) => recado(t)).join('')}</div>
      <a class="btn btn-p" href="#/research">Pesquisar relatórios</a>
    </div>
  </div>`;
}

function cartaoHtml(cartao, hub, universo) {
  if (cartao.tipo === 'amplitude') return amplitudeHtml(hub.mercado);
  if (cartao.tipo === 'acervo') return acervoHtml(hub);
  return rankingHtml(cartao, hub.mercado, universo);
}

/*
 * A metodologia dos rankings mora no title do título da seção. Embaixo dos
 * cartões ela era um recado de duas linhas repetido a cada visita, dizendo
 * o que não muda de um dia para o outro.
 */
function secoesHtml(hub, universo) {
  const criterios = hub.mercado?.criterios;
  const nota = criterios
    ? `Rankings entre ${fin(criterios.elegiveis) ? `${fmt.numero(criterios.elegiveis, 0)} ` : ''}ações e units com liquidez média de pelo menos ${reaisPorExtenso(criterios.liquidezMinima) || 'R$ 1 milhão'} por dia. P/L, ROE e Fórmula Mágica deixam fora quem tem um trimestre respondendo pelo lucro ou pelo EBIT de doze meses; no DY, esse papel leva um asterisco.`
    : '';
  return SECOES.map((s) => `<section class="ac-hub-secao" aria-labelledby="ac-hub-secao-${s.id}">
    <h2 class="titulo-secao" id="ac-hub-secao-${s.id}"${s.id === 'fundamentos' && nota ? ` title="${esc(nota)}"` : ''}>${esc(s.titulo)}</h2>
    <div class="ac-hub-grade">${s.cartoes.map((c) => cartaoHtml(c, hub, universo)).join('')}</div>
  </section>`).join('');
}

// ===========================================================================
// Universo (preço do dia nos chips, earnings yield na Fórmula Mágica)
// ===========================================================================

/*
 * O hub abre com a resposta leve (/api/ativo) e só depois pede a tabela do
 * universo, que é três vezes maior. Ela serve de enfeite útil (variação do dia
 * nos favoritos, o earnings yield ao lado da Fórmula Mágica) e a busca
 * avançada vai pedir a mesma coisa: com o cache de cinco minutos, quem abre a
 * busca depois do hub não espera de novo. Se falhar, o hub continua inteiro.
 */
function indexarUniverso(resposta) {
  const ler = leitorDoUniverso(resposta?.campos || []);
  const porTicker = new Map();
  for (const arr of resposta?.linhas || []) {
    const t = ler(arr, 't');
    if (t) porTicker.set(t, arr);
  }
  return {
    valor: (t, chave) => ler(porTicker.get(t), chave),
    cotacoes: new Map([...porTicker].map(([t, arr]) => [t, { d1: ler(arr, 'd1') }])),
  };
}

// ===========================================================================
// Hub
// ===========================================================================

async function montarHub(raiz) {
  raiz.innerHTML = '<div class="cartao"><div class="cartao-corpo mudo-2">Carregando o mercado...</div></div>';

  let hub;
  try {
    hub = await pegarAtivo();
  } catch (erro) {
    raiz.innerHTML = `<div class="cartao">${estadoVazio({
      titulo: 'Base de ações indisponível',
      texto: `Não consegui ler o universo de papéis (${erro.message}). Ele é gerado por "npm run universo" e o acervo por "npm run sellside".`,
    })}</div>`;
    return () => {};
  }

  const limpezas = [];
  let universo = null;
  let vivo = true;

  raiz.innerHTML = `<div class="ac-hub">
    ${avisoDeBase(hub.dataPreco)}
    ${topoHtml()}
    <div class="ac-hub-secoes" id="ac-hub-secoes">${secoesHtml(hub, universo)}</div>
  </div>`;

  const campo = campoDeBusca({
    lista: hub.busca || [],
    grande: true,
    autofoco: true,
    limite: 10,
    placeholder: "Ticker ou nome da empresa: PETR4, Rede D'Or, Itaú",
  });
  campo.entrada.title = tamanhoDoUniverso(hub.busca);
  raiz.querySelector('#ac-hub-campo').appendChild(campo.el);
  limpezas.push(campo.destruir);

  const desenharPessoal = () => {
    const caixa = raiz.querySelector('#ac-hub-pessoal');
    if (!caixa) return;
    caixa.innerHTML = blocoPessoal(hub.busca, universo?.cotacoes);
    caixa.classList.toggle('esconde', !caixa.textContent.trim());
  };
  const desenharCartao = (id) => {
    const antigo = raiz.querySelector(`[data-cartao="${id}"]`);
    const cartao = SECOES.flatMap((s) => s.cartoes).find((c) => c.id === id);
    if (antigo && cartao) antigo.outerHTML = cartaoHtml(cartao, hub, universo);
  };
  desenharPessoal();

  delegar(raiz, 'click', '[data-desfavoritar]', (ev, el) => {
    ev.preventDefault();
    alternarFavorito(el.dataset.desfavoritar);
    desenharPessoal();
  });

  delegar(raiz, 'click', '[data-lado]', (ev, el) => {
    const [id, i] = el.dataset.lado.split(':');
    ladoDoCartao[id] = Number(i) || 0;
    desenharCartao(id);
  });

  delegar(raiz, 'click', '[data-ver]', (ev, el) => {
    const nome = el.dataset.ver;
    const cfg = RANKINGS[nome];
    if (!cfg) return;
    const criterios = hub.mercado?.criterios;
    const descricao = criterios?.rankings?.[nome]?.descricao;
    const extra = cfg.pedido || {};
    const titulo = `${cfg.titulo}${nome.endsWith('Dia') ? ' do dia' : nome.endsWith('Ano') ? ' no ano' : ''}`;
    pedirBuscaAvancada({
      tipo: 'acoes',
      liquidezMin: fin(criterios?.liquidezMinima) ? criterios.liquidezMinima : 0,
      ordem: { chave: cfg.chave, dir: cfg.dir },
      ...extra,
      faixas: (extra.faixas || []).map((f) => ({ ...f })),
      nota: cfg.aproximado
        ? `Ordenado pelo critério do ranking “${titulo}” do hub${descricao ? `: ${descricao}` : ''}. Esta tabela não repete todos os cortes do ranking, e aqui podem aparecer papéis que ele deixou fora.`
        : `Ordenado como o ranking “${titulo}” do hub${descricao ? `: ${descricao}` : ''}.`,
    });
  });

  // Enfeite em segundo plano: sem ele o hub já está completo.
  pegarAtivo({ universo: 1 })
    .then((resposta) => {
      if (!vivo) return;
      universo = indexarUniverso(resposta);
      desenharPessoal();
      desenharCartao('formulaMagica');
    })
    .catch(() => { /* o hub fica sem a variação nos chips, que é o combinado */ });

  limpezas.push(() => { vivo = false; });
  return () => limpezas.forEach((f) => { try { f(); } catch { /* segue limpando */ } });
}

// ===========================================================================
// Página da empresa
// ===========================================================================

/*
 * A página da empresa é importada sob demanda.
 *
 * Ela arrasta as oito abas e os gráficos, e o hub não precisa de nada disso.
 * O motivo principal, porém, é isolamento: um erro de carga nesses módulos
 * derrubaria, num import estático, o main.js inteiro (que importa esta tela),
 * e o painel abriria em branco em todas as rotas. Sob demanda, o erro fica
 * contido nesta tela e é dito nela.
 */
async function montarEmpresa(raiz, ctx, estado) {
  let modulo;
  try {
    modulo = await import('../ativo/pagina.js');
  } catch (erro) {
    raiz.innerHTML = `<div class="cartao">${estadoVazio({
      titulo: 'Página da empresa indisponível',
      texto: `O módulo da página não carregou (${erro.message}). Recarregue a tela; se persistir, é erro de código.`,
      acao: '<a class="btn" href="#/ativo">Voltar às ações</a>',
    })}</div>`;
    return () => {};
  }
  return modulo.montarPaginaDaEmpresa(raiz, ctx, estado);
}

// ===========================================================================
// Tela
// ===========================================================================

export default {
  precisaCarteira: false,

  titulo: (ctx, estado) => {
    const ticker = limparTicker(estado?.ticker);
    // Nas quatro telas da área o título é o do item da lateral; qual delas é, a faixa de abas diz.
    return ticker
      ? `<h1>Ações</h1><span class="rotulo sub">${esc(ticker)}</span>`
      : '<h1>Ações</h1>';
  },

  async montar(raiz, ctx, estado) {
    // A página da empresa tem as abas dela: a faixa da área só aparece no hub.
    if (estado?.ticker) return montarEmpresa(raiz, ctx, estado);
    return montarHub(comAbasDeAcoes(raiz, 'ativo'));
  },
};
