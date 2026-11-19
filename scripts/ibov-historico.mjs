// Ibovespa no tempo, para a página #/ibovespa do site (pedido do dono, 18/11/2026: "um gráfico de ibov, podendo
// tirar as maiores, como petro, vale, e também gráfico de P/L do ibov, com média ou mediana; ambos com o máximo
// de tempo possível").
//
//   npm run ibov:historico          grava historico/ibov/ibov.json (no deploy pela GERADOS_PASTAS)
//   IBOV_SAIDA=<arquivo>            grava em outro lugar (ensaio)
//
// O QUE É OFICIAL E O QUE É ESTIMADO
// - O Ibovespa é o da B3, dia a dia desde 1995 (historico/precos/IBOV.json, de scripts/historico-precos.mjs).
// - "Sem as maiores" parte do Ibovespa oficial e tira, a cada pregão, a parte das empresas escolhidas:
//   r_sem = (r_ibov − Σ peso_i × r_i) / (1 − Σ peso_i), com o peso no fechamento anterior. O erro fica só no
//   peso estimado dessas empresas. r_i é retorno total (o Ibovespa é índice de retorno total: reinveste os
//   proventos), com o provento no pregão ex, na escala de hoje, e o JCP líquido do IR.
// - O peso é ESTIMADO: a carteira teórica de hoje (cache/simulador-indices.json, pesos oficiais da B3), com a
//   quantidade de hoje de cada papel (peso / preço) e o preço de cada dia. Exato no dia da carteira. Conferido
//   em 18/11/2026 contra os pesos publicados pela B3 em três carteiras (CONFERENCIA): erro médio de 0,68 ponto,
//   o pior a Vale em ago/2018 (15,3% estimado contra 12,9%, o bloco de controle ainda fora do free float), e de
//   jan/2019 em diante tudo a até 1,4 ponto. Três outras contas foram testadas e erraram mais: a quantidade de
//   cada ano pelo formulário de referência da CVM (Vale e Petrobras certas, Itaú e Bradesco até 3,1 pontos
//   acima, porque as empresas que já saíram do índice não entram na soma), a mesma por empresa com as ações no
//   tempo (erro médio 1,2) e o formulário só no numerador (0,94, Petrobras 2 pontos abaixo). Por isso a linha
//   estimada começa em INICIO_SEM, o primeiro ano em que a conferência fecha em menos de 2 pontos; antes de
//   2018 havia ainda a VALE5, e antes de 2014 a B3 pesava pela liquidez.
// - P/L: a soma do valor de mercado sobre a soma do lucro de 12 meses das empresas da carteira de hoje, as duas no
//   free float de hoje: P/L = Σ φ × valor / Σ φ × lucro, com φ = peso oficial de hoje / valor de mercado de hoje.
//   Valor e lucro de cada mês são os do P/L de cada ação (multiplosNoTempo, com os prazos de entrega da CVM e a
//   quantidade de ações no tempo), com o lucro NEGATIVO quando há prejuízo (opção `comBases`). Hoje dá o mesmo
//   número do painel da BW (cache/bw-macro.json, Σ peso × lucro/valor com os pesos oficiais). No passado, um erro
//   na quantidade de ações de uma empresa mexe só no peso dela, não no lucro: a conta anterior, Σ peso × lucro/
//   valor com o peso pela quantidade de hoje, punha a Eletrobras de 2013 com −147% de lucro sobre valor (o dobro
//   do real) e um papel de 1% mudava o P/L do mês em um terço.
//   TRAVA: empresa com mais de 3 vezes o peso de hoje num mês com P/L (e mais de 15%) fica fora, contra erro de
//   quantidade de ações no tempo. Foi o caso da Eneva até 18/11/2026: o formulário da CVM dela tinha erro em 2013 e
//   2015 e ela saía com 84% do índice antes de 2016 (corrigido em scripts/_acoes-no-tempo.mjs, FORMULARIO_CONFERIDO;
//   desde então a trava não dispara em mês nenhum da série). Mês com pouca cobertura não conta: sem os bancos, a fatia
//   da Vale passa de 3 vezes a de hoje sem erro nenhum, e o mês já fica sem P/L.
//   Empresa que trocou de CNPJ (ANTECESSOR_COM_OUTRO_CNPJ: Ambev, TIM, Rumo, Natura, Petz) fica fora até seis
//   meses depois da troca: antes dela o lucro do CNPJ de hoje é o da casca, não o da empresa listada (a Ambev
//   S.A. de 2012 lucrou quase nada e punha o P/L de abr/2013 de 12,8 em 20,5).
//   Lucro agregado zero ou negativo quebra a linha; mês com menos de 70% da carteira de hoje com lucro conhecido
//   também (de jul/2013 a fev/2014 os bancos ficam sem base de 12 meses na CVM e o P/L ia de 20 para 27 a 36 sem
//   eles). Começa no primeiro mês em que nove dos doze seguintes passam de 70%. Média harmônica e mediana pela
//   mesma `estatisticas` do P/L de cada ação.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { consultarFundamentos } from '../api/_fundamentos.js';
import { multiplosNoTempo, estatisticas } from '../api/_indicadores.js';
import { contagensDaCvm, acoesNoTempo, ANTECESSOR_COM_OUTRO_CNPJ, chaveCnpj } from './_acoes-no-tempo.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const SAIDA = process.env.IBOV_SAIDA ? path.resolve(process.env.IBOV_SAIDA) : path.join(RAIZ, 'historico', 'ibov', 'ibov.json');
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const ler = (arq) => JSON.parse(fs.readFileSync(arq, 'utf8'));

