// A recomendação de cada relatório do acervo sell side, lida do quadro da casa (PURO: texto entra, nota sai).
//
// Até 24/11/2026 Safra, UBS, XP e Morgan Stanley caíam no extrator genérico, que pegava a primeira palavra de
// recomendação em QUALQUER lugar do texto, sem diferenciar maiúscula. Conferido nos textos: a Safra "rebaixava" a
// Rede D'Or para venda pelo "agreed to sell SulAmérica Investimentos" (o quadro dizia "Rating Outperform"), a XP
// vendia B3 pela "CEO Roundtable with Sell Side Analysts" e CSN pelo "Agreement to Sell German Steel Asset", a UBS
// vendia Azzas pelo "Sell-out rose", e havia 174 leituras em minúsculas só na Safra. O Santander pegava a primeira
// palavra com maiúscula, e o título "Neutral October 2026 Traffic Figures" virava Neutral numa Motiva Outperform.
// O Guia, o consenso da página do ativo e o Sistema de valor liam essas palavras como a opinião da casa.
//
// A leitura tem níveis, e o primeiro que responde vale:
//   0. O ANÚNCIO de mudança no título ou no primeiro parágrafo ("Upgrading to Outperform"): o quadro do PDF pode
//      ficar com a nota velha (Auren, Safra, 19/03/2026).
//   1. O QUADRO da casa, num lugar fixo:
//      Safra            "Rating Outperform" (ou a sigla: "Rating: OP 12M TP: BRL 52.70", "Rating N") no quadro
//                       lateral, com o ticker na linha de cima; "Recomendação Compra" em português. Relatório de
//                       duas empresas tem dois quadros (JSLG3 e SIMH3).
//      UBS              "12-month rating Buy", às vezes com "(UR)" (em revisão) e "*" (exceção à nota-base).
//      XP               a linha logo acima de "Target Price (R$/sh.)": "B3 (B3SA3)   Neutral", "BBAS3 Neutral",
//                       "Banco do Brasil Neutral"; e "Assaí (ASAI3) BUY", "Rating Neutral", "Buy; TP U$2,200".
//      Morgan Stanley   "Stock Rating   Equal-weight" (o "Industry View" ao lado é do setor, não da ação).
//      Santander        a palavra sozinha no fim da linha do nome, logo abaixo do título; o título não conta.
//   2. A TABELA de cobertura (XP "Price Upside Rec.", Santander "Company Name Ticker ... Rating"): ela lista os
//      pares, então só a linha do próprio papel.
//   3. A FRASE em que a casa diz a nota ("We reiterate our Neutral rating", "Downgrading to Neutral", "Valuation: Buy
//      rating; PT of R$4.9/sh"), no começo do texto e só se todas concordarem. São as frases que o confirmaNoTexto
//      do site aceitava, menos "Neutral for the shares": na Safra isso é a leitura do RESULTADO ("Safra view.
//      Neutral for the shares." sobre a XP, com o quadro dizendo Outperform).
// Palavra solta em outra frase não vale nunca. Relatório sem nada disso (nota curta, enquete, evento) sai SEM
// recomendação, e quem consome usa a última que a casa deu.

/** Recomendação normalizada. Cada casa usa a sua escala. */
export function normalizarRating(bruto) {
  const t = String(bruto || '').toLowerCase();
  if (/\b(buy|compra|outperform|overweight|comprar)\b/.test(t)) return 'compra';
  if (/\b(sell|venda|underperform|underweight|vender)\b/.test(t)) return 'venda';
  // "Equal-weight" é a nota neutra do Morgan Stanley, com hífen: sem ele no padrão, a casa saía sem recomendação.
  if (/\b(neutral|neutro|market perform|equal[- ]?weight|hold|manter|em linha)\b/.test(t)) return 'neutro';
  return null;
}

// O quadro está no começo do relatório; o fim é aviso legal, que também tem palavra de nota ("BUY" na Safra macro).
const ZONA = 20000;
// A frase só vale no começo (o resumo e o primeiro parágrafo), como no confirmaNoTexto: depois disso o texto fala
// dos pares.
const ZONA_DA_FRASE = 8000;

