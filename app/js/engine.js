// Motor de cálculo: razão de posições, preço médio, série patrimonial e fluxo de caixa.
//
// Convenções (padrão brasileiro):
//   - Preço médio é média ponderada. Venda NÃO altera o preço médio.
//   - Custos (corretagem/taxas) entram no preço médio na compra e reduzem o
//     resultado na venda.
//   - Desdobramento e grupamento mexem na quantidade e no PM, não no custo total.
//   - Provento não altera posição: entra como caixa recebido.
//
// O patrimônio considera só os ativos. "Fluxo de caixa" é o capital líquido que
// saiu do bolso: compras - vendas - proventos. Rendimento = patrimônio - fluxo.

export const TIPOS = {
  compra: { rotulo: 'Compra', classe: 'tag-compra', mexeQtd: 1 },
  venda: { rotulo: 'Venda', classe: 'tag-venda', mexeQtd: -1 },
  provento: { rotulo: 'Provento', classe: 'tag-provento', mexeQtd: 0 },
  bonificacao: { rotulo: 'Bonificação', classe: 'tag-evento', mexeQtd: 1 },
  desdobramento: { rotulo: 'Desdobramento', classe: 'tag-evento', mexeQtd: 0 },
  grupamento: { rotulo: 'Grupamento', classe: 'tag-evento', mexeQtd: 0 },
  subscricao: { rotulo: 'Subscrição', classe: 'tag-compra', mexeQtd: 1 },
  amortizacao: { rotulo: 'Amortização', classe: 'tag-provento', mexeQtd: 0 },
};

export const TIPOS_PROVENTO = {
  dividendo: { rotulo: 'Dividendo', ir: false },
  jcp: { rotulo: 'JCP', ir: true },
  rendimento: { rotulo: 'Rendimento', ir: false },
  restituicao: { rotulo: 'Restituição', ir: false },
};

const QUASE_ZERO = 1e-9;

/**
 * Abaixo disto a posição está encerrada, não pequena.
 *
 * O `QUASE_ZERO` serve para não dividir por zero e precisa ser minúsculo. Para
 * decidir se um papel ainda está na carteira ele é pequeno demais: a venda que
 * zera a posição deixa resíduo de ponto flutuante da ordem de 0,000001 ação, e
 * com 1e-9 de corte esse resíduo virava linha na tela. A TEND3 e a PETZ3
 * apareciam como posição aberta em carteira que não as tem mais, e o mesmo com
 * CPFE3, LOGG3, TIMS3, DIRR3, CMIG4, CTGP34, GMCO34, MELI34 e BABA34.
 *
 * Um dez-milésimo de ação não existe em lugar nenhum: nem no lote padrão, nem
 * no fracionário, nem no rateio de bonificação.
 */
const POSICAO_MINIMA = 1e-4;

// Valor financeiro assinado de uma transação, do ponto de vista do bolso.
// Positivo = dinheiro saiu (compra). Negativo = dinheiro entrou.
export function valorDaTransacao(tx) {
  const bruto = Number.isFinite(tx.valor) && tx.valor !== null ? tx.valor : (tx.qtd || 0) * (tx.preco || 0);
  switch (tx.tipo) {
    case 'compra':
    case 'subscricao':
      return bruto + (tx.taxas || 0);
    case 'venda':
      return -(bruto - (tx.taxas || 0));
    case 'provento':
    case 'amortizacao':
      return -bruto;
    case 'bonificacao':
      return bruto; // normalmente zero
    default:
      return 0;
  }
}

// ---------------------------------------------------------------------------
// Razão: percorre as transações em ordem e devolve a posição por ticker.
// ---------------------------------------------------------------------------

function posicaoNova(ticker) {
  return {
    ticker,
    qtd: 0,
    custoTotal: 0,
    pm: 0,
    realizado: 0,
    proventos: 0,
    proventosPorTipo: {},
    comprado: 0,
    vendido: 0,
    taxas: 0,
    primeiraCompra: null,
    ultimoEvento: null,
    encerrada: false,
  };
}

