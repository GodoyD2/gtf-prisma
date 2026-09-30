// Migração aditiva. Preserva registros existentes e nunca altera sx_base/default.
// node scripts/migrar-gerador.mjs --snapshot=dados/backups/integracao-gerador-AAAA-MM-DD [--publicar]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarEnv } from '../api/_core.js';
import { gravarRegistroGerador, lerRegistroGerador } from '../api/_gerador.js';

carregarEnv();
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = process.argv.find(a => a.startsWith('--snapshot='));
if (!arg) throw new Error('Informe --snapshot=<diretório do backup de origem>.');
const dir = path.resolve(arg.slice('--snapshot='.length));
const publicar = process.argv.includes('--publicar');
const ler = nome => JSON.parse(fs.readFileSync(path.join(dir, nome + '.json'), 'utf8'));
const configs = ler('shared_config');
const portfolios = ler('portfolios');
const arquivos = ler('clientes-arquivos');
const blobs = ler('clientes-blob');
const historico = ler('historico');
const casa = { ...ler('casa-arquivo'), ...(ler('casa-blob') || {}) };
const cfg = configs.find(r => r.id === 1);
if (!cfg?.data || !Array.isArray(cfg.data.recommended) || !Array.isArray(cfg.data.classification)) throw new Error('Snapshot da configuração incompleto.');
const registros = {};
function adicionar(id, payload, stamp) {
  registros['gerador:' + id] = { id:'gerador:' + id, payload, atualizado_em:stamp || new Date().toISOString() };
}
adicionar('config', cfg.data, cfg.updated_at);
for (const p of portfolios) {
  const { updated_at, ...payload } = p;
  adicionar('carteira:' + p.id, payload, updated_at);
}
adicionar('casa', casa);
function adicionarCliente(mod) {
  const usados = new Set([...(mod.OPERACOES || []).map(o => o.ticker), ...(mod.POSICAO_INICIAL || []).map(p => p.ticker)]);
  adicionar('cliente:' + mod.CONFIG.slug, {
    config: { ...mod.CONFIG, protegido:true, precosManuaisEm:mod.PRECOS_MANUAIS_EM || null, precosManuaisMandam:!!mod.precosManuaisMandam, fonte:'migrado', aviso:null },
    operacoes:mod.OPERACOES || [], posicaoInicial:mod.POSICAO_INICIAL || [], nomes:mod.NOMES || {}, precosManuais:mod.PRECOS_MANUAIS || {},
    historico:Object.fromEntries(Object.entries(historico).filter(([t]) => usados.has(t))),
  });
}
// A precedência é a mesma do app de origem: arquivos vencem cadastro no Blob.
for (const reg of blobs) adicionarCliente({ CONFIG:{slug:reg.slug,cliente:reg.nome,gestor:reg.gestor || 'Arthur Godoy',casa:'GTF Capital',corretora:reg.corretora || 'Genial',inicio:reg.inicio,patrimonioInicial:Number(reg.patrimonio)||0,caixa:{valor:null,em:null,rendimentoAnual:.13,ticker:'LFTS11'},enviadoEm:reg.enviadoEm || null}, OPERACOES:reg.operacoes,POSICAO_INICIAL:reg.posicoes,NOMES:reg.nomes });
for (const mod of arquivos) adicionarCliente(mod);
const stamp = new Date().toISOString();
adicionar('migracao', { origem:'the-link-portfolio', importadoEm:stamp, recomendadas:cfg.data.recommended.length, classificacoes:cfg.data.classification.length, carteiras:portfolios.length, clientes:Object.keys(registros).filter(k => k.startsWith('gerador:cliente:')).length });
const destinoLocal = path.join(raiz, 'data', 'gerador.json');
const antes = fs.existsSync(destinoLocal) ? JSON.parse(fs.readFileSync(destinoLocal,'utf8')) : {};
fs.writeFileSync(path.join(dir, 'destino-local-antes-' + Date.now() + '.json'),JSON.stringify(antes),{flag:'wx',mode:0o600});
fs.writeFileSync(destinoLocal, JSON.stringify({...registros,...antes},null,2),{mode:0o600});
console.log(JSON.stringify(registros['gerador:migracao'].payload,null,2));
if (publicar) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Falta a credencial do banco do Prisma.');
  let criados = 0, preservados = 0;
  for (const row of Object.values(registros)) {
    const id = row.id.slice('gerador:'.length);
    const existente = await lerRegistroGerador(id);
    if (existente) { preservados++; continue; }
    await gravarRegistroGerador(id,row.payload,null);
    const gravado = await lerRegistroGerador(id);
    // PostgreSQL JSONB reordena chaves; comparação estrutural abaixo.
    const ordenar = v => Array.isArray(v) ? v.map(ordenar) : v && typeof v==='object' ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordenar(v[k])])) : v;
    if (JSON.stringify(ordenar(gravado?.payload)) !== JSON.stringify(ordenar(row.payload))) throw new Error('Divergência na conferência: '+id);
    criados++;
  }
  console.log(`Banco do Prisma: ${criados} registros criados e conferidos, ${preservados} existentes preservados.`);
}
