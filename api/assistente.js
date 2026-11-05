// Assistente do Prisma, em todas as telas. Casca fina: a lógica está em _assistente.js.
// Function própria porque uma pergunta pode levar várias rodadas de ferramenta (maxDuration no
// vercel.json) e porque ela carrega as bases de ações, que não devem pesar no /api/data.
import { carregarEnv, tokenDoCabecalho } from './_core.js';
import { responderPergunta } from './_assistente.js';

carregarEnv();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido' });
  let body = req.body || {};
  try { if (typeof body === 'string') body = JSON.parse(body || '{}'); } catch { return res.status(400).json({ erro: 'JSON inválido.' }); }
  try {
    const r = await responderPergunta({ token: tokenDoCabecalho(req.headers), pergunta: body.pergunta, historico: body.historico, rota: body.rota || {} });
    return res.status(200).json(r);
  } catch (e) {
    return res.status(e.status || 500).json({ erro: e.message });
  }
}