export function razao(transacoes, ate = null) {
  const posicoes = new Map();
  const ordenadas = [...transacoes].sort(ordenarPorData);

  for (const tx of ordenadas) {
    if (ate && tx.dt > ate) break;
    if (!tx.ticker) continue;

    const p = posicoes.get(tx.ticker) || posicaoNova(tx.ticker);
    posicoes.set(tx.ticker, p);
    p.ultimoEvento = tx.dt;

    const qtd = Math.abs(Number(tx.qtd) || 0);
    const preco = Number(tx.preco) || 0;
    const taxas = Number(tx.taxas) || 0;
    const bruto = Number.isFinite(tx.valor) && tx.valor !== null ? tx.valor : qtd * preco;

    switch (tx.tipo) {
      case 'compra':
      case 'subscricao': {
        p.qtd += qtd;
        p.custoTotal += bruto + taxas;
        p.comprado += bruto;
        p.taxas += taxas;
        p.pm = p.qtd > QUASE_ZERO ? p.custoTotal / p.qtd : 0;
        if (!p.primeiraCompra) p.primeiraCompra = tx.dt;
        p.encerrada = false;
        break;
      }

      case 'venda': {
        const vendida = Math.min(qtd, p.qtd);
        const custoBaixado = p.pm * vendida;
        const liquido = bruto - taxas;
        p.realizado += liquido - custoBaixado;
        p.qtd -= vendida;
        p.custoTotal -= custoBaixado;
        p.vendido += bruto;
        p.taxas += taxas;
        if (p.qtd <= POSICAO_MINIMA) { p.qtd = 0; p.custoTotal = 0; p.pm = 0; p.encerrada = true; }
        break;
      }

      case 'bonificacao': {
        p.qtd += qtd;
        p.custoTotal += bruto; // custo atribuído, normalmente zero
        p.pm = p.qtd > QUASE_ZERO ? p.custoTotal / p.qtd : 0;
        break;
      }

      case 'desdobramento':
      case 'grupamento': {
        const fator = Number(tx.fator) || 1;
        if (fator > 0 && p.qtd > 0) {
          p.qtd *= fator;
          p.pm = p.custoTotal / p.qtd;
        }
        break;
      }

      case 'provento': {
        p.proventos += bruto;
        const tipo = tx.provTipo || 'dividendo';
        p.proventosPorTipo[tipo] = (p.proventosPorTipo[tipo] || 0) + bruto;
        break;
      }

      case 'amortizacao': {
        p.proventos += bruto;
        p.proventosPorTipo.restituicao = (p.proventosPorTipo.restituicao || 0) + bruto;
        p.custoTotal = Math.max(0, p.custoTotal - bruto);
        p.pm = p.qtd > QUASE_ZERO ? p.custoTotal / p.qtd : 0;
        break;
      }

      default:
        break;
    }
  }

  return posicoes;
}

export function ordenarPorData(a, b) {
  if (a.dt !== b.dt) return a.dt < b.dt ? -1 : 1;
  // No mesmo dia: eventos societários antes, depois compras, depois vendas.
  const peso = { desdobramento: 0, grupamento: 0, bonificacao: 1, compra: 2, subscricao: 2, provento: 3, amortizacao: 3, venda: 4 };
  return (peso[a.tipo] ?? 5) - (peso[b.tipo] ?? 5);
}

// ---------------------------------------------------------------------------
// Posições com preço de mercado
// ---------------------------------------------------------------------------

