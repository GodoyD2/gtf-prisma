// Carteiras teóricas do Ibovespa desde 2004, das cópias da página da B3 (Bovespa até 2008, BM&FBovespa depois)
// guardadas pelo Internet Archive. Pedido do dono, 19/11/2026: "puxe dados mais antigos possíveis" para a linha do
// Ibovespa sem as maiores, que antes começava em 2019 porque o peso de cada empresa no passado era estimado.
//
//   node scripts/ibov-carteiras.mjs        lista as cópias, baixa as que faltam em cache/ibov-carteiras/ e grava
//                                          dados/ibov-carteiras.json e dados/ibov-papeis-antigos.json
//   IBOV_CARTEIRAS_SEM_REDE=1 node ...     só relê as cópias já baixadas (sem o Internet Archive)
//
// Roda à mão, não na rodada da noite: as cópias são do passado e não mudam, e a carteira de hoje vem da B3 toda noite
// (cache/simulador-indices.json). O que entra no repositório é o resultado lido; a conta da noite
// (scripts/ibov-historico.mjs) nunca depende do Internet Archive.
//
// O QUE AS PÁGINAS TRAZEM (conferido em 19/11/2026 nas 190 cópias de 2004 a 2026)
// - Duas páginas. A do QUADRIMESTRE ("Carteira Teórica para o Quadrimestre Jan./Abr. 2004", "válida para o
//   quadrimestre Jan. a Abr. 2013") dá a participação no começo da carteira; a nota (2) diz "divulgada para a abertura
//   dos negócios do dia ...", mas a data da nota envelhece (a de mai-ago/2008 diz 02/05/2007, a de jan-abr/2013 diz
//   03/09/2012). Medida contra as páginas do dia do mesmo quadrimestre, a data que melhor explica a participação fica
//   de 0 a 5 pregões depois do primeiro. A do DIA ("válida para 05/09/11") dá a participação na abertura daquele pregão,
//   isto é, no fechamento do anterior. De 2004 a 2009 só há a do quadrimestre; de 2010 em diante, as duas.
// - Participação com três casas, somando 100 (conferido em todas). A quantidade teórica muda de escala com o tempo
//   (lote de mil ações até 2008) e não é usada: a conta parte da participação publicada.
// - Página em inglês fica de fora: não diz de que dia é a participação.
// - Em mar/2021 a B3 congelou a página antiga (as cópias de 2021 a 2026 mostram a carteira de 02/03/2021) e passou a
//   servir a carteira pela API da página nova (sistemaswebb3-listados.b3.com.br). O Internet Archive guardou cinco
//   respostas com a carteira inteira: o arquivo de download de 24/04/2023, 06/01/2025 e 12/09/2025 (CSV em base64, em
//   português com ";" e vírgula decimal ou em inglês com "," e data MM/DD/AA) e a consulta de 120 papéis de 15/08/2024
//   e 31/03/2025 (JSON). As outras ~500 cópias da API são da primeira página de 20 papéis (de A a C) e ficam de fora.
//   A URL guardada às vezes perde um "=" do base64 do fim, e o arquivo só sai com ele de volta.
//
// PAPÉIS ANTIGOS: o preço de cada papel vem do histórico longo (cache/historico-precos.json), que tem os papéis de hoje
// e os antecessores emendados (ITAU4 no ITUB4, AMBV4 no ABEV3, ELET3 no AXIA3). Papel de empresa que continua na bolsa
// e que não tem série própria (a VALE5, que foi a maior parte da Vale até a conversão de 2017; a ELET6; a EMBR4; BOVH3 e
// BMEF3, antes da BM&FBovespa) sai aqui do COTAHIST anual da B3, preço por ação como negociado (PREULT / FATCOT), em
// dados/ibov-papeis-antigos.json. A VALE5 chegou a valer 0,80 da VALE3 e a ELET6 1,75 da ELET3: a série da outra classe
// no lugar erraria a Vale em até 10% e a Eletrobras em até 75%.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const PASTA = path.join(CACHE, 'ibov-carteiras');
const SAIDA = path.join(RAIZ, 'dados', 'ibov-carteiras.json');
const SAIDA_PAPEIS = path.join(RAIZ, 'dados', 'ibov-papeis-antigos.json');
const SEM_REDE = !!process.env.IBOV_CARTEIRAS_SEM_REDE;

/** Onde a página esteve: Bovespa (2004 a 2008), BM&FBovespa (2008 a 2016) e o endereço que a B3 manteve (2016 em diante). */
const PREFIXOS = [
  'www.bovespa.com.br/indices/',
  'www.bovespa.com.br/Mercado/RendaVariavel/Indices/',
  'www.bmfbovespa.com.br/Indices/',
  'bvmf.bmfbovespa.com.br/Indices/',
];

