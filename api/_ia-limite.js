// Limitador de gasto com IA (pedido do dono, 16/11/2026: "crie um limitador no uso do Carlos e AI do
// Prisma"). Toda chamada à API da Anthropic passa por aqui, pelo api/_claude.js:
//   - antes: `conferirLimite` recusa (429) se o mês já passou do teto geral ou, no Carlos, se a
//     pessoa passou do teto do dia (em dólar ou em número de perguntas);
//   - depois: `registrarUso` grava uma linha `ia:uso:<AAAA-MM-DD>:<hora>-<sorteio>` no sx_base com
//     o custo medido pela própria API (`usage`). Uma linha por chamada, nunca um contador: chamadas em
//     paralelo (as seis partes da Carta) não se atropelam.
//
// Limites: os padrões abaixo, sobrescritos pela linha `ia:limites` do sx_base (payload com as mesmas
// chaves) e, por cima, pelas variáveis PRISMA_IA_TETO_MES_USD, PRISMA_CARLOS_TETO_DIA_USD e
// PRISMA_CARLOS_PERGUNTAS_DIA. Mês e dia são os de Brasília.
//
// Sem Supabase (teste, uso local sem chave), o uso vai para data/ia-uso.json. Se o Supabase não
// responder, a chamada SEGUE (o limitador não derruba o Prisma) e o aviso vai para o log.

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const LIMITES_PADRAO = {
  tetoMesUsd: 60, // tudo junto: Carlos, Carta e propostas da BW, leitura dos relatórios, textos do site
  carlosTetoDiaUsd: 1, // por pessoa, por dia
  carlosPerguntasDia: 40, // por pessoa, por dia
};

