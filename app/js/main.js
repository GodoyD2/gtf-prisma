// Ponto de entrada: roteamento, contexto de dados e casca da interface.

import * as store from './store.js';
import * as api from './api.js';
import { consolidar, serieDiaria, proventosDetalhados } from './engine.js';
import { indicadores, xirr, fluxosParaXirr, retornosMensais } from './metrics.js';
import { carregarBenchmarks, limparCacheBenchmarks } from './benchmarks.js';
import { $, marcarEstado, toast, delegar, abrirModal, fecharModal } from './ui.js';
import { horaAgora, dataCurta } from './fmt.js';
import * as auth from './auth.js';

import telaCarteiras from './views/carteiras.js';
import telaResumo from './views/resumo.js';
import telaRentabilidade from './views/rentabilidade.js';
import telaProventos from './views/proventos.js';
import telaTransacoes from './views/transacoes.js';
import telaSimulador from './views/simulador.js';
import telaAjustes from './views/ajustes.js';

const TELAS = {
  carteiras: telaCarteiras,
  resumo: telaResumo,
  rentabilidade: telaRentabilidade,
  proventos: telaProventos,
  transacoes: telaTransacoes,
  simulador: telaSimulador,
  ajustes: telaAjustes,
};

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

  marcarEstado('estado-cotacao', 'alerta', 'buscando cotações');

  const precos = await api.carregarPrecos(tickers, { forcar: forcarCotacoes });
  const { cotacoes, precosAtuais, porFechamento } = precos;

  const consolidado = consolidar(transacoes, cotacoes);
  const { pontos } = serieDiaria(transacoes, precos.series, { precosAtuais });
  const datas = pontos.map((p) => p.dt);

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

  if (!tickers.length) marcarEstado('estado-cotacao', '', 'sem ativos');
  else if (semPrecoNenhum.length) marcarEstado('estado-cotacao', 'erro', `${semPrecoNenhum.length} sem preço`);
  else if (fechamentoEmAberto.length) marcarEstado('estado-cotacao', 'alerta', `${fechamentoEmAberto.length} pelo fechamento`);
  else marcarEstado('estado-cotacao', 'ok', `cotações ${horaAgora()}`);

  return {
    carteira,
    transacoes,
    tickers,
    cotacoes,
    falhasCotacao: falhas,
    porFechamento: fechamentoEmAberto,
    series: precos.series,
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
  location.hash = rota === 'carteiras' || rota === 'ajustes' || rota === 'simulador'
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

function lerRota() {
  const bruto = location.hash.replace(/^#\/?/, '');
  const partes = bruto.split('/').filter(Boolean);

  if (!partes.length) return { rota: 'carteiras', carteiraId: null };
  if (TELAS[partes[0]] && partes[0] !== 'carteiras') {
    // rota sem carteira (ajustes)
    return { rota: partes[0], carteiraId: partes[1] || estado.carteiraId };
  }
  if (partes[0] === 'carteiras') return { rota: 'carteiras', carteiraId: null };
  if (partes[0] === 'simulador') return { rota: 'simulador', carteiraId: null };
  return { rota: TELAS[partes[1]] ? partes[1] : 'resumo', carteiraId: partes[0] };
}

// ---------------------------------------------------------------------------
// Desenho
// ---------------------------------------------------------------------------

async function desenhar({ forcarCotacoes = false } = {}) {
  const { rota, carteiraId } = lerRota();
  estado.rota = rota;
  estado.carteiraId = carteiraId;

  // Só grava quando a carteira realmente mudou. Gravar a cada navegação
  // reescreveria a base inteira à toa, e qualquer estado ruim em memória
  // acabaria persistido no arquivo.
  if (carteiraId && store.carteira(carteiraId) && store.pref('carteiraAtual') !== carteiraId) {
    store.pref('carteiraAtual', carteiraId);
  }

  const tela = TELAS[rota] || TELAS.carteiras;
  const alvo = $('#tela');
  const topoTitulo = $('#topo-titulo');
  const topoAcoes = $('#topo-acoes');

  for (const fn of estado.desmontar) { try { fn(); } catch { /* ok */ } }
  estado.desmontar = [];

  // Marca o item ativo da navegação.
  for (const item of document.querySelectorAll('.nav-item')) {
    item.classList.toggle('ativo', item.dataset.rota === rota);
    item.href = item.dataset.rota === 'carteiras' || item.dataset.rota === 'ajustes'
      ? `#/${item.dataset.rota}`
      : `#/${carteiraId || ''}/${item.dataset.rota}`;
  }
  const temCarteira = !!(carteiraId && store.carteira(carteiraId));
  for (const item of document.querySelectorAll('[data-precisa-carteira]')) {
    item.classList.toggle('esconde', !temCarteira);
  }

  if (tela.precisaCarteira && !temCarteira) { location.hash = '#/carteiras'; return; }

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

  topoTitulo.innerHTML = tela.titulo(ctx, estado);
  topoAcoes.innerHTML = tela.acoes ? tela.acoes(ctx, estado) : '';

  alvo.innerHTML = '';
  alvo.scrollTop = 0;
  const conteudo = document.createElement('div');
  conteudo.className = 'tela-conteudo';
  alvo.appendChild(conteudo);

  const limpezas = await tela.montar(conteudo, ctx, estado);
  if (Array.isArray(limpezas)) estado.desmontar.push(...limpezas.filter(Boolean));
  else if (typeof limpezas === 'function') estado.desmontar.push(limpezas);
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
    document.documentElement.dataset.tema = atual;
    store.pref('tema', atual);
    desenhar();
  }
});

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

