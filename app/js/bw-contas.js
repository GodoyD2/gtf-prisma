// Contas do painel macro que a tela MOSTRA e a Carta CITA: um lugar só para a fórmula.
// Módulo puro, importado pelo api/_bw-fatos.js (catálogo da carta) e pela tela #/bw.
//
// Por que estas: o painel trazia o juro real só pela inflação PASSADA (CDI real ex-post) e não
// tinha nenhuma régua de preço da bolsa. Política monetária se lê contra a inflação ESPERADA, e
// "bolsa barata" só quer dizer algo contra o juro real longo, que é a alternativa sem risco.

const fin = Number.isFinite;
const vertice = (curva, anos) => curva?.vertices?.find((v) => Math.abs(v.anos - anos) < 1e-9);

/** Teto do intervalo de tolerância da meta contínua (CMN, Resolução 5.141/2024). */
export const TETO_DA_META = 4.5;

export function contasDaCasa(m) {
  const j = m?.juros || {};
  const inf = m?.inflacao || {};
  const exp12 = inf.expectativa12m?.valor;
  const pre1 = vertice(j.curvaAtual, 1)?.pre;
  const real10 = vertice(j.curvaAtual, 10)?.ipca;
  const selic = j.selic?.valor;
  const va = m?.bolsa?.valuation;
  const nucleos = Object.values(inf.nucleos || {}).filter((x) => fin(x?.valor));
  const real = (nominal, inflacao) => ((1 + nominal / 100) / (1 + inflacao / 100) - 1) * 100;
  const c = {};
  if (fin(pre1) && fin(exp12)) c.jurorealExAnte = { valor: real(pre1, exp12), data: j.curvaAtual.data, pre1, exp12 };
  if (fin(selic) && fin(exp12)) c.selicRealExAnte = { valor: real(selic, exp12), data: j.selic.data, selic, exp12 };
  if (va && fin(va.lucroSobrePreco) && fin(real10)) c.premioBolsa = { valor: va.lucroSobrePreco - real10, data: va.data, lucroSobrePreco: va.lucroSobrePreco, real10 };
  // Só com os quatro núcleos do mesmo mês: média de três é outro número com o mesmo nome.
  if (nucleos.length === 4 && nucleos.every((x) => x.data === nucleos[0].data)) {
    const media = nucleos.reduce((t, x) => t + x.valor, 0) / 4;
    c.mediaNucleos = { valor: media, data: nucleos[0].data, menosTeto: media - TETO_DA_META };
  }
  if (fin(exp12)) c.expectativaMenosTeto = { valor: exp12 - TETO_DA_META, data: inf.expectativa12m.data };
  return c;
}
