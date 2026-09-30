// Aba Qualidade da página da empresa: os scores e os fatores.
//
// Piotroski diz se o balanço melhorou de um ano para o outro, o Z'' de Altman
// se a empresa está perto do aperto financeiro e a Fórmula Mágica se ela é
// boa e barata ao mesmo tempo. Os três chegam prontos do servidor; aqui cada
// um aparece com o que o compõe, porque "6 de 8" só serve a quem vê quais
// critérios falharam. Critério cumprido fica discreto e o que falhou aparece:
// regra cumprida não é informação.

import * as fmt from '../fmt.js';
import { esc } from '../ui.js';
import { recado, traco } from './comum.js';
import { FATORES, indicador, indicadorHtml, rotuloHtml, motivoNulo } from './catalogo.js';
import { barraPercentil } from './graficos.js';

const fin = Number.isFinite;

// ===========================================================================
// Piotroski
// ===========================================================================

/*
 * Cada critério tem a sua unidade. ROA é fração; os "maior que no ano
 * anterior" de margem e alavancagem são diferença de frações, que se lê em
 * pontos percentuais; liquidez e giro são diferença de razão (vezes); caixa
 * e accrual são reais.
 */
const pontosPercentuais = (v) => `${v > 0 ? '+' : ''}${fmt.numero(v * 100, 1)} p.p.`;
const deltaRazao = (v) => `${v > 0 ? '+' : ''}${fmt.numero(v, 2)}`;
const FORMATO_DO_CRITERIO = {
  roa: (v) => fmt.pct(v, 1, false),
  fco: (v) => fmt.moedaCurta(v),
  deltaRoa: pontosPercentuais,
  accrual: (v) => fmt.moedaCurta(v),
  alavancagem: pontosPercentuais,
  liquidez: deltaRazao,
  margemBruta: pontosPercentuais,
  giro: deltaRazao,
};

const TITULO_DO_CRITERIO = {
  roa: 'lucro líquido consolidado sobre o ativo total do fim do exercício',
  fco: 'caixa líquido das atividades operacionais no exercício',
  deltaRoa: 'ROA do exercício menos o do anterior',
  accrual: 'caixa operacional menos lucro líquido: lucro que não virou caixa é o sinal ruim',
  alavancagem: 'dívida de longo prazo sobre o ativo, variação contra o exercício anterior (cair é bom)',
  liquidez: 'liquidez corrente do exercício menos a do anterior',
  emissao: 'a base não tem a quantidade de ações por exercício, e aumento de capital social não serve de substituto (capitalizar reserva aumenta o capital sem emitir ação)',
  margemBruta: 'margem bruta do exercício menos a do anterior',
  giro: 'receita sobre ativo total, variação contra o exercício anterior',
};

function cartaoPiotroski(d) {
  const p = d.ficha?.piotroski;
  const linha = d.linha;
  if (!p) {
    const motivo = d.ficha?.motivos?.piotroski
      || 'precisa de dois exercícios seguidos na CVM, no plano industrial, com pelo menos cinco critérios avaliáveis';
    return `<section class="cartao ac-ql-piotroski">
      <div class="cartao-cabeca"><h3>${rotuloHtml('piotroski')}</h3></div>
      <div class="cartao-corpo ac-ql-heroi">${traco(motivo)}<span class="ac-ql-nota">${esc(motivo)}</span></div>
    </section>`;
  }
  const pctl = linha?.percentisMercado?.piotroski;
  const criterios = (p.criterios || []).map((c) => {
    const formatar = FORMATO_DO_CRITERIO[c.id];
    const valor = fin(c.valor) && formatar ? `<span class="num">${formatar(c.valor)}</span>` : traco(TITULO_DO_CRITERIO[c.id] || 'sem dado para avaliar');
    let estado;
    if (c.ok === true) estado = '<span class="ac-ql-ok">cumpre</span>';
    else if (c.ok === false) estado = '<span class="ac-ql-falha">não cumpre</span>';
    else estado = `<span class="ac-ql-sem" title="${esc(`fora da conta: ${TITULO_DO_CRITERIO[c.id] || 'sem dado para avaliar'}`)}">sem avaliação</span>`;
    return `<li class="ac-ql-crit${c.ok === false ? ' ac-ql-crit-falha' : ''}">
      <span class="ac-ql-crit-rot" title="${esc(TITULO_DO_CRITERIO[c.id] || '')}">${esc(c.rotulo)}</span>
      <span class="ac-ql-crit-val">${valor}</span>
      <span class="ac-ql-crit-est">${estado}</span>
    </li>`;
  }).join('');
  const fora = (p.criterios || []).filter((c) => c.ok === null).length;

  return `<section class="cartao ac-ql-piotroski">
    <div class="cartao-cabeca">
      <div class="ac-ql-titulo"><h3>${rotuloHtml('piotroski')}</h3><span class="rotulo">exercício de ${esc(p.exercicio)} contra ${esc(Number(p.exercicio) - 1)}</span></div>
    </div>
    <div class="cartao-corpo">
      <div class="ac-ql-heroi">
        <span class="ac-ql-heroi-valor num">${fmt.numero(p.pontos, 0)}<small> de ${fmt.numero(p.maximo, 0)}</small></span>
        <span class="ac-ql-nota">${fora ? `critérios avaliáveis; ${fora === 1 ? 'um fica' : `${fora} ficam`} fora da conta` : 'critérios cumpridos'}</span>
        ${fin(pctl) ? `<div class="ac-ql-pctl"><span class="ac-ql-nota">no mercado</span>${barraPercentil(pctl, { titulo: `percentil ${fmt.numero(pctl, 0)} do mercado no Piotroski` })}</div>` : ''}
      </div>
      <ul class="ac-ql-criterios">${criterios}</ul>
    </div>
  </section>`;
}

