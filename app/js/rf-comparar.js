// Prateleira de renda fixa contra a carteira de uma proposta da BW (detalhe técnico da mesa, #/bw-propostas).
//
// PURO, fora do `analisarCarteira` de propósito: a análise é selada e conferida contra o gabarito do caso sintético, e a
// prateleira muda todo dia. Isto é uma consulta datada ("na prateleira de 19/11"), para a mesa, nunca vai ao cliente
// (o run é material de uso interno dos distribuidores) e não decide nada: mostra o que há no mesmo índice e prazo.
//
// Banco: só os de Tier 1 e 2 na lista da casa (a mesma da proposta). Os demais ficam fora e são contados, porque a regra
// da casa é não comprar de banco sem nível. Crédito privado: a casa não tem universo para ele ("escalar à mesa"), então
// aparece só como referência, com a ANBIMA ao lado.

import { lerTaxa } from './taxa.js';

const fin = Number.isFinite;
const IDX = { 'CDI%': '%CDI', 'CDI+': 'CDI+', 'IPCA+': 'IPCA+', 'Pré': 'Pré' };
const ISENTOS = new Set(['LCA', 'LCI', 'LCD', 'LIG', 'CRI', 'CRA', 'DEB INCENTIVADA']);
const CREDITO = new Set(['DEB', 'DEB INCENTIVADA', 'CRI', 'CRA', 'DEBÊNTURE', 'DEBENTURE']);

// Vencimento só com mês e ano ("2028-06", como o extrato costuma trazer) vale o dia 15.
const diaDe = (v) => (/^\d{4}-\d{2}$/.test(String(v || "")) ? `${v}-15` : v);
const diasAte = (hoje, iso) => { const d = iso ? Date.parse(`${diaDe(iso)}T12:00:00Z`) : NaN; return fin(d) ? Math.round((d - Date.parse(`${hoje}T12:00:00Z`)) / 864e5) : null; };
// A taxa da posição: a gravada ou, sem ela, a do nome ("CDB BANCO X 118% CDI"), pelo mesmo leitor da proposta.
const taxaDa = (p) => { if (fin(p.taxa) && p.indexador) return { indexador: p.indexador, taxa: p.taxa }; const x = lerTaxa(p.taxaTexto || p.descricao, p.indexador); return x && fin(x.taxa) ? x : null; };
const prazoDaOferta = (o, hoje) => (fin(o.prazo_dias) ? o.prazo_dias : diasAte(hoje, o.vencimento));
const nivelDaCasa = (o) => (o.banco && [1, 2].includes(o.banco.casa) ? o.banco.casa : null);

/**
 * Para cada posição de renda fixa com índice e taxa: as melhores ofertas do mesmo índice, mesma isenção e prazo parecido
 * (folga de um ano para cada lado). Devolve também quantas ofertas ficaram de fora por banco sem nível na casa.
 */
export function comparaveis(posicoes, prateleira, { hoje, folgaDias = 365, limite = 3 } = {}) {
  if (!prateleira?.ofertas?.length) return [];
  const ref = hoje || prateleira.ate;
  const out = [];
  for (const p of posicoes || []) {
    const lida = taxaDa(p);
    const idx = IDX[lida?.indexador];
    if (!idx || !['RF Pós-fixada', 'RF Inflação', 'RF Pré'].includes(p.classe)) continue;
    const sub = String(p.subclasse || '').toUpperCase();
    const credito = CREDITO.has(sub) || ['empresa', 'securitizadora'].includes(p.emissorTipo);
    const isento = ISENTOS.has(sub);
    const prazo = diasAte(ref, p.vencimento);
    let semNivel = 0;
    const cands = prateleira.ofertas.filter((o) => {
      if (o.indexador !== idx || (o.isento_ir === 'Sim') !== isento) return false;
      if (credito ? o.categoria === 'Bancário' : o.categoria !== 'Bancário') return false;
      const po = prazoDaOferta(o, ref);
      if (fin(prazo) && (!fin(po) || Math.abs(po - prazo) > folgaDias)) return false;
      if (!credito && !nivelDaCasa(o)) { semNivel += 1; return false; }
      return fin(o.taxa);
    // Banco já vem filtrado pelo nível da casa, e entre eles a maior taxa é o que se compara. Crédito não tem esse filtro,
    // e ordenar por taxa poria no topo o devedor que o mercado acha mais arriscado: vai pelo prazo mais próximo.
    }).sort((a, b) => (credito && fin(prazo) ? Math.abs(prazoDaOferta(a, ref) - prazo) - Math.abs(prazoDaOferta(b, ref) - prazo) : b.taxa - a.taxa)).slice(0, limite);
    out.push({
      aid: p.aid, descricao: p.descricao || p.emissor || '', indexador: idx, taxa: lida.taxa, prazoDias: prazo, credito,
      ofertas: cands.map((o) => ({ distribuidor: o.distribuidor, data: o.data_run, ativo: o.ativo, emissor: o.banco?.nome || o.emissor, nivel: nivelDaCasa(o), taxa: o.taxa, vencimento: o.vencimento, prazoDias: prazoDaOferta(o, ref), difAnbima: o.difAnbima, fgc: o.fgc, grupo: o.grupo ? { ticker: o.grupo.ticker, divLiqEbitda: o.grupo.divLiqEbitda } : null })),
      diferenca: cands.length && !credito ? Math.round((cands[0].taxa - lida.taxa) * 1e4) / 1e4 : null,
      semNivel,
    });
  }
  return out;
}
