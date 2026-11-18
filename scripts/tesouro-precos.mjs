// Preço dos títulos do Tesouro Direto e IPCA mensal, para a renda fixa da Minha Carteira (pedido do dono,
// 17/11/2026: "faz a renda fixa agora").
//
//   node scripts/tesouro-precos.mjs
//
// Grava (pasta historico/, que o deploy leva inteira):
//   historico/tesouro.json   { geradoEm, datas, titulos: { "<Tipo>|<vencimento>": { nome, tipo, venc, i, v, c } } }
//     v: PU de venda da manhã (o preço de resgate, o que o título vale para quem tem), c: PU de compra da
//     manhã (o que se paga para comprar; zero ou ausente quando o título não está à venda), a partir do
//     índice `i` do calendário `datas` (os dias com preço desde o primeiro pregão da janela do site).
//   historico/indices.json   { geradoEm, ipca: [["AAAA-MM", variação do mês em %], ...] } desde 2015 (SGS 433).
//
// Fonte: Tesouro Nacional, Tesouro Transparente (PrecoTaxaTesouroDireto.csv, o mesmo do valor-mercado.mjs);
// IPCA pelo SGS do Banco Central. O CSV fica guardado 20 horas em cache/tesouro-precos.csv.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_TESOURO = 'https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv';
const CACHE = path.join(RAIZ, 'cache', 'tesouro-precos.csv');
const fin = Number.isFinite;
const num = (s) => { const n = Number(String(s ?? '').trim().replace(/\./g, '').replace(',', '.')); return fin(n) ? n : null; };
const deBr = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s || '').trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const r6 = (x) => Math.round(x * 1e6) / 1e6;
/*
 * Nome do título como o investidor vê: tipo e ano. No Educa+ e no Renda+ o ano do nome é o do começo dos
 * pagamentos, não o do vencimento: o Educa+ paga 60 meses (o 2026 vence em 15/12/2030) e o Renda+ 240 (o 2030
 * vence em 15/12/2049). Até 17/11/2026 o nome levava o ano do vencimento ("Educa+ 2033" era o Educa+ 2029).
 */
const ANOS_ATE_VENCER = { 'Tesouro Educa+': 4, 'Tesouro Renda+ Aposentadoria Extra': 19 };
const nomeDoTitulo = (tipo, venc) => `${tipo} ${Number(venc.slice(0, 4)) - (ANOS_ATE_VENCER[tipo] || 0)}`;

async function pegar(url, { texto = false, tentativas = 3 } = {}) {
  let erro;
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Prisma)' }, signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return texto ? await r.text() : await r.json();
    } catch (e) { erro = e; await new Promise((ok) => setTimeout(ok, 3000 * (i + 1))); }
  }
  throw erro;
}

/** O primeiro pregão da janela do site (o mesmo começo da Minha Carteira). */
function inicioDaJanela() {
  try {
    const s = fs.readFileSync(path.join(RAIZ, 'research', 'dados.js'), 'utf8');
    const m = /"datas":\["(\d{4}-\d{2}-\d{2})"/.exec(s);
    if (m) return m[1];
  } catch { /* segue com o padrão */ }
  return '2023-10-30';
}

async function csvDoTesouro() {
  try {
    const st = fs.statSync(CACHE);
    if (Date.now() - st.mtimeMs < 20 * 3600 * 1000) return fs.readFileSync(CACHE, 'utf8');
  } catch { /* baixa */ }
  const t = await pegar(URL_TESOURO, { texto: true });
  if (!/Tipo Titulo/i.test(t.slice(0, 300))) throw new Error('o arquivo do Tesouro veio sem o cabeçalho esperado');
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, t);
  return t;
}

async function principal() {
  const desde = inicioDaJanela();
  const texto = await csvDoTesouro();
  const linhas = texto.split(/\r?\n/);
  const cab = linhas[0].split(';').map((x) => x.trim().toLowerCase());
  const col = (re) => cab.findIndex((h) => re.test(h));
  const I = { tipo: col(/^tipo titulo/), venc: col(/^data vencimento/), base: col(/^data base/), puC: col(/^pu compra/), puV: col(/^pu venda/) };
  if (Object.values(I).some((i) => i < 0)) throw new Error(`colunas do Tesouro mudaram: ${linhas[0]}`);
  const porTitulo = new Map();
  const dias = new Set();
  for (const l of linhas.slice(1)) {
    const c = l.split(';');
    if (c.length <= I.puV) continue;
    const dt = deBr(c[I.base]);
    if (!dt || dt < desde) continue;
    const venc = deBr(c[I.venc]);
    const tipo = c[I.tipo].trim();
    const v = num(c[I.puV]);
    if (!venc || !tipo || !fin(v) || v <= 0) continue;
    const k = `${tipo}|${venc}`;
    if (!porTitulo.has(k)) porTitulo.set(k, new Map());
    porTitulo.get(k).set(dt, [r6(v), num(c[I.puC]) > 0 ? r6(num(c[I.puC])) : 0]);
    dias.add(dt);
  }
  const datas = [...dias].sort();
  const indice = new Map(datas.map((d, i) => [d, i]));
  const titulos = {};
  for (const [k, mapa] of porTitulo) {
    const [tipo, venc] = k.split('|');
    const ds = [...mapa.keys()].sort();
    const i0 = indice.get(ds[0]); const i1 = indice.get(ds[ds.length - 1]);
    const v = []; const c = [];
    for (let i = i0; i <= i1; i++) { const x = mapa.get(datas[i]); v.push(x ? x[0] : null); c.push(x ? x[1] : null); }
    titulos[k] = { nome: nomeDoTitulo(tipo, venc), tipo, venc, i: i0, v, c };
  }
  const saida = path.join(RAIZ, 'historico', 'tesouro.json');
  fs.mkdirSync(path.dirname(saida), { recursive: true });
  fs.writeFileSync(`${saida}.tmp`, JSON.stringify({ geradoEm: new Date().toISOString(), fonte: 'Tesouro Transparente (PrecoTaxaTesouroDireto.csv): PU de venda e de compra da manhã', datas, titulos }));
  fs.renameSync(`${saida}.tmp`, saida);

  // IPCA mensal (SGS 433), desde 2015.
  const ipca = await pegar('https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados?formato=json&dataInicial=01/01/2015');
  const serie = ipca.map((x) => { const d = deBr(x.data); const v = Number(String(x.valor).replace(',', '.')); return d && fin(v) ? [d.slice(0, 7), v] : null; }).filter(Boolean);
  if (serie.length < 100) throw new Error(`IPCA veio curto (${serie.length} meses)`);
  const ind = path.join(RAIZ, 'historico', 'indices.json');
  fs.writeFileSync(`${ind}.tmp`, JSON.stringify({ geradoEm: new Date().toISOString(), fonte: 'IPCA: SGS 433 do Banco Central (variação mensal, %)', ipca: serie }));
  fs.renameSync(`${ind}.tmp`, ind);
  const tam = (f) => `${(fs.statSync(f).size / 1024).toFixed(0)} KB`;
  console.log(`tesouro: ${Object.keys(titulos).length} títulos, ${datas.length} dias desde ${desde} (${tam(saida)}); IPCA até ${serie[serie.length - 1][0]} (${tam(ind)})`);
}

principal().catch((e) => { console.error(`tesouro-precos: ${e.message}`); process.exit(1); });
