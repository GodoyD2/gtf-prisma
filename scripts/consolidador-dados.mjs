// Meu Prisma (research/meu-prisma.js): o que a carteira de quem visita precisa para os papéis FORA das 254
// ações, units e BDRs do pacote do site, que o dados.js não traz: FIIs, Fiagros, ETFs e as ações menos
// líquidas que têm histórico de preço em historico/precos/.
//
//   node scripts/consolidador-dados.mjs            grava historico/consolidador.json
//   node scripts/consolidador-dados.mjs --relatorio só a cobertura, sem gravar
//
// Pedido do dono, 16/11/2026: "corrija essas coisas pra ficar completo" (FIIs e ETFs no Meu Prisma).
//
// Fontes, uma por pedaço, e nenhuma conta da B3 em massa (ela corta o IP depois de algumas centenas):
// - Preço: historico/precos/<TICKER>.json, já publicado e ajustado por evento (historico-precos.mjs).
// - Evento (desdobramento, grupamento, bonificação): o MESMO que ajustou essa série, lido do próprio
//   cache dela (cache/historico-precos.json: `b` bruto e `c` ajustado; o fator é a razão c/b). Assim a
//   compra antiga e o provento nominal vão para a escala exata da série publicada.
// - Tipo e nome: o COTAHIST do ano (código BDI 12 é FII; no 14, o nome separa Fiagro, FI-Infra e ETF).
// - Proventos: FII e Fiagro pela página de rendimentos do Fundamentus (histórico inteiro, valor nominal da
//   época, levado à escala de hoje pelo fator da série); ação pela ficha (`valorAjustado`), como no site.
//   O Fundamentus arredonda em duas casas (MXRF11 de out/2026: 0,10 onde a B3 diz 0,095), então os 12
//   meses que a B3 publica (`GetListedSupplementFunds`, só a cota: ISIN `BR<código>CTF`, sem os recibos de
//   subscrição) trocam o valor dele e acrescentam o anúncio que ele ainda não tem. Poucos por rodada
//   (CONSOLIDADOR_B3_MAX, 40), dois segundos entre um e outro, guardados 7 dias, e a primeira falha para as
//   consultas da rodada: B3 que não respondeu deixa o valor do Fundamentus, nunca apaga rendimento.
// O que fica de fora, e por quê, vai no arquivo (`fora`) para a tela dizer: FI-Infra (o Fundamentus não
// tem os rendimentos e a B3 só dá 12 meses), BDR fora dos 67 do site (sem proventos com histórico) e
// ação sem ficha. Preço sem provento ao lado de índice com provento é a conta errada que o site já corrigiu.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// CONSOLIDADOR_SAIDA grava em outro arquivo, para ensaiar sem tocar no que o deploy da noite leva.
const SAIDA = process.env.CONSOLIDADOR_SAIDA ? path.resolve(process.env.CONSOLIDADOR_SAIDA) : path.join(RAIZ, 'historico', 'consolidador.json');
const CACHE_TIPOS = path.join(RAIZ, 'cache', 'consolidador-tipos.json');
const CACHE_FII = path.join(RAIZ, 'cache', 'consolidador-fundamentus.json');
const CACHE_B3 = path.join(RAIZ, 'cache', 'consolidador-b3.json');
const SO_RELATORIO = process.argv.includes('--relatorio');
const DIAS_CACHE = 6;
const DIAS_CACHE_B3 = 7;
const MAX_CONSULTAS = Number(process.env.CONSOLIDADOR_MAX || 400);
const MAX_B3 = Number(process.env.CONSOLIDADOR_B3_MAX ?? 40);
const UA = 'Mozilla/5.0 (Macintosh) trading-floor/0.1';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const rd = (x, c) => (fin(x) ? Number(x.toFixed(c)) : null);
const lerJson = (f, padrao) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return padrao; } };
const hojeIso = new Date().toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ o que o site já cobre
function lerPacote() {
  const s = fs.readFileSync(path.join(RAIZ, 'research', 'dados.js'), 'utf8');
  return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
}
const pacote = lerPacote();
const doSite = new Set(Object.keys(pacote.empresas));
const desde = pacote.datas[0];

