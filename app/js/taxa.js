// Taxa contratada de um ativo de renda fixa: "85% do CDI", "CDI + 3,00%", "IPCA + 7,50%",
// "13,50% a.a.". Puro, sem DOM: usado pelo servidor (leitura do extrato, conferência) e pela tela
// (tabela de posições, apresentação), para que os dois escrevam e leiam a taxa do mesmo jeito.
//
// Guardado em dois campos da posição: `indexador` (CDI%, CDI+, IPCA+, Pré) e `taxa` (o número
// naquele indexador: 85 para 85% do CDI, 3 para CDI + 3%, 7,5 para IPCA + 7,5%, 13,5 para 13,5%).

const fin = Number.isFinite;
const num = (s) => { const v = Number(String(s).replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return fin(v) ? v : null; };
const fmt = (v, c = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });

/** Texto livre → { indexador, taxa }. Devolve null quando não dá para ler sem chutar. */
export function lerTaxa(texto, indexadorConhecido = null) {
  const t = String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!t) return null;
  // Só número colado a % ou a "+" conta como taxa: "TESOURO IPCA+ 2035" tem o ano, não a taxa.
  const pct = /(\d{1,3}(?:[.,]\d+)?)\s*%/.exec(t);
  const mais = /\+\s*(\d{1,2}(?:[.,]\d+)?)(?![\d.,]*\d)/.exec(t);
  const v = pct ? num(pct[1]) : mais ? num(mais[1]) : null;
  if (/IPCA|IMA-?B|IGP-?M|INFLA/.test(t)) return { indexador: 'IPCA+', taxa: v ?? null };
  if (/CDI|DI\b|SELIC/.test(t)) {
    // "CDI + 3%" e "CDI+3" são spread; "110% CDI", "110% do CDI" e "CDI 110%" são percentual.
    if (/(CDI|DI|SELIC)\s*\+/.test(t) || /\+\s*\d/.test(t) && !/%\s*(DO\s*)?(CDI|DI)/.test(t)) return { indexador: 'CDI+', taxa: v };
    return { indexador: 'CDI%', taxa: v };
  }
  if (/\bPRE\b|PRE-?FIX|A\.A\.|AO ANO/.test(t) || (indexadorConhecido === 'Pré' && fin(v))) return { indexador: 'Pré', taxa: v };
  if (fin(v) && indexadorConhecido) return { indexador: indexadorConhecido, taxa: v };
  return null;
}

/** { indexador, taxa } → texto da tela. */
export function taxaEmTexto(p) {
  if (!p?.indexador) return '';
  const t = p.taxa;
  if (!fin(t)) return { 'CDI%': 'CDI', 'CDI+': 'CDI +', 'IPCA+': 'IPCA +', Pré: 'Prefixado' }[p.indexador] || '';
  if (p.indexador === 'CDI%') return `${fmt(t, t % 1 ? 2 : 0)}% do CDI`;
  if (p.indexador === 'CDI+') return `CDI + ${fmt(t)}%`;
  if (p.indexador === 'IPCA+') return `IPCA + ${fmt(t)}%`;
  return `${fmt(t)}% a.a.`;
}

const ISENTOS = ['LCI', 'LCA', 'CRI', 'CRA', 'Deb incentivada', 'FI-Infra'];

/**
 * Equivalente bruto de um isento, para comparar com o tributado: taxa ÷ (1 − 15%), a alíquota de
 * prazo acima de 720 dias. Só para percentual do CDI e prefixado, em que a conta é direta; em
 * IPCA+ e CDI+ o spread não se divide pelo fator sem errar, então não sai número.
 */
export function equivalenteBruto(p, { aliquota = 15, titularidade = 'PF' } = {}) {
  if (titularidade !== 'PF' || !ISENTOS.includes(p?.subclasse) || !fin(p?.taxa)) return null;
  if (!['CDI%', 'Pré'].includes(p.indexador)) return null;
  return { indexador: p.indexador, taxa: Math.round((p.taxa / (1 - aliquota / 100)) * 100) / 100, aliquota };
}
