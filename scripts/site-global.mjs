// Economia global do site (historico/global/, página #/global): indicador antecedente da OCDE, projeções do FMI (WEO),
// curva de futuros do VIX (Cboe) e navios nos estreitos (FMI PortWatch). Cada parte grava o seu arquivo e falha sozinha.
//   npm run site:global      SITE_GLOBAL_SAIDA=<pasta> ensaia; SITE_GLOBAL_SO=cli,fmi,vix,rotas limita
// - OCDE: indicador composto antecedente (CLI), ajustado por amplitude, sdmx.oecd.org, sem chave. Muda uma vez por mês. Com o
//   Accept-Language: * que o fetch do Node manda, o servidor responde 500: o cabeçalho vai escrito.
// - FMI: api.imf.org (a API nova). A antiga, www.imf.org/external/datamapper, responde 403 a robô e não é usada.
// - Cboe: ajuste diário dos futuros. cdn-api.cboe.com (cotações) está bloqueado por Cloudflare e não é usado.
// - PortWatch: o serviço da ArcGIS responde "Invalid URL" na maioria das vezes e volta sozinho (30/11/2026): até 40
//   tentativas, 5 s entre elas, por pedido, e 6 minutos ao todo (SITE_GLOBAL_MIN). Atualiza às terças, com cerca de uma semana de atraso. Falhou, fica o arquivo anterior.
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAISES_CLI, PAISES_FMI, ROTAS, lerCli, lerFmi, lerVix, resumoRota, media7 } from './_global.mjs';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SITE_GLOBAL_SAIDA || path.join(DADOS, 'historico', 'global');
const SO = new Set(String(process.env.SITE_GLOBAL_SO || '').split(',').filter(Boolean));
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const gravar = (k, o) => { fs.mkdirSync(SAIDA, { recursive: true }); const f = path.join(SAIDA, `${k}.json`); fs.writeFileSync(`${f}.tmp`, JSON.stringify({ geradoEm: new Date().toISOString(), ...o })); fs.renameSync(`${f}.tmp`, f); };
async function pedir(url, tentativas = 3) {
  let e;
  for (let k = 0; k < tentativas; k++) { if (k) await pausa(3000); try { const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.text(); } catch (x) { e = x; } }
  throw e;
}
/** Conexão nova a cada pedido: com a do fetch (que fica aberta) todas as tentativas caíam no mesmo servidor quebrado. */
const pedirSolto = (url) => new Promise((ok, falha) => {
  const r = https.get(url, { agent: false, headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 45000 }, (x) => { let t = ''; x.setEncoding('utf8'); x.on('data', (d) => { t += d; }); x.on('end', () => ok(t)); });
  r.on('timeout', () => r.destroy(new Error('tempo'))); r.on('error', falha);
});
const partes = {
  async cli() {
    const j = lerCli(await pedir(`https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,/${PAISES_CLI.map((p) => p[0]).join('+')}.M.LI...AA...H?startPeriod=${new Date().getUTCFullYear() - 10}-01&format=csvfile`));
    const itens = PAISES_CLI.map(([c, n]) => ({ c, n, s: j[c] || [] })).filter((x) => x.s.length > 24);
    if (itens.length < 8) throw new Error(`só ${itens.length} países`);
    gravar('cli', { itens }); return `${itens.length} países, até ${itens[0].s.at(-1)}`;
  },
  async fmi() {
    const j = lerFmi(JSON.parse(await pedir(`https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.RES/WEO/+/${PAISES_FMI.map((p) => p[0]).join('+')}.NGDP_RPCH+PCPIPCH.A?dimensionAtObservation=TIME_PERIOD&detail=full&includeHistory=false`)));
    const a = new Date().getUTCFullYear(); const anos = [a - 1, a, a + 1, a + 2];
    const itens = PAISES_FMI.map(([c, n]) => ({ c, n, pib: anos.map((y) => j[c]?.NGDP_RPCH?.[y] ?? null), ipc: anos.map((y) => j[c]?.PCPIPCH?.[y] ?? null) })).filter((x) => x.pib.some((v) => v !== null));
    if (itens.length < 8) throw new Error(`só ${itens.length} países`);
    // A edição do WEO não vem na resposta: abril e outubro. Quando um número muda, a data da mudança fica guardada.
    let antes = null; try { antes = JSON.parse(fs.readFileSync(path.join(SAIDA, 'fmi.json'), 'utf8')); } catch { /* primeira vez */ }
    const igual = antes && JSON.stringify(antes.itens) === JSON.stringify(itens);
    gravar('fmi', { anos, itens, mudouEm: igual ? antes.mudouEm : new Date().toISOString().slice(0, 10), primeira: igual ? antes.primeira : !antes }); return `${itens.length} países; Brasil ${JSON.stringify(itens.find((x) => x.c === 'BRA'))}`;
  },
  async vix() {
    const curva = async (d) => { for (let k = 0; k < 7; k++) { const dia = new Date(d - k * 864e5).toISOString().slice(0, 10); const c = lerVix(await pedir(`https://www.cboe.com/us/futures/market_statistics/settlement/csv?dt=${dia}`)); await pausa(400); if (c.length >= 5) return { data: dia, c }; } return null; };
    const agora = Date.now(); const hoje = await curva(agora); if (!hoje) throw new Error('sem ajuste nos últimos sete dias');
    const base = Date.parse(`${hoje.data}T00:00:00Z`); const semana = await curva(base - 7 * 864e5); const mes = await curva(base - 30 * 864e5);
    let vista = null; try { const ls = (await pedir('https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv')).trim().split(/\r?\n/); const p = ls.at(-1).split(','); const [m, d, y] = p[0].split('/'); vista = { data: `${y}-${m}-${d}`, v: Number(p[4]) }; } catch { /* sem o à vista, a curva sai assim mesmo */ }
    gravar('vix', { hoje, semana, mes, vista }); return `${hoje.data}: ${hoje.c.length} vencimentos, à vista ${vista?.v}`;
  },
  async rotas() {
    const R = 'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query';
    const limite = Date.now() + Number(process.env.SITE_GLOBAL_MIN || 6) * 60e3; const antes = (() => { try { return JSON.parse(fs.readFileSync(path.join(SAIDA, 'rotas.json'), 'utf8')).itens; } catch { return []; } })();
    const consulta = async (q) => { for (let k = 0; k < 40 && Date.now() < limite; k++) { if (k) await pausa(5000); try { const j = JSON.parse(await pedirSolto(`${R}?${new URLSearchParams({ ...q, f: 'json' })}`)); if (j.features) return j; } catch { /* tenta de novo */ } } throw new Error('PortWatch sem resposta'); };
    const itens = []; const faltou = [];
    // Uma rota por vez, a mais velha primeiro: o que veio fica, mesmo que o serviço caia no meio.
    const idade = new Map(antes.map((x) => [x.id, x.em || ''])); const ordem = [...ROTAS].sort((a, b) => (idade.get(a[0]) || '').localeCompare(idade.get(b[0]) || ''));
    for (const [id, n, sub] of ordem) {
      try {
      const dias = [];
      for (let o = 0; ; o += 1000) {
        const j = await consulta({ where: `portid='${id}' AND year>=2023`, outFields: 'date,n_total,n_tanker', orderByFields: 'ObjectId', resultOffset: o, resultRecordCount: 1000, returnGeometry: false });
        for (const { attributes: a } of j.features) { const d = typeof a.date === 'number' ? new Date(a.date).toISOString().slice(0, 10) : String(a.date).slice(0, 10); if (Number.isFinite(a.n_total)) dias.push([d, a.n_total, a.n_tanker]); }
        if (j.features.length < 1000) break;
      }
      const u = [...new Map(dias.map((x) => [x[0], x])).values()].sort((a, b) => a[0].localeCompare(b[0]));
      if (u.length < 400) throw new Error(`${n}: ${u.length} dias`);
      itens.push({ id, n, sub, em: new Date().toISOString(), ...resumoRota(u), s: media7(u) });
      } catch (e) { const v = antes.find((x) => x.id === id); if (v) itens.push(v); faltou.push(n); }
    }
    if (!itens.length || faltou.length === ROTAS.length) throw new Error('PortWatch sem resposta');
    itens.sort((a, b) => ROTAS.findIndex((r) => r[0] === a.id) - ROTAS.findIndex((r) => r[0] === b.id));
    gravar('rotas', { itens }); return `${faltou.length ? `faltaram ${faltou.join(', ')}; ` : ''}` + itens.map((x) => `${x.n} ${x.ate} ${x.m7?.toFixed(1)} (ano antes ${x.m7ano?.toFixed(1)}, 2023 ${x.m2023?.toFixed(1)})`).join('; ');
  },
};
let falhas = 0;
for (const [k, f] of Object.entries(partes)) { if (SO.size && !SO.has(k)) continue; try { console.log(`${k}: ${await f()}`); } catch (e) { falhas += 1; console.error(`${k}: ${e.message} (fica o arquivo anterior)`); } }
process.exit(falhas ? 3 : 0);
