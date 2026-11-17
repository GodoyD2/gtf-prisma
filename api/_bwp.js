// Propostas comerciais da Brazil Wealth: guarda o dossiê (Bloco 0 e Bloco 1) e devolve o
// diagnóstico dos agentes determinísticos. Rota: /api/bw?acao=proposta-*, na mesma Function da
// Carta. Dado de cliente: área `bw`, fechada por padrão (api/_permissoes.js).
//
// Fluxo do Protocolo de Dossiê: o consultor monta o Bloco 0 e as posições, SELA o Bloco 1 (o
// SELO-1 tem de fechar), e só então os agentes rodam. Mexer nas posições desfaz o selo.

import { randomUUID } from 'node:crypto';
import { usuarioDoToken, autenticacaoConfigurada } from './_core.js';
import { barrarArea } from './_permissoes.js';
import { lerRegistros, lerRegistro, gravarRegistro } from './_bw-registros.js';
import { analisarCarteira, seloDoBloco1, CLASSES } from './_bwp-analise.js';
import { CASO_SINTETICO_01 } from './_bwp-exemplo.js';
import { CARTOES } from './_bwp-cartoes.js';
import { regrasVigentes } from './_bw-regras.js';
import { lerTaxa } from '../app/js/taxa.js';
import { SUBCLASSES_FII, SUBCLASSE_A_CONFIRMAR } from '../app/js/bw-classes.js';
import { politicaDaEdicao, classesDa } from './_bw-motor.js';
import { SUBCLASSES, TIPOS_EMISSOR, lerExtrato, TETO_LEITURA_USD, PREVISAO_LEITURA_USD } from './_bwp-leitura.js';
import { temChave } from './_claude.js';
import { extrairPremissas, PREVISAO_CALL_USD } from './_bwp-call.js';
import { redigirApresentacao, movimentosPropostos, trocasDeterminadas, PREVISAO_SLIDES_USD } from './_bwp-apresentacao.js';
import { perguntar, contextoDaProposta, validarAcaoProposta, PREVISAO_ASSISTENTE_USD } from './_bw-assistente.js';

export { SUBCLASSES, TIPOS_EMISSOR };

const erro = (status, message) => Object.assign(new Error(message), { status });
const fin = Number.isFinite;
const RE_ID = /^[a-z0-9-]{6,40}$/;
const idDe = (id) => `bw:proposta:${id}`;

export const PERFIS = ['Conservador', 'Moderado', 'Arrojado', 'Agressivo'];
export const OBJETIVOS = ['renda', 'preservacao', 'crescimento', 'sucessao', 'evento', 'reducao_custo', 'não_declarado'];
const FLAGS = ['[P/L CEGO]', '[A CONFIRMAR]', '[PRELIMINAR]', '[NÃO IDENTIFICADO]'];
const NUMERICOS = ['taxa', 'valor', 'aplicado', 'quantidade', 'precoMedio', 'valorOriginal', 'aplicadoOriginal', 'valorUsd', 'taxaAdm', 'rebate', 'plFundoMM', 'volumeDiarioMM', 'historicoMeses', 'concentracaoDevedor', 'prazoAnos', 'retorno24m', 'benchmark24m'];
const TEXTOS = ['moeda', 'aid', 'descricao', 'classe', 'subclasse', 'subclasseFii', 'emissor', 'emissorTipo', 'custodia', 'vencimento', 'liquidez', 'indexador', 'ticker', 'gestora', 'setor', 'domicilio', 'regimePrev', 'rating'];

/**
 * Posição saneada. Recusa o que tornaria a análise errada sem aviso: classe fora das 10, valor que
 * não é número. Classe desconhecida NÃO é adivinhada (regra do Agente 1): o erro volta para a tela.
 */
// Corretora no exterior: o extrato vem em dólar. Por padrão a custódia com esse nome entra "em
// dólar" e as posições dela são digitadas em US$; o Prisma converte pelo câmbio do Bloco 0.
export const RE_CORRETORA_EXTERIOR = /avenue|interactive|ibkr|schwab|nomad|passfolio|stake|morgan stanley|pershing|xp international|btg (pactual )?(international|miami)|itau international|safra national|exterior|offshore|\busd\b/i;

/**
 * Posição em dólar: o número digitado é o ORIGINAL (valorOriginal, aplicadoOriginal, preço médio em
 * US$) e o valor em reais sai da multiplicação pelo câmbio, gravado na posição junto com a taxa
 * (especificação, §7.2). Sem câmbio o valor fica zerado com [A CONFIRMAR] e o SELO não fecha.
 */
export function converterMoeda(out, usdBrl) {
  if (out.moeda !== 'USD') { delete out.cambio; delete out.valorOriginal; delete out.aplicadoOriginal; out.moeda = 'BRL'; return out; }
  if (!fin(out.valorOriginal) && fin(out.valorUsd)) out.valorOriginal = out.valorUsd;
  if (!fin(out.aplicadoOriginal) && fin(out.quantidade) && fin(out.precoMedio)) out.aplicadoOriginal = Math.round(out.quantidade * out.precoMedio * 100) / 100;
  out.valorUsd = out.valorOriginal;
  if (!fin(usdBrl) || usdBrl <= 0) {
    out.valor = 0; delete out.aplicado; delete out.cambio;
    out.flags = [...new Set([...(out.flags || []), '[A CONFIRMAR]'])];
    return out;
  }
  out.cambio = usdBrl;
  out.valor = fin(out.valorOriginal) ? Math.round(out.valorOriginal * usdBrl * 100) / 100 : out.valor;
  if (fin(out.aplicadoOriginal)) out.aplicado = Math.round(out.aplicadoOriginal * usdBrl * 100) / 100;
  return out;
}

