/*
 * O relatório da empresa em PDF (historico/relatorios/<PREFIXO>.pdf), desde 26/11/2026. PURO: recebe o JSON do
 * relatório (texto conferido + a foto dos números, `dados`, de _relatorio-dados.mjs) e devolve o HTML A4 que o Chrome
 * sem tela imprime (scripts/site-relatorios.mjs). Nada aqui calcula indicador: só desenha o que a foto traz.
 *
 * A marca é a do site público (research/estilo.css): Archivo nos títulos, Inter nos números, Source Serif 4 no texto,
 * cobalto como acento e o espectro em 64 graus como assinatura. A capa é escura e o miolo claro, como a home.
 *
 * Armadilhas do Chrome ao imprimir, todas medidas:
 * - Rodapé e número de página são caixas de margem do @page (`@bottom-left`); a capa é uma página nomeada sem elas.
 * - `break-inside: avoid` em todo quadro com gráfico ou tabela, senão a tabela de pares parte no meio da linha.
 * - Os gráficos são SVG com viewBox na largura em px do lugar onde entram (W), para o texto do SVG sair no tamanho
 *   escrito: com viewBox de 1000 numa coluna de 300 px a letra de 11 virava 3.
 * - Cores com `print-color-adjust: exact`, senão a capa sai branca.
 */

export const VERSAO_PDF = 2;

