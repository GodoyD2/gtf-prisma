// Consulta ao acervo de research: consenso, preço-alvo no tempo e cobertura.
//
// Lê `cache/sellside.json`, produzido por `scripts/sellside.mjs`, e responde
// por EMPRESA, não por papel. Um relatório sobre a Petrobras vale para PETR3 e
// PETR4; agrupar por ticker partiria o consenso em dois pela classe da ação.
// A chave é o prefixo (as quatro primeiras letras), que é o emissor.

import fs from 'node:fs';
import {acervoNuvem} from './_sellside-nuvem.js';
import { emissorNegociado, PAPEL_DA_EMPRESA } from './_precos-ativo.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let base = null;
let porEmpresa = null;
let carimbo = null;
let nomes = null;

/*
 * O nome da empresa vem do catálogo da B3, não do acervo.
 *
 * O acervo escreve o nome de oito jeitos ("Petrobras (PN)", "Petrobras",
 * "PETR4"); o catálogo tem um nome só por emissor, e é o que serve para
 * procurar por empresa em vez de por código.
 */
/*
 * O catálogo da B3 não conhece o emissor de destino do remapeamento.
 *
 * "ROXO" não está lá, porque a B3 não cataloga emissor estrangeiro de BDR.
 * Quando o nome falta, vale o do prefixo de origem, que é como a empresa é
 * conhecida ("NUBANK"), em vez de a linha aparecer sem nome nenhum.
 */
function nomeDaEmpresa(prefixo) {
  const nomes = catalogoDeNomes();
  if (nomes[prefixo]) return nomes[prefixo];
  for (const [origem, papel] of Object.entries(PAPEL_DA_EMPRESA)) {
    if (papel.replace(/\d+$/, '') === prefixo && nomes[origem]) return nomes[origem];
  }
  return '';
}

function catalogoDeNomes() {
  if (nomes) return nomes;
  nomes = {};
  try {
    const c = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'empresas-b3.json'), 'utf8'));
    for (const e of c.empresas || []) if (e.prefixo && !nomes[e.prefixo]) nomes[e.prefixo] = e.pregao || e.razao || '';
  } catch { /* em produção vem do bundle, preenchido abaixo */ }
  return nomes;
}

export function definirNomes(mapa) { if (mapa) nomes = mapa; }

/*
 * O índice em memória se rende quando o arquivo muda.
 *
 * `npm run sellside` reescreve o cache, e sem esta conferência a tela continua
 * servindo o índice velho até alguém reiniciar o servidor. Foi o que
 * aconteceu na primeira verificação: o acervo já tinha 104 relatórios da
 * Petrobras e a tela dizia "sem cobertura". Um `stat` por requisição é barato
 * e evita a pior classe de erro, que é a tela certa mostrando dado velho.
 */
function mudou(arquivo) {
  try {
    const st = fs.statSync(arquivo);
    const atual = `${st.mtimeMs}|${st.size}`;
    if (atual === carimbo) return false;
    carimbo = atual;
    return true;
  } catch {
    return carimbo !== null ? (carimbo = null, true) : false;
  }
}

/*
 * A chave da empresa é o emissor que NEGOCIA, não o que o nome resolveu.
 *
 * O acervo escreve "Multiplan" e "MULT3" em relatórios diferentes, e o
 * catálogo da B3 devolve MTPN para um e MULT para o outro: a mesma companhia
 * aparecia duas vezes na busca e duas vezes na lista de pares do setor. Passar
 * pelo `emissorNegociado` funde as duas, e de quebra é o que leva os 26
 * relatórios da Nubank para debaixo da ROXO34.
 */
const prefixoDe = (ticker) => {
  const p = String(ticker || '').toUpperCase().replace(/\d+$/, '') || null;
  return p ? emissorNegociado(p) : null;
};

/*
 * Uma casa fala uma vez por dia sobre uma empresa.
 *
 * O acervo tem o mesmo relatório em português e em inglês, variantes com "#2"
 * no nome e versões "ERRATUM" que corrigem a anterior. Sem juntar, a mesma casa
 * entraria duas vezes no consenso e o preço-alvo mediano sairia enviesado para
 * quem publica em dois idiomas. Vence o registro mais completo; empatado,
 * vence a errata, que por definição é a correção.
 */
