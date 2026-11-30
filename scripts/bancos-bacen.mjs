// Dados do Banco Central (IF.data) de cada banco com página no site: historico/bancos-bacen/<TICKER>.json e indice.json,
// lidos por research/bancos-bacen.js. npm run bancos:bacen, toda noite. Regras em scripts/_bancos-bacen.mjs.
//
// Só vai à API pela data-base que falta e, por 60 dias, pela mais recente (o Bacen revisa); fora isso regrava do cache
// (cache/bancos-bacen.json, fora do git). Um pedido por relatório e data-base, com $filter nos códigos (conferido: igual à
// resposta inteira filtrada), no lugar de ~150 MB por data-base. Data-base que falha fica para a noite seguinte.
// Ensaio: BANCOS_BACEN_SAIDA=<pasta>, PRISMA_RAIZ_DADOS=<pasta com cache/>, BANCOS_BACEN_SEM_REDE=1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { obterCru, trimestresAte } from '../api/_emissores.js';
import { doSite } from './_site-regras.mjs';
import { A_MAO, DESDE, NOVO, ligarBanco, trimestreDoBanco, serieDoBanco, mediana, amAntes } from './_bancos-bacen.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DADOS = process.env.PRISMA_RAIZ_DADOS || RAIZ;
const SAIDA = process.env.BANCOS_BACEN_SAIDA || path.join(DADOS, 'historico', 'bancos-bacen');
const CACHE = path.join(DADOS, 'cache', 'bancos-bacen.json');
const SEM_REDE = process.env.BANCOS_BACEN_SEM_REDE === '1';
const BASE = 'https://olinda.bcb.gov.br/olinda/servico/IFDATA/versao/v1/odata';
const DIA = 864e5;
const ler = (f, p) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return p; } };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function olinda(caminho) {
  let ultimo;
  for (let k = 1; k <= 5; k++) {
    try {
      const r = await obterCru(`${BASE}/${caminho}`, { headers: { 'User-Agent': 'prisma-research/1.0', Accept: 'application/json' } });
      const t = await r.text();
      if (/^\s*\/\*/.test(t) || !r.ok) throw new Error(`Olinda HTTP ${r.status}: ${t.replace(/\s+/g, ' ').slice(0, 80)}`);
      const j = JSON.parse(t); // erro dentro do corpo com HTTP 200 cai aqui: nunca vira "sem dado"
      if (!Array.isArray(j.value)) throw new Error('resposta sem a lista "value"');
      return j.value;
    } catch (e) { ultimo = e; if (k < 5) await espera(4000 * k); }
  }
  throw ultimo;
}
const valores = (am, tipo, rel, codigos) => olinda(`IfDataValores(AnoMes=@AnoMes,TipoInstituicao=@TipoInstituicao,Relatorio=@Relatorio)?@AnoMes=${am}&@TipoInstituicao=${tipo}&@Relatorio='${rel}'&$format=json${codigos ? `&$filter=${codigos.map((c) => `CodInst eq '${c}'`).join(' or ')}` : '&$top=1'}`);

/** Os relatórios de uma data-base só para os códigos dos bancos: { tipo-código: { relatório: { conta: saldo } } }. */
async function baixar(am, bancos, nomes) {
  const novo = am >= NOVO; const pru = [...new Set(bancos.map((b) => b.prudencial))]; const fi = [...new Set(bancos.map((b) => b.financeiro))];
  const pedidos = [...['1', '2', '3', '4', '5'].map((r) => [1, r, pru]), ...(novo ? ['7', '10', '11', '13', '16'].map((r) => [1, r, pru]) : ['8', '10', '11', '13'].map((r) => [2, r, fi]))];
  const dados = {};
  // Três pedidos por vez: em fila, uma data-base passava de um minuto.
  const respostas = [];
  for (let i = 0; i < pedidos.length; i += 3) respostas.push(...await Promise.all(pedidos.slice(i, i + 3).map(([tipo, rel, cods]) => valores(am, tipo, rel, cods))));
  for (const [i, [tipo, rel]] of pedidos.entries()) {
    for (const v of respostas[i]) {
      if (!v.CodInst) continue;
      nomes[v.Conta] = [v.Grupo ? v.Grupo.trim() : null, String(v.NomeColuna || '').replace(/\s+/g, ' ').trim()];
      ((dados[`${tipo}-${v.CodInst}`] ||= {})[rel] ||= {})[v.Conta] = Number.isFinite(v.Saldo) ? v.Saldo : null;
    }
  }
  return dados;
}

