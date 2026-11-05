// Brazil Wealth: entrega do painel macro (`/api/data?acao=bw-macro`).
//
// O dado é montado à noite no Mac por scripts/bw-macro.mjs e publicado na linha
// `bw:macro` do sx_base. Aqui só se confere a área `bw` do login e se entrega:
// local, o arquivo de cache/; na Vercel, o Supabase (cache/ não sobe no deploy).
//
// A área nasce fechada (api/_permissoes.js): só administrador e quem for liberado
// em Acessos enxerga, e quem não vê não recebe nem o JSON.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { barrarArea } from './_permissoes.js';
import { usuarioDoToken, autenticacaoConfigurada } from './_core.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCAL = path.join(RAIZ, 'cache', 'bw-macro.json');
const VALIDADE = 5 * 60 * 1000;
let guardado = null;
let lidoEm = 0;

export async function lerPainel() {
  // PRISMA_BW_PAINEL: o teste aponta para uma foto fixa do painel.
  const local = process.env.PRISMA_BW_PAINEL || LOCAL;
  if (fs.existsSync(local)) return JSON.parse(fs.readFileSync(local, 'utf8'));
  if (guardado && Date.now() - lidoEm < VALIDADE) return guardado;
  const u = process.env.SUPABASE_URL;
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!u || !k) return null;
  const r = await fetch(`${u}/rest/v1/sx_base?id=eq.bw:macro&select=payload,atualizado_em`, {
    headers: { apikey: k, Authorization: `Bearer ${k}` }, signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`Supabase HTTP ${r.status}`);
  const linha = (await r.json())?.[0];
  if (linha?.payload) { guardado = { ...linha.payload, publicadoEm: linha.atualizado_em }; lidoEm = Date.now(); }
  return guardado;
}

export async function executarBwMacro({ token }) {
  const barrado = await barrarArea({ token, area: 'bw', usuarioDoToken, autenticacaoConfigurada });
  if (barrado) return barrado;
  try {
    const painel = await lerPainel();
    if (!painel) return { status: 404, body: { erro: 'Painel macro ainda não publicado. Rode scripts/bw-macro.mjs --publicar.' } };
    return { status: 200, body: painel };
  } catch (e) {
    return { status: 502, body: { erro: `Não consegui ler o painel macro: ${e.message}` } };
  }
}
