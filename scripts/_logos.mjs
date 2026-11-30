/*
 * Logos do site público: o inventário dos tickers que o site mostra e as regras de aceitação (puro, importado por
 * scripts/logos.mjs e por tests/logos.test.mjs, para o teste cobrar exatamente a lista que o coletor enche).
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';

const lerJson = (arq) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } };

/** O pacote do dia (research/dados.js grava `window.PRISMA = ...`); null quando não existe. */
export function lerPacote(raiz) {
  try {
    const janela = {};
    vm.runInNewContext(fs.readFileSync(path.join(raiz, 'research/dados.js'), 'utf8'), { window: janela });
    return janela.PRISMA || null;
  } catch { return null; }
}

/** A marca do ETF americano que já tem arquivo próprio: a mesma tabela do research/etf.js. */
const MARCAS_EUA = [/^iShares/i, /^Vanguard/i, /^(State Street|SPDR)/i, /^Invesco/i, /^Schwab/i, /^Global X/i, /^VanEck/i, /^(DFA|Dimensional)/i];

/**
 * Todos os tickers que o site mostra: [{ t, tipo, ... }], tipo em acao, bdr, fii, etf, etfEua, cripto. `faltando` lista
 * as fontes que não existem na máquina (clone limpo), para o teste avisar em vez de falhar.
 */
export function inventario(raiz) {
  const itens = new Map();
  const faltando = [];
  const por = (x) => { if (x.t && /^[A-Za-z0-9.$_-]+$/.test(x.t) && !itens.has(`${x.tipo === 'cripto' ? 'c:' : ''}${x.t}`)) itens.set(`${x.tipo === 'cripto' ? 'c:' : ''}${x.t}`, x); };
  const P = lerPacote(raiz);
  // ETFs e FIIs antes do pacote: a carteira da casa pode ter um ETF, e o tipo dele é o da lista.
  const etfs = lerJson(path.join(raiz, 'historico/etfs/lista.json'));
  const rf = lerJson(path.join(raiz, 'historico/etfs/rf.json'));
  const fora = lerJson(path.join(raiz, 'historico/etfs/fora.json'));
  const fii = lerJson(path.join(raiz, 'historico/fii/lista.json'));
  const cripto = lerJson(path.join(raiz, 'historico/cripto/lista.json'));
  for (const [nome, v] of Object.entries({ 'research/dados.js': P, 'etfs/lista.json': etfs, 'etfs/rf.json': rf, 'etfs/fora.json': fora, 'fii/lista.json': fii, 'cripto/lista.json': cripto })) if (!v) faltando.push(nome);
  for (const e of etfs?.etfs || []) por({ t: e.t, n: e.n, tipo: 'etf' });
  for (const e of rf?.etfs || []) por({ t: e.t, n: e.n, tipo: 'etf' });
  for (const e of fora?.bdrs || []) por({ t: e.t, n: e.n, tipo: 'etf' });
  for (const e of fora?.etfs || []) if (!MARCAS_EUA.some((re) => re.test(String(e.n || '')))) por({ t: e.t, n: e.n, tipo: 'etfEua' });
  for (const f of fii?.fiis || []) por({ t: f.t, n: f.n, tipo: 'fii' });
  for (const c of cripto?.criptos || []) por({ t: c.s, n: c.n, tipo: 'cripto', img: c.img || null });
  const empresas = P ? (Array.isArray(P.empresas) ? P.empresas : Object.values(P.empresas || {})) : [];
  for (const e of empresas) por({ t: e.t, n: e.n, tipo: e.tipo === 'bdr' ? 'bdr' : 'acao', us: e.us || null });
  for (const x of P?.mercado?.ibov || []) por({ t: x.t, n: x.n, tipo: 'acao' });
  for (const c of P?.carteiras || []) for (const p of c.composicao || []) por({ t: p.t, n: p.n, tipo: /3[1-5]$/.test(p.t) ? 'bdr' : 'acao' });
  return { itens: [...itens.values()], faltando };
}

/** Os arquivos que o front tenta para o item, na ordem (relativos à raiz do projeto). */
export function caminhosDe(x) {
  const arq = `${x.t}.svg`;
  const novo = `historico/logos/${arq}`;
  if (x.tipo === 'etf') return [`research/logos/etf/${arq}`, novo, `research/logos/${arq}`];
  if (x.tipo === 'etfEua') return [`research/logos/etf/${arq}`, novo];
  return [`research/logos/${arq}`, novo];
}
export const acharLogo = (raizes, x) => {
  for (const c of caminhosDe(x)) for (const r of raizes) if (fs.existsSync(path.join(r, c))) return path.join(r, c);
  return null;
};

