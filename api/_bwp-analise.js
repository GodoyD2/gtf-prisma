// Análise de carteira da Brazil Wealth: os agentes determinísticos (2 Tributação, 3 Liquidez,
// 4 Alocação, 5 Custos, 6 Produtos), o catálogo de gatilhos e a Dor Primária.
//
// Fonte: skill bw-analise-carteira v2 e os documentos da casa (Protocolo de Dossiê, Catálogo de
// Gatilhos, Precedência e Anti-vieses, Caso Sintético 01), ago/2026, e a "Especificação técnica"
// do Felipe (04/11/2026), §7. A regra da especificação é a desta implementação: "regra de negócio
// determinística vive em código; o LLM só faz o que exige linguagem". Nada aqui chama a API.
//
// Entrada: o dossiê com o Bloco 0 (identidade) e o Bloco 1 (posições seladas, uma por AID).
// Saída: Blocos 2 a 7. O Bloco 1 não é alterado: discordância vira registro no Bloco 8.
//
// Testado contra o Caso Sintético 01 e a Variante B (tests/bw-proposta.test.mjs).

import { CARTOES, gestoraElegivel, tierDoEmissor as tierPelaLista, vigenciaDosCartoes, alertasDosCartoes } from './_bwp-cartoes.js';
import { regrasPadrao, PELA_TAXA } from './_bw-regras.js';
import { tiersSemFalsos } from './_rf-nomes.js';
import { versaoDa } from './_bw-motor.js';
import { politicaDoMes } from './_saa.js';
import { CLASSES as CLASSES_11, classeNaVersao, eFundoImobiliario } from '../app/js/bw-classes.js';

const fin = Number.isFinite;
const r2 = (v) => Math.round(v * 100) / 100;
const br = (v) => String(r2(v)).replace('.', ',');
// Classes que uma posição pode ter (as 11 da Revisão 2). A análise usa as da versão SAA da carta em que a
// proposta se apoia (10 até novembro/2026), e fundo imobiliário muda de classe com ela (classeNaVersao).
export const CLASSES = CLASSES_11;
const CLASSES_RF = ['RF Pós-fixada', 'RF Inflação', 'RF Pré', 'RF Exterior'];
const CLASSES_RV = ['RV Conservadora', 'RV Agressiva', 'RV Exterior'];

// Uma régua só (decisão D3, 12/11/2026): os gatilhos T-ALO usam a banda SAA do perfil, na versão da carta
// usada. As bandas de mandato da skill v2 (BANDAS_MANDATO) saíram do código.
export const RESERVA_MINIMA = { Conservador: 15, Moderado: 10, Arrojado: 8, Agressivo: 8 };
export const TAXA_BW = { aliquotaAnual: 0.5, pisoMensal: 600 };
// Premissas de custo implícito (SKILL.md §Agente 5). Toda cifra que usa uma delas sai [ESTIMATIVA].
export const PREMISSAS_CUSTO = { spreadBalcao: 0.6, corretagemRV: 0.3, spreadCoe: [3, 6], spreadCoeCentral: 4, comeCotas: [0.3, 0.6] };

// Regras em uso na análise corrente: as vigentes (api/_bw-regras.js) ou o padrão. Trocadas no
// começo de `analisarCarteira`, que é síncrona: nenhuma outra análise roda no meio dela.
function indexar(r) {
  const tipos = Object.fromEntries((r.tipos || []).map((t) => [t.tipo, t]));
  const com = (f) => (r.tipos || []).filter(f).map((t) => t.tipo);
  return {
    ...r, tipos,
    reservaMinima: r.mandato.reservaMinima,
    taxaBw: r.custos.taxaBw, custos: r.custos, fgcTeto: r.garantias.fgcPorInstituicao, estateTax: r.garantias.estateTax,
    acoes: r.universo.acoesConservadoras, mandatoAcoes: r.universo.mandatoAcoes,
    gestoras: r.universo.gestorasFii, fiis: r.universo.fiisRecomendados, filtroFii: r.universo.filtroFii, mandatoFii: r.universo.mandatoFii,
    substitutos: r.universo.substitutosUcits, tiers: (r.universo.emissores || []).map((e) => [e.tier, e.nomes]),
    // Renda fixa de banco (passa pelo cartão de emissores) e, dela, o que o FGC cobre.
    bancaria: com((t) => t.emissor === 'banco' && t.classe === PELA_TAXA),
    comFgc: com((t) => t.emissor === 'banco' && t.classe === PELA_TAXA && t.fgc),
    isentoPF: com((t) => t.regime === 'Isento PF' || t.regime === 'FII e Fiagro'),
    creditoSemFgc: com((t) => t.credito && !t.fgc),
    cota: com((t) => t.cota && t.tipo !== 'Prev'),
  };
}
let R = indexar(regrasPadrao());
// A lista da casa devolve a PRIMEIRA chave que aparece no nome, e "Banco Caixa Geral Brasil" (Ágora) contém "caixa", a
// chave da Caixa Econômica: saía Tier 1 até 24/11/2026 (aval do dono). `tiersSemFalsos` tira a chave que não vale para
// aquele nome, à mão, e é a mesma lista da prateleira (#/bw-rf): as duas dizem o mesmo do mesmo banco.
export const tierDoEmissor = (nome, ifdata = null) => tierPelaLista(nome, ifdata, tiersSemFalsos(nome, R.tiers));

const ORDEM_CANONICA = ['T-CRED', 'T-TRIB', 'T-LIQ', 'T-FEE', 'T-ALO', 'T-PROD', 'T-EST'];
const PROMOCAO = { renda: 'T-LIQ', preservacao: 'T-PROD', crescimento: 'T-ALO', sucessao: 'T-TRIB', evento: 'T-LIQ', reducao_custo: 'T-FEE' };
const PESO_SEV = { C: 4, A: 3, M: 2, I: 1 };
// Conjuntos por tipo de ativo saem da tabela de tipos das regras (R.bancaria, R.comFgc, R.isentoPF,
// R.creditoSemFgc, R.cota). Crédito privado sem FGC é o que T-CRED-06 olha.

const temFlag = (p, f) => (p.flags || []).includes(f);
const naoIdentificado = (p) => temFlag(p, '[NÃO IDENTIFICADO]');

/** Vencimento "AAAA-MM" vale o dia 1 do mês: o cronograma conta o mês inteiro como disponível. */
function dataDoVencimento(v) {
  if (!v || v === 'n_a' || v === 'perpetuo') return null;
  return /^\d{4}-\d{2}$/.test(v) ? `${v}-01` : v;
}
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const mesesEntre = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
const diasDeLiquidez = (l) => { const m = /^D\+(\d+)$/.exec(l || ''); return m ? Number(m[1]) : null; };

// ================================================================ Agente 2 · Tributação

