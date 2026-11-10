// Aba Indicadores da página da empresa.
//
// A grade completa, na ordem em que a mesa lê uma empresa: quanto custa,
// quanto deve, quanto sobra da receita, quanto rende o capital, se cresce e
// quanto distribui. Cada linha põe o número ao lado da mediana e do percentil
// no grupo setorial, porque múltiplo sozinho não diz se está caro; a fórmula
// fica no hover do rótulo, e o clique abre o histórico do indicador.
//
// O que não se aplica (EV/EBITDA de banco) sai da lista em vez de virar uma
// coluna de traços, e uma linha discreta no fim do grupo diz o que saiu e
// por quê.

import * as fmt from '../fmt.js';
import { esc } from '../ui.js';
import { recado, ajudaHtml, ligarAjudas, lerPreferencia, gravarPreferencia } from './comum.js';
import {
  GRUPOS, doGrupo, indicador, valorDaLinha, aplicavel, medianaDe, percentilDe, contraMediana,
  indicadorHtml, formatarIndicador, serieHistorica, classeContraMediana, rotuloDoIndicador,
} from './catalogo.js';
import { barraPercentil, linhasMultiplas } from './graficos.js';
import { marcaDeDistorcao, plProjetadoDoAno, textoDaProjecao } from './aba-visao.js';

const fin = Number.isFinite;

// Os seis grupos da análise e, no fim, as bases de cálculo: é contra elas que se confere um múltiplo.
const GRUPOS_DA_ABA = [...GRUPOS.filter((g) => g.fundamentos).map((g) => g.id), 'bases'];
const ROTULO_DO_GRUPO = Object.fromEntries(GRUPOS.map((g) => [g.id, g.rotulo]));

function baseDosIndicadores(linha) {
  const b = linha?.baseIndicadores;
  if (!b?.fim) return '';
  return b.tipo === '12 meses' ? `12 meses até ${fmt.data(b.fim)}` : `exercício de ${String(b.fim).slice(0, 4)}`;
}

// Ícone do botão de histórico: três barras. Inline, porque o harness e o index têm sprites próprios.
const ICONE_GRAFICO = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 13.5h11" /><path d="M4.5 11V8M8 11V4.5M11.5 11V6.5" /></svg>';

const temSerie = (d, chave) => {
  const serie = serieHistorica(d, chave, { modo: 'anual', preferir: 'anual' });
  return !!serie && serie.valores.filter(fin).length >= 2;
};

/*
 * Um ladrilho por indicador: rótulo pequeno com o "?" da fórmula, o número
 * grande, e embaixo a comparação com o grupo (mediana e percentil), que é o
 * que diz se o número é alto ou baixo. O botão de gráfico no canto abre o
 * histórico do indicador no painel do grupo.
 */
