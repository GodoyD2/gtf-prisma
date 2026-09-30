import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const source=(await fs.readFile(new URL('../app/gerador/client.js',import.meta.url),'utf8')).replace("import * as auth from '/app/js/auth.js';","const auth={cabecalho:async()=>({})};");
const {criarCliente}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
test('recupera confirmação perdida sem depender da ordem de chaves do banco',async(t)=>{
 const map=new Map([['prisma.gerador.configVersion','v1'],['prisma.gerador.configSent',JSON.stringify({data:{params:{a:1,b:2},recommended:[]}})]]);
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({updated_at:'v2',data:{recommended:[],params:{b:2,a:1}}})));
 globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 t.after(()=>delete globalThis.localStorage);
 const client=criarCliente();
 const row=await client.DB.recoverPending({params:{a:1,b:3},recommended:[]});
 assert.equal(row.updated_at,'v2');assert.equal(map.get('prisma.gerador.configVersion'),'v2');
});
test('uma alteração real em outra sessão continua bloqueada',async(t)=>{
 const map=new Map([['prisma.gerador.configVersion','v1'],['prisma.gerador.configSent',JSON.stringify({data:{recommended:['A']}})]]);
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({updated_at:'v2',data:{recommended:['B']}})));
 globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};t.after(()=>delete globalThis.localStorage);
 await assert.rejects(criarCliente().DB.recoverPending({recommended:['C']}),/Outra sessão/);
 assert.equal(map.get('prisma.gerador.configVersion'),'v1');
});
