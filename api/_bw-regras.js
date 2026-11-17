// Regras do motor da Brazil Wealth como DADO: o que antes estava escrito no código (bandas, listas
// da casa, premissas de custo, tabela de tipos de ativo, instruções aos modelos) fica numa linha do
// sx_base, `bw:regras`, editável pela tela #/bw-regras e pelo Carlos, com versão e histórico.
//
// Por que assim: o Comitê e o research mudam essas regras todo mês, e cada mudança não pode
// depender de alguém abrir o código. O que muda aqui muda na próxima análise; análise e carta já
// feitas guardam a versão que usaram.
//
// Sem nada gravado, vale o PADRÃO abaixo, que é exatamente o que o código fazia (os testes rodam
// contra ele). Cada gravação passa por `validarRegras`: banda com mínimo acima do máximo, metas que
// não somam 100 e tipo de ativo sem classe são recusados com o motivo, em vez de quebrar a análise.

import { lerRegistro, gravarRegistro, lerRegistros } from './_bw-registros.js';
import { POLITICAS, POLITICA_VIGENTE, classesDa } from './_bw-motor.js';
import { CLASSES as CLASSES_11 } from '../app/js/bw-classes.js';
import { CARTOES, ACOES_CONSERVADORAS, MANDATO_ACOES, GESTORAS_FII, FIIS_RECOMENDADOS, FILTRO_FII, MANDATO_FII, SUBSTITUTO_UCITS, UNIVERSO_OFFSHORE, ESTATE_TAX, FGC, TIERS } from './_bwp-cartoes.js';

const fin = Number.isFinite;
const erro = (status, message) => Object.assign(new Error(message), { status });
// As 11 classes da Revisão 2 (classe que um tipo de ativo pode ter). As bandas de cada versão SAA trazem as
// classes dela (10 até novembro/2026): quem confere banda usa as da política, não esta lista.
export const CLASSES = CLASSES_11;
export const PERFIS = ['Conservador', 'Moderado', 'Arrojado', 'Agressivo'];
const ID = 'bw:regras';
const idDaVersao = (v) => `bw:regras:v${v}`;

// Classe que não é fixa: decidida pelo indexador (CDI = Pós, IPCA+ = Inflação, prefixado = Pré) ou
// pelo mandato do fundo (dividendos e defensivo = RV Conservadora; o resto = RV Agressiva).
export const PELA_TAXA = 'pela taxa';
export const PELO_MANDATO = 'pelo mandato';
export const REGIMES = ['Isento PF', 'Tabela regressiva', 'Come-cotas', 'Ganho de capital 15%', 'FII e Fiagro', 'Previdência', 'Exterior', 'Cripto'];

// Como cada regime funciona, para o Carlos explicar e a equipe conferir. Texto da regra geral em
// vigor em 11/2026; caso particular (fundo exclusivo, PJ, não residente) se trata à parte.
export const REGIMES_PADRAO = {
  'Isento PF': 'Pessoa física não paga IR sobre o rendimento (LCI, LCA, LCD, LIG, poupança, CRI, CRA, CPR, debênture incentivada, FI-Infra). Pessoa jurídica paga pela tabela regressiva. Na comparação com o tributado, o equivalente bruto é a taxa dividida por (1 − 15%).',
  'Tabela regressiva': 'IR sobre o rendimento no resgate ou vencimento: 22,5% até 180 dias, 20% de 181 a 360, 17,5% de 361 a 720 e 15% acima de 720 dias. IOF regressivo sobre o rendimento nos primeiros 30 dias.',
  'Come-cotas': 'Fundo aberto: antecipação de IR em maio e novembro, 15% (longo prazo) ou 20% (curto prazo) sobre o rendimento do semestre, cobrada em cotas; no resgate se completa a alíquota da tabela regressiva. A antecipação tira o rendimento que estaria rendendo, e é esse o custo que o motor estima.',
  'Ganho de capital 15%': 'Ação, ETF de ações, BDR e fundo de ações: 15% sobre o ganho (20% em day trade). Ações no mercado à vista têm isenção para vendas de até R$ 20 mil no mês; ETF e BDR não. ETF de renda fixa segue alíquota de 15% a 25% conforme o prazo médio da carteira.',
  'FII e Fiagro': 'Rendimento distribuído isento para pessoa física nas condições da lei (cotas negociadas em bolsa, número mínimo de cotistas, participação individual abaixo do limite). Ganho na venda da cota: 20%, sem isenção mensal.',
  Previdência: 'PGBL e VGBL: escolha entre tabela progressiva (até 27,5%, com 15% retido na fonte) e regressiva (35% caindo 5 pontos a cada dois anos de cada aporte, até 10% depois de 10 anos). No VGBL o IR incide só sobre o rendimento; no PGBL sobre o total, com dedução das contribuições até 12% da renda tributável na declaração completa. Não tem come-cotas.',
  Exterior: 'Aplicação financeira no exterior de pessoa física (Lei 14.754/2023): 15% ao ano sobre o rendimento realizado, apurado na declaração anual. ETF americano carrega ainda imposto sucessório dos EUA acima de US$ 60 mil, que o UCITS irlandês evita.',
  Cripto: 'Em exchange brasileira: ganho de 15% a 22,5%, com isenção para vendas de até R$ 35 mil no mês. Em exchange no exterior: regra da aplicação no exterior (15% ao ano).',
};

