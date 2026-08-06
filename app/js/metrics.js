// Métricas de risco e retorno.
//
// Base 252 pregões por ano. O retorno da carteira é time-weighted (vem do
// engine), que é o único jeito honesto de comparar com benchmark: neutraliza
// o efeito de aporte e resgate.

const ANO = 252;

export function media(valores) {
  if (!valores.length) return 0;
  return valores.reduce((s, v) => s + v, 0) / valores.length;
}

export function desvio(valores, amostral = true) {
  const n = valores.length;
  if (n < 2) return 0;
  const m = media(valores);
  const soma = valores.reduce((s, v) => s + (v - m) ** 2, 0);
  return Math.sqrt(soma / (amostral ? n - 1 : n));
}

export function covariancia(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  const ma = media(a.slice(0, n));
  const mb = media(b.slice(0, n));
  let soma = 0;
  for (let i = 0; i < n; i++) soma += (a[i] - ma) * (b[i] - mb);
  return soma / (n - 1);
}

export function correlacao(a, b) {
  const da = desvio(a);
  const db = desvio(b);
  if (!da || !db) return 0;
  return covariancia(a, b) / (da * db);
}

export function anualizar(retornoTotal, dias) {
  if (dias <= 0) return 0;
  const anos = dias / 365.25;
  if (anos < 0.08) return retornoTotal; // menos de um mês: não anualiza, engana
  return (1 + retornoTotal) ** (1 / anos) - 1;
}

// ---------------------------------------------------------------------------
// Séries
// ---------------------------------------------------------------------------

// Transforma níveis {d, c} em retornos diários indexados por data.
export function retornosDaSerie(serie) {
  const mapa = new Map();
  const { d = [], c = [] } = serie || {};
  for (let i = 1; i < d.length; i++) {
    if (!(c[i - 1] > 0)) continue;
    mapa.set(d[i], c[i] / c[i - 1] - 1);
  }
  return mapa;
}

// Alinha carteira e benchmark nas datas em que os dois têm retorno.
export function alinhar(pontosCarteira, serieBenchmark) {
  const bench = retornosDaSerie(serieBenchmark);
  const carteira = [];
  const referencia = [];
  const datas = [];
  for (const ponto of pontosCarteira) {
    if (!bench.has(ponto.dt)) continue;
    carteira.push(ponto.retorno);
    referencia.push(bench.get(ponto.dt));
    datas.push(ponto.dt);
  }
  return { carteira, referencia, datas };
}

// Acumula uma série de níveis a partir de uma data-base, normalizada em 0%.
export function acumuladaDesde(serie, deIso, ateIso) {
  const { d = [], c = [] } = serie || {};
  const saida = { d: [], c: [] };
  let base = null;
  for (let i = 0; i < d.length; i++) {
    if (d[i] < deIso) { base = c[i]; continue; }
    if (ateIso && d[i] > ateIso) break;
    if (base === null || !(base > 0)) base = c[i];
    if (!(base > 0)) continue;
    saida.d.push(d[i]);
    saida.c.push(c[i] / base - 1);
  }
  return saida;
}

// ---------------------------------------------------------------------------
// Retornos mensais e anuais
// ---------------------------------------------------------------------------

export function retornosMensais(pontos) {
  const meses = new Map();
  for (const ponto of pontos) {
    const mes = ponto.dt.slice(0, 7);
    meses.set(mes, (meses.get(mes) ?? 1) * (1 + ponto.retorno));
  }
  return [...meses.entries()].sort().map(([mes, fator]) => ({ mes, retorno: fator - 1 }));
}

export function retornosAnuais(mensais) {
  const anos = new Map();
  for (const { mes, retorno } of mensais) {
    const ano = mes.slice(0, 4);
    anos.set(ano, (anos.get(ano) ?? 1) * (1 + retorno));
  }
  return [...anos.entries()].sort().map(([ano, fator]) => ({ ano, retorno: fator - 1 }));
}

