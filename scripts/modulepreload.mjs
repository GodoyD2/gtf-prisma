// Escreve no index.html um <link rel="modulepreload"> para cada módulo que o main.js e o celular.js
// importam de forma estática, direta ou indiretamente.
//
// Sem build, o navegador só descobre o import de um módulo depois de baixar o anterior: eram ~67
// arquivos em escadinha, e a primeira chamada à API saía 1,2 s depois de a página abrir. Com a
// lista no HTML ele pede todos de uma vez. `import()` dinâmico (telas carregadas sob demanda) fica
// de fora de propósito. O teste `tests/modulepreload.test.mjs` acusa quando a lista envelhece.
//
//   node scripts/modulepreload.mjs           regrava o bloco no index.html
//   node scripts/modulepreload.mjs --conferir só diz se está em dia (sai com erro se não estiver)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRADAS = ['app/js/main.js', 'app/js/celular.js'];
const INICIO = '<!-- modulepreload:inicio (node scripts/modulepreload.mjs) -->';
const FIM = '<!-- modulepreload:fim -->';

export function modulosEstaticos(raiz = RAIZ) {
  const vistos = new Set();
  const visitar = (arquivo) => {
    if (vistos.has(arquivo) || !fs.existsSync(arquivo)) return;
    vistos.add(arquivo);
    const texto = fs.readFileSync(arquivo, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const m of texto.matchAll(/^\s*(?:import|export)\s[^;]*?\sfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm)) {
      const alvo = m[1] || m[2];
      if (alvo.startsWith('.')) visitar(path.resolve(path.dirname(arquivo), alvo));
    }
  };
  for (const e of ENTRADAS) visitar(path.join(raiz, e));
  const entradas = new Set(ENTRADAS.map((e) => path.join(raiz, e)));
  return [...vistos].filter((f) => !entradas.has(f)).map((f) => `/${path.relative(raiz, f).split(path.sep).join('/')}`).sort();
}

export function blocoDePreload(raiz = RAIZ) {
  return [INICIO, ...modulosEstaticos(raiz).map((u) => `<link rel="modulepreload" href="${u}">`), FIM].join('\n');
}

export function blocoAtual(html) {
  const i = html.indexOf(INICIO);
  const j = html.indexOf(FIM);
  return i >= 0 && j > i ? html.slice(i, j + FIM.length) : null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arquivo = path.join(RAIZ, 'index.html');
  const html = fs.readFileSync(arquivo, 'utf8');
  const novo = blocoDePreload();
  const atual = blocoAtual(html);
  if (process.argv.includes('--conferir')) {
    if (atual === novo) { console.log('modulepreload em dia'); process.exit(0); }
    console.error('modulepreload desatualizado: rode node scripts/modulepreload.mjs');
    process.exit(1);
  }
  const saida = atual ? html.replace(atual, novo)
    : html.replace('<script type="module" src="/app/js/main.js"></script>', `${novo}\n<script type="module" src="/app/js/main.js"></script>`);
  fs.writeFileSync(arquivo, saida);
  console.log(`${modulosEstaticos().length} módulos no modulepreload`);
}
