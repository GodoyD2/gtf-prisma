// Documento de Trade Ideas: operação recomendada, com uma ou duas pernas.
//
// É o terceiro documento do Prisma, ao lado do relatório mensal e da nota. O
// conteúdo é o do deck de PowerPoint da casa, página por página (capa,
// operação, racional, resumo por ativo, disclaimer), na identidade do Prisma e
// com uma troca: o gráfico
// do resumo sai da série oficial da B3 com entrada, alvos e stop desenhados, em
// vez de print do TradingView colado no slide. O custo do print não é teórico:
// o deck de MDNE3 que circulou tem gráfico de POMO4 e de CXSE3 na página de
// resumo, sobras do arquivo anterior que ninguém notou.
//
// O payoff e o acompanhamento continuam aqui, mas vivem na tela e no placar de
// resultados, não no documento que vai para o cliente no dia da recomendação.
//
// Consome o mesmo `esc` e a paleta do relatorio.js: um documento novo, não um
// app novo.

import * as fmt from './fmt.js';
import { esc } from './relatorio.js';

const MARCA = '#202456';
const ALTA = '#0e8a5f';
const BAIXA = '#c8385a';
const RISCO = '#e2e5f0';
const TINTA3 = '#8b93ab';

/** Uma perna comprada ganha com a alta; vendida, com a queda. */
const ehCompra = (perna) => perna.lado !== 'venda';

export const LADO_ROTULO = { compra: 'COMPRA', venda: 'VENDA' };

/**
 * Números da perna: quanto se ganha até cada alvo, quanto se perde no stop, e
 * a razão entre os dois.
 *
 * O sinal é sempre do ponto de vista de quem executa: numa venda o alvo está
 * abaixo da entrada e ainda assim `aoAlvo` é positivo, porque a operação ganha.
 * Inverter isso na diagramação, e não no cálculo, é o que produz relatório com
 * "potencial de -7,1%" numa recomendação de venda.
 */
export function numerosDaPerna(perna) {
  const { entrada, alvo1, alvo2, stop } = perna;
  const compra = ehCompra(perna);
  const ganho = (alvo) => (Number.isFinite(alvo) && Number.isFinite(entrada) && entrada > 0
    ? (compra ? alvo / entrada - 1 : 1 - alvo / entrada)
    : null);
  const perda = Number.isFinite(stop) && Number.isFinite(entrada) && entrada > 0
    ? (compra ? stop / entrada - 1 : 1 - stop / entrada)
    : null;

  const aoAlvo1 = ganho(alvo1);
  const aoAlvo2 = ganho(alvo2);
  const aoStop = perda;
  // O payoff usa o alvo inicial: é o que a mesa realmente persegue primeiro.
  const payoff = Number.isFinite(aoAlvo1) && Number.isFinite(aoStop) && aoStop < 0
    ? aoAlvo1 / Math.abs(aoStop)
    : null;

  return { aoAlvo1, aoAlvo2, aoStop, payoff, compra };
}

/**
 * Situação da ideia hoje, conferida contra a série de preço.
 *
 * Percorre pregão a pregão desde a data de entrada e para no primeiro nível
 * tocado. A ordem importa: se num mesmo dia o papel furou o stop e encostou no
 * alvo, o que vale é o stop, porque é o que a mesa teria executado. Sem essa
 * regra o acompanhamento vira o histórico mais otimista possível.
 */
export function situacaoDaPerna(perna, serie) {
  /*
   * Encerramento registrado à mão vence a série, sempre.
   *
   * A mesa sai de uma posição por decisão, não só por nível tocado, e o preço
   * de saída não está no fechamento do dia. Quando o desfecho foi anotado, ele
   * É o desfecho: inferir da série por cima disso reescreveria o histórico com
   * um resultado que não aconteceu.
   */
  if (perna.fechamento?.dt) {
    const f = perna.fechamento;
    return {
      estado: f.motivo || 'manual',
      dt: f.dt,
      preco: Number.isFinite(f.preco) ? f.preco : null,
      retorno: Number.isFinite(f.retorno) ? f.retorno : null,
      dias: contarPregoes(serie, perna.data, f.dt),
      registrado: true,
    };
  }

  if (!serie?.d?.length || !Number.isFinite(perna.entrada)) return null;
  const i0 = serie.d.findIndex((dt) => dt >= perna.data);

  /*
   * "Continua aberta", dito pela mesa, vence o nível tocado.
   *
   * A inferência lê o fechamento do dia, e a mesa opera o dia inteiro: um stop
   * que o papel furou no fechamento pode não ter sido executado, e o contrário
   * também acontece. Quando alguém afirma que a posição segue de pé, o
   * documento tem de dizer isso, senão a tela discute com quem está operando.
   */
  if (perna.manterAberta) {
    const ultimo = serie.c.length - 1;
    const compra = ehCompra(perna);
    const r = compra ? serie.c[ultimo] / perna.entrada - 1 : 1 - serie.c[ultimo] / perna.entrada;
    return {
      estado: 'aberta', dt: serie.d[ultimo], preco: serie.c[ultimo],
      retorno: Number.isFinite(r) ? r : null,
      dias: i0 >= 0 ? ultimo - i0 : 0,
      forcada: true,
    };
  }
  /*
   * Ideia publicada hoje ainda não tem pregão para conferir. Isso é "em aberto,
   * zero pregões", não ausência de dado: devolver nulo aqui fazia a tela dizer
   * "sem série" numa operação recém-criada, o que se lê como defeito.
   */
  if (i0 < 0) return { estado: 'aberta', dt: serie.d[serie.d.length - 1], preco: null, retorno: null, dias: 0 };

  const compra = ehCompra(perna);
  const bateu = (preco, nivel, paraCima) => (paraCima ? preco >= nivel : preco <= nivel);

  for (let i = i0; i < serie.d.length; i++) {
    const preco = serie.c[i];
    if (!Number.isFinite(preco)) continue;
    // O retorno acompanha todo desfecho: uma ideia stopada precisa dizer quanto
    // custou, e não só que stopou.
    const resultado = (p) => (compra ? p / perna.entrada - 1 : 1 - p / perna.entrada);
    if (Number.isFinite(perna.stop) && bateu(preco, perna.stop, !compra)) {
      return { estado: 'stop', dt: serie.d[i], preco, retorno: resultado(preco), dias: i - i0 };
    }
    if (Number.isFinite(perna.alvo2) && bateu(preco, perna.alvo2, compra)) {
      return { estado: 'alvo2', dt: serie.d[i], preco, retorno: resultado(preco), dias: i - i0 };
    }
    if (Number.isFinite(perna.alvo1) && bateu(preco, perna.alvo1, compra)) {
      return { estado: 'alvo1', dt: serie.d[i], preco, retorno: resultado(preco), dias: i - i0 };
    }
  }

  const fim = serie.c.length - 1;
  const aberto = compra ? serie.c[fim] / perna.entrada - 1 : 1 - serie.c[fim] / perna.entrada;
  return { estado: 'aberta', dt: serie.d[fim], preco: serie.c[fim], retorno: aberto, dias: fim - i0 };
}

/**
 * Data em que a série tocou um nível, ou null.
 *
 * Serve ao botão de marcar desfecho à mão: quando o papel de fato passou pelo
 * stop, a data do registro é a do pregão, não a de hoje. Marcar tudo com a data
 * do clique jogaria semanas de operação para a data em que alguém lembrou de
 * anotar, e o histórico deixaria de servir para medir prazo.
 */
export function quandoTocou(perna, serie, nivel) {
  if (!serie?.d?.length || !Number.isFinite(nivel)) return null;
  const i0 = serie.d.findIndex((dt) => dt >= perna.data);
  if (i0 < 0) return null;
  const compra = ehCompra(perna);
  const paraCima = nivel > perna.entrada;
  for (let i = i0; i < serie.d.length; i++) {
    const p = serie.c[i];
    if (!Number.isFinite(p)) continue;
    if (paraCima ? p >= nivel : p <= nivel) return serie.d[i];
  }
  return null;
}

