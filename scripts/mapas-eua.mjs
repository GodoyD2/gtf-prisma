// Mapas do S&P 500 e do Nasdaq-100 do site (research/#/mapa/sp500 e #/mapa/nasdaq100; pedido do dono,
// 20/11/2026: "adicionar um SP500 heatmap também, e um da nasdaq"). Este script grava a BASE de cada índice:
// quais empresas, o setor, o tamanho do bloco e um retrato das cotações. A cotação do dia a página busca
// sozinha, no navegador de quem abre (research/mapas.js), e o retrato daqui só vale quando essa busca falha.
//
//   npm run mapas:eua            grava historico/mapas/sp500.json e historico/mapas/nasdaq100.json
//   MAPAS_SAIDA=<pasta>          grava em outra pasta (ensaio)
//
// Fontes (todas públicas, sem chave; conferidas em 20/11/2026):
// - S&P 500: a carteira diária do ETF SPY da State Street (planilha da SSGA): empresas e PESO no índice. O
//   setor vem dos onze ETFs setoriais da mesma casa (XLK, XLF, XLV, XLY, XLC, XLI, XLP, XLE, XLU, XLRE, XLB),
//   que juntos têm exatamente as empresas do S&P 500, cada uma num setor.
// - Nasdaq-100: a lista da própria Nasdaq (api.nasdaq.com/api/quote/list-type/nasdaq100), com o valor de
//   mercado. O bloco é do tamanho do VALOR DE MERCADO, não do peso no índice (o índice limita o peso das
//   maiores, e a carteira do ETF QQQ não baixa sem navegador). Setor: o do ETF setorial quando a empresa
//   também está no S&P 500; para as outras (umas quinze), o da tabela de ações da Nasdaq, traduzido.
// - Valor de mercado das empresas do S&P 500: a tabela de ações da Nasdaq (api/screener/stocks).
// - Retrato das cotações e o nome da empresa: a CNBC (quote.cnbc.com), a mesma fonte que a página usa ao vivo.
//
// Regras:
// - Uma empresa por bloco, como no mapa do Ibovespa: Alphabet (GOOGL e GOOG), Fox e News Corp têm duas
//   classes na carteira. No S&P 500 os pesos das classes se somam. No Nasdaq-100 cada classe vem com o valor
//   de mercado da empresa INTEIRA (GOOGL 3,35 tri e GOOG 3,33 tri em 20/11/2026): vale o maior, nunca a soma.
// - Linha da carteira que não é ação (caixa, direito, código como "2602335D") fica de fora.
// - Base com cara de resposta parcial não sai (conferirBase): fica a da noite anterior. Cada arquivo é
//   gravado ao lado e trocado no fim.
// - Conferência que o script imprime: a média das variações ponderada pelo tamanho do bloco contra a variação
//   do próprio índice na CNBC. No S&P 500 as duas ficam a poucos décimos; se não ficarem, peso ou junção de
//   classes está errado.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abasDoXlsx } from '../api/_planilha.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASTA = process.env.MAPAS_SAIDA ? path.resolve(process.env.MAPAS_SAIDA) : path.join(RAIZ, 'historico', 'mapas');
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** Setor de cada ETF setorial da SSGA, nos nomes do site. */
export const SETOR_DO_FUNDO = {
  xlk: 'Tecnologia', xlf: 'Financeiro', xlv: 'Saúde', xly: 'Consumo discricionário', xlc: 'Comunicação', xli: 'Indústria',
  xlp: 'Consumo básico', xle: 'Energia', xlu: 'Utilidades', xlre: 'Imobiliário', xlb: 'Materiais',
};
/** Setores da tabela de ações da Nasdaq, para as empresas do Nasdaq-100 que não estão no S&P 500. */
export const SETOR_DA_NASDAQ = {
  Technology: 'Tecnologia', 'Health Care': 'Saúde', 'Consumer Discretionary': 'Consumo discricionário', Industrials: 'Indústria',
  Finance: 'Financeiro', Telecommunications: 'Comunicação', 'Consumer Staples': 'Consumo básico', Energy: 'Energia',
  Utilities: 'Utilidades', 'Real Estate': 'Imobiliário', 'Basic Materials': 'Materiais',
};
const INDICES = {
  sp500: { nome: 'S&P 500', simbolo: '.SPX', tamanho: 'peso' },
  nasdaq100: { nome: 'Nasdaq-100', simbolo: '.NDX', tamanho: 'valor' },
};
const fundoDaSsga = (f) => `https://www.ssga.com/us/en/intermediary/library-content/products/fund-data/etfs/us/holdings-daily-us-en-${f}.xlsx`;
const MESES = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

