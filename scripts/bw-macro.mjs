// Coletor do painel macro da Brazil Wealth: os números da Carta Macro, buscados
// na fonte oficial, cada um com a data a que se refere e de onde veio.
//
//   node scripts/bw-macro.mjs                  -> referência = último dia útil com dado
//   node scripts/bw-macro.mjs 2026-10-30       -> fecha a foto numa data (refazer uma carta)
//   node scripts/bw-macro.mjs --publicar       -> grava também a linha `bw:macro` no Supabase
//
// Saída: cache/bw-macro.json. Nada aqui é estimado: série que não respondeu fica
// `null` com o motivo em `falhas`, e a tela mostra o traço com o motivo.
//
// Fontes (testadas em 04/11/2026):
//   BCB Olinda   Focus (mediana de todos e dos últimos 5 dias úteis)
//   BCB SGS      Selic meta, IPCA, PTAX, dívida bruta, primário 12m
//   IBGE SIDRA   IPCA-15, PIB trimestral
//   ANBIMA       ETTJ (curva pré, curva IPCA, inflação implícita)
//   Tesouro      Preços e taxas do Tesouro Direto (Tesouro Transparente)
//   US Treasury  Curva de juros diária
//   NY Fed       Fed Funds (faixa-alvo) e EFFR
//   FRED         Brent, PCE, núcleo do PCE, S&P 500
//   B3           Ibovespa diário (download anual do índice)
//
// Armadilhas medidas:
//   - O FRED recusa pedido com cabeçalho de navegador (User-Agent "Mozilla/...")
//     e deixa a conexão pendurada; sem cabeçalho nenhum responde em 0,2 s.
//   - SGS 5793 é a NECESSIDADE de financiamento: positivo é déficit. O "resultado
//     primário" da carta é o sinal trocado (julho/2026: SGS 0,67 = primário −0,67%).
//   - A ETTJ da ANBIMA vem em dias úteis (252 = 1 ano), vírgula decimal, Latin-1.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarEnv } from '../api/_core.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'cache', 'bw-macro.json');
const args = process.argv.slice(2);
const dataPedida = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) || null;
const publicar = args.includes('--publicar');

const falhas = [];
const fin = Number.isFinite;
const num = (s) => {
  if (s === null || s === undefined) return null;
  const t = String(s).trim();
  if (!t || t === '-' || t === '--') return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return fin(n) ? n : null;
};
const iso = (d) => d.toISOString().slice(0, 10);
const deBr = (s) => { const [d, m, a] = String(s).split('/'); return a && m && d ? `${a.padStart(4, '20')}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : null; };
const paraBr = (isoData) => { const [a, m, d] = isoData.split('-'); return `${d}/${m}/${a}`; };
const menosDias = (isoData, n) => { const d = new Date(`${isoData}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return iso(d); };

