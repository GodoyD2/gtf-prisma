// Aba Valuation: quanto a empresa valeria por método, e quanto custa contra a
// própria história.
//
// O servidor entrega o preço justo de cada método pronto (`ficha.valuation`,
// de `valuation` em api/_indicadores.js). A conta é refeita aqui só para a
// premissa poder ser trocada na tela, e a fórmula é a MESMA, linha por linha:
// com as premissas padrão o número daqui bate com o do servidor. Mudou a
// fórmula lá, muda aqui junto; divergir em silêncio seria ter dois preços
// justos com o mesmo nome.

import * as fmt from '../fmt.js';
import { esc } from '../ui.js';
import { traco, recado, nomeSetor, baixarHistoricoLongo } from './comum.js';
import { indicador, formatarIndicador } from './catalogo.js';
import { campoDeFutebol, linhasMultiplas } from './graficos.js';

const fin = Number.isFinite;
const positivo = (x) => fin(x) && x > 0;

// ===========================================================================
// As fórmulas do servidor (api/_indicadores.js), repetidas sem mudança
// ===========================================================================

// `PREMISSAS_VALUATION` do servidor. O Gordon limita o g padrão (CAGR do lucro) a 5%.
export const PREMISSAS_DO_SERVIDOR = { grahamFator: 22.5, bazinTaxa: 0.06, bazinAnos: 3, gordonK: 0.12, gordonGMax: 0.05 };

const pad = (n) => String(n).padStart(2, '0');

/*
 * Mês corrido, não 30 dias, e o dia preso ao último do mês de destino: é o
 * `menosMeses` do servidor. A janela do Bazin é contada por ele, e uma janela
 * de 365 dias aqui já mudaria o provento de quem paga no fim do mês.
 */
export function menosMeses(iso, meses) {
  let m = Number(iso.slice(5, 7)) - 1 - meses;
  const a = Number(iso.slice(0, 4)) + Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  const ultimoDia = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return `${a}-${pad(m + 1)}-${pad(Math.min(Number(iso.slice(8, 10)), ultimoDia))}`;
}

/** Soma dos proventos por ação com data-com em (de, ate]. */
function somaProventos(proventos, de, ate) {
  let t = 0;
  for (const p of proventos || []) {
    if (!p || !fin(p.valor) || !p.dataCom) continue;
    if (p.dataCom > de && p.dataCom <= ate) t += p.valor;
  }
  return t;
}

/*
 * Subscrição não é provento (é o preço da subscrição) e restituição de
 * capital é devolução, não lucro distribuído: os dois ficam fora do Bazin e do
 * Gordon, como `ehRendimento` em api/_ativo-servico.js.
 */
const ehRendimento = (tipo) => !/SUBSCRI/.test(String(tipo || '')) && !/REST\s*CAP/.test(String(tipo || ''));

/**
 * O que a conta precisa, lido do corpo de /api/ativo?ticker=X.
 *
 * Os proventos são os do PAPEL PRINCIPAL, na escala de hoje (`valorAjustado`
 * quando houve desdobramento depois da data-com), que é exatamente a lista que
 * o universo passa ao `valuation`. LPA e VPA são por papel cotado, porque o
 * preço justo é comparado com a cotação desse papel.
 */
export function baseDoValuation(d) {
  const l = d?.linha || null;
  const v = l?.indicadores || {};
  const principal = l?.ticker || null;
  const tabela = Array.isArray(d?.ficha?.proventos) ? d.ficha.proventos : [];
  const doPrincipal = tabela.filter((p) => p && p.ticker === principal);
  /*
   * Lista vazia tem dois sentidos, e o servidor os separa: ação ou unit com
   * cotação e sem provento "não pagou" ([]); papel sem cotação, ou BDR e ETF,
   * que o Fundamentus não cobre, "não se sabe" (null). O motivo do Bazin muda
   * com isso.
   */
  const conhecido = !l?.semCotacao && (doPrincipal.length > 0 || ['acao', 'unit'].includes(l?.tipo));
  const proventos = conhecido
    ? doPrincipal
      .filter((p) => ehRendimento(p.tipo))
      .map((p) => ({ dataCom: p.dataCom, valor: fin(p.valorAjustado) ? p.valorAjustado : p.valor }))
    : null;
  const noTempo = d?.ficha?.multiplosNoTempo || null;
  const servidor = d?.ficha?.valuation || {};
  return {
    ticker: principal,
    preco: fin(l?.preco) ? l.preco : null,
    dataPreco: l?.dataPreco || d?.dataPreco || null,
    hoje: d?.dataPreco || l?.dataPreco || null,
    lpa: fin(v.lpaPapel) ? v.lpaPapel : v.lpa,
    vpa: fin(v.vpaPapel) ? v.vpaPapel : v.vpa,
    proventos,
    proventos12m: v.proventos12m,
    cagrLucro5: v.cagrLucro5,
    estatisticasPl: noTempo?.estatisticas?.pl || null,
    setor: d?.setor || null,
    consenso: servidor.consenso || null,
    faixaConsenso: d?.ativo?.consenso || null,
  };
}

