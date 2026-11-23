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
//   r_sem = (r_ibov − Σ peso_i × r_i) / (1 − Σ peso_i), com o peso no fechamento anterior: é o retorno do resto do
//   índice, o que as outras empresas fizeram (o "S&P 493" daqui). O erro fica só no peso dessas empresas. r_i é
//   retorno total (o Ibovespa é índice de retorno total: reinveste os proventos), com o provento no pregão ex, na
//   escala de hoje, e o JCP líquido do IR.
// - O peso vem das CARTEIRAS PUBLICADAS pela B3 (desde 19/11/2026; antes era a carteira de hoje levada ao passado
//   pelo preço, conferida só de 2019 em diante): dados/ibov-carteiras.json, as páginas da carteira teórica guardadas
//   pelo Internet Archive de jan/2004 a mar/2021 (scripts/ibov-carteiras.mjs, que roda à mão), e a carteira de hoje
//   (cache/simulador-indices.json). Entre uma carteira e o pregão de cada dia, a participação publicada é rolada pelo
//   retorno do papel contra o do índice (`rolarPeso`): retorno TOTAL até 2013, quando a B3 reinvestia o provento na
//   própria ação ("quantidade teórica sujeita a alterações no caso de distribuição de proventos", nota das páginas
//   de 2004 a 2013), e PREÇO de 2014 em diante, quando o provento vai para o redutor do índice. As duas regras foram
//   escolhidas medindo: em pares de páginas do mesmo quadrimestre, a de retorno total acerta a Vale de 2012 (10,23
//   contra 10,38 publicado; pelo preço, 9,91) e a de preço acerta o Itaú de 2016 (11,25 contra 11,36; pelo total,
//   11,56). Erro no mesmo quadrimestre: mediana de 0,02 ponto, p90 de 0,13. Quadrimestre sem cópia (`planoDasCarteiras`):
//   as carteiras vizinhas roladas, a anterior para a frente e a seguinte para trás, com fração pela distância. Medido
//   tirando cada quadrimestre que tem cópia: mediana de 0,3 ponto, p90 de 1,3, e até 5 pontos antes de 2014, quando
//   a B3 pesava pela liquidez e a Petrobras ia de 23% para 16% numa troca de carteira (jan/2008). A conferência
//   sai a cada rodada (`sem.conferencia`). Antes de 2004 não há cópia da carteira: a linha começa ali.
// - Papéis antigos (VALE5, ELET6, EMBR4...) sem série no histórico longo vêm de dados/ibov-papeis-antigos.json, o
//   preço como negociado do COTAHIST, ajustado pelos eventos da mesma empresa (a série dela no histórico longo), com
//   o provento por ação dela (a VALE5 recebia o mesmo que a VALE3).
// - P/L: a soma do valor de mercado sobre a soma do lucro de 12 meses das empresas da carteira de hoje, as duas no
//   free float de hoje: P/L = Σ φ × valor / Σ φ × lucro, com φ = peso oficial de hoje / valor de mercado de hoje.
//   Valor e lucro de cada mês são os do P/L de cada ação (multiplosNoTempo, com os prazos de entrega da CVM e a
//   quantidade de ações no tempo), com o lucro NEGATIVO quando há prejuízo (opção `comBases`). Hoje dá o mesmo
//   número do painel da BW (cache/bw-macro.json, Σ peso × lucro/valor com os pesos oficiais). No passado, um erro
//   na quantidade de ações de uma empresa mexe só no peso dela, não no lucro: a conta anterior, Σ peso × lucro/
//   valor com o peso pela quantidade de hoje, punha a Eletrobras de 2013 com −147% de lucro sobre valor (o dobro
//   do real) e um papel de 1% mudava o P/L do mês em um terço.
//   TRAVA: empresa com mais de 5 vezes o peso de hoje no mês (e mais de 30%) fica fora, contra erro de quantidade de
//   ações no tempo. Foi o caso da Eneva até 18/11/2026: o formulário da CVM dela tinha erro em 2013 e 2015 e ela saía
//   com 84% do índice antes de 2016 (corrigido em scripts/_acoes-no-tempo.mjs, FORMULARIO_CONFERIDO). A trava era de
//   3 vezes e 15% e tirava a Vale de jul/2011 sem erro nenhum (28% da carteira de hoje a preço de 2011, com as outras
//   menores do que são hoje), e o mês ficava sem P/L; com 5 vezes e 30% ela não dispara em mês nenhum da série e
//   ainda pega erro de escala (10 vezes, mil vezes).
//   Empresa que trocou de CNPJ (ANTECESSOR_COM_OUTRO_CNPJ: Ambev, TIM, Rumo, Natura, Petz) fica fora até seis
//   meses depois da troca: antes dela o lucro do CNPJ de hoje é o da casca, não o da empresa listada (a Ambev
//   S.A. de 2012 lucrou quase nada e punha o P/L de abr/2013 de 12,8 em 20,5).
//   Lucro agregado zero ou negativo quebra a linha; mês com menos de 70% da carteira de hoje com lucro conhecido
//   também (de jul/2013 a fev/2014 os bancos ficam sem base de 12 meses na CVM e o P/L ia de 20 para 27 a 36 sem
//   eles). Começa no primeiro mês em que nove dos doze seguintes passam de 70%. Média harmônica e mediana pela
//   mesma `estatisticas` do P/L de cada ação.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { consultarFundamentos } from '../api/_fundamentos.js';
import { multiplosNoTempo, estatisticas, lucroDoAcionista, somarDias, PRAZO_DFP_DIAS } from '../api/_indicadores.js';
import { contagensDaCvm, acoesNoTempo, ANTECESSOR_COM_OUTRO_CNPJ, chaveCnpj } from './_acoes-no-tempo.mjs';
import { empresaDoPapel } from './ibov-carteiras.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const SAIDA = process.env.IBOV_SAIDA ? path.resolve(process.env.IBOV_SAIDA) : path.join(RAIZ, 'historico', 'ibov', 'ibov.json');
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const ler = (arq) => JSON.parse(fs.readFileSync(arq, 'utf8'));

