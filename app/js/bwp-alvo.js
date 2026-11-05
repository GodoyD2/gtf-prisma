// Alvo da proposta por classe, a partir dos pesos da carta para o perfil do cliente. Compartilhado
// entre o servidor (movimentos) e a apresentação, para os dois mostrarem o mesmo número.
//
// Multimercado e previdência têm alvo zero na carta mas são TOLERADOS até o teto da banda do
// mandato (AV-11, AV-12): o movimento corta só o excesso. O que fica tolerado sai das outras
// classes na proporção dos pesos da carta, senão a proposta somava mais de 100% (no caso sintético,
// 117,6%) e os movimentos não fechavam: comprava mais do que vendia.

const TOLERADAS = ['Multimercados', 'Previdência'];

/** classes: [{ classe, pct, max }] da carteira atual; alvo: { classe: % } da carta. */
export function alvoDaProposta(classes, alvo) {
  if (!alvo) return null;
  const tolerado = {};
  for (const cl of TOLERADAS) {
    const atual = classes.find((c) => c.classe === cl);
    if ((alvo[cl] ?? 0) === 0 && atual?.pct > 0) tolerado[cl] = Math.min(atual.pct, atual.max ?? 10);
  }
  const reservado = Object.values(tolerado).reduce((s, v) => s + v, 0);
  const livres = Object.entries(alvo).filter(([cl]) => !(cl in tolerado));
  const somaLivres = livres.reduce((s, [, v]) => s + (v || 0), 0);
  const fator = somaLivres > 0 ? (100 - reservado) / somaLivres : 1;
  return { ...Object.fromEntries(livres.map(([cl, v]) => [cl, (v || 0) * fator])), ...tolerado };
}
