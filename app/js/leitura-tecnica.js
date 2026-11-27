// Leitura técnica de um papel, para a página de cada ativo do relatório das carteiras.
//
// Desde 27/11/2026 quem assina as carteiras automatizadas é credenciado CNPI-T (análise
// técnica), e o relatório passou a trazer, papel a papel, o critério técnico com que a
// posição é acompanhada: tendência pelas médias móveis simples de 50 e 200 pregões,
// momento pelo IFR de 14, e suporte e resistência pela mínima
// e pela máxima dos últimos 3 meses. A regra é fixa e escrita aqui, para o texto do
// relatório (`CRITERIO_TECNICO`) e a conta nunca divergirem.
//
// PURO: recebe os fechamentos ajustados até a data de corte (mais antigo primeiro).

export const PREGOES_3M = 63;
export const PREGOES_52S = 252;

export const CRITERIO_TECNICO = {
  tendencia: 'Tendência pelas médias móveis simples de 50 e 200 pregões: alta com o preço acima das duas e a de 50 acima da de 200; baixa com o preço abaixo das duas e a de 50 abaixo da de 200; nos outros casos, lateral.',
  momento: 'Momento pelo IFR de 14 pregões (média de Wilder), com 70 como sobrecompra e 30 como sobrevenda.',
  niveis: 'Suporte e resistência pela mínima e pela máxima de fechamento dos últimos 3 meses (63 pregões).',
};

export function mediaSimples(valores, n) {
  if (valores.length < n) return null;
  let s = 0;
  for (let i = valores.length - n; i < valores.length; i++) s += valores[i];
  return s / n;
}

/** Série da média móvel simples, alinhada aos valores (null até ter n pontos). */
export function serieMediaSimples(valores, n) {
  const out = new Array(valores.length).fill(null);
  let s = 0;
  for (let i = 0; i < valores.length; i++) {
    s += valores[i];
    if (i >= n) s -= valores[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

/** IFR de Wilder. Sem queda no período, 100; sem alta, 0. */
export function ifr(valores, n = 14) {
  if (valores.length < n + 1) return null;
  let ganho = 0;
  let perda = 0;
  for (let i = 1; i <= n; i++) {
    const d = valores[i] - valores[i - 1];
    if (d > 0) ganho += d; else perda -= d;
  }
  ganho /= n;
  perda /= n;
  for (let i = n + 1; i < valores.length; i++) {
    const d = valores[i] - valores[i - 1];
    ganho = (ganho * (n - 1) + Math.max(d, 0)) / n;
    perda = (perda * (n - 1) + Math.max(-d, 0)) / n;
  }
  if (perda === 0) return ganho === 0 ? 50 : 100;
  return 100 - 100 / (1 + ganho / perda);
}

export function leituraTecnica(precos) {
  const v = (precos || []).filter(Number.isFinite);
  if (v.length < 2) return null;
  const preco = v[v.length - 1];
  const mm50 = mediaSimples(v, 50);
  const mm200 = mediaSimples(v, 200);

  let tendencia = null;
  if (mm50 !== null && mm200 !== null) {
    if (preco > mm50 && preco > mm200 && mm50 > mm200) tendencia = 'alta';
    else if (preco < mm50 && preco < mm200 && mm50 < mm200) tendencia = 'baixa';
    else tendencia = 'lateral';
  }

  const ifr14 = ifr(v, 14);
  let zonaIfr = null;
  if (ifr14 !== null) zonaIfr = ifr14 >= 70 ? 'sobrecompra' : ifr14 <= 30 ? 'sobrevenda' : 'neutro';

  const tres = v.slice(-(PREGOES_3M + 1));
  const retorno3m = v.length > PREGOES_3M ? preco / v[v.length - 1 - PREGOES_3M] - 1 : null;
  const ano = v.slice(-PREGOES_52S);
  const max52 = Math.max(...ano);

  return {
    preco,
    mm50,
    mm200,
    tendencia,
    ifr14,
    zonaIfr,
    retorno3m,
    suporte: Math.min(...tres),
    resistencia: Math.max(...tres),
    max52,
    min52: Math.min(...ano),
    daMaxima52: preco / max52 - 1,
  };
}

export const ROTULO_TENDENCIA = { alta: 'Alta', baixa: 'Baixa', lateral: 'Lateral' };
