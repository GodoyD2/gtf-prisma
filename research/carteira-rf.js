/* Renda fixa e outros investimentos da Minha Carteira (pedido do dono, 17/11/2026: "faz a renda fixa agora").
 *
 * Cada aplicação vira um "papel" para o motor da carteira (app/js/engine.js), com uma série de valor por
 * unidade e as compras e vendas que a movem. Assim patrimônio, rentabilidade, TIR e alocação somam tudo junto
 * sem mexer no motor:
 * - Tesouro Direto: a série é o PU de venda da manhã do Tesouro (o preço de resgate), por título
 *   (historico/tesouro.json); a compra é a quantidade ao preço pago. Título com juros semestrais: o cupom é
 *   lido da queda do PU no dia do pagamento e entra como provento (estimativa).
 * - Bancários e crédito privado na curva (CDB, LCI, LCA, LC, LF, RDB, CRI, CRA, debênture, conta remunerada):
 *   unidade que começa em 1 na aplicação e corre pela taxa contratada, pregão a pregão: % do CDI (a taxa do dia
 *   do CDI vezes o percentual), CDI + taxa, prefixado (taxa ao ano em 252 pregões) e IPCA + taxa (o IPCA do mês
 *   espalhado pelos dias úteis dele; o mês ainda não publicado usa o último IPCA publicado).
 * - Fundos, previdência, cripto e outros: valor informado pela pessoa (cota: as atualizações de valor mudam a
 *   cota; aporte e resgate mudam a quantidade de cotas). Também o título bancário ou de crédito SEM indexador
 *   (`ix`): importado da posição da B3 sem a taxa, ele entra pelo valor de hoje e anda pelas atualizações.
 *   O modo é decidido por ter ou não `ix`, não pelo tipo: assim o CDB sem taxa continua CDB (classe, FGC e
 *   isenção) em vez de virar "outro".
 * - Resgate e vencimento viram venda; depois do vencimento a aplicação sai da carteira pelo valor na curva.
 * - IR estimado sobre o rendimento, pela tabela regressiva (22,5% até 180 dias, 20% até 360, 17,5% até 720 e
 *   15% depois); LCI, LCA, CRI, CRA e debênture incentivada são isentos para pessoa física. IOF (só nos
 *   primeiros 30 dias) e come-cotas dos fundos não entram: a tela diz isso.
 * Módulo puro, testado em tests/carteira-rf.test.mjs.
 */

const fin = Number.isFinite;

export const TIPOS_RF = {
  TD: { nome: 'Tesouro Direto', classe: 'Tesouro Direto', curva: false },
  CDB: { nome: 'CDB', classe: 'Renda fixa', curva: true, fgc: true },
  // LIG e LCD com a regra da tabela de tipos da BW (api/_bw-regras.js): isentas para pessoa física; a LCD tem
  // FGC, a LIG não (tem a carteira de garantia).
  LIG: { nome: 'LIG', classe: 'Renda fixa', curva: true, isento: true },
  LCD: { nome: 'LCD', classe: 'Renda fixa', curva: true, fgc: true, isento: true },
  LCI: { nome: 'LCI', classe: 'Renda fixa', curva: true, fgc: true, isento: true },
  LCA: { nome: 'LCA', classe: 'Renda fixa', curva: true, fgc: true, isento: true },
  LC: { nome: 'LC', classe: 'Renda fixa', curva: true, fgc: true },
  RDB: { nome: 'RDB', classe: 'Renda fixa', curva: true, fgc: true },
  LF: { nome: 'Letra Financeira', classe: 'Renda fixa', curva: true },
  CRI: { nome: 'CRI', classe: 'Renda fixa', curva: true, isento: true },
  CRA: { nome: 'CRA', classe: 'Renda fixa', curva: true, isento: true },
  DEB: { nome: 'Debênture', classe: 'Renda fixa', curva: true },
  DEBINC: { nome: 'Debênture incentivada', classe: 'Renda fixa', curva: true, isento: true },
  CONTA: { nome: 'Conta remunerada', classe: 'Renda fixa', curva: true, fgc: true },
  FUNDO: { nome: 'Fundo de investimento', classe: 'Fundos', curva: false, manual: true },
  PREV: { nome: 'Previdência', classe: 'Previdência', curva: false, manual: true },
  CRIPTO: { nome: 'Cripto', classe: 'Cripto', curva: false, manual: true },
  OUTRO: { nome: 'Outro', classe: 'Outros', curva: false, manual: true },
};
export const INDEXADORES = { cdi: '% do CDI', 'cdi+': 'CDI +', 'ipca+': 'IPCA +', pre: 'Prefixado' };
export const FGC_LIMITE = 250000;
/** Aplicação pelo valor informado (cota), sem curva: fundos e afins, e o título sem indexador. */
export const pelaCota = (item) => item.tipo !== 'TD' && !item.ix;

