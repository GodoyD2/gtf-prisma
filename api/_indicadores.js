// Indicadores fundamentalistas, séries, scores e valuation do ativo: a camada
// de CÁLCULO da plataforma de ações.
//
// Módulo PURO de propósito: não lê arquivo, não busca rede, não importa dado.
// Recebe o que `consultarFundamentos`, `multiplosDoAtivo` e as bases de preço e
// de provento já entregam, e devolve números. É isso que deixa cada fórmula
// ser conferida em teste sintético, com a conta feita na mão, antes de rodar
// contra seiscentas empresas de verdade, onde erro de fórmula não aparece como
// erro: aparece como número plausível.
//
// As recusas são as MESMAS de `api/_multiplos.js`, e não uma versão parecida:
// financeira não tem EV, múltiplo de denominador negativo não existe, EBITDA
// só com a âncora da DVA, trimestre que sequestra os doze meses é declarado.
// Se as duas telas dissessem coisas diferentes sobre o mesmo P/L, nenhuma das
// duas valeria. O que não fecha vira `null` com o motivo em `motivos`; o que
// fecha mas distorce vai em `avisos`.
//
// Convenção de unidade: razão é fração (0,12 = 12%), múltiplo é vezes, valor
// é R$ na unidade (como a CVM publica), preço e provento são por papel cotado.

export const ALIQUOTA_ROIC = 0.34;
export const PRAZO_ITR_DIAS = 45;
export const PRAZO_DFP_DIAS = 90;

/*
 * Onde a definição daqui diverge da das plataformas que a mesa usa de
 * referência, e por quê. Vai para os critérios do universo, para a tela pôr no
 * rótulo em vez de o usuário descobrir a diferença comparando números.
 *
 * O caso maior é o EBIT. O do Fundamentus é lucro bruto menos despesas com
 * vendas e gerais e administrativas (reproduzido ao milhar nas 19 não
 * financeiras conferidas, em 12 e em 3 meses); o daqui é a conta 3.05 da CVM,
 * que também leva outras receitas e despesas operacionais, equivalência e
 * impairment. A Vale tem -R$ 6,0 bi de "outras" no 4T25, e o EV/EBITDA sai 7,1
 * aqui contra 4,2 lá; a Totvs lança P&D fora do EBIT deles (13,3 contra 8,1).
 * Nenhum dos dois está errado, e o daqui fica porque é a linha que a companhia
 * publica com esse nome; o deles vai ao lado, em `ebitOperacional12m`.
 */
export const DEFINICOES = {
  ebit: 'EBIT é a conta 3.05 da CVM (resultado antes do resultado financeiro e dos tributos), com outras receitas e despesas operacionais, equivalência patrimonial e impairment. Fundamentus e Status Invest usam lucro bruto menos despesas com vendas e gerais e administrativas, que vai ao lado como ebitOperacional12m; por isso EV/EBIT, P/EBIT, margem EBIT, EV/EBITDA e ROIC divergem dos deles.',
  ebitda: 'EBITDA = EBIT (conta 3.05) mais depreciação, amortização e exaustão da DVA, só com a DVA preenchida.',
  roic: `ROIC = EBIT (conta 3.05) × (1 - ${ALIQUOTA_ROIC * 100}%) / (ativo total - caixa - aplicações de curto prazo - fornecedores), alíquota nominal.`,
  bancos: 'Banco: demonstração consolidada em IFRS entregue à CVM. O RI do banco, o Fundamentus e o Status Invest usam a individual em BRGAAP, e lucro, patrimônio, P/L e P/VP divergem; a linha avisa quando o patrimônio consolidado passa de 1,1 vez o individual.',
  financeiras: 'Financeira (plano de banco ou seguradora, ou intermediário financeiro e seguradora pela B3): sem EV, EBIT, EBITDA, dívida líquida, liquidez corrente, PSR nem giro do ativo, porque a receita é margem financeira ou prêmio e o ativo é a carteira.',
  dy: 'Dividend yield: dividendos, JCP e rendimentos com data-com nos últimos 12 meses sobre o preço; restituição de capital fica fora e vai ao lado em dyComRestituicao.',
  lucro: 'Lucro dos controladores quando os quatro trimestres (ou o exercício) o têm e ele fecha a identidade da DRE; senão o consolidado, com aviso quando o minoritário passa de 5% do patrimônio.',
};

// ---------------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------------

const fin = Number.isFinite;
const positivo = (x) => fin(x) && x > 0;
const razao = (a, b) => (fin(a) && fin(b) && b !== 0 ? a / b : null);
const pad = (n) => String(n).padStart(2, '0');
const arred = (x, casas) => (fin(x) ? Number(x.toFixed(casas)) : null);
const porFim = (a, b) => (a.fim < b.fim ? -1 : a.fim > b.fim ? 1 : 0);
const ordenar = (lista) => [...(lista || [])].filter((p) => p && p.fim).sort(porFim);
const ano = (iso) => Number(String(iso).slice(0, 4));
const mesIndice = (iso) => ano(iso) * 12 + Number(iso.slice(5, 7)) - 1;
const dataBr = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function somarDias(iso, dias) {
  const t = Date.UTC(ano(iso), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) + dias * 864e5;
  return new Date(t).toISOString().slice(0, 10);
}

/*
 * Mês corrido, não 30 dias.
 *
 * "Um mês" em 31/03 é 28/02 (ou 29), não 01/03: a janela de calendário é o que
 * as plataformas e o cliente entendem por "no mês". O dia é preso ao último
 * dia do mês de destino para não pular para o mês seguinte.
 */
export function menosMeses(iso, meses) {
  let m = Number(iso.slice(5, 7)) - 1 - meses;
  const a = ano(iso) + Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  const ultimoDia = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return `${a}-${pad(m + 1)}-${pad(Math.min(Number(iso.slice(8, 10)), ultimoDia))}`;
}

/** Último índice com data <= alvo, ou -1. Busca binária: a série tem 1.700 pregões. */
function indiceAte(datas, alvo) {
  let baixo = 0;
  let alto = datas.length - 1;
  let resposta = -1;
  while (baixo <= alto) {
    const meio = (baixo + alto) >> 1;
    if (datas[meio] <= alvo) { resposta = meio; baixo = meio + 1; } else alto = meio - 1;
  }
  return resposta;
}

/*
 * Soma de doze meses é ESTRITA: falta um trimestre, falta a soma.
 *
 * `_multiplos.js` soma o que existir, e para o lucro isso quase nunca morde,
 * porque o 4T derivado só entra quando tem lucro. Mas aqui a soma também serve
 * para lucro bruto, custo e EBITDA, e o 4T derivado hoje não carrega lucro
 * bruto: a soma tolerante daria nove meses de lucro bruto sobre doze de
 * receita, e uma margem bruta 25% menor com cara de número certo.
 */
function somaEstrita(periodos, campo) {
  if (!periodos?.length) return null;
  let t = 0;
  for (const p of periodos) {
    const v = typeof campo === 'function' ? campo(p) : p?.[campo];
    if (!fin(v)) return null;
    t += v;
  }
  return t;
}

/** EBITDA de um período: a regra de `_multiplos.js`, com o sinal conferido em vez de escondido. */
export function ebitdaDe(p) {
  if (!p || !fin(p.ebit)) return null;
  // Sem a âncora, DVA vazia é indistinguível de empresa que não deprecia, e o
  // EBITDA sairia igual ao EBIT sem aviso nenhum.
  if (!fin(p.depreciacaoAmortizacao) || !p.valorAdicionado) return null;
  /*
   * Depreciação é negativa por construção (o coletor normaliza o sinal de cada
   * demonstração). Positiva aqui só sai de subtração errada (o 4T25 da Rumo
   * dava +481 mi), e o `Math.abs` de antes a somava ao EBIT como se fosse
   * depreciação. Com dado normalizado as duas regras dão o mesmo número, e
   * `_multiplos.js` continua batendo com esta.
   */
  if (p.depreciacaoAmortizacao > 0) return null;
  return p.ebit - p.depreciacaoAmortizacao;
}

/*
 * Um trimestre extraordinário sequestra o múltiplo dos doze meses.
 *
 * Mesma regra e mesmos cortes de `_multiplos.js` (acima de 60% ou abaixo de
 * -20% do total): a Klabin a 43 vezes lucro por um trimestre de câmbio, a
 * Usiminas a 48 vezes EBITDA por um impairment. A conta não muda; a tela diz.
 */
function trimestreDominante(quatro, campo) {
  if (!quatro || quatro.length !== 4) return null;
  const valores = quatro.map((p) => p[campo]);
  if (!valores.every(fin)) return null;
  const total = valores.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  let pior = null;
  for (let k = 0; k < 4; k++) {
    const fatia = valores[k] / total;
    if (fatia > 0.6 || fatia < -0.2) {
      if (!pior || Math.abs(fatia - 0.25) > Math.abs(pior.fatia - 0.25)) pior = { fim: quatro[k].fim, fatia };
    }
  }
  return pior;
}

const saoConsecutivos = (lista) => lista.every((p, k) => k === 0 || mesIndice(p.fim) - mesIndice(lista[k - 1].fim) === 3);

/*
 * A base é os DOZE MESES, e só cai no exercício quando não há quatro
 * trimestres seguidos OU quando o exercício é mais novo.
 *
 * Duas diferenças contra o `slice(-4)` de `_multiplos.js`, as duas para não
 * produzir número com cara de certo: (1) os quatro precisam ser SEGUIDOS,
 * senão uma empresa com um ITR faltando somaria cinco trimestres de calendário
 * em quatro parcelas; (2) se o 4T não pôde ser derivado, os quatro últimos
 * terminam em setembro enquanto a DFP de dezembro já existe, e o anual é que
 * é o dado mais recente.
 */
function escolherBase(anuais, trimestrais) {
  const ultimoAnual = anuais[anuais.length - 1] || null;
  const quatro = trimestrais.slice(-4);
  const doze = quatro.length === 4 && saoConsecutivos(quatro) ? quatro : null;
  if (doze && (!ultimoAnual || doze[3].fim >= ultimoAnual.fim)) {
    return { tipo: '12 meses', fim: doze[3].fim, periodos: doze };
  }
  if (ultimoAnual) return { tipo: 'último exercício', fim: ultimoAnual.fim, periodos: [ultimoAnual] };
  return null;
}

/** Balanço é foto: vale o mais recente. No empate vence o anual, que é o original (o 4T é cópia parcial). */
function balancoMaisRecente(anuais, trimestrais) {
  const a = anuais[anuais.length - 1] || null;
  const t = trimestrais[trimestrais.length - 1] || null;
  if (!a) return t;
  if (!t) return a;
  return t.fim > a.fim ? t : a;
}

/*
 * O lucro dos controladores só vale se fecha a identidade da DRE.
 *
 * Controladores + não controladores = consolidado, sempre. Medido na base de
 * 28/09/2026: 1.888 dos 7.783 períodos (254 empresas) NÃO fecham, quase
 * sempre porque a companhia deixou a linha "Atribuído a Sócios da Empresa
 * Controladora" em branco e ela chegou como zero (Tegma e Locaweb no
 * exercício de 2025), e às vezes com o sinal trocado (Americanas no 1T26:
 * +329 mi contra prejuízo de 329 mi). O 4T derivado herda o erro do anual, e a
 * Tegma saía a 212 vezes lucro em vez de 9. Tolerância de 0,5% ou R$ 10 mil,
 * que cobre o arredondamento em milhares da CVM e a subtração do 4T.
 */
function controladoresConfiavel(p) {
  if (!p || !fin(p.lucroControladores)) return false;
  if (!fin(p.lucroLiquido)) return true;
  const minoritarios = fin(p.lucroNaoControladores) ? p.lucroNaoControladores : 0;
  return Math.abs(p.lucroControladores + minoritarios - p.lucroLiquido) <= Math.max(0.005 * Math.abs(p.lucroLiquido), 1e4);
}

export const lucroDoAcionista = (p) => (controladoresConfiavel(p) ? p.lucroControladores : p.lucroLiquido);

/*
 * Lucro dos CONTROLADORES quando todos os períodos da base o têm, e confiável.
 *
 * O lucro consolidado inclui a fatia dos sócios minoritários das controladas,
 * que não pertence a quem compra a ação da controladora (na Energisa são
 * R$ 926 mi dos R$ 3,1 bi de 2025). Misturar os dois dentro da mesma soma de
 * doze meses seria pior do que usar o consolidado inteiro, então é tudo ou nada.
 */
function campoDoLucro(periodos) {
  return periodos?.length && periodos.every(controladoresConfiavel) ? 'lucroControladores' : 'lucroLiquido';
}

/** Patrimônio de quem tem a ação: o consolidado menos a participação dos não controladores. */
export function patrimonioDosControladores(b) {
  if (!b || !fin(b.patrimonioLiquido)) return null;
  return fin(b.naoControladores) ? b.patrimonioLiquido - b.naoControladores : b.patrimonioLiquido;
}

/*
 * Dívida é foto, e o bloco só existe se a empresa publica ao menos uma ponta
 * do endividamento: sem isso "dívida zero" seria invenção. Caixa ausente
 * conta como zero, como em `_multiplos.js`.
 */
export function dividaDe(b) {
  if (!b) return { bruta: null, caixa: null, liquida: null };
  const temBloco = fin(b.dividaCurto) || fin(b.dividaLongo);
  const bruta = temBloco ? (b.dividaCurto || 0) + (b.dividaLongo || 0) : null;
  const caixa = (fin(b.caixa) ? b.caixa : 0) + (fin(b.aplicacoesCurto) ? b.aplicacoesCurto : 0);
  return { bruta, caixa, liquida: temBloco ? bruta - caixa : null };
}

const ehFinanceiraPeloPlano = (p) => !!p && (p.plano || 'industrial') !== 'industrial';

/*
 * Crescimento composto sobre os ANUAIS (DFP), nunca sobre trimestre.
 *
 * Primeiro e último exercício dentro de cinco anos, com n = diferença de anos.
 * A base da CVM começa em 2021, então hoje o "CAGR 5" é de quatro anos, e os
 * anos usados voltam junto para a tela dizer de quando a quando. Exige três
 * anos de distância: com dois, um ano ruim no começo vira "crescimento" de 40%
 * ao ano. E exige as duas pontas positivas, porque taxa composta entre
 * prejuízo e lucro não é número.
 */
