// Confere a reconstrução contra o histórico oficial das planilhas da GTF.
//
// Roda o motor do Prisma sobre as transações geradas e compara o retorno de
// cada período de rebalanceamento com o que a planilha publica.
//
// A planilha traz duas colunas que deveriam dizer a mesma coisa: o retorno do
// período e o acumulado. Quando elas discordam entre si, uma das duas está
// errada, então a conferência mostra as duas e diz qual bate.
//
//   node scripts/conferir-gtf.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { razao, ordenarPorData } from '../app/js/engine.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const NOMES = { 'gtf-dividendos': 'Dividendos', 'gtf-agressiva': 'Agressiva', 'gtf-bdrs': "BDR's" };

const base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'db.json'), 'utf8'));
const series = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'cotahist.json'), 'utf8')).series;
const oficial = JSON.parse(fs.readFileSync(path.join(RAIZ, 'dados', 'gtf-oficial.json'), 'utf8')).carteiras;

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

const pct = (v) => (v === null || v === undefined ? '     –' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
const pp = (v) => (v === null ? '      –' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}pp`);

console.log('');
let totalIncoerentes = 0;

for (const [id, periodos] of Object.entries(oficial)) {
  const transacoes = base.transacoes.filter((t) => t.carteiraId === id).sort(ordenarPorData);
  if (!transacoes.length) { console.log(`  ${NOMES[id] || id}: sem transações\n`); continue; }

  const datas = [...new Set(transacoes
    .filter((t) => t.tipo === 'compra' || t.tipo === 'venda')
    .map((t) => t.dt))].sort();

  console.log(`  ${NOMES[id] || id}   ${datas.length - 1} períodos fechados`);
  console.log('  ' + '─'.repeat(86));
  console.log('  período                     planilha   pelo acum.      prisma    vs mensal    vs acum.');
  console.log('  ' + '─'.repeat(86));

  let nivelMeu = 1;
  let nivelMensal = 1;
  let nivelImplicito = 1;
  let incoerentes = 0;

  for (let i = 0; i < datas.length - 1; i++) {
    const de = datas[i];
    const ate = datas[i + 1];
    const valorDe = patrimonioEm(transacoes, de);
    const valorAte = patrimonioEm(transacoes, ate);
    if (!(valorDe > 0)) continue;

    const meu = (valorAte / valorDe - 1) * 100;
    const linha = periodos[i] || {};
    const mensal = linha.mensal ?? null;
    const implicito = linha.implicito ?? null;

    nivelMeu *= 1 + meu / 100;
    if (mensal !== null) nivelMensal *= 1 + mensal / 100;
    if (implicito !== null) nivelImplicito *= 1 + implicito / 100;

    const difMensal = mensal === null ? null : meu - mensal;
    const difImplicito = implicito === null ? null : meu - implicito;

    // A planilha discorda dela mesma neste período?
    const incoerente = mensal !== null && implicito !== null && Math.abs(mensal - implicito) > 0.02;
    if (incoerente) incoerentes++;

    const alarme = incoerente ? '  planilha incoerente'
      : (difMensal !== null && Math.abs(difMensal) > 0.5 ? '  <<<' : '');

    console.log(`  ${de} a ${ate}   ${pct(mensal).padStart(9)}   ${pct(implicito).padStart(10)}  ${
      pct(meu).padStart(10)}   ${pp(difMensal).padStart(10)}  ${pp(difImplicito).padStart(10)}${alarme}`);
  }

  const t = (n) => (n - 1) * 100;
  console.log('  ' + '─'.repeat(86));
  console.log(`  acumulado                  ${pct(t(nivelMensal)).padStart(9)}   ${pct(t(nivelImplicito)).padStart(10)}  ${
    pct(t(nivelMeu)).padStart(10)}   ${pp(t(nivelMeu) - t(nivelMensal)).padStart(10)}  ${pp(t(nivelMeu) - t(nivelImplicito)).padStart(10)}`);
  if (incoerentes) {
    console.log(`  ${incoerentes} período(s) em que a própria planilha discorda de si: a coluna mensal`);
    console.log('  não fecha com a variação do acumulado. Nesses, a referência confiável é o acumulado.');
    totalIncoerentes += incoerentes;
  }
  console.log('');
}

if (totalIncoerentes) {
  console.log(`  ${totalIncoerentes} incoerências internas encontradas nas planilhas.`);
  console.log('');
}
