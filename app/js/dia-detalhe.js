// O que mexeu na carteira num dia: o clique num ponto da "Evolução do patrimônio".
//
// A conta é a do `contribuicaoPorAtivo` (a mesma da decomposição do mês), com o período de
// um pregão: do ponto anterior ao clicado. O que ela não fecha com o retorno do dia do motor
// fica declarado como "não explicado", nunca diluído nas linhas.
//
// O efeito do câmbio é APROXIMADO: exposição do papel no fechamento anterior vezes a variação
// da PTAX entre os dois dias. A PTAX sai por volta das 13h, não no fechamento, e o papel tem o
// preço dele: a divisão é uma leitura, não o retorno exato de cada parte.

import { contribuicaoPorAtivo } from './engine.js';
import { moeda, sinalMoeda, pct, data as fmtData } from './fmt.js';
// Local, para o módulo rodar no Node (o ui.js mexe no document ao carregar).
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Papéis em reais que carregam o dólar. Escrita à mão de propósito: nome parecido não decide.
const DOLARIZADOS = new Set([
  'BTC', 'IVVB11', 'NASD11', 'SPXI11', 'HASH11', 'QBTC11', 'BITH11', 'ETHE11', 'GOLD11', 'WRLD11',
  'ACWI11', 'XINA11', 'EURP11', 'USDB11', 'BNDX11', 'TECK11', 'BIZD11',
]);
// BDR de empresa lá fora (34 e 35) e de ETF (39). 31, 32 e 33 são de companhia com negócio aqui
// (XPBR31, INBR32, AURA33) e ficam de fora.
const ehDolarizado = (t) => DOLARIZADOS.has(t) || /^[A-Z0-9]{4}3[459]$/.test(t);

const SEM_COTACAO_AO_VIVO = new Set(['BTC', 'CDI', 'CAIXA']);

function ultimoAte(serie, dia) {
  if (!serie?.d?.length) return null;
  let r = null;
  for (let k = serie.d.length - 1; k >= 0; k--) if (serie.d[k] <= dia) { r = k; break; }
  return r === null ? null : { d: serie.d[r], c: serie.c[r] };
}

/**
 * @param ctx     contexto da carteira (transacoes, series, cotacoes, porFechamento)
 * @param pontos  série diária completa (ctx.pontos)
 * @param dia     data ISO clicada
 * @param dolar   série { d, c } da PTAX, opcional
 */
export function decomporDia(ctx, pontos, dia, dolar = null) {
  const i = pontos.findIndex((p) => p.dt === dia);
  if (i < 1) return null;
  const anterior = pontos[i - 1];
  const ehHoje = i === pontos.length - 1;
  const precosAtuais = ehHoje
    ? (ctx.precosAtuais || Object.fromEntries(Object.entries(ctx.cotacoes || {}).map(([t, c]) => [t, c?.preco])))
    : {};
  // Hoje vale a cotação de agora, como no ponto do gráfico: entra como o último ponto da série.
  let series = ctx.series || {};
  if (ehHoje) {
    series = { ...series };
    for (const [t, preco] of Object.entries(precosAtuais)) {
      const s = series[t];
      if (!Number.isFinite(preco) || SEM_COTACAO_AO_VIVO.has(t) || (s?.d?.length && s.d[s.d.length - 1] >= dia)) continue;
      series[t] = { d: [...(s?.d || []), dia], c: [...(s?.c || []), preco] };
    }
  }
  const bruto = contribuicaoPorAtivo(ctx.transacoes || [], series, { de: anterior.dt, ate: dia, precosAtuais });
  const total = bruto.total;
  // Período de um pregão: o fator acumulado é 1, e a contribuição vezes o patrimônio anterior é o ganho em reais.
  const itens = bruto.itens.map((x) => ({ ...x, resultado: Number.isFinite(x.resultado) ? x.resultado : x.contribuicao * anterior.patrimonio }));

  // Variação do dólar entre os dois dias, só se a PTAX do dia clicado já existe.
  const ptaxDia = ultimoAte(dolar, dia);
  const ptaxAnt = ultimoAte(dolar, anterior.dt);
  const dolarDia = ptaxDia && ptaxAnt && ptaxDia.d === dia && ptaxAnt.d < dia ? ptaxDia.c / ptaxAnt.c - 1 : null;

  const fechamentoAntigo = new Set((ctx.porFechamento || []).map((f) => f.ticker));
  const linhas = itens.map((x) => {
    const exposicao = x.peso * anterior.patrimonio;
    const dolarizado = ehDolarizado(x.ticker);
    const cambio = dolarizado && dolarDia !== null ? exposicao * dolarDia : null;
    // Preço que não é do dia clicado: o papel entrou com o último fechamento que havia.
    let precoDe = null;
    if (x.ticker !== 'CAIXA') {
      const u = ultimoAte(ctx.series?.[x.ticker], dia);
      const aoVivo = ehHoje && !SEM_COTACAO_AO_VIVO.has(x.ticker) && !fechamentoAntigo.has(x.ticker) && ctx.cotacoes?.[x.ticker];
      if (!aoVivo && u && u.d < dia) precoDe = u.d;
      if (!aoVivo && !u) precoDe = '?';
    }
    return { ...x, dolarizado, cambio, doAtivo: cambio === null ? null : x.resultado - cambio, precoDe };
  });

  const retornoDoDia = Number.isFinite(pontos[i].retorno) ? pontos[i].retorno : total;
  return {
    dia, anterior: anterior.dt, ehHoje, linhas, total, retornoDoDia,
    naoExplicado: retornoDoDia - total,
    resultado: retornoDoDia * anterior.patrimonio,
    patrimonio: pontos[i].patrimonio,
    dolarDia,
    temDolarizado: linhas.some((x) => x.dolarizado && Math.abs(x.peso) > 1e-6),
  };
}

