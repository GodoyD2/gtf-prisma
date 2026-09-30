// Consulta somente no servidor. Cache curto, com fallback para a última leitura válida.
let cached=null,checked=0,inflight;
export async function acervoNuvem(){
 if(!process.env.SUPABASE_URL||!process.env.SUPABASE_SERVICE_ROLE_KEY)return null;
 if(Date.now()-checked<60000)return cached;
 if(inflight)return inflight;
 inflight=(async()=>{try{const r=await fetch(process.env.SUPABASE_URL+'/rest/v1/sx_base?id=eq.research:acervo&select=payload',{headers:{apikey:process.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`},signal:AbortSignal.timeout(8000)});if(!r.ok)throw new Error('Acervo indisponível');const data=(await r.json())[0]?.payload;if(data?.itens?.length)cached=data;}catch{/* A última versão continua consultável durante falhas transitórias. */}finally{checked=Date.now();inflight=null;}return cached;})();return inflight;
}
