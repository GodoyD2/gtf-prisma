// Trade Idea da The Link Research, formato nota (A4 retrato). Foco em análise técnica; o fundamento entra como
// pano de fundo, nunca no lugar do gráfico.
//
// Duas metades, para o motor alimentar depois:
// - `dadosDoTradeIdea` junta os campos do analista (JSON) com os números da base (velas, universo, balanços) e faz
//   TODAS as contas: percentuais dos níveis, risco e retorno, médias, IFR, suporte e resistência, volume.
// - `htmlTradeIdea` só desenha. Nenhum número é escrito à mão no HTML.

import { leituraTecnica, serieMediaSimples, ifr as ifrDe, ROTULO_TENDENCIA, PREGOES_3M } from '../app/js/leitura-tecnica.js';
import {
  ANALISTAS, RECOMENDACOES, documento, disclaimer, svgVelas, svgLinhas,
  cabecalho, tabela, tabelaKV, secao, paragrafos, legendaTabela, legendaGrafico, reiniciarNumeracao,
  num, reais, pct, mult, bi, dataBr, txt, esc, marca,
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
      tri: ult ? { rotulo: triRotulo, receita: ult.receita, cresc: antes ? ult.receita / antes.receita - 1 : null, ebit: ult.ebit } : null,
    },
  };
}

// ------------------------------------------------------------------ desenho


// ------------------------------------------------------------------ desenho