const NOTAS = {
  Safra: 'Outperform|Neutral|Underperform|Compra|Neutro|Venda',
  UBS: 'Buy|Neutral|Sell',
  XP: 'Buy|Neutral|Sell|BUY|NEUTRAL|SELL',
  'Morgan Stanley': 'Overweight|Equal-weight|Underweight',
  Santander: 'Outperform|Neutral|Underperform',
  // Casa sem leitor próprio: só a palavra com maiúscula.
  generico: 'Buy|Neutral|Sell|BUY|NEUTRAL|SELL|Outperform|Underperform|Market Perform|OUTPERFORM|UNDERPERFORM|Overweight|Underweight|Equal-weight|Compra|Neutro|Venda|COMPRA|NEUTRO|VENDA',
};

// A Safra abrevia a nota no quadro dos relatórios de mais de uma empresa. Sigla só vale junto do rótulo "Rating", e é
// gravada por extenso: é a mesma nota dos outros relatórios da casa, e a palavra vai para a tela ao lado da nota.
const SIGLAS = { Safra: { OP: 'Outperform', N: 'Neutral', UP: 'Underperform' } };

const porExtenso = (casa, bruto) => SIGLAS[casa]?.[bruto] || bruto;
const notaDe = (casa, bruto) => normalizarRating(porExtenso(casa, bruto));
const colunas = (linha) => String(linha || '').trim().split(/\s{2,}/);
const fimDaLinha = '(?:\\s*\\*)?\\s*$';
const TICKER = /\b([A-Z][A-Z0-9]{3}\d{1,2})\b/;

/** Ticker numa linha vizinha: a mais próxima na direção pedida, até `alcance` linhas com texto. */
function tickerVizinho(linhas, k, passo, alcance, padrao) {
  let vistas = 0;
  for (let j = k + passo; j >= 0 && j < linhas.length && vistas < alcance; j += passo) {
    if (!linhas[j].trim()) continue;
    vistas++;
    const m = linhas[j].match(padrao);
    if (m) return m[1];
  }
  return null;
}

/** A próxima linha com texto depois de `k`, ou ''. */
function proxima(linhas, k) {
  for (let j = k + 1; j < linhas.length; j++) if (linhas[j].trim()) return linhas[j];
  return '';
}

/*
 * Um leitor por casa. Cada um devolve os achados, [{ bruto, tickers, nivel, k }], na ordem do texto: nivel 1 é o
 * quadro, 2 a tabela de cobertura; k é a linha.
 */