/** Quantas empresas (as de maior peso hoje) podem sair do índice no gráfico. */
export const EMPRESAS_NO_GRAFICO = 10;
/** Até aqui o peso é rolado pelo retorno total (a B3 reinvestia o provento na ação); depois, pelo preço. */
export const FIM_DA_REGRA_ANTIGA = '2014-01-01';
/** Pesos publicados pela B3 em notícias (participação no começo da carteira), conferência de fora das cópias. */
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

/** Meses entre duas datas ISO (mês de `b` menos mês de `a`). */
const mesesEntre = (a, b) => (Number(b.slice(0, 4)) * 12 + Number(b.slice(5, 7))) - (Number(a.slice(0, 4)) * 12 + Number(a.slice(5, 7)));
/** Até quantos meses depois do fim do exercício o lucro dele vale no lugar dos 12 meses: até o exercício seguinte ser publicável. */
export const IDADE_MAXIMA_EXERCICIO_MESES = 15;

/**
 * Lucro do último exercício publicável na data (fim + prazo da DFP), para o mês em que a empresa não tem a base de
 * 12 meses do P/L: os bancos até 2013, que entregavam o trimestre só na demonstração individual (sem o 4T, que nasce
 * do exercício consolidado menos os trimestres), e todas as empresas de jul/2011 a fev/2012, quando o ITR de 2011 ainda
 * não fechava quatro trimestres e o exercício de 2010 já passava dos seis meses que a conta de cada ação aceita.
 * `anuais`: [{ fim, lucroLiquido, lucroControladores, lucroNaoControladores }]. Null sem exercício publicável recente.
 */
export function lucroDoUltimoExercicio(anuais, data, idadeMaxima = IDADE_MAXIMA_EXERCICIO_MESES) {
  let escolhido = null;
  for (const p of anuais || []) {
    if (!p?.fim || somarDias(p.fim, PRAZO_DFP_DIAS) > data) continue;
    const lucro = lucroDoAcionista(p);
    if (fin(lucro) && (!escolhido || p.fim > escolhido.fim)) escolhido = { fim: p.fim, lucro };
  }
  return escolhido && mesesEntre(escolhido.fim, data) <= idadeMaxima ? escolhido : null;
}

/**
 * O exercício anterior à base estruturada da CVM (o de 2009, que a DFP de 2010 traz como comparativo) somado à base do
 * histórico longo, por prefixo e só com o mesmo CNPJ: os períodos de antes vêm na frente. Pura. Fica fora do histórico
 * longo de propósito (ver `--so-anterior` em scripts/fundamentos.mjs): só o P/L do Ibovespa o lê.
 */
export function comExercicioAnterior(bruto, anterior) {
  if (!anterior?.empresas || !bruto?.empresas) return bruto;
  const empresas = { ...bruto.empresas };
  for (const [prefixo, e] of Object.entries(bruto.empresas)) {
    const ant = anterior.empresas[prefixo];
    if (!ant?.periodos?.length || ant.cnpj !== e.cnpj) continue;
    const primeiro = e.periodos?.[0]?.fim || '9999-12-31';
    const antes = ant.periodos.filter((p) => p.fim < primeiro);
    if (antes.length) empresas[prefixo] = { ...e, periodos: [...antes, ...e.periodos] };
  }
  return { ...bruto, empresas };
}

