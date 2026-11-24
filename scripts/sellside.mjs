// Indexa o acervo de relatórios sell side e grava cache/sellside.json.
//
//   node scripts/sellside.mjs --conferir     -> lê tudo e relata, não grava
//   node scripts/sellside.mjs                -> grava o índice
//   node scripts/sellside.mjs --pasta=/caminho/para/Consolidação SellSide
//   node scripts/sellside.mjs --casa=BTG     -> só uma casa (útil ao afinar regra)
//   SELLSIDE_SAIDA=/tmp/ensaio.json node scripts/sellside.mjs --pasta=cache/sellside-sync
//                                            -> ensaio: grava ao lado de /tmp/ensaio.json, o índice de verdade não muda
//
// A fonte é a pasta "SellSide-Texto" do Drive, que guarda o MESMO acervo dos
// PDFs já convertido em texto: 4% do tamanho, tudo que interessa preservado.
// Os PDFs originais nunca são lidos; o índice guarda o id do arquivo no Drive
// para a tela poder linkar de volta ao documento.
//
// Estrutura esperada:
//   SellSide-Texto/AAAA-MM/CASA/<Alvo> - <Casa> - DD-MM-AA.txt
//   SellSide-Texto/AAAA-MM/CASA/Macro/Macro - <Assunto> - <Casa> - DD-MM-AA.txt
//
// O que este script NÃO faz de propósito: adivinhar. Relatório cujo ticker não
// foi resolvido, ou cujo preço-alvo não apareceu, entra na lista de pendências
// com o motivo. Número inventado em documento de research é pior do que buraco.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { resolverEmpresa } from './empresas-b3.mjs';
import { consertarMojibake } from './_sellside-arquivos.mjs';
import { normalizarRating, recomendacaoDoQuadro, tickersDoNome, NOTA_PELO_EXTRATOR } from './_sellside-recomendacao.mjs';
import { PAPEL_DA_EMPRESA } from '../api/_precos-ativo.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/*
 * Ensaio sem tocar no índice de verdade: SELLSIDE_SAIDA=<arquivo.json> grava o índice ali e o registro e o progresso
 * ao lado dele. O registro de verdade é lido (só relê o que mudou de versão) e nunca gravado: índice e registro
 * andam juntos, e um registro novo ao lado de um índice velho faria a rodada das 7h achar que já releu tudo.
 */
const ENSAIO = process.env.SELLSIDE_SAIDA ? path.resolve(process.env.SELLSIDE_SAIDA) : null;
const SAIDA = ENSAIO || path.join(RAIZ, 'cache', 'sellside.json');
const REGISTRO_DE_VERDADE = path.join(RAIZ, 'cache', 'sellside-registro.json');
const REGISTRO = ENSAIO ? ENSAIO.replace(/(\.json)?$/, '-registro.json') : REGISTRO_DE_VERDADE;
const PROGRESSO = ENSAIO ? ENSAIO.replace(/(\.json)?$/, '-progresso.txt') : path.join(RAIZ, 'cache', 'sellside-progresso.txt');
const CATALOGO = path.join(RAIZ, 'cache', 'empresas-b3.json');

const args = process.argv.slice(2);
const conferir = args.includes('--conferir');
const soCasa = (args.find((a) => a.startsWith('--casa=')) || '').replace('--casa=', '');
const pastaPedida = (args.find((a) => a.startsWith('--pasta=')) || '').replace('--pasta=', '');

/*
 * A versão do extrator entra em cada registro.
 *
 * Quando a regra de uma casa melhora, subir o número aqui refaz SÓ os
 * relatórios dela na próxima rodada. Sem isso, ou se reprocessa o acervo
 * inteiro toda vez, ou ficam registros antigos gerados por regra que já se
 * sabe errada, e esses não aparecem em lugar nenhum.
 *
 * Em 24/11/2026 subiram Safra, UBS, XP, Morgan Stanley, Santander e o genérico: a recomendação passou a vir do quadro
 * da casa (_sellside-recomendacao.mjs), e não da primeira palavra de recomendação em qualquer lugar do texto.
 */
const VERSAO = { BTG: 5, 'Itaú BBA': 4, UBS: 7, Santander: 7, BBI: 5, Safra: 6, XP: 6, 'Morgan Stanley': 6, generico: 6 };

// ---------------------------------------------------------------- localização

/** Onde o Drive para Desktop monta a pasta compartilhada, em ordem de tentativa. */
function acharAcervo() {
  if (pastaPedida) return fs.existsSync(pastaPedida) ? pastaPedida : null;

  const nuvem = path.join(os.homedir(), 'Library', 'CloudStorage');
  const candidatos = [];
  for (const conta of fs.existsSync(nuvem) ? fs.readdirSync(nuvem) : []) {
    if (!conta.startsWith('GoogleDrive-')) continue;
    const base = path.join(nuvem, conta);
    // Pasta própria, atalho para pasta compartilhada, e drive compartilhado.
    candidatos.push(path.join(base, 'Meu Drive'), path.join(base, 'My Drive'), path.join(base, '.shortcut-targets-by-id'));
    const compartilhados = path.join(base, 'Drives compartilhados');
    if (fs.existsSync(compartilhados)) candidatos.push(compartilhados);
  }

  for (const c of candidatos) {
    if (!fs.existsSync(c)) continue;
    const achado = procurarPasta(c, 'SellSide-Texto', 3);
    if (achado) return path.dirname(achado);
  }
  return null;
}

