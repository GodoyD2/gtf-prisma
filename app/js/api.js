// Cliente de dados. O navegador nunca vê o token: tudo passa por /api/*.
//
// Cotação e proventos vêm da brapi. Histórico longo vem do COTAHIST da B3
// (importado por scripts/cotahist.mjs) e é completado com o rabo recente da
// brapi. Benchmarks macro vêm do Banco Central.

import { hoje } from './fmt.js';

const CACHE_COTACOES = 'sextante.cotacoes.v1';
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

function brapi(caminho, params = {}) {
  const busca = new URLSearchParams({ path: caminho, ...params });
  return pegarJson(`/api/brapi?${busca}`);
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
export async function cotacoes(tickers, { forcar = false } = {}) {
  const lista = [...new Set(tickers.map((t) => String(t).toUpperCase()).filter(Boolean))];
  if (!lista.length) return { cotacoes: {}, falhas: [], doCache: [] };

  // Sem token, toda chamada volta 401. Não gasta requisição nem enche o console.
  if (!(await ambiente()).brapiToken) {
    return {
      cotacoes: {},
      doCache: [],
      falhas: lista.map((ticker) => ({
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

  let precisaIndividual = faltando;

  if (faltando.length > 1) {
    try {
      const corpo = await brapi('v2/stocks/quote', { symbols: faltando.join(',') });
      const achados = (corpo?.results || []).map(normalizarCotacao).filter(Boolean);
      achados.forEach(guardar);
      const obtidos = new Set(achados.map((c) => c.ticker));
      precisaIndividual = faltando.filter((t) => !obtidos.has(t));
    } catch {
      precisaIndividual = faltando; // plano gratuito: 1 símbolo por requisição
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

  gravarCacheCotacoes(cache);
  return { cotacoes: resultado, falhas, doCache };
}

// ----------------------------------------------------------------- histórico

function juntarSeries(base, extra) {
  const mapa = new Map();
  for (let i = 0; i < (base?.d?.length || 0); i++) mapa.set(base.d[i], base.c[i]);
  for (let i = 0; i < (extra?.d?.length || 0); i++) mapa.set(extra.d[i], extra.c[i]);
  const datas = [...mapa.keys()].sort();
  return { d: datas, c: datas.map((dt) => mapa.get(dt)) };
}

/** Série do COTAHIST (rápida, local, anos de histórico). */
export async function historicoLocal(tickers) {
  const pedidos = [...new Set(tickers)].filter(Boolean);
  const pendentes = pedidos.filter((t) => !memoriaHistorico.has(t));

  if (pendentes.length) {
    try {
      const corpo = await pegarJson(`/api/historico?tickers=${encodeURIComponent(pendentes.join(','))}`);
      for (const ticker of pendentes) memoriaHistorico.set(ticker, corpo.series?.[ticker] || null);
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
      if (d.length) saida[ticker] = { d, c };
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

  if (completarComBrapi) {
    // Só chama a brapi para o que está faltando ou desatualizado. Requisição é recurso escasso.
    const precisa = lista.filter((ticker) => {
      const serie = series[ticker];
      if (!serie?.d?.length) return true;
      return serie.d[serie.d.length - 1] < ontem;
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
    cotacoes(lista, { forcar }).catch(() => ({ cotacoes: {}, falhas: lista.map((t) => ({ ticker: t })) })),
    historico(lista).catch(() => ({ series: {}, semHistorico: lista, fonte: {} })),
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
      fechamento: true,
    };
    porFechamento.push({ ticker, dt: serie.d[ultimo] });
  }

  return {
    cotacoes: mapa,
    precosAtuais: Object.fromEntries(Object.entries(mapa).map(([t, c]) => [t, c.preco])),
    series: resultadoHistorico.series,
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
