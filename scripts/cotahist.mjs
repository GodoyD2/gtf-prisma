// Importador da série histórica oficial da B3 (COTAHIST).
//
// Por que existe: o plano gratuito da brapi entrega 3 meses de histórico e 1 ticker
// por requisição. O COTAHIST é público, sem cadastro e sem limite, e traz o
// fechamento de todos os pregões do ano. Roda uma vez, guarda em cache/cotahist.json,
// e o app passa a ter histórico completo de graça.
//
//   npm run cotahist                          -> últimos 6 anos, tickers das carteiras + benchmarks
//   node scripts/cotahist.mjs 2019 2026       -> intervalo de anos
//   node scripts/cotahist.mjs --tickers=PETR4,VALE3
//   node scripts/cotahist.mjs --todos         -> guarda todo mundo (arquivo grande)

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const SAIDA = path.join(CACHE, 'cotahist.json');

/**
 * Troca de ticker: `antigo: novo`.
 *
 * A mesma lista do `simulador-cotahist.mjs`, que documenta o critério de
 * entrada e por que ela é escrita à mão. Aqui ela é ainda mais necessária: a
 * transação guarda o código do dia em que foi feita, então uma carteira que
 * comprou PETZ3 em 2025 continua dizendo PETZ3 depois de o papel virar AUAU3.
 * Sem a emenda, a série termina no dia da mudança e o motor marca a posição a
 * preço médio até a venda. Na Agressiva isso congelou a PETZ3 em R$ 4,39 por um
 * mês inteiro.
 */
const RENOMEACOES = {
  ELET3: 'AXIA3',
  ELET6: 'AXIA6',
  EMBR3: 'EMBJ3',
  NTCO3: 'NATU3',
  CCRO3: 'MOTV3',
  TRPL4: 'ISAE4',
  TRPL3: 'ISAE3',
  MRFG3: 'MBRF3',
  ARZZ3: 'AZZA3',
  RRRP3: 'BRAV3',
  PETZ3: 'AUAU3',
  VIIA3: 'BHIA3',
  ALSO3: 'ALOS3',
  ODPV3: 'SAUD3',
};

// ETFs que servem de proxy pros índices. Ficam sempre no import.
const BENCHMARKS = [
  'BOVA11', 'BOVV11', 'PIBB11', 'SMAL11', 'DIVO11', 'IVVB11',
  'XFIX11', 'NASD11', 'GOLD11', 'IMAB11', 'IRFM11', 'B5P211', 'FIXA11', 'LFTS11',
];

const argumentos = process.argv.slice(2);
const anos = argumentos.filter((a) => /^\d{4}$/.test(a)).map(Number).sort();
const tickersArg = argumentos.find((a) => a.startsWith('--tickers='));
const querTodos = argumentos.includes('--todos');

const anoAtual = new Date().getFullYear();
let anoInicio;
let anoFim;
if (anos.length === 1) { anoInicio = anos[0]; anoFim = anos[0]; }
else if (anos.length >= 2) { anoInicio = anos[0]; anoFim = anos[anos.length - 1]; }
else { anoInicio = anoAtual - 5; anoFim = anoAtual; }

function tickersDasCarteiras() {
  try {
    const base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'db.json'), 'utf8'));
    const encontrados = new Set();
    for (const tx of base.transacoes || []) if (tx.ticker) encontrados.add(String(tx.ticker).toUpperCase());
    return [...encontrados];
  } catch { return []; }
}

const alvo = querTodos
  ? null
  : new Set([
      ...(tickersArg ? tickersArg.replace('--tickers=', '').split(',') : []).map((t) => t.trim().toUpperCase()).filter(Boolean),
      ...tickersDasCarteiras(),
      ...BENCHMARKS,
      ...Object.keys(RENOMEACOES),
      ...Object.values(RENOMEACOES),
    ]);

// ---------------------------------------------------------------------------

