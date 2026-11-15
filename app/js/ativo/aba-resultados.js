// Aba Resultados: DRE, balanço, fluxo de caixa e DVA, como a CVM publicou.
//
// Cada célula é um campo de `ficha.historico` (api/_fundamentos.js e
// `historicoDeIndicadores`), e as margens e a alavancagem de cada período
// também chegam prontas. A tela escolhe a janela, formata, compara um período
// com o anterior (análise horizontal, que é leitura e não indicador novo) e
// desenha. Nenhuma soma de trimestres é feita aqui: doze meses somados na tela
// seria uma segunda régua ao lado da do servidor, e as duas discordariam no
// primeiro trimestre derivado.

import * as fmt from '../fmt.js';
import { esc } from '../ui.js';
import { traco, recado, rotuloPeriodo } from './comum.js';
import { LINHAS_DEMONSTRACAO, rotuloDaReceita, indicador, indicadorHtml, formatarIndicador } from './catalogo.js';
import { barrasAgrupadas, linhasMultiplas } from './graficos.js';

const fin = Number.isFinite;

// Doze trimestres são três anos: dá para ver sazonalidade e ainda cabe numa tela.
const JANELA = { anual: 10, trimestral: 12 };

const DEMONSTRACOES = [
  { id: 'dre', rotulo: 'DRE' },
  { id: 'balanco', rotulo: 'Balanço' },
  { id: 'fluxo', rotulo: 'Fluxo de caixa' },
  { id: 'dva', rotulo: 'DVA' },
];

const VARIACOES = {
  anual: [
    { id: 'nenhuma', rotulo: 'Sem variação' },
    { id: 'anterior', rotulo: 'vs ano anterior' },
  ],
  trimestral: [
    { id: 'nenhuma', rotulo: 'Sem variação' },
    { id: 'anterior', rotulo: 'vs tri anterior' },
    { id: 'ano', rotulo: 'vs ano anterior' },
  ],
};

// ===========================================================================
// Estado da aba (anual/trimestral, demonstração, variação)
// ===========================================================================

/*
 * A escolha vive no `estado` global do roteador, como o `modoFundamentos` da
 * tela antiga: trocar de aba e voltar não pode devolver o usuário ao DRE anual
 * depois de ele ter aberto o fluxo trimestral. Sem `estado` (teste, outra
 * tela), vale uma cópia local.
 */
const reserva = {};
function estadoDa(ctx) {
  const dono = ctx?.estado || reserva;
  if (!dono.acResultados) dono.acResultados = {};
  const e = dono.acResultados;
  /*
   * O trimestre é a visão padrão, pelo mesmo motivo da tela antiga: o anual
   * mais recente pode estar oito meses atrás do que a empresa já publicou.
   */
  if (!['anual', 'trimestral'].includes(e.modo)) e.modo = 'trimestral';
  if (!DEMONSTRACOES.some((x) => x.id === e.dem)) e.dem = 'dre';
  /*
   * No trimestre a comparação padrão é com o mesmo trimestre do ano anterior:
   * contra o trimestre de antes, varejo sai "caindo 30%" todo primeiro
   * trimestre, e é só o Natal que passou.
   */
  // Abre sem variação: valor e variação em cada uma das 200 células viravam duas tabelas numa.
  if (!e.variacao) e.variacao = { anual: 'anterior', trimestral: 'nenhuma' };
  // "Desde 2010": todos os períodos do histórico longo, em vez da janela de 10 exercícios ou 12 trimestres.
  if (!e.tudo) e.tudo = { anual: false, trimestral: false };
  return e;
}

// ===========================================================================
// Períodos
// ===========================================================================

const mesIndice = (iso) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;

/*
 * Balanços desde 2010 (DFP) e 2011 (ITR): historico/balancos/<PREFIXO>.json, gerado toda noite por
 * scripts/historico-balancos.mjs com as mesmas funções da ficha (consultarFundamentos e
 * historicoDeIndicadores) sobre a CVM desde 2010. Baixado quando a aba abre. Daqui só entra o que vem
 * ANTES do primeiro período da ficha: do primeiro em diante vale a ficha que a página já tem, então o
 * trecho recente é sempre o mesmo número das outras abas.
 */
const longos = new Map();
const longoDe = new WeakMap();
function baixarLongo(prefixo) {
  if (!prefixo) return Promise.resolve(null);
  if (!longos.has(prefixo)) {
    // Só o "não existe" (404) fica guardado; falha de rede tenta de novo na próxima abertura.
    longos.set(prefixo, fetch(`/historico/balancos/${encodeURIComponent(prefixo)}.json`)
      .then((r) => { if (r.ok) return r.json(); if (r.status !== 404) longos.delete(prefixo); return null; })
      .catch(() => { longos.delete(prefixo); return null; }));
  }
  return longos.get(prefixo);
}

function periodosDe(d, modo) {
  const daFicha = Array.isArray(d?.ficha?.historico?.[modo]) ? d.ficha.historico[modo].filter((p) => p?.fim) : [];
  const primeiro = daFicha.reduce((m, p) => (!m || p.fim < m ? p.fim : m), null);
  const antes = (longoDe.get(d)?.[modo] || []).filter((p) => p?.fim && (!primeiro || p.fim < primeiro));
  const lista = [...antes, ...daFicha];
  return lista.sort((a, b) => (a.fim < b.fim ? -1 : a.fim > b.fim ? 1 : 0)).map(semZeroAusente).map(semQuartoContaminado);
}

