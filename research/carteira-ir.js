/* Imposto de renda da Minha Carteira: apuração mês a mês da renda variável e o que vai para a declaração
 * anual (pedido do dono, 17/11/2026: "deixe completo... veja como são os melhores consolidadores").
 *
 * Regras de 2026 para pessoa física (conferidas em 17/11/2026: a MP 1303/2025, que mudaria a renda variável,
 * caiu sem votação, e nada mudou desde então; fontes no CLAUDE.md):
 * - Operações comuns (swing): 15% sobre o lucro. Ações à vista ficam isentas no mês em que o total vendido de
 *   ações não passa de R$ 20 mil; ETF (Solução de Consulta Cosit 145/2021) e BDR (Cosit 39/2022) não têm a
 *   isenção. Units entram como ações. A soma das vendas de ações conta também as de day trade (leitura
 *   conservadora: assim a isenção nunca é dada a mais).
 * - Day trade: 20%, sem isenção. FII e Fiagro: 20% sobre o lucro, sem isenção.
 * - Prejuízo compensa lucro do mesmo grupo nos meses seguintes, sem prazo: operações comuns, day trade, e
 *   FII com Fiagro, separados. O prejuízo de mês isento também (leitura da IN RFB 1.585/2015: a venda isenta
 *   só precisa ser declarada por quem quer compensar a perda dela).
 * - IRRF (dedo-duro) estimado: 0,005% das vendas comuns e de FII, 1% do lucro do day trade; abate o imposto
 *   do mês. DARF 6015 até o último dia útil do mês seguinte; abaixo de R$ 10, acumula para o mês seguinte.
 * - Custo: preço médio com as taxas da compra; a venda desconta as taxas dela. Desdobramento e grupamento
 *   mudam a quantidade e mantêm o custo. Bonificação também entra sem custo aqui: o custo atribuído pela
 *   empresa (que aumenta o custo fiscal) não está nos dados, e a tela avisa.
 *
 * Tudo numa escala só (a de hoje): quantidade dividida pelo fator do evento, como na conta da carteira.
 * Módulo puro, testado em tests/carteira-ir.test.mjs. É estimativa: a tela diz isso.
 */

const fin = Number.isFinite;
/** Grupo de cada classe de papel. */
export const GRUPO = { acao: 'acoes', unit: 'acoes', bdr: 'outros', etf: 'outros', fii: 'fii', fiagro: 'fii' };
export const ALIQUOTA = { comum: 0.15, daytrade: 0.2, fii: 0.2 };
export const LIMITE_ISENCAO = 20000;
export const DARF_MINIMO = 10;
const r2 = (x) => Math.round(x * 100) / 100;

