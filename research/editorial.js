/* The Link Research. Biblioteca, leitura posterior e navegação do portal público.
   Apenas referências a itens públicos são guardadas no navegador. O conteúdo
   continua nas rotas da plataforma, com seus controles de acesso. */
(function (root) {
  'use strict';
  const CHAVE = 'prisma.site.publicacoes.v1';
  const MODO = 'prisma.site.biblioteca.v1';
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  function ler(chave, fallback) {
    try { return JSON.parse(root.localStorage.getItem(chave)) ?? fallback; } catch { return fallback; }
  }
  function gravar(chave, valor) {
    try { root.localStorage.setItem(chave, JSON.stringify(valor)); return true; } catch { return false; }
  }
  const referencias = ler(CHAVE, []);
  const salvos = new Set(Array.isArray(referencias) ? referencias.filter(x => typeof x === 'string') : []);
  let modo = ler(MODO, 'capas') === 'lista' ? 'lista' : 'capas';
  const marca = '<svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.6L5 21V4.5a1 1 0 0 1 1-1Z"/></svg>';
  const seta = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>';
  const ver = {
    capas:'<path d="M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z"/>',
    lista:'<path d="M3 6h2m4 0h12M3 12h2m4 0h12M3 18h2m4 0h12"/>',
  };
  const rotulo = (sim, nome) => sim ? 'Remover dos salvos · ' + nome : 'Salvar · ' + nome;
  const botao = (href, nome) => {
    if (!href) return '';
    const sim = salvos.has(href), label = esc(rotulo(sim, nome));
    return `<button class="ed-guardar" type="button" title="${label}" aria-label="${label}" aria-pressed="${sim}" data-guardar="${esc(href)}" data-nome="${esc(nome)}">${marca}</button>`;
  };
  const categoria = { guia:'Guias', bdrs:'Guias', setor:'Guias', cart:'Carteiras', dia:'Boletins' };
  const tipo = { guia:'PDF', bdrs:'PDF', setor:'Painel', cart:'Carteiras', dia:'Leitura' };
  function colecao(P, agora, setores, soSalvos) {
    const itens = root.PrismaEstante.itens(P, agora, { setores }).filter(i => i.href);
    const boletins = (P.posts || []).filter(p => p.id && p.data && salvos.has('#/post/' + p.id))
      .filter(p => !itens.some(i => i.href === '#/post/' + p.id))
      .map(p => ({ id:'dia', kicker:p.tipo, titulo:(p.tipo || 'Resumo')+' do mercado', ed:p.data.split('-').reverse().join('/'), desc:p.titulo, data:p.data, href:'#/post/'+p.id }));
    return soSalvos ? [...itens.filter(i => salvos.has(i.href)), ...boletins] : itens;
  }
  function catalogo(d, soSalvos) {
    const { P, agoraSp, VIEWS, lerSeguindo, empCel, EMP, linkAcao } = d;
    const lista = colecao(P, agoraSp(), !!VIEWS.setores, soSalvos);
    const seguidas = soSalvos ? lerSeguindo().filter(t=>EMP[t]) : [];
    const livro = it => `<article class="ed-livro" data-grupo="${categoria[it.id]}">
      <a class="est-item" href="${esc(it.href)}">${root.PrismaEstante.capa(it,esc,P.guia?.mes)}
        <div class="ed-ficha"><span class="ed-meta">${tipo[it.id]} · ${esc(it.ed)}</span>
          <h2>${esc(it.titulo)}</h2><p>${esc(it.desc)}</p><span class="ed-abrir">${it.trava?'Para assinantes':'Acesso aberto'} ${seta}</span>
        </div></a>${botao(it.href,it.titulo)}</article>`;
    const abas = ['Todos', ...new Set(lista.map(i => categoria[i.id]))];
    return `<div class="wrap ed-biblioteca"><div class="ed-cabecalho"><div>
      <span class="ed-eyebrow">The Link Research</span><h1>${soSalvos?'Salvos':'Relatórios e guias'}</h1>
      ${soSalvos?'<p>Publicações salvas e empresas seguidas neste navegador.</p>':''}</div>
      <a class="mais" href="${soSalvos?'#/biblioteca':'#/salvos'}">${soSalvos?'Ver biblioteca':marca+' Salvos'} ${seta}</a></div>
      ${lista.length?`<div class="ed-filtros"><div class="ed-abas" role="group" aria-label="Tipo de publicação">${abas.map((x,i)=>`<button data-tipo="${x}" type="button" aria-pressed="${i===0}">${x}</button>`).join('')}</div>
        <div class="ed-vistas" role="group" aria-label="Visualização">${Object.entries(ver).map(([v,path])=>`<button type="button" aria-pressed="${modo===v}" aria-label="Exibir ${v}" title="Exibir ${v}" data-modo="${v}"><svg viewBox="0 0 24 24" width="17" height="17" stroke-width="1.7" stroke-linecap="round" fill="none" stroke="currentColor" aria-hidden="true">${path}</svg></button>`).join('')}</div></div>
        <div class="ed-colecao" data-vista="${modo}">${lista.map(livro).join('')}</div>`:
        `<div class="ed-vazio">${marca}<h2>${soSalvos?'Nenhuma publicação salva':'Nenhuma edição disponível'}</h2><p>${soSalvos?'Use o marcador na capa para guardar um guia ou boletim.':'Consulte as notícias da equipe.'}</p>
        <a class="btn btn-cobalto" href="${soSalvos?'#/biblioteca':'#/noticias'}">${soSalvos?'Explorar biblioteca':'Ver notícias'}</a></div>`}
      ${seguidas.length?`<section class="secao"><h2 class="titulo-secao">Empresas que você segue</h2><div class="ed-seguidas">${seguidas.map(t=>`<a class="card" href="${esc(linkAcao(t))}">${empCel(EMP[t])}${seta}</a>`).join('')}</div></section>`:''}
      ${soSalvos?'':`<section class="ed-links"><a href="#/ideias">Recomendações ${seta}</a><a href="#/resultados">Temporada de resultados ${seta}</a><a href="#/noticias">Todas as notícias ${seta}</a></section>`}
    </div>`;
  }
  function ligar(d) {
    const doc = root.document;
    const status = doc.getElementById('ed-status');
    const fav = doc.getElementById('ed-favoritos');
    const atualizar = () => {
      if (fav) fav.classList.toggle('com-salvos', salvos.size > 0);
    };
    atualizar();
    let timer;
    const avisar = texto => {
      if (!status) return;
      status.textContent = texto;
      clearTimeout(timer);
      timer = setTimeout(() => { status.textContent = ''; }, 2400);
    };
    doc.addEventListener('click', e => {
      const b = e.target.closest('button[data-guardar],.ed-filtros button,button[data-saltar]');
      if (!b) return;
      const alvo = b.dataset;
      if (alvo.guardar) {
        const key = alvo.guardar;
        if (salvos.has(key)) salvos.delete(key); else salvos.add(key);
        const gravado = gravar(CHAVE, [...salvos]);
        const sim = salvos.has(key);
        doc.querySelectorAll('button[data-guardar]').forEach(x => {
          if (x.dataset.guardar !== key) return;
          x.setAttribute('aria-pressed',String(sim));
          x.title = rotulo(sim,x.dataset.nome);
          x.setAttribute('aria-label',x.title);
        });
        atualizar();
        avisar((sim?'Publicação salva':'Publicação removida')+(gravado?'':' · Só nesta sessão'));
        if (root.location.hash === '#/salvos' && !sim) {
          const a = doc.querySelector('.ed-biblioteca');
          if (a) {
            a.outerHTML = catalogo(d,true);
            doc.querySelector('.ed-biblioteca .mais')?.focus({preventScroll:true});
          }
        }
      } else if (alvo.tipo || alvo.modo) {
        const livros = doc.querySelector('.ed-colecao');
        if (!livros) return;
        b.parentElement.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed', String(b===x)));
        if (alvo.tipo) livros.querySelectorAll('[data-grupo]').forEach(x=>{ x.hidden = alvo.tipo !== 'Todos' && alvo.tipo !== x.dataset.grupo; });
        if (alvo.modo) { modo = alvo.modo; livros.dataset.vista = modo; gravar(MODO,modo); }
      } else if (alvo.saltar) {
        const el=doc.getElementById(alvo.saltar);
        if (!el) return;
        el.setAttribute('tabindex','-1'); el.focus({preventScroll:true}); el.scrollIntoView({block:'start'});

      }
    });
    return {
      ...root.PrismaPortal?.paginas(d),
      biblioteca: { titulo: ()=>'Relatórios e guias', html:()=>catalogo(d,false) },
      salvos: { titulo: ()=>'Salvos', html:()=>catalogo(d,true) },
    };
  }
  root.PrismaEditorial = { botao, colecao, catalogo, ligar };
})(typeof window !== 'undefined' ? window : globalThis);
