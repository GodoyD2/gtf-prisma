// Trade Ideas: leitura e gravação para contas autenticadas.
//
// Casca fina, como as demais Functions: a validação do login e a persistência
// moram no _core.js, que é o mesmo código que o server.js de desenvolvimento
// executa. Não existe segunda implementação para divergir.

import { carregarEnv, lerTradeIdeas, gravarTradeIdeas, tokenDoCabecalho } from './_core.js';

carregarEnv();

export default async function handler(req, res) {
  const token = tokenDoCabecalho(req.headers);

  if (req.method === 'GET') {
    const r = await lerTradeIdeas({ token });
    return res.status(r.status).json(r.body);
  }
  if (req.method === 'PUT' || req.method === 'POST') {
    const corpo = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
    const r = await gravarTradeIdeas(corpo, { token });
    return res.status(r.status).json(r.body);
  }
  return res.status(405).json({ erro: 'Método não permitido' });
}
