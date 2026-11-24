// Casas de análise no site público: a recomendação e o preço-alvo de cada banco e corretora, e o que mudou.
//
// Decisão do dono em 24/11/2026, revendo a de 13/11: "O consenso de cada casa acredito que podemos publicar, o que
// não podemos publicar é o PDF." Daqui sai SÓ dado estruturado: casa, recomendação, alvo e as datas. Nunca o relatório,
// o título dele, trecho de texto, a chave do arquivo, projeção ou a leitura do Claude.
//
// PURO: recebe a lista de uma empresa (`listaDaEmpresa` do api/_sellside.js, o mais recente primeiro, anotada contra o
// fechamento da B3 para a trava de escala) e devolve o bloco da página e as mudanças; nada de disco nem de rede.

import { mediana, menosDias } from './_valor-sinais.js';

/*
 * A palavra de recomendação que cada casa usa no cabeçalho do relatório. Leitura fora daqui não entra: em 24/11/2026
 * a Safra aparecia "rebaixando" a Rede D'Or para venda em 18/11 porque o extrator pegou o "sell" de "agreed to sell
 * SulAmérica Investimentos" (o relatório mantinha Outperform), e havia 174 leituras assim na Safra, em minúsculas
 * ("buy" do buy-side, "neutral" do meio do texto). O vocabulário é sensível a maiúsculas de propósito. Casa nova só
 * entra depois de conferida contra os textos; sem entrada aqui, ela aparece só com o alvo.
 */
export const VOCABULARIO = {
  BBI: ['OUTPERFORM', 'NEUTRAL', 'UNDERPERFORM'],
  BTG: ['Buy', 'Neutral', 'Sell'],
  'Itaú BBA': ['Outperform', 'Market Perform', 'Underperform'],
  Santander: ['Outperform', 'Neutral', 'Underperform'],
  UBS: ['Buy', 'Neutral', 'Sell'],
  Safra: ['Outperform', 'Neutral', 'Underperform'],
  // A XP escreve o cabeçalho também em maiúsculas ("Assaí (ASAI3) BUY", 11/11/2026); as minúsculas são do meio do texto.
  XP: ['Buy', 'Neutral', 'Sell', 'BUY', 'NEUTRAL', 'SELL'],
  'Morgan Stanley': ['Overweight', 'Equal-weight', 'Underweight'],
};

export const ORDEM = { venda: 0, neutro: 1, compra: 2 };
const MESES_DO_CONSENSO = 12;
// Palavra anterior mais velha que isso não é "antes" de nada: é outra cobertura (a mesma régua do Sistema de valor).
const MESES_DA_PALAVRA_ANTERIOR = 15;
// Alvo que andou menos que isso é ajuste fino, não notícia.
const MUDANCA_MINIMA_DE_ALVO = 0.05;

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const centavos = (v) => (fin(v) ? Math.round(v * 100) / 100 : null);

function menosMeses(iso, meses) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - meses);
  return d.toISOString().slice(0, 10);
}

/**
 * A recomendação ('compra' | 'neutro' | 'venda') só quando a palavra lida é a do cabeçalho da casa E foi confirmada no
 * texto do relatório (`confirmadas`, chave do arquivo -> true; ver `confirmaNoTexto`); senão null. Sem o mapa de
 * confirmações (teste, ou chamada que não leu os textos), vale só o vocabulário.
 */
/** A confirmação vale para o arquivo E a palavra lida: se o extrator mudar a palavra, ela é conferida de novo. */
export const chaveDaConfirmacao = (i) => `${i?.chave}|${i?.ratingBruto}`;

export function recomendacaoConfiavel(i, confirmadas = null) {
  if (!i || ORDEM[i.rating] == null) return null;
  if (!(VOCABULARIO[i.casa] || []).includes(i.ratingBruto)) return null;
  if (confirmadas && confirmadas[chaveDaConfirmacao(i)] !== true) return null;
  return i.rating;
}

