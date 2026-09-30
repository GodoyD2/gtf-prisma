// Compara uma tabela de cotações de fora com a série oficial da B3.
//
//   node scripts/conferir-cotacoes.mjs planilha.csv
//   node scripts/conferir-cotacoes.mjs planilha.csv --carteira=gtf-dividendos
//
// Existe porque "a planilha do Profit dá 1,5 ponto diferente" é uma frase que
// só se resolve com o preço de cada pregão lado a lado. O script diz onde as
// duas fontes discordam e, mais importante, QUE TIPO de discordância é:
//
//   fator constante   a outra fonte ajusta por evento societário e o COTAHIST
//                     não. É a causa mais comum e some quando se compara a
//                     razão entre dois dias em vez do preço absoluto.
//   dias isolados     pregão faltando, feriado tratado diferente, leilão.
//   deriva crescente  série ajustada por provento (retorno total) contra série
//                     de preço puro. A diferença cresce com o tempo.
//
// Aceita o formato longo (uma linha por data e papel) e o largo (datas nas
// linhas, papéis nas colunas), porque planilha de mesa vem dos dois jeitos.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const argumentos = process.argv.slice(2);
const arquivo = argumentos.find((a) => !a.startsWith('--'));
const carteiraId = (argumentos.find((a) => a.startsWith('--carteira=')) || '').split('=')[1] || null;

if (!arquivo) {
  console.error(`
  Uso: node scripts/conferir-cotacoes.mjs <arquivo.csv> [--carteira=gtf-dividendos]

  O arquivo pode estar em qualquer um dos dois formatos:

    longo               largo
    data;ticker;preco   data;PETR4;VALE3
    2026-08-03;PETR4;43,05      2026-08-03;43,05;74,64

  Separador , ou ; e decimal com vírgula ou ponto: os dois são detectados.
`);
  process.exit(1);
}

const cotahist = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'cotahist.json'), 'utf8')).series;

/** Data em qualquer um dos formatos que planilha brasileira costuma cuspir. */
function paraIso(bruto) {
  const t = String(bruto).trim().replace(/"/g, '');
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const br = t.match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const br2 = t.match(/^(\d{2})[/.-](\d{2})[/.-](\d{2})$/);
  if (br2) return `20${br2[3]}-${br2[2]}-${br2[1]}`;
  return null;
}

/*
 * Número em português e em inglês no mesmo arquivo.
 *
 * "1.234,56" e "1,234.56" só se distinguem pelo último separador. Quem decide é
 * o que aparece por último, não uma configuração: planilha exportada em pt-BR e
 * reaberta em en-US mistura os dois na mesma coluna.
 */
function paraNumero(bruto) {
  let t = String(bruto).trim().replace(/"/g, '').replace(/R\$\s*/i, '').replace(/\s/g, '');
  if (!t) return null;
  const ultimaVirgula = t.lastIndexOf(',');
  const ultimoPonto = t.lastIndexOf('.');
  if (ultimaVirgula > ultimoPonto) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(/,/g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const texto = fs.readFileSync(arquivo, 'utf8').replace(/^﻿/, '');
const linhas = texto.split(/\r?\n/).filter((l) => l.trim());
if (!linhas.length) { console.error('\n  Arquivo vazio.\n'); process.exit(1); }

// O separador é o que mais aparece no cabeçalho.
const sep = [';', ',', '\t'].sort((a, b) => linhas[0].split(b).length - linhas[0].split(a).length)[0];
const celulas = (l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));

const cabecalho = celulas(linhas[0]).map((c) => c.toLowerCase());
const iData = cabecalho.findIndex((c) => /^(data|date|dt|dia)$/.test(c));
const iTicker = cabecalho.findIndex((c) => /^(ticker|ativo|papel|c[oó]digo|symbol|ativos?)$/.test(c));
const iPreco = cabecalho.findIndex((c) => /(pre[cç]o|fechamento|close|[uú]ltimo|valor|cota[cç][aã]o)/.test(c));

/** { ticker -> { data -> preço } } */
const externo = new Map();
const guardar = (ticker, data, preco) => {
  const t = String(ticker).trim().toUpperCase().replace(/\W+$/, '');
  if (!t || !data || preco === null || preco <= 0) return;
  if (!externo.has(t)) externo.set(t, new Map());
  externo.get(t).set(data, preco);
};

let formato;
if (iData >= 0 && iTicker >= 0 && iPreco >= 0) {
  formato = 'longo';
  for (const l of linhas.slice(1)) {
    const c = celulas(l);
    guardar(c[iTicker], paraIso(c[iData]), paraNumero(c[iPreco]));
  }
} else {
  formato = 'largo';
  const tickers = celulas(linhas[0]).slice(1);
  for (const l of linhas.slice(1)) {
    const c = celulas(l);
    const data = paraIso(c[0]);
    tickers.forEach((tk, k) => guardar(tk, data, paraNumero(c[k + 1])));
  }
}

// Se pediram uma carteira, só os papéis dela interessam.
let filtro = null;
if (carteiraId) {
  const base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'db.json'), 'utf8'));
  filtro = new Set(base.transacoes.filter((t) => t.carteiraId === carteiraId).map((t) => t.ticker).filter(Boolean));
}

