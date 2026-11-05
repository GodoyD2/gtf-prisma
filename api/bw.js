// Brazil Wealth · gerador da Carta Macro. Casca fina: a lógica está em _bw-carta.js.
// Function própria porque a redação de uma seção leva minutos (maxDuration no vercel.json).
import { carregarEnv, tokenDoCabecalho } from './_core.js';
import { executarBwCarta } from './_bw-carta.js';

carregarEnv();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  let body = req.body || {};
  try { if (typeof body === 'string') body = JSON.parse(body || '{}'); } catch { return res.status(400).json({ erro: 'JSON inválido.' }); }
  const r = await executarBwCarta({ method: req.method, query: req.query || {}, body, token: tokenDoCabecalho(req.headers) });
  return res.status(r.status).json(r.body);
}
