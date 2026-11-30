// Brazil Wealth · Painel macro (#/bw): os números da Carta Macro, da fonte oficial,
// com a data a que cada um se refere e de onde veio.
//
// Os dados chegam prontos de /api/data?acao=bw-macro (scripts/bw-macro.mjs, toda
// noite). A tela não calcula indicador nenhum além de diferença entre duas datas.

import * as fmt from '../fmt.js';
import { esc, estadoVazio } from '../ui.js';
import { cabecalho } from '../auth.js';
import { contasDaCasa, TETO_DA_META } from '../bw-contas.js';

const fin = Number.isFinite;
const p2 = (v, c = 2) => (fin(v) ? `${fmt.numero(v, c)}%` : '–');
// Diferença entre duas taxas em pontos percentuais, escrita em pontos-base (0,03 pp = 3 bps).
const bps = (pp) => (fin(pp) ? `${pp > 0 ? '+' : ''}${fmt.numero(pp * 100, 0)} bps` : '–');
const dt = (iso) => (iso ? fmt.data(iso) : '–');
const mesAno = (iso) => (iso ? fmt.mesAno(iso) : '–');
const sinal = (v) => (fin(v) ? (v > 0 ? 'alta' : v < 0 ? 'baixa' : '') : '');

function cartao(rotulo, valor, nota, fonte) {
  return `<div class="bw-cartao" ${fonte ? `title="${esc(fonte)}"` : ''}>
    <span class="bw-rot">${esc(rotulo)}</span><b>${valor}</b>${nota ? `<small>${nota}</small>` : ''}
  </div>`;
}

const secao = (titulo, sub, corpo, fonte = '') => `<section class="cartao bw-secao">
  <div class="cartao-cabeca"><div><h3>${esc(titulo)}</h3>${sub ? `<span class="rotulo">${esc(sub)}</span>` : ''}</div></div>
  <div class="cartao-corpo">${corpo}${fonte ? `<p class="bw-fonte">Fonte: ${esc(fonte)}</p>` : ''}</div></section>`;

// ------------------------------------------------------------- destaques

function destaques(m) {
  const sel = m.juros?.selic;
  const vs = m.juros?.curvaAtual?.vertices || [];
  const v = (a) => vs.find((x) => Math.abs(x.anos - a) < 1e-9);
  const ptax = m.cambio?.ptax;
  const ptaxMes = m.cambio?.mes?.fimMesAnterior;
  const ib = m.bolsa;
  const ibMes = ib?.mesAnterior;
  return `<div class="bw-destaques">
    ${cartao('Selic', p2(sel?.valor), sel?.desde ? `meta em vigor desde ${dt(sel.desde)}` : 'meta', sel?.fonte)}
    ${cartao('Juro pré · 1 ano', p2(v(1)?.pre), `ETTJ ANBIMA · ${dt(m.juros?.curvaAtual?.data)}`, m.juros?.fonteCurva)}
    ${cartao('Juro real · 5 anos', p2(v(5)?.ipca), `IPCA+ · ETTJ ANBIMA`, m.juros?.fonteCurva)}
    ${cartao('Dólar à vista', fin(m.cambio?.spot?.valor) ? `R$ ${fmt.numero(m.cambio.spot.valor, 4)}` : '–', `${dt(m.cambio?.spot?.data)} · Fed H.10, meio-dia em NY`, m.cambio?.spot?.fonte)}
    ${cartao('Dólar (PTAX)', fin(ptax?.valor) ? `R$ ${fmt.numero(ptax.valor, 4)}` : '–', `${dt(ptax?.data)}${ptaxMes ? ` · <span class="${sinal(ptax.valor - ptaxMes.valor)}">${fmt.pct(ptax.valor / ptaxMes.valor - 1, 2)}</span> no mês` : ''}`, ptax?.fonte)}
    ${cartao('Ibovespa', fin(ib?.ibovespa?.valor) ? fmt.numero(ib.ibovespa.valor, 0) : '–', `${dt(ib?.ibovespa?.data)}${ib?.semana ? ` · <span class="${sinal(ib.semana.variacao)}">${fmt.pct(ib.semana.variacao, 2)}</span> na semana` : ''}${ibMes ? ` · <span class="${sinal(ib.ibovespa.valor / ibMes.valor - 1)}">${fmt.pct(ib.ibovespa.valor / ibMes.valor - 1, 2)}</span> no mês` : ''}`, ib?.ibovespa?.fonte)}
    ${m.fii?.ifix ? cartao('IFIX', fmt.numero(m.fii.ifix.valor, 2), `${dt(m.fii.ifix.data)}${m.fii.semana ? ` · <span class="${sinal(m.fii.semana.variacao)}">${fmt.pct(m.fii.semana.variacao, 2)}</span> na semana` : ''}`, m.fii.ifix.fonte) : ''}
    ${cartao('IPCA 12 meses', p2(m.inflacao?.ipca12?.valor), `${mesAno(m.inflacao?.ipca12?.data)} · ${p2(m.inflacao?.ipcaMes?.valor)} no mês`, m.inflacao?.ipca12?.fonte)}
  </div>`;
}

