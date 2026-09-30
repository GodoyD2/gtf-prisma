// Série de preço para ETF de renda fixa, que não existe no COTAHIST.
//
// LFTS11, IMAB11, IRFM11, B5P211, FIXA11, POSB11 e LFTB11 não aparecem na série
// histórica da B3: ela cobre o segmento de ações, e renda fixa sai em arquivo
// separado. Sem preço, o motor marca a posição a preço médio e ela fica parada
// na tela enquanto rende de verdade na conta.
//
// A brapi tem a cotação **de hoje** desses papéis, mas não a série: no plano em
// uso, PETR4 devolve 63 pregões em 3 meses e a LFTS11 devolve 1. Então:
//
//   formato  <- CDI do Banco Central
//   nível    <- cotação de hoje da brapi
//
// Ancorar o CDI no preço real reproduziu a LFTS11 com 0,14% de erro médio contra
// os seis lançamentos registrados na corretora, entre fev e jul de 2026. O que
// estava gravado antes errava 22,71%: era CDI base 100 numa data arbitrária, com
// o formato certo e o nível sem sentido.
//
// Cada execução guarda a cotação do dia em cache/renda-fixa-cotacoes.json. Com o
// tempo isso vira série medida, e a reconstrução por CDI fica só para o passado
// anterior à primeira coleta.
//
// Uso: node scripts/renda-fixa.mjs
// Saída: entra em cache/cotahist.json, junto com os papéis do COTAHIST.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarEnv } from '../api/_core.js';

carregarEnv();

const RAIZ = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CACHE = path.join(RAIZ, 'cache');
const COTAHIST = path.join(CACHE, 'cotahist.json');
const CDI = path.join(CACHE, 'simulador-cdi.json');
const COLETAS = path.join(CACHE, 'renda-fixa-cotacoes.json');

/**
 * O que cada papel acompanha.
 *
 * Só o pós-fixado é reconstruível pelo CDI. IMAB11 e IRFM11 seguem IMA-B e
 * IRF-M, que têm risco de marcação a mercado e não se aproximam por juro
 * acumulado: para esses a coleta diária é a única fonte, e o passado fica sem
 * série até juntar histórico.
 */
const PAPEIS = {
  LFTS11: { indexador: 'cdi', taxa: 0.0020, nome: 'ETF de LFT' },
  LFTB11: { indexador: 'cdi', taxa: 0.0020, nome: 'ETF de LFT' },
  POSB11: { indexador: 'cdi', taxa: 0.0020, nome: 'ETF pós-fixado' },
  IMAB11: { indexador: null, nome: 'ETF de IMA-B' },
  IRFM11: { indexador: null, nome: 'ETF de IRF-M' },
  B5P211: { indexador: null, nome: 'ETF de IMA-B 5' },
  FIXA11: { indexador: null, nome: 'ETF prefixado' },
};

const lerJson = (arquivo, vazio) => {
  try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch { return vazio; }
};

/** Mesma lista do proxy: principal e reservas, para quando a cota acabar. */
function tokens() {
  const lista = [process.env.BRAPI_TOKEN];
  for (let i = 2; i <= 5; i++) lista.push(process.env[`BRAPI_TOKEN_${i}`]);
  return lista.map((t) => String(t || '').trim()).filter(Boolean);
}

const esgotados = new Set();

