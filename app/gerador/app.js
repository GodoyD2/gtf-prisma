import { montarAssessoria, donutSetores } from './assessoria.js';
import { liberado } from './proposta.js';
import { pdfProposta, pptxProposta } from './proposta-export.js';
/* =============================================================================
   THE LINK · CARTEIRAS — application logic (v2)
   Two datasets:
     • classification  → universo B3 (ticker, setor, segmento) — base da regra
     • recommended     → ações que recomendamos (convicção, turn around, tese)
   Regra dos 25%: por SETOR + SEGMENTO juntos.
   ========================================================================== */
export async function montarMotor(root, client, navigate, simulate) {
  "use strict";

  const LS_KEY = "prisma.gerador.rascunho.v1";
  const $  = (s, r = root) => r.querySelector(s);
  const $$ = (s, r = root) => Array.from(r.querySelectorAll(s));
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const uid = () => Math.random().toString(36).slice(2, 9);
  const fmt = (n) => (Math.round((+n || 0) * 10) / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const fmtBRL = (n) => "R$ " + (+n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtNum2 = (n) => (+n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtPct = (n) => (n > 0 ? "+" : "") + (Math.round((+n || 0) * 10) / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
  // aceita "152,96", "1.234,56", 152.96 → número
  const parseNum = (v) => {
    if (typeof v === "number") return v;
    if (v == null) return 0;
    let s = String(v).trim().replace(/\s|R\$/g, "");
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", "."); // pt-BR
    const n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  };
  const normRoot = (t) => String(t || "").toUpperCase().replace(/\d+$/, "");
  const GROUP_SEP = "  ·  ";

  const DATA = window.THELINK_DATA || { defaultParams: {}, recommended: [] };
  const CLASS = window.THELINK_CLASSIFICATION || [];

  function seedClassification() { return CLASS.map((s) => ({ id: uid(), ...s })); }
  // Papéis novos que passam a vir em classification.js precisam alcançar quem já
  // tem a lista salva na nuvem. Acrescenta só o que falta — nunca sobrescreve
  // uma entrada existente (as correções do analista continuam valendo).
  function mergeSeedClassification(list) {
    const have = new Set(list.map((x) => (x.ticker || "").toUpperCase()));
    const faltando = CLASS.filter((s) => s.ticker && !have.has(s.ticker.toUpperCase()));
    return faltando.length ? list.concat(faltando.map((s) => ({ id: uid(), ...s }))) : list;
  }
  function seedRecommended() { return DATA.recommended.map((s) => ({ id: uid(), ...s })); }
  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function freshState() {
    return {
      params: { ...DATA.defaultParams },
      classification: seedClassification(),
      recommended: seedRecommended(),
      deckLogos: [],      // ids dos logos que aparecem na capa da apresentação
      logoLib: [],        // logos enviados pelo analista: { id, name, ratio, data }
      groupPref: [],
      gprefExpanded: [],
      client: { name: "", profile: "Arrojado", refDate: today(), analyst: "" },
      prev: [],       // { ticker, name, qty, precoMedio, precoAtual, usd, cls, setor }
      next: [],
      investTotal: "", // valor total a alocar (usado quando não há carteira anterior)
      usdRate: "5,10", // cotação do dólar para posições em USD
      activePortfolioId: null, // id da carteira salva atualmente carregada (Supabase)
    };
  }

  let disposed = false;
  let assessoria;
  const lifecycle = new AbortController();
  const ARGUMENTS = ["Dividendos", "Crescimento", "Valuation", "Qualidade", "Catalisadores", "Turnaround"];
  const rationale = s => [...(s.arguments || []), s.thesis || ""].filter(Boolean).join(" · ");
  let state = load();
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(LS_KEY) || "null");
      if (!s) return freshState();
      s.params = { ...DATA.defaultParams, ...(s.params || {}) };
      s.classification = mergeSeedClassification((s.classification || []).map((x) => ({ id: x.id || uid(), ...x })));
      s.recommended = (s.recommended || []).map((x) => ({ id: x.id || uid(), ...x }));
      if (!s.classification.length) s.classification = seedClassification();
      // recommended vazia é um estado VÁLIDO (usuário apagou tudo de propósito);
      // a lista do data.js volta só pelo botão "Restaurar lista"
      s.groupPref = Array.isArray(s.groupPref) ? s.groupPref : [];
      s.gprefExpanded = Array.isArray(s.gprefExpanded) ? s.gprefExpanded : [];
      s.deckLogos = Array.isArray(s.deckLogos) ? s.deckLogos : [];
      s.logoLib = Array.isArray(s.logoLib) ? s.logoLib : [];
      s.client = { name: "", profile: "Arrojado", refDate: today(), analyst: "", ...(s.client || {}) };
      s.prev = s.prev || []; s.next = s.next || [];
      s.investTotal = s.investTotal ?? "";
      s.usdRate = s.usdRate ?? "5,10";
      s.activePortfolioId = s.activePortfolioId ?? null;
      return s;
    } catch (e) { return freshState(); }
  }

  /* ---- fatias do estado: compartilhado (nuvem, sync automático) x carteira ---- */
  function sharedSlice() {
    return {
      params: state.params,
      classification: state.classification,
      recommended: state.recommended,
      groupPref: state.groupPref,
      gprefExpanded: state.gprefExpanded,
      deckLogos: state.deckLogos,
      logoLib: state.logoLib,
    };
  }
  function portfolioSlice() {
    return {
      client: state.client,
      prev: state.prev,
      next: state.next,
      investTotal: state.investTotal,
      usdRate: state.usdRate,
    };
  }

  // flag em localStorage: há mudança compartilhada ainda não CONFIRMADA na nuvem.
  // Se a página recarregar nesse meio tempo, o estado local vence e é re-enviado
  // (senão a leitura da nuvem, ainda velha, desfaria a edição).
  const LS_PENDING = "prisma.gerador.pendingShared";
  let saveTimer, lastSharedJSON = null, cloudReady = false, lastCloudStamp = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      localStorage.setItem(LS_KEY, JSON.stringify(state)); // cache local / offline
      pushShared();
    }, 400);
  }
  // sobe a config compartilhada para a nuvem (só depois de hidratar dela —
  // senão um navegador com dados antigos sobrescreve antes de baixá-la)
  function pushShared() {
    const DB = client.DB;
    if (!DB || !DB.enabled || !cloudReady) return;
    const sj = JSON.stringify(sharedSlice());
    if (sj === lastSharedJSON) return;        // nada mudou na parte compartilhada
    lastSharedJSON = sj;
    localStorage.setItem(LS_PENDING, "1");    // pendente até o servidor confirmar
    setCloudStatus("syncing");
    DB.saveShared(sharedSlice())
      .then((stamp) => {
        if (stamp) lastCloudStamp = stamp;
        if (JSON.stringify(sharedSlice()) === sj) {
          localStorage.removeItem(LS_PENDING);
          setCloudStatus("cloud");
        }
      })
      .catch((err) => {
        console.warn("saveShared:", err);
        lastSharedJSON = null;                // força retry no próximo save()
        setCloudStatus("error", err.message);
      });
  }
  // reload/fechar aba: grava local e dispara envio keepalive (sobrevive à navegação)
  function flushPendingSave() {
    clearTimeout(saveTimer); saveTimer = null;
    localStorage.setItem(LS_KEY, JSON.stringify(state));
    const DB = client.DB;
    if (!DB || !DB.enabled || !cloudReady) return;
    const sj = JSON.stringify(sharedSlice());
    if (sj === lastSharedJSON) return;
    lastSharedJSON = sj;
    localStorage.setItem(LS_PENDING, "1");    // beacon não confirma; próx. load re-envia
    DB.saveSharedBeacon(sharedSlice());
  }

  /* ---- classification index (rebuilt on change) ---- */
  let clsByFull = new Map(), clsByRoot = new Map();
  function reindexClass() {
    clsByFull = new Map(); clsByRoot = new Map();
    state.classification.forEach((x) => {
      const t = (x.ticker || "").toUpperCase();
      if (!t) return;
      clsByFull.set(t, x);
      const r = normRoot(t);
      if (!clsByRoot.has(r)) clsByRoot.set(r, x);
    });
  }

  function recByTicker(t) {
    const k = (t || "").toUpperCase();
    return state.recommended.find((s) => (s.ticker || "").toUpperCase() === k) || null;
  }
  function resolve(ticker) {
    const t = (ticker || "").toUpperCase();
    const cls = clsByFull.get(t) || clsByRoot.get(normRoot(t)) || null;
    const rec = recByTicker(t);
    const setor = (cls && cls.setor) || (rec && rec.setor) || "—";
    const segmento = (cls && cls.segmento) || (rec && rec.segmento) || "—";
    return {
      ticker: t,
      name: (rec && rec.name) || (cls && cls.name) || t,
      setor, segmento,
      group: setor === "—" && segmento === "—" ? "—" : setor + GROUP_SEP + segmento,
      turnaround: rec ? !!rec.turnaround : false,
      thesis: rec ? rec.thesis || "" : "",
      arguments: rec?.arguments || [],
      enabled: rec?.enabled !== false,
      dy: rec ? parseNum(rec.dy) : 0,          // dividend yield médio (%) — usado na apresentação
      upside: rec ? parseNum(rec.upside) : 0,  // potencial de valorização (%) — usado na apresentação
      inRec: !!rec,
      inClass: !!cls,
    };
  }
  const groupKey = (setor, segmento) => `${setor}∥${segmento}`;
  const parseGroup = (k) => { const [setor, segmento] = String(k).split("∥"); return { setor, segmento }; };

  // classes de ativos (ordem de exibição no consolidado)
  const ASSET_CLASSES = ["Renda Variável", "Fundos Imobiliários", "Internacional", "Renda Fixa"];
  // classes que o analista pode escolher ao montar a nova carteira
  const NEW_CLASSES = ["Renda Variável", "Renda Fixa", "Fundos Imobiliários", "Internacional", "Multimercado", "Caixa"];
  // FII e internacional SÃO renda variável — o cliente corre risco de mercado nos três.
  // A divisão de ativos mostra essas macrocategorias; a classe fina vira detalhe.
  const MACRO = {
    "Renda Variável": "Renda Variável",
    "Fundos Imobiliários": "Renda Variável",
    "Internacional": "Renda Variável",
    "Renda Fixa": "Renda Fixa",
    "Multimercado": "Outras",
    "Caixa": "Outras",
  };
  const MACRO_ORDER = ["Renda Variável", "Renda Fixa", "Outras"];
  const macroOf = (cls) => MACRO[cls] || "Outras";
  function classOf(r) {
    if (r.cls) return r.cls;
    const s = r.setor;
    if (s === "Renda Fixa") return "Renda Fixa";
    if (s === "Internacional") return "Internacional";
    if (s === "Fundos Imobiliários") return "Fundos Imobiliários";
    return "Renda Variável";
  }
  // linha "livre": renda fixa digitada à mão (sem ticker da bolsa)
  const isFreeRow = (r) => !!r.free || (!r.ticker && !!r.name);
  // classe de um item da NOVA carteira (respeita o override manual do analista)
  function classOfNext(r) {
    if (r.cls) return r.cls;
    if (r.ticker) return classOf(resolve(r.ticker));
    return isFreeRow(r) ? "Renda Fixa" : "Renda Variável";  // linha de ação ainda não escolhida
  }
  const isRV = (r) => classOfNext(r) === "Renda Variável";
  // carteira anterior baseada em valores: computa valor, resultado e peso de cada posição
  // aceita posições com ticker B3 (ação/ETF/FII) OU só nome (renda fixa, exterior…)
  // posições em USD têm o valor convertido pela cotação (state.usdRate)
  function prevComputed() {
    const rate = parseNum(state.usdRate) || 0;
    const items = state.prev.filter((r) => r.ticker || r.name).map((r) => {
      const qty = parseNum(r.qty), pm = parseNum(r.precoMedio), pa = parseNum(r.precoAtual);
      const rr = r.ticker ? resolve(r.ticker) : null;
      const mult = r.usd && rate > 0 ? rate : 1;
      const value = qty * pa * mult;
      return {
        ...r, ticker: (r.ticker || "").toUpperCase(),
        name: r.name || (rr && rr.name) || (r.ticker || "").toUpperCase(),
        setor: r.setor || (rr && rr.setor) || "—",
        segmento: r.segmento || (rr && rr.segmento) || "—",
        cls: classOf({...rr,...r,setor:r.setor||rr?.setor}), usd: !!r.usd,
        turnaround: rr ? rr.turnaround : false,
        qty, precoMedio: pm, precoAtual: pa, value,
        resultPct: pm > 0 ? (pa / pm - 1) * 100 : 0,
        resultRs: (pa - pm) * qty * mult,
      };
    });
    const total = items.reduce((a, b) => a + b.value, 0);
    items.forEach((it) => { it.weight = total > 0 ? (it.value / total) * 100 : 0; });
    return { items, total };
  }
  // valor total usado para a NOVA carteira (R$ por ativo)
  function investTotal() {
    if (String(state.investTotal??'').trim()!=='') return Math.max(0,parseNum(state.investTotal));
    const {items,total}=prevComputed();
    if(state.client.scope==='parcial') return items.reduce((sum,r)=>sum+liberado(r),0)+Math.max(0,parseNum(state.client.contribution));
    return total+Math.max(0,parseNum(state.client.contribution));
  }
  const sectorsOfRec = () => [...new Set(state.recommended.map((s) => resolve(s.ticker).setor).filter((x) => x && x !== "—"))].sort();

  // mantém a lista de preferência de setor+segmento em sincronia com as recomendadas:
  // só existem na preferência os grupos PRESENTES nas ações (grupo sem ação some);
  // linhas com ticker em branco não contam
  function ensureGroupPref() {
    const present = [...new Set(state.recommended.filter((s) => (s.ticker || "").trim()).map((s) => { const r = resolve(s.ticker); return groupKey(r.setor, r.segmento); }))];
    state.groupPref = (state.groupPref || []).filter((k) => present.includes(k));
    present.forEach((k) => { if (!state.groupPref.includes(k)) state.groupPref.push(k); });
    normalizeGroupPref();
  }
  // garante que segmentos do mesmo setor fiquem contíguos (setor por ordem de 1ª aparição)
  function normalizeGroupPref() {
    const order = [], bySetor = {};
    state.groupPref.forEach((k) => { const { setor } = parseGroup(k); if (!(setor in bySetor)) { bySetor[setor] = []; order.push(setor); } bySetor[setor].push(k); });
    state.groupPref = order.flatMap((s) => bySetor[s]);
  }

  // score de preferência por ação: combina ranking dentro do setor + preferência do grupo
  function buildPrefIndex() {
    const G = Math.max(1, state.groupPref.length);
    const gIdx = new Map(state.groupPref.map((k, i) => [k, i]));
    const bySetor = {};
    state.recommended.forEach((s) => { const setor = resolve(s.ticker).setor; (bySetor[setor] ||= []).push(s.id); });
    return state.recommended.map((s) => {
      const r = resolve(s.ticker);
      const arr = bySetor[r.setor] || [s.id];
      const rank = Math.max(0, arr.indexOf(s.id));
      const stockScore = (arr.length - rank) / arr.length;                 // (0,1] — topo do setor = 1
      const gk = groupKey(r.setor, r.segmento);
      const groupScore = (G - Math.min(gIdx.has(gk) ? gIdx.get(gk) : G, G)) / G; // 0..1 — grupo preferido = maior
      const prefN = 0.55 * groupScore + 0.45 * stockScore;
      return { ...s, ...r, rank, prefN, score: prefN };
    });
  }
  const allSectors = () => [...new Set(state.classification.map((s) => s.setor).filter(Boolean))].sort();
  const allSegments = () => [...new Set(state.classification.map((s) => s.segmento).filter(Boolean))].sort();

  /* ====================================================================== *
   *  COMPLIANCE  (grupo = setor + segmento)
   * ====================================================================== */
  // As regras de diversificação (máx. por ação/setor, mín. de setores, turn around)
  // valem sobre a PARCELA DE RENDA VARIÁVEL, normalizada em 100%. Quando a carteira
  // é só renda variável, o resultado é idêntico ao de antes.
  function analyze(rows) {
    const live = rows.filter((r) => r.ticker || r.name);
    const total = live.reduce((a, b) => a + (Number(b.weight) || 0), 0);

    // alocação por classe (todas as posições, sobre o total da carteira)
    const cmap = {};
    live.forEach((r) => {
      const c = classOfNext(r);
      (cmap[c] ||= { cls: c, weight: 0, items: [] });
      cmap[c].weight += Number(r.weight) || 0;
      cmap[c].items.push(r.ticker || r.name);
    });
    const classes = Object.values(cmap).sort((a, b) => b.weight - a.weight);

    // divisão de ativos: renda variável (ações + FII + internacional), renda fixa, outras
    const mmap = {};
    classes.forEach((c) => {
      const mk = macroOf(c.cls);
      (mmap[mk] ||= { cls: mk, weight: 0, partes: [], items: [] });
      mmap[mk].weight += c.weight;
      mmap[mk].partes.push({ cls: c.cls, weight: c.weight });
      mmap[mk].items.push(...c.items);
    });
    const macros = MACRO_ORDER.filter((k) => mmap[k]).map((k) => mmap[k]);
    macros.forEach((m) => m.partes.sort((x, y) => y.weight - x.weight));
    const rvWeight = mmap["Renda Variável"] ? mmap["Renda Variável"].weight : 0;

    // sleeve das AÇÕES: é sobre ele que valem os limites por ação e por setor+segmento.
    // FII entra na renda variável do gráfico, mas não tem setor da B3 para essas regras.
    const rvRows = live.filter((r) => r.ticker && isRV(r));
    const acoesWeight = rvRows.reduce((a, b) => a + (Number(b.weight) || 0), 0);
    const k = acoesWeight > 0 ? 100 / acoesWeight : 0;   // normaliza a parcela de ações em 100%
    const items = rvRows.map((r) => {
      const w = Number(r.weight) || 0;
      return { ...resolve(r.ticker), weight: w, sleeve: w * k };
    });

    const gmap = {};
    items.forEach((it) => {
      const kk = groupKey(it.setor, it.segmento);
      (gmap[kk] ||= { setor: it.setor, segmento: it.segmento, group: it.group, weight: 0, sleeve: 0 }).weight += it.weight;
      gmap[kk].sleeve += it.sleeve;
    });
    const groups = Object.values(gmap).sort((a, b) => b.sleeve - a.sleeve);

    const turnWeight = items.filter((i) => i.turnaround).reduce((a, b) => a + b.sleeve, 0);
    const distinctSectors = new Set(items.map((i) => i.setor).filter((s) => s && s !== "—")).size;
    const overStocks = items.filter((i) => i.sleeve > state.params.maxStock + 1e-6);
    const overGroups = groups.filter((g) => g.sleeve > state.params.maxGroup + 1e-6 && g.group !== "—");

    return { items, total, classes, macros, rvWeight, acoesWeight, groups, turnWeight, distinctSectors, overStocks, overGroups };
  }

  function buildChecks(a, p) {
    const sumOk = Math.abs(a.total - 100) < 0.5;
    const c = [];
    c.push({
      state: a.total === 0 ? "warn" : sumOk ? "ok" : "fail",
      title: "Soma dos pesos = 100%",
      sub: `Atual: ${fmt(a.total)}%` + (sumOk || a.total === 0 ? "" : a.total > 100 ? ` (excede ${fmt(a.total - 100)}%)` : ` (faltam ${fmt(100 - a.total)}%)`),
    });
    // quando há outras classes, deixa explícito que as regras valem só sobre as ações
    const parcial = a.total > 0 && a.acoesWeight > 0 && a.acoesWeight < a.total - 0.5;
    if (parcial) {
      const extra = a.rvWeight > a.acoesWeight + 0.5
        ? ` Renda variável no total (com FII e internacional): ${fmt(a.rvWeight)}%.` : "";
      c.push({
        state: "info",
        title: `Ações: ${fmt(a.acoesWeight)}% da carteira`,
        sub: `As regras abaixo são calculadas sobre essa parcela (normalizada em 100%).${extra}`,
      });
    }
    c.push({
      state: a.overStocks.length ? "fail" : "ok",
      title: `Máx. ${p.maxStock}% por ação`,
      sub: a.overStocks.length ? "Acima: " + a.overStocks.map((s) => `${s.ticker} ${fmt(s.sleeve)}%`).join(", ") : "Nenhuma ação acima do limite.",
    });
    c.push({
      state: a.overGroups.length ? "fail" : "ok",
      title: `Máx. ${p.maxGroup}% por setor + segmento`,
      sub: a.overGroups.length ? "Acima: " + a.overGroups.map((g) => `${g.segmento} ${fmt(g.sleeve)}%`).join(", ") : "Nenhum setor/segmento acima do limite.",
    });
    c.push({
      state: a.distinctSectors >= p.minSectors ? "ok" : "fail",
      title: `Mín. ${p.minSectors} setores`,
      sub: `Atual: ${a.distinctSectors} setor(es).`,
    });
    c.push({
      state: a.turnWeight > p.maxTurnaround + 1e-6 ? "fail" : "ok",
      title: `Máx. ${p.maxTurnaround}% em turn around`,
      sub: `Atual: ${fmt(a.turnWeight)}%.`,
    });
    return c;
  }

  /* ====================================================================== *
   *  TOP-PICKS ENGINE  (pool = recommended; grupo = setor+segmento)
   * ====================================================================== */
  function selectPicks(count) {
    const p = state.params;
    const minNeeded = Math.ceil(100 / Math.max(1, p.maxStock));
    const N = Math.max(count, p.minSectors, minNeeded);

    const pool = buildPrefIndex()
      .filter((s) => s.ticker && s.enabled !== false)
      .sort((a, b) => (b.prefN - a.prefN) || a.ticker.localeCompare(b.ticker));

    const chosen = [], sectorCount = {}, groupCount = {}, seen = new Set();
    const avg = 100 / N;
    const maxPerGroup = Math.max(1, Math.floor(p.maxGroup / Math.max(1, avg)));
    const maxTurnStocks = Math.max(0, Math.floor(p.maxTurnaround / Math.max(1, avg)));
    let turnCount = 0;
    const gk = (s) => groupKey(s.setor, s.segmento);

    const take = (s) => {
      chosen.push(s); seen.add(s.id || s.ticker);
      sectorCount[s.setor] = (sectorCount[s.setor] || 0) + 1;
      groupCount[gk(s)] = (groupCount[gk(s)] || 0) + 1;
      if (s.turnaround) turnCount++;
    };

    // pass 1 — diversity: best conviction of each distinct setor
    for (const s of pool) {
      if (chosen.length >= N) break;
      if (seen.has(s.id || s.ticker)) continue;
      if (!sectorCount[s.setor]) { if (s.turnaround && turnCount >= maxTurnStocks) continue; take(s); }
    }
    // pass 2 — fill by conviction, respecting per-group & turnaround caps
    for (const s of pool) {
      if (chosen.length >= N) break;
      if (seen.has(s.id || s.ticker)) continue;
      if ((groupCount[gk(s)] || 0) >= maxPerGroup) continue;
      if (s.turnaround && turnCount >= maxTurnStocks) continue;
      take(s);
    }
    // pass 3 — relax group cap if still short
    for (const s of pool) {
      if (chosen.length >= N) break;
      if (seen.has(s.id || s.ticker)) continue;
      if (s.turnaround && turnCount >= maxTurnStocks) continue;
      take(s);
    }
    return chosen;
  }

  function allocate(picks) {
    const p = state.params;
    const n = picks.length;
    if (!n) return [];
    let w = picks.map((s) => Math.max(Number(s.score) || 0.5, 0.05));
    const sum = w.reduce((a, b) => a + b, 0);
    w = w.map((x) => (x / sum) * 100);

    const groupIdx = {};
    picks.forEach((s, i) => { (groupIdx[groupKey(s.setor, s.segmento)] ||= []).push(i); });
    const turnIdx = picks.map((s, i) => (s.turnaround ? i : -1)).filter((i) => i >= 0);

    for (let it = 0; it < 300; it++) {
      w = w.map((x) => Math.min(x, p.maxStock));
      for (const idxs of Object.values(groupIdx)) {
        const s = idxs.reduce((a, i) => a + w[i], 0);
        if (s > p.maxGroup + 1e-9) { const f = p.maxGroup / s; idxs.forEach((i) => (w[i] *= f)); }
      }
      const ts = turnIdx.reduce((a, i) => a + w[i], 0);
      if (ts > p.maxTurnaround + 1e-9) { const f = p.maxTurnaround / ts; turnIdx.forEach((i) => (w[i] *= f)); }

      const total = w.reduce((a, b) => a + b, 0);
      if (Math.abs(total - 100) < 0.02) break;
      if (total > 100) { const f = 100 / total; w = w.map((x) => x * f); continue; }

      const deficit = 100 - total;
      const gsum = {}; Object.entries(groupIdx).forEach(([g, idxs]) => (gsum[g] = idxs.reduce((a, i) => a + w[i], 0)));
      const turnSum = turnIdx.reduce((a, i) => a + w[i], 0);
      const elig = [];
      picks.forEach((s, i) => {
        const room = w[i] < p.maxStock - 1e-6 &&
          gsum[groupKey(s.setor, s.segmento)] < p.maxGroup - 1e-6 &&
          (!s.turnaround || turnSum < p.maxTurnaround - 1e-6);
        if (room) elig.push(i);
      });
      if (!elig.length) break;
      const hsum = elig.reduce((a, i) => a + (p.maxStock - w[i]), 0);
      if (hsum < 1e-6) break;
      elig.forEach((i) => { w[i] += deficit * (p.maxStock - w[i]) / hsum; });
    }
    return roundWeights(w, p.maxStock);
  }

  function roundWeights(w, cap) {
    const r = w.map((x) => Math.round(x));
    let diff = 100 - r.reduce((a, b) => a + b, 0);
    const order = w.map((x, i) => i).sort((a, b) => w[b] - w[a]);
    let guard = 0;
    while (diff !== 0 && guard++ < 1000) {
      for (const i of order) {
        if (diff === 0) break;
        if (diff > 0 && r[i] < cap) { r[i]++; diff--; }
        else if (diff < 0 && r[i] > 1) { r[i]--; diff++; }
      }
    }
    return r;
  }

  /* ====================================================================== *
   *  RENDER
   * ====================================================================== */
  function renderAll() {
    if (disposed) return;
    reindexClass();
    ensureGroupPref();
    renderClient(); renderParams();
    renderPrev(); renderNew();
    renderGroupPref(); renderRecommended(); renderClassification(); renderLogoPicker();
    renderCompliance(); renderDatalists();
    assessoria?.refresh();
    save();
  }

  function renderClient() {
    $("#clientName").value = state.client.name || "";
    $("#clientProfile").value = state.client.profile || "";
    $("#refDate").value = state.client.refDate || today();
    $("#analystName").value = state.client.analyst || "";
  }
  function renderParams() {
    $("#pMaxGroup").value = state.params.maxGroup;
    $("#pMaxStock").value = state.params.maxStock;
    $("#pMinSectors").value = state.params.minSectors;
    $("#pMaxTurn").value = state.params.maxTurnaround;
  }

  function renderDatalists() {
    // prev tickers: full classification + recommended
    let dl = ensureDatalist("tickerList");
    const tickers = [...new Set([...state.classification, ...state.recommended].map((s) => s.ticker).filter(Boolean))];
    dl.innerHTML = tickers.map((t) => { const r = resolve(t); return `<option value="${esc(t)}">${esc(r.name)} · ${esc(r.setor)}</option>`; }).join("");
    // sector & segment lists for classification editor
    ensureDatalist("setorList").innerHTML = allSectors().map((s) => `<option value="${esc(s)}">`).join("");
    ensureDatalist("segmentoList").innerHTML = allSegments().map((s) => `<option value="${esc(s)}">`).join("");
    // recommended ticker autocomplete (from classification)
    ensureDatalist("classTickerList").innerHTML = state.classification.map((s) => `<option value="${esc(s.ticker)}">${esc(s.name)} · ${esc(s.setor)}${GROUP_SEP}${esc(s.segmento)}</option>`).join("");
    // sugestões para a linha de renda fixa: ETFs de RF da base + formatos comuns
    const rfEtfs = state.classification.filter((s) => s.setor === "Renda Fixa").map((s) => s.ticker);
    ensureDatalist("rfList").innerHTML = rfEtfs.concat([
      "Tesouro Selic", "Tesouro IPCA+", "Tesouro Prefixado",
      "CDB", "LCI", "LCA", "CRI", "CRA", "Debênture incentivada", "Fundo DI",
    ]).map((v) => `<option value="${esc(v)}">`).join("");
  }
  function ensureDatalist(id) {
    let dl = root.querySelector("#" + id);
    if (!dl) { dl = document.createElement("datalist"); dl.id = id; root.appendChild(dl); }
    return dl;
  }

  /* ---- carteira anterior (agrupada por classe) ---- */
  function rawValue(row) {
    const rate = parseNum(state.usdRate) || 0;
    const mult = row.usd && rate > 0 ? rate : 1;
    return parseNum(row.qty) * parseNum(row.precoAtual) * mult;
  }
  function renderPrev() {
    const host = $("#prevTable");
    const total = prevComputed().total;
    const rate = parseNum(state.usdRate) || 0;
    if (!state.prev.length) {
      host.innerHTML = `<div class="empty">Nenhuma posição. Importe do Excel (⬆) ou clique em “+ Ação”.</div>`;
    } else {
      const groups = {};
      state.prev.forEach((r, i) => { const c = classOf(r); (groups[c] = groups[c] || []).push(i); });
      const order = ASSET_CLASSES.filter((c) => groups[c]).concat(Object.keys(groups).filter((c) => !ASSET_CLASSES.includes(c)));
      const multi = order.length > 1;

      const rowHtml = (i) => {
        const row = state.prev[i];
        const r = resolve(row.ticker);
        const qty = parseNum(row.qty), pm = parseNum(row.precoMedio), pa = parseNum(row.precoAtual);
        const mult = row.usd && rate > 0 ? rate : 1;
        const value = qty * pa * mult, resPct = pm > 0 ? (pa / pm - 1) * 100 : 0, w = total > 0 ? value / total * 100 : 0;
        const has = qty > 0 && pa > 0;
        const noTicker = !row.ticker && row.name;
        return `<tr class="prow2" data-i="${i}">
          <td class="col-tk">
            ${noTicker
            ? `<div class="prow2__rf" title="${esc(row.name)}">${esc(row.name)}</div>`
            : `<input class="prev-ticker" list="tickerList" value="${esc(row.ticker || "")}" placeholder="Ticker" />
               <div class="prow2__name">${esc(row.ticker ? (row.name || (r.inClass || r.inRec ? r.name : (row.setor || "—"))) : "")}</div>`}
          </td>
          <td class="num"><input class="prev-qty" type="text" inputmode="numeric" value="${esc(row.qty ?? "")}" placeholder="0" /></td>
          <td class="num"><input class="prev-pm" type="text" inputmode="decimal" value="${esc(row.precoMedio ?? "")}" placeholder="0,00" /></td>
          <td class="num"><input class="prev-pa" type="text" inputmode="decimal" value="${esc(row.precoAtual ?? "")}" placeholder="0,00" /></td>
          <td class="ta-center"><input type="checkbox" class="prev-usd" ${row.usd ? "checked" : ""} title="Posição em dólar (converte pela cotação)" /></td>
          <td class="num ${resPct >= 0 ? "pos" : "neg"}">${has ? fmtPct(resPct) : "—"}</td>
          <td class="num">${has ? fmtBRL(value) : "—"}</td>
          <td class="num strong">${has ? fmt(w) + "%" : "—"}</td>
          <td><button class="btn btn--sm" data-edit-position="prev" data-index="${i}">${esc(row.action||'Definir decisão')}</button><button class="iconbtn prev-del" title="Remover">×</button></td>
        </tr>`;
      };

      let body = "";
      order.forEach((cls) => {
        const idxs = groups[cls];
        if (multi) {
          const cTotal = idxs.reduce((a, i) => a + rawValue(state.prev[i]), 0);
          const cPct = total > 0 ? cTotal / total * 100 : 0;
          body += `<tr class="ptable__group" data-cls="${esc(cls)}"><td colspan="9"><span class="ptable__group-name">${esc(cls)}</span><span class="ptable__group-val">${fmtBRL(cTotal)} · ${fmt(cPct)}%</span></td></tr>`;
        }
        idxs.forEach((i) => { body += rowHtml(i); });
      });
      host.innerHTML = `<div class="ptable-wrap"><table class="ptable">
        <thead><tr>
          <th>Ativo</th><th class="num">Qtd.</th><th class="num">Preço médio</th><th class="num">Preço atual</th>
          <th class="ta-center">US$</th><th class="num">Result.</th><th class="num">Valor</th><th class="num">%</th><th>Decisão</th>
        </tr></thead>
        <tbody>${body}</tbody>
      </table></div>`;
    }
    const bar = $("#prevTotalBar");
    if (bar) bar.innerHTML = state.prev.length
      ? `<div class="pt-left"><span class="field__label">Valor total da carteira</span><strong>${fmtBRL(total)}</strong></div>
         <div class="pt-right"><span class="field__label">Dólar (USD/BRL)</span><span class="pt-input">R$ <input id="usdRateInput" type="text" inputmode="decimal" value="${esc(state.usdRate)}" /></span></div>`
      : "";
  }
  function metaHtml(r) {
    if (r.setor === "—" && !r.ticker) return `<span>—</span>`;
    return `<span>${esc(r.inClass || r.inRec ? r.name : "fora do universo")}</span>` +
      (r.setor !== "—" ? `<span class="dot"></span><span>${esc(r.setor)}</span>` : "") +
      (r.segmento !== "—" ? `<span class="dot"></span><span>${esc(r.segmento)}</span>` : "") +
      (r.turnaround ? `<span class="dot"></span><span class="tag tag--turn">turn around</span>` : "");
  }

  /* ---- nova carteira ---- */
  function renderNew() {
    const host = $("#newTable");
    const invT = investTotal();
    if (!state.next.length) {
      host.innerHTML = `<div class="empty">Nenhuma ação selecionada. Use “Gerar Top Picks” ou adicione manualmente.</div>`;
    } else {
      host.innerHTML = state.next.map((row, i) => {
        const r = resolve(row.ticker);
        const w = Number(row.weight) || 0;
        // o campo de R$ é editável: digitar aqui recalcula a % automaticamente
        const rs = invT > 0 && w > 0 ? fmtNum2(invT * w / 100) : "";
        const cls = classOfNext(row);
        // linha livre = renda fixa sem ticker (CDB, Tesouro, LCI…)
        const livre = isFreeRow(row);
        const clsSel = `<select class="new-cls" title="Classe do ativo">${
          NEW_CLASSES.map((c) => `<option ${c === cls ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>`;
        return `
        <div class="prow ${livre ? "prow--rf" : ""}" data-i="${i}">
          <div class="prow__stock">
            ${livre
            ? `<input class="new-name" list="rfList" value="${esc(row.name || "")}" placeholder="Ex.: CDB Banco X 110% CDI, Tesouro Selic 2029, LFTS11" />`
            : `<select class="new-ticker">${optionList(row.ticker)}</select>`}
            <div class="prow__meta">
              ${livre
              ? clsSel
              : `${r.setor !== "—" ? `<span>${esc(r.setor)}</span><span class="dot"></span><span>${esc(r.segmento)}</span>` : `<span>selecione…</span>`}
                 ${r.turnaround ? `<span class="dot"></span><span class="tag tag--turn">turn around</span>` : ""}
                 ${cls !== "Renda Variável" ? `<span class="dot"></span><span class="tag">${esc(cls)}</span>` : ""}`}
            </div>
          </div>
          <div class="prow__weight">
            <div class="wfield">
              <input class="new-weight" type="number" min="0" max="100" step="any" value="${row.weight ?? ""}" placeholder="0" />
              <span class="suffix">%</span>
            </div>
            <div class="wfield wfield--rs">
              <span class="pfx">R$</span>
              <input class="new-rs" type="text" inputmode="decimal" value="${esc(rs)}"
                placeholder="${invT > 0 ? "0,00" : "defina o total"}" ${invT > 0 ? "" : "disabled"}
                title="${invT > 0 ? "Digite o valor em reais — a % é calculada sozinha" : "Informe o valor total a alocar para usar este campo"}" />
            </div>
          </div>
          <div class="prow__del"><button class="btn btn--sm" data-edit-position="next" data-index="${i}">Detalhes</button><button class="iconbtn new-del" title="Remover">×</button></div>
          <details class="sp-proposal-reason"><summary>Editar argumentos</summary><label>Texto usado nos documentos<textarea class="new-reason" rows="3" placeholder="Tese e argumentos usados nos documentos">${esc(row.reason ?? rationale(r))}</textarea></label></details>
        </div>`;
      }).join("");
    }
    setSumPill($("#newSumPill"), state.next.reduce((a, b) => a + (Number(b.weight) || 0), 0));
    renderNewTotal();
    renderSectorWeights();
  }
  function sectorRows() {
    return state.next.map((r,index)=>({...r,index,setor:resolve(r.ticker).setor})).filter(r=>r.ticker && isRV(r));
  }
  function renderSectorWeights() {donutSetores($('#sectorDonut'),sectorRows());}
  function renderNewTotal() {
    const bar = $("#newTotalBar"); if (!bar) return;
    const invT = investTotal();
    const hasPrev = prevComputed().total > 0;
    const allocW = state.next.reduce((a, b) => a + (Number(b.weight) || 0), 0);
    bar.innerHTML = `
      <div class="pt-left">
        <span class="field__label">Valor total a alocar</span>
        <span class="pt-input">R$ <input id="investTotalInput" aria-label="Capital para alocar" type="text" inputmode="decimal" value="${esc(state.investTotal ?? "")}" placeholder="${fmtNum2(invT)}" /></span><span class="pt-note">Em branco: calculado a partir do patrimônio ou dos recursos liberados.</span>
      </div>
      <div class="pt-right" id="ptRight">Alocado <strong>${fmtBRL(invT * allocW / 100)}</strong><span class="pt-note">${fmt(allocW)}%</span></div>`;
  }
  function renderNewTotalRight() {
    const el = $("#ptRight"); if (!el) return;
    const invT = investTotal();
    const allocW = state.next.reduce((a, b) => a + (Number(b.weight) || 0), 0);
    el.innerHTML = `Alocado <strong>${fmtBRL(invT * allocW / 100)}</strong><span class="pt-note">${fmt(allocW)}%</span>`;
  }
  // atualiza células computadas da carteira anterior sem re-renderizar (mantém foco)
  function updatePrevComputed() {
    const total = prevComputed().total;
    const rate = parseNum(state.usdRate) || 0;
    $$("#prevTable .prow2").forEach((tr) => {
      const i = +tr.dataset.i; const row = state.prev[i]; if (!row) return;
      const qty = parseNum(row.qty), pm = parseNum(row.precoMedio), pa = parseNum(row.precoAtual);
      const mult = row.usd && rate > 0 ? rate : 1;
      const value = qty * pa * mult, resPct = pm > 0 ? (pa / pm - 1) * 100 : 0, w = total > 0 ? value / total * 100 : 0;
      const has = qty > 0 && pa > 0;
      const c = tr.querySelectorAll("td");
      // 0 ativo · 1 qty · 2 pm · 3 pa · 4 usd · 5 result · 6 valor · 7 % · 8 del
      c[5].textContent = has ? fmtPct(resPct) : "—"; c[5].className = "num " + (resPct >= 0 ? "pos" : "neg");
      c[6].textContent = has ? fmtBRL(value) : "—";
      c[7].textContent = has ? fmt(w) + "%" : "—"; c[7].className = "num strong";
    });
    // cabeçalhos de classe
    $$("#prevTable .ptable__group").forEach((tr) => {
      const cls = tr.dataset.cls;
      const cTotal = state.prev.filter((r) => classOf(r) === cls).reduce((a, r) => a + rawValue(r), 0);
      const cPct = total > 0 ? cTotal / total * 100 : 0;
      const v = tr.querySelector(".ptable__group-val"); if (v) v.textContent = `${fmtBRL(cTotal)} · ${fmt(cPct)}%`;
    });
    const strong = $("#prevTotalBar .pt-left strong"); if (strong) strong.textContent = fmtBRL(total);
  }
  function updateNewRs() {
    const invT = investTotal();
    $$("#newTable .prow").forEach((row) => {
      const i = +row.dataset.i; const w = Number(state.next[i] && state.next[i].weight) || 0;
      const inp = row.querySelector(".new-rs");
      if (!inp || document.activeElement === inp) return;   // não atropela quem está digitando
      inp.value = invT > 0 && w > 0 ? fmtNum2(invT * w / 100) : "";
      inp.disabled = !(invT > 0);
      inp.placeholder = invT > 0 ? "0,00" : "defina o total";
      inp.title = invT > 0
        ? "Digite o valor em reais — a % é calculada sozinha"
        : "Informe o valor total a alocar para usar este campo";
    });
  }

  function optionList(selected) {
    const used = new Set(state.next.map((r) => (r.ticker || "").toUpperCase()));
    const sel = (selected || "").toUpperCase();
    let html = `<option value="">— selecione —</option>`;
    /* Um papel que está na carteira mas fora das Stock picking precisa da
       própria <option>: sem ela o select não encontra o valor, mostra
       "— selecione —" mesmo com o ticker gravado, e o primeiro clique na linha
       apaga o papel de verdade. Acontece sempre que a carteira vem de fora —
       Excel importado traz o que o cliente tem, não o que a casa recomenda.
       O universo inteiro não serve aqui: são ~1.500 papéis por linha. */
    if (sel && !recByTicker(sel)) {
      const r = resolve(sel);
      html += `<optgroup label="Na carteira (fora das recomendadas)">` +
        `<option value="${esc(sel)}" selected>${esc(sel)}` +
        `${r.name && r.name !== sel ? " · " + esc(r.name) : ""}</option></optgroup>`;
    }
    const bySector = {};
    state.recommended.forEach((s) => { (bySector[s.setor || "—"] ||= []).push(s); });
    Object.keys(bySector).sort().forEach((setor) => {
      html += `<optgroup label="${esc(setor)}">`;
      bySector[setor].sort((a, b) => a.ticker.localeCompare(b.ticker)).forEach((s) => {
        const dis = used.has(s.ticker.toUpperCase()) && s.ticker.toUpperCase() !== sel;
        html += `<option value="${esc(s.ticker)}" ${s.ticker.toUpperCase() === sel ? "selected" : ""} ${dis ? "disabled" : ""}>${esc(s.ticker)} · ${esc(s.name)}${s.turnaround ? " ⟳" : ""}</option>`;
      });
      html += `</optgroup>`;
    });
    return html;
  }

  function setSumPill(el, sum) {
    el.textContent = fmt(sum) + "%";
    el.classList.toggle("is-good", Math.abs(sum - 100) < 0.5 && sum > 0);
    el.classList.toggle("is-bad", sum > 0 && Math.abs(sum - 100) >= 0.5);
  }

  /* ---- compliance side panel ---- */
  function renderCompliance() {
    const a = analyze(state.next);
    const checks = buildChecks(a, state.params);
    /* Na tela só aparece o que está errado. Regra cumprida não é informação —
       é ruído, e eram seis linhas verdes ocupando a lateral inteira. */
    // qualquer estado que não seja "cumprida" ou informativo vira aviso
    const problemas = checks.filter((c) => c.state !== "ok" && c.state !== "info");
    const box = $("#alertas");
    if (box) {
      box.hidden = !problemas.length;
      box.innerHTML = problemas.map((c) => `
        <div class="alerta alerta--${c.state}">
          <b>${esc(c.title)}</b><span>${esc(c.sub)}</span>
        </div>`).join("");
    }

    $("#checks").innerHTML = checks.map((c) => `
      <li class="check ${c.state}">
        <span class="check__icon">${c.state === "ok" ? "✓" : c.state === "warn" ? "!" : c.state === "info" ? "i" : "✕"}</span>
        <span class="check__text"><strong>${esc(c.title)}</strong><br><span class="check__sub">${esc(c.sub)}</span></span>
      </li>`).join("");

    // alocação por classe de ativo (sobre o total da carteira)
    const cbars = $("#classBars"), cbox = $("#classAlloc");
    if (cbox) cbox.style.display = a.classes.length > 1 ? "" : "none";
    if (cbars) {
      cbars.innerHTML = a.macros.map((m) => {
        const p = a.total > 0 ? m.weight / a.total * 100 : 0;
        // só detalha quando a macro tem mais de uma classe (ex.: ações + FII)
        const det = m.partes.length > 1
          ? `<div class="bar__det">${m.partes.map((x) =>
              `${esc(x.cls === "Renda Variável" ? "Ações" : x.cls)} ${fmt(a.total > 0 ? x.weight / a.total * 100 : 0)}%`
            ).join(" · ")}</div>` : "";
        return `<div class="bar">
          <span class="bar__name" title="${esc(m.items.join(", "))}">${esc(m.cls)}</span>
          <span class="bar__track"><span class="bar__fill" style="width:${clamp(p, 0, 100)}%"></span></span>
          <span class="bar__val">${fmt(p)}%</span>
        </div>${det}`;
      }).join("") || `<p class="check__sub">—</p>`;
    }

    // alocação por setor + segmento — dentro da parcela de renda variável
    const bars = $("#sectorBars");
    if (!a.groups.length) {
      bars.innerHTML = `<p class="check__sub">—</p>`;
    } else {
      const max = state.params.maxGroup;
      bars.innerHTML = a.groups.map((g) => {
        const pct = clamp((g.sleeve / Math.max(max, g.sleeve)) * 100, 0, 100);
        const over = g.sleeve > max + 1e-6;
        return `<div class="bar">
          <span class="bar__name" title="${esc(g.group)}">${esc(g.segmento === "—" ? g.setor : g.segmento)}</span>
          <span class="bar__track"><span class="bar__fill ${over ? "over" : ""}" style="width:${pct}%"></span></span>
          <span class="bar__val">${fmt(g.sleeve)}%</span>
        </div>`;
      }).join("");
    }

    const allOk = checks.every((c) => c.state === "ok" || c.state === "info");
    const note = $("#pdfNote");
    for (const id of ["#btnPdf", "#btnDeckDiv", "#btnDeckVal"]) $(id).disabled = !state.next.some(r => r.ticker || r.name);
    if (a.total === 0) note.textContent = "Monte a nova carteira para gerar o PDF.";
    else if (allOk) note.textContent = "Carteira em conformidade com todos os parâmetros.";
    else note.textContent = "Atenção: há parâmetros fora do limite (o PDF ainda pode ser gerado).";
  }

  /* ---- preferência por setor + segmento (dois níveis arrastáveis) ---- */
  function renderGroupPref() {
    const host = $("#gprefList");
    if (!host) return;
    if (!state.groupPref.length) { host.innerHTML = `<span class="check__sub">Adicione ações recomendadas para definir preferências.</span>`; return; }
    // agrupa por setor preservando a ordem de groupPref
    const order = [], bySetor = {};
    state.groupPref.forEach((k) => { const { setor, segmento } = parseGroup(k); if (!(setor in bySetor)) { bySetor[setor] = []; order.push(setor); } bySetor[setor].push({ k, segmento }); });
    const exp = new Set(state.gprefExpanded || []);
    host.innerHTML = `<div class="gpsetors" id="gpsetors">` + order.map((setor, si) => `
      <div class="gpsetor ${exp.has(setor) ? "" : "is-collapsed"}" data-setor="${esc(setor)}">
        <div class="gpsetor__head"><span class="rowdrag" title="Arraste o setor">⠿</span><span class="gpsetor__idx">#${si + 1}</span><span class="gpsetor__name">${esc(setor)}</span><span class="gpsetor__count">${bySetor[setor].length} ${bySetor[setor].length === 1 ? "segmento" : "segmentos"}</span><button class="btn gp-up" ${si === 0 ? "disabled" : ""} aria-label="Subir setor ${esc(setor)}">↑</button><button class="btn gp-down" ${si === order.length-1 ? "disabled" : ""} aria-label="Descer setor ${esc(setor)}">↓</button><button class="btn gp-toggle" aria-expanded="${exp.has(setor)}" aria-label="Mostrar ou recolher segmentos de ${esc(setor)}">Segmentos ⌄</button></div>
        <div class="gpsetor__segs" data-setor="${esc(setor)}">
          ${bySetor[setor].map((g, gi) => `<div class="gpseg" data-key="${esc(g.k)}"><span class="rowdrag" title="Arraste o segmento">⠿</span><span class="gpseg__idx">${gi + 1}.</span><span class="gpseg__name">${esc(g.segmento)}</span><button class="btn gp-up" ${gi === 0 ? "disabled" : ""} aria-label="Subir segmento ${esc(g.segmento)}">↑</button><button class="btn gp-down" ${gi === bySetor[setor].length-1 ? "disabled" : ""} aria-label="Descer segmento ${esc(g.segmento)}">↓</button></div>`).join("")}
        </div>
      </div>`).join("") + `</div>`;
    makeReorder($("#gpsetors"), commitGroupPref, ".gpsetor");          // reordena setores
    $$("#gpsetors .gpsetor__segs").forEach((c) => makeReorder(c, commitGroupPref, ".gpseg")); // reordena segmentos dentro do setor
  }
  function toggleGroupSetor(setor, block) {
    const exp = new Set(state.gprefExpanded || []);
    if (exp.has(setor)) { exp.delete(setor); block.classList.add("is-collapsed"); }
    else { exp.add(setor); block.classList.remove("is-collapsed"); }
    block.querySelector(".gp-toggle")?.setAttribute("aria-expanded", String(exp.has(setor)));
    state.gprefExpanded = [...exp]; save();
  }
  // a ordem dos segmentos no DOM (já agrupados por setor) é a nova groupPref
  function commitGroupPref() {
    state.groupPref = $$("#gpsetors .gpseg").map((el) => el.dataset.key);
    renderGroupPref(); renderRecommended(); renderCompliance(); save();
  }

  /* ---- ações recomendadas (agrupadas por setor, arrastáveis) ---- */
  // Browsing state is local to this screen, never part of the shared research.
  let openRecSector = null;
  const collapsedSearchSectors = new Set();
  function renderRecommended() {
    const q = ($("#recSearch").value || "").trim().toLowerCase();
    const list = $("#recList"), filter = $('#recSector');
    const selected = filter.value;
    const sectors = [...new Set(state.recommended.map(s=>resolve(s.ticker).setor))].sort();
    filter.innerHTML = '<option value="">Todos os setores</option>' + sectors.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');
    filter.value = sectors.includes(selected) ? selected : '';
    const visible = state.recommended.filter(s=>{
      const r=resolve(s.ticker);
      return (!filter.value || r.setor===filter.value) && (!q || [s.ticker,s.name,r.setor,r.segmento].some(v=>(v||'').toLowerCase().includes(q)));
    });
    const bySector = new Map();
    visible.forEach(s=>{const sector=resolve(s.ticker).setor;if(!bySector.has(sector))bySector.set(sector,[]);bySector.get(sector).push(s);});
    const priority=[...new Set(state.groupPref.map(k=>parseGroup(k).setor))];
    const ordered=[...bySector.keys()].sort((a,b)=>(priority.indexOf(a)<0?999:priority.indexOf(a))-(priority.indexOf(b)<0?999:priority.indexOf(b))||a.localeCompare(b));
    list.classList.toggle('is-overview', !q && !filter.value && !openRecSector);
    list.innerHTML=ordered.map((sector,i)=>{
      const rows=bySector.get(sector), expanded=q ? !collapsedSearchSectors.has(sector) : openRecSector===sector;
      return `<section class="recsec">
        <button class="recsec__head r-sector" data-sector="${esc(sector)}" aria-expanded="${expanded}" aria-controls="rec-sector-${i}">
          <span class="recsec__title">${esc(sector)}</span>
          <span class="recsec__preview">${rows.slice(0,3).map(s=>esc(s.ticker || 'Nova ação')).join(' · ')}${rows.length>3?' …':''}</span>
          <span class="recsec__count">${rows.length} ${rows.length===1?'ação':'ações'}</span><span class="recsec__chevron" aria-hidden="true">${expanded?'−':'+'}</span>
        </button>
        <div class="recsec__rows" id="rec-sector-${i}" data-setor="${esc(sector)}" ${expanded?'':'hidden'}>
          <div class="rec-columns"><span>Ação · ordem de preferência</span><span>Top Picks</span><span>Ordem</span></div>
          ${rows.map(recRowHtml).join('')}
        </div></section>`;
    }).join('') || '<div class="empty">Nenhuma ação encontrada. Ajuste a busca ou adicione uma ação.</div>';
    // A partial search cannot commit an incomplete sector order.
    if(!q) $$('#recList .recsec__rows').forEach(c=>makeReorder(c,()=>commitSetorOrder(c),'.recrow'));
    $('#recFoot').textContent=`${state.recommended.length} ações · ${sectorsOfRec().length} setores · ${state.recommended.filter(s=>s.enabled!==false).length} nos Top Picks` + ((q||filter.value)?` · ${visible.length} ${visible.length===1?"encontrada":"encontradas"}`:'');
  }
  function recRowHtml(s) {
    const sectorRows=state.recommended.filter(x=>resolve(x.ticker).setor===resolve(s.ticker).setor), pos=sectorRows.indexOf(s);
    return `<article class="recrow recrow--compact${s.enabled===false?' is-excluded':''}" data-id="${esc(s.id)}">
      <span class="rowdrag" title="Arraste para reordenar">⠿</span><span class="rowrank">${pos+1}</span>
      <button class="r-edit" aria-label="Editar ${esc(s.ticker || 'nova ação')}"><strong>${esc(s.ticker || 'Nova ação')}</strong><span>${esc(s.name || 'Preencher dados')}</span></button>
      <input type="checkbox" class="r-enabled" aria-label="Usar ${esc(s.ticker || 'nova ação')} nos Top Picks" ${s.enabled===false?'':'checked'}>
      <div class="sp-order"><button class="btn r-up" ${pos===0?'disabled':''} aria-label="Subir ${esc(s.ticker)}">↑</button><button class="btn r-down" ${pos===sectorRows.length-1?'disabled':''} aria-label="Descer ${esc(s.ticker)}">↓</button></div>
      <button class="r-edit r-details" aria-label="Ver detalhes de ${esc(s.ticker || 'nova ação')}">Detalhes →</button>
    </article>`;
  }
  function openRecEditor(id) {
    const s=state.recommended.find(x=>x.id===id);if(!s)return;
    const dialog=$('#recEditor'); dialog.dataset.stockId=id;
    $('#recEditorTitle').textContent=s.ticker ? `${s.ticker} · ${s.name || 'Ação'}` : 'Adicionar ação';
    $('#recEditorBody').innerHTML=recEditorHtml(s);
    if(!dialog.open)dialog.showModal();
    $('#recEditor .r-ticker')?.focus();
  }
  function recEditorHtml(s) {
    const r = resolve(s.ticker);
    return `<article class="recrow${s.enabled === false ? ' is-excluded' : ''}" data-id="${esc(s.id)}">
      <div class="sp-editor-meta"><span>${esc(r.setor)} · ${esc(r.segmento)}</span><label><input class="r-enabled" type="checkbox" ${s.enabled===false?'':'checked'}> Usar nos Top Picks</label></div>
      <div class="sp-stock-fields">
      <label>Ticker<input class="r-ticker" list="classTickerList" value="${esc(s.ticker || '')}" placeholder="Ticker"></label>
      <label>Empresa<input class="r-name" value="${esc(s.name || '')}" placeholder="Empresa"><span class="recrow__seg">${esc(r.segmento)}</span></label>
      <label>Dividend yield (%)<input class="r-dy" inputmode="decimal" value="${esc(s.dy ?? '')}" placeholder="Não informado"></label>
      <label>Potencial de alta (%)<input class="r-upside" inputmode="decimal" value="${esc(s.upside ?? '')}" placeholder="Não informado"></label>
      </div>
      <fieldset class="sp-arguments"><legend>Argumentos da seleção</legend>${[...new Set([...ARGUMENTS,...(s.arguments || [])])].map(arg => `<label><input type="checkbox" class="r-argument" value="${esc(arg)}" ${(s.arguments || []).includes(arg) ? 'checked' : ''}>${esc(arg)}</label>`).join('')}
      <label class="sp-turn"><input type="checkbox" class="r-turn" ${s.turnaround ? 'checked' : ''}> Enquadrar no limite de turnaround</label></fieldset>
      <label class="sp-thesis">Tese de investimento<textarea class="r-thesis" rows="2" placeholder="Escreva os fundamentos, catalisadores e riscos da recomendação…">${esc(s.thesis || '')}</textarea></label>
      <div class="sp-editor-remove"><button class="btn btn--danger r-del">Remover ação da lista</button></div>
      </article>`;
  }

  function commitSetorOrder(container) {
    const ids = $$(".recrow", container).map((el) => el.dataset.id);
    const setor = container.dataset.setor;
    const items = ids.map((id) => state.recommended.find((x) => x.id === id)).filter(Boolean);
    let k = 0;
    state.recommended = state.recommended.map((it) => (resolve(it.ticker).setor === setor ? items[k++] : it));
    renderRecommended(); renderCompliance(); save();
  }

  /* ---- drag & drop reorder (genérico; escopo = filhos diretos) ---- */
  function makeReorder(container, onCommit, itemSel) {
    $$(":scope > " + itemSel, container).forEach((row) => {
      const handle = row.querySelector(".rowdrag");
      if (!handle) return;
      const arm = () => row.setAttribute("draggable", "true");
      const disarm = () => row.removeAttribute("draggable");
      handle.addEventListener("mousedown", arm);
      handle.addEventListener("mouseup", disarm);
      row.addEventListener("dragstart", (e) => { e.stopPropagation(); row.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", row.dataset.id || row.dataset.key || ""); } catch (_) {} });
      row.addEventListener("dragend", (e) => { e.stopPropagation(); row.classList.remove("dragging"); disarm(); onCommit(); });
    });
    if (!container.__dragBound) {
      container.__dragBound = true;
      container.addEventListener("dragover", (e) => {
        const cur = container.querySelector(":scope > .dragging"); if (!cur) return; // só trata drags dos próprios filhos
        e.preventDefault();
        const t = getDropTarget(container, itemSel, e.clientX, e.clientY);
        if (!t.el) { container.appendChild(cur); return; }
        if (t.before) container.insertBefore(cur, t.el);
        else container.insertBefore(cur, t.el.nextSibling);
      });
    }
  }
  // item mais próximo do ponteiro (entre filhos diretos); serve para listas verticais
  function getDropTarget(container, sel, x, y) {
    let best = { dist: Infinity, el: null, before: true };
    $$(`:scope > ${sel}:not(.dragging)`, container).forEach((child) => {
      const b = child.getBoundingClientRect();
      const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
      const d = Math.hypot(x - cx, y - cy);
      if (d < best.dist) {
        const before = Math.abs(y - cy) > b.height * 0.5 ? y < cy : x < cx;
        best = { dist: d, el: child, before };
      }
    });
    return best;
  }

  /* ---- universo / classificação (do XLSX) ---- */
  const CLS_PAGE = 80;
  function renderClassification() {
    const q = ($("#clsSearch").value || "").trim().toLowerCase();
    const all = state.classification.filter((s) => !q || [s.ticker, s.name, s.setor, s.segmento].some((v) => (v || "").toLowerCase().includes(q)));
    const rows = q ? all : all.slice(0, CLS_PAGE);
    $("#clsBody").innerHTML = rows.map((s) => `
      <tr data-id="${s.id}">
        <td class="col-ticker"><input class="c-ticker" value="${esc(s.ticker || "")}" /></td>
        <td class="col-name"><input class="c-name" value="${esc(s.name || "")}" /></td>
        <td class="col-sector"><input class="c-setor" list="setorList" value="${esc(s.setor || "")}" /></td>
        <td class="col-sector"><input class="c-seg" list="segmentoList" value="${esc(s.segmento || "")}" /></td>
        <td><button class="iconbtn c-del" title="Remover">×</button></td>
      </tr>`).join("");
    $("#clsFoot").textContent = `${state.classification.length} papéis · ${allSectors().length} setores · ${allSegments().length} segmentos` +
      (q ? ` · mostrando ${all.length}` : (all.length > CLS_PAGE ? ` · mostrando ${CLS_PAGE} (busque para ver mais)` : ""));
  }

  /* ====================================================================== *
   *  EVENTS
   * ====================================================================== */
  function bind() {
    $('#btnRetrySync').addEventListener('click', async()=>{client.DB.resetConflict();await hydrateFromCloud();});
    $('#btnReloadShared').addEventListener('click',async()=>{
      if(!confirm('Carregar a configuração da equipe e descartar as alterações locais de ações, teses, ordem e regras? Exporte seu rascunho antes se precisar preservar essas edições. A proposta atual será mantida.'))return;
      localStorage.removeItem(LS_PENDING);client.DB.resetConflict();cloudReady=false;await hydrateFromCloud();
    });
    $$(".tab").forEach((t) => t.addEventListener("click", () => {
      $$(".tab").forEach((x) => x.classList.remove("is-active"));
      $$(".tabpane").forEach((x) => x.classList.remove("is-active"));
      $$(".tab").forEach(x => x.setAttribute("aria-selected", String(x === t)));
      navigate(t.dataset.tab);
      t.classList.add("is-active");
      $(`.tabpane[data-pane="${t.dataset.tab}"]`).classList.add("is-active");
    }));

    $("#clientName").addEventListener("input", (e) => { state.client.name = e.target.value; save(); });
    $("#clientProfile").addEventListener("change", (e) => { state.client.profile = e.target.value; save(); });
    $("#refDate").addEventListener("change", (e) => { state.client.refDate = e.target.value; save(); });
    $("#analystName").addEventListener("input", (e) => { state.client.analyst = e.target.value; save(); });

    const pmap = { pMaxGroup: "maxGroup", pMaxStock: "maxStock", pMinSectors: "minSectors", pMaxTurn: "maxTurnaround" };
    Object.entries(pmap).forEach(([id, key]) => {
      $("#" + id).addEventListener("input", (e) => {
        state.params[key] = clamp(Number(e.target.value) || 0, 0, key === "minSectors" ? 20 : 100);
        renderCompliance(); save();
      });
    });
    $("#btnResetParams").addEventListener("click", () => {
      state.params = { ...DATA.defaultParams };
      renderParams(); renderCompliance(); save(); toast("Parâmetros restaurados ao padrão.");
    });

    /* carteira anterior */
    $("#btnAddPrev").addEventListener("click", () => { state.prev.push({ ticker: "", qty: "", precoMedio: "", precoAtual: "" }); renderPrev(); renderNew(); renderCompliance(); save(); });
    $("#btnClearPrev").addEventListener("click", () => {
      if (!state.prev.length) return;
      if (!confirm("Limpar todas as posições da carteira anterior?")) return; // importar do Excel dá trabalho — confirma antes
      state.prev = [];
      renderPrev(); renderNew(); renderCompliance(); save();
      toast("Carteira anterior limpa.");
    });
    $("#btnUpdatePrices").addEventListener("click", updatePrices);
    $("#btnImportPrev").addEventListener("click", () => $("#filePrev").click());
    $("#filePrev").addEventListener("change", importPrevXlsx);
    $("#prevTable").addEventListener("input", (e) => {
      const row = e.target.closest(".prow2"); if (!row) return;
      const i = +row.dataset.i; const cl = e.target.classList;
      if (cl.contains("prev-ticker")) {
        state.prev[i].ticker = e.target.value.toUpperCase();
        const nm = row.querySelector(".prow2__name"); const r = resolve(state.prev[i].ticker);
        if (nm) nm.textContent = state.prev[i].ticker ? (r.inClass || r.inRec ? r.name : "—") : "";
      } else if (cl.contains("prev-qty")) state.prev[i].qty = e.target.value;
      else if (cl.contains("prev-pm")) state.prev[i].precoMedio = e.target.value;
      else if (cl.contains("prev-pa")) state.prev[i].precoAtual = e.target.value;
      // atualiza valores computados (result/valor/%/total) e R$ da nova carteira
      updatePrevComputed(); updateNewRs(); renderNewTotal();
      if (cl.contains("prev-ticker")) renderCompliance();
      save();
    });
    $("#prevTable").addEventListener("change", (e) => {
      if (!e.target.classList.contains("prev-usd")) return;
      const row = e.target.closest(".prow2"); if (!row) return;
      state.prev[+row.dataset.i].usd = e.target.checked;
      renderPrev(); updateNewRs(); renderNewTotal(); save();  // re-render p/ atualizar grupos e valores
    });
    $("#prevTable").addEventListener("click", (e) => {
      if (!e.target.classList.contains("prev-del")) return;
      state.prev.splice(+e.target.closest(".prow2").dataset.i, 1); renderPrev(); renderNew(); renderCompliance(); save();
    });
    // cotação do dólar (afeta posições em USD)
    $("#prevTotalBar").addEventListener("input", (e) => {
      if (e.target.id !== "usdRateInput") return;
      state.usdRate = e.target.value;
      updatePrevComputed(); updateNewRs(); renderNewTotal(); save();
    });
    // valor total manual (quando não há carteira anterior)
    $("#newTotalBar").addEventListener("input", (e) => {
      if (e.target.id !== "investTotalInput") return;
      state.investTotal = e.target.value;
      updateNewRs(); renderNewTotalRight(); save();
    });

    /* nova carteira */
    /* Carteira montada a partir das carteiras da casa (casa.js). Chega com os
       pesos já combinados e somando 100% — aqui só vira linha da nova carteira. */
    root.addEventListener("casa:gerar", (ev) => {
      const { ativos } = ev.detail || {};
      if (!ativos || !ativos.length) return;
      state.next = ativos.map((a) => ({
        ticker: a.ticker,
        weight: Number(a.pct),
        reason: rationale(resolve(a.ticker)),
      }));
      renderNew(); renderCompliance(); save();
      toast(ativos.length + " ativos gerados pelas carteiras da casa.", "good");
    });

    $("#btnAddNew").addEventListener("click", () => { state.next.push({ ticker: "", weight: "", reason: "" }); renderNew(); renderCompliance(); save(); });
    $("#btnImportNew").addEventListener("click", () => $("#fileNew").click());
    $("#fileNew").addEventListener("change", importNextXlsx);
    $("#newTable").addEventListener("input", (e) => {
      const row = e.target.closest(".prow"); if (!row) return;
      const i = +row.dataset.i;
      if (e.target.classList.contains("new-reason")) { state.next[i].reason = e.target.value; save(); }
      else if (e.target.classList.contains("new-weight")) {
        state.next[i].weight = e.target.value === "" ? "" : Number(e.target.value);
        setSumPill($("#newSumPill"), state.next.reduce((a, b) => a + (Number(b.weight) || 0), 0));
        // espelha em R$ (sem tocar no campo que está sendo digitado)
        const rsInp = row.querySelector(".new-rs"); const w = Number(state.next[i].weight) || 0; const invT = investTotal();
        if (rsInp) rsInp.value = invT > 0 && w > 0 ? fmtNum2(invT * w / 100) : "";
        renderNewTotalRight(); renderSectorWeights(); renderCompliance(); save();
      } else if (e.target.classList.contains("new-rs")) {
        // caminho inverso: valor em reais → % da carteira
        const invT = investTotal();
        if (invT > 0) {
          const v = parseNum(e.target.value);
          // 6 casas: o valor em reais volta exato (sem perder centavos no arredondamento)
          const w = e.target.value.trim() === "" ? "" : Math.round(v / invT * 1e8) / 1e6;
          state.next[i].weight = w;
          const wInp = row.querySelector(".new-weight");
          if (wInp) wInp.value = w === "" ? "" : String(w);
          setSumPill($("#newSumPill"), state.next.reduce((a, b) => a + (Number(b.weight) || 0), 0));
          renderNewTotalRight(); renderSectorWeights(); renderCompliance(); save();
        }
      } else if (e.target.classList.contains("new-name")) {
        const v = e.target.value;
        state.next[i].name = v;
        // se digitarem um ticker que está na base (ex.: LFTS11), herda a classe dele
        const cls = state.classification.find((c) => c.ticker === v.trim().toUpperCase());
        if (cls) state.next[i].cls = classOf(cls);
        renderCompliance(); save();
      }
    });
    // ao sair do campo de R$, reescreve formatado (200000 → 200.000,00)
    $("#newTable").addEventListener("focusout", (e) => {
      if (!e.target.classList.contains("new-rs")) return;
      const row = e.target.closest(".prow"); if (!row) return;
      const invT = investTotal(); const w = Number(state.next[+row.dataset.i].weight) || 0;
      e.target.value = invT > 0 && w > 0 ? fmtNum2(invT * w / 100) : "";
    });
    $("#newTable").addEventListener("change", (e) => {
      const row = e.target.closest(".prow"); if (!row) return;
      const i = +row.dataset.i;
      if (e.target.classList.contains("new-cls")) {
        state.next[i].cls = e.target.value;
        renderNew(); renderCompliance(); save();
        return;
      }
      if (!e.target.classList.contains("new-ticker")) return;
      const t = e.target.value.toUpperCase();
      state.next[i].ticker = t;
      const r = resolve(t);
      if (!state.next[i].reason && (r.thesis || r.arguments.length)) state.next[i].reason = rationale(r);
      renderNew(); renderCompliance(); save();
    });
    $("#newTable").addEventListener("click", (e) => {
      if (!e.target.classList.contains("new-del")) return;
      state.next.splice(+e.target.closest(".prow").dataset.i, 1); renderNew(); renderCompliance(); save();
    });


    $("#btnAutoPick").addEventListener("click", autoPick);
    $("#btnEqualize").addEventListener("click", equalize);
    $("#btnCopyPrev").addEventListener("click", copyPrev);
    $("#btnClearNew").addEventListener("click", () => { state.next = []; renderNew(); renderCompliance(); save(); });

    /* recomendadas */
    $("#recSector").addEventListener("change",()=>{openRecSector=$("#recSector").value || null;renderRecommended();});
    $("#recEditorClose").addEventListener("click",()=>$("#recEditor").close());
    $("#recEditor").addEventListener("close",()=>{renderRecommended();save();const id=$("#recEditor").dataset.stockId;$(`#recList [data-id="${CSS.escape(id || "")}"] .r-edit`)?.focus({preventScroll:true});});
    $("#recSearch").addEventListener("input", ()=>{collapsedSearchSectors.clear();renderRecommended();});
    $("#btnAddRec").addEventListener("click", () => {
      state.recommended.unshift({ id: uid(), ticker: "", name: "", setor: "", segmento: "", turnaround: false, dy: "", upside: "", thesis: "" });
      $("#recSearch").value = ""; $("#recSector").value = ""; renderRecommended(); renderDatalists(); save();
      openRecEditor(state.recommended[0].id);
    });
    $("#btnImportRec").addEventListener("click", () => $("#fileRec").click());
    $("#fileRec").addEventListener("change", importRecFile);
    $("#btnResetRec").addEventListener("click", () => {
      if (!state.recommended.length) return;
      if (!confirm("Limpar TODAS as ações recomendadas? A lista fica vazia (para todo mundo).")) return;
      state.recommended = []; ensureGroupPref();
      renderGroupPref(); renderRecommended(); renderNew(); renderCompliance(); renderDatalists(); save();
      toast("Lista de recomendadas esvaziada.");
    });
    $("#recWorkspace").addEventListener("input", (e) => {
      const row = e.target.closest(".recrow"); if (!row) return;
      const s = state.recommended.find((x) => x.id === row.dataset.id); if (!s) return;
      const cl = e.target.classList;
      if (cl.contains("r-ticker")) {
        s.ticker = e.target.value.toUpperCase();
        // NÃO preenche o nome aqui: digitando letra a letra o ticker parcial casa
        // com outro papel (ex.: "B" → B100 S.A.) e o nome errado ficava travado.
        // Nome/setor/segmento são puxados no "change" (ao terminar de digitar).
        const cls = clsByFull.get(s.ticker) || clsByRoot.get(normRoot(s.ticker)) || null;
        if (cls) { s.setor = cls.setor; s.segmento = cls.segmento; }
        const r = resolve(s.ticker);
        const seg = row.querySelector(".recrow__seg"); if (seg) seg.textContent = r.segmento;
        ensureGroupPref(); renderGroupPref(); renderCompliance(); renderDatalists();
      } else if (cl.contains("r-name")) s.name = e.target.value;
      else if (cl.contains("r-dy")) s.dy = e.target.value;
      else if (cl.contains("r-upside")) s.upside = e.target.value;
      else if (cl.contains("r-thesis")) s.thesis = e.target.value;
      save();
    });
    $("#recWorkspace").addEventListener("change", (e) => {
      const row = e.target.closest(".recrow"); if (!row) return;
      const s = state.recommended.find((x) => x.id === row.dataset.id); if (!s) return;
      if (e.target.classList.contains("r-enabled")) { s.enabled = e.target.checked; row.classList.toggle("is-excluded", !s.enabled); renderRecommended(); save(); }
      else if (e.target.classList.contains("r-argument")) { s.arguments = $$(".r-argument:checked", row).map(x => x.value); save(); }
      else if (e.target.classList.contains("r-turn")) { s.turnaround = e.target.checked; renderCompliance(); save(); }
      else if (e.target.classList.contains("r-ticker")) {
        // ticker confirmado: puxa nome/setor/segmento oficiais do Universo
        // (sobrescreve auto-preenchimento errado de ticker parcial, ex.: "B100 S.A.")
        const cls = clsByFull.get(s.ticker) || clsByRoot.get(normRoot(s.ticker)) || null;
        if (cls) { s.name = cls.name; s.setor = cls.setor; s.segmento = cls.segmento; }
        const name=row.querySelector('.r-name');if(name)name.value=s.name||'';
        $('#recEditorTitle').textContent=`${s.ticker || 'Nova ação'} · ${s.name || ''}`;
        renderRecommended(); renderGroupPref(); save();
      }
    });
    $("#recWorkspace").addEventListener("click", (e) => {
      const sector=e.target.closest('.r-sector');
      if(sector){
        if($('#recSearch').value){if(collapsedSearchSectors.has(sector.dataset.sector))collapsedSearchSectors.delete(sector.dataset.sector);else collapsedSearchSectors.add(sector.dataset.sector);}
        else openRecSector=openRecSector===sector.dataset.sector?null:sector.dataset.sector;
        renderRecommended();
        $$('.r-sector').find(b=>b.dataset.sector===sector.dataset.sector)?.focus({preventScroll:true});
        return;
      }
      const edit=e.target.closest('.r-edit');
      if(edit){openRecEditor(edit.closest('.recrow').dataset.id);return;}
      const move = e.target.closest('.r-up, .r-down');
      if (move) {
        const row = move.closest('.recrow');
        const stock = state.recommended.find(x => x.id === row.dataset.id);
        const peers = state.recommended.filter(x => resolve(x.ticker).setor === resolve(stock.ticker).setor);
        const neighbor = peers[peers.indexOf(stock) + (move.classList.contains('r-up') ? -1 : 1)];
        if (!neighbor) return;
        const a = state.recommended.indexOf(stock), b = state.recommended.indexOf(neighbor);
        [state.recommended[a],state.recommended[b]] = [state.recommended[b],state.recommended[a]];
        renderRecommended(); renderCompliance(); save();
        $(`#recList [data-id="${CSS.escape(stock.id)}"] .${move.classList.contains('r-up') ? 'r-down' : 'r-up'}`)?.focus({preventScroll:true});
        return;
      }
      if (!e.target.classList.contains("r-del")) return;
      const id = e.target.closest(".recrow").dataset.id;
      state.recommended = state.recommended.filter((x) => x.id !== id);
      $("#recEditor").close();
      ensureGroupPref(); renderGroupPref(); renderRecommended(); renderNew(); renderCompliance(); renderDatalists(); save();
    });

    // clicar no setor (não no ⠿) expande/recolhe os segmentos
    $("#gprefList").addEventListener("click", (e) => {
      const move = e.target.closest('.gp-up, .gp-down');
      if (move) {
        const row = move.closest('.gpseg') || move.closest('.gpsetor');
        const up = move.classList.contains('gp-up');
        const neighbor = up ? row.previousElementSibling : row.nextElementSibling;
        if (neighbor) { row.parentNode.insertBefore(up ? row : neighbor, up ? neighbor : row); commitGroupPref(); }
        return;
      }
      if (e.target.closest(".rowdrag")) return;
      const head = e.target.closest(".gpsetor__head"); if (!head) return;
      const block = head.closest(".gpsetor");
      toggleGroupSetor(block.dataset.setor, block);
    });

    /* classificação (universo) */
    $("#clsSearch").addEventListener("input", renderClassification);
    $("#btnAddCls").addEventListener("click", () => {
      state.classification.unshift({ id: uid(), ticker: "", name: "", setor: "", segmento: "" });
      $("#clsSearch").value = ""; reindexClass(); renderClassification(); renderDatalists(); save();
      const f = $("#clsBody .c-ticker"); f && f.focus();
    });
    $("#btnResetCls").addEventListener("click", () => {
      if (!confirm("Recarregar a classificação original (do XLSX)? As edições atuais serão perdidas.")) return;
      state.classification = seedClassification();
      reindexClass(); renderClassification(); renderRecommended(); renderCompliance(); renderDatalists(); save();
      toast("Classificação restaurada.");
    });
    $("#clsBody").addEventListener("input", (e) => {
      const tr = e.target.closest("tr"); if (!tr) return;
      const s = state.classification.find((x) => x.id === tr.dataset.id); if (!s) return;
      const cl = e.target.classList;
      if (cl.contains("c-ticker")) s.ticker = e.target.value.toUpperCase();
      else if (cl.contains("c-name")) s.name = e.target.value;
      else if (cl.contains("c-setor")) s.setor = e.target.value;
      else if (cl.contains("c-seg")) s.segmento = e.target.value;
      reindexClass(); save();
    });
    $("#clsBody").addEventListener("click", (e) => {
      if (!e.target.classList.contains("c-del")) return;
      const id = e.target.closest("tr").dataset.id;
      state.classification = state.classification.filter((x) => x.id !== id);
      reindexClass(); renderClassification(); renderRecommended(); renderCompliance(); renderDatalists(); save();
    });

    /* import / export / pdf */
    $("#btnExport").addEventListener("click", exportData);
    $("#btnImport").addEventListener("click", () => $("#fileImport").click());
    $("#fileImport").addEventListener("change", importData);
    $("#btnPdf").addEventListener("click", generatePdf);
    $("#btnDeckDiv").addEventListener("click", () => generateDeck("dividendos"));
    $("#btnDeckVal").addEventListener("click", () => generateDeck("valorizacao"));
    $("#btnAddLogo").addEventListener("click", () => $("#fileLogo").click());
    $("#fileLogo").addEventListener("change", addLogoFile);
    $("#logoList").addEventListener("change", (e) => {
      if (!e.target.classList.contains("logo-on")) return;
      const id = e.target.closest(".logochip").dataset.id;
      const on = e.target.checked;
      state.deckLogos = (state.deckLogos || []).filter((x) => x !== id);
      if (on) state.deckLogos.push(id);
      renderLogoPicker(); save();
    });
    $("#logoList").addEventListener("click", (e) => {
      const id = e.target.dataset && e.target.dataset.del; if (!id) return;
      e.preventDefault();
      state.logoLib = (state.logoLib || []).filter((l) => l.id !== id);
      state.deckLogos = (state.deckLogos || []).filter((x) => x !== id);
      renderLogoPicker(); save();
    });
  }

  /* ---- actions ---- */
  function autoPick() {
    const count = clamp(Number($("#autoCount").value) || 8, 3, 25);
    const picks = selectPicks(count);
    if (!picks.length) { toast("Cadastre ações em Seleção de ativos.", "bad"); return; }
    const weights = allocate(picks);
    const outras=state.next.filter(r=>isFreeRow(r)||!isRV(r));
    const livre=Math.max(0,100-outras.reduce((sum,r)=>sum+(Number(r.weight)||0),0));
    state.next = [...picks.map((s, i) => ({ ticker: s.ticker, weight: Math.round(weights[i]*livre*1e4)/1e6, reason: rationale(s) })),...outras];
    renderNew(); renderCompliance(); save();
    const a = analyze(state.next);
    toast(`Top Picks: ${picks.length} ações, ${a.distinctSectors} setores.`, "good");
  }
  function equalize() {
    const rows = state.next.filter((r) => r.ticker && isRV(r));
    if (!rows.length) return;
    const picks = rows.map((r) => ({ ...resolve(r.ticker), score: 1 }));
    const weights = allocate(picks);
    let k = 0;
    const parcela=Math.max(0,100-state.next.filter(r=>!rows.includes(r)).reduce((sum,r)=>sum+(Number(r.weight)||0),0));
    rows.forEach((r) => { r.weight = Math.round(weights[k++]*parcela*1e4)/1e6; });
    renderNew(); renderCompliance(); save();
  }
  function copyPrev() {
    const { items } = prevComputed();
    if (!items.length) { toast("Carteira anterior está vazia.", "bad"); return; }
    state.next = items.map((it) => ({ ...it, free: !it.ticker, weight: it.weight, reason: it.reason || rationale(resolve(it.ticker)) }));
    renderNew(); renderCompliance(); save(); toast("Carteira anterior copiada.");
  }

  /* ====================================================================== *
   *  SUPABASE (nuvem) — config compartilhada + carteiras salvas
   * ====================================================================== */
  function setCloudStatus(kind, detail = "") {
    const el = $("#cloudStatus"); if (!el) return;
    const map = {
      local:   ["● local",       "is-local",   "Salvando só no navegador. Configure o Supabase em supabase-config.js."],
      syncing: ["● sincronizando…", "is-syncing", "Sincronizando com a nuvem…"],
      cloud:   ["● nuvem",       "is-cloud",   "Conectado ao Supabase."],
      error:   ["● erro",        "is-error",   "Falha ao falar com o Supabase. Salvando local."],
    };
    const [txt, cls, title] = map[kind] || map.local;
    el.textContent = txt;
    el.className = "cloud-status " + cls;
    el.title = detail || title;
    const box = $('#syncError');
    if (box) { box.hidden=kind!=='error'; if(kind==='error') $('#syncErrorText').textContent=detail || 'Não foi possível sincronizar. O rascunho está guardado neste navegador.'; }
  }

  async function hydrateFromCloud() {
    const DB = client.DB;
    if (!DB || !DB.enabled) { setCloudStatus("local"); refreshPortfolioList(); return; }
    setCloudStatus("syncing");
    // edição local ainda não confirmada na nuvem (reload no meio do envio):
    // o local vence — re-envia em vez de baixar a versão possivelmente velha
    if (localStorage.getItem(LS_PENDING) === "1") {
      try { await DB.recoverPending(sharedSlice()); }
      catch (e) { setCloudStatus('error',e.message); await refreshPortfolioList(); return; }
      cloudReady = true;
      lastSharedJSON = null;   // força o push
      pushShared();            // limpa a pendência quando o servidor confirmar
      try { lastCloudStamp = await DB.sharedStamp(); } catch (e) {}
      await refreshPortfolioList();
      return;
    }
    try {
      const row = await DB.loadShared();
      if (row && row.data) {
        const shared = row.data;
        if (shared.params) state.params = { ...DATA.defaultParams, ...shared.params };
        if (Array.isArray(shared.classification) && shared.classification.length)
          state.classification = mergeSeedClassification(shared.classification.map((x) => ({ id: x.id || uid(), ...x })));
        if (Array.isArray(shared.recommended)) // vazia também vale: usuário apagou tudo
          state.recommended = shared.recommended.map((x) => ({ id: x.id || uid(), ...x }));
        if (Array.isArray(shared.groupPref)) state.groupPref = shared.groupPref;
        if (Array.isArray(shared.gprefExpanded)) state.gprefExpanded = shared.gprefExpanded;
        if (Array.isArray(shared.deckLogos)) state.deckLogos = shared.deckLogos;
        if (Array.isArray(shared.logoLib)) state.logoLib = shared.logoLib;
        lastSharedJSON = JSON.stringify(sharedSlice()); // evita re-subir logo em seguida
        lastCloudStamp = row.updated_at;
        renderAll();
      } else {
        // primeira vez: semeia a nuvem com a config atual (local/seed)
        lastCloudStamp = await DB.saveShared(sharedSlice());
        lastSharedJSON = JSON.stringify(sharedSlice());
      }
      cloudReady = true; // a partir daqui edições podem subir para a nuvem
      await refreshPortfolioList();
      setCloudStatus("cloud");
    } catch (err) {
      // não libera o upload: um navegador que falhou em baixar não pode
      // sobrescrever a nuvem com dados possivelmente antigos
      console.warn("hydrateFromCloud:", err);
      setCloudStatus("error", err.message);
      refreshPortfolioList();
    }
  }

  /* Os clientes com histórico completo moram no servidor, atrás da senha — não
     no Supabase. Buscar aqui, à parte, porque a lista é montada quando a página
     carrega e a senha só existe depois do portão: sem sessão isto volta vazio, e
     quem repõe é o `acesso:liberado` logo abaixo. */
  async function clientesComHistorico() {
    try {
      const k = localStorage.getItem("thelink.acesso") || "";
      
      const r = await client.fetch("clientes");
      if (!r.ok) return [];
      return (await r.json()).clientes || [];
    } catch (e) { return []; }
  }

  async function refreshPortfolioList() {
    const el = $("#portfolioList"); if (!el) return;
    const DB = client.DB;

    /* As duas origens são independentes e falham separado. Antes, qualquer
       tropeço do Supabase saía da função antes de buscar os clientes — e o
       cliente sumia da tela por causa de um problema que não era dele. */
    const [comHistorico, salvas] = await Promise.all([
      clientesComHistorico(),
      (!DB || !DB.enabled)
        ? Promise.resolve({ erro: "Para salvar carteiras na nuvem, configure o <b>supabase-config.js</b>." })
        : DB.listPortfolios().then((l) => ({ lista: l }),
                                   (err) => ({ erro: `Não deu para listar as carteiras salvas: ${esc(err.message)}` })),
    ]);
    const list = salvas.lista || [];
    const recado = salvas.erro ? `<p class="portfolio-empty">${salvas.erro}</p>` : "";

    if (!list.length && !comHistorico.length) {
      el.innerHTML = recado || `<p class="portfolio-empty">Nenhuma carteira salva ainda. Preencha e clique em <b>Salvar carteira</b>.</p>`;
      return;
    }

    el.innerHTML = recado + comHistorico.map((c) => `
      <div class="pcard pcard--completo">
        <span class="pcard__main">
          <span class="pcard__name">${esc(c.nome)}</span>
          <span class="pcard__meta">Histórico completo${c.temSenha ? " · acesso liberado" : ""}</span>
        </span>
        <a class="pcard__painel" href="#/gerador/clients?c=${encodeURIComponent(c.slug)}" title="Ver o painel deste cliente">Painel</a>
      </div>`).join("") + list.map((p) => `
      <div class="pcard${p.id === state.activePortfolioId ? " is-active" : ""}" data-id="${esc(p.id)}">
        <button class="pcard__main pcard-load" title="Abrir esta carteira">
          <span class="pcard__name">${esc(p.name || "(sem nome)")}</span>
          <span class="pcard__meta">${esc(p.profile || "—")}${p.ref_date ? " · " + esc(p.ref_date) : ""}${p.analyst ? " · " + esc(p.analyst) : ""}</span>
        </button>
        <a class="pcard__painel" href="#/gerador/clients?p=${encodeURIComponent(p.id)}" title="Ver o painel desta carteira">Painel</a>
        <button class="iconbtn pcard-del" title="Excluir carteira">×</button>
      </div>`).join("");
  }

  /* O portão libera o acesso depois que a página já montou. Sem refazer a lista
     aqui, ela fica congelada na foto de antes do login — ou seja, sem nenhum
     cliente, porque buscá-los exige a senha que ainda não existia. */
  root.addEventListener("acesso:liberado", () => { refreshPortfolioList(); });

  function newPortfolio() {
    if ((state.prev.length || state.next.length || state.client.name) &&
        !confirm("Começar uma carteira nova? A área de trabalho atual será limpa (as carteiras salvas na nuvem não são afetadas).")) return;
    state.client = { name: "", profile: "Arrojado", refDate: today(), analyst: state.client.analyst || "" };
    state.prev = []; state.next = []; state.investTotal = ""; state.usdRate = "5,10";
    state.activePortfolioId = null;
    renderAll(); refreshPortfolioList();
    navigate("build"); assessoria?.step(0);
    toast("Carteira nova. Preencha e salve.");
  }

  async function savePortfolio() {
    const DB = client.DB;
    if (!DB || !DB.enabled) { toast("Configure o Supabase primeiro (supabase-config.js).", "bad"); return; }
    let name = (state.client.name || "").trim();
    if (!name) {
      name = (prompt("Nome da carteira / cliente:") || "").trim();
      if (!name) return;
      state.client.name = name; renderClient();
    }
    setCloudStatus("syncing");
    try {
      const id = await DB.savePortfolio({
        id: state.activePortfolioId || null,
        name,
        profile: state.client.profile || "",
        ref_date: state.client.refDate || null,
        analyst: state.client.analyst || "",
        data: portfolioSlice(),
      });
      state.activePortfolioId = id;
      save();
      await refreshPortfolioList();
      setCloudStatus("cloud");
      toast("Carteira salva na nuvem.", "good");
    } catch (err) {
      console.error(err); setCloudStatus("error", err.message);
      toast("Erro ao salvar: " + err.message, "bad");
    }
  }

  async function loadPortfolio(id) {
    const DB = client.DB;
    if (!DB || !DB.enabled) return;
    try {
      const rec = await DB.getPortfolio(id);
      if (!rec) { toast("Carteira não encontrada.", "bad"); await refreshPortfolioList(); return; }
      const d = rec.data || {};
      state.client = { name: rec.name || "", profile: rec.profile || "Arrojado", refDate: rec.ref_date || today(), analyst: state.client.analyst || "", ...(d.client || {}) };
      state.prev = Array.isArray(d.prev) ? d.prev : [];
      state.next = Array.isArray(d.next) ? d.next : [];
      state.investTotal = d.investTotal ?? "";
      state.usdRate = d.usdRate ?? "5,10";
      state.activePortfolioId = rec.id;
      renderAll(); refreshPortfolioList();
      navigate("build");
      toast(`Carteira "${rec.name || "sem nome"}" carregada.`, "good");
    } catch (err) { console.error(err); toast("Erro ao carregar: " + err.message, "bad"); }
  }

  async function deletePortfolio(id) {
    const DB = client.DB;
    if (!DB || !DB.enabled) return;
    if (!confirm("Excluir esta carteira salva? Não dá para desfazer.")) return;
    try {
      await DB.deletePortfolio(id);
      if (state.activePortfolioId === id) state.activePortfolioId = null;
      await refreshPortfolioList();
      toast("Carteira excluída.");
    } catch (err) { console.error(err); toast("Erro ao excluir: " + err.message, "bad"); }
  }

  function bindPortfolioUI() {
    const nb = $("#btnNewPortfolio"); if (nb) nb.addEventListener("click", newPortfolio);
    const sb = $("#btnSavePortfolio"); if (sb) sb.addEventListener("click", savePortfolio);
    const listEl = $("#portfolioList");
    if (listEl) listEl.addEventListener("click", (e) => {
      const card = e.target.closest(".pcard"); if (!card) return;
      const id = card.dataset.id;
      if (e.target.closest(".pcard-del")) deletePortfolio(id);
      else if (e.target.closest(".pcard-load")) loadPortfolio(id);
    });
  }

  /* ====================================================================== *
   *  COTAÇÕES — API pública da B3 (fonte principal, direto do navegador,
   *  sem cadastro) → proxy /api/quote → brapi.dev · dólar via AwesomeAPI
   * ====================================================================== */
  const BRAPI_TOKEN = () => ((window.QUOTES_CONFIG || {}).brapiToken || "").trim();

  async function fetchQuoteB3(ticker) {
    const res = await fetch(
      `https://cotacao.b3.com.br/mds/api/v1/instrumentQuotation/${encodeURIComponent(ticker)}`,
      { signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) throw new Error("B3 " + res.status);
    const j = await res.json();
    const t = j && j.Trad && j.Trad[0];
    const q = t && t.scty && t.scty.SctyQtn;
    const price = q && (q.curPrc ?? q.avrgPric ?? q.opngPric); // sem negócio hoje: usa média/abertura
    if (typeof price !== "number" || !(price > 0)) throw new Error("sem preço na B3");
    return price;
  }

  async function fetchQuote(ticker) {
    const tk = BRAPI_TOKEN();
    const url = `https://brapi.dev/api/quote/${encodeURIComponent(ticker)}${tk ? "?token=" + encodeURIComponent(tk) : ""}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) }); // 10s: falha vira "sem cotação" em vez de travar o botão
    const j = await res.json().catch(() => null);
    if (!res.ok || !j || j.error) {
      const code = j && j.code;
      throw Object.assign(new Error((j && j.message) || res.statusText), { code });
    }
    const r = j.results && j.results[0];
    const price = r && r.regularMarketPrice;
    if (typeof price !== "number" || !(price > 0)) throw Object.assign(new Error("sem preço"), { code: "NO_PRICE" });
    return price;
  }

  // proxy /api/quote (Vercel): Yahoo em lote + fallback brapi, sem CORS nem token
  async function fetchQuotesProxy(tickers) {
    const res = await client.authorizedFetch(`/api/gerador?acao=quote&tickers=${encodeURIComponent(tickers.join(","))}`, {
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error("proxy " + res.status);
    const j = await res.json();
    return j && j.prices ? j.prices : {};
  }

  async function fetchUsdBrl() {
    const res = await fetch("https://economia.awesomeapi.com.br/json/last/USD-BRL", { signal: AbortSignal.timeout(10000) });
    const j = await res.json();
    const bid = parseFloat(j && j.USDBRL && j.USDBRL.bid);
    return bid > 0 ? bid : null;
  }

  const fmtPrice = (n) => String(Math.round(n * 100) / 100).replace(".", ",");

  async function updatePrices() {
    const rows = state.prev.filter((r) => (r.ticker || "").trim());
    const hasUsd = state.prev.some((r) => r.usd);
    if (!rows.length && !hasUsd) { toast("Carteira anterior está vazia.", "bad"); return; }

    const btn = $("#btnUpdatePrices");
    if (btn) { btn.disabled = true; btn.textContent = "Atualizando…"; }
    try {
      // tickers B3 únicos (posições em USD ficam de fora — só a cotação do dólar as atualiza)
      const tickers = [...new Set(rows.filter((r) => !r.usd).map((r) => r.ticker.toUpperCase()))];
      let ok = 0; const fail = []; let missingToken = false;
      const apply = (t, price) => {
        state.prev.forEach((r) => { if ((r.ticker || "").toUpperCase() === t && !r.usd) r.precoAtual = fmtPrice(price); });
        ok++;
      };

      // 1º: API pública da B3, direto do navegador (6 por vez, 1 ticker por chamada)
      const got = new Set();
      const queueB3 = tickers.slice();
      async function workerB3() {
        while (queueB3.length) {
          const t = queueB3.shift();
          try { apply(t, await fetchQuoteB3(t)); got.add(t); } catch (e) { /* tenta nas outras fontes */ }
        }
      }
      await Promise.all(Array.from({ length: 6 }, workerB3));
      let pending = tickers.filter((t) => !got.has(t));

      // 2º: proxy /api/quote (produção na Vercel) — 1 chamada para o que faltou
      if (pending.length) {
        try {
          const prices = await fetchQuotesProxy(pending);
          Object.entries(prices).forEach(([t, p]) => { apply(t, p); got.add(t); });
          pending = pending.filter((t) => !got.has(t));
        } catch (e) { /* sem proxy (dev local) — tenta brapi direto abaixo */ }
      }

      // 3º: brapi direto para o resto (4 por vez)
      const queue = pending.slice();
      async function worker() {
        while (queue.length) {
          const t = queue.shift();
          try {
            apply(t, await fetchQuote(t));
          } catch (e) {
            if (e.code === "MISSING_TOKEN") missingToken = true;
            fail.push(t);
          }
        }
      }
      await Promise.all(Array.from({ length: 4 }, worker));

      // dólar (só quando há posição em USD)
      let usdMsg = "";
      if (hasUsd) {
        try {
          const usd = await fetchUsdBrl();
          if (usd) { state.usdRate = fmtPrice(usd); usdMsg = ` · dólar R$ ${state.usdRate}`; }
        } catch (e) { /* mantém a cotação digitada */ }
      }

      renderPrev(); updateNewRs(); renderNewTotal(); renderCompliance(); save();
      if (missingToken && !ok) {
        toast("A brapi exige token gratuito para esses papéis — cadastre em brapi.dev e cole em supabase-config.js.", "bad");
      } else if (fail.length) {
        const s = ok === 1 ? "" : "s";
        toast(`${ok} preço${s} atualizado${s}${usdMsg} · sem cotação: ${fail.slice(0, 6).join(", ")}${fail.length > 6 ? "…" : ""}`, ok ? undefined : "bad");
      } else {
        const s = ok === 1 ? "" : "s";
        toast(`${ok} preço${s} atualizado${s}${usdMsg}.`, "good");
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "↻ Atualizar preços"; }
    }
  }

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `thelink-carteiras-${today()}.json`; a.click();
    URL.revokeObjectURL(url); toast("Dados exportados.");
  }
  function importData(e) {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const s = JSON.parse(reader.result);
        state = s;
        state.params = { ...DATA.defaultParams, ...(s.params || {}) };
        state.classification = (s.classification || seedClassification()).map((x) => ({ id: x.id || uid(), ...x }));
        state.recommended = (s.recommended || seedRecommended()).map((x) => ({ id: x.id || uid(), ...x }));
        state.groupPref = Array.isArray(s.groupPref) ? s.groupPref : [];
        state.gprefExpanded = Array.isArray(s.gprefExpanded) ? s.gprefExpanded : [];
        state.client = { name: "", profile: "Arrojado", refDate: today(), analyst: "", ...(s.client || {}) };
        state.prev = s.prev || []; state.next = s.next || []; state.investTotal = s.investTotal ?? ""; state.usdRate = s.usdRate ?? "5,10";
        state.activePortfolioId = null;
        renderAll(); refreshPortfolioList(); toast("Dados importados com sucesso.", "good");
      } catch (err) { toast("Arquivo inválido.", "bad"); }
    };
    reader.readAsText(file); e.target.value = "";
  }

  /* Lê a planilha de posições (formato Carteira_Cliente: TICKER, Qtd, Preço Médio,
     Preço Atual) e entrega os itens já limpos. É o mesmo leitor para a carteira
     anterior e para a nova — a planilha que serve para uma serve para a outra. */
  function lerPosicoesDoExcel(file, aoTerminar) {
    if (!window.XLSX) { toast("Leitor de Excel não carregou. Recarregue a página.", "bad"); return; }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const wb = XLSX.read(new Uint8Array(reader.result), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
        const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
        let hIdx = -1; const col = {};
        for (let i = 0; i < rows.length; i++) {
          const cells = (rows[i] || []).map(norm);
          const tk = cells.findIndex((c) => c === "ticker" || c === "codigo" || c === "papel");
          if (tk >= 0) {
            hIdx = i; col.ticker = tk;
            col.ativo = cells.findIndex((c) => c === "ativo" || c === "nome" || c === "descricao" || c === "produto");
            col.tipo = cells.findIndex((c) => c === "tipo" || c === "classe");
            col.qty = cells.findIndex((c) => c.includes("quantidade") || c === "qtd" || c === "qtde");
            col.pm = cells.findIndex((c) => c.includes("preco medio") || c === "pm");
            col.pa = cells.findIndex((c) => c.includes("preco atual") || c === "atual");
            break;
          }
        }
        if (hIdx < 0) { toast("Não encontrei a coluna TICKER na planilha.", "bad"); return; }
        const clean = (v) => String(v == null ? "" : v).trim();
        const out = [];
        for (let i = hIdx + 1; i < rows.length; i++) {
          const r = rows[i]; if (!r) continue;
          const ticker = clean(col.ticker >= 0 ? r[col.ticker] : "").toUpperCase();
          const nameA = clean(col.ativo >= 0 ? r[col.ativo] : "");
          const tipo = norm(col.tipo >= 0 ? r[col.tipo] : "");
          const qty = parseNum(col.qty >= 0 ? r[col.qty] : 0);
          const pm = parseNum(col.pm >= 0 ? r[col.pm] : 0);
          const pa = parseNum(col.pa >= 0 ? r[col.pa] : 0);
          if (/^total/i.test(ticker) || /^total/i.test(nameA)) continue;      // linha de total
          if (qty <= 0 || pa <= 0) continue;                                   // posição zerada
          const tickerOk = /^[A-Z][A-Z0-9.]{0,9}$/.test(ticker);              // ação/ETF/FII/BDR/exterior
          const nameOk = nameA && !nameA.startsWith("#");                      // ignora #VALUE!/#REF!
          if (!tickerOk && !nameOk) continue;
          const item = { qty: String(qty), precoMedio: String(pm), precoAtual: String(pa) };
          if (tickerOk) item.ticker = ticker;
          // classe pelo "Tipo" (renda fixa, exterior, FII)
          if (tipo.includes("renda fixa") || tipo.includes("tesouro") || tipo.includes("cdb") || tipo.includes("debenture")) { item.setor = "Renda Fixa"; item.segmento = "Renda Fixa"; item.cls = "Renda Fixa"; }
          else if (tipo.includes("exterior") || tipo.includes("us$") || tipo.includes("internacional") || tipo.includes("dolar")) { item.setor = "Internacional"; item.segmento = "Exterior"; item.cls = "Internacional"; item.usd = true; }
          else if (tipo === "fii" || tipo.includes("imobil") || tipo.includes("fundo")) { item.setor = "Fundos Imobiliários"; item.segmento = "FII"; item.cls = "Fundos Imobiliários"; }
          else { item.cls = "Renda Variável"; }
          // nome próprio (renda fixa / itens sem classificação B3)
          if (nameOk && (!tickerOk || item.setor)) item.name = nameA;
          out.push(item);
        }
        if (!out.length) { toast("Nenhuma posição válida encontrada na planilha.", "bad"); return; }
        aoTerminar(out);
      } catch (err) { console.error(err); toast("Erro ao ler o Excel: " + err.message, "bad"); }
    };
    reader.readAsArrayBuffer(file);
  }

  // a planilha vira a carteira anterior: quantidades e preços, como vieram
  function importPrevXlsx(e) {
    const file = e.target.files[0]; e.target.value = ""; if (!file) return;
    lerPosicoesDoExcel(file, (out) => {
      state.prev = out;
      renderPrev(); renderNew(); renderCompliance(); save();
      toast(`Importadas ${out.length} posições da carteira.`, "good");
    });
  }

  /* A MESMA planilha vira a carteira nova. Aqui as linhas são pesos em %, não
     quantidades — então o peso de cada ativo é o quanto ele representa do total
     da planilha. Posição em dólar entra convertida, igual à carteira anterior. */
  function importNextXlsx(e) {
    const file = e.target.files[0]; e.target.value = ""; if (!file) return;
    lerPosicoesDoExcel(file, (out) => {
      const linhas = posicoesEmPesos(out);
      if (!linhas.length) { toast("Não deu para calcular os pesos — a planilha não trouxe quantidade e preço.", "bad"); return; }
      state.next = linhas;
      renderNew(); renderCompliance(); save();
      toast(`Importados ${linhas.length} ativos para a carteira nova.`, "good");
    });
  }

  /** Posições (quantidade × preço) viram pesos que somam 100%. */
  function posicoesEmPesos(itens) {
    const rate = parseNum(state.usdRate) || 0;
    const valores = itens.map((it) => {
      const preco = parseNum(it.precoAtual) || parseNum(it.precoMedio);
      return parseNum(it.qty) * preco * (it.usd && rate > 0 ? rate : 1);
    });
    const total = valores.reduce((a, b) => a + b, 0);
    if (total <= 0) return [];
    const linhas = itens.map((it, i) => {
      const row = { weight: Math.round(valores[i] / total * 1000) / 10, reason: "" };
      if (it.ticker) {
        row.ticker = it.ticker;
        if (it.cls && it.cls !== "Renda Variável") row.cls = it.cls;   // LFTS11 e afins não viram ação
      } else {
        row.free = true; row.ticker = ""; row.name = it.name || ""; row.cls = it.cls || "Renda Fixa";
      }
      return row;
    }).filter((r) => r.weight > 0);
    /* Arredondar para uma casa deixa sobra; ela vai para o maior peso, senão a
       soma não fecha em 100 e a validação acusa um erro que não existe. */
    const soma = linhas.reduce((a, b) => a + b.weight, 0);
    if (linhas.length && soma !== 100) {
      const maior = linhas.reduce((a, b) => (b.weight > a.weight ? b : a), linhas[0]);
      maior.weight = Math.round((maior.weight + 100 - soma) * 10) / 10;
    }
    return linhas;
  }

  function generatePdf() {
    const model = buildModel();
    if (!model) { toast("Adicione ações à nova carteira primeiro.", "bad"); return; }
    window.__lastModel = model;
    try { if(!state.client.name.trim())throw new Error("Preencha o nome do cliente."); pdfProposta(model); toast("Proposta em PDF gerada.", "good"); }
    catch (err) { console.error(err); toast("Erro ao gerar PDF: " + err.message, "bad"); }
  }

  // modelo compartilhado pelo PDF e pelas apresentações (.pptx)
  function buildModel() {
    if (!state.next.filter((r) => r.ticker || r.name).length) return null;
    const a = analyze(state.next);
    const prevC = prevComputed();
    const invT = investTotal();
    const model = {
      client: state.client,
      params: state.params,
      prevTotal: prevC.total,
      investTotal: invT,
      usdRate: parseNum(state.usdRate) || 0,
      prev: prevC.items.map((it) => ({
        ...it, ticker: it.ticker, name: it.name, setor: it.setor, segmento: it.segmento, cls: it.cls, usd: it.usd, turnaround: it.turnaround,
        qty: it.qty, precoMedio: it.precoMedio, precoAtual: it.precoAtual, value: it.value, resultPct: it.resultPct, weight: it.weight,
      })),
      next: state.next.filter((r) => r.ticker || r.name).map((r) => {
        const w = Number(r.weight) || 0;
        const cls = classOfNext(r);
        if (!r.ticker && r.name) {
          // renda fixa sem ticker: nome livre, sem setor/segmento de bolsa
          return {
            ...r, ticker: "", name: r.name || "", setor: cls, segmento: cls, cls,
            weight: w, value: invT * w / 100, turnaround: false,
            dy: 0, upside: 0, reason: r.reason || "",
          };
        }
        const rr = resolve(r.ticker);
        return {
          ...r, ticker: rr.ticker, name: rr.name, setor: rr.setor, segmento: rr.segmento, cls,
          weight: w, value: invT * w / 100, turnaround: rr.turnaround,
          dy: rr.dy || 0, upside: rr.upside || 0,
          reason: r.reason ?? rationale(rr),
        };
      }),
      groups: a.groups,
      classes: a.classes,          // classe fina (ações, FII, internacional, RF…)
      macros: a.macros,            // divisão de ativos: RV (ações+FII+intl), RF, outras
      rvWeight: a.rvWeight,        // renda variável total
      acoesWeight: a.acoesWeight,  // só ações — é sobre isso que valem os limites
      checks: buildChecks(a, state.params),
      totals: { prev: prevC.total, next: a.total, turn: a.turnWeight, sectors: a.distinctSectors },
      diff: computeDiff(prevC.items, a.items),
    };
    return model;
  }

  /* ---- importar ações recomendadas (mescla, nunca apaga) ---- */
  // Aceita um array de ações ou o próprio export do app ({ recommended: [...] }).
  // Casa por ticker: o que já existe é atualizado, o que é novo entra no fim.
  function importRecFile(e) {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      let lista;
      try {
        const raw = JSON.parse(fr.result);
        lista = Array.isArray(raw) ? raw
          : Array.isArray(raw.recommended) ? raw.recommended
          : Array.isArray(raw.acoes) ? raw.acoes : null;
      } catch (err) { toast("Arquivo .json inválido.", "bad"); return; }
      if (!lista || !lista.length) { toast("Não encontrei uma lista de ações no arquivo.", "bad"); return; }

      const porTicker = new Map(state.recommended.map((r) => [(r.ticker || "").toUpperCase(), r]));
      let novas = 0, atualizadas = 0, ignoradas = 0;
      lista.forEach((item) => {
        const t = String(item.ticker || "").trim().toUpperCase();
        if (!t) { ignoradas++; return; }
        // só grava os campos presentes no arquivo — não zera o que já estava preenchido
        const campos = {};
        ["name", "thesis", "dy", "upside", "setor", "segmento"].forEach((k) => {
          if (item[k] !== undefined && item[k] !== null && item[k] !== "") campos[k] = item[k];
        });
        if (Array.isArray(item.arguments)) campos.arguments = item.arguments.filter(x=>typeof x==='string');
        if (typeof item.enabled === 'boolean') campos.enabled = item.enabled;
        if (item.turnaround !== undefined) campos.turnaround = !!item.turnaround;

        const existente = porTicker.get(t);
        if (existente) { Object.assign(existente, campos); atualizadas++; }
        else {
          const nova = { id: uid(), ticker: t, name: "", setor: "", segmento: "", turnaround: false, dy: "", upside: "", thesis: "", ...campos };
          state.recommended.push(nova);
          porTicker.set(t, nova);
          novas++;
        }
      });
      ensureGroupPref();
      renderGroupPref(); renderRecommended(); renderNew(); renderCompliance(); renderDatalists(); save();
      toast(`${novas} ação(ões) adicionada(s), ${atualizadas} atualizada(s)` + (ignoradas ? `, ${ignoradas} ignorada(s)` : "") + ".", "good");
    };
    fr.onerror = () => toast("Não consegui ler o arquivo.", "bad");
    fr.readAsText(file);
  }

  /* ---- logos da capa da apresentação ---- */
  // biblioteca = embutidos (lib/logos.js) + enviados pelo analista
  function allLogos() {
    return (window.THELINK_LOGOS || []).concat(state.logoLib || []);
  }
  function selectedLogos() {
    const byId = new Map(allLogos().map((l) => [l.id, l]));
    const seen = new Set();
    return (state.deckLogos || [])
      .filter((id) => !seen.has(id) && seen.add(id))   // sem ids repetidos
      .map((id) => byId.get(id))
      .filter(Boolean);
  }
  function renderLogoPicker() {
    const host = $("#logoList"); if (!host) return;
    const libs = allLogos();
    if (!libs.length) { host.innerHTML = `<span class="side-note">Nenhum logo. Envie um PNG.</span>`; return; }
    host.innerHTML = libs.map((l) => {
      const on = (state.deckLogos || []).includes(l.id);
      const custom = (state.logoLib || []).some((x) => x.id === l.id);
      return `<label class="logochip ${on ? "is-on" : ""}" data-id="${esc(l.id)}" title="${esc(l.name)}">
        <input type="checkbox" class="logo-on" ${on ? "checked" : ""} />
        <img src="data:${esc(l.data)}" alt="${esc(l.name)}" />
        ${custom ? `<button class="logochip__del" data-del="${esc(l.id)}" title="Remover logo">×</button>` : ""}
      </label>`;
    }).join("");
  }
  // redimensiona para largura máx. 480px e devolve { ratio, data } pronto para o pptx
  function readLogoFile(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(new Error("falha ao ler o arquivo"));
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("imagem inválida"));
        img.onload = () => {
          const MAXW = 480;
          const w = Math.min(MAXW, img.width || MAXW);
          const h = Math.max(1, Math.round((img.height || 1) * w / (img.width || 1)));
          const cv = document.createElement("canvas");
          cv.width = w; cv.height = h;
          cv.getContext("2d").drawImage(img, 0, 0, w, h);
          const url = cv.toDataURL("image/png");
          resolve({ ratio: w / h, data: url.replace(/^data:/, "") });
        };
        img.src = String(fr.result);
      };
      fr.readAsDataURL(file);
    });
  }
  async function addLogoFile(e) {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    try {
      const { ratio, data } = await readLogoFile(file);
      if (data.length > 260000) { toast("Logo muito pesado. Use um PNG menor.", "bad"); return; }
      const name = file.name.replace(/\.[^.]+$/, "").slice(0, 28) || "Logo";

      // não duplica: mesma imagem (ou mesmo nome) substitui a entrada existente
      const same = allLogos().find((l) => l.data === data)
        || (state.logoLib || []).find((l) => (l.name || "").toLowerCase() === name.toLowerCase());
      if (same) {
        if ((window.THELINK_LOGOS || []).some((l) => l.id === same.id)) {
          if (!state.deckLogos.includes(same.id)) state.deckLogos.push(same.id);
          renderLogoPicker(); save();
          toast(`Esse logo já existe (“${same.name}”) — apenas marquei na capa.`);
          return;
        }
        Object.assign(same, { name, ratio, data });
        if (!state.deckLogos.includes(same.id)) state.deckLogos.push(same.id);
        renderLogoPicker(); save();
        toast(`Logo “${name}” atualizado.`, "good");
        return;
      }

      const id = "u" + uid();
      state.logoLib.push({ id, name, ratio, data });
      if (!state.deckLogos.includes(id)) state.deckLogos.push(id);
      renderLogoPicker(); save();
      toast(`Logo “${name}” adicionado.`, "good");
    } catch (err) { toast("Não consegui ler esse arquivo: " + err.message, "bad"); }
  }

  // gera a apresentação (.pptx) — kind: "dividendos" | "valorizacao"
  function generateDeck(kind) {
    const model = buildModel();
    if (!model) { toast("Adicione ações à nova carteira primeiro.", "bad"); return; }
    if (!window.TheLinkPPTX) { toast("Gerador de apresentação não carregou. Recarregue a página.", "bad"); return; }
    // só a carteira de dividendos depende de um número por ação (o DY).
    // a carteira de ações se apoia em seleção, limites e teses — o Up% é opcional.
    let semDado = [];
    if (kind === "dividendos") {
      semDado = model.next.filter((r) => !(Number(r.dy) > 0)).map((r) => r.ticker);
      if (semDado.length === model.next.length) {
        toast("Preencha o DY% das ações na aba “Stock picking”.", "bad");
        return;
      }
    } else {
      semDado = model.next.filter((r) => !r.reason).map((r) => r.ticker);
    }
    model.logos = selectedLogos();
    window.__lastModel = model;
    try {
      window.TheLinkPPTX.generate(model, kind);
      toast(semDado.length
        ? (kind === "dividendos"
            ? `Apresentação gerada — sem DY para: ${semDado.join(", ")}.`
            : `Apresentação gerada — sem tese para: ${semDado.join(", ")}.`)
        : "Apresentação gerada.", semDado.length ? "" : "good");
    } catch (err) { console.error(err); toast("Erro ao gerar apresentação: " + err.message, "bad"); }
  }

  function computeDiff(prev, next) {
    const pMap = new Map(prev.map((x) => [x.ticker, x.weight]));
    const nMap = new Map(next.map((x) => [x.ticker, x.weight]));
    const added = next.filter((x) => !pMap.has(x.ticker)).map((x) => ({ ...x }));
    const removed = prev.filter((x) => !nMap.has(x.ticker)).map((x) => ({ ...x }));
    const changed = next.filter((x) => pMap.has(x.ticker))
      .map((x) => ({ ...x, from: pMap.get(x.ticker), delta: x.weight - pMap.get(x.ticker) }))
      .filter((x) => Math.abs(x.delta) >= 0.5);
    return { added, removed, changed };
  }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  let toastTimer;
  function toast(msg, kind) {
    const t = $("#toast"); t.textContent = msg;
    t.className = "toast show" + (kind ? " is-" + kind : "");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = "toast"), 2600);
  }


  bind(); bindPortfolioUI(); renderAll();
  await hydrateFromCloud();
  window.addEventListener('pagehide', flushPendingSave, {signal:lifecycle.signal});
  document.addEventListener('visibilitychange', async () => {
    if (disposed) return;
    if (document.visibilityState === 'hidden') return flushPendingSave();
    if (!cloudReady || saveTimer || localStorage.getItem(LS_PENDING)) return;
    try { const stamp = await client.DB.sharedStamp(); if (!disposed && stamp !== lastCloudStamp) await hydrateFromCloud(); } catch {}
  }, {signal:lifecycle.signal});
  assessoria=montarAssessoria(root,{state:()=>state,save,render:renderAll,model:buildModel,signal:lifecycle.signal,exportar:async()=>{const m=buildModel();if(!m||!state.client.name.trim())return toast('Preencha o cliente e a nova alocação.','bad');try{await pptxProposta(m);toast('Apresentação gerada.','good');}catch(e){toast(e.message,'bad');}}});
  return {
    flush: flushPendingSave,
    dispose() { flushPendingSave(); disposed=true; lifecycle.abort(); clearTimeout(toastTimer); },
    getDraft: () => structuredClone({...portfolioSlice(),activePortfolioId:state.activePortfolioId}),
    importPositions(prev,nome) {
      if (state.prev.length && !confirm('Substituir a carteira anterior pelas posições do Prisma?')) return;
      state.prev=prev; state.activePortfolioId=null; state.client.name=nome; state.client.refDate=today();
      renderAll(); refreshPortfolioList(); navigate('build');
    },
    simulate() {
      const ativos = state.next.filter(r => parseNum(r.weight)>0);
      if (!ativos.length || ativos.some(r => r.free || !/^[A-Z][A-Z0-9]{2,11}$/.test(r.ticker))) return toast('Monte uma carteira com tickers válidos antes de simular.', 'bad');
      if (Math.abs(ativos.reduce((s,r)=>s+parseNum(r.weight),0)-100)>.05) return toast('Os pesos devem somar 100% antes de simular.', 'bad');
      simulate({nome:state.client.name || 'Top Picks',ativos:ativos.map(r=>({ticker:r.ticker,peso:parseNum(r.weight)}))});
    },
  };
}
