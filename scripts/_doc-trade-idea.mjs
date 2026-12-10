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
  num, reais, pct, mult, bi, dataBr, txt, esc, marca,
} from './_doc-research.mjs';

const PREGOES_GRAFICO = 150;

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

const iniciais = (nome) => nome.split(' ').filter(Boolean).map((p) => p[0]).slice(0, 2).join('');

function folha1(d, m) {
  const L = d.leitura;
  const niveis = [
    { valor: d.entrada, rotulo: 'Entrada', tipo: 'entrada' },
    { valor: d.stop.valor, rotulo: 'Stop', tipo: 'stop' },
    ...d.alvos.map((a) => ({ valor: a.valor, rotulo: a.rotulo, tipo: 'alvo' })),
  ];
  const grafico = svgVelas({
    velas: d.grafico.velas,
    mm: [{ valores: d.grafico.mm50, cor: '#e8a23a' }, { valores: d.grafico.mm200, cor: '#2450f0' }],
    niveis, ifr: d.grafico.ifr, H: 384,
  });
  const melhor = d.alvos[d.alvos.length - 1];
  return `<div class="folha1">
  <header class="topo-escuro">
    ${d.exemplo ? '<div class="exemplo">Exemplo de diagramação</div>' : ''}
    <div class="cab"><div class="logo">${m.negativo}</div><div class="tipo"><b>Trade Idea</b> &nbsp;·&nbsp; Análise técnica &nbsp;·&nbsp; ${dataBr(d.data)}</div></div>
    <div class="ativo">
      <h1>${esc(d.ticker)}</h1>
      <div class="nome">${esc(d.nome)}<small>${esc(d.setor)}</small></div>
    </div>
    <div style="display:flex;gap:10px;align-items:center;margin-top:20px">
      <span class="selo ${d.rec.cor}">${esc(d.rec.rotulo)}</span>
      <span style="font-size:12.5px;color:#a9b0c4">Horizonte de ${esc(d.horizonte)}</span>
    </div>
    <h2 class="manchete">${txt(d.manchete)}</h2>
  </header>
  <div class="corpo1">
    <div class="kpis" style="grid-template-columns: 1.15fr 1fr 1fr 1fr 1fr">
      <div class="entrada"><div class="r">Entrada</div><div class="v">${num(d.entrada)}</div><div class="s">${esc(d.entradaNota || `fechamento de ${dataBr(d.dataPreco)}`)}</div></div>
      <div class="stop"><div class="r">Stop</div><div class="v">${num(d.stop.valor)}</div><div class="s">${pct(-d.stop.perda, 1)} da entrada</div></div>
      ${d.alvos.map((a) => `<div class="alvo"><div class="r">${a.rotulo}</div><div class="v">${num(a.valor)}</div><div class="s">${pct(a.ganho, 1, true)} da entrada</div></div>`).join('')}
      <div><div class="r">Retorno/risco</div><div class="v">${num(melhor.rr, 1)}x</div><div class="s">${d.alvos.length > 1 ? `${num(d.alvos[0].rr, 1)}x no alvo 1` : 'no alvo'}</div></div>
    </div>
    <div style="margin-top:16px">
      <div style="display:flex;justify-content:space-between;align-items:baseline">
        <div class="rotulo" style="margin:0">Gráfico diário · ${PREGOES_GRAFICO} pregões</div>
        <div class="legenda" style="margin:0"><span><i style="background:#e8a23a"></i>Média de 50</span><span><i style="background:#2450f0"></i>Média de 200</span><span><i style="background:#7a5af0"></i>IFR 14</span></div>
      </div>
      <div style="margin-top:8px">${grafico}</div>
      <div class="fonte">Preços em R$, ajustados por evento societário. Último pregão: ${dataBr(d.dataPreco)}, fechamento de ${reais(d.preco)}.</div>
    </div>
    <div style="margin-top:16px">
      <div class="rotulo">Por que agora</div>
      <ul class="pontos">${d.tecnico.slice(0, 3).map((t) => `<li>${txt(t)}</li>`).join('')}</ul>
    </div>
  </div>
  <footer class="rodape1">
    <div class="assina"><div class="ini">${esc(iniciais(d.analista.nome))}</div><div class="q"><b>${esc(d.analista.nome)}, ${esc(d.analista.credencial)}</b>Analista de valores mobiliários</div></div>
    <div style="text-align:right">The Link Research · Trade Idea<br>Leia o disclaimer na última página</div>
  </footer>
</div>`;
}

