// Cliente de dados. O navegador nunca vê o token: tudo passa por /api/*.
//
// Cotação e proventos vêm da brapi. Histórico longo vem do COTAHIST da B3
// (importado por scripts/cotahist.mjs) e é completado com o rabo recente da
// brapi. Benchmarks macro vêm do Banco Central.

import { hoje } from './fmt.js';

const CACHE_COTACOES = 'prisma.cotacoes.v1';
const VALIDADE_COTACAO = 10 * 60 * 1000;

let estadoAmbiente = null;
const memoriaHistorico = new Map();
const memoriaBcb = new Map();

// -------------------------------------------------------------------- básico

async function pegarJson(url) {
  const resposta = await fetch(url);
  let corpo = null;
  try { corpo = await resposta.json(); } catch { /* sem corpo */ }
  if (!resposta.ok) {
    const erro = new Error(corpo?.erro || corpo?.message || `HTTP ${resposta.status}`);
    erro.status = resposta.status;
    erro.dica = corpo?.dica;
    throw erro;
  }
  return corpo;
}

/*
 * O mesmo pedido à brapi vale para a sessão inteira. A Início monta três carteiras ao mesmo tempo e
 * cada uma pedia os mesmos papéis de novo (o INBR32 saía quatro vezes por carregamento). Papel que a
 * brapi não conhece (404) também não é perguntado de novo; recusa por cota ou erro do servidor, sim.
 */
const pedidosBrapi = new Map();
const VALIDADE_PEDIDO_BRAPI = 5 * 60 * 1000;
function brapi(caminho, params = {}) {
  const busca = new URLSearchParams({ path: caminho, ...params });
  const url = `/api/brapi?${busca}`;
  const guardado = pedidosBrapi.get(url);
  if (guardado && Date.now() - guardado.ts < VALIDADE_PEDIDO_BRAPI) return guardado.p;
  const p = pegarJson(url);
  pedidosBrapi.set(url, { ts: Date.now(), p });
  p.catch((erro) => { if (erro?.status !== 404 && erro?.status !== 400) pedidosBrapi.delete(url); });
  return p;
}

async function comLimite(itens, limite, tarefa) {
  const saida = [];
  let cursor = 0;
  const trabalhadores = Array.from({ length: Math.min(limite, itens.length) }, async () => {
    while (cursor < itens.length) {
      const indice = cursor++;
      saida[indice] = await tarefa(itens[indice], indice);
    }
  });
  await Promise.all(trabalhadores);
  return saida;
}

export async function ambiente() {
  if (estadoAmbiente) return estadoAmbiente;
  try { estadoAmbiente = await pegarJson('/api/estado'); } catch { estadoAmbiente = { brapiToken: false, persistencia: 'navegador', cotahist: false }; }
  return estadoAmbiente;
}

// ------------------------------------------------------------------ cotações

function lerCacheCotacoes() {
  try { return JSON.parse(localStorage.getItem(CACHE_COTACOES) || '{}'); } catch { return {}; }
}

function gravarCacheCotacoes(mapa) {
  try { localStorage.setItem(CACHE_COTACOES, JSON.stringify(mapa)); } catch { /* cheio */ }
}

// A v2 devolve results[].data.{...} com o símbolo no nível de cima; o endpoint
// legado devolve tudo plano. Aceita as duas formas.
function normalizarCotacao(item) {
  const dados = item?.data && typeof item.data === 'object' ? item.data : item;
  if (!dados) return null;

  const preco = Number(dados.regularMarketPrice ?? dados.price ?? dados.close);
  if (!Number.isFinite(preco) || preco <= 0) return null;

  const ticker = String(item.symbol || item.requestedSymbol || dados.symbol || dados.ticker || '').toUpperCase();
  if (!ticker) return null;

  return {
    ticker,
    nome: dados.longName || dados.shortName || '',
    preco,
    variacaoDia: Number.isFinite(Number(dados.regularMarketChangePercent)) ? Number(dados.regularMarketChangePercent) / 100 : null,
    fechamentoAnterior: Number(dados.regularMarketPreviousClose) || null,
    atualizadoEm: dados.regularMarketTime || new Date().toISOString(),
  };
}

/**
 * Busca cotação. Tenta uma chamada só com todos os tickers (planos pagos) e,
 * se o plano não permitir, cai pra uma requisição por papel.
 * @returns { cotacoes: {TICKER: cotacao}, falhas: [], doCache: [] }
 */