export function sanearPosicao(p, i, { usdBrl = null } = {}) {
  const out = {};
  for (const k of TEXTOS) if (p[k] !== undefined && p[k] !== null && String(p[k]).trim() !== '') out[k] = String(p[k]).trim();
  for (const k of NUMERICOS) if (p[k] !== undefined && p[k] !== null && String(p[k]).trim() !== '') {
    const v = typeof p[k] === 'number' ? p[k] : Number(String(p[k]).replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    if (!fin(v)) throw erro(400, `Linha ${i + 1}: "${k}" não é número (${p[k]}).`);
    out[k] = v;
  }
  if (!out.aid) out.aid = `A${String(i + 1).padStart(2, '0')}`;
  out.moeda = out.moeda === 'USD' ? 'USD' : 'BRL';
  if (out.moeda === 'USD') { if (!fin(out.valorOriginal) && fin(out.valor) && !fin(p.cambio)) out.valorOriginal = out.valor; converterMoeda(out, usdBrl); }
  // Aplicado = quantidade × preço médio quando a fonte não traz o aplicado: é o que dá o P/L.
  if (out.moeda === 'BRL' && !fin(out.aplicado) && fin(out.quantidade) && fin(out.precoMedio)) out.aplicado = Math.round(out.quantidade * out.precoMedio * 100) / 100;
  if (!CLASSES.includes(out.classe)) throw erro(400, `Linha ${i + 1} (${out.aid}): classe "${out.classe || ''}" não é uma das 11 classes BW. Ativo que não encaixa vai em Alternativos com [NÃO IDENTIFICADO].`);
  if (out.subclasseFii && ![...SUBCLASSES_FII, SUBCLASSE_A_CONFIRMAR].includes(out.subclasseFii)) throw erro(400, `Linha ${i + 1} (${out.aid}): sub-classe de FII "${out.subclasseFii}" desconhecida (${SUBCLASSES_FII.join(', ')} ou ${SUBCLASSE_A_CONFIRMAR}).`);
  if (!fin(out.valor) || out.valor < 0) throw erro(400, `Linha ${i + 1} (${out.aid}): valor ausente.`);
  if (out.subclasse && !SUBCLASSES.includes(out.subclasse)) throw erro(400, `Linha ${i + 1} (${out.aid}): subclasse "${out.subclasse}" desconhecida.`);
  if (out.emissorTipo && !TIPOS_EMISSOR.includes(out.emissorTipo)) throw erro(400, `Linha ${i + 1} (${out.aid}): tipo de emissor "${out.emissorTipo}" desconhecido.`);
  out.emissorTipo ||= 'n_a';
  // Taxa contratada: a digitada vence; sem ela, a do nome da posição ("CDB C6 105% CDI"). Indexador
  // fora dos quatro vira o que a taxa diz, ou nada.
  const lida = p.taxaTexto !== undefined && String(p.taxaTexto).trim() !== '' ? lerTaxa(p.taxaTexto, out.indexador) : null;
  if (lida) { out.indexador = lida.indexador; if (fin(lida.taxa)) out.taxa = lida.taxa; else delete out.taxa; }
  else if (p.taxaTexto !== undefined && String(p.taxaTexto).trim() === '') { delete out.taxa; }
  if (out.indexador && !['CDI%', 'CDI+', 'IPCA+', 'Pré'].includes(out.indexador)) { const x = lerTaxa(out.indexador); if (x) { out.indexador = x.indexador; if (!fin(out.taxa) && fin(x.taxa)) out.taxa = x.taxa; } else delete out.indexador; }
  if (!fin(out.taxa) && ['RF Pós-fixada', 'RF Inflação', 'RF Pré'].includes(out.classe)) { const x = lerTaxa(out.descricao, out.indexador); if (x && fin(x.taxa)) { out.indexador = x.indexador; out.taxa = x.taxa; } }
  out.liquidez ||= 'no_venc';
  out.vencimento ||= 'n_a';
  const flags = Array.isArray(p.flags) ? p.flags : String(p.flags || '').split(/[\s,]+(?=\[)/);
  out.flags = [...new Set([...flags.map((f) => String(f).trim().toUpperCase().replace('NAO', 'NÃO')).filter((f) => FLAGS.includes(f)), ...(out.flags || [])])];
  if (p.marcadoMercado === true || /^(sim|s|true|1)$/i.test(String(p.marcadoMercado ?? ''))) out.marcadoMercado = true;
  return out;
}

function sanearBloco0(b, atual = {}) {
  const x = { ...atual };
  const txt = ['cliente', 'titularidade', 'residenciaFiscal', 'perfil', 'perfilOrigem', 'objetivoPrimario', 'objetivoOrigem', 'dataAnalise'];
  for (const k of txt) if (b[k] !== undefined) x[k] = String(b[k] || '').trim();
  if (b.qualificado !== undefined) x.qualificado = b.qualificado === true || b.qualificado === 'sim';
  for (const k of ['horizonteAnos', 'patrimonioDeclarado']) if (b[k] !== undefined) x[k] = b[k] === '' || b[k] === null ? null : Number(b[k]);
  if (b.patrimonioDeclarado !== undefined && b.patrimonioDeclarado !== atual.patrimonioDeclarado) x.patrimonioOrigem = 'consultor';
  if (b.usdBrl !== undefined) x.premissas = { ...(x.premissas || {}), usdBrl: b.usdBrl === '' ? null : Number(b.usdBrl) };
  if (b.necessidadeCaixa) {
    const n = b.necessidadeCaixa;
    // Number(null) é 0: valor ausente tem de continuar ausente, senão a retirada vira zero (CLAUDE.md).
    const valor = n.valor === null || n.valor === undefined || n.valor === '' ? null : Number(n.valor);
    x.necessidadeCaixa = n.tipo === 'nenhuma' || !n.tipo || n.tipo === 'não_declarado' ? { tipo: n.tipo || 'não_declarado' } : { tipo: n.tipo, valor: fin(valor) ? valor : null, inicio: String(n.inicio || ''), data: n.data || undefined };
    if (!fin(x.necessidadeCaixa.valor ?? NaN) && ['mensal', 'evento'].includes(x.necessidadeCaixa.tipo)) throw erro(400, 'Informe o valor da necessidade de caixa.');
    if (x.necessidadeCaixa.tipo === 'mensal' && !/^\d{2}\/\d{4}$/.test(x.necessidadeCaixa.inicio)) throw erro(400, 'Início da retirada mensal no formato MM/AAAA.');
  }
  if (Array.isArray(b.custodias)) x.custodias = b.custodias.map((c) => ({ nome: String(c.nome || '').trim(), dataExtrato: c.dataExtrato || null, fonte: c.fonte || null, reconciliada: c.reconciliada === true, moeda: c.moeda === 'USD' || (c.moeda === undefined && RE_CORRETORA_EXTERIOR.test(c.nome || '')) ? 'USD' : 'BRL' })).filter((c) => c.nome);
  if (x.perfil && !PERFIS.includes(x.perfil) && x.perfil !== 'não_declarado') throw erro(400, 'Perfil inválido.');
  if (x.objetivoPrimario && !OBJETIVOS.includes(x.objetivoPrimario)) throw erro(400, 'Objetivo inválido.');
  if (x.dataAnalise && !/^\d{4}-\d{2}-\d{2}$/.test(x.dataAnalise)) throw erro(400, 'Data da análise no formato AAAA-MM-DD.');
  return x;
}

/** Perguntas obrigatórias da Fase 1 (SKILL.md, nesta ordem): o que falta impede ou rebaixa a análise. */
export function perguntasDaFase1(p) {
  const b = p.bloco0 || {};
  const q = [];
  if (!b.titularidade || b.titularidade === 'não_declarado') q.push('Titularidade: PF ou PJ? Sem isso a tributação sai como PF e [A CONFIRMAR].');
  if (!b.perfil || b.perfil === 'não_declarado') q.push('Perfil de risco do cliente (suitability ou declarado na call).');
  if (!b.objetivoPrimario || b.objetivoPrimario === 'não_declarado') q.push('Objetivo primário do cliente, nas palavras dele.');
  if (!b.necessidadeCaixa || b.necessidadeCaixa.tipo === 'não_declarado') q.push('Necessidade de caixa: retirada mensal, evento com data ou nenhuma.');
  for (const x of (p.posicoes || []).filter((y) => (y.flags || []).includes('[NÃO IDENTIFICADO]'))) q.push(`O que é "${x.descricao || x.aid}"?`);
  // Sub-classe de FII só pela fonte (relatório do fundo); sem ela, pergunta (Regras da casa §3).
  for (const x of (p.posicoes || []).filter((y) => y.subclasse === 'FII' && (!y.subclasseFii || y.subclasseFii === SUBCLASSE_A_CONFIRMAR))) q.push(`Sub-classe do fundo imobiliário "${x.descricao || x.aid}": Tijolo, Papel High Grade, Papel High Yield, Híbrido ou FoF? Pelo relatório do fundo, nunca pelo nome.`);
  for (const dv of b.divergenciasCall || []) q.push(`[A CONFIRMAR] Call diverge do extrato: ${dv} O extrato prevalece até a confirmação.`);
  const semCambio = (p.posicoes || []).filter((x) => x.moeda === 'USD' && !fin(x.cambio)).length;
  if (semCambio) q.push(`Cotação do dólar: ${semCambio} posição(ões) em dólar ficam zeradas até ela ser informada.`);
  for (const c of (b.custodias || []).filter((y) => !y.reconciliada)) q.push(`Custódia ${c.nome} (extrato de ${c.dataExtrato ? c.dataExtrato.split('-').reverse().join('/') : 'data não informada'}) não reconciliada: confirmar saldo e posições.`);
  return q;
}

/**
 * Taxa de referência por classe, do Tesouro Direto que a carta fotografou: é contra ela que a
 * sugestão de renda fixa se mede. Vértices de 1 a 7 anos (a casa prefere o curto e o intermediário),
 * dois por classe. Sem painel na carta, sem referência.
 */
export function referenciasDaCarta(painel) {
  const td = painel?.tesouroDireto;
  if (!td?.titulos?.length) return null;
  const base = Date.parse(td.data);
  const anos = (t) => (Date.parse(t.vencimento) - base) / (365.25 * 864e5);
  const pega = (re, ix) => td.titulos.filter((t) => re.test(t.titulo) && !/Juros Semestrais|Renda\+|Educa\+/.test(t.titulo) && anos(t) >= 1 && anos(t) <= 7 && fin(t.taxaCompra))
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento)).slice(0, 2)
    .map((t) => ({ titulo: `${t.titulo} ${t.vencimento.slice(0, 4)}`, indexador: ix, taxa: t.taxaCompra }));
  return {
    data: td.data, fonte: td.fonte, selic: painel?.juros?.selic?.valor ?? null,
    'RF Pós-fixada': pega(/^Tesouro Selic$/, 'CDI+'), 'RF Inflação': pega(/^Tesouro IPCA\+$/, 'IPCA+'), 'RF Pré': pega(/^Tesouro Prefixado$/, 'Pré'),
  };
}

