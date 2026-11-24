// ETFs do site público (research/etf.js: #/etfs e #/etf/<TICKER>), refeitos toda noite. Pedido do dono, 24/11/2026:
// "conseguimos colocar ETFs não? no Prisma. Os da bolsa do Brasil pelo menos". O Prisma interno já tinha página de
// ETF (a tela Ativo, desde 28/09/2026); faltava o site.
//
//   npm run etfs:dados                       grava historico/etfs/lista.json
//   ETFS_SAIDA=<arquivo> npm run etfs:dados  ensaio: grava em outro arquivo (as rodadas do site sobem historico/);
//                                            os caches da B3 em cache/ são gravados igual (não vão ao ar)
//   ETFS_SEM_B3=1                            não consulta a B3: só o que já está guardado em cache/
//
// QUEM ENTRA: a linha 'etf' do universo (preço, giro, retornos e risco do COTAHIST) que está numa lista OFICIAL de
// ETFs da B3, a de renda variável ou a de cripto, e gira o piso de página do site (LIQUIDEZ_DO_SITE, a régua das
// ações). O tipo 'etf' do universo é dedução (código BDI 14 sem FII no nome) e erra: oito FI-Infra (CDII11, ISNT11,
// as "ISENTO") e 39 BDRs de ETF americano caem nele. O que fica de fora vai no arquivo com o motivo (`fora`).
// Os ETFs de RENDA FIXA (a lista ETF-RF da B3, 78 em 24/11/2026) não entram: não têm uma linha no COTAHIST (B5P211,
// IMAB11, LFTS11, FIXA11 e BDAP11 conferidos no de 2026, contra 222 pregões do BOVA11), e sem série não há página.
//
// FONTES, uma por pedaço:
// - B3, as listas: fundsListedProxy/Search/GetListFunds (typeFund ETF, ETF-CRIPTO, ETF-RF e FI-INFRA; páginas de 60,
//   porque 200 volta vazio), guardadas em cache/etfs-b3-listas.json e refeitas com mais de 3 dias. Falhou: ficam as
//   guardadas. Trazem o código (acrônimo), o nome oficial e o nome de pregão.
// - CVM, o cadastro de fundos (registro_fundo_classe.zip, em cache/cvm_registro.zip, que o simulador-fundos rebaixa
//   uma vez por semana): CNPJ, gestor, administrador, custodiante, situação e o patrimônio com a data dele. O
//   casamento é pelo NOME OFICIAL inteiro: o da B3 igual ao da classe ou do fundo na CVM, sem acento, pontuação e
//   espaço, e só entre as classes de fundo de índice (FIIM). Em 24/11/2026 os 112 casaram com um e um só, e o CNPJ que
//   a própria B3 dá (GetDetailFund) bateu nos quatro conferidos (BOVA11, IVVB11, HASH11, NDIV11). Nome que não casa,
//   ou que casa com dois CNPJs, fica sem os dados da CVM: nunca com os de um nome parecido.
// - B3, os rendimentos: fundsProxy/fundsCall/GetListedSupplementFunds (os 12 meses de proventos que a B3 mostra para
//   o fundo), só a cota negociada (o ISIN do COTAHIST, de cache/consolidador-tipos.json; sem ele, BR<código>CTF).
//   Um fundo por consulta, guardado 7 dias (cache/etfs-b3-rendimentos.json), até ETFS_B3_MAX (40) por rodada com 2 s
//   entre uma e outra, primeiro os nunca consultados e os mais negociados. A primeira falha para as consultas da
//   rodada: é o host que corta o IP depois de algumas centenas, e a rodada da noite depende dele.
// - A série é a do historico/precos/<TICKER>.json (o mesmo preço ajustado das ações), lida pela página: aqui só o
//   primeiro pregão dela ("negocia desde").
//
// As contas são funções sem rede, testadas em tests/etfs-dados.test.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LIQUIDEZ_DO_SITE } from './_site-regras.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const SAIDA = process.env.ETFS_SAIDA ? path.resolve(process.env.ETFS_SAIDA) : path.join(RAIZ, 'historico', 'etfs', 'lista.json');
const CACHE_LISTAS = path.join(CACHE, 'etfs-b3-listas.json');
const CACHE_REND = path.join(CACHE, 'etfs-b3-rendimentos.json');
/** Orçamento de consultas à B3 do dia, dividido com o etfs-fora (rendimentos dos BDRs de ETF): { dia, usadas }. */
export const ORCAMENTO_B3 = path.join(CACHE, 'etfs-b3-orcamento.json');
const ZIP_CVM = path.join(CACHE, 'cvm_registro.zip');
const SEM_B3 = process.env.ETFS_SEM_B3 === '1';
const MAX_B3 = Number(process.env.ETFS_B3_MAX ?? 40);
const DIAS_LISTAS = 3;
const DIAS_REND = 7;
const UA = 'Mozilla/5.0 (Macintosh) trading-floor/0.1';
/** As listas da B3 que dão página (renda variável e cripto) e as que só explicam quem ficou de fora. */
export const LISTAS_COM_PAGINA = { ETF: 'rv', 'ETF-CRIPTO': 'cripto' };
const LISTAS = ['ETF', 'ETF-CRIPTO', 'ETF-RF', 'FI-INFRA'];

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const rd = (x, c) => (fin(x) ? Number(x.toFixed(c)) : null);
const lerJson = (f, padrao = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return padrao; } };
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const diasDesde = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 86400000 : Infinity);

