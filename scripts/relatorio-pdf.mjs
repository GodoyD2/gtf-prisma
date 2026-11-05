// Gera o PDF do relatório mensal, com a página exatamente do tamanho do slide.
//
//   node scripts/relatorio-pdf.mjs                    -> as três, nos dois formatos
//   node scripts/relatorio-pdf.mjs gtf-dividendos
//   node scripts/relatorio-pdf.mjs gtf-bdrs 2026-07-01
//   node scripts/relatorio-pdf.mjs --formato=deck     -> só a apresentação 16:9
//   node scripts/relatorio-pdf.mjs --formato=nota     -> só a nota A4 retrato
//   node scripts/relatorio-pdf.mjs --formato=comercial -> apresentação de venda
//
// Por que existe, em vez de mandar imprimir pela tela: o diálogo de impressão
// do Safari ignora o `@page` e mantém A4 retrato, então a página saía com
// moldura e fora de medida. O Chrome em modo headless respeita, e o PDF sai com
// 960 x 540 pontos, que são as 13,333 x 7,5 polegadas do slide 16:9. Também
// resolve o "Imprimir fundos": aqui o fundo sempre sai.
//
// Usa o mesmo `relatorio.js` da tela. Se a tela mostra um número, o PDF mostra
// o mesmo: não existe segunda implementação para divergir.

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { consolidar, serieDiaria, proventosDetalhados, ordenarPorData } from '../app/js/engine.js';
import { indicadores } from '../app/js/metrics.js';
import { montarRelatorio, paginasDoRelatorio, NOMES_LONGOS, mesPorExtenso } from '../app/js/relatorio.js';
import { paginasDaNota } from '../app/js/relatorio-nota.js';
import { paginasComercial } from '../app/js/relatorio-comercial.js';
import { lerHistoricoLocal } from '../api/_core.js';

const executar = promisify(execFile);
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'dados', 'relatorios');

const CHROME = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
].find((c) => fs.existsSync(c));

/** Proxy de índice por carteira: o índice em si não tem série pública longa. */
const BENCH = {
  'gtf-dividendos': { ticker: 'DIVO11', curto: 'IDIV' },
  'gtf-bdrs': { ticker: 'IVVB11', curto: 'S&P 500 em reais' },
  'gtf-agressiva': { ticker: 'BOVA11', curto: 'Ibovespa' },
};

const base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'db.json'), 'utf8'));
const series = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'cotahist.json'), 'utf8')).series;
/*
 * CDI como índice, para o Sharpe. A série passada vazia fazia o índice sair sem
 * desconto nenhum (1,14 no PDF contra 0,27 no site, Dividendos, outubro de 2026).
 * Sem o arquivo o script para: Sharpe errado impresso é pior que PDF nenhum.
 */
const cdiBruto = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'simulador-cdi.json'), 'utf8'));
if (!cdiBruto?.d?.length) throw new Error('cache/simulador-cdi.json sem dados: rode `npm run cdi`.');
const livreRisco = { d: [], c: [] };
cdiBruto.d.reduce((nivel, dt, i) => {
  const novo = nivel * (1 + cdiBruto.t[i]);
  livreRisco.d.push(dt);
  livreRisco.c.push(novo);
  return novo;
}, 100);
const css = fs.readFileSync(path.join(RAIZ, 'app', 'css', 'relatorio.css'), 'utf8');
const cssNota = fs.readFileSync(path.join(RAIZ, 'app', 'css', 'relatorio-nota.css'), 'utf8');
const cssComercial = fs.readFileSync(path.join(RAIZ, 'app', 'css', 'relatorio-comercial.css'), 'utf8');

/*
 * Dois formatos, mesma fonte de dados.
 *
 * `deck` é a apresentação 16:9 de sempre. `nota` é o documento A4 retrato no
 * feitio de research de banco, que foi pedido para circular fora da reunião.
 * O `@page` muda junto, senão o Chrome imprime a nota em papel de slide.
 */
const FORMATOS = {
  deck: { paginas: paginasDoRelatorio, classe: 'rel rel-palco', page: '13.333in 7.5in', margem: '0', sufixo: '' },
  // A margem da nota é o espaço onde o carimbo desenha a moldura de cada página.
  nota: { paginas: paginasDaNota, classe: 'rel nota-folha', page: 'A4 portrait', margem: '74px 58px 62px', primeiraSemMargem: true, sufixo: '-nota' },
  // Apresentação de venda para quem não é cliente: narrativa fixa, números vivos.
  comercial: { paginas: paginasComercial, classe: 'rel rel-palco', page: '13.333in 7.5in', margem: '0', sufixo: '-comercial' },
};
const todosTextos = base.preferencias?.relatorioTextos || {};