export function cagrAnual(anuais, campo) {
  const lista = ordenar(anuais);
  const valor = (p) => (typeof campo === 'function' ? campo(p) : p[campo]);
  const ultimo = [...lista].reverse().find((p) => fin(valor(p)));
  if (!ultimo) return { valor: null, motivo: 'sem exercício anual com o dado' };
  const anoFim = ano(ultimo.fim);
  const primeiro = lista.find((p) => ano(p.fim) >= anoFim - 5 && fin(valor(p)));
  const n = anoFim - ano(primeiro.fim);
  if (n < 3) return { valor: null, motivo: `menos de 3 anos entre exercícios (${n})` };
  const vi = valor(primeiro);
  const vf = valor(ultimo);
  if (!(vi > 0 && vf > 0)) return { valor: null, motivo: 'ponta negativa ou zero: taxa composta sem significado', de: ano(primeiro.fim), ate: anoFim };
  return { valor: (vf / vi) ** (1 / n) - 1, de: ano(primeiro.fim), ate: anoFim, n };
}

/*
 * Payout pela DVA do exercício: o que a companhia DECLAROU distribuir sobre o
 * que lucrou, na mesma demonstração. Proventos pagos no caixa (DFC) atrasam
 * um exercício e misturariam o dividendo de um ano com o lucro do outro.
 * O módulo é usado porque a DVA publica distribuição como positivo, mas há
 * quem escriture com sinal trocado, e dividendo negativo não existe.
 *
 * Mas DVA com JCP e dividendos zerados NÃO quer dizer que não distribuiu. A
 * Vale de 2025 lançou o lucro inteiro (R$ 13,8 bi) em "Lucros Retidos" e pagou
 * R$ 20,0 bi no ano, com R$ 7,62 por ação de data-com em 2025; Gerdau,
 * Metalúrgica Gerdau e Magazine Luiza fazem igual. Eram 29 das 162 empresas
 * lucrativas com DVA e provento, todas com payout 0%, que é o número errado
 * com cara de certo. Quando a DVA não abre a distribuição, a base passa a ser
 * a dos PROVENTOS: o que foi declarado por papel com data-com no exercício
 * sobre o lucro por papel do exercício (Σ provento × papéis / lucro), a mesma
 * régua do Status Invest. Os dois vão na escala de hoje (o provento ajustado
 * por evento, os papéis de hoje), e recompra ou emissão no meio do caminho
 * não entram. Em empresa com duas classes de preços diferentes, contar os
 * papéis pelo valor de mercado supõe que a outra classe rende o mesmo por real
 * investido, e isso sai marcado como `aproximado`. Sem base de proventos e com
 * dividendo pago no caixa, o payout fica nulo, nunca zero.
 */
function payoutDoExercicio(p, { proventos = null, acoesDoPapel = null, aproximado = false } = {}) {
  if (!p) return { valor: null, motivo: 'sem exercício anual' };
  const lucro = lucroDoAcionista(p);
  const dvaAbre = fin(p.dividendos) || fin(p.jcp);
  if (!dvaAbre && !Array.isArray(proventos)) return { valor: null, motivo: 'DVA sem dividendos e JCP' };
  if (!positivo(lucro)) return { valor: null, motivo: 'lucro do exercício negativo ou zero' };

  const dva = dvaAbre ? (Math.abs(p.dividendos || 0) + Math.abs(p.jcp || 0)) / lucro : null;
  // A janela é a do exercício, (fim - 12 meses, fim]: quem fecha em junho (Pettenati) não usa o ano civil.
  const porProventos = Array.isArray(proventos) && positivo(acoesDoPapel)
    ? (somaProventos(proventos, menosMeses(p.fim, 12), p.fim) * acoesDoPapel) / lucro
    : null;

  if (positivo(dva)) return { valor: dva, base: 'DVA', dva, proventos: porProventos };
  // Zero pelos proventos com dividendo saindo do caixa no mesmo ano é contradição, não 0%.
  const caixaPagou = fin(p.dividendosPagos) && p.dividendosPagos < 0;
  if (porProventos === 0 && caixaPagou) {
    return { valor: null, motivo: 'sem provento com data-com no exercício, mas o caixa mostra dividendo pago', dva };
  }
  if (fin(porProventos)) return { valor: porProventos, base: 'proventos', dva, proventos: porProventos, aproximado: aproximado || undefined };
  if (caixaPagou) return { valor: null, motivo: 'DVA não abre a distribuição e o caixa mostra dividendo pago', dva };
  return dvaAbre ? { valor: 0, base: 'DVA', dva, proventos: null } : { valor: null, motivo: 'DVA sem dividendos e JCP' };
}

/** Soma dos proventos por ação com data-com em (de, ate]. */
function somaProventos(proventos, de, ate) {
  let t = 0;
  for (const p of proventos || []) {
    if (!p || !fin(p.valor) || !p.dataCom) continue;
    if (p.dataCom > de && p.dataCom <= ate) t += p.valor;
  }
  return t;
}

/*
 * Provento na escala de hoje.
 *
 * O preço ajustado traz o passado para a escala de hoje multiplicando tudo até
 * a data-limite do evento pelo fator (desdobramento 2:1 = 0,5). Provento por
 * ação de antes do desdobramento precisa do MESMO fator, senão o DY daquele
 * mês sai o dobro. Aqui só se aplica a regra; se o Fundamentus já entrega o
 * valor ajustado, quem chama NÃO usa esta função (aplicar duas vezes é o
 * mesmo erro ao contrário). `ajustes` é o formato das fichas: [{ ate, fator }].
 */
export function proventosNaEscalaDeHoje(proventos, ajustes) {
  if (!ajustes?.length) return proventos || [];
  return (proventos || []).map((p) => {
    let fator = 1;
    for (const a of ajustes) if (p.dataCom <= a.ate && fin(a.fator)) fator *= a.fator;
    return fator === 1 ? p : { ...p, valor: p.valor * fator, fatorAplicado: fator };
  });
}

// ---------------------------------------------------------------------------
// Indicadores correntes
// ---------------------------------------------------------------------------

const CAMPOS = [
  'dy', 'pl', 'pvp', 'evEbitda', 'evEbit', 'pEbitda', 'pEbit', 'psr', 'pAtivo', 'pCapGiro', 'pAtivoCircLiq',
  'lpa', 'vpa', 'lpaPapel', 'vpaPapel', 'peg', 'ev',
  'dividaLiquida', 'divLiqPl', 'divBrutaPl', 'divLiqEbitda', 'divLiqEbit', 'plAtivos', 'passivosAtivos', 'liquidezCorrente',
  'margemBruta', 'margemEbitda', 'margemEbit', 'margemLiquida',
  'roe', 'roa', 'roic', 'giroAtivos',
  'cagrReceita5', 'cagrLucro5',
  'payout', 'proventos12m',
  'receita12m', 'ebitda12m', 'ebit12m', 'lucro12m', 'patrimonio', 'ativoTotal',
  // Lucro bruto menos despesas com vendas e G&A: o "EBIT" do Fundamentus, ao lado do nosso (ver `DEFINICOES`).
  'ebitOperacional12m',
];

/*
 * O que financeira não tem. O EBIT entra na lista junto com o EV: "resultado
 * antes do resultado financeiro" não existe onde o resultado financeiro é a
 * operação. No plano de banco a linha nem existe, mas a BR Partners escritura
 * pelo industrial e saía com EBIT de R$ 4,9 mi, P/EBIT de 320 vezes e margem
 * EBIT de 1,5%, que é o mesmo erro do EV/EBITDA de 174 vezes em outra coluna.
 */
const SO_INDUSTRIAL = [
  'ev', 'evEbitda', 'evEbit', 'pEbitda', 'pEbit', 'margemBruta', 'margemEbitda', 'margemEbit', 'liquidezCorrente',
  'dividaLiquida', 'divLiqPl', 'divBrutaPl', 'divLiqEbitda', 'divLiqEbit', 'pCapGiro', 'pAtivoCircLiq', 'roic', 'ebitda12m', 'ebit12m',
  'ebitOperacional12m',
];
/*
 * PSR e giro do ativo também não existem em financeira, e por outro motivo.
 *
 * A "receita" do banco é a margem financeira (o resultado bruto da
 * intermediação), que não é venda: o Itaú saía com PSR de 3,39 (VM de R$ 486,6
 * bi sobre R$ 143,7 bi de margem) no percentil 8 do mercado, e o BTG com 8,49 no
 * percentil 2, comparados com a receita de venda da indústria dentro do fator
 * valor. O Fundamentus mostra traço nas duas colunas para os cinco bancos. A
 * margem líquida fica (é a leitura que o banco tem, contra a margem financeira),
 * mas o universo não a põe na mesma régua da indústria (`scripts/universo.mjs`).
 */
const SO_NAO_FINANCEIRA = {
  psr: 'financeira: a receita é margem financeira ou prêmio, não venda, e o PSR não se compara com o da indústria',
  giroAtivos: 'financeira: o ativo é a carteira, e receita sobre ativo não mede giro de operação',
};
// Minoritário acima disso no PL muda o ROE quando o lucro cai no consolidado (ver o ROE abaixo).
const MINORITARIOS_RELEVANTES = 0.05;

/**
 * Indicadores correntes de uma empresa.
 *
 * @param {object} a
 * @param {object} a.fundamentos saída de `consultarFundamentos` (com ou sem os campos novos)
 * @param {object} a.mercado { valorDeMercado, acoes, financeira, preco, precoEm } de `multiplosDoAtivo`
 * @param {Array|null} a.proventos [{ dataCom, valor, tipo, pagamento }] por ação do papel cotado;
 *   `null` é "não sei" (DY nulo), `[]` é "não pagou" (DY zero)
 * @param {string} a.hoje 'YYYY-MM-DD' do último pregão, para as janelas de 12 meses
 */