/**
 * Tipos de ativo do mercado brasileiro e do exterior, com a classe BW, a tributação, a garantia do
 * FGC e se é COTA (fundo, ação, ETF: sai pelo preço do dia, sem vencimento, e não conta como
 * liquidez imediata nem entra no cronograma de vencimentos). É a resposta ao "ele vai lá e joga um FIAGRO como renda
 * fixa inflação porque a XP classificou assim": a classe sai daqui, nunca da categoria da
 * corretora nem da meta do fundo. O tipo `tipo` é o que a leitura do extrato tem de escolher.
 */
export const TIPOS_PADRAO = [
  // renda fixa bancária
  { tipo: 'CDB', nome: 'Certificado de Depósito Bancário', classe: PELA_TAXA, regime: 'Tabela regressiva', fgc: true, cota: false, emissor: 'banco', aliases: 'CDB pós, CDB pré, CDB IPCA' },
  { tipo: 'RDB', nome: 'Recibo de Depósito Bancário', classe: PELA_TAXA, regime: 'Tabela regressiva', fgc: true, cota: false, emissor: 'banco' },
  { tipo: 'LCI', nome: 'Letra de Crédito Imobiliário', classe: PELA_TAXA, regime: 'Isento PF', fgc: true, cota: false, emissor: 'banco', aliases: 'LCI pós, LCI pré' },
  { tipo: 'LCA', nome: 'Letra de Crédito do Agronegócio', classe: PELA_TAXA, regime: 'Isento PF', fgc: true, cota: false, emissor: 'banco', aliases: 'LCA pós, LCA pré' },
  { tipo: 'LCD', nome: 'Letra de Crédito do Desenvolvimento', classe: PELA_TAXA, regime: 'Isento PF', fgc: true, cota: false, emissor: 'banco' },
  { tipo: 'LC', nome: 'Letra de Câmbio (financeira)', classe: PELA_TAXA, regime: 'Tabela regressiva', fgc: true, cota: false, emissor: 'financeira', aliases: 'Letra de câmbio, LC de financeira' },
  { tipo: 'Poupança', nome: 'Caderneta de poupança', classe: 'RF Pós-fixada', regime: 'Isento PF', fgc: true, cota: false, emissor: 'banco' },
  { tipo: 'LF', nome: 'Letra Financeira', classe: PELA_TAXA, regime: 'Tabela regressiva', fgc: false, cota: false, emissor: 'banco', observacao: 'Sem FGC: é dívida sênior ou subordinada do banco.', aliases: 'Letra financeira sênior, LF subordinada, LFSN, LFSC' },
  { tipo: 'LIG', nome: 'Letra Imobiliária Garantida', classe: PELA_TAXA, regime: 'Isento PF', fgc: false, cota: false, emissor: 'banco', observacao: 'Sem FGC, mas com carteira de garantia segregada.' },
  // crédito privado e público
  { tipo: 'Título público', nome: 'Tesouro Direto e títulos federais (LFT, LTN, NTN-B, NTN-F)', classe: PELA_TAXA, regime: 'Tabela regressiva', fgc: false, cota: false, emissor: 'soberano', aliases: 'Tesouro Selic, LFT, Tesouro Prefixado, LTN, NTN-F, Tesouro IPCA+, NTN-B, Tesouro Renda+, Tesouro Educa+' },
  { tipo: 'Deb', nome: 'Debênture comum', classe: PELA_TAXA, regime: 'Tabela regressiva', fgc: false, cota: false, emissor: 'empresa', credito: true, aliases: 'debênture, debênture comum, debênture simples' },
  { tipo: 'Deb incentivada', nome: 'Debênture incentivada (Lei 12.431)', classe: PELA_TAXA, regime: 'Isento PF', fgc: false, cota: false, emissor: 'empresa', credito: true, aliases: 'debênture de infraestrutura, debênture 12.431' },
  { tipo: 'CRI', nome: 'Certificado de Recebíveis Imobiliários', classe: PELA_TAXA, regime: 'Isento PF', fgc: false, cota: false, emissor: 'securitizadora', credito: true },
  { tipo: 'CRA', nome: 'Certificado de Recebíveis do Agronegócio', classe: PELA_TAXA, regime: 'Isento PF', fgc: false, cota: false, emissor: 'securitizadora', credito: true },
  { tipo: 'Nota comercial', nome: 'Nota comercial', classe: PELA_TAXA, regime: 'Tabela regressiva', fgc: false, cota: false, emissor: 'empresa', credito: true },
  { tipo: 'CPR', nome: 'Cédula de Produto Rural financeira', classe: PELA_TAXA, regime: 'Isento PF', fgc: false, cota: false, emissor: 'empresa', credito: true },
  // fundos (classes da Resolução CVM 175)
  { tipo: 'Fundo', nome: 'Fundo sem classe informada', classe: PELO_MANDATO, regime: 'Come-cotas', fgc: false, cota: true, emissor: 'gestora', observacao: 'Leitura deve trocar pelo tipo exato; sem isso a classe sai [A CONFIRMAR].' },
  { tipo: 'Fundo RF', nome: 'Fundo de renda fixa (inclui DI, referenciado e crédito privado)', classe: PELA_TAXA, regime: 'Come-cotas', fgc: false, cota: true, emissor: 'gestora', aliases: 'FIRF, FIC FIRF, renda fixa referenciado DI, fundo DI, curto prazo, crédito privado, RF simples, fundo de renda fixa livre' },
  { tipo: 'Fundo multimercado', nome: 'Fundo multimercado', classe: 'Multimercados', regime: 'Come-cotas', fgc: false, cota: true, emissor: 'gestora', aliases: 'FIM, FIC FIM, multimercado macro, long and short, multiestratégia, quantitativo' },
  { tipo: 'Fundo de ações', nome: 'Fundo de ações (FIA)', classe: PELO_MANDATO, regime: 'Ganho de capital 15%', fgc: false, cota: true, emissor: 'gestora', observacao: 'Dividendos ou defensivo: RV Conservadora; o resto: RV Agressiva.', aliases: 'FIA, FIC FIA, ações livre, small caps, dividendos, valor, índice ativo' },
  { tipo: 'Fundo cambial', nome: 'Fundo cambial', classe: 'Alternativos', regime: 'Come-cotas', fgc: false, cota: true, emissor: 'gestora', aliases: 'FIC cambial, fundo dólar, fundo euro' },
  { tipo: 'Fundo no exterior', nome: 'Fundo de investimento no exterior (FIE, BDR de fundo)', classe: PELO_MANDATO, regime: 'Exterior', fgc: false, cota: true, emissor: 'gestora', observacao: 'Ações: RV Exterior; renda fixa: RF Exterior.', aliases: 'FIE, investimento no exterior, BDR de ETF, feeder de fundo global' },
  { tipo: 'FII', nome: 'Fundo imobiliário, de papel ou de tijolo', classe: 'Fundos Imobiliários', regime: 'FII e Fiagro', fgc: false, cota: true, emissor: 'gestora', observacao: 'Sub-classe obrigatória (Tijolo, Papel High Grade, Papel High Yield, Híbrido ou FoF), só pela fonte; sem ela, [A CONFIRMAR]. Na carta de 10 classes: Tijolo em RV Conservadora; papel, híbrido e FoF em RV Agressiva.', aliases: 'fundo imobiliário, FII de papel, FII de tijolo, FII híbrido, FOF imobiliário' },
  { tipo: 'Fiagro', nome: 'Fundo do agronegócio (Fiagro), de papel ou de terra', classe: 'Fundos Imobiliários', regime: 'FII e Fiagro', fgc: false, cota: true, emissor: 'gestora', observacao: 'Sub-classe Fiagro. Nunca RF Inflação, mesmo com meta IPCA+: a cota é marcada em bolsa e o risco é de crédito agro. Na carta de 10 classes: Alternativos.', aliases: 'Fiagro-FII, Fiagro-FIDC, Fiagro-FIP, fundo do agro' },
  { tipo: 'FI-Infra', nome: 'Fundo de infraestrutura (debêntures incentivadas)', classe: 'RF Inflação', regime: 'Isento PF', fgc: false, cota: true, emissor: 'gestora', aliases: 'FIC FI-Infra, fundo incentivado de infraestrutura, ETF de debêntures incentivadas' },
  { tipo: 'FIDC', nome: 'Fundo de direitos creditórios', classe: PELA_TAXA, regime: 'Tabela regressiva', fgc: false, cota: true, emissor: 'FIDC', credito: true, aliases: 'FIC FIDC, fundo de recebíveis' },
  { tipo: 'FIP', nome: 'Fundo de participações (private equity)', classe: 'Alternativos', regime: 'Ganho de capital 15%', fgc: false, cota: false, emissor: 'gestora', aliases: 'FIC FIP, private equity, venture capital' },
  { tipo: 'ETF', nome: 'ETF (renda fixa ou ações, Brasil ou exterior)', classe: PELO_MANDATO, regime: 'Ganho de capital 15%', fgc: false, cota: true, emissor: 'gestora', observacao: 'Ações Brasil: pelo mandato; renda fixa: pela taxa; exterior: RV ou RF Exterior.', aliases: 'fundo de índice, ETF de ações, ETF de renda fixa' },
  // renda variável
  { tipo: 'Ação', nome: 'Ação brasileira', classe: PELO_MANDATO, regime: 'Ganho de capital 15%', fgc: false, cota: true, emissor: 'empresa', observacao: 'RV Conservadora (universo da casa); small cap evidente em RV Agressiva.' },
  { tipo: 'BDR', nome: 'BDR de ação estrangeira', classe: 'RV Exterior', regime: 'Ganho de capital 15%', fgc: false, cota: true, emissor: 'empresa' },
  { tipo: 'Ação exterior', nome: 'Ação ou REIT no exterior', classe: 'RV Exterior', regime: 'Exterior', fgc: false, cota: true, emissor: 'empresa' },
  { tipo: 'Bond', nome: 'Bond, Treasury e money market em dólar', classe: 'RF Exterior', regime: 'Exterior', fgc: false, cota: false, emissor: 'empresa' },
  // demais
  { tipo: 'Prev', nome: 'Previdência (PGBL ou VGBL), qualquer fundo por trás', classe: 'Previdência', regime: 'Previdência', fgc: false, cota: true, emissor: 'gestora', aliases: 'PGBL, VGBL, fundo previdenciário, FIE previdência' },
  { tipo: 'COE', nome: 'Certificado de Operações Estruturadas', classe: 'Alternativos', regime: 'Tabela regressiva', fgc: true, cota: false, emissor: 'banco', observacao: 'Nunca conservador.', aliases: 'certificado de operações estruturadas, nota com capital protegido no Brasil' },
  { tipo: 'Nota estruturada', nome: 'Nota estruturada no exterior', classe: 'Alternativos', regime: 'Exterior', fgc: false, cota: false, emissor: 'banco' },
  { tipo: 'Cripto', nome: 'Criptoativo ou ETF de cripto', classe: 'Alternativos', regime: 'Cripto', fgc: false, cota: true, emissor: 'n_a', aliases: 'bitcoin, ether, ETF de cripto, stablecoin' },
  { tipo: 'Ouro', nome: 'Ouro físico ou contrato de ouro', classe: 'Alternativos', regime: 'Ganho de capital 15%', fgc: false, cota: true, emissor: 'n_a' },
  { tipo: 'Derivativo', nome: 'Opção, termo ou futuro', classe: 'Alternativos', regime: 'Ganho de capital 15%', fgc: false, cota: true, emissor: 'n_a', observacao: 'Sempre [A CONFIRMAR]: a posição depende do ativo de referência.' },
  { tipo: 'Outro', nome: 'Ativo que não encaixa', classe: 'Alternativos', regime: 'Tabela regressiva', fgc: false, cota: false, emissor: 'n_a', observacao: 'Entra com [NÃO IDENTIFICADO]. Nunca classificar por semelhança de nome.' },
];

