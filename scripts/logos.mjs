/*
 * Logo de todo ticker do site público (pedido do dono, 30/11/2026: nenhum ticker sem logo, e tudo automático).
 *
 * Para cada ticker sem arquivo, tenta em ordem:
 *   ação e unit   o da outra classe da mesma empresa, depois icons.brapi.dev
 *   BDR           icons.brapi.dev, depois o PNG da ação lá fora (Financial Modeling Prep, campo `us`)
 *   ETF da B3     icons.brapi.dev, depois o logo que outro ETF da mesma marca já tem
 *   ETF dos EUA   o PNG da Financial Modeling Prep
 *   cripto        a imagem da CoinGecko (campo `img` da lista)
 *   FII           icons.brapi.dev; o logo que dois ou mais fundos da MESMA gestora (CNPJ, cadastro da CVM) já têm; o
 *                 ícone do site da gestora (o endereço é o do cadastro de gestores da CVM); o de um fundo da mesma
 *                 marca; o da administradora
 *
 * À noite grava só em historico/logos/ (sobe pelo GERADOS_PASTAS; o front tenta research/logos e depois este). Com
 * `--repo`, grava em research/logos e research/logos/etf, para commitar. PRISMA_RAIZ_DADOS lê os dados de outra cópia.
 * O que ninguém tem fica em historico/logos/sem-fonte.json com o motivo, e só é tentado de novo depois de 7 dias
 * (`--forcar` tenta já). Sempre sai com 0: logo que falta nunca derruba a rodada.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inventario, caminhosDe, acharLogo, motivoParaRecusar, embrulhar, lerPng, iconesDoHtml } from './_logos.mjs';

const CODIGO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = process.env.PRISMA_RAIZ_DADOS || CODIGO;
const NO_REPO = process.argv.includes('--repo');
const FORCAR = process.argv.includes('--forcar');
const SEM_FONTE = path.join(RAIZ, 'historico/logos/sem-fonte.json');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-logos-'));
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
/*
 * Ícones da brapi que não são da companhia, vistos na folha de conferência: o globo do PEPB34, o da B3 no RZLC11. E o
 * favicon padrão do Next.js, que sites de gestora deixam no lugar do próprio. O da própria brapi (BRAPI.svg) é baixado e comparado a cada rodada.
 */
const RECUSADOS = new Set(['2f789091c26091114cbcfc2117e32542', '99eb71d9fd603725044e13b7f5f00512', 'c30c7d42707a47a3f4591831641e50dc']);
const UA = { 'User-Agent': 'Mozilla/5.0', Accept: 'text/html,image/svg+xml,image/png,image/*;q=0.9,*/*;q=0.5' };
const LIMITE = 3e6;