async function cotacaoDeHoje(ticker) {
  const fila = tokens().filter((t) => !esgotados.has(t));
  if (!fila.length) throw new Error('Sem token da brapi disponível. Preencha BRAPI_TOKEN no .env.local.');

  let resposta = null;
  for (const token of fila) {
    resposta = await fetch(`https://brapi.dev/api/quote/${ticker}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (resposta.ok) break;
    // Cota ou permissão: descarta o token pelo resto da execução e tenta o próximo.
    if ([401, 402, 403, 429].includes(resposta.status)) {
      esgotados.add(token);
      console.log(`  token ${fila.indexOf(token) + 1} recusado (HTTP ${resposta.status}), tentando o próximo`);
      continue;
    }
    break;
  }
  if (!resposta?.ok) return null;

  const corpo = await resposta.json();
  const r = corpo?.results?.[0];
  const preco = Number(r?.regularMarketPrice);
  if (!Number.isFinite(preco) || preco <= 0) return null;

  // A brapi devolve a data do último negócio; sem ela, hoje.
  const quando = r?.regularMarketTime ? String(r.regularMarketTime).slice(0, 10) : null;
  return { preco: Number(preco.toFixed(2)), data: quando };
}

/**
 * Reconstrói para trás a partir da cotação conhecida.
 *
 * Divide pelo CDI acumulado entre a data alvo e a âncora, descontando a taxa do
 * ETF pro rata. É aproximação e está documentada como tal: o ETF tem tracking
 * próprio e a taxa não sai exatamente em 252 avos.
 */
function reconstruir(datas, taxaDoDia, ancora, precoAncora, config) {
  const serie = {};
  let fator = 1;

  // do dia seguinte à data alvo até a âncora, acumulando
  const ordenadas = datas.filter((d) => d <= ancora).sort();
  for (let i = ordenadas.length - 1; i >= 0; i--) {
    const d = ordenadas[i];
    serie[d] = Number((precoAncora / fator).toFixed(2));
    const r = (taxaDoDia.get(d) ?? 0) - (config.taxa ? config.taxa / 252 : 0);
    fator *= 1 + r;
  }
  return serie;
}

async function principal() {
  const cot = lerJson(COTAHIST, null);
  if (!cot?.series) {
    console.error('Sem cache/cotahist.json. Rode npm run cotahist antes.');
    process.exit(1);
  }

  const cdi = lerJson(CDI, { d: [], t: [] });
  const taxaDoDia = new Map(cdi.d.map((d, i) => [d, cdi.t[i]]));
  const calendario = [...new Set(Object.values(cot.series).flatMap((s) => s.d))].sort();

  const coletas = lerJson(COLETAS, { cotacoes: {} });

  console.log('');
  console.log('  ETF de renda fixa · cotação da brapi + formato do CDI');
  console.log('');

  let gravados = 0;
  for (const [ticker, config] of Object.entries(PAPEIS)) {
    let hoje = null;
    try { hoje = await cotacaoDeHoje(ticker); } catch (erro) {
      console.error(`  ${ticker}: ${erro.message}`);
      break;
    }

    if (hoje) {
      const dia = hoje.data && calendario.includes(hoje.data) ? hoje.data : calendario[calendario.length - 1];
      (coletas.cotacoes[ticker] ||= {})[dia] = hoje.preco;
    }

    const medidas = coletas.cotacoes[ticker] || {};
    const datasMedidas = Object.keys(medidas).sort();
    if (!datasMedidas.length) { console.log(`  ${ticker.padEnd(7)} sem cotação, pulando`); continue; }

    const ancora = datasMedidas[datasMedidas.length - 1];
    const precoAncora = medidas[ancora];

    // Sem indexador não dá para reconstruir: fica só o que foi medido.
    const serie = config.indexador === 'cdi'
      ? reconstruir(calendario, taxaDoDia, ancora, precoAncora, config)
      : {};

    // A medida sempre manda sobre a reconstrução.
    Object.assign(serie, medidas);

    const datas = Object.keys(serie).sort();
    cot.series[ticker] = { d: datas, c: datas.map((d) => serie[d]) };
    gravados++;

    const tipo = config.indexador === 'cdi' ? `CDI ancorado em ${ancora}` : `${datasMedidas.length} medida(s), sem reconstrução`;
    console.log(`  ${ticker.padEnd(7)} R$ ${String(precoAncora).padStart(7)}  ${String(datas.length).padStart(5)} pregões  ${tipo}`);
  }

  fs.writeFileSync(COLETAS, JSON.stringify(coletas, null, 1));
  fs.writeFileSync(COTAHIST, JSON.stringify(cot));
  console.log('');
  console.log(`  ${gravados} papéis no cotahist.json · coletas em ${path.basename(COLETAS)}`);
  console.log('');
}

principal();