/** Os períodos da tela: a janela (10 exercícios, 12 trimestres) ou, com "Desde 2010", todos. */
function janelaDe(d, modo, est) {
  const todos = periodosDe(d, modo);
  return est?.tudo?.[modo] ? todos : todos.slice(-JANELA[modo]);
}

/*
 * O 4T derivado é o anual menos os três primeiros. Se um deles veio sem a
 * conta (zero que é ausência), o que faltou foi parar no 4T: o Itaú mostrava
 * despesas gerais de -36,9 bi no 4T23 contra ~-20 bi nos outros. Esse 4T
 * também vira traço.
 */
function semQuartoContaminado(p, _i, lista) {
  if (!p.derivado) return p;
  const ano = String(p.fim).slice(0, 4);
  const irmaos = lista.filter((q) => q !== p && String(q.fim).slice(0, 4) === ano);
  const fora = [...new Set(irmaos.flatMap((q) => q.zerosAusentes || []))].filter((c) => !SO_INDUSTRIAL.has(c) && p[c] != null);
  if (!fora.length) return p;
  const copia = { ...p, zerosAusentes: [...(p.zerosAusentes || []), ...fora], quartoContaminado: fora };
  for (const c of fora) copia[c] = null;
  return copia;
}

/** Modo que existe de fato: sem trimestre, o anual; sem anual, o trimestre. */
function modoEfetivo(d, pedido) {
  const temAnual = periodosDe(d, 'anual').length > 0;
  const temTri = periodosDe(d, 'trimestral').length > 0;
  if (pedido === 'trimestral' && !temTri) return 'anual';
  if (pedido === 'anual' && !temAnual) return 'trimestral';
  return pedido;
}

/*
 * O período de comparação é procurado pela DATA, não pela posição na lista.
 * Se faltar um trimestre na base, o vizinho de lista é de seis meses antes, e
 * a variação sairia contra o período errado sem nenhum sinal.
 */
function periodoDeComparacao(lista, p, modo, tipo) {
  if (tipo === 'nenhuma') return null;
  const alvo = mesIndice(p.fim) - (modo === 'anual' || tipo === 'ano' ? 12 : 3);
  return lista.find((q) => mesIndice(q.fim) === alvo) || null;
}

const rotuloDo = (p, modo) => rotuloPeriodo(p.fim, modo);

// ===========================================================================
// Linhas e motivos
// ===========================================================================

// Contas que o plano de contas de banco e de seguradora não tem.
const SO_INDUSTRIAL = new Set([
  'custo', 'lucroBruto', 'despesasVendas', 'ebit', 'ebitda', 'resultadoFinanceiro', 'receitasFinanceiras',
  'despesasFinanceiras', 'ativoCirculante', 'ativoNaoCirculante', 'caixa', 'aplicacoesCurto', 'contasReceber',
  'estoques', 'passivoCirculante', 'passivoNaoCirculante', 'fornecedores', 'dividaCurto', 'dividaLongo',
  'dividaBruta', 'dividaLiquida', 'capitalDeGiro',
]);
// O que `historicoDeIndicadores` anula por regra em financeira, mesmo com a linha publicada.
const NULO_EM_FINANCEIRA = new Set(['ebitda', 'dividaBruta', 'dividaLiquida', 'capitalDeGiro']);
const FLUXOS = new Set([...LINHAS_DEMONSTRACAO.dre, ...LINHAS_DEMONSTRACAO.fluxo, ...LINHAS_DEMONSTRACAO.dva].map((l) => l.campo));

const ESTIMADO = {
  capex: 'Estimado: soma das linhas da DFC que descrevem aquisição de imobilizado e de intangível, com o ativo de contrato de concessão.',
  dividendosPagos: 'Estimado: soma das linhas da DFC de dividendos e JCP pagos.',
  fcf: 'Estimado: caixa das operações mais o capex, que é estimado.',
};

const EXPLICA_CONTA = {
  receitaBruta: 'Receitas da intermediação financeira, antes das despesas de captação.',
  ebit: 'Resultado antes do resultado financeiro e dos tributos (conta 3.05 da CVM), com outras receitas e despesas operacionais.',
  depreciacaoAmortizacao: 'Depreciação, amortização e exaustão, lidas da DVA.',
  ebitda: 'EBIT mais depreciação, amortização e exaustão.',
  lucroControladores: 'Lucro atribuído aos sócios da controladora: a base do P/L e do ROE.',
  dividaBruta: 'Empréstimos e financiamentos de curto e longo prazo.',
  dividaLiquida: 'Dívida bruta menos caixa e aplicações de curto prazo. Negativa é caixa líquido.',
  capitalDeGiro: 'Ativo circulante menos passivo circulante.',
  capex: ESTIMADO.capex,
  fcf: ESTIMADO.fcf,
  dividendosPagos: ESTIMADO.dividendosPagos,
  valorAdicionado: 'Riqueza gerada pela companhia e distribuída a pessoal, governo, financiadores e acionistas (DVA).',
};

function explicaReceita(plano) {
  if (plano === 'financeiro') return 'Resultado bruto da intermediação: receitas da intermediação menos as despesas de captação. É o análogo da receita líquida de uma indústria, e a margem é calculada sobre ela.';
  if (plano === 'seguros') return 'Receitas das atividades seguradoras e resseguradoras.';
  return 'Receita de venda de bens e serviços, líquida de impostos e devoluções.';
}

