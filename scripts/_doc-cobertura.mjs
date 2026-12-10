// Início de cobertura da The Link Research, formato nota (A4 retrato). Foco fundamentalista.
//
// Como no Trade Idea, o JSON do analista traz a opinião (recomendação, tese, riscos) e as PREMISSAS do modelo;
// as contas saem daqui: o histórico vem das demonstrações da CVM (historico/balancos), as projeções e o fluxo de caixa
// descontado são calculados das premissas, e o preço-alvo é o resultado do modelo, não um número digitado. Assim o
// motor só precisa trocar premissas e textos, e o documento nunca mostra um alvo que o próprio modelo não sustenta.

import {
  ANALISTAS, RECOMENDACOES, documento, disclaimer, svgLinhas, svgBarras, svgBanda,
  num, reais, pct, mult, bi, dataBr, mesAno, txt, esc, marca,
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

  const mult5 = balancos?.multiplos;
  const plHist = mult5 ? { datas: mult5.d, valores: mult5.pl, est: mult5.estatisticas.pl } : null;

  return {
    tipo: 'cobertura',
    exemplo: !!ideia.exemplo,
    data: ideia.data, analista, rec,
    ticker: ideia.ticker, nome: ideia.nome || empresa.nome, setor: [empresa.setor, empresa.subsetor].filter(Boolean).join(' · '),
    manchete: ideia.manchete, tese: ideia.tese || [], empresaTexto: ideia.empresa || [], teseDetalhe: ideia.teseDetalhe || [],
    riscos: ideia.riscos || [], catalisadores: ideia.catalisadores || [],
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
 * projetado), {plMediana} (P/L mediano desde 2011), {anoAlvo}. Assim o texto não fica com um número que o modelo mudou.
 */
function preencher(s, d) {
  const mapa = {
    alvo: reais(d.alvo), potencial: pct(d.potencial, 1, true), preco: reais(d.preco), anoAlvo: String(d.modelo.dataAlvo),
    pl1: mult(d.multiplosProj[0]?.pl), plMediana: mult(d.plHist?.est.mediana),
  };
  return String(s).replace(/\{(\w+)\}/g, (x, k) => (k in mapa ? mapa[k] : x));
}
const tx = (s, d) => txt(preencher(s, d));

const iniciais = (nome) => nome.split(' ').filter(Boolean).map((p) => p[0]).slice(0, 2).join('');
const ano2 = (a, est) => `${a}${est ? 'E' : ''}`;

function folha1(d, m) {
  const ficha = [
    ['Preço', reais(d.preco), `fechamento de ${dataBr(d.dataPreco)}`],
    ['Valor de mercado', bi(d.valorMercado), ''],
    ['Liquidez média diária', bi(d.liquidez, 0), ''],
    ['52 semanas', `${num(d.min52)} a ${num(d.max52)}`, ''],
    ['Beta · 12 meses', num(d.beta, 2), ''],
  ];
  const est = [d.hist[d.hist.length - 1], ...d.modelo.proj.slice(0, 2)];
  const linhaEst = (rot, f) => `<tr><td>${rot}</td>${est.map((x, k) => `<td>${f(x, k)}</td>`).join('')}</tr>`;
  const mp = d.multiplosProj;
  const tabela = `<table class="t t-mini">
    <thead><tr><th>R$ bi</th>${est.map((x, k) => `<th>${ano2(x.ano, k > 0)}</th>`).join('')}</tr></thead>
    <tbody>
      ${linhaEst('Receita', (x) => num(x.receita / 1e9, 1))}
      ${linhaEst('EBITDA', (x) => num(x.ebitda / 1e9, 1))}
      ${linhaEst('Lucro', (x) => num(x.lucro / 1e9, 2))}
      <tr><td>P/L</td><td>${mult(d.preco / (d.base.lucro / d.acoes))}</td>${mp.slice(0, 2).map((x) => `<td>${mult(x.pl)}</td>`).join('')}</tr>
      <tr><td>EV/EBITDA</td><td>${mult(d.ev / d.base.ebitda)}</td>${mp.slice(0, 2).map((x) => `<td>${mult(x.evEbitda)}</td>`).join('')}</tr>
      <tr><td>Dividend yield</td><td>${pct(d.base.dividendos / d.valorMercado, 1)}</td>${mp.slice(0, 2).map((x) => `<td>${pct(x.dy, 1)}</td>`).join('')}</tr>
    </tbody></table>`;
  const g = d.grafico;
  const grafico = svgLinhas({ datas: g.datas, series: [{ nome: d.ticker, cor: '#2450f0', valores: g.serieP }, { nome: 'Ibovespa', cor: '#9aa0b2', valores: g.serieI }], W: 432, H: 236, refLinha: 100 });
  return `<div class="folha1">
  <header class="topo-escuro">
    ${d.exemplo ? '<div class="exemplo">Exemplo de diagramação</div>' : ''}
    <div class="cab"><div class="logo">${m.negativo}</div><div class="tipo"><b>Início de cobertura</b> &nbsp;·&nbsp; ${dataBr(d.data)}</div></div>
    <div class="ativo">
      <h1>${esc(d.nome)}</h1>
      <div class="nome">${esc(d.ticker)}<small>${esc(d.setor)}</small></div>
    </div>
    <div class="alvo-linha">
      <span class="selo ${d.rec.cor}">${esc(d.rec.rotulo)}</span>
      <div><span>Preço-alvo dez/${String(d.modelo.dataAlvo).slice(2)}</span><b>${reais(d.alvo)}</b></div>
      <div><span>Potencial</span><b class="${d.potencial >= 0 ? 'pos' : 'neg'}">${pct(d.potencial, 1, true)}</b></div>
      <div><span>Preço em ${dataBr(d.dataPreco).slice(0, 5)}</span><b>${reais(d.preco)}</b></div>
    </div>
    <h2 class="manchete">${tx(d.manchete, d)}</h2>
  </header>
  <div class="corpo1">
    <div class="col-lat" style="grid-template-columns: 1fr 250px; gap: 28px">
      <div>
        <div class="rotulo">A tese em três pontos</div>
        <ul class="pontos tese">${d.tese.slice(0, 3).map((t) => `<li>${tx(t, d)}</li>`).join('')}</ul>
        <div class="rotulo" style="margin-top:14px;display:flex;justify-content:space-between"><span>Dois anos, base 100</span><span class="legenda" style="margin:0;letter-spacing:0;text-transform:none;font-weight:400"><span><i style="background:#2450f0"></i>${esc(d.ticker)}</span><span><i style="background:#9aa0b2"></i>Ibovespa</span></span></div>
        ${grafico}
      </div>
      <aside>
        <div class="ficha">
          ${ficha.map(([r, v, s]) => `<div class="l"><span>${r}${s ? `<br><small>${s}</small>` : ''}</span><b>${v}</b></div>`).join('')}
        </div>
        <div class="rotulo" style="margin-top:16px">Estimativas</div>
        ${tabela}
      </aside>
    </div>
    ${numeros(d)}
  </div>
  <footer class="rodape1">
    <div class="assina"><div class="ini">${esc(iniciais(d.analista.nome))}</div><div class="q"><b>${esc(d.analista.nome)}, ${esc(d.analista.credencial)}</b>Analista de valores mobiliários</div></div>
    <div style="text-align:right">The Link Research · Início de cobertura<br>Leia o disclaimer na última página</div>
  </footer>
</div>`;
}

function numeros(d) {
  const A = d.atuais;
  const ultimo = d.hist[d.hist.length - 1];
  const t = (r, v, s) => `<div><div class="r">${r}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  return `<div style="margin-top:22px">
    <div class="rotulo">A empresa em números</div>
    <div class="kpis kpis-p" style="grid-template-columns: repeat(5, 1fr)">
      ${t('Receita · 5 anos', pct(A.cagrReceita5, 1), 'crescimento ao ano')}
      ${t('Lucro · 5 anos', pct(A.cagrLucro5, 1), 'crescimento ao ano')}
      ${t('Margem EBIT', pct(ultimo.ebit / ultimo.receita, 1), `em ${ultimo.ano}`)}
      ${t('ROE', pct(A.roe, 1), `ROIC: ${pct(A.roic, 1)}`)}
      ${t('Dív. líq./EBITDA', `${num(A.divLiqEbitda, 1)}x`, A.divLiqEbitda < 0 ? 'caixa líquido' : `em ${dataBr(d.balanco.data).slice(3)}`)}
    </div>
  </div>`;
}

function secaoEmpresa(d) {
  const h = d.hist;
  const grafico = svgBarras({
    cats: h.map((x) => String(x.ano)),
    grupos: [
      { nome: 'Lucro', cor: '#2450f0', valores: h.map((x) => x.lucro / 1e9), rotulo: true },
      { nome: 'Caixa livre', cor: '#12a89d', valores: h.map((x) => x.fcl / 1e9), rotulo: true },
      { nome: 'Dividendos', cor: '#c9d5ff', valores: h.map((x) => x.dividendos / 1e9), rotulo: true },
    ],
    H: 172, formato: (v) => num(v, 2),
  });
  return `<section class="s">
  <h2 class="secao"><span class="num">01</span>A empresa</h2>
  <div style="margin-top:12px">${d.empresaTexto.map((p) => `<p>${tx(p, d)}</p>`).join('')}</div>
  <div class="inteiro" style="margin-top:18px">
    <div style="display:flex;justify-content:space-between;align-items:baseline"><div class="rotulo" style="margin:0">R$ bilhões</div>
    <div class="legenda" style="margin:0"><span><i style="background:#2450f0"></i>Lucro dos controladores</span><span><i style="background:#12a89d"></i>Caixa livre</span><span><i style="background:#c9d5ff"></i>Dividendos e JCP pagos</span></div></div>
    <div style="margin-top:6px">${grafico}</div>
    <div class="fonte">Demonstrações consolidadas entregues à CVM. Caixa livre: caixa das operações menos capex.</div>
  </div>
</section>`;
}

function secaoTese(d) {
  return `<section class="s">
  <h2 class="secao"><span class="num">02</span>Tese de investimento</h2>
  ${d.teseDetalhe.map((x, k) => `<div class="tese-bloco inteiro"><div class="tese-n">${k + 1}</div><div><h3>${esc(x.titulo)}</h3>${(x.texto || []).map((p) => `<p>${tx(p, d)}</p>`).join('')}</div></div>`).join('')}
</section>`;
}

function secaoProjecoes(d) {
  const linhas = [...d.hist.slice(-3).map((x) => ({ ...x, est: false })), ...d.modelo.proj.slice(0, 3).map((x) => ({ ...x, est: true }))];
  const cresc = (k) => (k === 0 ? null : linhas[k].receita / linhas[k - 1].receita - 1);
  const linha = (rot, f, cls = '') => `<tr class="${cls}"><td>${rot}</td>${linhas.map((x, k) => `<td class="${x.est ? 'proj' : ''}">${f(x, k)}</td>`).join('')}</tr>`;
  const P = d.premissas;
  return `<section class="s inteiro">
  <h2 class="secao"><span class="num">03</span>Projeções</h2>
  <table class="t" style="margin-top:14px">
    <thead><tr><th>R$ milhões</th>${linhas.map((x) => `<th class="${x.est ? 'proj' : ''}">${ano2(x.ano, x.est)}</th>`).join('')}</tr></thead>
    <tbody>
      ${linha('Receita líquida', (x) => num(x.receita / 1e6, 0), 'forte')}
      ${linha('Crescimento', (x, k) => pct(cresc(k), 1, true))}
      ${linha('EBITDA', (x) => num(x.ebitda / 1e6, 0), 'forte')}
      ${linha('Margem EBITDA', (x) => pct(x.ebitda / x.receita, 1))}
      ${linha('Lucro dos controladores', (x) => num(x.lucro / 1e6, 0), 'forte')}
      ${linha('Margem líquida', (x) => pct(x.lucro / x.receita, 1))}
      ${linha('Lucro por ação (R$)', (x) => num(x.lucro / d.acoes, 2))}
      ${linha('Capex', (x) => num(Math.abs(x.capex) / 1e6, 0))}
    </tbody>
  </table>
  <div class="fonte">Realizado: demonstrações entregues à CVM. Projeção (E): The Link Research. Alíquota efetiva de ${pct(P.aliquota, 0)} e payout de ${pct(P.payout, 0)}.</div>
  ${graficoProjecao(d)}
</section>`;
}

function graficoProjecao(d) {
  const serie = [...d.hist.map((x) => ({ ...x, est: false })), ...d.modelo.proj.map((x) => ({ ...x, est: true }))];
  const g = svgBarras({
    cats: serie.map((x) => ano2(x.ano, x.est)),
    grupos: [{ nome: 'Receita', cor: '#c9d5ff', valores: serie.map((x) => x.receita / 1e9) }, { nome: 'Lucro', cor: '#2450f0', valores: serie.map((x) => x.lucro / 1e9) }],
    linha: { nome: 'Margem EBITDA', cor: '#e8a23a', valores: serie.map((x) => x.ebitda / x.receita) },
    H: 230, formato: (v) => num(v, v >= 10 ? 0 : 1), destacarDesde: d.hist.length,
  });
  return `<div class="inteiro" style="margin-top:20px">
    <div style="display:flex;justify-content:space-between;align-items:baseline"><div class="rotulo" style="margin:0">Realizado e projetado, R$ bilhões</div>
    <div class="legenda" style="margin:0"><span><i style="background:#c9d5ff"></i>Receita</span><span><i style="background:#2450f0"></i>Lucro</span><span><i style="background:#e8a23a"></i>Margem EBITDA</span></div></div>
    <div style="margin-top:6px">${g}</div>
  </div>`;
}

function secaoValuation(d) {
  const M = d.modelo; const P = d.premissas;
  const fluxos = M.proj.filter((x) => x.ano > M.dataAlvo);
  const linha = (rot, f, cls = '') => `<tr class="${cls}"><td>${rot}</td>${fluxos.map((x) => `<td>${f(x)}</td>`).join('')}</tr>`;
  const sens = `<table class="t sens">
    <thead><tr><th>WACC \\ g</th>${M.passosG.map((dg) => `<th>${pct(P.g + dg, 1)}</th>`).join('')}</tr></thead>
    <tbody>${M.passosW.map((dw, i) => `<tr><td>${pct(P.wacc + dw, 1)}</td>${M.passosG.map((dg, j) => {
      const v = M.sensibilidade[i][j]; const pot = v / d.preco - 1;
      return `<td class="${i === 2 && j === 2 ? 'centro' : ''}" style="background:${pot >= 0 ? `rgba(14,159,110,${Math.min(0.22, pot * 0.5).toFixed(3)})` : `rgba(229,72,77,${Math.min(0.22, -pot * 0.5).toFixed(3)})`}">${num(v, 1)}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table>`;
  const C = M.central;
  const pon = [
    ['Valor da firma', bi(C.ev)],
    [d.balanco.dividaLiquida > 0 ? '(-) Dívida líquida' : '(+) Caixa líquido', bi(Math.abs(d.balanco.dividaLiquida))],
    ['(-) Minoritários', bi(d.balanco.minoritarios)],
    ['Valor do acionista', bi(C.equity)],
    ['Ações (milhões)', num(d.acoes / 1e6, 0)],
    ['Valor por ação', reais(C.porAcao)],
    ['Preço-alvo, arredondado', reais(d.alvo)],
  ];
  const ph = d.plHist;
  const banda = ph ? svgBanda({ datas: ph.datas, valores: ph.valores, media: ph.est.media, inferior: ph.est.banda.inferior, superior: ph.est.banda.superior, W: 330, H: 176 }) : '';
  return `<section class="s valuation">
  <h2 class="secao"><span class="num">05</span>Valuation</h2>
  <p style="margin-top:12px">Preço-alvo de <b>${reais(d.alvo)}</b> para dezembro de ${M.dataAlvo}, por fluxo de caixa descontado ao custo médio de capital (WACC de ${pct(P.wacc, 1)}, nominal em reais) com crescimento na perpetuidade de ${pct(P.g, 1)}. A perpetuidade responde por ${pct(C.pesoTerminal, 0)} do valor.</p>
  <div class="col2 inteiro" style="margin-top:14px;grid-template-columns: 1.35fr 1fr">
    <div>
      <div class="rotulo">Fluxo de caixa livre da firma, R$ milhões</div>
      <table class="t">
        <thead><tr><th></th>${fluxos.map((x) => `<th>${x.ano}E</th>`).join('')}</tr></thead>
        <tbody>
          ${linha('EBIT', (x) => num(x.ebit / 1e6, 0))}
          ${linha('(-) Impostos', (x) => num(-(x.ebit - x.nopat) / 1e6, 0))}
          ${linha('(+) Depreciação', (x) => num(x.da / 1e6, 0))}
          ${linha('(-) Capex', (x) => num(-x.capex / 1e6, 0))}
          ${linha('(-) Capital de giro', (x) => num(-x.giro / 1e6, 0))}
          ${linha('Fluxo livre', (x) => num(x.fcff / 1e6, 0), 'forte')}
        </tbody>
      </table>
    </div>
    <div>
      <div class="rotulo">Do valor da firma ao alvo</div>
      <div class="ficha" style="padding:10px 14px 6px">${pon.map(([r, v], k) => `<div class="l${k === pon.length - 2 ? ' tot' : ''}${k === pon.length - 1 ? ' alvo' : ''}"><span>${r}</span><b>${v}</b></div>`).join('')}</div>
    </div>
  </div>
  <div class="col2 inteiro" style="margin-top:20px">
    <div>
      <div class="rotulo">Sensibilidade do valor por ação, R$</div>
      ${sens}
      <div class="fonte">Verde: acima do preço de ${reais(d.preco)}; vermelho: abaixo.</div>
    </div>
    <div>
      <div class="rotulo">P/L mês a mês desde 2011</div>
      ${banda}
      <div class="fonte">Faixa: média harmônica (${mult(ph?.est.media)}) com um desvio para cada lado. Hoje: ${mult(ph?.est.atual)}.</div>
    </div>
  </div>
  ${secaoPares(d)}
</section>`;
}

function secaoPares(d) {
  if (d.pares.length < 3) return '';
  return `<div class="inteiro" style="margin-top:20px">
  <div class="rotulo">Comparáveis na B3, últimos 12 meses</div>
  <table class="t">
    <thead><tr><th>Empresa</th><th>Valor de mercado</th><th>P/L</th><th>EV/EBITDA</th><th>Margem EBITDA</th><th>ROE</th><th>DY</th></tr></thead>
    <tbody>${d.pares.map((x) => `<tr class="${x.eu ? 'eu' : ''}"><td>${esc(x.ticker)} <span style="color:var(--tinta-3)">${esc(x.nome)}</span></td><td>${bi(x.valorDeMercado)}</td><td>${mult(x.pl)}</td><td>${mult(x.evEbitda)}</td><td>${pct(x.margemEbitda, 1)}</td><td>${pct(x.roe, 1)}</td><td>${pct(x.dy, 1)}</td></tr>`).join('')}</tbody>
  </table>
</div>`;
}

function secaoRiscos(d) {
  return `<section class="s inteiro">
  <h2 class="secao"><span class="num">04</span>Riscos e catalisadores</h2>
  <div class="col2" style="margin-top:14px">
    <div><div class="rotulo" style="color:var(--baixa)">Riscos</div><ul class="pontos risco">${d.riscos.map((x) => `<li>${tx(x, d)}</li>`).join('')}</ul></div>
    <div><div class="rotulo" style="color:var(--alta)">Catalisadores</div><ul class="pontos cat">${d.catalisadores.map((x) => `<li>${tx(x, d)}</li>`).join('')}</ul></div>
  </div>
</section>`;
}

const CSS_COB = `<style>
.alvo-linha { display: flex; align-items: center; gap: 26px; margin-top: 20px; }
.alvo-linha > div { display: flex; flex-direction: column; }
.alvo-linha span { font: 600 10px var(--f-ui); letter-spacing: .12em; text-transform: uppercase; color: #8e95ab; }
.alvo-linha b { font: 600 20px var(--f-mono); color: #fff; letter-spacing: -0.02em; margin-top: 2px; }
.alvo-linha b.pos { color: #4fd4a2; } .alvo-linha b.neg { color: #ff8a8e; }
.ativo h1 { font-size: 58px; }
.pontos.tese li { margin-bottom: 11px; font-size: 13.2px; }
.ficha small { font-size: 10.5px; color: var(--tinta-4); }
.ficha .l b { white-space: nowrap; }
.ficha .l.tot { border-top: 2px solid var(--tinta); border-bottom: 0; margin-top: 2px; }
.ficha .l.alvo span, .ficha .l.alvo b { color: var(--cobalto); font-weight: 700; }
table.t-mini { font-size: 11.8px; } table.t-mini td { padding: 5px 6px; } table.t-mini th { padding: 0 6px 6px; }
.tese-bloco { display: grid; grid-template-columns: 34px 1fr; gap: 6px; margin-top: 8px; }
.tese-bloco h3 { margin-top: 12px; }
.tese-n { font: 700 22px var(--f-display); color: var(--cobalto); line-height: 1.2; margin-top: 10px; }
table.sens td, table.sens th { text-align: center !important; padding: 6px 4px; }
table.sens td:first-child { text-align: left !important; font-family: var(--f-mono); color: var(--tinta-3); }
table.sens td.centro { outline: 2px solid var(--tinta); outline-offset: -2px; font-weight: 700; }
.valuation { break-before: page; }
.pontos.risco li::before { background: var(--baixa); } .pontos.cat li::before { background: var(--alta); }
</style>`;

export function htmlCobertura(d, m = marca()) {
  const corpo = CSS_COB + folha1(d, m) + secaoEmpresa(d) + secaoTese(d) + secaoProjecoes(d) + secaoRiscos(d) + secaoValuation(d) + disclaimer({ analista: d.analista, data: d.data });
  return documento({
    titulo: `Início de Cobertura ${d.ticker} - ${dataBr(d.data)}`,
    rodape: { topo: `Início de cobertura · ${d.nome} · ${dataBr(d.data)}`, esquerda: `${d.analista.nome}, ${d.analista.credencial} · The Link Research` },
    corpo, m,
  });
}