// ===========================================================================
// Altman Z''
// ===========================================================================

// Z'' para empresa não manufatureira: pesos e cortes da versão de 1995, os mesmos do servidor.
const PESOS_ALTMAN = { x1: 6.56, x2: 3.26, x3: 6.72, x4: 1.05 };
const CORTE_RISCO = 1.1;
const CORTE_SEGURO = 2.6;
const ROTULO_DA_ZONA = { segura: 'zona segura', cinzenta: 'zona cinzenta', risco: 'zona de risco' };

// Régua de -1 a 5: cobre as duas zonas com folga, e o que passa disso encosta na ponta.
const REGUA = { min: -1, max: 5 };
const naRegua = (z) => ((Math.max(REGUA.min, Math.min(REGUA.max, z)) - REGUA.min) / (REGUA.max - REGUA.min)) * 100;

function cartaoAltman(d) {
  const a = d.ficha?.altman;
  if (!a || !fin(a.z)) {
    const motivo = d.ficha?.motivos?.altman || 'sem balanço completo do último exercício (capital de giro, reservas, EBIT e patrimônio)';
    return `<section class="cartao ac-ql-altman">
      <div class="cartao-cabeca"><h3>${rotuloHtml('altman')}</h3></div>
      <div class="cartao-corpo ac-ql-heroi">${traco(motivo)}<span class="ac-ql-nota">${esc(motivo)}</span></div>
    </section>`;
  }
  const c = a.componentes || {};
  const baseX2 = c.baseX2 ? `${c.baseX2} sobre o ativo total` : 'lucros retidos sobre o ativo total';
  const componentes = [
    ['x1', 'X1', 'capital de giro sobre o ativo total'],
    ['x2', 'X2', baseX2],
    ['x3', 'X3', 'EBIT sobre o ativo total'],
    ['x4', 'X4', 'patrimônio líquido sobre o passivo total'],
  ].map(([chave, rotulo, texto]) => {
    const v = c[chave];
    // Contribuição = peso × componente: a soma das quatro é o Z, e mostra o que puxa o número.
    const contribuicao = fin(v) ? PESOS_ALTMAN[chave] * v : null;
    return `<tr>
      <td class="txt"><b>${rotulo}</b> <span class="mudo-2">${esc(texto)}</span></td>
      <td>${fin(v) ? fmt.pct(v, 1, false) : traco('sem dado')}</td>
      <td class="mudo-2">× ${fmt.numero(PESOS_ALTMAN[chave], 2)}</td>
      <td class="${fin(contribuicao) && contribuicao < 0 ? 'baixa' : ''}">${fin(contribuicao) ? fmt.numero(contribuicao, 2) : traco('sem dado')}</td>
    </tr>`;
  }).join('');
  const zona = ROTULO_DA_ZONA[a.zona] ? a.zona : null;

  return `<section class="cartao ac-ql-altman">
    <div class="cartao-cabeca">
      <div class="ac-ql-titulo"><h3>${rotuloHtml('altman')}</h3><span class="rotulo">${a.exercicio ? `exercício de ${esc(a.exercicio)}` : ''}</span></div>
    </div>
    <div class="cartao-corpo">
      <div class="ac-ql-heroi ac-ql-heroi-linha">
        <span class="ac-ql-heroi-valor num">${fmt.numero(a.z, 2)}</span>
        ${zona ? `<span class="ac-ql-zona ac-ql-zona-${zona}">${ROTULO_DA_ZONA[zona]}</span>` : ''}
      </div>
      <div class="ac-ql-regua" title="${esc(`abaixo de ${fmt.numero(CORTE_RISCO, 1)}: risco; de ${fmt.numero(CORTE_RISCO, 1)} a ${fmt.numero(CORTE_SEGURO, 1)}: cinzenta; acima de ${fmt.numero(CORTE_SEGURO, 1)}: segura`)}">
        <span class="ac-ql-regua-faixa ac-ql-regua-risco" style="width:${naRegua(CORTE_RISCO).toFixed(1)}%"></span>
        <span class="ac-ql-regua-faixa ac-ql-regua-cinza" style="left:${naRegua(CORTE_RISCO).toFixed(1)}%;width:${(naRegua(CORTE_SEGURO) - naRegua(CORTE_RISCO)).toFixed(1)}%"></span>
        <span class="ac-ql-regua-faixa ac-ql-regua-segura" style="left:${naRegua(CORTE_SEGURO).toFixed(1)}%;right:0"></span>
        <i style="left:${naRegua(a.z).toFixed(1)}%"></i>
      </div>
      <div class="ac-ql-regua-cortes num" aria-hidden="true">
        <span style="left:${naRegua(CORTE_RISCO).toFixed(1)}%">${fmt.numero(CORTE_RISCO, 1)}</span>
        <span style="left:${naRegua(CORTE_SEGURO).toFixed(1)}%">${fmt.numero(CORTE_SEGURO, 1)}</span>
      </div>
    </div>
    <div class="tabela-envolve"><table class="tabela ac-ql-comp">
      <thead><tr><th class="txt">Componente</th><th>Valor</th><th>Peso</th><th>No Z</th></tr></thead>
      <tbody>${componentes}</tbody>
    </table></div>
  </section>`;
}

