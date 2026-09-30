// Tela Busca avançada (#/acoes): o universo inteiro filtrado por indicador.
//
// O servidor manda as ~460 linhas de uma vez, em tabela compacta
// (/api/ativo?universo=1), e daí em diante tudo acontece em memória: filtrar,
// ordenar, trocar coluna e exportar não voltam ao servidor. É isso que deixa a
// tela responder a cada tecla. Nenhum indicador é recalculado aqui; os números
// chegam prontos e passam pelo catálogo para ganhar rótulo e formato.

import * as fmt from '../fmt.js';
import { esc, estadoVazio, abrirModal, fecharModal, baixarArquivo, delegar } from '../ui.js';
import {
  pegarAtivo, lerPreferencia, gravarPreferencia, chaveDeBusca, nomeSetor, papelHtml, recado, traco, linkEmpresa,
  comAbasDeAcoes,
} from '../ativo/comum.js';
import {
  CATALOGO, GRUPOS, INDICADOR, leitorDoUniverso, indicadorHtml, formatarIndicador,
} from '../ativo/catalogo.js';

const fin = Number.isFinite;

// ===========================================================================
// Estado da tela
// ===========================================================================

/*
 * Os filtros vivem em memória do módulo, não no localStorage.
 *
 * Abrir uma empresa da lista e voltar é o gesto mais comum da tela, e voltar
 * com os filtros zerados obrigaria a montar tudo de novo. Guardar no navegador
 * para sempre, por outro lado, faria a tela abrir dias depois com um filtro
 * esquecido escondendo metade do mercado. A memória do módulo cobre o primeiro
 * caso e some no recarregar. As COLUNAS, que são gosto e não pergunta, ficam
 * guardadas (ver `lerColunas`).
 */
const TIPOS = {
  acoes: { rotulo: 'Ações e units', universo: 'ações e units', tipos: new Set(['acao', 'unit']) },
  todos: { rotulo: 'Todos os papéis', universo: 'papéis do universo', tipos: null },
  bdr: { rotulo: 'BDRs', universo: 'BDRs', tipos: new Set(['bdr']) },
  etf: { rotulo: 'ETFs', universo: 'ETFs', tipos: new Set(['etf']) },
};

const LIQUIDEZES = [
  [0, 'Qualquer'],
  [1e5, 'R$ 100 mil por dia'],
  [5e5, 'R$ 500 mil por dia'],
  [1e6, 'R$ 1 milhão por dia'],
  [5e6, 'R$ 5 milhões por dia'],
  [1e7, 'R$ 10 milhões por dia'],
  [5e7, 'R$ 50 milhões por dia'],
];

const ORDEM_PADRAO = { chave: 'valorDeMercado', dir: 'desc' };

function estadoInicial() {
  return {
    preset: null,
    nota: null,
    texto: '',
    tipo: 'acoes',
    setor: '',
    subsetor: '',
    segmento: '',
    liquidezMin: 0,
    soResearch: false,
    excluirFinanceiras: false,
    // [{ chave, min, max }] na unidade do dado (fração no percentual), ou { chave, igual }.
    faixas: [],
    ordem: { ...ORDEM_PADRAO },
  };
}

let memoria = null;
let pedidoPendente = null;

/**
 * Abre a busca avançada já montada: o "ver todos" dos rankings do hub.
 *
 * A rota #/acoes não tem alvo (rotas.js), e `#/acoes/x` seria lido como id de
 * carteira, o que reescreveria os links da lateral. Por isso o pedido passa
 * pela memória do módulo e a navegação é para a rota limpa.
 *
 * @param pedido { ordem: {chave, dir}, faixas, liquidezMin, tipo, soResearch,
 *   excluirFinanceiras, nota } (qualquer campo de estadoInicial)
 */
export function pedirBuscaAvancada(pedido = {}) {
  pedidoPendente = pedido;
  location.hash = '#/acoes';
}

// ===========================================================================
// Estratégias prontas
// ===========================================================================

/*
 * Cada estratégia é só um conjunto de filtros e uma ordem: aplicada, ela vira
 * filtros comuns na tela, que dá para ajustar à mão. Os cortes são os
 * clássicos de cada autor, e a descrição diz quais são, para ninguém achar que
 * "Graham" é uma caixa-preta.
 *
 * Um filtro de faixa exige o número: indicador que não existe para banco
 * (EV/EBITDA, liquidez corrente) tira o banco do resultado, e a tela avisa.
 */