/* ------------------------------------------------------------------ contas sem rede */

/**
 * A data de Brasília (AAAA-MM-DD) de um instante. As datas que a página imprime ("consulta de", "arquivo de") são
 * desta: pelo UTC, a rodada das 21h30 carimbava o dia seguinte, e o zip da CVM salvo às 22h17 de 17/11 saía de 18/11.
 */
export const diaSp = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
const hojeIso = () => diaSp();

/**
 * O fator que leva o rendimento da data com à escala de hoje: a razão entre o preço ajustado e o bruto do mesmo
 * papel (cache/historico-precos.json, a série que a página desenha), no último pregão até a data com. A B3 publica o
 * valor na unidade da cota da data com (a lição do desdobramento de 55:1 da Seagate nos BDRs): num desdobramento de
 * 2:1 depois do pagamento, o R$ 1,00 de antes vale R$ 0,50 por cota de hoje. Sem a série, 1 (em 24/11/2026 nenhum dos
 * 13 que distribuem teve evento na janela).
 */
export function escalaNaData(serie, datas, dia) {
  if (!serie || !Array.isArray(serie.b) || !Array.isArray(serie.c) || !Array.isArray(datas) || !fin(serie.i)) return 1;
  let baixo = 0; let alto = datas.length - 1; let j = -1;
  while (baixo <= alto) { const m = (baixo + alto) >> 1; if (datas[m] <= dia) { j = m; baixo = m + 1; } else alto = m - 1; }
  for (let k = j - serie.i; k >= 0; k--) {
    const b = serie.b[k]; const c = serie.c[k];
    if (fin(b) && fin(c) && b > 0 && c > 0) return c / b;
  }
  return 1;
}

/** As consultas à B3 já feitas hoje (data de Brasília) pelos dois scripts dos ETFs. */
export function lerOrcamento(arq = ORCAMENTO_B3, hoje = diaSp()) {
  const o = lerJson(arq, null);
  return o && o.dia === hoje && fin(o.usadas) ? o : { dia: hoje, usadas: 0 };
}

