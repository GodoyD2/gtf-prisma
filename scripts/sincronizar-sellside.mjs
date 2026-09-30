// Drive Desktop → extração incremental → índice → banco privado do Prisma.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawn} from 'node:child_process';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
import {carregarEnv} from '../api/_core.js';
carregarEnv();
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const work=path.join(root,'cache','sellside-sync'),texts=path.join(work,'SellSide-Texto');fs.mkdirSync(texts,{recursive:true});
const lock=path.join(work,'lock.json');
if(fs.existsSync(lock)){const l=JSON.parse(fs.readFileSync(lock));let active=false;try{process.kill(l.pid,0);active=true;}catch{}if(active){console.log('Sincronização já em andamento.');process.exit(0);}}
fs.writeFileSync(lock,JSON.stringify({pid:process.pid,em:new Date().toISOString()}));
function run(cmd,args,input){return new Promise((resolve,reject)=>{const p=spawn(cmd,args,{cwd:root,stdio:['pipe','pipe','pipe']});let out='',err='';const timer=setTimeout(()=>p.kill('SIGTERM'),25*60*1000);timer.unref();p.on('close',()=>clearTimeout(timer));p.on('error',()=>clearTimeout(timer));p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('error',reject);p.on('close',code=>code!==0?reject(new Error(`${path.basename(cmd)} falhou (${code}): ${err.slice(-180)}`)):resolve(out));p.stdin.on('error',()=>{});p.stdin.end(input||'');});}
function find(dir,depth=5){if(depth<0)return;let entries;try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch{return;}for(const e of entries){if(!e.isDirectory())continue;const p=path.join(dir,e.name);if(e.name==='SellSide-Texto')return path.dirname(p);const r=find(p,depth-1);if(r)return r;}}
function walk(dir,ext,prefix=''){const files=[];for(const e of fs.readdirSync(dir,{withFileTypes:true})){const rel=path.join(prefix,e.name);if(e.isDirectory())files.push(...walk(path.join(dir,e.name),ext,rel));else if(e.name.toLowerCase().endsWith(ext)&&/^\d{4}-\d{2}\//.test(rel))files.push(rel);}return files;}
const hdr=()=>({apikey:process.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,'Content-Type':'application/json'});
const url=()=>process.env.SUPABASE_URL+'/rest/v1/sx_base';
async function publish(id,payload){const r=await fetch(url()+'?on_conflict=id',{method:'POST',headers:{...hdr(),Prefer:'resolution=merge-duplicates'},body:JSON.stringify({id,payload,atualizado_em:new Date().toISOString()}),signal:AbortSignal.timeout(60000)});if(!r.ok)throw new Error(`Publicação do índice falhou: HTTP ${r.status}`);}
try{
 if(!process.env.SUPABASE_URL||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new Error('Banco do Prisma não configurado neste Mac.');
 const drive=process.env.PRISMA_SELLSIDE_PASTA||find(path.join(os.homedir(),'Library','CloudStorage'));
 if(!drive)throw new Error('Drive indisponível. Mantido o último acervo publicado.');
 const sourceText=path.join(drive,'SellSide-Texto'),sourcePdf=path.join(drive,'SellSide');
 const original=walk(sourceText,'.txt'),pdfs=walk(sourcePdf,'.pdf');if(original.length<100||pdfs.length<100)throw new Error('Drive incompleto ou ainda sincronizando.');
 for(const rel of original){const dest=path.join(texts,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});try{fs.symlinkSync(path.join(sourceText,rel),dest);}catch(e){if(e.code!=='EEXIST')throw e;}}
 const originals=new Set(original.map(x=>x.normalize('NFC'))),limit=Number(process.env.PRISMA_SYNC_LOTE)||500;
 const missing=pdfs.filter(p=>!originals.has(p.replace(/\.pdf$/i,'.txt').normalize('NFC'))).sort().reverse();
 const registryPath=path.join(work,'pdf-registro.json');let registry={};try{registry=JSON.parse(fs.readFileSync(registryPath));}catch{}
 const queue=[];let invalid=0;for(const rel of missing){const dest=path.join(texts,rel.replace(/\.pdf$/i,'.txt'));const st=fs.statSync(path.join(sourcePdf,rel));const signature=`${st.size}:${st.mtimeMs}`;if(registry[rel]===signature&&fs.existsSync(dest))continue;
 // Arquivo que não abre (há planilhas Excel salvas com .pdf no Drive) fica anotado e só volta à fila se mudar;
 // sem isso as mesmas centenas de falhas ocupavam a frente de todo lote e a fila não andava.
 if(registry[rel]==='falha:'+signature){invalid++;continue;}queue.push({rel,source:path.join(sourcePdf,rel),target:dest,signature});}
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
 const hash=createHash('sha256').update(JSON.stringify(index.itens)).digest('hex');
 const oldResponse=await fetch(url()+'?id=eq.research:acervo&select=payload',{headers:hdr(),signal:AbortSignal.timeout(30000)});if(!oldResponse.ok)throw new Error('Falha ao conferir o último índice.');const previous=(await oldResponse.json())[0]?.payload;
 if(previous&&index.itens.length<previous.itens.length*.95)throw new Error('Índice encolheu mais de 5%; publicação interrompida para preservar os dados.');
 index.hash=hash;index.sincronizacao={fonte:'Google Drive · Mac',verificadoEm:new Date().toISOString(),pdfs:pdfs.length,extraidos:extracted,pendentesPdf:queue.length-extracted-failures,falhasPdf:failures,ilegiveisPdf:invalid+failures};
 await publish('research:acervo',index);
 console.log(JSON.stringify({ok:true,total:index.total,empresasDocs:index.itens.length,novos:index.itens.length-(previous?.itens.length||0),extraidos:extracted,pendentesPdf:index.sincronizacao.pendentesPdf,ilegiveisPdf:index.sincronizacao.ilegiveisPdf,alterado:hash!==previous?.hash}));
}catch(e){console.error('Sincronização não concluída:',e.message);process.exitCode=1;}finally{fs.unlinkSync(lock);}
