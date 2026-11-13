// Mercado para o sistema de valor (#/valor): juros e dólar, o histórico e a foto de hoje.
//
//   npm run valor:mercado     grava cache/valor-mercado.json
//
// Histórico (desde 2021, dia a dia), para medir quanto cada ação reage a juros e dólar:
//   pre5    juro prefixado de 5 anos, interpolado entre os títulos prefixados do Tesouro Direto
//           (Tesouro Prefixado e Prefixado com Juros Semestrais) pelo prazo até o vencimento
//   real10  juro real de 10 anos, idem com os títulos IPCA+
//   usd     dólar PTAX de venda (BCB, SGS 1)
// Fontes oficiais e gratuitas: Tesouro Transparente (o mesmo arquivo do painel da BW) e o SGS.
// O DI futuro da B3 só é guardado desde 04/11/2026 (dados/bw-di/), curto demais para medir
// sensibilidade; para isso vale o prefixado do Tesouro, que anda junto com a curva de DI.
//
// Hoje: DI futuro por vencimento, Selic e dólar, do painel macro da BW (cache/bw-macro.json, que
// roda antes na tarefa noturna), mais o pre5 e o real10 do último dia do Tesouro.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'cache', 'valor-mercado.json');
const DESDE = '2021-01-01';
const URL_TESOURO = 'https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv';

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const num = (s) => { const n = Number(String(s ?? '').trim().replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const deBr = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s || '').trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const paraBr = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const hoje = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const anosEntre = (a, b) => (Date.parse(b) - Date.parse(a)) / (365.25 * 86400000);

async function pegar(url, { texto = false, tempo = 180000 } = {}) {
  let erro = null;
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(url, { headers: { Accept: '*/*' }, signal: AbortSignal.timeout(tempo) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return texto ? Buffer.from(await r.arrayBuffer()).toString('latin1') : await r.json();
    } catch (e) {
      erro = e;
      await new Promise((ok) => setTimeout(ok, 2000 * (t + 1)));
    }
  }
  throw erro;
}

/*
 * Taxa no prazo fixo, interpolada linearmente entre os dois títulos que cercam o prazo. Fora da
 * faixa, o título mais próximo, desde que a no máximo 1,5 ano do prazo (senão o ponto fica vazio:
 * extrapolar uma curva é inventar o vértice).
 */
function noPrazo(titulos, prazo) {
  const v = titulos.filter((t) => fin(t.anos) && t.anos > 0.25 && fin(t.taxa) && t.taxa > 0).sort((a, b) => a.anos - b.anos);
  if (!v.length) return null;
  for (let i = 0; i < v.length - 1; i++) {
    if (v[i].anos <= prazo && v[i + 1].anos >= prazo) {
      const w = (prazo - v[i].anos) / (v[i + 1].anos - v[i].anos || 1);
      return v[i].taxa + w * (v[i + 1].taxa - v[i].taxa);
    }
  }
  const perto = v.reduce((m, t) => (Math.abs(t.anos - prazo) < Math.abs(m.anos - prazo) ? t : m), v[0]);
  return Math.abs(perto.anos - prazo) <= 1.5 ? perto.taxa : null;
}

async function tesouro() {
  const texto = await pegar(URL_TESOURO, { texto: true });
  const porDia = new Map();
  for (const linha of texto.split(/\r?\n/).slice(1)) {
    const c = linha.split(';');
    if (c.length < 5) continue;
    const data = deBr(c[2]);
    if (!data || data < DESDE) continue;
    const titulo = c[0];
    const pre = /^Tesouro Prefixado/.test(titulo);
    const real = /^Tesouro IPCA\+/.test(titulo);
    if (!pre && !real) continue;
    // A taxa de VENDA existe para todo título; a de compra fica zerada quando o título não é ofertado.
    const taxa = num(c[4]) || num(c[3]);
    const vencimento = deBr(c[1]);
    if (!fin(taxa) || !vencimento) continue;
    if (!porDia.has(data)) porDia.set(data, { pre: [], real: [] });
    porDia.get(data)[pre ? 'pre' : 'real'].push({ anos: anosEntre(data, vencimento), taxa });
  }
  const datas = [...porDia.keys()].sort();
  return datas.map((d) => ({ data: d, pre5: noPrazo(porDia.get(d).pre, 5), real10: noPrazo(porDia.get(d).real, 10) }));
}

async function ptax() {
  const dados = await pegar(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados?formato=json&dataInicial=${paraBr(DESDE)}&dataFinal=${paraBr(hoje())}`);
  // O SGS escreve o decimal com PONTO ("5.6143"); o `num` do Tesouro (vírgula decimal, ponto de
  // milhar) leria 56143, e um "5.5" sem zeros viraria 55.
  const valor = (v) => { const n = Number(String(v ?? '').trim().replace(',', '.')); return Number.isFinite(n) ? n : null; };
  return dados.map((x) => ({ data: deBr(x.data), valor: valor(x.valor) })).filter((x) => x.data && fin(x.valor) && x.valor > 0);
}

function fotoDoPainel() {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'bw-macro.json'), 'utf8'));
    return {
      referencia: m.referencia || null,
      di: m.juros?.diFuturo?.contratos || null,
      diData: m.juros?.diFuturo?.data || null,
      diSerie: (m.juros?.diFuturo?.serie || []).map((x) => ({ data: x.data, contratos: x.contratos })),
      selic: m.juros?.selic?.valor ?? null,
      selicData: m.juros?.selic?.data || null,
      usd: m.cambio?.ptax?.valor ?? m.cambio?.spot?.valor ?? null,
      usdData: m.cambio?.ptax?.data || m.cambio?.spot?.data || null,
    };
  } catch {
    return null;
  }
}

async function principal() {
  const t0 = Date.now();
  console.log('Mercado para o sistema de valor');
  const [tes, dolar] = await Promise.all([tesouro(), ptax()]);
  const usdPorData = new Map(dolar.map((x) => [x.data, x.valor]));
  // O dólar do dia sem PTAX (feriado americano, atraso do SGS) repete o anterior: dia sem cotação não é dólar parado, mas sem isso a semana perde o ponto.
  let ultimoUsd = null;
  const diario = { datas: [], pre5: [], real10: [], usd: [] };
  for (const p of tes) {
    if (usdPorData.has(p.data)) ultimoUsd = usdPorData.get(p.data);
    if (!fin(p.pre5) && !fin(p.real10)) continue;
    diario.datas.push(p.data);
    diario.pre5.push(fin(p.pre5) ? Number(p.pre5.toFixed(4)) : null);
    diario.real10.push(fin(p.real10) ? Number(p.real10.toFixed(4)) : null);
    diario.usd.push(ultimoUsd);
  }
  const painel = fotoDoPainel();
  const ultimo = diario.datas.length - 1;
  const saida = {
    geradoEm: new Date().toISOString(),
    fontes: {
      juros: 'Tesouro Nacional · Tesouro Transparente (PrecoTaxaTesouroDireto.csv, taxa de venda da manhã), interpolada a 5 anos (prefixados) e 10 anos (IPCA+)',
      dolar: 'BCB · SGS 1 (PTAX de venda)',
      hoje: 'Painel macro da BW (cache/bw-macro.json): DI futuro da B3, Selic (SGS 432) e dólar',
    },
    diario,
    agora: {
      ...(painel || {}),
      pre5: diario.pre5[ultimo] ?? null,
      real10: diario.real10[ultimo] ?? null,
      jurosData: diario.datas[ultimo] || null,
      usd: painel?.usd ?? diario.usd[ultimo] ?? null,
      usdData: painel?.usdData || diario.datas[ultimo] || null,
    },
  };
  fs.writeFileSync(SAIDA, JSON.stringify(saida));
  console.log(`  ${diario.datas.length} dias de ${diario.datas[0]} a ${diario.datas[ultimo]} · pre5 ${saida.agora.pre5} · real10 ${saida.agora.real10} · dólar ${saida.agora.usd}`);
  console.log(`  DI futuro de ${painel?.diData || '—'}: jan/31 ${painel?.di?.DI1F31 ?? '—'} · Selic ${painel?.selic ?? '—'}`);
  console.log(`  gravado em ${path.relative(RAIZ, SAIDA)} (${(fs.statSync(SAIDA).size / 1024).toFixed(0)} KB) em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

principal().catch((e) => { console.error(e); process.exit(1); });
