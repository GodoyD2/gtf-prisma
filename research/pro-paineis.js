/*
 * Prisma Pro · os painéis que a pessoa pode pôr no layout do Terminal (research/pro-layout.js), além dos quatro do
 * Terminal (listas, gráfico, doca e raio-x). Vieram dos conceitos Mesa e Sala (prototipo/modo-pro/), que o dono viu
 * em 23/11/2026; o pedido de 24/11/2026 foi "trocar features que ele não queira por outras". Os mesmos dados do
 * pacote do site (window.PRISMA); nada é escrito à mão. Cada painel é criado na primeira vez que entra no layout e
 * se repinta no evento `vivo` (preço ao vivo e releitura do pacote) e na troca de papel.
 */
(function (raiz) {
  'use strict';
  const PP = raiz.PP;
  if (!PP) return;
  const { $, $$, EMP, M, P, LISTA, fin, num, pct, bp, brl, esc, dataBr, dataDM, delta, cls } = PP;

  const casca = (id, titulo, sub = '', dir = '') => {
    const el = document.createElement('section');
    el.className = `pn pn-x pn-${id}`;
    el.id = `p-${id}`;
    el.dataset.painel = id;
    el.innerHTML = `<div class="pn-cab"><span class="pn-t">${titulo}</span><span class="pn-sub">${sub}</span><div class="pn-dir">${dir}</div></div><div class="pn-corpo"></div>`;
    return el;
  };
  // A data de cada número fica no próprio painel (regra do Pro). Mapa, setores e altas e baixas vêm do pacote do site
  // (refeito de 30 em 30 minutos e relido de 15 em 15); o nível do Ibovespa vem do preço ao vivo, quando houver.
  const quandoPacote = () => (P.aoVivo && P.aoVivo.modo !== 'fechamento'
    ? `${dataDM(P.aoVivo.dia)} às ${String(P.aoVivo.em || '').replace(':', 'h')}`
    : `fechamento de ${dataDM(P.aoVivo?.dia || P.dataPreco)}`);
  const quandoVivo = () => {
    const m = /Cotação de (\d{2})\/(\d{2})\/\d{4} às (\d{1,2}h\d{2})/.exec(PP.rotuloPreco || '');
    return m ? `${m[1]}/${m[2]} às ${m[3]}` : quandoPacote();
  };
  const subtitulo = (el, txt) => { const x = el.querySelector('.pn-sub'); if (x) x.textContent = txt; };
  const corpoDe = (el) => el.querySelector('.pn-corpo');
  const L = () => raiz.LightweightCharts;
  const opcoesGrafico = (extra = {}) => {
    const W = L();
    return {
      autoSize: true,
      layout: { background: { type: W.ColorType.Solid, color: '#0b0d13' }, textColor: '#8e95ab', fontSize: 10.5, fontFamily: 'Inter, system-ui, sans-serif', attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: 'rgba(196,206,255,0.045)' } },
      rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, rightOffset: 2 },
      crosshair: { vertLine: { color: 'rgba(196,206,255,0.3)', labelBackgroundColor: '#1b2030', style: 2 }, horzLine: { color: 'rgba(196,206,255,0.3)', labelBackgroundColor: '#1b2030', style: 2 } },
      localization: { locale: 'pt-BR', dateFormat: 'dd/MM/yyyy' },
      ...extra,
    };
  };
  const PAINEIS = [];
  const def = (x) => PAINEIS.push(x);

  /* ---------------------------------------------------------------- Ibovespa */
  def({
    id: 'ibov', nome: 'Ibovespa', desc: 'O índice em gráfico, com a máxima histórica, o ano, os 12 meses e a amplitude do dia.', minW: 320, minH: 210,
    criar() {
      const el = casca('ibov', 'Ibovespa', '', '<div class="seg" data-ib-f></div>');
      const c = corpoDe(el);
      c.classList.add('ibx');
      c.innerHTML = '<div class="ibx-k"></div><div class="ibx-g"><div class="ibx-area"></div></div>';
      const chart = L().createChart(c.querySelector('.ibx-area'), opcoesGrafico({ localization: { locale: 'pt-BR', dateFormat: 'dd/MM/yyyy', priceFormatter: (p) => num(p, 0) } }));
      const s = chart.addSeries(L().AreaSeries, { lineColor: '#7c97ff', lineWidth: 2, topColor: 'rgba(124,151,255,0.2)', bottomColor: 'rgba(124,151,255,0)', priceLineColor: '#7c97ff' });
      let linhaMax = null;
      let fx = '6M';
      const FX = [['3M', 3], ['6M', 6], ['1A', 12], ['Tudo', 0]];
      const serie = () => (M.ibovSerie || []).filter((x) => fin(x[1]));
      const janela = () => {
        const ser = serie(); if (!ser.length) return;
        el.querySelector('[data-ib-f]').innerHTML = FX.map(([k]) => `<button type="button" data-f="${k}" class="${k === fx ? 'on' : ''}">${k}</button>`).join('');
        const meses = FX.find((x) => x[0] === fx)[1];
        if (!meses) { chart.timeScale().fitContent(); return; }
        const d = new Date(`${ser.at(-1)[0]}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - meses);
        const i0 = Math.max(0, ser.findIndex((x) => x[0] >= d.toISOString().slice(0, 10)));
        chart.timeScale().setVisibleLogicalRange({ from: i0, to: ser.length + 1 });
      };
      const pintar = () => {
        const ser = serie(); if (!ser.length) { c.querySelector('.ibx-k').innerHTML = '<p class="mudo">Sem a série do Ibovespa no pacote.</p>'; return; }
        subtitulo(el, quandoVivo());
        const ult = ser.at(-1);
        const valorEm = (iso) => { let v = null; for (const [d, x] of ser) { if (d <= iso) v = x; else break; } return v; };
        const anoAnt = valorEm(`${Number(ult[0].slice(0, 4)) - 1}-12-31`);
        const umAno = (() => { const d = new Date(`${ult[0]}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - 1); return valorEm(d.toISOString().slice(0, 10)); })();
        const max = M.ibovMaxima; const a = M.amplitude; const nivel = fin(M.ibovNivel) ? M.ibovNivel : ult[1];
        c.querySelector('.ibx-k').innerHTML = `
          <div><div class="ibx-n">${num(nivel, 0)}</div><div class="ibx-d">${delta(M.ibovD1, 2)} <span class="mudo">no dia</span></div></div>
          <div class="ibx-l"><span>No ano</span><b class="${cls(anoAnt ? ult[1] / anoAnt - 1 : null)}">${anoAnt ? pct(ult[1] / anoAnt - 1, 1, true) : '—'}</b></div>
          <div class="ibx-l"><span>12 meses</span><b class="${cls(umAno ? ult[1] / umAno - 1 : null)}">${umAno ? pct(ult[1] / umAno - 1, 1, true) : '—'}</b></div>
          ${max ? `<div class="ibx-l"><span>Da máxima<small>de ${dataDM(max.data)}/${max.data.slice(2, 4)}</small></span><b class="${cls(nivel / max.valor - 1)}">${pct(nivel / max.valor - 1, 1, true)}</b></div>` : ''}
          ${a?.papeis ? `<div class="ibx-amp"><div class="ibx-l"><span><b class="alta">${a.altas}</b> altas</span><span><b class="baixa">${a.baixas}</b> baixas</span></div><div class="ibx-b"><i style="flex:${a.altas};background:var(--up)"></i><i style="flex:${a.estaveis};background:var(--tx4)"></i><i style="flex:${a.baixas};background:var(--dn)"></i></div></div>` : ''}`;
        s.setData(ser.map(([d, v]) => ({ time: d, value: v })));
        if (linhaMax) s.removePriceLine(linhaMax);
        linhaMax = max ? s.createPriceLine({ price: max.valor, color: '#c98500', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: `Máxima ${dataDM(max.data)}`, axisLabelColor: '#c98500', axisLabelTextColor: '#0b0d12' }) : null;
        janela();
      };
      el.querySelector('[data-ib-f]').parentElement.addEventListener('click', (ev) => { const b = ev.target.closest('[data-f]'); if (b) { fx = b.dataset.f; janela(); } });
      pintar(); requestAnimationFrame(janela);
      PP.ao('vivo', pintar);
      return el;
    },
  });

  /* ---------------------------------------------------------------- mapa do Ibovespa */
  def({
    id: 'mapa', nome: 'Mapa do Ibovespa', desc: 'As empresas do índice pelo peso, na cor da variação do dia. Clique numa para abrir.', minW: 320, minH: 220,
    criar() {
      const el = casca('mapa', 'Mapa do Ibovespa', '', PP.legendaMapa(0.03));
      const c = corpoDe(el);
      c.classList.add('mpx');
      c.innerHTML = '<div class="mp"></div>';
      const mp = c.firstChild;
      const desenhar = () => { subtitulo(el, quandoPacote()); if (mp.clientWidth > 40 && mp.clientHeight > 40) PP.mapaIbov(mp, { papelSel: PP.papel }); };
      new ResizeObserver(() => requestAnimationFrame(desenhar)).observe(mp);
      PP.ao('papel', (t) => $$('.mp-c', mp).forEach((x) => x.classList.toggle('on', x.dataset.t === t)));
      PP.ao('vivo', desenhar);
      return el;
    },
  });

  /* ---------------------------------------------------------------- curva de juros */
  def({
    id: 'curva', nome: 'Curva de juros', desc: 'Prefixado, IPCA+ e inflação implícita da ANBIMA, até 10 anos.', minW: 300, minH: 200,
    criar() {
      const el = casca('curva', 'Curva de juros', `ANBIMA, ${dataBr(M.curva?.data)}`);
      const c = corpoDe(el);
      c.classList.add('cvx');
      const desenhar = () => { const w = c.clientWidth - 16; const h = c.clientHeight - 38; if (w > 120 && h > 80) c.innerHTML = PP.curvaSvg({ w, h, semData: true }); };
      new ResizeObserver(() => requestAnimationFrame(desenhar)).observe(c);
      PP.ao('vivo', () => { el.querySelector('.pn-sub').textContent = `ANBIMA, ${dataBr(M.curva?.data)}`; desenhar(); });
      return el;
    },
  });

  /* ---------------------------------------------------------------- DI futuro e cenário */
  def({
    id: 'di', nome: 'DI futuro', desc: 'O DI de janeiro de 2031 no dia, a curva por vencimento da B3 e o cenário de juros do Sistema de valor.', minW: 280, minH: 230,
    criar() {
      const el = casca('di', 'DI futuro', '');
      const c = corpoDe(el);
      c.classList.add('dix');
      const pintar = () => {
        const di = M.di || {}; const venc = Object.keys(di).sort();
        const dis = (M.diSerie || []).filter((x) => fin(x.f31));
        const ce = M.cenario;
        subtitulo(el, `por vencimento: B3, ${dataBr(ce?.diData)}`);
        c.innerHTML = `
          <div class="dix-top"><div><div class="mudo dix-r">DI janeiro de 2031</div><div class="dix-n">${num(M.di31, 2)}%</div><div class="dix-d"><span class="${cls(-M.di31D)}">${bp(M.di31D)}</span> <span class="mudo">no dia</span></div></div>
            <div class="dix-sp">${PP.spark(dis.map((x) => x.f31), 120, 38, cls(-((dis.at(-1)?.f31 ?? 0) - (dis[0]?.f31 ?? 0))))}<div class="mudo">desde ${dataDM(dis[0]?.data)}</div></div></div>
          <div class="dix-tab">${venc.map((k) => `<div><span>jan/${k.slice(-2)}</span><b>${num(di[k], 2)}%</b></div>`).join('')}</div>
          ${ce ? `<div class="dix-cen"><div class="dix-cen-t">Cenário de juros do Sistema de valor <b>${esc(ce.atual)}</b></div><p>A: DI jan/31 até <b>${num(M.gatilhoA, 2)}%</b> (faltam <b>${num(ce.paraA, 2)} pp</b>). C: DI acima de <b>${num(ce.di + ce.paraCJuros, 0)}%</b> e dólar acima de <b>${brl(ce.usd + ce.paraCDolar, 2)}</b>.</p></div>` : ''}`;
      };
      pintar();
      PP.ao('vivo', pintar);
      return el;
    },
  });

  /* ---------------------------------------------------------------- setores */
  def({
    id: 'setores', nome: 'Setores', desc: 'A variação de cada setor da bolsa, pelo valor de mercado: dia, mês ou 12 meses.', minW: 280, minH: 220,
    criar() {
      const el = casca('setores', 'Setores', '', '<div class="seg" data-set-f></div>');
      const c = corpoDe(el);
      c.classList.add('stx');
      let campo = 'd1';
      const pintar = () => {
        subtitulo(el, quandoPacote());
        el.querySelector('[data-set-f]').innerHTML = [['d1', 'Dia'], ['m1', 'Mês'], ['a1', '12m']].map(([k, r]) => `<button type="button" data-c="${k}" class="${k === campo ? 'on' : ''}">${r}</button>`).join('');
        c.innerHTML = PP.barrasSetores(campo);
      };
      el.querySelector('[data-set-f]').addEventListener('click', (ev) => { const b = ev.target.closest('[data-c]'); if (b) { campo = b.dataset.c; pintar(); } });
      pintar();
      PP.ao('vivo', pintar);
      return el;
    },
  });

  /* ---------------------------------------------------------------- altas e baixas */
  def({
    id: 'movers', nome: 'Altas e baixas', desc: 'As maiores altas e baixas do Ibovespa no dia. Clique num papel para abrir.', minW: 280, minH: 220,
    criar() {
      const el = casca('movers', 'Altas e baixas');
      const c = corpoDe(el);
      c.classList.add('mvx');
      const pintar = () => {
        subtitulo(el, `no Ibovespa, ${quandoPacote()}`);
        const comp = (M.ibov || []).filter((x) => fin(x.d1));
        const n = 8;
        const linha = (x) => `<button type="button" class="mvx-l" data-t="${esc(x.t)}">${PP.logo(x.t, 18)}<b>${esc(x.t)}</b><span class="${cls(x.d1)}">${pct(x.d1, 2, true)}</span></button>`;
        c.innerHTML = `<div class="mvx-g"><div><h6>Altas</h6>${comp.slice().sort((a, b) => b.d1 - a.d1).slice(0, n).map(linha).join('')}</div><div><h6>Baixas</h6>${comp.slice().sort((a, b) => a.d1 - b.d1).slice(0, n).map(linha).join('')}</div></div>`;
      };
      c.addEventListener('click', (ev) => { const b = ev.target.closest('[data-t]'); if (b) PP.escolher(b.dataset.t); });
      pintar();
      PP.ao('vivo', pintar);
      return el;
    },
  });

  /* ---------------------------------------------------------------- Sistema de valor (a bolsa inteira) */
  def({
    id: 'valor', nome: 'Sistema de valor', desc: 'Quantas ações estão em cada leitura do Sistema, e as mais abaixo da própria história. Leitura, não recomendação.', minW: 300, minH: 230,
    criar() {
      const el = casca('valor', 'Sistema de valor', `leitura de ${dataDM(M.resumoValor?.cenario?.diData || P.dataPreco)}, não recomendação`);
      const c = corpoDe(el);
      c.classList.add('vlx');
      const ord = [['compra', 'var(--v-compra)'], ['cenarioA', 'var(--v-a)'], ['armadilha', 'var(--amb)'], ['semDesconto', 'var(--v-sem)']];
      const regua = { pl: 'P/L', pvp: 'P/VP', evEbitda: 'EV/EBITDA' };
      const razao = (e) => (fin(e.v?.atual) && fin(e.v?.mediana) && e.v.mediana > 0 ? e.v.atual / e.v.mediana - 1 : null);
      const pintar = () => {
        const rv = M.resumoValor || {};
        const conf = LISTA.filter((e) => e.v?.veredito === 'compra' && fin(razao(e))).sort((a, b) => razao(a) - razao(b)).slice(0, 8);
        c.innerHTML = `<div class="vlx-c">${ord.map(([k, cor]) => `<div><b>${num(rv.vereditos?.[k], 0)}</b><span><i style="background:${cor}"></i>${PP.VER[k]}</span></div>`).join('')}</div>
          <div class="vlx-t">Mais abaixo da própria mediana de ${M.historiaDe || ''} a ${M.historiaAte || ''}, entre as de desconto confirmado</div>
          ${conf.map((e) => `<button type="button" class="vlx-l" data-t="${esc(e.t)}">${PP.logo(e.t, 18)}<span><b>${esc(e.t)}</b><small>${regua[e.v.regua] || esc(e.v.rotulo || '')} ${num(e.v.atual, 1)}x contra ${num(e.v.mediana, 1)}x de mediana</small></span><em>${pct(razao(e), 0, true)}</em></button>`).join('')}`;
      };
      c.addEventListener('click', (ev) => { const b = ev.target.closest('[data-t]'); if (b) PP.escolher(b.dataset.t); });
      pintar();
      return el;
    },
  });

  /* ---------------------------------------------------------------- agenda, CVM e imprensa */
  def({
    id: 'agenda', nome: 'Agenda e notícias', desc: 'A agenda da semana, os comunicados à CVM e as manchetes do dia, de todas as empresas.', minW: 300, minH: 220,
    criar() {
      const el = casca('agenda', 'Agenda e notícias', '', '<div class="abas" data-ag></div>');
      const c = corpoDe(el);
      c.classList.add('agx');
      let aba = 'ag';
      const pintar = () => {
        el.querySelector('[data-ag]').innerHTML = [['ag', 'Agenda'], ['cvm', 'CVM'], ['im', 'Imprensa']].map(([k, r]) => `<button type="button" data-a="${k}" class="${k === aba ? 'on' : ''}">${r}</button>`).join('');
        if (aba === 'ag') c.innerHTML = (P.agenda || []).map((x) => `<div class="agx-l"><span class="agx-d">${dataDM(x.data)}<small>${esc(x.hora || '')}</small></span><span><span class="agx-p">${esc(x.pais || '')}</span>${esc(x.titulo)} <span class="mudo">· ${esc(x.fonte || '')}</span></span></div>`).join('') || '<p class="mudo">Agenda vazia.</p>';
        else if (aba === 'cvm') c.innerHTML = (P.cvm || []).slice(0, 40).map((x) => `<a class="agx-l" href="${esc(x.link)}" target="_blank" rel="noopener noreferrer"><span class="agx-d">${dataDM(x.dt)}<small>${esc(x.h || '')}</small></span><span>${EMP[x.t] ? `<span class="agx-tk" data-t="${esc(x.t)}">${esc(x.t)}</span>` : ''}${esc(x.assunto || x.cat || '')}</span></a>`).join('');
        else c.innerHTML = (P.imprensa || []).slice().sort((a, b) => (a.em < b.em ? 1 : -1)).slice(0, 40).map((x) => `<a class="agx-l" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer"><span class="agx-d">${dataDM(String(x.em).slice(0, 10))}<small>${esc(x.fonte || '')}</small></span><span>${x.t && EMP[x.t] ? `<span class="agx-tk" data-t="${esc(x.t)}">${esc(x.t)}</span>` : ''}${esc(x.titulo)}</span></a>`).join('');
      };
      el.querySelector('[data-ag]').addEventListener('click', (ev) => { const b = ev.target.closest('[data-a]'); if (b) { aba = b.dataset.a; pintar(); } });
      c.addEventListener('click', (ev) => { const t = ev.target.closest('.agx-tk[data-t]'); if (t) { ev.preventDefault(); ev.stopPropagation(); PP.escolher(t.dataset.t); } });
      pintar();
      return el;
    },
  });

  /* ---------------------------------------------------------------- chamadas da equipe */
  def({
    id: 'guia', nome: 'Chamadas da equipe', desc: 'As recomendações do Guia por potencial até o alvo, em ações e em BDRs.', minW: 320, minH: 240,
    criar() {
      const el = casca('guia', 'Chamadas da equipe', PP.MES_DO_GUIA ? `Guia de ${esc(PP.MES_DO_GUIA.toLowerCase())}` : '', '<div class="seg" data-gl></div>');
      const c = corpoDe(el);
      c.classList.add('gux');
      let rec = 'compra'; let livro = 'acoes';
      const pintar = () => {
        const doLivro = LISTA.filter((e) => e.guia?.rec && (livro === 'bdrs' ? e.guia.livro === 'bdrs' : e.guia.livro !== 'bdrs'));
        el.querySelector('[data-gl]').innerHTML = [['acoes', 'Ações'], ['bdrs', 'BDRs']].map(([k, r]) => `<button type="button" data-l="${k}" class="${k === livro ? 'on' : ''}">${r}</button>`).join('');
        const lista = doLivro.filter((e) => e.guia.rec === rec).sort((a, b) => (fin(b.guia.potencial) ? b.guia.potencial : -9) - (fin(a.guia.potencial) ? a.guia.potencial : -9));
        const mx = Math.max(0.0001, ...lista.map((e) => Math.abs(e.guia.potencial || 0)));
        c.innerHTML = `<div class="gux-f">${[['compra', 'Compra'], ['neutro', 'Neutro'], ['venda', 'Venda']].map(([k, r]) => `<button type="button" data-r="${k}" class="${k === rec ? 'on' : ''}">${r} <small>${doLivro.filter((e) => e.guia.rec === k).length}</small></button>`).join('')}</div>
          ${lista.map((e) => { const g = e.guia; const w = fin(g.potencial) ? Math.min(100, (Math.abs(g.potencial) / mx) * 100) : 0; return `<button type="button" class="gux-l${e.t === PP.papel ? ' on' : ''}" data-t="${esc(e.t)}">${PP.logo(e.t, 22)}<span class="gux-id"><b>${esc(e.t)}</b><small>${esc(PP.nomeCurto(e))}${g.faixa ? ` · ${esc(g.faixa)}` : ''}</small></span><span class="gux-v">${num(e.preco, 2)}<small>alvo ${fin(g.alvo) ? num(g.alvo, 2) : '—'}</small></span><span class="gux-p"><span class="bar"><i style="width:${w.toFixed(1)}%;background:${g.potencial >= 0 ? 'var(--up)' : 'var(--dn)'}"></i></span><b class="${cls(g.potencial)}">${pct(g.potencial, 0, true)}</b></span></button>`; }).join('') || '<p class="mudo" style="padding:12px">Nenhum papel.</p>'}`;
      };
      el.querySelector('[data-gl]').addEventListener('click', (ev) => { const b = ev.target.closest('[data-l]'); if (b) { livro = b.dataset.l; pintar(); } });
      c.addEventListener('click', (ev) => {
        const r = ev.target.closest('[data-r]'); if (r) { rec = r.dataset.r; pintar(); return; }
        const b = ev.target.closest('[data-t]'); if (b) PP.escolher(b.dataset.t);
      });
      PP.ao('papel', (t) => $$('.gux-l', c).forEach((x) => x.classList.toggle('on', x.dataset.t === t)));
      pintar();
      PP.ao('vivo', pintar);
      return el;
    },
  });

  /* ---------------------------------------------------------------- carteiras recomendadas */
  const COR_BENCH = { Ibovespa: '#868da3', IDIV: '#9085e9', 'S&P 500 em reais': '#c98500', 'S&P 500': '#c98500', CDI: '#c98500' };
  const COR_CART = { 'gtf-dividendos': '#1fae86', 'gtf-agressiva': '#e0603a', 'gtf-bdrs': '#3a95e0' };
  const MES_C = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  def({
    id: 'carteiras', nome: 'Carteiras recomendadas', desc: 'As três carteiras da casa: retorno contra o índice, mês a mês e a composição com a visão da equipe.', minW: 380, minH: 320,
    criar() {
      const el = casca('carteiras', 'Carteiras recomendadas', 'retorno total, com proventos');
      const c = corpoDe(el);
      c.classList.add('ctx');
      const cs = P.carteiras || [];
      let id = cs[0]?.id;
      let chart = null;
      const pintar = () => {
        const k = cs.find((x) => x.id === id); if (!k) { c.innerHTML = '<p class="mudo" style="padding:12px">Sem carteiras no pacote.</p>'; return; }
        const cor = COR_CART[k.id] || k.cor; const bs = Object.values(k.bench || {});
        c.innerHTML = `<div class="ctx-sel">${cs.map((x) => `<button type="button" data-c="${x.id}" class="${x.id === id ? 'on' : ''}" style="--c:${COR_CART[x.id] || x.cor}"><i></i>${esc(x.nome)}<b class="${cls(x.acumulado)}">${pct(x.acumulado, 1, true)}</b></button>`).join('')}</div>
          <div class="ctx-hero"><div><span>De ${dataBr(k.desde)} a ${dataBr(k.pontos?.at(-1)?.[0])}</span><b class="${cls(k.acumulado)}">${pct(k.acumulado, 2, true)}</b></div>${bs.map((b, i) => `<div style="--c:${COR_BENCH[b.nome] || '#868da3'}"><span><i style="border-top-style:${i ? 'dotted' : 'dashed'}"></i>${esc(b.nome)}</span><b class="${cls(b.a.at(-1))}">${pct(b.a.at(-1), 2, true)}</b></div>`).join('')}<div class="ctx-reb">Rebalanceada em ${dataBr(k.ultimoRebalanceamento)}</div></div>
          <div class="ctx-g"><div></div></div>
          <div class="ctx-m">${(k.mensais || []).slice(-12).map((m) => `<div style="background:${PP.corVariacao(m.r, 0.08)}"><span>${MES_C[Number(m.mes.slice(5, 7)) - 1]}/${m.mes.slice(2, 4)}</span><b>${pct(m.r, 1, true)}</b></div>`).join('')}</div>
          <table class="ctx-tb"><thead><tr><th>Papel</th><th>Peso</th><th class="n">Desde a entrada</th><th>Equipe</th><th>Sistema</th></tr></thead><tbody>${(k.composicao || []).map((p) => { const e = EMP[p.t]; return `<tr data-t="${esc(p.t)}"><td><span class="ctx-emp">${PP.logo(p.t, 20)}<b>${esc(p.t)}</b></span></td><td><span class="ctx-peso"><i style="width:${Math.max(3, p.peso * 200).toFixed(0)}px;background:${cor}"></i>${pct(p.peso, 1)}</span></td><td class="n ${cls(p.resultado)}">${pct(p.resultado, 1, true)}</td><td>${e?.guia?.rec ? PP.recChip(e.guia.rec) : '<span class="mudo">—</span>'}</td><td>${e?.v?.veredito ? PP.chipV(e.v.veredito) : '<span class="mudo">—</span>'}</td></tr>`; }).join('')}</tbody></table>`;
        chart?.remove();
        const W = L();
        chart = W.createChart(c.querySelector('.ctx-g > div'), opcoesGrafico({ localization: { locale: 'pt-BR', dateFormat: 'dd/MM/yyyy', priceFormatter: (x) => `${num(x, 1)}%` }, handleScroll: false, handleScale: false }));
        bs.forEach((b, i) => {
          const s = chart.addSeries(W.LineSeries, { color: COR_BENCH[b.nome] || '#868da3', lineWidth: 1.5, lineStyle: i ? 1 : 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false });
          s.setData(k.pontos.map((pt, j) => (fin(b.a[j]) ? { time: pt[0], value: b.a[j] * 100 } : { time: pt[0] })));
        });
        const s = chart.addSeries(W.AreaSeries, { lineColor: cor, lineWidth: 2.5, topColor: PP.alfa(cor, 0.16), bottomColor: PP.alfa(cor, 0), priceLineVisible: false });
        s.setData(k.pontos.map((pt) => ({ time: pt[0], value: pt[1] * 100 })));
        chart.timeScale().fitContent();
      };
      c.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-c]'); if (b) { id = b.dataset.c; pintar(); return; }
        const r = ev.target.closest('tr[data-t]'); if (r && EMP[r.dataset.t]) PP.escolher(r.dataset.t);
      });
      pintar();
      return el;
    },
  });

  /* ---------------------------------------------------------------- abertura e fechamento */
  def({
    id: 'textos', nome: 'Abertura e fechamento', desc: 'Os textos do Research sobre o dia: o fechamento e a abertura do pregão seguinte.', minW: 300, minH: 180,
    criar() {
      const el = casca('textos', 'Abertura e fechamento', 'The Link Research');
      const c = corpoDe(el);
      c.classList.add('txx');
      const pintar = () => {
        const posts = [...(P.posts || [])].filter((p) => ['Fechamento', 'Abertura', 'Panorama'].includes(p.tipo)).sort((a, b) => `${b.data} ${b.hora}`.localeCompare(`${a.data} ${a.hora}`));
        c.innerHTML = posts.map((p) => `<a class="txx-p" href="/research/#/post/${encodeURIComponent(p.id)}" target="_blank" rel="noopener" title="Ler o texto inteiro no site"><span class="txx-e">${esc(p.tipo)} <span>${dataDM(p.data)} · ${esc(p.hora || '')}</span></span><span class="txx-t">${esc(p.titulo)}</span><span class="txx-l">${esc(p.linhaFina || '')}</span></a>`).join('') || '<p class="mudo" style="padding:12px">Sem texto do dia no pacote.</p>';
      };
      pintar();
      PP.ao('vivo', pintar);
      return el;
    },
  });

  /* ================================================================ ferramentas do Trader (30/11/2026)
   * Quem mais se mexe, Varredura técnica e Testar uma regra. As contas são do research/pro-ferramentas.js. FATO, nunca
   * sinal: nenhum texto daqui diz compra, venda ou oportunidade, e cor de alta e de baixa é só variação de preço.
   */
  const F = raiz.PrismaFerramentas;
  const GAV = raiz.PrismaGraficoAvancado || {};
  // O último ponto das séries do pacote é de pregão em andamento quando a página abriu durante ele (as séries não são relidas).
  const diaDoPacote = P.aoVivo?.dia || null;
  const pontoParcial = P.aoVivo && P.aoVivo.modo !== 'fechamento' ? P.aoVivo.dia : null;
  /** Ações e units do Ibovespa com o giro mínimo dos destaques da home (R$ 5 milhões por dia), sem BDR. */
  const papeisIbov = () => (M.ibov || []).map((x) => x.t).filter((t) => EMP[t] && EMP[t].tipo !== 'bdr' && (EMP[t].liq || 0) >= 5e6);
  const naTela = (el) => !!el.closest('#tm');
  const encerrado = (d) => P.aoVivo?.dia === d && P.aoVivo.modo === 'fechamento';
  /** O preço de agora do papel, com o dia dele, ou null. FII e ETF só pelo preço ao vivo: não estão no pacote do dia. */
  const precoDeAgora = (t) => {
    const e = EMP[t]; const w = e?.velaViva;
    if (w?.d && !(P.aoVivo?.dia > w.d)) return { d: w.d, c: e.preco, parcial: !encerrado(w.d) };
    // Sem `vela`, o papel não tinha negócio na rodada do pacote: o preço dele ainda é o do pregão anterior.
    if (!e?.fundo && P.aoVivo?.dia && Array.isArray(e?.vela) && fin(e.preco)) return { d: P.aoVivo.dia, c: e.preco, parcial: !encerrado(P.aoVivo.dia) };
    return null;
  };
  const longas = new Map(); // FII e ETF da lista aberta: historico/precos, baixado quando a varredura precisa
  const serieDe = (t) => {
    const agora = precoDeAgora(t);
    if (!P.series[t]) return longas.get(t) ? F.comPreco(longas.get(t).d, longas.get(t).c, agora) : null;
    // O pacote repete o último preço no dia de quem não negociou: esse ponto não é um pregão do papel.
    const ate = !agora && diaDoPacote && P.datas.at(-1) === diaDoPacote ? -1 : undefined;
    return F.comPreco(P.datas, P.series[t].slice(0, ate), agora, pontoParcial);
  };
  /** "Cotação de 30/11 às 14h20, B3, 15 min de atraso" ou "Fechamento de 27/11, B3". */
  const fonteDoDia = (d, parcial) => {
    const m = /Cotação de (\d{2})\/(\d{2})\/(\d{4}) às (\d{1,2}h\d{2})/.exec(PP.rotuloPreco || '');
    if (parcial && m && d === `${m[3]}-${m[2]}-${m[1]}`) return `Cotação de ${dataDM(d)} às ${m[4]}, B3, 15 min de atraso`;
    if (parcial && P.aoVivo?.dia === d) return `Cotação de ${dataDM(d)} às ${String(P.aoVivo.em || '').replace(':', 'h')}, B3, 15 min de atraso`;
    return parcial ? `Cotação de ${dataDM(d)}, B3, pregão em andamento` : `Fechamento de ${dataDM(d)}, B3`;
  };
  /** Redesenha sem perder a rolagem. */
  const repor = (alvo, html) => { const s = alvo.scrollTop; alvo.innerHTML = html; alvo.scrollTop = s; };
  // Enquanto um destes dois painéis está na tela, o preço ao vivo do Trader pede o Ibovespa inteiro (research/pro.js).
  const pedeIbov = new Set();
  PP.papeisDosPaineis = () => ([...pedeIbov].some(naTela) ? papeisIbov() : []);

  /* ---------------------------------------------------------------- quem mais se mexe */
  def({
    id: 'mexe', nome: 'Quem mais se mexe', desc: 'As ações do Ibovespa pela amplitude do dia, e a volatilidade de 20 pregões contra a própria média.', minW: 310, minH: 230,
    criar() {
      const el = casca('mexe', 'Quem mais se mexe', '', '<div class="seg" data-fx-o></div>');
      const c = corpoDe(el);
      c.classList.add('fxx');
      c.innerHTML = '<div class="fxx-r"></div><div class="fxx-pe"></div>';
      const [rol, pe] = c.children;
      let ordem = 'amp'; let arquivo = null; let carregou = false;
      /** A vela mais nova do papel: a do preço ao vivo, a do pacote ou a do arquivo da noite. */
      const velaDe = (t) => {
        const e = EMP[t]; const w = e.velaViva; const p = P.aoVivo?.dia && Array.isArray(e.vela) ? e.vela : null;
        const a = arquivo?.papeis?.[t];
        let v = a ? { d: a[0], o: a[1], h: a[2], l: a[3], c: a[4], ant: a[5], parcial: false } : null;
        if (p && (!v || P.aoVivo.dia > v.d)) v = { d: P.aoVivo.dia, o: p[0], h: p[1], l: p[2], c: p[3], ant: p[4], parcial: !encerrado(P.aoVivo.dia) };
        if (w?.d && w.h && w.l) {
          if (v && v.d === w.d && !v.parcial) return v;
          if (v && v.d === w.d) v = { ...v, o: w.o || v.o, h: Math.max(v.h || 0, w.h), l: Math.min(v.l || Infinity, w.l), c: w.c };
          else if (!v || w.d > v.d) v = { ...w, parcial: !encerrado(w.d) };
        }
        return v;
      };
      const pintar = () => {
        if (!naTela(el)) return;
        el.querySelector('[data-fx-o]').innerHTML = [['amp', 'Amplitude'], ['vol', 'Volatilidade']].map(([k, r]) => `<button type="button" data-o="${k}" class="${k === ordem ? 'on' : ''}">${r}</button>`).join('');
        let volAte = '';
        const todas = papeisIbov().map((t) => {
          const v = velaDe(t); const s = serieDe(t); const f = s ? F.fechados(s) : null;
          if (f?.d.length && f.d.at(-1) > volAte) volAte = f.d.at(-1);
          return { t, v, amp: v ? F.amplitude(v) : null, var: v && v.ant > 0 ? v.c / v.ant - 1 : null, vol: f ? F.razaoVol(f.c) : null };
        });
        // Um dia só por vez: a amplitude de hoje não disputa lugar com a do pregão anterior.
        const dia = todas.reduce((m, x) => (x.v && x.v.d > m ? x.v.d : m), '');
        const doDia = todas.filter((x) => x.v?.d === dia && fin(x.amp));
        const lista = ordem === 'amp' ? doDia.slice().sort((a, b) => b.amp - a.amp) : todas.filter((x) => fin(x.vol)).sort((a, b) => b.vol - a.vol);
        const doDiaSet = new Set(doDia.map((x) => x.t));
        const mx = Math.max(1e-9, ...lista.map((x) => (ordem === 'amp' ? x.amp : x.vol)));
        repor(rol, !lista.length ? `<p class="mudo fxx-v">${carregou ? 'Sem a máxima e a mínima do dia agora.' : 'Carregando.'}</p>` : `<div class="fxx-l fxx-c"><span></span><span>Papel</span><span>Amplitude</span><span>No dia</span><span title="Volatilidade dos últimos 20 pregões em vezes a dos últimos 250">Vol. 20/250</span></div>${lista.map((x) => {
          const ok = doDiaSet.has(x.t);
          return `<button type="button" class="fxx-l${x.t === PP.papel ? ' on' : ''}" data-t="${esc(x.t)}" title="${esc(PP.nomeCurto(EMP[x.t]))}"><i class="fxx-b" style="width:${((ordem === 'amp' ? x.amp : x.vol) / mx * 100).toFixed(1)}%"></i>${PP.logo(x.t, 18)}<b>${esc(x.t)}</b><span>${ok ? pct(x.amp, 2) : '—'}</span><span class="${ok ? cls(x.var) : ''}">${ok ? pct(x.var, 2, true) : '—'}</span><span>${fin(x.vol) ? `${num(x.vol, 1)}x` : '—'}</span></button>`;
        }).join('')}`);
        const fora = todas.length - doDia.length;
        const parcial = doDia.some((x) => x.v.parcial);
        pe.textContent = `${dia ? fonteDoDia(dia, parcial) : 'Sem cotação'}${dia && fora ? ` (${num(fora, 0)} sem a vela do dia)` : ''}. Amplitude: máxima menos mínima, sobre a abertura. Volatilidade de 20 pregões em vezes a de 250${volAte ? `, até ${dataDM(volAte)}` : ''}.`;
      };
      const carregar = () => PP.baixarJson('/historico/trader/varredura.json').then((a) => { arquivo = a; carregou = true; pintar(); });
      el.querySelector('[data-fx-o]').addEventListener('click', (ev) => { const b = ev.target.closest('[data-o]'); if (b) { ordem = b.dataset.o; rol.scrollTop = 0; pintar(); } });
      rol.addEventListener('click', (ev) => { const b = ev.target.closest('[data-t]'); if (b) PP.escolher(b.dataset.t); });
      PP.ao('papel', (t) => $$('.fxx-l', rol).forEach((x) => x.classList.toggle('on', x.dataset.t === t)));
      PP.ao('vivo', pintar);
      PP.ao('layout', pintar);
      pedeIbov.add(el);
      carregar();
      return el;
    },
  });

  /* ---------------------------------------------------------------- varredura técnica */
  const FILTROS = [
    ['ifrBaixo', 'IFR &lt; 30', 'com IFR 14 abaixo de 30'], ['ifrAlto', 'IFR &gt; 70', 'com IFR 14 acima de 70'], ['mm200', 'Cruzou a média de 200', 'que cruzou a média de 200 nos últimos 5 pregões'],
    ['max52', 'Máx. 52 sem.', 'na máxima de 52 semanas'], ['min52', 'Mín. 52 sem.', 'na mínima de 52 semanas'],
  ];
  def({
    id: 'varredura', nome: 'Varredura técnica', desc: 'Os papéis com IFR abaixo de 30 ou acima de 70, que cruzaram a média de 200 ou que estão na máxima ou mínima de 52 semanas.', minW: 320, minH: 250,
    criar() {
      const el = casca('varredura', 'Varredura técnica', '', '<div class="seg" data-vr-u></div>');
      const c = corpoDe(el);
      c.classList.add('fxx');
      c.innerHTML = '<div class="vrx-f"></div><div class="fxx-r"></div><div class="fxx-pe"></div>';
      const [filtros, rol, pe] = c.children;
      let filtro = 'ifrBaixo'; let univ = 'ibov';
      const pedidas = new Set();
      const papeis = () => (univ === 'ibov' ? papeisIbov() : PP.listaAberta?.() || []);
      /** FII e ETF da lista (até 60): a série longa de preço, uma vez por papel. */
      const buscarLongas = async () => {
        const faltam = papeis().filter((t) => EMP[t] && !P.series[t] && !EMP[t].ext && !pedidas.has(t)).slice(0, 60);
        if (!faltam.length) return;
        faltam.forEach((t) => pedidas.add(t));
        const cal = await PP.baixarJson('/historico/precos/datas.json');
        await Promise.all(faltam.map(async (t) => {
          const s = GAV.fechamentoDoArquivo?.(await PP.baixarJson(`/historico/precos/${encodeURIComponent(t)}.json`), cal?.datas);
          if (s) longas.set(t, { d: s.d.slice(-760), c: s.c.slice(-760) });
        }));
        pintar();
      };
      const nm = (v, casas = 2) => `<span class="nm">${typeof v === 'string' ? v : num(v, casas)}</span>`;
      const texto = (x) => {
        const agora = x.tec.parcial;
        const preco = `preço ${nm(x.tec.c)}`;
        if (filtro === 'ifrBaixo' || filtro === 'ifrAlto') return [`IFR 14 em ${nm(x.tec.ifr, 1)}`, preco];
        if (filtro === 'mm200') {
          const k = x.tec.cruz; const lado = k.para === 'cima' ? 'acima' : 'abaixo';
          return [k.ultimo && agora ? `Está ${lado} da média de ${nm('200')}, com o pregão aberto` : `Fechou ${lado} da média de ${nm('200')} em ${nm(dataDM(k.d))}`, `média ${nm(k.media)}, ${preco}`];
        }
        const mx = filtro === 'max52'; const ant = mx ? x.tec.ext.maxAnterior : x.tec.ext.minAnterior;
        return [`${agora ? 'Preço' : 'Fechamento'} na ${mx ? 'máxima' : 'mínima'} de ${nm('52')} semanas, ${nm(x.tec.c)}`, `a anterior era ${nm(ant)}`];
      };
      const ordenar = {
        ifrBaixo: (a, b) => a.tec.ifr - b.tec.ifr, ifrAlto: (a, b) => b.tec.ifr - a.tec.ifr,
        mm200: (a, b) => (a.tec.cruz.d < b.tec.cruz.d ? 1 : a.tec.cruz.d > b.tec.cruz.d ? -1 : 0),
        max52: (a, b) => b.tec.c / b.tec.ext.maxAnterior - a.tec.c / a.tec.ext.maxAnterior,
        min52: (a, b) => a.tec.c / a.tec.ext.minAnterior - b.tec.c / b.tec.ext.minAnterior,
      };
      function pintar() {
        if (!naTela(el)) return;
        el.querySelector('[data-vr-u]').innerHTML = [['ibov', 'Ibovespa'], ['lista', 'Lista']].map(([k, r]) => `<button type="button" data-u="${k}" class="${k === univ ? 'on' : ''}">${r}</button>`).join('');
        const ts = [...new Set(papeis())].filter((t) => EMP[t]);
        const lidos = ts.map((t) => { const s = serieDe(t); return { t, tec: s ? F.tecnico(s) : null, fech: s ? F.fechados(s).d.at(-1) || '' : '' }; }).filter((x) => x.tec);
        const dia = lidos.reduce((m, x) => (x.tec.d > m ? x.tec.d : m), '');
        // Durante o pregão, quem ainda não tem o preço de hoje entra pelo último fechamento, marcado; série parada antes dele fica de fora.
        const ultFech = lidos.reduce((m, x) => (x.fech > m ? x.fech : m), '');
        const comDia = lidos.filter((x) => x.tec.d >= ultFech);
        const soFech = comDia.filter((x) => x.tec.d < dia).length;
        filtros.innerHTML = FILTROS.map(([k, r]) => `<button type="button" data-f="${k}" class="${k === filtro ? 'on' : ''}">${r} <small>${comDia.filter((x) => F.CONDICOES[k](x.tec)).length}</small></button>`).join('');
        const sel = comDia.filter((x) => F.CONDICOES[filtro](x.tec)).sort(ordenar[filtro]);
        repor(rol, sel.map((x) => { const [a, b] = texto(x); return `<button type="button" class="vrx-l${x.t === PP.papel ? ' on' : ''}" data-t="${esc(x.t)}">${PP.logo(x.t, 20)}<b>${esc(x.t)}</b><span class="vrx-t">${a}<small>${b}${x.tec.d < dia ? `, fechamento de ${dataDM(x.tec.d)}` : ''}</small></span><span class="vrx-d ${cls(EMP[x.t].ret?.d1)}">${pct(EMP[x.t].ret?.d1, 2, true)}</span></button>`; }).join('')
          || `<p class="mudo fxx-v">${comDia.length ? `Nenhum papel ${FILTROS.find((f) => f[0] === filtro)[2]}.` : 'Nenhum papel com série de preço nesta lista.'}</p>`);
        const parcial = comDia.some((x) => x.tec.parcial);
        const nota = filtro.startsWith('ifr') ? ' O IFR vai de 0 a 100 e compara as altas com as quedas dos últimos 14 pregões (Wilder).'
          : filtro === 'mm200' ? ' Média móvel simples dos fechamentos de 200 pregões, últimos 5 pregões.' : ' 52 semanas são 252 pregões, pelo fechamento.';
        const fora = ts.length - comDia.length;
        pe.textContent = `${dia ? fonteDoDia(dia, parcial) : ''}${parcial ? ', como último ponto da série diária' : ''}. ${num(comDia.length, 0)} papéis${soFech ? `, ${num(soFech, 0)} deles pelo fechamento anterior` : ''}${fora ? `, ${num(fora, 0)} sem série` : ''}.${nota}`.replace(/^\. /, '');
      }
      el.querySelector('[data-vr-u]').addEventListener('click', (ev) => { const b = ev.target.closest('[data-u]'); if (b) { univ = b.dataset.u; rol.scrollTop = 0; pintar(); buscarLongas(); } });
      filtros.addEventListener('click', (ev) => { const b = ev.target.closest('[data-f]'); if (b) { filtro = b.dataset.f; rol.scrollTop = 0; pintar(); } });
      rol.addEventListener('click', (ev) => { const b = ev.target.closest('[data-t]'); if (b) PP.escolher(b.dataset.t); });
      PP.ao('papel', (t) => $$('.vrx-l', rol).forEach((x) => x.classList.toggle('on', x.dataset.t === t)));
      PP.ao('lista', () => { if (univ === 'lista' && naTela(el)) { pintar(); buscarLongas(); } });
      PP.ao('vivo', pintar);
      PP.ao('layout', pintar);
      pedeIbov.add(el);
      return el;
    },
  });

  /* ---------------------------------------------------------------- testar uma regra */
  def({
    id: 'regra', nome: 'Testar uma regra', desc: 'A regra que você escolher, aplicada ao passado do papel aberto, contra comprar e segurar.', minW: 330, minH: 280,
    criar() {
      const el = casca('regra', 'Testar uma regra');
      const c = corpoDe(el);
      c.classList.add('rgx');
      const campo = (nome, rot, ph, larg = '') => `<label class="rgx-c ${larg}"><span>${rot}</span><input name="${nome}" type="text" inputmode="decimal" autocomplete="off" placeholder="${ph}"></label>`;
      // Nenhuma regra vem escolhida e nenhum parâmetro vem preenchido: a casa não sugere regra.
      c.innerHTML = `<form class="rgx-f" novalidate>
          <label class="rgx-c g"><span>Regra</span><select name="tipo"><option value="">Escolha</option><option value="medias">Cruzamento de médias</option><option value="ifr">IFR 14</option><option value="rompimento">Rompimento</option></select></label>
          <div class="rgx-p" data-p="medias" hidden><label class="rgx-c"><span>Média</span><select name="media"><option value="MMS">Simples</option><option value="MME">Exponencial</option></select></label>${campo('curta', 'Curta', 'pregões')}${campo('longa', 'Longa', 'pregões')}</div>
          <div class="rgx-p" data-p="ifr" hidden>${campo('entra', 'Entra abaixo de', '0 a 100')}${campo('sai', 'Sai acima de', '0 a 100')}</div>
          <div class="rgx-p" data-p="rompimento" hidden>${campo('n', 'Entra na máxima de', 'pregões')}${campo('m', 'Sai na mínima de', 'pregões')}</div>
          <div class="rgx-p"><label class="rgx-c"><span>Período</span><select name="anos"><option value="1">1 ano</option><option value="3">3 anos</option><option value="5">5 anos</option><option value="10">10 anos</option><option value="0">Desde o início</option></select></label>${campo('custo', 'Custo por operação (%)', 'opcional')}<button type="submit" class="rgx-b">Testar</button></div>
          <p class="rgx-e" hidden></p>
        </form><div class="rgx-r"></div>
        <p class="rgx-av">Teste no passado com a regra escolhida por você. Não é recomendação nem indica resultado futuro.</p>`;
      const form = c.querySelector('form'); const res = c.querySelector('.rgx-r'); const erro = c.querySelector('.rgx-e');
      const ler = (n) => { const s = String(form.elements[n].value || '').trim().replace(',', '.'); return s === '' ? null : /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };
      const regra = () => {
        const tipo = form.elements.tipo.value; const custo = ler('custo');
        return { tipo, media: form.elements.media.value, curta: ler('curta'), longa: ler('longa'), entra: ler('entra'), sai: ler('sai'), n: ler('n'), m: ler('m'), anos: Number(form.elements.anos.value), custo: custo === null ? null : custo / 100 };
      };
      const frase = (r) => (r.tipo === 'medias' ? `${r.media === 'MME' ? 'médias exponenciais' : 'médias simples'} de ${r.curta} e ${r.longa} pregões`
        : r.tipo === 'ifr' ? `IFR 14: entra abaixo de ${num(r.entra, r.entra % 1 ? 1 : 0)}, sai acima de ${num(r.sai, r.sai % 1 ? 1 : 0)}` : `entra na máxima de ${r.n} pregões, sai na mínima de ${r.m}`);
      const curvaSvg = (x) => {
        const W = 600; const H = 120; const n = x.curva.length; const k = Math.max(1, Math.ceil(n / 600));
        const idx = []; for (let i = 0; i < n; i += k) idx.push(i); if (idx.at(-1) !== n - 1) idx.push(n - 1);
        const ys = idx.flatMap((i) => [x.curva[i], x.segurar[i]]); const mn = Math.min(...ys, 1); const mx = Math.max(...ys, 1); const d = mx - mn || 1;
        const X = (i) => (i / (n - 1)) * W; const Y = (v) => 4 + (1 - (v - mn) / d) * (H - 8);
        const linha = (s, cor) => `<polyline points="${idx.map((i) => `${X(i).toFixed(1)},${Y(s[i]).toFixed(1)}`).join(' ')}" fill="none" stroke="${cor}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
        return `<div class="rgx-g"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="A regra e o comprar e segurar, partindo do mesmo valor"><line x1="0" x2="${W}" y1="${Y(1).toFixed(1)}" y2="${Y(1).toFixed(1)}" stroke="var(--ln2)" vector-effect="non-scaling-stroke"/>${linha(x.segurar, 'var(--tx3)')}${linha(x.curva, 'var(--acc)')}</svg><div class="rgx-x"><span>${dataBr(x.de)}</span><span class="rgx-leg"><i style="background:var(--acc)"></i>Regra<i style="background:var(--tx3)"></i>Comprar e segurar</span><span>${dataBr(x.ate)}</span></div></div>`;
      };
      let geracao = 0;
      const limpar = () => { geracao++; res.innerHTML = ''; erro.hidden = true; };
      const rodar = async () => {
        const r = regra(); const t = PP.papel;
        const e = F.erroDaRegra(r);
        limpar();
        if (e) { erro.textContent = e; erro.hidden = false; return; }
        const g = geracao;
        res.innerHTML = '<p class="mudo">Calculando.</p>';
        const v = await PP.diarioDe(t).catch(() => null);
        if (g !== geracao) return; // trocou o papel ou a regra enquanto as velas chegavam
        const x = v?.d?.length ? F.testarRegra(v, r) : { erro: 'Sem velas diárias para este papel.' };
        if (x.erro) { res.innerHTML = ''; erro.textContent = x.erro; erro.hidden = false; return; }
        const dol = EMP[t]?.moeda === 'USD';
        const casas = (p) => num(p, dol && p < 1 ? 4 : 2);
        const kv = (rot, a, b = '') => `<tr><th>${rot}</th><td>${a}</td><td>${b}</td></tr>`;
        const sg = (y) => `<span class="${cls(y)}">${pct(y, 1, true)}</span>`;
        const aberta = x.ops.some((o) => o.aberta);
        res.innerHTML = `<p class="rgx-q"><b>${esc(t)}</b> · ${frase(r)} · de ${dataBr(x.de)} a ${dataBr(x.ate)}${x.desdeOInicio && r.anos ? ' (o começo do histórico)' : ''}</p>
          ${curvaSvg(x)}
          <table class="rgx-k"><thead><tr><th></th><th>Regra</th><th>Comprar e segurar</th></tr></thead><tbody>
            ${kv('Acumulado', sg(x.acumulado), sg(x.acumuladoSegurar))}
            ${kv('Queda máxima', pct(x.queda, 1), pct(x.quedaSegurar, 1))}
            ${kv('Operações', `${num(x.operacoes, 0)}${aberta ? ' (1 aberta)' : ''}`)}
            ${kv('Acertos', x.acertos === null ? '—' : `${pct(x.acertos, 0)} de ${num(x.encerradas, 0)}`)}
            ${kv('Tempo médio posicionado', x.mediaPregoes === null ? '—' : `${num(x.mediaPregoes, 0)} pregões`)}
            ${kv('Do período, posicionado', pct(x.tempoDentro, 0), '100%')}
          </tbody></table>
          ${x.ops.length ? `<table class="rgx-o"><thead><tr><th>Entrada</th><th>Preço</th><th>Saída</th><th>Preço</th><th>Resultado</th></tr></thead><tbody>${x.ops.slice().reverse().map((o) => `<tr><td>${dataBr(o.de)}</td><td>${casas(o.pe)}</td><td>${o.aberta ? 'em aberto' : dataBr(o.ate)}</td><td>${casas(o.ps)}</td><td>${sg(o.r)}</td></tr>`).join('')}</tbody></table>` : '<p class="mudo rgx-q">A regra não fez nenhuma operação no período.</p>'}
          <p class="rgx-n">${dol ? 'Preços em dólares, do arquivo do gráfico (Yahoo Finance ou Binance).' : 'Preços da B3.'} Velas diárias até ${dataBr(x.ate)}, ajustadas por desdobramento e sem proventos, nos dois lados. Só comprado, entrada e saída no fechamento do pregão do evento${r.tipo === 'rompimento' ? (v.soFechamento ? ', que precisa passar o maior ou o menor fechamento dos pregões anteriores (este papel não tem máxima e mínima no arquivo)' : ', que precisa passar a máxima ou a mínima dos pregões anteriores') : ''}. ${r.custo ? `Custo de ${num(r.custo * 100, 2)}% por operação completa, também uma vez no comprar e segurar.` : 'Sem custo e sem imposto.'}${aberta ? ' A operação aberta vale pelo último fechamento e não conta nos acertos.' : ''}</p>`;
      };
      form.addEventListener('submit', (ev) => { ev.preventDefault(); rodar(); });
      form.addEventListener('input', limpar);
      form.elements.tipo.addEventListener('change', () => { $$('[data-p]', form).forEach((x) => { x.hidden = x.dataset.p !== form.elements.tipo.value; }); limpar(); });
      PP.ao('papel', (t) => { limpar(); subtitulo(el, t); });
      subtitulo(el, PP.papel || '');
      return el;
    },
  });

  PP.PAINEIS = PAINEIS;
})(window);