/*
 * "Receita" é outra grandeza em banco e em seguradora, e o rótulo segue o
 * plano do período mais recente (`rotuloDaReceita`, a mesma regra da tela
 * antiga). No banco a receita bruta da intermediação entra acima, porque é a
 * linha que o balanço do banco mostra antes da captação.
 */
function linhasDa(dem, plano) {
  const linhas = (LINHAS_DEMONSTRACAO[dem] || []).map((l) => ({ ...l, explicacao: EXPLICA_CONTA[l.campo] || '' }));
  if (dem !== 'dre') return linhas;
  const saida = linhas.map((l) => (l.campo === 'receita' ? { ...l, rotulo: rotuloDaReceita(plano), explicacao: explicaReceita(plano) } : l));
  if (plano === 'financeiro') saida.unshift({ campo: 'receitaBruta', rotulo: 'Receitas da intermediação', nivel: 1, explicacao: EXPLICA_CONTA.receitaBruta });
  return saida;
}

/*
 * A receita de banco e de seguradora é conferida no campo de origem
 * (`receitaSeguros`, `resultadoIntermediacao`) e vira `receita` depois. O
 * descarte fica anotado com o nome de origem: sem o apelido, a linha da BB
 * Seguridade sumia da tabela em vez de dizer que a receita veio zerada ao
 * lado de lucro.
 */
const ORIGENS_DO_CAMPO = {
  receita: ['receita', 'receitaSeguros', 'resultadoIntermediacao'],
  receitaBruta: ['receitaBruta', 'receitaIntermediacao'],
};
const descarteDe = (p, campo) => {
  for (const c of ORIGENS_DO_CAMPO[campo] || [campo]) if (p?.motivosDescarte?.[c]) return p.motivosDescarte[c];
  return null;
};

/*
 * Zero que é ausência, não valor. O coletor grava 0 quando a conta falta: a
 * BB Seguridade traz lucro bruto 0 em todo trimestre (a conta não existe no
 * plano de seguros) e o Itaú traz despesas gerais 0 nos trimestres em que o
 * ITR não tem a linha. Mostrar "0" seria dizer que a despesa foi nula, e a
 * variação contra ele sairia -100%.
 */
function zeroAusente(p, campo) {
  if (p?.[campo] !== 0 || !p?.plano || p.plano === 'industrial') return false;
  return SO_INDUSTRIAL.has(campo) || campo === 'despesasGerais';
}
const semZeroAusente = (p) => {
  const fora = Object.keys(p).filter((c) => zeroAusente(p, c));
  if (!fora.length) return p;
  const copia = { ...p, zerosAusentes: fora };
  for (const c of fora) copia[c] = null;
  return copia;
};

/** Por que a célula está vazia, na ordem do mais específico para o genérico. */
function motivoDaCelula(p, campo, financeira) {
  const descarte = descarteDe(p, campo);
  if (descarte) return `descartado na conferência: ${descarte}`;
  if (p?.quartoContaminado?.includes(campo)) return 'quarto trimestre derivado de um ano em que um ITR veio sem a conta: a falta cairia inteira aqui';
  if (p?.zerosAusentes?.includes(campo) && !SO_INDUSTRIAL.has(campo)) return 'veio 0 no ITR: a conta falta neste período';
  if (financeira && NULO_EM_FINANCEIRA.has(campo)) return 'não se aplica a financeira';
  if (p?.plano && p.plano !== 'industrial' && SO_INDUSTRIAL.has(campo)) {
    return `a conta não existe no plano de contas ${p.plano === 'financeiro' ? 'de banco' : 'de seguradora'}`;
  }
  if (p?.derivados?.includes(campo)) return 'isolado do acumulado do ano: faltou um trimestre anterior, ou a forma (consolidado ou individual) mudou';
  if (p?.derivado && FLUXOS.has(campo)) return 'quarto trimestre derivado do anual: faltou o campo no anual ou num dos três trimestres';
  if (campo === 'ebitda') return 'sem depreciação na DVA para somar ao EBIT';
  if (campo === 'fcf') return 'sem capex para descontar do caixa das operações';
  if (campo === 'capex' || campo === 'dividendosPagos') return 'a DFC não traz linha reconhecível para a soma';
  if (campo === 'dividaBruta' || campo === 'dividaLiquida') return 'sem linha de empréstimos e financiamentos no balanço';
  return 'a companhia não publicou a linha nesta demonstração';
}

// ===========================================================================
// Números
// ===========================================================================

/*
 * A tabela inteira numa unidade só, em milhões de reais, que é como balanço
 * é lido no Brasil. "R$ 497,55 bi" em cada célula repetiria o rótulo cem vezes
 * e desalinharia a coluna; a unidade vai no cabeçalho. As casas dependem do
 * tamanho da empresa: a Petrobras não precisa de decimal, uma small cap de
 * R$ 40 milhões de receita precisa.
 */
function casasDaTabela(periodos, linhas) {
  let maior = 0;
  for (const p of periodos) for (const l of linhas) if (fin(p[l.campo])) maior = Math.max(maior, Math.abs(p[l.campo]));
  return maior >= 1e9 ? 0 : maior >= 1e7 ? 1 : 2;
}

