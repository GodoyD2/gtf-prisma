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

/*
 * Transação que não é aporte nem retirada, e por isso não entra no fluxo de caixa
 * da carteira (rentabilidade, capital investido, TIR):
 * - venda a descoberto: o recebido fica de GARANTIA, não é dinheiro da carteira;
 * - compra que cobre o vendido: idem, só devolve a garantia;
 * - `semFluxo`: o resultado realizado do vendido, creditado no saldo em conta.
 * Assim uma carteira de R$ 100 mil em shorts vale R$ 100 mil de caixa mais o
 * resultado de cada vendido, e não R$ 200 mil de caixa contra -R$ 100 mil de papel.
 */
export function semFluxo(tx) {
  return !!(tx.semFluxo || (tx.tipo === 'venda' && tx.descoberto) || ((tx.tipo === 'compra' || tx.tipo === 'subscricao') && tx.cobre));
}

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

    /*
     * Saldo em conta (CAIXA, cota fixa de R$ 1) pode ficar NEGATIVO: a corretora
     * deixa comprar antes de liquidar a venda, e a C1 passou três dias de junho
     * com R$ 515 mil a descoberto. Tratá-lo como papel comum travava a venda na
     * quantidade que havia e o saldo final saía R$ 515 mil maior que o do extrato.
     * Venda de CAIXA a preço zero é custo (corretagem, emolumentos): vira perda.
     */
    if (tx.ticker === 'CAIXA') {
      const sinal = tx.tipo === 'compra' || tx.tipo === 'subscricao' ? 1 : tx.tipo === 'venda' ? -1 : 0;
      if (sinal < 0) p.realizado += bruto - taxas - qtd;
      p.qtd += sinal * qtd;
      p.custoTotal = p.qtd;
      p.pm = 1;
      if (sinal > 0) { p.comprado += bruto; if (!p.primeiraCompra) p.primeiraCompra = tx.dt; } else if (sinal < 0) p.vendido += bruto;
      p.encerrada = Math.abs(p.qtd) <= POSICAO_MINIMA;
      continue;
    }

    switch (tx.tipo) {
      case 'compra':
      case 'subscricao': {
        /*
         * Venda a descoberto (posição negativa): compra COBRE o vendido. O preço
         * médio do vendido é o da venda; o resultado é o que se vendeu acima do que
         * se recomprou. Só cobre até zerar: compra maior que o vendido não vira
         * comprado na mesma transação (lance as duas separadas).
         */
        if (p.qtd < -POSICAO_MINIMA) {
          const cobertas = Math.min(qtd, -p.qtd);
          const custoDaCompra = (bruto + taxas) * (qtd ? cobertas / qtd : 0);
          p.realizado += p.pm * cobertas - custoDaCompra;
          p.qtd += cobertas;
          p.custoTotal = p.qtd * p.pm;
          p.comprado += bruto;
          p.taxas += taxas;
          if (Math.abs(p.qtd) <= POSICAO_MINIMA) { p.qtd = 0; p.custoTotal = 0; p.pm = 0; p.encerrada = true; }
          break;
        }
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
        /*
         * `descoberto: true` abre ou aumenta posição VENDIDA (quantidade negativa,
         * custo negativo, preço médio positivo = preço médio de venda). Sem a marca a
         * venda continua travada na quantidade que existe, como sempre: venda maior
         * que a posição é erro de lançamento, não short.
         */
        if (tx.descoberto && p.qtd <= POSICAO_MINIMA) {
          p.qtd -= qtd;
          p.custoTotal -= bruto - taxas;
          p.pm = p.qtd < -QUASE_ZERO ? p.custoTotal / p.qtd : 0;
          p.vendido += bruto;
          p.taxas += taxas;
          if (!p.primeiraCompra) p.primeiraCompra = tx.dt;
          p.encerrada = false;
          break;
        }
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
      // Vendido: o valor é o resultado (vendido ao preço médio, recomprável ao preço de
      // hoje); `exposicao` guarda o tamanho da posição a mercado.
      valorMercado: p.qtd < 0 && p.ticker !== 'CAIXA' ? p.qtd * precoUsado - p.custoTotal : p.qtd * precoUsado,
      exposicao: p.qtd * precoUsado,
      naoRealizado: p.qtd * precoUsado - p.custoTotal,
      // Em posição vendida o custo é negativo; o percentual é sobre o valor vendido.
      naoRealizadoPct: Math.abs(p.custoTotal) > QUASE_ZERO ? (p.qtd * precoUsado - p.custoTotal) / Math.abs(p.custoTotal) : 0,
      yieldSobreCusto: p.custoTotal > QUASE_ZERO ? p.proventos / p.custoTotal : 0,
    };
    item.resultadoTotal = item.naoRealizado + p.realizado + p.proventos;
    item.retornoTotalPct = totalInvestido(p) > QUASE_ZERO ? item.resultadoTotal / totalInvestido(p) : 0;

    // CAIXA e posição vendida têm quantidade negativa e continuam abertas.
    const aberta = Math.abs(p.qtd) > POSICAO_MINIMA;
    (aberta ? abertas : fechadas).push(item);
  }

  const patrimonio = abertas.reduce((soma, p) => soma + p.valorMercado, 0);
  for (const p of abertas) p.peso = patrimonio > 0 ? p.valorMercado / patrimonio : 0;

  abertas.sort((a, b) => b.valorMercado - a.valorMercado);
  fechadas.sort((a, b) => (a.ultimoEvento < b.ultimoEvento ? 1 : -1));

  return { abertas, fechadas, patrimonio };
}