/** A linha "sem as maiores" começa aqui: de jan/2019 em diante a conferência dos pesos fecha em menos de 2 pontos. */
export const INICIO_SEM = '2019-01-02';
/** Quantas empresas (as de maior peso hoje) podem sair do índice no gráfico. */
export const EMPRESAS_NO_GRAFICO = 10;
/** Pesos publicados pela B3 (participação no começo da carteira), para conferir a estimativa. */
export const CONFERENCIA = [
  { d: '2018-08-31', fonte: 'carteira de set-dez/2018', pesos: { VALE: 12.886, PETR: 11.130, ITUB4: 10.443, BBDC4: 7.181, ABEV: 6.421 } },
  { d: '2019-01-04', fonte: 'carteira de jan-abr/2019', pesos: { VALE: 10.857, PETR: 11.862, ITUB4: 10.797, BBDC4: 8.463, ABEV: 4.857 } },
  { d: '2026-01-02', fonte: 'carteira de jan-abr/2026', pesos: { VALE: 11.422, PETR: 9.862, ITUB4: 8.421 } },
];

export const empresaDe = (ticker) => String(ticker).replace(/\d+$/, '');
/** Cobertura mínima do mês: quanto da carteira de hoje tem lucro conhecido. */
export const COBERTURA_MINIMA = 0.7;

/** "AAAA-MM" somado de n meses. */
export function somarMeses(mes, n) {
  const [a, m] = mes.slice(0, 7).split('-').map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/** Meses em que a empresa fica fora do P/L por troca de CNPJ: de `de` (ou do começo) até seis meses depois de `ate`. */
export function foraPorTroca(antecessor, mes) {
  if (!antecessor?.ate) return false;
  return mes <= somarMeses(antecessor.ate, 6) && (!antecessor.de || mes >= antecessor.de.slice(0, 7));
}

/** Primeiro mês em que ao menos nove dos doze seguintes têm a cobertura mínima (ou -1). */
export function inicioDoPl(cobertura, minimo = COBERTURA_MINIMA) {
  return cobertura.findIndex((_, k) => k + 12 <= cobertura.length && cobertura.slice(k, k + 12).filter((c) => c >= minimo).length >= 9);
}

/** Índice do último pregão até a data (ou -1). */
export function indiceAte(datas, d) {
  let lo = 0; let hi = datas.length - 1; let k = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (datas[m] <= d) { k = m; lo = m + 1; } else hi = m - 1; }
  return k;
}

/**
 * Peso de cada papel em cada pregão, com a quantidade de hoje: quantidade = peso de hoje / preço de hoje, e o peso
 * do dia é quantidade × preço do dia sobre a soma dos papéis com preço nele. `papeis`: [{ W, i0, c }] (peso de
 * hoje em fração, índice do primeiro pregão da série e o preço ajustado); devolve uma Float64Array por papel
 * (NaN onde ele não tem preço) e, por pregão, quanto do peso de hoje tinha preço (`cobertura`).
 */
