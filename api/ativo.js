import { carregarEnv, autenticacaoConfigurada, usuarioDoToken, tokenDoCabecalho, barrarArea } from './_core.js';
import { responderAtivo, setoresDosPapeis } from './_ativo-servico.js';

carregarEnv();

// Casca fina: login aqui, todo o resto em `_ativo-servico.js`, que o server.js
// também chama. Duas rotas montando o mesmo payload foi como uma delas quase
// esqueceu o modo estrito do preço da classe.
export default async function handler(req, res) {
  res.setHeader('Cache-Control','private, no-store');
  if(autenticacaoConfigurada()&&!await usuarioDoToken(tokenDoCabecalho(req.headers)))return res.status(401).json({erro:'Entre no Prisma para consultar os relatórios.'});
  // Setor dos papéis da própria carteira: pede login e acesso não suspenso, mas não a área de ações.
  if (req.query?.setoresDe != null) {
    const barrado = await barrarArea({ token: tokenDoCabecalho(req.headers), area: null, usuarioDoToken, autenticacaoConfigurada });
    if (barrado) return res.status(barrado.status).json(barrado.body);
    const r = await setoresDosPapeis(req.query.setoresDe);
    return res.status(r.status).json(r.body);
  }
  { const barrado = await barrarArea({ token: tokenDoCabecalho(req.headers), area: 'ativo', usuarioDoToken, autenticacaoConfigurada }); if (barrado) return res.status(barrado.status).json(barrado.body); }
  if(process.env.VERCEL&&!autenticacaoConfigurada())return res.status(503).json({erro:'Login não configurado.'});
  const r = await responderAtivo(req.query || {});
  return res.status(r.status).json(r.body);
}
