import { carregarEnv, lerBase, gravarBase, tokenDoCabecalho, executarAcessos } from './_core.js';

carregarEnv();

export default async function handler(req, res) {
  // Tela Acessos (só administrador): mesma Function para não criar outra na Vercel.
  if (req.query?.acao === 'acessos') {
    const corpo = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
    const r = await executarAcessos({ method: req.method, body: corpo, token: tokenDoCabecalho(req.headers) });
    return res.status(r.status).json(r.body);
  }
  if (req.method === 'GET') {
    const r = await lerBase({ token: tokenDoCabecalho(req.headers) });
    return res.status(r.status).json(r.body);
  }
  if (req.method === 'PUT' || req.method === 'POST') {
    const corpo = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
    const r = await gravarBase(corpo, { token: tokenDoCabecalho(req.headers) });
    return res.status(r.status).json(r.body);
  }
  return res.status(405).json({ erro: 'Método não permitido' });
}