const PRESETS = [
  {
    id: 'graham', rotulo: 'Graham',
    descricao: 'Investidor defensivo de Benjamin Graham: P/L até 15 e P/VP até 1,5 (o produto fica dentro de 22,5), liquidez corrente acima de 1,5 e lucro que cresceu em cinco anos.',
    faixas: [{ chave: 'pl', min: 0, max: 15 }, { chave: 'pvp', min: 0, max: 1.5 }, { chave: 'liquidezCorrente', min: 1.5 }, { chave: 'cagrLucro5', min: 0 }],
    liquidezMin: 1e6, ordem: { chave: 'pl', dir: 'asc' },
  },
  {
    id: 'bazin', rotulo: 'Dividendos (Bazin)',
    descricao: 'Décio Bazin: dividend yield de pelo menos 6% em 12 meses, com P/L até 15 para o provento caber no lucro. O preço-teto de cada empresa está na aba Valuation.',
    faixas: [{ chave: 'dy', min: 0.06 }, { chave: 'pl', min: 0, max: 15 }],
    liquidezMin: 1e6, ordem: { chave: 'dy', dir: 'desc' },
  },
  {
    id: 'magica', rotulo: 'Fórmula Mágica',
    descricao: 'Joel Greenblatt: posto no earnings yield (EBIT sobre valor da firma) somado ao posto no retorno sobre capital. As 30 primeiras do ranking, que já tira financeiras, concessões e quem negocia menos de R$ 1 milhão por dia.',
    faixas: [{ chave: 'magicRank', min: 1, max: 30 }],
    liquidezMin: 0, ordem: { chave: 'magicRank', dir: 'asc' },
  },
  {
    id: 'qualidade', rotulo: 'Qualidade',
    descricao: 'ROE acima de 15%, margem líquida acima de 10% e lucro crescendo em cinco anos, ordenado pelo fator qualidade.',
    faixas: [{ chave: 'roe', min: 0.15 }, { chave: 'margemLiquida', min: 0.10 }, { chave: 'cagrLucro5', min: 0 }],
    liquidezMin: 1e6, ordem: { chave: 'fatorQualidade', dir: 'desc' },
  },
  {
    id: 'valor', rotulo: 'Valor profundo',
    descricao: 'Abaixo do patrimônio (P/VP até 1) e a menos de 8 vezes o lucro, ordenado pelo fator valor.',
    faixas: [{ chave: 'pvp', min: 0, max: 1 }, { chave: 'pl', min: 0, max: 8 }],
    liquidezMin: 1e6, ordem: { chave: 'fatorValor', dir: 'desc' },
  },
  {
    id: 'momento', rotulo: 'Momento',
    descricao: 'Alta de pelo menos 10% em 12 meses, preço acima da média de 200 pregões e a menos de 10% da máxima de 52 semanas.',
    faixas: [{ chave: 'a1', min: 0.10 }, { chave: 'acimaMm200', igual: true }, { chave: 'distMax52', min: -0.10 }],
    liquidezMin: 1e6, ordem: { chave: 'fatorMomento', dir: 'desc' },
  },
  {
    id: 'small', rotulo: 'Small caps',
    descricao: 'Valor de mercado até R$ 5 bilhões com pelo menos R$ 1 milhão negociado por dia, ordenado pela liquidez.',
    faixas: [{ chave: 'valorDeMercado', max: 5e9 }],
    liquidezMin: 1e6, ordem: { chave: 'liquidez', dir: 'desc' },
  },
];

function aplicarPreset(id) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return estadoInicial();
  return {
    ...estadoInicial(),
    preset: p.id,
    liquidezMin: p.liquidezMin || 0,
    faixas: p.faixas.map((f) => ({ ...f })),
    ordem: { ...p.ordem },
  };
}

function aplicarPedido(pedido) {
  const base = estadoInicial();
  return {
    ...base,
    ...pedido,
    preset: null,
    faixas: Array.isArray(pedido.faixas) ? pedido.faixas.map((f) => ({ ...f })) : [],
    ordem: pedido.ordem?.chave ? { chave: pedido.ordem.chave, dir: pedido.ordem.dir === 'asc' ? 'asc' : 'desc' } : { ...ORDEM_PADRAO },
  };
}

// ===========================================================================
// Colunas
// ===========================================================================

const COLUNAS_PADRAO = ['valorDeMercado', 'dy', 'pl', 'pvp', 'evEbitda', 'roe', 'margemLiquida', 'divLiqEbitda', 'a1', 'liquidez'];
const CHAVE_COLUNAS = 'acoes.colunas.v1';

// Colunas que não são indicador: a classificação da B3.
const COLUNA_SEGMENTO = 'segmento';

function lerColunas(disponiveis) {
  const validas = new Set([COLUNA_SEGMENTO, ...disponiveis.map((e) => e.chave)]);
  const guardadas = lerPreferencia(CHAVE_COLUNAS, null);
  const lista = Array.isArray(guardadas) ? [...new Set(guardadas.filter((c) => validas.has(c)))] : [];
  return lista.length ? lista : COLUNAS_PADRAO.filter((c) => validas.has(c));
}

// ===========================================================================
// Base: as linhas do universo lidas uma vez
// ===========================================================================

/*
 * A linha compacta vira objeto uma vez só, na chegada. Filtrar a cada tecla
 * relendo o vetor pela posição da coluna custaria pouco, mas o `contexto` (o
 * que o catálogo precisa para explicar um traço) seria remontado a cada
 * célula nula, e são milhares.
 */
function prepararBase(resposta) {
  const campos = resposta?.campos || [];
  const ler = leitorDoUniverso(campos);
  const existe = new Set(campos);
  const linhas = (resposta?.linhas || []).map((arr) => {
    const t = ler(arr, 't');
    const temResearch = ler(arr, 'temResearch') === true;
    const lin = {
      arr,
      t,
      p: ler(arr, 'p'),
      n: ler(arr, 'n') || '',
      tipo: ler(arr, 'tipo'),
      setor: ler(arr, 'setor'),
      subsetor: ler(arr, 'subsetor'),
      segmento: ler(arr, 'segmento'),
      financeira: ler(arr, 'financeira') === true,
      temFundamentos: ler(arr, 'temFundamentos') !== false,
      temResearch,
    };
    lin.chave = chaveDeBusca(`${t} ${lin.p || ''} ${lin.n}`);
    // O mínimo que `motivoNulo` lê para dizer por que a célula é um traço.
    lin.contexto = {
      financeira: lin.financeira,
      temFundamentos: lin.temFundamentos,
      semCotacao: !fin(ler(arr, 'preco')),
      research: temResearch ? {} : null,
      indicadores: Object.fromEntries(['lucro12m', 'patrimonio', 'ebitda12m', 'ebit12m', 'receita12m', 'ativoTotal'].map((c) => [c, ler(arr, c)])),
      scores: { piotroskiMax: ler(arr, 'piotroskiMax') },
    };
    return lin;
  }).filter((lin) => lin.t);

  const disponiveis = CATALOGO.filter((e) => e.universo && existe.has(e.universo) && !e.auxiliar);
  return {
    ler,
    linhas,
    disponiveis,
    dataPreco: resposta?.dataPreco || null,
    geradoEm: resposta?.geradoEm || null,
    criterios: resposta?.criterios || null,
  };
}

