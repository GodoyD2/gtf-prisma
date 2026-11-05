// Tela Aprender (#/aprender e #/aprender/<tópico>): indicadores fundamentalistas
// explicados com a conta feita numa empresa de verdade.
//
// O texto mora em app/js/ativo/aprender-conteudo.js; aqui só se escolhe a
// empresa do exemplo, se desenha e se liga. A empresa vem do mesmo
// /api/ativo?ticker= da página da empresa (cache de cinco minutos), então
// trocar de tópico não busca nada de novo.

import * as fmt from '../fmt.js';
import { esc } from '../ui.js';
import { pegarAtivo, campoDeBusca, lerPreferencia, gravarPreferencia, linkEmpresa } from '../ativo/comum.js';
import { MODULOS, TOPICOS, TOPICO, TOPICOS_DO_MODULO, EXEMPLOS, contexto, F } from '../ativo/aprender-conteudo.js';

const fin = Number.isFinite;
const PREF = 'aprender.exemplo';
const OPERADORES = new Set(['÷', '+', '−', '-', '×', '^ (1 / anos)', '− 1']);

// ---------------------------------------------------------------- formato

function formatar(v, formato) {
  if (formato === '%' || formato === 'pct') return F.pct(v);
  if (formato === 'x') return F.x(v);
  if (formato === 'rs') return F.rs(v);
  if (formato === 'int') return F.int(v);
  return F.n(v);
}

function valorAtual(d, t) {
  if (!t.chave) return null;
  if (t.origem === 'scores') return d.linha.scores?.[t.chave];
  if (t.origem === 'risco') return d.linha.risco?.[t.chave];
  return d.ind?.[t.chave];
}

const TOM = { bom: 'var(--alta)', ruim: 'var(--baixa)', atencao: 'var(--ouro)', neutro: 'var(--brand-vivo)' };

// ---------------------------------------------------------------- gráficos

/**
 * Régua com as faixas de leitura, o valor da empresa e a mediana do grupo.
 * Valor fora da régua encosta na borda com uma seta, em vez de sumir.
 */
function regua(r, valor, { formato, mediana = null, rotuloMediana = 'mediana do grupo' } = {}) {
  const L = 720;
  const H = fin(mediana) ? 118 : 98;
  const x0 = 12;
  const x1 = L - 12;
  const escala = (v) => x0 + ((Math.min(Math.max(v, r.min), r.max) - r.min) / (r.max - r.min)) * (x1 - x0);
  const ancora = (x) => (x < 90 ? 'start' : x > L - 90 ? 'end' : 'middle');
  let antes = r.min;
  const faixas = r.zonas.map((z) => {
    const a = escala(antes);
    const b = escala(z.ate);
    const antesDaFaixa = antes;
    antes = z.ate;
    const de = formatar(antesDaFaixa, formato);
    return `<rect data-dica="${esc(`${z.rotulo}: de ${de} a ${formatar(z.ate, formato)}`)}" x="${a.toFixed(1)}" y="40" width="${Math.max(0, b - a - 1).toFixed(1)}" height="14" rx="2" style="fill:${TOM[z.tom]};opacity:${z.tom === 'neutro' ? 0.3 : 0.6}"/>
      <text x="${((a + b) / 2).toFixed(1)}" y="72" text-anchor="middle" style="fill:var(--txt-2);font-size:11px">${esc(z.rotulo)}</text>`;
  }).join('');
  const marcas = [r.min, ...r.zonas.map((z) => z.ate)].map((v) => `<text x="${escala(v).toFixed(1)}" y="88" text-anchor="${ancora(escala(v))}" style="fill:var(--txt-3);font-size:10px;font-family:var(--mono)">${esc(formatar(v, formato))}</text>`).join('');
  const seta = (v) => (v < r.min ? '◀ ' : v > r.max ? ' ▶' : '');
  let ponto = '';
  if (fin(valor)) {
    const x = escala(valor);
    ponto = `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="32" y2="60" style="stroke:var(--txt);stroke-width:3"/>
      <text x="${x.toFixed(1)}" y="26" text-anchor="${ancora(x)}" style="fill:var(--txt);font-size:12.5px;font-weight:700">${esc(`${valor < r.min ? seta(valor) : ''}empresa ${formatar(valor, formato)}${valor > r.max ? seta(valor) : ''}`)}</text>`;
  }
  let med = '';
  if (fin(mediana)) {
    const x = escala(mediana);
    med = `<path d="M${x.toFixed(1)},56 l-5,8 h10 z" style="fill:var(--txt-3)"/>
      <text x="${x.toFixed(1)}" y="110" text-anchor="${ancora(x)}" style="fill:var(--txt-3);font-size:11px">${esc(`▲ ${rotuloMediana}: ${formatar(mediana, formato)}`)}</text>`;
  }
  return `<svg class="ap-svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="Régua de leitura">${faixas}${marcas}${med}${ponto}</svg>`;
}