/** Premissas padrão: as do servidor, e as que ele usou para esta empresa. */
export function premissasPadrao(base, servidor = {}) {
  const P = PREMISSAS_DO_SERVIDOR;
  const gPadrao = Math.max(0, Math.min(fin(base?.cagrLucro5) ? base.cagrLucro5 : 0, P.gordonGMax));
  const med = base?.setor?.medianas || {};
  return {
    grahamFator: P.grahamFator,
    bazinTaxa: servidor.bazin?.taxa ?? P.bazinTaxa,
    bazinAnos: servidor.bazin?.anos ?? P.bazinAnos,
    gordonK: servidor.gordon?.k ?? P.gordonK,
    gordonG: servidor.gordon?.g ?? gPadrao,
    historicoPl: base?.estatisticasPl?.media ?? servidor.historico?.plMedio ?? null,
    setorPl: fin(med.pl) ? med.pl : null,
    setorPvp: fin(med.pvp) ? med.pvp : null,
  };
}

/**
 * Preço justo por método, com as premissas dadas. Mesmas regras de
 * `valuation` no servidor: método cuja base não fecha sai nulo com o motivo.
 * Premissa fora do domínio (taxa zero, k menor que g) também sai nula, com o
 * motivo dito, em vez de virar preço infinito.
 */
export function calcularValuation(base, p) {
  const motivos = {};
  const avisos = [];
  const { lpa, vpa, proventos, hoje } = base;

  // Graham: √(fator × LPA × VPA). LPA ou VPA negativo não tem raiz com leitura.
  let graham = null;
  if (!fin(lpa) || !fin(vpa)) motivos.graham = 'sem LPA ou VPA';
  else if (lpa <= 0 || vpa <= 0) motivos.graham = 'LPA ou VPA negativo';
  else if (!positivo(p.grahamFator)) motivos.graham = 'fator precisa ser positivo';
  else graham = { preco: Math.sqrt(p.grahamFator * lpa * vpa), lpa, vpa, fator: p.grahamFator };

  /*
   * Bazin: provento médio de N anos / taxa. Os N anos são N janelas de 12
   * meses até hoje, e CADA uma precisa ter provento: quem pulou um ano não é
   * pagador constante, que é a premissa do método.
   */
  let bazin = null;
  let dpaMedio = null;
  const anos = Math.round(p.bazinAnos);
  if (!Array.isArray(proventos) || !hoje) motivos.bazin = 'sem base de proventos';
  else if (!(anos >= 1)) motivos.bazin = 'número de anos precisa ser ao menos 1';
  else {
    const porAno = [];
    for (let k = 0; k < anos; k++) porAno.push(somaProventos(proventos, menosMeses(hoje, 12 * (k + 1)), menosMeses(hoje, 12 * k)));
    if (porAno.some((x) => !(x > 0))) motivos.bazin = `sem proventos em cada um dos últimos ${anos} anos`;
    else {
      dpaMedio = porAno.reduce((a, b) => a + b, 0) / anos;
      if (!positivo(p.bazinTaxa)) motivos.bazin = 'taxa precisa ser positiva';
      else bazin = { preco: dpaMedio / p.bazinTaxa, dpaMedio, taxa: p.bazinTaxa, anos, porAno };
    }
  }

  /*
   * Gordon: D1 / (k - g). D0 é o provento de 12 meses; passando de 1,5 vez a
   * média do Bazin, há extraordinário dentro, e isso vira aviso em vez de ser
   * corrigido por palpite (a mesma regra do servidor).
   */
  let gordon = null;
  const d0 = fin(base.proventos12m) ? base.proventos12m
    : Array.isArray(proventos) && hoje ? somaProventos(proventos, menosMeses(hoje, 12), hoje) : null;
  if (!positivo(d0)) motivos.gordon = 'sem proventos nos últimos 12 meses';
  else if (!fin(p.gordonK) || !fin(p.gordonG)) motivos.gordon = 'premissa inválida';
  else if (!(p.gordonK > p.gordonG)) motivos.gordon = 'k precisa ser maior que g';
  else {
    const d1 = d0 * (1 + p.gordonG);
    gordon = { preco: d1 / (p.gordonK - p.gordonG), d0, d1, k: p.gordonK, g: p.gordonG };
    if (positivo(dpaMedio) && d0 > 1.5 * dpaMedio) avisos.push(`Proventos de 12 meses acima de 1,5 vez a média de ${anos} anos: Gordon inflado por provento extraordinário.`);
  }

  // Histórico: LPA × P/L médio da própria série de 5 anos (média harmônica no servidor).
  let historico = null;
  if (!positivo(lpa)) motivos.historico = 'LPA negativo ou ausente';
  else if (!positivo(p.historicoPl)) motivos.historico = p.historicoPl == null ? 'sem P/L médio de 5 anos' : 'P/L precisa ser positivo';
  else historico = { preco: lpa * p.historicoPl, plMedio: p.historicoPl };

  /*
   * Setorial: P/L e P/VP medianos do grupo aplicados ao LPA e ao VPA. Sai a
   * média dos dois que existirem, porque em banco manda o P/VP e em empresa de
   * ativo leve o P/L.
   */
  let setorial = null;
  const precoPl = positivo(lpa) && positivo(p.setorPl) ? lpa * p.setorPl : null;
  const precoPvp = positivo(vpa) && positivo(p.setorPvp) ? vpa * p.setorPvp : null;
  const setoriais = [precoPl, precoPvp].filter(fin);
  if (!setoriais.length) motivos.setorial = !base.setor ? 'sem grupo setorial' : 'LPA/VPA negativos ou grupo sem mediana';
  else setorial = { preco: setoriais.reduce((a, b) => a + b, 0) / setoriais.length, plMediano: p.setorPl, pvpMediano: p.setorPvp, precoPl, precoPvp };

  // Consenso: o preço-alvo mediano das casas, só em real. Não tem premissa a trocar.
  let consenso = null;
  const alvo = base.consenso?.preco ?? null;
  if (!positivo(alvo)) motivos.consenso = 'sem preço-alvo de research';
  else consenso = { preco: alvo, casas: base.consenso.casas ?? null };

  return { graham, bazin, gordon, historico, setorial, consenso, motivos, avisos };
}

