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
  num, reais, pct, mult, bi, dataBr, dataExtenso, txt, esc, marca,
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


function folha1(d, m) {
  const niveis = [
    { valor: d.entrada, rotulo: 'Entrada', tipo: 'entrada' },
    { valor: d.stop.valor, rotulo: 'Stop', tipo: 'stop' },
    ...d.alvos.map((a) => ({ valor: a.valor, rotulo: a.rotulo, tipo: 'alvo' })),
  ];
  const grafico = svgVelas({
    velas: d.grafico.velas,
    mm: [{ valores: d.grafico.mm50, cor: '#2450f0' }, { valores: d.grafico.mm200, cor: '#8a92a6', traco: '5 3' }],
    niveis, ifr: d.grafico.ifr, H: 462,
  });
  const melhor = d.alvos[d.alvos.length - 1];
  const F = d.fundamentos;
  return `<div class="folha1">
  ${d.exemplo ? '<div class="exemplo">Exemplo de diagramação</div>' : ''}
  <div class="faixa"><div class="logo">${m.cor}</div><div class="tipo">Trade Idea · Análise técnica<span>${dataExtenso(d.data)}</span></div></div>
  <div class="heroi">
    <div class="esq">
      <div class="kick">${esc(d.setor.split(' · ').pop())}</div>
      <div class="tk"><b>${esc(d.ticker)}</b><span>${esc(d.nome)}</span></div>
      <div class="meta"><span>Preço (${dataBr(d.dataPreco).slice(0, 5)})<b>${reais(d.preco)}</b></span><span>Valor de mercado<b>${bi(F.valorDeMercado)}</b></span><span>Liquidez diária<b>${bi(F.liquidez, 0)}</b></span></div>
    </div>
    <div class="recbox ${d.rec.cor}"><div class="r">Recomendação</div><div class="v">${esc(d.rec.rotulo)}</div><div class="s">Horizonte<b>${esc(d.horizonte)}</b></div></div>
  </div>
  <div class="niveis" style="grid-template-columns: 1.1fr 1fr 1fr 1fr 1fr">
    <div><div class="r">Entrada</div><div class="v">${num(d.entrada)}</div><div class="s">${esc(d.entradaNota || 'preço atual')}</div></div>
    <div><div class="r">Stop</div><div class="v baixa-t">${num(d.stop.valor)}</div><div class="s">${pct(-d.stop.perda, 1)} da entrada</div></div>
    ${d.alvos.map((a) => `<div><div class="r">${a.rotulo}</div><div class="v alta-t">${num(a.valor)}</div><div class="s">${pct(a.ganho, 1, true)} da entrada</div></div>`).join('')}
    <div><div class="r">Retorno/risco</div><div class="v">${num(melhor.rr, 1)}x</div><div class="s">${d.alvos.length > 1 ? `${num(d.alvos[0].rr, 1)}x no alvo 1` : 'no alvo'}</div></div>
  </div>
  <div class="racional">
    <div class="rotulo">Racional da recomendação</div>
    <ul class="pontos">${d.tecnico.slice(0, 3).map((t) => `<li>${txt(t)}</li>`).join('')}</ul>
  </div>
  <div class="figura">
    <div class="fcab"><div class="ft">Figura 1: ${esc(d.ticker)}, gráfico diário <span>· ${PREGOES_GRAFICO} pregões, R$</span></div>
      <div class="legenda"><span><i style="background:#2450f0"></i>Média de 50</span><span><i class="tr" style="border-color:#8a92a6"></i>Média de 200</span><span><i style="background:#b8323a"></i>Stop</span><span><i style="background:#0a7a52"></i>Alvos</span></div></div>
    ${grafico}
    <div class="fonte">Fonte: B3, preços ajustados por evento societário até ${dataBr(d.dataPreco)}. The Link Research.</div>
  </div>
  <footer class="rodape1"><span><b style="color:var(--tinta)">${esc(d.analista.nome)}, ${esc(d.analista.credencial)}</b> · Analista de valores mobiliários</span><span>Leia as informações importantes na última página.</span></footer>
</div>`;
}

