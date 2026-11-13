// Rotas da casca nova (v5), as mesmas no server.js e na Vercel (api/data.js?acao=...).
//
//   hoje                 mercado do painel macro e, para o dono, a saúde. Vale em todo lugar:
//                        fora desta máquina a saúde vem dos batimentos `saude:<job>` do sx_base.
//   guia*                Guia de Ações e, com guia-bdrs*, Guia de BDRs (api/_guia.js). Vale em todo
//                        lugar: o rascunho e as edições moram no sx_base, e o universo vem do pacote.
//   agenda               eventos do dia ou, com `semana`, da semana inteira (macro BR/EUA, banco
//                        central e balanços; api/_agenda.js). Vale em todo lugar: na Vercel lê o pacote.
//   valor-regras         regras do ranking "Mais baratas" (api/_valor-regras.js): cortes, régua,
//                        exclusões e vereditos, no sx_base. Vale em todo lugar.
//   saude                só com PRISMA_RECURSOS_LOCAIS=1 (server.js liga): lê cache/ e
//                        ~/Library/Logs, que na Vercel não existem, e a resposta é 404.

import { recursosLocais } from './_core.js';
import { executarHoje, executarSaude } from './_saude.js';

// O Guia de BDRs (desde 13/11/2026) é o mesmo módulo com outro livro: guia-bdrs, guia-bdrs-casas...
const ACAO_DO_GUIA = { guia: 'ler', 'guia-casas': 'casas', 'guia-editar': 'editar', 'guia-publicar': 'publicar' };
const ACAO_DO_GUIA_BDRS = { 'guia-bdrs': 'ler', 'guia-bdrs-casas': 'casas', 'guia-bdrs-editar': 'editar', 'guia-bdrs-publicar': 'publicar' };
export const ACOES_DA_CASCA = new Set(['hoje', 'agenda', 'saude', ...Object.keys(ACAO_DO_GUIA), ...Object.keys(ACAO_DO_GUIA_BDRS), 'valor-regras']);
const NAO_HA = { status: 404, body: { erro: 'Não disponível neste servidor.' } };

export async function executarCasca({ acao, method = 'GET', query = {}, body = null, token = null }) {
  if (acao === 'hoje') {
    if (method !== 'GET') return { status: 405, body: { erro: 'Método não permitido' } };
    return executarHoje({ token, local: recursosLocais() });
  }
  if (acao === 'agenda') {
    if (method !== 'GET') return { status: 405, body: { erro: 'Método não permitido' } };
    const { executarAgenda } = await import('./_agenda.js');
    return executarAgenda({ token, query });
  }
  if (ACAO_DO_GUIA[acao] || ACAO_DO_GUIA_BDRS[acao]) {
    // Import com texto fixo de propósito: é o que faz o empacotador da Vercel levar o _guia.js
    // (e o acervo, os preços e o universo que ele lê) para dentro da Function do /api/data.
    // Dinâmico para as outras rotas do /api/data não carregarem o guia a cada chamada.
    const { executarGuia } = await import('./_guia.js');
    const livro = ACAO_DO_GUIA_BDRS[acao] ? 'bdrs' : 'acoes';
    return executarGuia({ acao: ACAO_DO_GUIA[acao] || ACAO_DO_GUIA_BDRS[acao], livro, method, query, body, token });
  }
  if (acao === 'valor-regras') {
    // Regras do ranking "Mais baratas" (api/_valor-regras.js). Import com texto fixo pelo mesmo motivo do guia.
    const { executarValorRegras } = await import('./_valor-regras.js');
    return executarValorRegras({ method, body, token });
  }
  if (acao !== 'saude' || !recursosLocais()) return NAO_HA;
  if (method !== 'GET') return { status: 405, body: { erro: 'Método não permitido' } };
  return executarSaude({ token });
}
