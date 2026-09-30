import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executarGerador, lerRegistroGerador } from '../api/_gerador.js';

test('propostas isoladas, conflitos entre sessões e exclusão com versão', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'prisma-gerador-test-'));
  process.env.PRISMA_GERADOR_ARQUIVO = path.join(temp, 'dados.json');
  const call = (acao, method='GET', body={}, id) => executarGerador({ method, query:{acao,id}, body });
  const rec = name => ({name, data:{client:{name},prev:[],next:[{ticker:'ITUB4',weight:100}]}});
  try {
    const cfg = {params:{maxStock:15,maxGroup:25,minSectors:5,maxTurnaround:25},recommended:[],classification:[]};
    assert.equal((await call('config','PUT',{data:cfg})).status,428);
    const config = await call('config','PUT',{data:cfg,versao:null});
    assert.equal(config.status,200);
    assert.equal((await call('config','PUT',{data:cfg,versao:null})).status,409);
    assert.equal((await call('config','PUT',{data:{...cfg,params:{...cfg.params,maxStock:-1}},versao:config.body.updated_at})).status,400);
    const a = await call('carteira','PUT',{rec:rec('A'),versao:null},'a');
    const b = await call('carteira','PUT',{rec:rec('B'),versao:null},'b');
    assert.equal(a.status,200); assert.equal(b.status,200);
    const edited = await call('carteira','PUT',{rec:rec('A editada'),versao:a.body.updated_at},'a');
    assert.equal(edited.status,200);
    const stale = await call('carteira','PUT',{rec:rec('A antiga'),versao:'2000-01-01T00:00:00Z'},'a');
    assert.equal(stale.status,409);
    assert.equal((await call('carteira','GET',{},'a')).body.name,'A editada');
    assert.equal((await call('carteira','GET',{},'b')).body.name,'B');
    assert.deepEqual((await call('config')).body.data,cfg);
    assert.equal((await call('carteiras')).body.length,2);
    assert.equal((await call('carteira','PUT',{rec:rec('A de outra aba'),versao:a.body.updated_at},'a')).status,409);
    assert.equal((await call('carteira','DELETE',{versao:'2000-01-01T00:00:00Z'},'b')).status,409);
    assert.equal((await call('carteira','DELETE',{versao:b.body.updated_at},'b')).status,200);
    assert.equal((await call('carteiras')).body.length,1);
    assert.equal((await call('backup')).body.registros.length,2);
    assert.equal(await lerRegistroGerador('carteira:b'),null);
    assert.equal((await call('carteira','GET',{},'../default')).status,400);
    assert.equal((await call('casa','DELETE')).status,405);
  } finally { delete process.env.PRISMA_GERADOR_ARQUIVO; fs.rmSync(temp,{recursive:true,force:true}); }
});

test('nenhum dado de clientes sem login, inclusive backup e cotações', async () => {
  process.env.SUPABASE_URL='https://example.invalid'; process.env.SUPABASE_ANON_KEY='test';
  try {
    for (const acao of ['config','carteiras','cliente','clientes','casa','backup','quote','cotacoes']) {
      assert.equal((await executarGerador({query:{acao}})).status,401,acao);
    }
    assert.equal((await executarGerador({method:'PUT',query:{acao:'config'},body:{}})).status,401);
  } finally { delete process.env.SUPABASE_URL; delete process.env.SUPABASE_ANON_KEY; }
  process.env.VERCEL='1';
  try { assert.equal((await executarGerador()).status,503); }
  finally { delete process.env.VERCEL; }
});
