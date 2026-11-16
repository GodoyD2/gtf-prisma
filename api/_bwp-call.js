// Fase 3 · Pós-reunião: a transcrição da call vira premissas da proposta (especificação, §7.9).
//
// O modelo só LÊ a conversa e devolve uma tabela tema · o que foi dito · ajuste proposto, com o
// trecho literal. Nada é aplicado sem o clique do consultor, e o trecho é conferido aqui contra a
// transcrição: premissa sem fala que a sustente não pode ser aplicada. Número da call nunca muda
// o extrato; divergência vira [A CONFIRMAR] (o extrato é N1 de dado, a fala é N1 de intenção).

import { chamarClaude, MODELO } from './_claude.js';

const fin = Number.isFinite;
const erro = (status, message) => Object.assign(new Error(message), { status });
export const TEMAS = ['perfil', 'objetivo', 'horizonte', 'fluxo', 'restricoes', 'posicoes_mantidas', 'prazo_liquidez', 'exterior', 'origem_patrimonio', 'titularidade', 'sucessao', 'eventos_vida', 'taxa_atual', 'atendimento'];
export const CAMPOS = ['perfil', 'objetivoPrimario', 'horizonteAnos', 'necessidadeCaixa', 'titularidade', 'residenciaFiscal', 'qualificado', 'restricao', 'manter', 'nenhum'];
export const PREVISAO_CALL_USD = 0.3;

const SISTEMA = `Você lê a transcrição da reunião (call) da Brazil Wealth com o cliente e extrai as
PREMISSAS que mudam a proposta. Você não recomenda, não calcula e não completa o que o cliente não
disse. A transcrição é fala, com ruído de reconhecimento de voz.

Para cada premissa: o tema, o que ficou definido (uma frase, na terceira pessoa), o trecho LITERAL
da transcrição que sustenta (copie exatamente, 5 a 30 palavras, sem corrigir), e o ajuste proposto
num destes campos:
- perfil: Conservador, Moderado, Arrojado ou Agressivo (só se o cliente ou o assessor disse).
- objetivoPrimario: renda, preservacao, crescimento, sucessao, evento ou reducao_custo.
- horizonteAnos: número de anos.
- necessidadeCaixa: tipo "mensal" (valor por mês e início MM/AAAA), "evento" (valor e data
  AAAA-MM) ou "nenhuma".
- titularidade: PF, PJ ou PF+PJ. residenciaFiscal: código do país. qualificado: "sim" ou "não".
- restricao: o que o cliente não quer (classe, ativo, setor, estatal, ilíquido), em uma frase.
- manter: posições que o cliente quer manter; use os AIDs da lista de posições quando der.
- nenhum: premissa que não muda campo (origem do patrimônio, sucessão, dependentes, seguro, evento
  de vida, taxa da consultoria atual, modelo de atendimento), registrada para a apresentação.
Se a fala cita um número que DIVERGE do extrato (patrimônio, saldo de um ativo), descreva em
"divergencia"; o extrato prevalece e você não corrige posição.
Uma premissa por assunto; não repita. O OBJETIVO tem premissa própria sempre que o cliente o
disser ("viver de renda" é objetivo renda, além da retirada em fluxo). Divergência com o extrato vai
na premissa do assunto dela (patrimônio dito: tema origem_patrimonio). Sem premissa clara, devolva
a lista vazia.`;

export const ESQUEMA_CALL = {
  type: 'object', additionalProperties: false,
  required: ['premissas'],
  properties: {
    premissas: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['tema', 'definicao', 'citacao', 'campo', 'texto', 'numero', 'data', 'divergencia'],
        properties: {
          tema: { type: 'string', enum: TEMAS },
          definicao: { type: 'string' },
          citacao: { type: 'string' },
          campo: { type: 'string', enum: CAMPOS },
          texto: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Valor textual do ajuste (perfil, objetivo, tipo de necessidade, restrição, AIDs).' },
          numero: { anyOf: [{ type: 'number' }, { type: 'null' }], description: 'Valor numérico (anos, R$).' },
          data: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'MM/AAAA para início mensal; AAAA-MM para evento.' },
          divergencia: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        },
      },
    },
  },
};

const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();

/** O trecho está na transcrição? Compara sem acento, caixa e pontuação: o modelo às vezes ajeita vírgula. */
export function trechoNaTranscricao(citacao, transcricao) {
  const c = norm(citacao);
  return c.split(' ').length >= 3 && norm(transcricao).includes(c);
}

