// Catálogo de benchmarks.
//
// Índice de bolsa não tem série histórica gratuita e longa. ETF que replica o
// índice tem: negocia na B3, entra no COTAHIST e cobre anos. Por isso o
// Ibovespa aqui é o BOVA11, o small caps é o SMAL11, e assim por diante.
// Renda fixa e inflação vêm direto do Banco Central, sem token e sem limite.

import { historico, serieBcb, cotacoes } from './api.js';
import { hoje } from './fmt.js';

export const BENCHMARKS = {
  // ---- renda variável (via ETF) -------------------------------------------
  ibov: { nome: 'Ibovespa', curto: 'IBOV', grupo: 'Bolsa', fonte: 'etf', ticker: 'BOVA11', cor: '#4ea8f5', nota: 'via BOVA11' },
  ibrx50: { nome: 'IBrX-50', curto: 'IBRX50', grupo: 'Bolsa', fonte: 'etf', ticker: 'PIBB11', cor: '#3d8fd6', nota: 'via PIBB11' },
  smll: { nome: 'Small Caps', curto: 'SMLL', grupo: 'Bolsa', fonte: 'etf', ticker: 'SMAL11', cor: '#c86bf5', nota: 'via SMAL11' },
  idiv: { nome: 'Dividendos', curto: 'IDIV', grupo: 'Bolsa', fonte: 'etf', ticker: 'DIVO11', cor: '#35d6a4', nota: 'via DIVO11' },
  ifix: { nome: 'Fundos imobiliários', curto: 'IFIX', grupo: 'Bolsa', fonte: 'etf', ticker: 'XFIX11', cor: '#48c5c5', nota: 'via XFIX11' },

  // ---- internacional ------------------------------------------------------
  // O rótulo é o ticker do ETF porque é assim que a mesa chama o benchmark.
  // IVVB11 é o S&P 500 EM REAIS: carrega o índice mais o câmbio. Quem quiser
  // separar as duas coisas usa o sp500usd abaixo, que tira o dólar fora.
  sp500: { nome: 'S&P 500 em reais', curto: 'IVVB11', grupo: 'Exterior', fonte: 'etf', ticker: 'IVVB11', cor: '#f2724b', nota: 'índice + câmbio' },
  sp500usd: {
    nome: 'S&P 500 em dólar', curto: 'S&P 500 (US$)', grupo: 'Exterior',
    fonte: 'derivado', base: 'sp500', divisor: 'dolar', cor: '#ff9a76',
    nota: 'IVVB11 deflacionado pelo dólar, sem o efeito câmbio',
  },
  nasdaq: { nome: 'Nasdaq 100 em reais', curto: 'NASD11', grupo: 'Exterior', fonte: 'etf', ticker: 'NASD11', cor: '#e35d8f', nota: 'Nasdaq 100 em reais' },
  ouro: { nome: 'Ouro em reais', curto: 'GOLD11', grupo: 'Exterior', fonte: 'etf', ticker: 'GOLD11', cor: '#e3b341', nota: 'ouro em reais' },
  dolar: { nome: 'Dólar', curto: 'USD', grupo: 'Exterior', fonte: 'bcb', serie: 'dolar', cor: '#8fa3c8' },

  // ---- renda fixa ---------------------------------------------------------
  cdi: { nome: 'CDI', curto: 'CDI', grupo: 'Renda fixa', fonte: 'bcb', serie: 'cdi', cor: '#7b86ad' },
  selic: { nome: 'Selic', curto: 'SELIC', grupo: 'Renda fixa', fonte: 'bcb', serie: 'selic', cor: '#96a0c2' },
  poupanca: { nome: 'Poupança', curto: 'POUP', grupo: 'Renda fixa', fonte: 'bcb', serie: 'poupanca', cor: '#6f7a9e' },
  // ETF de renda fixa não entra na série de ações do COTAHIST (a B3 publica em
  // arquivo separado), então esses dois dependem da brapi e no plano gratuito
  // trazem só 3 meses.
  imab: { nome: 'IMA-B (Tesouro IPCA)', curto: 'IMA-B', grupo: 'Renda fixa', fonte: 'etf', ticker: 'IMAB11', cor: '#9d8cf0', nota: 'via IMAB11, histórico curto' },
  irfm: { nome: 'IRF-M (prefixados)', curto: 'IRF-M', grupo: 'Renda fixa', fonte: 'etf', ticker: 'IRFM11', cor: '#7a6ee0', nota: 'via IRFM11, histórico curto' },

  // ---- inflação -----------------------------------------------------------
  ipca: { nome: 'IPCA', curto: 'IPCA', grupo: 'Inflação', fonte: 'bcb', serie: 'ipca', cor: '#d9a441' },
  igpm: { nome: 'IGP-M', curto: 'IGP-M', grupo: 'Inflação', fonte: 'bcb', serie: 'igpm', cor: '#c99a5a' },

  // ---- metas configuráveis ------------------------------------------------
  metaIpca: { nome: 'IPCA + spread', curto: 'IPCA+', grupo: 'Meta', fonte: 'composto', base: 'ipca', modo: 'spread', padrao: 0.06, cor: '#f0b429' },
  metaCdi: { nome: 'CDI + spread', curto: 'CDI+', grupo: 'Meta', fonte: 'composto', base: 'cdi', modo: 'spread', padrao: 0.02, cor: '#5c6bf5' },
  metaPctCdi: { nome: '% do CDI', curto: '%CDI', grupo: 'Meta', fonte: 'composto', base: 'cdi', modo: 'percentual', padrao: 1.1, cor: '#8b95f8' },
};

