// Motor de alocação da Brazil Wealth, no caso que a Carta Macro publica:
// cliente Híbrido, necessidade de liquidez zero. Módulo PURO.
//
// Fonte: "BW Plataforma · Especificação técnica para implementação" (04/11/2026),
// seções 6.2 e 6.3, e `packages/core/src/motor.ts` do repositório bw-plataforma.
// Com liquidez zero e governança Híbrida, o pipeline se reduz a:
//   peso bruto = mínimo + (máximo − mínimo) × score / 100, depois normalizar.
// Conferido contra a Carta de novembro/2026: os 40 pesos batem com erro máximo de
// 0,0104 pp e as 40 variações contra outubro com 0,018 pp (arredondamento).
//
// Os pesos por perfil são CALCULADOS, nunca digitados (especificação, 5.1 e 5.7).
// Mudança de banda é uma política NOVA aqui, nunca edição da vigente.

import { CLASSES, PERFIS } from './_bw-prompts.js';

// [mínimo, alvo, máximo] em %, por classe e perfil (Conservador, Moderado, Arrojado, Agressivo).
export const POLITICAS = {
  2026: {
    'RF Pós-fixada': [[35.5, 40.5, 45.5], [20, 25, 30], [12, 15, 18], [2.5, 5, 7.5]],
    'RF Inflação': [[15, 18, 21], [12, 15, 18], [14.5, 17.5, 20.5], [2.5, 5, 7.5]],
    'RF Pré': [[9, 12, 15], [8, 10, 12], [4.5, 6.5, 8.5], [2.5, 5, 7.5]],
    'RF Exterior': [[9, 12, 15], [8, 10, 12], [4.5, 6.5, 8.5], [2.5, 5, 7.5]],
    Multimercados: [[0, 0, 10], [0, 0, 10], [0, 0, 10], [0, 0, 10]],
    'RV Conservadora': [[3, 5, 7], [9.5, 12.5, 15.5], [14.5, 17.5, 20.5], [10, 15, 20]],
    'RV Agressiva': [[3, 5, 7], [9.5, 12.5, 15.5], [14.5, 17.5, 20.5], [20, 25, 30]],
    'RV Exterior': [[3, 5, 7], [8, 10, 12], [14.5, 17.5, 20.5], [25, 30, 35]],
    Alternativos: [[0.5, 2.5, 4.5], [3, 5, 7], [4.5, 6.5, 8.5], [5, 10, 15]],
    Previdência: [[0, 0, 10], [0, 0, 10], [0, 0, 10], [0, 0, 10]],
  },
};
// 2026b (05/11/2026): as metas neutras do Arrojado somavam 104,5% (as dos outros perfis, 100). As
// três de renda variável descem de 17,5 para 16, com a banda acompanhando; o resto é a 2026.
// Vale da carta de dezembro em diante: novembro foi publicada com a 2026 e continua reproduzível.
POLITICAS['2026b'] = Object.fromEntries(Object.entries(POLITICAS['2026']).map(([cl, faixas]) => [cl,
  ['RV Conservadora', 'RV Agressiva', 'RV Exterior'].includes(cl) ? faixas.map((f, k) => (k === 2 ? [13, 16, 19] : f)) : faixas]));
export const POLITICA_VIGENTE = '2026b';
// Carta gravada sem a política (as de antes de 05/11/2026) foi calculada com a 2026.
export const POLITICA_ANTERIOR = '2026';

/**
 * Bandas de uma política: chave de POLITICAS, ou objeto { id, bandas } vindo das regras editáveis
 * (api/_bw-regras.js). Sem política, a 2026, que é a das cartas gravadas antes de existir a chave.
 */
export function bandasDa(politica) {
  if (politica && typeof politica === 'object') return politica.bandas;
  return POLITICAS[politica || POLITICA_ANTERIOR] || null;
}
const idDa = (politica) => (politica && typeof politica === 'object' ? politica.id : politica);

/** Pesos sem arredondar (em %), por perfil e classe. Lança erro com score faltando ou fora de 0-100. */
export function pesosExatos(scores, politica = POLITICA_VIGENTE) {
  const bandas = bandasDa(politica);
  if (!bandas) throw new Error(`Política SAA "${idDa(politica)}" desconhecida.`);
  for (const c of CLASSES) {
    const s = scores[c];
    if (!Number.isFinite(s) || s < 0 || s > 100) throw new Error(`Score de ${c} inválido para o motor: ${s}.`);
  }
  return Object.fromEntries(PERFIS.map((perfil, k) => {
    const brutos = CLASSES.map((c) => { const [min, , max] = bandas[c][k]; return min + (max - min) * scores[c] / 100; });
    const soma = brutos.reduce((a, b) => a + b, 0);
    return [perfil, Object.fromEntries(CLASSES.map((c, i) => [c, (brutos[i] / soma) * 100]))];
  }));
}

/**
 * Pesos como a carta publica: duas casas, somando exatamente 100,00 em cada
 * perfil. Cada classe é arredondada e o centésimo que sobra (ou falta) vai para
 * RF Pós-fixada, a classe de liquidez: é a regra da própria carta, deduzida dos
 * 40 pesos de novembro/2026, que este arredondamento reproduz sem diferença.
 */
export function pesosPublicaveis(scores, politica = POLITICA_VIGENTE) {
  const exatos = pesosExatos(scores, politica);
  return Object.fromEntries(PERFIS.map((perfil) => {
    const cent = Object.fromEntries(CLASSES.map((c) => [c, Math.round(exatos[perfil][c] * 100 + 1e-9)]));
    cent['RF Pós-fixada'] += 10000 - Object.values(cent).reduce((a, b) => a + b, 0);
    return [perfil, Object.fromEntries(CLASSES.map((c) => [c, cent[c] / 100]))];
  }));
}

/** Variação em pp entre duas cartas, sobre os pesos PUBLICADOS: é a conta que o leitor refaz na tabela. */
export function variacoes(atuais, anteriores) {
  return Object.fromEntries(PERFIS.map((p) => [p, Object.fromEntries(CLASSES.map((c) => [c, Math.round((atuais[p][c] - anteriores[p][c]) * 100) / 100]))]));
}

// Linhas de total que a carta imprime embaixo da tabela de alocação.
export const AGREGADOS = { 'Exterior (RF + RV)': ['RF Exterior', 'RV Exterior'], 'RV Brasil (Cons. + Agr.)': ['RV Conservadora', 'RV Agressiva'] };

/** Totais por perfil, somados dos pesos publicados (é a soma que o leitor refaz). */
export function agregados(pesos) {
  if (!pesos) return null;
  return Object.fromEntries(PERFIS.map((p) => [p, Object.fromEntries(Object.entries(AGREGADOS).map(([nome, cls]) => [nome, Math.round(cls.reduce((a, c) => a + pesos[p][c], 0) * 100) / 100]))]));
}
