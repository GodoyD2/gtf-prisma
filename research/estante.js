/* Estante de relatórios na página inicial do site (research/, desde 24/11/2026). Pedido do dono: "na página principal,
 * precisamos produzir alguma área, perto do início, que tenha um atalho pros nossos relatórios. Como por exemplo o
 * stock guide, guias setoriais". Dos três cenários do protótipo (prototipo/relatorios-home/, fora do git), ele escolheu
 * o primeiro, a estante.
 *
 * - Uma capa por relatório: Guia de Ações e Guia de BDRs (mês e cobertura do pacote do dia), guias setoriais, carteiras
 *   recomendadas e a abertura ou o fechamento mais recente.
 * - Cada relatório tem a sua tinta e o seu desenho (research/capas-arte.js, desde 27/11/2026): as capas dos dois guias
 *   eram o mesmo livro com outra cor, e o dono achou "muito genérico e igual um ao outro". Sem o arquivo da arte, a
 *   capa sai só com o texto.
 * - Guias setoriais abrem #/setores quando a página existe (deps.setores); sem ela, "Em breve", sem link (clicar e cair
 *   em outra página enganaria).
 * - O selo "Assinantes" só aparece para quem vê como Visitante (body.gratuito), como o resto da trava do site.
 * - Tudo sai do window.PRISMA, já carregado: nada é buscado na rede. As capas são decoração (aria-hidden); o texto
 *   embaixo de cada uma é o que se lê.
 */