function leituraTecnica_(d) {
  const L = d.leitura;
  const cartao = (r, v, s, cls = '') => `<div class="cartao"><div class="r">${r}</div><div class="v ${cls}">${v}</div><div class="s">${s}</div></div>`;
  const zona = L.zona === 'sobrecompra' ? 'em sobrecompra' : L.zona === 'sobrevenda' ? 'em sobrevenda' : 'fora das zonas extremas';
  return `<section class="s">
  <h2 class="secao"><span class="num">01</span>Leitura técnica</h2>
  <div class="cartoes" style="grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 14px">
    ${cartao('Tendência', esc(L.tendencia), `${pct(L.distMm50, 1, true)} da média de 50 (${num(L.mm50)}) e ${pct(L.distMm200, 1, true)} da de 200 (${num(L.mm200)}).`, L.tendencia === 'Alta' ? 'alta-t' : L.tendencia === 'Baixa' ? 'baixa-t' : '')}
    ${cartao('Momento · IFR 14', num(L.ifr, 0), `Força compradora ${zona} (30 a 70).`)}
    ${cartao('Volume', `${num(L.volRel, 2)}x`, `Média de 20 pregões sobre a de 60, ${L.volRel >= 1 ? 'acima' : 'abaixo'} do normal.`)}
    ${cartao('Suporte · 3 meses', num(L.suporte), `Mínima de ${PREGOES_3M} pregões, ${pct(L.suporte / d.preco - 1, 1)} do preço.`)}
    ${cartao('Resistência · 3 meses', num(L.resistencia), `Máxima de ${PREGOES_3M} pregões, ${pct(L.resistencia / d.preco - 1, 1, true)} do preço.`)}
    ${cartao('Oscilação · ATR 14', pct(L.atrPct, 1), `${reais(L.atr)} por pregão. O stop está a ${num(L.atrStop, 1)} ATRs da entrada.`)}
  </div>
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
  <h2 class="secao"><span class="num">02</span>Plano da operação</h2>
  <div class="col2" style="margin-top:14px">
    <div>
      <table class="t"><thead><tr><th>Nível</th><th>R$</th><th>Da entrada</th><th>Retorno/risco</th></tr></thead>
      <tbody>${linhas.map(([a, b, c, r]) => `<tr><td>${a}</td><td>${num(b)}</td><td>${c}</td><td>${r}</td></tr>`).join('')}</tbody></table>
      ${d.invalidacao ? `<div class="cartao" style="margin-top:14px;border-color:#f3c9cb;background:#fffafa"><div class="r" style="color:var(--baixa)">O que invalida a ideia</div><div class="s" style="font-size:12.5px;margin-top:5px">${txt(d.invalidacao)}</div></div>` : ''}
    </div>
    <div><ul class="pontos" style="font-size:12.8px">${d.plano.map((t) => `<li>${txt(t)}</li>`).join('')}</ul></div>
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
  <h2 class="secao"><span class="num">03</span>Pano de fundo</h2>
  <div class="kpis kpis-p" style="grid-template-columns: repeat(${tiles.length}, 1fr); margin-top: 14px">${tiles.join('')}</div>
  <ul class="pontos" style="margin-top:14px;font-size:13px">${d.fundamento.map((x) => `<li>${txt(x)}</li>`).join('')}</ul>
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
