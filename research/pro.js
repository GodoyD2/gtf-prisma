/*
 * Prisma Pro · o Terminal, página principal do modo Pro do site (research/pro.html, desde 24/11/2026).
 * Escolhido pelo dono entre três conceitos (Terminal, Mesa, Sala; protótipos em prototipo/modo-pro/): "gostei
 * mais do primeiro, sem dúvidas". O papel no centro: lista à esquerda, o gráfico e a doca embaixo, o raio-x à
 * direita. Os dados e os blocos saem de research/pro-base.js (window.PP).
 */
(function () {
  const ver = (() => {
    const q = /[?&]ver=(gratuito|investidor|pro)\b/.exec(location.search);
    try { if (q) localStorage.setItem('prisma.site.ver', q[1]); return q ? q[1] : (localStorage.getItem('prisma.site.ver') || 'pro'); } catch { return q ? q[1] : 'pro'; }
  })();
  if (ver !== 'pro') document.getElementById('pro-plano').hidden = false;
  const PP = window.PP;
  if (!PP) return;
  if (!PP.prontoGA) { document.querySelector('#grafico').innerHTML = '<p class="mudo" style="padding:24px">Não deu para carregar o gráfico agora. Recarregue a página em instantes.</p>'; }
  const { $, $$, EMP, M, P, fin, num, pct, esc, dataBr, dataDM, grande, qtdCurta, mult } = PP;
  PP.casca({ dicaBusca: 'Buscar papel ou empresa' });

  /* ---------------------------------------------------------------- lista */
  const ABAS = [['ibov', 'Ibov'], ['compra', 'Compras'], ['bdr', 'BDRs'], ['altas', 'Variação']];
  let aba = 'ibov';
  let papeisDaLista = [];
  function pintarAbas() { $('#wl-abas').innerHTML = ABAS.map(([k, r]) => `<button type="button" data-a="${k}" class="${k === aba ? 'on' : ''}" title="${esc(PP.LISTAS[k].rot)}">${r}</button>`).join(''); }
  function pintarLista() {
    papeisDaLista = PP.LISTAS[aba].papeis();
    const extra = aba === 'compra' ? '' : '';
    $('#wl').innerHTML = `<div class="wl-cab"><span></span><span>${esc(PP.LISTAS[aba].rot)} · ${papeisDaLista.length}</span><span>1 mês</span><span>Último</span></div>${papeisDaLista.map((t) => PP.linhaLista(t, { sel: t === PP.papel, extra })).join('')}`;
  }
  $('#wl-abas').addEventListener('click', (ev) => { const b = ev.target.closest('[data-a]'); if (!b) return; aba = b.dataset.a; pintarAbas(); pintarLista(); });
  $('#wl').addEventListener('click', (ev) => { const b = ev.target.closest('[data-t]'); if (b) PP.escolher(b.dataset.t); });
  const a = M.amplitude;
  if (a?.papeis) {
    const tot = a.altas + a.baixas + a.estaveis;
    $('#amp').innerHTML = `<div class="amp-n"><span><b class="alta">${a.altas}</b> altas</span><span><b class="neutra">${a.estaveis}</b> estáveis</span><span><b class="baixa">${a.baixas}</b> baixas</span></div>
      <div class="amp-b"><i style="flex:${a.altas};background:var(--up)"></i><i style="flex:${a.estaveis};background:var(--tx4)"></i><i style="flex:${a.baixas};background:var(--dn)"></i></div>
      <div class="amp-r">${a.papeis} papéis líquidos em ${dataDM(a.data)} · ${pct(a.acimaMm200Pct, 0)} acima da média de 200 dias</div>`;
    void tot;
  } else $('#amp').hidden = true;

  /* ---------------------------------------------------------------- gráfico */
  const g = new PP.Grafico($('#grafico'), { aoAbrir: () => { pintarBarra(); pintarDoca(); pintarRodape(); } });
  const NOMES_TF = { D: 'Uma vela por pregão', S: 'Uma vela por semana', M: 'Uma vela por mês' };
  function pintarBarra() {
    const e = EMP[g.t];
    const temOp = !!g.perfilLinhas;
    const temAlvo = fin(e?.guia?.alvo);
    const ev = g.eventos?.length > 0;
    const tg = (k, rot, sw, dica, pode = true) => (pode ? `<button type="button" class="tg${g.ind[k] ? ' on' : ''}" data-k="${k}" title="${esc(dica)}">${sw}${rot}</button>` : '');
    $('#barra').innerHTML = `
      <div class="seg" id="tf">${['D', 'S', 'M'].map((k) => `<button type="button" data-tf="${k}" class="${k === g.tf ? 'on' : ''}" title="${NOMES_TF[k]}">${k}</button>`).join('')}</div>
      <div class="seg" id="faixas">${PP.FAIXAS.map(([k, r]) => `<button type="button" data-f="${k}" class="${k === g.faixa ? 'on' : ''}">${r}</button>`).join('')}</div>
      <div class="menu"><button type="button" class="tg" id="btn-ind" aria-expanded="false"><svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l5-6 4 4 8-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="tx">Indicadores</span></button>
        <div class="menu-p" id="menu-ind" hidden>
          <h5>Médias móveis (um par por vez)</h5>
          <label><input type="radio" name="med" data-med="mms"${g.ind.mms50 || g.ind.mms200 ? ' checked' : ''}><i class="sw" style="background:linear-gradient(90deg,${PP.CORES.mms50} 50%,${PP.CORES.mms200} 50%)"></i>Simples de 50 e 200</label>
          <label><input type="radio" name="med" data-med="mme"${g.ind.mme9 || g.ind.mme21 ? ' checked' : ''}><i class="sw" style="background:linear-gradient(90deg,${PP.CORES.mme9} 50%,${PP.CORES.mme21} 50%)"></i>Exponenciais de 9 e 21</label>
          <label><input type="radio" name="med" data-med="nenhuma"${!(g.ind.mms50 || g.ind.mms200 || g.ind.mme9 || g.ind.mme21) ? ' checked' : ''}><i class="sw" style="background:var(--p4)"></i>Nenhuma</label>
          <h5>No gráfico de preço</h5>
          <label><input type="checkbox" data-ind="bb"${g.ind.bb ? ' checked' : ''}><i class="sw" style="background:${PP.CORES.bb}"></i>Bandas de Bollinger (20, 2)</label>
          <h5>Em painel próprio</h5>
          <label><input type="checkbox" data-ind="volume"${g.ind.volume ? ' checked' : ''}><i class="sw" style="background:var(--up)"></i>Volume</label>
          <label><input type="checkbox" data-ind="rsi"${g.ind.rsi ? ' checked' : ''}><i class="sw" style="background:${PP.CORES.rsi}"></i>IFR (14)</label>
          <label><input type="checkbox" data-ind="macd"${g.ind.macd ? ' checked' : ''}><i class="sw" style="background:${PP.CORES.macd}"></i>MACD (12, 26, 9)</label>
        </div></div>
      <button type="button" class="tg${g.log ? ' on' : ''}" id="btn-log" title="Escala logarítmica">Log</button>
      <span class="sep"></span><span class="rot">Prisma</span>
      ${tg('alvo', 'Alvo', `<i style="background:${PP.CORES.alvo}"></i>`, 'Preço-alvo da equipe', temAlvo)}
      ${tg('faixa52', '52 sem.', `<i style="background:${PP.CORES.faixa52}"></i>`, 'Máxima e mínima de 52 semanas')}
      ${tg('eventos', 'Eventos', '<i class="mk" style="background:#e8a23a;color:#0b0d12;width:13px;height:13px;font-size:8px">F</i>', 'Fatos relevantes, resultados, eventos de capital e proventos (CVM e B3)', ev)}
      ${tg('opcoes', 'Opções', `<i style="background:${PP.CORES.call};height:6px;width:6px"></i>`, 'Em aberto por strike no eixo de preço', temOp)}`;
  }
  $('#barra').addEventListener('click', (ev) => {
    const tf = ev.target.closest('[data-tf]'); if (tf) { g.trocarTf(tf.dataset.tf); pintarBarra(); return; }
    const f = ev.target.closest('[data-f]'); if (f) { g.aplicarFaixa(f.dataset.f); $$('#faixas button').forEach((b) => b.classList.toggle('on', b === f)); return; }
    const k = ev.target.closest('[data-k]'); if (k) { g.alternar(k.dataset.k); pintarBarra(); return; }
    if (ev.target.closest('#btn-log')) { g.alternarLog(); pintarBarra(); return; }
    if (ev.target.closest('#btn-ind')) { const m = $('#menu-ind'); m.hidden = !m.hidden; }
  });
  $('#barra').addEventListener('change', (ev) => {
    const r = ev.target.closest('[data-med]');
    if (r) {
      const k = r.dataset.med;
      Object.assign(g.ind, { mms50: k === 'mms', mms200: k === 'mms', mme9: k === 'mme', mme21: k === 'mme' });
      g.montar({ manterJanela: true }); return;
    }
    const c = ev.target.closest('[data-ind]'); if (!c) return; g.ind[c.dataset.ind] = c.checked; g.montar({ manterJanela: true });
  });
  document.addEventListener('click', (ev) => { if (!ev.target.closest('.menu')) { const m = $('#menu-ind'); if (m) m.hidden = true; } });

  /* ---------------------------------------------------------------- doca */
  const DOCA = [['op', 'Opções'], ['al', 'Aluguel'], ['res', 'Resultados'], ['cvm', 'Comunicados'], ['nt', 'Notícias']];
  let doca = 'op';
  let vencSel = null;
  $('#doca-abas').addEventListener('click', (ev) => { const b = ev.target.closest('[data-d]'); if (!b) return; doca = b.dataset.d; pintarDoca(); });
  $('#doca').addEventListener('click', (ev) => { const b = ev.target.closest('[data-v]'); if (!b) return; vencSel = b.dataset.v; pintarDoca(); });
  function pintarDoca() {
    const e = EMP[g.t]; const der = g.der; const o = der?.opcoes;
    const temOp = PP.opcoesValem(o); const temAl = !!der?.aluguel;
    const pode = { op: temOp, al: temAl, res: !!e?.tri?.length, cvm: !!e?.cvm?.length, nt: !!e?.imprensa?.length };
    if (!pode[doca]) doca = DOCA.find(([k]) => pode[k])?.[0] || 'res';
    $('#doca-abas').innerHTML = DOCA.map(([k, r]) => `<button type="button" data-d="${k}" class="${k === doca ? 'on' : ''}"${pode[k] ? '' : ' style="opacity:.35"'}>${r}</button>`).join('');
    const info = { op: temOp ? `B3, posições de ${dataBr(o.dPosicoes || o.d)} · negócios de ${dataBr(o.d)}` : '', al: temAl ? `B3, empréstimo de ativos · ${dataBr(der.aluguel.d)}` : '', res: 'CVM, ITR e DFP', cvm: 'CVM e plantão da B3', nt: 'Imprensa, só com o nome no título' }[doca];
    $('#doca-info').textContent = info || '';
    const el = $('#doca');
    if (doca === 'op') {
      if (!temOp) { el.innerHTML = '<p class="mudo">Sem grade de opções que valha para este papel.</p>'; return; }
      const vs = o.venc;
      if (!vencSel || !vs.some((v) => v.d === vencSel)) vencSel = (g.vencPerfil || PP.vencPrincipal(o)).d;
      const v = vs.find((x) => x.d === vencSel);
      const totais = vs.map((x) => [x, PP.emAbertoDoVenc(o, x)]);
      const mx = Math.max(...totais.map((x) => x[1]), 1);
      const top = totais.filter(([x, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, 8).sort((a, b) => (a[0].d < b[0].d ? -1 : 1));
      el.innerHTML = `<div class="op-dois">
        <div>${PP.resumoOpcoes(o)}
          <div class="venc">${top.map(([x, s]) => `<button type="button" data-v="${x.d}" class="${x.d === vencSel ? 'on' : ''}">${dataDM(x.d)}/${x.d.slice(2, 4)}<small>${qtdCurta(s)} em aberto</small><i style="width:${Math.max(6, (s / mx) * 100).toFixed(0)}%"></i></button>`).join('')}</div>
          <div class="bl-nota">Os oito vencimentos com mais contratos em aberto. O perfil no gráfico usa o de ${dataDM((g.vencPerfil || v).d)}, o maior.</div>
        </div>
        <div class="op-tab"><div class="og-grupo"><span><i style="background:${PP.alfa(PP.CORES.call, 0.7)}"></i>Compra (call)</span><span>Vencimento ${dataBr(v.d)}</span><span>Venda (put)<i style="background:${PP.alfa(PP.CORES.put, 0.7)}"></i></span></div>${PP.grade(o, v, e.preco, { linhas: 11 })}</div>
      </div>`;
    } else if (doca === 'al') {
      el.innerHTML = PP.aluguelHtml(e, der?.aluguel);
    } else if (doca === 'res') {
      const anos = (e?.anual || []).slice(-5);
      el.innerHTML = `<div class="res-dois"><div>${PP.resultadosHtml(e, 8)}</div><div>${anos.length ? `<table class="anual"><thead><tr><th>Exercício</th><th>Receita</th><th>Lucro</th><th>Margem</th><th>ROE</th></tr></thead><tbody>${anos.map((x) => `<tr><td>${x.ano}</td><td>${grande(x.receita)}</td><td class="${PP.cls(x.lucro)}">${grande(x.lucro)}</td><td>${pct(x.mLiq, 1)}</td><td>${pct(x.roe, 1)}</td></tr>`).join('')}</tbody></table>` : ''}</div></div>`;
    } else if (doca === 'cvm') {
      el.innerHTML = `<div class="dois-col">${PP.listaComunicados(e, 14)}</div>`;
    } else {
      el.innerHTML = `<div class="dois-col">${PP.listaNoticias(e, 14)}</div>`;
    }
  }

  /* ---------------------------------------------------------------- trilho e cabeçalho */
  function pintarTrilho(t) {
    const e = EMP[t];
    $('#trilho').innerHTML = [PP.blocoEquipe(e), PP.blocoSistema(e), PP.blocoIndicadores(e), PP.blocoFatores(e), PP.blocoRisco(e), PP.blocoProventos(e)].join('');
  }
  function pintarRodape() {
    const d = g.diario; const der = g.der;
    const fim = d?.d?.at(-1);
    const partes = [
      `<b>Velas</b> ${d?.soFechamento ? 'fechamento' : 'B3'} até ${dataBr(fim)}`,
      `<b>Preço</b> pacote de ${dataDM(P.aoVivo?.dia || P.dataPreco)} ${P.aoVivo?.em || ''}`,
      der?.opcoes ? `<b>Opções</b> em aberto de ${dataBr(der.opcoes.dPosicoes || der.opcoes.d)}, negócios de ${dataBr(der.opcoes.d)}` : '',
      der?.aluguel ? `<b>Aluguel</b> ${dataBr(der.aluguel.d)}` : '',
      '<b>Eventos</b> CVM e B3',
      `<b>Indicadores</b> ${EMP[g.t]?.base?.fim ? `12 meses até ${dataBr(EMP[g.t].base.fim)}` : 'CVM'}`,
    ].filter(Boolean);
    $('.pe-fontes').innerHTML = partes.join(' · ');
  }
  function pintarCabecalho(t) {
    $('#cab').innerHTML = PP.cabecalhoPapel(EMP[t]);
    $('#cab .cp-chips')?.insertAdjacentHTML('beforeend', `<a class="cp-chip cp-link" href="/research/#/acao/${encodeURIComponent(t)}" title="Abrir a página completa de ${esc(t)} no site">Página completa ↗</a>`);
  }
  PP.ao('papel', (t) => {
    pintarCabecalho(t);
    pintarTrilho(t);
    $$('#wl .wl-l').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    const sel = $(`#wl .wl-l[data-t="${t}"]`); if (sel) sel.scrollIntoView({ block: 'nearest' });
    vencSel = null;
    g.abrir(t);
  });
  // ↑ e ↓ andam na lista; D, S e M trocam o período da vela.
  document.addEventListener('keydown', (ev) => {
    if (ev.target instanceof Element && ev.target.closest('input, textarea')) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const i = papeisDaLista.indexOf(PP.papel);
      const j = Math.max(0, Math.min(papeisDaLista.length - 1, (i < 0 ? -1 : i) + (ev.key === 'ArrowDown' ? 1 : -1)));
      if (papeisDaLista[j]) { ev.preventDefault(); PP.escolher(papeisDaLista[j]); }
    } else if (['d', 's', 'm'].includes(ev.key.toLowerCase()) && !ev.metaKey && !ev.ctrlKey && !ev.altKey) { g.trocarTf(ev.key.toUpperCase()); pintarBarra(); }
  });

  pintarAbas(); pintarLista();
  PP.escolher(PP.papelInicial('PETR4'), true);
  const pedirNovos = PP.iniciarAoVivo(() => [PP.papel, 'IBOV', ...papeisDaLista.slice(0, 40)], () => {
    const t = PP.papel;
    const rolagem = $('.tm-lista .pn-corpo').scrollTop;
    pintarCabecalho(t); pintarLista(); $('.tm-lista .pn-corpo').scrollTop = rolagem;
    pintarTrilho(t);
    g.atualizarVelaDoDia();
  });
  PP.ao('papel', () => setTimeout(pedirNovos, 0));
  $('#wl-abas').addEventListener('click', () => setTimeout(pedirNovos, 0));
})();
