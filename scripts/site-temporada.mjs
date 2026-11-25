#!/usr/bin/env node
/*
 * Temporada de resultados do site público (historico/resultados/temporada.json, página #/resultados), desde 24/11/2026.
 * Pedido do dono (regra: tudo automático, sem texto da equipe): o calendário de divulgação e, quando o ITR ou a DFP chega
 * na rodada da noite, um resumo do trimestre (receita, EBITDA, lucro, margens) contra o mesmo trimestre do ano anterior e
 * contra o anterior, escrito por modelo fixo de frases, sem opinião.
 *
 * - O TRIMESTRE da temporada é o mais novo que pelo menos 30% das empresas do site já entregaram.
 * - NÚMEROS: historico/balancos/<PREFIXO>.json (os da aba Resultados: demonstrações da CVM, trimestre isolado).
 * - DATA da divulgação: a marca "Resultado do 3T26" de historico/eventos/<PREFIXO>.json (a primeira entrega à CVM, ou o
 *   release da IPE). Quem ainda não divulgou: a data do calendário da CVM no pacote do dia (research/dados.js, agenda).
 * - FRASES: só verbo de movimento ("subiu", "caiu", "ficou estável" até 1%) e número. Banco e seguradora sem EBITDA.
 *
 * Ensaio: SITE_TEMPORADA_SAIDA=<arquivo>; PRISMA_RAIZ_DADOS=<pasta> lê historico/ e research/dados.js de outra cópia.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SITE_TEMPORADA_SAIDA ? path.resolve(process.env.SITE_TEMPORADA_SAIDA) : path.join(RAIZ, 'historico', 'resultados', 'temporada.json');
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const lerJson = (arq) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; } };

/** "2026-09-30" -> "3T26". */
export const rotuloTri = (fim) => { const m = /^(\d{4})-(\d{2})/.exec(fim || ''); return m ? `${Math.ceil(Number(m[2]) / 3)}T${m[1].slice(2)}` : ''; };
const menosMeses = (fim, n) => { const [a, m] = fim.split('-').map(Number); const d = new Date(Date.UTC(a, m - n, 0)); return d.toISOString().slice(0, 10); };
const lucroDe = (q) => (fin(q?.lucroControladores) ? q.lucroControladores : fin(q?.lucroLiquido) ? q.lucroLiquido : null);
const varDe = (a, b) => (fin(a) && fin(b) && b > 0 && a > 0 ? a / b - 1 : null);