// ------------------------------------------------------------- Focus

const NOMES_FOCUS = { 'PIB Total': 'PIB', 'Dívida líquida do setor público': 'Dívida líquida (% PIB)', 'Dívida bruta do governo geral': 'Dívida bruta (% PIB)', 'Resultado primário': 'Primário (% PIB)', Câmbio: 'Câmbio (R$/US$)' };

export function focus(f) {
  if (!f?.tabela?.length) return '';
  const fmtV = (ind, v) => (!fin(v) ? '<span class="mudo-2">n.d.</span>' : ind === 'Câmbio' ? `R$ ${fmt.numero(v, 2)}` : p2(v));
  const linhas = f.tabela.filter((l) => [l.sem4, l.sem1, l.hoje, l.cincoDias].some(fin)).map((l) => {
    // Diferença dos números COMO EXIBIDOS (2 casas): é a conta que o leitor faz olhando a tabela.
    const r2 = (v) => Math.round(v * 100) / 100;
    const d = fin(l.hoje) && fin(l.sem1) ? r2(r2(l.hoje) - r2(l.sem1)) : null;
    const dTxt = !fin(d) ? '–' : l.indicador === 'Câmbio' ? `${d > 0 ? '+' : ''}${fmt.numero(d, 2)}` : bps(d);
    return `<tr><td class="txt">${esc(NOMES_FOCUS[l.indicador] || l.indicador)} ${esc(l.ano)}</td>
      <td>${fmtV(l.indicador, l.sem4)}</td><td>${fmtV(l.indicador, l.sem1)}</td><td><b>${fmtV(l.indicador, l.hoje)}</b></td>
      <td>${fmtV(l.indicador, l.cincoDias)}</td><td class="${sinal(d)}">${dTxt}</td></tr>`;
  }).join('');
  return secao('Focus', `mediana · relatório de ${dt(f.datas.hoje)}`, `<div class="tabela-envolve"><table class="tabela sem-cartoes bw-focus">
    <thead><tr><th class="txt">Indicador</th><th>4 semanas<br><small>${dt(f.datas.sem4)}</small></th><th>1 semana<br><small>${dt(f.datas.sem1)}</small></th>
    <th>Relatório<br><small>${dt(f.datas.hoje)}</small></th><th>Últ. 5 dias úteis</th><th>Δ semana</th></tr></thead><tbody>${linhas}</tbody></table></div>`, `${f.fonte}. "Últ. 5 dias úteis" é a mediana só de quem respondeu nos últimos cinco dias úteis.`);
}

// ------------------------------------------------------------- curvas

// Todos os vértices levam ponto e dica; só estes levam número escrito, senão 3 a 7 anos se sobrepõem.
const VERTICES = [1, 2, 3, 4, 5, 6, 7, 10, 15, 20, 30];
const ROTULADOS = new Set([1, 2, 3, 5, 7, 10, 15, 20, 30]);