/** Último dia útil (segunda a sexta) do mês seguinte a `mes` ('AAAA-MM'). Feriado nacional não é descontado. */
export function vencimentoDarf(mes) {
  const [a, m] = mes.split('-').map(Number);
  const d = new Date(Date.UTC(a, m + 1, 0)); // último dia do mês seguinte
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Apuração. `lancamentos` na escala do dia ({ dt, tipo: 'inicial'|'compra'|'venda', t, qtd, preco, taxas }),
 * `classe(t)` dá 'acao' | 'unit' | 'bdr' | 'etf' | 'fii' | 'fiagro', `fatorAte(t, dt)` leva à escala de hoje.
 * @returns { meses: [...], vendas: [...], anos: { 'AAAA': { t: { q, custo } } }, prejuizo: { comum, daytrade, fii } }
 */
export function apurarIR(lancamentos, { classe, fatorAte }) {
  const ord = [...lancamentos].sort((a, b) => a.dt.localeCompare(b.dt) || a.t.localeCompare(b.t));
  const pos = new Map(); // t → { q (escala de hoje), custo (R$) }
  const meses = new Map();
  const vendas = [];
  const anos = {};
  const mesDe = (m) => { if (!meses.has(m)) meses.set(m, { mes: m, vendasAcoes: 0, lucroAcoes: 0, vendasOutros: 0, lucroOutros: 0, vendasDT: 0, lucroDT: 0, vendasFII: 0, lucroFII: 0, vendasSwing: 0 }); return meses.get(m); };
  const fotografar = (ano) => { anos[ano] = Object.fromEntries([...pos.entries()].filter(([, p]) => p.q > 1e-9).map(([t, p]) => [t, { q: p.q, custo: p.custo }])); };

  // Por papel e dia: compras e vendas do mesmo dia formam o day trade.
  const grupos = [];
  for (const l of ord) {
    const ult = grupos[grupos.length - 1];
    if (ult && ult.t === l.t && ult.dt === l.dt) ult.itens.push(l); else grupos.push({ t: l.t, dt: l.dt, itens: [l] });
  }
  grupos.sort((a, b) => a.dt.localeCompare(b.dt) || a.t.localeCompare(b.t));
  let anoAtual = null;
  for (const g of grupos) {
    const ano = g.dt.slice(0, 4);
    if (anoAtual && ano !== anoAtual) for (let y = Number(anoAtual); y < Number(ano); y++) fotografar(String(y));
    anoAtual = ano;
    const f = fatorAte(g.t, g.dt) || 1;
    const cat = GRUPO[classe(g.t)] || 'outros';
    const p = pos.get(g.t) || { q: 0, custo: 0 };
    const iniciais = g.itens.filter((x) => x.tipo === 'inicial');
    const compras = g.itens.filter((x) => x.tipo === 'compra');
    const vends = g.itens.filter((x) => x.tipo === 'venda');
    for (const x of iniciais) { p.q += x.qtd / f; p.custo += x.qtd * x.preco + (x.taxas || 0); }
    const qC = compras.reduce((s, x) => s + x.qtd / f, 0);
    const vC = compras.reduce((s, x) => s + x.qtd * x.preco + (x.taxas || 0), 0);
    const qV = vends.reduce((s, x) => s + x.qtd / f, 0);
    const brutoV = vends.reduce((s, x) => s + x.qtd * x.preco, 0);
    const liqV = brutoV - vends.reduce((s, x) => s + (x.taxas || 0), 0);
    const dtq = qC > 0 && qV > 0 ? Math.min(qC, qV) : 0;
    const m = mesDe(g.dt.slice(0, 7));
    if (dtq > 0) {
      const pc = vC / qC; const pv = liqV / qV; const pvBruto = brutoV / qV;
      const lucro = (pv - pc) * dtq;
      if (cat === 'fii') { m.vendasFII += pvBruto * dtq; m.lucroFII += lucro; } else { m.vendasDT += pvBruto * dtq; m.lucroDT += lucro; if (cat === 'acoes') m.vendasAcoes += pvBruto * dtq; }
      vendas.push({ dt: g.dt, t: g.t, qtd: dtq * f, valor: pvBruto * dtq, lucro, daytrade: true, grupo: cat });
    }
    // O que sobra das compras entra no preço médio; o que sobra das vendas sai dele.
    if (qC - dtq > 1e-12) { p.q += qC - dtq; p.custo += (vC / qC) * (qC - dtq); }
    const resto = qV - dtq;
    if (resto > 1e-12) {
      const pm = p.q > 1e-12 ? p.custo / p.q : 0;
      const q = Math.min(resto, p.q);
      const valorBruto = (brutoV / qV) * resto;
      const lucro = (liqV / qV) * resto - pm * q;
      p.custo -= pm * q; p.q -= q;
      m.vendasSwing += valorBruto;
      if (p.q < 1e-9) { p.q = 0; p.custo = 0; }
      if (cat === 'acoes') { m.vendasAcoes += valorBruto; m.lucroAcoes += lucro; } else if (cat === 'fii') { m.vendasFII += valorBruto; m.lucroFII += lucro; } else { m.vendasOutros += valorBruto; m.lucroOutros += lucro; }
      vendas.push({ dt: g.dt, t: g.t, qtd: resto * f, valor: valorBruto, lucro, daytrade: false, grupo: cat });
    }
    pos.set(g.t, p);
  }
  if (anoAtual) fotografar(anoAtual);

  // Mês a mês, em ordem: isenção, compensação por grupo, imposto, IRRF, DARF.
  const prej = { comum: 0, daytrade: 0, fii: 0 };
  let acumulado = 0;
  const lista = [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes)).map((m) => {
    const isento = m.vendasAcoes > 0 && m.vendasAcoes <= LIMITE_ISENCAO;
    const ganhoIsento = isento && m.lucroAcoes > 0 ? m.lucroAcoes : 0;
    let comum = (isento ? Math.min(0, m.lucroAcoes) : m.lucroAcoes) + m.lucroOutros;
    const comp = (base, k) => { if (base > 0) { const c = Math.min(base, prej[k]); prej[k] -= c; return { base: base - c, compensado: c }; } prej[k] += -base; return { base: 0, compensado: 0 }; };
    const c1 = comp(comum, 'comum'); comum = c1.base;
    const c2 = comp(m.lucroDT, 'daytrade');
    const c3 = comp(m.lucroFII, 'fii');
    const imposto = comum * ALIQUOTA.comum + c2.base * ALIQUOTA.daytrade + c3.base * ALIQUOTA.fii;
    const irrf = m.vendasSwing * 0.00005 + Math.max(0, m.lucroDT) * 0.01;
    const devido = Math.max(0, imposto - irrf);
    const aPagar = devido + acumulado;
    const darf = aPagar >= DARF_MINIMO ? r2(aPagar) : 0;
    acumulado = darf ? 0 : aPagar;
    return {
      ...m, isento, ganhoIsento, baseComum: comum, baseDT: c2.base, baseFII: c3.base, compensado: c1.compensado + c2.compensado + c3.compensado,
      imposto: r2(imposto), irrf: r2(irrf), darf, acumulado: r2(acumulado), vencimento: darf ? vencimentoDarf(m.mes) : null,
      prejuizo: { comum: r2(prej.comum), daytrade: r2(prej.daytrade), fii: r2(prej.fii) },
    };
  });
  return { meses: lista, vendas, anos, prejuizo: { comum: r2(prej.comum), daytrade: r2(prej.daytrade), fii: r2(prej.fii) }, posicoes: Object.fromEntries([...pos.entries()].filter(([, p]) => p.q > 1e-9)) };
}

