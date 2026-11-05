import { carregarEnv, barrarArea, tokenDoCabecalho, usuarioDoToken, autenticacaoConfigurada } from './_core.js';
import { consultarRelatorio } from './_relatorio-sellside.js';

carregarEnv();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method && req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ erro: 'Método não permitido.' });
  }
  if (process.env.VERCEL && !autenticacaoConfigurada()) return res.status(503).json({ erro: 'Login não configurado.' });
  const barrado = await barrarArea({ token: tokenDoCabecalho(req.headers), area: 'ativo', usuarioDoToken, autenticacaoConfigurada });
  if (barrado) return res.status(barrado.status).json(barrado.body);
  const alvo = await consultarRelatorio(req.query?.chave || '', { formato: req.query?.formato });
  if (alvo.body) return res.status(alvo.status).json(alvo.body);
  if (alvo.url) return res.redirect(302, alvo.url);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(alvo.nome)}`);
  res.status(200).send(alvo.pdf);
}