function curva(titulo, campo, atual, antes, { faixas = [] } = {}) {
  const pts = (c) => (c?.vertices || []).filter((x) => fin(x[campo]) && x.anos <= 30.0001);
  const a = pts(atual);
  const b = pts(antes);
  if (a.length < 2) return '';
  const L = 760;
  const H = 260;
  const esq = 46;
  const dir = L - 16;
  const topo = 18;
  const base = H - 34;
  const todos = [...a, ...b].map((x) => x[campo]).concat(faixas.map((f) => f.valor));
  const min = Math.floor(Math.min(...todos) * 2) / 2 - 0.25;
  const max = Math.ceil(Math.max(...todos) * 2) / 2 + 0.25;
  // Eixo dos prazos em raiz quadrada: dá espaço aos vértices curtos, onde a curva mais muda.
  const X = (anos) => esq + (Math.log(anos) / Math.log(30)) * (dir - esq);
  const Y = (v) => topo + ((max - v) / (max - min)) * (base - topo);
  const linha = (lista, cor, tracejada) => `<path d="${lista.map((x, i) => `${i ? 'L' : 'M'}${X(x.anos).toFixed(1)},${Y(x[campo]).toFixed(1)}`).join(' ')}" style="fill:none;stroke:${cor};stroke-width:${tracejada ? 1.6 : 2.4};${tracejada ? 'stroke-dasharray:5 4;' : ''}"/>`;
  const marcas = VERTICES.map((ano) => {
    const p = a.find((x) => Math.abs(x.anos - ano) < 1e-9);
    if (!p) return '';
    return `<circle cx="${X(ano).toFixed(1)}" cy="${Y(p[campo]).toFixed(1)}" r="3.5" style="fill:var(--brand-vivo)"><title>${ano} ${ano === 1 ? 'ano' : 'anos'}: ${fmt.numero(p[campo], 2)}%${b.find((x) => Math.abs(x.anos - ano) < 1e-9) ? ` (antes ${fmt.numero(b.find((x) => Math.abs(x.anos - ano) < 1e-9)[campo], 2)}%)` : ''}</title></circle>
      ${ROTULADOS.has(ano) ? `<text x="${X(ano).toFixed(1)}" y="${(Y(p[campo]) - 9).toFixed(1)}" text-anchor="middle" style="fill:var(--txt);font-size:11px;font-family:var(--mono)">${fmt.numero(p[campo], 2)}</text>` : ''}
      <text x="${X(ano).toFixed(1)}" y="${base + 18}" text-anchor="middle" style="fill:var(--txt-3);font-size:11px">${ano}a</text>`;
  }).join('');
  const grade = [];
  for (let v = Math.ceil(min * 2) / 2; v <= max; v += 0.5) grade.push(`<line x1="${esq}" x2="${dir}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" style="stroke:var(--linha)"/><text x="${esq - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" style="fill:var(--txt-3);font-size:10px;font-family:var(--mono)">${fmt.numero(v, 1)}%</text>`);
  const fx = faixas.map((f) => `<line x1="${esq}" x2="${dir}" y1="${Y(f.valor).toFixed(1)}" y2="${Y(f.valor).toFixed(1)}" style="stroke:${f.cor};stroke-dasharray:3 3"/><text x="${dir}" y="${(Y(f.valor) - 4).toFixed(1)}" text-anchor="end" style="fill:${f.cor};font-size:10.5px">${esc(f.rotulo)}</text>`).join('');
  return `<div class="bw-curva"><h4>${esc(titulo)}</h4>
    <svg viewBox="0 0 ${L} ${H}" class="bw-svg" role="img" aria-label="${esc(titulo)}">${grade.join('')}${fx}${b.length ? linha(b, 'var(--txt-3)', true) : ''}${linha(a, 'var(--brand-vivo)', false)}${marcas}</svg>
    <div class="bw-legenda"><span><i style="background:var(--brand-vivo)"></i>${dt(atual?.data)}</span>${b.length ? `<span><i class="tracejado"></i>${dt(antes?.data)}</span>` : ''}</div></div>`;
}

export function diFuturo(di) {
  if (!di?.contratos) return '';
  const antes = di.serie?.length > 1 ? di.serie.at(-2) : null;
  const linhas = Object.entries(di.contratos).map(([c, v]) => {
    const a = antes?.contratos?.[c];
    return `<tr><td class="txt">jan/${c.slice(-2)}</td><td>${p2(a)}</td><td><b>${p2(v)}</b></td><td class="${sinal(fin(a) ? v - a : null)}">${fin(a) ? bps(v - a) : '–'}</td></tr>`;
  }).join('');
  return secao('DI futuro', `último negócio de ${dt(di.data)}${antes ? ` contra ${dt(antes.data)}` : ''}`, `<div class="tabela-envolve"><table class="tabela sem-cartoes"><thead><tr><th class="txt">Vencimento</th><th>${antes ? dt(antes.data) : 'Anterior'}</th><th>${dt(di.data)}</th><th>Variação</th></tr></thead><tbody>${linhas}</tbody></table></div>`, di.fonte);
}

export function curvas(m) {
  const at = m.juros?.curvaAtual;
  const an = m.juros?.curvaMesAntes;
  if (!at) return '';
  const aviso = an ? '' : '<p class="bw-aviso">Sem a curva do fim do mês anterior: a ANBIMA só deixa baixar os últimos seis dias úteis, e o arquivo diário do Prisma começa em 26/10/2026. A comparação mensal aparece a partir do fechamento de novembro.</p>';
  return secao('Curvas de juros', `ETTJ ANBIMA · curva zero de ${dt(at.data)}`, `${aviso}<div class="bw-curvas">
    ${curva('Curva pré', 'pre', at, an, { faixas: fin(m.juros?.selic?.valor) ? [{ valor: m.juros.selic.valor, rotulo: `Selic ${fmt.numero(m.juros.selic.valor, 2)}%`, cor: 'var(--txt-3)' }] : [] })}
    ${curva('Curva de juro real (IPCA+)', 'ipca', at, an, { faixas: [{ valor: 8, rotulo: 'Limiar de alerta 8%', cor: 'var(--ouro)' }] })}
    ${curva('Inflação implícita por vértice', 'implicita', at, an, { faixas: [{ valor: 4.5, rotulo: 'Teto 4,50%', cor: 'var(--baixa)' }, { valor: 3, rotulo: 'Meta 3,00%', cor: 'var(--alta)' }] })}
  </div>`, `${m.juros.fonteCurva}. Vértices em anos de 252 dias úteis; a ANBIMA publica a curva pré e a implícita até 10 anos.`);
}