const copia = (x) => JSON.parse(JSON.stringify(x));

/** Regras de hoje, tiradas do código. É o que vale sem nada gravado. */
export function regrasPadrao() {
  return copia({
    versao: 0,
    // A vigente do saa.json (Revisão 2, 11 classes). As bandas de mandato da skill v2 deixaram de existir
    // (decisão D3, 12/11/2026): a proposta usa a SAA da versão da carta em que se apoia.
    politicaSaa: { id: POLITICA_VIGENTE, bandas: POLITICAS[POLITICA_VIGENTE], classes: classesDa(POLITICA_VIGENTE) },
    mandato: {
      reservaMinima: { Conservador: 15, Moderado: 10, Arrojado: 8, Agressivo: 8 },
    },
    custos: {
      spreadBalcao: 0.6, corretagemRV: 0.3, spreadCoe: [3, 6], spreadCoeCentral: 4, comeCotas: [0.3, 0.6],
      taxaBw: { aliquotaAnual: 0.5, pisoMensal: 600 },
      // Parte da taxa de administração devolvida ao distribuidor (rebate), em fração: 0,4 = 40%.
      // Sem valor (null) o motor não estima: é número da casa, a preencher em Regras. Usado quando
      // o extrato não traz o rebate da posição; é o que dá a comissão embutida do modelo atual.
      rebateSobreTaxaAdm: { 'Fundo RF': null, 'Fundo multimercado': null, 'Fundo de ações': null, 'Fundo cambial': null, 'Fundo no exterior': null, Fundo: null, Prev: null },
    },
    garantias: { fgcPorInstituicao: FGC.tetoPorInstituicao, estateTax: ESTATE_TAX },
    universo: {
      vigencias: Object.fromEntries(Object.entries(CARTOES).filter(([id]) => id !== 'macro-vigente').map(([id, c]) => [id, { dataCorte: c.dataCorte, vigenciaAte: c.vigenciaAte, classes: c.classes || [] }])),
      acoesConservadoras: ACOES_CONSERVADORAS, mandatoAcoes: MANDATO_ACOES,
      gestorasFii: GESTORAS_FII, fiisRecomendados: FIIS_RECOMENDADOS, filtroFii: FILTRO_FII, mandatoFii: MANDATO_FII,
      offshore: UNIVERSO_OFFSHORE, substitutosUcits: SUBSTITUTO_UCITS,
      emissores: TIERS.map(([tier, nomes]) => ({ tier, nomes })),
    },
    tipos: TIPOS_PADRAO,
    regimes: REGIMES_PADRAO,
    instrucoes: { leitura: '', apresentacao: '', carta: '', carlos: '' },
  });
}