const cls = (v) => (v > 0.000005 ? 'alta' : v < -0.000005 ? 'baixa' : '');

export function htmlDoDia(r, nomes = null) {
  if (!r) return '<p class="rs-nota">Clique num dia do gráfico para ver o que mexeu na carteira.</p>';
  const maior = Math.max(...r.linhas.map((x) => Math.abs(x.contribuicao)), 1e-9);
  const velhos = r.linhas.filter((x) => x.precoDe && Math.abs(x.peso) > 1e-6);
  const linhas = r.linhas.filter((x) => Math.abs(x.resultado) >= 0.005 || Math.abs(x.peso) > 0.0005).map((x) => {
    const nome = nomes?.[x.ticker] || (x.ticker === 'CAIXA' ? 'Saldo em conta' : x.ticker === 'CDI' ? 'Caixinha CDI' : '');
    const divisao = x.cambio === null ? '' : `<div class="dd-cambio">dólar ${sinalMoeda(x.cambio)} · ativo lá fora ${sinalMoeda(x.doAtivo)}</div>`;
    const marca = x.precoDe ? `<span class="dd-velho" title="Sem preço de ${fmtData(r.dia)}: vale o último fechamento disponível">preço de ${x.precoDe === '?' ? 'nenhum dia' : fmtData(x.precoDe).slice(0, 5)}</span>` : '';
    const larg = (Math.abs(x.contribuicao) / maior * 100).toFixed(1);
    return `<tr>
      <td><b>${esc(x.ticker)}</b>${nome ? ` <span class="dd-nome">${esc(nome)}</span>` : ''}${x.dolarizado ? ' <span class="dd-tag">em dólar</span>' : ''} ${marca}${divisao}</td>
      <td class="num">${pct(x.peso, 1, false)}</td>
      <td class="num ${cls(x.retorno)}">${pct(x.retorno, 2)}</td>
      <td class="num ${cls(x.resultado)}">${sinalMoeda(x.resultado)}</td>
      <td class="num ${cls(x.contribuicao)}">${pct(x.contribuicao, 2)}</td>
      <td class="dd-barra-cel"><span class="dd-barra ${cls(x.contribuicao)}" style="width:${larg}%"></span></td>
    </tr>`;
  }).join('');

  const dolar = r.dolarDia === null
    ? (r.temDolarizado ? `<span>Dólar (PTAX) de ${fmtData(r.dia)} ainda não publicado: sem a divisão do câmbio.</span>` : '')
    : `<span>Dólar (PTAX) <b class="${cls(r.dolarDia)}">${pct(r.dolarDia, 2)}</b></span>`;
  const residuo = Math.abs(r.naoExplicado) > 0.0001
    ? `<p class="rs-nota">Sobram ${pct(r.naoExplicado, 2)} não explicados pelas linhas acima.</p>` : '';
  const aviso = velhos.length
    ? `<p class="rs-nota dd-aviso">${velhos.map((x) => esc(x.ticker)).join(', ')} sem preço de ${fmtData(r.dia)}: ${velhos.length === 1 ? 'entrou' : 'entraram'} com o último fechamento disponível, então o movimento desse dia ainda não aparece ${velhos.length === 1 ? 'nele' : 'neles'}.</p>` : '';

  return `<div class="dd-cabeca">
      <h3>O que mexeu em ${fmtData(r.dia)}</h3>
      <span class="rs-nota">contra ${fmtData(r.anterior)}${r.ehHoje ? ', com a cotação de agora (BTC e CDI pelo último fechamento)' : ''}</span>
      <span class="rs-cresce"></span>
      <span class="dd-total ${cls(r.retornoDoDia)}">${sinalMoeda(r.resultado)} · ${pct(r.retornoDoDia, 2)}</span>
    </div>
    ${dolar ? `<p class="rs-nota dd-dolar">${dolar}</p>` : ''}
    <div class="tabela-envolve"><table class="dd-tabela sem-cartoes">
      <thead><tr><th>Papel</th><th class="num">Peso</th><th class="num">Papel no dia</th><th class="num">Resultado</th><th class="num">Na carteira</th><th></th></tr></thead>
      <tbody>${linhas}</tbody>
    </table></div>
    ${aviso}${residuo}
    ${r.temDolarizado && r.dolarDia !== null ? '<p class="rs-nota">Câmbio aproximado: exposição do fechamento anterior vezes a variação da PTAX.</p>' : ''}`;
}
