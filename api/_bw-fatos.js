// Catálogo de fatos do painel macro: cada número que a Carta pode citar, com um
// id estável, a data a que se refere e a fonte. O modelo escreve o texto citando
// esses ids e o verificador (api/_bw-verificar.js) confere o número escrito
// contra o valor daqui. Módulo PURO: sem rede, sem disco.
//
// Unidade de exibição: percentuais em PONTO PERCENTUAL (13,75 é 13,75%), não em
// fração. O painel guarda PCE e variação do Ibovespa em fração e aqui eles são
// convertidos, para que todo `valor` do catálogo seja o número que se lê na carta.

import { contasDaCasa } from '../app/js/bw-contas.js';

const fin = Number.isFinite;
const DIAS_RECENTES = 50;

const menosDias = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const br = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const mesBr = (iso) => (iso ? `${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

function rotuloDoPrazo(anos) {
  if (Math.abs(anos - 0.5) < 1e-9) return '6m';
  return `${Number(anos.toFixed(2))}a`;
}

const NOME_FOCUS = {
  IPCA: 'IPCA', Selic: 'Selic', Câmbio: 'Cambio', 'PIB Total': 'PIB',
  'Dívida líquida do setor público': 'DividaLiquida', 'Dívida bruta do governo geral': 'DividaBruta', 'Resultado primário': 'Primario',
};
const COLUNAS_FOCUS = { sem4: '4 semanas antes', sem1: '1 semana antes', hoje: 'relatório', cincoDias: 'últimos 5 dias úteis' };

const SLUG_TD = {
  'Tesouro Selic': 'selic', 'Tesouro Prefixado': 'pre', 'Tesouro Prefixado com Juros Semestrais': 'pre-js',
  'Tesouro IPCA+': 'ipca', 'Tesouro IPCA+ com Juros Semestrais': 'ipca-js', 'Tesouro IGPM+ com Juros Semestrais': 'igpm-js',
};

/**
 * Série diária: os pontos dos últimos DIAS_RECENTES dias (as datas que a carta
 * comenta: véspera, choque, fechamento do mês), o último ponto de cada mês e os
 * extremos da janela inteira, que a carta cita como "máxima de 14 meses".
 */
// `dias`: janela de pontos diários. As séries de apoio usam janela curta para o catálogo não pesar
// em toda chamada (cada linha vai para o modelo).
function pontosDaSerie(fatos, { prefixo, rotulo, unidade, casas, fonte, serie, referencia, campo = 'valor', escala = 1, dias = DIAS_RECENTES }) {
  const pts = (serie || []).filter((p) => p?.data && fin(p[campo])).sort((a, b) => a.data.localeCompare(b.data));
  if (!pts.length) return;
  const corte = menosDias(referencia || pts[pts.length - 1].data, dias);
  const escolhidos = new Map();
  pts.forEach((p, i) => {
    const proximo = pts[i + 1];
    const fimDeMes = !proximo || proximo.data.slice(0, 7) !== p.data.slice(0, 7);
    if (p.data >= corte || fimDeMes) escolhidos.set(p.data, p);
  });
  for (const p of escolhidos.values()) {
    fatos.push({ id: `${prefixo}@${p.data}`, rotulo: `${rotulo}${p.contrato ? ` (contrato ${p.contrato})` : ''}`, valor: p[campo] * escala, unidade, casas, data: p.data, fonte });
  }
  let max = pts[0];
  let min = pts[0];
  for (const p of pts) { if (p[campo] > max[campo]) max = p; if (p[campo] < min[campo]) min = p; }
  const janela = `de ${br(pts[0].data)} a ${br(pts[pts.length - 1].data)}`;
  fatos.push({ id: `${prefixo}.max`, rotulo: `${rotulo}, máxima de fechamento ${janela} (em ${br(max.data)})`, valor: max[campo] * escala, unidade, casas, data: max.data, fonte });
  fatos.push({ id: `${prefixo}.min`, rotulo: `${rotulo}, mínima de fechamento ${janela} (em ${br(min.data)})`, valor: min[campo] * escala, unidade, casas, data: min.data, fonte });
}

function curva(fatos, c, fonte) {
  if (!c?.vertices?.length) return;
  for (const v of c.vertices) {
    const anos = v.anos;
    // Os vértices que a carta usa: 6 meses, anos inteiros até 10 e os longos.
    if (!(Math.abs(anos - 0.5) < 1e-9 || (Number.isInteger(anos) && (anos <= 10 || [15, 20, 30].includes(anos))))) continue;
    const p = rotuloDoPrazo(anos);
    if (fin(v.pre)) fatos.push({ id: `pre.${p}@${c.data}`, rotulo: `Curva pré (ETTJ), vértice ${p}`, valor: v.pre, unidade: '%', casas: 2, data: c.data, fonte });
    if (fin(v.ipca)) fatos.push({ id: `juroreal.${p}@${c.data}`, rotulo: `Curva de juro real IPCA+ (ETTJ), vértice ${p}`, valor: v.ipca, unidade: '%', casas: 2, data: c.data, fonte });
    if (fin(v.implicita)) fatos.push({ id: `implicita.${p}@${c.data}`, rotulo: `Inflação implícita (ETTJ), vértice ${p}`, valor: v.implicita, unidade: '%', casas: 2, data: c.data, fonte });
  }
}

export function catalogoDoPainel(m) {
  const fatos = [];
  if (!m) return fatos;
  const ref = m.referencia;
  const add = (id, rotulo, valor, unidade, casas, data, fonte) => { if (fin(valor)) fatos.push({ id, rotulo, valor, unidade, casas, data, fonte }); };

  const j = m.juros || {};
  add('selic', `Meta Selic${j.selic?.desde ? ` (em vigor desde ${br(j.selic.desde)})` : ''}`, j.selic?.valor, '%', 2, j.selic?.data, j.selic?.fonte);
  curva(fatos, j.curvaAtual, j.fonteCurva);
  curva(fatos, j.curvaMesAntes, j.fonteCurva);

  const inf = m.inflacao || {};
  const mIpca = inf.ipcaMes?.data?.slice(0, 7);
  add(`ipca.mes@${mIpca}`, `IPCA no mês (${mesBr(inf.ipcaMes?.data)})`, inf.ipcaMes?.valor, '%', 2, inf.ipcaMes?.data, inf.ipcaMes?.fonte);
  add(`ipca.12m@${inf.ipca12?.data?.slice(0, 7)}`, `IPCA em 12 meses (${mesBr(inf.ipca12?.data)})`, inf.ipca12?.valor, '%', 2, inf.ipca12?.data, inf.ipca12?.fonte);
  add(`ipca15.mes@${inf.ipca15?.periodo}`, `IPCA-15 no mês (${inf.ipca15?.periodo})`, inf.ipca15?.mes, '%', 2, inf.ipca15?.periodo, inf.ipca15?.fonte);
  add(`ipca15.12m@${inf.ipca15?.periodo}`, `IPCA-15 em 12 meses (${inf.ipca15?.periodo})`, inf.ipca15?.doze, '%', 2, inf.ipca15?.periodo, inf.ipca15?.fonte);

  const pib = m.atividade?.pib;
  for (const h of [...(pib?.historico || []), ...(pib ? [pib] : [])]) {
    add(`pib.tri@${h.periodo}`, `PIB ${h.periodo} contra o trimestre anterior (com ajuste sazonal)`, h.contraTrimestreAnterior, '%', 1, h.periodo, pib.fonte);
    add(`pib.ano@${h.periodo}`, `PIB ${h.periodo} contra o mesmo trimestre do ano anterior`, h.contraAnoAnterior, '%', 1, h.periodo, pib.fonte);
  }

  const fis = m.fiscal || {};
  add(`dividabruta@${fis.dividaBruta?.data?.slice(0, 7)}`, `Dívida bruta do governo geral, % do PIB (${mesBr(fis.dividaBruta?.data)})`, fis.dividaBruta?.valor, '%', 1, fis.dividaBruta?.data, fis.dividaBruta?.fonte);
  for (const h of [...(fis.primarioHistorico || []), ...(fis.primario12m ? [fis.primario12m] : [])]) {
    add(`primario12m@${h.data.slice(0, 7)}`, `Resultado primário do setor público em 12 meses, % do PIB (${mesBr(h.data)}); negativo é déficit`, h.valor, '%', 2, h.data, fis.primario12m?.fonte);
  }

  const cam = m.cambio || {};
  pontosDaSerie(fatos, { prefixo: 'ptax', rotulo: 'Dólar PTAX venda (R$)', unidade: 'R$', casas: 4, fonte: cam.ptax?.fonte, serie: [...(cam.serie || []), ...(cam.ptax ? [cam.ptax] : [])], referencia: ref });

  const b = m.bolsa || {};
  pontosDaSerie(fatos, { prefixo: 'ibov', rotulo: 'Ibovespa, fechamento (pontos)', unidade: 'pts', casas: 0, fonte: b.ibovespa?.fonte, serie: [...(b.serie || []), ...(b.ibovespa ? [b.ibovespa] : [])], referencia: ref });
  add('ibov.recorde', `Ibovespa, máxima de fechamento registrada no painel (em ${br(b.maxima?.data)})`, b.maxima?.valor, 'pts', 0, b.maxima?.data, b.ibovespa?.fonte);
  const fii = m.fii || {};
  pontosDaSerie(fatos, { prefixo: 'ifix', rotulo: 'IFIX, fechamento (pontos)', unidade: 'pts', casas: 2, fonte: fii.ifix?.fonte, serie: [...(fii.serie || []), ...(fii.ifix ? [fii.ifix] : [])], referencia: ref });

  const fo = m.focus;
  // Focus enxuto (dono, 04/11/2026: a carta não gasta espaço com o Focus). Só IPCA, Selic, câmbio
  // e PIB, no relatório e uma semana antes: o que a projeção BW × Focus e um fato podem citar.
  for (const l of (fo?.tabela || []).filter((x) => ['IPCA', 'Selic', 'Câmbio', 'PIB Total'].includes(x.indicador))) {
    const ind = NOME_FOCUS[l.indicador] || l.indicador.replace(/\W+/g, '');
    for (const [col, nome] of Object.entries(COLUNAS_FOCUS).filter(([c]) => c === 'hoje' || c === 'sem1')) {
      const data = col === 'cincoDias' ? fo.datas?.hoje : fo.datas?.[col];
      add(`focus.${ind}.${l.ano}.${col}`, `Focus, mediana de ${l.indicador} ${l.ano}, ${nome}${data ? ` (${br(data)})` : ''}`, l[col], l.indicador === 'Câmbio' ? 'R$' : '%', 2, data, fo.fonte);
    }
  }

  const td = m.tesouroDireto;
  for (const lista of [td?.titulos, td?.titulosSemanaAntes]) {
    const vistos = new Set();
    for (const t of lista || []) {
      const slug = SLUG_TD[t.titulo];
      if (!slug) continue;
      const ano = t.vencimento.slice(0, 4);
      const chave = vistos.has(`${slug}${ano}`) ? `${slug}${t.vencimento}` : `${slug}${ano}`;
      vistos.add(`${slug}${ano}`);
      add(`td.${chave}@${t.data}`, `${t.titulo} ${ano} (vencimento ${br(t.vencimento)}), taxa de compra${slug.startsWith('ipca') ? ' acima do IPCA' : slug === 'selic' ? ' (ágio sobre a Selic)' : ''}`, t.taxaCompra, '%', 2, t.data, td.fonte);
    }
  }

  const i = m.internacional || {};
  const ff = i.fedFunds;
  add('fedfunds.de', 'Fed Funds, piso da faixa-alvo', ff?.alvoDe, '%', 2, ff?.data, ff?.fonte);
  add('fedfunds.ate', 'Fed Funds, teto da faixa-alvo', ff?.alvoAte, '%', 2, ff?.data, ff?.fonte);
  add(`fedfunds.efetiva@${ff?.data}`, 'Fed Funds efetiva (EFFR)', ff?.efetiva, '%', 2, ff?.data, ff?.fonte);
  const ust = i.treasuries;
  pontosDaSerie(fatos, { prefixo: 'ust2', rotulo: 'Treasury de 2 anos (rendimento)', unidade: '%', casas: 2, fonte: ust?.fonte, serie: ust?.serie, referencia: ref, campo: 'y2' });
  pontosDaSerie(fatos, { prefixo: 'ust10', rotulo: 'Treasury de 10 anos (rendimento)', unidade: '%', casas: 2, fonte: ust?.fonte, serie: ust?.serie, referencia: ref, campo: 'y10' });
  for (const [prazo, v] of Object.entries(ust?.curva || {})) {
    if (prazo !== 'data') add(`ust.${prazo.replace(/\s+/g, '')}@${ust.curva.data}`, `Treasury ${prazo} (curva do dia)`, v, '%', 2, ust.curva.data, ust.fonte);
  }
  add(`pce12@${i.pce12?.data?.slice(0, 7)}`, `PCE em 12 meses (${mesBr(i.pce12?.data)})`, fin(i.pce12?.valor) ? i.pce12.valor * 100 : null, '%', 1, i.pce12?.data, i.pce12?.fonte);
  add(`pcenucleo12@${i.pceNucleo12?.data?.slice(0, 7)}`, `Núcleo do PCE em 12 meses (${mesBr(i.pceNucleo12?.data)})`, fin(i.pceNucleo12?.valor) ? i.pceNucleo12.valor * 100 : null, '%', 1, i.pceNucleo12?.data, i.pceNucleo12?.fonte);
  pontosDaSerie(fatos, { prefixo: 'sp500', rotulo: 'S&P 500, fechamento (pontos)', unidade: 'pts', casas: 0, fonte: i.sp500?.fonte, serie: [...(i.sp500?.serie || []), ...(i.sp500 ? [i.sp500] : [])], referencia: ref });
  const br_ = i.brent;
  pontosDaSerie(fatos, { prefixo: 'brent', rotulo: 'Brent futuro, primeiro contrato não vencido (US$/barril)', unidade: 'US$', casas: 2, fonte: br_?.fonte, serie: [...(br_?.serie || []), ...(br_?.valor ? [br_] : [])], referencia: ref });

  // Indicadores acrescentados depois do mapeamento das cartas de ago a nov/2026.
  const pct = (v) => (fin(v) ? v * 100 : null);
  add(`cpi12@${i.cpi12?.data?.slice(0, 7)}`, `CPI dos EUA em 12 meses (${mesBr(i.cpi12?.data)})`, pct(i.cpi12?.valor), '%', 1, i.cpi12?.data, i.cpi12?.fonte);
  add(`cpinucleo12@${i.cpiNucleo12?.data?.slice(0, 7)}`, `Núcleo do CPI dos EUA em 12 meses (${mesBr(i.cpiNucleo12?.data)})`, pct(i.cpiNucleo12?.valor), '%', 1, i.cpiNucleo12?.data, i.cpiNucleo12?.fonte);
  for (const h of i.payroll?.historico || []) add(`payroll@${h.data.slice(0, 7)}`, `Payroll dos EUA, vagas criadas no mês, em milhares (${mesBr(h.data)})`, h.valor, 'mil', 0, h.data, i.payroll.fonte);
  add(`desemprego.eua@${i.desemprego?.data?.slice(0, 7)}`, `Taxa de desemprego dos EUA (${mesBr(i.desemprego?.data)})`, i.desemprego?.valor, '%', 1, i.desemprego?.data, i.desemprego?.fonte);
  for (const h of i.pib?.historico || []) {
    const tri = `${h.data.slice(0, 4)}T${Math.floor(Number(h.data.slice(5, 7)) / 3) + 1}`;
    add(`pib.eua@${tri}`, `PIB dos EUA no ${tri}, trimestre anualizado`, h.valor, '%', 1, h.data, i.pib.fonte);
  }
  for (const h of (i.hipoteca30?.serie || []).slice(-8)) add(`hipoteca30@${h.data}`, 'Hipoteca de 30 anos nos EUA (Freddie Mac, semanal)', h.valor, '%', 2, h.data, i.hipoteca30.fonte);
  add('vix', `VIX (${br(i.vix?.data)})`, i.vix?.valor, 'pts', 2, i.vix?.data, i.vix?.fonte);
  for (const d of i.dotPlot?.pontos || []) add(`dotplot.${d.data.slice(0, 4)}`, `Fed, mediana do dot plot para o fim de ${d.data.slice(0, 4)}`, d.valor, '%', 1, null, i.dotPlot.fonte);
  pontosDaSerie(fatos, { prefixo: 'nasdaq', rotulo: 'Nasdaq Composite, fechamento (pontos)', unidade: 'pts', casas: 0, fonte: i.nasdaq?.fonte, serie: i.nasdaq?.serie, referencia: ref , dias: 15 });
  pontosDaSerie(fatos, { prefixo: 'ust30', rotulo: 'Treasury de 30 anos (rendimento)', unidade: '%', casas: 2, fonte: i.ust30?.fonte, serie: i.ust30?.serie, referencia: ref , dias: 15 });
  pontosDaSerie(fatos, { prefixo: 'spread10x2', rotulo: 'Treasuries, 10 anos menos 2 anos (pp)', unidade: 'pp', casas: 2, fonte: i.spread10x2?.fonte, serie: i.spread10x2?.serie, referencia: ref , dias: 15 });
  pontosDaSerie(fatos, { prefixo: 'ouro', rotulo: 'Ouro futuro COMEX (US$/onça)', unidade: 'US$', casas: 0, fonte: i.ouro?.fonte, serie: i.ouro?.serie, referencia: ref , dias: 15 });
  pontosDaSerie(fatos, { prefixo: 'bitcoin', rotulo: 'Bitcoin (US$, Coinbase)', unidade: 'US$', casas: 0, fonte: i.bitcoin?.fonte, serie: i.bitcoin?.serie, referencia: ref , dias: 15 });
  pontosDaSerie(fatos, { prefixo: 'dolar', rotulo: 'Dólar à vista (R$, Fed H.10, meio-dia em Nova York)', unidade: 'R$', casas: 4, fonte: cam.spot?.fonte, serie: cam.spot?.serie, referencia: ref });
  for (const dia of m.juros?.diFuturo?.serie || []) {
    for (const [c, v] of Object.entries(dia.contratos)) add(`di.${c.slice(3)}@${dia.data}`, `DI futuro ${c} (jan/${c.slice(-2)}), último negócio do dia`, v, '%', 2, dia.data, m.juros.diFuturo.fonte);
  }

  // Painel aprofundado (05/11/2026): qualidade da inflação, atividade, crédito, fiscal, externo,
  // condições financeiras globais e commodities. Só o último ponto entra, para o catálogo não pesar.
  const um = (id, rotulo, o, unidade, casas, campo = 'valor') => { if (o) add(id, rotulo, o[campo], unidade, casas, o.data, o.fonte); };
  const nomesNucleo = { ms: 'médias aparadas com suavização', ma: 'médias aparadas sem suavização', ex0: 'exclusão EX0', dp: 'dupla ponderação' };
  for (const [k, nome] of Object.entries(nomesNucleo)) um(`nucleo.${k}12@${inf.nucleos?.[k]?.data?.slice(0, 7)}`, `Núcleo do IPCA (${nome}) em 12 meses (${mesBr(inf.nucleos?.[k]?.data)})`, inf.nucleos?.[k], '%', 2);
  const contas = contasDaCasa(m);
  const mn = contas.mediaNucleos;
  if (mn) add(`nucleo.media12@${mn.data.slice(0, 7)}`, `Média dos quatro núcleos do IPCA no painel (MS, MA, EX0, DP) em 12 meses (${mesBr(mn.data)})`, mn.valor, '%', 2, mn.data, 'Cálculo Brazil Wealth · BCB');
  um(`ipca.servicos12@${inf.servicos12?.data?.slice(0, 7)}`, `IPCA serviços em 12 meses (${mesBr(inf.servicos12?.data)})`, inf.servicos12, '%', 2);
  um(`ipca.livres12@${inf.livres12?.data?.slice(0, 7)}`, `IPCA itens livres em 12 meses (${mesBr(inf.livres12?.data)})`, inf.livres12, '%', 2);
  um(`ipca.monitorados12@${inf.monitorados12?.data?.slice(0, 7)}`, `IPCA preços monitorados em 12 meses (${mesBr(inf.monitorados12?.data)})`, inf.monitorados12, '%', 2);
  um(`ipca.difusao@${inf.difusao?.data?.slice(0, 7)}`, `Difusão do IPCA, % dos itens em alta (${mesBr(inf.difusao?.data)})`, inf.difusao, '%', 1);
  um(`igpm12@${inf.igpm12?.data?.slice(0, 7)}`, `IGP-M em 12 meses (${mesBr(inf.igpm12?.data)})`, inf.igpm12, '%', 2);
  um(`focus.ipca12m@${inf.expectativa12m?.data}`, `Focus, IPCA esperado para os próximos 12 meses (suavizada, ${br(inf.expectativa12m?.data)})`, inf.expectativa12m, '%', 2);
  const at = m.atividade || {};
  if (at.ibcbr) {
    add(`ibcbr.mes@${at.ibcbr.data.slice(0, 7)}`, `IBC-Br, variação no mês com ajuste sazonal (${mesBr(at.ibcbr.data)})`, at.ibcbr.mes, '%', 2, at.ibcbr.data, at.ibcbr.fonte);
    add(`ibcbr.doze@${at.ibcbr.data.slice(0, 7)}`, `IBC-Br contra o mesmo mês do ano anterior (${mesBr(at.ibcbr.data)})`, at.ibcbr.doze, '%', 2, at.ibcbr.data, at.ibcbr.fonte);
  }
  if (at.desocupacao) add(`desocupacao@${at.desocupacao.codigo}`, `Taxa de desocupação, PNAD Contínua (${at.desocupacao.periodo})`, at.desocupacao.valor, '%', 1, null, at.desocupacao.fonte);
  const cr = at.credito || {};
  um(`credito.inadpf@${cr.inadimplenciaPF?.data?.slice(0, 7)}`, `Inadimplência do crédito à pessoa física, acima de 90 dias (${mesBr(cr.inadimplenciaPF?.data)})`, cr.inadimplenciaPF, '%', 2);
  um(`credito.endividamento@${cr.endividamento?.data?.slice(0, 7)}`, `Endividamento das famílias com o SFN, % da renda de 12 meses (${mesBr(cr.endividamento?.data)})`, cr.endividamento, '%', 2);
  um(`credito.comprometimento@${cr.comprometimento?.data?.slice(0, 7)}`, `Comprometimento da renda das famílias com o serviço da dívida (${mesBr(cr.comprometimento?.data)})`, cr.comprometimento, '%', 2);
  um(`credito.pib@${cr.creditoPib?.data?.slice(0, 7)}`, `Saldo de crédito em % do PIB (${mesBr(cr.creditoPib?.data)})`, cr.creditoPib, '%', 2);
  um(`credito.juro@${cr.juroMedio?.data?.slice(0, 7)}`, `Taxa média de juros do crédito, % ao ano (${mesBr(cr.juroMedio?.data)})`, cr.juroMedio, '%', 2);
  um(`credito.spread@${cr.spread?.data?.slice(0, 7)}`, `Spread médio do crédito, pp (${mesBr(cr.spread?.data)})`, cr.spread, 'pp', 2);
  const fi = m.fiscal || {};
  um(`fiscal.dlsp@${fi.dividaLiquida?.data?.slice(0, 7)}`, `Dívida líquida do setor público, % do PIB (${mesBr(fi.dividaLiquida?.data)})`, fi.dividaLiquida, '%', 1);
  um(`fiscal.nominal12m@${fi.nominal12m?.data?.slice(0, 7)}`, `Resultado nominal do setor público em 12 meses, % do PIB, negativo é déficit (${mesBr(fi.nominal12m?.data)})`, fi.nominal12m, '%', 2);
  um(`fiscal.juros12m@${fi.juros12m?.data?.slice(0, 7)}`, `Juros nominais do setor público em 12 meses, % do PIB (${mesBr(fi.juros12m?.data)})`, fi.juros12m, '%', 2);
  const ex = m.externo || {};
  um(`externo.tc12m@${ex.transacoes12m?.data?.slice(0, 7)}`, `Transações correntes em 12 meses, % do PIB (${mesBr(ex.transacoes12m?.data)})`, ex.transacoes12m, '%', 2);
  if (ex.reservas) add(`externo.reservas@${ex.reservas.data}`, 'Reservas internacionais, US$ bilhões', ex.reservas.valor / 1000, 'US$ bi', 1, ex.reservas.data, ex.reservas.fonte);
  if (ex.balanca12m) add(`externo.balanca12m@${ex.balanca12m.data.slice(0, 7)}`, `Saldo da balança comercial em 12 meses, US$ bilhões (${mesBr(ex.balanca12m.data)})`, ex.balanca12m.valor / 1000, 'US$ bi', 1, ex.balanca12m.data, ex.balanca12m.fonte);
  const va = m.bolsa?.valuation;
  if (va) {
    add(`ibov.pl@${va.data}`, `Ibovespa, P/L pelo lucro de 12 meses, média ponderada pelo peso no índice (${va.papeis} papéis, ${va.comPrejuizo?.length || 0} com prejuízo)`, va.pl, 'x', 2, va.data, va.fonte);
    add(`ibov.lucrosobrepreco@${va.data}`, 'Ibovespa, lucro sobre preço (inverso do P/L)', va.lucroSobrePreco, '%', 2, va.data, va.fonte);
  }
  um(`hy@${i.highYield?.data}`, 'Spread do high yield americano sobre o Treasury (OAS, pp)', i.highYield, 'pp', 2);
  um(`ig@${i.grauInvestimento?.data}`, 'Spread do grau de investimento americano sobre o Treasury (OAS, pp)', i.grauInvestimento, 'pp', 2);
  um(`emcorp@${i.creditoEmergente?.data}`, 'Spread do crédito corporativo de emergentes sobre o Treasury (OAS, pp)', i.creditoEmergente, 'pp', 2);
  um(`breakeven5@${i.implicita5?.data}`, 'Inflação implícita de 5 anos nos EUA', i.implicita5, '%', 2);
  um(`breakeven10@${i.implicita10?.data}`, 'Inflação implícita de 10 anos nos EUA', i.implicita10, '%', 2);
  um(`tips10@${i.juroReal10?.data}`, 'Juro real do TIPS de 10 anos', i.juroReal10, '%', 2);
  um(`premioprazo10@${i.premioPrazo10?.data}`, 'Prêmio de prazo do Treasury de 10 anos (Kim-Wright)', i.premioPrazo10, 'pp', 2);
  um(`nfci@${i.nfci?.data}`, 'Índice de condições financeiras do Chicago Fed (NFCI; negativo = mais frouxas que a média)', i.nfci, 'pts', 2);
  um(`seguro@${i.pedidosSeguro?.data}`, 'Pedidos iniciais de seguro-desemprego nos EUA (semana)', i.pedidosSeguro, 'pedidos', 0);
  um(`jolts@${i.vagas?.data?.slice(0, 7)}`, `Vagas abertas nos EUA, JOLTS, milhares (${mesBr(i.vagas?.data)})`, i.vagas, 'mil', 0);
  if (i.balancoFed) add(`fed.balanco@${i.balancoFed.data}`, 'Ativos totais do Fed, US$ trilhões', i.balancoFed.valor / 1e6, 'US$ tri', 2, i.balancoFed.data, i.balancoFed.fonte);
  um(`dxy.amplo@${i.dolarGlobal?.data}`, 'Índice amplo do dólar (Fed)', i.dolarGlobal, 'pts', 2);
  um(`bce@${i.bce?.data}`, 'BCE, taxa de depósito', i.bce, '%', 2);
  um(`bund10@${i.bund10?.data?.slice(0, 7)}`, `Bund alemão de 10 anos, média de ${mesBr(i.bund10?.data)}`, i.bund10, '%', 2);
  um(`michigan@${i.michigan?.data?.slice(0, 7)}`, `Confiança do consumidor, Universidade de Michigan (${mesBr(i.michigan?.data)})`, i.michigan, 'pts', 1);
  um(`minerio@${i.minerio?.data}`, 'Minério de ferro 62% Fe CFR China (US$/t)', i.minerio, 'US$', 2);
  um(`cobre@${i.cobre?.data}`, 'Cobre futuro COMEX (US$/libra)', i.cobre, 'US$', 2);
  um(`soja@${i.soja?.data}`, 'Soja futura CBOT (centavos de US$/bushel)', i.soja, 'pts', 2);

  // Referências fixas que a carta cita todo mês. Mudou a regra, muda aqui.
  add('meta.centro', 'Meta de inflação do CMN, centro (meta contínua)', 3, '%', 2, null, 'CMN · Resolução 5.141/2024');
  add('meta.teto', 'Meta de inflação do CMN, teto do intervalo de tolerância', 4.5, '%', 2, null, 'CMN · Resolução 5.141/2024');
  add('meta.piso', 'Meta de inflação do CMN, piso do intervalo de tolerância', 1.5, '%', 2, null, 'CMN · Resolução 5.141/2024');
  add('limiar.juroreal', 'Limiar de alerta de dominância fiscal da casa para o juro real (IPCA+)', 8, '%', 0, null, 'Comitê BW · critério da carta');

  // ---------------------------------------------------------------- contas da casa
  //
  // Os enquadramentos que as cartas repetem (mapeamento de ago a nov/2026), calculados aqui para
  // o modelo citar como "painel" em vez de fazer a conta de cabeça. Cada um diz a fórmula no rótulo.
  const meta = { teto: 4.5 };
  const selicV = j.selic?.valor;
  const ipcaV = inf.ipca12?.valor;
  if (fin(selicV) && fin(ipcaV)) add('casa.cdireal', `CDI real ex-post: (1 + Selic ${selicV.toLocaleString("pt-BR")}%) / (1 + IPCA 12m ${ipcaV.toLocaleString("pt-BR")}%) − 1`, ((1 + selicV / 100) / (1 + ipcaV / 100) - 1) * 100, '%', 1, j.selic?.data, 'Cálculo Brazil Wealth · BCB');
  if (fin(selicV) && fin(ff?.alvoAte)) add('casa.selicmenosfed', `Diferencial Selic menos teto do Fed Funds (pp)`, selicV - ff.alvoAte, 'pp', 2, ff?.data, 'Cálculo Brazil Wealth · BCB · NY Fed');
  const verticeDe = (c, a) => c?.vertices?.find((v) => Math.abs(v.anos - a) < 1e-9);
  const reais = (j.curvaAtual?.vertices || []).filter((v) => fin(v.ipca) && v.anos >= 1 && v.anos <= 10 && Number.isInteger(v.anos));
  if (reais.length) {
    const pico = reais.reduce((a, b) => (b.ipca > a.ipca ? b : a));
    add('casa.juroreal.pico', `Juro real (ETTJ IPCA+) mais alto entre 1 e 10 anos, no vértice de ${pico.anos} anos (${br(j.curvaAtual.data)})`, pico.ipca, '%', 2, j.curvaAtual.data, j.fonteCurva);
    add('casa.juroreal.distancia8', `Distância do pico do juro real ao limiar de alerta de 8% (pp; negativo = abaixo)`, pico.ipca - 8, 'pp', 2, j.curvaAtual.data, 'Cálculo Brazil Wealth · ANBIMA');
  }
  for (const a of [1, 5, 10]) {
    const v = verticeDe(j.curvaAtual, a)?.implicita;
    if (fin(v)) add(`casa.implicita.${a}a.menosteto`, `Inflação implícita de ${a} ano(s) menos o teto da meta de 4,50% (pp)`, v - meta.teto, 'pp', 2, j.curvaAtual.data, 'Cálculo Brazil Wealth · ANBIMA');
  }
  const p1 = verticeDe(j.curvaAtual, 1)?.pre;
  const p10 = verticeDe(j.curvaAtual, 10)?.pre;
  if (fin(p1) && fin(p10)) add('casa.pre.inclinacao', 'Inclinação da curva pré: vértice de 10 anos menos o de 1 ano (pp)', p10 - p1, 'pp', 2, j.curvaAtual.data, 'Cálculo Brazil Wealth · ANBIMA');
  // Juro real EX-ANTE (contra a inflação esperada, que é o que a política monetária mira), prêmio da
  // bolsa sobre o juro real longo e a distância dos núcleos ao teto. Fórmulas em app/js/bw-contas.js.
  const v2 = (x) => x.toFixed(2).replace('.', ',');
  const ja = contas.jurorealExAnte;
  if (ja) add('casa.jurorealexante', `Juro real ex-ante de 1 ano: (1 + pré 1 ano ETTJ ${v2(ja.pre1)}%) / (1 + IPCA esperado 12m Focus ${v2(ja.exp12)}%) − 1`, ja.valor, '%', 2, ja.data, 'Cálculo Brazil Wealth · ANBIMA · BCB');
  const sr = contas.selicRealExAnte;
  if (sr) add('casa.selicrealexante', `Selic real ex-ante: (1 + Selic ${v2(sr.selic)}%) / (1 + IPCA esperado 12m ${v2(sr.exp12)}%) − 1`, sr.valor, '%', 2, sr.data, 'Cálculo Brazil Wealth · BCB');
  const pb = contas.premioBolsa;
  if (pb) add('casa.premiobolsa', `Prêmio da bolsa: lucro sobre preço do Ibovespa (${v2(pb.lucroSobrePreco)}%) menos o juro real de 10 anos da ETTJ IPCA+ (${v2(pb.real10)}%), em pp`, pb.valor, 'pp', 2, pb.data, 'Cálculo Brazil Wealth · B3 · CVM · ANBIMA');
  if (mn) add('casa.nucleos.menosteto', 'Média dos núcleos do IPCA em 12 meses menos o teto da meta de 4,50% (pp)', mn.menosTeto, 'pp', 2, mn.data, 'Cálculo Brazil Wealth · BCB');
  const et = contas.expectativaMenosTeto;
  if (et) add('casa.expectativa.menosteto', 'IPCA esperado para 12 meses (Focus) menos o teto da meta de 4,50% (pp)', et.valor, 'pp', 2, et.data, 'Cálculo Brazil Wealth · BCB');
  // r − g: primário que estabiliza a dívida, s* = (r − g) / (1 + g) · d (fórmula da carta de nov/2026),
  // com r = juro real da ETTJ e g = PIB do Focus. As hipóteses vão no rótulo.
  const d = m.fiscal?.dividaBruta?.valor;
  const anoFocus = Number(String(m.focus?.datas?.hoje || ref).slice(0, 4));
  for (const ano of [anoFocus, anoFocus + 1]) {
    const g = m.focus?.tabela?.find((l) => l.indicador === 'PIB Total' && l.ano === String(ano))?.hoje;
    for (const prazo of [5, 10]) {
      const r = verticeDe(j.curvaAtual, prazo)?.ipca;
      if (fin(d) && fin(g) && fin(r)) {
        add(`casa.primarioestabiliza.r${prazo}a.g${ano}`, `Primário que estabiliza a dívida, % do PIB: s* = (r − g)/(1 + g) × dívida, com r = juro real ETTJ ${prazo} anos (${r.toFixed(2).replace('.', ',')}%), g = PIB Focus ${ano} (${g.toFixed(2).replace('.', ',')}%), dívida bruta ${d.toFixed(1).replace('.', ',')}% do PIB`, ((r - g) / (100 + g)) * d, '%', 1, j.curvaAtual?.data, 'Cálculo Brazil Wealth · ANBIMA · BCB');
      }
    }
  }
  // O número da casa é o dos cartões e do mapa de calor do PDF (juro real de 5 anos, PIB Focus do ano
  // seguinte): com as quatro combinações soltas, a manchete do fiscal saía com uma e os cartões com outra.
  const base = fatos.find((f) => f.id === `casa.primarioestabiliza.r5a.g${anoFocus + 1}`);
  if (base) add('casa.primarioestabiliza.base', `${base.rotulo}. É o número da casa, o dos cartões e do mapa de calor do PDF`, base.valor, '%', 1, base.data, base.fonte);
  const prim = m.fiscal?.primario12m?.valor;
  if (fin(prim)) {
    const melhor = fatos.filter((f) => /^casa\.primarioestabiliza\.r\d/.test(f.id)).map((f) => f.valor);
    if (melhor.length) add('casa.distanciafiscal', `Distância entre o menor primário que estabiliza a dívida, a combinação de r e g mais favorável, e o primário observado em 12 meses (${prim.toFixed(2).replace('.', ',')}%), em pp do PIB. Sensibilidade, não o número da casa`, Math.min(...melhor) - prim, 'pp', 1, m.fiscal.primario12m.data, 'Cálculo Brazil Wealth · BCB');
    if (base) add('casa.distanciafiscal.base', `Distância entre o primário que estabiliza a dívida no número da casa (juro real ETTJ 5 anos, PIB Focus ${anoFocus + 1}) e o primário observado em 12 meses (${prim.toFixed(2).replace('.', ',')}%), em pp do PIB. É o número dos cartões do PDF`, base.valor - prim, 'pp', 1, m.fiscal.primario12m.data, 'Cálculo Brazil Wealth · ANBIMA · BCB');
  }

  // Id repetido quebraria a verificação em silêncio: o último venceria.
  const unicos = new Map();
  for (const f of fatos) if (!unicos.has(f.id)) unicos.set(f.id, f);
  return [...unicos.values()];
}

/** Texto do catálogo para o modelo: uma linha por fato, com o número já como a carta escreve. */
export function catalogoEmTexto(fatos) {
  const fmt = (f) => {
    const n = f.valor.toLocaleString('pt-BR', { minimumFractionDigits: f.casas, maximumFractionDigits: f.casas });
    return f.unidade === '%' ? `${n}%` : f.unidade === 'R$' ? `R$ ${n}` : f.unidade === 'US$' ? `US$ ${n}` : n;
  };
  return fatos.map((f) => `${f.id} | ${fmt(f)} | ${f.rotulo}${f.data ? ` | ${String(f.data).length === 10 ? br(f.data) : f.data}` : ''} | ${f.fonte || ''}`).join('\n');
}