/** Empresa de hoje de cada papel antigo; o resto é o prefixo (PETR4 é PETR). */
export const EMPRESA_DO_PAPEL = {
  ITAU3: 'ITUB', ITAU4: 'ITUB', VALE5: 'VALE', ELET3: 'AXIA', ELET6: 'AXIA', EMBR3: 'EMBJ', EMBR4: 'EMBJ',
  BVMF3: 'B3SA', BOVH3: 'B3SA', BMEF3: 'B3SA', AMBV3: 'ABEV', AMBV4: 'ABEV', WEGE4: 'WEGE',
};
export const empresaDoPapel = (t) => EMPRESA_DO_PAPEL[t] || String(t).replace(/\d+$/, '');

const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
const ENTIDADES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ordm: 'º', ordf: 'ª', copy: '©' };

/** Texto corrido da página, sem marcação e sem acento (as regras abaixo casam "valida", "Teorica"). */
export function textoDaPagina(bruto) {
  if (bruto[0] === 0x1f && bruto[1] === 0x8b) bruto = zlib.gunzipSync(bruto);
  let s;
  try { s = new TextDecoder('utf-8', { fatal: true }).decode(bruto); } catch { s = new TextDecoder('latin1').decode(bruto); }
  s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
  s = s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => {
      if (ENTIDADES[n.toLowerCase()]) return ENTIDADES[n.toLowerCase()];
      const acento = /^([a-z])(acute|grave|circ|tilde|cedil|uml)$/i.exec(n);
      return acento ? acento[1] : m;
    });
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
}

