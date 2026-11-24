/*
 * Prisma Pro · base do modo Pro do site (research/pro.html, desde 24/11/2026; pedido do dono em 23/11/2026:
 * "um modo Pro... uma espécie de TradingView completo, só que com todas as nossas informações").
 *
 * Nenhum número é escrito à mão: tudo sai do mesmo pacote do site (research/dados.js, window.PRISMA) e dos
 * mesmos arquivos de historico/ (velas, calendário, eventos, opções e aluguel). Velas e indicadores são os do
 * gráfico avançado (research/grafico-avancado.js, PrismaGraficoAvancado: uma conta só); a vela do dia, as marcas
 * de evento e o preço ao vivo seguem as regras do research/app.js (comVelaDoDia, marcasDaAcao, atualizarAoVivo).
 *
 * Gráfico: TradingView Lightweight Charts 5.2.1 (research/vendor/, Apache 2.0). A licença pede o logo no gráfico
 * e o link para o tradingview.com: os dois ficam (attributionLogo e o rodapé).
 */
(function (raiz) {
  'use strict';
  const P = raiz.PRISMA;
  const fin = Number.isFinite;
  if (!P || !P.empresas) {
    document.addEventListener('DOMContentLoaded', () => { document.body.innerHTML = '<p style="color:#eef0f6;font:15px Inter,sans-serif;padding:40px">O pacote do site (/research/dados.js) não carregou. Suba o servidor na pasta gtf-prisma e abra de novo.</p>'; });
    return;
  }
  const EMP = P.empresas;
  const M = P.mercado || {};
  const LISTA = Object.values(EMP);

  /* ------------------------------------------------------------------ formatos (os do site) */
  const NF = {};
  const nf = (c) => (NF[c] ||= new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }));
  const num = (v, c = 2) => (fin(v) ? nf(c).format(v) : '—');
  const brl = (v, c = 2) => (fin(v) ? `R$ ${nf(c).format(v)}` : '—');
  const pct = (v, c = 1, sinal = false) => (fin(v) ? `${sinal && v > 0.00005 ? '+' : ''}${nf(c).format(v * 100)}%` : '—');
  const bp = (d) => (fin(d) ? `${d > 0.0005 ? '+' : ''}${nf(0).format(d * 100)} bp` : '—');
  const mult = (v, c = 1) => (fin(v) ? `${nf(c).format(v)}x` : '—');
  const grande = (v) => {
    if (!fin(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e12) return `R$ ${nf(2).format(v / 1e12)} tri`;
    if (a >= 1e9) return `R$ ${nf(1).format(v / 1e9)} bi`;
    if (a >= 1e6) return `R$ ${nf(1).format(v / 1e6)} mi`;
    return `R$ ${nf(0).format(v)}`;
  };
  const qtdGrande = (v) => (!fin(v) ? '—' : v >= 1e9 ? `${nf(2).format(v / 1e9)} bilhões` : v >= 1e6 ? `${nf(1).format(v / 1e6)} milhões` : nf(0).format(v));
  const qtdCurta = (v) => (!fin(v) ? '—' : Math.abs(v) >= 1e9 ? `${nf(2).format(v / 1e9)} bi` : Math.abs(v) >= 1e6 ? `${nf(1).format(v / 1e6)} mi` : Math.abs(v) >= 1e3 ? `${nf(0).format(v / 1e3)} mil` : nf(0).format(v));
  const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
  const dataDM = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—');
  const MES_C = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesAno = (iso) => (iso ? `${MES_C[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}` : '—');
  const cls = (v) => (!fin(v) || Math.abs(v) < 0.00005 ? 'neutra' : v > 0 ? 'alta' : 'baixa');
  const delta = (v, c = 1) => `<span class="${cls(v)}">${fin(v) ? (v > 0.00005 ? '▲ ' : v < -0.00005 ? '▼ ' : '') : ''}${pct(Math.abs(v ?? NaN), c)}</span>`;
  const deltaS = (v, c = 1) => `<span class="${cls(v)}">${pct(v, c, true)}</span>`;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const taxaAa = (x, c = 2) => (fin(x) ? `${num(x * 100, c)}% a.a.` : '—');
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  /* ------------------------------------------------------------------ rótulos (uma voz só) */
  // A única recomendação é a da equipe (Guia). O Sistema de valor aparece como FATO, com os rótulos do site.
  const VER = { compra: 'Desconto confirmado', cenarioA: 'Depende do juro', armadilha: 'Lucro piorando', semDesconto: 'Sem desconto' };
  const REC = { compra: 'Compra', neutro: 'Neutro', venda: 'Venda' };
  const recChip = (r) => (r ? `<span class="rec rec-${r}">${REC[r]}</span>` : '');
  const chipV = (v) => (v ? `<span class="chip-v v-${v}"><i></i>${VER[v]}</span>` : '');
  const MES_DO_GUIA = P.guia?.mes || '';

  /* ------------------------------------------------------------------ pequenos */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const ultimoFin = (arr) => { for (let i = (arr || []).length - 1; i >= 0; i--) if (fin(arr[i])) return arr[i]; return null; };
  const iniciais = (t) => String(t || '').replace(/\d+$/, '').slice(0, 2);
  const logo = (t, tam = 20) => `<span class="lg" style="--t:${tam}px" data-i="${esc(iniciais(t))}"><img src="/research/logos/${encodeURIComponent(t)}.svg" alt="" loading="lazy" onerror="this.parentNode.classList.add('sem');this.remove()"></span>`;
  const nomeCurto = (e) => (e?.n || e?.t || '');
  const tipoPapel = (e) => (e?.tipo === 'bdr' ? 'BDR' : e?.tipo === 'unit' ? 'Unit' : 'Ação');

  /** Linha fina com a cor pela direção da própria janela (subiu: alta; caiu: baixa). */
  function spark(vals, w = 64, h = 20, cor) {
    const v = (vals || []).filter(fin);
    if (v.length < 2) return `<svg class="sp" width="${w}" height="${h}" aria-hidden="true"></svg>`;
    let mn = Infinity; let mx = -Infinity;
    for (const x of v) { if (x < mn) mn = x; if (x > mx) mx = x; }
    const d = mx - mn || 1;
    const pts = v.map((x, i) => `${(1 + (i / (v.length - 1)) * (w - 2)).toFixed(1)},${(h - 1.5 - ((x - mn) / d) * (h - 3)).toFixed(1)}`).join(' ');
    const sobe = v[v.length - 1] >= v[0];
    return `<svg class="sp ${cor || (sobe ? 'alta' : 'baixa')}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  }
  const serieDoPacote = (t, n) => { const s = P.series[t]; return s ? s.slice(Math.max(0, s.length - n)) : []; };

  /* ------------------------------------------------------------------ escolha do papel (barramento) */
  const ouvintes = {};
  const ao = (ev, f) => { (ouvintes[ev] ||= []).push(f); };
  const emitir = (ev, x) => (ouvintes[ev] || []).forEach((f) => { try { f(x); } catch (err) { console.error(err); } });
  let papelAtual = null;
  function escolher(t, forcar = false) {
    if (!EMP[t] || (t === papelAtual && !forcar)) return;
    papelAtual = t;
    try { localStorage.setItem('prisma.site.pro.papel', t); } catch { /* sem armazenamento */ }
    emitir('papel', t);
  }
  function papelInicial(padrao = 'PETR4') {
    let t = null;
    const q = /[?&]papel=([A-Z0-9]+)/i.exec(location.search);
    if (q) t = q[1].toUpperCase();
    if (!t || !EMP[t]) { try { t = localStorage.getItem('prisma.site.pro.papel'); } catch { t = null; } }
    return t && EMP[t] ? t : padrao;
  }

  /* ------------------------------------------------------------------ arquivos */
  const baixados = new Map();
  // O servidor local devolve 404 para arquivo que não existe; a Vercel devolve a página com 200. JSON que não lê vale "não tem".
  const baixarJson = (url) => {
    if (!baixados.has(url)) {
      baixados.set(url, fetch(url)
        .then((r) => (r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null))
        .catch(() => { baixados.delete(url); return null; }));
    }
    return baixados.get(url);
  };

  /* ------------------------------------------------------------------ indicadores e velas (os do gráfico avançado) */
  const GA = raiz.PrismaGraficoAvancado || {};
  const { sma, ema, rsi, bollinger, macd, agregar, velasDoArquivo, fechamentoDoArquivo } = GA;
  const prontoGA = [sma, ema, rsi, bollinger, macd, agregar, velasDoArquivo, fechamentoDoArquivo].every((f) => typeof f === 'function');

  /** Sem velas nem histórico longo: os três anos de fechamento do pacote. */
  function fechamentoDoPacote(t) {
    const s = P.series[t];
    if (!s) return null;
    const out = { d: [], o: [], h: [], l: [], c: [], v: null, soFechamento: true };
    for (let i = 0; i < s.length; i++) if (fin(s[i]) && s[i] > 0 && P.datas[i]) { out.d.push(P.datas[i]); out.o.push(s[i]); out.h.push(s[i]); out.l.push(s[i]); out.c.push(s[i]); }
    return out.d.length ? out : null;
  }
  /*
   * Vela de hoje, com a regra do site (comVelaDoDia no research/app.js): a da rodada do pacote (`vela`) e a do
   * navegador (`velaViva`, gravada pelo preço ao vivo de 5 em 5 minutos), a mais nova valendo. Só entra depois
   * da última vela do arquivo e com o fechamento anterior da B3 batendo em 1% com ela. Sem as duas, nada é
   * inventado: o gráfico termina na última vela do COTAHIST e o preço do pacote vai numa linha à parte.
   */
  function comVelaDoDia(dia, t) {
    if (!dia?.d?.length) return dia;
    const e = EMP[t] || {};
    const cand = new Map();
    const v = e.vela;
    if (P.aoVivo?.dia && Array.isArray(v)) cand.set(P.aoVivo.dia, { o: v[0], h: v[1], l: v[2], c: v[3], ant: v[4] });
    const w = e.velaViva;
    if (w?.d) {
      const x = cand.get(w.d);
      const ok = (y) => fin(y) && y > 0;
      const maior = (...a) => Math.max(...a.filter(ok)); const menor = (...a) => Math.min(...a.filter(ok));
      cand.set(w.d, x ? { o: fin(w.o) ? w.o : x.o, h: maior(x.h, w.h, w.c), l: menor(x.l, w.l, w.c), c: w.c, ant: fin(w.ant) ? w.ant : x.ant } : { ...w });
    }
    let out = dia;
    for (const [d, x] of [...cand].sort((p, q) => (p[0] < q[0] ? -1 : 1))) {
      const n = out.d.length;
      if (!(d > out.d[n - 1]) || ![x.o, x.h, x.l, x.c, x.ant].every((y) => fin(y) && y > 0) || Math.abs(x.ant / out.c[n - 1] - 1) > 0.01) continue;
      const so = out.soFechamento;
      out = {
        ...out,
        d: [...out.d, d], o: [...out.o, so ? x.c : x.o], h: [...out.h, so ? x.c : Math.max(x.h, x.o, x.c)], l: [...out.l, so ? x.c : Math.min(x.l, x.o, x.c)],
        c: [...out.c, x.c], v: out.v ? [...out.v, null] : out.v, doDia: { d },
      };
    }
    return out;
  }
  /*
   * A ação lá fora de um BDR, com a vela de hoje (pedido do dono, 24/11/2026: "põe a vela ao vivo no modo Pro
   * também"), pelas regras do research/app.js (cotacaoDeFora e comVelaDeFora; mudou lá, muda aqui): as velas da rodada
   * da noite (historico/velas-fora) e, por cima, o que o Yahoo tem depois do último dia delas (/api/cotacao-b3?fora=,
   * cotacoesLaFora no api/_core.js), a de hoje aberta, só se o fechamento desse dia bater com o do Yahoo em 1%.
   */
  async function cotacaoDeFora(us) {
    try {
      const r = await fetch(`/api/cotacao-b3?site=1&fora=${encodeURIComponent(us)}`);
      return r.ok ? (await r.json())?.cotacoes?.[us] || null : null;
    } catch { return null; }
  }
  function comVelaDeFora(dia, q) {
    const n = dia?.d?.length;
    if (!n || !q?.velas?.length) return dia;
    const ult = dia.d[n - 1];
    const ref = q.velas.find((x) => x.d === ult);
    if (!ref || !(dia.c[n - 1] > 0) || Math.abs(ref.c / dia.c[n - 1] - 1) > 0.01) return dia;
    const novas = q.velas.filter((x) => x.d > ult);
    if (!novas.length) return dia;
    const col = (k) => novas.map((x) => x[k]);
    return {
      ...dia,
      d: [...dia.d, ...col('d')], o: [...dia.o, ...col('o')], h: [...dia.h, ...col('h')], l: [...dia.l, ...col('l')], c: [...dia.c, ...col('c')],
      v: dia.v ? [...dia.v, ...novas.map((x) => x.v ?? null)] : dia.v,
      doDia: { d: novas[novas.length - 1].d, de: ult, n: novas.length, em: q.em, aberta: !!q.aberta },
    };
  }
  const horaBr = (iso) => { const x = new Date(iso); return Number.isNaN(x.getTime()) ? '' : x.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).replace(':', 'h'); };
  async function diarioDe(t) {
    const [cal, arq] = await Promise.all([baixarJson('/historico/precos/datas.json'), baixarJson(`/historico/velas/${encodeURIComponent(t)}.json`)]);
    let d = velasDoArquivo(arq, cal?.datas);
    if (!d) d = fechamentoDoArquivo(await baixarJson(`/historico/precos/${encodeURIComponent(t)}.json`), cal?.datas);
    if (!d) d = fechamentoDoPacote(t);
    return d || null;
  }

  /* ------------------------------------------------------------------ marcas de evento (as do site) */
  const NOME_PROVENTO = (tipo) => (/JRS|JCP|JUROS/i.test(tipo || '') ? 'JCP' : /REST/i.test(tipo || '') ? 'Restituição de capital' : /REND/i.test(tipo || '') ? 'Rendimento' : 'Dividendo');
  const AUMENTO_DE_CAPITAL = /aumento d[eo] capital|aumento do capital social/i;
  const MARCAS = {
    fr: { letra: 'F', cor: '#e8a23a', escura: true, nome: 'Fato relevante' },
    res: { letra: 'R', cor: '#8b6cf6', nome: 'Resultado' },
    cap: { letra: 'C', cor: '#d6409f', nome: 'Evento de capital' },
    prov: { letra: 'D', cor: '#12a89d', nome: 'Provento' },
  };
  function marcasDaAcao(arq, e, t) {
    const out = [];
    for (const [d, titulo, link] of arq?.f || []) out.push({ data: d, tipo: 'fr', titulo, link });
    for (const [d, titulo, link] of arq?.r || []) out.push({ data: d, tipo: 'res', titulo, link });
    for (const [d, titulo, link] of arq?.c || []) out.push({ data: d, tipo: 'cap', titulo, link });
    const doPapel = arq?.papeis?.[t] || {};
    for (const [d, titulo] of doPapel.c || []) out.push({ data: d, tipo: 'cap', titulo, link: null });
    let ultimaDataCom = '';
    for (const [d, v, nome] of doPapel.d || []) {
      out.push({ data: d, tipo: 'prov', titulo: `${nome} de ${brl(v, 4)} por ação (data com)`, link: null });
      if (d > ultimaDataCom) ultimaDataCom = d;
    }
    const ateIpe = arq?.ate?.ipe || '';
    for (const x of e.cvm || []) {
      if (!x.dt || x.dt <= ateIpe) continue;
      if (x.cat === 'Fato relevante') out.push({ data: x.dt, tipo: 'fr', titulo: x.assunto || 'Fato relevante', link: x.link || null });
      else if (AUMENTO_DE_CAPITAL.test(x.assunto || '')) out.push({ data: x.dt, tipo: 'cap', titulo: x.assunto, link: x.link || null });
    }
    for (const p of e.prov || []) {
      if (p.dataCom && p.dataCom > ultimaDataCom && fin(p.valor)) out.push({ data: p.dataCom, tipo: 'prov', titulo: `${NOME_PROVENTO(p.tipo)} de ${brl(p.valor, 4)} por ação (data com)`, link: null });
    }
    return out;
  }
  async function eventosDe(t) {
    const e = EMP[t];
    if (!e) return [];
    const arq = e.p ? await baixarJson(`/historico/eventos/${encodeURIComponent(e.p)}.json`) : null;
    return marcasDaAcao(arq, e, t);
  }

  /* ------------------------------------------------------------------ opções e aluguel */
  const derivadosDe = (t) => baixarJson(`/historico/derivados/${encodeURIComponent(t)}.json`);
  /** Grade que vale: 5 séries ou mais, ou negócio no dia (a regra do site). */
  const opcoesValem = (o) => !!o?.venc?.length && (o.venc.reduce((n, v) => n + v.series.length, 0) >= 5 || (o.resumo?.C?.volume || 0) + (o.resumo?.P?.volume || 0) > 0);
  const colunasDe = (o) => Object.fromEntries((o?.colunas || []).map((k, i) => [k, i]));
  function emAbertoDoVenc(o, v) {
    const C = colunasDe(o);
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
    const C = colunasDe(o);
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

  /* ------------------------------------------------------------------ cores do gráfico (tema escuro do Pro) */
  // Mesmas famílias do site (médias, marcas, alta e baixa); validadas contra o fundo do painel.
  const CORES = {
    fundo: '#0b0d13', texto: '#8e95ab', grade: 'rgba(196,206,255,0.045)', borda: 'rgba(196,206,255,0.09)',
    cruz: 'rgba(196,206,255,0.32)', rotulo: '#1b2030',
    alta: '#34c48b', baixa: '#ff6b70', acento: '#7c97ff', alvo: '#eef0f6', faixa52: '#6b7390',
    mme9: '#d8659a', mme21: '#c4457a', mms50: '#d8659a', mms200: '#c4457a', bb: '#6b7390',
    rsi: '#9085e9', macd: '#5f80f0', sinal: '#c98500', call: '#3987e5', put: '#c98500',
  };
  const alfa = (cor, a) => {
    const h = /^#([0-9a-f]{6})$/i.exec(cor);
    if (h) { const n = parseInt(h[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
    return cor;
  };
  const MEDIAS = [
    { id: 'mme9', nome: 'MME 9', tipo: 'ema', n: 9 },
    { id: 'mme21', nome: 'MME 21', tipo: 'ema', n: 21 },
    { id: 'mms50', nome: 'MMS 50', tipo: 'sma', n: 50 },
    { id: 'mms200', nome: 'MMS 200', tipo: 'sma', n: 200 },
  ];

  /*
   * Perfil de opções no eixo de preço: o em aberto de calls e puts por strike, desenhado como barras deitadas
   * junto da escala, no mesmo preço do gráfico. É primitiva da série (desenha no canvas do motor), então anda
   * junto com zoom, rolagem e escala sem nenhuma conta à parte. Strike perto do outro na tela é somado numa
   * faixa só, para a barra nunca ficar mais fina que 3 px.
   */
  class PerfilOpcoes {
    constructor() { this.linhas = null; this.serie = null; this.pedir = null; this.ligado = true; }
    attached({ series, requestUpdate }) { this.serie = series; this.pedir = requestUpdate; }
    detached() { this.serie = null; this.pedir = null; }
    definir(linhas) { this.linhas = linhas && linhas.length ? linhas : null; this.pedir?.(); }
    ligar(x) { this.ligado = x; this.pedir?.(); }
    updateAllViews() {}
    paneViews() { return [{ zOrder: () => 'bottom', renderer: () => ({ draw: (alvo) => this.desenhar(alvo) }) }]; }
    desenhar(alvo) {
      const L = this.linhas; const s = this.serie;
      if (!L || !s || !this.ligado) return;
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
          ctx.fillStyle = alfa(CORES.call, 0.5);
          if (wc > 0.5) ctx.fillRect(direita - wc, y - alt, wc, alt);
          ctx.fillStyle = alfa(CORES.put, 0.5);
          if (wp > 0.5) ctx.fillRect(direita - wp, y, wp, alt);
        }
        ctx.fillStyle = 'rgba(196,206,255,0.10)';
        ctx.fillRect(direita - largura, 0, 1, tam.height);
      });
    }
  }

  /*
   * Faixa de eventos embaixo do painel de preço, como a do TradingView: as marcas F/R/C/D ficam numa linha própria,
   * no dia de cada uma, em vez de cobrir as velas. Também é primitiva da série, então anda com o tempo do gráfico.
   */
  class FaixaEventos {
    constructor() { this.itens = []; this.chart = null; this.pedir = null; }
    attached({ chart, requestUpdate }) { this.chart = chart; this.pedir = requestUpdate; }
    detached() { this.chart = null; this.pedir = null; }
    definir(itens) { this.itens = itens || []; this.pedir?.(); }
    updateAllViews() {}
    paneViews() { return [{ zOrder: () => 'top', renderer: () => ({ draw: (alvo) => this.desenhar(alvo) }) }]; }
    desenhar(alvo) {
      if (!this.chart) return;
      const ts = this.chart.timeScale();
      alvo.useMediaCoordinateSpace(({ context: ctx, mediaSize: tam }) => {
        const alt = 20;
        ctx.fillStyle = 'rgba(196,206,255,0.03)';
        ctx.fillRect(0, tam.height - alt, tam.width, alt);
        ctx.fillStyle = 'rgba(196,206,255,0.07)';
        ctx.fillRect(0, tam.height - alt, tam.width, 1);
        if (!this.itens.length) return;
        const base = tam.height - alt / 2;
        ctx.font = '700 8.5px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const it of this.itens) {
          const x = ts.timeToCoordinate(it.time);
          if (x == null || x < -8 || x > tam.width + 8) continue;
          it.tipos.forEach((tp, k) => {
            const y = base - k * 13;
            const m = MARCAS[tp];
            ctx.beginPath(); ctx.arc(x, y, 5.6, 0, Math.PI * 2); ctx.fillStyle = m.cor; ctx.fill();
            ctx.lineWidth = 1.5; ctx.strokeStyle = CORES.fundo; ctx.stroke();
            ctx.fillStyle = m.escura ? '#0b0d12' : '#ffffff';
            ctx.fillText(m.letra, x, y + 0.5);
          });
        }
      });
    }
  }

  /*
   * O gráfico do Pro. Mesmo motor e mesmas contas do gráfico avançado do site, com o que só o Prisma tem por cima:
   * o alvo da equipe, a faixa de 52 semanas, as marcas F/R/C/D da CVM e da B3, o perfil de opções e o preço do
   * pacote quando a vela do dia ainda não saiu.
   */
  const FAIXAS = [['1M', '1M'], ['3M', '3M'], ['6M', '6M'], ['Ano', 'No ano'], ['1A', '1A'], ['5A', '5A'], ['Tudo', 'Tudo']];
  class Grafico {
    constructor(el, op = {}) {
      const LWC = raiz.LightweightCharts;
      this.L = LWC;
      this.el = el; this.op = op;
      this.tf = op.tf || 'D'; this.faixa = op.faixa || '1A'; this.log = false;
      this.ind = { mme9: false, mme21: false, mms50: true, mms200: true, bb: false, volume: true, rsi: false, macd: false, eventos: true, alvo: true, faixa52: true, opcoes: true, ultimo: true, ...(op.ind || {}) };
      /*
       * Desenhos (pedido do dono, 24/11/2026: "põe o gráfico avançado no modo Pro também ... só oq muda é colocar os
       * desenhos"): a mesma peça do gráfico avançado da página da ação (PrismaGraficoAvancado.desenhos), com a barra de
       * ferramentas à esquerda e a camada .gr-sobre por cima do gráfico, na mesma origem dele. Só no gráfico grande. Os
       * desenhos ficam no navegador por papel: são os mesmos da página da ação.
       */
      this.comDesenhos = !op.compacto && !op.estatico && op.desenhos !== false && typeof GA.desenhos === 'function';
      el.classList.add('gr');
      el.classList.toggle('gr-com-ferr', this.comDesenhos);
      el.innerHTML = `${this.comDesenhos ? '<div class="ga-ferr gr-ferr" role="toolbar" aria-label="Ferramentas de desenho"></div>' : ''}<div class="gr-area"></div>${this.comDesenhos ? '<div class="gr-sobre"></div>' : ''}<div class="gr-leg"></div><div class="gr-ev" hidden></div><div class="gr-estado">Carregando as velas…</div>`;
      this.area = el.querySelector('.gr-area');
      const { createChart, ColorType, CrosshairMode } = LWC;
      this.chart = createChart(this.area, {
        autoSize: true,
        layout: {
          background: { type: ColorType.Solid, color: op.fundo || CORES.fundo }, textColor: CORES.texto, fontSize: op.compacto ? 10 : 11,
          fontFamily: 'Inter, system-ui, sans-serif', attributionLogo: true,
          panes: { separatorColor: CORES.borda, separatorHoverColor: alfa(CORES.acento, 0.25), enableResize: true },
        },
        grid: { vertLines: { color: CORES.grade }, horzLines: { color: CORES.grade } },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: { color: CORES.cruz, labelBackgroundColor: CORES.rotulo, width: 1, style: 2 },
          horzLine: { color: CORES.cruz, labelBackgroundColor: CORES.rotulo, width: 1, style: 2 },
        },
        rightPriceScale: { borderColor: CORES.borda },
        timeScale: { borderColor: CORES.borda, rightOffset: op.compacto ? 3 : 8, barSpacing: 7, minBarSpacing: 0.05, lockVisibleTimeRangeOnResize: true },
        localization: { locale: 'pt-BR', dateFormat: 'dd/MM/yyyy' },
        handleScroll: op.estatico ? false : undefined, handleScale: op.estatico ? false : undefined,
      });
      this.todas = []; this.s = {}; this.faixaEv = null; this.perfil = new PerfilOpcoes();
      this.chart.subscribeCrosshairMove((param) => this.legenda(param));
      let espera = null;
      this.chart.timeScale().subscribeVisibleLogicalRangeChange(() => { clearTimeout(espera); espera = setTimeout(() => this.atualizarMarcadores(), 100); });
      this.observador = new ResizeObserver(() => requestAnimationFrame(() => this.posicionarOpcoes()));
      this.observador.observe(this.area);
      if (this.comDesenhos) {
        this.dz = GA.desenhos({
          raiz: el, area: this.area, barra: el.querySelector('.gr-ferr'), sobre: el.querySelector('.gr-sobre'), chart: this.chart,
          principal: () => this.s.principal, barras: () => this.barras || [], indice: () => this.indice || new Map(), diario: () => this.diario, tf: () => this.tf,
          casas: () => this.casas, formatoPreco: () => this.formato(), t: () => this.t,
          cores: () => ({ acento: CORES.acento, ambar: '#f0b04a', texto: CORES.texto, fundo: CORES.fundo, alta: CORES.alta, baixa: CORES.baixa }),
          adicionar: (def, opcoes) => this.add(def, opcoes),
          remover: (serie) => { try { this.chart.removeSeries(serie); } catch { /* já saiu */ } this.todas = this.todas.filter((x) => x !== serie); },
          // A vela do dia que chegou com um desenho em curso ou um arrasto entra quando eles acabam.
          aoLiberar: () => { if (this.velaPendente) { this.velaPendente = false; this.atualizarVelaDoDia(); } },
        });
        // As teclas dos desenhos (Esc, Delete, Ctrl+Z, Alt+letra e o Shift da régua), fora de campo de texto e da edição do layout.
        this.teclas = (ev) => {
          if (document.body.classList.contains('editando') || (ev.target instanceof Element && ev.target.closest('input, textarea, select, [contenteditable]'))) return;
          this.dz.teclou(ev);
        };
        document.addEventListener('keydown', this.teclas);
      }
    }
    /** A linha da legenda do perfil de opções: o vencimento e o strike com mais contratos em aberto de cada lado. */
    infoOpcoes() {
      const L = this.perfilLinhas;
      if (!L || !this.ind.opcoes || this.op.compacto) return '';
      let mc = L[0]; let mp = L[0];
      for (const r of L) { if (r.C > mc.C) mc = r; if (r.P > mp.P) mp = r; }
      return `<div class="gl-3 gl-op"><span><i style="background:${alfa(CORES.call, 0.85)}"></i>Compra (call)${mc.C ? ` · mais em aberto no strike <b>${num(mc.strike, 2)}</b>` : ''}</span><span><i style="background:${alfa(CORES.put, 0.85)}"></i>Venda (put)${mp.P ? ` · <b>${num(mp.strike, 2)}</b>` : ''}</span><span>perfil do vencimento ${dataDM(this.vencPerfil.d)}, junto da escala</span></div>`;
    }
    posicionarOpcoes() { /* a legenda das opções mora na legenda de cima; nada a posicionar */ }
    get casas() { return this.diario?.soFechamento && this.diario.c.at(-1) >= 1000 ? 0 : 2; }
    formato() { const c = this.casas; return { type: 'custom', minMove: c ? 0.01 : 1, formatter: (p) => num(p, c) }; }
    async abrir(t) {
      this.pararFora();
      this.fonte = 'b3'; this.us = null; this.cotacaoFora = null;
      this.t = t; this.e = EMP[t];
      const estado = this.el.querySelector('.gr-estado');
      estado.hidden = false; estado.textContent = 'Carregando as velas…';
      const [diario, eventos, der] = await Promise.all([diarioDe(t), eventosDe(t).catch(() => []), derivadosDe(t)]);
      if (this.t !== t) return;
      if (!diario) { estado.textContent = 'Sem histórico de preço para este papel.'; this.limpar(); return; }
      this.diarioBase = diario; this.diario = comVelaDoDia(diario, t); this.eventos = eventos || []; this.der = der;
      const o = der?.opcoes;
      this.vencPerfil = opcoesValem(o) ? vencPrincipal(o) : null;
      this.perfilLinhas = this.vencPerfil ? porStrike(o, this.vencPerfil) : null;
      this.recalcular();
      this.montar();
      this.aplicarFaixa(this.faixa);
      estado.hidden = true;
      this.op.aoAbrir?.(this);
    }
    /**
     * O BDR `t` pela ação na bolsa de lá (`us`), em dólares. Fica de fora o que é do BDR na B3 (alvo, 52 semanas,
     * eventos, opções e o preço do pacote, todos em reais). Os desenhos são os da ação lá fora: a chave é o código
     * dela, a mesma da página do BDR no site.
     */
    async abrirFora(t, us) {
      this.pararFora();
      this.fonte = 'fora'; this.us = us; this.bdr = t; this.cotacaoFora = null;
      this.t = us; this.e = null;
      const estado = this.el.querySelector('.gr-estado');
      estado.hidden = false; estado.textContent = 'Carregando as velas…';
      const [arq, q] = await Promise.all([baixarJson(`/historico/velas-fora/${encodeURIComponent(us)}.json`), cotacaoDeFora(us)]);
      if (this.fonte !== 'fora' || this.t !== us) return;
      const base = GA.velasForaDoArquivo?.(arq) || null;
      if (!base) { estado.textContent = `Sem as velas de ${us} lá fora.`; this.limpar(); return; }
      this.bolsaFora = arq?.bolsa || EMP[t]?.cadastro?.bolsas?.[0] || null;
      this.cotacaoFora = q;
      // `der` (opções e aluguel) continua o do BDR, que é o da doca; o perfil de opções sai do gráfico.
      this.diarioBase = base; this.diario = comVelaDeFora(base, q); this.eventos = [];
      this.vencPerfil = null; this.perfilLinhas = null;
      this.recalcular();
      this.montar();
      this.aplicarFaixa(this.faixa);
      estado.hidden = true;
      // O preço de lá anda até as 18h de Brasília, depois do fim do ao vivo da B3: relógio próprio.
      this.relogioFora = setInterval(() => this.buscarVelaDeFora(), 5 * 60 * 1000);
      this.op.aoAbrir?.(this);
    }
    async buscarVelaDeFora() {
      if (this.fonte !== 'fora' || document.hidden) return;
      const us = this.t;
      const q = await cotacaoDeFora(us);
      if (this.fonte !== 'fora' || this.t !== us || !q) return;
      this.cotacaoFora = q;
      this.atualizarVelaDoDia();
    }
    pararFora() { clearInterval(this.relogioFora); this.relogioFora = null; }
    recalcular() {
      this.barras = agregar(this.diario, this.tf);
      this.indice = new Map(this.barras.map((x, i) => [x.time, i]));
      this.porBarra = new Map();
      const b = this.barras;
      const achar = (d) => {
        if (this.tf === 'D') { let lo = 0; let hi = b.length - 1; let r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (b[m].time >= d) { r = m; hi = m - 1; } else lo = m + 1; } return r >= 0 ? b[r].time : null; }
        let lo = 0; let hi = b.length - 1; let r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (b[m].time <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r >= 0 ? b[r].time : null;
      };
      for (const ev of this.eventos) {
        const t = achar(ev.data);
        if (!t) continue;
        if (!this.porBarra.has(t)) this.porBarra.set(t, []);
        this.porBarra.get(t).push(ev);
      }
    }
    limpar() {
      for (const serie of this.todas) { try { this.chart.removeSeries(serie); } catch { /* já saiu */ } }
      this.todas = []; this.s = {}; this.faixaEv = null;
    }
    add(def, opcoes, pane = 0) { const serie = this.chart.addSeries(def, opcoes, pane); this.todas.push(serie); return serie; }
    montar({ manterJanela = false } = {}) {
      const L = this.L;
      const { CandlestickSeries, HistogramSeries, LineSeries, AreaSeries, LineStyle, PriceScaleMode } = L;
      const janela = manterJanela ? this.chart.timeScale().getVisibleLogicalRange() : null;
      this.limpar();
      const b = this.barras; const fech = b.map((x) => x.close); const soF = this.diario.soFechamento;
      const e = this.e; const g = e?.guia; const r = e?.risco;
      const incluir = [];
      if (this.ind.alvo && fin(g?.alvo)) incluir.push(g.alvo);
      const autoscale = (orig) => {
        const res = orig();
        if (!res || !incluir.length) return res;
        return { ...res, priceRange: { minValue: Math.min(res.priceRange.minValue, ...incluir), maxValue: Math.max(res.priceRange.maxValue, ...incluir) } };
      };
      if (soF) {
        this.s.principal = this.add(AreaSeries, { lineColor: CORES.acento, lineWidth: 2, topColor: alfa(CORES.acento, 0.2), bottomColor: alfa(CORES.acento, 0.0), priceLineColor: CORES.acento, priceFormat: this.formato(), autoscaleInfoProvider: autoscale });
        this.s.principal.setData(b.map((x) => ({ time: x.time, value: x.close })));
      } else {
        this.s.principal = this.add(CandlestickSeries, { upColor: CORES.alta, downColor: CORES.baixa, borderVisible: false, wickUpColor: alfa(CORES.alta, 0.85), wickDownColor: alfa(CORES.baixa, 0.85), priceFormat: this.formato(), autoscaleInfoProvider: autoscale });
        this.s.principal.setData(b.map((x) => ({ time: x.time, open: x.open, high: x.high, low: x.low, close: x.close })));
      }
      const comFaixa = this.ind.eventos && this.eventos.length && !this.op.compacto;
      this.s.principal.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: comFaixa ? 0.11 : 0.06 } });
      const linha = (cor, extra = {}) => ({ color: cor, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: this.formato(), ...extra });
      const pontos = (vals) => { const out = []; for (let i = 0; i < vals.length; i++) if (vals[i] != null && fin(vals[i])) out.push({ time: b[i].time, value: vals[i] }); return out; };
      this.calc = {};
      for (const m of MEDIAS) {
        if (!this.ind[m.id]) continue;
        const v = m.tipo === 'ema' ? ema(fech, m.n) : sma(fech, m.n);
        this.calc[m.id] = v;
        this.s[m.id] = this.add(LineSeries, linha(CORES[m.id], { lineWidth: m.n >= 200 ? 2 : 1.5 }));
        this.s[m.id].setData(pontos(v));
      }
      if (this.ind.bb) {
        const bb = bollinger(fech); this.calc.bb = bb;
        this.s.bbSup = this.add(LineSeries, linha(CORES.bb)); this.s.bbSup.setData(pontos(bb.sup));
        this.s.bbMeio = this.add(LineSeries, linha(CORES.bb, { lineStyle: LineStyle.Dashed })); this.s.bbMeio.setData(pontos(bb.m));
        this.s.bbInf = this.add(LineSeries, linha(CORES.bb)); this.s.bbInf.setData(pontos(bb.inf));
      }
      // Linhas do Prisma: alvo da equipe, faixa de 52 semanas e o preço do pacote quando a vela do dia não saiu.
      const pl = (preco, cor, titulo, estilo, largura = 1) => this.s.principal.createPriceLine({ price: preco, color: cor, lineWidth: largura, lineStyle: estilo, axisLabelVisible: true, title: titulo, axisLabelColor: cor, axisLabelTextColor: '#0b0d13' });
      const estreito = this.op.compacto || this.el.clientWidth < 760;
      if (this.ind.alvo && fin(g?.alvo)) pl(g.alvo, CORES.alvo, this.op.compacto ? 'Alvo' : estreito ? `Alvo ${pct(g.potencial, 0, true)}` : `Alvo da equipe ${pct(g.potencial, 0, true)}`, LineStyle.Dashed, 1);
      if (this.ind.faixa52 && fin(r?.max52) && fin(r?.min52)) { pl(r.max52, CORES.faixa52, 'Máx. 52 sem.', LineStyle.Dotted); pl(r.min52, CORES.faixa52, 'Mín. 52 sem.', LineStyle.Dotted); }
      const ultimaVela = b[b.length - 1]?.time;
      // O preço do pacote é de um dia sem vela no arquivo (a da noite ainda não saiu): vai numa linha à parte, com a data.
      this.diaPreco = P.aoVivo?.dia || P.dataPreco;
      this.precoForaDaVela = this.ind.ultimo && fin(e?.preco) && this.diaPreco && ultimaVela < this.diaPreco && this.tf === 'D';
      if (this.precoForaDaVela) pl(e.preco, CORES.acento, `${dataDM(this.diaPreco)} ${P.aoVivo?.em || ''}`.trim(), LineStyle.Dashed, 1);
      // Perfil de opções.
      this.perfil = new PerfilOpcoes();
      this.s.principal.attachPrimitive(this.perfil);
      this.perfil.definir(this.ind.opcoes ? this.perfilLinhas : null);
      // Painéis de baixo.
      let pane = 0;
      const fatores = [5];
      if (this.ind.volume && !soF && b.some((x) => fin(x.v))) {
        pane++;
        this.s.volume = this.add(HistogramSeries, { priceFormat: { type: 'custom', minMove: 1, formatter: qtdCurta }, priceLineVisible: false, lastValueVisible: false }, pane);
        this.s.volume.setData(b.map((x) => (fin(x.v) ? { time: x.time, value: x.v, color: x.close >= x.open ? alfa(CORES.alta, 0.45) : alfa(CORES.baixa, 0.45) } : { time: x.time })));
        fatores.push(1);
      }
      if (this.ind.rsi) {
        pane++;
        const v = rsi(fech); this.calc.rsi = v;
        this.s.rsi = this.add(LineSeries, { color: CORES.rsi, lineWidth: 1, priceLineVisible: false, lastValueVisible: true, priceFormat: { type: 'custom', minMove: 0.01, formatter: (x) => nf(0).format(x) }, autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) }, pane);
        this.s.rsi.setData(pontos(v));
        for (const [nivel, est] of [[70, LineStyle.Dashed], [30, LineStyle.Dashed]]) this.s.rsi.createPriceLine({ price: nivel, color: alfa(CORES.texto, 0.5), lineWidth: 1, lineStyle: est, axisLabelVisible: false, title: '' });
        fatores.push(1.2);
      }
      if (this.ind.macd) {
        pane++;
        const m = macd(fech); this.calc.macd = m;
        const fmt = { type: 'custom', minMove: 0.0001, formatter: (x) => num(x, 2) };
        this.s.macdHist = this.add(HistogramSeries, { priceFormat: fmt, priceLineVisible: false, lastValueVisible: false }, pane);
        this.s.macdHist.setData(m.hist.map((x, i) => (x == null ? null : { time: b[i].time, value: x, color: x >= 0 ? alfa(CORES.alta, 0.5) : alfa(CORES.baixa, 0.5) })).filter(Boolean));
        this.s.macdLinha = this.add(LineSeries, { color: CORES.macd, lineWidth: 1, priceFormat: fmt, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, pane);
        this.s.macdLinha.setData(pontos(m.linha));
        this.s.macdSinal = this.add(LineSeries, { color: CORES.sinal, lineWidth: 1, priceFormat: fmt, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, pane);
        this.s.macdSinal.setData(pontos(m.sinal));
        fatores.push(1.2);
      }
      const panes = this.chart.panes();
      panes.forEach((p, i) => { try { p.setStretchFactor(fatores[i] || 1); } catch { /* versão sem o método */ } });
      panes.forEach((_, i) => this.chart.priceScale('right', i).applyOptions({ mode: i === 0 && this.log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal }));
      if (comFaixa) { this.faixaEv = new FaixaEventos(); this.s.principal.attachPrimitive(this.faixaEv); }
      // Os desenhos vão com a série principal nova (e, papel novo, são os dele).
      this.dz?.aposMontar();
      if (janela) this.chart.timeScale().setVisibleLogicalRange(janela);
      this.atualizarMarcadores();
      this.legenda({});
      requestAnimationFrame(() => this.posicionarOpcoes());
    }
    aplicarFaixa(f) {
      this.faixa = f;
      const b = this.barras;
      if (!b?.length) return;
      const ts = this.chart.timeScale();
      if (f === 'Tudo') { ts.fitContent(); this.atualizarMarcadores(); requestAnimationFrame(() => { ts.fitContent(); this.atualizarMarcadores(); }); this.op.aoFaixa?.(f); return; }
      const fim = b[b.length - 1].time;
      const menos = (meses) => { const d = new Date(`${fim}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - meses); return d.toISOString().slice(0, 10); };
      const ini = f === '1M' ? menos(1) : f === '3M' ? menos(3) : f === '6M' ? menos(6) : f === 'Ano' ? `${fim.slice(0, 4)}-01-01` : f === '1A' ? menos(12) : menos(60);
      let i0 = b.findIndex((x) => x.time >= ini); if (i0 < 0) i0 = 0;
      const janela = { from: i0 - 0.5, to: b.length - 1 + (this.op.compacto ? 3 : 8) };
      ts.setVisibleLogicalRange(janela);
      this.atualizarMarcadores();
      // A largura chega depois do primeiro quadro: a janela e as marcas são refeitas nele.
      requestAnimationFrame(() => { ts.setVisibleLogicalRange(janela); this.atualizarMarcadores(); });
      this.op.aoFaixa?.(f);
    }
    /** O preço ao vivo trouxe vela nova do dia: refaz as séries sem mexer na janela. */
    atualizarVelaDoDia() {
      if (!this.diarioBase || !this.t) return;
      if (this.dz?.ocupado()) { this.velaPendente = true; return; }
      const novo = this.fonte === 'fora' ? comVelaDeFora(this.diarioBase, this.cotacaoFora) : comVelaDoDia(this.diarioBase, this.t);
      if (novo.d.length === this.diario.d.length && novo.c.at(-1) === this.diario.c.at(-1) && novo.h.at(-1) === this.diario.h.at(-1) && novo.l.at(-1) === this.diario.l.at(-1)) return;
      this.diario = novo; this.recalcular(); this.montar({ manterJanela: true });
    }
    trocarTf(tf) { if (tf === this.tf || !this.diario) return; this.tf = tf; this.recalcular(); this.montar(); this.aplicarFaixa(tf === 'D' ? this.faixa : tf === 'S' ? '5A' : 'Tudo'); }
    alternar(chave) { if (!this.diario) return; this.ind[chave] = !this.ind[chave]; this.montar({ manterJanela: true }); }
    alternarLog() { this.log = !this.log; if (this.diario) this.montar({ manterJanela: true }); }
    /** Até um ano à vista, todas as marcas; até três, sem os fatos relevantes; acima, só eventos de capital (regra do site). */
    atualizarMarcadores() {
      const r = this.chart.timeScale().getVisibleLogicalRange(); const b = this.barras;
      if (!r || !b?.length) return;
      const d0 = b[Math.max(0, Math.floor(r.from))].time; const d1 = b[Math.min(b.length - 1, Math.ceil(r.to))].time;
      const dias = (Date.parse(d1) - Date.parse(d0)) / 864e5;
      const tipos = dias <= 400 ? ['fr', 'res', 'cap', 'prov'] : dias <= 1150 ? ['res', 'cap', 'prov'] : ['cap'];
      this.tiposNaTela = tipos;
      if (!this.faixaEv) return;
      const itens = [];
      for (const [t, lista] of this.porBarra) {
        if (t < d0 || t > d1) continue;
        const ts = ['cap', 'res', 'prov', 'fr'].filter((tipo) => tipos.includes(tipo) && lista.some((x) => x.tipo === tipo));
        if (ts.length) itens.push({ time: t, tipos: ts });
      }
      this.faixaEv.definir(itens);
    }
    legenda(param) {
      const el = this.el.querySelector('.gr-leg');
      const b = this.barras; if (!el || !b?.length) return;
      let i = b.length - 1;
      if (param?.time != null) { const t = typeof param.time === 'string' ? param.time : `${param.time.year}-${String(param.time.month).padStart(2, '0')}-${String(param.time.day).padStart(2, '0')}`; if (this.indice.has(t)) i = this.indice.get(t); }
      const x = b[i]; const ant = b[i - 1];
      const v = ant ? x.close / ant.close - 1 : null;
      const c = this.casas;
      const nomeTf = { D: 'Diário', S: 'Semanal', M: 'Mensal' }[this.tf];
      const meds = MEDIAS.filter((m) => this.ind[m.id] && this.calc[m.id]).map((m) => `<span class="gl-m"><i style="background:${CORES[m.id]}"></i>${m.nome} <b>${num(this.calc[m.id][i], c)}</b></span>`).join('');
      const estreito = this.op.compacto || this.el.clientWidth < 760;
      const ohlc = this.diario.soFechamento || estreito ? `<span>F <b>${num(x.close, c)}</b></span>` : `<span>A <b>${num(x.open, c)}</b></span><span>M <b>${num(x.high, c)}</b></span><span>m <b>${num(x.low, c)}</b></span><span>F <b>${num(x.close, c)}</b></span>`;
      const ev = this.porBarra.get(x.time)?.filter((z) => (this.tiposNaTela || []).includes(z.tipo)) || [];
      const fechou = !P.aoVivo || P.aoVivo.modo === 'fechamento';
      const nota = this.precoForaDaVela && param?.time == null && !this.op.compacto ? `<div class="gl-3"><i class="gl-tr"></i>${fechou ? 'Fechamento' : 'Último preço'} de ${dataDM(this.diaPreco)}${P.aoVivo?.em ? ` (${esc(P.aoVivo.em)})` : ''}: <b>${brl(this.e?.preco)}</b>; a vela desse dia entra com o arquivo da B3</div>` : '';
      const fora = this.fonte === 'fora';
      const hj = fora && param?.time == null && !this.op.compacto ? this.diario.doDia : null;
      const notaFora = hj ? `<div class="gl-3">${hj.aberta && hj.em ? `Vela de ${dataDM(hj.d)} aberta: último preço das ${horaBr(hj.em)}, pelo Yahoo Finance` : `Vela de ${dataDM(hj.d)} pelo Yahoo Finance, até o arquivo da noite`}</div>` : '';
      el.innerHTML = `<div class="gl-1"><b class="gl-t">${esc(this.t)}</b><span class="gl-d">${fora ? `${esc(this.bolsaFora || 'Lá fora')} · US$ · ` : ''}${estreito ? dataDM(x.time) : `${nomeTf} · ${dataBr(x.time)}`}</span>${ohlc}<span class="${cls(v)}">${pct(v, 2, true)}</span>${fin(x.v) && x.v && !estreito ? `<span>Vol <b>${qtdCurta(x.v)}</b></span>` : ''}</div>${meds ? `<div class="gl-2">${meds}</div>` : ''}${param?.time == null ? this.infoOpcoes() : ''}${nota}${notaFora}`;
      const caixa = this.el.querySelector('.gr-ev');
      if (ev.length && param?.time != null) {
        caixa.hidden = false;
        caixa.innerHTML = ev.slice(0, 4).map((z) => `<div class="ge"><i class="mk" style="background:${MARCAS[z.tipo].cor};color:${MARCAS[z.tipo].escura ? '#0b0d12' : '#fff'}">${MARCAS[z.tipo].letra}</i><span>${dataDM(z.data)}</span><span class="ge-t">${esc(z.titulo)}</span></div>`).join('') + (ev.length > 4 ? `<div class="ge-mais">e mais ${ev.length - 4}</div>` : '');
      } else caixa.hidden = true;
    }
    destruir() {
      this.pararFora();
      try { this.dz?.destruir(); } catch { /* ok */ }
      if (this.teclas) document.removeEventListener('keydown', this.teclas);
      try { this.observador?.disconnect(); this.chart.remove(); } catch { /* ok */ }
    }
  }

  /* ------------------------------------------------------------------ blocos de dados do papel */
  function cabecalhoPapel(e, { grande: g = true, link = false } = {}) {
    if (!e) return '';
    const gd = e.guia;
    const peso = (M.ibov || []).find((x) => x.t === e.t)?.peso;
    const id = `<div class="cp-t">${esc(e.t)}<span class="cp-tipo">${tipoPapel(e)}</span></div><div class="cp-n" title="${esc(e.n)}">${esc(nomeCurto(e))} · ${esc(e.sg || e.ss || e.s || '')}</div>`;
    return `<div class="cp">
      ${logo(e.t, g ? 34 : 26)}
      ${link ? `<a class="cp-id cp-ir" href="/research/#/acao/${encodeURIComponent(e.t)}" title="Abrir a página completa de ${esc(e.t)} no site">${id}</a>` : `<div class="cp-id">${id}</div>`}
      <div class="cp-p"><b>${brl(e.preco)}</b><span>${delta(e.ret?.d1, 2)}</span></div>
      <div class="cp-chips">
        ${gd?.rec ? `<span class="cp-chip" title="Recomendação da equipe (${gd.livro === 'bdrs' ? 'Guia de BDRs' : 'Guia de Ações'})"><span class="cp-fonte">Equipe</span>${recChip(gd.rec)}${fin(gd.alvo) ? `<span>Alvo <b>${brl(gd.alvo)}</b> <span class="${cls(gd.potencial)}">${pct(gd.potencial, 0, true)}</span></span>` : ''}</span>` : '<span class="cp-chip mudo">Sem recomendação da equipe</span>'}
        ${e.v?.veredito ? `<span class="cp-chip cp-sis" title="Sistema de valor: leitura dos números, não recomendação"><span class="cp-fonte">Sistema</span>${chipV(e.v.veredito)}</span>` : ''}
        ${fin(peso) ? `<span class="cp-chip mudo">Ibovespa <b>${num(peso, 2)}%</b></span>` : ''}
      </div>
    </div>`;
  }
  function blocoEquipe(e) {
    const g = e?.guia;
    if (!g?.rec) return `<div class="bl"><div class="bl-t">Equipe</div><p class="mudo bl-p">${esc(e?.t)} ainda não tem recomendação da equipe.</p></div>`;
    const livro = g.livro === 'bdrs' ? 'Guia de BDRs' : 'Guia de Ações';
    let barra = '';
    if (fin(g.alvo) && fin(e.preco)) {
      const lo = Math.min(e.preco, g.alvo); const hi = Math.max(e.preco, g.alvo);
      const r = e.risco || {};
      const mn = Math.min(lo, fin(r.min52) ? r.min52 : lo) * 0.97; const mx = Math.max(hi, fin(r.max52) ? r.max52 : hi) * 1.03;
      const x = (p) => `${(((p - mn) / (mx - mn)) * 100).toFixed(2)}%`;
      barra = `<div class="eq-reg"><i class="eq-faixa" style="left:${fin(r.min52) ? x(r.min52) : '0'};right:calc(100% - ${fin(r.max52) ? x(r.max52) : '100%'})" title="Faixa de 52 semanas"></i><i class="eq-ate ${g.potencial >= 0 ? 'alta' : 'baixa'}" style="left:${x(lo)};right:calc(100% - ${x(hi)})"></i><i class="eq-hoje" style="left:${x(e.preco)}" title="Hoje ${brl(e.preco)}"></i><i class="eq-alvo" style="left:${x(g.alvo)}" title="Alvo ${brl(g.alvo)}"></i></div>
        <div class="eq-pe"><span>Hoje ${brl(e.preco)}</span><span>Faixa de 52 semanas</span><span>Alvo ${brl(g.alvo)}</span></div>`;
    }
    return `<div class="bl">
      <div class="bl-t">Equipe · ${livro}${MES_DO_GUIA ? ` de ${esc(MES_DO_GUIA.toLowerCase())}` : ''}</div>
      <div class="eq-l">${recChip(g.rec)}${fin(g.alvo) ? `<span class="eq-alvo-v">Alvo <b>${brl(g.alvo)}</b></span><span class="eq-pot ${cls(g.potencial)}">${pct(g.potencial, 1, true)}</span>` : '<span class="mudo">sem preço-alvo nesta edição</span>'}</div>
      ${barra}
      <div class="bl-nota">${g.alvoEm ? `Alvo de ${dataBr(g.alvoEm)}` : ''}${g.faixa ? ` · ${esc(g.faixa)}` : ''}</div>
    </div>`;
  }
  function blocoSistema(e) {
    const v = e?.v;
    if (!v) {
      const pj = e?.projLaFora;
      if (e?.tipo === 'bdr' && pj?.ntm?.pl) {
        return `<div class="bl"><div class="bl-t">Consenso lá fora</div><div class="sv-l"><b class="sv-num">${mult(pj.ntm.pl, 1)}</b><span class="mudo">P/L dos próximos 12 meses (até ${mesAno(`${pj.ntm.ate}-01`)}), ${pj.ntm.n} estimativas</span></div><div class="bl-nota">${esc(pj.fonte)}, ${dataBr(pj.em)}. O Sistema de valor mede as ações brasileiras.</div></div>`;
      }
      return `<div class="bl"><div class="bl-t">Sistema de valor</div><p class="mudo bl-p">Fora da régua do Sistema de valor.</p></div>`;
    }
    const anos = v.historia?.anos || [];
    const vals = [...anos.map((a) => a.v), v.atual].filter(fin);
    let barras = '';
    if (vals.length >= 2) {
      const mx = Math.max(...vals, fin(v.mediana) ? v.mediana : 0) * 1.12;
      const h = 46;
      const y = (x) => h - (x / mx) * h;
      const col = (rot, x, hoje) => `<div class="sv-c${hoje ? ' hoje' : ''}"><div class="sv-b"><i style="height:${fin(x) ? ((x / mx) * 100).toFixed(1) : 0}%"></i></div><span>${rot}</span><b>${fin(x) ? num(x, 1) : '—'}</b></div>`;
      barras = `<div class="sv-h" style="--h:${h}px">${anos.map((a) => col(String(a.ano), a.v, false)).join('')}${col('Hoje', v.atual, true)}${fin(v.mediana) ? `<i class="sv-med" style="top:${y(v.mediana).toFixed(1)}px" title="Mediana ${num(v.mediana, 1)}"><em>mediana ${num(v.mediana, 1)}</em></i>` : ''}</div>`;
    }
    const tri = v.trimestre;
    return `<div class="bl">
      <div class="bl-t">Sistema de valor <span class="bl-tm">leitura, não recomendação</span></div>
      <div class="sv-l">${chipV(v.veredito)}<span class="mudo">${esc(v.rotulo || '')}</span></div>
      ${barras}
      ${v.explicacao?.texto ? `<p class="bl-p">${esc(v.explicacao.texto)}</p>` : ''}
      ${tri && fin(tri.lucroVar) ? `<div class="bl-nota">${esc(tri.periodo)}: lucro ${pct(tri.lucroVar, 1, true)} e receita ${pct(tri.receitaVar, 1, true)} contra o mesmo trimestre do ano anterior.</div>` : ''}
    </div>`;
  }
  const IND_ACAO = [
    ['P/L', 'pl', (x) => mult(x, 1), 'pl'], ['P/VP', 'pvp', (x) => mult(x, 2), 'pvp'], ['EV/EBITDA', 'evEbitda', (x) => mult(x, 1), 'evEbitda'], ['Dividend yield', 'dy', (x) => pct(x, 1), 'dy'],
    ['ROE', 'roe', (x) => pct(x, 1), 'roe'], ['Margem líquida', 'mLiq', (x) => pct(x, 1), 'margemLiquida'], ['Dív. líq./EBITDA', 'dle', (x) => mult(x, 1), 'divLiqEbitda'], ['Payout', 'payout', (x) => pct(x, 0), null],
  ];
  const IND_FIN = [
    ['P/L', 'pl', (x) => mult(x, 1), 'pl'], ['P/VP', 'pvp', (x) => mult(x, 2), 'pvp'], ['Dividend yield', 'dy', (x) => pct(x, 1), 'dy'], ['ROE', 'roe', (x) => pct(x, 1), 'roe'],
    ['Margem líquida', 'mLiq', (x) => pct(x, 1), 'margemLiquida'], ['Alavancagem', 'alav', (x) => mult(x, 1), null], ['Payout', 'payout', (x) => pct(x, 0), null], ['CAGR lucro 5a', 'cagrL5', (x) => pct(x, 1), 'cagrLucro5'],
  ];
  function blocoIndicadores(e, { colunas = 2 } = {}) {
    const ind = e?.ind || {};
    const lista = e?.fin ? IND_FIN : IND_ACAO;
    const ps = e?.pctSetor || {};
    const cel = ([rot, k, f, kp]) => {
      const p = kp ? ps[kp] : null;
      return `<div class="ix"><span class="ix-r">${rot}</span><b class="ix-v">${f(ind[k])}</b>${fin(p) ? `<span class="ix-p" title="Percentil no setor: ${num(p, 0)} (100 é o melhor do setor)"><i style="width:${Math.max(3, Math.min(100, p))}%"></i></span>` : '<span class="ix-p vazio"></span>'}</div>`;
    };
    return `<div class="bl"><div class="bl-t">Indicadores <span class="bl-tm">barra: percentil no setor</span></div><div class="ix-g" style="--cols:${colunas}">${lista.map(cel).join('')}</div>
      <div class="bl-nota">${e?.base?.tipo === '12 meses' ? `Doze meses até ${dataBr(e.base.fim)}` : e?.base?.fim ? `Base ${esc(e.base.tipo || '')} ${dataBr(e.base.fim)}` : ''}${fin(e?.vm) ? ` · valor de mercado ${grande(e.vm)}` : ''}</div></div>`;
  }
  const FATORES = [['valor', 'Valor'], ['qualidade', 'Qualidade'], ['crescimento', 'Crescimento'], ['dividendos', 'Dividendos'], ['momento', 'Momento'], ['risco', 'Risco']];
  const COR_FATOR = ['#8b6cf6', '#5b7cff', '#3aa8ff', '#22b8a8', '#f0b04a', '#ff8a6b'];
  function blocoFatores(e) {
    const f = e?.fat;
    if (!f) return '';
    return `<div class="bl"><div class="bl-t">Prisma da ${e.tipo === 'bdr' ? 'companhia' : 'ação'} <span class="bl-tm">${e.fatEntre === 'bdrs' ? 'percentil entre os BDRs' : 'percentil no mercado'}</span></div>
      <div class="ft">${FATORES.map(([k, rot], i) => `<div class="ft-l"><span>${rot}</span><span class="ft-b"><i style="width:${fin(f[k]) ? Math.max(2, f[k]) : 0}%;background:${COR_FATOR[i]}"></i></span><b>${fin(f[k]) ? num(f[k], 0) : '—'}</b></div>`).join('')}</div></div>`;
  }
  function blocoRisco(e) {
    const r = e?.risco;
    if (!r) return '';
    const dist = fin(r.max52) && fin(e.preco) ? e.preco / r.max52 - 1 : null;
    const pos = fin(r.max52) && fin(r.min52) && fin(e.preco) && r.max52 > r.min52 ? (e.preco - r.min52) / (r.max52 - r.min52) : null;
    return `<div class="bl"><div class="bl-t">Preço e risco</div>
      ${fin(pos) ? `<div class="rk-faixa"><span>${brl(r.min52)}</span><span class="rk-b"><i style="left:${(Math.max(0, Math.min(1, pos)) * 100).toFixed(1)}%"></i></span><span>${brl(r.max52)}</span></div><div class="bl-nota" style="margin-top:4px">Faixa de 52 semanas · ${pct(dist, 1, true)} da máxima</div>` : ''}
      <div class="kv-g">
        <div><span>Volatilidade 1 ano</span><b>${pct(r.vol1a, 0)}</b></div>
        <div><span>Beta 1 ano</span><b>${num(r.beta1a, 2)}</b></div>
        <div><span>Média de 200 dias</span><b>${brl(r.mm200)}</b></div>
        <div><span>Liquidez média</span><b>${grande(e.liq)}</b></div>
      </div></div>`;
  }
  function blocoProventos(e) {
    const fut = (e?.provFut || []).slice().sort((a, b) => (a.pagamento < b.pagamento ? -1 : 1));
    const linhas = fut.slice(0, 4).map((p) => `<div class="pv-l"><span class="pv-tp">${NOME_PROVENTO(p.tipo)}</span><b>${brl(p.valor, 4)}</b><span class="mudo">com ${dataDM(p.dataCom)}</span><span>paga ${dataDM(p.pagamento)}</span></div>`).join('');
    return `<div class="bl"><div class="bl-t">Proventos <span class="bl-tm">DY 12 meses ${pct(e?.ind?.dy, 1)}</span></div>
      ${linhas || '<p class="mudo bl-p">Nenhum provento anunciado a pagar.</p>'}
      ${e?.proximoBalanco ? `<div class="bl-nota">Próximo resultado: ${esc(typeof e.proximoBalanco === 'string' ? dataBr(e.proximoBalanco) : e.proximoBalanco.data ? dataBr(e.proximoBalanco.data) : '')}</div>` : ''}</div>`;
  }
  function listaComunicados(e, n = 8) {
    const l = (e?.cvm || []).slice(0, n);
    if (!l.length) return '<p class="mudo bl-p">Sem comunicado recente.</p>';
    return `<div class="ls">${l.map((x) => `<a class="ls-l" href="${esc(x.link)}" target="_blank" rel="noopener noreferrer"><span class="ls-d">${dataDM(x.dt)}</span><span class="ls-c ${x.cat === 'Fato relevante' ? 'fr' : ''}">${esc(x.cat || '')}</span><span class="ls-t">${esc(x.assunto || '')}</span></a>`).join('')}</div>`;
  }
  function listaNoticias(e, n = 8) {
    const l = (e?.imprensa || []).slice().sort((a, b) => (a.em < b.em ? 1 : -1)).slice(0, n);
    if (!l.length) return '<p class="mudo bl-p">Sem notícia recente com o nome no título.</p>';
    return `<div class="ls">${l.map((x) => `<a class="ls-l" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer"><span class="ls-d">${dataDM(String(x.em).slice(0, 10))}</span><span class="ls-c">${esc(x.fonte || '')}</span><span class="ls-t">${esc(x.titulo || '')}</span></a>`).join('')}</div>`;
  }
  /** Receita e lucro dos últimos trimestres, em barras (as duas em reais, no mesmo eixo). */
  function resultadosHtml(e, n = 8) {
    const tri = (e?.tri || []).slice(-n);
    if (!tri.length) return '<p class="mudo bl-p">Sem trimestres publicados.</p>';
    const mx = Math.max(...tri.map((x) => Math.max(Math.abs(x.receita || 0), Math.abs(x.lucro || 0))), 1);
    const temNeg = tri.some((x) => x.lucro < 0);
    const H = 110; const zero = temNeg ? H * 0.78 : H;
    const esc1 = (v) => (Math.abs(v) / mx) * (temNeg ? H * 0.74 : H - 8);
    const trim = (iso) => { const m = Number(iso.slice(5, 7)); const d = Number(iso.slice(8, 10)); const mm = d <= 10 ? m - 1 || 12 : m; const a = d <= 10 && m === 1 ? Number(iso.slice(0, 4)) - 1 : Number(iso.slice(0, 4)); return `${Math.ceil(mm / 3)}T${String(a).slice(2)}`; };
    return `<div class="rs"><div class="rs-g" style="height:${H}px">${tri.map((x) => {
      const hr = esc1(x.receita || 0); const hl = esc1(x.lucro || 0);
      return `<div class="rs-c" title="${trim(x.fim)}: receita ${grande(x.receita)}, lucro ${grande(x.lucro)}, margem líquida ${pct(x.mLiq, 1)}"><i class="rs-r" style="height:${hr.toFixed(1)}px;bottom:${(H - zero).toFixed(1)}px"></i><i class="rs-lu ${x.lucro < 0 ? 'neg' : ''}" style="height:${hl.toFixed(1)}px;${x.lucro < 0 ? `top:${zero.toFixed(1)}px` : `bottom:${(H - zero).toFixed(1)}px`}"></i></div>`;
    }).join('')}</div><div class="rs-x">${tri.map((x) => `<span>${trim(x.fim)}</span>`).join('')}</div>
    <div class="rs-leg"><span><i class="rs-r"></i>Receita</span><span><i class="rs-lu"></i>Lucro</span><span class="mudo">Último: receita ${grande(tri.at(-1).receita)}, lucro ${grande(tri.at(-1).lucro)}, margem ${pct(tri.at(-1).mLiq, 1)}</span></div></div>`;
  }

  /* ------------------------------------------------------------------ grade de opções */
  function grade(o, venc, preco, { linhas = 13 } = {}) {
    if (!venc) return '<p class="mudo bl-p">Sem grade de opções que valha para este papel.</p>';
    const C = colunasDe(o);
    const todas = porStrike(o, venc);
    if (!todas.length) return '<p class="mudo bl-p">Sem séries neste vencimento.</p>';
    let iAtm = 0; let dm = Infinity;
    todas.forEach((r, i) => { const d = Math.abs(r.strike - preco); if (d < dm) { dm = d; iAtm = i; } });
    const meio = Math.floor(linhas / 2);
    const i0 = Math.max(0, Math.min(todas.length - linhas, iAtm - meio));
    const vis = todas.slice(i0, i0 + linhas);
    const mx = Math.max(1, ...vis.map((r) => Math.max(r.C, r.P)));
    const cel = (x, k, c = 2) => (x && fin(x[C[k]]) ? num(x[C[k]], c) : '<span class="mudo">—</span>');
    return `<table class="og"><thead><tr><th class="og-cl">Negócios</th><th class="og-cl">Último</th><th class="og-cl">Em aberto</th><th class="og-k">Strike</th><th class="og-pt">Em aberto</th><th class="og-pt">Último</th><th class="og-pt">Negócios</th></tr></thead><tbody>${vis.map((r) => {
      const atm = todas.indexOf(r) === iAtm;
      const itm = r.strike < preco;
      return `<tr class="${atm ? 'atm' : ''}"><td class="${itm ? 'itm' : ''}">${cel(r.c, 'negocios', 0)}</td><td class="${itm ? 'itm' : ''}">${cel(r.c, 'ultimo')}</td><td class="og-oi og-oc ${itm ? 'itm' : ''}"><i style="width:${((r.C / mx) * 100).toFixed(1)}%"></i><span>${r.C ? qtdCurta(r.C) : '<span class="mudo">—</span>'}</span></td><td class="og-k">${num(r.strike, 2)}</td><td class="og-oi og-op ${!itm ? 'itm' : ''}"><i style="width:${((r.P / mx) * 100).toFixed(1)}%"></i><span>${r.P ? qtdCurta(r.P) : '<span class="mudo">—</span>'}</span></td><td class="${!itm ? 'itm' : ''}">${cel(r.p, 'ultimo')}</td><td class="${!itm ? 'itm' : ''}">${cel(r.p, 'negocios', 0)}</td></tr>`;
    }).join('')}</tbody></table>`;
  }
  function resumoOpcoes(o) {
    const r = o?.resumo;
    if (!r) return '';
    const razao = r.C?.emAberto ? r.P.emAberto / r.C.emAberto : null;
    return `<div class="kv-g kv-4">
      <div><span>Em aberto, compra (call)</span><b>${qtdCurta(r.C?.emAberto)}</b><small>${num(r.C?.series, 0)} séries</small></div>
      <div><span>Em aberto, venda (put)</span><b>${qtdCurta(r.P?.emAberto)}</b><small>${num(r.P?.series, 0)} séries</small></div>
      <div><span>Venda / compra no em aberto</span><b>${num(razao, 2)}</b><small>puts para cada call</small></div>
      <div><span>Negócios no dia</span><b>${num((r.C?.negocios || 0) + (r.P?.negocios || 0), 0)}</b><small>volume ${grande((r.C?.volume || 0) + (r.P?.volume || 0))}</small></div>
    </div>`;
  }

  /* ------------------------------------------------------------------ aluguel */
  function linhaSvg(pontos, { h = 80, cor = '#7c97ff', area = true, fmt = (x) => num(x, 1) } = {}) {
    const v = pontos.filter((p) => fin(p[1]));
    if (v.length < 2) return '';
    const ys = v.map((p) => p[1]);
    const mn = Math.min(...ys); const mx = Math.max(...ys); const d = mx - mn || 1;
    const W = 1000; const B = 16; const T = 14;
    const X = (i) => (i / (v.length - 1)) * W; const Y = (y) => h - B - ((y - mn) / d) * (h - B - T);
    const pts = v.map((p, i) => `${X(i).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ');
    const ar = area ? `<polygon points="0,${h - B} ${pts} ${W},${h - B}" fill="${alfa(cor, 0.14)}"/>` : '';
    const yUlt = Y(v.at(-1)[1]);
    return `<div class="ln" style="height:${h}px"><svg viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" width="100%" height="${h}" aria-hidden="true">${ar}<polyline points="${pts}" fill="none" stroke="${cor}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>
      <span class="ln-x" style="left:0">${dataDM(v[0][0])}</span><span class="ln-x" style="right:0">${dataDM(v.at(-1)[0])}</span><span class="ln-v" style="top:${Math.max(0, yUlt - 18).toFixed(0)}px">${fmt(v.at(-1)[1])}</span></div>`;
  }
  function aluguelHtml(e, a) {
    if (!a) return '<p class="mudo bl-p">Sem dado de aluguel para este papel.</p>';
    const comFloat = fin(a.float?.qtd) && a.float.qtd > 0;
    const serie = (a.serie || []).map((x) => [x[0], comFloat ? x[1] / a.float.qtd : x[1] / 1e6]);
    const taxa = (a.serie || []).map((x) => [x[0], fin(x[2]) ? x[2] * 100 : null]);
    return `<div class="al">
      <div class="kv-g kv-4">
        <div><span>Alugadas</span><b>${qtdCurta(a.saldo)}</b><small>${grande(a.valor)}</small></div>
        <div><span>Do free float</span><b>${comFloat ? pct(a.pctFloat, 1) : '—'}</b><small>${comFloat ? `de ${qtdCurta(a.float.qtd)}` : 'sem free float declarado'}</small></div>
        <div><span>Taxa média do dia</span><b>${a.taxa ? taxaAa(a.taxa.media) : '—'}</b><small>${a.taxa ? `de ${num(a.taxa.min * 100, 2)}% a ${num(a.taxa.max * 100, 2)}%` : 'sem empréstimo novo'}</small></div>
        <div><span>Dias para cobrir</span><b>${num(a.diasParaCobrir, 1)}</b><small>saldo sobre o volume médio</small></div>
      </div>
      <div class="al-g">
        <div><div class="al-t">${comFloat ? 'Alugado, em % do free float' : 'Alugadas, em milhões'}</div>${linhaSvg(serie, { cor: CORES.acento, fmt: (x) => (comFloat ? pct(x, 2) : num(x, 1)) })}</div>
        <div><div class="al-t">Taxa média, % ao ano</div>${linhaSvg(taxa, { cor: '#c98500', area: false, fmt: (x) => `${num(x, 2)}%` })}</div>
      </div>
      <div class="bl-nota">B3, empréstimo de ativos, posição no fim do pregão de ${dataBr(a.d)}.</div>
    </div>`;
  }

  /* ------------------------------------------------------------------ lista de papéis */
  const LISTAS = {
    ibov: { rot: 'Ibovespa', papeis: () => (M.ibov || []).slice().sort((a, b) => b.peso - a.peso).map((x) => x.t).filter((t) => EMP[t]) },
    compra: { rot: 'Compras da equipe', papeis: () => LISTA.filter((e) => e.guia?.rec === 'compra' && e.tipo !== 'bdr').sort((a, b) => (b.guia.potencial ?? -9) - (a.guia.potencial ?? -9)).map((e) => e.t) },
    bdr: { rot: 'BDRs', papeis: () => LISTA.filter((e) => e.tipo === 'bdr').sort((a, b) => (b.liq || 0) - (a.liq || 0)).map((e) => e.t) },
    altas: { rot: 'Maiores variações', papeis: () => LISTA.filter((e) => fin(e.ret?.d1) && (e.liq || 0) > 2e7).sort((a, b) => Math.abs(b.ret.d1) - Math.abs(a.ret.d1)).slice(0, 60).map((e) => e.t) },
  };
  function linhaLista(t, { sel = false, extra = '' } = {}) {
    const e = EMP[t];
    return `<button type="button" class="wl-l${sel ? ' on' : ''}" data-t="${esc(t)}">${logo(t, 22)}<span class="wl-id"><b>${esc(t)}</b><small>${esc(nomeCurto(e))}</small></span>${spark(serieDoPacote(t, 23), 54, 22)}<span class="wl-p"><b>${num(e.preco, 2)}</b><small>${delta(e.ret?.d1, 2)}</small></span>${extra}</button>`;
  }

  /* ------------------------------------------------------------------ mercado */
  function fitaMercado() {
    const it = (rot, val, d) => `<span class="ft-i"><span class="ft-r">${rot}</span><b>${val}</b>${d}</span>`;
    return [
      it('Ibovespa', num(M.ibovNivel, 0), delta(M.ibovD1, 2)),
      it('DI jan/31', `${num(M.di31, 2)}%`, `<span class="${cls(-M.di31D)}">${bp(M.di31D)}</span>`),
      it('Dólar', brl(M.usd, 4), delta(M.usdD1, 2)),
      M.sp500 ? it('S&amp;P 500', num(M.sp500.valor, 0), delta(M.sp500.d1, 2)) : '',
    ].filter(Boolean).join('');
  }
  function carimbo() {
    const a = P.aoVivo;
    if (!a?.dia) return `Fechamento de ${dataBr(P.dataPreco)}`;
    return `${a.modo === 'fechamento' ? 'Fechamento' : 'Pregão'} de ${dataDM(a.dia)} · ${a.em || ''}`;
  }
  const ESCALA = [[-1, [224, 71, 79]], [-2 / 3, [176, 62, 74]], [-1 / 3, [127, 63, 75]], [0, [66, 71, 87]], [1 / 3, [30, 107, 85]], [2 / 3, [19, 143, 102]], [1, [18, 181, 126]]];
  function corVariacao(v, lim = 0.03) {
    if (!fin(v)) return 'rgb(66,71,87)';
    const x = Math.max(-1, Math.min(1, v / lim));
    for (let i = 0; i < ESCALA.length - 1; i++) {
      const [a, ca] = ESCALA[i]; const [b, cb] = ESCALA[i + 1];
      if (x >= a && x <= b) { const k = (x - a) / (b - a); return `rgb(${ca.map((c, j) => Math.round(c + (cb[j] - c) * k)).join(',')})`; }
    }
    return 'rgb(66,71,87)';
  }
  /** Retângulos quadrados o bastante (squarified, Bruls et al.), na ordem do maior para o menor. */
  function squarify(itens, x, y, w, h) {
    const out = [];
    const tot = itens.reduce((s, i) => s + i.valor, 0);
    if (!tot || w <= 0 || h <= 0) return out;
    const fila = itens.map((i) => ({ ...i, a: (i.valor / tot) * w * h })).sort((a, b) => b.a - a.a);
    let rx = x; let ry = y; let rw = w; let rh = h;
    const pior = (lin, lado) => { const s = lin.reduce((t, i) => t + i.a, 0); let mx = 0; let mn = Infinity; for (const i of lin) { mx = Math.max(mx, i.a); mn = Math.min(mn, i.a); } return Math.max((lado * lado * mx) / (s * s), (s * s) / (lado * lado * mn)); };
    let lin = [];
    const fixar = () => {
      const s = lin.reduce((t, i) => t + i.a, 0);
      if (rw >= rh) { const lw = s / rh; let yy = ry; for (const i of lin) { const hh = i.a / lw; out.push({ ...i, x: rx, y: yy, w: lw, h: hh }); yy += hh; } rx += lw; rw -= lw; } else { const lh = s / rw; let xx = rx; for (const i of lin) { const ww = i.a / lh; out.push({ ...i, x: xx, y: ry, w: ww, h: lh }); xx += ww; } ry += lh; rh -= lh; }
      lin = [];
    };
    for (const i of fila) {
      const lado = Math.min(rw, rh);
      if (!lin.length || pior([...lin, i], lado) <= pior(lin, lado)) lin.push(i); else { fixar(); lin.push(i); }
    }
    if (lin.length) fixar();
    return out;
  }
  /** Mapa do Ibovespa: setores pelo peso somado e, dentro de cada um, as empresas pelo peso. */
  function mapaIbov(el, { aoEscolher, lim = 0.03, papelSel } = {}) {
    const w = el.clientWidth; const h = el.clientHeight;
    const porSetor = new Map();
    for (const x of M.ibov || []) { if (!fin(x.peso)) continue; const s = x.s || 'Outros'; if (!porSetor.has(s)) porSetor.set(s, []); porSetor.get(s).push(x); }
    const setores = [...porSetor.entries()].map(([s, l]) => ({ id: s, valor: l.reduce((t, x) => t + x.peso, 0), l }));
    const caixas = squarify(setores, 0, 0, w, h);
    let html = '';
    for (const c of caixas) {
      const topo = c.h > 46 && c.w > 70 ? 15 : 0;
      html += `<div class="mp-s" style="left:${c.x.toFixed(1)}px;top:${c.y.toFixed(1)}px;width:${c.w.toFixed(1)}px;height:${c.h.toFixed(1)}px">${topo ? `<span class="mp-sn">${esc(c.id)}</span>` : ''}`;
      const filhos = squarify(c.l.map((x) => ({ ...x, valor: x.peso })), 1, topo + 1, c.w - 2, c.h - topo - 2);
      for (const f of filhos) {
        // O rótulo só entra se couber inteiro: ticker de 5 ou 6 letras a 10 px pede uns 40 px de largura.
        const larg = String(f.t).length;
        const tam = f.w >= Math.max(110, larg * 15) && f.h >= 64 ? 'g' : f.w >= larg * 9 + 8 && f.h >= 38 ? 'm' : f.w >= larg * 7 + 4 && f.h >= 22 ? 'p' : 'x';
        const sub = tam === 'g' || tam === 'm' || f.h >= 34;
        html += `<button type="button" class="mp-c mp-${tam}${f.t === papelSel ? ' on' : ''}" data-t="${esc(f.t)}" style="left:${f.x.toFixed(1)}px;top:${f.y.toFixed(1)}px;width:${Math.max(0, f.w - 1).toFixed(1)}px;height:${Math.max(0, f.h - 1).toFixed(1)}px;background:${corVariacao(f.d1, lim)}" title="${esc(f.n)} ${pct(f.d1, 2, true)} no dia · peso ${num(f.peso, 2)}%">${tam !== 'x' ? `<b>${esc(f.t)}</b>${sub ? `<small>${pct(f.d1, 1, true)}</small>` : ''}` : ''}</button>`;
      }
      html += '</div>';
    }
    el.innerHTML = html;
    el.onclick = (ev) => { const b = ev.target.closest('[data-t]'); if (b) (aoEscolher || escolher)(b.dataset.t); };
  }
  function legendaMapa(lim = 0.03) {
    return `<span class="mp-leg"><span>${pct(-lim, 0)}</span>${[-1, -2 / 3, -1 / 3, 0, 1 / 3, 2 / 3, 1].map((k) => `<i style="background:${corVariacao(k * lim, lim)}"></i>`).join('')}<span>+${pct(lim, 0)}</span></span>`;
  }
  /** Curva de juros (ETTJ da ANBIMA no pacote): pré, IPCA+ e implícita até 10 anos. */
  function curvaSvg({ w = 520, h = 210, semData = false } = {}) {
    const v = (M.curva?.vertices || []).filter((x) => x.anos <= 10);
    if (v.length < 3) return '<p class="mudo bl-p">Sem curva no pacote.</p>';
    const series = [['pre', 'Prefixado', '#5f80f0'], ['ipca', 'IPCA+ (real)', '#c98500'], ['implicita', 'Inflação implícita', '#199e70']];
    const todos = v.flatMap((x) => series.map(([k]) => x[k])).filter(fin);
    const mn = Math.floor(Math.min(...todos) - 0.5); const mx = Math.ceil(Math.max(...todos) + 0.5);
    const L = 34; const R = 64; const T = 10; const B = 22;
    const X = (a) => L + (a / 10) * (w - L - R); const Y = (y) => T + (1 - (y - mn) / (mx - mn)) * (h - T - B);
    let g = '';
    for (let y = mn; y <= mx; y += mx - mn > 8 ? 2 : 1) g += `<line x1="${L}" x2="${w - R}" y1="${Y(y).toFixed(1)}" y2="${Y(y).toFixed(1)}" class="cv-g"/><text x="${L - 6}" y="${(Y(y) + 3.5).toFixed(1)}" text-anchor="end" class="cv-e">${y}%</text>`;
    for (const a of [1, 2, 3, 5, 10]) g += `<text x="${X(a).toFixed(1)}" y="${h - 6}" text-anchor="middle" class="cv-e">${a}a</text>`;
    let ls = '';
    for (const [k, rot, cor] of series) {
      const pts = v.filter((x) => fin(x[k])).map((x) => `${X(x.anos).toFixed(1)},${Y(x[k]).toFixed(1)}`).join(' ');
      const u = [...v].reverse().find((x) => fin(x[k]));
      ls += `<polyline points="${pts}" fill="none" stroke="${cor}" stroke-width="2" stroke-linejoin="round"/>`;
      if (u) ls += `<circle cx="${X(u.anos).toFixed(1)}" cy="${Y(u[k]).toFixed(1)}" r="3" fill="${cor}"/><text x="${(X(u.anos) + 7).toFixed(1)}" y="${(Y(u[k]) + 3.5).toFixed(1)}" class="cv-v" fill="${cor}">${num(u[k], 2)}%</text>`;
    }
    return `<svg class="cv" viewBox="0 0 ${w} ${h}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet">${g}${ls}</svg>
      <div class="cv-leg">${series.map(([, rot, cor]) => `<span><i style="background:${cor}"></i>${rot}</span>`).join('')}${semData ? '' : `<span class="mudo">ANBIMA, ${dataBr(M.curva?.data)}</span>`}</div>`;
  }
  function barrasSetores(campo = 'd1') {
    const s = (M.setores || []).filter((x) => fin(x[campo])).sort((a, b) => b[campo] - a[campo]);
    const mx = Math.max(...s.map((x) => Math.abs(x[campo])), 0.0001);
    return `<div class="sb">${s.map((x) => `<div class="sb-l"><span class="sb-n" title="${esc(x.setor)}">${esc(x.setor)}</span><span class="sb-b"><i class="${x[campo] >= 0 ? 'pos' : 'neg'}" style="width:${((Math.abs(x[campo]) / mx) * 50).toFixed(1)}%"></i></span><b class="${cls(x[campo])}">${pct(x[campo], 1, true)}</b></div>`).join('')}</div>`;
  }

  /*
   * Preço do dia no navegador, com as regras do site (atualizarAoVivo no research/app.js): de 5 em 5 minutos no
   * pregão, /api/cotacao-b3 (cache de 4 minutos na Vercel) devolve o último negócio dos papéis à vista. Troca o
   * preço e a variação do dia no pacote e grava a vela viva do gráfico. Trava de feriado e de dado estranho: o
   * fechamento anterior da B3 (preço / (1 + variação)) tem de bater em 1% com o nosso antes de qualquer troca.
   */
  const SP_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' });
  const agoraSp = () => { const p = Object.fromEntries(SP_FMT.formatToParts(new Date()).map((x) => [x.type, x.value])); return { dia: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute), util: !['Sat', 'Sun'].includes(p.weekday) }; };
  const vivoHoje = () => P.aoVivo?.dia === agoraSp().dia;
  const noPregao = () => {
    const a = agoraSp();
    if (!a.util || a.min < 10 * 60 + 5 || a.min > 18 * 60 + 30) return false;
    return !(vivoHoje() && P.aoVivo.modo === 'fechamento');
  };
  let rotuloPreco = !P.aoVivo ? `Fechamento de ${dataBr(P.dataPreco)}`
    : P.aoVivo.modo === 'fechamento' ? `Fechamento de ${dataBr(P.aoVivo.dia)}`
      : `Cotação de ${dataBr(P.aoVivo.dia)} às ${String(P.aoVivo.em || '').replace(':', 'h')}, com atraso de 15 min`;
  const VIVO_A_CADA = 5 * 60 * 1000;
  const vivoEm = new Map();
  const REF = new Map();
  const refDe = (k) => {
    if (!REF.has(k)) {
      if (k === 'DI1F31') {
        // A taxa do pregão anterior: o último ponto da série do DI antes de hoje.
        const ant = [...(M.diSerie || [])].reverse().find((x) => x.data < agoraSp().dia && fin(x.f31));
        REF.set(k, ant ? ant.f31 : null);
        return REF.get(k);
      }
      const [p, d] = k === 'IBOV' ? [M.ibovNivel, M.ibovD1] : [EMP[k]?.preco, EMP[k]?.ret?.d1];
      REF.set(k, !fin(p) ? null : vivoHoje() ? (fin(d) ? p / (1 + d) : null) : p);
    }
    return REF.get(k);
  };
  let vivoPedindo = false;
  async function atualizarAoVivo(lista, soNovos) {
    if (vivoPedindo || document.hidden || !noPregao()) return false;
    const agora = Date.now();
    const marcados = [...new Set([...lista(), 'IBOV', 'DI1F31'])].filter((k) => k === 'IBOV' || k === 'DI1F31' || EMP[k]);
    const pedir = marcados.filter((k) => (soNovos ? !vivoEm.has(k) : agora - (vivoEm.get(k) || 0) >= VIVO_A_CADA - 15000)).sort().slice(0, 80);
    if (!pedir.length) return false;
    pedir.forEach((k) => refDe(k));
    vivoPedindo = true;
    let mudou = false;
    try {
      const r = await fetch(`/api/cotacao-b3?site=1&tickers=${pedir.join(',')}`);
      if (!r.ok) return false;
      const { cotacoes = {} } = await r.json();
      let quando = null;
      for (const k of pedir) {
        vivoEm.set(k, agora);
        const q = cotacoes[k]?.data;
        const preco = Number(q?.regularMarketPrice);
        const d = Number(q?.regularMarketChangePercent) / 100;
        const ref = REF.get(k);
        if (!fin(preco) || preco <= 0 || !fin(d) || !fin(ref) || Math.abs(preco / (1 + d) / ref - 1) > 0.01) continue;
        if (k === 'DI1F31') { M.di31 = preco; M.di31D = preco - ref; mudou = true; continue; }
        if (k === 'IBOV') { M.ibovNivel = preco; M.ibovD1 = d; } else {
          EMP[k].preco = preco; (EMP[k].ret ||= {}).d1 = d;
          const pos = (x) => { const y = Number(x); return x != null && fin(y) && y > 0 ? y : null; };
          EMP[k].velaViva = { d: agoraSp().dia, o: pos(q.regularMarketOpen), h: pos(q.regularMarketDayHigh), l: pos(q.regularMarketDayLow), c: preco, ant: preco / (1 + d) };
        }
        mudou = true;
        quando = String(q.regularMarketTime || '').slice(11, 16) || quando;
      }
      if (quando) rotuloPreco = `Cotação de ${dataBr(agoraSp().dia)} às ${quando.replace(':', 'h')}, com atraso de 15 min`;
    } catch { return false; } finally { vivoPedindo = false; }
    return mudou;
  }
  let pacoteEm = Date.now();
  async function atualizarPacote() {
    const a = agoraSp();
    if (document.hidden || !a.util || a.min < 10 * 60 || a.min > 18 * 60 + 45 || Date.now() - pacoteEm < 14 * 60 * 1000) return false;
    pacoteEm = Date.now();
    try {
      const r = await fetch('/research/dados.js', { cache: 'no-store' });
      if (!r.ok) return false;
      const falso = {};
      new Function('window', await r.text())(falso);
      const N = falso.PRISMA;
      if (!N?.empresas || !N.mercado || String(N.geradoEm || '') <= String(P.geradoEm || '')) return false;
      for (const k of ['usd', 'usdD1', 'sp500', 'selic', 'curva', 'di', 'diSerie', 'amplitude', 'ibov', 'setores']) if (N.mercado[k] !== undefined) M[k] = N.mercado[k];
      const vivoRecente = (k) => vivoEm.has(k) && Date.now() - vivoEm.get(k) < 10 * 60 * 1000;
      if (!vivoRecente('IBOV')) { M.ibovNivel = N.mercado.ibovNivel; M.ibovD1 = N.mercado.ibovD1; }
      if (!vivoRecente('DI1F31')) { M.di31 = N.mercado.di31; M.di31D = N.mercado.di31D; }
      for (const [t, x] of Object.entries(N.empresas)) {
        const e = EMP[t];
        if (!e || vivoRecente(t)) continue;
        e.preco = x.preco; e.ret = x.ret; e.vela = x.vela;
      }
      P.aoVivo = N.aoVivo; P.dataPreco = N.dataPreco; P.geradoEm = N.geradoEm;
      if (!vivoEm.size) {
        rotuloPreco = !P.aoVivo ? `Fechamento de ${dataBr(P.dataPreco)}` : P.aoVivo.modo === 'fechamento' ? `Fechamento de ${dataBr(P.aoVivo.dia)}` : `Cotação de ${dataBr(P.aoVivo.dia)} às ${String(P.aoVivo.em || '').replace(':', 'h')}, com atraso de 15 min`;
      }
      return true;
    } catch { return false; }
  }
  /** Liga o preço ao vivo: `lista()` diz os papéis à vista; `aoMudar()` repinta. Devolve a função que pede os novos. */
  function iniciarAoVivo(lista, aoMudar) {
    const passo = async (soNovos) => {
      const pacote = soNovos ? false : await atualizarPacote();
      const vivo = await atualizarAoVivo(lista, soNovos);
      if (!pacote && !vivo) return;
      const c = document.querySelector('#carimbo span');
      if (c) c.textContent = rotuloPreco;
      const f = document.querySelector('.pro-topo .fita');
      if (f) f.innerHTML = fitaMercado();
      aoMudar();
    };
    setInterval(() => passo(false), 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) passo(false); });
    passo(false);
    return () => passo(true);
  }

  /* ------------------------------------------------------------------ busca e casca */
  function buscar(q, n = 8) {
    const z = norm(q).trim();
    if (!z) return [];
    const out = [];
    for (const b of P.busca || []) {
      const t = norm(b.t); const nn = norm(b.n);
      const r = t === z ? 0 : t.startsWith(z) ? 1 : nn.startsWith(z) ? 2 : t.includes(z) ? 3 : nn.includes(z) ? 4 : -1;
      if (r >= 0 && EMP[b.t]) out.push([r, b]);
    }
    return out.sort((a, b) => a[0] - b[0] || (EMP[b[1].t].liq || 0) - (EMP[a[1].t].liq || 0)).slice(0, n).map((x) => x[1]);
  }
  /** Barra de cima (marca, busca, mercado, modo) e o rodapé (de quando é cada dado e o aviso do TradingView). */
  function casca({ rodape = '', dicaBusca = 'Buscar papel ou empresa' } = {}) {
    const topo = document.querySelector('.pro-topo');
    topo.innerHTML = `
      <a class="marca" href="/research/" title="Prisma by The Link Research"><img src="/research/marca/the-link-research_simbolo_negativo.svg" alt=""><span class="marca-n">Prisma</span><span class="selo-pro">Pro</span></a>
      <label class="busca"><svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><input id="busca" type="text" autocomplete="off" spellcheck="false" placeholder="${esc(dicaBusca)}"><kbd>/</kbd><div class="busca-res" id="busca-res" hidden></div></label>
      <div class="fita">${fitaMercado()}</div>
      <div class="topo-dir"><div class="modo" role="group" aria-label="Modo de visualização"><a href="/research/" title="Voltar ao site">Clássico</a><span class="on">Pro</span></div><span class="carimbo" id="carimbo"><i></i><span>${esc(rotuloPreco)}</span></span></div>`;
    const pe = document.querySelector('.pro-pe');
    if (pe) pe.innerHTML = `<span class="pe-fontes">${rodape}</span><span class="pe-tv">Gráfico <a href="https://www.tradingview.com/" target="_blank" rel="noopener">TradingView Lightweight Charts™</a></span>`;
    const inp = $('#busca'); const res = $('#busca-res');
    let sel = 0; let itens = [];
    const pintar = () => {
      if (!itens.length) { res.hidden = true; return; }
      res.hidden = false;
      res.innerHTML = itens.map((b, i) => { const e = EMP[b.t]; return `<button type="button" class="br-l${i === sel ? ' on' : ''}" data-t="${esc(b.t)}">${logo(b.t, 22)}<span class="br-id"><b>${esc(b.t)}</b><small>${esc(b.n)}${b.s ? ` · ${esc(b.s)}` : ''}</small></span><span class="br-p"><b>${num(e.preco, 2)}</b><small>${delta(e.ret?.d1, 2)}</small></span>${e.guia?.rec ? recChip(e.guia.rec) : '<span></span>'}</button>`; }).join('');
    };
    const ir = (t) => { inp.value = ''; itens = []; pintar(); inp.blur(); escolher(t); };
    inp.addEventListener('input', () => { itens = buscar(inp.value); sel = 0; pintar(); });
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown') { sel = Math.min(itens.length - 1, sel + 1); pintar(); ev.preventDefault(); }
      else if (ev.key === 'ArrowUp') { sel = Math.max(0, sel - 1); pintar(); ev.preventDefault(); }
      else if (ev.key === 'Enter' && itens[sel]) ir(itens[sel].t);
      else if (ev.key === 'Escape') { inp.value = ''; itens = []; pintar(); inp.blur(); }
    });
    inp.addEventListener('blur', () => setTimeout(() => { res.hidden = true; }, 150));
    res.addEventListener('mousedown', (ev) => { const b = ev.target.closest('[data-t]'); if (b) { ev.preventDefault(); ir(b.dataset.t); } });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === '/' && !(ev.target instanceof Element && ev.target.closest('input, textarea'))) { ev.preventDefault(); inp.focus(); }
    });
  }

  raiz.PP = {
    P, M, EMP, LISTA, fin, nf, num, brl, pct, bp, mult, grande, qtdGrande, qtdCurta, dataBr, dataDM, mesAno, cls, delta, deltaS, esc, taxaAa, norm,
    VER, REC, recChip, chipV, MES_DO_GUIA, $, $$, ultimoFin, logo, nomeCurto, tipoPapel, spark, serieDoPacote,
    ao, emitir, escolher, papelInicial, get papel() { return papelAtual; },
    baixarJson, diarioDe, eventosDe, derivadosDe, opcoesValem, vencPrincipal, porStrike, emAbertoDoVenc, colunasDe, MARCAS, NOME_PROVENTO,
    CORES, alfa, MEDIAS, FAIXAS, Grafico, sma, ema, agregar,
    cabecalhoPapel, blocoEquipe, blocoSistema, blocoIndicadores, blocoFatores, blocoRisco, blocoProventos, listaComunicados, listaNoticias, resultadosHtml,
    grade, resumoOpcoes, aluguelHtml, linhaSvg, LISTAS, linhaLista,
    fitaMercado, carimbo, corVariacao, squarify, mapaIbov, legendaMapa, curvaSvg, barrasSetores, buscar, casca,
    comVelaDoDia, prontoGA, iniciarAoVivo, get rotuloPreco() { return rotuloPreco; },
  };
})(window);
