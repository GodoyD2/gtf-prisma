// Prateleira de renda fixa da BW (#/bw-rf, aba Prateleira): cada oferta dos runs ao lado do que o Prisma sabe dela.
//
// PURO: recebe as linhas dos runs (api/_rf-runs.js), os dias da ANBIMA (api/_rf-anbima.js `montarDia`) e as funções
// de nível do banco, FGC e grupo; devolve o pacote da tela. Fato, nunca veredito: a diferença para a ANBIMA, o prêmio
// sobre a curva, o nível do banco na regra da casa e no guia do IF.data, o balanço do grupo. Quem escolhe é a equipe.
//
// - ANBIMA da VÉSPERA: o run sai de manhã ("taxas indicativas do primeiro momento do dia"), e o último fechamento que
//   existia nessa hora é o do dia útil anterior. O do mesmo dia vai junto quando existe.
// - Só se compara com a ANBIMA quando o índice confere (IPCA+ com IPCA, CDI+ com DI+...). Não conferiu: alerta, sem conta.
// - Preço contra a ANBIMA: -Dmod·(taxa da loja - taxa ANBIMA). Positivo é a loja cobrando MAIS caro que a tabela.

import { naEttj, durationModificada, chaveDeNome } from './_rf-anbima.js';

const fin = Number.isFinite;
const r4 = (x) => (fin(x) ? Math.round(x * 1e4) / 1e4 : null);
const IDX_ANBIMA = { 'IPCA+': 'IPCA', 'CDI+': 'DI', '%CDI': '%DI', 'Pré': 'PRE' };

/** Alíquota de IR da tabela regressiva pelo prazo em dias corridos. */
export const aliquotaIr = (dias) => (!fin(dias) ? 0.15 : dias <= 180 ? 0.225 : dias <= 360 ? 0.2 : dias <= 720 ? 0.175 : 0.15);

/** Equivalente tributado de um isento, só onde a conta é direta (% do CDI e prefixado), à alíquota do prazo. */
export function equivalenteTributado(o) {
  if (o.isento_ir !== 'Sim' || !fin(o.taxa) || !['%CDI', 'Pré'].includes(o.indexador)) return null;
  return r4(o.taxa / (1 - aliquotaIr(o.prazo_dias)));
}

const semNulos = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''));
const tipoDe = (arquivo) => String(arquivo || '').replace(/^(safra|agora|btg)_\d{4}-\d{2}-\d{2}_/, '');
const quantil = (xs, q) => { const v = xs.filter(fin).sort((a, b) => a - b); if (!v.length) return null; const p = (v.length - 1) * q; const i = Math.floor(p); return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (p - i); };

/** O dia da ANBIMA anterior a `data` (a véspera) e o do próprio dia, se houver. */
function diasDeReferencia(dias, data) {
  let vespera = null; let doDia = null;
  for (const d of dias) { if (d.data < data) vespera = d; else if (d.data === data) doDia = d; }
  return { vespera, doDia };
}

/**
 * @param {object} p
 * @param {object[]} p.linhas       linhas dos runs (todas as datas)
 * @param {object[]} p.dias         dias da ANBIMA (montarDia), em ordem
 * @param {(nome:string)=>{casa:any, guia:any, guiaInstituicao?:string|null, nome:string, traduzido:boolean}} p.nivelDoBanco
 * @param {(produto:string)=>boolean|null} p.fgcDoProduto
 * @param {(o:object, emissorAnbima:string|null)=>object|null} p.grupoDe
 */
