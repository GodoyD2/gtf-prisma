// Gera o PDF de uma trade idea, no mesmo tamanho de página do slide.
//
//   node scripts/trade-idea-pdf.mjs                 -> todas as operações
//   node scripts/trade-idea-pdf.mjs ti-mdne3-...    -> só uma, pelo id
//
// Lê `data/trade-ideas.json`, que é o arquivo do servidor de desenvolvimento.
// Em produção as operações moram no Supabase e o PDF sai pelo botão da tela;
// este script existe para conferir a diagramação sem abrir o navegador à mão.
//
// Usa o mesmo `trade-ideas.js` da tela: se a tela mostra um número, o PDF
// mostra o mesmo.

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { montarTradeIdea, paginasDaTradeIdea, ajustarTextosDoDocumento } from '../app/js/trade-ideas.js';

const executar = promisify(execFile);
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'dados', 'relatorios');

const CHROME = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
].find((c) => fs.existsSync(c));

const css = fs.readFileSync(path.join(RAIZ, 'app', 'css', 'relatorio.css'), 'utf8');
const cssTrade = fs.readFileSync(path.join(RAIZ, 'app', 'css', 'trade-ideas.css'), 'utf8');
const series = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'cotahist.json'), 'utf8')).series;

function paginaHtml(d) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>${d.titulo}</title>
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Quantico:wght@400;700&display=swap" rel="stylesheet">
<style>
:root{--fonte:'Outfit',sans-serif;--display:'Quantico','Arial Narrow',sans-serif;--mono:'JetBrains Mono',ui-monospace,monospace}
body{margin:0;background:#fff;font-family:var(--fonte)}
${css}
${cssTrade}
@page { size: 13.333in 7.5in; margin: 0; }
</style></head><body><div class="rel rel-palco">${
  // A arte da capa é servida em /app/img; aqui a página abre do disco.
  paginasDaTradeIdea(d).replaceAll('src="/app/', `src="file://${RAIZ}/app/`)
}</div><script>
// A mesma medida da tela, antes de imprimir: a letra encolhe onde o texto transborda.
Promise.all([document.fonts.load('400 20px Outfit'), document.fonts.load('700 20px Quantico')])
  .catch(() => {})
  .then(() => {
    const naoCouberam = (${ajustarTextosDoDocumento.toString()})(document);
    if (naoCouberam.length) console.error('Não cabe na página: ' + naoCouberam.join(', '));
  });
</script></body></html>`;
}

async function gerar(ideia) {
  const d = montarTradeIdea(ideia, series);
  fs.mkdirSync(SAIDA, { recursive: true });

  const dataPt = d.data.split('-').reverse().join('.');
  const nome = `Trade Ideas ${d.titulo.replace(/\s*×\s*/g, ' x ')} - ${dataPt}`;
  const pdf = path.join(SAIDA, `${nome}.pdf`);
  const temporario = pdf.replace(/\.pdf$/, '.html');

  fs.writeFileSync(temporario, paginaHtml(d));
  await executar(CHROME, [
    '--headless', '--disable-gpu', '--no-pdf-header-footer',
    // A fonte vem da web: sem esta espera o PDF sai com a fonte de sistema.
    '--virtual-time-budget=6000',
    `--print-to-pdf=${pdf}`,
    `file://${temporario}`,
  ], { maxBuffer: 32 * 1024 * 1024 });
  fs.unlinkSync(temporario);

  const paginas = (paginasDaTradeIdea(d).match(/class="rel-pagina/g) || []).length;
  console.log(`  ${d.titulo.padEnd(18)} ${d.subtitulo.padEnd(13)} ${String(paginas).padStart(2)} páginas  ${(fs.statSync(pdf).size / 1024 / 1024).toFixed(1)} MB  ${path.relative(RAIZ, pdf)}`);
  return pdf;
}

async function principal() {
  if (!CHROME) {
    console.error('\n  Não achei Chrome, Brave nem Chromium. O PDF é gerado por um deles.\n');
    process.exit(1);
  }

  let base;
  try {
    base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'trade-ideas.json'), 'utf8'));
  } catch {
    console.error('\n  Sem data/trade-ideas.json. Cadastre uma operação na tela primeiro.\n');
    process.exit(1);
  }

  const pedidos = process.argv.slice(2);
  const alvos = pedidos.length ? base.ideias.filter((i) => pedidos.includes(i.id)) : base.ideias;
  if (!alvos.length) {
    console.error(`\n  Nenhuma operação com esse id. Existem: ${base.ideias.map((i) => i.id).join(', ')}\n`);
    process.exit(1);
  }

  console.log('\n  Trade Ideas em PDF, 13,333 x 7,5 pol\n');
  for (const ideia of alvos) await gerar(ideia);
  console.log('');
}

principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