export function estatisticasMensais(mensais) {
  const valores = mensais.map((m) => m.retorno);
  const positivos = valores.filter((v) => v > 0);
  const negativos = valores.filter((v) => v < 0);
  return {
    positivos: positivos.length,
    negativos: negativos.length,
    maior: valores.length ? Math.max(...valores) : 0,
    menor: valores.length ? Math.min(...valores) : 0,
    mediaMensal: media(valores),
    acerto: valores.length ? positivos.length / valores.length : 0,
  };
}

// ---------------------------------------------------------------------------
// Drawdown
// ---------------------------------------------------------------------------

export function drawdown(pontos) {
  let pico = -Infinity;
  let maximo = 0;
  let inicioAtual = null;
  let piorInicio = null;
  let piorFundo = null;
  let piorFim = null;
  const serie = [];

  for (const ponto of pontos) {
    const nivel = 1 + ponto.acumulado;
    if (nivel >= pico) {
      pico = nivel;
      inicioAtual = ponto.dt;
    }
    const queda = pico > 0 ? nivel / pico - 1 : 0;
    serie.push({ dt: ponto.dt, valor: queda });
    if (queda < maximo) {
      maximo = queda;
      piorInicio = inicioAtual;
      piorFundo = ponto.dt;
      piorFim = null;
    } else if (queda >= -1e-9 && piorFundo && !piorFim) {
      piorFim = ponto.dt;
    }
  }

  return { serie, maximo, inicio: piorInicio, fundo: piorFundo, recuperacao: piorFim, atual: serie.length ? serie[serie.length - 1].valor : 0 };
}

// ---------------------------------------------------------------------------
// Painel de indicadores
// ---------------------------------------------------------------------------

/**
 * @param pontos      série diária da carteira (engine.serieDiaria)
 * @param benchmark   série de níveis {d, c} do índice de referência
 * @param livreRisco  série de níveis {d, c} do CDI
 */
export function indicadores(pontos, benchmark, livreRisco) {
  const retornos = pontos.map((p) => p.retorno);
  const dias = pontos.length;
  if (dias < 2) return null;

  const totalCarteira = pontos[pontos.length - 1].acumulado;
  const diasCorridos = Math.max(1, (Date.parse(pontos[dias - 1].dt) - Date.parse(pontos[0].dt)) / 86400000);
  const anualCarteira = anualizar(totalCarteira, diasCorridos);
  const volatilidade = desvio(retornos) * Math.sqrt(ANO);

  // Livre de risco no mesmo intervalo.
  const rf = alinhar(pontos, livreRisco);
  const rfTotal = rf.referencia.reduce((acumulado, r) => acumulado * (1 + r), 1) - 1;
  const rfAnual = rf.referencia.length ? anualizar(rfTotal, diasCorridos) : 0;
  const rfDiario = rf.referencia.length ? media(rf.referencia) : 0;

  const excesso = retornos.map((r) => r - rfDiario);
  const abaixo = excesso.filter((r) => r < 0);
  const downside = abaixo.length > 1 ? Math.sqrt(abaixo.reduce((s, r) => s + r * r, 0) / (abaixo.length - 1)) * Math.sqrt(ANO) : 0;

  const alinhado = alinhar(pontos, benchmark);
  const temBench = alinhado.carteira.length > 20;
  const varianciaBench = temBench ? desvio(alinhado.referencia) ** 2 : 0;
  const beta = temBench && varianciaBench > 0 ? covariancia(alinhado.carteira, alinhado.referencia) / varianciaBench : null;

  const benchTotal = temBench ? alinhado.referencia.reduce((a, r) => a * (1 + r), 1) - 1 : null;
  const benchAnual = temBench ? anualizar(benchTotal, diasCorridos) : null;
  const diferenca = temBench ? alinhado.carteira.map((r, i) => r - alinhado.referencia[i]) : [];

  const mensais = retornosMensais(pontos);
  const dd = drawdown(pontos);

  return {
    dias,
    diasCorridos,
    de: pontos[0].dt,
    ate: pontos[dias - 1].dt,
    retornoTotal: totalCarteira,
    retornoAnualizado: anualCarteira,
    volatilidade,
    livreRiscoAnual: rfAnual,
    livreRiscoTotal: rfTotal,
    benchTotal,
    benchAnual,
    sharpe: volatilidade > 0 ? (anualCarteira - rfAnual) / volatilidade : null,
    sortino: downside > 0 ? (anualCarteira - rfAnual) / downside : null,
    beta,
    alfa: beta !== null && benchAnual !== null ? anualCarteira - (rfAnual + beta * (benchAnual - rfAnual)) : null,
    treynor: beta && Math.abs(beta) > 0.01 ? (anualCarteira - rfAnual) / beta : null,
    trackingError: diferenca.length > 1 ? desvio(diferenca) * Math.sqrt(ANO) : null,
    informationRatio: diferenca.length > 1 && desvio(diferenca) > 0
      ? (anualCarteira - benchAnual) / (desvio(diferenca) * Math.sqrt(ANO))
      : null,
    correlacao: temBench ? correlacao(alinhado.carteira, alinhado.referencia) : null,
    percentualDoCdi: rfTotal > 0 ? totalCarteira / rfTotal : null,
    drawdownMaximo: dd.maximo,
    drawdown: dd,
    mensais,
    estatisticasMensais: estatisticasMensais(mensais),
    melhorDia: Math.max(...retornos),
    piorDia: Math.min(...retornos),
  };
}