/*
 * A palavra lida está no cabeçalho do relatório, e não no meio de uma frase? Medido em 24/11/2026: em 90 dias, 21 das
 * 1.795 recomendações que passavam no vocabulário não estavam em cabeçalho nenhum, e as conferidas eram leitura errada,
 * todas "venda": "CEO Roundtable with Sell Side Analysts" (XP, B3, que é Neutral), "Agreement to Sell German Steel
 * Asset" (XP, CSN), "Sell-out rose" (UBS, Azzas). Vale a linha que tem a palavra inteira (sem hífen: "Sell-out",
 * "Buy-side" não contam) e é cabeçalho: curta (até quatro palavras), com "rating" ou "recomendação", com "|" (as
 * tabelas do topo), com o ticker entre parênteses ("Assaí (ASAI3) BUY") ou com a ação da casa ("keep our Buy",
 * "upgrading TIMS to Outperform"). Só o começo do texto (8 mil caracteres): o cabeçalho está lá, e o fim é aviso legal.
 */
export function confirmaNoTexto(i, texto) {
  const w = String(i?.ratingBruto || '').trim();
  if (!w || !texto) return false;
  const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const palavra = new RegExp(`(^|[^A-Za-zÀ-ÿ-])${esc}(?![A-Za-zÀ-ÿ-])`, 'i');
  const acao = new RegExp(`\\b(keep|keeps|kept|maintain\\w*|reiterat\\w*|upgrad\\w*|downgrad\\w*|initiat\\w*|mantemos|reiteramos|elevamos|rebaixamos)\\b[^.]{0,40}${esc}(?![A-Za-zÀ-ÿ-])`, 'i');
  for (const bruta of String(texto).slice(0, 8000).split(/\r?\n/)) {
    const s = bruta.replace(/\s+/g, ' ').trim();
    if (!s || !palavra.test(s)) continue;
    const palavras = s.split(' ');
    if (palavras.length <= 4) return true;
    // "Cury Construtora e Incorporadora Outperform": o nome da empresa e a nota no fim da linha.
    if (palavras.length <= 8 && new RegExp(`${esc}[.;:]?$`, 'i').test(s)) return true;
    if (/\brating\b|recomenda|\|/i.test(s)) return true;
    if (/\([A-Z][A-Z0-9]{3}\d{1,2}\)/.test(s)) return true;
    if (acao.test(s)) return true;
  }
  return false;
}

/** Alvo que entra em conta: em real, positivo e dentro da escala do papel (a mesma regra do Guia e do consenso). */
export const alvoValido = (i) => fin(i?.precoAlvo) && i.precoAlvo > 0 && (i.moeda || 'BRL') === 'BRL' && !i.foraDeEscala;

function porCasa(lista, hoje) {
  const m = new Map();
  for (const i of lista || []) {
    if (!i?.casa || !i.dt || i.dt > hoje) continue;
    if (!m.has(i.casa)) m.set(i.casa, []);
    m.get(i.casa).push(i);
  }
  for (const l of m.values()) l.sort((a, b) => (a.dt < b.dt ? 1 : a.dt > b.dt ? -1 : 0));
  return m;
}

/**
 * O bloco da página da ação: cada casa que falou nos últimos 12 meses, com a última recomendação CONFIRMADA (e a data
 * dela) e o alvo da última palavra (e a data). O alvo segue a regra do Guia de propósito (`casasDoPapel` em
 * api/_guia.js: a última palavra de cada casa, em real e dentro da escala), para a mediana daqui ser a mesma que o
 * Guia usa como "Nosso preço-alvo" quando a equipe não gravou um.
 */
