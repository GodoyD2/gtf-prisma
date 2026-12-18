import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import '../research/capas-arte.js';
import '../research/estante.js';
const C = globalThis.PrismaCapas;
const estante = globalThis.PrismaEstante;
const pacote = {
  guia: { mes: 'Janeiro 2027', cobertas: 117 },
  guiaBdrs: { mes: 'Fevereiro 2027', cobertas: 37 },
  carteiras: [{ nome: 'Dividendos' }],
  posts: [{ id: 'fechamento-2027-02-11', data: '2027-02-11', tipo: 'Fechamento', titulo: 'Revisão' }],
};
test('editorial: gravuras no disco, títulos independentes da arte e datas independentes entre os guias', () => {
  const html = estante.html(pacote, { setores: true });
  assert.match(html,/Jan 2027/);
  assert.match(html,/Fev 2027/);
  assert.match(html,/117 empresas/);
  assert.match(html,/37 BDRs/);
  assert.match(html,/1 carteira</);
  assert.match(html,/Fechamento<br>do mercado/);
  for (const id of ['acoes','bdrs','setores','carteiras','mercado','abertura','ponte']) {
    const caminho = '/research/editorial/' + id + '.webp';
    const bin = fs.readFileSync(new URL('..'+caminho, import.meta.url));
    assert.equal(bin.toString('ascii',8,12),'WEBP');
    if (!['abertura','ponte'].includes(id)) assert.ok(html.includes(caminho));
  }
});
test('editorial: o desenho dos guias impressos pode ser incorporado sem resolução de URL', () => {
  for (const livro of ['acoes','bdrs']) {
    const dados = fs.readFileSync(new URL('..'+C.caminho(livro), import.meta.url)).toString('base64');
    const svg = C.arte(livro, {dados});
    assert.ok(svg.includes('href="data:image/webp;base64,'+dados+'"'));
    assert.ok(!svg.includes('/research/'));
  }
  assert.equal(C.caminho('constructor'), '');
});
test('editorial: a capa com o sino ocupa o quadro inteiro e mantém a rota do post', () => {
  const html = estante.html({ ...pacote, posts: [{ id: 'dia', tipo: 'Abertura', data: '2027-01-05' }] }, {});
  assert.ok(html.includes('/research/editorial/abertura.webp'));
  assert.match(C.arte('abertura'), /viewBox="0 0 1200 1600"/);
  assert.equal(C.fundo('abertura'), '#80042c');
  assert.ok(html.includes('href="#/post/dia"'));
  assert.ok(html.includes('05 jan 2027'));
});

const modulo = fs.readFileSync(new URL('../research/editorial.js', import.meta.url), 'utf8');
function ambiente(dados = new Map(), P = pacote) {
  let clicar;
  const grupos = ['Guias', 'Carteiras', 'Boletins'].map(grupo => ({ dataset:{grupo} }));
  const grade = { dataset:{}, querySelectorAll:()=>grupos };
  const win = {
    PrismaEstante: estante, location: {hash:'#/'},
    localStorage: {getItem: k=>dados.get(k), setItem:(k,v)=>dados.set(k,v)},
    document: {
      getElementById:()=>null, querySelectorAll:()=>[], querySelector:()=>grade,
      addEventListener: (ev,cb)=>{if(ev==='click') clicar=cb;},
    },
  };
  vm.runInNewContext(modulo, {window:win});
  const deps = { P, agoraSp:()=>null, VIEWS:{setores:true}, lerSeguindo:()=>[] };
  const rotas = win.PrismaEditorial.ligar(deps);
  function click(dataset) {
    const b = {dataset, parentElement:{querySelectorAll:()=>[]}};
    clicar({target:{closest:()=>b}});
  }
  return { ...rotas, grupos, grade, click, api:win.PrismaEditorial };
}
test('editorial: a biblioteca filtra por categoria e conserva o modo de exibição',()=>{
  const dados = new Map();
  const ctx = ambiente(dados);
  const html = ctx.biblioteca.html();
  assert.equal((html.match(/data-guardar=/g)||[]).length,5);
  assert.match(html,/data-tipo="Boletins"/);
  assert.match(html,/data-vista="capas"/);
  ctx.click({tipo:'Carteiras'});
  assert.deepEqual(ctx.grupos.map(g=>g.hidden),[true,false,true]);
  ctx.click({tipo:'Todos'});
  assert.ok(ctx.grupos.every(g=>!g.hidden));
  ctx.click({modo:'lista'});
  assert.equal(ctx.grade.dataset.vista,'lista');
  assert.match(ambiente(dados).biblioteca.html(),/data-vista="lista"/);
});
test('editorial: salvar, reabrir e excluir preserva só a referência pública',()=>{
  const dados = new Map();
  const ctx = ambiente(dados);
  assert.match(ctx.salvos.html(), /Nenhuma publicação salva/);
  ctx.click({guardar:'#/guia/acoes'});
  assert.deepEqual(JSON.parse(dados.get('prisma.site.publicacoes.v1')),['#/guia/acoes']);
  const outra = ambiente(dados);
  assert.equal((outra.salvos.html().match(/data-guardar=/g)||[]).length,1);
  assert.match(outra.salvos.html(), /aria-pressed="true" data-guardar="#\/guia\/acoes"/);
  outra.click({guardar:'#/guia/acoes'});
  assert.match(ambiente(dados).salvos.html(), /Nenhuma publicação salva/);
});
test('editorial: a visualização de boletins anteriores não duplica ids e escapa os títulos',()=>{
  const posts = [...pacote.posts, {data:'2027-02-09', id:'f9', tipo:'Fechamento', titulo:'A < B & C'}];
  const ctx = ambiente(new Map(),{...pacote,posts});
  for (const p of posts) ctx.click({guardar:'#/post/'+p.id});
  const html = ctx.salvos.html();
  assert.equal((html.match(/data-grupo="Boletins"/g)||[]).length,2);
  assert.match(html,/A &lt; B &amp; C/);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  assert.doesNotMatch(ctx.api.botao('#/post/f9','" onclick="'),/ onclick="/);
});
test('editorial: a leitura posterior continua na sessão se o navegador impedir gravações',()=>{
  const ctx = ambiente({get(){return '{malformado';},set(){throw new Error('negado');}});
  assert.match(ctx.salvos.html(), /Nenhuma publicação salva/);
  ctx.click({guardar:'#/guia/acoes'});
  assert.match(ctx.salvos.html(), /Guia de Ações/);
});
test('editorial: dependências da estante, navegação e estilos permanecem na ordem de carregamento',()=>{
  const html = fs.readFileSync(new URL('../research/index.html', import.meta.url),'utf8');
  for (const grupo of [['capas-arte.js','estante.js','editorial.js','app.js'],['estilo.css','estante.css','plataforma.css','editorial.css']]) {
    let pos = -1;
    for (const arquivo of grupo) {
      const prox = html.indexOf('"/research/'+arquivo+'"');
      assert.ok(prox > pos, arquivo);
      pos = prox;
    }
  }
});