function ladrilhoHtml(chave, d, ctx) {
  const e = indicador(chave);
  const linha = d.linha;
  const v = valorDaLinha(linha, chave);
  const motivos = d.ficha?.motivos || null;
  const onde = ctx.grupo?.nivel || 'setor';

  let mediana = '';
  let tomDoValor = '';
  if (e.mediana) {
    const m = medianaDe(d.setor, chave);
    if (fin(m)) {
      const comp = contraMediana(chave, v, m);
      tomDoValor = classeContraMediana(chave, v, m);
      const leitura = comp ? (comp.rel === 'em linha' ? `em linha com a mediana do ${onde}` : `${comp.rel} da mediana do ${onde}`) : `mediana do ${onde}`;
      mediana = `<span class="ac-ind-med" title="${esc(leitura)}">med. <span class="num">${formatarIndicador(chave, m)}</span></span>`;
    } else {
      mediana = `<span class="ac-ind-med" title="${esc(`sem mediana: o ${onde} não tem três empresas com o número`)}">med. –</span>`;
    }
  }
  const p = e.percentil ? percentilDe(linha, chave, 'setor') : null;
  const percentil = e.percentil && fin(p)
    ? barraPercentil(p, { titulo: `percentil ${fmt.numero(p, 0)} no ${onde} (100 = melhor${e.menorEhMelhor ? ', o menor valor' : ''})` })
    : '';
  const grafico = temSerie(d, chave)
    ? `<button type="button" class="ac-ind-graf" data-ac-ind="${esc(chave)}" aria-expanded="false" title="Histórico de ${esc(e.rotulo)}" aria-label="Histórico de ${esc(e.rotulo)}">${ICONE_GRAFICO}</button>`
    : '';

  return `<div class="ac-ind-lad" data-ac-ind-lad="${esc(chave)}">
    <div class="ac-ind-lad-topo">
      <span class="ac-ind-lad-rot">${esc(rotuloDoIndicador(chave, linha))}</span>${ajudaHtml(e.explicacao, e.rotulo)}
      ${grafico}
    </div>
    <span class="ac-ind-lad-val${tomDoValor ? ` ${tomDoValor}` : ''}">${indicadorHtml(chave, v, { linha, motivos })}${marcaDeDistorcao(linha, chave)}</span>
    ${mediana || percentil ? `<div class="ac-ind-lad-pe">${mediana}${percentil}</div>` : ''}
  </div>`;
}

/*
 * P/L projetado pelas casas, do ano corrente e do seguinte, logo depois do P/L de 12 meses.
 * Mesma conta da Visão geral (plProjetadoDoAno): preço de hoje sobre a mediana do lucro por ação
 * que as casas projetam, a última de cada uma. Sem projeção, o ladrilho fica com o traço e o porquê,
 * em vez de sumir: assim fica claro que o número não existe, e não que a tela esqueceu.
 */
function ladrilhoProjetado(ano, d) {
  const preco = d.linha?.preco;
  const proj = plProjetadoDoAno(d, preco, ano);
  const rotulo = `P/L ${ano}E`;
  const valor = proj
    ? `<span class="num">${formatarIndicador('pl', proj.pl)}</span>`
    : `<span class="ac-traco" title="${esc(`sem projeção: nenhuma casa do acervo publicou lucro por ação para ${ano} em reais`)}">–</span>`;
  const ajuda = proj ? textoDaProjecao(proj, preco) : `P/L ${ano} projetado: preço de hoje sobre a mediana do lucro por ação que as casas projetam para ${ano}. Só BTG, UBS e Santander publicam essas tabelas de forma legível.`;
  return `<div class="ac-ind-lad" data-ac-ind-lad="pl${ano}">
    <div class="ac-ind-lad-topo"><span class="ac-ind-lad-rot">${esc(rotulo)}</span>${ajudaHtml(ajuda, rotulo)}</div>
    <span class="ac-ind-lad-val">${valor}</span>
    ${proj ? `<div class="ac-ind-lad-pe"><span class="ac-ind-med">LPA <span class="num">${fmt.moeda(proj.eps)}</span> · ${proj.casas === 1 ? '1 casa' : `${proj.casas} casas`}</span></div>` : ''}
  </div>`;
}

const aparecemNoGrupo = (grupo, linha) => doGrupo(grupo)
  // DY com restituição só aparece quando difere do DY: igual em quase todas, era uma linha repetida.
  .filter((e) => aplicavel(e.chave, linha) && !(e.chave === 'dyComRestituicao' && mesmoDy(linha)));

function grupoHtml(grupo, d, ctx) {
  const aparecem = aparecemNoGrupo(grupo, d.linha);
  if (!aparecem.length) return '';
  return `<section class="cartao ac-ind-grupo" data-ac-ind-grupo="${esc(grupo)}">
    <div class="cartao-cabeca"><h3 class="ac-ind-titulo">${esc(ROTULO_DO_GRUPO[grupo] || grupo)}</h3></div>
    <div class="ac-ind-ladrilhos">${aparecem.map((e) => {
      const lad = ladrilhoHtml(e.chave, d, ctx);
      if (grupo !== 'valuation' || e.chave !== 'pl') return lad;
      const ano = Number(String(d.dataPreco || new Date().toISOString()).slice(0, 4));
      return lad + ladrilhoProjetado(ano, d) + ladrilhoProjetado(ano + 1, d);
    }).join('')}</div>
    <div class="ac-ind-hist" hidden></div>
  </section>`;
}