function regimeTributario(p, titularidade) {
  if (p.classe === 'Previdência') return 'Previdência';
  if (p.domicilio && p.domicilio !== 'BR') return 'Exterior';
  if (titularidade === 'PF' && R.isentoPF.includes(p.subclasse)) return 'Isento';
  // O resto pela tabela de tipos: fundo aberto tem come-cotas, ação, ETF, FIP, ouro e cripto têm
  // ganho de capital; o que não está na tabela, tabela regressiva.
  const regime = R.tipos[p.subclasse]?.regime;
  if (regime === 'Come-cotas') return 'Come-cotas';
  if (['Ganho de capital 15%', 'Cripto'].includes(regime) || p.subclasse === 'Ação' || p.subclasse === 'ETF') return 'Ganho de capital';
  return 'Regressiva';
}

function agenteTributacao(d, ctx) {
  const pl = ctx.pl;
  const titularidade = d.bloco0.titularidade === 'não_declarado' ? 'PF' : d.bloco0.titularidade;
  const porAid = d.posicoes.map((p) => ({ aid: p.aid, regime: regimeTributario(p, titularidade) }));
  const isento = d.posicoes.filter((p, i) => porAid[i].regime === 'Isento').reduce((a, p) => a + p.valor, 0);
  const rfTributada = d.posicoes.filter((p, i) => CLASSES_RF.includes(p.classe) && porAid[i].regime === 'Regressiva').reduce((a, p) => a + p.valor, 0);
  // FGC: soma por instituição bancária e por CPF. Financeira, securitizadora e FIDC ficam fora (AV-08).
  const porInstituicao = new Map();
  for (const p of d.posicoes) {
    if (p.emissorTipo !== 'banco' || !R.comFgc.includes(p.subclasse)) continue;
    const tier = tierDoEmissor(p.emissor, p.ifdata);
    const chave = `${tier}|${p.emissor}`;
    const x = porInstituicao.get(chave) || { instituicao: p.emissor, tier, total: 0, aids: [] };
    x.total += p.valor; x.aids.push(p.aid);
    porInstituicao.set(chave, x);
  }
  const fgc = [...porInstituicao.values()].map((x) => ({ ...x, excedente: Math.max(0, x.total - R.fgcTeto) }));
  return { titularidade, porAid, isento, pctIsento: (isento / pl) * 100, rfTributada, pctRfTributada: (rfTributada / pl) * 100, fgc };
}

// ================================================================ Agente 3 · Liquidez

function bucketDe(p, dataAnalise) {
  if (naoIdentificado(p)) return 'Não classificado';
  const dias = diasDeLiquidez(p.liquidez);
  const marcado = R.cota.includes(p.subclasse) || p.marcadoMercado || p.classe === 'Previdência';
  // Imediata é D+0/D+1 SEM marcação adversa: cota, FII, ação e título marcado não contam (T-LIQ-06).
  if (dias !== null) {
    if (dias <= 1 && !marcado) return 'Imediata';
    return dias <= 90 ? 'Curto' : dias <= 720 ? 'Médio' : 'Longo';
  }
  const venc = dataDoVencimento(p.vencimento);
  if (!venc) return p.lockup ? 'Ilíquido' : 'Não classificado';
  const d = diasEntre(dataAnalise, venc);
  return d <= 90 ? 'Curto' : d <= 730 ? 'Médio' : d <= 1826 ? 'Longo' : 'Ilíquido';
}

function agenteLiquidez(d, ctx) {
  const { dataAnalise, pl } = ctx;
  const b0 = d.bloco0;
  const porAid = d.posicoes.map((p) => ({ aid: p.aid, bucket: bucketDe(p, dataAnalise) }));
  const buckets = {};
  for (const [i, p] of d.posicoes.entries()) {
    const b = porAid[i].bucket;
    buckets[b] = buckets[b] || { valor: 0, aids: [] };
    buckets[b].valor += p.valor; buckets[b].aids.push(p.aid);
  }
  const imediata = buckets.Imediata?.valor || 0;
  const reservaMinPct = R.reservaMinima[b0.perfil] ?? null;
  const reservaMin = fin(reservaMinPct) ? (reservaMinPct / 100) * pl : null;
  // Cronograma de 36 meses: liquidez imediata mais o principal de RF que vence no mês, contra a
  // necessidade acumulada. Cota marcada a mercado não entra: o custo do resgate depende do preço.
  const nec = b0.necessidadeCaixa || { tipo: 'nenhuma' };
  const cronograma = [];
  if (nec.tipo === 'mensal' && fin(nec.valor)) {
    const [mi, ai] = String(nec.inicio).split('/').map(Number);
    const vincendas = d.posicoes.filter((p) => !naoIdentificado(p) && p.liquidez === 'no_venc' && !R.cota.includes(p.subclasse) && dataDoVencimento(p.vencimento));
    let acumuladoVenc = 0;
    for (let k = 0; k < 36; k++) {
      const mes = `${ai + Math.floor((mi - 1 + k) / 12)}-${String(((mi - 1 + k) % 12) + 1).padStart(2, '0')}`;
      for (const p of vincendas) if (p.vencimento.slice(0, 7) === mes) acumuladoVenc += p.valor;
      const disponivel = imediata + acumuladoVenc;
      const necessidade = nec.valor * (k + 1);
      cronograma.push({ n: k + 1, mes, disponivel, necessidade, gap: Math.max(0, necessidade - disponivel) });
    }
  }
  const descobertos = cronograma.filter((m) => m.gap > 0);
  return { porAid, buckets, imediata, pctImediata: (imediata / pl) * 100, reservaMinPct, reservaMin, cronograma, descobertos, necessidade: nec };
}

// ================================================================ Agente 4 · Alocação

function agenteAlocacao(d, ctx) {
  const { pl, V } = ctx;
  const perfil = d.bloco0.perfil;
  const k = V.perfis.indexOf(perfil);
  const classes = V.classes.map((cl) => {
    const valor = d.posicoes.filter((p) => p.classe === cl).reduce((a, p) => a + p.valor, 0);
    const pct = (valor / pl) * 100;
    const [min, alvo, max] = k >= 0 ? V.bandas[cl][k] : [null, null, null];
    const desvio = k < 0 ? null : pct < min ? pct - min : pct > max ? pct - max : 0;
    return { classe: cl, valor, pct, min, alvo, max, desvio, dentro: desvio === 0 };
  });
  return { perfil, politica: V.id, classes, alvoMotor: ctx.alvoMotor || null };
}

// ================================================================ Agente 5 · Custos

