// Derivativos de bitcoin e ether do site (historico/cripto-derivativos/<MOEDA>.json), pela API pública da Deribit, sem
// chave: DVOL diário desde 2021, funding do perpétuo por dia e a foto da curva de futuros e das opções.
//   npm run cripto:derivativos     CRIPTO_DERIV_SAIDA=<pasta> ensaia; PRISMA_RAIZ_DADOS=<pasta> grava noutra cópia
// A conta da foto é a do research/deribit.js, a mesma que o navegador usa. Só dia fechado (UTC) no DVOL e no funding. O
// histórico guardado é completado, não refeito: o funding vem de 30 em 30 dias (a API dá 744 horas por pedido) e a
// primeira rodada busca 180 dias. Moeda que falha fica com o arquivo anterior.
// Ideia do provedor deribit do OpenBB (Apache License 2.0), sem código copiado.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../research/deribit.js';
const { MOEDAS, API, resumo, fundingPorDia } = globalThis.PrismaDeribit;
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.CRIPTO_DERIV_SAIDA || path.join(DADOS, 'historico', 'cripto-derivativos');
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
async function pedir(m, q) {
  let erro;
  for (let k = 0; k < 3; k++) {
    if (k) await pausa(3000);
    try {
      const r = await fetch(`${API}/${m}?${new URLSearchParams(q)}`, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) });
      const j = await r.json(); if (!r.ok || j.error) throw new Error(`HTTP ${r.status} ${j.error?.message || ''}`);
      await pausa(250); return j.result;
    } catch (e) { erro = e; }
  }
  throw new Error(`${m}: ${erro.message}`);
}
fs.mkdirSync(SAIDA, { recursive: true });
let falhas = 0;
for (const s of MOEDAS) {
  try {
    const arq = path.join(SAIDA, `${s}.json`);
    let antes = {}; try { antes = JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { /* primeira vez */ }
    const hoje = new Date().toISOString().slice(0, 10); const agora = Date.now();
    const dv = new Map(antes.dvol || []);
    let fim = agora; const ini = dv.size ? Date.parse([...dv.keys()].sort().at(-1)) - 10 * 864e5 : Date.UTC(2021, 2, 24);
    for (let k = 0; k < 12; k++) {
      const r = await pedir('get_volatility_index_data', { currency: s, start_timestamp: ini, end_timestamp: fim, resolution: '1D' });
      for (const [t, , , , c] of r.data) { const d = new Date(t).toISOString().slice(0, 10); if (d < hoje && c > 0) dv.set(d, c); }
      if (!r.continuation || r.continuation <= ini) break; fim = r.continuation;
    }
    const fu = new Map(antes.funding || []);
    const iniF = fu.size ? Date.parse([...fu.keys()].sort().at(-1)) - 2 * 864e5 : agora - 180 * 864e5;
    const horas = [];
    for (let t = iniF; t < agora; t += 30 * 864e5) horas.push(...(await pedir('get_funding_rate_history', { instrument_name: `${s}-PERPETUAL`, start_timestamp: t, end_timestamp: Math.min(t + 30 * 864e5 - 1, agora) })).map((x) => [x.timestamp, x.interest_1h]));
    for (const [d, v] of fundingPorDia(horas)) if (d < hoje && d > new Date(iniF).toISOString().slice(0, 10)) fu.set(d, v);
    const [f, o, i] = [await pedir('get_book_summary_by_currency', { currency: s, kind: 'future' }), await pedir('get_book_summary_by_currency', { currency: s, kind: 'option' }), await pedir('get_index_price', { index_name: `${s.toLowerCase()}_usd` })];
    const foto = resumo(f, o, i.index_price, Date.now());
    if (!foto?.curva?.length) throw new Error('foto sem curva');
    const ord = (m) => [...m].sort((a, b) => a[0].localeCompare(b[0]));
    fs.writeFileSync(`${arq}.tmp`, JSON.stringify({ geradoEm: new Date().toISOString(), moeda: s, dvol: ord(dv), funding: ord(fu), foto })); fs.renameSync(`${arq}.tmp`, arq);
    console.log(`${s}: DVOL ${dv.size} dias desde ${ord(dv)[0][0]}, último ${ord(dv).at(-1)}; funding ${fu.size} dias; ${foto.curva.length} futuros; opções ${foto.opcoes?.calls} calls e ${foto.opcoes?.puts} puts, principal ${foto.opcoes?.principal.d}, dor ${foto.opcoes?.principal.dor}`);
  } catch (e) { falhas += 1; console.error(`${s}: ${e.message} (fica o arquivo anterior)`); }
}
process.exit(falhas ? 3 : 0);