/** Número em reais por extenso curto: "R$ 1,2 bi", "R$ 350 mi". */
export function reais(v) {
  if (!fin(v)) return null;
  const a = Math.abs(v); const s = v < 0 ? '-' : '';
  const f = (x, c) => x.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
  if (a >= 1e9) return `${s}R$ ${f(a / 1e9, a >= 1e11 ? 0 : 1)} bi`;
  if (a >= 1e6) return `${s}R$ ${f(a / 1e6, 0)} mi`;
  return `${s}R$ ${f(a / 1e3, 0)} mil`;
}
const pctTxt = (v) => `${(Math.abs(v) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;
const margem = (v) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;
const movimento = (v) => (!fin(v) ? null : Math.abs(v) < 0.01 ? 'ficou estável' : v > 0 ? `subiu ${pctTxt(v)}` : `caiu ${pctTxt(v)}`);

/** O resumo de um trimestre, em frases de modelo fixo, e os números que a tabela mostra. */
export function resumoDoTrimestre(q, ano, ant, { financeira = false } = {}) {
  const tri = rotuloTri(q.fim); const triAno = rotuloTri(ano?.fim); const triAnt = rotuloTri(ant?.fim);
  const n = { receita: q.receita ?? null, ebitda: financeira ? null : q.ebitda ?? null, lucro: lucroDe(q), mEbitda: financeira ? null : q.margemEbitda ?? null, mLiq: q.margemLiquida ?? null };
  const a = ano ? { receita: ano.receita ?? null, ebitda: financeira ? null : ano.ebitda ?? null, lucro: lucroDe(ano), mEbitda: financeira ? null : ano.margemEbitda ?? null, mLiq: ano.margemLiquida ?? null } : null;
  const p = ant ? { receita: ant.receita ?? null, lucro: lucroDe(ant) } : null;
  const frases = [];
  if (fin(n.receita)) {
    const m1 = movimento(varDe(n.receita, a?.receita)); const m2 = movimento(varDe(n.receita, p?.receita));
    frases.push(`A receita foi de ${reais(n.receita)} no ${tri}${m1 ? `; ${m1} sobre o ${triAno}` : ''}${m2 ? ` e ${m2.replace('ficou estável', 'ficou estável')} sobre o ${triAnt}` : ''}.`);
  }
  if (fin(n.ebitda)) {
    const m = movimento(varDe(n.ebitda, a?.ebitda));
    frases.push(`O EBITDA foi ${n.ebitda < 0 ? `negativo em ${reais(-n.ebitda)}` : `de ${reais(n.ebitda)}`}${m ? ` e ${m} em um ano` : ''}${fin(n.mEbitda) ? `, com margem de ${margem(n.mEbitda)}${fin(a?.mEbitda) ? ` (${margem(a.mEbitda)} no ${triAno})` : ''}` : ''}.`);
  }
  if (fin(n.lucro)) {
    if (n.lucro < 0) frases.push(`O trimestre teve prejuízo de ${reais(-n.lucro)}${fin(a?.lucro) ? (a.lucro < 0 ? `, contra prejuízo de ${reais(-a.lucro)} no ${triAno}` : `, contra lucro de ${reais(a.lucro)} no ${triAno}`) : ''}.`);
    else {
      const m = fin(a?.lucro) && a.lucro < 0 ? null : movimento(varDe(n.lucro, a?.lucro));
      frases.push(`O lucro foi de ${reais(n.lucro)}${fin(a?.lucro) && a.lucro < 0 ? `, depois de prejuízo de ${reais(-a.lucro)} no ${triAno}` : m ? `; ${m} em um ano` : ''}${fin(n.mLiq) ? `, margem líquida de ${margem(n.mLiq)}` : ''}.`);
    }
  }
  return { tri, numeros: n, anoAntes: a, varReceita: varDe(n.receita, a?.receita), varLucro: fin(a?.lucro) && a.lucro > 0 && n.lucro > 0 ? varDe(n.lucro, a.lucro) : null, varEbitda: varDe(n.ebitda, a?.ebitda), texto: frases.join(' ') };
}

/** O trimestre mais novo que pelo menos `minimo` das empresas entregou. */
export function trimestreDaTemporada(fins, minimo = 0.3) {
  const conta = new Map(); for (const f of fins) if (f) conta.set(f, (conta.get(f) || 0) + 1);
  const ord = [...conta.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  let acum = 0;
  for (const [f, n] of ord) { acum += n; if (acum / fins.length >= minimo) return f; }
  return ord[0]?.[0] || null;
}

function main() {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(DADOS, 'research', 'dados.js'), 'utf8'), sandbox);
  const P = sandbox.window.PRISMA;
  const emps = Object.values(P?.empresas || {}).filter((e) => e.tipo !== 'bdr');
  if (!emps.length) throw new Error('sem research/dados.js');
  // Uma linha por empresa (o prefixo): a classe de maior liquidez representa.
  const porPrefixo = new Map();
  for (const e of emps) { const p = e.t.replace(/\d+$/, ''); if (!porPrefixo.has(p) || (e.liq || 0) > (porPrefixo.get(p).liq || 0)) porPrefixo.set(p, e); }
  const linhas = [];
  for (const [prefixo, e] of porPrefixo) {
    const b = lerJson(path.join(DADOS, 'historico', 'balancos', `${prefixo}.json`));
    const tri = (b?.trimestral || []).filter((q) => q.mesesDoFluxo === 3);
    if (!tri.length) continue;
    const ev = lerJson(path.join(DADOS, 'historico', 'eventos', `${prefixo}.json`));
    linhas.push({ e, prefixo, tri, financeira: !!b.financeira, r: ev?.r || [] });
  }
  const fim = trimestreDaTemporada(linhas.map((l) => l.tri.at(-1).fim));
  if (!fim) throw new Error('nenhum trimestre');
  const rot = rotuloTri(fim);
  const divulgados = []; const pendentes = [];
  const agenda = (P.agenda || []).filter((a) => a.tipo === 'balanco' && a.pais !== 'US');
  for (const l of linhas) {
    const q = l.tri.find((x) => x.fim === fim);
    const base = { t: l.e.t, n: l.e.n, setor: l.e.s || null };
    if (!q) {
      const prev = agenda.find((a) => a.ticker && a.ticker.replace(/\d+$/, '') === l.prefixo);
      pendentes.push({ ...base, prevista: prev?.data || null, horario: prev?.hora || null });
      continue;
    }
    const ano = l.tri.find((x) => x.fim === menosMeses(fim, 12)) || null;
    const ant = l.tri.find((x) => x.fim === menosMeses(fim, 3)) || null;
    // A marca com o nome do trimestre; quem tem exercício fiscal diferente (Jalles, São Martinho e Camil fecham em março)
    // chama o mesmo período de outro jeito: vale a primeira entrega de resultado depois do fim, em até 150 dias.
    const limite = new Date(Date.parse(`${fim}T12:00:00Z`) + 150 * 86400000).toISOString().slice(0, 10);
    const marca = l.r.find((x) => new RegExp(`\\b${rot}\\b`).test(x[1])) || l.r.find((x) => x[0] > fim && x[0] <= limite) || null;
    divulgados.push({ ...base, data: marca?.[0] || null, link: marca?.[2] || null, financeira: l.financeira, ...resumoDoTrimestre(q, ano, ant, { financeira: l.financeira }) });
  }
  divulgados.sort((a, b) => (String(b.data) > String(a.data) ? 1 : String(b.data) < String(a.data) ? -1 : a.t.localeCompare(b.t)));
  pendentes.sort((a, b) => (String(a.prevista || '9') < String(b.prevista || '9') ? -1 : 1));
  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  fs.writeFileSync(`${SAIDA}.parcial`, JSON.stringify({ geradoEm: new Date().toISOString(), trimestre: rot, fim, divulgados, pendentes, fonte: 'Demonstrações entregues à CVM (ITR e DFP), datas de entrega pela CVM e calendário de eventos corporativos da CVM' }));
  fs.renameSync(`${SAIDA}.parcial`, SAIDA);
  console.log(`temporada ${rot}: ${divulgados.length} divulgaram, ${pendentes.length} a divulgar`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { main(); } catch (e) { console.error(`site-temporada: ${e.message}`); process.exit(1); }
}
