import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../research/painel.js';
const painel = globalThis.PrismaPainel;
const ler = file => fs.readFileSync(new URL('../research/'+file,import.meta.url),'utf8');
const empresas = {
  MOTV3:{t:'MOTV3',n:'Motiva',liq:7e6,ret:{d1:.045}},
  GGBR3:{t:'GGBR3',n:'Gerdau',liq:1e6,ret:{d1:.07}},
  GGBR4:{t:'GGBR4',n:'Gerdau',liq:9e6,ret:{d1:-.02}},
};
test('Destaque e Ibovespa dividem a abertura antes das manchetes e dos relatórios',()=>{
  const home = ler('app.js').split('const Mercado = {')[1].split('montar() {')[0];
  assert.equal(home.split('carrosselHtml(slides)').length, 2);
  assert.equal(home.split('<!--portal-manchetes-->').length, 2);
  assert.match(home, /<div class="pn-dupla">[\s\S]*?class="home-faixa ed-capa"[\s\S]*?class="ed-indice"/);
  let pos = -1;
  for (const item of ['pn-dupla','carrosselHtml(slides)','home-ibov-g','<!--portal-manchetes-->','${estante}','painel.estrategias','home-pregao','painel.selecao','painel.economia','painel.agenda']) {
    const novo = home.indexOf(item);
    assert.ok(novo>pos,item);
    pos = novo;
  }
});
test('Usa logo e código da empresa identificada, sem criar associação para notícia macro',()=>{
  assert.equal(painel.emissora({titulo:'Fato relevante',tickers:['motv3.sa']},empresas),'MOTV3');
  assert.equal(painel.emissora({titulo:'Gerdau (GGBR3) anuncia dividendos',tickers:['GGBR4']},empresas),'GGBR3');
  assert.equal(painel.emissora({titulo:'Gerdau anuncia dividendos',categoria:'Empresas'},empresas),'GGBR4');
  assert.equal(painel.emissora({titulo:'Motiva divulga resultados',categoria:'Empresas'},empresas),'MOTV3');
  assert.equal(painel.emissora({titulo:'Fed mantém juros',categoria:'Internacional',tickers:['nao_existe']},empresas),'');
  assert.equal(painel.marca({tickers:['<img>']},empresas,String),'');
});
test('A faixa mantém só a primeira cópia na ordem de tabulação e fecha o ciclo em telas largas',()=>{
  const trilho = {children:[{}],insertAdjacentHTML(_,str){this.extra=str;}};
  const grupo = {getBoundingClientRect:()=>({width:720})};
  const el={clientWidth:1320,querySelector:q=>q==='.fita-grupo'?grupo:trilho,style:{setProperty(k,v){this[k]=v;}}};
  painel.faixa(el,'<a href="#/ibovespa">Ibovespa</a>');
  assert.equal(el.style['--fita-tempo'],'36s');
  assert.equal((trilho.extra.match(/aria-hidden="true"/g)||[]).length,3);
  assert.equal((trilho.extra.match(/tabindex="-1"/g)||[]).length,3);
  assert.doesNotMatch(el.innerHTML,/aria-hidden/);
  assert.match(ler('painel.css'),/animation:pn-correr .* linear infinite/);
  assert.match(ler('painel.css'),/prefers-reduced-motion:reduce/);
});
test('As duas linhas usam a mesma base no período selecionado',()=>{
  const c={nome:'Carteira',id:'c',pontos:[['2025-03-01',0],['2026-02-28',.1],['2026-03-31',.21]],bench:{a:{nome:'Índice',a:[0,.25,.30]}}};
  const h=painel.carteiras([c],'1');
  assert.match(h,/\+10,00%/);
  assert.match(h,/\+4,00%/);
  assert.match(h,/28\/02\/2026/);
  assert.doesNotMatch(h,/NaN|undefined/);
  assert.match(painel.carteiras([c]),/\+21,00%/);
});
test('O balanço exclui ações ilíquidas dos destaques e não produz percentuais vazios',()=>{
  const h=painel.balanco({mercado:{amplitude:{altas:50,baixas:10,estaveis:0}},empresas},String);
  assert.match(h,/MOTV3/);assert.match(h,/GGBR4/);assert.doesNotMatch(h,/GGBR3|NaN/);
  assert.equal(painel.balanco({mercado:{},empresas:{}},String),'');
});
test('A agenda reúne eventos e pagamentos no mesmo dia e escapa o nome do evento',()=>{
  const h=painel.agenda({hoje:'2026-12-15',empresas,agenda:[{data:'2026-12-15',titulo:'Brasil <EUA>'},{data:'2027-02-01',titulo:'Fevereiro'}]},[{pagamento:'2026-12-15',t:'GGBR4',tipos:['JCP'],valor:.25,dy:.004}],String);
  assert.equal((h.match(/data-pn-dia=/g)||[]).length,1);
  assert.match(h,/Brasil &lt;EUA&gt;/);assert.match(h,/Gerdau/);assert.doesNotMatch(h,/Fevereiro/);
});
test('A curva preserva taxas em porcentagem e omite lacunas',()=>{
  const m={curva:{vertices:[{anos:.5,pre:13.5,ipca:4},{anos:1,pre:13.75,ipca:5},{anos:2,pre:null}]}};
  assert.match(painel.curva(m),/13,75%/);assert.match(painel.curva(m,'ipca'),/5,00%/);
  assert.doesNotMatch(painel.curva(m),/null|NaN|undefined/);
});
