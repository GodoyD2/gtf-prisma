/*
 * Contas das três ferramentas do modo Trader (30/11/2026): "Quem mais se mexe", "Varredura técnica" e "Testar uma
 * regra" (os painéis estão no research/pro-paineis.js). PURO: recebe séries, devolve números. É FATO, nunca sinal:
 * nada aqui classifica um papel como compra ou venda, e o teste de regra não procura parâmetro nenhum.
 *
 * Médias e IFR são os do gráfico avançado (PrismaGraficoAvancado), para o painel e o gráfico nunca divergirem.
 * Script comum, sem import nem export (window.PrismaFerramentas), como o comparar-ranking.js; o teste o importa pelo
 * efeito, depois do grafico-avancado.js.
 */
(function (raiz) {
  'use strict';
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const pos = (x) => fin(x) && x > 0;
  const GA = () => raiz.PrismaGraficoAvancado || {};
  const PREGOES_52S = 252; // o mesmo do app/js/leitura-tecnica.js

  /** Amplitude do dia: (máxima - mínima) / abertura; sem abertura, sobre o fechamento anterior. */
  function amplitude({ o, h, l, ant } = {}) {
    const base = pos(o) ? o : pos(ant) ? ant : null;
    if (!base || !pos(h) || !pos(l) || h < l) return null;
    return (h - l) / base;
  }
  /** Desvio-padrão anualizado (252) dos últimos n retornos diários. */
  function volatilidade(c, n) {
    if (!Array.isArray(c) || c.length < n + 1 || n < 2) return null;
    const r = [];
    for (let i = c.length - n; i < c.length; i++) {
      if (!pos(c[i]) || !pos(c[i - 1])) return null;
      r.push(c[i] / c[i - 1] - 1);
    }
    const m = r.reduce((s, x) => s + x, 0) / n;
    return Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1)) * Math.sqrt(252);
  }
  /** A volatilidade dos últimos 20 pregões em vezes a dos últimos 250 (1,8 = 1,8x). */
  function razaoVol(c, curta = 20, longa = 250) {
    const a = volatilidade(c, curta); const b = volatilidade(c, longa);
    return fin(a) && b > 0 ? a / b : null;
  }

  /**
   * A série do papel com o preço de agora. `serie` e `datas` são as do pacote, pareadas (valor nulo sai); `agora` é
   * { d, c, parcial }: no mesmo dia do último ponto, troca; depois dele, entra; antes, é ignorado. `parcial` diz que o
   * último ponto é de pregão em andamento. `ultimoParcial` é o mesmo, do último ponto que já veio no pacote.
   */
  function comPreco(datas, serie, agora, ultimoParcial = null) {
    const d = []; const c = [];
    for (let i = 0; i < Math.min(datas?.length || 0, serie?.length || 0); i++) if (datas[i] && pos(serie[i])) { d.push(datas[i]); c.push(serie[i]); }
    const n = d.length;
    let parcial = !!(n && ultimoParcial && d[n - 1] === ultimoParcial);
    if (n && agora?.d && pos(agora.c)) {
      if (agora.d === d[n - 1]) { c[n - 1] = agora.c; parcial = !!agora.parcial; }
      else if (agora.d > d[n - 1]) { d.push(agora.d); c.push(agora.c); parcial = !!agora.parcial; }
    }
    return { d, c, parcial };
  }
  /** Só os pregões encerrados. */
  const fechados = (s) => (s.parcial ? { d: s.d.slice(0, -1), c: s.c.slice(0, -1), parcial: false } : s);

  /** O último cruzamento do fechamento com a média de n pregões, entre os últimos `janela` pregões. */
  function cruzamento(c, d, n = 200, janela = 5) {
    const m = GA().sma(c, n);
    for (let i = c.length - 1; i >= Math.max(1, c.length - janela); i--) {
      if (!fin(m[i]) || !fin(m[i - 1])) return null;
      const acima = c[i] > m[i]; const antes = c[i - 1] > m[i - 1];
      if (acima !== antes) return { i, d: d[i], para: acima ? 'cima' : 'baixo', media: m[i], ultimo: i === c.length - 1 };
    }
    return null;
  }
  /** O último ponto contra os 251 anteriores (52 semanas = 252 pregões). Menos que isso de história não conta. */
  function extremos52(c) {
    if (c.length < PREGOES_52S) return null;
    const u = c[c.length - 1]; let mx = -Infinity; let mn = Infinity;
    for (let i = c.length - PREGOES_52S; i < c.length - 1; i++) { if (c[i] > mx) mx = c[i]; if (c[i] < mn) mn = c[i]; }
    return { maxAnterior: mx, minAnterior: mn, novaMax: u > mx, novaMin: u < mn };
  }
  /** Tudo o que a varredura olha num papel. */
  function tecnico({ d, c, parcial }) {
    if (!c || c.length < 15) return null;
    const ifr = GA().rsi(c, 14);
    return { d: d[d.length - 1], c: c[c.length - 1], parcial: !!parcial, ifr: ifr[ifr.length - 1], cruz: cruzamento(c, d), ext: extremos52(c) };
  }
  const CONDICOES = {
    ifrBaixo: (t) => fin(t.ifr) && t.ifr < 30,
    ifrAlto: (t) => fin(t.ifr) && t.ifr > 70,
    mm200: (t) => !!t.cruz,
    max52: (t) => !!t.ext?.novaMax,
    min52: (t) => !!t.ext?.novaMin,
  };

  /* ------------------------------------------------------------------ testar uma regra */
  const inteiro = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
  /** null quando a regra está completa; senão, o que falta, em palavras. */
  function erroDaRegra(r) {
    if (!r?.tipo) return 'Escolha a regra.';
    if (r.custo != null && !(fin(r.custo) && r.custo >= 0 && r.custo <= 0.2)) return 'O custo vai de 0 a 20%.';
    if (r.tipo === 'medias') {
      if (!inteiro(r.curta, 1, 500) || !inteiro(r.longa, 2, 500)) return 'Preencha os dois períodos, em pregões inteiros até 500.';
      return r.curta < r.longa ? null : 'A média curta precisa ter menos pregões que a longa.';
    }
    if (r.tipo === 'ifr') {
      if (!fin(r.entra) || !fin(r.sai) || r.entra <= 0 || r.sai >= 100) return 'Preencha os dois níveis, entre 0 e 100.';
      return r.entra <= r.sai ? null : 'O nível de entrada não pode passar do de saída.';
    }
    if (r.tipo === 'rompimento') return inteiro(r.n, 1, 500) && inteiro(r.m, 1, 500) ? null : 'Preencha os dois períodos, em pregões inteiros até 500.';
    return 'Regra desconhecida.';
  }
  /** Para cada pregão: entra(i) e sai(i), olhando só o que já tinha acontecido até o fechamento dele. */
  function gatilhos(v, r) {
    const { c } = v;
    if (r.tipo === 'medias') {
      const f = r.media === 'MME' ? GA().ema : GA().sma;
      const a = f(c, r.curta); const b = f(c, r.longa);
      const ok = (i) => i > 0 && fin(a[i]) && fin(b[i]) && fin(a[i - 1]) && fin(b[i - 1]);
      return { entra: (i) => ok(i) && a[i] > b[i] && a[i - 1] <= b[i - 1], sai: (i) => ok(i) && a[i] < b[i] && a[i - 1] >= b[i - 1] };
    }
    if (r.tipo === 'ifr') {
      const x = GA().rsi(c, 14);
      return { entra: (i) => fin(x[i]) && x[i] < r.entra, sai: (i) => fin(x[i]) && x[i] > r.sai };
    }
    const h = v.h || c; const l = v.l || c; // o pregão do evento fica fora da janela: senão nada rompe a própria máxima
    return {
      entra: (i) => { if (i < r.n) return false; for (let k = i - r.n; k < i; k++) if (h[k] >= c[i]) return false; return true; },
      sai: (i) => { if (i < r.m) return false; for (let k = i - r.m; k < i; k++) if (l[k] <= c[i]) return false; return true; },
    };
  }
  /** O último pregão até `anos` anos antes do fim (0 = desde o início): a régua de janela do site. */
  function inicioDoPeriodo(d, anos) {
    if (!anos || !d.length) return 0;
    const u = d[d.length - 1];
    const corte = `${Number(u.slice(0, 4)) - anos}${u.slice(4)}`;
    let i = 0;
    while (i + 1 < d.length && d[i + 1] <= corte) i++;
    return i;
  }
  const quedaMaxima = (s) => { let pico = -Infinity; let pior = 0; for (const x of s) { if (x > pico) pico = x; pior = Math.min(pior, x / pico - 1); } return pior; };
  /**
   * Testa a regra nas velas { d, h, l, c } de pregões encerrados. Só comprado, tudo dentro ou tudo fora, entrada e saída
   * no fechamento do pregão do evento. As médias e o IFR usam a história inteira; as operações, só o período. O custo
   * (fração) sai uma vez por operação, na entrada, e uma vez do comprar e segurar. Operação aberta no fim é marcada
   * pelo último fechamento, entra no acumulado e fica fora do percentual de acertos.
   */
  function testarRegra(v, regra) {
    const erro = erroDaRegra(regra);
    if (erro) return { erro };
    const { d, c } = v;
    const i0 = inicioDoPeriodo(d, regra.anos || 0);
    const n = c.length;
    if (n - i0 < 2) return { erro: 'Este papel não tem pregões suficientes no período.' };
    const custo = regra.custo || 0;
    const g = gatilhos(v, regra);
    const ops = [];
    let eq = 1; let op = null; let dentro = 0;
    const curva = []; const segurar = [];
    for (let i = i0; i < n; i++) {
      if (op) {
        dentro++;
        eq = op.eq0 * (c[i] / op.pe);
        if (g.sai(i)) { ops.push({ de: op.d, ate: d[i], pe: op.pe, ps: c[i], r: (c[i] / op.pe) * (1 - custo) - 1, pregoes: i - op.i, aberta: false }); op = null; }
      } else if (i < n - 1 && g.entra(i)) { // no último pregão não há o que medir
        eq *= 1 - custo;
        op = { i, d: d[i], pe: c[i], eq0: eq };
      }
      curva.push(eq);
      segurar.push((c[i] / c[i0]) * (1 - custo));
    }
    if (op) ops.push({ de: op.d, ate: d[n - 1], pe: op.pe, ps: c[n - 1], r: (c[n - 1] / op.pe) * (1 - custo) - 1, pregoes: n - 1 - op.i, aberta: true });
    const fech = ops.filter((x) => !x.aberta);
    return {
      de: d[i0], ate: d[n - 1], datas: d.slice(i0), curva, segurar, ops,
      operacoes: ops.length, encerradas: fech.length, acertos: fech.length ? fech.filter((x) => x.r > 0).length / fech.length : null,
      acumulado: curva[curva.length - 1] - 1, acumuladoSegurar: segurar[segurar.length - 1] - 1,
      // O capital inicial entra na conta da queda, para o custo da primeira entrada também aparecer.
      queda: quedaMaxima([1, ...curva]), quedaSegurar: quedaMaxima([1, ...segurar]),
      mediaPregoes: ops.length ? ops.reduce((s, x) => s + x.pregoes, 0) / ops.length : null,
      tempoDentro: dentro / (n - 1 - i0),
      desdeOInicio: !regra.anos || (i0 === 0 && d[0] > `${Number(d[n - 1].slice(0, 4)) - regra.anos}${d[n - 1].slice(4)}`),
    };
  }

  raiz.PrismaFerramentas = { amplitude, volatilidade, razaoVol, comPreco, fechados, cruzamento, extremos52, tecnico, CONDICOES, erroDaRegra, gatilhos, inicioDoPeriodo, quedaMaxima, testarRegra, PREGOES_52S };
})(typeof globalThis !== 'undefined' ? globalThis : window);
