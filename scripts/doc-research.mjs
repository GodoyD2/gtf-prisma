// Gera os documentos da The Link Research no formato nota: Trade Idea e Início de cobertura.
//
//   node scripts/doc-research.mjs dados/research/modelos/trade-idea-EMBJ3.json
//   node scripts/doc-research.mjs dados/research/modelos/cobertura-WEGE3.json --saida=/tmp/x
//
// O JSON traz só o que é do analista (recomendação, níveis, premissas, textos). Os números saem da base do Prisma:
// velas e preço (historico/velas, historico/precos), indicadores (cache/universo.json) e demonstrações
// (historico/balancos). O PDF é impresso pelo Chrome sem janela, como os outros documentos do projeto.
// O `tipo` do JSON escolhe o modelo. `--html` grava só o HTML ao lado, para conferir no navegador.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dadosDoTradeIdea, htmlTradeIdea } from './_doc-trade-idea.mjs';
import { dadosDaCobertura, htmlCobertura } from './_doc-cobertura.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lerJson = (p) => JSON.parse(fs.readFileSync(path.join(RAIZ, p), 'utf8'));
const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/Applications/Chromium.app/Contents/MacOS/Chromium', process.env.PRISMA_CHROME].filter(Boolean).find((x) => fs.existsSync(x));

let DATAS = null;
const datas = () => (DATAS ??= lerJson('historico/precos/datas.json').datas);

/** Velas do papel no calendário da B3, sem os dias sem negócio. */
export function lerVelas(ticker) {
  const v = lerJson(`historico/velas/${ticker}.json`);
  const D = datas();
  const out = { d: [], o: [], h: [], l: [], c: [], v: [] };
  v.c.forEach((c, k) => {
    if (c == null || v.h[k] == null) return;
    out.d.push(D[v.i + k]); out.o.push(v.o[k]); out.h.push(v.h[k]); out.l.push(v.l[k]); out.c.push(c); out.v.push(v.v[k] || 0);
  });
  return out;
}

/** Série de fechamento (preço ajustado) de historico/precos, no mesmo calendário. */
export function lerPrecos(ticker) {
  const p = lerJson(`historico/precos/${ticker}.json`);
  const D = datas();
  const out = { d: [], c: [] };
  p.c.forEach((c, k) => { if (c != null) { out.d.push(D[p.i + k]); out.c.push(c); } });
  return out;
}

let UNIVERSO = null;
export function empresaDe(ticker) {
  UNIVERSO ??= lerJson('cache/universo.json');
  const lista = Array.isArray(UNIVERSO.empresas) ? UNIVERSO.empresas : Object.values(UNIVERSO.empresas);
  const e = lista.find((x) => x.ticker === ticker || (x.tickers || []).includes(ticker));
  if (!e) throw new Error(`${ticker} não está no universo`);
  return { e, lista };
}

const balancosDe = (prefixo) => {
  const f = path.join(RAIZ, 'historico', 'balancos', `${prefixo}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
};

const NOMES = { 'trade-idea': 'Trade Idea', cobertura: 'Início de Cobertura' };

export function montar(ideia) {
  const { e, lista } = empresaDe(ideia.ticker);
  const balancos = balancosDe(e.prefixo);
  const ibov = lerPrecos('IBOV');
  if (ideia.tipo === 'trade-idea') {
    const d = dadosDoTradeIdea({ ideia, velas: lerVelas(ideia.ticker), empresa: e, balancos, ibov });
    return { d, html: htmlTradeIdea(d) };
  }
  if (ideia.tipo === 'cobertura') {
    const d = dadosDaCobertura({ ideia, precos: lerPrecos(ideia.ticker), empresa: e, universo: lista, balancos, ibov });
    return { d, html: htmlCobertura(d) };
  }
  throw new Error(`tipo desconhecido: ${ideia.tipo}`);
}

function imprimir(html, destino) {
  if (!CHROME) throw new Error('sem Chrome nesta máquina');
  const tmp = path.join(RAIZ, 'cache', 'research-docs'); fs.mkdirSync(tmp, { recursive: true });
  const arq = path.join(tmp, `${path.basename(destino, '.pdf')}.html`);
  fs.writeFileSync(arq, html);
  const parcial = `${destino}.parcial.pdf`;
  execFileSync(CHROME, ['--headless', '--disable-gpu', '--no-pdf-header-footer', '--virtual-time-budget=10000', `--print-to-pdf=${parcial}`, `file://${arq}`], { stdio: 'ignore', timeout: 120000 });
  const t = fs.statSync(parcial).size;
  if (t < 10000) throw new Error(`PDF de ${t} bytes`);
  fs.renameSync(parcial, destino);
  return { arq, kb: Math.round(t / 1024) };
}

async function main() {
  const args = process.argv.slice(2);
  const arquivo = args.find((a) => !a.startsWith('--'));
  if (!arquivo) { console.error('uso: node scripts/doc-research.mjs <arquivo.json> [--saida=pasta] [--html]'); process.exit(2); }
  const saida = (args.find((a) => a.startsWith('--saida=')) || '').slice(8) || path.join(RAIZ, 'dados', 'research', 'documentos');
  fs.mkdirSync(saida, { recursive: true });
  const ideia = JSON.parse(fs.readFileSync(path.resolve(arquivo), 'utf8'));
  const { html } = montar(ideia);
  const [a, m, dd] = ideia.data.split('-');
  const nome = `${NOMES[ideia.tipo]} ${ideia.ticker} - ${dd}.${m}.${a}`;
  if (args.includes('--html')) { fs.writeFileSync(path.join(saida, `${nome}.html`), html); console.log(path.join(saida, `${nome}.html`)); return; }
  const destino = path.join(saida, `${nome}.pdf`);
  const { kb } = imprimir(html, destino);
  console.log(`${destino} (${kb} KB)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error(`doc-research: ${e.message}`); process.exit(1); });
}
