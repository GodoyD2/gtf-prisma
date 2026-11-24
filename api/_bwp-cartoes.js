// Cartões de research da Brazil Wealth em forma de dado: é daqui que a análise de carteira tira o
// universo fechado (o que pode ser recomendado) e os parâmetros de mandato.
//
// Fonte: skill bw-analise-carteira v2 (cards/*.md, Pedro Cultrera, ago/2026). Nenhuma regra desta
// lista pode ser digitada de novo num prompt ("Especificação técnica", §4): o prompt recebe o que
// está aqui. Atualizar o cartão = trocar este arquivo, com nova data de corte e vigência.

const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const CARTOES = {
  'precedencia-antivieses': { versao: '2.0', dataCorte: null, vigenciaAte: null },
  gatilhos: { versao: '2.0', dataCorte: null, vigenciaAte: null },
  'acoes-conservadoras': { versao: '2.0', dataCorte: '2026-05-21', vigenciaAte: '2026-09-30', classes: ['RV Conservadora'] },
  'fiis-recomendados': { versao: '2.0', dataCorte: '2026-03-31', vigenciaAte: '2026-09-30', classes: ['Alternativos'] },
  offshore: { versao: '2.0', dataCorte: '2026-05-31', vigenciaAte: '2026-09-30', classes: ['RF Exterior', 'RV Exterior'] },
  'emissores-bancarios': { versao: '2.0', dataCorte: '2026-03-31', vigenciaAte: '2026-09-30', classes: ['RF Pós-fixada', 'RF Inflação', 'RF Pré'] },
  'macro-vigente': { versao: '2.0', dataCorte: '2026-04-30', vigenciaAte: '2026-06-30', classes: ['RF Pós-fixada', 'RF Inflação', 'RF Pré', 'Multimercados'] },
};

// ---------------------------------------------------------------- ações conservadoras

export const ACOES_CONSERVADORAS = [
  { ticker: 'CPLE3', empresa: 'Copel', setor: 'Utilidades', peso: 15 },
  { ticker: 'ITUB4', empresa: 'Itaú', setor: 'Financeiro', peso: 15 },
  { ticker: 'GGBR4', empresa: 'Gerdau', setor: 'Materiais', peso: 12.5 },
  { ticker: 'PETR4', empresa: 'Petrobras', setor: 'Energia', peso: 10 },
  { ticker: 'EQTL3', empresa: 'Equatorial', setor: 'Utilidades', peso: 7.5 },
  { ticker: 'ALOS3', empresa: 'Allos', setor: 'Imobiliário', peso: 7.5 },
  { ticker: 'BEEF3', empresa: 'Minerva', setor: 'Alimentos', peso: 7.5 },
  { ticker: 'PRIO3', empresa: 'Prio', setor: 'Energia', peso: 5 },
  { ticker: 'VIVT3', empresa: 'Vivo', setor: 'Telecom', peso: 5 },
  { ticker: 'AXIA7', empresa: 'Axia Energia', setor: 'Utilidades', peso: 5 },
  { ticker: 'BBSE3', empresa: 'BB Seguridade', setor: 'Financeiro', peso: 5 },
  { ticker: 'BPAC11', empresa: 'BTG Pactual', setor: 'Financeiro', peso: 5 },
];
export const MANDATO_ACOES = { capPorAcao: 15, capPorSetor: 30, minimo: 10, maximo: 15 };

// ---------------------------------------------------------------- FIIs

