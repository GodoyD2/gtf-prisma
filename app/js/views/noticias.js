import { cabecalho } from '../auth.js';
import { esc, toast } from '../ui.js';

async function api(acao,params={},body,method='POST'){
 const r=await fetch('/api/noticias?'+new URLSearchParams({acao,...params}),{method:body?method:'GET',headers:{...await cabecalho(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const data=await r.json();if(!r.ok)throw new Error(data.erro||'Não foi possível carregar as notícias.');return data;
}
const dataBR=d=>String(d||'').split('-').reverse().join('/');
const urlSegura=value=>{try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)?u.href:null;}catch{return null;}};
export default {
 precisaCarteira:false,
 titulo:()=>'<h1>Notícias</h1><span class="rotulo">GTF Capital</span>',
 acoes:()=>'',
 async montar(raiz){
  let state,grupo,edicao=null,busy=false,disposed=false,request=0;
  const lifecycle=new AbortController();
  raiz.innerHTML=`<div class="news-page">
   <header class="news-intro"><div><h2>O que importa para suas ações</h2><p>Uma mensagem curta que cobre Blue chips e todas as posições das carteiras.</p></div><span class="news-status" id="news-status"></span></header>
   <div class="news-setup" id="news-setup" hidden></div>
   <section class="cartao news-controls"><div class="news-fields"><label>Notícias de<select class="entrada" id="news-group" disabled><option>Carregando…</option></select></label>
   <label>Período<select class="entrada" id="news-window"><option value="30">Últimas 30 horas</option><option value="78">Últimas 78 horas</option><option value="168">Últimos 7 dias</option></select></label>
   <button class="btn btn-primario" id="news-generate" disabled>Gerar mensagem</button></div>
   <details class="news-universe"><summary id="news-universe-label">Ativos acompanhados</summary><div id="news-universe"></div></details></section>
   <div class="news-error" id="news-error" role="alert" hidden></div>
   <section class="cartao news-edition"><header class="news-edition-head"><div><h2 id="news-title">Mensagem para WhatsApp</h2><p id="news-meta"></p></div>
   <label class="news-date">Edição<select class="entrada" id="news-date" disabled></select></label></header>
   <div id="news-content" aria-live="polite"><p class="mudo">Carregando notícias…</p></div>
   <div class="news-edition-actions" id="news-actions" hidden><button class="btn btn-primario" id="news-copy">Copiar mensagem</button><button class="btn" id="news-download">Baixar texto</button></div>
   <details class="news-editor" id="news-editor" hidden><summary>Revisar ou editar mensagem</summary><textarea class="entrada" id="news-message" rows="12" maxlength="12000" aria-label="Mensagem para WhatsApp"></textarea><div class="news-editor-foot"><span>O texto copiado será exatamente o que está neste campo.</span><button class="btn" id="news-save">Salvar texto</button></div></details>
   </section></div>`;
  const $=s=>raiz.querySelector(s);
  const error=message=>{$('#news-error').hidden=!message;$('#news-error').textContent=message||'';};
  function buttons(){
   $('#news-generate').disabled=busy||!state?.configurado||!grupo?.ativos.length;
   $('#news-generate').textContent=busy?'Preparando…':'Gerar mensagem';
   if ($('#news-bluechips-save')) $('#news-bluechips-save').disabled=busy;
   $('#news-save').disabled=busy;
   $('#news-group').disabled=busy||!state;$('#news-date').disabled=busy||!state;$('#news-window').disabled=busy;
  }
  function universo(){
   $('#news-universe-label').textContent=`${grupo.ativos.length} ativos acompanhados`;
   $('#news-universe').innerHTML=grupo.tipo==='geral'
    ? `<p>Blue chips e posições abertas das carteiras da casa. Ativos repetidos aparecem uma vez na mensagem.</p><div class="news-tickers">${grupo.ativos.map(a=>`<span title="${esc(a.nome)}">${esc(a.ticker)}</span>`).join('')||'<span>Nenhuma posição aberta.</span>'}</div>`
    : grupo.tipo==='bluechips'
    ? `<p>Ajuste os tickers que entram no resumo de blue chips.</p><label class="news-tickers-label">Tickers separados por vírgula<input class="entrada" id="news-bluechips" value="${esc(state.bluechips.join(', '))}" maxlength="450"></label><button class="btn" id="news-bluechips-save">Salvar lista</button>`
    : `<p>Sincronizado com as posições abertas em <a href="#/carteiras">Carteiras</a>.</p><div class="news-tickers">${grupo.ativos.map(a=>`<span title="${esc(a.nome)}">${esc(a.ticker)}</span>`).join('')||'<span>Nenhuma posição aberta.</span>'}</div>`;
  }
  function renderEdicao(){
   $('#news-actions').hidden=!edicao;$('#news-editor').hidden=!edicao;$('#news-editor').open=false;
   $('#news-title').textContent=grupo.nome;
   if(!edicao){$('#news-meta').textContent='Mensagem para WhatsApp';$('#news-content').innerHTML='<div class="news-empty"><h3>Nenhuma edição neste dia</h3><p>Gere uma mensagem para acompanhar todos os ativos deste resumo.</p></div>';return;}
   $('#news-meta').textContent=`${dataBR(edicao.data_ref)} · ${edicao.itens.length} ${edicao.itens.length===1?'notícia':'notícias'}${edicao.janelaHoras?` · últimas ${edicao.janelaHoras}h`:''}${edicao.editado_em?' · texto editado':''}`;
   const mudou=(edicao.ativos||[]).slice().sort().join(',')!==grupo.ativos.map(a=>a.ticker).sort().join(',');
   $('#news-content').innerHTML=(mudou?'<p class="news-note">A composição mudou desde esta edição. Uma nova geração usará os ativos atuais.</p>':'')+
    (edicao.coleta?.falhas?'<p class="news-note">Algumas fontes não responderam. Esta edição usa as fontes disponíveis.</p>':'')+
    (edicao.itens.length?`<ol class="news-headlines">${edicao.itens.map(n=>{const url=urlSegura(n.url);return `<li><div class="news-item-top"><span>${esc(n.ticker)}</span><small>${esc(n.fonte)}</small></div><h3>${esc(n.titulo)}</h3>${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Ler na fonte ↗</a>`:''}</li>`;}).join('')}</ol>`:'<div class="news-empty"><h3>Sem notícia relevante no período</h3><p>Nenhum item foi selecionado nas fontes consultadas.</p></div>');
   $('#news-message').value=edicao.mensagem;
  }
  async function loadEdition(date){
   const sequence=++request;error('');$('#news-content').innerHTML='<p class="mudo">Carregando edição…</p>';$('#news-actions').hidden=true;$('#news-editor').hidden=true;
   try{const r=await api('edicoes',{grupo:grupo.id,...(date?{data:date}:{})});if(disposed||sequence!==request)return;
    edicao=r.edicao;$('#news-date').innerHTML=r.dias.map(d=>`<option value="${esc(d)}" ${d===r.data_ref?'selected':''}>${dataBR(d)}</option>`).join('');renderEdicao();
   }catch(e){if(!disposed&&sequence===request){edicao=null;renderEdicao();error(e.message);}}
  }
  async function load(){
   try{state=await api('estado');if(disposed)return;
    const old=grupo?.id;grupo=state.grupos.find(g=>g.id===old)||state.grupos[0];
    $('#news-group').innerHTML=`<option value="geral">Resumo geral · todos os ativos</option><optgroup label="Recortes"><option value="bluechips">Blue chips</option>${state.grupos.filter(g=>g.tipo==='carteira').map(g=>`<option value="${esc(g.id)}">${esc(g.nome)}</option>`).join('')}</optgroup>`;$('#news-group').value=grupo.id;
    $('#news-window').value=String(state.janelaPadrao);
    $('#news-status').textContent=state.automatico?'Atualização às 7h · dias úteis':state.configurado?'Geração disponível':'Ativação pendente';
    $('#news-setup').hidden=state.configurado;
    $('#news-setup').textContent='A estrutura está pronta. Para gerar notícias, falta configurar a chave da OpenAI no Prisma.';
    universo();buttons();await loadEdition();
   }catch(e){error(e.message);$('#news-content').innerHTML='<p>Não foi possível carregar as notícias. <button class="btn" id="news-retry">Tentar novamente</button></p>';}
  }
  $('#news-group').addEventListener('change',async()=>{grupo=state.grupos.find(g=>g.id===$('#news-group').value);universo();buttons();await loadEdition();},{signal:lifecycle.signal});
  $('#news-date').addEventListener('change',()=>loadEdition($('#news-date').value),{signal:lifecycle.signal});
  raiz.addEventListener('click',async e=>{
   const id=e.target.closest('button')?.id;if(!id)return;
   if(id==='news-retry')return load();
   if(id==='news-bluechips-save'&&!busy){
    const button=e.target.closest('button');button.disabled=true;
    try{const bluechips=$('#news-bluechips').value.toUpperCase().split(/[\s,;]+/).filter(Boolean);await api('config',{}, {bluechips,versao:state.versao},'PUT');await load();toast('Lista atualizada.','ok');}catch(e){error(e.message);}finally{button.disabled=false;}return;
   }
   if(id==='news-generate'&&!busy){
    busy=true;buttons();error('');++request;
    try{await api('gerar',{}, {grupo:grupo.id,janelaHoras:Number($('#news-window').value)});if(disposed)return;await loadEdition();toast('Notícias prontas para revisar.','ok');}
    catch(e){if(!disposed)error(e.message);}finally{busy=false;if(!disposed)buttons();}return;
   }
   if(!edicao)return;
   if(id==='news-copy'){
    try{await navigator.clipboard.writeText($('#news-message').value);toast('Mensagem copiada.','ok');}catch{$('#news-editor').open=true;$('#news-message').select();toast('Selecione e copie o texto.','alerta');}
   }
   if(id==='news-download'){
    const url=URL.createObjectURL(new Blob([$('#news-message').value],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`noticias-${grupo.id}-${edicao.data_ref}.txt`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   }
   if(id==='news-save'&&!busy){
    const button=$('#news-save');button.disabled=true;
    try{const saving=edicao,mensagem=$('#news-message').value;const r=await api('mensagem',{}, {grupo:grupo.id,data:saving.data_ref,mensagem,versao:saving.versao},'PUT');if(edicao===saving)edicao={...saving,mensagem,versao:r.versao,editado_em:new Date().toISOString()};toast('Texto salvo.','ok');}catch(e){error(e.message);}finally{button.disabled=false;}
   }
  },{signal:lifecycle.signal});
  await load();return ()=>{disposed=true;++request;lifecycle.abort();};
 },
};
