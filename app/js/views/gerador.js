import * as store from '../store.js';
import { contextoDe } from '../main.js';
import { carregarPrecos } from '../api.js';
import { consolidar } from '../engine.js';
import { esc, toast } from '../ui.js';
import { criarCliente } from '../../gerador/client.js';
import { montarMotor } from '../../gerador/app.js';
import { montarCarteirasCasa } from '../../gerador/casa.js';
import { montarCliente } from '../../gerador/carteira.js';

const client=criarCliente();
let assets;
function carregarAssets() {
  if (!assets) assets = (async () => {
    const link = document.createElement('link'); link.rel='stylesheet'; link.href='/app/gerador/native.css';
    document.head.append(link);
    for (const file of ['lib/jspdf.umd.min.js','lib/jspdf.plugin.autotable.min.js','lib/xlsx.full.min.js','lib/pptxgen.bundle.js','lib/deck-bg.js','lib/logos.js','lib/fonts.js','classification.js','data.js','pdf.js','pptx.js']) {
      await new Promise((resolve,reject) => {
        const s=document.createElement('script');s.src='/app/gerador/'+file;
        s.onload=resolve;s.onerror=()=>reject(new Error('Não foi possível carregar '+file));document.head.append(s);
      });
    }
  })().catch(e=>{assets=null;throw e;});
  return assets;
}
export default {
  precisaCarteira: false,
  titulo: () => '<h1>Assessoria patrimonial</h1><span class="rotulo">Prisma Interno · propostas e alocação</span>',
  acoes: () => '',
  async montar(raiz) {
    raiz.innerHTML='<p class="mudo">Carregando ações, teses e carteiras…</p>';
    const [template] = await Promise.all([fetch('/app/gerador/template.html').then(r=>{if(!r.ok)throw new Error('Falha ao carregar a tela.');return r.text();}),carregarAssets()]);
    raiz.innerHTML='<div class="stock-picking">'+template+'</div><div class="sp-cliente" hidden></div>';
    const root=raiz.querySelector('.stock-picking'), panel=raiz.querySelector('.sp-cliente');
    let disposePanel, house, disposed=false;
    function go(key) {
      if (key === 'documents') key = 'build';
      if (key === 'models') house?.refresh();
      root.querySelectorAll('.sp-config-menu').forEach(d=>d.open=false);
      root.querySelectorAll('.tab').forEach(el=>{const active=el.dataset.tab===key;el.classList.toggle('is-active',active);el.setAttribute('aria-selected',String(active));});
      root.querySelectorAll('.tabpane').forEach(el=>el.classList.toggle('is-active',el.dataset.pane===key));
      history.replaceState(null,'','#/gerador/'+key);
    }
    const engine=await montarMotor(root,client,go,c=>{sessionStorage.setItem('prisma.simulador.importacao',JSON.stringify(c));location.hash='#/simulador';});
    house=montarCarteirasCasa(root,go,{
      async load() {
        // Mesma base, cotações e consolidação da tela Carteiras.
        return Promise.all(store.carteiras().map(async carteira => {
          try {
            const transacoes=store.transacoes(carteira.id);
            const tickers=[...new Set(transacoes.map(t=>t.ticker).filter(Boolean))];
            const precos=tickers.length ? await carregarPrecos(tickers) : {cotacoes:{}};
            const posicoes=consolidar(transacoes,precos.cotacoes).abertas;
            return {...carteira, ativos:posicoes.map(p=>({ticker:p.ticker,nome:p.nome,pct:p.peso*100})),
              semCotacao:posicoes.some(p=>!p.temPreco)};
          } catch { return {...carteira,ativos:[],erro:'Não foi possível carregar as posições.'}; }
        }));
      },
      subscribe: store.aoMudar,
    });
    root.querySelectorAll('[data-sp-go]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.spGo)));
    const extra=document.createElement('div');extra.className='sp-import';
    extra.innerHTML=`<label>Posições de uma carteira do Prisma<select id="gerador-origem"><option value="">Selecione a carteira</option>${store.carteiras().map(c=>`<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('')}</select></label><button class="btn" id="gerador-importar" disabled>Carregar posições</button><span>Importa as posições atuais para uma nova proposta.</span>`;
    root.querySelector('#prismaPositions').append(extra);
    const select=extra.querySelector('select'), button=extra.querySelector('button');
    select.addEventListener('change',()=>button.disabled=!select.value);
    button.addEventListener('click',async()=>{button.disabled=true;try{const ctx=await contextoDe(select.value);if(!ctx.consolidado.abertas.length)throw new Error('Esta carteira não tem posições abertas.');engine.importPositions(ctx.consolidado.abertas.map(p=>({ticker:p.ticker,name:p.nome,qty:p.qtd,precoMedio:p.pm,precoAtual:p.preco})),ctx.carteira.nome);}catch(e){toast(e.message,'erro');}finally{button.disabled=!select.value;}});
    const simulate=document.createElement('button');simulate.className='btn btn--accent';simulate.textContent='Simular no Prisma';simulate.addEventListener('click',engine.simulate);
    root.querySelector('#btnAutoPick').parentNode.append(simulate);
    const backup=root.querySelector('#btnBackupPrisma');
    backup.addEventListener('click',async()=>{backup.disabled=true;try{const data=await client.json('backup');const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`prisma-carteiras-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){toast(e.message,'erro');}finally{backup.disabled=false;}});
    async function openPanel(params) {
      disposePanel?.(); root.hidden=true;panel.hidden=false;panel.innerHTML='<p>Carregando carteira…</p>';
      const r=await fetch('/app/gerador/cliente-template.html');if(disposed)return;
      if(!r.ok){panel.textContent='Não foi possível carregar a tela. Recarregue a página.';return;}
      panel.innerHTML=await r.text();
      const cleanup=await montarCliente(panel,client,params,()=>{disposePanel?.();panel.hidden=true;root.hidden=false;go('clients');});
      if(disposed)cleanup();else disposePanel=cleanup;
    }
    root.addEventListener('click',e=>{const a=e.target.closest('.pcard__painel');if(!a)return;e.preventDefault();const query=a.getAttribute('href').split('?')[1];history.replaceState(null,'',a.getAttribute('href'));openPanel(new URLSearchParams(query));});
    const initial=location.hash.split('/')[2] || 'build';const [key,query]=initial.split('?');
    if(key==='clients'&&query)await openPanel(new URLSearchParams(query));else go(key==='documents'?'build':root.querySelector(`[data-tab="${CSS.escape(key)}"]`)?key:'build');
    return ()=>{disposed=true;engine.dispose();house.dispose();disposePanel?.();};
  },
};