// ===========================================================================
// Tabela de histórico: indicadores nas linhas, Atual e os exercícios nas colunas
// ===========================================================================

const LINHAS_A_VISTA = 8;
const ANOS_DA_TABELA = { '5A': 5, '10A': 10 };

/*
 * Valor de cada exercício, só com o que a resposta já traz: o campo do
 * indicador em `ficha.historico.anual` (por ano fiscal) e, para os múltiplos
 * de preço, o último mês do ano em `ficha.multiplosNoTempo`, que já usa a
 * demonstração publicável naquela data. O DY do ano é o de `ficha.dyPorAno`,
 * sem o ano corrente, que ainda está pela metade e é o "Atual".
 */
function historicoPorAno(d, chave, anoAtual) {
  const e = indicador(chave);
  const ficha = d.ficha || {};
  const porAno = new Map();
  if (e.historico) {
    for (const p of ficha.historico?.anual || []) {
      const v = p?.[e.historico];
      if (fin(v) && p.fim) porAno.set(Number(String(p.fim).slice(0, 4)), v);
    }
  }
  if (chave === 'dy' && Array.isArray(ficha.dyPorAno)) {
    for (const a of ficha.dyPorAno) if (fin(a?.dy) && !a.parcial && a.ano < anoAtual) porAno.set(a.ano, a.dy);
  } else if (e.noTempo && !porAno.size) {
    const nt = ficha.multiplosNoTempo;
    const serie = nt?.[e.noTempo] || [];
    (nt?.datas || []).forEach((dt, i) => {
      const ano = Number(String(dt).slice(0, 4));
      // Datas em ordem: o último ponto do ano vence.
      if (ano < anoAtual && fin(serie[i])) porAno.set(ano, serie[i]);
    });
  }
  return porAno;
}

function dadosDaTabela(d) {
  const linha = d.linha;
  const anoAtual = Number(String(d.dataPreco || new Date().toISOString()).slice(0, 4));
  const linhas = [];
  const anos = new Set();
  for (const g of GRUPOS.filter((x) => x.fundamentos)) {
    for (const e of aparecemNoGrupo(g.id, linha)) {
      const porAno = historicoPorAno(d, e.chave, anoAtual);
      if (!porAno.size) continue;
      for (const a of porAno.keys()) anos.add(a);
      linhas.push({ chave: e.chave, porAno, grafico: temSerie(d, e.chave) });
    }
  }
  return { linhas, anos: [...anos].sort((a, b) => b - a) };
}