function telaDeLogin() {
  document.querySelector('.app').classList.add('esconde');

  const porta = document.createElement('div');
  porta.className = 'porta';
  porta.innerHTML = `
    <form class="porta-cartao" id="form-login">
      <div class="porta-marca">
        <svg><use href="#i-prisma"/></svg>
        <div>
          <div class="marca-nome">PRISMA</div>
          <div class="marca-sub">GTF Capital</div>
        </div>
      </div>
      <p class="porta-texto">Acesso restrito à equipe da GTF Capital.</p>
      <div class="campo">
        <label for="l-email">Email</label>
        <input class="entrada" id="l-email" type="email" autocomplete="username" required>
      </div>
      <div class="campo">
        <label for="l-senha">Senha</label>
        <input class="entrada" id="l-senha" type="password" autocomplete="current-password" required>
      </div>
      <div class="porta-erro esconde" id="l-erro"></div>
      <button class="btn btn-primario" type="submit" id="l-enviar">Entrar</button>
    </form>`;
  document.body.appendChild(porta);

  const form = porta.querySelector('#form-login');
  const erro = porta.querySelector('#l-erro');
  const botao = porta.querySelector('#l-enviar');
  porta.querySelector('#l-email').focus();

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    erro.classList.add('esconde');
    botao.disabled = true;
    botao.textContent = 'Entrando...';
    try {
      await auth.entrar(form.querySelector('#l-email').value, form.querySelector('#l-senha').value);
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

async function iniciar() {
  const ambiente = await api.ambiente();

  if (auth.configurar(ambiente) && !(await auth.temSessaoValida())) {
    telaDeLogin();
    return;
  }

  await store.carregar();

  document.documentElement.dataset.tema = store.pref('tema') || 'escuro';
  estado.periodo = store.pref('periodo') || 'completo';
  const rotuloBase = {
    arquivo: ['ok', 'base em arquivo'],
    supabase: ['ok', 'base no supabase'],
    leitura: ['alerta', 'somente leitura'],
    navegador: ['alerta', 'base no navegador'],
  }[ambiente.persistencia] || ['alerta', ambiente.persistencia];
  marcarEstado('estado-base', rotuloBase[0], rotuloBase[1]);

  if (store.somenteLeitura()) {
    toast('Painel em modo leitura: as carteiras são publicadas por push no repositório.', 'info', 7000);
  }

  if (!ambiente.brapiToken) marcarEstado('estado-cotacao', 'erro', 'sem token brapi');

  const quem = auth.usuario();
  if (quem?.email) {
    const rodape = document.querySelector('.lateral-rodape');
    const linha = document.createElement('button');
    linha.className = 'estado-fonte sair';
    linha.title = 'Sair';
    linha.innerHTML = `<span class="ponto ok"></span><span class="corta">${quem.email}</span>`;
    linha.addEventListener('click', async () => { await auth.sair(); location.reload(); });
    rodape.appendChild(linha);
  }

  if (!location.hash) {
    const guardada = store.pref('carteiraAtual');
    location.hash = guardada && store.carteira(guardada) ? `#/${guardada}/resumo` : '#/carteiras';
  }

  window.addEventListener('hashchange', () => desenhar());
  store.aoMudar(() => { /* redesenho é explícito nas telas */ });

  await desenhar();

  if (!ambiente.brapiToken) {
    toast('Sem token da brapi: as cotações não vão carregar. Ajustes explica como configurar.', 'alerta', 9000);
  }
}

iniciar().catch((erro) => {
  console.error(erro);
  document.getElementById('tela').innerHTML =
    `<div class="tela-conteudo"><div class="cartao"><div class="cartao-corpo">
      <h3 style="margin-bottom:8px">O Prisma não subiu</h3>
      <p class="mudo">${erro.message}</p></div></div></div>`;
});

export { estado };