export function indicadoresDaEmpresa({ fundamentos, mercado, proventos, hoje } = {}) {
  const valores = Object.fromEntries(CAMPOS.map((c) => [c, null]));
  const motivos = {};
  const avisos = [];
  const recusar = (campo, motivo) => { if (valores[campo] == null && !motivos[campo]) motivos[campo] = motivo; };
  const anotar = (campo, v, motivo) => { if (fin(v)) valores[campo] = v; else recusar(campo, motivo); };

  // Múltiplo de denominador negativo não é múltiplo: é número sem significado.
  const multiplo = (campo, num, den, nomeNum, nomeDen) => {
    if (!fin(num)) return recusar(campo, `sem ${nomeNum}`);
    if (!fin(den)) return recusar(campo, `sem ${nomeDen}`);
    if (den <= 0) return recusar(campo, `${nomeDen} negativo ou zero`);
    valores[campo] = num / den;
  };

  const anuais = ordenar(fundamentos?.anuais);
  const trimestrais = ordenar(fundamentos?.trimestrais);
  const temCvm = !!fundamentos?.encontrado || anuais.length > 0 || trimestrais.length > 0;
  const base = temCvm ? escolherBase(anuais, trimestrais) : null;
  const balanco = temCvm ? balancoMaisRecente(anuais, trimestrais) : null;
  const ultimoAnual = anuais[anuais.length - 1] || null;
  const plano = (balanco || ultimoAnual)?.plano || 'industrial';
  const financeira = !!mercado?.financeira || plano !== 'industrial';

  const vm = mercado?.valorDeMercado;
  const preco = mercado?.preco;
  const semVm = mercado?.motivoSemMercado || 'sem valor de mercado';
  const refHoje = hoje || mercado?.precoEm || null;

  /*
   * Duas contagens, porque LPA e VPA respondem a duas perguntas.
   *
   * `VM / preço` é a quantidade de papéis equivalentes ao cotado, e com ela
   * preço / LPA reproduz o P/L da empresa exatamente: é a base do Graham, do
   * preço justo e do P/L. Em unit (TAEE11 = 1 ON + 2 PN) é a de units, que é a
   * base em que as casas publicam o LPA e em que o provento da unit é pago;
   * dividir o lucro pelas 1,03 bi de ações e comparar com o preço da unit poria
   * o Graham da Taesa a um terço do certo.
   *
   * Mas em empresa de duas classes com preços diferentes o "LPA por papel
   * cotado" não é o LPA de ninguém. A CMIG4 saía com LPA de 1,36 (4,6 bi sobre
   * os 3,37 bi de "papéis" que o valor de mercado compra ao preço da PN)
   * quando o lucro por ação é 1,61, que é o do RI, do Status Invest e do
   * Fundamentus; o VPA, 8,66 contra 10,20. Então `lpa` e `vpa` são por ação
   * em circulação, que é o que se compara com o resto do mercado, e
   * `lpaPapel`/`vpaPapel` ficam para o preço justo, sempre por papel cotado.
   * Na unit os dois são o mesmo número (por unit, como o Fundamentus), e em
   * classe única também. Sem preço sobra a contagem da B3.
   */
  const acoesEmCirculacao = positivo(mercado?.acoes) ? mercado.acoes : null;
  const acoesDoPapel = positivo(vm) && positivo(preco) ? vm / preco : acoesEmCirculacao;
  const kAcoes = positivo(acoesDoPapel) && positivo(acoesEmCirculacao) ? acoesEmCirculacao / acoesDoPapel : null;
  /*
   * Unit é o TIPO do papel, não o tamanho de k.
   *
   * A regra era `k > 1,5`, e ela confundia duas classes de preços muito
   * diferentes com unit: a TFCO4 é PN (a Track&Field tem 877 mi de ON e 65 mi de
   * PN, e só a PN cota), k = 6,15, e o LPA saía 0,948 por "papel" com o aviso de
   * que o papel equivale a 6,15 ações, contra 0,154 por ação; a COCE5 e a AZEV3
   * igual. Quem sabe se o papel é unit é o COTAHIST (`tipo` do universo) ou o
   * caminho do valor de mercado ("unit de N ações"). Sem nenhum dos dois, fica a
   * regra antiga, que é o que havia.
   */
  const unitDeclarada = mercado?.tipo != null ? mercado.tipo === 'unit'
    : mercado?.metodoDoMercado ? /^unit\b/.test(mercado.metodoDoMercado) : null;
  const ehUnit = unitDeclarada != null ? unitDeclarada && fin(kAcoes) && kAcoes > 1.05 : fin(kAcoes) && kAcoes > 1.5;
  const duasClasses = fin(kAcoes) && !ehUnit && Math.abs(kAcoes - 1) > 0.05;
  const acoesDoLpa = ehUnit ? acoesDoPapel : acoesEmCirculacao ?? acoesDoPapel;
  const virgula = (x, casas) => arred(x, casas).toString().replace('.', ',');
  // Percentual com as casas fixas: "10,0% do PL", e não "10% do PL" ao lado de "40,6%".
  const fixo = (x, casas) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }).format(x);
  if (ehUnit) avisos.push(`LPA, VPA e proventos por papel cotado, que equivale a ${virgula(kAcoes, 2)} ações.`);
  if (mercado?.mercadoAproximado || mercado?.aproximado) {
    avisos.push('Valor de mercado aproximado: uma classe sem cotação entrou pela paridade com a outra.');
  }

  // ---- Proventos: não dependem da CVM, só de preço e data-com.
  if (!Array.isArray(proventos)) {
    recusar('proventos12m', 'sem base de proventos');
    recusar('dy', 'sem base de proventos');
  } else if (!refHoje) {
    recusar('proventos12m', 'sem data de referência');
    recusar('dy', 'sem data de referência');
  } else {
    // Janela (hoje - 12 meses, hoje]: provento anunciado com data-com futura
    // ainda não é do acionista de hoje e fica fora.
    valores.proventos12m = somaProventos(proventos, menosMeses(refHoje, 12), refHoje);
    multiplo('dy', valores.proventos12m, preco, 'proventos', 'cotação');
  }

  const componentes = {
    valorDeMercado: fin(vm) ? vm : null,
    preco: fin(preco) ? preco : null,
    precoEm: mercado?.precoEm || null,
    acoesDoPapel,
    acoesDoLpa,
    payout: null,
    financeira,
    plano,
    lucroBase: null,
    lucroLiquido12m: null,
    patrimonioTotal: null,
    dividaBruta: null,
    caixaTotal: null,
    capitalDeGiro: null,
    capitalDeGiroOperacional: null,
    imobilizado: null,
    propriedadesInvestimento: null,
    capitalInvestido: null,
    patrimonioIndividual: null,
    cagr: { receita: null, lucro: null },
    distorcoes: { lucro: null, ebit: null },
  };

  if (!base || !balanco) {
    const motivo = 'sem demonstrações na CVM';
    for (const c of CAMPOS) if (c !== 'dy' && c !== 'proventos12m') recusar(c, motivo);
    return { base: null, valores, motivos, avisos, componentes };
  }

  const periodos = base.periodos;
  if (base.tipo === 'último exercício') {
    avisos.push(`Sem quatro trimestres seguidos: indicadores sobre o exercício encerrado em ${dataBr(base.fim)}.`);
  }
  /*
   * Individual em PARTE da base não é "não publica consolidado". A TIM publica,
   * mas entregou o consolidado de 2024 e 2025 zerado; o coletor usou o
   * individual nesses períodos, e o de 2026 é consolidado. A frase tem de
   * dizer qual dos dois casos é.
   */
  const individuais = [...periodos, balanco].filter((p) => p.consolidado === false).length;
  if (individuais === periodos.length + 1) avisos.push('Demonstração individual: a companhia não publica consolidado.');
  else if (individuais) avisos.push('Parte da base é a demonstração individual: nesses períodos o consolidado não foi entregue ou veio zerado.');
  if (refHoje && mesIndice(refHoje) - mesIndice(base.fim) > 8) {
    avisos.push(`Último balanço de ${dataBr(base.fim)}: a companhia está atrasada ou deixou de publicar.`);
  }

  // ---- Bases de doze meses (ou do último exercício).
  const campoLucro = campoDoLucro(periodos);
  componentes.lucroBase = campoLucro;
  const lucro = somaEstrita(periodos, campoLucro);
  const lucroLiquido = somaEstrita(periodos, 'lucroLiquido');
  const receita = somaEstrita(periodos, 'receita');
  const ebit = somaEstrita(periodos, 'ebit');
  const ebitda = financeira ? null : somaEstrita(periodos, ebitdaDe);
  const lucroBruto = somaEstrita(periodos, 'lucroBruto');
  const ebitOperacional = financeira ? null : somaEstrita(periodos, 'ebitOperacional');
  componentes.lucroLiquido12m = lucroLiquido;

  anotar('lucro12m', lucro, 'lucro ausente em algum período da base');
  anotar('receita12m', receita, 'receita ausente em algum período da base');
  // Financeira: o EBIT fica fora junto com o EV, na lista de recusas abaixo.
  if (!financeira) anotar('ebit12m', ebit, 'EBIT ausente em algum período da base');
  if (!financeira) anotar('ebitda12m', ebitda, 'sem depreciação com a âncora da DVA');
  if (!financeira) anotar('ebitOperacional12m', ebitOperacional, 'sem lucro bruto, despesas com vendas ou G&A em algum período da base');

  if (base.tipo === '12 meses') {
    const dl = trimestreDominante(periodos, campoLucro);
    const de = financeira ? null : trimestreDominante(periodos, 'ebit');
    componentes.distorcoes = { lucro: dl, ebit: de };
    if (dl) avisos.push(`O trimestre de ${dataBr(dl.fim)} responde por ${Math.round(dl.fatia * 100)}% do lucro de 12 meses.`);
    if (de) avisos.push(`O trimestre de ${dataBr(de.fim)} responde por ${Math.round(de.fatia * 100)}% do EBIT de 12 meses.`);
  }

  // ---- Balanço (foto).
  const plc = patrimonioDosControladores(balanco);
  const plTotal = fin(balanco.patrimonioLiquido) ? balanco.patrimonioLiquido : null;
  const at = fin(balanco.ativoTotal) ? balanco.ativoTotal : null;
  const ac = balanco.ativoCirculante;
  const pc = balanco.passivoCirculante;
  const pnc = balanco.passivoNaoCirculante;
  const divida = dividaDe(balanco);
  componentes.patrimonioTotal = plTotal;
  componentes.dividaBruta = divida.bruta;
  componentes.caixaTotal = fin(balanco.caixa) || fin(balanco.aplicacoesCurto) ? divida.caixa : null;
  componentes.capitalDeGiro = fin(ac) && fin(pc) ? ac - pc : null;
  componentes.imobilizado = fin(balanco.imobilizado) ? balanco.imobilizado : null;
  componentes.propriedadesInvestimento = fin(balanco.propriedadesInvestimento) ? balanco.propriedadesInvestimento : null;
  anotar('patrimonio', plc, 'sem patrimônio líquido');
  anotar('ativoTotal', at, 'sem ativo total');
  if (fin(plc) && plc <= 0) avisos.push('Patrimônio líquido negativo: P/VP, VPA e ROE sem significado.');

  /*
   * Banco: a base é a consolidada em IFRS, e as referências de mercado usam outra.
   *
   * O Fundamentus e o Status Invest reproduzem a demonstração INDIVIDUAL do
   * banco, em BRGAAP (o padrão do Banco Central): no 2T26 o lucro de três meses
   * deles é o da DRE individual nos cinco bancos, ao milhar, e o lucro de doze
   * meses do Banco do Brasil pela individual dá os R$ 14,48 bi que eles mostram.
   * Aqui é a consolidada em IFRS que o banco entrega à CVM, que é a que o contrato
   * manda e a que fecha com o resto da plataforma: o BB fica com lucro de R$
   * 12,27 bi e P/L de 10,0 contra 8,5 lá, e o número está certo pela definição
   * dele. Falta só dizer. E quando o patrimônio consolidado passa de 1,1 vez o
   * individual, a diferença pesa no P/VP e no ROE e ganha frase própria: o
   * Santander tem R$ 127,3 bi contra R$ 98,7 bi (29%), e o P/VP sai 0,87 aqui
   * contra 1,13 pelo balanço do RI.
   */
  const pInd = fin(balanco.patrimonioIndividual) ? balanco.patrimonioIndividual : null;
  componentes.patrimonioIndividual = pInd;
  if (plano === 'financeiro') {
    avisos.push('Demonstração consolidada em IFRS, a que o banco entrega à CVM. O RI do banco, o Fundamentus e o Status Invest usam o balanço individual em BRGAAP, e lucro, patrimônio, P/L e P/VP divergem por isso.');
  }
  if (financeira && positivo(pInd) && positivo(plc) && plc / pInd > 1.1) {
    const pvpIndividual = positivo(vm) ? `: pelo individual, o P/VP seria ${fixo(vm / pInd, 2)}` : '';
    avisos.push(`Patrimônio consolidado em IFRS de R$ ${fixo(plc / 1e9, 1)} bi, ${fixo((plc / pInd - 1) * 100, 0)}% acima dos R$ ${fixo(pInd / 1e9, 1)} bi do balanço individual${pvpIndividual}.`);
  }

  // ---- Valuation.
  if (!positivo(vm)) {
    for (const c of ['pl', 'pvp', 'psr', 'pAtivo', 'pEbit', 'pEbitda', 'pCapGiro', 'pAtivoCircLiq', 'ev', 'evEbitda', 'evEbit', 'peg']) {
      if (!(financeira && (SO_INDUSTRIAL.includes(c) || c in SO_NAO_FINANCEIRA))) recusar(c, semVm);
    }
  }
  multiplo('pl', vm, lucro, 'valor de mercado', 'lucro de 12 meses');
  multiplo('pvp', vm, plc, 'valor de mercado', 'patrimônio líquido');
  if (financeira) for (const [c, motivo] of Object.entries(SO_NAO_FINANCEIRA)) recusar(c, motivo);
  else multiplo('psr', vm, receita, 'valor de mercado', 'receita');
  multiplo('pAtivo', vm, at, 'valor de mercado', 'ativo total');
  if (!financeira) multiplo('pEbit', vm, ebit, 'valor de mercado', 'EBIT');

  if (positivo(acoesDoPapel)) {
    anotar('lpaPapel', razao(lucro, acoesDoPapel), 'sem lucro de 12 meses');
    anotar('vpaPapel', razao(plc, acoesDoPapel), 'sem patrimônio líquido');
    anotar('lpa', razao(lucro, acoesDoLpa), 'sem lucro de 12 meses');
    anotar('vpa', razao(plc, acoesDoLpa), 'sem patrimônio líquido');
    if (duasClasses && fin(valores.lpa) && fin(valores.lpaPapel)) {
      avisos.push(`LPA e VPA por ação em circulação. Com duas classes de preços diferentes, o preço justo usa o LPA por papel cotado, de R$ ${fixo(valores.lpaPapel, 2)}.`);
    }
  } else {
    for (const c of ['lpa', 'vpa', 'lpaPapel', 'vpaPapel']) recusar(c, 'sem quantidade de ações');
  }

  if (financeira) {
    /*
     * Financeira não tem EV, e o plano de contas não basta para saber disso.
     * Aplicação financeira num banco é a carteira, não caixa sobrando; a BR
     * Partners, que escritura pelo plano industrial, saía com EV/EBITDA de
     * 174 vezes. Mesma lista de recusas de `_multiplos.js`, estendida a tudo
     * que depende de dívida líquida, circulante ou custo de produção.
     */
    const motivo = plano !== 'industrial'
      ? 'financeira: plano de contas sem dívida, circulante nem custo de produção'
      : 'financeira pela classificação da B3: aplicação é carteira, não caixa';
    const motivoEbit = 'financeira: o resultado financeiro é a operação, sem EBIT';
    for (const c of SO_INDUSTRIAL) recusar(c, /Ebit$|ebit12m/.test(c) ? motivoEbit : motivo);
  } else {
    if (fin(divida.liquida)) {
      valores.dividaLiquida = divida.liquida;
      if (positivo(vm)) valores.ev = vm + divida.liquida;
    } else {
      recusar('dividaLiquida', 'balanço sem linhas de empréstimos e financiamentos');
      recusar('ev', 'sem dívida líquida');
    }
    multiplo('evEbitda', valores.ev, ebitda, 'EV', 'EBITDA');
    multiplo('evEbit', valores.ev, ebit, 'EV', 'EBIT');
    multiplo('pEbitda', vm, ebitda, 'valor de mercado', 'EBITDA');
    multiplo('pCapGiro', vm, componentes.capitalDeGiro, 'valor de mercado', 'capital de giro');
    multiplo('pAtivoCircLiq', vm, fin(ac) && fin(pc) && fin(pnc) ? ac - pc - pnc : null, 'valor de mercado', 'ativo circulante líquido');

    // Dívida e patrimônio no MESMO perímetro consolidado: a dívida é do grupo
    // inteiro, então aqui vale o PL total, com não controladores.
    multiplo('divLiqPl', valores.dividaLiquida, plTotal, 'dívida líquida', 'patrimônio líquido');
    multiplo('divBrutaPl', divida.bruta, plTotal, 'dívida bruta', 'patrimônio líquido');
    multiplo('divLiqEbitda', valores.dividaLiquida, ebitda, 'dívida líquida', 'EBITDA');
    multiplo('divLiqEbit', valores.dividaLiquida, ebit, 'dívida líquida', 'EBIT');
    multiplo('liquidezCorrente', ac, pc, 'ativo circulante', 'passivo circulante');
    multiplo('margemBruta', lucroBruto, receita, 'lucro bruto', 'receita');
    multiplo('margemEbitda', ebitda, receita, 'EBITDA', 'receita');

    /*
     * ROIC = EBIT × (1 - 34%) / capital investido, com alíquota nominal
     * declarada (a efetiva varia com JCP, incentivo e prejuízo fiscal, e não
     * dá para tirar da DRE sem ruído). ROIC negativo com capital positivo é
     * retorno negativo de verdade e fica; capital negativo é que não tem leitura.
     *
     * O capital é medido pelo lado do ATIVO (ativo total menos caixa, aplicações
     * e fornecedores, a mesma base do Fundamentus), não por PL + dívida líquida.
     * Pelo lado do passivo, empresa que se financia com adiantamento de cliente
     * e prejuízo acumulado tem capital quase nulo: a CVC, com R$ 323 mi de PL e
     * R$ 207 mi de dívida líquida, saía com ROIC de 30,5% dando prejuízo, contra
     * 5,9% no Fundamentus.
     */
    const capitalInvestido = capitalPeloAtivo(balanco);
    componentes.capitalInvestido = capitalInvestido;
    multiplo('roic', fin(ebit) ? ebit * (1 - ALIQUOTA_ROIC) : null, capitalInvestido, 'EBIT', 'capital investido');

    /*
     * Capital de giro de Greenblatt: operacional, sem caixa e sem dívida de
     * curto prazo, que são decisão de financiamento e não de operação. Negativo
     * vira zero, senão a varejista financiada por fornecedor sai com capital
     * empregado minúsculo e retorno de milhares por cento.
     */
    if (fin(ac) && fin(pc)) {
      const cg = (ac - divida.caixa) - (pc - (fin(balanco.dividaCurto) ? balanco.dividaCurto : 0));
      componentes.capitalDeGiroOperacional = Math.max(0, cg);
    }
  }

  multiplo('plAtivos', plTotal, at, 'patrimônio líquido', 'ativo total');
  // Passivo = ativo - PL é identidade contábil, não estimativa; vale para
  // banco, cujo plano não separa circulante de não circulante.
  const passivo = fin(pc) && fin(pnc) ? pc + pnc : fin(at) && fin(plTotal) ? at - plTotal : null;
  multiplo('passivosAtivos', passivo, at, 'passivo', 'ativo total');

  // Margens sobre a MESMA base. A líquida usa o lucro consolidado, como a
  // `margemLiquida` que `_fundamentos.js` já publica por período.
  if (!financeira) multiplo('margemEbit', ebit, receita, 'EBIT', 'receita');
  multiplo('margemLiquida', lucroLiquido, receita, 'lucro', 'receita');

  /*
   * ROE no MESMO perímetro do lucro.
   *
   * Quando o lucro dos controladores não fecha nos quatro trimestres, o
   * contrato manda usar o consolidado, e dividi-lo pelo patrimônio só dos
   * controladores é lucro do grupo inteiro sobre o capital de uma parte dele:
   * na Klabin, com minoritários em 40,6% do PL, o ROE saía 5,65% contra 3,36%
   * no mesmo perímetro. Com minoritário relevante (acima de 5% do PL), o ROE
   * passa a ser consolidado sobre consolidado. O P/L não tem conserto sem o
   * dado (o valor de mercado é só do controlador), e sai com aviso.
   */
  const pesoMinoritario = fin(balanco.naoControladores) && positivo(plTotal) ? balanco.naoControladores / plTotal : null;
  const perimetroMisturado = campoLucro === 'lucroLiquido' && fin(pesoMinoritario) && pesoMinoritario > MINORITARIOS_RELEVANTES;
  componentes.perimetroDoRoe = perimetroMisturado ? 'consolidado' : 'controladores';
  if (perimetroMisturado) {
    multiplo('roe', lucro, plTotal, 'lucro de 12 meses', 'patrimônio líquido');
    const onde = base.tipo === '12 meses' ? 'nos quatro trimestres' : 'no exercício';
    avisos.push(`Lucro consolidado: a companhia não fechou o lucro dos controladores ${onde}; P/L e LPA incluem a parte dos minoritários (${fixo(pesoMinoritario * 100, 1)}% do PL), e o ROE é sobre o PL consolidado.`);
  } else {
    multiplo('roe', lucro, plc, 'lucro de 12 meses', 'patrimônio líquido');
  }
  multiplo('roa', lucro, at, 'lucro de 12 meses', 'ativo total');
  /*
   * Giro só com receita. BB Seguridade, Bradespar e Caixa Seguridade não têm
   * receita de venda (o resultado é equivalência) e saíam com giro 0,00, onde
   * o Fundamentus mostra traço. O coletor já anula a receita zerada; aqui é a
   * mesma recusa para qualquer receita que não seja positiva.
   */
  // Em financeira o giro já saiu recusado, com o motivo dela (ver `SO_NAO_FINANCEIRA`).
  if (!financeira) {
    if (fin(receita) && receita <= 0) recusar('giroAtivos', 'receita zerada ou negativa: linha não aberta (holding ou seguradora cujo resultado vem de equivalência)');
    else multiplo('giroAtivos', receita, at, 'receita', 'ativo total');
  }

  // ---- Crescimento (anuais).
  const cr = cagrAnual(anuais, 'receita');
  // As duas pontas no MESMO campo: controladores numa e consolidado na outra
  // inventaria crescimento. As pontas são as do consolidado, e só trocam para
  // controladores se os dois exercícios o têm e ele fecha a identidade.
  const cagrConsolidado = cagrAnual(anuais, 'lucroLiquido');
  const pontas = cagrConsolidado.de != null
    ? [anuais.find((p) => ano(p.fim) === cagrConsolidado.de), anuais.find((p) => ano(p.fim) === cagrConsolidado.ate)]
    : null;
  const cl = pontas && pontas.every(controladoresConfiavel) ? cagrAnual(pontas, 'lucroControladores') : cagrConsolidado;
  componentes.cagr = {
    receita: cr.valor != null ? { de: cr.de, ate: cr.ate, n: cr.n } : null,
    lucro: cl.valor != null ? { de: cl.de, ate: cl.ate, n: cl.n } : null,
  };
  anotar('cagrReceita5', cr.valor, cr.motivo);
  anotar('cagrLucro5', cl.valor, cl.motivo);

  // PEG só com os dois positivos: P/L sobre crescimento negativo inverte a leitura.
  if (positivo(valores.pl) && positivo(valores.cagrLucro5)) valores.peg = valores.pl / (valores.cagrLucro5 * 100);
  else recusar('peg', !positivo(valores.pl) ? 'sem P/L' : 'crescimento do lucro negativo ou ausente');

  const pay = payoutDoExercicio(ultimoAnual, { proventos, acoesDoPapel, aproximado: duasClasses });
  anotar('payout', pay.valor, pay.motivo);
  componentes.payout = fin(pay.valor) || fin(pay.dva)
    ? { base: pay.base || null, dva: pay.dva ?? null, proventos: pay.proventos ?? null, aproximado: !!pay.aproximado, exercicio: ano(ultimoAnual.fim) }
    : null;
  if (pay.base === 'proventos' && positivo(pay.valor)) {
    avisos.push(`Payout pelos proventos com data-com em ${ano(ultimoAnual.fim)}: a DVA do exercício não abre dividendos nem JCP.`);
  }
  /*
   * A DVA registra o que foi declarado SOBRE o lucro do exercício; dividendo
   * de reserva, ou declarado depois do balanço, fica fora dela. Em dezembro de
   * 2025 muita companhia declarou de reserva antes da tributação de dividendos
   * (a WEG, R$ 1,24 por ação em três parcelas até 2028): a DVA dá 60% e os
   * proventos do ano, 161%. As duas contas estão certas e medem coisas
   * diferentes; quando uma passa do dobro da outra, a tela diz.
   */
  if (pay.base === 'DVA' && fin(pay.proventos) && pay.proventos > 2 * pay.valor && pay.proventos - pay.valor > 0.25) {
    avisos.push(`Payout de ${fixo(pay.valor * 100, 0)}% pela DVA de ${ano(ultimoAnual.fim)}, contra ${fixo(pay.proventos * 100, 0)}% pelos proventos com data-com no ano: parte da distribuição saiu de reserva ou foi declarada fora do resultado do exercício.`);
  }

  return { base: { tipo: base.tipo, fim: base.fim }, valores, motivos, avisos, componentes };
}