/*
 * Valor diferente de zero que arredondaria para "0" (ou "-0") ganha as casas
 * que precisar: a D&A de R$ 330 mil da BB Seguridade numa tabela de bilhões
 * sairia "-0", que é um zero com sinal, não um número.
 */
const emMilhoes = (v, casas) => {
  const m = v / 1e6;
  if (m !== 0 && Math.abs(m) < 0.5 * 10 ** -casas) {
    return Math.abs(m) >= 0.005 ? fmt.numero(m, 2) : m > 0 ? '<0,01' : '>-0,01';
  }
  return fmt.numero(m, casas);
};

/*
 * Variação é razão entre os dois valores quando têm o mesmo sinal. Custo de
 * -100 para -120 sai "+20%" (cresceu 20%), que é como se lê a linha; com sinal
 * trocado (prejuízo virando lucro) a porcentagem não tem leitura, e sai "n.s.".
 * Acima de 300% também: "+13.430%" num resultado financeiro que saiu de quase
 * zero diz só que a base era pequena.
 */
const VARIACAO_SEM_LEITURA = 3;
function variacao(v, ant) {
  if (!fin(v) || !fin(ant) || ant === 0) return null;
  if (v !== 0 && Math.sign(v) !== Math.sign(ant)) return { ns: true };
  const rel = v / ant - 1;
  if (Math.abs(rel) > VARIACAO_SEM_LEITURA) return { ns: true, grande: true };
  return { rel, efeito: v - ant };
}

// ===========================================================================
// HTML
// ===========================================================================

function abasHtml(opcoes, ativa, atributo, { desabilitadas = {} } = {}) {
  return `<div class="ati-abas ac-res-abas" role="group">${opcoes.map((o) => {
    const off = desabilitadas[o.id];
    return `<button type="button" class="${o.id === ativa ? 'ativa' : ''}" data-${atributo}="${esc(o.id)}"${off ? ` disabled title="${esc(off)}"` : ''}>${esc(o.rotulo)}</button>`;
  }).join('')}</div>`;
}

function cabecalhoDoPeriodo(p, modo) {
  const marcas = [];
  if (p.derivado) marcas.push(['der.', 'A CVM não publica ITR do quarto trimestre: é o anual menos os três primeiros.']);
  if (p.consolidado === false) marcas.push(['ind.', 'A companhia não publica demonstração consolidada: esta é a individual.']);
  if (p.perimetroMisto) marcas.push(['*', p.notaPerimetro || 'Perímetro misto: o trimestre mistura operação reapresentada e original.']);
  if (modo === 'anual' && fin(p.mesesDoFluxo) && p.mesesDoFluxo !== 12) marcas.push([`${p.mesesDoFluxo}m`, `Exercício de ${p.mesesDoFluxo} meses.`]);
  // Quem só publicou o acumulado (semestre, nove meses) não tem o trimestre isolado: a coluna diz quantos meses ela soma.
  if (modo === 'trimestral' && fin(p.mesesDoFluxo) && p.mesesDoFluxo !== 3) marcas.push([`${p.mesesDoFluxo}m`, `Fluxo de ${p.mesesDoFluxo} meses: a companhia não publicou o trimestre isolado.`]);
  const titulo = `${modo === 'anual' ? 'Exercício' : 'Trimestre'} encerrado em ${fmt.data(p.fim)}${p.tipo ? ` (${p.tipo})` : ''}`;
  return `<th title="${esc(titulo)}">${esc(rotuloDo(p, modo))}${marcas.map(([m, t]) => `<span class="ac-res-marca" title="${esc(t)}">${esc(m)}</span>`).join('')}</th>`;
}

function celulaHtml(p, linha, { casas, financeira, comparacao, colorir, modo }) {
  const campo = linha.campo;
  const v = p[campo];
  if (!fin(v)) return `<td>${traco(motivoDaCelula(p, campo, financeira))}</td>`;

  const notas = [];
  const estimado = Array.isArray(p.estimados) && p.estimados.includes(campo);
  if (estimado) notas.push(ESTIMADO[campo] || 'Estimado a partir de linhas de texto livre.');
  if (Array.isArray(p.corrigidos) && p.corrigidos.includes(campo)) {
    notas.push(`Corrigido na conferência: ${p.motivosCorrecao?.[campo] || p.origens?.[campo] || 'identidade da demonstração'}.`);
  } else if (p.origens?.[campo]) {
    notas.push(`Origem: ${p.origens[campo]}.`);
  }
  if (p.perimetroMisto && FLUXOS.has(campo)) notas.push(p.notaPerimetro || 'Perímetro misto.');

  let varHtml = '';
  if (comparacao) {
    const r = variacao(v, comparacao[campo]);
    const contra = `contra ${rotuloDo(comparacao, modo)}`;
    if (r?.ns) varHtml = `<span class="ac-res-var ac-res-var-ns" title="${esc(r.grande ? `variação acima de 300% ${contra}: a base era pequena` : `mudou de sinal ${contra}: a variação percentual não tem leitura`)}">n.s.</span>`;
    else if (r) {
      const tom = !colorir || Math.abs(r.rel) < 0.005 ? '' : r.efeito > 0 ? ' ac-res-var-alta' : ' ac-res-var-baixa';
      varHtml = `<span class="ac-res-var${tom}" title="${esc(contra)}">${fmt.pct(r.rel, 1)}</span>`;
    }
  }

  const titulo = notas.length ? ` title="${esc(notas.join(' '))}"` : '';
  // O "e" já marca o estimado; o sublinhado fica para o que só o hover conta (correção, origem, perímetro).
  const sublinhar = notas.length > (estimado ? 1 : 0);
  const exato = !titulo && Math.abs(v / 1e6) < 0.5 * 10 ** -casas ? ` title="${esc(`${fmt.numero(v, 0)} reais`)}"` : '';
  return `<td><span class="num${sublinhar ? ' ac-res-nota' : ''}"${titulo || exato}>${emMilhoes(v, casas)}${estimado ? '<sup class="ac-res-est">e</sup>' : ''}</span>${varHtml}</td>`;
}

