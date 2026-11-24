// Fechamento diário de papel da B3 que NÃO sai no COTAHIST. Grava cache/series-externas.json.
//
//   npm run externas
//
// Hoje é um papel só: LFTS11. ETF de renda fixa é publicado fora da série de ações da B3
// (ver "ETF de renda fixa não está no COTAHIST" no CLAUDE.md), e a C1 carrega cotas dele.
//
// Por que existe: até 05/10/2026 este arquivo era uma cópia feita uma vez, à mão, da série que
// o site antigo da C1 (carteira-c1) coletava. Ninguém a atualizava, a série parou em 22/09 e a
// posição ficou marcada por um preço de duas semanas sem aviso nenhum. O site foi aposentado e o
// coletor veio morar aqui.
//
// Fonte: gráfico diário do Yahoo (`v8/finance/chart/<ticker>.SA`), sem cadastro. Duas manias dele,
// as duas medidas no carteira-c1:
// - o limite é por host, então `query1` e `query2` se alternam, e 429 pede espera, não desistência;
// - pregão sem negócio vem com fechamento nulo e é pulado, não vira zero.
//
// Grava a UNIÃO com o que já existe: se o Yahoo recusar hoje, a série de ontem fica, e o script
// sai com código de erro para a tarefa noturna anotar. Preço passado não muda; perder a série
// por causa de uma noite de 429 seria trocar um dado bom por nenhum.
//
// Desde 24/11/2026 o pedido vai pelo buscador do macOS (scripts/_yahoo-apple.mjs): o Yahoo passou a
// responder 429 ao fetch do Node deste Mac, também no gráfico. SERIES_EXTERNAS_SAIDA=<arquivo> ensaia
// (lê a série guardada de verdade e grava a união no arquivo pedido).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsonDoYahoo } from './_yahoo-apple.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GUARDADO = path.join(RAIZ, 'cache', 'series-externas.json');
const SAIDA = process.env.SERIES_EXTERNAS_SAIDA ? path.resolve(process.env.SERIES_EXTERNAS_SAIDA) : GUARDADO;
const TICKERS = ['LFTS11'];
const DESDE = '2020-01-01';

async function yahoo(ticker) {
  // Seis tentativas alternando query1 e query2 (o limite é por host), com espera crescente: 429 pede espera.
  const url = (host) => `https://${host}.finance.yahoo.com/v8/finance/chart/${ticker}.SA?interval=1d&range=10y`;
  const resultado = (await jsonDoYahoo([url('query1'), url('query2')], { tentativas: 6, espera: 4000 }))?.chart?.result?.[0];
  const datas = resultado?.timestamp || [];
  const fechamentos = resultado?.indicators?.quote?.[0]?.close || [];
  const serie = {};
  datas.forEach((t, i) => {
    const preco = fechamentos[i];
    if (preco === null || preco === undefined || !(preco > 0)) return;
    const dia = new Date(t * 1000).toISOString().slice(0, 10);
    if (dia >= DESDE) serie[dia] = Math.round(preco * 100) / 100;
  });
  return serie;
}

const anterior = (() => { try { return JSON.parse(fs.readFileSync(GUARDADO, 'utf8')); } catch { return { series: {} }; } })();
const series = {};
let falhou = false;

for (const ticker of TICKERS) {
  const antiga = anterior.series?.[ticker];
  const mapa = {};
  (antiga?.d || []).forEach((d, i) => { mapa[d] = antiga.c[i]; });
  const antes = Object.keys(mapa).length;
  try {
    Object.assign(mapa, await yahoo(ticker));
  } catch (erro) {
    falhou = true;
    console.error(`  ! ${ticker}: o Yahoo não respondeu (${erro.message}). Fica a série anterior.`);
  }
  const dias = Object.keys(mapa).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  series[ticker] = { d: dias, c: dias.map((d) => mapa[d]) };
  console.log(`  ${ticker.padEnd(8)} ${String(dias.length).padStart(4)} pregões, até ${dias.at(-1) || 'nada'} (${dias.length - antes >= 0 ? '+' : ''}${dias.length - antes})`);
}

fs.writeFileSync(SAIDA, JSON.stringify({ geradoEm: new Date().toISOString(), fonte: 'Yahoo Finance (gráfico diário), scripts/series-externas.mjs', series }));
if (falhou) process.exit(1);