/* ------------------------------------------------------------ declaração anual */
// Códigos da ficha Bens e Direitos e das de rendimentos. Os marcados `confira` divergem entre os guias de 2026
// e não foram vistos no manual da Receita: a tela pede para conferir no programa.
export const BENS = {
  acao: { grupo: '03', codigo: '01', nome: 'Ações' },
  unit: { grupo: '03', codigo: '01', nome: 'Ações (units)' },
  bdr: { grupo: '04', codigo: '04', nome: 'BDRs' },
  fii: { grupo: '07', codigo: '03', nome: 'Fundos imobiliários (FII)' },
  etf: { grupo: '07', codigo: '09', nome: 'Fundos de índice (ETF)', confira: true },
  fiagro: { grupo: '07', codigo: '02', nome: 'Fiagro', confira: true },
};
export const RENDIMENTOS = {
  dividendo: { ficha: 'Rendimentos isentos e não tributáveis', codigo: '09', nome: 'Lucros e dividendos recebidos' },
  rendimento: { ficha: 'Rendimentos isentos e não tributáveis', codigo: '26', nome: 'Outros (rendimentos de FII e Fiagro)', confira: true },
  jcp: { ficha: 'Rendimentos sujeitos à tributação exclusiva', codigo: '10', nome: 'Juros sobre capital próprio' },
  isento: { ficha: 'Rendimentos isentos e não tributáveis', codigo: '20', nome: 'Ganhos líquidos em ações com vendas até R$ 20 mil no mês' },
};