(function (raiz) {
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const escPadrao = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const dm = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
  const extenso = (d) => (d ? `${Number(d.slice(8, 10))} de ${MESES[Number(d.slice(5, 7)) - 1]}` : '');
  // "Novembro 2026" -> "nov · 2026", o canto da capa.
  const mesCurto = (m) => (m ? `${m.slice(0, 3)} · ${m.slice(-4)}` : '');
  const nf = new Intl.NumberFormat('pt-BR');
  // O símbolo da marca (research/marca): o T, a barra a 64° e o L.
  const TL = '<svg class="est-tl" viewBox="0 0 103.14 120" aria-hidden="true"><path d="M0 0H53.94V8.94H32.04V66H21.9V8.94H0Z"/><path class="b" d="M15.16 120L22.95 120L81.48 0L73.69 0Z"/><path d="M64.59 54H68.61V116.36H103.14V120H64.59Z"/></svg>';
  // A marca no alto da capa dos relatórios, e a arte de cada um (research/capas-arte.js).
  const MARCA = '<svg class="est-capa-marca" viewBox="0 0 103.14 120" aria-hidden="true"><path d="M0 0H53.94V8.94H32.04V66H21.9V8.94H0Z"/><path class="b" d="M15.16 120L22.95 120L81.48 0L73.69 0Z"/><path d="M64.59 54H68.61V116.36H103.14V120H64.59Z"/></svg>';
  const ARTE_DE = { guia: 'acoes', bdrs: 'bdrs', setor: 'setores' };
  const SETA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const CADEADO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" width="11" height="11" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

  const diaSeguinte = (d) => { const [a, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(a, m - 1, dd + 1)).toISOString().slice(0, 10); };
  /**
   * O post da vez, com a regra do carrossel da home (slidesDaHome no app.js): a abertura do dia seguinte sai na véspera,
   * à noite, com a data de amanhã; até as 7h de amanhã quem vale é o fechamento de hoje. `agora` é { dia, min } em São
   * Paulo; sem ele, o mais novo.
   */
  function postDaVez(posts, agora) {
    const ord = (posts || []).filter((p) => p && p.id && p.data).slice().sort((a, b) => `${b.data} ${b.hora || ''}`.localeCompare(`${a.data} ${a.hora || ''}`));
    const fech = ord.find((p) => /fechamento/i.test(p.tipo || '')); const aber = ord.find((p) => /abertura/i.test(p.tipo || ''));
    if (agora && fech && aber && `${aber.data} ${aber.hora || ''}` > `${fech.data} ${fech.hora || ''}`
      && (agora.dia === fech.data || (agora.dia === diaSeguinte(fech.data) && agora.min < 7 * 60))) return fech;
    return ord[0] || null;
  }

  /** Os relatórios da estante, com o que o pacote do dia diz de cada um. Relatório sem dado nenhum fica de fora. */
  function itens(P, agora, op) {
    P = P || {};
    const comRec = Object.values(P.empresas || {}).filter((e) => e && e.guia && e.guia.rec);
    const acoes = comRec.filter((e) => e.guia.livro !== 'bdrs');
    const bdrs = comRec.filter((e) => e.guia.livro === 'bdrs');
    const compras = acoes.filter((e) => e.guia.rec === 'compra').length;
    const setores = Object.entries(acoes.reduce((m, e) => { if (e.guia.faixa) m[e.guia.faixa] = (m[e.guia.faixa] || 0) + 1; return m; }, {}))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const guia = P.guia || {}; const guiaB = P.guiaBdrs || {};
    const nAcoes = guia.cobertas || acoes.length; const nBdrs = guiaB.cobertas || bdrs.length;
    const mes = guia.mes || ''; const mesB = guiaB.mes || mes;
    const carteiras = (P.carteiras || []).filter((c) => c && c.nome);
    const reb = carteiras.map((c) => c.ultimoRebalanceamento).filter(Boolean).sort().pop() || null;
    const dia = postDaVez(P.posts, agora);
    const tres = setores.slice(0, 3).map(([s]) => s.toLowerCase());
    const nomesSetores = tres.length > 1 ? `${tres.slice(0, -1).join(', ')} e ${tres[tres.length - 1]}` : tres[0] || '';

    const lista = [];
    if (nAcoes) {
      lista.push({ id: 'guia', titulo: 'Guia de Ações', ed: mes, desc: `Recomendação e preço-alvo da equipe para ${nAcoes} empresas, com a tese de cada uma.`, href: '#/guia/acoes', trava: true,
        pe: [[nf.format(nAcoes), 'empresas'], ...(compras ? [[String(compras), compras === 1 ? 'compra' : 'compras']] : [])] });
    }
    if (nBdrs) {
      lista.push({ id: 'bdrs', titulo: 'Guia de BDRs', ed: mesB, desc: `Os ${nBdrs} BDRs mais negociados da B3, com preço e alvo em reais.`, href: '#/guia/bdrs', trava: true,
        pe: [[String(nBdrs), 'BDRs'], ['R$', 'alvo em', true]] });
    }
    const peSetor = setores.length ? [[String(setores.length), 'setores no Guia']] : [];
    if (op && op.setores) {
      lista.push({ id: 'setor', titulo: 'Guias setoriais', ed: 'Setor a setor', href: '#/setores', trava: false, setores: setores.slice(0, 5), pe: peSetor,
        desc: 'Cada setor da bolsa em números: múltiplos, desempenho, rankings e as recomendações da equipe.' });
    } else {
      lista.push({ id: 'setor', titulo: 'Guias setoriais', ed: 'Em breve', breve: true, trava: true, setores: setores.slice(0, 5), pe: peSetor,
        desc: setores.length > 3 ? `Um relatório por setor da cobertura do Guia: ${nomesSetores} e mais ${setores.length - 3}.` : setores.length ? `Um relatório por setor da cobertura do Guia: ${nomesSetores}.` : 'Um relatório por setor da cobertura do Guia de Ações.' });
    }
    if (carteiras.length) {
      lista.push({ id: 'cart', kicker: 'Carteiras', titulo: 'Carteiras recomendadas', ed: mes, href: '#/carteiras', trava: true, carteiras,
        desc: `${carteiras.map((c) => c.nome).join(', ').replace(/, ([^,]*)$/, ' e $1')}, com a tese de cada ação, remontadas no primeiro dia útil do mês.`,
        meta: reb ? `rebalanceadas em ${dm(reb)}` : '' });
    }
    if (dia) {
      const hoje = dia.data === P.hoje;
      lista.push({ id: 'dia', kicker: dia.tipo || 'Mercado', titulo: `${dia.tipo || 'Resumo'} do mercado`, ed: `${hoje ? 'Hoje' : extenso(dia.data)}${dia.hora ? `, ${dia.hora}` : ''}`,
        desc: dia.titulo || '', href: `#/post/${dia.id}`, trava: false, fech: /fechamento/i.test(dia.tipo || ''), data: dia.data });
    }
    return lista;
  }

  const peDaCapa = (it) => (it.pe || []).map(([v, rot, antes]) => (antes ? `<span>${escPadrao(rot)} <b>${escPadrao(v)}</b></span>` : `<span><b>${escPadrao(v)}</b> ${escPadrao(rot)}</span>`)).join('');

  /** A capa dos relatórios (os dois guias e os setoriais): a tinta e o desenho de cada um, o mês e o título embaixo. */
  function capaDeRelatorio(it, esc) {
    const C = raiz.PrismaCapas || {}; const qual = ARTE_DE[it.id];
    const fundo = C.fundo ? C.fundo(qual) : ''; const pe = peDaCapa(it);
    return `<div class="est-moldura" aria-hidden="true"><div class="est-capa est-capa-rel est-capa-${it.id}"${fundo ? ` style="background:${fundo}"` : ''}><div class="est-capa-luz"></div>${C.arte ? C.arte(qual, { cls: 'est-capa-arte', id: 'est' }) : ''}
      <div class="est-capa-topo"><span>${MARCA}The Link Research</span></div>
      <div class="est-capa-meio"><span class="est-capa-ed">${esc(it.ed)}</span><b class="est-capa-tit">${esc(it.titulo)}</b></div>
      ${pe ? `<div class="est-capa-pe">${pe}</div>` : ''}</div></div>`;
  }

  /** A capa de um item da estante. Carteiras e o post do dia ficam na família da capa do site (fundo escuro e a marca-d'água). */
  function capa(it, esc) {
    if (ARTE_DE[it.id]) return capaDeRelatorio(it, esc);
    const canto = it.id === 'dia' ? dm(it.data) : mesCurto(it.ed);
    let corpo = '';
    if (it.id === 'cart') corpo = `<div class="est-capa-barras">${it.carteiras.map((c, i) => `<i style="--c:${esc(c.cor || '#47b7eb')};--h:${[58, 82, 70][i] || 60}%"></i>`).join('')}</div>`;
    else if (it.id === 'dia') corpo = `<p class="est-capa-manchete">${esc(it.desc)}</p>`;
    const pe = it.id === 'cart' ? it.carteiras.map((c) => `<span><i style="background:${esc(c.cor || '#47b7eb')}"></i>${esc(c.nome)}</span>`).join('') : peDaCapa(it);
    return `<div class="est-moldura" aria-hidden="true"><div class="est-capa est-capa-${it.id}${it.fech ? ' est-capa-fech' : ''}">${TL}
      <div class="est-capa-topo"><span>The Link Research</span><span>${esc(canto)}</span></div>
      <div class="est-capa-meio"><span class="est-capa-kicker">${esc(it.kicker)}</span><b class="est-capa-tit">${esc(it.titulo)}</b>${it.id === 'dia' ? '' : `<span class="est-capa-ed">${esc(it.ed)}</span>`}</div>
      ${corpo}${pe ? `<div class="est-capa-pe">${pe}</div>` : ''}</div></div>`;
  }

  /** A seção inteira, para entrar logo depois da faixa escura do topo da home. Sem relatório nenhum, nada. */
  function html(P, deps) {
    const esc = (deps && deps.esc) || escPadrao;
    const IC = (deps && deps.IC) || {};
    const lista = itens(P, deps && deps.agora, { setores: !!(deps && deps.setores) });
    if (!lista.some((it) => !it.breve)) return '';
    const cad = IC.cadeado || CADEADO;
    const item = (it) => {
      const linha = `<div class="est-linha">${it.breve ? '<span class="est-breve">Em breve</span>' : `<span class="est-ed">${esc(it.ed)}</span>`}${it.trava ? `<span class="est-cad">${cad}Assinantes</span>` : ''}</div>`;
      const txt = `<div class="est-txt">${linha}<h3>${esc(it.titulo)}</h3><p>${esc(it.desc)}</p></div>`;
      return it.href ? `<a class="est-item" href="${esc(it.href)}">${capa(it, esc)}${txt}</a>` : `<div class="est-item est-item-breve">${capa(it, esc)}${txt}</div>`;
    };
    return `<section class="est" aria-labelledby="est-titulo"><div class="wrap">
      <div class="secao-cab"><div><p class="sobre">The Link Research</p><h2 class="titulo-secao" id="est-titulo">Relatórios e guias</h2></div><a class="mais" href="#/planos">O que vem em cada plano ${IC.seta || SETA}</a></div>
      <div class="est-estante">${lista.map(item).join('')}</div>
    </div></section>`;
  }

  raiz.PrismaEstante = { html, itens, postDaVez };
})(typeof window !== 'undefined' ? window : globalThis);