export function htmlTradeIdea(d, m = marca()) {
  reiniciarNumeracao();
  const L = d.leitura; const F = d.fundamentos;
  const melhor = d.alvos[d.alvos.length - 1];
  const setor = d.setor.split(' · ').pop();
  const corRec = { alta: 'alta-t', baixa: 'baixa-t', neutro: '' }[d.rec.cor];

  const numeros = tabelaKV(`${d.ticker} em números`, [
    ['Recomendação', `<b class="${corRec}">${esc(d.rec.rotulo)}</b>`],
    ['Entrada', `${reais(d.entrada)}${d.entradaNota ? `<br><span style="font-weight:400;color:var(--tinta-3);font-size:10.5px">${esc(d.entradaNota)}</span>` : ''}`],
    ['Stop', `<span class="baixa-t">${reais(d.stop.valor)}</span> (${pct(-d.stop.perda, 1)})`],
    ...d.alvos.map((a) => [a.rotulo, `<span class="alta-t">${reais(a.valor)}</span> (${pct(a.ganho, 1, true)})`]),
  ], [
    ['Retorno/risco', `${num(melhor.rr, 1)}x`],
    ['Horizonte', esc(d.horizonte)],
    [`Cotação (${dataBr(d.dataPreco).slice(0, 5)})`, reais(d.preco)],
    ['Valor de mercado', bi(F.valorDeMercado)],
    ['Volume médio diário', bi(F.liquidez, 0)],
  ]);

  const niveis = [
    { valor: d.entrada, rotulo: 'Entrada', tipo: 'entrada' },
    { valor: d.stop.valor, rotulo: 'Stop', tipo: 'stop' },
    ...d.alvos.map((a) => ({ valor: a.valor, rotulo: a.rotulo, tipo: 'alvo' })),
  ];
  const grafico = svgVelas({
    velas: d.grafico.velas,
    mm: [{ valores: d.grafico.mm50, cor: '#4a63d6' }, { valores: d.grafico.mm200, cor: '#8a92a6', traco: '5 3' }],
    niveis, ifr: d.grafico.ifr, W: 670, H: 400,
  });

  const zona = L.zona === 'sobrecompra' ? 'Sobrecompra' : L.zona === 'sobrevenda' ? 'Sobrevenda' : 'Neutro, entre 30 e 70';
  const leitura = tabela({
    cab: ['Indicador', 'Valor', 'Leitura'], esquerda: [0, 2], larguras: ['30%', '16%', '54%'],
    linhas: [
      ['<b>Tendência</b>', esc(L.tendencia), `${pct(L.distMm50, 1, true)} da média de 50 (${num(L.mm50)}); ${pct(L.distMm200, 1, true)} da de 200 (${num(L.mm200)})`],
      ['<b>Momento (IFR 14)</b>', num(L.ifr, 0), zona],
      ['<b>Volume (20 / 60 pregões)</b>', `${num(L.volRel, 2)}x`, L.volRel >= 1 ? 'Acima do normal' : 'Abaixo do normal'],
      [`<b>Suporte (${PREGOES_3M} pregões)</b>`, num(L.suporte), `${pct(L.suporte / d.preco - 1, 1)} do preço`],
      [`<b>Resistência (${PREGOES_3M} pregões)</b>`, num(L.resistencia), `${pct(L.resistencia / d.preco - 1, 1, true)} do preço`],
      ['<b>Oscilação (ATR 14)</b>', pct(L.atrPct, 1), `${reais(L.atr)} por pregão; o stop está a ${num(L.atrStop, 1)} ATRs da entrada`],
    ],
  });

  const plano = tabela({
    cab: ['Nível', 'Preço (R$)', 'Distância da entrada', 'Retorno/risco'],
    linhas: [
      ['<b>Entrada</b>', num(d.entrada), '–', '–'],
      ['<b>Stop</b>', num(d.stop.valor), `<span class="baixa-t">${pct(-d.stop.perda, 1)}</span>`, '–'],
      ...d.alvos.map((a) => [`<b>${a.rotulo}</b>`, num(a.valor), `<span class="alta-t">${pct(a.ganho, 1, true)}</span>`, `${num(a.rr, 1)}x`]),
    ],
  });

  const fund = tabela({
    cab: ['Indicador', 'Valor', 'Referência'], esquerda: [0, 2], larguras: ['34%', '18%', '48%'],
    linhas: [
      F.tri && [`<b>Receita ${F.tri.rotulo}</b>`, bi(F.tri.receita), F.tri.cresc === null ? 'trimestre isolado' : `${pct(F.tri.cresc, 1, true)} contra o mesmo trimestre de um ano antes`],
      ['<b>Crescimento da receita</b>', `${pct(F.cagrReceita5, 1)} a.a.`, 'média dos últimos cinco anos'],
      ['<b>Margem EBIT</b>', pct(F.margemEbit, 1), 'últimos 12 meses'],
      ['<b>P/L</b>', mult(F.pl), 'últimos 12 meses'],
      ['<b>EV/EBITDA</b>', mult(F.evEbitda), Number.isFinite(F.evEbitdaMediana) ? `mediana desde 2011: ${mult(F.evEbitdaMediana)}` : 'últimos 12 meses'],
      ['<b>Dívida líquida/EBITDA</b>', `${num(F.divLiqEbitda, 1)}x`, F.divLiqEbitda < 0 ? 'caixa líquido' : 'últimos 12 meses'],
    ].filter(Boolean),
  });

  const desempenho = tabela({
    cab: ['', ...d.desempenho.map((x) => x.rotulo)],
    linhas: [
      [`<b>${esc(d.ticker)}</b>`, ...d.desempenho.map((x) => `<b class="${x.papel >= 0 ? 'alta-t' : 'baixa-t'}">${pct(x.papel, 1, true)}</b>`)],
      ['Ibovespa', ...d.desempenho.map((x) => pct(x.ibov, 1, true))],
    ],
  });

  const corpo = `
${cabecalho({ m, analista: d.analista, titulo: `${d.nome} (${d.ticker}): trade idea`, trilha: ['Trade Idea', 'Análise técnica', setor], data: d.data, exemplo: d.exemplo })}
<div style="margin-top:18px">${numeros}</div>
<div class="inteiro">
  ${legendaGrafico(`${d.ticker}, gráfico diário de ${PREGOES_GRAFICO} pregões (R$)`)}
  <div class="legenda" style="margin-bottom:6px"><span><i class="ln" style="background:#4a63d6"></i>Média de 50</span><span><i class="tr" style="border-color:#8a92a6"></i>Média de 200</span><span><i class="ln" style="background:#0b0d12"></i>Entrada</span><span><i class="ln" style="background:#b8323a"></i>Stop</span><span><i class="ln" style="background:#1f7a4d"></i>Alvos</span></div>
  ${grafico}
  <div class="fonte">Fonte: B3, preços ajustados por evento societário até ${dataBr(d.dataPreco)}. Elaboração: The Link Research.</div>
</div>
${secao(1, 'Racional da recomendação')}
${paragrafos(d.racional)}
${secao(2, 'A companhia')}
${paragrafos(d.historico)}
${secao(3, 'Leitura técnica')}
${legendaTabela('Indicadores técnicos')}
${leitura}
<div class="fonte">Critério fixo: tendência pelas médias de 50 e 200 pregões, momento pelo IFR de 14 pregões, suporte e resistência pela mínima e pela máxima de 3 meses.</div>
${legendaTabela('Desempenho')}
${desempenho}
<div class="fonte">Variação de preço até ${dataBr(d.dataPreco)}, sem proventos.</div>
<div class="inteiro">
${secao(4, 'Plano da operação')}
${legendaTabela('Níveis')}
${plano}
<ul class="pontos" style="margin-top:12px">${d.plano.map((t) => `<li>${txt(t)}</li>`).join('')}</ul>
${d.invalidacao ? `<div class="visao risco"><div class="t">O que invalida a ideia</div><p>${txt(d.invalidacao)}</p></div>` : ''}
</div>
<div class="inteiro">
${secao(5, 'Fundamentos')}
${legendaTabela('A empresa em números')}
${fund}
<div class="fonte">Fonte: demonstrações entregues à CVM e B3. Elaboração: The Link Research.</div>
</div>
${disclaimer({ analista: d.analista, data: d.data })}`;
  return documento({
    titulo: `Trade Idea ${d.ticker} - ${dataBr(d.data)}`,
    rodape: { topo: `${d.nome} (${d.ticker}): trade idea · ${dataBr(d.data)}`, esquerda: '' },
    corpo, m,
  });
}
