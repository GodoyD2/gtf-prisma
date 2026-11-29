// Ponto de entrada: roteamento, contexto de dados e casca da interface.

import * as store from './store.js';
import * as api from './api.js';
import { consolidar, serieDiaria, proventosDetalhados } from './engine.js';
import { indicadores, xirr, fluxosParaXirr, retornosMensais } from './metrics.js';
import { carregarBenchmarks, limparCacheBenchmarks } from './benchmarks.js';
import { $, marcarEstado, toast, delegar, abrirModal, fecharModal } from './ui.js';
import { horaAgora, dataCurta } from './fmt.js';
import * as auth from './auth.js';
import { sincronizarVisual } from './visual.js';
import { iniciarAssistente, telaDoAssistente } from './assistente.js';
import { decidirCasca, cascaLigada, vestirCasca, definirRecursosLocais, recursosLocais } from './casca-bandeira.js';

import telaCarteiras from './views/carteiras.js';
import telaResumo from './views/resumo.js';
import telaRentabilidade from './views/rentabilidade.js';
import telaProventos from './views/proventos.js';
import telaTransacoes from './views/transacoes.js';
import telaSimulador from './views/simulador.js';
import telaGerador from './views/gerador.js';
import telaNoticias from './views/noticias.js';
import telaAtivo from './views/ativo.js';
import telaAcoes from './views/acoes.js';
import telaSetores from './views/setores.js';
import telaComparar from './views/comparar.js';
import telaResearch from './views/research.js';
import { lerRota } from './rotas.js';
import telaRelatorio from './views/relatorio.js';
import telaTradeIdeas from './views/trade-ideas.js';
import telaAjustes from './views/ajustes.js';
import telaAcessos from './views/acessos.js';
import telaOperacoes from './views/operacoes.js';
import telaAprender from './views/aprender.js';
import telaValor from './views/valor.js';
import telaBwMacro from './views/bw-macro.js';
import telaBwCarta from './views/bw-carta.js';
import telaBwPropostas from './views/bw-propostas.js';
import telaBwRegras from './views/bw-regras.js';
import telaBwRf from './views/bw-rf.js';

const TELAS = {
  carteiras: telaCarteiras,
  resumo: telaResumo,
  operacoes: telaOperacoes,
  rentabilidade: telaRentabilidade,
  proventos: telaProventos,
  transacoes: telaTransacoes,
  simulador: telaSimulador,
  gerador: telaGerador,
  noticias: telaNoticias,
  ativo: telaAtivo,
  acoes: telaAcoes,
  setores: telaSetores,
  comparar: telaComparar,
  research: telaResearch,
  relatorio: telaRelatorio,
  'trade-ideas': telaTradeIdeas,
  ajustes: telaAjustes,
  acessos: telaAcessos,
  aprender: telaAprender,
  valor: telaValor,
  bw: telaBwMacro,
  'bw-carta': telaBwCarta,
  'bw-propostas': telaBwPropostas,
  'bw-regras': telaBwRegras,
  'bw-rf': telaBwRf,
};

/*
 * Rotas que vivem fora de uma carteira.
 *
 * Era uma lista repetida em dois lugares que já estavam fora de sincronia: o
 * `ir()` conhecia o simulador e o href da lateral não, então o link virava
 * `#/<carteiraId>/simulador` e só funcionava por acidente do roteador.
 */
const ROTAS_SEM_CARTEIRA = new Set(['carteiras', 'ajustes', 'simulador', 'gerador', 'noticias', 'trade-ideas', 'ativo', 'acoes', 'setores', 'comparar', 'research', 'acessos', 'aprender', 'valor', 'bw', 'bw-carta', 'bw-propostas', 'bw-regras', 'bw-rf']);

/** Rotas que dependem de uma área restrita liberada para o usuário logado. */
// Rota -> área de permissão (api/_permissoes.js). O servidor barra de novo em cada endpoint.
const ABA_DA_ROTA = {
  'trade-ideas': 'tradeIdeas', noticias: 'noticias', gerador: 'gerador', simulador: 'simulador',
  ativo: 'ativo', acoes: 'ativo', setores: 'ativo', comparar: 'ativo', research: 'ativo', aprender: 'ativo', valor: 'ativo', bw: 'bw', 'bw-carta': 'bw', 'bw-propostas': 'bw', 'bw-regras': 'bw', 'bw-rf': 'bw', acessos: 'acessos',
};

/*
 * Rota sem item próprio na lateral -> o item que acende por ela.
 *
 * Busca avançada, Setores e Comparador eram quatro itens com o hub e viraram
 * abas dentro de "Ações" (a faixa de abas mora em app/js/ativo/comum.js). As
 * rotas continuam existindo, porque link antigo e botão interno usam elas, e
 * quem está numa delas precisa ver o item da área aceso, senão o menu parece
 * não saber onde a pessoa está.
 */
// Relatórios e Aprender têm item próprio na lateral desde 04/11/2026 e acendem por ele.
const ITEM_DO_MENU = { acoes: 'ativo', setores: 'ativo', comparar: 'ativo' };

// ---------------------------------------------------------------------------
// Casca nova (prévia v5), atrás de bandeira (app/js/casca-bandeira.js)
// ---------------------------------------------------------------------------
/*
 * Desligada, nada abaixo roda e nenhum módulo da casca é baixado: a interface é a de produção.
 * Ligada, `ligarCasca` importa a casca e as telas novas e acrescenta as rotas novas aos mapas
 * acima. As telas reescritas (Resumo, Ações, Ativo, Setores, Comparar, Acessos) moram em
 * arquivos `-v5.js` ao lado das atuais, que continuam intactas para quem está sem a bandeira.
 * Todas as rotas antigas seguem valendo nos dois modos.
 */