function procurarPasta(raiz, alvo, profundidade) {
  if (profundidade < 0) return null;
  let itens = [];
  try { itens = fs.readdirSync(raiz, { withFileTypes: true }); } catch { return null; }
  for (const item of itens) {
    if (!item.isDirectory()) continue;
    const caminho = path.join(raiz, item.name);
    if (item.name === alvo) return caminho;
    const fundo = procurarPasta(caminho, alvo, profundidade - 1);
    if (fundo) return fundo;
  }
  return null;
}

// ------------------------------------------------------------------- utilidades

const num = (s) => {
  if (s === undefined || s === null) return null;
  // Casa que escreve 1.234,56 e casa que escreve 1,234.56 convivem no acervo.
  let t = String(s).trim().replace(/\s/g, '');
  if (/,\d{1,2}$/.test(t) && /\./.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/,\d{3}(\D|$)/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(',', '.');
  const v = Number(t.replace(/[^\d.-]/g, ''));
  return Number.isFinite(v) ? v : null;
};

/** DD-MM-AA (ou DD_MM_AA) do nome do arquivo para ISO. */
function dataDoNome(texto) {
  const m = texto.match(/(\d{2})[-_](\d{2})[-_](\d{2})(?:\D|$)/);
  if (!m) return null;
  const [, d, mes, ano] = m;
  const completo = Number(ano) > 70 ? `19${ano}` : `20${ano}`;
  const iso = `${completo}-${mes}-${d}`;
  return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(iso) ? iso : null;
}


/*
 * O nome da casa vem escrito de dois jeitos e precisa virar um só.
 *
 * A pasta é "Itaú BBA" e o nome do arquivo é "Itau BBA": sem normalizar, o
 * extrator dedicado não era encontrado e o relatório caía no genérico, que leu
 * "Target Price – BRL (YE26) 21.50" como 26, pegando o ano. Chave errada não
 * dá erro, dá número errado.
 */
const CANONICO = new Map([
  ['btg', 'BTG'], ['btg pactual', 'BTG'],
  ['itau bba', 'Itaú BBA'], ['itaubba', 'Itaú BBA'], ['itau', 'Itaú BBA'],
  ['ubs', 'UBS'], ['bbi', 'BBI'], ['bradesco bbi', 'BBI'],
  ['santander', 'Santander'], ['safra', 'Safra'], ['xp', 'XP'],
  ['morgan stanley', 'Morgan Stanley'], ['ms', 'Morgan Stanley'],
]);

function canonizarCasa(nome) {
  const limpo = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  return CANONICO.get(limpo) || String(nome || '').trim();
}

// ------------------------------------------------------------- projeções

/*
 * Tabela de projeção por ano, para o P/L projetado.
 *
 * As casas publicam uma caixa com os anos no cabeçalho e uma linha por
 * grandeza. Extrair "os próximos N números" depois do rótulo quebra: coluna
 * vazia desloca tudo e o lucro de 2027 vira o de 2026. A regra é ALINHAR POR
 * COLUNA, casando o fim de cada número com o fim do ano mais próximo no
 * cabeçalho.
 *
 * Censo do acervo de agosto de 2026: BTG 89%, UBS 92% e Santander 100% dos
 * relatórios de empresa têm a caixa. Itaú BBA, BBI e XP não têm nenhuma, e não
 * é limitação de regex: os números anuais deles só aparecem em prosa.
 */
const ANO_NO_CABECALHO = /(?:\d{2}\/)?(\d{2}|20\d{2})\s*([AEae])?(?=\s|$)/g;

function colunasDeAno(linha, apos = 0) {
  const colunas = [];
  ANO_NO_CABECALHO.lastIndex = apos;
  let m;
  while ((m = ANO_NO_CABECALHO.exec(linha)) !== null) {
    const cru = m[1];
    const ano = cru.length === 4 ? Number(cru) : 2000 + Number(cru);
    if (ano < 2015 || ano > 2040) continue;
    colunas.push({ ano, fim: m.index + m[0].length, estimado: /e/i.test(m[2] || '') });
  }
  return colunas;
}

/** Números de uma linha, casados com a coluna de ano mais próxima. */
function valoresPorAno(linha, colunas, aposRotulo) {
  const saida = {};
  const numero = /\(?-?\d[\d,.]*\)?/g;
  numero.lastIndex = aposRotulo;
  let m;
  while ((m = numero.exec(linha)) !== null) {
    const fim = m.index + m[0].length;
    let melhor = null;
    for (const c of colunas) {
      const d = Math.abs(c.fim - fim);
      if (d <= 9 && (!melhor || d < melhor.d)) melhor = { c, d };
    }
    if (!melhor || saida[melhor.c.ano] !== undefined) continue;
    let t = m[0];
    const negativo = /^\(.*\)$/.test(t);
    // Vírgula é separador de milhar e ponto é decimal em todas as casas medidas.
    t = t.replace(/[()]/g, '').replace(/,/g, '');
    const v = Number(t);
    if (!Number.isFinite(v)) continue;
    saida[melhor.c.ano] = negativo ? -v : v;
  }
  return saida;
}

const CAIXAS = {
  BTG: {
    cabecalho: /^\s*(?:Valuation|Financials \((R\$|US\$)mn\))\s/,
    moedaDoCabecalho: 1,
    linhas: [
      ['eps', /^\s*EPS \((R\$|US\$)\)\s+(?=[-(\d])/, 1],
      ['lucro', /^\s*Net Income\s+(?=[-(\d])/, null],
      ['pe', /^\s*P\/E\s+(?=[-(\d])/, null],
    ],
  },
  UBS: {
    cabecalho: /^\s*(?:Highlights \((R\$|US\$)m\)|Profitability\/valuation)\s/,
    moedaDoCabecalho: 1,
    linhas: [
      ['eps', /^\s*EPS \(UBS, diluted\) \((R\$|US\$)\)\s+(?=[-(\d])/, 1],
      ['lucro', /^\s*Net earnings \(UBS\)\s+(?=[-(\d])/, null],
      ['pe', /^\s*P\/E \(UBS, diluted\) x\s+(?=[-(\d])/, null],
    ],
  },
  Santander: {
    cabecalho: /\((R\$|US\$)(?: mn)?\)\s+\d{2,4}\s*A/,
    moedaDoCabecalho: 1,
    linhas: [
      ['eps', /Adj EPS\s+(?=[-(\d])/, null],
      ['lucro', /Net Profit\s+(?=[-(\d])/, null],
      ['pe', /P\/E \(x\)\s+(?=[-(\d])/, null],
    ],
  },
};

function extrairProjecoes(casa, texto) {
  const caixa = CAIXAS[casa];
  if (!caixa) return null;

  const linhas = texto.split(/\r?\n/);
  const anos = [];
  let moeda = null;

  for (let k = 0; k < linhas.length; k++) {
    const m = linhas[k].match(caixa.cabecalho);
    if (!m) continue;
    const cols = colunasDeAno(linhas[k], m.index + m[0].length - 1);
    if (cols.length >= 2) { anos.push({ k, cols }); moeda = moeda || m[caixa.moedaDoCabecalho] || null; }
  }
  if (!anos.length) return null;

  const saida = {};
  for (let k = 0; k < linhas.length; k++) {
    const linha = linhas[k];
    for (const [campo, padrao, grupoMoeda] of caixa.linhas) {
      const m = linha.match(padrao);
      if (!m) continue;
      /*
       * A caixa que vale é a última ACIMA desta linha, não a última do
       * documento.
       *
       * Relatório com mais de uma tabela (a da empresa e a de um par, ou uma
       * em real e outra em dólar) fazia as linhas da primeira caixa serem
       * lidas contra as colunas da última, e o número de um ano caía no ano
       * do lado. 37% dos relatórios com projeção têm mais de uma caixa.
       */
      let cab = null;
      for (const c of anos) { if (c.k < k) cab = c; else break; }
      if (!cab) continue;
      const valores = valoresPorAno(linha, cab.cols, m.index + m[0].length);
      // Menos de 60% das colunas preenchidas é linha desalinhada, não dado.
      if (Object.keys(valores).length < Math.ceil(cab.cols.length * 0.6)) continue;
      const moedaDaLinha = grupoMoeda !== null ? m[grupoMoeda] : moeda;
      for (const [ano, v] of Object.entries(valores)) {
        (saida[ano] ||= {})[campo] = v;
        if (campo === 'eps' && moedaDaLinha) saida[ano].moedaEps = moedaDaLinha.replace('$', '').replace('R', 'BRL').replace('US', 'USD') || null;
      }
      for (const c of cab.cols) if (saida[c.ano]) saida[c.ano].estimado = c.estimado;
    }
  }
  return Object.keys(saida).length ? saida : null;
}

// -------------------------------------------------------------- extratores

/*
 * Um extrator por casa, porque cada uma rotula os mesmos campos de um jeito.
 *
 * Todos devolvem o mesmo formato e todos podem devolver null em qualquer
 * campo. O que não sai fica ausente e vira pendência declarada; nenhum
 * extrator "estima" um número a partir de outro.
 */
const EXTRATORES = {
  // "Rating Buy" / "12m Price Target R$40.00/US$7.80" / "Price R$21.62" / "BBG: CYRE3 BZ"
  BTG(t) {
    const alvo = t.match(/12m Price Target\s*R\$\s*([\d.,]+)/i);
    const preco = t.match(/\bPrice\s+R\$\s*([\d.,]+)/i);
    const rating = t.match(/\bRating\s+(Buy|Neutral|Sell)\b/i);
    const upside = t.match(/Forecast price appreciation\s*([+-]?[\d.,]+)\s*%/i);
    const yieldP = t.match(/Forecast dividend yield\s*([\d.,]+)\s*%/i);
    const bbg = t.match(/BBG:\s*([A-Z0-9]{4,6})\s*BZ/);
    return {
      ticker: bbg?.[1] || null,
      rating: normalizarRating(rating?.[1]),
      ratingBruto: rating?.[1] || null,
      precoAlvo: num(alvo?.[1]),
      preco: num(preco?.[1]),
      upside: upside ? num(upside[1]) / 100 : null,
      dividendYield: yieldP ? num(yieldP[1]) / 100 : null,
      moeda: 'BRL',
    };
  },

  /*
   * Santander imprime os DOIS preços: "Target Price US$24.00 / R$60.00".
   *
   * O genérico pegava o primeiro número e a Petrobras entrava no consenso
   * valendo 24, que é o alvo do ADR em dólar, contra um preço em real. Aqui a
   * regra procura explicitamente o valor em R$; sem ele, o campo fica vazio em
   * vez de virar um número de outra moeda.
   *
   * A recomendação sai do quadro (_sellside-recomendacao.mjs): a primeira
   * palavra do texto era a do título ("Neutral October 2026 Traffic Figures"
   * numa Motiva Outperform).
   */
  Santander(t) {
    const alvo = t.match(/Target Price[^\n]{0,60}?R\$\s*([\d.,]+)/i);
    const preco = t.match(/Current Price[^\n]{0,60}?R\$\s*([\d.,]+)/i);
    const bbg = t.match(/BBG[^\n]{0,40}?([A-Z]{4}\d{1,2})\s+BZ/);
    return {
      ticker: bbg?.[1] || null,
      precoAlvo: num(alvo?.[1]),
      preco: num(preco?.[1]),
      upside: null,
      dividendYield: null,
      moeda: 'BRL',
    };
  },

  /*
   * BBI resume tudo numa linha, com a moeda DEPOIS do número:
   * "Ticker: PETR4 BZ | Target Price: 53.00 (BRL) | Rating: NEUTRAL".
   *
   * O genérico exigia o marcador de moeda antes do número e por isso extraía
   * preço-alvo em 4% dos relatórios da casa, apesar de o dado estar ali,
   * limpo, em todos eles.
   */
  BBI(t) {
    const linha = t.match(/Ticker:\s*([A-Z]{4}\d{1,2})\s*BZ\s*\|\s*Target Price:\s*([\d.,]+)\s*\((BRL|USD|R\$|US\$)\)\s*\|\s*Rating:\s*([A-Za-z ]+)/);
    if (linha) {
      const moeda = /US/.test(linha[3]) ? 'USD' : 'BRL';
      return {
        ticker: linha[1],
        rating: normalizarRating(linha[4]),
        ratingBruto: linha[4].trim(),
        precoAlvo: moeda === 'BRL' ? num(linha[2]) : null,
        preco: null, upside: null, dividendYield: null, moeda,
      };
    }
    const tk = t.match(/Ticker:\s*([A-Z]{4}\d{1,2})\s*BZ/);
    const rating = t.match(/Rating:\s*([A-Za-z ]+)/);
    return {
      ticker: tk?.[1] || null,
      rating: normalizarRating(rating?.[1]),
      ratingBruto: rating?.[1]?.trim() || null,
      precoAlvo: null, preco: null, upside: null, dividendYield: null, moeda: 'BRL',
    };
  },

  // "Ticker (local) KLBN11" / "Target Price – BRL (YE26) 21.50" / "Current price BRL 18.42"
  'Itaú BBA'(t) {
    const tk = t.match(/Ticker\s*\(local\)\s*([A-Z0-9]{4,6})/i);
    const alvo = t.match(/Target Price\s*[–-]\s*(BRL|USD)\s*\(YE\d{2}\)\s*([\d.,]+)/i);
    const preco = t.match(/Current price\s*(?:BRL|USD)\s*([\d.,]+)/i);
    const upside = t.match(/Upside\s*\(YE\d{2}\)\s*%\s*([+-]?[\d.,]+)/i);
    // O cabeçalho traz "Brazil | Market Perform"; a tabela de disclosure traz o código.
    const rating = t.match(/\|\s*(Outperform|Market Perform|Underperform)\b/i)
      || t.match(/^\s*(Outperform|Market Perform|Underperform)\s*$/im);
    return {
      ticker: tk?.[1] || null,
      rating: normalizarRating(rating?.[1]),
      ratingBruto: rating?.[1] || null,
      precoAlvo: num(alvo?.[2]),
      preco: num(preco?.[1]),
      upside: upside ? num(upside[1]) / 100 : null,
      dividendYield: null,
      moeda: alvo?.[1] || 'BRL',
    };
  },
};

/*
 * Rede de segurança para casa sem extrator próprio.
 *
 * Reconhece os rótulos mais comuns em português e inglês. O que ele acha vale;
 * o que não acha vira pendência, e a pendência é o sinal de que aquela casa
 * merece um extrator dedicado.
 */
function extratorGenerico(t) {
  /*
   * O preço-alvo só é aceito com marcador de moeda junto.
   *
   * Sem isso, "Target Price – BRL (YE26) 21.50" casava com o 26 do ano do
   * exercício e o Klabin saía valendo R$ 26 em vez de R$ 21,50. Exigir R$,
   * BRL, US$ ou USD antes do número custa alguns relatórios sem alvo, que
   * viram pendência visível, e evita um preço-alvo errado, que não vira nada.
   */
  const alvo = t.match(/(?:pre[çc]o[- ]alvo|target price|price target)[^\n]{0,40}?R\$\s*([\d.,]+)/i)
    || t.match(/(?:pre[çc]o[- ]alvo|target price|price target)[^\n]{0,40}?BRL\s*([\d.,]+)/i)
    // Moeda depois do número, como no BBI: "Target Price: 53.00 (BRL)".
    || t.match(/(?:pre[çc]o[- ]alvo|target price|price target)[:\s][^\n]{0,20}?([\d.,]+)\s*\((?:BRL|R\$)\)/i);
  const preco = t.match(/(?:pre[çc]o (?:atual|da a[çc][ãa]o)|current price|last price|share price)[^\d\n]{0,30}?([\d.,]+)/i);
  // A recomendação não sai daqui: a primeira palavra em qualquer lugar do texto era "agreed to sell", "Sell Side
  // Analysts", "Sell-out rose". Ela vem do quadro da casa (_sellside-recomendacao.mjs).
  /*
   * O ticker do genérico só vale ancorado num rótulo.
   *
   * A varredura solta pegava o primeiro código que aparecesse no corpo, e um
   * flash setorial de distribuição de combustíveis foi atribuído à Petrobras
   * porque ela era citada no texto. Atribuição errada é pior do que ausência:
   * sem ticker o documento vira pendência visível, com o ticker errado ele
   * entra no consenso de uma empresa que nunca foi objeto do relatório.
   */
  const tk = t.match(/(?:ticker|BBG|Bloomberg)[^A-Z\n]{0,12}([A-Z]{4}\d{1,2})\b/i);
  return {
    ticker: tk?.[1] || null,
    precoAlvo: num(alvo?.[1]),
    preco: num(preco?.[1]),
    upside: null,
    dividendYield: null,
    moeda: 'BRL',
  };
}

// --------------------------------------------------------------- classificação

/** Nome do arquivo -> alvo, casa e data. */
function lerNome(arquivo) {
  const base = path.basename(arquivo, '.txt');
  // "<Alvo> - <Casa> - DD-MM-AA", com o alvo podendo conter " - " no meio.
  const partes = base.split(' - ');
  const dt = dataDoNome(partes[partes.length - 1] || '');
  const casa = partes.length >= 3 ? partes[partes.length - 2] : null;
  const alvo = partes.slice(0, Math.max(1, partes.length - 2)).join(' - ');
  return { alvo: alvo.trim(), casa: casa?.trim() || null, dt };
}

function classificar(alvo, dentroDeMacro) {
  if (dentroDeMacro || /^macro\b/i.test(alvo)) return 'macro';
  if (/^setorial\b/i.test(alvo)) return 'setorial';
  return 'empresa';
}

// ------------------------------------------------------------------- varredura

/*
 * A varredura não chama `stat` em arquivo nenhum.
 *
 * O acervo mora num disco de rede do Drive para Desktop, onde cada `stat` é
 * uma ida ao servidor. Com 10.940 arquivos isso levava mais de vinte minutos
 * só para MONTAR a lista, antes de ler o primeiro relatório. `withFileTypes`
 * já diz o que é pasta e o que é arquivo sem custo nenhum, e a data de
 * modificação só é buscada na hora de decidir se aquele arquivo precisa ser
 * relido, uma vez por arquivo em vez de duas.
 */
function varrer(raizTexto) {
  const achados = [];
  for (const item of fs.readdirSync(raizTexto, { withFileTypes: true })) {
    if (!item.isDirectory() || !/^\d{4}-\d{2}$/.test(item.name)) continue;
    const mes = item.name;
    const pastaMes = path.join(raizTexto, mes);

    for (const c of fs.readdirSync(pastaMes, { withFileTypes: true })) {
      if (!c.isDirectory()) continue;
      const casa = canonizarCasa(c.name);
      if (soCasa && casa !== canonizarCasa(soCasa)) continue;

      const filas = [[path.join(pastaMes, c.name), false]];
      while (filas.length) {
        const [pasta, emMacro] = filas.pop();
        for (const f of fs.readdirSync(pasta, { withFileTypes: true })) {
          const caminho = path.join(pasta, f.name);
          if (f.isDirectory()) { filas.push([caminho, emMacro || /macro/i.test(f.name)]); continue; }
          if (!f.name.toLowerCase().endsWith('.txt')) continue;
          achados.push({ caminho, mes, casa, emMacro });
        }
      }
    }
  }
  return achados;
}

// ------------------------------------------------------------------- principal

async function principal() {
  const acervo = acharAcervo();
  if (!acervo) {
    console.error('');
    console.error('  Não achei a pasta do acervo.');
    console.error('');
    console.error('  Ela precisa estar sincronizada pelo Google Drive para Desktop. Se estiver');
    console.error('  em "Compartilhados comigo", clique com o botão direito na pasta pelo');
    console.error('  navegador, escolha Organizar > Adicionar atalho ao Drive, e aponte para');
    console.error('  "Meu Drive". Sem o atalho, o Drive para Desktop não a sincroniza.');
    console.error('');
    console.error('  Ou passe o caminho à mão: --pasta="/caminho/para/Consolidação SellSide"');
    console.error('');
    process.exit(1);
  }

  const raizTexto = path.join(acervo, 'SellSide-Texto');
  console.log('');
  console.log(`  Acervo: ${acervo}`);

  const inicio = Date.now();
  const arquivos = varrer(raizTexto);
  console.log(`  ${arquivos.length} relatórios em texto (lista montada em ${((Date.now() - inicio) / 1000).toFixed(0)}s)`);
  console.log('');

  let registro = { versao: VERSAO, itens: {} };
  try { registro = JSON.parse(fs.readFileSync(fs.existsSync(REGISTRO) ? REGISTRO : REGISTRO_DE_VERDADE, 'utf8')); } catch { /* primeira rodada */ }
  if (ENSAIO) console.log(`  Ensaio: grava em ${SAIDA} e ${REGISTRO}; o índice e o registro de verdade não mudam.`);

  // O catálogo da B3 serve à recomendação (relatório de mais de uma empresa) e à dedução do ticker pelo nome.
  let catalogo = null;
  try { catalogo = JSON.parse(fs.readFileSync(CATALOGO, 'utf8')); } catch { /* sem catálogo, sem dedução */ }

  const itens = [];
  const pendencias = [];
  let reaproveitados = 0;
  let lidos = 0;
  let semTexto = 0;
  let cursor = 0;

  /*
   * As leituras vão em paralelo porque o gargalo é latência, não disco.
   *
   * O acervo mora num disco de rede: cada arquivo custa 1,27s medido, e são
   * 90 KB. Ou seja, o tempo é ida e volta até o Google, não transferência.
   * Em fila única isso daria quase quatro horas para os 10.940 relatórios;
   * com trabalhadores concorrentes o tempo cai para a ordem de minutos, porque
   * as esperas acontecem ao mesmo tempo. Extrair texto é barato e não compete.
   */
  const PARALELO = 24;

  async function trabalhar() {
    while (cursor < arquivos.length) {
      const a = arquivos[cursor++];
      // `bruta` é o caminho como está no disco (chave do registro de leitura); `chave` é o nome
      // consertado, que é o do PDF e o que a tela usa para abrir o relatório.
      const bruta = path.relative(raizTexto, a.caminho);
      const chave = consertarMojibake(bruta);
      const guardado = registro.itens?.[bruta];
      a.casa = consertarMojibake(a.casa);
      const versaoAtual = VERSAO[canonizarCasa(a.casa)] ?? VERSAO[a.casa] ?? VERSAO.generico;

      let st = null;
      try { st = await fs.promises.stat(a.caminho); } catch { continue; }
      a.bytes = st.size;
      a.modificado = st.mtimeMs;

      if (guardado && guardado.modificado === a.modificado && guardado.versao === versaoAtual && guardado.item?.chave === chave) {
        if (guardado.item) itens.push(guardado.item);
        if (guardado.pendencia) pendencias.push(guardado.pendencia);
        reaproveitados++;
        continue;
      }

      const { alvo, casa: casaDoNome, dt } = lerNome(consertarMojibake(a.caminho));
      const casa = canonizarCasa(casaDoNome || a.casa);
      const tipo = classificar(alvo, a.emMacro);
      let texto = '';
      try { texto = await fs.promises.readFile(a.caminho, 'utf8'); } catch { /* arquivo em trânsito */ }
      lidos++;
      if (lidos % 100 === 0) {
        const seg = (Date.now() - inicio) / 1000;
        const falta = ((arquivos.length - lidos) / (lidos / seg) / 60).toFixed(0);
        const linha = `lendo ${lidos}/${arquivos.length} · ${(lidos / seg).toFixed(1)}/s · ~${falta} min restantes`;
        process.stdout.write(`\r  ${linha}   `);
        /*
         * O mesmo progresso vai para um arquivo, porque `stdout` redirecionado
         * é bufferizado em bloco: com saída em arquivo o contador só apareceria
         * a cada alguns milhares de linhas, e uma rodada longa parece travada.
         */
        try { fs.writeFileSync(PROGRESSO, linha + '\n'); } catch { /* sem progresso, sem drama */ }
      }

      /*
       * Texto que não veio não vira registro.
       *
       * Arquivo que o Drive ainda não baixou volta com erro (ou vazio), e o
       * item feito disso sai sem moeda, ticker, alvo nem nota. Gravado no
       * registro com a data do arquivo, ele nunca mais era relido: foi assim
       * que 391 relatórios de outubro de 2026 ficaram vazios, e a rodada que
       * relê uma casa inteira (versão nova) trocaria registro bom por vazio a
       * cada leitura que falhasse. Vale o que o registro já tinha, que volta a
       * ser lido na rodada seguinte (a versão ou a data não batem); item novo
       * entra vazio no índice desta rodada, mas fora do registro.
       */
      if (!texto && guardado?.item) {
        itens.push(guardado.item);
        if (guardado.pendencia) pendencias.push(guardado.pendencia);
        semTexto++;
        continue;
      }
      if (!texto) semTexto++;

      const extrair = EXTRATORES[casa] || extratorGenerico;
      const dados = texto ? extrair(texto) : {};

      /*
       * O nome do arquivo precisa aparecer no documento.
       *
       * O acervo tem arquivo trocado: "Petrobras - Safra - 04-05-26.txt" é um
       * relatório da Bradsaúde, e cita "Petrobras" zero vezes. Sem esta
       * conferência, o preço-alvo de R$ 13,50 da Bradsaúde entrava no consenso
       * da Petrobras, empresa que negocia a R$ 47. Deduzir a empresa pelo nome
       * só vale quando o conteúdo confirma; quando não confirma, o documento
       * vira pendência em vez de virar atribuição errada.
       */
      const semAcento = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      /*
       * A palavra precisa COMEÇAR onde diz, não aparecer no meio de outra.
       *
       * Com `includes` solto, "Rede D'Or - Safra" passou por um relatório da
       * CSN só porque "rede" aparece dentro de "parede", e o preço-alvo de
       * R$ 8,30 da CSN foi parar no gráfico da Rede D'Or. A fronteira fica só
       * ANTES: o texto escreve "PRIO3" e o arquivo diz "PRIO", então exigir
       * fronteira depois barraria relatório legítimo.
       */
      const corpo = semAcento(texto.slice(0, 60000));
      const palavras = semAcento(alvo).split(/[^a-z0-9]+/).filter((p) => p.length >= 4);
      const nomeConfere = !palavras.length
        || palavras.some((p) => new RegExp(`(^|[^a-z0-9])${p}`).test(corpo));

      /*
       * A recomendação vem do quadro da casa, nunca de palavra solta no texto
       * (_sellside-recomendacao.mjs). BTG, BBI e Itaú BBA leem a nota de um
       * rótulo fixo no próprio extrator. Os tickers só servem para escolher
       * entre os quadros de um relatório de mais de uma empresa, e o nome do
       * arquivo só conta quando confere com o conteúdo.
       */
      if (!NOTA_PELO_EXTRATOR.has(casa)) {
        const pistas = [dados.ticker, ...(nomeConfere ? [catalogo ? resolverEmpresa(catalogo, alvo) : null, ...tickersDoNome(alvo)] : [])];
        // O acervo chama algumas empresas pelo emissor que não negocia (BTGH, MTPN) e o quadro traz o papel (BPAC11, MULT3).
        for (const t of [...pistas]) { const papel = PAPEL_DA_EMPRESA[String(t || '').replace(/\d+$/, '')]; if (papel) pistas.push(papel); }
        Object.assign(dados, recomendacaoDoQuadro(casa, texto, { tickers: pistas, nome: nomeConfere ? alvo : '' }));
      }

      /*
       * O "E" do cabeçalho não é marcador confiável de estimativa.
       *
       * Medido no acervo: caixas que ainda marcam o ano corrente como
       * realizado, e caixas que trazem 2026 sem o E sendo obviamente
       * projeção. A regra que vale é a data do relatório: ano igual ou
       * posterior ao ano em que a casa escreveu é projeção.
       */
      const projecoes = texto ? extrairProjecoes(casa, texto) : null;
      if (projecoes && dt) {
        const anoDoRelatorio = Number(dt.slice(0, 4));
        for (const [ano, v] of Object.entries(projecoes)) v.projetado = Number(ano) >= anoDoRelatorio;
      }

      const base = { chave, casa, tipo, alvo, dt, mes: a.mes, bytes: a.bytes, nomeConfere, ...dados, projecoes };

      // Macro e setorial não têm ticker único: entram no acervo, fora do consenso.
      const faltando = [];
      if (tipo === 'empresa') {
        if (!base.ticker) faltando.push(nomeConfere ? 'ticker' : 'nome do arquivo não confere com o conteúdo');
        if (base.precoAlvo === null || base.precoAlvo === undefined) faltando.push('preço-alvo');
        if (!base.rating) faltando.push('recomendação');
      }
      if (!dt) faltando.push('data');

      const item = { ...base, versao: versaoAtual };
      const pendencia = faltando.length ? { chave, casa, tipo, alvo, faltando } : null;

      itens.push(item);
      if (pendencia) pendencias.push(pendencia);
      if (texto) registro.itens[bruta] = { modificado: a.modificado, versao: versaoAtual, item, pendencia };
    }
  }

  await Promise.all(Array.from({ length: PARALELO }, trabalhar));
  process.stdout.write('\r' + ' '.repeat(60) + '\r');

  /*
   * O mesmo relatório pode chegar duas vezes com o mesmo nome consertado: o texto de nome
   * estragado que veio do Drive e o texto extraído do PDF de nome certo. Fica um só, o mais
   * completo (com ticker, preço-alvo e recomendação), e no empate o maior texto.
   */
  {
    const pontos = (x) => (x.ticker ? 4 : 0) + (x.precoAlvo != null ? 2 : 0) + (x.rating ? 1 : 0);
    const porChave = new Map();
    for (const x of itens) {
      const atual = porChave.get(x.chave);
      if (!atual || pontos(x) > pontos(atual) || (pontos(x) === pontos(atual) && (x.bytes || 0) > (atual.bytes || 0))) porChave.set(x.chave, x);
    }
    const antes = itens.length;
    itens.splice(0, itens.length, ...porChave.values());
    const mantidas = new Set(itens.map((x) => x.chave));
    for (let i = pendencias.length - 1; i >= 0; i--) if (!mantidas.has(pendencias[i].chave)) pendencias.splice(i, 1);
    const vistas = new Set();
    for (let i = pendencias.length - 1; i >= 0; i--) { if (vistas.has(pendencias[i].chave)) pendencias.splice(i, 1); else vistas.add(pendencias[i].chave); }
    if (antes !== itens.length) console.log(`  ${antes - itens.length} duplicata(s) de nome consertado removida(s)`);
  }

  /*
   * Segunda passada: quem não tem ticker no texto tenta pelo nome do arquivo.
   *
   * Metade das casas nomeia pela empresa ("Klabin", "Cyrela") e não pelo papel,
   * e nem todo relatório repete o código lá dentro. Esta passada não relê
   * arquivo nenhum, só o nome, então custa nada e roda também sobre o que veio
   * do registro. A origem fica anotada: ticker lido no documento é uma coisa,
   * ticker deduzido do nome é outra, e quem lê a tela tem direito de saber.
   */
  if (catalogo) {
    for (const item of itens) {
      if (item.ticker) { item.tickerDe = 'documento'; continue; }
      if (item.tipo !== 'empresa') continue;
      // Nome que não aparece no próprio documento não serve para deduzir empresa.
      if (item.nomeConfere === false) continue;
      const prefixo = resolverEmpresa(catalogo, item.alvo);
      if (!prefixo) continue;
      item.ticker = prefixo;
      item.tickerDe = 'nome do arquivo';
    }
    // A pendência de ticker some para quem foi resolvido agora.
    for (let i = pendencias.length - 1; i >= 0; i--) {
      const p = pendencias[i];
      const item = itens.find((x) => x.chave === p.chave);
      if (item?.ticker) p.faltando = p.faltando.filter((f) => f !== 'ticker');
      if (!p.faltando.length) pendencias.splice(i, 1);
    }
  }

  // Arquivo que saiu do Drive sai do registro, senão o índice guarda o que não existe mais.
  const vivos = new Set(arquivos.map((a) => path.relative(raizTexto, a.caminho)));
  for (const chave of Object.keys(registro.itens || {})) if (!vivos.has(chave)) delete registro.itens[chave];

  relatar(itens, pendencias, { lidos, reaproveitados });
  if (semTexto) console.log(`  ${semTexto} sem texto nesta rodada (o Drive não entregou): ficou o registro anterior, e a próxima rodada tenta de novo`);

  if (conferir) {
    console.log('  Conferência: nada gravado.');
    console.log('');
    return;
  }

  fs.writeFileSync(SAIDA, JSON.stringify({
    geradoEm: new Date().toISOString(),
    acervo: path.basename(acervo),
    total: itens.length,
    itens,
    pendencias,
  }));
  registro.versao = VERSAO;
  fs.writeFileSync(REGISTRO, JSON.stringify(registro));
  try { fs.unlinkSync(PROGRESSO); } catch { /* já não existe */ }
  console.log(`  Gravado: ${path.relative(RAIZ, SAIDA)} (${(fs.statSync(SAIDA).size / 1048576).toFixed(1)} MB)`);
  console.log('');
}

function relatar(itens, pendencias, { lidos, reaproveitados }) {
  const porCasa = new Map();
  for (const i of itens) {
    if (!porCasa.has(i.casa)) porCasa.set(i.casa, { total: 0, empresa: 0, comAlvo: 0, comTicker: 0 });
    const c = porCasa.get(i.casa);
    c.total++;
    if (i.tipo === 'empresa') {
      c.empresa++;
      if (i.precoAlvo !== null) c.comAlvo++;
      if (i.ticker) c.comTicker++;
      if (i.tickerDe === 'documento') c.tickerNoTexto = (c.tickerNoTexto || 0) + 1;
    }
  }

  console.log('  casa              docs   empresa   com ticker   (no texto)   com preço-alvo');
  for (const [casa, c] of [...porCasa].sort((a, b) => b[1].total - a[1].total)) {
    const pc = (n) => (c.empresa ? `${Math.round((n / c.empresa) * 100)}%` : '–');
    console.log(`  ${String(casa).padEnd(16)} ${String(c.total).padStart(5)}   ${String(c.empresa).padStart(7)}   ${pc(c.comTicker).padStart(10)}   ${pc(c.tickerNoTexto || 0).padStart(10)}   ${pc(c.comAlvo).padStart(14)}`);
  }
  console.log('');
  console.log(`  ${lidos} lidos agora, ${reaproveitados} reaproveitados do registro`);
  if (pendencias.length) {
    const porMotivo = new Map();
    for (const p of pendencias) for (const f of p.faltando) porMotivo.set(f, (porMotivo.get(f) || 0) + 1);
    console.log(`  ${pendencias.length} com pendência: ${[...porMotivo].map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  }
  console.log('');
}

principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