async function baixar(url, ms = 15000) {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(ms) });
      if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); return b.length && b.length <= LIMITE ? { b, url: r.url } : null; }
      if (r.status < 500 && r.status !== 429) return null;
    } catch { /* tenta de novo */ }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  return null;
}
const ehSvg = (b) => /<svg[\s>]/i.test(b.toString('utf8', 0, 4000)) && !/<html/i.test(b.toString('utf8', 0, 500));
/** Imagem qualquer (PNG, JPG, WebP, ICO, SVG) vira PNG de até 128 px pelo sips do macOS e entra num SVG quadrado. */
function deImagem(b, { minimo = 64, moeda = false } = {}) {
  if (RECUSADOS.has(md5(b))) return null;
  const de = path.join(TMP, 'entrada'); const para = path.join(TMP, 'saida.png');
  try {
    fs.writeFileSync(de, b);
    const m = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', de], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const w = Number(/pixelWidth: (\d+)/.exec(m)?.[1]); const h = Number(/pixelHeight: (\d+)/.exec(m)?.[1]);
    // Largo demais é logotipo com fundo, não ícone: cortado no quadrado ficaria ilegível.
    if (!(Math.min(w, h) >= minimo) || Math.max(w, h) / Math.min(w, h) > 3) return null;
    fs.rmSync(para, { force: true });
    execFileSync('sips', ['-s', 'format', 'png', ...(Math.max(w, h) > 128 ? ['-Z', '128'] : []), de, '--out', para], { stdio: 'ignore' });
    const png = fs.readFileSync(para); const p = lerPng(png);
    if (!p || p.vazio || p.uniforme) return null;
    // Com transparência o logo some num dos temas: fundo claro, ou escuro quando o desenho é claro. A moeda redonda (só
    // os cantos transparentes) fica como veio, igual às que já estavam no site.
    const fundo = p.claro ? '#14161c' : '#ffffff';
    if (moeda) return Buffer.from(embrulhar(png, p.furado && (p.claro || p.escuro) ? fundo : null, p.furado && (p.claro || p.escuro) ? 14 : 0));
    // Ícone pequeno não é esticado até a borda: fica no meio, menor e mais nítido.
    return Buffer.from(embrulhar(png, p.transparente ? fundo : '#ffffff', Math.min(w, h) < 64 ? 28 : p.transparente ? 12 : 0));
  } catch { return null; }
}
/** SVG de site de gestora: rasterizado, porque vem sem fundo (preto ou branco, sumiria num dos temas) e de qualquer forma. */
function deSvg(b) {
  if (motivoParaRecusar(b)) return null;
  const s = b.toString('utf8'); const [raiz] = /<svg\b[^>]*>/i.exec(s) || [];
  if (!raiz) return null;
  const vb = /viewBox\s*=\s*["']\s*[\d.eE+-]+[\s,]+[\d.eE+-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(raiz);
  const w = Number(vb?.[1]); const h = Number(vb?.[2]); const k = 256 / Math.max(w, h);
  if (!(w > 0 && h > 0)) return null;
  const nova = raiz.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/<svg/i, `<svg width="${w * k}" height="${h * k}"`);
  return deImagem(Buffer.from(s.replace(raiz, nova)));
}
const aceitarSvg = (b) => (!RECUSADOS.has(md5(b)) && !motivoParaRecusar(b) ? b : null);
const brapi = async (t) => { const r = await baixar(`https://icons.brapi.dev/icons/${encodeURIComponent(t)}.svg`); return r && ehSvg(r.b) ? aceitarSvg(r.b) : null; };
const fmp = async (us) => { if (!us) return null; const r = await baixar(`https://financialmodelingprep.com/image-stock/${encodeURIComponent(us)}.png`); return r ? deImagem(r.b) : null; };

const { itens, faltando } = inventario(RAIZ);
for (const f of faltando) console.log(`aviso: sem ${f}, os tickers dele ficam de fora`);
const raizes = [...new Set([CODIGO, RAIZ])];
const antes = (() => { try { return JSON.parse(fs.readFileSync(SEM_FONTE, 'utf8')); } catch { return {}; } })();
const semFonte = {};
const conta = {};
const origem = {};
const faltam = itens.filter((x) => !acharLogo(raizes, x));
const ATRAS = Date.now() - 7 * 864e5;