/** Chave do casamento B3 x CVM: o nome oficial sem acento, pontuação e espaço. */
export const chaveDoNome = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** "16/11/2026" -> "2026-11-16". */
export const paraIso = (s) => { const m = String(s || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
/** "0,19162490000" ou "1.234,5" -> número. */
export const paraNumero = (s) => { if (typeof s === 'number') return s; const n = Number(String(s ?? '').trim().replace(/\./g, '').replace(',', '.')); return String(s ?? '').trim() && fin(n) ? n : null; };

// Grafias da marca e dos índices que a regra de caixa (primeira letra maiúscula) estragaria.
const GRAFIAS = {
  ISHARES: 'iShares', IBOVESPA: 'Ibovespa', IBOV: 'Ibov', 'BM&FBOVESPA': 'BM&FBovespa', MARKETVECTOR: 'MarketVector', ORANJEBTC: 'OranjeBTC',
  HASHDEX: 'Hashdex', 'B-INDEX': 'B-Index', NASDAQ: 'Nasdaq', 'NASDAQ-100': 'Nasdaq-100', IBRX: 'IBrX', 'IBRX-50': 'IBrX-50', '(IBRX-100)': '(IBrX-100)',
  'IBRX-100': 'IBrX-100', DOLAR: 'Dólar', INDICE: 'Índice', VETTAFI: 'VettaFi', BLUESTAR: 'BlueStar', 'FANG+T': 'FANG+', 'ALL-WORLD': 'All-World',
  'USD-BRL': 'USD-BRL', 'U.S.': 'U.S.', IT: 'It', NU: 'Nu', QUANTO: 'Quanto', TRN: 'TRN', 'S&P/B3': 'S&P/B3', 'S&P500®': 'S&P 500', 'S&P500': 'S&P 500',
  REALBRL: 'Real BRL', 'IAGRO-FFS': 'IAgro-FFS', '25/50': '25/50', SMARTREBAL: 'Smart Rebal', CICLICOS: 'Cíclicos', BLACKROCK: 'BlackRock',
  GESTAO: 'Gestão', JPMORGAN: 'JPMorgan', ITAU: 'Itaú',
};
// Siglas que ficam em caixa alta.
const SIGLAS = new Set(['S&P', 'MSCI', 'FTSE', 'LBMA', 'CME', 'CF', 'NYSE', 'US', 'USD', 'BRL', 'ESG', 'AI', 'B3', 'BB', 'BTG', 'ETF', 'XRP', 'IDIV', 'IFNC',
  'IMAT', 'PIBB', 'IABR', 'AUVP', 'TEVA', 'DEX', 'NEOS', 'BR+', 'S1', 'BESST', 'QR', 'XP', 'BNP', 'CSI', 'AMC', 'IFIX', 'SMLL', 'DAP5', 'DEFI', 'MVIS', 'GP', 'EUA', 'NCI', 'IE', 'BR']);
const MINUSCULAS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'EM', 'A', 'O']);

/**
 * Nome de exibição a partir do nome oficial da B3 (o mesmo da CVM): sem "classe de índice", "fundo de índice",
 * "responsabilidade limitada" e "investimento no exterior", e na caixa de título com as grafias da marca e das
 * siglas. "ISHARES IBOVESPA CLASSE DE ÍNDICE - RESPONSABILIDADE LIMITADA" -> "iShares Ibovespa".
 */
export function nomeDeExibicao(oficial) {
  let s = String(oficial || '').toUpperCase().replace(/\s+/g, ' ').trim();
  s = s.replace(/^CLASSE\s+[A-Z]\s+DA\s+/, '');
  s = s.replace(/^B-\s+INDEX\b/, 'B-INDEX');
  // O corte: do primeiro "classe de índice" ou "fundo de (investimento de/em cotas de) índice" em diante.
  s = s.replace(/\s*(?:\b(?:DE\s+)?FUNDO\s+DE\s+(?:INVESTIMENTO\s+(?:DE|EM\s+COTAS\s+DE\s+\S+\s+DE)\s+)?[ÍI]NDICE|CLASSE\s+(?:[A-Z]\s+)?DE\s+[ÍI]NDICE|FUNDO\s+DE\s+INVESTIMENTO\s+EM\s+COTAS)\b.*$/, '');
  s = s.replace(/\s*-?\s*\b(?:RESPONSABILIDADE\s+LIMITADA|RESP\.?\s+LIMITADA|INVESTIMENTO\s+NO\s+EXTERIOR)\b.*$/, '');
  s = s.replace(/\s*\((?:[A-Z]{5,})\)\s*$/, ''); // "(NDXHIEN)": a sigla do índice no fim, que ninguém lê
  s = s.replace(/[\s\-/]+$/, '').replace(/\s+DE$/, '').trim();
  if (!s) return String(oficial || '').trim();
  const palavras = s.split(' ');
  return palavras.map((p, i) => {
    if (GRAFIAS[p]) return GRAFIAS[p];
    if (SIGLAS.has(p)) return p;
    if (i > 0 && MINUSCULAS.has(p)) return p.toLowerCase();
    if (/^\d/.test(p) || /^[A-Z]\d/.test(p)) return p; // 500, 25/50, S1BK
    return p.split(/([-/])/).map((q) => (q === '-' || q === '/' || SIGLAS.has(q) ? q : GRAFIAS[q] || q.charAt(0) + q.slice(1).toLowerCase())).join('');
  }).join(' ').replace(/S&P 500 S&P 500/, 'S&P 500');
}