async function pegar(url, { metodo = 'GET', corpo = null, cabecalhos = {}, tipo = 'json', latin1 = false, tentativas = 3, tempo = 60000 } = {}) {
  let ultimo = null;
  for (let t = 0; t < tentativas; t++) {
    try {
      const r = await fetch(url, { method: metodo, body: corpo, headers: cabecalhos, signal: AbortSignal.timeout(tempo) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      if (tipo === 'json') return await r.json();
      const buf = Buffer.from(await r.arrayBuffer());
      return latin1 ? buf.toString('latin1') : buf.toString('utf8');
    } catch (e) {
      ultimo = e;
      await new Promise((res) => setTimeout(res, 1500 * (t + 1)));
    }
  }
  throw ultimo;
}

async function tentar(nome, fn) {
  try { return await fn(); } catch (e) { falhas.push({ fonte: nome, erro: String(e.message || e) }); console.log(`  falhou ${nome}: ${e.message || e}`); return null; }
}

// ------------------------------------------------------------------ BCB SGS

// O SGS limita "ultimos/N" a 20 registros (HTTP 400 acima disso): pede-se por intervalo de datas.
async function sgs(codigo, { ate = null, dias = 800 } = {}) {
  const fim = ate || iso(new Date());
  const dados = await pegar(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${codigo}/dados?formato=json&dataInicial=${paraBr(menosDias(fim, dias))}&dataFinal=${paraBr(fim)}`);
  return dados.map((x) => ({ data: deBr(x.data), valor: num(x.valor) }))
    .filter((x) => x.data && fin(x.valor) && (!ate || x.data <= ate));
}
const ultimo = (serie) => serie?.at(-1) || null;

// ------------------------------------------------------------------ Focus

const FOCUS = ['IPCA', 'Selic', 'Câmbio', 'PIB Total', 'Dívida líquida do setor público', 'Dívida bruta do governo geral', 'Resultado primário'];

async function focus(ref) {
  const ano = Number(ref.slice(0, 4));
  const anos = [ano, ano + 1, ano + 2].map(String);
  const de = menosDias(ref, 40);
  const filtro = encodeURIComponent(`Data ge '${de}' and Data le '${ref}' and (${FOCUS.map((i) => `Indicador eq '${i}'`).join(' or ')})`);
  const url = `https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais?$filter=${filtro}&$select=Indicador,Data,DataReferencia,Mediana,baseCalculo,numeroRespondentes&$format=json&$top=10000`;
  const linhas = (await pegar(url)).value;
  const datas = [...new Set(linhas.map((l) => l.Data))].sort();
  const dataHoje = datas.filter((d) => d <= ref).at(-1);
  // "1 semana" e "4 semanas" antes, como no Relatório Focus: a data de 7 e 28 dias antes, ou a anterior mais próxima.
  const antes = (dias) => datas.filter((d) => d <= menosDias(dataHoje, dias)).at(-1) || null;
  const marcos = { hoje: dataHoje, sem1: antes(7), sem4: antes(28) };
  const valor = (ind, refAno, data, base) => linhas.find((l) => l.Indicador === ind && l.DataReferencia === refAno && l.Data === data && l.baseCalculo === base)?.Mediana ?? null;
  const tabela = [];
  for (const ind of FOCUS) for (const a of anos) {
    tabela.push({
      indicador: ind, ano: a,
      sem4: valor(ind, a, marcos.sem4, 0), sem1: valor(ind, a, marcos.sem1, 0),
      hoje: valor(ind, a, marcos.hoje, 0), cincoDias: valor(ind, a, marcos.hoje, 1),
    });
  }
  return { datas: marcos, tabela, fonte: 'BCB · Sistema de Expectativas (Focus)', url: 'https://olinda.bcb.gov.br/olinda/servico/Expectativas' };
}

// ------------------------------------------------------------------ IBGE

async function sidra(caminho) {
  const r = await pegar(`https://apisidra.ibge.gov.br/values/${caminho}`);
  return r.slice(1);
}

async function ipca15() {
  const linhas = await sidra('t/7062/n1/all/v/355,1120/p/last%203/c315/7169');
  const porPeriodo = new Map();
  for (const l of linhas) {
    const p = l.D3C; // AAAAMM
    if (!porPeriodo.has(p)) porPeriodo.set(p, { periodo: `${p.slice(0, 4)}-${p.slice(4, 6)}` });
    porPeriodo.get(p)[l.D2C === '355' ? 'mes' : 'doze'] = num(l.V);
  }
  return [...porPeriodo.values()].sort((a, b) => a.periodo.localeCompare(b.periodo));
}

async function pibTrimestral() {
  const linhas = await sidra('t/5932/n1/all/v/6564,6561/p/last%204/c11255/90707');
  const porPeriodo = new Map();
  for (const l of linhas) {
    const p = l.D3C; // AAAATT
    if (!porPeriodo.has(p)) porPeriodo.set(p, { periodo: `${p.slice(0, 4)}T${Number(p.slice(4))}` });
    porPeriodo.get(p)[l.D2C === '6564' ? 'contraTrimestreAnterior' : 'contraAnoAnterior'] = num(l.V);
  }
  return [...porPeriodo.values()].sort((a, b) => a.periodo.localeCompare(b.periodo));
}

// ------------------------------------------------------------------ ANBIMA ETTJ

const ARQUIVO_ANBIMA = path.join(RAIZ, 'dados', 'bw-anbima');

async function ettj(dataIso) {
  // O arquivo local vem primeiro: a ANBIMA só serve os últimos seis dias úteis (scripts/bw-anbima-arquivo.mjs).
  const local = path.join(ARQUIVO_ANBIMA, `ettj-${dataIso}.csv`);
  const texto = fs.existsSync(local) ? fs.readFileSync(local, 'latin1') : await pegar('https://www.anbima.com.br/informacoes/est-termo/CZ-down.asp', {
    metodo: 'POST', tipo: 'texto', latin1: true,
    cabecalhos: { 'Content-Type': 'application/x-www-form-urlencoded' },
    corpo: `Idioma=PT&Dt_Ref=${paraBr(dataIso)}&saida=csv`,
  });
  const linhas = texto.split(/\r?\n/);
  const i = linhas.findIndex((l) => l.startsWith('Vertices;'));
  if (i < 0) throw new Error(`ETTJ sem tabela de vértices em ${dataIso}`);
  const vertices = [];
  for (const l of linhas.slice(i + 1)) {
    const c = l.split(';');
    // O prazo é inteiro com ponto de milhar ("1.008" = 1008 dias úteis), não decimal.
    const du = Number(String(c[0] || '').replace(/\./g, ''));
    if (!Number.isInteger(du) || du <= 0) break;
    vertices.push({ du, anos: du / 252, ipca: num(c[1]), pre: num(c[2]), implicita: num(c[3]) });
  }
  const cab = linhas[0].split(';')[0];
  if (!vertices.length) throw new Error(`ETTJ vazia em ${dataIso}`);
  return { data: deBr(cab) || dataIso, vertices };
}

/** Último dia útil com ETTJ publicada até `dataIso` (a ANBIMA não publica em feriado). */
async function ettjAte(dataIso, maxDias = 7) {
  for (let k = 0; k <= maxDias; k++) {
    const d = menosDias(dataIso, k);
    const dia = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (dia === 0 || dia === 6) continue;
    try { return await ettj(d); } catch { /* tenta o dia anterior */ }
  }
  throw new Error(`sem ETTJ nos ${maxDias} dias até ${dataIso}`);
}

// ------------------------------------------------------------------ Tesouro Direto

async function tesouroDireto(ref) {
  const texto = await pegar('https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv', { tipo: 'texto', tempo: 180000 });
  const linhas = texto.split(/\r?\n/).slice(1).map((l) => l.split(';')).filter((c) => c.length >= 5);
  const registros = linhas.map((c) => ({ titulo: c[0], vencimento: deBr(c[1]), data: deBr(c[2]), taxaCompra: num(c[3]), taxaVenda: num(c[4]), puCompra: num(c[5]), puVenda: num(c[6]) }))
    .filter((r) => r.data && r.data <= ref);
  const dataUltima = registros.reduce((m, r) => (r.data > m ? r.data : m), '');
  const umaSemana = registros.filter((r) => r.data <= menosDias(dataUltima, 7)).reduce((m, r) => (r.data > m ? r.data : m), '');
  const doDia = (d) => registros.filter((r) => r.data === d);
  return { data: dataUltima, semanaAntes: umaSemana, titulos: doDia(dataUltima), titulosSemanaAntes: doDia(umaSemana), fonte: 'Tesouro Nacional · Tesouro Transparente (taxa de compra, manhã)' };
}

// ------------------------------------------------------------------ US Treasury, NY Fed, FRED

async function treasuries(ref) {
  const ano = ref.slice(0, 4);
  const texto = await pegar(`https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${ano}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${ano}`, { tipo: 'texto' });
  const [cab, ...resto] = texto.trim().split(/\r?\n/);
  const nomes = cab.split(',').map((x) => x.replace(/"/g, ''));
  const linhas = resto.map((l) => { const c = l.split(','); const [m, d, a] = c[0].split('/'); return { data: `${a}-${m}-${d}`, ...Object.fromEntries(nomes.slice(1).map((n, i) => [n, num(c[i + 1])])) }; })
    .filter((x) => x.data <= ref).sort((a, b) => a.data.localeCompare(b.data));
  return { serie: linhas.map((x) => ({ data: x.data, y2: x['2 Yr'], y10: x['10 Yr'] })), curva: linhas.at(-1), fonte: 'U.S. Department of the Treasury · Daily Treasury Par Yield Curve' };
}

async function fedFunds() {
  const r = await pegar('https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json');
  const x = r.refRates?.[0];
  return x ? { data: x.effectiveDate, efetiva: x.percentRate, alvoDe: x.targetRateFrom, alvoAte: x.targetRateTo, fonte: 'Federal Reserve Bank of New York · EFFR' } : null;
}

async function fred(id, ref) {
  // Sem User-Agent de navegador: com ele o FRED não responde (ver topo).
  const texto = await pegar(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, { tipo: 'texto' });
  return texto.trim().split(/\r?\n/).slice(1).map((l) => { const [d, v] = l.split(','); return { data: d, valor: num(v) }; })
    .filter((x) => fin(x.valor) && (!ref || x.data <= ref));
}

// ------------------------------------------------------------------ Brent futuro

/*
 * Brent da carta = contrato futuro (TradingView TVC:UKOIL), não o à vista da EIA no FRED, que
 * em outubro de 2026 chegou a US$ 10 acima. A série contínua usa, em cada pregão, o PRIMEIRO
 * contrato ainda não vencido: o Brent do mês M vence no último dia útil do mês M-2 (o de dezembro
 * venceu em 30/10/2026), e nesse dia o TradingView já mostra o de janeiro. Conferido: Jan/27 em
 * 30/10 fechou a 113,43 contra 113,41 da carta; a diferença de centavos é NYMEX (Yahoo) contra ICE.
 */
const MESES_FUTURO = 'FGHJKMNQUVXZ';
function vencimentoBrent(anoEntrega, mesEntrega) {
  // Último dia útil (seg a sex) do segundo mês antes do de entrega.
  let a = anoEntrega;
  let m = mesEntrega - 2;
  if (m <= 0) { m += 12; a -= 1; }
  const d = new Date(Date.UTC(a, m, 0, 12));
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1);
  return iso(d);
}

async function brentFuturo(ref, dias = 420) {
  const ini = menosDias(ref, dias);
  const contratos = [];
  const [a0, m0] = ini.split('-').map(Number);
  for (let k = 0; k < 18; k++) {
    const mes = ((m0 - 1 + k) % 12) + 1;
    const ano = a0 + Math.floor((m0 - 1 + k) / 12);
    const venc = vencimentoBrent(ano, mes);
    if (venc < ini) continue;
    contratos.push({ codigo: `BZ${MESES_FUTURO[mes - 1]}${String(ano).slice(2)}.NYM`, vencimento: venc });
    if (venc > ref) break;
  }
  const p1 = Math.floor(new Date(`${ini}T00:00:00Z`).getTime() / 1000);
  const p2 = Math.floor(new Date(`${ref}T23:59:59Z`).getTime() / 1000) + 86400;
  const precos = new Map();
  for (const c of contratos) {
    // Contrato vencido há meses some do Yahoo (404): o dia dele fica fora da série, nunca preenchido com outro contrato.
    let r = null;
    try { r = await pegar(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(c.codigo)}?interval=1d&period1=${p1}&period2=${p2}`, { cabecalhos: { 'User-Agent': 'Mozilla/5.0' }, tentativas: 2 }); } catch { /* sem o contrato */ }
    const res = r?.chart?.result?.[0];
    const ts = res?.timestamp || [];
    const fech = res?.indicators?.quote?.[0]?.close || [];
    precos.set(c.codigo, new Map(ts.map((t, i) => [iso(new Date(t * 1000)), fech[i]]).filter(([, v]) => fin(v))));
    await new Promise((res2) => setTimeout(res2, 800));
  }
  /*
   * Histórico longo: a série contínua BZ=F do Yahoo, que segue o primeiro vencimento mas só troca
   * DEPOIS do dia do vencimento. Fora do dia de vencimento ela é exatamente o contrato certo; no dia,
   * vale o contrato seguinte, quando o Yahoo ainda o tem, e o dia sai da série quando não tem.
   */
  const continua = await pegar(`https://query1.finance.yahoo.com/v8/finance/chart/BZ%3DF?interval=1d&period1=${p1}&period2=${p2}`, { cabecalhos: { 'User-Agent': 'Mozilla/5.0' } });
  const rc = continua?.chart?.result?.[0];
  const base = new Map((rc?.timestamp || []).map((t, i) => [iso(new Date(t * 1000)), rc.indicators.quote[0].close[i]]).filter(([, v]) => fin(v)));
  const vencimentos = new Set();
  for (let k = -2; k < 20; k++) { const mes = ((m0 - 1 + k + 1200) % 12) + 1; const ano = a0 + Math.floor((m0 - 1 + k) / 12); vencimentos.add(vencimentoBrent(ano, mes)); }
  const datas = [...new Set([...base.keys(), ...[...precos.values()].flatMap((m) => [...m.keys()])])].filter((d) => d >= ini && d <= ref).sort();
  const serie = [];
  for (const d of datas) {
    const c = contratos.find((x) => x.vencimento > d);
    const doContrato = c && precos.get(c.codigo)?.get(d);
    if (fin(doContrato)) { serie.push({ data: d, valor: doContrato, contrato: c.codigo.slice(0, 5) }); continue; }
    if (vencimentos.has(d)) continue; // dia de vencimento sem o contrato seguinte: fica de fora
    if (fin(base.get(d))) serie.push({ data: d, valor: base.get(d), contrato: 'BZ=F' });
  }
  if (!serie.length) throw new Error('Brent futuro sem dados');
  return serie;
}

// ------------------------------------------------------------------ B3

async function ibovespaAno(ano) {
  const pedido = Buffer.from(JSON.stringify({ index: 'IBOV', language: 'pt-br', year: String(ano) })).toString('base64');
  const b64 = await pegar(`https://sistemaswebb3-listados.b3.com.br/indexStatisticsProxy/IndexCall/GetDownloadPortfolioDay/${pedido}`, { tipo: 'texto' });
  const texto = Buffer.from(b64.replace(/"/g, ''), 'base64').toString('latin1');
  const linhas = texto.split(/\r?\n/);
  const serie = [];
  for (const l of linhas) {
    const c = l.split(';');
    const dia = Number(c[0]);
    if (!Number.isInteger(dia) || dia < 1 || dia > 31) continue;
    for (let m = 1; m <= 12; m++) {
      const v = num(c[m]);
      if (fin(v)) serie.push({ data: `${ano}-${String(m).padStart(2, '0')}-${String(dia).padStart(2, '0')}`, valor: v });
    }
  }
  return serie.sort((a, b) => a.data.localeCompare(b.data));
}

// ------------------------------------------------------------------ DI futuro, ouro

/*
 * DI futuro por vencimento (a carta cita "DI jan/31 15,26%" e a tabela de datas). O histórico de
 * ajustes da B3 virou página dinâmica sem arquivo para baixar, então o painel guarda a sua própria
 * série: a cada coleta lê o último negócio de cada contrato de janeiro no endpoint público da B3
 * (o mesmo da cotação de ações) e grava em dados/bw-di/<data>.json, com a data do negócio.
 * É o último negócio do dia, não o preço de ajuste: a diferença é de poucos pontos-base.
 * O arquivo começa em 04/11/2026; antes disso não há o que ler.
 */
const DIR_DI = path.join(RAIZ, 'dados', 'bw-di');
async function diFuturo(ref) {
  fs.mkdirSync(DIR_DI, { recursive: true });
  const ano = Number(iso(new Date()).slice(2, 4));
  const contratos = Array.from({ length: 10 }, (_, i) => `DI1F${String(ano + 1 + i).padStart(2, '0')}`);
  if (!dataPedida) {
    const lidos = {};
    let dataNegocio = null;
    for (const c of contratos) {
      try {
        const r = await pegar(`https://cotacao.b3.com.br/mds/api/v1/instrumentQuotation/${c}`, { tentativas: 2, tempo: 20000 });
        const q = r?.Trad?.[0]?.scty?.SctyQtn;
        if (fin(q?.curPrc) && r?.Msg?.dtTm) { lidos[c] = q.curPrc; dataNegocio = r.Msg.dtTm.slice(0, 10); }
      } catch { /* contrato sem negócio */ }
    }
    if (dataNegocio && Object.keys(lidos).length) fs.writeFileSync(path.join(DIR_DI, `${dataNegocio}.json`), JSON.stringify({ data: dataNegocio, contratos: lidos }));
  }
  const serie = fs.readdirSync(DIR_DI).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f.slice(0, 10) <= ref).sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(DIR_DI, f), 'utf8')));
  if (!serie.length) return null;
  return { ...serie.at(-1), serie, fonte: 'B3 · DI1 futuro, último negócio do dia (cotacao.b3.com.br); arquivo do Prisma desde 04/11/2026' };
}

async function yahooSerie(codigo, ref) {
  const p2 = Math.floor(Date.parse(`${ref}T23:59:59Z`) / 1000);
  const p1 = p2 - 430 * 86400;
  const r = await pegar(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(codigo)}?interval=1d&period1=${p1}&period2=${p2}`, { cabecalhos: { 'User-Agent': 'Mozilla/5.0' } });
  const x = r?.chart?.result?.[0];
  const fech = x?.indicators?.quote?.[0]?.close || [];
  return (x?.timestamp || []).map((t, i) => ({ data: iso(new Date(t * 1000)), valor: fech[i] })).filter((p) => fin(p.valor) && p.data <= ref);
}

// ------------------------------------------------------------------ montagem

const variacao = (serie, data, dias) => {
  const fim = serie.filter((x) => x.data <= data).at(-1);
  const ini = serie.filter((x) => x.data <= menosDias(fim?.data || data, dias)).at(-1);
  return fim && ini ? { de: ini, ate: fim, variacao: fim.valor / ini.valor - 1 } : null;
};
const fimDoMesAnterior = (serie, data) => serie.filter((x) => x.data < `${data.slice(0, 7)}-01`).at(-1) || null;

// ------------------------------------------------------------------ painel aprofundado (05/11/2026)
//
// Cada código abaixo foi conferido no dia contra o TÍTULO oficial da série (catálogo de dados
// abertos do BCB, metadados do IPEA ou cabeçalho do SIDRA) e contra o último valor publicado.
// Código de série é a armadilha clássica: 24363 é o IBC-Br SEM ajuste e 24364 o COM; 21082 é a
// inadimplência total e 21084 a de pessoa física; 5727 é o resultado NOMINAL e 5793 a necessidade
// primária. Lacunas declaradas, sem fonte oficial gratuita: risco-país (o EMBI+ do IPEA está
// inativo desde 08/2024), CDS de 5 anos, PMI/ISM e confiança da FGV.

/** Série mensal em % ao mês -> acumulado de 12 meses, só com 12 meses CONSECUTIVOS. */
function acumulado12(serie) {
  if (!serie || serie.length < 12) return null;
  const u = serie.slice(-12);
  const [a0, m0] = u[0].data.split('-').map(Number);
  const [a1, m1] = u.at(-1).data.split('-').map(Number);
  if ((a1 - a0) * 12 + (m1 - m0) !== 11) return null;
  return { data: u.at(-1).data, valor: (u.reduce((f, x) => f * (1 + x.valor / 100), 1) - 1) * 100, mes: u.at(-1).valor };
}

/** Expectativa de IPCA 12 meses à frente (Focus, suavizada, todos os respondentes). */
async function expectativa12m(ref) {
  const filtro = encodeURIComponent(`Indicador eq 'IPCA' and Suavizada eq 'S' and baseCalculo eq 0 and Data le '${ref}'`);
  const r = await pegar(`https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoInflacao12Meses?$filter=${filtro}&$orderby=Data%20desc&$top=30&$select=Data,Mediana&$format=json`);
  const v = (r.value || []).map((x) => ({ data: x.Data, valor: x.Mediana })).filter((x) => fin(x.valor)).sort((a, b) => a.data.localeCompare(b.data));
  return v.length ? v : null;
}

/** Desocupação da PNAD Contínua, trimestre móvel (IBGE, tabela 6381). */
async function desocupacao() {
  const linhas = await sidra('t/6381/n1/all/v/4099/p/last%2013');
  return linhas.map((l) => ({ periodo: l.D3N, codigo: l.D3C, valor: num(l.V) })).filter((x) => fin(x.valor));
}

/*
 * P/L e lucro sobre preço do Ibovespa, pela carteira teórica do DIA da B3 e pelo lucro de 12 meses
 * de cada empresa (o mesmo do universo de ações do Prisma). O lucro sobre preço de cada papel é o
 * inverso do P/L, e com prejuízo entra NEGATIVO (P/L de prejuízo não existe e sumiria da média,
 * deixando o índice mais barato do que é); o do índice é a média ponderada pelo peso do papel no
 * índice, e o P/L é o inverso. A carteira teórica é a de hoje: refazer uma data antiga não refaz isto.
 */
async function ibovespaValuation() {
  const pedido = Buffer.from(JSON.stringify({ language: 'pt-br', pageNumber: 1, pageSize: 200, index: 'IBOV', segment: '1' })).toString('base64');
  const r = await pegar(`https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/${pedido}`, { cabecalhos: { 'User-Agent': 'Mozilla/5.0' } });
  const carteira = (r.results || []).map((x) => ({ ticker: String(x.cod).trim(), peso: num(x.part) })).filter((x) => x.ticker && fin(x.peso));
  if (carteira.length < 50) throw new Error(`carteira do Ibovespa com ${carteira.length} papéis`);
  const universo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'universo.json'), 'utf8'));
  const porTicker = new Map();
  for (const e of Object.values(universo.empresas || {})) for (const t of e.tickers || [e.ticker]) porTicker.set(t, e);
  let pesoTotal = 0; let pesoCoberto = 0; let somaLp = 0;
  const fora = [];
  const comPrejuizo = [];
  for (const { ticker, peso } of carteira) {
    pesoTotal += peso;
    const e = porTicker.get(ticker);
    const ind = e?.indicadores;
    // O P/L validado da plataforma quando há lucro (ele já resolve unit e classes); com prejuízo,
    // lucro por ação DO PAPEL sobre o preço do papel. lpa x ações / valor de mercado errava nas
    // units: TAEE11 saía com 35,9% de lucro sobre preço para um P/L de 8,4 (11,9%).
    const lp = fin(ind?.pl) && ind.pl > 0 ? 1 / ind.pl
      : fin(ind?.lpaPapel) && e?.preco > 0 && ind.lpaPapel < 0 ? ind.lpaPapel / e.preco : null;
    if (!fin(lp)) { fora.push(ticker); continue; }
    if (lp < 0) comPrejuizo.push(ticker);
    pesoCoberto += peso;
    somaLp += peso * lp;
  }
  const lp = somaLp / pesoCoberto;
  return {
    data: (r.header?.date || '').split('/').reverse().map((x, i) => (i === 0 ? `20${x}` : x)).join('-') || null,
    lucroSobrePreco: lp * 100, pl: 1 / lp, papeis: carteira.length, cobertura: pesoCoberto / pesoTotal, fora, comPrejuizo,
    baseLucro: universo.geradoEm?.slice(0, 10) || null,
    fonte: 'B3 · carteira teórica do Ibovespa do dia; lucro de 12 meses dos controladores pela CVM (universo do Prisma)',
  };
}

async function principal() {
  carregarEnv();
  const hojeIso = iso(new Date());
  const ref = dataPedida || hojeIso;
  console.log(`\n  Painel macro BW · referência ${ref}\n`);

  const [selic, ipca, ipca12, ptax, dividaBruta, nfspPrimario] = await Promise.all([
    tentar('SGS 432 Selic meta', () => sgs(432, { ate: ref, dias: 800 })),
    tentar('SGS 433 IPCA mensal', () => sgs(433, { ate: ref, dias: 800 })),
    tentar('SGS 13522 IPCA 12 meses', () => sgs(13522, { ate: ref, dias: 800 })),
    tentar('SGS 1 PTAX venda', () => sgs(1, { ate: ref, dias: 500 })),
    tentar('SGS 13762 dívida bruta', () => sgs(13762, { ate: ref, dias: 1500 })),
    tentar('SGS 5793 NFSP primário 12m', () => sgs(5793, { ate: ref, dias: 800 })),
  ]);
  const [foco, i15, pib, td, ust, ff] = await Promise.all([
    tentar('Focus', () => focus(ref)),
    tentar('IBGE IPCA-15', () => ipca15()),
    tentar('IBGE PIB trimestral', () => pibTrimestral()),
    tentar('Tesouro Direto', () => tesouroDireto(ref)),
    tentar('US Treasury', () => treasuries(ref)),
    tentar('NY Fed', () => fedFunds()),
  ]);
  const [brent, pce, pceNucleo, sp500] = await Promise.all([
    tentar('Brent futuro (Yahoo, NYMEX BZ)', () => brentFuturo(ref)),
    tentar('FRED PCE', () => fred('PCEPI', ref)),
    tentar('FRED núcleo PCE', () => fred('PCEPILFE', ref)),
    tentar('FRED S&P 500', () => fred('SP500', ref)),
  ]);
  // Indicadores que as cartas de ago a nov/2026 citam e o painel não tinha (mapeamento de 04/11/2026).
  const [cpi, cpiNucleo, payroll, desemprego, pibEua, hipoteca, nasdaq, vix, dolarSpot, dotPlot, ust30, spread102, bitcoin] = await Promise.all([
    tentar('FRED CPI', () => fred('CPIAUCSL', ref)),
    tentar('FRED núcleo CPI', () => fred('CPILFESL', ref)),
    tentar('FRED payroll', () => fred('PAYEMS', ref)),
    tentar('FRED desemprego EUA', () => fred('UNRATE', ref)),
    tentar('FRED PIB EUA', () => fred('A191RL1Q225SBEA', ref)),
    tentar('FRED hipoteca 30 anos', () => fred('MORTGAGE30US', ref)),
    tentar('FRED Nasdaq', () => fred('NASDAQCOM', ref)),
    tentar('FRED VIX', () => fred('VIXCLS', ref)),
    tentar('FRED dólar à vista', () => fred('DEXBZUS', ref)),
    tentar('FRED dot plot (mediana)', () => fred('FEDTARMD')),
    tentar('FRED Treasury 30 anos', () => fred('DGS30', ref)),
    tentar('FRED spread 10-2', () => fred('T10Y2Y', ref)),
    tentar('FRED bitcoin (Coinbase)', () => fred('CBBTCUSD', ref)),
  ]);
  const ouro = await tentar('Ouro futuro (Yahoo, COMEX GC)', () => yahooSerie('GC=F', ref));
  // Painel aprofundado: qualidade da inflação, atividade, crédito, fiscal completo, contas externas,
  // condições financeiras globais e commodities que mexem no Brasil.
  const [nucMS, nucMA, nucEX0, nucDP, servicos, livres, monitorados, difusao, igpm, ibcSem, ibcCom,
    inadPF, endividamento, comprometimento, creditoPib, juroCredito, spreadCredito,
    dlsp, nominal12, tc12, reservas, balanca] = await Promise.all([
    tentar('SGS 4466 núcleo MS', () => sgs(4466, { ate: ref, dias: 800 })),
    tentar('SGS 11426 núcleo MA', () => sgs(11426, { ate: ref, dias: 800 })),
    tentar('SGS 11427 núcleo EX0', () => sgs(11427, { ate: ref, dias: 800 })),
    tentar('SGS 16122 núcleo DP', () => sgs(16122, { ate: ref, dias: 800 })),
    tentar('SGS 10844 IPCA serviços', () => sgs(10844, { ate: ref, dias: 800 })),
    tentar('SGS 11428 IPCA livres', () => sgs(11428, { ate: ref, dias: 800 })),
    tentar('SGS 4449 IPCA monitorados', () => sgs(4449, { ate: ref, dias: 800 })),
    tentar('SGS 21379 IPCA difusão', () => sgs(21379, { ate: ref, dias: 800 })),
    tentar('SGS 189 IGP-M', () => sgs(189, { ate: ref, dias: 800 })),
    tentar('SGS 24363 IBC-Br', () => sgs(24363, { ate: ref, dias: 800 })),
    tentar('SGS 24364 IBC-Br dessazonalizado', () => sgs(24364, { ate: ref, dias: 800 })),
    tentar('SGS 21084 inadimplência PF', () => sgs(21084, { ate: ref, dias: 800 })),
    tentar('SGS 29037 endividamento das famílias', () => sgs(29037, { ate: ref, dias: 800 })),
    tentar('SGS 29034 comprometimento de renda', () => sgs(29034, { ate: ref, dias: 800 })),
    tentar('SGS 20622 crédito/PIB', () => sgs(20622, { ate: ref, dias: 800 })),
    tentar('SGS 20714 taxa média de juros do crédito', () => sgs(20714, { ate: ref, dias: 800 })),
    tentar('SGS 20783 spread do crédito', () => sgs(20783, { ate: ref, dias: 800 })),
    tentar('SGS 4513 dívida líquida', () => sgs(4513, { ate: ref, dias: 1500 })),
    tentar('SGS 5727 NFSP nominal 12m', () => sgs(5727, { ate: ref, dias: 800 })),
    tentar('SGS 23079 transações correntes 12m', () => sgs(23079, { ate: ref, dias: 800 })),
    tentar('SGS 13621 reservas internacionais', () => sgs(13621, { ate: ref, dias: 500 })),
    tentar('SGS 22707 balança comercial', () => sgs(22707, { ate: ref, dias: 800 })),
  ]);
  const [expect12, desoc, valuationIbov] = await Promise.all([
    tentar('Focus IPCA 12 meses à frente', () => expectativa12m(ref)),
    tentar('IBGE PNAD desocupação', () => desocupacao()),
    dataPedida ? Promise.resolve(null) : tentar('B3 carteira teórica do Ibovespa', () => ibovespaValuation()),
  ]);
  const [hy, ig, emCorp, be5, be10, tips10, premioPrazo, nfci, pedidos, jolts, fedBalanco, dolarGlobal, bce, bund10, michigan] = await Promise.all([
    tentar('FRED high yield (OAS)', () => fred('BAMLH0A0HYM2', ref)),
    tentar('FRED grau de investimento (OAS)', () => fred('BAMLC0A0CM', ref)),
    tentar('FRED crédito corporativo emergente (OAS)', () => fred('BAMLEMCBPIOAS', ref)),
    tentar('FRED inflação implícita 5 anos', () => fred('T5YIE', ref)),
    tentar('FRED inflação implícita 10 anos', () => fred('T10YIE', ref)),
    tentar('FRED juro real 10 anos (TIPS)', () => fred('DFII10', ref)),
    tentar('FRED prêmio de prazo 10 anos', () => fred('THREEFYTP10', ref)),
    tentar('FRED condições financeiras (NFCI)', () => fred('NFCI', ref)),
    tentar('FRED pedidos de seguro-desemprego', () => fred('ICSA', ref)),
    tentar('FRED vagas abertas (JOLTS)', () => fred('JTSJOL', ref)),
    tentar('FRED balanço do Fed', () => fred('WALCL', ref)),
    tentar('FRED dólar global (amplo)', () => fred('DTWEXBGS', ref)),
    tentar('FRED BCE depósito', () => fred('ECBDFR', ref)),
    tentar('FRED Bund 10 anos (mensal)', () => fred('IRLTLT01DEM156N', ref)),
    tentar('FRED confiança Michigan', () => fred('UMCSENT', ref)),
  ]);
  const [minerio, cobre, soja] = await Promise.all([
    tentar('Minério de ferro (Yahoo, TSI 62% CFR China)', () => yahooSerie('TIO=F', ref)),
    tentar('Cobre (Yahoo, COMEX HG)', () => yahooSerie('HG=F', ref)),
    tentar('Soja (Yahoo, CBOT ZS)', () => yahooSerie('ZS=F', ref)),
  ]);
  const di = await tentar('B3 DI futuro', () => diFuturo(ref));

  const anoRef = Number(ref.slice(0, 4));
  const ibov = await tentar('B3 Ibovespa', async () => [...(await ibovespaAno(anoRef - 1)), ...(await ibovespaAno(anoRef))].filter((x) => x.data <= ref));

  // Curvas: a data de referência e o fim do mês anterior, como na carta (30/10 contra 29/09).
  const curvaAtual = await tentar('ANBIMA ETTJ', () => ettjAte(ref));
  const curvaMesAntes = curvaAtual ? await tentar('ANBIMA ETTJ mês anterior (o arquivo diário começa em 26/10/2026)', () => ettjAte(menosDias(`${curvaAtual.data.slice(0, 7)}-01`, 1))) : null;

  const doze = (serie) => {
    if (!serie?.length) return null;
    const u = serie.at(-1);
    const d = new Date(`${u.data}T12:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - 1);
    const a = serie.filter((x) => x.data <= iso(d)).at(-1);
    return a ? { data: u.data, valor: u.valor / a.valor - 1 } : null;
  };

  const saida = {
    geradoEm: new Date().toISOString(),
    referencia: ref,
    falhas,
    juros: {
      // O SGS 432 repete a meta todo dia: "desde" é o primeiro dia da sequência com o valor atual.
      selic: ultimo(selic) && { ...ultimo(selic), desde: (() => { let i = selic.length - 1; while (i > 0 && selic[i - 1].valor === selic.at(-1).valor) i--; return i > 0 ? selic[i].data : null; })(), fonte: 'BCB · SGS 432 (meta Selic)' },
      curvaAtual, curvaMesAntes, fonteCurva: 'ANBIMA · Estrutura a Termo (ETTJ), curva zero',
      diFuturo: di,
    },
    inflacao: {
      ipcaMes: ultimo(ipca) && { ...ultimo(ipca), fonte: 'BCB · SGS 433' },
      ipca12: ultimo(ipca12) && { ...ultimo(ipca12), fonte: 'BCB · SGS 13522' },
      ipca15: i15?.at(-1) ? { ...i15.at(-1), fonte: 'IBGE · SIDRA, tabela 7062' } : null,
      // Qualidade da inflação: o 12 meses é acumulado aqui, mês a mês, sem ajuste sazonal.
      nucleos: {
        ms: acumulado12(nucMS) && { ...acumulado12(nucMS), fonte: 'BCB · SGS 4466 (médias aparadas com suavização)' },
        ma: acumulado12(nucMA) && { ...acumulado12(nucMA), fonte: 'BCB · SGS 11426 (médias aparadas sem suavização)' },
        ex0: acumulado12(nucEX0) && { ...acumulado12(nucEX0), fonte: 'BCB · SGS 11427 (exclusão: sem monitorados e alimentos no domicílio)' },
        dp: acumulado12(nucDP) && { ...acumulado12(nucDP), fonte: 'BCB · SGS 16122 (dupla ponderação)' },
      },
      servicos12: acumulado12(servicos) && { ...acumulado12(servicos), fonte: 'BCB · SGS 10844 (IPCA serviços)' },
      livres12: acumulado12(livres) && { ...acumulado12(livres), fonte: 'BCB · SGS 11428 (IPCA itens livres)' },
      monitorados12: acumulado12(monitorados) && { ...acumulado12(monitorados), fonte: 'BCB · SGS 4449 (IPCA preços monitorados)' },
      difusao: ultimo(difusao) && { ...ultimo(difusao), historico: difusao.slice(-12), fonte: 'BCB · SGS 21379 (IPCA, índice de difusão, % dos itens em alta)' },
      igpm12: acumulado12(igpm) && { ...acumulado12(igpm), fonte: 'BCB · SGS 189 (IGP-M, FGV)' },
      // Sem comparação com a semana anterior: a janela de 12 meses vira no fim do mês e a mediana
      // salta sem mudança de opinião (29/10/2026: 4,57%; 30/10: 4,96%).
      expectativa12m: expect12?.length ? { ...expect12.at(-1), fonte: 'BCB · Focus, IPCA 12 meses à frente (suavizada, mediana)' } : null,
    },
    atividade: {
      pib: pib?.at(-1) ? { ...pib.at(-1), historico: pib, fonte: 'IBGE · SIDRA, tabela 5932' } : null,
      // Mês contra mês pelo dessazonalizado; 12 meses pelo sem ajuste (mesmo mês do ano anterior).
      ibcbr: ibcCom?.length > 1 && ibcSem?.length > 12 ? {
        data: ibcCom.at(-1).data,
        mes: (ibcCom.at(-1).valor / ibcCom.at(-2).valor - 1) * 100,
        doze: (() => { const u = ibcSem.at(-1); const a = ibcSem.find((x) => x.data === `${Number(u.data.slice(0, 4)) - 1}${u.data.slice(4)}`); return a ? (u.valor / a.valor - 1) * 100 : null; })(),
        fonte: 'BCB · SGS 24364 (IBC-Br com ajuste sazonal, mês contra mês) e 24363 (sem ajuste, contra o mesmo mês do ano anterior)',
      } : null,
      desocupacao: desoc?.length ? { ...desoc.at(-1), anoAntes: desoc.length >= 13 ? desoc.at(-13) : null, fonte: 'IBGE · PNAD Contínua, tabela 6381 (trimestre móvel)' } : null,
      credito: {
        inadimplenciaPF: ultimo(inadPF) && { ...ultimo(inadPF), anoAntes: inadPF.at(-13) || null, fonte: 'BCB · SGS 21084 (inadimplência acima de 90 dias, pessoa física, % da carteira)' },
        endividamento: ultimo(endividamento) && { ...ultimo(endividamento), anoAntes: endividamento.at(-13) || null, fonte: 'BCB · SGS 29037 (dívida das famílias com o SFN, % da renda de 12 meses)' },
        comprometimento: ultimo(comprometimento) && { ...ultimo(comprometimento), anoAntes: comprometimento.at(-13) || null, fonte: 'BCB · SGS 29034 (serviço da dívida, % da renda, com ajuste sazonal)' },
        creditoPib: ultimo(creditoPib) && { ...ultimo(creditoPib), fonte: 'BCB · SGS 20622 (saldo de crédito, % do PIB)' },
        juroMedio: ultimo(juroCredito) && { ...ultimo(juroCredito), anoAntes: juroCredito.at(-13) || null, fonte: 'BCB · SGS 20714 (taxa média de juros do crédito, % a.a.)' },
        spread: ultimo(spreadCredito) && { ...ultimo(spreadCredito), fonte: 'BCB · SGS 20783 (spread médio do crédito, pp)' },
      },
    },
    fiscal: {
      dividaBruta: ultimo(dividaBruta) && { ...ultimo(dividaBruta), fonte: 'BCB · SGS 13762 (dívida bruta do governo geral, % do PIB)' },
      // Sinal trocado de propósito: o SGS publica a necessidade de financiamento (positivo = déficit).
      primario12m: ultimo(nfspPrimario) && { data: ultimo(nfspPrimario).data, valor: -ultimo(nfspPrimario).valor, fonte: 'BCB · SGS 5793 (NFSP primário, 12 meses, % do PIB), sinal invertido' },
      primarioHistorico: nfspPrimario?.slice(-6).map((x) => ({ data: x.data, valor: -x.valor })) || null,
      dividaLiquida: ultimo(dlsp) && { ...ultimo(dlsp), anoAntes: dlsp.at(-13) || null, fonte: 'BCB · SGS 4513 (dívida líquida do setor público consolidado, % do PIB)' },
      // Déficit nominal = déficit primário + juros. Juros por diferença das duas séries do mesmo mês.
      nominal12m: ultimo(nominal12) && { data: ultimo(nominal12).data, valor: -ultimo(nominal12).valor, fonte: 'BCB · SGS 5727 (NFSP nominal, 12 meses, % do PIB), sinal invertido: negativo é déficit' },
      juros12m: (() => {
        const n = ultimo(nominal12); const p = nfspPrimario?.find((x) => x.data === n?.data);
        return n && p ? { data: n.data, valor: n.valor - p.valor, fonte: 'Cálculo Prisma · SGS 5727 menos SGS 5793 (juros nominais, 12 meses, % do PIB)' } : null;
      })(),
    },
    externo: {
      transacoes12m: ultimo(tc12) && { ...ultimo(tc12), anoAntes: tc12.at(-13) || null, fonte: 'BCB · SGS 23079 (transações correntes, 12 meses, % do PIB)' },
      reservas: ultimo(reservas) && { ...ultimo(reservas), fonte: 'BCB · SGS 13621 (reservas internacionais, conceito caixa, US$ milhões)' },
      balanca12m: balanca?.length >= 12 ? { data: balanca.at(-1).data, valor: balanca.slice(-12).reduce((t, x) => t + x.valor, 0), mes: balanca.at(-1).valor, fonte: 'BCB · SGS 22707 (balança comercial, balanço de pagamentos, US$ milhões)' } : null,
    },
    cambio: {
      // À vista de Nova York ao meio-dia (Fed H.10): é o mais próximo do spot que a carta cita
      // (TradingView FX_IDC), que a PTAX não é.
      spot: dolarSpot?.length ? { ...dolarSpot.at(-1), serie: dolarSpot.slice(-300), fonte: 'FRED · DEXBZUS (Fed H.10, R$ por US$, meio-dia em Nova York)' } : null,
      ptax: ultimo(ptax) && { ...ultimo(ptax), fonte: 'BCB · SGS 1 (PTAX venda)' },
      mes: ptax ? { fimMesAnterior: fimDoMesAnterior(ptax, ultimo(ptax).data) } : null,
      serie: ptax?.slice(-300) || null,
    },
    focus: foco,
    tesouroDireto: td,
    bolsa: ibov?.length ? {
      ibovespa: { ...ibov.at(-1), fonte: 'B3 · Índice Ibovespa, fechamento diário' },
      semana: variacao(ibov, ref, 7), mesAnterior: fimDoMesAnterior(ibov, ibov.at(-1).data),
      maxima: ibov.reduce((m, x) => (x.valor > m.valor ? x : m), ibov[0]),
      serie: ibov.slice(-300),
      valuation: valuationIbov,
    } : null,
    internacional: {
      treasuries: ust,
      fedFunds: ff,
      brent: brent?.length ? {
        ...brent.at(-1), mes: fimDoMesAnterior(brent, brent.at(-1).data), anoAnterior: brent.filter((x) => x.data < `${brent.at(-1).data.slice(0, 4)}-01-01`).at(-1) || null,
        maxima: brent.reduce((m2, x) => (x.valor > m2.valor ? x : m2), brent[0]), serie: brent.slice(-300),
        fonte: 'Yahoo Finance · Brent futuro NYMEX (BZ), primeiro contrato não vencido; a carta usa ICE via TradingView (diferença de centavos)',
      } : null,
      pce12: pce ? { ...doze(pce), fonte: 'FRED · PCEPI (BEA), variação em 12 meses' } : null,
      pceNucleo12: pceNucleo ? { ...doze(pceNucleo), fonte: 'FRED · PCEPILFE (BEA), variação em 12 meses' } : null,
      sp500: sp500?.length ? { ...sp500.at(-1), serie: sp500.slice(-300), fonte: 'FRED · SP500 (S&P Dow Jones)' } : null,
      cpi12: cpi ? { ...doze(cpi), fonte: 'FRED · CPIAUCSL (BLS), variação em 12 meses' } : null,
      cpiNucleo12: cpiNucleo ? { ...doze(cpiNucleo), fonte: 'FRED · CPILFESL (BLS), variação em 12 meses' } : null,
      // Payroll: variação do emprego no mês, em milhares (a série do BLS é o estoque).
      payroll: payroll?.length > 1 ? { data: payroll.at(-1).data, valor: payroll.at(-1).valor - payroll.at(-2).valor, historico: payroll.slice(-7).slice(1).map((x, i) => ({ data: x.data, valor: x.valor - payroll.slice(-7)[i].valor })), fonte: 'FRED · PAYEMS (BLS), variação mensal em milhares' } : null,
      desemprego: ultimo(desemprego) && { ...ultimo(desemprego), fonte: 'FRED · UNRATE (BLS)' },
      pib: pibEua?.length ? { ...pibEua.at(-1), historico: pibEua.slice(-4), fonte: 'FRED · A191RL1Q225SBEA (BEA), trimestre anualizado' } : null,
      hipoteca30: hipoteca?.length ? { ...hipoteca.at(-1), serie: hipoteca.slice(-60), fonte: 'FRED · MORTGAGE30US (Freddie Mac, semanal)' } : null,
      nasdaq: nasdaq?.length ? { ...nasdaq.at(-1), serie: nasdaq.slice(-300), fonte: 'FRED · NASDAQCOM' } : null,
      vix: vix?.length ? { ...vix.at(-1), serie: vix.slice(-300), fonte: 'FRED · VIXCLS (Cboe)' } : null,
      ust30: ust30?.length ? { ...ust30.at(-1), serie: ust30.slice(-300), fonte: 'FRED · DGS30 (Treasury de 30 anos)' } : null,
      spread10x2: spread102?.length ? { ...spread102.at(-1), serie: spread102.slice(-300), fonte: 'FRED · T10Y2Y (10 anos menos 2 anos, pp)' } : null,
      // Mediana do dot plot por ano de fim (publicada a cada reunião com projeções: mar, jun, set, dez).
      dotPlot: dotPlot?.length ? { pontos: dotPlot.slice(-4), fonte: 'FRED · FEDTARMD (Fed, Summary of Economic Projections, mediana)' } : null,
      ouro: ouro?.length ? { ...ouro.at(-1), serie: ouro.slice(-300), fonte: 'Yahoo Finance · ouro futuro COMEX (GC=F), US$/onça' } : null,
      bitcoin: bitcoin?.length ? { ...bitcoin.at(-1), serie: bitcoin.slice(-300), fonte: 'FRED · CBBTCUSD (Coinbase, US$)' } : null,
      // Condições financeiras e crédito: spreads em pp sobre o Treasury (option-adjusted).
      highYield: hy?.length ? { ...hy.at(-1), serie: hy.slice(-300), fonte: 'FRED · BAMLH0A0HYM2 (ICE BofA US High Yield, OAS, pp)' } : null,
      grauInvestimento: ig?.length ? { ...ig.at(-1), serie: ig.slice(-300), fonte: 'FRED · BAMLC0A0CM (ICE BofA US Corporate, OAS, pp)' } : null,
      creditoEmergente: emCorp?.length ? { ...emCorp.at(-1), serie: emCorp.slice(-300), fonte: 'FRED · BAMLEMCBPIOAS (ICE BofA Emerging Markets Corporate Plus, OAS, pp)' } : null,
      implicita5: be5?.length ? { ...be5.at(-1), fonte: 'FRED · T5YIE (inflação implícita de 5 anos, Treasury menos TIPS)' } : null,
      implicita10: be10?.length ? { ...be10.at(-1), fonte: 'FRED · T10YIE (inflação implícita de 10 anos)' } : null,
      juroReal10: tips10?.length ? { ...tips10.at(-1), serie: tips10.slice(-300), fonte: 'FRED · DFII10 (TIPS de 10 anos, juro real)' } : null,
      premioPrazo10: premioPrazo?.length ? { ...premioPrazo.at(-1), fonte: 'FRED · THREEFYTP10 (prêmio de prazo de 10 anos, modelo Kim-Wright do Fed)' } : null,
      nfci: nfci?.length ? { ...nfci.at(-1), fonte: 'FRED · NFCI (Chicago Fed; abaixo de zero = condições mais frouxas que a média)' } : null,
      pedidosSeguro: pedidos?.length ? { ...pedidos.at(-1), media4: pedidos.slice(-4).reduce((t, x) => t + x.valor, 0) / Math.min(4, pedidos.length), fonte: 'FRED · ICSA (pedidos iniciais de seguro-desemprego, semanal)' } : null,
      vagas: jolts?.length ? { ...jolts.at(-1), fonte: 'FRED · JTSJOL (BLS JOLTS, vagas abertas, milhares)' } : null,
      balancoFed: fedBalanco?.length ? { ...fedBalanco.at(-1), anoAntes: fedBalanco.filter((x) => x.data <= menosDias(fedBalanco.at(-1).data, 365)).at(-1) || null, fonte: 'FRED · WALCL (ativos totais do Fed, US$ milhões)' } : null,
      dolarGlobal: dolarGlobal?.length ? { ...dolarGlobal.at(-1), mes: fimDoMesAnterior(dolarGlobal, dolarGlobal.at(-1).data), serie: dolarGlobal.slice(-300), fonte: 'FRED · DTWEXBGS (índice amplo do dólar, Fed)' } : null,
      bce: bce?.length ? { ...bce.at(-1), fonte: 'FRED · ECBDFR (BCE, taxa de depósito)' } : null,
      bund10: bund10?.length ? { ...bund10.at(-1), fonte: 'FRED · IRLTLT01DEM156N (OCDE, Bund de 10 anos, média mensal)' } : null,
      michigan: michigan?.length ? { ...michigan.at(-1), fonte: 'FRED · UMCSENT (confiança do consumidor, Universidade de Michigan)' } : null,
      // Commodities que mexem em Vale, Petrobras, agro e no real.
      minerio: minerio?.length ? { ...minerio.at(-1), serie: minerio.slice(-300), mes: fimDoMesAnterior(minerio, minerio.at(-1).data), anoAntes: minerio.filter((x) => x.data <= menosDias(minerio.at(-1).data, 365)).at(-1) || null, fonte: 'Yahoo Finance · minério de ferro 62% Fe CFR China (TIO=F, SGX), US$/t' } : null,
      cobre: cobre?.length ? { ...cobre.at(-1), serie: cobre.slice(-300), mes: fimDoMesAnterior(cobre, cobre.at(-1).data), fonte: 'Yahoo Finance · cobre futuro COMEX (HG=F), US$/libra' } : null,
      soja: soja?.length ? { ...soja.at(-1), serie: soja.slice(-300), mes: fimDoMesAnterior(soja, soja.at(-1).data), fonte: 'Yahoo Finance · soja futura CBOT (ZS=F), centavos de US$/bushel' } : null,
    },
  };

  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  fs.writeFileSync(SAIDA, JSON.stringify(saida));
  console.log(`\n  gravado ${path.relative(RAIZ, SAIDA)} · ${falhas.length} fonte(s) com falha`);

  if (publicar) {
    const u = process.env.SUPABASE_URL, k = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!u || !k) throw new Error('Sem Supabase configurado para publicar.');
    const r = await fetch(`${u}/rest/v1/sx_base?on_conflict=id`, {
      method: 'POST',
      headers: { apikey: k, Authorization: `Bearer ${k}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ id: 'bw:macro', payload: saida, atualizado_em: new Date().toISOString() }),
    });
    if (!r.ok) throw new Error(`Supabase HTTP ${r.status}`);
    console.log('  publicado em sx_base · bw:macro');
  }
  return saida;
}

principal().catch((e) => { console.error(`\n  ${e.message}\n`); process.exit(1); });
