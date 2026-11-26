// Base compartilhada da plataforma de ações: dado, preferência, setor e busca.
//
// Hub, página da empresa, busca avançada, setores e comparador leem o mesmo
// `/api/ativo`, andam pela mesma árvore setorial e procuram papel do mesmo
// jeito. Cada tela escrevendo a sua versão disso foi o que já produziu duas
// rotas montando o mesmo payload com regras diferentes no servidor; aqui a
// regra existe uma vez só.
//
// ---------------------------------------------------------------------------
// Contrato das abas da página da empresa (#/ativo/PETR4)
// ---------------------------------------------------------------------------
//
// Cada aba é um módulo em app/js/ativo/aba-*.js com export default:
//
//   { id: 'visao', rotulo: 'Visão geral',
//     disponivel(d) -> boolean,            // d = corpo de /api/ativo?ticker=X
//     html(d, ctx) -> string,              // ctx = { estado, papel, precoAtual }
//     montar(raiz, d, ctx) -> () => void } // gráficos e eventos; devolve a limpeza
//
// `disponivel` decide se a aba aparece (sem research, a aba Research some);
// `html` é puro e só monta texto; `montar` roda depois de o HTML estar no DOM,
// desenha os gráficos e liga os eventos, e a função devolvida desfaz tudo
// (é chamada na troca de aba e na troca de tela). A aba não busca dado: tudo
// vem em `d`, que a página pede uma vez com `pegarAtivo({ ticker })`.

import { cabecalho } from '../auth.js';
import { esc } from '../ui.js';
import { nomeDaEmpresa } from '../nomes.js';

// ===========================================================================
// Dados
// ===========================================================================

/*
 * Cache de cinco minutos por URL, em memória.
 *
 * Abrir a empresa, voltar ao hub e abrir de novo é o gesto mais comum da
 * tela, e cada ida ao servidor custa a ficha inteira (80 KB na Petrobras).
 * A base só muda uma vez por dia, então cinco minutos não escondem nada, e a
 * memória some no recarregar, que é o jeito de forçar. A promessa fica no
 * cache, e não o resultado: duas telas pedindo a mesma coisa ao mesmo tempo
 * (o campo de busca e o hub) fazem uma requisição só.
 */
const VALIDADE_DO_CACHE_MS = 5 * 60 * 1000;
const cacheDeRespostas = new Map();

function montarUrl(query) {
  if (query == null || query === '') return '/api/ativo';
  if (typeof query === 'string') {
    const texto = query.replace(/^\?/, '');
    return texto ? `/api/ativo?${texto}` : '/api/ativo';
  }
  // Chaves em ordem: {ticker, x} e {x, ticker} são a mesma pergunta e o mesmo cache.
  const params = new URLSearchParams();
  for (const chave of Object.keys(query).sort()) {
    const valor = query[chave];
    if (valor == null || valor === '' || valor === false) continue;
    params.set(chave, Array.isArray(valor) ? valor.join(',') : valor === true ? '1' : String(valor));
  }
  const texto = params.toString();
  return texto ? `/api/ativo?${texto}` : '/api/ativo';
}

/**
 * GET em /api/ativo com o login e o cache de cinco minutos.
 *
 * @param query  null (hub), objeto ({ ticker: 'PETR4' }, { universo: 1 },
 *               { setores: 1 }, { comparar: ['PETR4', 'VALE3'] }) ou texto
 *               já montado ('ticker=PETR4').
 * @param opcoes { forcar } ignora o cache.
 * @returns o corpo da resposta; erro com a mensagem do servidor quando há uma.
 */
export async function pegarAtivo(query = null, { forcar = false } = {}) {
  const url = montarUrl(query);
  const guardado = cacheDeRespostas.get(url);
  if (!forcar && guardado && Date.now() - guardado.em < VALIDADE_DO_CACHE_MS) return guardado.promessa;

  const promessa = (async () => {
    const resposta = await fetch(url, { headers: await cabecalho() });
    const corpo = await resposta.json().catch(() => null);
    if (!resposta.ok) throw new Error(corpo?.erro || `HTTP ${resposta.status}`);
    return corpo;
  })();
  cacheDeRespostas.set(url, { em: Date.now(), promessa });
  // Falha não fica guardada: a próxima tentativa tem de ir ao servidor.
  promessa.catch(() => { if (cacheDeRespostas.get(url)?.promessa === promessa) cacheDeRespostas.delete(url); });
  return promessa;
}

export function limparCacheAtivo() { cacheDeRespostas.clear(); ultimosNomes = null; }

/*
 * Nome curto de cada papel (ticker -> nome de pregão da B3), da lista de busca
 * do hub.
 *
 * Tela fora da área de ações que mostra nome de empresa lê daqui, e não da
 * cotação: o nome da cotação muda com a fonte do preço (longName da brapi, a
 * descrição da B3, vazio no fechamento do COTAHIST), e numa mesma lista um
 * papel saía "Itaú Unibanco Holding S.A." e o vizinho "CAIXA SEGURI". A última
 * lista lida fica à mão para o desenho seguinte já nascer com os nomes, sem
 * trocar de texto na frente de quem olha.
 */
