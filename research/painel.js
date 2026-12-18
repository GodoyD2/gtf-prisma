/* Componentes do início. Os dados da sessão continuam vindo do pacote de research. */
(function (root) {
  'use strict';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const n = (x, d = 2) => Number.isFinite(x) ? x.toLocaleString('pt-BR',{minimumFractionDigits:d, maximumFractionDigits:d}) : '—';
  const data = iso => String(iso || '').split('-').reverse().join('/');
  const mes = iso => new Date(iso+'T12:00:00Z').toLocaleDateString('pt-BR',{month:'short', timeZone:'UTC'}).replace('.','');
  const dia = iso => new Date(iso+'T12:00:00Z').toLocaleDateString('pt-BR',{weekday:'short', timeZone:'UTC'}).replace('.','');
  const sinal = x => x > 0 ? 'pn-pos' : x < 0 ? 'pn-neg' : '';
  const pct = (x, casas=2) => !Number.isFinite(x) ? '—' : `<span class="${sinal(x)}">${x>0?'+':''}${n(x*100,casas)}%</span>`;
  const link = t => '#/acao/'+encodeURIComponent(t);
  const aba = (grupo, valor, nome, atual, mais='') => `<button type="button" data-pn="${grupo}" data-valor="${esc(valor)}" aria-pressed="${atual}" ${mais}>${esc(nome)}</button>`;
  const cab = (titulo, url, texto) => `<div class="pn-cab"><h2>${esc(titulo)}</h2><a href="${url}">${esc(texto)}</a></div>`;

  // Duas metades iguais. Só o primeiro grupo recebe foco pelo teclado.
  function faixa(el, html) {
    const grupo = `<span class="fita-grupo">${html}<span class="fita-sep"></span></span>`;
    const copia = grupo.replace('class="fita-grupo"', 'class="fita-grupo" aria-hidden="true"').replace(/<(a|button) /g, '<$1 tabindex="-1" ');
    el.innerHTML = `<span class="fita-trilho">${grupo}</span>`;
    const trilho = el.querySelector('.fita-trilho');
    const primeiro = el.querySelector('.fita-grupo');
    if (!trilho || !primeiro) return;
    let vezes = 0;
    const ajustar = () => {
      const largura = primeiro.getBoundingClientRect().width || primeiro.scrollWidth;
      if (!largura) return;
      const qtd = Math.max(1, Math.ceil(el.clientWidth/largura));
      if (qtd !== vezes) {
        while (trilho.children.length > 1) trilho.lastElementChild.remove();
        trilho.insertAdjacentHTML('beforeend', copia.repeat(2*qtd-1));
        vezes = qtd;
      }
      el.style.setProperty('--fita-tempo', Math.max(18, largura*qtd/40)+'s');
    };
    el._tamanhoFita?.disconnect();
    if (root.ResizeObserver) {
      const ro = new root.ResizeObserver(ajustar);
      el._tamanhoFita = ro;
      ro.observe(el); ro.observe(primeiro);
    }
    ajustar();
  }

  // Somente códigos associados ao conteúdo ou nomes inequívocos. Nunca atribuir a uma empresa uma notícia macro.
  function emissora(materia, empresas) {
    const codigo = x => String(x || '').trim().toUpperCase().replace(/\.SA$/,'');
    const valido = x => /^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(x) && Object.hasOwn(empresas,x);
    const texto = String(materia.titulo || materia.texto || '');
    const mencionados = [...texto.matchAll(/\b([A-Z][A-Z0-9]{3}\d{1,2})\b/g)].map(x=>x[1]);
    const vinculados = [materia.t,...(Array.isArray(materia.tickers)?materia.tickers:[])].map(codigo);
    const t = [...mencionados,...vinculados].find(valido);
    if (t) return t;
    if (!/empresas?|corporativ|balanço|resultado|provento|ações/i.test(materia.categoria || '')) return '';
    const limpar = s => ' '+String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()+' ';
    const norm = limpar(texto);
    const possiveis = Object.values(empresas).filter(x => {
      if (!x?.n || !valido(x.t)) return false;
      const nome = limpar(x.n);
      return nome.trim().length>=6 && norm.includes(nome);
    });
    if (new Set(possiveis.map(e=>limpar(e.n))).size !== 1) return '';
    return possiveis.sort((a,b)=>(b.liq||0)-(a.liq||0))[0]?.t || '';
  }
  function marca(materia, empresas, logo) {
    const t = emissora(materia, empresas);
    return t ? `<span class="pn-emissor">${logo(t,'s')}<b>${esc(t)}</b></span>` : '';
  }
  function balanco(P, logo) {
    const a = P.mercado.amplitude || {};
    const total = (a.altas||0)+(a.baixas||0)+(a.estaveis||0);
    const papeis = Object.values(P.empresas).filter(e=>e && e.tipo!=='bdr' && e.liq>=5e6 && Number.isFinite(e.ret?.d1)).sort((x,y)=>y.ret.d1-x.ret.d1);
    const pontas = [papeis[0],papeis.at(-1)].filter((e,i)=>e && (i ? e.ret.d1<0 : e.ret.d1>0));
    if (!total && !pontas.length) return '';
    return `<div class="pn-balanco"><div><b>Balanço do pregão</b>${a.data?`<time>${data(a.data).slice(0,5)}</time>`:''}</div>
      ${total ? `<div class="pn-term" title="${total} ações mais negociadas, sem BDRs">${[a.altas,a.estaveis,a.baixas].map((v,i)=>`<i class="pn-cor${i}" style="flex:${Number(v)||0}"></i>`).join('')}</div>
        <div class="pn-numeros"><span>${n(a.altas,0)} altas</span><span>${n(a.estaveis,0)} estáveis</span><span>${n(a.baixas,0)} baixas</span></div>` : ''}
      <div class="pn-pontas">${pontas.map(e=>`<a href="${link(e.t)}" title="${esc(e.n)} · Entre as ações com giro diário a partir de R$ 5 milhões">${logo(e.t,'s')}<span>${esc(e.t)}<small>${e.ret.d1>0?'Maior alta':'Maior baixa'}</small></span>${pct(e.ret.d1)}</a>`).join('')}</div></div>`;
  }

  function grafico(a,b=[],cor='currentColor',id='') {
    const numeros=[...a,...b].filter(Number.isFinite);
    if (a.length<2 || !numeros.length) return '';
    const min = Math.min(...numeros), max=Math.max(...numeros);
    const path = vals => vals.map((v,i)=>Number.isFinite(v)?`${!i||!Number.isFinite(vals[i-1])?'M':'L'}${(400*i/(a.length-1)).toFixed(2)} ${(max===min?50:94-88*(v-min)/(max-min)).toFixed(2)}`:'').join(' ');
    const linha=(v,c,attr)=>`<path d="${path(v)}" fill="none" stroke="${c}" vector-effect="non-scaling-stroke" stroke-width="2" ${attr}/>`;
    const area=id ? `<defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${cor}" stop-opacity=".24"/><stop offset="1" stop-color="${cor}" stop-opacity=".01"/></linearGradient></defs><path fill="url(#${id})" d="${path(a)} L400 100H0Z"/>`:'';
    return `<svg aria-hidden="true" viewBox="0 0 400 100" preserveAspectRatio="none">${area}${b.length?linha(b,'#939eb1','stroke-dasharray="4 3"'):''}${linha(a,cor,'')}</svg>`;
  }
  function carteiras(lista, periodo='total') {
    return lista.filter(c=>c.pontos?.length).map((c,i)=>{
      const ref=Object.values(c.bench||{})[0];
      const fim=c.pontos.at(-1)[0];
      const corte=new Date(fim+'T12:00:00Z');
      if (periodo!=='total') {
        const diaFinal=corte.getUTCDate();
        corte.setUTCDate(1);
        corte.setUTCMonth(corte.getUTCMonth()-Number(periodo));
        const ultimo=new Date(Date.UTC(corte.getUTCFullYear(),corte.getUTCMonth()+1,0)).getUTCDate();
        corte.setUTCDate(Math.min(diaFinal,ultimo));
      }
      const inicio=periodo==='total'?0:Math.max(0,c.pontos.findIndex(p=>p[0]>=corte.toISOString().slice(0,10)));
      const basear=arr=>arr.slice(inicio).map(v=>Number.isFinite(v)&&Number.isFinite(arr[inicio])&&arr[inicio]!==-1?(1+v)/(1+arr[inicio])-1:null);
      const valores=basear(c.pontos.map(p=>p[1]));
      const base=ref?.a?.length===c.pontos.length ? basear(ref.a) : [];
      const nome=c.nome==="BDR's"?'BDRs':c.nome;
      return `<a class="pn-carteira cart-card" data-cor="${i%3}" href="#/carteira/${encodeURIComponent(c.id)}">
        <div><h3>${esc(nome)}</h3><small>${data(c.pontos[inicio][0])} – ${data(fim)}</small></div>
        <strong>${pct(valores.at(-1))}</strong>
        ${grafico(valores,base,'var(--pn-serie)','pn-c'+i)}
        <div class="pn-ref"><span>${esc(ref?.nome || 'Referência')}</span>${pct(base.at(-1))}</div></a>`;
    }).join('');
  }
  function estrategias(lista) {
    if (!lista?.length) return '';
    return `<section class="pn-secao" id="pn-estrategias">${cab('Carteiras da casa','#/carteiras','Ver carteiras')}
      <div class="pn-sub"><p>Retorno da carteira e do índice de referência no mesmo período.</p>
      <div class="pn-opcoes" role="group" aria-label="Período de retorno">${[['1','1 mês'],['6','6 meses'],['12','1 ano'],['total','Desde o início']].map(([v,t])=>aba('prazo',v,t,v==='total')).join('')}</div></div>
      <div class="pn-retornos" aria-live="polite">${carteiras(lista)}</div></section>`;
  }
  const nomes=['Dividendos','Desconto histórico','Menor P/L','Altas em 12 meses','Distância da máxima','Potencial de alta'];
  function selecao(listas, logo, pro) {
    const tabs=listas.map((l,i)=>aba('ranking',i,nomes[i]||l.titulo,!i)).join('');
    return `<section class="pn-secao" id="pn-selecao">${cab('Rankings da bolsa','#/acoes','Explorar ativos')}
       <div class="pn-opcoes" role="group" aria-label="Critério de ordenação">${tabs}</div>
       <div id="home-listas">${listas.map((l,i)=>{
        const itens = l.lista().slice(0,5);
        const corpo = `<div class="pn-tab" role="region" aria-label="${esc(l.titulo)}" tabindex="0"><table><thead><tr><th>Empresa</th><th>Preço</th><th>Dia</th><th>1 mês</th><th>P/VP</th><th>ROE</th><th>${['DY · 12 meses','Desconto','Preço / lucro','Variação anual','Desde a máxima','Potencial'][i]}</th></tr></thead><tbody>${itens.map(e=>`<tr><td><a href="${link(e.t)}">${logo(e.t,'s')}<b>${esc(e.t)}</b><span>${esc(e.n)}</span></a></td><td>R$ ${n(e.preco)}</td><td>${pct(e.ret?.d1)}</td><td>${pct(e.ret?.m1,1)}</td><td>${n(e.ind?.pvp,2)}</td><td>${Number.isFinite(e.ind?.roe)?n(e.ind.roe*100,1)+'%':'—'}</td><td>${l.valor(e)}</td></tr>`).join('')}</tbody></table></div>`;
        const dados=itens.length?corpo:'<p class="pn-ausente">Sem dados para este critério.</p>';
        return `<div data-pn-ranking="${i}" ${i?'hidden':''}><p>${esc(l.sub)}</p>${l.pro?pro(dados,l.titulo,'A recomendação e o preço-alvo da equipe ficam com os assinantes.'):dados}
        <a class="pn-mais" href="${l.destino||'#/acoes'}" ${l.ord?`data-ord="${esc(l.ord)}" data-dir="${l.dir??-1}"`:''}>${esc(l.pe||'Ver a lista completa')}</a></div>`;
      }).join('')}</div></section>`;
  }
  function curva(m, tipo='pre') {
    const pontos=(m.curva?.vertices||[]).filter(p=>p.anos<=10&&Number.isFinite(p[tipo]));
    if (pontos.length<2) return '<p>Curva indisponível para este período.</p>';
    const v=pontos.map(p=>p[tipo]);
    const a=0, b=v.length-1;
    return `<div class="pn-traco"><div><b>${n(v[a])}%</b><b>${n(v[b])}%</b></div>${grafico(v,[],'var(--pn-azul)','pn-juros')}<div><span>${n(pontos[a].anos*12,0)} meses</span><span>${n(pontos[b].anos,1)} anos</span></div></div>`;
  }
  function economia(m, html) {
    const opcoes=[['pre','Prefixada'],['ipca','Real'],['implicita','Inflação implícita']].filter(([tipo])=>(m.curva?.vertices||[]).filter(p=>p.anos<=10&&Number.isFinite(p[tipo])).length>1);
    return `<section class="pn-secao" id="pn-economia">${cab('Juros e inflação','#/economia','Ver indicadores')}
    <div class="pn-economia">${opcoes.length?`<div><div class="pn-sub"><h3>Curva de juros</h3><span>${data(m.curva.data)}</span></div>
    <div class="pn-opcoes" role="group" aria-label="Taxas anuais">${opcoes.map(([v,t],i)=>aba('curva',v,t,!i)).join('')}</div>
    <div id="pn-curva" aria-live="polite">${curva(m,opcoes[0][0])}</div></div>`:''}${html}</div></section>`;
  }
  function agenda(P,provs,logo) {
    const ate=new Date(P.hoje+'T12:00:00Z'); ate.setUTCDate(ate.getUTCDate()+14);
    const itens=(P.agenda||[]).filter(e=>e.data>=P.hoje && e.data<=ate.toISOString().slice(0,10) && (e.tipo!=='balanco'||e.pais==='BR'||P.empresas[e.ticker]));
    const datas=[...new Set([...itens.map(e=>e.data),...provs.map(p=>p.pagamento)])].sort();
    const dias=datas.map(d=>aba('dia',d,`${dia(d)} ${data(d).slice(0,5)}`,false)).join('');
    return `<section class="pn-secao home-semana" id="pn-agenda">${cab('Agenda e proventos','#/agenda-corporativa','Agenda corporativa')}
      <div class="pn-opcoes" role="group" aria-label="Data do evento">${aba('dia','todos','Próximos 14 dias',true)}${dias}</div>
      <div class="pn-eventos">${datas.map(d=>`<div data-pn-dia="${d}"><time datetime="${d}">${data(d).slice(0,5)}<small>${d===P.hoje?'Hoje':dia(d)}</small></time><div>
      ${itens.filter(e=>e.data===d).sort((a,b)=>String(a.hora||'99').localeCompare(String(b.hora||'99'))).map(e=>{
        const t=e.ticker&&P.empresas[e.ticker]?e.ticker:null;
        const tag=t?'a':'div';
        return `<${tag} class="pn-item" ${t?`href="${link(t)}"`:''}>${t?logo(t,'s'):`<span class="pn-sigla">${esc(e.pais)}</span>`}<span><b>${esc(e.titulo)}</b><small>${esc([e.fonte,e.periodo].filter(Boolean).join(' · '))}</small></span><span>${esc(e.hora||'A confirmar')}${e.pais==='US'&&e.tipo==='balanco'?'<small>Nova York</small>':''}</span></${tag}>`;
      }).join('')}
      ${provs.filter(p=>p.pagamento===d).map(p=>`<a class="pn-item" href="${link(p.t)}">${logo(p.t,'s')}<span><b>${esc(P.empresas[p.t]?.n||p.t)}</b><small>${esc(p.t)} · ${esc([...p.tipos].join(' e '))}</small></span><span>R$ ${n(p.valor,4)}<small>Yield ${n(p.dy*100)}%</small></span></a>`).join('')}</div></div>`).join('')||'<p>Nenhum evento programado.</p>'}</div></section>`;
  }
  function ligar(P) {
    root.document.addEventListener('click',e=>{
      const btn=e.target.closest('button[data-pn]');
      if(!btn)return;
      const {pn,valor}=btn.dataset;
      const doc=root.document;
      btn.parentElement.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(btn===b)));
      if(pn==='prazo')doc.querySelector('.pn-retornos').innerHTML=carteiras(P.carteiras,valor);
      if(pn==='curva')doc.getElementById('pn-curva').innerHTML=curva(P.mercado,valor);
      if(pn==='ranking')doc.querySelectorAll('[data-pn-ranking]').forEach(el=>el.hidden=el.dataset.pnRanking!==valor);
      if(pn==='dia')doc.querySelectorAll('[data-pn-dia]').forEach(el=>el.hidden=valor!=='todos'&&el.dataset.pnDia!==valor);
    });
  }
  root.PrismaPainel = { faixa,emissora,marca,balanco,grafico,estrategias,carteiras,selecao,economia,curva,agenda,ligar };
})(typeof window==='undefined'?globalThis:window);