export const GESTORAS_FII = ['Kinea', 'BTG Pactual', 'XP Asset', 'RBR Asset', 'Pátria/Vectis', 'Vinci Partners'];
// O nome chega de vários jeitos ("BTG", "RBR", "Vectis"): casar por palavra-chave, não por igualdade.
const CHAVE_GESTORA = { kinea: 'Kinea', btg: 'BTG Pactual', xp: 'XP Asset', rbr: 'RBR Asset', patria: 'Pátria/Vectis', vectis: 'Pátria/Vectis', vinci: 'Vinci Partners' };
// Palavra que não identifica gestora: sem tirar, "Asset" casaria a XP com a RBR.
const GENERICAS = new Set(['asset', 'partners', 'pactual', 'capital', 'gestora', 'gestao', 'investimentos', 'management', 'de', 'do', 'da']);
/** Chaves de busca de uma lista de gestoras editável: as palavras próprias de cada nome. */
export function chavesDeGestoras(lista) {
  const out = {};
  for (const g of lista || []) for (const w of norm(g).split(' ')) if (w.length >= 2 && !GENERICAS.has(w)) out[w] = g;
  return out;
}
/** Gestora oficial pelo nome que chega ("BTG", "RBR", "Vectis"). `lista` é a das regras vigentes. */
export function gestoraElegivel(nome, lista = null) {
  const chaves = lista ? chavesDeGestoras(lista) : CHAVE_GESTORA;
  const palavras = norm(nome).split(' ');
  for (const [chave, oficial] of Object.entries(chaves)) if (palavras.includes(chave)) return oficial;
  return null;
}
export const FIIS_RECOMENDADOS = [
  { ticker: 'RBRR11', gestora: 'RBR Asset', sleeve: 'Papel IPCA+ high grade', peso: 20 },
  { ticker: 'KNCR11', gestora: 'Kinea', sleeve: 'Papel CDI', peso: 15 },
  { ticker: 'XPCI11', gestora: 'XP Asset', sleeve: 'Papel CDI', peso: 13 },
  { ticker: 'BTLG11', gestora: 'BTG Pactual', sleeve: 'Tijolo logística', peso: 8 },
  { ticker: 'KNSC11', gestora: 'Kinea', sleeve: 'Papel misto', peso: 7 },
  { ticker: 'XPLG11', gestora: 'XP Asset', sleeve: 'Tijolo logística', peso: 7 },
  { ticker: 'BTCI11', gestora: 'BTG Pactual', sleeve: 'Papel CDI/misto', peso: 6 },
  { ticker: 'VCJR11', gestora: 'Pátria/Vectis', sleeve: 'Papel IPCA+ premium', peso: 5 },
  { ticker: 'KNIP11', gestora: 'Kinea', sleeve: 'Papel IPCA+ (qualificados)', peso: 5, soQualificado: true },
  { ticker: 'KNRI11', gestora: 'Kinea', sleeve: 'Tijolo híbrido', peso: 5 },
  { ticker: 'XPML11', gestora: 'XP Asset', sleeve: 'Tijolo shopping', peso: 5 },
  { ticker: 'VISC11', gestora: 'Vinci Partners', sleeve: 'Tijolo shopping', peso: 4 },
];
export const FILTRO_FII = { plMinimoMM: 500, volumeMinimoMM: 1, historicoMinimoMeses: 24, concentracaoDevedorMax: 15 };
export const MANDATO_FII = { capPorFii: 20, capPorGestora: 35, minimo: 8, maximo: 15 };

// ---------------------------------------------------------------- offshore

// Veículo US-domiciliado e o substituto UCITS irlandês de acumulação do cartão.
export const SUBSTITUTO_UCITS = {
  SPY: 'CSPX', VOO: 'CSPX', IVV: 'CSPX', SPLG: 'CSPX', QQQ: 'nenhum no universo — escalar à mesa',
  VTI: 'CSPX', VEA: 'XMEU', VGK: 'XMEU', EEM: 'EIMI', VWO: 'EIMI', LQD: 'LQDE', AGG: 'AGGG', BND: 'AGGG', TLT: 'IDTL', SCHD: 'UDVD', NOBL: 'UDVD',
};
export const UNIVERSO_OFFSHORE = ['LQDE', 'AGGG', 'IDTL', 'CSPX', 'UDVD', 'XMEU', 'EIMI', 'XAIX', 'ISPY', 'LOCK', 'IUUS', 'VDET'];
export const ESTATE_TAX = { isencaoUsd: 60000, aliquotaMax: 40 };

// ---------------------------------------------------------------- emissores bancários

// Lookup do cartão (IF.data 03/2026). "Tier 1/2" do cartão entra como Tier 2: sem o dado de
// Basileia não dá para afirmar Tier 1, e Tier 2 é o lado que não esconde exposição acima do FGC.
export const TIERS = [
  [1, ['itau', 'banco do brasil', 'bb', 'caixa', 'cef', 'caixa economica federal', 'bradesco', 'santander', 'btg']],
  [2, ['safra', 'sicredi', 'sicoob', 'citibank', 'citi', 'banrisul', 'votorantim', 'bv', 'daycoval', 'pagseguro', 'pagbank', 'banco do nordeste', 'bnb', 'abc brasil', 'abc', 'c6', 'bmg', 'original', 'pine', 'mercantil']],
  [3, ['genial', 'banco paulista', 'paulista', 'arbi']],
  ['sem dados', ['brb', 'induscred']],
];
export const FGC = { tetoPorInstituicao: 250000 };