/**
 * Confere as regras. `problemas` impedem gravar; `avisos` gravam e aparecem na tela. Metas da SAA que não
 * somam 100% são aviso, não trava: os alvos do Arrojado somam 104,5% nas três versões do saa.json e a
 * tabela fica assim, o motor normaliza (decisão D2, REGRAS-DA-CASA §4.2).
 */
export function conferirRegras(r) {
  const p = [];
  const avisos = [];
  // As classes da política (10 ou 11), na ordem dela; sem a lista gravada, a da versão do saa.json.
  let classesSaa = CLASSES;
  try { classesSaa = classesDa(r.politicaSaa); } catch { p.push('SAA: política sem bandas.'); }
  PERFIS.forEach((perfil, k) => {
    let soma = 0;
    classesSaa.forEach((cl) => {
      const f = r.politicaSaa?.bandas?.[cl]?.[k];
      if (!Array.isArray(f) || f.length !== 3 || !f.every(fin)) { p.push(`SAA · ${perfil} · ${cl}: banda precisa de mínimo, meta e máximo.`); return; }
      const [mn, alvo, mx] = f;
      if (mn < 0 || mx > 100 || mn > alvo || alvo > mx) p.push(`SAA · ${perfil} · ${cl}: mínimo ${mn}, meta ${alvo} e máximo ${mx} fora de ordem.`);
      soma += alvo;
    });
    if (Math.abs(soma - 100) > 0.001) avisos.push(`SAA · ${perfil}: as metas somam ${String(Math.round(soma * 100) / 100).replace('.', ',')}%. O motor normaliza.`);
  });
  for (const perfil of PERFIS) if (!fin(r.mandato?.reservaMinima?.[perfil]) || r.mandato.reservaMinima[perfil] < 0 || r.mandato.reservaMinima[perfil] > 100) p.push(`Reserva mínima do ${perfil} fora de 0 a 100%.`);
  const c = r.custos || {};
  for (const k of ['spreadBalcao', 'corretagemRV', 'spreadCoeCentral']) if (!fin(c[k]) || c[k] < 0 || c[k] > 20) p.push(`Custo "${k}" fora de 0 a 20%.`);
  if (!fin(c.taxaBw?.aliquotaAnual) || c.taxaBw.aliquotaAnual < 0 || c.taxaBw.aliquotaAnual > 5) p.push('Taxa da BW fora de 0 a 5% ao ano.');
  if (!fin(c.taxaBw?.pisoMensal) || c.taxaBw.pisoMensal < 0) p.push('Mínimo mensal da taxa da BW inválido.');
  if (!fin(r.garantias?.fgcPorInstituicao) || r.garantias.fgcPorInstituicao <= 0) p.push('Teto do FGC inválido.');
  const u = r.universo || {};
  const soma = (l) => Math.round((l || []).reduce((s, x) => s + (Number(x.peso) || 0), 0) * 100) / 100;
  if (soma(u.acoesConservadoras) !== 100) p.push(`Pesos das ações conservadoras somam ${soma(u.acoesConservadoras)}%, e precisam somar 100%.`);
  if (soma(u.fiisRecomendados) !== 100) p.push(`Pesos dos FIIs recomendados somam ${soma(u.fiisRecomendados)}%, e precisam somar 100%.`);
  for (const x of [...(u.acoesConservadoras || []), ...(u.fiisRecomendados || [])]) if (!/^[A-Z0-9]{4,7}$/.test(String(x.ticker || ''))) p.push(`Ticker "${x.ticker}" inválido nas listas da casa.`);
  for (const [id, v] of Object.entries(u.vigencias || {})) for (const k of ['dataCorte', 'vigenciaAte']) if (v[k] && !/^\d{4}-\d{2}-\d{2}$/.test(v[k])) p.push(`Cartão ${id}: ${k} no formato AAAA-MM-DD.`);
  const tipos = new Set();
  for (const t of r.tipos || []) {
    if (!t.tipo) { p.push('Tipo de ativo sem nome.'); continue; }
    if (tipos.has(t.tipo)) p.push(`Tipo de ativo repetido: ${t.tipo}.`);
    tipos.add(t.tipo);
    if (![...CLASSES, PELA_TAXA, PELO_MANDATO].includes(t.classe)) p.push(`${t.tipo}: classe "${t.classe}" não é uma das 11 classes BW, nem "pela taxa", nem "pelo mandato".`);
    if (!REGIMES.includes(t.regime)) p.push(`${t.tipo}: tributação "${t.regime}" desconhecida.`);
  }
  for (const obrig of ['Outro', 'Prev', 'FII']) if (!tipos.has(obrig)) p.push(`O tipo "${obrig}" não pode sair da tabela.`);
  return { problemas: p, avisos };
}
export const validarRegras = (r) => conferirRegras(r).problemas;