/** Índice do último pregão até a data (ou -1). */
export function indiceAte(datas, d) {
  let lo = 0; let hi = datas.length - 1; let k = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (datas[m] <= d) { k = m; lo = m + 1; } else hi = m - 1; }
  return k;
}

/** Quadrimestre de carteira de uma data ISO: 'AAAA-1' (jan a abr), 'AAAA-2' (mai a ago), 'AAAA-3' (set a dez). */
export const quadrimestreDe = (d) => `${d.slice(0, 4)}-${Math.ceil(Number(d.slice(5, 7)) / 4)}`;

/**
 * Pregão (índice em `datas`) do fechamento em que vale a participação publicada: o anterior à abertura a que ela se
 * refere (o pregão `ref` na página do dia; o primeiro do mês `ref` na do quadrimestre). -1 antes do calendário.
 */
export function pregaoDaCarteira(datas, carteira) {
  const abertura = carteira.tipo === 'quadrimestre' ? `${carteira.ref}-01` : carteira.ref;
  const k = indiceAte(datas, abertura);
  return k >= 0 && datas[k] === abertura ? k - 1 : k;
}

/**
 * De que carteiras sai o peso no fechamento de cada pregão k (o que vale para o pregão k + 1): a do mesmo quadrimestre
 * mais perto, rolada até k; no quadrimestre sem carteira, as duas vizinhas, a anterior rolada para a frente e a
 * seguinte para trás, com fração pela distância (no meio de um quadrimestre que falta sozinho, quase a média).
 * `ks`: pregão de cada carteira, em ordem; `qs`: o quadrimestre dela; `quadDoPregao(k)`: o da abertura seguinte a k.
 * Devolve, para cada k de k0 a T, a lista [[índice da carteira, fração]].
 */
export function planoDasCarteiras(ks, qs, quadDoPregao, k0, T) {
  const plano = [];
  let j = 0; // a primeira carteira com pregão depois de k
  for (let k = k0; k <= T; k++) {
    while (j < ks.length && ks[j] <= k) j++;
    const q = quadDoPregao(k);
    const ant = j > 0 && qs[j - 1] === q ? j - 1 : -1;
    const seg = j < ks.length && qs[j] === q ? j : -1;
    if (ant >= 0 || seg >= 0) {
      plano.push([[ant < 0 ? seg : seg < 0 ? ant : (ks[seg] - k < k - ks[ant] ? seg : ant), 1]]);
    } else if (j > 0 && j < ks.length) {
      const f = (k - ks[j - 1]) / (ks[j] - ks[j - 1]);
      plano.push([[j - 1, 1 - f], [j, f]]);
    } else plano.push([[j > 0 ? j - 1 : j, 1]]);
  }
  return plano;
}

/**
 * Participação publicada no pregão `k0` levada ao pregão `k`: w × (X[k] / X[k0]) / (I[k] / I[k0]), com X o índice de
 * retorno do papel (total até 2013, preço depois: ver o cabeçalho) e I o Ibovespa. Null sem preço numa das pontas.
 */