export function montarPrateleira({ linhas, dias, nivelDoBanco, fgcDoProduto, grupoDe, avisos = [] }) {
  if (!linhas?.length) return null;
  const porDia = new Map();
  for (const d of dias) porDia.set(d.data, new Map(d.papeis.map((p) => [p.codigo, p])));

  // A última entrega de cada loja e tipo de arquivo: a Ágora não manda todo dia, e o que vale é o mais novo dela.
  const ultimo = new Map();
  for (const l of linhas) {
    const k = `${l.distribuidor}|${tipoDe(l.arquivo)}`;
    if (!ultimo.has(k) || l.data_run > ultimo.get(k)) ultimo.set(k, l.data_run);
  }
  const frescor = [...ultimo].map(([k, data]) => {
    const [distribuidor, tipo] = k.split('|');
    return { distribuidor, tipo, data, linhas: linhas.filter((l) => l.distribuidor === distribuidor && tipoDe(l.arquivo) === tipo && l.data_run === data).length };
  }).sort((a, b) => a.distribuidor.localeCompare(b.distribuidor) || a.tipo.localeCompare(b.tipo));
  const atuais = linhas.filter((l) => ultimo.get(`${l.distribuidor}|${tipoDe(l.arquivo)}`) === l.data_run);

  const ofertas = atuais.map((l) => {
    const o = { ...l };
    const alertas = [];
    const { vespera, doDia } = diasDeReferencia(dias, l.data_run);
    const a = l.codigo && vespera ? porDia.get(vespera.data)?.get(l.codigo) : null;
    const ad = l.codigo && doDia ? porDia.get(doDia.data)?.get(l.codigo) : null;
    let emissorAnbima = null;
    if (a) {
      emissorAnbima = a.emissor;
      const confere = IDX_ANBIMA[l.indexador] === a.indice;
      o.anbima = semNulos({ data: vespera.data, taxa: a.indicativa, premio: r4(a.spread), du: a.duracaoDu, indice: a.indice, minimo: a.minimo, maximo: a.maximo });
      if (ad) o.anbimaDia = semNulos({ data: doDia.data, taxa: ad.indicativa });
      if (!confere) alertas.push(`índice da loja (${l.indexador}) diferente do da ANBIMA (${a.indice})`);
      else if (fin(l.taxa) && fin(a.indicativa)) {
        o.difAnbima = r4(l.taxa - a.indicativa);
        const d = durationModificada(a.duracaoDu, a.indicativa);
        o.precoAnbima = fin(d) ? r4(-d * (l.taxa - a.indicativa)) : null;
        if (fin(a.minimo) && fin(a.maximo)) o.foraDoIntervalo = l.taxa < a.minimo ? 'abaixo' : l.taxa > a.maximo ? 'acima' : null;
      }
    }
    // Prêmio sobre a curva da véspera, para o que a ANBIMA não marca (CRI, CRA, bancários): duration se a loja dá, senão o prazo.
    if (vespera && ['IPCA+', 'Pré'].includes(l.indexador) && fin(l.taxa)) {
      const du = fin(l.duration) ? l.duration * 252 : fin(l.prazo_dias) ? (l.prazo_dias * 252) / 365 : null;
      const curva = naEttj(vespera.curva?.vertices, du, l.indexador === 'IPCA+' ? 'ipca' : 'pre');
      if (fin(curva)) {
        o.curva = r4(curva);
        o.premioCurva = r4(l.taxa - curva);
        // Prefixado seis pontos abaixo da curva não existe: é o índice errado na fonte (CESE11 na seção PRE Isento em 19/11/2026).
        if (l.indexador === 'Pré' && l.taxa < curva - 3) alertas.push('taxa muito abaixo da curva prefixada: confira o índice na fonte');
      }
    }
    o.equivalente = equivalenteTributado(l);
    if (l.categoria === 'Bancário') {
      o.banco = nivelDoBanco(l.emissor);
      o.fgc = fgcDoProduto(l.produto);
    } else {
      o.grupo = grupoDe(l, emissorAnbima);
    }
    if (alertas.length) o.alertas = alertas;
    delete o.arquivo;
    return semNulos(o);
  });

  // O mesmo papel em mais de uma loja nos últimos 7 dias corridos: a oferta mais nova de cada uma.
  const ate = linhas.reduce((m, l) => (l.data_run > m ? l.data_run : m), '');
  const desde = new Date(Date.parse(`${ate}T12:00:00Z`) - 7 * 864e5).toISOString().slice(0, 10);
  const porCodigo = new Map();
  for (const l of linhas) {
    if (!l.codigo || l.data_run < desde || !fin(l.taxa)) continue;
    const k = `${l.codigo}|${l.indexador}`;
    if (!porCodigo.has(k)) porCodigo.set(k, new Map());
    const m = porCodigo.get(k);
    const atual = m.get(l.distribuidor);
    if (!atual || l.data_run > atual.data_run) m.set(l.distribuidor, l);
  }
  const mesmoPapel = [...porCodigo].filter(([, m]) => m.size > 1).map(([k, m]) => {
    const xs = [...m.values()].sort((a, b) => b.taxa - a.taxa);
    return { codigo: k.split('|')[0], indexador: xs[0].indexador, ativo: xs[0].ativo, ofertas: xs.map((x) => semNulos({ distribuidor: x.distribuidor, data: x.data_run, taxa: x.taxa, taxa_sugerida: x.taxa_sugerida })), diferenca: r4(xs[0].taxa - xs[xs.length - 1].taxa) };
  }).sort((a, b) => b.diferenca - a.diferenca);

  const comAnbima = ofertas.filter((o) => fin(o.difAnbima));
  const resumo = {
    ofertas: ofertas.length,
    comAnbima: comAnbima.length,
    medianaDif: r4(quantil(comAnbima.map((o) => o.difAnbima), 0.5)),
    medianaPreco: r4(quantil(comAnbima.map((o) => o.precoAnbima), 0.5)),
    abaixoDaTabela: comAnbima.filter((o) => o.difAnbima > 0).length,
    acimaDaTabela: comAnbima.filter((o) => o.difAnbima < 0).length,
  };
  // Só o nome que ninguém entende: sem tradução, sem nível na casa E sem instituição no guia do IF.data. Banco que o
  // guia reconhece e a casa só não classificou ("Banco Fator") não é problema de nome, é decisão da casa.
  const bancosSemNome = [...new Set(ofertas.filter((o) => o.banco && !o.banco.traduzido && o.banco.casa === 'sem dados' && !o.banco.guiaInstituicao).map((o) => o.emissor))].sort();
  return { ate, frescor, resumo, ofertas, mesmoPapel, bancosSemNome, avisos };
}

/** Grupo listado de uma oferta de crédito: pelo nome da ANBIMA (debênture marcada) ou pela tabela de devedores. */
export function grupoDaOferta({ grupos, devedores, fundamentos }) {
  return (l, emissorAnbima) => {
    const g = (emissorAnbima && grupos.get(chaveDeNome(emissorAnbima))) || devedores.get(chaveDeNome(l.emissor)) || null;
    if (!g) return null;
    const f = fundamentos.get(g.ticker) || {};
    return semNulos({ ticker: g.ticker, relacao: g.relacao, divLiqEbitda: f.divLiqEbitda, balanco: f.balanco, financeira: f.financeira || null });
  };
}