export const GRUPOS = ['Bolsa', 'Exterior', 'Renda fixa', 'Inflação', 'Meta'];

export function listarBenchmarks() {
  return Object.entries(BENCHMARKS).map(([id, meta]) => ({ id, ...meta }));
}

export function rotuloBenchmark(id, metas = {}) {
  const meta = BENCHMARKS[id];
  if (!meta) return id;
  if (meta.fonte !== 'composto') return meta.curto;
  const parametro = metas[id] ?? meta.padrao;
  if (meta.modo === 'percentual') return `${(parametro * 100).toFixed(0)}% do CDI`;
  return `${BENCHMARKS[meta.base].curto} + ${(parametro * 100).toFixed(parametro * 100 % 1 ? 1 : 0)}%`;
}

// ---------------------------------------------------------------------------
// Conversões de série
// ---------------------------------------------------------------------------

/** Repete o último valor conhecido em cada data pedida. */
export function reindexar(serie, datas) {
  const d = [];
  const c = [];
  const origem = serie?.d || [];
  const valores = serie?.c || [];
  let cursor = -1;
  for (const data of datas) {
    while (cursor + 1 < origem.length && origem[cursor + 1] <= data) cursor++;
    if (cursor < 0) continue;
    d.push(data);
    c.push(valores[cursor]);
  }
  return { d, c };
}

/** Taxa diária em % (CDI, Selic) vira índice acumulado. */
function taxaDiariaParaIndice(pontos, multiplicador = 1) {
  const d = [];
  const c = [];
  let nivel = 100;
  for (const ponto of pontos) {
    nivel *= 1 + (ponto.valor / 100) * multiplicador;
    d.push(ponto.data);
    c.push(nivel);
  }
  return { d, c };
}

/**
 * Variação mensal (IPCA, IGP-M, poupança) espalhada pelos pregões do mês, pra
 * a curva não virar escada. O acumulado no fim de cada mês continua exato.
 */
function mensalParaDiario(pontos, datas) {
  const porMes = new Map();
  for (const ponto of pontos) porMes.set(String(ponto.data).slice(0, 7), ponto.valor / 100);

  const contagem = new Map();
  for (const data of datas) {
    const mes = data.slice(0, 7);
    contagem.set(mes, (contagem.get(mes) || 0) + 1);
  }

  const primeiroMes = pontos.length ? String(pontos[0].data).slice(0, 7) : null;
  const d = [];
  const c = [];
  let nivel = 100;
  let ultimaConhecida = 0;

  for (const data of datas) {
    const mes = data.slice(0, 7);
    if (primeiroMes && mes < primeiroMes) continue;
    // Mês ainda não divulgado (IPCA sai com atraso): repete a última variação.
    const variacao = porMes.has(mes) ? porMes.get(mes) : ultimaConhecida;
    if (porMes.has(mes)) ultimaConhecida = variacao;
    const n = contagem.get(mes) || 1;
    nivel *= (1 + variacao) ** (1 / n);
    d.push(data);
    c.push(nivel);
  }
  return { d, c };
}

/** Acrescenta um spread anual composto sobre uma série de níveis. */
function aplicarSpread(serie, spreadAnual) {
  if (!serie.d.length) return serie;
  const base = Date.parse(`${serie.d[0]}T00:00:00Z`);
  return {
    d: serie.d,
    c: serie.c.map((valor, i) => {
      const anos = (Date.parse(`${serie.d[i]}T00:00:00Z`) - base) / (365.25 * 86400000);
      return valor * (1 + spreadAnual) ** anos;
    }),
  };
}

// ---------------------------------------------------------------------------
// Carregamento
// ---------------------------------------------------------------------------

const emCache = new Map();

/*
 * O ponto de hoje vem da cotação ao vivo, como na carteira.
 *
 * A carteira é marcada a mercado pelo `precosAtuais` e ganha um ponto em hoje;
 * o benchmark parava no último fechamento da base. No dia do rebalanceamento
 * isso punha, na mesma célula, a carteira de hoje contra o benchmark de ontem,
 * e a diferença parecia erro de fronteira. Com o mesmo último negócio dos dois
 * lados, a janela em curso termina na mesma hora para os dois.
 *
 * Cotação que veio "por fechamento" (sem token, ou papel sem negócio) não
 * acrescenta nada: seria repetir o último ponto da série.
 */