export function rolarPeso(w, X, I, k0, k) {
  if (!(w > 0)) return 0;
  const v = w * (X[k] / X[k0]) / (I[k] / I[k0]);
  return fin(v) ? v : null;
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
 * quando o lucro agregado não é positivo. TRAVA: quem passa de 5 vezes o peso de hoje (`W`) no mês, e de 30%, sai
 * e vai em `fora`.
 */
export function plAgregado(itens) {
  let validos = itens.filter((x) => fin(x.a) && x.a > 0 && fin(x.e));
  const somaA = validos.reduce((s, x) => s + x.a, 0);
  const fora = somaA > 0 ? validos.filter((x) => x.a / somaA > Math.max(5 * (x.W || 0), 0.3)) : [];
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

  // Papéis da carteira de hoje com preço longo: as empresas que dá para tirar do índice e o φ do P/L saem daqui.
  const semPreco = [];
  const papeis = [];
  for (const p of carteira.papeis) {
    const s = precos.series[p.ticker];
    if (!s || !(s.c[T - s.i] > 0)) { semPreco.push(p.ticker); continue; }
    papeis.push({ t: p.ticker, emp: empresaDe(p.ticker), W: p.peso / 100 });
  }
  const pesoHojeEmp = {};
  for (const p of papeis) pesoHojeEmp[p.emp] = (pesoHojeEmp[p.emp] || 0) + p.W;
  const top = Object.entries(pesoHojeEmp).sort((a, b) => b[1] - a[1]).slice(0, EMPRESAS_NO_GRAFICO).map(([emp]) => emp);

  // As carteiras publicadas (dados/ibov-carteiras.json) e a de hoje, cada uma no pregão do fechamento em que vale.
  // Duas no mesmo pregão: fica a página do dia, que diz o dia exato.
  const publicadas = ler(path.join(RAIZ, 'dados', 'ibov-carteiras.json')).ancoras || [];
  const hoje = { tipo: 'dia', ref: carteira.data, copia: null, pesos: Object.fromEntries(carteira.papeis.map((p) => [p.ticker, p.peso])), hoje: true };
  const quadDoPregao = (k) => quadrimestreDe(datas[Math.min(k + 1, datas.length - 1)]);
  // A página do quadrimestre diz o começo da carteira, mas a participação dela é de 0 a 5 pregões depois (medido contra
  // as páginas do dia: a de jan/2019 bate com o fechamento de 04/01, não com o de 28/12). Onde o quadrimestre tem a
  // página do dia, fica só ela.
  const candidatas = [...publicadas, hoje].map((x) => ({ ...x, k: pregaoDaCarteira(datas, x) })).filter((x) => x.k >= 0 && x.k <= T);
  const comDia = new Set(candidatas.filter((x) => x.tipo === 'dia').map((x) => quadDoPregao(x.k)));
  const carteiras = [];
  for (const a of candidatas.filter((x) => x.tipo === 'dia' || !comDia.has(quadDoPregao(x.k))).sort((x, y) => x.k - y.k)) {
    if (carteiras.length && carteiras[carteiras.length - 1].k === a.k) continue;
    carteiras.push(a);
  }
  const ks = carteiras.map((a) => a.k);
  const qs = carteiras.map((a) => quadDoPregao(a.k));
  const k0 = ks[0];
  const plano = planoDasCarteiras(ks, qs, quadDoPregao, k0, T);
  const Iarr = new Float64Array(datas.length).fill(NaN);
  for (let k = 0; k < datas.length; k++) { const v = ibovArq.c[k - ibovArq.i]; if (v > 0) Iarr[k] = v; }

  // Série de cada papel no calendário: índice de preço (P), de retorno total (X) e o retorno total do pregão (r). Vem do
  // histórico longo (com os antecessores emendados: ITAU4 no ITUB4) ou, para papel antigo de empresa que continua na
  // bolsa (VALE5, ELET6), do preço do COTAHIST ajustado pelos eventos da série da empresa, com o provento dela.
  const antigos = (() => { try { return ler(path.join(RAIZ, 'dados', 'ibov-papeis-antigos.json')).papeis || {}; } catch { return {}; } })();
  const herdado = {};
  for (const [t, s] of Object.entries(precos.series)) for (const h of s.h || []) herdado[h.t] ||= t;
  const indices = {};
  const indicesDe = (t) => {
    if (t in indices) return indices[t];
    const n = datas.length;
    const c = new Float64Array(n).fill(NaN);
    let base = precos.series[t] ? t : herdado[t] || null;
    let s = base ? precos.series[base] : null;
    if (s) {
      for (let j = 0; j < s.c.length; j++) if (s.c[j] > 0) c[s.i + j] = s.c[j];
    } else if (antigos[t]) {
      const ref = Object.entries(precos.series).filter(([x]) => empresaDoPapel(x) === empresaDoPapel(t)).sort((a, b) => b[1].c.length - a[1].c.length)[0];
      if (!ref) return (indices[t] = null);
      [base, s] = ref;
      const fator = (k) => { const j = k - s.i; return j >= 0 && j < s.c.length && s.b[j] > 0 && s.c[j] > 0 ? s.c[j] / s.b[j] : null; };
      let f = null;
      antigos[t].d.forEach((d, x) => {
        const k = indiceAte(datas, d);
        if (k < 0 || datas[k] !== d) return;
        f = fator(k) ?? f;
        if (f == null) for (let y = k; y < s.i + s.c.length && f == null; y++) f = fator(y);
        if (antigos[t].b[x] > 0 && f) c[k] = antigos[t].b[x] * f;
      });
    } else return (indices[t] = null);
    const pv = proventosPorPregao({ prov: proventos[base], datas, b: s.b, c: s.c, i0: s.i });
    const P = new Float64Array(n).fill(NaN); const X = new Float64Array(n).fill(NaN); const r = new Float64Array(n).fill(NaN);
    let ult = NaN; let p = NaN; let x = NaN;
    for (let k = 0; k < n; k++) {
      if (c[k] > 0) {
        if (ult > 0) { const rt = (c[k] + (pv[k] || 0)) / ult; p *= c[k] / ult; x *= rt; r[k] = rt - 1; } else { p = 1; x = 1; }
        ult = c[k];
      }
      P[k] = p; X[k] = x;
    }
    return (indices[t] = { P, X, r, base });
  };
  // Peso de um papel no fechamento k pelo plano: cada carteira rolada (retorno total na regra antiga, preço depois).
  const falhas = new Set();
  const pesoDoPapel = (t, k, linhas) => {
    let v = 0;
    for (const [ia, f] of linhas) {
      const a = carteiras[ia]; const w = a.pesos[t];
      if (!(w > 0)) continue;
      const s = indicesDe(t);
      const rolado = s ? rolarPeso(w / 100, datas[a.k] < FIM_DA_REGRA_ANTIGA ? s.X : s.P, Iarr, a.k, k) : null;
      if (rolado == null) { falhas.add(t); continue; }
      v += f * rolado;
    }
    return v;
  };
  const papeisDe = {};
  for (const a of carteiras) for (const t of Object.keys(a.pesos)) (papeisDe[empresaDoPapel(t)] ||= new Set()).add(t);
  const pesoDaEmpresa = (emp, k, linhas) => [...(papeisDe[emp] || [])].reduce((s2, t) => s2 + pesoDoPapel(t, k, linhas), 0);

  // As maiores de hoje: peso no fechamento e retorno total de cada pregão, desde a primeira carteira publicada.
  const empresas = top.map((emp) => {
    const doGrupo = [...(papeisDe[emp] || [])];
    const w = []; const r = [];
    let anterior = null;
    for (let k = k0; k <= T; k++) {
      const porPapel = doGrupo.map((t) => pesoDoPapel(t, k, plano[k - k0]));
      const wk = porPapel.reduce((a, b) => a + b, 0);
      w.push(wk > 0 ? Math.round(wk * 1e5) : null);
      // Retorno do dia: os papéis da empresa pelo peso de cada um no fechamento anterior.
      let pa = 0; let ra = 0;
      if (anterior) doGrupo.forEach((t, x) => { const ri = indicesDe(t)?.r[k]; if (anterior[x] > 0 && fin(ri)) { pa += anterior[x]; ra += anterior[x] * ri; } });
      r.push(pa > 0 ? Math.round((ra / pa) * 1e6) : null);
      anterior = porPapel;
    }
    const tickersHoje = papeis.filter((p) => p.emp === emp).sort((a, b) => b.W - a.W).map((p) => p.t);
    return { id: emp, nome: nomes[tickersHoje[0]] || universo.empresas?.[emp]?.nome || emp, tickers: tickersHoje, antigos: doGrupo.filter((t) => !tickersHoje.includes(t)), pesoHoje: Math.round(pesoHojeEmp[emp] * 1e5) / 1e3, w, r };
  });

  // Conferência do peso, por empresa (as maiores de hoje), em pontos percentuais:
  // - mesmo quadrimestre: cada carteira prevista pela anterior do mesmo quadrimestre, rolada;
  // - sem carteira: cada quadrimestre que tem carteira previsto pelos vizinhos, como se não tivesse (a regra de quem falta).
  const erro = (prev, real) => Math.abs(prev - real) * 100;
  const resumo = (v) => { const o = [...v].sort((a, b) => a - b); return o.length ? { mediana: Math.round(o[Math.floor(o.length / 2)] * 100) / 100, p90: Math.round(o[Math.floor(o.length * 0.9)] * 100) / 100, max: Math.round(o[o.length - 1] * 100) / 100, n: o.length } : null; };
  const real = (a, emp) => Object.entries(a.pesos).filter(([t]) => empresaDoPapel(t) === emp).reduce((s2, [, w]) => s2 + w / 100, 0);
  const eMesmo = []; const eSem = [];
  for (let x = 1; x < carteiras.length; x++) {
    const a = carteiras[x];
    if (qs[x - 1] === qs[x]) { for (const emp of top) { const r0 = real(a, emp); const p = pesoDaEmpresa(emp, a.k, [[x - 1, 1]]); if (r0 > 0 && p > 0) eMesmo.push(erro(p, r0)); } continue; }
    // primeira carteira do quadrimestre: os vizinhos de fora dele
    let y = x; while (y + 1 < carteiras.length && qs[y + 1] === qs[x]) y++;
    if (x === 0 || y + 1 >= carteiras.length) continue;
    const f = (a.k - ks[x - 1]) / (ks[y + 1] - ks[x - 1]);
    for (const emp of top) { const r0 = real(a, emp); if (!(r0 > 0)) continue; eSem.push(erro(pesoDaEmpresa(emp, a.k, [[x - 1, 1 - f], [y + 1, f]]), r0)); }
  }
  const todos = []; for (let k = k0; k <= T; k++) { const q = quadDoPregao(k); if (todos[todos.length - 1] !== q) todos.push(q); }
  const comCarteira = new Set(qs);
  // E de fora das cópias: os pesos que a B3 divulgou em notícias.
  const conferencia = CONFERENCIA.map((c) => {
    const k = indiceAte(datas, c.d);
    const linhas = k >= k0 ? plano[k - k0] : null;
    return { d: c.d, fonte: c.fonte, empresas: Object.fromEntries(Object.entries(c.pesos).map(([emp, w]) => [emp, { oficial: w, estimado: linhas ? Math.round(((/\d$/.test(emp) ? pesoDoPapel(emp, k, linhas) : pesoDaEmpresa(emp, k, linhas))) * 1e5) / 1e3 : null }])) };
  });
  const semInfo = {
    inicio: datas[k0], k0: k0 - ibovArq.i, empresas,
    carteiras: { publicadas: publicadas.length, de: carteiras[0]?.ref, ateCopia: carteiras.filter((a) => !a.hoje).pop()?.ref, quadrimestres: todos.length, semCarteira: todos.filter((q) => !comCarteira.has(q)) },
    conferencia: { mesmoQuadrimestre: resumo(eMesmo), semCarteira: resumo(eSem) },
  };

  // P/L do índice, mês a mês: o lucro de 12 meses de cada empresa (o mesmo multiplosNoTempo do P/L de cada ação).
  // O exercício de 2009 (o P/L vai a mar/2010): `fundamentos.mjs --so-anterior`, uma vez só, porque ele não muda.
  const BRUTO_ANTERIOR = path.join(CACHE, 'historico-balancos-anterior.json');
  if (!fs.existsSync(BRUTO_ANTERIOR)) {
    try {
      execFileSync(process.execPath, ['--max-old-space-size=8192', path.join(RAIZ, 'scripts', 'fundamentos.mjs'), '2010', String(ANO), '--so-anterior', `--saida=${path.relative(RAIZ, BRUTO_ANTERIOR)}`], { cwd: RAIZ, stdio: ['ignore', 'ignore', 'inherit'] });
    } catch (e) { console.error(`  aviso: o exercício de 2009 não foi lido (${String(e.message).split('\n')[0]}); o P/L começa em 2011`); }
  }
  const anterior = fs.existsSync(BRUTO_ANTERIOR) ? ler(BRUTO_ANTERIOR) : null;
  const bruto = comExercicioAnterior(ler(path.join(CACHE, 'historico-balancos.json')), anterior);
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
    const vm = {}; const lucro = {}; const doExercicio = {}; const lucro12 = {};
    mt.datas.forEach((d, k) => {
      const mes = d.slice(0, 7);
      if (!(mt.vm[k] > 0) || foraPorTroca(troca, mes)) return;
      // Sem a base de 12 meses no mês, o lucro do último exercício publicável (`lucroDoUltimoExercicio`).
      const ex = lucroDoUltimoExercicio(fundamentos.anuais, d);
      if (fin(mt.lucro[k])) { lucro[mes] = mt.lucro[k]; if (ex) lucro12[mes] = { doze: mt.lucro[k], ex: ex.lucro }; } else if (ex) { lucro[mes] = ex.lucro; doExercicio[mes] = ex.fim; } else return;
      vm[mes] = mt.vm[k];
    });
    // φ: o peso oficial de hoje sobre o valor de mercado de hoje (o último ponto da série é o pregão da carteira).
    const vmHoje = mt.vm[mt.vm.length - 1] > 0 ? mt.vm[mt.vm.length - 1] : linha.valorDeMercado;
    if (vmHoje > 0) porEmp[emp] = { vm, lucro, doExercicio, lucro12, phi: pesoHojeEmp[emp] / vmHoje };
  }
  const meses = [];
  for (let i = 0; i <= T; i++) {
    const proximo = i < T ? datas[i + 1] : null;
    if (datas[i] >= '2010-01-01' && (i === T || proximo.slice(0, 7) !== datas[i].slice(0, 7))) meses.push(i);
  }
  // `motivo` de cada mês sem P/L: 'cobertura' (menos de COBERTURA_MINIMA da carteira de hoje com lucro) ou 'negativo'.
  // `exercicio`: quanto da carteira de hoje entrou no mês com o lucro do último exercício (sem a base de 12 meses).
  const pl = { d: [], v: [], cobertura: [], motivo: [], exercicio: [] };
  // Conferência da troca: nos meses em que TODAS as empresas têm os 12 meses, o P/L com o último exercício no lugar.
  const conferenciaExercicio = [];
  const travadas = {};
  for (const i of meses) {
    const mes = datas[i].slice(0, 7);
    const itens = Object.entries(porEmp).filter(([, x]) => x.vm[mes] > 0 && fin(x.lucro[mes]))
      .map(([emp, x]) => ({ emp, W: pesoHojeEmp[emp], a: x.phi * x.vm[mes], e: x.phi * x.lucro[mes] }));
    const r = plAgregado(itens);
    const cobHoje = r.usados.reduce((s2, x) => s2 + x.W, 0);
    const exHoje = r.usados.reduce((s2, x) => s2 + (porEmp[x.emp].doExercicio[mes] ? x.W : 0), 0);
    if (r.pl != null && cobHoje >= COBERTURA_MINIMA && !exHoje) {
      const alt = plAgregado(r.usados.map((x) => ({ ...x, e: porEmp[x.emp].lucro12[mes] ? x.e * (porEmp[x.emp].lucro12[mes].ex / porEmp[x.emp].lucro12[mes].doze) : x.e })));
      if (alt.pl != null) conferenciaExercicio.push(alt.pl / r.pl - 1);
    }
    const v = cobHoje >= COBERTURA_MINIMA ? r.pl : null;
    if (v != null) for (const x of r.fora) (travadas[x.emp] ||= []).push(mes);
    if (process.env.IBOV_MES === mes) {
      const somaA = r.usados.reduce((s2, x) => s2 + x.a, 0) || 1;
      console.log(`  ${mes}: P/L ${v?.toFixed(2) ?? '—'} (cobertura ${(cobHoje * 100).toFixed(0)}%), lucro sobre valor ${((r.lucroSobreValor || 0) * 100).toFixed(2)}%${r.fora.length ? `; fora: ${r.fora.map((x) => x.emp).join(', ')}` : ''}`);
      for (const x of [...r.usados].sort((p, q) => q.a - p.a).slice(0, 25)) console.log(`    ${x.emp.padEnd(5)} peso ${(x.a / somaA * 100).toFixed(2)}%  lucro/valor ${(x.e / x.a * 100).toFixed(2)}%  P/L ${x.e > 0 ? (x.a / x.e).toFixed(1) : '—'}  parte do lucro ${(x.e / somaA * 100).toFixed(3)}`);
    }
    pl.d.push(datas[i]); pl.v.push(v != null ? Math.round(v * 1e4) / 1e4 : null); pl.cobertura.push(Math.round(cobHoje * 1e3) / 1e3);
    pl.exercicio.push(Math.round(exHoje * 1e3) / 1e3);
    pl.motivo.push(v != null ? null : cobHoje < COBERTURA_MINIMA ? 'cobertura' : 'negativo');
  }
  if (process.env.IBOV_COBERTURA) console.log(pl.d.map((d, k) => `${d.slice(0, 7)} ${(pl.cobertura[k] * 100).toFixed(0)}% ${pl.v[k] != null ? pl.v[k].toFixed(1) : '—'}${pl.exercicio[k] ? ` (${(pl.exercicio[k] * 100).toFixed(0)}% pelo exercício)` : ''}`).join('\n'));
  // Do primeiro mês em que a cobertura se firma, a partir do primeiro com número.
  let kPl = inicioDoPl(pl.cobertura);
  while (kPl >= 0 && kPl < pl.v.length && pl.v[kPl] == null) kPl++;
  for (const k of ['d', 'v', 'cobertura', 'motivo', 'exercicio']) pl[k] = pl[k].slice(Math.max(0, kPl));
  /*
   * Até a DFP de 2010 valer (fim + prazo da DFP, 31/03/2011), o índice inteiro está sobre o lucro de 2009: a base
   * estruturada não tem o ITR de 2010, e o exercício de 2009 chega a ficar 14 meses velho num ano de lucro muito maior
   * (a Vale lucrou R$ 10,3 bi em 2009 e R$ 30,1 bi em 2010). O P/L desses meses sai alto (17 em fev/2011 contra 11,8 em
   * mar/2011, quando o lucro de 2010 entra), e eles ficam marcados no gráfico (`lucroAnterior`, quantos meses do começo)
   * e FORA da média, da mediana e do percentil (`estatisticasDesde`).
   */
  const valeDfpDe2010 = somarDias('2010-12-31', PRAZO_DFP_DIAS);
  pl.lucroAnterior = pl.d.filter((d) => d < valeDfpDe2010).length;
  pl.estatisticasDesde = pl.d[pl.lucroAnterior] || null;
  pl.estatisticas = estatisticas(pl.v.map((v, k) => (k < pl.lucroAnterior ? null : v)), { harmonica: true });
  pl.travadas = Object.fromEntries(Object.entries(travadas).filter(([, m]) => m.some((x) => x >= pl.d[0]?.slice(0, 7))).map(([emp, m]) => [emp, [m[0], m[m.length - 1], m.length]]));

  const bw = (() => { try { return ler(path.join(CACHE, 'bw-macro.json')).bolsa?.valuation || null; } catch { return null; } })();
  const ibov = ibovArq.c.slice(0, T - ibovArq.i + 1).map((v) => (fin(v) ? Math.round(v * 100) / 100 : null));
  const saida = {
    geradoEm: new Date().toISOString(),
    fonte: 'B3 · Ibovespa diário e carteira teórica do dia; CVM · demonstrações (lucro de 12 meses) e quantidade de ações; proventos do Fundamentus',
    carteira: { data: carteira.data, papeis: carteira.papeis.length, semPreco },
    datas: datas.slice(ibovArq.i, T + 1),
    oficial: ibov,
    sem: semInfo,
    pl,
    conferencia,
    referenciaPl: bw ? { data: bw.data, pl: bw.pl } : null,
  };
  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  const texto = JSON.stringify(saida);
  fs.writeFileSync(`${SAIDA}.parcial`, texto);
  fs.renameSync(`${SAIDA}.parcial`, SAIDA);

  console.log(`\n  Ibovespa no tempo: carteira de ${carteira.data}, ${papeis.length} papéis com preço${semPreco.length ? ` (sem preço: ${semPreco.join(', ')})` : ''}`);
  const cf = semInfo.conferencia; const ct = semInfo.carteiras;
  console.log(`  Sem as maiores: desde ${semInfo.inicio}, ${top.length} empresas (${empresas.map((e) => `${e.id} ${e.pesoHoje.toFixed(1)}%${e.antigos.length ? ` com ${e.antigos.join('+')}` : ''}`).join(', ')})`);
  console.log(`  Carteiras: ${ct.publicadas} publicadas (${ct.de} a ${ct.ateCopia}) e a de hoje; ${ct.quadrimestres - ct.semCarteira.length} de ${ct.quadrimestres} quadrimestres com carteira; sem: ${ct.semCarteira.join(', ')}`);
  console.log(`  Peso, erro em pontos: no mesmo quadrimestre mediana ${cf.mesmoQuadrimestre?.mediana} (p90 ${cf.mesmoQuadrimestre?.p90}, máx ${cf.mesmoQuadrimestre?.max}, n ${cf.mesmoQuadrimestre?.n}); quadrimestre sem carteira mediana ${cf.semCarteira?.mediana} (p90 ${cf.semCarteira?.p90}, máx ${cf.semCarteira?.max}, n ${cf.semCarteira?.n})`);
  console.log(`  Contra as notícias: ${conferencia.map((c) => `${c.d} ${Object.entries(c.empresas).map(([e, x]) => `${e} ${x.oficial.toFixed(2)} x ${x.estimado?.toFixed(2) ?? '—'}`).join(' · ')}`).join(' | ')}`);
  if (falhas.size) console.log(`  aviso: sem preço para rolar o peso de ${[...falhas].join(', ')}`);
  const ult = pl.v.length - 1;
  console.log(`  P/L: ${pl.d[0]} a ${pl.d[ult]}, ${pl.v.filter(fin).length} de ${pl.v.length} meses com P/L; hoje ${pl.v[ult]?.toFixed(2)} (painel da BW: ${bw?.pl?.toFixed(2) ?? '—'}); média harmônica ${pl.estatisticas?.media?.toFixed(2)}, mediana ${pl.estatisticas?.mediana?.toFixed(2)} (desde ${pl.estatisticasDesde}; os ${pl.lucroAnterior} meses antes, sobre o lucro de 2009, ficam fora)`);
  if (conferenciaExercicio.length) {
    const ord = [...conferenciaExercicio].map(Math.abs).sort((a, b) => a - b);
    const q = (p) => (ord[Math.min(ord.length - 1, Math.floor(p * ord.length))] * 100).toFixed(1);
    console.log(`  P/L: com o último exercício no lugar dos 12 meses de todas as empresas, nos ${ord.length} meses em que todas têm os dois, o P/L muda ${q(0.5)}% na mediana e ${q(0.9)}% no p90 (máximo ${q(1)}%)`);
  }
  const peloExercicio = Object.entries(porEmp).map(([emp, x]) => [emp, Object.keys(x.doExercicio).filter((m) => m >= pl.d[0]?.slice(0, 7))]).filter(([, m]) => m.length)
    .sort((a, b) => pesoHojeEmp[b[0]] - pesoHojeEmp[a[0]]);
  if (peloExercicio.length) console.log(`  P/L: pelo último exercício (sem a base de 12 meses): ${peloExercicio.map(([emp, m]) => `${emp} ${(pesoHojeEmp[emp] * 100).toFixed(1)}% em ${m.length} meses (${m[0]} a ${m[m.length - 1]})`).join('; ')}`);
  for (const [emp, [de, ate, n]] of Object.entries(pl.travadas)) console.log(`  P/L: ${emp} fora em ${n} meses, de ${de} a ${ate} (peso estimado acima de 3 vezes o de hoje)`);
  console.log(`  Ibovespa oficial desde ${datas[ibovArq.i]}; ${(texto.length / 1e3).toFixed(0)} KB em ${path.relative(RAIZ, SAIDA)} (${((Date.now() - inicio) / 1000).toFixed(1)} s)\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
}