/*
 * Ativos fora da B3 (api/_sinteticos.js): caixinha CDI e bitcoin. O preço deles
 * vem só da série diária do servidor; pedir cotação ou provento à brapi ou à B3
 * gastaria requisição e voltaria como falha, e o fechamento de ontem de uma
 * caixinha não é "preço atrasado".
 */
export const FORA_DA_B3 = new Set(['CDI', 'BTC', 'CAIXA']);
/** Código de opção da B3: quatro caracteres, a letra da série e o strike (MOTVK168, B3SAK188). */
const OPCAO = /^[A-Z0-9]{4}[A-X]\d+$/;

export async function cotacoes(tickers, { forcar = false } = {}) {
  const lista = [...new Set(tickers.map((t) => String(t).toUpperCase()).filter(Boolean))];
  if (!lista.length) return { cotacoes: {}, falhas: [], doCache: [] };

  // Sem token, toda chamada volta 401. Não gasta requisição nem enche o console:
  // vai direto na cotação da B3, que não pede token.
  if (!(await ambiente()).brapiToken) {
    const daB3 = await cotacoesPelaB3(lista);
    const faltam = lista.filter((t) => !daB3[t]);
    return {
      cotacoes: daB3,
      doCache: [],
      falhas: faltam.map((ticker) => ({
        ticker,
        motivo: 'sem token da brapi',
        dica: 'Preencha BRAPI_TOKEN no .env.local e reinicie o servidor para ter preço ao vivo.',
      })),
    };
  }

  const cache = lerCacheCotacoes();
  const agora = Date.now();
  const resultado = {};
  const doCache = [];
  const faltando = [];

  for (const ticker of lista) {
    const guardada = cache[ticker];
    if (!forcar && guardada && agora - guardada.ts < VALIDADE_COTACAO) {
      resultado[ticker] = guardada.dados;
      doCache.push(ticker);
    } else {
      faltando.push(ticker);
    }
  }

  if (!faltando.length) return { cotacoes: resultado, falhas: [], doCache };

  const falhas = [];
  const guardar = (cotacao) => {
    if (!cotacao) return;
    resultado[cotacao.ticker] = cotacao;
    cache[cotacao.ticker] = { ts: agora, dados: cotacao };
  };

  /*
   * Em dia de pregão a B3 responde tudo num pedido só, e é o preço oficial. A brapi do plano em uso
   * aceita um papel por pedido: com as três carteiras da Início eram ~100 pedidos em fila, uns 5 s.
   * Ela fica para o que a B3 não tem (fim de semana, papel sem negócio hoje).
   */
  const daB3Antes = await cotacoesPelaB3(faltando);
  for (const cotacao of Object.values(daB3Antes)) guardar(cotacao);
  // Opção a brapi não tem (404 em todas): o que a B3 não trouxe fica no fechamento.
  const semB3 = faltando.filter((t) => !daB3Antes[t] && !OPCAO.test(t));
  const opcoesSemPreco = faltando.filter((t) => !daB3Antes[t] && OPCAO.test(t));
  for (const ticker of opcoesSemPreco) falhas.push({ ticker, motivo: 'opção sem negócio hoje na B3' });
  if (!semB3.length) { gravarCacheCotacoes(cache); return { cotacoes: resultado, falhas, doCache }; }

  let precisaIndividual = semB3;

  if (semB3.length > 1) {
    try {
      const corpo = await brapi('v2/stocks/quote', { symbols: semB3.join(',') });
      const achados = (corpo?.results || []).map(normalizarCotacao).filter(Boolean);
      achados.forEach(guardar);
      const obtidos = new Set(achados.map((c) => c.ticker));
      precisaIndividual = semB3.filter((t) => !obtidos.has(t));
    } catch {
      precisaIndividual = semB3; // plano gratuito: 1 símbolo por requisição
    }
  }

  if (precisaIndividual.length) {
    await comLimite(precisaIndividual, 3, async (ticker) => {
      try {
        const corpo = await brapi('v2/stocks/quote', { symbols: ticker });
        const cotacao = (corpo?.results || []).map(normalizarCotacao).find(Boolean);
        if (cotacao) guardar(cotacao);
        else falhas.push({ ticker, motivo: 'sem retorno' });
      } catch (erro) {
        falhas.push({ ticker, motivo: erro.message, status: erro.status, dica: erro.dica });
      }
    });
  }

  // A B3 já foi consultada antes da brapi: o que falhou aqui também não tem negócio hoje na B3.
  gravarCacheCotacoes(cache);
  return { cotacoes: resultado, falhas, doCache };
}