// ===========================================================================
// Métodos na tela
// ===========================================================================

const METODOS = [
  {
    id: 'graham', rotulo: 'Graham', formula: '√(fator × LPA × VPA)',
    premissas: [{ chave: 'grahamFator', rotulo: 'Fator', tipo: 'x', min: 0.01, max: 1000 }],
  },
  {
    id: 'bazin', rotulo: 'Bazin', formula: 'provento médio por ação ÷ taxa mínima',
    premissas: [
      { chave: 'bazinTaxa', rotulo: 'Taxa', tipo: 'pct', min: 0.001, max: 0.99 },
      { chave: 'bazinAnos', rotulo: 'Anos', tipo: 'int', min: 1, max: 5 },
    ],
  },
  {
    id: 'gordon', rotulo: 'Gordon', formula: 'D1 ÷ (k − g), D1 = proventos de 12 meses × (1 + g)',
    premissas: [
      { chave: 'gordonK', rotulo: 'k', tipo: 'pct', min: 0.001, max: 0.99, titulo: 'retorno exigido ao ano' },
      { chave: 'gordonG', rotulo: 'g', tipo: 'pct', min: -0.5, max: 0.5, titulo: 'crescimento perpétuo dos proventos ao ano' },
    ],
  },
  {
    id: 'historico', rotulo: 'Histórico', formula: 'LPA × P/L médio de 5 anos',
    premissas: [{ chave: 'historicoPl', rotulo: 'P/L', tipo: 'x', min: 0.01, max: 1000 }],
  },
  {
    id: 'setorial', rotulo: 'Setorial', formula: 'média de LPA × P/L e VPA × P/VP medianos do grupo',
    premissas: [
      { chave: 'setorPl', rotulo: 'P/L', tipo: 'x', min: 0.01, max: 1000 },
      { chave: 'setorPvp', rotulo: 'P/VP', tipo: 'x', min: 0.01, max: 1000 },
    ],
  },
  { id: 'consenso', rotulo: 'Consenso', formula: 'preço-alvo mediano das casas, só alvos em real', premissas: [] },
];

const reais = (v) => fmt.moeda(v);
// Provento por ação tem quatro casas: R$ 0,2025 arredondado a R$ 0,20 já é outro número.
const reaisPorAcao = (v) => (fin(v) ? `R$ ${fmt.numero(v, 4)}` : '–');

/*
 * Faixa de cada método no gráfico: a sensibilidade à premissa, sempre dita
 * na dica. Bazin e Gordon com a taxa um ponto para cada lado, o histórico com
 * a banda de ±1 desvio do P/L, o setorial entre o preço pelo P/L e pelo P/VP,
 * o consenso entre o menor e o maior alvo. Graham não tem premissa de mercado
 * para variar e fica só com o ponto.
 */
function faixaDe(id, r, base) {
  if (!r) return {};
  if (id === 'bazin') {
    const alto = r.taxa - 0.01;
    return {
      min: r.dpaMedio / (r.taxa + 0.01),
      max: alto > 0 ? r.dpaMedio / alto : null,
      nota: alto > 0 ? `Faixa: taxa de ${fmt.pct(r.taxa + 0.01, 1, false)} a ${fmt.pct(alto, 1, false)}.` : `Faixa: taxa de ${fmt.pct(r.taxa + 0.01, 1, false)} para baixo.`,
    };
  }
  if (id === 'gordon') {
    const kAlto = r.k - 0.01;
    return {
      min: r.d1 / (r.k + 0.01 - r.g),
      max: kAlto > r.g ? r.d1 / (kAlto - r.g) : null,
      nota: kAlto > r.g
        ? `Faixa: k de ${fmt.pct(r.k + 0.01, 1, false)} a ${fmt.pct(kAlto, 1, false)}, com g de ${fmt.pct(r.g, 1, false)}.`
        : `Faixa: k de ${fmt.pct(r.k + 0.01, 1, false)} para baixo, com g de ${fmt.pct(r.g, 1, false)}.`,
    };
  }
  if (id === 'historico') {
    const banda = base.estatisticasPl?.banda;
    if (!banda || !positivo(banda.inferior)) return {};
    const { lpa } = base;
    return {
      min: lpa * banda.inferior,
      max: positivo(banda.superior) ? lpa * banda.superior : null,
      nota: `Faixa: P/L de ±1 desvio da própria história (${formatarIndicador('pl', banda.inferior)} a ${positivo(banda.superior) ? formatarIndicador('pl', banda.superior) : 'sem teto'}).`,
    };
  }
  if (id === 'setorial' && fin(r.precoPl) && fin(r.precoPvp)) {
    return { min: Math.min(r.precoPl, r.precoPvp), max: Math.max(r.precoPl, r.precoPvp), nota: `Pelo P/L mediano ${reais(r.precoPl)}; pelo P/VP mediano ${reais(r.precoPvp)}.` };
  }
  if (id === 'consenso') {
    const c = base.faixaConsenso;
    if (positivo(c?.alvoMinimo) && positivo(c?.alvoMaximo) && c.alvoMaximo > c.alvoMinimo) {
      return { min: c.alvoMinimo, max: c.alvoMaximo, nota: 'Faixa: menor e maior preço-alvo das casas.' };
    }
  }
  return {};
}