function valorDe(base, lin, chave) {
  if (chave === COLUNA_SEGMENTO) return lin.segmento || null;
  return base.ler(lin.arr, chave);
}

// ===========================================================================
// Filtro e ordem
// ===========================================================================

const temIgual = (f) => Object.prototype.hasOwnProperty.call(f, 'igual');

/** Filtro vazio (recém-adicionado, sem número) não filtra nada. */
function faixaAtiva(f) {
  if (temIgual(f)) return f.igual !== null && f.igual !== '' && f.igual !== undefined;
  return fin(f.min) || fin(f.max);
}

function passaNaFaixa(v, f) {
  if (!faixaAtiva(f)) return true;
  if (temIgual(f)) return v === f.igual;
  if (!fin(v)) return false;
  if (fin(f.min) && v < f.min) return false;
  if (fin(f.max) && v > f.max) return false;
  return true;
}

function filtrar(base, m, { semFaixa = -1 } = {}) {
  const q = chaveDeBusca(m.texto).trim();
  const tipos = TIPOS[m.tipo]?.tipos || null;
  const faixas = m.faixas.filter((f, i) => i !== semFaixa && faixaAtiva(f));
  return base.linhas.filter((lin) => {
    if (tipos && !tipos.has(lin.tipo)) return false;
    if (m.setor && lin.setor !== m.setor) return false;
    if (m.subsetor && lin.subsetor !== m.subsetor) return false;
    if (m.segmento && lin.segmento !== m.segmento) return false;
    if (m.soResearch && !lin.temResearch) return false;
    if (m.excluirFinanceiras && lin.financeira) return false;
    if (m.liquidezMin > 0 && !(base.ler(lin.arr, 'liquidez') >= m.liquidezMin)) return false;
    for (const f of faixas) if (!passaNaFaixa(valorDe(base, lin, f.chave), f)) return false;
    if (q && !lin.chave.includes(q)) return false;
    return true;
  });
}

const vazio = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && !fin(v));

/*
 * Nulo vai para o fim nas duas direções.
 *
 * Ordenar "menor P/L primeiro" com o nulo valendo zero punha as empresas com
 * prejuízo no topo da lista de baratas, que é exatamente o erro que o traço
 * existe para evitar.
 */
function ordenar(base, lista, { chave, dir }) {
  const sinal = dir === 'asc' ? 1 : -1;
  const ler = chave === 'papel'
    ? (lin) => lin.t
    : chave === COLUNA_SEGMENTO ? (lin) => (lin.segmento ? nomeSetor(lin.segmento) : null) : (lin) => valorDe(base, lin, chave);
  const desempate = (a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0);
  return lista
    .map((lin) => ({ lin, v: ler(lin) }))
    .sort((a, b) => {
      const na = vazio(a.v);
      const nb = vazio(b.v);
      if (na || nb) return na && nb ? desempate(a.lin, b.lin) : na ? 1 : -1;
      if (typeof a.v === 'string') return sinal * a.v.localeCompare(b.v, 'pt-BR') || desempate(a.lin, b.lin);
      if (typeof a.v === 'boolean') return sinal * (Number(a.v) - Number(b.v)) || desempate(a.lin, b.lin);
      return sinal * (a.v - b.v) || desempate(a.lin, b.lin);
    })
    .map((x) => x.lin);
}

/** Direção do primeiro clique numa coluna: o melhor primeiro. */
function direcaoInicial(chave) {
  if (chave === 'papel' || chave === COLUNA_SEGMENTO) return 'asc';
  return INDICADOR[chave]?.menorEhMelhor === true ? 'asc' : 'desc';
}

// ===========================================================================
// Unidade dos campos de faixa
// ===========================================================================

/*
 * O campo aceita o número como a tela o mostra, não como o servidor o guarda.
 *
 * DY de 6% chega como 0,06; pedir que alguém digite 0,06 é convite para o
 * filtro "DY acima de 6" que não devolve nada (seria 600%). Percentual se
 * digita em pontos, valor em reais grande em milhões, e a unidade fica escrita
 * ao lado do campo.
 */
function unidadeDe(chave) {
  const e = INDICADOR[chave];
  switch (e?.formato) {
    case '%': return { rotulo: '%', escala: 100 };
    case 'R$ curto': return { rotulo: 'R$ mi', escala: 1e-6 };
    case 'R$': return { rotulo: 'R$', escala: 1 };
    case 'x': return { rotulo: 'x', escala: 1 };
    case 'nota': return { rotulo: '0 a 100', escala: 1 };
    case 'pontos': return { rotulo: 'pontos', escala: 1 };
    case 'int': return { rotulo: chave === 'magicRank' ? 'posição' : '', escala: 1 };
    default: return { rotulo: '', escala: 1 };
  }
}

function paraCampo(chave, v) {
  if (!fin(v)) return '';
  const { escala } = unidadeDe(chave);
  return String(Number((v * escala).toFixed(4))).replace('.', ',');
}

function doCampo(chave, texto) {
  const bruto = String(texto ?? '').trim();
  if (!bruto) return { valor: null, ok: true };
  const n = fmt.lerNumero(bruto);
  if (!fin(n)) return { valor: null, ok: false };
  return { valor: n / unidadeDe(chave).escala, ok: true };
}

function mediana(numeros) {
  if (!numeros.length) return null;
  const o = [...numeros].sort((a, b) => a - b);
  const meio = Math.floor(o.length / 2);
  return o.length % 2 ? o[meio] : (o[meio - 1] + o[meio]) / 2;
}

// ===========================================================================
// HTML
// ===========================================================================

