/* Comparador do site (research/#/comparar): o destaque de cada linha da tabela e o ranking das empresas
 * comparadas. Pedido do dono em 18/11/2026: "uma espécie de ranking entre essas empresas comparadas (talvez
 * puxando dos próprios números que estão na tela)".
 *
 * Uma regra só para as duas coisas: a fila de cada linha (`filaDaLinha`) decide quem leva o verde na tabela
 * (`melhoresDaLinha`) e quantos pontos cada empresa ganha no ranking (`rankingDasComparadas`). Com duas contas
 * separadas, o quadro do ranking e a tabela logo abaixo dele podiam discordar num empate ou num prejuízo.
 *
 * A conta do ranking, de propósito a mais simples que cabe numa frase: em cada indicador com direção (a seta
 * da tabela), a melhor das comparadas leva 1 ponto, a pior leva 0 e as do meio ficam em degraus iguais; a nota
 * é a média dos indicadores em que a empresa entrou, de 0 a 100.
 *
 * Regras:
 * - Só entram as linhas com `dir` dos grupos marcados com `rank` (cotação, múltiplos, rentabilidade, dívida e
 *   crescimento, risco). Ficam de fora a recomendação da equipe e o Sistema de valor (são de assinante, e o
 *   ranking é conta sobre número, não opinião: quem recomenda é a equipe) e os percentis do Prisma (repetem os
 *   mesmos temas contra o mercado inteiro, e o percentil de BDR é medido só entre BDRs).
 * - Cada indicador pesa igual. Pesar por grupo daria à volatilidade, a única linha de risco com direção, um
 *   quinto da nota.
 * - Sem número (traço) ou "não se aplica" (`naFin` em banco e seguradora): a empresa não entra na linha, e a
 *   linha não conta para ela. Não é punida nem premiada.
 * - Múltiplo sem número POR CAUSA de prejuízo, EBITDA negativo ou patrimônio negativo (`fim` na linha) vai
 *   para o fim da fila, e não para fora dela: o pacote do site manda P/L nulo para quem tem prejuízo, e sem
 *   isso a empresa no vermelho pulava a linha e ficava na frente de quem tem lucro e múltiplo alto. O mesmo
 *   vale para número zero ou negativo em linha `pos`. Os que vão para o fim empatam entre si.
 * - Empate divide a posição: duas empatadas em 1º e 2º ficam com 1,5 cada. Linha com menos de duas empresas
 *   ou com todas iguais não diz nada e não conta.
 * - Posições (geral e por grupo) saem da nota já arredondada, que é a que aparece: duas empresas mostrando
 *   55 dividem a posição em vez de uma ficar em 1º e a outra em 2º por uma casa que ninguém vê.
 * - Empresa com menos de `minLinhas` indicadores fica sem nota e sem posição, no fim da lista.
 *
 * Arquivo sem `import` nem `export` de propósito: o site o carrega como script comum antes do app.js
 * (window.PrismaRanking) e o teste o importa só pelo efeito (tests/comparar-ranking.test.mjs).
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const iguais = (a, b) => a === b || Math.abs(a - b) < 1e-9;
  /** Arredonda para inteiro sem deixar 37,499999999 (que é 37,5 com erro de ponto flutuante) cair para 37. */
  const inteiro = (x) => Math.round(x + 1e-9);

  /**
   * A fila de uma linha da tabela: quem entra, em que posição e com quantos pontos.
   * @param {{dir?: number, pos?: boolean, naFin?: boolean, v: Function, fim?: Function}} l linha de GRUPOS_CMP
   * @param {Array<{t: string, fin?: boolean}>} emps empresas comparadas
   * @returns {null | Array<{t: string, x: number|null, posicao: number, pontos: number}>} null quando a linha
   *   não diz nada (sem direção, menos de duas empresas na fila, ou todas iguais). A posição pode ser
   *   fracionária (empate) e os pontos vão de 1 (melhor) a 0 (pior).
   */
  function filaDaLinha(l, emps) {
    if (!l || !l.dir || typeof l.v !== 'function') return null;
    const dentro = [];
    for (const e of emps) {
      if (l.naFin && e.fin) continue;
      const x = l.v(e);
      // chave: maior é melhor. Vai para o fim (-Infinity) quem não tem múltiplo por estar no vermelho.
      if (fin(x)) dentro.push({ t: e.t, x, chave: l.pos && x <= 0 ? -Infinity : l.dir > 0 ? x : -x });
      else if (typeof l.fim === 'function' && l.fim(e)) dentro.push({ t: e.t, x: null, chave: -Infinity });
    }
    const n = dentro.length;
    if (n < 2 || dentro.every((p) => iguais(p.chave, dentro[0].chave))) return null;
    return dentro.map((p) => {
      const aFrente = dentro.filter((o) => o.chave > p.chave && !iguais(o.chave, p.chave)).length;
      const empatadas = dentro.filter((o) => iguais(o.chave, p.chave)).length;   // conta com ela mesma
      const posicao = aFrente + (empatadas + 1) / 2;
      return { t: p.t, x: p.x, posicao, pontos: (n - posicao) / (n - 1) };
    });
  }

  /** Quem leva o destaque da linha: as primeiras da fila (empate destaca todas; linha que não diz nada, ninguém). */
  function melhoresDaLinha(l, emps) {
    const fila = filaDaLinha(l, emps);
    if (!fila) return new Set();
    const topo = Math.min(...fila.map((p) => p.posicao));
    return new Set(fila.filter((p) => p.posicao === topo).map((p) => p.t));
  }

  /** Posição de cada nota entre as notas dadas: 1 + quantas são maiores (iguais dividem a posição). */
  const posicaoEntre = (nota, notas) => 1 + notas.filter((x) => x > nota).length;

  /**
   * @param {Array<{t: string, fin?: boolean}>} emps empresas comparadas, na ordem da tela
   * @param {Array<{nome: string, rank?: boolean, linhas: Array}>} grupos GRUPOS_CMP do app.js
   * @param {{minLinhas?: number}} [opcoes]
   * @returns {{indicadores: number, grupos: string[], empresas: Array<{t: string, nota: number|null,
   *   posicao: number|null, linhas: number, lidera: number, grupos: Object}>}} `indicadores` é quantas linhas
   *   contaram; `empresas` vem da 1ª para a última, e quem não tem nota fica no fim, na ordem da tela.
   */
  function rankingDasComparadas(emps, grupos, { minLinhas = 5 } = {}) {
    const soma = new Map(emps.map((e) => [e.t, { pontos: 0, linhas: 0, lidera: 0, grupos: new Map() }]));
    const nomes = [];
    let indicadores = 0;
    for (const g of grupos) {
      if (!g || !g.rank) continue;
      let contou = false;
      for (const l of g.linhas || []) {
        const fila = filaDaLinha(l, emps);
        if (!fila) continue;
        indicadores++; contou = true;
        const topo = Math.min(...fila.map((p) => p.posicao));
        for (const p of fila) {
          const s = soma.get(p.t);
          s.pontos += p.pontos; s.linhas++;
          if (p.posicao === topo) s.lidera++;
          const sg = s.grupos.get(g.nome) || { pontos: 0, linhas: 0 };
          sg.pontos += p.pontos; sg.linhas++;
          s.grupos.set(g.nome, sg);
        }
      }
      if (contou) nomes.push(g.nome);
    }
    const linhas = emps.map((e) => {
      const s = soma.get(e.t);
      return { t: e.t, nota: s.linhas >= minLinhas ? inteiro(100 * s.pontos / s.linhas) : null, posicao: null, linhas: s.linhas, lidera: s.lidera,
        grupos: Object.fromEntries(nomes.filter((n) => s.grupos.has(n)).map((n) => [n, { nota: inteiro(100 * s.grupos.get(n).pontos / s.grupos.get(n).linhas), posicao: null, linhas: s.grupos.get(n).linhas }])) };
    });
    const comNota = linhas.filter((x) => x.nota !== null);
    for (const x of comNota) x.posicao = posicaoEntre(x.nota, comNota.map((y) => y.nota));
    // Por grupo, a posição é entre as empresas que têm nota geral e número naquele grupo.
    for (const n of nomes) {
      const notas = comNota.filter((x) => x.grupos[n]).map((x) => x.grupos[n].nota);
      for (const x of comNota) if (x.grupos[n]) x.grupos[n].posicao = posicaoEntre(x.grupos[n].nota, notas);
    }
    const ordem = new Map(emps.map((e, i) => [e.t, i]));
    linhas.sort((a, b) => (a.posicao ?? Infinity) - (b.posicao ?? Infinity) || ordem.get(a.t) - ordem.get(b.t));
    return { indicadores, grupos: nomes, empresas: linhas };
  }

  raiz.PrismaRanking = { filaDaLinha, melhoresDaLinha, rankingDasComparadas };
})(typeof globalThis !== 'undefined' ? globalThis : window);
