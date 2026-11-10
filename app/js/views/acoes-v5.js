// Tela Encontrar ações (#/acoes): o universo inteiro, por estratégia e por filtro.
//
// A tela começa por uma estratégia pronta (as mesmas réguas dos rankings do
// mercado e os filtros clássicos de cada autor), afina no painel da esquerda e
// leva os papéis marcados para o comparador. O mapa de setores é a outra vista
// da mesma tela e mora em #/setores (views/setores.js).
//
// O servidor manda as ~460 linhas de uma vez, em tabela compacta
// (/api/ativo?universo=1), e daí em diante tudo acontece em memória: filtrar,
// ordenar, trocar coluna e exportar não voltam ao servidor. É isso que deixa a
// tela responder a cada tecla. Nenhum indicador é recalculado aqui; os números
// chegam prontos e passam pelo catálogo para ganhar rótulo e formato.

import * as fmt from '../fmt.js';
import { esc, estadoVazio, abrirModal, fecharModal, baixarArquivo, delegar } from '../ui.js';
import {
  pegarAtivo, lerPreferencia, gravarPreferencia, chaveDeBusca, nomeSetor, traco, linkEmpresa, linkComparar,
  nomeBonito, MAXIMO_COMPARAR,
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
  bdr: { rotulo: 'BDR', universo: 'BDRs', tipos: new Set(['bdr']) },
  etf: { rotulo: 'ETF', universo: 'ETFs', tipos: new Set(['etf']) },
  todos: { rotulo: 'Todos os papéis', universo: 'papéis do universo', tipos: null },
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
    // Setores marcados no painel (nome cru da B3). Vazio é "todos".
    setores: [],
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

/*
 * Papéis marcados para comparar. Ficam fora do `montar` pelo mesmo motivo dos
 * filtros: ir ao comparador e voltar não pode desmarcar a lista.
 */
let selecao = [];

/**
 * Abre a busca avançada já montada: o "ver todos" dos rankings do hub.
 *
 * A rota #/acoes não tem alvo (rotas.js), e `#/acoes/x` seria lido como id de
 * carteira, o que reescreveria os links da lateral. Por isso o pedido passa
 * pela memória do módulo e a navegação é para a rota limpa.
 *
 * @param pedido { ordem: {chave, dir}, faixas, liquidezMin, tipo, setores,
 *   soResearch, excluirFinanceiras, nota } (qualquer campo de estadoInicial),
 *   ou { estrategia: id } para abrir numa estratégia pronta.
 */
export function pedirBuscaAvancada(pedido = {}) {
  pedidoPendente = pedido;
  location.hash = '#/acoes';
}

/** Abre a tela numa estratégia pronta (os chips do Mercado). */
export function pedirEstrategia(id) {
  pedirBuscaAvancada({ estrategia: id });
}

/*
 * "Tabela | Mapa de setores": as duas vistas da tela. São rotas (#/acoes e
 * #/setores) porque o setor aberto no mapa mora na URL; o alternador vai no
 * cabeçalho das duas, igual, para a troca parecer o que é: outra vista.
 */
export function alternadorDeVista(atual) {
  const opcao = (id, rotulo, rota) => (id === atual
    ? `<span class="es-seg-op on" aria-current="page">${rotulo}</span>`
    : `<a class="es-seg-op" href="#/${rota}">${rotulo}</a>`);
  return `<nav class="es-seg" aria-label="Como ver">${opcao('tabela', 'Tabela', 'acoes')}${opcao('mapa', 'Mapa de setores', 'setores')}</nav>`;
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
  /*
   * As quatro primeiras são os rankings do mercado em lista inteira: mesma
   * ordem, mesmo corte de liquidez. O ranking do servidor ainda tira quem tem
   * um trimestre respondendo pelo lucro de doze meses, corte que a tabela do
   * universo não tem como repetir; a descrição diz isso em vez de prometer
   * "a mesma lista".
   */
  {
    id: 'dividendos', rotulo: 'Maiores dividendos',
    descricao: 'Dividend yield de 12 meses (dividendos, JCP e rendimentos, sem restituição de capital), do maior para o menor, entre quem negocia pelo menos R$ 1 milhão por dia. Provento que saiu de um resultado que não se repete também aparece aqui.',
    faixas: [],
    liquidezMin: 1e6, ordem: { chave: 'dy', dir: 'desc' },
  },
  {
    id: 'baratas', rotulo: 'Mais baratas por P/L',
    descricao: 'P/L de 12 meses do menor para o maior, só com lucro positivo e pelo menos R$ 1 milhão negociado por dia. Aqui podem aparecer papéis com um trimestre respondendo pelo lucro, que o ranking do mercado deixa fora.',
    faixas: [],
    liquidezMin: 1e6, ordem: { chave: 'pl', dir: 'asc' },
  },
  {
    id: 'roe', rotulo: 'Maior ROE',
    descricao: 'ROE de 12 meses sobre o patrimônio dos controladores, do maior para o menor, com pelo menos R$ 1 milhão negociado por dia. Aqui podem aparecer papéis com um trimestre respondendo pelo lucro, que o ranking do mercado deixa fora.',
    faixas: [],
    liquidezMin: 1e6, ordem: { chave: 'roe', dir: 'desc' },
  },
  {
    id: 'consenso', rotulo: 'Maior potencial pelo consenso',
    descricao: 'Preço-alvo mediano das casas sobre o último fechamento, do maior potencial para o menor: pelo menos duas casas com alvo em real (a régua do Guia de Ações) e R$ 1 milhão negociado por dia. Potencial acima de 150% fica fora, porque costuma ser alvo antigo de quem não revisou depois de uma queda forte; para ver esses, apague o teto do filtro de potencial. O ranking do Mercado é mais estrito e exige três casas com alvo.',
    faixas: [{ chave: 'comPrecoAlvo', min: 2 }, { chave: 'upside', max: 1.5 }],
    soResearch: true,
    liquidezMin: 1e6, ordem: { chave: 'upside', dir: 'desc' },
  },
  {
    id: 'graham', rotulo: 'Graham',
    descricao: 'Investidor defensivo de Benjamin Graham: P/L até 15 e P/VP até 1,5 (o produto fica dentro de 22,5), liquidez corrente acima de 1,5 e lucro que cresceu em cinco anos.',
    faixas: [{ chave: 'pl', min: 0, max: 15 }, { chave: 'pvp', min: 0, max: 1.5 }, { chave: 'liquidezCorrente', min: 1.5 }, { chave: 'cagrLucro5', min: 0 }],
    liquidezMin: 1e6, ordem: { chave: 'pl', dir: 'asc' },
  },
  {
    id: 'bazin', rotulo: 'Bazin',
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

/** O que os chips mostram, na ordem da tela (o Mercado desenha os mesmos). */
export const ESTRATEGIAS = PRESETS.map(({ id, rotulo, descricao }) => ({ id, rotulo, descricao }));

/*
 * A estratégia troca régua e ordem; o recorte que a pessoa já fez (setores,
 * sem bancos) fica. Marcar "Financeiro" e depois "Maiores dividendos" é pedir
 * os maiores dividendos do setor financeiro, não recomeçar do zero.
 */
function aplicarPreset(id, atual = null) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return estadoInicial();
  return {
    ...estadoInicial(),
    setores: atual ? [...atual.setores] : [],
    excluirFinanceiras: atual ? atual.excluirFinanceiras : false,
    preset: p.id,
    soResearch: p.soResearch === true,
    liquidezMin: p.liquidezMin || 0,
    faixas: p.faixas.map((f) => ({ ...f })),
    ordem: { ...p.ordem },
  };
}

function aplicarPedido(pedido) {
  if (pedido.estrategia) return aplicarPreset(pedido.estrategia);
  const base = estadoInicial();
  const setores = Array.isArray(pedido.setores) ? pedido.setores : pedido.setor ? [pedido.setor] : [];
  return {
    ...base,
    ...pedido,
    setores: setores.filter(Boolean),
    preset: null,
    faixas: Array.isArray(pedido.faixas) ? pedido.faixas.map((f) => ({ ...f })) : [],
    ordem: pedido.ordem?.chave ? { chave: pedido.ordem.chave, dir: pedido.ordem.dir === 'asc' ? 'asc' : 'desc' } : { ...ORDEM_PADRAO },
  };
}

// ===========================================================================
// Colunas
// ===========================================================================

// As sete do desenho aprovado. A chave mudou de versão para a escolha antiga (dez colunas) não esconder o padrão novo.
const COLUNAS_PADRAO = ['valorDeMercado', 'dy', 'pl', 'pvp', 'evEbitda', 'roe', 'a1'];
const CHAVE_COLUNAS = 'acoes.colunas.v2';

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
  const setores = m.setores?.length ? new Set(m.setores) : null;
  const faixas = m.faixas.filter((f, i) => i !== semFaixa && faixaAtiva(f));
  return base.linhas.filter((lin) => {
    if (tipos && !tipos.has(lin.tipo)) return false;
    if (setores && !setores.has(lin.setor)) return false;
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

function opcoesDeIndicador(base) {
  return GRUPOS.map((g) => {
    const itens = base.disponiveis.filter((e) => e.grupo === g.id);
    if (!itens.length) return '';
    return `<optgroup label="${esc(g.rotulo)}">${itens.map((e) => `<option value="${esc(e.chave)}">${esc(e.rotulo)}</option>`).join('')}</optgroup>`;
  }).join('');
}

const chipHtml = (id, rotulo, descricao) => `<button type="button" class="es-chip" data-preset="${esc(id)}" aria-pressed="false"${descricao ? ` title="${esc(descricao)}"` : ''}>${esc(rotulo)}</button>`;

function esqueleto(base) {
  return `<div class="es es-acoes">
    <section class="es-estrategias" aria-label="Estratégias prontas">
      <div class="es-estrategias-rot">Comece por uma estratégia pronta</div>
      <div class="es-chips">
        ${chipHtml('', 'Todas, por tamanho', 'Todos os papéis do tipo escolhido, do maior valor de mercado para o menor, sem filtro nenhum.')}
        ${PRESETS.map((p) => chipHtml(p.id, p.rotulo, p.descricao)).join('')}
      </div>
      <p class="es-nota" id="ac-av-nota" hidden></p>
    </section>

    <div class="es-acoes-corpo">
      <section class="es-cartao es-filtros" aria-label="Filtros">
        <div id="ac-av-setores"></div>
        <label class="es-filtro-rot" for="ac-av-f-tipo">Tipo</label>
        <select class="es-select" id="ac-av-f-tipo">${Object.entries(TIPOS).map(([id, t]) => `<option value="${id}">${esc(t.rotulo)}</option>`).join('')}</select>
        <label class="es-filtro-rot" for="ac-av-f-liquidez" title="Volume financeiro médio por dia nos últimos 42 pregões">Liquidez mínima</label>
        <select class="es-select" id="ac-av-f-liquidez">${LIQUIDEZES.map(([v, r]) => `<option value="${v}">${esc(r)}</option>`).join('')}</select>
        <label class="es-check es-check-solto"><input type="checkbox" id="ac-av-f-research"><span>Só com research</span></label>
        <label class="es-check es-check-alto"><input type="checkbox" id="ac-av-f-financeiras"><span>Sem bancos e seguradoras</span></label>
        <div class="es-faixas" id="ac-av-faixas"></div>
        <div class="es-add">
          <span aria-hidden="true">Filtrar por indicador</span>
          <select id="ac-av-add" aria-label="Filtrar por indicador">
            <option value="">Filtrar por indicador</option>
            ${opcoesDeIndicador(base)}
          </select>
        </div>
        <button type="button" class="es-limpar" id="ac-av-limpar" hidden>Limpar filtros</button>
      </section>

      <section class="es-cartao es-resultado" aria-label="Resultado">
        <div class="es-rola" id="ac-av-tabela"></div>
        <div class="es-selecao" id="ac-av-selecao" hidden></div>
      </section>
    </div>

    <div class="es-pe" id="ac-av-pe"></div>
  </div>`;
}

/*
 * Os setores com a contagem do tipo escolhido, do maior em valor de mercado
 * para o menor: é a ordem do mapa, e quem procura "os bancos" acha o Financeiro
 * no alto. BDR e ETF sem classificação da B3 não entram na lista.
 */
function setoresDoTipo(base, tipo) {
  const tipos = TIPOS[tipo]?.tipos || null;
  const porSetor = new Map();
  for (const lin of base.linhas) {
    if (tipos && !tipos.has(lin.tipo)) continue;
    if (!lin.setor || nomeSetor(lin.setor) === 'Não Classificados') continue;
    const s = porSetor.get(lin.setor) || { nome: lin.setor, total: 0, vm: 0 };
    s.total += 1;
    const vm = base.ler(lin.arr, 'valorDeMercado');
    if (fin(vm)) s.vm += vm;
    porSetor.set(lin.setor, s);
  }
  return [...porSetor.values()].sort((a, b) => b.vm - a.vm || b.total - a.total || nomeSetor(a.nome).localeCompare(nomeSetor(b.nome), 'pt-BR'));
}

function setoresHtml(lista, marcados) {
  if (!lista.length) return '';
  return `<h2 class="es-filtro-tit">Setor</h2>
    ${lista.map((s) => `<label class="es-check"><input type="checkbox" data-setor="${esc(s.nome)}"${marcados.includes(s.nome) ? ' checked' : ''}><span>${esc(nomeSetor(s.nome))}</span><small>${fmt.numero(s.total, 0)}</small></label>`).join('')}`;
}

function faixaHtml(base, f, i) {
  const e = INDICADOR[f.chave];
  if (!e) return '';
  const tirar = `<button type="button" class="es-faixa-tirar" data-tirar="${i}" aria-label="Tirar o filtro de ${esc(e.rotulo)}" title="Tirar o filtro"><svg aria-hidden="true"><use href="#i-fechar"/></svg></button>`;
  const topo = `<div class="es-faixa-topo"><span title="${esc(e.explicacao)}">${esc(e.rotulo)}</span>${tirar}</div>`;

  if (e.formato === 'bool' || e.formato === 'texto') {
    const escolhas = e.formato === 'bool'
      ? [['', 'Qualquer'], ['true', 'Sim'], ['false', 'Não']]
      : [['', 'Qualquer'], ...unicos(base.linhas.map((lin) => valorDe(base, lin, f.chave))).map((v) => [v, v])];
    const atual = f.igual === true ? 'true' : f.igual === false ? 'false' : (f.igual ?? '');
    return `<div class="es-faixa" data-i="${i}">
      ${topo}
      <select class="es-select ac-av-faixa-igual" data-i="${i}" aria-label="${esc(e.rotulo)}">
        ${escolhas.map(([v, r]) => `<option value="${esc(v)}"${String(atual) === v ? ' selected' : ''}>${esc(r)}</option>`).join('')}
      </select>
    </div>`;
  }

  const numeros = base.linhas.map((lin) => valorDe(base, lin, f.chave)).filter(fin);
  const med = mediana(numeros);
  const u = unidadeDe(f.chave);
  const dica = fin(med) ? `mediana do universo ${formatarIndicador(f.chave, med)}` : 'sem número no universo';
  return `<div class="es-faixa" data-i="${i}" title="${esc(dica)}">
    ${topo}
    <div class="es-faixa-campos">
      <input class="es-entrada num" inputmode="decimal" autocomplete="off" data-i="${i}" data-lado="min" placeholder="mín" aria-label="${esc(e.rotulo)} mínimo" value="${esc(paraCampo(f.chave, f.min))}">
      <span>a</span>
      <input class="es-entrada num" inputmode="decimal" autocomplete="off" data-i="${i}" data-lado="max" placeholder="máx" aria-label="${esc(e.rotulo)} máximo" value="${esc(paraCampo(f.chave, f.max))}">
      ${u.rotulo ? `<small>${esc(u.rotulo)}</small>` : ''}
    </div>
  </div>`;
}

const unicos = (valores) => [...new Set(valores.filter(Boolean))].sort((a, b) => nomeSetor(a).localeCompare(nomeSetor(b), 'pt-BR'));

const rotuloDaColuna = (chave) => (chave === COLUNA_SEGMENTO ? 'Segmento' : INDICADOR[chave]?.rotulo || chave);

// Coluna de texto ou de valor em reais é mais larga que a de múltiplo.
const colunaLarga = (chave) => chave === COLUNA_SEGMENTO || INDICADOR[chave]?.formato === 'R$ curto';

function cabecalhoHtml(chave, ordem, automatica) {
  const ativa = ordem.chave === chave;
  const explicacao = chave === COLUNA_SEGMENTO ? 'Segmento da B3' : INDICADOR[chave]?.explicacao || '';
  const titulo = `${explicacao}${automatica ? ' (coluna do filtro ou da ordenação ativa)' : ''}`;
  return `<button type="button" role="columnheader" class="es-th${chave === COLUNA_SEGMENTO ? ' es-txt' : ''}${ativa ? ' on' : ''}" data-ordem="${esc(chave)}"
    aria-sort="${ativa ? (ordem.dir === 'asc' ? 'ascending' : 'descending') : 'none'}" title="${esc(titulo)}">${esc(rotuloDaColuna(chave))}${ativa ? ` ${ordem.dir === 'asc' ? '↑' : '↓'}` : ''}</button>`;
}

function celulaHtml(base, lin, chave) {
  if (chave === COLUNA_SEGMENTO) {
    if (!lin.segmento) return `<span role="cell" class="es-txt">${traco('sem classificação setorial da B3 (BDR e ETF não têm)')}</span>`;
    const caminho = [lin.setor, lin.subsetor, lin.segmento].filter(Boolean).map(nomeSetor).join(' › ');
    return `<span role="cell" class="es-txt es-corta" title="${esc(caminho)}">${esc(nomeSetor(lin.segmento))}</span>`;
  }
  return `<span role="cell">${indicadorHtml(chave, valorDe(base, lin, chave), { linha: lin.contexto })}</span>`;
}

/*
 * Grade em vez de <table>: as colunas são escolha de quem usa, e a grade
 * reparte a largura sozinha (papel 2,2 partes, valor em reais 1,4, o resto 1),
 * como no desenho. Os papéis de tabela vão nos atributos, para o leitor de tela.
 */
function tabelaHtml(base, lista, colunas, automaticas, ordem, marcados) {
  const todas = [...colunas, ...automaticas];
  const grade = `28px minmax(0, 2.2fr) ${todas.map((c) => (colunaLarga(c) ? 'minmax(0, 1.4fr)' : 'minmax(0, 1fr)')).join(' ')}`;
  // Largura mínima: 60px por parte da grade, mais a caixa de marcar, os vãos e a margem (760px nas sete colunas do padrão).
  const partes = 2.2 + todas.reduce((s, c) => s + (colunaLarga(c) ? 1.4 : 1), 0);
  const largura = Math.round(68 + 14 * (todas.length + 1) + 60 * partes);
  const cheia = marcados.length >= MAXIMO_COMPARAR;
  const papelAtivo = ordem.chave === 'papel';
  const cab = `<div role="row" class="es-tr es-tr-cab">
    <span role="columnheader"></span>
    <button type="button" role="columnheader" class="es-th es-txt${papelAtivo ? ' on' : ''}" data-ordem="papel"
      aria-sort="${papelAtivo ? (ordem.dir === 'asc' ? 'ascending' : 'descending') : 'none'}">Papel${papelAtivo ? ` ${ordem.dir === 'asc' ? '↑' : '↓'}` : ''}</button>
    ${todas.map((c) => cabecalhoHtml(c, ordem, automaticas.includes(c))).join('')}
  </div>`;
  const corpo = lista.map((lin) => {
    const marcado = marcados.includes(lin.t);
    return `<div role="row" class="es-tr" data-t="${esc(lin.t)}">
      <span role="cell" class="es-td-marca"><input type="checkbox" data-marcar="${esc(lin.t)}"${marcado ? ' checked' : ''}${!marcado && cheia ? ` disabled title="O comparador aceita até ${MAXIMO_COMPARAR} papéis"` : ''}
        aria-label="Selecionar ${esc(lin.t)} para comparar"></span>
      <a role="cell" class="es-papel" href="${linkEmpresa(lin.t)}"><b>${esc(lin.t)}</b> <span>${esc(nomeBonito(lin.n, lin.t))}</span></a>
      ${todas.map((c) => celulaHtml(base, lin, c)).join('')}
    </div>`;
  }).join('');
  return `<div role="table" class="es-tabela" aria-label="Papéis" style="--es-grade:${grade};min-width:${largura}px">${cab}${corpo}</div>`;
}

/** "PETR4, ITUB4 e BBDC4": a lista como se fala. */
function listaFalada(itens) {
  if (itens.length <= 1) return itens.join('');
  return `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
}

function selecaoHtml(marcados) {
  const n = marcados.length;
  const falta = n < 2 ? '<span class="es-selecao-dica">marque mais uma para comparar</span>' : '';
  return `<span class="es-selecao-txt"><b>${n} ${n === 1 ? 'selecionada' : 'selecionadas'}:</b> ${esc(listaFalada(marcados))}${falta}</span>
    <button type="button" class="es-selecao-limpar" data-sel-limpar>Limpar</button>
    ${n >= 2
    ? `<a class="es-primario" href="${esc(linkComparar(marcados))}">Comparar lado a lado</a>`
    : '<button type="button" class="es-primario" disabled>Comparar lado a lado</button>'}`;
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

const mesmaOrdem = (a, b) => a.chave === b.chave && a.dir === b.dir;

/** Sem régua nenhuma: é o chip "Todas, por tamanho". Setor e tipo são recorte, não régua. */
function ehTodasPorTamanho(m) {
  return !m.preset && !m.faixas.some(faixaAtiva) && !(m.liquidezMin > 0) && !m.soResearch && mesmaOrdem(m.ordem, ORDEM_PADRAO);
}

function temFiltro(m) {
  return !!(m.preset || m.setores.length || m.liquidezMin > 0 || m.soResearch || m.excluirFinanceiras || m.faixas.length
    || m.tipo !== 'acoes' || !mesmaOrdem(m.ordem, ORDEM_PADRAO));
}

export default {
  precisaCarteira: false,

  // O subtítulo (quantos papéis, de que pregão) chega com o universo e é escrito no `montar`.
  titulo: () => '<div class="es-titulo"><h1>Encontrar ações</h1><div class="es-sub" data-es-sub></div></div>',

  acoes: () => `${alternadorDeVista('tabela')}
    <button type="button" class="es-bt" data-es-colunas>Colunas</button>
    <button type="button" class="es-bt" data-es-csv title="Baixar a lista filtrada, na ordem da tela">Baixar CSV</button>`,

  async montar(raiz) {
    raiz.innerHTML = '<div class="es-cartao es-carregando">Carregando o universo de papéis...</div>';

    let resposta;
    try {
      resposta = await pegarAtivo({ universo: 1 });
    } catch (erro) {
      raiz.innerHTML = `<div class="cartao">${estadoVazio({
        titulo: 'Universo indisponível',
        texto: `Não consegui ler a tabela de papéis (${erro.message}). Ela é gerada por "npm run universo".`,
        acao: '<a class="btn" href="#/ativo">Voltar ao mercado</a>',
      })}</div>`;
      return () => {};
    }
    // A pessoa pode ter trocado de tela enquanto a resposta vinha: o cabeçalho já é de outra.
    if (!raiz.isConnected) return () => {};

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
    if (!Array.isArray(m.setores)) m.setores = [];
    if (!TIPOS[m.tipo]) m.tipo = 'acoes';
    // Ordem que aponta para coluna que não existe mais (universo mudou) volta ao padrão.
    if (m.ordem.chave !== 'papel' && m.ordem.chave !== COLUNA_SEGMENTO && !INDICADOR[m.ordem.chave]) m.ordem = { ...ORDEM_PADRAO };
    m.faixas = m.faixas.filter((f) => base.disponiveis.some((e) => e.chave === f.chave));
    // Papel marcado que saiu do universo abriria o comparador com um buraco.
    const noUniverso = new Set(base.linhas.map((l) => l.t));
    selecao = selecao.filter((t) => noUniverso.has(t));

    let colunas = lerColunas(base.disponiveis);
    let resultado = [];
    let espera = null;
    let modal = null;

    raiz.innerHTML = esqueleto(base);
    const $ = (sel) => raiz.querySelector(sel);
    const topo = document.getElementById('topo-acoes');
    const subtitulo = document.querySelector('#topo-titulo [data-es-sub]');
    const botaoColunas = topo?.querySelector('[data-es-colunas]') || null;
    const botaoCsv = topo?.querySelector('[data-es-csv]') || null;
    const campo = {
      tipo: $('#ac-av-f-tipo'),
      liquidez: $('#ac-av-f-liquidez'),
      research: $('#ac-av-f-research'),
      financeiras: $('#ac-av-f-financeiras'),
    };

    // ---- painel

    const desenharSetores = () => {
      const lista = setoresDoTipo(base, m.tipo);
      m.setores = m.setores.filter((s) => lista.some((x) => x.nome === s));
      $('#ac-av-setores').innerHTML = setoresHtml(lista, m.setores);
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
      const nota = $('#ac-av-nota');
      nota.textContent = textos.join(' ');
      nota.hidden = !textos.length;
      const todas = ehTodasPorTamanho(m);
      for (const b of raiz.querySelectorAll('[data-preset]')) {
        b.setAttribute('aria-pressed', String(b.dataset.preset ? b.dataset.preset === m.preset : todas));
      }
      $('#ac-av-limpar').hidden = !temFiltro(m);
    };

    const desenharFaixas = () => {
      $('#ac-av-faixas').innerHTML = m.faixas.map((f, i) => faixaHtml(base, f, i)).join('');
    };

    const sincronizarPainel = () => {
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

    const desenharSelecao = () => {
      const caixa = $('#ac-av-selecao');
      caixa.hidden = !selecao.length;
      caixa.innerHTML = selecao.length ? selecaoHtml(selecao) : '';
    };

    const desenharResultado = () => {
      resultado = ordenar(base, filtrar(base, m), m.ordem);
      const total = base.linhas.filter((l) => !TIPOS[m.tipo]?.tipos || TIPOS[m.tipo].tipos.has(l.tipo)).length;
      const universo = TIPOS[m.tipo]?.universo || 'papéis';
      const quantos = resultado.length === total
        ? `${fmt.numero(total, 0)} ${universo}`
        : `${fmt.numero(resultado.length, 0)} de ${fmt.numero(total, 0)} ${universo}`;
      if (subtitulo?.isConnected) subtitulo.textContent = `${quantos}${base.dataPreco ? `, preços de ${fmt.data(base.dataPreco)}` : ''}`;

      const caixa = $('#ac-av-tabela');
      if (!resultado.length) {
        caixa.innerHTML = `<div class="es-vazio"><h3>Nenhum papel passa em todos os filtros</h3><p>${dicaDeVazio()}</p></div>`;
      } else {
        const rolagem = caixa.scrollLeft;
        caixa.innerHTML = tabelaHtml(base, resultado, colunas, colunasAutomaticas(), m.ordem, selecao);
        caixa.scrollLeft = rolagem;
      }
      if (botaoCsv) botaoCsv.disabled = !resultado.length;
      desenharSelecao();
    };

    /**
     * Mudança manual. Mexer na régua (liquidez, research, indicador) desfaz a
     * estratégia, que deixa de valer como estava; setor e tipo são recorte e
     * a estratégia segue ligada.
     */
    const mudou = ({ manter = false } = {}) => {
      if (!manter) { m.preset = null; m.nota = null; }
      desenharNota();
      desenharResultado();
    };

    const adiar = (fn) => { clearTimeout(espera); espera = setTimeout(fn, 140); };

    // ---- eventos

    campo.tipo.addEventListener('change', () => { m.tipo = campo.tipo.value; desenharSetores(); mudou({ manter: true }); });
    campo.liquidez.addEventListener('change', () => { m.liquidezMin = Number(campo.liquidez.value) || 0; mudou(); });
    campo.research.addEventListener('change', () => { m.soResearch = campo.research.checked; mudou(); });
    campo.financeiras.addEventListener('change', () => { m.excluirFinanceiras = campo.financeiras.checked; mudou({ manter: true }); });

    // A lista de setores não é redesenhada no clique: o foco fica na caixa que a pessoa marcou.
    delegar(raiz, 'change', '#ac-av-setores input[data-setor]', (ev, el) => {
      const nome = el.dataset.setor;
      m.setores = el.checked ? [...m.setores.filter((s) => s !== nome), nome] : m.setores.filter((s) => s !== nome);
      mudou({ manter: true });
    });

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
        desenharNota();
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

    /*
     * Chip de estratégia. "Todas, por tamanho" e o clique na estratégia já
     * ligada tiram a régua e deixam o recorte (setor, tipo, sem bancos), como
     * as outras estratégias fazem; quem quer zerar tudo usa "Limpar filtros".
     */
    delegar(raiz, 'click', '[data-preset]', (ev, el) => {
      const id = el.dataset.preset;
      const recorte = { setores: [...m.setores], excluirFinanceiras: m.excluirFinanceiras };
      if (!id || m.preset === id) Object.assign(m, estadoInicial(), recorte, { tipo: m.tipo });
      else Object.assign(m, aplicarPreset(id, m));
      sincronizarPainel();
      desenharResultado();
    });

    $('#ac-av-limpar').addEventListener('click', () => {
      Object.assign(m, estadoInicial());
      sincronizarPainel();
      desenharResultado();
    });

    // Ordenação pelo cabeçalho (é um botão: clique, Enter e espaço já valem).
    delegar(raiz, 'click', '#ac-av-tabela [data-ordem]', (ev, el) => {
      const chave = el.dataset.ordem;
      m.ordem = m.ordem.chave === chave
        ? { chave, dir: m.ordem.dir === 'asc' ? 'desc' : 'asc' }
        : { chave, dir: direcaoInicial(chave) };
      desenharNota();
      desenharResultado();
      raiz.querySelector(`#ac-av-tabela [data-ordem="${CSS.escape(chave)}"]`)?.focus();
    });

    // ---- seleção para comparar

    delegar(raiz, 'change', '#ac-av-tabela input[data-marcar]', (ev, el) => {
      const t = el.dataset.marcar;
      if (el.checked) {
        if (selecao.length >= MAXIMO_COMPARAR) { el.checked = false; return; }
        if (!selecao.includes(t)) selecao = [...selecao, t];
      } else {
        selecao = selecao.filter((x) => x !== t);
      }
      // No teto, as caixas desmarcadas travam; abaixo dele, destravam. Sem redesenhar a tabela.
      const cheia = selecao.length >= MAXIMO_COMPARAR;
      for (const caixa of raiz.querySelectorAll('#ac-av-tabela input[data-marcar]')) {
        caixa.disabled = cheia && !caixa.checked;
        caixa.title = caixa.disabled ? `O comparador aceita até ${MAXIMO_COMPARAR} papéis` : '';
      }
      desenharSelecao();
    });

    delegar(raiz, 'click', '[data-sel-limpar]', () => {
      selecao = [];
      desenharResultado();
    });

    // A linha inteira abre a empresa; a caixa de marcar e o link do papel seguem o próprio caminho.
    delegar(raiz, 'click', '#ac-av-tabela .es-tr[data-t]', (ev, el) => {
      if (ev.target.closest('a, input, button, .es-td-marca')) return;
      location.hash = linkEmpresa(el.dataset.t);
    });

    // ---- cabeçalho da tela: CSV e colunas

    botaoCsv?.addEventListener('click', () => {
      if (!resultado.length) return;
      const todas = [...colunas, ...colunasAutomaticas()];
      baixarArquivo(`encontrar-acoes-${base.dataPreco || fmt.hoje()}.csv`, montarCsv(base, resultado, todas), 'text/csv');
    });

    botaoColunas?.addEventListener('click', () => {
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
        corpo: `<p class="ac-recado">A escolha fica guardada neste navegador. A coluna de um filtro ativo e a da ordenação aparecem sempre, mesmo desmarcadas.</p>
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

    $('#ac-av-pe').textContent = 'Indicadores de 12 meses a partir das demonstrações da CVM. Traço é indicador que não se aplica, como EV/EBITDA em banco.';

    sincronizarPainel();
    desenharResultado();

    return () => {
      clearTimeout(espera);
      // O modal mora fora da tela: trocar de rota com ele aberto o deixaria órfão.
      if (modal?.isConnected) fecharModal();
    };
  },
};