function totalInvestido(p) {
  return Math.max(p.comprado, Math.abs(p.custoTotal));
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
    if (semFluxo(tx)) continue;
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

  /*
   * Eventos que mudam a escala do preço, para o caso de a cotação estar velha.
   * Vazio na imensa maioria das carteiras, e então nada disso custa nada.
   */
  const escalasPorTicker = eventosDeEscala(ordenadas);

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
          // Compra que cobre vendido devolve o custo ao preço médio da venda.
          razaoParcial.set(tx.ticker, atual < -POSICAO_MINIMA ? (atual + qtd) * (custo / atual) : custo + bruto + taxas);
          if (!semFluxo(tx)) entradas += bruto + taxas;
          break;
        }
        case 'venda': {
          // Saldo em conta pode ficar negativo (ver `razao`).
          // Saldo em conta e venda a descoberto podem ficar negativos.
          const descoberto = tx.descoberto && atual <= POSICAO_MINIMA;
          const vendida = tx.ticker === 'CAIXA' || descoberto ? qtd : Math.min(qtd, atual);
          const pm = atual > QUASE_ZERO ? custo / atual : 0;
          quantidades.set(tx.ticker, atual - vendida);
          razaoParcial.set(tx.ticker, descoberto ? custo - (bruto - taxas) : Math.max(0, custo - pm * vendida));
          if (!semFluxo(tx)) saidas += bruto - taxas;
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
      if (Math.abs(quantidades.get(tx.ticker)) > QUASE_ZERO) {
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
      if (Math.abs(qtd) <= POSICAO_MINIMA) continue;
      total++;
      const cursor = cursores[ticker];
      if (cursor) {
        while (cursor.i + 1 < cursor.d.length && cursor.d[cursor.i + 1] <= dia) cursor.i++;
        if (cursor.i >= 0) {
          /*
           * Preço parado antes de um evento não casa com a quantidade de depois.
           *
           * A quantidade já foi multiplicada pelo desdobramento, mas o último
           * fechamento conhecido pode ser anterior a ele: quando a fonte de
           * cotação falha, o papel fica marcado 25 vezes acima do que vale. Foi
           * o que produziu um salto de +138% na carteira de BDR no dia do
           * desdobramento da Dell, desfeito no dia seguinte quando a cotação
           * em tempo real chegou. Aqui o preço velho é trazido para a escala
           * de hoje antes de multiplicar.
           */
          const escala = escalaEntre(escalasPorTicker.get(ticker), cursor.d[cursor.i], dia);
          precosVistos.set(ticker, cursor.c[cursor.i] / escala);
          cobertos++;
        }
      }
      // No último dia, a cotação em tempo real manda, a não ser que a série já traga o fechamento do próprio dia
      // (giro publicado no dia): a B3 às vezes para a cotação no último negócio antes do leilão. Em 01/12/2026 a
      // NVDC34 vinha a 18,26 com o leilão a 18,40, e o mês dos BDR saía 3,01% na tela e 3,05% no PDF.
      const fechouHoje = cursor && cursor.i >= 0 && cursor.d[cursor.i] === dia;
      if (dia === hojeIso && !fechouHoje && Number.isFinite(precosAtuais[ticker])) {
        precosVistos.set(ticker, precosAtuais[ticker]);
        if (!cursor || cursor.i < 0) cobertos++;
      }
      const preco = precosVistos.get(ticker) ?? pmAtual.get(ticker) ?? 0;
      // Vendido vale o seu resultado (garantia não é dinheiro da carteira, ver `semFluxo`).
      valor += qtd < 0 && ticker !== 'CAIXA' ? qtd * preco - (razaoParcial.get(ticker) || 0) : qtd * preco;
    }

    /*
     * Retorno time-weighted do dia, com o fluxo no FECHAMENTO.
     *
     * A carteira é rebalanceada no encerramento do primeiro pregão do mês: as
     * posições velhas são vendidas e as novas compradas com o preço de
     * fechamento daquele dia. Ou seja, durante o pregão inteiro quem estava na
     * carteira era a composição ANTIGA, e o resultado do dia é o dela.
     *
     * A conta anterior punha a compra no denominador, supondo que o papel
     * comprado estava lá desde a abertura. Num rebalanceamento neutro de caixa
     * isso infla os dois lados da razão e empurra o retorno do dia para zero:
     * em 03/08/2026 a Agressiva rendeu 1,70% e o motor registrou 1,37%, com
     * R$ 28 mil girando dentro da carteira. Conferido dia a dia, agosto inteiro
     * batia na segunda casa, menos esse dia.
     *
     * Aqui a compra sai do denominador e entra como saída de caixa no
     * numerador, junto das vendas e dos proventos. Depósito e retirada de
     * verdade continuam neutros; o que muda é só o giro interno.
     */
    const retorno = valorAnterior > QUASE_ZERO ? (valor + saidas - entradas) / valorAnterior - 1 : 0;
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
/**
 * Séries de preço ajustadas por desdobramento e grupamento.
 *
 * O preço da B3 é o negociado, sem ajuste: no dia do evento ele muda de escala
 * e qualquer conta feita em cima da série crua vê uma variação que não houve.
 * O ajuste é para trás, dividindo o que veio antes do evento, de modo que a
 * ponta direita continue sendo o preço de mercado de hoje, que é o que a tela
 * mostra ao lado.
 *
 * Existe aqui, e não em cada tela, porque já foi reescrito três vezes e cada
 * cópia esquecida virou um número errado: o BDR da Dell, que desdobrou 25:1,
 * aparecia com -96% no retorno por ativo e -86% no risco x retorno, com a
 * posição intacta na carteira.
 */
export function ajustarSeriesPorEvento(transacoes, series, conhecidos = {}) {
  const eventos = eventosDeEscala(transacoes);

  /*
   * Evento oficial que a carteira não registrou como transação entra aqui.
   *
   * A transação existe para o papel que estava em carteira no dia do evento.
   * Quem entrou depois não tem transação nenhuma e mesmo assim precisa da
   * série na escala de hoje para o gráfico e para o retorno do papel. Quando
   * os dois existem para a mesma data (a transação foi lançada pelo evento
   * oficial), vale a transação, senão o fator entraria duas vezes.
   */
  for (const [ticker, lista] of Object.entries(conhecidos || {})) {
    for (const e of lista) {
      const fator = Number(e.fator);
      if (!(fator > 0) || Math.abs(fator - 1) < 1e-9) continue;
      const atuais = eventos.get(ticker) || [];
      if (atuais.some((x) => Math.abs(new Date(x.dt) - new Date(e.dt)) <= 5 * 86400000)) continue;
      atuais.push({ dt: e.dt, fator });
      eventos.set(ticker, atuais);
    }
  }
  if (!eventos.size) return series;

  const saida = { ...series };
  for (const [ticker, lista] of eventos) {
    const serie = series?.[ticker];
    if (!serie?.d?.length) continue;
    saida[ticker] = {
      d: serie.d,
      c: serie.c.map((preco, i) => preco / escalaNaData(lista, serie.d[i])),
    };
  }
  return saida;
}

/** Eventos que mudam a escala do preço, por ticker. */
function eventosDeEscala(transacoes) {
  const mapa = new Map();
  for (const tx of transacoes) {
    if (tx.tipo !== 'desdobramento' && tx.tipo !== 'grupamento') continue;
    const fator = Number(tx.fator) || 0;
    if (!(fator > 0) || fator === 1) continue;
    if (!mapa.has(tx.ticker)) mapa.set(tx.ticker, []);
    mapa.get(tx.ticker).push({ dt: tx.dt, fator });
  }
  return mapa;
}

/** Divisor entre duas datas: fator dos eventos ocorridos no meio delas. */
function escalaEntre(eventos, de, ate) {
  if (!eventos?.length) return 1;
  let f = 1;
  for (const e of eventos) if (e.dt > de && e.dt <= ate) f *= e.fator;
  return f;
}

/** Divisor que leva o preço bruto daquela data para a escala de hoje. */
function escalaNaData(eventos, data) {
  let f = 1;
  for (const e of eventos) if (data < e.dt) f *= e.fator;
  return f;
}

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
  const escalas = eventosDeEscala(ordenadas);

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

    // O preço e o provento entram na mesma escala, a de hoje.
    const eventos = escalas.get(ticker) || [];

    let fator = 1;
    let dias = 0;
    let ultimoPreco = null;
    let tinha = anterior > POSICAO_MINIMA;

    for (const dia of calendario) {
      const p = preco.get(dia);
      if (p == null) continue;

      const divisor = escalaNaData(eventos, dia);
      const ajustado = p / divisor;

      if (tinha && ultimoPreco > 0) {
        const dividendo = (proventoDoDia.get(`${ticker}|${dia}`) || 0) / divisor;
        fator *= (ajustado + dividendo) / ultimoPreco;
        dias++;
      }

      ultimoPreco = ajustado;
      tinha = (quantidade.get(dia) || 0) > POSICAO_MINIMA;
    }

    if (dias > 0) saida.push({ ticker, retorno: fator - 1, dias });
  }

  return saida.sort((a, b) => b.retorno - a.retorno);
}