/** A linha de apoio de cada método: de onde o número saiu. */
function baseDoMetodo(id, r, base) {
  if (!r) return '';
  switch (id) {
    case 'graham': return `LPA ${reais(r.lpa)} e VPA ${reais(r.vpa)} por papel`;
    case 'bazin': return `provento médio de ${r.anos} ${r.anos === 1 ? 'ano' : 'anos'}: ${reaisPorAcao(r.dpaMedio)} por ação`;
    case 'gordon': {
      const teto = fmt.pct(PREMISSAS_DO_SERVIDOR.gordonGMax, 0, false);
      const cagr = fin(base.cagrLucro5) ? `CAGR do lucro ${fmt.pct(base.cagrLucro5, 1)} (g padrão entre 0 e ${teto})` : 'sem CAGR do lucro, g padrão zero';
      return `proventos de 12 meses ${reaisPorAcao(r.d0)}; ${cagr}`;
    }
    case 'historico': {
      const e = base.estatisticasPl;
      return `LPA ${reais(base.lpa)}${e?.n ? `; média ${e.tipoMedia === 'harmonica' ? 'harmônica ' : ''}de ${e.n} meses` : ''}`;
    }
    case 'setorial': {
      // A B3 grava a vírgula do nome como ponto ("Exploração. Refino"): `nomeSetor` devolve a vírgula.
      const nome = base.setor?.nome ? ` de ${nomeSetor(base.setor.nome)}` : '';
      const n = base.setor?.empresas ? ` (${base.setor.empresas} empresas)` : '';
      return `medianas do ${base.setor?.nivel || 'grupo'}${nome}${n}`;
    }
    case 'consenso': return r.casas ? `${r.casas} ${r.casas === 1 ? 'casa' : 'casas'} com preço-alvo em real` : '';
    default: return '';
  }
}

// ===========================================================================
// Estado (premissas editadas, múltiplo escolhido)
// ===========================================================================

const reserva = {};
function estadoDa(ctx, d) {
  const dono = ctx?.estado || reserva;
  if (!dono.acValuation) dono.acValuation = { premissas: {}, multiplo: 'pl' };
  const e = dono.acValuation;
  // "Contra a própria história": os 5 anos da ficha ou, com o histórico longo, desde 2011.
  if (!e.historia) e.historia = '5a';
  const chave = d?.linha?.prefixo || d?.linha?.ticker || '?';
  /*
   * As premissas editadas valem por empresa e só na memória: são exploração,
   * não configuração. Abrir outra empresa começa das premissas padrão, e
   * recarregar a página também.
   */
  if (!e.premissas[chave]) e.premissas[chave] = null;
  return { e, chave };
}

function premissasAtuais(ctx, d, base) {
  const { e, chave } = estadoDa(ctx, d);
  const padrao = premissasPadrao(base, d?.ficha?.valuation || {});
  return { atuais: { ...padrao, ...(e.premissas[chave] || {}) }, padrao, e, chave };
}

// ===========================================================================
// HTML
// ===========================================================================

function paraCampo(v, tipo) {
  if (!fin(v)) return '';
  if (tipo === 'pct') return String(Number((v * 100).toFixed(2))).replace('.', ',');
  if (tipo === 'int') return String(Math.round(v));
  return String(Number(v.toFixed(2))).replace('.', ',');
}

function lerCampo(texto, def) {
  const n = fmt.lerNumero(texto);
  if (!fin(n)) return null;
  const v = def.tipo === 'pct' ? n / 100 : def.tipo === 'int' ? Math.round(n) : n;
  return v >= def.min && v <= def.max ? v : null;
}

function resultadoHtml(m, calc, base) {
  const r = calc[m.id];
  if (!r) {
    return `<div class="ac-val-topo"><span class="ac-val-nome">${esc(m.rotulo)}</span><span class="ac-val-preco">${traco(calc.motivos[m.id] || 'o método não fecha para esta empresa')}</span></div>
      <p class="ac-val-motivo">${esc(calc.motivos[m.id] || 'o método não fecha para esta empresa')}</p>`;
  }
  const pot = positivo(base.preco) ? r.preco / base.preco - 1 : null;
  return `<div class="ac-val-topo"><span class="ac-val-nome">${esc(m.rotulo)}</span><span class="ac-val-preco num">${esc(reais(r.preco))}</span></div>
    <p class="ac-val-pot">${pot === null ? '' : `<span class="num ${fmt.classeSinal(pot)}">${fmt.pct(pot, 1)}</span> contra o preço`}</p>
    <p class="ac-val-base">${esc(baseDoMetodo(m.id, r, base))}</p>`;
}

