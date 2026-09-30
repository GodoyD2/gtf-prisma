// Aba Dividendos: quanto a empresa distribui, quando paga e quanto rende.
//
// Os números de doze meses (DY, proventos por ação, payout) e o preço-teto de
// Bazin chegam prontos de /api/ativo; o DY de cada ano também
// (`ficha.dyPorAno`). A tabela de proventos traz todos os papéis da empresa com
// o valor como foi anunciado, que é o que o acionista recebeu, e a escala de
// hoje só aparece no hover quando houve desdobramento depois da data-com.

import * as fmt from '../fmt.js';
import { esc } from '../ui.js';
import { traco, recado } from './comum.js';
import { indicador, indicadorHtml, formatarIndicador } from './catalogo.js';
import { barrasAgrupadas } from './graficos.js';

const fin = Number.isFinite;

// Vinte linhas cobrem uns dois anos de pagador trimestral; o resto está a um clique.
const LINHAS_NA_TABELA = 20;

// ===========================================================================
// Proventos
// ===========================================================================

/*
 * O tipo chega como o Fundamentus escreve, em maiúsculas sem acento. A tela
 * traduz os conhecidos e devolve o resto como veio, em vez de esconder.
 */
function rotuloDoTipo(tipo) {
  const t = String(tipo || '').toUpperCase().trim();
  if (!t) return 'Provento';
  if (/REST\s*CAP/.test(t)) return 'Restituição de capital';
  if (/SUBSCRI/.test(t)) return 'Subscrição';
  if (/JCP|JUROS/.test(t)) return 'JCP';
  if (/RENDIMENTO/.test(t)) return 'Rendimento';
  if (/DIVID/.test(t)) return 'Dividendo';
  return t.charAt(0) + t.slice(1).toLowerCase();
}

// Subscrição é o PREÇO da subscrição registrado na lista (CEBR3, AMER3), não dinheiro pago.
const ehSubscricao = (tipo) => /SUBSCRI/.test(String(tipo || ''));

// Provento por ação tem quatro casas: R$ 0,2025 arredondado a R$ 0,20 já é outro número.
const porAcao = (v) => (fin(v) ? fmt.numero(v, 4) : '–');

// Na unit (TAEE11) o provento da base é por unit, não por ação: o rótulo acompanha o papel.
const unidadeDo = (d, papel) => (d?.linha?.tipo === 'unit' && (!papel || papel === d.linha.ticker) ? 'unit' : 'ação');

function proventosDe(d) {
  const lista = Array.isArray(d?.ficha?.proventos) ? d.ficha.proventos : [];
  return lista.filter((p) => p && p.dataCom && fin(p.valor));
}

/*
 * O papel em foco é o que a pessoa abriu, se ele tem provento na lista; senão
 * o principal da empresa. Quem abre PETR3 quer ver o provento da PETR3.
 */
function papelFoco(d, ctx) {
  const tickers = new Set(proventosDe(d).map((p) => p.ticker));
  for (const t of [ctx?.papel, d?.precos?.ticker, d?.linha?.ticker]) if (t && tickers.has(t)) return t;
  return d?.linha?.ticker || [...tickers][0] || null;
}

const hojeDe = (d) => d?.dataPreco || d?.linha?.dataPreco || fmt.hoje();

/** Descrição dos eventos de depois da data-com, para dizer por que o valor de hoje é outro. */
function eventosDepois(d, p) {
  const ajustes = d?.ficha?.ajustes?.[p.ticker] || [];
  return ajustes.filter((a) => p.dataCom <= a.ate).map((a) => a.descricao).filter(Boolean);
}

// ===========================================================================
// Estado
// ===========================================================================

const reserva = {};
function estadoDa(ctx) {
  const dono = ctx?.estado || reserva;
  if (!dono.acDividendos) dono.acDividendos = { papel: {}, todos: false, valor: 10000 };
  return dono.acDividendos;
}

// ===========================================================================
// Blocos
// ===========================================================================

/*
 * Os números de doze meses são do papel principal (é ele que o universo mede).
 * Quem abriu a outra classe (PETR3) vê o código do principal na nota: sem
 * isso, "sobre R$ 47,99" ao lado de um cabeçalho com R$ 53,04 parece erro.
 */