/**
 * Tier pelo lookup do cartão; fora dele, pela regra R1-R4 com o dado do IF.data, se vier. Vale a PRIMEIRA chave que
 * casar, e "Banco Caixa Geral" contém "caixa": nome de extrato ou de run passa antes por `tiersSemFalsos`
 * (api/_rf-nomes.js), como fazem a proposta (`_bwp-analise.js`) e a prateleira.
 */
export function tierDoEmissor(nome, ifdata = null, tiers = TIERS) {
  // Espaço duplo nunca: o replace de "banco" deixava "  banco  do brasil", e chave de mais de uma palavra
  // começando por "banco" não casava ("Banco do Brasil" saía sem dados até 17/11/2026).
  const n = ` ${norm(nome).replace(/\bbanco\b/g, ' banco ').replace(/\s+/g, ' ').trim()} `;
  for (const [tier, nomes] of tiers) if (nomes.some((x) => n.includes(` ${norm(x)} `))) return tier;
  if (ifdata && Number.isFinite(ifdata.basileia)) {
    if (ifdata.basileia < 11 || ifdata.imobilizacao > 50) return 3;
    if (ifdata.segmento === 'S1' || (ifdata.ativoBi >= 50 && ifdata.basileia >= 13 && ifdata.imobilizacao <= 50)) return 1;
    return 2;
  }
  return 'sem dados';
}

export const NOME_DO_CARTAO = {
  'acoes-conservadoras': 'Ações conservadoras', 'fiis-recomendados': 'FIIs recomendados', offshore: 'Offshore',
  'emissores-bancarios': 'Emissores bancários', 'macro-vigente': 'Macro vigente',
};

/*
 * Cartão vencido NUNCA bloqueia a proposta (decisão D13 do Felipe Corleta, 17/11/2026; BW-motores-v3,
 * CONTRATO-CARTOES §4): a análise usa a última versão publicada e a tela mostra um alerta ao consultor.
 * O alerta não é gatilho: não entra na Dor Primária, não muda severidade de nada e não vai ao cliente.
 * Antes (até 17/11) o cartão vencido há mais de 45 dias suspendia a compra nas classes dele (`semCompra`)
 * e disparava o T-EST-05.
 */
export function alertasDosCartoes(vigencias) {
  return vigencias.filter((v) => v.situacao !== 'vigente').map((v) => {
    const nome = NOME_DO_CARTAO[v.id] || v.id;
    const versao = `${v.versao ? `versão ${v.versao}` : 'última versão'}${v.dataCorte ? `, corte de ${v.dataCorte.split('-').reverse().join('/')}` : ''}`;
    if (v.situacao === 'ausente') return { cartao: v.id, nivel: 'alto', dias: null, texto: `Cartão ${nome} sem publicação: a proposta não nomeia ativos das classes dele, por falta de lista.` };
    const alto = v.situacao === 'vencido';
    return { cartao: v.id, nivel: alto ? 'alto' : 'atencao', dias: v.diasVencido, vigenciaAte: v.vigenciaAte, texto: `Cartão ${nome} vencido há ${v.diasVencido} ${v.diasVencido === 1 ? 'dia' : 'dias'}; a proposta usa esta versão (${versao}).${alto ? ' Pedir republicação à The Link Research.' : ''}` };
  });
}

/** Situação de cada cartão na data da análise (Protocolo de Dossiê, §5). */
export function vigenciaDosCartoes(dataAnalise, cartoes = CARTOES) {
  return Object.entries(cartoes).map(([id, c]) => {
    if (!c.vigenciaAte) return { id, ...c, situacao: 'vigente', diasVencido: 0 };
    const dias = Math.round((Date.parse(dataAnalise) - Date.parse(c.vigenciaAte)) / 864e5);
    return { id, ...c, diasVencido: Math.max(0, dias), situacao: dias <= 0 ? 'vigente' : dias <= 45 ? 'vencido-ate-45' : 'vencido' };
  });
}