const PAPEL = /^[A-Z][A-Z0-9]{3}\d{1,2}$/;
const QTD = /^(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/;
const PART = /^\d{1,3},\d{3}$/;

/**
 * Lê uma página: { tipo: 'quadrimestre' | 'dia', ref: 'AAAA-MM' (mês em que a carteira começa) ou 'AAAA-MM-DD' (o
 * pregão de cuja abertura é a participação), pesos: { papel: participação em % } }. Null quando não é a carteira do
 * Ibovespa em português.
 */
export function lerPagina(texto) {
  let tipo = null; let ref = null;
  const q = /[Vv]alida para o quadrimestre (\w{3})\.? a (\w{3})\.? (\d{4})/.exec(texto) || /Carteira Teorica para o Quadrimestre (\w{3})\.?\/(\w{3})\.? (\d{4})/.exec(texto);
  if (q && MESES[q[1].toLowerCase()]) { tipo = 'quadrimestre'; ref = `${q[3]}-${String(MESES[q[1].toLowerCase()]).padStart(2, '0')}`; } else {
    const d = /[Vv]alida para (\d{2})\/(\d{2})\/(\d{2,4})\b/.exec(texto);
    if (d) { tipo = 'dia'; ref = `${d[3].length === 4 ? d[3] : `20${d[3]}`}-${d[2]}-${d[1]}`; }
  }
  if (!tipo) return null;
  const k = texto.indexOf('Part');
  if (k < 0) return null;
  const tok = texto.slice(k).split(' ');
  const pesos = {};
  for (let i = 0; i < tok.length; i++) {
    if (!PAPEL.test(tok[i])) continue;
    for (let j = i + 1; j < Math.min(i + 14, tok.length - 1); j++) {
      if (QTD.test(tok[j]) && PART.test(tok[j + 1])) {
        pesos[tok[i]] ??= Number(tok[j + 1].replace(',', '.'));
        i = j + 1;
        break;
      }
    }
  }
  const soma = Object.values(pesos).reduce((a, b) => a + b, 0);
  if (Object.keys(pesos).length < 30 || Math.abs(soma - 100) > 0.05) return null;
  return { tipo, ref, pesos };
}

/** Data de "DD/MM/AA" (ou "MM/DD/AA" em inglês) em ISO. */
const dataDe = (m, ingles) => (ingles ? `20${m[3]}-${m[1]}-${m[2]}` : `20${m[3]}-${m[2]}-${m[1]}`);
const valida = (p) => {
  const soma = Object.values(p.pesos).reduce((a, b) => a + b, 0);
  return Object.keys(p.pesos).length >= 30 && Math.abs(soma - 100) <= 0.05 ? p : null;
};

/**
 * Resposta da API da página nova da B3: a consulta da carteira do dia (JSON, `header.date` e `results[].part`) ou o
 * arquivo de download (CSV em base64). Devolve { tipo: 'dia', ref, pesos } ou null.
 */
export function lerApi(texto) {
  const t = String(texto).trim();
  if (t.startsWith('{')) {
    let j; try { j = JSON.parse(t); } catch { return null; }
    const ingles = /Theoretical/i.test(j.header?.text || '');
    const m = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(j.header?.date || '');
    if (!m) return null;
    const pesos = {};
    for (const r of j.results || []) {
      const v = Number(ingles ? String(r.part) : String(r.part).replace(/\./g, '').replace(',', '.'));
      if (PAPEL.test(r.cod || '') && v > 0) pesos[r.cod] = v;
    }
    return valida({ tipo: 'dia', ref: dataDe(m, ingles), pesos });
  }
  if (!/^[A-Za-z0-9+/=\s]+$/.test(t)) return null;
  const linhas = new TextDecoder('latin1').decode(Buffer.from(t, 'base64')).split(/\r?\n/);
  const m = /^IBOV\b.*?(\d{2})\/(\d{2})\/(\d{2})/.exec(linhas[0] || '');
  if (!m) return null;
  const ingles = /Current Portfolio/i.test(linhas[0]);
  const pesos = {};
  for (const l of linhas.slice(1)) {
    const c = l.split(ingles ? ',' : ';');
    if (c.length < 5 || !PAPEL.test(c[0])) continue;
    const v = Number(ingles ? c[4] : c[4].replace(/\./g, '').replace(',', '.'));
    if (v > 0) pesos[c[0]] = v;
  }
  return valida({ tipo: 'dia', ref: dataDe(m, ingles), pesos });
}

/** As consultas da API que trazem a carteira inteira (as de 20 papéis por página não servem). */
const API = [
  ['GetPortfolioDay', { language: 'pt-br', pageNumber: 1, pageSize: 120, index: 'IBOV', segment: '1' }],
  ['GetPortfolioDay', { language: 'en-us', pageNumber: 1, pageSize: 120, index: 'IBOV', segment: '1' }],
  ['GetDownloadPortfolioDay', { index: 'IBOV', language: 'pt-br' }],
  ['GetDownloadPortfolioDay', { index: 'IBOV', language: 'en-us' }],
].map(([rota, p]) => `sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/${rota}/${Buffer.from(JSON.stringify(p)).toString('base64').replace(/=+$/, '')}`);

const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function listarCopias() {
  const copias = new Map();
  for (const prefixo of PREFIXOS) {
    const url = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(prefixo)}&matchType=prefix&output=json&fl=timestamp,original,statuscode&filter=statuscode:200&limit=50000`;
    let linhas = null;
    for (let t = 0; t < 4 && !linhas; t++) {
      try { const r = await fetch(url, { signal: AbortSignal.timeout(120000) }); if (r.ok) linhas = await r.json(); } catch { /* tenta de novo */ }
      if (!linhas) await esperar(10000 * (t + 1));
    }
    if (!linhas) throw new Error(`o Internet Archive não listou ${prefixo}`);
    for (const [ts, original] of linhas.slice(1)) {
      if (!/arteira/i.test(original) || !/ibov/i.test(original) || /previa/i.test(original) || /en-us/i.test(original)) continue;
      if (!copias.has(ts)) copias.set(ts, original);
    }
    await esperar(2000);
  }
  for (const prefixo of API) {
    const url = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(prefixo)}&matchType=prefix&output=json&fl=timestamp,original,statuscode&filter=statuscode:200`;
    let linhas = null;
    for (let t = 0; t < 4 && !linhas; t++) {
      try { const r = await fetch(url, { signal: AbortSignal.timeout(120000) }); if (r.ok) linhas = await r.json(); } catch { /* tenta de novo */ }
      if (!linhas) await esperar(10000 * (t + 1));
    }
    for (const [ts, original] of (linhas || []).slice(1)) if (!copias.has(`api:${ts}`)) copias.set(`api:${ts}`, original);
    await esperar(2000);
  }
  return [...copias].sort((a, b) => a[0].localeCompare(b[0]));
}

