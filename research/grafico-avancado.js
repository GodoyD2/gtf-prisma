/* Gráfico avançado da página da ação (research/#/acao/<PAPEL>), no estilo do TradingView. Pedido do dono em
 * 23/11/2026: "leva pra dentro do site, na página de cada ação (sendo ativável, não por default)". Liga pelo
 * botão "Gráfico avançado" do cartão de cotação (research/app.js); este arquivo, o CSS e o motor só são
 * baixados nessa hora, e quem não liga não paga nada.
 *
 * Motor: TradingView Lightweight Charts 5.2.1 (research/vendor/, Apache 2.0). A licença pede, na página, o aviso do
 * NOTICE e um link para o tradingview.com (AVISO_TV): no pé do cartão e, no Pro, que não tem pé, num canto do gráfico
 * de cima. O logo no gráfico (attributionLogo) saiu a pedido do dono em 24/11/2026; pelo README do motor, ele é só
 * um dos jeitos de cumprir o link. Indicadores e desenhos são conta daqui; os desenhos ficam no navegador de quem
 * desenhou (localStorage), por papel.
 *
 * Dados: historico/velas/<PAPEL>.json (scripts/historico-velas.mjs: abertura, máxima, mínima, fechamento e
 * volume desde 2000, no ajuste da série de historico/precos/) e as marcas F/R/C/D da página. Sem o arquivo de
 * velas, o gráfico fica com o fechamento (linha) e os mesmos indicadores. Fechamento diário: nada é intraday.
 *
 * O que o protótipo (prototipo/grafico/, 23/11/2026) mostrou e está tratado aqui:
 * - setData dentro do evento do mouse dispara o evento de novo, e a prévia do desenho virava um laço sem
 *   fim: ela vai para o quadro seguinte e só quando o ponto muda;
 * - painel criado depois herda a escala log do primeiro (o MACD virava uma onda quadrada): o modo vai
 *   painel a painel;
 * - a janela pedida só vale no quadro seguinte e a largura chega depois: lockVisibleTimeRangeOnResize, e a
 *   janela, as marcas e as legendas são refeitas depois do primeiro desenho;
 * - dois cliques rápidos viram duplo clique e o segundo some: o duplo clique vale como clique e, se o motor
 *   não entregar nenhum, o clique é refeito com a última posição do mouse;
 * - com o minBarSpacing padrão o "Tudo" do diário mostrava uns 2 mil dos 6.665 pregões.
 */