/** Nome de empresa (gestora, administradora, custodiante) em caixa de título, sem "LTDA" e "S.A." soltos. */
export function nomeDeEmpresa(s) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return t.replace(/\s*[-–]?\s*\b(?:LTDA\.?|S\.?\s?\/?A\.?|S\/A)\s*$/i, '').split(' ').map((p, i) => {
    const P = p.toUpperCase();
    if (GRAFIAS[P]) return GRAFIAS[P];
    if (/^(?:S\/A|S\.A\.?|SA)$/.test(P)) return 'S.A.';
    if (/^(?:DTVM|CTVM|BTG|BNP|XP|BB|BV|BRL|J\.P\.|UBS|HSBC|BR|II|III|IV|QR|3R)$/.test(P)) return P;
    if (i > 0 && MINUSCULAS.has(P)) return P.toLowerCase();
    return P.charAt(0) + P.slice(1).toLowerCase();
  }).join(' ');
}

/** CSV da CVM (separado por ";", primeira linha de cabeçalho) em objetos, coluna por nome. */
export function lerCsvCvm(texto) {
  const linhas = String(texto || '').split(/\r?\n/).filter(Boolean);
  if (!linhas.length) return [];
  const cab = linhas[0].split(';');
  return linhas.slice(1).map((l) => { const c = l.split(';'); return Object.fromEntries(cab.map((k, i) => [k, c[i] ?? ''])); });
}

/**
 * Índice do cadastro: chave do nome (da classe e do fundo dela) -> [{ classe, fundo }], só classes de fundo de índice.
 * Uma chave com dois CNPJs diferentes é ambígua e não casa ninguém.
 */
export function indiceDoCadastro(classes, fundos) {
  const fundoPorId = new Map(fundos.map((f) => [f.ID_Registro_Fundo, f]));
  const porNome = new Map();
  for (const c of classes) {
    if (!/FIIM/.test(c.Tipo_Classe || '')) continue;
    const f = fundoPorId.get(c.ID_Registro_Fundo) || null;
    for (const n of new Set([c.Denominacao_Social, f?.Denominacao_Social].filter(Boolean))) {
      const k = chaveDoNome(n);
      if (!k) continue;
      if (!porNome.has(k)) porNome.set(k, []);
      porNome.get(k).push({ classe: c, fundo: f });
    }
  }
  return porNome;
}

/** O registro da CVM de um nome oficial da B3, ou null (sem nome, ou nome com mais de um CNPJ). */
export function doCadastro(indice, nomeOficial) {
  const achados = indice.get(chaveDoNome(nomeOficial)) || [];
  const cnpjs = new Set(achados.map((x) => x.classe.CNPJ_Classe));
  if (cnpjs.size !== 1) return null;
  const { classe: c, fundo: f } = achados[0];
  // A CVM escreve o número com ponto decimal ("18485873683.21"), sem separador de milhar.
  const pl = String(c.Patrimonio_Liquido || '').trim() ? Number(c.Patrimonio_Liquido) : null;
  return {
    cnpj: c.CNPJ_Classe || null,
    gestor: nomeDeEmpresa(f?.Gestor),
    admin: nomeDeEmpresa(f?.Administrador),
    custodiante: nomeDeEmpresa(c.Custodiante),
    situacao: c.Situacao || null,
    pl: fin(pl) && pl > 0 ? Math.round(pl) : null,
    plEm: /^\d{4}-\d{2}-\d{2}$/.test(c.Data_Patrimonio_Liquido || '') ? c.Data_Patrimonio_Liquido : null,
  };
}