let casca = null;
let telasDoCliente = {};

async function ligarCasca() {
  const [modulo, cliente, hoje, bento, saude, guia, bwVisao, resumo, ativo, acoes, setores, comparar, acessos, agenda] = await Promise.all([
    import('./casca.js'), import('./views/cliente.js'), import('./views/hoje.js'), import('./views/bento.js'),
    import('./views/saude.js'), import('./views/guia.js'), import('./views/bw-visao.js'),
    import('./views/resumo-v5.js'), import('./views/ativo-v5.js'), import('./views/acoes-v5.js'),
    import('./views/setores-v5.js'), import('./views/comparar-v5.js'), import('./views/acessos-v5.js'),
    import('./views/agenda.js'),
  ]);
  casca = modulo;
  telasDoCliente = cliente.TELAS_DO_CLIENTE;
  Object.assign(TELAS, {
    hoje: hoje.default, inicio: bento.inicioBento, 'bw-visao': bwVisao.default,
    resumo: resumo.default, ativo: ativo.default, acoes: acoes.default, setores: setores.default,
    comparar: comparar.default, acessos: acessos.default,
  });
  // A semana da agenda (#/agenda), aberta pelo cartão da Início: mesmo acesso da Início.
  Object.assign(TELAS, { agenda: agenda.default });
  for (const r of ['hoje', 'inicio', 'bw-visao', 'agenda']) ROTAS_SEM_CARTEIRA.add(r);
  Object.assign(ABA_DA_ROTA, { 'bw-visao': 'bw' });
  ITEM_DO_MENU.inicio = 'hoje';
  // A Início é a grade em cartões (views/bento.js); a Início antiga (views/inicio.js) não tem mais rota.
  // O Guia vale em todo lugar (rascunho e edições no sx_base; o servidor barra pela área `guia`).
  Object.assign(TELAS, { guia: guia.default, 'guia-bdrs': guia.guiaBdrs });
  ROTAS_SEM_CARTEIRA.add('guia');
  ROTAS_SEM_CARTEIRA.add('guia-bdrs');
  Object.assign(ABA_DA_ROTA, { guia: 'guia', 'guia-bdrs': 'guia' });
  // Saúde lê os logs do Mac: só no servidor local.
  if (recursosLocais()) {
    Object.assign(TELAS, { saude: saude.default });
    ROTAS_SEM_CARTEIRA.add('saude');
    Object.assign(ABA_DA_ROTA, { saude: 'acessos' });
  }
}

/** Itens da lateral antiga que só existem com a casca (Hoje, Saúde): fora dela, saem do DOM. */
function acertarItensDaCasca() {
  for (const item of document.querySelectorAll('[data-so-casca]')) {
    const local = item.dataset.soCasca === 'local';
    if (!cascaLigada() || (local && !recursosLocais())) item.remove();
  }
}

/*
 * O rodapé da lateral só fala quando há problema.
 *
 * "17 ativos · fechamento" e "base em arquivo" repetiam em toda tela que
 * estava tudo certo, e regra cumprida não é informação. O estado continua
 * sendo marcado igual (`marcarEstado`, mesmo ponto, mesmo texto); o que muda é
 * que a linha só aparece em erro ou alerta (sem preço, sem token, base no
 * navegador, somente leitura) e o rodapé inteiro some quando não sobra nada.
 *
 * `transitorio` é o "buscando cotações": não mexe na visibilidade, senão o
 * rodapé piscaria a cada troca de carteira com tudo em ordem, e uma linha de
 * erro já à vista também não some só porque uma nova busca começou.
 */
function marcarNaLateral(id, situacao, texto, { transitorio = false } = {}) {
  marcarEstado(id, situacao, texto);
  const linha = document.getElementById(id);
  // No celular a lateral é um trilho estreito e o texto quebra: no toque, o title diz inteiro.
  if (linha) linha.title = texto;
  if (linha && !transitorio) linha.classList.toggle('esconde', situacao !== 'erro' && situacao !== 'alerta');
  acertarRodape();
}

function acertarRodape() {
  const rodape = document.querySelector('.lateral-rodape');
  if (!rodape) return;
  rodape.classList.toggle('esconde', ![...rodape.children].some((filho) => !filho.classList.contains('esconde')));
}

export const PERIODOS = [
  { id: 'completo', rotulo: 'Completo' },
  { id: '3m', rotulo: '3M', meses: 3 },
  { id: '6m', rotulo: '6M', meses: 6 },
  { id: '1a', rotulo: '1A', meses: 12 },
  { id: '2a', rotulo: '2A', meses: 24 },
  { id: '3a', rotulo: '3A', meses: 36 },
  { id: 'ano', rotulo: 'No ano' },
  { id: 'personalizado', rotulo: 'Escolher' },
];