function tabelaHtml(d, est) {
  const modo = modoEfetivo(d, est.modo);
  const todos = periodosDe(d, modo);
  if (!todos.length) return '';
  const vistos = janelaDe(d, modo, est);
  const ultimo = vistos[vistos.length - 1];
  const plano = ultimo.plano || 'industrial';
  const financeira = !!d?.linha?.financeira;
  const todas = linhasDa(est.dem, plano);

  // Linha sem número nem motivo na janela inteira some: uma fileira de traços não informa nada.
  const linhas = todas.filter((l) => vistos.some((p) => fin(p[l.campo]) || descarteDe(p, l.campo)));
  const escondidas = todas.filter((l) => !linhas.includes(l));
  // Em banco e seguradora a maior parte do que some é conta que o plano nem tem: dito à parte.
  const doPlano = plano !== 'industrial' ? escondidas.filter((l) => SO_INDUSTRIAL.has(l.campo)) : [];
  const semDado = escondidas.filter((l) => !doPlano.includes(l));
  const casas = casasDaTabela(vistos, linhas);

  const tipoVar = est.variacao[modo] || 'nenhuma';
  const colorir = est.dem === 'dre';
  const corpo = linhas.map((l) => {
    const celulas = vistos.map((p) => {
      const comparacao = periodoDeComparacao(todos, p, modo, tipoVar);
      return celulaHtml(p, l, { casas, financeira, colorir, comparacao, modo });
    }).join('');
    const rotulo = l.explicacao
      ? `<span class="ac-rotulo-ind" title="${esc(l.explicacao)}">${esc(l.rotulo)}</span>`
      : esc(l.rotulo);
    return `<tr class="ac-res-n${l.nivel === 1 ? 1 : 0}"><td class="txt ac-res-conta">${rotulo}</td>${celulas}</tr>`;
  }).join('');

  const planos = [...new Set(vistos.map((p) => p.plano).filter(Boolean))];
  const avisos = [];
  if (planos.length > 1) {
    const troca = vistos.find((p, i) => i > 0 && p.plano !== vistos[i - 1].plano);
    avisos.push(`O plano de contas mudou em ${rotuloDo(troca, modo)} (de ${vistos[vistos.indexOf(troca) - 1].plano} para ${troca.plano}): as linhas dos dois lados da troca não se comparam.`);
  }
  if (doPlano.length && linhas.length) {
    avisos.push(`Não existem no plano de contas ${plano === 'financeiro' ? 'de banco' : 'de seguradora'}: ${doPlano.map((l) => l.rotulo).join(', ')}.`);
  }
  if (semDado.length && linhas.length) {
    avisos.push(`Sem dado na janela, fora da tabela: ${semDado.map((l) => l.rotulo).join(', ')}.`);
  }
  if (vistos.some((p) => p.estimados?.length) && linhas.some((l) => ESTIMADO[l.campo])) {
    avisos.push('"e" marca número estimado: capex e dividendos pagos são somas de linhas de texto livre da DFC, e o fluxo de caixa livre herda a estimativa.');
  }
  // Que a coluna é o trimestre isolado já está escrito ao lado do seletor.

  const corpoTabela = linhas.length
    ? `<div class="tabela-envolve ac-res-envolve"><table class="tabela ac-res-tabela">
        <thead><tr><th class="txt">R$ milhões</th>${vistos.map((p) => cabecalhoDoPeriodo(p, modo)).join('')}</tr></thead>
        <tbody>${corpo}</tbody>
      </table></div>`
    : `<div class="cartao-corpo">${recado('Nenhuma linha desta demonstração foi publicada no período.')}</div>`;

  return `${corpoTabela}
    ${avisos.length ? `<div class="cartao-corpo ac-res-rodape">${avisos.map((a) => recado(a)).join('')}</div>` : ''}`;
}

function cartaoTabelaHtml(d, est) {
  const modo = modoEfetivo(d, est.modo);
  const periodos = periodosDe(d, modo);
  const ultimo = periodos[periodos.length - 1];
  const origem = ultimo?.consolidado === false ? 'individual' : 'consolidado';
  return `<div class="cartao ac-res-demo">
    <div class="cartao-cabeca ac-res-cabeca">
      <div><h3>Demonstrações</h3><span class="rotulo">CVM · ${origem}${ultimo ? ` · até ${esc(fmt.data(ultimo.fim))}` : ''}</span></div>
      <div class="ac-res-controles">
        ${abasHtml(DEMONSTRACOES, est.dem, 'ac-res-dem')}
        ${abasHtml(VARIACOES[modo], est.variacao[modo], 'ac-res-var')}
      </div>
    </div>
    <div class="ac-res-tabela-lugar">${tabelaHtml(d, est)}</div>
  </div>`;
}

// ---------------------------------------------------------------- resumo

