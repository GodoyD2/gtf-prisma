// Valor contra a própria história: os números de cada empresa que a tela "Mais baratas" usa.
//
// PURO. O universo (scripts/universo.mjs) chama `valorDaEmpresa` uma vez por dia e guarda o
// resultado na linha da empresa (`linha.valor`). As regras (corte no lucro, régua por tipo de
// empresa, exclusões, veredito) são aplicadas na tela por `app/js/valor-regras.js`: mudar um
// corte não exige refazer o universo, e a conta da tela é a mesma dos testes.
//
// Duas metades:
//
// 1. História: o múltiplo de FIM de cada um dos cinco últimos exercícios. Valor de mercado no
//    último pregão do exercício dividido pelo lucro do PRÓPRIO exercício (a DFP), que é a régua
//    do estudo "As 34 ações e BDRs mais baratas contra a própria história" (GTF, 12/11/2026).
//    Não é o P/L que o mercado via naquele dia: em dezembro a DFP do ano ainda não existe. É o
//    múltiplo que o ano efetivamente custou, e é com ele que se compara o P/L projetado.
//    O `multiplosNoTempo` do indicador responde a outra pergunta (o que se sabia em cada mês) e
//    não serve aqui: antes de 2024 a base só tem DFP, e o P/L de dezembro sai vazio.
//
// 2. Projeção: o lucro por ação mediano das casas para cada ano (`projecoesDoAtivo`, a última
//    palavra de cada casa, só em real, com a trava de base). O P/L projetado é feito na tela com
//    o preço do dia, para não guardar duas vezes o mesmo número.

import { lucroDoAcionista, patrimonioDosControladores, dividaDe, ebitdaDe, razaoDeAcoes } from './_indicadores.js';

/** Quantos exercícios fechados entram na história (2021 a 2025 em 2026). */
export const EXERCICIOS_DA_HISTORIA = 5;

/*
 * O preço do exercício é o último pregão até a data de fechamento, dentro do mesmo mês. Empresa
 * que ainda não negociava no fim do exercício (IPO depois) não tem múltiplo daquele ano: estimar
 * um preço seria inventar a história que a régua quer medir.
 */
const MESMO_MES = (a, b) => a.slice(0, 7) === b.slice(0, 7);

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const positivo = (v) => fin(v) && v > 0;
const arred = (v, casas) => (fin(v) ? Number(v.toFixed(casas)) : null);

function indiceAte(datas, alvo) {
  let lo = 0;
  let hi = datas.length - 1;
  let achado = -1;
  while (lo <= hi) {
    const meio = (lo + hi) >> 1;
    if (datas[meio] <= alvo) { achado = meio; lo = meio + 1; } else hi = meio - 1;
  }
  return achado;
}

/** Último pregão com preço até `alvo`, ou -1. */
function pregaoAte(serie, alvo) {
  let i = indiceAte(serie.d, alvo);
  while (i >= 0 && !positivo(serie.c[i])) i--;
  return i;
}

/**
 * Múltiplos de fim dos últimos exercícios fechados.
 *
 * @param anuais   períodos anuais de `consultarFundamentos` (DFP, fluxo de 12 meses)
 * @param ajustada série do papel principal ajustada por evento societário ({ d, c })
 * @param valorDeMercado valor de mercado de hoje (todas as classes), o de `multiplosDoAtivo`
 * @param precoEm  data do preço que fez o valor de mercado de hoje
 * @param financeira banco e seguradora: sem EV/EBITDA
 * @param acoes    quantidade de ações no tempo (scripts/_acoes-no-tempo.mjs), ou null
 *
 * O valor de mercado de cada fim de exercício é o de hoje vezes a razão do preço ajustado vezes a
 * razão de ações (`razaoDeAcoes`, a mesma régua do `multiplosNoTempo`): preço e quantidade da época.
 * Sem a quantidade, a mediana de P/L da Fleury era 23,1 vezes com as ações de depois da fusão com a
 * Pardini sobre o lucro de antes dela (15,9 com a da época), e a ação aparecia como compra.
 */
export function historicoDeFimDeExercicio({ anuais, ajustada, valorDeMercado, precoEm, financeira = false, exercicios = EXERCICIOS_DA_HISTORIA, acoes = null } = {}) {
  const serie = { d: ajustada?.d || [], c: ajustada?.c || [] };
  if (!serie.d.length || !positivo(valorDeMercado)) return [];
  const iRef = pregaoAte(serie, precoEm || serie.d[serie.d.length - 1]);
  if (iRef < 0) return [];
  const pRef = serie.c[iRef];
  const acoesRef = razaoDeAcoes(acoes, serie.d[iRef]);

  const fechados = (anuais || [])
    .filter((p) => p?.fim && (p.mesesDoFluxo == null || p.mesesDoFluxo === 12))
    .sort((a, b) => (a.fim < b.fim ? -1 : 1))
    .slice(-exercicios);

  return fechados.map((p) => {
    const i = pregaoAte(serie, p.fim);
    const temPreco = i >= 0 && MESMO_MES(serie.d[i], p.fim);
    const lucro = lucroDoAcionista(p);
    const saida = { ano: Number(p.fim.slice(0, 4)), fim: p.fim, lucro: fin(lucro) ? Math.round(lucro) : null, pl: null, pvp: null, evEbitda: null };
    if (!temPreco) return { ...saida, semPreco: true };
    const vm = valorDeMercado * (serie.c[i] / pRef) * (razaoDeAcoes(acoes, p.fim) / acoesRef);
    if (positivo(lucro)) saida.pl = arred(vm / lucro, 3);
    const pl = patrimonioDosControladores(p);
    if (positivo(pl)) saida.pvp = arred(vm / pl, 3);
    if (!financeira) {
      const ebitda = ebitdaDe(p);
      const dl = dividaDe(p).liquida;
      if (positivo(ebitda) && fin(dl)) saida.evEbitda = arred((vm + dl) / ebitda, 3);
    }
    return saida;
  });
}

/**
 * Lucro por ação projetado de cada ano, do ano corrente em diante, no formato curto da tela.
 * `porCasa` vai junto (casa, LPA, data): é o que permite dizer de onde veio o número e, na fase
 * das revisões, comparar com a palavra anterior de cada casa.
 */
export function projecoesParaValor(projecoes, { anoCorrente = new Date().getFullYear() } = {}) {
  return (projecoes || [])
    .filter((p) => p && p.ano >= anoCorrente && positivo(p.epsMediano))
    .map((p) => ({
      ano: p.ano,
      eps: arred(p.epsMediano, 4),
      casas: p.casas,
      min: arred(p.epsMinimo, 4),
      max: arred(p.epsMaximo, 4),
      porCasa: (p.porCasa || []).map((c) => ({ casa: c.casa, eps: arred(c.eps, 4), dt: c.dt || null })),
    }));
}

/** O bloco `valor` da linha do universo. Null quando não há o que comparar. */
export function valorDaEmpresa({ anuais, ajustada, valorDeMercado, precoEm, financeira = false, projecoes = null, anoCorrente, acoes = null } = {}) {
  const historia = historicoDeFimDeExercicio({ anuais, ajustada, valorDeMercado, precoEm, financeira, acoes });
  const proj = projecoesParaValor(projecoes, { anoCorrente });
  if (!historia.length && !proj.length) return null;
  return { historia, proj };
}