// ------------------------------------------------------------- Tesouro Direto

export function tesouro(td) {
  if (!td?.titulos?.length) return '';
  const antes = new Map((td.titulosSemanaAntes || []).map((t) => [`${t.titulo}|${t.vencimento}`, t]));
  const ordem = (t) => (t.titulo.includes('Selic') ? 0 : t.titulo.includes('Prefixado') ? 1 : t.titulo.includes('IPCA') ? 2 : 3);
  const linhas = [...td.titulos].filter((t) => !/Renda\+|Educa\+/i.test(t.titulo)).sort((a, b) => ordem(a) - ordem(b) || a.vencimento.localeCompare(b.vencimento)).map((t) => {
    const ant = antes.get(`${t.titulo}|${t.vencimento}`);
    const d = fin(t.taxaCompra) && fin(ant?.taxaCompra) ? t.taxaCompra - ant.taxaCompra : null;
    const ehIpca = t.titulo.includes('IPCA');
    const ehSelic = t.titulo.includes('Selic');
    // No Tesouro Selic a taxa é o ágio sobre a Selic, não a taxa do título.
    const taxa = (v) => (fin(v) ? `${ehIpca ? 'IPCA + ' : ehSelic ? 'Selic + ' : ''}${fmt.numero(v, 2)}%` : '–');
    return `<tr><td class="txt">${esc(t.titulo.replace('Tesouro ', ''))} ${t.vencimento.slice(0, 4)}</td><td>${dt(t.vencimento)}</td>
      <td>${taxa(ant?.taxaCompra)}</td><td><b>${taxa(t.taxaCompra)}</b></td><td class="${sinal(d)}">${bps(d)}</td><td>${fin(t.puCompra) ? fmt.moeda(t.puCompra) : '–'}</td></tr>`;
  }).join('');
  return secao('Tesouro Direto', `taxas de compra de ${dt(td.data)} contra ${dt(td.semanaAntes)}`, `<div class="tabela-envolve"><table class="tabela sem-cartoes">
    <thead><tr><th class="txt">Título</th><th>Vencimento</th><th>${dt(td.semanaAntes)}</th><th>${dt(td.data)}</th><th>Variação</th><th>Preço</th></tr></thead><tbody>${linhas}</tbody></table></div>`, td.fonte);
}

// ------------------------------------------------------------- Brasil e exterior

function brasil(m) {
  const i15 = m.inflacao?.ipca15;
  const pib = m.atividade?.pib;
  const db = m.fiscal?.dividaBruta;
  const pr = m.fiscal?.primario12m;
  return secao('Inflação, PIB e dívida', '', `<div class="bw-destaques">
    ${cartao('IPCA', p2(m.inflacao?.ipcaMes?.valor), `${mesAno(m.inflacao?.ipcaMes?.data)} · ${p2(m.inflacao?.ipca12?.valor)} em 12 meses`, m.inflacao?.ipcaMes?.fonte)}
    ${cartao('IPCA-15', p2(i15?.mes), `${esc(i15?.periodo || '–')} · ${p2(i15?.doze)} em 12 meses`, i15?.fonte)}
    ${cartao('PIB', p2(pib?.contraTrimestreAnterior, 1), `${esc(pib?.periodo || '–')} contra o trimestre anterior · ${p2(pib?.contraAnoAnterior, 1)} contra um ano antes`, pib?.fonte)}
    ${cartao('Dívida bruta', p2(db?.valor, 1), `do PIB · ${mesAno(db?.data)}`, db?.fonte)}
    ${cartao('Resultado primário', p2(pr?.valor), `do PIB em 12 meses · ${mesAno(pr?.data)}`, pr?.fonte)}
  </div>`);
}