function tabelaHistoricoHtml(d) {
  const { linhas, anos } = dadosDaTabela(d);
  if (!linhas.length || !anos.length) return '';
  const linha = d.linha;
  const motivos = d.ficha?.motivos || null;
  const cabeAnos = (n) => anos.length > (n === 10 ? 5 : 0);
  const periodos = Object.entries(ANOS_DA_TABELA).map(([id, n]) => `<button type="button" data-ac-ind-anos="${id}"${cabeAnos(n) ? '' : ` disabled title="o histórico tem ${anos.length} exercícios"`}>${id}</button>`).join('');
  const corpo = linhas.map((l, i) => {
    const e = indicador(l.chave);
    const celulas = anos.map((a, j) => `<td data-ac-ind-col="${j}">${fin(l.porAno.get(a)) ? `<span class="num">${formatarIndicador(l.chave, l.porAno.get(a))}</span>` : '<span class="ac-traco">–</span>'}</td>`).join('');
    return `<tr${i >= LINHAS_A_VISTA ? ' data-ac-ind-extra' : ''}>
      <th scope="row" class="txt"><span class="ac-ind-tab-rot">${l.grafico
    ? `<button type="button" class="ac-ind-graf" data-ac-ind="${esc(l.chave)}" data-ac-ind-da-tabela aria-label="Histórico de ${esc(e.rotulo)}" title="Histórico de ${esc(e.rotulo)}">${ICONE_GRAFICO}</button>`
    : '<span class="ac-ind-graf-vazio" aria-hidden="true"></span>'}<span title="${esc(e.explicacao)}">${esc(rotuloDoIndicador(l.chave, linha))}</span></span></th>
      <td class="ac-ind-atual">${indicadorHtml(l.chave, valorDaLinha(linha, l.chave), { linha, motivos })}</td>
      ${celulas}
    </tr>`;
  }).join('');
  const sobra = linhas.length - LINHAS_A_VISTA;
  return `<section class="cartao ac-ind-tab" data-ac-ind-tab>
    <div class="cartao-cabeca ac-ind-tab-cabeca">
      <div class="ac-vg-titulo"><h3 class="ac-ind-titulo">Histórico dos indicadores</h3>
        <span class="rotulo">Atual: 12 meses. Anos: exercício fiscal; múltiplos de preço no último mês do ano.</span></div>
      <div class="segmento" role="group" aria-label="Anos da tabela">${periodos}</div>
    </div>
    <div class="ac-ind-tab-caixa${sobra > 0 ? ' recolhida' : ''}">
      <div class="tabela-envolve ac-ind-tab-rola"><table class="tabela sem-cartoes ac-ind-tab-tabela">
        <thead><tr><th class="txt" scope="col">Indicador</th><th scope="col">Atual</th>${anos.map((a, j) => `<th scope="col" data-ac-ind-col="${j}">${a}</th>`).join('')}</tr></thead>
        <tbody>${corpo}</tbody>
      </table></div>
      ${sobra > 0 ? '<div class="ac-ind-tab-degrade" aria-hidden="true"></div>' : ''}
    </div>
    ${sobra > 0 ? `<button type="button" class="ac-ind-tab-mais" data-ac-ind-mais aria-expanded="false"
      data-mais="Mostrar todos os ${linhas.length} indicadores" data-menos="Mostrar menos">Mostrar todos os ${linhas.length} indicadores</button>` : ''}
  </section>`;
}

const mesmoDy = (linha) => {
  const a = linha?.indicadores?.dy;
  const b = linha?.indicadores?.dyComRestituicao;
  return !fin(b) || (fin(a) && Math.abs(a - b) < 1e-9);
};

/*
 * O que não se aplica a financeira vira uma linha só no topo, e não um recado
 * no pé de cada grupo (eram cinco no Itaú). O porquê de cada um fica no hover.
 */
function foraDaGrade(linha) {
  const fora = GRUPOS_DA_ABA.flatMap((g) => doGrupo(g)).filter((e) => !aplicavel(e.chave, linha));
  if (!fora.length) return '';
  const lista = fora.map((e) => `<span title="${esc(e.motivoFinanceira || 'não se aplica a financeira')}">${esc(e.rotulo)}</span>`).join(', ');
  return recado(`Não se aplicam a financeira: ${lista}.`, { html: true });
}

// ===========================================================================
// Aba
// ===========================================================================

