// Motor de alocação da Brazil Wealth na Carta Macro: cliente Híbrido, necessidade de liquidez zero.
//
// Desde o pacote BW-motores-v3 (Felipe Corleta, 12/11/2026; docs/bw-v3/ESPECIFICACAO-MOTOR.md §8), este
// arquivo é uma CASCA sobre o motor do pacote (app/js/motor.js, o mesmo na tela e no servidor) e as bandas
// vêm do saa.json (api/_saa.js). Nenhuma banda no código. A conta é a de sempre:
//   peso bruto = mínimo + (máximo − mínimo) × score / 100, normalizado; duas casas, o centésimo que sobra
//   vai para RF Pós-fixada.
// Conferido (17/11/2026): nas cartas de outubro e novembro os 40 pesos são iguais aos do motor anterior. Em
// grade sorteada, 0,2% dos pesos mudam um centésimo no meio centésimo exato (9,375): o motor do pacote
// arredonda pelo valor binário, como o de referência em Python, e o anterior somava 1e-9 e subia.
//
// Versões: `2026` (cartas até outubro e a primeira impressão de novembro), `2026-11-04` (Revisão 1: novembro
// republicado, Conservador sem RV), `2026-12` (Revisão 2: 11 classes, com Fundos Imobiliários). A `2026b`
// (correção caseira do Arrojado, 05/11) saiu: não foi aprovada pelo Comitê e nenhuma carta publicada a usa
// (decisão D4). Os pesos são CALCULADOS, nunca digitados.

import { SAA, PERFIS, POLITICA_SEM_REGISTRO } from './_saa.js';
import { CLASSES as ORDEM_CANONICA } from '../app/js/bw-classes.js';
import { versaoSaa, pesosDaCarta, rodar } from '../app/js/motor.js';

const fin = Number.isFinite;

/** Bandas de cada versão do saa.json, por id. */
export const POLITICAS = Object.fromEntries(Object.entries(SAA.versoes).map(([id, v]) => [id, v.bandas]));
/** A versão vigente do saa.json (a das edições novas de dezembro/2026 em diante). */
export const POLITICA_VIGENTE = SAA.vigente;
/** Carta gravada sem a versão (as de antes de 05/11/2026) foi calculada com a 2026. */
export const POLITICA_ANTERIOR = POLITICA_SEM_REGISTRO;

/**
 * A versão como o motor lê ({ id, classes, bandas, perfis }): o id de uma versão do saa.json, ou um objeto
 * { id, bandas, classes } gravado nas regras editáveis (#/bw-regras) ou numa carta. As classes vêm da versão,
 * na ordem dela, nunca das chaves de `bandas` (o jsonb do Supabase devolve em outra ordem). Política gravada
 * sem `classes` (as editadas antes de 17/11/2026) usa a ordem canônica filtrada pelas classes das bandas.
 * Sem política, erro: o padrão antigo (a vigente) virou outra régua quando a vigente passou a ter 11 classes.
 */
export function versaoDa(politica) {
  if (!politica) throw new Error('Informe a versão SAA (id do saa.json ou a política gravada).');
  if (typeof politica === 'object') {
    if (!politica.bandas) throw new Error(`Política SAA "${politica.id}" sem bandas.`);
    const classes = Array.isArray(politica.classes) ? politica.classes : SAA.versoes[politica.id]?.classes || ORDEM_CANONICA.filter((c) => c in politica.bandas);
    return { id: politica.id, classes, bandas: politica.bandas, perfis: PERFIS };
  }
  return versaoSaa(SAA, politica);
}
/** Bandas de uma política, ou null se ela não existe. */
export function bandasDa(politica) {
  try { return versaoDa(politica).bandas; } catch { return null; }
}
/** Classes de uma política, na ordem dela (10 até novembro/2026, 11 desde a Revisão 2). */
export const classesDa = (politica) => versaoDa(politica).classes;

/**
 * Versão SAA de uma carta: a gravada na alocação (`alocacao.politica`, id do saa.json; política das regras
 * editáveis vai com as bandas e as classes); sem nada gravado, a 2026, que é a das cartas de antes de existir
 * a chave (REGRAS-DA-CASA §4.2, regra 4). A proposta usa a versão da carta em que se apoia.
 */