function exterior(m) {
  const i = m.internacional || {};
  const c = i.treasuries?.curva;
  const ff = i.fedFunds;
  return secao('Internacional', '', `<div class="bw-destaques">
    ${cartao('Fed Funds', ff ? `${fmt.numero(ff.alvoDe, 2)}-${fmt.numero(ff.alvoAte, 2)}%` : '–', ff ? `faixa-alvo · efetiva ${p2(ff.efetiva)} em ${dt(ff.data)}` : '', ff?.fonte)}
    ${cartao('Treasury 2 anos', p2(c?.['2 Yr']), dt(c?.data), i.treasuries?.fonte)}
    ${cartao('Treasury 10 anos', p2(c?.['10 Yr']), dt(c?.data), i.treasuries?.fonte)}
    ${cartao('PCE 12 meses', p2(i.pce12?.valor * 100, 1), `${mesAno(i.pce12?.data)} · núcleo ${p2(i.pceNucleo12?.valor * 100, 1)}`, i.pce12?.fonte)}
    ${cartao('S&P 500', fin(i.sp500?.valor) ? fmt.numero(i.sp500.valor, 0) : '–', dt(i.sp500?.data), i.sp500?.fonte)}
    ${cartao('CPI 12 meses', p2(i.cpi12?.valor * 100, 1), `${mesAno(i.cpi12?.data)} · núcleo ${p2(i.cpiNucleo12?.valor * 100, 1)}`, i.cpi12?.fonte)}
    ${cartao('PIB EUA', p2(i.pib?.valor, 1), `trimestre anualizado · ${mesAno(i.pib?.data)}`, i.pib?.fonte)}
    ${cartao('Payroll', fin(i.payroll?.valor) ? `${i.payroll.valor > 0 ? '+' : ''}${fmt.numero(i.payroll.valor, 0)} mil` : '–', `${mesAno(i.payroll?.data)} · desemprego ${p2(i.desemprego?.valor, 1)}`, i.payroll?.fonte)}
    ${cartao('Dot plot', i.dotPlot?.pontos?.length ? i.dotPlot.pontos.map((d) => `${d.data.slice(2, 4)}: ${fmt.numero(d.valor, 1)}`).join(' · ') : '–', 'mediana do Fed para o fim de cada ano', i.dotPlot?.fonte)}
    ${cartao('Treasury 30 anos', p2(i.ust30?.valor), `${dt(i.ust30?.data)} · 10 − 2: ${fin(i.spread10x2?.valor) ? `${fmt.numero(i.spread10x2.valor, 2)} pp` : '–'}`, i.ust30?.fonte)}
    ${cartao('Hipoteca 30 anos', p2(i.hipoteca30?.valor), dt(i.hipoteca30?.data), i.hipoteca30?.fonte)}
    ${cartao('VIX', fin(i.vix?.valor) ? fmt.numero(i.vix.valor, 2) : '–', dt(i.vix?.data), i.vix?.fonte)}
    ${cartao('Nasdaq', fin(i.nasdaq?.valor) ? fmt.numero(i.nasdaq.valor, 0) : '–', dt(i.nasdaq?.data), i.nasdaq?.fonte)}
    ${cartao('Ouro', fin(i.ouro?.valor) ? `US$ ${fmt.numero(i.ouro.valor, 0)}` : '–', `${dt(i.ouro?.data)} · COMEX`, i.ouro?.fonte)}
    ${cartao('Bitcoin', fin(i.bitcoin?.valor) ? `US$ ${fmt.numero(i.bitcoin.valor, 0)}` : '–', dt(i.bitcoin?.data), i.bitcoin?.fonte)}
    ${cartao('Brent futuro', fin(i.brent?.valor) ? `US$ ${fmt.numero(i.brent.valor, 2)}` : '–', `${dt(i.brent?.data)} · contrato ${esc(i.brent?.contrato || '–')}${i.brent?.mes ? ` · <span class="${sinal(i.brent.valor - i.brent.mes.valor)}">${fmt.pct(i.brent.valor / i.brent.mes.valor - 1, 1)}</span> no mês` : ''} · NYMEX, difere da ICE em centavos`, i.brent?.fonte)}
  </div>`);
}

// ------------------------------------------------------------- painel aprofundado (05/11/2026)

const pp = (v, c = 2) => (fin(v) ? `${v > 0 ? '+' : ''}${fmt.numero(v, c)} pp` : '–');
const contraAno = (o, c = 2, sufixo = '%') => (o?.anoAntes && fin(o.anoAntes.valor) ? ` · ${fmt.numero(o.anoAntes.valor, c)}${sufixo} um ano antes` : '');
const varMes = (o, c = 1) => (o?.mes && fin(o.mes.valor) && fin(o.valor) ? ` · <span class="${sinal(o.valor - o.mes.valor)}">${fmt.pct(o.valor / o.mes.valor - 1, c)}</span> no mês` : '');

