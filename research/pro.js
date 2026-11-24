/*
 * Prisma Pro · o Terminal, página principal do modo Pro do site (research/pro.html, desde 24/11/2026).
 * Escolhido pelo dono entre três conceitos (Terminal, Mesa, Sala; protótipos em prototipo/modo-pro/): "gostei
 * mais do primeiro, sem dúvidas". O papel no centro: lista à esquerda, o gráfico e a doca embaixo, o raio-x à
 * direita. Os dados e os blocos saem de research/pro-base.js (window.PP); o lugar e o tamanho de cada painel, e os
 * painéis do mercado que a pessoa põe no lugar dos outros, de research/pro-layout.js e research/pro-paineis.js.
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
  // O lugar e o tamanho de cada painel (research/pro-layout.js), antes de os painéis serem pintados.
  PP.layout?.iniciar();

  /* ---------------------------------------------------------------- listas */
  /*
   * Listas prontas (Ibovespa, compras da equipe, BDRs, maiores variações e a Minha Carteira de quem tem uma) e as
   * listas de cada pessoa, com divisores que ela mesma nomeia (pedido do dono, 24/11/2026: "um divisor 'ações',
   * outro 'BDRs'... a pessoa mesmo que escolhe o nome"). Ficam no navegador (`prisma.site.pro.listas`, versão 1);
   * versão mais nova gravada por outra página não é lida nem sobrescrita.
   */
  const CHAVE_LISTAS = 'prisma.site.pro.listas';
  let naoGravar = false;
  const lerListas = () => {
    try {
      const j = JSON.parse(localStorage.getItem(CHAVE_LISTAS) || 'null');
      if (j && j.v > 1) naoGravar = true;
      if (j && j.v === 1 && Array.isArray(j.listas)) {
        j.listas = j.listas.filter((x) => x && x.id && Array.isArray(x.itens)).map((x) => ({ id: String(x.id), nome: String(x.nome || 'Minha lista').slice(0, 40), itens: x.itens.filter((i) => (i.t && EMP[i.t]) || typeof i.s === 'string') }));
        return j;
      }
    } catch { /* sem armazenamento: as listas valem só nesta visita */ }
    return { v: 1, listas: [], atual: 'ibov' };
  };
  const LS = lerListas();
  const gravarListas = () => { if (naoGravar) return; try { localStorage.setItem(CHAVE_LISTAS, JSON.stringify(LS)); } catch { /* só nesta visita */ } };
  const novoId = () => `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  /** Os papéis com posição na Minha Carteira deste navegador, na ordem que a pessoa deu a eles. */
  function papeisDaCarteira() {
    try {
      const c = JSON.parse(localStorage.getItem('prisma.site.meu-prisma') || 'null');
      if (!c || !Array.isArray(c.lancamentos)) return [];
      const q = new Map();
      for (const l of c.lancamentos) { if (!l?.t || !fin(l.qtd)) continue; q.set(l.t, (q.get(l.t) || 0) + (l.tipo === 'venda' ? -l.qtd : l.qtd)); }
      const com = [...q].filter(([t, x]) => x > 0 && EMP[t]).map(([t]) => t);
      const ordem = Array.isArray(c.ordem) ? c.ordem : [];
      return com.sort((x, y) => (ordem.indexOf(x) + 1 || 999) - (ordem.indexOf(y) + 1 || 999) || (EMP[y].vm || 0) - (EMP[x].vm || 0));
    } catch { return []; }
  }
  const PRONTAS = [['ibov', 'Ibovespa'], ['compra', 'Compras da equipe'], ['bdr', 'BDRs'], ['altas', 'Maiores variações do dia'], ['carteira', 'Minha Carteira']];
  const listaDoUsuario = (id) => LS.listas.find((x) => x.id === id) || null;
  const nomeDaLista = (id) => listaDoUsuario(id)?.nome || PRONTAS.find(([k]) => k === id)?.[1] || 'Ibovespa';
  if (!listaDoUsuario(LS.atual) && !PRONTAS.some(([k]) => k === LS.atual)) LS.atual = 'ibov';
  const papeisPronta = (id) => (id === 'carteira' ? papeisDaCarteira() : PP.LISTAS[id]?.papeis() || []);
  let papeisDaLista = [];
  let arrastando = null;

  const IC = {
    seta: '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mais: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    divisor: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16M4 6h7M4 18h7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    pontos: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="19" cy="12" r="1.8" fill="currentColor"/></svg>',
  };
  function pintarTopoLista() {
    const minha = listaDoUsuario(LS.atual);
    $('#wl-nome').textContent = nomeDaLista(LS.atual);
    $('#wl-acoes').innerHTML = minha
      ? `<button type="button" class="wl-ic" data-acao="add" title="Adicionar papel">${IC.mais}</button><button type="button" class="wl-ic" data-acao="divisor" title="Novo divisor (por exemplo: Ações, BDRs)">${IC.divisor}</button><button type="button" class="wl-ic" data-acao="mais" title="Renomear ou apagar a lista">${IC.pontos}</button>`
      : `<button type="button" class="wl-ic" data-acao="mais" title="Copiar para uma lista sua">${IC.pontos}</button>`;
  }
  function pintarLista() {
    const minha = listaDoUsuario(LS.atual);
    const el = $('#wl');
    if (!minha) {
      papeisDaLista = papeisPronta(LS.atual);
      el.innerHTML = papeisDaLista.length
        ? `<div class="wl-cab"><span></span><span>${papeisDaLista.length} papéis</span><span>1 mês</span><span>Último</span></div>${papeisDaLista.map((t) => PP.linhaLista(t, { sel: t === PP.papel })).join('')}`
        : `<p class="wl-vazia">${LS.atual === 'carteira' ? 'A Minha Carteira deste navegador está vazia. Monte a sua no site e ela aparece aqui.' : 'Nenhum papel nesta lista.'}</p>`;
      return;
    }
    papeisDaLista = minha.itens.filter((i) => i.t).map((i) => i.t);
    el.innerHTML = minha.itens.length
      ? `<div class="wl-cab"><span></span><span>${papeisDaLista.length} ${papeisDaLista.length === 1 ? 'papel' : 'papéis'}</span><span>1 mês</span><span>Último</span></div>${minha.itens.map((i, k) => (i.t
        ? `<div class="wl-it" draggable="true" data-i="${k}">${PP.linhaLista(i.t, { sel: i.t === PP.papel })}<button type="button" class="wl-x" data-del="${k}" title="Tirar ${esc(i.t)} da lista">×</button></div>`
        : `<div class="wl-sec" draggable="true" data-i="${k}"><span class="wl-sec-n" title="Clique duas vezes para renomear">${esc(i.s)}</span><button type="button" class="wl-x" data-del="${k}" title="Tirar o divisor">×</button></div>`)).join('')}`
      : '<p class="wl-vazia">Lista vazia. Use + para adicionar papéis e o botão de divisor para separar a lista em grupos com o nome que quiser, como Ações e BDRs.</p>';
  }
  function trocarLista(id) { LS.atual = id; gravarListas(); fecharMenus(); pintarTopoLista(); pintarLista(); $('.tm-lista .pn-corpo').scrollTop = 0; setTimeout(() => pedirNovos?.(), 0); }
  function fecharMenus() { $('#wl-menu').hidden = true; $('#wl-add').hidden = true; }
  function menuListas() {
    const m = $('#wl-menu');
    const prontas = PRONTAS.filter(([k]) => k !== 'carteira' || papeisDaCarteira().length);
    m.innerHTML = `<div class="wm-g">Prontas</div>${prontas.map(([k, r]) => `<button type="button" class="wm-l${k === LS.atual ? ' on' : ''}" data-lista="${k}">${esc(r)}</button>`).join('')}
      <div class="wm-g">Minhas listas</div>${LS.listas.map((x) => `<button type="button" class="wm-l${x.id === LS.atual ? ' on' : ''}" data-lista="${x.id}">${esc(x.nome)}<small>${x.itens.filter((i) => i.t).length}</small></button>`).join('') || '<div class="wm-vazio">Nenhuma ainda</div>'}
      <form class="wm-nova" data-form="nova"><input name="nome" type="text" maxlength="40" placeholder="Nova lista: dê um nome e Enter" autocomplete="off"></form>`;
    m.hidden = false;
  }
  function menuMais() {
    const m = $('#wl-menu');
    const minha = listaDoUsuario(LS.atual);
    m.innerHTML = minha
      ? `<form class="wm-nova" data-form="renomear"><input name="nome" type="text" maxlength="40" value="${esc(minha.nome)}" autocomplete="off"></form><button type="button" class="wm-l" data-acao-m="renomear">Renomear</button><button type="button" class="wm-l wm-perigo" data-acao-m="apagar">Apagar a lista</button>`
      : `<button type="button" class="wm-l" data-acao-m="copiar">Copiar para uma lista minha</button>`;
    m.hidden = false;
  }
  function novaLista(nome, itens = []) {
    const x = { id: novoId(), nome: String(nome || 'Minha lista').trim().slice(0, 40) || 'Minha lista', itens };
    LS.listas.push(x); trocarLista(x.id);
    return x;
  }
  $('#wl-sel').addEventListener('click', (ev) => { ev.stopPropagation(); if ($('#wl-menu').hidden) menuListas(); else fecharMenus(); });
  $('#wl-acoes').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-acao]'); if (!b) return;
    ev.stopPropagation();
    const minha = listaDoUsuario(LS.atual);
    if (b.dataset.acao === 'add') { $('#wl-menu').hidden = true; const box = $('#wl-add'); box.hidden = !box.hidden; if (!box.hidden) { $('#wl-add-in').value = ''; $('#wl-add-res').innerHTML = ''; $('#wl-add-in').focus(); } }
    else if (b.dataset.acao === 'divisor' && minha) { minha.itens.push({ s: 'Novo grupo' }); gravarListas(); pintarLista(); renomearDivisor(minha.itens.length - 1); }
    else if (b.dataset.acao === 'mais') { if ($('#wl-menu').hidden) menuMais(); else fecharMenus(); }
  });
  $('#wl-menu').addEventListener('click', (ev) => {
    ev.stopPropagation();
    const l = ev.target.closest('[data-lista]'); if (l) { trocarLista(l.dataset.lista); return; }
    const a = ev.target.closest('[data-acao-m]'); if (!a) return;
    const minha = listaDoUsuario(LS.atual);
    if (a.dataset.acaoM === 'copiar') novaLista(`${nomeDaLista(LS.atual)} (minha)`, papeisPronta(LS.atual).map((t) => ({ t })));
    else if (a.dataset.acaoM === 'renomear') $('#wl-menu [data-form="renomear"] input')?.focus();
    else if (a.dataset.acaoM === 'apagar' && minha && confirm(`Apagar a lista "${minha.nome}"?`)) { LS.listas = LS.listas.filter((x) => x !== minha); trocarLista('ibov'); }
  });
  $('#wl-menu').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target.closest('[data-form]'); const nome = f?.elements.nome.value.trim();
    if (!nome) return;
    if (f.dataset.form === 'nova') novaLista(nome);
    else { const minha = listaDoUsuario(LS.atual); if (minha) { minha.nome = nome.slice(0, 40); gravarListas(); fecharMenus(); pintarTopoLista(); } }
  });
  document.addEventListener('click', (ev) => { if (!ev.target.closest('#wl-menu, #wl-add, #wl-sel, #wl-acoes, #cp-lista-menu, .cp-add')) { $('#wl-menu').hidden = true; $('#cp-lista-menu')?.remove(); } });
  // Adicionar papel: a mesma busca do topo, ficando aberta para somar vários.
  $('#wl-add-in').addEventListener('input', () => {
    const r = PP.buscar($('#wl-add-in').value, 6);
    $('#wl-add-res').innerHTML = r.map((x, i) => `<button type="button" class="wa-l${i === 0 ? ' on' : ''}" data-add="${esc(x.t)}">${PP.logo(x.t, 18)}<b>${esc(x.t)}</b><small>${esc(x.n)}</small></button>`).join('');
  });
  const adicionar = (t) => { const minha = listaDoUsuario(LS.atual); if (!minha || !EMP[t]) return; if (!minha.itens.some((i) => i.t === t)) minha.itens.push({ t }); gravarListas(); pintarLista(); $('#wl-add-in').value = ''; $('#wl-add-res').innerHTML = ''; $('#wl-add-in').focus(); };
  $('#wl-add-in').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { const b = $('#wl-add-res [data-add]'); if (b) adicionar(b.dataset.add); } else if (ev.key === 'Escape') fecharMenus(); });
  $('#wl-add-res').addEventListener('mousedown', (ev) => { const b = ev.target.closest('[data-add]'); if (b) { ev.preventDefault(); adicionar(b.dataset.add); } });
  function renomearDivisor(k) {
    const minha = listaDoUsuario(LS.atual); const el = $(`#wl .wl-sec[data-i="${k}"] .wl-sec-n`);
    if (!minha || !el) return;
    el.innerHTML = `<input class="wl-sec-in" type="text" maxlength="30" value="${esc(minha.itens[k].s)}">`;
    const inp = el.querySelector('input'); inp.focus(); inp.select();
    const fim = (salvar) => { if (salvar && inp.value.trim()) minha.itens[k].s = inp.value.trim().slice(0, 30); gravarListas(); pintarLista(); };
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') fim(true); else if (ev.key === 'Escape') fim(false); });
    inp.addEventListener('blur', () => fim(true));
  }
  $('#wl').addEventListener('click', (ev) => {
    const x = ev.target.closest('[data-del]');
    if (x) { const minha = listaDoUsuario(LS.atual); if (minha) { minha.itens.splice(Number(x.dataset.del), 1); gravarListas(); pintarLista(); } return; }
    const b = ev.target.closest('[data-t]'); if (b) PP.escolher(b.dataset.t);
  });
  $('#wl').addEventListener('dblclick', (ev) => { const s = ev.target.closest('.wl-sec'); if (s) renomearDivisor(Number(s.dataset.i)); });
  // Arrastar para mudar a ordem (papéis e divisores), só nas listas da pessoa.
  $('#wl').addEventListener('dragstart', (ev) => { const it = ev.target.closest('[data-i]'); if (!it) return; arrastando = Number(it.dataset.i); ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', String(arrastando)); it.classList.add('arrasto'); });
  $('#wl').addEventListener('dragover', (ev) => {
    const it = ev.target.closest('[data-i]'); if (arrastando == null || !it) return;
    ev.preventDefault();
    const r = it.getBoundingClientRect(); const depois = ev.clientY > r.top + r.height / 2;
    $$('#wl [data-i]').forEach((x) => x.classList.remove('soltar-antes', 'soltar-depois'));
    it.classList.add(depois ? 'soltar-depois' : 'soltar-antes');
  });
  $('#wl').addEventListener('drop', (ev) => {
    const it = ev.target.closest('[data-i]'); const minha = listaDoUsuario(LS.atual);
    if (arrastando == null || !it || !minha) return;
    ev.preventDefault();
    const alvo = Number(it.dataset.i); const depois = it.classList.contains('soltar-depois');
    const [m] = minha.itens.splice(arrastando, 1);
    let pos = alvo + (depois ? 1 : 0); if (arrastando < pos) pos -= 1;
    minha.itens.splice(pos, 0, m); arrastando = null; gravarListas(); pintarLista();
  });
  $('#wl').addEventListener('dragend', () => { arrastando = null; $$('#wl [data-i]').forEach((x) => x.classList.remove('soltar-antes', 'soltar-depois', 'arrasto')); });
  let pedirNovos = null;

  /* ---------------------------------------------------------------- gráfico */
  // Abre só com o volume (pedido do dono, 24/11/2026): médias e as marcas do Prisma (alvo, 52 semanas, eventos e
  // opções) ficam desligadas até a pessoa ligar.
  const g = new PP.Grafico($('#grafico'), { ind: { mms50: false, mms200: false, mme9: false, mme21: false, alvo: false, faixa52: false, eventos: false, opcoes: false }, aoAbrir: () => { pintarBarra(); pintarDoca(); } });
  const NOMES_TF = { D: 'Uma vela por pregão', S: 'Uma vela por semana', M: 'Uma vela por mês' };
  function pintarBarra() {
    // No BDR, a chave troca o BDR na B3 (R$) pela ação na bolsa de lá (US$), com a vela de hoje ao vivo (pedido do
    // dono, 24/11/2026). Abre sempre no BDR; trocar de papel volta ao BDR. As marcas do Prisma são do papel da B3.
    const e = EMP[PP.papel];
    const fora = g.fonte === 'fora';
    const temOp = !fora && !!g.perfilLinhas;
    const temAlvo = !fora && fin(e?.guia?.alvo);
    const ev = !fora && g.eventos?.length > 0;
    const tg = (k, rot, sw, dica, pode = true) => (pode ? `<button type="button" class="tg${g.ind[k] ? ' on' : ''}" data-k="${k}" title="${esc(dica)}">${sw}${rot}</button>` : '');
    const chave = e?.tipo === 'bdr' && e.us
      ? `<div class="seg seg-fonte" role="group" aria-label="O que o gráfico mostra"><button type="button" data-fonte="b3" class="${fora ? '' : 'on'}" aria-pressed="${!fora}" title="O BDR na B3, em reais">${esc(PP.papel)} <small>R$</small></button><button type="button" data-fonte="fora" class="${fora ? 'on' : ''}" aria-pressed="${fora}" title="A ação ${e.cadastro?.bolsas?.[0] ? `na ${esc(e.cadastro.bolsas[0])}` : 'lá fora'}, em dólares, com a vela de hoje">${esc(e.us)} <small>US$</small></button></div>`
      : '';
    const marcas = [
      tg('alvo', 'Alvo', `<i style="background:${PP.CORES.alvo}"></i>`, 'Preço-alvo da equipe', temAlvo),
      tg('faixa52', '52 sem.', `<i style="background:${PP.CORES.faixa52}"></i>`, 'Máxima e mínima de 52 semanas', !fora),
      tg('eventos', 'Eventos', '<i class="mk" style="background:#e8a23a;color:#0b0d12;width:13px;height:13px;font-size:8px">F</i>', 'Fatos relevantes, resultados, eventos de capital e proventos (CVM e B3)', ev),
      tg('opcoes', 'Opções', `<i style="background:${PP.CORES.call};height:6px;width:6px"></i>`, 'Em aberto por strike no eixo de preço', temOp),
    ].join('');
    $('#barra').innerHTML = `
      ${chave}
      <div class="seg" id="tf">${['D', 'S', 'M'].map((k) => `<button type="button" data-tf="${k}" class="${k === g.tf ? 'on' : ''}" title="${NOMES_TF[k]}">${k}</button>`).join('')}</div>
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
      ${marcas ? `<span class="sep"></span><span class="rot">Prisma</span>${marcas}` : ''}`;
  }
  $('#barra').addEventListener('click', (ev) => {
    const f = ev.target.closest('[data-fonte]');
    if (f) {
      const e = EMP[PP.papel];
      if ((f.dataset.fonte === 'fora') === (g.fonte === 'fora')) return;
      if (f.dataset.fonte === 'fora' && e?.us) g.abrirFora(PP.papel, e.us); else g.abrir(PP.papel);
      pintarBarra();
      return;
    }
    const tf = ev.target.closest('[data-tf]'); if (tf) { g.trocarTf(tf.dataset.tf); pintarBarra(); return; }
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
    const e = EMP[PP.papel]; const der = g.der; const o = der?.opcoes;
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
          <div class="bl-nota">Os oito vencimentos com mais contratos em aberto.${g.fonte === 'fora' ? '' : ` O perfil no gráfico usa o de ${dataDM((g.vencPerfil || v).d)}, o maior.`}</div>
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
  // O nome do papel é o link para a página completa no site; "+ Lista" põe o papel numa lista da pessoa.
  function pintarCabecalho(t) {
    $('#cab').innerHTML = PP.cabecalhoPapel(EMP[t], { link: true });
    const tem = LS.listas.some((x) => x.itens.some((i) => i.t === t));
    $('#cab .cp-chips')?.insertAdjacentHTML('beforeend', `<button type="button" class="cp-chip cp-add${tem ? ' on' : ''}" title="Pôr ${esc(t)} numa lista sua">${tem ? '✓ Na lista' : '+ Lista'}</button>`);
  }
  function menuAddLista(btn) {
    $('#cp-lista-menu')?.remove();
    const t = PP.papel;
    const r = btn.getBoundingClientRect();
    document.body.insertAdjacentHTML('beforeend', `<div class="wl-menu cp-lista-menu" id="cp-lista-menu" style="top:${Math.round(r.bottom + 6)}px;left:${Math.round(r.left)}px">
      <div class="wm-g">${esc(t)} nas suas listas</div>
      ${LS.listas.map((x) => { const tem = x.itens.some((i) => i.t === t); return `<button type="button" class="wm-l${tem ? ' on' : ''}" data-alt="${x.id}"><span>${tem ? '✓ ' : ''}${esc(x.nome)}</span><small>${tem ? 'tirar' : 'pôr'}</small></button>`; }).join('') || '<div class="wm-vazio">Você ainda não tem listas</div>'}
      <form class="wm-nova" data-form="nova-com"><input name="nome" type="text" maxlength="40" placeholder="Nova lista com ${esc(t)}: nome e Enter" autocomplete="off"></form></div>`);
    const m = $('#cp-lista-menu');
    m.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const b = ev.target.closest('[data-alt]'); if (!b) return;
      const x = listaDoUsuario(b.dataset.alt); if (!x) return;
      if (x.itens.some((i) => i.t === t)) x.itens = x.itens.filter((i) => i.t !== t); else x.itens.push({ t });
      gravarListas(); if (x.id === LS.atual) pintarLista(); pintarCabecalho(t); menuAddLista($('#cab .cp-add'));
    });
    m.addEventListener('submit', (ev) => { ev.preventDefault(); const nome = ev.target.elements.nome.value.trim(); if (!nome) return; m.remove(); novaLista(nome, [{ t }]); pintarCabecalho(t); });
  }
  $('#cab').addEventListener('click', (ev) => { const b = ev.target.closest('.cp-add'); if (b) { ev.stopPropagation(); if ($('#cp-lista-menu')) $('#cp-lista-menu').remove(); else menuAddLista(b); } });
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

  // A faixa do topo esmaece no fim só quando não cabe inteira.
  const ajustarFita = () => { const f = $('.pro-topo .fita'); if (f) f.classList.toggle('corta', f.scrollWidth > f.clientWidth + 1); };
  new ResizeObserver(ajustarFita).observe($('.pro-topo'));

  pintarTopoLista(); pintarLista();
  PP.escolher(PP.papelInicial('PETR4'), true);
  pedirNovos = PP.iniciarAoVivo(() => [PP.papel, ...papeisDaLista.slice(0, 40)], () => {
    const t = PP.papel;
    const rolagem = $('.tm-lista .pn-corpo').scrollTop;
    pintarCabecalho(t); pintarLista(); $('.tm-lista .pn-corpo').scrollTop = rolagem;
    pintarTrilho(t);
    g.atualizarVelaDoDia();
    ajustarFita();
    PP.emitir('vivo'); // os painéis do mercado (research/pro-paineis.js) se repintam
  });
  PP.ao('papel', () => setTimeout(pedirNovos, 0));
})();