function agenteCustos(d, ctx) {
  const { pl } = ctx;
  const itens = [];
  for (const p of d.posicoes) {
    if (fin(p.taxaAdm)) itens.push({ aid: p.aid, item: 'Taxa de administração', premissa: `${p.taxaAdm}% a.a. × ${p.valor}`, anual: (p.taxaAdm / 100) * p.valor, estimativa: false });
  }
  const cdbs = d.posicoes.filter((p) => p.emissorTipo === 'banco' && p.subclasse === 'CDB');
  const baseCdb = cdbs.reduce((a, p) => a + p.valor, 0);
  if (baseCdb) itens.push({ aids: cdbs.map((p) => p.aid), item: 'Spread de balcão em RF', premissa: `${R.custos.spreadBalcao}% × ${baseCdb}`, anual: (R.custos.spreadBalcao / 100) * baseCdb, estimativa: true });
  const listados = d.posicoes.filter((p) => ['Ação', 'FII', 'ETF'].includes(p.subclasse));
  const baseRv = listados.reduce((a, p) => a + p.valor, 0);
  if (baseRv) itens.push({ aids: listados.map((p) => p.aid), item: 'Corretagem e custódia RV/FII/ETF', premissa: `${R.custos.corretagemRV}% × ${baseRv}`, anual: (R.custos.corretagemRV / 100) * baseRv, estimativa: true });
  for (const p of d.posicoes.filter((x) => x.subclasse === 'COE')) {
    const anos = p.prazoAnos || Math.max(1, diasEntre(ctx.dataAnalise, dataDoVencimento(p.vencimento) || ctx.dataAnalise) / 365);
    itens.push({ aid: p.aid, item: 'Spread de emissão do COE, amortizado', premissa: `${R.custos.spreadCoeCentral}% × ${p.valor} ÷ ${r2(anos)} anos`, anual: (R.custos.spreadCoeCentral / 100) * p.valor / anos, estimativa: true });
  }
  // Comissão embutida (rebate) que o extrato não informa: taxa de administração × parte devolvida ao
  // distribuidor, pela premissa da casa por tipo. Sem premissa definida, não se estima.
  for (const p of d.posicoes.filter((x) => fin(x.taxaAdm) && !fin(x.rebate))) {
    const fracao = R.custos.rebateSobreTaxaAdm?.[p.subclasse];
    if (fin(fracao) && fracao > 0) itens.push({ aid: p.aid, item: 'Comissão embutida (rebate) estimada', premissa: `${p.taxaAdm}% × ${fracao} × ${p.valor}`, anual: (p.taxaAdm / 100) * fracao * p.valor, estimativa: true, rebate: true });
  }
  for (const p of d.posicoes.filter((x) => fin(x.rebate) && x.rebate > 0)) itens.push({ aid: p.aid, item: 'Comissão embutida (rebate) informada', premissa: `${p.rebate}% × ${p.valor}`, anual: (p.rebate / 100) * p.valor, estimativa: false, rebate: true });
  const total = itens.filter((x) => !x.rebate || !itens.some((y) => y !== x && y.aid === x.aid && y.item === 'Taxa de administração')).reduce((a, x) => a + x.anual, 0);
  // O rebate é PARTE da taxa de administração: não soma no custo total, mas é o que a troca para
  // o modelo de taxa fixa devolve ao cliente.
  const comissaoEmbutida = itens.filter((x) => x.rebate).reduce((a, x) => a + x.anual, 0);
  const taxaBwAnual = Math.max((R.taxaBw.aliquotaAnual / 100) * pl, R.taxaBw.pisoMensal * 12);
  return { itens, total, pctTotal: (total / pl) * 100, taxaBwAnual, pctTaxaBw: (taxaBwAnual / pl) * 100, pisoAnual: R.taxaBw.pisoMensal * 12, comissaoEmbutida, premissaRebateDefinida: Object.values(R.custos.rebateSobreTaxaAdm || {}).some((v) => fin(v)) };
}

// ================================================================ Spread de renda fixa

/** Interpola a curva (vértices em anos) no prazo pedido. Fora da curva, o vértice mais próximo. */
function naCurva(vertices, anos, campo) {
  const vs = (vertices || []).filter((v) => fin(v[campo])).sort((a, b) => a.anos - b.anos);
  if (!vs.length || !fin(anos)) return null;
  if (anos <= vs[0].anos) return vs[0][campo];
  if (anos >= vs.at(-1).anos) return vs.at(-1)[campo];
  const k = vs.findIndex((v) => v.anos >= anos);
  const [a, b] = [vs[k - 1], vs[k]];
  return a[campo] + ((b[campo] - a[campo]) * (anos - a.anos)) / (b.anos - a.anos);
}

/**
 * Spread de cada posição de renda fixa contra a referência de mesmo prazo: % do CDI contra 100%,
 * CDI+ é o próprio spread, IPCA+ e prefixado contra a curva da ANBIMA (ETTJ) que a Carta publicada
 * fotografou. Isento para PF compara o equivalente bruto. Sem curva, sem spread de IPCA+ e pré.
 */
function agenteRendaFixa(d, ctx) {
  const out = [];
  const pf = (d.bloco0.titularidade || 'PF') !== 'PJ';
  for (const p of d.posicoes) {
    if (!['RF Pós-fixada', 'RF Inflação', 'RF Pré'].includes(p.classe) || !fin(p.taxa) || !p.indexador) continue;
    const isento = pf && R.isentoPF.includes(p.subclasse);
    const venc = dataDoVencimento(p.vencimento);
    const anos = venc ? Math.max(0, diasEntre(ctx.dataAnalise, venc) / 365.25) : null;
    const bruto = isento && ['CDI%', 'Pré'].includes(p.indexador) ? p.taxa / 0.85 : p.taxa;
    let referencia = null; let unidade = 'pp';
    if (p.indexador === 'CDI%') { referencia = 100; unidade = 'pp do CDI'; }
    else if (p.indexador === 'CDI+') referencia = 0;
    else if (p.indexador === 'IPCA+') referencia = naCurva(ctx.curva?.vertices, anos, 'ipca');
    else if (p.indexador === 'Pré') referencia = naCurva(ctx.curva?.vertices, anos, 'pre');
    out.push({ aid: p.aid, indexador: p.indexador, taxa: p.taxa, equivalenteBruto: isento && bruto !== p.taxa ? r2(bruto) : null, prazoAnos: fin(anos) ? r2(anos) : null, referencia: fin(referencia) ? r2(referencia) : null, spread: fin(referencia) ? r2(bruto - referencia) : null, unidade, curvaDe: ['IPCA+', 'Pré'].includes(p.indexador) ? ctx.curva?.data || null : null });
  }
  return out;
}

// ================================================================ Agente 6 · Produtos

