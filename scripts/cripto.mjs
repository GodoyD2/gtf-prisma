// Cotação diária do bitcoin em reais, para carteira com cripto direto (fora da B3).
// Grava cache/cripto.json.
//
//   npm run cripto
//
// Fonte: API pública do Mercado Bitcoin (candles diários BTC-BRL, sem cadastro).
// Binance e Coinbase cotam em dólar ou bloqueiam IP de datacenter; o MB cota em
// real, que é a moeda da carteira, e dispensa conversão de câmbio.
//
// Só entram dias úteis: o resto do Prisma anda no calendário da B3, e um ponto de
// sábado viraria um dia a mais na série da carteira. O fechamento de sexta vale
// até segunda, como qualquer ativo.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'cache', 'cripto.json');
const MOEDAS = { BTC: 'BTC-BRL' };
const INICIO = Date.UTC(2020, 0, 1) / 1000;

async function candles(simbolo, de, ate) {
  const url = `https://api.mercadobitcoin.net/api/v4/candles?symbol=${simbolo}&resolution=1d&from=${de}&to=${ate}`;
  const r = await fetch(url, { headers: { 'User-Agent': 'prisma-gtf/0.1' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`Mercado Bitcoin HTTP ${r.status}`);
  const j = await r.json();
  return (j.t || []).map((t, i) => [new Date(t * 1000).toISOString().slice(0, 10), Number(j.c[i])]);
}

async function principal() {
  const agora = Math.floor(Date.now() / 1000);
  const hoje = new Date().toISOString().slice(0, 10);
  const series = {};
  for (const [ticker, simbolo] of Object.entries(MOEDAS)) {
    const pontos = new Map();
    // Janelas de 300 dias: a API limita a quantidade de candles por pedido.
    for (let de = INICIO; de < agora; de += 300 * 86400) {
      for (const [d, c] of await candles(simbolo, de, Math.min(agora, de + 300 * 86400))) {
        const dia = new Date(`${d}T12:00:00Z`).getUTCDay();
        // O candle de hoje ainda está aberto: não é fechamento.
        if (dia !== 0 && dia !== 6 && c > 0 && d < hoje) pontos.set(d, c);
      }
    }
    const d = [...pontos.keys()].sort();
    series[ticker] = { d, c: d.map((x) => pontos.get(x)) };
    console.log(`  ${ticker}: ${d.length} dias, ${d[0]} a ${d.at(-1)}, último R$ ${series[ticker].c.at(-1)}`);
  }
  if (!series.BTC?.d?.length) throw new Error('nenhum candle recebido');
  fs.writeFileSync(`${SAIDA}.tmp`, JSON.stringify({ geradoEm: new Date().toISOString(), fonte: 'Mercado Bitcoin · candles diários em BRL', series }));
  fs.renameSync(`${SAIDA}.tmp`, SAIDA);
}

principal().catch((e) => { console.error('\n  Falhou:', e.message, '\n'); process.exit(1); });
