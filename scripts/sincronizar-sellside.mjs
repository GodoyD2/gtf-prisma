// Drive Desktop → extração incremental → índice → banco privado do Prisma.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawn} from 'node:child_process';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
import {carregarEnv} from '../api/_core.js';
import {listarArquivos,pdfsSemTexto,prepararFilaPdf} from './_sellside-arquivos.mjs';
import {compactarCatalogo} from '../api/_research.js';
carregarEnv();
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const work=path.join(root,'cache','sellside-sync'),texts=path.join(work,'SellSide-Texto');fs.mkdirSync(texts,{recursive:true});
const lock=path.join(work,'lock.json');
if(fs.existsSync(lock)){const l=JSON.parse(fs.readFileSync(lock));let active=false;try{process.kill(l.pid,0);active=true;}catch{}if(active){console.log('Sincronização já em andamento.');process.exit(0);}}
fs.writeFileSync(lock,JSON.stringify({pid:process.pid,em:new Date().toISOString()}));
function run(cmd,args,input){return new Promise((resolve,reject)=>{const p=spawn(cmd,args,{cwd:root,stdio:['pipe','pipe','pipe']});let out='',err='';const timer=setTimeout(()=>p.kill('SIGTERM'),25*60*1000);timer.unref();p.on('close',()=>clearTimeout(timer));p.on('error',()=>clearTimeout(timer));p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('error',reject);p.on('close',code=>code!==0?reject(new Error(`${path.basename(cmd)} falhou (${code}): ${err.slice(-180)}`)):resolve(out));p.stdin.on('error',()=>{});p.stdin.end(input||'');});}
// A camada interna .Encrypted do File Provider não contém o acervo completo.
function find(dir,depth=5){if(depth<0)return;let entries;try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch{return;}for(const e of entries){if(!e.isDirectory()||e.name==='.Encrypted')continue;const p=path.join(dir,e.name);if(e.name==='SellSide-Texto')return path.dirname(p);const r=find(p,depth-1);if(r)return r;}}
const hdr=()=>({apikey:process.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,'Content-Type':'application/json'});
const url=()=>process.env.SUPABASE_URL+'/rest/v1/sx_base';
// Desde 05/11/2026 a rodada das 7h morria com "The operation was aborted due to timeout": às 7h o
// Mac costuma estar em despertar escuro e a rede anda devagar, e cada rodada baixava e regravava os
// dois índices inteiros (~4,5 MB cada) com 30 a 60 s de limite, mesmo sem relatório novo. Agora:
// limite de 180 s, duas novas tentativas, e nada sobe quando o conteúdo é o mesmo da última vez.
const espera=(ms)=>new Promise((r)=>setTimeout(r,ms));
async function pedir(endereco,opcoes,rotulo){
 let ultimo;
 for(let tentativa=1;tentativa<=3;tentativa++){
  try{
   const r=await fetch(endereco,{...opcoes,signal:AbortSignal.timeout(180000)});
   if(r.ok||(r.status<500&&r.status!==429))return r;
   ultimo=new Error(`${rotulo}: HTTP ${r.status}`);
  }catch(e){ultimo=new Error(`${rotulo}: ${e.message}`);}
  if(tentativa<3){console.log(`${ultimo.message}; tentando de novo (${tentativa + 1} de 3).`);await espera(tentativa*15000);}
 }
 throw ultimo;
}
async function publish(id,payload){const r=await pedir(url()+'?on_conflict=id',{method:'POST',headers:{...hdr(),Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({id,payload,atualizado_em:new Date().toISOString()})},`publicação de ${id}`);if(!r.ok)throw new Error(`Publicação de ${id} falhou: HTTP ${r.status}`);}
// Só o carimbo do que está publicado: hash do conteúdo e quantidade de itens, sem baixar o payload.
// Linha gravada antes de existir `qtd` (até 10/11/2026) obriga a baixar uma vez para contar.
async function publicado(id){
 const r=await pedir(url()+`?id=eq.${id}&select=hash:payload->>hash,hashConteudo:payload->>hashConteudo,qtd:payload->>qtd`,{headers:hdr()},`leitura de ${id}`);
 if(!r.ok)throw new Error(`Falha ao conferir ${id}: HTTP ${r.status}`);
 const linha=(await r.json())[0];if(!linha)return null;
 let qtd=Number(linha.qtd);
 if(!Number.isFinite(qtd)||linha.qtd===null){
  const c=await pedir(url()+`?id=eq.${id}&select=payload`,{headers:hdr()},`leitura completa de ${id}`);
  if(!c.ok)throw new Error(`Falha ao conferir ${id}: HTTP ${c.status}`);
  qtd=(await c.json())[0]?.payload?.itens?.length||0;
 }
 return {hash:linha.hash,hashConteudo:linha.hashConteudo,qtd};
}
const hashDe=(v)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
// O indexador lê com 24 trabalhadores e devolve os itens na ordem em que terminam: o mesmo acervo
// sai em ordem diferente a cada rodada (conferido em 10/11/2026, conteúdo idêntico). O hash é
// sobre a lista ordenada, senão toda rodada pareceria mudança.
const hashDaLista=(lista)=>hashDe(lista.map((x)=>JSON.stringify(x)).sort());

try{
 if(!process.env.SUPABASE_URL||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new Error('Banco do Prisma não configurado neste Mac.');
 const drive=process.env.PRISMA_SELLSIDE_PASTA||find(path.join(os.homedir(),'Library','CloudStorage'));
 if(!drive)throw new Error('Drive indisponível. Mantido o último acervo publicado.');
 // Pasta montada não quer dizer Drive vivo: com o app fechado ela mostra a última lista conhecida.
 try{const {execFileSync}=await import('node:child_process');execFileSync('/usr/bin/pgrep',['-x','Google Drive'],{stdio:'ignore'});}
 catch{if(!process.env.PRISMA_SELLSIDE_PASTA)throw new Error('Google Drive para Desktop fechado: a pasta mostra a lista antiga de arquivos. Abra o app e rode de novo.');}
 console.log('Drive encontrado; conferindo o acervo de relatórios.');
 const sourceText=path.join(drive,'SellSide-Texto'),sourcePdf=path.join(drive,'SellSide');
 const original=await listarArquivos(sourceText,'.txt');console.log(`${original.length} textos encontrados.`);
 const pdfs=await listarArquivos(sourcePdf,'.pdf');console.log(`${pdfs.length} PDFs encontrados; conferindo as extrações pendentes.`);
 if(original.length<100||pdfs.length<100)throw new Error('Drive incompleto ou ainda sincronizando.');
 for(const rel of original){const dest=path.join(texts,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});try{fs.symlinkSync(path.join(sourceText,rel),dest);}catch(e){if(e.code!=='EEXIST')throw e;}}
 const limit=Number(process.env.PRISMA_SYNC_LOTE)||500;
 const missing=pdfsSemTexto(pdfs,original);
 const registryPath=path.join(work,'pdf-registro.json');let registry={};try{registry=JSON.parse(fs.readFileSync(registryPath));}catch{}
 const {queue,invalid}=await prepararFilaPdf(missing,sourcePdf,texts,registry);
 const batch=queue.slice(0,limit);console.log(`${original.length} textos no Drive; ${queue.length} PDFs para extrair; lote de ${batch.length}.`);
 let extracted=0,failures=0;
 if(batch.length){const binary=path.join(work,'extrair-pdf');if(!fs.existsSync(binary)||fs.statSync(binary).mtimeMs<fs.statSync(path.join(root,'scripts/sellside-extrair.swift')).mtimeMs)await run('/usr/bin/swiftc',['scripts/sellside-extrair.swift','-o',binary]);
 for(const job of batch)fs.mkdirSync(path.dirname(job.target),{recursive:true});
 // Six independent PDFKit processes allow Drive downloads to overlap.
 await Promise.all(Array.from({length:6},async(_,worker)=>{const jobs=batch.filter((_,i)=>i%6===worker);if(!jobs.length)return;const results=(await run(binary,[],jobs.map(j=>JSON.stringify(j)).join('\n')+'\n')).trim().split('\n');jobs.forEach((j,i)=>{if(results[i]==='ok'){registry[j.rel]=j.signature;extracted++;}else{registry[j.rel]='falha:'+j.signature;failures++;}});}));
 fs.writeFileSync(registryPath,JSON.stringify(registry));}
 // Keep the previous complete corpus if the Drive temporarily loses files.
 await run(process.execPath,['scripts/sellside.mjs','--pasta='+work]);
 const full=JSON.parse(fs.readFileSync(path.join(root,'cache/sellside.json')));
 const fields=['chave','casa','tipo','alvo','dt','ticker','rating','ratingBruto','precoAlvo','preco','upside','dividendYield','moeda','tickerDe','projecoes'];
 const index={geradoEm:full.geradoEm,total:full.total,porTipo:full.itens.reduce((m,x)=>(m[x.tipo]=(m[x.tipo]||0)+1,m),{}),casas:[...new Set(full.itens.map(x=>x.casa))],pendencias:full.pendencias?.length||0,itens:full.itens.filter(x=>x.tipo==='empresa'&&x.ticker&&x.dt).map(x=>Object.fromEntries(fields.map(k=>[k,x[k]??null])))};
 const hash=hashDaLista(index.itens);
 // O hash de "mudou?" cobre também as contagens, que andam com relatório setorial e macro. Carimbo
 // de hora (geradoEm, verificadoEm) fica fora, senão toda rodada pareceria diferente.
 const hashConteudo=hashDe({itens:hash,porTipo:Object.entries(index.porTipo).sort(),casas:[...index.casas].sort(),pendencias:index.pendencias,total:index.total});
 const previous=await publicado('research:acervo');
 if(previous&&index.itens.length<previous.qtd*.95)throw new Error('Índice encolheu mais de 5%; publicação interrompida para preservar os dados.');
 index.hash=hash;index.hashConteudo=hashConteudo;index.qtd=index.itens.length;index.sincronizacao={fonte:'Google Drive · Mac',verificadoEm:new Date().toISOString(),pdfs:pdfs.length,extraidos:extracted,pendentesPdf:queue.length-extracted-failures,falhasPdf:failures,ilegiveisPdf:invalid+failures};
 // A biblioteca usa todos os tipos, sem mudar o conjunto que calcula consenso.
 const catalogo=compactarCatalogo({...full,sincronizacao:index.sincronizacao});
 catalogo.hashConteudo=hashDaLista(catalogo.itens);catalogo.qtd=catalogo.itens.length;
 const previousCatalog=await publicado('research:catalogo');
 if(previousCatalog&&catalogo.itens.length<previousCatalog.qtd*.95)throw new Error('Catálogo encolheu mais de 5%; publicação interrompida para preservar os dados.');
 // Sem mudança, nada sobe. Consequência aceita: o "Drive sincronizado em" da tela passa a ser a
 // última vez que o acervo MUDOU; a última conferência fica no batimento saude:sellside.
 const publicados=[];
 if(previous?.hashConteudo!==hashConteudo){await publish('research:acervo',index);publicados.push('research:acervo');}
 if(previousCatalog?.hashConteudo!==catalogo.hashConteudo){await publish('research:catalogo',catalogo);publicados.push('research:catalogo');}
 console.log(publicados.length?`Publicado: ${publicados.join(', ')}.`:'Acervo e catálogo iguais aos publicados; nada subiu.');
 console.log(JSON.stringify({ok:true,total:index.total,empresasDocs:index.itens.length,novos:index.itens.length-(previous?.qtd||0),extraidos:extracted,pendentesPdf:index.sincronizacao.pendentesPdf,ilegiveisPdf:index.sincronizacao.ilegiveisPdf,alterado:hash!==previous?.hash,publicados}));
}catch(e){console.error('Sincronização não concluída:',e.message);process.exitCode=1;}finally{fs.unlinkSync(lock);}