// ------------------------------------------------------------------ preço e fator de evento
const hist = lerJson(path.join(RAIZ, 'cache', 'historico-precos.json'), null);
if (!hist?.series || !hist?.datas) { console.error('  falta cache/historico-precos.json (rode historico:precos)'); process.exit(1); }
const publicos = fs.readdirSync(path.join(RAIZ, 'historico', 'precos')).map((f) => f.replace(/\.json$/, '')).filter((t) => /^[A-Z0-9]{4,6}$/.test(t));
const fora = publicos.filter((t) => !doSite.has(t));

/** Razão ajustado/bruto por data (o fator acumulado de evento) do papel, na janela do site. */
function razoes(t) {
  const s = hist.series[t];
  if (!s?.b || !s?.c) return null;
  const out = [];
  for (let k = 0; k < s.c.length; k++) {
    const d = hist.datas[s.i + k];
    if (!d || d < desde) continue;
    const b = s.b[k]; const c = s.c[k];
    if (fin(b) && b > 0 && fin(c) && c > 0) out.push([d, c / b]);
  }
  return out.length ? out : null;
}
/** Eventos da janela no formato do site ([data-limite, fator]): onde a razão muda mais que 0,5%. */
function eventos(rz) {
  const ev = [];
  for (let k = 0; k + 1 < rz.length; k++) {
    const f = rz[k][1] / rz[k + 1][1];
    if (Math.abs(f - 1) > 0.005) ev.push([rz[k][0], rd(f, 8)]);
  }
  return ev;
}
/** Fator para levar um valor nominal da data `d` à escala de hoje: razão em d sobre a razão de hoje. */
function escalaEm(rz, d) {
  if (!rz) return 1;
  const ult = rz[rz.length - 1][1];
  let r = rz[0][1];
  for (const [dd, x] of rz) { if (dd <= d) r = x; else break; }
  return r / ult;
}

// ------------------------------------------------------------------ tipo e nome pelo COTAHIST do ano
async function tiposDoCotahist(faltam) {
  const ano = new Date().getFullYear();
  const achados = {};
  for (const a of [ano, ano - 1]) {
    const zip = path.join(RAIZ, 'cache', `COTAHIST_A${a}.ZIP`);
    if (!fs.existsSync(zip) || !faltam.size) continue;
    const proc = spawn('unzip', ['-p', zip]);
    const rl = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
    for await (const linha of rl) {
      if (!linha.startsWith('01') || linha.slice(24, 27) !== '010') continue;
      const t = linha.slice(12, 24).trim();
      if (!faltam.has(t)) continue;
      achados[t] = { bdi: linha.slice(10, 12), nome: linha.slice(27, 39).trim(), especi: linha.slice(39, 49).trim(), ano: a };
    }
    for (const t of Object.keys(achados)) faltam.delete(t);
  }
  return achados;
}
function tipoDe(t, x) {
  if (/3[1-9]$/.test(t)) return 'bdr';
  if (!x) return null;
  if (x.bdi === '12') return 'fii';
  if (x.bdi === '14') {
    if (/FIAGRO/.test(x.nome)) return 'fiagro';
    if (/INFR|FIC IE|FI IE/.test(x.nome)) return 'fiinfra';
    return 'etf';
  }
  if (/^UNT/.test(x.especi)) return 'unit';
  return 'acao';
}

