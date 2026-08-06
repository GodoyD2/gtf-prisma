// Confere a reconstrução contra o histórico oficial das planilhas da GTF.
//
// Roda o motor do Sextante sobre as transações geradas e compara o retorno de
// cada período de rebalanceamento com o que a planilha publica. É a prova de
// que a reconstrução é fiel, e o alarme quando algum papel tem evento
// societário ou preço estranho.
//
//   node scripts/conferir-gtf.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { razao, ordenarPorData } from '../app/js/engine.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Retorno de cada período fechado, como a planilha publica.
const OFICIAL = {
  'gtf-dividendos': {
    nome: 'Dividendos',
    periodos: [2.87, -2.63, 6.87, 4.22, 0.55, 5.13, 1.47, 8.33, 3.89, -2.67, -5.41, -7.42, 2.90, 2.12],
  },
  'gtf-agressiva': {
    nome: 'Agressiva',
    periodos: [-0.04, 12.86, 5.80, -5.82, 1.51, 6.46, -0.17, 12.25, 1.06, -1.09, -6.75, -6.18, 4.86, -3.05],
  },
  'gtf-bdrs': {
    nome: "BDR's",
    periodos: [0.36, 8.59, 0.86, -1.85, 4.19, 3.35, 2.39, -4.55, 1.03, 1.03, -5.94, -4.58, 10.04, 17.13, 2.17, -8.12],
  },
};

const base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'db.json'), 'utf8'));
const series = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'cotahist.json'), 'utf8')).series;

function precoEm(serie, data) {
  if (!serie?.d?.length) return null;
  let inicio = 0;
  let fim = serie.d.length - 1;
  let achado = -1;
  while (inicio <= fim) {
    const meio = (inicio + fim) >> 1;
    if (serie.d[meio] <= data) { achado = meio; inicio = meio + 1; } else { fim = meio - 1; }
  }
  return achado >= 0 ? serie.c[achado] : null;
}

function patrimonioEm(transacoes, data) {
  let total = 0;
  for (const p of razao(transacoes, data).values()) {
    if (p.qtd <= 1e-9) continue;
    const preco = precoEm(series[p.ticker], data);
    total += p.qtd * (preco ?? p.pm);
  }
  return total;
}

const pct = (v) => `${v >= 0 ? ' ' : ''}${v.toFixed(2)}%`;

console.log('');
for (const [id, oficial] of Object.entries(OFICIAL)) {
  const transacoes = base.transacoes.filter((t) => t.carteiraId === id).sort(ordenarPorData);
  if (!transacoes.length) { console.log(`  ${oficial.nome}: sem transações\n`); continue; }

  // Datas de rebalanceamento: os dias em que houve compra ou venda.
  const datas = [...new Set(transacoes.filter((t) => t.tipo === 'compra' || t.tipo === 'venda').map((t) => t.dt))].sort();

  console.log(`  ${oficial.nome}`);
  console.log('  período                      oficial    sextante        dif');
  console.log('  ' + '-'.repeat(60));

  let acumuladoMeu = 1;
  let acumuladoOficial = 1;
  let piorDif = 0;
  let piorPeriodo = '';

  for (let i = 0; i < datas.length - 1; i++) {
    const de = datas[i];
    const ate = datas[i + 1];
    const valorDe = patrimonioEm(transacoes, de);
    const valorAte = patrimonioEm(transacoes, ate);
    if (!(valorDe > 0)) continue;

    const meu = (valorAte / valorDe - 1) * 100;
    const publicado = oficial.periodos[i];
    acumuladoMeu *= 1 + meu / 100;
    if (publicado !== undefined) acumuladoOficial *= 1 + publicado / 100;

    const dif = publicado === undefined ? null : meu - publicado;
    if (dif !== null && Math.abs(dif) > Math.abs(piorDif)) { piorDif = dif; piorPeriodo = `${de} a ${ate}`; }

    console.log(`  ${de} a ${ate}    ${publicado === undefined ? '     –' : pct(publicado).padStart(8)}   ${pct(meu).padStart(9)}   ${
      dif === null ? '    –' : ((dif >= 0 ? '+' : '') + dif.toFixed(2) + 'pp').padStart(8)}${Math.abs(dif ?? 0) > 0.5 ? '  <<<' : ''}`);
  }

  const totalMeu = (acumuladoMeu - 1) * 100;
  const totalOficial = (acumuladoOficial - 1) * 100;
  console.log('  ' + '-'.repeat(60));
  console.log(`  acumulado                   ${pct(totalOficial).padStart(8)}   ${pct(totalMeu).padStart(9)}   ${
    ((totalMeu - totalOficial >= 0 ? '+' : '') + (totalMeu - totalOficial).toFixed(2) + 'pp').padStart(8)}`);
  if (Math.abs(piorDif) > 0.5) console.log(`  maior divergência: ${piorDif.toFixed(2)}pp em ${piorPeriodo}`);
  console.log('');
}