async function baixar(chave, original) {
  const api = chave.startsWith('api:');
  const ts = api ? chave.slice(4) : chave;
  const destino = api ? path.join(PASTA, 'api', `${ts}.txt`) : path.join(PASTA, `${ts}.html`);
  if (fs.existsSync(destino) && fs.statSync(destino).size > 2000) return true;
  // A URL guardada da API às vezes perdeu o "=" do fim do base64: sem ele o Internet Archive devolve a página dele.
  const variantes = api ? [original, `${original}=`, `${original}==`] : [original];
  for (let t = 0; t < 3; t++) {
    for (const v of variantes) {
      try {
        const r = await fetch(`https://web.archive.org/web/${ts}id_/${v}`, { signal: AbortSignal.timeout(90000) });
        const corpo = Buffer.from(await r.arrayBuffer());
        if (r.ok && corpo.length > 2000 && (!api || lerApi(corpo.toString('latin1')))) { fs.mkdirSync(path.dirname(destino), { recursive: true }); fs.writeFileSync(destino, corpo); return true; }
      } catch { /* tenta de novo */ }
      await esperar(1500);
    }
    await esperar(5000 * (t + 1));
  }
  return false;
}

/** O ZIP da B3 tem uma entrada só: cabeçalho local e o resto no inflateRaw (o mesmo de scripts/historico-precos.mjs). */
function abrirZip(arquivo) {
  const fd = fs.openSync(arquivo, 'r');
  const cab = Buffer.alloc(30);
  fs.readSync(fd, cab, 0, 30, 0);
  fs.closeSync(fd);
  if (cab.readUInt32LE(0) !== 0x04034b50) throw new Error(`${arquivo} não parece ZIP`);
  const bruto = fs.createReadStream(arquivo, { start: 30 + cab.readUInt16LE(26) + cab.readUInt16LE(28) });
  return cab.readUInt16LE(8) === 0 ? bruto : bruto.pipe(zlib.createInflateRaw());
}

/** Preço por ação como negociado (PREULT / FATCOT) dos papéis pedidos, de todos os COTAHIST anuais em cache/. */
async function precosDoCotahist(papeis, desde) {
  const saida = Object.fromEntries([...papeis].map((t) => [t, {}]));
  const arquivos = fs.readdirSync(CACHE).filter((a) => /^COTAHIST_A\d{4}\.ZIP$/i.test(a) && a.slice(10, 14) >= desde.slice(0, 4)).sort();
  for (const arq of arquivos) {
    const linhas = readline.createInterface({ input: abrirZip(path.join(CACHE, arq)), crlfDelay: Infinity });
    for await (const l of linhas) {
      if (!l.startsWith('01') || l.slice(24, 27) !== '010') continue;
      const cod = l.slice(12, 24).trim();
      if (!saida[cod]) continue;
      const d = `${l.slice(2, 6)}-${l.slice(6, 8)}-${l.slice(8, 10)}`;
      if (d < desde) continue;
      const fat = Number(l.slice(210, 217)) || 1;
      saida[cod][d] = Number((Number(l.slice(108, 121)) / 100 / fat).toPrecision(8));
    }
  }
  return saida;
}