export function pesosComQuantidadeDeHoje(papeis, T) {
  const Q = papeis.map((p) => { const cT = p.c[T - p.i0]; return cT > 0 ? p.W / cT : null; });
  const pesos = papeis.map(() => new Float64Array(T + 1).fill(NaN));
  const cobertura = new Float64Array(T + 1);
  for (let i = 0; i <= T; i++) {
    let tot = 0; let cob = 0;
    const v = papeis.map((p, k) => { const c = i >= p.i0 ? p.c[i - p.i0] : null; if (!(Q[k] && c > 0)) return null; cob += p.W; return Q[k] * c; });
    for (const x of v) if (x != null) tot += x;
    cobertura[i] = cob;
    if (tot > 0) v.forEach((x, k) => { if (x != null) pesos[k][i] = x / tot; });
  }
  return { pesos, cobertura };
}

/**
 * Proventos de um papel por pregão ex, na escala de hoje: { índice do pregão: valor }. O Fundamentus dá o valor
 * na escala da data com; a escala de hoje sai da razão ajustado / bruto da própria série. JCP líquido do IR
 * (15% até 2025, 17,5% desde 2026). Subscrição não é dinheiro e fica de fora.
 */
export function proventosPorPregao({ prov, datas, b, c, i0 }) {
  const por = {};
  if (!prov?.d) return por;
  for (let k = 0; k < prov.d.length; k++) {
    const tipo = String(prov.t?.[k] || '');
    if (/SUBSCRI/.test(tipo)) continue;
    const dc = prov.d[k];
    const iCom = indiceAte(datas, dc);
    const iEx = iCom + 1;
    const j = iCom - i0;
    if (iCom < 0 || j < 0 || j >= c.length || !(b[j] > 0 && c[j] > 0) || iEx - i0 >= c.length) continue;
    let v = Number(prov.v[k]);
    if (!(v > 0)) continue;
    if (tipo === 'JCP') v *= dc >= '2026-01-01' ? 0.825 : 0.85;
    por[iEx] = (por[iEx] || 0) + v * (c[j] / b[j]);
  }
  return por;
}

/** Retorno de um dia "sem" um conjunto de empresas, pelo retorno oficial e pela parte delas (peso do fechamento anterior). */
export function retornoSem(rIbov, partes) {
  let peso = 0; let contrib = 0;
  for (const p of partes) { if (!fin(p.w) || !fin(p.r)) continue; peso += p.w; contrib += p.w * p.r; }
  if (peso >= 0.95) return null;
  return (rIbov - contrib) / (1 - peso);
}

/**
 * P/L agregado: soma dos valores sobre soma dos lucros (`a` = φ × valor, `e` = φ × lucro, prejuízo negativo). Null
 * quando o lucro agregado não é positivo. TRAVA: quem passa de 3 vezes o peso de hoje (`W`) no mês, e de 15%, sai
 * e vai em `fora`.
 */
export function plAgregado(itens) {
  let validos = itens.filter((x) => fin(x.a) && x.a > 0 && fin(x.e));
  const somaA = validos.reduce((s, x) => s + x.a, 0);
  const fora = somaA > 0 ? validos.filter((x) => x.a / somaA > Math.max(3 * (x.W || 0), 0.15)) : [];
  if (fora.length) validos = validos.filter((x) => !fora.includes(x));
  const a = validos.reduce((s, x) => s + x.a, 0);
  const e = validos.reduce((s, x) => s + x.e, 0);
  return { pl: a > 0 && e > 0 ? a / e : null, lucroSobreValor: a > 0 ? e / a : null, usados: validos, fora };
}

/** Nome curto das empresas, o do site ("Petrobras", "Itaú Unibanco"), lido do pacote do dia. */
function nomesDoSite() {
  const nomes = {};
  try {
    const s = fs.readFileSync(path.join(RAIZ, 'research', 'dados.js'), 'utf8');
    for (const m of s.matchAll(/"t":"([A-Z0-9]+)","n":"([^"]+)"/g)) nomes[m[1]] ||= m[2];
  } catch { /* fica o nome do pregão */ }
  return nomes;
}