const aTentar = faltam.filter((x) => {
  const v = antes[x.t];
  if (v && !FORCAR && Date.parse(v.em) > ATRAS) { semFonte[x.t] = v; return false; }
  return true;
});
function gravar(x, b, de) {
  const destino = NO_REPO ? path.join(CODIGO, caminhosDe(x)[0]) : path.join(RAIZ, 'historico/logos', `${x.t}.svg`);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(`${destino}.parcial`, b); fs.renameSync(`${destino}.parcial`, destino);
  (conta[x.tipo] ||= 0); conta[x.tipo]++; (origem[de] ||= []).push(x.t);
}
const lerLogo = (x) => { const a = acharLogo(raizes, x); return a ? fs.readFileSync(a) : null; };
/** O logo mais repetido entre os irmãos (empate: o primeiro), só com pelo menos `minimo` deles iguais. */
function maisComum(irmaos, minimo = 1) {
  const q = new Map();
  for (const y of irmaos) { const b = lerLogo(y); if (!b) continue; const k = md5(b); const v = q.get(k) || q.set(k, { n: 0, b }).get(k); v.n++; }
  const m = [...q.values()].sort((a, b) => b.n - a.n)[0];
  return m && m.n >= minimo ? m.b : null;
}
const limpo = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** A primeira palavra do nome, que nos fundos é a marca; palavra que não identifica ninguém não conta. */
const GENERICAS = new Set(['fundo', 'renda', 'real', 'open', 'green', 'industrial', 'multi', 'banco', 'brasil', 'etf', 'fii', 'imobiliario', 'logistica', 'smart', 'capital', 'recebiveis', 'credito']);
const marcaDe = (n) => { const p = limpo(n).split(/[^a-z0-9]+/)[0] || ''; return p.length >= 4 && !GENERICAS.has(p) ? p : null; };
const daMarca = (x) => { const m = marcaDe(x.n); return m ? maisComum(itens.filter((y) => y !== x && (y.tipo === x.tipo || (x.tipo === 'fii' && y.tipo === 'acao' && m.length > 5)) && marcaDe(y.n) === m)) : null; };
function irmaClasse(t) {
  const p = t.slice(0, 4);
  for (const r of raizes) for (const pasta of ['research/logos', 'historico/logos']) {
    let nomes = []; try { nomes = fs.readdirSync(path.join(r, pasta)); } catch { continue; }
    const a = nomes.filter((n) => new RegExp(`^${p}(3|4|5|6|7|8|11)\\.svg$`).test(n)).sort()[0];
    if (a) return fs.readFileSync(path.join(r, pasta, a));
  }
  return null;
}

