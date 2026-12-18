/* Páginas públicas. Os serviços com sessão continuam no aplicativo da The Link. */
(function (root) {
  'use strict';
  const doc = root.document;
  const previa = !!doc?.querySelector('meta[name="prisma-previa"]');
  const principal = 'https://prismabythelink.vercel.app/';
  const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const seta = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>';
  const copiar = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1"/></svg>';
  const titulo = (grupo,nome,linha='') => '<header class="tl-cab"><span class="ed-eyebrow">'+esc(grupo)+'</span><h1>'+esc(nome)+'</h1>'+(linha?'<p>'+esc(linha)+'</p>':'')+'</header>';
  const acao = (url,rot,estilo='') => '<a href="'+esc(url)+'" class="tl-acao '+estilo+'">'+esc(rot)+seta+'</a>';
  const btnCopiar = (hash,rot) => '<button type="button" class="tl-copiar" data-tl-copiar="'+esc(hash)+'" aria-label="Copiar link de '+esc(rot)+'">'+copiar+'<span>Copiar link</span></button>';
  const semAcentos = v => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const data = d => /^\d{4}-\d{2}-\d{2}/.test(d||'') ? d.slice(0,10).split('-').reverse().join('/') : '';
  // Apenas endereços públicos que a equipe cadastrar na página.
  function canal(id) {
    const v=doc?.querySelector('meta[name="tl-'+id+'"]')?.content;
    try { const u=new URL(v); return u.protocol==='https:' && !u.username && !u.password ? u.href : ''; } catch { return ''; }
  }
  function modal(html) {
    doc.querySelector('dialog.tl-modal')?.close();
    const d=doc.createElement('dialog');
    d.className='ed-detalhes tl-modal';
    d.setAttribute('aria-labelledby','tl-titulo');
    d.innerHTML='<button type="button" class="ed-fechar" aria-label="Fechar" autofocus>×</button>'+html;
    d.addEventListener('close',()=>d.remove(),{once:true});
    d.addEventListener('click',e=>{
      if(e.target.closest('a,.ed-fechar'))d.close();
      if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}
    });
    doc.body.appendChild(d);d.showModal();
    return d;
  }
  const cursos=[
    ['zero','Do Zero ao Investidor Profissional','Fundamentos','96 aulas','29h01','Para começar a estudar empresas e acompanhar uma carteira.','#/aprender','Consultar o glossário'],
    ['desafio','Desafio de Opções','Operações','23 aulas','12h19','A formação em opções da The Link Educacional. O acompanhamento das operações fica no ambiente do aluno.','#/cursos/tf','Ver também o Trading Floor'],
    ['tf','Trading Floor Educação','Operações','36 aulas','18h22','Cursos sobre opções, day trade e trade book. A sala de operações ao vivo tem acesso separado.','#/mercados','Explorar mercados'],
    ['mensais','Aulas Mensais com Sérgio Sanita','Encontros','','','Encontros mensais com Sérgio Sanita. Consulte as análises recentes da equipe para preparar suas perguntas.','#/noticias','Ler as análises'],
    ['sanita','Mentoria Sanita','Mentorias','4 aulas','15h03','Mentoria com Sérgio Sanita. Para acompanhar os encontros, organize os ativos que deseja estudar.','#/salvos','Ver empresas seguidas'],
    ['brondi','Mentoria Brondi','Mentorias','5 aulas','20h46','Mentoria Brondi. Use a biblioteca da The Link para reunir os relatórios que deseja consultar entre aulas.','#/biblioteca','Abrir biblioteca']
  ];
  const nomeCurso = id => cursos.find(c=>c[0]===id);
  const imagem = id => '<img src="/research/unidades/'+id+'.jpg" width="648" height="848" alt="" decoding="async">';
  const duracao = c => c[3] ? c[3]+' · '+c[4] : 'Encontros mensais';
  function catalogoCurso(id) {
    const curso=nomeCurso(id);
    if(curso) {
      const [k,n,g,,,texto,url,acaoExtra]=curso;
      const link=canal('curso-'+k)||canal('aulas');
      return '<div class="wrap tl-area"><a class="tl-voltar" href="#/cursos">← Todos os cursos</a><div class="tl-curso-detalhe">'+imagem(k)+'<div>'+titulo(g,n,texto)+
       '<div class="tl-duracao">'+duracao(curso)+'</div><div class="tl-acoes">'+(link?acao(link,'Área do aluno','forte'):'')+acao('#/planos','Comparar planos',link?'':'forte')+btnCopiar('#/cursos/'+k,n)+'</div>'+
       '<p class="tl-nota">O acesso às aulas é feito na área do aluno da The Link Educacional, com o e-mail usado na inscrição.</p>'+acao(url,acaoExtra)+'</div></div></div>';
    }
    const grupos=['Todos',...new Set(cursos.map(c=>c[2]))];
    return '<div class="wrap tl-area"><div class="tl-linha">'+titulo('The Link Educacional','Cursos e mentorias')+
      (canal('aulas')?acao(canal('aulas'),'Área do aluno','forte'):acao('#/aprender','Glossário do investidor'))+'</div>'+
      '<div class="tl-filtros ed-abas" role="group" aria-label="Filtrar cursos">'+grupos.map((n,i)=>'<button type="button" data-tl-grupo="'+n+'" aria-pressed="'+(!i)+'">'+n+'</button>').join('')+'</div>'+
      '<div class="tl-cursos">'+cursos.map(c=>'<a class="tl-curso" data-tl-curso="'+c[2]+'" href="#/cursos/'+c[0]+'">'+imagem(c[0])+'<span class="tl-meta">'+duracao(c)+'</span><h2>'+esc(c[1])+seta+'</h2></a>').join('')+'</div>'+
      '<div class="tl-faixa"><div><h2>O que cada plano inclui?</h2><p>Compare cursos, mentorias e acesso ao research.</p></div>'+acao('#/planos','Ver planos')+'</div></div>';
  }
  function comunidade(d) {
    const {P,EMP,lerSeguindo,linkAcao,empCel}=d;
    const artigos=(P.posts||[]).filter(p=>p.titulo&&p.id&&p.data&&p.data<=P.hoje).slice().sort((a,b)=>(b.data+(b.hora||'')).localeCompare(a.data+(a.hora||''))).slice(0,4);
    const capa=artigos[0], rota=capa?'#/post/'+encodeURIComponent(capa.id):'#/biblioteca';
    const seguidas=lerSeguindo().filter(k=>EMP[k]).slice(0,6);
    const link=canal('comunidade');
    return '<div class="wrap tl-area"><div class="tl-linha">'+titulo('The Link Research','Comunidade')+(link?acao(link,'Entrar na comunidade','forte'):acao('#/salvos','Meus salvos'))+'</div>'+
      '<section class="tl-editoria"><div><span class="ed-eyebrow">'+(capa?esc(capa.tipo)+' · '+data(capa.data):'Research')+'</span><h2><a href="'+rota+'">'+esc(capa?.titulo||'Relatórios e guias da equipe')+'</a></h2>'+
      '<div class="tl-acoes">'+acao(rota,capa?'Ler boletim':'Ver biblioteca','clara')+btnCopiar(rota,'boletim')+'</div></div></section>'+
      '<div class="tl-colunas"><section><h2>Para compartilhar</h2>'+artigos.slice(1).map(p=>{
        const r='#/post/'+encodeURIComponent(p.id);
        return '<div class="tl-leitura"><a href="'+r+'"><span class="tl-meta">'+data(p.data)+' · '+esc(p.tipo)+'</span><b>'+esc(p.titulo)+'</b></a>'+btnCopiar(r,p.titulo)+'</div>';
      }).join('')+acao('#/noticias','Todos os boletins')+'</section><section><h2>Meu radar</h2>'+
      (seguidas.length?'<div class="tl-seguidas">'+seguidas.map(t=>'<a href="'+esc(linkAcao(t))+'">'+empCel(EMP[t])+seta+'</a>').join('')+'</div>':'<p>Siga empresas na página de cada ação para reunir aqui os papéis que você acompanha.</p>')+
      acao('#/acoes','Explorar ações')+'<div class="tl-atalhos">'+acao('#/agenda-corporativa','Agenda corporativa')+acao('#/cursos','Cursos e mentorias')+acao('#/ajuda','Central de ajuda')+'</div></section></div></div>';
  }
  const perguntas=[
    ['Como acompanho uma empresa?', 'Pesquise o nome ou o código da ação, abra a página da empresa e clique em Seguir. As empresas seguidas aparecem no início e em Salvos.', '#/acoes','Abrir ações'],
    ['Onde estão os guias em PDF?', 'Escolha o Guia de Ações ou o Guia de BDRs na biblioteca. O acesso ao documento depende da sua conta e da disponibilidade da edição.', '#/biblioteca','Ver biblioteca'],
    ['Como salvo uma publicação?', 'Use o marcador da capa ou do boletim. A lista fica guardada no navegador em que você fez a seleção. Para remover, toque no marcador outra vez.', '#/salvos','Abrir salvos'],
    ['Como vejo as aulas?', 'Acesse a área do aluno da The Link Educacional com o e-mail usado na inscrição. Se não encontrar o convite, confira o spam e a confirmação de compra.', '#/cursos','Explorar cursos'],
    ['Como comparo os planos?', 'Selecione o período de cobrança, confira o valor mensal equivalente e compare os recursos incluídos na tabela de planos.', '#/planos','Ver planos'],
    ['Como acompanho os próximos eventos?', 'Na agenda corporativa você pode filtrar as datas de divulgação de resultados, assembleias e pagamentos por empresa.', '#/agenda-corporativa','Consultar agenda'],
    ['Como entro na minha conta?', 'Use o mesmo e-mail associado à sua assinatura. Se o acesso ainda não estiver disponível para sua conta, consulte a confirmação de compra.', '#/entrar','Acessar conta']
  ];
  function ajuda() {
    const contato=canal('contato');
    return '<div class="wrap tl-area tl-ajuda">'+titulo('The Link Research','Central de ajuda')+
      '<label class="tl-pesquisa"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><input type="search" aria-label="Pesquisar dúvidas" placeholder="Buscar por assunto" id="tl-pergunta"></label>'+
      '<div class="tl-duvidas">'+perguntas.map(([q,r,u,l])=>'<details><summary>'+esc(q)+'</summary><p>'+esc(r)+'</p>'+acao(u,l)+'</details>').join('')+
      '<p id="tl-sem" role="status" hidden>Nenhum resultado. Tente “guia”, “conta” ou “aulas”.</p></div>'+(contato?acao(contato,'Falar com a equipe','forte'):'')+'</div>';
  }
  function guiaNaPrevia(d,arg) {
    const livro=arg==='bdrs'?'bdrs':'acoes',id=livro==='bdrs'?'bdrs':'guia';
    const item=root.PrismaEstante.itens(d.P,d.agoraSp(),{setores:true}).find(i=>i.id===id);
    return '<div class="wrap tl-area"><a class="tl-voltar" href="#/biblioteca">← Relatórios e guias</a><div class="tl-curso-detalhe tl-guia">'+
      (item?'<div class="tl-capa">'+root.PrismaEstante.capa(item,esc,d.P.guia?.mes)+'</div>':'<div></div>')+
      '<div>'+titulo(item?.ed||'Research',item?.titulo||(livro==='bdrs'?'Guia de BDRs':'Guia de Ações'),item?.desc)+
      '<div class="tl-acoes">'+acao(principal+'#/guia/'+livro,'Abrir guia em PDF','forte')+acao('#/ideias/equipe','Tabela interativa')+'</div>'+
      '<p class="tl-nota">O PDF abre na plataforma original, que verifica o acesso da sua conta.</p></div></div></div>';
  }
  function detalhePlano(botao) {
    const cartao=botao.closest('.pf-cartao');
    if(!cartao)return;
    const texto=sel=>cartao.querySelector(sel)?.textContent.trim()||'';
    const nome=texto('.plano-nome');
    const opcao=botao.dataset.v==='swing'||botao.dataset.pf==='segundo';
    const contato=canal('contato');
    const dlg=modal('<span class="ed-eyebrow">Assinaturas</span><h2 id="tl-titulo">'+esc(nome)+'</h2>'+
      '<div class="tl-valor"></div><ul>'+Array.from(cartao.querySelectorAll('li'),li=>'<li>'+esc(li.textContent)+'</li>').join('')+'</ul>'+
      (opcao?'<p>O Desafio de Swing Trade ainda não está disponível.</p>':'')+
      '<div class="tl-acoes">'+(contato?acao(contato,'Falar com a equipe','forte'):'')+'<button class="tl-acao" type="button" data-tl-comparar>Comparar benefícios '+seta+'</button></div>');
    const preco=cartao.querySelector('.pf-preco-plano');
    if(preco)dlg.querySelector('.tl-valor').append(preco.cloneNode(true));
    dlg.querySelector('[data-tl-comparar]').onclick=()=>{dlg.close();const tabela=doc.querySelector('.pl-cmp');if(tabela){tabela.tabIndex=-1;tabela.focus({preventScroll:true});tabela.scrollIntoView({block:'start'});}};
  }
  function montarPlanos() {
    const painel=doc.getElementById('pl-cartoes');
    if(!painel)return;
    function atualizar() {
      const titulo=doc.querySelector('.pf-planos .pl-cab h1');
      if(titulo && titulo.textContent!=='Planos da The Link')titulo.textContent='Planos da The Link';
      for(const btn of painel.querySelectorAll('button[data-pf="assinar-plano"],button[data-pf="private"]')){
        const nome=btn.closest('.pf-cartao')?.querySelector('.plano-nome')?.textContent;
        btn.textContent='Ver detalhes'+(nome?' do '+nome:'');
        btn.setAttribute('aria-haspopup','dialog');
      }
    }
    atualizar();
    const obs=new MutationObserver(atualizar);obs.observe(painel,{childList:true});
    const fn=e=>{
      const b=e.target.closest('button[data-pf]');
      if(!b||!['private','segundo','assinar-plano'].includes(b.dataset.pf))return;
      e.stopPropagation();detalhePlano(b);
    };
    painel.addEventListener('click',fn);
    const a=doc.querySelector('.pf-planos .cta a');
    if(a){a.removeAttribute('data-assinar');a.href=canal('contato')||'#/ajuda';a.textContent=canal('contato')?'Falar com a equipe':'Central de ajuda';}
    return ()=>{obs.disconnect();painel.removeEventListener('click',fn);};
  }
  function paginas(d) {
    const views=d.VIEWS, planos=views.planos;
    const saida=d.aoSair || (()=>{});
    doc.addEventListener('input',e=>{
      if(e.target.id!=='tl-pergunta')return;
      const busca=semAcentos(e.target.value.trim());
      const lista=Array.from(doc.querySelectorAll('.tl-duvidas details'));
      lista.forEach(el=>{el.hidden=!semAcentos(el.textContent).includes(busca);});
      doc.getElementById('tl-sem').hidden=lista.some(el=>!el.hidden);
    });
    doc.addEventListener('click',async e=>{
      const g=e.target.closest('[data-tl-grupo]');
      if(g){
        g.parentElement.querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',String(el===g)));
        doc.querySelectorAll('[data-tl-curso]').forEach(el=>{el.hidden=g.dataset.tlGrupo!=='Todos'&&g.dataset.tlGrupo!==el.dataset.tlCurso;});
      }
      const b=e.target.closest('[data-tl-copiar]');
      if(!b)return;
      const url=new URL(b.dataset.tlCopiar,root.location.href).href;
      try{
        await root.navigator.clipboard.writeText(url);
        const span=b.querySelector('span');span.textContent='Copiado';
        const status=doc.getElementById('ed-status');if(status)status.textContent='Link copiado';
        clearTimeout(b._limpar);b._limpar=setTimeout(()=>{span.textContent='Copiar link';if(status?.textContent==='Link copiado')status.textContent='';},2100);
      }catch{
        const dlg=modal('<h2 id="tl-titulo">Copiar link</h2><input class="tl-link" readonly aria-label="Endereço" value="'+esc(url)+'">');
        dlg.querySelector('input').select();
      }
    });
    root.addEventListener('hashchange',()=>doc.querySelector('dialog.tl-modal')?.close());
    const rotas={
      cursos:{titulo:id=>nomeCurso(id)?.[1]||'Cursos',html:catalogoCurso},
      comunidade:{titulo:()=>'Comunidade',html:()=>comunidade(d)},
      ajuda:{titulo:()=>'Central de ajuda',html:ajuda},
      planos:{...planos,montar(...args){planos.montar?.(...args);const limpar=montarPlanos();if(limpar)saida(limpar);}},
      ausente:{titulo:()=>'Página não encontrada',html:()=>'<div class="wrap tl-area">'+titulo('The Link Research','Página não encontrada','Confira o endereço ou use a busca para localizar uma publicação ou um ativo.')+acao('#/','Voltar ao início','forte')+'</div>'}
    };
    if(previa){
      // Na prévia, somente as séries públicas da seleção inicial estão no mesmo domínio.
      for(const id of ['acao','fii','etf','fundos','mercados','cripto']){
        const base=views[id];
        if(!base?.html)continue;
        rotas[id]={...base,html(arg,...args){
          const html=base.html.call(this,arg,...args);
          if(!arg || (id==='mercados'&&['SPX','NASDAQ','PTAX'].includes(arg)) || (id==='cripto'&&['BTC','ETH'].includes(arg)))return html;
          return '<div class="wrap tl-historico">'+acao(principal+'#/'+id+'/'+encodeURIComponent(arg),'Ver histórico completo no Prisma')+'</div>'+html;
        }};
      }
      rotas.guia={titulo:arg=>arg==='bdrs'?'Guia de BDRs':'Guia de Ações',html:arg=>guiaNaPrevia(d,arg)};
      for(const [id,nome] of [['minha-carteira','Minha carteira'],['conta','Minha conta'],['entrar','Entrar'],['simulador','Simulador de carteiras']]){
        rotas[id]={titulo:()=>nome,html:()=>'<section class="wrap tl-area">'+titulo('The Link Research',nome,'Acesse esta área no site principal para manter os dados da sua conta no mesmo lugar.')+acao(principal+'#/'+id,'Continuar no Prisma','forte')+'</section>'};
      }
    }
    return rotas;
  }
  root.PrismaPortal={paginas,catalogoCurso,comunidade,guiaNaPrevia,ajuda,canal,previa,cursos};
})(typeof window!=='undefined'?window:globalThis);