/*
 * O número herói de cada bloco é o de doze meses, que é a mesma régua dos
 * múltiplos. Ao lado, o último trimestre contra o mesmo do ano anterior: é a
 * pergunta que a mesa faz no dia da divulgação.
 */
function resumoHtml(d) {
  const l = d?.linha;
  if (!l?.indicadores) return '';
  const tri = periodosDe(d, 'trimestral');
  const ultimo = tri[tri.length - 1] || null;
  const mesmoDoAno = ultimo ? periodoDeComparacao(tri, ultimo, 'trimestral', 'ano') : null;
  const plano = l.plano || ultimo?.plano || 'industrial';
  const motivos = d.ficha?.motivos || null;

  const itens = l.financeira
    ? [['receita12m', 'receita'], ['lucro12m', 'lucro'], ['margemLiquida', 'margemLiquida'], ['roe', null]]
    : [['receita12m', 'receita'], ['ebitda12m', 'ebitda'], ['lucro12m', 'lucro'], ['margemLiquida', 'margemLiquida']];

  const campoDoTrimestre = (chave, p) => {
    if (chave !== 'lucro') return p?.[chave];
    return fin(p?.lucroControladores) ? p.lucroControladores : p?.lucroLiquido;
  };

  const kpis = itens.map(([chave, doTri]) => {
    const e = indicador(chave);
    const rotulo = chave === 'receita12m' ? `${rotuloDaReceita(plano)} 12m` : e.rotulo;
    let nota = '';
    if (doTri && ultimo) {
      const v = campoDoTrimestre(doTri, ultimo);
      const ant = mesmoDoAno ? campoDoTrimestre(doTri, mesmoDoAno) : null;
      const quando = rotuloDo(ultimo, 'trimestral');
      if (doTri === 'margemLiquida') {
        if (fin(v)) nota = `${quando}: ${fmt.pct(v, 1, false)}${fin(ant) ? `, ${fmt.pct(ant, 1, false)} um ano antes` : ''}`;
      } else if (fin(v)) {
        const r = variacao(v, ant);
        nota = `${quando}: ${fmt.moedaCurta(v)}${r?.rel != null ? `, ${fmt.pct(r.rel, 1)} a/a` : r?.ns ? ', sinal trocado a/a' : ''}`;
      }
    }
    const distorcao = chave === 'lucro12m' ? l.distorcoes?.lucro : null;
    if (distorcao?.fim && fin(distorcao.fatia)) {
      nota = `${nota ? `${nota}; ` : ''}${rotuloDo({ fim: distorcao.fim }, 'trimestral')} responde por ${fmt.pct(distorcao.fatia, 0, false)} dos 12 meses`;
    }
    return `<div class="kpi"><span class="kpi-rotulo" title="${esc(e.explicacao)}">${esc(rotulo)}</span>
      <span class="kpi-valor">${indicadorHtml(chave, l.indicadores[chave], { linha: l, motivos })}</span>
      <span class="kpi-nota">${esc(nota)}</span></div>`;
  }).join('');

  const base = l.baseIndicadores;
  const rotuloBase = base?.fim
    ? `${base.tipo === '12 meses' ? 'últimos 12 meses publicados' : 'último exercício'} até ${fmt.data(base.fim)}`
    : '';

  /*
   * Trimestre que sequestra os doze meses (`linha.distorcoes`) não é repetido
   * aqui: o servidor já o escreve em `linha.avisos`, que o cabeçalho da página
   * mostra acima de todas as abas. O KPI do lucro só diz, na nota, de qual
   * trimestre veio a fatia.
   */
  return `<div class="cartao ac-res-resumo">
    <div class="cartao-cabeca"><h3>Resultado em 12 meses</h3>${rotuloBase ? `<span class="rotulo">${esc(rotuloBase)}</span>` : ''}</div>
    <div class="faixa-kpi">${kpis}</div>
  </div>`;
}

// ---------------------------------------------------------------- gráficos

function janelaDosGraficos(d, modo, est) {
  return janelaDe(d, modo, est);
}

const valoresDe = (lista, campo) => lista.map((p) => (fin(p?.[campo]) ? p[campo] : null));
const temAlgum = (valores) => valores.some(fin);

/*
 * Quais gráficos existem para esta empresa. Banco não tem dívida líquida nem
 * EBITDA; e o fluxo de caixa livre de banco mistura captação e crédito no
 * operacional, então o gráfico sairia com cara de geração de caixa sem ser.
 */
