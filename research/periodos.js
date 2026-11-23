/* Períodos de balanço do site (research/#/acao/<ticker>, seção Resultados): o mês que cada período representa, o
 * rótulo dele e a grade de colunas da tabela e dos gráficos de receita e lucro. Script comum, como o
 * comparar-ranking.js: deixa as funções em window.PrismaPeriodos (globalThis nos testes, tests/periodos.test.mjs).
 *
 * Exercício de 52 ou 53 semanas fecha num dia da semana, não no fim do mês, e às vezes cai nos primeiros dias do mês
 * seguinte: a Micron fechou o exercício em agosto de 2023 a 2025 e em 03/09/2026; a Seagate fecha trimestre em
 * 02/10; a Cadence fechou o exercício de 2020 em 02/01/2021. A grade de colunas usava o mês da data, e o mês de
 * setembro do último exercício da Micron desencontrava a grade de todos os de agosto: cada ano ganhava uma coluna
 * vazia ao lado ("2025" duas vezes no gráfico, uma delas "sem dado") e os trimestres, onze. Nove BDRs tinham isso
 * em 23/11/2026 (Micron, Disney, Broadcom, Coca-Cola, Western Digital, Seagate, Dell, Cadence e Marvell). As
 * demonstrações da CVM fecham no último dia do mês e não mudam com nada daqui.
 */
(function (raiz) {
  // A data fecha o período do mês anterior quando o dia é até 10 (a regra que o rótulo do trimestre já usava).
  const fechaNoMesAnterior = (s) => /^\d{4}-\d{2}-\d{2}/.test(s) && Number(s.slice(8, 10)) <= 10;
  const mesesDe = (iso) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));
  const fimDoMes = (m) => {
    const ano = Math.floor((m - 1) / 12); const mes = m - ano * 12;
    return `${ano}-${String(mes).padStart(2, '0')}-${String(new Date(Date.UTC(ano, mes, 0)).getUTCDate()).padStart(2, '0')}`;
  };

  /** O mês que o período representa, contado em meses desde o ano zero: 03/09/2026 é agosto de 2026. */
  const mesDoPeriodo = (iso) => { const s = String(iso || ''); return mesesDe(s) - (fechaNoMesAnterior(s) ? 1 : 0); };

  /** O ano do exercício: o exercício de 2020 da Cadence, que fechou em 02/01/2021, é "2020". */
  const anoDoPeriodo = (iso) => String(Math.floor((mesDoPeriodo(iso) - 1) / 12));

  /** Trimestre de calendário do fim do período ("3T26"); sem o dia na data, pelo mês. */
  const trimestreDoPeriodo = (iso) => {
    const s = String(iso || '');
    let ano = Number(s.slice(0, 4)); let mes = Number(s.slice(5, 7));
    if (fechaNoMesAnterior(s)) { mes -= 1; if (mes < 1) { mes = 12; ano -= 1; } }
    return `${Math.ceil(mes / 3)}T${String(ano).slice(2)}`;
  };

  /**
   * As colunas, do período mais novo para o mais velho: [{ p, mes }]. A grade é contínua, de `passo` em `passo`
   * meses (12 no anual, 3 no trimestral) a partir do último período, e o período que falta vira coluna vazia
   * ({ fim, falta: true }), em vez de o 3T sair colado no 1T do ano seguinte. Período a um mês de um ponto da grade
   * entra nele: o trimestre de 12 semanas da PepsiCo fecha em 06/09 e o de 16 da Costco em 01/09. Mais longe que
   * isso (troca de exercício social), entra na própria coluna. Dois períodos no mesmo mês: fica o último da lista.
   */
  function gradeDePeriodos(lista, passo) {
    if (!lista?.length) return [];
    const porMes = new Map(lista.map((x) => [mesDoPeriodo(x.fim), x]));
    const meses = [...porMes.keys()].sort((a, b) => b - a);
    const ult = meses[0]; const pri = meses[meses.length - 1];
    const grade = new Map();
    for (let m = ult; m >= pri - 1; m -= passo) grade.set(m, porMes.get(m) || null);
    const fora = [];
    for (const m of meses) {
      if (grade.has(m)) continue;
      const ponto = [m + 1, m - 1].find((k) => grade.has(k) && !grade.get(k));
      if (ponto === undefined) fora.push([m, porMes.get(m)]); else grade.set(ponto, porMes.get(m));
    }
    return [...grade, ...fora].sort((a, b) => b[0] - a[0]).map(([mes, p]) => ({ mes, p: p || { fim: fimDoMes(mes), falta: true } }));
  }

  /** Dois trimestres seguidos, sem um faltando no meio: de 2 a 4 meses entre um e outro (trimestres de 12 a 16 semanas). */
  const trimestresSeguidos = (a, b) => { const d = mesDoPeriodo(b) - mesDoPeriodo(a); return d >= 2 && d <= 4; };

  raiz.PrismaPeriodos = { mesDoPeriodo, anoDoPeriodo, trimestreDoPeriodo, gradeDePeriodos, trimestresSeguidos };
})(typeof globalThis !== 'undefined' ? globalThis : window);