let memoria = null;
let lidoEm = 0;
/** Regras vigentes: as gravadas, ou o padrão. Trinta segundos de memória por instância. */
export async function regrasVigentes() {
  if (memoria && Date.now() - lidoEm < 30000) return memoria;
  const reg = await lerRegistro(ID).catch(() => null);
  const padrao = regrasPadrao();
  // Campo novo do padrão que a versão gravada ainda não tem entra com o valor padrão.
  memoria = reg?.payload?.regras ? { ...padrao, ...reg.payload.regras, versao: reg.payload.versao, atualizadoEm: reg.atualizado_em, atualizadoPor: reg.payload.por || null } : padrao;
  memoria = normalizarRegras(memoria, padrao);
  lidoEm = Date.now();
  return memoria;
}
export function esquecerRegras() { memoria = null; lidoEm = 0; }

/**
 * Regras gravadas antes de 17/11/2026: a política SAA sem a lista de classes é de 10 classes (a 2026 ou uma
 * edição dela) e não serve de vigente para carta de 11; vale a do saa.json. As bandas de mandato saíram
 * (D3) e não voltam pela versão gravada.
 */
export function normalizarRegras(r, padrao = regrasPadrao()) {
  const out = { ...r };
  if (!Array.isArray(out.politicaSaa?.classes)) out.politicaSaa = padrao.politicaSaa;
  if (out.mandato?.bandas) { out.mandato = { ...out.mandato }; delete out.mandato.bandas; }
  return out;
}