export function posicoesAtuais(transacoes, cotacoes = {}) {
  const mapa = razao(transacoes);
  const abertas = [];
  const fechadas = [];

  for (const p of mapa.values()) {
    const cotacao = cotacoes[p.ticker] || null;
    const preco = cotacao?.preco ?? null;
    const precoUsado = Number.isFinite(preco) ? preco : (p.pm || 0);

    const item = {
      ...p,
      nome: cotacao?.nome || '',
      preco: precoUsado,
      temPreco: Number.isFinite(preco),
      fechamento: !!cotacao?.fechamento,
      variacaoDia: cotacao?.variacaoDia ?? null,
      atualizadoEm: cotacao?.atualizadoEm || null,
      valorMercado: p.qtd * precoUsado,
      naoRealizado: p.qtd * precoUsado - p.custoTotal,
      naoRealizadoPct: p.custoTotal > QUASE_ZERO ? (p.qtd * precoUsado - p.custoTotal) / p.custoTotal : 0,
      yieldSobreCusto: p.custoTotal > QUASE_ZERO ? p.proventos / p.custoTotal : 0,
    };
    item.resultadoTotal = item.naoRealizado + p.realizado + p.proventos;
    item.retornoTotalPct = totalInvestido(p) > QUASE_ZERO ? item.resultadoTotal / totalInvestido(p) : 0;

    (p.qtd > POSICAO_MINIMA ? abertas : fechadas).push(item);
  }

  const patrimonio = abertas.reduce((soma, p) => soma + p.valorMercado, 0);
  for (const p of abertas) p.peso = patrimonio > 0 ? p.valorMercado / patrimonio : 0;

  abertas.sort((a, b) => b.valorMercado - a.valorMercado);
  fechadas.sort((a, b) => (a.ultimoEvento < b.ultimoEvento ? 1 : -1));

  return { abertas, fechadas, patrimonio };
}

function totalInvestido(p) {
  return Math.max(p.comprado, p.custoTotal);
}

// ---------------------------------------------------------------------------
// Consolidado da carteira
// ---------------------------------------------------------------------------

export function consolidar(transacoes, cotacoes = {}) {
  const { abertas, fechadas, patrimonio } = posicoesAtuais(transacoes, cotacoes);

  let compras = 0;
  let vendas = 0;
  let proventos = 0;
  let taxas = 0;
  const porTipoProvento = {};

  for (const tx of transacoes) {
    const bruto = Number.isFinite(tx.valor) && tx.valor !== null ? tx.valor : (tx.qtd || 0) * (tx.preco || 0);
    if (tx.tipo === 'compra' || tx.tipo === 'subscricao') { compras += bruto + (tx.taxas || 0); taxas += tx.taxas || 0; }
    else if (tx.tipo === 'venda') { vendas += bruto - (tx.taxas || 0); taxas += tx.taxas || 0; }
    else if (tx.tipo === 'provento' || tx.tipo === 'amortizacao') {
      proventos += bruto;
      const tipo = tx.tipo === 'amortizacao' ? 'restituicao' : (tx.provTipo || 'dividendo');
      porTipoProvento[tipo] = (porTipoProvento[tipo] || 0) + bruto;
    }
  }

  const realizado = [...abertas, ...fechadas].reduce((soma, p) => soma + p.realizado, 0);
  const naoRealizado = abertas.reduce((soma, p) => soma + p.naoRealizado, 0);
  const custoDasAbertas = abertas.reduce((soma, p) => soma + p.custoTotal, 0);
  const fluxoCaixa = compras - vendas - proventos;
  const rendimento = patrimonio - fluxoCaixa;

  return {
    patrimonio,
    custoDasAbertas,
    compras,
    vendas,
    proventos,
    porTipoProvento,
    taxas,
    realizado,
    naoRealizado,
    fluxoCaixa,
    rendimento,
    retornoSobreCapital: fluxoCaixa > QUASE_ZERO ? rendimento / fluxoCaixa : 0,
    abertas,
    fechadas,
    semPreco: abertas.filter((p) => !p.temPreco).map((p) => p.ticker),
  };
}

// ---------------------------------------------------------------------------
// Série diária: patrimônio, fluxo de caixa e retorno time-weighted
// ---------------------------------------------------------------------------

function indexarSerie(serie) {
  return { d: serie.d || [], c: serie.c || [], i: -1 };
}

// Constrói o calendário de pregões a partir das datas presentes nas séries.
function calendario(series, de, ate) {
  const datas = new Set();
  for (const serie of Object.values(series)) {
    for (const dt of serie.d || []) if (dt >= de && dt <= ate) datas.add(dt);
  }
  return [...datas].sort();
}