export default {
  id: 'indicadores',
  rotulo: 'Indicadores',

  // BDR, ETF e emissor de fora não têm demonstração na CVM: a aba não teria um número.
  disponivel: (d) => !!(d?.linha?.temFundamentos && d.linha.indicadores),

  html(d, ctx) {
    const linha = d.linha;
    const base = baseDosIndicadores(linha);
    const lucro = linha.baseDoLucro === 'controladores' ? 'lucro dos controladores' : linha.baseDoLucro ? `lucro ${linha.baseDoLucro}` : '';
    const grupo = ctx.grupo;
    const resumo = [
      base && `Base: ${base}${lucro ? `, ${lucro}` : ''}.`,
      grupo && `Mediana e percentil contra o ${esc(grupo.nivel)} <a href="${esc(grupo.link || '#/setores')}">${esc(grupo.nome)}</a>${fin(grupo.empresas) ? `, ${grupo.empresas} empresas` : ''}; percentil 100 é o melhor do grupo.`,
    ].filter(Boolean).join(' ');
    return `<div class="ac-ind">
      <div class="ac-ind-topo">${recado(resumo, { html: true })}${foraDaGrade(linha)}</div>
      <div class="ac-ind-grade">${GRUPOS_DA_ABA.map((g) => grupoHtml(g, d, ctx)).join('')}</div>
      ${tabelaHistoricoHtml(d)}
    </div>`;
  },

  montar(raiz, d, ctx) {
    // Um painel de histórico por grupo, com um indicador aberto por vez.
    const abertos = new Map();
    const onde = ctx.grupo?.nivel || 'setor';

    const marcar = (chave, aberto) => {
      for (const b of raiz.querySelectorAll(`[data-ac-ind="${chave}"]`)) b.setAttribute('aria-expanded', String(aberto));
      raiz.querySelector(`[data-ac-ind-lad="${chave}"]`)?.classList.toggle('aberto', aberto);
    };

    const fechar = (caixa) => {
      const atual = abertos.get(caixa);
      if (!atual) return;
      try { atual.limpar?.(); } catch { /* ok */ }
      marcar(atual.chave, false);
      abertos.delete(caixa);
      caixa.hidden = true;
      caixa.replaceChildren();
    };

    const abrir = (chave, caixa) => {
      const e = indicador(chave);
      const serie = serieHistorica(d, chave, { modo: 'anual', preferir: 'anual' });
      if (!serie) return;
      /*
       * Os exercícios param no último ano fechado (2025), mas o ladrilho mostra os 12 meses mais
       * recentes: sem este ponto o gráfico terminava num número diferente do que está escrito acima
       * dele. Entra só quando a base é de 12 meses e termina depois do último exercício.
       */
      const base = d.linha?.baseIndicadores;
      const atual = valorDaLinha(d.linha, chave);
      const ultimoFim = serie.datas?.[serie.datas.length - 1];
      let comDoze = false;
      if (serie.tipo !== 'mensal' && base?.tipo === '12 meses' && base.fim && (!ultimoFim || base.fim > ultimoFim) && fin(atual)) {
        serie.rotulos = [...serie.rotulos, `12m ${fmt.mesAno(base.fim)}`];
        serie.datas = [...serie.datas, base.fim];
        serie.valores = [...serie.valores, atual];
        serie.estimados = [...serie.estimados, false];
        comDoze = true;
      }
      fechar(caixa);
      caixa.hidden = false;
      marcar(chave, true);

      const mensal = serie.tipo === 'mensal';
      const mediana = e.mediana ? medianaDe(d.setor, chave) : null;
      const estimado = serie.estimados.some(Boolean);
      const premissa = mensal ? d.ficha?.multiplosNoTempo?.premissa || '' : '';
      caixa.innerHTML = `<div class="ac-ind-hist-cab">
          <div class="ac-ind-hist-tit"><b>${esc(e.rotulo)}</b>
            <span>${mensal ? 'mês a mês, com o preço de cada mês e a demonstração já publicada naquela data' : comDoze ? `por exercício, ${serie.rotulos[0]} a ${serie.rotulos[serie.rotulos.length - 2]}, e os 12 meses até ${fmt.data(base.fim)}` : `por exercício, ${serie.rotulos[0]} a ${serie.rotulos[serie.rotulos.length - 1]}`}</span>
            ${premissa ? ajudaHtml(premissa, 'premissa') : ''}</div>
          <button type="button" class="btn btn-p btn-fantasma ac-ind-hist-fechar" data-ac-ind-fechar aria-label="Fechar o histórico">Fechar</button>
        </div>
        <div class="ac-ind-hist-grafico"></div>
        ${estimado ? recado('Ponto contornado: exercício com capex ou dividendos pagos somados de linhas de texto livre da DFC, marcado como estimado.') : ''}`;
      const limpar = linhasMultiplas(caixa.querySelector('.ac-ind-hist-grafico'), {
        rotulos: serie.rotulos,
        series: [{ nome: e.rotulo, valores: serie.valores, cor: 'var(--brand-vivo)' }],
        altura: 190,
        formatar: (v) => formatarIndicador(chave, v),
        formatarEixo: (v) => formatarIndicador(chave, v, { sinal: false }),
        referencias: fin(mediana) ? [{ valor: mediana, rotulo: `mediana do ${onde} hoje` }] : [],
        estimados: serie.estimados,
        pontos: !mensal,
      });
      abertos.set(caixa, { chave, limpar });
    };

    const alternar = (botao) => {
      const chave = botao.dataset.acInd;
      const ladrilho = raiz.querySelector(`[data-ac-ind-lad="${chave}"]`);
      const caixa = ladrilho?.closest('.ac-ind-grupo')?.querySelector('.ac-ind-hist');
      if (!caixa) return;
      if (abertos.get(caixa)?.chave === chave) { fechar(caixa); return; }
      abrir(chave, caixa);
      // Da tabela, o gráfico abre no grupo, lá em cima: a tela vai até ele.
      if (botao.hasAttribute('data-ac-ind-da-tabela')) caixa.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    // ---- Tabela: janela de anos e lista recolhida.
    const tabela = raiz.querySelector('[data-ac-ind-tab]');
    const aplicarAnos = (id) => {
      if (!tabela) return;
      const botoes = [...tabela.querySelectorAll('[data-ac-ind-anos]')];
      const valido = botoes.find((b) => b.dataset.acIndAnos === id && !b.disabled) || botoes[0];
      const n = ANOS_DA_TABELA[valido.dataset.acIndAnos];
      for (const b of botoes) b.classList.toggle('ativo', b === valido);
      for (const c of tabela.querySelectorAll('[data-ac-ind-col]')) c.hidden = Number(c.dataset.acIndCol) >= n;
    };
    aplicarAnos(lerPreferencia('indicadores.anos', '5A'));

    const aoClicar = (ev) => {
      if (ev.target.closest('a')) return;
      const fecharBotao = ev.target.closest('[data-ac-ind-fechar]');
      if (fecharBotao && raiz.contains(fecharBotao)) { fechar(fecharBotao.closest('.ac-ind-hist')); return; }
      const botao = ev.target.closest('[data-ac-ind]');
      if (botao && raiz.contains(botao)) { alternar(botao); return; }
      const anos = ev.target.closest('[data-ac-ind-anos]');
      if (anos && !anos.disabled && raiz.contains(anos)) {
        gravarPreferencia('indicadores.anos', anos.dataset.acIndAnos);
        aplicarAnos(anos.dataset.acIndAnos);
        return;
      }
      const mais = ev.target.closest('[data-ac-ind-mais]');
      if (mais && raiz.contains(mais)) {
        const abrirLista = mais.getAttribute('aria-expanded') !== 'true';
        mais.setAttribute('aria-expanded', String(abrirLista));
        mais.textContent = abrirLista ? mais.dataset.menos : mais.dataset.mais;
        tabela.querySelector('.ac-ind-tab-caixa')?.classList.toggle('recolhida', !abrirLista);
      }
    };
    raiz.addEventListener('click', aoClicar);
    const limparAjudas = ligarAjudas(raiz);

    return () => {
      raiz.removeEventListener('click', aoClicar);
      limparAjudas();
      for (const caixa of [...abertos.keys()]) fechar(caixa);
    };
  },
};