const erro = (status, message) => Object.assign(new Error(message), { status });
const nuvem = () => !process.env.PRISMA_IA_USO_ARQUIVO && Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
const cab = () => ({ apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' });
const url = (q) => `${process.env.SUPABASE_URL}/rest/v1/sx_base?${q}`;
const arquivo = () => process.env.PRISMA_IA_USO_ARQUIVO || path.join(process.cwd(), 'data', 'ia-uso.json');
const lerArquivo = () => { try { return JSON.parse(fs.readFileSync(arquivo(), 'utf8')); } catch { return {}; } };
const hojeSp = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

let limitesEm = 0; let limitesGuardados = null;
export async function limitesVigentes() {
  if (limitesGuardados && Date.now() - limitesEm < 60000) return limitesGuardados;
  let gravados = {};
  try {
    if (nuvem()) {
      const r = await fetch(url('id=eq.ia:limites&select=payload'), { headers: cab(), signal: AbortSignal.timeout(8000) });
      if (r.ok) gravados = (await r.json())[0]?.payload || {};
    } else gravados = lerArquivo()['ia:limites']?.payload || {};
  } catch { /* fica o padrão */ }
  const env = (k) => (process.env[k] && Number.isFinite(Number(process.env[k])) ? Number(process.env[k]) : undefined);
  const l = { ...LIMITES_PADRAO };
  for (const k of Object.keys(l)) if (Number.isFinite(Number(gravados[k]))) l[k] = Number(gravados[k]);
  l.tetoMesUsd = env('PRISMA_IA_TETO_MES_USD') ?? l.tetoMesUsd;
  l.carlosTetoDiaUsd = env('PRISMA_CARLOS_TETO_DIA_USD') ?? l.carlosTetoDiaUsd;
  l.carlosPerguntasDia = env('PRISMA_CARLOS_PERGUNTAS_DIA') ?? l.carlosPerguntasDia;
  limitesGuardados = l; limitesEm = Date.now();
  return l;
}

/** As linhas de uso com id começando por `ia:uso:<prefixo>` (mês "2026-11" ou dia "2026-11-16"). */
async function usosDe(prefixo) {
  if (!nuvem()) return Object.entries(lerArquivo()).filter(([id]) => id.startsWith(`ia:uso:${prefixo}`)).map(([, v]) => v.payload);
  const r = await fetch(url(`id=like.${encodeURIComponent(`ia:uso:${prefixo}*`)}&select=payload&limit=20000`), { headers: cab(), signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Supabase HTTP ${r.status}`);
  return (await r.json()).map((x) => x.payload || {});
}

/** Resumo do uso: o mês corrente inteiro e, se pedido, o dia de uma pessoa no Carlos. */
export async function resumoDoUso({ usuario = null } = {}) {
  const dia = hojeSp(); const mes = dia.slice(0, 7);
  const doMes = await usosDe(mes);
  const gastoMes = doMes.reduce((s, u) => s + (Number(u.custo) || 0), 0);
  const porOrigem = {};
  for (const u of doMes) porOrigem[u.origem || 'outro'] = (porOrigem[u.origem || 'outro'] || 0) + (Number(u.custo) || 0);
  const daPessoa = usuario ? doMes.filter((u) => u.dia === dia && u.origem === 'carlos' && u.usuario === usuario) : [];
  return { mes, dia, gastoMes, porOrigem, chamadasMes: doMes.length, carlosHoje: { perguntas: daPessoa.length, gasto: daPessoa.reduce((s, u) => s + (Number(u.custo) || 0), 0) } };
}

/**
 * Recusa com 429 o que passaria do limite. `origem` é quem chama ('carlos', 'bw-carta', 'site-textos'...);
 * `usuario` (e-mail) só no Carlos. Falha de leitura deixa passar, com aviso.
 */
export async function conferirLimite({ origem = 'outro', usuario = null } = {}) {
  let l; let r;
  try { l = await limitesVigentes(); r = await resumoDoUso({ usuario: origem === 'carlos' ? usuario : null }); } catch (e) {
    console.warn(`limitador de IA sem leitura (${e.message}); a chamada segue`);
    return null;
  }
  if (r.gastoMes >= l.tetoMesUsd) {
    throw erro(429, `Limite mensal de IA do Prisma atingido: US$ ${r.gastoMes.toFixed(2).replace(".", ",")} de US$ ${l.tetoMesUsd.toFixed(2).replace(".", ",")} em ${r.mes}. Volta no dia 1º, ou o administrador sobe o teto.`);
  }
  if (origem === 'carlos' && usuario) {
    if (r.carlosHoje.perguntas >= l.carlosPerguntasDia) throw erro(429, `Você chegou ao limite de ${l.carlosPerguntasDia} perguntas ao Carlos hoje. Ele volta amanhã.`);
    if (r.carlosHoje.gasto >= l.carlosTetoDiaUsd) throw erro(429, 'Você chegou ao limite diário de uso do Carlos. Ele volta amanhã.');
  }
  return { limites: l, uso: r };
}

/** Grava o custo de uma chamada. Nunca lança: o registro que falha só avisa. */
export async function registrarUso({ origem = 'outro', usuario = null, custo = 0, modelo = null } = {}) {
  const agora = new Date();
  const dia = hojeSp();
  const id = `ia:uso:${dia}:${agora.toISOString().slice(11, 23)}-${randomUUID().slice(0, 8)}`;
  const payload = { dia, em: agora.toISOString(), origem, usuario, custo: Math.round((Number(custo) || 0) * 1e6) / 1e6, modelo };
  try {
    if (nuvem()) {
      const r = await fetch(url(''), { method: 'POST', headers: { ...cab(), Prefer: 'return=minimal' }, body: JSON.stringify({ id, payload, atualizado_em: agora.toISOString() }), signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`Supabase HTTP ${r.status}`);
    } else {
      if (process.env.VERCEL) return;
      const linhas = lerArquivo(); linhas[id] = { id, payload };
      fs.mkdirSync(path.dirname(arquivo()), { recursive: true });
      fs.writeFileSync(arquivo(), JSON.stringify(linhas));
    }
  } catch (e) { console.warn(`uso de IA não registrado (${e.message}): ${origem} US$ ${payload.custo}`); }
}
