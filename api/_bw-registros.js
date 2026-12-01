// Linhas da Brazil Wealth no sx_base (Supabase) ou, sem Supabase, em data/bw.json. Compartilhado
// pela Carta Macro (bw:carta:*) e pelas propostas comerciais (bw:proposta:*).
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR } from './_core.js';

const erro = (status, message) => Object.assign(new Error(message), { status });
// bw:regras (vigente) e bw:regras:v<n> (histórico) são as regras do motor (api/_bw-regras.js); bw:resumida:<mês> é a
// carta dos clientes (api/_bw-resumida.js).
const PREFIXOS = /^bw:(carta:|resumida:|proposta:|regras(:v\d+)?$)/;


const arquivoLocal = () => process.env.PRISMA_BW_ARQUIVO || path.join(DATA_DIR, 'bw.json');
const nuvem = () => !process.env.PRISMA_BW_ARQUIVO && Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const cabecalhos = () => ({ apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' });
const endpoint = (q) => `${process.env.SUPABASE_URL}/rest/v1/sx_base?${q}`;
const lerLocal = () => { try { return JSON.parse(fs.readFileSync(arquivoLocal(), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; } };

export async function lerRegistros(prefixo) {
  if (!nuvem()) return Object.values(lerLocal()).filter((r) => r.id.startsWith(prefixo));
  const r = await fetch(endpoint(`id=like.${encodeURIComponent(`${prefixo}*`)}&select=*&order=id.desc&limit=500`), { headers: cabecalhos() });
  if (!r.ok) throw erro(502, 'Não foi possível ler os registros salvos.');
  return r.json();
}

export async function lerRegistro(id) {
  if (!nuvem()) return lerLocal()[id] || null;
  const r = await fetch(endpoint(`id=eq.${encodeURIComponent(id)}&select=*`), { headers: cabecalhos() });
  if (!r.ok) throw erro(502, 'Não foi possível ler o registro.');
  return (await r.json())[0] || null;
}

/** Grava condicionado à versão lida: aba velha recebe 409 em vez de sobrescrever. `versao` null = registro novo. */
export async function gravarRegistro(id, payload, versao) {
  if (!PREFIXOS.test(id)) throw erro(400, 'Registro inválido.');
  const linha = { id, payload, atualizado_em: new Date(Math.max(Date.now(), (Date.parse(versao || '') || 0) + 1)).toISOString() };
  if (nuvem()) {
    const q = versao ? `id=eq.${encodeURIComponent(id)}&atualizado_em=eq.${encodeURIComponent(versao)}` : '';
    const r = await fetch(endpoint(q), { method: versao ? 'PATCH' : 'POST', headers: { ...cabecalhos(), Prefer: `return=representation${versao ? '' : ',resolution=merge-duplicates'}` }, body: JSON.stringify(linha) });
    if (r.status === 409) throw erro(409, 'Este registro foi alterado em outra sessão. Atualize a página.');
    if (!r.ok) throw erro(502, 'Não foi possível salvar.');
    if (!(await r.json()).length) throw erro(409, 'Este registro foi alterado em outra sessão. Atualize a página.');
  } else {
    if (process.env.VERCEL && !process.env.PRISMA_BW_ARQUIVO) throw erro(503, 'Banco da Brazil Wealth não configurado.');
    const linhas = lerLocal();
    if (versao !== undefined && versao !== null && (linhas[id]?.atualizado_em || null) !== versao) throw erro(409, 'Este registro foi alterado em outra sessão. Atualize a página.');
    linhas[id] = linha;
    fs.mkdirSync(path.dirname(arquivoLocal()), { recursive: true });
    const tmp = `${arquivoLocal()}.${randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(linhas), { mode: 0o600 });
    fs.renameSync(tmp, arquivoLocal());
  }
  return linha;
}