function opcoes(lista, atual, rotuloTodos) {
  return `<option value="">${esc(rotuloTodos)}</option>${lista.map((v) => `<option value="${esc(v)}"${v === atual ? ' selected' : ''}>${esc(nomeSetor(v))}</option>`).join('')}`;
}

const unicos = (valores) => [...new Set(valores.filter(Boolean))].sort((a, b) => nomeSetor(a).localeCompare(nomeSetor(b), 'pt-BR'));

function opcoesDeIndicador(base) {
  return GRUPOS.map((g) => {
    const itens = base.disponiveis.filter((e) => e.grupo === g.id);
    if (!itens.length) return '';
    return `<optgroup label="${esc(g.rotulo)}">${itens.map((e) => `<option value="${esc(e.chave)}">${esc(e.rotulo)}</option>`).join('')}</optgroup>`;
  }).join('');
}

function esqueleto(base) {
  const presets = PRESETS.map((p) => `<button type="button" class="pilula ac-av-preset" data-preset="${p.id}" title="${esc(p.descricao)}">${esc(p.rotulo)}</button>`).join('');
  return `<div class="ac-av">
    <div class="cartao ac-av-filtros">
      <div class="cartao-cabeca ac-av-filtros-cabeca">
        <h3>Filtros</h3>
        <div class="pilulas ac-av-presets" role="group" aria-label="Estratégias prontas">${presets}</div>
      </div>
      <div class="ac-av-nota" id="ac-av-nota"></div>
      <details class="ac-av-recolhe" open>
      <summary class="ac-av-recolhe-rotulo">Mais filtros</summary>
      <div class="cartao-corpo ac-av-filtros-corpo">
        <div class="ac-av-filtros-grade">
          <div class="campo"><label for="ac-av-f-texto">Papel</label>
            <input class="entrada" id="ac-av-f-texto" type="search" autocomplete="off" spellcheck="false" placeholder="Ticker ou nome"></div>
          <div class="campo"><label for="ac-av-f-tipo">Tipo</label>
            <select class="entrada" id="ac-av-f-tipo">${Object.entries(TIPOS).map(([id, t]) => `<option value="${id}">${esc(t.rotulo)}</option>`).join('')}</select></div>
          <div class="campo"><label for="ac-av-f-setor">Setor</label><select class="entrada" id="ac-av-f-setor"></select></div>
          <div class="campo"><label for="ac-av-f-subsetor">Subsetor</label><select class="entrada" id="ac-av-f-subsetor"></select></div>
          <div class="campo"><label for="ac-av-f-segmento">Segmento</label><select class="entrada" id="ac-av-f-segmento"></select></div>
          <div class="campo"><label for="ac-av-f-liquidez" title="Volume financeiro médio por dia nos últimos 42 pregões">Liquidez mínima</label>
            <select class="entrada" id="ac-av-f-liquidez">${LIQUIDEZES.map(([v, r]) => `<option value="${v}">${esc(r)}</option>`).join('')}</select></div>
        </div>
        <div class="ac-av-filtros-chaves">
          <label class="interruptor"><input type="checkbox" id="ac-av-f-research"><span class="trilho"></span>Só com research</label>
          <label class="interruptor"><input type="checkbox" id="ac-av-f-financeiras"><span class="trilho"></span>Excluir financeiras</label>
        </div>
        <div class="ac-av-faixas" id="ac-av-faixas"></div>
        <div class="ac-av-faixas-pe">
          <select class="entrada ac-av-add" id="ac-av-add" aria-label="Adicionar filtro por indicador">
            <option value="">Adicionar filtro por indicador</option>
            ${opcoesDeIndicador(base)}
          </select>
          <button type="button" class="btn btn-fantasma btn-p" id="ac-av-limpar">Limpar filtros</button>
        </div>
      </div>
      </details>
    </div>

    <div class="cartao ac-av-resultado">
      <div class="cartao-cabeca">
        <div class="ac-av-contagem"><h3 id="ac-av-contagem">–</h3><span class="rotulo" id="ac-av-contagem-nota"></span></div>
        <div class="ac-av-resultado-acoes">
          <button type="button" class="btn btn-p" id="ac-av-colunas"><svg><use href="#i-ajustes"/></svg>Colunas</button>
          <button type="button" class="btn btn-p" id="ac-av-csv" title="Baixar a lista filtrada, na ordem da tela"><svg><use href="#i-baixar"/></svg>CSV</button>
        </div>
      </div>
      <div class="tabela-envolve ac-av-rola" id="ac-av-tabela"></div>
      <div class="cartao-corpo ac-av-resultado-pe" id="ac-av-pe"></div>
    </div>
  </div>`;
}