/**
 * Os rendimentos que a B3 publica para o fundo (GetListedSupplementFunds), só os da cota negociada: [data-com,
 * pagamento, valor por cota, tipo]. A resposta traz o que foi pago a outras séries de cota e a recibos, com outro ISIN.
 * Fundo que a B3 não conhece (sem `code`) devolve null.
 */
export function rendimentosDaResposta(d, codigo, isin) {
  if (!d || typeof d !== 'object' || !d.code) return null;
  const cota = new RegExp(`^BR${codigo}CTF`);
  const daCota = (x) => (isin ? (x.isinCode || x.assetIssued) === isin : cota.test(x.isinCode || x.assetIssued || ''));
  return (Array.isArray(d.cashDividends) ? d.cashDividends : [])
    .filter(daCota)
    .map((x) => [paraIso(x.lastDatePrior), paraIso(x.paymentDate), paraNumero(x.rate), /AMORT/i.test(x.label || '') ? 'amortizacao' : 'rendimento'])
    .filter(([dc, , v]) => dc && fin(v) && v > 0)
    .sort((a, b) => b[0].localeCompare(a[0]));
}

/** Soma do que foi pago por cota com data-com nos 365 dias até `ate`, e quantos pagamentos. */
export function somaDe12Meses(lista, ate) {
  const corte = new Date(Date.parse(`${ate}T12:00:00Z`) - 365 * 86400000).toISOString().slice(0, 10);
  const dentro = (lista || []).filter(([dc, , , tipo]) => dc > corte && dc <= ate && tipo === 'rendimento');
  return { soma: rd(dentro.reduce((s, x) => s + x[2], 0), 8), n: dentro.length };
}

/**
 * A ordem das consultas de rendimento: quem nunca foi consultado primeiro, depois quem tem a consulta mais velha,
 * e no empate os mais negociados. Só quem passou de `dias`.
 */
export function filaDeRendimentos(etfs, guardados, dias = DIAS_REND, agora = Date.now()) {
  const idade = (a) => { const em = guardados[a]?.em; return em ? (agora - Date.parse(em)) / 86400000 : Infinity; };
  return etfs.filter((e) => idade(e.a) > dias)
    .sort((x, y) => (idade(y.a) === Infinity) - (idade(x.a) === Infinity) || idade(y.a) - idade(x.a) || (y.liq || 0) - (x.liq || 0));
}

/**
 * Quem tem página e quem fica de fora (com o motivo), a partir das linhas 'etf' do universo e das listas da B3.
 * `listas`: { ETF: [{ acronym, fundName, tradingName }], 'ETF-CRIPTO': [...], 'ETF-RF': [...], 'FI-INFRA': [...] }.
 */
export function separar(linhasEtf, listas, piso = LIQUIDEZ_DO_SITE) {
  const daLista = new Map();
  for (const tf of LISTAS) for (const x of listas?.[tf] || []) if (x?.acronym && !daLista.has(x.acronym)) daLista.set(x.acronym, { tf, x });
  const entram = []; const fora = {};
  for (const l of linhasEtf) {
    if (l.sucedidaPor) continue;
    const t = l.ticker; const a = t.slice(0, 4);
    const achado = /3[1-9]$/.test(t) ? null : daLista.get(a);
    if (/3[1-9]$/.test(t)) { fora[t] = 'BDR de ETF lá fora (a B3 lista como BDR)'; continue; }
    if (!achado) { fora[t] = 'fora das listas de ETF da B3'; continue; }
    if (!LISTAS_COM_PAGINA[achado.tf]) { fora[t] = achado.tf === 'FI-INFRA' ? 'FI-Infra (a B3 lista como FI-Infra, não como ETF)' : `na lista ${achado.tf} da B3`; continue; }
    if (!((l.liquidez || 0) >= piso)) { fora[t] = `giro abaixo de R$ ${Math.round(piso / 1000)} mil por dia`; continue; }
    entram.push({ l, tf: achado.tf, b3: achado.x });
  }
  return { entram, fora };
}