// ---------------------------------------------------------------------------
// Taxa interna de retorno (o retorno do dinheiro, não da cota)
// ---------------------------------------------------------------------------

export function xirr(fluxos, palpite = 0.12) {
  const validos = fluxos.filter((f) => Number.isFinite(f.valor) && Math.abs(f.valor) > 1e-6);
  if (validos.length < 2) return null;
  if (!validos.some((f) => f.valor > 0) || !validos.some((f) => f.valor < 0)) return null;

  const t0 = Date.parse(validos[0].dt);
  const anos = validos.map((f) => (Date.parse(f.dt) - t0) / (365.25 * 86400000));

  const vpl = (taxa) => validos.reduce((soma, f, i) => soma + f.valor / (1 + taxa) ** anos[i], 0);

  // Newton, com bisseção de reserva quando a derivada não ajuda.
  let taxa = palpite;
  for (let i = 0; i < 60; i++) {
    const f = vpl(taxa);
    if (!Number.isFinite(f)) break;
    if (Math.abs(f) < 1e-7) return taxa;
    const derivada = validos.reduce((soma, fl, j) => soma - (anos[j] * fl.valor) / (1 + taxa) ** (anos[j] + 1), 0);
    if (!Number.isFinite(derivada) || Math.abs(derivada) < 1e-12) break;
    const proxima = taxa - f / derivada;
    if (proxima <= -0.999) { taxa = -0.9; break; }
    if (Math.abs(proxima - taxa) < 1e-10) return proxima;
    taxa = proxima;
  }

  let baixo = -0.9999;
  let alto = 10;
  if (vpl(baixo) * vpl(alto) > 0) return null;
  for (let i = 0; i < 200; i++) {
    const meio = (baixo + alto) / 2;
    const valor = vpl(meio);
    if (Math.abs(valor) < 1e-7) return meio;
    if (vpl(baixo) * valor < 0) alto = meio; else baixo = meio;
  }
  return (baixo + alto) / 2;
}

export function fluxosParaXirr(transacoes, patrimonioFinal, dataFinal) {
  const fluxos = [];
  for (const tx of transacoes) {
    const bruto = Number.isFinite(tx.valor) && tx.valor !== null ? tx.valor : (tx.qtd || 0) * (tx.preco || 0);
    if (tx.tipo === 'compra' || tx.tipo === 'subscricao') fluxos.push({ dt: tx.dt, valor: -(bruto + (tx.taxas || 0)) });
    else if (tx.tipo === 'venda') fluxos.push({ dt: tx.dt, valor: bruto - (tx.taxas || 0) });
    else if (tx.tipo === 'provento' || tx.tipo === 'amortizacao') fluxos.push({ dt: tx.dt, valor: bruto });
  }
  if (patrimonioFinal > 0) fluxos.push({ dt: dataFinal, valor: patrimonioFinal });
  return fluxos.sort((a, b) => (a.dt < b.dt ? -1 : 1));
}
