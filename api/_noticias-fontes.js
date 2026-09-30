// Coleta de notícias por ativo.
//
// Duas trilhas, porque as fontes que cobrem bem cada uma são diferentes:
//
//   AÇÕES BR  -> API REST do WordPress dos veículos (InfoMoney, Money Times, Seu Dinheiro,
//                Suno, NeoFeed, Brazil Journal). Busca por ticker, com filtro de data e
//                link real do artigo. Mais um sweep dos RSS do Valor, casando por nome.
//
//   BDRs      -> Os mesmos veículos brasileiros, por nome da empresa, mais Nasdaq
//                por símbolo americano. O resumo em português sai na etapa do Terra.
//
// Nada aqui decide relevância — isso é trabalho do modelo. Aqui a régua é: trouxe o
// máximo de candidato plausível, com link que abre e data confiável.

import { ehBDR, tickerUS, NOMES_BDR, mencionaMetaEmpresa } from './_noticias-bdrs.js';
export const VERSAO_COLETA = 2;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';

// Veículos brasileiros rodando WordPress, com /wp-json aberto.
const WP = [
  { nome: 'InfoMoney',      base: 'https://www.infomoney.com.br' },
  { nome: 'Money Times',    base: 'https://www.moneytimes.com.br' },
  { nome: 'Seu Dinheiro',   base: 'https://www.seudinheiro.com' },
  { nome: 'Suno Notícias',  base: 'https://www.suno.com.br/noticias' },
  { nome: 'NeoFeed',        base: 'https://neofeed.com.br' },
  { nome: 'Brazil Journal', base: 'https://braziljournal.com' },
];

// Veículos sem wp-json aberto: entram por varredura do feed + casamento por nome.
// Como aqui o casamento é meu (e não a busca do veículo), valem as travas de casa():
// palavra inteira, inicial maiúscula quando o apelido é uma palavra só, e a lista de
// palavras comuns.
const RSS = [
  { nome: 'Valor',            url: 'https://pox.globo.com/rss/valor' },
  { nome: 'Valor Empresas',   url: 'https://pox.globo.com/rss/valor/empresas' },
  { nome: 'Valor Finanças',   url: 'https://pox.globo.com/rss/valor/financas' },
  { nome: 'g1 Economia',      url: 'https://pox.globo.com/rss/g1/economia' },
  { nome: 'O Globo Economia', url: 'https://pox.globo.com/rss/oglobo/economia' },
  { nome: 'Lauro Jardim',     url: 'https://pox.globo.com/rss/oglobo/blogs/lauro-jardim' },
  { nome: 'Capital',          url: 'https://pox.globo.com/rss/oglobo/blogs/capital' },
  { nome: 'Painel S.A.',      url: 'https://feeds.folha.uol.com.br/colunas/painelsa/rss091.xml' },
  { nome: 'Estadão Economia', url: 'https://www.estadao.com.br/arc/outboundfeeds/feeds/rss/sections/economia/?outputType=xml' },
  { nome: 'Bloomberg Línea',  url: 'https://www.bloomberglinea.com.br/arc/outboundfeeds/rss/?outputType=xml' },
  { nome: 'Veja',             url: 'https://veja.abril.com.br/feed/' },
];

// Colunas que não têm feed próprio (o /coluna/<nome>/feed/ devolve 404) mas existem
// como tag no WordPress do veículo. Entram na mesma varredura por nome.
const WP_TAG = [
  { nome: 'Veja · Radar',           base: 'https://veja.abril.com.br', tag: 19419141 },
  { nome: 'Veja · Radar Econômico', base: 'https://veja.abril.com.br', tag: 682743686 },
];

// ── utilidades ────────────────────────────────────────────────────────────────

export function criarColetor({ fetcher = fetch, agora = new Date() } = {}) {
const stats = { tentativas: 0, respostas: 0, falhas: 0 };
const requests = new Map();
async function buscar(url, ms = 6000) {
  if (!requests.has(url)) requests.set(url, baixar(url, ms));
  return requests.get(url);
}
async function baixar(url, ms = 6000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    stats.tentativas++;
    const r = await fetcher(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: ctrl.signal });
    if (!r.ok) { stats.falhas++; return null; }
    stats.respostas++;
    return decodificar(await r.arrayBuffer(), r.headers.get('content-type'));
  } catch {
    stats.falhas++; return null;
  } finally {
    clearTimeout(t);
  }
}