/** Barras por exercício de um campo de ficha.historico.anual. */
function historico(anual, campo, formato) {
  const pts = anual.map((a) => ({ ano: a.fim.slice(0, 4), v: a[campo] })).filter((p) => fin(p.v));
  if (pts.length < 2) return '';
  const L = 720;
  const H = 206;
  const topo = 22;
  const base = 168;
  const max = Math.max(0, ...pts.map((p) => p.v));
  const min = Math.min(0, ...pts.map((p) => p.v));
  const y = (v) => topo + ((max - v) / (max - min || 1)) * (base - topo);
  const passo = (L - 40) / pts.length;
  const barras = pts.map((p, i) => {
    const x = 20 + i * passo + passo * 0.2;
    const w = passo * 0.6;
    const ya = y(Math.max(p.v, 0));
    const yb = y(Math.min(p.v, 0));
    return `<rect data-dica="${esc(`${p.ano}: ${formatar(p.v, formato)}`)}" x="${x.toFixed(1)}" y="${ya.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1, yb - ya).toFixed(1)}" rx="3" style="fill:var(--brand-vivo);opacity:${i === pts.length - 1 ? 1 : 0.55}"/>
      <text x="${(x + w / 2).toFixed(1)}" y="${(p.v < 0 ? yb + 14 : ya - 6).toFixed(1)}" text-anchor="middle" style="fill:var(--txt);font-size:11px;font-family:var(--mono)">${esc(formatar(p.v, formato))}</text>
      <text x="${(x + w / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" style="fill:var(--txt-3);font-size:11px">${p.ano}</text>`;
  }).join('');
  return `<svg class="ap-svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="Histórico anual">
    <line x1="16" x2="${L - 16}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" style="stroke:var(--linha-forte)"/>${barras}</svg>`;
}

/** Cascata da DRE: degraus que somam e subtotais que fecham. */
function cascataDre(d) {
  const a = d.a;
  const desc = fin(a.resultadoDescontinuado) && a.resultadoDescontinuado !== 0 ? a.resultadoDescontinuado : 0;
  let passos;
  if (d.financeira) {
    const outras = fin(a.lucroAntesIr) && fin(a.receita) ? a.lucroAntesIr - a.receita : null;
    passos = [
      { rot: 'Resultado bruto da intermediação', v: a.receita, tipo: 'total' },
      { rot: 'Serviços, despesas, provisões e outras', v: outras },
      { rot: 'Lucro antes do IR', v: a.lucroAntesIr, tipo: 'total' },
      { rot: 'IR e CSLL', v: a.irCsll },
      ...(desc ? [{ rot: 'Operações descontinuadas', v: desc }] : []),
      { rot: 'Lucro líquido', v: a.lucroLiquido, tipo: 'total' },
      { rot: 'Não controladores', v: fin(a.lucroNaoControladores) ? -a.lucroNaoControladores : null },
      { rot: 'Lucro dos controladores', v: a.lucroControladores, tipo: 'total' },
    ];
  } else {
    const outras = fin(a.ebit) && fin(a.lucroBruto) ? a.ebit - a.lucroBruto - (a.despesasVendas || 0) - (a.despesasGerais || 0) : null;
    passos = [
      { rot: 'Receita líquida', v: a.receita, tipo: 'total' },
      { rot: 'Custo dos produtos vendidos', v: a.custo },
      { rot: 'Lucro bruto', v: a.lucroBruto, tipo: 'total' },
      { rot: 'Despesas com vendas', v: a.despesasVendas },
      { rot: 'Despesas gerais e administrativas', v: a.despesasGerais },
      { rot: 'Outras operacionais e equivalência', v: outras },
      { rot: 'EBIT (resultado operacional)', v: a.ebit, tipo: 'total' },
      { rot: 'Resultado financeiro', v: a.resultadoFinanceiro },
      { rot: 'Lucro antes do IR', v: a.lucroAntesIr, tipo: 'total' },
      { rot: 'IR e CSLL', v: a.irCsll },
      ...(desc ? [{ rot: 'Operações descontinuadas', v: desc }] : []),
      { rot: 'Lucro líquido', v: a.lucroLiquido, tipo: 'total' },
      { rot: 'Não controladores', v: fin(a.lucroNaoControladores) ? -a.lucroNaoControladores : null },
      { rot: 'Lucro dos controladores', v: a.lucroControladores, tipo: 'total' },
    ];
  }
  passos = passos.filter((p) => fin(p.v));
  const L = 760;
  const altLinha = 30;
  const esq = 250;
  const dir = L - 110;
  const H = passos.length * altLinha + 16;
  const max = Math.max(...passos.map((p) => Math.abs(p.v)), 1);
  const x = (v) => esq + (v / max) * (dir - esq);
  let nivel = 0;
  const linhas = passos.map((p, i) => {
    const y = 8 + i * altLinha;
    let a0;
    let a1;
    if (p.tipo === 'total') { a0 = 0; a1 = p.v; nivel = p.v; } else { a0 = nivel; a1 = nivel + p.v; nivel = a1; }
    const xa = x(Math.min(a0, a1));
    const xb = x(Math.max(a0, a1));
    const cor = p.tipo === 'total' ? 'var(--brand-vivo)' : p.v < 0 ? 'var(--baixa)' : 'var(--alta)';
    const pctReceita = fin(d.a.receita) && d.a.receita ? ` (${F.pct(p.v / d.a.receita)})` : '';
    return `<text x="${esq - 10}" y="${y + 18}" text-anchor="end" style="fill:${p.tipo === 'total' ? 'var(--txt)' : 'var(--txt-2)'};font-size:12px;font-weight:${p.tipo === 'total' ? 700 : 400}">${esc(p.rot)}</text>
      <rect data-dica="${esc(`${p.rot}: ${F.rs(p.v)}${pctReceita}`)}" x="0" y="${y + 1}" width="${L}" height="${altLinha - 2}" style="fill:transparent"/>
      <rect x="${xa.toFixed(1)}" y="${y + 5}" width="${Math.max(1.5, xb - xa).toFixed(1)}" height="18" rx="3" style="fill:${cor};opacity:${p.tipo === 'total' ? 0.95 : 0.75};pointer-events:none"/>
      <text x="${(Math.max(xb, x(0)) + 8).toFixed(1)}" y="${y + 18}" style="fill:var(--txt);font-size:11px;font-family:var(--mono)">${esc(F.rs(p.v))}<tspan style="fill:var(--txt-3)">${esc(pctReceita)}</tspan></text>`;
  }).join('');
  return `<svg class="ap-svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="Cascata da DRE">
    <line x1="${x(0)}" x2="${x(0)}" y1="4" y2="${H - 4}" style="stroke:var(--linha-forte)"/>${linhas}</svg>`;
}

