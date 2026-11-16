// Importador da série histórica oficial da B3 (COTAHIST).
//
// Por que existe: o plano gratuito da brapi entrega 3 meses de histórico e 1 ticker
// por requisição. O COTAHIST é público, sem cadastro e sem limite, e traz o
// fechamento de todos os pregões do ano. Roda uma vez, guarda em cache/cotahist.json,
// e o app passa a ter histórico completo de graça.
//
//   npm run cotahist                          -> últimos 6 anos, tickers das carteiras,
//                                                das trade ideas e benchmarks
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
import { carregarEnv } from '../api/_core.js';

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
  // Inter&Co: o BDR patrocinado INBR32 foi descontinuado e a troca para o não patrocinado INBR34 foi
  // de um para um; o INBR34 negocia desde 19/10/2026 (trade idea de 16/11/2026).
  INBR32: 'INBR34',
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

/**
 * Papéis citados nas trade ideas.
 *
 * Uma operação recomendada quase nunca é sobre papel que já está em carteira,
 * então esses códigos não aparecem em transação nenhuma. Sem incluí-los aqui, a
 * próxima rodada do cache regeneraria o arquivo sem eles e o documento perderia
 * o gráfico e o acompanhamento de uma vez, sem erro nenhum na tela.
 */
function tickersDasTradeIdeas() {
  try {
    const base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'trade-ideas.json'), 'utf8'));
    const encontrados = new Set();
    for (const ideia of base.ideias || []) {
      for (const perna of ideia.pernas || []) if (perna.ticker) encontrados.add(String(perna.ticker).toUpperCase());
    }
    return [...encontrados];
  } catch { return []; }
}

/*
 * As trade ideas de produção moram no Supabase (linha `trade-ideas`), e o arquivo
 * local fica para trás: as dez calls de 20/10/2026 foram gravadas direto lá e
 * ficariam sem série nenhuma, com o acompanhamento parado na entrada.
 */