// ------------------------------------------------------------------ rendimentos de FII e Fiagro
const paraData = (s) => { const m = String(s).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const paraNumero = (s) => { const n = Number(String(s).trim().replace(/\./g, '').replace(',', '.')); return fin(n) ? n : null; };
async function rendimentosFundamentus(t) {
  const r = await fetch(`https://www.fundamentus.com.br/fii_proventos.php?papel=${t}&tipo=2`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) return null;
  const html = new TextDecoder('iso-8859-1').decode(await r.arrayBuffer());
  const linhas = [...html.matchAll(/<tr[^>]*>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>/g)]
    .map((m) => [paraData(m[1]), String(m[2]).trim(), paraData(m[3]), paraNumero(m[4])])
    .filter(([dc, , , v]) => dc && fin(v) && v > 0);
  return linhas;
}
/**
 * Os 12 meses de rendimento que a B3 publica para o fundo, no mesmo formato das linhas do Fundamentus.
 * Só a cota (ISIN BR<código>CTF): a resposta traz junto o que foi pago aos recibos de subscrição, com outro
 * ISIN e outro valor (MXRF11 em jul/2026: 0,10 na cota, 0,06 e 0,02 em dois recibos). Fundo que a B3 não
 * conhece volta null; falha de rede ou resposta que não é JSON (o corte de IP) sobe como erro.
 */
async function rendimentosB3(t) {
  const codigo = t.slice(0, 4);
  const pedido = Buffer.from(JSON.stringify({ cnpj: '0', identifierFund: codigo, typeFund: 7 })).toString('base64');
  const r = await fetch(`https://sistemaswebb3-listados.b3.com.br/fundsProxy/fundsCall/GetListedSupplementFunds/${pedido}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = await r.json();
  if (!d || typeof d !== 'object') throw new Error('resposta vazia');
  if (!d.code) return null;
  const cota = new RegExp(`^BR${codigo}CTF`);
  return (Array.isArray(d.cashDividends) ? d.cashDividends : [])
    .filter((x) => cota.test(x.isinCode || x.assetIssued || ''))
    .map((x) => [paraData(x.lastDatePrior), /AMORT/i.test(x.label || '') ? 'Amortização' : 'Rendimento', paraData(x.paymentDate), paraNumero(x.rate)])
    .filter(([dc, , , v]) => dc && fin(v) && v > 0);
}
/**
 * Junta as duas fontes: data-com e tipo (rendimento ou amortização) que a B3 publica valem pela B3, com o
 * valor dela, e o resto fica como o Fundamentus deu. Devolve também o que mudou, para o log.
 */
function combinarComB3(linhasF, linhasB3) {
  const chave = ([dc, tp]) => `${dc}|${/amort/i.test(tp) ? 'a' : 'r'}`;
  const soma = (ls) => ls.reduce((s, l) => s + l[3], 0);
  const agrupar = (ls) => { const m = new Map(); for (const l of ls) { const k = chave(l); if (!m.has(k)) m.set(k, []); m.get(k).push(l); } return m; };
  const daB3 = agrupar(linhasB3);
  const doF = agrupar(linhasF);
  const out = linhasF.filter((l) => !daB3.has(chave(l)));
  let trocadas = 0; let novas = 0; const divergentes = [];
  for (const [k, ls] of daB3) {
    out.push(...ls);
    const f = doF.get(k);
    if (!f) { novas++; continue; }
    const dif = soma(ls) - soma(f);
    if (Math.abs(dif) > 1e-9) trocadas++;
    // Mais que o arredondamento de duas casas não é o mesmo número: vale a B3, e o caso vai para o log.
    if (Math.abs(dif) > 0.0051) divergentes.push(`${k.slice(0, 10)} ${rd(soma(f), 4)}→${rd(soma(ls), 6)}`);
  }
  return { linhas: out.sort((a, b) => a[0].localeCompare(b[0])), trocadas, novas, divergentes };
}

// ------------------------------------------------------------------ proventos de ação pela ficha
const fichas = lerJson(path.join(RAIZ, 'cache', 'fichas.json'), {});
const fichasPorTicker = new Map();
for (const f of Object.values(fichas.fichas || fichas)) for (const p of f?.proventos || []) { if (!fichasPorTicker.has(p.ticker)) fichasPorTicker.set(p.ticker, []); fichasPorTicker.get(p.ticker).push(p); }
const NATUREZA_FICHA = { DIVIDENDO: 'dividendo', JCP: 'jcp', 'REST CAP DIN': 'restituicao' };

// ------------------------------------------------------------------ montagem
async function principal() {
  const tipos = lerJson(CACHE_TIPOS, {});
  const faltam = new Set(fora.filter((t) => !tipos[t] && !/3[1-9]$/.test(t)));
  if (faltam.size) Object.assign(tipos, await tiposDoCotahist(faltam));
  if (!SO_RELATORIO) fs.writeFileSync(CACHE_TIPOS, JSON.stringify(tipos));

  const cacheFii = lerJson(CACHE_FII, {});
  const cacheB3 = lerJson(CACHE_B3, {});
  let consultas = 0;
  const b3 = { consultas: 0, parou: null, fundos: 0, trocadas: 0, novas: 0, divergentes: [] };
  const papeis = {};
  const motivo = {};
  const relatorio = { porTipo: {}, saltos: [] };
  for (const t of fora) {
    const x = tipos[t];
    const tipo = tipoDe(t, x);
    relatorio.porTipo[tipo || 'desconhecido'] = (relatorio.porTipo[tipo || 'desconhecido'] || 0) + 1;
    if (!tipo) { motivo[t] = 'sem negócio no COTAHIST dos dois últimos anos'; continue; }
    if (tipo === 'bdr') { motivo[t] = 'BDR fora dos cobertos pelo site, sem proventos com histórico'; continue; }
    if (tipo === 'fiinfra') { motivo[t] = 'FI-Infra: sem o histórico de rendimentos (a B3 só dá 12 meses)'; continue; }
    const rz = razoes(t);
    if (!rz) { motivo[t] = 'sem preço na janela do site'; continue; }
    // Salto de preço de mais de 40% num pregão, na série já ajustada, é evento que faltou: a série não serve.
    const s = hist.series[t];
    let salto = null;
    for (let k = 1; k < s.c.length; k++) {
      const d = hist.datas[s.i + k];
      if (!d || d < desde) continue;
      const a = s.c[k - 1]; const b = s.c[k];
      if (fin(a) && a > 0 && fin(b) && Math.abs(b / a - 1) > 0.4) { salto = `${d} ${rd((b / a - 1) * 100, 0)}%`; break; }
    }
    if (salto) { relatorio.saltos.push(`${t} ${salto}`); motivo[t] = 'salto de preço sem evento conhecido'; continue; }

    let pv = [];
    if (tipo === 'fii' || tipo === 'fiagro') {
      let c = cacheFii[t];
      if ((!c || diasEntre(c.em, hojeIso) >= DIAS_CACHE) && consultas < MAX_CONSULTAS && !SO_RELATORIO) {
        consultas++;
        try { const l = await rendimentosFundamentus(t); if (l) c = cacheFii[t] = { em: hojeIso, linhas: l }; } catch { /* fica o anterior */ }
        await espera(300);
      }
      if (!c) { motivo[t] = 'rendimentos ainda não buscados'; continue; }
      let e = cacheB3[t];
      if ((!e || diasEntre(e.em, hojeIso) >= DIAS_CACHE_B3) && !b3.parou && b3.consultas < MAX_B3 && !SO_RELATORIO) {
        if (b3.consultas) await espera(2000);
        b3.consultas++;
        try { e = cacheB3[t] = { em: hojeIso, linhas: await rendimentosB3(t) }; } catch (err) { b3.parou = `${t}: ${err.message}`; }
      }
      let linhas = c.linhas;
      if (e?.linhas?.length) {
        const j = combinarComB3(c.linhas, e.linhas);
        linhas = j.linhas;
        b3.fundos++; b3.trocadas += j.trocadas; b3.novas += j.novas;
        for (const d of j.divergentes) b3.divergentes.push(`${t} ${d}`);
      }
      pv = linhas.filter(([dc]) => dc >= desde).map(([dc, tp, pag, v]) => [dc, rd(v * escalaEm(rz, dc), 6), pag || null, /amort/i.test(tp) ? 'restituicao' : 'rendimento']);
      // FII que não pagou nada em três anos é fonte que falhou, não fundo sem rendimento: fica de fora.
      if (!pv.length) { motivo[t] = 'sem rendimentos na fonte'; continue; }
    } else if (tipo === 'acao' || tipo === 'unit') {
      const l = fichasPorTicker.get(t);
      if (!l) { motivo[t] = 'ação sem ficha de proventos'; continue; }
      pv = l.filter((p) => p.dataCom >= desde && NATUREZA_FICHA[p.tipo]).map((p) => [p.dataCom, rd(p.valorAjustado ?? p.valor, 6), p.pagamento || null, NATUREZA_FICHA[p.tipo]]).filter((p) => fin(p[1]) && p[1] > 0);
    }
    // ETF: o preço já leva o que o fundo reinveste; os poucos que distribuem ficam marcados para a tela.
    papeis[t] = { n: x?.nome || t, tipo, pv: pv.sort((a, b) => a[0].localeCompare(b[0])), ev: eventos(rz) };
  }
  if (!SO_RELATORIO) { fs.writeFileSync(CACHE_FII, JSON.stringify(cacheFii)); fs.writeFileSync(CACHE_B3, JSON.stringify(cacheB3)); }

  const tipoConta = {};
  for (const p of Object.values(papeis)) tipoConta[p.tipo] = (tipoConta[p.tipo] || 0) + 1;
  console.log(`\n  fora do site com preço: ${fora.length} · entram ${Object.keys(papeis).length} (${Object.entries(tipoConta).map(([k, v]) => `${v} ${k}`).join(', ')}) · ficam de fora ${Object.keys(motivo).length}`);
  const porMotivo = {};
  for (const [t, m] of Object.entries(motivo)) (porMotivo[m] ||= []).push(t);
  for (const [m, ts] of Object.entries(porMotivo)) console.log(`  de fora, ${m}: ${ts.length} (${ts.slice(0, 12).join(' ')}${ts.length > 12 ? '…' : ''})`);
  console.log(`  consultas ao Fundamentus nesta rodada: ${consultas}`);
  console.log(`  B3: ${b3.consultas} consultas nesta rodada${b3.parou ? ` (parou em ${b3.parou})` : ''}; valor exato em ${b3.fundos} fundos: ${b3.trocadas} rendimentos corrigidos, ${b3.novas} acrescentados`);
  if (b3.divergentes.length) console.log(`  B3 x Fundamentus além do arredondamento (vale a B3): ${b3.divergentes.slice(0, 15).join('; ')}${b3.divergentes.length > 15 ? ` e mais ${b3.divergentes.length - 15}` : ''}`);
  const semRend = Object.entries(papeis).filter(([, p]) => (p.tipo === 'fii' || p.tipo === 'fiagro') && !p.pv.length).map(([t]) => t);
  if (semRend.length) console.log(`  FII/Fiagro sem rendimento na janela (conferir): ${semRend.join(' ')}`);
  if (SO_RELATORIO) return;
  const saida = { geradoEm: new Date().toISOString(), desde, papeis, fora: motivo };
  fs.writeFileSync(`${SAIDA}.parcial`, JSON.stringify(saida));
  fs.renameSync(`${SAIDA}.parcial`, SAIDA);
  console.log(`  gravado ${path.relative(RAIZ, SAIDA)} (${(fs.statSync(SAIDA).size / 1024).toFixed(0)} KB)\n`);
}

principal().catch((e) => { console.error('\n  Falhou:', e.stack || e.message, '\n'); process.exit(1); });