function kpisHtml(d, papel) {
  const l = d.linha;
  const ind = l.indicadores || {};
  const motivos = d.ficha?.motivos || null;
  const bazin = d.ficha?.valuation?.bazin || null;
  const preco = fin(l.preco) ? l.preco : null;
  const outro = papel && l.ticker && papel !== l.ticker;
  const doPrincipal = outro ? ` de ${l.ticker}` : '';

  const notaDy = [];
  if (preco) notaDy.push(`sobre ${fmt.moeda(preco)}${doPrincipal}`);
  // A restituição de capital fica fora do DY (é devolução, não lucro), mas é dinheiro: vai ao lado.
  if (fin(ind.dyComRestituicao) && fin(ind.dy) && ind.dyComRestituicao > ind.dy + 1e-9) {
    notaDy.push(`${fmt.pct(ind.dyComRestituicao, 1, false)} com restituição`);
  }

  /*
   * O payout sai da DVA do exercício; quando os proventos com data-com no
   * mesmo ano contam outra história (a Klabin distribuiu 148% do lucro de
   * 2025 contra 10% pela DVA), a diferença é o que destoa e vai na nota.
   */
  const po = l.payout || null;
  let notaPayout = '';
  if (po?.exercicio) {
    notaPayout = po.base === 'DVA' ? `DVA de ${po.exercicio}` : `proventos de ${po.exercicio}`;
    if (po.aproximado) notaPayout += ', aproximado';
    if (po.base === 'DVA' && fin(po.proventos) && fin(po.dva) && Math.abs(po.proventos - po.dva) > 0.1) {
      notaPayout += `; ${fmt.pct(po.proventos, 0, false)} pelos proventos`;
    }
  }

  const teto = fin(bazin?.preco) ? bazin.preco : null;
  const margemTeto = teto && preco ? teto / preco - 1 : null;
  const motivoTeto = d.ficha?.valuation?.motivos?.bazin || 'sem proventos suficientes para o método';

  return `<div class="cartao ac-div-resumo">
    <div class="faixa-kpi">
      <div class="kpi ac-div-heroi"><span class="kpi-rotulo" title="${esc(indicador('dy').explicacao)}">DY 12 meses</span>
        <span class="kpi-valor">${indicadorHtml('dy', ind.dy, { linha: l, motivos })}</span>
        <span class="kpi-nota">${esc(notaDy.join(' · '))}</span></div>
      <div class="kpi"><span class="kpi-rotulo" title="${esc(indicador('proventos12m').explicacao)}">Proventos 12m</span>
        <span class="kpi-valor">${fin(ind.proventos12m) ? `<span class="num">${formatarIndicador('proventos12m', ind.proventos12m)}</span>` : traco('sem base de proventos para o papel')}</span>
        <span class="kpi-nota">por ${l.tipo === 'unit' ? 'unit' : 'ação'} de ${esc(l.ticker || '')}</span></div>
      <div class="kpi"><span class="kpi-rotulo" title="${esc(indicador('payout').explicacao)}">Payout</span>
        <span class="kpi-valor">${indicadorHtml('payout', ind.payout, { linha: l, motivos })}</span>
        <span class="kpi-nota">${esc(notaPayout)}</span></div>
      <div class="kpi"><span class="kpi-rotulo" title="Provento médio por ação dos últimos ${esc(String(bazin?.anos || 3))} anos dividido pela taxa mínima de ${esc(fmt.pct(bazin?.taxa ?? 0.06, 0, false))} ao ano.">Preço-teto Bazin</span>
        <span class="kpi-valor">${teto ? `<span class="num">${fmt.moeda(teto)}</span>` : traco(motivoTeto)}</span>
        <span class="kpi-nota">${teto && margemTeto !== null ? `<span class="${fmt.classeSinal(margemTeto)}">${fmt.pct(margemTeto, 1)}</span> contra o preço${esc(doPrincipal)}` : esc(teto ? `taxa de ${fmt.pct(bazin.taxa, 0, false)}` : '')}</span></div>
    </div>
  </div>`;
}

/*
 * Próximos pagamentos: provento já declarado com pagamento depois do último
 * pregão da base. A data-com ainda por vir também entra, porque é o que
 * decide se quem compra hoje recebe.
 */