function metodoHtml(m, calc, base, atuais, padrao) {
  const campos = m.premissas.map((def) => {
    const mudou = fin(padrao[def.chave]) && fin(atuais[def.chave]) && Math.abs(atuais[def.chave] - padrao[def.chave]) > 1e-9;
    // Premissa inválida guardada (NaN) volta à tela com o campo marcado, não com o número padrão.
    const invalida = Number.isNaN(atuais[def.chave]);
    const sufixo = def.tipo === 'pct' ? '%' : def.tipo === 'x' && /P\//.test(def.rotulo) ? 'x' : '';
    return `<label class="ac-val-premissa"${def.titulo ? ` title="${esc(def.titulo)}"` : ''}>
      <span>${esc(def.rotulo)}</span>
      <input class="entrada num${mudou ? ' ac-val-mudou' : ''}${invalida ? ' campo-erro' : ''}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false"
        data-ac-val-premissa="${esc(def.chave)}" value="${esc(paraCampo(atuais[def.chave], def.tipo))}"
        aria-label="${esc(`${m.rotulo}: ${def.rotulo}${def.titulo ? `, ${def.titulo}` : ''}`)}">
      ${sufixo ? `<em>${sufixo}</em>` : ''}
    </label>`;
  }).join('');
  return `<div class="ac-val-metodo" data-ac-val-metodo="${esc(m.id)}">
    <div class="ac-val-res" data-ac-val-res="${esc(m.id)}">${resultadoHtml(m, calc, base)}</div>
    <p class="ac-val-formula">${esc(m.formula)}</p>
    ${campos ? `<div class="ac-val-premissas">${campos}</div>` : ''}
  </div>`;
}

function faixasDoGrafico(calc, base) {
  return METODOS.map((m) => {
    const r = calc[m.id];
    const faixa = faixaDe(m.id, r, base);
    return {
      rotulo: m.rotulo,
      valor: r ? r.preco : null,
      min: faixa.min ?? null,
      max: faixa.max ?? null,
      nota: faixa.nota || '',
      motivo: calc.motivos[m.id] || null,
      // O consenso é opinião de mercado, os outros são conta: a cor separa os dois.
      cor: m.id === 'consenso' ? 'var(--acento)' : 'var(--brand-vivo)',
    };
  });
}

function avisosDoValuation(d, calc, base, ctx) {
  const saida = [];
  const papel = ctx?.papel || d?.precos?.ticker || null;
  if (papel && base.ticker && papel !== base.ticker) {
    saida.push(`Preço justo por papel de ${base.ticker}, o papel principal da empresa: as outras classes negociam a preços diferentes.`);
  }
  // Os avisos da linha (LPA por papel cotado, banco em IFRS) já estão no cabeçalho da página, acima das abas.
  saida.push(...calc.avisos);
  return saida;
}

function cartaoCampoHtml(d, calc, base, ctx) {
  const avisos = avisosDoValuation(d, calc, base, ctx);
  const ref = base.preco ? `${base.ticker || ''} a ${reais(base.preco)}${base.dataPreco ? ` em ${fmt.data(base.dataPreco)}` : ''}` : 'sem cotação';
  return `<div class="cartao">
    <div class="cartao-cabeca"><h3>Preço justo por método</h3><span class="rotulo">${esc(ref)}</span></div>
    <div class="cartao-corpo">
      <div class="ac-val-campo"></div>
      <div class="ac-val-avisos">${avisos.map((a) => recado(a)).join('')}</div>
    </div>
  </div>`;
}

function cartaoPremissasHtml(calc, base, atuais, padrao) {
  const editou = METODOS.some((m) => m.premissas.some((def) => fin(padrao[def.chave]) && fin(atuais[def.chave]) && Math.abs(atuais[def.chave] - padrao[def.chave]) > 1e-9));
  return `<div class="cartao ac-val-cartao-premissas">
    <div class="cartao-cabeca">
      <div><h3>Premissas</h3><span class="rotulo">edite e o preço recalcula</span></div>
      <button type="button" class="btn btn-p btn-fantasma" data-ac-val-restaurar${editou ? '' : ' disabled'}>Restaurar</button>
    </div>
    <div class="cartao-corpo"><div class="ac-val-metodos">${METODOS.map((m) => metodoHtml(m, calc, base, atuais, padrao)).join('')}</div></div>
  </div>`;
}

// ---------------------------------------------------------------- bandas

const MULTIPLOS = ['pl', 'pvp', 'evEbitda', 'dy'];

/*
 * Série longa (historico/balancos/<PREFIXO>.json, scripts/historico-balancos.mjs): os mesmos múltiplos
 * do mês, pela mesma conta da ficha, desde 2011, com média, banda e percentil da série inteira. A base
 * da ficha só tem ITR desde 2023, e os meses de antes saíam nulos (21 dos 60 na ALLD3); a longa tem
 * todos. Sem DY: os proventos da base começam em 2020.
 */
const longoDe = new WeakMap();
function noTempoLongo(d) {
  const m = longoDe.get(d);
  if (!m?.d?.length) return null;
  return {
    datas: m.d, pl: m.pl, pvp: m.pvp, evEbitda: m.evEbitda, dy: m.d.map(() => null), basePl: m.basePl,
    estatisticas: { ...m.estatisticas, dy: null }, premissa: d?.ficha?.multiplosNoTempo?.premissa || '', acoes: m.acoes || null, longo: true,
  };
}
/** A série do cartão: a longa quando escolhida e baixada; senão, a de 5 anos da ficha. */
function noTempoDe(d, est) {
  return (est?.historia === 'tudo' && noTempoLongo(d)) || d?.ficha?.multiplosNoTempo || null;
}

/*
 * O valor de mercado de cada mês usa a quantidade de ações daquela data (`acoes`, da CVM). Quando ela
 * se afasta mais de 10% da de hoje na janela (Cosan com 0,47 vez as ações de hoje até o aumento de
 * capital de 2025, Vale com 1,26 até 2020), o cartão diz quando e quanto: é o que separa a linha do
 * múltiplo da linha do preço.
 */
