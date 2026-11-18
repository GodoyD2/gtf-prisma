// Séries do painel macro que a pauta da carta pode pedir em gráfico. O modelo escolhe QUAIS e
// ONDE; o desenho e o número saem daqui, do dado do painel, nunca do texto dele. Compartilhado
// entre o servidor (que mostra o cardápio ao modelo e confere a escolha) e o PDF (que desenha).

const fin = Number.isFinite;

/** id → caminho no painel, rótulo, unidade. `campo` lê outra chave do ponto (Treasuries). */
export const SERIES = {
  ibov: { rotulo: 'Ibovespa', caminho: ['bolsa'], casas: 0, unidade: 'pontos' },
  ifix: { rotulo: 'IFIX (fundos imobiliários)', caminho: ['fii'], casas: 2, unidade: 'pontos' },
  dolar: { rotulo: 'Dólar (PTAX)', caminho: ['cambio'], casas: 2, unidade: 'R$ por US$' },
  sp500: { rotulo: 'S&P 500', caminho: ['internacional', 'sp500'], casas: 0, unidade: 'pontos' },
  nasdaq: { rotulo: 'Nasdaq', caminho: ['internacional', 'nasdaq'], casas: 0, unidade: 'pontos' },
  vix: { rotulo: 'VIX', caminho: ['internacional', 'vix'], casas: 1, unidade: 'pontos' },
  ust10: { rotulo: 'Treasury 10 anos', caminho: ['internacional', 'treasuries'], campo: 'y10', casas: 2, unidade: '%', sufixo: '%' },
  ust2: { rotulo: 'Treasury 2 anos', caminho: ['internacional', 'treasuries'], campo: 'y2', casas: 2, unidade: '%', sufixo: '%' },
  ust30: { rotulo: 'Treasury 30 anos', caminho: ['internacional', 'ust30'], casas: 2, unidade: '%', sufixo: '%' },
  spread10x2: { rotulo: 'Inclinação 10 − 2 anos (EUA)', caminho: ['internacional', 'spread10x2'], casas: 2, unidade: 'pp', sufixo: ' pp' },
  juroReal10: { rotulo: 'Juro real 10 anos (TIPS)', caminho: ['internacional', 'juroReal10'], casas: 2, unidade: '%', sufixo: '%' },
  hipoteca30: { rotulo: 'Hipoteca 30 anos (EUA)', caminho: ['internacional', 'hipoteca30'], casas: 2, unidade: '%', sufixo: '%' },
  highYield: { rotulo: 'Spread de high yield (EUA)', caminho: ['internacional', 'highYield'], casas: 2, unidade: 'pp', sufixo: ' pp' },
  grauInvestimento: { rotulo: 'Spread de grau de investimento (EUA)', caminho: ['internacional', 'grauInvestimento'], casas: 2, unidade: 'pp', sufixo: ' pp' },
  creditoEmergente: { rotulo: 'Spread de crédito emergente', caminho: ['internacional', 'creditoEmergente'], casas: 2, unidade: 'pp', sufixo: ' pp' },
  dolarGlobal: { rotulo: 'Dólar global (índice amplo do Fed)', caminho: ['internacional', 'dolarGlobal'], casas: 1, unidade: 'índice' },
  brent: { rotulo: 'Brent', caminho: ['internacional', 'brent'], casas: 2, unidade: 'US$ por barril' },
  ouro: { rotulo: 'Ouro', caminho: ['internacional', 'ouro'], casas: 0, unidade: 'US$ por onça' },
  bitcoin: { rotulo: 'Bitcoin', caminho: ['internacional', 'bitcoin'], casas: 0, unidade: 'US$' },
  minerio: { rotulo: 'Minério de ferro', caminho: ['internacional', 'minerio'], casas: 1, unidade: 'US$ por tonelada' },
  cobre: { rotulo: 'Cobre', caminho: ['internacional', 'cobre'], casas: 2, unidade: 'US$ por libra' },
  soja: { rotulo: 'Soja', caminho: ['internacional', 'soja'], casas: 0, unidade: 'centavos de US$ por bushel' },
};

/** Pontos {data, valor} de uma série do painel, ou null quando o painel não a tem. */
export function serieDoPainel(painel, id) {
  const def = SERIES[id];
  if (!def) return null;
  let no = painel;
  for (const k of def.caminho) no = no?.[k];
  const pontos = (no?.serie || []).map((p) => ({ data: p.data, valor: def.campo ? p[def.campo] : p.valor })).filter((p) => p.data && fin(p.valor));
  if (pontos.length < 10) return null;
  return { id, ...def, pontos, fonte: no.fonte || null };
}

/** Cardápio para o modelo: só o que o painel desta edição tem, com o último ponto e a janela. */
export function cardapioDeSeries(painel) {
  return Object.keys(SERIES).map((id) => serieDoPainel(painel, id)).filter(Boolean)
    .map((s) => ({ id: s.id, rotulo: s.rotulo, unidade: s.unidade, de: s.pontos[0].data, ate: s.pontos.at(-1).data, ultimo: s.pontos.at(-1).valor }));
}

const JANELAS = { '3m': 92, '6m': 183, '12m': 366 };
export const JANELAS_VALIDAS = Object.keys(JANELAS);

/** Recorta a série na janela pedida, contada do último ponto. */
export function recortar(pontos, janela = '12m') {
  const dias = JANELAS[janela] || JANELAS['12m'];
  const fim = Date.parse(pontos.at(-1).data);
  return pontos.filter((p) => fim - Date.parse(p.data) <= dias * 864e5);
}

/**
 * Comparação em base 100: cada série dividida pelo próprio valor na primeira data que TODAS têm.
 * É o que permite pôr Nasdaq e minério no mesmo eixo; sem data comum, sem gráfico.
 */
export function emBase100(series, janela = '12m') {
  const cortadas = series.map((s) => ({ ...s, pontos: recortar(s.pontos, janela) }));
  const comuns = cortadas.map((s) => new Set(s.pontos.map((p) => p.data)));
  const inicio = [...comuns[0]].sort().find((d) => comuns.every((c) => c.has(d)));
  if (!inicio) return null;
  return {
    inicio,
    series: cortadas.map((s) => {
      const base = s.pontos.find((p) => p.data === inicio).valor;
      return { ...s, pontos: s.pontos.filter((p) => p.data >= inicio).map((p) => ({ data: p.data, valor: (p.valor / base) * 100 })) };
    }),
  };
}

/** Confere um pedido de gráfico da pauta contra o painel. Devolve o pedido limpo ou o motivo da recusa. */
export function conferirGrafico(g, painel) {
  const ids = [...new Set((g?.series || []).filter((id) => SERIES[id]))];
  if (!ids.length) return { recusa: 'nenhuma série do cardápio' };
  const faltam = ids.filter((id) => !serieDoPainel(painel, id));
  if (faltam.length) return { recusa: `sem dado no painel: ${faltam.join(', ')}` };
  const tipo = ids.length > 1 ? 'comparacao' : 'serie';
  if (ids.length > 4) return { recusa: 'mais de quatro séries no mesmo gráfico' };
  return { tipo, series: ids, janela: JANELAS_VALIDAS.includes(g.janela) ? g.janela : '12m', titulo: String(g.titulo || '').replace(/\s+/g, ' ').trim().slice(0, 140) };
}