export function casasDaEmpresa(lista, { hoje, meses = MESES_DO_CONSENSO, confirmadas = null } = {}) {
  const limite = menosMeses(hoje, meses);
  const linhas = [];
  for (const [casa, l] of porCasa(lista, hoje)) {
    const ultima = l[0];
    if (ultima.dt < limite) continue; // casa calada há mais de um ano: fora do consenso, como no Guia
    const comRec = l.find((i) => i.dt >= limite && recomendacaoConfiavel(i, confirmadas));
    const alvo = alvoValido(ultima) ? ultima.precoAlvo : null;
    if (!comRec && alvo === null) continue;
    linhas.push({
      c: casa,
      r: comRec ? recomendacaoConfiavel(comRec, confirmadas) : null, rd: comRec ? comRec.dt : null,
      a: alvo, ad: alvo !== null ? ultima.dt : null,
    });
  }
  if (!linhas.length) return null;
  const ultimaData = (x) => [x.rd, x.ad].filter(Boolean).sort().pop();
  linhas.sort((x, y) => (ultimaData(x) < ultimaData(y) ? 1 : ultimaData(x) > ultimaData(y) ? -1 : x.c.localeCompare(y.c, 'pt-BR')));
  const alvos = linhas.filter((x) => x.a !== null).map((x) => x.a);
  const conta = (r) => linhas.filter((x) => x.r === r).length;
  return {
    ate: ultimaData(linhas[0]),
    n: linhas.filter((x) => x.r).length,
    compra: conta('compra'), neutro: conta('neutro'), venda: conta('venda'),
    comAlvo: alvos.length,
    alvoMed: centavos(mediana(alvos)), alvoMin: alvos.length ? Math.min(...alvos) : null, alvoMax: alvos.length ? Math.max(...alvos) : null,
    casas: linhas,
  };
}

/**
 * O que cada casa mudou numa janela, sempre com as DUAS datas: o relatório anterior e o novo. A data do relatório não
 * é a data da mudança (o BBI "reiterou" compra em AFYA em 13/11 sobre um "venda" de 13/08: a troca foi no meio, num
 * relatório que não está no acervo), então o texto diz "de venda (13/08) para compra (13/11)", nunca "elevou em 13/11".
 *
 * Não existe "início de cobertura": ausência na pasta é buraco do acervo, não estreia da casa.
 * Alvo que atravessa desdobramento, grupamento ou bonificação (`ajustes`, na regra do ajustesDoPapel: `ate` é o último
 * dia na escala antiga) não é comparado: a mudança seria a do evento, não da opinião.
 */
export function mudancasDaEmpresa(lista, { de, ate, ajustes = [], confirmadas = null } = {}) {
  const eventos = new Map();
  const evento = (casa, dt) => {
    const k = `${casa}|${dt}`;
    if (!eventos.has(k)) eventos.set(k, { casa, dt });
    return eventos.get(k);
  };
  for (const [casa, l] of porCasa(lista, ate)) {
    const crescente = [...l].reverse();
    const recs = crescente.filter((i) => recomendacaoConfiavel(i, confirmadas));
    for (let k = 1; k < recs.length; k++) {
      const a = recs[k - 1];
      const b = recs[k];
      if (b.dt < de || b.dt > ate || a.dt >= b.dt || a.dt < menosMeses(b.dt, MESES_DA_PALAVRA_ANTERIOR)) continue;
      const ra = recomendacaoConfiavel(a, confirmadas);
      const rb = recomendacaoConfiavel(b, confirmadas);
      if (ra === rb) continue;
      evento(casa, b.dt).rec = { de: ra, deDt: a.dt, para: rb, sentido: ORDEM[rb] > ORDEM[ra] ? 'sobe' : 'desce' };
    }
    const alvos = crescente.filter(alvoValido);
    for (let k = 1; k < alvos.length; k++) {
      const a = alvos[k - 1];
      const b = alvos[k];
      if (b.dt < de || b.dt > ate || a.dt >= b.dt || a.dt < menosMeses(b.dt, MESES_DA_PALAVRA_ANTERIOR)) continue;
      const v = b.precoAlvo / a.precoAlvo - 1;
      if (Math.abs(v) < MUDANCA_MINIMA_DE_ALVO) continue;
      if ((ajustes || []).some((x) => x?.ate && x.ate >= a.dt && x.ate < b.dt)) continue;
      evento(casa, b.dt).alvo = { de: a.precoAlvo, deDt: a.dt, para: b.precoAlvo, variacao: Math.round(v * 1e4) / 1e4 };
    }
  }
  return [...eventos.values()].sort((x, y) => (x.dt < y.dt ? 1 : x.dt > y.dt ? -1 : x.casa.localeCompare(y.casa, 'pt-BR')));
}