/** Grava uma versão nova. A anterior fica em `bw:regras:v<n>`, inteira, para comparar e voltar. */
export async function gravarRegras({ regras, versaoLida, por = null, motivo = '' }) {
  const problemas = validarRegras(regras);
  if (problemas.length) throw Object.assign(erro(400, `Regras recusadas: ${problemas.slice(0, 6).join(' ')}${problemas.length > 6 ? ` E mais ${problemas.length - 6}.` : ''}`), { problemas });
  const atual = await lerRegistro(ID);
  if ((atual?.payload?.versao || 0) !== (versaoLida || 0)) throw erro(409, 'As regras foram alteradas por outra pessoa enquanto você editava. Recarregue e refaça a mudança.');
  const versao = (atual?.payload?.versao || 0) + 1;
  const limpo = normalizarRegras(copia(regras));
  for (const k of ['versao', 'atualizadoEm', 'atualizadoPor']) delete limpo[k];
  // Política SAA editada vira id novo: carta já feita guarda as bandas que usou, e a nova não a altera.
  if (JSON.stringify(limpo.politicaSaa?.bandas) !== JSON.stringify(normalizarRegras(atual?.payload?.regras || regrasPadrao()).politicaSaa?.bandas)) limpo.politicaSaa.id = `regras-v${versao}`;
  const registro = { versao, regras: limpo, por, motivo: String(motivo || '').slice(0, 300), em: new Date().toISOString() };
  await gravarRegistro(idDaVersao(versao), registro, null);
  const salvo = await gravarRegistro(ID, registro, atual?.atualizado_em ?? null);
  esquecerRegras();
  return { versao, atualizadoEm: salvo.atualizado_em };
}

/** Histórico das versões: quem, quando, por quê e o que mudou contra a anterior. */
export async function historicoDasRegras() {
  const regs = (await lerRegistros('bw:regras:v')).map((r) => r.payload).filter(Boolean).sort((a, b) => b.versao - a.versao);
  return regs.map((r, i) => ({ versao: r.versao, em: r.em, por: r.por, motivo: r.motivo, mudou: diferencas(regs[i + 1]?.regras || regrasPadrao(), r.regras) }));
}