/** Carta publicada mais recente: os pesos do motor dela são o alvo da alocação (N2 na precedência). */
export async function cartaVigente() {
  const regs = (await lerRegistros('bw:carta:')).filter((r) => /^bw:carta:\d{4}-\d{2}$/.test(r.id) && r.payload?.status === 'publicada');
  const ult = regs.sort((a, b) => b.id.localeCompare(a.id))[0];
  if (!ult) return null;
  const c = ult.payload;
  // A versão SAA da carta vai junto: a proposta mede o cliente contra as bandas e as classes DELA (10 ou 11).
  const politica = politicaDaEdicao(c);
  return { mes: c.mes, publicadaEm: c.publicadaEm, politica, classes: classesDa(politica), pesos: c.alocacao?.pesos || null, grade: (c.grade?.classes || []).map((l) => ({ classe: l.classe, score: l.score, anterior: l.anterior ?? null })), tese: String(c.tese || '').replace(/\*/g, ''), comite: c.comite || null, referencias: referenciasDaCarta(c.painel), curva: c.painel?.juros?.curvaAtual || null };
}

/**
 * Análise com as regras vigentes. O cartão "macro vigente" É a Carta Macro publicada: vale do dia
 * da publicação até o fim do mês seguinte ao da carta (a de novembro vale até 31/12). Antes desta
 * regra ele contava como vencido desde 30/06 e suspendia compra em RF e multimercados.
 */