const PERFIS = ['Conservador', 'Moderado', 'Arrojado', 'Agressivo'];
const OBJETIVOS = ['renda', 'preservacao', 'crescimento', 'sucessao', 'evento', 'reducao_custo'];

/** Ajuste aplicável no Bloco 0, ou o motivo de não ser. */
export function ajusteDa(pm) {
  const t = String(pm.texto || '').trim();
  switch (pm.campo) {
    case 'perfil': return PERFIS.includes(t) ? { perfil: t, perfilOrigem: 'declarado_na_call' } : { recusa: `perfil "${t}" fora da régua` };
    case 'objetivoPrimario': return OBJETIVOS.includes(t) ? { objetivoPrimario: t, objetivoOrigem: 'call' } : { recusa: `objetivo "${t}" fora da lista` };
    case 'horizonteAnos': return fin(pm.numero) && pm.numero > 0 ? { horizonteAnos: pm.numero } : { recusa: 'horizonte sem número' };
    case 'necessidadeCaixa':
      if (t === 'nenhuma') return { necessidadeCaixa: { tipo: 'nenhuma' } };
      if (t === 'mensal' && fin(pm.numero) && /^\d{2}\/\d{4}$/.test(pm.data || '')) return { necessidadeCaixa: { tipo: 'mensal', valor: pm.numero, inicio: pm.data } };
      if (t === 'evento' && fin(pm.numero) && /^\d{4}-\d{2}/.test(pm.data || '')) return { necessidadeCaixa: { tipo: 'evento', valor: pm.numero, data: pm.data.slice(0, 7) } };
      return { recusa: 'necessidade de caixa sem tipo, valor ou data' };
    case 'titularidade': return ['PF', 'PJ', 'PF+PJ'].includes(t) ? { titularidade: t } : { recusa: `titularidade "${t}"` };
    case 'residenciaFiscal': return /^[A-Z]{2}$/.test(t.toUpperCase()) ? { residenciaFiscal: t.toUpperCase() } : { recusa: 'país sem código' };
    case 'qualificado': return /^(sim|não|nao)$/i.test(t) ? { qualificado: /^sim$/i.test(t) } : { recusa: 'qualificado sem sim ou não' };
    case 'restricao': return t ? { restricao: t } : { recusa: 'restrição vazia' };
    case 'manter': return t ? { manter: t.split(/[\s,;]+/).filter(Boolean) } : { recusa: 'sem posições' };
    default: return {};
  }
}

/** Lê a transcrição e devolve as premissas conferidas (sem gravar). */
export async function extrairPremissas({ transcricao, bloco0, posicoes, fetchFn }) {
  if (String(transcricao || '').trim().length < 300) throw erro(400, 'A transcrição veio vazia ou curta demais.');
  const lista = (posicoes || []).map((p) => `${p.aid} · ${p.descricao} · ${p.classe} · R$ ${Math.round(p.valor).toLocaleString('pt-BR')}`).join('\n');
  const contexto = `BLOCO 0 ATUAL (o que já se sabe do cliente):\n${JSON.stringify({ perfil: bloco0?.perfil, objetivo: bloco0?.objetivoPrimario, horizonte: bloco0?.horizonteAnos, necessidadeCaixa: bloco0?.necessidadeCaixa, titularidade: bloco0?.titularidade, patrimonioDeclarado: bloco0?.patrimonioDeclarado })}\n\nPOSIÇÕES DO EXTRATO:\n${lista || '(nenhuma)'}\n\nTRANSCRIÇÃO:\n${transcricao}`;
  const r = await chamarClaude({ rotulo: { origem: 'bw-proposta' }, sistema: SISTEMA, modelo: MODELO, esforco: 'low', maxTokens: 16000, esquema: ESQUEMA_CALL, insumos: contexto, tarefa: 'Extraia as premissas da reunião no esquema.', fetchFn });
  const premissas = (r.json.premissas || []).map((pm, i) => {
    const comTrecho = trechoNaTranscricao(pm.citacao, transcricao);
    const aj = ajusteDa(pm);
    return { id: i + 1, ...pm, conferida: comTrecho, ajuste: aj.recusa ? null : aj, recusa: !comTrecho ? 'o trecho citado não está na transcrição' : aj.recusa || null, aplicada: false };
  });
  return { premissas, custo: r.custo || 0, modelo: r.modelo || MODELO };
}
