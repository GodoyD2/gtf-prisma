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
import { recado } from './comum.js';
import {
  GRUPOS, doGrupo, indicador, valorDaLinha, aplicavel, medianaDe, percentilDe, contraMediana,
  indicadorHtml, rotuloHtml, formatarIndicador, serieHistorica, classeContraMediana,
} from './catalogo.js';
import { barraPercentil, linhasMultiplas } from './graficos.js';
import { marcaDeDistorcao } from './aba-visao.js';

const fin = Number.isFinite;

// Os seis grupos da análise e, no fim, as bases de cálculo: é contra elas que se confere um múltiplo.
const GRUPOS_DA_ABA = [...GRUPOS.filter((g) => g.fundamentos).map((g) => g.id), 'bases'];
const ROTULO_DO_GRUPO = Object.fromEntries(GRUPOS.map((g) => [g.id, g.rotulo]));

function baseDosIndicadores(linha) {
  const b = linha?.baseIndicadores;
  if (!b?.fim) return '';
  return b.tipo === '12 meses' ? `12 meses até ${fmt.data(b.fim)}` : `exercício de ${String(b.fim).slice(0, 4)}`;
}

const idDaLinha = (chave) => `ac-ind-h-${chave}`;

function linhaHtml(chave, d, ctx) {
  const e = indicador(chave);
  const linha = d.linha;
  const v = valorDaLinha(linha, chave);
  const motivos = d.ficha?.motivos || null;
  const onde = ctx.grupo?.nivel || 'setor';

  /*
   * Mediana e percentil só aparecem onde existem por construção. Indicador
   * sem mediana no servidor (LPA, valor da firma) fica com a célula vazia,
   * que é "não se compara"; traço é para o número que deveria existir e não
   * existe, com o motivo no hover.
   */
  let mediana = '';
  let tomDoValor = '';
  if (e.mediana) {
    const m = medianaDe(d.setor, chave);
    if (fin(m)) {
      const comp = contraMediana(chave, v, m);
      tomDoValor = classeContraMediana(chave, v, m);
      const leitura = comp ? (comp.rel === 'em linha' ? `em linha com a mediana do ${onde}` : `${comp.rel} da mediana do ${onde}`) : `mediana do ${onde}`;
      mediana = `<span class="num" title="${esc(leitura)}">${formatarIndicador(chave, m)}</span>`;
    } else {
      mediana = `<span class="ac-traco" title="${esc(`sem mediana: o ${onde} não tem três empresas com o número`)}">–</span>`;
    }
  }
  const p = e.percentil ? percentilDe(linha, chave, 'setor') : null;
  const percentil = e.percentil
    ? barraPercentil(p, { titulo: `percentil ${fin(p) ? fmt.numero(p, 0) : '–'} no ${onde} (100 = melhor${e.menorEhMelhor ? ', o menor valor' : ''})` })
    : '';

  const serie = serieHistorica(d, chave, { modo: 'anual', preferir: 'anual' });
  const temHistorico = !!serie && serie.valores.filter(fin).length >= 2;
  const miolo = `<span class="ac-ind-rot">${rotuloHtml(chave, linha)}${temHistorico ? '<span class="ac-ind-seta" aria-hidden="true"></span>' : ''}</span>
    <span class="ac-ind-val${tomDoValor ? ` ${tomDoValor}` : ''}">${indicadorHtml(chave, v, { linha, motivos })}${marcaDeDistorcao(linha, chave)}</span>
    <span class="ac-ind-med">${mediana}</span>
    <span class="ac-ind-pct">${percentil}</span>`;

  if (!temHistorico) return `<div class="ac-ind-linha"><div class="ac-ind-celulas">${miolo}</div></div>`;
  return `<div class="ac-ind-linha">
    <div class="ac-ind-celulas ac-ind-abre" role="button" tabindex="0" data-ac-ind="${esc(chave)}"
      aria-expanded="false" aria-controls="${idDaLinha(chave)}" title="Ver o histórico de ${esc(e.rotulo)}">${miolo}</div>
    <div class="ac-ind-hist" id="${idDaLinha(chave)}" hidden></div>
  </div>`;
}