// ---------------------------------------------------------------------------
// Histórico de indicadores por período
// ---------------------------------------------------------------------------

/*
 * Cada linha é a demonstração do período mais os indicadores do período.
 *
 * Trimestre não tem ROE, ROA nem ROIC: lucro de três meses contra patrimônio
 * de um instante, ao lado do número anual, engana (já era a regra do 4T em
 * `_fundamentos.js`). Payout também não, porque a DVA do trimestre registra a
 * declaração quando ela acontece e o trimestre do dividendo anual sai com
 * payout de 300%. Dívida sobre EBITDA no trimestre usa o EBITDA dos QUATRO
 * trimestres até ali, senão a série trimestral sairia quatro vezes a anual.
 */
export function historicoDeIndicadores(fundamentos, { financeira = false, proventos = null, acoesDoPapel = null } = {}) {
  const anuais = ordenar(fundamentos?.anuais);
  const trimestrais = ordenar(fundamentos?.trimestrais);

  const linha = (p, { anual, ebitdaDoze }) => {
    // `vaos` é controle interno da isolação de trimestre, não é dado.
    const demo = { ...p };
    delete demo.vaos;
    /*
     * Financeira não tem EBITDA, dívida bruta, capital de giro nem margem
     * EBIT, e a regra vale para o histórico como vale para o corrente. A BR
     * Partners, que escritura pelo plano industrial, saía no histórico com
     * EBITDA de R$ 31,9 mi e "dívida bruta" de R$ 16,1 bi, que é captação; a
     * Porto Seguro com EBITDA de R$ 3,5 bi. A linha publicada (`ebit`) fica
     * na demonstração, como a companhia escreveu.
     */
    const fin_ = financeira || ehFinanceiraPeloPlano(p);
    const ebitda = fin_ ? null : (fin(p.ebitda) ? p.ebitda : ebitdaDe(p));
    const divida = dividaDe(p);
    const dividaLiquida = fin_ ? null : divida.liquida;
    const plc = patrimonioDosControladores(p);
    const lucro = lucroDoAcionista(p);
    // O mesmo perímetro do ROE corrente: lucro consolidado com minoritário relevante vai contra o PL consolidado.
    const pesoMinoritario = fin(p.naoControladores) && positivo(p.patrimonioLiquido) ? p.naoControladores / p.patrimonioLiquido : null;
    const plDoRoe = !controladoresConfiavel(p) && fin(pesoMinoritario) && pesoMinoritario > MINORITARIOS_RELEVANTES ? p.patrimonioLiquido : plc;
    const receitaOk = positivo(p.receita) ? p.receita : null;
    const capitalInvestido = capitalPeloAtivo(p);
    const soPositivo = (num, den) => (fin(num) && positivo(den) ? num / den : null);
    const ebitdaRef = anual ? ebitda : ebitdaDoze;
    return {
      ...demo,
      ebitda,
      dividaBruta: fin_ ? null : (fin(p.dividaBruta) ? p.dividaBruta : divida.bruta),
      dividaLiquida: fin_ ? null : (fin(p.dividaLiquida) ? p.dividaLiquida : divida.liquida),
      capitalDeGiro: fin_ ? null : fin(p.capitalDeGiro) ? p.capitalDeGiro
        : fin(p.ativoCirculante) && fin(p.passivoCirculante) ? p.ativoCirculante - p.passivoCirculante : null,
      fcf: fin(p.fcf) ? p.fcf : fin(p.caixaOperacional) && fin(p.capex) ? p.caixaOperacional + p.capex : null,
      margemBruta: fin_ ? null : soPositivo(p.lucroBruto, receitaOk),
      margemEbitda: fin_ ? null : soPositivo(ebitda, receitaOk),
      margemEbit: fin_ ? null : soPositivo(p.ebit, receitaOk),
      margemLiquida: soPositivo(p.lucroLiquido, receitaOk),
      roe: anual ? soPositivo(lucro, plDoRoe) : null,
      roa: anual ? soPositivo(lucro, p.ativoTotal) : null,
      roic: anual && !fin_ && fin(p.ebit) ? soPositivo(p.ebit * (1 - ALIQUOTA_ROIC), capitalInvestido) : null,
      divLiqEbitda: fin_ ? null : soPositivo(dividaLiquida, ebitdaRef),
      divLiqPl: fin_ ? null : soPositivo(dividaLiquida, p.patrimonioLiquido),
      liquidezCorrente: fin_ ? null : soPositivo(p.ativoCirculante, p.passivoCirculante),
      payout: anual ? payoutDoExercicio(p, { proventos, acoesDoPapel }).valor : null,
    };
  };

  const anual = anuais.map((p) => linha(p, { anual: true }));
  const trimestral = trimestrais.map((p, k) => {
    const quatro = k >= 3 ? trimestrais.slice(k - 3, k + 1) : null;
    const ebitdaDoze = quatro && saoConsecutivos(quatro) ? somaEstrita(quatro, ebitdaDe) : null;
    return linha(p, { anual: false, ebitdaDoze });
  });
  return { anual, trimestral };
}

// ---------------------------------------------------------------------------
// Estatística
// ---------------------------------------------------------------------------

/*
 * Posto médio: empate divide o posto, e o menor valor do grupo fica em 0 e o
 * maior em 100. Sem a média, dez empresas com DY zero receberiam dez
 * percentis diferentes pela ordem em que apareceram no arquivo.
 */
function percentilDe(valor, lista) {
  const v = lista.filter(fin);
  if (!fin(valor) || !v.length) return null;
  if (v.length === 1) return 50;
  let menores = 0;
  let iguais = 0;
  for (const x of v) { if (x < valor) menores++; else if (x === valor) iguais++; }
  const posto = menores + Math.max(0, iguais - 1) / 2;
  return Math.min(100, Math.max(0, (posto / (v.length - 1)) * 100));
}

function medianaDe(v) {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/*
 * Média de MÚLTIPLO é harmônica, e o desvio é medido no rendimento.
 *
 * P/L é preço sobre lucro, e lucro perto de zero leva o múltiplo a milhares
 * sem que o preço tenha mudado: a Minerva teve um mês a 4.376 vezes, e a média
 * simples de cinco anos dava 606,9 vezes (a mediana é 21,3). Daí saía um
 * "preço justo histórico" de R$ 280,84 para um papel a R$ 4,09, e a frase
 * "P/L de 8,8x, abaixo da média de 606,9x" no raio-X; eram 25 das 184 empresas
 * com a média acima do dobro da mediana. A média harmônica é o inverso da
 * média do rendimento (lucro sobre preço), que é a grandeza que se soma sem
 * explodir: o mês de lucro quase zero entra com rendimento quase zero, em vez
 * de dominar a conta. É a forma usual de fazer média de P/L, e com ela
 * nenhuma das 184 fica acima do dobro da mediana. O desvio sai pelo mesmo
 * caminho: o do rendimento, levado ao múltiplo pela derivada (desvio do
 * rendimento × média²), e a banda exata de ±1 desvio no rendimento vai em
 * `banda`, porque no múltiplo ela não é simétrica. Valor não positivo (EV
 * negativo) fica fora da média e dentro do percentil. DY é rendimento por
 * natureza e fica com a média simples.
 */
export function estatisticas(serie, { harmonica = false } = {}) {
  const v = serie.filter(fin);
  const atual = fin(serie[serie.length - 1]) ? serie[serie.length - 1] : null;
  const vazio = { media: null, desvio: null, mediana: null, banda: null, atual, percentil: null, n: 0, tipoMedia: harmonica ? 'harmonica' : 'aritmetica' };
  if (!v.length) return vazio;
  // Desvio amostral (n - 1): a série é uma amostra da história, não a população.
  const desvioDe = (x, m) => (x.length > 1 ? Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1)) : null);
  let media = null;
  let desvio = null;
  let banda = null;
  if (harmonica) {
    const rend = v.filter((x) => x > 0).map((x) => 1 / x);
    if (rend.length) {
      const mr = rend.reduce((a, b) => a + b, 0) / rend.length;
      const dr = desvioDe(rend, mr);
      media = 1 / mr;
      desvio = fin(dr) ? dr * media * media : null;
      banda = fin(dr) ? { inferior: arred(1 / (mr + dr), 4), superior: mr - dr > 0 ? arred(1 / (mr - dr), 4) : null } : null;
    }
  } else {
    media = v.reduce((a, b) => a + b, 0) / v.length;
    desvio = desvioDe(v, media);
    banda = fin(desvio) ? { inferior: arred(media - desvio, 6), superior: arred(media + desvio, 6) } : null;
  }
  return {
    media: arred(media, 4),
    desvio: arred(desvio, 4),
    mediana: arred(medianaDe(v), 4),
    banda,
    atual: arred(atual, 4),
    percentil: arred(percentilDe(atual, v), 1),
    n: v.length,
    tipoMedia: harmonica ? 'harmonica' : 'aritmetica',
  };
}

/**
 * Percentil de cada empresa dentro de um grupo (setor, mercado), 0 a 100.
 * `null`, `NaN` e ausente ficam fora do ranking e do resultado. Com
 * `menorEhMelhor`, a escala é invertida: 100 é sempre o melhor do grupo.
 */
