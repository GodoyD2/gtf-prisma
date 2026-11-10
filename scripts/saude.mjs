// Batimento das tarefas agendadas: grava a linha `saude:<job>` no sx_base do Supabase.
//
//   node scripts/saude.mjs <job> <ok|falha> <inicio ISO> [mensagem]
//
// Chamado no fim de scripts/cotacoes-diarias.sh (job `cotacoes`) e de
// scripts/sellside-agendado.sh (job `sellside`). A tela de saúde lê essas linhas
// para mostrar quando cada tarefa rodou por último e se terminou bem; sem isso, a
// única pista era abrir o log no Mac.
//
// NUNCA falha: batimento que não chega não pode derrubar a tarefa que ele descreve.
// Sem Supabase configurado, sem rede ou com HTTP de erro, avisa no stderr e sai 0.

import { carregarEnv } from '../api/_core.js';

const [job, estado, inicio, ...resto] = process.argv.slice(2);
const msg = resto.join(' ').trim().slice(0, 2000);

async function principal() {
  if (!job || !/^[a-z0-9-]+$/.test(job)) throw new Error('uso: node scripts/saude.mjs <job> <ok|falha> <inicio> [mensagem]');
  carregarEnv();
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: chave } = process.env;
  if (!url || !chave) throw new Error('Supabase não configurado neste Mac');
  const fim = new Date().toISOString();
  const payload = { job, ok: estado === 'ok', inicio: inicio || null, fim, msg };
  const r = await fetch(`${url}/rest/v1/sx_base?on_conflict=id`, {
    method: 'POST',
    headers: {
      apikey: chave,
      Authorization: `Bearer ${chave}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({ id: `saude:${job}`, payload, atualizado_em: fim }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}

principal().catch((e) => console.error(`aviso: batimento saude:${job || '?'} não gravado (${e.message})`));
