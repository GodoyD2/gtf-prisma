// Conta do site público (Prisma by The Link Research): o login pelo Google do projeto Supabase "meu-prisma", separado
// do login do Prisma interno. Usado SÓ pelo /api/simular (decisão do dono, 24/11/2026: o Simulador entra no site atrás da
// conta grátis). Nenhuma outra rota interna aceita este token: o teste tests/simular-conta-site.test.mjs confere que só o
// simular.js importa este módulo.
//
// Mesma conferência do usuarioDoToken de api/_assinaturas.js (lá não é exportada, e a outra frente mexe naquele
// arquivo): o Supabase do público diz de quem é o token em /auth/v1/user.

const texto = (v) => String(v ?? '').trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O usuário do site dono do token, ou null (sem configuração, token vazio, recusado ou sem resposta). */
export async function usuarioDoSite(token, { env = process.env, fetchFn = fetch } = {}) {
  const url = texto(env.MEUPRISMA_SUPABASE_URL).replace(/\/+$/, '');
  const anon = texto(env.MEUPRISMA_SUPABASE_ANON);
  if (!url || !anon || !texto(token)) return null;
  try {
    const r = await fetchFn(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const u = await r.json().catch(() => null);
    return u?.id && UUID.test(u.id) ? { id: u.id, email: texto(u.email).toLowerCase() } : null;
  } catch { return null; }
}
