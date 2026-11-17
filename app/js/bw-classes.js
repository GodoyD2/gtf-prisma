// Classes da Brazil Wealth, para a tela e o servidor lerem a mesma lista. Sem banda nenhuma: as bandas
// (SAA) são privadas e moram em api/_saa.js. A ordem é a canônica (REGRAS-DA-CASA §2) e vale em tela, PDF,
// JSON e arrays; nunca ordenar por Object.keys (o jsonb do Supabase devolve em outra ordem).
//
// 11 classes desde a Revisão 2 do Comitê (06/11/2026), da carta de dezembro/2026 em diante. As cartas até
// novembro/2026 têm 10, sem Fundos Imobiliários. Quem decide quantas uma carta tem é a versão SAA gravada
// nela (`alocacao.politica`), não esta lista.

export const CLASSES = ['RF Pós-fixada', 'RF Inflação', 'RF Pré', 'RF Exterior', 'Multimercados', 'RV Conservadora', 'RV Agressiva', 'Fundos Imobiliários', 'RV Exterior', 'Alternativos', 'Previdência'];
export const CLASSES_10 = CLASSES.filter((c) => c !== 'Fundos Imobiliários');
export const PERFIS = ['Conservador', 'Moderado', 'Arrojado', 'Agressivo'];

/** Sub-classes de fundo imobiliário (REGRAS-DA-CASA §3). Sem dado para decidir: '[A CONFIRMAR]'. */
export const SUBCLASSES_FII = ['Tijolo', 'Papel High Grade', 'Papel High Yield', 'Híbrido', 'FoF', 'Fiagro'];
export const SUBCLASSE_A_CONFIRMAR = '[A CONFIRMAR]';
/** Tipos de ativo (tabela de tipos) que são fundo imobiliário na régua de 11 classes. */
export const TIPOS_FII = ['FII', 'Fiagro'];

/**
 * Carta de 10 classes (até novembro/2026, decisão D5, REGRAS-DA-CASA §2.1): onde cada sub-classe de FII
 * entra enquanto a carta usada não tiver Fundos Imobiliários.
 */
export const FII_EM_10_CLASSES = {
  Tijolo: 'RV Conservadora',
  'Papel High Grade': 'RV Agressiva',
  'Papel High Yield': 'RV Agressiva',
  Híbrido: 'RV Agressiva',
  FoF: 'RV Agressiva',
  Fiagro: 'Alternativos',
};

/** A posição é fundo imobiliário ou Fiagro (pelo tipo, ou pela classe nova já gravada). */
export const eFundoImobiliario = (p) => TIPOS_FII.includes(p?.subclasse) || p?.classe === 'Fundos Imobiliários';

/**
 * Classe de uma posição na régua da carta usada. Fundo imobiliário vai para "Fundos Imobiliários" na carta
 * de 11 classes e, na de 10, pela sub-classe (FII_EM_10_CLASSES). Sub-classe que ninguém informou fica na
 * classe que a posição já tinha, ou em Alternativos, que é onde o Prisma punha todo FII até 11/2026: a regra
 * de transição não diz para onde vai o FII sem sub-classe (pendência levada à diretoria em 17/11/2026).
 * As outras posições não mudam. A sub-classe fica gravada na posição (`subclasseFii`), então a troca de
 * carta (novembro para dezembro) não pede reclassificação.
 */
export function classeNaVersao(p, classes) {
  if (!eFundoImobiliario(p)) return p.classe;
  if (classes.includes('Fundos Imobiliários')) return 'Fundos Imobiliários';
  const sub = p.subclasseFii && p.subclasseFii !== SUBCLASSE_A_CONFIRMAR ? p.subclasseFii : p.subclasse === 'Fiagro' ? 'Fiagro' : null;
  if (FII_EM_10_CLASSES[sub]) return FII_EM_10_CLASSES[sub];
  return classes.includes(p.classe) ? p.classe : 'Alternativos';
}

/**
 * Score máximo aceito por classe. Multimercados e Previdência ficam em 0 a 10 como o Prisma fazia desde
 * 05/11/2026; o pacote BW-motores-v3 fala em score de 0 a 100 em toda classe ("score 50 em Multimercados
 * põe cerca de 5%"). Pendência levada à diretoria em 17/11/2026: a resposta muda só esta linha.
 */
export const scoreMaximo = (classe) => (classe === 'Multimercados' || classe === 'Previdência' ? 10 : 100);
