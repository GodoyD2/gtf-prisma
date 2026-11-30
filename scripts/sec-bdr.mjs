// SEC na página do BDR (historico/sec-bdr/<TICKER>.json, research/sec-bdr.js): compras e vendas de administradores
// (Formulário 4, 12 meses), gestoras com mais ações (13F, último trimestre contra o anterior), receita por segmento, produto
// e região do último 10-K (ou 20-F) e o link do documento, onde estão os fatores de risco.
//   npm run sec:bdr      SEC_BDR_SAIDA=<pasta> ensaia; SEC_BDR_SO=NVDA,JPM limita; SEC_BDR_MAX=2500 pedidos por rodada
//   PRISMA_RAIZ_DADOS=<pasta> usa os dados de outra cópia
// O www.sec.gov exige um contato no User-Agent: SEC_CONTATO, só no .env.local. Sem ela o passo termina sem fazer nada e sem
// erro. O valor nunca é impresso nem gravado, e as mensagens de erro não levam os cabeçalhos.
// - Até 7 pedidos por segundo (a SEC aceita 10). Formulário entregue não muda: fica em cache/sec/form4/<CIK>.json, pelo
//   número dele. A primeira rodada lê milhares; o que passar do limite fica para a noite seguinte, do mais novo ao velho.
// - 13F: o arquivo trimestral da SEC (uns 100 MB), lido sem desempacotar no disco. O CUSIP de cada papel é achado pelo nome
//   e pelo preço do fim do trimestre. Opções (PUTCALL) ficam fora. O que sobra vai para cache/sec/13f.json e o zip é apagado.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { carregarEnv } from '../api/_core.js';
import { lerForm4, nomeNatural, receitaPorSegmento, rotulos, rotuloDoMembro, relatoriosQueValem, nomeParecido, acharCusip, dataSec, mediana } from './_sec-bdr.mjs';
carregarEnv();
const CONTATO = String(process.env.SEC_CONTATO || '').trim();
if (!CONTATO) { console.log('SEC dos BDRs: SEC_CONTATO não está no .env.local; passo desligado'); process.exit(0); }
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SEC_BDR_SAIDA || path.join(DADOS, 'historico', 'sec-bdr');
const CACHE = path.join(DADOS, 'cache', 'sec');
const SO = new Set(String(process.env.SEC_BDR_SO || '').split(',').filter(Boolean));
const MAX = Number(process.env.SEC_BDR_MAX || 2500);
const ler = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const gravar = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.tmp`, JSON.stringify(o)); fs.renameSync(`${f}.tmp`, f); };
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
let pedidos = 0; let livre = 0; let recusado = null;
async function pedir(url, { ms = 60000 } = {}) {
  if (recusado) throw new Error(recusado);
  for (let k = 0; k < 3; k++) {
    const espera = livre - Date.now(); livre = Math.max(Date.now(), livre) + 145; if (espera > 0) await pausa(espera);
    pedidos += 1;
    let r; try { r = await fetch(url, { headers: { 'User-Agent': `Prisma Research ${CONTATO}`, 'Accept-Encoding': 'gzip, deflate' }, signal: AbortSignal.timeout(ms) }); } catch { await pausa(2000); continue; }
    if (r.ok) return r;
    // 403 e 429 são o limite da SEC: para a rodada inteira, em vez de insistir.
    if (r.status === 403 || r.status === 429) { recusado = `SEC recusou (${r.status})`; throw new Error(recusado); }
    if (r.status === 404) throw new Error('HTTP 404');
    await pausa(1500);
  }
  throw new Error('sem resposta');
}
const bdrs = ler(path.join(DADOS, 'cache', 'bdrs-sec.json'))?.bdrs;
if (!bdrs) { console.error('sem cache/bdrs-sec.json'); process.exit(1); }
const splits = ler(path.join(CACHE, 'yahoo-splits.json')) || {};
const porUs = new Map(); for (const b of Object.values(bdrs)) if (b.tickerEua && b.cik && !porUs.has(b.tickerEua)) porUs.set(b.tickerEua, b);
const alvos = [...porUs].filter(([t]) => !SO.size || SO.has(t));
const ESCALA = (t, d) => (splits[t]?.splits || []).filter((s) => s.em > d).reduce((p, s) => p * s.razao, 1);
const corte = new Date(Date.now() - 366 * 864e5).toISOString().slice(0, 10);
const base = (cik, acc) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${acc.replace(/-/g, '')}/`;

