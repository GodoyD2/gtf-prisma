/*
 * Prisma Pro · o layout do Terminal, montado pela pessoa (research/pro.html). Pedido do dono em 24/11/2026: "dar
 * liberdade pro usuário ajustar o tamanho das features, largura, comprimento, como também trocar features que ele não
 * queira, por outras". O Terminal é uma fila de colunas e cada coluna é uma pilha de painéis:
 *   - as divisórias entre colunas e entre painéis se arrastam sempre (com o foco nelas, as setas do teclado também);
 *   - o botão Layout, no topo, abre a edição: trocar um painel por outro, pôr outro embaixo, mover para os lados e para
 *     cima e para baixo, tirar, abrir coluna nova e voltar ao padrão;
 *   - o gráfico fica sempre (não sai nem é trocado, só muda de lugar) e a coluna dele é a que estica com a janela. As
 *     outras colunas guardam a largura em pixels; dentro de cada coluna, cada painel guarda a fração da altura.
 * Os painéis que dá para pôr são os quatro do Terminal e os de research/pro-paineis.js (PP.PAINEIS).
 * Fica no navegador (`prisma.site.pro.layout`, versão 1): layout de versão mais nova, gravado por outra página, não é
 * lido nem sobrescrito. Sem nada gravado vale o padrão, que é o Terminal publicado em 24/11/2026. Layout gravado que
 * não cabe na janela (montado num monitor maior) dá lugar ao padrão, sem ser apagado, e volta quando a janela crescer;
 * se a pessoa mexer no padrão nessa hora, o que está na tela passa a ser o gravado (o aviso diz isso).
 */
