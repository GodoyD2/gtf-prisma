// Composição dos ETFs americanos: as contas sem rede do scripts/etfs-composicao.mjs (tests/etfs-composicao.test.mjs).
const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const bruto = (x) => (fin(x) ? x : fin(x?.raw) ? x.raw : null);
const rd = (x, c = 5) => (fin(x) ? Number(x.toFixed(c)) : null);

/** Os onze setores do Yahoo (a classificação é da Morningstar, não a da B3 nem a GICS). */
export const SETORES = {
  technology: 'Tecnologia', financial_services: 'Financeiro', healthcare: 'Saúde', consumer_cyclical: 'Consumo cíclico',
  communication_services: 'Comunicação', industrials: 'Indústria', consumer_defensive: 'Consumo básico', energy: 'Energia',
  utilities: 'Utilidade pública', basic_materials: 'Materiais básicos', realestate: 'Imobiliário',
};

/**
 * A composição de um ETF na resposta do quoteSummary (topHoldings), em fração. Nula quando não há nada que a página
 * possa mostrar: fundo de ouro ou de cripto volta com tudo zerado, e zero não é composição.
 */
export function composicaoDoYahoo(json) {
  const t = json?.quoteSummary?.result?.[0]?.topHoldings;
  if (!t) return null;
  const posicoes = (t.holdings || []).map((h) => ({ s: h.symbol || null, n: String(h.holdingName || h.symbol || '').trim(), p: rd(bruto(h.holdingPercent)) }))
    .filter((h) => h.n && fin(h.p) && h.p > 0 && h.p <= 1.0001).sort((a, b) => b.p - a.p);
  const soma = posicoes.reduce((s, h) => s + h.p, 0);
  const setores = (t.sectorWeightings || []).flatMap((x) => Object.entries(x)).map(([k, v]) => ({ k, n: SETORES[k] || k, p: rd(bruto(v)) }))
    .filter((x) => fin(x.p) && x.p >= 0.0005).sort((a, b) => b.p - a.p);
  const somaSet = setores.reduce((s, x) => s + x.p, 0);
  const classes = [['acoes', t.stockPosition], ['bonus', t.bondPosition], ['caixa', t.cashPosition], ['preferenciais', t.preferredPosition], ['conversiveis', t.convertiblePosition], ['outros', t.otherPosition]]
    .map(([k, v]) => [k, rd(bruto(v))]).filter(([, v]) => fin(v) && Math.abs(v) >= 0.0005);
  const r = {
    // Posições que passam de 100% são resposta quebrada (ou fundo alavancado): melhor não mostrar.
    posicoes: soma > 0 && soma <= 1.02 ? posicoes : [], soma: soma <= 1.02 ? rd(soma) : null,
    setores: somaSet >= 0.5 && somaSet <= 1.05 ? setores : [],
    classes: Object.fromEntries(classes),
    prazo: rd(bruto(t.bondHoldings?.maturity), 2), duration: rd(bruto(t.bondHoldings?.duration), 2),
  };
  const temClasse = (r.classes.acoes || 0) + (r.classes.bonus || 0) > 0.05;
  return r.posicoes.length || r.setores.length || temClasse ? r : null;
}