function graficosDa(d, modo, est = null) {
  const lista = janelaDosGraficos(d, modo, est);
  if (!lista.length) return [];
  const financeira = !!d?.linha?.financeira;
  const plano = lista[lista.length - 1].plano || 'industrial';
  const saida = [];

  const receita = valoresDe(lista, 'receita');
  const lucro = valoresDe(lista, 'lucroLiquido');
  // Série sem número nenhum sai do gráfico e da legenda: legenda de série vazia promete o que não há.
  const receitaELucro = [
    { nome: rotuloDaReceita(plano), cor: 'var(--brand-vivo)', valores: receita },
    { nome: 'Lucro líquido', cor: 'var(--acento)', valores: lucro },
  ].filter((x) => temAlgum(x.valores));
  if (receitaELucro.length) {
    saida.push({
      id: 'receita',
      titulo: receitaELucro.length === 2 ? `${rotuloDaReceita(plano)} e lucro` : receitaELucro[0].nome,
      rotulo: modo === 'anual' ? 'por exercício' : 'por trimestre',
      tipo: 'barras',
      series: receitaELucro,
    });
  }

  const margens = [
    ['margemBruta', 'var(--acento)'], ['margemEbitda', 'var(--brand-vivo)'], ['margemEbit', 'var(--ouro)'], ['margemLiquida', 'var(--alta)'],
  ].map(([campo, cor]) => ({ nome: indicador(campo).rotulo, cor, valores: valoresDe(lista, campo) })).filter((s) => temAlgum(s.valores));
  if (margens.length) saida.push({ id: 'margens', titulo: margens.length === 1 ? margens[0].nome : 'Margens', rotulo: 'sobre a receita do período', tipo: 'linhas', series: margens });

  const divida = valoresDe(lista, 'dividaLiquida');
  if (!financeira && temAlgum(divida)) {
    const ebitda = valoresDe(lista, 'ebitda');
    const rotuloRazao = indicador('divLiqEbitda').rotulo;
    saida.push({
      id: 'divida', titulo: 'Dívida líquida e EBITDA', rotulo: modo === 'anual' ? 'por exercício' : 'dívida no fim do trimestre, EBITDA do trimestre',
      tipo: 'barras',
      series: [
        // Dívida sem cor de alerta: o que diz se ela pesa é a razão sobre o EBITDA, não a barra.
        { nome: 'Dívida líquida', cor: 'var(--ouro)', valores: divida },
        { nome: modo === 'anual' ? 'EBITDA' : 'EBITDA do trimestre', cor: 'var(--brand-vivo)', valores: ebitda },
      ].filter((x) => temAlgum(x.valores)),
      // A razão vem pronta do servidor (no trimestre, sobre o EBITDA de 12 meses): a dica só a mostra.
      titulos: lista.map((p) => `${rotuloDo(p, modo)}${fin(p.divLiqEbitda) ? ` · ${rotuloRazao}${modo === 'anual' ? '' : ' 12m'} ${formatarIndicador('divLiqEbitda', p.divLiqEbitda)}` : ''}`),
    });
  }

  const fco = valoresDe(lista, 'caixaOperacional');
  if (!financeira && temAlgum(fco)) {
    const series = [
      { nome: 'Caixa das operações', cor: 'var(--acento)', valores: fco },
      { nome: 'Capex (estimado)', cor: 'var(--ouro)', valores: valoresDe(lista, 'capex') },
      { nome: 'FCF (estimado)', cor: 'var(--alta)', valores: valoresDe(lista, 'fcf') },
    ].filter((x) => temAlgum(x.valores));
    saida.push({ id: 'caixa', titulo: 'Fluxo de caixa', rotulo: series.length > 1 ? 'capex e FCF estimados' : 'sem capex publicado', tipo: 'barras', series });
  }
  return saida.map((g) => ({ ...g, rotulos: lista.map((p) => rotuloDo(p, modo)) }));
}

function graficosHtml(d, est) {
  const modo = modoEfetivo(d, est.modo);
  const graficos = graficosDa(d, modo, est);
  if (!graficos.length) return '';
  // Um gráfico só ocupa a largura toda; metade da tela vazia ao lado parece que falta algo.
  return `<div class="grade ${graficos.length > 1 ? 'g-2 ' : ''}ac-res-graficos">${graficos.map((g) => `<div class="cartao">
      <div class="cartao-cabeca"><h3>${esc(g.titulo)}</h3><span class="rotulo">${esc(g.rotulo)}</span></div>
      <div class="cartao-corpo"><div class="ac-res-grafico" data-ac-res-grafico="${esc(g.id)}"></div></div>
    </div>`).join('')}</div>`;
}

function desenharGraficos(caixa, d, est) {
  const modo = modoEfetivo(d, est.modo);
  const limpezas = [];
  for (const g of graficosDa(d, modo, est)) {
    const el = caixa.querySelector(`[data-ac-res-grafico="${g.id}"]`);
    if (!el) continue;
    if (g.tipo === 'barras') {
      limpezas.push(barrasAgrupadas(el, { rotulos: g.rotulos, series: g.series, titulos: g.titulos || null, legenda: true, altura: 230 }));
    } else {
      limpezas.push(linhasMultiplas(el, {
        rotulos: g.rotulos, series: g.series, legenda: g.series.length > 1, altura: 230,
        formatar: (v) => fmt.pct(v, 1, false),
        formatarEixo: (v) => fmt.pct(v, 0, false),
      }));
    }
  }
  return () => limpezas.forEach((f) => f && f());
}

// ===========================================================================
// Aba
// ===========================================================================

function disponivel(d) {
  return periodosDe(d, 'anual').length > 0 || periodosDe(d, 'trimestral').length > 0;
}

function barraHtml(d, est) {
  const modo = modoEfetivo(d, est.modo);
  const semTri = !periodosDe(d, 'trimestral').length;
  const semAnual = !periodosDe(d, 'anual').length;
  return `<div class="ac-res-barra">
    ${abasHtml([{ id: 'anual', rotulo: 'Anual' }, { id: 'trimestral', rotulo: 'Trimestral' }], modo, 'ac-res-modo', {
      desabilitadas: {
        ...(semTri ? { trimestral: 'sem demonstração trimestral para esta companhia' } : {}),
        ...(semAnual ? { anual: 'sem demonstração anual para esta companhia' } : {}),
      },
    })}
    ${janelaHtml(d, est, modo)}
    <span class="ac-res-fonte">${modo === 'anual' ? 'Exercícios (DFP)' : 'Trimestres isolados (ITR; o 4º é o anual menos os três primeiros)'}</span>
  </div>`;
}