function agenteProdutos(d, ctx) {
  const { pl } = ctx;
  const universo = new Set(R.acoes.map((a) => a.ticker));
  const setorDe = Object.fromEntries(R.acoes.map((a) => [a.ticker, a.setor]));
  const porAid = [];
  for (const p of d.posicoes) {
    const x = { aid: p.aid, adere: 'fora_do_escopo', card: null, criticas: [], substituto: null };
    if (p.emissorTipo === 'banco' && R.bancaria.includes(p.subclasse)) {
      x.card = 'emissores-bancarios'; x.tier = tierDoEmissor(p.emissor, p.ifdata); x.adere = x.tier === 3 || x.tier === 'sem dados' ? 'não' : 'sim';
    } else if (['financeira', 'securitizadora', 'FIDC'].includes(p.emissorTipo)) {
      x.card = 'emissores-bancarios'; x.adere = 'fora_do_escopo'; x.substituto = 'nenhum no universo — escalar à mesa';
    } else if (p.subclasse === 'Ação' && p.classe === 'RV Conservadora') {
      x.card = 'acoes-conservadoras'; x.adere = universo.has(p.ticker) ? 'sim' : 'não';
      if (x.adere === 'não') x.substituto = 'universo de acoes-conservadoras (CPLE3, ITUB4, GGBR4, ...)';
    } else if (p.subclasse === 'FII') {
      x.card = 'fiis-recomendados'; x.gestora = gestoraElegivel(p.gestora, R.gestoras);
      x.reprovado = [
        !x.gestora && 'gestora fora das 6 elegíveis',
        fin(p.plFundoMM) && p.plFundoMM < R.filtroFii.plMinimoMM && `PL de R$ ${p.plFundoMM} MM < R$ ${R.filtroFii.plMinimoMM} MM`,
        fin(p.volumeDiarioMM) && p.volumeDiarioMM < R.filtroFii.volumeMinimoMM && `volume de R$ ${p.volumeDiarioMM} MM/dia < R$ ${R.filtroFii.volumeMinimoMM} MM`,
        fin(p.historicoMeses) && p.historicoMeses < R.filtroFii.historicoMinimoMeses && `histórico de ${p.historicoMeses} meses < ${R.filtroFii.historicoMinimoMeses}`,
        fin(p.concentracaoDevedor) && p.concentracaoDevedor > R.filtroFii.concentracaoDevedorMax && `devedor com ${p.concentracaoDevedor}% do PL > ${R.filtroFii.concentracaoDevedorMax}%`,
      ].filter(Boolean);
      x.adere = x.reprovado.length ? 'não' : R.fiis.some((f) => f.ticker === p.ticker) ? 'sim' : 'parcial';
      if (x.adere !== 'sim') x.substituto = 'carteira recomendada de FIIs, mesmo sleeve';
    } else if (p.domicilio === 'US' || p.subclasse === 'COE') {
      x.card = 'offshore'; x.adere = 'não';
      x.substituto = p.subclasse === 'COE' ? 'nenhum no universo — escalar à mesa' : R.substitutos[String(p.ticker || '').toUpperCase()] || 'nenhum no universo — escalar à mesa';
    }
    porAid.push(x);
  }
  // Caps de mandato medidos sobre a PARCELA da classe, não sobre o PL (matriz de consistência).
  const acoes = d.posicoes.filter((p) => p.subclasse === 'Ação' && p.classe === 'RV Conservadora');
  const parcelaAcoes = acoes.reduce((a, p) => a + p.valor, 0);
  const fiis = d.posicoes.filter((p) => p.subclasse === 'FII');
  const parcelaFii = fiis.reduce((a, p) => a + p.valor, 0);
  const caps = [];
  if (acoes.length) {
    for (const p of acoes) { const pct = (p.valor / parcelaAcoes) * 100; if (pct > R.mandatoAcoes.capPorAcao) caps.push({ aid: p.aid, item: `${p.ticker} em ${r2(pct)}% da parcela de ações`, teto: R.mandatoAcoes.capPorAcao }); }
    const setores = {};
    for (const p of acoes) { const s = p.setor || setorDe[p.ticker] || 'não informado'; setores[s] = (setores[s] || 0) + p.valor; }
    for (const [s, v] of Object.entries(setores)) { const pct = (v / parcelaAcoes) * 100; if (pct > R.mandatoAcoes.capPorSetor) caps.push({ item: `setor ${s} em ${r2(pct)}% da parcela de ações`, teto: R.mandatoAcoes.capPorSetor }); }
    if (acoes.length < R.mandatoAcoes.minimo || acoes.length > R.mandatoAcoes.maximo) caps.push({ item: `${acoes.length} ações contra ${R.mandatoAcoes.minimo}-${R.mandatoAcoes.maximo}` });
  }
  if (fiis.length) {
    for (const p of fiis) { const pct = (p.valor / parcelaFii) * 100; if (pct > R.mandatoFii.capPorFii) caps.push({ aid: p.aid, item: `${p.ticker} em ${r2(pct)}% da parcela de FIIs`, teto: R.mandatoFii.capPorFii }); }
    const porGestora = {};
    for (const p of fiis) porGestora[p.gestora] = (porGestora[p.gestora] || 0) + p.valor;
    for (const [g, v] of Object.entries(porGestora)) { const pct = (v / parcelaFii) * 100; if (pct > R.mandatoFii.capPorGestora) caps.push({ item: `gestora ${g} em ${r2(pct)}% da parcela de FIIs`, teto: R.mandatoFii.capPorGestora }); }
    if (fiis.length < R.mandatoFii.minimo || fiis.length > R.mandatoFii.maximo) caps.push({ item: `${fiis.length} FIIs contra ${R.mandatoFii.minimo}-${R.mandatoFii.maximo}` });
  }
  const valores = d.posicoes.map((p) => p.valor).sort((a, b) => a - b);
  const meio = valores.length / 2;
  const mediana = valores.length % 2 ? valores[Math.floor(meio)] : (valores[meio - 1] + valores[meio]) / 2;
  return { porAid, caps, parcelaAcoes, parcelaFii, nPosicoes: d.posicoes.length, mediana, pctMediana: (mediana / pl) * 100 };
}

// ================================================================ Gatilhos