// Nem todo feed é UTF-8. O da Folha vem em ISO-8859-1, sem charset no header e com a
// codificação declarada só na primeira linha do XML — ler como UTF-8 estraga todo
// acento ("previsão" vira "previs�o") e ainda quebra o casamento por nome.
function decodificar(buffer, contentType) {
  const bytes = new Uint8Array(buffer);
  const doHeader = (String(contentType || '').match(/charset=["']?([\w-]+)/i) || [])[1];
  const declarado = (new TextDecoder('ascii').decode(bytes.slice(0, 200))
    .match(/encoding=["']([\w-]+)["']/i) || [])[1];
  try {
    return new TextDecoder(doHeader || declarado || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function limpar(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Tira acento e PRESERVA a caixa. A caixa importa: \u00e9 o que separa "Caixa
// Seguridade" de "gera\u00e7\u00e3o de caixa" quando o apelido \u00e9 uma palavra s\u00f3.
function semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizar(s) {
  return semAcento(s).toLowerCase();
}

// Palavras que nunca valem como apelido sozinhas: são substantivo comum no
// noticiário econômico antes de serem nome de empresa. A que motivou a lista foi
// "caixa" — CXSE3 casou com "testará caixa das geradoras", numa matéria da Fitch
// sobre o setor elétrico que não tem nada a ver com a Caixa Seguridade.
const PALAVRA_COMUM = new Set([
  'caixa', 'vale', 'log', 'ser', 'track', 'banco', 'bancos', 'brasil', 'energia',
  'grupo', 'rede', 'via', 'meta', 'sul', 'norte', 'sao', 'santa', 'nova', 'novo',
  'ponto', 'porto', 'campo', 'mar', 'terra', 'agua', 'luz', 'gas', 'papel', 'saude',
  'educacao', 'seguridade', 'seguros', 'credito', 'capital', 'renda', 'lucro',
  'acao', 'acoes', 'bolsa', 'mercado', 'fundo', 'fundos', 'cia', 'companhia',
  'industrias', 'participacoes', 'tecnologia', 'digital', 'global', 'total',
  'unido', 'geral', 'central', 'nacional', 'brasileira', 'brasileiro',
]);

function ehUmaPalavra(termo) {
  return !/\s/.test(String(termo).trim());
}

/**
 * Casa um termo no texto. Duas travas, nessa ordem:
 *
 * 1. Palavra inteira — senão "Intel" casa com "inteligência" e "Arista" com
 *    "pecuaristas". Ambos aconteceram nos testes.
 * 2. Se o termo é UMA palavra só, exige que ela apareça com inicial maiúscula no
 *    texto original, e recusa de saída as da lista acima. Em português isso separa
 *    nome próprio de substantivo comum na quase totalidade dos casos: "Copasa
 *    assina contrato" passa, "testará caixa das geradoras" não.
 *
 * Nome com duas ou mais palavras ("Caixa Seguridade", "Log Commercial Properties")
 * não precisa da trava de maiúscula — a combinação já é específica o bastante.
 */
function casa(texto, termo) {
  const limpo = String(termo || '').trim();
  const t = normalizar(limpo);
  if (t.length < 3) return false;
  if (t === 'meta') return mencionaMetaEmpresa(texto);

  const umaPalavra = ehUmaPalavra(limpo);
  if (umaPalavra && (PALAVRA_COMUM.has(t) || t.length < 4)) return false;

  const escapado = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const padrao = `(?<![\\p{L}\\p{N}])${escapado}(?![\\p{L}\\p{N}])`;

  // Busca sempre sobre o texto sem acento MAS com a caixa preservada, e o índice
  // do match é conferido nessa mesma string — não no original, cuja indexação
  // pode desalinhar quando a decomposição de acento não é 1 para 1.
  const alvo = semAcento(texto);
  if (!umaPalavra) return new RegExp(padrao, 'iu').test(alvo);

  const re = new RegExp(padrao, 'giu');
  let m;
  while ((m = re.exec(alvo)) !== null) {
    const c = alvo[m.index];
    if (c && c === c.toUpperCase() && c !== c.toLowerCase()) return true;
  }
  return false;
}

function itensRSS(xml, fonte) {
  const out = [];
  for (const bloco of String(xml || '').match(/<item[\s>][\s\S]*?<\/item>/g) || []) {
    const campo = (tag) => {
      const m = bloco.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
      return m ? limpar(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '')) : '';
    };
    const titulo = campo('title');
    const url = campo('link');
    if (!titulo || !url) continue;
    out.push({ fonte, titulo, url, resumo: campo('description').slice(0, 400), data: campo('pubDate') });
  }
  return out;
}

function dentroDaJanela(iso, desde) {
  const d = new Date(iso);
  return !Number.isNaN(d.getTime()) && d >= desde && d <= agora;
}

// Roda as promessas em lotes, pra não abrir 80 conexões de uma vez.
async function emLotes(tarefas, tamanho = 8) {
  const out = [];
  for (let i = 0; i < tarefas.length; i += tamanho) {
    out.push(...await Promise.all(tarefas.slice(i, i + tamanho).map((f) => f())));
  }
  return out;
}

// ── fontes ────────────────────────────────────────────────────────────────────

// WordPress REST: busca por termo, com link e data reais. É a fonte mais confiável
// pra small/mid cap brasileira, que quase nunca aparece no feed principal do veículo.
async function wordpress(termo, desde, limite=8) {
  const iso = desde.toISOString().slice(0, 19);
  const tarefas = WP.map(({ nome, base }) => async () => {
    const url = `${base}/wp-json/wp/v2/posts?search=${encodeURIComponent(termo)}`
      + `&after=${iso}&per_page=${limite}&orderby=date&_fields=title,link,date_gmt,excerpt`;
    // Veio da busca do próprio veículo: o termo pode estar só no corpo da matéria,
    // não necessariamente no título. É a origem mais propensa a menção de passagem.
    return postsWP(await buscar(url), nome)
      .map((n) => ({ ...n, via: `busca por "${termo}" no site` }));
  });
  return (await emLotes(tarefas)).flat();
}

// Cache da varredura dentro de uma execução: são os mesmos feeds pros ~13 ativos de
// cada carteira e pras três carteiras, não faz sentido baixar tudo 39 vezes.
let cacheRSS = null;
async function feedsBR() {
  if (cacheRSS) return cacheRSS;

  const tarefas = [
    ...RSS.map(({ nome, url }) => async () => itensRSS(await buscar(url), nome)),
    ...WP_TAG.map(({ nome, base, tag }) => async () => {
      const txt = await buscar(`${base}/wp-json/wp/v2/posts?tags=${tag}`
        + '&per_page=20&orderby=date&_fields=title,link,date_gmt,excerpt');
      return postsWP(txt, nome);
    }),
  ];

  cacheRSS = emLotes(tarefas).then(listas => listas.flat());
  return cacheRSS;
}

function postsWP(txt, fonte) {
  if (!txt) return [];
  let posts;
  try { posts = JSON.parse(txt); } catch { return []; }
  if (!Array.isArray(posts)) return [];
  return posts.map((p) => ({
    fonte,
    titulo: limpar(p?.title?.rendered),
    resumo: limpar(p?.excerpt?.rendered).slice(0, 400),
    url: p?.link,
    data: p?.date_gmt ? p.date_gmt + 'Z' : null,
  })).filter((n) => n.titulo && n.url);
}

async function feedsDoAtivo(ativo, desde) {
  const termos = [ativo.ticker, ativo.nome, ...(NOMES_BDR[ativo.ticker] || []), ...(ativo.aliases || [])];
  const achados = [];
  for (const n of await feedsBR()) {
    if (!dentroDaJanela(n.data, desde)) continue;
    const termo = termos.find((t) => casa(`${n.titulo} ${n.resumo}`, t));
    if (termo) achados.push({ ...n, via: `"${termo}" no título ou na chamada` });
  }
  return achados;
}

// Nasdaq por símbolo americano: link direto pro artigo, aberto, sem paywall.
//
// Ficaram de fora de propósito: Yahoo Finance (429 na segunda chamada seguida) e
// Seeking Alpha (o <link> do feed aponta pra página do símbolo, não pra matéria, e
// o domínio responde 403 + paywall — link ruim pra mandar a cliente no WhatsApp).
// Pra somar outra fonte internacional, é só acrescentar aqui: o resto do pipeline
// não muda, desde que venha titulo/url/data.
async function internacional(us, desde) {
  const alvos = [
    { nome: 'Nasdaq', url: `https://www.nasdaq.com/feed/rssoutbound?symbol=${encodeURIComponent(us)}` },
  ];
  const listas = await emLotes(alvos.map(({ nome, url }) => async () => itensRSS(await buscar(url), nome)));
  return listas.flat()
    .filter((n) => dentroDaJanela(n.data, desde))
    .map((n) => ({ ...n, via: `feed do símbolo ${us}` }));
}

// ── entrada ───────────────────────────────────────────────────────────────────

// Teto por ativo. Sem isso, um nome barulhento domina: numa rodada de teste, PETR4
// sozinha trouxe 21 dos 59 candidatos da carteira de Dividendos (aparece em toda
// matéria de "5 coisas pra hoje"), e sobrava pouca vaga pros nomes menores, que são
// justamente os que o cliente não viu em lugar nenhum.
const POR_ATIVO = 6;

/**
 * Junta os candidatos de notícia de uma carteira inteira.
 * @param {Array} ativos  [{ticker, nome, peso, aliases?, us?}]
 * @param {Date}  desde   limite inferior de data
 * @returns {Promise<Array>} [{tickers, empresa, fonte, titulo, resumo, url, data}]
 */
async function coletar(ativos, desde) {
  const porAtivo = await emLotes(ativos.map((ativo) => async () => {
    const bdr=ehBDR(ativo.ticker);
    const us = bdr ? tickerUS(ativo) : null;
    const termos=[ativo.ticker,ativo.nome,...(NOMES_BDR[ativo.ticker]||[]),...(ativo.aliases||[])];

    const [wp, val, intl] = await Promise.all([
      // BDR: buscar pelo ticker B3 quase não retorna nada — o nome da empresa sim.
      wordpress(bdr ? (NOMES_BDR[ativo.ticker]?.[0] || ativo.aliases?.[0] || ativo.nome) : ativo.ticker, desde,bdr?20:8),
      feedsDoAtivo(ativo, desde),
      us ? internacional(us, desde) : Promise.resolve([]),
    ]);

    return [...wp, ...val, ...intl].filter(n => dentroDaJanela(n.data, desde) && /^https?:\/\//i.test(n.url)
      && (!bdr || termos.some(t=>casa(`${n.titulo} ${n.resumo}`,t)))).map((n) => ({
      ...n,
      ticker: ativo.ticker,
      empresa: ativo.nome,
    }));
  }), 4);

  // Dedup por URL — a mesma matéria aparece pra dois tickers da carteira o tempo todo
  // (ex.: "Safra eleva Sabesp e Copasa"). Mantém a primeira e anota os dois tickers.
  const vistos = new Map();
  for (const n of porAtivo.flat()) {
    const chave = linkCanonico(n.url);
    if (!chave) continue;
    const ja = vistos.get(chave);
    if (ja) {
      if (!ja.tickers.includes(n.ticker)) ja.tickers.push(n.ticker);
    } else {
      vistos.set(chave, { ...n, url: chave, tickers: [n.ticker] });
    }
  }

  const unicos = [...vistos.values()].sort((a, b) => new Date(b.data) - new Date(a.data));

  // Primeiro uma matéria recente de cada veículo, depois as demais. Assim um
  // feed volumoso não ocupa todas as vagas de uma empresa antes das outras fontes.
  const escolhidos = new Map();
  for (const ativo of ativos) {
    const termos=[ativo.ticker,ativo.nome,...(NOMES_BDR[ativo.ticker]||[]),...(ativo.aliases||[])];
    const noticias=unicos.filter(n=>n.tickers.includes(ativo.ticker));
    // Menções no título vêm antes de citações no resumo: uma chamada sobre
    // "meta de inflação" não deve ocupar a vaga de uma notícia da Meta.
    if(ehBDR(ativo.ticker))noticias.sort((a,b)=>Number(termos.some(t=>casa(b.titulo,t)))-Number(termos.some(t=>casa(a.titulo,t))));
    const fontes=new Set(),primeiras=[],demais=[];
    for(const n of noticias){
      const fonte=n.fonte.startsWith('Valor')?'Valor':n.fonte;
      if(fontes.has(fonte))demais.push(n);
      else {fontes.add(fonte);primeiras.push(n);}
    }
    for(const n of [...primeiras,...demais].slice(0,POR_ATIVO))escolhidos.set(n.url,n);
  }
  return [...escolhidos.values()];
}

return { coletar, stats };
}

export function linkCanonico(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    for (const key of [...url.searchParams.keys()]) if (/^utm_|^(fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
    url.hash = '';
    return url.href;
  } catch { return ''; }
}
