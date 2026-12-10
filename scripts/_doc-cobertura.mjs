// Início de cobertura da The Link Research, formato nota (A4 retrato). Foco fundamentalista.
//
// Como no Trade Idea, o JSON do analista traz a opinião (recomendação, tese, riscos) e as PREMISSAS do modelo;
// as contas saem daqui: o histórico vem das demonstrações da CVM (historico/balancos), as projeções e o fluxo de caixa
// descontado são calculados das premissas, e o preço-alvo é o resultado do modelo, não um número digitado. Assim o
// motor só precisa trocar premissas e textos, e o documento nunca mostra um alvo que o próprio modelo não sustenta.

import {
  ANALISTAS, RECOMENDACOES, documento, disclaimer, svgLinhas, svgBarras, svgBanda,
  abertura, tabela, dados, secao, paragrafos, legendaTabela, legendaGrafico, legenda, destaques, fonte, reiniciarNumeracao, COR, logoDe,
  num, reais, pct, mult, bi, dataBr, dataExtenso, mesAno, txt, esc, marca,
} from './_doc-research.mjs';
import { nomeDaEmpresa } from '../app/js/nomes.js';

const ANOS_HISTORICO = 6;

/** Ano a ano, só exercícios completos (DFP de 12 meses). */
function anuais(balancos) {
  return (balancos?.anual || []).filter((a) => a.mesesDoFluxo === 12 || a.tipo === 'DFP').map((a) => {
    const da = Math.abs(a.depreciacaoAmortizacao || 0);
    const ebitda = (a.ebit ?? 0) + da;
    const divida = (a.dividaCurto || 0) + (a.dividaLongo || 0);
    const caixa = (a.caixa || 0) + (a.aplicacoesCurto || 0);
    return {
      ano: +a.fim.slice(0, 4), receita: a.receita, ebit: a.ebit, ebitda, da, lucro: a.lucroControladores ?? a.lucroLiquido,
      fco: a.caixaOperacional, capex: a.capex, fcl: (a.caixaOperacional ?? 0) + (a.capex ?? 0), dividendos: Math.abs(a.dividendosPagos || 0),
      pl: a.patrimonioLiquido - (a.naoControladores || 0), dividaLiquida: divida - caixa, minoritarios: a.naoControladores || 0,
    };
  });
}

/**
 * Projeção e fluxo de caixa descontado ao custo médio de capital (FCFF), em reais nominais.
 * `p` = premissas do analista; `base` = último exercício fechado.
 * O preço-alvo é para o fim do ano seguinte ao primeiro projetado (12 meses à frente): os fluxos dos anos depois dele
 * são trazidos a essa data, mais a perpetuidade de Gordon no último ano.
 */
export function modelo(p, base, acoes, balanco = base) {
  const anos = p.crescimento.map((_, k) => base.ano + 1 + k);
  const proj = [];
  let receitaAnt = base.receita;
  anos.forEach((ano, k) => {
    const receita = receitaAnt * (1 + p.crescimento[k]);
    const ebit = receita * p.margemEbit[k];
    const da = receita * p.daReceita;
    const capex = receita * p.capexReceita[k];
    const giro = (receita - receitaAnt) * p.giroDaVariacao;
    const nopat = ebit * (1 - p.aliquota);
    const fcff = nopat + da - capex - giro;
    const lucro = (ebit + receita * p.resultadoFinanceiroReceita) * (1 - p.aliquota) * (1 - p.minoritariosLucro);
    proj.push({ ano, receita, cresc: receita / receitaAnt - 1, ebit, ebitda: ebit + da, da, capex, giro, nopat, fcff, lucro, margemEbitda: (ebit + da) / receita, margemLiquida: lucro / receita, lpa: lucro / acoes, dividendos: lucro * p.payout });
    receitaAnt = receita;
  });

  const avaliar = (wacc, g) => {
    const dataAlvo = anos[1];
    const fluxos = proj.filter((x) => x.ano > dataAlvo);
    let ev = 0;
    fluxos.forEach((x, k) => { ev += x.fcff / (1 + wacc) ** (k + 1); });
    const ult = proj[proj.length - 1];
    const terminal = ult.fcff * (1 + g) / (wacc - g);
    const vpTerminal = terminal / (1 + wacc) ** fluxos.length;
    ev += vpTerminal;
    const equity = ev - balanco.dividaLiquida - balanco.minoritarios;
    return { ev, terminal, vpTerminal, equity, porAcao: equity / acoes, pesoTerminal: vpTerminal / ev };
  };
  const central = avaliar(p.wacc, p.g);
  const passosW = [-0.01, -0.005, 0, 0.005, 0.01];
  const passosG = [-0.01, -0.005, 0, 0.005, 0.01];
  const sensibilidade = passosW.map((dw) => passosG.map((dg) => avaliar(p.wacc + dw, p.g + dg).porAcao));
  return { anos, proj, central, sensibilidade, passosW, passosG, dataAlvo: anos[1] };
}