/** Retorno da perna a um preço qualquer, no sentido da operação. */
export function retornoNoPreco(perna, preco) {
  if (!Number.isFinite(preco) || !Number.isFinite(perna.entrada) || perna.entrada <= 0) return null;
  return ehCompra(perna) ? preco / perna.entrada - 1 : 1 - preco / perna.entrada;
}

export const ROTULO_ESTADO = {
  alvo1: 'Alvo inicial atingido',
  alvo2: 'Alvo final atingido',
  stop: 'Stop acionado',
  manual: 'Encerrada pela mesa',
  aberta: 'Em aberto',
};

/** Pregões entre duas datas, pela série. Fora dela, cai na conta de calendário. */
function contarPregoes(serie, de, ate) {
  if (serie?.d?.length) {
    const i0 = serie.d.findIndex((dt) => dt >= de);
    const i1 = serie.d.findLastIndex((dt) => dt <= ate);
    if (i0 >= 0 && i1 >= i0) return i1 - i0;
  }
  return Math.max(0, Math.round((Date.parse(ate) - Date.parse(de)) / 86400000));
}

// ---------------------------------------------------------------- gráficos

/**
 * Preço do papel com as faixas da operação desenhadas por cima.
 *
 * A faixa verde é onde a operação ganha, a vermelha é o risco assumido, e as
 * duas nascem da entrada. Num short elas trocam de lado sozinhas, porque são
 * calculadas do nível e não da posição na tela.
 *
 * A escala vertical precisa conter a série E todos os níveis: com a escala só
 * do preço, um alvo distante saía fora do quadro e a linha do alvo simplesmente
 * não aparecia, o que é pior do que não ter gráfico.
 */
