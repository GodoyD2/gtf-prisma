import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gruposDaBase } from '../api/_noticias-grupos.js';
import { gerarEdicao, validarEscolha, montarMensagem, MODELO, janelaPadrao } from '../api/_noticias-gerar.js';
import { criarColetor, linkCanonico } from '../api/_noticias-fontes.js';
import { gravarRegistro, lerRegistro } from '../api/_noticias-store.js';
import { executarNoticias, cronAutorizado } from '../api/_noticias.js';

const ativo={ticker:'PETR4',nome:'Petrobras',aliases:['Petrobras']};
const noticia={tickers:['PETR4'],empresa:'Petrobras',titulo:'Petrobras anuncia dividendos',resumo:'Petrobras anunciou dividendos.',url:'https://www.infomoney.com.br/mercados/petrobras/',fonte:'InfoMoney',data:'2026-09-19T12:00:00Z'};
const escolha={itens:[{id:0,ticker:'PETR4',prova:'Petrobras',headline:'Petrobras anuncia pagamento de dividendos'}]};

test('usa posições vigentes: venda encerra ticker e nova compra entra sem cadastro duplicado',()=>{
 const base={carteiras:[{id:'casa',nome:'Casa'}],transacoes:[{carteiraId:'casa',ticker:'PETR4',tipo:'compra',dt:'2026-01-01',qtd:10,preco:20}]};
 assert.deepEqual(gruposDaBase(base).find(g=>g.id==='casa').ativos.map(a=>a.ticker),['PETR4']);
 base.transacoes.push({carteiraId:'casa',ticker:'PETR4',tipo:'venda',dt:'2026-01-02',qtd:10,preco:21},{carteiraId:'casa',ticker:'VALE3',tipo:'compra',dt:'2026-01-02',qtd:3,preco:20});
 assert.deepEqual(gruposDaBase(base).find(g=>g.id==='casa').ativos.map(a=>a.ticker),['VALE3']);
 const grupos=gruposDaBase(base,{bluechips:['ITUB4','VALE3']});
 assert.deepEqual(grupos.find(g=>g.id==='bluechips').ativos.map(a=>a.ticker),['ITUB4','VALE3']);
 assert.deepEqual(grupos.find(g=>g.id==='geral').ativos.map(a=>a.ticker),['ITUB4','VALE3']);
});
test('headline curta, prova vinculada à empresa e URL sempre retirada da fonte',()=>{
 const result=validarEscolha(escolha,[noticia],[ativo]);assert.equal(result[0].url,noticia.url);
  for(const patch of [{id:99},{ticker:'VALE3'},{prova:'dividendos'},{headline:'Palavra '.repeat(40)},{prova:'Petrobras compra empresa'}])
  assert.deepEqual(validarEscolha({itens:[{...escolha.itens[0],...patch}]},[noticia],[ativo]),[]);
 assert.deepEqual(validarEscolha(escolha,[{...noticia,url:'javascript:alert(1)'}],[ativo]),[]);
 assert.deepEqual(validarEscolha({itens:[{id:0,ticker:'VALE3',prova:'vale',headline:'Vale apresenta resultado'}]},[{...noticia,tickers:['VALE3'],titulo:'Investir vale a pena',resumo:''}],[{ticker:'VALE3',nome:'Vale'}]),[]);
 assert.equal(linkCanonico('https://exemplo.com/a?id=1&utm_source=x'),'https://exemplo.com/a?id=1');
 assert.equal(linkCanonico('https://user:pass@exemplo.com'),'');
 const mensagem=montarMensagem({nome:'Casa',itens:result,data_ref:'2026-09-19'});
 assert.match(mensagem,/^\*GTF Capital \| Noticiário corporativo\*/);assert.match(mensagem,/19\/09\/2026/);assert.match(mensagem,/\*🇧🇷 Brasil\*/);assert.match(mensagem,/• \*PETR4\* — Petrobras anuncia pagamento de dividendos/);assert.match(mensagem,/  _InfoMoney_/);assert.doesNotMatch(mensagem,/https:\/\//);assert.match(mensagem,/carteiras automatizadas e algumas das maiores empresas do Brasil e do mundo\._$/);assert.doesNotMatch(mensagem,/Conteúdo informativo/);assert.doesNotMatch(mensagem,/Petrobras anunciou dividendos/);
});
test('Responses usa Terra, schema estrito e saída completa; falha não vira mensagem sem notícia',async()=>{
 process.env.OPENAI_API_KEY='test-only';
 const grupo={id:'bluechips',nome:'Blue chips',ativos:[ativo]},coletor={stats:{respostas:1,falhas:0},coletar:async()=>[noticia]};
 try{
  const ed=await gerarEdicao(grupo,{coletor,fetcher:async(url,req)=>{
   assert.equal(url,'https://api.openai.com/v1/responses');const b=JSON.parse(req.body);assert.equal(b.model,MODELO);assert.equal(b.store,false);assert.equal(b.text.format.strict,true);assert.equal(b.reasoning.effort,'low');
   return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(escolha)}]}],usage:{input_tokens:100,output_tokens:20}});
  }});assert.equal(ed.itens.length,1);assert.equal(ed.modelo,'gpt-5.6-terra');
  await assert.rejects(gerarEdicao(grupo,{coletor,fetcher:async()=>Response.json({status:'incomplete',output:[]})}),/não concluiu/);
  await assert.rejects(gerarEdicao(grupo,{coletor:{stats:{respostas:0},coletar:async()=>[]}}),/fontes não responderam/);
 }finally{delete process.env.OPENAI_API_KEY;}
 await assert.rejects(gerarEdicao(grupo),/chave da OpenAI/);
 assert.equal(janelaPadrao(new Date('2026-09-21T10:00:00Z')),78);
});
test('coleta descarta matérias antigas e futuras, conserva charset e registra indisponibilidade',async()=>{
 const xml=`<?xml version="1.0" encoding="UTF-8"?><rss><channel><item><title>Petrobras anuncia dividendos</title><link>https://valor.globo.com/a</link><description>Petrobras anuncia dividendos.</description><pubDate>Sat, 19 Sep 2026 12:00:00 GMT</pubDate></item><item><title>Petrobras antiga</title><link>https://valor.globo.com/antiga</link><pubDate>Sat, 01 Aug 2026 12:00:00 GMT</pubDate></item><item><title>Petrobras futura</title><link>https://valor.globo.com/futura</link><pubDate>Sat, 30 Sep 2026 12:00:00 GMT</pubDate></item></channel></rss>`;
 const collector=criarColetor({agora:new Date('2026-09-20T00:00:00Z'),fetcher:async url=>url.includes('wp-json')?Response.json([]):new Response(xml,{headers:{'Content-Type':'text/xml'}})});
 const rows=await collector.coletar([ativo],new Date('2026-09-18T00:00:00Z'));
 assert.equal(rows.length,1);assert.equal(rows[0].titulo,'Petrobras anuncia dividendos');assert.ok(collector.stats.respostas>0);
});
test('versão impede sobrescrita concorrente e somente registros de notícias são gravados',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'prisma-news-test-'));process.env.PRISMA_NOTICIAS_ARQUIVO=path.join(dir,'db.json');
 try{
  const row=await gravarRegistro('noticias:config',{bluechips:['PETR4']},null);
  await assert.rejects(gravarRegistro('noticias:config',{bluechips:['VALE3']},null),{status:409});
  assert.deepEqual((await lerRegistro('noticias:config')).payload.bluechips,['PETR4']);
  await gravarRegistro('noticias:config',{bluechips:['VALE3']},row.atualizado_em);
  await assert.rejects(gravarRegistro('default',{},null),{status:400});
 }finally{delete process.env.PRISMA_NOTICIAS_ARQUIVO;fs.rmSync(dir,{recursive:true});}
});
test('BDRs consultam feeds brasileiros e reconhecem Meta e Google sem confundir metas comuns',async()=>{
 const grupo=gruposDaBase({}, {bluechips:['M1TA34','GOGL34']}).find(g=>g.id==='bluechips');
 const artigos=[
  ['Meta tem impulso na bolsa com novo agente pessoal','meta','Que reviravolta para a Meta Platforms.'],
  ['Meta de inflação segue no centro do debate','inflacao','Meta de inflação não muda.'],
  ['Google anuncia investimento em centro de dados','google',''],
 ];
 const xml=`<rss><channel>${artigos.map(([titulo,id,resumo])=>`<item><title>${titulo}</title><link>https://valor.globo.com/${id}</link><description>${resumo}</description><pubDate>Tue, 22 Sep 2026 12:02:37 GMT</pubDate></item>`).join('')}</channel></rss>`;
 const pedidos=[];
 const coletor=criarColetor({agora:new Date('2026-09-22T15:00:00Z'),fetcher:async url=>{
  pedidos.push(url);
  if(url.includes('/wp-json/'))return Response.json([]);
  return new Response(url==='https://pox.globo.com/rss/valor/empresas'?xml:'<rss><channel/></rss>');
 }});
 const rows=await coletor.coletar(grupo.ativos,new Date('2026-09-21T09:00:00Z'));
 assert.deepEqual(rows.map(n=>n.url).sort(),['https://valor.globo.com/google','https://valor.globo.com/meta']);
 assert.ok(pedidos.some(u=>u.includes('search=Meta')));
 assert.ok(pedidos.some(u=>u.includes('search=Google')));
 const id=rows.findIndex(n=>n.url.endsWith('/meta'));
 assert.equal(validarEscolha({itens:[{id,ticker:'M1TA34',prova:'Meta',headline:artigos[0][0]}]},rows,grupo.ativos).length,1);
 assert.equal(validarEscolha({itens:[{id:0,ticker:'M1TA34',prova:'Meta',headline:artigos[1][0]}]},[{...rows[id],titulo:artigos[1][0],resumo:artigos[1][2]}],grupo.ativos).length,0);
});
test('feed Nasdaq volumoso não remove a matéria brasileira das primeiras vagas da BDR',async()=>{
 const grupo=gruposDaBase({}, {bluechips:['M1TA34']}).find(g=>g.id==='bluechips');
 const item=(id,data)=>`<item><title>Meta anuncia investimento ${id}</title><link>https://example.com/${id}</link><pubDate>${data}</pubDate></item>`;
 const coletor=criarColetor({agora:new Date('2026-09-22T18:00:00Z'),fetcher:async url=>{
  if(url.includes('/wp-json/'))return Response.json([]);
  const itens=url.includes('nasdaq.com')?Array.from({length:8},(_,i)=>item(`nasdaq-${i}`,'Tue, 22 Sep 2026 15:00:00 GMT')).join(''):
    url==='https://pox.globo.com/rss/valor/empresas'?item('valor','Tue, 22 Sep 2026 12:00:00 GMT'):'';
  return new Response(`<rss><channel>${itens}</channel></rss>`);
 }});
 const rows=await coletor.coletar(grupo.ativos,new Date('2026-09-21T09:00:00Z'));
 assert.equal(rows.length,6);
 assert.ok(rows.slice(0,3).some(n=>n.fonte==='Valor Empresas'));
});
test('notícias e cron falham fechados sem autorização; sem chave cron não chama IA',async()=>{
 process.env.SUPABASE_URL='https://example.invalid';process.env.SUPABASE_ANON_KEY='test';
 try{
  assert.equal((await executarNoticias()).status,401);
  assert.equal((await executarNoticias({method:'POST',body:{grupo:'bluechips'}})).status,401);
  assert.equal((await executarNoticias({query:{acao:'cron'}})).status,401);
  process.env.CRON_SECRET='test-cron';assert.equal(cronAutorizado('errado'),false);
  const r=await executarNoticias({query:{acao:'cron'},token:'test-cron'});assert.equal(r.status,200);assert.equal(r.body.pendente,true);
 }finally{delete process.env.SUPABASE_URL;delete process.env.SUPABASE_ANON_KEY;delete process.env.CRON_SECRET;}
});