/* ------------------------------------------------------------ 13F */
async function linhas(zip, arq, f) {
  const p = spawn('/usr/bin/unzip', ['-p', zip, arq]); let cab = null;
  p.stderr.resume();
  for await (const l of readline.createInterface({ input: p.stdout })) { const c = l.split('\t'); if (!cab) { cab = new Map(c.map((x, i) => [x.trim(), i])); continue; } f((k) => c[cab.get(k)] ?? ''); }
  if (!cab) throw new Error(`13F: sem ${arq}`);
}
async function lerTrimestre(url, precosEm) {
  const zip = path.join(CACHE, '13f.zip.parcial');
  try {
    const r = await pedir(url, { ms: 900000 }); await pipeline(r.body, fs.createWriteStream(zip));
    const subs = []; await linhas(zip, '*SUBMISSION.tsv', (g) => subs.push({ ACCESSION_NUMBER: g('ACCESSION_NUMBER'), CIK: g('CIK'), SUBMISSIONTYPE: g('SUBMISSIONTYPE'), PERIODOFREPORT: g('PERIODOFREPORT'), data: dataSec(g('FILING_DATE')) || '' }));
    const conta = new Map(); for (const s of subs) if (/^13F-HR/.test(s.SUBMISSIONTYPE)) conta.set(s.PERIODOFREPORT, (conta.get(s.PERIODOFREPORT) || 0) + 1);
    const periodo = [...conta].sort((a, b) => b[1] - a[1])[0][0]; const fim = dataSec(periodo);
    const capas = new Map(); await linhas(zip, '*COVERPAGE.tsv', (g) => capas.set(g('ACCESSION_NUMBER'), { AMENDMENTTYPE: g('AMENDMENTTYPE'), FILINGMANAGER_NAME: g('FILINGMANAGER_NAME') }));
    const valem = relatoriosQueValem(subs, capas, periodo);
    const precos = precosEm(fim); const candidatos = [...precos.entries()];
    // Primeira passada: preço implícito e ações de cada CUSIP com nome parecido com o de algum papel.
    const cus = new Map(); const ignora = new Set();
    await linhas(zip, '*INFOTABLE.tsv', (g) => {
      if (g('PUTCALL') || g('SSHPRNAMTTYPE') !== 'SH' || !valem.has(g('ACCESSION_NUMBER'))) return;
      const c = g('CUSIP').toUpperCase(); if (ignora.has(c)) return;
      let x = cus.get(c);
      if (!x) { const nome = g('NAMEOFISSUER'); if (!candidatos.some(([, p]) => nomeParecido(nome, p.nome))) { ignora.add(c); return; } cus.set(c, x = { cusip: c, nome, acoes: 0, amostra: [] }); }
      const q = Number(g('SSHPRNAMT')); const v = Number(g('VALUE')); if (!(q > 0) || !(v > 0)) return;
      x.acoes += q; if (x.amostra.length < 400) x.amostra.push(v / q);
    });
    const lista = [...cus.values()].map((x) => ({ ...x, preco: mediana(x.amostra) || 0 }));
    const doCusip = new Map(); for (const [t, p] of candidatos) { const c = acharCusip(p.nome, p.preco, lista); if (c) doCusip.set(c, t); }
    // Segunda passada: ações de cada gestora nos papéis achados.
    const out = {};
    await linhas(zip, '*INFOTABLE.tsv', (g) => {
      const t = doCusip.get(g('CUSIP').toUpperCase()); if (!t || g('PUTCALL') || g('SSHPRNAMTTYPE') !== 'SH') return;
      const d = valem.get(g('ACCESSION_NUMBER')); const q = Number(g('SSHPRNAMT')); if (!d || !(q > 0)) return;
      const o = out[t] ||= { cusip: g('CUSIP').toUpperCase(), g: {} }; const x = o.g[d.cik] ||= [d.nome, 0]; x[1] += q;
    });
    for (const o of Object.values(out)) { const xs = Object.entries(o.g); o.n = xs.length; o.total = xs.reduce((s, [, x]) => s + x[1], 0); o.maiores = xs.sort((a, b) => b[1][1] - a[1][1]).slice(0, 40).map(([cik, x]) => [cik, x[0], x[1]]); delete o.g; }
    return { url, fim, gestoras: valem.size ? new Set([...valem.values()].map((x) => x.cik)).size : 0, papeis: out };
  } finally { fs.rmSync(zip, { force: true }); }
}
async function trimestres() {
  const guardado = ler(path.join(CACHE, '13f.json')) || { t: [], em: null };
  if (guardado.em && Date.now() - Date.parse(guardado.em) < 20 * 36e5) return guardado.t;
  const html = await (await pedir('https://www.sec.gov/data-research/sec-markets-data/form-13f-data-sets')).text();
  const urls = [...new Set([...html.matchAll(/href="([^"]+form13f\.zip)"/g)].map((m) => `https://www.sec.gov${m[1]}`))].slice(0, 2);
  if (urls.length < 2) throw new Error('13F: lista de arquivos diferente');
  const t = [];
  for (const u of urls) {
    const ja = guardado.t.find((x) => x.url === u); if (ja) { t.push(ja); continue; }
    // Preço do fim do trimestre na escala DA ÉPOCA: as velas vêm ajustadas por desdobramento.
    t.push(await lerTrimestre(u, (fim) => { const m = new Map(); for (const [k, b] of porUs) { const v = ler(path.join(DADOS, 'historico', 'velas-fora', `${k}.json`)); if (!v) continue; let d = Date.parse(`${v.d0}T00:00:00Z`); let p = null; v.dd.forEach((x, i) => { d += x * 864e5; const iso = new Date(d).toISOString().slice(0, 10); if (iso <= fim && Date.parse(fim) - d < 6 * 864e5) p = v.c[i]; }); if (p > 0) m.set(k, { nome: b.cadastro?.nome || b.nome, preco: p * ESCALA(k, fim) }); } return m; }));
    console.log(`13F de ${t.at(-1).fim}: ${t.at(-1).gestoras} gestoras, ${Object.keys(t.at(-1).papeis).length} papéis`);
  }
  gravar(path.join(CACHE, '13f.json'), { em: new Date().toISOString(), t }); return t;
}
let t13 = []; try { t13 = await trimestres(); } catch (e) { console.error(`13F: ${e.message} (fica o guardado)`); t13 = ler(path.join(CACHE, '13f.json'))?.t || []; }
// A fatia só sai quando a contagem é da mesma coisa que o 13F conta: com as classes somadas (Alphabet, Berkshire) o CUSIP é
// de uma classe e o denominador, de todas.
function institucional(t, b) {
  const [a, c] = t13; const x = a?.papeis?.[t];
  // Poucas gestoras num papel destes é CUSIP errado (uma classe sem negócio), não falta de interesse.
  if (!x || x.n < 40) return null;
  const fa = ESCALA(t, a.fim); const y = c?.papeis?.[t]?.n >= 40 ? c.papeis[t] : null; const fc = y ? ESCALA(t, c.fim) : 1;
  const umaClasse = /ADR|^capa do relatório/.test(b.acoes?.fonte || '') && t !== 'BRK-B'; const acoes = b.acoes?.valor; const antes = new Map((y?.maiores || []).map((m) => [m[0], m[2] * fc]));
  return { fim: a.fim, antes: y ? c.fim : null, n: x.n, nAntes: y?.n ?? null, total: Math.round(x.total * fa), totalAntes: y ? Math.round(y.total * fc) : null, pct: acoes > 0 && umaClasse && (!b.soAnual || /ADR/.test(b.acoes.fonte)) && x.total * fa <= acoes ? (x.total * fa) / acoes : null,
    // Quem não estava entre as 40 maiores do trimestre anterior fica sem a comparação: pode ter estado na 41ª.
    maiores: x.maiores.slice(0, 10).map(([cik, nome, q]) => [nome, Math.round(q * fa), antes.has(cik) ? Math.round(antes.get(cik)) : null]) };
}

/* ------------------------------------------------------------ por companhia */
const rel = { ok: 0, f4: 0, seg: 0, inst: 0, falhas: [], pendentes: 0 };
for (const [t, b] of alvos) {
  const arq = path.join(SAIDA, `${t}.json`); const velho = ler(arq);
  try {
    if (recusado) throw new Error(recusado);
    const s = JSON.parse(await (await pedir(`https://data.sec.gov/submissions/CIK${String(b.cik).padStart(10, '0')}.json`)).text()); const f = s.filings.recent;
    const f4 = ler(path.join(CACHE, 'form4', `${b.cik}.json`)) || {}; let mudou = false; let pend = 0; const alvo4 = [];
    f.form.forEach((x, i) => { if ((x === '4' || x === '4/A') && f.filingDate[i] >= corte) alvo4.push(i); });
    for (const i of alvo4) {
      const a = f.accessionNumber[i]; if (a in f4) continue;
      if (pedidos >= MAX) { pend += 1; continue; }
      try { f4[a] = lerForm4(await (await pedir(base(b.cik, a) + f.primaryDocument[i].replace(/^xsl[^/]+\//, ''))).text(), b.cik); mudou = true; } catch (e) { if (recusado) break; f4[a] = null; mudou = true; }
      if (f4[a] && !f4[a].linhas.length) f4[a] = null;
    }
    const validos = new Set(alvo4.map((i) => f.accessionNumber[i])); for (const a of Object.keys(f4)) if (!validos.has(a)) { delete f4[a]; mudou = true; }
    if (mudou) gravar(path.join(CACHE, 'form4', `${b.cik}.json`), f4);
    rel.pendentes += pend;
    // Uma emenda (4/A) repete o negócio do original: a mesma pessoa, dia, lado e quantidade conta uma vez. Cotitular que
    // entrega o próprio formulário pelo mesmo negócio também.
    const vistos = new Set(); const neg = [];
    for (const i of alvo4) { const x = f4[f.accessionNumber[i]]; if (!x) continue; for (const l of x.linhas) { if (l.d < corte) continue; const k = `${l.d}|${l.l}|${l.q}|${l.v}`; if (vistos.has(k)) continue; vistos.add(k); const e = ESCALA(t, l.d); neg.push([l.d, l.l, Math.round(l.q * e), l.v, nomeNatural(x.nome), x.papel, x.plano ? 1 : 0, `${base(b.cik, f.accessionNumber[i])}${f.primaryDocument[i]}`]); } }
    neg.sort((x, y) => y[0].localeCompare(x[0]) || y[3] - x[3]);
    const soma = (l, meses) => { const d = new Date(Date.now() - meses * 30.5 * 864e5).toISOString().slice(0, 10); const xs = neg.filter((x) => x[1] === l && x[0] >= d); return { v: xs.reduce((a, x) => a + x[3], 0), n: new Set(xs.map((x) => x[4])).size }; };
    const ik = f.form.findIndex((x) => x === '10-K' || x === '20-F' || x === '40-F'); let seg = velho?.seg || null; let doc = null;
    if (ik >= 0) {
      const a = f.accessionNumber[ik]; doc = { forma: f.form[ik], data: f.filingDate[ik], fim: f.reportDate[ik] || null, link: base(b.cik, a) + f.primaryDocument[ik] };
      if ((seg?.acc !== a || seg.ver !== 5) && pedidos < MAX) {
        const ix = JSON.parse(await (await pedir(`${base(b.cik, a)}index.json`)).text()).directory.item.map((x) => x.name);
        const inst = ix.find((x) => /_htm\.xml$/.test(x)); const lab = ix.find((x) => /_lab\.xml$/.test(x)) || ix.find((x) => /\.xsd$/.test(x)); let q = null;
        if (inst) { q = receitaPorSegmento(await (await pedir(base(b.cik, a) + inst)).text()); if (q) { const L = lab ? rotulos(await (await pedir(base(b.cik, a) + lab)).text()) : new Map(); for (const k of ['segmento', 'produto', 'regiao']) if (q[k]) q[k] = q[k].map((x) => [rotuloDoMembro(x.m, L), x.v, x.antes]); } }
        seg = { acc: a, forma: f.form[ik], link: doc.link, ver: 5, ...(q || { vazio: true }) };
      }
    }
    const inst = institucional(t, b);
    gravar(arq, { t, em: new Date().toISOString(), neg: { n: neg.length, c3: soma('P', 3), v3: soma('S', 3), c12: soma('P', 12), v12: soma('S', 12), completo: pend === 0, l: neg.slice(0, 25) }, inst, seg, doc });
    rel.ok += 1; if (neg.length) rel.f4 += 1; if (seg && !seg.vazio) rel.seg += 1; if (inst) rel.inst += 1;
  } catch (e) { rel.falhas.push(`${t} (${e.message})`); if (recusado) break; }
}
console.log(`SEC dos BDRs: ${rel.ok} de ${alvos.length}; com negócios ${rel.f4}, receita por segmento ${rel.seg}, 13F ${rel.inst}; ${pedidos} pedidos${rel.pendentes ? `; ${rel.pendentes} formulários para a próxima rodada` : ''}${rel.falhas.length ? `; falharam: ${rel.falhas.slice(0, 12).join(', ')}` : ''}`);
process.exit(recusado || rel.falhas.length > alvos.length / 4 ? 3 : 0);