/** Duas colunas empilhadas: o que a empresa tem contra quem financiou. */
function barrasBalanco(d) {
  const a = d.a;
  const ac = a.ativoCirculante;
  const outrosCirc = fin(ac) ? ac - (a.caixa || 0) - (a.aplicacoesCurto || 0) - (a.contasReceber || 0) - (a.estoques || 0) : null;
  const anc = a.ativoNaoCirculante;
  const outrosNc = fin(anc) ? anc - (a.imobilizado || 0) - (a.intangivel || 0) : null;
  const ativo = [
    ['Caixa e aplicações', (a.caixa || 0) + (a.aplicacoesCurto || 0), 'var(--alta)'],
    ['Contas a receber', a.contasReceber, 'var(--brand-vivo)'],
    ['Estoques', a.estoques, 'var(--navy-400)'],
    ['Outros circulantes', outrosCirc, 'var(--navy-500)'],
    ['Imobilizado', a.imobilizado, 'var(--navy-600)'],
    ['Intangível', a.intangivel, 'var(--navy-700)'],
    ['Outros não circulantes', outrosNc, 'var(--navy-750)'],
  ];
  const pc = a.passivoCirculante;
  const pnc = a.passivoNaoCirculante;
  const passivo = [
    ['Fornecedores', a.fornecedores, 'var(--ouro)'],
    ['Dívida de curto prazo', a.dividaCurto, 'var(--baixa)'],
    ['Outros circulantes', fin(pc) ? pc - (a.fornecedores || 0) - (a.dividaCurto || 0) : null, 'var(--navy-500)'],
    ['Dívida de longo prazo', a.dividaLongo, 'var(--baixa)'],
    ['Outros não circulantes', fin(pnc) ? pnc - (a.dividaLongo || 0) : null, 'var(--navy-600)'],
    ['Patrimônio líquido', a.patrimonioLiquido, 'var(--alta)'],
  ];
  const total = a.ativoTotal;
  if (!fin(total) || total <= 0) return '';
  const L = 760;
  const H = 360;
  const coluna = (itens, x, titulo) => {
    let y = 30;
    const usar = itens.filter(([, v]) => fin(v) && v > 0);
    return `<text x="${x + 110}" y="18" text-anchor="middle" style="fill:var(--txt);font-size:13px;font-weight:700">${esc(titulo)}</text>` + usar.map(([rot, v, cor]) => {
      const h = (v / total) * (H - 40);
      const bloco = `<rect data-dica="${esc(`${rot}: ${F.rs(v)} · ${F.pct(v / total, 1)} do total`)}" x="${x}" y="${y.toFixed(1)}" width="220" height="${Math.max(1, h - 2).toFixed(1)}" rx="3" style="fill:${cor};opacity:0.85"/>
        ${h > 15 ? `<text x="${x + 10}" y="${(y + Math.min(h, 30) / 2 + 5).toFixed(1)}" style="fill:#fff;font-size:11px;font-weight:600">${esc(rot)} · ${esc(F.rs(v))} · ${esc(F.pct(v / total, 0))}</text>` : ''}`;
      y += h;
      return bloco;
    }).join('');
  };
  return `<svg class="ap-svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="Balanço">
    ${coluna(ativo, 60, `Ativo · ${F.rs(total)}`)}
    <text x="${L / 2}" y="${H / 2}" text-anchor="middle" style="fill:var(--txt-2);font-size:22px;font-weight:700">=</text>
    ${coluna(passivo, 480, `Passivo + PL · ${F.rs(total)}`)}
  </svg>`;
}