function catalogo(d, ctx, b) {
  const { pl, dataAnalise } = ctx;
  const b0 = d.bloco0;
  const G = [];
  const add = (id, sev, aids, magnitude, extra = {}) => G.push({ id, familia: id.slice(0, id.lastIndexOf('-')), sev, aids, ...magnitude, ...extra });
  const pos = (aid) => d.posicoes.find((p) => p.aid === aid);
  const horizonte = fin(b0.horizonteAnos) ? b0.horizonteAnos : null;

  // T-CRED
  for (const [i, x] of b.produtos.porAid.entries()) {
    const p = d.posicoes[i];
    if (x.tier === 3) add('T-CRED-01', 'C', [p.aid], { principal: p.valor, formula: `principal = valor da posição (${p.emissor}, Tier 3)` });
    if (x.tier === 'sem dados') add('T-CRED-02', 'A', [p.aid], { principal: p.valor, formula: `principal = valor da posição (${p.emissor}, sem dados no IF.data)` });
  }
  for (const f of b.tributacao.fgc) {
    if (f.excedente > 0) add('T-CRED-03', f.tier === 1 ? 'M' : 'C', f.aids, { principal: f.excedente, formula: `${f.total} em ${f.instituicao} − teto de ${R.fgcTeto}` });
  }
  const naoBanco = d.posicoes.filter((p) => ['financeira', 'securitizadora', 'FIDC'].includes(p.emissorTipo));
  if (naoBanco.length) add('T-CRED-04', 'A', naoBanco.map((p) => p.aid), { principal: naoBanco.reduce((a, p) => a + p.valor, 0), formula: 'soma das posições fora do filtro bancário' });
  for (const p of d.posicoes) {
    if (fin(p.aplicado) && p.aplicado - p.valor > 0 && !p.resgate && p.liquidez === 'no_venc' && !R.cota.includes(p.subclasse)) {
      add('T-CRED-05', 'C', [p.aid], { principal: p.aplicado - p.valor, formula: `aplicado ${p.aplicado} − saldo ${p.valor}, sem resgate` });
    }
    const venc = dataDoVencimento(p.vencimento);
    if (R.creditoSemFgc.includes(p.subclasse) && venc && mesesEntre(dataAnalise, venc) > 24 && !p.rating && tierDoEmissor(p.emissor) !== 1) {
      add('T-CRED-06', 'A', [p.aid], { principal: p.valor, formula: `crédito sem rating nem FGC, vencimento ${p.vencimento}` });
    }
  }
  const credito = {};
  for (const p of d.posicoes.filter((x) => R.bancaria.includes(x.subclasse) || R.creditoSemFgc.includes(x.subclasse) || x.subclasse === 'LC')) credito[p.emissor] = (credito[p.emissor] || 0) + p.valor;
  for (const [e, v] of Object.entries(credito)) if (v > 0.2 * pl) add('T-CRED-07', 'A', d.posicoes.filter((p) => p.emissor === e).map((p) => p.aid), { principal: v - 0.2 * pl, formula: `${v} em ${e} − 20% do PL` });

  // T-TRIB
  const t = b.tributacao;
  if (t.titularidade === 'PF' && t.pctIsento < 20 && t.pctRfTributada > 40) add('T-TRIB-01', 'A', [], { formula: `isentos ${r2(t.pctIsento)}% < 20% e RF tributada ${r2(t.pctRfTributada)}% > 40%` });
  for (const [i, x] of t.porAid.entries()) {
    const p = d.posicoes[i];
    if (x.regime === 'Come-cotas' && horizonte > 2) add('T-TRIB-02', 'M', [p.aid], { anual: [R.custos.comeCotas[0] / 100 * p.valor, R.custos.comeCotas[1] / 100 * p.valor], formula: `${R.custos.comeCotas.join(' a ')}% × ${p.valor}`, estimativa: true });
  }
  const curtos = d.posicoes.filter((p) => CLASSES_RF.includes(p.classe) && dataDoVencimento(p.vencimento) && diasEntre(dataAnalise, dataDoVencimento(p.vencimento)) < 720);
  if (curtos.length && horizonte > 3) add('T-TRIB-03', 'M', curtos.map((p) => p.aid), { formula: `vencimento em menos de 720 dias: ${curtos.map((p) => `${p.aid} ${diasEntre(dataAnalise, dataDoVencimento(p.vencimento))} d`).join(', ')}` });
  if (b0.titularidade === 'não_declarado') add('T-TRIB-04', 'A', [], { formula: 'titularidade não declarada: pergunta obrigatória' });
  const cambio = b0.premissas?.usdBrl;
  for (const p of d.posicoes.filter((x) => x.domicilio === 'US' && b0.residenciaFiscal !== 'US')) {
    const usd = p.valorUsd ?? (fin(cambio) ? p.valor / cambio : null);
    if (fin(usd) && usd > R.estateTax.isencaoUsd) {
      const exc = usd - R.estateTax.isencaoUsd;
      add('T-TRIB-05', 'C', [p.aid], { principal: exc * R.estateTax.aliquotaMax / 100 * (cambio || 1), formula: `até ${R.estateTax.aliquotaMax}% × (US$ ${r2(usd)} − US$ ${R.estateTax.isencaoUsd}) × ${cambio}` });
    }
  }
  for (const p of d.posicoes.filter((x) => x.classe === 'Previdência' && x.regimePrev === 'progressivo' && horizonte >= 10)) add('T-TRIB-06', 'M', [p.aid], { formula: 'regime progressivo com horizonte ≥ 10 anos' });
  if (b0.vendasRvMes && b0.vendasRvMes.some((v) => v.valor > 20000 && !v.apurado)) add('T-TRIB-07', 'M', [], { formula: 'vendas acima de R$ 20 mil/mês sem apuração' });
  for (const p of d.posicoes.filter((x) => x.subclasse === 'Fundo' && x.domicilio && !['BR', 'IE'].includes(x.domicilio) && !x.ucits)) add('T-TRIB-08', 'A', [p.aid], { formula: 'fundo offshore não UCITS' });

  // T-LIQ
  const l = b.liquidez;
  if (fin(l.reservaMinPct) && l.pctImediata < l.reservaMinPct) add('T-LIQ-01', 'A', l.buckets.Imediata?.aids || [], { principal: l.reservaMin - l.imediata, formula: `imediata ${r2(l.pctImediata)}% contra mínimo de ${l.reservaMinPct}% do ${b0.perfil}: ${r2(l.reservaMin)} − ${l.imediata}` });
  const desc6 = l.descobertos.filter((m) => m.n <= 6);
  const desc18 = l.descobertos.filter((m) => m.n >= 7 && m.n <= 18);
  if (desc6.length) add('T-LIQ-02', 'C', [], { meses: desc6.map((m) => m.mes), principal: desc6[desc6.length - 1].gap, formula: `descoberto em ${desc6.map((m) => m.mes).join(', ')}; gap acumulado ${desc6[desc6.length - 1].gap}` });
  if (desc18.length) add('T-LIQ-03', 'A', [], { meses: desc18.map((m) => m.mes), principal: desc18[desc18.length - 1].gap, formula: `descoberto em ${desc18.map((m) => m.mes).join(', ')}` });
  const travado = d.posicoes.filter((p, i) => ['Longo', 'Ilíquido'].includes(l.porAid[i].bucket)).reduce((a, p) => a + p.valor, 0);
  if (travado / pl > 0.4 && l.necessidade.tipo === 'mensal') add('T-LIQ-04', 'A', [], { formula: `${r2((travado / pl) * 100)}% do PL com liquidez acima de 2 anos` });
  if (l.necessidade.tipo === 'evento' && !d.posicoes.some((p) => dataDoVencimento(p.vencimento) && p.vencimento.slice(0, 7) <= String(l.necessidade.data || '').slice(0, 7) && p.valor >= l.necessidade.valor)) add('T-LIQ-05', 'A', [], { formula: 'evento programado sem ativo vincendo casado' });
  const marcadosCurto = d.posicoes.filter((p, i) => l.porAid[i].bucket === 'Curto' && ['Fundo', 'FII', 'ETF'].includes(p.subclasse) && p.classe !== 'Previdência');
  if (l.necessidade.tipo !== 'nenhuma' && marcadosCurto.length) add('T-LIQ-06', 'M', marcadosCurto.map((p) => p.aid), { formula: 'cobertura de caixa recairia sobre cota marcada a mercado', estimativa: true });
  const temRv = d.posicoes.some((p) => CLASSES_RV.includes(p.classe) || eFundoImobiliario(p));
  const reservaEmergencia = l.necessidade.tipo === 'mensal' ? 6 * l.necessidade.valor : l.reservaMin;
  if (l.imediata < reservaEmergencia && (temRv || b0.dependentes)) add('T-LIQ-07', 'A', [], { formula: `imediata ${l.imediata} < reserva de ${reservaEmergencia}` });

  // T-ALO
  const a = b.alocacao;
  for (const c of a.classes) {
    if (c.desvio === null || c.desvio === 0) continue;
    const ad = Math.abs(c.desvio);
    // Banda com meio ponto (9,5 a 15,5) já sai escrita em pt-BR: o emPtBr não mexe em número colado a hífen.
    const texto = `${c.classe} ${br(c.pct)}% contra a banda [${br(c.min)}-${br(c.max)}] do perfil ${b0.perfil}: ${br(c.desvio)} pp`;
    if (ad > 10) add('T-ALO-01', 'A', [c.classe], { formula: texto });
    else if (ad >= 5) add('T-ALO-02', 'M', [c.classe], { formula: texto });
  }
  const rvExt = a.classes.find((c) => c.classe === 'RV Exterior');
  if (rvExt.valor === 0 && ['Moderado', 'Arrojado', 'Agressivo'].includes(b0.perfil)) add('T-ALO-03', b0.perfil === 'Arrojado' ? 'C' : 'A', [], { formula: `RV Exterior 0% em perfil ${b0.perfil}` });
  // T-ALO-04: teto = máximo da banda SAA de RF Pré do perfil (Cons 15 · Mod 12 · Arroj 8,5 · Agres 7,5), não 10% fixo.
  const pre = a.classes.find((c) => c.classe === 'RF Pré');
  if (fin(pre.max) && pre.pct > pre.max) add('T-ALO-04', 'A', d.posicoes.filter((p) => p.classe === 'RF Pré').map((p) => p.aid), { formula: `RF Pré ${br(pre.pct)}% contra teto de ${br(pre.max)}% do perfil ${b0.perfil}` });
  // T-ALO-05: o teto é o máximo da banda (10% em todos os perfis), lido da SAA.
  const mm = a.classes.find((c) => c.classe === 'Multimercados');
  const tetoMm = fin(mm.max) ? mm.max : 10;
  if (mm.pct > tetoMm) add('T-ALO-05', 'M', d.posicoes.filter((p) => p.classe === 'Multimercados').map((p) => p.aid), { formula: `Multimercados ${r2(mm.pct)}% contra teto de ${r2(tetoMm)}%` });
  const maior = a.classes.reduce((x, y) => (y.pct > x.pct ? y : x));
  if (maior.pct > 70) add('T-ALO-06', 'A', [maior.classe], { formula: `${maior.classe} em ${r2(maior.pct)}%` });
  if (d.posicoes.some((p) => p.domicilio && p.domicilio !== 'BR') && (b0.residenciaFiscal === '[A CONFIRMAR]' || d.posicoes.some((p) => p.domicilio === '[A CONFIRMAR]'))) add('T-ALO-07', 'I', [], { formula: 'domicílio a confirmar' });
  if (b0.perfilOrigem === 'inferido') add('T-ALO-08', 'I', [], { formula: 'perfil inferido' });

  // T-PROD
  const pr = b.produtos;
  for (const [i, x] of pr.porAid.entries()) {
    const p = d.posicoes[i];
    if (x.card === 'acoes-conservadoras' && x.adere === 'não') add((p.valor / pl) * 100 > 5 ? 'T-PROD-01' : 'T-PROD-02', (p.valor / pl) * 100 > 5 ? 'A' : 'M', [p.aid], { formula: `${p.ticker} em ${r2((p.valor / pl) * 100)}% do PL, fora do universo` });
  }
  const forasGestora = pr.porAid.filter((x) => x.card === 'fiis-recomendados' && !x.gestora).map((x) => x.aid);
  if (forasGestora.length) add('T-PROD-03', 'A', forasGestora, { formula: 'gestora fora das 6 elegíveis' });
  const reprovEstrut = pr.porAid.filter((x) => x.card === 'fiis-recomendados' && x.reprovado.some((r) => !/gestora/.test(r))).map((x) => x.aid);
  if (reprovEstrut.length) add('T-PROD-04', 'A', reprovEstrut, { formula: pr.porAid.filter((x) => reprovEstrut.includes(x.aid)).flatMap((x) => x.reprovado.filter((r) => !/gestora/.test(r))).join('; ') });
  const coes = d.posicoes.filter((p) => p.subclasse === 'COE' || p.subclasse === 'Nota estruturada');
  if (coes.length) add('T-PROD-05', 'A', coes.map((p) => p.aid), { principal: coes.reduce((s, p) => s + p.valor, 0), formula: 'COE ou nota estruturada' });
  for (const p of d.posicoes.filter((x) => x.domicilio === 'US' && b0.residenciaFiscal !== 'US' && ['ETF', 'Ação', 'Fundo'].includes(x.subclasse))) {
    add('T-PROD-06', 'C', [p.aid], { formula: `veículo US-domiciliado; substituto UCITS Acc: ${R.substitutos[String(p.ticker || '').toUpperCase()] || 'nenhum no universo — escalar à mesa'}` });
  }
  if (pr.nPosicoes > 25 && pr.pctMediana < 1.5) add('T-PROD-07', 'M', [], { formula: `${pr.nPosicoes} posições, mediana ${r2(pr.mediana)} (${r2(pr.pctMediana)}% do PL)` });
  if (pr.caps.length) add('T-PROD-08', 'M', [...new Set(pr.caps.map((c) => c.aid).filter(Boolean))], { formula: pr.caps.map((c) => c.item).join('; ') });
  // Cripto, câmbio alavancado, derivativo, [NÃO IDENTIFICADO] e classe sem cartão de universo
  // (RV Agressiva), acima de 2% do PL. A última vem do Caso Sintético (armadilha 12).
  // Fundo imobiliário que a carta de 10 classes põe em RV Agressiva (papel, híbrido, FoF) tem cartão: fica fora.
  const semMandato = d.posicoes.filter((p) => ['Cripto', 'Derivativo', 'Câmbio alavancado'].includes(p.subclasse) || naoIdentificado(p) || (p.classe === 'RV Agressiva' && !eFundoImobiliario(p)));
  const grupos = {};
  for (const p of semMandato) { const k = naoIdentificado(p) ? 'NI' : p.classe === 'RV Agressiva' ? 'RV Agressiva' : p.subclasse; (grupos[k] = grupos[k] || []).push(p); }
  for (const [k, ps] of Object.entries(grupos)) { const v = ps.reduce((s, p) => s + p.valor, 0); if (v / pl > 0.02) add('T-PROD-09', 'A', ps.map((p) => p.aid), { principal: v, formula: `${k}: ${r2((v / pl) * 100)}% do PL, sem cartão de universo` }); }
  for (const p of d.posicoes.filter((x) => fin(x.retorno24m) && fin(x.benchmark24m) && x.retorno24m < x.benchmark24m)) add('T-PROD-10', 'M', [p.aid], { anual: (p.benchmark24m - p.retorno24m) / 100 * p.valor / 2, formula: `${r2(p.benchmark24m - p.retorno24m)} pp abaixo do benchmark em 24 meses` });

  // T-FEE
  const c = b.custos;
  if (c.pctTotal > 1.5) add('T-FEE-01', 'A', [], { anual: c.total - c.taxaBwAnual, formula: `custo total ${r2(c.pctTotal)}% a.a.` });
  if (fin(b0.rentabilidade12m) && fin(b0.cdi12m) && b0.rentabilidade12m < b0.cdi12m && a.classes.filter((x) => CLASSES_RF.includes(x.classe)).reduce((s, x) => s + x.pct, 0) > 60) add('T-FEE-02', 'C', [], { anual: (b0.cdi12m - b0.rentabilidade12m) / 100 * pl, formula: 'RF majoritária abaixo do CDI em 12 meses' });
  for (const p of d.posicoes.filter((x) => fin(x.rebate) && x.rebate > 0.5)) add('T-FEE-03', 'M', [p.aid], { anual: (p.rebate / 100) * p.valor, formula: `rebate ${p.rebate}% × ${p.valor}`, estimativa: true });
  for (const p of coes) add('T-FEE-04', 'A', [p.aid], { noAto: [R.custos.spreadCoe[0] / 100 * p.valor, R.custos.spreadCoe[1] / 100 * p.valor], formula: `${R.custos.spreadCoe.join(' a ')}% × ${p.valor}, no ato`, estimativa: true });
  const balcao = c.itens.find((x) => x.item === 'Spread de balcão em RF');
  if (balcao && R.custos.spreadBalcao >= 0.5) add('T-FEE-05', 'M', balcao.aids, { anual: balcao.anual, formula: balcao.premissa, estimativa: true });
  if (c.pisoAnual / pl > 0.008) add('T-FEE-06', 'I', [], { formula: `piso de ${c.pisoAnual}/ano = ${r2((c.pisoAnual / pl) * 100)}% do PL` });

  // T-EST
  if (pl > 5e6 && !b0.estruturaSucessoria) add('T-EST-01', 'M', [], { formula: 'PL acima de R$ 5 MM sem estrutura sucessória' });
  const naoRec = (b0.custodias || []).filter((x) => !x.reconciliada);
  if (naoRec.length) add('T-EST-02', 'A', d.posicoes.filter((p) => naoRec.some((x) => x.nome === p.custodia)).map((p) => p.aid), { formula: `custódia não reconciliada: ${naoRec.map((x) => `${x.nome} (${x.dataExtrato})`).join(', ')}` });
  const cego = d.posicoes.filter((p) => temFlag(p, '[P/L CEGO]')).reduce((s, p) => s + p.valor, 0);
  if (cego / pl > 0.3) add('T-EST-03', 'M', [], { formula: `${r2((cego / pl) * 100)}% do PL com P/L cego` });
  const ni = d.posicoes.filter(naoIdentificado);
  if (ni.length) add('T-EST-04', 'A', ni.map((p) => p.aid), { formula: 'ativo não identificado: pergunta obrigatória' });
  // T-EST-05 (cartão vencido) deixou de ser gatilho em 17/11/2026 (D13): virou alerta ao consultor (`alertas`).
  return G;
}