/** "10 anos | Desde 2010": só aparece quando o histórico longo tem mais que a janela. */
function janelaHtml(d, est, modo) {
  const todos = periodosDe(d, modo);
  if (todos.length <= JANELA[modo]) return '';
  const desde = rotuloDo(todos[0], modo);
  return abasHtml([
    { id: 'janela', rotulo: modo === 'anual' ? `${JANELA.anual} anos` : `${JANELA.trimestral} trimestres` },
    { id: 'tudo', rotulo: `Desde ${desde}` },
  ], est.tudo[modo] ? 'tudo' : 'janela', 'ac-res-janela');
}

function html(d, ctx) {
  if (!disponivel(d)) return '';
  const est = estadoDa(ctx);
  return `<div class="grade ac-res">
    ${resumoHtml(d)}
    <div class="ac-res-modo-lugar">${barraHtml(d, est)}</div>
    <div class="ac-res-graficos-lugar">${graficosHtml(d, est)}</div>
    ${cartaoTabelaHtml(d, est)}
  </div>`;
}

/** Ouvinte delegado que sabe se desfazer (o `delegar` do ui.js não devolve a limpeza). */
function ouvir(el, tipo, seletor, fn) {
  const h = (ev) => {
    const alvo = ev.target?.closest?.(seletor);
    if (alvo && el.contains(alvo)) fn(ev, alvo);
  };
  el.addEventListener(tipo, h);
  return () => el.removeEventListener(tipo, h);
}

// O mais recente fica à direita, e no celular é ele que tem de aparecer primeiro.
function rolarParaOFim(caixa) {
  const env = caixa.querySelector('.ac-res-envolve');
  if (env) env.scrollLeft = env.scrollWidth;
}

function montar(raiz, d, ctx) {
  const caixa = raiz?.classList?.contains('ac-res') ? raiz : raiz?.querySelector('.ac-res');
  if (!caixa) return () => {};
  const est = estadoDa(ctx);
  let limparGraficos = desenharGraficos(caixa, d, est);
  rolarParaOFim(caixa);

  const redesenharTabela = () => {
    const lugar = caixa.querySelector('.ac-res-demo');
    if (!lugar) return;
    const novo = document.createElement('div');
    novo.innerHTML = cartaoTabelaHtml(d, est);
    lugar.replaceWith(novo.firstElementChild);
    rolarParaOFim(caixa);
  };

  /*
   * A troca anual/trimestral redesenha os gráficos e a tabela, e só eles:
   * recarregar a aba inteira jogaria fora a posição de rolagem por causa de
   * uma escolha de exibição.
   */
  // Barra, gráficos e tabela, sem recarregar a aba (a rolagem da página fica onde estava).
  const redesenharTudo = () => {
    limparGraficos();
    caixa.querySelector('.ac-res-modo-lugar').innerHTML = barraHtml(d, est);
    caixa.querySelector('.ac-res-graficos-lugar').innerHTML = graficosHtml(d, est);
    limparGraficos = desenharGraficos(caixa, d, est);
    redesenharTabela();
  };

  const trocarModo = (modo) => {
    if (modo === est.modo) return;
    est.modo = modo;
    redesenharTudo();
  };

  // O histórico longo chega depois da primeira pintura: a aba abre com a ficha e ganha os anos antigos.
  let viva = true;
  if (!longoDe.has(d)) {
    baixarLongo(d?.linha?.prefixo).then((longo) => {
      if (!viva || !longo || (!longo.anual?.length && !longo.trimestral?.length)) return;
      longoDe.set(d, { anual: longo.anual || [], trimestral: longo.trimestral || [] });
      redesenharTudo();
    });
  }

  const desligar = [
    ouvir(caixa, 'click', '[data-ac-res-modo]', (ev, el) => { if (!el.disabled) trocarModo(el.dataset.acResModo); }),
    ouvir(caixa, 'click', '[data-ac-res-janela]', (ev, el) => {
      const modo = modoEfetivo(d, est.modo);
      const tudo = el.dataset.acResJanela === 'tudo';
      if (est.tudo[modo] === tudo) return;
      est.tudo[modo] = tudo;
      redesenharTudo();
    }),
    ouvir(caixa, 'click', '[data-ac-res-dem]', (ev, el) => {
      if (el.dataset.acResDem === est.dem) return;
      est.dem = el.dataset.acResDem;
      redesenharTabela();
    }),
    ouvir(caixa, 'click', '[data-ac-res-var]', (ev, el) => {
      const modo = modoEfetivo(d, est.modo);
      if (est.variacao[modo] === el.dataset.acResVar) return;
      est.variacao[modo] = el.dataset.acResVar;
      redesenharTabela();
    }),
  ];

  return () => {
    viva = false;
    limparGraficos();
    desligar.forEach((f) => f());
  };
}

export default { id: 'resultados', rotulo: 'Resultados', disponivel, html, montar };

// Para teste em Node: as peças puras da aba.
export const _teste = { periodoDeComparacao, variacao, motivoDaCelula, linhasDa, casasDaTabela, graficosDa, modoEfetivo };