function aReceber(d, papel) {
  const hoje = hojeDe(d);
  return proventosDe(d)
    .filter((p) => p.ticker === papel && !ehSubscricao(p.tipo) && ((p.pagamento && p.pagamento > hoje) || p.dataCom > hoje))
    .sort((a, b) => ((a.pagamento || '9999') < (b.pagamento || '9999') ? -1 : (a.pagamento || '9999') > (b.pagamento || '9999') ? 1 : a.dataCom < b.dataCom ? -1 : 1));
}

function proximosHtml(d, papel) {
  const lista = aReceber(d, papel);
  if (!lista.length) return '';
  const hoje = hojeDe(d);
  const total = lista.reduce((t, p) => t + p.valor, 0);
  /*
   * Uma linha por pagamento e tipo. A Vivo declara JCP todo mês e paga tudo
   * no mesmo dia: sete linhas iguais com datas com diferentes seriam lista
   * para ler, e a pergunta é quanto cai e quando. As datas com vão na linha
   * de baixo, e a que ainda não passou é dita, porque decide quem recebe.
   */
  const grupos = new Map();
  for (const p of lista) {
    const chave = `${p.pagamento || ''}|${rotuloDoTipo(p.tipo)}`;
    if (!grupos.has(chave)) grupos.set(chave, { pagamento: p.pagamento, tipo: rotuloDoTipo(p.tipo), valor: 0, datas: [] });
    const g = grupos.get(chave);
    g.valor += p.valor;
    g.datas.push(p.dataCom);
  }
  const itens = [...grupos.values()].map((g) => {
    const datas = [...new Set(g.datas)].sort();
    const futura = datas.some((x) => x > hoje);
    const comTexto = datas.length === 1 ? `data com ${fmt.data(datas[0])}` : `${datas.length} datas com, de ${fmt.data(datas[0])} a ${fmt.data(datas[datas.length - 1])}`;
    return `<li class="ac-div-prox-item">
      <span class="ac-div-prox-data num">${g.pagamento ? esc(fmt.data(g.pagamento)) : traco('data de pagamento ainda não definida pela companhia')}</span>
      <span class="ac-div-prox-tipo">${esc(g.tipo)}</span>
      <span class="ac-div-prox-valor num">R$ ${porAcao(g.valor)}</span>
      <span class="ac-div-prox-com">${esc(comTexto)}${futura ? ' <b>data com ainda por vir</b>' : ''}</span>
    </li>`;
  }).join('');
  return `<div class="cartao ac-div-proximos">
    <div class="cartao-cabeca"><div><h3>Próximos pagamentos</h3><span class="rotulo">${esc(papel)} · declarados, a pagar depois de ${esc(fmt.data(hoje))}</span></div>
      <div class="ac-div-prox-total"><span class="num">R$ ${porAcao(total)}</span><small>por ${unidadeDo(d, papel)}</small></div></div>
    <ul class="ac-div-prox-lista">${itens}</ul>
  </div>`;
}

// ---------------------------------------------------------------- gráficos

function anosDe(d) {
  return (Array.isArray(d?.ficha?.dyPorAno) ? d.ficha.dyPorAno : []).filter((a) => fin(a?.ano));
}

function graficosHtml(d) {
  const anos = anosDe(d);
  if (!anos.length) return '';
  const ticker = d.linha?.ticker || '';
  return `<div class="grade g-2 ac-div-graficos">
    <div class="cartao">
      <div class="cartao-cabeca"><h3>Proventos por ano</h3><span class="rotulo">${esc(ticker)} · R$ por ${unidadeDo(d)}, escala de hoje</span></div>
      <div class="cartao-corpo"><div class="ac-div-grafico" data-ac-div-grafico="valor"></div></div>
    </div>
    <div class="cartao">
      <div class="cartao-cabeca"><h3>Dividend yield por ano</h3><span class="rotulo">sobre o fechamento do ano</span></div>
      <div class="cartao-corpo"><div class="ac-div-grafico" data-ac-div-grafico="dy"></div></div>
    </div>
  </div>`;
}

const eixoPorAcao = (v) => (fin(v) ? `R$ ${fmt.numero(v, Math.abs(v - Math.round(v)) < 1e-9 ? 0 : Math.abs(v * 10 - Math.round(v * 10)) < 1e-9 ? 1 : 2)}` : '');