// ===========================================================================
// Fórmula Mágica
// ===========================================================================

function cartaoMagica(d) {
  const linha = d.linha;
  const s = linha?.scores || {};
  const motivos = d.ficha?.motivos || null;
  const rank = s.magicRank;
  return `<section class="cartao ac-ql-magica">
    <div class="cartao-cabeca">
      <div class="ac-ql-titulo"><h3>${rotuloHtml('magicRank')}</h3><span class="rotulo">Greenblatt, entre as ações líquidas</span></div>
    </div>
    <div class="cartao-corpo">
      <div class="ac-ql-heroi">
        ${fin(rank)
    ? `<span class="ac-ql-heroi-valor num">${fmt.numero(rank, 0)}º</span><span class="ac-ql-nota">posição no ranking; 1 é a melhor soma de barato e bom</span>`
    : `<span class="ac-ql-heroi-valor">${traco(motivoNulo('magicRank', { linha, motivos }))}</span><span class="ac-ql-nota">${esc(motivoNulo('magicRank', { linha, motivos }))}</span>`}
      </div>
      <div class="ac-ql-pares">
        <div><span class="kpi-rotulo">${rotuloHtml('ey')}</span><span class="ac-ql-par-valor">${indicadorHtml('ey', s.ey, { linha, motivos })}</span></div>
        <div><span class="kpi-rotulo">${rotuloHtml('roicG')}</span><span class="ac-ql-par-valor">${indicadorHtml('roicG', s.roicG, { linha, motivos })}</span></div>
      </div>
    </div>
  </section>`;
}

// ===========================================================================
// Fatores
// ===========================================================================

function cartaoFatores(d) {
  const fatores = d.linha?.fatores || {};
  const itens = FATORES.map((f) => {
    const v = fatores[f.chave];
    return `<div class="ac-ql-fator">
      <div class="ac-ql-fator-topo">
        <span class="ac-ql-fator-rot">${esc(f.rotulo)}</span>
        <span class="ac-ql-fator-val num">${fin(v) ? fmt.numero(v, 0) : traco('dados insuficientes para o fator')}</span>
      </div>
      ${barraPercentil(v, { titulo: `${f.rotulo}: percentil ${fin(v) ? fmt.numero(v, 0) : '–'} no mercado`, motivo: 'dados insuficientes para o fator' })}
      <p class="ac-ql-fator-texto">${esc((d.linha?.financeira ? f.explicacaoFinanceira : f.explicacao).replace(/^Percentil médio:\s*/, ''))}</p>
    </div>`;
  }).join('');
  return `<section class="cartao ac-ql-fatores">
    <div class="cartao-cabeca">
      <div class="ac-ql-titulo"><h3>Fatores</h3><span class="rotulo">percentil médio no mercado, 100 = melhor</span></div>
    </div>
    <div class="cartao-corpo"><div class="ac-ql-fatores-grade">${itens}</div></div>
  </section>`;
}

// ===========================================================================
// Aba
// ===========================================================================

export default {
  id: 'qualidade',
  rotulo: 'Qualidade',

  // Os scores saem das demonstrações da CVM: BDR e ETF não têm o que mostrar aqui.
  disponivel: (d) => !!d?.linha?.temFundamentos,

  html(d) {
    const linha = d.linha;
    /*
     * Banco não tem capital de giro, EBIT nem imobilizado: os três scores
     * foram desenhados para empresa não financeira e ficariam como três
     * cartões de traço. Uma linha diz isso, e a aba fica com os fatores.
     */
    if (linha?.financeira) {
      const motivo = indicador('piotroski')?.motivoFinanceira || 'não se aplica a financeira';
      return `<div class="ac-ql">
        <div class="ac-ql-topo">${recado(`Piotroski, Altman Z'' e Fórmula Mágica ${motivo.replace(/^não se aplica/, 'não se aplicam')}.`)}</div>
        ${cartaoFatores(d)}
      </div>`;
    }
    return `<div class="ac-ql">
      <div class="grade g-2 alinha-topo ac-ql-scores">
        ${cartaoPiotroski(d)}
        <div class="ac-ql-coluna">${cartaoAltman(d)}${cartaoMagica(d)}</div>
      </div>
      ${cartaoFatores(d)}
    </div>`;
  },

  // Nada a desenhar depois do HTML: a aba é só texto e barras em CSS.
  montar: () => () => {},
};
