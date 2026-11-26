// Assinaturas do site público (Prisma by The Link Research): o aviso da Guru (POST ?acao=guru), a configuração
// pública da cobrança (GET ?acao=config), o lado pago do site (?acao=conteudo, ?acao=arquivo) e o plano de quem está logado (GET, com o token do Supabase do público).
// As regras moram em api/_assinaturas.js; esta casca só traduz o pedido da Vercel.
import { executarAssinatura } from './_assinaturas.js';

export default async function handler(req, res) {
  const r = await executarAssinatura({ metodo: req.method, url: req.url, cabecalhos: req.headers || {}, corpo: req.body ?? null });
  res.setHeader('Cache-Control', r.cache || 'no-store');
  // ?acao=guia-pdf devolve o PDF do guia (Buffer), aberto no navegador com o nome do guia.
  if (r.binario) {
    res.setHeader('Content-Type', r.tipo || 'application/octet-stream');
    if (r.arquivo) res.setHeader('Content-Disposition', `inline; filename="guia.pdf"; filename*=UTF-8''${encodeURIComponent(r.arquivo)}`);
    return res.status(r.status).send(r.binario);
  }
  // ?acao=arquivo devolve o JSON do arquivo como texto pronto (não se lê nem se escreve de novo).
  if (typeof r.texto === 'string') { res.setHeader('Content-Type', 'application/json; charset=utf-8'); return res.status(r.status).send(r.texto); }
  res.status(r.status).json(r.corpo);
}