export function percentis(valorPorEmpresa, { menorEhMelhor = false } = {}) {
  const itens = Object.entries(valorPorEmpresa || {}).filter(([, v]) => fin(v)).sort((a, b) => a[1] - b[1]);
  const n = itens.length;
  const saida = {};
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && itens[j + 1][1] === itens[i][1]) j++;
    const p = n === 1 ? 50 : (((i + j) / 2) / (n - 1)) * 100;
    for (let k = i; k <= j; k++) saida[itens[k][0]] = arred(menorEhMelhor ? 100 - p : p, 1);
    i = j + 1;
  }
  return saida;
}

// ---------------------------------------------------------------------------
// Múltiplos no tempo
// ---------------------------------------------------------------------------

const IDADE_MAXIMA_BASE_MESES = 6;

export const PREMISSA_MULTIPLOS_NO_TEMPO =
  'Valor de mercado no passado = valor de hoje × preço ajustado por evento na data / preço ajustado de hoje × ações na data / ações de hoje. ' +
  'A quantidade de ações de cada mês é a da CVM (composição do capital do ITR e da DFP, sem a tesouraria, de 2020 em diante; antes, o capital do formulário de referência), ' +
  'na escala de hoje: desdobramento e bonificação entram pelo preço ajustado, e emissão, recompra e fusão, pela quantidade. ' +
  'A de hoje é a da B3, a mesma do valor de mercado de hoje; empresa sem contagem na CVM fica com a quantidade de hoje no passado inteiro. ' +
  'Lucro, EBITDA, patrimônio e dívida de cada mês passado usam só demonstrações já publicáveis naquela data ' +
  `(fim do trimestre + ${PRAZO_ITR_DIAS} dias para ITR, fim do exercício + ${PRAZO_DFP_DIAS} dias para DFP, os prazos da CVM), ` +
  'e o ponto de hoje usa todas as já entregues, como os indicadores de hoje; ' +
  `mês cuja última demonstração publicável tem mais de ${IDADE_MAXIMA_BASE_MESES} meses fica sem múltiplo. ` +
  'Proventos por ação na escala do preço ajustado. ' +
  'O P/L de cada mês usa o lucro dos controladores quando toda a janela o tem, senão o consolidado; a base de cada ponto vai em basePl, ' +
  'e média, desvio e percentil do P/L usam só os pontos na mesma base do último. ' +
  'A média de P/L, P/VP e EV/EBITDA é harmônica (o inverso da média do lucro sobre o preço), para um mês de lucro ' +
  'perto de zero não dominar a conta; o desvio e a banda de ±1 desvio são medidos no rendimento. A média do DY é simples.';

const fimDoMes = (iso) => new Date(Date.UTC(ano(iso), Number(iso.slice(5, 7)), 0)).toISOString().slice(0, 10);

/**
 * Ações no mês da data contra as de hoje, pela série de `scripts/_acoes-no-tempo.mjs`
 * ([[data, ações na data / ações de hoje], ...], degrau): o último degrau até o FIM do mês da data
 * (a composição do capital de 31/12 vale para o último pregão do ano, que cai em 30/12) e, antes do
 * primeiro degrau, o primeiro. Sem série, 1: a quantidade de hoje.
 *
 * É a régua única das três contas de valor de mercado do passado: `multiplosNoTempo` (cartão de 5 anos,
 * Valuation e o histórico longo) e `historicoDeFimDeExercicio` (Sistema de valor, api/_valor.js).
 */
export function razaoDeAcoes(serie, data) {
  if (!Array.isArray(serie) || !serie.length || !data) return 1;
  const ate = fimDoMes(data);
  let r = serie[0][1];
  for (const [dt, v] of serie) { if (dt <= ate) r = v; else break; }
  return positivo(r) ? r : 1;
}

/**
 * Múltiplos mensais, para a banda "caro ou barato contra a própria história".
 *
 * Cada ponto é o último pregão do mês, e o último ponto é o pregão de
 * referência (mês corrente parcial), para o `atual` bater com o indicador de
 * hoje. Nos meses passados, o prazo de publicação da CVM entra no lugar da data
 * real de entrega porque a base não guarda a data de entrega: é conservador
 * para quem entrega antes (a maioria) e evita que o múltiplo de julho enxergue
 * o balanço de junho, que ninguém tinha em julho. O ponto de hoje usa toda
 * demonstração que já está na base, porque ela já foi entregue (ver o laço).
 *
 * `acoes` é a quantidade de ações no tempo (`razaoDeAcoes`). Sem ela, valia a quantidade de hoje no
 * passado inteiro, e a Cosan saía a 20,5 vezes lucro na média de 5 anos com 0,47 vez as ações de hoje
 * até 2025 (9,7 com a quantidade da época); a Odontoprev, a 61,6 com o valor de mercado da Bradesco
 * Saúde sobre o lucro da empresa antiga (13,7).
 */
export function multiplosNoTempo({ fundamentos, mercadoHoje, precoAjustado, proventos, anos = 5, comDistorcao = false, acoes = null, comBases = false } = {}) {
  const d = precoAjustado?.d || [];
  const c = precoAjustado?.c || [];
  const serieDeAcoes = Array.isArray(acoes) && acoes.length ? acoes : null;
  const saida = { datas: [], pl: [], pvp: [], evEbitda: [], dy: [], basePl: [], estatisticas: null, premissa: PREMISSA_MULTIPLOS_NO_TEMPO, acoes: serieDeAcoes };
  /*
   * `comDistorcao`: em cada mês, o trimestre que sequestra o lucro de 12 meses do P/L ([fim, fatia],
   * a regra de `trimestreDominante`), para o gráfico avisar no trecho. Só o histórico longo
   * (scripts/historico-balancos.mjs) pede; a ficha fica como era.
   */
  if (comDistorcao) saida.distorcaoPl = [];
  /*
   * `comBases` (18/11/2026, P/L do Ibovespa no tempo, scripts/ibov-historico.mjs): devolve também, mês a
   * mês, o valor de mercado (`vm`) e o lucro de 12 meses da base do P/L (`lucro`), inclusive NEGATIVO, que o
   * P/L não mostra (prejuízo não produz P/L). Desligado, nada muda.
   */
  if (comBases) { saida.vm = []; saida.lucro = []; }
  /*
   * O P/L de cada mês usa o lucro dos controladores quando TODA a janela o tem,
   * senão o consolidado (`campoDoLucro`), e a base troca no meio da série sem
   * aviso. A SLC saía com lucro consolidado (P/L de uns 5) até fev/2025 e dos
   * controladores (14 a 50) depois, com média harmônica de 9,6, o P/L de hoje no
   * percentil 95 e a frase "acima da média" no raio-X, que era só a troca de
   * base; a Eneva passava de 18 para 541 vezes, 13 disso pela troca. A base de
   * cada ponto vai em `basePl`, e média, desvio e percentil do P/L usam só os
   * pontos na MESMA base do último (a do indicador de hoje), com o número de
   * pontos em `n`. O gráfico continua com a série inteira.
   */
  const fechar = () => {
    const baseHoje = saida.basePl[saida.basePl.length - 1];
    const plMesmaBase = baseHoje ? saida.pl.map((v, k) => (saida.basePl[k] === baseHoje ? v : null)) : saida.pl;
    saida.estatisticas = {
      pl: { ...estatisticas(plMesmaBase, { harmonica: true }), baseDoLucro: baseHoje || null },
      pvp: estatisticas(saida.pvp, { harmonica: true }),
      evEbitda: estatisticas(saida.evEbitda, { harmonica: true }), dy: estatisticas(saida.dy),
    };
    return saida;
  };
  if (!d.length) return fechar();

  const ultima = d[d.length - 1];
  const refData = mercadoHoje?.precoEm && mercadoHoje.precoEm <= ultima ? mercadoHoje.precoEm : ultima;
  let iRef = indiceAte(d, refData);
  while (iRef >= 0 && !positivo(c[iRef])) iRef--;
  if (iRef < 0) return fechar();
  const pRef = c[iRef];
  const vmHoje = positivo(mercadoHoje?.valorDeMercado) ? mercadoHoje.valorDeMercado : null;
  // Na referência a razão é a mesma dos dois lados, e o último ponto bate com o valor de mercado de hoje.
  const acoesRef = razaoDeAcoes(serieDeAcoes, d[iRef]);

  const anuais = ordenar(fundamentos?.anuais);
  const trimestrais = ordenar(fundamentos?.trimestrais);
  const plano = (trimestrais[trimestrais.length - 1] || anuais[anuais.length - 1])?.plano || 'industrial';
  const financeira = !!mercadoHoje?.financeira || plano !== 'industrial';
  // O 4T nasce da DFP, então só fica publicável no prazo da DFP.
  const fimsAnuais = new Set(anuais.map((p) => p.fim));
  const pubT = trimestrais.map((p) => ({ p, em: somarDias(p.fim, fimsAnuais.has(p.fim) ? PRAZO_DFP_DIAS : PRAZO_ITR_DIAS) }));
  const pubA = anuais.map((p) => ({ p, em: somarDias(p.fim, PRAZO_DFP_DIAS) }));

  const inicio = menosMeses(d[iRef], anos * 12);
  const pontos = [];
  for (let i = 0; i <= iRef; i++) {
    if (d[i] <= inicio || !positivo(c[i])) continue;
    const proximo = i + 1 <= iRef ? d[i + 1] : null;
    if (i === iRef || !proximo || proximo.slice(0, 7) !== d[i].slice(0, 7)) pontos.push(i);
  }

  for (const i of pontos) {
    const t = d[i];
    /*
     * O ponto de hoje (o pregão de referência) usa TODA demonstração da base, como o indicador de
     * hoje (`indicadoresDaEmpresa`): o que está na base já foi entregue. O prazo vale só para os meses
     * passados. Com o prazo também aqui, entre a entrega e o prazo o último ponto lia o trimestre
     * anterior e o `atual` da série não batia com o P/L de 12 meses da tela: o Itaú, que divulga o 3T
     * no começo de novembro, ficou assim até 14/11/2026, e com a DFP, entregue em fevereiro ou março,
     * a janela vai até 31/03.
     */
    const deHoje = i === iRef;
    const tt = deHoje ? trimestrais : pubT.filter((x) => x.em <= t).map((x) => x.p);
    const aa = deHoje ? anuais : pubA.filter((x) => x.em <= t).map((x) => x.p);
    /*
     * Base velha demais não é base. Em qualquer data, o último período
     * publicável tem no máximo quatro meses e meio; passando de seis, falta
     * trimestre na série e o que sobrou é o exercício anterior fingindo ser o
     * corrente. Foi o que pôs a Petrobras a 60 a 74 vezes lucro de setembro de
     * 2021 a fevereiro de 2022: a base só tem trimestre desde 2021, o único
     * doze meses publicável era o exercício de 2020 (R$ 6,2 bi de lucro), e o
     * lucro que o mercado já conhecia era dez vezes isso.
     */
    const fresca = (p) => (p && mesIndice(t) - mesIndice(p.fim) <= IDADE_MAXIMA_BASE_MESES ? p : null);
    const escolhida = escolherBase(aa, tt);
    const base = escolhida && fresca({ fim: escolhida.fim }) ? escolhida : null;
    const balanco = fresca(balancoMaisRecente(aa, tt));
    const vm = vmHoje != null ? vmHoje * (c[i] / pRef) * (razaoDeAcoes(serieDeAcoes, t) / acoesRef) : null;

    // P/VP só precisa do balanço; P/L e EV/EBITDA precisam da base de fluxo.
    // Um não espera o outro: balanço fresco com fluxo velho ainda dá P/VP.
    let pl = null;
    let pvp = null;
    let evEbitda = null;
    let basePl = null;
    let distorcao = null;
    let lucroDaBase = null;
    if (vm != null) {
      const plc = patrimonioDosControladores(balanco);
      if (positivo(plc)) pvp = vm / plc;
    }
    if (vm != null && base) {
      const campo = campoDoLucro(base.periodos);
      const lucro = somaEstrita(base.periodos, campo);
      if (fin(lucro)) lucroDaBase = lucro;
      if (positivo(lucro)) { pl = vm / lucro; basePl = campo === 'lucroControladores' ? 'controladores' : 'consolidado'; }
      if (comDistorcao && pl != null && base.tipo === '12 meses') {
        const dom = trimestreDominante(base.periodos, campo);
        if (dom) distorcao = [dom.fim, arred(dom.fatia, 3)];
      }
      if (!financeira && balanco) {
        const ebitda = somaEstrita(base.periodos, ebitdaDe);
        const dl = dividaDe(balanco).liquida;
        if (positivo(ebitda) && fin(dl)) evEbitda = (vm + dl) / ebitda;
      }
    }
    const dy = Array.isArray(proventos) ? somaProventos(proventos, menosMeses(t, 12), t) / c[i] : null;

    saida.datas.push(t);
    saida.pl.push(arred(pl, 4));
    saida.basePl.push(basePl);
    saida.pvp.push(arred(pvp, 4));
    saida.evEbitda.push(arred(evEbitda, 4));
    saida.dy.push(arred(dy, 6));
    if (comDistorcao) saida.distorcaoPl.push(distorcao);
    if (comBases) { saida.vm.push(vm != null ? Math.round(vm) : null); saida.lucro.push(lucroDaBase != null ? Math.round(lucroDaBase) : null); }
  }
  return fechar();
}

// ---------------------------------------------------------------------------
// Desempenho e risco
// ---------------------------------------------------------------------------

const JANELAS = { m1: 1, m3: 3, m6: 6, a1: 12, a2: 24, a5: 60 };

/*
 * Tolerância do ponto de partida: se o último negócio antes do início da
 * janela é mais de 15 dias mais velho que ele, o "retorno de 1 mês" do papel
 * ilíquido seria na verdade de dois. Nesse caso a janela fica sem número.
 */
const FOLGA_INICIO_DIAS = 15;
// Série que parou há mais de 10 dias não tem retorno "até hoje".
const FOLGA_FIM_DIAS = 10;
// Um ano tem ~250 pregões; com menos de 180 observações (papel que negocia em
// dia sim, dia não) a vol anualizada por √252 subestima o risco de verdade.
const MINIMO_OBSERVACOES_ANO = 180;

function retornoDesde(serie, inicio, iFim) {
  const i0 = indiceAte(serie.d, inicio);
  if (i0 < 0 || i0 >= iFim) return null;
  if (serie.d[i0] < somarDias(inicio, -FOLGA_INICIO_DIAS)) return null;
  const a = serie.c[i0];
  const b = serie.c[iFim];
  return positivo(a) && positivo(b) ? b / a - 1 : null;
}