function qualidadeDaInflacao(m) {
  const inf = m.inflacao || {};
  const n = inf.nucleos || {};
  const k = contasDaCasa(m);
  const mn = k.mediaNucleos;
  const e = inf.expectativa12m;
  if (!mn && !inf.servicos12 && !e) return '';
  return secao('Inflação: qualidade e expectativa', `12 meses acumulados mês a mês · teto da meta ${fmt.numero(TETO_DA_META, 2)}%`, `<div class="bw-destaques">
    ${cartao('Média dos núcleos', p2(mn?.valor), mn ? `${mesAno(mn.data)} · ${pp(mn.menosTeto)} do teto · MS ${p2(n.ms?.valor)}, MA ${p2(n.ma?.valor)}, EX0 ${p2(n.ex0?.valor)}, DP ${p2(n.dp?.valor)}` : '', 'BCB · SGS 4466, 11426, 11427 e 16122; média simples dos quatro')}
    ${cartao('Serviços', p2(inf.servicos12?.valor), `${mesAno(inf.servicos12?.data)} · ${p2(inf.servicos12?.mes)} no mês`, inf.servicos12?.fonte)}
    ${cartao('Itens livres', p2(inf.livres12?.valor), `${mesAno(inf.livres12?.data)} · monitorados ${p2(inf.monitorados12?.valor)}`, inf.livres12?.fonte)}
    ${cartao('Difusão', p2(inf.difusao?.valor, 1), `dos itens em alta · ${mesAno(inf.difusao?.data)}`, inf.difusao?.fonte)}
    ${cartao('IGP-M', p2(inf.igpm12?.valor), `${mesAno(inf.igpm12?.data)} · ${p2(inf.igpm12?.mes)} no mês`, inf.igpm12?.fonte)}
    ${cartao('IPCA esperado 12 meses', p2(e?.valor), e ? `Focus de ${dt(e.data)} · ${pp(k.expectativaMenosTeto?.valor)} do teto` : '', e?.fonte)}
  </div>`);
}

function juroReal(m) {
  const k = contasDaCasa(m);
  if (!k.selicRealExAnte && !k.jurorealExAnte) return '';
  const v10 = (m.juros?.curvaAtual?.vertices || []).find((x) => x.anos === 10);
  return secao('Juro real e prêmio da bolsa', 'contra a inflação esperada, não a passada', `<div class="bw-destaques">
    ${cartao('Selic real ex-ante', p2(k.selicRealExAnte?.valor), k.selicRealExAnte ? `Selic ${p2(k.selicRealExAnte.selic)} contra IPCA esperado de ${p2(k.selicRealExAnte.exp12)}` : '', 'Cálculo Prisma · (1 + Selic) / (1 + IPCA esperado em 12 meses, Focus) − 1')}
    ${cartao('Juro real ex-ante 1 ano', p2(k.jurorealExAnte?.valor), k.jurorealExAnte ? `pré de 1 ano ${p2(k.jurorealExAnte.pre1)} (ETTJ ${dt(k.jurorealExAnte.data)}) contra o mesmo IPCA esperado` : '', 'Cálculo Prisma · (1 + pré 1 ano ETTJ ANBIMA) / (1 + IPCA esperado em 12 meses, Focus) − 1')}
    ${cartao('Juro real 10 anos', p2(v10?.ipca), `IPCA+ · ETTJ ${dt(m.juros?.curvaAtual?.data)}`, m.juros?.fonteCurva)}
    ${cartao('Ibovespa P/L', fin(m.bolsa?.valuation?.pl) ? `${fmt.numero(m.bolsa.valuation.pl, 1)}x` : '–', m.bolsa?.valuation ? `lucro de 12 meses · ${p2(m.bolsa.valuation.lucroSobrePreco)} de lucro sobre preço · ${m.bolsa.valuation.papeis} papéis${m.bolsa.valuation.comPrejuizo?.length ? `, ${m.bolsa.valuation.comPrejuizo.length} com prejuízo` : ''}` : '', m.bolsa?.valuation?.fonte)}
    ${cartao('Prêmio da bolsa', pp(k.premioBolsa?.valor), k.premioBolsa ? 'lucro sobre preço do Ibovespa menos o juro real de 10 anos' : '', 'Cálculo Prisma · lucro sobre preço do Ibovespa menos a ETTJ IPCA+ de 10 anos')}
  </div>`);
}