/** Faixa de botões de período. Uma só, usada por todas as telas. */
export function faixaPeriodo(atual) {
  const escolhido = store.pref('periodoCustom') || {};
  return `<div class="segmento">
    ${PERIODOS.map((p) => {
      const ativo = p.id === atual;
      const rotulo = p.id === 'personalizado' && ativo && escolhido.de
        ? `${dataCurta(escolhido.de)} – ${dataCurta(escolhido.ate)}`
        : p.rotulo;
      return `<button data-acao="periodo" data-periodo="${p.id}" class="${ativo ? 'ativo' : ''}"
        ${p.id === 'personalizado' ? 'title="Escolher as datas"' : ''}>${rotulo}</button>`;
    }).join('')}
  </div>`;
}

/*
 * Em janela estreita o seletor de período rola por dentro (app.css, topo), e o
 * período escolhido podia nascer fora da vista: "Escolher" é o último botão.
 */
function mostrarPeriodoEscolhido(caixa) {
  const faixa = caixa.querySelector('.segmento');
  const escolhido = faixa?.querySelector('button.ativo');
  if (!escolhido || faixa.scrollWidth <= faixa.clientWidth) return;
  const inicio = escolhido.getBoundingClientRect().left - faixa.getBoundingClientRect().left + faixa.scrollLeft;
  faixa.scrollLeft = Math.max(0, inicio - (faixa.clientWidth - escolhido.offsetWidth) / 2);
}

/** Modal de intervalo livre. Limita ao que a carteira realmente tem. */
function abrirEscolhaDePeriodo() {
  const ctx = cacheContexto.get(estado.carteiraId);
  Promise.resolve(ctx).then((pronto) => {
    const datas = pronto?.datas || [];
    const primeira = datas[0] || '2015-01-01';
    const ultima = datas[datas.length - 1] || new Date().toISOString().slice(0, 10);
    const atual = store.pref('periodoCustom') || {};

    const fundo = abrirModal({
      titulo: 'Escolher período',
      corpo: `
        <div class="grade g-2" style="gap:12px">
          <div class="campo"><label for="p-de">De</label>
            <input class="entrada num" type="date" id="p-de" value="${atual.de || primeira}" min="${primeira}" max="${ultima}"></div>
          <div class="campo"><label for="p-ate">Até</label>
            <input class="entrada num" type="date" id="p-ate" value="${atual.ate || ultima}" min="${primeira}" max="${ultima}"></div>
        </div>
        <div class="ajuda mudo-2">A carteira tem histórico de ${dataCurta(primeira)} a ${dataCurta(ultima)}.</div>
        <div class="pilulas" id="p-atalhos">
          <span class="pilula" data-meses="1">último mês</span>
          <span class="pilula" data-meses="3">3 meses</span>
          <span class="pilula" data-ano="${ultima.slice(0, 4)}">${ultima.slice(0, 4)}</span>
          <span class="pilula" data-ano="${Number(ultima.slice(0, 4)) - 1}">${Number(ultima.slice(0, 4)) - 1}</span>
          <span class="pilula" data-tudo>tudo</span>
        </div>`,
      pe: `<button class="btn" data-cancelar>Cancelar</button>
           <button class="btn btn-primario" data-aplicar>Aplicar</button>`,
    });

    const campoDe = fundo.querySelector('#p-de');
    const campoAte = fundo.querySelector('#p-ate');

    fundo.querySelector('#p-atalhos').addEventListener('click', (ev) => {
      const alvo = ev.target.closest('[data-meses], [data-ano], [data-tudo]');
      if (!alvo) return;
      if (alvo.dataset.tudo !== undefined) { campoDe.value = primeira; campoAte.value = ultima; return; }
      if (alvo.dataset.ano) {
        const ano = alvo.dataset.ano;
        campoDe.value = `${ano}-01-01` < primeira ? primeira : `${ano}-01-01`;
        campoAte.value = `${ano}-12-31` > ultima ? ultima : `${ano}-12-31`;
        return;
      }
      const base = new Date(`${ultima}T00:00:00Z`);
      base.setUTCMonth(base.getUTCMonth() - Number(alvo.dataset.meses));
      campoDe.value = base.toISOString().slice(0, 10);
      campoAte.value = ultima;
    });

    fundo.querySelector('[data-cancelar]').addEventListener('click', fecharModal);
    fundo.querySelector('[data-aplicar]').addEventListener('click', () => {
      const de = campoDe.value;
      const ate = campoAte.value;
      if (!de || !ate || de >= ate) { toast('O início precisa ser antes do fim.', 'alerta'); return; }
      store.pref('periodoCustom', { de, ate });
      fecharModal();
      definirPeriodo('personalizado');
    });
  });
}

const estado = {
  rota: 'carteiras',
  carteiraId: null,
  periodo: 'completo',
  contexto: null,
  carregando: false,
  desmontar: [],
};

// ---------------------------------------------------------------------------
// Contexto: tudo que uma tela de carteira precisa, calculado uma vez.
// ---------------------------------------------------------------------------

const cacheContexto = new Map();

export function invalidarContexto(carteiraId = null) {
  if (carteiraId) cacheContexto.delete(carteiraId);
  else cacheContexto.clear();
  casca?.esquecerRetornos(carteiraId);
  limparCacheBenchmarks();
}

export async function contextoDe(carteiraId, { forcarCotacoes = false } = {}) {
  if (!forcarCotacoes && cacheContexto.has(carteiraId)) return cacheContexto.get(carteiraId);

  const promessa = montarContexto(carteiraId, { forcarCotacoes });
  cacheContexto.set(carteiraId, promessa);
  try {
    return await promessa;
  } catch (erro) {
    cacheContexto.delete(carteiraId);
    throw erro;
  }
}