function desenharGraficos(caixa, d) {
  const anos = anosDe(d);
  if (!anos.length) return () => {};
  const hoje = hojeDe(d);
  const rotulos = anos.map((a) => String(a.ano));
  /*
   * O ano corrente e o ano de estreia do papel são parciais, e dizem: a
   * barra de 2026 menor que a de 2025 em setembro não é corte de dividendo.
   */
  const titulos = anos.map((a) => (a.parcial ? `${a.ano}, parcial${String(a.ano) === hoje.slice(0, 4) ? ` até ${fmt.data(hoje)}` : ''}` : String(a.ano)));
  const comRestituicao = anos.some((a) => fin(a.restituicao) && a.restituicao > 0);
  const limpezas = [];

  const elValor = caixa.querySelector('[data-ac-div-grafico="valor"]');
  if (elValor) {
    const series = [{ nome: 'Proventos', cor: 'var(--alta)', valores: anos.map((a) => (fin(a.valor) ? a.valor : null)) }];
    if (comRestituicao) series.push({ nome: 'Restituição de capital', cor: 'var(--txt-3)', valores: anos.map((a) => (fin(a.restituicao) && a.restituicao > 0 ? a.restituicao : null)) });
    limpezas.push(barrasAgrupadas(elValor, {
      rotulos, titulos, series, legenda: comRestituicao, altura: 220,
      formatar: (v) => `R$ ${porAcao(v)}`, formatarEixo: eixoPorAcao,
    }));
  }

  const elDy = caixa.querySelector('[data-ac-div-grafico="dy"]');
  if (elDy) {
    const series = [{ nome: 'DY', cor: 'var(--brand-vivo)', valores: anos.map((a) => (fin(a.dy) ? a.dy : null)) }];
    if (comRestituicao) series.push({ nome: 'DY com restituição', cor: 'var(--txt-3)', valores: anos.map((a) => (fin(a.dyComRestituicao) ? a.dyComRestituicao : null)) });
    limpezas.push(barrasAgrupadas(elDy, {
      rotulos, titulos, series, legenda: comRestituicao, altura: 220,
      formatar: (v) => fmt.pct(v, 2, false), formatarEixo: (v) => fmt.pct(v, 0, false),
    }));
  }
  return () => limpezas.forEach((f) => f && f());
}

// ---------------------------------------------------------------- tabela