function avisoDeAcoes(noTempo) {
  const pontos = noTempo?.acoes;
  if (!pontos?.length || !noTempo.datas?.length) return '';
  const de = noTempo.datas[0];
  const vigente = (data) => { let r = null; for (const [d, x] of pontos) { if (d <= data) r = x; else break; } return r; };
  const valores = [vigente(de), ...pontos.filter(([d]) => d > de).map(([, x]) => x)].filter(fin);
  const pior = valores.reduce((m, x) => (Math.abs(Math.log(x)) > Math.abs(Math.log(m)) ? x : m), 1);
  if (Math.abs(Math.log(pior)) < Math.log(1.1)) return '';
  const quando = pontos.filter(([d, x]) => x === pior).map(([d]) => d)[0] || de;
  // Abaixo de 0,1 vez sai em porcentagem: a Azevedo & Travassos tinha 0,0089 vez as ações de hoje em 2021, e "0,01 vez" não diz nada.
  const quanto = pior < 0.1 ? `${fmt.numero(pior * 100, pior < 0.01 ? 2 : 1)}% das ações de hoje` : `${fmt.numero(pior, 2)} ${pior >= 2 ? 'vezes' : 'vez'} as ações de hoje`;
  return recado(`Em ${fmt.mesAnoLongo(quando < de ? de : quando)} a empresa tinha ${quanto} (emissão, recompra ou fusão), e o múltiplo de cada mês usa a quantidade daquela data.`);
}

function seriesDoMultiplo(noTempo, chave) {
  const valores = (noTempo?.[chave] || []).map((v) => (fin(v) ? v : null));
  if (chave !== 'pl') return { mesma: valores, outra: null };
  /*
   * O P/L de cada mês usa o lucro dos controladores quando toda a janela o
   * tem, senão o consolidado, e a base pode trocar no meio da série. Média,
   * banda e percentil do servidor usam só os meses na base do último ponto;
   * o gráfico separa os outros numa série apagada, senão a linha subiria
   * "de repente" onde só a base mudou.
   */
  const bases = noTempo?.basePl || [];
  const baseHoje = bases[bases.length - 1];
  if (!baseHoje) return { mesma: valores, outra: null };
  const mesma = valores.map((v, k) => (bases[k] === baseHoje ? v : null));
  const outra = valores.map((v, k) => (fin(v) && bases[k] !== baseHoje ? v : null));
  return { mesma, outra: outra.some(fin) ? outra : null, baseHoje };
}

function multiploDisponivel(noTempo, chave) {
  return (noTempo?.[chave] || []).some(fin);
}

/*
 * Casas do eixo pelo passo, não pelo tamanho: marcas de 0,25 em 0,25 com uma
 * casa só saíam "2,3x" onde a marca é 2,25x.
 */
const casasDaMarca = (x) => (Math.abs(x - Math.round(x)) < 1e-9 ? 0 : Math.abs(x * 10 - Math.round(x * 10)) < 1e-9 ? 1 : 2);
function formatarEixoDe(chave) {
  if (chave === 'dy') return (v) => fmt.pct(v, casasDaMarca(v * 100), false);
  return (v) => `${fmt.numero(v, casasDaMarca(v))}x`;
}

function leituraHtml(noTempo, chave) {
  const e = noTempo?.estatisticas?.[chave];
  const rotulo = indicador(chave).rotulo;
  if (!e || !fin(e.atual)) {
    return `<div class="ac-val-leitura"><span class="ac-val-heroi">${traco('sem múltiplo no mês de referência')}</span>
      <p>${esc(rotulo)} sem valor hoje: o denominador está negativo ou a última demonstração publicável é velha demais.</p></div>`;
  }
  const inicio = noTempo.datas?.find((_, k) => fin(noTempo[chave][k]));
  /*
   * O percentil aqui é contra os meses da própria série (100 = o mês mais
   * alto), o sentido oposto do "100 = melhor" do resto da página. Em vez de
   * "percentil", a frase diz o que ele é; média, desvio e base vão no hover.
   */
  const desde = inicio ? ` desde ${fmt.mesAnoLongo(inicio)}` : '';
  const partes = [];
  if (fin(e.media)) partes.push(`Média ${e.tipoMedia === 'harmonica' ? 'harmônica ' : ''}de ${formatarIndicador(chave, e.media)}${e.banda && fin(e.banda.inferior) ? `; ±1 desvio de ${formatarIndicador(chave, e.banda.inferior)} a ${fin(e.banda.superior) ? formatarIndicador(chave, e.banda.superior) : 'sem teto'}` : ''}.`);
  if (e.n) partes.push(`${e.n} meses com o dado.`);
  if (chave === 'pl' && e.baseDoLucro) partes.push(`Lucro ${e.baseDoLucro === 'controladores' ? 'dos controladores' : 'consolidado'}.`);
  const frase = fin(e.percentil)
    ? `Acima de ${fmt.numero(e.percentil, 0)}% dos meses${desde}.`
    : `Sem posição na própria história${desde}.`;
  return `<div class="ac-val-leitura">
    <span class="ac-val-heroi num">${formatarIndicador(chave, e.atual)}</span>
    <p${partes.length ? ` title="${esc(partes.join(' '))}"` : ''}><span class="ac-val-pctl">${esc(frase)}</span></p>
  </div>`;
}

function motivoSemMultiplo(d, chave, noTempo = null) {
  if (chave === 'evEbitda' && d?.linha?.financeira) return 'não se aplica a financeira';
  if (chave === 'dy' && noTempo?.longo) return 'os proventos da base começam em 2020: o DY fica nos 5 anos';
  return 'sem meses com o múltiplo calculado';
}

