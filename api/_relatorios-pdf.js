// PDFs prontos do relatório mensal, servidos só para quem tem login e vê a carteira.
//
// Os arquivos entram no bundle por `scripts/publicar-relatorios.mjs`. Este módulo é
// importado pelo `api/data.js` e pelo `server.js`, e NÃO pelo `_core.js`: toda
// Function importa o `_core`, e os PDFs iriam para o bundle de todas elas.

import { INDICE, CARREGAR } from './_relatorios/_indice.js';
import { autenticacaoConfigurada, usuarioDoToken } from './_core.js';
import { acessoDe, podeVerCarteira } from './_permissoes.js';

const CHAVE = /^gtf-[a-z0-9-]+_\d{4}-\d{2}-\d{2}_(deck|nota|comercial)$/;

/**
 * Sem `chave`: a lista do que a pessoa pode baixar. Com `chave`: o arquivo, em
 * `{ status, pdf, nome }`. Erro sai sempre como `{ status, body }`.
 */
export async function executarRelatoriosPdf({ chave = null, token = null } = {}) {
  const usuario = autenticacaoConfigurada() ? await usuarioDoToken(token) : null;
  if (autenticacaoConfigurada() && !usuario) return { status: 401, body: { erro: 'Faça login no Prisma.', precisaLogin: true } };
  let acesso;
  try { acesso = await acessoDe(usuario); } catch (erro) { return { status: 502, body: { erro: erro.message } }; }
  if (acesso.bloqueado) return { status: 403, body: { erro: 'Seu acesso ao Prisma está suspenso. Fale com o administrador.' } };

  const visiveis = INDICE.filter((i) => podeVerCarteira(acesso, i.carteiraId));
  if (!chave) return { status: 200, body: { relatorios: visiveis } };

  if (!CHAVE.test(chave)) return { status: 400, body: { erro: 'Relatório inválido.' } };
  const item = visiveis.find((i) => i.chave === chave);
  // Mesma resposta para "não existe" e "não pode ver": a recusa não confirma o que existe.
  if (!item || !CARREGAR[chave]) return { status: 404, body: { erro: 'Relatório não disponível.' } };
  const modulo = await CARREGAR[chave]();
  return { status: 200, pdf: Buffer.from(modulo.default, 'base64'), nome: item.nome };
}

/** Cabeçalhos do download. O nome tem acento e apóstrofo, daí o `filename*`. */
export function cabecalhosDoPdf(nome, bytes) {
  const ascii = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '').replace(/"/g, '');
  return {
    'Content-Type': 'application/pdf',
    'Content-Length': String(bytes),
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nome)}`,
    'Cache-Control': 'private, no-store',
  };
}