/**
 * @param transacoes lista já filtrada da carteira
 * @param series     { TICKER: { d:[isoDate], c:[fechamento] } }
 * @param opcoes     { ate, precosAtuais: {TICKER: preco} }
 */
export function serieDiaria(transacoes, series, { ate = null, precosAtuais = {} } = {}) {
  const ordenadas = [...transacoes].sort(ordenarPorData);
  if (!ordenadas.length) return { pontos: [], primeiraData: null };

  const primeiraData = ordenadas[0].dt;
  const hojeIso = ate || new Date().toISOString().slice(0, 10);

  let dias = calendario(series, primeiraData, hojeIso);
  // Sem histórico algum: pelo menos os dias em que houve movimento.
  if (!dias.length) dias = [...new Set(ordenadas.map((t) => t.dt))].sort();
  if (dias[dias.length - 1] !== hojeIso) dias.push(hojeIso);

  const cursores = {};
  for (const [ticker, serie] of Object.entries(series)) cursores[ticker] = indexarSerie(serie);

  const quantidades = new Map();
  const precosVistos = new Map();
  const pmAtual = new Map();
  const razaoParcial = new Map();

  let iTx = 0;
  const pontos = [];
  let valorAnterior = 0;
  let acumulado = 1;
  let fluxoAcumulado = 0;

  for (const dia of dias) {
    let entradas = 0;
    let saidas = 0;

    // Aplica as transações do dia.
    while (iTx < ordenadas.length && ordenadas[iTx].dt <= dia) {
      const tx = ordenadas[iTx++];
      const qtd = Math.abs(Number(tx.qtd) || 0);
      const bruto = Number.isFinite(tx.valor) && tx.valor !== null ? tx.valor : qtd * (Number(tx.preco) || 0);
      const taxas = Number(tx.taxas) || 0;
      const atual = quantidades.get(tx.ticker) || 0;
      const custo = razaoParcial.get(tx.ticker) || 0;

      switch (tx.tipo) {
        case 'compra':
        case 'subscricao': {
          quantidades.set(tx.ticker, atual + qtd);
          razaoParcial.set(tx.ticker, custo + bruto + taxas);
          entradas += bruto + taxas;
          break;
        }
        case 'venda': {
          const vendida = Math.min(qtd, atual);
          const pm = atual > QUASE_ZERO ? custo / atual : 0;
          quantidades.set(tx.ticker, atual - vendida);
          razaoParcial.set(tx.ticker, Math.max(0, custo - pm * vendida));
          saidas += bruto - taxas;
          break;
        }
        case 'bonificacao': {
          quantidades.set(tx.ticker, atual + qtd);
          razaoParcial.set(tx.ticker, custo + bruto);
          break;
        }
        case 'desdobramento':
        case 'grupamento': {
          const fator = Number(tx.fator) || 1;
          if (fator > 0) quantidades.set(tx.ticker, atual * fator);
          break;
        }
        case 'provento':
        case 'amortizacao': {
          saidas += bruto;
          if (tx.tipo === 'amortizacao') razaoParcial.set(tx.ticker, Math.max(0, custo - bruto));
          break;
        }
        default:
          break;
      }
      if (quantidades.get(tx.ticker) > QUASE_ZERO) {
        pmAtual.set(tx.ticker, (razaoParcial.get(tx.ticker) || 0) / quantidades.get(tx.ticker));
      }
    }

    // Marca a mercado com o último fechamento conhecido de cada papel.
    let valor = 0;
    let cobertos = 0;
    let total = 0;
    for (const [ticker, qtd] of quantidades) {
      // Mesmo corte da posição: resíduo de venda não é papel na carteira, e
      // contá-lo aqui ainda derrubava a cobertura de preço do dia.
      if (qtd <= POSICAO_MINIMA) continue;
      total++;
      const cursor = cursores[ticker];
      if (cursor) {
        while (cursor.i + 1 < cursor.d.length && cursor.d[cursor.i + 1] <= dia) cursor.i++;
        if (cursor.i >= 0) { precosVistos.set(ticker, cursor.c[cursor.i]); cobertos++; }
      }
      // No último dia, a cotação em tempo real manda.
      if (dia === hojeIso && Number.isFinite(precosAtuais[ticker])) {
        precosVistos.set(ticker, precosAtuais[ticker]);
        if (!cursor || cursor.i < 0) cobertos++;
      }
      const preco = precosVistos.get(ticker) ?? pmAtual.get(ticker) ?? 0;
      valor += qtd * preco;
    }

    // Retorno time-weighted do dia. Compras entram no denominador (estavam lá
    // desde a abertura), vendas e proventos voltam ao numerador.
    const denominador = valorAnterior + entradas;
    const retorno = denominador > QUASE_ZERO ? (valor + saidas) / denominador - 1 : 0;
    acumulado *= 1 + retorno;
    fluxoAcumulado += entradas - saidas;

    pontos.push({
      dt: dia,
      patrimonio: valor,
      fluxo: fluxoAcumulado,
      custo: [...razaoParcial.entries()].reduce((soma, [t, c]) => soma + (quantidades.get(t) > QUASE_ZERO ? c : 0), 0),
      entradas,
      saidas,
      retorno,
      acumulado: acumulado - 1,
      cobertura: total ? cobertos / total : 1,
    });

    valorAnterior = valor;
  }

  return { pontos, primeiraData };
}