/** Cotação do dia pela B3, no mesmo formato da brapi. Falha silenciosa: quem chama cai no fechamento. */
async function cotacoesPelaB3(tickers) {
  if (!tickers.length) return {};
  try {
    const corpo = await pegarJson(`/api/cotacao-b3?tickers=${encodeURIComponent(tickers.join(','))}`);
    const saida = {};
    for (const item of Object.values(corpo?.cotacoes || {})) {
      const cotacao = normalizarCotacao(item);
      if (cotacao) saida[cotacao.ticker] = { ...cotacao, fonte: 'b3' };
    }
    return saida;
  } catch {
    return {};
  }
}

// ----------------------------------------------------------------- histórico

/**
 * Emenda o histórico local com o da brapi, sem misturar escalas.
 *
 * As duas fontes discordam quando há evento societário: o COTAHIST guarda o
 * preço como negociado e a brapi entrega a série já ajustada. Na CrowdStrike,
 * que desdobrou 4:1 em 02/07/2026, a brapi mostra R$ 36,80 onde a B3 mostra
 * R$ 147,22 na mesma data. Sobrescrever data a data produzia uma série metade
 * ajustada e metade crua, com um degrau de -75% no dia em que a janela da
 * brapi começa. Isso sozinho já bagunçava retorno e volatilidade, e ainda era
 * corrigido de novo pelo ajuste por evento, dobrando o estrago.
 *
 * A regra: o COTAHIST manda em toda data que ele tem, e a brapi só estende
 * depois do fim dele. O rabo entra na escala do último dia em comum, que é o
 * único ponto onde as duas fontes se comparam sem ambiguidade. A série sai
 * inteira na convenção crua da B3, que é a que o ajuste por evento espera.
 */
function juntarSeries(base, extra) {
  if (!base?.d?.length) return extra?.d?.length ? { d: [...extra.d], c: [...extra.c] } : { d: [], c: [] };
  if (!extra?.d?.length) return base;

  const fim = base.d[base.d.length - 1];
  const doExtra = new Map(extra.d.map((dt, i) => [dt, extra.c[i]]));

  // Escala do rabo: razão no último dia em comum. Sem dia em comum, não mexe.
  let escala = 1;
  for (let i = base.d.length - 1; i >= 0; i--) {
    const daBrapi = doExtra.get(base.d[i]);
    if (daBrapi > 0 && base.c[i] > 0) { escala = base.c[i] / daBrapi; break; }
  }

  const juntos = base.d.map((dt, i) => [dt, base.c[i]]);
  for (let i = 0; i < extra.d.length; i++) {
    if (extra.d[i] <= fim) continue;
    juntos.push([extra.d[i], extra.c[i] * escala]);
  }
  // Ordena por segurança: fonte fora de ordem já quebrou o cursor de preço.
  juntos.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { d: juntos.map((x) => x[0]), c: juntos.map((x) => x[1]) };
}

/** Série do COTAHIST (rápida, local, anos de histórico). */
const memoriaEventos = new Map();

export async function historicoLocal(tickers) {
  const pedidos = [...new Set(tickers)].filter(Boolean);
  const pendentes = pedidos.filter((t) => !memoriaHistorico.has(t));

  if (pendentes.length) {
    try {
      const corpo = await pegarJson(`/api/historico?tickers=${encodeURIComponent(pendentes.join(','))}`);
      for (const ticker of pendentes) {
        memoriaHistorico.set(ticker, corpo.series?.[ticker] || null);
        memoriaEventos.set(ticker, corpo.eventos?.[ticker] || []);
      }
    } catch {
      for (const ticker of pendentes) memoriaHistorico.set(ticker, null);
    }
  }

  const saida = {};
  for (const ticker of pedidos) {
    const serie = memoriaHistorico.get(ticker);
    if (serie?.d?.length) saida[ticker] = serie;
  }
  return saida;
}

/** Eventos societários oficiais dos tickers já carregados por `historicoLocal`. */
export function eventosConhecidos(tickers) {
  const saida = {};
  for (const t of tickers) if (memoriaEventos.get(t)?.length) saida[t] = memoriaEventos.get(t);
  return saida;
}