/** Por que um SVG não serve, ou null. Nada que execute, e nada que busque arquivo em outro endereço. */
export function motivoParaRecusar(svg) {
  const s = String(svg);
  if (!/<svg[\s>]/i.test(s)) return 'não é SVG';
  if (/<\s*script/i.test(s)) return 'tem script';
  if (/[\s"'/]on[a-z]+\s*=/i.test(s.replace(/base64,[A-Za-z0-9+/=\s]+/g, 'base64,'))) return 'tem atributo de evento';
  if (/<\s*(foreignObject|iframe|embed|object|animate|set)\b/i.test(s)) return 'tem elemento recusado';
  if (/<!ENTITY|javascript:|@import/i.test(s)) return 'tem conteúdo recusado';
  if (/(?:href|src)\s*=\s*(?:"|')\s*(?!#|data:image\/(?:png|jpe?g|webp);)[^"']/i.test(s)) return 'tem link externo';
  if (/url\(\s*["']?\s*(?!#|["']?#|data:image\/)[^)]/i.test(s)) return 'tem url externa';
  return null;
}

/** Embrulha um PNG quadrado num SVG de 128 px, como os das criptos; `fundo` pinta atrás da imagem. */
export function embrulhar(png, fundo = null, margem = 0) {
  const lado = 128 - 2 * margem;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 128 128" width="128" height="128">${fundo ? `<rect width="128" height="128" fill="${fundo}"/>` : ''}<image x="${margem}" y="${margem}" width="${lado}" height="${lado}" xlink:href="data:image/png;base64,${png.toString('base64')}"/></svg>`;
}

/** Lê o PNG que o sips grava (8 bits, sem entrelace): { w, h, vazio, uniforme, transparente, claro } ou null. */
export function lerPng(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  const w = buf.readUInt32BE(16); const h = buf.readUInt32BE(20);
  const tipo = buf[25];
  const base = { w, h, vazio: false, uniforme: false, transparente: false, claro: false, furado: false, escuro: false };
  const canais = { 0: 1, 2: 3, 4: 2, 6: 4 }[tipo];
  if (buf[24] !== 8 || !canais || buf[28]) return base;
  const partes = [];
  for (let p = 8; p + 8 <= buf.length;) { const n = buf.readUInt32BE(p); if (buf.toString('latin1', p + 4, p + 8) === 'IDAT') partes.push(buf.subarray(p + 8, p + 8 + n)); p += n + 12; }
  let cru;
  try { cru = zlib.inflateSync(Buffer.concat(partes)); } catch { return null; }
  const linha = w * canais;
  let ant = new Uint8Array(linha);
  let vistos = 0; let furos = 0; let soma = 0; let mn = 255; let mx = 0;
  for (let y = 0; y < h; y++) {
    const f = cru[y * (linha + 1)];
    const at = Uint8Array.from(cru.subarray(y * (linha + 1) + 1, (y + 1) * (linha + 1)));
    for (let i = 0; i < linha; i++) {
      const a = i >= canais ? at[i - canais] : 0; const b = ant[i]; const c = i >= canais ? ant[i - canais] : 0;
      const pa = Math.abs(b - c); const pb = Math.abs(a - c); const pc = Math.abs(a + b - 2 * c);
      at[i] += f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
    }
    for (let x = 0; x < w; x++) {
      const p = x * canais;
      const alfa = canais === 4 ? at[p + 3] : canais === 2 ? at[p + 1] : 255;
      if (alfa < 128) { furos++; continue; }
      const l = canais >= 3 ? 0.299 * at[p] + 0.587 * at[p + 1] + 0.114 * at[p + 2] : at[p];
      vistos++; soma += l; if (l < mn) mn = l; if (l > mx) mx = l;
    }
    ant = at;
  }
  // Uma cor só: sem transparência é um quadrado liso; com transparência é um símbolo, e serve.
  return { w, h, vazio: vistos < w * h * 0.01, uniforme: !furos && mx - mn < 8, transparente: furos > w * h * 0.03, claro: vistos > 0 && soma / vistos > 200, furado: furos > w * h * 0.35, escuro: vistos > 0 && soma / vistos < 110 };
}

/** Candidatos a ícone no HTML do site da gestora, o melhor primeiro: apple-touch, SVG, o ícone maior. */
export function iconesDoHtml(html, base) {
  const achados = [];
  for (const [tag] of String(html).matchAll(/<link\b[^>]*>/gi)) {
    const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1]?.toLowerCase() || '';
    const href = (/\bhref\s*=\s*"([^"]+)"/i.exec(tag) || /\bhref\s*=\s*'([^']+)'/i.exec(tag) || /\bhref\s*=\s*([^\s>]+)/i.exec(tag))?.[1];
    if (!href || !/icon/.test(rel) || /mask/.test(rel)) continue;
    const lado = Number(/\bsizes\s*=\s*["']?(\d+)/i.exec(tag)?.[1]) || 0;
    let url; try { url = new URL(href.replace(/&amp;/g, '&'), base).href; } catch { continue; }
    if (!/^https?:/.test(url)) continue;
    achados.push({ url, peso: (/apple/.test(rel) ? 1000 : /\.svg(\?|$)/.test(url) ? 900 : 0) + lado });
  }
  const urls = achados.sort((a, b) => b.peso - a.peso).map((x) => x.url);
  for (const p of ['/apple-touch-icon.png', '/favicon.svg']) { try { urls.push(new URL(p, base).href); } catch { /* base inválida */ } }
  return [...new Set(urls)];
}