async function montarContexto(carteiraId, { forcarCotacoes }) {
  const carteira = store.carteira(carteiraId);
  const transacoes = store.transacoes(carteiraId);
  const tickers = [...new Set(transacoes.map((t) => t.ticker).filter(Boolean))];

  marcarNaLateral('estado-cotacao', 'alerta', 'buscando cotações', { transitorio: true });

  const precos = await api.carregarPrecos(tickers, { forcar: forcarCotacoes });
  const { cotacoes, precosAtuais, porFechamento } = precos;

  const consolidado = consolidar(transacoes, cotacoes);
  const { pontos } = serieDiaria(transacoes, precos.series, { precosAtuais });
  const datas = pontos.map((p) => p.dt);
  casca?.informarDados(datas[datas.length - 1]);

  const metas = store.pref('metas') || {};
  const idsBenchmark = [...new Set([...(carteira?.benchmarks || []), 'cdi'])];
  const benchmarks = datas.length ? await carregarBenchmarks(idsBenchmark, datas, metas) : {};

  const principal = (carteira?.benchmarks || []).find((id) => benchmarks[id]) || 'cdi';
  const painel = pontos.length > 2
    ? indicadores(pontos, benchmarks[principal]?.serie || { d: [], c: [] }, benchmarks.cdi?.serie || { d: [], c: [] })
    : null;

  const proventos = proventosDetalhados(transacoes);
  const taxaInterna = xirr(fluxosParaXirr(transacoes, consolidado.patrimonio, datas[datas.length - 1] || new Date().toISOString().slice(0, 10)));

  // Só interessa avisar sobre papel que está em carteira hoje. Papel encerrado
  // não precisa de cotação, e avisar sobre ele é ruído.
  const abertos = new Set(consolidado.abertas.map((p) => p.ticker));
  const semPrecoNenhum = tickers.filter((t) => !cotacoes[t] && abertos.has(t));
  const falhas = precos.falhas.filter((f) => semPrecoNenhum.includes(f.ticker));
  const fechamentoEmAberto = porFechamento.filter((f) => abertos.has(f.ticker));

  if (!tickers.length) marcarNaLateral('estado-cotacao', '', 'sem ativos');
  else if (semPrecoNenhum.length) marcarNaLateral('estado-cotacao', 'erro', `${semPrecoNenhum.length} sem preço`);
  else if (fechamentoEmAberto.length) marcarNaLateral('estado-cotacao', '', `${fechamentoEmAberto.length} ${fechamentoEmAberto.length === 1 ? 'ativo' : 'ativos'} · fechamento`);
  else marcarNaLateral('estado-cotacao', 'ok', `cotações ${horaAgora()}`);

  return {
    carteira,
    transacoes,
    tickers,
    cotacoes,
    falhasCotacao: falhas,
    porFechamento: fechamentoEmAberto,
    series: precos.series,
    eventos: precos.eventos || {},
    fonteHistorico: precos.fonte,
    semHistorico: precos.semHistorico,
    consolidado,
    pontos,
    datas,
    benchmarks,
    benchmarkPrincipal: principal,
    indicadores: painel,
    proventos,
    taxaInterna,
    atualizadoEm: new Date(),
  };
}

/** Recorta a série num período e recalcula o acumulado a partir do novo início. */
export function recortar(pontos, periodo) {
  if (!pontos.length || periodo === 'completo') return pontos;

  // Intervalo livre: recorta dos dois lados.
  if (periodo === 'personalizado') {
    const { de, ate } = store.pref('periodoCustom') || {};
    if (!de || !ate) return pontos;
    const dentro = pontos.filter((p) => p.dt >= de && p.dt <= ate);
    if (dentro.length < 2) return pontos;
    let composto = 1;
    return dentro.map((p, i) => {
      if (i > 0) composto *= 1 + p.retorno;
      return { ...p, retorno: i === 0 ? 0 : p.retorno, acumulado: composto - 1 };
    });
  }

  const ultima = pontos[pontos.length - 1].dt;
  let corte;
  if (periodo === 'ano') {
    corte = `${ultima.slice(0, 4)}-01-01`;
  } else {
    const meses = PERIODOS.find((p) => p.id === periodo)?.meses || 12;
    const base = new Date(`${ultima}T00:00:00Z`);
    base.setUTCMonth(base.getUTCMonth() - meses);
    corte = base.toISOString().slice(0, 10);
  }

  const recorte = pontos.filter((p) => p.dt >= corte);
  if (recorte.length < 2) return pontos;

  let acumulado = 1;
  return recorte.map((p, i) => {
    if (i > 0) acumulado *= 1 + p.retorno;
    return { ...p, retorno: i === 0 ? 0 : p.retorno, acumulado: acumulado - 1 };
  });
}

export function recortarSerie(serie, datas) {
  if (!datas.length) return { d: [], c: [] };
  const inicio = datas[0];
  const fim = datas[datas.length - 1];
  const d = [];
  const c = [];
  for (let i = 0; i < serie.d.length; i++) {
    if (serie.d[i] < inicio || serie.d[i] > fim) continue;
    d.push(serie.d[i]);
    c.push(serie.c[i]);
  }
  if (!c.length) return { d: [], c: [] };
  const base = c[0];
  return { d, c: c.map((v) => (base > 0 ? v / base - 1 : 0)) };
}

// ---------------------------------------------------------------------------
// Navegação
// ---------------------------------------------------------------------------

