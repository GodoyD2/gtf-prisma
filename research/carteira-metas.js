/* Metas de alocação e aporte da Minha Carteira (pedido do dono, 17/11/2026: "deixe completo... veja como são
 * os melhores consolidadores"). A pessoa diz quanto quer de cada papel (% do total) e quanto vai aportar; a
 * conta diz quantas ações ou cotas comprar de cada um para chegar o mais perto das metas, sem vender, ou o
 * rebalanceamento inteiro, com vendas.
 *
 * Regras:
 * - Metas que não somam 100% são lidas na proporção (a tela avisa a soma).
 * - Compra só em quantidade inteira (o mercado fracionário compra de uma em uma ação; FII e BDR também).
 * - Sem vender: o aporte vai primeiro para quem está abaixo da meta, na proporção do que falta; sobrando, na
 *   proporção das metas. Depois do arredondamento, o troco compra uma a uma do papel mais longe da meta que
 *   ainda caiba no que sobrou.
 * - Com vendas: cada papel vai para a meta, arredondado para a quantidade inteira mais perto; as compras não
 *   passam do aporte mais o que as vendas liberam.
 * Módulo puro, testado em tests/carteira-metas.test.mjs.
 */

const fin = Number.isFinite;

/**
 * @param itens   [{ t, valor (R$ hoje), preco (R$ por ação/cota), meta (% do total, 0 a 100), qtd }]
 * @param aporte  dinheiro novo, em R$ (pode ser 0 no rebalanceamento)
 * @param vender  true: rebalanceamento com vendas; false: só compra
 * @returns { linhas: [{ t, qtd (positiva compra, negativa vende), valor, depois, meta }], investido, vendido, sobra, total, somaMetas, semPreco: [t] }
 */
export function planoDeAporte(itens, aporte, vender = false) {
  const validos = itens.filter((x) => fin(x.preco) && x.preco > 0);
  const semPreco = itens.filter((x) => !(fin(x.preco) && x.preco > 0)).map((x) => x.t);
  const somaMetas = validos.reduce((s, x) => s + (fin(x.meta) && x.meta > 0 ? x.meta : 0), 0);
  const atual = validos.reduce((s, x) => s + (fin(x.valor) ? x.valor : 0), 0);
  const dinheiro = fin(aporte) && aporte > 0 ? aporte : 0;
  const total = atual + dinheiro;
  const fr = (x) => (somaMetas > 0 && fin(x.meta) && x.meta > 0 ? x.meta / somaMetas : 0);
  const alvo = new Map(validos.map((x) => [x.t, fr(x) * total]));
  const qtd = new Map(validos.map((x) => [x.t, 0]));
  const valorDe = (x) => (fin(x.valor) ? x.valor : 0);

  if (vender) {
    // Cada papel na meta, em quantidade inteira; vende tudo o que passa, compra o que falta.
    for (const x of validos) {
      const delta = alvo.get(x.t) - valorDe(x);
      let q = Math.round(delta / x.preco);
      if (q < 0 && fin(x.qtd)) q = Math.max(q, -Math.floor(x.qtd + 1e-9));
      qtd.set(x.t, q);
    }
    // As compras não passam do caixa (aporte + vendas): corta uma a uma da compra que menos falta.
    const caixa = () => dinheiro + validos.reduce((s, x) => s - qtd.get(x.t) * x.preco, 0);
    let guarda = 0;
    while (caixa() < -1e-6 && guarda++ < 100000) {
      const compras = validos.filter((x) => qtd.get(x.t) > 0);
      if (!compras.length) break;
      const x = compras.reduce((a, b) => ((valorDe(a) + qtd.get(a.t) * a.preco) - alvo.get(a.t) > (valorDe(b) + qtd.get(b.t) * b.preco) - alvo.get(b.t) ? a : b));
      qtd.set(x.t, qtd.get(x.t) - 1);
    }
  } else {
    const falta = new Map(validos.map((x) => [x.t, Math.max(0, alvo.get(x.t) - valorDe(x))]));
    const somaFalta = [...falta.values()].reduce((s, v) => s + v, 0);
    const destino = new Map();
    for (const x of validos) {
      let v;
      if (somaFalta >= dinheiro) v = somaFalta > 0 ? dinheiro * falta.get(x.t) / somaFalta : 0;
      else v = falta.get(x.t) + (dinheiro - somaFalta) * fr(x);
      destino.set(x.t, v);
    }
    for (const x of validos) qtd.set(x.t, Math.floor((destino.get(x.t) + 1e-9) / x.preco));
    // Troco: uma a uma do papel mais longe da meta que ainda caiba.
    let troco = dinheiro - validos.reduce((s, x) => s + qtd.get(x.t) * x.preco, 0);
    let guarda = 0;
    while (guarda++ < 100000) {
      const cabem = validos.filter((x) => fr(x) > 0 && x.preco <= troco + 1e-9);
      if (!cabem.length) break;
      const longe = (x) => alvo.get(x.t) - (valorDe(x) + qtd.get(x.t) * x.preco);
      const x = cabem.reduce((a, b) => (longe(a) >= longe(b) ? a : b));
      qtd.set(x.t, qtd.get(x.t) + 1); troco -= x.preco;
    }
  }

  const investido = validos.reduce((s, x) => s + Math.max(0, qtd.get(x.t)) * x.preco, 0);
  const vendido = validos.reduce((s, x) => s + Math.max(0, -qtd.get(x.t)) * x.preco, 0);
  const totalDepois = atual + investido - vendido;
  const linhas = validos.map((x) => {
    const q = qtd.get(x.t);
    const depois = valorDe(x) + q * x.preco;
    return { t: x.t, qtd: q, valor: q * x.preco, depois: totalDepois > 0 ? depois / totalDepois : 0, meta: fr(x), preco: x.preco };
  });
  return { linhas, investido, vendido, sobra: dinheiro - investido + vendido, total: totalDepois, somaMetas, semPreco };
}