export function dadosDaCobertura({ ideia, precos, empresa, universo, balancos, ibov }) {
  const analista = ANALISTAS[ideia.analista];
  if (!analista) throw new Error(`analista desconhecido: ${ideia.analista}`);
  const rec = RECOMENDACOES[ideia.recomendacao];
  if (!rec) throw new Error(`recomendação desconhecida: ${ideia.recomendacao}`);

  const hist = anuais(balancos);
  const base = hist[hist.length - 1];
  const acoes = empresa.acoes;
  const preco = precos.c[precos.c.length - 1];
  const dataPreco = precos.d[precos.d.length - 1];
  // O balanço que vale para o valuation é o mais recente (trimestre), não o do último exercício: aquisição e
  // dívida nova no ano mudam o caminho do valor da firma ao valor do acionista.
  const ind0 = empresa.indicadores || {};
  const triUlt = (balancos?.trimestral || []).at(-1);
  const balanco = {
    dividaLiquida: Number.isFinite(ind0.dividaLiquida) ? ind0.dividaLiquida : base.dividaLiquida,
    minoritarios: triUlt?.naoControladores ?? base.minoritarios,
    data: triUlt?.fim || `${base.ano}-12-31`,
  };
  const m = modelo(ideia.premissas, base, acoes, balanco);
  const alvo = Math.round(m.central.porAcao * 10) / 10;
  const potencial = alvo / preco - 1;
  const ind = empresa.indicadores || {};

  // dois anos de preço contra o Ibovespa, em base 100
  const ini = precos.d.length - 504;
  const datas = precos.d.slice(ini);
  const ibovMapa = new Map(ibov.d.map((d, k) => [d, ibov.c[k]]));
  const p0 = precos.c[ini]; const i0 = ibovMapa.get(datas[0]);
  const serieP = precos.c.slice(ini).map((c) => c / p0 * 100);
  const serieI = datas.map((d) => (ibovMapa.has(d) ? ibovMapa.get(d) / i0 * 100 : null));

  const ultimos = hist.slice(-ANOS_HISTORICO);
  const e1 = m.proj[0]; const e2 = m.proj[1];
  const valorMercado = preco * acoes;
  const ev = valorMercado + balanco.dividaLiquida + balanco.minoritarios;

  // pares: os do analista, com os mesmos indicadores do universo
  const porTicker = new Map(universo.map((x) => [x.ticker, x]));
  const pares = [empresa.ticker, ...(ideia.pares || [])].map((t) => porTicker.get(t)).filter(Boolean).map((x) => ({
    ticker: x.ticker, nome: nomeDaEmpresa(x.ticker, x.nome), eu: x.ticker === empresa.ticker, valorDeMercado: x.valorDeMercado,
    pl: x.indicadores?.pl, evEbitda: x.indicadores?.evEbitda, roe: x.indicadores?.roe, margemEbitda: x.indicadores?.margemEbitda, dy: x.indicadores?.dy,
  }));

  // último trimestre contra o mesmo trimestre do ano anterior
  const tris = (balancos?.trimestral || []).filter((t) => t.mesesDoFluxo === 3);
  const tU = tris.at(-1);
  const tA = tU && tris.find((t) => t.fim === `${+tU.fim.slice(0, 4) - 1}${tU.fim.slice(4)}`);
  const triRot = (t) => `${Math.ceil(+t.fim.slice(5, 7) / 3)}T${t.fim.slice(2, 4)}`;
  const trimestre = tU && tA ? {
    rot: triRot(tU), rotAnt: triRot(tA),
    linhas: [
      ['Receita líquida', tU.receita, tA.receita, 'v'],
      ['EBITDA', tU.ebitda, tA.ebitda, 'v'],
      ['Margem EBITDA', tU.ebitda / tU.receita, tA.ebitda / tA.receita, 'm'],
      ['Lucro dos controladores', tU.lucroControladores, tA.lucroControladores, 'v'],
      ['Margem líquida', tU.lucroControladores / tU.receita, tA.lucroControladores / tA.receita, 'm'],
      ['Caixa das operações', tU.caixaOperacional, tA.caixaOperacional, 'v'],
    ],
  } : null;

  const mult5 = balancos?.multiplos;
  const plHist = mult5 ? { datas: mult5.d, valores: mult5.pl, est: mult5.estatisticas.pl } : null;

  return {
    tipo: 'cobertura',
    exemplo: !!ideia.exemplo,
    data: ideia.data, analista, rec,
    ticker: ideia.ticker, nome: ideia.nome || empresa.nome, setor: [empresa.setor, empresa.subsetor].filter(Boolean).join(' · '),
    manchete: ideia.manchete, tese: ideia.tese || [], empresaTexto: ideia.empresa || [], teseDetalhe: ideia.teseDetalhe || [],
    riscos: ideia.riscos || [], catalisadores: ideia.catalisadores || [], monitorar: ideia.monitorar || [],
    resumo: ideia.resumo || ideia.tese || [], resultadosTexto: ideia.resultados || [], projecoesTexto: ideia.projecoes || [],
    visao: ideia.visao || null, criterio: ideia.criterio || null, trimestre, segmento: empresa.segmento,
    preco, dataPreco, alvo, potencial, valorMercado, ev, liquidez: empresa.liquidez,
    min52: empresa.risco?.min52, max52: empresa.risco?.max52, beta: empresa.risco?.beta1a,
    acoes, base, balanco, hist: ultimos, premissas: ideia.premissas, modelo: m,
    multiplosProj: m.proj.slice(0, 3).map((x) => ({ ano: x.ano, pl: preco / x.lpa, evEbitda: ev / x.ebitda, dy: x.dividendos / acoes / preco })),
    atuais: { pl: ind.pl, evEbitda: ind.evEbitda, roe: ind.roe, roic: ind.roic, margemEbitda: ind.margemEbitda, dy: ind.dy, divLiqEbitda: ind.divLiqEbitda, cagrReceita5: ind.cagrReceita5, cagrLucro5: ind.cagrLucro5 },
    grafico: { datas, serieP, serieI },
    pares, plHist, e1, e2,
  };
}

