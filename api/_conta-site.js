// Conta do site público (Prisma by The Link Research): o login pelo Google do projeto Supabase "meu-prisma", separado
// do login do Prisma interno. Usado SÓ pelo /api/simular (decisão do dono, 24/11/2026: o Simulador entra no site atrás da
// conta grátis). Nenhuma outra rota interna aceita este token: o teste tests/simular-conta-site.test.mjs confere que só o
// simular.js importa este módulo.
//
// A conferência do token é a mesma das assinaturas (usuarioDoToken de api/_assinaturas.js): um caminho só.
import { usuarioDoToken } from './_assinaturas.js';

/** O usuário do site dono do token, ou null (sem configuração, token vazio, recusado ou sem resposta). */
export async function usuarioDoSite(token, { env = process.env, fetchFn = fetch } = {}) {
  if (!String(token || '').trim()) return null;
  try { return await usuarioDoToken(env, fetchFn, token); } catch { return null; }
}