(function (raiz) {
  const fin = Number.isFinite;

  // ---------------------------------------------------------------- indicadores (puros, testados em Node)
  function sma(v, n) {
    const out = new Array(v.length).fill(null);
    let s = 0;
    for (let i = 0; i < v.length; i++) {
      s += v[i];
      if (i >= n) s -= v[i - n];
      if (i >= n - 1) out[i] = s / n;
    }
    return out;
  }
  /** Média exponencial começando pela simples dos n primeiros. Aceita nulos no começo (sinal do MACD). */
  function ema(v, n) {
    const out = new Array(v.length).fill(null);
    const k = 2 / (n + 1);
    let e = null; let s = 0; let c = 0;
    for (let i = 0; i < v.length; i++) {
      const x = v[i];
      if (x == null) continue;
      if (e == null) { s += x; c++; if (c === n) { e = s / n; out[i] = e; } continue; }
      e = x * k + e * (1 - k);
      out[i] = e;
    }
    return out;
  }
  /** IFR de Wilder: média suavizada dos ganhos e das perdas. */
  function rsi(c, n = 14) {
    const out = new Array(c.length).fill(null);
    let g = 0; let p = 0;
    for (let i = 1; i < c.length; i++) {
      const d = c[i] - c[i - 1];
      const sobe = Math.max(d, 0); const desce = Math.max(-d, 0);
      if (i <= n) {
        g += sobe; p += desce;
        if (i === n) { g /= n; p /= n; out[i] = p === 0 ? 100 : 100 - 100 / (1 + g / p); }
        continue;
      }
      g = (g * (n - 1) + sobe) / n;
      p = (p * (n - 1) + desce) / n;
      out[i] = p === 0 ? 100 : 100 - 100 / (1 + g / p);
    }
    return out;
  }
  function bollinger(c, n = 20, k = 2) {
    const m = sma(c, n);
    const sup = new Array(c.length).fill(null); const inf = sup.slice();
    for (let i = n - 1; i < c.length; i++) {
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += (c[j] - m[i]) ** 2;
      const dp = Math.sqrt(s / n);
      sup[i] = m[i] + k * dp; inf[i] = m[i] - k * dp;
    }
    return { m, sup, inf };
  }
  function macd(c, a = 12, b = 26, s = 9) {
    const ea = ema(c, a); const eb = ema(c, b);
    const linha = c.map((_, i) => (ea[i] != null && eb[i] != null ? ea[i] - eb[i] : null));
    const sinal = ema(linha, s);
    const hist = linha.map((x, i) => (x != null && sinal[i] != null ? x - sinal[i] : null));
    return { linha, sinal, hist };
  }
  /** Média simples que aceita nulos no começo (as linhas do Estocástico): começa quando há n valores seguidos. */
  function smaNulos(v, n) {
    const out = new Array(v.length).fill(null);
    let s = 0; let c = 0;
    for (let i = 0; i < v.length; i++) {
      if (v[i] == null) { s = 0; c = 0; continue; }
      s += v[i]; c++;
      if (c > n) s -= v[i - n];
      if (c >= n) out[i] = s / n;
    }
    return out;
  }
  /**
   * Estocástico lento: %K bruto = (fechamento − mínima de k) / (máxima de k − mínima de k), suavizado por média simples
   * de `suav`, e o %D é a média simples de `d` do %K. Máxima igual à mínima (papel parado) dá 50, não divisão por zero.
   */
  function estocastico(h, l, c, k = 14, suav = 3, d = 3) {
    const bruto = new Array(c.length).fill(null);
    for (let i = k - 1; i < c.length; i++) {
      let hh = -Infinity; let ll = Infinity;
      for (let j = i - k + 1; j <= i; j++) { if (h[j] > hh) hh = h[j]; if (l[j] < ll) ll = l[j]; }
      bruto[i] = hh === ll ? 50 : ((c[i] - ll) / (hh - ll)) * 100;
    }
    const pk = suav > 1 ? smaNulos(bruto, suav) : bruto;
    return { k: pk, d: smaNulos(pk, d) };
  }
  /**
   * ATR de Wilder: a amplitude verdadeira (a maior entre máxima − mínima e a distância de cada uma ao fechamento anterior;
   * na primeira vela, máxima − mínima), com a primeira média simples dos n primeiros e depois (ATR anterior × (n − 1) +
   * amplitude) / n. É a conta do ta.atr do TradingView.
   */
  function atr(h, l, c, n = 14) {
    const out = new Array(c.length).fill(null);
    let a = null; let s = 0;
    for (let i = 0; i < c.length; i++) {
      const tr = i === 0 ? h[i] - l[i] : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
      if (i < n) { s += tr; if (i === n - 1) { a = s / n; out[i] = a; } continue; }
      a = (a * (n - 1) + tr) / n; out[i] = a;
    }
    return out;
  }
  /**
   * ADX de Wilder: força da tendência, sem direção. Os movimentos direcionais e a amplitude são suavizados por Wilder a
   * partir da segunda vela; o ADX é a média de Wilder do DX, e o primeiro sai na vela 2n - 1.
   */
  function adx(h, l, c, n = 14) {
    const out = new Array(c.length).fill(null);
    let tr = 0; let mais = 0; let menos = 0; let s = 0; let a = null;
    for (let i = 1; i < c.length; i++) {
      const cima = h[i] - h[i - 1]; const baixo = l[i - 1] - l[i];
      const t = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
      const p = cima > baixo && cima > 0 ? cima : 0; const m = baixo > cima && baixo > 0 ? baixo : 0;
      if (i <= n) { tr += t; mais += p; menos += m; } else { tr = tr - tr / n + t; mais = mais - mais / n + p; menos = menos - menos / n + m; }
      if (i < n) continue;
      const soma = tr > 0 ? (mais + menos) / tr : 0;
      const dx = soma > 0 ? (Math.abs(mais - menos) / (mais + menos)) * 100 : 0;
      if (i < 2 * n - 1) { s += dx; continue; }
      a = a == null ? (s + dx) / n : (a * (n - 1) + dx) / n;
      out[i] = a;
    }
    return out;
  }
  /** Choppiness (E. W. Dreiss): 100 × log10(soma das amplitudes verdadeiras ÷ faixa de n velas) ÷ log10(n). Perto de 100, lateral. */
  function choppiness(h, l, c, n = 14) {
    const tr = c.map((_, i) => (i === 0 ? null : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]))));
    return c.map((_, i) => {
      if (i < n || n < 2) return null;
      let s = 0; let hh = -Infinity; let ll = Infinity;
      for (let j = i - n + 1; j <= i; j++) { s += tr[j]; if (h[j] > hh) hh = h[j]; if (l[j] < ll) ll = l[j]; }
      return hh > ll && s > 0 ? (100 * Math.log10(s / (hh - ll))) / Math.log10(n) : null;
    });
  }
  /*
   * Regime: tendência ou lateral, pelo ADX e pelo Choppiness. A classificação e a ordem dos testes são as de
   * openbb_technical/signals/regime.py (OpenBB, Copyright (c) 2021-2026 OpenBB Inc., Apache License 2.0), reescritas
   * aqui. Descreve o que o preço fez nas últimas velas; não diz direção nem o que vem depois.
   */
  const REGIMES = { forte: ['Tendência forte', '--e4'], fraca: ['Tendência fraca', '--e3'], lateral: ['Lateral', '--e5'], transicao: ['Transição', '--tinta-3'] };
  function regime(a, ch, corte = 25, lateral = 61.8) {
    if (!fin(a) || !fin(ch)) return 'transicao';
    if (a > corte && ch < lateral) return 'forte';
    if (a > corte / 2) return 'fraca';
    return ch > lateral ? 'lateral' : 'transicao';
  }
  /** OBV: soma o volume no dia de alta e subtrai no de baixa. Vela sem volume não mexe; sem volume nenhum, nulo. */
  function obv(c, v) {
    if (!v || !v.some((x) => fin(x))) return c.map(() => null);
    const out = new Array(c.length).fill(null);
    let o = 0; out[0] = 0;
    for (let i = 1; i < c.length; i++) {
      const vol = fin(v[i]) ? v[i] : 0;
      if (c[i] > c[i - 1]) o += vol; else if (c[i] < c[i - 1]) o -= vol;
      out[i] = o;
    }
    return out;
  }
  /**
   * VWAP de cada pregão: Σ(preço típico × volume) / Σ volume desde a primeira vela do dia, com o preço típico
   * (máxima + mínima + fechamento) / 3. Zera quando `diaDe(time)` muda. Vela sem volume (a do leilão, a em curso) não
   * pesa: o valor fica o da vela anterior; sem volume nenhum ainda no dia, o preço típico.
   */
  function vwap(barras, diaDe) {
    const out = new Array(barras.length).fill(null);
    let dia = null; let pv = 0; let vv = 0;
    for (let i = 0; i < barras.length; i++) {
      const b = barras[i]; const d = diaDe(b.time);
      if (d !== dia) { dia = d; pv = 0; vv = 0; }
      const tp = (b.high + b.low + b.close) / 3;
      if (fin(b.v) && b.v > 0) { pv += tp * b.v; vv += b.v; }
      out[i] = vv > 0 ? pv / vv : tp;
    }
    return out;
  }

  // ---------------------------------------------------------------- estrutura de mercado (puras)
  /*
   * Topos e fundos de swing, quebra de estrutura (BOS), mudança de caráter (CHoCH), blocos de ordem e lacunas: a lógica
   * foi portada de smart-money-concepts (https://github.com/joshyattridge/smart-money-concepts, licença MIT,
   * "Copyright (c) 2020 NeuralNine"; o texto inteiro em research/vendor/LICENSE-smart-money-concepts.txt). O que muda
   * em relação a ela, de propósito: nada é desenhado com vela que ainda não existia (a biblioteca inventa um swing na
   * primeira e na última vela, decide o BOS pelos quatro swings seguintes e só fica com topos e fundos alternados, o
   * que apaga e redesenha o passado); o bloco de ordem não usa volume. Tudo em passadas únicas sobre as velas
   * ({ high, low, open, close }): o gráfico refaz as contas a cada vela nova.
   */
  /**
   * Os topos (dir 1) e fundos (dir -1) de swing: a máxima maior que as das n velas anteriores e não menor que as das n
   * seguintes (no empate vale a primeira). Só existe confirmado, n velas depois (`conf`): as n últimas velas não têm
   * swing. Em ordem de vela; uma vela pode ser os dois.
   */
  function swings(b, n = 10) {
    const out = [];
    for (let i = n; i < b.length - n; i++) {
      let topo = true; let fundo = true;
      for (let k = 1; k <= n && (topo || fundo); k++) {
        if (b[i - k].high >= b[i].high || b[i + k].high > b[i].high) topo = false;
        if (b[i - k].low <= b[i].low || b[i + k].low < b[i].low) fundo = false;
      }
      if (topo) out.push({ i, dir: 1, p: b[i].high, conf: i + n });
      if (fundo) out.push({ i, dir: -1, p: b[i].low, conf: i + n });
    }
    return out;
  }
  /**
   * As quebras de estrutura: o FECHAMENTO passa do último topo (ou fundo) já confirmado. No sentido da quebra anterior
   * (ou a primeira) é BOS; no sentido contrário, CHoCH. Cada topo e cada fundo quebra uma vez só. { i: vela do swing,
   * j: vela da quebra, p: preço, dir, tipo }.
   */
  function quebrasDeEstrutura(b, sw) {
    const out = [];
    const porConf = sw.slice().sort((x, y) => x.conf - y.conf);
    let k = 0; let topo = null; let fundo = null; let tend = 0;
    for (let j = 0; j < b.length; j++) {
      // O swing confirmado nesta mesma vela só vale da seguinte em diante.
      while (k < porConf.length && porConf[k].conf < j) { if (porConf[k].dir > 0) topo = porConf[k]; else fundo = porConf[k]; k++; }
      for (const s of [topo, fundo]) {
        if (!s || (s.dir > 0 ? !(b[j].close > s.p) : !(b[j].close < s.p))) continue;
        out.push({ i: s.i, j, p: s.p, dir: s.dir, tipo: tend && tend !== s.dir ? 'CHoCH' : 'BOS' });
        tend = s.dir;
        if (s.dir > 0) topo = null; else fundo = null;
      }
    }
    return out;
  }
  /**
   * A primeira vela depois de cada `de` em que o preço passa do nível, para uma lista de { p, dir, de }: dir 1 espera a
   * máxima (>= p, ou > p com `estrito`), dir -1 a mínima. null quando ninguém chegou. As pendências ficam em ordem de
   * preço, então cada uma é olhada quando entra e quando sai, e não a cada vela.
   */
  function primeiraPassagem(b, itens, estrito = false) {
    const res = new Array(itens.length).fill(null);
    const ordem = itens.map((_, k) => k).sort((x, y) => itens[x].de - itens[y].de);
    // Pilhas com o nível mais perto do preço no fim: o topo mais baixo e o fundo mais alto são os primeiros a cair.
    const cima = []; const baixo = [];
    const por = (pilha, k, antes) => {
      let lo = 0; let hi = pilha.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (antes(itens[pilha[m]].p, itens[k].p)) lo = m + 1; else hi = m; }
      pilha.splice(lo, 0, k);
    };
    let z = 0;
    for (let j = 0; j < b.length; j++) {
      for (; z < ordem.length && itens[ordem[z]].de <= j; z++) { const k = ordem[z]; if (itens[k].dir > 0) por(cima, k, (a, p) => a >= p); else por(baixo, k, (a, p) => a <= p); }
      while (cima.length && (estrito ? b[j].high > itens[cima.at(-1)].p : b[j].high >= itens[cima.at(-1)].p)) res[cima.pop()] = j;
      while (baixo.length && (estrito ? b[j].low < itens[baixo.at(-1)].p : b[j].low <= itens[baixo.at(-1)].p)) res[baixo.pop()] = j;
    }
    return res;
  }
  /** Liquidez: os swings que o preço ainda não tocou (a máxima de nenhuma vela seguinte chegou ao topo, nem a mínima ao fundo). */
  function liquidez(b, sw) {
    const toque = primeiraPassagem(b, sw.map((s) => ({ p: s.p, dir: s.dir, de: s.i + 1 })));
    return sw.filter((_, k) => toque[k] == null);
  }
  /**
   * Blocos de ordem: em cada quebra para cima, a vela de menor mínima entre o topo quebrado e a quebra (no empate, a
   * última); para baixo, a de maior máxima. A zona é a vela inteira e vale da quebra em diante, até o preço atravessá-la
   * (mínima abaixo da base; máxima acima do alto): `fim` é a vela em que isso aconteceu, null enquanto não.
   */
  function blocosDeOrdem(b, quebras) {
    const out = quebras.map((q) => {
      let m = q.i + 1;
      for (let k = q.i + 2; k < q.j; k++) if (q.dir > 0 ? b[k].low <= b[m].low : b[k].high >= b[m].high) m = k;
      return { i: m, j: q.j, dir: q.dir, alto: b[m].high, base: b[m].low };
    });
    const fim = primeiraPassagem(b, out.map((z) => ({ p: z.dir > 0 ? z.base : z.alto, dir: -z.dir, de: z.j })), true);
    // Duas quebras podem sair da mesma vela: fica a primeira.
    const vistas = new Set();
    return out.map((z, k) => ({ ...z, fim: fim[k] })).filter((z) => { const c = `${z.i}|${z.dir}`; if (vistas.has(c)) return false; vistas.add(c); return true; });
  }
  /**
   * Lacunas de preço (FVG): três velas em que a máxima da primeira fica abaixo da mínima da terceira, com a do meio de
   * alta (ou o espelho, de baixa). A zona é o vão; `fim` é a primeira vela depois da terceira que volta a tocá-la.
   */
  function lacunas(b) {
    const out = [];
    for (let i = 1; i + 1 < b.length; i++) {
      const a = b[i - 1]; const c = b[i + 1];
      if (b[i].close > b[i].open && a.high < c.low) out.push({ i, dir: 1, alto: c.low, base: a.high });
      else if (b[i].close < b[i].open && a.low > c.high) out.push({ i, dir: -1, alto: a.low, base: c.high });
    }
    const fim = primeiraPassagem(b, out.map((z) => ({ p: z.dir > 0 ? z.alto : z.base, dir: -z.dir, de: z.i + 2 })));
    return out.map((z, k) => ({ ...z, fim: fim[k] }));
  }
  /**
   * Banda de tendência por ATR: ponto médio da vela ± k × ATR. A banda de baixo só sobe e a de cima só desce enquanto o
   * fechamento não as atravessa; vale a de baixo com o preço acima (dir 1) e a de cima com o preço abaixo (dir -1), e ela
   * troca de lado quando o fechamento atravessa a que valia. Começa na primeira vela com ATR, do lado em que o
   * fechamento está do ponto médio. Só visual: não é sinal.
   */
  function bandaAtr(b, n = 10, k = 3) {
    const at = atr(b.map((x) => x.high), b.map((x) => x.low), b.map((x) => x.close), n);
    const v = new Array(b.length).fill(null); const dir = new Array(b.length).fill(0);
    let sup = null; let inf = null; let d = 0;
    for (let i = 0; i < b.length; i++) {
      if (at[i] == null) continue;
      const m = (b[i].high + b[i].low) / 2; const s0 = m + k * at[i]; const i0 = m - k * at[i];
      if (sup == null) { sup = s0; inf = i0; d = b[i].close >= m ? 1 : -1; } else {
        const ant = b[i - 1].close;
        sup = s0 < sup || ant > sup ? s0 : sup;
        inf = i0 > inf || ant < inf ? i0 : inf;
        if (d > 0 && b[i].close < inf) d = -1; else if (d < 0 && b[i].close > sup) d = 1;
      }
      dir[i] = d; v[i] = d > 0 ? inf : sup;
    }
    return { v, dir };
  }
  /**
   * Perfil de volume das velas de i0 a i1 (inclusive): a faixa de preço delas dividida em `n` partes iguais, com o volume
   * de cada vela espalhado por igual entre a mínima e a máxima dela (o negócio a negócio não existe aqui). poc é a
   * parte de maior volume (no empate, a mais baixa). null sem volume na janela.
   */
  function perfilDeVolume(b, i0, i1, n = 40) {
    const a = Math.max(0, i0); const z = Math.min(b.length - 1, i1);
    let lo = Infinity; let hi = -Infinity; let total = 0;
    for (let i = a; i <= z; i++) { if (!(b[i].v > 0)) continue; lo = Math.min(lo, b[i].low); hi = Math.max(hi, b[i].high); total += b[i].v; }
    if (!(total > 0)) return null;
    if (hi === lo) return { lo, hi, passo: 0, vol: [total], poc: 0, pocPreco: lo, total };
    const passo = (hi - lo) / n; const vol = new Array(n).fill(0);
    const parte = (p) => Math.min(n - 1, Math.max(0, Math.floor((p - lo) / passo)));
    for (let i = a; i <= z; i++) {
      const x = b[i];
      if (!(x.v > 0)) continue;
      const k0 = parte(x.low); const k1 = parte(x.high); const vao = x.high - x.low;
      if (k0 === k1 || !(vao > 0)) { vol[k0] += x.v; continue; }
      for (let k = k0; k <= k1; k++) { const fatia = Math.min(x.high, lo + (k + 1) * passo) - Math.max(x.low, lo + k * passo); if (fatia > 0) vol[k] += (x.v * fatia) / vao; }
    }
    let poc = 0;
    for (let k = 1; k < n; k++) if (vol[k] > vol[poc] * (1 + 1e-9)) poc = k;
    return { lo, hi, passo, vol, poc, pocPreco: lo + (poc + 0.5) * passo, total };
  }
  // Global à parte, como o PrismaGraficoDesenho: para os testes (tests/grafico-estrutura.test.mjs).
  raiz.PrismaGraficoEstrutura = { swings, quebrasDeEstrutura, primeiraPassagem, liquidez, blocosDeOrdem, lacunas, bandaAtr, perfilDeVolume };

  // ---------------------------------------------------------------- velas (puras)
  function inicioDaSemana(d) {
    const t = Date.parse(`${d}T00:00:00Z`);
    const dia = new Date(t).getUTCDay();
    return new Date(t - ((dia + 6) % 7) * 864e5).toISOString().slice(0, 10);
  }
  /** Velas do período pedido a partir das diárias; a vela leva a data do primeiro pregão do período. */
  function agregar(v, tf) {
    const out = [];
    const chave = tf === 'S' ? inicioDaSemana : tf === 'M' ? (d) => d.slice(0, 7) : (d) => d;
    let atual = null; let k = null;
    for (let i = 0; i < v.d.length; i++) {
      const kk = chave(v.d[i]);
      const vol = v.v ? v.v[i] : null;
      if (kk !== k) {
        atual = { time: v.d[i], open: v.o[i], high: v.h[i], low: v.l[i], close: v.c[i], v: vol };
        out.push(atual); k = kk; continue;
      }
      atual.high = Math.max(atual.high, v.h[i]); atual.low = Math.min(atual.low, v.l[i]); atual.close = v.c[i];
      if (vol != null) atual.v = (atual.v || 0) + vol;
    }
    return out;
  }
  /** historico/velas/<PAPEL>.json no calendário de historico/precos/datas.json (null é dia sem negócio). */
  function velasDoArquivo(arq, datas) {
    if (!arq || !Array.isArray(arq.c) || !Array.isArray(datas) || !fin(arq.i)) return null;
    const out = { d: [], o: [], h: [], l: [], c: [], v: [], soFechamento: false };
    for (let k = 0; k < arq.c.length; k++) {
      const c = arq.c[k]; const d = datas[arq.i + k];
      if (!fin(c) || !d) continue;
      const o = fin(arq.o?.[k]) ? arq.o[k] : c; const h = fin(arq.h?.[k]) ? arq.h[k] : c; const l = fin(arq.l?.[k]) ? arq.l[k] : c;
      out.d.push(d); out.o.push(o); out.h.push(Math.max(h, o, c)); out.l.push(Math.min(l, o, c)); out.c.push(c);
      out.v.push(fin(arq.v?.[k]) ? arq.v[k] : null);
    }
    return out.d.length ? out : null;
  }
  /** Só o fechamento (historico/precos/<PAPEL>.json), para papel sem arquivo de velas. */
  function fechamentoDoArquivo(arq, datas, desde = '2000-01-01') {
    if (!arq || !Array.isArray(arq.c) || !Array.isArray(datas) || !fin(arq.i)) return null;
    const out = { d: [], o: [], h: [], l: [], c: [], v: null, soFechamento: true };
    for (let k = 0; k < arq.c.length; k++) {
      const c = arq.c[k]; const d = datas[arq.i + k];
      if (!fin(c) || !(c > 0) || !d || d < desde) continue;
      out.d.push(d); out.o.push(c); out.h.push(c); out.l.push(c); out.c.push(c);
    }
    return out.d.length ? out : null;
  }
  /**
   * historico/velas-fora/<TICKER>.json (scripts/historico-velas-fora.mjs): a ação de um BDR na bolsa de lá, em
   * dólares. O calendário é o de lá, não o da B3: a primeira data inteira (d0) e as seguintes em dias desde a
   * anterior (dd).
   */
  function velasForaDoArquivo(arq) {
    if (!arq || !Array.isArray(arq.c) || !Array.isArray(arq.dd) || !/^\d{4}-\d{2}-\d{2}$/.test(arq.d0 || '')) return null;
    const out = { d: [], o: [], h: [], l: [], c: [], v: [], soFechamento: false };
    let t = Date.parse(`${arq.d0}T00:00:00Z`);
    for (let k = 0; k < arq.c.length; k++) {
      if (k) t += (fin(arq.dd[k]) ? arq.dd[k] : 0) * 864e5;
      const c = arq.c[k];
      if (!fin(c) || !(c > 0)) continue;
      const d = new Date(t).toISOString().slice(0, 10);
      if (out.d.length && d <= out.d[out.d.length - 1]) continue; // o motor recusa data repetida ou fora de ordem
      const o = fin(arq.o?.[k]) ? arq.o[k] : c; const h = fin(arq.h?.[k]) ? arq.h[k] : c; const l = fin(arq.l?.[k]) ? arq.l[k] : c;
      out.d.push(d); out.o.push(o); out.h.push(Math.max(h, o, c)); out.l.push(Math.min(l, o, c)); out.c.push(c);
      out.v.push(fin(arq.v?.[k]) ? arq.v[k] : null);
    }
    return out.d.length ? out : null;
  }

  // ---------------------------------------------------------------- desenhos (puras)
  /** Distância em pixels do ponto (x, y) ao segmento de (x1, y1) a (x2, y2). */
  function distanciaAoSegmento(x, y, x1, y1, x2, y2) {
    const dx = x2 - x1; const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l2)) : 0;
    return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
  }
  /**
   * A parte de um desenho sob o ponto (x, y), em pixels: 'a' ou 'b' (as pontas: arrastar muda a inclinação) ou
   * 'corpo' (arrastar move o desenho inteiro), com a distância; null longe dele. geo: { tipo, a: {x, y},
   * b: {x, y}, niveis: [y] } (a linha horizontal só tem y e a vertical só tem x). A ponta tem uma folga maior que a
   * linha. Os desenhos da camada dizem quais são as alças (pontas: ['a', 'b', 'c']) e os traços do corpo (segs:
   * [[x1, y1, x2, y2]]), que entram no lugar do segmento de a até b: a semirreta passa de b, o retângulo não tem
   * diagonal.
   */
  function parteNoPonto(geo, x, y, tol) {
    if (!geo) return null;
    if (geo.tipo === 'horizontal') { const d = Math.abs(y - geo.y); return d <= tol ? { parte: 'corpo', dist: d } : null; }
    if (geo.tipo === 'vertical') { const d = Math.abs(x - geo.x); return d <= tol ? { parte: 'corpo', dist: d } : null; }
    if (geo.caixa) { const [cx, cy, cw, ch] = geo.caixa; if (x >= cx - tol && x <= cx + cw + tol && y >= cy - tol && y <= cy + ch + tol) return { parte: 'corpo', dist: 0 }; }
    let ponta = null;
    for (const k of geo.pontas || ['a', 'b']) {
      const pt = geo[k];
      if (!pt) continue;
      const dp = Math.hypot(x - pt.x, y - pt.y);
      if (dp <= tol + 3 && (!ponta || dp < ponta.dist)) ponta = { parte: k, dist: dp };
    }
    if (ponta) return ponta;
    let d = Infinity;
    if (geo.segs) for (const [x1, y1, x2, y2] of geo.segs) d = Math.min(d, distanciaAoSegmento(x, y, x1, y1, x2, y2));
    else d = distanciaAoSegmento(x, y, geo.a.x, geo.a.y, geo.b.x, geo.b.y);
    for (const ny of geo.niveis || []) d = Math.min(d, Math.abs(y - ny)); // os níveis do Fibonacci cruzam o gráfico
    return d <= tol ? { parte: 'corpo', dist: d } : null;
  }

  /**
   * Ramer-Douglas-Peucker: tira do traço do lápis os pontos que ficam a menos de `tol` pixels da reta entre os
   * vizinhos que sobram. Um traço de mão tem um ponto por evento do mouse (centenas); a forma fica com poucas dezenas.
   */
  function simplificar(pts, tol = 1.2) {
    if (!Array.isArray(pts) || pts.length < 3) return (pts || []).slice();
    const manter = new Uint8Array(pts.length); manter[0] = 1; manter[pts.length - 1] = 1;
    const pilha = [[0, pts.length - 1]];
    while (pilha.length) {
      const [i, j] = pilha.pop();
      let maior = -1; let k = -1;
      for (let m = i + 1; m < j; m++) {
        const d = distanciaAoSegmento(pts[m].x, pts[m].y, pts[i].x, pts[i].y, pts[j].x, pts[j].y);
        if (d > maior) { maior = d; k = m; }
      }
      if (maior > tol) { manter[k] = 1; pilha.push([i, k], [k, j]); }
    }
    return pts.filter((_, i) => manter[i]);
  }

  // ---------------------------------------------------------------- formato (pt-BR)
  const nfs = new Map();
  const nf = (a, b = a) => { const k = `${a}-${b}`; if (!nfs.has(k)) nfs.set(k, new Intl.NumberFormat('pt-BR', { minimumFractionDigits: a, maximumFractionDigits: b })); return nfs.get(k); };
  const sinal = (v) => (v > 0 ? '+' : v < 0 ? '−' : '');
  const num = (v, c) => (fin(v) ? `${v < 0 ? '−' : ''}${nf(c).format(Math.abs(v))}` : '—');
  const pct = (v) => (fin(v) ? `${sinal(v)}${nf(2).format(Math.abs(v))}%` : '—');
  const compacto = (v) => {
    if (!fin(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e9) return `${nf(1, 2).format(v / 1e9)} bi`;
    if (a >= 1e6) return `${nf(1, 1).format(v / 1e6)} mi`;
    if (a >= 1e3) return `${nf(0, 1).format(v / 1e3)} mil`;
    return nf(0).format(v);
  };
  const dataBr = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
  /** O dia ('AAAA-MM-DD') de uma vela: a data do diário como está; a vela de 5 min ou de 1 h (número) pela hora da bolsa. */
  const diaDoTempo = (t) => (typeof t === 'number' ? new Date(t * 1000).toISOString().slice(0, 10) : t);
  /** O rótulo de uma vela: a data no diário; dia e hora da bolsa na de 5 min ou de 1 h. */
  const rotuloDeTempo = (t) => (typeof t === 'number' ? `${dataBr(diaDoTempo(t))} ${new Date(t * 1000).toISOString().slice(11, 16)}` : dataBr(t));
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const iso = (t) => {
    if (t == null) return null;
    if (typeof t === 'string') return t;
    if (typeof t === 'number') return new Date(t * 1000).toISOString().slice(0, 10);
    if (typeof t === 'object' && 'year' in t) return `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
    return null;
  };
  /** '#rrggbb' (ou 'rgb(...)') com transparência, para o volume e o histograma. */
  const alfa = (cor, a) => {
    const h = /^#([0-9a-f]{6})$/i.exec(cor);
    if (h) { const n = parseInt(h[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
    const r = /^rgba?\(([^)]+)\)$/i.exec(cor);
    if (r) { const [x, y, z] = r[1].split(',').map((p) => p.trim()); return `rgba(${x},${y},${z},${a})`; }
    return cor;
  };

  // ---------------------------------------------------------------- régua e camada de desenho (puras)
  /** Dias corridos entre duas datas ISO, contados em UTC (sem fuso nem horário de verão no meio). */
  const diasEntre = (d0, d1) => Math.round((Date.parse(`${d1}T00:00:00Z`) - Date.parse(`${d0}T00:00:00Z`)) / 864e5);
  /**
   * A medida do ponto a até o ponto b ({ d: data, p: preço, i: índice da vela }): variação em preço e em %, velas e
   * dias corridos, tudo com sinal no sentido de a para b. null sem os dois preços ou com o de partida não positivo.
   */
  function medir(a, b) {
    if (!a || !b || !fin(a.p) || !fin(b.p) || !(a.p > 0)) return null;
    const intra = typeof a.d === 'number' && typeof b.d === 'number'; // velas de 5 min e de 1 h: o tempo também em minutos
    return { abs: b.p - a.p, pct: (b.p / a.p - 1) * 100, sobe: b.p >= a.p, velas: fin(a.i) && fin(b.i) ? b.i - a.i : null, dias: a.d && b.d ? diasEntre(diaDoTempo(a.d), diaDoTempo(b.d)) : null, minutos: intra ? Math.round((b.d - a.d) / 60) : null };
  }
  const UNIDADE_TF = { D: ['pregão', 'pregões', 'no mesmo pregão'], S: ['semana', 'semanas', 'na mesma semana'], M: ['mês', 'meses', 'no mesmo mês'], 5: ['vela', 'velas', 'na mesma vela'], 60: ['vela', 'velas', 'na mesma vela'] };
  /** As duas linhas do rótulo da régua: a variação em % na frente (é a pergunta de quem mede) e o tempo embaixo. */
  function rotuloDaMedida(m, tf = 'D', casasDoPreco = 2) {
    if (!m) return null;
    const u = UNIDADE_TF[tf] || UNIDADE_TF.D;
    const n = m.velas == null ? null : Math.abs(m.velas); const dias = m.dias == null ? null : Math.abs(m.dias);
    // No mesmo dia, a vela de 5 min e a de 1 h dizem o tempo em horas e minutos.
    const min = m.minutos == null ? null : Math.abs(m.minutos);
    const duracao = dias ? `${nf(0).format(dias)} ${dias === 1 ? 'dia' : 'dias'}` : min ? (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`) : '';
    const tempo = n == null ? '' : n === 0 ? u[2] : `${nf(0).format(n)} ${n === 1 ? u[0] : u[1]}${duracao ? ` · ${duracao}` : ''}`;
    return { variacao: `${pct(m.pct)} (${sinal(m.abs)}${nf(casasDoPreco).format(Math.abs(m.abs))})`, tempo };
  }
  /**
   * O trecho visível, dentro do retângulo de 0 a w por 0 a h (pixels), da reta que passa por p1 e p2: 'frente' é
   * a semirreta que sai de p1 na direção de p2, 'ambos' a reta inteira. Devolve as duas pontas ou null quando
   * nada dela cai no retângulo (recorte de Liang-Barsky).
   */
  function ateABorda(p1, p2, w, h, modo = 'frente') {
    const dx = p2.x - p1.x; const dy = p2.y - p1.y;
    if (!fin(dx) || !fin(dy) || (dx === 0 && dy === 0)) return null;
    let t0 = modo === 'ambos' ? -Infinity : 0; let t1 = Infinity;
    for (const [p, q] of [[-dx, p1.x], [dx, w - p1.x], [-dy, p1.y], [dy, h - p1.y]]) {
      if (p === 0) { if (q < 0) return null; continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
    }
    if (!fin(t0) || !fin(t1)) return null;
    return [{ x: p1.x + t0 * dx, y: p1.y + t0 * dy }, { x: p1.x + t1 * dx, y: p1.y + t1 * dy }];
  }
  /**
   * A paralela de um canal, em pixels: a base passa por a e b, e a paralela fica à distância vertical (oy) que o
   * ponto c tem da base no x dele. Vertical e não perpendicular, como no TradingView: é a diferença de preço que
   * se lê no eixo. null com a base em pé (a e b na mesma vela) ou sem algum ponto.
   */
  function paralelaDoCanal(a, b, c) {
    if (!a || !b || !c || a.x === b.x) return null;
    const oy = c.y - (a.y + (c.x - a.x) * (b.y - a.y) / (b.x - a.x));
    return { oy, a: { x: a.x, y: a.y + oy }, b: { x: b.x, y: b.y + oy } };
  }
  /**
   * Para onde vai um arrasto do gráfico, pelo quanto o mouse andou desde o toque do botão (pixels): 'livre' quando
   * sobe ou desce (6 px ou mais na vertical, e pelo menos metade do que andou para o lado), 'auto' quando vai para o
   * lado (12 px ou mais, quase sem subir ou descer), null enquanto não dá para dizer.
   */
  function direcaoDoArrasto(dx, dy) {
    const x = Math.abs(dx); const y = Math.abs(dy);
    if (y >= 6 && y >= x / 2) return 'livre';
    if (x >= 12 && y < x / 2) return 'auto';
    return null;
  }
  // Só para os testes (tests/grafico-desenhos.test.mjs): fica fora do PrismaGraficoAvancado para não dividir a linha
  // do export com quem mais mexe neste arquivo.
  raiz.PrismaGraficoDesenho = { simplificar, diasEntre, medir, rotuloDaMedida, ateABorda, paralelaDoCanal, direcaoDoArrasto };

  /*
   * Indicadores configuráveis (pedido de 25/11/2026: período, cor, espessura e fonte do preço; mais de uma média do
   * mesmo tipo; clicar no nome na legenda abre a configuração e o × tira). Cada um na tela é uma instância
   * { id, tipo, p: parâmetros, cor: nome da variável CSS, esp: espessura, fonte: 'c' | 'h' | 'l' }, guardada nas
   * escolhas do gráfico (prefs.lista). Tipo novo entra aqui e em montarSeries e atualizarLegendas.
   *   lugar: 'preco' (por cima das velas) ou 'painel' (painel próprio); params: os campos numéricos; fonte: aceita
   *   escolher fechamento, máxima ou mínima; seq: os períodos que uma nova média recebe, o primeiro que não estiver
   *   em uso; busca: outros nomes pelos quais a busca do menu acha o indicador.
   */
  const TIPOS = {
    mme: { nome: 'Média móvel exponencial', sigla: 'MME', lugar: 'preco', fonte: true, cor: '--e3', params: [{ k: 'n', nome: 'Período', min: 1, max: 500, padrao: 9 }], seq: [9, 21, 72, 200, 50], busca: 'ema media exponencial' },
    mms: { nome: 'Média móvel simples', sigla: 'MMS', lugar: 'preco', fonte: true, cor: '--e1', params: [{ k: 'n', nome: 'Período', min: 1, max: 500, padrao: 50 }], seq: [50, 200, 20, 100, 9], busca: 'sma ma media simples aritmetica' },
    bb: { nome: 'Bandas de Bollinger', sigla: 'Bollinger', lugar: 'preco', fonte: true, cor: '--tinta-3', params: [{ k: 'n', nome: 'Período', min: 2, max: 500, padrao: 20 }, { k: 'k', nome: 'Desvios', min: 0.1, max: 10, padrao: 2, passo: 0.1 }], busca: 'bb bandas desvio volatilidade' },
    vwap: { nome: 'VWAP', sigla: 'VWAP', lugar: 'preco', cor: '--e6', params: [], so: 'intra', nota: 'só no 5min e 1h, zera a cada pregão', busca: 'preco medio ponderado volume intradiario' },
    ifr: { nome: 'IFR (índice de força relativa)', sigla: 'IFR', lugar: 'painel', fonte: true, cor: '--e1', params: [{ k: 'n', nome: 'Período', min: 2, max: 200, padrao: 14 }, { k: 'sup', nome: 'Nível de cima', min: 1, max: 99, padrao: 70 }, { k: 'inf', nome: 'Nível de baixo', min: 1, max: 99, padrao: 30 }], busca: 'rsi forca relativa sobrecomprado sobrevendido' },
    macd: { nome: 'MACD', sigla: 'MACD', lugar: 'painel', fonte: true, cor: '--e2', params: [{ k: 'a', nome: 'Rápida', min: 1, max: 200, padrao: 12 }, { k: 'b', nome: 'Lenta', min: 2, max: 400, padrao: 26 }, { k: 's', nome: 'Sinal', min: 1, max: 200, padrao: 9 }], busca: 'convergencia divergencia medias' },
    esto: { nome: 'Estocástico lento', sigla: 'Estocástico', lugar: 'painel', cor: '--e3', params: [{ k: 'k', nome: '%K', min: 1, max: 200, padrao: 14 }, { k: 'suav', nome: 'Suavização do %K', min: 1, max: 50, padrao: 3 }, { k: 'd', nome: '%D', min: 1, max: 50, padrao: 3 }, { k: 'sup', nome: 'Nível de cima', min: 1, max: 99, padrao: 80 }, { k: 'inf', nome: 'Nível de baixo', min: 1, max: 99, padrao: 20 }], busca: 'stochastic stoch oscilador' },
    atr: { nome: 'ATR (amplitude média verdadeira)', sigla: 'ATR', lugar: 'painel', cor: '--e4', params: [{ k: 'n', nome: 'Período', min: 1, max: 200, padrao: 14 }], busca: 'average true range volatilidade amplitude' },
    regime: { nome: 'Regime (tendência ou lateral)', sigla: 'Regime', lugar: 'painel', cor: '--e4', params: [{ k: 'n', nome: 'Período', min: 2, max: 100, padrao: 14 }, { k: 'corte', nome: 'ADX de tendência', min: 5, max: 80, padrao: 25 }], busca: 'adx choppiness tendencia lateral forca dmi' },
    obv: { nome: 'OBV (saldo de volume)', sigla: 'OBV', lugar: 'painel', cor: '--e2', params: [], precisaVolume: true, busca: 'on balance volume saldo' },
    // Estrutura (30/11/2026): só visual. `nota` é a linha curta do menu e `ajuda` a explicação do "?" e da configuração.
    estr: { nome: 'Estrutura: topos, fundos, BOS e CHoCH', sigla: 'Estrutura', grupo: 'estrutura', lugar: 'preco', cor: '--e4', params: [{ k: 'n', nome: 'Velas do swing', min: 1, max: 100, padrao: 10 }], ajuda: 'Topo (ou fundo) é a máxima (ou mínima) maior que a das velas vizinhas de cada lado. BOS, tracejada: o fechamento passou do último topo ou fundo no mesmo sentido da quebra anterior. CHoCH, contínua: passou no sentido contrário. O topo só aparece depois de confirmado pelas velas seguintes', busca: 'smc smart money swing break of structure change of character market structure topo fundo quebra' },
    liq: { nome: 'Liquidez: topos e fundos sem toque', sigla: 'Liquidez', grupo: 'estrutura', lugar: 'preco', cor: '--e4', params: [{ k: 'n', nome: 'Velas do swing', min: 1, max: 100, padrao: 10 }, { k: 'max', nome: 'Linhas por lado', min: 1, max: 40, padrao: 6 }], ajuda: 'Linhas nas máximas e mínimas de swing a que o preço ainda não voltou, as mais perto do preço de agora. A linha some quando o preço chega nela', busca: 'smc smart money liquidity swing suporte resistencia maxima minima' },
    ob: { nome: 'Blocos de ordem (OB)', sigla: 'OB', grupo: 'estrutura', lugar: 'preco', cor: '--e4', semEsp: true, params: [{ k: 'n', nome: 'Velas do swing', min: 1, max: 100, padrao: 10 }, { k: 'max', nome: 'Blocos por lado', min: 1, max: 40, padrao: 4 }], ajuda: 'A vela mais baixa antes de uma quebra de estrutura para cima (ou a mais alta antes de uma para baixo). Só os mais recentes que o preço ainda não atravessou', busca: 'smc smart money order block bloco oferta demanda' },
    fvg: { nome: 'Lacunas de preço (FVG)', sigla: 'FVG', grupo: 'estrutura', lugar: 'preco', cor: '--e3', semEsp: true, params: [{ k: 'max', nome: 'Lacunas por lado', min: 1, max: 40, padrao: 4 }], ajuda: 'O vão entre a primeira e a terceira de três velas seguidas, quando elas não se encostam. Só as mais recentes a que o preço ainda não voltou', busca: 'smc smart money fair value gap imbalance desequilibrio lacuna' },
    pvol: { nome: 'Perfil de volume', sigla: 'Perfil de volume', grupo: 'estrutura', lugar: 'preco', cor: '--e2', semEsp: true, precisaVolume: true, params: [{ k: 'n', nome: 'Faixas de preço', min: 10, max: 200, padrao: 48 }], ajuda: 'O volume das velas à vista por faixa de preço, com o da vela espalhado entre a mínima e a máxima dela. POC é o preço de maior volume. Refeito com o zoom e a rolagem', busca: 'volume profile poc point of control vpvr histograma' },
    batr: { nome: 'Banda de tendência (ATR)', sigla: 'Banda ATR', grupo: 'estrutura', lugar: 'preco', cor: '--e4', esp: 2, params: [{ k: 'n', nome: 'Período', min: 1, max: 200, padrao: 10 }, { k: 'k', nome: 'Multiplicador', min: 0.1, max: 20, padrao: 3, passo: 0.1 }], ajuda: 'Acompanha o preço à distância de algumas vezes a amplitude média (ATR) e troca de lado e de cor quando o fechamento a atravessa. Só visual: não é recomendação', busca: 'supertrend super trend atr tendencia' },
  };
  const ORDEM_TIPOS = ['mme', 'mms', 'bb', 'vwap', 'ifr', 'macd', 'esto', 'atr', 'regime', 'obv', 'estr', 'liq', 'ob', 'fvg', 'pvol', 'batr'];
  /** As cores que um indicador pode ter: variáveis do site (os dois temas), com a reserva para fora dele. */
  const PALETA = [['--e1', '#7a5af0', 'Violeta'], ['--e2', '#2450f0', 'Cobalto'], ['--e3', '#1e9bf0', 'Azul'], ['--e4', '#12a89d', 'Verde-água'], ['--e5', '#e8a23a', 'Âmbar'], ['--e6', '#ef6b4d', 'Coral'], ['--cmp-5', '#d6409f', 'Magenta'], ['--tinta-3', '#656d83', 'Cinza']];
  const FONTES = { c: 'Fechamento', h: 'Máxima', l: 'Mínima' };
  const ESP_LAPIS = { 1: 1.5, 2: 3, 3: 5.5 };
  const FONTE_CURTA = { c: '', h: ' máx.', l: ' mín.' };
  // As médias fixas de antes (prefs.ind.mme9 etc.): quem já tinha escolhas guardadas abre com as mesmas linhas.
  const MEDIAS = [
    { id: 'mme9', tipo: 'mme', n: 9, cor: '--e3' },
    { id: 'mme21', tipo: 'mme', n: 21, cor: '--e5' },
    { id: 'mms50', tipo: 'mms', n: 50, cor: '--e1' },
    { id: 'mms200', tipo: 'mms', n: 200, cor: '--cmp-5', esp: 2 },
  ];
  const novoId = () => Math.random().toString(36).slice(2, 9);
  /** Uma instância nova do tipo, com os padrões (a média com o primeiro período da sequência que não está na tela). */
  function instanciaNova(tipo, lista = []) {
    const T = TIPOS[tipo];
    const p = Object.fromEntries(T.params.map((x) => [x.k, x.padrao]));
    if (T.seq) { const usados = new Set(lista.filter((x) => x.tipo === tipo).map((x) => x.p.n)); p.n = T.seq.find((n) => !usados.has(n)) ?? T.seq[0]; }
    const usadas = new Set(lista.map((x) => x.cor));
    // Os de estrutura guardam a cor deles: o par de cores (para cima e para baixo) é o mesmo em todos.
    const cor = !T.grupo && usadas.has(T.cor) ? (PALETA.find(([v]) => !usadas.has(v))?.[0] || T.cor) : T.cor;
    return { id: novoId(), tipo, p, cor, esp: T.esp || 1, fonte: 'c' };
  }
  /** Confere uma instância lida do navegador: tipo conhecido, parâmetros dentro dos limites, cor da paleta. */
  function instanciaValida(x) {
    const T = x && TIPOS[x.tipo];
    if (!T) return null;
    const p = {};
    for (const d of T.params) {
      const v = Number(x.p?.[d.k]);
      p[d.k] = fin(v) && v >= d.min && v <= d.max ? (d.passo ? v : Math.round(v)) : d.padrao;
    }
    return {
      id: typeof x.id === 'string' && x.id ? x.id.slice(0, 20) : novoId(), tipo: x.tipo, p,
      cor: PALETA.some(([v]) => v === x.cor) ? x.cor : T.cor,
      esp: [1, 2, 3, 4].includes(x.esp) ? x.esp : 1,
      fonte: T.fonte && FONTES[x.fonte] ? x.fonte : 'c',
    };
  }
  /** A lista de indicadores das escolhas: a gravada, ou a tirada das caixas de antes (mme9, rsi, macd, bb). */
  function listaDasEscolhas(lista, flags) {
    if (Array.isArray(lista)) return lista.map(instanciaValida).filter(Boolean);
    const out = [];
    for (const m of MEDIAS) if (flags[m.id]) out.push({ id: m.id, tipo: m.tipo, p: { n: m.n }, cor: m.cor, esp: m.esp || 1, fonte: 'c' });
    if (flags.bb) out.push({ id: 'bb', tipo: 'bb', p: { n: 20, k: 2 }, cor: '--tinta-3', esp: 1, fonte: 'c' });
    if (flags.rsi) out.push({ id: 'rsi', tipo: 'ifr', p: { n: 14, sup: 70, inf: 30 }, cor: '--e1', esp: 1, fonte: 'c' });
    if (flags.macd) out.push({ id: 'macd', tipo: 'macd', p: { a: 12, b: 26, s: 9 }, cor: '--e2', esp: 1, fonte: 'c' });
    return out;
  }
  /** O nome curto na legenda: "MME 9", "IFR 14 máx.", "Bollinger 20 2". */
  function rotuloDaInstancia(x) {
    const T = TIPOS[x.tipo];
    const nums = T.params.filter((d) => d.k !== 'sup' && d.k !== 'inf').map((d) => nf(d.passo ? 1 : 0).format(x.p[d.k]).replace(/,0$/, ''));
    return `${T.sigla}${nums.length ? ` ${nums.join(' ')}` : ''}${FONTE_CURTA[x.fonte] || ''}`;
  }
  const semAcento = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  /** Os tipos que a busca do menu acha: pelo nome, pela sigla e pelos outros nomes, sem acento. */
  function tiposDaBusca(txt) {
    const q = semAcento(txt).trim();
    if (!q) return ORDEM_TIPOS.slice();
    return ORDEM_TIPOS.filter((t) => q.split(/\s+/).every((w) => semAcento(`${TIPOS[t].nome} ${TIPOS[t].sigla} ${t} ${TIPOS[t].busca || ''}`).includes(w)));
  }
  // As mesmas letras e cores das marcas do gráfico de cotação (research/graficos.js, G.MARCAS).
  const MARCAS = {
    fr: { letra: 'F', var: '--e5', reserva: '#e8a23a', escura: true, nome: 'Fato relevante' },
    res: { letra: 'R', var: '--e1', reserva: '#7a5af0', nome: 'Resultado' },
    cap: { letra: 'C', var: '--cmp-5', reserva: '#d6409f', nome: 'Evento de capital' },
    prov: { letra: 'D', var: '--e4', reserva: '#12a89d', nome: 'Provento' },
  };
  const FIBO = [[0, '#787b86'], [0.236, '#f23645'], [0.382, '#ff9800'], [0.5, '#4caf50'], [0.618, '#089981'], [0.786, '#2962ff'], [1, '#787b86']];
  /*
   * As ferramentas de desenho. pontos: quantos cliques o desenho pede; camada: pintado na camada do motor (os
   * outros são série de linha e linha de preço); grupo: em qual botão da barra mora; dicas: o que pedir a cada
   * clique. Tipo novo entra aqui, em formaDaCamada (a forma em pixels) e, se arrastar diferente, em moverDesenho.
   */
  const FERRAMENTAS = {
    tendencia: { nome: 'Linha de tendência', grupo: 'linhas', pontos: 2, atalho: 'Alt+T', dicas: ['Clique no primeiro ponto da linha', 'Agora o segundo ponto (Esc cancela)'] },
    semirreta: { nome: 'Semirreta', grupo: 'linhas', pontos: 2, camada: true, dicas: ['Clique no ponto de onde a semirreta sai', 'Agora o ponto por onde ela passa (Esc cancela)'] },
    reta: { nome: 'Reta estendida', grupo: 'linhas', pontos: 2, camada: true, dicas: ['Clique no primeiro ponto da reta', 'Agora o segundo ponto (Esc cancela)'] },
    seta: { nome: 'Seta', grupo: 'linhas', pontos: 2, camada: true, dicas: ['Clique onde a seta começa', 'Agora para onde ela aponta (Esc cancela)'] },
    horizontal: { nome: 'Linha horizontal', grupo: 'linhas', pontos: 1, atalho: 'Alt+H', dicas: ['Clique no preço da linha'] },
    raioh: { nome: 'Semirreta horizontal', grupo: 'linhas', pontos: 1, camada: true, atalho: 'Alt+J', dicas: ['Clique no ponto de onde a linha sai para a direita'] },
    vertical: { nome: 'Linha vertical', grupo: 'linhas', pontos: 1, camada: true, atalho: 'Alt+V', dicas: ['Clique na vela da linha'] },
    fibo: { nome: 'Retração de Fibonacci', pontos: 2, atalho: 'Alt+F', dicas: ['Clique no começo do movimento (topo ou fundo)', 'Agora o fim do movimento (Esc cancela)'] },
    retangulo: { nome: 'Retângulo', grupo: 'formas', pontos: 2, camada: true, dicas: ['Clique num canto do retângulo', 'Agora o canto oposto (Esc cancela)'] },
    lapis: { nome: 'Lápis', pontos: 0, camada: true, atalho: 'P', dicas: ['Desenhe arrastando sobre o gráfico. P ou Esc para sair do lápis'] },
    borracha: { nome: 'Borracha', pontos: 0, camada: true, dicas: ['Passe a borracha sobre um desenho para apagá-lo. Esc para sair'] },
    texto: { nome: 'Texto', pontos: 1, camada: true, atalho: 'Alt+N', dicas: ['Clique onde vai o texto; depois digite e tecle Enter'] },
    canal: { nome: 'Canal paralelo', grupo: 'formas', pontos: 3, camada: true, dicas: ['Clique no primeiro ponto da base do canal', 'Agora o segundo ponto da base (Esc cancela)', 'Agora a largura: clique por onde passa a paralela (Esc cancela)'] },
  };
  const GRUPOS_FERR = { linhas: ['tendencia', 'semirreta', 'reta', 'seta', 'horizontal', 'raioh', 'vertical'], formas: ['retangulo', 'canal'] };
  const NOME_DO_GRUPO = { linhas: 'Linhas', formas: 'Formas' };
  const NOME_TF = { D: '1D', S: '1S', M: '1M', 5: '5min', 15: '15min', 30: '30min', 60: '1h', 240: '4h' };
  /*
   * Velas de 5 minutos e de 1 hora (desde 24/11/2026, pedido do dono: "nos gráficos do prisma pro, dê a opção de 60min
   * (1h) e 5min se possível"). Só onde a página dá op.intradiario (o modo Pro). O tempo da vela é o número do motor
   * (segundos) na hora da bolsa escrita como UTC (api/_core.js, cotacoesIntradiarias); o diário, o semanal e o mensal
   * continuam com a data 'AAAA-MM-DD'. sessoes: quantos pregões a janela mostra ao abrir.
   */
  const INTRA = {
    5: { intervalo: '5m', nome: '5min', extenso: '5 minutos', titulo: 'Uma vela a cada 5 minutos (Yahoo Finance; na B3, com atraso de uns 15 min)', sessoes: 2 },
    60: { intervalo: '60m', nome: '1h', extenso: '1 hora', titulo: 'Uma vela por hora (Yahoo Finance; na B3, com atraso de uns 15 min)', sessoes: 20 },
    // 15 min, 30 min e 4 h (25/11/2026): o Yahoo não tem 4 h e o 15 e o 30 só cobrem o que o 5 min cobre, então os três
    // saem das velas que já descem (a mesma fonte, os mesmos 60 pregões no 5 min), agrupadas aqui (agregarIntra).
    15: { intervalo: '5m', agrupa: 15, nome: '15min', extenso: '15 minutos', titulo: 'Uma vela a cada 15 minutos, montada com as de 5 minutos (Yahoo Finance; na B3, com atraso de uns 15 min)', sessoes: 5 },
    30: { intervalo: '5m', agrupa: 30, nome: '30min', extenso: '30 minutos', titulo: 'Uma vela a cada 30 minutos, montada com as de 5 minutos (Yahoo Finance; na B3, com atraso de uns 15 min)', sessoes: 10 },
    240: { intervalo: '60m', agrupa: 240, nome: '4h', extenso: '4 horas', titulo: 'Uma vela a cada 4 horas do pregão, montada com as de 1 hora (Yahoo Finance; na B3, com atraso de uns 15 min)', sessoes: 60 },
  };
  /**
   * Velas mais longas a partir das de 5 min ou de 1 h, sem cruzar o dia do pregão. Até 1 h, pelo relógio (a de 15 min
   * das 10h15 junta 10h15, 10h20 e 10h25); a de 4 h, pelas velas de 1 h do próprio dia, de quatro em quatro a partir da
   * primeira (na B3, 10h a 13h e 14h a 17h). A vela leva o tempo da primeira que entrou; volume é a soma (sem volume
   * nenhum, fica sem).
   */
  /**
   * A série de comparação no calendário das velas: para cada vela, o último valor da série até o fim dela (no diário, o
   * próprio dia; na semana e no mês, o último dia antes da vela seguinte). Sem valor até ali, nulo.
   */
  function alinharComparacao(barras, serie) {
    const out = new Array(barras.length).fill(null);
    if (!serie?.d?.length) return out;
    let j = -1;
    for (let i = 0; i < barras.length; i++) {
      const prox = i + 1 < barras.length ? barras[i + 1].time : null;
      while (j + 1 < serie.d.length && (prox == null || serie.d[j + 1] < prox)) j++;
      if (j >= 0 && fin(serie.c[j])) out[i] = serie.c[j];
    }
    return out;
  }
  /**
   * A base da comparação: o primeiro índice a partir de `desde` em que as duas séries têm valor. Devolve o índice e a
   * série de comparação levada à escala do papel naquele ponto (valor × base do papel ÷ base da comparação), que é o que
   * o gráfico desenha: as duas saem do mesmo lugar e o eixo em % mede as duas a partir dali.
   */
  function baseDaComparacao(fechamentos, comp, desde = 0) {
    for (let i = Math.max(0, Math.floor(desde)); i < fechamentos.length; i++) {
      if (fin(fechamentos[i]) && fechamentos[i] > 0 && fin(comp[i]) && comp[i] > 0) {
        const k = fechamentos[i] / comp[i];
        return { i, base: fechamentos[i], escala: comp.map((v) => (fin(v) ? v * k : null)) };
      }
    }
    return null;
  }
  function agregarIntra(barras, minutos) {
    const out = [];
    let atual = null; let chave = null; let dia = null; let k = 0;
    for (const b of barras || []) {
      const d = diaDoTempo(b.time);
      if (d !== dia) { dia = d; k = 0; } else k++;
      const ch = minutos >= 240 ? `${d}|${Math.floor(k / Math.round(minutos / 60))}` : `${d}|${Math.floor(b.time / (minutos * 60))}`;
      if (ch !== chave) {
        chave = ch; atual = { time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, v: fin(b.v) ? b.v : null };
        out.push(atual); continue;
      }
      atual.high = Math.max(atual.high, b.high); atual.low = Math.min(atual.low, b.low); atual.close = b.close;
      if (fin(b.v)) atual.v = (atual.v || 0) + b.v;
    }
    return out;
  }
  const ehIntra = (tf) => Object.prototype.hasOwnProperty.call(INTRA, tf);
  /** As velas do /api/cotacao-b3?intradiario= no formato do gráfico: tempo que não anda para frente e vela sem preço saem. */
  function velasIntradiarias(dados) {
    if (!dados || !Array.isArray(dados.t) || !Array.isArray(dados.c)) return [];
    const out = [];
    for (let i = 0; i < dados.t.length; i++) {
      const t = dados.t[i]; const c = dados.c[i];
      if (!fin(t) || !fin(c) || !(c > 0) || (out.length && t <= out[out.length - 1].time)) continue;
      const o = fin(dados.o?.[i]) ? dados.o[i] : c; const h = fin(dados.h?.[i]) ? dados.h[i] : c; const l = fin(dados.l?.[i]) ? dados.l[i] : c;
      out.push({ time: t, open: o, high: Math.max(h, o, c), low: Math.min(l, o, c), close: c, v: fin(dados.v?.[i]) ? dados.v[i] : null });
    }
    return out;
  }
  /**
   * A escala das velas intradiárias contra o diário ajustado do Prisma. O Yahoo não ajusta toda bonificação: a da CYRE3
   * em 30/12/2025 não, e as velas de 1 h de antes ficavam 19% acima (medido em 24/11/2026 em 14 papéis com evento desde
   * 2023; nos outros, desdobramento e bonificação batem). O teste é a máxima E a mínima do dia, que são negócios (o
   * fechamento do Yahoo erra o leilão e varia 1% a 2% no papel pouco líquido): as duas a mais de 3% do diário e na mesma
   * razão (a 2%) é outra escala. Saem as velas até o último dia assim; devolve { barras, desde } (desde: o primeiro dia
   * que ficou, quando cortou).
   */
  function cortarPelaEscala(barras, diario) {
    if (!barras?.length || !diario?.d?.length || diario.soFechamento || !diario.h || !diario.l) return { barras: barras || [], desde: null };
    const dia = new Map();
    for (const b of barras) {
      const d = diaDoTempo(b.time); const x = dia.get(d);
      if (x) { x.h = Math.max(x.h, b.high); x.l = Math.min(x.l, b.low); } else dia.set(d, { h: b.high, l: b.low });
    }
    let ultimoFora = null;
    for (let i = 0; i < diario.d.length; i++) {
      const x = dia.get(diario.d[i]);
      if (!x || !fin(diario.h[i]) || !fin(diario.l[i]) || !(x.h > 0) || !(x.l > 0)) continue;
      const rh = diario.h[i] / x.h; const rl = diario.l[i] / x.l;
      if (Math.abs(rh - 1) > 0.03 && Math.abs(rl - 1) > 0.03 && Math.abs(rh - rl) < 0.02 && (!ultimoFora || diario.d[i] > ultimoFora)) ultimoFora = diario.d[i];
    }
    if (!ultimoFora) return { barras, desde: null };
    const resto = barras.filter((b) => diaDoTempo(b.time) > ultimoFora);
    return { barras: resto, desde: resto.length ? diaDoTempo(resto[0].time) : null };
  }
  const NOME_DO_FUSO = { 'America/Sao_Paulo': 'de Brasília', 'America/New_York': 'de Nova York' };
  const JANELA_PADRAO = { D: '1A', S: '5A', M: 'Tudo' };
  const FAIXAS = [['1M', '1M'], ['3M', '3M'], ['6M', '6M'], ['Ano', 'No ano'], ['1A', '1A'], ['5A', '5A'], ['Tudo', 'Tudo']];
  const PREFS = 'prisma.site.ga.prefs';
  const CHAVE_DESENHOS = (t) => `prisma.site.ga.desenhos:${t}`;
  const ler = (k, reserva) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? reserva; } catch { return reserva; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento: só nesta visita */ } };

  const IC = {
    cruz: '<path d="M12 3v18M3 12h18" stroke="currentColor" stroke-width="1.6"/>',
    tendencia: '<path d="M5 19 19 5" stroke="currentColor" stroke-width="1.6"/><circle cx="5" cy="19" r="2" fill="currentColor"/><circle cx="19" cy="5" r="2" fill="currentColor"/>',
    horizontal: '<path d="M2 12h20" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="2" fill="currentColor"/>',
    fibo: '<path d="M3 5h18M3 9.5h18M3 13h18M3 19h18" stroke="currentColor" stroke-width="1.4"/><path d="M6 19 18 5" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 2"/>',
    regua: '<path d="M3.5 15.5 15.5 3.5l5 5-12 12z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="m7.5 12.5 2 2M10.5 9.5l2 2M13.5 6.5l2 2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
    semirreta: '<path d="M5 18 21 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="5" cy="18" r="2" fill="currentColor"/><circle cx="12" cy="11.9" r="2" fill="currentColor"/>',
    reta: '<path d="M2 21 22 3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="15.6" r="2" fill="currentColor"/><circle cx="16" cy="8.4" r="2" fill="currentColor"/>',
    seta: '<path d="M5 19 18 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M19.5 4.5 18.4 11 13 5.6z" fill="currentColor"/><circle cx="5" cy="19" r="2" fill="currentColor"/>',
    raioh: '<path d="M6 12h16" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="6" cy="12" r="2.2" fill="currentColor"/>',
    vertical: '<path d="M12 2v20" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="2" fill="currentColor"/>',
    retangulo: '<rect x="4" y="6.5" width="16" height="11" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="4" cy="6.5" r="1.9" fill="currentColor"/><circle cx="20" cy="17.5" r="1.9" fill="currentColor"/>',
    canal: '<path d="M3 15 17 5M7 20 21 10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M5 17.5 19 7.5" stroke="currentColor" stroke-width="1.1" stroke-dasharray="2 2.4"/>',
    lapis: '<path d="M4 20l1.2-4.6L16.5 4.1a2 2 0 0 1 2.8 0l.6.6a2 2 0 0 1 0 2.8L8.6 18.8z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14.5 6.1l3.4 3.4M4 20l4.6-1.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    borracha: '<path d="M8.5 19.5h11M3.9 14.6l8.7-8.7a2 2 0 0 1 2.8 0l3.7 3.7a2 2 0 0 1 0 2.8l-6.9 6.9a2 2 0 0 1-1.4.6H8.6a2 2 0 0 1-1.4-.6l-3.3-3.3a1.4 1.4 0 0 1 0-1.4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 9.5l5.5 5.5" stroke="currentColor" stroke-width="1.7"/>',
    texto: '<path d="M5 6V4h14v2M12 4v16M9 20h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    ima: '<path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M6 8h4M14 8h4" stroke="currentColor" stroke-width="1.6"/>',
    desfazer: '<path d="M9 7 4 12l5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 12h10a5 5 0 0 1 0 10h-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    lixo: '<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
    ajustar: '<path d="M4 5v14M20 5v14M8 12h8M10.5 9.2 7.7 12l2.8 2.8M13.5 9.2l2.8 2.8-2.8 2.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    tela: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    cmp: '<path d="M3 18l5-6 4 3 8-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 12l5 2 4-5 8 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 2.5"/>',
    ind: '<path d="M3 17l5-6 4 4 8-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    // A seta do botão que recolhe a legenda dos indicadores: para baixo é "mostrar", para cima é "ocultar".
    abaixo: '<path d="M6 9.5 12 15.5 18 9.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    fechar: '<path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  };
  const svg = (k, t = 18) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
  /** O aviso que a licença do motor pede na página (o do NOTICE, com o link): no pé do cartão e, no Pro, na barra. */
  const AVISO_TV = 'Gráfico: <a href="https://www.tradingview.com/" target="_blank" rel="noopener">TradingView Lightweight Charts™</a>, © 2025 TradingView, Inc.';

  // ---------------------------------------------------------------- desenhos: uma peça para todo gráfico
  /** A vela onde cai um dia: no diário a do pregão (ou o seguinte, sem pregão no dia); na semana e no mês, a que contém o dia. */
  function velaDoDiaEm(barras, tf, d) {
    if (!barras?.length || !d) return null;
    let lo = 0; let hi = barras.length - 1; let r = -1;
    if (tf === 'D') { while (lo <= hi) { const m = (lo + hi) >> 1; if (barras[m].time >= d) { r = m; hi = m - 1; } else lo = m + 1; } }
    else { while (lo <= hi) { const m = (lo + hi) >> 1; if (barras[m].time <= d) { r = m; lo = m + 1; } else hi = m - 1; } }
    return r >= 0 ? barras[r].time : null;
  }
  /** O ponto do ponteiro no painel das velas do gráfico em `area`, no formato do evento do motor; fora dele (eixos, outros painéis), sem ponto. */
  function pontoNoPainel(area, chart, ev) {
    const r = area.getBoundingClientRect();
    const x = ev.clientX - r.left; const y = ev.clientY - r.top;
    const largura = r.width - (chart.priceScale('right').width() || 0);
    const altura = chart.panes()[0]?.getHeight() || 0;
    return x >= 0 && x <= largura && y >= 0 && y <= altura ? { point: { x, y }, paneIndex: 0 } : { point: null };
  }

  /*
   * Os desenhos (linhas, formas, Fibonacci, a régua com Shift, seleção, edição, desfazer e atalhos) numa peça só, para
   * dois gráficos: o avançado da página da ação (montar, abaixo) e o do modo Pro (research/pro-base.js). Pedido do
   * dono em 24/11/2026: "põe o gráfico avançado no modo Pro também ... só oq muda é colocar os desenhos". Os desenhos
   * ficam no navegador por papel (CHAVE_DESENHOS): a página da ação e o Pro mostram os mesmos.
   *
   * host: raiz (recebe as classes ga-desenhando, ga-sobre-ponta, ga-sobre-desenho, ga-arrastando e ga-medindo), area
   * (o elemento do gráfico, onde chegam os eventos do ponteiro), barra (onde vai a barra de ferramentas), sobre (a
   * camada por cima do gráfico, com a mesma origem dele: dica, seleção, rótulo da régua e a lista do grupo), chart,
   * principal(), barras(), indice(), diario(), tf(), casas(), formatoPreco(), cores() ({ acento, ambar, texto, fundo,
   * alta, baixa }), t() (o papel, a chave dos desenhos), adicionar(def, opções) e remover(série); opcionais,
   * marcaNoPonto(param), abrirEventos(t) e fecharEventos() (a caixa de evento da página da ação) e aoLiberar() (o
   * desenho em curso e o arrasto acabaram: o hospedeiro aplica as velas que segurou).
   *
   * Devolve { aposMontar, ocupado, cancelar, teclou, ferramenta, ima, destruir }. O hospedeiro chama aposMontar depois
   * de recriar as séries (a camada vai com a série principal nova; no Pro, papel novo traz os desenhos dele) e teclou
   * no keydown do documento, que devolve true quando a tecla era dos desenhos.
   */
  function criarDesenhos(host) {
    const { LineSeries, LineStyle, CrosshairMode } = raiz.LightweightCharts;
    const prefs0 = ler(PREFS, {});
    const D = {
      ferramenta: 'cursor', ima: !!prefs0.ima, desenhos: [], rascunho: null, rascunho2: null, previaPt: null, selecionado: null, regua: null,
      // A ferramenta da vez de cada grupo da barra (a última usada nele).
      grupos: Object.fromEntries(Object.entries(GRUPOS_FERR).map(([g, fs]) => [g, fs.includes(prefs0.grupos?.[g]) ? prefs0.grupos[g] : fs[0]])),
    };
    let tCarregado = null;
    let traco = null; // o traço do lápis (ou a passada da borracha) em curso
    let vivo = true;
    const objetos = new Map();
    let previa = null;
    const naBarra = (s) => [...host.barra.querySelectorAll(s)];
    const velaDoDia = (d) => velaDoDiaEm(host.barras(), host.tf(), d);
    // As preferências do gráfico são um objeto só (período, escala, indicadores, ímã e grupos): cada parte grava as suas.
    // O lápis lembra a cor e a espessura entre usos (e entre papéis).
    D.lapis = { cor: PALETA.some(([v]) => v === prefs0.lapis?.cor) ? prefs0.lapis.cor : '--e5', esp: [1, 2, 3].includes(prefs0.lapis?.esp) ? prefs0.lapis.esp : 2 };
    const gravarPrefsDesenho = () => gravar(PREFS, { ...ler(PREFS, {}), ima: D.ima, grupos: D.grupos, lapis: D.lapis });
    const botaoDoGrupo = (g) => { const f = D.grupos[g]; const def = FERRAMENTAS[f]; return `<button type="button" class="ga-grupo" data-grupo="${g}" data-ferr="${f}" aria-haspopup="true" aria-expanded="false" title="${def.nome}${def.atalho ? ` (${def.atalho})` : ''}. Clique para ver ${g === 'linhas' ? 'as outras linhas' : 'as outras formas'}" aria-label="${NOME_DO_GRUPO[g]}: ${def.nome}">${svg(f)}</button>`; };
    host.barra.innerHTML = `
          <button type="button" data-ferr="cursor" title="Cruz (Esc)" aria-label="Cruz">${svg('cruz')}</button>
          <button type="button" data-ferr="lapis" class="ga-btn-lapis" title="Lápis (P): desenhe à mão livre sobre o gráfico" aria-label="Lápis">${svg('lapis')}</button>
          ${botaoDoGrupo('linhas')}
          <button type="button" data-ferr="fibo" title="Retração de Fibonacci (Alt+F)" aria-label="Retração de Fibonacci">${svg('fibo')}</button>
          ${botaoDoGrupo('formas')}
          <button type="button" data-ferr="texto" title="Texto (Alt+N): clique no gráfico e digite" aria-label="Texto">${svg('texto')}</button>
          <button type="button" data-ferr="regua" title="Régua: mede a variação entre dois pontos (ou Shift com o mouse no gráfico)" aria-label="Régua de medida">${svg('regua')}</button>
          <span class="ga-sep" aria-hidden="true"></span>
          <button type="button" data-ga="btn-ima" aria-pressed="false" title="Ímã: prende o ponto na abertura, máxima, mínima ou fechamento da vela" aria-label="Ímã">${svg('ima')}</button>
          <button type="button" data-ga="btn-desfazer" title="Desfazer (Ctrl+Z)" aria-label="Desfazer">${svg('desfazer')}</button>
          <button type="button" data-ga="btn-limpar" title="Apagar o desenho selecionado; sem seleção, todos deste papel" aria-label="Apagar desenhos">${svg('lixo')}</button>`;
    // A dica e a caixa do selecionado: as que o hospedeiro já tem (a página da ação), ou novas, na camada de cima.
    const daCamada = (ga, cls, html = '') => {
      const x = host.sobre.querySelector(`[data-ga="${ga}"]`);
      if (x) return x;
      const n = document.createElement('div'); n.className = cls; n.dataset.ga = ga; n.hidden = true; n.innerHTML = html;
      host.sobre.appendChild(n);
      return n;
    };
    const uiDica = daCamada('dica', 'ga-dica');
    const uiSel = daCamada('sel', 'ga-sel', `<b data-ga="sel-nome"></b><button type="button" data-ga="sel-apagar" title="Apagar este desenho (Delete)">${svg('lixo', 14)}Apagar</button>`);
    const uiSelNome = uiSel.querySelector('[data-ga="sel-nome"]');
    const uiConfirma = daCamada('confirma', 'ga-confirma');
    const uiLapis = daCamada('lapis-op', 'ga-lapis-op', `
      <div class="ga-lapis-cores" role="group" aria-label="Cor do lápis">${PALETA.map(([v, , n]) => `<button type="button" data-lcor="${v}" title="${n}" aria-label="${n}" style="background:var(${v})"></button>`).join('')}</div>
      <div class="ga-lapis-esp" role="group" aria-label="Espessura do lápis">${[[1, 'Fina'], [2, 'Média'], [3, 'Grossa']].map(([n, r]) => `<button type="button" data-lesp="${n}" title="${r}" aria-label="${r}"><i style="height:${ESP_LAPIS[n]}px"></i></button>`).join('')}</div>
      <span class="ga-lapis-sep" aria-hidden="true"></span>
      <button type="button" data-lmodo="lapis" title="Lápis (P)">${svg('lapis', 15)}Lápis</button>
      <button type="button" data-lmodo="borracha" title="Borracha: passe sobre um desenho para apagá-lo">${svg('borracha', 15)}Borracha</button>`);
    function marcarLapis() {
      uiLapis.querySelectorAll('[data-lcor]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lcor === D.lapis.cor)));
      uiLapis.querySelectorAll('[data-lesp]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.lesp) === D.lapis.esp)));
      uiLapis.querySelectorAll('[data-lmodo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lmodo === D.ferramenta)));
    }
    uiLapis.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.lcor) { D.lapis.cor = b.dataset.lcor; if (D.ferramenta !== 'lapis') escolherFerramenta('lapis'); }
      else if (b.dataset.lesp) { D.lapis.esp = Number(b.dataset.lesp); if (D.ferramenta !== 'lapis') escolherFerramenta('lapis'); }
      else if (b.dataset.lmodo) escolherFerramenta(b.dataset.lmodo);
      gravarPrefsDesenho(); marcarLapis();
    });
    uiConfirma.setAttribute('role', 'alertdialog');
    const marcarIma = () => { const b = host.barra.querySelector('[data-ga="btn-ima"]'); if (b) b.setAttribute('aria-pressed', String(D.ima)); };
    const aplicarIma = () => { host.chart.applyOptions({ crosshair: { mode: D.ima ? CrosshairMode.MagnetOHLC : CrosshairMode.Normal } }); marcarIma(); };

    // -------------------------------------------------------------- desenhos
    const gravarDesenhos = () => { if (tCarregado) gravar(CHAVE_DESENHOS(tCarregado), D.desenhos); };
    function linhaEntre(a, b, opcoes) {
      const ta = velaDoDia(a.d); const tb = velaDoDia(b.d);
      if (!ta || !tb || ta === tb) return null;
      const serie = host.adicionar(LineSeries, { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null, priceFormat: host.formatoPreco(), ...opcoes });
      serie.setData([{ time: ta, value: a.p }, { time: tb, value: b.p }].sort((x, y) => (x.time < y.time ? -1 : 1)));
      return serie;
    }
    // O desenho selecionado sai mais grosso e com as pontas maiores, que são as alças de arrastar.
    function desenharUm(dz) {
      const sel = D.selecionado === dz.id;
      const obj = { series: [], linhas: [] };
      if (FERRAMENTAS[dz.tipo]?.camada) { objetos.set(dz.id, obj); pintarCamada(); return; }
      if (dz.tipo === 'horizontal') {
        obj.linhas.push(host.principal().createPriceLine({ price: dz.a.p, color: host.cores().ambar, lineWidth: sel ? 3 : 1, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: '' }));
      } else if (dz.tipo === 'tendencia') {
        const l = linhaEntre(dz.a, dz.b, { color: host.cores().acento, lineWidth: sel ? 3 : 2, pointMarkersVisible: true, pointMarkersRadius: sel ? 6 : 3 });
        if (l) obj.series.push(l);
      } else if (dz.tipo === 'fibo') {
        const l = linhaEntre(dz.a, dz.b, { color: sel ? host.cores().acento : alfa(host.cores().texto, 0.7), lineWidth: sel ? 2 : 1, lineStyle: LineStyle.Dashed, pointMarkersVisible: true, pointMarkersRadius: sel ? 6 : 2 });
        if (l) obj.series.push(l);
        // Os níveis atravessam o gráfico inteiro (no TradingView ficam entre os dois pontos).
        for (const [nivel, cor] of FIBO) obj.linhas.push(host.principal().createPriceLine({ price: dz.b.p + (dz.a.p - dz.b.p) * nivel, color: cor, lineWidth: sel ? 2 : 1, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: `${nf(1).format(nivel * 100)}%` }));
      }
      objetos.set(dz.id, obj);
    }
    const refazerDesenho = (dz) => { apagarObjetos(dz.id); desenharUm(dz); };
    function apagarObjetos(id) {
      const o = objetos.get(id);
      if (!o) return;
      for (const serie of o.series) host.remover(serie);
      for (const l of o.linhas) { try { host.principal().removePriceLine(l); } catch { /* ok */ } }
      objetos.delete(id);
      pintarCamada();
    }
    let ultimaPrevia = '';
    function cancelarRascunho() {
      D.rascunho = null; D.rascunho2 = null; D.previaPt = null; ultimaPrevia = '';
      pintarCamada();
      if (previa) { host.remover(previa); previa = null; }
      dica('');
    }
    function dica(txt) { uiDica.textContent = txt; uiDica.hidden = !txt; }
    function escolherFerramenta(f) {
      cancelarRascunho();
      if (f !== 'cursor') limparRegua();
      D.ferramenta = f;
      const grupo = FERRAMENTAS[f]?.grupo;
      if (grupo && D.grupos[grupo] !== f) { D.grupos[grupo] = f; atualizarGrupo(grupo); gravarPrefsDesenho(); }
      naBarra('[data-ferr]').forEach((bt) => bt.setAttribute('aria-pressed', String(bt.dataset.ferr === f)));
      host.raiz.classList.toggle('ga-desenhando', f !== 'cursor');
      const aMao = f === 'lapis' || f === 'borracha';
      host.raiz.classList.toggle('ga-lapis', aMao); host.raiz.classList.toggle('ga-apagando', f === 'borracha');
      uiLapis.hidden = !aMao; if (aMao) marcarLapis();
      naBarra('[data-ferr="lapis"]').forEach((bt) => bt.setAttribute('aria-pressed', String(aMao)));
      host.raiz.classList.remove('ga-sobre-ponta', 'ga-sobre-desenho');
      if (f !== 'cursor') selecionar(null); else mostrarSelecao();
      if (FERRAMENTAS[f]) dica(FERRAMENTAS[f].dicas[0]);
      else if (f === 'regua') dica('Clique no ponto de partida da medida');
      host.aoLiberar?.();
    }
    function imantar(t, p) {
      const i = host.indice().get(t);
      if (i == null || (host.soFechamento ? host.soFechamento() : host.diario().soFechamento)) return p;
      const x = host.barras()[i];
      return [x.open, x.high, x.low, x.close].reduce((m, y) => (Math.abs(y - p) < Math.abs(m - p) ? y : m));
    }
    function precoNoPonto(param) {
      if (!param.point || (param.paneIndex ?? 0) !== 0 || !host.principal()) return null;
      // A vela sai do x do próprio clique: o param.time do motor é o da cruz, que só anda no quadro seguinte ao
      // movimento (e não anda com a aba em segundo plano), e o segundo clique rápido caía na vela do primeiro.
      const t = velaNoX(param.point.x) ?? (host.chave ? host.chave(param.time) : iso(param.time));
      if (!t) return null;
      let p = host.principal().coordinateToPrice(param.point.y);
      if (p == null || !fin(p)) return null;
      if (D.ima) p = imantar(t, p);
      return { d: t, p };
    }
    /** A chave da vela sob o x do painel (null fora das velas carregadas). */
    function velaNoX(x) {
      const b = host.barras();
      const l = b.length ? host.chart.timeScale().coordinateToLogical(x) : null;
      if (l == null || !fin(l)) return null;
      const i = Math.round(l);
      if (i < 0 || i >= b.length) return null;
      return host.chave ? host.chave(b[i].time) : iso(b[i].time);
    }
    let cliquesTratados = 0; let ultimoMouse = null;
    function tratarClique(param) {
      cliquesTratados++;
      if (cliqueNaRegua(param.point && (param.paneIndex ?? 0) === 0 ? param.point : null, !!param.sourceEvent?.shiftKey)) return;
      const f = D.ferramenta;
      // Sem ferramenta, o clique num desenho o seleciona e na marca abre a caixa do evento; em qualquer outro lugar
      // do gráfico, os dois saem.
      if (f === 'cursor') { cliqueSemFerramenta(param); return; }
      const pt = precoNoPonto(param);
      if (!pt) return;
      const def = FERRAMENTAS[f];
      if (!def || !def.pontos) return; // lápis e borracha: o arrasto faz tudo
      if (f === 'texto') { escolherFerramenta('cursor'); editarTexto({ tipo: 'texto', a: pt, txt: '' }); return; }
      if (def.pontos === 1) { novoDesenho({ tipo: f, a: pt }); escolherFerramenta('cursor'); return; }
      if (!D.rascunho) { D.rascunho = pt; D.previaPt = pt; dica(def.dicas[1]); pintarCamada(); return; }
      if (!D.rascunho2 && D.rascunho.d === pt.d) return; // a mesma vela: espera o segundo ponto em outra
      if (def.pontos === 3 && !D.rascunho2) { D.rascunho2 = pt; D.previaPt = pt; dica(def.dicas[2]); pintarCamada(); return; }
      const a = D.rascunho; const b = D.rascunho2;
      cancelarRascunho();
      novoDesenho(b ? { tipo: f, a, b, c: pt } : { tipo: f, a, b: pt });
      escolherFerramenta('cursor');
    }
    host.chart.subscribeClick(tratarClique);
    host.chart.subscribeDblClick(tratarClique);
    let inicio = null;
    const aoApertar = (ev) => { inicio = { x: ev.clientX, y: ev.clientY, n: cliquesTratados }; };
    // O motor descarta o segundo clique dentro de meio segundo quando ele cai a mais de 5 px do primeiro (a 30 px no
    // toque): não vira clique nem duplo clique. Fechar a caixa e logo clicar noutra marca, ou o segundo ponto rápido
    // de um desenho, sumiam. O clique que o motor não entregou é refeito aqui.
    const aoSoltar = (ev) => {
      if (!inicio) return;
      const parado = Math.hypot(ev.clientX - inicio.x, ev.clientY - inicio.y) < 5; // arrastar é mover o gráfico
      const n = inicio.n; inicio = null;
      if (!parado) return;
      setTimeout(() => {
        if (!vivo || cliquesTratados !== n) return;
        if (cliqueNaRegua(pontoNoPainel(host.area, host.chart, ev).point, ev.shiftKey)) return;
        if (D.ferramenta === 'cursor') cliqueSemFerramenta(pontoNoPainel(host.area, host.chart, ev)); else { const pr = paramDoEvento(ev); if (pr) tratarClique(pr); }
      }, 80);
    };
    /*
     * O clique refeito sai da posição do próprio evento, nunca da última posição da cruz (ultimoMouse). A cruz só anda
     * no quadro seguinte ao movimento, e não anda no toque nem com a aba em segundo plano: com a posição velha, o
     * segundo ponto de um desenho caía na vela do primeiro e era descartado ("a mesma vela"), e o desenho pedia um
     * clique a mais. Era o Fibonacci (e toda ferramenta de dois pontos) com dois cliques rápidos.
     */
    function paramDoEvento(ev) {
      const pp = pontoNoPainel(host.area, host.chart, ev);
      const b = host.barras();
      if (!pp.point || !b.length) return null;
      const l = host.chart.timeScale().coordinateToLogical(pp.point.x);
      if (l == null || !fin(l)) return null;
      const i = Math.round(l);
      if (i < 0 || i >= b.length) return null;
      return { point: pp.point, paneIndex: 0, time: b[i].time, sourceEvent: ev };
    }
    host.area.addEventListener('pointerdown', aoApertar);
    host.area.addEventListener('pointerup', aoSoltar);

    // -------------------------------------------------------------- texto
    // Caixa de digitar no ponto clicado: Enter grava, Esc cancela, sair do campo grava (vazio não grava; num texto que
    // já existia, vazio apaga). Duplo clique ou Enter no texto selecionado edita.
    let campoTexto = null;
    function editarTexto(dz) {
      fecharCampoTexto(false);
      const pos = pixel(dz.a);
      if (!pos) return;
      const inp = document.createElement('input');
      inp.type = 'text'; inp.className = 'ga-texto-in'; inp.maxLength = 120; inp.value = dz.txt || '';
      inp.setAttribute('aria-label', 'Texto do desenho'); inp.placeholder = 'Digite o texto';
      inp.style.left = `${Math.max(0, Math.round(pos.x))}px`; inp.style.top = `${Math.max(0, Math.round(pos.y - 14))}px`;
      host.sobre.appendChild(inp);
      campoTexto = { inp, dz };
      inp.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Enter') { ev.preventDefault(); fecharCampoTexto(true); } else if (ev.key === 'Escape') { ev.preventDefault(); fecharCampoTexto(false); }
      });
      inp.addEventListener('blur', () => fecharCampoTexto(true));
      dica('Digite o texto e tecle Enter (Esc cancela)');
      requestAnimationFrame(() => inp.focus({ preventScroll: true }));
      setTimeout(() => { if (document.activeElement !== inp && campoTexto?.inp === inp) inp.focus({ preventScroll: true }); }, 60);
    }
    function fecharCampoTexto(gravarTexto) {
      if (!campoTexto) return;
      const { inp, dz } = campoTexto; campoTexto = null;
      const txt = inp.value.trim().slice(0, 120);
      inp.remove(); dica('');
      if (!gravarTexto) return;
      const existe = dz.id && D.desenhos.some((x) => x.id === dz.id);
      if (existe) {
        if (txt === dz.txt) return;
        if (!txt) { selecionar(dz.id); apagarSelecionado(); return; }
        registrar(); dz.txt = txt; gravarDesenhos(); refazerDesenho(dz); mostrarSelecao();
      } else if (txt) novoDesenho({ tipo: 'texto', a: dz.a, txt });
    }
    const aoDuploClique = (ev) => {
      if (D.ferramenta !== 'cursor') return;
      const pp = pontoNoPainel(host.area, host.chart, ev);
      const alvo = pp.point ? desenhoNoPonto(pp.point.x, pp.point.y, 7) : null;
      const dz = alvo && D.desenhos.find((x) => x.id === alvo.id);
      if (dz?.tipo === 'texto') { ev.stopPropagation(); editarTexto(dz); }
    };
    host.area.addEventListener('dblclick', aoDuploClique, true);

    // -------------------------------------------------------------- seleção e edição dos desenhos
    /*
     * Pedido do dono, 23/11/2026: "editar os desenhos clicando nele, por exemplo a angulação, etc. também apagá-lo".
     * Com a cruz, o clique num desenho o seleciona (mais grosso, pontas maiores e o "Apagar" no alto); arrastar uma
     * ponta muda a inclinação, arrastar a linha move o desenho inteiro e a horizontal muda de preço. Delete, o
     * "Apagar" e a lixeira apagam o selecionado; Esc ou um clique fora tiram a seleção. O desfazer volta qualquer
     * mudança (desenho novo, edição, apagar). O motor escuta mousedown e touchstart, não pointer events: com um
     * desenho pego, os dois param aqui, senão o gráfico andaria junto com o desenho.
     */
    D.selecionado = null;
    const NOME_DESENHO = Object.fromEntries(Object.entries(FERRAMENTAS).map(([k, v]) => [k, v.nome]));
    const historico = []; // fotos de D.desenhos antes de cada mudança
    const registrar = (foto = JSON.stringify(D.desenhos)) => { historico.push(foto); if (historico.length > 60) historico.shift(); };
    let arrasto = null; let quadroArrasto = 0; let pendentes = null;
    /** O desenho em pixels do painel das velas, para o acerto do clique (null fora das velas carregadas). */
    function geometria(dz) {
      if (!host.principal()) return null;
      if (dz.tipo === 'horizontal') { const y = host.principal().priceToCoordinate(dz.a.p); return y == null ? null : { tipo: 'horizontal', y }; }
      if (FERRAMENTAS[dz.tipo]?.camada) {
        const { w, h } = painel(); const f = formaDaCamada(dz.tipo, dz, w, h);
        if (!f) return null;
        return dz.tipo === 'vertical' ? { tipo: 'vertical', x: f.x } : { tipo: dz.tipo, ...f.pontas, pontas: Object.keys(f.pontas), segs: f.segs, caixa: f.caixa };
      }
      const ts = host.chart.timeScale();
      const xy = (pt) => { const t = pt && velaDoDia(pt.d); const x = t ? ts.timeToCoordinate(t) : null; const y = pt ? host.principal().priceToCoordinate(pt.p) : null; return x == null || y == null ? null : { x, y }; };
      const a = xy(dz.a); const b = xy(dz.b);
      if (!a || !b) return null;
      const niveis = [];
      if (dz.tipo === 'fibo') for (const [nivel] of FIBO) { const y = host.principal().priceToCoordinate(dz.b.p + (dz.a.p - dz.b.p) * nivel); if (y != null) niveis.push(y); }
      return { tipo: dz.tipo, a, b, niveis };
    }
    /** O desenho sob o ponto: a ponta ganha da linha, o selecionado ganha dos outros e, no empate, o mais perto. */
    function desenhoNoPonto(x, y, tol) {
      let melhor = null;
      for (const dz of D.desenhos) {
        const r = parteNoPonto(geometria(dz), x, y, tol);
        if (!r) continue;
        const ordem = (r.parte === 'corpo' ? 2000 : 0) + (dz.id === D.selecionado ? 0 : 1000) + r.dist;
        if (!melhor || ordem < melhor.ordem) melhor = { id: dz.id, parte: r.parte, ordem };
      }
      return melhor;
    }
    function mostrarSelecao() {
      const dz = D.desenhos.find((x) => x.id === D.selecionado);
      if (!dz || D.ferramenta !== 'cursor') { uiSel.hidden = true; return; }
      const nome = NOME_DESENHO[dz.tipo] || 'Desenho';
      uiSelNome.textContent = dz.tipo === 'lapis' ? 'Traço do lápis' : dz.tipo === 'texto' ? `Texto: ${dz.txt.length > 28 ? `${dz.txt.slice(0, 27)}…` : dz.txt}` : dz.tipo === 'horizontal' || dz.tipo === 'raioh' ? `${nome} em ${num(dz.a.p, host.casas())}` : dz.tipo === 'vertical' ? `${nome} em ${rotuloDeTempo(velaDoDia(dz.a.d) || dz.a.d)}` : nome;
      uiSel.hidden = false;
    }
    function selecionar(id) {
      const antes = D.selecionado;
      D.selecionado = id || null;
      if (antes !== D.selecionado) for (const k of [antes, D.selecionado]) { const dz = k && D.desenhos.find((x) => x.id === k); if (dz) refazerDesenho(dz); }
      mostrarSelecao();
    }
    function apagarSelecionado() {
      const id = D.selecionado;
      if (!id || !D.desenhos.some((x) => x.id === id)) return false;
      registrar();
      apagarObjetos(id);
      D.desenhos = D.desenhos.filter((x) => x.id !== id);
      D.selecionado = null; gravarDesenhos(); mostrarSelecao();
      return true;
    }
    /** Clique com a cruz: no desenho, seleciona; na marca de evento, abre a caixa; fora dos dois, tira a seleção e fecha a caixa. */
    function cliqueSemFerramenta(param) {
      const sob = param?.point && (param.paneIndex ?? 0) === 0 ? desenhoNoPonto(param.point.x, param.point.y, 7) : null;
      if (sob) { selecionar(sob.id); host.fecharEventos?.(); return; }
      if (D.selecionado) selecionar(null);
      const t = host.marcaNoPonto?.(param); if (t) host.abrirEventos?.(t); else host.fecharEventos?.();
    }
    /** Posição do ponteiro presa ao painel das velas (arrastar para fora para na borda). */
    function pontoPreso(ev) {
      const r = host.area.getBoundingClientRect();
      const largura = r.width - (host.chart.priceScale('right').width() || 0);
      const altura = host.chart.panes()[0]?.getHeight() || 0;
      return { x: Math.max(0, Math.min(largura, ev.clientX - r.left)), y: Math.max(0, Math.min(altura, ev.clientY - r.top)) };
    }
    function moverDesenho(pp) {
      const dz = D.desenhos.find((x) => x.id === arrasto.id);
      const b = host.barras();
      if (!dz || !b.length || !host.principal()) return;
      const o = arrasto.dz0; const ts = host.chart.timeScale();
      const indice = (x) => { const l = ts.coordinateToLogical(x); return l == null ? null : Math.max(0, Math.min(b.length - 1, Math.round(l))); };
      const preco = (y) => { const p = host.principal().coordinateToPrice(y); return p != null && fin(p) && p > 0 ? p : null; };
      const dy = pp.y - arrasto.y0;
      if (dz.tipo === 'horizontal') {
        const y = host.principal().priceToCoordinate(o.a.p); const i = indice(pp.x);
        let p = y == null ? null : preco(y + dy);
        if (p == null) return;
        if (D.ima && i != null) p = imantar(b[i].time, p);
        dz.a = { d: o.a.d, p };
      } else if (dz.tipo === 'vertical') {
        const i = indice(pp.x);
        if (i == null) return;
        dz.a = { d: b[i].time, p: o.a.p };
      } else if (arrasto.parte === 'a' || arrasto.parte === 'b' || arrasto.parte === 'c') {
        const i = indice(pp.x); let p = preco(pp.y);
        if (i == null || p == null) return;
        // As duas pontas de uma linha não caem na mesma vela (a linha sumiria); a ponta sozinha (semirreta horizontal)
        // e a que dá a largura do canal são livres.
        const outro = arrasto.parte === 'a' ? dz.b : arrasto.parte === 'b' ? dz.a : null;
        if (outro && velaDoDia(outro.d) === b[i].time) return;
        if (D.ima) p = imantar(b[i].time, p);
        dz[arrasto.parte] = { d: b[i].time, p };
      } else {
        // O desenho inteiro: todos os pontos andam o mesmo número de velas (sem sair do histórico) e a mesma distância na tela.
        const l0 = ts.coordinateToLogical(arrasto.x0); const l1 = ts.coordinateToLogical(pp.x);
        if (dz.tipo === 'lapis') {
          const idx = o.pts.map((q) => host.indice().get(velaDoDia(q.d)));
          if (l0 == null || l1 == null || idx.some((i) => i == null)) return;
          const di = Math.max(-Math.min(...idx), Math.min(b.length - 1 - Math.max(...idx), Math.round(l1 - l0)));
          const novos = o.pts.map((q, n) => { const y = host.principal().priceToCoordinate(q.p); const p = y == null ? null : preco(y + dy); return p == null ? null : { ...q, d: host.chave ? host.chave(b[idx[n] + di].time) : b[idx[n] + di].time, p }; });
          if (novos.some((x) => !x)) return;
          dz.pts = novos; dz.a = novos[0];
          refazerDesenho(dz);
          return;
        }
        const chaves = ['a', 'b', 'c'].filter((k) => o[k]);
        const idx = chaves.map((k) => host.indice().get(velaDoDia(o[k].d)));
        if (l0 == null || l1 == null || idx.some((i) => i == null)) return;
        const di = Math.max(-Math.min(...idx), Math.min(b.length - 1 - Math.max(...idx), Math.round(l1 - l0)));
        const novo = (pt, i) => { const y = host.principal().priceToCoordinate(pt.p); const p = y == null ? null : preco(y + dy); return p == null ? null : { d: b[i + di].time, p }; };
        const novos = chaves.map((k, n) => novo(o[k], idx[n]));
        if (novos.some((x) => !x)) return;
        chaves.forEach((k, n) => { dz[k] = novos[n]; });
      }
      refazerDesenho(dz);
      if (dz.tipo === 'horizontal' || dz.tipo === 'raioh' || dz.tipo === 'vertical') mostrarSelecao();
    }
    function aoApertarDesenho(ev) {
      if (D.ferramenta !== 'cursor' || !D.desenhos.length || ev.button > 0 || !host.diario() || D.regua || ev.shiftKey) return;
      const pp = pontoNoPainel(host.area, host.chart, ev);
      if (!pp.point) return;
      const alvo = desenhoNoPonto(pp.point.x, pp.point.y, ev.pointerType === 'touch' ? 14 : 7);
      if (!alvo) return;
      ev.stopPropagation(); // nem o clique refeito (aoApertar) nem o motor veem este toque
      host.fecharEventos?.();
      selecionar(alvo.id);
      const dz = D.desenhos.find((x) => x.id === alvo.id);
      arrasto = { id: alvo.id, parte: alvo.parte, x0: pp.point.x, y0: pp.point.y, foto: JSON.stringify(D.desenhos), dz0: JSON.parse(JSON.stringify(dz)), ponteiro: ev.pointerId, mexeu: false, ultimo: null };
      try { host.area.setPointerCapture(ev.pointerId); } catch { /* ok */ }
      host.raiz.classList.add('ga-arrastando');
    }
    function aoMoverDesenho(ev) {
      if (!arrasto || ev.pointerId !== arrasto.ponteiro) return;
      const pp = pontoPreso(ev);
      if (!arrasto.mexeu && Math.hypot(pp.x - arrasto.x0, pp.y - arrasto.y0) < 3) return;
      arrasto.mexeu = true; arrasto.ultimo = pp;
      if (!quadroArrasto) quadroArrasto = requestAnimationFrame(() => { quadroArrasto = 0; if (vivo && arrasto?.ultimo) moverDesenho(arrasto.ultimo); });
    }
    function aoSoltarDesenho(ev) {
      if (!arrasto || ev.pointerId !== arrasto.ponteiro) return;
      ev.stopPropagation();
      try { host.area.releasePointerCapture(ev.pointerId); } catch { /* ok */ }
      if (quadroArrasto) { cancelAnimationFrame(quadroArrasto); quadroArrasto = 0; }
      if (arrasto.mexeu && arrasto.ultimo) moverDesenho(arrasto.ultimo);
      if (arrasto.mexeu && JSON.stringify(D.desenhos) !== arrasto.foto) { registrar(arrasto.foto); gravarDesenhos(); }
      arrasto = null;
      host.raiz.classList.remove('ga-arrastando');
      host.aoLiberar?.();
    }
    const segurarMotor = (ev) => { if (!arrasto && !traco) return; ev.stopPropagation(); if (ev.cancelable && ev.type !== 'mousedown') ev.preventDefault(); };
    const SEGURAR = ['mousedown', 'touchstart', 'touchmove'];
    host.area.addEventListener('pointerdown', aoApertarDesenho, true);
    host.area.addEventListener('pointermove', aoMoverDesenho);
    host.area.addEventListener('pointerup', aoSoltarDesenho, true);
    host.area.addEventListener('pointercancel', aoSoltarDesenho, true);
    for (const tipo of SEGURAR) host.area.addEventListener(tipo, segurarMotor, { capture: true, passive: false });
    // -------------------------------------------------------------- lápis e borracha
    /*
     * Pedido do dono, 25/11/2026: desenhar à mão livre, "como se fosse com um lápis". Com o lápis ou a borracha na mão,
     * o arrasto sobre as velas é do desenho (mouse, caneta e dedo: o toque não rola a página nem mexe o gráfico); sem
     * eles, o gráfico continua com o arrasto de sempre. Cada ponto é gravado em vela, fração de vela e preço, não em
     * pixel, e o traço acompanha zoom, rolagem e escala log. O traço é simplificado ao soltar.
     */
    const LIMITE_DESENHOS = 300000; // caracteres por papel no navegador
    function pontoDoLapis(q) {
      const b = host.barras(); const l = b.length ? host.chart.timeScale().coordinateToLogical(q.x) : null;
      const p = host.principal()?.coordinateToPrice(q.y);
      if (l == null || !fin(l) || p == null || !fin(p) || !(p > 0)) return null;
      const i = Math.max(0, Math.min(b.length - 1, Math.round(l)));
      const f = Math.round((l - i) * 1000) / 1000; const cas = p >= 100 ? 2 : p >= 1 ? 4 : 6;
      return { d: host.chave ? host.chave(b[i].time) : iso(b[i].time), ...(f ? { f } : {}), p: Number(p.toFixed(cas)) };
    }
    function apagarSob(q) {
      const alvo = desenhoNoPonto(q.x, q.y, traco?.toque ? 14 : 8);
      if (!alvo) return;
      if (!traco.apagou) { traco.apagou = true; registrar(traco.foto); }
      apagarObjetos(alvo.id); D.desenhos = D.desenhos.filter((x) => x.id !== alvo.id);
      if (D.selecionado === alvo.id) D.selecionado = null;
      pintarCamada();
    }
    function aoApertarLapis(ev) {
      if ((D.ferramenta !== 'lapis' && D.ferramenta !== 'borracha') || ev.button > 0 || !host.principal() || !host.barras().length) return;
      const pp = pontoNoPainel(host.area, host.chart, ev);
      if (!pp.point) return;
      ev.stopImmediatePropagation(); if (ev.cancelable) ev.preventDefault();
      try { host.area.setPointerCapture(ev.pointerId); } catch { /* ok */ }
      fecharVoo(); host.fecharEventos?.();
      if (D.ferramenta === 'borracha') { traco = { borracha: true, id: ev.pointerId, foto: JSON.stringify(D.desenhos), apagou: false, toque: ev.pointerType === 'touch' }; apagarSob(pp.point); return; }
      traco = { id: ev.pointerId, px: [pp.point] }; dica(''); pintarCamada();
    }
    function aoMoverLapis(ev) {
      if (!traco || ev.pointerId !== traco.id) return;
      ev.stopImmediatePropagation();
      const evs = ev.getCoalescedEvents?.().length ? ev.getCoalescedEvents() : [ev];
      for (const e of evs) {
        const q = pontoPreso(e);
        if (traco.borracha) { apagarSob(q); continue; }
        const u = traco.px[traco.px.length - 1];
        if (Math.hypot(q.x - u.x, q.y - u.y) >= 1.5) traco.px.push(q);
      }
      if (!traco.borracha) pintarCamada();
    }
    function aoSoltarLapis(ev) {
      if (!traco || ev.pointerId !== traco.id) return;
      ev.stopImmediatePropagation();
      try { host.area.releasePointerCapture(ev.pointerId); } catch { /* ok */ }
      const t = traco; traco = null;
      if (t.borracha) { if (t.apagou) { gravarDesenhos(); mostrarSelecao(); } host.aoLiberar?.(); return; }
      let px = simplificar(t.px, 1.2);
      for (let tol = 2; px.length > 400; tol *= 1.6) px = simplificar(t.px, tol);
      if (px.length === 1) px = [px[0], { x: px[0].x + 0.6, y: px[0].y }]; // um toque só vira um ponto
      const pts = px.map(pontoDoLapis).filter(Boolean);
      pintarCamada(); host.aoLiberar?.();
      if (pts.length < 2) return;
      const dz = { tipo: 'lapis', a: pts[0], pts, cor: D.lapis.cor, esp: D.lapis.esp, id: Math.random().toString(36).slice(2, 10) };
      if (JSON.stringify(D.desenhos).length + JSON.stringify(dz).length > LIMITE_DESENHOS) {
        dica('Este papel chegou ao limite de desenhos guardados no navegador. Apague alguns para continuar.');
        return;
      }
      registrar(); D.desenhos.push(dz); gravarDesenhos(); desenharUm(dz);
    }
    host.area.addEventListener('pointerdown', aoApertarLapis, true);
    host.area.addEventListener('pointermove', aoMoverLapis, true);
    host.area.addEventListener('pointerup', aoSoltarLapis, true);
    host.area.addEventListener('pointercancel', aoSoltarLapis, true);

    function novoDesenho(dz) { registrar(); dz.id = Math.random().toString(36).slice(2, 10); D.desenhos.push(dz); gravarDesenhos(); desenharUm(dz); selecionar(dz.id); }
    function desfazer() {
      if (D.rascunho) { escolherFerramenta('cursor'); return; }
      if (historico.length) {
        let foto = [];
        try { foto = JSON.parse(historico.pop()); } catch { /* foto estragada: nada volta */ }
        for (const dz of D.desenhos) apagarObjetos(dz.id);
        D.desenhos = Array.isArray(foto) ? foto : [];
        if (!D.desenhos.some((x) => x.id === D.selecionado)) D.selecionado = null;
        for (const dz of D.desenhos) desenharUm(dz);
        gravarDesenhos(); mostrarSelecao();
        return;
      }
      // Desenhos de outra visita, sem histórico: sai o último, como antes.
      const dz = D.desenhos.pop();
      if (!dz) return;
      if (D.selecionado === dz.id) D.selecionado = null;
      apagarObjetos(dz.id); gravarDesenhos(); mostrarSelecao();
    }
    // A lixeira sem seleção apaga todos, com a confirmação na própria página (o confirm() do navegador some em tela cheia
    // e é bloqueado em alguns navegadores embutidos). O desfazer volta tudo.
    function limparDesenhos() {
      if (!D.desenhos.length) return;
      const n = D.desenhos.length;
      uiConfirma.innerHTML = `<span>Apagar ${n === 1 ? 'o desenho' : `os ${n} desenhos`} de ${esc(host.nome ? host.nome() : host.t())}?</span><button type="button" data-ok>Apagar ${n === 1 ? '' : 'todos'}</button><button type="button" data-nao>Cancelar</button>`;
      uiConfirma.hidden = false;
      uiConfirma.querySelector('[data-nao]').focus({ preventScroll: true });
    }
    function fecharConfirma() { uiConfirma.hidden = true; uiConfirma.innerHTML = ''; }
    uiConfirma.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-ok]')) { fecharConfirma(); apagarTodos(); } else if (ev.target.closest('[data-nao]')) fecharConfirma();
    });
    uiConfirma.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); fecharConfirma(); } });
    function apagarTodos() {
      registrar();
      for (const dz of D.desenhos) apagarObjetos(dz.id);
      D.desenhos = []; D.selecionado = null; gravarDesenhos(); mostrarSelecao();
    }
    // A prévia entre o primeiro e o segundo clique: fora do evento do mouse e só quando o ponto muda.
    function pintarPrevia(pt) {
      if (!vivo || !D.rascunho || D.ferramenta === 'cursor') return;
      if (FERRAMENTAS[D.ferramenta]?.camada) { D.previaPt = pt; pintarCamada(); return; }
      if (!previa) previa = host.adicionar(LineSeries, { color: host.cores().acento, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null, priceFormat: host.formatoPreco() });
      const ta = velaDoDia(D.rascunho.d);
      if (!ta || ta === pt.d) { previa.setData([]); return; }
      previa.setData([{ time: ta, value: D.rascunho.p }, { time: pt.d, value: pt.p }].sort((x, y) => (x.time < y.time ? -1 : 1)));
    }
    // -------------------------------------------------------------- camada de desenho e régua de medida
    /*
     * Régua de medida (pedido do dono, 23/11/2026: "aquela opção do trading view q vc clica shift e ele ativa um modo
     * q vc consegue ver a rentabilidade pra cima ou pra baixo, a partir daquele preço q vc estava com o mouse em
     * cima"). Shift com o mouse no gráfico crava o ponto de partida ali; mexendo o mouse, a caixa mostra a variação
     * em % e em preço, as velas e os dias; um clique fixa a medida e outro clique (ou Esc) apaga. Shift+clique, o
     * gesto do TradingView, dá no mesmo: o Shift já cravou o ponto e o clique em cima dele só confirma. Sem teclado,
     * o botão da régua: dois toques. A medida não é desenho: não é gravada nem entra no desfazer.
     *
     * Ela é pintada numa camada do próprio motor (series primitive presa à série principal), que o motor repinta em
     * todo quadro: acompanha arrastar, zoom, eixo de preço e escala log sem evento nenhum daqui. A série principal é
     * recriada pelo hospedeiro e a camada vai junto (aposMontar). O rótulo é HTML por cima, reposicionado na mesma pintura, com os
     * dois pontos nos data-* (é por eles que a conferência refaz a conta).
     */
    let camada = null;
    const pintarCamada = () => camada?.pedir();
    function criarCamada() {
      let pedir = () => {};
      const vista = { zOrder: () => 'top', renderer: () => ({ draw: (alvo) => alvo.useMediaCoordinateSpace(({ context, mediaSize }) => pintarTudo(context, mediaSize.width, mediaSize.height)) }) };
      return { attached: (p) => { pedir = p.requestUpdate; }, detached: () => { pedir = () => {}; }, updateAllViews: () => {}, paneViews: () => [vista], priceAxisViews: etiquetasDePreco, timeAxisViews: etiquetasDeTempo, pedir: () => pedir() };
    }
    /** Chamado pelo aposMontar, com a série principal nova do hospedeiro. */
    function prenderCamada() {
      camada = criarCamada();
      host.principal()?.attachPrimitive(camada);
      // Trocou o período das velas: os pontos da régua são datas do período antigo.
      const r = D.regua;
      if (r && !(host.indice().has(r.a.d) && host.indice().has(r.b.d))) limparRegua();
    }
    const rotuloRegua = document.createElement('div');
    rotuloRegua.className = 'ga-regua'; rotuloRegua.hidden = true; rotuloRegua.dataset.ga = 'regua';
    host.sobre.appendChild(rotuloRegua);
    // Onde o ponteiro está agora no painel das velas ({ x, y } em pixels do gráfico), ou null fora dele. O Shift só
    // crava a régua com o ponteiro ali: a última posição do evento do motor (ultimoMouse) nunca é apagada.
    let ponteiro = null;
    /**
     * O ponto do gráfico em (x, y): o preço sai só do y e a vela é a mais próxima, presa às que existem. Assim a
     * régua continua medindo depois da última vela, onde o motor não diz data nenhuma.
     */
    function pontoEm(x, y) {
      if (!host.principal() || !host.barras().length) return null;
      const p = host.principal().coordinateToPrice(y); const l = host.chart.timeScale().coordinateToLogical(x);
      if (p == null || !fin(p) || l == null || !fin(l)) return null;
      const i = Math.min(host.barras().length - 1, Math.max(0, Math.round(l)));
      const d = host.barras()[i].time;
      return { d, p: D.ima ? imantar(d, p) : p };
    }
    function comecarRegua(x, y, armada) {
      const pt = pontoEm(x, y);
      if (!pt) return;
      host.fecharEventos?.();
      D.regua = { a: pt, b: pt, fixa: false, moveu: false, armada: !!armada, x0: x, y0: y };
      host.raiz.classList.add('ga-medindo');
      dica(D.ferramenta === 'regua' ? 'Agora o ponto final da medida (Esc cancela)' : 'Régua: clique para fixar a medida (Esc sai)');
      pintarCamada();
    }
    function moverRegua(x, y) {
      const r = D.regua;
      if (!r || r.fixa) return;
      const pt = pontoEm(x, y);
      if (!pt) return;
      r.b = pt;
      if (!r.moveu && Math.hypot(x - r.x0, y - r.y0) >= 4) r.moveu = true;
      pintarCamada();
    }
    function fixarRegua() {
      const r = D.regua;
      if (!r) return;
      r.fixa = true;
      host.raiz.classList.remove('ga-medindo'); dica('');
      if (D.ferramenta === 'regua') escolherFerramenta('cursor');
      pintarCamada();
    }
    function limparRegua() {
      if (!D.regua) return;
      D.regua = null; rotuloRegua.hidden = true;
      host.raiz.classList.remove('ga-medindo'); dica('');
      pintarCamada();
    }
    /**
     * O clique quando a régua está em jogo (ferramenta da régua, medida viva ou fixa, ou Shift+clique sem
     * ferramenta). Devolve true quando o clique era dela: aí ele não seleciona desenho nem abre caixa de evento.
     * ponto: { x, y } no painel das velas, ou null (clique fora dele).
     */
    function cliqueNaRegua(ponto, shift) {
      const r = D.regua;
      if (!(D.ferramenta === 'regua' || r || (shift && D.ferramenta === 'cursor'))) return false;
      if (!ponto) return true;
      if (r && r.fixa) { limparRegua(); return true; }
      // Medida viva: o clique fixa. Em cima do ponto de partida (o clique do Shift+clique), só confirma o começo.
      if (r) { moverRegua(ponto.x, ponto.y); r.armada = true; if (r.moveu) fixarRegua(); return true; }
      comecarRegua(ponto.x, ponto.y, true);
      return true;
    }
    function pintarRegua(ctx, w, h) {
      const r = D.regua;
      if (!r || !host.principal()) { if (!rotuloRegua.hidden) rotuloRegua.hidden = true; return; }
      const ts = host.chart.timeScale();
      const ia = host.indice().get(r.a.d); const ib = host.indice().get(r.b.d);
      const xa = ia == null ? null : ts.logicalToCoordinate(ia); const xb = ib == null ? null : ts.logicalToCoordinate(ib);
      const ya = host.principal().priceToCoordinate(r.a.p); const yb = host.principal().priceToCoordinate(r.b.p);
      const m = medir({ ...r.a, i: ia }, { ...r.b, i: ib });
      if (!m || ![xa, xb, ya, yb].every((v) => v != null && fin(v))) { rotuloRegua.hidden = true; return; }
      const cor = m.sobe ? host.cores().alta : host.cores().baixa;
      const x0 = Math.min(xa, xb); const x1 = Math.max(xa, xb); const y0 = Math.min(ya, yb); const y1 = Math.max(ya, yb);
      ctx.save();
      ctx.fillStyle = alfa(cor, 0.14); ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = cor; ctx.fillStyle = cor; ctx.lineWidth = 1;
      // Uma seta do preço de partida ao de chegada e outra da vela de partida à de chegada, pelo meio da caixa.
      const seta = (ax, ay, bx, by) => {
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        if (Math.hypot(bx - ax, by - ay) < 10) return;
        const ang = Math.atan2(by - ay, bx - ax);
        ctx.beginPath(); ctx.moveTo(bx, by);
        ctx.lineTo(bx - 7 * Math.cos(ang - 0.45), by - 7 * Math.sin(ang - 0.45)); ctx.lineTo(bx - 7 * Math.cos(ang + 0.45), by - 7 * Math.sin(ang + 0.45));
        ctx.closePath(); ctx.fill();
      };
      seta((xa + xb) / 2, ya, (xa + xb) / 2, yb);
      seta(xa, (ya + yb) / 2, xb, (ya + yb) / 2);
      ctx.restore();
      const rot = rotuloDaMedida(m, host.tf(), host.casas());
      const chave = `${rot.variacao}|${rot.tempo}|${m.sobe}`;
      if (rotuloRegua.dataset.chave !== chave) {
        rotuloRegua.dataset.chave = chave;
        rotuloRegua.innerHTML = `<b>${rot.variacao}</b>${rot.tempo ? `<span>${rot.tempo}</span>` : ''}`;
        rotuloRegua.classList.toggle('sobe', m.sobe); rotuloRegua.classList.toggle('desce', !m.sobe);
      }
      Object.assign(rotuloRegua.dataset, { da: r.a.d, db: r.b.d, pa: String(r.a.p), pb: String(r.b.p), fixa: r.fixa ? '1' : '0' });
      rotuloRegua.hidden = false;
      // Em cima da caixa quando sobe, embaixo quando cai; sem espaço, por dentro. Nunca fora do painel.
      const lw = rotuloRegua.offsetWidth; const lh = rotuloRegua.offsetHeight;
      let ly = m.sobe ? y0 - lh - 8 : y1 + 8;
      if (ly < 4) ly = Math.min(y0 + 8, h - lh - 4);
      if (ly > h - lh - 4) ly = Math.max(y1 - lh - 8, 4);
      const lx = Math.min(Math.max((x0 + x1) / 2 - lw / 2, 4), Math.max(4, w - lw - 4));
      rotuloRegua.style.transform = `translate(${Math.round(lx)}px, ${Math.round(ly)}px)`;
    }

    // -------------------------------------------------------------- desenhos da camada (os que o LineSeries não faz)
    /*
     * Tipos novos de desenho (pedido do dono, 23/11/2026: "também adicione outros tipos de desenho"): semirreta, reta
     * estendida, seta, linha vertical, semirreta horizontal, retângulo e canal paralelo. São pintados na camada do
     * motor (a mesma da régua), porque a série de linha não passa da última vela, não faz vertical nem preenche área.
     * Entram no mesmo esquema dos outros: gravados por papel, selecionados com um clique, arrastados pelas alças ou
     * pelo corpo, apagados e desfeitos como os demais (geometria e parteNoPonto recebem a forma em pixels).
     */
    const medidor = document.createElement('canvas').getContext('2d');
    const FONTE_TEXTO = () => `600 12.5px ${host.cores().fonte || 'system-ui, sans-serif'}`;
    const painel = () => { const r = host.area.getBoundingClientRect(); return { w: r.width - (host.chart.priceScale('right').width() || 0), h: host.chart.panes()[0]?.getHeight() || 0 }; };
    /** Um ponto { d, p } de desenho em pixels do painel das velas (null fora das velas carregadas). */
    function pixel(pt) {
      if (!pt || !host.principal()) return null;
      const i = host.indice().get(velaDoDia(pt.d) ?? '');
      const x = i == null ? null : host.chart.timeScale().logicalToCoordinate(i + (pt.f || 0)); const y = host.principal().priceToCoordinate(pt.p);
      return x == null || y == null || !fin(x) || !fin(y) ? null : { x, y };
    }
    /**
     * A forma de um desenho da camada em pixels: segs (os traços: o que se pinta e onde o clique acerta), pontas (as
     * alças de arrastar, por nome do ponto), area (o polígono preenchido), meio (traço fino tracejado), seta e, na
     * vertical, x. null quando falta vela para algum ponto.
     */
    function formaDaCamada(tipo, pts, w, h) {
      const a = pixel(pts.a);
      if (!a) return null;
      if (tipo === 'vertical') return { segs: [[a.x, 0, a.x, h]], pontas: {}, x: a.x };
      if (tipo === 'lapis') {
        const ps = (pts.pts || []).map(pixel);
        const segs = [];
        for (let i = 1; i < ps.length; i++) if (ps[i - 1] && ps[i]) segs.push([ps[i - 1].x, ps[i - 1].y, ps[i].x, ps[i].y]);
        return segs.length ? { segs, pontas: {}, lapis: { ps, cor: pts.cor, esp: pts.esp } } : null;
      }
      if (tipo === 'texto') {
        const txt = pts.txt || '';
        medidor.font = FONTE_TEXTO(); const lw = Math.ceil(medidor.measureText(txt).width) + 16; const lh = 24;
        const x = a.x; const y = a.y - lh / 2;
        return { segs: [[x, y, x + lw, y], [x + lw, y, x + lw, y + lh], [x + lw, y + lh, x, y + lh], [x, y + lh, x, y]], pontas: {}, caixa: [x, y, lw, lh], texto: txt };
      }
      if (tipo === 'raioh') return { segs: [[a.x, a.y, Math.max(w, a.x + 1), a.y]], pontas: { a } };
      const b = pixel(pts.b);
      if (!b) return null;
      if (tipo === 'seta') return { segs: [[a.x, a.y, b.x, b.y]], pontas: { a, b }, seta: true };
      if (tipo === 'semirreta' || tipo === 'reta') { const r = ateABorda(a, b, w, h, tipo === 'reta' ? 'ambos' : 'frente'); return { segs: r ? [[r[0].x, r[0].y, r[1].x, r[1].y]] : [], pontas: { a, b } }; }
      if (tipo === 'retangulo') return { segs: [[a.x, a.y, b.x, a.y], [b.x, a.y, b.x, b.y], [b.x, b.y, a.x, b.y], [a.x, b.y, a.x, a.y]], pontas: { a, b }, area: [[a.x, a.y], [b.x, a.y], [b.x, b.y], [a.x, b.y]] };
      if (tipo === 'canal') {
        const par = pts.c ? paralelaDoCanal(a, b, pixel(pts.c)) : null;
        if (!par) return { segs: [[a.x, a.y, b.x, b.y]], pontas: { a, b } }; // ainda sem o terceiro ponto: só a base
        // A alça da largura fica no meio da paralela; o ponto gravado pode ser qualquer um por onde ela passa.
        return { segs: [[a.x, a.y, b.x, b.y], [par.a.x, par.a.y, par.b.x, par.b.y]], pontas: { a, b, c: { x: (par.a.x + par.b.x) / 2, y: (par.a.y + par.b.y) / 2 } },
          area: [[a.x, a.y], [b.x, b.y], [par.b.x, par.b.y], [par.a.x, par.a.y]], meio: [a.x, a.y + par.oy / 2, b.x, b.y + par.oy / 2] };
      }
      return null;
    }
    const corDoTipo = (tipo) => (tipo === 'raioh' ? host.cores().ambar : host.cores().acento);
    function pintarForma(ctx, tipo, f, { sel = false, previa = false } = {}) {
      const cor = corDoTipo(tipo); const fina = tipo === 'vertical' || tipo === 'raioh';
      if (f.lapis) { pintarTraco(ctx, f.lapis.ps, f.lapis.cor, f.lapis.esp, sel); return; }
      if (f.texto != null) {
        const [x, y, w, h] = f.caixa;
        ctx.save();
        ctx.fillStyle = host.cores().fundo; ctx.strokeStyle = cor; ctx.lineWidth = sel ? 2 : 1;
        ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, 5); else ctx.rect(x, y, w, h); ctx.fill(); ctx.stroke();
        ctx.fillStyle = alfa(cor, 0.12); ctx.fill();
        ctx.fillStyle = host.cores().tinta || cor; ctx.font = FONTE_TEXTO(); ctx.textBaseline = 'middle';
        ctx.fillText(f.texto, x + 8, y + h / 2 + 0.5);
        ctx.restore();
        return;
      }
      ctx.save();
      ctx.strokeStyle = cor; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.lineWidth = previa ? 1 : sel ? 3 : fina ? 1 : 2;
      if (previa) ctx.setLineDash([5, 4]);
      if (f.area) { ctx.fillStyle = alfa(cor, 0.1); ctx.beginPath(); f.area.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); }
      for (const [x1, y1, x2, y2] of f.segs) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
      if (f.meio) { ctx.save(); ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.meio[0], f.meio[1]); ctx.lineTo(f.meio[2], f.meio[3]); ctx.stroke(); ctx.restore(); }
      if (f.seta && f.segs[0]) {
        const [x1, y1, x2, y2] = f.segs[0];
        if (Math.hypot(x2 - x1, y2 - y1) >= 8) {
          const ang = Math.atan2(y2 - y1, x2 - x1); const t = sel ? 13 : 11;
          ctx.setLineDash([]); ctx.fillStyle = cor; ctx.beginPath(); ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - t * Math.cos(ang - 0.42), y2 - t * Math.sin(ang - 0.42)); ctx.lineTo(x2 - t * Math.cos(ang + 0.42), y2 - t * Math.sin(ang + 0.42)); ctx.closePath(); ctx.fill();
        }
      }
      // As alças: pequenas e cheias; no selecionado, maiores e vazadas (é por elas que se arrasta).
      ctx.setLineDash([]);
      for (const [k, p] of Object.entries(f.pontas)) {
        if (f.seta && k === 'b' && !sel) continue; // a ponta da seta já é a seta
        ctx.beginPath(); ctx.arc(p.x, p.y, sel ? 5.5 : 3, 0, Math.PI * 2);
        ctx.fillStyle = sel ? host.cores().fundo : cor; ctx.fill();
        if (sel) { ctx.lineWidth = 2; ctx.strokeStyle = cor; ctx.stroke(); }
      }
      ctx.restore();
    }
    /** O traço do lápis, suavizado: curva pelos pontos médios (o ponto gravado vira controle). */
    function pintarTraco(ctx, ps, cor, esp, sel = false) {
      const c = host.cores()[cor] || cor || host.cores().acento; const lw = ESP_LAPIS[esp] || 3;
      const trechos = []; let atual = [];
      for (const q of ps) { if (q) atual.push(q); else if (atual.length) { trechos.push(atual); atual = []; } }
      if (atual.length) trechos.push(atual);
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const caminho = (t) => {
        ctx.beginPath(); ctx.moveTo(t[0].x, t[0].y);
        if (t.length === 1) ctx.lineTo(t[0].x + 0.01, t[0].y);
        for (let i = 1; i < t.length - 1; i++) ctx.quadraticCurveTo(t[i].x, t[i].y, (t[i].x + t[i + 1].x) / 2, (t[i].y + t[i + 1].y) / 2);
        if (t.length > 1) ctx.lineTo(t[t.length - 1].x, t[t.length - 1].y);
      };
      for (const t of trechos) {
        if (sel) { ctx.strokeStyle = alfa(c, 0.28); ctx.lineWidth = lw + 7; caminho(t); ctx.stroke(); }
        ctx.strokeStyle = c; ctx.lineWidth = lw; caminho(t); ctx.stroke();
      }
      ctx.restore();
    }
    function pintarDesenhosDaCamada(ctx, w, h) {
      if (traco?.px?.length) pintarTraco(ctx, traco.px, D.lapis.cor, D.lapis.esp);
      for (const dz of D.desenhos) {
        if (!FERRAMENTAS[dz.tipo]?.camada) continue;
        const f = formaDaCamada(dz.tipo, dz, w, h);
        if (f) pintarForma(ctx, dz.tipo, f, { sel: D.selecionado === dz.id });
      }
      // A prévia do desenho em curso: os pontos já clicados mais o do mouse.
      const tipo = D.ferramenta; const def = FERRAMENTAS[tipo];
      if (def?.camada && D.rascunho && D.previaPt) {
        const pts = D.rascunho2 ? { a: D.rascunho, b: D.rascunho2, c: D.previaPt } : { a: D.rascunho, b: D.previaPt };
        const f = formaDaCamada(tipo, pts, w, h);
        if (f) pintarForma(ctx, tipo, f, { previa: true });
      }
    }
    function pintarTudo(ctx, w, h) { pintarDesenhosDaCamada(ctx, w, h); pintarRegua(ctx, w, h); }
    // Etiquetas no eixo: o preço da semirreta horizontal e a data da linha vertical, como a linha horizontal já tem.
    const etiqueta = (coordenada, texto, cor) => ({ coordinate: coordenada, text: texto, textColor: () => '#ffffff', backColor: cor, visible: () => true, tickVisible: () => true });
    const etiquetasDePreco = () => D.desenhos.filter((dz) => dz.tipo === 'raioh').map((dz) => etiqueta(() => host.principal()?.priceToCoordinate(dz.a.p) ?? -100, () => num(dz.a.p, host.casas()), () => host.cores().ambar));
    const etiquetasDeTempo = () => D.desenhos.filter((dz) => dz.tipo === 'vertical').map((dz) => etiqueta(() => pixel(dz.a)?.x ?? -100, () => rotuloDeTempo(velaDoDia(dz.a.d) || dz.a.d), () => host.cores().acento));

    // -------------------------------------------------------------- grupos da barra de ferramentas
    /*
     * Com sete tipos a mais, a barra não cabe no celular (a área tem 440 px e o .ga-corpo corta o que passa). As
     * linhas e as formas ficam em dois grupos: o botão do grupo liga a última ferramenta usada nele e abre a lista
     * das outras, por cima do gráfico; o primeiro clique no gráfico já é o desenho, e a lista fecha.
     */
    const voo = document.createElement('div');
    voo.className = 'ga-voo'; voo.hidden = true; voo.dataset.ga = 'voo'; voo.setAttribute('role', 'menu');
    host.sobre.appendChild(voo);
    function atualizarGrupo(g) {
      const bt = host.barra.querySelector(`[data-grupo="${g}"]`); const f = D.grupos[g]; const def = FERRAMENTAS[f];
      if (!bt || !def) return;
      bt.dataset.ferr = f; bt.innerHTML = svg(f);
      bt.title = `${def.nome}${def.atalho ? ` (${def.atalho})` : ''}. Clique para ver ${g === 'linhas' ? 'as outras linhas' : 'as outras formas'}`;
      bt.setAttribute('aria-label', `${NOME_DO_GRUPO[g]}: ${def.nome}`);
    }
    function abrirVoo(g) {
      const bt = host.barra.querySelector(`[data-grupo="${g}"]`); const area = host.sobre;
      voo.innerHTML = GRUPOS_FERR[g].map((f) => `<button type="button" role="menuitemradio" aria-checked="${D.grupos[g] === f}" data-item="${f}">${svg(f, 17)}<span>${FERRAMENTAS[f].nome}</span>${FERRAMENTAS[f].atalho ? `<kbd>${FERRAMENTAS[f].atalho}</kbd>` : ''}</button>`).join('');
      voo.dataset.grupo = g; voo.hidden = false;
      const topo = bt.getBoundingClientRect().top - area.getBoundingClientRect().top - 3;
      voo.style.top = `${Math.max(4, Math.min(topo, area.clientHeight - voo.offsetHeight - 4))}px`;
      naBarra('[data-grupo]').forEach((x) => x.setAttribute('aria-expanded', String(x === bt)));
    }
    function fecharVoo() {
      if (voo.hidden) return;
      voo.hidden = true; naBarra('[data-grupo]').forEach((x) => x.setAttribute('aria-expanded', 'false'));
    }

    // -------------------------------------------------------------- o que vem do motor, do ponteiro e da barra
    // Sobre um desenho, com a cruz, o cursor diz que dá para pegar (a ponta) ou mover (a linha); com uma ferramenta e o
    // primeiro ponto dado, a prévia segue o mouse. A legenda e a marca de evento são do hospedeiro.
    const aoMoverCruz = (param) => {
      if (param.point) ultimoMouse = param;
      if (D.ferramenta === 'cursor' && !arrasto) {
        const sob = param.point && (param.paneIndex ?? 0) === 0 && D.desenhos.length ? desenhoNoPonto(param.point.x, param.point.y, 7) : null;
        host.raiz.classList.toggle('ga-sobre-ponta', !!sob && sob.parte !== 'corpo');
        host.raiz.classList.toggle('ga-sobre-desenho', !!sob && sob.parte === 'corpo');
      }
      if (D.rascunho && D.ferramenta !== 'cursor') {
        const pt = precoNoPonto(param);
        if (!pt) return;
        const chave = `${pt.d}|${pt.p.toFixed(6)}`;
        if (chave === ultimaPrevia) return;
        ultimaPrevia = chave;
        requestAnimationFrame(() => pintarPrevia(pt));
      }
    };
    host.chart.subscribeCrosshairMove(aoMoverCruz);
    const limpezas = [];
    const ouvir = (alvo, tipo, f) => { if (!alvo) return; alvo.addEventListener(tipo, f); limpezas.push(() => alvo.removeEventListener(tipo, f)); };
    // Régua: onde o ponteiro está, e a medida viva seguindo o ponteiro (também depois da última vela).
    ouvir(host.area, 'pointermove', (ev) => {
      ponteiro = pontoNoPainel(host.area, host.chart, ev).point;
      if (ponteiro && D.regua && !D.regua.fixa) moverRegua(ponteiro.x, ponteiro.y);
    });
    ouvir(host.area, 'pointerleave', () => { ponteiro = null; });
    // Shift solto sem ter saído do lugar nem clicado: era só um toque na tecla, não fica medida nenhuma.
    ouvir(document, 'keyup', (ev) => { const r = D.regua; if (ev.key === 'Shift' && r && !r.fixa && !r.moveu && !r.armada) limparRegua(); });
    /*
     * Grupos da barra: o primeiro clique no botão do grupo só liga a ferramenta da vez (o ouvinte de baixo); com ela já
     * ligada, o clique abre ou fecha a lista das outras. Até 25/11/2026 a lista abria no primeiro clique, por cima do
     * canto do gráfico, e o primeiro clique para desenhar caía nela: trocava de ferramenta (a linha de tendência virava
     * horizontal) e o desenho não saía. Era o "não dá para desenhar" do dono.
     */
    // Este ouvinte vem antes do que liga a ferramenta: D.ferramenta ainda é a de antes do clique.
    ouvir(host.barra, 'click', (ev) => {
      const bt = ev.target.closest('[data-grupo]');
      if (!bt) { fecharVoo(); return; }
      const jaLigada = D.ferramenta === bt.dataset.ferr;
      if (!voo.hidden && voo.dataset.grupo === bt.dataset.grupo) fecharVoo();
      else if (jaLigada) abrirVoo(bt.dataset.grupo);
      else fecharVoo();
    });
    ouvir(voo, 'click', (ev) => {
      const it = ev.target.closest('[data-item]');
      if (!it) return;
      fecharVoo(); escolherFerramenta(it.dataset.item);
    });
    ouvir(host.area, 'pointerdown', fecharVoo);
    ouvir(document, 'click', (ev) => { if (!ev.target.closest?.('.ga-voo, [data-grupo]')) fecharVoo(); });
    ouvir(host.barra.querySelector('[data-ga="btn-ima"]'), 'click', () => { D.ima = !D.ima; aplicarIma(); gravarPrefsDesenho(); });
    ouvir(host.barra.querySelector('[data-ga="btn-desfazer"]'), 'click', desfazer);
    ouvir(host.barra.querySelector('[data-ga="btn-limpar"]'), 'click', () => { if (!apagarSelecionado()) limparDesenhos(); });
    ouvir(uiSel.querySelector('[data-ga="sel-apagar"]'), 'click', () => apagarSelecionado());
    ouvir(host.barra, 'click', (ev) => { const bt = ev.target.closest('[data-ferr]'); if (bt) escolherFerramenta(bt.dataset.ferr); });

    /**
     * As teclas dos desenhos, chamadas pelo keydown do hospedeiro (que já descartou campo de texto em foco). Devolve
     * true quando a tecla era daqui. Régua: Shift com o ponteiro no painel das velas crava o ponto de partida.
     */
    function teclou(ev) {
      if (!vivo || !host.raiz.isConnected) return false;
      if (ev.key === 'Shift' && !ev.repeat && !ev.altKey && !ev.ctrlKey && !ev.metaKey && ponteiro && D.ferramenta === 'cursor' && !D.rascunho && !arrasto && !(D.regua && !D.regua.fixa)) { comecarRegua(ponteiro.x, ponteiro.y, false); return true; }
      if (ev.key === 'Escape' && !uiConfirma.hidden) { fecharConfirma(); return true; }
      if (ev.key === 'Escape') fecharVoo();
      if (ev.key === 'Escape' && D.regua) { limparRegua(); if (D.ferramenta === 'regua') escolherFerramenta('cursor'); return true; }
      if (ev.key === 'Escape' && (D.ferramenta !== 'cursor' || D.rascunho)) { escolherFerramenta('cursor'); return true; }
      if (ev.key === 'Escape' && D.selecionado) { selecionar(null); return true; }
      if (ev.key === 'Enter' && D.selecionado && D.ferramenta === 'cursor') { const dz = D.desenhos.find((x) => x.id === D.selecionado); if (dz?.tipo === 'texto') { ev.preventDefault(); editarTexto(dz); return true; } }
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && D.selecionado && D.ferramenta === 'cursor') { ev.preventDefault(); apagarSelecionado(); return true; }
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z' && (historico.length || D.desenhos.length) && host.raiz.matches(':hover, :focus-within')) { ev.preventDefault(); desfazer(); return true; }
      // P liga o lápis; onde as letras vão para a busca de papel (o Trader, host.atalhosComAlt), só Alt+P.
      if (((ev.key === 'p' || ev.key === 'P') && !ev.altKey && !ev.metaKey && !ev.ctrlKey && !host.atalhosComAlt) || (ev.altKey && !ev.metaKey && !ev.ctrlKey && ev.code === 'KeyP')) { ev.preventDefault(); escolherFerramenta(D.ferramenta === 'lapis' || D.ferramenta === 'borracha' ? 'cursor' : 'lapis'); return true; }
      if (ev.altKey && !ev.metaKey && !ev.ctrlKey) {
        const f = { KeyT: 'tendencia', KeyH: 'horizontal', KeyF: 'fibo', KeyV: 'vertical', KeyJ: 'raioh', KeyN: 'texto' }[ev.code];
        if (f) { ev.preventDefault(); escolherFerramenta(f); return true; }
      }
      return false;
    }

    /** Os desenhos do papel de agora (host.t()), lidos do navegador; o que estava em curso sai. */
    function carregarDoPapel() {
      tCarregado = host.t() || null;
      const lidos = tCarregado ? ler(CHAVE_DESENHOS(tCarregado), []) : [];
      D.desenhos = Array.isArray(lidos) ? lidos : [];
      D.selecionado = null;
      historico.length = 0;
    }
    /**
     * O hospedeiro recriou as séries (as do desenho foram junto): a camada vai com a série principal nova e os desenhos
     * são refeitos. Papel novo (o Pro troca de papel no mesmo gráfico) traz os desenhos dele.
     */
    function aposMontar() {
      objetos.clear(); previa = null;
      if ((host.t() || null) !== tCarregado) { cancelarRascunho(); limparRegua(); carregarDoPapel(); mostrarSelecao(); }
      prenderCamada();
      for (const dz of D.desenhos) desenharUm(dz);
    }
    function destruir() {
      vivo = false;
      for (const f of limpezas) f();
      if (campoTexto) { campoTexto.inp.remove(); campoTexto = null; }
      host.area.removeEventListener('dblclick', aoDuploClique, true);
      host.area.removeEventListener('pointerdown', aoApertarLapis, true); host.area.removeEventListener('pointermove', aoMoverLapis, true);
      host.area.removeEventListener('pointerup', aoSoltarLapis, true); host.area.removeEventListener('pointercancel', aoSoltarLapis, true);
      host.area.removeEventListener('pointerdown', aoApertar); host.area.removeEventListener('pointerup', aoSoltar);
      host.area.removeEventListener('pointerdown', aoApertarDesenho, true); host.area.removeEventListener('pointermove', aoMoverDesenho);
      host.area.removeEventListener('pointerup', aoSoltarDesenho, true); host.area.removeEventListener('pointercancel', aoSoltarDesenho, true);
      for (const tipo of SEGURAR) host.area.removeEventListener(tipo, segurarMotor, { capture: true });
      cancelAnimationFrame(quadroArrasto); arrasto = null;
      try { host.chart.unsubscribeClick(tratarClique); host.chart.unsubscribeDblClick(tratarClique); host.chart.unsubscribeCrosshairMove(aoMoverCruz); } catch { /* o gráfico já saiu */ }
      host.raiz.classList.remove('ga-arrastando', 'ga-sobre-ponta', 'ga-sobre-desenho', 'ga-desenhando', 'ga-medindo');
    }

    carregarDoPapel();
    if (D.ima) aplicarIma(); else marcarIma();
    escolherFerramenta('cursor');
    return { aposMontar, ocupado: () => !!(arrasto || D.rascunho), cancelar: cancelarRascunho, teclou, ferramenta: () => D.ferramenta, ima: () => D.ima, destruir };
  }

  /*
   * Opções (historico/derivados/<papel>.json, scripts/derivados.mjs): o vencimento com mais contratos em aberto e o em
   * aberto de cada strike. Vieram do modo Pro (research/pro-base.js) em 24/11/2026: o Pro e a página da ação usam estas.
   */
  const colunasDeOpcoes = (o) => Object.fromEntries((o?.colunas || []).map((k, i) => [k, i]));
  function emAbertoDoVenc(o, v) {
    const C = colunasDeOpcoes(o);
    let s = 0;
    for (const x of v.series) if (fin(x[C.emAberto])) s += x[C.emAberto];
    return s;
  }
  /** O vencimento com mais contratos em aberto (é onde está a posição do mercado). */
  function vencPrincipal(o) {
    let m = null; let mv = -1;
    for (const v of o?.venc || []) { const s = emAbertoDoVenc(o, v); if (s > mv) { mv = s; m = v; } }
    return m;
  }
  function porStrike(o, v) {
    const C = colunasDeOpcoes(o);
    const mapa = new Map();
    for (const x of v?.series || []) {
      const k = x[C.strike];
      if (!fin(k)) continue;
      const r = mapa.get(k) || { strike: k, C: 0, P: 0, c: null, p: null };
      const tipo = x[C.tipo];
      if (fin(x[C.emAberto])) r[tipo] += x[C.emAberto];
      if (tipo === 'C') r.c = x; else if (tipo === 'P') r.p = x;
      mapa.set(k, r);
    }
    return [...mapa.values()].sort((a, b) => a.strike - b.strike);
  }
  /** O perfil do gráfico (op.prisma.opcoes): { venc, linhas } do vencimento principal, ou null. */
  function perfilDeOpcoes(o) {
    const v = vencPrincipal(o);
    const linhas = v ? porStrike(o, v) : null;
    return v && linhas?.length ? { venc: v.d, linhas } : null;
  }

  /*
   * Perfil de opções no eixo de preço: os contratos em aberto de compra (call) e de venda (put) de cada strike, em barras
   * da direita para a esquerda, agrupados quando o strike fica apertado na tela. Primitiva da série principal, então anda
   * com a escala. Veio do gráfico do modo Pro (research/pro-base.js) em 24/11/2026, quando os dois viraram este.
   */
  class PerfilOpcoes {
    constructor(cores) { this.linhas = null; this.serie = null; this.pedir = null; this.cores = cores || {}; }
    attached({ series, requestUpdate }) { this.serie = series; this.pedir = requestUpdate; }
    detached() { this.serie = null; this.pedir = null; }
    definir(linhas) { this.linhas = linhas && linhas.length ? linhas : null; this.pedir?.(); }
    updateAllViews() {}
    paneViews() { return [{ zOrder: () => 'bottom', renderer: () => ({ draw: (alvo) => this.desenhar(alvo) }) }]; }
    desenhar(alvo) {
      const L = this.linhas; const s = this.serie;
      if (!L || !s) return;
      alvo.useMediaCoordinateSpace(({ context: ctx, mediaSize: tam }) => {
        const a = L[0].strike; const b = L[L.length - 1].strike;
        const ya = s.priceToCoordinate(a); const yb = s.priceToCoordinate(b);
        if (ya == null || yb == null || a === b) return;
        const pxPorReal = Math.abs(ya - yb) / (b - a);
        if (!(pxPorReal > 0)) return;
        const passos = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100];
        const faixa = passos.find((p) => p * pxPorReal >= 3.2) || 100;
        const grupos = new Map();
        for (const r of L) {
          const k = Math.round(r.strike / faixa) * faixa;
          const g = grupos.get(k) || { p: k, C: 0, P: 0 };
          g.C += r.C; g.P += r.P; grupos.set(k, g);
        }
        let maior = 0;
        for (const g of grupos.values()) {
          const y = s.priceToCoordinate(g.p);
          if (y == null || y < -20 || y > tam.height + 20) continue;
          maior = Math.max(maior, g.C, g.P);
        }
        if (!maior) return;
        const largura = Math.min(170, tam.width * 0.2);
        const alt = Math.max(1.5, Math.min(7, (faixa * pxPorReal) / 2 - 0.6));
        const direita = tam.width - 1;
        for (const g of grupos.values()) {
          const y = s.priceToCoordinate(g.p);
          if (y == null || y < -10 || y > tam.height + 10) continue;
          const wc = (g.C / maior) * largura; const wp = (g.P / maior) * largura;
          ctx.fillStyle = alfa(this.cores.call || '#3987e5', 0.5);
          if (wc > 0.5) ctx.fillRect(direita - wc, y - alt, wc, alt);
          ctx.fillStyle = alfa(this.cores.put || '#c98500', 0.5);
          if (wp > 0.5) ctx.fillRect(direita - wp, y, wp, alt);
        }
      });
    }
  }

  /*
   * Os indicadores de estrutura (grupo 'estrutura' dos TIPOS) são pintados numa primitiva da série principal, atrás ou à
   * frente das velas: andam com o zoom e a rolagem sem evento daqui. `pintar(ctx, w, h)` só lê o que o montarSeries já
   * calculou (o perfil de volume, o das velas à vista, com memória da última janela).
   */
  function camadaDeEstrutura({ atras, frente, eixo }) {
    const vista = (f, z) => ({ zOrder: () => z, renderer: () => ({ draw: (alvo) => alvo.useMediaCoordinateSpace(({ context: ctx, mediaSize: t }) => { ctx.save(); f(ctx, t.width, t.height); ctx.restore(); }) }) });
    const vistas = [atras && vista(atras, 'bottom'), frente && vista(frente, 'top')].filter(Boolean);
    return { updateAllViews() {}, paneViews: () => vistas, priceAxisViews: () => (eixo ? [eixo] : []) };
  }

  /**
   * Monta o gráfico dentro de `el`. op: { t, nome, carregar: async () => diário ({d,o,h,l,c,v,soFechamento}),
   * eventos: async () => [{ data, tipo: 'fr'|'res'|'cap'|'prov', titulo, link }] | null }. Opcionais, para a ação
   * lá fora de um BDR: sub (texto antes do período na legenda, "Nasdaq · US$") e pe(diário) (o texto do pé no lugar
   * do da B3, em HTML; o link do TradingView vem sempre depois).
   * Desde 24/11/2026 o gráfico do modo Pro também é este (pedido do dono: "faça o gráfico do PRO já ser o gráfico que é
   * utilizado no avançado da ação. Tem coisa que dá pra fazer em um que não dá pra fazer em outro"), e daí os opcionais:
   *   prisma: { alvo: { preco, rotulo, nome }, faixa52: { max, min }, opcoes: { linhas: [{ strike, C, P }], venc } }:
   *     as marcas do Prisma, cada uma ligável no painel de indicadores ("Do Prisma") só quando vem;
   *   prefs: a chave das escolhas no navegador (o Pro guarda as dele à parte) e indPadrao: o que abre ligado;
   *   semPe: sem o pé (janelas de tempo e fonte): o aviso do TradingView vai para um canto do gráfico e a nota
   *     da vela de hoje para a legenda, com o texto de notaDoDia(doDia) se a página der um;
   *   podeTeclar: () => boolean, para a página calar os atalhos (o Pro, editando o layout);
   *   controles({ novosDados, trocarTf, definirPrisma }): recebe as funções para trocar as velas (a vela do dia), o
   *     período e as marcas do Prisma por fora.
   * Devolve a função que desmonta (chamada ao sair da página ou ao desligar o botão).
   */
  function montar(el, op) {
    const LWC = raiz.LightweightCharts;
    const { createChart, CandlestickSeries, HistogramSeries, LineSeries, AreaSeries, createSeriesMarkers, CrosshairMode, LineStyle, PriceScaleMode, ColorType } = LWC;
    const chavePrefs = op.prefs || PREFS;
    const prefs = ler(chavePrefs, {});
    let PR = op.prisma || {};
    const flags0 = { volume: true, rsi: true, macd: false, mme9: true, mme21: false, mms50: false, mms200: true, bb: false, eventos: true, alvo: false, faixa52: false, opcoes: false, ...(op.indPadrao || {}), ...(prefs.ind || {}) };
    const estado = {
      t: op.t, tf: ['D', 'S', 'M', ...(op.intradiario ? Object.keys(INTRA) : [])].includes(prefs.tf) ? prefs.tf : 'D', log: !!prefs.log,
      // ind: só as caixas que não têm configuração (volume, eventos e as marcas do Prisma); o resto vai na lista.
      ind: { volume: !!flags0.volume, eventos: !!flags0.eventos, alvo: !!flags0.alvo, faixa52: !!flags0.faixa52, opcoes: !!flags0.opcoes },
      lista: listaDasEscolhas(prefs.lista, flags0), falta: {},
      // Comparações (até 3): { id, nome, cor }. id é IBOV, CDI, USD ou o código do papel.
      comp: Array.isArray(prefs.comp) ? prefs.comp.filter((x) => x && typeof x.id === 'string' && /^[A-Z0-9]{2,12}$/.test(x.id)).slice(0, 3) : [],
      diario: null, barras: [], indice: new Map(), calc: {}, eventos: [], eventosPorBarra: new Map(), panes: [],
      intra: {}, // velas de 5 min e de 1 h já baixadas: { barras, desde, fuso, aberta }
      // Legenda dos indicadores do preço recolhida (pedido do dono, 15/12/2026, o botão do TradingView). Sem escolha
      // gravada, aberta no computador e recolhida no celular, onde a linha das médias cobria as velas.
      legRecolhida: typeof prefs.legRecolhida === 'boolean' ? prefs.legRecolhida : null,
    };
    const soFechamentoNaTela = () => !ehIntra(estado.tf) && !!estado.diario?.soFechamento;
    // A chave da vela no evento do motor: a data no diário; o número na vela de 5 min e de 1 h.
    const chaveDoTempo = (t) => (typeof t === 'number' && ehIntra(estado.tf) ? t : iso(t));
    // Os desenhos, o ímã e os grupos da barra são da peça dos desenhos (criarDesenhos), que grava os dela no mesmo objeto.
    let desenhos = null;
    const gravarPrefs = () => gravar(chavePrefs, { ...ler(chavePrefs, {}), tf: estado.tf, log: estado.log, legRecolhida: estado.legRecolhida ?? undefined, ind: estado.ind, lista: estado.lista, comp: estado.comp });
    const htmlMarcas = () => {
      const h = [
        PR.alvo && `<label><input type="checkbox" data-ind="alvo"><i class="ga-sw" style="background:var(--tinta)"></i>${esc(PR.alvo.nome || 'Preço-alvo da equipe')}</label>`,
        PR.faixa52 && '<label><input type="checkbox" data-ind="faixa52"><i class="ga-sw" style="background:var(--tinta-3)"></i>Máxima e mínima de 52 semanas</label>',
        PR.opcoes && `<label><input type="checkbox" data-ind="opcoes"><i class="ga-sw" style="background:var(--call, #3987e5)"></i>Opções: em aberto por strike${PR.opcoes.venc ? ` (vencimento ${dataBr(PR.opcoes.venc)})` : ''}</label>`,
      ].filter(Boolean).join('');
      return h ? `<div class="ga-painel-tit">Da The Link Research</div>${h}` : '';
    };
    const telaCheia = !!(document.fullscreenEnabled && el.requestFullscreen);

    el.classList.add('ga');
    el.innerHTML = `
      <div class="ga-barra">
        <div class="seg" data-ga="periodos" role="group" aria-label="Período de cada vela">${[...(op.intradiario ? Object.keys(INTRA) : []), 'D', 'S', 'M'].map((k) => `<button type="button" data-tf="${k}" title="${ehIntra(k) ? INTRA[k].titulo : { D: 'Uma vela por pregão', S: 'Uma vela por semana', M: 'Uma vela por mês' }[k]}">${ehIntra(k) ? INTRA[k].nome : k}</button>`).join('')}</div>
        <div class="ga-menu ga-menu-ind">
          <button type="button" class="comp" data-ga="btn-ind" aria-haspopup="true" aria-expanded="false" title="Indicadores (/ com o mouse no gráfico)" aria-label="Indicadores">${svg('ind', 15)}<span class="ga-rot">Indicadores</span></button>
          <div class="ga-painel" data-ga="painel-ind" role="dialog" aria-label="Indicadores" hidden>
            <div class="ga-busca-ind"><input type="search" data-ga="busca-ind" placeholder="Buscar indicador (tecla /)" aria-label="Buscar indicador" autocomplete="off" spellcheck="false"></div>
            <div data-ga="lista-tipos"></div>
            <div data-ga="na-tela"></div>
            <div data-ga="caixas">
              <div class="ga-painel-tit">Outros</div>
              <label data-busca="volume negocios quantidade"><input type="checkbox" data-ind="volume"><i class="ga-sw" style="background:var(--alta-viva)"></i>Volume</label>
              <label data-busca="eventos fatos relevantes resultados capital proventos dividendos"><input type="checkbox" data-ind="eventos"><i class="ga-sw ga-sw-mk">F</i>Eventos: fatos, resultados, capital, proventos</label>
            </div>
            <div data-ga="marcas">${htmlMarcas()}</div>
          </div>
        </div>
        <div class="ga-menu ga-menu-cmp">
          <button type="button" class="comp" data-ga="btn-cmp" aria-haspopup="true" aria-expanded="false" aria-label="Comparar" title="Sobrepor outra série, em variação desde o começo do que está à vista">${svg('cmp', 15)}<span class="ga-rot">Comparar</span></button>
          <div class="ga-painel" data-ga="painel-cmp" role="dialog" aria-label="Comparar" hidden>
            <div class="ga-busca-ind"><input type="search" data-ga="busca-cmp" placeholder="Buscar papel para comparar" aria-label="Buscar papel para comparar" autocomplete="off" spellcheck="false"></div>
            <div data-ga="cmp-res"></div>
            <div data-ga="cmp-ativas"></div>
            <p class="ga-cmp-nota">Cada série sai do mesmo ponto que o papel, no começo do que está à vista, e o eixo passa a mostrar a variação em %. Vale no D, no S e no M.</p>
          </div>
        </div>
        <button type="button" class="comp" data-ga="btn-log" aria-pressed="false" title="Escala logarítmica: a mesma distância vale a mesma variação percentual">Log</button>
        <button type="button" class="comp" data-ga="btn-ajustar" title="${op.semPe ? 'Ajustar: mostrar o histórico inteiro" aria-label="Ajustar' : 'Mostrar o histórico inteiro'}">${op.semPe ? svg('ajustar', 16) : 'Ajustar'}</button>
        ${telaCheia ? `<button type="button" class="comp" data-ga="btn-tela" title="Tela cheia" aria-label="Tela cheia">${svg('tela', 15)}</button>` : ''}
      </div>
      <div class="ga-corpo">
        <div class="ga-ferr" role="toolbar" aria-label="Ferramentas de desenho"></div>
        <div class="ga-area">
          <div class="ga-grafico" data-ga="grafico"></div>
          <div class="ga-legendas" data-ga="legendas"></div>
          ${op.semPe ? `<span class="ga-credito">${AVISO_TV}</span>` : ''}
          <div class="ga-dica" data-ga="dica" hidden></div>
          <div class="ga-sel" data-ga="sel" hidden><b data-ga="sel-nome"></b><button type="button" data-ga="sel-apagar" title="Apagar este desenho (Delete)">${svg('lixo', 14)}Apagar</button></div>
          <div class="ga-eventos" data-ga="eventos" hidden></div>
          <div class="ga-cfg" data-ga="cfg" role="dialog" aria-label="Configurar indicador" hidden></div>
          <div class="ga-estado" data-ga="estado">Carregando as velas…</div>
          <div class="ga-aviso" data-ga="aviso" role="status" hidden></div>
        </div>
      </div>
      <div class="ga-pe"${op.semPe ? ' hidden' : ''}>
        <div class="seg" data-ga="faixas" role="group" aria-label="Janela de tempo">${FAIXAS.map(([k, r]) => `<button type="button" data-f="${k}">${r}</button>`).join('')}</div>
        <span class="ga-fonte" data-ga="fonte">${op.pe ? '' : 'Fechamento diário da B3, ajustado por desdobramento e grupamento. '}${AVISO_TV}</span>
      </div>`;
    const q = (k) => el.querySelector(`[data-ga="${k}"]`);
    const qq = (s) => [...el.querySelectorAll(s)];

    // -------------------------------------------------------------- cores do site (claro e escuro)
    let C = {};
    function lerCores() {
      const cs = getComputedStyle(document.documentElement);
      const v = (n, r) => cs.getPropertyValue(n).trim() || r;
      C = {
        fundo: v('--papel', '#ffffff'), texto: v('--tinta-3', '#656d83'), tinta: v('--tinta', '#0b0d12'), grade: v('--linha-2', '#eceef3'),
        borda: v('--linha', '#e0e3ea'), alta: v('--alta-viva', '#0e9f6e'), baixa: v('--baixa-viva', '#e5484d'), acento: v('--cobalto', '#2450f0'),
        ambar: v('--ambar', '#d98a1c'), bb: v('--tinta-4', '#9aa0b2'), rsi: v('--e1', '#7a5af0'), macd: v('--e2', '#2450f0'), sinal: v('--e5', '#e8a23a'),
        fonte: v('--f-ui', 'system-ui, sans-serif'), call: v('--call', '#3987e5'), put: v('--put', '#c98500'),
      };
      for (const [nome, reserva] of PALETA) C[nome] = v(nome, reserva);
      for (const [k, m] of Object.entries(MARCAS)) C[`mk-${k}`] = v(m.var, m.reserva);
    }
    lerCores();
    const opcoesDoGrafico = () => ({
      layout: {
        background: { type: ColorType.Solid, color: C.fundo }, textColor: C.texto, fontSize: 11, fontFamily: C.fonte, attributionLogo: false,
        panes: { separatorColor: C.borda, separatorHoverColor: alfa(C.acento, 0.25), enableResize: true },
      },
      grid: { vertLines: { color: C.grade }, horzLines: { color: C.grade } },
      crosshair: { mode: (desenhos ? desenhos.ima() : !!prefs.ima) ? CrosshairMode.MagnetOHLC : CrosshairMode.Normal },
      rightPriceScale: { borderColor: C.borda },
      timeScale: { borderColor: C.borda },
    });
    const chart = createChart(q('grafico'), {
      autoSize: true,
      ...opcoesDoGrafico(),
      localization: { locale: 'pt-BR', dateFormat: 'dd/MM/yyyy' },
      timeScale: { borderColor: C.borda, rightOffset: 6, barSpacing: 7, minBarSpacing: 0.05, lockVisibleTimeRangeOnResize: true },
    });

    let todas = [];
    const s = {};
    let marcadores = null;
    const adicionar = (def, opcoes, pane = 0) => { const serie = chart.addSeries(def, opcoes, pane); todas.push(serie); return serie; };
    const casas = () => (soFechamentoNaTela() && estado.diario.c.at(-1) >= 1000 ? 0 : 2);
    const formatoPreco = () => ({ type: 'custom', minMove: casas() ? 0.01 : 1, formatter: (p) => num(p, casas()) });
    const linhaSimples = (cor, extra = {}) => ({ color: cor, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: formatoPreco(), ...extra });
    const pontos = (valores) => { const out = []; for (let i = 0; i < valores.length; i++) if (valores[i] != null && fin(valores[i])) out.push({ time: estado.barras[i].time, value: valores[i] }); return out; };

    function aplicarEscala() {
      chart.panes().forEach((_, i) => chart.priceScale('right', i).applyOptions({ mode: i === 0 && estado.log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal }));
    }

    // -------------------------------------------------------------- indicadores de estrutura
    /* Só visual (regra do projeto: quem recomenda é a equipe): nada de alvo, seta de compra ou venda, nem sinal. */
    const segundaCorDe = (x) => (x.cor === '--e6' ? C['--e5'] : C['--e6']);
    // Na mesma linha da direita moram o perfil de opções e o de volume: com os dois, o de volume vai para a esquerda dele.
    const larguraOpcoes = (w) => (estado.ind.opcoes && PR.opcoes?.linhas?.length ? Math.min(170, w * 0.2) + 8 : 0);
    function perfilDaJanela(x) {
      const r = pedida || chart.timeScale().getVisibleLogicalRange();
      if (!r) return null;
      const i0 = Math.ceil(r.from); const i1 = Math.floor(r.to);
      const m = estado.calc[x.id];
      if (!m) return null;
      if (m.i0 !== i0 || m.i1 !== i1) { m.i0 = i0; m.i1 = i1; m.perfil = perfilDeVolume(estado.barras, i0, i1, x.p.n); }
      return m.perfil;
    }
    const rotulo = (ctx, txt, x, y, cor, alinhar = 'center') => {
      ctx.font = `600 10px ${C.fonte}`; ctx.textAlign = alinhar; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 3; ctx.strokeStyle = C.fundo; ctx.strokeText(txt, x, y);
      ctx.fillStyle = cor; ctx.fillText(txt, x, y);
    };
    /** Os n primeiros de cada lado (dir 1 e -1) na ordem dada. */
    const deCadaLado = (lista, n) => { const c = { 1: 0, '-1': 0 }; return lista.filter((z) => c[z.dir]++ < n); };
    function montarEstrutura(x) {
      const b = estado.barras; const ts = chart.timeScale(); const serie = s.principal;
      const X = (i) => ts.logicalToCoordinate(i); const Y = (p) => serie.priceToCoordinate(p);
      const corDe = (dir) => (dir > 0 ? C[x.cor] : segundaCorDe(x));
      const espaco = () => ts.options().barSpacing;
      const aVista = () => { const r = ts.getVisibleLogicalRange(); return r ? [r.from - 1, r.to + 1] : [0, b.length]; };
      const linha = (ctx, x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1, Math.round(y1) + 0.5); ctx.lineTo(x2, Math.round(y2) + 0.5); ctx.stroke(); };
      if (x.tipo === 'estr') {
        const sw = swings(b, x.p.n); const qs = quebrasDeEstrutura(b, sw);
        estado.calc[x.id] = { sw, qs };
        serie.attachPrimitive(camadaDeEstrutura({ frente: (ctx) => {
          const [de, ate] = aVista();
          for (const q of qs) {
            if (q.j < de || q.i > ate) continue;
            const x1 = X(q.i); const x2 = X(q.j); const y = Y(q.p);
            if (x1 == null || x2 == null || y == null || x2 - x1 < 4) continue;
            const cor = corDe(q.dir);
            ctx.strokeStyle = alfa(cor, 0.85); ctx.lineWidth = x.esp; ctx.setLineDash(q.tipo === 'CHoCH' ? [] : [4, 3]);
            linha(ctx, x1, y, x2, y);
            if (x2 - x1 >= 34) rotulo(ctx, q.tipo, (x1 + x2) / 2, y + (q.dir > 0 ? -8 : 8), cor);
          }
          ctx.setLineDash([]);
          const e = espaco();
          if (e < 1) return; // longe demais: as marcas virariam um borrão
          const r = Math.min(3, 1 + e / 4);
          for (const w of sw) {
            if (w.i < de || w.i > ate) continue;
            const px = X(w.i); const py = Y(w.p);
            if (px == null || py == null) continue;
            ctx.fillStyle = corDe(-w.dir); ctx.beginPath(); ctx.arc(px, py - w.dir * (r + 3), r, 0, Math.PI * 2); ctx.fill();
          }
        } }));
      } else if (x.tipo === 'liq') {
        const ult = b[b.length - 1]?.close ?? 0;
        const livres = liquidez(b, swings(b, x.p.n)).sort((m, n) => Math.abs(m.p - ult) - Math.abs(n.p - ult));
        const linhas = deCadaLado(livres, x.p.max);
        estado.calc[x.id] = { linhas };
        serie.attachPrimitive(camadaDeEstrutura({ atras: (ctx, w) => {
          ctx.setLineDash([2, 3]); ctx.lineWidth = x.esp;
          for (const z of linhas) {
            const x1 = X(z.i); const y = Y(z.p);
            if (x1 == null || y == null || x1 > w) continue;
            ctx.strokeStyle = alfa(corDe(-z.dir), 0.9); linha(ctx, Math.max(0, x1), y, w, y);
          }
        } }));
      } else if (x.tipo === 'ob' || x.tipo === 'fvg') {
        const todasZonas = x.tipo === 'ob' ? blocosDeOrdem(b, quebrasDeEstrutura(b, swings(b, x.p.n))) : lacunas(b);
        // As mais recentes de cada lado: em vinte anos de diário sobram dezenas de zonas velhas que o preço nunca revisitou.
        const zonas = deCadaLado(todasZonas.filter((z) => z.fim == null).sort((m, n) => n.i - m.i), x.p.max);
        estado.calc[x.id] = { zonas };
        const sigla = x.tipo === 'ob' ? 'OB' : 'FVG';
        const caixas = (w) => zonas.map((z) => { const x1 = X(z.i); const ya = Y(z.alto); const yb = Y(z.base); return x1 == null || ya == null || yb == null || x1 > w ? null : { z, x1: Math.max(-2, x1), ya, h: Math.max(1, yb - ya) }; }).filter(Boolean);
        serie.attachPrimitive(camadaDeEstrutura({
          atras: (ctx, w) => {
            for (const c of caixas(w)) {
              const cor = corDe(c.z.dir);
              ctx.fillStyle = alfa(cor, x.tipo === 'ob' ? 0.18 : 0.12); ctx.fillRect(c.x1, c.ya, w - c.x1, c.h);
              ctx.strokeStyle = alfa(cor, 0.55); ctx.lineWidth = 1; ctx.setLineDash(x.tipo === 'ob' ? [] : [3, 3]);
              linha(ctx, c.x1, c.ya, w, c.ya); linha(ctx, c.x1, c.ya + c.h, w, c.ya + c.h);
            }
          },
          frente: (ctx, w) => { for (const c of caixas(w)) if (c.h >= 9 && w - c.x1 > 40) rotulo(ctx, sigla, w - 6, c.ya + c.h / 2, corDe(c.z.dir), 'right'); },
        }));
      } else if (x.tipo === 'pvol') {
        estado.calc[x.id] = { i0: null, i1: null, perfil: null };
        const yPoc = () => { const pf = perfilDaJanela(x); return pf ? Y(pf.pocPreco) : null; };
        serie.attachPrimitive(camadaDeEstrutura({
          atras: (ctx, w) => {
            const pf = perfilDaJanela(x);
            if (!pf) return;
            const maior = pf.vol[pf.poc]; const dir = w - 1 - larguraOpcoes(w); const larg = Math.min(220, w * 0.22);
            for (let k = 0; k < pf.vol.length; k++) {
              if (!(pf.vol[k] > 0)) continue;
              const y1 = Y(pf.lo + (k + 1) * pf.passo); const y2 = Y(pf.lo + k * pf.passo);
              if (y1 == null || y2 == null) continue;
              const l = (pf.vol[k] / maior) * larg;
              ctx.fillStyle = alfa(C[x.cor], k === pf.poc ? 0.85 : 0.38);
              ctx.fillRect(dir - l, y1, l, Math.max(1, y2 - y1 - 1));
            }
            const y = yPoc();
            if (y != null) { ctx.strokeStyle = C[x.cor]; ctx.lineWidth = 1; ctx.setLineDash([5, 4]); linha(ctx, 0, y, w, y); }
          },
          eixo: { coordinate: () => yPoc() ?? -100, text: () => { const pf = perfilDaJanela(x); return pf ? num(pf.pocPreco, casas()) : ''; }, textColor: () => '#ffffff', backColor: () => C[x.cor], visible: () => yPoc() != null, tickVisible: () => true },
        }));
      } else if (x.tipo === 'batr') {
        const m = bandaAtr(b, x.p.n, x.p.k); estado.calc[x.id] = m;
        // A cor do ponto pinta o trecho até o seguinte: na virada ele fica transparente, para não ligar as duas bandas.
        adicionar(LineSeries, linhaSimples(C[x.cor], { lineWidth: x.esp })).setData(m.v.map((v, i) => (v == null ? null
          : { time: b[i].time, value: v, color: i + 1 < b.length && m.dir[i + 1] !== m.dir[i] ? 'rgba(0,0,0,0)' : corDe(m.dir[i]) })).filter(Boolean));
      }
    }
    /** O que a legenda diz de um indicador de estrutura na vela k (HTML). */
    function legendaEstrutura(x, k) {
      const cv = estado.calc[x.id]; const p = (v) => num(v, casas());
      if (!cv) return '';
      const lados = (sobe, desce) => `<span class="ga-item"><i class="ga-sw" style="background:${C[x.cor]}"></i>${sobe}</span><span class="ga-item"><i class="ga-sw" style="background:${segundaCorDe(x)}"></i>${desce}</span>`;
      // A última quebra, a mesma em toda vela: com a da vela sob a cruz o texto mudava de largura, e o × da linha andava
      // quando o mouse saía do gráfico para clicar nele.
      if (x.tipo === 'estr') { const u = cv.qs.at(-1); return u ? `<b>${u.tipo} ${p(u.p)}</b><span class="ga-mudo">${u.dir > 0 ? 'para cima' : 'para baixo'}, ${rotuloDeTempo(estado.barras[u.j].time)}</span>` : '<span class="ga-mudo">sem quebra</span>'; }
      if (x.tipo === 'liq') { const a = cv.linhas.filter((z) => z.dir > 0).length; const f = cv.linhas.length - a; return `<span class="ga-mudo">${a} ${a === 1 ? 'topo' : 'topos'} e ${f} ${f === 1 ? 'fundo' : 'fundos'} sem toque</span>`; }
      if (x.tipo === 'ob' || x.tipo === 'fvg') { const a = cv.zonas.filter((z) => z.dir > 0).length; return lados(`de alta <b>${a}</b>`, `de baixa <b>${cv.zonas.length - a}</b>`); }
      if (x.tipo === 'pvol') { const pf = perfilDaJanela(x); return pf ? `POC <b>${p(pf.pocPreco)}</b><span class="ga-mudo">nas velas à vista</span>` : '<span class="ga-mudo">sem volume nas velas à vista</span>'; }
      if (x.tipo === 'batr') return cv.v[k] == null ? '<b>—</b>' : `<b>${p(cv.v[k])}</b>`;
      return '';
    }

    // A janela pedida só vale no quadro seguinte. Se as séries forem refeitas antes disso (a vela do dia que chega logo
    // depois de o gráfico abrir, como no modo Pro), "manter a janela" leria a do motor, não a pedida: o diário abria
    // em uns 5 meses (a largura dividida pelo espaço padrão entre velas) em vez de um ano. Até valer, vale a pedida.
    let pedida = null; let quadroPedida = 0;
    function marcarPedida(r) {
      pedida = r;
      cancelAnimationFrame(quadroPedida);
      quadroPedida = requestAnimationFrame(() => { quadroPedida = requestAnimationFrame(() => { quadroPedida = 0; pedida = null; }); });
    }
    function pedirJanela(r) { chart.timeScale().setVisibleLogicalRange(r); marcarPedida(r); }

    function montarSeries({ manterJanela = false } = {}) {
      const janela = manterJanela ? (pedida || chart.timeScale().getVisibleLogicalRange()) : null;
      // O preço solto (arrastado na vertical) fica onde estava: tirar todas as séries esvazia a escala de preço, e a
      // série nova voltava ao automático (ligar um indicador, ou a vela do dia que chega no pregão).
      const precoSolto = manterJanela && s.principal && !autoNoPreco() ? s.principal.priceScale().getVisibleRange() : null;
      for (const serie of todas) { try { chart.removeSeries(serie); } catch { /* já saiu */ } }
      todas = []; for (const k of Object.keys(s)) delete s[k];
      marcadores = null;
      const b = estado.barras; const fech = b.map((x) => x.close); const soF = soFechamentoNaTela();
      chart.applyOptions({ timeScale: { timeVisible: ehIntra(estado.tf), secondsVisible: false } });
      estado.calc = {};
      if (soF) {
        s.principal = adicionar(AreaSeries, { lineColor: C.acento, lineWidth: 2, topColor: alfa(C.acento, 0.18), bottomColor: alfa(C.acento, 0.01), priceLineColor: C.acento, priceFormat: formatoPreco() });
        s.principal.setData(b.map((x) => ({ time: x.time, value: x.close })));
      } else {
        s.principal = adicionar(CandlestickSeries, { upColor: C.alta, downColor: C.baixa, borderVisible: false, wickUpColor: C.alta, wickDownColor: C.baixa, priceFormat: formatoPreco() });
        s.principal.setData(b.map((x) => ({ time: x.time, open: x.open, high: x.high, low: x.low, close: x.close })));
      }
      s.principal.priceScale().applyOptions({ scaleMargins: { top: 0.12, bottom: 0.08 } });
      const fonteDe = (x) => (x.fonte === 'h' ? b.map((y) => y.high) : x.fonte === 'l' ? b.map((y) => y.low) : fech);
      const corDe = (x) => C[x.cor] || x.cor;
      // estado.falta[id]: o indicador está na lista e não pôde ser desenhado (VWAP no diário, OBV sem volume); a legenda diz.
      estado.falta = {};
      for (const x of estado.lista) {
        if (TIPOS[x.tipo].lugar !== 'preco') continue;
        if (TIPOS[x.tipo].grupo === 'estrutura') {
          if (soF) estado.falta[x.id] = 'pede máxima e mínima, e este papel só tem o fechamento';
          else if (x.tipo === 'pvol' && !b.some((y) => y.v > 0)) estado.falta[x.id] = 'sem volume nestas velas';
          else montarEstrutura(x);
          continue;
        }
        const cor = corDe(x); const lw = x.esp;
        if (x.tipo === 'mme' || x.tipo === 'mms') {
          const v = x.tipo === 'mme' ? ema(fonteDe(x), x.p.n) : sma(fonteDe(x), x.p.n);
          estado.calc[x.id] = v;
          adicionar(LineSeries, linhaSimples(cor, { lineWidth: lw })).setData(pontos(v));
        } else if (x.tipo === 'bb') {
          const bb = bollinger(fonteDe(x), x.p.n, x.p.k); estado.calc[x.id] = bb;
          adicionar(LineSeries, linhaSimples(cor, { lineWidth: lw })).setData(pontos(bb.sup));
          adicionar(LineSeries, linhaSimples(cor, { lineWidth: lw, lineStyle: LineStyle.Dashed })).setData(pontos(bb.m));
          adicionar(LineSeries, linhaSimples(cor, { lineWidth: lw })).setData(pontos(bb.inf));
        } else if (x.tipo === 'vwap') {
          if (!ehIntra(estado.tf)) { estado.falta[x.id] = 'só no 5min e 1h'; continue; }
          if (!b.some((y) => fin(y.v) && y.v > 0)) { estado.falta[x.id] = 'sem volume nestas velas'; continue; }
          const v = vwap(b, diaDoTempo); estado.calc[x.id] = v;
          // Uma linha por pregão: o motor ligaria o fim de um dia ao começo do seguinte, e o VWAP zera ali. O trecho
          // entre os dois dias fica transparente (a cor do ponto que o motor usa para o segmento até o próximo).
          const dados = b.map((y, i) => {
            const fimDoDia = i + 1 < b.length && diaDoTempo(b[i + 1].time) !== diaDoTempo(y.time);
            return fimDoDia ? { time: y.time, value: v[i], color: 'rgba(0,0,0,0)' } : { time: y.time, value: v[i] };
          });
          adicionar(LineSeries, linhaSimples(cor, { lineWidth: lw })).setData(dados);
        }
      }
      // As marcas do Prisma (op.prisma): o alvo da equipe (a escala abre para caber nele), a máxima e a mínima de 52
      // semanas e o perfil de opções, que anda com a escala de preço. Vão com a série principal, que é refeita aqui.
      if (estado.ind.alvo && fin(PR.alvo?.preco)) {
        const alvo = PR.alvo.preco;
        s.principal.applyOptions({ autoscaleInfoProvider: (orig) => { const r = orig(); return r && r.priceRange ? { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, alvo), maxValue: Math.max(r.priceRange.maxValue, alvo) } } : r; } });
        s.principal.createPriceLine({ price: alvo, color: C.tinta, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: PR.alvo.rotulo || 'Alvo' });
      }
      if (estado.ind.faixa52 && fin(PR.faixa52?.max) && fin(PR.faixa52?.min)) {
        s.principal.createPriceLine({ price: PR.faixa52.max, color: C.texto, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: 'Máx. 52 sem.' });
        s.principal.createPriceLine({ price: PR.faixa52.min, color: C.texto, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: 'Mín. 52 sem.' });
      }
      if (estado.ind.opcoes && PR.opcoes?.linhas?.length) {
        const perfil = new PerfilOpcoes({ call: C.call, put: C.put });
        s.principal.attachPrimitive(perfil);
        perfil.definir(PR.opcoes.linhas);
      }
      let pane = 0;
      const panes = [{ id: 'preco', fator: 5 }];
      if (estado.ind.volume && !soF && b.some((x) => fin(x.v))) {
        pane++;
        s.volume = adicionar(HistogramSeries, { priceFormat: { type: 'custom', minMove: 1, formatter: compacto }, priceLineVisible: false, lastValueVisible: false }, pane);
        s.volume.setData(b.map((x) => (fin(x.v) ? { time: x.time, value: x.v, color: x.close >= x.open ? alfa(C.alta, 0.5) : alfa(C.baixa, 0.5) } : { time: x.time })));
        panes.push({ id: 'volume', fator: 1.1 });
      }
      // Os de painel próprio, na ordem da lista. A segunda linha (sinal do MACD, %D do Estocástico) é âmbar, ou
      // coral quando a primeira já é âmbar.
      const segunda = (x) => (x.cor === '--e5' ? C['--e6'] : C['--e5']);
      const niveis = (serie, x) => {
        for (const [nivel, estilo] of [[x.p.sup, LineStyle.Dashed], [50, LineStyle.Dotted], [x.p.inf, LineStyle.Dashed]]) serie.createPriceLine({ price: nivel, color: alfa(C.texto, 0.6), lineWidth: 1, lineStyle: estilo, axisLabelVisible: false, title: '' });
      };
      const de0a100 = { priceFormat: { type: 'custom', minMove: 0.01, formatter: (v) => nf(0).format(v) }, autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) };
      const linhaPainel = (cor, x, extra = {}) => ({ color: cor, lineWidth: x.esp, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...extra });
      const temVolume = !soF && b.some((y) => fin(y.v));
      for (const x of estado.lista) {
        if (TIPOS[x.tipo].lugar !== 'painel') continue;
        if (x.tipo === 'obv' && !temVolume) { estado.falta[x.id] = 'sem volume nestas velas'; continue; }
        if ((x.tipo === 'esto' || x.tipo === 'atr' || x.tipo === 'regime') && soF) { estado.falta[x.id] = 'pede máxima e mínima, e este papel só tem o fechamento'; continue; }
        pane++;
        const cor = corDe(x);
        if (x.tipo === 'ifr') {
          const v = rsi(fonteDe(x), x.p.n); estado.calc[x.id] = v;
          const serie = adicionar(LineSeries, { ...linhaPainel(cor, x, { lastValueVisible: true, crosshairMarkerVisible: true }), ...de0a100 }, pane);
          serie.setData(pontos(v)); niveis(serie, x);
        } else if (x.tipo === 'esto') {
          const m = estocastico(b.map((y) => y.high), b.map((y) => y.low), fech, x.p.k, x.p.suav, x.p.d); estado.calc[x.id] = m;
          const sk = adicionar(LineSeries, { ...linhaPainel(cor, x, { lastValueVisible: true }), ...de0a100 }, pane); sk.setData(pontos(m.k)); niveis(sk, x);
          adicionar(LineSeries, { ...linhaPainel(segunda(x), x), ...de0a100 }, pane).setData(pontos(m.d));
        } else if (x.tipo === 'macd') {
          const m = macd(fonteDe(x), x.p.a, x.p.b, x.p.s); estado.calc[x.id] = m;
          const fmt = { type: 'custom', minMove: 0.0001, formatter: (v) => num(v, 2) };
          adicionar(HistogramSeries, { priceFormat: fmt, priceLineVisible: false, lastValueVisible: false }, pane)
            .setData(m.hist.map((v, i) => (v == null ? null : { time: b[i].time, value: v, color: v >= 0 ? alfa(C.alta, 0.5) : alfa(C.baixa, 0.5) })).filter(Boolean));
          adicionar(LineSeries, linhaPainel(cor, x, { priceFormat: fmt }), pane).setData(pontos(m.linha));
          adicionar(LineSeries, linhaPainel(segunda(x), x, { priceFormat: fmt }), pane).setData(pontos(m.sinal));
        } else if (x.tipo === 'atr') {
          const v = atr(b.map((y) => y.high), b.map((y) => y.low), fech, x.p.n); estado.calc[x.id] = v;
          adicionar(LineSeries, linhaPainel(cor, x, { lastValueVisible: true, crosshairMarkerVisible: true, priceFormat: formatoPreco() }), pane).setData(pontos(v));
        } else if (x.tipo === 'regime') {
          const hs = b.map((y) => y.high); const ls = b.map((y) => y.low);
          const va = adx(hs, ls, fech, x.p.n); const vc = choppiness(hs, ls, fech, x.p.n);
          const r = va.map((v, i) => (fin(v) ? regime(v, vc[i], x.p.corte) : null));
          estado.calc[x.id] = { adx: va, r };
          // A altura da barra é o ADX e a cor, o regime da vela.
          adicionar(HistogramSeries, { priceFormat: { type: 'custom', minMove: 0.1, formatter: (v) => nf(0).format(v) }, priceLineVisible: false, lastValueVisible: false }, pane)
            .setData(va.map((v, i) => (fin(v) ? { time: b[i].time, value: v, color: alfa(C[REGIMES[r[i]][1]] || C.texto, 0.75) } : { time: b[i].time })));
        } else if (x.tipo === 'obv') {
          const v = obv(fech, b.map((y) => y.v)); estado.calc[x.id] = v;
          adicionar(LineSeries, linhaPainel(cor, x, { lastValueVisible: true, crosshairMarkerVisible: true, priceFormat: { type: 'custom', minMove: 1, formatter: compacto } }), pane).setData(pontos(v));
        }
        panes.push({ id: x.id, fator: 1.3 });
      }
      const ps = chart.panes();
      panes.forEach((p, i) => ps[i]?.setStretchFactor(p.fator));
      estado.panes = panes.map((p) => p.id);
      aplicarEscala();
      if (precoSolto) restaurarPreco(precoSolto);
      estado.eventosPorBarra = new Map();
      for (const e of estado.eventos) {
        const t = velaDoEvento(e.data);
        if (!t) continue;
        if (!estado.eventosPorBarra.has(t)) estado.eventosPorBarra.set(t, []);
        estado.eventosPorBarra.get(t).push(e);
      }
      montarComparacoes();
      if (estado.ind.eventos && estado.eventos.length) marcadores = createSeriesMarkers(s.principal, []);
      desenhos.aposMontar(); // a camada dos desenhos vai com a série principal nova, e os desenhos são refeitos
      // No celular um ano de pregões em 200 px de gráfico vira borrão: o diário abre em 6 meses. Largura zero é painel
      // ainda sem layout (o modo Pro monta o gráfico antes de arrumar as colunas), não celular.
      const padrao = () => (estado.tf === 'D' && el.clientWidth > 0 && el.clientWidth < 500 ? '6M' : JANELA_PADRAO[estado.tf]);
      const aplicarJanela = () => { if (janela) pedirJanela(janela); else if (ehIntra(estado.tf)) aplicarSessoes(INTRA[estado.tf].sessoes); else aplicarFaixa(padrao()); };
      aplicarJanela();
      atualizarMarcadores();
      atualizarLegendas(null);
      requestAnimationFrame(() => requestAnimationFrame(() => { if (!vivo) return; aplicarJanela(); atualizarMarcadores(); atualizarLegendas(null); }));
      q('eventos').hidden = true;
    }

    // -------------------------------------------------------------- datas e velas
    function indiceAte(d) { const b = estado.barras; let lo = 0; let hi = b.length - 1; let r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (b[m].time <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
    function indiceDesde(d) { const b = estado.barras; let lo = 0; let hi = b.length - 1; let r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (b[m].time >= d) { r = m; hi = m - 1; } else lo = m + 1; } return r; }
    /** A vela onde cai um dia: no diário a do pregão (ou o seguinte, sem pregão no dia); na semana e no mês, a que contém o dia. */
    function velaDoDia(d) {
      if (!estado.barras.length) return null;
      if (estado.tf === 'D') { const i = indiceDesde(d); return i >= 0 ? estado.barras[i].time : null; }
      const i = indiceAte(d); return i >= 0 ? estado.barras[i].time : null;
    }
    /** A vela de um evento (data): a do dia no diário; na de 5 min e de 1 h, a primeira vela do dia (ou do pregão seguinte). */
    function velaDoEvento(d) {
      if (!ehIntra(estado.tf)) return velaDoDia(d);
      const b = estado.barras;
      if (!b.length || !d || d < diaDoTempo(b[0].time)) return null; // antes da primeira vela baixada: fica de fora
      const i = indiceDesde(Date.parse(`${d}T00:00:00Z`) / 1000);
      return i >= 0 ? b[i].time : null;
    }
    /** A janela das velas de 5 min e de 1 h: os últimos n pregões. */
    function aplicarSessoes(n) {
      const b = estado.barras;
      if (!b.length) return;
      ligarAuto(true);
      let i0 = b.length - 1; let pregoes = 0; let dia = diaDoTempo(b[i0].time);
      for (let i = b.length - 1; i >= 0; i--) {
        const d = diaDoTempo(b[i].time);
        if (d !== dia) { pregoes++; dia = d; if (pregoes >= n) break; }
        i0 = i;
      }
      pedirJanela({ from: i0 - 0.5, to: b.length - 1 + 5 });
    }
    function aplicarFaixa(f) {
      const b = estado.barras;
      if (!b.length) return;
      ligarAuto(true); // a janela nova encaixa as velas na altura, mesmo depois de um arrasto para cima ou para baixo
      qq('[data-ga="faixas"] button').forEach((bt) => bt.classList.toggle('on', bt.dataset.f === f));
      if (f === 'Tudo') { chart.timeScale().fitContent(); marcarPedida({ from: -0.5, to: b.length - 0.5 }); return; }
      const fim = diaDoTempo(b[b.length - 1].time);
      const menos = (meses) => { const d = new Date(`${fim}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - meses); return d.toISOString().slice(0, 10); };
      const ini = f === '1M' ? menos(1) : f === '3M' ? menos(3) : f === '6M' ? menos(6) : f === 'Ano' ? `${fim.slice(0, 4)}-01-01` : f === '1A' ? menos(12) : menos(60);
      const i0 = Math.max(0, indiceDesde(typeof b[0].time === 'number' ? Date.parse(`${ini}T00:00:00Z`) / 1000 : ini));
      pedirJanela({ from: i0 - 0.5, to: b.length - 1 + 5 });
    }

    // -------------------------------------------------------------- marcas de evento
    /** Até um ano à vista, todas; até três, sem os fatos relevantes; acima, só os eventos de capital. */
    function atualizarMarcadores() {
      if (!marcadores) return;
      const r = chart.timeScale().getVisibleLogicalRange(); const b = estado.barras;
      if (!r || !b.length) return;
      const d0 = b[Math.max(0, Math.floor(r.from))].time; const d1 = b[Math.min(b.length - 1, Math.ceil(r.to))].time;
      const dias = typeof d0 === 'number' ? (d1 - d0) / 86400 : (Date.parse(d1) - Date.parse(d0)) / 864e5;
      const tipos = dias <= 400 ? ['fr', 'res', 'cap', 'prov'] : dias <= 1150 ? ['res', 'cap', 'prov'] : ['cap'];
      const ms = [];
      for (const [t, lista] of estado.eventosPorBarra) {
        if (t < d0 || t > d1) continue;
        for (const tipo of ['cap', 'res', 'prov', 'fr']) if (tipos.includes(tipo) && lista.some((e) => e.tipo === tipo)) ms.push({ time: t, position: 'belowBar', shape: 'circle', color: C[`mk-${tipo}`], text: MARCAS[tipo].letra, size: 1 });
      }
      ms.sort((a, x) => (a.time < x.time ? -1 : a.time > x.time ? 1 : 0));
      marcadores.setMarkers(ms);
      estado.tiposNaTela = tipos;
    }
    let espera = null;
    const aoMudarJanela = () => { clearTimeout(espera); espera = setTimeout(() => { atualizarMarcadores(); if (vivo && estado.lista.some((x) => x.tipo === 'pvol')) atualizarLegendas(null); }, 120); };
    chart.timeScale().subscribeVisibleLogicalRangeChange(aoMudarJanela);
    /** Os tipos de evento que têm marca desenhada nesta vela (a régua do zoom tira os fatos relevantes de longe). */
    function tiposNaVela(t) {
      const lista = estado.eventosPorBarra.get(t);
      if (!lista) return [];
      const naTela = estado.tiposNaTela || [];
      return [...new Set(lista.map((e) => e.tipo))].filter((x) => naTela.includes(x));
    }
    /**
     * A vela da marca de evento sob o ponto (clique, toque ou mouse parado), ou null. A caixa abre só no clique
     * na marca: passar o mouse por cima não abre nada. A conta repete a da biblioteca para marca embaixo da
     * vela: círculo de f px (o espaço entre velas, de 12 a 30), margem m e a letra embaixo, uma marca por tipo
     * empilhada a partir da mínima. FOLGA cobre o dedo no celular.
     */
    function marcaNoPonto(param) {
      if (!marcadores || !estado.ind.eventos || !param.point || (param.paneIndex ?? 0) !== 0 || !s.principal) return null;
      const ts = chart.timeScale();
      const f = Math.min(Math.max(ts.options().barSpacing || 0, 12), 30);
      const m = Math.max(f * 0.1, 3);
      const passo = f + m + 1.2 * 11; // a letra da marca usa a fonte do gráfico (11 px)
      const FOLGA = 6;
      const { x: px, y: py } = param.point;
      const l0 = ts.coordinateToLogical(px - f / 2 - FOLGA); const l1 = ts.coordinateToLogical(px + f / 2 + FOLGA);
      if (l0 == null || l1 == null) return null;
      let achou = null; let menor = Infinity;
      for (let i = Math.max(0, Math.ceil(l0)); i <= Math.min(estado.barras.length - 1, Math.floor(l1)); i++) {
        const b = estado.barras[i];
        const n = tiposNaVela(b.time).length;
        if (!n) continue;
        const xv = ts.logicalToCoordinate(i); const yv = s.principal.priceToCoordinate(b.low);
        if (xv == null || yv == null) continue;
        const dx = Math.abs(px - xv); const dy = py - yv;
        if (dx > f / 2 + FOLGA || dy < m - FOLGA || dy > m + n * passo + FOLGA) continue;
        if (dx < menor) { menor = dx; achou = b.time; }
      }
      return achou;
    }
    function fecharEventos() { q('eventos').hidden = true; }
    function abrirEventos(t) {
      const caixa = q('eventos');
      const tipos = tiposNaVela(t);
      const lista = (estado.eventosPorBarra.get(t) || []).filter((e) => tipos.includes(e.tipo));
      if (!lista.length) { fecharEventos(); return; }
      const periodo = ehIntra(estado.tf) ? `em ${dataBr(diaDoTempo(t))}` : estado.tf === 'D' ? `em ${dataBr(t)}` : estado.tf === 'S' ? `na semana de ${dataBr(t)}` : `em ${t.slice(5, 7)}/${t.slice(0, 4)}`;
      caixa.innerHTML = `<div class="ga-eventos-cab"><span>${lista.length === 1 ? 'Evento' : `${lista.length} eventos`} ${periodo}</span><button type="button" aria-label="Fechar" data-fechar>×</button></div>
        <ul>${lista.map((e) => `<li><i class="mk" style="background:${C[`mk-${e.tipo}`]};color:${MARCAS[e.tipo].escura ? '#0b0d12' : '#fff'}">${MARCAS[e.tipo].letra}</i><span class="ga-mudo">${dataBr(e.data)}</span><span>${esc(e.titulo)}</span>${e.link ? `<a href="${esc(e.link)}" target="_blank" rel="noopener noreferrer">documento</a>` : ''}</li>`).join('')}</ul>`;
      caixa.style.top = `${Math.max(60, (chart.panes()[0]?.getHeight() || 0) - 8)}px`;
      caixa.hidden = false;
    }

    // -------------------------------------------------------------- legendas
    let ultimaCruz = null; // a vela sob a cruz, para o botão da legenda redesenhar sem trocar o que ela mostra
    const legRecolhida = () => estado.legRecolhida ?? (el.clientWidth > 0 && el.clientWidth < 600);
    // As linhas dos indicadores do painel de preço, com o botão que as recolhe ("⌄ 3" recolhido, como no TradingView).
    function linhaDasMedias(medias) {
      if (!medias.length) return '';
      const rec = legRecolhida();
      const rot = rec ? 'Mostrar legenda dos indicadores' : 'Ocultar legenda dos indicadores';
      const bt = `<button type="button" class="ga-leg-bt${rec ? ' ga-leg-rec' : ''}" data-leg aria-expanded="${!rec}" title="${rot}" aria-label="${rot}">${svg('abaixo', 14)}${rec ? `<span>${medias.length}</span>` : ''}</button>`;
      return rec ? `<div class="ga-linha">${bt}</div>` : `<div class="ga-linha ga-medias">${medias.join('')}</div><div class="ga-linha">${bt}</div>`;
    }
    function atualizarLegendas(i) {
      const b = estado.barras;
      if (!b.length) return;
      const k = i == null || i < 0 || i >= b.length ? b.length - 1 : i;
      const x = b[k]; const ant = k > 0 ? b[k - 1].close : null;
      const vAbs = ant != null ? x.close - ant : null; const vPct = ant ? (x.close / ant - 1) * 100 : null;
      const cls = vAbs > 0 ? 'ga-alta' : vAbs < 0 ? 'ga-baixa' : 'ga-mudo';
      const seta = vAbs > 0 ? '▲' : vAbs < 0 ? '▼' : '';
      const p = (y) => num(y, casas());
      const valor = (arr) => (arr && arr[k] != null ? p(arr[k]) : '—');
      const item = (cor, nome, val) => `<span class="ga-item"><i class="ga-sw" style="background:${cor}"></i>${nome} <b>${val}</b></span>`;
      const ohlc = soFechamentoNaTela() ? `<span>Fch <b>${p(x.close)}</b></span>` : `<span>Abr <b>${p(x.open)}</b></span><span>Máx <b>${p(x.high)}</b></span><span>Mín <b>${p(x.low)}</b></span><span>Fch <b>${p(x.close)}</b></span>`;
      // Cada indicador com o nome em botão (abre a configuração) e o × (tira do gráfico), como no TradingView. A
      // legenda não recebe o mouse; só os botões recebem.
      const tirar = (id, nome) => `<button type="button" class="ga-tirar" data-tirar="${esc(id)}" title="Tirar ${esc(nome)} do gráfico" aria-label="Tirar ${esc(nome)} do gráfico">${svg('fechar', 12)}</button>`;
      const nomeBt = (x) => `<button type="button" class="ga-nome" data-cfg="${esc(x.id)}" title="Configurar ${esc(TIPOS[x.tipo].nome)}">${esc(rotuloDaInstancia(x))}</button>`;
      const itemInd = (x, val, cor = C[x.cor]) => `<span class="ga-item"><i class="ga-sw" style="background:${cor}"></i>${nomeBt(x)} ${val}${tirar(x.id, rotuloDaInstancia(x))}</span>`;
      const medias = [];
      for (const x of estado.lista) {
        const cv = estado.calc[x.id];
        if (estado.falta[x.id]) { medias.push(itemInd(x, `<span class="ga-mudo">${esc(estado.falta[x.id])}</span>`)); continue; }
        if (TIPOS[x.tipo].lugar !== 'preco') continue;
        if (TIPOS[x.tipo].grupo === 'estrutura') medias.push(itemInd(x, legendaEstrutura(x, k), x.tipo === 'batr' && estado.calc[x.id]?.dir[k] < 0 ? segundaCorDe(x) : C[x.cor]));
        else if (x.tipo === 'bb') medias.push(itemInd(x, `<b>${valor(cv?.inf)} · ${valor(cv?.sup)}</b>`));
        else medias.push(itemInd(x, `<b>${valor(cv)}</b>`));
      }
      // Sem a cruz sobre o gráfico, duas notas que vieram da legenda do modo Pro: o strike com mais contratos em aberto
      // de cada lado do perfil de opções, e de onde vem a vela de hoje quando a página não mostra o pé.
      const solto = i == null;
      const L = solto && estado.ind.opcoes ? PR.opcoes?.linhas : null;
      let notaOpcoes = '';
      if (L?.length) {
        let mc = L[0]; let mp = L[0];
        for (const r of L) { if (r.C > mc.C) mc = r; if (r.P > mp.P) mp = r; }
        notaOpcoes = `<div class="ga-linha ga-nota"><span class="ga-item"><i class="ga-sw" style="background:${C.call}"></i>Compra (call)${mc.C ? ` · mais em aberto no strike <b>${p(mc.strike)}</b>` : ''}</span><span class="ga-item"><i class="ga-sw" style="background:${C.put}"></i>Venda (put)${mp.P ? ` · <b>${p(mp.strike)}</b>` : ''}</span><span class="ga-mudo">${PR.opcoes.venc ? `vencimento ${dataBr(PR.opcoes.venc)}, ` : ''}junto da escala</span></div>`;
      }
      const h = solto && op.semPe && !ehIntra(estado.tf) ? estado.diario.doDia : null;
      const notaDia = h ? `<div class="ga-linha ga-nota ga-mudo">${esc(op.notaDoDia ? op.notaDoDia(h) : `A vela de ${dataBr(h.d)} é da cotação do dia na B3, sem o volume, até o arquivo da noite`)}</div>`
        : solto && op.semPe && ehIntra(estado.tf) ? `<div class="ga-linha ga-nota ga-mudo">${esc(textoIntra())}</div>` : '';
      const blocos = [{
        pane: 'preco',
        html: `<div class="ga-linha ga-cab"><b>${esc(op.t)}</b><span class="ga-mudo">${op.sub ? `${esc(op.sub)} · ` : ''}${NOME_TF[estado.tf]} · ${rotuloDeTempo(x.time)}${soFechamentoNaTela() ? ' · só fechamento' : ''}</span></div>
          <div class="ga-linha">${ohlc}<span class="${cls}">${seta} ${vAbs != null ? `${sinal(vAbs)}${p(Math.abs(vAbs))} (${pct(vPct)})` : ''}</span></div>
          ${linhaDasMedias(medias)}${legendaCmp(k)}${notaOpcoes}${notaDia}`,
      }];
      // O indicador de painel próprio sai dali mesmo, como no TradingView (pedido do dono, 24/11/2026: "dê a opção de
      // remover o volume, no próprio indicador e não apenas lá em cima"): é o mesmo que desmarcar em Indicadores.
      if (s.volume) blocos.push({ pane: 'volume', html: `<div class="ga-linha"><span class="ga-item">Volume <b>${compacto(x.v)}</b></span>${tirar('volume', 'o volume')}</div>` });
      const um = (v, c = 1) => (v != null && fin(v) ? num(v, c) : '—');
      const segundaCor = (y) => (y.cor === '--e5' ? C['--e6'] : C['--e5']);
      for (const y of estado.lista) {
        if (TIPOS[y.tipo].lugar !== 'painel' || estado.falta[y.id] || !estado.panes.includes(y.id)) continue;
        const cv = estado.calc[y.id];
        let html = '';
        if (y.tipo === 'ifr') html = `${itemInd(y, `<b>${um(cv?.[k])}</b>`)}<span class="ga-mudo">níveis ${nf(0).format(y.p.inf)} e ${nf(0).format(y.p.sup)}</span>`;
        else if (y.tipo === 'esto') html = `${itemInd(y, `%K <b>${um(cv?.k[k])}</b>`)}${item(segundaCor(y), '%D', um(cv?.d[k]))}<span class="ga-mudo">níveis ${nf(0).format(y.p.inf)} e ${nf(0).format(y.p.sup)}</span>`;
        else if (y.tipo === 'macd') html = `${itemInd(y, `<b>${um(cv?.linha[k], 2)}</b>`)}${item(segundaCor(y), 'sinal', um(cv?.sinal[k], 2))}<span class="ga-item">hist <b>${um(cv?.hist[k], 2)}</b></span>`;
        else if (y.tipo === 'atr') html = itemInd(y, `<b>${valor(cv)}</b>`);
        else if (y.tipo === 'regime') { const R = REGIMES[cv?.r?.[k]]; html = `${itemInd(y, `<b>${R ? R[0] : '—'}</b>`)}<span class="ga-mudo">ADX ${um(cv?.adx?.[k])}</span>`; }
        else if (y.tipo === 'obv') html = itemInd(y, `<b>${cv?.[k] != null ? compacto(cv[k]) : '—'}</b>`);
        blocos.push({ pane: y.id, html: `<div class="ga-linha">${html}</div>` });
      }
      const topos = []; let acc = 0;
      chart.panes().forEach((pn) => { topos.push(acc); acc += pn.getHeight() + 1; });
      q('legendas').innerHTML = blocos.map((bl) => `<div class="ga-lg" style="top:${(topos[estado.panes.indexOf(bl.pane)] ?? 0) + 6}px">${bl.html}</div>`).join('');
    }

    // -------------------------------------------------------------- desenhos (a peça de cima, criarDesenhos)
    const areaGrafico = q('grafico');
    let pendentes = null; // velas que chegaram com um desenho em curso ou um arrasto: entram quando eles acabam
    let prismaPendente = false; // o mesmo para as marcas do Prisma (definirPrisma)
    let intraPendente = null; // e para as velas de 5 min e de 1 h que o relógio trouxe
    desenhos = criarDesenhos({
      raiz: el, area: areaGrafico, barra: el.querySelector('.ga-ferr'), sobre: el.querySelector('.ga-area'), chart,
      principal: () => s.principal, barras: () => estado.barras, indice: () => estado.indice, diario: () => estado.diario, tf: () => estado.tf,
      casas, formatoPreco, cores: () => C, adicionar,
      // Os desenhos das velas de 5 min e de 1 h ficam à parte dos do diário (o tempo deles é outro: a hora da bolsa).
      t: () => (ehIntra(estado.tf) ? `${op.t}@intradiario` : op.t), nome: () => op.t,
      chave: chaveDoTempo, soFechamento: soFechamentoNaTela,
      remover: (serie) => { try { chart.removeSeries(serie); } catch { /* já saiu */ } todas = todas.filter((x) => x !== serie); },
      marcaNoPonto, abrirEventos, fecharEventos, aoLiberar: () => aplicarPendentes(), atalhosComAlt: !!op.atalhosComAlt,
    });

    // A página pode trocar as velas com o gráfico aberto (a vela do dia muda de 5 em 5 minutos no pregão): o desenho
    // em curso e o arrasto esperam, e a janela fica onde estava.
    function trocarDados(diario) {
      if (!vivo || !diario?.d?.length || !estado.diario) return;
      if (ehIntra(estado.tf)) { estado.diario = diario; return; } // na tela, as de 5 min ou 1 h: elas têm relógio próprio
      if (desenhos.ocupado()) { pendentes = diario; return; }
      pendentes = null; prismaPendente = false;
      estado.diario = diario; recalcular(); montarSeries({ manterJanela: true }); escreverPe();
    }
    // Chamada também durante a criação da peça dos desenhos (`desenhos` ainda nulo): sem nada pendente, não a toca.
    function aplicarPendentes() {
      if (!(pendentes || prismaPendente || intraPendente) || !desenhos || desenhos.ocupado()) return;
      if (intraPendente) { const x = intraPendente; intraPendente = null; trocarIntra(x.tf, x.dados); return; }
      if (pendentes) trocarDados(pendentes);
      else if (prismaPendente) { prismaPendente = false; montarSeries({ manterJanela: true }); }
    }
    // As marcas do Prisma trocadas com o gráfico aberto: o painel de indicadores ganha ou perde a linha, e o que está
    // ligado é redesenhado na mesma janela; com desenho em curso ou arrasto, depois deles, como as velas novas.
    function definirPrisma(novo) {
      if (!vivo) return;
      PR = novo || {};
      q('marcas').innerHTML = htmlMarcas(); marcarControles();
      if (!estado.diario || !(estado.ind.alvo || estado.ind.faixa52 || estado.ind.opcoes)) return;
      if (desenhos.ocupado()) { prismaPendente = true; return; }
      montarSeries({ manterJanela: true });
    }
    // -------------------------------------------------------------- velas de 5 min e de 1 h (op.intradiario)
    let geracaoIntra = 0; let relogioIntra = null; let esperaIntra = null; let relogioAviso = null;
    function textoIntra() {
      const x = estado.intra[estado.tf]; const cfg = INTRA[estado.tf];
      if (!x || !cfg) return '';
      // O atraso de uns 15 minutos é o da B3; a ação lá fora vem do Yahoo sem ele.
      const ult = x.barras?.length ? x.barras[x.barras.length - 1].time : null;
      return `Velas de ${cfg.extenso}${cfg.agrupa ? ` (montadas com as de ${cfg.intervalo === '5m' ? '5 minutos' : '1 hora'})` : ''} do Yahoo Finance${ult ? `, até ${rotuloDeTempo(ult)}` : ''}${x.fuso === 'America/Sao_Paulo' ? ', com atraso de uns 15 minutos' : ''}, no horário ${NOME_DO_FUSO[x.fuso] || 'da bolsa'}${x.desde ? `; desde ${dataBr(x.desde)}, porque antes o Yahoo está noutra escala de preço (evento societário que ele não ajustou)` : ''}.`;
    }
    function avisar(texto) {
      const a = q('aviso');
      a.textContent = texto; a.hidden = false;
      clearTimeout(relogioAviso); relogioAviso = setTimeout(() => { a.hidden = true; }, 4500);
    }
    async function baixarIntra(tf) {
      let dados = null;
      try { dados = await op.intradiario(INTRA[tf].intervalo); } catch { dados = null; }
      const brutas = velasIntradiarias(dados);
      if (!brutas.length) return null;
      const cortadas = cortarPelaEscala(brutas, estado.diario);
      const barras = INTRA[tf].agrupa ? agregarIntra(cortadas.barras, INTRA[tf].agrupa) : cortadas.barras;
      return barras.length ? { barras, desde: cortadas.desde, fuso: dados.fuso || null, aberta: !!dados.aberta } : null;
    }
    function pararIntra() { clearTimeout(relogioIntra); relogioIntra = null; clearTimeout(esperaIntra); esperaIntra = null; }
    /** De 5 em 5 minutos, com a aba à vista, as velas da vez são baixadas de novo e trocadas sem mexer na janela. */
    function agendarIntra() {
      clearTimeout(relogioIntra); relogioIntra = null;
      if (!vivo || !ehIntra(estado.tf)) return;
      relogioIntra = setTimeout(async () => {
        if (!vivo || !ehIntra(estado.tf)) return;
        if (document.hidden) { agendarIntra(); return; }
        const tf = estado.tf; const ger = geracaoIntra;
        const x = await baixarIntra(tf);
        if (!vivo || tf !== estado.tf || ger !== geracaoIntra) return;
        if (x) trocarIntra(tf, x);
        agendarIntra();
      }, 5 * 60 * 1000);
    }
    function trocarIntra(tf, x) {
      if (!vivo) return;
      if (desenhos.ocupado()) { intraPendente = { tf, dados: x }; return; }
      estado.intra[tf] = x;
      if (tf !== estado.tf) return;
      recalcular(); montarSeries({ manterJanela: true }); escreverPe();
    }
    /**
     * Troca para as velas de 5 min ou de 1 h: baixa (o gráfico fica no período de antes até elas chegarem) e, sem
     * velas, fica onde estava, com o aviso. `inicio`: o gráfico abriu nesse período (a escolha guardada) e o diário
     * ainda não foi desenhado; sem velas, ele abre no diário.
     */
    async function irParaIntra(tf, { inicio = false } = {}) {
      const ger = ++geracaoIntra;
      pararIntra();
      if (!inicio) { q('estado').textContent = `Carregando as velas de ${INTRA[tf].extenso}…`; q('estado').hidden = false; }
      const x = await baixarIntra(tf);
      if (!vivo || ger !== geracaoIntra) return;
      q('estado').hidden = true;
      if (!x) {
        avisar(`Sem as velas de ${INTRA[tf].extenso} deste papel agora (Yahoo Finance). Tente de novo em instantes.`);
        if (inicio) { estado.tf = 'D'; recalcular(); montarSeries(); marcarControles(); escreverPe(); }
        return;
      }
      estado.intra[tf] = x;
      estado.tf = tf; desenhos.cancelar(); recalcular(); montarSeries(); marcarControles(); gravarPrefs(); escreverPe();
      agendarIntra();
    }

    /** O pé com a data das velas; com a vela do dia (comVelaDoDia, research/app.js), diz de onde ela vem. */
    function escreverPe() {
      if (ehIntra(estado.tf)) { q('fonte').innerHTML = `${esc(textoIntra())} ${AVISO_TV}`; return; }
      const d = estado.diario; const h = d.doDia;
      const pe = op.pe ? op.pe(d) : `${d.soFechamento ? 'Fechamento diário (este papel não tem as velas: só a linha do fechamento)' : 'Velas do fechamento diário da B3'} até ${dataBr(h ? d.d[d.d.length - 2] : d.d.at(-1))}, ajustadas por desdobramento e grupamento${h ? `; a de ${dataBr(h.d)} é da cotação do dia na B3, sem o volume, até o arquivo da noite` : ''}.`;
      q('fonte').innerHTML = `${pe} ${AVISO_TV}`;
    }
    // A legenda e a marca de evento (a cruz sobre os desenhos e a prévia são da peça dos desenhos).
    chart.subscribeCrosshairMove((param) => {
      const t = chaveDoTempo(param.time);
      const i = t != null ? estado.indice.get(t) : null;
      ultimaCruz = i ?? null; atualizarLegendas(ultimaCruz);
      el.classList.toggle('ga-na-marca', desenhos.ferramenta() === 'cursor' && marcaNoPonto(param) != null);
    });

    // -------------------------------------------------------------- controles
    function marcarControles() {
      qq('[data-tf]').forEach((bt) => bt.classList.toggle('on', bt.dataset.tf === estado.tf));
      qq('[data-ind]').forEach((cb) => { cb.checked = !!estado.ind[cb.dataset.ind]; });
      q('btn-log').classList.toggle('on', estado.log); q('btn-log').setAttribute('aria-pressed', String(estado.log));
    }
    const recalcular = () => {
      estado.barras = ehIntra(estado.tf) ? (estado.intra[estado.tf]?.barras || []) : agregar(estado.diario, estado.tf);
      estado.indice = new Map(estado.barras.map((x, i) => [x.time, i]));
    };
    const ouvir = (alvo, tipo, f) => { alvo.addEventListener(tipo, f); limpezas.push(() => alvo.removeEventListener(tipo, f)); };
    const limpezas = [];

    // -------------------------------------------------------------- arrastar o gráfico nas duas direções
    /*
     * Pedido do dono, 24/11/2026: "eu só consigo mexer de forma vertical se eu der um clique uma vez na escala de preços.
     * Se não, só consigo mexer horizontalmente. Faça com que eu consiga mexer das duas formas, sem precisar clicar na
     * escala". O motor só move o preço com a escala de preço fora do automático, e o automático só saía clicando
     * nela. Mais: ele só começa a mover o preço se o automático já estava desligado quando o arrasto começou (o
     * ponto de partida é gravado no começo e ignorado com o automático ligado), e só encerra o arrasto do preço com o
     * automático desligado; encerrado com ele ligado, o ponto de partida fica velho e o arrasto seguinte pula.
     * Então, com o mouse ou um dedo no painel das velas e o automático ligado:
     * - no toque do botão o automático desliga, para o motor gravar o ponto de partida;
     * - o arrasto que vai para cima ou para baixo (6 px ou mais na vertical, e pelo menos metade do que andou para o
     *   lado) fica assim: o preço anda junto, e daí em diante o gráfico mexe nas duas direções;
     * - o que vai para o lado (12 px ou mais, quase sem subir ou descer) religa o automático no meio do próprio
     *   arrasto, e as velas seguem encaixadas na altura como antes;
     * - sem decisão (clique, ou quase parado) e no arrasto para o lado, ao soltar o automático fica desligado só até
     *   o motor encerrar o arrasto (no mouseup ou no touchend) e religa em seguida.
     * Escolher uma janela, o Ajustar, trocar D/S/M ou dar duplo clique na escala de preço religam o automático. O
     * dedo segue a mesma regra (pedido do dono, 24/11/2026: "fazer no celular"; antes, o dedo na vertical sobre o
     * gráfico não mexia nem o gráfico nem a página), com duas exceções: dedo parado 240 ms antes de andar é o modo
     * da cruz do motor (o dedo leva a cruz, não o gráfico), e dois dedos são o zoom dele; nos dois casos o preço volta
     * ao automático, também com o gráfico já solto. O arrasto de desenho e a régua não passam por aqui. Remontar as
     * séries com o preço solto o devolve ao mesmo lugar (restaurarPreco, no montarSeries).
     */
    function autoNoPreco() { return s.principal?.priceScale().options().autoScale !== false; }
    function ligarAuto(sim) { try { s.principal?.priceScale().setAutoScale(!!sim); } catch { /* sem série ainda */ } }
    /**
     * Põe a escala de preço das velas de volta na faixa { from, to } (em preço), fora do automático. O setVisibleRange
     * do motor grava a faixa como está, sem passar para a escala log (o getVisibleRange devolve em preço): na log ela
     * vai na conta do motor, log10(preço + Nl) + Ol, com Ol 4 e Nl 0,0001 quando a faixa tem 1 real ou mais (a regra
     * dele para faixa menor está abaixo). Trocar o modo para normal e voltar não serve: o motor não converte a faixa
     * de volta, e o eixo saía com números de 30 dígitos. A faixa gravada é conferida pelo próprio motor; não bateu, o
     * gráfico volta ao automático em vez de ficar errado.
     */
    function restaurarPreco(faixa) {
      const ps = s.principal?.priceScale();
      if (!ps || !faixa || !fin(faixa.from) || !fin(faixa.to) || !(faixa.to > faixa.from)) return;
      const vao = faixa.to - faixa.from;
      if (estado.log) {
        const ol = vao >= 1 ? 4 : 4 + Math.ceil(Math.abs(Math.log10(vao))); const nl = 1 / 10 ** ol;
        const paraLog = (p) => { const n = Math.abs(p); if (n < 1e-15) return 0; const v = Math.log10(n + nl) + ol; return p < 0 ? -v : v; };
        ps.setVisibleRange({ from: paraLog(faixa.from), to: paraLog(faixa.to) });
      } else ps.setVisibleRange(faixa);
      const lida = ps.getVisibleRange();
      if (!lida || Math.abs(lida.from - faixa.from) > vao * 0.01 || Math.abs(lida.to - faixa.to) > vao * 0.01) ps.setAutoScale(true);
    }
    let pan = null;          // o arrasto (mouse ou um dedo) que começou com o automático ligado
    const dedos = new Set(); // dedos no gráfico agora
    let pinca = false;       // dois dedos neste gesto: o zoom é do motor, e o preço volta ao automático no fim
    /** Desliga o automático até o motor encerrar o arrasto do preço (no mouseup ou no touchend dele) e religa logo depois. */
    function religarDepoisDoMotor() {
      ligarAuto(false);
      let espera = 0;
      const fins = ['mouseup', 'touchend', 'touchcancel'];
      const religar = () => { fins.forEach((t) => window.removeEventListener(t, religar)); clearTimeout(espera); if (vivo) ligarAuto(true); };
      fins.forEach((t) => window.addEventListener(t, religar)); // depois dos do motor, que ficam no gráfico e no document
      espera = setTimeout(religar, 300);                         // pointercancel nem sempre tem mouseup ou touchend
    }
    function soltarOuvintesDoPan() {
      window.removeEventListener('touchmove', aoPrimeiroToque, true);
      window.removeEventListener('pointermove', aoMoverPan, true);
      window.removeEventListener('pointerup', aoSoltarPan, true);
      window.removeEventListener('pointercancel', aoSoltarPan, true);
    }
    function aoMoverPan(ev) {
      if (!pan || pan.decidido || ev.pointerId !== pan.id) return;
      const d = direcaoDoArrasto(ev.clientX - pan.x0, ev.clientY - pan.y0);
      if (!d) return;
      pan.decidido = d;
      if (d === 'auto') ligarAuto(true);
    }
    /*
     * Toque longo: o motor marca 240 ms no touchstart e, se nenhum touchmove chega antes, entra no modo da cruz (o
     * dedo leva a cruz, não o gráfico). O navegador só manda o primeiro touchmove depois de uns 15 px (o pointermove
     * vem antes), então quem diz se o motor entrou no modo da cruz é a hora desse primeiro touchmove, não a da direção.
     */
    function aoPrimeiroToque() {
      window.removeEventListener('touchmove', aoPrimeiroToque, true);
      if (pan?.toque && performance.now() - pan.t0 >= 240) { pan.decidido = 'cruz'; ligarAuto(true); }
    }
    function aoSoltarPan(ev) {
      if (!pan || ev.pointerId !== pan.id) return;
      soltarOuvintesDoPan();
      const p = pan; pan = null;
      if (p.decidido !== 'livre') religarDepoisDoMotor();
    }
    // Os dedos são contados na captura da janela: o arrasto de um desenho para o pointerup no próprio gráfico.
    const aoTocar = (ev) => { if (ev.pointerType === 'touch' && areaGrafico.contains(ev.target)) dedos.add(ev.pointerId); };
    const aoTirarDedo = (ev) => {
      if (ev.pointerType !== 'touch' || !dedos.delete(ev.pointerId)) return;
      if (!dedos.size && pinca) { pinca = false; religarDepoisDoMotor(); }
    };
    ouvir(areaGrafico, 'pointerdown', (ev) => {
      if (ev.pointerType === 'touch' && dedos.size >= 2) {
        if (!pinca) { pinca = true; if (pan) pan.decidido = 'pinca'; ligarAuto(true); }
        return;
      }
      if (ev.button !== 0 || ev.shiftKey || !estado.diario || !s.principal) return;
      if (!pontoNoPainel(areaGrafico, chart, ev).point || !autoNoPreco()) return; // fora das velas, ou o preço já livre: o motor resolve
      soltarOuvintesDoPan();
      pan = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, t0: performance.now(), toque: ev.pointerType === 'touch', decidido: null };
      ligarAuto(false);
      if (pan.toque) window.addEventListener('touchmove', aoPrimeiroToque, true);
      window.addEventListener('pointermove', aoMoverPan, true);
      window.addEventListener('pointerup', aoSoltarPan, true);
      window.addEventListener('pointercancel', aoSoltarPan, true);
    });
    window.addEventListener('pointerdown', aoTocar, true);
    window.addEventListener('pointerup', aoTirarDedo, true);
    window.addEventListener('pointercancel', aoTirarDedo, true);
    limpezas.push(() => {
      soltarOuvintesDoPan(); pan = null; dedos.clear(); pinca = false;
      window.removeEventListener('pointerdown', aoTocar, true);
      window.removeEventListener('pointerup', aoTirarDedo, true);
      window.removeEventListener('pointercancel', aoTirarDedo, true);
    });
    function trocarTf(tf) {
      if (tf === estado.tf || !estado.diario) return;
      if (ehIntra(tf)) { if (op.intradiario) irParaIntra(tf); return; }
      if (!['D', 'S', 'M'].includes(tf)) return;
      const deIntra = ehIntra(estado.tf);
      geracaoIntra++; pararIntra(); // um pedido de 5 min ou de 1 h ainda no caminho não vale mais
      estado.tf = tf; desenhos.cancelar(); recalcular(); montarSeries(); marcarControles(); gravarPrefs();
      if (deIntra) escreverPe();
    }
    ouvir(q('periodos'), 'click', (ev) => { const bt = ev.target.closest('[data-tf]'); if (bt) trocarTf(bt.dataset.tf); });
    ouvir(q('faixas'), 'click', (ev) => { const bt = ev.target.closest('[data-f]'); if (bt) aplicarFaixa(bt.dataset.f); });
    // Dentro de um painel que corta o que passa da borda (o do gráfico no modo Pro), a lista de indicadores rola por
    // dentro: passando da borda, marcar a última linha rolava o painel inteiro, que não tem barra para voltar.
    function caberPainel(pn) {
      pn.style.maxHeight = '';
      for (let a = pn.parentElement; a && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowY === 'visible' && cs.overflowX === 'visible') continue;
        const sobra = a.getBoundingClientRect().bottom - pn.getBoundingClientRect().top - 8;
        if (pn.scrollHeight > sobra) pn.style.maxHeight = `${Math.max(160, Math.floor(sobra))}px`;
        return;
      }
    }
    // Perto da borda direita (o gráfico do Trader, com o papel na mesma barra), a lista abre para a esquerda do botão.
    function ladoDoPainel(pn) {
      pn.style.left = ''; pn.style.right = '';
      if (pn.getBoundingClientRect().right > Math.min(innerWidth, el.getBoundingClientRect().right) - 4) { pn.style.left = 'auto'; pn.style.right = '0'; }
    }
    // -------------------------------------------------------------- menu de indicadores, com busca
    // O alvo do clique pode ter saído da página (o menu é redesenhado no próprio clique): vale o caminho do evento.
    const noCaminho = (ev, sel) => ev.composedPath().some((n) => n instanceof Element && n.matches(sel));
    const menuAberto = () => !q('painel-ind').hidden;
    let ajudaAberta = null; // o tipo com a explicação aberta no menu (o "?")
    function pintarMenu() {
      const busca = q('busca-ind').value; const qb = semAcento(busca).trim();
      const tipos = tiposDaBusca(busca);
      const linhaTipo = (t) => `<div class="ga-add-l"><button type="button" class="ga-add${t === tipos[0] && qb ? ' on' : ''}" data-add="${t}"><span>${esc(TIPOS[t].nome)}${TIPOS[t].nota ? `<small>${esc(TIPOS[t].nota)}</small>` : ''}</span><b aria-hidden="true">+</b></button>${TIPOS[t].ajuda ? `<button type="button" class="ga-ajuda" data-ajuda="${t}" title="${esc(TIPOS[t].ajuda)}." aria-label="O que é: ${esc(TIPOS[t].nome)}" aria-expanded="${ajudaAberta === t}">?</button>` : ''}</div>${ajudaAberta === t ? `<p class="ga-ajuda-txt">${esc(TIPOS[t].ajuda)}.</p>` : ''}`;
      const classicos = tipos.filter((t) => !TIPOS[t].grupo); const estrutura = tipos.filter((t) => TIPOS[t].grupo === 'estrutura');
      q('lista-tipos').innerHTML = tipos.length
        ? `${classicos.length ? `<div class="ga-painel-tit">Adicionar</div>${classicos.map(linhaTipo).join('')}` : ''}${estrutura.length ? `<div class="ga-painel-tit">Estrutura</div>${estrutura.map(linhaTipo).join('')}` : ''}`
        : '<div class="ga-painel-tit">Adicionar</div><p class="ga-vazio">Nenhum indicador com esse nome.</p>';
      const naTela = estado.lista.filter((x) => !qb || tipos.includes(x.tipo));
      q('na-tela').innerHTML = naTela.length ? `<div class="ga-painel-tit">No gráfico</div>${naTela.map((x) => `<div class="ga-ativo"><i class="ga-sw" style="background:${C[x.cor]}"></i><button type="button" class="ga-ativo-nome" data-cfg="${esc(x.id)}" title="Configurar ${esc(TIPOS[x.tipo].nome)}">${esc(rotuloDaInstancia(x))}${estado.falta[x.id] ? `<small>${esc(estado.falta[x.id])}</small>` : ''}</button><button type="button" class="ga-tirar" data-tirar="${esc(x.id)}" title="Tirar do gráfico" aria-label="Tirar ${esc(rotuloDaInstancia(x))} do gráfico">${svg('fechar', 12)}</button></div>`).join('')}` : '';
      for (const bloco of [q('caixas'), q('marcas')]) {
        let algum = false;
        bloco.querySelectorAll('label').forEach((l) => { const ok = !qb || qb.split(/\s+/).every((w) => semAcento(`${l.textContent} ${l.dataset.busca || ''}`).includes(w)); l.hidden = !ok; algum ||= ok; });
        bloco.querySelectorAll('.ga-painel-tit').forEach((t) => { t.hidden = !algum; });
      }
    }
    function abrirMenu({ focar = false } = {}) {
      fecharCfg();
      const pn = q('painel-ind');
      pn.hidden = false; pintarMenu(); caberPainel(pn); ladoDoPainel(pn);
      q('btn-ind').setAttribute('aria-expanded', 'true'); q('btn-ind').classList.add('on');
      if (focar) q('busca-ind').focus({ preventScroll: true });
    }
    function fecharMenu({ devolverFoco = false } = {}) {
      if (!menuAberto()) return;
      q('painel-ind').hidden = true; q('busca-ind').value = ''; ajudaAberta = null;
      q('btn-ind').setAttribute('aria-expanded', 'false'); q('btn-ind').classList.remove('on');
      if (devolverFoco) q('btn-ind').focus({ preventScroll: true });
    }
    /** A lista mudou: redesenha na mesma janela e grava as escolhas. */
    function aplicarLista() {
      if (estado.diario) montarSeries({ manterJanela: true });
      gravarPrefs();
      if (menuAberto()) pintarMenu();
    }
    function adicionarInd(tipo) {
      const x = instanciaNova(tipo, estado.lista);
      estado.lista.push(x); aplicarLista();
      return x;
    }
    function tirarInd(id) {
      if (id === 'volume') { estado.ind.volume = false; marcarControles(); } else estado.lista = estado.lista.filter((x) => x.id !== id);
      if (cfgId === id) fecharCfg();
      aplicarLista();
    }
    ouvir(q('btn-ind'), 'click', () => { if (menuAberto()) fecharMenu(); else abrirMenu(); });
    ouvir(document, 'click', (ev) => {
      if (!noCaminho(ev, '.ga-menu-ind')) fecharMenu();
      if (!noCaminho(ev, '.ga-menu-cmp')) fecharCmp();
      if (!noCaminho(ev, '.ga-cfg, [data-cfg]')) fecharCfg();
    });
    ouvir(q('busca-ind'), 'input', () => { pintarMenu(); });
    ouvir(q('painel-ind'), 'keydown', (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fecharMenu({ devolverFoco: true }); return; }
      if (ev.key === 'Enter' && ev.target === q('busca-ind')) {
        const t = tiposDaBusca(q('busca-ind').value)[0];
        if (t && q('busca-ind').value.trim()) { ev.preventDefault(); q('busca-ind').value = ''; adicionarInd(t); q('busca-ind').focus({ preventScroll: true }); }
      }
    });
    ouvir(q('painel-ind'), 'click', (ev) => {
      const aj = ev.target.closest('[data-ajuda]');
      if (aj) { ajudaAberta = ajudaAberta === aj.dataset.ajuda ? null : aj.dataset.ajuda; pintarMenu(); return; }
      const add = ev.target.closest('[data-add]');
      if (add) { adicionarInd(add.dataset.add); return; }
      const cfg = ev.target.closest('[data-cfg]');
      if (cfg) { abrirCfg(cfg.dataset.cfg); return; }
      const tira = ev.target.closest('[data-tirar]');
      if (tira) tirarInd(tira.dataset.tirar);
    });
    ouvir(q('painel-ind'), 'change', (ev) => {
      const cb = ev.target.closest('[data-ind]');
      if (!cb || !estado.diario) return;
      estado.ind[cb.dataset.ind] = cb.checked; montarSeries({ manterJanela: true }); gravarPrefs();
    });
    // Na legenda: o nome abre a configuração; o × tira (o mesmo que tirar no menu).
    ouvir(q('legendas'), 'click', (ev) => {
      if (ev.target.closest('[data-leg]')) {
        estado.legRecolhida = !legRecolhida(); gravarPrefs(); atualizarLegendas(ultimaCruz);
        el.querySelector(".ga-leg-bt")?.focus({ preventScroll: true });
        return;
      }
      const cfg = ev.target.closest('[data-cfg]');
      if (cfg) { if (cfgId === cfg.dataset.cfg) fecharCfg(); else abrirCfg(cfg.dataset.cfg); return; }
      const bt = ev.target.closest('[data-tirar]');
      if (!bt || !estado.diario) return;
      tirarInd(bt.dataset.tirar);
    });

    // -------------------------------------------------------------- comparar
    /*
     * Pedido de 25/11/2026: sobrepor outra série (Ibovespa, dólar, CDI ou qualquer papel) em variação desde o primeiro
     * ponto à vista, como o Comparar do TradingView. A série é desenhada na escala de preço do papel, levada a ele no
     * começo do que está à vista (baseDaComparacao), e o eixo mostra a variação desde ali; ao dar zoom ou rolar a base é
     * refeita. O papel continua em preço por dentro: indicadores, desenhos e marcas seguem valendo só para ele.
     */
    // Cor que nenhum indicador nem outra comparação esteja usando (a MMS 200 de fábrica é magenta).
    const CORES_CMP = ['--e5', '--e4', '--e6', '--cmp-5', '--e2', '--e1'];
    const RAPIDOS = [['IBOV', 'Ibovespa'], ['USD', 'Dólar (PTAX)'], ['CDI', 'CDI']];
    const dadosCmp = new Map(); // id -> { d, c } ou null (sem série)
    let calendario = null; let quadroCmp = 0; let baseCmp = null; const seriesCmp = [];
    const pctCmp = (v) => `${v >= 0 ? '+' : '−'}${nf(1, 1).format(Math.abs(v) * 100)}%`;
    const temDolar = () => !!raiz.PRISMA?.mercado?.diario?.usd?.length;
    async function baixarCmp(id) {
      if (dadosCmp.has(id)) return dadosCmp.get(id);
      let serie = null;
      try {
        if (id === 'USD') {
          const d = raiz.PRISMA?.mercado?.diario;
          if (d?.d?.length && d.usd?.length) serie = { d: d.d.slice(), c: d.usd.slice() };
        } else {
          if (!calendario) calendario = fetch('/historico/precos/datas.json').then((r) => (r.ok ? r.json() : null)).then((j) => j?.datas || null).catch(() => null);
          const [datas, arq] = await Promise.all([calendario, fetch(`/historico/precos/${encodeURIComponent(id)}.json`).then((r) => (r.ok ? r.json() : null))]);
          const f = fechamentoDoArquivo(arq, datas, '1990-01-01');
          if (f) serie = { d: f.d, c: f.c };
        }
      } catch { serie = null; }
      dadosCmp.set(id, serie);
      return serie;
    }
    function comparandoAgora() { return estado.comp.length > 0 && !ehIntra(estado.tf); }
    function montarComparacoes() {
      seriesCmp.length = 0; baseCmp = null;
      s.principal.applyOptions({ priceFormat: formatoPreco() });
      if (!comparandoAgora()) return;
      for (const c of estado.comp) {
        const dados = dadosCmp.get(c.id);
        if (!dados) continue;
        const serie = adicionar(LineSeries, { color: C[c.cor] || c.cor, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: true, priceFormat: formatoPreco() });
        seriesCmp.push({ c, serie, alinhada: alinharComparacao(estado.barras, dados) });
      }
      if (!seriesCmp.length) return;
      // O eixo do papel passa a dizer a variação desde a base; a legenda dele continua em preço.
      s.principal.applyOptions({ priceFormat: { type: 'custom', minMove: casas() ? 0.01 : 1, formatter: (p) => (baseCmp ? pctCmp(p / baseCmp - 1) : num(p, casas())) } });
      atualizarBaseCmp(true);
    }
    function atualizarBaseCmp(forcar = false) {
      if (!seriesCmp.length) return;
      const r = chart.timeScale().getVisibleLogicalRange();
      const desde = Math.max(0, Math.ceil(r ? r.from : 0));
      const fech = estado.barras.map((x) => x.close);
      let mudou = forcar;
      for (const x of seriesCmp) {
        const b = baseDaComparacao(fech, x.alinhada, desde);
        if (!b) { x.serie.setData([]); x.i = null; continue; }
        if (!forcar && x.i === b.i) continue;
        x.i = b.i; mudou = true;
        x.serie.setData(b.escala.map((v, i) => (v == null ? { time: estado.barras[i].time } : { time: estado.barras[i].time, value: v })));
      }
      const i0 = seriesCmp.find((x) => x.i != null)?.i;
      baseCmp = i0 != null ? fech[i0] : null;
      if (mudou) atualizarLegendas(null);
    }
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
      if (!seriesCmp.length || quadroCmp) return;
      quadroCmp = requestAnimationFrame(() => { quadroCmp = 0; if (vivo) atualizarBaseCmp(); });
    });
    function legendaCmp(k) {
      if (!estado.comp.length) return '';
      if (ehIntra(estado.tf)) return `<div class="ga-linha ga-nota ga-mudo">Comparar vale no D, no S e no M</div>`;
      const b = estado.barras; const fech = b.map((x) => x.close);
      const itens = estado.comp.map((c) => {
        const x = seriesCmp.find((y) => y.c.id === c.id);
        let val = '<span class="ga-mudo">sem série</span>';
        if (x && x.i != null && x.alinhada[k] != null && x.alinhada[x.i]) val = `<b>${pctCmp(x.alinhada[k] / x.alinhada[x.i] - 1)}</b>`;
        else if (!dadosCmp.has(c.id)) val = '<span class="ga-mudo">carregando</span>';
        return `<span class="ga-item"><i class="ga-sw" style="background:${C[c.cor] || c.cor}"></i>${esc(c.nome)} ${val}<button type="button" class="ga-tirar" data-tirar-cmp="${esc(c.id)}" title="Tirar ${esc(c.nome)} da comparação" aria-label="Tirar ${esc(c.nome)} da comparação">${svg('fechar', 12)}</button></span>`;
      });
      const i0 = seriesCmp.find((y) => y.i != null)?.i;
      const papel = i0 != null && fech[k] && fech[i0] ? `<span class="ga-item">${esc(op.t)} <b>${pctCmp(fech[k] / fech[i0] - 1)}</b></span>` : '';
      const desde = i0 != null ? `<span class="ga-mudo">desde ${rotuloDeTempo(b[i0].time)}</span>` : '';
      return `<div class="ga-linha ga-cmp">${papel}${itens.join('')}${desde}</div>`;
    }
    const cmpAberto = () => !q('painel-cmp').hidden;
    function pintarCmp() {
      const qb = semAcento(q('busca-cmp').value).trim();
      const usados = new Set(estado.comp.map((c) => c.id));
      const cheio = estado.comp.length >= 3;
      const rapidos = RAPIDOS.filter(([id]) => id !== 'USD' || temDolar()).filter(([id, n]) => !qb || semAcento(`${id} ${n}`).includes(qb));
      const emp = raiz.PRISMA?.empresas || {};
      const papeis = qb ? Object.values(emp).filter((e) => e?.t && e.t !== op.t && semAcento(`${e.t} ${e.n || ''}`).includes(qb)).sort((a, b2) => (a.t.startsWith(qb.toUpperCase()) ? 0 : 1) - (b2.t.startsWith(qb.toUpperCase()) ? 0 : 1) || a.t.localeCompare(b2.t)).slice(0, 8) : [];
      const exato = qb && /^[a-z0-9]{4,12}$/.test(qb) && !papeis.some((e) => e.t === qb.toUpperCase()) && qb.toUpperCase() !== op.t ? [{ t: qb.toUpperCase(), n: 'Buscar este código' }] : [];
      const linha = (id, nome, sub) => `<button type="button" class="ga-add" data-cmp="${esc(id)}" data-nome="${esc(nome)}"${usados.has(id) || cheio ? ' disabled' : ''}><span>${esc(nome)}${sub ? `<small>${esc(sub)}</small>` : ''}</span><b aria-hidden="true">${usados.has(id) ? '✓' : '+'}</b></button>`;
      q('cmp-res').innerHTML = `${rapidos.length ? `<div class="ga-painel-tit">Atalhos</div>${rapidos.map(([id, n]) => linha(id, n, id === 'USD' ? 'só o último ano' : '')).join('')}` : ''}${papeis.length || exato.length ? `<div class="ga-painel-tit">Papéis</div>${[...papeis, ...exato].map((e) => linha(e.t, e.t, e.n)).join('')}` : ''}${!rapidos.length && !papeis.length && !exato.length ? '<p class="ga-vazio">Nenhum papel com esse nome.</p>' : ''}${cheio ? '<p class="ga-vazio">Até 3 comparações. Tire uma para pôr outra.</p>' : ''}`;
      q('cmp-ativas').innerHTML = estado.comp.length ? `<div class="ga-painel-tit">Comparando</div>${estado.comp.map((c) => `<div class="ga-ativo"><i class="ga-sw" style="background:${C[c.cor] || c.cor}"></i><span class="ga-ativo-nome">${esc(c.nome)}${dadosCmp.get(c.id) === null ? '<small>sem série no site</small>' : ''}</span><button type="button" class="ga-tirar" data-tirar-cmp="${esc(c.id)}" aria-label="Tirar ${esc(c.nome)}">${svg('fechar', 12)}</button></div>`).join('')}` : '';
    }
    function abrirCmp() {
      fecharMenu(); fecharCfg();
      const pn = q('painel-cmp'); pn.hidden = false; q('busca-cmp').value = ''; pintarCmp(); caberPainel(pn);
      ladoDoPainel(pn);
      q('btn-cmp').setAttribute('aria-expanded', 'true'); q('btn-cmp').classList.add('on');
      q('busca-cmp').focus({ preventScroll: true });
    }
    function fecharCmp({ devolverFoco = false } = {}) {
      if (!cmpAberto()) return;
      q('painel-cmp').hidden = true;
      q('btn-cmp').setAttribute('aria-expanded', 'false'); q('btn-cmp').classList.remove('on');
      if (devolverFoco) q('btn-cmp').focus({ preventScroll: true });
    }
    async function adicionarCmp(id, nome) {
      if (estado.comp.length >= 3 || estado.comp.some((c) => c.id === id)) return;
      const usadas = new Set([...estado.comp.map((c) => c.cor), ...estado.lista.map((x) => x.cor)]);
      const livre = CORES_CMP.find((v) => !usadas.has(v)) || CORES_CMP.find((v) => !estado.comp.some((c) => c.cor === v)) || CORES_CMP[0];
      estado.comp.push({ id, nome: RAPIDOS.find(([x]) => x === id)?.[1] || nome || id, cor: livre });
      gravarPrefs(); if (cmpAberto()) pintarCmp();
      await baixarCmp(id);
      if (!vivo) return;
      if (dadosCmp.get(id) === null) avisar(`Sem série de ${id} no site para comparar.`);
      if (estado.diario) montarSeries({ manterJanela: true });
      if (cmpAberto()) pintarCmp();
    }
    function tirarCmp(id) {
      estado.comp = estado.comp.filter((c) => c.id !== id);
      gravarPrefs();
      if (estado.diario) montarSeries({ manterJanela: true });
      if (cmpAberto()) pintarCmp();
    }
    ouvir(q('btn-cmp'), 'click', () => { if (cmpAberto()) fecharCmp(); else abrirCmp(); });
    ouvir(q('busca-cmp'), 'input', () => pintarCmp());
    ouvir(q('painel-cmp'), 'keydown', (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fecharCmp({ devolverFoco: true }); return; }
      if (ev.key === 'Enter' && ev.target === q('busca-cmp')) { const b = q('cmp-res').querySelector('[data-cmp]:not([disabled])'); if (b) { ev.preventDefault(); adicionarCmp(b.dataset.cmp, b.dataset.nome); q('busca-cmp').value = ''; pintarCmp(); } }
    });
    ouvir(q('painel-cmp'), 'click', (ev) => {
      const a = ev.target.closest('[data-cmp]');
      if (a && !a.disabled) { adicionarCmp(a.dataset.cmp, a.dataset.nome); return; }
      const t = ev.target.closest('[data-tirar-cmp]');
      if (t) tirarCmp(t.dataset.tirarCmp);
    });
    ouvir(q('legendas'), 'click', (ev) => { const t = ev.target.closest('[data-tirar-cmp]'); if (t) tirarCmp(t.dataset.tirarCmp); });
    // As escolhidas numa visita anterior descem ao abrir; quando chegam, o gráfico é refeito na mesma janela.
    if (estado.comp.length) Promise.all(estado.comp.map((c) => baixarCmp(c.id))).then(() => { if (vivo && estado.diario && comparandoAgora()) montarSeries({ manterJanela: true }); });

    // -------------------------------------------------------------- configuração de um indicador
    let cfgId = null; let cfgEspera = 0;
    // Fechar com um número digitado há menos de 300 ms aplica o número (se for válido), em vez de perdê-lo.
    function fecharCfg() {
      if (cfgId == null) return;
      const x = estado.lista.find((y) => y.id === cfgId);
      const pendente = !!cfgEspera; clearTimeout(cfgEspera); cfgEspera = 0;
      if (pendente && x && TIPOS[x.tipo].params.length && !lerCampos(x)) aplicarLista();
      cfgId = null; q('cfg').hidden = true; q('cfg').innerHTML = '';
    }
    limpezas.push(() => { clearTimeout(cfgEspera); cfgEspera = 0; });
    function abrirCfg(id) {
      const x = estado.lista.find((y) => y.id === id);
      if (!x) return;
      fecharMenu(); cfgId = id;
      const T = TIPOS[x.tipo];
      const passo = (d) => d.passo || 1;
      q('cfg').innerHTML = `
        <div class="ga-cfg-cab"><b>${esc(T.nome)}</b><button type="button" class="ga-cfg-x" data-cfg-fechar aria-label="Fechar">${svg('fechar', 12)}</button></div>
        ${T.ajuda ? `<p class="ga-cfg-nota">${esc(T.ajuda)}.</p>` : ''}${T.nota ? `<p class="ga-cfg-nota">${esc(T.nota[0].toUpperCase() + T.nota.slice(1))}.</p>` : ''}
        ${T.params.length ? `<div class="ga-cfg-campos">${T.params.map((d) => `<label><span>${esc(d.nome)}</span><input type="number" inputmode="${d.passo ? 'decimal' : 'numeric'}" data-p="${d.k}" min="${d.min}" max="${d.max}" step="${passo(d)}" value="${x.p[d.k]}"></label>`).join('')}</div>` : ''}
        ${T.fonte ? `<div class="ga-cfg-linha"><span>Preço</span><div class="seg" role="group" aria-label="Preço usado na conta">${Object.entries(FONTES).map(([k, n]) => `<button type="button" data-fonte="${k}" class="${x.fonte === k ? 'on' : ''}" aria-pressed="${x.fonte === k}">${n}</button>`).join('')}</div></div>` : ''}
        <div class="ga-cfg-linha"><span>Cor</span><div class="ga-cores" role="group" aria-label="Cor">${PALETA.map(([v, , n]) => `<button type="button" data-cor="${v}" title="${n}" aria-label="${n}" aria-pressed="${x.cor === v}" style="background:var(${v})"></button>`).join('')}</div></div>
        ${T.semEsp ? '' : `<div class="ga-cfg-linha"><span>Espessura</span><div class="seg ga-esp" role="group" aria-label="Espessura da linha">${[1, 2, 3, 4].map((n) => `<button type="button" data-esp="${n}" class="${x.esp === n ? 'on' : ''}" aria-pressed="${x.esp === n}" aria-label="${n} px" title="${n} px"><i style="height:${n}px"></i></button>`).join('')}</div></div>`}
        <p class="ga-cfg-erro" data-ga="cfg-erro" role="alert" hidden></p>
        <div class="ga-cfg-pe"><button type="button" class="ga-cfg-tirar" data-cfg-tirar>${svg('lixo', 14)}Remover</button><button type="button" class="comp" data-cfg-fechar>Pronto</button></div>`;
      const caixa = q('cfg');
      caixa.hidden = false;
      const lg = q('legendas').querySelector('.ga-lg');
      caixa.style.top = `${Math.min(Math.max(8, (lg ? lg.offsetHeight : 40) + 10), Math.max(8, q('grafico').clientHeight - caixa.offsetHeight - 8))}px`;
      (caixa.querySelector('input') || caixa.querySelector('[data-cfg-fechar]')).focus({ preventScroll: true });
    }
    /** Lê os campos; devolve o erro em português ou null, e só aplica com tudo válido. */
    function lerCampos(x) {
      const T = TIPOS[x.tipo]; const p = {};
      for (const d of T.params) {
        const inp = q('cfg').querySelector(`[data-p="${d.k}"]`);
        const v = Number(String(inp.value).replace(',', '.'));
        if (inp.value === '' || !fin(v) || v < d.min || v > d.max || (!d.passo && !Number.isInteger(v))) return `${d.nome}: ${d.passo ? 'um número' : 'um número inteiro'} entre ${nf(0, 1).format(d.min)} e ${nf(0).format(d.max)}.`;
        p[d.k] = v;
      }
      if (x.tipo === 'macd' && p.a >= p.b) return 'A média rápida tem de ser menor que a lenta.';
      if ((x.tipo === 'ifr' || x.tipo === 'esto') && p.inf >= p.sup) return 'O nível de baixo tem de ser menor que o de cima.';
      x.p = p;
      return null;
    }
    ouvir(q('cfg'), 'input', (ev) => {
      if (!ev.target.matches('[data-p]')) return;
      clearTimeout(cfgEspera);
      cfgEspera = setTimeout(() => {
        cfgEspera = 0;
        if (!vivo) return;
        const x = estado.lista.find((y) => y.id === cfgId);
        if (!x) return;
        const erro = lerCampos(x); const e = q('cfg-erro');
        e.textContent = erro || ''; e.hidden = !erro;
        q('cfg').querySelectorAll('[data-p]').forEach((i) => i.classList.toggle('ga-invalido', !!erro && !i.checkValidity()));
        if (!erro) aplicarLista();
      }, 300);
    });
    ouvir(q('cfg'), 'click', (ev) => {
      const x = estado.lista.find((y) => y.id === cfgId);
      if (!x) return;
      const marcar = (sel, attr, v) => q('cfg').querySelectorAll(sel).forEach((b) => { const on = b.dataset[attr] === String(v); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      const bt = ev.target.closest('button');
      if (!bt) return;
      if (bt.matches('[data-cfg-fechar]')) { fecharCfg(); return; }
      if (bt.matches('[data-cfg-tirar]')) { tirarInd(x.id); return; }
      if (bt.dataset.fonte) { x.fonte = bt.dataset.fonte; marcar('[data-fonte]', 'fonte', x.fonte); }
      else if (bt.dataset.cor) { x.cor = bt.dataset.cor; marcar('[data-cor]', 'cor', x.cor); }
      else if (bt.dataset.esp) { x.esp = Number(bt.dataset.esp); marcar('[data-esp]', 'esp', x.esp); }
      else return;
      // Um número digitado há menos de 300 ms ainda não entrou: entra junto (só se for válido).
      if (TIPOS[x.tipo].params.length) { clearTimeout(cfgEspera); cfgEspera = 0; lerCampos(x); }
      aplicarLista();
    });
    ouvir(q('cfg'), 'keydown', (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); const id = cfgId; fecharCfg(); q('legendas').querySelector(`[data-cfg="${id}"]`)?.focus({ preventScroll: true }); }
      else if (ev.key === 'Enter' && ev.target.matches('[data-p]')) { ev.preventDefault(); ev.target.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    // A tecla / abre o menu com a busca, com o mouse ou o foco no gráfico (fora dele, a / continua sendo a busca de papel
    // da página). Captura na janela, antes da busca do site e do Pro. O mouse é lido na hora (:hover): o Pro remonta o
    // gráfico no mesmo lugar a cada papel, e com o mouse já em cima não haveria um novo pointerenter.
    const barra = (ev) => {
      if (ev.key !== '/' || ev.metaKey || ev.ctrlKey || ev.altKey || !el.isConnected || (op.podeTeclar && !op.podeTeclar())) return;
      if (ev.target instanceof Element && ev.target.closest('input, textarea, select, [contenteditable]')) return;
      if (!el.matches(':hover') && !el.contains(document.activeElement) && document.fullscreenElement !== el) return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      abrirMenu({ focar: true });
    };
    window.addEventListener('keydown', barra, true);
    limpezas.push(() => window.removeEventListener('keydown', barra, true));
    ouvir(q('btn-log'), 'click', () => {
      // Com o preço solto, a faixa à vista vai junto na troca de escala: fora do automático o motor não converte a faixa
      // (desligar o Log com o gráfico arrastado deixava o eixo de 6,0 a 6,1 numa ação de R$ 100).
      const solto = s.principal && !autoNoPreco() ? s.principal.priceScale().getVisibleRange() : null;
      estado.log = !estado.log; aplicarEscala(); if (solto) restaurarPreco(solto); marcarControles(); gravarPrefs();
    });
    ouvir(q('btn-ajustar'), 'click', () => aplicarFaixa('Tudo'));
    if (q('btn-tela')) ouvir(q('btn-tela'), 'click', () => { if (document.fullscreenElement === el) document.exitFullscreen?.(); else el.requestFullscreen?.().catch(() => {}); });
    ouvir(q('eventos'), 'click', (ev) => { if (ev.target.closest('[data-fechar]')) q('eventos').hidden = true; });
    // Atalhos só com o gráfico na tela e sem campo de texto em foco: os dos desenhos (criarDesenhos.teclou) e o Esc da caixa do evento.
    ouvir(document, 'keydown', (ev) => {
      if (!el.isConnected || (op.podeTeclar && !op.podeTeclar()) || (ev.target instanceof Element && ev.target.closest('input, textarea, select, [contenteditable]'))) return;
      if (ev.key === 'Escape' && cfgId != null) { fecharCfg(); return; }
      // L liga e desliga a escala log (no Trader, onde as letras vão para a busca de papel, Alt+L).
      if (!ev.metaKey && !ev.ctrlKey && ((ev.altKey && ev.code === 'KeyL') || (!ev.altKey && !op.atalhosComAlt && (ev.key === 'l' || ev.key === 'L')))) { ev.preventDefault(); q('btn-log').click(); return; }
      if (ev.key === 'Escape' && menuAberto()) { fecharMenu({ devolverFoco: true }); return; }
      if (ev.key === 'Escape' && cmpAberto()) { fecharCmp({ devolverFoco: true }); return; }
      if (desenhos.teclou(ev)) return;
      if (ev.key === 'Escape' && !q('eventos').hidden) { fecharEventos(); return; }
    });
    // Tema claro e escuro: as cores saem das variáveis do site, relidas quando o tema muda.
    const tema = new MutationObserver(() => { lerCores(); chart.applyOptions(opcoesDoGrafico()); if (estado.diario) montarSeries({ manterJanela: true }); });
    tema.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
    const tamanho = new ResizeObserver(() => requestAnimationFrame(() => { if (vivo && estado.diario) atualizarLegendas(null); }));
    tamanho.observe(areaGrafico);

    let vivo = true;
    marcarControles();
    (async () => {
      try {
        const [diario, eventos] = await Promise.all([op.carregar(), op.eventos ? op.eventos().catch(() => []) : []]);
        if (!vivo) return;
        if (!diario || !diario.d?.length) { q('estado').textContent = 'Sem histórico de preço para este papel.'; return; }
        estado.diario = diario; estado.eventos = Array.isArray(eventos) ? eventos : [];
        if (ehIntra(estado.tf)) {
          // O período guardado é o de 5 min ou de 1 h. Espera um pouco antes de pedir: no Pro, descer a lista com as setas
          // monta um gráfico por papel, e só o último deve ir ao Yahoo.
          const tfI = estado.tf;
          esperaIntra = setTimeout(() => { if (vivo) irParaIntra(tfI, { inicio: true }); }, 350);
          return;
        }
        recalcular(); montarSeries();
        const pe = op.pe ? op.pe(diario) : `${diario.soFechamento ? 'Fechamento diário (este papel não tem as velas: só a linha do fechamento)' : 'Velas do fechamento diário da B3'} até ${dataBr(diario.d.at(-1))}, ajustadas por desdobramento e grupamento.`;
        q('fonte').innerHTML = `${pe} ${AVISO_TV}`;
        if (diario.doDia && !op.pe) escreverPe();
        q('estado').hidden = true;
      } catch (e) {
        if (vivo) q('estado').textContent = 'Não deu para carregar o gráfico avançado agora. Tente de novo em instantes.';
      }
    })();

    // A página recebe aqui a troca das velas com o gráfico aberto (a vela do dia muda de 5 em 5 minutos no pregão).
    op.controles?.({ novosDados: trocarDados, trocarTf, definirPrisma });
    return function desmontar() {
      vivo = false;
      clearTimeout(espera); pararIntra(); clearTimeout(relogioAviso);
      tema.disconnect(); tamanho.disconnect();
      for (const f of limpezas) f();
      desenhos.destruir();
      if (document.fullscreenElement === el) document.exitFullscreen?.().catch(() => {});
      try { chart.remove(); } catch { /* ok */ }
      el.classList.remove('ga', 'ga-desenhando', 'ga-na-marca');
      el.innerHTML = '';
    };
  }

  raiz.PrismaGraficoAvancado = { sma, ema, rsi, bollinger, macd, inicioDaSemana, agregar, velasDoArquivo, fechamentoDoArquivo, velasForaDoArquivo, montar, velasIntradiarias, cortarPelaEscala, diaDoTempo, rotuloDeTempo };
  Object.assign(raiz.PrismaGraficoAvancado, { agregarIntra, alinharComparacao, baseDaComparacao,
    estocastico, atr, adx, choppiness, regime, REGIMES, obv, vwap, smaNulos, TIPOS, instanciaNova, instanciaValida, listaDasEscolhas, rotuloDaInstancia, tiposDaBusca });
  Object.assign(raiz.PrismaGraficoAvancado, { distanciaAoSegmento, parteNoPonto, desenhos: criarDesenhos, velaDoDiaEm, pontoNoPainel, PerfilOpcoes, colunasDeOpcoes, emAbertoDoVenc, vencPrincipal, porStrike, perfilDeOpcoes });
})(typeof globalThis !== 'undefined' ? globalThis : window);
