// Rotas da casca nova (prévia v5), as mesmas no server.js e na Vercel (api/data.js?acao=...).
//
//   hoje                 mercado do painel macro e, para o dono, a saúde. Vale em todo lugar:
//                        fora desta máquina a saúde vem dos batimentos `saude:<job>` do sx_base.
//   saude, guia*         só com PRISMA_RECURSOS_LOCAIS=1 (server.js liga). O Guia grava o
//                        rascunho em data/guia.json e a saúde lê cache/ e ~/Library/Logs: na
//                        Vercel nada disso existe, e a resposta é 404 em vez de tela vazia.

import { recursosLocais } from './_core.js';
import { executarHoje, executarSaude } from './_saude.js';

export const ACOES_DA_CASCA = new Set(['hoje', 'saude', 'guia', 'guia-casas', 'guia-editar', 'guia-publicar']);
const ACAO_DO_GUIA = { guia: 'ler', 'guia-casas': 'casas', 'guia-editar': 'editar', 'guia-publicar': 'publicar' };
const NAO_HA = { status: 404, body: { erro: 'Não disponível neste servidor.' } };

/*
 * O Guia entra por import com nome em variável de propósito: o empacotador da Vercel segue
 * import com texto fixo e levaria o _guia.js (e o acervo de research que ele lê) para dentro
 * da Function, que nunca o chama lá.
 */
const MODULO_DO_GUIA = './_guia.js';

export async function executarCasca({ acao, method = 'GET', query = {}, body = null, token = null }) {
  if (acao === 'hoje') {
    if (method !== 'GET') return { status: 405, body: { erro: 'Método não permitido' } };
    return executarHoje({ token, local: recursosLocais() });
  }
  if (!ACOES_DA_CASCA.has(acao) || !recursosLocais()) return NAO_HA;
  if (acao === 'saude') {
    if (method !== 'GET') return { status: 405, body: { erro: 'Método não permitido' } };
    return executarSaude({ token });
  }
  const { executarGuia } = await import(MODULO_DO_GUIA);
  return executarGuia({ acao: ACAO_DO_GUIA[acao], method, query, body, token });
}