function retornosDaSerie(serie, hoje, { comD1 = false } = {}) {
  const chaves = [...(comD1 ? ['d1'] : []), 'm1', 'm3', 'm6', 'ytd', 'a1', 'a2', 'a5'];
  const vazio = Object.fromEntries(chaves.map((k) => [k, null]));
  if (!serie?.d?.length) return vazio;
  const iFim = indiceAte(serie.d, hoje);
  if (iFim < 0 || serie.d[iFim] < somarDias(hoje, -FOLGA_FIM_DIAS)) return vazio;
  const r = { ...vazio };
  if (comD1 && iFim > 0 && positivo(serie.c[iFim - 1]) && positivo(serie.c[iFim])) r.d1 = serie.c[iFim] / serie.c[iFim - 1] - 1;
  for (const [k, meses] of Object.entries(JANELAS)) r[k] = retornoDesde(serie, menosMeses(hoje, meses), iFim);
  // Ano corrente: a partir do último fechamento do ano anterior.
  r.ytd = retornoDesde(serie, `${ano(hoje) - 1}-12-31`, iFim);
  return r;
}

const logRetornos = (valores) => {
  const r = [];
  for (let k = 1; k < valores.length; k++) if (positivo(valores[k]) && positivo(valores[k - 1])) r.push(Math.log(valores[k] / valores[k - 1]));
  return r;
};

function desvioAmostral(v) {
  if (v.length < 2) return null;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
}

/**
 * Retorno e risco a partir de série diária ajustada por evento.
 * Retornos são frações; `vol1a` é anualizada por √252 sobre log-retornos;
 * `beta1a` é contra o Ibovespa nas datas em que os DOIS têm fechamento.
 */
export function desempenho({ precoAjustado, retornoTotal = null, bench = null, hoje } = {}) {
  const serie = { d: precoAjustado?.d || [], c: precoAjustado?.c || [] };
  const ref = hoje || serie.d[serie.d.length - 1];
  const avisos = [];
  const risco = {
    vol1a: null, beta1a: null, drawdownMax5a: null, drawdownAtual: null, janelaDrawdown: null,
    min52: null, max52: null, distMax52: null, mm50: null, mm200: null, acimaMm200: null,
  };
  const saida = {
    retornos: retornosDaSerie(serie, ref, { comD1: true }),
    retornosTotais: retornoTotal?.d?.length ? retornosDaSerie(retornoTotal, ref) : null,
    bench: bench ? {
      ibov: bench.ibov?.d?.length ? retornosDaSerie(bench.ibov, ref) : null,
      cdi: bench.cdi?.d?.length ? retornosDaSerie(bench.cdi, ref) : null,
    } : null,
    risco,
    avisos,
  };
  if (!ref || !serie.d.length) return saida;

  const iFim = indiceAte(serie.d, ref);
  if (iFim < 0 || serie.d[iFim] < somarDias(ref, -FOLGA_FIM_DIAS)) {
    avisos.push('Série sem negócio nos últimos 10 dias: sem retorno nem risco até hoje.');
    return saida;
  }
  const ultimo = serie.c[iFim];
  // Papel com menos de 6 meses de vida (23/11/2026: os recém-listados entraram na base, ANTH34 com 2 pregões):
  // mínima e máxima ficam para a tela, mas distância da máxima e queda máxima não, porque entram nos
  // percentis e no fator de momento, e "2 pregões abaixo do topo" não se compara com 52 semanas de ninguém.
  const estreia = serie.d.find((d, i) => i <= iFim && positivo(serie.c[i]));
  const curta = !estreia || estreia > menosMeses(ref, 6);

  // ---- Janela de 12 meses: vol, beta, mínima e máxima de 52 semanas.
  const inicioAno = menosMeses(ref, 12);
  const idxAno = [];
  for (let i = 0; i <= iFim; i++) if (serie.d[i] > inicioAno && positivo(serie.c[i])) idxAno.push(i);
  // O primeiro log-retorno parte do último fechamento antes da janela.
  const iAntes = indiceAte(serie.d, inicioAno);
  const precosAno = [...(iAntes >= 0 ? [serie.c[iAntes]] : []), ...idxAno.map((i) => serie.c[i])];
  const rAno = logRetornos(precosAno);
  if (rAno.length >= MINIMO_OBSERVACOES_ANO) risco.vol1a = desvioAmostral(rAno) * Math.sqrt(252);
  else if (rAno.length) avisos.push(`Só ${rAno.length} pregões com negócio em 12 meses: sem volatilidade anualizada.`);

  if (bench?.ibov?.d?.length) {
    const ibov = new Map(bench.ibov.d.map((dt, k) => [dt, bench.ibov.c[k]]));
    const comuns = [];
    const inicio = iAntes >= 0 ? iAntes : idxAno.length ? idxAno[0] : iFim + 1;
    for (let i = inicio; i <= iFim; i++) {
      const b = ibov.get(serie.d[i]);
      if (positivo(serie.c[i]) && positivo(b)) comuns.push([serie.c[i], b]);
    }
    const ra = logRetornos(comuns.map((x) => x[0]));
    const rb = logRetornos(comuns.map((x) => x[1]));
    if (ra.length === rb.length && ra.length >= MINIMO_OBSERVACOES_ANO) {
      const ma = ra.reduce((a, b) => a + b, 0) / ra.length;
      const mb = rb.reduce((a, b) => a + b, 0) / rb.length;
      let cov = 0;
      let varB = 0;
      for (let k = 0; k < ra.length; k++) { cov += (ra[k] - ma) * (rb[k] - mb); varB += (rb[k] - mb) ** 2; }
      if (varB > 0) risco.beta1a = cov / varB;
    }
  }

  if (idxAno.length) {
    let min = Infinity;
    let max = -Infinity;
    for (const i of idxAno) { min = Math.min(min, serie.c[i]); max = Math.max(max, serie.c[i]); }
    risco.min52 = min;
    risco.max52 = max;
    if (!curta) risco.distMax52 = ultimo / max - 1;
  }

  // ---- Drawdown em até 5 anos (o que houver dentro deles, com a data de início).
  const inicio5 = menosMeses(ref, 60);
  let pico = -Infinity;
  let pior = 0;
  let primeiro = null;
  for (let i = 0; i <= iFim; i++) {
    if (serie.d[i] <= inicio5 || !positivo(serie.c[i])) continue;
    if (primeiro == null) primeiro = serie.d[i];
    pico = Math.max(pico, serie.c[i]);
    pior = Math.min(pior, serie.c[i] / pico - 1);
  }
  if (primeiro) {
    if (!curta) risco.drawdownMax5a = pior;
    risco.drawdownAtual = ultimo / pico - 1;
    risco.janelaDrawdown = primeiro;
  }

  // ---- Médias móveis em pregões, não em dias corridos.
  const media = (n) => {
    const v = [];
    for (let i = iFim; i >= 0 && v.length < n; i--) if (positivo(serie.c[i])) v.push(serie.c[i]);
    return v.length === n ? v.reduce((a, b) => a + b, 0) / n : null;
  };
  risco.mm50 = media(50);
  risco.mm200 = media(200);
  risco.acimaMm200 = fin(risco.mm200) ? ultimo > risco.mm200 : null;
  return saida;
}

// ---------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------

/*
 * Piotroski (F-score) sobre os dois últimos exercícios, só plano industrial.
 *
 * Duas adaptações declaradas: (1) ROA, alavancagem e giro sobre o ativo do FIM
 * do ano, e não do início ou da média, porque o original pediria três
 * exercícios para dois anos de ROA, e o ROA do resto da plataforma já é sobre
 * o ativo final; (2) "não emitiu ações" fica nulo, porque a base não tem a
 * quantidade de ações por exercício, e aumento de capital social não serve de
 * substituto (capitalizar reserva aumenta o capital sem emitir uma ação).
 * `maximo` conta só os critérios avaliáveis, e com menos de cinco o score não
 * sai: 3 de 4 não é a mesma coisa que 3 de 9.
 */
export function piotroski(fundamentos, { financeira = false } = {}) {
  const anuais = ordenar(fundamentos?.anuais);
  if (anuais.length < 2 || financeira) return null;
  const a = anuais[anuais.length - 1];
  const b = anuais[anuais.length - 2];
  if (ano(a.fim) - ano(b.fim) !== 1) return null;
  if (ehFinanceiraPeloPlano(a) || ehFinanceiraPeloPlano(b)) return null;

  // Lucro consolidado: o caixa operacional é consolidado, e o teste de
  // accrual compara os dois no mesmo perímetro.
  const roa = (p) => razao(p.lucroLiquido, p.ativoTotal);
  // Sem a linha de dívida de longo prazo, a alavancagem é desconhecida, não zero (`null / ativo` daria 0 em JS).
  const alav = (p) => (positivo(p.ativoTotal) && fin(p.dividaLongo) ? p.dividaLongo / p.ativoTotal : null);
  const liq = (p) => (positivo(p.passivoCirculante) && fin(p.ativoCirculante) ? p.ativoCirculante / p.passivoCirculante : null);
  const mb = (p) => (positivo(p.receita) && fin(p.lucroBruto) ? p.lucroBruto / p.receita : null);
  const giro = (p) => razao(p.receita, p.ativoTotal);
  const delta = (f) => (fin(f(a)) && fin(f(b)) ? f(a) - f(b) : null);
  const teste = (v, cond) => (fin(v) ? cond(v) : null);

  const roaA = roa(a);
  const dAlav = delta(alav);
  const criterios = [
    { id: 'roa', rotulo: 'ROA positivo', valor: roaA, ok: teste(roaA, (v) => v > 0) },
    { id: 'fco', rotulo: 'Caixa operacional positivo', valor: a.caixaOperacional ?? null, ok: teste(a.caixaOperacional, (v) => v > 0) },
    { id: 'deltaRoa', rotulo: 'ROA maior que no exercício anterior', valor: delta(roa), ok: teste(delta(roa), (v) => v > 0) },
    {
      id: 'accrual', rotulo: 'Caixa operacional acima do lucro',
      valor: fin(a.caixaOperacional) && fin(a.lucroLiquido) ? a.caixaOperacional - a.lucroLiquido : null,
      ok: fin(a.caixaOperacional) && fin(a.lucroLiquido) ? a.caixaOperacional > a.lucroLiquido : null,
    },
    {
      // Sem dívida de longo prazo nos dois anos, a alavancagem não subiu.
      id: 'alavancagem', rotulo: 'Dívida de longo prazo sobre o ativo menor', valor: dAlav,
      ok: fin(dAlav) ? dAlav < 0 || (alav(a) === 0 && alav(b) === 0) : null,
    },
    { id: 'liquidez', rotulo: 'Liquidez corrente maior', valor: delta(liq), ok: teste(delta(liq), (v) => v > 0) },
    { id: 'emissao', rotulo: 'Sem emissão de ações', valor: null, ok: null },
    { id: 'margemBruta', rotulo: 'Margem bruta maior', valor: delta(mb), ok: teste(delta(mb), (v) => v > 0) },
    { id: 'giro', rotulo: 'Giro do ativo maior', valor: delta(giro), ok: teste(delta(giro), (v) => v > 0) },
  ];
  const maximo = criterios.filter((x) => x.ok !== null).length;
  if (maximo < 5) return null;
  return { pontos: criterios.filter((x) => x.ok === true).length, maximo, exercicio: ano(a.fim), criterios };
}

/*
 * Altman Z'' (versão para não manufatureira, que é a que serve para uma bolsa
 * com varejo, elétrica e serviço): 6,56 X1 + 3,26 X2 + 6,72 X3 + 1,05 X4.
 *
 * Sobre o último exercício, balanço e EBIT do mesmo ano. X2 pede lucros
 * retidos acumulados, que no balanço brasileiro são as Reservas de Lucros MAIS
 * a linha de Lucros/Prejuízos Acumulados (2.03.05), onde mora o prejuízo que a
 * reserva não cobriu. A base usada volta em `componentes.baseX2`. Sem X1 ou X2
 * não há Z: completar com zero daria a toda empresa sem o dado um Z mais alto
 * que o dela.
 *
 * "Patrimônio abaixo do capital" só vira prejuízo acumulado quando não há
 * reserva nem a linha de acumulados (arquivo de antes do coletor lê-la). Era a
 * regra para todo mundo, e a premissa estava errada: pela lei o prejuízo
 * consome a reserva primeiro, então com reserva positiva o PL abaixo do capital
 * vem de ação em tesouraria ou de ajuste de avaliação patrimonial. De 55
 * empresas nessa base, 22 tinham reserva positiva: a Leve (R$ 650 mi de
 * reserva) saía com X2 de -0,14 e Z de 2,31, na zona cinzenta, e pela reserva é
 * 3,33, na segura; a Magazine Luiza caía de 1,29 para 1,01, na zona de risco.
 */
export function altmanZ(fundamentos, { financeira = false } = {}) {
  const anuais = ordenar(fundamentos?.anuais);
  const a = anuais[anuais.length - 1];
  if (!a || financeira || ehFinanceiraPeloPlano(a)) return null;
  const at = a.ativoTotal;
  if (!positivo(at)) return null;

  const x1 = fin(a.ativoCirculante) && fin(a.passivoCirculante) ? (a.ativoCirculante - a.passivoCirculante) / at : null;
  const plc = patrimonioDosControladores(a);
  const reservas = fin(a.reservasLucro) ? a.reservasLucro : null;
  const acumulados = fin(a.lucrosAcumulados) ? a.lucrosAcumulados : null;
  let retidos = reservas != null || acumulados != null ? (reservas || 0) + (acumulados || 0) : null;
  let baseX2 = retidos == null ? null
    : acumulados ? 'reservas de lucros mais lucros/prejuízos acumulados' : 'reservas de lucros';
  if (!reservas && acumulados == null && fin(a.capitalSocial) && fin(plc) && plc - a.capitalSocial < 0) {
    retidos = plc - a.capitalSocial;
    baseX2 = 'patrimônio abaixo do capital, sem reserva nem linha de acumulados (prejuízo acumulado inferido)';
  }
  const x2 = fin(retidos) ? retidos / at : null;
  const x3 = fin(a.ebit) ? a.ebit / at : null;
  const passivo = fin(a.passivoCirculante) && fin(a.passivoNaoCirculante)
    ? a.passivoCirculante + a.passivoNaoCirculante
    : fin(a.patrimonioLiquido) ? at - a.patrimonioLiquido : null;
  const x4 = fin(a.patrimonioLiquido) && positivo(passivo) ? a.patrimonioLiquido / passivo : null;
  if (![x1, x2, x3, x4].every(fin)) return null;

  const z = 6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4;
  const zona = z > 2.6 ? 'segura' : z >= 1.1 ? 'cinzenta' : 'risco';
  return { z, zona, exercicio: ano(a.fim), componentes: { x1, x2, x3, x4, baseX2 } };
}