/** Rabo recente pela brapi (3 meses no plano gratuito). Completa o COTAHIST. */
export async function historicoRecente(tickers, { range = '3mo' } = {}) {
  const saida = {};
  if (!(await ambiente()).brapiToken) return saida;
  await comLimite([...new Set(tickers)], 2, async (ticker) => {
    try {
      const corpo = await brapi('v2/stocks/historical', { symbols: ticker, range, interval: '1d' });
      const bruto = corpo?.results?.[0];
      const pontos = bruto?.data?.historicalDataPrice || bruto?.historicalDataPrice || [];
      const d = [];
      const c = [];
      for (const p of pontos) {
        const fechamento = Number(p.close ?? p.adjustedClose);
        if (!Number.isFinite(fechamento) || fechamento <= 0) continue;
        const dt = typeof p.date === 'number'
          ? new Date(p.date * 1000).toISOString().slice(0, 10)
          : String(p.date).slice(0, 10);
        d.push(dt);
        c.push(fechamento);
      }
      /*
       * A brapi devolve do mais novo para o mais antigo.
       *
       * Todo o resto do app assume ordem crescente: o cursor de preço do
       * serieDiaria anda para frente e nunca volta. Ordenar aqui, na entrada,
       * é mais barato que descobrir depois que a carteira saltou 138% num dia.
       */
      if (d.length) {
        const ordem = d.map((dt, i) => [dt, c[i]]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
        saida[ticker] = { d: ordem.map((x) => x[0]), c: ordem.map((x) => x[1]) };
      }
    } catch { /* segue com o que tem */ }
  });
  return saida;
}

/**
 * Histórico consolidado: COTAHIST + rabo da brapi. É o que alimenta os gráficos.
 */
export async function historico(tickers, { completarComBrapi = true } = {}) {
  const lista = [...new Set(tickers.map((t) => String(t).toUpperCase()).filter(Boolean))];
  if (!lista.length) return { series: {}, semHistorico: [], fonte: {} };

  const local = await historicoLocal(lista);
  const fonte = {};
  for (const ticker of Object.keys(local)) fonte[ticker] = 'B3 COTAHIST';

  const series = { ...local };
  const ontem = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const quinzeDias = new Date(Date.now() - 15 * 86400000).toISOString().slice(0, 10);

  if (completarComBrapi) {
    // Só chama a brapi para o que está faltando ou desatualizado. Requisição é recurso escasso.
    const precisa = lista.filter((ticker) => {
      if (FORA_DA_B3.has(ticker)) return false;
      // Opção (MOTVK168) a brapi não tem: eram 9 pedidos com 404 a cada carregamento da Início.
      if (OPCAO.test(ticker)) return false;
      const serie = series[ticker];
      if (!serie?.d?.length) return true;
      const fim = serie.d[serie.d.length - 1];
      // Série parada há mais de duas semanas é papel que saiu de negociação (GUAR3, ONCO3): a brapi não acrescenta nada.
      return fim < ontem && fim >= quinzeDias;
    });

    if (precisa.length) {
      const recente = await historicoRecente(precisa);
      for (const [ticker, serie] of Object.entries(recente)) {
        series[ticker] = juntarSeries(series[ticker], serie);
        fonte[ticker] = local[ticker] ? 'B3 + brapi' : 'brapi (3 meses)';
      }
    }
  }

  return {
    series,
    eventos: eventosConhecidos(lista),
    fonte,
    semHistorico: lista.filter((t) => !series[t]?.d?.length),
  };
}

/**
 * Preços prontos para marcar a carteira a mercado: cotação da brapi quando há,
 * senão o último fechamento da B3. Sem esta segunda perna o app cairia no preço
 * médio quando falta token, e patrimônio viraria custo.
 *
 * É o caminho único: qualquer tela que precise de preço passa por aqui, para
 * dashboard e detalhe nunca mostrarem números diferentes.
 */
export async function carregarPrecos(tickers, { forcar = false } = {}) {
  const lista = [...new Set(tickers.map((t) => String(t).toUpperCase()).filter(Boolean))];
  if (!lista.length) return { cotacoes: {}, precosAtuais: {}, series: {}, fonte: {}, semHistorico: [], porFechamento: [], falhas: [] };

  const [resultadoCotacoes, resultadoHistorico] = await Promise.all([
    cotacoes(lista.filter((t) => !FORA_DA_B3.has(t)), { forcar }).catch(() => ({ cotacoes: {}, falhas: lista.map((t) => ({ ticker: t })) })),
    historico(lista).catch(() => ({ series: {}, eventos: {}, semHistorico: lista, fonte: {} })),
  ]);

  const mapa = { ...resultadoCotacoes.cotacoes };
  const porFechamento = [];

  for (const ticker of lista) {
    if (mapa[ticker]) continue;
    const serie = resultadoHistorico.series[ticker];
    if (!serie?.d?.length) continue;
    const ultimo = serie.d.length - 1;
    mapa[ticker] = {
      ticker,
      nome: '',
      preco: serie.c[ultimo],
      variacaoDia: ultimo > 0 && serie.c[ultimo - 1] > 0 ? serie.c[ultimo] / serie.c[ultimo - 1] - 1 : null,
      atualizadoEm: serie.d[ultimo],
      fechamento: !FORA_DA_B3.has(ticker),
    };
    if (!FORA_DA_B3.has(ticker)) porFechamento.push({ ticker, dt: serie.d[ultimo] });
  }

  return {
    cotacoes: mapa,
    precosAtuais: Object.fromEntries(Object.entries(mapa).map(([t, c]) => [t, c.preco])),
    series: resultadoHistorico.series,
    eventos: resultadoHistorico.eventos || {},
    fonte: resultadoHistorico.fonte,
    semHistorico: resultadoHistorico.semHistorico,
    porFechamento,
    falhas: (resultadoCotacoes.falhas || []).filter((f) => !mapa[f.ticker]),
  };
}

// -------------------------------------------------------------- Banco Central

export async function serieBcb(serie, { de = '2010-01-01', ate = hoje() } = {}) {
  const chave = `${serie}|${de}|${ate}`;
  if (memoriaBcb.has(chave)) return memoriaBcb.get(chave);
  const promessa = pegarJson(`/api/bcb?serie=${serie}&inicio=${de}&fim=${ate}`).catch(() => null);
  memoriaBcb.set(chave, promessa);
  return promessa;
}

// -------------------------------------------------------------------- brapi+

export async function buscarTickers(termo) {
  if (!termo || termo.length < 2) return [];
  if (!(await ambiente()).brapiToken) return [];
  try {
    const corpo = await brapi('v2/tickers', { search: termo, limit: 12 });
    const lista = corpo?.results || corpo?.stocks || corpo?.data || [];
    return lista.map((item) => ({
      ticker: String(item.symbol || item.stock || item.ticker || '').toUpperCase(),
      nome: item.name || item.shortName || item.longName || '',
      tipo: item.type || '',
    })).filter((i) => i.ticker);
  } catch { return []; }
}

/** Proventos anunciados pela empresa. Vira sugestão de lançamento, não lançamento. */
export async function proventosDoAtivo(ticker, { de = null } = {}) {
  if (FORA_DA_B3.has(String(ticker).toUpperCase())) return [];
  if (!(await ambiente()).brapiToken) return { erro: 'sem token da brapi' };
  try {
    const params = { symbols: ticker };
    if (de) params.startDate = de;
    const corpo = await brapi('v2/stocks/dividends', params);
    const bruto = corpo?.results?.[0];
    const caixa = bruto?.data?.cashDividends || bruto?.dividendsData?.cashDividends || bruto?.cashDividends || [];
    return caixa.map((item) => ({
      ticker,
      valorPorCota: Number(item.rate) || 0,
      pagamento: String(item.paymentDate || '').slice(0, 10) || null,
      dataCom: String(item.lastDatePrior || item.approvedOn || '').slice(0, 10) || null,
      rotulo: item.label || item.type || 'DIVIDENDO',
      tipo: /jcp|juros|jrs/i.test(item.label || '') ? 'jcp' : /rendimento/i.test(item.label || '') ? 'rendimento' : 'dividendo',
    })).filter((p) => p.valorPorCota > 0 && p.pagamento);
  } catch (erro) {
    return { erro: erro.message };
  }
}

export function limparCacheCotacoes() {
  try { localStorage.removeItem(CACHE_COTACOES); } catch { /* ok */ }
  memoriaHistorico.clear();
  memoriaBcb.clear();
}