async function principal() {
  fs.mkdirSync(PASTA, { recursive: true });
  if (!SEM_REDE) {
    const copias = await listarCopias();
    let novas = 0; let falhas = 0;
    for (const [ts, original] of copias) {
      const ja = fs.existsSync(path.join(PASTA, `${ts}.html`));
      const ja2 = ts.startsWith('api:') ? fs.existsSync(path.join(PASTA, 'api', `${ts.slice(4)}.txt`)) : ja;
    if (await baixar(ts, original)) { if (!ja2) { novas++; await esperar(1200); } } else if (!ts.startsWith('api:')) falhas++;
    }
    console.log(`  Internet Archive: ${copias.length} cópias da carteira do Ibovespa, ${novas} baixadas agora${falhas ? `, ${falhas} falharam` : ''}`);
  }

  // Lê as cópias; a mesma carteira (tipo e data) vale uma vez só, e cópias que discordam são avisadas.
  const porChave = new Map();
  let lidas = 0; let fora = 0;
  for (const arq of fs.readdirSync(PASTA).filter((a) => /^\d{14}\.html$/.test(a)).sort()) {
    const p = lerPagina(textoDaPagina(fs.readFileSync(path.join(PASTA, arq))));
    if (!p) { fora++; continue; }
    lidas++;
    const chave = `${p.tipo}|${p.ref}`;
    const ja = porChave.get(chave);
    if (!ja) { porChave.set(chave, { ...p, copia: arq.slice(0, 14) }); continue; }
    const dif = Object.keys({ ...ja.pesos, ...p.pesos }).filter((t) => Math.abs((ja.pesos[t] || 0) - (p.pesos[t] || 0)) > 0.0005);
    if (dif.length) console.log(`  aviso: cópias de ${chave} discordam em ${dif.length} papéis (${ja.copia} x ${arq.slice(0, 14)}); fica a primeira`);
  }
  // A página nova (API), desde 2021.
  const pastaApi = path.join(PASTA, 'api');
  for (const arq of fs.existsSync(pastaApi) ? fs.readdirSync(pastaApi).filter((a) => /^\d{14}\.(txt|json)$/.test(a)).sort() : []) {
    const p = lerApi(fs.readFileSync(path.join(pastaApi, arq), 'latin1'));
    if (!p) { fora++; continue; }
    lidas++;
    const chave = `${p.tipo}|${p.ref}`;
    if (!porChave.has(chave)) porChave.set(chave, { ...p, copia: arq.slice(0, 14), api: true });
  }
  const ancoras = [...porChave.values()].sort((a, b) => (a.ref.length === 7 ? `${a.ref}-01` : a.ref).localeCompare(b.ref.length === 7 ? `${b.ref}-01` : b.ref));
  const saida = {
    geradoEm: new Date().toISOString(),
    fonte: 'B3 (Bovespa até 2008, BM&FBovespa até 2017): página da carteira teórica do Ibovespa, cópias do Internet Archive (web.archive.org)',
    nota: 'quadrimestre: participação no começo da carteira (ref = mês em que ela começa); dia: participação na abertura do pregão ref (fechamento do anterior). Cópia: https://web.archive.org/web/<copia>/ do endereço da página (api: da consulta da página nova da B3).',
    ancoras: ancoras.map((a) => ({ tipo: a.tipo, ref: a.ref, copia: a.copia, ...(a.api ? { api: true } : {}), pesos: a.pesos })),
  };
  fs.writeFileSync(SAIDA, `${JSON.stringify(saida)}\n`);
  const quads = new Set(ancoras.map((a) => a.ref.slice(0, 7)).map((r) => `${r.slice(0, 4)}-${Math.ceil(Number(r.slice(5, 7)) / 4)}`));
  console.log(`  ${lidas} cópias lidas (${fora} fora: inglês, outra página ou vazia), ${ancoras.length} carteiras distintas, ${quads.size} quadrimestres de ${ancoras[0]?.ref} a ${ancoras[ancoras.length - 1]?.ref} em ${path.relative(RAIZ, SAIDA)}`);

  // Papéis sem série própria no histórico longo, de empresa que está no Ibovespa de hoje (só elas viram botão na
  // página), do mês antes da primeira carteira em que aparecem até a carteira seguinte à última.
  const precos = JSON.parse(fs.readFileSync(path.join(CACHE, 'historico-precos.json'), 'utf8'));
  const comSerie = new Set(Object.keys(precos.series));
  for (const s of Object.values(precos.series)) for (const h of s.h || []) comSerie.add(h.t);
  const deHoje = new Set(JSON.parse(fs.readFileSync(path.join(CACHE, 'simulador-indices.json'), 'utf8')).indices.IBOV.papeis.map((p) => empresaDoPapel(p.ticker)));
  const dataDa = (a) => (a.ref.length === 7 ? `${a.ref}-01` : a.ref);
  const janela = {};
  ancoras.forEach((a, x) => {
    for (const t of Object.keys(a.pesos)) {
      if (comSerie.has(t) || !deHoje.has(empresaDoPapel(t))) continue;
      const fim = dataDa(ancoras[Math.min(x + 1, ancoras.length - 1)]);
      janela[t] = [janela[t]?.[0] || dataDa(a), fim > (janela[t]?.[1] || '') ? fim : janela[t][1]];
    }
  });
  const menosUmMes = (d) => { const [a, m] = d.split('-').map(Number); return m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, '0')}-01`; };
  const brutos = await precosDoCotahist(new Set(Object.keys(janela)), menosUmMes(Object.values(janela).map((j) => j[0]).sort()[0] || '2004-01-01'));
  const papeis = {};
  for (const [t, m] of Object.entries(brutos)) {
    const d = Object.keys(m).sort().filter((x) => x >= menosUmMes(janela[t][0]) && x <= janela[t][1]);
    if (d.length) papeis[t] = { d, b: d.map((x) => m[x]) };
  }
  fs.writeFileSync(SAIDA_PAPEIS, `${JSON.stringify({ geradoEm: new Date().toISOString(), fonte: 'B3, COTAHIST anual: preço de fechamento por ação como negociado (PREULT / FATCOT), mercado à vista', papeis })}\n`);
  console.log(`  papéis sem série no histórico longo: ${Object.entries(papeis).map(([t, s]) => `${t} (${s.d.length} pregões, ${s.d[0]} a ${s.d[s.d.length - 1]})`).join(', ')} em ${path.relative(RAIZ, SAIDA_PAPEIS)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
}