function tabelaHtml(d, est, papel) {
  const todos = proventosDe(d);
  const subscricoes = todos.filter((p) => ehSubscricao(p.tipo)).length;
  const validos = todos.filter((p) => !ehSubscricao(p.tipo));
  const tickers = [...new Set(validos.map((p) => p.ticker))];
  const escolha = est.papel[d.linha?.prefixo] || papel;
  const filtro = escolha === 'todos' || tickers.includes(escolha) ? escolha : papel;
  const lista = (filtro === 'todos' ? validos : validos.filter((p) => p.ticker === filtro))
    .sort((a, b) => (a.dataCom > b.dataCom ? -1 : a.dataCom < b.dataCom ? 1 : (a.pagamento || '') > (b.pagamento || '') ? -1 : 1));
  const hoje = hojeDe(d);

  const abas = tickers.length > 1
    ? `<div class="ati-abas ac-div-abas" role="group">${[...tickers.sort((a, b) => (a === papel ? -1 : b === papel ? 1 : a < b ? -1 : 1)), 'todos']
      .map((t) => `<button type="button" class="${t === filtro ? 'ativa' : ''}" data-ac-div-papel="${esc(t)}">${t === 'todos' ? 'Todos' : esc(t)}</button>`).join('')}</div>`
    : '';

  if (!lista.length) {
    return `<div class="cartao ac-div-historico">
      <div class="cartao-cabeca"><h3>Histórico de proventos</h3>${abas}</div>
      <div class="cartao-corpo">${recado(filtro === 'todos' ? 'Nenhum provento na base do Fundamentus para os papéis da empresa.' : `Nenhum provento de ${filtro} na base do Fundamentus.`)}</div>
    </div>`;
  }

  const mostrar = est.todos ? lista : lista.slice(0, LINHAS_NA_TABELA);
  const comPapel = filtro === 'todos';
  const linhas = mostrar.map((p) => {
    const futuro = (p.pagamento && p.pagamento > hoje) || p.dataCom > hoje;
    const eventos = fin(p.fator) && p.fator !== 1 ? eventosDepois(d, p) : [];
    const titulo = fin(p.valorAjustado) && p.fator !== 1
      ? `Anunciado: R$ ${porAcao(p.valor)} por ação. Na escala de hoje: R$ ${porAcao(p.valorAjustado)}${eventos.length ? ` (${eventos.join(', ')})` : ''}.`
      : '';
    return `<tr class="${futuro ? 'ac-div-futuro' : ''}">
      <td class="txt">${esc(fmt.data(p.dataCom))}</td>
      <td class="txt">${p.pagamento ? esc(fmt.data(p.pagamento)) : traco('data de pagamento não informada pela fonte')}${futuro && p.pagamento ? '<span class="ac-div-tag">a pagar</span>' : ''}</td>
      <td class="txt texto">${esc(rotuloDoTipo(p.tipo))}</td>
      <td><span class="num${titulo ? ' ac-div-ajustado' : ''}"${titulo ? ` title="${esc(titulo)}"` : ''}>${porAcao(p.valor)}</span></td>
      ${comPapel ? `<td class="txt"><b>${esc(p.ticker)}</b></td>` : ''}
    </tr>`;
  }).join('');

  const notas = [];
  if (validos.some((p) => fin(p.fator) && p.fator !== 1)) notas.push('Valor como anunciado, na escala de ações da data-com. Onde houve desdobramento ou bonificação depois, o valor na escala de hoje está no hover.');
  if (subscricoes) notas.push(`${subscricoes} ${subscricoes === 1 ? 'registro' : 'registros'} de subscrição fora da lista: é o preço da subscrição, não provento pago.`);

  return `<div class="cartao ac-div-historico">
    <div class="cartao-cabeca"><div><h3>Histórico de proventos</h3><span class="rotulo">${lista.length} ${lista.length === 1 ? 'provento' : 'proventos'} · Fundamentus</span></div>${abas}</div>
    <div class="tabela-envolve"><table class="tabela ac-div-tabela">
      <thead><tr><th class="txt">Data com</th><th class="txt">Pagamento</th><th class="txt">Tipo</th><th>R$ por ${filtro === 'todos' ? (d.linha?.tipo === 'unit' ? 'papel' : 'ação') : unidadeDo(d, filtro)}</th>${comPapel ? '<th class="txt">Papel</th>' : ''}</tr></thead>
      <tbody>${linhas}</tbody>
    </table></div>
    ${lista.length > LINHAS_NA_TABELA ? `<div class="cartao-corpo ac-div-mais-lugar"><button type="button" class="btn btn-p btn-fantasma" data-ac-div-todos>${est.todos ? 'Mostrar só os recentes' : `Mostrar todos os ${lista.length}`}</button></div>` : ''}
    ${notas.length ? `<div class="cartao-corpo ac-div-rodape">${notas.map((n) => recado(n)).join('')}</div>` : ''}
  </div>`;
}

// ---------------------------------------------------------------- simulador

/*
 * Renda estimada pelo DY de 12 meses: o que o valor aplicado teria recebido
 * no último ano, no preço de hoje. É leitura do passado e diz isso; o número
 * não é promessa.
 */
function simulacao(d, valor) {
  const l = d.linha;
  const dy = l.indicadores?.dy;
  if (!fin(valor) || valor <= 0 || !fin(dy)) return null;
  const anual = valor * dy;
  const papeis = fin(l.preco) && l.preco > 0 ? Math.floor(valor / l.preco) : null;
  return { anual, mensal: anual / 12, papeis };
}

function resultadoSimHtml(d, valor) {
  const r = simulacao(d, valor);
  const l = d.linha;
  if (!fin(l.indicadores?.dy)) return `<p class="ac-div-sim-heroi">${traco('sem DY de 12 meses para o papel')}</p>`;
  if (!r) return '<p class="ac-div-sim-nota">Informe um valor em reais.</p>';
  return `<p class="ac-div-sim-heroi"><span class="num">${fmt.moeda(r.anual)}</span><small>por ano</small></p>
    <p class="ac-div-sim-nota">cerca de <span class="num">${fmt.moeda(r.mensal)}</span> por mês em média${r.papeis !== null ? `; compra <span class="num">${fmt.quantidade(r.papeis)}</span> ${esc(l.ticker || '')} a ${fmt.moeda(l.preco)}` : ''}</p>`;
}