/** Os três blocos do caixa e o fluxo livre, mais lucro contra caixa no tempo. */
function barrasFluxo(d) {
  const a = d.a;
  const itens = [
    ['Caixa operacional', a.caixaOperacional],
    ['Capex', a.capex],
    ['Fluxo de caixa livre', fin(a.caixaOperacional) && fin(a.capex) ? a.caixaOperacional + a.capex : null],
    ['Investimento (total)', a.caixaInvestimento],
    ['Dividendos e JCP pagos', a.dividendosPagos],
    ['Financiamento (total)', a.caixaFinanciamento],
  ].filter(([, v]) => fin(v));
  if (!itens.length) return '';
  const L = 760;
  const H = itens.length * 34 + 10;
  const esq = 220;
  const meio = (L + esq) / 2;
  const max = Math.max(...itens.map(([, v]) => Math.abs(v)));
  const metade = (L - esq - 120) / 2;
  return `<svg class="ap-svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="Fluxo de caixa">
    <line x1="${meio}" x2="${meio}" y1="2" y2="${H - 2}" style="stroke:var(--linha-forte)"/>
    ${itens.map(([rot, v], i) => {
      const y = 6 + i * 34;
      const w = (Math.abs(v) / max) * metade;
      const xr = v >= 0 ? meio : meio - w;
      return `<text x="${esq - 10}" y="${y + 18}" text-anchor="end" style="fill:var(--txt-2);font-size:12px;font-weight:${rot.startsWith('Fluxo') ? 700 : 400}">${esc(rot)}</text>
        <rect data-dica="${esc(`${rot}: ${F.rs(v)}`)}" x="0" y="${y + 1}" width="${L}" height="30" style="fill:transparent"/>
        <rect x="${xr.toFixed(1)}" y="${y + 5}" width="${Math.max(1.5, w).toFixed(1)}" height="20" rx="3" pointer-events="none" style="fill:${v >= 0 ? 'var(--alta)' : 'var(--baixa)'};opacity:${rot.startsWith('Fluxo') ? 1 : 0.7}"/>
        <text x="${(v >= 0 ? meio + w + 8 : meio - w - 8).toFixed(1)}" y="${y + 19}" text-anchor="${v >= 0 ? 'start' : 'end'}" style="fill:var(--txt);font-size:11px;font-family:var(--mono)">${esc(F.rs(v))}</text>`;
    }).join('')}</svg>`;
}

/** Lucro contra caixa operacional, ano a ano: o teste do "lucro de papel". */
function lucroContraCaixa(anual) {
  const pts = anual.filter((a) => fin(a.lucroLiquido) && fin(a.caixaOperacional));
  if (pts.length < 2) return '';
  const L = 760;
  const H = 210;
  const base = 170;
  const vals = pts.flatMap((p) => [p.lucroLiquido, p.caixaOperacional]);
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  const y = (v) => 16 + ((max - v) / (max - min || 1)) * (base - 16);
  const passo = (L - 40) / pts.length;
  const barra = (v, x, w, cor) => {
    const ya = y(Math.max(v, 0));
    const yb = y(Math.min(v, 0));
    return `<rect x="${x.toFixed(1)}" y="${ya.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1, yb - ya).toFixed(1)}" rx="2" style="fill:${cor};pointer-events:none"/>`;
  };
  return `<svg class="ap-svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="Lucro e caixa operacional">
    <line x1="16" x2="${L - 16}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" style="stroke:var(--linha-forte)"/>
    ${pts.map((p, i) => {
      const x = 20 + i * passo + passo * 0.15;
      const w = passo * 0.32;
      const razao = p.lucroLiquido ? p.caixaOperacional / p.lucroLiquido : null;
      const dica = `${p.fim.slice(0, 4)} · Lucro líquido ${F.rs(p.lucroLiquido)} · Caixa operacional ${F.rs(p.caixaOperacional)}${fin(razao) ? ` · caixa de ${F.pct(razao, 0)} do lucro` : ''}`;
      return `<rect data-dica="${esc(dica)}" x="${(20 + i * passo).toFixed(1)}" y="0" width="${passo.toFixed(1)}" height="${H}" style="fill:transparent"/>`
        + barra(p.lucroLiquido, x, w, 'var(--brand-vivo)') + barra(p.caixaOperacional, x + w + 4, w, 'var(--alta)')
        + `<text x="${(x + w + 2).toFixed(1)}" y="${base + 22}" text-anchor="middle" style="fill:var(--txt-3);font-size:11px">${p.fim.slice(0, 4)}</text>`;
    }).join('')}
  </svg>
  <div class="ap-legenda"><span><i style="background:var(--brand-vivo)"></i>Lucro líquido</span><span><i style="background:var(--alta)"></i>Caixa operacional</span></div>`;
}

/** Os últimos trimestres e as duas janelas de 12 meses que eles formam. */
function trimestres(d) {
  const tri = (d.ficha.historico?.trimestral || []).filter((t) => fin(t.lucroControladores)).slice(-8);
  if (tri.length < 5) return '';
  const L = 760;
  const H = 230;
  const base = 150;
  const max = Math.max(0, ...tri.map((t) => t.lucroControladores));
  const min = Math.min(0, ...tri.map((t) => t.lucroControladores));
  const y = (v) => 20 + ((max - v) / (max - min || 1)) * (base - 20);
  const passo = (L - 40) / tri.length;
  const ultimo4 = tri.slice(-4).reduce((s, t) => s + t.lucroControladores, 0);
  const anterior4 = tri.slice(-5, -1).reduce((s, t) => s + t.lucroControladores, 0);
  const n = tri.length;
  const xDe = (i) => 20 + i * passo;
  const chave = (i0, i1, yy, texto, cor) => `<path d="M${xDe(i0) + 6},${yy - 8} V${yy} H${xDe(i1 + 1) - 6} V${yy - 8}" style="fill:none;stroke:${cor};stroke-width:1.5"/>
    <text x="${((xDe(i0) + xDe(i1 + 1)) / 2).toFixed(1)}" y="${yy + 14}" text-anchor="middle" style="fill:${cor};font-size:11px;font-weight:600">${esc(texto)}</text>`;
  const rotTri = (t) => { const m = Number(t.fim.slice(5, 7)); return `${Math.ceil(m / 3)}T${t.fim.slice(2, 4)}`; };
  return `<svg class="ap-svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="Lucro por trimestre">
    ${tri.map((t, i) => {
      const x = xDe(i) + passo * 0.2;
      const w = passo * 0.6;
      const ya = y(Math.max(t.lucroControladores, 0));
      const yb = y(Math.min(t.lucroControladores, 0));
      return `<rect data-dica="${esc(`${rotTri(t)}: lucro dos controladores ${F.rs(t.lucroControladores)}${i >= n - 4 ? ' (dentro dos últimos 12 meses)' : ''}`)}" x="${x.toFixed(1)}" y="${ya.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1, yb - ya).toFixed(1)}" rx="3" style="fill:var(--brand-vivo);opacity:${i >= n - 4 ? 1 : 0.4}"/>
        <text x="${(x + w / 2).toFixed(1)}" y="${(ya - 5).toFixed(1)}" text-anchor="middle" style="fill:var(--txt-2);font-size:10px;font-family:var(--mono)">${esc(F.rs(t.lucroControladores))}</text>
        <text x="${(x + w / 2).toFixed(1)}" y="${base + 16}" text-anchor="middle" style="fill:var(--txt-3);font-size:11px">${rotTri(t)}</text>`;
    }).join('')}
    ${chave(n - 5, n - 2, base + 40, `12 meses anteriores: ${F.rs(anterior4)}`, 'var(--txt-3)')}
    ${chave(n - 4, n - 1, base + 66, `últimos 12 meses: ${F.rs(ultimo4)}`, 'var(--brand-vivo)')}
  </svg>`;
}