function bandasCorpoHtml(d, chave, est) {
  const noTempo = noTempoDe(d, est);
  const { outra } = seriesDoMultiplo(noTempo, chave);
  const notas = [];
  if (outra) notas.push('Meses com P/L sobre outra base de lucro (consolidado contra controladores) aparecem apagados e ficam fora da média, da banda e do percentil.');
  return `${leituraHtml(noTempo, chave)}
    <div class="ac-val-bandas-grafico"></div>
    ${notas.map((n) => recado(n)).join('')}
    ${avisoDeAcoes(noTempo)}
    ${noTempo?.premissa ? `<details class="ac-val-serie"><summary>Como a série é montada</summary><p>${esc(noTempo.premissa)}</p></details>` : ''}`;
}

function cartaoBandasHtml(d, est) {
  const noTempo = noTempoDe(d, est);
  if (!noTempo?.datas?.length || !MULTIPLOS.some((k) => multiploDisponivel(noTempo, k))) return '';
  if (!multiploDisponivel(noTempo, est.multiplo)) est.multiplo = MULTIPLOS.find((k) => multiploDisponivel(noTempo, k));
  const abas = MULTIPLOS.map((k) => {
    const ok = multiploDisponivel(noTempo, k);
    return `<button type="button" class="${k === est.multiplo ? 'ativa' : ''}" data-ac-val-multiplo="${k}"${ok ? '' : ` disabled title="${esc(motivoSemMultiplo(d, k, noTempo))}"`}>${esc(indicador(k).rotulo)}</button>`;
  }).join('');
  // A escolha da janela só aparece quando o histórico longo chegou e tem mais que os 5 anos.
  const longo = noTempoLongo(d);
  const primeiroComNumero = (m) => String(m?.datas?.find((_, k) => ['pl', 'pvp', 'evEbitda'].some((c) => fin(m[c]?.[k]))) || '9999').slice(0, 4);
  const desde = longo ? primeiroComNumero(longo) : null;
  // Comparado onde há múltiplo, não onde a série começa: a ficha de 5 anos tinha meses nulos no começo.
  const janela = longo && desde < primeiroComNumero(d?.ficha?.multiplosNoTempo)
    ? `<div class="ati-abas ac-val-abas" role="group"><button type="button" class="${est.historia !== 'tudo' ? 'ativa' : ''}" data-ac-val-historia="5a">5 anos</button><button type="button" class="${est.historia === 'tudo' ? 'ativa' : ''}" data-ac-val-historia="tudo">Desde ${esc(desde)}</button></div>`
    : '';
  return `<div class="cartao ac-val-bandas">
    <div class="cartao-cabeca">
      <div><h3>Contra a própria história</h3><span class="rotulo">mensal, ${noTempo.longo ? `desde ${esc(desde)}` : '5 anos'} · tracejado: média · faixa: ±1 desvio</span></div>
      ${janela}
      <div class="ati-abas ac-val-abas" role="group">${abas}</div>
    </div>
    <div class="cartao-corpo ac-val-bandas-corpo">${bandasCorpoHtml(d, est.multiplo, est)}</div>
  </div>`;
}

function desenharBandas(caixa, d, chave, est) {
  const el = caixa.querySelector('.ac-val-bandas-grafico');
  const noTempo = noTempoDe(d, est);
  if (!el || !noTempo?.datas?.length) return () => {};
  const e = noTempo.estatisticas?.[chave] || {};
  const { mesma, outra } = seriesDoMultiplo(noTempo, chave);
  const rotulo = indicador(chave).rotulo;
  const series = [{ nome: rotulo, cor: 'var(--brand-vivo)', valores: mesma, largura: 2 }];
  if (outra) series.push({ nome: `${rotulo}, outra base de lucro`, cor: 'var(--txt-3)', valores: outra, tracejada: true, largura: 1.4 });
  const numeros = [...mesma, ...(outra || [])].filter(fin);
  const banda = e.banda && fin(e.banda.inferior)
    ? [{ min: e.banda.inferior, max: fin(e.banda.superior) ? e.banda.superior : Math.max(...numeros, e.banda.inferior) }]
    : [];
  const formatar = (v) => formatarIndicador(chave, v);
  return linhasMultiplas(el, {
    rotulos: noTempo.datas,
    series,
    faixas: banda,
    // Sem rótulo na linha da média: ele cairia em cima do ponto de hoje, na ponta direita. A média está no texto acima.
    referencias: fin(e.media) ? [{ valor: e.media }] : [],
    formatar,
    formatarEixo: formatarEixoDe(chave),
    formatarRotulo: fmt.mesAno,
    formatarTitulo: fmt.mesAnoLongo,
    pontos: false,
    legenda: !!outra,
    altura: 250,
  });
}

// ===========================================================================
// Aba
// ===========================================================================

function disponivel(d) {
  return !!d?.linha && !!d?.ficha?.valuation;
}