let ultimosNomes = null;

export async function pegarNomesDosPapeis() {
  const hub = await pegarAtivo();
  const nomes = new Map((hub?.busca || []).filter((i) => i.t && i.n).map((i) => [i.t, i.n]));
  ultimosNomes = nomes;
  return nomes;
}

export function nomesJaCarregados() { return ultimosNomes; }

// ===========================================================================
// Preferências do navegador
// ===========================================================================

/*
 * Tudo aqui é conforto, nunca dado: aba lembrada, colunas escolhidas,
 * favoritos. localStorage lança em aba anônima do Safari e em cota cheia, e
 * uma tela de estudo não pode deixar de abrir porque não conseguiu lembrar
 * de uma preferência. Por isso toda leitura e escrita passa por try/catch.
 */
const PREFIXO_LOCAL = 'prisma.ativo.';

export function lerPreferencia(chave, padrao = null) {
  try {
    const bruto = localStorage.getItem(PREFIXO_LOCAL + chave);
    return bruto == null ? padrao : JSON.parse(bruto);
  } catch {
    return padrao;
  }
}

export function gravarPreferencia(chave, valor) {
  try {
    if (valor === undefined || valor === null) localStorage.removeItem(PREFIXO_LOCAL + chave);
    else localStorage.setItem(PREFIXO_LOCAL + chave, JSON.stringify(valor));
    return true;
  } catch {
    return false;
  }
}