// Rótulo que perto da borda direita passa a terminar no ponto, em vez de sair do desenho.
const rotuloEv = (x, y, texto, cor, L) => `<text x="${x.toFixed(1)}" y="${y}" text-anchor="${x > L - 170 ? 'end' : 'start'}" style="fill:${cor};font-size:11px">${esc(texto)}</text>`;

/** EV como soma: o que o comprador paga pelas ações, mais a dívida, menos o caixa. */
function barraEv(d) {
  const vm = d.vm;
  const div = d.dividaBruta;
  const caixa = d.caixaTotal;
  if (![vm, div, caixa].every(fin)) return '';
  const ev = vm + div - caixa;
  const L = 760;
  const H = 150;
  const max = Math.max(vm + div, ev);
  const k = (L - 60) / max;
  const x0 = 30;
  return `<svg class="ap-svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="Composição do EV">
    <rect data-dica="${esc(`Valor de mercado: ${F.rs(vm)}`)}" x="${x0}" y="20" width="${(vm * k).toFixed(1)}" height="30" rx="3" style="fill:var(--brand-vivo)"/>
    <rect data-dica="${esc(`Dívida bruta: ${F.rs(div)}`)}" x="${(x0 + vm * k).toFixed(1)}" y="20" width="${Math.max(1, div * k).toFixed(1)}" height="30" rx="3" style="fill:var(--baixa);opacity:0.8"/>
    <rect data-dica="${esc(`Caixa e aplicações: ${F.rs(caixa)}`)}" x="${(x0 + (vm + div - caixa) * k).toFixed(1)}" y="56" width="${Math.max(1, caixa * k).toFixed(1)}" height="12" rx="2" style="fill:var(--alta);opacity:0.9"/>
    <rect data-dica="${esc(`EV: ${F.rs(ev)}`)}" x="${x0}" y="96" width="${Math.max(1, ev * k).toFixed(1)}" height="30" rx="3" style="fill:var(--txt);opacity:0.85"/>
    <text x="${x0 + 8}" y="40" style="fill:#fff;font-size:12px;font-weight:600">Valor de mercado ${esc(F.rs(vm))}</text>
    ${rotuloEv(x0 + (vm + div - caixa) * k, 84, `− caixa ${F.rs(caixa)}`, 'var(--alta)', L)}
    ${rotuloEv(x0 + vm * k + 6, 15, `+ dívida ${F.rs(div)}`, 'var(--baixa)', L)}
    <text x="${x0 + 8}" y="116" style="fill:var(--superficie);font-size:12px;font-weight:700">EV ${esc(F.rs(ev))}</text>
  </svg>`;
}

/** A árvore DuPont, com os números da empresa. */
function arvoreDupont(d) {
  const a = d.a;
  const ll = a.lucroLiquido;
  const ml = fin(ll) && fin(a.receita) && a.receita ? ll / a.receita : null;
  const giro = fin(a.receita) && fin(a.ativoTotal) && a.ativoTotal ? a.receita / a.ativoTotal : null;
  const alav = fin(a.ativoTotal) && fin(a.patrimonioLiquido) && a.patrimonioLiquido > 0 ? a.ativoTotal / a.patrimonioLiquido : null;
  const roe = [ml, giro, alav].every(fin) ? ml * giro * alav : null;
  const caixa = (titulo, valor, conta) => `<div class="ap-dp-caixa"><span>${esc(titulo)}</span><b>${esc(valor)}</b><small>${esc(conta)}</small></div>`;
  return `<div class="ap-dupont">
    ${caixa('Margem líquida', F.pct(ml), `${F.rs(ll)} ÷ ${F.rs(a.receita)}`)}
    <i>×</i>
    ${caixa('Giro do ativo', F.x(giro), `${F.rs(a.receita)} ÷ ${F.rs(a.ativoTotal)}`)}
    <i>×</i>
    ${caixa('Alavancagem', F.x(alav), `${F.rs(a.ativoTotal)} ÷ ${F.rs(a.patrimonioLiquido)}`)}
    <i>=</i>
    ${caixa(`ROE ${d.ano}`, F.pct(roe), 'lucro líquido ÷ patrimônio total')}
  </div>
  <p class="ap-nota">Conta com o lucro líquido e o patrimônio TOTAIS, para fechar exato. O ROE do Prisma usa só a parte dos controladores (${esc(F.pct(d.ind.roe))} em 12 meses).</p>`;
}