export function politicaDaEdicao(carta) {
  const a = carta?.alocacao || {};
  if (!a.politica) return POLITICA_ANTERIOR;
  if (POLITICAS[a.politica]) return a.politica;
  return { id: a.politica, bandas: a.bandas, classes: a.classes };
}

function scoresDa(V, scores) {
  for (const c of V.classes) {
    const s = scores?.[c];
    if (!fin(s) || s < 0 || s > 100) throw new Error(`Score de ${c} inválido para o motor: ${s}.`);
  }
  return Object.fromEntries(V.classes.map((c) => [c, scores[c]]));
}

/** Pesos sem arredondar (em %), por perfil e classe. Lança erro com score faltando ou fora de 0-100. */
export function pesosExatos(scores, politica) {
  const V = versaoDa(politica);
  const sc = scoresDa(V, scores);
  return Object.fromEntries(PERFIS.map((perfil) => [perfil,
    Object.fromEntries(rodar(V, { patrimonio: 100, perfil, scores: sc }).classes.map((x) => [x.classe, x.final]))]));
}

/** Pesos como a carta publica: duas casas, somando 100,00 em cada perfil; o centésimo que sobra vai para RF Pós. */
export function pesosPublicaveis(scores, politica) {
  const V = versaoDa(politica);
  return pesosDaCarta(V, scoresDa(V, scores));
}

/**
 * Variação em pp entre duas cartas, sobre os pesos PUBLICADOS: é a conta que o leitor refaz na tabela.
 * Classe que a carta anterior não tinha (Fundos Imobiliários em dezembro/2026) fica null: na tela, "nova".
 */
export function variacoes(atuais, anteriores) {
  return Object.fromEntries(PERFIS.map((p) => [p, Object.fromEntries(Object.keys(atuais[p]).map((c) => {
    const a = anteriores?.[p]?.[c];
    return [c, fin(a) ? Math.round((atuais[p][c] - a) * 100) / 100 : null];
  }))]));
}

// Linhas de total que a carta imprime embaixo da tabela de alocação. "Renda variável total" entra com
// Fundos Imobiliários (cartas de 11 classes, ESPECIFICACAO-CARTA §2.6); as de 10 imprimem as duas de sempre.
export const AGREGADOS = { 'Exterior (RF + RV)': ['RF Exterior', 'RV Exterior'], 'RV Brasil (Cons. + Agr.)': ['RV Conservadora', 'RV Agressiva'] };
export const RENDA_VARIAVEL_TOTAL = { 'Renda variável total': ['RV Conservadora', 'RV Agressiva', 'Fundos Imobiliários', 'RV Exterior'] };

/** Totais por perfil, somados dos pesos publicados (é a soma que o leitor refaz). */
export function agregados(pesos) {
  if (!pesos) return null;
  const linhas = { ...AGREGADOS, ...(PERFIS.some((p) => 'Fundos Imobiliários' in (pesos[p] || {})) ? RENDA_VARIAVEL_TOTAL : {}) };
  return Object.fromEntries(PERFIS.map((p) => [p, Object.fromEntries(Object.entries(linhas).map(([nome, cls]) => [nome, Math.round(cls.reduce((a, c) => a + (pesos[p][c] || 0), 0) * 100) / 100]))]));
}

/**
 * Totais da edição anterior para comparar com os desta. Na primeira edição com Fundos Imobiliários
 * (dezembro/2026), a classe nova ganhou bandas tiradas das de RV Conservadora e RV Agressiva: a linha
 * "RV Brasil (Cons. + Agr.)" deixou de medir a mesma coisa e fica sem comparação, e a "Renda variável total"
 * compara com a soma das classes de renda variável que a edição anterior tinha (RV Conservadora, RV Agressiva
 * e RV Exterior).
 */
export function agregadosAnteriores(anteriores, atuais) {
  if (!anteriores) return null;
  const temFii = (t) => PERFIS.some((p) => fin(t?.[p]?.['Fundos Imobiliários']));
  if (!temFii(atuais) || temFii(anteriores)) return agregados(anteriores);
  const soma = (p, cls) => Math.round(cls.reduce((a, c) => a + (anteriores[p]?.[c] || 0), 0) * 100) / 100;
  return Object.fromEntries(PERFIS.map((p) => [p, {
    'Exterior (RF + RV)': soma(p, AGREGADOS['Exterior (RF + RV)']),
    'Renda variável total': soma(p, RENDA_VARIAVEL_TOTAL['Renda variável total']),
  }]));
}
