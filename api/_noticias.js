import { timingSafeEqual } from 'node:crypto';
import { autenticacaoConfigurada, usuarioDoToken, lerBase, barrarArea } from './_core.js';
import { lerRegistro, listarEdicoes, gravarRegistro, erro } from './_noticias-store.js';
import { BLUECHIPS, gruposDaBase } from './_noticias-grupos.js';
import { gerarEdicao, atualizarRodape, FORMATO_MENSAGEM, MODELO, diaRef, janelaPadrao } from './_noticias-gerar.js';
import { criarColetor, VERSAO_COLETA } from './_noticias-fontes.js';

export function cronAutorizado(token) {
  const esperado=process.env.CRON_SECRET;
  return !!esperado && typeof token==='string' && Buffer.byteLength(token)===Buffer.byteLength(esperado) && timingSafeEqual(Buffer.from(token),Buffer.from(esperado));
}
async function fontes(token,cron) {
  let base;
  if(cron){base=(await lerRegistro('default'))?.payload;if(!base)throw erro(503,'Base do Prisma indisponível.');}
  else {const r=await lerBase({token});if(r.status!==200)throw erro(r.status,r.body.erro);base=r.body;}
  const [config,shared]=await Promise.all([lerRegistro('noticias:config'),lerRegistro('gerador:config')]);
  return {grupos:gruposDaBase(base,config?.payload,shared?.payload),config};
}
async function gerar(grupo,janelaHoras,coletor) {
  const key=`noticias:lock:${grupo.id}`,lock=await lerRegistro(key);
  if(lock?.payload?.ate>Date.now())throw erro(409,'Já existe uma geração em andamento para este grupo. Aguarde e atualize.');
  const owned=await gravarRegistro(key,{ate:Date.now()+300000},lock?.atualizado_em||null);
  try {
    const id=`noticias:edicao:${grupo.id}:${diaRef()}`,previous=await lerRegistro(id);
    if(previous?.payload?.formato===FORMATO_MENSAGEM&&previous.payload?.versaoColeta===VERSAO_COLETA&&previous.payload?.janelaHoras===janelaHoras)return {...atualizarRodape(previous.payload),versao:previous.atualizado_em};
    const ed=await gerarEdicao(grupo,{janelaHoras,coletor});
    const row=await gravarRegistro(id,ed,previous?.atualizado_em||null);
    return {...ed,versao:row.atualizado_em};
  }finally{await gravarRegistro(key,{ate:0},owned.atualizado_em).catch(()=>{});}
}
export async function executarNoticias({method='GET',query={},body={},token=null}={}) {
  try {
    const cron=query.acao==='cron';
    if(cron){if(method!=='GET')throw erro(405,'Método não permitido.');if(!cronAutorizado(token))throw erro(401,'Não autorizado.');}
    else if(autenticacaoConfigurada()){if(!await usuarioDoToken(token))throw erro(401,'Entre no Prisma para acessar as notícias.');const barrado=await barrarArea({token,area:'noticias',usuarioDoToken,autenticacaoConfigurada});if(barrado)throw erro(barrado.status,barrado.body.erro);}
    else if(process.env.VERCEL)throw erro(503,'Login não configurado.');
    if(!['GET','POST','PUT'].includes(method))throw erro(405,'Método não permitido.');
    const ok=body=>({status:200,body});
    if(cron && !process.env.OPENAI_API_KEY)return ok({pendente:true,motivo:'OPENAI_API_KEY não configurada',edicoes:[]});
    const {grupos,config}=await fontes(token,cron);
    if(method==='GET' && !cron){
      if(query.acao==='edicoes'){
        const grupo=grupos.find(g=>g.id===query.grupo);if(!grupo)throw erro(404,'Grupo não encontrado.');
        const rows=await listarEdicoes(grupo.id);const data=query.data||rows[0]?.payload.data_ref||diaRef();
        const row=rows.find(r=>r.payload.data_ref===data);
        return ok({edicao:row?{...atualizarRodape(row.payload),versao:row.atualizado_em}:null,dias:[...new Set([diaRef(),...rows.map(r=>r.payload.data_ref)])].sort().reverse(),data_ref:data});
      }
      return ok({grupos,bluechips:config?.payload.bluechips||BLUECHIPS,versao:config?.atualizado_em||null,configurado:!!process.env.OPENAI_API_KEY,modelo:MODELO,janelaPadrao:janelaPadrao(),automatico:!!process.env.CRON_SECRET&&!!process.env.OPENAI_API_KEY});
    }
    if(method==='PUT'){
      if(query.acao==='config'){
        const tickers=Array.isArray(body.bluechips)?[...new Set(body.bluechips.map(t=>String(t).trim().toUpperCase()))]:[];
        if(!tickers.length||tickers.length>40||tickers.some(t=>!/^[A-Z][A-Z0-9]{3,9}\d$/.test(t)))throw erro(400,'Informe de 1 a 40 tickers válidos.');
        const r=await gravarRegistro('noticias:config',{bluechips:tickers},body.versao);return ok({versao:r.atualizado_em});
      }
      if(query.acao==='mensagem'){
        if(!grupos.some(g=>g.id===body.grupo)||!/^\d{4}-\d{2}-\d{2}$/.test(body.data||'')||typeof body.mensagem!=='string'||!body.mensagem.trim()||body.mensagem.length>12000)throw erro(400,'Mensagem inválida.');
        const id=`noticias:edicao:${body.grupo}:${body.data}`,r=await lerRegistro(id);if(!r)throw erro(404,'Edição não encontrada.');
        const saved=await gravarRegistro(id,{...r.payload,mensagem:body.mensagem,editado_em:new Date().toISOString()},body.versao);return ok({versao:saved.atualizado_em});
      }
      throw erro(404,'Ação não encontrada.');
    }
    if(!process.env.OPENAI_API_KEY)throw erro(503,'A geração aguarda a configuração da chave da OpenAI.');
    const janelaHoras=body.janelaHoras??janelaPadrao();
    if(![24,30,78,168].includes(janelaHoras))throw erro(400,'Período inválido.');
    if(cron){
      const coletor=criarColetor(),edicoes=[];
      // Duas carteiras por vez e cache de fontes compartilhado nesta execução.
      const alvos=grupos.filter(g=>g.id==='geral'&&g.ativos.length);
      for(let i=0;i<alvos.length;i+=2)edicoes.push(...await Promise.all(alvos.slice(i,i+2).map(async g=>{try{return {grupo:g.id,itens:(await gerar(g,janelaHoras,coletor)).itens.length};}catch(e){return {grupo:g.id,erro:e.message};}})));
      return ok({data_ref:diaRef(),edicoes});
    }
    if(method==='POST' && query.acao==='gerar-todas'){
      const grupo=grupos.find(g=>g.id==='geral');
      if(!grupo?.ativos.length)throw erro(400,'Não há ativos para acompanhar.');
      return ok({edicao:await gerar(grupo,janelaHoras,criarColetor())});
    }
    if(method==='POST' && (!query.acao||query.acao==='gerar')){
      const grupo=grupos.find(g=>g.id===body.grupo);if(!grupo)throw erro(404,'Grupo não encontrado.');
      return ok({edicao:await gerar(grupo,janelaHoras,criarColetor())});
    }
    throw erro(404,'Ação não encontrada.');
  }catch(e){return {status:e.status||502,body:{erro:e.status?e.message:e.name==='TimeoutError'?'A geração demorou além do limite. Tente novamente.':'Não foi possível concluir a operação de notícias.'}};}
}