export async function analisar(p, carta, regrasEmTeste = null) {
  const regras = regrasEmTeste || await regrasVigentes();
  const vig = Object.fromEntries(Object.entries(regras.universo?.vigencias || {}).map(([id, v]) => [id, { ...CARTOES[id], ...v }]));
  let macro = CARTOES['macro-vigente'];
  if (carta?.mes) {
    const [a, m] = carta.mes.split('-').map(Number);
    const fim = new Date(Date.UTC(a, m + 1, 0)).toISOString().slice(0, 10);
    macro = { ...macro, dataCorte: String(carta.publicadaEm || '').slice(0, 10) || null, vigenciaAte: fim, carta: carta.mes };
  }
  return analisarCarteira(p, { alvoMotor: carta?.pesos?.[p.bloco0?.perfil] || null, regras, curva: carta?.curva || null, politica: carta?.politica || null, cartoes: { ...CARTOES, ...vig, 'macro-vigente': macro } });
}

function resumo(r) {
  const p = r.payload;
  return { id: r.id.slice('bw:proposta:'.length), cliente: p.bloco0?.cliente || 'Sem nome', perfil: p.bloco0?.perfil || null, patrimonio: (p.posicoes || []).reduce((a, x) => a + (x.valor || 0), 0), selada: Boolean(p.selo), exemplo: Boolean(p.exemplo), etapa: etapaDaProposta(p), atualizadoEm: r.atualizado_em };
}

/**
 * Em que etapa a proposta está, na régua da tela (Cliente, Carteira, Diagnóstico, Reunião,
 * Apresentação), sem rodar a análise, que é cara para uma lista: sem perfil está no Cliente,
 * sem selo na Carteira, selada em R1 no Diagnóstico, e da R2 em diante na Apresentação.
 * A Reunião não se distingue do Diagnóstico sem a análise, e fica vazia na visão geral.
 */
export function etapaDaProposta(p) {
  const b = p?.bloco0 || {};
  if (p?.apresentacao) return 'apresentacao';
  if ((p?.revisao || 'R1') !== 'R1') return 'apresentacao';
  // Selada com a revisão R1: o diagnóstico está pronto e a reunião ainda não aconteceu.
  if (p?.selo) return 'diagnostico';
  if (b.cliente && b.perfil && b.perfil !== 'não_declarado') return 'carteira';
  return 'cliente';
}

async function lerProposta(id) {
  if (!RE_ID.test(id)) throw erro(400, 'Proposta inválida.');
  const r = await lerRegistro(idDe(id));
  if (!r) throw erro(404, 'Proposta não encontrada.');
  return r;
}

async function salvar(id, versao, mudar) {
  const r = await lerProposta(id);
  if (versao && r.atualizado_em !== versao) throw erro(409, 'Esta proposta foi alterada em outra sessão. Atualize a página.');
  const p = structuredClone(r.payload);
  mudar(p);
  return gravarRegistro(idDe(id), p, r.atualizado_em);
}


/**
 * Patrimônio declarado pela FONTE: a última leitura de cada custódia (ler o mesmo extrato duas vezes
 * não dobra o patrimônio), pelo total que o extrato informa ou, quando ele não traz total (print da
 * Avenue), pela soma do que foi lido nele. Total em dólar entra pelo câmbio do Bloco 0.
 */
