// Reproduz o PDF exatamente como o botão "Salvar em PDF" da tela produz.
//
// Por que existe: o `relatorio-pdf.mjs` monta a página só com as folhas do
// relatório, e passa. O botão da tela renderiza o mesmo HTML **dentro do app**,
// com base.css e app.css carregados, e ali aparecem defeitos que o outro
// caminho nunca mostra. Já morderam dois:
//
//   .topo   o app usa para a barra de topo, com altura fixa. O bloco da tese
//           usava a mesma classe e desabava num tarjão cinza.
//   :root { color-scheme: dark }  fazia o Chrome pintar o papel de #121212 por
//           baixo de tudo, inclusive fora da margem.
//
// Nenhum dos dois dá para ver sem montar o DOM do app junto. Como a tela exige
// login, este script monta o mesmo DOM à mão.
//
//   node scripts/relatorio-conferir-impressao.mjs gtf-bdrs nota

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { consolidar, serieDiaria, proventosDetalhados, ordenarPorData } from '../app/js/engine.js';
import { indicadores } from '../app/js/metrics.js';
import { montarRelatorio, paginasDoRelatorio } from '../app/js/relatorio.js';
import { paginasDaNota } from '../app/js/relatorio-nota.js';
import { paginasComercial } from '../app/js/relatorio-comercial.js';

const executar = promisify(execFile);
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'dados', 'relatorios');

const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'].find((c) => fs.existsSync(c));

const FORMATOS = {
  deck: { paginas: paginasDoRelatorio, classe: 'rel rel-palco', page: '13.333in 7.5in', margem: '0', primeira: false },
  nota: { paginas: paginasDaNota, classe: 'rel nota-folha', page: 'A4 portrait', margem: '74px 58px 62px', primeira: true },
  comercial: { paginas: paginasComercial, classe: 'rel rel-palco', page: '13.333in 7.5in', margem: '0', primeira: false },
};
const BENCH = { 'gtf-dividendos': ['DIVO11', 'IDIV'], 'gtf-bdrs': ['IVVB11', 'S&P 500'], 'gtf-agressiva': ['BOVA11', 'Ibovespa'] };

const carteiraId = process.argv[2] || 'gtf-bdrs';
const formato = process.argv[3] || 'nota';
const f = FORMATOS[formato];

const base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'db.json'), 'utf8'));
const series = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'cotahist.json'), 'utf8')).series;
const carteira = base.carteiras.find((c) => c.id === carteiraId);
const transacoes = base.transacoes.filter((t) => t.carteiraId === carteiraId).sort(ordenarPorData);

const cotacoes = {};
for (const t of new Set(transacoes.map((x) => x.ticker).filter(Boolean))) {
  const s = series[t];
  if (s?.c?.length) cotacoes[t] = { preco: s.c[s.c.length - 1] };
}
const consolidado = consolidar(transacoes, cotacoes);
const { pontos } = serieDiaria(transacoes, series);
const [tk, curto] = BENCH[carteiraId];
const sb = series[tk];
const recorte = sb.d.map((d, i) => [d, sb.c[i]]).filter(([d]) => d >= pontos[0].dt);
const benchmarks = { [tk]: { nome: curto, curto, serie: { d: recorte.map((x) => x[0]), c: recorte.map((x) => x[1]) } } };

const dados = montarRelatorio({
  carteira: { ...carteira, benchmarks: [tk] },
  transacoes, consolidado, pontos, benchmarks,
  indicadores: indicadores(pontos, benchmarks[tk].serie, { d: [], c: [] }),
  proventos: proventosDetalhados(transacoes), series, cotacoes,
}, { textos: base.preferencias?.relatorioTextos?.[carteiraId] || {} });

const corpo = f.paginas(dados)
  .replaceAll("url('app/img/capas/", `url('file://${RAIZ}/app/img/capas/`)
  .replaceAll('src="app/img/', `src="file://${RAIZ}/app/img/`);
const css = ['app/css/base.css', 'app/css/app.css', 'app/css/relatorio.css', 'app/css/relatorio-nota.css', 'app/css/relatorio-comercial.css']
  .map((c) => fs.readFileSync(path.join(RAIZ, c), 'utf8')).join('\n');

// A moldura do app entra de propósito: é ela que a regra de impressão precisa esconder.
const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<style>${css}
@page { size: ${f.page}; margin: ${f.margem}; }
${f.primeira ? '@page :first { margin: 0; }' : ''}
</style></head>
<body class="rel-imprimindo">
  <div class="app"><aside class="lateral">nav</aside><main class="principal"><header class="topo">topo</header><div class="conteudo">tela</div></main></div>
  <div class="${f.classe} rel-impressao">${corpo}</div>
</body></html>`;

fs.mkdirSync(SAIDA, { recursive: true });
const alvo = path.join(SAIDA, `conferencia-${carteiraId}-${formato}`);
fs.writeFileSync(`${alvo}.html`, html);
await executar(CHROME, ['--headless', '--disable-gpu', '--no-pdf-header-footer',
  '--virtual-time-budget=6000', `--print-to-pdf=${alvo}.pdf`, `file://${alvo}.html`], { maxBuffer: 32 * 1024 * 1024 });
fs.unlinkSync(`${alvo}.html`);
console.log(`  ${path.relative(RAIZ, alvo)}.pdf`);
