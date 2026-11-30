// Posições em futuros (COT, Commitments of Traders) da CFTC, página #/posicoes do site. API pública Socrata, sem chave:
// relatório legado, só futuros (6dca-aqww). Dez anos por semana, refeitos toda noite (uma consulta por contrato, ~15 s).
//   npm run site:cot      SITE_COT_SAIDA=<pasta> ensaia; PRISMA_RAIZ_DADOS=<pasta> grava noutra cópia
// A posição é a da TERÇA e sai na sexta às 16h30 de Brasília (com feriado americano, na segunda ou depois). Os números vêm
// como texto. Contrato que falha fica com o arquivo anterior.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTRATOS, linhaCot, resumoCot } from './_posicoes.mjs';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SITE_COT_SAIDA || path.join(DADOS, 'historico', 'posicoes');
const gravar = (f, o) => { fs.writeFileSync(`${f}.tmp`, JSON.stringify(o)); fs.renameSync(`${f}.tmp`, f); };
fs.mkdirSync(SAIDA, { recursive: true });
const desde = `${new Date().getUTCFullYear() - 10}-01-01`;
let antes = {}; try { antes = JSON.parse(fs.readFileSync(path.join(SAIDA, 'lista.json'), 'utf8')); } catch { /* primeira vez */ }
const itens = []; const falhas = [];
for (const k of CONTRATOS) {
  try {
    const q = new URLSearchParams({ $select: 'report_date_as_yyyy_mm_dd,market_and_exchange_names,open_interest_all,noncomm_positions_long_all,noncomm_positions_short_all', $where: `cftc_contract_market_code='${k.c}' AND report_date_as_yyyy_mm_dd>='${desde}'`, $order: 'report_date_as_yyyy_mm_dd', $limit: '2000' });
    const r = await fetch(`https://publicreporting.cftc.gov/resource/6dca-aqww.json?${q}`, { signal: AbortSignal.timeout(40000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const linhas = (await r.json()).map(linhaCot).filter(Boolean);
    if (linhas.length < 60) throw new Error(`só ${linhas.length} semanas`);
    gravar(path.join(SAIDA, `${k.id}.json`), { id: k.id, l: linhas });
    itens.push({ ...k, ...resumoCot(linhas) });
  } catch (e) { falhas.push(`${k.id} (${e.message})`); const v = (antes.itens || []).find((x) => x.id === k.id); if (v) itens.push(v); }
}
if (!itens.length) { console.error(`COT: nada veio: ${falhas.join(', ')}`); process.exit(1); }
gravar(path.join(SAIDA, 'lista.json'), { geradoEm: new Date().toISOString(), itens });
console.log(itens.map((x) => `${x.n} ${x.data} líquido ${x.liq} (${(x.fatia * 100).toFixed(1)}% do aberto, percentil ${x.perc === null ? '-' : Math.round(x.perc * 100)})`).join('\n'));
if (falhas.length) { console.log(`falharam: ${falhas.join(', ')}`); process.exit(3); }
