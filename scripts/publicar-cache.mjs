// Embute no bundle da função o que a produção lê de `cache/`.
// Gera api/_dados-carteira.cjs e api/_dados-simulador.cjs.
//
//   npm run publicar:cache
//
// Por que isto existe: a pasta `cache/` inteira está no `.vercelignore`, porque
// arquivo na raiz do projeto vira estático PÚBLICO na Vercel e o índice de
// research entregaria material de terceiros a quem soubesse a URL. Só que o
// COTAHIST e a base do simulador também moram lá, e sem eles a produção fica
// sem histórico: o gráfico de rentabilidade caía no fallback de TRÊS MESES da
// brapi e a carteira de dividendos, que começa em junho de 2025, aparecia
// começando em junho de 2026.
//
// Sintaxe CommonJS de propósito. Os dois leitores são síncronos e estão no
// caminho de várias telas; `require` mantém isso síncrono sem transformar
// `lerHistoricoLocal` e o `base()` do simulador em funções assíncronas, que é
// mudança que respinga em todo mundo. Arquivo dentro de `api/` começando com
// `_` entra no bundle e não é servido, como o `_ativo-dados.js`.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');

const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

function ler(nome) {
  try { return JSON.parse(fs.readFileSync(path.join(CACHE, nome), 'utf8')); } catch { return null; }
}

function gravar(destino, dados, obrigatorios) {
  const faltando = obrigatorios.filter((k) => !dados[k]);
  if (faltando.length) {
    console.error(`\n  Falta ${faltando.join(', ')} em cache/. Rode os coletores antes.\n`);
    process.exit(1);
  }
  const corpo = '// GERADO por scripts/publicar-cache.mjs. Não edite à mão.\n'
    + '// Dentro de api/ e começando com _, entra no bundle e não é servido.\n'
    + `module.exports = ${JSON.stringify(dados)};\n`;
  fs.writeFileSync(destino, corpo);
  return fs.statSync(destino).size;
}

const carteira = {
  cotahist: ler('cotahist.json'),
  eventos: ler('simulador-eventos.json'),
  // Séries dos ativos fora da B3 (api/_sinteticos.js): caixinha CDI e bitcoin.
  cdi: ler('simulador-cdi.json'),
  cripto: ler('cripto.json'),
  externas: ler('series-externas.json'),
};
const simulador = {
  precos: ler('simulador-precos.json'),
  proventos: ler('simulador-proventos.json'),
  cdi: ler('simulador-cdi.json'),
  eventos: ler('simulador-eventos.json'),
  fundos: ler('simulador-fundos.json'),
  setores: ler('simulador-setores.json'),
  // Carteira teórica dos índices (npm run indices:simulador): comparação contra o benchmark.
  indices: ler('simulador-indices.json'),
};

console.log('');
const t1 = gravar(path.join(RAIZ, 'api', '_dados-carteira.cjs'), carteira, ['cotahist']);
console.log(`  api/_dados-carteira.cjs   ${mb(t1)}   ${Object.keys(carteira.cotahist.series || {}).length} papéis do COTAHIST`
  + `, ${Object.keys(carteira.eventos?.series || {}).length} com evento societário`);

const t2 = gravar(path.join(RAIZ, 'api', '_dados-simulador.cjs'), simulador, ['precos']);
console.log(`  api/_dados-simulador.cjs  ${mb(t2)}   ${Object.keys(simulador.precos.series || {}).length} papéis`
  + `, ${Object.keys(simulador.fundos?.series || {}).length} fundos`);
console.log('');