/** Os três preços justos contra o preço de hoje. */
function precosJustos(d) {
  const v = d.ficha.valuation || {};
  const itens = [
    ['Graham', v.graham?.preco, v.graham ? `√(22,5 × ${F.preco(v.graham.lpa)} × ${F.preco(v.graham.vpa)})` : v.motivos?.graham],
    ['Bazin', v.bazin?.preco, v.bazin ? `${F.preco(v.bazin.dpaMedio)} de provento médio em ${v.bazin.anos} anos ÷ ${F.pct(v.bazin.taxa, 0)}` : v.motivos?.bazin],
    ['Gordon', v.gordon?.preco, v.gordon ? `${F.preco(v.gordon.d1)} ÷ (${F.pct(v.gordon.k, 0)} - ${F.pct(v.gordon.g, 1)})` : v.motivos?.gordon],
  ];
  const preco = d.preco;
  const max = Math.max(preco || 0, ...itens.map(([, p]) => (fin(p) ? p : 0))) * 1.1 || 1;
  const L = 760;
  const H = itens.length * 46 + 50;
  const esq = 110;
  const k = (L - esq - 150) / max;
  const xp = esq + (preco || 0) * k;
  return `<svg class="ap-svg" viewBox="0 0 ${L} ${H}" role="img" aria-label="Preço justo">
    ${itens.map(([nome, p, conta], i) => {
      const y = 10 + i * 46;
      return `<text x="${esq - 10}" y="${y + 20}" text-anchor="end" style="fill:var(--txt);font-size:13px;font-weight:600">${nome}</text>
        ${fin(p) ? `<rect data-dica="${esc(`${nome}: ${F.preco(p)} · ${fin(preco) && preco ? `${p >= preco ? 'acima' : 'abaixo'} do preço de hoje em ${F.pct(Math.abs(p / preco - 1), 0)}` : ''}`)}" x="${esq}" y="${y + 6}" width="${(p * k).toFixed(1)}" height="20" rx="3" style="fill:${p >= preco ? 'var(--alta)' : 'var(--baixa)'};opacity:0.75"/>
        <text x="${(esq + p * k + 8).toFixed(1)}" y="${y + 21}" style="fill:var(--txt);font-size:12px;font-family:var(--mono)">${esc(F.preco(p))}</text>` : `<text x="${esq}" y="${y + 21}" style="fill:var(--txt-3);font-size:12px">sem cálculo</text>`}
        <text x="${esq}" y="${y + 40}" style="fill:var(--txt-3);font-size:10.5px">${esc(conta || '')}</text>`;
    }).join('')}
    ${fin(preco) ? `<line x1="${xp.toFixed(1)}" x2="${xp.toFixed(1)}" y1="4" y2="${H - 18}" style="stroke:var(--txt);stroke-width:2;stroke-dasharray:4 3"/>
      <text x="${xp.toFixed(1)}" y="${H - 4}" text-anchor="middle" style="fill:var(--txt);font-size:12px;font-weight:700">preço hoje ${esc(F.preco(preco))}</text>` : ''}
  </svg>
  ${(v.avisos || []).map((a) => `<p class="ap-nota">${esc(a)}</p>`).join('')}`;
}

// ---------------------------------------------------------------- pedaços

const paragrafos = (lista) => (lista || []).map((p) => `<p>${esc(p)}</p>`).join('');

function formulaHtml(f) {
  if (!f) return '';
  if (typeof f === 'string') return `<div class="ap-formula"><span class="ap-f-termo">${esc(f)}</span></div>`;
  return `<div class="ap-formula">
    <span class="ap-f-res">${esc(f.resultado)}</span><span class="ap-f-op">=</span>
    ${f.termos.map((t) => (OPERADORES.has(t) ? `<span class="ap-f-op">${esc(t)}</span>` : `<span class="ap-f-termo">${esc(t)}</span>`)).join('')}
  </div>`;
}

function passosHtml(passos) {
  return `<table class="ap-passos"><tbody>${passos.map((p) => `<tr class="${p.destaque ? 'destaque' : ''}${p.oficial ? ' oficial' : ''}">
    <td>${esc(p.rot)}${p.nota ? `<small>${esc(p.nota)}</small>` : ''}</td><td>${esc(p.val ?? '–')}</td></tr>`).join('')}</tbody></table>`;
}

function secao(titulo, corpo, classe = '') {
  if (!corpo) return '';
  return `<section class="ap-secao ${classe}"><h3>${esc(titulo)}</h3>${corpo}</section>`;
}

function seletorDeExemplo(d, ticker) {
  return `<div class="ap-exemplo">
    <div class="ap-ex-txt"><span class="rotulo">Exemplos com os números de</span>
      <b>${esc(d?.nome || ticker)}</b> <a href="${linkEmpresa(ticker)}" class="ap-ex-link">${esc(ticker)}</a>
      ${d?.a ? `<small>exercício de ${esc(d.ano)} (DFP da CVM) e indicadores de 12 meses do Prisma</small>` : ''}
    </div>
    <div class="ap-ex-chips">${EXEMPLOS.map((e) => `<button type="button" class="ap-chip${e.ticker === ticker ? ' ativo' : ''}" data-exemplo="${e.ticker}" title="${esc(e.porque)}">${esc(e.nome)}</button>`).join('')}
      <span data-busca class="ap-ex-busca"></span></div>
  </div>`;
}