function faixaHtml(base, f, i) {
  const e = INDICADOR[f.chave];
  if (!e) return '';
  const grupo = GRUPOS.find((g) => g.id === e.grupo)?.rotulo || '';
  const tirar = `<button type="button" class="btn btn-fantasma btn-icone btn-p ac-av-faixa-tirar" data-tirar="${i}" aria-label="Tirar o filtro de ${esc(e.rotulo)}" title="Tirar o filtro"><svg><use href="#i-fechar"/></svg></button>`;
  const rotulo = `<span class="ac-av-faixa-rotulo"><span class="ac-rotulo-ind" title="${esc(e.explicacao)}">${esc(e.rotulo)}</span><small>${esc(grupo)}</small></span>`;

  if (e.formato === 'bool' || e.formato === 'texto') {
    const escolhas = e.formato === 'bool'
      ? [['', 'Qualquer'], ['true', 'Sim'], ['false', 'Não']]
      : [['', 'Qualquer'], ...unicos(base.linhas.map((lin) => valorDe(base, lin, f.chave))).map((v) => [v, v])];
    const atual = f.igual === true ? 'true' : f.igual === false ? 'false' : (f.igual ?? '');
    return `<div class="ac-av-faixa" data-i="${i}">
      ${rotulo}
      <select class="entrada ac-av-faixa-igual" data-i="${i}" aria-label="${esc(e.rotulo)}">
        ${escolhas.map(([v, r]) => `<option value="${esc(v)}"${String(atual) === v ? ' selected' : ''}>${esc(r)}</option>`).join('')}
      </select>
      ${tirar}
    </div>`;
  }

  const numeros = base.linhas.map((lin) => valorDe(base, lin, f.chave)).filter(fin);
  const med = mediana(numeros);
  const u = unidadeDe(f.chave);
  const dica = fin(med) ? `mediana do universo ${formatarIndicador(f.chave, med)}` : 'sem número no universo';
  return `<div class="ac-av-faixa" data-i="${i}">
    ${rotulo}
    <span class="ac-av-faixa-campos">
      <input class="entrada num" inputmode="decimal" autocomplete="off" data-i="${i}" data-lado="min" placeholder="mín" aria-label="${esc(e.rotulo)} mínimo" value="${esc(paraCampo(f.chave, f.min))}">
      <span class="ac-av-faixa-ate">a</span>
      <input class="entrada num" inputmode="decimal" autocomplete="off" data-i="${i}" data-lado="max" placeholder="máx" aria-label="${esc(e.rotulo)} máximo" value="${esc(paraCampo(f.chave, f.max))}">
      ${u.rotulo ? `<span class="ac-av-faixa-unidade">${esc(u.rotulo)}</span>` : ''}
    </span>
    <small class="ac-av-faixa-dica">${esc(dica)}</small>
    ${tirar}
  </div>`;
}

const classeOrdem = (ordem, chave) => (ordem.chave === chave ? ` ac-av-ord ac-av-ord-${ordem.dir}` : '');

function cabecalhoHtml(chave, ordem, automatica) {
  if (chave === COLUNA_SEGMENTO) {
    return `<th class="txt ordenavel${classeOrdem(ordem, chave)}" data-ordem="${chave}" tabindex="0" title="Segmento da B3">Segmento</th>`;
  }
  const e = INDICADOR[chave];
  const titulo = `${e.explicacao}${automatica ? ' (coluna do filtro ou da ordenação ativa)' : ''}`;
  return `<th class="ordenavel${classeOrdem(ordem, chave)}${automatica ? ' ac-av-col-auto' : ''}" data-ordem="${chave}" tabindex="0" title="${esc(titulo)}">${esc(e.rotulo)}</th>`;
}

function celulaHtml(base, lin, chave, ordem) {
  const destaque = ordem.chave === chave ? ' ac-av-col-ordem' : '';
  if (chave === COLUNA_SEGMENTO) {
    if (!lin.segmento) return `<td class="txt texto${destaque}">${traco('sem classificação setorial da B3 (BDR e ETF não têm)')}</td>`;
    const caminho = [lin.setor, lin.subsetor, lin.segmento].filter(Boolean).map(nomeSetor).join(' › ');
    return `<td class="txt texto ac-av-col-setor${destaque}" title="${esc(caminho)}">${esc(nomeSetor(lin.segmento))}</td>`;
  }
  return `<td class="${destaque.trim()}">${indicadorHtml(chave, valorDe(base, lin, chave), { linha: lin.contexto })}</td>`;
}

function tabelaHtml(base, lista, colunas, automaticas, ordem) {
  const cab = [
    `<th class="txt ordenavel ac-av-col-papel${classeOrdem(ordem, 'papel')}" data-ordem="papel" tabindex="0">Papel</th>`,
    ...colunas.map((c) => cabecalhoHtml(c, ordem, false)),
    ...automaticas.map((c) => cabecalhoHtml(c, ordem, true)),
  ].join('');
  const todas = [...colunas, ...automaticas];
  const corpo = lista.map((lin) => `<tr data-t="${esc(lin.t)}">
    <td class="txt ac-av-col-papel">${papelHtml(lin.t, lin.n, { link: true })}</td>
    ${todas.map((c) => celulaHtml(base, lin, c, ordem)).join('')}
  </tr>`).join('');
  return `<table class="tabela ac-av-tabela">
    <thead><tr>${cab}</tr></thead>
    <tbody>${corpo}</tbody>
  </table>`;
}

// ===========================================================================
// CSV
// ===========================================================================

/*
 * Ponto e vírgula e vírgula decimal: é o que o Excel em português abre direto,
 * sem assistente de importação. Percentual sai em pontos (6,52 e não 0,0652),
 * com a unidade no cabeçalho, e o BOM no começo faz o Excel ler o acento.
 */
function numeroCsv(chave, v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (typeof v === 'string') return v;
  if (!fin(v)) return '';
  const x = INDICADOR[chave]?.formato === '%' ? v * 100 : v;
  return x.toFixed(6).replace(/\.?0+$/, '').replace('.', ',');
}

function rotuloCsv(chave) {
  if (chave === COLUNA_SEGMENTO) return 'Segmento';
  const e = INDICADOR[chave];
  const unidade = e.formato === '%' ? ' (%)' : ['R$', 'R$ curto'].includes(e.formato) ? ' (R$)' : '';
  return `${e.rotulo}${unidade}`;
}

