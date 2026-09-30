import fs from 'node:fs';
import { carregarEnv, barrarArea, tokenDoCabecalho, usuarioDoToken, autenticacaoConfigurada } from './_core.js';
import { localizarRelatorio } from './_relatorio-sellside.js';

carregarEnv();

export default async function handler(req, res) {
  const barrado = await barrarArea({ token: tokenDoCabecalho(req.headers), area: 'ativo', usuarioDoToken, autenticacaoConfigurada });
  if (barrado) return res.status(barrado.status).json(barrado.body);
  const alvo = localizarRelatorio(req.query?.chave || '');
  if (!alvo) return res.status(400).json({ erro: 'Chave de relatório inválida.' });
  if (alvo.tipo === 'drive') return res.redirect(302, alvo.url);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(alvo.nome)}`);
  res.status(200).send(fs.readFileSync(alvo.caminho));
}
