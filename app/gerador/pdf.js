/* =============================================================================
   THE LINK · CARTEIRAS — branded PDF generation (jsPDF + autotable)
   Embeds Archivo, recreates the logo as vector, uses the deck palette.
   ========================================================================== */
window.TheLinkPDF = (() => {
  "use strict";

  /* ---- brand palette (from the deck) ---- */
  const C = {
    black:   [0, 0, 0],
    ink:     [22, 22, 24],
    paper:   [255, 255, 255],
    soft:    [247, 247, 248],
    line:    [228, 228, 231],
    gray:    [120, 120, 128],
    grayLt:  [160, 160, 168],
    accent:  [0, 158, 217],   // #009ed9
    accent2: [0, 131, 217],   // #0083d9
    wing:    [123, 123, 130],
    good:    [33, 150, 110],
    bad:     [210, 70, 66],
    warn:    [200, 140, 40],
  };
  const PAGE = { w: 210, h: 297, m: 16 };
  const CW = PAGE.w - PAGE.m * 2;

  /* ---- font registration ---- */
  function registerFonts(doc) {
    const F = window.ARCHIVO_FONTS || {};
    const add = (file, style, data) => { if (!data) return; doc.addFileToVFS(file, data); doc.addFont(file, "Archivo", style); };
    add("Archivo-Regular.ttf", "normal", F.Regular);
    add("Archivo-Bold.ttf", "bold", F.Bold);
    add("Archivo-Medium.ttf", "medium", F.Medium);
    add("Archivo-SemiBold.ttf", "semibold", F.SemiBold);
    add("Archivo-Black.ttf", "black", F.Black);
  }
  const setF = (doc, style, size, color) => {
    doc.setFont("Archivo", style);
    doc.setFontSize(size);
    if (color) doc.setTextColor(...color);
  };

  /* ---- logo (vector) ---- */
  function drawMark(doc, x, y, size, body, wing) {
    const P = (px, py) => [x + (px / 100) * size, y + (py / 100) * size];
    const b = [P(34, 18), P(66, 30), P(55, 85)];
    const w = [P(34, 18), P(8, 46), P(55, 85)];
    doc.setFillColor(...wing);
    doc.triangle(w[0][0], w[0][1], w[1][0], w[1][1], w[2][0], w[2][1], "F");
    doc.setFillColor(...body);
    doc.triangle(b[0][0], b[0][1], b[1][0], b[1][1], b[2][0], b[2][1], "F");
  }
  // draws mark + "THE LINK" wordmark, vertically centered on baseline cy
  function drawLogo(doc, x, cy, h, dark) {
    const bodyC = dark ? C.paper : C.black;
    const wingC = C.wing;
    const txtC = dark ? C.paper : C.black;
    drawMark(doc, x, cy - h / 2, h, bodyC, wingC);
    const tx = x + h * 1.18;
    setF(doc, "black", h * 2.7, txtC);
    doc.text("THE", tx, cy + h * 0.34);
    const wTHE = doc.getTextWidth("THE");
    setF(doc, "normal", h * 2.7, txtC);
    doc.setCharSpace(0.3);
    doc.text("LINK", tx + wTHE + 0.6, cy + h * 0.34);
    doc.setCharSpace(0);
  }

  // crisp vector status badge (no font glyphs — Archivo subset lacks ✓/✕)
  function drawStatusMark(doc, cx, cy, r, state) {
    const ok = state === "ok", warn = state === "warn";
    const col = ok ? C.good : warn ? C.warn : C.bad;
    doc.setFillColor(...col);
    doc.circle(cx, cy, r, "F");
    doc.setDrawColor(...C.paper);
    doc.setLineWidth(0.42);
    doc.setLineCap("round"); doc.setLineJoin("round");
    if (ok) {
      doc.lines([[0.55, 0.6], [1.15, -1.25]], cx - 0.75, cy + 0.1); // checkmark
    } else if (warn) {
      doc.line(cx, cy - 0.85, cx, cy + 0.25);                       // exclamation stem
      doc.setFillColor(...C.paper); doc.circle(cx, cy + 0.85, 0.28, "F");
    } else {
      doc.line(cx - 0.75, cy - 0.75, cx + 0.75, cy + 0.75);         // cross
      doc.line(cx - 0.75, cy + 0.75, cx + 0.75, cy - 0.75);
    }
    doc.setLineCap("butt"); doc.setLineJoin("miter");
  }

  const fmt = (n) => (Math.round((+n || 0) * 10) / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const fmtBRL = (n) => "R$ " + (+n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtDec2 = (n) => (+n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtPct = (n) => (n > 0 ? "+" : "") + fmt(n) + "%";
  const dateBR = (iso) => {
    if (!iso) return "";
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  };

  /* ====================================================================== */
  function build(model) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
    registerFonts(doc);
    coverPage(doc, model);
    contentPages(doc, model);
    return doc;
  }
  function fileName(model) {
    // "Carteira <Nome do Cliente>.pdf" — mantém o nome como digitado,
    // só remove caracteres proibidos em nomes de arquivo
    const nome = (model.client.name || "Cliente").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim();
    return `Carteira ${nome || "Cliente"}.pdf`;
  }
  function generate(model) {
    build(model).save(fileName(model));
  }

  /* --------------------------------------------------------------- cover -- */
  function coverPage(doc, m) {
    doc.setFillColor(...C.black);
    doc.rect(0, 0, PAGE.w, PAGE.h, "F");

    // subtle top hairline accent
    doc.setFillColor(...C.accent);
    doc.rect(0, 0, PAGE.w, 1.4, "F");

    // hero
    const heroY = 120;
    setF(doc, "semibold", 10, C.accent);
    doc.setCharSpace(1.2);
    doc.text("PROPOSTA DE REALOCAÇÃO", PAGE.m, heroY);
    doc.setCharSpace(0);

    setF(doc, "black", 40, C.paper);
    doc.text("CARTEIRA", PAGE.m, heroY + 18);
    doc.text("PERSONALIZADA", PAGE.m, heroY + 33);

    // accent underline
    doc.setFillColor(...C.accent);
    doc.rect(PAGE.m, heroY + 40, 64, 1.6, "F");
    doc.setFillColor(...C.accent2);
    doc.rect(PAGE.m + 64, heroY + 40, 22, 1.6, "F");

    // client block
    const cy = heroY + 62;
    setF(doc, "medium", 9, C.grayLt);
    doc.setCharSpace(1);
    doc.text("PREPARADO PARA", PAGE.m, cy);
    doc.setCharSpace(0);
    setF(doc, "black", 22, C.paper);
    doc.text(m.client.name || "—", PAGE.m, cy + 11);

    setF(doc, "medium", 9.5, C.gray);
    const sub = [m.client.profile && `Perfil ${m.client.profile}`, m.client.refDate && `Ref. ${dateBR(m.client.refDate)}`]
      .filter(Boolean).join("     ·     ");
    if (sub) doc.text(sub, PAGE.m, cy + 19);

    // bottom bar
    doc.setDrawColor(40, 40, 44);
    doc.setLineWidth(0.3);
    doc.line(PAGE.m, PAGE.h - 26, PAGE.w - PAGE.m, PAGE.h - 26);
    setF(doc, "medium", 8, C.gray);
    if (m.client.analyst) doc.text(`Analista: ${m.client.analyst}`, PAGE.m, PAGE.h - 18);
    doc.text(`Emitido em ${dateBR(todayISO())}`, PAGE.w - PAGE.m, PAGE.h - 18, { align: "right" });
  }
  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  /* ---- page chrome for content pages ---- */
  function chrome(doc, m) {
    // header band
    doc.setFillColor(...C.black);
    doc.rect(0, 0, PAGE.w, 18, "F");
    setF(doc, "medium", 8, C.grayLt);
    const who = (m.client.name || "").toUpperCase();
    doc.text(("CARTEIRA PERSONALIZADA" + (who ? "  ·  " + who : "")).slice(0, 70), PAGE.m, 11.4);
    doc.setFillColor(...C.accent);
    doc.rect(0, 18, PAGE.w, 0.8, "F");

    // footer
    const fy = PAGE.h - 12;
    doc.setDrawColor(...C.line);
    doc.setLineWidth(0.2);
    doc.line(PAGE.m, fy, PAGE.w - PAGE.m, fy);
    setF(doc, "medium", 7.5, C.gray);
    const pageNo = doc.getCurrentPageInfo().pageNumber;
    doc.text(`Página ${pageNo - 1}`, PAGE.w - PAGE.m, fy + 5, { align: "right" });
  }

  const CONTENT_TOP = 28;
  const CONTENT_BOTTOM = PAGE.h - 18;

  function contentPages(doc, m) {
    doc.addPage();
    chrome(doc, m);
    let y = CONTENT_TOP;

    // ---- carteira anterior (tabela detalhada) ----
    y = ensureSpace(doc, m, y, 24);
    y = sectionTitle(doc, y, "Carteira anterior");
    if (m.prev.length) y = prevSection(doc, m, y) + 9;
    else y = mutedLine(doc, y, "Sem carteira anterior informada.") + 4;

    // ---- nova carteira (% + R$) ----
    y = ensureSpace(doc, m, y, 24);
    y = sectionTitle(doc, y, "Nova alocação sugerida");
    y = newTable(doc, m, y) + 9;

    // ---- composição da nova carteira (donut + tabela alinhada) ----
    y = allocationBlock(doc, m, y, "Composição da nova carteira", "Ativo", ativoRows(m));

    // ---- alocação por classe de ativo (só quando há mais de uma classe) ----
    const classes = classeRows(m);
    if (classes.length > 1) {
      y = allocationBlock(doc, m, y, "Divisão de ativos", "Classe", classes);
    }

    // ---- alocação por setor da nova carteira (donut + tabela alinhada) ----
    const setores = setorRows(m);
    if (setores.length) {
      y = allocationBlock(doc, m, y,
        classes.length > 1 ? "Alocação por setor — ações" : "Alocação por setor — nova carteira",
        "Setor", setores);
    }

    // ---- teses das novas posições ----
    // regra: começa em nova página, a menos que pelo menos METADE das teses caiba aqui
    {
      const picks = m.next.slice().sort((a, b) => b.weight - a.weight);
      const remaining = CONTENT_BOTTOM - (y + 8); // espaço após o título
      let used = 0, fit = 0;
      for (const p of picks) { const h = thesisHeight(doc, p); if (used + h <= remaining) { used += h; fit++; } else break; }
      if (fit < Math.ceil(picks.length / 2)) { doc.addPage(); chrome(doc, m); y = CONTENT_TOP; }
    }
    y = sectionTitle(doc, y, "Teses das novas posições");
    y = theses(doc, m, y);

    // ---- nota de rodapé ----
    y = ensureSpace(doc, m, y, 22);
    y += 2;
    doc.setDrawColor(...C.line); doc.setLineWidth(0.2);
    doc.line(PAGE.m, y, PAGE.w - PAGE.m, y);
    y += 5;
    setF(doc, "normal", 7.4, C.grayLt);
    const disc = "Documento de uso exclusivo do cliente identificado, elaborado com base no universo de ativos vigente na data de referência. Não constitui recomendação individualizada de investimento, oferta ou garantia de rentabilidade. Rentabilidade passada não representa garantia de resultados futuros. Avalie seu perfil antes de investir.";
    doc.splitTextToSize(disc, CW).forEach((ln) => { doc.text(ln, PAGE.m, y); y += 3.4; });
  }

  /* ---- section helpers ---- */
  function sectionTitle(doc, y, text) {
    setF(doc, "black", 12.5, C.ink);
    doc.text(text.toUpperCase(), PAGE.m, y);
    doc.setFillColor(...C.accent);
    doc.rect(PAGE.m, y + 2.2, 16, 1.2, "F");
    return y + 8;
  }
  function mutedLine(doc, y, text) {
    setF(doc, "normal", 9, C.gray);
    doc.text(text, PAGE.m, y + 2);
    return y + 7;
  }
  function ensureSpace(doc, m, y, needed) {
    if (y + needed > CONTENT_BOTTOM) { doc.addPage(); chrome(doc, m); return CONTENT_TOP; }
    return y;
  }

  /* ---- pizza (donut) premium + legenda ---- */
  // paleta neutra, dentro da identidade (azul + cinza), alternando claro/escuro
  // para manter as fatias claramente diferenciáveis sem fugir da marca
  // paleta azul/cinza refinada (ancorada no relatório de referência), alternando
  // tons para contraste entre fatias vizinhas
  const PIE = [
    [12, 44, 92],     // navy profundo
    [64, 120, 190],   // azul médio
    [88, 96, 110],    // ardósia
    [111, 149, 207],  // azul claro (ref.)
    [30, 79, 150],    // azul (ref.)
    [158, 176, 204],  // azul pastel
    [48, 56, 72],     // grafite
    [125, 168, 216],  // azul céu
    [122, 130, 142],  // cinza
    [22, 64, 124],    // azul royal
    [193, 202, 216],  // cinza-azul claro
    [70, 78, 92],     // carvão
  ];
  // preenche um polígono (pontos absolutos) com UMA operação de fill — sem arestas internas
  function fillPoly(doc, pts) {
    if (pts.length < 3) return;
    const rel = [];
    for (let i = 1; i < pts.length; i++) rel.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
    doc.lines(rel, pts[0][0], pts[0][1], [1, 1], "F", true);
  }
  function drawPie(doc, cx, cy, rO, slices, center) {
    const total = slices.reduce((a, b) => a + (b.value || 0), 0) || 1;
    const rI = rO * 0.60;
    const GAP = slices.length > 1 ? 0.014 : 0; // pequeno vão (em rad) entre fatias
    let a0 = -Math.PI / 2;
    slices.forEach((s) => {
      const frac = (s.value || 0) / total; if (frac <= 0) return;
      const a1 = a0 + frac * 2 * Math.PI;
      const s0 = a0 + GAP, s1 = a1 - GAP;
      if (s1 > s0) {
        const steps = Math.max(2, Math.ceil((s1 - s0) / (Math.PI / 90)));
        const pts = [];
        for (let i = 0; i <= steps; i++) { const t = s0 + (s1 - s0) * i / steps; pts.push([cx + rO * Math.cos(t), cy + rO * Math.sin(t)]); }
        for (let i = steps; i >= 0; i--) { const t = s0 + (s1 - s0) * i / steps; pts.push([cx + rI * Math.cos(t), cy + rI * Math.sin(t)]); }
        doc.setFillColor(...s.color);
        fillPoly(doc, pts);
      }
      a0 = a1;
    });
    if (center) {
      setF(doc, "black", center.size || 13, C.ink);
      doc.text(String(center.top), cx, cy + 0.4, { align: "center" });
      if (center.sub) { setF(doc, "semibold", 5.8, C.gray); doc.setCharSpace(0.4); doc.text(String(center.sub).toUpperCase(), cx, cy + 4.6, { align: "center" }); doc.setCharSpace(0); }
    }
  }
  function drawLegend(doc, x, y, items, maxW, lineH) {
    lineH = lineH || 4.9;
    items.forEach((it) => {
      doc.setFillColor(...it.color);
      doc.roundedRect(x, y - 2.7, 3.4, 3.4, 0.8, 0.8, "F");
      const val = fmt(it.value) + "%";
      setF(doc, "semibold", 7.8, C.ink);
      doc.text(val, x + maxW, y, { align: "right" });
      const valW = doc.getTextWidth(val);
      setF(doc, "medium", 7.8, C.ink);
      let lab = String(it.label), maxLabW = maxW - 5.6 - valW - 2.5;
      if (doc.getTextWidth(lab) > maxLabW) { while (lab.length > 2 && doc.getTextWidth(lab + "…") > maxLabW) lab = lab.slice(0, -1); lab += "…"; }
      doc.text(lab, x + 5.6, y);
      y += lineH;
    });
    return y;
  }

  // linhas por ativo (nova carteira): rótulo, %, R$
  function ativoRows(m) {
    const invT = m.investTotal || 0;
    return m.next.slice().sort((a, b) => b.weight - a.weight)
      .map((it, i) => ({ label: it.ticker || it.name, weight: it.weight, value: it.value || invT * it.weight / 100, color: PIE[i % PIE.length] }));
  }
  // classes de ativo são poucas — cores bem separadas para não confundir a leitura
  const CLASS_RAMP = ["0091FF", "262955", "66BCFF", "1065B8", "A8DAFF", "5C6BA8", "1B1E40", "8E97B8"];
  // divisão de ativos: renda variável (ações + FII + internacional), renda fixa, outras.
  // Quando a renda variável tem mais de uma classe, a composição vai no próprio rótulo.
  function classeRows(m) {
    const invT = m.investTotal || 0;
    const fonte = Array.isArray(m.macros) && m.macros.length ? m.macros : m.classes;
    if (Array.isArray(fonte) && fonte.length) {
      const tot = fonte.reduce((a, b) => a + b.weight, 0) || 1;
      const curto = { "Renda Variável": "ações", "Fundos Imobiliários": "FII", "Internacional": "internacional",
                      "Renda Fixa": "renda fixa", "Multimercado": "multimercado", "Caixa": "caixa" };
      return fonte.slice().sort((a, b) => b.weight - a.weight).map((c, i) => {
        const p = c.partes || [];
        return {
          label: p.length > 1 ? `${c.cls} (${p.map((x) => curto[x.cls] || x.cls).join(", ")})` : c.cls,
          weight: c.weight / tot * 100, value: invT * c.weight / tot, color: CLASS_RAMP[i % CLASS_RAMP.length],
        };
      });
    }
    const byCls = {};
    m.next.forEach((it) => { const c = it.cls || "Renda Variável"; byCls[c] = (byCls[c] || 0) + it.weight; });
    return Object.entries(byCls).map(([cls, weight]) => ({ cls, weight })).sort((a, b) => b.weight - a.weight)
      .map((c, i) => ({ label: c.cls, weight: c.weight, value: invT * c.weight / 100, color: CLASS_RAMP[i % CLASS_RAMP.length] }));
  }
  // linhas por setor (nova carteira): rótulo, %, R$
  function setorRows(m) {
    const invT = m.investTotal || 0;
    const bySetor = {};
    // só a parcela de renda variável entra na leitura setorial
    m.next.filter((it) => (it.cls || "Renda Variável") === "Renda Variável")
      .forEach((it) => { const s = it.setor || "—"; bySetor[s] = (bySetor[s] || 0) + it.weight; });
    return Object.entries(bySetor).map(([setor, weight]) => ({ setor, weight })).sort((a, b) => b.weight - a.weight)
      .map((s, i) => ({ label: s.setor, weight: s.weight, value: invT * s.weight / 100, color: PIE[i % PIE.length] }));
  }
  /* ---- bloco de alocação: donut (esq.) + tabela alinhada (dir.) — estilo referência ---- */
  function allocationBlock(doc, m, y, title, labelHead, rows) {
    y = ensureSpace(doc, m, y, Math.min(30 + rows.length * 6.4, 130));
    y = sectionTitle(doc, y, title);
    const startY = y;
    const donutR = 25, donutCX = PAGE.m + 27, donutCY = startY + 27;
    drawPie(doc, donutCX, donutCY, donutR, rows.map((r) => ({ value: r.weight, color: r.color })));

    const tx = PAGE.m + 64;                 // início da tabela-legenda
    const rsX = PAGE.w - PAGE.m;            // borda direita (R$ Total)
    const pctX = tx + (rsX - tx) * 0.66;    // coluna % (direita)
    let ly = startY + 3;
    // cabeçalho
    setF(doc, "medium", 7.4, C.gray);
    doc.text(labelHead, tx + 6.5, ly);
    doc.text("% da carteira", pctX, ly, { align: "right" });
    doc.text("R$ Total", rsX, ly, { align: "right" });
    ly += 2.8;
    doc.setDrawColor(...C.line); doc.setLineWidth(0.25); doc.line(tx, ly, rsX, ly);
    ly += 5.6;
    // linhas
    rows.forEach((r) => {
      doc.setFillColor(...r.color); doc.circle(tx + 1.7, ly - 1.1, 1.6, "F");
      setF(doc, "medium", 9, C.ink);
      let lab = String(r.label), maxLabW = pctX - (tx + 6.5) - 22;
      if (doc.getTextWidth(lab) > maxLabW) { while (lab.length > 2 && doc.getTextWidth(lab + "…") > maxLabW) lab = lab.slice(0, -1); lab += "…"; }
      doc.text(lab, tx + 6.5, ly);
      setF(doc, "bold", 9, C.ink); doc.text(fmt(r.weight) + "%", pctX, ly, { align: "right" });
      setF(doc, "normal", 8.4, C.gray); doc.text(fmtBRL(r.value), rsX, ly, { align: "right" });
      ly += 6.4;
    });
    return Math.max(donutCY + donutR, ly) + 8;
  }

  const tableBase = {
    styles: { font: "Archivo", fontStyle: "normal", fontSize: 8.2, textColor: C.ink, lineColor: C.line, lineWidth: 0.1, cellPadding: { top: 1.7, bottom: 1.7, left: 3, right: 3 }, valign: "middle", overflow: "linebreak" },
    headStyles: { fillColor: C.black, textColor: C.paper, fontStyle: "semibold", fontSize: 7.4, cellPadding: { top: 2, bottom: 2, left: 3, right: 3 } },
    alternateRowStyles: { fillColor: C.soft },
  };

  /* Uma coluna só para o papel: ticker em negrito, nome da empresa ao lado em
     peso normal. Duas colunas separadas gastavam largura e faziam a tabela
     ocupar mais página do que precisa. */
  function desenhaAtivo(doc, cell, ticker, nome, cor) {
    const x = cell.x + cell.padding('left');
    const y = cell.y + cell.height / 2 + 1.05;
    setF(doc, 'black', 8.2, cor || C.black);
    doc.text(ticker, x, y);
    if (!nome) return;
    const larg = doc.getTextWidth(ticker);
    setF(doc, 'normal', 8.2, C.gray);
    const espaco = cell.width - cell.padding('horizontal') - larg - 2.4;
    const txt = doc.splitTextToSize(nome, Math.max(6, espaco))[0] || '';
    doc.text(txt, x + larg + 2.4, y);
  }

  /* ---- carteira anterior: Ativo (ticker + empresa) · Preço médio · Result. · Valor · % ---- */
  const ASSET_CLASSES = ["Renda Variável", "Fundos Imobiliários", "Internacional", "Renda Fixa"];

  // faixa de cabeçalho de classe (nome à esquerda, % · R$ à direita)
  function classBand(doc, y, label, pct, value) {
    doc.setFillColor(...C.soft); doc.setDrawColor(...C.line); doc.setLineWidth(0.2);
    doc.rect(PAGE.m, y, CW, 7, "FD");
    setF(doc, "black", 8.6, C.ink);
    doc.text(label.toUpperCase(), PAGE.m + 3, y + 4.7);
    setF(doc, "semibold", 8.4, C.gray);
    doc.text(`${fmt(pct)}%   ·   ${fmtBRL(value)}`, PAGE.w - PAGE.m - 3, y + 4.7, { align: "right" });
    return y + 7;
  }
  function grandTotalBand(doc, y, total) {
    doc.setFillColor(...C.black); doc.rect(PAGE.m, y, CW, 8, "F");
    setF(doc, "black", 9, C.paper);
    doc.text("TOTAL DA CARTEIRA", PAGE.m + 3, y + 5.4);
    setF(doc, "black", 9.5, C.paper);
    doc.text(fmtBRL(total), PAGE.w - PAGE.m - 3, y + 5.4, { align: "right" });
    return y + 8;
  }

  // tabela para ações/FII/exterior: Ticker · Empresa · Preço médio · Result. · Valor · %
  function assetTable(doc, m, y, rows) {
    const body = rows.map((r) => [
      r.ticker, fmtDec2(r.precoMedio), fmtPct(r.resultPct), fmtBRL(r.value), fmt(r.weight) + "%",
    ]);
    doc.autoTable({
      startY: y, head: [["Ativo", "Preço médio", "Result.", "Valor", "%"]], body,
      margin: { left: PAGE.m, right: PAGE.m, top: CONTENT_TOP, bottom: 18 }, ...tableBase,
      columnStyles: {
        0: { cellWidth: "auto" },
        1: { halign: "right", cellWidth: 20, textColor: C.gray },
        2: { halign: "right", cellWidth: 19 },
        3: { halign: "right", cellWidth: 32 },
        4: { halign: "right", cellWidth: 16, fontStyle: "semibold" },
      },
      didParseCell: (d) => {
        if (d.section !== "body") return;
        if (d.column.index === 2) {
          const v = parseFloat(String(d.cell.raw).replace("+", "").replace(".", "").replace(",", "."));
          d.cell.styles.textColor = v >= 0 ? C.good : C.bad;
        }
        if (d.column.index === 0) d.cell.text = [""];   // desenhado à mão abaixo
      },
      didDrawCell: (d) => {
        if (d.section !== "body" || d.column.index !== 0) return;
        const r = rows[d.row.index];
        if (!r) return;
        desenhaAtivo(doc, d.cell, r.ticker, r.name + (r.turnaround ? "  ·  turn around" : ""));
      },
      didDrawPage: () => chrome(doc, m),
    });
    return doc.lastAutoTable.finalY;
  }
  // tabela enxuta para renda fixa: Ativo · Valor · % (sem ticker/preço/result vazios)
  function rfTable(doc, m, y, rows) {
    const body = rows.map((r) => [r.name, fmtBRL(r.value), fmt(r.weight) + "%"]);
    doc.autoTable({
      startY: y, head: [["Ativo", "Valor", "%"]], body,
      margin: { left: PAGE.m, right: PAGE.m, top: CONTENT_TOP, bottom: 18 }, ...tableBase,
      columnStyles: {
        0: { cellWidth: "auto", textColor: C.ink },
        1: { halign: "right", cellWidth: 40 },
        2: { halign: "right", cellWidth: 18, fontStyle: "semibold" },
      },
      didDrawPage: () => chrome(doc, m),
    });
    return doc.lastAutoTable.finalY;
  }

  // carteira anterior agrupada por classe de ativo
  function prevSection(doc, m, y) {
    const total = m.prevTotal || m.prev.reduce((a, b) => a + (b.value || 0), 0);
    const groups = {};
    m.prev.forEach((it) => { const c = it.cls || "Renda Variável"; (groups[c] = groups[c] || []).push(it); });
    const order = ASSET_CLASSES.filter((c) => groups[c]).concat(Object.keys(groups).filter((c) => !ASSET_CLASSES.includes(c)));
    const multi = order.length > 1;
    order.forEach((cls) => {
      const items = groups[cls].slice().sort((a, b) => b.value - a.value);
      const cTotal = items.reduce((a, b) => a + (b.value || 0), 0);
      const cPct = total > 0 ? cTotal / total * 100 : 0;
      y = ensureSpace(doc, m, y, 24);
      if (multi) { y = classBand(doc, y, cls, cPct, cTotal) + 1.5; }
      y = (cls === "Renda Fixa" ? rfTable : assetTable)(doc, m, y, items) + 5;
    });
    y = ensureSpace(doc, m, y, 12);
    return grandTotalBand(doc, y, total);
  }

  /* ---- nova carteira: Ticker · Empresa · % · Valor (R$) ---- */
  function newTable(doc, m, y) {
    const rows = m.next.slice().sort((a, b) => b.weight - a.weight);
    const totalW = rows.reduce((a, b) => a + (b.weight || 0), 0);
    const totalV = rows.reduce((a, b) => a + (b.value || 0), 0);
    const showRs = totalV > 0;
    const head = showRs ? [["Ativo", "%", "Valor"]] : [["Ativo", "%"]];
    // renda fixa não tem ticker: o nome sozinho ocupa a coluna
    const label = (r) => (r.ticker ? r.name : r.name || r.cls || "") + (r.turnaround ? "  ·  turn around" : "");
    const body = rows.map((r) => showRs
      ? [r.ticker || label(r), fmt(r.weight) + "%", fmtBRL(r.value)]
      : [r.ticker || label(r), fmt(r.weight) + "%"]);
    body.push(showRs
      ? [{ content: "TOTAL", styles: { fontStyle: "black" } }, { content: fmt(totalW) + "%", styles: { fontStyle: "black" } }, { content: fmtBRL(totalV), styles: { fontStyle: "black" } }]
      : [{ content: "TOTAL", styles: { fontStyle: "black" } }, { content: fmt(totalW) + "%", styles: { fontStyle: "black" } }]);
    doc.autoTable({
      startY: y, head, body,
      margin: { left: PAGE.m, right: PAGE.m, top: CONTENT_TOP, bottom: 18 }, ...tableBase,
      columnStyles: showRs ? {
        0: { cellWidth: "auto" },
        1: { halign: "right", cellWidth: 20, fontStyle: "semibold" },
        2: { halign: "right", cellWidth: 32 },
      } : {
        0: { cellWidth: "auto" },
        1: { halign: "right", cellWidth: 22, fontStyle: "semibold" },
      },
      didParseCell: (d) => {
        const last = d.row.index === body.length - 1;
        if (last) {
          d.cell.styles.fillColor = [238, 238, 240];
          d.cell.styles.textColor = C.black;
          if (d.column.index === 2) d.cell.styles.textColor = C.accent2;
          return;
        }
        if (d.section === "body" && d.column.index === 0) d.cell.text = [""];  // desenhado à mão
      },
      didDrawCell: (d) => {
        if (d.section !== "body" || d.column.index !== 0) return;
        if (d.row.index === body.length - 1) return;                            // linha do total
        const r = rows[d.row.index];
        if (!r) return;
        const turn = r.turnaround;
        if (r.ticker) desenhaAtivo(doc, d.cell, r.ticker, label(r), turn ? C.warn : null);
        else desenhaAtivo(doc, d.cell, label(r), "", turn ? C.warn : null);
      },
      didDrawPage: () => chrome(doc, m),
    });
    return doc.lastAutoTable.finalY;
  }

  /* ---- theses ---- */
  function thesisHeight(doc, p) {
    setF(doc, "normal", 8.6, C.ink);
    const lines = doc.splitTextToSize(p.reason || "—", CW - 2);
    return 6 + lines.length * 4 + 6.5; // cabeçalho + linhas da tese + separador
  }
  function theses(doc, m, y) {
    const picks = m.next.slice().sort((a, b) => b.weight - a.weight);
    picks.forEach((p) => {
      y = ensureSpace(doc, m, y, 16);
      // ticker chip
      setF(doc, "black", 9.5, C.black);
      doc.text(p.ticker, PAGE.m, y + 3);
      const tw = doc.getTextWidth(p.ticker);
      setF(doc, "medium", 8.6, C.gray);
      doc.text(`${p.name}  ·  ${p.setor}${p.turnaround ? "  ·  turn around" : ""}`, PAGE.m + tw + 3, y + 3);
      // weight right
      setF(doc, "semibold", 9, C.accent2);
      doc.text(fmt(p.weight) + "%", PAGE.w - PAGE.m, y + 3, { align: "right" });
      y += 6;
      // reason
      setF(doc, "normal", 8.6, C.ink);
      const reason = p.reason || "—";
      const lines = doc.splitTextToSize(reason, CW - 2);
      lines.forEach((ln) => {
        y = ensureSpace(doc, m, y, 6);
        setF(doc, "normal", 8.6, C.ink); // quebra de página: chrome() troca a fonte p/ a do rodapé
        doc.text(ln, PAGE.m, y);
        y += 4;
      });
      y += 2.5;
      doc.setDrawColor(...C.line); doc.setLineWidth(0.15);
      doc.line(PAGE.m, y, PAGE.w - PAGE.m, y);
      y += 4;
    });
    return y;
  }

  return { generate, build, fileName };
})();