/** "5,023,339,351,940", "$344.535", "-1.34%" e "UNCH" em número (percentual vira fração). */
export function numeroUs(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (/^unch/i.test(s)) return 0;
  const pct = s.endsWith('%');
  const n = Number(s.replace(/[$,%\s]/g, ''));
  if (!Number.isFinite(n)) return null;
  return pct ? n / 100 : n;
}

/** Código de ação da carteira: letras, com a classe depois do ponto (BRK.B). A Nasdaq escreve BRK/B. */
export const tickerValido = (t) => /^[A-Z]{1,5}(\.[A-Z])?$/.test(String(t || ''));
export const tickerPadrao = (t) => String(t || '').trim().toUpperCase().replace('/', '.');

/**
 * As linhas de ação de uma planilha de carteira da SSGA: { data, itens: [{ t, nome, peso }] }. O cabeçalho é a
 * linha com "Name" e "Ticker"; a data vem de "Holdings: As of 19-Nov-2026".
 */
export function carteiraDaSsga(linhas) {
  const i0 = linhas.findIndex((l) => l.includes('Ticker') && l.includes('Weight'));
  if (i0 < 0) return { data: null, itens: [] };
  const cab = linhas[i0];
  const [cN, cT, cW] = ['Name', 'Ticker', 'Weight'].map((k) => cab.indexOf(k));
  const quando = String((linhas.find((l) => /^Holdings/i.test(String(l[0] || ''))) || [])[1] || '');
  const m = /(\d{1,2})-([A-Za-z]{3})-(\d{4})/.exec(quando);
  const data = m && MESES[m[2].toLowerCase()] ? `${m[3]}-${MESES[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}` : null;
  const itens = [];
  for (const l of linhas.slice(i0 + 1)) {
    const t = tickerPadrao(l[cT]);
    const peso = Number(l[cW]);
    if (!tickerValido(t) || !(peso > 0)) continue;
    itens.push({ t, nome: String(l[cN] || '').replace(/\s+/g, ' ').trim(), peso });
  }
  return { data, itens };
}

/** A empresa de uma linha com classe no nome: "ALPHABET INC CL A" e "Alphabet Inc. Class C Capital Stock". */
export function chaveDaEmpresa(nome) {
  const s = String(nome || '').replace(/\s+/g, ' ').trim();
  const m = /^(.*?)[,.]?\s+(?:CL|CLASS)\s+[A-Z]\b/i.exec(s);
  return (m ? m[1] : s).toUpperCase().replace(/[.,]+$/, '');
}

/**
 * Nome para a tela: sem o tipo societário e a classe no fim e sem o "The" do começo ("Apple Inc." vira "Apple",
 * "Eli Lilly and Co" vira "Eli Lilly", "The Hershey Company" vira "Hershey"; só tirar o fim deixava "The Hershey").
 */
export function nomeCurto(nome) {
  let s = String(nome || '').replace(/\s+/g, ' ').trim();
  s = s.replace(/\s+(Class\s+[A-Z]\s+)?(Common|Capital|Ordinary)\s+(Stock|Shares?).*$/i, '').replace(/\s+(Class|CL)\s+[A-Z]$/i, '');
  for (let k = 0; k < 2; k++) {
    s = s.replace(/[,.]?\s+(and|&)\s+(Co|Company)\.?$/i, '')
      .replace(/[,.]?\s+(Inc|Incorporated|Corp|Corporation|Co|Company|PLC|Ltd|Limited|N\.?V|S\.?A|AG|SE|LP|L\.P)\.?$/i, '');
  }
  return s.replace(/^The\s+(?=\S)/i, '').trim();
}

