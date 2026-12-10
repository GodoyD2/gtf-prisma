// Trade Idea da The Link Research, formato nota (A4 retrato). Foco em análise técnica; o fundamento entra como
// pano de fundo, nunca no lugar do gráfico.
//
// Duas metades, para o motor alimentar depois:
// - `dadosDoTradeIdea` junta os campos do analista (JSON) com os números da base (velas, universo, balanços) e faz
//   TODAS as contas: percentuais dos níveis, risco e retorno, médias, IFR, suporte e resistência, volume.
// - `htmlTradeIdea` só desenha. Nenhum número é escrito à mão no HTML.

import { leituraTecnica, serieMediaSimples, ifr as ifrDe, ROTULO_TENDENCIA, PREGOES_3M } from '../app/js/leitura-tecnica.js';
import {
  ANALISTAS, RECOMENDACOES, documento, disclaimer, svgVelas, svgBarras,
  abertura, tabela, secao, paragrafos, legendaTabela, legendaGrafico, legenda, destaques, fonte, reiniciarNumeracao,
  COR, logoDe, num, reais, pct, mult, bi, dataBr, txt, esc, marca,
} from './_doc-research.mjs';

const PREGOES_GRAFICO = 120;

/** Série do IFR 14 ponto a ponto (Wilder, a mesma conta do `ifr` da leitura técnica). */
function serieIfr(c, n = 14) {
  return c.map((_, i) => (i < n ? null : ifrDe(c.slice(0, i + 1), n)));
}

/**
 * `ideia`: campos do analista. `velas`: { d:[], o, h, l, c, v } já alinhadas por data. `empresa`: linha do universo.
 * `balancos`: historico/balancos/<PREFIXO>.json. `ibov`: { d:[], c:[] } no mesmo calendário.
 */