function grupoHtml(grupo, d, ctx) {
  const linha = d.linha;
  const entradas = doGrupo(grupo);
  // DY com restituição só aparece quando difere do DY: igual em quase todas, era uma linha repetida.
  const aparecem = entradas.filter((e) => aplicavel(e.chave, linha) && !(e.chave === 'dyComRestituicao' && mesmoDy(linha)));
  if (!aparecem.length) return '';
  const comparaAlgum = aparecem.some((e) => e.mediana || e.percentil);
  const onde = ctx.grupo?.nivel || 'setor';

  return `<section class="cartao ac-ind-grupo">
    <div class="cartao-cabeca"><h3>${esc(ROTULO_DO_GRUPO[grupo] || grupo)}</h3></div>
    ${aparecem.length ? `<div class="ac-ind-lista">
      <div class="ac-ind-cab" aria-hidden="true">
        <span>Indicador</span><span>Valor</span><span>${comparaAlgum ? `Mediana do ${esc(onde)}` : ''}</span><span>${comparaAlgum ? `Percentil no ${esc(onde)}` : ''}</span>
      </div>
      ${aparecem.map((e) => linhaHtml(e.chave, d, ctx)).join('')}
    </div>` : ''}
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
    </div>`;
  },

  montar(raiz, d, ctx) {
    const abertos = new Map();
    const onde = ctx.grupo?.nivel || 'setor';

    const fechar = (chave, botao, caixa) => {
      abertos.get(chave)?.();
      abertos.delete(chave);
      botao.setAttribute('aria-expanded', 'false');
      botao.classList.remove('aberto');
      caixa.hidden = true;
      caixa.replaceChildren();
    };

    const abrir = (chave, botao, caixa) => {
      const e = indicador(chave);
      const serie = serieHistorica(d, chave, { modo: 'anual', preferir: 'anual' });
      if (!serie) return;
      botao.setAttribute('aria-expanded', 'true');
      botao.classList.add('aberto');
      caixa.hidden = false;

      const mensal = serie.tipo === 'mensal';
      const mediana = e.mediana ? medianaDe(d.setor, chave) : null;
      const estimado = serie.estimados.some(Boolean);
      const premissa = mensal ? d.ficha?.multiplosNoTempo?.premissa || '' : '';
      caixa.innerHTML = `<div class="ac-ind-hist-cab">
          <span>${mensal ? 'Mês a mês, com o preço de cada mês e a demonstração já publicada naquela data' : `Por exercício, ${serie.rotulos[0]} a ${serie.rotulos[serie.rotulos.length - 1]}`}</span>
          ${premissa ? `<span class="ac-rotulo-ind" title="${esc(premissa)}">premissa</span>` : ''}
        </div>
        <div class="ac-ind-hist-grafico"></div>
        ${estimado ? recado('Ponto contornado: exercício com capex ou dividendos pagos somados de linhas de texto livre da DFC, marcado como estimado.') : ''}`;
      const limpar = linhasMultiplas(caixa.querySelector('.ac-ind-hist-grafico'), {
        rotulos: serie.rotulos,
        series: [{ nome: e.rotulo, valores: serie.valores, cor: 'var(--brand-vivo)' }],
        altura: 170,
        formatar: (v) => formatarIndicador(chave, v),
        formatarEixo: (v) => formatarIndicador(chave, v, { sinal: false }),
        referencias: fin(mediana) ? [{ valor: mediana, rotulo: `mediana do ${onde} hoje` }] : [],
        estimados: serie.estimados,
        pontos: !mensal,
      });
      abertos.set(chave, limpar);
    };

    const alternar = (botao) => {
      const chave = botao.dataset.acInd;
      const caixa = raiz.querySelector(`#${idDaLinha(chave)}`);
      if (!caixa) return;
      if (abertos.has(chave)) fechar(chave, botao, caixa);
      else abrir(chave, botao, caixa);
    };

    const aoClicar = (ev) => {
      // Link dentro do rótulo (não há hoje) e seleção de texto não devem abrir o gráfico.
      if (ev.target.closest('a')) return;
      const botao = ev.target.closest('[data-ac-ind]');
      if (botao && raiz.contains(botao)) alternar(botao);
    };
    const aoTeclar = (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const botao = ev.target.closest('[data-ac-ind]');
      if (!botao || !raiz.contains(botao)) return;
      ev.preventDefault();
      alternar(botao);
    };
    raiz.addEventListener('click', aoClicar);
    raiz.addEventListener('keydown', aoTeclar);

    return () => {
      raiz.removeEventListener('click', aoClicar);
      raiz.removeEventListener('keydown', aoTeclar);
      for (const limpar of abertos.values()) { try { limpar?.(); } catch { /* ok */ } }
      abertos.clear();
    };
  },
};