function contexto(carteiraId) {
  const carteira = base.carteiras.find((c) => c.id === carteiraId);
  if (!carteira) throw new Error(`Carteira ${carteiraId} não existe na base.`);
  const transacoes = base.transacoes.filter((t) => t.carteiraId === carteiraId).sort(ordenarPorData);

  const cotacoes = {};
  for (const t of new Set(transacoes.map((x) => x.ticker).filter(Boolean))) {
    const s = series[t];
    if (s?.c?.length) cotacoes[t] = { preco: s.c[s.c.length - 1], data: s.d[s.d.length - 1] };
  }

  const consolidado = consolidar(transacoes, cotacoes);
  const { pontos } = serieDiaria(transacoes, series);

  const cfg = BENCH[carteiraId] || BENCH['gtf-agressiva'];
  const sb = series[cfg.ticker];
  const inicio = pontos[0]?.dt;
  const recorte = sb ? sb.d.map((d, i) => [d, sb.c[i]]).filter(([d]) => d >= inicio) : [];
  const benchmarks = {
    [cfg.ticker]: { nome: cfg.curto, curto: cfg.curto, serie: { d: recorte.map((x) => x[0]), c: recorte.map((x) => x[1]) } },
  };

  const eventos = lerHistoricoLocal([...new Set(transacoes.map((t) => t.ticker).filter(Boolean))].join(',')).eventos || {};

  return {
    carteira: { ...carteira, benchmarks: [cfg.ticker] },
    transacoes,
    eventos,
    consolidado,
    pontos,
    benchmarks,
    livreRisco,
    indicadores: pontos.length > 2 ? indicadores(pontos, benchmarks[cfg.ticker].serie, livreRisco) : null,
    proventos: proventosDetalhados(transacoes),
    series,
    cotacoes,
  };
}

function paginaHtml(carteiraId, ate, formato, dadosProntos = null) {
  const f = FORMATOS[formato];
  const dados = dadosProntos
    || montarRelatorio(contexto(carteiraId), { ate, textos: todosTextos[carteiraId] || {} });
  // A arte da capa entra por caminho absoluto: o HTML é carregado por file://.
  const corpo = f.paginas(dados)
    .replaceAll("url('app/img/capas/", `url('file://${RAIZ}/app/img/capas/`)
    .replaceAll('src="app/img/', `src="file://${RAIZ}/app/img/`);
  return {
    dados,
    html: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>${dados.carteira?.nome || carteiraId}</title>
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--fonte:'Outfit',sans-serif;--mono:'JetBrains Mono',ui-monospace,monospace}
body{margin:0;background:#fff;font-family:var(--fonte)}
${css}
${formato === 'nota' ? cssNota : ''}
${formato === 'comercial' ? cssComercial : ''}
@page { size: ${f.page}; margin: ${f.margem}; }
${f.primeiraSemMargem ? '@page :first { margin: 0; }' : ''}
</style></head><body><div class="${f.classe}">${corpo}</div></body></html>`,
  };
}

/** Roda o navegador uma vez e devolve o caminho do PDF. */
async function imprimir(html, destino) {
  const temporario = destino.replace(/\.pdf$/, '.html');
  fs.writeFileSync(temporario, html);
  await executar(CHROME, [
    '--headless', '--disable-gpu', '--no-pdf-header-footer',
    // A fonte vem da web: sem esta espera o PDF sai com a fonte de sistema.
    '--virtual-time-budget=6000',
    `--print-to-pdf=${destino}`,
    `file://${temporario}`,
  ], { maxBuffer: 32 * 1024 * 1024 });
  fs.unlinkSync(temporario);
}

async function gerar(carteiraId, ate, formato) {
  const { dados, html } = paginaHtml(carteiraId, ate, formato);
  fs.mkdirSync(SAIDA, { recursive: true });

  /*
   * Mesmo nome que o botão da tela sugere, para o arquivo ser um só, venha de
   * onde vier. O nome antigo ("Dividendos-2026-08-03-comercial") era chave de
   * máquina; este é o nome com que a peça circula.
   */
  const dataPt = dados.corte.split('-').reverse().join('.');
  const nomeCarteira = dados.carteira?.nome || carteiraId;
  const nome = formato === 'comercial'
    ? `Apresentação Carteira ${nomeCarteira} - ${dataPt}`
    : formato === 'nota'
      ? `Carteira ${nomeCarteira} - Nota ${dataPt}`
      : `Carteira ${nomeCarteira} - Relatório ${dataPt}`;
  const pdf = path.join(SAIDA, `${nome}.pdf`);

  await imprimir(html, pdf);

  const paginas = (html.match(/class="rel-pagina/g) || []).length;
  console.log(`  ${(dados.carteira?.nome || carteiraId).padEnd(12)} ${formato.padEnd(5)} ${dados.corte}  ${paginas ? String(paginas).padStart(2) + " páginas" : "fluxo   "}  ${(fs.statSync(pdf).size / 1024 / 1024).toFixed(1)} MB  ${path.relative(RAIZ, pdf)}`);
  return pdf;
}

async function principal() {
  if (!CHROME) {
    console.error('\n  Não achei Chrome, Brave nem Chromium. O PDF é gerado por um deles.\n');
    process.exit(1);
  }
  const args = process.argv.slice(2);
  const ate = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) || null;
  const carteiras = args.filter((a) => a.startsWith('gtf-'));
  const alvos = carteiras.length ? carteiras : Object.keys(BENCH);

  const pedido = (args.find((a) => a.startsWith('--formato=')) || '').replace('--formato=', '');
  if (pedido && !FORMATOS[pedido]) {
    console.error(`\n  Formato "${pedido}" não existe. Use deck ou nota.\n`);
    process.exit(1);
  }
  const formatos = pedido ? [pedido] : Object.keys(FORMATOS);

  console.log('');
  console.log('  Relatório em PDF');
  console.log('    deck  apresentação 16:9, 13,333 x 7,5 pol');
  console.log('    nota  documento A4 retrato, no feitio de research de banco');
  console.log('    comercial  apresentação 16:9 de venda, para quem não é cliente');
  console.log('');
  for (const formato of formatos) for (const id of alvos) await gerar(id, ate, formato);
  console.log('');
}

principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
