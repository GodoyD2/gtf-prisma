/*
 * Prisma Pro · o Terminal, página principal do modo Pro do site (research/pro.html, desde 24/11/2026).
 * Escolhido pelo dono entre três conceitos (Terminal, Mesa, Sala; protótipos em prototipo/modo-pro/): "gostei
 * mais do primeiro, sem dúvidas". O papel no centro: lista à esquerda, o gráfico e a doca embaixo, o raio-x à
 * direita. Os dados e os blocos saem de research/pro-base.js (window.PP); o lugar e o tamanho de cada painel, e os
 * painéis do mercado que a pessoa põe no lugar dos outros, de research/pro-layout.js e research/pro-paineis.js.
 */
(function () {
  // O "Ver como" (modo guardado e ?ver= do link) só vale para administrador logado (26/11/2026): para os demais o
  // modo Trader abre como o site é, e a trava do plano só aparece pelo plano real, logo abaixo.
  const verPedido = () => {
    const q = /[?&]ver=(gratuito|investidor|pro)\b/.exec(location.search);
    try { if (q) localStorage.setItem('prisma.site.ver', q[1]); return q ? q[1] : (localStorage.getItem('prisma.site.ver') || 'pro'); } catch { return q ? q[1] : 'pro'; }
  };
  window.PrismaPlano?.ehAdmin?.().then((a) => { if (a === true && verPedido() !== 'pro') document.getElementById('pro-plano').hidden = false; });
  // Com a cobrança ligada quem decide é o plano real (research/plano.js): o "Ver como" só rebaixa. O link de
  // planos leva a origem do clique (modo Trader) até a compra.
  document.querySelector('#pro-plano a.forte')?.addEventListener('click', () => window.PrismaPlano?.marcarOrigem('trader'));
  window.PrismaPlano?.pronto.then((pl) => {
    if (pl.teto !== 'pro') { document.getElementById('pro-plano').hidden = false; return; }
    // O lado pago chegou depois de o Terminal abrir: repinta o papel aberto e os painéis com ele.
    if (pl.vitrine && window.PP?.papel) { try { window.PP.escolher?.(window.PP.papel, true); window.PP.emitir?.('vivo'); } catch (e) { /* segue como está */ } }
  });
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
        // Papel fora do EMP não sai da lista: FII e ETF só entram depois das listas deles (research/pro-fundos.js), e a lista
        // gravada de novo nesse meio tempo os perderia. Quem não existe mais só não é desenhado.
        j.listas = j.listas.filter((x) => x && x.id && Array.isArray(x.itens)).map((x) => ({ id: String(x.id), nome: String(x.nome || 'Minha lista').slice(0, 40), itens: x.itens.filter((i) => (typeof i.t === 'string' && i.t) || typeof i.s === 'string') }));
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
  const PRONTAS = [['ibov', 'Ibovespa'], ['compra', 'Compras da equipe'], ['bdr', 'BDRs'], ['fii', 'FIIs'], ['etf', 'ETFs'], ['eua', 'ETFs dos EUA'], ['cripto', 'Criptos'], ['altas', 'Maiores variações do dia'], ['carteira', 'Minha Carteira']];
  const listaDoUsuario = (id) => LS.listas.find((x) => x.id === id) || null;
  const nomeDaLista = (id) => listaDoUsuario(id)?.nome || PRONTAS.find(([k]) => k === id)?.[1] || 'Ibovespa';
  if (!listaDoUsuario(LS.atual) && !PRONTAS.some(([k]) => k === LS.atual)) LS.atual = 'ibov';
  const papeisPronta = (id) => (id === 'carteira' ? papeisDaCarteira() : PP.LISTAS[id]?.papeis() || []);
  let papeisDaLista = [];
  let arrastando = null; // posição na lista da pessoa do item que está sendo arrastado
  let noAr = null; // { t, el }: arrasto em curso (t nulo no divisor)
  let listaPendente = false;

  const IC = {
    seta: '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    estrela: '<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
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
  // A lista aberta para os painéis (a Varredura técnica); `lista` avisa quando os papéis dela mudam.
  PP.listaAberta = () => papeisDaLista.slice();
  function pintarLista() {
    // Refazer a lista no meio de um arrasto (preço ao vivo) tiraria da tela a linha que está na mão.
    if (noAr) { listaPendente = true; return; }
    const antes = papeisDaLista.join();
    desenharLista();
    if (papeisDaLista.join() !== antes) PP.emitir('lista');
  }
  function desenharLista() {
    const minha = listaDoUsuario(LS.atual);
    const el = $('#wl');
    if (!minha) {
      papeisDaLista = papeisPronta(LS.atual);
      el.innerHTML = papeisDaLista.length
        ? `<div class="wl-cab"><span></span><span>${papeisDaLista.length} papéis</span><span>1 mês</span><span>Último</span></div>${papeisDaLista.map((t) => PP.linhaLista(t, { sel: t === PP.papel, arrasta: true })).join('')}`
        : `<p class="wl-vazia">${LS.atual === 'carteira' ? 'A Minha Carteira deste navegador está vazia. Monte a sua no site e ela aparece aqui.' : 'Nenhum papel nesta lista.'}</p>`;
      return;
    }
    papeisDaLista = minha.itens.filter((i) => i.t && EMP[i.t]).map((i) => i.t);
    el.innerHTML = minha.itens.length
      ? `<div class="wl-cab"><span></span><span>${papeisDaLista.length} ${papeisDaLista.length === 1 ? 'papel' : 'papéis'}</span><span>1 mês</span><span>Último</span></div>${minha.itens.map((i, k) => (i.t
        ? (EMP[i.t] ? `<div class="wl-it" draggable="true" data-i="${k}">${PP.linhaLista(i.t, { sel: i.t === PP.papel })}<button type="button" class="wl-x" data-del="${k}" title="Tirar ${esc(i.t)} da lista">×</button></div>` : '')
        : `<div class="wl-sec" draggable="true" data-i="${k}"><span class="wl-sec-n" title="Clique duas vezes para renomear">${esc(i.s)}</span><button type="button" class="wl-x" data-del="${k}" title="Tirar o divisor">×</button></div>`)).join('')}`
      : '<p class="wl-vazia">Lista vazia. Use + para adicionar papéis e o botão de divisor para separar a lista em grupos com o nome que quiser, como Ações e BDRs.</p>';
  }
  /** A linha fina do mês dos FIIs e ETFs da lista aberta, que não têm série no pacote do dia. */
  function sparksDaLista() {
    PP.fundos?.sparks(papeisDaLista, (t) => { const sp = $(`#wl .wl-l[data-t="${t}"] .sp`); if (sp) sp.outerHTML = PP.spark(PP.serieDoPacote(t, 23), 54, 22); });
  }
  function trocarLista(id) { LS.atual = id; gravarListas(); fecharMenus(); pintarTopoLista(); pintarLista(); sparksDaLista(); $('.tm-lista .pn-corpo').scrollTop = 0; setTimeout(() => pedirNovos?.(), 0); }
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
  // Arrastar: um papel de qualquer lista solto no gráfico abre ali (14/12/2026, pedido do dono); dentro das listas da
  // pessoa, papéis e divisores mudam de ordem.
  const areaGrafico = $('#p-grafico');
  const limparSoltar = () => $$('#wl [data-i]').forEach((x) => x.classList.remove('soltar-antes', 'soltar-depois'));
  function fimDoArrasto() {
    if (!noAr) return;
    noAr.el.classList.remove('arrasto');
    noAr = null; arrastando = null; limparSoltar();
    areaGrafico.classList.remove('recebe-ja');
    const aviso = $('#solta'); if (aviso) aviso.parentNode.removeChild(aviso);
    if (listaPendente) { listaPendente = false; const c = $('.tm-lista .pn-corpo'); const r = c.scrollTop; pintarLista(); c.scrollTop = r; }
  }
  $('#wl').addEventListener('dragstart', (ev) => {
    const el = ev.target.closest('[draggable="true"]'); if (!el) return;
    fimDoArrasto();
    const t = el.dataset.t || el.querySelector('.wl-l')?.dataset.t || null;
    noAr = { t, el }; arrastando = el.dataset.i == null ? null : Number(el.dataset.i);
    ev.dataTransfer.effectAllowed = 'copyMove';
    ev.dataTransfer.setData('text/plain', t || '');
    // No instante seguinte: o navegador tira a foto da linha agora, e o Chrome cancela o arrasto se a página muda aqui.
    setTimeout(() => {
      if (noAr?.el !== el) return;
      el.classList.add('arrasto');
      if (!t) return;
      areaGrafico.insertAdjacentHTML('beforeend', `<div class="solta" id="solta" aria-hidden="true"><span>${PP.logo(t, 22)}<i>Solte aqui para abrir <b>${esc(t)}</b></i></span></div>`);
    }, 0);
  });
  $('#wl').addEventListener('dragover', (ev) => {
    const it = ev.target.closest('[data-i]'); if (arrastando == null || !it) return;
    ev.preventDefault(); ev.dataTransfer.dropEffect = 'move';
    const r = it.getBoundingClientRect(); const depois = ev.clientY > r.top + r.height / 2;
    limparSoltar();
    it.classList.add(depois ? 'soltar-depois' : 'soltar-antes');
  });
  $('#wl').addEventListener('dragleave', (ev) => { if (!$('#wl').contains(ev.relatedTarget)) limparSoltar(); });
  $('#wl').addEventListener('drop', (ev) => {
    const it = ev.target.closest('[data-i]'); const minha = listaDoUsuario(LS.atual);
    if (arrastando == null || !it || !minha) return;
    ev.preventDefault();
    const de = arrastando; const alvo = Number(it.dataset.i); const depois = it.classList.contains('soltar-depois');
    const [m] = minha.itens.splice(de, 1);
    let pos = alvo + (depois ? 1 : 0); if (de < pos) pos -= 1;
    minha.itens.splice(pos, 0, m); gravarListas(); listaPendente = true; fimDoArrasto();
  });
  const sobreOGrafico = (ev) => { if (!noAr?.t) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; areaGrafico.classList.add('recebe-ja'); };
  areaGrafico.addEventListener('dragenter', sobreOGrafico);
  areaGrafico.addEventListener('dragover', sobreOGrafico);
  areaGrafico.addEventListener('dragleave', (ev) => { if (!areaGrafico.contains(ev.relatedTarget)) areaGrafico.classList.remove('recebe-ja'); });
  areaGrafico.addEventListener('drop', (ev) => { if (!noAr?.t) return; ev.preventDefault(); const { t } = noAr; fimDoArrasto(); PP.escolher(t); });
  document.addEventListener('dragend', fimDoArrasto);
  // Reserva: mouse que se mexe sem botão apertado quer dizer que o arrasto acabou, mesmo sem o dragend.
  document.addEventListener('mousemove', (ev) => { if (noAr && !ev.buttons) fimDoArrasto(); });
  let pedirNovos = null;

  /* ---------------------------------------------------------------- gráfico */
  // O gráfico é o avançado da página da ação (desde 24/11/2026; ver o Grafico em research/pro-base.js): período, médias,
  // indicadores, Log, Ajustar, tela cheia, desenhos e as marcas do Prisma (alvo, 52 semanas, eventos e opções) ficam na
  // barra dele. Abre só com o volume (pedido do dono, 24/11/2026). O papel e a chave do BDR entram na mesma barra.
  // ETF dos EUA e cripto: o preço de hoje vem do Yahoo pelo gráfico (a B3 não os cota), e o topo e a lista acompanham.
  const aoPreco = (t) => {
    if (t !== PP.papel) return;
    const corpo = $('.tm-lista .pn-corpo'); const rolagem = corpo?.scrollTop;
    pintarCabecalho(t); pintarLista(); if (corpo) corpo.scrollTop = rolagem;
  };
  const g = new PP.Grafico($('#grafico'), { aoAbrir: () => { pintarBarra(); pintarDoca(); }, aoPreco });
  const cab = $('#cab'); // sai e volta da página com a barra do gráfico: guardado aqui, não buscado a cada vez
  function pintarBarra() {
    // No BDR, a chave troca o BDR na B3 (R$) pela ação na bolsa de lá (US$), com a vela de hoje ao vivo (pedido do
    // dono, 24/11/2026). Abre sempre no BDR; trocar de papel volta ao BDR. As marcas do Prisma são do papel da B3.
    const e = EMP[PP.papel];
    const fora = g.fonte === 'fora';
    const chave = e?.tipo === 'bdr' && e.us
      ? `<div class="seg seg-fonte" role="group" aria-label="O que o gráfico mostra"><button type="button" data-fonte="b3" class="${fora ? '' : 'on'}" aria-pressed="${!fora}" title="${esc(PP.papel)}: o BDR na B3, em reais">R$</button><button type="button" data-fonte="fora" class="${fora ? 'on' : ''}" aria-pressed="${fora}" title="${esc(e.us)}: a ação ${e.cadastro?.bolsas?.[0] ? `na ${esc(e.cadastro.bolsas[0])}` : 'lá fora'}, em dólares, com a vela de hoje">US$</button></div>`
      : '';
    // Uma linha só (14/12/2026, pedido do dono): o papel (#cab) e a chave R$ | US$ entram no começo da barra do próprio
    // gráfico. O GA.montar refaz a barra a cada papel e a cada troca R$/US$, e o aoAbrir chama esta função depois de
    // cada montagem; sem a barra do gráfico (antes da primeira), o papel fica no #barra.
    const barraGa = $('#grafico .ga-barra');
    const casa = barraGa || $('#barra');
    casa.querySelector(':scope > .seg-fonte')?.remove();
    if (cab.parentNode !== casa) casa.prepend(cab);
    if (chave) cab.insertAdjacentHTML('afterend', chave);
    $('#barra').hidden = !!barraGa;
    ajustarBarra();
  }
  // No #p-grafico, e não no #barra: a chave mora na barra do gráfico.
  $('#p-grafico').addEventListener('click', (ev) => {
    const f = ev.target.closest('.seg-fonte [data-fonte]');
    if (f) {
      const e = EMP[PP.papel];
      if ((f.dataset.fonte === 'fora') === (g.fonte === 'fora')) return;
      if (f.dataset.fonte === 'fora' && e?.us) g.abrirFora(PP.papel, e.us); else g.abrir(PP.papel);
      pintarBarra();
      return;
    }
  });

  // A barra é uma linha só em qualquer largura: aperta um degrau por vez (.ap1 a .ap13 no pro.css) até caber. Mede de
  // novo quando o gráfico muda de largura, o papel troca ou o preço anda.
  const DEGRAUS = 13;
  function ajustarBarra() {
    const b = cab.parentNode;
    if (!b?.classList.contains('ga-barra') || b.classList.contains('escolhendo') || !b.clientWidth) return;
    for (let k = 1; k <= DEGRAUS; k++) b.classList.remove(`ap${k}`);
    const cabe = () => b.lastElementChild.getBoundingClientRect().right <= b.getBoundingClientRect().right - 7;
    for (let k = 1; k <= DEGRAUS && !cabe(); k++) b.classList.add(`ap${k}`);
  }
  new ResizeObserver(ajustarBarra).observe($('#grafico'));
  document.fonts?.ready.then(ajustarBarra);
  // Recolhidos, o clique no período da vez abre os oito na barra, no lugar do resto; escolher, clicar fora ou Esc recolhe.
  const escolhendo = (v) => { $('#grafico .ga-barra')?.classList.toggle('escolhendo', v); if (!v) ajustarBarra(); };
  document.addEventListener('click', (ev) => {
    const aberto = $('#grafico .ga-barra.escolhendo');
    if (!aberto && ev.target instanceof Element && ev.target.closest('#grafico .ap7 [data-ga="periodos"]')) { ev.stopPropagation(); escolhendo(true); return; }
    // Depois do clique: recolher antes mudaria a barra embaixo do ponteiro.
    if (aberto) setTimeout(() => escolhendo(false), 0);
  }, true);
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && $('#grafico .ga-barra.escolhendo')) escolhendo(false); });

  /* ---------------------------------------------------------------- doca */
  const DOCA = [['op', 'Opções'], ['al', 'Aluguel'], ['res', 'Resultados'], ['cvm', 'Comunicados'], ['nt', 'Notícias']];
  let doca = 'op';
  let vencSel = null;
  $('#doca-abas').addEventListener('click', (ev) => { const b = ev.target.closest('[data-d]'); if (!b) return; doca = b.dataset.d; pintarDoca(); });
  $('#doca').addEventListener('click', (ev) => { const b = ev.target.closest('[data-v]'); if (!b) return; vencSel = b.dataset.v; pintarDoca(); });
  function pintarDoca() {
    if (PP.fundos?.ehFundo(EMP[PP.papel])) {
      const r = PP.fundos.doca(EMP[PP.papel], doca);
      doca = r.aba;
      $('#doca-abas').innerHTML = r.abas.map(([k, rot, pode]) => `<button type="button" data-d="${k}" class="${k === doca ? 'on' : ''}"${pode ? '' : ' style="opacity:.35"'}>${rot}</button>`).join('');
      $('#doca-info').textContent = r.info || '';
      $('#doca').innerHTML = r.html;
      return;
    }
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
    if (PP.fundos?.ehFundo(e)) {
      $('#trilho').innerHTML = PP.fundos.trilho(e);
      // O arquivo do FII (informes, imóveis, rendimentos) e as velas chegam depois: pinta de novo, se o papel ainda for este.
      if (!PP.fundos.det(t)) PP.fundos.detalhe(t).then(() => { if (PP.papel === t) { $('#trilho').innerHTML = PP.fundos.trilho(e); pintarDoca(); } });
      return;
    }
    $('#trilho').innerHTML = [PP.blocoEquipe(e), PP.blocoSistema(e), PP.blocoIndicadores(e), PP.blocoFatores(e), PP.blocoRisco(e), PP.blocoProventos(e)].join('');
  }
  // O nome do papel é o link para a página completa no site; "+ Lista" põe o papel numa lista da pessoa.
  function pintarCabecalho(t) {
    cab.innerHTML = PP.cabecalhoPapel(EMP[t]);
    const tem = LS.listas.some((x) => x.itens.some((i) => i.t === t));
    const rotulo = tem ? `${esc(t)} está numa lista sua: mudar` : `Pôr ${esc(t)} numa lista sua`;
    cab.querySelector('.cp-ir')?.insertAdjacentHTML('afterend', `<button type="button" class="cp-add${tem ? ' on' : ''}" title="${rotulo}" aria-label="${rotulo}">${IC.estrela}</button>`);
    ajustarBarra();
  }
  function menuAddLista(btn) {
    $('#cp-lista-menu')?.remove();
    const t = PP.papel;
    const r = btn.getBoundingClientRect();
    // Em tela cheia só aparece o que está dentro do gráfico.
    (document.fullscreenElement || document.body).insertAdjacentHTML('beforeend', `<div class="wl-menu cp-lista-menu" id="cp-lista-menu" style="top:${Math.round(r.bottom + 6)}px;left:${Math.round(r.left)}px">
      <div class="wm-g">${esc(t)} nas suas listas</div>
      ${LS.listas.map((x) => { const tem = x.itens.some((i) => i.t === t); return `<button type="button" class="wm-l${tem ? ' on' : ''}" data-alt="${x.id}"><span>${tem ? '✓ ' : ''}${esc(x.nome)}</span><small>${tem ? 'tirar' : 'pôr'}</small></button>`; }).join('') || '<div class="wm-vazio">Você ainda não tem listas</div>'}
      <form class="wm-nova" data-form="nova-com"><input name="nome" type="text" maxlength="40" placeholder="Nova lista com ${esc(t)}: nome e Enter" autocomplete="off"></form></div>`);
    const m = $('#cp-lista-menu');
    m.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const b = ev.target.closest('[data-alt]'); if (!b) return;
      const x = listaDoUsuario(b.dataset.alt); if (!x) return;
      if (x.itens.some((i) => i.t === t)) x.itens = x.itens.filter((i) => i.t !== t); else x.itens.push({ t });
      gravarListas(); if (x.id === LS.atual) pintarLista(); pintarCabecalho(t); menuAddLista(cab.querySelector('.cp-add'));
    });
    m.addEventListener('submit', (ev) => { ev.preventDefault(); const nome = ev.target.elements.nome.value.trim(); if (!nome) return; m.remove(); novaLista(nome, [{ t }]); pintarCabecalho(t); });
  }
  cab.addEventListener('click', (ev) => { const b = ev.target.closest('.cp-add'); if (b) { ev.stopPropagation(); if ($('#cp-lista-menu')) $('#cp-lista-menu').remove(); else menuAddLista(b); } });
  PP.ao('papel', (t) => {
    pintarCabecalho(t);
    pintarTrilho(t);
    $$('#wl .wl-l').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    const sel = $(`#wl .wl-l[data-t="${t}"]`); if (sel) sel.scrollIntoView({ block: 'nearest' });
    vencSel = null;
    g.abrir(t);
  });
  /*
   * Atalhos do Terminal (25/11/2026, como no TradingView): letra fora de um campo abre a busca de papel já com ela; 1 a 8
   * trocam o período da vela na ordem dos botões do gráfico; ↑ e ↓ andam na lista; ? abre a lista dos atalhos. Por isso
   * o lápis e a escala log, que na página da ação são P e L, aqui são Alt+P e Alt+L (o gráfico abre com atalhosComAlt).
   * D, S e M deixaram de trocar o período: viraram letras de busca (PETR4 começa com P, SANB11 com S).
   */
  const ATALHOS = [
    ['Letras', 'Abrem a busca de papel já com o que foi digitado'],
    ['1 a 8', 'Período da vela: 5min, 15min, 30min, 1h, 4h, D, S e M'],
    ['↑ ↓', 'Papel de cima ou de baixo na lista'],
    ['Arrastar', 'Papel da lista solto no gráfico abre nele'],
    ['/', 'Indicadores, com a busca (mouse sobre o gráfico)'],
    ['Alt+L', 'Escala logarítmica'],
    ['Alt+P', 'Lápis (desenho à mão livre)'],
    ['Alt+T', 'Linha de tendência'],
    ['Alt+H', 'Linha horizontal'],
    ['Alt+F', 'Retração de Fibonacci'],
    ['Alt+N', 'Texto'],
    ['Shift', 'Régua: segure com o mouse no gráfico para medir'],
    ['Delete', 'Apaga o desenho selecionado'],
    ['Cmd+Z / Ctrl+Z', 'Desfaz o último desenho'],
    ['Esc', 'Fecha o que estiver aberto e sai da ferramenta'],
    ['?', 'Esta lista'],
  ];
  function abrirAtalhos() {
    if ($('#atalhos')) { fecharAtalhos(); return; }
    document.body.insertAdjacentHTML('beforeend', `<div class="atalhos-veu" id="atalhos" role="dialog" aria-modal="true" aria-label="Atalhos de teclado"><div class="atalhos-caixa">
      <div class="atalhos-cab"><b>Atalhos de teclado</b><button type="button" class="atalhos-x" data-fechar aria-label="Fechar">×</button></div>
      <dl>${ATALHOS.map(([k, d]) => `<dt><kbd>${esc(k)}</kbd></dt><dd>${esc(d)}</dd>`).join('')}</dl>
      <p class="atalhos-pe">Nenhum atalho vale enquanto se digita num campo.</p></div></div>`);
    const v = $('#atalhos');
    v.addEventListener('click', (ev) => { if (ev.target === v || ev.target.closest('[data-fechar]')) fecharAtalhos(); });
    v.querySelector('[data-fechar]').focus({ preventScroll: true });
  }
  function fecharAtalhos() { const v = $('#atalhos'); if (v) v.parentNode.removeChild(v); }
  $('.pro-topo .topo-dir')?.insertAdjacentHTML('beforeend', '<button type="button" class="tg tg-atalhos" id="btn-atalhos" title="Atalhos de teclado (?)" aria-label="Atalhos de teclado">?</button>');
  $('#btn-atalhos')?.addEventListener('click', (ev) => { ev.stopPropagation(); abrirAtalhos(); });
  const periodosDoGrafico = () => $$('#grafico [data-ga="periodos"] [data-tf]').map((b) => b.dataset.tf);
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && $('#atalhos')) { ev.preventDefault(); ev.stopImmediatePropagation(); fecharAtalhos(); return; }
    if (ev.target instanceof Element && ev.target.closest('input, textarea, select, [contenteditable]')) return;
    if (document.body.classList.contains('editando') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === '?') { ev.preventDefault(); abrirAtalhos(); return; }
    if ($('#atalhos')) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const i = papeisDaLista.indexOf(PP.papel);
      const j = Math.max(0, Math.min(papeisDaLista.length - 1, (i < 0 ? -1 : i) + (ev.key === 'ArrowDown' ? 1 : -1)));
      if (papeisDaLista[j]) { ev.preventDefault(); PP.escolher(papeisDaLista[j]); }
    } else if (/^[1-8]$/.test(ev.key)) {
      const tf = periodosDoGrafico()[Number(ev.key) - 1];
      if (tf) { ev.preventDefault(); g.trocarTf(tf); pintarBarra(); }
    } else if (/^\p{L}$/u.test(ev.key)) {
      // A letra vai para a busca, e o gráfico (que escuta depois) não a recebe.
      const inp = $('#busca');
      if (!inp) return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      inp.value = ev.key; inp.focus(); inp.setSelectionRange(1, 1);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  // A faixa do topo esmaece no fim só quando não cabe inteira.
  const ajustarFita = () => { const f = $('.pro-topo .fita'); if (f) f.classList.toggle('corta', f.scrollWidth > f.clientWidth + 1); };
  new ResizeObserver(ajustarFita).observe($('.pro-topo'));

  const pedido = PP.papelPedido();
  pintarTopoLista(); pintarLista();
  if (pedido && EMP[pedido]) PP.escolher(pedido, true);
  const semPapel = () => { if (!PP.papel) PP.escolher(pedido && EMP[pedido] ? pedido : 'PETR4', true); };
  if (PP.fundos) {
    PP.fundos.carregar().then(() => { const rolagem = $('.tm-lista .pn-corpo').scrollTop; pintarLista(); sparksDaLista(); $('.tm-lista .pn-corpo').scrollTop = rolagem; semPapel(); });
    setTimeout(semPapel, 4000); // as listas dos fundos demoram: o Trader não fica sem papel
  } else semPapel();
  sparksDaLista();
  pedirNovos = PP.iniciarAoVivo(() => [PP.papel, ...papeisDaLista.slice(0, 40), ...(PP.papeisDosPaineis?.() || [])], () => {
    const t = PP.papel;
    const rolagem = $('.tm-lista .pn-corpo').scrollTop;
    pintarCabecalho(t); pintarLista(); $('.tm-lista .pn-corpo').scrollTop = rolagem;
    pintarTrilho(t);
    g.atualizarVelaDoDia();
    ajustarFita();
    PP.emitir('vivo'); // os painéis do mercado (research/pro-paineis.js) se repintam
  });
  PP.ao('papel', () => setTimeout(pedirNovos, 0));
  PP.ao('layout', () => setTimeout(pedirNovos, 0)); // painel que entrou pode pedir papéis que a lista não tem
})();