// ---------------------------------------------------------------------------
// Proventos
// ---------------------------------------------------------------------------

export function proventosDetalhados(transacoes) {
  const lista = transacoes
    .filter((t) => t.tipo === 'provento' || t.tipo === 'amortizacao')
    .map((t) => ({
      ...t,
      total: Number.isFinite(t.valor) && t.valor !== null ? t.valor : (t.qtd || 0) * (t.preco || 0),
      provTipo: t.tipo === 'amortizacao' ? 'restituicao' : (t.provTipo || 'dividendo'),
    }))
    .sort((a, b) => (a.dt < b.dt ? 1 : -1));

  const porMes = new Map();
  const porAtivo = new Map();
  const porTipo = {};

  for (const item of lista) {
    const mes = item.dt.slice(0, 7);
    porMes.set(mes, (porMes.get(mes) || 0) + item.total);
    porAtivo.set(item.ticker, (porAtivo.get(item.ticker) || 0) + item.total);
    porTipo[item.provTipo] = (porTipo[item.provTipo] || 0) + item.total;
  }

  const meses = [...porMes.entries()].sort().map(([mes, valor]) => ({ mes, valor }));
  const ativos = [...porAtivo.entries()].sort((a, b) => b[1] - a[1]).map(([ticker, valor]) => ({ ticker, valor }));

  const doisAnos = meses.slice(-24);
  const doze = meses.slice(-12);

  return {
    lista,
    meses,
    ativos,
    porTipo,
    total: lista.reduce((soma, i) => soma + i.total, 0),
    ultimos12: doze.reduce((soma, m) => soma + m.valor, 0),
    mediaMensal: doisAnos.length ? doisAnos.reduce((soma, m) => soma + m.valor, 0) / doisAnos.length : 0,
  };
}

// Agrupa a carteira por qualquer chave (usado nos gráficos de composição).
export function agruparPor(posicoes, chave) {
  const grupos = new Map();
  for (const p of posicoes) {
    const nome = typeof chave === 'function' ? chave(p) : (p[chave] || 'Outros');
    const atual = grupos.get(nome) || { nome, valor: 0, itens: [] };
    atual.valor += p.valorMercado;
    atual.itens.push(p);
    grupos.set(nome, atual);
  }
  const total = [...grupos.values()].reduce((soma, g) => soma + g.valor, 0);
  return [...grupos.values()]
    .map((g) => ({ ...g, peso: total > 0 ? g.valor / total : 0 }))
    .sort((a, b) => b.valor - a.valor);
}