function atividadeECredito(m) {
  const a = m.atividade || {};
  const c = a.credito || {};
  if (!a.ibcbr && !a.desocupacao && !c.inadimplenciaPF) return '';
  return secao('Atividade, emprego e crédito', '', `<div class="bw-destaques">
    ${cartao('IBC-Br', p2(a.ibcbr?.mes), a.ibcbr ? `${mesAno(a.ibcbr.data)} no mês, dessazonalizado · ${p2(a.ibcbr.doze)} contra um ano antes` : '', a.ibcbr?.fonte)}
    ${cartao('Desocupação', p2(a.desocupacao?.valor, 1), a.desocupacao ? `${esc(a.desocupacao.periodo)}${a.desocupacao.anoAntes ? ` · ${p2(a.desocupacao.anoAntes.valor, 1)} um ano antes` : ''}` : '', a.desocupacao?.fonte)}
    ${cartao('Inadimplência PF', p2(c.inadimplenciaPF?.valor), `${mesAno(c.inadimplenciaPF?.data)} · acima de 90 dias${contraAno(c.inadimplenciaPF)}`, c.inadimplenciaPF?.fonte)}
    ${cartao('Endividamento das famílias', p2(c.endividamento?.valor, 1), `da renda de 12 meses · ${mesAno(c.endividamento?.data)}${contraAno(c.endividamento, 1)}`, c.endividamento?.fonte)}
    ${cartao('Comprometimento de renda', p2(c.comprometimento?.valor, 1), `com o serviço da dívida · ${mesAno(c.comprometimento?.data)}${contraAno(c.comprometimento, 1)}`, c.comprometimento?.fonte)}
    ${cartao('Juro médio do crédito', p2(c.juroMedio?.valor, 1), `ao ano · ${mesAno(c.juroMedio?.data)} · spread ${fin(c.spread?.valor) ? `${fmt.numero(c.spread.valor, 1)} pp` : '–'}${contraAno(c.juroMedio, 1)}`, c.juroMedio?.fonte)}
    ${cartao('Crédito / PIB', p2(c.creditoPib?.valor, 1), mesAno(c.creditoPib?.data), c.creditoPib?.fonte)}
  </div>`);
}

function fiscalEExterno(m) {
  const f = m.fiscal || {};
  const x = m.externo || {};
  if (!f.dividaLiquida && !x.transacoes12m) return '';
  return secao('Fiscal e contas externas', '% do PIB em 12 meses, salvo indicação', `<div class="bw-destaques">
    ${cartao('Resultado nominal', p2(f.nominal12m?.valor), `${mesAno(f.nominal12m?.data)} · negativo é déficit · juros de ${p2(f.juros12m?.valor)}`, f.nominal12m?.fonte)}
    ${cartao('Dívida líquida', p2(f.dividaLiquida?.valor, 1), `do PIB · ${mesAno(f.dividaLiquida?.data)}${contraAno(f.dividaLiquida, 1)}`, f.dividaLiquida?.fonte)}
    ${cartao('Transações correntes', p2(x.transacoes12m?.valor), `${mesAno(x.transacoes12m?.data)}${contraAno(x.transacoes12m)}`, x.transacoes12m?.fonte)}
    ${cartao('Balança comercial', fin(x.balanca12m?.valor) ? `US$ ${fmt.numero(x.balanca12m.valor / 1000, 1)} bi` : '–', x.balanca12m ? `em 12 meses · ${mesAno(x.balanca12m.data)} · US$ ${fmt.numero(x.balanca12m.mes / 1000, 1)} bi no mês` : '', x.balanca12m?.fonte)}
    ${cartao('Reservas', fin(x.reservas?.valor) ? `US$ ${fmt.numero(x.reservas.valor / 1000, 1)} bi` : '–', dt(x.reservas?.data), x.reservas?.fonte)}
  </div>`);
}

function condicoesGlobais(m) {
  const i = m.internacional || {};
  if (!i.highYield && !i.juroReal10) return '';
  const bp = (o) => (fin(o?.valor) ? `${fmt.numero(o.valor * 100, 0)} bps` : '–');
  return secao('Condições financeiras globais', 'crédito, juro real e liquidez', `<div class="bw-destaques">
    ${cartao('High yield EUA', bp(i.highYield), `spread sobre o Treasury · ${dt(i.highYield?.data)} · grau de investimento ${bp(i.grauInvestimento)}`, i.highYield?.fonte)}
    ${cartao('Crédito emergente', bp(i.creditoEmergente), `corporativo, spread sobre o Treasury · ${dt(i.creditoEmergente?.data)}`, i.creditoEmergente?.fonte)}
    ${cartao('Juro real 10 anos EUA', p2(i.juroReal10?.valor), `TIPS · ${dt(i.juroReal10?.data)} · prêmio de prazo ${fin(i.premioPrazo10?.valor) ? `${fmt.numero(i.premioPrazo10.valor, 2)} pp` : '–'}`, i.juroReal10?.fonte)}
    ${cartao('Inflação implícita EUA', p2(i.implicita5?.valor), `5 anos · 10 anos ${p2(i.implicita10?.valor)} · ${dt(i.implicita5?.data)}`, i.implicita5?.fonte)}
    ${cartao('Condições financeiras', fin(i.nfci?.valor) ? fmt.numero(i.nfci.valor, 2) : '–', `NFCI do Chicago Fed · abaixo de zero, mais frouxas que a média · ${dt(i.nfci?.data)}`, i.nfci?.fonte)}
    ${cartao('Dólar global', fin(i.dolarGlobal?.valor) ? fmt.numero(i.dolarGlobal.valor, 1) : '–', `índice amplo do Fed · ${dt(i.dolarGlobal?.data)}${varMes(i.dolarGlobal)}`, i.dolarGlobal?.fonte)}
    ${cartao('Balanço do Fed', fin(i.balancoFed?.valor) ? `US$ ${fmt.numero(i.balancoFed.valor / 1e6, 2)} tri` : '–', `${dt(i.balancoFed?.data)}${i.balancoFed?.anoAntes ? ` · US$ ${fmt.numero(i.balancoFed.anoAntes.valor / 1e6, 2)} tri um ano antes` : ''}`, i.balancoFed?.fonte)}
    ${cartao('Mercado de trabalho EUA', fin(i.pedidosSeguro?.valor) ? `${fmt.numero(i.pedidosSeguro.valor / 1000, 0)} mil` : '–', `pedidos de seguro-desemprego na semana de ${dt(i.pedidosSeguro?.data)} · vagas abertas ${fin(i.vagas?.valor) ? `${fmt.numero(i.vagas.valor / 1000, 2)} mi` : '–'} (${mesAno(i.vagas?.data)})`, i.pedidosSeguro?.fonte)}
    ${cartao('Confiança do consumidor', fin(i.michigan?.valor) ? fmt.numero(i.michigan.valor, 1) : '–', `Universidade de Michigan · ${mesAno(i.michigan?.data)}`, i.michigan?.fonte)}
    ${cartao('Europa', p2(i.bce?.valor), `depósito do BCE · Bund 10 anos ${p2(i.bund10?.valor)} (média de ${mesAno(i.bund10?.data)})`, i.bce?.fonte)}
  </div>`);
}