// ------------------------------------------------------------------ desenho

/**
 * Texto do analista com marcadores que o modelo preenche: {alvo}, {potencial}, {preco}, {pl1} (P/L do primeiro ano
 * projetado), {plMediana} (P/L mediano desde 2011), {anoAlvo}, {retornoTotal}. Assim o texto não fica com um número
 * que o modelo mudou.
 */
function preencher(s, d) {
  const mapa = {
    alvo: reais(d.alvo), potencial: pct(d.potencial, 1, true), preco: reais(d.preco), anoAlvo: String(d.modelo.dataAlvo),
    pl1: mult(d.multiplosProj[0]?.pl), plMediana: mult(d.plHist?.est.mediana), retornoTotal: pct(d.retornoTotal, 1, true),
  };
  return String(s).replace(/\{(\w+)\}/g, (x, k) => (k in mapa ? mapa[k] : x));
}
const tx = (s, d) => txt(preencher(s, d));
const ano2 = (a, est) => `${a}${est ? 'E' : ''}`;
const mi = (v) => num(v / 1e6, 1);
const AZUL = COR.cobalto; const AZUL2 = '#9fb3ff'; const TINTA = COR.tinta;

export function htmlCobertura(d, m = marca()) {
  reiniciarNumeracao();
  const M = d.modelo; const P = d.premissas; const C = M.central;
  const mp = d.multiplosProj;
  d.retornoTotal = d.potencial + (mp[1]?.dy || 0);
  const setor = d.setor.split(' · ')[0];
  const dp = dataBr(d.dataPreco);

  const topo = abertura({
    m, tipo: 'Início de cobertura', data: d.data, exemplo: d.exemplo,
    kicker: `Análise fundamentalista · ${setor}`,
    nome: d.nome, ticker: d.ticker, chips: ['B3', d.segmento].filter(Boolean), logo: logoDe(d.ticker),
    meta: [
      { rotulo: `Cotação ${dp.slice(0, 5)}`, valor: reais(d.preco) },
      { rotulo: '52 semanas', valor: `${num(d.min52)} – ${num(d.max52)}` },
      { rotulo: 'Analista', valor: esc(d.analista.nome), nota: esc(d.analista.credencial) },
    ],
    lead: preencher(d.manchete || '', d),
    cartao: {
      rotulo: d.rec.rotulo, cor: d.rec.cor,
      linhas: [[`Preço-alvo dez/${String(M.dataAlvo).slice(2)}`, reais(d.alvo)], ['Potencial', pct(d.potencial, 1, true)], ['Retorno total', pct(d.retornoTotal, 1, true)]],
    },
    numeros: [
      { rotulo: 'Valor de mercado', valor: bi(d.valorMercado).replace('R$ ', ''), nota: `R$ · EV de ${bi(d.ev)}` },
      { rotulo: `P/L ${mp[0].ano}E`, valor: mult(mp[0].pl), nota: `mediana: ${mult(d.plHist?.est.mediana)}` },
      { rotulo: `EV/EBITDA ${mp[0].ano}E`, valor: mult(mp[0].evEbitda), nota: `${mp[1].ano}E: ${mult(mp[1].evEbitda)}` },
      { rotulo: `Div. yield ${mp[1].ano}E`, valor: pct(mp[1].dy, 1), nota: `payout de ${pct(P.payout, 0)}` },
      { rotulo: 'Dív. líq./EBITDA', valor: `${num(d.atuais.divLiqEbitda, 1)}x`, nota: '12 meses' },
    ],
  });

  const gPreco = svgLinhas({ datas: d.grafico.datas, series: [{ nome: d.ticker, cor: AZUL, valores: d.grafico.serieP }, { nome: 'Ibovespa', cor: COR.tinta4, valores: d.grafico.serieI }], W: 328, H: 150, refLinha: 100 });
  const emNumeros = dados([
    ['Volume médio diário', bi(d.liquidez, 0)], ['ROE, 12 meses', pct(d.atuais.roe, 1)],
    ['Margem EBITDA, 12 meses', pct(d.atuais.margemEbitda, 1)], ['Crescimento da receita, 5 anos', `${pct(d.atuais.cagrReceita5, 1)} a.a.`],
  ], 1);

  // ---- 1 a empresa
  const h = d.hist;
  const u = h[h.length - 1];
  const gEmpresa = svgBarras({
    cats: h.map((x) => String(x.ano)), W: 524, H: 190,
    grupos: [
      { nome: 'Lucro', cor: AZUL, valores: h.map((x) => x.lucro / 1e9), rotulo: true },
      { nome: 'Caixa livre', cor: AZUL2, valores: h.map((x) => x.fcl / 1e9), rotulo: false },
      { nome: 'Dividendos', cor: TINTA, valores: h.map((x) => x.dividendos / 1e9), rotulo: false },
    ],
    formato: (v) => num(v, 2),
  });
  const fichaEmpresa = destaques([
    { rotulo: `Receita ${u.ano}`, valor: bi(u.receita), nota: `${pct(d.atuais.cagrReceita5, 1)} a.a. em 5 anos` },
    { rotulo: 'Margem EBITDA', valor: pct(d.atuais.margemEbitda, 1), nota: '12 meses' },
    { rotulo: 'ROE', valor: pct(d.atuais.roe, 1), nota: '12 meses' },
    { rotulo: 'Lucro ' + u.ano, valor: bi(u.lucro), nota: 'dos controladores' },
  ]);

  // ---- 3 últimos resultados
  const T = d.trimestre;
  const tTri = T ? tabela({
    cab: ['R$ milhões', T.rot, T.rotAnt, 'Variação'],
    linhas: T.linhas.map(([r, a, b, tipo]) => {
      const v = tipo === 'm' ? (a - b) * 100 : (b > 0 ? a / b - 1 : null);
      const txtV = tipo === 'm' ? `${v >= 0 ? '+' : ''}${num(v, 1)} p.p.` : pct(v, 1, true);
      return [`<b>${r}</b>`, tipo === 'm' ? pct(a, 1) : `<b>${mi(a)}</b>`, tipo === 'm' ? pct(b, 1) : mi(b), `<b class="${v >= 0 ? 'alta-t' : 'baixa-t'}">${txtV}</b>`];
    }),
  }) : '';

  // ---- 4 projeções
  const serie = [...d.hist.map((x) => ({ ...x, est: false })), ...M.proj.map((x) => ({ ...x, est: true }))];
  const gProj = svgBarras({
    cats: serie.map((x) => ano2(x.ano, x.est)), W: 682, H: 206,
    grupos: [{ nome: 'Receita', cor: AZUL, valores: serie.map((x) => x.receita / 1e9) }, { nome: 'Lucro', cor: TINTA, valores: serie.map((x) => x.lucro / 1e9) }],
    linha: { nome: 'Margem EBITDA', cor: COR.cobalto, valores: serie.map((x) => x.ebitda / x.receita) },
    formato: (v) => num(v, v >= 10 ? 0 : 1), destacarDesde: d.hist.length, rotuloProjecao: 'Projeção The Link Research',
  });
  const est = [...d.hist.slice(-2).map((x) => ({ ...x, est: false })), ...M.proj.slice(0, 4).map((x) => ({ ...x, est: true }))];
  const cresc = (k) => (k === 0 ? null : est[k].receita / est[k - 1].receita - 1);
  const lin = (r, f, forte) => [forte ? `<b>${r}</b>` : r, ...est.map((x, k) => (forte ? `<b>${f(x, k)}</b>` : f(x, k)))];
  const tEst = tabela({
    cab: ['', ...est.map((x) => (x.est ? `${x.ano}E` : `${x.ano}A`))],
    linhas: [
      lin('Receita líquida (R$ mi)', (x) => num(x.receita / 1e6, 0), true),
      lin('Crescimento', (x, k) => (k === 0 ? '–' : pct(cresc(k), 1))),
      lin('EBITDA (R$ mi)', (x) => num(x.ebitda / 1e6, 0), true),
      lin('Margem EBITDA', (x) => pct(x.ebitda / x.receita, 1)),
      lin('Lucro dos controladores (R$ mi)', (x) => num(x.lucro / 1e6, 0), true),
      lin('Lucro por ação (R$)', (x) => num(x.lucro / d.acoes, 2)),
      lin('P/L na cotação atual', (x) => mult(d.preco / (x.lucro / d.acoes))),
      lin('EV/EBITDA na cotação atual', (x) => mult(d.ev / x.ebitda)),
      lin('Dividend yield', (x) => (x.est ? pct(x.lucro * P.payout / d.acoes / d.preco, 1) : pct(x.dividendos / d.acoes / d.preco, 1))),
    ],
  });

  // ---- 5 valuation
  const tPrem = tabela({
    cab: ['Premissa', 'Valor'],
    linhas: [
      ['WACC nominal', pct(P.wacc, 1)], ['Crescimento na perpetuidade', pct(P.g, 1)],
      ['Alíquota efetiva de IR', pct(P.aliquota, 0)], ['Depreciação / receita', pct(P.daReceita, 1)],
      ['Capex / receita', pct(Math.max(...P.capexReceita), 1)], ['Giro / variação da receita', pct(P.giroDaVariacao, 0)],
    ],
  });
  const tPonte = tabela({
    cab: ['Do EV ao alvo', 'R$ mi'],
    linhas: [
      [`VP dos fluxos ${M.dataAlvo + 1}–${M.anos.at(-1)}`, mi(C.ev - C.vpTerminal)],
      ['VP do valor terminal', mi(C.vpTerminal)],
      [d.balanco.dividaLiquida > 0 ? '(−) Dívida líquida' : '(+) Caixa líquido', mi(Math.abs(d.balanco.dividaLiquida))],
      ['(−) Minoritários', mi(d.balanco.minoritarios)],
      ['<b>Valor do patrimônio</b>', `<b>${mi(C.equity)}</b>`],
      [`<b>Por ação, dez/${M.dataAlvo}</b>`, `<b>${reais(d.alvo)}</b>`],
    ],
  });
  const fluxos = M.proj.filter((x) => x.ano > M.dataAlvo);
  const tFcff = tabela({
    cab: ['R$ milhões', ...fluxos.map((x) => `${x.ano}E`)],
    classes: [, , , , , 'forte'],
    linhas: [
      ['EBIT', ...fluxos.map((x) => num(x.ebit / 1e6, 0))],
      ['(−) Impostos', ...fluxos.map((x) => num(-(x.ebit - x.nopat) / 1e6, 0))],
      ['(+) Depreciação', ...fluxos.map((x) => num(x.da / 1e6, 0))],
      ['(−) Capex', ...fluxos.map((x) => num(-x.capex / 1e6, 0))],
      ['(−) Capital de giro', ...fluxos.map((x) => num(-x.giro / 1e6, 0))],
      ['Fluxo de caixa livre da firma', ...fluxos.map((x) => num(x.fcff / 1e6, 0))],
    ],
  });
  const sens = `<table class="t sens"><thead><tr><th>WACC \\ g</th>${M.passosG.map((dg) => `<th>${pct(P.g + dg, 1)}</th>`).join('')}</tr></thead>
<tbody>${M.passosW.map((dw, i) => `<tr><td><b>${pct(P.wacc + dw, 1)}</b></td>${M.passosG.map((dg, j) => `<td class="${i === 2 && j === 2 ? 'dest' : ''}">${num(M.sensibilidade[i][j])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const evAlvo = d.alvo * d.acoes + d.balanco.dividaLiquida + d.balanco.minoritarios;
  const tImpl = tabela({
    cab: ['Múltiplo', 'Hoje', 'No alvo'],
    linhas: [
      ...mp.slice(0, 2).map((x) => [`P/L ${x.ano}E`, mult(x.pl), `<b>${mult(x.pl * d.alvo / d.preco)}</b>`]),
      [`EV/EBITDA ${mp[1].ano}E`, mult(mp[1].evEbitda), `<b>${mult(mp[1].evEbitda * evAlvo / d.ev)}</b>`],
      [`Div. yield ${mp[1].ano}E`, pct(mp[1].dy, 1), `<b>${pct(mp[1].dy * d.preco / d.alvo, 1)}</b>`],
    ],
  });
  const ph = d.plHist;
  const gPl = ph ? svgBanda({ datas: ph.datas, valores: ph.valores, media: ph.est.media, inferior: ph.est.banda.inferior, superior: ph.est.banda.superior, W: 328, H: 176 }) : '';
  const tPares = d.pares.length >= 3 ? tabela({
    cab: ['Empresa', 'Valor de mercado', 'P/L', 'EV/EBITDA', 'Mg. EBITDA', 'ROE', 'DY'],
    classes: d.pares.map((x) => (x.eu ? 'eu' : '')),
    linhas: d.pares.map((x) => [`<b>${esc(x.ticker)}</b>&nbsp; ${esc(x.nome)}`, bi(x.valorDeMercado), mult(x.pl), mult(x.evEbitda), pct(x.margemEbitda, 1), pct(x.roe, 1), pct(x.dy, 1)]),
  }) : '';

  // ---- 6 riscos e 7 monitorar
  const PESO = { alto: 'Alto', medio: 'Médio', baixo: 'Baixo', positivo: 'Positivo' };
  const tRiscos = tabela({
    cab: ['Risco', 'O que é', 'Efeito na tese', 'Peso'], esquerda: [0, 1, 2], larguras: ['21%', '33%', '33%', '13%'],
    linhas: d.riscos.map((r) => [`<b>${esc(r.risco)}</b>`, tx(r.oque, d), tx(r.efeito, d), `<span class="peso ${r.peso}">${PESO[r.peso] || esc(r.peso)}</span>`]),
  });
  const tMon = d.monitorar.length ? tabela({
    cab: ['Quando', 'Evento', 'Por que importa'], esquerda: [0, 1, 2], larguras: ['18%', '26%', '56%'],
    linhas: d.monitorar.map((x) => [`<b>${esc(x.quando)}</b>`, esc(x.evento), tx(x.porque, d)]),
  }) : '';

  const corpo = `
<style>table.sens th, table.sens td { text-align: center !important; padding-left: 4px; padding-right: 4px; } table.sens td:first-child, table.sens th:first-child { text-align: left !important; }</style>
${topo}
${secao('', 'Em resumo', `<ul class="pontos">${d.resumo.map((t) => `<li>${tx(t, d)}</li>`).join('')}</ul>`)}
<div class="col2 inteiro" style="margin-top:14px">
  <div>${legendaGrafico('Dois anos contra o Ibovespa (base 100)')}<div class="cap leg" style="margin:-4px 0 6px;justify-content:flex-start">${legenda([{ cor: AZUL, nome: d.ticker, tipo: 'linha' }, { cor: COR.tinta4, nome: 'Ibovespa', tipo: 'linha' }])}</div>${gPreco}${fonte(`Fonte: B3, preços até ${dp}.`)}</div>
  <div>${legendaTabela(`${d.ticker} em números`)}${emNumeros}${fonte('Fonte: B3 e CVM, 12 meses.')}</div>
</div>

${secao(1, 'A empresa', `${paragrafos(d.empresaTexto, (p) => tx(p, d))}
${fichaEmpresa}
<div class="inteiro">${legendaGrafico('Lucro, caixa livre e dividendos (R$ bi)', legenda([{ cor: AZUL, nome: 'Lucro' }, { cor: AZUL2, nome: 'Caixa livre' }, { cor: TINTA, nome: 'Dividendos' }]))}${gEmpresa}
${fonte('Fonte: demonstrações consolidadas entregues à CVM. Caixa livre: caixa das operações menos capex.')}</div>`)}

${secao(2, 'Tese de investimento', d.teseDetalhe.map((x, k) => `<div class="inteiro"><h3${k === 0 ? ' style="margin-top:0"' : ''}>${esc(x.titulo)}</h3>${paragrafos(x.texto, (p) => tx(p, d))}</div>`).join(''))}

${T ? secao(3, 'Últimos resultados', `${paragrafos(d.resultadosTexto, (p) => tx(p, d))}
<div class="inteiro">${legendaTabela(`${T.rot} contra ${T.rotAnt} (R$ milhões)`)}${tTri}${fonte('Fonte: ITR entregue à CVM.')}</div>`) : ''}

${secao(4, 'Projeções', `${paragrafos(d.projecoesTexto, (p) => tx(p, d))}
<div class="inteiro largo">${legendaGrafico('Receita e lucro, realizado e projetado (R$ bi)', legenda([{ cor: AZUL, nome: 'Receita' }, { cor: TINTA, nome: 'Lucro' }, { cor: COR.cobalto, nome: 'Margem EBITDA', tipo: 'linha' }]))}${gProj}</div>
<div class="inteiro largo">${legendaTabela('Resumo das estimativas')}${tEst}
${fonte(`Fonte: CVM (A, realizado) e The Link Research (E, estimado). Múltiplos sobre a cotação de ${dp}.`)}</div>`)}

${secao(5, 'Valuation', `<p>O fluxo de caixa descontado aponta <b>${reais(d.alvo)}</b> por ação em dezembro de ${M.dataAlvo}. Descontamos o fluxo de caixa livre da firma de ${M.dataAlvo + 1} a ${M.anos.at(-1)} ao WACC de ${pct(P.wacc, 1)}, nominal em reais, com crescimento de ${pct(P.g, 1)} na perpetuidade. O valor terminal responde por ${pct(C.pesoTerminal, 0)} do valor da firma, e a ponte até o patrimônio usa a dívida líquida de ${dataBr(d.balanco.data).slice(3)}.</p>
<div class="col2 inteiro">
  <div>${legendaTabela('Premissas')}${tPrem}</div>
  <div>${legendaTabela('Do valor da firma ao alvo')}${tPonte}</div>
</div>
<div class="inteiro">${legendaTabela('Fluxo de caixa livre da firma')}${tFcff}</div>
<div class="inteiro">${legendaTabela('Sensibilidade do preço-alvo (R$) ao WACC e ao g')}${sens}
${fonte(`Em destaque, o cenário central. Cotação de referência: ${reais(d.preco)}.`)}</div>
<div class="col2 inteiro largo">
  <div>${legendaTabela('Múltiplos implícitos')}${tImpl}</div>
  <div>${legendaGrafico('P/L mês a mês desde 2011')}${gPl}
  ${fonte(`Faixa: média de ${mult(ph?.est.media)} com um desvio para cada lado. Meses de lucro deprimido, acima de ${mult(ph?.est.banda.superior * 1.5, 0)}, ficam fora da escala.`)}</div>
</div>
${tPares ? `<div class="inteiro largo">${legendaTabela('Comparáveis na B3, 12 meses')}${tPares}</div>` : ''}
${d.visao ? `<div class="visao largo"><div class="t">Nossa visão</div><h4>${esc(d.visao.titulo.replace(/^Nossa visão:\s*/i, '').replace(/^./, (c) => c.toUpperCase()))}</h4><p>${tx(d.visao.texto, d)}</p></div>` : ''}`)}

${secao(6, 'Riscos', `<div class="inteiro">${tRiscos}
${fonte('Peso: efeito estimado no preço-alvo. Em verde, o que pode elevar o valor.')}</div>`)}

${tMon ? secao(7, 'O que monitorar', `<div class="inteiro">${tMon}</div>`) : ''}

${secao('', 'Metodologia', `<p>Preço-alvo de 12 meses pelo fluxo de caixa descontado da firma (FCFF) com perpetuidade, conferido por múltiplos e pelos comparáveis. ${d.criterio ? tx(d.criterio, d) : ''}</p>
<div class="assinatura"><div><b>${esc(d.analista.nome)}, ${esc(d.analista.credencial)}</b>Analista responsável</div><div><b>The Link Research</b>${dataBr(d.data)}</div></div>`)}

${disclaimer({ analista: d.analista, data: d.data })}`;
  return documento({
    titulo: `Início de Cobertura ${d.ticker} - ${dataBr(d.data)}`,
    rodape: { topo: `${d.nome} (${d.ticker})  ·  Início de cobertura  ·  ${dataBr(d.data)}` },
    corpo, m,
  });
}
