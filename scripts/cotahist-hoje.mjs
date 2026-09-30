// Acrescenta o pregão de HOJE ao cache/cotahist.json com a cotação ao vivo da B3.
//
//   node scripts/cotahist-hoje.mjs
//
// Por que existe: o COTAHIST do dia só sai por volta das 20h50, e o relatório
// do rebalanceamento é pedido à tarde. Sem o ponto de hoje, a carteira nova
// (comprada ao preço de hoje) seria avaliada pelo fechamento de ontem, e o
// mês fecharia com um resíduo que não existe. O ponto é provisório: a próxima
// rodada do `npm run cotahist` regrava o arquivo inteiro com o fechamento
// oficial, e é ela que vale.
//
// Usa o último negócio de cotacao.b3.com.br, a mesma fonte do
// `rebalancear.mjs --agora`. Papel sem negócio hoje fica sem o ponto, e a
// carteira o avalia pelo fechamento anterior, como já fazia.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARQUIVO = path.join(RAIZ, 'cache', 'cotahist.json');

const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const base = JSON.parse(fs.readFileSync(ARQUIVO, 'utf8'));
const tickers = Object.keys(base.series);

async function cotacao(ticker) {
  try {
    const r = await fetch(`https://cotacao.b3.com.br/mds/api/v1/instrumentQuotation/${encodeURIComponent(ticker)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) prisma-gtf/0.1', Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) return null;
    const d = await r.json();
    const q = d?.Trad?.[0]?.scty?.SctyQtn;
    if (!Number.isFinite(q?.curPrc) || !String(d?.Msg?.dtTm || '').startsWith(hoje)) return null;
    return { preco: q.curPrc, variacao: q.prcFlcn };
  } catch { return null; }
}

let acrescentados = 0;
let semNegocio = [];
for (const t of tickers) {
  const s = base.series[t];
  const ultimoDia = s.d[s.d.length - 1];
  if (ultimoDia >= hoje) { s.d.pop(); s.c.pop(); } // ponto provisório de uma rodada anterior
  const q = await cotacao(t);
  const anterior = s.c[s.c.length - 1];
  // Preço idêntico ao de ontem com variação declarada é papel que não negociou hoje.
  if (!q || (Math.abs(q.preco - anterior) < 1e-9 && Math.abs(q.variacao || 0) > 0.001)) { semNegocio.push(t); continue; }
  s.d.push(hoje);
  s.c.push(q.preco);
  acrescentados++;
}

base.provisorio = { dia: hoje, geradoEm: new Date().toISOString(), fonte: 'cotacao.b3.com.br, último negócio' };
fs.writeFileSync(ARQUIVO, JSON.stringify(base));
console.log(`\n  ${acrescentados} papéis com o pregão de ${hoje} (provisório, último negócio da B3)`);
if (semNegocio.length) console.log(`  sem negócio hoje: ${semNegocio.join(', ')}`);
console.log('');