/** Rótulo da taxa: "110% do CDI", "CDI + 1,50%", "IPCA + 6,20%", "12,30% ao ano". */
export function rotuloTaxa(item, num = (x, c) => x.toFixed(c).replace('.', ',')) {
  const t = Number(item.taxa);
  if (!fin(t)) return '';
  if (item.ix === 'cdi') return `${num(t, t % 1 ? 1 : 0)}% do CDI`;
  if (item.ix === 'cdi+') return `CDI + ${num(t, 2)}%`;
  if (item.ix === 'ipca+') return `IPCA + ${num(t, 2)}%`;
  if (item.ix === 'pre') return `${num(t, 2)}% ao ano`;
  return '';
}

/** Alíquota de IR da tabela regressiva pelo número de dias corridos aplicados. */
export function aliquotaRegressiva(dias) {
  if (dias <= 180) return 0.225;
  if (dias <= 360) return 0.2;
  if (dias <= 720) return 0.175;
  return 0.15;
}
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

/** Dias úteis (segunda a sexta) do mês 'AAAA-MM': a régua do IPCA espalhado no mês. */
function diasUteisDoMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  let n = 0;
  for (let d = 1; d <= new Date(Date.UTC(a, m, 0)).getUTCDate(); d++) { const w = new Date(Date.UTC(a, m - 1, d)).getUTCDay(); if (w && w < 6) n++; }
  return n;
}

/**
 * Série de valor por unidade de uma aplicação na curva, pregão a pregão, de `item.dt` até `ate` (ou o
 * vencimento, o que vier antes). `cdi` é { datas, idx } (o índice acumulado do CDI por pregão); `ipca` é
 * [["AAAA-MM", %], ...].
 */
export function curva(item, { cdi, ipca, ate }) {
  ipca = Array.isArray(ipca) ? ipca : []; // sem IPCA carregado (nenhuma aplicação em IPCA +): lista vazia
  const fim = item.venc && item.venc < ate ? item.venc : ate;
  const d = [item.dt]; const u = [1];
  const taxa = Number(item.taxa) || 0;
  const ipcaDe = new Map(ipca);
  const ultimoIpca = ipca.length ? ipca[ipca.length - 1][1] : 0;
  const fPre = (1 + taxa / 100) ** (1 / 252);
  let k = cdi.datas.findIndex((x) => x > item.dt);
  if (k < 0) return { d, u };
  let v = 1;
  for (; k < cdi.datas.length && cdi.datas[k] <= fim; k++) {
    const dia = cdi.datas[k];
    const fc = cdi.idx[k - 1] > 0 ? cdi.idx[k] / cdi.idx[k - 1] : 1;
    let f;
    if (item.ix === 'cdi') f = 1 + (fc - 1) * (taxa / 100);
    else if (item.ix === 'cdi+') f = fc * fPre;
    else if (item.ix === 'pre') f = fPre;
    else if (item.ix === 'ipca+') { const mes = dia.slice(0, 7); const p = ipcaDe.has(mes) ? ipcaDe.get(mes) : ultimoIpca; f = (1 + p / 100) ** (1 / diasUteisDoMes(mes)) * fPre; } else f = 1;
    v *= f;
    d.push(dia); u.push(v);
  }
  return { d, u };
}

/** Valor da série na data (o último até ela). */
export function valorEm(serie, dt) {
  let lo = 0; let hi = serie.d.length - 1; let k = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (serie.d[m] <= dt) { k = m; lo = m + 1; } else hi = m - 1; }
  return k >= 0 ? serie.u[k] : null;
}

/**
 * O que o motor precisa de uma aplicação: série por unidade, transações (as de custo e as de série, como a
 * posição inicial: antes do começo da série, a de série entra pelo primeiro preço dela) e cupons.
 * @param item  a aplicação gravada (cart.rf)
 * @param fontes { cdi, ipca, tesouro (historico/tesouro.json), ate }
 * @returns { serie: { d, u }, custo: [tx], serieTx: [tx], proventos: [tx], unidades, vencida } ou { erro }
 */