export function dadosDoTradeIdea({ ideia, velas, empresa, balancos, ibov }) {
  const analista = ANALISTAS[ideia.analista];
  if (!analista) throw new Error(`analista desconhecido: ${ideia.analista}`);
  const rec = RECOMENDACOES[ideia.recomendacao];
  if (!rec) throw new Error(`recomendação desconhecida: ${ideia.recomendacao}`);

  const c = velas.c;
  const n = c.length;
  const tec = leituraTecnica(c);
  const mm50 = serieMediaSimples(c, 50);
  const mm200 = serieMediaSimples(c, 200);
  const ifrS = serieIfr(c.slice(-(PREGOES_GRAFICO + 60))).slice(-PREGOES_GRAFICO);
  const ini = n - PREGOES_GRAFICO;
  const corte = (a) => a.slice(ini);

  const preco = ideia.precoReferencia ?? tec.preco;
  const dataPreco = velas.d[n - 1];
  const compra = ideia.recomendacao !== 'venda';
  const variacao = (alvo) => (compra ? alvo / ideia.entrada - 1 : ideia.entrada / alvo - 1);
  const risco = Math.abs(ideia.entrada - ideia.stop);
  const alvos = ideia.alvos.map((a, k) => ({ valor: a, rotulo: `Alvo ${k + 1}`, ganho: Math.abs(a - ideia.entrada) / ideia.entrada, rr: Math.abs(a - ideia.entrada) / risco }));

  // Volume: média de 20 pregões contra a de 60, e a dos dias de alta contra a dos de baixa no último mês.
  const media = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const vol20 = media(velas.v.slice(-20)); const vol60 = media(velas.v.slice(-60));
  // Amplitude média verdadeira de 14 pregões (ATR), em % do preço: o tamanho do passo normal do papel.
  const tr = []; for (let i = n - 14; i < n; i++) tr.push(Math.max(velas.h[i] - velas.l[i], Math.abs(velas.h[i] - c[i - 1]), Math.abs(velas.l[i] - c[i - 1])));
  const atr = media(tr);

  const ret = (k) => (n > k ? c[n - 1] / c[n - 1 - k] - 1 : null);
  const retIbov = (k) => (ibov.c.length > k ? ibov.c[ibov.c.length - 1] / ibov.c[ibov.c.length - 1 - k] - 1 : null);
  const desempenho = [['1 mês', 21], ['3 meses', 63], ['6 meses', 126], ['12 meses', 252]].map(([r, k]) => ({ rotulo: r, papel: ret(k), ibov: retIbov(k) }));

  // Pano de fundo: só números da base, com a data de cada um.
  const ind = empresa.indicadores || {};
  const est = balancos?.multiplos?.estatisticas || {};
  const tri = (balancos?.trimestral || []).filter((t) => t.mesesDoFluxo === 3 || t.mesesDoFluxo == null);
  const ult = tri[tri.length - 1];
  const antes = ult && tri.find((t) => t.fim === `${+ult.fim.slice(0, 4) - 1}${ult.fim.slice(4)}`);
  const triRotulo = ult ? `${Math.ceil(+ult.fim.slice(5, 7) / 3)}T${ult.fim.slice(2, 4)}` : null;

  return {
    tipo: 'trade-idea',
    exemplo: !!ideia.exemplo,
    data: ideia.data,
    analista,
    rec,
    ticker: ideia.ticker,
    nome: ideia.nome || empresa.nome,
    setor: [empresa.setor, empresa.segmento].filter(Boolean).join(' · '),
    horizonte: ideia.horizonte,
    manchete: ideia.manchete,
    preco, dataPreco,
    entrada: ideia.entrada, entradaNota: ideia.entradaNota,
    stop: { valor: ideia.stop, perda: risco / ideia.entrada },
    alvos,
    tecnico: ideia.tecnico || [],
    racional: ideia.racional || [],
    historico: ideia.historico || [],
    fundamento: ideia.fundamento || [],
    plano: ideia.plano || [],
    invalidacao: ideia.invalidacao,
    grafico: {
      velas: corte(velas.d).map((d, i) => ({ d, o: velas.o[ini + i], h: velas.h[ini + i], l: velas.l[ini + i], c: c[ini + i], v: velas.v[ini + i] })),
      mm50: corte(mm50), mm200: corte(mm200), ifr: ifrS,
    },
    leitura: {
      tendencia: ROTULO_TENDENCIA[tec.tendencia] || '–',
      mm50: tec.mm50, mm200: tec.mm200, distMm50: preco / tec.mm50 - 1, distMm200: preco / tec.mm200 - 1,
      ifr: tec.ifr14, zona: tec.zonaIfr,
      suporte: tec.suporte, resistencia: tec.resistencia, max52: tec.max52, min52: tec.min52, daMax52: preco / tec.max52 - 1,
      vol20, vol60, volRel: vol20 / vol60, atr, atrPct: atr / preco, atrStop: risco / atr,
    },
    desempenho,
    fundamentos: {
      pl: ind.pl, evEbitda: ind.evEbitda, evEbitdaMediana: est.evEbitda?.mediana, roe: ind.roe, margemEbit: ind.margemEbit,
      divLiqEbitda: ind.divLiqEbitda, cagrReceita5: ind.cagrReceita5, valorDeMercado: empresa.valorDeMercado, liquidez: empresa.liquidez,
      anual: (balancos?.anual || []).filter((a) => a.mesesDoFluxo === 12).slice(-6)
        .map((a) => ({ ano: +a.fim.slice(0, 4), receita: a.receita, lucro: a.lucroControladores ?? a.lucroLiquido })),
      tri: ult ? { rotulo: triRotulo, receita: ult.receita, cresc: antes ? ult.receita / antes.receita - 1 : null, ebit: ult.ebit } : null,
    },
  };
}

// ------------------------------------------------------------------ desenho