async function principal() {
  const universo = ler(path.join(DADOS, 'cache', 'universo.json'), null);
  const catalogo = ler(path.join(DADOS, 'cache', 'empresas-b3.json'), null);
  if (!universo || !catalogo) throw new Error('faltam cache/universo.json ou cache/empresas-b3.json');
  const cache = ler(CACHE, { versao: 1, cadastro: null, bases: {}, nomes: {} });
  const gravarCache = () => { fs.writeFileSync(`${CACHE}.novo`, JSON.stringify(cache)); fs.renameSync(`${CACHE}.novo`, CACHE); };
  const agora = new Date(); const avisos = [];

  // A data-base mais recente: pergunta só pelos trimestres que o cache ainda não tem.
  let maisNova = Object.keys(cache.bases).sort().pop() || null;
  if (!SEM_REDE) {
    for (const am of trimestresAte(agora, 4)) {
      if (maisNova && am <= maisNova) break;
      try { if ((await valores(am, 1, '1')).length) { maisNova = am; break; } } catch (e) { avisos.push(`sondagem de ${am}: ${e.message}`); break; }
    }
  }
  if (!maisNova) throw new Error(`nenhuma data-base no cache nem na API. ${avisos.join(' ')}`);
  if (!SEM_REDE && cache.cadastro?.am !== maisNova) {
    try { const c = await olinda(`IfDataCadastro(AnoMes=@AnoMes)?@AnoMes=${maisNova}&$format=json`); if (c.length > 500) cache.cadastro = { am: maisNova, linhas: c.filter((x) => x.Tcb && x.Situacao !== 'I').concat(c.filter((x) => Object.values(A_MAO).some((m) => m.cnpj === x.CodInst || m.financeiro === x.CodInst))).map(({ CodInst, NomeInstituicao, Tcb, Sr, CodConglomeradoFinanceiro, CodConglomeradoPrudencial }) => ({ CodInst, NomeInstituicao, Tcb, Sr, CodConglomeradoFinanceiro, CodConglomeradoPrudencial })) }; } catch (e) { avisos.push(`cadastro: ${e.message}`); }
  }
  if (!cache.cadastro) throw new Error(`sem o cadastro do IF.data. ${avisos.join(' ')}`);

  // Quem tem página no site e é banco no IF.data; as outras classes herdam o banco da principal.
  const cnpjDe = Object.fromEntries((catalogo.empresas || []).map((e) => [e.prefixo, e.cnpj]));
  const classes = ler(path.join(DADOS, 'cache', 'universo-classes.json'), {});
  const linhas = [...Object.entries(universo.empresas || {}), ...Object.values(classes.classes || classes || {}).map((l) => [null, l])].filter(([, l]) => l?.ticker && doSite(l));
  const porCodigo = new Map();
  for (const [prefixo, l] of linhas) {
    if (l.tipo === 'bdr' && !A_MAO[l.ticker]) continue; // prefixo de BDR cruza com o de companhia daqui
    const p = prefixo || l.prefixo || l.ticker.replace(/\d+$/, '');
    const b = ligarBanco(l.ticker, cnpjDe[p], cache.cadastro.linhas);
    if (!b) continue;
    if (!porCodigo.has(b.prudencial)) porCodigo.set(b.prudencial, { ...b, tickers: [] });
    if (!porCodigo.get(b.prudencial).tickers.includes(l.ticker)) porCodigo.get(b.prudencial).tickers.push(l.ticker);
  }
  const bancos = [...porCodigo.values()];
  if (bancos.length < 8) throw new Error(`só ${bancos.length} bancos ligados ao IF.data: cadastro parcial? Fica o que havia.`);

  const bases = []; for (let am = maisNova; am >= DESDE; am = amAntes(am, 1)) bases.push(am);
  const chaves = bancos.map((b) => `${b.prudencial}/${b.financeiro}`).sort();
  let baixadas = 0; let seguidas = 0;
  for (const am of SEM_REDE ? [] : bases) {
    const g = cache.bases[am]; const idade = g ? agora - new Date(g.primeira) : 0;
    const faltam = g ? chaves.some((c) => !g.bancos.includes(c)) : true;
    const revisar = g && am === maisNova && idade < 60 * DIA && agora - new Date(g.em) > 20 * 36e5;
    if (!faltam && !revisar) continue;
    try {
      const dados = await baixar(am, bancos, cache.nomes);
      const com = bancos.filter((b) => dados[`1-${b.prudencial}`]?.['1']).length;
      if (am === maisNova && com < bancos.length * 0.8) throw new Error(`só ${com} de ${bancos.length} bancos com o Resumo: data-base incompleta`);
      cache.bases[am] = { primeira: g?.primeira || agora.toISOString(), em: agora.toISOString(), bancos: chaves, dados };
      baixadas += 1; seguidas = 0; gravarCache(); console.log(`  ${am} baixada`);
    } catch (e) { avisos.push(`${am}: ${e.message}`); if (++seguidas >= 3) { avisos.push('três data-bases seguidas falharam: o resto fica para a próxima noite'); break; } }
  }
  gravarCache();

  const series = bancos.map((b) => {
    const ts = bases.filter((am) => cache.bases[am]).sort().map((am) => {
      const d = cache.bases[am].dados; const pru = d[`1-${b.prudencial}`];
      return pru?.['1'] ? trimestreDoBanco(am, pru, am >= NOVO ? pru : d[`2-${b.financeiro}`], cache.nomes) : null;
    }).filter(Boolean);
    return { b, ts: serieDoBanco(ts) };
  }).filter((x) => x.ts.length);
  if (series.length < 8) throw new Error(`só ${series.length} bancos com série: fica o que havia`);

  const ref = series.map((x) => x.ts.at(-1).am).sort().pop();
  const CAMPOS_MEDIANA = ['inadimplencia', 'vencido15', 'problematicos', 'cobertura', 'provisaoPct', 'basileia', 'capitalPrincipal', 'alavancagem', 'roe'];
  const ultimos = series.map((x) => x.ts.at(-1)).filter((t) => t.am === ref);
  const med = Object.fromEntries(CAMPOS_MEDIANA.map((k) => [k, mediana(ultimos.map((t) => t[k]))]));
  med.n = ultimos.length; // por conglomerado: ITUB3 e ITUB4 contam uma vez

  const enxugar = (v) => (typeof v === 'number' ? (Number.isInteger(v) && Math.abs(v) < 1e6 ? v : Number(v.toPrecision(7))) : v);
  const nova = path.join(DADOS, 'cache', '.bancos-bacen-nova'); fs.rmSync(nova, { recursive: true, force: true }); fs.mkdirSync(nova, { recursive: true });
  const indice = {};
  for (const { b, ts } of series) {
    const ult = ts.at(-1); const ano = ts.find((t) => t.am === amAntes(ult.am, 4));
    const anoMod = new Map([...(ano?.modPf || []).map((x) => [`PF ${x[0]}`, x]), ...(ano?.modPj || []).map((x) => [`PJ ${x[0]}`, x])]);
    const mod = (xs, q) => xs.map(([n, tot, v]) => { const a = anoMod.get(`${q} ${n}`); return [n, tot, v, a?.[1] ?? null, a?.[2] ?? null]; }).sort((x, y) => y[1] - x[1]);
    const r7 = cache.bases[ult.am].dados[`1-${b.prudencial}`]?.['7'] || {};
    const corpo = {
      em: cache.bases[ult.am].em.slice(0, 10), base: ult.am, banco: { codigo: b.prudencial, instituicao: b.instituicao, segmento: b.segmento, holding: b.holding }, mediana: med,
      modalidades: { pf: mod(ult.modPf, 'PF'), pj: mod(ult.modPj, 'PJ'), antes: ano?.am || null },
      indexador: Object.entries(r7).filter(([k, v]) => Number.isFinite(v) && v > 0 && !['24454', '23383', '24457'].includes(k)).map(([k, v]) => [cache.nomes[k]?.[1] || k, v]).sort((x, y) => y[1] - x[1]),
      carteiras: ult.carteiras,
      t: ts.map(({ modPf, modPj, carteiras, perimetro, ...x }) => ({ ...x, perimetro })),
    };
    const texto = JSON.stringify(corpo, (k, v) => enxugar(v));
    for (const t of b.tickers) { fs.writeFileSync(path.join(nova, `${t}.json`), texto); indice[t] = { codigo: b.prudencial, de: ts[0].am, ate: ult.am, n: ts.length }; }
  }
  fs.writeFileSync(path.join(nova, 'indice.json'), JSON.stringify({ geradoEm: agora.toISOString(), base: ref, mediana: med, papeis: indice }));
  const velha = path.join(DADOS, 'cache', '.bancos-bacen-velha'); fs.rmSync(velha, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  if (fs.existsSync(SAIDA)) fs.renameSync(SAIDA, velha);
  fs.renameSync(nova, SAIDA); fs.rmSync(velha, { recursive: true, force: true });
  console.log(`bancos-bacen: ${series.length} bancos, ${Object.keys(indice).length} papéis, ${bases.filter((a) => cache.bases[a]).length} data-bases (${baixadas} baixadas), a mais nova ${ref.slice(4)}/${ref.slice(0, 4)}`);
  for (const a of avisos) console.log(`  aviso: ${a}`);
  if (avisos.length) process.exitCode = 1;
}
principal().catch((e) => { console.error(`bancos-bacen falhou: ${e.message}`); process.exit(1); });