/** Ticker em maiúsculas, só letras e números: "petr4 " vira "PETR4". */
export function limparTicker(t) {
  return String(t ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/*
 * Nome de leitura da empresa ("Itaú Unibanco", "BB Seguridade", "Banco do
 * Brasil"). A regra mora em app/js/nomes.js, que o servidor (Guia) também usa:
 * mapa curado por prefixo e, fora dele, o nome de pregão da B3 em caixa de
 * leitura, sem S.A. e com as abreviações conhecidas desfeitas. Passe o ticker
 * sempre que o tiver; sem ele só a leitura automática do nome trabalha.
 */
export function nomeBonito(nome, ticker = '') {
  return nomeDaEmpresa(ticker, nome);
}

// Mesmo formato que o servidor aceita (`lerParametros` no _ativo-servico.js).
const TICKER_VALIDO = /^[A-Z0-9]{4,7}$/;

const listaDe = (chave) => {
  const lista = lerPreferencia(chave, []);
  return Array.isArray(lista) ? lista.map(limparTicker).filter((t) => TICKER_VALIDO.test(t)) : [];
};

export function lerFavoritos() { return listaDe('favoritos.v1'); }

export function ehFavorito(t) { return lerFavoritos().includes(limparTicker(t)); }

/** Liga ou desliga o favorito e devolve o estado novo (true = favorito). */
export function alternarFavorito(t) {
  const ticker = limparTicker(t);
  if (!TICKER_VALIDO.test(ticker)) return false;
  const atuais = lerFavoritos();
  const passa = !atuais.includes(ticker);
  // Se o navegador recusar a gravação, o botão não pode mostrar um estado que não ficou salvo.
  const gravou = gravarPreferencia('favoritos.v1', passa ? [ticker, ...atuais] : atuais.filter((x) => x !== ticker));
  return gravou ? passa : !passa;
}

// Doze é o que cabe numa linha de atalhos sem virar uma segunda busca.
const MAXIMO_DE_RECENTES = 12;

/** Põe o papel no começo da lista de vistos, sem repetir. */
export function registrarVisita(t) {
  const ticker = limparTicker(t);
  if (!TICKER_VALIDO.test(ticker)) return;
  const atuais = lerRecentes().filter((x) => x !== ticker);
  gravarPreferencia('recentes.v1', [ticker, ...atuais].slice(0, MAXIMO_DE_RECENTES));
}

export function lerRecentes() { return listaDe('recentes.v1'); }

// ===========================================================================
// Setores
// ===========================================================================

/** Sem acento e minúsculo: "Saúde" e "saude" são a mesma busca. */
export function chaveDeBusca(x) {
  return String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/*
 * A base da B3 grava a vírgula do nome do setor como ponto.
 *
 * "Petróleo. Gás e Biocombustíveis" é "Petróleo, Gás e Biocombustíveis", e
 * "Serv.Méd.Hospit..Análises" é a abreviação "Hospit." seguida da vírgula.
 * Trocar todo ponto seguido de maiúscula estragaria "Máq. e Equip.
 * Industriais", onde os pontos são das abreviações: por isso a troca só vale
 * para palavra inteira, e as abreviações que a taxonomia usa ficam de fora.
 */
const ABREVIACOES_DA_B3 = new Set([
  'maq', 'equip', 'serv', 'med', 'hospit', 'soc', 'mat', 'prod', 'com', 'distrib', 'constr',
  'transp', 'adm', 'part', 'emp', 'ind', 'cia', 'fin', 'eng', 'agr', 'invest', 'particip', 'merc',
  'diag', 'utens', 'eletrodom', 'expl', 'ref', 'dist', 'div', 'tec',
]);

export function nomeSetor(texto) {
  if (texto == null) return '';
  return String(texto).trim()
    // "Hospit..Análises": o primeiro ponto é da abreviação, o segundo era a vírgula.
    .replace(/\.\.\s*(?=\S)/g, '., ')
    // "Motores . Compressores": ponto solto entre espaços.
    .replace(/\s+\.\s+/g, ', ')
    // "Petróleo. Gás": palavra inteira, ponto e maiúscula.
    .replace(/(\p{L}+)\.\s+(?=\p{Lu})/gu, (casado, palavra) => (ABREVIACOES_DA_B3.has(chaveDeBusca(palavra)) ? casado : `${palavra}, `))
    .replace(/\s{2,}/g, ' ');
}

/*
 * Nomes de setor para ladrilho estreito de mapa, do mais comprido para o mais
 * curto. O mapa tenta o nome inteiro, depois estes, e só então fica com o
 * percentual sozinho; o nome inteiro segue na dica. Só os dez setores da B3
 * têm forma curta combinada: subsetor e segmento, que são dezenas, caem nas
 * reticências de quem desenha.
 */
const NOMES_CURTOS_DE_SETOR = {
  'Petróleo, Gás e Biocombustíveis': ['Petróleo e Gás', 'Petróleo'],
  'Tecnologia da Informação': ['Tecnologia', 'Tecnol.', 'TI'],
  'Consumo não Cíclico': ['Consumo não cíc.', 'Cons. não cíc.'],
  'Consumo Cíclico': ['Consumo cíc.', 'Cons. cíc.'],
  'Comunicações': ['Comunic.'],
  'Utilidade Pública': ['Util. Pública', 'Utilidades'],
  'Materiais Básicos': ['Mat. Básicos', 'Materiais'],
  'Bens Industriais': ['Bens Indust.', 'Indústria'],
  'Financeiro': ['Financ.'],
};

/** As formas curtas de um nome de setor (já passado por `nomeSetor` ou cru), ou lista vazia. */
export function nomesCurtosDoSetor(nome) {
  return NOMES_CURTOS_DE_SETOR[nomeSetor(nome)] || [];
}

const slugDeUmNome = (nome) => chaveDeBusca(nomeSetor(nome)).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/**
 * Slug de um nome ("Bancos" -> "bancos") ou de um caminho da árvore
 * (['Financeiro', 'Intermediários Financeiros', 'Bancos'] ->
 * "financeiro/intermediarios-financeiros/bancos").
 *
 * O link de um nó usa o CAMINHO: "Serviços Diversos" é segmento em dois
 * subsetores, "Comércio e Distribuição" é subsetor em dois setores, e
 * "Tecidos, Vestuário e Calçados" é ao mesmo tempo um subsetor com 7
 * empresas e um segmento com 5. Um slug solto abriria o nó errado.
 */
export function slugSetor(nomeOuCaminho) {
  if (Array.isArray(nomeOuCaminho)) return nomeOuCaminho.filter(Boolean).map(slugDeUmNome).join('/');
  return slugDeUmNome(nomeOuCaminho);
}

/** [setor, subsetor, segmento] da linha, parando no primeiro que falta. */
export function caminhoDoSetor(linha) {
  const caminho = [];
  for (const nivel of ['setor', 'subsetor', 'segmento']) {
    if (!linha?.[nivel]) break;
    caminho.push(linha[nivel]);
  }
  return caminho;
}

/** Link para o nó: `linkSetor(['Financeiro', 'Intermediários Financeiros'])`. */
export function linkSetor(caminho) {
  const slug = slugSetor(caminho);
  return slug ? `#/setores/${slug}` : '#/setores';
}

function descreverNo(caminho, ambiguo = false) {
  const no = caminho[caminho.length - 1];
  // Só o segmento traz `prefixos`; setor e subsetor juntam os dos filhos.
  const prefixos = [];
  const juntar = (n) => {
    if (Array.isArray(n.prefixos)) prefixos.push(...n.prefixos);
    for (const filho of n.filhos || []) juntar(filho);
  };
  juntar(no);
  return {
    no,
    nivel: no.nivel,
    caminho,
    nomes: caminho.map((n) => n.nome),
    slug: slugSetor(caminho.map((n) => n.nome)),
    prefixos: [...new Set(prefixos)],
    ambiguo,
  };
}

/**
 * Acha o nó da árvore de /api/ativo?setores=1 pelo slug da rota.
 *
 * Aceita o caminho completo, que é o que `linkSetor` escreve, e também o slug
 * solto de um nome (link antigo, rota digitada): nesse caso vale o nó mais
 * raso com aquele nome, e `ambiguo` avisa quando havia outro igual.
 *
 * @returns { no, nivel, caminho:[nós do setor até ele], nomes, slug, prefixos, ambiguo } | null
 */
export function acharNoSetor(arvore, slug) {
  const partes = String(slug ?? '').toLowerCase().split('/').map((p) => p.trim()).filter(Boolean);
  if (!partes.length || !Array.isArray(arvore)) return null;

  const caminho = [];
  let nos = arvore;
  for (const parte of partes) {
    const achado = (nos || []).find((n) => slugDeUmNome(n.nome) === parte);
    if (!achado) break;
    caminho.push(achado);
    nos = achado.filhos;
  }
  if (caminho.length === partes.length) return descreverNo(caminho);
  if (partes.length !== 1) return null;

  // Busca em largura: o primeiro encontrado é o mais raso.
  const achados = [];
  let fila = arvore.map((n) => [n]);
  while (fila.length) {
    const proxima = [];
    for (const trilha of fila) {
      const no = trilha[trilha.length - 1];
      if (slugDeUmNome(no.nome) === partes[0]) achados.push(trilha);
      for (const filho of no.filhos || []) proxima.push([...trilha, filho]);
    }
    if (achados.length) break;
    fila = proxima;
  }
  return achados.length ? descreverNo(achados[0], achados.length > 1) : null;
}

// ===========================================================================
// Navegação
// ===========================================================================

// Mesmo teto do servidor (`MAXIMO_COMPARAR` no _ativo-servico.js).
export const MAXIMO_COMPARAR = 6;

export function linkEmpresa(ticker) {
  const t = limparTicker(ticker);
  return t ? `#/ativo/${t}` : '#/ativo';
}

/** "PETR4, vale3,PETR4" (o alvo cru da rota) -> ['PETR4', 'VALE3'], até seis. */
export function lerListaDeComparacao(alvo) {
  const lista = String(alvo ?? '').split(/[\s,;+/]+/).map(limparTicker).filter((t) => TICKER_VALIDO.test(t));
  return [...new Set(lista)].slice(0, MAXIMO_COMPARAR);
}

export function linkComparar(tickers) {
  const lista = lerListaDeComparacao(Array.isArray(tickers) ? tickers.join(',') : tickers);
  return lista.length ? `#/comparar/${lista.join(',')}` : '#/comparar';
}

/*
 * As quatro telas de estudo são uma área só: um item "Ações" na lateral e
 * esta faixa no alto do conteúdo para andar entre elas. É uma faixa só, usada
 * pelas quatro, para ordem e nome das abas não divergirem de tela para tela.
 * A página da empresa (#/ativo/PETR4) não a usa: tem as abas dela, e duas
 * faixas empilhadas disputariam o olho.
 */
export const ABAS_DE_ACOES = [
  { rota: 'ativo', rotulo: 'Visão geral' },
  { rota: 'acoes', rotulo: 'Busca avançada' },
  { rota: 'setores', rotulo: 'Setores' },
  { rota: 'comparar', rotulo: 'Comparador' },
];

/**
 * A faixa em HTML, com a aba `atual` marcada.
 *
 * A atual não é link. O comparador reescreve a rota a cada papel escolhido
 * (`#/comparar/PETR4,VALE3`) e o setor aberto mora nela: um clique na aba em
 * que a pessoa já está voltaria à rota nua e apagaria as duas coisas.
 */
export function abasDeAcoesHtml(atual) {
  const abas = ABAS_DE_ACOES.map(({ rota, rotulo }) => (rota === atual
    ? `<span class="ac-aba ativa" aria-current="page">${esc(rotulo)}</span>`
    : `<a class="ac-aba" href="#/${rota}">${esc(rotulo)}</a>`));
  return `<nav class="ac-abas" aria-label="Seções de ações">${abas.join('')}</nav>`;
}

/**
 * Põe a faixa no alto da tela e devolve o miolo, onde a tela desenha o resto.
 *
 * Cada tela da área reescreve a raiz inteira mais de uma vez (carregando,
 * erro, conteúdo). Desenhando no miolo, a faixa sobrevive a isso sem cada
 * tela ter de lembrar de repô-la; o miolo herda o espaçamento da raiz, então
 * o que a tela desenha sai como antes.
 *
 *   async montar(raiz) { raiz = comAbasDeAcoes(raiz, 'acoes'); ... }
 */
export function comAbasDeAcoes(raiz, atual) {
  raiz.innerHTML = abasDeAcoesHtml(atual);
  const faixa = raiz.firstElementChild;
  const miolo = document.createElement('div');
  miolo.className = 'ac-abas-miolo';
  raiz.appendChild(miolo);
  /*
   * No celular a faixa rola de lado, e a aba atual não pode nascer fora da
   * vista. Mede de novo quando a fonte chega: com a de reserva o texto é mais
   * estreito, e a conta feita antes deixava o Comparador cortado na borda.
   */
  const ativa = faixa.querySelector('.ativa');
  const mostrarAtiva = () => {
    if (!ativa?.isConnected) return;
    if (ativa.offsetLeft + ativa.offsetWidth > faixa.scrollLeft + faixa.clientWidth) faixa.scrollLeft = ativa.offsetLeft;
  };
  mostrarAtiva();
  document.fonts?.ready.then(mostrarAtiva).catch(() => {});
  return miolo;
}

// ===========================================================================
// Pedaços de HTML que todas as telas repetem
// ===========================================================================

/**
 * Número que não existe é traço, com o porquê no hover.
 *
 * Zero no lugar de nulo é número errado com cara de certo, o pior tipo: um
 * P/L zero parece barato, e é só prejuízo.
 */
export function traco(motivo = 'sem dado') {
  return `<span class="ac-traco" title="${esc(motivo)}">–</span>`;
}

/**
 * Ticker e nome numa coluna só: ticker em negrito, nome ao lado em peso
 * normal. Com `link`, a coluna inteira abre a empresa.
 */
export function papelHtml(ticker, nome = '', { link = false, classe = '' } = {}) {
  const t = limparTicker(ticker) || String(ticker ?? '');
  const miolo = `<b>${esc(t)}</b>${nome ? `<span class="ac-papel-nome">${esc(nome)}</span>` : ''}`;
  const classes = `ac-papel${classe ? ` ${classe}` : ''}`;
  return link
    ? `<a class="${classes}" href="${linkEmpresa(t)}">${miolo}</a>`
    : `<span class="${classes}">${miolo}</span>`;
}

/**
 * Recado operacional (estimado, premissa, base defasada) em filete discreto.
 * O texto é escapado; quem precisa de marcação passa `{ html: true }` e
 * responde pelo que escreveu.
 */
export function recado(texto, { html = false } = {}) {
  if (!texto) return '';
  return `<p class="ac-recado">${html ? texto : esc(texto)}</p>`;
}

/**
 * Botão "?" que explica um número.
 *
 * O `title` não aparece no toque, e no celular a fórmula ficava inalcançável.
 * O texto vai em `data-ac-ajuda` e `ligarAjudas` mostra um balão só, preso à
 * janela, no hover, no foco e no toque.
 */
export function ajudaHtml(texto, rotulo = '') {
  if (!texto) return '';
  return `<button type="button" class="ac-ajuda" data-ac-ajuda="${esc(texto)}" aria-label="${esc(rotulo ? `Sobre ${rotulo}` : 'Explicação')}">?</button>`;
}

/** Liga os "?" de `raiz` ao balão. Devolve a limpeza. */
export function ligarAjudas(raiz) {
  let balao = null;
  let dono = null;
  const fechar = () => {
    balao?.remove();
    balao = null;
    dono?.setAttribute('aria-expanded', 'false');
    dono = null;
  };
  const abrir = (botao) => {
    if (dono === botao) return;
    fechar();
    dono = botao;
    balao = document.createElement('div');
    balao.className = 'ac-ajuda-balao';
    balao.setAttribute('role', 'tooltip');
    balao.textContent = botao.dataset.acAjuda;
    document.body.appendChild(balao);
    botao.setAttribute('aria-expanded', 'true');
    // Abaixo do "?", preso às bordas da janela com 12px de folga; sem espaço embaixo, vai para cima.
    const r = botao.getBoundingClientRect();
    const largura = balao.offsetWidth;
    const altura = balao.offsetHeight;
    const esquerda = Math.max(12, Math.min(r.left + r.width / 2 - largura / 2, window.innerWidth - largura - 12));
    const embaixo = r.bottom + 8 + altura <= window.innerHeight - 12;
    balao.style.left = `${esquerda}px`;
    balao.style.top = `${embaixo ? r.bottom + 8 : Math.max(12, r.top - 8 - altura)}px`;
  };
  const alvo = (ev) => {
    const b = ev.target.closest?.('[data-ac-ajuda]');
    return b && raiz.contains(b) ? b : null;
  };
  const aoEntrar = (ev) => { if (ev.pointerType === 'mouse') { const b = alvo(ev); if (b) abrir(b); } };
  const aoSair = (ev) => { if (ev.pointerType === 'mouse' && dono && alvo(ev) === dono && document.activeElement !== dono) fechar(); };
  const aoClicar = (ev) => {
    const b = alvo(ev);
    if (b) { ev.stopPropagation(); if (dono === b && ev.pointerType !== 'mouse' && ev.detail) fechar(); else abrir(b); return; }
    fechar();
  };
  // Só o foco de teclado abre: o toque também foca, e o clique que vem junto fecharia o balão.
  const aoFocar = (ev) => { const b = alvo(ev); if (b && b.matches(':focus-visible')) abrir(b); };
  const aoDesfocar = (ev) => { if (alvo(ev) === dono) fechar(); };
  const aoTeclar = (ev) => { if (ev.key === 'Escape') fechar(); };
  const aoRolar = () => fechar();
  raiz.addEventListener('pointerover', aoEntrar);
  raiz.addEventListener('pointerout', aoSair);
  raiz.addEventListener('focusin', aoFocar);
  raiz.addEventListener('focusout', aoDesfocar);
  document.addEventListener('click', aoClicar, true);
  document.addEventListener('keydown', aoTeclar);
  window.addEventListener('scroll', aoRolar, true);
  window.addEventListener('resize', aoRolar);
  return () => {
    fechar();
    raiz.removeEventListener('pointerover', aoEntrar);
    raiz.removeEventListener('pointerout', aoSair);
    raiz.removeEventListener('focusin', aoFocar);
    raiz.removeEventListener('focusout', aoDesfocar);
    document.removeEventListener('click', aoClicar, true);
    document.removeEventListener('keydown', aoTeclar);
    window.removeEventListener('scroll', aoRolar, true);
    window.removeEventListener('resize', aoRolar);
  };
}

/** "2025-12-31" -> "2025" no anual, "4T25" no trimestral. */
/*
 * Histórico longo de uma empresa (historico/balancos/<PREFIXO>.json, scripts/historico-balancos.mjs):
 * resultados e balanço desde 2010 e múltiplos mês a mês desde 2011. Baixado uma vez por empresa,
 * quando uma aba pede. Só o "não existe" (404) fica guardado; falha de rede tenta de novo depois.
 */
const historicosLongos = new Map();
export function baixarHistoricoLongo(prefixo) {
  if (!prefixo) return Promise.resolve(null);
  if (!historicosLongos.has(prefixo)) {
    historicosLongos.set(prefixo, fetch(`/historico/balancos/${encodeURIComponent(prefixo)}.json`)
      .then((r) => { if (r.ok) return r.json(); if (r.status !== 404) historicosLongos.delete(prefixo); return null; })
      // Com a cobrança do site ligada o estático é a versão de vitrine (os últimos períodos): quem está logado no
      // Prisma recebe o arquivo inteiro pela rota do site, que confere o login da casa (api/_assinaturas.js).
      .then((j) => (j && j.vitrine ? cabecalho()
        .then((h) => fetch(`/api/assinatura?acao=arquivo&pasta=balancos&nome=${encodeURIComponent(prefixo)}&casa=1`, { headers: h }))
        .then((r) => (r.ok ? r.json() : j)).catch(() => j) : j))
      .catch(() => { historicosLongos.delete(prefixo); return null; }));
  }
  return historicosLongos.get(prefixo);
}

export function rotuloPeriodo(fim, modo = 'anual') {
  const iso = String(fim ?? '');
  if (!/^\d{4}-\d{2}/.test(iso)) return '–';
  if (modo !== 'trimestral') return iso.slice(0, 4);
  return `${Math.ceil(Number(iso.slice(5, 7)) / 3)}T${iso.slice(2, 4)}`;
}

// ===========================================================================
// Busca por ticker ou nome
// ===========================================================================

/*
 * Ninguém guarda que a Rede D'Or é RDOR3 ou que o Inter é INBR32, então a
 * busca aceita código e nome, sem acento. A lista inteira (os ~450 papéis do
 * universo, `busca` do hub) já está em memória: filtrar é de graça e responde
 * a cada tecla, sem ir ao servidor.
 *
 * A ordem é a de quem digita: código exato, código começando pelo texto,
 * nome começando pelo texto, uma palavra do nome começando, e por último
 * qualquer trecho. No empate vence o maior valor de mercado, que é quase
 * sempre o papel procurado ("ita" é Itaú antes de Itausa e de Itapebi).
 */
export function filtrarBusca(lista, termo, { limite = 8, excluir = [] } = {}) {
  const q = chaveDeBusca(termo).trim();
  if (!q || !Array.isArray(lista)) return [];
  const fora = new Set((excluir || []).map(limparTicker));
  // Sem pontuação dos dois lados: o pregão escreve "REDE D OR", e quem digita escreve "Rede D'Or".
  const qTicker = q.replace(/[^a-z0-9]/g, '');
  // "PETR3" com a lista trazendo só o papel principal (PETR4): a outra classe da mesma empresa.
  const classe = /^([a-z0-9]{4})(\d{1,2})$/.exec(qTicker);

  const pontuados = [];
  for (const item of lista) {
    if (!item?.t || fora.has(item.t)) continue;
    const t = chaveDeBusca(item.t);
    const p = chaveDeBusca(item.p);
    const n = chaveDeBusca(item.n);
    const nCompacto = n.replace(/[^a-z0-9]/g, '');
    let nota = null;
    let achado = item;
    if (qTicker && t === qTicker) nota = 0;
    else if (qTicker && t.startsWith(qTicker)) nota = 1;
    else if (classe && p === classe[1] && !fora.has(limparTicker(qTicker))) {
      nota = 1;
      achado = { ...item, t: limparTicker(qTicker), principal: item.t, outraClasse: true };
    } else if (qTicker && p && p.startsWith(qTicker)) nota = 2;
    else if (n.startsWith(q) || (qTicker && nCompacto.startsWith(qTicker))) nota = 3;
    else if (n.split(/[\s.\-/&]+/).some((palavra) => palavra.startsWith(q))) nota = 4;
    else if (n.includes(q) || (qTicker.length >= 3 && nCompacto.includes(qTicker))) nota = 5;
    if (nota !== null) pontuados.push({ item: achado, nota });
  }
  pontuados.sort((a, b) => a.nota - b.nota || (b.item.vm || 0) - (a.item.vm || 0) || (a.item.t < b.item.t ? -1 : 1));
  return pontuados.slice(0, limite).map((x) => x.item);
}

/** O item da lista `busca` de um ticker, ou do papel principal de um prefixo. */
export function itemDaBusca(lista, ticker) {
  const t = limparTicker(ticker);
  if (!t || !Array.isArray(lista)) return null;
  return lista.find((i) => i.t === t) || lista.find((i) => i.p === t || i.p === t.replace(/\d+$/, '')) || null;
}

const ROTULO_DO_TIPO = { bdr: 'BDR', etf: 'ETF', unit: 'unit' };
let contadorDeCampos = 0;

function sugestaoHtml(item, indice, id) {
  const meta = [
    item.s ? esc(nomeSetor(item.s)) : '',
    ROTULO_DO_TIPO[item.k] || '',
    item.r ? '<span class="ac-sug-research">research</span>' : '',
  ].filter(Boolean).join(' · ');
  return `<div class="sugestao ac-sug" role="option" id="${id}-${indice}" data-i="${indice}">
    ${papelHtml(item.t, item.n)}
    ${meta ? `<small class="ac-sug-meta">${meta}</small>` : ''}
  </div>`;
}

/**
 * Campo de busca por ticker ou nome, com sugestões.
 *
 * Reutilizado no hub, no comparador e na busca avançada. Devolve o elemento
 * para a tela pôr onde quiser e a limpeza para a lista de desmontagem:
 *
 *   const busca = campoDeBusca({ onEscolher: (item) => ... });
 *   raiz.querySelector('#lugar').appendChild(busca.el);
 *   limpezas.push(busca.destruir);
 *
 * @param opcoes.onEscolher (item) => void. `item` é a linha de `busca`
 *   ({ p, t, n, s, r, vm, k }); Enter num código que não está na lista chega
 *   como { t, avulso: true }. Sem `onEscolher`, abre a empresa.
 * @param opcoes.lista      a lista `busca`; sem ela, o campo pede o hub (cache).
 * @param opcoes.excluir    tickers que não aparecem (os já comparados).
 * @param opcoes.grande     versão de destaque, a do topo do hub.
 * @returns { el, entrada, focar(), limpar(), definirLista(lista), definirExcluidos(tickers), destruir() }
 */
export function campoDeBusca({
  onEscolher = null,
  lista = null,
  placeholder = 'Ticker ou nome da empresa',
  grande = false,
  limite = 8,
  excluir = [],
  autofoco = false,
  limparAoEscolher = true,
  valorInicial = '',
} = {}) {
  const id = `ac-busca-${++contadorDeCampos}`;
  const el = document.createElement('div');
  el.className = `busca ac-busca${grande ? ' ac-busca-grande' : ''}`;
  el.innerHTML = `<svg><use href="#i-lupa"/></svg>
    <input class="entrada" type="text" autocomplete="off" spellcheck="false" enterkeyhint="search"
      role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}"
      placeholder="${esc(placeholder)}" value="${esc(valorInicial)}">
    <div class="sugestoes ac-sugestoes esconde" role="listbox" id="${id}"></div>`;
  const entrada = el.querySelector('input');
  const caixa = el.querySelector('.sugestoes');

  let itens = Array.isArray(lista) ? lista : null;
  let carregando = null;
  let erroDeLista = null;
  let achados = [];
  let marcado = -1;
  let fora = [...excluir];
  let vivo = true;

  const escolher = onEscolher || ((item) => { location.hash = linkEmpresa(item.t); });

  /*
   * A lista flutua em posição fixa, medida a partir do campo.
   *
   * `.cartao` tem `overflow: hidden` (é o que arredonda os cantos), e a lista
   * absoluta do app.css saía cortada na borda do cartão com duas sugestões à
   * vista. Fixa, ela escapa do recorte; o preço é reposicionar quando a tela
   * rola ou muda de tamanho, e abrir para cima quando não cabe embaixo.
   */
  let quadro = 0;
  const posicionar = () => {
    quadro = 0;
    if (caixa.classList.contains('esconde')) return;
    const r = entrada.getBoundingClientRect();
    const abaixo = window.innerHeight - r.bottom - 10;
    const acima = r.top - 10;
    const paraCima = abaixo < 180 && acima > abaixo;
    caixa.style.position = 'fixed';
    caixa.style.left = `${Math.round(r.left)}px`;
    caixa.style.right = 'auto';
    caixa.style.width = `${Math.round(r.width)}px`;
    caixa.style.maxHeight = `${Math.max(120, Math.min(340, paraCima ? acima : abaixo))}px`;
    caixa.style.top = paraCima ? 'auto' : `${Math.round(r.bottom + 4)}px`;
    caixa.style.bottom = paraCima ? `${Math.round(window.innerHeight - r.top + 4)}px` : 'auto';
  };
  const reposicionar = () => { if (!quadro) quadro = requestAnimationFrame(posicionar); };

  const fechar = () => {
    caixa.classList.add('esconde');
    entrada.setAttribute('aria-expanded', 'false');
    entrada.removeAttribute('aria-activedescendant');
    marcado = -1;
    window.removeEventListener('scroll', reposicionar, true);
    window.removeEventListener('resize', reposicionar);
  };

  const marcar = (i, rolar = true) => {
    marcado = i;
    for (const no of caixa.querySelectorAll('.sugestao')) no.classList.toggle('marcada', Number(no.dataset.i) === i);
    if (i >= 0) {
      entrada.setAttribute('aria-activedescendant', `${id}-${i}`);
      // Rolagem só dentro da lista: scrollIntoView também rolaria a tela por trás.
      const alvo = rolar ? caixa.querySelector(`[data-i="${i}"]`) : null;
      if (alvo) {
        const topo = alvo.offsetTop;
        const fim = topo + alvo.offsetHeight;
        if (topo < caixa.scrollTop) caixa.scrollTop = topo;
        else if (fim > caixa.scrollTop + caixa.clientHeight) caixa.scrollTop = fim - caixa.clientHeight;
      }
    } else {
      entrada.removeAttribute('aria-activedescendant');
    }
  };

  const desenhar = () => {
    if (!vivo) return;
    const termo = entrada.value.trim();
    if (!termo) { fechar(); return; }
    if (!itens) {
      achados = [];
      caixa.innerHTML = `<div class="ac-sug-vazio">${erroDeLista ? 'Lista de papéis indisponível. Enter abre o código digitado.' : 'Carregando a lista de papéis...'}</div>`;
    } else {
      achados = filtrarBusca(itens, termo, { limite, excluir: fora });
      caixa.innerHTML = achados.length
        ? achados.map((item, i) => sugestaoHtml(item, i, id)).join('')
        : `<div class="ac-sug-vazio">Nada com esse nome ou código.${TICKER_VALIDO.test(limparTicker(termo)) ? ' Enter abre o código digitado.' : ''}</div>`;
    }
    caixa.classList.remove('esconde');
    entrada.setAttribute('aria-expanded', 'true');
    posicionar();
    // Captura: a rolagem que importa é a do `.tela`, que não borbulha até a janela.
    window.addEventListener('scroll', reposicionar, true);
    window.addEventListener('resize', reposicionar);
    marcar(achados.length ? 0 : -1);
  };

  const garantirLista = () => {
    if (itens || carregando) return;
    carregando = pegarAtivo()
      .then((hub) => { itens = Array.isArray(hub?.busca) ? hub.busca : []; })
      .catch((erro) => { erroDeLista = erro; })
      .finally(() => { carregando = null; if (document.activeElement === entrada) desenhar(); });
  };

  const confirmar = (i) => {
    const termo = entrada.value.trim();
    let item = i >= 0 ? achados[i] : null;
    if (!item) {
      // O código digitado vale como digitado: a empresa da lista só empresta o nome.
      const t = limparTicker(termo);
      if (!TICKER_VALIDO.test(t)) return;
      const exato = (itens || []).find((x) => x.t === t);
      item = exato || { ...(itemDaBusca(itens, t) || {}), t, avulso: true };
    }
    if (limparAoEscolher) entrada.value = '';
    fechar();
    escolher(item);
  };

  const aoDigitar = () => { garantirLista(); desenhar(); };
  const aoTeclar = (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      if (caixa.classList.contains('esconde')) { desenhar(); return; }
      if (!achados.length) return;
      ev.preventDefault();
      const passo = ev.key === 'ArrowDown' ? 1 : -1;
      marcar((marcado + passo + achados.length) % achados.length);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      confirmar(caixa.classList.contains('esconde') ? -1 : marcado);
    } else if (ev.key === 'Escape') {
      if (!caixa.classList.contains('esconde')) { ev.stopPropagation(); fechar(); }
    }
  };
  // Clique numa sugestão tira o foco do campo antes de o click chegar: o
  // fechamento espera um instante para o click ainda achar a lista aberta.
  let espera = null;
  const aoFocar = () => { clearTimeout(espera); garantirLista(); if (entrada.value.trim()) desenhar(); };
  const aoSair = () => { espera = setTimeout(fechar, 140); };
  const aoPressionar = (ev) => {
    const no = ev.target.closest('.sugestao');
    if (!no) return;
    ev.preventDefault();
    confirmar(Number(no.dataset.i));
  };
  const aoPassar = (ev) => {
    const no = ev.target.closest('.sugestao');
    if (no && Number(no.dataset.i) !== marcado) marcar(Number(no.dataset.i), false);
  };

  entrada.addEventListener('input', aoDigitar);
  entrada.addEventListener('keydown', aoTeclar);
  entrada.addEventListener('focus', aoFocar);
  entrada.addEventListener('blur', aoSair);
  caixa.addEventListener('mousedown', aoPressionar);
  caixa.addEventListener('mousemove', aoPassar);

  if (autofoco) setTimeout(() => { if (vivo) entrada.focus(); }, 0);

  return {
    el,
    entrada,
    focar: () => entrada.focus(),
    limpar: () => { entrada.value = ''; fechar(); },
    definirLista: (nova) => { itens = Array.isArray(nova) ? nova : itens; if (document.activeElement === entrada) desenhar(); },
    definirExcluidos: (novos) => { fora = [...(novos || [])]; },
    destruir: () => {
      vivo = false;
      clearTimeout(espera);
      if (quadro) cancelAnimationFrame(quadro);
      fechar();
      entrada.removeEventListener('input', aoDigitar);
      entrada.removeEventListener('keydown', aoTeclar);
      entrada.removeEventListener('focus', aoFocar);
      entrada.removeEventListener('blur', aoSair);
      caixa.removeEventListener('mousedown', aoPressionar);
      caixa.removeEventListener('mousemove', aoPassar);
    },
  };
}