const fin = (x) => typeof x === 'number' && Number.isFinite(x);
const NF = {};
const nf = (c) => (NF[c] ||= new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesCurto = (iso) => `${MESES[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;
const dataExtenso = (iso) => (iso ? `${Number(iso.slice(8, 10))} de ${MESES_LONGOS[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}` : '');
const TRACO = '<span class="nd">-</span>';

const reais = (v) => {
  if (!fin(v)) return TRACO;
  const a = Math.abs(v); const s = v < 0 ? '-' : '';
  if (a >= 1e12) return `${s}R$ ${nf(2).format(a / 1e12)} tri`;
  if (a >= 1e9) return `${s}R$ ${nf(a >= 1e11 ? 0 : 1).format(a / 1e9)} bi`;
  if (a >= 1e6) return `${s}R$ ${nf(0).format(a / 1e6)} mi`;
  return `${s}R$ ${nf(0).format(a / 1e3)} mil`;
};
const bi = (v) => (fin(v) ? nf(Math.abs(v) >= 1e10 ? 1 : 2).format(v / 1e9) : TRACO); // tabela em R$ bilhões
const pct = (v, c = 1) => (fin(v) ? `${v > 0 ? '+' : v < 0 ? '-' : ''}${nf(c).format(Math.abs(v * 100))}%` : TRACO);
const pctSem = (v, c = 1) => (fin(v) ? `${nf(c).format(v * 100)}%` : TRACO);
const pp = (v, c = 2) => (fin(v) ? `${nf(c).format(v)}%` : TRACO);
const vezes = (v) => (fin(v) ? `${nf(1).format(v)}x` : TRACO);
const brl = (v) => (fin(v) ? `R$ ${nf(2).format(v)}` : TRACO);
const sinal = (v) => (fin(v) ? (v > 0 ? 'alta' : v < 0 ? 'baixa' : '') : '');
const variacao = (a, b) => (fin(a) && fin(b) && a > 0 && b > 0 ? a / b - 1 : null);

const COR = {
  tinta: '#0b0d12', tinta2: '#3a4050', tinta3: '#656d83', tinta4: '#9aa0b2', linha: '#e0e3ea', linha2: '#eceef3',
  cobalto: '#2450f0', cobaltoClaro: '#a9b9f8', cobaltoFundo: '#eaf0ff', alta: '#0b8a5c', baixa: '#cc3940',
  e1: '#7a5af0', e3: '#1e9bf0', e4: '#12a89d', e5: '#e8a23a', e6: '#ef6b4d',
};

/* ================================================================== gráficos (SVG) */

function escala(min, max, n = 4) {
  if (!fin(min) || !fin(max)) return { min: 0, max: 1, passos: [0, 1] };
  if (min === max) { min -= Math.abs(min) * 0.1 || 1; max += Math.abs(max) * 0.1 || 1; }
  const bruto = (max - min) / n; const mag = 10 ** Math.floor(Math.log10(bruto)); const f = bruto / mag;
  const passo = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
  const a = Math.floor(min / passo) * passo; const b = Math.ceil(max / passo) * passo;
  const passos = []; for (let x = a; x <= b + passo / 2; x += passo) passos.push(Number(x.toFixed(10)));
  return { min: a, max: b, passos };
}

/** Rótulos de mês no eixo x: no máximo `n`, contados do fim (o último é sempre o mais recente). */
function rotulosDeData(d, n) {
  if (!d.length) return [];
  const passo = Math.max(1, Math.ceil(d.length / n));
  const idx = []; for (let i = d.length - 1; i >= 0; i -= passo) idx.unshift(i);
  return idx;
}

/**
 * Linhas no tempo. `series`: [{ v, cor, nome, area, tracejada, grossa }]; `ref`: linha horizontal ({ valor, rotulo }).
 */
export function svgLinhas({ d, series, W = 660, H = 220, fmt = (x) => nf(0).format(x), ref = null, rotulos = 6 }) {
  const pl = 44; const pr = 12; const pt = 12; const pb = 26;
  const todos = series.flatMap((s) => s.v.filter(fin)).concat(ref && fin(ref.valor) ? [ref.valor] : []);
  if (!todos.length || d.length < 2) return '';
  const E = escala(Math.min(...todos), Math.max(...todos));
  const x = (i) => pl + (i / (d.length - 1)) * (W - pl - pr);
  const y = (v) => pt + (1 - (v - E.min) / (E.max - E.min)) * (H - pt - pb);
  const out = [`<svg class="g" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" role="img">`];
  for (const p of E.passos) out.push(`<line x1="${pl}" x2="${W - pr}" y1="${y(p).toFixed(1)}" y2="${y(p).toFixed(1)}" stroke="${COR.linha2}" stroke-width="1"/><text x="${pl - 6}" y="${(y(p) + 3.5).toFixed(1)}" text-anchor="end" class="g-eixo">${esc(fmt(p))}</text>`);
  for (const i of rotulosDeData(d, rotulos)) out.push(`<text x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="${i === d.length - 1 ? 'end' : 'middle'}" class="g-eixo">${esc(mesCurto(d[i]))}</text>`);
  if (ref && fin(ref.valor)) {
    out.push(`<line x1="${pl}" x2="${W - pr}" y1="${y(ref.valor).toFixed(1)}" y2="${y(ref.valor).toFixed(1)}" stroke="${COR.tinta3}" stroke-width="1" stroke-dasharray="4 4"/>`);
    if (ref.rotulo) out.push(`<text x="${pl + 6}" y="${(y(ref.valor) - 5).toFixed(1)}" class="g-ref">${esc(ref.rotulo)}</text>`);
  }
  for (const s of series) {
    // Quebra a linha onde falta valor (mês sem múltiplo): ligar os dois lados inventaria o caminho.
    const trechos = []; let atual = [];
    s.v.forEach((v, i) => { if (fin(v)) atual.push([x(i), y(v)]); else if (atual.length) { trechos.push(atual); atual = []; } });
    if (atual.length) trechos.push(atual);
    for (const t of trechos) {
      const path = t.map(([a, b], k) => `${k ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('');
      if (s.area && t.length > 1) out.push(`<path d="${path}L${t[t.length - 1][0].toFixed(1)} ${H - pb}L${t[0][0].toFixed(1)} ${H - pb}Z" fill="${s.cor}" opacity=".08"/>`);
      out.push(`<path d="${path}" fill="none" stroke="${s.cor}" stroke-width="${s.grossa ? 2.2 : 1.5}" stroke-linejoin="round"${s.tracejada ? ' stroke-dasharray="5 4"' : ''}/>`);
    }
    const ult = s.v.map((v, i) => [v, i]).filter(([v]) => fin(v)).pop();
    if (ult && s.grossa) out.push(`<circle cx="${x(ult[1]).toFixed(1)}" cy="${y(ult[0]).toFixed(1)}" r="3.2" fill="${s.cor}"/>`);
  }
  out.push('</svg>');
  return out.join('');
}

/** Barras agrupadas por categoria. `grupos`: [{ nome, cor, v }], com negativo abaixo do zero em vermelho. */
export function svgBarras({ cats, grupos, W = 660, H = 200, fmt = (x) => nf(1).format(x), rotular = true }) {
  const pl = 40; const pr = 8; const pt = 18; const pb = 24;
  const todos = grupos.flatMap((g) => g.v.filter(fin));
  if (!todos.length) return '';
  const E = escala(Math.min(0, ...todos), Math.max(0, ...todos));
  const y = (v) => pt + (1 - (v - E.min) / (E.max - E.min)) * (H - pt - pb);
  const larg = (W - pl - pr) / cats.length; const gap = larg * 0.22; const bw = (larg - gap) / grupos.length;
  const out = [`<svg class="g" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" role="img">`];
  for (const p of E.passos) out.push(`<line x1="${pl}" x2="${W - pr}" y1="${y(p).toFixed(1)}" y2="${y(p).toFixed(1)}" stroke="${p === 0 ? COR.tinta4 : COR.linha2}" stroke-width="1"/><text x="${pl - 6}" y="${(y(p) + 3.5).toFixed(1)}" text-anchor="end" class="g-eixo">${esc(fmt(p))}</text>`);
  cats.forEach((c, i) => {
    const x0 = pl + i * larg + gap / 2;
    grupos.forEach((g, k) => {
      const v = g.v[i]; if (!fin(v)) return;
      const yy = Math.min(y(v), y(0)); const h = Math.max(1, Math.abs(y(v) - y(0)));
      const cor = v < 0 ? COR.baixa : g.cor;
      out.push(`<rect x="${(x0 + k * bw).toFixed(1)}" y="${yy.toFixed(1)}" width="${(bw - 1.5).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="${cor}"/>`);
      if (rotular && bw >= 16) out.push(`<text x="${(x0 + k * bw + (bw - 1.5) / 2).toFixed(1)}" y="${(v < 0 ? y(v) + 10 : y(v) - 4).toFixed(1)}" text-anchor="middle" class="g-val">${esc(fmt(v))}</text>`);
    });
    out.push(`<text x="${(x0 + (larg - gap) / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="g-eixo">${esc(c)}</text>`);
  });
  out.push('</svg>');
  return out.join('');
}

/** Barras horizontais com o rótulo à esquerda e o valor à direita (setor contra o Ibovespa, acionistas). */
export function svgHorizontais({ linhas, W = 320, fmt = (x) => pct(x), alturaLinha = 26 }) {
  const ok = linhas.filter((l) => fin(l.v)); if (!ok.length) return '';
  const H = ok.length * alturaLinha + 6; const rotulo = 118; const valor = 54;
  const max = Math.max(...ok.map((l) => Math.abs(l.v))) || 1; const neg = ok.some((l) => l.v < 0);
  const zona = W - rotulo - valor; const zero = rotulo + (neg ? zona / 2 : 0); const k = (neg ? zona / 2 : zona) / max;
  const out = [`<svg class="g" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" role="img">`];
  ok.forEach((l, i) => {
    const yy = 3 + i * alturaLinha; const w = Math.max(1, Math.abs(l.v) * k);
    out.push(`<text x="0" y="${yy + alturaLinha / 2 + 4}" class="g-rot${l.eu ? ' g-eu' : ''}">${esc(l.nome)}</text>`);
    out.push(`<rect x="${(l.v < 0 ? zero - w : zero).toFixed(1)}" y="${yy + 6}" width="${w.toFixed(1)}" height="${alturaLinha - 12}" rx="2" fill="${l.cor || (l.v < 0 ? COR.baixa : COR.cobalto)}"/>`);
    out.push(`<text x="${W}" y="${yy + alturaLinha / 2 + 4}" text-anchor="end" class="g-num${l.eu ? ' g-eu' : ''}">${esc(fmt(l.v))}</text>`);
  });
  if (neg) out.push(`<line x1="${zero}" x2="${zero}" y1="0" y2="${H}" stroke="${COR.tinta4}" stroke-width="1"/>`);
  out.push('</svg>');
  return out.join('');
}

/* ================================================================== peças do documento */

/** Parágrafo do texto com as citações [C1] viradas em número que leva ao documento na CVM. */
function paragrafo(txt, refs) {
  return esc(txt).replace(/\s*\[(C\d+)\]/g, (m, id) => {
    const f = refs.get(id);
    return f ? `<sup class="ref"><a href="${esc(f.url)}">${f.n}</a></sup>` : '';
  });
}

const textoDe = (rel, k, refs) => {
  const s = (rel.secoes || []).find((x) => x.k === k);
  return s ? s.paragrafos.map((p) => `<p>${paragrafo(p, refs)}</p>`).join('') : '';
};

function cabecalho(num, titulo, sub = '') {
  return `<div class="sec-cab"><span class="sec-num">${num}</span><div><h2>${esc(titulo)}</h2>${sub ? `<p class="sec-sub">${sub}</p>` : ''}</div></div>`;
}

function quadro(titulo, corpo, nota = '', classe = '') {
  if (!corpo) return '';
  return `<figure class="quadro ${classe}"><figcaption>${esc(titulo)}</figcaption>${corpo}${nota ? `<p class="nota">${nota}</p>` : ''}</figure>`;
}

function legenda(itens) {
  return `<div class="legenda">${itens.map(([cor, nome, tracejada]) => `<span><i style="background:${tracejada ? 'none' : cor};border-top:${tracejada ? `2px dashed ${cor}` : '0'}"></i>${esc(nome)}</span>`).join('')}</div>`;
}

function tabelaTrimestre(D) {
  const t = D.tri; if (!t.length) return '';
  const q = t[t.length - 1]; const ant = t[t.length - 2] || null; const ano = t.find((x) => x.fim.slice(0, 4) === String(Number(q.fim.slice(0, 4)) - 1) && x.fim.slice(5) === q.fim.slice(5)) || null;
  const fin_ = D.empresa.financeira;
  const linhas = [
    [fin_ ? 'Receitas' : 'Receita líquida', (x) => x.receita, bi],
    ...(fin_ ? [] : [['EBITDA', (x) => x.ebitda, bi]]),
    ['Lucro dos controladores', (x) => x.lucro, bi],
    ...(fin_ ? [] : [['Margem EBITDA', (x) => x.mEbitda, (v) => pctSem(v)]]),
    ['Margem líquida', (x) => x.mLiq, (v) => pctSem(v)],
  ];
  const cel = (v) => `<td class="n">${v}</td>`;
  const varCel = (a, b, margem) => {
    if (margem) { if (!fin(a) || !fin(b)) return `<td class="n">${TRACO}</td>`; const d = Math.round((a - b) * 1000) / 10; return `<td class="n ${sinal(d)}">${d > 0 ? '+' : d < 0 ? '-' : ''}${nf(1).format(Math.abs(d))} p.p.</td>`; }
    const v = variacao(a, b); return `<td class="n ${sinal(v)}">${pct(v)}</td>`;
  };
  return `<table class="tab"><thead><tr><th>R$ bilhões</th><th class="n">${q.r}</th>${ano ? `<th class="n">${ano.r}</th><th class="n">no ano</th>` : ''}${ant ? `<th class="n">${ant.r}</th><th class="n">no tri.</th>` : ''}</tr></thead><tbody>
    ${linhas.map(([nome, f, fm]) => { const margem = /Margem/.test(nome); return `<tr><td>${nome}</td>${cel(fm(f(q)))}${ano ? cel(fm(f(ano))) + varCel(f(q), f(ano), margem) : ''}${ant ? cel(fm(f(ant))) + varCel(f(q), f(ant), margem) : ''}</tr>`; }).join('')}
  </tbody></table>`;
}

function tabelaBalanco(D) {
  const b = D.balanco; if (!b) return '';
  const fin_ = D.empresa.financeira;
  const linhas = [
    ['Patrimônio líquido', reais(b.pl)], ['Ativo total', reais(b.ativo)],
    ...(fin_ ? [] : [
      ['Caixa e aplicações', reais(b.caixa)], ['Dívida bruta', reais(b.divBruta)],
      [fin(b.divLiq) && b.divLiq < 0 ? 'Caixa líquido' : 'Dívida líquida', reais(fin(b.divLiq) ? Math.abs(b.divLiq) : null)],
      ['Dívida líquida / EBITDA', fin(D.bolsa.dle) ? vezes(D.bolsa.dle) : TRACO],
      ['Caixa das operações no tri.', reais(b.cfo)], ['Investimento (capex) no tri.', reais(b.capex)], ['Caixa livre no tri.', reais(b.fcf)],
    ]),
  ];
  return `<table class="tab tab-2"><tbody>${linhas.map(([k, v]) => `<tr><td>${k}</td><td class="n">${v}</td></tr>`).join('')}</tbody></table>`;
}

function tabelaBolsa(D) {
  const B = D.bolsa;
  const rets = [['1 mês', B.ret.m1], ['6 meses', B.ret.m6], ['No ano', B.ret.ytd], ['12 meses', B.ret.a1], ['5 anos', B.ret.a5]];
  const mult = [['P/L', B.pl, B.medPl], ['P/VP', B.pvp, B.medPvp], ...(D.empresa.financeira ? [] : [['EV/EBITDA', B.evEbitda, B.medEv]])];
  return `<div class="duas">
    <table class="tab tab-2"><thead><tr><th>Variação do preço</th><th class="n">${esc(D.empresa.t)}</th></tr></thead><tbody>
      ${rets.map(([k, v]) => `<tr><td>${k}</td><td class="n ${sinal(v)}">${pct(v)}</td></tr>`).join('')}
      <tr><td>12 meses com proventos</td><td class="n ${sinal(B.retT1)}">${pct(B.retT1)}</td></tr>
    </tbody></table>
    <table class="tab tab-2"><thead><tr><th>Múltiplo</th><th class="n">Hoje</th><th class="n">Mediana*</th></tr></thead><tbody>
      ${mult.map(([k, v, m]) => `<tr><td>${k}</td><td class="n">${vezes(v)}</td><td class="n">${vezes(m)}</td></tr>`).join('')}
      <tr><td>Dividend yield</td><td class="n">${pctSem(B.dy)}</td><td class="n">${TRACO}</td></tr>
      <tr><td>Volatilidade 12m</td><td class="n">${pctSem(B.vol1a, 0)}</td><td class="n">${TRACO}</td></tr>
    </tbody></table></div>`;
}

function tabelaPares(D) {
  const P = D.pares; if (!P) return '';
  const fin_ = D.empresa.financeira;
  const linhas = P.linhas.map((x) => `<tr class="${x.eu ? 'eu' : ''}"><td><b>${esc(x.t)}</b> <span class="mudo">${esc(x.n)}</span></td><td class="n">${reais(x.vm)}</td><td class="n">${vezes(x.pl)}</td><td class="n">${vezes(x.pvp)}</td><td class="n">${pctSem(x.roe)}</td>${fin_ ? '' : `<td class="n">${pctSem(x.mLiq)}</td>`}<td class="n">${pctSem(x.dy)}</td><td class="n ${sinal(x.a1)}">${pct(x.a1, 0)}</td></tr>`).join('');
  const m = P.mediana;
  return `<table class="tab tab-pares"><thead><tr><th>Empresa</th><th class="n">Valor de mercado</th><th class="n">P/L</th><th class="n">P/VP</th><th class="n">ROE</th>${fin_ ? '' : '<th class="n">Margem líq.</th>'}<th class="n">DY</th><th class="n">12 meses</th></tr></thead>
    <tbody>${linhas}<tr class="med"><td>Mediana do ${esc(P.recorte)} (${P.n})</td><td class="n">${TRACO}</td><td class="n">${vezes(m.pl)}</td><td class="n">${vezes(m.pvp)}</td><td class="n">${pctSem(m.roe)}</td>${fin_ ? '' : `<td class="n">${pctSem(m.mLiq)}</td>`}<td class="n">${pctSem(m.dy)}</td><td class="n ${sinal(m.a1)}">${pct(m.a1, 0)}</td></tr></tbody></table>`;
}

function tabelaMacro(D) {
  const m = D.macro; if (!m) return '';
  const linhas = [
    ['Selic (meta do Copom)', pp(m.selic), m.selicDesde ? `desde ${dataBr(m.selicDesde)}` : ''],
    ['IPCA em 12 meses', pp(m.ipca12), m.ipcaRef ? `até ${mesCurto(m.ipcaRef)}` : ''],
    ['Prefixado de 1 ano', pp(m.pre1), m.curvaData ? `ANBIMA, ${dataBr(m.curvaData)}` : ''],
    ['Prefixado de 5 anos', pp(m.pre5), ''],
    ['Juro real (IPCA+) de 5 anos', pp(m.real5), ''],
    ['DI futuro jan/31', pp(m.di31), 'B3'],
    ['Dólar', fin(m.usd) ? `R$ ${nf(2).format(m.usd)}` : TRACO, m.usdData ? dataBr(m.usdData) : ''],
    ...(m.pib ? [['PIB contra um ano antes', fin(m.pib.ano) ? `${m.pib.ano > 0 ? '+' : ''}${nf(1).format(m.pib.ano)}%` : TRACO, `IBGE, ${m.pib.periodo.replace(/(\d{4})T(\d)/, '$2T$1')}`]] : []),
    ...(m.ust10 ? [['Treasury de 10 anos (EUA)', pp(m.ust10.y10), dataBr(m.ust10.data)]] : []),
    ...(m.fed ? [['Juro do Fed (EUA)', `${nf(2).format(m.fed.de)}% a ${nf(2).format(m.fed.ate)}%`, '']] : []),
  ].filter(([, v]) => v !== TRACO);
  return `<table class="tab tab-macro"><tbody>${linhas.map(([k, v, o]) => `<tr><td>${k}</td><td class="n">${v}</td><td class="mudo">${o}</td></tr>`).join('')}</tbody></table>`;
}

function tabelaFocus(D) {
  const m = D.macro; if (!m?.focus?.length) return '';
  const anos = [...new Set(m.focus.map((x) => x.ano))].sort();
  const nomes = [['IPCA', 'IPCA'], ['Selic', 'Selic no fim do ano'], ['PIB Total', 'PIB'], ['Câmbio', 'Dólar no fim do ano']];
  const fmt = (ind, v) => (!fin(v) ? TRACO : ind === 'Câmbio' ? `R$ ${nf(2).format(v)}` : `${nf(2).format(v)}%`);
  const rows = nomes.filter(([ind]) => m.focus.some((x) => x.ind === ind)).map(([ind, nome]) => `<tr><td>${nome}</td>${anos.map((a) => { const x = m.focus.find((y) => y.ind === ind && y.ano === a); return `<td class="n">${fmt(ind, x?.hoje)}</td><td class="n mudo">${fmt(ind, x?.sem4)}</td>`; }).join('')}</tr>`).join('');
  return `<table class="tab"><thead><tr><th>Focus</th>${anos.map((a) => `<th class="n">${a}</th><th class="n mudo">4 sem.</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
}

function perfil(D) {
  const E = D.empresa;
  const fatos = [
    E.fundacao ? ['Fundação', /^\d{4}-\d{2}-\d{2}/.test(E.fundacao) ? dataBr(E.fundacao) : esc(E.fundacao)] : null,
    E.controle ? ['Controle', esc(E.controle)] : null,
    fin(E.freeFloat) ? ['Ações em circulação', `${nf(1).format(E.freeFloat)}% do capital`] : null,
    fin(E.empregados) ? ['Empregados', nf(0).format(E.empregados)] : null,
    E.indices?.length ? ['Nos índices', E.indices.slice(0, 4).map((x) => `${esc(x.nome)} (${nf(2).format(x.peso)}%)`).join(', ')] : null,
    ['Segmento na B3', esc(E.sg || E.ss || E.s || '')],
  ].filter(Boolean);
  const acion = E.acionistas?.length ? svgHorizontais({ linhas: E.acionistas.map((a) => ({ nome: a.nome.length > 22 ? `${a.nome.slice(0, 21)}…` : a.nome, v: a.total / 100, cor: a.controlador ? COR.cobalto : COR.cobaltoClaro })), W: 236, fmt: (v) => `${nf(1).format(v * 100)}%`, alturaLinha: 22 }) : '';
  return `<aside class="perfil">
    <dl>${fatos.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
    ${acion ? `<p class="perfil-tit">Maiores acionistas</p>${acion}<p class="nota">Em azul forte, o grupo de controle. Formulário de referência da CVM.</p>` : ''}
  </aside>`;
}

/* ================================================================== documento */

export const AVISO = 'Este relatório foi produzido automaticamente pelo Prisma, da The Link Research, a partir de dados públicos: demonstrações financeiras e formulários entregues pela companhia à CVM, cotações e cadastros da B3 e indicadores econômicos do Banco Central, do IBGE, da ANBIMA, do Tesouro e do Federal Reserve dos Estados Unidos. O texto foi escrito por inteligência artificial e cada número dele foi conferido automaticamente contra esses dados antes da publicação. O relatório descreve fatos e não constitui recomendação de investimento, análise de valor, oferta ou solicitação de compra ou venda de valores mobiliários; não leva em conta os objetivos, a situação financeira ou o perfil de quem o lê. As expectativas do Focus são a mediana das projeções de instituições do mercado coletadas pelo Banco Central, não projeções do Prisma. As medidas de reação da ação ao juro e ao Ibovespa descrevem o passado e não garantem comportamento futuro. Rentabilidade passada não é garantia de rentabilidade futura. Os dados podem conter erros das fontes ou do processamento; confira os documentos originais antes de decidir.';

/**
 * O HTML do relatório. `rel` é o JSON gravado (texto + `dados`); `marca` traz o SVG dos logos (lidos de research/marca
 * por quem chama, para este módulo continuar puro).
 */
export function htmlDoRelatorio(rel, marca = {}) {
  const D = rel.dados; const E = D.empresa; const B = D.bolsa;
  const refs = new Map((rel.fontes || []).filter((f) => /^https?:\/\//.test(f.url || '')).map((f, i) => [f.id, { ...f, n: i + 1 }]));
  const fin_ = E.financeira;
  const em = rel.geradoEm ? rel.geradoEm.slice(0, 10) : B.data;
  const n = (k) => String(k).padStart(2, '0');
  let num = 0; const prox = () => n(++num);

  // Capa: os números da casa, sem juízo.
  const tiles = [
    ['Preço', brl(B.preco), B.carimbo || `fechamento de ${dataBr(B.data)}`],
    ['Valor de mercado', reais(B.vm), ''],
    ['12 meses', pct(B.ret.a1), 'variação do preço', sinal(B.ret.a1)],
    [fin_ ? 'P/VP' : 'P/L', vezes(fin_ ? B.pvp : B.pl), fin_ ? 'preço sobre patrimônio' : 'preço sobre lucro'],
    ['ROE', pctSem(B.roe), '12 meses'],
    ['Dividend yield', pctSem(B.dy), '12 meses'],
  ];
  const pr = D.preco;
  const grafCapa = pr ? svgLinhas({ d: pr.d, series: [{ v: pr.ib, cor: COR.tinta4, nome: pr.fonteIbov }, { v: pr.p, cor: COR.cobalto, nome: E.t, area: true, grossa: true }], W: 336, H: 150, rotulos: 4 }) : '';

  // Gráficos do miolo.
  const triCats = D.tri.map((x) => x.r);
  const grafTri = D.tri.length >= 3 ? svgBarras({ cats: triCats, grupos: [{ nome: fin_ ? 'Receitas' : 'Receita líquida', cor: COR.cobaltoClaro, v: D.tri.map((x) => (fin(x.receita) ? x.receita / 1e9 : null)) }, { nome: 'Lucro dos controladores', cor: COR.cobalto, v: D.tri.map((x) => (fin(x.lucro) ? x.lucro / 1e9 : null)) }], W: 660, H: 210, fmt: (x) => nf(Math.abs(x) >= 10 ? 0 : 1).format(x), rotular: true }) : '';
  const grafMarg = !fin_ && D.tri.filter((x) => fin(x.mEbitda)).length >= 3 ? svgLinhas({ d: D.tri.map((x) => x.fim), series: [{ v: D.tri.map((x) => (fin(x.mEbitda) ? x.mEbitda * 100 : null)), cor: COR.e4, grossa: true }, { v: D.tri.map((x) => (fin(x.mLiq) ? x.mLiq * 100 : null)), cor: COR.cobalto, grossa: true }], W: 316, H: 170, fmt: (x) => `${nf(0).format(x)}%`, rotulos: 4 }) : '';
  const grafAnual = D.anual.length >= 3 ? svgBarras({ cats: D.anual.map((x) => x.ano), grupos: [{ nome: 'Receita', cor: COR.cobaltoClaro, v: D.anual.map((x) => (fin(x.receita) ? x.receita / 1e9 : null)) }, { nome: 'Lucro', cor: COR.cobalto, v: D.anual.map((x) => (fin(x.lucro) ? x.lucro / 1e9 : null)) }], W: 336, H: 190, fmt: (x) => nf(Math.abs(x) >= 10 ? 0 : 1).format(x) }) : '';
  const mt = D.multiplo;
  const grafMult = mt ? svgLinhas({ d: mt.d, series: [{ v: mt.v, cor: COR.cobalto, area: true, grossa: true }], W: 336, H: 180, fmt: (x) => `${nf(0).format(x)}x`, ref: fin(mt.mediana) ? { valor: mt.mediana } : null, rotulos: 5 }) : '';
  const grafPreco = pr ? svgLinhas({ d: pr.d, series: [{ v: pr.ib, cor: COR.tinta4 }, { v: pr.p, cor: COR.cobalto, area: true, grossa: true }], W: 316, H: 180, rotulos: 4 }) : '';
  const S = D.setor;
  const grafSetor = S ? svgHorizontais({ linhas: [{ nome: E.t, v: B.ret.a1, eu: true }, { nome: `Setor ${S.nome}`.slice(0, 24), v: S.a1, cor: COR.e3 }, ...(fin(S.ibovA1) ? [{ nome: 'Ibovespa', v: S.ibovA1, cor: COR.tinta4 }] : []), ...(D.pares && fin(D.pares.mediana.a1) ? [{ nome: `Mediana dos pares`, v: D.pares.mediana.a1, cor: COR.e4 }] : [])], W: 316, fmt: (v) => pct(v), alturaLinha: 28 }) : '';
  const C = D.commodity;
  const grafCom = C ? svgLinhas({ d: C.d, series: [{ v: C.v, cor: COR.e5, area: true, grossa: true }], W: 316, H: 160, fmt: (x) => nf(x >= 100 ? 0 : 1).format(x), rotulos: 4 }) : '';

  const temSetorTexto = (rel.secoes || []).some((s) => s.k === 'setor');
  const temCenarioTexto = (rel.secoes || []).some((s) => s.k === 'cenario');
  const docs = D.comunicados || [];
  const destaques = (rel.destaques || []).map((x) => `<li>${esc(x)}</li>`).join('');

  const corpo = `
  <section class="capa">
    <div class="capa-escura">
      <div class="capa-luz"></div>
      <header class="capa-topo">${marca.negativo || '<b>The Link Research</b>'}<span>Prisma · Relatório de empresa</span></header>
      <div class="capa-empresa">
        <p class="capa-kicker">${esc(E.t)}${E.outras?.length ? ` · ${esc(E.outras.join(' · '))}` : ''} · ${esc(E.s || '')}</p>
        <h1>${esc(E.n)}</h1>
        <p class="capa-razao">${esc(E.razao || '')}</p>
      </div>
      <div class="capa-manchete">
        <p class="capa-rotulo">${rel.trimestre ? `Resultado do ${esc(rel.trimestre)} e contexto` : 'Perfil e contexto'}</p>
        <h2>${esc(rel.titulo)}</h2>
        ${rel.linhaFina ? `<p class="capa-fina">${esc(rel.linhaFina)}</p>` : ''}
      </div>
      <div class="espectro"></div>
    </div>
    <div class="capa-clara">
      <div class="tiles">${tiles.map(([k, v, s, c]) => `<div class="tile"><span class="tile-k">${k}</span><b class="${c || ''}">${v}</b>${s ? `<span class="tile-s">${s}</span>` : ''}</div>`).join('')}</div>
      <div class="capa-baixo">
        <div class="capa-dest"><p class="bloco-tit">Destaques</p><ul class="destaques">${destaques}</ul></div>
        <div class="capa-graf"><p class="bloco-tit">12 meses, base 100</p>${grafCapa}${pr ? legenda([[COR.cobalto, E.t], [COR.tinta4, pr.fonteIbov]]) : ''}</div>
      </div>
      <p class="capa-pe">${esc(dataExtenso(em))} · Texto automático conferido contra os dados da CVM e da B3. Não é recomendação de investimento.</p>
    </div>
  </section>

  <section class="sec">
    ${cabecalho(prox(), 'A empresa', esc(E.sg || E.ss || E.s || ''))}
    <div class="grade"><div class="texto">${textoDe(rel, 'empresa', refs)}${E.atividade ? `<p class="atividade"><b>Atividade declarada à CVM.</b> ${esc(E.atividade)}</p>` : ''}</div>${perfil(D)}</div>
  </section>

  <section class="sec">
    ${cabecalho(prox(), 'O último resultado', rel.trimestre ? `${esc(rel.trimestre)}, demonstrações entregues à CVM` : 'demonstrações entregues à CVM')}
    <div class="texto texto-largo">${textoDe(rel, 'resultado', refs)}</div>
    ${quadro(`${fin_ ? 'Receitas' : 'Receita'} e lucro por trimestre (R$ bilhões)`, grafTri ? grafTri + legenda([[COR.cobaltoClaro, fin_ ? 'Receitas' : 'Receita líquida'], [COR.cobalto, 'Lucro dos controladores']]) : '', 'Lucro dos controladores, trimestre isolado. Prejuízo em vermelho.')}
    ${quadro('O trimestre em números', tabelaTrimestre(D), 'Variação percentual só entre valores positivos; margem em pontos percentuais.')}
  </section>

  <section class="sec">
    ${cabecalho(prox(), 'Balanço e caixa', D.balanco ? `em ${dataBr(D.balanco.fim)}` : '')}
    <div class="grade"><div class="texto">${textoDe(rel, 'balanco', refs)}</div><aside>${quadro('Balanço', tabelaBalanco(D))}</aside></div>
    <div class="duas">
      ${quadro('Exercícios (R$ bilhões)', grafAnual ? grafAnual + legenda([[COR.cobaltoClaro, fin_ ? 'Receitas' : 'Receita'], [COR.cobalto, 'Lucro dos controladores']]) : '', 'Demonstrações anuais (DFP) da CVM.')}
      ${quadro('Margens por trimestre', grafMarg ? grafMarg + legenda([[COR.e4, 'Margem EBITDA'], [COR.cobalto, 'Margem líquida']]) : '')}
    </div>
  </section>

  <section class="sec">
    ${cabecalho(prox(), 'Na bolsa', B.carimbo && B.indicadores !== B.data ? `preço: ${B.carimbo}; múltiplos: fechamento de ${dataBr(B.indicadores)}` : `fechamento de ${dataBr(B.data)}`)}
    <div class="texto texto-largo">${textoDe(rel, 'bolsa', refs)}</div>
    <div class="duas">
      ${quadro(`${E.t} contra o ${pr?.fonteIbov || 'Ibovespa'}, 12 meses (base 100)`, grafPreco ? grafPreco + legenda([[COR.cobalto, E.t], [COR.tinta4, pr.fonteIbov]]) : '', 'Preço sem proventos.')}
      ${quadro(`${mt?.nome || 'Múltiplo'} mês a mês, 5 anos`, grafMult, mt ? `Tracejado: mediana mês a mês desde ${mesCurto(mt.desde)}${fin(mt.mediana) ? `, ${vezes(mt.mediana)}` : ''}. O de hoje está no percentil ${fin(mt.percentil) ? nf(0).format(mt.percentil) : '-'} da própria série.` : '')}
    </div>
    ${quadro('Preço e múltiplos', tabelaBolsa(D), '* Mediana mês a mês da própria empresa desde 2011 (ou desde o primeiro balanço publicado). Múltiplos de 12 meses.')}
  </section>

  <section class="sec">
    <div class="abre">${cabecalho(prox(), 'Setor e pares', D.pares ? `${esc(D.pares.recorte)} ${esc(D.pares.nome)}` : esc(E.s || ''))}
    ${temSetorTexto ? `<div class="texto texto-largo">${textoDe(rel, 'setor', refs)}</div>` : ''}
    ${quadro(D.pares ? `As maiores do ${D.pares.recorte}, pelo valor de mercado` : 'Pares', tabelaPares(D), D.pares ? `Múltiplos de 12 meses no fechamento de ${dataBr(B.indicadores || B.data)}. Em destaque, ${esc(E.n)}. P/L só com lucro.` : '')}</div>
    ${quadro('Variação do preço em 12 meses', grafSetor, S ? `Setor: média ponderada pelo valor de mercado das ${S.n} empresas do setor com página no Prisma.` : '', 'estreito')}
  </section>

  <section class="sec">
    ${cabecalho(prox(), 'Cenário econômico', `Brasil e exterior${D.macro?.focusData ? `, Focus de ${dataBr(D.macro.focusData)}` : ''}`)}
    ${temCenarioTexto ? `<div class="texto texto-largo">${textoDe(rel, 'cenario', refs)}</div>` : ''}
    <div class="duas">
      ${quadro('Juros, inflação e câmbio', tabelaMacro(D), 'Fontes: Banco Central (SGS), ANBIMA, B3, IBGE, Tesouro dos EUA e Federal Reserve.')}
      <div>
        ${quadro('O que o mercado espera (Focus)', tabelaFocus(D), D.macro?.focusSem4 ? `Mediana das expectativas coletadas pelo Banco Central. Em cinza, a de ${dataBr(D.macro.focusSem4)}.` : 'Mediana das expectativas coletadas pelo Banco Central.')}
        ${C ? quadro(`${C.nome}, 12 meses (${C.unidade})`, grafCom, `${esc(C.fonte)}. Último: ${nf(2).format(C.valor)} em ${dataBr(C.data)}${fin(C.a1) ? `, ${pct(C.a1)} em 12 meses` : ''}.`) : ''}
      </div>
    </div>
    ${fin(D.sens?.juros) || fin(D.sens?.beta) ? `<div class="sens">
      ${fin(D.sens.juros) ? `<div><b>${pct(D.sens.juros)}</b><span>variação média do preço para cada 1 ponto de alta do juro prefixado de 5 anos, em 156 semanas</span></div>` : ''}
      ${fin(D.sens.beta) ? `<div><b>${nf(2).format(D.sens.beta)}</b><span>beta de 12 meses contra o Ibovespa (1 é o mesmo movimento do índice)</span></div>` : ''}
      <p class="nota">Medidas do Prisma sobre o histórico de preços. Descrevem o passado, não preveem.</p>
    </div>` : ''}
  </section>

  <section class="sec sec-fim">
    ${docs.length || refs.size ? `<div class="abre">${cabecalho(prox(), 'Comunicados recentes', 'à CVM, nos últimos 180 dias')}
    <div class="texto texto-largo">${textoDe(rel, 'comunicados', refs)}</div>
    <ol class="docs">${docs.map((x) => `<li><span class="mudo">${dataBr(x.dt)}</span> <b>${esc(x.cat)}</b> ${x.link ? `<a href="${esc(x.link)}">${esc(x.assunto)}</a>` : esc(x.assunto)}</li>`).join('')}</ol></div>` : ''}
    ${D.proximoBalanco ? `<p class="prox">Próximo balanço previsto para <b>${dataBr(D.proximoBalanco)}</b>.</p>` : ''}
    <div class="sobre">
      <div class="sobre-marca">${marca.cor || '<b>The Link Research</b>'}</div>
      <h3>Sobre este relatório</h3>
      <p>${esc(AVISO)}</p>
      <p><b>Fontes.</b> Demonstrações financeiras: CVM (DFP e ITR, consolidadas quando a companhia publica), trimestre isolado e lucro dos controladores. Cadastro e acionistas: formulário de referência e FCA da CVM. Cotações, índices e classificação setorial: B3. Juros e inflação: Banco Central, IBGE e ANBIMA. Exterior: Tesouro e Federal Reserve dos Estados Unidos. ${C ? `${esc(C.nome)}: ${esc(C.fonte)}.` : ''} Preços: ${B.carimbo || `fechamento de ${dataBr(B.data)}`}; relatório gerado em ${dataBr(em)}.</p>
      <p class="mudo">prismabythelink.vercel.app · ${esc(E.n)} (${esc(E.t)})</p>
    </div>
  </section>`;

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(E.n)} (${esc(E.t)}) · Relatório Prisma · The Link Research</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=Inter:wght@400;500;600;700&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&display=block" rel="stylesheet">
<style>${CSS(E, em)}</style></head><body>${corpo}</body></html>`;
}

const rodape = (E, em) => `"${String(`${E.n} (${E.t}) · Relatório Prisma · ${dataBr(em)}`).replace(/"/g, '')}"`;

const CSS = (E, em) => `
@page { size: A4; margin: 15mm 15mm 17mm;
  @bottom-left { content: ${rodape(E, em)}; font: 500 7.5pt Inter, sans-serif; color: #9aa0b2; }
  @bottom-right { content: "The Link Research · " counter(page) " de " counter(pages); font: 500 7.5pt Inter, sans-serif; color: #9aa0b2; } }
@page capa { margin: 0; @bottom-left { content: none; } @bottom-right { content: none; } }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; background: #fff; color: ${COR.tinta}; }
body { font: 400 9.5pt/1.5 Inter, system-ui, sans-serif; font-variant-numeric: tabular-nums; }
a { color: ${COR.cobalto}; text-decoration: none; }
.nd { color: ${COR.tinta4}; }
.mudo { color: ${COR.tinta3}; }
.alta { color: ${COR.alta}; } .baixa { color: ${COR.baixa}; }

/* capa */
.capa { page: capa; height: 297mm; display: flex; flex-direction: column; break-after: page; }
.capa-escura { position: relative; background: #0b0d12; color: #eef0f6; padding: 15mm 16mm 0; height: 166mm; overflow: hidden; display: flex; flex-direction: column; }
.capa-luz { position: absolute; inset: 0; background:
  radial-gradient(60% 70% at 88% 8%, rgba(36,80,240,.55), transparent 70%),
  radial-gradient(45% 55% at 70% 95%, rgba(122,90,240,.35), transparent 70%),
  linear-gradient(transparent 0 0); }
.capa-luz::after { content: ''; position: absolute; inset: 0; background-image: linear-gradient(rgba(255,255,255,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.045) 1px, transparent 1px); background-size: 9mm 9mm; mask-image: linear-gradient(180deg, #000, transparent 85%); }
.capa-topo { position: relative; display: flex; justify-content: space-between; align-items: center; }
.capa-topo svg { height: 7mm; width: auto; }
.capa-topo span { font: 600 7.5pt Inter; letter-spacing: .14em; text-transform: uppercase; color: rgba(238,240,246,.7); }
.capa-empresa { position: relative; margin-top: 22mm; }
.capa-kicker { margin: 0 0 3mm; font: 600 8.5pt Inter; letter-spacing: .12em; text-transform: uppercase; color: #7c97ff; }
.capa h1 { margin: 0; font: 800 44pt/1 Archivo, sans-serif; font-stretch: 92%; letter-spacing: -.01em; }
.capa-razao { margin: 3mm 0 0; font-size: 9pt; color: rgba(238,240,246,.6); }
.capa-manchete { position: relative; margin-top: auto; padding-bottom: 11mm; max-width: 150mm; }
.capa-rotulo { margin: 0 0 2.5mm; font: 600 7.5pt Inter; letter-spacing: .14em; text-transform: uppercase; color: rgba(238,240,246,.6); }
.capa-manchete h2 { margin: 0; font: 600 19pt/1.22 'Source Serif 4', Georgia, serif; }
.capa-fina { margin: 3.5mm 0 0; font-size: 10pt; line-height: 1.5; color: rgba(238,240,246,.78); }
.espectro { position: absolute; left: 0; right: 0; bottom: 0; height: 2.2mm; background: linear-gradient(64deg, #7a5af0, #2450f0 22%, #1e9bf0 42%, #12a89d 60%, #e8a23a 80%, #ef6b4d); }
.capa-clara { flex: 1; padding: 9mm 16mm 10mm; display: flex; flex-direction: column; }
.tiles { display: grid; grid-template-columns: repeat(6, 1fr); border: 1px solid ${COR.linha}; border-radius: 2.5mm; overflow: hidden; }
.tile { padding: 3.2mm 3mm; border-left: 1px solid ${COR.linha}; display: flex; flex-direction: column; gap: .8mm; }
.tile:first-child { border-left: 0; }
.tile-k { font: 600 6.5pt Inter; letter-spacing: .1em; text-transform: uppercase; color: ${COR.tinta3}; }
.tile b { font: 700 13pt Archivo, sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tile-s { font-size: 6.5pt; color: ${COR.tinta3}; }
.capa-baixo { display: grid; grid-template-columns: 1fr 89mm; gap: 8mm; margin-top: 8mm; }
.bloco-tit { margin: 0 0 2.5mm; font: 700 7.5pt Inter; letter-spacing: .12em; text-transform: uppercase; color: ${COR.cobalto}; }
.destaques { margin: 0; padding: 0; list-style: none; display: grid; gap: 3mm; }
.destaques li { position: relative; padding-left: 5mm; font: 400 10pt/1.45 'Source Serif 4', Georgia, serif; color: ${COR.tinta}; }
.destaques li::before { content: ''; position: absolute; left: 0; top: .5em; width: 2mm; height: 2mm; background: ${COR.cobalto}; transform: rotate(45deg); }
.capa-pe { margin: auto 0 0; padding-top: 4mm; border-top: 1px solid ${COR.linha}; font-size: 7.5pt; color: ${COR.tinta3}; }

/* miolo */
.sec { margin: 0 0 8mm; }
.sec-cab { display: flex; gap: 4mm; align-items: flex-start; padding-bottom: 2.5mm; margin-bottom: 4mm; border-bottom: 1.5px solid ${COR.tinta}; break-after: avoid; }
.sec-num { font: 800 15pt/1 Archivo, sans-serif; color: ${COR.cobalto}; padding-top: .6mm; }
.sec-cab h2 { margin: 0; font: 800 15pt/1.1 Archivo, sans-serif; font-stretch: 96%; letter-spacing: .01em; text-transform: uppercase; }
.sec-sub { margin: 1mm 0 0; font-size: 8pt; color: ${COR.tinta3}; }
.grade { display: grid; grid-template-columns: 1fr 64mm; gap: 7mm; align-items: start; }
.texto p { margin: 0 0 2.6mm; font: 400 10pt/1.55 'Source Serif 4', Georgia, serif; color: #1e2230; text-align: left; hyphens: auto; }
.texto-largo { columns: 2; column-gap: 7mm; margin-bottom: 3mm; }
.texto-largo p { break-inside: avoid-column; }
.atividade { font-size: 8.8pt !important; color: ${COR.tinta2} !important; }
.ref { font: 600 6pt Inter; margin-left: .4mm; }
.perfil { border-left: 2px solid ${COR.cobalto}; padding-left: 4mm; }
.perfil dl { margin: 0 0 4mm; display: grid; gap: 2mm; }
.perfil dt { font: 600 6.5pt Inter; letter-spacing: .1em; text-transform: uppercase; color: ${COR.tinta3}; }
.perfil dd { margin: -1.4mm 0 0; font-size: 8.8pt; }
.perfil-tit { margin: 0 0 1mm; font: 700 6.5pt Inter; letter-spacing: .1em; text-transform: uppercase; color: ${COR.cobalto}; }
.quadro { margin: 0 0 5mm; break-inside: avoid; }
.abre { break-inside: avoid; }
.quadro figcaption { font: 700 7.2pt Inter; letter-spacing: .08em; text-transform: uppercase; color: ${COR.tinta2}; margin-bottom: 2mm; }
.quadro.estreito { max-width: 90mm; }
.nota { margin: 1.5mm 0 0; font-size: 7pt; line-height: 1.4; color: ${COR.tinta3}; }
.duas { display: grid; grid-template-columns: 1fr 1fr; gap: 7mm; align-items: start; }
.g { display: block; max-width: 100%; height: auto; overflow: visible; }
.g-eixo { font: 500 8px Inter, sans-serif; fill: ${COR.tinta3}; }
.g-val { font: 600 7.5px Inter, sans-serif; fill: ${COR.tinta2}; }
.g-ref { font: 600 8px Inter, sans-serif; fill: ${COR.tinta2}; }
.g-rot { font: 500 8.5px Inter, sans-serif; fill: ${COR.tinta2}; }
.g-num { font: 700 8.5px Inter, sans-serif; fill: ${COR.tinta}; }
.g-eu { font-weight: 700; fill: ${COR.tinta}; }
.legenda { display: flex; gap: 4mm; flex-wrap: wrap; margin-top: 1.5mm; font-size: 7pt; color: ${COR.tinta2}; }
.legenda i { display: inline-block; width: 3.5mm; height: 2mm; border-radius: .5mm; margin-right: 1.4mm; vertical-align: middle; }
.tab { width: 100%; border-collapse: collapse; font-size: 8.2pt; }
.tab th { font: 600 6.8pt Inter; letter-spacing: .06em; text-transform: uppercase; color: ${COR.tinta3}; text-align: left; padding: 1.4mm 1.6mm; border-bottom: 1px solid ${COR.tinta}; }
.tab td { padding: 1.5mm 1.6mm; border-bottom: 1px solid ${COR.linha2}; }
.tab .n { text-align: right; white-space: nowrap; }
.tab-2 td:first-child { color: ${COR.tinta2}; }
.tab tr.eu td { background: ${COR.cobaltoFundo}; font-weight: 600; }
.tab tr.med td { font-weight: 600; border-top: 1px solid ${COR.tinta4}; color: ${COR.tinta2}; }
.tab-pares td:first-child { max-width: 52mm; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tab-macro td.mudo { font-size: 7pt; }
.sens { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; padding: 4mm; background: #f6f7fa; border-radius: 2mm; break-inside: avoid; }
.sens div { display: flex; gap: 3mm; align-items: baseline; }
.sens b { font: 800 15pt Archivo, sans-serif; color: ${COR.cobalto}; white-space: nowrap; }
.sens span { font-size: 8pt; color: ${COR.tinta2}; }
.sens .nota { grid-column: 1 / -1; margin: 0; }
.docs { margin: 0 0 4mm; padding-left: 5mm; font-size: 8.5pt; display: grid; gap: 1.6mm; }
.prox { font-size: 9pt; margin: 0 0 6mm; }
.sobre { margin-top: 6mm; padding: 5mm 6mm; border: 1px solid ${COR.linha}; border-radius: 2.5mm; break-inside: avoid; position: relative; }
.sobre::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 1.2mm; border-radius: 2.5mm 2.5mm 0 0; background: linear-gradient(64deg, #7a5af0, #2450f0 22%, #1e9bf0 42%, #12a89d 60%, #e8a23a 80%, #ef6b4d); }
.sobre-marca svg { height: 6mm; width: auto; }
.sobre h3 { margin: 4mm 0 2mm; font: 800 10pt Archivo, sans-serif; text-transform: uppercase; letter-spacing: .04em; }
.sobre p { margin: 0 0 2mm; font-size: 7.6pt; line-height: 1.5; color: ${COR.tinta2}; }
`;
