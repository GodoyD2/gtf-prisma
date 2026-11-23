// Brazil Wealth · Renda fixa: entrega da base da tela (`/api/data?acao=bw-rf`).
//
// Montada no Mac por scripts/bw-rf.mjs (ANBIMA e, com a pasta do Drive sincronizada, os runs dos distribuidores) e
// publicada na linha `bw:rf` do sx_base. Aqui só se confere a área `bw` do login e se entrega: local, o arquivo de
// cache/rf/; na Vercel, o Supabase (cache/ não sobe no deploy). A área nasce fechada (api/_permissoes.js), e quem não
// a enxerga não recebe nem o JSON: os runs são material de uso interno dos distribuidores.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { barrarArea } from './_permissoes.js';
import { usuarioDoToken, autenticacaoConfigurada } from './_core.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCAL = path.join(RAIZ, 'cache', 'rf', 'bw-rf.json');
const VALIDADE = 5 * 60 * 1000;
let guardado = null;
let lidoEm = 0;

export async function lerRendaFixa() {
  // PRISMA_BW_RF: o teste aponta para uma base fixa.
  const local = process.env.PRISMA_BW_RF || LOCAL;
  if (fs.existsSync(local)) return JSON.parse(fs.readFileSync(local, 'utf8'));
  if (guardado && Date.now() - lidoEm < VALIDADE) return guardado;
  const u = process.env.SUPABASE_URL;
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!u || !k) return null;
  const r = await fetch(`${u}/rest/v1/sx_base?id=eq.bw:rf&select=payload,atualizado_em`, {
    headers: { apikey: k, Authorization: `Bearer ${k}` }, signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Supabase HTTP ${r.status}`);
  const linha = (await r.json())?.[0];
  if (linha?.payload) { guardado = { ...linha.payload, publicadoEm: linha.atualizado_em }; lidoEm = Date.now(); }
  return guardado;
}

export async function executarBwRf({ token }) {
  const barrado = await barrarArea({ token, area: 'bw', usuarioDoToken, autenticacaoConfigurada });
  if (barrado) return barrado;
  try {
    const base = await lerRendaFixa();
    if (!base) return { status: 404, body: { erro: 'Renda fixa ainda não publicada. Rode scripts/bw-rf.mjs --publicar.' } };
    return { status: 200, body: base };
  } catch (e) {
    return { status: 502, body: { erro: `Não consegui ler a renda fixa: ${e.message}` } };
  }
}