function indiceHtml(atual) {
  return `<nav class="ap-indice" aria-label="Tópicos">
    <a class="ap-ind-inicio${!atual ? ' ativo' : ''}" href="#/aprender">Comece aqui</a>
    ${MODULOS.map((m) => `<div class="ap-ind-modulo"><span>${esc(m.titulo)}</span>
      ${TOPICOS_DO_MODULO(m.id).map((t) => `<a href="#/aprender/${t.id}" class="${t.id === atual ? 'ativo' : ''}">${esc(t.nome)}</a>`).join('')}</div>`).join('')}
  </nav>`;
}

function inicioHtml() {
  return `<div class="ap-topico">
    <span class="rotulo">Aprender</span>
    <h2>Indicadores fundamentalistas, do zero à análise</h2>
    <p class="ap-lead">Cada tópico explica o que o indicador mede, como se calcula, como se lê e onde ele engana. A conta é feita na frente de você com os números oficiais de uma empresa de verdade, e você pode trocar a empresa no alto da página.</p>
    <div class="ap-como">
      <div><b>1. Comece pelos demonstrativos.</b> Todo indicador é uma divisão entre duas linhas da DRE, do balanço ou do fluxo de caixa. Saber de onde vem cada número evita metade dos erros.</div>
      <div><b>2. Siga a ordem dos módulos.</b> É a ordem em que um analista lê uma empresa: quanto sobra da venda, quanto o capital rende, quanto ela deve, quanto custa e quanto devolve.</div>
      <div><b>3. Troque a empresa.</b> O mesmo indicador numa indústria, num banco e numa elétrica conta histórias diferentes. Os exemplos sugeridos foram escolhidos para isso.</div>
    </div>
    <div class="ap-modulos">${MODULOS.map((m) => `<div class="ap-mod">
      <h3>${esc(m.titulo)}</h3><p>${esc(m.resumo)}</p>
      <ul>${TOPICOS_DO_MODULO(m.id).map((t) => `<li><a href="#/aprender/${t.id}">${esc(t.nome)}</a></li>`).join('')}</ul></div>`).join('')}</div>
    <p class="ap-nota">Faixas de leitura são referência geral, não recomendação: o setor muda o que é alto ou baixo. Para comparar uma empresa com as do mesmo grupo, use a página da empresa e o Comparador.</p>
  </div>`;
}

