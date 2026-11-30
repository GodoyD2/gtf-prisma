// Rotação relativa do site (historico/rotacao/rotacao.json, página #/rotacao). Só lê arquivos locais, ~2 s.
//   npm run site:rotacao      SITE_ROTACAO_SAIDA=<arquivo> ensaia; PRISMA_RAIZ_DADOS=<pasta> lê de outra cópia do projeto
// Três grupos: os índices setoriais da B3 contra o Ibovespa (todos de retorno total); os setores da B3 em cesta de pesos
// iguais das ações e units com página no site, com proventos, contra o Ibovespa; e as ações lá fora dos BDRs do site, em
// dólar e por setor, contra o S&P 500 (os dois só preço). As cestas usam a lista de empresas de HOJE: quem saiu da bolsa
// não está nelas, e a página diz isso. A conta está em _rotacao.mjs, com a origem e a licença.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { semanal, rotacao, quadrante, cesta, PARAMS } from './_rotacao.mjs';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS ? path.resolve(process.env.PRISMA_RAIZ_DADOS) : RAIZ;
const SAIDA = process.env.SITE_ROTACAO_SAIDA || path.join(DADOS, 'historico', 'rotacao', 'rotacao.json');
const H = (...p) => path.join(DADOS, 'historico', ...p);
const ler = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const SEMANAS = 26; const MINIMO = 4;
const pacote = fs.readFileSync(path.join(DADOS, 'research', 'dados.js'), 'utf8');
const P = JSON.parse(pacote.slice(pacote.indexOf('window.PRISMA = ') + 16).trim().replace(/;$/, ''));
const cal = ler(H('precos', 'datas.json'))?.datas;
if (!cal?.length) { console.error('sem historico/precos/datas.json'); process.exit(1); }
const doArq = (j) => { if (!j) return null; let t = Date.parse(`${j.d0}T00:00:00Z`); const d = []; j.dd.forEach((x) => { t += x * 864e5; d.push(new Date(t).toISOString().slice(0, 10)); }); return { d, c: j.c }; };
const daB3 = (t) => { const j = ler(H('precos', `${t}.json`)); return j ? { d: j.c.map((_, k) => cal[j.i + k]), c: j.c } : null; };
const ibov = daB3('IBOV'); const spx = doArq(ler(H('mercados', 'SPX.json')));
const desde = P.datas[0];

function grupo(id, nome, ref, refNome, series, nota) {
  if (!ref) return null;
  const sRef = semanal(ref.d, ref.c);
  const ultimoRef = [...sRef.keys()].sort().at(-1);
  // Todo mundo na mesma grade de semanas, até a última que todas as séries têm.
  const prontas = series.map((s) => ({ ...s, sem: semanal(s.serie.d, s.serie.c) })).filter((s) => s.sem.size);
  if (!prontas.length) return null;
  const fim = [ultimoRef, ...prontas.map((s) => [...s.sem.keys()].sort().at(-1))].sort()[0];
  const chaves = [...sRef.keys()].filter((k) => k <= fim).sort().slice(-(PARAMS.suav + 2 * PARAMS.z + PARAMS.mom + SEMANAS));
  const itens = [];
  for (const s of prontas) {
    const pts = rotacao(chaves.map((k) => s.sem.get(k)?.[1] ?? null), chaves.map((k) => sRef.get(k)[1])).slice(-SEMANAS);
    if (!pts.at(-1)) { console.log(`  ${s.id}: sem histórico para a conta`); continue; }
    itens.push({ id: s.id, n: s.n, q: quadrante(pts.at(-1)), p: pts, ...(s.papeis ? { papeis: s.papeis } : {}) });
  }
  return itens.length ? { id, nome, ref: refNome, nota, ate: sRef.get(fim)[0], semanas: chaves.slice(-SEMANAS).map((k) => sRef.get(k)[0]), itens } : null;
}

const emps = Object.values(P.empresas);
const umaPorPrefixo = (xs) => { const m = new Map(); for (const e of xs) if (!m.has(e.p) || (e.liq || 0) > (m.get(e.p).liq || 0)) m.set(e.p, e); return [...m.values()]; };
const porSetor = (xs) => { const m = new Map(); for (const e of xs) if (e.s) (m.get(e.s) || m.set(e.s, []).get(e.s)).push(e); return [...m].filter(([, v]) => v.length >= MINIMO); };
const i0 = cal.findIndex((d) => d >= desde);
const datasB3 = cal.slice(i0);
const b3 = porSetor(umaPorPrefixo(emps.filter((e) => e.tipo !== 'bdr'))).map(([s, xs]) => {
  const papeis = xs.map((e) => { const j = ler(H('precos', `${e.t}.json`)); if (!j) return null; const prov = new Map(); for (const [dc, v] of e.pv || []) prov.set(dc, (prov.get(dc) || 0) + v); return { c: datasB3.map((_, k) => j.c[i0 + k - j.i] ?? null), prov }; }).filter(Boolean);
  return { id: s, n: s, papeis: papeis.length, serie: { d: datasB3, c: cesta(datasB3, papeis) } };
});
const porUs = new Map(); for (const e of emps) if (e.tipo === 'bdr' && e.us && !porUs.has(e.us)) porUs.set(e.us, e);
const datasEua = spx ? spx.d.filter((d) => d >= '2023-01-01') : [];
const eua = porSetor([...porUs.values()]).map(([s, xs]) => {
  const papeis = xs.map((e) => { const v = doArq(ler(H('velas-fora', `${e.us}.json`))); if (!v) return null; const m = new Map(v.d.map((d, k) => [d, v.c[k]])); return { c: datasEua.map((d) => m.get(d) ?? null) }; }).filter(Boolean);
  return papeis.length >= MINIMO ? { id: s, n: s, papeis: papeis.length, serie: { d: datasEua, c: cesta(datasEua, papeis) } } : null;
}).filter(Boolean);
const INDICES = [['IFNC', 'Financeiro'], ['IMAT', 'Materiais básicos'], ['ICON', 'Consumo'], ['UTIL', 'Utilidade pública'], ['IMOB', 'Imobiliário'], ['SMLL', 'Small caps'], ['IDIV', 'Dividendos']]
  .map(([id, n]) => ({ id, n, serie: doArq(ler(H('mercados', `${id}.json`))) })).filter((x) => x.serie);
const grupos = [
  grupo('b3', 'Setores da B3', ibov, 'Ibovespa', b3, 'Cada setor é uma cesta de pesos iguais das ações e units dele com página no site, com os proventos, contra o Ibovespa. As empresas são as de hoje.'),
  grupo('indices', 'Índices da B3', ibov, 'Ibovespa', INDICES, 'Índices setoriais da B3, de retorno total, contra o Ibovespa.'),
  grupo('eua', 'Ações dos BDRs', spx, 'S&P 500', eua, 'Cada setor é uma cesta de pesos iguais das ações americanas que têm BDR no site, em dólares e só pelo preço, contra o S&P 500. As empresas são as de hoje.'),
].filter(Boolean);
if (!grupos.length) { console.error('nenhum grupo com dado'); process.exit(1); }
fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
fs.writeFileSync(`${SAIDA}.tmp`, JSON.stringify({ geradoEm: new Date().toISOString(), params: PARAMS, grupos })); fs.renameSync(`${SAIDA}.tmp`, SAIDA);
for (const g of grupos) console.log(`rotação ${g.nome} até ${g.ate}: ${g.itens.map((x) => `${x.n} ${x.p.at(-1).join('/')} ${x.q}${x.papeis ? ` (${x.papeis})` : ''}`).join('; ')}`);