/**
 * Junta as classes da mesma empresa: fica o código de maior tamanho, e o tamanho é a soma (peso no índice) ou o
 * maior (valor de mercado, que já vem da empresa inteira em cada classe).
 */
export function juntarClasses(itens, { somar }) {
  const por = new Map();
  for (const x of itens) {
    const k = chaveDaEmpresa(x.nome);
    const g = por.get(k);
    if (!g) { por.set(k, { ...x, classes: [], maiorClasse: x.tam }); continue; }
    // A classe nova é comparada com a maior classe até aqui, não com a soma (com três classes a soma enganaria).
    const maior = x.tam > g.maiorClasse;
    const tam = somar ? g.tam + x.tam : Math.max(g.tam, x.tam);
    const classes = [...g.classes, maior ? g.t : x.t];
    por.set(k, maior ? { ...x, tam, classes, maiorClasse: x.tam } : { ...g, tam, classes });
  }
  return [...por.values()].map(({ maiorClasse, ...x }) => x);
}

/** A hora das cotações: a mais nova entre as do dia mais comum (uma ação fora de hora não muda o dia do pregão). */
function horaDoPregao(horas) {
  const dias = {};
  for (const h of horas) { const d = h.slice(0, 10); dias[d] = (dias[d] || 0) + 1; }
  const dia = Object.keys(dias).sort((a, b) => dias[b] - dias[a] || (a < b ? 1 : -1))[0];
  let em = null;
  for (const h of horas) if (h.slice(0, 10) === dia && (!em || Date.parse(h) > Date.parse(em))) em = h;
  return em;
}

/**
 * As cotações da CNBC: { q: { T: [último, variação] }, nomes, status (por código), em, estado }. Linha sem preço
 * fica de fora. `em` e `estado` são os das AÇÕES (a cotação mais nova e o estado mais comum): o índice (código
 * com ponto na frente) segue como REG_MKT depois do fechamento, com a hora andando junto com o relógio, e só
 * vale se não vier ação nenhuma.
 */
export function cotacoesDaCnbc(json) {
  const bruto = json?.FormattedQuoteResult?.FormattedQuote;
  const lista = Array.isArray(bruto) ? bruto : bruto ? [bruto] : [];
  const q = {}; const nomes = {}; const status = {}; const estados = {}; const horas = [];
  let emDoIndice = null; let estadoDoIndice = null;
  for (const x of lista) {
    const t = tickerPadrao(x?.symbol);
    const ultimo = numeroUs(x?.last);
    if (!t || !fin(ultimo) || !(ultimo > 0)) continue;
    let v = numeroUs(x.change_pct);
    const ant = numeroUs(x.previous_day_closing);
    if (!fin(v) && fin(ant) && ant > 0) v = ultimo / ant - 1;
    q[t] = [Math.round(ultimo * 1e4) / 1e4, fin(v) ? Math.round(v * 1e5) / 1e5 : null];
    if (x.name) nomes[t] = String(x.name);
    if (x.curmktstatus) status[t] = String(x.curmktstatus);
    const quando = x.last_time && !Number.isNaN(Date.parse(x.last_time)) ? String(x.last_time) : null;
    if (t.startsWith('.')) { emDoIndice = emDoIndice || quando; estadoDoIndice = estadoDoIndice || status[t] || null; continue; }
    if (status[t]) estados[status[t]] = (estados[status[t]] || 0) + 1;
    if (quando) horas.push(quando);
  }
  const comum = Object.keys(estados).sort((a, b) => estados[b] - estados[a])[0] || null;
  return { q, nomes, status, em: horaDoPregao(horas) || emDoIndice, estado: comum || estadoDoIndice };
}

/** O endereço das cotações na CNBC, sem os campos de balanço (fica com 53 KB comprimidos nas 503 do S&P 500). */
export const urlDaCnbc = (tickers) => `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(tickers.join('|'))}&requestMethod=itv&noform=1&partnerId=2&fund=0&exthrs=0&output=json`;