function topicoHtml(t, d) {
  const i = TOPICOS.indexOf(t);
  const ant = TOPICOS[i - 1];
  const prox = TOPICOS[i + 1];
  const temDados = !!d?.a;
  const naoSeAplica = d?.financeira && t.financeira;
  const atual = d ? valorAtual(d, t) : null;
  const mediana = t.chave ? d?.medianas?.[t.chave] : null;

  let pratica = '';
  if (!temDados) pratica = '<p class="ap-nota">Sem demonstrações desta empresa na base. Escolha outro exemplo no alto da página.</p>';
  else if (naoSeAplica) pratica = `<div class="ap-aviso">${esc(t.financeira)} Escolha uma empresa não financeira, como a WEG, para ver a conta.</div>`;
  else {
    const desenho = {
      dre: () => (d.financeira ? '<div class="ap-aviso">Banco tem outra DRE: a receita é o resultado bruto da intermediação financeira (juros recebidos menos juros pagos), e não existe custo de produção, lucro bruto nem EBIT. Veja o tópico Bancos e seguradoras.</div>' : '') + cascataDre(d),
      balanco: () => barrasBalanco(d),
      fluxo: () => barrasFluxo(d) + `<h4>Lucro contra caixa, ano a ano</h4>${lucroContraCaixa(d.anual)}`,
      doze: () => trimestres(d),
      ev: () => barraEv(d),
      dupont: () => arvoreDupont(d),
      precojusto: () => precosJustos(d),
    }[t.tipo];
    pratica = (desenho ? desenho() : '') + (t.exemplo ? passosHtml(t.exemplo(d)) : '');
  }

  const leitura = t.regua && temDados && !naoSeAplica && fin(atual)
    ? `${regua(t.regua, atual, { formato: t.formato, mediana, rotuloMediana: d.nomeSetor ? `mediana de ${d.nomeSetor}` : 'mediana do grupo' })}<p class="ap-nota">Referência geral; o setor muda o que é alto ou baixo.</p>`
    : '';
  const hist = t.historico && temDados && !naoSeAplica ? historico(d.anual, t.historico, t.formatoHistorico || t.formato) : '';

  return `<article class="ap-topico">
    <span class="rotulo">${esc(MODULOS.find((m) => m.id === t.modulo)?.titulo || '')}</span>
    <h2>${esc(t.nome)}</h2>
    <p class="ap-lead">${esc(t.resumo)}</p>
    ${secao('O que é', paragrafos(t.oQueE))}
    ${secao('Como se calcula', formulaHtml(t.formula))}
    ${secao(`Na prática: ${d?.nome || ''}`, pratica, 'ap-pratica')}
    ${secao('Como ler', paragrafos(t.comoLer) + leitura)}
    ${secao(`No tempo: ${d?.nome || ''}${t.rotuloHistorico ? ` · ${t.rotuloHistorico}` : ''}`, hist)}
    ${secao('Onde engana', t.armadilhas?.length ? `<ul class="ap-lista">${t.armadilhas.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : '')}
    ${secao('Setor', t.setor ? `<p>${esc(t.setor)}</p>` : '')}
    ${secao('Bancos e seguradoras', t.financeira && !naoSeAplica ? `<p>${esc(t.financeira)}</p>` : '')}
    ${secao('Para fixar', t.perguntas?.length ? t.perguntas.map((q) => `<details class="ap-q"><summary>${esc(q.p)}</summary><p>${esc(q.r)}</p></details>`).join('') : '')}
    ${t.relacionados?.length ? `<div class="ap-rel"><span class="rotulo">Veja também</span>${t.relacionados.filter((r) => TOPICO[r]).map((r) => `<a class="ap-chip" href="#/aprender/${r}">${esc(TOPICO[r].nome)}</a>`).join('')}</div>` : ''}
    <div class="ap-navega">
      ${ant ? `<a href="#/aprender/${ant.id}">← ${esc(ant.nome)}</a>` : '<span></span>'}
      ${prox ? `<a href="#/aprender/${prox.id}">${esc(prox.nome)} →</a>` : '<span></span>'}
    </div>
  </article>`;
}

// ---------------------------------------------------------------- dica

/*
 * Valor ao passar o mouse ou tocar: toda marca de gráfico com `data-dica` vira
 * alvo. Uma caixa só, presa à janela (o #tela rola e a seção do celular rola de
 * lado, então posição relativa ao SVG sairia no lugar errado). No toque ela fica
 * até tocar fora, porque não existe "tirar o mouse".
 */
function ligarDicas(raiz) {
  const caixa = document.createElement('div');
  caixa.className = 'ap-dica';
  caixa.hidden = true;
  document.body.appendChild(caixa);
  const mostrar = (ev, alvo) => {
    caixa.textContent = alvo.dataset.dica;
    caixa.hidden = false;
    const r = caixa.getBoundingClientRect();
    let x = ev.clientX + 14;
    let y = ev.clientY - r.height - 12;
    if (x + r.width > window.innerWidth - 8) x = ev.clientX - r.width - 14;
    if (y < 8) y = ev.clientY + 18;
    caixa.style.left = `${Math.max(8, x)}px`;
    caixa.style.top = `${y}px`;
  };
  const mover = (ev) => {
    const alvo = ev.target.closest?.('[data-dica]');
    if (alvo && raiz.contains(alvo)) mostrar(ev, alvo);
    else if (ev.pointerType === 'mouse') caixa.hidden = true;
  };
  const tocar = (ev) => {
    const alvo = ev.target.closest?.('[data-dica]');
    if (alvo && raiz.contains(alvo)) mostrar(ev, alvo); else caixa.hidden = true;
  };
  const esconder = () => { caixa.hidden = true; };
  raiz.addEventListener('pointermove', mover);
  raiz.addEventListener('pointerleave', esconder);
  document.addEventListener('pointerdown', tocar);
  document.getElementById('tela')?.addEventListener('scroll', esconder, { passive: true });
  return () => {
    raiz.removeEventListener('pointermove', mover);
    raiz.removeEventListener('pointerleave', esconder);
    document.removeEventListener('pointerdown', tocar);
    document.getElementById('tela')?.removeEventListener('scroll', esconder);
    caixa.remove();
  };
}

// ---------------------------------------------------------------- tela

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Aprender</h1><span class="rotulo">indicadores fundamentalistas, com a conta feita numa empresa</span>',

  async montar(raiz, _ctx, estado) {
    const slug = String(estado?.alvo || '').trim();
    const topico = TOPICO[slug] || null;
    let ticker = lerPreferencia(PREF, 'WEGE3') || 'WEGE3';
    let busca = null;
    let vivo = true;

    const desenhar = async () => {
      raiz.innerHTML = `<div class="ap">${indiceHtml(topico?.id)}<div class="ap-miolo"><div data-ex></div><div data-corpo><div class="cartao esqueleto" style="height:320px"></div></div></div></div>`;
      let d = null;
      try { d = contexto(await pegarAtivo({ ticker })); } catch { d = null; }
      if (!vivo) return;
      raiz.querySelector('[data-ex]').innerHTML = seletorDeExemplo(d, ticker);
      raiz.querySelector('[data-corpo]').innerHTML = topico ? topicoHtml(topico, d) : inicioHtml();
      busca?.destruir?.();
      busca = campoDeBusca({
        placeholder: 'Outra empresa',
        onEscolher: (item) => { trocar(item.t); },
      });
      raiz.querySelector('[data-busca]')?.appendChild(busca.el);
    };

    const trocar = (t) => {
      if (!t || t === ticker) return;
      ticker = String(t).toUpperCase();
      gravarPreferencia(PREF, ticker);
      desenhar();
    };

    const aoClicar = (ev) => {
      const chip = ev.target.closest('[data-exemplo]');
      if (chip) trocar(chip.dataset.exemplo);
    };
    raiz.addEventListener('click', aoClicar);
    const soltarDica = ligarDicas(raiz);
    await desenhar();
    // Trocar de tópico remonta a tela, mas quem rola é o #tela, que fica onde estava.
    document.getElementById('tela')?.scrollTo?.({ top: 0 });

    return () => { vivo = false; raiz.removeEventListener('click', aoClicar); soltarDica(); busca?.destruir?.(); };
  },
};