function commodities(m) {
  const i = m.internacional || {};
  if (!i.minerio && !i.cobre && !i.soja) return '';
  return secao('Commodities', 'as que mexem em Vale, Petrobras, agro e no real', `<div class="bw-destaques">
    ${cartao('Minério de ferro', fin(i.minerio?.valor) ? `US$ ${fmt.numero(i.minerio.valor, 2)}` : '–', `por tonelada · 62% Fe CFR China · ${dt(i.minerio?.data)}${varMes(i.minerio)}${i.minerio?.anoAntes ? ` · <span class="${sinal(i.minerio.valor - i.minerio.anoAntes.valor)}">${fmt.pct(i.minerio.valor / i.minerio.anoAntes.valor - 1, 1)}</span> em 12 meses` : ''}`, i.minerio?.fonte)}
    ${cartao('Cobre', fin(i.cobre?.valor) ? `US$ ${fmt.numero(i.cobre.valor, 2)}` : '–', `por libra · COMEX · ${dt(i.cobre?.data)}${varMes(i.cobre)}`, i.cobre?.fonte)}
    ${cartao('Soja', fin(i.soja?.valor) ? `US$ ${fmt.numero(i.soja.valor / 100, 2)}` : '–', `por bushel · CBOT · ${dt(i.soja?.data)}${varMes(i.soja)}`, i.soja?.fonte)}
  </div>`);
}

// ------------------------------------------------------------- tela

export default {
  precisaCarteira: false,
  titulo: () => '<h1>Painel macro</h1><span class="rotulo">Brazil Wealth · os números da Carta Macro, da fonte oficial</span>',

  async montar(raiz) {
    raiz.innerHTML = '<div class="cartao esqueleto" style="height:320px"></div>';
    let m;
    try {
      const r = await fetch('/api/data?acao=bw-macro', { headers: await cabecalho() });
      m = await r.json();
      if (!r.ok) throw new Error(m?.erro || `HTTP ${r.status}`);
    } catch (e) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({ titulo: 'Painel macro indisponível', texto: esc(e.message) })}</div>`;
      return () => {};
    }
    const falhas = (m.falhas || []).filter((f) => !/mês anterior/.test(f.fonte));
    raiz.innerHTML = `<div class="bw">
      <p class="bw-topo">Dados até <b>${dt(m.referencia)}</b> · coletado em ${fmt.data(m.geradoEm.slice(0, 10))} às ${m.geradoEm.slice(11, 16)} UTC. Passe o mouse num número para ver a fonte.</p>
      ${falhas.length ? `<div class="bw-aviso">Fonte(s) que não responderam nesta coleta: ${falhas.map((f) => esc(f.fonte)).join(', ')}. Os números delas ficam com traço.</div>` : ''}
      ${destaques(m)}
      ${focus(m.focus)}
      ${curvas(m)}
      ${diFuturo(m.juros?.diFuturo)}
      ${tesouro(m.tesouroDireto)}
      ${juroReal(m)}
      ${qualidadeDaInflacao(m)}
      ${brasil(m)}
      ${atividadeECredito(m)}
      ${fiscalEExterno(m)}
      ${exterior(m)}
      ${condicoesGlobais(m)}
      ${commodities(m)}
    </div>`;
    return () => {};
  },
};