/** Capital investido pelo lado do ativo: ativo total - caixa - aplicações de curto prazo - fornecedores. */
export function capitalPeloAtivo(b) {
  if (!b || !Number.isFinite(b.ativoTotal)) return null;
  const n = (x) => (Number.isFinite(x) ? x : 0);
  return b.ativoTotal - n(b.caixa) - n(b.aplicacoesCurto) - n(b.fornecedores);
}

/*
 * Fórmula Mágica de Greenblatt: earnings yield (EBIT / EV) e retorno sobre o
 * capital empregado (EBIT / (capital de giro operacional + ativo operacional
 * fixo)). Financeira não entra, como no livro, porque não tem EV. Aceita a saída
 * inteira de `indicadoresDaEmpresa` (com `componentes`) ou só os `valores`,
 * que é o que o universo guarda; sem componentes, o ROIC de Greenblatt fica nulo.
 *
 * O ativo fixo é o imobilizado MAIS a propriedade para investimento. Shopping e
 * galpão guardam o ativo que gera o EBIT em propriedade para investimento, e
 * com só o imobilizado o capital deles era quase zero: a Allos tinha R$ 111 mi
 * de imobilizado contra R$ 20,0 bi de shoppings e retorno de 1.358%; a Syn,
 * 7.622%. Concessão (saneamento, energia, rodovia) guarda o ativo no intangível
 * e no ativo de contrato, que não se separam do ágio sem ler a nota; essas
 * saem do ranking pelo setor, como no livro (`scripts/universo.mjs`). E retorno
 * acima de 300% não é retorno de operação, é ativo que não está no imobilizado:
 * vira nulo, com o motivo, em vez de encabeçar o ranking.
 */
export const ROIC_GREENBLATT_MAXIMO = 3;

export function formulaMagica(indicadores) {
  if (!indicadores) return null;
  const v = indicadores.valores || indicadores;
  const c = indicadores.componentes || {};
  if (c.financeira) return null;
  const ebit = v.ebit12m;
  if (!fin(ebit)) return null;
  const earningsYield = positivo(v.ev) ? ebit / v.ev : null;
  /*
   * O capital do livro (capital de giro operacional com piso zero + imobilizado)
   * explode em empresa que opera com dinheiro do cliente e pouco ativo fixo: a CVC
   * ficava com retorno de 176% e em PRIMEIRO no ranking, dando prejuízo. Aqui o
   * capital é o mesmo do ROIC da tela (pelo lado do ativo), com o EBIT antes do
   * imposto, como no livro. A fórmula antiga fica como reserva só quando falta o
   * ativo total.
   */
  const fixo = fin(c.imobilizado) ? c.imobilizado + (fin(c.propriedadesInvestimento) ? c.propriedadesInvestimento : 0) : null;
  const doLivro = fin(c.capitalDeGiroOperacional) && fin(fixo) ? c.capitalDeGiroOperacional + fixo : null;
  const capital = fin(c.capitalInvestido) ? c.capitalInvestido : doLivro;
  let roicGreenblatt = positivo(capital) ? ebit / capital : null;
  let motivo = null;
  if (fin(roicGreenblatt) && roicGreenblatt > ROIC_GREENBLATT_MAXIMO) {
    motivo = `retorno sobre o capital de ${Math.round(roicGreenblatt * 100)}%: o ativo que gera o EBIT não está no imobilizado (concessão, intangível ou arrendamento)`;
    roicGreenblatt = null;
  }
  if (earningsYield == null && roicGreenblatt == null) return null;
  return motivo ? { earningsYield, roicGreenblatt, motivo } : { earningsYield, roicGreenblatt };
}

/** Ranking de Greenblatt: posto no EY + posto no ROIC, menor soma primeiro. Só entra quem tem os dois. */
export function rankingFormulaMagica(porEmpresa) {
  const lista = Object.entries(porEmpresa || {}).filter(([, x]) => fin(x?.earningsYield) && fin(x?.roicGreenblatt));
  const posto = (campo) => {
    const ordem = [...lista].sort((a, b) => b[1][campo] - a[1][campo]);
    return new Map(ordem.map(([k], i) => [k, i + 1]));
  };
  const ey = posto('earningsYield');
  const roic = posto('roicGreenblatt');
  const soma = lista.map(([k]) => [k, ey.get(k) + roic.get(k)]).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
  return Object.fromEntries(soma.map(([k], i) => [k, i + 1]));
}

// ---------------------------------------------------------------------------
// Valuation: preço justo por vários métodos
// ---------------------------------------------------------------------------

export const PREMISSAS_VALUATION = { grahamFator: 22.5, bazinTaxa: 0.06, bazinAnos: 3, gordonK: 0.12, gordonGMax: 0.05 };

/**
 * Preço justo por método, para o gráfico "campo de futebol". Todos por papel
 * cotado (mesma base de LPA, VPA e provento). Método cuja premissa não se
 * aplica sai nulo, com o motivo em `motivos`.
 */
export function valuation({ indicadores, proventos, hoje, consenso, historico, setor } = {}) {
  // `fundamentos` é aceito pela assinatura do contrato, mas a demonstração já
  // chega resumida em `indicadores` (LPA, VPA, CAGR), e ler de dois lugares
  // abriria espaço para os dois discordarem.
  const v = indicadores?.valores || indicadores || {};
  const ref = hoje || indicadores?.componentes?.precoEm || null;
  const motivos = {};
  const avisos = [];
  const { grahamFator, bazinTaxa, bazinAnos, gordonK, gordonGMax } = PREMISSAS_VALUATION;

  /*
   * Preço justo é por PAPEL COTADO, para comparar com a cotação dele: LPA e
   * VPA por ação em circulação dariam o Graham da CMIG4 em R$ 19,20 sobre um
   * lucro que o preço da PN não compra (ver `indicadoresDaEmpresa`). Em classe
   * única e em unit os dois são o mesmo número. Sem `lpaPapel` (linha antiga),
   * vale o `lpa`.
   */
  const lpa = fin(v.lpaPapel) ? v.lpaPapel : v.lpa;
  const vpa = fin(v.vpaPapel) ? v.vpaPapel : v.vpa;

  // Graham: √(22,5 × LPA × VPA). Com LPA ou VPA negativo a raiz é de número
  // negativo, ou pior, de produto positivo de dois negativos.
  let graham = null;
  if (!fin(lpa) || !fin(vpa)) motivos.graham = 'sem LPA ou VPA';
  else if (lpa <= 0 || vpa <= 0) motivos.graham = 'LPA ou VPA negativo';
  else graham = { preco: Math.sqrt(grahamFator * lpa * vpa), lpa, vpa };

  /*
   * Bazin: provento médio de 3 anos / 6%. Os três anos são três janelas de 12
   * meses até hoje, e CADA uma precisa ter provento: empresa que estreou há um
   * ano, ou que pulou um ano, não é pagadora constante, que é a premissa do
   * método, e a média com zero ainda esconderia base curta de dados.
   */
  let bazin = null;
  let dpaMedio = null;
  if (!Array.isArray(proventos) || !ref) motivos.bazin = 'sem base de proventos';
  else {
    const anos = [];
    for (let k = 0; k < bazinAnos; k++) anos.push(somaProventos(proventos, menosMeses(ref, 12 * (k + 1)), menosMeses(ref, 12 * k)));
    if (anos.some((x) => !(x > 0))) motivos.bazin = `sem proventos em cada um dos últimos ${bazinAnos} anos`;
    else {
      dpaMedio = anos.reduce((a, b) => a + b, 0) / bazinAnos;
      bazin = { preco: dpaMedio / bazinTaxa, dpaMedio, taxa: bazinTaxa, anos: bazinAnos };
    }
  }

  /*
   * Gordon: D1 / (k - g), com k = 12% e g = CAGR do lucro limitado a 5% e
   * nunca negativo. Sem CAGR (prejuízo numa ponta, base curta) g = 0, que é a
   * premissa conservadora e volta explícita no resultado. D0 é o provento de
   * 12 meses: se ele passa de 1,5 vez a média de 3 anos, há extraordinário
   * dentro, e isso vai em aviso em vez de ser corrigido por palpite.
   */
  let gordon = null;
  const d0 = fin(v.proventos12m) ? v.proventos12m : Array.isArray(proventos) && ref ? somaProventos(proventos, menosMeses(ref, 12), ref) : null;
  if (!positivo(d0)) motivos.gordon = 'sem proventos nos últimos 12 meses';
  else {
    const g = Math.max(0, Math.min(fin(v.cagrLucro5) ? v.cagrLucro5 : 0, gordonGMax));
    const d1 = d0 * (1 + g);
    gordon = { preco: d1 / (gordonK - g), d1, k: gordonK, g };
    if (positivo(dpaMedio) && d0 > 1.5 * dpaMedio) avisos.push('Proventos de 12 meses acima de 1,5 vez a média de 3 anos: Gordon inflado por provento extraordinário.');
  }

  // Histórico: LPA × P/L médio da própria série de 5 anos (média harmônica, ver `estatisticas`).
  let hist = null;
  const plMedio = historico?.estatisticas?.pl?.media ?? historico?.plMedio ?? null;
  if (!positivo(lpa)) motivos.historico = 'LPA negativo ou ausente';
  else if (!positivo(plMedio)) motivos.historico = 'sem P/L médio de 5 anos';
  else hist = { preco: lpa * plMedio, plMedio, media: historico?.estatisticas?.pl?.tipoMedia || null };

  /*
   * Setorial: P/L e P/VP medianos do grupo aplicados ao LPA e ao VPA da
   * empresa. Sai a média dos dois preços que existirem; os dois vão junto,
   * porque em banco é o P/VP que manda e em empresa de ativo leve é o P/L.
   */
  let setorial = null;
  const med = setor?.medianas || setor || {};
  const precoPl = positivo(lpa) && positivo(med.pl) ? lpa * med.pl : null;
  const precoPvp = positivo(vpa) && positivo(med.pvp) ? vpa * med.pvp : null;
  const setoriais = [precoPl, precoPvp].filter(fin);
  if (!setoriais.length) motivos.setorial = !setor ? 'sem grupo setorial' : 'LPA/VPA negativos ou grupo sem mediana';
  else setorial = { preco: setoriais.reduce((a, b) => a + b, 0) / setoriais.length, plMediano: med.pl ?? null, pvpMediano: med.pvp ?? null, precoPl, precoPvp };

  // Consenso: o preço-alvo mediano das casas, só em real (quem chama filtra ADR).
  let cons = null;
  const alvo = consenso?.alvoMediano ?? consenso?.preco ?? null;
  if (!positivo(alvo)) motivos.consenso = 'sem preço-alvo de research';
  else cons = { preco: alvo, casas: consenso.casas ?? null };

  return { graham, bazin, gordon, historico: hist, setorial, consenso: cons, motivos, avisos };
}

// ---------------------------------------------------------------------------
// Fatores
// ---------------------------------------------------------------------------

/*
 * Campos que viram percentil de mercado, com a direção de cada um. Todo
 * percentil sai orientado (100 = melhor para o acionista), e é isso que deixa
 * o fator ser média simples.
 *
 * Valor usa lucro/preço e patrimônio/preço em vez de P/L e P/VP: sobre os
 * positivos o ranking é o mesmo, e a empresa com prejuízo cai para o fim em
 * vez de sumir do fator (P/L nulo a deixaria ser avaliada só pelo que sobra).
 */
export const CAMPOS_DE_PERCENTIL = {
  lucroSobrePreco: false, patrimonioSobrePreco: false, evEbitda: true, psr: true,
  pl: true, pvp: true,
  roe: false, roic: false, margemLiquida: false, divLiqEbitda: true, piotroski: false,
  cagrReceita5: false, cagrLucro5: false,
  dy: false,
  m6: false, a1: false, distMax52: false,
  vol1a: true, beta1a: true, drawdownMax5a: false,
};

export const FATORES = {
  valor: { minimo: 2, campos: ['lucroSobrePreco', 'patrimonioSobrePreco', 'evEbitda', 'psr'] },
  qualidade: { minimo: 2, campos: ['roe', 'roic', 'margemLiquida', 'divLiqEbitda', 'piotroski'] },
  crescimento: { minimo: 1, campos: ['cagrReceita5', 'cagrLucro5'] },
  dividendos: { minimo: 1, campos: ['dy'] },
  momento: { minimo: 1, campos: ['m6', 'a1', 'distMax52'] },
  // Risco em 100 = MENOS arriscado, na mesma orientação dos outros fatores.
  risco: { minimo: 2, campos: ['vol1a', 'beta1a', 'drawdownMax5a'] },
};

/** Valores planos de uma linha do universo, prontos para `percentis` por campo. */
export function valoresParaFatores(linha) {
  const i = linha?.indicadores || {};
  const s = linha?.scores || {};
  const r = linha?.retornos || {};
  const k = linha?.risco || {};
  const preco = linha?.preco;
  return {
    // Por papel cotado: é esse LPA que o preço do papel compra (lucro/VM, o inverso do P/L).
    lucroSobrePreco: fin(i.lpaPapel ?? i.lpa) && positivo(preco) ? (i.lpaPapel ?? i.lpa) / preco : positivo(i.pl) ? 1 / i.pl : null,
    patrimonioSobrePreco: fin(i.vpaPapel ?? i.vpa) && positivo(preco) ? (i.vpaPapel ?? i.vpa) / preco : positivo(i.pvp) ? 1 / i.pvp : null,
    evEbitda: i.evEbitda ?? null,
    psr: i.psr ?? null,
    pl: i.pl ?? null,
    pvp: i.pvp ?? null,
    roe: i.roe ?? null,
    roic: i.roic ?? null,
    margemLiquida: i.margemLiquida ?? null,
    divLiqEbitda: i.divLiqEbitda ?? null,
    piotroski: fin(s.piotroski) && positivo(s.piotroskiMax) ? s.piotroski / s.piotroskiMax : null,
    cagrReceita5: i.cagrReceita5 ?? null,
    cagrLucro5: i.cagrLucro5 ?? null,
    dy: i.dy ?? null,
    m6: r.m6 ?? null,
    a1: r.a1 ?? null,
    distMax52: k.distMax52 ?? null,
    vol1a: k.vol1a ?? null,
    beta1a: k.beta1a ?? null,
    drawdownMax5a: k.drawdownMax5a ?? null,
  };
}

/**
 * Fatores 0 a 100 a partir dos percentis de mercado já orientados. Aceita o
 * mapa da empresa ({ campo: pct }) ou o do mercado inteiro ({ campo: { PREFIXO: pct } }).
 */
export function fatores(linha, percentisDoMercado) {
  const pct = (campo) => {
    const x = percentisDoMercado?.[campo];
    if (x && typeof x === 'object') return fin(x[linha?.prefixo]) ? x[linha.prefixo] : null;
    return fin(x) ? x : null;
  };
  const semFundamentos = linha?.temFundamentos === false;
  const saida = {};
  for (const [nome, { minimo, campos }] of Object.entries(FATORES)) {
    if (semFundamentos && !['momento', 'risco', 'dividendos'].includes(nome)) { saida[nome] = null; continue; }
    const v = campos.map(pct).filter(fin);
    saida[nome] = v.length >= minimo ? arred(v.reduce((a, b) => a + b, 0) / v.length, 1) : null;
  }
  return saida;
}