function leituraTecnica_(d) {
  const L = d.leitura;
  const zona = L.zona === 'sobrecompra' ? 'sobrecompra' : L.zona === 'sobrevenda' ? 'sobrevenda' : 'neutro, entre 30 e 70';
  const linhas = [
    ['Tendência', esc(L.tendencia), `${pct(L.distMm50, 1, true)} da média de 50 (${num(L.mm50)}); ${pct(L.distMm200, 1, true)} da de 200 (${num(L.mm200)})`],
    ['Momento (IFR 14)', num(L.ifr, 0), zona],
    ['Volume (20 / 60 pregões)', `${num(L.volRel, 2)}x`, L.volRel >= 1 ? 'acima do normal' : 'abaixo do normal'],
    [`Suporte (${PREGOES_3M} pregões)`, num(L.suporte), `${pct(L.suporte / d.preco - 1, 1)} do preço`],
    [`Resistência (${PREGOES_3M} pregões)`, num(L.resistencia), `${pct(L.resistencia / d.preco - 1, 1, true)} do preço`],
    ['Oscilação (ATR 14)', pct(L.atrPct, 1), `${reais(L.atr)} por pregão; stop a ${num(L.atrStop, 1)} ATRs da entrada`],
  ];
  return `<section class="s" style="margin-top:0">
  <h2 class="secao">Leitura técnica</h2>
  <table class="t" style="margin-top:10px">
    <thead><tr><th>Indicador</th><th>Valor</th><th style="text-align:left;padding-left:18px">Leitura</th></tr></thead>
    <tbody>${linhas.map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td style="text-align:left;padding-left:18px;font-family:var(--f-ui);color:var(--tinta-2)">${c}</td></tr>`).join('')}</tbody>
  </table>
  ${desempenho(d)}
</section>`;
}

function plano(d) {
  const linhas = [
    ['Entrada', d.entrada, '', ''],
    ['Stop', d.stop.valor, pct(-d.stop.perda, 1), ''],
    ...d.alvos.map((a) => [a.rotulo, a.valor, pct(a.ganho, 1, true), `${num(a.rr, 1)}x`]),
  ];
  return `<section class="s inteiro">
  <h2 class="secao">Plano da operação</h2>
  <div class="col2" style="margin-top:10px">
    <div>
      <table class="t"><thead><tr><th>Nível</th><th>R$</th><th>Da entrada</th><th>Retorno/risco</th></tr></thead>
      <tbody>${linhas.map(([a, b, c, r]) => `<tr><td>${a}</td><td>${num(b)}</td><td>${c}</td><td>${r}</td></tr>`).join('')}</tbody></table>
      ${d.invalidacao ? `<div class="aviso"><div class="r">O que invalida a ideia</div><p>${txt(d.invalidacao)}</p></div>` : ''}
    </div>
    <div><ul class="pontos">${d.plano.map((t) => `<li>${txt(t)}</li>`).join('')}</ul></div>
  </div>
</section>`;
}

function fundamentos(d) {
  const F = d.fundamentos;
  const t = (r, v, s) => `<div><div class="r">${r}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const tiles = [
    F.tri && t(`Receita ${F.tri.rotulo}`, bi(F.tri.receita), F.tri.cresc === null ? 'trimestre isolado' : `${pct(F.tri.cresc, 1, true)} em um ano`),
    t('Receita · 5 anos', pct(F.cagrReceita5, 1), 'crescimento ao ano'),
    t('EV/EBITDA', mult(F.evEbitda), Number.isFinite(F.evEbitdaMediana) ? `mediana histórica ${mult(F.evEbitdaMediana)}` : '12 meses'),
    t('Dív. líq./EBITDA', Number.isFinite(F.divLiqEbitda) ? `${num(F.divLiqEbitda, 1)}x` : '–', F.divLiqEbitda < 0 ? 'caixa líquido' : '12 meses'),
  ].filter(Boolean);
  return `<section class="s inteiro">
  <h2 class="secao">Pano de fundo</h2>
  <div class="kpis" style="grid-template-columns: repeat(${tiles.length}, 1fr); margin-top: 10px">${tiles.join('')}</div>
  <ul class="pontos" style="margin-top:12px">${d.fundamento.map((x) => `<li>${txt(x)}</li>`).join('')}</ul>
</section>`;
}

function desempenho(d) {
  const cel = (v, forte) => `<td class="${forte ? (v >= 0 ? 'alta-t' : 'baixa-t') : ''}">${pct(v, 1, true)}</td>`;
  return `<table class="t" style="margin-top:14px">
    <thead><tr><th>Desempenho · preço até ${dataBr(d.dataPreco).slice(0, 5)}</th>${d.desempenho.map((x) => `<th>${x.rotulo}</th>`).join('')}</tr></thead>
    <tbody>
      <tr class="forte"><td>${esc(d.ticker)}</td>${d.desempenho.map((x) => cel(x.papel, true)).join('')}</tr>
      <tr><td>Ibovespa</td>${d.desempenho.map((x) => cel(x.ibov)).join('')}</tr>
    </tbody>
  </table>`;
}

export function htmlTradeIdea(d, m = marca()) {
  const corpo = folha1(d, m) + leituraTecnica_(d) + plano(d) + fundamentos(d) + disclaimer({ analista: d.analista, data: d.data });
  return documento({
    titulo: `Trade Idea ${d.ticker} - ${dataBr(d.data)}`,
    rodape: { topo: `Trade Idea · ${d.ticker} · ${dataBr(d.data)}`, esquerda: `${d.analista.nome}, ${d.analista.credencial} · The Link Research` },
    corpo, m,
  });
}