const celulaCsv = (texto) => {
  const s = String(texto ?? '');
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function montarCsv(base, lista, colunas) {
  const numericas = colunas.filter((c) => c !== COLUNA_SEGMENTO);
  const linhas = [
    ['Ticker', 'Nome', 'Setor', 'Subsetor', 'Segmento', ...numericas.map(rotuloCsv)],
    ...lista.map((lin) => [
      lin.t, lin.n, nomeSetor(lin.setor), nomeSetor(lin.subsetor), nomeSetor(lin.segmento),
      ...numericas.map((c) => numeroCsv(c, valorDe(base, lin, c))),
    ]),
  ];
  return `﻿${linhas.map((l) => l.map(celulaCsv).join(';')).join('\r\n')}\r\n`;
}

// ===========================================================================
// Tela
// ===========================================================================

export default {
  precisaCarteira: false,

  // Aba da área Ações: o título é o da área, e a faixa de abas diz qual tela é esta.
  titulo: () => '<h1>Ações</h1>',

  async montar(raiz) {
    raiz = comAbasDeAcoes(raiz, 'acoes');
    raiz.innerHTML = '<div class="cartao"><div class="cartao-corpo mudo-2">Carregando o universo de papéis...</div></div>';

    let resposta;
    try {
      resposta = await pegarAtivo({ universo: 1 });
    } catch (erro) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({
        titulo: 'Universo indisponível',
        texto: `Não consegui ler a tabela de papéis (${erro.message}). Ela é gerada por "npm run universo".`,
        acao: '<a class="btn" href="#/ativo">Voltar às ações</a>',
      })}</div>`;
      return () => {};
    }

    const base = prepararBase(resposta);
    if (!base.linhas.length) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({
        titulo: 'Universo vazio',
        texto: 'A tabela de papéis veio sem linhas. Rode "npm run universo" e recarregue.',
      })}</div>`;
      return () => {};
    }

    if (pedidoPendente) {
      memoria = aplicarPedido(pedidoPendente);
      pedidoPendente = null;
    }
    if (!memoria) memoria = estadoInicial();
    const m = memoria;
    // Ordem que aponta para coluna que não existe mais (universo mudou) volta ao padrão.
    if (m.ordem.chave !== 'papel' && m.ordem.chave !== COLUNA_SEGMENTO && !INDICADOR[m.ordem.chave]) m.ordem = { ...ORDEM_PADRAO };
    m.faixas = m.faixas.filter((f) => base.disponiveis.some((e) => e.chave === f.chave));

    let colunas = lerColunas(base.disponiveis);
    let resultado = [];
    let espera = null;
    let modal = null;

    raiz.innerHTML = esqueleto(base);
    // No celular os filtros empurravam a tabela para uma tela e meia abaixo: começam recolhidos.
    if (window.matchMedia?.('(max-width: 600px)').matches) raiz.querySelector('.ac-av-recolhe')?.removeAttribute('open');
    const $ = (sel) => raiz.querySelector(sel);
    const campo = {
      texto: $('#ac-av-f-texto'),
      tipo: $('#ac-av-f-tipo'),
      setor: $('#ac-av-f-setor'),
      subsetor: $('#ac-av-f-subsetor'),
      segmento: $('#ac-av-f-segmento'),
      liquidez: $('#ac-av-f-liquidez'),
      research: $('#ac-av-f-research'),
      financeiras: $('#ac-av-f-financeiras'),
    };

    // ---- painel

    const desenharSetores = () => {
      const setores = unicos(base.linhas.map((l) => l.setor));
      if (m.setor && !setores.includes(m.setor)) m.setor = '';
      const subsetores = unicos(base.linhas.filter((l) => !m.setor || l.setor === m.setor).map((l) => l.subsetor));
      if (m.subsetor && !subsetores.includes(m.subsetor)) m.subsetor = '';
      const segmentos = unicos(base.linhas
        .filter((l) => (!m.setor || l.setor === m.setor) && (!m.subsetor || l.subsetor === m.subsetor))
        .map((l) => l.segmento));
      if (m.segmento && !segmentos.includes(m.segmento)) m.segmento = '';
      campo.setor.innerHTML = opcoes(setores, m.setor, 'Todos');
      campo.subsetor.innerHTML = opcoes(subsetores, m.subsetor, 'Todos');
      campo.segmento.innerHTML = opcoes(segmentos, m.segmento, 'Todos');
    };

    const desenharNota = () => {
      const p = PRESETS.find((x) => x.id === m.preset);
      const textos = [];
      if (p) textos.push(p.descricao);
      else if (m.nota) textos.push(m.nota);
      /*
       * Filtro de indicador que não existe para financeira tira banco e
       * seguradora do resultado sem que ninguém tenha pedido isso. O sumiço
       * é correto (o número não existe), mas precisa ser dito.
       */
      if (!m.excluirFinanceiras) {
        const semFinanceira = m.faixas.filter((f) => faixaAtiva(f) && INDICADOR[f.chave]?.naoSeAplicaAFinanceira);
        if (semFinanceira.length) {
          const nomes = semFinanceira.map((f) => INDICADOR[f.chave].rotulo).join(', ');
          textos.push(`${nomes} não ${semFinanceira.length === 1 ? 'existe' : 'existem'} para banco e seguradora, que por isso ficam fora do resultado.`);
        }
      }
      $('#ac-av-nota').innerHTML = textos.map((t) => recado(t)).join('');
      for (const b of raiz.querySelectorAll('[data-preset]')) b.classList.toggle('ativa', b.dataset.preset === m.preset);
    };

    const desenharFaixas = () => {
      $('#ac-av-faixas').innerHTML = m.faixas.map((f, i) => faixaHtml(base, f, i)).join('');
    };

    const sincronizarPainel = () => {
      campo.texto.value = m.texto;
      campo.tipo.value = m.tipo;
      // Corte que não está na lista (o critério do servidor mudou) entra como opção, senão o
      // seletor diria "Qualquer" com um filtro ligado por trás.
      const opcoesDeLiquidez = LIQUIDEZES.some(([v]) => v === m.liquidezMin) || !(m.liquidezMin > 0)
        ? LIQUIDEZES
        : [...LIQUIDEZES, [m.liquidezMin, `${fmt.moedaCurta(m.liquidezMin)} por dia`]].sort((a, b) => a[0] - b[0]);
      campo.liquidez.innerHTML = opcoesDeLiquidez.map(([v, r]) => `<option value="${v}">${esc(r)}</option>`).join('');
      campo.liquidez.value = String(m.liquidezMin > 0 ? m.liquidezMin : 0);
      campo.research.checked = m.soResearch;
      campo.financeiras.checked = m.excluirFinanceiras;
      desenharSetores();
      desenharFaixas();
      desenharNota();
    };

    // ---- resultado

    const colunasAutomaticas = () => {
      const fixas = new Set(colunas);
      const extras = [];
      for (const f of m.faixas) if (faixaAtiva(f) && !fixas.has(f.chave) && !extras.includes(f.chave)) extras.push(f.chave);
      const o = m.ordem.chave;
      if (o !== 'papel' && !fixas.has(o) && !extras.includes(o)) extras.push(o);
      return extras;
    };

    /*
     * Nenhum papel passa: dizer qual filtro está segurando a lista vale mais
     * do que a tabela vazia. Tira-se um filtro de cada vez e conta-se quem
     * passaria sem ele; é barato, são poucas centenas de linhas.
     */
    const dicaDeVazio = () => {
      const ativas = m.faixas.map((f, i) => [f, i]).filter(([f]) => faixaAtiva(f));
      let melhor = null;
      for (const [f, i] of ativas) {
        const n = filtrar(base, m, { semFaixa: i }).length;
        if (n && (!melhor || n > melhor.n)) melhor = { n, rotulo: INDICADOR[f.chave]?.rotulo || f.chave };
      }
      return melhor
        ? `Sem o filtro de ${esc(melhor.rotulo)}, ${melhor.n} ${melhor.n === 1 ? 'papel passa' : 'papéis passam'}.`
        : 'Afrouxe algum filtro ou limpe tudo para recomeçar.';
    };

    const desenharResultado = () => {
      resultado = ordenar(base, filtrar(base, m), m.ordem);
      const total = base.linhas.filter((l) => !TIPOS[m.tipo]?.tipos || TIPOS[m.tipo].tipos.has(l.tipo)).length;
      $('#ac-av-contagem').textContent = `${fmt.numero(resultado.length, 0)} ${resultado.length === 1 ? 'papel' : 'papéis'}`;
      $('#ac-av-contagem-nota').textContent = `de ${fmt.numero(total, 0)} ${TIPOS[m.tipo]?.universo || 'papéis'}`;

      const caixa = $('#ac-av-tabela');
      if (!resultado.length) {
        caixa.innerHTML = `<div class="vazio ac-av-vazio"><h3>Nenhum papel passa em todos os filtros</h3><p>${dicaDeVazio()}</p></div>`;
      } else {
        const rolagem = caixa.scrollLeft;
        caixa.innerHTML = tabelaHtml(base, resultado, colunas, colunasAutomaticas(), m.ordem);
        caixa.scrollLeft = rolagem;
      }
      $('#ac-av-csv').disabled = !resultado.length;

      const partes = [];
      if (base.dataPreco) partes.push(`Fechamento de ${fmt.data(base.dataPreco)}`);
      partes.push('indicadores de 12 meses publicados na CVM');
      // O traço tem o motivo no cursor e a linha abre a empresa: a seta e o cursor já dizem isso.
      $('#ac-av-pe').innerHTML = recado(`${partes.join('; ')}.`);
    };

    /** Mudança manual: a estratégia deixa de valer como estava. */
    const mudou = ({ painel = false } = {}) => {
      m.preset = null;
      m.nota = null;
      if (painel) desenharSetores();
      desenharNota();
      desenharResultado();
    };

    const adiar = (fn) => { clearTimeout(espera); espera = setTimeout(fn, 140); };

    // ---- eventos

    campo.texto.addEventListener('input', () => { m.texto = campo.texto.value; adiar(desenharResultado); });
    campo.tipo.addEventListener('change', () => { m.tipo = campo.tipo.value; mudou(); });
    campo.setor.addEventListener('change', () => { m.setor = campo.setor.value; m.subsetor = ''; m.segmento = ''; mudou({ painel: true }); });
    campo.subsetor.addEventListener('change', () => {
      m.subsetor = campo.subsetor.value;
      // Escolher o subsetor com o setor em "Todos" fixa o setor dele.
      if (m.subsetor && !m.setor) m.setor = base.linhas.find((l) => l.subsetor === m.subsetor)?.setor || '';
      m.segmento = '';
      mudou({ painel: true });
    });
    campo.segmento.addEventListener('change', () => {
      m.segmento = campo.segmento.value;
      if (m.segmento) {
        const dono = base.linhas.find((l) => l.segmento === m.segmento && (!m.subsetor || l.subsetor === m.subsetor) && (!m.setor || l.setor === m.setor));
        if (dono) { m.setor = dono.setor || m.setor; m.subsetor = dono.subsetor || m.subsetor; }
      }
      mudou({ painel: true });
    });
    campo.liquidez.addEventListener('change', () => { m.liquidezMin = Number(campo.liquidez.value) || 0; mudou(); });
    campo.research.addEventListener('change', () => { m.soResearch = campo.research.checked; mudou(); });
    campo.financeiras.addEventListener('change', () => { m.excluirFinanceiras = campo.financeiras.checked; mudou(); });

    $('#ac-av-add').addEventListener('change', (ev) => {
      const chave = ev.target.value;
      ev.target.value = '';
      if (!chave || !INDICADOR[chave]) return;
      let i = m.faixas.findIndex((f) => f.chave === chave);
      if (i < 0) {
        const e = INDICADOR[chave];
        m.faixas.push(e.formato === 'bool' || e.formato === 'texto' ? { chave, igual: null } : { chave, min: null, max: null });
        i = m.faixas.length - 1;
        desenharFaixas();
      }
      $(`#ac-av-faixas [data-i="${i}"] input, #ac-av-faixas select[data-i="${i}"]`)?.focus();
    });

    // Digitar no campo da faixa filtra sem redesenhar o painel, senão o foco se perderia.
    delegar(raiz, 'input', '#ac-av-faixas input[data-lado]', (ev, el) => {
      const f = m.faixas[Number(el.dataset.i)];
      if (!f) return;
      const { valor, ok } = doCampo(f.chave, el.value);
      el.classList.toggle('campo-erro', !ok);
      f[el.dataset.lado] = valor;
      m.preset = null;
      m.nota = null;
      adiar(() => { desenharNota(); desenharResultado(); });
    });

    delegar(raiz, 'change', '#ac-av-faixas select.ac-av-faixa-igual', (ev, el) => {
      const f = m.faixas[Number(el.dataset.i)];
      if (!f) return;
      const v = el.value;
      f.igual = v === '' ? null : v === 'true' ? true : v === 'false' ? false : v;
      mudou();
    });

    delegar(raiz, 'click', '[data-tirar]', (ev, el) => {
      m.faixas.splice(Number(el.dataset.tirar), 1);
      desenharFaixas();
      mudou();
    });

    // Clicar de novo na estratégia ativa desliga a estratégia.
    delegar(raiz, 'click', '[data-preset]', (ev, el) => {
      Object.assign(m, m.preset === el.dataset.preset ? estadoInicial() : aplicarPreset(el.dataset.preset));
      sincronizarPainel();
      desenharResultado();
    });

    $('#ac-av-limpar').addEventListener('click', () => {
      Object.assign(m, estadoInicial());
      sincronizarPainel();
      desenharResultado();
    });

    // Ordenação pelo cabeçalho: clique ou Enter.
    const ordenarPor = (chave) => {
      m.ordem = m.ordem.chave === chave
        ? { chave, dir: m.ordem.dir === 'asc' ? 'desc' : 'asc' }
        : { chave, dir: direcaoInicial(chave) };
      desenharResultado();
    };
    delegar(raiz, 'click', '#ac-av-tabela th[data-ordem]', (ev, el) => ordenarPor(el.dataset.ordem));
    delegar(raiz, 'keydown', '#ac-av-tabela th[data-ordem]', (ev, el) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      ordenarPor(el.dataset.ordem);
      raiz.querySelector(`#ac-av-tabela th[data-ordem="${el.dataset.ordem}"]`)?.focus();
    });

    // A linha inteira abre a empresa; o link do papel já navega sozinho (e abre em outra aba).
    delegar(raiz, 'click', '#ac-av-tabela tbody tr[data-t]', (ev, el) => {
      if (ev.target.closest('a')) return;
      location.hash = linkEmpresa(el.dataset.t);
    });

    $('#ac-av-csv').addEventListener('click', () => {
      if (!resultado.length) return;
      const todas = [...colunas, ...colunasAutomaticas()];
      baixarArquivo(`busca-avancada-${base.dataPreco || fmt.hoje()}.csv`, montarCsv(base, resultado, todas), 'text/csv');
    });

    $('#ac-av-colunas').addEventListener('click', () => {
      const marcada = (c) => (colunas.includes(c) ? ' checked' : '');
      const opcao = (chave, rotulo, explicacao) => `<label class="ac-av-cols-opcao" title="${esc(explicacao)}">
        <input type="checkbox" value="${esc(chave)}"${marcada(chave)}><span>${esc(rotulo)}</span></label>`;
      const grupos = [
        `<div class="ac-av-cols-grupo"><div class="rotulo">Classificação</div><div class="ac-av-cols-opcoes">${opcao(COLUNA_SEGMENTO, 'Segmento', 'Segmento da B3')}</div></div>`,
        ...GRUPOS.map((g) => {
          const itens = base.disponiveis.filter((e) => e.grupo === g.id);
          if (!itens.length) return '';
          return `<div class="ac-av-cols-grupo"><div class="rotulo">${esc(g.rotulo)}</div>
            <div class="ac-av-cols-opcoes">${itens.map((e) => opcao(e.chave, e.rotulo, e.explicacao)).join('')}</div></div>`;
        }),
      ].join('');
      modal = abrirModal({
        titulo: 'Colunas da tabela',
        largo: true,
        corpo: `${recado('A escolha fica guardada neste navegador. A coluna de um filtro ativo e a da ordenação aparecem sempre, mesmo desmarcadas.')}
          <div class="ac-av-cols">${grupos}</div>`,
        pe: `<button type="button" class="btn btn-fantasma" data-padrao>Restaurar padrão</button>
          <span class="cresce"></span>
          <button type="button" class="btn btn-primario" data-pronto>Pronto</button>`,
        aoMontar: (fundo) => {
          fundo.addEventListener('change', (ev) => {
            const caixa = ev.target.closest('input[type="checkbox"]');
            if (!caixa) return;
            colunas = caixa.checked ? [...colunas.filter((c) => c !== caixa.value), caixa.value] : colunas.filter((c) => c !== caixa.value);
            gravarPreferencia(CHAVE_COLUNAS, colunas);
            desenharResultado();
          });
          fundo.querySelector('[data-padrao]').addEventListener('click', () => {
            gravarPreferencia(CHAVE_COLUNAS, null);
            colunas = lerColunas(base.disponiveis);
            for (const caixa of fundo.querySelectorAll('input[type="checkbox"]')) caixa.checked = colunas.includes(caixa.value);
            desenharResultado();
          });
          fundo.querySelector('[data-pronto]').addEventListener('click', fecharModal);
        },
      });
    });

    sincronizarPainel();
    desenharResultado();

    return () => {
      clearTimeout(espera);
      // O modal mora fora da tela: trocar de rota com ele aberto o deixaria órfão.
      if (modal?.isConnected) fecharModal();
    };
  },
};
