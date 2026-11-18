// Assinaturas do site público (Prisma by The Link Research): o aviso da Guru (POST ?acao=guru), a configuração
// pública da cobrança (GET ?acao=config) e o plano de quem está logado (GET, com o token do Supabase do público).
// As regras moram em api/_assinaturas.js; esta casca só traduz o pedido da Vercel.
import { executarAssinatura } from './_assinaturas.js';

export default async function handler(req, res) {
  const r = await executarAssinatura({ metodo: req.method, url: req.url, cabecalhos: req.headers || {}, corpo: req.body ?? null });
  res.setHeader('Cache-Control', r.cache || 'no-store');
  res.status(r.status).json(r.corpo);
}