async function principal() {
  const inicio = Date.now();
  const precos = ler(path.join(CACHE, 'historico-precos.json'));
  const datas = precos.datas;
  const ibovArq = ler(path.join(RAIZ, 'historico', 'precos', 'IBOV.json'));
  const carteira = ler(path.join(CACHE, 'simulador-indices.json')).indices.IBOV;
  const universo = ler(path.join(CACHE, 'universo.json'));
  const proventos = ler(path.join(CACHE, 'simulador-proventos.json')).series || {};
  const T = indiceAte(datas, carteira.data);
  if (T < 0) throw new Error(`a carteira de ${carteira.data} não está no calendário`);
  const ANO = Number(datas[datas.length - 1].slice(0, 4));
  const nomes = nomesDoSite();

  // Papéis da carteira de hoje com preço longo.
  const semPreco = [];
  const papeis = [];
  for (const p of carteira.papeis) {
    const s = precos.series[p.ticker];
    if (!s || !(s.c[T - s.i] > 0)) { semPreco.push(p.ticker); continue; }
    papeis.push({ t: p.ticker, emp: empresaDe(p.ticker), W: p.peso / 100, i0: s.i, b: s.b, c: s.c, prov: proventosPorPregao({ prov: proventos[p.ticker], datas, b: s.b, c: s.c, i0: s.i }) });
  }
  const { pesos } = pesosComQuantidadeDeHoje(papeis, T);
  const pesoHojeEmp = {};
  for (const p of papeis) pesoHojeEmp[p.emp] = (pesoHojeEmp[p.emp] || 0) + p.W;
  // Chave com dígito é um papel (BBDC4); sem dígito, a empresa inteira (PETR = PETR3 + PETR4).
  const pesoEmp = (emp, i) => papeis.reduce((a, p, k) => ((/\d$/.test(emp) ? p.t === emp : p.emp === emp) && fin(pesos[k][i]) ? a + pesos[k][i] : a), 0);

  // Conferência contra os pesos publicados.
  const conferencia = CONFERENCIA.map((c) => {
    const i = indiceAte(datas, c.d);
    return { d: c.d, fonte: c.fonte, empresas: Object.fromEntries(Object.entries(c.pesos).map(([emp, w]) => [emp, { oficial: w, estimado: Math.round(pesoEmp(emp, i) * 1e5) / 1e3 }])) };
  });

  // As maiores de hoje: peso no fechamento e retorno total de cada pregão, do INICIO_SEM em diante.
  const i0 = indiceAte(datas, INICIO_SEM);
  const top = Object.entries(pesoHojeEmp).sort((a, b) => b[1] - a[1]).slice(0, EMPRESAS_NO_GRAFICO).map(([emp]) => emp);
  const retPapel = (p, i) => {
    const a = p.c[i - 1 - p.i0]; const v = p.c[i - p.i0];
    if (!(a > 0 && v > 0)) return null;
    return (v + (p.prov[i] || 0)) / a - 1;
  };
  const empresas = top.map((emp) => {
    const doGrupo = papeis.map((p, k) => ({ p, k })).filter((x) => x.p.emp === emp);
    const w = []; const r = [];
    for (let i = i0; i <= T; i++) {
      const wi = doGrupo.reduce((a, x) => (fin(pesos[x.k][i]) ? a + pesos[x.k][i] : a), 0);
      w.push(wi > 0 ? Math.round(wi * 1e5) : null);
      // Retorno do dia: os papéis da empresa pelo peso de cada um no fechamento anterior.
      let pa = 0; let ra = 0;
      for (const x of doGrupo) { const wa = pesos[x.k][i - 1]; const ri = retPapel(x.p, i); if (fin(wa) && wa > 0 && fin(ri)) { pa += wa; ra += wa * ri; } }
      r.push(pa > 0 ? Math.round((ra / pa) * 1e6) : null);
    }
    const principal = doGrupo.map((x) => x.p).sort((a, b) => b.W - a.W)[0];
    return { id: emp, nome: nomes[principal.t] || universo.empresas?.[emp]?.nome || emp, tickers: doGrupo.map((x) => x.p.t), pesoHoje: Math.round(pesoHojeEmp[emp] * 1e5) / 1e3, w, r };
  });

  // P/L do índice, mês a mês: o lucro de 12 meses de cada empresa (o mesmo multiplosNoTempo do P/L de cada ação).
  const bruto = ler(path.join(CACHE, 'historico-balancos.json'));
  const catalogo = ler(path.join(CACHE, 'empresas-b3.json'));
  const cnpjDe = {};
  for (const e of catalogo.empresas || []) if (e.cnpj && e.prefixo) cnpjDe[e.prefixo] = chaveCnpj(e.cnpj);
  const cvm = contagensDaCvm({ cache: CACHE, desde: 2010, ate: ANO });
  const porEmp = {};
  for (const emp of Object.keys(pesoHojeEmp)) {
    const linha = universo.empresas?.[emp];
    const s = linha?.ticker ? precos.series[linha.ticker] : null;
    if (!s?.c?.length || !bruto.empresas?.[emp]) continue;
    const preco = { d: datas.slice(s.i, s.i + s.c.length), b: s.b, c: s.c };
    const fundamentos = await consultarFundamentos(emp, { base: bruto });
    if (!fundamentos?.encontrado) continue;
    const acoes = acoesNoTempo({ cnpj: cnpjDe[emp], preco, acoesHoje: linha.acoes, cvm, ref: linha.dataPreco || universo.dataPreco, antecessor: ANTECESSOR_COM_OUTRO_CNPJ[linha.ticker] || null });
    const mt = multiplosNoTempo({ fundamentos, mercadoHoje: { valorDeMercado: linha.valorDeMercado, precoEm: universo.dataPreco, financeira: !!linha.financeira }, precoAjustado: { d: preco.d, c: preco.c }, proventos: null, anos: ANO - 2010 + 1, acoes, comBases: true });
    const troca = ANTECESSOR_COM_OUTRO_CNPJ[linha.ticker] || null;
    const vm = {}; const lucro = {};
    mt.datas.forEach((d, k) => {
      const mes = d.slice(0, 7);
      if (!(mt.vm[k] > 0) || !fin(mt.lucro[k]) || foraPorTroca(troca, mes)) return;
      vm[mes] = mt.vm[k]; lucro[mes] = mt.lucro[k];
    });
    // φ: o peso oficial de hoje sobre o valor de mercado de hoje (o último ponto da série é o pregão da carteira).
    const vmHoje = mt.vm[mt.vm.length - 1] > 0 ? mt.vm[mt.vm.length - 1] : linha.valorDeMercado;
    if (vmHoje > 0) porEmp[emp] = { vm, lucro, phi: pesoHojeEmp[emp] / vmHoje };
  }
  const meses = [];
  for (let i = 0; i <= T; i++) {
    const proximo = i < T ? datas[i + 1] : null;
    if (datas[i] >= '2010-01-01' && (i === T || proximo.slice(0, 7) !== datas[i].slice(0, 7))) meses.push(i);
  }
  // `motivo` de cada mês sem P/L: 'cobertura' (menos de COBERTURA_MINIMA da carteira de hoje com lucro) ou 'negativo'.
  const pl = { d: [], v: [], cobertura: [], motivo: [] };
  const travadas = {};
  for (const i of meses) {
    const mes = datas[i].slice(0, 7);
    const itens = Object.entries(porEmp).filter(([, x]) => x.vm[mes] > 0 && fin(x.lucro[mes]))
      .map(([emp, x]) => ({ emp, W: pesoHojeEmp[emp], a: x.phi * x.vm[mes], e: x.phi * x.lucro[mes] }));
    const r = plAgregado(itens);
    const cobHoje = r.usados.reduce((s2, x) => s2 + x.W, 0);
    const v = cobHoje >= COBERTURA_MINIMA ? r.pl : null;
    if (v != null) for (const x of r.fora) (travadas[x.emp] ||= []).push(mes);
    if (process.env.IBOV_MES === mes) {
      const somaA = r.usados.reduce((s2, x) => s2 + x.a, 0) || 1;
      console.log(`  ${mes}: P/L ${v?.toFixed(2) ?? '—'} (cobertura ${(cobHoje * 100).toFixed(0)}%), lucro sobre valor ${((r.lucroSobreValor || 0) * 100).toFixed(2)}%${r.fora.length ? `; fora: ${r.fora.map((x) => x.emp).join(', ')}` : ''}`);
      for (const x of [...r.usados].sort((p, q) => q.a - p.a).slice(0, 25)) console.log(`    ${x.emp.padEnd(5)} peso ${(x.a / somaA * 100).toFixed(2)}%  lucro/valor ${(x.e / x.a * 100).toFixed(2)}%  P/L ${x.e > 0 ? (x.a / x.e).toFixed(1) : '—'}  parte do lucro ${(x.e / somaA * 100).toFixed(3)}`);
    }
    pl.d.push(datas[i]); pl.v.push(v != null ? Math.round(v * 1e4) / 1e4 : null); pl.cobertura.push(Math.round(cobHoje * 1e3) / 1e3);
    pl.motivo.push(v != null ? null : cobHoje < COBERTURA_MINIMA ? 'cobertura' : 'negativo');
  }
  if (process.env.IBOV_COBERTURA) console.log(pl.d.map((d, k) => `${d.slice(0, 7)} ${(pl.cobertura[k] * 100).toFixed(0)}% ${pl.v[k] != null ? pl.v[k].toFixed(1) : '—'}`).join('\n'));
  // Do primeiro mês em que a cobertura se firma, a partir do primeiro com número.
  let k0 = inicioDoPl(pl.cobertura);
  while (k0 >= 0 && k0 < pl.v.length && pl.v[k0] == null) k0++;
  for (const k of ['d', 'v', 'cobertura', 'motivo']) pl[k] = pl[k].slice(Math.max(0, k0));
  pl.estatisticas = estatisticas(pl.v, { harmonica: true });
  pl.travadas = Object.fromEntries(Object.entries(travadas).filter(([, m]) => m.some((x) => x >= pl.d[0]?.slice(0, 7))).map(([emp, m]) => [emp, [m[0], m[m.length - 1], m.length]]));

  const bw = (() => { try { return ler(path.join(CACHE, 'bw-macro.json')).bolsa?.valuation || null; } catch { return null; } })();
  const ibov = ibovArq.c.slice(0, T - ibovArq.i + 1).map((v) => (fin(v) ? Math.round(v * 100) / 100 : null));
  const saida = {
    geradoEm: new Date().toISOString(),
    fonte: 'B3 · Ibovespa diário e carteira teórica do dia; CVM · demonstrações (lucro de 12 meses) e quantidade de ações; proventos do Fundamentus',
    carteira: { data: carteira.data, papeis: carteira.papeis.length, semPreco },
    datas: datas.slice(ibovArq.i, T + 1),
    oficial: ibov,
    sem: { inicio: datas[i0], k0: i0 - ibovArq.i, empresas },
    pl,
    conferencia,
    referenciaPl: bw ? { data: bw.data, pl: bw.pl } : null,
  };
  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  const texto = JSON.stringify(saida);
  fs.writeFileSync(`${SAIDA}.parcial`, texto);
  fs.renameSync(`${SAIDA}.parcial`, SAIDA);

  console.log(`\n  Ibovespa no tempo: carteira de ${carteira.data}, ${papeis.length} papéis com preço${semPreco.length ? ` (sem preço: ${semPreco.join(', ')})` : ''}`);
  console.log('  Conferência do peso estimado contra o publicado pela B3 (pontos percentuais):');
  for (const c of conferencia) console.log(`    ${c.d} ${Object.entries(c.empresas).map(([e, x]) => `${e} ${x.oficial.toFixed(2)} x ${x.estimado.toFixed(2)}`).join(' · ')}`);
  console.log(`  Sem as maiores: desde ${datas[i0]}, ${top.length} empresas (${empresas.map((e) => `${e.id} ${e.pesoHoje.toFixed(1)}%`).join(', ')})`);
  const ult = pl.v.length - 1;
  console.log(`  P/L: ${pl.d[0]} a ${pl.d[ult]}, ${pl.v.filter(fin).length} de ${pl.v.length} meses com P/L; hoje ${pl.v[ult]?.toFixed(2)} (painel da BW: ${bw?.pl?.toFixed(2) ?? '—'}); média harmônica ${pl.estatisticas?.media?.toFixed(2)}, mediana ${pl.estatisticas?.mediana?.toFixed(2)}`);
  for (const [emp, [de, ate, n]] of Object.entries(pl.travadas)) console.log(`  P/L: ${emp} fora em ${n} meses, de ${de} a ${ate} (peso estimado acima de 3 vezes o de hoje)`);
  console.log(`  Ibovespa oficial desde ${datas[ibovArq.i]}; ${(texto.length / 1e3).toFixed(0)} KB em ${path.relative(RAIZ, SAIDA)} (${((Date.now() - inicio) / 1000).toFixed(1)} s)\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
}