/** Caminhos que mudaram entre duas versões, em texto curto ("custos.spreadBalcao: 0,6 → 0,5"). */
export function diferencas(a, b, caminho = '', out = []) {
  if (out.length > 40) return out;
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  const objeto = (x) => x && typeof x === 'object' && !Array.isArray(x);
  if (objeto(a) && objeto(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diferencas(a[k], b[k], caminho ? `${caminho}.${k}` : k, out);
    return out;
  }
  const curto = (x) => { const t = JSON.stringify(x); return t === undefined ? '–' : t.length > 80 ? `${t.slice(0, 80)}…` : t; };
  out.push(`${caminho}: ${curto(a)} → ${curto(b)}`);
  return out;
}

/** Tabela de tipos em texto, para os prompts (leitura do extrato e Carlos). */
export function tiposEmTexto(tipos) {
  return tipos.map((t) => `- ${t.tipo} (${t.nome}${t.aliases ? `; também chamado ${t.aliases}` : ''}): classe ${t.classe}; ${t.regime}; ${t.fgc ? 'com FGC' : 'sem FGC'}; ${t.cota ? 'cota ou ação, sai pelo preço do dia' : 'título com vencimento'}${t.observacao ? `. ${t.observacao}` : ''}`).join('\n');
}

/**
 * Mudança pontual pedida em conversa (Carlos): um caminho das regras e o valor novo, em texto.
 * Só muda folha que já existe, no mesmo tipo (número, texto, sim/não, lista de textos), e a regra
 * inteira passa de novo pela conferência. Devolve as regras novas e a frase do que muda, ou a recusa.
 */
export function aplicarCaminho(regras, caminho, valorTexto) {
  const ks = String(caminho || '').split('.').filter(Boolean);
  if (!ks.length || ['versao', 'atualizadoEm', 'atualizadoPor'].includes(ks[0])) return { recusa: `caminho "${caminho}" não é uma regra` };
  const nova = copia(regras);
  let pai = nova;
  for (const k of ks.slice(0, -1)) { pai = pai?.[k]; if (pai === undefined || pai === null || typeof pai !== 'object') return { recusa: `a regra "${caminho}" não existe` }; }
  const folha = ks.at(-1);
  if (!(folha in pai)) return { recusa: `a regra "${caminho}" não existe` };
  const antes = pai[folha];
  const t = String(valorTexto ?? '').trim();
  let depois;
  if (typeof antes === 'number' || antes === null) {
    // "0,5", "0.5", "250.000" e "0,5%": vírgula é decimal; ponto antes de três dígitos é milhar.
    const limpo = t.replace(/%|R\$|\s/g, '');
    const n = /^-?[\d.]+(,\d+)?$/.test(limpo) ? Number(limpo.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) : NaN;
    if (!fin(n)) return { recusa: `"${valorTexto}" não é número` };
    depois = n;
  } else if (typeof antes === 'boolean') depois = /^(s|sim|true|1)$/i.test(t);
  else if (Array.isArray(antes) && antes.every((x) => typeof x === 'string')) depois = t.split(/[\n;,]+/).map((x) => x.trim()).filter(Boolean);
  else if (typeof antes === 'string') depois = t;
  else return { recusa: `"${caminho}" é um grupo de regras; peça a mudança de um item dele` };
  pai[folha] = depois;
  const { problemas } = conferirRegras(nova);
  if (problemas.length) return { recusa: problemas[0] };
  return { regras: nova, descricao: `Regra ${caminho}: ${JSON.stringify(antes)} para ${JSON.stringify(depois)}` };
}

/** Resumo das regras para o Carlos responder "como o motor faz X" com o que está gravado. */
export function regrasEmTexto(r) {
  const classesSaa = (() => { try { return classesDa(r.politicaSaa); } catch { return CLASSES; } })();
  const b = (bandas) => PERFIS.map((p, k) => `${p}: ${classesSaa.map((cl) => `${cl} ${(bandas[cl]?.[k] || []).join('/')}`).join('; ')}`).join('\n');
  return [
    `VERSÃO DAS REGRAS: ${r.versao || 0}${r.atualizadoPor ? ` (por ${r.atualizadoPor})` : ' (padrão)'}`,
    `BANDAS SAA DA CARTA E DA PROPOSTA (régua única desde 12/11/2026; política ${r.politicaSaa.id}, ${classesSaa.length} classes, mín/meta/máx; caminho politicaSaa.bandas.<classe>.<índice do perfil 0 a 3>.<0 mín, 1 meta, 2 máx>). Cada carta grava a versão que usou; a proposta usa a da carta em que se apoia (a de novembro/2026 tem 10 classes, versão 2026-11-04). As metas do Arrojado somam 104,5% e o motor normaliza:\n${b(r.politicaSaa.bandas)}`,
    `RESERVA MÍNIMA (mandato.reservaMinima.<perfil>): ${JSON.stringify(r.mandato.reservaMinima)}`,
    `CUSTOS (custos.*): ${JSON.stringify(r.custos)}`,
    `GARANTIAS (garantias.*): ${JSON.stringify(r.garantias)}`,
    `VALIDADE DOS CARTÕES (universo.vigencias.<id>.vigenciaAte): ${JSON.stringify(r.universo.vigencias)}`,
    `AÇÕES CONSERVADORAS: ${r.universo.acoesConservadoras.map((a) => `${a.ticker} ${a.peso}%`).join(', ')}`,
    `FIIs RECOMENDADOS: ${r.universo.fiisRecomendados.map((a) => `${a.ticker} ${a.peso}%`).join(', ')}; gestoras elegíveis (universo.gestorasFii): ${r.universo.gestorasFii.join(', ')}`,
    `OFFSHORE (universo.offshore): ${r.universo.offshore.join(', ')}; substitutos: ${JSON.stringify(r.universo.substitutosUcits)}`,
    `EMISSORES (universo.emissores.<i>.nomes): ${r.universo.emissores.map((e, i) => `[${i}] tier ${e.tier}: ${e.nomes.join(', ')}`).join(' | ')}`,
    `TIPOS DE ATIVO (tipos.<i>.<campo>):\n${r.tipos.map((t, i) => `[${i}] ${t.tipo} (${t.nome}${t.aliases ? `; também chamado: ${t.aliases}` : ''}): classe ${t.classe}; ${t.regime}; ${t.fgc ? 'com FGC' : 'sem FGC'}; ${t.cota ? 'cota' : 'título'}${t.credito ? '; crédito privado' : ''}${t.observacao ? `. ${t.observacao}` : ''}`).join('\n')}`,
    `COMO CADA REGIME DE TRIBUTAÇÃO FUNCIONA (regimes.<regime>):\n${Object.entries(r.regimes || REGIMES_PADRAO).map(([k, v]) => `- ${k}: ${v}`).join('\n')}`,
    `REBATE ESTIMADO SOBRE A TAXA DE ADMINISTRAÇÃO (custos.rebateSobreTaxaAdm.<tipo>, fração; null = não definido, o motor não estima): ${JSON.stringify(r.custos.rebateSobreTaxaAdm || {})}`,
    `DECISÕES DO MOTOR SOBRE CADA POSIÇÃO (em código; os números vêm das regras acima):
- Renda fixa de banco: Tier 1 e 2 se mantêm; acima da garantia do FGC por instituição, o excedente é alerta (prioridade máxima no Tier 2, atenção no Tier 1) e a proposta reduz até o teto. Tier 3 (fora do filtro de solvência): prioridade máxima, a proposta manda VENDER e trocar por CDB de primeira linha ou título público. Banco fora da lista ("sem dados"): prioridade alta, não se compra mais dele até alguém classificar; nunca se infere o tier pela marca.
- Crédito privado sem FGC (CRI, CRA, debênture, FIDC, nota comercial): emissor fora do universo bancário é alerta; prazo acima de 24 meses sem rating é prioridade alta; saldo abaixo do aplicado sem resgate é prioridade máxima.
- Ação: no universo conservador, mantém; fora, migra para o universo (troca); acima de 15% por ação ou 30% por setor da parcela de ações, reduz.
- FII: gestora fora das elegíveis ou reprovado no filtro estrutural, troca por FII da carteira recomendada na mesma estratégia; acima de 20% por FII ou 35% por gestora, reduz.
- Exterior: veículo americano (ETF dos EUA) troca pelo UCITS irlandês substituto, por imposto sucessório e tributação; sem substituto, decide com a mesa.
- COE: não renova no vencimento. Multimercado e previdência: mantidos até o teto da banda; só o excesso sai.
- Cartão de universo vencido não suspende compra (decisão de 17/11/2026): a proposta usa a última versão publicada e mostra um alerta ao consultor (alto depois de 45 dias, com o pedido de republicação à The Link Research). O alerta não é gatilho e não vai ao cliente. RV Agressiva não tem universo: compra a definir com a mesa.`,
    `CASHBACK DA TROCA DO MODELO COMISSIONADO PELA TAXA FIXA (a análise de cada proposta já faz esta conta):
- Custo atual estimado = soma das linhas de custo da carteira: taxa de administração informada, spread de balcão sobre CDB (custos.spreadBalcao), corretagem e custódia de RV (custos.corretagemRV), spread do COE amortizado no prazo (custos.spreadCoeCentral) e o rebate quando ele não está dentro da taxa de administração.
- Comissão embutida (o que o distribuidor recebe e o cliente não vê) = rebate informado no extrato ou, sem ele, taxa de administração × custos.rebateSobreTaxaAdm do tipo. Sem a premissa da casa, só entra o rebate informado.
- Custo na BW = taxa BW (custos.taxaBw), com o piso mensal.
- Economia estimada = custo atual estimado − taxa BW, e a comissão embutida é a parte dela que o cliente deixa de pagar ao distribuidor. Tudo com premissa sai marcado como estimativa na proposta.`,
    `SPREAD DE RENDA FIXA CONTRA A REFERÊNCIA (calculado na análise de cada proposta, quando há Carta publicada com a curva):
- % do CDI: spread = taxa − 100% do CDI. CDI +: spread = a taxa sobre o CDI.
- IPCA+: taxa contratada − juro real da curva IPCA (ANBIMA) no prazo que falta. Prefixado: taxa − curva pré no prazo.
- Isento para PF: compara-se o equivalente bruto (taxa ÷ (1 − 15%)) em % do CDI e prefixado.
- Spread negativo = o produto paga menos que o título público de mesmo prazo. O "spread de balcão" de custos.spreadBalcao é outra coisa: premissa do que o banco ganha na distribuição.`,
    `INSTRUÇÕES (instrucoes.leitura, .apresentacao, .carta, .carlos): ${JSON.stringify(r.instrucoes)}`,
  ].join('\n\n');
}