const LEITORES = {
  Safra(linhas, n) {
    const siglas = `${n}|OP|N|UP`;
    // A nota encerra a linha ou a coluna ("Rating   Outperform   26E 27E 28E", Gerdau, 08/06/2026), ou vem com o alvo.
    const rotulo = new RegExp(`(?:^|\\s{2,})(?:Rating|Recomendação):?\\s+(${siglas})(?=\\s*$|\\s{2,}|\\s+12M TP\\b)`);
    // "Rating   Current price BRL 52.29" com a nota sozinha na linha de baixo (Suzano, 05/11/2026).
    const rotuloSozinho = /(?:^|\s{2,})Rating(?:\s+(?:Current|Local) price\b.*)?\s*$/;
    const palavra = new RegExp(`^(${siglas})$`);
    // Nos diários de varejo e saúde: "Smart Fit (SMFT3; Outperform; TP BRL33.5)", uma por empresa citada.
    const etiqueta = new RegExp(`\\(([A-Z][A-Z0-9]{3}\\d{1,2});\\s*(${n});\\s*TP\\b`, 'g');
    // A tabela "Ticker Rating Target price" dos diários: "RADL3 OP 30,0 23,6 27%", às vezes várias numa linha só.
    const linhaDaTabela = new RegExp(`\\b([A-Z][A-Z0-9]{3}\\d{1,2})\\s+(${siglas})\\s+\\d[\\d.,]*\\s+\\d[\\d.,]*\\s+[-+]?\\d[\\d.,]*%`, 'g');
    const saida = [];
    linhas.forEach((l, k) => {
      for (const m of l.matchAll(etiqueta)) saida.push({ bruto: m[2], tickers: [m[1]], nivel: 2, k });
      for (const m of l.matchAll(linhaDaTabela)) saida.push({ bruto: m[2], tickers: [m[1]], nivel: 2, k });
      let bruto = l.match(rotulo)?.[1];
      if (!bruto && rotuloSozinho.test(l)) {
        const c = colunas(proxima(linhas, k));
        if (palavra.test(c[c.length - 1])) bruto = c[c.length - 1];
      }
      if (!bruto) return;
      // O ticker fica na linha de cima do quadro ("RDOR3"; "XP" para a XP Inc.), às vezes como última coluna.
      const t = tickerVizinho(linhas, k, -1, 2, /(?:^|\s{2,})([A-Z][A-Z0-9]{1,5})\s*$/) || tickerVizinho(linhas, k, -1, 2, TICKER);
      saida.push({ bruto, tickers: t ? [t] : [], nivel: 1, k });
    });
    return saida;
  },

  UBS(linhas, n) {
    const re = new RegExp(`(?:^|\\s{2,})12-month rating(?:\\s*\\(UR\\))?\\s+(${n})${fimDaLinha}`);
    const saida = [];
    linhas.forEach((l, k) => {
      const m = l.match(re);
      if (!m) return;
      const t = tickerVizinho(linhas, k, 1, 4, /\bBBG:\s*([A-Z][A-Z0-9]{3}\d{1,2})\s+BZ\b/);
      saida.push({ bruto: m[1], tickers: t ? [t] : [], nivel: 1, k });
    });
    return saida;
  },

  XP(linhas, n) {
    const comTicker = new RegExp(`\\(([A-Z][A-Z0-9]{1,5}\\d{0,2})(?:\\.[A-Z]{2})?\\)\\s+(${n})${fimDaLinha}`);
    const rotulo = new RegExp(`(?:^|\\s{2,})Rating\\s+(${n})${fimDaLinha}`);
    const comAlvo = new RegExp(`(?:^|\\s{2,})(${n});\\s*TP\\s+(?:R\\$|U\\$|US\\$)`);
    const tabela = new RegExp(`\\b([A-Z][A-Z0-9]{3}\\d{1,2})\\s+R\\$\\s*[\\d.,]+\\s+R\\$\\s*[\\d.,]+\\s+[-+]?[\\d.,]+%\\s+(${n})\\b`);
    const fimComNota = new RegExp(`(?:^|\\s)(${n})$`);
    const saida = [];
    linhas.forEach((l, k) => {
      // O quadro: a linha logo acima de "Target Price (R$/sh.)", com o nome ou o ticker e a nota no fim.
      if (/(?:^|\s{2,})Target Price \(/.test(proxima(linhas, k))) {
        const c = colunas(l);
        const ultima = c[c.length - 1];
        const m = ultima.match(fimComNota);
        if (m && ultima.split(' ').length <= 6) {
          // O ticker vem na mesma coluna ("BBAS3 Neutral") ou na do nome, ao lado ("Vale (VALE3)   Neutral").
          const nome = c.length > 1 && c[c.length - 2].split(' ').length <= 6 ? c[c.length - 2] : '';
          const t = ultima.match(TICKER)?.[1] || nome.match(TICKER)?.[1];
          saida.push({ bruto: m[1], tickers: t ? [t] : [], nivel: 1, k });
          return;
        }
      }
      let m = l.match(comTicker);
      if (m) { saida.push({ bruto: m[2], tickers: [m[1]], nivel: 1, k }); return; }
      m = l.match(rotulo);
      if (m) { saida.push({ bruto: m[1], tickers: [], nivel: 1, k }); return; }
      m = l.match(comAlvo);
      if (m) {
        const t = tickerVizinho(linhas, k, -1, 1, /\(([A-Z][A-Z0-9]{1,5}\d{0,2})(?:\.[A-Z]{2})?\)/);
        saida.push({ bruto: m[1], tickers: t ? [t] : [], nivel: 1, k });
        return;
      }
      m = l.match(tabela);
      if (m) saida.push({ bruto: m[2], tickers: [m[1]], nivel: 2, k });
    });
    return saida;
  },

  'Morgan Stanley'(linhas, n) {
    const re = new RegExp(`(?:^|\\s{2,})Stock Rating\\s+(${n})${fimDaLinha}`);
    return linhas.flatMap((l, k) => {
      const m = l.match(re);
      return m ? [{ bruto: m[1], tickers: [], nivel: 1, k }] : [];
    });
  },

  Santander(linhas, n) {
    const palavra = new RegExp(`^(${n})$`);
    const linhaDaTabela = new RegExp(`\\b([A-Z][A-Z0-9]{3}\\d{1,2})\\s+BZ\\s+(?:R\\$|US\\$)\\s*[\\d.,]+\\s+(?:R\\$|US\\$)\\s*[\\d.,]+\\s+(${n})\\s*$`);
    const saida = [];
    // O quadro vem logo depois do título, antes do primeiro parágrafo: as 25 primeiras linhas com texto.
    let comTexto = 0;
    linhas.forEach((l, k) => {
      if (!l.trim()) return;
      comTexto++;
      const m = l.match(linhaDaTabela);
      if (m) { saida.push({ bruto: m[2], tickers: [m[1]], nivel: 2, k }); return; }
      if (comTexto > 25) return;
      const c = colunas(l);
      const ultima = c[c.length - 1];
      if (!palavra.test(ultima)) return;
      // Sozinha na linha, ou na coluna da direita com o nome da empresa (curto) na da esquerda. Título que termina
      // na palavra ("Upgrading to Outperform", "Mostly Neutral") é uma coluna só, e não conta.
      if (c.length === 1 || (c.length === 2 && c[0].split(' ').length <= 6)) {
        const t = tickerVizinho(linhas, k, 1, 4, /\bBBG\s+([A-Z][A-Z0-9]{3}\d{1,2})\s+BZ\b/);
        saida.push({ bruto: ultima, tickers: t ? [t] : [], nivel: 1, k });
      }
    });
    return saida;
  },

  generico(linhas, n) {
    const rotulo = new RegExp(`(?:^|\\s{2,}|\\|\\s*)(?:Rating|Recomendação|Recommendation):?\\s+(${n})${fimDaLinha}`);
    const comTicker = new RegExp(`\\(([A-Z][A-Z0-9]{3}\\d{1,2})\\)\\s+(${n})${fimDaLinha}`);
    return linhas.flatMap((l, k) => {
      let m = l.match(comTicker);
      if (m) return [{ bruto: m[2], tickers: [m[1]], nivel: 1, k }];
      m = l.match(rotulo);
      return m ? [{ bruto: m[1], tickers: [], nivel: 1, k }] : [];
    });
  },
};

// Título e primeiro parágrafo, onde a casa anuncia a mudança de nota.
const ANUNCIO = 1500;

// Verbo com maiúscula ou não ("Reiterate Underperform", "we reiterate our Neutral"); a nota, só como a casa escreve.
const verbo = (...ps) => `(?:${ps.map((p) => `[${p[0].toUpperCase()}${p[0]}]${p.slice(1)}`).join('|')})`;

/** "Upgrade/downgrade ... to X": a nota NOVA, não a de antes ("from Neutral to Buy" é Buy). O meio vem no grupo 1. */
const mudanca = (n) => new RegExp(`\\b${verbo('upgrad', 'downgrad')}\\w*\\s+((?:[\\w&.'’()-]+\\s+){0,3}?)to\\s+(?:an?\\s+)?(${n})(?![\\w-])`, 'g');

/*
 * As mudanças anunciadas no trecho, sem as que nomeiam outra empresa entre o verbo e o "to": no diário da Safra salvo
 * como "Alpargatas" (05/09/2025), "upgrading RADL to Outperform" era da RD Saúde, e a linha da Alpargatas dizia Neutral.
 * Só passa nome que é do próprio relatório: o ticker ("upgrading TIMS to Outperform" num relatório da TIM) ou palavra
 * do nome da empresa no arquivo ("upgrading Vivara to Outperform" em "Vivara - Safra").
 */
const semAcento = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function mudancasDitas(trecho, n, casa, pedidos, nome) {
  // A nota de antes pode vir no meio ("Upgrade from Neutral to Buy"), e não é nome de empresa.
  const nota = new RegExp(`^(${n})$`);
  const doNome = new Set(semAcento(nome).split(/[^a-z0-9]+/).filter((p) => p.length >= 2));
  const doRelatorio = (w) => /^(Our|The|From|And)$/.test(w) || nota.test(w) || pedidos.has(prefixo(w)) || doNome.has(semAcento(w).replace(/['’]s$/, ''));
  return [...trecho.matchAll(mudanca(n))]
    .filter((m) => (m[1].match(/\b[A-Z][\w&.'’-]*/g) || []).every(doRelatorio))
    .map((m) => ({ bruto: m[2], nota: notaDe(casa, m[2]) }))
    .filter((q) => q.nota);
}

/** As frases em que a casa diz a própria nota (nível 3). `n` é o vocabulário da casa. */
function frases(n) {
  const w = `(${n})(?![\\w-])`;
  return [
    new RegExp(`\\b${verbo('keep', 'keeps', 'kept', 'maintain', 'maintains', 'maintained', 'maintaining', 'reiterate', 'reiterates', 'reiterated', 'reiterating', 'reinforce', 'reinforces', 'reinforced', 'reinforcing', 'reaffirm', 'reaffirms', 'reaffirmed', 'reaffirming')}\\s+(?:our\\s+|the\\s+|an?\\s+)?${w}`, 'g'),
    new RegExp(`\\b${verbo('initiat')}\\w*\\s+(?:coverage\\s+)?(?:(?:of|on)\\s+(?:[\\w&.'’-]+\\s+){1,4})?(?:with|at)\\s+(?:an?\\s+)?${w}`, 'g'),
    new RegExp(`(?<![\\w-])${w}\\s+(?:rating|recommendation)\\s+(?:maintained|reiterated|unchanged)\\b`, 'g'),
    new RegExp(`(?:^|\\s)Valuation:\\s*${w}(?:\\s+rating)?\\s*[;,]`, 'g'),
    new RegExp(`\\b${verbo('mantemos', 'reiteramos', 'elevamos', 'rebaixamos', 'iniciamos')}\\b[^.]{0,60}?\\brecomendação\\s+(?:de\\s+|para\\s+)?${w}`, 'g'),
    new RegExp(`\\bcom\\s+recomendação\\s+(?:de\\s+)?${w}`, 'g'),
  ];
}

/** Casas cujo extrator em scripts/sellside.mjs já lê a nota de um rótulo fixo e não passam por aqui. */
export const NOTA_PELO_EXTRATOR = new Set(['BTG', 'BBI', 'Itaú BBA']);

const prefixo = (t) => String(t || '').toUpperCase().replace(/\d+$/, '');

/**
 * { rating, ratingBruto } do quadro da casa, ou os dois nulos.
 *
 * `tickers`: os papéis do relatório (o ticker lido no texto e o deduzido do nome do arquivo). Só servem para escolher
 * quando há quadros com notas diferentes (relatório de mais de uma empresa) e para achar a linha do papel na tabela;
 * sem casar nenhum, a nota fica vazia, em vez de ser a do vizinho. `nome`: a empresa no nome do arquivo, que pode
 * aparecer no anúncio de mudança ("upgrading Vivara to Outperform").
 */
export function recomendacaoDoQuadro(casa, texto, { tickers = [], nome = '' } = {}) {
  const nada = { rating: null, ratingBruto: null };
  if (!texto) return nada;
  const leitor = LEITORES[casa] ? casa : 'generico';
  const vocabulario = NOTAS[leitor];
  const t = String(texto);
  // O leitor passa pelo texto inteiro, mas o que vem depois do começo só vale como a tabela: com o ticker do papel.
  // É assim que o setorial da XP com dez empresas dá a nota de cada uma, e o aviso legal do fim não dá nenhuma.
  const limite = t.slice(0, ZONA).split(/\r?\n/).length;
  const achados = LEITORES[leitor](t.split(/\r?\n/), vocabulario)
    .map((q) => ({ ...q, nivel: q.k >= limite ? 2 : q.nivel, nota: notaDe(casa, q.bruto) }))
    .filter((q) => q.nota);
  const pedidos = new Set(tickers.filter(Boolean).map(prefixo));
  const daB3 = (x) => /^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(x);
  // Ticker de fora da B3 ("XP" da XP Inc., "MELI") casa com o papel daqui que começa por ele (XPBR31, MELI34).
  const doRelatorio = (x) => [...pedidos].some((p) => p === prefixo(x) || (!daB3(x) && p.startsWith(prefixo(x))));
  const doPapel = (lista) => lista.filter((q) => q.tickers.some(doRelatorio));
  // Quadro com o ticker de OUTRA empresa da B3 nunca vale para este relatório: no setorial da XP salvo com o nome de
  // cada empresa, o primeiro bloco ("Magazine Luiza (MGLU3) Neutral") ia para a Renner. O ticker lá de fora que o
  // quadro da Safra traz ("ORA" da Aura, "ERJ" da Embraer, "STNE") não contradiz o papel daqui.
  const deOutro = (q) => pedidos.size > 0 && q.tickers.length > 0 && q.tickers.every((x) => daB3(x) && !doRelatorio(x));
  const unanime = (lista) => (lista.length && new Set(lista.map((q) => q.nota)).size === 1 ? lista[0] : null);

  /*
   * O anúncio de mudança no título ou no primeiro parágrafo ("Upgrading to Outperform") vence o quadro: na Auren (Safra,
   * 19/03/2026) o quadro do PDF ainda dizia "Rating Neutral", com o alvo novo. Medido nos textos de 24/11/2026: de 91
   * relatórios com anúncio e quadro, 90 batem com o quadro, e o que diverge é esse.
   */
  const quadros = achados.filter((q) => q.nivel === 1);
  // Relatório com quadro de duas empresas da B3 é de várias: a mudança anunciada pode ser de qualquer uma.
  const variasNosQuadros = new Set(quadros.flatMap((q) => q.tickers.filter(daB3).map(prefixo))).size > 1;
  const anunciado = variasNosQuadros ? null : unanime(mudancasDitas(t.slice(0, ANUNCIO).replace(/\s+/g, ' '), vocabulario, casa, pedidos, nome));
  if (anunciado) return { rating: anunciado.nota, ratingBruto: porExtenso(casa, anunciado.bruto) };

  const tabela = achados.filter((q) => q.nivel === 2);
  // Primeiro o que traz o ticker do próprio papel, no quadro e depois na tabela (o bloco dele no setorial pode estar
  // longe do começo). Sem ele, o quadro do relatório, desde que não haja quadro de outra empresa da B3: com um, o
  // relatório é de várias, e o bloco "Mercado Libre (MELI.US) Buy" do setorial da XP iria para a Track&Field.
  let escolhido = unanime(doPapel(quadros)) || unanime(doPapel(tabela)) || (quadros.some(deOutro) ? null : unanime(quadros));
  if (!escolhido && !quadros.length) {
    // Frase só entra sem quadro nenhum: quadro ambíguo não vira frase de outro trecho.
    const comeco = t.slice(0, ZONA_DA_FRASE).replace(/\s+/g, ' ');
    const ditas = frases(vocabulario).flatMap((re) => [...comeco.matchAll(re)].map((m) => ({ bruto: m[1], nota: notaDe(casa, m[1]) })));
    escolhido = unanime([...ditas.filter((q) => q.nota), ...mudancasDitas(comeco, vocabulario, casa, pedidos, nome)]);
  }
  if (!escolhido) return nada;
  return { rating: escolhido.nota, ratingBruto: porExtenso(casa, escolhido.bruto) };
}

/** Os tickers que o nome do arquivo carrega: "B3SA3 - XP", "Agibank (AGBK) - XP". */
export function tickersDoNome(alvo) {
  const saida = [];
  for (const m of String(alvo || '').matchAll(/\b([A-Z][A-Z0-9]{3}\d{1,2}|[A-Z]{3,5}(?=\)))\b/g)) saida.push(m[1]);
  return saida;
}