export function patrimonioDasLeituras(p) {
  const fx = p.bloco0?.premissas?.usdBrl;
  const ultima = new Map();
  for (const l of p.leituras || []) ultima.set(l.custodia, l);
  if (!ultima.size) return;
  const totais = [...ultima.values()].map((l) => {
    const t = fin(l.totalFonte) ? l.totalFonte : l.soma;
    return l.moeda === 'USD' ? (fin(fx) && fin(t) ? t * fx : NaN) : t;
  });
  if (totais.every(fin)) { p.bloco0.patrimonioDeclarado = Math.round(totais.reduce((x, y) => x + y, 0) * 100) / 100; p.bloco0.patrimonioOrigem = 'fonte'; }
}

const gastoDa = (p) => (p.custos || []).reduce((a, x) => a + (x.usd || 0), 0);

/**
 * Agente 1 sobre UM arquivo: lê, confere e ACRESCENTA as posições (não substitui as que estão lá:
 * cada custódia chega num arquivo). A custódia entra no Bloco 0 como não reconciliada, e o selo
 * cai, porque o Bloco 1 mudou.
 */
async function lerArquivo({ id, body }) {
  const r0 = await lerProposta(id);
  if (body.versao && r0.atualizado_em !== body.versao) throw erro(409, 'Esta proposta foi alterada em outra sessão. Atualize a página.');
  const gasto = gastoDa(r0.payload);
  const teto = TETO_LEITURA_USD();
  if (gasto + PREVISAO_LEITURA_USD > teto) throw erro(402, `Esta proposta já gastou US$ ${gasto.toFixed(2).replace('.', ',')} em leitura e a próxima pode passar do teto de US$ ${teto.toFixed(2).replace('.', ',')}. Nada foi chamado. Lance o resto pela tabela ou peça para subir o teto (PRISMA_BWP_TETO_USD).`);
  const lido = await lerExtrato({ nome: String(body.nome || 'extrato'), base64: String(body.base64 || ''), semChave: !temChave(), regras: await regrasVigentes() });
  const custodia = String(body.custodia || lido.custodia || body.nome || 'Custódia').trim();
  const s = await salvar(id, r0.atualizado_em, (p) => {
    const usados = (p.posicoes || []).map((x) => Number(/^A(\d+)$/.exec(x.aid || '')?.[1] || 0));
    let n = Math.max(0, ...usados);
    const emDolar = lido.posicoes.some((x) => x.moeda === 'USD') || RE_CORRETORA_EXTERIOR.test(custodia);
    // Extrato em dólar: o número lido é o original em US$; o valor em reais sai do câmbio.
    const novas = lido.posicoes.map((x) => {
      const moeda = x.moeda || (emDolar ? 'USD' : 'BRL');
      const base = moeda === 'USD' ? { ...x, valorOriginal: x.valor, aplicadoOriginal: x.aplicado, valor: undefined, aplicado: undefined } : x;
      return sanearPosicao({ ...base, moeda, aid: `A${String(++n).padStart(2, '0')}`, custodia }, n - 1, { usdBrl: p.bloco0?.premissas?.usdBrl });
    });
    p.posicoes = [...(p.posicoes || []), ...novas];
    p.bloco0 ||= {};
    p.bloco0.custodias ||= [];
    // O que o extrato diz do titular entra só onde o consultor não preencheu: perfil impresso na
    // corretora é suitability (fonte N1), e nome só substitui o provisório.
    if (lido.perfilSuitability && (!p.bloco0.perfil || p.bloco0.perfil === 'não_declarado')) { p.bloco0.perfil = lido.perfilSuitability; p.bloco0.perfilOrigem = 'suitability_corretora'; }
    if (lido.cliente && (!p.bloco0.cliente || /^novo cliente$/i.test(p.bloco0.cliente))) p.bloco0.cliente = lido.cliente;
    if (!p.bloco0.custodias.some((c) => c.nome === custodia)) p.bloco0.custodias.push({ nome: custodia, dataExtrato: lido.dataExtrato || null, fonte: lido.tipo, reconciliada: false, moeda: emDolar ? 'USD' : 'BRL' });
    (p.leituras ||= []).push({ arquivo: body.nome, custodia, moeda: emDolar ? 'USD' : 'BRL', tipo: lido.tipo, posicoes: novas.length, soma: lido.soma, totalFonte: lido.totalFonte ?? null, delta: lido.delta, avisos: lido.avisos, perguntas: lido.perguntas, em: new Date().toISOString() });
    if (!fin(p.bloco0.patrimonioDeclarado) || p.bloco0.patrimonioOrigem === 'fonte') patrimonioDasLeituras(p);
    (p.custos ||= []).push({ etapa: `leitura ${body.nome || ''}`.trim(), modelo: lido.modelo, usd: Math.round(lido.custo * 10000) / 10000, em: new Date().toISOString() });
    if (p.selo) p.seloAnterior = p.selo;
    p.selo = null;
  });
  return { status: 200, body: { versao: s.atualizado_em, posicoes: lido.posicoes.length, custodia, avisos: lido.avisos, custo: lido.custo, gasto: gasto + lido.custo } };
}