/** As mudanças de todas as empresas numa janela, a mais recente primeiro: [{ t, n, casa, dt, rec?, alvo? }]. */
export function mudancasDoMercado(empresas, { de, ate, confirmadas = null } = {}) {
  const saida = [];
  for (const e of empresas || []) {
    for (const m of mudancasDaEmpresa(e.lista, { de, ate, ajustes: e.ajustes, confirmadas })) saida.push({ t: e.t, n: e.n || null, ...m });
  }
  return saida.sort((x, y) => (x.dt < y.dt ? 1 : x.dt > y.dt ? -1 : x.t.localeCompare(y.t) || x.casa.localeCompare(y.casa, 'pt-BR')));
}

/*
 * Manchetes de casa na imprensa: é por elas que entram os bancos de fora (JPMorgan, Goldman, Morgan Stanley, Citi), que
 * não estão no acervo. Sai o TÍTULO como o veículo escreveu, com veículo, link e data (a regra das manchetes do site),
 * nunca uma recomendação deduzida dele. Cada manchete vai para os tickers que o PRÓPRIO TÍTULO cita: o coletor de
 * imprensa marca pelo papel que buscou, e em 24/11/2026 "MDIA3: JPMorgan rebaixa M. Dias Branco" estava marcada ABEV3
 * e "Citi eleva Vivo (VIVT3) e TIM (TIMS3)" estava marcada VBBR3. Título sem ticker fica de fora.
 */
const ANTES = '(?:^|[^A-Za-zÀ-ÿ0-9])';
const DEPOIS = '(?![A-Za-zÀ-ÿ0-9])';
const CASAS_NA_IMPRENSA = new RegExp(`${ANTES}(JPMorgan|J\\.P\\. ?Morgan|Goldman Sachs|Goldman|Morgan Stanley|BofA|Bank of America|Citigroup|Citi|HSBC|Barclays|Jefferies|Bernstein|Deutsche Bank|Scotiabank|Mizuho|Wells Fargo|UBS BB|UBS|BTG Pactual|BTG|Itaú BBA|Safra|Santander|Bradesco BBI|BB Investimentos|XP|Genial|Ágora|Inter)${DEPOIS}`);
const ACAO_DE_CASA = new RegExp(`${ANTES}(eleva|elevou|rebaixa|rebaixou|corta|cortou|reduz|reduziu|aumenta|aumentou|inicia|iniciou|reitera|reiterou|mantém|manteve|upgrade|downgrade|preço-alvo|recomendação)${DEPOIS}`, 'i');
const TICKER_NO_TITULO = /(?:^|[^A-Z0-9])([A-Z][A-Z0-9]{3}\d{1,2})(?![A-Z0-9])/g;

/** [{ t, titulo, url, veiculo, em }] -> [{ ts: [tickers do título], casa, titulo, url, veiculo, em }], sem repetir link. */
export function manchetesDasCasas(itens, tickersValidos) {
  const vistos = new Set();
  const saida = [];
  for (const x of itens || []) {
    const titulo = String(x?.titulo || '').trim();
    if (!titulo || !x.url || vistos.has(x.url)) continue;
    const casa = CASAS_NA_IMPRENSA.exec(titulo);
    if (!casa || !ACAO_DE_CASA.test(titulo)) continue;
    const ts = [...new Set([...titulo.matchAll(TICKER_NO_TITULO)].map((m) => m[1]))].filter((t) => !tickersValidos || tickersValidos.has(t));
    if (!ts.length) continue;
    vistos.add(x.url);
    saida.push({ ts, casa: casa[1], titulo, url: x.url, veiculo: x.veiculo || x.fonte || null, em: x.em || null });
  }
  return saida.sort((a, b) => String(b.em || '').localeCompare(String(a.em || '')));
}

export { menosDias };