function simuladorHtml(d, est) {
  const dy = d.linha?.indicadores?.dy;
  return `<div class="cartao ac-div-sim">
    <div class="cartao-cabeca"><h3>Renda estimada</h3><span class="rotulo">pelo DY de 12 meses${fin(dy) ? `, ${esc(fmt.pct(dy, 2, false))}` : ''}</span></div>
    <div class="cartao-corpo">
      <div class="campo">
        <label for="ac-div-valor">Investindo, em R$</label>
        <input id="ac-div-valor" class="entrada num" type="text" inputmode="decimal" autocomplete="off" data-ac-div-valor value="${esc(fmt.numero(est.valor, 0))}">
      </div>
      <div class="ac-div-sim-res">${resultadoSimHtml(d, est.valor)}</div>
      ${recado('Proventos dos últimos 12 meses sobre o preço de hoje, brutos (o JCP tem IR retido na fonte).')}
    </div>
  </div>`;
}

// ===========================================================================
// Aba
// ===========================================================================

/*
 * Aparece para quem tem lista de proventos ou DY calculado. ETF e BDR, que o
 * Fundamentus não cobre, ficam sem a aba: uma tela de traços diria "não paga"
 * quando a verdade é "não se sabe".
 */
function disponivel(d) {
  if (!d?.linha || !Array.isArray(d?.ficha?.proventos)) return false;
  return proventosDe(d).length > 0 || fin(d.linha.indicadores?.dy);
}

function html(d, ctx) {
  if (!disponivel(d)) return '';
  const est = estadoDa(ctx);
  const papel = papelFoco(d, ctx);
  const nenhum = !proventosDe(d).length;
  return `<div class="grade ac-div">
    ${kpisHtml(d, papel)}
    ${nenhum ? recado('Nenhum provento na base do Fundamentus para os papéis da empresa: o DY de zero é "não pagou", não falta de dado.') : ''}
    ${proximosHtml(d, papel)}
    ${graficosHtml(d)}
    <div class="grade g-2-1 alinha-topo ac-div-baixo">
      <div class="ac-div-historico-lugar">${tabelaHtml(d, est, papel)}</div>
      ${simuladorHtml(d, est)}
    </div>
  </div>`;
}

function ouvir(el, tipo, seletor, fn) {
  const h = (ev) => {
    const alvo = ev.target?.closest?.(seletor);
    if (alvo && el.contains(alvo)) fn(ev, alvo);
  };
  el.addEventListener(tipo, h);
  return () => el.removeEventListener(tipo, h);
}

function montar(raiz, d, ctx) {
  const caixa = raiz?.classList?.contains('ac-div') ? raiz : raiz?.querySelector('.ac-div');
  if (!caixa) return () => {};
  const est = estadoDa(ctx);
  const papel = papelFoco(d, ctx);
  const limparGraficos = desenharGraficos(caixa, d);

  const redesenharTabela = () => {
    const lugar = caixa.querySelector('.ac-div-historico-lugar');
    if (lugar) lugar.innerHTML = tabelaHtml(d, est, papel);
  };

  const desligar = [
    ouvir(caixa, 'click', '[data-ac-div-papel]', (ev, el) => {
      est.papel[d.linha?.prefixo] = el.dataset.acDivPapel;
      redesenharTabela();
    }),
    ouvir(caixa, 'click', '[data-ac-div-todos]', () => {
      est.todos = !est.todos;
      redesenharTabela();
    }),
    ouvir(caixa, 'input', '[data-ac-div-valor]', (ev, el) => {
      const v = fmt.lerNumero(el.value);
      el.classList.toggle('campo-erro', !(fin(v) && v > 0));
      if (fin(v) && v > 0) est.valor = v;
      const res = caixa.querySelector('.ac-div-sim-res');
      if (res) res.innerHTML = resultadoSimHtml(d, fin(v) ? v : NaN);
    }),
  ];

  return () => {
    limparGraficos();
    desligar.forEach((f) => f());
  };
}

export default { id: 'dividendos', rotulo: 'Dividendos', disponivel, html, montar };

// Para teste em Node: as peças puras da aba.
export const _teste = { rotuloDoTipo, papelFoco, aReceber, simulacao, proventosDe };
