import { carregarEnv, lerBase, gravarBase, tokenDoCabecalho, executarAcessos } from './_core.js';
import { executarRelatoriosPdf, cabecalhosDoPdf } from './_relatorios-pdf.js';
import { executarBwMacro } from './_bw.js';

carregarEnv();

export default async function handler(req, res) {
  // Tela Acessos (só administrador): mesma Function para não criar outra na Vercel.
  if (req.query?.acao === 'acessos') {
    const corpo = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
    const r = await executarAcessos({ method: req.method, body: corpo, token: tokenDoCabecalho(req.headers) });
    return res.status(r.status).json(r.body);
  }
  // Brazil Wealth: painel macro (área `bw`, fechada por padrão).
  if (req.query?.acao === 'bw-macro') {
    const r = await executarBwMacro({ token: tokenDoCabecalho(req.headers) });
    return res.status(r.status).json(r.body);
  }
  // PDFs prontos do relatório mensal: lista (`acao=relatorios`) e arquivo (`acao=relatorio-pdf`).
  if (req.query?.acao === 'relatorios' || req.query?.acao === 'relatorio-pdf') {
    if (req.method !== 'GET') return res.status(405).json({ erro: 'Método não permitido' });
    const r = await executarRelatoriosPdf({
      chave: req.query.acao === 'relatorio-pdf' ? String(req.query.chave || '') || 'x' : null,
      token: tokenDoCabecalho(req.headers),
    });
    if (!r.pdf) return res.status(r.status).json(r.body);
    for (const [k, v] of Object.entries(cabecalhosDoPdf(r.nome, r.pdf.length))) res.setHeader(k, v);
    return res.status(200).send(r.pdf);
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