/* ------------------------------------------------------------------ rede */

async function pedirJson(url, prazo = 30000) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(prazo) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const t = await r.text();
  let j;
  try { j = JSON.parse(t); } catch { throw new Error('resposta que não é JSON'); }
  // Com "Accept: application/json" o fundsProxy da B3 devolve o JSON DENTRO de uma string (o mesmo do
  // GetListedSupplementCompany dos BDRs); sem o cabeçalho, o objeto.
  if (typeof j === 'string' && /^\s*[[{]/.test(j)) { try { j = JSON.parse(j); } catch { throw new Error('resposta que não é JSON'); } }
  return j;
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64');

/** As quatro listas da B3, página por página (60 por página). Lista que vem vazia ou falha derruba a rodada inteira. */
async function listasDaB3() {
  const out = {};
  for (const tf of LISTAS) {
    out[tf] = [];
    for (let p = 1; p <= 10; p++) {
      const j = await pedirJson(`https://sistemaswebb3-listados.b3.com.br/fundsListedProxy/Search/GetListFunds/${b64({ language: 'pt-br', typeFund: tf, pageNumber: p, pageSize: 60, keyword: '' })}`);
      out[tf].push(...(Array.isArray(j?.results) ? j.results : []).map((x) => ({ acronym: x.acronym, fundName: x.fundName, tradingName: x.tradingName })));
      await espera(1500);
      if (!j?.page?.totalPages || p >= j.page.totalPages) break;
    }
    if (!out[tf].length) throw new Error(`lista ${tf} da B3 veio vazia`);
  }
  return out;
}

async function rendimentosNaB3(codigo, isin) {
  const d = await pedirJson(`https://sistemaswebb3-listados.b3.com.br/fundsProxy/fundsCall/GetListedSupplementFunds/${b64({ cnpj: '0', identifierFund: codigo, typeFund: 7 })}`);
  if (!d || typeof d !== 'object') throw new Error('resposta vazia');
  return rendimentosDaResposta(d, codigo, isin);
}

/** registro_classe.csv e registro_fundo.csv do zip da CVM (ISO-8859-1), pelo unzip do sistema. */
function lerCadastroCvm() {
  if (!fs.existsSync(ZIP_CVM)) return null;
  const ler = (entrada) => {
    const r = spawnSync('unzip', ['-p', ZIP_CVM, entrada], { maxBuffer: 256 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(`unzip ${entrada}: ${String(r.stderr || '').trim()}`);
    return lerCsvCvm(new TextDecoder('latin1').decode(r.stdout));
  };
  const em = diaSp(fs.statSync(ZIP_CVM).mtime);
  return { em, indice: indiceDoCadastro(ler('registro_classe.csv'), ler('registro_fundo.csv')) };
}

/* ------------------------------------------------------------------ rodada */

async function main() {
  const avisos = [];
  const uni = lerJson(path.join(CACHE, 'universo.json'));
  if (!uni?.empresas) throw new Error('sem cache/universo.json');
  const linhasEtf = Object.values(uni.empresas).filter((l) => l.tipo === 'etf');

  // 1. As listas da B3.
  let guardadas = lerJson(CACHE_LISTAS);
  if (!SEM_B3 && diasDesde(guardadas?.em) > DIAS_LISTAS) {
    try {
      const listas = await listasDaB3();
      guardadas = { em: new Date().toISOString(), listas };
      fs.writeFileSync(CACHE_LISTAS, JSON.stringify(guardadas));
      console.log(`  listas da B3: ${LISTAS.map((tf) => `${tf} ${listas[tf].length}`).join(', ')}`);
    } catch (e) {
      if (!guardadas?.listas) throw new Error(`listas da B3: ${e.message}, e não há listas guardadas`);
      avisos.push(`listas da B3 não vieram (${e.message}): ficam as de ${guardadas.em.slice(0, 10)}`);
    }
  }
  if (!guardadas?.listas) throw new Error('sem as listas de ETF da B3 (rode sem ETFS_SEM_B3)');
  const { entram, fora } = separar(linhasEtf, guardadas.listas);

  // 2. O cadastro da CVM.
  let cvm = null;
  try { cvm = lerCadastroCvm(); } catch (e) { avisos.push(`cadastro da CVM ilegível (${e.message})`); }
  if (!cvm) avisos.push('sem o cadastro da CVM (cache/cvm_registro.zip): os ETFs saem sem gestora e patrimônio');

  // 3. Os rendimentos, poucos por rodada.
  const guardRend = lerJson(CACHE_REND, {});
  const tipos = lerJson(path.join(CACHE, 'consolidador-tipos.json'), {});
  const consultas = { feitas: 0, parou: null };
  // Até ETFS_B3_MAX por dia, somando as do etfs-fora (rendimentos dos BDRs de ETF), que roda depois.
  const orc = lerOrcamento();
  const livres = Math.max(0, MAX_B3 - orc.usadas);
  if (!SEM_B3 && livres > 0) {
    const fila = filaDeRendimentos(entram.map((x) => ({ a: x.l.ticker.slice(0, 4), t: x.l.ticker, liq: x.l.liquidez })), guardRend).slice(0, livres);
    for (const e of fila) {
      try {
        const lista = await rendimentosNaB3(e.a, tipos[e.t]?.isin || null);
        guardRend[e.a] = { em: new Date().toISOString(), ...(lista ? { lista } : { nada: true }) };
        consultas.feitas += 1;
      } catch (err) { consultas.parou = `${e.t}: ${err.message}`; break; }
      await espera(2000);
    }
    fs.writeFileSync(CACHE_REND, JSON.stringify(guardRend));
    fs.writeFileSync(ORCAMENTO_B3, JSON.stringify({ dia: orc.dia, usadas: orc.usadas + consultas.feitas }));
  }

  // 4. A lista do site.
  const cal = lerJson(path.join(RAIZ, 'historico', 'precos', 'datas.json'));
  const desdeDe = (t) => { const p = lerJson(path.join(RAIZ, 'historico', 'precos', `${t}.json`)); return p && cal?.datas ? cal.datas[p.i] || null : null; };
  let semCvm = 0; let comRend = 0; let desconhecidos = 0;
  // O preço bruto e o ajustado de cada papel (cache/historico-precos.json): só para levar o rendimento à escala de hoje.
  const historico = entram.some((x) => guardRend[x.l.ticker.slice(0, 4)]?.lista?.length) ? lerJson(path.join(CACHE, 'historico-precos.json')) : null;
  const etfs = entram.map(({ l, tf, b3 }) => {
    const a = l.ticker.slice(0, 4);
    const c = cvm ? doCadastro(cvm.indice, b3.fundName) : null;
    if (!c) semCvm += 1;
    // Fundo que a B3 não reconhece (`nada`) não é "não pagou": fica como não consultado.
    const g = guardRend[a]?.nada ? null : guardRend[a];
    if (guardRend[a]?.nada) desconhecidos += 1;
    const serie = historico?.series?.[l.ticker];
    const lista = (g?.lista || []).map(([dc, pg, v, tp]) => [dc, pg, rd(v * escalaNaData(serie, historico?.datas, dc), 8), tp]);
    const r = g ? somaDe12Meses(lista, l.dataPreco || hojeIso()) : null;
    if (r?.n) comRend += 1;
    const rk = l.risco || {};
    return {
      t: l.ticker, a, n: nomeDeExibicao(b3.fundName), oficial: String(b3.fundName || '').replace(/\s+/g, ' ').trim(), pregao: l.nome, g: LISTAS_COM_PAGINA[tf],
      preco: l.preco, dataPreco: l.dataPreco, liq: Math.round(l.liquidez || 0), ret: l.retornos || null,
      risco: { vol1a: rd(rk.vol1a, 4), dd: rd(rk.drawdownAtual, 4), ddMax: rd(rk.drawdownMax5a, 4), min52: rk.min52 ?? null, max52: rk.max52 ?? null, mm200: rk.mm200 ?? null, acimaMm200: rk.acimaMm200 ?? null },
      desde: desdeDe(l.ticker),
      ...(c || {}),
      // Rendimentos: null = a B3 ainda não foi consultada para este fundo; [] = consultada, nada nos 12 meses dela.
      rend: g ? { em: diaSp(Date.parse(g.em)), lista: lista.slice(0, 24), soma12m: r?.soma ?? 0, n12m: r?.n ?? 0 } : null,
    };
  }).sort((x, y) => y.liq - x.liq);

  const nomes = new Map(LISTAS.map((tf) => [tf, new Set((guardadas.listas[tf] || []).map((x) => x.acronym))]));
  const noUniverso = new Set(linhasEtf.map((l) => l.ticker.slice(0, 4)));
  const saida = {
    geradoEm: new Date().toISOString(),
    dataPreco: etfs.map((e) => e.dataPreco).filter(Boolean).sort().pop() || null,
    piso: LIQUIDEZ_DO_SITE,
    listasEm: guardadas.em,
    cadastroEm: cvm?.em || null,
    regra: `ETFs das listas oficiais da B3 (renda variável e cripto) com giro de R$ ${Math.round(LIQUIDEZ_DO_SITE / 1000)} mil por dia na média de dois meses`,
    contagem: {
      paginas: etfs.length, rv: etfs.filter((e) => e.g === 'rv').length, cripto: etfs.filter((e) => e.g === 'cripto').length,
      rendaFixaSemPreco: (guardadas.listas['ETF-RF'] || []).length,
      listadosSemPreco: [...nomes.get('ETF'), ...nomes.get('ETF-CRIPTO')].filter((a) => !noUniverso.has(a)).length,
    },
    fora,
    etfs,
  };
  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  fs.writeFileSync(`${SAIDA}.tmp`, JSON.stringify(saida));
  fs.renameSync(`${SAIDA}.tmp`, SAIDA);

  const porMotivo = {};
  for (const [t, m] of Object.entries(fora)) (porMotivo[m] ||= []).push(t);
  console.log(`  ${etfs.length} ETFs com página (${saida.contagem.rv} de renda variável, ${saida.contagem.cripto} de cripto) em ${path.relative(RAIZ, SAIDA)}`);
  for (const [m, ts] of Object.entries(porMotivo)) console.log(`  de fora, ${m}: ${ts.length} (${ts.slice(0, 14).join(' ')}${ts.length > 14 ? '…' : ''})`);
  console.log(`  renda fixa da B3 sem preço no COTAHIST: ${saida.contagem.rendaFixaSemPreco}; listados sem linha no universo (giro abaixo do corte da base): ${saida.contagem.listadosSemPreco}`);
  console.log(`  cadastro da CVM: ${etfs.length - semCvm} de ${etfs.length} casados pelo nome oficial${cvm ? ` (arquivo de ${cvm.em})` : ''}`);
  console.log(`  rendimentos da B3: ${consultas.feitas} consultas nesta rodada${consultas.parou ? ` (parou em ${consultas.parou})` : ''}; ${etfs.filter((e) => e.rend).length} fundos consultados, ${comRend} pagaram nos 12 meses${desconhecidos ? `, ${desconhecidos} que a B3 não reconheceu (ficam sem rendimento)` : ''}`);
  if (semCvm) console.log(`  sem cadastro da CVM: ${etfs.filter((e) => !e.cnpj).map((e) => e.t).join(' ')}`);
  for (const a of avisos) console.log(`  AVISO: ${a}`);
  return avisos.length || consultas.parou || semCvm ? 3 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().then((codigo) => process.exit(codigo)).catch((e) => { console.error(`  etfs-dados: ${e.message}`); process.exit(1); });
}