(function (raiz) {
  'use strict';
  const PP = raiz.PP;
  if (!PP) return;
  const { $, $$, esc } = PP;
  const CHAVE = 'prisma.site.pro.layout';
  const NUCLEO = [
    { id: 'lista', nome: 'Listas', desc: 'O Ibovespa, as compras da equipe, os BDRs e as listas que você monta, com divisores.', minW: 220, minH: 200 },
    { id: 'grafico', nome: 'Gráfico do papel', desc: 'Fica sempre na tela: dá para mudar o tamanho e o lugar.', minW: 420, minH: 260, fixo: true },
    { id: 'doca', nome: 'Opções, aluguel e resultados', desc: 'A grade de opções, o aluguel, os resultados, os comunicados e as notícias do papel.', minW: 420, minH: 160 },
    { id: 'raiox', nome: 'Raio-x do papel', desc: 'A visão da equipe, o Sistema de valor, os indicadores, os fatores, o risco e os proventos.', minW: 280, minH: 220 },
  ];
  const CATALOGO = new Map([...NUCLEO, ...(PP.PAINEIS || [])].map((x) => [x.id, x]));
  const def = (id) => CATALOGO.get(id);
  const MAX_COLS = 6;
  const MAX_ITENS = 5;
  const SP = 6; // divisória e margem do Terminal, em px
  const PASSO = 16; // setas do teclado numa divisória (Shift: 4 vezes)
  const IC = {
    grade: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="7" height="16" rx="1.6" fill="none" stroke="currentColor" stroke-width="2"/><rect x="13" y="4" width="8" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="2"/><rect x="13" y="14" width="8" height="6" rx="1.6" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    trocar: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mais: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    x: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    esq: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    dir: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    cima: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14.5 6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    baixo: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9.5 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    coluna: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="10" height="16" rx="1.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M19 8v8M15 12h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  };

  let tm = null;
  let estoque = null;
  let L = null; // o layout na tela
  let salvo = null; // o gravado neste navegador (ou null)
  let usandoSalvo = false;
  let naoGravar = false;
  let editando = false;
  let arraste = null;

  const clone = (x) => JSON.parse(JSON.stringify(x));
  const temGrafico = (c) => c.itens.some((x) => x.id === 'grafico');
  const minWCol = (c) => Math.max(...c.itens.map((x) => def(x.id).minW));
  const normalizar = (c) => {
    const s = c.itens.reduce((a, it) => a + (it.h > 0 ? it.h : 0), 0);
    c.itens.forEach((it) => { it.h = s > 0 && it.h > 0 ? it.h / s : 1 / c.itens.length; });
  };

  /** O Terminal publicado: lista, gráfico com a doca embaixo e o raio-x, nas medidas que ele tinha no CSS. */
  function padrao() {
    const estreita = innerWidth <= 1600;
    const alt = (tm?.clientHeight || innerHeight - 46) - 2 * SP - SP;
    const doca = innerHeight <= 960 ? 262 : 300;
    const hd = Math.min(0.45, Math.max(0.2, doca / Math.max(1, alt)));
    return {
      v: 1,
      cols: [
        { w: estreita ? 250 : 276, itens: [{ id: 'lista', h: 1 }] },
        { w: 0, itens: [{ id: 'grafico', h: 1 - hd }, { id: 'doca', h: hd }] },
        { w: estreita ? 330 : 356, itens: [{ id: 'raiox', h: 1 }] },
      ],
    };
  }

  /** Lê o gravado; painel que não existe mais sai, coluna vazia sai, e sem o gráfico o gravado não vale. */
  function ler() {
    try {
      const j = JSON.parse(localStorage.getItem(CHAVE) || 'null');
      if (!j) return null;
      if (j.v > 1) { naoGravar = true; return null; }
      if (j.v !== 1 || !Array.isArray(j.cols)) return null;
      const vistos = new Set();
      const cols = j.cols.slice(0, MAX_COLS).map((c) => {
        const itens = (Array.isArray(c?.itens) ? c.itens : []).slice(0, MAX_ITENS)
          .filter((it) => it && def(it.id) && !vistos.has(it.id) && vistos.add(it.id))
          .map((it) => ({ id: it.id, h: Number.isFinite(it.h) && it.h > 0 ? it.h : 1 }));
        return { w: Number.isFinite(c?.w) ? Math.max(0, Math.min(4000, Math.round(c.w))) : 0, itens };
      }).filter((c) => c.itens.length);
      if (cols.filter(temGrafico).length !== 1) return null;
      cols.forEach((c) => { normalizar(c); if (!temGrafico(c)) c.w = Math.max(minWCol(c), c.w || 0); });
      return { v: 1, cols };
    } catch { return null; }
  }
  function gravar() {
    salvo = clone(L);
    usandoSalvo = true;
    if (naoGravar) return;
    try {
      localStorage.setItem(CHAVE, JSON.stringify({ v: 1, cols: L.cols.map((c) => ({ w: Math.round(c.w || 0), itens: c.itens.map((it) => ({ id: it.id, h: Number(it.h.toFixed(4)) })) })) }));
    } catch { /* sem armazenamento: o layout vale só nesta visita */ }
  }

  /** Diz o que não cabe na janela: 'largura', 'altura' ou nada. */
  function naoCabe(x) {
    const W = tm.clientWidth - 2 * SP; const H = tm.clientHeight - 2 * SP;
    if (W <= 0 || H <= 0) return 'largura';
    if (x.cols.reduce((s, c) => s + minWCol(c), 0) + SP * (x.cols.length - 1) > W) return 'largura';
    if (x.cols.some((c) => c.itens.reduce((s, it) => s + def(it.id).minH, 0) + SP * (c.itens.length - 1) > H)) return 'altura';
    return '';
  }

  /* ---------------------------------------------------------------- montagem */
  function painel(id) {
    let el = document.getElementById(`p-${id}`);
    if (!el) {
      const d = def(id);
      if (!d?.criar) return null;
      try { el = d.criar(); } catch (err) { console.error(err); return null; }
      estoque.appendChild(el);
    }
    return el;
  }
  function divisoria(tipo, i, j) {
    const d = document.createElement('div');
    d.className = tipo === 'v' ? 'sp-v' : 'sp-h';
    d.dataset.i = i;
    if (tipo === 'h') d.dataset.j = j;
    d.tabIndex = 0;
    d.setAttribute('role', 'separator');
    d.setAttribute('aria-orientation', tipo === 'v' ? 'vertical' : 'horizontal');
    d.title = tipo === 'v' ? 'Arraste para mudar a largura' : 'Arraste para mudar a altura';
    return d;
  }
  function estiloColuna(col, c) {
    const flex = temGrafico(c);
    const mw = minWCol(c);
    col.classList.toggle('tm-col-flex', flex);
    col.style.minWidth = `${mw}px`;
    col.style.flex = flex ? '1 1 0px' : `0 1 ${Math.max(mw, c.w || 0)}px`;
  }
  function montar() {
    const usados = new Set();
    const frag = document.createDocumentFragment();
    L.cols.forEach((c, i) => {
      if (i) frag.appendChild(divisoria('v', i - 1));
      const col = document.createElement('div');
      col.className = 'tm-col';
      col.dataset.i = i;
      estiloColuna(col, c);
      c.itens = c.itens.filter((it) => painel(it.id));
      c.itens.forEach((it, j) => {
        if (j) col.appendChild(divisoria('h', i, j - 1));
        const el = painel(it.id);
        el.style.flex = `${it.h} 1 0px`;
        el.style.minHeight = `${def(it.id).minH}px`;
        col.appendChild(el);
        usados.add(it.id);
      });
      frag.appendChild(col);
    });
    $$('[data-painel]', tm).forEach((el) => { if (!usados.has(el.dataset.painel)) estoque.appendChild(el); });
    tm.replaceChildren(frag);
    pintarEdicao();
    PP.emitir('layout');
  }
  /** Antes de mudar a estrutura: a largura de cada coluna como está na tela (a do gráfico vale se ele sair dela). */
  function medir() {
    $$(':scope > .tm-col', tm).forEach((col, i) => { if (L.cols[i]) L.cols[i].w = Math.round(col.getBoundingClientRect().width); });
  }
  /** Aplica um layout novo se ele cabe; senão, avisa o porquê e deixa como estava. */
  function aplicar(x) {
    const falta = naoCabe(x);
    if (falta) {
      avisar(falta === 'largura' ? 'Não cabe nesta janela: estreite uma coluna ou tire um painel antes.' : 'Não cabe mais um painel nesta coluna: tire um ou use outra coluna.');
      return false;
    }
    L = x; montar(); gravar();
    return true;
  }

  /* ---------------------------------------------------------------- divisórias */
  /**
   * Começa a mexer numa divisória: devolve a função que recebe o deslocamento em px desde o começo e diz se algo
   * mudou. Só se grava o que mudou: um clique sem arrastar não transforma o padrão num layout gravado.
   */
  function comecar(d) {
    const cols = $$(':scope > .tm-col', tm);
    const i = Number(d.dataset.i);
    if (d.classList.contains('sp-v')) {
      const a = cols[i]; const b = cols[i + 1]; const ca = L.cols[i]; const cb = L.cols[i + 1];
      if (!a || !b || !ca || !cb) return null;
      const wa = a.getBoundingClientRect().width; const wb = b.getBoundingClientRect().width;
      const fa = temGrafico(ca); const fb = temGrafico(cb);
      const lo = minWCol(ca) - wa; const hi = wb - minWCol(cb);
      return (dx) => {
        const x = Math.max(lo, Math.min(hi, dx));
        if (!fa) { ca.w = Math.round(wa + x); estiloColuna(a, ca); }
        if (!fb) { cb.w = Math.round(wb - x); estiloColuna(b, cb); }
        return Math.round(x) !== 0;
      };
    }
    const j = Number(d.dataset.j);
    const c = L.cols[i]; const col = cols[i];
    if (!c || !col) return null;
    const els = $$(':scope > [data-painel]', col);
    const hs = els.map((e) => e.getBoundingClientRect().height);
    if (!els[j] || !els[j + 1]) return null;
    const lo = def(c.itens[j].id).minH - hs[j]; const hi = hs[j + 1] - def(c.itens[j + 1].id).minH;
    return (dy) => {
      const y = Math.max(lo, Math.min(hi, dy));
      const novo = hs.slice(); novo[j] += y; novo[j + 1] -= y;
      const soma = novo.reduce((s, h) => s + h, 0) || 1;
      c.itens.forEach((it, k) => { it.h = novo[k] / soma; els[k].style.flex = `${it.h} 1 0px`; });
      return Math.round(y) !== 0;
    };
  }
  function ligarDivisorias() {
    tm.addEventListener('pointerdown', (ev) => {
      const d = ev.target.closest('.sp-v, .sp-h');
      if (!d || ev.button !== 0) return;
      const mover = comecar(d);
      if (!mover) return;
      ev.preventDefault();
      d.setPointerCapture?.(ev.pointerId);
      const v = d.classList.contains('sp-v');
      arraste = { d, v, mover, x0: ev.clientX, y0: ev.clientY, mudou: false };
      d.classList.add('on');
      document.body.classList.add(v ? 'arrasta-v' : 'arrasta-h');
    });
    tm.addEventListener('pointermove', (ev) => { if (arraste) arraste.mudou = arraste.mover(arraste.v ? ev.clientX - arraste.x0 : ev.clientY - arraste.y0); });
    const soltar = () => {
      if (!arraste) return;
      arraste.d.classList.remove('on');
      document.body.classList.remove('arrasta-v', 'arrasta-h');
      const mudou = arraste.mudou;
      arraste = null;
      if (mudou) gravar();
    };
    tm.addEventListener('pointerup', soltar);
    tm.addEventListener('pointercancel', soltar);
    tm.addEventListener('lostpointercapture', soltar);
    tm.addEventListener('keydown', (ev) => {
      const d = ev.target.closest?.('.sp-v, .sp-h');
      if (!d) return;
      const v = d.classList.contains('sp-v');
      const k = { ArrowLeft: v ? -1 : 0, ArrowRight: v ? 1 : 0, ArrowUp: v ? 0 : -1, ArrowDown: v ? 0 : 1 }[ev.key];
      if (!k) return;
      ev.preventDefault(); ev.stopPropagation();
      const mover = comecar(d);
      if (mover && mover(k * PASSO * (ev.shiftKey ? 4 : 1))) gravar();
    });
  }

  /* ---------------------------------------------------------------- edição */
  function livres() {
    const usados = new Set(L.cols.flatMap((c) => c.itens.map((x) => x.id)));
    return [...CATALOGO.values()].filter((d) => !d.fixo && !usados.has(d.id));
  }
  function pintarEdicao() {
    $$('.ed').forEach((e) => e.remove());
    if (!editando) return;
    const ult = L.cols.length - 1;
    L.cols.forEach((c, i) => c.itens.forEach((it, j) => {
      const el = document.getElementById(`p-${it.id}`); const d = def(it.id);
      if (!el || !d) return;
      const so = c.itens.length === 1;
      const esq = i > 0 || (!so && L.cols.length < MAX_COLS);
      const dir = i < ult || (!so && L.cols.length < MAX_COLS);
      el.insertAdjacentHTML('beforeend', `<div class="ed" data-i="${i}" data-j="${j}">
        <div class="ed-n">${esc(d.nome)}</div>
        <div class="ed-d">${esc(d.desc)}</div>
        <div class="ed-bts">
          ${d.fixo ? '' : `<button type="button" class="ed-b" data-op="trocar" title="Pôr outro painel no lugar deste">${IC.trocar}<span>Trocar</span></button>`}
          <button type="button" class="ed-b" data-op="embaixo" title="Dividir o espaço deste painel com outro, embaixo"${c.itens.length >= MAX_ITENS ? ' disabled' : ''}>${IC.mais}<span>Pôr embaixo</span></button>
          ${d.fixo ? '' : `<button type="button" class="ed-b ed-tirar" data-op="tirar" title="Tirar da tela (dá para pôr de volta depois)">${IC.x}<span>Tirar</span></button>`}
        </div>
        <div class="ed-mov" role="group" aria-label="Mudar de lugar">
          <button type="button" class="ed-s" data-op="esq" title="${i > 0 ? 'Para a coluna da esquerda' : 'Para uma coluna nova, à esquerda'}"${esq ? '' : ' disabled'}>${IC.esq}</button>
          <button type="button" class="ed-s" data-op="cima" title="Para cima"${j > 0 ? '' : ' disabled'}>${IC.cima}</button>
          <button type="button" class="ed-s" data-op="baixo" title="Para baixo"${j < c.itens.length - 1 ? '' : ' disabled'}>${IC.baixo}</button>
          <button type="button" class="ed-s" data-op="dir" title="${i < ult ? 'Para a coluna da direita' : 'Para uma coluna nova, à direita'}"${dir ? '' : ' disabled'}>${IC.dir}</button>
        </div>
      </div>`);
    }));
  }
  function fecharCatalogo() { $('#ed-menu')?.remove(); }
  /** O cardápio de painéis que ainda não estão na tela, preso ao botão que o abriu. */
  function abrirCatalogo(ancora, titulo, escolher) {
    fecharCatalogo();
    const r = ancora.getBoundingClientRect();
    const op = livres();
    const m = document.createElement('div');
    m.className = 'ed-menu'; m.id = 'ed-menu';
    m.innerHTML = `<div class="wm-g">${esc(titulo)}</div>${op.map((d) => `<button type="button" class="ed-op" data-id="${d.id}"><b>${esc(d.nome)}</b><small>${esc(d.desc)}</small></button>`).join('') || '<div class="wm-vazio">Todos os painéis já estão na tela. Tire um para pôr outro.</div>'}`;
    document.body.appendChild(m);
    const w = m.offsetWidth;
    m.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left)))}px`;
    // Abaixo do botão se couber; senão, do lado com mais espaço, rolando por dentro.
    const embaixo = innerHeight - r.bottom - 14; const emCima = r.top - 14;
    const h = m.offsetHeight;
    const abaixo = h <= embaixo || embaixo >= emCima;
    m.style.maxHeight = `${Math.round(Math.max(160, Math.min(h, abaixo ? embaixo : emCima)))}px`;
    m.style.top = `${Math.round(abaixo ? r.bottom + 6 : Math.max(8, r.top - 6 - m.offsetHeight))}px`;
    m.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const b = ev.target.closest('[data-id]');
      if (b) { fecharCatalogo(); escolher(b.dataset.id); }
    });
  }
  /** As mudanças de estrutura, sempre sobre uma cópia, que só vale se couber na janela. */
  function operar(op, i, j, id) {
    medir();
    const x = clone(L);
    const c = x.cols[i];
    if (!c) return;
    if (op === 'trocar') {
      c.itens[j].id = id;
      c.w = Math.max(c.w || 0, minWCol(c));
    } else if (op === 'embaixo') {
      const it = c.itens[j];
      it.h /= 2;
      c.itens.splice(j + 1, 0, { id, h: it.h });
      c.w = Math.max(c.w || 0, minWCol(c));
    } else if (op === 'tirar') {
      c.itens.splice(j, 1);
      if (!c.itens.length) x.cols.splice(i, 1); else normalizar(c);
    } else if (op === 'cima' || op === 'baixo') {
      const k = op === 'cima' ? j - 1 : j + 1;
      if (!c.itens[k]) return;
      [c.itens[j], c.itens[k]] = [c.itens[k], c.itens[j]];
    } else if (op === 'esq' || op === 'dir') {
      const [it] = c.itens.splice(j, 1);
      const k = op === 'esq' ? i - 1 : i + 1;
      let larguraDoDestino = null;
      if (x.cols[k]) {
        const dest = x.cols[k];
        larguraDoDestino = dest.w;
        it.h = 1 / dest.itens.length;
        dest.itens.push(it); normalizar(dest);
        dest.w = Math.max(dest.w || 0, minWCol(dest));
      } else {
        x.cols.splice(op === 'esq' ? 0 : x.cols.length, 0, { w: Math.max(def(it.id).minW, 300), itens: [{ id: it.id, h: 1 }] });
      }
      if (!c.itens.length) x.cols.splice(x.cols.indexOf(c), 1);
      else {
        normalizar(c);
        // O gráfico leva com ele a coluna que estica. A que fica guardava a largura da tela inteira (medir), e
        // ficaria larga demais: passa a ter a do destino, ou 360 px quando ele foi para uma coluna nova.
        if (it.id === 'grafico') c.w = Math.max(minWCol(c), larguraDoDestino || 360);
      }
    }
    aplicar(x);
  }
  function novaColuna(id) {
    medir();
    const x = clone(L);
    if (x.cols.length >= MAX_COLS) { avisar(`O Terminal vai até ${MAX_COLS} colunas.`); return; }
    x.cols.push({ w: Math.max(def(id).minW, 320), itens: [{ id, h: 1 }] });
    aplicar(x);
  }
  function restaurar() {
    if (!confirm('Voltar ao layout padrão? O que você montou neste navegador será apagado.')) return;
    salvo = null; usandoSalvo = false;
    try { if (!naoGravar) localStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ }
    L = padrao(); montar();
  }
  function barraDeEdicao() {
    let b = $('#ed-barra');
    if (!editando) { b?.remove(); return; }
    if (b) return;
    document.body.insertAdjacentHTML('beforeend', `<div class="ed-barra" id="ed-barra" role="toolbar" aria-label="Editar o layout">
      <span class="ed-barra-t">${IC.grade}<b>Editando o layout</b><span>Arraste as divisórias para mudar largura e altura</span></span>
      <button type="button" class="ed-b" data-acao="coluna">${IC.coluna}<span>Nova coluna</span></button>
      <button type="button" class="ed-b" data-acao="padrao">Voltar ao padrão</button>
      <button type="button" class="ed-b ed-ok" data-acao="ok">Concluir</button>
    </div>`);
    b = $('#ed-barra');
    b.addEventListener('click', (ev) => {
      const a = ev.target.closest('[data-acao]'); if (!a) return;
      ev.stopPropagation();
      if (a.dataset.acao === 'ok') alternarEdicao(false);
      else if (a.dataset.acao === 'padrao') restaurar();
      else if (a.dataset.acao === 'coluna') {
        if ($('#ed-menu')) { fecharCatalogo(); return; }
        abrirCatalogo(a, 'Nova coluna, à direita, com', novaColuna);
      }
    });
  }
  function alternarEdicao(ligar = !editando) {
    editando = !!ligar;
    document.body.classList.toggle('editando', editando);
    $('#btn-layout')?.classList.toggle('on', editando);
    $('#btn-layout')?.setAttribute('aria-pressed', String(editando));
    fecharCatalogo();
    barraDeEdicao();
    pintarEdicao();
  }
  function ligarEdicao() {
    tm.addEventListener('click', (ev) => {
      const b = ev.target.closest('.ed [data-op]');
      if (!b || b.disabled) return;
      ev.stopPropagation();
      const box = b.closest('.ed'); const i = Number(box.dataset.i); const j = Number(box.dataset.j);
      const op = b.dataset.op;
      if (op === 'trocar' || op === 'embaixo') {
        if ($('#ed-menu')) { fecharCatalogo(); return; }
        abrirCatalogo(b, op === 'trocar' ? `Trocar ${def(L.cols[i].itens[j].id).nome} por` : 'Pôr embaixo', (id) => operar(op, i, j, id));
      } else operar(op, i, j);
    });
    document.addEventListener('click', (ev) => { if (!ev.target.closest('#ed-menu')) fecharCatalogo(); });
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !editando) return;
      if ($('#ed-menu')) fecharCatalogo(); else alternarEdicao(false);
    });
  }

  /* ---------------------------------------------------------------- aviso */
  // Mexer no padrão enquanto o gravado não cabe grava por cima dele (o que está na tela é o que fica).
  const AVISO_NAO_CABE = 'O layout que você montou não cabe nesta janela, então ficou o padrão. Ele volta numa janela maior, se você não mexer neste.';
  let avisoEm = null;
  function avisar(txt) {
    let a = $('#ed-aviso');
    if (!a) { a = document.createElement('div'); a.id = 'ed-aviso'; a.className = 'ed-aviso'; a.setAttribute('role', 'status'); document.body.appendChild(a); }
    a.textContent = txt; a.hidden = false;
    clearTimeout(avisoEm); avisoEm = setTimeout(() => { a.hidden = true; }, 5500);
  }

  /* ---------------------------------------------------------------- início */
  function escolherLayout() {
    const usar = !!salvo && !naoCabe(salvo);
    return { usar, x: usar ? clone(salvo) : padrao() };
  }
  function iniciar() {
    tm = $('#tm'); estoque = $('#estoque');
    if (!tm || !estoque) return;
    salvo = ler();
    const e = escolherLayout();
    L = e.x; usandoSalvo = e.usar;
    montar();
    if (salvo && !usandoSalvo && tm.clientWidth) avisar(AVISO_NAO_CABE);
    ligarDivisorias();
    ligarEdicao();
    const dir = $('.pro-topo .topo-dir');
    dir?.insertAdjacentHTML('afterbegin', `<button type="button" class="tg tg-lay" id="btn-layout" aria-pressed="false" title="Mudar o tamanho e o lugar dos painéis, e trocar um painel por outro">${IC.grade}<span>Layout</span></button>`);
    $('#btn-layout')?.addEventListener('click', (ev) => { ev.stopPropagation(); alternarEdicao(); });
    // Janela que muda de tamanho: o padrão acompanha as medidas, e o gravado entra ou sai conforme couber.
    let espera = null;
    addEventListener('resize', () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        if (arraste || !tm.clientWidth) return;
        const n = escolherLayout();
        if (n.usar === usandoSalvo && (n.usar || JSON.stringify(n.x) === JSON.stringify(L))) return;
        if (usandoSalvo && !n.usar) avisar(AVISO_NAO_CABE);
        L = n.x; usandoSalvo = n.usar; montar();
      }, 220);
    });
  }

  PP.layout = { iniciar, alternarEdicao, get editando() { return editando; } };
})(window);