export function graficoDeNiveis({ serie, perna, largura = 620, altura = 300, marca = MARCA }) {
  if (!serie?.c?.length) return '';
  const { entrada, alvo1, alvo2, stop } = perna;
  const compra = ehCompra(perna);

  const m = { topo: 14, dir: 92, base: 26, esq: 54 };
  const la = largura - m.esq - m.dir;
  const aa = altura - m.topo - m.base;

  const precos = serie.c.filter(Number.isFinite);
  const niveis = [entrada, alvo1, alvo2, stop].filter(Number.isFinite);
  const min = Math.min(...precos, ...niveis);
  const max = Math.max(...precos, ...niveis);
  const folga = (max - min) * 0.08 || 1;
  const baixo = min - folga;
  const alto = max + folga;

  const px = (i) => m.esq + (i / Math.max(1, serie.c.length - 1)) * la;
  const py = (v) => m.topo + aa - ((v - baixo) / (alto - baixo)) * aa;
  const preso = (v) => Math.min(m.topo + aa, Math.max(m.topo, py(v)));

  // Faixa de ganho: da entrada até o alvo final (ou o inicial, se não houver).
  const alvoLonge = Number.isFinite(alvo2) ? alvo2 : alvo1;
  const faixas = [];
  if (Number.isFinite(entrada) && Number.isFinite(alvoLonge)) {
    const y1 = preso(entrada); const y2 = preso(alvoLonge);
    faixas.push(`<rect x="${m.esq}" y="${Math.min(y1, y2).toFixed(1)}" width="${la}" height="${Math.abs(y2 - y1).toFixed(1)}" fill="rgba(14,138,95,0.08)"/>`);
  }
  if (Number.isFinite(entrada) && Number.isFinite(stop)) {
    const y1 = preso(entrada); const y2 = preso(stop);
    faixas.push(`<rect x="${m.esq}" y="${Math.min(y1, y2).toFixed(1)}" width="${la}" height="${Math.abs(y2 - y1).toFixed(1)}" fill="rgba(200,56,90,0.09)"/>`);
  }

  /*
   * Os rótulos dos níveis são afastados na vertical quando se encavalam.
   *
   * Entrada e stop costumam ficar a poucos por cento um do outro, e nessa
   * escala isso são 6 px: sem o afastamento os dois textos viram um borrão.
   */
  const marcas = [
    { v: entrada, cor: marca, txt: 'Entrada' },
    { v: alvo1, cor: ALTA, txt: 'Alvo 1' },
    { v: alvo2, cor: ALTA, txt: 'Alvo 2' },
    { v: stop, cor: BAIXA, txt: 'Stop' },
  ].filter((x) => Number.isFinite(x.v)).sort((a, b) => py(a.v) - py(b.v));

  const ALTURA_ROTULO = 13;
  marcas.forEach((marca, i) => {
    const y = preso(marca.v);
    marca.y = i && y - marcas[i - 1].y < ALTURA_ROTULO ? marcas[i - 1].y + ALTURA_ROTULO : y;
  });

  const linhasNivel = marcas.map((x) => `
    <line x1="${m.esq}" y1="${preso(x.v).toFixed(1)}" x2="${(m.esq + la).toFixed(1)}" y2="${preso(x.v).toFixed(1)}"
      stroke="${x.cor}" stroke-width="1.3" stroke-dasharray="5 4" opacity="0.9"/>
    <text x="${(m.esq + la + 7).toFixed(1)}" y="${(x.y + 3.5).toFixed(1)}" font-size="10.5" font-weight="600" fill="${x.cor}">${esc(x.txt)}</text>
    <text x="${(m.esq + la + 7).toFixed(1)}" y="${(x.y + 14).toFixed(1)}" font-size="10" fill="${TINTA3}" font-family="ui-monospace,monospace">${fmt.numero(x.v, 2)}</text>`).join('');

  const grade = [baixo, (baixo + alto) / 2, alto].map((v) => `
    <line x1="${m.esq}" y1="${py(v).toFixed(1)}" x2="${(m.esq + la).toFixed(1)}" y2="${py(v).toFixed(1)}" stroke="${RISCO}" stroke-width="1"/>
    <text x="${m.esq - 8}" y="${(py(v) + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="${TINTA3}" font-family="ui-monospace,monospace">${fmt.numero(v, 2)}</text>`).join('');

  const caminho = serie.c.map((v, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)} ${py(v).toFixed(1)}`).join(' ');

  // Marca o pregão da recomendação: separa "antes da ideia" de "depois dela".
  const iEntrada = serie.d.findIndex((dt) => dt >= perna.data);
  const marcaEntrada = iEntrada > 0 ? `
    <line x1="${px(iEntrada).toFixed(1)}" y1="${m.topo}" x2="${px(iEntrada).toFixed(1)}" y2="${m.topo + aa}"
      stroke="${marca}" stroke-width="1" stroke-dasharray="2 3" opacity="0.45"/>
    <text x="${px(iEntrada).toFixed(1)}" y="${(m.topo + 10).toFixed(1)}" text-anchor="middle" font-size="9" fill="${marca}" opacity="0.75">recomendação</text>` : '';

  const primeirosDoMes = [];
  let mesAnterior = '';
  serie.d.forEach((dt, i) => { const mes = dt.slice(0, 7); if (mes !== mesAnterior) { primeirosDoMes.push(i); mesAnterior = mes; } });
  const passo = Math.max(1, Math.ceil(primeirosDoMes.length / Math.max(2, Math.floor(la / 46))));
  /*
   * O primeiro mês do recorte quase nunca começa no dia 1, e o rótulo dele caía
   * em cima do seguinte ("fev/2mar/26" no resumo de ITLC34). Varrendo da direita
   * para a esquerda, sai o rótulo espremido, que é sempre o do mês incompleto.
   */
  let anterior = Infinity;
  const eixoX = primeirosDoMes.filter((_, k) => k % passo === 0).reverse()
    .filter((i) => { const x = px(i); if (anterior - x < 42) return false; anterior = x; return true; })
    .map((i) => `<text x="${px(i).toFixed(1)}" y="${altura - 8}" text-anchor="middle" font-size="10" fill="${TINTA3}">${esc(fmt.mesAno(serie.d[i]))}</text>`).join('');

  const ultimo = serie.c[serie.c.length - 1];
  return `<svg viewBox="0 0 ${largura} ${altura}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" font-family="Outfit,sans-serif">
    ${faixas.join('')}
    ${grade}
    ${marcaEntrada}
    <path d="${caminho}" fill="none" stroke="${marca}" stroke-width="1.9" stroke-linejoin="round"/>
    <circle cx="${px(serie.c.length - 1).toFixed(1)}" cy="${py(ultimo).toFixed(1)}" r="3.2" fill="${compra ? ALTA : BAIXA}"/>
    ${linhasNivel}
    ${eixoX}
  </svg>`;
}

// ------------------------------------------------------------- montagem

/**
 * Recorta a série para a janela do documento: seis meses antes da recomendação.
 *
 * Doze meses parecia mais informativo e não era: num papel que multiplicou no
 * ano, a subida achata o trecho recente e os quatro níveis da operação se
 * empilham no topo do quadro. O ITLC34 saiu de R$ 12 para R$ 90 e o gráfico
 * virava uma parede com quatro linhas coladas.
 */
function janela(serie, desde, meses = 6) {
  if (!serie?.d?.length) return null;
  const [a, m, dia] = desde.split('-').map(Number);
  const inicio = new Date(Date.UTC(a, m - 1 - meses, dia)).toISOString().slice(0, 10);
  const i0 = serie.d.findIndex((dt) => dt >= inicio);
  if (i0 < 0) return serie;
  return { d: serie.d.slice(i0), c: serie.c.slice(i0) };
}

/**
 * Junta a ideia guardada com o que o mercado fez desde então.
 *
 * A ideia é texto e preço digitados uma vez; tudo o mais (situação, retorno em
 * aberto, gráfico) nasce da série e se atualiza sozinho a cada abertura. É a
 * diferença entre um documento e um slide: o slide congela no dia em que foi
 * salvo, e a recomendação de MDNE3 de julho seguiu mostrando o alvo como se
 * ainda estivesse valendo depois de o papel furar o stop.
 */
export function montarTradeIdea(ideia, series = {}) {
  const pernas = (ideia.pernas || []).map((p) => {
    const perna = { ...p, data: ideia.data };
    const serie = series[p.ticker] || null;
    return {
      ...perna,
      serie,
      recorte: janela(serie, ideia.data),
      numeros: numerosDaPerna(perna),
      situacao: situacaoDaPerna(perna, serie),
      precoHoje: serie?.c?.length ? serie.c[serie.c.length - 1] : null,
      dataPreco: serie?.d?.length ? serie.d[serie.d.length - 1] : null,
    };
  });

  const ehLongShort = pernas.length === 2;
  const comprada = pernas.find((p) => p.numeros.compra) || pernas[0];
  const vendida = pernas.find((p) => !p.numeros.compra);

  /*
   * Num long e short o resultado é a diferença entre as pernas, não a soma dos
   * retornos de cada papel: quem monta a operação fica neutro em mercado e
   * ganha o spread. Somar os dois lados como se fossem duas posições separadas
   * é o erro clássico, e dobra o retorno aparente.
   */
  let spread = null;
  const registrados = pernas.filter((p) => p.situacao?.registrado && Number.isFinite(p.situacao.retorno));
  if (Number.isFinite(ideia.resultado?.retorno)) {
    /*
     * Resultado anotado no nível da operação.
     *
     * Num long e short o que a mesa apura é o conjunto, e repartir esse número
     * entre as duas pontas para caber no modelo seria inventar dois resultados
     * que ninguém mediu. Quando só o total existe, é só o total que aparece.
     */
    spread = ideia.resultado.retorno;
  } else if (registrados.length === pernas.length && pernas.length) {
    // Todas as pontas anotadas: o resultado é a soma do que a mesa registrou.
    spread = registrados.reduce((a, p) => a + p.situacao.retorno, 0);
  } else if (ehLongShort && Number.isFinite(comprada?.entrada) && Number.isFinite(vendida?.entrada)) {
    /*
     * Cada ponta é marcada onde ela realmente parou.
     *
     * Uma perna que stopou saiu naquele preço; continuar marcando-a a mercado
     * supõe que a mesa ignorou o próprio stop. No long e short de ITLC34 contra
     * MSFT34 a diferença não é acadêmica: a comprada stopou a R$ 80,25 em 19/08
     * e o papel seguiu caindo até R$ 75,11, o que inflava a perda da operação de
     * 7,6% para 13,5% de mentira.
     */
    const marcado = (p) => (p.situacao && p.situacao.estado !== 'aberta' && Number.isFinite(p.situacao.preco)
      ? p.situacao.preco
      : p.precoHoje);
    const pc = marcado(comprada);
    const pv = marcado(vendida);
    if (Number.isFinite(pc) && Number.isFinite(pv)) spread = (pc / comprada.entrada - 1) + (1 - pv / vendida.entrada);
  }

  const titulo = ehLongShort
    ? `${comprada.ticker} × ${vendida.ticker}`
    : pernas.map((p) => p.ticker).join(' ');

  return {
    ...ideia,
    pernas,
    ehLongShort,
    comprada,
    vendida,
    spread,
    titulo,
    subtitulo: ehLongShort ? 'Long e Short' : (pernas[0]?.numeros.compra ? 'Compra' : 'Venda'),
  };
}

// -------------------------------------------------------------- páginas

const DISCLAIMER = `Este documento foi elaborado pelo analista Eduardo Augusto Stumpp Curvo unicamente para uso do
destinatário original, e tem como objetivo somente informar os investidores, não constituindo oferta de compra ou de
venda de nenhum título ou valor mobiliário nele contido. As decisões de investimento e as estratégias financeiras devem
ser tomadas pelo próprio leitor. O analista elabora o presente relatório de forma independente, e o seu conteúdo não
pode ser copiado, reproduzido ou distribuído, no todo ou em parte, a terceiros, sem prévia e expressa autorização.
Todas as informações aqui utilizadas foram redigidas com base em informações públicas, de fontes consideradas
fidedignas. Embora tenham sido tomadas todas as medidas razoáveis para assegurar que as informações aqui contidas não
são incertas ou equívocas no momento de sua publicação, o analista não responde pela veracidade do conteúdo.
Em observância aos Artigos 20 e 21 da Resolução CVM nº 20/2021, o analista Eduardo Augusto Stumpp Curvo declara que:
(i) é inteiramente responsável pelas informações e afirmações contidas neste relatório de análise;
(ii) as recomendações aqui contidas refletem única e exclusivamente sua opinião pessoal sobre as companhias analisadas
e seus valores mobiliários, e foram elaboradas de forma independente e autônoma;
(iii) as informações, opiniões, estimativas e projeções contidas neste documento referem-se à data presente e estão
sujeitas a mudanças, não implicando necessariamente a obrigação de qualquer comunicação de atualização ou revisão;
(iv) declara não possuir qualquer vínculo, interesse financeiro direto ou indireto, ou qualquer outra situação que
possa comprometer sua imparcialidade ou configurar conflito de interesses em relação aos valores mobiliários
mencionados neste relatório. Caso haja alteração relevante nesse sentido, compromete-se a divulgar tal informação de
maneira clara e com o devido destaque no disclaimer dos relatórios de análise subsequentes. Para mais informações
consulte a Resolução CVM nº 20, de 25 de fevereiro de 2021, e o Código de Conduta da Apimec para o Analista de Valores
Mobiliários. Este relatório é destinado exclusivamente ao cliente que o contratou. A sua reprodução ou distribuição não
autorizada, sob qualquer forma, no todo ou em parte, implicará nas sanções cíveis e criminais cabíveis, incluindo a
obrigação de reparação de todas as perdas e danos causados, nos termos da Lei nº 9.610/98 e demais aplicáveis.`;

function moldura({ titulo = '', sub = '', corpo, numero, total, escura = false }) {
  return `<section class="rel-pagina ti-pagina${escura ? ' ti-escura' : ''}">
    ${titulo ? `<div class="rel-topo"><h2>${esc(titulo)}</h2>${sub ? `<div class="rel-sub">${esc(sub)}</div>` : ''}</div><div class="rel-regua"></div>` : ''}
    <div class="rel-corpo">${corpo}</div>
    <div class="rel-rodape"><span>TRADE IDEAS</span><span class="rel-num">${numero}/${total}</span></div>
  </section>`;
}

// ------------------------------------------------------------ documento

/*
 * O documento da operação, na identidade do Prisma.
 *
 * O conteúdo é o do deck de PowerPoint que a casa publicava, página por página:
 * capa, operação recomendada, racional, um resumo por ativo e o disclaimer. A
 * roupa é a da plataforma: Quantico em caixa alta nos títulos, ciano como
 * acento, canto chanfrado e a peça do prisma na capa, com número em fonte mono
 * como no resto do Prisma.
 *
 * Em 14/09/2026 o documento chegou a reproduzir o deck ao pixel, com as fotos e
 * a Plus Jakarta Sans do modelo; no mesmo dia a mesa pediu a identidade nova com
 * o mesmo conteúdo. Daquela rodada ficou o que independe do visual: o gráfico
 * nasce da série da B3 em vez de print colado (o deck da UGPA3 saiu com "Ativo:
 * B3SA3", sobra do anterior), a letra encolhe medindo, e o disclaimer é o texto
 * do modelo, como está.
 */
const IMG_DOCUMENTO = '/app/img/trade-ideas';
const ANALISTA_PADRAO = 'Eduardo Augusto Stumpp Curvo, CNPI';

/*
 * Texto jurídico copiado do modelo como está, inclusive a numeração que alterna
 * (i) e (II): mudar redação de disclaimer é assunto de compliance, não de
 * diagramação.
 */
const DISCLAIMER_TRADE_IDEAS = [
  ['', 'Este documento foi elaborado pelo analista Eduardo Augusto Stumpp Curvo unicamente para uso do destinatário original, e tem como objetivo somente informar os investidores, não constituindo oferta de compra ou de venda de nenhum título ou valor mobiliário contido neste relatório. As decisões de investimentos e estratégias financeiras devem ser realizadas pelo próprio leitor. O analista elabora o presente relatório de forma independente, e o conteúdo do mesmo não pode ser copiado, reproduzido ou distribuído, no todo ou em parte, a terceiros, sem prévia e expressa autorização. Todas as informações utilizadas neste documento foram redigidas com base em informações públicas, de fontes consideradas fidedignas. Embora tenham sido tomadas todas as medidas razoáveis para assegurar que as informações aqui contidas não são incertas ou equívocas no momento de sua publicação, o analista não responde pela veracidade das informações do conteúdo. Em observância aos Artigos 20 e 21 da Resolução CVM nº 20/2021, o analista Eduardo Augusto Stumpp Curvo declara que:'],
  ['(i)', 'É inteiramente responsável pelas informações e afirmações contidas neste relatório de análise;'],
  ['(II)', 'As recomendações contidas neste relatório refletem única e exclusivamente sua opinião pessoal sobre a companhia analisada e seus valores mobiliários e foram elaborados de forma independente e autônoma;'],
  ['(III)', 'Que as informações, opiniões, estimativas e projeções contidas neste documento referem-se à data presente e estão sujeitas a mudanças, não implicando necessariamente na obrigação de qualquer comunicação no sentido de atualização ou revisão com respeito a tal mudança;'],
  ['(IV)', 'Declaro que não possuo qualquer vínculo, interesse financeiro direto ou indireto, ou qualquer outra situação que possa comprometer minha imparcialidade ou configurar conflito de interesses em relação aos valores mobiliários mencionados neste relatório. Caso haja qualquer alteração relevante neste sentido, comprometo-me a divulgar tal informação de maneira clara e com o devido destaque no disclaimer dos relatórios de análise subsequentes.'],
  ['', 'Para mais informações consulte a Resolução CVM nº 20, de 25 de fevereiro de 2021, e também o Código de Conduta da Apimec para o Analista de Valores Mobiliários. Este relatório é destinado exclusivamente ao cliente que o contratou. A sua reprodução ou distribuição não autorizada, sob qualquer forma, no todo ou em parte, implicará em sanções cíveis e criminais cabíveis, incluindo a obrigação de reparação de todas as perdas e danos causados, nos termos da Lei nº 9.610/98 e de outras aplicáveis.'],
];

const NIVEIS_DO_DOCUMENTO = [
  ['entrada', 'Preço limite de entrada'],
  ['alvo1', 'Preço-alvo inicial'],
  ['alvo2', 'Preço-alvo final'],
  ['stop', 'Stop loss'],
];
const RETORNO_DO_NIVEL = { alvo1: 'aoAlvo1', alvo2: 'aoAlvo2', stop: 'aoStop' };

const doisDigitos = (n) => String(n).padStart(2, '0');
const paragrafosDe = (texto) => String(texto || '').split(/\n+/).map((t) => t.trim()).filter(Boolean);

/*
 * Letra que cabe na caixa, medida no navegador.
 *
 * Um documento de slide tem caixa fixa, e no deck quem digitava encolhia a letra
 * à mão. Aqui o texto sai no corpo cheio e esta função encolhe, meio pixel por
 * vez, só a caixa que transborda. Estimar pelo número de caracteres foi tentado
 * e errava justamente no texto longo: com 1.344 caracteres de histórico a conta
 * pedia 15,5 px e o texto ainda passava da caixa, cortado sem aviso, porque a
 * caixa esconde o que sobra. Medir não erra.
 *
 * Devolve o nome das caixas que não couberam nem no corpo mínimo: aí o texto é
 * longo demais para a página, e o que cortar é decisão do analista. A função
 * não usa nada de fora dela porque o script de PDF a injeta na página.
 */
export function ajustarTextosDoDocumento(raiz) {
  const naoCouberam = [];
  for (const caixa of raiz.querySelectorAll('[data-cabe]')) {
    const alvo = caixa.querySelector('[data-corpo]') || caixa;
    const minimo = Number(caixa.dataset.minimo);
    let corpo = Number(caixa.dataset.cheio);
    alvo.style.fontSize = `${corpo}px`;
    while (caixa.scrollHeight > caixa.clientHeight + 1 && corpo > minimo) {
      corpo = Math.max(minimo, corpo - 0.5);
      alvo.style.fontSize = `${corpo}px`;
    }
    if (caixa.scrollHeight > caixa.clientHeight + 1) naoCouberam.push(caixa.dataset.cabe);
  }
  return naoCouberam;
}

/*
 * O prisma da marca, desenhado aqui e não puxado do sprite.
 *
 * O PDF gerado por script abre a página fora do app, onde o sprite do
 * index.html não existe. Os gradientes têm id próprio para não disputar com os
 * do sprite quando o documento é pré-visualizado dentro do painel, e no fundo
 * claro o feixe de luz é marinho, senão some.
 */
function logoPrisma({ claro = false } = {}) {
  const sufixo = claro ? 'c' : 'e';
  const feixe = claro ? '#202456' : '#ffffff';
  return `<svg class="td-logo-icone" viewBox="0 0 32 32" aria-hidden="true">
    <defs>
      <linearGradient id="td-pr-esq" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#7d8bff"/><stop offset="100%" stop-color="#3d47b8"/></linearGradient>
      <linearGradient id="td-pr-dir" x1="1" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2b3080"/><stop offset="100%" stop-color="#171b4d"/></linearGradient>
      <linearGradient id="td-pr-feixe-${sufixo}" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${feixe}" stop-opacity="0"/><stop offset="100%" stop-color="${feixe}" stop-opacity="1"/></linearGradient>
    </defs>
    <path d="M0 13.5H10.7" stroke="url(#td-pr-feixe-${sufixo})" stroke-width="1.7" stroke-linecap="round" fill="none"/>
    <path d="M16 3.5 3.8 26.5H16Z" fill="url(#td-pr-esq)"/>
    <path d="M16 3.5 28.2 26.5H16Z" fill="url(#td-pr-dir)"/>
    <path d="M16 3.5 28.2 26.5H3.8Z" fill="none" stroke="#8f9bff" stroke-width="1.5" stroke-linejoin="round" stroke-opacity=".55"/>
    <path d="M16 3.5V26.5" stroke="#a7b1ff" stroke-width="0.9" stroke-opacity=".35"/>
    <path d="M10.7 13.5 22.9 16.5" stroke="${claro ? '#202456' : '#ffffff'}" stroke-width="1" stroke-opacity=".5" stroke-linecap="round"/>
    <g stroke-width="1.5" stroke-linecap="round" fill="none">
      <path d="M22.9 16.5 32 11.6" stroke="#5c6bf5"/><path d="M22.9 16.5 32 13.8" stroke="#4ea8f5"/>
      <path d="M22.9 16.5 32 16.1" stroke="#35d6a4"/><path d="M22.9 16.5 32 18.4" stroke="#e3b341"/>
      <path d="M22.9 16.5 32 20.7" stroke="#ff6b7a"/>
    </g>
  </svg>`;
}

const marcaPrisma = (claro) => `<div class="td-marca">${logoPrisma({ claro })}<b>prisma</b></div>`;
const ladoDe = (p) => (p.numeros.compra ? 'compra' : 'venda');
const chipDoLado = (p) => `<span class="td-lado ${ladoDe(p)}">${p.numeros.compra ? 'Compra' : 'Venda'}</span>`;

/** Moldura das páginas internas: cabeçalho com régua, corpo e rodapé com a marca. */
function paginaDoDocumento({ numero, eyebrow = 'Trade Ideas', titulo, lateral = '', corpo, classe = '' }) {
  return `<section class="rel-pagina td-pagina${classe ? ` ${classe}` : ''}">
    <header class="td-cabeca">
      <div><span class="td-eyebrow">${esc(eyebrow)}</span><h2 class="td-titulo">${titulo}</h2></div>
      ${lateral ? `<div class="td-cabeca-lateral">${lateral}</div>` : ''}
    </header>
    <div class="td-regua"></div>
    <div class="td-corpo">${corpo}</div>
    <footer class="td-rodape">${marcaPrisma(true)}<span class="td-rodape-txt">Trade Ideas</span><span class="td-num">${doisDigitos(numero)}</span></footer>
  </section>`;
}

function capaDoDocumento(d) {
  return `<section class="rel-pagina td-pagina td-capa">
    <img class="td-capa-arte" src="${IMG_DOCUMENTO}/capa-prisma.jpg" alt="">
    <div class="td-capa-topo">${marcaPrisma(false)}</div>
    <div class="td-capa-miolo">
      <span class="td-selo">Operação recomendada</span>
      <h1 class="td-capa-titulo">Trade <span>Ideas</span></h1>
    </div>
    <dl class="td-capa-ficha">
      <div><dt>Data</dt><dd class="td-mono">${esc(fmt.data(d.data))}</dd></div>
      <div><dt>Perfil de risco</dt><dd>${esc(d.perfil || 'Agressivo')}</dd></div>
      <div><dt>Analista</dt><dd>${esc(d.analista || ANALISTA_PADRAO)}</dd></div>
    </dl>
  </section>`;
}

function paginaOperacao(d, n) {
  const duas = d.pernas.length > 1;
  const linhas = d.pernas.map((p) => `<tr>
      <td class="td-mono td-ticker">${esc(p.ticker || '–')}</td>
      <td>${chipDoLado(p)}</td>
      <td class="td-mono">${esc(fmt.data(d.data))}</td>
    </tr>`).join('');

  // Nível sem preço fica fora: "Preço-alvo final: –" em documento de cliente parece erro.
  const cartoes = d.pernas.map((p) => `<article class="td-cartao td-reco ${ladoDe(p)}">
      <div class="td-reco-cabeca">
        <div><b class="td-mono">${esc(p.ticker || '–')}</b>${p.nome ? `<span>${esc(p.nome)}</span>` : ''}</div>
        ${chipDoLado(p)}
      </div>
      <div class="td-niveis">${NIVEIS_DO_DOCUMENTO.filter(([campo]) => Number.isFinite(p[campo]))
        .map(([campo, rotulo]) => {
          const retorno = p.numeros[RETORNO_DO_NIVEL[campo]];
          return `<div class="td-nivel td-nivel-${campo}"><span>${rotulo}</span><b class="td-mono">${esc(fmt.moeda(p[campo]))}</b>${
            Number.isFinite(retorno) ? `<small class="td-nivel-pct">${campo === 'stop' ? 'Risco' : 'Potencial'} ${esc(fmt.pct(retorno, 2))}</small>` : ''
          }</div>`;
        }).join('')}</div>
    </article>`).join('');

  return paginaDoDocumento({
    numero: n,
    titulo: 'Operação recomendada',
    lateral: d.ehLongShort ? '<span class="td-tipo">Long &amp; Short</span>' : '',
    classe: duas ? 'td-duas' : '',
    corpo: `<table class="td-tabela">
        <thead><tr><th>${duas ? 'Ativos' : 'Ativo'}</th><th>Operação</th><th>Data de entrada</th></tr></thead>
        <tbody>${linhas}</tbody>
      </table>
      <h3 class="td-secao">Recomendação</h3>
      <div class="td-recos">${cartoes}</div>`,
  });
}

function paginaRacional(d, n) {
  const paragrafos = paragrafosDe(d.racional);
  return paginaDoDocumento({
    numero: n,
    titulo: 'Racional da recomendação',
    corpo: `<div class="td-racional" data-cabe="racional" data-cheio="20" data-minimo="13">
        <div data-corpo style="font-size:20px">${paragrafos.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
      </div>`,
  });
}

function paginaResumo(p, n) {
  const paragrafos = paragrafosDe(p.historico);
  const temSerie = p.recorte?.c?.length > 1;
  return paginaDoDocumento({
    numero: n,
    eyebrow: 'Resumo',
    titulo: `<span class="td-titulo-ticker">${esc(p.ticker || '–')}</span>${p.nome ? ` ${esc(p.nome)}` : ''}`,
    lateral: chipDoLado(p),
    corpo: `<div class="td-resumo">
        <figure class="td-cartao td-grafico">
          <figcaption>Preço e níveis da operação</figcaption>
          <div class="td-grafico-svg">${temSerie
            ? graficoDeNiveis({ serie: p.recorte, perna: p, largura: 620, altura: 360 })
            : `<div class="td-sem-grafico">Sem série de preço de ${esc(p.ticker || 'ativo')} para desenhar o gráfico.</div>`}</div>
          ${temSerie ? `<p class="td-fonte">Fechamento diário da B3${p.dataPreco ? `, até ${esc(fmt.data(p.dataPreco))}` : ''}.</p>` : ''}
        </figure>
        <div class="td-historico" data-cabe="histórico de ${esc(p.ticker || 'ativo')}" data-cheio="17.5" data-minimo="12">
          <h3 class="td-secao">Histórico da companhia</h3>
          <div data-corpo style="font-size:17.5px">${paragrafos.length
            ? paragrafos.map((t) => `<p>${esc(t)}</p>`).join('')
            : '<p class="td-vazio">Sem histórico cadastrado.</p>'}</div>
        </div>
      </div>`,
  });
}

function paginaDisclaimerDoDocumento(n) {
  return paginaDoDocumento({
    numero: n,
    titulo: 'Disclaimer',
    corpo: `<div class="td-disclaimer" data-cabe="disclaimer" data-cheio="13.5" data-minimo="10.5">
        <div data-corpo style="font-size:13.5px">${DISCLAIMER_TRADE_IDEAS.map(([marca, texto]) => `<p>${marca ? `<b>${marca}</b> ` : ''}${esc(texto)}</p>`).join('')}</div>
      </div>`,
  });
}

/** Disclaimer na moldura da plataforma, usado pelo documento de resultados. */
function paginaDisclaimer(d, n, total) {
  return moldura({
    titulo: 'Disclaimer',
    numero: n,
    total,
    corpo: `<div class="ti-disclaimer">${esc(DISCLAIMER).replace(/\n/g, ' ')}</div>`,
  });
}

/** O documento inteiro, em páginas 16:9: long, short ou long e short. */
export function paginasDaTradeIdea(d) {
  if (!d?.pernas?.length) {
    return '<section class="rel-pagina"><div class="rel-corpo"><p class="rel-texto">Operação sem nenhuma perna cadastrada.</p></div></section>';
  }

  // A capa conta como página 1, como no deck, e a numeração visível começa em 02.
  let n = 1;
  const paginas = [capaDoDocumento(d), paginaOperacao(d, ++n)];
  if (paragrafosDe(d.racional).length) paginas.push(paginaRacional(d, ++n));
  for (const p of d.pernas) paginas.push(paginaResumo(p, ++n));
  paginas.push(paginaDisclaimerDoDocumento(++n));
  return paginas.join('');
}

// ------------------------------------------------ resultados para o cliente

/*
 * A língua de quem recebe a recomendação, não a de quem opera.
 *
 * "Stop acionado", "alvo inicial atingido", R/R e pregões são vocabulário de
 * mesa. Para o cliente a pergunta é mais curta: a recomendação deu dinheiro ou
 * não, e como ela terminou.
 */
export const DESFECHO_SIMPLES = {
  alvo1: 'Atingiu o alvo',
  alvo2: 'Atingiu o alvo final',
  stop: 'Saiu no stop',
  manual: 'Encerrada pela mesa',
};

/** Nome da operação em palavras: "Compra de BEEF3", "Long ITUB4 · Short BBAS3". */
export function nomeDaOperacao(d) {
  if (d.ehLongShort) return `Long ${d.comprada?.ticker || ''} · Short ${d.vendida?.ticker || ''}`;
  const p = d.pernas[0];
  return `${p?.numeros?.compra ? 'Compra' : 'Venda'} de ${p?.ticker || ''}`;
}

/*
 * Estado da operação INTEIRA, não da primeira perna.
 *
 * A lista lia só a perna de índice zero. Num long e short isso fechava a
 * operação quando a ponta comprada saía, mesmo com a vendida ainda aberta, e
 * datava a saída pelo dia da primeira ponta: ITLC34 contra MSFT34 aparecia
 * encerrada em 19/08, e a MSFT34 só saiu em 28/08. A operação termina quando a
 * última ponta sai, e é essa a data que vale.
 *
 * `estimada` marca a saída que ninguém registrou: a série viu o nível rompido
 * e a tela inferiu pelo fechamento. Para a mesa isso é um atalho; num material
 * de cliente precisa estar dito.
 */
export function itemDoPlacar(d) {
  const situacoes = d.pernas.map((p) => p.situacao).filter(Boolean);
  const registradaNoTodo = Number.isFinite(d.resultado?.retorno);
  const aberta = !registradaNoTodo
    && (!situacoes.length || situacoes.length < d.pernas.length || situacoes.some((s) => !s.estado || s.estado === 'aberta'));

  let estado = 'aberta';
  let saida = null;
  if (registradaNoTodo) {
    estado = d.resultado.motivo || 'manual';
    saida = d.resultado.dt || null;
  } else if (!aberta) {
    const estados = [...new Set(situacoes.map((s) => s.estado))];
    // Pontas com desfechos diferentes: vale o mais conservador para contar ao cliente.
    estado = estados.length === 1 ? estados[0]
      : ['stop', 'manual', 'alvo1', 'alvo2'].find((e) => estados.includes(e)) || 'manual';
    saida = situacoes.map((s) => s.dt).filter(Boolean).sort().at(-1) || null;
  }

  const valor = Number.isFinite(d.spread) ? d.spread : situacoes[0]?.retorno;
  const dias = aberta
    ? (situacoes[0]?.dias ?? null)
    : Math.max(...situacoes.map((s) => (Number.isFinite(s.dias) ? s.dias : 0)));

  return {
    nome: nomeDaOperacao(d),
    tipo: d.subtitulo,
    estado,
    aberta,
    valor: Number.isFinite(valor) ? valor : null,
    saida,
    dias: Number.isFinite(dias) ? dias : null,
    estimada: !aberta && !registradaNoTodo && !situacoes.every((s) => s.registrado),
    desfecho: aberta ? 'Em andamento' : (DESFECHO_SIMPLES[estado] || 'Encerrada'),
  };
}

/*
 * O valor de referência do lucro acumulado: o mesmo em cada recomendação.
 *
 * Constante e escrito ao lado do número sempre, porque lucro em reais sem o
 * ticket não quer dizer nada.
 */
export const TICKET_DO_PLACAR = 10000;

/**
 * Tudo que a apresentação e o PDF de resultados mostram, calculado uma vez.
 * @param montadas ideias já passadas por `montarTradeIdea`
 */
export function resumoDoPlacar(montadas) {
  const itens = montadas.map((d) => ({ id: d.id, data: d.data, d, ...itemDoPlacar(d) }));
  const encerradas = itens.filter((x) => !x.aberta);
  const comValor = encerradas.filter((x) => x.valor !== null);
  const ganhos = comValor.filter((x) => x.valor >= 0);
  const perdas = comValor.filter((x) => x.valor < 0);
  const media = (l) => (l.length ? l.reduce((a, x) => a + x.valor, 0) / l.length : null);
  const abertas = itens.filter((x) => x.aberta)
    .sort((a, b) => (b.valor ?? -Infinity) - (a.valor ?? -Infinity));

  const inicios = itens.map((x) => x.data).filter(Boolean).sort();
  const fins = [
    ...encerradas.map((x) => x.saida),
    ...abertas.flatMap((x) => x.d.pernas.map((p) => p.situacao?.dt)),
  ].filter(Boolean).sort();

  /*
   * Lucro acumulado em reais, com o mesmo valor em cada recomendação.
   *
   * O painel da mesa soma as porcentagens, e para a mesa serve. Para cliente,
   * "+39%" se lê como rentabilidade e não é a de ninguém: as operações ficaram
   * abertas ao mesmo tempo, então o mesmo dinheiro nunca passou de uma para a
   * outra. Em reais a soma é verdadeira, é o lucro de quem pôs o mesmo valor em
   * cada recomendação, e a curva tem exatamente o mesmo desenho. O pico de
   * posições abertas juntas vai junto, para ninguém dividir o total por um
   * ticket só. Num long e short o ticket vale para cada ponta, e o resultado da
   * casa já é a soma das duas.
   */
  const lucroPorDia = new Map();
  for (const x of comValor) {
    if (x.saida) lucroPorDia.set(x.saida, (lucroPorDia.get(x.saida) || 0) + x.valor * TICKET_DO_PLACAR);
  }
  let somaEmReais = 0;
  const pontosDoAcumulado = [...lucroPorDia.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dt, lucro]) => ({ dt, lucro, acumulado: (somaEmReais += lucro) }));

  // No mesmo dia a entrada conta antes da saída: o pico erra para cima, nunca para baixo.
  const movimentos = itens.flatMap((x) => {
    const pontas = x.d.pernas.length || 1;
    return [
      ...(x.data ? [[x.data, pontas]] : []),
      ...(!x.aberta && x.saida ? [[x.saida, -pontas]] : []),
    ];
  }).sort((a, b) => a[0].localeCompare(b[0]) || b[1] - a[1]);
  let abertasJuntas = 0;
  let picoDePosicoes = 0;
  for (const [, n] of movimentos) {
    abertasJuntas += n;
    picoDePosicoes = Math.max(picoDePosicoes, abertasJuntas);
  }

  return {
    total: itens.length,
    // Ordenadas, nunca filtradas: todas as encerradas entram.
    ranking: [...comValor].sort((a, b) => b.valor - a.valor),
    abertas,
    semResultado: encerradas.length - comValor.length,
    acertos: ganhos.length,
    taxa: comValor.length ? ganhos.length / comValor.length : null,
    media: media(comValor),
    ganhoMedio: media(ganhos),
    perdaMedia: media(perdas),
    estimadas: comValor.filter((x) => x.estimada).length,
    periodo: { de: inicios[0] || null, ate: fins.at(-1) || inicios.at(-1) || null },
    acumulado: {
      ticket: TICKET_DO_PLACAR,
      de: inicios[0] || null,
      pontos: pontosDoAcumulado,
      total: somaEmReais,
      operacoes: comValor.filter((x) => x.saida).length,
      picoDePosicoes,
    },
  };
}

/*
 * A frase que resume o placar, sem adjetivo.
 *
 * Material que vai para cliente não pode escolher o ângulo: diz quantas deram
 * lucro, quanto, quantas deram prejuízo, quanto, e a média. O leitor tira a
 * conclusão.
 */
export function leituraDoPlacar(r) {
  const n = r.ranking.length;
  if (!n) return 'Nenhuma recomendação encerrada ainda.';
  const perdas = n - r.acertos;
  let texto = `De ${n} ${n === 1 ? 'recomendação encerrada' : 'recomendações encerradas'}, ${r.acertos} ${r.acertos === 1 ? 'terminou' : 'terminaram'} no lucro`;
  if (r.acertos && Number.isFinite(r.ganhoMedio)) texto += `, com ganho médio de ${fmt.pct(r.ganhoMedio, 1)}`;
  if (perdas) texto += `, e ${perdas} no prejuízo${Number.isFinite(r.perdaMedia) ? `, com perda média de ${fmt.pct(r.perdaMedia, 1)}` : ''}`;
  texto += '.';
  if (Number.isFinite(r.media)) texto += ` Na média, cada recomendação encerrada rendeu ${fmt.pct(r.media, 1)}.`;
  if (r.abertas.length) texto += ` ${r.abertas.length} ${r.abertas.length === 1 ? 'segue' : 'seguem'} em andamento e ${r.abertas.length === 1 ? 'não entra' : 'não entram'} nessa conta.`;
  return texto;
}

/** O que o lucro acumulado é e o que ele não é, com as mesmas palavras na tela e no PDF. */
export function notaDoAcumulado(r) {
  const a = r.acumulado;
  if (!a?.pontos.length) return '';
  const ticket = fmt.moeda(a.ticket, true);
  const quais = a.operacoes === 1 ? 'da única recomendação encerrada' : `das ${a.operacoes} recomendações encerradas`;
  const pico = a.picoDePosicoes === 1
    ? `1 posição de ${ticket} ficou aberta`
    : `${a.picoDePosicoes} posições de ${ticket} ficaram abertas ao mesmo tempo`;
  return `Soma do resultado ${quais}, com ${ticket} em cada uma (em cada ponta, nas de long e short), `
    + `lançada na data de saída. Não é a rentabilidade de uma carteira: no pico, ${pico}.`;
}

/**
 * O acumulado dia a dia, para o gráfico da tela, que desenha por índice.
 *
 * Entre uma saída e outra o valor fica parado, porque o resultado só existe no
 * fechamento; com um ponto por dia corrido o eixo vira calendário e quatro
 * saídas no mesmo pregão viram um degrau só.
 */
export function serieDiariaDoAcumulado(a) {
  if (!a?.pontos.length || !a.de) return { datas: [], valores: [] };
  const porDia = new Map(a.pontos.map((p) => [p.dt, p.acumulado]));
  const datas = [];
  const valores = [];
  let atual = 0;
  const fim = Date.parse(`${a.pontos.at(-1).dt}T12:00:00Z`);
  for (let t = Date.parse(`${a.de}T12:00:00Z`); t <= fim; t += 864e5) {
    const dt = new Date(t).toISOString().slice(0, 10);
    if (porDia.has(dt)) atual = porDia.get(dt);
    datas.push(dt);
    valores.push(atual);
  }
  return { datas, valores };
}

// Escala com números redondos (1, 2, 2,5 e 5 vezes potência de dez), como a do charts.js.
function passoRedondo(bruto) {
  const base = 10 ** Math.floor(Math.log10(Math.abs(bruto) || 1));
  const n = bruto / base;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * base;
}

/** Rosca de acertos para o documento: lucro contra prejuízo, com a taxa no centro. */
export function donutDoPlacar(r, { tamanho = 230 } = {}) {
  const n = r.ranking.length;
  if (!n) return '';
  const perdas = n - r.acertos;
  const c = tamanho / 2;
  const espessura = tamanho * 0.13;
  const raio = c - espessura / 2 - 2;
  const volta = 2 * Math.PI * raio;
  // Um fio de papel entre as duas fatias, só quando as duas existem.
  const fio = r.acertos && perdas ? 4 : 0;
  const fatia = (quantas, antes, cor) => (quantas > 0 ? `<circle cx="${c}" cy="${c}" r="${raio.toFixed(2)}" fill="none"
      stroke="${cor}" stroke-width="${espessura.toFixed(2)}"
      stroke-dasharray="${Math.max(0, (quantas / n) * volta - fio).toFixed(2)} ${volta.toFixed(2)}"
      stroke-dashoffset="${(-(antes / n) * volta - fio / 2).toFixed(2)}" transform="rotate(-90 ${c} ${c})"/>` : '');
  return `<svg viewBox="0 0 ${tamanho} ${tamanho}" width="${tamanho}" height="${tamanho}" font-family="Outfit,sans-serif">
    ${fatia(r.acertos, 0, ALTA)}
    ${fatia(perdas, r.acertos, BAIXA)}
    <text x="${c}" y="${(c + tamanho * 0.05).toFixed(1)}" text-anchor="middle" font-size="${Math.round(tamanho * 0.2)}"
      font-weight="700" fill="${MARCA}" style="font-family:var(--mono)">${fmt.pct(r.taxa, 0, false)}</text>
    <text x="${c}" y="${(c + tamanho * 0.15).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="600"
      letter-spacing="1.5" fill="${TINTA3}">NO LUCRO</text>
  </svg>`;
}

/**
 * Lucro acumulado em degrau, para o documento.
 *
 * O eixo é o calendário, não a ordem das operações: um mês sem saída aparece
 * parado, que é o que ele foi. Ligar uma saída à outra com reta inventaria um
 * ganho no meio do caminho.
 */
export function graficoDoAcumulado(a, { largura = 900, altura = 290 } = {}) {
  if (!a?.pontos.length || !a.de) return '';
  const m = { topo: 14, dir: 16, base: 30, esq: 82 };
  const la = largura - m.esq - m.dir;
  const aa = altura - m.topo - m.base;

  const t0 = Date.parse(`${a.de}T12:00:00Z`);
  const t1 = Math.max(t0 + 864e5, Date.parse(`${a.pontos.at(-1).dt}T12:00:00Z`));
  const px = (dt) => m.esq + ((Date.parse(`${dt}T12:00:00Z`) - t0) / (t1 - t0)) * la;

  const valores = [0, ...a.pontos.map((p) => p.acumulado)];
  const menor = Math.min(...valores);
  const maior = Math.max(...valores);
  const passo = passoRedondo((maior - menor) / 4 || 1000);
  const baixo = Math.floor(menor / passo) * passo;
  const alto = Math.max(baixo + passo, Math.ceil((maior + (maior - menor) * 0.06) / passo) * passo);
  const py = (v) => m.topo + aa - ((v - baixo) / (alto - baixo)) * aa;

  let caminho = `M${m.esq} ${py(0).toFixed(1)}`;
  for (const p of a.pontos) caminho += ` H${px(p.dt).toFixed(1)} V${py(p.acumulado).toFixed(1)}`;

  const grade = [];
  for (let k = 0; baixo + k * passo <= alto + passo / 2; k++) {
    const v = baixo + k * passo;
    const y = py(v);
    grade.push(`<line x1="${m.esq}" y1="${y.toFixed(1)}" x2="${m.esq + la}" y2="${y.toFixed(1)}"
      stroke="${Math.abs(v) < 1e-9 ? '#c3c9dd' : RISCO}" stroke-width="1"/>
      <text x="${m.esq - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="${TINTA3}"
        style="font-family:var(--mono)">${esc(fmt.moeda(v, true))}</text>`);
  }

  const meses = [];
  const primeiro = new Date(t0);
  for (let k = 1; ; k++) {
    const t = Date.UTC(primeiro.getUTCFullYear(), primeiro.getUTCMonth() + k, 1, 12);
    if (t > t1) break;
    meses.push(new Date(t).toISOString().slice(0, 10));
  }
  const eixoX = meses.map((dt) => `<line x1="${px(dt).toFixed(1)}" y1="${m.topo}" x2="${px(dt).toFixed(1)}" y2="${m.topo + aa}"
      stroke="${RISCO}" stroke-width="1" stroke-dasharray="2 4"/>
    <text x="${px(dt).toFixed(1)}" y="${altura - 9}" text-anchor="middle" font-size="11" fill="${TINTA3}">${esc(fmt.mesAno(dt))}</text>`).join('');

  const marcas = a.pontos.map((p) => `<circle cx="${px(p.dt).toFixed(1)}" cy="${py(p.acumulado).toFixed(1)}" r="3.8"
      fill="${p.lucro >= 0 ? ALTA : BAIXA}" stroke="#fff" stroke-width="1.5"/>`).join('');

  return `<svg viewBox="0 0 ${largura} ${altura}" width="100%" preserveAspectRatio="xMidYMid meet" font-family="Outfit,sans-serif">
    <defs><linearGradient id="tp-acumulado-area" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${MARCA}" stop-opacity="0.16"/><stop offset="1" stop-color="${MARCA}" stop-opacity="0.02"/>
    </linearGradient></defs>
    ${grade.join('')}
    ${eixoX}
    <path d="${caminho} V${py(0).toFixed(1)} Z" fill="url(#tp-acumulado-area)" stroke="none"/>
    <path d="${caminho}" fill="none" stroke="${MARCA}" stroke-width="2.2" stroke-linejoin="round"/>
    ${marcas}
  </svg>`;
}

const POR_PAGINA = 8;

function linhaDoResultado(x, posicao, escala) {
  const lado = (x.valor ?? 0) >= 0 ? 'pos' : 'neg';
  const largura = escala > 0 && Number.isFinite(x.valor) ? Math.min(50, (Math.abs(x.valor) / escala) * 50) : 0;
  const quando = x.aberta ? `desde ${fmt.data(x.data)}` : `${fmt.data(x.data)} a ${x.saida ? fmt.data(x.saida) : '–'}`;
  return `<div class="tp-doc-linha">
    <span class="tp-doc-pos">${posicao ?? ''}</span>
    <span class="tp-doc-op"><b>${esc(x.nome)}</b><i>${esc(quando)}${Number.isFinite(x.dias) ? ` · ${x.dias} pregões` : ''}</i></span>
    <span class="tp-doc-desfecho">${esc(x.desfecho)}${x.estimada ? ' *' : ''}</span>
    <span class="tp-doc-barra"><span class="tp-doc-eixo"></span><span class="tp-doc-valor ${lado}" style="width:${largura}%"></span></span>
    <span class="tp-doc-num ${lado}">${Number.isFinite(x.valor) ? fmt.pct(x.valor, 1) : '–'}</span>
  </div>`;
}

function notaDosResultados(r) {
  return `<p class="tp-doc-nota">Resultados brutos, antes de corretagem e do aluguel das posições vendidas. Resultado passado não garante resultado futuro.${r.estimadas ? ' * Saída estimada pelo fechamento do pregão em que o nível foi rompido; prevalece o registro da mesa quando houver.' : ''}</p>`;
}

/** O documento de resultados, em páginas 16:9, com a mesma moldura das trade ideas. */
export function paginasDoPlacar(r, { hoje = new Date().toISOString().slice(0, 10) } = {}) {
  const escala = Math.max(0, ...[...r.ranking, ...r.abertas].map((x) => Math.abs(x.valor ?? 0)));
  const periodo = r.periodo.de ? `${fmt.data(r.periodo.de)} a ${fmt.data(r.periodo.ate)}` : '';
  const blocos = [];
  for (let i = 0; i < r.ranking.length; i += POR_PAGINA) blocos.push(r.ranking.slice(i, i + POR_PAGINA));

  const temGraficos = r.acumulado.pontos.length > 0;
  const total = 1 + (temGraficos ? 1 : 0) + blocos.length + (r.abertas.length ? 1 : 0) + 1;
  let n = 0;
  const kpi = (rotulo, valor, nota, classe = '') =>
    `<div class="tp-doc-kpi"><span>${rotulo}</span><b class="${classe}">${valor}</b><i>${nota}</i></div>`;
  const pct = (v) => (Number.isFinite(v) ? fmt.pct(v, 1) : '–');

  const paginas = [`<section class="rel-pagina ti-capa">
    <div class="ti-capa-fundo"></div>
    <div class="ti-capa-txt">
      <div class="eyebrow">Trade Ideas &middot; Resultados</div>
      <h1>Recomendações da mesa</h1>
      <div class="ti-capa-pernas"><div class="ti-capa-perna"><span class="nome">${esc(periodo)}</span></div></div>
    </div>
    <div class="ti-capa-ficha">
      <div>Recomendações: <b>${r.total}</b></div>
      <div>Encerradas: <b>${r.ranking.length}</b> &middot; em andamento: <b>${r.abertas.length}</b></div>
      <div>Posição em: <b>${esc(fmt.data(hoje))}</b></div>
    </div>
  </section>`];

  paginas.push(moldura({
    titulo: 'Resultado das recomendações', sub: periodo, numero: ++n, total,
    corpo: `<div class="tp-doc-kpis">
        ${kpi('Terminaram no lucro', r.taxa === null ? '–' : fmt.pct(r.taxa, 0, false), `${r.acertos} de ${r.ranking.length} encerradas`)}
        ${kpi('Resultado médio', pct(r.media), 'por recomendação encerrada', (r.media ?? 0) >= 0 ? 'alta' : 'baixa')}
        ${kpi('Ganho médio', pct(r.ganhoMedio), 'quando deu lucro', 'alta')}
        ${kpi('Perda média', pct(r.perdaMedia), 'quando deu prejuízo', 'baixa')}
      </div>
      <p class="tp-doc-leitura">${esc(leituraDoPlacar(r))}</p>
      ${notaDosResultados(r)}`,
  }));

  if (temGraficos) {
    const a = r.acumulado;
    paginas.push(moldura({
      titulo: 'Acertos e lucro acumulado',
      sub: `com ${fmt.moeda(a.ticket, true)} em cada recomendação`,
      numero: ++n, total,
      corpo: `<div class="tp-doc-graficos">
          <div class="tp-doc-rosca">
            ${donutDoPlacar(r)}
            <div class="tp-doc-legenda">
              <div><span class="tp-doc-cor alta"></span><span>No lucro</span><b>${r.acertos}</b><i>ganho médio de ${pct(r.ganhoMedio)}</i></div>
              <div><span class="tp-doc-cor baixa"></span><span>No prejuízo</span><b>${r.ranking.length - r.acertos}</b><i>perda média de ${pct(r.perdaMedia)}</i></div>
            </div>
          </div>
          <div class="tp-doc-acum">
            <span>Lucro acumulado</span>
            <b class="${a.total >= 0 ? 'alta' : 'baixa'}">${esc(fmt.sinalMoeda(a.total, true))}</b>
            ${graficoDoAcumulado(a)}
          </div>
        </div>
        <p class="tp-doc-nota">${esc(notaDoAcumulado(r))}</p>
        ${notaDosResultados(r)}`,
    }));
  }

  blocos.forEach((bloco, k) => {
    paginas.push(moldura({
      titulo: 'Recomendação por recomendação',
      sub: `da maior alta para a maior queda${blocos.length > 1 ? ` · ${k + 1} de ${blocos.length}` : ''}`,
      numero: ++n, total,
      corpo: `<div class="tp-doc-linhas">${bloco.map((x, j) => linhaDoResultado(x, k * POR_PAGINA + j + 1, escala)).join('')}</div>${notaDosResultados(r)}`,
    }));
  });

  if (r.abertas.length) {
    paginas.push(moldura({
      titulo: 'Em andamento', sub: 'resultado parcial, operações ainda abertas', numero: ++n, total,
      corpo: `<div class="tp-doc-linhas">${r.abertas.map((x) => linhaDoResultado(x, null, escala)).join('')}</div>${notaDosResultados(r)}`,
    }));
  }

  paginas.push(paginaDisclaimer(null, ++n, total));
  return paginas.join('');
}
