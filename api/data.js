import { carregarEnv, lerBase, gravarBase, tokenDoCabecalho } from './_core.js';

carregarEnv();

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const r = await lerBase({ token: tokenDoCabecalho(req.headers) });
    return res.status(r.status).json(r.body);
  }
  if (req.method === 'PUT' || req.method === 'POST') {
    const corpo = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
    const r = await gravarBase(corpo);
    return res.status(r.status).json(r.body);
  }
  return res.status(405).json({ erro: 'Método não permitido' });
}