// ================================================================ Dor Primária (cartão 01, §4)

function ordemPromovida(objetivo, origem) {
  const ordem = [...ORDEM_CANONICA];
  const fam = ['call', 'assessor'].includes(origem) ? PROMOCAO[objetivo] : null;
  if (fam && fam !== 'T-CRED') {
    const i = ordem.indexOf(fam);
    if (i > 1) { ordem.splice(i, 1); ordem.splice(i - 1, 0, fam); }
  }
  return ordem;
}
const valorDoGatilho = (g) => (fin(g.principal) ? g.principal : Array.isArray(g.anual) ? g.anual[1] : fin(g.anual) ? g.anual : 0);

function dorPrimaria(gatilhos, b0) {
  const ordem = ordemPromovida(b0.objetivoPrimario, b0.objetivoOrigem);
  const pos = (g) => ordem.indexOf(g.familia);
  let primaria = null; let regra = null;
  // §4.1: risco de principal vence tudo; entre Críticos de crédito, o maior principal.
  const credC = gatilhos.filter((g) => g.familia === 'T-CRED' && g.sev === 'C');
  if (credC.length) { primaria = credC.reduce((a, g) => (g.principal > a.principal ? g : a)); regra = '§4.1'; }
  else {
    const comValor = gatilhos.filter((g) => fin(g.anual) || Array.isArray(g.anual)).sort((a, g) => valorDoGatilho(g) - valorDoGatilho(a));
    if (comValor.length) {
      const [x, y] = comValor;
      if (y && valorDoGatilho(y) >= 0.85 * valorDoGatilho(x)) { primaria = pos(x) <= pos(y) ? x : y; regra = '§4.3'; }
      else { primaria = x; regra = '§4.2'; }
    } else if (gatilhos.length) { primaria = [...gatilhos].sort((a, g) => PESO_SEV[g.sev] - PESO_SEV[a.sev] || pos(a) - pos(g))[0]; regra = '§4.3'; }
  }
  if (primaria && regra !== '§4.1' && ['call', 'assessor'].includes(b0.objetivoOrigem) && PROMOCAO[b0.objetivoPrimario]) regra += ' + §4.4';
  // Secundárias: uma por família diferente da primária, a mais severa de cada, na ordem com a
  // promoção do objetivo. Gatilhos sobre as MESMAS posições viram um item só (T-PROD-06 + T-TRIB-05
  // no SPY do caso sintético). É a leitura que reproduz o gabarito; o cartão não fixa essa regra.
  const restantes = gatilhos.filter((g) => g !== primaria && g.familia !== primaria?.familia);
  const melhorPorFamilia = new Map();
  for (const g of restantes) {
    const atual = melhorPorFamilia.get(g.familia);
    if (!atual || PESO_SEV[g.sev] > PESO_SEV[atual.sev] || (PESO_SEV[g.sev] === PESO_SEV[atual.sev] && valorDoGatilho(g) > valorDoGatilho(atual))) melhorPorFamilia.set(g.familia, g);
  }
  const candidatas = [...melhorPorFamilia.values()].sort((a, g) => PESO_SEV[g.sev] - PESO_SEV[a.sev] || pos(a) - pos(g));
  const secundarias = [];
  for (const g of candidatas) {
    if (secundarias.length >= 2) break;
    const mesmo = secundarias.find((s) => s.aids.length && s.aids.join() === g.aids.join());
    if (mesmo) { mesmo.ids.push(g.id); continue; }
    const juntos = candidatas.filter((h) => h !== g && h.aids.length && h.aids.join() === g.aids.join()).map((h) => h.id);
    secundarias.push({ ids: [g.id, ...juntos], aids: g.aids, sev: g.sev, magnitude: valorDoGatilho(g) || null, formula: g.formula });
  }
  const juntadas = new Set(secundarias.flatMap((s) => s.ids));
  const ids = [...new Set(gatilhos.map((g) => g.id))];
  return {
    primaria: primaria && { id: primaria.id, aids: primaria.aids, sev: primaria.sev, magnitude: valorDoGatilho(primaria), principal: fin(primaria.principal), formula: primaria.formula, regra },
    secundarias, demais: ids.filter((id) => id !== primaria?.id && !juntadas.has(id)),
  };
}