/** Monta a base de um índice a partir das empresas já juntas ({ t, nome, tam, setor, cap, classes }). */
export function montarBase(indice, { carteira, empresas, cot, fonte }) {
  const def = INDICES[indice];
  const total = empresas.reduce((a, x) => a + x.tam, 0) || 1;
  const linhas = [...empresas].sort((a, b) => b.tam - a.tam).map((x) => [
    x.t,
    nomeCurto(cot?.nomes?.[x.t] || x.nome),
    x.setor || 'Outros',
    // Peso no índice como veio da carteira (S&P 500) ou a fatia do valor de mercado somado (Nasdaq-100), em %.
    Math.round((def.tamanho === 'peso' ? x.tam : (x.tam / total) * 100) * 1e4) / 1e4,
    fin(x.cap) && x.cap > 0 ? Math.round(x.cap / 1e7) / 100 : null,
    x.classes?.length ? x.classes : null,
  ]);
  const q = {};
  for (const l of linhas) if (cot?.q?.[l[0]]) q[l[0]] = cot.q[l[0]];
  const idx = cot?.q?.[def.simbolo] || null;
  return {
    geradoEm: new Date().toISOString(),
    indice,
    nome: def.nome,
    simbolo: def.simbolo,
    tamanho: def.tamanho,
    carteira: carteira || null,
    fonte,
    colunas: ['t', 'n', 's', 'w', 'cap', 'cls'],
    empresas: linhas,
    cotacoes: { em: cot?.em || null, status: cot?.estado || null, indice: idx, q },
  };
}

/** Recusa base com cara de resposta parcial: devolve a lista de problemas (vazia quando está boa). */
export function conferirBase(base) {
  const erros = [];
  const n = base.empresas.length;
  const soma = base.empresas.reduce((a, l) => a + l[3], 0);
  const semSetor = base.empresas.filter((l) => !l[2] || l[2] === 'Outros').length;
  const comCotacao = Object.keys(base.cotacoes?.q || {}).length;
  if (base.indice === 'sp500' && (n < 480 || n > 520)) erros.push(`${n} empresas (esperadas perto de 500)`);
  if (base.indice === 'nasdaq100' && (n < 95 || n > 105)) erros.push(`${n} empresas (esperadas perto de 100)`);
  if (soma < 97 || soma > 100.5) erros.push(`os tamanhos somam ${soma.toFixed(2)}%`);
  if (semSetor > n * 0.05) erros.push(`${semSetor} empresas sem setor`);
  if (comCotacao < n * 0.9) erros.push(`só ${comCotacao} de ${n} com cotação`);
  return erros;
}

/** Média das variações ponderada pelo tamanho do bloco, para conferir contra o índice. */
export function variacaoPonderada(base) {
  let w = 0; let s = 0;
  for (const l of base.empresas) { const v = base.cotacoes.q[l[0]]?.[1]; if (fin(v)) { w += l[3]; s += l[3] * v; } }
  return w > 0 ? s / w : null;
}

async function baixar(url, { como = 'json', cabecalhos = {} } = {}) {
  let ultimo = null;
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9', ...cabecalhos }, signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return como === 'json' ? await r.json() : Buffer.from(await r.arrayBuffer());
    } catch (e) { ultimo = e; await dormir([1500, 5000, 0][tentativa]); }
  }
  throw new Error(`${new URL(url).host}: ${ultimo?.message || 'sem resposta'}`);
}
const carteiraDoFundo = async (f) => carteiraDaSsga(abasDoXlsx(await baixar(fundoDaSsga(f), { como: 'binario' }))[0]?.linhas || []);