export function ir(rota, carteiraId = estado.carteiraId) {
  location.hash = ROTAS_SEM_CARTEIRA.has(rota)
    ? `#/${rota}`
    : `#/${carteiraId}/${rota}`;
}

export function periodoAtual() { return estado.periodo; }

export function definirPeriodo(periodo) {
  estado.periodo = periodo;
  store.pref('periodo', periodo);
  desenhar();
}

export async function recarregar({ forcarCotacoes = false } = {}) {
  if (forcarCotacoes && estado.carteiraId) invalidarContexto(estado.carteiraId);
  await desenhar({ forcarCotacoes });
}

// ---------------------------------------------------------------------------
// Desenho
// ---------------------------------------------------------------------------

let desenhos = 0;

async function desenhar({ forcarCotacoes = false } = {}) {
  const { rota, carteiraId, ticker, alvo: alvoDaRota } = lerRota(location.hash, { telas: TELAS, carteiraAtual: estado.carteiraId });
  if (casca) {
    // Casca nova: #/hoje virou #/inicio, e o cliente entra direto na carteira dele ("Ver como").
    if (rota === 'hoje') { location.hash = '#/inicio'; return; }
    // A prévia #/inicio-bento virou a própria Início.
    if (/^#\/inicio-bento\b/.test(location.hash)) { location.hash = '#/inicio'; return; }
    const desvio = casca.desvioDoPapel(rota);
    if (desvio && location.hash !== desvio) { location.hash = desvio; return; }
  }
  // Navegação mais nova que este desenho: o cabeçalho não pode ser escrito pela tela que ficou para trás.
  const vez = ++desenhos;
  estado.rota = rota;
  estado.carteiraId = carteiraId;
  // O papel da rota #/ativo/PETR4 chega à tela pelo estado, como o resto.
  estado.ticker = ticker || null;
  // O alvo cru das rotas de estudo: slug do setor, lista do comparador.
  estado.alvo = alvoDaRota || null;
  // O assistente pergunta sempre com a tela atual: carteira, papel ou proposta aberta.
  telaDoAssistente({ view: rota, carteira: carteiraId, alvo: ticker || alvoDaRota || null });

  // Só grava quando a carteira realmente mudou. Gravar a cada navegação
  // reescreveria a base inteira à toa, e qualquer estado ruim em memória
  // acabaria persistido no arquivo.
  if (carteiraId && store.carteira(carteiraId) && store.pref('carteiraAtual') !== carteiraId) {
    store.pref('carteiraAtual', carteiraId);
  }

  // Cliente ("Ver como" ou login de cliente) tem a própria versão do Resumo e dos documentos.
  const tela = (casca && casca.papel() === 'cliente' && telasDoCliente[rota]) || TELAS[rota] || TELAS.carteiras;
  const alvo = $('#tela');
  const topoTitulo = $('#topo-titulo');
  const topoAcoes = $('#topo-acoes');

  for (const fn of estado.desmontar) { try { fn(); } catch { /* ok */ } }
  estado.desmontar = [];

  // Marca o item ativo da navegação.
  const itemAceso = ITEM_DO_MENU[rota] || rota;
  for (const item of document.querySelectorAll('.nav-item')) {
    const aceso = item.dataset.rota === itemAceso;
    item.classList.toggle('ativo', aceso);
    if (aceso) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
    item.href = ROTAS_SEM_CARTEIRA.has(item.dataset.rota)
      ? `#/${item.dataset.rota}`
      : `#/${carteiraId || ''}/${item.dataset.rota}`;
  }
  const temCarteira = !!(carteiraId && store.carteira(carteiraId));
  for (const item of document.querySelectorAll('[data-precisa-carteira]')) {
    item.classList.toggle('esconde', !temCarteira);
  }
  /*
   * Áreas restritas somem do menu para quem não tem acesso. Sumir do menu é
   * conforto: o conteúdo é barrado no servidor, e digitar a rota na mão só
   * leva a uma tela dizendo que a área é restrita.
   */
  for (const item of document.querySelectorAll('[data-aba]')) {
    item.classList.toggle('esconde', !store.temAba(item.dataset.aba));
  }

  casca?.atualizarCasca({ rota, carteiraId, ticker, href: (r) => (ROTAS_SEM_CARTEIRA.has(r) ? `#/${r}` : `#/${carteiraId || ''}/${r}`) });

  if (tela.precisaCarteira && !temCarteira) { location.hash = '#/carteiras'; return; }
  if (ABA_DA_ROTA[rota] && !store.temAba(ABA_DA_ROTA[rota])) { location.hash = '#/carteiras'; return; }

  alvo.innerHTML = '<div class="tela-conteudo"><div class="cartao" style="height:220px" ></div></div>';
  alvo.querySelector('.cartao').classList.add('esqueleto');

  let ctx = null;
  if (tela.precisaCarteira) {
    try {
      ctx = await contextoDe(carteiraId, { forcarCotacoes });
    } catch (erro) {
      alvo.innerHTML = `<div class="tela-conteudo"><div class="cartao"><div class="cartao-corpo">
        <p class="mudo">Não deu pra montar a carteira: ${erro.message}</p></div></div></div>`;
      return;
    }
  }
  if (casca && vez !== desenhos) return;

  topoTitulo.innerHTML = tela.titulo(ctx, estado);
  topoAcoes.innerHTML = tela.acoes ? tela.acoes(ctx, estado) : '';
  casca?.vestirCabecalho({ rota, carteiraId, ticker, ctx });
  mostrarPeriodoEscolhido(topoAcoes);

  alvo.innerHTML = '';
  alvo.scrollTop = 0;
  const conteudo = document.createElement('div');
  conteudo.className = 'tela-conteudo';
  alvo.appendChild(conteudo);

  const limpezas = await tela.montar(conteudo, ctx, estado);
  if (Array.isArray(limpezas)) estado.desmontar.push(...limpezas.filter(Boolean));
  else if (typeof limpezas === 'function') estado.desmontar.push(limpezas);
  casca?.depoisDeDesenhar();
}

// ---------------------------------------------------------------------------
// Ações globais do topo
// ---------------------------------------------------------------------------

delegar(document.body, 'click', '[data-acao]', async (ev, alvo) => {
  const acao = alvo.dataset.acao;

  if (acao === 'periodo') {
    if (alvo.dataset.periodo === 'personalizado') { abrirEscolhaDePeriodo(); return; }
    definirPeriodo(alvo.dataset.periodo);
    return;
  }

  if (acao === 'atualizar') {
    alvo.disabled = true;
    alvo.classList.add('girando');
    try {
      await recarregar({ forcarCotacoes: true });
      toast('Cotações atualizadas.', 'ok', 2400);
    } catch (erro) {
      toast(`Falha ao atualizar: ${erro.message}`, 'erro');
    } finally {
      alvo.disabled = false;
    }
    return;
  }

  if (acao === 'tema') {
    const atual = document.documentElement.dataset.tema === 'claro' ? 'escuro' : 'claro';
    // Claro e escuro trocam por esmaecimento da página inteira (motion.trocarTema), sem piscar.
    const { trocarTema } = await import('./motion.js');
    trocarTema(() => {
      document.documentElement.dataset.tema = atual;
      store.pref('tema', atual);
      return desenhar();
    });
  }
});

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

/*
 * A entrada é pública, e o login é chamado dentro dela.
 *
 * O domínio sempre foi público e a porta sempre foi um formulário: quem não
 * tem conta batia num campo de senha sem saber o que havia do outro lado. A
 * apresentação vem primeiro e o formulário entra por cima quando alguém pede,
 * o que não muda nada de segurança (quem barra continua sendo o `/api/data`,
 * com o token conferido no servidor) e muda tudo de primeira impressão.
 */

/*
 * Vídeo de fundo teima em não tocar, e o navegador não avisa.
 *
 * `autoplay` é recusado sem `muted`, e mesmo com ele o Safari devolve uma
 * promessa rejeitada quando a aba abre em segundo plano. Insistir de segundo
 * em segundo e no primeiro toque cobre os dois casos; a rejeição é engolida
 * porque ela é esperada, não é erro.
 */
/*
 * A peça do topo tem dois tamanhos, e a escolha é por largura de tela.
 *
 * O master é 1080p. Numa tela Retina o vídeo é exibido com cerca de 2500 pixels
 * de dispositivo, então o navegador esticava 1,3 vez com filtro simples e o
 * wireframe fino saía borrado. A cópia de 2560 já chega pronta, ampliada com
 * lanczos e realce leve fora do navegador: não inventa detalhe que o master não
 * tem, mas troca uma interpolação ruim por uma boa. No celular a mesma peça é
 * exibida com menos de 900 pixels, onde 2560 seria 4,5 MB de dado jogado fora.
 *
 * Tudo em H.264. O material original vinha em HEVC, que o Chrome no Windows só
 * decodifica com apoio do hardware e o Firefox não decodifica: a entrada abriria
 * sem fundo nenhum, sem erro na tela.
 */
/* Largura zero acontece em aba escondida e em painel ainda sem layout, e não
   é celular: na dúvida vale a peça grande, que é a que não tem como decepcionar. */
const ehTelaEstreita = () => window.innerWidth > 0 && window.innerWidth <= 700;
const videoDoTopo = () => (ehTelaEstreita() ? '/app/midia/hero-pequeno.mp4' : '/app/midia/hero.mp4');

/* Girar o celular ou arrastar a janela pode cruzar a fronteira. Só troca quando
   ela é cruzada de fato, porque trocar o `src` recomeça a peça do zero. */
function acompanharLargura(video) {
  const aoRedimensionar = () => {
    const alvo = videoDoTopo();
    if (video.getAttribute('src') === alvo) return;
    video.setAttribute('src', alvo);
    video.muted = true;
    video.play().catch(() => {});
  };
  window.addEventListener('resize', aoRedimensionar);
  return () => window.removeEventListener('resize', aoRedimensionar);
}

function insistirNoVideo(video) {
  if (!video) return () => {};
  const tocar = () => { video.muted = true; video.play().catch(() => {}); };
  tocar();
  const relogio = setInterval(() => { if (video.paused) tocar(); }, 1000);
  document.addEventListener('click', tocar, { once: true });
  document.addEventListener('touchstart', tocar, { once: true });
  return () => clearInterval(relogio);
}

function telaDeLogin(recado = '', { jaEntrou = false, aoEntrar = null } = {}) {
  document.querySelector('.app').classList.add('esconde');

  const porta = document.createElement('div');
  porta.className = 'porta';
  porta.innerHTML = `
    <section class="pt-hero">
      <video class="pt-video" src="${videoDoTopo()}" autoplay muted loop playsinline preload="auto"></video>
      <div class="pt-veu"></div>

      <header class="pt-topo">
        <div class="pt-marca">
          <svg class="so-classico"><use href="#i-prisma"/></svg>
          <b class="so-classico">prisma</b><span class="so-classico pt-interno">Interno</span>
          <svg class="so-novo pt-simbolo-novo" aria-hidden="true"><use href="#i-prisma-novo"/></svg>
          <svg class="so-novo pt-palavra-novo" role="img" aria-label="Prisma"><use href="#i-prisma-palavra"/></svg>
          <span class="so-novo pt-interno">Interno</span>
        </div>
        <button class="pt-tema chanfro" id="pt-tema" type="button" title="Alternar tema">
          <svg><use href="#i-tema"/></svg>
        </button>
      </header>

      <h1 class="pt-titulo">
        <span>Inteligência</span>
        <span>de</span>
        <span>carteira</span>
        <span class="recuo">para</span>
        <span class="recuo">a</span>
        <span class="recuo ciano">mesa</span>
      </h1>

      <div class="pt-acao">
        <button class="btn-marca" id="pt-entrar" type="button">Entrar</button>
        <span class="pt-risco"></span>
      </div>
    </section>

    <section class="pt-sobre">
      <div class="pt-sobre-txt">
        <h2>
          <span>Do pregão</span>
          <span class="recuo">ao relatório</span>
        </h2>
        <p>Rentabilidade, proventos, benchmark e o acervo de research na mesma tela.
        Os números vêm da B3 e da CVM, e o que não fecha aparece declarado.</p>
      </div>
      <div class="pt-sobre-media">
        <video src="/app/midia/sobre.mp4" autoplay muted loop playsinline preload="auto"></video>
        <span class="pt-tinta"></span>
      </div>
    </section>`;
  document.body.appendChild(porta);

  const paradas = [
    insistirNoVideo(porta.querySelector('.pt-video')),
    insistirNoVideo(porta.querySelector('.pt-sobre-media video')),
    acompanharLargura(porta.querySelector('.pt-video')),
  ];

  porta.querySelector('#pt-tema').addEventListener('click', () => {
    const atual = document.documentElement.dataset.tema === 'claro' ? 'escuro' : 'claro';
    document.documentElement.dataset.tema = atual;
    store.pref('tema', atual);
  });

  porta.querySelector('#pt-entrar').addEventListener('click', () => {
    // Sessão de pé não pede senha outra vez: o botão só abre o painel.
    if (jaEntrou && aoEntrar) {
      paradas.forEach((parar) => parar());
      aoEntrar();
      return;
    }
    abrirFormulario(porta, recado, paradas);
  });
  if (recado) abrirFormulario(porta, recado, paradas);
}

function abrirFormulario(porta, recado, paradas) {
  if (porta.querySelector('.pt-caixa')) return;

  const caixa = document.createElement('div');
  caixa.className = 'pt-caixa';
  caixa.innerHTML = `
    <button class="pt-fechar chanfro" id="l-fechar" type="button" title="Voltar">
      <svg><use href="#i-fechar"/></svg>
    </button>
    <form id="form-login">
      <h3>Entrar</h3>
      <p class="porta-texto">${recado || 'Acesso restrito à equipe da GTF Capital.'}</p>
      <div class="campo">
        <label for="l-email">Email</label>
        <input class="entrada" id="l-email" type="email" autocomplete="username" required>
      </div>
      <div class="campo">
        <label for="l-senha">Senha</label>
        <input class="entrada" id="l-senha" type="password" autocomplete="current-password" required>
      </div>
      <div class="porta-erro esconde" id="l-erro"></div>
      <button class="btn-marca" type="submit" id="l-enviar">Entrar</button>
    </form>`;
  porta.appendChild(caixa);

  const form = caixa.querySelector('#form-login');
  const erro = caixa.querySelector('#l-erro');
  const botao = caixa.querySelector('#l-enviar');
  caixa.querySelector('#l-email').focus();

  const fechar = () => caixa.remove();
  caixa.querySelector('#l-fechar').addEventListener('click', fechar);
  caixa.addEventListener('click', (ev) => { if (ev.target === caixa) fechar(); });
  document.addEventListener('keydown', function aoEscapar(ev) {
    if (ev.key !== 'Escape') return;
    fechar();
    document.removeEventListener('keydown', aoEscapar);
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    erro.classList.add('esconde');
    botao.disabled = true;
    botao.textContent = 'Entrando...';
    try {
      await auth.entrar(form.querySelector('#l-email').value, form.querySelector('#l-senha').value);
      paradas.forEach((parar) => parar());
      location.reload();
    } catch (falha) {
      erro.textContent = /invalid|credential/i.test(falha.message)
        ? 'Email ou senha não conferem.'
        : falha.message;
      erro.classList.remove('esconde');
      botao.disabled = false;
      botao.textContent = 'Entrar';
    }
  });
}

// ---------------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------------

/*
 * A porta da frente aparece para quem chega pela porta da frente.
 *
 * Quem já tem sessão válida ia direto para o painel e nunca via a entrada: o
 * roteador escrevia `#/gtf-dividendos/resumo` sozinho e a apresentação passava
 * batido. Mas forçar a entrada em todo carregamento quebraria marcador e link
 * compartilhado, que é justamente como a mesa navega.
 *
 * O critério é o hash. Sem hash, a pessoa digitou o domínio e a entrada é o
 * destino; com hash, ela pediu uma tela específica e o destino é aquela tela.
 * Com sessão válida o ENTRAR não pede senha de novo, só abre.
 */
async function iniciar() {
  const ambiente = await api.ambiente();
  const exigeLogin = auth.configurar(ambiente);
  const temSessao = !exigeLogin || (await auth.temSessaoValida());

  if (!temSessao || !location.hash) {
    telaDeLogin('', { jaEntrou: temSessao, aoEntrar: () => abrirPainel(ambiente) });
    return;
  }

  await abrirPainel(ambiente);
}

async function abrirPainel(ambiente) {
  document.querySelector('.porta')?.remove();
  document.querySelector('.app').classList.remove('esconde');

  await store.carregar();

  /*
   * Sessão aceita pelo navegador e recusada pelo servidor.
   *
   * `temSessaoValida()` só olha o relógio da sessão guardada; quem decide é o
   * Supabase, e ele pode recusar um token que ainda não venceu localmente
   * (revogado, projeto com chave girada, refresh já consumido por outra aba).
   * Nesse caso o GET da base volta 401 e o store entrega uma base vazia, sem
   * erro nenhum na tela: o painel abre com "Nenhuma carteira ainda" e some com
   * as áreas restritas, como se os dados tivessem sumido. Aconteceu em
   * produção. Sessão recusada pelo servidor é sessão inválida, e o caminho é a
   * porta de login, não um painel vazio que mente sobre o estado da base.
   */
  if (store.ondeGrava() === 'sem-acesso') {
    await auth.sair();
    document.querySelector('.app').classList.add('esconde');
    telaDeLogin('A sessão expirou. Entre de novo para continuar.');
    return;
  }

  document.documentElement.dataset.tema = store.pref('tema') || 'escuro';
  sincronizarVisual();
  // Casca nova: ligada para todos, menos quem escolheu o visual anterior em Ajustes.
  definirRecursosLocais(ambiente.recursosLocais);
  if (decidirCasca()) {
    await Promise.all([vestirCasca(true), ligarCasca()]);
  } else {
    vestirCasca(false);
  }
  acertarItensDaCasca();
  iniciarAssistente();
  casca?.iniciarCasca({
    retornoDaCarteira: (id) => contextoDe(id).then((c) => (c.pontos.length ? c.pontos[c.pontos.length - 1].acumulado : null)),
    redesenhar: () => desenhar(),
  });
  estado.periodo = store.pref('periodo') || 'completo';
  const rotuloBase = {
    arquivo: ['ok', 'base em arquivo'],
    supabase: ['ok', 'base no supabase'],
    leitura: ['alerta', 'somente leitura'],
    navegador: ['alerta', 'base no navegador'],
  }[ambiente.persistencia] || ['alerta', ambiente.persistencia];
  marcarNaLateral('estado-base', rotuloBase[0], rotuloBase[1]);

  if (store.somenteLeitura()) {
    toast('Painel em modo leitura: as carteiras são publicadas por push no repositório.', 'info', 7000);
  }

  if (!ambiente.brapiToken) marcarNaLateral('estado-cotacao', 'erro', 'sem token brapi');

  /*
   * A conta fica no rodapé mesmo com tudo em ordem: é o botão de sair, não um
   * estado. Sem o ponto verde que tinha antes, que só dizia "logado", e isso
   * quem está na tela já sabe.
   */
  const quem = auth.usuario();
  if (quem?.email) {
    const rodape = document.querySelector('.lateral-rodape');
    const linha = document.createElement('button');
    linha.type = 'button';
    linha.className = 'estado-fonte sair';
    linha.title = `Sair (${quem.email})`;
    const email = document.createElement('span');
    email.className = 'corta';
    email.textContent = quem.email;
    linha.appendChild(email);
    linha.addEventListener('click', async () => { await auth.sair(); location.reload(); });
    rodape.appendChild(linha);
    acertarRodape();
  }

  if (!location.hash) {
    // Carteira de entrada definida em Acessos vence a última usada; se o login não a vê, segue o de sempre.
    const inicial = store.meuAcesso()?.inicial;
    const guardada = store.pref('carteiraAtual');
    // Na casca nova a entrada é a Início; o cliente é desviado para a carteira dele no desenhar.
    location.hash = casca ? `#/${casca.rotaDeEntrada()}`
      : inicial && store.carteira(inicial) ? `#/${inicial}/resumo`
        : guardada && store.carteira(guardada) ? `#/${guardada}/resumo` : '#/carteiras';
  }

  window.addEventListener('hashchange', () => desenhar());
  store.aoMudar(() => { /* redesenho é explícito nas telas */ });
  // Base mesclada depois de um conflito: os números em cache podem ser de antes da mescla.
  window.addEventListener('prisma:base-mesclada', () => invalidarContexto());

  await desenhar();

  if (!ambiente.brapiToken && !(casca && casca.papel() === 'cliente')) {
    toast('Sem token da brapi: as cotações não vão carregar. Ajustes explica como configurar.', 'alerta', 9000);
  }
}

iniciar().catch((erro) => {
  console.error(erro);
  document.getElementById('tela').innerHTML =
    `<div class="tela-conteudo"><div class="cartao"><div class="cartao-corpo">
      <h3 style="margin-bottom:8px">O Prisma Interno não subiu</h3>
      <p class="mudo">${erro.message}</p></div></div></div>`;
});

export { estado };