// ================================================================ entrada

/**
 * Fórmula para a tela no padrão pt-BR: "2026-12" vira "12/2026", número com casa decimal ou com
 * cinco dígitos ou mais ganha vírgula e ponto de milhar. Ano, AID e ID de gatilho ficam como estão.
 */
export function emPtBr(t) {
  if (!t) return t;
  return String(t)
    .replace(/\b(\d{4})-(\d{2})\b(?!-)/g, '$2/$1')
    .replace(/(?<![\w./-])(\d+\.\d+|\d{5,})(?![\w/])/g, (x) => {
      const v = Number(x);
      const casas = x.includes('.') ? Math.min(2, x.split('.')[1].length) : 0;
      return v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
    });
}

/**
 * Roda os agentes 2 a 6, o catálogo de gatilhos e a Dor Primária sobre o dossiê selado. `politica` é a versão
 * SAA da carta em que a proposta se apoia (id do saa.json ou a política gravada nela); sem carta, a do mês da
 * análise (a que a carta daquele mês usaria). Fundo imobiliário é lido na régua dessa versão: classe própria
 * na de 11 classes, pela sub-classe na de 10 (decisão D5). O dossiê selado não muda.
 */
export function analisarCarteira(dossie, { cartoes = null, alvoMotor = null, regras = null, curva = null, politica = null } = {}) {
  R = indexar(regras || regrasPadrao());
  // Vigência dos cartões: a das regras (editável); o macro vigente é a Carta publicada, que a rota
  // passa em `cartoes` quando existe.
  cartoes ||= { ...CARTOES, ...Object.fromEntries(Object.entries(R.universo.vigencias || {}).map(([id, v]) => [id, { ...CARTOES[id], ...v }])) };
  const b0 = dossie.bloco0;
  const dataAnalise = b0.dataAnalise;
  const V = versaoDa(politica || politicaDoMes(String(dataAnalise || new Date().toISOString()).slice(0, 7)));
  // As posições na régua da versão: só fundo imobiliário pode mudar de classe.
  const d = { ...dossie, posicoes: dossie.posicoes.map((p) => { const classe = classeNaVersao(p, V.classes); return classe === p.classe ? p : { ...p, classe, classeGravada: p.classe }; }) };
  const pl = d.posicoes.reduce((a, p) => a + p.valor, 0);
  const ctx = { pl, dataAnalise, alvoMotor, curva, V, vigencias: vigenciaDosCartoes(dataAnalise, cartoes) };
  const b = {};
  b.tributacao = agenteTributacao(d, ctx);
  b.liquidez = agenteLiquidez(d, ctx);
  b.alocacao = agenteAlocacao(d, ctx);
  b.custos = agenteCustos(d, ctx);
  b.produtos = agenteProdutos(d, ctx);
  b.rendaFixa = agenteRendaFixa(d, ctx);
  const gatilhos = catalogo(d, ctx, b).map((g) => ({ ...g, formula: emPtBr(g.formula), meses: g.meses }));
  const selo = seloDoBloco1(dossie, pl);
  // Classe de cada posição na carta usada (a tabela da tela mostra a gravada e esta, quando diferem).
  const classeNaCarta = Object.fromEntries(d.posicoes.map((p) => [p.aid, p.classe]));
  // Cartão vencido não suspende compra (D13, 17/11/2026): só alerta ao consultor, fora da Dor Primária e da
  // apresentação. `semCompra` fica sempre vazio, para quem ainda lê o campo.
  return { pl, selo, politica: { id: V.id, classes: V.classes }, classeNaCarta, ...b, gatilhos, dor: dorPrimaria(gatilhos, b0), vigencias: ctx.vigencias, alertas: alertasDosCartoes(ctx.vigencias), semCompra: [] };
}

/** SELO-1 (Protocolo de Dossiê, §2): soma contra o patrimônio declarado, tolerância de 0,5%. */
export function seloDoBloco1(d, pl = d.posicoes.reduce((a, p) => a + p.valor, 0)) {
  const declarado = d.bloco0.patrimonioDeclarado;
  const delta = fin(declarado) && declarado ? ((pl - declarado) / declarado) * 100 : null;
  const conta = (f) => d.posicoes.filter((p) => temFlag(p, f)).length;
  const custodias = d.bloco0.custodias || [];
  return {
    posicoes: d.posicoes.length, soma: pl, declarado, delta, status: delta === null || Math.abs(delta) <= 0.5 ? 'FECHA' : 'NÃO FECHA',
    reconciliadas: `${custodias.filter((c) => c.reconciliada).length}/${custodias.length}`,
    flags: { '[P/L CEGO]': conta('[P/L CEGO]'), '[A CONFIRMAR]': conta('[A CONFIRMAR]'), '[NÃO IDENTIFICADO]': conta('[NÃO IDENTIFICADO]') },
  };
}