/* ---------------------------------------------------------------- FIIs: gestora pelo CNPJ e o site dela, na CVM */
const so = (s) => String(s || '').replace(/\D/g, '').padStart(14, '0');
const csvDoZip = (zip, nome) => {
  const t = new TextDecoder('latin1').decode(execFileSync('unzip', ['-p', zip, nome], { maxBuffer: 1e9 }));
  const [cab, ...l] = t.split('\n').map((x) => x.replace(/\r$/, '').split(';'));
  return { i: (n) => cab.indexOf(n), l };
};
async function zipCvm(nome, url, dias) {
  const arq = path.join(RAIZ, 'cache', nome);
  let idade = Infinity; try { idade = (Date.now() - fs.statSync(arq).mtimeMs) / 864e5; } catch { /* não existe */ }
  if (idade > dias) {
    const r = await baixar(url, 120000);
    if (r && r.b.readUInt32LE(0) === 0x04034b50) { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(arq, r.b); } else if (idade === Infinity) return null;
  }
  return arq;
}
let gestores = null;
async function carregarGestores() {
  if (gestores) return gestores;
  gestores = { de: new Map(), site: new Map(), det: new Map(), ativos: [] };
  const cnpjs = new Map();
  for (const x of itens) if (x.tipo === 'fii') { try { const d = JSON.parse(fs.readFileSync(path.join(RAIZ, 'historico/fii', `${x.t}.json`), 'utf8')); gestores.det.set(x.t, d); if (d.cnpj) cnpjs.set(so(d.cnpj), x.t); } catch { /* sem arquivo do fundo */ } }
  try {
    const zip = path.join(RAIZ, 'cache/cvm_registro.zip'); // o simulador-fundos o renova toda semana
    const f = csvDoZip(zip, 'registro_fundo.csv'); const porId = new Map();
    for (const r of f.l) {
      const g = so(r[f.i('CPF_CNPJ_Gestor')]);
      porId.set(r[f.i('ID_Registro_Fundo')], g);
      const t = cnpjs.get(so(r[f.i('CNPJ_Fundo')]));
      if (t && Number(g) && r[f.i('Situacao')] !== 'Cancelado') gestores.de.set(t, g);
    }
    const c = csvDoZip(zip, 'registro_classe.csv');
    for (const r of c.l) { const t = cnpjs.get(so(r[c.i('CNPJ_Classe')])); const g = porId.get(r[c.i('ID_Registro_Fundo')]); if (t && !gestores.de.has(t) && Number(g)) gestores.de.set(t, g); }
  } catch (e) { console.log(`aviso: cadastro de fundos da CVM ilegível (${e.message})`); }
  try {
    const zip = await zipCvm('cvm_cad_adm_cart.zip', 'https://dados.cvm.gov.br/dados/ADM_CART/CAD/DADOS/cad_adm_cart.zip', 30);
    if (zip) { const a = csvDoZip(zip, 'cad_adm_cart_pj.csv'); for (const r of a.l) { const s = (r[a.i('SITE_ADMIN')] || '').trim(); if (/\w\.\w/.test(s) && !/@/.test(s)) { const u = /^https?:\/\//i.test(s) ? s : `https://${s}`; gestores.site.set(so(r[a.i('CNPJ')]), u); if (/FUNCIONAMENTO/.test(r[a.i('SIT')] || '')) gestores.ativos.push([limpo(r[a.i('DENOM_SOCIAL')]), u]); } } }
  } catch (e) { console.log(`aviso: cadastro de gestores da CVM ilegível (${e.message})`); }
  return gestores;
}
const doSite = new Map();
async function iconeDoSite(site, minimo) {
  if (!site) return null;
  const chave = `${minimo} ${site}`;
  if (doSite.has(chave)) return doSite.get(chave);
  const p = (async () => {
    const pg = await baixar(site) || await baixar(site.replace('://www.', '://'));
    if (!pg) return null;
    for (const u of iconesDoHtml(pg.b.toString('utf8'), pg.url).slice(0, 8)) {
      const r = await baixar(u);
      if (!r) continue;
      const b = ehSvg(r.b) ? deSvg(r.b) : deImagem(r.b, { minimo });
      if (b) return b;
    }
    return null;
  })();
  doSite.set(chave, p);
  return p;
}
/** O ícone guardado pelo serviço de favicons do Google: cobre o site que recusa robô. Só o domínio vai no pedido. */
async function iconeDoGoogle(site, minimo) {
  let dominio; try { dominio = new URL(site).hostname.replace(/^www\./, ''); } catch { return null; }
  const r = await baixar(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(dominio)}&sz=256`);
  return r ? deImagem(r.b, { minimo }) : null;
}
const iconeDe = async (site, minimo) => (site ? (await iconeDoSite(site, minimo)) || iconeDoGoogle(site, minimo) : null);
/**
 * O site da gestora pelo nome do fundo, para quem não tem o CNPJ dela: a primeira palavra do nome (que não seja genérica),
 * ou as duas primeiras quando a primeira é curta ("AZ Quest"), no começo do nome da gestora ou como o domínio do site.
 */
function sitePeloNome(x) {
  const p = limpo(x.n).split(/[^a-z0-9]+/).filter((w) => w && w !== 'fii');
  const marca = (p[0] || '').length >= 4 ? (GENERICAS.has(p[0]) ? null : p[0]) : p[1] ? `${p[0]} ${p[1]}` : null;
  if (!marca) return null;
  const dominio = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').split('.')[0]; } catch { return ''; } };
  const sites = [...new Set(gestores.ativos.filter(([n, u]) => n.startsWith(`${marca} `) || dominio(u) === marca.replace(' ', '')).map(([, u]) => u))];
  // O mesmo domínio em todas: duas gestoras de nome parecido e sites diferentes não dizem qual é.
  return sites.find((u) => dominio(u) === marca.replace(' ', '')) || (new Set(sites.map(dominio)).size === 1 ? sites[0] : null);
}
async function tentarFii(x) {
  const G = await carregarGestores();
  const g = G.de.get(x.t); const d = G.det.get(x.t);
  const irmaos = g ? itens.filter((y) => y !== x && y.tipo === 'fii' && G.de.get(y.t) === g) : [];
  let b = maisComum(irmaos, 2); if (b) return [b, 'mesma gestora'];
  b = await iconeDe(g && G.site.get(g), 96); if (b) return [b, 'site da gestora'];
  b = daMarca(x) || maisComum(irmaos); if (b) return [b, 'mesma marca'];
  // O ícone pequeno da própria gestora ainda identifica o fundo melhor que o da administradora.
  b = await iconeDe(g && G.site.get(g), 32); if (b) return [b, 'site da gestora'];
  b = await iconeDe(sitePeloNome(x), 32); if (b) return [b, 'site da gestora'];
  const adm = d?.cadastro?.cnpjAdm ? so(d.cadastro.cnpjAdm) : null;
  b = await iconeDe((adm && G.site.get(adm)) || (/\w\.\w/.test(d?.cadastro?.site || '') ? d.cadastro.site.replace(/^(?!https?:)/i, 'https://') : null), 32);
  return b ? [b, 'administradora'] : null;
}

/* ---------------------------------------------------------------- a rodada */
async function emFila(lista, n, fn) { const f = [...lista]; await Promise.all(Array.from({ length: n }, async () => { let x; while ((x = f.shift())) await fn(x); })); }
try {
  if (aTentar.length) { const r = await baixar('https://icons.brapi.dev/icons/BRAPI.svg'); if (r) RECUSADOS.add(md5(r.b)); }
  const resto = [];
  // Primeiro o logo próprio de cada um; só depois o emprestado, para a conta da gestora e da marca ver todos.
  await emFila(aTentar, 6, async (x) => {
    let b = null; let de = null;
    if (x.tipo === 'acao' && (b = irmaClasse(x.t))) de = 'outra classe';
    if (!b && x.tipo === 'cripto' && /^https:\/\/([a-z0-9-]+\.)*coingecko\.com\//.test(x.img || '')) { const r = await baixar(x.img); b = r && deImagem(r.b, { moeda: true }); de = 'CoinGecko'; }
    if (!b && x.tipo !== 'cripto' && x.tipo !== 'etfEua' && (b = await brapi(x.t))) de = 'brapi';
    if (!b && (x.tipo === 'bdr' || x.tipo === 'etfEua') && (b = await fmp(x.tipo === 'bdr' ? x.us : x.t))) de = 'FMP';
    if (b) gravar(x, b, de); else resto.push(x);
  });
  for (const x of resto) {
    let r = null;
    if (x.tipo === 'fii') r = await tentarFii(x);
    else if (x.tipo === 'etf') {
      let b = daMarca(x); r = b ? [b, 'mesma marca'] : null;
      if (!r) { await carregarGestores(); b = await iconeDe(sitePeloNome(x), 32); r = b ? [b, 'site da gestora'] : null; }
    }
    if (r) gravar(x, r[0], r[1]);
    else semFonte[x.t] = { tipo: x.tipo, em: new Date().toISOString(), motivo: x.tipo === 'fii' ? 'sem ícone na brapi, na gestora, na marca nem na administradora' : 'nenhuma fonte tem o logo' };
  }
} catch (e) { console.log(`aviso: logos interrompidos (${e.message})`); }
fs.rmSync(TMP, { recursive: true, force: true });
if (aTentar.length || Object.keys(antes).length) { fs.mkdirSync(path.dirname(SEM_FONTE), { recursive: true }); fs.writeFileSync(SEM_FONTE, JSON.stringify(semFonte)); }
for (const [de, l] of Object.entries(origem)) console.log(`${de}: ${l.length} (${l.join(' ')})`);
console.log(`logos: ${itens.length} tickers, ${faltam.length} sem arquivo, novos ${JSON.stringify(conta)}, sem fonte ${Object.keys(semFonte).join(' ') || 'nenhum'}`);
