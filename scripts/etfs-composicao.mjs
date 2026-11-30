// Composição dos ETFs americanos do site (research/composicao.js), refeita uma vez por semana para cada ETF.
//
//   npm run etfs:composicao                 grava historico/etfs/composicao/<TICKER>.json
//   ETFS_COMPOSICAO_SAIDA=<pasta>           ensaio; ETFS_COMPOSICAO_SO=QQQ,EWZ limita; ETFS_COMPOSICAO_FORCAR=1 refaz já
//   PRISMA_RAIZ_DADOS=<pasta>               lê historico/ de outra cópia do projeto
//
// Ideia tirada do OpenBB (github.com/OpenBB-finance/OpenBB, Apache License 2.0,
// openbb_platform/providers/nasdaq/openbb_nasdaq/models/etf_holdings.py), sem código copiado: a fonte de lá
// (api.nasdaq.com/api/company/<T>/holdings) voltou com as linhas nulas em 30/11/2026 para QQQ, SPY e IVV. Aqui vale o
// quoteSummary do Yahoo (topHoldings), que pede crumb e só passa pelo buscador do macOS (scripts/_yahoo-apple.mjs).
// O Yahoo dá as dez maiores posições, os onze setores e as classes de ativo. NÃO dá países nem a data da carteira: a
// página carimba a data da consulta. Pasta nova de propósito: fora.json e eua/ são lidos pela página que está no ar.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pedirPeloMacOS } from './_yahoo-apple.mjs';
import { composicaoDoYahoo } from './_composicao-etf.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.ETFS_COMPOSICAO_SAIDA ? path.resolve(process.env.ETFS_COMPOSICAO_SAIDA) : path.join(DADOS, 'historico', 'etfs', 'composicao');
const SO = new Set(String(process.env.ETFS_COMPOSICAO_SO || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean));
const lerJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const fora = lerJson(path.join(DADOS, 'historico', 'etfs', 'fora.json'));
if (!fora?.etfs?.length) { console.error('sem historico/etfs/fora.json'); process.exit(1); }
const ligados = (fora.bdrs || []).map((b) => b.us).filter(Boolean);
let alvos = [...new Set([...fora.etfs.map((e) => e.t), ...ligados])].filter((t) => /^[A-Z.-]{1,6}$/.test(t) && (!SO.size || SO.has(t)));
fs.mkdirSync(SAIDA, { recursive: true });
const velho = (t) => { const j = lerJson(path.join(SAIDA, `${t}.json`)); return !j?.em || Date.now() - Date.parse(j.em) > 6 * 864e5; };
if (process.env.ETFS_COMPOSICAO_FORCAR !== '1') alvos = alvos.filter(velho);
if (!alvos.length) { console.log('composição dos ETFs: todas com menos de 6 dias'); process.exit(0); }
const r = pedirPeloMacOS(alvos.map((t) => ({ nome: t, url: `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(t)}?modules=topHoldings&crumb={crumb}` })), { pausaMs: 400 });
let ok = 0; const vazios = []; const falhas = [];
for (const t of alvos) {
  const x = r.get(t);
  let j = null; try { j = x?.status === 200 ? JSON.parse(x.corpo) : null; } catch { j = null; }
  if (!j) { falhas.push(`${t} (${x?.status ?? 0})`); continue; }
  const c = composicaoDoYahoo(j);
  if (!c) vazios.push(t);
  const arq = path.join(SAIDA, `${t}.json`);
  // Sem composição também grava (vazio: true): a semana seguinte tenta de novo, e a página não mostra o cartão.
  fs.writeFileSync(`${arq}.tmp`, JSON.stringify({ t, em: new Date().toISOString(), fonte: 'Yahoo Finance', ...(c || { vazio: true }) }));
  fs.renameSync(`${arq}.tmp`, arq);
  ok += c ? 1 : 0;
}
console.log(`composição dos ETFs: ${ok} de ${alvos.length}${vazios.length ? `; sem composição no Yahoo: ${vazios.join(', ')}` : ''}${falhas.length ? `; falharam: ${falhas.join(', ')}` : ''}`);
if (falhas.length > alvos.length / 2) process.exit(1);