export async function executarBwProposta({ method = 'GET', query = {}, body = {}, token = null } = {}) {
  const barrado = await barrarArea({ token, area: 'bw', usuarioDoToken, autenticacaoConfigurada });
  if (barrado) return barrado;
  const usuario = autenticacaoConfigurada() ? await usuarioDoToken(token) : null;
  const acao = query.acao || body.acao || '';
  const id = String(query.id || body.id || '');
  try {
    if (method === 'GET' && acao === 'propostas') {
      const regs = await lerRegistros('bw:proposta:');
      return { status: 200, body: { propostas: regs.map(resumo).sort((a, b) => String(b.atualizadoEm).localeCompare(String(a.atualizadoEm))), carta: await cartaVigente() } };
    }
    if (method === 'POST' && acao === 'proposta-criar') {
      const novo = randomUUID().slice(0, 8);
      const exemplo = body.exemplo === 'caso-sintetico-01';
      const base = exemplo ? structuredClone(CASO_SINTETICO_01) : { bloco0: { cliente: String(body.cliente || '').trim() || 'Novo cliente', dataAnalise: new Date().toISOString().slice(0, 10), custodias: [] }, posicoes: [] };
      delete base._aviso;
      const salvo = await gravarRegistro(idDe(novo), { ...base, exemplo, criadaEm: new Date().toISOString(), criadaPor: usuario?.email || null }, null);
      return { status: 200, body: { id: novo, versao: salvo.atualizado_em } };
    }
    if (method === 'GET' && acao === 'proposta') {
      const r = await lerProposta(id);
      const p = r.payload;
      const carta = await cartaVigente();
      const selo = seloDoBloco1(p);
      // Os agentes só rodam com o Bloco 1 selado e o selo de pé (Gate G1→2).
      const analise = p.selo && selo.status === 'FECHA' ? await analisar(p, carta) : null;
      const movimentos = analise ? movimentosPropostos(p, analise, carta) : [];
      const trocas = analise ? trocasDeterminadas(p, analise) : [];
      return { status: 200, body: { proposta: p, versao: r.atualizado_em, selo, movimentos, trocas, temChave: temChave(), gastoUsd: gastoDa(p), tetoUsd: TETO_LEITURA_USD(), perguntas: perguntasDaFase1(p), analise, carta, dominios: { classes: CLASSES, subclasses: SUBCLASSES, subclassesFii: [...SUBCLASSES_FII, SUBCLASSE_A_CONFIRMAR], tiposEmissor: TIPOS_EMISSOR, perfis: PERFIS, objetivos: OBJETIVOS } } };
    }
    if (method === 'PUT' && acao === 'proposta-bloco0') {
      const s = await salvar(id, body.versao, (p) => {
        const antes = JSON.stringify(p.posicoes || []);
        const moedaAntes = Object.fromEntries((p.bloco0?.custodias || []).map((c) => [c.nome, c.moeda || 'BRL']));
        p.bloco0 = sanearBloco0(body.bloco0 || {}, p.bloco0);
        const fx = p.bloco0.premissas?.usdBrl;
        p.posicoes = (p.posicoes || []).map((x) => {
          const c = p.bloco0.custodias?.find((y) => y.nome === x.custodia);
          // Marcar a custódia "em dólar" reinterpreta o número digitado como US$; desmarcar, como R$.
          if (c && c.moeda !== (moedaAntes[c.nome] || 'BRL')) {
            if (c.moeda === 'USD' && x.moeda !== 'USD') { x.moeda = 'USD'; x.valorOriginal = x.valor; if (fin(x.aplicado)) x.aplicadoOriginal = x.aplicado; }
            if (c.moeda === 'BRL' && x.moeda === 'USD') { x.moeda = 'BRL'; x.valor = x.valorOriginal ?? x.valor; if (fin(x.aplicadoOriginal)) x.aplicado = x.aplicadoOriginal; }
          }
          return converterMoeda({ ...x }, fx);
        });
        // Patrimônio tirado do total dos extratos acompanha o câmbio (total em dólar × USD/BRL).
        if (!fin(p.bloco0.patrimonioDeclarado) || p.bloco0.patrimonioOrigem === 'fonte') patrimonioDasLeituras(p);
        if (JSON.stringify(p.posicoes) !== antes && p.selo) { p.seloAnterior = p.selo; p.selo = null; }
      });
      return { status: 200, body: { versao: s.atualizado_em } };
    }
    if (method === 'PUT' && acao === 'proposta-posicoes') {
      const atual = (await lerProposta(id)).payload;
      const posicoes = (body.posicoes || []).map((x, i) => sanearPosicao(x, i, { usdBrl: atual.bloco0?.premissas?.usdBrl }));
      const repetidos = posicoes.map((x) => x.aid).filter((a, i, arr) => arr.indexOf(a) !== i);
      if (repetidos.length) throw erro(400, `AID repetido: ${[...new Set(repetidos)].join(', ')}.`);
      // Mexer nas posições desfaz o selo: o Bloco 1 selado é imutável (Protocolo de Dossiê, §4).
      const s = await salvar(id, body.versao, (p) => { p.posicoes = posicoes; if (p.selo) p.seloAnterior = p.selo; p.selo = null; });
      return { status: 200, body: { versao: s.atualizado_em, posicoes: posicoes.length } };
    }
    if (method === 'POST' && acao === 'proposta-selar') {
      const r = await lerProposta(id);
      const selo = seloDoBloco1(r.payload);
      if (!r.payload.posicoes?.length) throw erro(409, 'Sem posições para selar.');
      if (selo.status !== 'FECHA') throw erro(409, `SELO-1 não fecha: soma de R$ ${selo.soma.toLocaleString('pt-BR')} contra R$ ${Number(selo.declarado).toLocaleString('pt-BR')} declarados (${selo.delta.toFixed(2).replace('.', ',')}%, tolerância de 0,5%). Perguntar, não estimar.`);
      const s = await salvar(id, body.versao, (p) => { p.selo = { ...selo, em: new Date().toISOString(), por: usuario?.email || null, versao: (p.seloAnterior?.versao || 0) + 1 }; });
      return { status: 200, body: { versao: s.atualizado_em } };
    }
    if (method === 'POST' && acao === 'proposta-ler') return await lerArquivo({ id, body, fetchFn: globalThis.fetch });
    if (method === 'PUT' && acao === 'proposta-transcricao') {
      let texto = typeof body.texto === 'string' ? body.texto : '';
      if (!texto && body.base64) {
        const buf = Buffer.from(body.base64, 'base64');
        if (/\.docx$/i.test(body.nome || '')) { const { textoDoDocx } = await import('./_bw-carta.js'); texto = textoDoDocx(buf); } else texto = buf.toString('utf8');
      }
      if (texto.trim().length < 300) throw erro(400, 'A transcrição veio vazia ou curta demais.');
      const s = await salvar(id, body.versao, (p) => { p.transcricao = { nome: body.nome || 'transcrição colada', texto, em: new Date().toISOString() }; p.premissas = null; });
      return { status: 200, body: { versao: s.atualizado_em, caracteres: texto.length } };
    }
    if (method === 'POST' && acao === 'proposta-premissas') {
      if (!temChave()) throw erro(503, 'Falta a chave da Anthropic no servidor (ANTHROPIC_API_KEY).');
      const r0 = await lerProposta(id);
      if (body.versao && r0.atualizado_em !== body.versao) throw erro(409, 'Esta proposta foi alterada em outra sessão. Atualize a página.');
      if (!r0.payload.transcricao?.texto) throw erro(409, 'Envie a transcrição antes.');
      const gasto = gastoDa(r0.payload);
      if (gasto + PREVISAO_CALL_USD > TETO_LEITURA_USD()) throw erro(402, `Esta proposta já gastou US$ ${gasto.toFixed(2).replace('.', ',')} e a extração pode passar do teto de US$ ${TETO_LEITURA_USD().toFixed(2).replace('.', ',')}. Nada foi chamado.`);
      const x = await extrairPremissas({ transcricao: r0.payload.transcricao.texto, bloco0: r0.payload.bloco0, posicoes: r0.payload.posicoes });
      const s = await salvar(id, r0.atualizado_em, (p) => {
        p.premissas = x.premissas;
        (p.custos ||= []).push({ etapa: 'premissas da call', modelo: x.modelo, usd: Math.round(x.custo * 10000) / 10000, em: new Date().toISOString() });
      });
      return { status: 200, body: { versao: s.atualizado_em, premissas: x.premissas.length, aplicaveis: x.premissas.filter((pm) => !pm.recusa).length, custo: x.custo } };
    }
    if (method === 'POST' && acao === 'proposta-assistente') {
      if (!temChave()) throw erro(503, 'Assistente indisponível: falta a chave da Anthropic no servidor.');
      const dominios = { classes: CLASSES, subclasses: SUBCLASSES, tiposEmissor: TIPOS_EMISSOR, perfis: PERFIS, objetivos: OBJETIVOS };
      const r0 = id ? await lerProposta(id) : null;
      const p = r0?.payload;
      if (p) {
        const gasto = gastoDa(p);
        if (gasto + PREVISAO_ASSISTENTE_USD > TETO_LEITURA_USD()) throw erro(402, `Esta proposta já gastou US$ ${gasto.toFixed(2).replace('.', ',')} do teto de US$ ${TETO_LEITURA_USD().toFixed(2).replace('.', ',')}. Nada foi chamado.`);
      }
      const carta = p ? await cartaVigente() : null;
      const analise = p?.selo && seloDoBloco1(p).status === 'FECHA' ? await analisar(p, carta) : null;
      const x = await perguntar({ pergunta: body.pergunta, historico: body.historico, contexto: p ? contextoDaProposta(p, analise) : null, validar: (a) => (p ? validarAcaoProposta(a, p, dominios) : { ...a, recusa: 'nenhuma proposta aberta' }) });
      let versao = r0?.atualizado_em || null;
      if (p) versao = (await salvar(id, r0.atualizado_em, (q) => { (q.custos ||= []).push({ etapa: 'assistente', modelo: x.modelo, usd: Math.round(x.custo * 10000) / 10000, em: new Date().toISOString() }); })).atualizado_em;
      return { status: 200, body: { resposta: x.resposta, acoes: x.acoes, custo: x.custo, versao } };
    }
    if (method === 'POST' && acao === 'proposta-assistente-aplicar') {
      const dominios = { classes: CLASSES, subclasses: SUBCLASSES, tiposEmissor: TIPOS_EMISSOR, perfis: PERFIS, objetivos: OBJETIVOS };
      const r0 = await lerProposta(id);
      // Confere de novo no servidor: a tela manda o que a pessoa confirmou, não o que o modelo disse.
      const acoes = (body.acoes || []).map((a) => validarAcaoProposta(a, r0.payload, dominios));
      const recusadas = acoes.filter((a) => a.recusa);
      if (recusadas.length) throw erro(400, `Alteração recusada: ${recusadas.map((a) => a.recusa).join('; ')}.`);
      const s = await salvar(id, body.versao, (p) => {
        const fx = p.bloco0?.premissas?.usdBrl;
        let mexeuPosicao = false;
        const b0 = {};
        for (const a of acoes) {
          if (a.tipo === 'posicao') {
            const i = p.posicoes.findIndex((y) => y.aid === a.aid);
            const base = { ...p.posicoes[i], [a.campo]: a.valor };
            if (a.campo === 'taxaTexto') { delete base.taxa; delete base.indexador; }
            p.posicoes[i] = sanearPosicao(base, i, { usdBrl: fx });
            mexeuPosicao = true;
          }
          if (a.tipo === 'cliente') b0[a.campo] = a.campo === 'qualificado' ? /^s/i.test(a.valor) : a.campo === 'horizonteAnos' ? Number(a.valor.replace(',', '.')) : a.valor;
        }
        if (Object.keys(b0).length) p.bloco0 = sanearBloco0(b0, p.bloco0);
        // Mudou posição, o diagnóstico antigo não vale: o selo cai, como na edição pela tabela.
        if (mexeuPosicao && p.selo) { p.seloAnterior = p.selo; p.selo = null; }
        (p.historicoAssistente ||= []).push({ em: new Date().toISOString(), por: usuario?.email || null, acoes: acoes.map((a) => a.descricao) });
      });
      return { status: 200, body: { versao: s.atualizado_em, aplicadas: acoes.length } };
    }
    if (method === 'POST' && acao === 'proposta-slides') {
      if (!temChave()) throw erro(503, 'Falta a chave da Anthropic no servidor (ANTHROPIC_API_KEY).');
      const r0 = await lerProposta(id);
      const p = r0.payload;
      if (body.versao && r0.atualizado_em !== body.versao) throw erro(409, 'Esta proposta foi alterada em outra sessão. Atualize a página.');
      const carta = await cartaVigente();
      // Trava da especificação (§7.1): sem Carta Macro publicada o Agente 7 não roda.
      if (!carta?.pesos) throw erro(409, 'Sem Carta Macro publicada não há apresentação: publique a carta do mês e gere de novo.');
      if (!p.selo || seloDoBloco1(p).status !== 'FECHA') throw erro(409, 'Sele o Bloco 1 antes: a apresentação sai da análise.');
      const gasto = gastoDa(p);
      if (gasto + PREVISAO_SLIDES_USD > TETO_LEITURA_USD()) throw erro(402, `Esta proposta já gastou US$ ${gasto.toFixed(2).replace('.', ',')} e a redação pode passar do teto de US$ ${TETO_LEITURA_USD().toFixed(2).replace('.', ',')}. Nada foi chamado.`);
      const analise = await analisar(p, carta);
      const x = await redigirApresentacao({ proposta: p, analise, carta, trocas: trocasDeterminadas(p, analise), movimentos: movimentosPropostos(p, analise, carta), instrucao: (await regrasVigentes()).instrucoes?.apresentacao });
      const s = await salvar(id, r0.atualizado_em, (q) => {
        q.apresentacao = { revisao: q.revisao || 'R1', carta: carta.mes, geradaEm: new Date().toISOString(), fraseTese: x.fraseTese, slides: x.slides, conferencia: x.conferencia, modelo: x.modelo };
        (q.custos ||= []).push({ etapa: 'apresentação', modelo: x.modelo, usd: Math.round(x.custo * 10000) / 10000, em: new Date().toISOString() });
      });
      return { status: 200, body: { versao: s.atualizado_em, custo: x.custo, removidos: x.conferencia.removidos.length } };
    }
    if (method === 'PUT' && acao === 'proposta-aplicar') {
      const ids = new Set((body.ids || []).map(Number));
      let aplicadas = 0;
      const s = await salvar(id, body.versao, (p) => {
        if (!p.premissas?.length) throw erro(409, 'Não há premissas extraídas.');
        // Versão nova completa, com o histórico da anterior (especificação, §7.1: R1, R2, R3).
        const anterior = p.revisao || 'R1';
        (p.historico ||= []).push({ revisao: anterior, bloco0: structuredClone(p.bloco0), em: new Date().toISOString() });
        for (const pm of p.premissas) {
          if (!ids.has(pm.id) || pm.aplicada || pm.recusa) continue;
          const a = pm.ajuste || {};
          if (a.restricao) (p.bloco0.restricoes ||= []).push(a.restricao);
          else if (a.manter) p.bloco0.manter = [...new Set([...(p.bloco0.manter || []), ...a.manter])];
          else if (pm.campo === 'nenhum') (p.bloco0.premissasReuniao ||= []).push({ tema: pm.tema, definicao: pm.definicao });
          else Object.assign(p.bloco0, a);
          if (pm.divergencia) (p.bloco0.divergenciasCall ||= []).push(pm.divergencia);
          pm.aplicada = true; aplicadas++;
        }
        if (!aplicadas) { p.historico.pop(); throw erro(409, 'Nenhuma premissa aplicável foi selecionada.'); }
        p.revisao = `R${Number(anterior.slice(1)) + 1}`;
        p.status = 'Proposta de fechamento';
      });
      return { status: 200, body: { versao: s.atualizado_em, aplicadas } };
    }
    return { status: 400, body: { erro: 'Ação desconhecida.' } };
  } catch (e) {
    return { status: e.status || 500, body: { erro: e.message } };
  }
}