async function tickersDasTradeIdeasDoBanco() {
  carregarEnv();
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: chave } = process.env;
  if (!url || !chave) return [];
  try {
    const r = await fetch(`${url}/rest/v1/sx_base?id=eq.trade-ideas&select=payload`, {
      headers: { apikey: chave, Authorization: `Bearer ${chave}` }, signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return [];
    const encontrados = new Set();
    for (const ideia of (await r.json())[0]?.payload?.ideias || []) {
      for (const perna of ideia.pernas || []) if (perna.ticker) encontrados.add(String(perna.ticker).toUpperCase());
    }
    return [...encontrados];
  } catch { return []; }
}

/*
 * Papéis das carteiras PRIVADAS, que moram no Supabase (linhas `privado:*`) e
 * não no data/db.json. Sem isto, papel que só existe numa carteira privada
 * sumiria da base de preço na rodada seguinte e a carteira abriria sem gráfico.
 */
async function tickersDasPrivadas() {
  carregarEnv();
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: chave } = process.env;
  if (!url || !chave) return [];
  try {
    // A base compartilhada de produção também: carteira criada pela tela mora só lá (a C1, por exemplo).
    const r = await fetch(`${url}/rest/v1/sx_base?or=(id.eq.default,id.like.privado:*)&select=payload`, {
      headers: { apikey: chave, Authorization: `Bearer ${chave}` }, signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return [];
    const encontrados = new Set();
    for (const linha of await r.json()) for (const tx of linha.payload?.transacoes || []) if (tx.ticker) encontrados.add(String(tx.ticker).toUpperCase());
    return [...encontrados];
  } catch { return []; }
}

/*
 * Papéis da composição mais recente de cada carteira da casa (dados/gtf-composicoes.json).
 * A composição do mês seguinte é registrada ANTES do rebalanceamento, e quem entra ainda não
 * tem transação: sem isto, a rodada da noite derrubava a série dos entrantes na véspera do giro.
 */
function tickersDasComposicoes() {
  try {
    const comp = JSON.parse(fs.readFileSync(path.join(RAIZ, 'dados', 'gtf-composicoes.json'), 'utf8'));
    const encontrados = new Set();
    for (const historico of Object.values(comp.carteiras || {})) {
      const ultima = Object.keys(historico).sort().at(-1);
      for (const t of Object.keys(historico[ultima]?.pesos || {})) encontrados.add(t.toUpperCase());
    }
    return [...encontrados];
  } catch { return []; }
}

const alvo = querTodos
  ? null
  : new Set([
      ...(tickersArg ? tickersArg.replace('--tickers=', '').split(',') : []).map((t) => t.trim().toUpperCase()).filter(Boolean),
      ...tickersDasCarteiras(),
      ...(await tickersDasPrivadas()),
      ...tickersDasComposicoes(),
      ...tickersDasTradeIdeas(),
      ...(await tickersDasTradeIdeasDoBanco()),
      ...BENCHMARKS,
      ...Object.keys(RENOMEACOES),
      ...Object.values(RENOMEACOES),
    ]);

// ---------------------------------------------------------------------------

async function baixarAno(ano) {
  const destino = path.join(CACHE, `COTAHIST_A${ano}.ZIP`);
  const ehAnoCorrente = ano === anoAtual;
  // Zip local sem o fim do arquivo (download pela metade, ou arquivo quebrado na origem) não conta
  // como existente: a data dele não diz nada, e comparar com a da B3 manteria o arquivo quebrado.
  const ehZipInteiro = (arquivo) => {
    try {
      const tam = fs.statSync(arquivo).size;
      const fd = fs.openSync(arquivo, 'r');
      const cauda = Buffer.alloc(Math.min(tam, 65557));
      fs.readSync(fd, cauda, 0, cauda.length, tam - cauda.length);
      fs.closeSync(fd);
      return cauda.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) >= 0;
    } catch { return false; }
  };
  const existe = fs.existsSync(destino) && ehZipInteiro(destino);

  if (existe && !ehAnoCorrente) return destino;
  /*
   * Ano corrente: rebaixa só quando a B3 publicou versão nova.
   *
   * A regra antiga era "no máximo duas vezes por dia" pela idade do arquivo local, e
   * um zip baixado às 19h41 (antes de a B3 publicar o pregão, por volta das 20h50)
   * ficava valendo até a manhã seguinte: a rodada das 21h30 lia o arquivo velho e não
   * via o dia. Agora a data de publicação vem do Last-Modified da própria B3, e o
   * arquivo local recebe essa data depois do download.
   */
  let publicadoEm = null;
  if (existe && ehAnoCorrente) {
    try {
      const cab = await fetch(`https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A${ano}.ZIP`, {
        method: 'HEAD', headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma-gtf/0.1' }, signal: AbortSignal.timeout(20000),
      });
      publicadoEm = Date.parse(cab.headers.get('last-modified') || '');
    } catch { /* sem rede: usa o local */ }
    if (!Number.isFinite(publicadoEm) || publicadoEm <= fs.statSync(destino).mtimeMs) return destino;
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
  /*
   * Zip sem o diretório central é arquivo pela metade: em 29/09/2026 a B3 publicou o
   * do ano com 76 MB contra 80 MB do dia anterior e sem o fim do zip. Aceitar trocava
   * o arquivo bom de ontem por um que não abre. Aqui ele é recusado e o anterior fica.
   */
  const bytes = fs.readFileSync(temporario);
  const fimDoZip = bytes.subarray(Math.max(0, bytes.length - 65557)).lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (fimDoZip < 0) {
    fs.unlinkSync(temporario);
    console.log('zip incompleto na B3, mantido o anterior');
    if (existe) return destino;
    throw new Error(`COTAHIST ${ano} incompleto na origem`);
  }
  fs.renameSync(temporario, destino);
  // O arquivo local leva a data de publicação da B3, que é o que a próxima rodada compara.
  const lm = Date.parse(resposta.headers.get('last-modified') || '');
  if (Number.isFinite(lm)) fs.utimesSync(destino, new Date(), new Date(lm));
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
    // TPMERC 25-27: "010" é o mercado à vista (ação, unit, ETF e FII); "070" e "080"
    // são opção de compra e de venda. Filtrar só o 010 fazia a opção de uma
    // carteira (a C1 tem calls) ficar sem preço nenhum. É a única fonte gratuita
    // que precifica opção: Fundamentus e brapi não cobrem.
    const tpmerc = linha.slice(24, 27);
    if (tpmerc !== '010' && tpmerc !== '070' && tpmerc !== '080') continue;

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
