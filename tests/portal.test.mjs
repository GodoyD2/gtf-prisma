import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import '../research/capas-arte.js';
import '../research/estante.js';

const ler = path => fs.readFileSync(new URL('../'+path, import.meta.url), 'utf8');
const fonte = ler('research/portal.js');
function preparar(metas={},dados={}) {
  const eventos={}, perguntas=[{textContent:'Guia de ações'},{textContent:'Inscrição nas aulas'}], status={};
  const document={
    querySelector(s){
      const nome=s.match(/^meta\[name="(.+)"\]$/)?.[1];
      return metas[nome]?{content:metas[nome]}:null;
    },
    querySelectorAll:s=>s==='.tl-duvidas details'?perguntas:[],
    addEventListener:(tipo,fn)=>{eventos[tipo]=fn;},
    getElementById:id=>id==='tl-sem'?status:null
  };
  const window={document,addEventListener(){},PrismaEstante:globalThis.PrismaEstante};
  vm.runInNewContext(fonte,{window,URL});
  const api=window.PrismaPortal;
  const d={VIEWS:{planos:{},fii:{html:()=>'<p>Fundo</p>'}},P:{hoje:'2026-12-18',guia:{mes:'Dezembro 2026',cobertas:10}},agoraSp:()=>null,EMP:{},lerSeguindo:()=>[],...dados};
  return {api,rotas:api.paginas(d),eventos,perguntas,status};
}
test('Produção conserva as rotas reais dos serviços com sessão e das fichas',()=>{
  const {api,rotas}=preparar();
  assert.equal(api.previa,false);
  for(const id of ['guia','simulador','minha-carteira','entrar','conta','fii'])assert.equal(id in rotas,false);
  const html=ler('research/index.html');
  assert.doesNotMatch(html,/prisma-previa|prisma-research-preview|prismabythelink\.vercel/);
  assert.ok(html.includes('href="#/entrar"'));
  assert.ok(html.includes('src="/research/dados.js"'));
  for(const [,src] of html.matchAll(/<script src="\/(research\/[^"]+)"/g)){
    if(src!=='research/dados.js') assert.ok(fs.existsSync(new URL('../'+src,import.meta.url)),src);
  }
});
test('Prévia mantém a sessão e o acesso aos PDFs no domínio da plataforma',()=>{
  const {rotas}=preparar({'prisma-previa':'sim'});
  for(const id of ['entrar','conta','simulador','minha-carteira'])assert.ok(rotas[id].html().includes('https://prismabythelink.vercel.app/#/'+id));
  for(const id of ['acoes','bdrs'])assert.ok(rotas.guia.html(id).includes('https://prismabythelink.vercel.app/#/guia/'+id));
  assert.equal(rotas.fii.html(),'<p>Fundo</p>');
  assert.match(rotas.fii.html('TGAR11'),/prismabythelink\.vercel\.app\/#\/fii\/TGAR11/);
});
test('Catálogo tem seis páginas únicas com imagem, título e link próprio',()=>{
  const {api,rotas}=preparar();
  assert.equal(new Set(api.cursos.map(c=>c[0])).size,6);
  const html=rotas.cursos.html();
  for(const [id,nome] of api.cursos){
    assert.ok(html.includes('href="#/cursos/'+id+'"'));
    assert.ok(rotas.cursos.html(id).includes('<h1>'+nome+'</h1>'));
    assert.equal(rotas.cursos.titulo(id),nome);
    assert.ok(fs.existsSync(new URL('../research/unidades/'+id+'.jpg', import.meta.url)));
  }
  assert.equal(rotas.cursos.html('desconhecido'),html);
});
test('Os canais precisam ser HTTPS e não aceitam credenciais embutidas',()=>{
  const {rotas}=preparar({'tl-curso-tf':'https://aula.example.org/tf','tl-aulas':'https://aula.example.org/','tl-contato':'javascript:alert(1)','tl-comunidade':'https://a:b@invalid.test'});
  assert.match(rotas.cursos.html('tf'),/aula.example.org\/tf/);
  assert.match(rotas.cursos.html('zero'),/aula.example.org\//);
  assert.doesNotMatch(rotas.comunidade.html(),/invalid.test/);
  assert.doesNotMatch(rotas.ajuda.html(),/javascript:/);
});
test('A pesquisa de ajuda ignora acentos e avisa quando não há respostas',()=>{
  const {eventos,perguntas,status}=preparar();
  const buscar=value=>eventos.input({target:{id:'tl-pergunta',value}});
  buscar(' ACOES ');
  assert.deepEqual(perguntas.map(p=>p.hidden),[false,true]);
  buscar('inscricao');assert.deepEqual(perguntas.map(p=>p.hidden),[true,false]);
  buscar('xyz');assert.equal(status.hidden,false);
  buscar('');assert.equal(status.hidden,true);
});
test('Comunidade prioriza boletins publicados, escapa os títulos e ignora favoritos removidos',()=>{
  const P={hoje:'2026-12-18',posts:[{data:'2026-12-19',titulo:'Amanhã',id:'futuro'},{data:'2026-12-17',titulo:'Anterior',id:'a'},{data:'2026-12-18',titulo:'<Atual>',id:'b#2'}]};
  const {rotas}=preparar({},{P,lerSeguindo:()=>['ANTIGA']});
  const html=rotas.comunidade.html();
  assert.ok(html.includes('#/post/b%232')&&html.indexOf('&lt;Atual&gt;')<html.indexOf('Anterior'));
  assert.doesNotMatch(html,/Amanhã|<Atual>|ANTIGA|undefined/);
});
test('Enter na busca abre a ficha uma única vez e cancela a ativação do botão',()=>{
  const app=ler('research/app.js');
  const bloco=app.slice(app.indexOf("  campo.addEventListener('keydown'",app.indexOf('  function abrirBusca()')),app.indexOf("  res.addEventListener('click'",app.indexOf('  function abrirBusca()')));
  let handler,abriu=0,fechou=0,foco=0,preveniu=false;
  const ctx={campo:{addEventListener:(_,fn)=>{handler=fn;}},itens:[{href:'#/acao/PETR4'}],sel:0,fecharTudo(){fechou++;},conteudo:{focus(){foco++;}},location:{set hash(v){assert.equal(v,'#/acao/PETR4');abriu++;}}};
  vm.runInNewContext(bloco,ctx);
  handler({key:'Enter',preventDefault(){preveniu=true;}});
  assert.deepEqual([abriu,fechou,foco,preveniu],[1,1,1,true]);
  handler({key:'Enter',isComposing:true});
  assert.equal(abriu,1);
});
test('A impressão incorpora as gravuras de Ações e BDRs no HTML temporário',()=>{
  const fonte=ler('scripts/site-guias-pdf.mjs');
  const ctx={globalThis:{PrismaCapas:globalThis.PrismaCapas},fs,RAIZ:new URL('../',import.meta.url).pathname,path:{join:(r,p)=>r+p},css:'',paginasDoGuia:({arte})=>({paginas:[arte.svg]}),folhasHtml:paginas=>paginas[0]};
  vm.runInNewContext(fonte.slice(fonte.indexOf('function paginaHtml('),fonte.indexOf('async function imprimir(')),ctx);
  for(const livro of ['acoes','bdrs']){
    const {html}=ctx.paginaHtml({livro,edicao:{mes:'2026-12'}});
    assert.match(html,/data:image\/webp;base64,UklG/);
    assert.doesNotMatch(html,/href="\/research\/editorial/);
  }
});