function html(d, ctx) {
  if (!disponivel(d)) return '';
  const base = baseDoValuation(d);
  const { atuais, padrao, e } = premissasAtuais(ctx, d, base);
  const calc = calcularValuation(base, atuais);
  return `<div class="grade ac-val">
    ${cartaoCampoHtml(d, calc, base, ctx)}
    ${cartaoPremissasHtml(calc, base, atuais, padrao)}
    ${cartaoBandasHtml(d, e)}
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

const DEF_DA_PREMISSA = Object.fromEntries(METODOS.flatMap((m) => m.premissas.map((p) => [p.chave, p])));

function montar(raiz, d, ctx) {
  const caixa = raiz?.classList?.contains('ac-val') ? raiz : raiz?.querySelector('.ac-val');
  if (!caixa) return () => {};
  const base = baseDoValuation(d);
  const { e, chave, padrao } = premissasAtuais(ctx, d, base);
  let limparCampo = () => {};
  let limparBandas = () => {};

  const atuais = () => ({ ...padrao, ...(e.premissas[chave] || {}) });

  const desenharCampo = (calc) => {
    limparCampo();
    const el = caixa.querySelector('.ac-val-campo');
    limparCampo = el ? campoDeFutebol(el, { faixas: faixasDoGrafico(calc, base), preco: base.preco }) : () => {};
  };

  /*
   * Premissa digitada recalcula o número de cada método e o gráfico, sem
   * redesenhar os campos: refazer o HTML dos inputs tiraria o foco de quem
   * está digitando.
   */
  const recalcular = () => {
    const premissas = atuais();
    const calc = calcularValuation(base, premissas);
    for (const m of METODOS) {
      const lugar = caixa.querySelector(`[data-ac-val-res="${m.id}"]`);
      if (lugar) lugar.innerHTML = resultadoHtml(m, calc, base);
    }
    const avisos = caixa.querySelector('.ac-val-avisos');
    if (avisos) avisos.innerHTML = avisosDoValuation(d, calc, base, ctx).map((a) => recado(a)).join('');
    const restaurar = caixa.querySelector('[data-ac-val-restaurar]');
    if (restaurar) restaurar.disabled = !e.premissas[chave] || !Object.keys(e.premissas[chave]).length;
    desenharCampo(calc);
  };

  let espera = null;
  const aoDigitar = (ev, entrada) => {
    const def = DEF_DA_PREMISSA[entrada.dataset.acValPremissa];
    if (!def) return;
    const v = lerCampo(entrada.value, def);
    entrada.classList.toggle('campo-erro', v === null);
    const editadas = { ...(e.premissas[chave] || {}) };
    // Campo inválido vale como premissa nula: o método sai com traço e o motivo, nunca com o número anterior.
    if (v === null) editadas[def.chave] = NaN;
    else if (fin(padrao[def.chave]) && Math.abs(v - padrao[def.chave]) < 1e-9) delete editadas[def.chave];
    else editadas[def.chave] = v;
    e.premissas[chave] = Object.keys(editadas).length ? editadas : null;
    entrada.classList.toggle('ac-val-mudou', def.chave in editadas);
    clearTimeout(espera);
    espera = setTimeout(recalcular, 120);
  };

  const restaurar = () => {
    e.premissas[chave] = null;
    const p = atuais();
    for (const entrada of caixa.querySelectorAll('[data-ac-val-premissa]')) {
      const def = DEF_DA_PREMISSA[entrada.dataset.acValPremissa];
      entrada.value = paraCampo(p[def.chave], def.tipo);
      entrada.classList.remove('campo-erro', 'ac-val-mudou');
    }
    recalcular();
  };

  const trocarMultiplo = (k) => {
    if (k === e.multiplo) return;
    e.multiplo = k;
    for (const b of caixa.querySelectorAll('[data-ac-val-multiplo]')) b.classList.toggle('ativa', b.dataset.acValMultiplo === k);
    const corpo = caixa.querySelector('.ac-val-bandas-corpo');
    limparBandas();
    if (corpo) corpo.innerHTML = bandasCorpoHtml(d, k, e);
    limparBandas = desenharBandas(caixa, d, k, e);
  };

  // O cartão inteiro de novo: a janela muda as abas (sem DY no longo), o rótulo e a leitura.
  const redesenharBandas = () => {
    const velho = caixa.querySelector('.ac-val-bandas');
    if (!velho) return;
    limparBandas();
    const novo = document.createElement('div');
    novo.innerHTML = cartaoBandasHtml(d, e);
    if (!novo.firstElementChild) return;
    velho.replaceWith(novo.firstElementChild);
    limparBandas = desenharBandas(caixa, d, e.multiplo, e);
  };

  desenharCampo(calcularValuation(base, atuais()));
  if (caixa.querySelector('.ac-val-bandas')) limparBandas = desenharBandas(caixa, d, e.multiplo, e);

  // O histórico longo chega depois da primeira pintura e traz a escolha "Desde 2011".
  let viva = true;
  if (!longoDe.has(d)) {
    baixarHistoricoLongo(d?.linha?.prefixo).then((longo) => {
      if (!viva || !longo?.multiplos?.d?.length) return;
      longoDe.set(d, longo.multiplos);
      redesenharBandas();
    });
  }

  const desligar = [
    ouvir(caixa, 'input', '[data-ac-val-premissa]', aoDigitar),
    ouvir(caixa, 'click', '[data-ac-val-restaurar]', restaurar),
    ouvir(caixa, 'click', '[data-ac-val-multiplo]', (ev, el) => { if (!el.disabled) trocarMultiplo(el.dataset.acValMultiplo); }),
    ouvir(caixa, 'click', '[data-ac-val-historia]', (ev, el) => {
      if (el.dataset.acValHistoria === e.historia) return;
      e.historia = el.dataset.acValHistoria;
      redesenharBandas();
    }),
  ];

  return () => {
    viva = false;
    clearTimeout(espera);
    limparCampo();
    limparBandas();
    desligar.forEach((f) => f());
  };
}

export default { id: 'valuation', rotulo: 'Valuation', disponivel, html, montar };
