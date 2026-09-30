import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR } from './_core.js';

export const erro = (status, message) => Object.assign(new Error(message), {status});
const local = () => process.env.PRISMA_NOTICIAS_ARQUIVO || path.join(DATA_DIR,'noticias.json');
const cloud = () => !process.env.PRISMA_NOTICIAS_ARQUIVO && !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const headers = () => ({apikey:process.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,'Content-Type':'application/json'});
const endpoint = query => `${process.env.SUPABASE_URL}/rest/v1/sx_base?${query}`;
const readLocal = () => {try{return JSON.parse(fs.readFileSync(local(),'utf8'));}catch(e){if(e.code==='ENOENT')return {};throw e;}};
export async function lerRegistro(id) {
  if (!cloud()) return readLocal()[id] || null;
  const r=await fetch(endpoint(`id=eq.${encodeURIComponent(id)}&select=*`),{headers:headers()});
  if(!r.ok)throw erro(502,'Não foi possível ler as notícias salvas.');
  return (await r.json())[0] || null;
}
export async function listarEdicoes(grupo) {
  if(!cloud())return Object.values(readLocal()).filter(r=>r.id.startsWith(`noticias:edicao:${grupo}:`)).sort((a,b)=>b.id.localeCompare(a.id));
  const rows=[];
  for(let offset=0;;offset+=500){
    const r=await fetch(endpoint(`id=like.${encodeURIComponent(`noticias:edicao:${grupo}:*`)}&select=*&order=id.desc&limit=500&offset=${offset}`),{headers:headers()});
    if(!r.ok)throw erro(502,'Não foi possível carregar o histórico.');
    const page=await r.json();rows.push(...page);if(page.length<500)return rows;
  }
}
export async function gravarRegistro(id,payload,versao) {
  if(!id.startsWith('noticias:'))throw erro(400,'Registro inválido.');
  if(versao===undefined)throw erro(428,'Recarregue antes de salvar.');
  const row={id,payload,atualizado_em:new Date(Math.max(Date.now(),Date.parse(versao||'')+1||0)).toISOString()};
  if(cloud()){
    const q=versao?`id=eq.${encodeURIComponent(id)}&atualizado_em=eq.${encodeURIComponent(versao)}`:'';
    const r=await fetch(endpoint(q),{method:versao?'PATCH':'POST',headers:{...headers(),Prefer:'return=representation'},body:JSON.stringify(row)});
    if(r.status===409)throw erro(409,'Outra geração ou edição está em andamento. Aguarde e atualize.');
    if(!r.ok)throw erro(502,'Não foi possível salvar as notícias.');
    if(!(await r.json()).length)throw erro(409,'A versão mudou em outra sessão. Atualize a página.');
  }else{
    if(process.env.VERCEL&&!process.env.PRISMA_NOTICIAS_ARQUIVO)throw erro(503,'Banco de notícias não configurado.');
    const rows=readLocal();if((rows[id]?.atualizado_em||null)!==versao)throw erro(409,'A versão mudou em outra sessão. Atualize a página.');
    rows[id]=row;fs.mkdirSync(path.dirname(local()),{recursive:true});
    const tmp=`${local()}.${randomUUID()}.tmp`;fs.writeFileSync(tmp,JSON.stringify(rows),{mode:0o600});fs.renameSync(tmp,local());
  }
  return row;
}
