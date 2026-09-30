/* =============================================================================
   THE LINK · CARTEIRAS — gerador de APRESENTAÇÃO (.pptx)
   -----------------------------------------------------------------------------
   Dois modelos, montados a partir da "nova carteira" da aba Montar Carteira:
     • "dividendos"  → foco em renda recorrente (usa o DY% de cada ação)
     • "valorizacao" → foco em ganho de capital (usa o Up% de cada ação)

   Layout 16:9 (10 × 5.625 in). Slides claros (#FAFAFA) com um slide escuro de
   destaque no meio. Documento white-label: sem logo, endereço ou marca.

   Expõe window.TheLinkPPTX.generate(model, kind).
   ========================================================================== */
window.TheLinkPPTX = (() => {
  "use strict";

  /* ------------------------------------------------------------ paleta ---- */
  const C = {
    bg:       "FAFAFA",
    panel:    "FFFFFF",
    ink:      "161616",
    body:     "4A4F5C",
    muted:    "7A8090",
    navy:     "262955",
    line:     "D8DCE3",
    lineSoft: "ECEEF2",
    accent:   "0091FF",
    accentLt: "66BCFF",
    coral:    "E86A66",
    darkInk:  "0F1128",
  };
  // rampa da rosca / barras: azul primário → navy → azuis claros (do deck de referência)
  const RAMP = [
    "0091FF", "262955", "1B1E40", "1A4A8B", "1065B8",
    "007FE0", "47B0FF", "66BCFF", "A8DAFF", "D1EBFF",
    "5C6BA8", "8E97B8",
  ];

  // classes de ativo são poucas — cores bem separadas para não confundir a leitura
  const CLASS_RAMP = ["0091FF", "262955", "66BCFF", "1065B8", "A8DAFF", "5C6BA8", "1B1E40", "8E97B8"];

  const F = "Arial";               // fonte do tema do deck de referência (sempre disponível)
  const W = 10, H = 5.625;         // polegadas
  const M = 0.4583;                // margem lateral (grade do deck de referência)
  const CW = W - M * 2;            // 9.0833

  /* ---------------------------------------------------------- formatos ---- */
  const nf = (n, d) => (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: d ?? 0, maximumFractionDigits: d ?? 0 });
  const brl = (n) => "R$ " + nf(n, 2);
  const brl0 = (n) => "R$ " + nf(Math.round(Number(n) || 0), 0);
  const pct = (n) => nf(n, 1).replace(/,0$/, "") + "%";
  const pct2 = (n) => nf(n, 2) + "%";
  const dateBR = (iso) => {
    const p = String(iso || "").split("-");
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : "";
  };
  const todayBR = () => {
    const d = new Date();
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  };
  function moneyShort(v) {
    v = Number(v) || 0;
    if (v >= 1e6) {
      const m = v / 1e6;
      return "R$ " + nf(m, m < 10 ? 1 : 0).replace(/,0$/, "") + (m >= 2 ? " MILHÕES" : " MILHÃO");
    }
    if (v >= 1e3) return "R$ " + nf(Math.round(v / 1e3), 0) + " MIL";
    return brl0(v);
  }
  const trunc = (s, n) => { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  // Resumo para o slide: a tese completa vai no PDF; aqui entra só a abertura.
  // Preferência 1: fechar numa frase inteira. 2: cortar em fim de palavra.
  // Nunca no meio da palavra, que é o que dá aspecto de texto quebrado.
  const resumo = (s, n) => {
    s = String(s == null ? "" : s).trim();
    if (s.length <= n) return s;
    const corte = s.slice(0, n);
    const frase = Math.max(corte.lastIndexOf(". "), corte.lastIndexOf("! "), corte.lastIndexOf("? "));
    if (frase > n * 0.45) return corte.slice(0, frase + 1);
    const palavra = corte.lastIndexOf(" ");
    return (palavra > 0 ? corte.slice(0, palavra) : corte).replace(/[\s,;:—-]+$/, "") + "…";
  };

  /* ------------------------------------------------------ chrome comum ---- */
  function newSlide(pres, dark) {
    const s = pres.addSlide();
    s.background = { color: dark ? C.darkInk : C.bg };
    if (dark && window.THELINK_DECK_BG) {
      s.addImage({ data: window.THELINK_DECK_BG, x: 0, y: 0, w: W, h: H });
    }
    return s;
  }
  function header(s, eyebrow, page, total, dark) {
    const col = dark ? "FFFFFF" : C.muted;
    s.addText(String(eyebrow || "").toUpperCase(), {
      x: M, y: 0.4583, w: CW - 1.0, h: 0.2083, fontFace: F, fontSize: 9, bold: true,
      color: col, valign: "middle", margin: 0,
    });
    if (page) {
      s.addText(`${String(page).padStart(2, "0")} / ${String(total).padStart(2, "0")}`, {
        x: W - M - 1.0, y: 0.4583, w: 1.0, h: 0.2083, fontFace: F, fontSize: 9, bold: true,
        color: col, align: "right", valign: "middle", margin: 0,
      });
    }
  }
  // kicker azul + título 23pt; `accentTail` sai em azul. Devolve o y do conteúdo.
  function title(s, kicker, head, accentTail, dark) {
    s.addText(String(kicker || "").toUpperCase(), {
      x: M, y: 0.7580, w: CW, h: 0.2083, fontFace: F, fontSize: 9, bold: true,
      color: dark ? C.accentLt : C.accent, valign: "middle", margin: 0,
    });
    const runs = [{ text: String(head || "").toUpperCase(), options: { color: dark ? "FFFFFF" : C.ink } }];
    if (accentTail) runs.push({ text: String(accentTail).toUpperCase(), options: { color: C.accent } });
    s.addText(runs, {
      x: M, y: 1.0288, w: CW, h: 0.3491, fontFace: F, fontSize: 23, bold: true,
      valign: "middle", margin: 0,
    });
    return 1.4635; // topo do conteúdo (mesma régua do deck de referência)
  }
  function rule(s, y, x, w, color, alpha) {
    const o = { x: x == null ? M : x, y, w: w == null ? CW : w, h: 0.0052 };
    o.fill = alpha ? { color: color || "FFFFFF", transparency: alpha } : { color: color || C.line };
    o.line = { color: color || C.line, width: 0 };
    s.addShape("rect", o);
  }
  const CARD_SHADOW = () => ({ type: "outer", blur: 5, offset: 1.5, angle: 90, color: C.darkInk, opacity: 0.08 });
  function card(s, x, y, w, h) {
    s.addShape("roundRect", {
      x, y, w, h, rectRadius: 0.08,
      fill: { color: C.panel }, line: { color: C.line, width: 0.5 },
      shadow: CARD_SHADOW(),
    });
  }

  /* ============================================================ SLIDE 1 === */
  // logos no topo direito da capa (posição do deck de referência), alinhados à direita
  function coverLogos(s, logos) {
    if (!logos || !logos.length) return;
    const H_MAX = 0.42, W_MAX = 2.05, GAP = 0.26;
    const boxes = logos.slice(0, 3).map((l) => {
      const ratio = Number(l.ratio) > 0 ? Number(l.ratio) : 3;
      let h = H_MAX, w = h * ratio;
      if (w > W_MAX) { w = W_MAX; h = w / ratio; }
      return { data: l.data, w, h };
    });
    const totalW = boxes.reduce((a, b) => a + b.w, 0) + GAP * (boxes.length - 1);
    let x = W - M - totalW;
    const midY = 0.4426 + 0.21;                    // mesma linha do eyebrow
    boxes.forEach((b, i) => {
      s.addImage({ data: b.data, x, y: midY - b.h / 2, w: b.w, h: b.h });
      if (i < boxes.length - 1) {
        const sepX = x + b.w + GAP / 2;
        s.addShape("rect", { x: sepX, y: midY - 0.13, w: 0.008, h: 0.26, fill: { color: C.line }, line: { color: C.line, width: 0 } });
      }
      x += b.w + GAP;
    });
  }

  function slideCover(pres, m, cfg) {
    const s = newSlide(pres);
    const cli = (m.client && m.client.name) || "";
    const ref = (m.client && m.client.refDate) ? dateBR(m.client.refDate) : todayBR();
    coverLogos(s, m.logos);

    const nLogos = (m.logos || []).length;
    s.addText("RENDA VARIÁVEL · PROPOSTA DE ALOCAÇÃO", {
      x: M, y: 0.4426, w: nLogos ? CW - (nLogos * 2.05 + 0.4) : CW, h: 0.2241,
      fontFace: F, fontSize: 9, bold: true, color: C.accent, valign: "middle", margin: 0,
    });
    s.addText([cli || "CLIENTE", ref].filter(Boolean).join(" - ").toUpperCase(), {
      x: M, y: 0.7920, w: CW, h: 0.2083, fontFace: F, fontSize: 9, bold: true,
      color: C.muted, valign: "middle", margin: 0,
    });

    // título gigante 44pt em 3 linhas, entrelinha apertada (72%)
    s.addText([
      { text: cfg.coverL1 + "\n", options: { color: C.ink } },
      { text: cfg.coverL2 + "\n", options: { color: C.accent } },
      { text: `PARA ${moneyShort(m.investTotal)}`, options: { color: C.ink } },
    ], {
      x: M, y: 1.3512, w: 8.7, h: 1.876, fontFace: F, fontSize: 44, bold: true,
      lineSpacingMultiple: 0.78, valign: "middle", margin: 0,
    });

    s.addText(cfg.coverSub, {
      x: M, y: 3.2889, w: 7.6, h: 0.771, fontFace: F, fontSize: 12,
      color: C.body, valign: "top", margin: 0, lineSpacingMultiple: 1.24,
    });

    // KPIs
    rule(s, 4.2968);
    const cols = [
      { x: 0.4583, w: 3.0554 },
      { x: 3.7412, w: 2.7748 },
      { x: 6.7689, w: 3.0499 },
    ];
    [3.4859, 6.5136].forEach((x) => {
      s.addShape("rect", { x, y: 4.3020, w: 0.0052, h: 0.8648, fill: { color: C.line }, line: { color: C.line, width: 0 } });
    });
    cfg.kpis.slice(0, 3).forEach((k, i) => {
      const c = cols[i];
      s.addText(String(k.label).toUpperCase(), {
        x: c.x, y: 4.5103, w: c.w, h: 0.2083, fontFace: F, fontSize: 9,
        color: C.muted, valign: "middle", margin: 0,
      });
      s.addText(k.value, {
        x: c.x, y: 4.7708, w: c.w, h: 0.4166, fontFace: F, fontSize: 29, bold: true,
        color: k.color || C.navy, valign: "middle", margin: 0,
      });
    });
    return s;
  }

  /* ============================================================ SLIDE 2 === */
  // Nenhum ativo fica de fora. Cabem 14 na página da rosca; o resto continua nos
  // slides seguintes, em duas colunas, até acabar a carteira.
  const PESOS_P1 = 14, PESOS_COL = 14;
  const legendaPesos = (m) => m.next.slice().sort((a, b) => b.weight - a.weight)
    .map((r, i) => ({ label: r.ticker || r.name, weight: r.weight, value: r.value, extra: r.upside, color: RAMP[i % RAMP.length] }));
  function paginasPesos(m) {
    const n = legendaPesos(m).length;
    return n <= PESOS_P1 ? 1 : 1 + Math.ceil((n - PESOS_P1) / (PESOS_COL * 2));
  }

  // Desenha um bloco de tabela (ticker · peso · valor [· extra]) a partir de x.
  // `larg` é a largura total do bloco; as colunas se ajustam dentro dela.
  function blocoPesos(s, itens, cfg, x, larg, top, bottom, compacto) {
    const withExtra = !!cfg.weightsExtraCol && !compacto;
    const cV = { w: compacto ? 1.05 : 1.32 }, cP = { w: compacto ? 0.56 : 0.6667 };
    const cE = { w: 1.12 };
    const fim = x + larg;
    cE.x = fim - cE.w;
    cV.x = (withExtra ? cE.x : fim) - cV.w - (withExtra ? 0.10 : 0);
    cP.x = cV.x - cP.w - 0.06;
    const tkX = x + 0.27;
    const hy = top - 0.25;

    s.addText("PESO", { x: cP.x, y: hy, w: cP.w, h: 0.1929, fontFace: F, fontSize: 8, bold: true, color: C.muted, align: "right", valign: "middle", margin: 0 });
    s.addText("VALOR", { x: cV.x, y: hy, w: cV.w, h: 0.1929, fontFace: F, fontSize: 8, bold: true, color: C.muted, align: "right", valign: "middle", margin: 0 });
    if (withExtra) s.addText(cfg.weightsExtraCol, { x: cE.x, y: hy, w: cE.w, h: 0.1929, fontFace: F, fontSize: 8, bold: true, color: C.muted, align: "right", valign: "middle", margin: 0 });
    rule(s, hy - 0.24, x, larg, C.line);

    const step = Math.min(0.40103, (bottom - top) / Math.max(1, itens.length));
    const fs = step < 0.22 ? 8 : step < 0.30 ? 9.5 : 11;
    itens.forEach((l, i) => {
      const y = top + i * step;
      const q = Math.min(0.146, step * 0.6);
      s.addShape("rect", { x, y: y + (step - q) / 2, w: q, h: q, fill: { color: l.color }, line: { color: l.color, width: 0 } });
      s.addText(trunc(l.label, compacto ? 12 : 14), { x: tkX, y, w: cP.x - tkX - 0.08, h: step, fontFace: F, fontSize: fs, bold: true, color: C.ink, valign: "middle", margin: 0 });
      s.addText(pct(l.weight), { x: cP.x, y, w: cP.w, h: step, fontFace: F, fontSize: fs, color: C.ink, align: "right", valign: "middle", margin: 0 });
      s.addText(brl0(l.value), { x: cV.x, y, w: cV.w, h: step, fontFace: F, fontSize: fs, color: C.body, align: "right", valign: "middle", margin: 0 });
      if (withExtra) {
        s.addText(l.extra > 0 ? "+" + pct(l.extra) : "·", {
          x: cE.x, y, w: cE.w, h: step, fontFace: F, fontSize: fs, bold: true,
          color: l.extra > 0 ? C.accent : C.muted, align: "right", valign: "middle", margin: 0,
        });
      }
      if (i) rule(s, y - step * 0.02, x, larg, C.lineSoft);
    });
    return { endY: top + itens.length * step, tkX, cP, cV, cE, withExtra };
  }

  function slidesWeights(pres, m, cfg, primeiraPagina, total) {
    const legend = legendaPesos(m);
    const paginas = paginasPesos(m);
    const primeira = legend.slice(0, paginas > 1 ? PESOS_P1 : legend.length);
    const resto = legend.slice(primeira.length);

    // ---- página 1: rosca + tabela à direita ----
    const s = newSlide(pres);
    header(s, cfg.brandLine + " · COMPOSIÇÃO" + (paginas > 1 ? " (1/" + paginas + ")" : ""), primeiraPagina, total);
    title(s, "PESOS DA CARTEIRA", `COMO ${moneyShort(m.investTotal)} SÃO `, "ALOCADOS");

    s.addChart(pres.ChartType.doughnut,
      [{ name: "Alocação", labels: legend.map((l) => l.label), values: legend.map((l) => Math.max(0.001, l.weight)) }],
      {
        x: 0.30, y: 1.90, w: 3.45, h: 3.45,
        chartColors: legend.map((l) => l.color),
        holeSize: 55, showLegend: false, showValue: false, showTitle: false,
        dataBorder: { pt: 1.5, color: C.bg },
      });

    const bx = 4.0417, larg = (cfg.weightsExtraCol ? 9.54 : 9.5418) - bx;
    const b = blocoPesos(s, primeira, cfg, bx, larg, 1.9531, 5.30, false);
    // o total só fecha na última página, quando todos os ativos já foram listados
    if (paginas === 1) {
      rule(s, b.endY, bx, larg, C.line);
      s.addText("TOTAL", { x: b.tkX, y: b.endY + 0.04, w: b.cP.x - b.tkX - 0.08, h: 0.26, fontFace: F, fontSize: 9.5, bold: true, color: C.navy, valign: "middle", margin: 0 });
      s.addText(brl0(m.investTotal), { x: b.cV.x, y: b.endY + 0.04, w: b.cV.w, h: 0.26, fontFace: F, fontSize: 9.5, bold: true, color: C.accent, align: "right", valign: "middle", margin: 0 });
      if (b.withExtra && cfg.weightsExtraTotal != null) {
        s.addText("+" + pct(cfg.weightsExtraTotal), { x: b.cE.x, y: b.endY + 0.04, w: b.cE.w, h: 0.26, fontFace: F, fontSize: 9.5, bold: true, color: C.accent, align: "right", valign: "middle", margin: 0 });
      }
      return 1;
    }

    // ---- páginas seguintes: duas colunas, sem rosca ----
    const porPagina = PESOS_COL * 2;
    for (let p = 0; p * porPagina < resto.length; p++) {
      const fatia = resto.slice(p * porPagina, (p + 1) * porPagina);
      const s2 = newSlide(pres);
      header(s2, cfg.brandLine + " · COMPOSIÇÃO (" + (p + 2) + "/" + paginas + ")", primeiraPagina + p + 1, total);
      title(s2, "PESOS DA CARTEIRA", "CONTINUAÇÃO DA ", "COMPOSIÇÃO");
      const gap = 0.42, cw = (CW - gap) / 2;
      const meio = Math.ceil(fatia.length / 2);
      const ultima = (p + 1) * porPagina >= resto.length;
      const b1 = blocoPesos(s2, fatia.slice(0, meio), cfg, M, cw, 1.9531, 5.30, true);
      if (fatia.length > meio) blocoPesos(s2, fatia.slice(meio), cfg, M + cw + gap, cw, 1.9531, 5.30, true);
      if (ultima) {
        const ty = 5.36;
        rule(s2, ty, M, CW, C.line);
        s2.addText("TOTAL DA CARTEIRA", { x: M, y: ty + 0.04, w: 3.0, h: 0.24, fontFace: F, fontSize: 9.5, bold: true, color: C.navy, valign: "middle", margin: 0 });
        s2.addText(brl0(m.investTotal), { x: W - M - 2.0, y: ty + 0.04, w: 2.0, h: 0.24, fontFace: F, fontSize: 9.5, bold: true, color: C.accent, align: "right", valign: "middle", margin: 0 });
      }
      void b1;
    }
    return paginas;
  }

  /* ====================================================== SLIDE (classes) === */
  // Quanto da carteira está em cada classe de ativo. Só aparece quando o cliente
  // tem mais de uma classe (renda variável + renda fixa, por exemplo).
  function slideClasses(pres, m, cfg, page, total) {
    const s = newSlide(pres);
    header(s, cfg.brandLine + " · DIVISÃO DE ATIVOS", page, total);
    title(s, "VISÃO GERAL DA CARTEIRA", "COMO O CAPITAL ESTÁ ", "DIVIDIDO");

    const invT = Number(m.investTotal) || 0;
    const totW = cfg.classes.reduce((a, b) => a + b.weight, 0) || 1;
    const rows = cfg.classes.map((c, i) => ({
      label: c.label || c.cls,
      weight: c.weight / totW * 100,
      value: invT * c.weight / totW,
      color: CLASS_RAMP[i % CLASS_RAMP.length],
    }));

    s.addChart(pres.ChartType.doughnut,
      [{ name: "Classes", labels: rows.map((r) => r.label), values: rows.map((r) => Math.max(0.001, r.weight)) }],
      {
        x: 0.30, y: 1.75, w: 3.6, h: 3.6,
        chartColors: rows.map((r) => r.color),
        holeSize: 55, showLegend: false, showValue: false, showTitle: false,
        dataBorder: { pt: 1.5, color: C.bg },
      });

    // tabela alinhada: classe · % da carteira · R$
    const tx = 4.20, rsX = W - M, pctX = tx + (rsX - tx) * 0.62;
    let ly = 1.95;
    s.addText("CLASSE", { x: tx + 0.30, y: ly, w: 2.2, h: 0.2, fontFace: F, fontSize: 8, color: C.muted, valign: "middle", margin: 0 });
    s.addText("% DA CARTEIRA", { x: pctX - 1.6, y: ly, w: 1.6, h: 0.2, fontFace: F, fontSize: 8, color: C.muted, align: "right", valign: "middle", margin: 0 });
    s.addText("R$ TOTAL", { x: rsX - 1.6, y: ly, w: 1.6, h: 0.2, fontFace: F, fontSize: 8, color: C.muted, align: "right", valign: "middle", margin: 0 });
    ly += 0.26;
    rule(s, ly, tx, rsX - tx, C.line);
    ly += 0.16;

    const step = Math.min(0.52, (5.05 - ly) / Math.max(1, rows.length));
    rows.forEach((r) => {
      s.addShape("roundRect", { x: tx, y: ly + step / 2 - 0.075, w: 0.15, h: 0.15, rectRadius: 0.03, fill: { color: r.color }, line: { color: r.color, width: 0 } });
      s.addText(trunc(r.label, 26), { x: tx + 0.30, y: ly, w: 2.4, h: step, fontFace: F, fontSize: 11.5, color: C.ink, valign: "middle", margin: 0 });
      s.addText(pct(r.weight), { x: pctX - 1.6, y: ly, w: 1.6, h: step, fontFace: F, fontSize: 12, bold: true, color: C.ink, align: "right", valign: "middle", margin: 0 });
      s.addText(brl0(r.value), { x: rsX - 1.6, y: ly, w: 1.6, h: step, fontFace: F, fontSize: 10, color: C.body, align: "right", valign: "middle", margin: 0 });
      ly += step;
    });
    rule(s, ly + 0.04, tx, rsX - tx, C.line);
    s.addText("TOTAL", { x: tx + 0.30, y: ly + 0.10, w: 2.4, h: 0.26, fontFace: F, fontSize: 10, bold: true, color: C.navy, valign: "middle", margin: 0 });
    s.addText(brl0(invT), { x: rsX - 1.6, y: ly + 0.10, w: 1.6, h: 0.26, fontFace: F, fontSize: 10, bold: true, color: C.accent, align: "right", valign: "middle", margin: 0 });
    return s;
  }

  /* ============================================================ SLIDE 3 === */
  // Slide escuro de destaque: número gigante + tabela da métrica
  // Nenhum pagador fica de fora: acima de RENDA_POR_SLIDE a tabela continua no
  // slide seguinte, com o mesmo destaque de yield da carteira à esquerda.
  const RENDA_POR_SLIDE = 18;
  const paginasMetric = (cfg) => Math.max(1, Math.ceil((cfg.metricRows || []).length / RENDA_POR_SLIDE));

  function slidesMetric(pres, m, cfg, primeiraPagina, total) {
    const paginas = paginasMetric(cfg);
    for (let p = 0; p < paginas; p++) slideMetric(pres, m, cfg, primeiraPagina + p, total, p, paginas);
    return paginas;
  }

  function slideMetric(pres, m, cfg, page, total, idx, paginas) {
    idx = idx || 0; paginas = paginas || 1;
    const s = newSlide(pres, true);
    const cont = paginas > 1 ? ` (${idx + 1}/${paginas})` : "";
    header(s, cfg.brandLine + " · " + cfg.metricEyebrow + cont, page, total, true);

    const rows = (cfg.metricRows || []).slice(idx * RENDA_POR_SLIDE, (idx + 1) * RENDA_POR_SLIDE);
    const agg = cfg.metricAgg;

    // ------- coluna esquerda -------
    s.addText(cfg.metricBigLabel.toUpperCase(), {
      x: M, y: 1.4549, w: 3.6667, h: 0.2083, fontFace: F, fontSize: 9, bold: true,
      color: C.accentLt, valign: "middle", margin: 0,
    });
    s.addText(pct2(agg.rate), {
      x: M, y: 1.8299, w: 3.6667, h: 0.96, fontFace: F, fontSize: 74, bold: true,
      color: C.accent, valign: "middle", margin: 0, lineSpacingMultiple: 0.7,
    });
    s.addText(cfg.metricNote, {
      x: M, y: 2.9565, w: 3.4334, h: 0.55, fontFace: F, fontSize: 11,
      color: "FFFFFF", valign: "top", margin: 0, lineSpacingMultiple: 1.3,
    });
    rule(s, 3.6128, M, 3.3333, "FFFFFF", 84);
    cfg.metricKpis.slice(0, 2).forEach((k, i) => {
      const y = 3.8940 + i * 0.4532;
      s.addText(String(k.label).toUpperCase(), {
        x: M, y, w: 2.2, h: 0.2241, fontFace: F, fontSize: 10, color: "FFFFFF", valign: "middle", margin: 0,
      });
      s.addText(k.value, {
        x: 2.55, y: y - 0.0885, w: 1.42, h: 0.3491, fontFace: F, fontSize: 16, bold: true,
        color: "FFFFFF", align: "right", valign: "middle", margin: 0,
      });
    });

    // ------- tabela à direita -------
    const cA = 4.2917, cR = 6.1146, cRw = 1.0315, cAl = 7.1458, cAlw = 1.1460, cP = 8.2812, cPw = 1.2605;
    const tw = cP + cPw - cA;
    const hy = 1.4549;
    s.addText("ATIVO", { x: cA, y: hy, w: 1.6, h: 0.19, fontFace: F, fontSize: 8, bold: true, color: "FFFFFF", valign: "middle", margin: 0 });
    s.addText(cfg.metricColRate, { x: cR, y: hy, w: cRw, h: 0.19, fontFace: F, fontSize: 8, bold: true, color: "FFFFFF", align: "right", valign: "middle", margin: 0 });
    s.addText(cfg.metricColAlloc || "ALOCAÇÃO", { x: cAl, y: hy, w: cAlw, h: 0.19, fontFace: F, fontSize: 8, bold: true, color: "FFFFFF", align: "right", valign: "middle", margin: 0 });
    s.addText(cfg.metricColProj, { x: cP, y: hy, w: cPw, h: 0.19, fontFace: F, fontSize: 8, bold: true, color: "FFFFFF", align: "right", valign: "middle", margin: 0 });
    rule(s, hy + 0.24, cA, tw, "FFFFFF", 78);

    const top = hy + 0.32, bottom = 4.98;
    const shown = rows;                       // todos os ativos que pagam entram aqui
    const hidden = 0;
    const step = Math.min(0.335, (bottom - top) / (shown.length + 1));
    const fs = step < 0.19 ? 7.5 : step < 0.26 ? 9 : 10;
    shown.forEach((r, i) => {
      const y = top + i * step;
      s.addText(trunc(r.ticker, 12), { x: cA, y, w: 1.6, h: step, fontFace: F, fontSize: fs, bold: true, color: "FFFFFF", valign: "middle", margin: 0 });
      s.addText(r.rate > 0 ? pct(r.rate) : "·", { x: cR, y, w: cRw, h: step, fontFace: F, fontSize: fs, bold: true, color: r.rate > 0 ? C.accentLt : C.muted, align: "right", valign: "middle", margin: 0 });
      s.addText(r.colAlloc, { x: cAl, y, w: cAlw, h: step, fontFace: F, fontSize: fs, color: "FFFFFF", align: "right", valign: "middle", margin: 0 });
      s.addText(r.rate > 0 ? r.colProj : "·", { x: cP, y, w: cPw, h: step, fontFace: F, fontSize: fs, color: r.rate > 0 ? "FFFFFF" : C.muted, align: "right", valign: "middle", margin: 0 });
      if (i) rule(s, y, cA, tw, "FFFFFF", 90);
    });
    const ty = top + shown.length * step;
    if (idx < paginas - 1) return s;          // total fecha só na última página
    rule(s, ty, cA, tw, "FFFFFF", 78);
    s.addText("CARTEIRA", { x: cA, y: ty + 0.03, w: 1.6, h: step, fontFace: F, fontSize: fs, bold: true, color: "FFFFFF", valign: "middle", margin: 0 });
    s.addText(pct2(agg.rate), { x: cR, y: ty + 0.03, w: cRw, h: step, fontFace: F, fontSize: fs, bold: true, color: C.accent, align: "right", valign: "middle", margin: 0 });
    s.addText(cfg.metricTotAlloc, { x: cAl, y: ty + 0.03, w: cAlw, h: step, fontFace: F, fontSize: fs, bold: true, color: "FFFFFF", align: "right", valign: "middle", margin: 0 });
    s.addText(cfg.metricTotProj, { x: cP, y: ty + 0.03, w: cPw, h: step, fontFace: F, fontSize: fs, bold: true, color: "FFFFFF", align: "right", valign: "middle", margin: 0 });
    if (hidden > 0) {
      s.addText(`+ ${hidden} posição(ões) não listada(s)`, {
        x: cA, y: ty + step + 0.06, w: tw, h: 0.2, fontFace: F, fontSize: 8,
        color: C.accentLt, align: "right", valign: "middle", margin: 0,
      });
    }
    return s;
  }

  /* ================================================ SLIDE (valorização) === */
  // Slide escuro da carteira de ações: os CRITÉRIOS que montaram a carteira.
  // Nada de projeção — mostra a disciplina de alocação, com os números reais.
  function slideCriteria(pres, m, cfg, page, total) {
    const s = newSlide(pres, true);
    header(s, cfg.brandLine + " · CRITÉRIOS", page, total, true);

    // ------- coluna esquerda: a maior posição como medida de concentração -------
    s.addText(cfg.multiClasse ? "MAIOR POSIÇÃO EM AÇÕES" : "MAIOR POSIÇÃO INDIVIDUAL", {
      x: M, y: 1.4549, w: 3.6667, h: 0.2083, fontFace: F, fontSize: 9, bold: true,
      color: C.accentLt, valign: "middle", margin: 0,
    });
    s.addText(pct(cfg.maxPos), {
      x: M, y: 1.8299, w: 3.6667, h: 0.96, fontFace: F, fontSize: 74, bold: true,
      color: C.accent, valign: "middle", margin: 0, lineSpacingMultiple: 0.7,
    });
    s.addText(cfg.multiClasse
      ? "Nenhuma ação pesa mais do que isso dentro da parcela em ações. A carteira não depende do acerto em um único nome."
      : "Nenhuma ação pesa mais do que isso. A carteira não depende do acerto em um único nome.", {
      x: M, y: 2.9565, w: 3.4334, h: 0.7, fontFace: F, fontSize: 11,
      color: "FFFFFF", valign: "top", margin: 0, lineSpacingMultiple: 1.3,
    });
    rule(s, 3.7128, M, 3.3333, "FFFFFF", 84);
    [{ label: "Posições", value: String(m.next.length) },
     { label: cfg.multiClasse ? "Em renda variável" : "Setores diferentes",
       value: cfg.multiClasse ? pct(cfg.rvWeight) : String(cfg.sectors.length) }].forEach((k, i) => {
      const y = 3.9940 + i * 0.4532;
      s.addText(String(k.label).toUpperCase(), {
        x: M, y, w: 2.2, h: 0.2241, fontFace: F, fontSize: 10, color: "FFFFFF", valign: "middle", margin: 0,
      });
      s.addText(k.value, {
        x: 2.55, y: y - 0.0885, w: 1.42, h: 0.3491, fontFace: F, fontSize: 16, bold: true,
        color: "FFFFFF", align: "right", valign: "middle", margin: 0,
      });
    });

    // ------- coluna direita: as regras e o valor atual da carteira -------
    const cA = 4.2917, cL = 7.0, cLw = 1.20, cV = 8.32, cVw = 1.22;
    const tw = cV + cVw - cA;
    const hy = 1.4549;
    s.addText("REGRA DE ALOCAÇÃO", { x: cA, y: hy, w: 2.6, h: 0.19, fontFace: F, fontSize: 8, bold: true, color: "FFFFFF", valign: "middle", margin: 0 });
    s.addText("LIMITE", { x: cL, y: hy, w: cLw, h: 0.19, fontFace: F, fontSize: 8, bold: true, color: "FFFFFF", align: "right", valign: "middle", margin: 0 });
    s.addText(cfg.multiClasse ? "NAS AÇÕES" : "NESTA CARTEIRA", { x: cV, y: hy, w: cVw, h: 0.19, fontFace: F, fontSize: 8, bold: true, color: "FFFFFF", align: "right", valign: "middle", margin: 0 });
    rule(s, hy + 0.24, cA, tw, "FFFFFF", 78);

    const rows = cfg.rules;
    const top = hy + 0.44;
    const step = Math.min(0.62, (4.92 - top) / Math.max(1, rows.length));
    rows.forEach((r, i) => {
      const y = top + i * step;
      s.addText(r.label, { x: cA, y, w: 2.6, h: step * 0.55, fontFace: F, fontSize: 10, bold: true, color: "FFFFFF", valign: "middle", margin: 0 });
      s.addText(r.hint, { x: cA, y: y + step * 0.42, w: 2.7, h: step * 0.4, fontFace: F, fontSize: 8, color: C.accentLt, valign: "middle", margin: 0 });
      // se a carteira não cumpre a regra, o deck não afirma o limite (mostra "—").
      // O analista já é avisado pelo painel de Validação — o cliente vê só o fato.
      s.addText(r.ok ? r.limit : "—", { x: cL, y, w: cLw, h: step * 0.6, fontFace: F, fontSize: 10, color: "FFFFFF", align: "right", valign: "middle", margin: 0 });
      s.addText(r.actual, { x: cV, y, w: cVw, h: step * 0.6, fontFace: F, fontSize: 12, bold: true, color: r.ok ? C.accent : "FFFFFF", align: "right", valign: "middle", margin: 0 });
      if (i) rule(s, y - step * 0.06, cA, tw, "FFFFFF", 90);
    });
    return s;
  }

  /* ================================================ SLIDE (valorização) === */
  // O que esperar e como a carteira é acompanhada — o contraponto honesto de
  // uma carteira de ações: sem promessa de retorno, com disciplina explícita.
  function slideFollowUp(pres, m, cfg, page, total) {
    const s = newSlide(pres);
    header(s, cfg.brandLine + " · ACOMPANHAMENTO", page, total);
    const y0 = title(s, "O QUE ESPERAR", "COMO ESTA CARTEIRA É ", "ACOMPANHADA");

    const items = cfg.followUp;
    const gap = 0.22;
    const colW = (CW - gap * 2) / 3;
    const cardH = Math.min(2.15, 5.20 - y0);
    items.slice(0, 3).forEach((it, i) => {
      const x = M + i * (colW + gap);
      card(s, x, y0, colW, cardH);
      s.addShape("rect", { x: x + 0.20, y: y0 + 0.22, w: 0.30, h: 0.035, fill: { color: C.accent }, line: { color: C.accent, width: 0 } });
      s.addText(String(it.title).toUpperCase(), {
        x: x + 0.20, y: y0 + 0.36, w: colW - 0.40, h: 0.44, fontFace: F, fontSize: 11.5, bold: true,
        color: C.ink, valign: "top", margin: 0, lineSpacingMultiple: 1.1,
      });
      s.addText(it.text, {
        x: x + 0.20, y: y0 + 0.86, w: colW - 0.40, h: cardH - 1.06, fontFace: F, fontSize: 9.2,
        color: C.body, valign: "top", margin: 0, lineSpacingMultiple: 1.28,
      });
    });
    s.addText(cfg.followUpNote, {
      x: M, y: y0 + cardH + 0.16, w: CW, h: 0.34, fontFace: F, fontSize: 8.5,
      color: C.muted, valign: "top", margin: 0, lineSpacingMultiple: 1.2,
    });
    return s;
  }

  /* ============================================================ SLIDE 4 === */
  function slideSectors(pres, m, cfg, page, total) {
    const s = newSlide(pres);
    header(s, cfg.brandLine + " · SETORES E LEITURA", page, total);
    const y0 = title(s, cfg.sectorsKicker, cfg.sectorsTitle, cfg.sectorsTitleAccent);

    // barras à esquerda (bloco centrado verticalmente quando há poucos setores)
    const bars = cfg.sectors.slice(0, 7);
    const barMax = 2.55, maxV = Math.max(...bars.map((b) => b.weight), 1);
    const availH = 5.30 - y0;
    const step = Math.min(0.60, availH / Math.max(1, bars.length));
    const barTop = y0 + Math.max(0, (availH - step * bars.length) / 2);
    bars.forEach((b, i) => {
      const y = barTop + i * step;
      s.addText(`${trunc(b.setor, 26)}  ·  ${trunc(b.tickers.join(", "), 24)}`, {
        x: M, y, w: 3.35, h: 0.20, fontFace: F, fontSize: 9, color: C.ink, valign: "middle", margin: 0,
      });
      s.addShape("rect", { x: M, y: y + 0.225, w: barMax, h: 0.075, fill: { color: C.lineSoft }, line: { color: C.lineSoft, width: 0 } });
      const bw = Math.max(0.06, barMax * (b.weight / maxV));
      s.addShape("rect", { x: M, y: y + 0.225, w: bw, h: 0.075, fill: { color: RAMP[i % RAMP.length] }, line: { color: RAMP[i % RAMP.length], width: 0 } });
      s.addText(pct(b.weight), {
        x: M + barMax + 0.12, y: y + 0.05, w: 0.72, h: 0.24, fontFace: F, fontSize: 11,
        bold: true, color: C.navy, align: "right", valign: "middle", margin: 0,
      });
    });

    // cards de leitura à direita
    const rx = 5.1875, rw = W - M - rx;
    const reads = cfg.readings.slice(0, 3);
    const gap = 0.14;
    const cardH = Math.min(1.24, (5.30 - y0 - gap * (reads.length - 1)) / Math.max(1, reads.length));
    reads.forEach((r, i) => {
      const y = y0 + i * (cardH + gap);
      card(s, rx, y, rw, cardH);
      s.addText(String(r.title).toUpperCase(), {
        x: rx + 0.18, y: y + 0.10, w: rw - 0.36, h: 0.20, fontFace: F, fontSize: 8.5, bold: true,
        color: r.warn ? C.coral : C.accent, valign: "middle", margin: 0,
      });
      s.addText(r.text, {
        x: rx + 0.18, y: y + 0.32, w: rw - 0.36, h: cardH - 0.42, fontFace: F, fontSize: 9,
        color: C.body, valign: "top", margin: 0, lineSpacingMultiple: 1.22,
      });
    });
    return s;
  }

  /* ============================================================ SLIDE 5 === */
  // Nenhuma tese fica de fora: acima de TESES_POR_SLIDE a lista continua no slide seguinte.
  const TESES_POR_SLIDE = 10;
  const paginasTeses = (m) => Math.max(1, Math.ceil(teseItems(m).length / TESES_POR_SLIDE));
  const teseItems = (m) => m.next.filter((r) => r.reason).slice().sort((a, b) => b.weight - a.weight);

  function slidesTheses(pres, m, cfg, primeiraPagina, total) {
    const todas = teseItems(m);
    if (!todas.length) return 0;
    const paginas = Math.ceil(todas.length / TESES_POR_SLIDE);
    for (let p = 0; p < paginas; p++) {
      slideTheses(pres, m, cfg, primeiraPagina + p, total,
        todas.slice(p * TESES_POR_SLIDE, (p + 1) * TESES_POR_SLIDE), p, paginas);
    }
    return paginas;
  }

  function slideTheses(pres, m, cfg, page, total, items, idx, paginas) {
    const s = newSlide(pres);
    const cont = paginas > 1 ? ` (${idx + 1}/${paginas})` : "";
    header(s, cfg.brandLine + " · " + cfg.thesesEyebrow + cont, page, total);
    const y0 = title(s, cfg.thesesKicker, cfg.thesesTitle, cfg.thesesTitleAccent);

    const gap = 0.30;
    const colW = (CW - gap) / 2;
    const perCol = Math.ceil(items.length / 2);
    const itemH = Math.min(0.86, (5.30 - y0) / Math.max(1, perCol));

    // Quanto de tese cabe na caixa, medido pela caixa e não por um número fixo:
    // com 4 ações sobra espaço, com 10 aperta. Sem isso o texto vaza do slide.
    const FS = 8.5, ENTRE = 1.18;
    const alturaTexto = itemH - 0.30;
    const linhas = Math.max(1, Math.floor(alturaTexto / (FS * ENTRE / 72)));
    const porLinha = Math.floor(colW * 72 / (FS * 0.52));   // largura média do glifo na Arial
    const orcamento = Math.max(80, Math.floor(linhas * porLinha * 0.94));

    items.forEach((it, i) => {
      const c = Math.floor(i / perCol), r = i % perCol;
      const x = M + c * (colW + gap);
      const y = y0 + r * itemH;
      s.addText([
        { text: it.ticker, options: { bold: true, color: C.ink, fontSize: 10.5 } },
        { text: `   ${trunc(it.name, 20)}`, options: { color: C.muted, fontSize: 8.5 } },
        { text: `   ${pct(it.weight)}`, options: { color: C.accent, fontSize: 9.5, bold: true } },
      ], { x, y, w: colW, h: 0.21, fontFace: F, valign: "middle", margin: 0 });
      s.addText(resumo(it.reason, orcamento), {
        x, y: y + 0.21, w: colW, h: itemH - 0.30, fontFace: F, fontSize: 8.5,
        color: C.body, valign: "top", margin: 0, lineSpacingMultiple: 1.18,
      });
    });
    return s;
  }

  /* =========================================================== leituras === */
  function buildReadings(m, kind, sectors, metricRows, agg) {
    const isDiv = kind === "dividendos";
    const out = [];
    const top2 = sectors.slice(0, 2);
    if (top2.length) {
      const sum = top2.reduce((a, b) => a + b.weight, 0);
      out.push({
        title: isDiv ? "Leitura 1 — Concentração" : "Leitura 1 — Onde está o capital",
        text: `${pct(sum)} do capital está em ${top2.map((t) => t.setor).join(" e ")}. ` +
          (sectors.length >= 5
            ? `A carteira se distribui em ${sectors.length} setores, o que dilui o risco específico de cada negócio.`
            : `São ${sectors.length} setor(es) no total — a concentração pede acompanhamento próximo.`),
      });
    }
    if (isDiv) {
      const ranked = metricRows.filter((r) => r.rate > 0).slice().sort((a, b) => b.projected - a.projected).slice(0, 3);
      if (ranked.length && agg.totalProjected > 0) {
        const share = ranked.reduce((a, b) => a + b.projected, 0) / agg.totalProjected * 100;
        const wshare = ranked.reduce((a, b) => a + b.weight, 0);
        out.push({
          title: "Leitura 2 — O motor do yield",
          text: `${ranked.map((r) => r.ticker).join(", ")} somam ${pct(wshare)} da carteira e respondem por ` +
            `${pct(share)} dos proventos estimados. São as posições que definem o resultado da estratégia.`,
        });
      }
    } else {
      // carteira de ações: o tamanho da posição é decisão de convicção, não projeção
      const top3 = m.next.slice().sort((a, b) => b.weight - a.weight).slice(0, 3);
      if (top3.length) {
        const wshare = top3.reduce((a, b) => a + b.weight, 0);
        out.push({
          title: "Leitura 2 — Onde há mais convicção",
          text: `${top3.map((r) => r.ticker).join(", ")} são as maiores posições e somam ${pct(wshare)} da carteira. ` +
            `O tamanho de cada posição reflete o grau de convicção na empresa, sempre dentro do limite por ativo.`,
        });
      }
    }
    const turn = m.next.filter((r) => r.turnaround);
    const turnW = turn.reduce((a, b) => a + b.weight, 0);
    const biggest = m.next.slice().sort((a, b) => b.weight - a.weight)[0];
    let risk = "";
    if (turnW > 0) risk += `${pct(turnW)} está em teses de turn around (${trunc(turn.map((t) => t.ticker).join(", "), 32)}) — maior potencial, com execução ainda em curso. `;
    if (biggest) risk += `Maior posição: ${biggest.ticker}, com ${pct(biggest.weight)}. `;
    risk += isDiv
      ? "O yield projetado parte do histórico de proventos e varia conforme lucro e payout de cada empresa."
      : "Ações oscilam no curto prazo: o potencial se realiza ao longo do tempo, não linearmente, e depende da execução de cada empresa.";
    out.push({ title: "Leitura 3 — O risco", text: risk, warn: true });
    return out;
  }

  /* ============================================================ público === */
  function generate(m, kind) {
    if (!window.PptxGenJS) throw new Error("PptxGenJS não carregou");
    kind = kind === "valorizacao" ? "valorizacao" : "dividendos";
    const isDiv = kind === "dividendos";

    const pres = new window.PptxGenJS();
    pres.layout = "LAYOUT_16x9";
    pres.author = (m.client && m.client.analyst) || "";
    pres.company = "";
    pres.title = `Carteira ${isDiv ? "de Dividendos" : "de Valorização"} — ${(m.client && m.client.name) || "Cliente"}`;

    const invT = Number(m.investTotal) || 0;
    const field = isDiv ? "dy" : "upside";

    const clsOf = (r) => r.cls || "Renda Variável";
    const acoes = m.next.filter((r) => clsOf(r) === "Renda Variável");   // só ações
    const acoesWeight = acoes.reduce((a, b) => a + b.weight, 0);

    // divisão de ativos: FII e internacional são renda variável, não classes à parte
    const MACRO = {
      "Renda Variável": "Renda Variável", "Fundos Imobiliários": "Renda Variável",
      "Internacional": "Renda Variável", "Renda Fixa": "Renda Fixa",
      "Multimercado": "Outras", "Caixa": "Outras",
    };
    const CURTO = { "Renda Variável": "ações", "Fundos Imobiliários": "FII", "Internacional": "internacional" };
    const byCls = {};
    m.next.forEach((r) => {
      const c = clsOf(r);
      (byCls[c] = byCls[c] || { cls: c, weight: 0 }).weight += r.weight;
    });
    const byMacro = {};
    Object.values(byCls).forEach((c) => {
      const k = MACRO[c.cls] || "Outras";
      (byMacro[k] = byMacro[k] || { cls: k, weight: 0, partes: [] });
      byMacro[k].weight += c.weight;
      byMacro[k].partes.push(c);
    });
    const classes = ["Renda Variável", "Renda Fixa", "Outras"].filter((k) => byMacro[k]).map((k) => {
      const g = byMacro[k];
      g.partes.sort((a, b) => b.weight - a.weight);
      return { ...g, label: g.partes.length > 1 ? `${k} (${g.partes.map((p) => CURTO[p.cls] || p.cls).join(", ")})` : k };
    }).sort((a, b) => b.weight - a.weight);
    const rvWeight = byMacro["Renda Variável"] ? byMacro["Renda Variável"].weight : 0;
    const multiClasse = classes.length > 1;

    const metricRows = m.next.map((r) => {
      const rate = Number(r[field]) || 0;
      return { ticker: r.ticker || r.name, name: r.name, weight: r.weight, rate, alloc: r.value, projected: r.value * rate / 100 };
    }).sort((a, b) => b.projected - a.projected || b.weight - a.weight);
    const totalProjected = metricRows.reduce((a, b) => a + b.projected, 0);
    const aggRate = invT > 0 ? totalProjected / invT * 100 : 0;
    const agg = { rate: aggRate, totalProjected };

    // setores: só as AÇÕES, com o peso normalizado dentro dessa parcela.
    // FII não entra aqui — não tem setor da B3 comparável ao das ações.
    const kRV = acoesWeight > 0 ? 100 / acoesWeight : 0;
    const bySetor = {};
    acoes.forEach((r) => {
      const k = r.setor || "—";
      (bySetor[k] = bySetor[k] || { setor: k, weight: 0, tickers: [] });
      bySetor[k].weight += r.weight * kRV;
      bySetor[k].tickers.push(r.ticker || r.name);
    });
    const sectors = Object.values(bySetor).sort((a, b) => b.weight - a.weight);

    // ---------------- carteira de dividendos: projeção de proventos ----------
    metricRows.forEach((r) => {
      r.colAlloc = brl0(r.alloc);
      r.colProj = brl0(r.projected);
    });

    // ---------------- carteira de ações: critérios e disciplina -------------
    // limites são lidos sobre a PARCELA DE AÇÕES (normalizada em 100%)
    const maxPos = acoes.reduce((a, b) => Math.max(a, b.weight * kRV), 0);
    const gW = {};
    acoes.forEach((r) => {
      const k = (r.setor || "—") + "∥" + (r.segmento || "—");
      gW[k] = (gW[k] || 0) + r.weight * kRV;
    });
    const maxGroupW = Math.max(0, ...Object.values(gW));
    const turnW = acoes.filter((r) => r.turnaround).reduce((a, b) => a + b.weight * kRV, 0);
    const P = Object.assign({ maxStock: 15, maxGroup: 25, minSectors: 5, maxTurnaround: 25 }, m.params || {});
    const rules = [
      { label: "Máximo por ação", hint: "nenhum nome domina a carteira",
        limit: pct(P.maxStock), actual: pct(maxPos), ok: maxPos <= (P.maxStock || 100) + 0.01 },
      { label: "Máximo por setor + segmento", hint: "sem aposta concentrada num só negócio",
        limit: pct(P.maxGroup), actual: pct(maxGroupW), ok: maxGroupW <= (P.maxGroup || 100) + 0.01 },
      { label: "Mínimo de setores", hint: "exposição a frentes diferentes da economia",
        limit: String(P.minSectors), actual: String(sectors.length), ok: sectors.length >= (P.minSectors || 0) },
      { label: "Máximo em turn around", hint: "teses de recuperação com dose limitada",
        limit: pct(P.maxTurnaround), actual: pct(turnW), ok: turnW <= (P.maxTurnaround || 100) + 0.01 },
    ];

    const cfg = {
      brandLine: "CARTEIRA PERSONALIZADA",
      coverL1: "UMA CARTEIRA DE",
      coverL2: isDiv ? "DIVIDENDOS" : "AÇÕES SELECIONADAS",
      coverSub: (isDiv
        ? `${m.next.length} posições em empresas pagadoras, distribuídas em ${sectors.length} setor(es). O objetivo é renda recorrente — não giro.`
        : `${m.next.length} posições escolhidas uma a uma, com a renda variável distribuída em ${sectors.length} setor(es) ` +
          `e dentro de limites definidos de concentração. O objetivo é expor o capital a boas oportunidades — ` +
          `não prever o preço das ações.`)
        + (multiClasse ? ` A carteira combina ${classes.map((c) => c.cls.toLowerCase()).join(", ")}.` : ""),
      kpis: isDiv
        ? [
            { label: "Posições", value: String(m.next.length) },
            { label: "Dividend yield da carteira", value: pct2(aggRate), color: C.accent },
            { label: "Proventos estimados / ano", value: brl0(totalProjected) },
          ]
        : (multiClasse
            ? [
                { label: "Posições", value: String(m.next.length) },
                { label: "Em renda variável", value: pct(rvWeight), color: C.accent },
                { label: "Setores diferentes", value: String(sectors.length) },
              ]
            : [
                { label: "Posições", value: String(m.next.length) },
                { label: "Setores diferentes", value: String(sectors.length), color: C.accent },
                { label: "Maior posição", value: pct(maxPos) },
              ]),

      // ---- slide escuro (dividendos) ----
      metricEyebrow: "DIVIDEND YIELD",
      metricBigLabel: "Yield ponderado da carteira",
      metricNote: "Dividend yield médio de cada ação, ponderado pelo peso na carteira.",
      metricKpis: [
        { label: "Proventos / ano", value: brl0(totalProjected) },
        { label: "Média mensal", value: brl(totalProjected / 12) },
      ],
      metricColRate: "DY MÉDIO",
      metricColAlloc: "ALOCAÇÃO",
      metricColProj: "PROJEÇÃO / ANO",
      metricTotAlloc: brl0(invT),
      metricTotProj: brl0(totalProjected),

      // ---- composição ----
      // na carteira de ações mostramos o upside até o preço-alvo POR AÇÃO,
      // sem somar num "valor projetado" da carteira
      weightsExtraCol: (!isDiv && metricRows.some((r) => r.rate > 0)) ? "UPSIDE" : null,
      weightsExtraTotal: null,

      // ---- slide escuro (ações) ----
      maxPos, rules, classes, multiClasse, rvWeight,

      // ---- setores ----
      sectorsKicker: isDiv ? "CONCENTRAÇÃO SETORIAL" : "DIVERSIFICAÇÃO",
      sectorsTitle: isDiv ? "ONDE O RISCO ESTÁ " : "ONDE O CAPITAL ESTÁ ",
      sectorsTitleAccent: isDiv ? "CONCENTRADO" : "EXPOSTO",

      // ---- teses ----
      thesesEyebrow: isDiv ? "TESES" : "AS EMPRESAS",
      thesesKicker: isDiv ? "POR QUE CADA POSIÇÃO" : "POR QUE CADA EMPRESA ESTÁ AQUI",
      thesesTitle: isDiv ? "AS TESES DA " : "AS TESES DA ",
      thesesTitleAccent: "CARTEIRA",

      // ---- acompanhamento (ações) ----
      followUp: [
        { title: "Oscilação faz parte", text: "Ação boa não sobe em linha reta. Quedas de dois dígitos acontecem em empresas sólidas e, por si só, não invalidam a tese. O que acompanhamos é o negócio, não a cotação da semana." },
        { title: "Revisão periódica", text: "A carteira é revisada a cada ciclo de resultados. Se um peso passar dos limites acima por conta da própria valorização, rebalanceamos para trazer a exposição de volta ao combinado." },
        { title: "O que muda uma posição", text: "Trocamos uma empresa quando a tese se quebra — mudança de gestão, deterioração de resultado ou do setor — ou quando aparece uma oportunidade claramente melhor. Não por causa de variação de preço." },
      ],
      followUpNote: "Esta carteira não projeta preço nem promete retorno. Rentabilidade passada não representa garantia de resultados futuros.",

      metricRows, metricAgg: agg, sectors,
      readings: buildReadings(m, kind, sectors, metricRows, agg),
    };

    const hasTheses = m.next.some((r) => r.reason);
    const hasSectors = sectors.length > 0;

    // pesos, yield e teses podem ocupar mais de um slide quando a carteira é
    // grande — a numeração "NN / TT" precisa contar essas páginas extras.
    const nPesos = paginasPesos(m);
    const nRenda = isDiv ? paginasMetric(cfg) : 1;
    const nTeses = hasTheses ? paginasTeses(m) : 0;
    const total = 1                    // capa
      + (multiClasse ? 1 : 0)
      + nPesos
      + nRenda                         // dividendos: yield · ações: critérios
      + (hasSectors ? 1 : 0)
      + nTeses
      + (isDiv ? 0 : 1);               // acompanhamento

    let p = 1;
    slideCover(pres, m, cfg);
    if (multiClasse) slideClasses(pres, m, cfg, ++p, total);
    p += slidesWeights(pres, m, cfg, p + 1, total);
    if (isDiv) p += slidesMetric(pres, m, cfg, p + 1, total);
    else slideCriteria(pres, m, cfg, ++p, total);
    if (hasSectors) slideSectors(pres, m, cfg, ++p, total);
    if (hasTheses) p += slidesTheses(pres, m, cfg, p + 1, total);
    if (!isDiv) slideFollowUp(pres, m, cfg, ++p, total);

    const cli = ((m.client && m.client.name) || "Cliente").replace(/[^\p{L}\p{N} ]+/gu, "").trim() || "Cliente";
    return pres.writeFile({ fileName: `Carteira ${isDiv ? "Dividendos" : "Valorizacao"} - ${cli}.pptx` });
  }

  return { generate };
})();