/**
 * Retorno de cada papel no período, considerando só os dias em que ele esteve
 * na carteira.
 *
 * Não é o retorno da ação no período: se a carteira comprou em março e vendeu
 * em maio, o que interessa é o que ela rendeu nesses dois meses, não no ano
 * inteiro. Papel que entrou e saiu mais de uma vez tem os trechos encadeados,
 * então o número responde "quanto essa posição me rendeu" mesmo com idas e
 * vindas.
 *
 * Encadeia retorno diário e ignora quantidade de propósito: dobrar a posição no
 * meio do caminho não muda como o ativo se comportou. Quem mede impacto na
 * carteira é a contribuição, que é outra conta.
 */
export function retornoPorAtivo(transacoes, series, { de = null, ate = null } = {}) {
  const ordenadas = [...transacoes].sort((a, b) => (a.dt < b.dt ? -1 : a.dt > b.dt ? 1 : 0));
  if (!ordenadas.length) return [];

  // Provento por ação na data com, para entrar no retorno do dia.
  const proventoDoDia = new Map();
  for (const tx of ordenadas) {
    if (tx.tipo !== 'provento') continue;
    const chave = `${tx.ticker}|${tx.dt}`;
    proventoDoDia.set(chave, (proventoDoDia.get(chave) || 0) + (Number(tx.preco) || 0));
  }

  const calendario = [...new Set(Object.values(series).flatMap((s) => s?.d || []))]
    .filter((d) => (!de || d >= de) && (!ate || d <= ate))
    .sort();
  if (calendario.length < 2) return [];

  const porTicker = new Map();
  for (const tx of ordenadas) {
    if (!porTicker.has(tx.ticker)) porTicker.set(tx.ticker, []);
    porTicker.get(tx.ticker).push(tx);
  }

  const saida = [];
  for (const [ticker, lancamentos] of porTicker) {
    const serie = series[ticker];
    if (!serie?.d?.length) continue;

    const preco = new Map(serie.d.map((d, i) => [d, serie.c[i]]));

    // Quantidade no fechamento de cada dia do calendário.
    const quantidade = new Map();
    let qtd = 0;
    let i = 0;
    const todas = [...lancamentos];
    for (const dia of calendario) {
      while (i < todas.length && todas[i].dt <= dia) {
        const tx = todas[i];
        const q = Number(tx.qtd) || 0;
        if (tx.tipo === 'compra' || tx.tipo === 'bonificacao') qtd += q;
        else if (tx.tipo === 'venda') qtd = Math.max(0, qtd - q);
        else if (tx.tipo === 'desdobramento' || tx.tipo === 'grupamento') qtd *= Number(tx.fator) || 1;
        i++;
      }
      quantidade.set(dia, qtd);
    }

    // Antes do início da janela a posição pode já existir: reconstitui.
    let anterior = 0;
    for (const tx of todas) {
      if (tx.dt >= calendario[0]) break;
      const q = Number(tx.qtd) || 0;
      if (tx.tipo === 'compra' || tx.tipo === 'bonificacao') anterior += q;
      else if (tx.tipo === 'venda') anterior = Math.max(0, anterior - q);
      else if (tx.tipo === 'desdobramento' || tx.tipo === 'grupamento') anterior *= Number(tx.fator) || 1;
    }

    let fator = 1;
    let dias = 0;
    let ultimoPreco = null;
    let tinha = anterior > POSICAO_MINIMA;

    for (const dia of calendario) {
      const p = preco.get(dia);
      if (p == null) continue;

      if (tinha && ultimoPreco > 0) {
        const dividendo = proventoDoDia.get(`${ticker}|${dia}`) || 0;
        fator *= (p + dividendo) / ultimoPreco;
        dias++;
      }

      ultimoPreco = p;
      tinha = (quantidade.get(dia) || 0) > POSICAO_MINIMA;
    }

    if (dias > 0) saida.push({ ticker, retorno: fator - 1, dias });
  }

  return saida.sort((a, b) => b.retorno - a.retorno);
}
