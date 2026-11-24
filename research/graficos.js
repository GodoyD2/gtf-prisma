/* Gráficos da prévia: SVG à mão, sem biblioteca, como o resto do Prisma.
 * Linha (com cursor e dica), barras, mapa (treemap) e miniaturas. */
(function () {
  'use strict';
  const G = (window.Graficos = {});
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  // Lida no elemento quando ele é dado: a faixa escura da home redefine grade, eixo e superfície só nela.
  const css = (nome, el = document.documentElement) => getComputedStyle(el).getPropertyValue(nome).trim();

  function passoBonito(bruto) {
    const p = Math.pow(10, Math.floor(Math.log10(bruto)));
    const f = bruto / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  G.ticks = function (min, max, n = 4) {
    if (!fin(min) || !fin(max)) return [];
    if (min === max) { min -= 1; max += 1; }
    const passo = passoBonito((max - min) / n);
    const ini = Math.floor(min / passo) * passo;
    const out = [];
    for (let v = ini; v <= max + passo * 0.5; v += passo) out.push(Number(v.toFixed(10)));
    return out;
  };

  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  function rotuloData(iso, longo) {
    const m = Number(iso.slice(5, 7)) - 1;
    if (longo === 'anos') return iso.slice(0, 4);
    return longo ? `${MESES[m]}/${iso.slice(2, 4)}` : `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  }

  /*
   * Marcas de evento (página da ação, pedido do dono, 18/11/2026: "como no TradingView", com o quarto tipo e
   * empilhando). `opts.marcas: [{ data, tipo, titulo, link }]` numa faixa própria entre o gráfico e as datas.
   * A data vai para o primeiro pregão nela ou depois dela: o pedido de recuperação da Casas Bahia saiu num
   * domingo e marca a segunda. Marcas a menos de um passo da primeira do grupo viram um grupo; no grupo, uma
   * marca por tipo, empilhadas nesta ordem, com a conta ao lado quando o tipo se repete. `marcas: []` reserva
   * a faixa enquanto o arquivo carrega, para o gráfico não mudar de altura quando ele chega.
   */
  G.MARCAS = {
    fr: { letra: 'F', cor: '--e5', escura: true, nome: 'Fato relevante' },
    res: { letra: 'R', cor: '--e1', nome: 'Resultado' },
    cap: { letra: 'C', cor: '--cmp-5', nome: 'Evento de capital' },
    prov: { letra: 'D', cor: '--e4', nome: 'Provento' },
  };
  const ORDEM_MARCAS = ['fr', 'res', 'cap', 'prov'];
  const R_MARCA = 7.5;
  const PASSO_MARCA = 2 * R_MARCA + 7; // na horizontal: folga para a bolinha da conta não encostar na vizinha
  const PASSO_PILHA = 18;
  const escH = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function gruposDeMarcas(marcas, datas, x) {
    const n = datas.length;
    const indice = (d) => {
      if (!n || !d || d < datas[0] || d > datas[n - 1]) return -1;
      let lo = 0; let hi = n - 1; let r = -1;
      while (lo <= hi) { const md = (lo + hi) >> 1; if (datas[md] >= d) { r = md; hi = md - 1; } else lo = md + 1; }
      return r;
    };
    const evs = marcas.filter((ev) => G.MARCAS[ev.tipo]).map((ev) => ({ ...ev, i: indice(ev.data) })).filter((ev) => ev.i >= 0)
      .sort((a, b) => a.i - b.i || a.data.localeCompare(b.data) || ORDEM_MARCAS.indexOf(a.tipo) - ORDEM_MARCAS.indexOf(b.tipo));
    const grupos = [];
    for (const ev of evs) {
      const g = grupos[grupos.length - 1];
      if (g && x(ev.i) - x(g.i0) < PASSO_MARCA) { g.itens.push(ev); g.i1 = ev.i; } else grupos.push({ i0: ev.i, i1: ev.i, itens: [ev] });
    }
    for (const g of grupos) { g.x = (x(g.i0) + x(g.i1)) / 2; g.tipos = ORDEM_MARCAS.filter((t) => g.itens.some((e) => e.tipo === t)); }
    return grupos;
  }
  /** O texto de uma marca na dica e na lista: o fato relevante leva o nome do tipo; os outros já dizem o que são. */
  G.textoDaMarca = (e) => (e.tipo === 'fr' ? (e.titulo && e.titulo !== 'Fato relevante' ? `Fato relevante: ${e.titulo}` : 'Fato relevante') : e.titulo || G.MARCAS[e.tipo]?.nome || '');

  /* ---------------------------------------------------------------- linha */
  /**
   * opts = { datas, series: [{nome, cor, valores, area, tracejada, largura}], altura,
   *          fmtY(v), fmtDica(v, serie), linhaRef: {valor, rotulo, cor}, faixa: {de, ate},
   *          marcas: [{data, tipo, titulo, link}], aoMarca(grupo) }
   */
  G.linha = function (el, opts) {
    const desenhar = () => {
      const W = Math.max(280, el.clientWidth);
      // 'encher': a altura que o cartão deixou (classe .encher no cartão), com piso.
      const H0 = opts.altura === 'encher' ? Math.max(opts.alturaMin || 220, el.clientHeight) : opts.altura || 280;
      const m = { t: 12, r: 56, b: 26, l: 8 };
      const iw = W - m.l - m.r;
      const n = opts.datas.length;
      const x = (i) => m.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
      const comMarcas = Array.isArray(opts.marcas);
      const grupos = comMarcas ? gruposDeMarcas(opts.marcas, opts.datas, x) : [];
      const pilha = comMarcas ? Math.max(1, ...grupos.map((g) => g.tipos.length)) : 0;
      const FAIXA = comMarcas ? 27 + (pilha - 1) * PASSO_PILHA : 0;
      // Na altura fixa a faixa soma; no 'encher' ela sai de dentro, senão o cartão cresceria a cada desenho.
      const H = opts.altura === 'encher' ? H0 : H0 + FAIXA;
      m.b += FAIXA;
      const ih = H - m.t - m.b;
      let min = Infinity; let max = -Infinity;
      for (const s of opts.series) for (const v of s.valores) if (fin(v)) { if (v < min) min = v; if (v > max) max = v; }
      if (opts.linhaRef && fin(opts.linhaRef.valor)) { min = Math.min(min, opts.linhaRef.valor); max = Math.max(max, opts.linhaRef.valor); }
      if (!fin(min)) { el.innerHTML = '<p class="mudo">Sem dados.</p>'; return; }
      // opts.zero: o eixo começa no zero (quantidade que se compara em proporção, como o em aberto e o descoberto).
      if (opts.zero && min >= 0) min = 0;
      const folga = (max - min) * 0.08 || Math.abs(max) * 0.05 || 1;
      if (!(opts.zero && min === 0)) min -= folga;
      max += folga;
      const tk = G.ticks(min, max, 4).filter((v) => v >= min && v <= max);
      const y = (v) => m.t + ih - ((v - min) / (max - min)) * ih;
      const fmtY = opts.fmtY || ((v) => v.toFixed(2));
      const grade = css('--grade', el);
      const eixo = css('--eixo', el);
      const fundo = css('--surface', el);
      let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">`;
      for (const v of tk) {
        s += `<line x1="${m.l}" x2="${m.l + iw}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="${grade}" stroke-width="1"/>`;
        s += `<text x="${W - m.r + 8}" y="${(y(v) + 4).toFixed(1)}" font-size="11" fill="${eixo}" font-family="Inter, sans-serif">${fmtY(v)}</text>`;
      }
      // rótulos do eixo X: ~5 marcas; mês/ano quando a série passa de ~5 meses, só o ano depois de 6 anos
      const vao = (Date.parse(opts.datas[n - 1]) - Date.parse(opts.datas[0])) / 864e5;
      const longo = vao > 6 * 365 ? 'anos' : vao > 150;
      // Em tela estreita, seis datas se sobrepõem ("mai/26jun/26" no celular): fica com quatro.
      const marcas = W < 480 ? 3 : 5;
      for (let k = 0; k <= marcas; k++) {
        const i = Math.round((k / marcas) * (n - 1));
        const anc = k === 0 ? 'start' : k === marcas ? 'end' : 'middle';
        s += `<text x="${x(i).toFixed(1)}" y="${H - 6}" font-size="11" fill="${eixo}" text-anchor="${anc}" font-family="Inter, sans-serif">${rotuloData(opts.datas[i], longo)}</text>`;
      }
      // Trechos marcados atrás das séries (`faixas: [{ de, ate, cor, dica }]`, índices de `datas`): o P/L dos
      // meses em que um trimestre sequestra o lucro de 12 meses.
      const meio = n > 1 ? iw / (n - 1) / 2 : iw / 2;
      for (const f of opts.faixas || []) {
        const x0 = Math.max(m.l, x(f.de) - meio);
        const x1 = Math.min(m.l + iw, x(f.ate) + meio);
        s += `<rect x="${x0.toFixed(1)}" y="${m.t}" width="${Math.max(1, x1 - x0).toFixed(1)}" height="${ih}" fill="${f.cor}" opacity="${f.opacidade ?? 0.18}">${f.dica ? `<title>${f.dica}</title>` : ''}</rect>`;
        // `rotulo`: o porquê do trecho, escrito em pé dentro dele (o P/L do Ibovespa nos meses sem número). Girado
        // 90°, o corpo da letra fica à DIREITA da linha de base, então a base vai 3,5 px à ESQUERDA do meio; com
        // +3,5 o texto saía metade fora da faixa no celular, onde os 12 meses de 2010 têm 14 px. A letra tem ~8 px.
        if (f.rotulo && x1 - x0 >= 8) s += `<text transform="translate(${((x0 + x1) / 2 - 3.5).toFixed(1)},${m.t + 8}) rotate(90)" font-size="10.5" fill="${eixo}" font-family="Inter, sans-serif">${f.rotulo}</text>`;
      }
      let rotuloRef = '';
      if (opts.linhaRef && fin(opts.linhaRef.valor)) {
        const yy = y(opts.linhaRef.valor).toFixed(1);
        const cor = opts.linhaRef.cor || eixo;
        s += `<line x1="${m.l}" x2="${m.l + iw}" y1="${yy}" y2="${yy}" stroke="${cor}" stroke-width="1.5" stroke-dasharray="5 4"/>`;
        // O rótulo vai POR CIMA das séries, contornado com a cor do fundo: embaixo delas, a série que cruza o
        // começo do gráfico riscava o texto (o P/L do Ibovespa caindo de 17 para 12 em 2010 cortava "Média 12,4").
        if (opts.linhaRef.rotulo) rotuloRef = `<text x="${m.l + 6}" y="${(Number(yy) - 6).toFixed(1)}" font-size="11" font-weight="600" fill="${cor}" stroke="${fundo}" stroke-width="3" stroke-linejoin="round" paint-order="stroke" font-family="Inter, sans-serif">${opts.linhaRef.rotulo}</text>`;
      }
      opts.series.forEach((se, k) => {
        /*
         * Valor vazio QUEBRA a linha (pedido do dono, 15/11/2026): mês sem múltiplo (prejuízo, lucro de
         * 12 meses que não fecha) não pode virar uma reta ligando os dois lados, como a ALLD3 de jul/22
         * a fev/23. Cada trecho tem a sua linha e a sua área; ponto solto entre dois vazios vira pontinho.
         */
        const trechos = [];
        let atual = null;
        se.valores.forEach((v, i) => {
          if (!fin(v)) { atual = null; return; }
          if (!atual) { atual = []; trechos.push(atual); }
          atual.push(i);
        });
        if (!trechos.length) return;
        const fim = trechos[trechos.length - 1][trechos[trechos.length - 1].length - 1];
        const caminho = (t) => t.map((i, j) => `${j ? 'L' : 'M'}${x(i).toFixed(1)},${y(se.valores[i]).toFixed(1)}`).join('');
        if (se.area) {
          const id = `gr${Math.random().toString(36).slice(2, 8)}`;
          s += `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${se.cor}" stop-opacity="${se.areaOpacidade ?? 0.2}"/><stop offset="1" stop-color="${se.cor}" stop-opacity="0"/></linearGradient></defs>`;
          for (const t of trechos) if (t.length > 1) s += `<path d="${caminho(t)}L${x(t[t.length - 1]).toFixed(1)},${m.t + ih}L${x(t[0]).toFixed(1)},${m.t + ih}Z" fill="url(#${id})"${opts.animar ? ' class="g-area"' : ''}/>`;
        }
        const largura = se.largura || (k === 0 ? 2 : 1.5);
        const linhas = trechos.filter((t) => t.length > 1).map(caminho).join('');
        if (linhas) s += `<path d="${linhas}" fill="none" stroke="${se.cor}" stroke-width="${largura}" stroke-linejoin="round" stroke-linecap="round"${se.tracejada ? ' stroke-dasharray="4 4"' : ''}${opts.animar && k === 0 && !se.tracejada ? ' pathLength="1" class="g-traco"' : ''}/>`;
        for (const t of trechos) if (t.length === 1 && t[0] !== fim) s += `<circle cx="${x(t[0]).toFixed(1)}" cy="${y(se.valores[t[0]]).toFixed(1)}" r="${largura}" fill="${se.cor}"/>`;
        if (k === 0) s += `<circle cx="${x(fim).toFixed(1)}" cy="${y(se.valores[fim]).toFixed(1)}" r="3.5" fill="${se.cor}" stroke="${fundo}" stroke-width="2"${opts.animar ? ' class="g-ponto"' : ''}/>`;
      });
      s += rotuloRef;
      if (comMarcas) {
        const y0 = m.t + ih;
        const yPrim = y0 + 6 + R_MARCA + 2;
        const escura = css('--escuro', el);
        s += `<line x1="${m.l}" x2="${m.l + iw}" y1="${(y0 + 0.5).toFixed(1)}" y2="${(y0 + 0.5).toFixed(1)}" stroke="${grade}" stroke-width="1"/>`;
        for (const g of grupos) {
          const cx = g.x.toFixed(1);
          s += `<line x1="${cx}" x2="${cx}" y1="${y0}" y2="${(yPrim - R_MARCA).toFixed(1)}" stroke="${css(G.MARCAS[g.tipos[0]].cor, el)}" stroke-width="1" opacity=".6"/>`;
          g.tipos.forEach((tp, k) => {
            const T = G.MARCAS[tp];
            const cor = css(T.cor, el);
            const yc = yPrim + k * PASSO_PILHA;
            const qt = g.itens.filter((e) => e.tipo === tp).length;
            s += `<circle cx="${cx}" cy="${yc.toFixed(1)}" r="${R_MARCA}" fill="${cor}" stroke="${fundo}" stroke-width="1.5"/>`;
            s += `<text x="${cx}" y="${(yc + 3.4).toFixed(1)}" font-size="9.5" font-weight="700" fill="${T.escura ? escura : '#fff'}" text-anchor="middle" font-family="Inter, sans-serif">${T.letra}</text>`;
            if (qt > 1) {
              const bx = (g.x + R_MARCA * 0.9).toFixed(1);
              const by = yc - R_MARCA * 0.9;
              s += `<circle cx="${bx}" cy="${by.toFixed(1)}" r="5.6" fill="${fundo}" stroke="${cor}" stroke-width="1.2"/>`;
              s += `<text x="${bx}" y="${(by + 2.7).toFixed(1)}" font-size="7.5" font-weight="700" fill="${cor}" text-anchor="middle" font-family="Inter, sans-serif">${qt > 9 ? '9+' : qt}</text>`;
            }
          });
        }
      }
      s += `<line class="cursor" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" stroke="${eixo}" stroke-width="1" stroke-dasharray="3 3" style="display:none"/>`;
      s += opts.series.map((se, k) => `<circle class="ponto p${k}" r="4" fill="${se.cor}" stroke="${fundo}" stroke-width="2" style="display:none"/>`).join('');
      // Com marcas, a área de captura desce até a faixa delas: o ponteiro e o dedo alcançam as marcas.
      s += `<rect x="${m.l}" y="${m.t}" width="${iw}" height="${ih + FAIXA}" fill="transparent" class="captura" style="touch-action:pan-y"/>`;
      s += '</svg><div class="dica"></div>';
      el.innerHTML = s;
      const svg = el.querySelector('svg');
      const dica = el.querySelector('.dica');
      const cursor = svg.querySelector('.cursor');
      const pontos = [...svg.querySelectorAll('.ponto')];
      const cap = svg.querySelector('.captura');
      // O grupo de marcas sob o ponteiro: só na faixa delas, para a dica do preço não mudar no gráfico.
      const grupoEm = (ev, r) => (comMarcas && ev.clientY - r.top > m.t + ih - 2 ? grupos.find((g) => Math.abs(ev.clientX - r.left - g.x) <= PASSO_MARCA / 2) || null : null);
      const mover = (ev) => {
        const r = svg.getBoundingClientRect();
        const px = ev.clientX - r.left;
        const g = grupoEm(ev, r);
        const i = g ? g.i0 : Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / iw) * (n - 1))));
        const xx = g ? g.x : x(i);
        cursor.setAttribute('x1', xx); cursor.setAttribute('x2', xx); cursor.style.display = '';
        cap.style.cursor = g && opts.aoMarca ? 'pointer' : '';
        let topo = Infinity;
        const linhas = [];
        opts.series.forEach((se, k) => {
          const v = se.valores[i];
          if (!fin(v)) { pontos[k].style.display = 'none'; return; }
          pontos[k].setAttribute('cx', x(i)); pontos[k].setAttribute('cy', y(v)); pontos[k].style.display = '';
          topo = Math.min(topo, y(v));
          linhas.push(`<span style="color:${se.cor}">●</span> ${se.nome ? se.nome + ' ' : ''}<b>${(opts.fmtDica || fmtY)(v, se)}</b>`);
        });
        let evHtml = '';
        if (g) {
          const linha = (e) => { const T = G.MARCAS[e.tipo]; return `<div class="ev-linha"><i style="background:var(${T.cor});color:${T.escura ? 'var(--escuro)' : '#fff'}">${T.letra}</i><span><b>${e.data.slice(8, 10)}/${e.data.slice(5, 7)}/${e.data.slice(2, 4)}</b> ${escH(G.textoDaMarca(e))}</span></div>`; };
          evHtml = `<div class="ev">${g.itens.slice(0, 6).map(linha).join('')}${g.itens.length > 6 ? `<div class="ev-mais">e mais ${g.itens.length - 6}${opts.aoMarca ? '; toque para ver todos' : ''}</div>` : ''}</div>`;
        }
        // O porquê do trecho marcado (`faixas[].dica`) vai na própria dica: o retângulo da faixa fica embaixo da
        // área de captura, e o <title> dele não aparecia nem no mouse nem no toque. No mês sem número (o P/L do
        // Ibovespa em 2016) a dica mostrava só a data.
        const fx = g ? null : (opts.faixas || []).find((f) => f.dica && i >= f.de && i <= f.ate);
        dica.innerHTML = `<div style="opacity:.7;margin-bottom:2px">${opts.datas[i].split('-').reverse().join('/')}</div>${linhas.join('<br>')}${fx ? `<div class="dica-faixa">${fx.dica}</div>` : ''}${evHtml}`;
        dica.classList.toggle('com-ev', !!g);
        dica.classList.toggle('com-faixa', !!fx);
        dica.style.display = 'block';
        // A dica é centrada no ponto e não pode passar da borda do gráfico: a meia largura é a medida, não um
        // palpite (com 70 px fixos, a do Ibovespa com a linha sem Petrobras e Vale saía 13 px da tela no celular).
        const meia = Math.min(Math.ceil(dica.offsetWidth / 2), W / 2);
        dica.style.left = `${Math.min(Math.max(xx, meia), W - meia)}px`;
        // Com eventos a dica é alta: nasce do pé do gráfico, logo acima das marcas, e não sai do cartão por cima.
        // Sem valor no mês, vai acima do dedo ou do ponteiro (antes virava "Infinitypx" e caía sobre o eixo).
        dica.style.top = g ? `${m.t + ih - 4}px` : `${Math.max(fin(topo) ? topo : ev.clientY - r.top, 40)}px`;
      };
      const sair = () => { cursor.style.display = 'none'; pontos.forEach((p) => (p.style.display = 'none')); dica.style.display = 'none'; };
      // Ponteiro cobre mouse, toque e caneta: no celular, tocar mostra o valor e arrastar na
      // horizontal percorre a série (touch-action: pan-y deixa a rolagem vertical com a página).
      cap.addEventListener('pointermove', mover);
      cap.addEventListener('pointerdown', mover);
      cap.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') sair(); });
      if (comMarcas && opts.aoMarca) cap.addEventListener('click', (ev) => { const g = grupoEm(ev, svg.getBoundingClientRect()); if (g) opts.aoMarca(g); });
    };
    desenhar();
    return observar(el, desenhar);
  };

  /* ---------------------------------------------------------------- barras */
  /** opts = { categorias, valores, cor, corUltima, altura, fmt(v), fmtEixo(v), destaque: indice } */
  G.barras = function (el, opts) {
    const desenhar = () => {
      const W = Math.max(240, el.clientWidth);
      const H = opts.altura === 'encher' ? Math.max(opts.alturaMin || 180, el.clientHeight) : opts.altura || 200;
      const m = { t: 22, r: 8, b: 24, l: 8 };
      const iw = W - m.l - m.r;
      const ih = H - m.t - m.b;
      const n = opts.valores.length;
      const vals = opts.valores.map((v) => (fin(v) ? v : 0));
      const max = Math.max(0, ...vals);
      const min0 = Math.min(0, ...vals);
      // Barra negativa leva o rótulo embaixo: reserva espaço para ele não encostar no eixo.
      const min = min0 < 0 ? min0 - (max - min0) * 0.16 : 0;
      const y = (v) => m.t + ih - ((v - min) / ((max - min) || 1)) * ih;
      const bw = Math.min(46, (iw / n) * 0.62);
      const fmt = opts.fmt || ((v) => v.toFixed(1));
      // Cabe o número em cima de toda barra até ~44 px por barra; abaixo disso, só na destacada.
      const comNumero = (iw / n) >= 44;
      // Rótulo do eixo a cada `passo` barras, contado do fim: a última sempre tem o seu.
      const passoMin = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / (opts.larguraRotulo || 40)))));
      const passo = opts.passoMultiplo && passoMin > 1 ? Math.ceil(passoMin / opts.passoMultiplo) * opts.passoMultiplo : passoMin;
      const eixo = css('--eixo');
      const tinta = css('--ink-2');
      let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
      s += `<line x1="${m.l}" x2="${m.l + iw}" y1="${y(0)}" y2="${y(0)}" stroke="${css('--line')}"/>`;
      opts.valores.forEach((v, i) => {
        const cx = m.l + (i + 0.5) * (iw / n);
        const destaque = i === (opts.destaque ?? n - 1);
        const cor = !fin(v) ? 'transparent' : v < 0 ? css('--down') : destaque ? (opts.corUltima || opts.cor) : opts.cor;
        const y0 = y(Math.max(0, fin(v) ? v : 0));
        const y1 = y(Math.min(0, fin(v) ? v : 0));
        const h = Math.max(1.5, y1 - y0);
        const rx = Math.min(4, bw / 3);
        s += `<rect class="barra" data-i="${i}" x="${(cx - bw / 2).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${rx.toFixed(1)}" fill="${cor}" opacity="${destaque ? 1 : 0.55}"/>`;
        if (fin(v) && (comNumero || destaque)) s += `<text x="${cx.toFixed(1)}" y="${(v >= 0 ? y0 - 6 : y1 + 13).toFixed(1)}" font-size="11" font-weight="${destaque ? 650 : 500}" fill="${destaque ? css('--ink') : tinta}" text-anchor="middle" font-family="Inter, sans-serif">${fmt(v)}</text>`;
        if ((n - 1 - i) % passo === 0) s += `<text x="${cx.toFixed(1)}" y="${H - 6}" font-size="11" fill="${eixo}" text-anchor="middle" font-family="Inter, sans-serif">${opts.categorias[i]}</text>`;
      });
      // Áreas de toque: a coluna inteira de cada barra, maior que a barra, por cima de tudo.
      const passoX = iw / n;
      opts.valores.forEach((v, i) => { s += `<rect class="alvo" data-i="${i}" x="${(m.l + i * passoX).toFixed(1)}" y="${m.t}" width="${passoX.toFixed(1)}" height="${ih + m.b}" fill="transparent" style="touch-action:pan-y"/>`; });
      s += '</svg><div class="dica"></div>';
      el.innerHTML = s;
      const dica = el.querySelector('.dica');
      const barras = [...el.querySelectorAll('rect.barra')];
      let ativa = -1;
      const mostrar = (i) => {
        if (i === ativa) return;
        ativa = i;
        barras.forEach((b, k) => { const destaque = k === (opts.destaque ?? n - 1); b.setAttribute('opacity', k === i ? 1 : destaque ? 0.85 : 0.4); });
        const v = opts.valores[i];
        dica.textContent = '';
        const cab = document.createElement('div'); cab.style.opacity = '.7'; cab.style.marginBottom = '2px'; cab.textContent = opts.categorias[i];
        const val = document.createElement('b'); val.textContent = fin(v) ? fmt(v) : 'sem dado';
        dica.append(cab, val);
        if (opts.extraDica) { const ex = opts.extraDica(i); if (ex) { const d = document.createElement('div'); d.style.opacity = '.75'; d.textContent = ex; dica.append(d); } }
        const b = barras[i]; const by = Number(b.getAttribute('y'));
        dica.style.display = 'block';
        dica.style.left = `${Math.min(Math.max(m.l + (i + 0.5) * passoX, 60), W - 60)}px`;
        dica.style.top = `${Math.max(fin(v) && v < 0 ? y(0) : by, 34)}px`;
      };
      const sair = () => { ativa = -1; dica.style.display = 'none'; barras.forEach((b, k) => b.setAttribute('opacity', k === (opts.destaque ?? n - 1) ? 1 : 0.55)); };
      const svg = el.querySelector('svg');
      const doEvento = (ev) => { const a = ev.target.closest?.('rect.alvo'); if (a) mostrar(Number(a.dataset.i)); };
      svg.addEventListener('pointermove', doEvento);
      svg.addEventListener('pointerdown', doEvento);
      svg.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') sair(); });
    };
    desenhar();
    return observar(el, desenhar);
  };

  /* ---------------------------------------------------------------- mapa (treemap em dois níveis) */
  function pior(linha, lado) {
    const soma = linha.reduce((a, r) => a + r.area, 0);
    let mx = -Infinity; let mn = Infinity;
    for (const r of linha) { mx = Math.max(mx, r.area); mn = Math.min(mn, r.area); }
    const s2 = soma * soma; const l2 = lado * lado;
    return Math.max((l2 * mx) / s2, s2 / (l2 * mn));
  }
  function quadricular(itens, x, y, w, h) {
    const total = itens.reduce((a, r) => a + r.valor, 0) || 1;
    let resto = itens.map((r) => ({ ...r, area: (r.valor / total) * w * h })).sort((a, b) => b.area - a.area);
    const out = [];
    while (resto.length) {
      const lado = Math.min(w, h);
      let linha = [resto[0]];
      let p = pior(linha, lado);
      let i = 1;
      while (i < resto.length) {
        const nova = linha.concat(resto[i]);
        const np = pior(nova, lado);
        if (np <= p) { linha = nova; p = np; i++; } else break;
      }
      const soma = linha.reduce((a, r) => a + r.area, 0);
      if (w >= h) {
        const lw = soma / h; let yy = y;
        for (const r of linha) { const rh = r.area / lw; out.push({ ...r, x, y: yy, w: lw, h: rh }); yy += rh; }
        x += lw; w -= lw;
      } else {
        const lh = soma / w; let xx = x;
        for (const r of linha) { const rw = r.area / lh; out.push({ ...r, x: xx, y, w: rw, h: lh }); xx += rw; }
        y += lh; h -= lh;
      }
      resto = resto.slice(linha.length);
    }
    return out;
  }
  // Escala em degraus, como a dos mapas de mercado: grafite no zero, vermelho e verde ganhando
  // saturação até o limite (±3% no dia; o mapa da home passa ±6%, ±10% e ±30% na semana, no mês e no
  // ano). As pontas são as cores vivas do site; interpolar direto do neutro dava tons arroxeados.
  const ESCALA = [
    [-1, [224, 71, 79]], [-2 / 3, [176, 62, 74]], [-1 / 3, [127, 63, 75]], [0, [66, 71, 87]],
    [1 / 3, [30, 107, 85]], [2 / 3, [19, 143, 102]], [1, [18, 181, 126]],
  ];
  G.corVariacao = function (v, lim = 0.03) {
    if (!fin(v)) return 'rgb(66,71,87)';
    const x = Math.max(-1, Math.min(1, v / lim));
    for (let i = 0; i < ESCALA.length - 1; i++) {
      const [a, ca] = ESCALA[i];
      const [b, cb] = ESCALA[i + 1];
      if (x >= a && x <= b) {
        const k = (x - a) / (b - a);
        return `rgb(${ca.map((c, j) => Math.round(c + (cb[j] - c) * k)).join(',')})`;
      }
    }
    return 'rgb(66,71,87)';
  };
  /**
   * grupos = [{nome, sub, itens: [{id, valor, cor, rotulo, sub, href, titulo, logo, dica}]}]
   * Cada grupo é um setor, com cabeçalho (nome e `sub`, a variação dele) quando cabe. Os blocos têm 2 px
   * de vão e canto arredondado; `dica` é o HTML do balão que acompanha o ponteiro (o `title` nativo
   * demorava a aparecer e não mostrava logo nem cor).
   */
  /** Degraus do mapa: área mínima, ticker (t) e variação (s) em px, e o logo do degrau. */
  const DEGRAUS_MAPA = [
    { c: 'g', area: 16000, t: 17, s: 13.5, logo: 34 },
    { c: 'm', area: 6000, t: 14, s: 12, logo: 28 },
    { c: '', area: 0, t: 12, s: 11, logo: 22 },
    { c: 'p', area: 0, t: 9.5, s: 9, logo: 0 },
  ];
  /**
   * Um bloco do mapa: o degrau de texto que cabe, se a variação cabe e o lado do logo (0: sem logo). `logoPequeno`
   * (o cartão da home com `legivel`, 22/11/2026): logo de 16 px nos blocos médios, onde o de 22 não cabe; sem ele,
   * com 84 empresas no cartão só as 14 maiores tinham logo.
   */
  function arrumarBloco(f, w, h, logoPequeno = false) {
    // Tipografia que cabe: o maior degrau em que o ticker cabe na largura e o texto na altura.
    // Ticker que não cabe nem no menor some (fica na dica), em vez de aparecer cortado.
    const area = w * h;
    const rot = String(f.rotulo || '');
    // Primeiro o degrau em que cabem o ticker e a variação; sem nenhum, o que cabe só o ticker. A variação também
    // na largura (22/11/2026): sem isso o "-13,3%" da AMD saía cortado no bloco estreito do celular.
    const cabeTicker = (d) => area >= d.area && rot.length * d.t * 0.68 + 8 <= w && d.t * 1.2 + 4 <= h;
    const cabeSub = (d) => !!(f.sub && d.s && h >= d.t * 1.2 + d.s * 1.2 + 10 && String(f.sub).length * d.s * 0.62 + 8 <= w);
    const deg = DEGRAUS_MAPA.find((d) => cabeTicker(d) && cabeSub(d)) || DEGRAUS_MAPA.find(cabeTicker) || null;
    // Em pé (só no cartão da home, 22/11/2026, "bote um pouco mais"): bloco alto e estreito em que o ticker deitado não
    // cabe leva o ticker de lado, de baixo para cima, sem variação nem logo. Era o que segurava o mapa do Ibovespa em 26
    // empresas na tela larga: o RAIL3 ficava com 30 x 94 px, e o ticker deitado pede 40 de largura.
    if (!deg && logoPequeno && h > w) {
      const emPe = DEGRAUS_MAPA.find((d) => area >= d.area && rot.length * d.t * 0.68 + 8 <= h && d.t * 1.2 + 4 <= w);
      if (emPe) return { deg: emPe, sub: false, lin: false, logo: 0, emPe: true };
    }
    const altTexto = deg ? deg.t * 1.2 : 0;
    let sub = !!deg && cabeSub(deg);
    // Logo em dois tamanhos só, e só com folga em volta: o do degrau, ou o menor quando o bloco é
    // largo e baixo (B3SA3 ao lado de ITSA4). Pedido do dono (16/11/2026): logo também nos blocos menores.
    const tamanhos = f.logo && deg && deg.logo ? [deg.logo, 22, ...(logoPequeno ? [16] : [])] : [];
    const encaixar = (comSub) => {
      const altTotal = altTexto + (comSub ? deg.s * 1.2 + 2 : 0);
      const lado = tamanhos.find((l) => h >= altTotal + l + (l < 22 ? 10 : 18) && w >= l + (l < 22 ? 12 : 20)) || 0;
      // Sem altura para o logo em cima, mas com largura: logo ao lado do texto.
      const largTexto = deg ? Math.max(rot.length * deg.t * 0.68, comSub ? String(f.sub).length * deg.s * 0.62 : 0) : 0;
      const aoLado = lado || !tamanhos.length ? 0 : [22, ...(logoPequeno ? [16] : [])].find((l) => h >= Math.max(l, altTotal) + (l < 22 ? 6 : 10) && w >= largTexto + l + 7 + (l < 22 ? 8 : 14)) || 0;
      return { lin: !!aoLado, logo: lado || aoLado };
    };
    let lg = encaixar(sub);
    // No cartão da home (`logoPequeno`), bloco médio em que o logo não cabe junto com a variação fica com logo e nome
    // (o dono pediu "nome e logo da grande maioria"): a variação continua na cor do bloco e no balão.
    if (logoPequeno && sub && !lg.logo && tamanhos.length) { const semSub = encaixar(false); if (semSub.logo) { sub = false; lg = semSub; } }
    return { deg, sub, ...lg };
  }
  /** Os setores e, dentro de cada um, os blocos, com o que cabe em cada bloco (`arrumarBloco`). */
  function arranjar(grupos, W, H, logoPequeno = false) {
    const setores = []; const blocos = [];
    for (const b of quadricular(grupos.map((g) => ({ ...g, valor: g.itens.reduce((a, r) => a + r.valor, 0) })), 0, 0, W, H)) {
      const gx = b.x + 3; const gy = b.y + 3; const gw = b.w - 6; const gh = b.h - 6;
      if (gw < 4 || gh < 4) continue;
      const cab = gw > 92 && gh > 74 ? 22 : 0;
      const st = { nome: b.nome, sub: b.sub, gx, gy, gw, cab, blocos: [] };
      setores.push(st);
      for (const f of quadricular(b.itens, gx, gy + cab, gw, gh - cab)) {
        const x = f.x + 1; const y = f.y + 1; const w = f.w - 2; const h = f.h - 2;
        if (w < 2 || h < 2) continue;
        const bloco = { f, x, y, w, h, ...arrumarBloco(f, w, h, logoPequeno) };
        st.blocos.push(bloco); blocos.push(bloco);
      }
    }
    return { setores, blocos };
  }
  /*
   * `legivel` (o cartão do mapa da home, do Ibovespa, do S&P 500 e do Nasdaq-100, pedidos do dono em 22/11/2026): só as N maiores, com N o maior em
   * que TODOS os blocos mostram o ticker, pela mesma régua do desenho e no tamanho de agora (muda com a tela). Logo e
   * variação, onde couberem. A régua mudou três vezes no mesmo dia, pelo que o dono viu:
   *   1. variação em 90% dos blocos e logo em 80% dos que têm: 12 a 23 empresas ("aí eu acho que vc aloprou.. dá pra
   *      colocar mais empresas aí");
   *   2. ticker em 85% dos blocos: 36 a 84 empresas, com um bloco em sete sem nome ("eu preciso saber AO MENOS, o nome
   *      de todos os quadrados.. se n, n tem lógica colocar");
   *   3. ticker em todos.
   * A conta não piora sempre junto com N (o arranjo muda a cada empresa a mais): a busca vai de 1 em 1 e para depois
   * de 15 tentativas seguidas sem todos os nomes.
   */
  function soOsLegiveis(grupos, W, H) {
    const todos = grupos.flatMap((g) => g.itens).sort((a, b) => b.valor - a.valor);
    const comAs = (n) => { const fica = new Set(todos.slice(0, n)); return grupos.map((g) => ({ ...g, itens: g.itens.filter((f) => fica.has(f)) })).filter((g) => g.itens.length); };
    const todosComNome = (n) => { const { blocos } = arranjar(comAs(n), W, H, true); return blocos.length === n && blocos.every((x) => x.deg); };
    if (todosComNome(todos.length)) return grupos;
    let melhor = 1;
    for (let n = 2, falhas = 0; n < todos.length && falhas < 15; n++) {
      if (todosComNome(n)) { melhor = n; falhas = 0; } else falhas++;
    }
    return comAs(melhor);
  }
  G.mapa = function (el, grupos, { legivel = false, aoDesenhar = null } = {}) {
    let itens = [];
    const total = grupos.reduce((a, g) => a + g.itens.length, 0);
    const desenhar = () => {
      const W = el.clientWidth;
      const H = el.clientHeight || 380;
      const { setores, blocos } = arranjar(legivel ? soOsLegiveis(grupos, W, H) : grupos, W, H, legivel);
      let html = '';
      itens = [];
      for (const st of setores) {
        if (st.cab) html += `<div class="tm-cab" style="left:${st.gx.toFixed(1)}px;top:${st.gy.toFixed(1)}px;width:${st.gw.toFixed(1)}px"><span>${st.nome}</span>${st.sub || ''}</div>`;
        for (const { f, x, y, w, h, deg, sub, lin, logo, emPe } of st.blocos) {
          html += `<a class="tm-no ${deg ? deg.c : 'p'}${lin ? ' lin' : ''}" data-k="${itens.length}" href="${f.href || '#'}" aria-label="${f.titulo || f.rotulo || ''}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;background:${f.cor}">${logo ? `<img src="${f.logo}" alt="" loading="lazy" style="width:${logo}px;height:${logo}px;border-radius:${Math.round(logo * 0.26)}px">` : ''}${deg ? `<div class="tm-txt${emPe ? ' em-pe' : ''}"><b>${f.rotulo}</b>${sub ? `<span>${f.sub}</span>` : ''}</div>` : ''}</a>`;
          itens.push(f);
        }
      }
      el.innerHTML = `${html}<div class="tm-dica" role="tooltip"></div>`;
      if (aoDesenhar) aoDesenhar({ mostrados: blocos.length, total });
    };
    const mover = (ev) => {
      const dica = el.querySelector('.tm-dica');
      const a = ev.target.closest ? ev.target.closest('.tm-no') : null;
      const f = a ? itens[Number(a.dataset.k)] : null;
      if (!dica) return;
      if (!f || !f.dica) { dica.style.display = 'none'; return; }
      if (dica.dataset.k !== a.dataset.k) { dica.innerHTML = f.dica; dica.dataset.k = a.dataset.k; }
      dica.style.display = 'block';
      const r = el.getBoundingClientRect();
      const dw = dica.offsetWidth; const dh = dica.offsetHeight;
      let x = ev.clientX - r.left + 16; let y = ev.clientY - r.top + 16;
      if (x + dw > r.width - 6) x = ev.clientX - r.left - dw - 16;
      if (y + dh > r.height - 6) y = ev.clientY - r.top - dh - 16;
      dica.style.left = `${Math.max(6, x)}px`;
      dica.style.top = `${Math.max(6, y)}px`;
    };
    const sair = () => { const d = el.querySelector('.tm-dica'); if (d) d.style.display = 'none'; };
    el.addEventListener('mousemove', mover);
    el.addEventListener('mouseleave', sair);
    desenhar();
    const parar = observar(el, desenhar);
    return () => { parar(); el.removeEventListener('mousemove', mover); el.removeEventListener('mouseleave', sair); };
  };

  /* ---------------------------------------------------------------- miniaturas (string SVG) */
  G.spark = function (valores, { w = 96, h = 28, cor = null, area = true } = {}) {
    const v = valores.filter(fin);
    if (v.length < 2) return '';
    const min = Math.min(...v); const max = Math.max(...v);
    const c = cor || (v[v.length - 1] >= v[0] ? css('--up') : css('--down'));
    const pts = v.map((y, i) => `${((i / (v.length - 1)) * (w - 2) + 1).toFixed(1)},${(h - 2 - ((y - min) / ((max - min) || 1)) * (h - 4)).toFixed(1)}`);
    const id = `sp${Math.random().toString(36).slice(2, 8)}`;
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${area ? `<defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".22"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><path d="M${pts.join('L')}L${w - 1},${h}L1,${h}Z" fill="url(#${id})"/>` : ''}<path d="M${pts.join('L')}" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  };

  /** partes = [{valor, cor}] */
  G.rosca = function (partes, { tam = 132, esp = 14, centro = '' } = {}) {
    const total = partes.reduce((a, p) => a + p.valor, 0) || 1;
    const r = (tam - esp) / 2; const cx = tam / 2; const cy = tam / 2;
    const circ = 2 * Math.PI * r;
    let acum = 0;
    let s = `<svg width="${tam}" height="${tam}" viewBox="0 0 ${tam} ${tam}"><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${css('--surface-3')}" stroke-width="${esp}"/>`;
    for (const p of partes) {
      if (!p.valor) continue;
      const len = (p.valor / total) * circ;
      s += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${p.cor}" stroke-width="${esp}" stroke-dasharray="${Math.max(0, len - 2).toFixed(2)} ${(circ - len + 2).toFixed(2)}" stroke-dashoffset="${(-acum).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"/>`;
      acum += len;
    }
    s += '</svg>';
    return `<div style="position:relative;width:${tam}px;height:${tam}px">${s}<div style="position:absolute;inset:0;display:grid;place-items:center;text-align:center">${centro}</div></div>`;
  };

  /* Redesenha quando o contêiner muda de largura ou de altura. A altura só muda sozinha no mapa e no
     gráfico de `altura: 'encher'`, que ocupam a altura da linha da grade (o desenho fica fora do fluxo,
     então redesenhar não mexe na altura de novo). */
  function observar(el, fn) {
    if (!('ResizeObserver' in window)) return () => {};
    let largura = el.clientWidth;
    let altura = el.clientHeight;
    let fila = null;
    const ro = new ResizeObserver(() => {
      if (Math.abs(el.clientWidth - largura) < 2 && Math.abs(el.clientHeight - altura) < 2) return;
      largura = el.clientWidth;
      altura = el.clientHeight;
      cancelAnimationFrame(fila);
      fila = requestAnimationFrame(fn);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }

  /* ================================================================ peças ilustradas (v2) */
  const ESPECTRO = ['#7A5AF0', '#2450F0', '#1E9BF0', '#12A89D', '#E8A23A', '#EF6B4D'];
  G.ESPECTRO = ESPECTRO;

  /** Medidor em semicírculo: zonas coloridas, ponteiro no valor. */
  G.medidor = function (valor, { min = 0, max = 4, zonas = [], tam = 168, centro = '', sub = '' } = {}) {
    const cx = tam / 2; const cy = tam * 0.6; const r = tam * 0.4; const esp = tam * 0.075;
    const ang = (v) => 180 - ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * 180;
    const pt = (a, rr = r) => [cx + rr * Math.cos((a * Math.PI) / 180), cy - rr * Math.sin((a * Math.PI) / 180)];
    const arco = (a1, a2, cor) => { const [x1, y1] = pt(a1); const [x2, y2] = pt(a2); return `<path d="M${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 0 1 ${x2.toFixed(1)},${y2.toFixed(1)}" stroke="${cor}" stroke-width="${esp}" fill="none" stroke-linecap="butt"/>`; };
    let s = `<svg width="${tam}" height="${(tam * 0.74).toFixed(0)}" viewBox="0 0 ${tam} ${(tam * 0.74).toFixed(0)}" aria-hidden="true">`;
    s += arco(180, 0, css('--fundo-2'));
    let de = min;
    for (const z of zonas) { s += arco(ang(de), ang(z.ate), z.cor); de = z.ate; }
    if (fin(valor)) {
      const a = ang(valor);
      const [px, py] = pt(a, r - esp * 0.2);
      s += `<line x1="${cx}" y1="${cy}" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}" stroke="${css('--tinta')}" stroke-width="2.5" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="5" fill="${css('--tinta')}"/>`;
    }
    s += `<text x="${cx}" y="${(cy + tam * 0.12).toFixed(1)}" text-anchor="middle" font-family="Archivo, Inter, sans-serif" font-weight="700" font-size="${(tam * 0.12).toFixed(0)}" fill="${css('--tinta')}">${centro}</text>`;
    if (sub) s += `<text x="${cx}" y="${(cy + tam * 0.21).toFixed(1)}" text-anchor="middle" font-family="Inter, sans-serif" font-size="${(tam * 0.068).toFixed(0)}" fill="${css('--tinta-3')}">${sub}</text>`;
    return `${s}</svg>`;
  };

  /** Régua de um múltiplo: faixa mínimo-máximo de 5 anos, mediana e o valor de hoje. HTML. */
  G.regua = function ({ min, max, mediana, atual, fmt = (v) => v.toFixed(1) }) {
    if (![min, max, atual].every(fin) || max <= min) return '';
    const lo = Math.min(min, atual); const hi = Math.max(max, atual);
    const x = (v) => `${(((v - lo) / (hi - lo)) * 100).toFixed(1)}%`;
    return `<div class="regua">
      <div class="regua-trilho"></div>
      ${fin(mediana) ? `<div class="regua-mediana" style="left:${x(mediana)}"><span>mediana ${fmt(mediana)}</span></div>` : ''}
      <div class="regua-atual" style="left:${x(atual)}"><b>${fmt(atual)}</b></div>
      <div class="regua-pontas"><span>${fmt(lo)}</span><span>${fmt(hi)}</span></div>
    </div>`;
  };

  /** Minibarras (SVG): o último em destaque, rótulo só nele. */
  // `todos`: toda barra cheia e com o valor (comparação de poucas barras, não série no tempo).
  G.miniBarras = function (valores, { w = 230, h = 74, cor = null, rotulos = [], fmt = (v) => v.toFixed(1), todos = false } = {}) {
    const vals = valores.map((v) => (fin(v) ? v : 0));
    if (!vals.length) return '';
    const mx = Math.max(0, ...vals); const mn = Math.min(0, ...vals);
    const topo = 16; const pe = rotulos.length ? 14 : 2;
    const ih = h - topo - pe;
    const y = (v) => topo + ih - ((v - mn) / ((mx - mn) || 1)) * ih;
    const n = vals.length; const passo = w / n; const bw = Math.min(22, passo * 0.62);
    const c = cor || css('--cobalto');
    let s = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">`;
    vals.forEach((v, i) => {
      const cx = passo * (i + 0.5); const ult = todos || i === n - 1;
      const y0 = y(Math.max(0, v)); const y1 = y(Math.min(0, v));
      const fill = v < 0 ? css('--baixa') : c;
      s += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1.5, y1 - y0).toFixed(1)}" rx="3" fill="${fill}" opacity="${ult ? 1 : 0.32}"/>`;
      if (ult && fin(valores[i])) {
        // Rótulo largo ("337,3 bi") na última barra saía cortado pela borda: encosta à direita.
        const txt = fmt(valores[i]); const larg = String(txt).length * 6.6;
        const dentro = cx + larg / 2 > w - 2; const antes = cx - larg / 2 < 2;
        // Negativa: abaixo da barra, ou acima do zero quando embaixo já está o rótulo do eixo (o -459 mi da Aura).
        const yr = v >= 0 ? y0 - 5 : rotulos.length && y1 + 12 > h - pe - 1 ? y(0) - 5 : y1 + 12;
        s += `<text x="${(dentro ? w - 2 : antes ? 2 : cx).toFixed(1)}" y="${yr.toFixed(1)}" text-anchor="${dentro ? 'end' : antes ? 'start' : 'middle'}" font-family="Inter, sans-serif" font-size="11" font-weight="650" fill="${css('--tinta')}">${txt}</text>`;
      }
      if (rotulos[i]) s += `<text x="${cx.toFixed(1)}" y="${h - 2}" text-anchor="middle" font-family="Inter, sans-serif" font-size="9.5" fill="${css('--tinta-4')}">${rotulos[i]}</text>`;
    });
    return `${s}</svg>`;
  };

  /** Anel de progresso (SVG). */
  G.anel = function (frac, { tam = 76, esp = 9, cor = null, centro = '' } = {}) {
    const r = (tam - esp) / 2; const c = 2 * Math.PI * r; const f = Math.max(0, Math.min(1, frac || 0));
    return `<svg width="${tam}" height="${tam}" viewBox="0 0 ${tam} ${tam}" aria-hidden="true"><circle cx="${tam / 2}" cy="${tam / 2}" r="${r}" fill="none" stroke="${css('--fundo-2')}" stroke-width="${esp}"/><circle cx="${tam / 2}" cy="${tam / 2}" r="${r}" fill="none" stroke="${cor || css('--cobalto')}" stroke-width="${esp}" stroke-linecap="round" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${tam / 2} ${tam / 2})"/><text x="${tam / 2}" y="${tam / 2 + 5}" text-anchor="middle" font-family="Archivo, Inter, sans-serif" font-weight="700" font-size="${(tam * 0.22).toFixed(0)}" fill="${css('--tinta')}">${centro}</text></svg>`;
  };

  /** A luz que entra no prisma e sai decomposta: um feixe branco, o prisma e um raio por item. */
  function prismaSvg(x, y, k = 1, id = 'pz') {
    return `<defs>
      <linearGradient id="${id}-e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5468ff"/><stop offset="1" stop-color="#1c2585"/></linearGradient>
      <linearGradient id="${id}-d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#93a6ff"/><stop offset="1" stop-color="#3048d6"/></linearGradient>
      <linearGradient id="${id}-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#161a4a"/><stop offset="1" stop-color="#27318a"/></linearGradient>
    </defs><g transform="translate(${x} ${y}) scale(${k})">
      <path d="M0 -46 L-40 30 L-6 8 Z" fill="url(#${id}-e)"/><path d="M-40 30 L-6 8 L14 30 Z" fill="url(#${id}-b)"/><path d="M0 -46 L40 30 L14 30 L-6 8 Z" fill="url(#${id}-d)"/>
      <path d="M0 -46 L-6 8" stroke="#fff" stroke-opacity=".8" stroke-width="1"/><path d="M-6 8 L14 30" stroke="#fff" stroke-opacity=".25" stroke-width=".8"/>
    </g>`;
  }
  G.prismaSvg = prismaSvg;

  /** Prisma da ação: seis fatores em raios do espectro; comprimento = percentil. Fundo escuro. */
  G.leque = function (itens, { w = 380, h = 270 } = {}) {
    const px = 92; const py = h / 2 + 6; const n = itens.length;
    const id = `lq${Math.random().toString(36).slice(2, 7)}`;
    let s = `<svg width="100%" viewBox="0 0 ${w} ${h}" role="img" aria-label="Fatores da ação">`;
    s += `<defs><linearGradient id="${id}-f" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".95"/></linearGradient>`;
    itens.forEach((it, i) => { s += `<linearGradient id="${id}-r${i}" x1="0" x2="1"><stop offset="0" stop-color="${it.cor}" stop-opacity="1"/><stop offset="1" stop-color="${it.cor}" stop-opacity=".25"/></linearGradient>`; });
    s += '</defs>';
    s += `<path d="M0 ${py - 1} L${px - 12} ${py - 1.6} L${px - 12} ${py + 1.6} L0 ${py + 1} Z" fill="url(#${id}-f)"/>`;
    const sx = px + 14; const sy = py + 4;
    /*
     * Rótulos: cada um na ponta do seu raio; dois raios vizinhos de comprimento parecido punham "Risco
     * baixo" em cima de "Momento". Os que se sobrepõem descem (ou sobem, no pé do desenho) o necessário.
     */
    const pos = itens.map((it, i) => {
      const a = ((-36 + (72 * i) / Math.max(1, n - 1)) * Math.PI) / 180;
      const v = Math.max(0, Math.min(100, fin(it.valor) ? it.valor : 0));
      const L = 56 + (v / 100) * (w - sx - 150);
      return { x: sx + L * Math.cos(a) + 9, y: sy + L * Math.sin(a), larg: Math.max(30, String(it.nome).length * 6.2) };
    });
    const ALT = 28;
    for (let i = 1; i < pos.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = pos[i]; const b = pos[j];
        if (a.x < b.x + b.larg && b.x < a.x + a.larg && Math.abs(a.y - b.y) < ALT) a.y = b.y + (a.y >= b.y ? ALT : -ALT);
      }
    }
    for (let i = pos.length - 1; i > 0; i--) if (pos[i].y + 16 > h - 2) { const d = pos[i].y + 16 - (h - 2); pos[i].y -= d; for (let j = i - 1; j >= 0; j--) if (pos[j].x < pos[i].x + pos[i].larg && pos[i].x < pos[j].x + pos[j].larg && pos[i].y - pos[j].y < ALT) pos[j].y = pos[i].y - ALT; }
    itens.forEach((it, i) => {
      const a = ((-36 + (72 * i) / Math.max(1, n - 1)) * Math.PI) / 180;
      const v = Math.max(0, Math.min(100, fin(it.valor) ? it.valor : 0));
      const L = 56 + (v / 100) * (w - sx - 150);
      const ex = sx + L * Math.cos(a); const ey = sy + L * Math.sin(a);
      const nx = -Math.sin(a); const ny = Math.cos(a);
      const w0 = 1.2; const w1 = 7;
      s += `<path class="raio" style="--i:${i}" d="M${(sx + nx * w0).toFixed(1)},${(sy + ny * w0).toFixed(1)} L${(ex + nx * w1).toFixed(1)},${(ey + ny * w1).toFixed(1)} L${(ex - nx * w1).toFixed(1)},${(ey - ny * w1).toFixed(1)} L${(sx - nx * w0).toFixed(1)},${(sy - ny * w0).toFixed(1)} Z" fill="url(#${id}-r${i})"/>`;
      s += `<circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="3.2" fill="${it.cor}"/>`;
      const lx = pos[i].x; const ly = pos[i].y;
      s += `<text x="${lx.toFixed(1)}" y="${(ly - 1).toFixed(1)}" font-family="Inter, sans-serif" font-size="11" fill="#aab1c8">${it.nome}</text>`;
      s += `<text x="${lx.toFixed(1)}" y="${(ly + 13).toFixed(1)}" font-family="Archivo, Inter, sans-serif" font-weight="700" font-size="13" fill="#fff">${fin(it.valor) ? Math.round(it.valor) : '—'}</text>`;
    });
    s += prismaSvg(px, py, 0.62, id);
    return `${s}</svg>`;
  };

  /** O dia decomposto: o feixe entra no prisma e sai em um raio por setor, com a variação. */
  G.diaDecomposto = function (setores, { w = 600, h = 400 } = {}) {
    const px = 170; const py = h / 2 + 8; const n = setores.length;
    const id = `dd${Math.random().toString(36).slice(2, 7)}`;
    let s = `<svg width="100%" viewBox="0 0 ${w} ${h}" role="img" aria-label="Variação dos setores no dia">`;
    s += `<defs><linearGradient id="${id}-f" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="1"/></linearGradient>`;
    setores.forEach((x, i) => { const c = ESPECTRO[i % ESPECTRO.length]; s += `<linearGradient id="${id}-r${i}" x1="0" x2="1"><stop offset="0" stop-color="${c}" stop-opacity=".95"/><stop offset="1" stop-color="${c}" stop-opacity=".12"/></linearGradient>`; });
    s += '</defs>';
    s += `<path class="feixe" d="M0 ${py - 1.5} L${px - 22} ${py - 2.5} L${px - 22} ${py + 2.5} L0 ${py + 1.5} Z" fill="url(#${id}-f)"/>`;
    const sx = px + 18; const sy = py + 4; const fimX = w - 168;
    setores.forEach((x, i) => {
      const t = n > 1 ? i / (n - 1) : 0.5;
      const ey = 26 + t * (h - 52);
      const larg = 2 + Math.sqrt(x.peso || 0.05) * 22;
      s += `<path class="raio" style="--i:${i}" d="M${sx},${sy - 1} L${fimX},${(ey - larg / 2).toFixed(1)} L${fimX},${(ey + larg / 2).toFixed(1)} L${sx},${sy + 1} Z" fill="url(#${id}-r${i})"/>`;
      const cor = x.d1 > 0.0005 ? '#4fd49c' : x.d1 < -0.0005 ? '#ff8589' : '#c3c8da';
      s += `<text class="rot" style="--i:${i}" x="${fimX + 12}" y="${(ey + 4).toFixed(1)}" font-family="Inter, sans-serif" font-size="12.5" fill="#cdd2e3">${x.nome}</text>`;
      s += `<text class="rot" style="--i:${i}" x="${w - 4}" y="${(ey + 4).toFixed(1)}" text-anchor="end" font-family="Archivo, Inter, sans-serif" font-weight="700" font-size="13" fill="${cor}">${x.txt}</text>`;
    });
    s += prismaSvg(px, py, 1.05, id);
    return `${s}</svg>`;
  };

  G.redesenharTudo = () => window.dispatchEvent(new Event('prisma:tema'));
})();
