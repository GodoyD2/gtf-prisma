/* Coleção do site. A capa é decorativa. Título e edição permanecem disponíveis
 * para leitores de tela, com o dado da publicação visível abaixo da gravura. */
(function (raiz) {
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const escPadrao = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const dm = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
  const extenso = (d) => (d ? `${Number(d.slice(8, 10))} de ${MESES[Number(d.slice(5, 7)) - 1]}` : '');
  const mesCurto = (m) => m && /[0-9]{4}$/.test(m) ? `${m.slice(0, 3)} ${m.slice(-4)}` : '';
  const nf = new Intl.NumberFormat('pt-BR');
  const MARCA = '<svg class="est-capa-marca" viewBox="0 0 103.14 120" aria-hidden="true"><path d="M0 0H53.94V8.94H32.04V66H21.9V8.94H0Z"/><path class="b" d="M15.16 120L22.95 120L81.48 0L73.69 0Z"/><path d="M64.59 54H68.61V116.36H103.14V120H64.59Z"/></svg>';
  const ARTE_DE = { guia: 'acoes', bdrs: 'bdrs', setor: 'setores' };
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

  function capa(it, esc, mes) {
    const C = raiz.PrismaCapas;
    const chave = ARTE_DE[it.id] || (it.id === 'cart' ? 'carteiras' : /abertura/i.test(it.kicker) ? 'abertura' : 'mercado');
    const titulo = it.titulo.split(' ');
    const quebra = it.id === 'guia' || it.id === 'bdrs' ? 2 : 1;
    const canto = it.data ? `${it.data.slice(8, 10)} ${(MESES[Number(it.data.slice(5, 7)) - 1] || '').slice(0, 3)} ${it.data.slice(0, 4)}` : mesCurto(it.id === 'setor' ? mes : it.ed);
    const gravura = C?.arte(chave, { cls: ARTE_DE[it.id] ? 'est-capa-arte' : 'ed-gravura', id: 'est' }) || '';
    const fundo = C?.fundo(chave) || (['acoes', 'carteiras'].includes(chave) ? '#172954' : '#d7e0ee');
    return `<div class="est-moldura" aria-hidden="true"><div class="est-capa est-capa-${it.id} ed-${chave}" style="background:${fundo}">
      ${gravura}<div class="ed-assinatura"><span>${MARCA}The Link Research</span><span>${esc(canto)}</span></div>
      <b class="ed-titulo">${esc(titulo.slice(0, quebra).join(' '))}<br>${esc(titulo.slice(quebra).join(' '))}</b>
    </div></div>`;
  }

  function dado(it) {
    if (it.id === 'cart') return `${it.carteiras.length} ${it.carteiras.length === 1 ? 'carteira' : 'carteiras'}`;
    if (it.id === 'dia') return it.ed;
    if (it.id === 'setor' && !it.pe?.length) return 'Consultar setores';
    if (it.pe?.length) return it.pe.map(([valor, nome, antes]) => antes ? `${nome} ${valor}` : `${valor} ${nome}`).join(' · ');
    return it.ed;
  }

  /** A seção inteira, para entrar logo depois da faixa escura do topo da home. Sem relatório nenhum, nada. */
  function html(P, deps) {
    const esc = (deps && deps.esc) || escPadrao;
    const IC = (deps && deps.IC) || {};
    const lista = itens(P, deps && deps.agora, { setores: !!(deps && deps.setores) });
    if (!lista.some((it) => !it.breve)) return '';
    const cad = IC.cadeado || CADEADO;
    const item = (it) => {
      const linha = `<div class="est-linha">${it.breve ? '<span class="est-breve">Em breve</span>' : `<span class="ed-dado">${esc(dado(it))}</span>`}${it.trava ? `<span class="est-cad">${cad}Assinantes</span>` : ''}</div>`;
      const txt = `<div class="est-txt"><h3>${esc(it.titulo)}</h3>${linha}<span class="ed-oculto">${it.id === 'dia' ? esc(it.desc) : esc(it.ed)}</span></div>`;
      const conteudo = capa(it, esc, P?.guia?.mes) + txt;
      return it.href ? `<div class="ed-livro"><a class="est-item" href="${esc(it.href)}">${conteudo}</a>${raiz.PrismaEditorial?.botao(it.href,it.titulo) || ''}</div>` : `<div class="est-item est-item-breve">${conteudo}</div>`;
    };
    return `<section class="est" aria-labelledby="est-titulo"><div class="wrap">
      <div class="secao-cab"><div><p class="sobre">The Link Research</p><h2 class="titulo-secao" id="est-titulo">Relatórios e guias</h2></div><div class="ed-acoes-estante"><a class="mais ed-planos" href="#/planos">Ver planos</a><a class="mais" href="#/biblioteca">Ver biblioteca ${IC.seta || '→'}</a></div></div>
      <div class="est-estante">${lista.map(item).join('')}</div>
    </div></section>`;
  }

  raiz.PrismaEstante = { html, itens, postDaVez, capa };
})(typeof window !== 'undefined' ? window : globalThis);