const mediana = (a) => { const o = [...a].sort((x, y) => x - y); return o[Math.floor(o.length / 2)]; };

console.log(`\n  Conferência de cotações · formato ${formato} · separador "${sep === '\t' ? 'tab' : sep}"`);
console.log(`  ${externo.size} papéis no arquivo\n`);
console.log('   papel     dias   iguais   mediana da razão   pior dia                      leitura');

const semSerie = [];
const suspeitos = [];

for (const [ticker, porData] of [...externo.entries()].sort()) {
  if (filtro && !filtro.has(ticker)) continue;
  const s = cotahist[ticker];
  if (!s?.d?.length) { semSerie.push(ticker); continue; }
  const nosso = new Map(s.d.map((d, i) => [d, s.c[i]]));

  const razoes = [];
  const serie = [];               // [ordem, razao], para medir tendência
  let iguais = 0;
  let pior = null;
  for (const [data, preco] of [...porData.entries()].sort()) {
    const meu = nosso.get(data);
    if (!Number.isFinite(meu) || meu <= 0) continue;
    const razao = preco / meu;
    razoes.push(razao);
    serie.push([serie.length, razao]);
    if (Math.abs(razao - 1) < 0.0005) iguais++;
    if (!pior || Math.abs(razao - 1) > Math.abs(pior.razao - 1)) pior = { data, preco, meu, razao };
  }
  if (!razoes.length) { semSerie.push(`${ticker} (sem data em comum)`); continue; }

  const med = mediana(razoes);
  const dispersao = Math.max(...razoes.map((r) => Math.abs(r - med)));

  /*
   * Tendência da razão ao longo do tempo, por regressão simples.
   *
   * É o que separa "série de retorno total" de "ruído": provento reinvestido
   * faz a razão subir devagar e sem parar, e o total pode ficar bem abaixo do
   * corte de dispersão. Uma deriva de 0,04% ao dia acumula 2,6% em três meses e
   * passava despercebida quando eu olhava só o espalhamento.
   */
  let inclinacao = 0;
  if (serie.length > 10) {
    const n = serie.length;
    const mx = (n - 1) / 2;
    const my = razoes.reduce((a, b) => a + b, 0) / n;
    let num = 0; let den = 0;
    for (const [x, y] of serie) { num += (x - mx) * (y - my); den += (x - mx) ** 2; }
    inclinacao = den > 0 ? num / den : 0;
  }
  const deriva = Math.abs(inclinacao) * serie.length;   // quanto a razão anda no período

  /*
   * A leitura é o que resolve a discussão. Razão mediana longe de 1 com pouca
   * dispersão é ajuste de evento: a outra fonte dividiu a série inteira. Razão
   * perto de 1 com um dia fora é pregão isolado. Dispersão alta nos dois é
   * série de retorno total contra série de preço.
   */
  let leitura;
  if (iguais === razoes.length) leitura = 'idêntico';
  else if (Math.abs(med - 1) > 0.02 && dispersao < 0.01 && deriva < 0.005) leitura = `ajuste de evento (fator ${(1 / med).toFixed(4)})`;
  else if (deriva > 0.008 && iguais < razoes.length * 0.2) leitura = `deriva de ${(deriva * 100).toFixed(1)}% no período: série de retorno total?`;
  else if (iguais > razoes.length * 0.8) leitura = `${razoes.length - iguais} ${razoes.length - iguais === 1 ? 'pregão isolado diverge' : 'pregões isolados divergem'}`;
  else leitura = 'diferença espalhada, sem padrão';

  if (leitura !== 'idêntico') suspeitos.push(ticker);

  console.log(`   ${ticker.padEnd(9)} ${String(razoes.length).padStart(4)} ${String(iguais).padStart(8)}   ${med.toFixed(4).padStart(14)}   ${pior ? `${pior.data} ${pior.preco.toFixed(2)} vs ${pior.meu.toFixed(2)}`.padEnd(26) : ''.padEnd(26)}  ${leitura}`);
}

if (semSerie.length) console.log(`\n  sem série no COTAHIST: ${semSerie.join(', ')}`);
console.log(`\n  ${suspeitos.length ? `${suspeitos.length} papéis com divergência: ${suspeitos.join(', ')}` : 'nenhuma divergência'}`);
console.log(`
  Como ler: a comparação é do PREÇO, e diferença de preço nem sempre vira
  diferença de rentabilidade. Um fator constante some no retorno, porque ele é
  razão entre dois dias. O que muda rentabilidade é dia isolado divergente e
  deriva crescente.
`);