function dataEmBrasilia(instante) {
  const texto = String(instante || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;
  const data = new Date(texto);
  if (Number.isNaN(data.getTime())) return '';
  return data.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

async function comCotacaoDoDia(ticker, serie) {
  try {
    const { cotacoes: mapa } = await cotacoes([ticker]);
    const q = mapa?.[ticker];
    // `atualizadoEm` é o instante do negócio em UTC: depois das 21h em Brasília
    // a data UTC já é amanhã, e o ponto cairia num pregão que não existiu.
    const dia = dataEmBrasilia(q?.atualizadoEm);
    const ultimo = serie.d[serie.d.length - 1];
    if (!q || q.fechamento || !Number.isFinite(q.preco) || !/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia <= ultimo) return serie;
    return { d: [...serie.d, dia], c: [...serie.c, q.preco] };
  } catch {
    return serie;
  }
}

async function serieBruta(id, datas, metas) {
  const meta = BENCHMARKS[id];
  if (!meta) return null;

  if (meta.fonte === 'etf') {
    const { series } = await historico([meta.ticker]);
    const serie = series[meta.ticker];
    return serie?.d?.length ? comCotacaoDoDia(meta.ticker, serie) : null;
  }

  if (meta.fonte === 'bcb') {
    const de = datas.length ? datas[0] : '2015-01-01';
    const corpo = await serieBcb(meta.serie, { de: recuar(de, 60), ate: hoje() });
    if (!corpo?.pontos?.length) return null;
    if (corpo.tipo === 'taxa_diaria') return taxaDiariaParaIndice(corpo.pontos);
    if (corpo.tipo === 'variacao_mensal') return mensalParaDiario(corpo.pontos, datas);
    return { d: corpo.pontos.map((p) => p.data), c: corpo.pontos.map((p) => p.valor) };
  }

  // Um benchmark dividido por outro. Serve para tirar o câmbio de um ativo
  // cotado em reais e enxergar só o movimento do ativo lá fora.
  if (meta.fonte === 'derivado') {
    const [numerador, denominador] = await Promise.all([
      serieBruta(meta.base, datas, metas),
      serieBruta(meta.divisor, datas, metas),
    ]);
    if (!numerador?.d?.length || !denominador?.d?.length) return null;

    const calendario = numerador.d.filter((d) => d >= datas[0]);
    const cima = reindexar(numerador, calendario);
    const baixo = reindexar(denominador, calendario);
    const porData = new Map(baixo.d.map((d, i) => [d, baixo.c[i]]));

    const d = [];
    const c = [];
    for (let i = 0; i < cima.d.length; i++) {
      const divisor = porData.get(cima.d[i]);
      if (!(divisor > 0)) continue;
      d.push(cima.d[i]);
      c.push(cima.c[i] / divisor);
    }
    return d.length > 1 ? { d, c } : null;
  }

  if (meta.fonte === 'composto') {
    const parametro = metas?.[id] ?? meta.padrao;
    const baseMeta = BENCHMARKS[meta.base];
    const de = datas.length ? datas[0] : '2015-01-01';
    const corpo = await serieBcb(baseMeta.serie, { de: recuar(de, 60), ate: hoje() });
    if (!corpo?.pontos?.length) return null;

    if (meta.modo === 'percentual') return taxaDiariaParaIndice(corpo.pontos, parametro);

    const base = corpo.tipo === 'taxa_diaria'
      ? taxaDiariaParaIndice(corpo.pontos)
      : mensalParaDiario(corpo.pontos, datas);
    return aplicarSpread(base, parametro);
  }

  return null;
}

function recuar(iso, dias) {
  const base = new Date(`${iso}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() - dias);
  return base.toISOString().slice(0, 10);
}

/**
 * Carrega os benchmarks pedidos já reindexados no calendário da carteira.
 * @returns { [id]: { id, nome, cor, serie:{d,c}, acumulada:{d,c}, total } }
 */
export async function carregarBenchmarks(ids, datas, metas = {}) {
  if (!datas?.length) return {};
  const chaveCalendario = `${datas[0]}|${datas[datas.length - 1]}|${datas.length}`;
  const saida = {};

  await Promise.all(ids.map(async (id) => {
    const chave = `${id}|${chaveCalendario}|${metas[id] ?? ''}`;
    if (!emCache.has(chave)) emCache.set(chave, serieBruta(id, datas, metas).catch(() => null));
    const bruta = await emCache.get(chave);
    if (!bruta?.d?.length) return;

    const serie = reindexar(bruta, datas);
    if (serie.d.length < 2) return;

    const inicial = serie.c[0];
    const acumulada = { d: serie.d, c: serie.c.map((v) => (inicial > 0 ? v / inicial - 1 : 0)) };

    saida[id] = {
      id,
      nome: BENCHMARKS[id].nome,
      curto: rotuloBenchmark(id, metas),
      cor: BENCHMARKS[id].cor,
      nota: BENCHMARKS[id].nota || '',
      serie,
      acumulada,
      total: acumulada.c[acumulada.c.length - 1],
    };
  }));

  return saida;
}

/** Série do CDI, usada como livre de risco em Sharpe, Sortino, alfa e Treynor. */
export async function serieLivreRisco(datas) {
  const carregados = await carregarBenchmarks(['cdi'], datas);
  return carregados.cdi?.serie || { d: [], c: [] };
}

export function limparCacheBenchmarks() { emCache.clear(); }