export function motorDaAplicacao(item, { cdi, ipca, tesouro, ate }) {
  const tipo = TIPOS_RF[item.tipo];
  if (!tipo) return { erro: 'tipo desconhecido' };
  const base = { ticker: item.id, taxas: 0 };
  let serie; let unidades; let precoCompra;
  if (item.tipo === 'TD') {
    const t = tesouro?.titulos?.[item.td];
    if (!t) return { erro: 'título sem preço no Tesouro' };
    const d = []; const u = [];
    t.v.forEach((x, k) => { if (fin(x) && x > 0) { d.push(tesouro.datas[t.i + k]); u.push(x); } });
    serie = { d, u };
    unidades = Number(item.qtd);
    precoCompra = Number(item.preco);
  } else if (tipo.curva && item.ix) {
    if (!cdi?.datas?.length) return { erro: 'sem a série do CDI' };
    serie = curva(item, { cdi, ipca, ate });
    unidades = Number(item.valor);
    precoCompra = 1;
  } else {
    // Valor informado: cota que começa em 1; "valor" remarca a cota, aporte e resgate mudam as cotas.
    const evs = [...(item.mov || [])].sort((a, b) => a.dt.localeCompare(b.dt));
    let cotas = Number(item.valor); let cota = 1;
    const d = [item.dt]; const u = [1];
    for (const e of evs) {
      if (e.tipo === 'valor' && cotas > 0) { cota = e.valor / cotas; d.push(e.dt); u.push(cota); }
      else if (e.tipo === 'aporte') cotas += e.valor / cota;
      else if (e.tipo === 'resgate') cotas -= Math.min(cotas, e.valor / cota);
    }
    serie = { d, u };
    unidades = Number(item.valor);
    precoCompra = 1;
  }
  if (!(unidades > 0) || !(precoCompra > 0)) return { erro: 'aplicação sem valor' };
  const custo = [{ ...base, dt: item.dt, tipo: 'compra', qtd: unidades, preco: precoCompra }];
  // Para a rentabilidade: antes do começo da série (título comprado antes da janela), entra pelo primeiro preço dela.
  const p0 = valorEm(serie, item.dt);
  const serieTx = [{ ...base, dt: item.dt >= serie.d[0] ? item.dt : serie.d[0], tipo: 'compra', qtd: unidades, preco: p0 ?? serie.u[0] }];
  let restantes = unidades;
  const vender = (dt, qtd) => {
    const q = Math.min(restantes, qtd);
    if (!(q > 1e-9)) return;
    const preco = valorEm(serie, dt);
    if (!fin(preco)) return;
    custo.push({ ...base, dt, tipo: 'venda', qtd: q, preco }); serieTx.push({ ...base, dt, tipo: 'venda', qtd: q, preco });
    restantes -= q;
  };
  // Aporte e resgate (fora o valor informado, que já está na cota). Aporte de Tesouro com a quantidade (a
  // compra a mais que a posição da B3 mostrou): o custo é o preço pago (valor / quantidade) e a rentabilidade
  // entra pelo preço do dia, a mesma regra da compra inicial.
  for (const e of [...(item.mov || [])].sort((a, b) => a.dt.localeCompare(b.dt))) {
    const preco = valorEm(serie, e.dt);
    if (!fin(preco) || preco <= 0) continue;
    if (e.tipo === 'aporte') {
      const comQtd = item.tipo === 'TD' && e.qtd > 0;
      const q = comQtd ? e.qtd : e.valor / preco;
      custo.push({ ...base, dt: e.dt, tipo: 'compra', qtd: q, preco: comQtd ? e.valor / e.qtd : preco }); serieTx.push({ ...base, dt: e.dt, tipo: 'compra', qtd: q, preco }); restantes += q;
    }
    else if (e.tipo === 'resgate') vender(e.dt, item.tipo === 'TD' && e.qtd > 0 ? e.qtd : e.valor / preco);
  }
  // Vencimento: sai pelo último valor da série até ele.
  const vencida = !!(item.venc && item.venc <= ate);
  if (vencida && restantes > 1e-9) vender(serie.d.filter((x) => x <= item.venc).pop() || item.venc, restantes);
  // Cupom dos títulos com juros semestrais: a queda do PU no dia do pagamento (mais de 1,5%).
  const proventos = [];
  if (item.tipo === 'TD' && /Juros Semestrais/i.test(item.td || '')) {
    for (let k = 1; k < serie.d.length; k++) {
      if (serie.d[k] <= item.dt) continue;
      const a = serie.u[k - 1]; const b = serie.u[k];
      if (b < a * 0.985) {
        const q = custo.filter((x) => x.dt < serie.d[k]).reduce((s, x) => s + (x.tipo === 'venda' ? -x.qtd : x.qtd), 0);
        if (q > 1e-9) proventos.push({ ...base, dt: serie.d[k], tipo: 'provento', qtd: q, preco: a - b, provTipo: 'cupom', pagamento: serie.d[k] });
      }
    }
  }
  return { serie, custo, serieTx, proventos, unidades, vencida };
}

/**
 * IR estimado sobre o rendimento (bruto − aplicado), pela tabela regressiva; isento conforme o tipo. Pela cota
 * (valor informado) não há estimativa: o "aplicado" ali é o valor do dia em que a aplicação entrou.
 */
export function irEstimado(item, { bruto, aplicado, ate }) {
  if (TIPOS_RF[item.tipo]?.isento || TIPOS_RF[item.tipo]?.manual || pelaCota(item)) return 0;
  const ganho = bruto - aplicado;
  if (!(ganho > 0)) return 0;
  return ganho * aliquotaRegressiva(diasEntre(item.dt, ate));
}

/** Exposição ao FGC por emissor (só os tipos cobertos, aplicações em aberto): [{ emissor, valor, acima }]. */
export function exposicaoFgc(itens) {
  const m = new Map();
  for (const x of itens) {
    if (!TIPOS_RF[x.tipo]?.fgc || !(x.bruto > 0)) continue;
    const k = String(x.emissor || 'Emissor não informado').trim();
    m.set(k, (m.get(k) || 0) + x.bruto);
  }
  return [...m.entries()].map(([emissor, valor]) => ({ emissor, valor, acima: valor > FGC_LIMITE })).sort((a, b) => b.valor - a.valor);
}