async function baixarAno(ano) {
  const destino = path.join(CACHE, `COTAHIST_A${ano}.ZIP`);
  const ehAnoCorrente = ano === anoAtual;
  const existe = fs.existsSync(destino);

  if (existe && !ehAnoCorrente) return destino;
  if (existe && ehAnoCorrente) {
    const idade = Date.now() - fs.statSync(destino).mtimeMs;
    if (idade < 12 * 60 * 60 * 1000) return destino; // ano corrente: rebaixa no máximo 2x por dia
  }

  const url = `https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A${ano}.ZIP`;
  process.stdout.write(`  baixando ${ano}... `);

  const resposta = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma-gtf/0.1', Accept: '*/*' },
    signal: AbortSignal.timeout(15 * 60 * 1000),
  });

  if (!resposta.ok) {
    console.log(`HTTP ${resposta.status} (pulando)`);
    return null;
  }

  const temporario = `${destino}.parcial`;
  await pipeline(Readable.fromWeb(resposta.body), fs.createWriteStream(temporario));
  fs.renameSync(temporario, destino);
  console.log(`${(fs.statSync(destino).size / 1024 / 1024).toFixed(0)} MB`);
  return destino;
}

// O ZIP do COTAHIST tem uma única entrada. Em vez de trazer uma lib, lemos o
// cabeçalho local e jogamos o resto do arquivo no inflateRaw, em streaming.
function abrirZip(arquivo) {
  const fd = fs.openSync(arquivo, 'r');
  const cabecalho = Buffer.alloc(30);
  fs.readSync(fd, cabecalho, 0, 30, 0);

  if (cabecalho.readUInt32LE(0) !== 0x04034b50) { fs.closeSync(fd); throw new Error('Não parece um ZIP válido.'); }

  const metodo = cabecalho.readUInt16LE(8);
  const tamanhoNome = cabecalho.readUInt16LE(26);
  const tamanhoExtra = cabecalho.readUInt16LE(28);
  fs.closeSync(fd);

  const inicio = 30 + tamanhoNome + tamanhoExtra;
  const bruto = fs.createReadStream(arquivo, { start: inicio });
  return metodo === 0 ? bruto : bruto.pipe(zlib.createInflateRaw());
}

async function processarAno(ano, series) {
  const arquivo = await baixarAno(ano);
  if (!arquivo) return 0;

  process.stdout.write(`  lendo ${ano}... `);
  const linhas = readline.createInterface({ input: abrirZip(arquivo), crlfDelay: Infinity });

  let aproveitadas = 0;
  for await (const linha of linhas) {
    // TIPREG 1-2 = "01" (cotação). Layout de largura fixa, posições 1-indexadas.
    if (linha.charCodeAt(0) !== 48 || linha.charCodeAt(1) !== 49) continue;
    // TPMERC 25-27 = "010" (mercado à vista). Pega ação, unit, ETF e FII.
    if (linha.charCodeAt(24) !== 48 || linha.charCodeAt(25) !== 49 || linha.charCodeAt(26) !== 48) continue;

    const ticker = linha.slice(12, 24).trim();
    if (alvo && !alvo.has(ticker)) continue;

    const bruta = linha.slice(2, 10);
    const data = `${bruta.slice(0, 4)}-${bruta.slice(4, 6)}-${bruta.slice(6, 8)}`;
    // PREULT 109-121, duas casas decimais implícitas.
    const fechamento = Number(linha.slice(108, 121)) / 100;
    if (!Number.isFinite(fechamento) || fechamento <= 0) continue;

    (series[ticker] ||= {})[data] = fechamento;
    aproveitadas++;
  }

  console.log(`${aproveitadas.toLocaleString('pt-BR')} pregões`);
  return aproveitadas;
}

// ---------------------------------------------------------------------------

async function principal() {
  fs.mkdirSync(CACHE, { recursive: true });

  console.log('');
  console.log('  COTAHIST · série histórica da B3');
  console.log(`  anos ${anoInicio} a ${anoFim}${alvo ? ` · ${alvo.size} tickers` : ' · todos os tickers'}`);
  console.log('');

  const series = {};
  let anteriores = {};
  try { anteriores = JSON.parse(fs.readFileSync(SAIDA, 'utf8')).series || {}; } catch { /* primeira vez */ }

  // O arquivo guarda o formato compacto { d: [datas], c: [fechamentos] }.
  // Aqui de dentro trabalhamos com mapa data -> preço, então precisa expandir.
  // Copiar o objeto compacto direto injetaria as chaves "d" e "c" como se
  // fossem datas, e elas ordenam depois de qualquer ISO.
  for (const [ticker, serie] of Object.entries(anteriores)) {
    if (alvo && !alvo.has(ticker)) continue;
    const mapa = {};
    const datas = serie?.d || [];
    const fechamentos = serie?.c || [];
    for (let i = 0; i < datas.length; i++) {
      if (Number.isFinite(fechamentos[i])) mapa[datas[i]] = fechamentos[i];
    }
    series[ticker] = mapa;
  }

  const anosLidos = [];
  for (let ano = anoInicio; ano <= anoFim; ano++) {
    const total = await processarAno(ano, series);
    if (total > 0) anosLidos.push(ano);
  }

  // Emenda o histórico antes de compactar: o preço do papel antigo só entra
  // nas datas em que o novo ainda não existia.
  for (const [antigo, novo] of Object.entries(RENOMEACOES)) {
    if (!series[antigo] && !series[novo]) continue;

    /*
     * Emenda nos dois sentidos, de propósito. A transação guarda o código do
     * dia em que foi feita, e ninguém volta para reescrever o histórico: a
     * mesma empresa aparece como PETZ3 nas compras de 2025 e como AUAU3 nas de
     * 2026. Preenchendo os dois códigos, o motor acha preço em qualquer um.
     */
    const velho = (series[antigo] ||= {});
    const recente = (series[novo] ||= {});
    let paraFrente = 0;
    let paraTras = 0;

    for (const [data, preco] of Object.entries(velho)) {
      if (recente[data] === undefined) { recente[data] = preco; paraFrente++; }
    }
    for (const [data, preco] of Object.entries(recente)) {
      if (velho[data] === undefined) { velho[data] = preco; paraTras++; }
    }

    if (paraFrente || paraTras) {
      console.log(`  ${antigo} <-> ${novo}: ${paraFrente} pregões para o novo, ${paraTras} para o antigo`);
    }
  }

  // Vira lista ordenada por data, que é o formato que o app consome.
  const compactada = {};
  const EH_DATA = /^\d{4}-\d{2}-\d{2}$/;
  for (const [ticker, pontos] of Object.entries(series)) {
    const datas = Object.keys(pontos).filter((d) => EH_DATA.test(d) && Number.isFinite(pontos[d])).sort();
    if (!datas.length) continue;
    compactada[ticker] = { d: datas, c: datas.map((data) => pontos[data]) };
  }

  fs.writeFileSync(SAIDA, JSON.stringify({
    geradoEm: new Date().toISOString(),
    anos: anosLidos,
    fonte: 'B3 COTAHIST',
    series: compactada,
  }));

  const tamanho = (fs.statSync(SAIDA).size / 1024 / 1024).toFixed(1);
  console.log('');
  console.log(`  ${Object.keys(compactada).length} tickers gravados em cache/cotahist.json (${tamanho} MB)`);
  console.log('  Pode recarregar o Prisma: o histórico completo já está disponível.');
  console.log('');
}

principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
