// Ações vendidas a descoberto nos EUA (short interest), seção da página do BDR: historico/vendidos-eua/<TICKER>.json.
//   npm run vendidos:eua      VENDIDOS_SAIDA=<pasta> ensaia; PRISMA_RAIZ_DADOS=<pasta> usa outra cópia
// Fonte: FINRA, consolidatedShortInterest (api.finra.org, sem chave), quinzenal, todas as bolsas. A da Nasdaq
// (quote/<T>/short-interest), que o OpenBB usa, só tem as ações listadas na Nasdaq: JPM, TSM e NU voltam vazias. A FINRA
// publica por volta de oito dias úteis depois da data. Três anos em lotes de 40 papéis; papel sem linha sai sem arquivo.
// Quantidade de ações da companhia: a de cache/bdrs-sec.json (todas as classes; em ADR quando é ADR). Não há free float.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serieDeVendidos, diasParaCobrir } from './_posicoes.mjs';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.VENDIDOS_SAIDA || path.join(DADOS, 'historico', 'vendidos-eua');
const ler = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const bdrs = ler(path.join(DADOS, 'cache', 'bdrs-sec.json'))?.bdrs;
const splits = ler(path.join(DADOS, 'cache', 'sec', 'yahoo-splits.json')) || {};
if (!bdrs) { console.error('sem cache/bdrs-sec.json'); process.exit(1); }
const porUs = new Map(); for (const b of Object.values(bdrs)) if (b.tickerEua && !porUs.has(b.tickerEua)) porUs.set(b.tickerEua, b);
// A FINRA escreve a classe colada: BRK-B é BRKB.
const simbolo = (t) => t.replace(/[-.]/g, '');
const us = [...porUs.keys()]; const desde = new Date(Date.now() - 3 * 366 * 864e5).toISOString().slice(0, 10);
const linhas = new Map(); let falhas = 0;
for (let i = 0; i < us.length; i += 40) {
  const lote = us.slice(i, i + 40);
  for (let offset = 0; ; offset += 5000) {
    try {
      const r = await fetch('https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, signal: AbortSignal.timeout(90000),
        body: JSON.stringify({ limit: 5000, offset, fields: ['symbolCode', 'settlementDate', 'currentShortPositionQuantity', 'averageDailyVolumeQuantity'], domainFilters: [{ fieldName: 'symbolCode', values: lote.map(simbolo) }], compareFilters: [{ compareType: 'GREATER', fieldName: 'settlementDate', fieldValue: desde }] }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = r.status === 204 ? [] : await r.json();
      for (const x of j) (linhas.get(x.symbolCode) || linhas.set(x.symbolCode, []).get(x.symbolCode)).push(x);
      if (j.length < 5000) break;
    } catch (e) { falhas += 1; console.error(`lote ${lote[0]}: ${e.message}`); break; }
  }
}
if (!linhas.size) process.exit(1);
fs.mkdirSync(SAIDA, { recursive: true });
let n = 0; const sem = []; let ultima = '';
for (const t of us) {
  const s = serieDeVendidos(linhas.get(simbolo(t)) || [], splits[t]?.splits || []);
  if (s.length < 2 || Date.now() - Date.parse(s.at(-1)[0]) > 75 * 864e5) { sem.push(t); continue; }
  const [d, q, v] = s.at(-1); const b = porUs.get(t); const acoes = b.acoes?.valor; const emAdr = /ADR/.test(b.acoes?.fonte || '');
  // Companhia que só entrega o 20-F conta ações comuns, e a FINRA conta ADRs (a Ternium dava 0,02%): sem fatia, salvo em ADR.
  // Contagem com as classes somadas (Alphabet, Berkshire) também: a posição vendida é de uma classe só.
  const pct = acoes > 0 && (emAdr || (!b.soAnual && /^capa do relatório/.test(b.acoes.fonte))) ? q / acoes : null;
  const arq = path.join(SAIDA, `${t}.json`);
  fs.writeFileSync(`${arq}.tmp`, JSON.stringify({ t, em: new Date().toISOString(), data: d, vendido: q, volume: v, dias: diasParaCobrir(q, v), pct: pct > 0 && pct < 0.8 ? pct : null, adr: emAdr, s }));
  fs.renameSync(`${arq}.tmp`, arq); n += 1; if (d > ultima) ultima = d;
}
console.log(`vendidos nos EUA: ${n} de ${us.length}, última posição de ${ultima}${sem.length ? `; sem: ${sem.join(', ')}` : ''}`);
process.exit(falhas ? 3 : 0);