async function principal() {
  const inicio = Date.now();
  // S&P 500: carteira do SPY e o setor de cada empresa pelos ETFs setoriais.
  const spy = await carteiraDoFundo('spy');
  const setorDe = {};
  for (const [f, setor] of Object.entries(SETOR_DO_FUNDO)) for (const x of (await carteiraDoFundo(f)).itens) setorDe[x.t] = setor;
  // Nasdaq: a lista do Nasdaq-100 e a tabela de ações (valor de mercado e o setor de quem não está no S&P 500).
  const ndx = (await baixar('https://api.nasdaq.com/api/quote/list-type/nasdaq100'))?.data?.data?.rows || [];
  const tabela = (await baixar('https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=25&offset=0&download=true'))?.data?.rows || [];
  const daTabela = new Map(tabela.map((r) => [tickerPadrao(r.symbol), r]));
  const capDe = (t) => { const c = Number(daTabela.get(t)?.marketCap); return c > 0 ? c : null; };

  const sp = juntarClasses(spy.itens.map((x) => ({ t: x.t, nome: x.nome, tam: x.peso })), { somar: true })
    .map((x) => ({ ...x, setor: setorDe[x.t] || null, cap: capDe(x.t) }));
  const nq = juntarClasses(ndx.map((r) => ({ t: tickerPadrao(r.symbol), nome: String(r.companyName || ''), tam: numeroUs(r.marketCap) || 0 }))
    .filter((x) => tickerValido(x.t) && x.tam > 0), { somar: false })
    .map((x) => ({ ...x, cap: x.tam, setor: setorDe[x.t] || SETOR_DA_NASDAQ[daTabela.get(x.t)?.sector] || null }));

  // Retrato das cotações (e o nome de cada empresa), uma chamada por índice.
  const cotSp = cotacoesDaCnbc(await baixar(urlDaCnbc([...sp.map((x) => x.t), INDICES.sp500.simbolo])));
  const cotNq = cotacoesDaCnbc(await baixar(urlDaCnbc([...nq.map((x) => x.t), INDICES.nasdaq100.simbolo])));

  const bases = [
    montarBase('sp500', { carteira: spy.data, empresas: sp, cot: cotSp, fonte: 'State Street (carteira do SPY e dos ETFs setoriais), Nasdaq (valor de mercado) e CNBC (cotações)' }),
    montarBase('nasdaq100', { carteira: null, empresas: nq, cot: cotNq, fonte: 'Nasdaq (lista do Nasdaq-100 e valor de mercado), State Street (setores) e CNBC (cotações)' }),
  ];
  fs.mkdirSync(PASTA, { recursive: true });
  console.log(`\n  Mapas dos EUA (${((Date.now() - inicio) / 1000).toFixed(1)} s)`);
  let falhou = false;
  for (const base of bases) {
    const erros = conferirBase(base);
    const pond = variacaoPonderada(base);
    const idx = base.cotacoes.indice;
    const resumo = `${base.nome}: ${base.empresas.length} empresas${base.carteira ? `, carteira de ${base.carteira}` : ''}, cotações de ${base.cotacoes.em || '—'} (${base.cotacoes.status || 'sem estado'}); índice ${idx ? `${idx[0]} ${(idx[1] * 100).toFixed(2)}%` : '—'}, média ponderada do mapa ${fin(pond) ? `${(pond * 100).toFixed(2)}%` : '—'}`;
    if (erros.length) { falhou = true; console.log(`  NÃO GRAVADO · ${resumo}\n    ${erros.join('; ')}`); continue; }
    const arq = path.join(PASTA, `${base.indice}.json`);
    fs.writeFileSync(`${arq}.parcial`, JSON.stringify(base));
    fs.renameSync(`${arq}.parcial`, arq);
    console.log(`  ${resumo}; ${(fs.statSync(arq).size / 1e3).toFixed(0)} KB em ${path.relative(RAIZ, arq)}`);
    const outros = base.empresas.filter((l) => l[2] === 'Outros').map((l) => l[0]);
    if (outros.length) console.log(`    sem setor: ${outros.join(', ')}`);
    if (fin(pond) && idx && Math.abs(pond - idx[1]) > 0.005) console.log(`    aviso: a média ponderada do mapa está a ${(Math.abs(pond - idx[1]) * 100).toFixed(2)} ponto do índice`);
  }
  console.log('');
  if (falhou) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
}
