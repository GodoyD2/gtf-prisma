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

  PP.PAINEIS = PAINEIS;
})(window);