export function htmlTradeIdea(d, m = marca()) {
  reiniciarNumeracao();
  const L = d.leitura; const F = d.fundamentos;
  const longe = d.alvos[d.alvos.length - 1];
  const setor = d.setor.split(' · ').pop();
  const varMes = d.desempenho[0].papel;

  const topo = abertura({
    m, tipo: 'Trade idea', data: d.data, exemplo: d.exemplo,
    kicker: `Análise técnica · ${setor}`,
    nome: d.nome, ticker: d.ticker, chips: ['B3', /3$/.test(d.ticker) ? 'Ação ON' : /4$/.test(d.ticker) ? 'Ação PN' : /11$/.test(d.ticker) ? 'Unit' : 'BDR'], logo: logoDe(d.ticker),
    meta: [
      { rotulo: `Cotação ${dataBr(d.dataPreco).slice(0, 5)}`, valor: reais(d.preco), nota: `${pct(varMes, 1, true)} em 1 mês`, cor: varMes >= 0 ? 'alta-t' : 'baixa-t' },
      { rotulo: 'Máx. 52 semanas', valor: reais(L.max52), nota: `${pct(L.max52 / d.preco - 1, 1, true)} do preço` },
      { rotulo: 'Analista', valor: esc(d.analista.nome), nota: esc(d.analista.credencial) },
    ],
    cartao: {
      rotulo: d.rec.rotulo, cor: d.rec.cor,
      linhas: [['Horizonte', esc(d.horizonte)], ['Retorno/risco', `${num(longe.rr, 1)}x`], ['Ganho até o alvo 2', pct(longe.ganho, 1, true)]],
    },
    numeros: [
      { rotulo: 'Entrada', valor: num(d.entrada), nota: d.entradaNota ? esc(d.entradaNota) : 'preço atual' },
      { rotulo: 'Stop', valor: num(d.stop.valor), nota: pct(-d.stop.perda, 1), cor: 'baixa-t' },
      ...d.alvos.map((a) => ({ rotulo: a.rotulo, valor: num(a.valor), nota: pct(a.ganho, 1, true), cor: 'alta-t' })),
      { rotulo: 'Valor de mercado', valor: bi(F.valorDeMercado).replace('R$ ', ''), nota: `R$ · giro de ${bi(F.liquidez, 0)}/dia` },
    ],
  });

  const niveis = [
    { valor: d.entrada, rotulo: 'Entrada', tipo: 'entrada' },
    { valor: d.stop.valor, rotulo: 'Stop', tipo: 'stop' },
    ...d.alvos.map((a) => ({ valor: a.valor, rotulo: a.rotulo, tipo: 'alvo' })),
  ];
  const grafico = svgVelas({
    velas: d.grafico.velas,
    mm: [{ valores: d.grafico.mm50, cor: COR.cobalto }, { valores: d.grafico.mm200, cor: COR.tinta4, traco: '4 3', largura: 1.3 }],
    niveis, ifr: d.grafico.ifr, W: 682, H: 520,
  });

  // a companhia: história e os números dela, no mesmo lugar
  const an = F.anual || [];
  const gEmpresa = an.length ? svgBarras({
    cats: an.map((x) => String(x.ano)), W: 524, H: 178,
    grupos: [{ nome: 'Receita', cor: COR.cobalto, valores: an.map((x) => x.receita / 1e9) }, { nome: 'Lucro', cor: COR.tinta, valores: an.map((x) => x.lucro / 1e9), rotulo: true }],
    formato: (v) => num(v, 1),
  }) : '';
  const fund = destaques([
    F.tri && { rotulo: `Receita ${F.tri.rotulo}`, valor: bi(F.tri.receita), nota: F.tri.cresc === null ? '' : `${pct(F.tri.cresc, 1, true)} em 1 ano` },
    { rotulo: 'Margem EBIT', valor: pct(F.margemEbit, 1), nota: '12 meses' },
    { rotulo: 'EV/EBITDA', valor: mult(F.evEbitda), nota: Number.isFinite(F.evEbitdaMediana) ? `mediana: ${mult(F.evEbitdaMediana)}` : '12 meses' },
    { rotulo: 'Dív. líq./EBITDA', valor: `${num(F.divLiqEbitda, 1)}x`, nota: F.divLiqEbitda < 0 ? 'caixa líquido' : '12 meses' },
  ].filter(Boolean));

  const zona = L.zona === 'sobrecompra' ? 'Sobrecompra' : L.zona === 'sobrevenda' ? 'Sobrevenda' : 'Neutro, entre 30 e 70';
  const leitura = tabela({
    cab: ['Indicador', 'Valor', 'Leitura'], esquerda: [0, 2], larguras: ['30%', '15%', '55%'],
    linhas: [
      ['<b>Tendência</b>', esc(L.tendencia), `${pct(L.distMm50, 1, true)} da média de 50; ${pct(L.distMm200, 1, true)} da de 200`],
      ['<b>Momento (IFR 14)</b>', num(L.ifr, 0), zona],
      ['<b>Volume 20/60 pregões</b>', `${num(L.volRel, 2)}x`, L.volRel >= 1 ? 'Acima do normal' : 'Abaixo do normal'],
      [`<b>Suporte (${PREGOES_3M} pregões)</b>`, num(L.suporte), `${pct(L.suporte / d.preco - 1, 1)} do preço`],
      [`<b>Resistência (${PREGOES_3M} pregões)</b>`, num(L.resistencia), `${pct(L.resistencia / d.preco - 1, 1, true)} do preço`],
      ['<b>Oscilação (ATR 14)</b>', pct(L.atrPct, 1), `${reais(L.atr)} por pregão; stop a ${num(L.atrStop, 1)} ATRs`],
    ],
  });
  const gDes = svgBarras({
    cats: d.desempenho.map((x) => x.rotulo), W: 524, H: 142,
    grupos: [{ nome: d.ticker, cor: COR.cobalto, valores: d.desempenho.map((x) => x.papel * 100), rotulo: true }, { nome: 'Ibovespa', cor: '#c3c8d4', valores: d.desempenho.map((x) => x.ibov * 100), rotulo: true }],
    formato: (v) => `${v > 0 ? '+' : ''}${num(v, 1)}%`,
  });

  const plano = tabela({
    cab: ['Nível', 'Preço (R$)', 'Distância', 'Retorno/risco'],
    linhas: [
      ['<b>Entrada</b>', num(d.entrada), '–', '–'],
      ['<b>Stop</b>', num(d.stop.valor), `<span class="baixa-t">${pct(-d.stop.perda, 1)}</span>`, '–'],
      ...d.alvos.map((a) => [`<b>${a.rotulo}</b>`, num(a.valor), `<span class="alta-t">${pct(a.ganho, 1, true)}</span>`, `<b>${num(a.rr, 1)}x</b>`]),
    ],
  });

  const corpo = `
${topo}
${legendaGrafico(`${d.ticker} · diário, ${PREGOES_GRAFICO} pregões (R$)`, legenda([{ cor: COR.cobalto, nome: 'Média de 50', tipo: 'linha' }, { cor: COR.tinta4, nome: 'Média de 200', tipo: 'traco' }, { cor: COR.alta, nome: 'Ganho' }, { cor: COR.baixa, nome: 'Risco' }]))}
${grafico}
${fonte(`Fonte: B3, preços ajustados por evento societário até ${dataBr(d.dataPreco)}. Elaboração: The Link Research.`)}

<div class="quebra"></div>
${secao(1, 'Racional da recomendação', paragrafos(d.racional))}

${secao(2, 'A companhia', `${paragrafos(d.historico)}
${fund}
${gEmpresa ? `<div class="inteiro">${legendaGrafico('Receita e lucro por exercício (R$ bilhões)', legenda([{ cor: COR.cobalto, nome: 'Receita' }, { cor: COR.tinta, nome: 'Lucro dos controladores' }]))}${gEmpresa}
${fonte('Fonte: demonstrações consolidadas entregues à CVM; indicadores de 12 meses e mediana do EV/EBITDA desde 2011.')}</div>` : ''}`)}

${secao(3, 'Leitura técnica', `<div class="inteiro">${legendaTabela('Indicadores técnicos')}${leitura}
${fonte('Critério fixo: médias de 50 e 200 pregões, IFR de 14 pregões, suporte e resistência pela mínima e pela máxima de 3 meses.')}</div>
<div class="inteiro">${legendaGrafico('Desempenho contra o Ibovespa', legenda([{ cor: COR.cobalto, nome: d.ticker }, { cor: '#c3c8d4', nome: 'Ibovespa' }]))}${gDes}
${fonte(`Variação de preço até ${dataBr(d.dataPreco)}, sem proventos.`)}</div>`)}

${secao(4, 'Plano da operação', `<div class="inteiro">${legendaTabela('Níveis da operação')}${plano}</div>
<ul class="pontos" style="margin-top:14px">${d.plano.map((t) => `<li>${txt(t)}</li>`).join('')}</ul>
${d.invalidacao ? `<div class="visao risco"><div class="t">O que invalida a ideia</div><p>${txt(d.invalidacao)}</p></div>` : ''}`)}

${disclaimer({ analista: d.analista, data: d.data })}`;
  return documento({
    titulo: `Trade Idea ${d.ticker} - ${dataBr(d.data)}`,
    rodape: { topo: `${d.nome} (${d.ticker})  ·  Trade idea  ·  ${dataBr(d.data)}` },
    corpo, m,
  });
}
