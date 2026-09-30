import { carregarEnv, tokenDoCabecalho } from './_core.js';
import { executarGerador } from './_gerador.js';
carregarEnv();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {}); }
  catch { return res.status(400).json({ erro: 'JSON inválido.' }); }
  const r = await executarGerador({ method: req.method, query: req.query || {}, body, token: tokenDoCabecalho(req.headers) });
  return res.status(r.status).json(r.body);
}