function completude(item) {
  let n = 0;
  for (const c of ['precoAlvo', 'rating', 'preco', 'upside', 'dividendYield']) {
    if (item[c] !== null && item[c] !== undefined) n++;
  }
  if (/erratum|errata|revis/i.test(item.alvo || '')) n += 0.5;
  return n;
}

/*
 * Local lê o arquivo; produção lê o bundle.
 *
 * `cache/` não sobe para a Vercel, porque tudo na raiz do projeto vira arquivo
 * estático público e o índice entregaria research de terceiros a quem soubesse
 * a URL. Em produção os dados vêm de `api/_ativo-dados.js`, que por estar
 * dentro de `api/` e começar com `_` entra na função e não é servido. Mesmo
 * caminho do `api/_base.js`.
 */
async function indexar() {
  const remoto = await acervoNuvem();
  const arquivo = path.join(RAIZ, 'cache', 'sellside.json');
  const temArquivo = fs.existsSync(arquivo);
  if (remoto && base===remoto && porEmpresa) return porEmpresa;
  if (!remoto && porEmpresa && (!temArquivo || !mudou(arquivo))) return porEmpresa;
  porEmpresa = null;

  if (remoto) { base=remoto; if(!nomes){try{nomes=(await import('./_ativo-dados.js')).nomes;}catch{}} }
  else if (temArquivo) {
    try { base = JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { base = null; }
  } else {
    try {
      const bundle = await import('./_ativo-dados.js');
      base = bundle.sellside;
      if (bundle.nomes) nomes = bundle.nomes;
    } catch { base = null; }
  }
  if (!base) base = { itens: [], pendencias: [], geradoEm: null };

  porEmpresa = new Map();
  const vistos = new Map();

  for (const item of base.itens || []) {
    if (item.tipo !== 'empresa' || !item.ticker || !item.dt) continue;
    const prefixo = prefixoDe(item.ticker);
    if (!prefixo) continue;

    const chave = `${prefixo}|${item.casa}|${item.dt}`;
    const anterior = vistos.get(chave);
    if (anterior && completude(anterior) >= completude(item)) continue;
    vistos.set(chave, item);
  }

  for (const item of vistos.values()) {
    const prefixo = prefixoDe(item.ticker);
    if (!porEmpresa.has(prefixo)) porEmpresa.set(prefixo, []);
    porEmpresa.get(prefixo).push(item);
  }
  for (const lista of porEmpresa.values()) lista.sort((a, b) => (a.dt < b.dt ? 1 : -1));

  return porEmpresa;
}

const mediana = (v) => {
  const s = [...v].sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/*
 * Preço-alvo fora de escala do próprio papel é atribuição errada, não opinião.
 *
 * A trava de nome não pega tudo: "Rede D'Or - Safra" é um relatório da CSN e
 * passou porque a palavra "rede" aparece solta no texto. O sintoma, esse sim,
 * é inconfundível: alvo de R$ 8,30 num papel que negociava a R$ 47.
 *
 * Os limites saíram da distribuição real de 4.132 pares alvo/preço do acervo:
 * o percentil 0,1% é 0,36 e o 99,9% é 3,98. Chamada baixista de verdade chega
 * a 0,33 (Raízen pela UBS) e otimista a 5,0 (Armac pelo Santander), então a
 * faixa aceita vai de 0,25 a 6 e só recusa o que nenhuma casa publicaria.
 * O registro não some: sai do consenso e do gráfico e é contado à parte.
 */
const RAZAO_MINIMA = 0.25;
const RAZAO_MAXIMA = 6;

/*
 * O preço que a casa imprime é conferido contra o fechamento da B3, e perde.
 *
 * Medido no acervo: 95,2% dos relatórios com preço em real batem com o
 * fechamento do dia dentro de 10%, e os 4,8% restantes são erro de extração,
 * não divergência de fonte. A UBS erra 9 das 11 vezes em que imprime preço,
 * e o estrago aparecia na coluna "Potencial": alvo de R$ 25 sobre um preço
 * lido como R$ 3,90 virava +541%. O potencial passa a ser medido contra o
 * fechamento, que é o mesmo número que a trava de escala já usava.
 */
function anotarContraOPreco(lista, serie) {
  if (!serie?.d?.length) return lista;
  return lista.map((i) => {
    let k = -1;
    for (let x = 0; x < serie.d.length; x++) { if (serie.d[x] <= i.dt) k = x; else break; }
    if (k < 0 || !serie.c[k]) return i;
    const precoNaData = serie.c[k];
    const anotado = { ...i, precoNaData };
    if (!Number.isFinite(i.precoAlvo) || (i.moeda || 'BRL') !== 'BRL') return anotado;
    const razao = i.precoAlvo / precoNaData;
    if (razao >= RAZAO_MINIMA && razao <= RAZAO_MAXIMA) return anotado;
    return { ...anotado, foraDeEscala: { razao, precoNaData } };
  });
}

/** Tudo que o acervo sabe sobre uma empresa. `alvo` aceita ticker ou prefixo. */
export async function consultarAtivo(alvo, { meses = 12, serie = null } = {}) {
  const mapa = await indexar();
  const prefixo = prefixoDe(alvo);
  const lista = anotarContraOPreco(mapa.get(prefixo) || [], serie);
  if (!lista.length) return { prefixo, encontrado: false, geradoEm: base?.geradoEm || null };

  /*
   * O consenso é a foto de HOJE: a última palavra de cada casa.
   *
   * Somar todos os relatórios daria peso maior a quem escreve mais, e
   * misturaria preço-alvo de um ano atrás com o de ontem. Casa que não fala há
   * mais de um ano sai do consenso e fica só na cobertura, porque preço-alvo
   * velho não é opinião corrente.
   */
  const corte = new Date();
  corte.setMonth(corte.getMonth() - meses);
  const limite = corte.toISOString().slice(0, 10);

  const ultimaPorCasa = new Map();
  for (const item of lista) {
    if (!ultimaPorCasa.has(item.casa)) ultimaPorCasa.set(item.casa, item);
  }

  const correntes = [...ultimaPorCasa.values()].filter((i) => i.dt >= limite);
  /*
   * Só entra no consenso o preço-alvo em real.
   *
   * Casa que cobre a ADR publica os dois: "Target Price US$24.00 / R$60.00".
   * Misturar as duas moedas numa mediana produz um número que não existe em
   * nenhum relatório, e ainda por cima puxado para baixo. Alvo em dólar fica
   * de fora e é contado à parte, para a tela poder dizer que ele existe.
   */
  const comAlvo = correntes.filter((i) => Number.isFinite(i.precoAlvo) && (i.moeda || 'BRL') === 'BRL' && !i.foraDeEscala);
  const foraDeMoeda = correntes.filter((i) => Number.isFinite(i.precoAlvo) && (i.moeda || 'BRL') !== 'BRL').length;
  const alvos = comAlvo.map((i) => i.precoAlvo);

  const consenso = {
    casas: correntes.length,
    comPrecoAlvo: comAlvo.length,
    alvoEmOutraMoeda: foraDeMoeda,
    alvoMediano: mediana(alvos),
    alvoMinimo: alvos.length ? Math.min(...alvos) : null,
    alvoMaximo: alvos.length ? Math.max(...alvos) : null,
    compra: correntes.filter((i) => i.rating === 'compra').length,
    neutro: correntes.filter((i) => i.rating === 'neutro').length,
    venda: correntes.filter((i) => i.rating === 'venda').length,
    foraDeEscala: correntes.filter((i) => i.foraDeEscala).length,
    maisRecente: correntes.length ? correntes.reduce((a, b) => (a.dt > b.dt ? a : b)).dt : null,
  };

  return {
    prefixo,
    encontrado: true,
    geradoEm: base?.geradoEm || null,
    tickers: [...new Set(lista.map((i) => i.ticker))],
    principal: papelPrincipal(lista),
    nome: nomeDaEmpresa(prefixo),
    consenso,
    porCasa: correntes
      .map((i) => ({
        casa: i.casa, dt: i.dt, rating: i.rating, ratingBruto: i.ratingBruto,
        precoAlvo: i.precoAlvo, preco: i.preco, precoNaData: i.precoNaData ?? null, upside: i.upside,
        dividendYield: i.dividendYield, moeda: i.moeda, tickerDe: i.tickerDe, chave: i.chave,
        foraDeEscala: i.foraDeEscala || null,
      }))
      .sort((a, b) => (a.dt < b.dt ? 1 : -1)),
    // O gráfico tem eixo em reais: alvo em dólar não pode ser desenhado nele.
    alvoNoTempo: lista
      .filter((i) => Number.isFinite(i.precoAlvo) && (i.moeda || 'BRL') === 'BRL' && !i.foraDeEscala)
      .map((i) => ({ dt: i.dt, casa: i.casa, precoAlvo: i.precoAlvo, rating: i.rating }))
      .sort((a, b) => (a.dt < b.dt ? -1 : 1)),
    projecoes: projecoesDoAtivo(lista),
    documentos: lista.map((i) => ({ dt: i.dt, casa: i.casa, alvo: i.alvo, chave: i.chave })),
    cobertura: {
      documentos: lista.length,
      casas: [...new Set(lista.map((i) => i.casa))].sort(),
      primeiro: lista[lista.length - 1]?.dt || null,
      ultimo: lista[0]?.dt || null,
    },
  };
}

/*
 * O papel negociável vem antes do prefixo.
 *
 * Quando o ticker foi deduzido do nome do arquivo sobra só o emissor ("PETR"),
 * e a lista de empresas exibia isso no lugar de um papel que existe no pregão.
 * Havendo os dois, ganha o completo, e entre PETR3 e PETR4 ganha o mais citado
 * pelas próprias casas, que é o que elas cobrem.
 */
function papelPrincipal(lista) {
  /*
   * Empresa remapeada tem o papel certo na tabela, e os tickers do acervo são
   * do emissor errado: contar frequência ali devolveria "NUFN" como papel da
   * Nubank. A tabela vence porque foi conferida contra a base de preço.
   */
  const remapeado = PAPEL_DA_EMPRESA[prefixoDe(lista[0]?.ticker)]
    || Object.entries(PAPEL_DA_EMPRESA).find(([, p]) => p.replace(/\d+$/, '') === prefixoDe(lista[0]?.ticker))?.[1];
  if (remapeado) return remapeado;

  const contagem = new Map();
  for (const i of lista) contagem.set(i.ticker, (contagem.get(i.ticker) || 0) + 1);
  // Começa com letra e tem quatro posições alfanuméricas: B3SA3 é ticker.
  const completos = [...contagem].filter(([t]) => /^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(t));
  if (completos.length) return completos.sort((a, b) => b[1] - a[1])[0][0];
  return [...contagem.keys()][0] || null;
}

/*
 * Consenso das projeções: a mediana do que as casas esperam por ano.
 *
 * Só entra a última palavra de cada casa, como no preço-alvo, e só o que a
 * própria casa marcou como projeção. EPS em dólar fica de fora: o P/L
 * projetado é calculado contra um preço em real.
 */
export function projecoesDoAtivo(lista, { meses = 12 } = {}) {
  const corte = new Date();
  corte.setMonth(corte.getMonth() - meses);
  const limite = corte.toISOString().slice(0, 10);

  const ultimaPorCasa = new Map();
  for (const i of lista) {
    if (!i.projecoes || i.dt < limite) continue;
    if (!ultimaPorCasa.has(i.casa)) ultimaPorCasa.set(i.casa, i);
  }

  /*
   * Ano já fechado não é projeção, é história.
   *
   * `projetado` marca o ano contra a data DO RELATÓRIO, então um documento de
   * 2025 traz 2025 como projeção e ele continuava sendo o primeiro cartão da
   * tela. Vinte empresas exibiam "P/L 2025E" em setembro de 2026.
   */
  const anoCorrente = new Date().getFullYear();

  /*
   * O lucro por ação de duas casas nem sempre está na MESMA base.
   *
   * Em papel cotado por unit, quase todas publicam por unit: eps vezes P/E
   * reproduz o preço da unit em ENGI11, KLBN11, SANB11, BPAC11, ALUP11 e
   * TAEE11, com razão entre 0,98 e 1,09. Mas na Energisa a Santander publica
   * numa base própria (LPA 0,78 com P/E 16,4, que implica um preço de R$ 12,79
   * num papel a R$ 47,50), e a mediana entre bases diferentes não quer dizer
   * nada: o P/L 2026 da Energisa saía a 21,6 vezes contra 11,1 do corrente.
   *
   * A própria casa entrega o teste. Ela publica o P/E junto do LPA, e o produto
   * dos dois tem de ser o preço do papel na data. Quem erra esse produto por
   * mais de 30% está em outra base ou foi mal extraído, e fica de fora; quem
   * não publica P/E não dá para conferir e entra, porque a alternativa seria
   * jogar fora as casas que publicam menos.
   */
  const BASE_TOLERADA = 0.3;
  const forgeDeBase = (i, v) => {
    const ref = i.precoNaData ?? i.preco;
    if (!Number.isFinite(ref) || !Number.isFinite(v.pe) || v.pe <= 0) return false;
    return Math.abs((v.eps * v.pe) / ref - 1) > BASE_TOLERADA;
  };

  const porAno = new Map();
  for (const i of ultimaPorCasa.values()) {
    for (const [ano, v] of Object.entries(i.projecoes)) {
      if (!v.projetado || Number(ano) < anoCorrente) continue;
      if (!Number.isFinite(v.eps) || (v.moedaEps && v.moedaEps !== 'BRL')) continue;
      if (forgeDeBase(i, v)) continue;
      if (!porAno.has(ano)) porAno.set(ano, []);
      porAno.get(ano).push({ casa: i.casa, eps: v.eps, lucro: v.lucro ?? null, pe: v.pe ?? null, dt: i.dt });
    }
  }

  return [...porAno.entries()]
    .map(([ano, casas]) => {
      const eps = casas.map((c) => c.eps).sort((a, b) => a - b);
      const meio = Math.floor(eps.length / 2);
      return {
        ano: Number(ano),
        casas: casas.length,
        epsMediano: eps.length % 2 ? eps[meio] : (eps[meio - 1] + eps[meio]) / 2,
        epsMinimo: eps[0],
        epsMaximo: eps[eps.length - 1],
        porCasa: casas.sort((a, b) => (a.dt < b.dt ? 1 : -1)),
      };
    })
    .filter((x) => x.casas >= 1)
    .sort((a, b) => a.ano - b.ano);
}

/**
 * Todos os registros de uma empresa, o mais recente primeiro, anotados contra o fechamento da B3
 * (`precoNaData`, `foraDeEscala`). É a matéria-prima das revisões do sistema de valor
 * (api/_valor-sinais.js), que precisa da palavra ANTERIOR de cada casa, não só da última.
 */
export async function listaDaEmpresa(alvo, { serie = null } = {}) {
  const mapa = await indexar();
  return anotarContraOPreco(mapa.get(prefixoDe(alvo)) || [], serie);
}

/** Empresas com cobertura, para a busca. */
export async function listarCobertos() {
  const mapa = await indexar();
  const saida = [];
  for (const [prefixo, lista] of mapa) {
    saida.push({
      prefixo,
      nome: nomeDaEmpresa(prefixo),
      principal: papelPrincipal(lista),
      tickers: [...new Set(lista.map((i) => i.ticker))],
      documentos: lista.length,
      casas: new Set(lista.map((i) => i.casa)).size,
      ultimo: lista[0]?.dt || null,
    });
  }
  return saida.sort((a, b) => b.documentos - a.documentos);
}

/** Estado do acervo, para a tela poder carimbar a data e mostrar o que faltou. */
export async function estadoDoAcervo() {
  await indexar();
  return {
    geradoEm: base?.geradoEm || null,
    sincronizacao: base?.sincronizacao || null,
    documentos: base?.total ?? (base?.itens?.length || 0),
    /*
     * O índice local guarda os itens; o publicado guarda só o resumo.
     *
     * Calcular quando falta mantém a tela igual nos dois ambientes. Sem isso a
     * quebra por tipo aparecia em produção e sumia no desenvolvimento, que é o
     * jeito mais eficiente de alguém achar que quebrou alguma coisa.
     */
    porTipo: base?.porTipo || (base?.itens || []).reduce((m, i) => ({ ...m, [i.tipo]: (m[i.tipo] || 0) + 1 }), {}),
    casas: base?.casas?.length ? base.casas : [...new Set((base?.itens || []).map((i) => i.casa))].sort(),
    empresas: porEmpresa.size,
    // Em produção o índice é enxuto e guarda só a contagem de pendências.
    pendencias: typeof base?.pendencias === 'number' ? base.pendencias : (base?.pendencias?.length || 0),
  };
}

/** Descarta o índice em memória. Usado depois de uma nova varredura. */
export function esquecerSellside() { base = null; porEmpresa = null; }