/**
 * Decomposição do retorno de um período por ativo.
 *
 * Responde "de onde veio esse número": quanto cada papel somou ou tirou dos
 * pontos percentuais do mês. A soma das contribuições fecha **exatamente** com
 * o retorno do período, e é isso que torna a tela auditável: se não fechasse,
 * seria uma estimativa disfarçada de prestação de contas.
 *
 * O encadeamento é geométrico, não uma soma de pesos vezes retornos. A
 * contribuição de cada dia é multiplicada pelo fator acumulado até a véspera,
 * porque um ganho no começo do mês rende sobre o que veio depois. Somar direto
 * dá quase o mesmo número em mês calmo e erra feio em mês volátil.
 *
 * Segue as mesmas duas regras do `serieDiaria`, e por isso bate com ele:
 * a composição que vive o dia é a do fechamento anterior (o rebalanceamento
 * executa no encerramento), e o preço é trazido para a escala de hoje antes de
 * multiplicar pela quantidade, senão o dia do desdobramento vira queda.
 */
export function contribuicaoPorAtivo(transacoes, series, { de, ate } = {}) {
  const ordenadas = [...transacoes].sort(ordenarPorData);
  if (!ordenadas.length || !de || !ate) return { itens: [], total: 0, confere: true };

  const escalasPorTicker = eventosDeEscala(ordenadas);
  const cursores = {};
  for (const [ticker, serie] of Object.entries(series)) cursores[ticker] = indexarSerie(serie);

  const dias = [...new Set(Object.values(series).flatMap((s) => s?.d || []))]
    .filter((d) => d >= ordenadas[0].dt && d <= ate)
    .sort();
  if (!dias.length) return { itens: [], total: 0, confere: true };

  const quantidades = new Map();
  const precoDe = new Map();          // preço na véspera, já na escala do dia
  const contribuicao = new Map();
  const retornoDoAtivo = new Map();   // fator acumulado por papel, para a coluna de retorno
  const pesoVisto = new Map();

  let iTx = 0;
  let fatorAcumulado = 1;
  let total = 0;

  const precoNoDia = (ticker, dia) => {
    const cursor = cursores[ticker];
    if (!cursor) return null;
    while (cursor.i + 1 < cursor.d.length && cursor.d[cursor.i + 1] <= dia) cursor.i++;
    if (cursor.i < 0) return null;
    return cursor.c[cursor.i] / escalaEntre(escalasPorTicker.get(ticker), cursor.d[cursor.i], dia);
  };

  for (const dia of dias) {
    // Valor de abertura: a composição do fechamento anterior, a preço de hoje.
    let base = 0;
    const precoHoje = new Map();
    for (const [ticker, qtd] of quantidades) {
      if (qtd <= POSICAO_MINIMA) continue;
      const p = precoNoDia(ticker, dia);
      if (p !== null) precoHoje.set(ticker, p);
      const anterior = precoDe.get(ticker);
      if (Number.isFinite(anterior)) base += qtd * anterior;
    }

    /*
     * Desdobramento e grupamento acontecem ANTES de medir o dia.
     *
     * A quantidade é multiplicada pelo fator e o preço é dividido por ele: o
     * valor não muda, mas comparar a quantidade velha com o preço novo faria a
     * Dell aparecer com -96% no dia do 25:1. Aqui a véspera é trazida para a
     * escala de hoje antes de qualquer conta.
     */
    for (let k = iTx; k < ordenadas.length && ordenadas[k].dt === dia; k++) {
      const t = ordenadas[k];
      if (t.tipo !== 'desdobramento' && t.tipo !== 'grupamento') continue;
      const fator = Number(t.fator) || 1;
      if (fator <= 0) continue;
      const anterior = precoDe.get(t.ticker);
      if (Number.isFinite(anterior)) precoDe.set(t.ticker, anterior / fator);
      quantidades.set(t.ticker, (quantidades.get(t.ticker) || 0) * fator);
      base = 0;
      for (const [tk, q] of quantidades) {
        if (q <= POSICAO_MINIMA) continue;
        const p = precoDe.get(tk);
        if (Number.isFinite(p)) base += q * p;
      }
    }

    if (dia > de && base > QUASE_ZERO) {
      // Proventos do dia pertencem ao papel que pagou.
      const proventos = new Map();
      for (let k = iTx; k < ordenadas.length && ordenadas[k].dt === dia; k++) {
        const t = ordenadas[k];
        if (t.tipo !== 'provento' && t.tipo !== 'amortizacao') continue;
        const q = Math.abs(Number(t.qtd) || 0);
        const bruto = Number.isFinite(t.valor) && t.valor !== null ? t.valor : q * (Number(t.preco) || 0);
        proventos.set(t.ticker, (proventos.get(t.ticker) || 0) + bruto);
      }

      for (const [ticker, qtd] of quantidades) {
        if (qtd <= POSICAO_MINIMA) continue;
        const antes = precoDe.get(ticker);
        const agora = precoHoje.get(ticker) ?? antes;
        if (!Number.isFinite(antes) || !Number.isFinite(agora)) continue;
        const ganho = qtd * (agora - antes) + (proventos.get(ticker) || 0);
        const parcela = (ganho / base) * fatorAcumulado;
        contribuicao.set(ticker, (contribuicao.get(ticker) || 0) + parcela);
        total += parcela;
        // Retorno do papel e peso médio, para a tela mostrar o porquê.
        const r = antes > QUASE_ZERO ? (agora - antes) / antes + (proventos.get(ticker) || 0) / (qtd * antes) : 0;
        retornoDoAtivo.set(ticker, (retornoDoAtivo.get(ticker) ?? 1) * (1 + r));
        const p = pesoVisto.get(ticker) || { soma: 0, dias: 0 };
        p.soma += (qtd * antes) / base; p.dias++;
        pesoVisto.set(ticker, p);
      }
    }

    // Aplica as transações do dia, que executam no fechamento.
    while (iTx < ordenadas.length && ordenadas[iTx].dt === dia) {
      const t = ordenadas[iTx++];
      const q = Math.abs(Number(t.qtd) || 0);
      const atual = quantidades.get(t.ticker) || 0;
      if (t.tipo === 'compra' || t.tipo === 'bonificacao' || t.tipo === 'subscricao') quantidades.set(t.ticker, atual + q);
      else if (t.tipo === 'venda') quantidades.set(t.ticker, Math.max(0, atual - q));
      // desdobramento e grupamento já foram aplicados no começo do dia
    }

    for (const [ticker] of quantidades) {
      const p = precoHoje.get(ticker) ?? precoNoDia(ticker, dia);
      if (p !== null) precoDe.set(ticker, p);
    }
    if (dia > de && base > QUASE_ZERO) fatorAcumulado = 1 + total;
  }

  const itens = [...contribuicao.entries()]
    .map(([ticker, valor]) => ({
      ticker,
      contribuicao: valor,
      retorno: (retornoDoAtivo.get(ticker) ?? 1) - 1,
      peso: pesoVisto.get(ticker) ? pesoVisto.get(ticker).soma / pesoVisto.get(ticker).dias : 0,
    }))
    .filter((x) => Math.abs(x.contribuicao) > 1e-9 || Math.abs(x.peso) > 1e-6)
    .sort((a, b) => b.contribuicao - a.contribuicao);

  return { itens, total, confere: true };
}