// ---------------------------------------------------------------------------
// Raio-X: frases determinísticas, sem LLM
// ---------------------------------------------------------------------------

const N0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const N1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const N2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const vezes = (v) => `${N1.format(v)}x`;
const porCento = (v) => `${N1.format(v * 100)}%`;
const reais = (v) => `R$ ${N2.format(v)}`;
const reaisCurto = (v) => {
  const a = Math.abs(v);
  const s = v < 0 ? '-' : '';
  return a >= 1e9 ? `${s}R$ ${N1.format(a / 1e9)} bi` : `${s}R$ ${N1.format(a / 1e6)} mi`;
};

/*
 * Comparação contra a mediana: faixa de ±20% é "em linha". Abaixo disso a
 * diferença cabe no ruído de um trimestre e chamar de "acima" seria opinião.
 */
function contraMediana(valor, mediana, menorEhMelhor) {
  const r = valor / mediana;
  if (r > 1.2) return { rel: 'acima da', tom: menorEhMelhor ? 'negativo' : 'positivo' };
  if (r < 0.8) return { rel: 'abaixo da', tom: menorEhMelhor ? 'positivo' : 'negativo' };
  return { rel: 'em linha com a', tom: 'neutro' };
}

const tomPorPercentil = (p) => (p >= 70 ? 'positivo' : p <= 30 ? 'negativo' : 'neutro');

/**
 * Raio-X: de 6 a 10 frases curtas, cada uma com um número e uma comparação
 * (setor, própria história ou mercado). Sem adjetivo solto: o tom sai da
 * comparação, com cortes fixos. Empresa com pouco dado recebe menos frases;
 * frase sem comparação não entra só para completar a conta.
 *
 * @param linha linha do universo (indicadores, retornos, risco, scores, research, percentisMercado, preco, valorDeMercado)
 * @param setor nó do grupo { nome, nivel, empresas, medianas }
 * @param historico saída de `historicoDeIndicadores`
 * @param multiplos saída de `multiplosNoTempo`
 */
export function raioX({ linha, setor, historico, multiplos } = {}) {
  const i = linha?.indicadores || {};
  const pm = linha?.percentisMercado || {};
  const med = setor && (setor.empresas == null || setor.empresas >= 3) ? setor.medianas || {} : {};
  const grupo = setor ? `no ${setor.nivel || 'setor'} ${setor.nome}` : '';
  const financeira = !!linha?.financeira;
  const frases = {};
  const frase = (chave, tom, texto) => { frases[chave] = { tom, texto }; };

  const setorial = (chave, rotulo, valor, mediana, fmt, menorEhMelhor) => {
    if (!fin(valor) || !positivo(mediana)) return;
    const c = contraMediana(valor, mediana, menorEhMelhor);
    frase(chave, c.tom, `${rotulo} de ${fmt(valor)}, ${c.rel} mediana de ${fmt(mediana)} ${grupo}.`);
  };

  // Múltiplos contra o setor.
  setorial('plSetor', 'P/L', i.pl, med.pl, vezes, true);
  setorial('pvpSetor', 'P/VP', i.pvp, med.pvp, vezes, true);
  if (!financeira) setorial('evEbitdaSetor', 'EV/EBITDA', i.evEbitda, med.evEbitda, vezes, true);
  setorial('roeSetor', 'ROE', i.roe, med.roe, porCento, false);
  if (fin(i.dy) && positivo(med.dy)) {
    if (i.dy > 0) setorial('dySetor', 'Dividend yield de 12 meses', i.dy, med.dy, porCento, false);
    else frase('dySetor', 'neutro', `Sem proventos com data-com nos últimos 12 meses, contra mediana de ${porCento(med.dy)} de dividend yield ${grupo}.`);
  }

  // Prejuízo: o P/L não existe, mas o fato é o mais importante da ficha.
  const anual = historico?.anual || [];
  if (fin(i.lucro12m) && i.lucro12m < 0) {
    const ultimoAno = [...anual].reverse().find((p) => fin(p.lucroLiquido));
    frase('prejuizo', 'negativo', ultimoAno
      ? `Prejuízo de ${reaisCurto(i.lucro12m)} em 12 meses, contra resultado de ${reaisCurto(ultimoAno.lucroLiquido)} no exercício de ${ano(ultimoAno.fim)}.`
      : `Prejuízo de ${reaisCurto(i.lucro12m)} em 12 meses.`);
  }

  /*
   * Contra a própria história, o tom sai do PERCENTIL (80/20) e a palavra sai
   * da razão com a média (5%): "em linha" com percentil 85 seria uma frase
   * dizendo duas coisas. Múltiplo alto na série é caro; DY alto é barato.
   */
  const hist = (chave, rotulo, est, fmt, menorEhMelhor) => {
    if (!est || !fin(est.atual) || !positivo(est.media) || !fin(est.percentil) || (est.n || 0) < 12) return;
    const meses = multiplos?.datas?.length || est.n;
    const anos = Math.max(1, Math.round(meses / 12));
    const r = est.atual / est.media;
    const rel = r > 1.05 ? 'acima da' : r < 0.95 ? 'abaixo da' : 'em linha com a';
    const bom = menorEhMelhor ? 'positivo' : 'negativo';
    const ruim = menorEhMelhor ? 'negativo' : 'positivo';
    const tom = est.percentil >= 80 && r > 1.05 ? ruim : est.percentil <= 20 && r < 0.95 ? bom : 'neutro';
    // Média sobre parte da janela (meses de prejuízo, ou de outra base de lucro) diz sobre quantos meses é.
    const sobre = est.n < 0.8 * meses ? `, em ${est.n} meses com o dado` : '';
    frase(chave, tom, `${rotulo} de ${fmt(est.atual)}, ${rel} média de ${fmt(est.media)} dos últimos ${anos} anos${sobre} (percentil ${N0.format(est.percentil)} da própria série).`);
  };
  hist('plHistoria', 'P/L', multiplos?.estatisticas?.pl, vezes, true);
  hist('pvpHistoria', 'P/VP', multiplos?.estatisticas?.pvp, vezes, true);
  if (!financeira) hist('evEbitdaHistoria', 'EV/EBITDA', multiplos?.estatisticas?.evEbitda, vezes, true);
  hist('dyHistoria', 'Dividend yield de 12 meses', multiplos?.estatisticas?.dy, porCento, false);

  // Margem e ROE: último exercício contra o primeiro da série (3 p.p. de faixa neutra no ROE, 2 na margem).
  const primeiroEUltimo = (campo, rotulo, faixa, chave) => {
    const com = anual.filter((p) => fin(p[campo]));
    if (com.length < 3) return;
    const a = com[0];
    const b = com[com.length - 1];
    const dif = b[campo] - a[campo];
    frase(chave, dif > faixa ? 'positivo' : dif < -faixa ? 'negativo' : 'neutro',
      `${rotulo} de ${porCento(b[campo])} em ${ano(b.fim)}, contra ${porCento(a[campo])} em ${ano(a.fim)}.`);
  };
  primeiroEUltimo('margemLiquida', 'Margem líquida', 0.02, 'margemHistoria');
  primeiroEUltimo('roe', 'ROE', 0.03, 'roeHistoria');

  // Crescimento de receita: contra o mercado quando há percentil, senão contra o lucro.
  const cr = cagrAnual(anual, 'receita');
  if (fin(cr.valor)) {
    const verbo = cr.valor >= 0 ? 'cresceu' : 'caiu';
    const txt = `Receita ${verbo} ${porCento(Math.abs(cr.valor))} ao ano de ${cr.de} a ${cr.ate}`;
    if (fin(pm.cagrReceita5)) frase('receita', cr.valor < 0 ? 'negativo' : tomPorPercentil(pm.cagrReceita5), `${txt}, percentil ${N0.format(pm.cagrReceita5)} do mercado.`);
    else if (fin(i.cagrLucro5)) {
      const lucro = i.cagrLucro5 >= 0 ? `alta de ${porCento(i.cagrLucro5)}` : `queda de ${porCento(-i.cagrLucro5)}`;
      frase('receita', cr.valor < 0 ? 'negativo' : 'neutro', `${txt}, contra ${lucro} ao ano do lucro.`);
    }
  }

  // Endividamento: caixa líquido contra o valor de mercado, dívida contra o setor ou a história.
  if (!financeira && fin(i.dividaLiquida)) {
    if (i.dividaLiquida < 0 && positivo(linha?.valorDeMercado)) {
      frase('divida', 'positivo', `Caixa líquido de ${reaisCurto(-i.dividaLiquida)}, ${porCento(-i.dividaLiquida / linha.valorDeMercado)} do valor de mercado.`);
    } else if (fin(i.divLiqEbitda) && i.divLiqEbitda > 0) {
      const anterior = anual.find((p) => fin(p.divLiqEbitda));
      if (positivo(med.divLiqEbitda)) {
        const c = contraMediana(i.divLiqEbitda, med.divLiqEbitda, true);
        frase('divida', i.divLiqEbitda > 3.5 ? 'negativo' : c.tom,
          `Dívida líquida de ${vezes(i.divLiqEbitda)} o EBITDA, ${c.rel} mediana de ${vezes(med.divLiqEbitda)} ${grupo}.`);
      } else if (anterior) {
        /*
         * Pela DIFERENÇA em vezes o EBITDA, não pela razão. Com o ano de
         * comparação em caixa líquido a razão fica negativa, e "abaixo de 0,8"
         * lia a piora como melhora: a Alpargatas saía com tom positivo em
         * "0,5x o EBITDA, contra -1,0x em 2020". Sair de caixa líquido para
         * dívida é piora, sempre; fora disso, meia vez o EBITDA de diferença é
         * a faixa neutra.
         */
        const dif = i.divLiqEbitda - anterior.divLiqEbitda;
        if (anterior.divLiqEbitda <= 0) {
          frase('divida', 'negativo', `Dívida líquida de ${vezes(i.divLiqEbitda)} o EBITDA, contra caixa líquido (${vezes(anterior.divLiqEbitda)}) em ${ano(anterior.fim)}.`);
        } else {
          frase('divida', i.divLiqEbitda > 3.5 || dif > 0.5 ? 'negativo' : dif < -0.5 ? 'positivo' : 'neutro',
            `Dívida líquida de ${vezes(i.divLiqEbitda)} o EBITDA, contra ${vezes(anterior.divLiqEbitda)} em ${ano(anterior.fim)}.`);
        }
      }
    }
  }

  // Mercado: retorno de 12 meses e volatilidade contra o universo.
  const r = linha?.retornos || {};
  if (fin(r.a1) && fin(pm.a1)) {
    frase('retorno', tomPorPercentil(pm.a1), `${r.a1 >= 0 ? 'Alta' : 'Queda'} de ${porCento(Math.abs(r.a1))} em 12 meses, percentil ${N0.format(pm.a1)} do mercado.`);
  }
  const k = linha?.risco || {};
  if (fin(k.vol1a) && fin(pm.vol1a)) {
    // O percentil de vol é orientado (100 = menos volátil).
    const texto = pm.vol1a >= 50
      ? `menor que a de ${N0.format(pm.vol1a)}% do mercado`
      : `maior que a de ${N0.format(100 - pm.vol1a)}% do mercado`;
    frase('vol', tomPorPercentil(pm.vol1a), `Volatilidade de ${porCento(k.vol1a)} ao ano, ${texto}.`);
  }

  // Research: preço-alvo contra a cotação.
  const rs = linha?.research;
  if (rs && positivo(rs.alvoMediano) && positivo(linha?.preco)) {
    const up = rs.alvoMediano / linha.preco - 1;
    frase('research', up >= 0.15 ? 'positivo' : up <= 0 ? 'negativo' : 'neutro',
      `Preço-alvo mediano de ${reais(rs.alvoMediano)} entre ${rs.casas ?? '?'} ${rs.casas === 1 ? 'casa' : 'casas'}, ${porCento(Math.abs(up))} ${up >= 0 ? 'acima' : 'abaixo'} da cotação de ${reais(linha.preco)}.`);
  }

  // Scores contra o corte do próprio modelo ou o mercado.
  const s = linha?.scores || {};
  if (fin(s.altman) && s.altmanZona === 'risco') {
    frase('altman', 'negativo', `Z'' de Altman de ${N2.format(s.altman)}, abaixo do corte de 1,10 da zona de risco.`);
  } else if (fin(s.altman) && s.altmanZona === 'segura') {
    frase('altman', 'positivo', `Z'' de Altman de ${N2.format(s.altman)}, acima do corte de 2,60 da zona segura.`);
  }
  if (fin(s.piotroski) && fin(s.piotroskiMax) && fin(pm.piotroski)) {
    frase('piotroski', tomPorPercentil(pm.piotroski), `Piotroski de ${s.piotroski} em ${s.piotroskiMax} critérios, percentil ${N0.format(pm.piotroski)} do mercado.`);
  }

  // Distância da máxima de 52 semanas: comparação com a própria cotação.
  if (fin(k.distMax52) && positivo(k.max52)) {
    frase('max52', k.distMax52 < -0.3 ? 'negativo' : 'neutro', k.distMax52 > -0.005
      ? `Cotação na máxima de 52 semanas, de ${reais(k.max52)}.`
      : `Cotação ${porCento(-k.distMax52)} abaixo da máxima de 52 semanas, de ${reais(k.max52)}.`);
  }

  /*
   * A ordem é o que a mesa lê primeiro. Em financeira o P/VP e o ROE sobem,
   * porque é neles que banco se compara; EV/EBITDA nem entra.
   */
  // Comparação contra a própria história de DY, EV/EBITDA e ROE fica no fim:
  // entra quando falta grupo setorial ou percentil de mercado, para a ficha
  // não sair com três frases, e sai primeiro quando sobra frase.
  const ordem = financeira
    ? ['prejuizo', 'pvpSetor', 'plSetor', 'roeSetor', 'pvpHistoria', 'plHistoria', 'dySetor', 'margemHistoria', 'receita', 'research', 'retorno', 'vol', 'dyHistoria', 'roeHistoria', 'max52']
    : ['prejuizo', 'plSetor', 'plHistoria', 'evEbitdaSetor', 'dySetor', 'roeSetor', 'divida', 'margemHistoria', 'receita', 'research', 'altman', 'retorno', 'piotroski', 'vol', 'dyHistoria', 'evEbitdaHistoria', 'roeHistoria', 'pvpSetor', 'max52'];
  return ordem.filter((c) => frases[c]).slice(0, 10).map((c) => frases[c]);
}