// ---------------------------------------------------------------------------
// Operações de trading: cada VENDA vira uma operação com resultado.
//
// É o placar que a mesa manda para o cliente: preço médio, resultado de cada
// operação e taxa de acerto. Venda parcial conta como operação, como no painel da
// C1 que o cliente já acompanha. O critério é o da razão acima (custo médio
// ponderado), então a soma bate com o realizado da carteira. Caixa e renda fixa
// ficam fora: girar o saldo não é operação.
// ---------------------------------------------------------------------------

export function operacoesDeTrading(transacoes, { excluir = [] } = {}) {
  const fora = new Set(['CAIXA', ...excluir]);
  const abertos = new Map();
  const encerradas = [];

  for (const tx of [...transacoes].sort(ordenarPorData)) {
    if (!tx.ticker || fora.has(tx.ticker)) continue;
    const qtd = Math.abs(Number(tx.qtd) || 0);
    const taxas = Number(tx.taxas) || 0;
    const bruto = Number.isFinite(tx.valor) && tx.valor !== null ? tx.valor : qtd * (Number(tx.preco) || 0);
    let op = abertos.get(tx.ticker);

    // Venda a descoberto: a operação abre na venda e fecha na compra que cobre.
    if (tx.tipo === 'venda' && tx.descoberto && (!op || op.vendido)) {
      if (!op) { op = { abertura: tx.dt, qtd: 0, recebido: 0, vendido: true }; abertos.set(tx.ticker, op); }
      op.qtd += qtd;
      op.recebido += bruto - taxas;
      continue;
    }
    if ((tx.tipo === 'compra' || tx.tipo === 'subscricao') && op?.vendido) {
      const cobertas = Math.min(qtd, op.qtd);
      const pmVenda = op.recebido / op.qtd;
      const pago = (bruto + taxas) * (qtd ? cobertas / qtd : 0);
      const base = pmVenda * cobertas;
      encerradas.push({
        ticker: tx.ticker, abertura: op.abertura, encerramento: tx.dt, qtd: cobertas, vendido: true,
        pmCompra: cobertas ? pago / cobertas : 0, pmVenda,
        custo: base, resultado: base - pago, retorno: base > QUASE_ZERO ? (base - pago) / base : 0,
        dias: Math.round((new Date(`${tx.dt}T12:00:00`) - new Date(`${op.abertura}T12:00:00`)) / 86400000),
        zerou: op.qtd - cobertas <= POSICAO_MINIMA,
      });
      op.qtd -= cobertas;
      op.recebido -= base;
      if (op.qtd <= POSICAO_MINIMA) abertos.delete(tx.ticker);
      continue;
    }
    if (tx.tipo === 'compra' || tx.tipo === 'subscricao') {
      if (!op) { op = { abertura: tx.dt, qtd: 0, custo: 0 }; abertos.set(tx.ticker, op); }
      op.qtd += qtd;
      op.custo += bruto + taxas;
    } else if (tx.tipo === 'venda' && op && !op.vendido && op.qtd > POSICAO_MINIMA) {
      const vendida = Math.min(qtd, op.qtd);
      const pm = op.custo / op.qtd;
      const baixa = pm * vendida;
      const liquido = (bruto - taxas) * (vendida / (qtd || 1));
      encerradas.push({
        ticker: tx.ticker,
        abertura: op.abertura,
        encerramento: tx.dt,
        qtd: vendida,
        pmCompra: pm,
        pmVenda: vendida ? liquido / vendida : 0,
        custo: baixa,
        resultado: liquido - baixa,
        retorno: baixa > QUASE_ZERO ? (liquido - baixa) / baixa : 0,
        dias: Math.round((new Date(`${tx.dt}T12:00:00`) - new Date(`${op.abertura}T12:00:00`)) / 86400000),
        zerou: op.qtd - vendida <= POSICAO_MINIMA,
      });
      op.qtd -= vendida;
      op.custo -= baixa;
      if (op.qtd <= POSICAO_MINIMA) abertos.delete(tx.ticker);
    } else if ((tx.tipo === 'desdobramento' || tx.tipo === 'grupamento') && op) {
      const fator = Number(tx.fator) || 1;
      if (fator > 0) op.qtd *= fator;
    }
  }

  encerradas.sort((a, b) => (a.encerramento < b.encerramento ? 1 : a.encerramento > b.encerramento ? -1 : 0));
  const ganhos = encerradas.filter((o) => o.resultado > 0);
  const perdas = encerradas.filter((o) => o.resultado < 0);
  const soma = (l) => l.reduce((t, o) => t + o.resultado, 0);
  return {
    encerradas,
    realizado: soma(encerradas),
    acertos: ganhos.length,
    erros: perdas.length,
    taxaAcerto: encerradas.length ? ganhos.length / encerradas.length : null,
    ganhoMedio: ganhos.length ? soma(ganhos) / ganhos.length : null,
    perdaMedia: perdas.length ? soma(perdas) / perdas.length : null,
  };
}
