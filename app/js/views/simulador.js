// Simulador de carteiras.
//
// O resto do Prisma parte das transações que aconteceram. Aqui a carteira é uma
// intenção: pesos alvo. Serve para responder "e se eu mudar esse percentual, ou
// trocar um ativo" antes de mexer na carteira de verdade.
//
// O backtest roda no servidor (/api/simular) porque a base de preços tem 7,6 MB.

import * as store from '../store.js';
import { contextoDe } from '../main.js';
import * as auth from '../auth.js';
import { graficoTempo, barras, rosca } from '../charts.js';
import { anualizar, desvio, retornosMensais, drawdown } from '../metrics.js';
import { esc, icone, toast, confirmar, $, estadoVazio, abrirModal, fecharModal } from '../ui.js';
import { pct, moeda, numero, classeSinal, data as dataBR } from '../fmt.js';
import { abrirEtfs, compararComIndice, indicePadrao, pesoExecutavel } from '../simulador-benchmark.js';
import { corDoTema, visualNovo } from '../ativo/graficos.js';

const CORES = ['#5c6bf5', '#35d6a4', '#e3b341', '#c86bf5', '#ff6b7a', '#4ea8f5', '#a3e635', '#f2724b'];

/*
 * Visual novo (SPEC 4.4): a carteira simulada é a tinta; o primeiro benchmark
 * é o grafite tracejado; o CDI é o grafite pontilhado; o resto (outras
 * carteiras, fundos, ativos, demais benchmarks) pega azul, petróleo, ameixa e
 * oliva, nessa ordem, tracejados como no Clássico. A cor é literal porque o
 * gráfico a grava em atributo; a troca de tema redesenha a tela.
 * No Clássico devolve exatamente o que a tela sempre usou.
 */
function estilosDasSeries(series) {
  if (!visualNovo()) {
    return series.map((s, i) => ({ cor: CORES[i % CORES.length], tracejada: s.tipo !== 'carteira' }));
  }
  const extras = ['--serie-2', '--serie-3', '--serie-4', '--serie-5'];
  let proxima = 0;
  let benchmarkPrincipal = false;
  return series.map((s, i) => {
    if (i === 0) return { cor: corDoTema('--serie-1'), tracejada: false };
    if (s.tipo === 'cdi') return { cor: corDoTema('--serie-6'), tracejada: 'pontos' };
    if (s.tipo === 'benchmark' && !benchmarkPrincipal) {
      benchmarkPrincipal = true;
      return { cor: corDoTema('--serie-6'), tracejada: true };
    }
    const variavel = extras[proxima++ % extras.length];
    return { cor: corDoTema(variavel), tracejada: s.tipo !== 'carteira' };
  });
}

const COMPARAVEIS = [
  { id: 'BOVA11', nome: 'Ibovespa', nota: 'via BOVA11' },
  { id: 'DIVO11', nome: 'IDIV · dividendos', nota: 'via DIVO11' },
  { id: 'SMAL11', nome: 'Small caps', nota: 'via SMAL11' },
  { id: 'IVVB11', nome: 'S&P 500 em reais', nota: 'via IVVB11' },
  { id: 'CDI', nome: 'CDI', nota: 'Banco Central' },
];

const REBALANCEAMENTOS = [
  ['nunca', 'Nunca'],
  ['mensal', 'Mensal'],
  ['trimestral', 'Trimestral'],
  ['semestral', 'Semestral'],
  ['anual', 'Anual'],
];

const PERIODOS = [
  ['3m', '3M', 3],
  ['6m', '6M', 6],
  ['1a', '1A', 12],
  ['2a', '2A', 24],
  ['3a', '3A', 36],
  ['5a', '5A', 60],
  ['tudo', 'Tudo', null],
  ['livre', 'Escolher', null],
];

/**
 * Os três objetivos, com o que cada um custa.
 *
 * A nota não é enfeite. Medido nesta base, treinando em 2021-2023 e medindo em
 * 2024-2026, o máximo Sharpe subiu de 0,80 para 1,08 dentro da amostra e caiu
 * para 0,58 fora. A mínima variância fez o contrário. Quem lê "Sharpe 1,08" sem
 * essa ressalva entende promessa.
 */
const OBJETIVOS = [
  ['sharpe', 'Máximo Sharpe', 'Melhor retorno por unidade de risco. Usa retorno passado como estimativa do futuro, que é a parte frágil.'],
  ['variancia', 'Mínima variância', 'Só olha como os papéis se movem juntos, nunca o retorno passado. Foi o que melhor se sustentou fora da amostra.'],
  ['retorno', 'Máximo retorno', 'Concentra no que mais subiu no período. É o mais sensível ao passado dos três.'],
];

const CHAVE_LOCAL = 'prisma.simulador.carteiras';

/**
 * Carteira simulada é dado de time, igual às cadastradas: quem tem login vê as
 * mesmas. O navegador entra só como rede de segurança para o caso de a base
 * estar em modo leitura ou o servidor falhar.
 */
function lerLocal() {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_LOCAL) || '[]');
  } catch {
    return [];
  }
}

/**
 * União do que está no servidor com o que ficou no navegador, sem efeito
 * colateral. Preferir uma das duas pontas faria a carteira de um sumir da tela
 * quando outra pessoa salvasse a dela.
 */
function carteirasSalvas() {
  const porId = new Map(lerLocal().map((c) => [c.id, c]));
  for (const c of store.pref('simulador')?.carteiras || []) porId.set(c.id, c);
  return [...porId.values()];
}

/**
 * Sobe para o servidor o que só existia neste navegador. Roda uma vez ao abrir
 * a tela: quem salvou antes da base aceitar escrita não precisa salvar de novo
 * carteira por carteira.
 */
function sincronizarComServidor() {
  if (store.ondeGrava() !== 'servidor') return 0;

  const noServidor = store.pref('simulador')?.carteiras || [];
  const conhecidos = new Set(noServidor.map((c) => c.id));
  const soLocais = lerLocal().filter((c) => !conhecidos.has(c.id));
  if (!soLocais.length) return 0;

  store.pref('simulador', { carteiras: [...noServidor, ...soLocais] });
  store.salvar({ imediato: true });
  return soLocais.length;
}

function gravarCarteiras(carteiras) {
  // O navegador é cópia, não fonte: guarda para não perder se o servidor cair.
  try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(carteiras)); } catch { /* cheio */ }
  store.pref('simulador', { carteiras });
  store.salvar({ imediato: true });

  // Diz onde foi parar, em vez de prometer o que não aconteceu.
  const onde = store.ondeGrava();
  if (onde === 'servidor') return 'Carteira salva. Quem tiver login vê.';
  if (onde === 'sem-acesso') return 'Salva neste navegador. Faça login para compartilhar.';
  return 'Salva neste navegador. A base do Prisma está em modo leitura.';
}

/** Estado da tela. Vive aqui e não no store: é rascunho, não carteira. */
let rascunho = null;
let catalogo = [];
let fundos = [];
let limites = { primeiro: '', ultimo: '' };
// Carteira teórica do dia dos índices de referência, vinda com o catálogo.
let indices = {};

// A ordem é a do menu: o primeiro é o benchmark da Agressiva, e o padrão de quem não diz o nome.
const ORDEM_DOS_INDICES = ['IBOV', 'IDIV', 'SMLL', 'IBXX', 'BDRX'];

function estadoInicial() {
  const salvas = carteirasSalvas();
  const primeira = salvas[0];
  return {
    nome: primeira?.nome || 'Nova carteira',
    linhas: primeira?.ativos?.length
      ? primeira.ativos.map((a) => ({ ticker: a.ticker, peso: String(a.peso) }))
      : [{ ticker: '', peso: '' }],
    periodo: '5a',
    periodoLivre: { de: '', ate: '' },
    rebalanceamento: primeira?.rebalanceamento || 'mensal',
    comProventos: true,
    comparar: ['BOVA11', 'DIVO11', 'CDI'],
    editandoId: primeira?.id || null,
    resultado: null,
    carregando: false,
    erro: null,
    otimizacao: otimizacaoInicial(),
    benchmark: benchmarkInicial(),
  };
}

/*
 * `indice` nulo segue o nome da carteira ("Dividendos" compara com o IDIV); escolher no seletor
 * fixa. `setor` filtra a tabela de empresas pelo setor clicado.
 */
const benchmarkInicial = () => ({ indice: null, filtro: 'diferencas', setor: null });

const otimizacaoInicial = () => ({
  objetivo: 'sharpe',
  piso: '5',
  teto: '20',
  resultado: null,
  carregando: false,
  erro: null,
});

/** Rascunho em branco. Não mexe no que está salvo. */
function limpar() {
  rascunho.nome = 'Nova carteira';
  rascunho.linhas = [{ ticker: '', peso: '' }];
  rascunho.editandoId = null;
  rascunho.resultado = null;
  rascunho.erro = null;
  rascunho.otimizacao = otimizacaoInicial();
}

/**
 * Há trabalho que se perde ao limpar?
 *
 * Editando uma salva, só perde se o rascunho divergiu dela. Numa nova, perde
 * qualquer ativo preenchido. Sem essa distinção, ou o botão pergunta sempre (e
 * vira ruído) ou nunca (e apaga trabalho em silêncio).
 */
function temTrabalhoNaoSalvo() {
  const atuais = pesosValidos();
  if (!rascunho.editandoId) return atuais.length > 0;

  const salva = carteirasSalvas().find((c) => c.id === rascunho.editandoId);
  if (!salva) return atuais.length > 0;
  if (salva.nome !== rascunho.nome.trim()) return true;
  if (salva.ativos.length !== atuais.length) return true;

  return atuais.some((a, i) => salva.ativos[i]?.ticker !== a.ticker || Number(salva.ativos[i]?.peso) !== a.peso);
}

/**
 * Maior peso em cima. Linha incompleta fica no fim, na ordem em que estava.
 *
 * Chamado ao sair do campo de peso, nunca a cada tecla: reordenar durante a
 * digitação faria a linha escapar do dedo no meio do número.
 */
function ordenarPorPeso() {
  const peso = (l) => Number(String(l.peso).replace(',', '.'));
  const completa = (l) => Boolean(l.ticker.trim()) && Number.isFinite(peso(l)) && peso(l) > 0;

  rascunho.linhas = [...rascunho.linhas].sort((a, b) => {
    if (completa(a) !== completa(b)) return completa(a) ? -1 : 1;
    if (!completa(a)) return 0;
    return peso(b) - peso(a);
  });
}

const pesosValidos = () =>
  rascunho.linhas
    .map((l) => ({ ticker: l.ticker.trim().toUpperCase(), peso: Number(String(l.peso).replace(',', '.')) }))
    .filter((p) => p.ticker && Number.isFinite(p.peso) && p.peso > 0);

/**
 * Intervalo da simulação. Sempre os dois lados, porque o período livre também
 * recorta o fim, e não só o começo.
 */
function intervalo() {
  const { periodo, periodoLivre } = rascunho;

  if (periodo === 'livre') {
    // Data em branco vale como "até onde a base vai".
    return {
      de: periodoLivre.de || limites.primeiro,
      ate: periodoLivre.ate || limites.ultimo,
    };
  }

  const meses = PERIODOS.find(([id]) => id === periodo)?.[2];
  if (!meses) return { de: limites.primeiro, ate: limites.ultimo };

  const inicio = new Date(`${limites.ultimo}T12:00:00Z`);
  inicio.setUTCMonth(inicio.getUTCMonth() - meses);
  return { de: inicio.toISOString().slice(0, 10), ate: limites.ultimo };
}

async function otimizarPesos(desenharMontagem) {
  const o = rascunho.otimizacao;
  const pesos = pesosValidos();
  const desconhecidos = pesos.filter((p) => !catalogo.some((a) => a.ticker === p.ticker));

  // Na ordem de `pesosValidos`, que é a ordem que o servidor vai receber.
  const travados = new Map(
    rascunho.linhas
      .filter((l) => l.travado && l.ticker.trim())
      .map((l) => [l.ticker.trim().toUpperCase(), Number(String(l.peso).replace(',', '.'))]),
  );

  o.resultado = null;
  if (pesos.length < 2 || desconhecidos.length) {
    o.erro = desconhecidos.length
      ? `Sem histórico na base: ${desconhecidos.map((d) => d.ticker).join(', ')}.`
      : 'Otimizar peso precisa de pelo menos dois ativos com peso preenchido.';
    desenharMontagem();
    return;
  }

  o.carregando = true;
  o.erro = null;
  desenharMontagem();

  try {
    const resposta = await fetch('/api/otimizar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await auth.cabecalho()) },
      body: JSON.stringify({
        pesos,
        fixos: pesos.map((p) => (travados.has(p.ticker) ? travados.get(p.ticker) : null)),
        de: intervalo().de,
        ate: intervalo().ate,
        objetivo: o.objetivo,
        piso: Number(String(o.piso).replace(',', '.')) || 0,
        teto: Number(String(o.teto).replace(',', '.')) || 100,
        rebalanceamento: rascunho.rebalanceamento,
      }),
    });

    const corpo = await resposta.json();
    if (!resposta.ok) throw new Error(corpo.erro || `HTTP ${resposta.status}`);

    // O servidor devolve peso por posição; a tela precisa do nome ao lado.
    o.resultado = { ...corpo, tickers: pesos.map((p) => p.ticker) };
    o.erro = null;
  } catch (erro) {
    o.erro = erro.message;
  } finally {
    o.carregando = false;
    desenharMontagem();
  }
}

async function rodar(raiz, redesenhar) {
  const pesos = pesosValidos();
  const desconhecidos = pesos.filter((p) => !catalogo.some((a) => a.ticker === p.ticker));

  if (!pesos.length || desconhecidos.length) {
    rascunho.resultado = null;
    rascunho.erro = desconhecidos.length
      ? `Sem histórico na base: ${desconhecidos.map((d) => d.ticker).join(', ')}. ` +
        'A base cobre o que dá para negociar hoje: papel presente em 70% dos últimos ' +
        '250 pregões e com giro mediano acima de R$ 100 mil por dia.'
      : null;
    redesenhar();
    return;
  }

  rascunho.carregando = true;
  redesenhar();

  const salvas = carteirasSalvas();
  try {
    const resposta = await fetch('/api/simular', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await auth.cabecalho()) },
      body: JSON.stringify({
        nome: rascunho.nome,
        pesos,
        de: intervalo().de,
        ate: intervalo().ate,
        rebalanceamento: rascunho.rebalanceamento,
        comProventos: rascunho.comProventos,
        comparar: rascunho.comparar,
        // O servidor guarda CNPJ, não nome: sem isso a legenda viraria número.
        nomesDeFundos: Object.fromEntries(
          rascunho.comparar
            .filter((c) => c.startsWith('fundo:'))
            .map((c) => [c.slice(6), nomeDoFundo(c.slice(6))]),
        ),
        outrasCarteiras: salvas
          .filter((c) => c.id !== rascunho.editandoId && rascunho.comparar.includes(`carteira:${c.id}`))
          .map((c) => ({ nome: c.nome, pesos: c.ativos })),
      }),
    });

    const corpo = await resposta.json();
    if (!resposta.ok) throw new Error(corpo.erro || `HTTP ${resposta.status}`);

    // As carteiras cadastradas entram aqui, no cliente: elas vivem das
    // transações, que o servidor do simulador não conhece. O `contextoDe` é
    // cacheado por carteira, então marcar e desmarcar não refaz a conta.
    for (const chave of rascunho.comparar.filter((c) => c.startsWith('gtf:'))) {
      const id = chave.slice(4);
      try {
        const ctx = await contextoDe(id);
        const indice = serieDaCarteiraGtf(ctx?.pontos, corpo.datas);
        if (!indice || indice.every((v) => v == null)) continue;

        /*
         * A carteira cadastrada quase sempre é mais nova que a janela simulada:
         * as da GTF começam em 2025 e a simulação costuma abrir em 5 anos. Sem
         * carimbar a data, a legenda põe "+155%" ao lado de "+19%" como se
         * fossem o mesmo período, e a conclusão sai errada.
         */
        const estreia = ctx.pontos[0].dt;
        const maisNova = estreia > corpo.datas[0];
        const nome = store.carteira(id)?.nome || id;
        const mes = `${estreia.slice(5, 7)}/${estreia.slice(0, 4)}`;

        corpo.series.push({
          chave,
          nome: maisNova ? `${nome} (desde ${mes})` : nome,
          tipo: 'gtf',
          indice,
        });

        if (maisNova) {
          (corpo.avisos ||= []).push(
            `${nome} só tem histórico desde ${estreia}, contra ${corpo.datas[0]} da simulação. ` +
            'O retorno dela na legenda é do período dela, não da janela inteira.',
          );
        }
      } catch {
        // Carteira sem transação ou sem preço não derruba a simulação.
      }
    }

    rascunho.resultado = corpo;
    rascunho.erro = null;
  } catch (erro) {
    rascunho.resultado = null;
    rascunho.erro = erro.message;
  } finally {
    rascunho.carregando = false;
    redesenhar();
  }
}

/**
 * A API devolve a curva em base 100 (126,85 = +26,85%). O Prisma trabalha em
 * fração: `pct()` multiplica por 100 e `drawdown()` calcula `1 + acumulado`.
 * Entregar ponto percentual aqui multiplica tudo por cem na tela.
 */
/**
 * Índice base 100 vira fração para o gráfico.
 *
 * `null` tem que sobreviver como NaN: virando número, `null / 100 - 1` dá -1 e
 * o gráfico desenha uma linha em -100% no trecho em que a carteira ainda nem
 * existia. O `graficoTempo` pula valor não-finito.
 */
const paraFracao = (indice) => indice.map((v) => (v == null ? NaN : v / 100 - 1));

/**
 * Curva de uma carteira cadastrada no eixo de datas da simulação.
 *
 * A carteira cadastrada vem de transação, não de peso: o que ela tem é retorno
 * acumulado por dia. Rebaseia no primeiro dia da janela e deixa `null` antes de
 * a carteira existir, para a linha começar onde há dado em vez de fingir que
 * ficou parada.
 */
function serieDaCarteiraGtf(pontos, datas) {
  if (!pontos?.length) return null;
  const porData = new Map(pontos.map((p) => [p.dt, p.acumulado]));
  const estreia = pontos[0].dt;

  let ultimo = null;
  let base = null;
  return datas.map((dt) => {
    if (dt < estreia) return null;
    const v = porData.get(dt);
    if (v != null) ultimo = v;
    if (ultimo == null) return null;
    if (base == null) base = ultimo;
    return Number((((1 + ultimo) / (1 + base)) * 100).toFixed(3));
  });
}

/** Pontos no formato de `engine.serieDiaria`: retorno diário e acumulado, em fração. */
function paraPontos(datas, indice) {
  return datas.map((dt, i) => {
    const nivel = indice[i] / 100;
    const anterior = i ? indice[i - 1] / 100 : 1;
    return { dt, retorno: anterior > 0 ? nivel / anterior - 1 : 0, acumulado: nivel - 1 };
  });
}

/** Métricas de uma série em base 100, na convenção de fração do Prisma. */
function metricasDaSerie(datas, indice, cdiAoAno) {
  const pontos = paraPontos(datas, indice);
  const retorno = pontos[pontos.length - 1].acumulado;
  const diasCorridos = (Date.parse(datas[datas.length - 1]) - Date.parse(datas[0])) / 86400000;
  const aoAno = anualizar(retorno, diasCorridos);
  const volatilidade = desvio(pontos.slice(1).map((p) => p.retorno)) * Math.sqrt(252);

  return {
    retorno,
    aoAno,
    volatilidade,
    // Prêmio sobre o CDI por unidade de risco. Sem volatilidade não existe.
    sharpe: volatilidade > 0 && cdiAoAno !== null ? (aoAno - cdiAoAno) / volatilidade : null,
    drawdown: drawdown(pontos).maximo,
  };
}

/**
 * Carimbo do que não é papel de verdade.
 *
 * Só aparece quando o ativo está na carteira, para não virar rodapé permanente
 * que ninguém lê. Quem alocar em RENDAFIXA precisa saber que está vendo CDI e
 * não o ETF, senão leva o número para uma reunião como se fosse LFTS11.
 */
function notaDeSinteticos(pesos) {
  const naCarteira = (a) => pesos.some((p) => p.ticker === a.ticker);
  const sinteticos = catalogo.filter((a) => a.sintetico && naCarteira(a));
  const herdeiros = catalogo.filter((a) => a.herdouDe?.length && naCarteira(a));
  if (!sinteticos.length && !herdeiros.length) return '';

  const linhas = [
    ...sinteticos.map((a) => `<b>${esc(a.ticker)}</b>: ${esc(a.sintetico)}
      Não desconta a taxa do ETF, que é de cerca de 0,20% ao ano.`),
    ...herdeiros.map((a) => `<b>${esc(a.ticker)}</b>: histórico anterior à troca de nome vem de
      ${esc(a.herdouDe.join(', '))}. É a mesma empresa, com ticker antigo.`),
  ];

  return `<p class="rotulo" style="margin:10px 0 0">${linhas.join('<br>')}</p>`;
}

/** O que dizer ao lado do título: o estado que importa, numa linha só. */
function rotuloDoRascunho() {
  if (temTrabalhoNaoSalvo()) return rascunho.editandoId ? 'alterações não salvas' : 'não salva';
  return rascunho.editandoId ? 'salva' : 'vazia';
}

function painelMontagem() {
  const pesos = pesosValidos();
  const soma = pesos.reduce((t, p) => t + p.peso, 0);
  const salvas = carteirasSalvas();

  return `
  <div class="cartao">
    <div class="cartao-cabeca">
      <span style="display:flex;align-items:center;gap:10px;min-width:0">
        <h3>Carteira</h3>
        <span class="rotulo">${rotuloDoRascunho()}</span>
      </span>
      <span style="display:flex;align-items:center;gap:8px">
        <button class="btn btn-fantasma btn-p" data-nova title="Começar uma carteira em branco">${icone('mais')} Nova</button>
        <button class="btn btn-primario btn-p" data-salvar${temTrabalhoNaoSalvo() ? '' : ' disabled'}>
          ${rascunho.editandoId ? 'Salvar alterações' : 'Salvar carteira'}
        </button>
      </span>
    </div>
    <div class="cartao-corpo">
      <input class="entrada" id="sim-nome" value="${esc(rascunho.nome)}" placeholder="Nome da carteira" style="margin-bottom:10px">

      <datalist id="sim-catalogo">${catalogo
        .map((a) => `<option value="${a.ticker}">${a.sintetico ? 'Renda fixa pós-fixada' : ''}</option>`)
        .join('')}</datalist>

      <div id="sim-linhas" class="sim-linhas">
        ${rascunho.linhas.map((l, i) => {
          const invalido = l.ticker.trim() && !catalogo.some((a) => a.ticker === l.ticker.trim().toUpperCase());
          return `<div class="sim-linha${l.travado ? ' travada' : ''}" data-i="${i}">
            <input class="entrada${invalido ? ' campo-erro' : ''}" list="sim-catalogo" data-campo="ticker"
                   value="${esc(l.ticker)}" placeholder="Ativo" style="text-transform:uppercase">
            <input class="entrada num" data-campo="peso" value="${esc(l.peso)}" placeholder="0" inputmode="decimal" style="text-align:right">
            <button class="btn btn-fantasma btn-icone sim-trava" data-travar
                    title="${l.travado ? 'Peso travado: a otimização não mexe nele' : 'Travar este peso na otimização'}"
                    aria-pressed="${l.travado ? 'true' : 'false'}">${icone(l.travado ? 'cadeado' : 'cadeado-aberto')}</button>
            <button class="btn btn-fantasma btn-icone" data-remover title="Remover">${icone('lixo')}</button>
          </div>`;
        }).join('')}
      </div>

      <div class="sim-acoes">
        <button class="btn btn-fantasma" data-add>${icone('mais')} Ativo</button>
        <button class="btn btn-fantasma" data-igual>Peso igual</button>
        <button class="btn btn-fantasma" data-normalizar>Normalizar</button>
        <span class="sim-soma ${Math.abs(soma - 100) < 0.05 ? 'alta' : 'aviso'}">${numero(soma, 1)}%</span>
      </div>

      <div class="sim-nota-sintetico">${notaDeSinteticos(pesos)}</div>
    </div>
  </div>

  <div class="cartao" id="sim-cartao-setores">
    <div class="cartao-cabeca"><h3>Composição setorial</h3><span class="rotulo">classificação da B3</span></div>
    <div class="cartao-corpo sem-respiro">
      <div id="g-sim-setores"></div>
      <div class="legenda" id="sim-legenda-setores" style="padding:0 16px 16px"></div>
    </div>
  </div>

  <div class="cartao">
    <div class="cartao-cabeca"><h3>Simulação</h3></div>
    <div class="cartao-corpo">
      <div class="rotulo" style="margin-bottom:6px">Período</div>
      <div class="segmento" style="margin-bottom:12px">
        ${PERIODOS.map(([v, r]) => `<button class="${rascunho.periodo === v ? 'ativo' : ''}" data-periodo="${v}">${r}</button>`).join('')}
      </div>

      ${rascunho.periodo === 'livre' ? `
      <div class="sim-datas">
        <label class="campo">
          <span class="rotulo">De</span>
          <input class="entrada" type="date" id="sim-de" value="${esc(rascunho.periodoLivre.de || limites.primeiro)}"
                 min="${limites.primeiro}" max="${limites.ultimo}">
        </label>
        <label class="campo">
          <span class="rotulo">Até</span>
          <input class="entrada" type="date" id="sim-ate" value="${esc(rascunho.periodoLivre.ate || limites.ultimo)}"
                 min="${limites.primeiro}" max="${limites.ultimo}">
        </label>
      </div>` : ''}

      <div class="rotulo" style="margin-bottom:6px">Rebalanceamento</div>
      <select class="entrada" id="sim-reb" style="margin-bottom:12px">
        ${REBALANCEAMENTOS.map(([v, r]) => `<option value="${v}"${rascunho.rebalanceamento === v ? ' selected' : ''}>${r}</option>`).join('')}
      </select>

      <label class="sim-check">
        <input type="checkbox" id="sim-prov"${rascunho.comProventos ? ' checked' : ''}>
        <span><strong>Reinvestir proventos</strong><br>
        <span class="rotulo">Dividendo e JCP voltam ao próprio papel na data com. Desligado, o retorno mede só o preço, mas o provento continua contabilizado no yield abaixo.</span></span>
      </label>
    </div>
  </div>

  ${painelOtimizador()}

  <div class="cartao">
    <div class="cartao-cabeca"><h3>Comparar com</h3></div>
    <div class="cartao-corpo">
      ${COMPARAVEIS.map((c) => `
        <label class="sim-check">
          <input type="checkbox" data-comparar="${c.id}"${rascunho.comparar.includes(c.id) ? ' checked' : ''}>
          <span>${esc(c.nome)} <span class="rotulo">${esc(c.nota)}</span></span>
        </label>`).join('')}

      ${painelCarteirasGtf()}

      ${painelFundos()}

      ${salvas.length ? `<div class="rotulo" style="margin:12px 0 6px">Carteiras salvas</div>
      ${salvas.map((c) => `
        <label class="sim-check">
          <input type="checkbox" data-comparar="carteira:${c.id}"${rascunho.comparar.includes(`carteira:${c.id}`) ? ' checked' : ''}>
          <span>${esc(c.nome)} <span class="rotulo">${c.ativos.length} ativos</span></span>
          <button class="btn btn-fantasma btn-icone" data-carregar="${c.id}" title="Carregar">${icone('editar')}</button>
          <button class="btn btn-fantasma btn-icone" data-excluir="${c.id}" title="Excluir">${icone('lixo')}</button>
        </label>`).join('')}` : ''}

    </div>
  </div>`;
}

/**
 * Nome do fundo sem a papelada.
 *
 * A razão social da CVM é toda igual: "ALASKA POLAND FUNDO DE INVESTIMENTO
 * FINANCEIRO EM AÇÕES RESPONSABILIDADE LIMITADA". Numa legenda ao lado de
 * BOVA11 isso estoura a linha e o que distingue um fundo do outro são as duas
 * primeiras palavras. O que sobra vira Maiúscula Inicial, porque caixa alta em
 * nome comprido cansa de ler.
 */
const RUIDO = [
  // A ordem importa: o miolo comprido sai antes das siglas soltas.
  /\b(DE\s+)?RESP(ONSABILIDADE)?\.?\s+LIMITADA\b/gi,
  /\bFUNDOS?\s+DE\s+INVESTIMENTOS?(\s+FINANCEIRO)?(\s+EM\s+COTAS(\s+DE)?)?/gi,
  /\bFIF\b|\bCIC\b|\bFIC\b|\bFIA\b/gi,
  // Parte do cadastro vem sem cedilha e sem til: "EM ACOES MISTYQUE".
  /\b(EM|DE|DA)\s+A[ÇC][ÕO]ES\b/gi,
  /\bA[ÇC][ÕO]ES\b/gi,
  /\bFINANCEIRO\b/gi,
];

function nomeCurto(nome) {
  let limpo = String(nome || '');
  for (const padrao of RUIDO) limpo = limpo.replace(padrao, ' ');

  limpo = limpo
    .replace(/[-–—]\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    // Conectivo órfão nas pontas, resto do que foi removido no meio.
    .replace(/^(DE|DA|DO|EM|E)\s+/i, '')
    .replace(/\s+(DE|DA|DO|EM|E)$/i, '')
    .trim();

  // Nome que era só papelada volta inteiro: melhor comprido que vazio.
  if (limpo.length < 3) limpo = String(nome || '');

  return limpo
    .toLowerCase()
    .replace(/(^|[\s(])([a-zà-ú])/g, (_, antes, letra) => antes + letra.toUpperCase());
}

/**
 * Rótulo curto e único por fundo.
 *
 * Tirar a papelada aproxima nomes: gestora com três fundos parecidos pode cair
 * no mesmo rótulo, e aí a busca não saberia qual foi escolhido. Quem repete
 * ganha o começo do CNPJ como desempate.
 */
function rotular(lista) {
  const quantos = new Map();
  for (const f of lista) {
    const curto = nomeCurto(f.nome);
    quantos.set(curto, (quantos.get(curto) || 0) + 1);
  }

  return lista.map((f) => {
    const curto = nomeCurto(f.nome);
    return { ...f, rotulo: quantos.get(curto) > 1 ? `${curto} (${f.cnpj.slice(0, 8)})` : curto };
  });
}

const nomeDoFundo = (cnpj) => fundos.find((x) => x.cnpj === cnpj)?.rotulo || cnpj;

/**
 * Carteiras cadastradas do painel, como referência de comparação.
 *
 * Elas não são simuláveis por peso: vêm de transação, com aporte e resgate no
 * meio. O que entra no gráfico é o retorno time-weighted delas, que é
 * justamente o número comparável com uma carteira de pesos fixos.
 */
function painelCarteirasGtf() {
  const cadastradas = store.carteiras();
  if (!cadastradas.length) return '';

  return `
    <div class="rotulo" style="margin:14px 0 6px">Carteiras da GTF</div>
    ${cadastradas.map((c) => `
      <label class="sim-check">
        <input type="checkbox" data-comparar="gtf:${c.id}"${rascunho.comparar.includes(`gtf:${c.id}`) ? ' checked' : ''}>
        <span>${esc(c.nome)} <span class="rotulo">retorno real, das transações</span></span>
      </label>`).join('')}`;
}

/**
 * Fundos escolhidos, mais um campo de busca.
 *
 * São quatrocentos fundos: lista de caixas de marcar viraria uma parede. O
 * datalist deixa o navegador filtrar enquanto se digita, e só o que já foi
 * escolhido ocupa espaço na tela.
 */
function painelFundos() {
  if (!fundos.length) return '';
  const escolhidos = rascunho.comparar.filter((c) => c.startsWith('fundo:'));

  return `
    <div class="rotulo" style="margin:14px 0 6px">Fundos de ações</div>

    ${escolhidos.map((chave) => {
      const cnpj = chave.slice(6);
      const f = fundos.find((x) => x.cnpj === cnpj);
      return `<label class="sim-check">
        <input type="checkbox" data-comparar="${chave}" checked>
        <span>${esc(nomeDoFundo(cnpj))}
          <span class="rotulo">${f?.patrimonio ? `R$ ${numero(f.patrimonio / 1e6, 0)} mi` : ''}${f?.desde ? ` · desde ${f.desde}` : ''}</span>
        </span>
      </label>`;
    }).join('')}

    <datalist id="sim-fundos">
      ${fundos.map((f) => `<option value="${esc(f.rotulo)}"></option>`).join('')}
    </datalist>
    <input class="entrada" id="sim-busca-fundo" list="sim-fundos"
           placeholder="Buscar fundo por nome" style="margin-top:6px">
    <p class="rotulo" style="margin:6px 0 0">
      ${fundos.length} fundos de ações da CVM com patrimônio acima de R$ 300 milhões.
      A cota já é líquida de taxa de administração e performance.
    </p>`;
}

function painelOtimizador() {
  const o = rascunho.otimizacao;
  const nota = OBJETIVOS.find(([v]) => v === o.objetivo)?.[2] || '';

  return `
  <div class="cartao">
    <div class="cartao-cabeca"><h3>Otimizar pesos</h3></div>
    <div class="cartao-corpo">
      <div class="rotulo" style="margin-bottom:6px">Objetivo</div>
      <select class="entrada" id="oti-objetivo" style="margin-bottom:6px">
        ${OBJETIVOS.map(([v, r]) => `<option value="${v}"${o.objetivo === v ? ' selected' : ''}>${r}</option>`).join('')}
      </select>
      <p class="rotulo" style="margin:0 0 12px">${esc(nota)}</p>

      <div class="oti-limites">
        <label class="campo">
          <span class="rotulo">Mínimo por ativo</span>
          <input class="entrada num" id="oti-piso" value="${esc(o.piso)}" inputmode="decimal">
        </label>
        <label class="campo">
          <span class="rotulo">Máximo por ativo</span>
          <input class="entrada num" id="oti-teto" value="${esc(o.teto)}" inputmode="decimal">
        </label>
      </div>

      <button class="btn btn-primario" data-otimizar style="width:100%;margin-top:12px"${o.carregando ? ' disabled' : ''}>
        ${o.carregando ? 'Otimizando...' : 'Otimizar'}
      </button>

      ${o.erro ? `<p class="alerta" style="margin-top:12px">${esc(o.erro)}</p>` : ''}
      ${o.resultado ? resultadoDaOtimizacao(o.resultado) : ''}
    </div>
  </div>`;
}

function resultadoDaOtimizacao(r) {
  const sh = (v) => (v == null ? '—' : numero(v, 2));
  const pc = (v) => (v == null ? '—' : `${numero(v * 100, 1)}%`);

  return `
    <div class="oti-saida">
      ${(r.avisos || []).map((a) => `<p class="alerta" style="margin:14px 0 0">${esc(a)}</p>`).join('')}
      <div class="rotulo" style="margin:14px 0 6px">Pesos propostos</div>
      <div class="oti-pesos">
        ${r.pesos.map((p, i) => {
          const travado = r.fixos?.[i] != null;
          return `<span${travado ? ' class="travado" title="Peso travado: a otimização não mexeu"' : ''}>
            <b>${esc(r.tickers[i])}</b> ${numero(p, 1)}%${travado ? ` ${icone('cadeado')}` : ''}</span>`;
        }).join('')}
      </div>

      <table class="tabela oti-tabela">
        <thead><tr><th></th><th class="num">Sharpe</th><th class="num">Retorno</th><th class="num">Volatilidade</th></tr></thead>
        <tbody>
          <tr><td>Pesos atuais</td><td class="num">${sh(r.atual.sharpe)}</td><td class="num">${pc(r.atual.retorno)}</td><td class="num">${pc(r.atual.volatilidade)}</td></tr>
          <tr><td><b>Otimizada</b></td><td class="num"><b>${sh(r.resultado.sharpe)}</b></td><td class="num">${pc(r.resultado.retorno)}</td><td class="num">${pc(r.resultado.volatilidade)}</td></tr>
        </tbody>
      </table>

      <div class="rotulo" style="margin:16px 0 6px">Teste fora da amostra</div>
      <p class="rotulo" style="margin:0 0 8px">
        Cada linha foi otimizada só com os dados até ${esc(r.validacao.corte)} e medida depois disso,
        sem nunca ver o resultado. É a única coluna aqui que diz algo sobre desempenho futuro.
      </p>
      <table class="tabela oti-tabela">
        <thead><tr><th></th><th class="num">Dentro</th><th class="num">Fora</th><th class="num">Ret. fora</th></tr></thead>
        <tbody>
          ${r.validacao.linhas.map((l) => `<tr>
            <td>${esc(l.nome)}</td>
            <td class="num rotulo">${sh(l.dentro.sharpe)}</td>
            <td class="num">${sh(l.fora.sharpe)}</td>
            <td class="num">${pc(l.fora.retorno)}</td>
          </tr>`).join('')}
        </tbody>
      </table>

      <button class="btn btn-primario" data-aplicar style="width:100%;margin-top:14px">Aplicar pesos propostos</button>
    </div>`;
}

/* ------------------------------------------------------------------ contra o benchmark */

const indiceEscolhido = () => {
  const pedido = rascunho.benchmark.indice || indicePadrao(rascunho.nome);
  return indices[pedido] ? pedido : ORDEM_DOS_INDICES.find((c) => indices[c]) || null;
};

/**
 * Setor de um papel da carteira que o índice não traz: catálogo da base e a renda fixa sintética.
 * Terminação 11 sem setor da B3 é ETF ou fundo imobiliário (unit tem setor, porque o emissor é
 * companhia): ficam num balde próprio em vez de engordar o "não classificado".
 */
function setorDoCatalogo(ticker) {
  const ficha = catalogo.find((a) => a.ticker === ticker);
  if (ficha?.setor) return ficha.setor;
  if (ficha?.sintetico) return 'Renda fixa';
  return /11$/.test(ticker) ? 'ETFs e fundos' : null;
}

const pp = (v) => (Math.abs(v) < 0.05 ? '0,0' : `${v > 0 ? '+' : ''}${numero(v, 1)}`);
const peso1 = (v) => (v > 0 ? `${numero(v, 1)}%` : '–');

/**
 * Barra divergente: acima do índice cresce para a direita, abaixo para a esquerda, a partir do
 * mesmo eixo. O comprimento é relativo à maior diferença da tabela, para o olho comparar linhas.
 */
function barraDeDiferenca(dif, escala) {
  const largura = escala > 0 ? Math.min(100, (Math.abs(dif) / escala) * 100) : 0;
  const lado = dif > 0.05 ? 'acima' : dif < -0.05 ? 'abaixo' : 'neutro';
  return `<div class="sb-dif ${lado}">
    <span class="sb-barra"><span class="sb-meia esq">${lado === 'abaixo' ? `<i style="width:${largura}%"></i>` : ''}</span><span class="sb-meia dir">${lado === 'acima' ? `<i style="width:${largura}%"></i>` : ''}</span></span>
    <b>${pp(dif)}</b>
  </div>`;
}

/** Do que o peso de cada lado é feito, só quando há o que dizer (mais de um papel ou papéis diferentes). */
function papeisDoGrupo(g) {
  const c = g.papeisCarteira.map((x) => x.ticker);
  const i = g.papeisIndice.map((x) => x.ticker);
  const iguais = c.length === i.length && c.every((t) => i.includes(t));
  if (iguais && c.length <= 1) return `<span class="mono">${esc(c[0] || i[0] || g.chave)}</span>`;
  if (!c.length) return g.papeisIndice.map((x) => `<span class="mono">${esc(x.ticker)}</span> ${numero(x.peso, 1)}`).join(' · ');
  const lado = (lista) => lista.map((x) => `<span class="mono">${esc(x.ticker)}</span> ${numero(x.peso, 1)}`).join(' + ');
  return `carteira ${lado(g.papeisCarteira)}${i.length ? ` · índice ${lado(g.papeisIndice)}` : ''}`;
}

const FILTROS_DE_EMPRESA = [
  ['diferencas', 'Maiores diferenças'],
  ['todas', 'Todas'],
];

function linhasDeEmpresa(comparacao) {
  const { filtro, setor } = rascunho.benchmark;
  let grupos = comparacao.grupos;
  if (setor) return grupos.filter((g) => g.setor === setor);
  if (filtro === 'carteira') return grupos.filter((g) => g.carteira > 0);
  if (filtro === 'fora') return grupos.filter((g) => g.carteira === 0).sort((a, b) => b.indice - a.indice);
  if (filtro === 'todas') return grupos;
  // As cinco maiores de cada lado: é o retrato da aposta, e cabe na tela sem rolar.
  const acima = grupos.filter((g) => g.diferenca > 0.05).slice(0, 5);
  const abaixo = grupos.filter((g) => g.diferenca < -0.05).slice(-5);
  return [...acima, ...(acima.length && abaixo.length ? [null] : []), ...abaixo];
}

function painelBenchmark() {
  const codigo = indiceEscolhido();
  if (!codigo) {
    return `<div class="cartao"><div class="cartao-cabeca"><h3>Contra o benchmark</h3></div>
      <div class="cartao-corpo"><p class="rotulo">Sem a carteira teórica dos índices na base. Rode npm run indices:simulador.</p></div></div>`;
  }
  const indice = indices[codigo];
  const pesos = pesosValidos();
  const { carteira: aberta, abertos } = abrirEtfs(pesos, indices);
  const cmp = compararComIndice({ carteira: aberta, indice, setorDe: setorDoCatalogo });
  const vazia = !pesos.length;
  const b = rascunho.benchmark;

  const kpi = (rotulo, valor, nota) => `<div class="kpi"><span class="kpi-rotulo">${rotulo}</span>
    <span class="kpi-valor">${valor}</span><span class="kpi-nota">${esc(nota)}</span></div>`;
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  const escalaSetor = Math.max(...cmp.setores.map((x) => Math.abs(x.diferenca)), 0.1);
  // Setor que a carteira tem, ou com peso relevante no índice, ou com diferença relevante; o resto vira uma linha só.
  const relevante = (x) => x.carteira > 0.05 || x.indice >= 3 || Math.abs(x.diferenca) >= 2 || b.setor === x.setor;
  const setoresVisiveis = cmp.setores.filter(relevante);
  const resto = cmp.setores.filter((x) => !relevante(x));
  const outros = resto.length > 1 ? { n: resto.length, carteira: resto.reduce((a, x) => a + x.carteira, 0), indice: resto.reduce((a, x) => a + x.indice, 0) } : null;
  if (resto.length === 1) setoresVisiveis.push(resto[0]);
  const linhas = linhasDeEmpresa(cmp);
  const escalaEmpresa = Math.max(...linhas.filter(Boolean).map((g) => Math.abs(g.diferenca)), 0.1);
  const semSetor = cmp.setores.find((x) => x.setor === 'Não classificado');
  const agrupados = cmp.grupos.filter((g) => cmp.agrupados.includes(g.chave) && (g.carteira > 0 || g.indice > 0));

  return `<div class="cartao sb" id="sim-cartao-benchmark">
    <div class="cartao-cabeca">
      <span style="display:flex;align-items:baseline;gap:10px;min-width:0;flex-wrap:wrap">
        <h3>Contra o benchmark</h3>
      </span>
      <select class="entrada sb-indice" id="sb-indice" aria-label="Índice de referência">
        ${ORDEM_DOS_INDICES.filter((c) => indices[c]).map((c) => `<option value="${c}"${c === codigo ? ' selected' : ''}>${esc(indices[c].nome)}</option>`).join('')}
      </select>
    </div>
    <div class="cartao-corpo">
      ${vazia ? `<p class="sb-nota" style="margin:0 0 12px">${esc(indice.nome)}: ${indice.papeis.length} papéis em ${cmp.grupos.length} empresas.
        Monte a carteira ao lado para ver onde ela fica acima e abaixo do índice.</p>` : `
      <p class="sb-resumo"><b>${numero(cmp.activeShare, 0)}%</b> da carteira difere do ${esc(indice.nome)}
        <span>· ${numero(cmp.foraDoIndice, 0)}% em empresas fora do índice</span></p>`}

      <div class="sb-bloco">
        <div class="sb-titulo"><h4>Por setor</h4><span class="rotulo">clique para ver as empresas</span></div>
        <table class="tabela sb-tabela sem-cartoes">
          <thead><tr><th>Setor</th><th class="num">Carteira</th><th class="num">Índice</th><th class="sb-col-dif">Diferença (pp)</th></tr></thead>
          <tbody>${setoresVisiveis.map((x) => `<tr data-sb-setor="${esc(x.setor)}" class="${b.setor === x.setor ? 'sel' : ''}" title="Ver as empresas de ${esc(x.setor)}">
            <td>${esc(x.setor)}</td>
            <td class="num">${peso1(x.carteira)}</td>
            <td class="num rotulo">${peso1(x.indice)}</td>
            <td>${vazia ? '' : barraDeDiferenca(x.diferenca, escalaSetor)}</td>
          </tr>`).join('')}${outros ? `<tr class="sb-outros"><td>Outros ${outros.n} setores</td><td class="num">${peso1(outros.carteira)}</td><td class="num rotulo">${peso1(outros.indice)}</td><td>${vazia ? '' : barraDeDiferenca(outros.carteira - outros.indice, escalaSetor)}</td></tr>` : ''}</tbody>
        </table>
      </div>

      <div class="sb-bloco">
        <div class="sb-titulo">
          <h4>Por empresa</h4>
          ${b.setor ? `<button class="btn btn-fantasma btn-p" data-sb-limpar title="Voltar a todas as empresas">${esc(b.setor)} ${icone('fechar')}</button>`
            : `<div class="segmento sb-filtro">${FILTROS_DE_EMPRESA.map(([v, r]) => `<button class="${b.filtro === v ? 'ativo' : ''}" data-sb-filtro="${v}">${r}</button>`).join('')}</div>`}
        </div>
        <table class="tabela sb-tabela sb-empresas sem-cartoes">
          <thead><tr><th>Empresa</th><th class="num">Carteira</th><th class="num">Índice</th><th class="sb-col-dif">Diferença (pp)</th><th></th></tr></thead>
          <tbody>${linhas.length ? linhas.map((g) => (g === null ? '<tr class="sb-corte"><td colspan="5"></td></tr>' : `<tr>
            <td title="${esc(papeisDoGrupo(g).replace(/<[^>]+>/g, ''))}"><b>${esc(g.nome)}</b>${g.papeisCarteira.length + g.papeisIndice.length > 2 || cmp.agrupados.includes(g.chave) ? ' <span class="sb-grupo">grupo</span>' : ''}</td>
            <td class="num">${peso1(g.carteira)}</td>
            <td class="num rotulo">${peso1(g.indice)}</td>
            <td>${vazia ? '' : barraDeDiferenca(g.diferenca, escalaEmpresa)}</td>
            <td class="sb-acao">${g.carteira === 0 && g.papeisIndice[0] ? botaoAdicionar(g) : ''}</td>
          </tr>`)).join('') : '<tr><td colspan="5" class="rotulo">Nada neste recorte.</td></tr>'}</tbody>
        </table>
      </div>

      <details class="sb-nota"><summary>Como a comparação é feita</summary><p>
        Carteira teórica da B3 de ${dataBR(indice.data)}. Classes da mesma empresa (ON, PN, unit) e holdings de mesma exposição (Itaúsa no Itaú, Metalúrgica
        Gerdau na Gerdau, Bradespar na Vale) contam como uma empresa só.${agrupados.length ? ` Agrupadas aqui:
        ${agrupados.map((g) => `${esc(g.nome)} (${[...new Set([...g.papeisIndice, ...g.papeisCarteira].map((x) => x.ticker))].join(', ')})`).join('; ')}.` : ''}
        ${abertos.length ? ` ${abertos.map((a) => `${esc(a.ticker)} (${numero(a.peso, 1)}%) foi aberto pela carteira teórica do ${esc(indices[a.indice]?.nome || a.indice)}`).join('; ')}: ETF de índice é o próprio índice, não uma aposta.` : ''}
        ${!vazia && Math.abs(cmp.somaCarteira - 100) >= 0.05 ? ` A carteira soma ${numero(cmp.somaCarteira, 1)}% e foi reescalada para 100% na comparação.` : ''}
        ${semSetor && semSetor.indice > 0.05 ? ` ${numero(semSetor.indice, 1)}% do índice está em papéis sem setor da B3 (BDR sem ficha), mostrados como não classificado.` : ''}
        ${codigo === 'BDRX' ? ' A carteira de BDRs da casa compara com o S&P 500, cuja composição a B3 não publica; o BDRX é o índice de BDRs da própria B3.' : ''}
        A carteira teórica é a do dia: comparar com uma data passada exigiria a carteira daquele dia.
      </p></details>
    </div>
  </div>`;
}

/** "+" ao lado da empresa que o índice tem e a carteira não: entra com o peso do índice. */
function botaoAdicionar(g) {
  const papel = g.papeisIndice[0].ticker;
  const naBase = catalogo.some((a) => a.ticker === papel);
  const peso = pesoExecutavel(g.indice);
  return `<button class="btn btn-fantasma btn-icone" data-sb-adicionar="${esc(papel)}" data-sb-peso="${peso}"${naBase ? '' : ' disabled'}
    title="${naBase ? `Adicionar ${esc(papel)} à carteira com ${numero(peso, 1)}% (o peso do índice)` : `${esc(papel)} não tem histórico na base do simulador`}">${icone('mais')}</button>`;
}

function painelResultado() {
  if (rascunho.erro) {
    return `<div class="cartao"><div class="cartao-corpo"><p class="alerta">${esc(rascunho.erro)}</p></div></div>`;
  }
  if (!rascunho.resultado) {
    return `<div class="cartao"><div class="cartao-corpo">${estadoVazio({
      titulo: rascunho.carregando ? 'Simulando…' : 'Monte uma carteira',
      texto: 'Escreva um ativo e um peso. O resultado recalcula sozinho a cada mudança.',
    })}</div></div>`;
  }

  const { series, periodo, contribuicoes, proventos, avisos } = rascunho.resultado;
  const principal = series[0];
  const estilos = estilosDasSeries(series);
  const pontos = paraPontos(rascunho.resultado.datas, principal.indice);
  const dd = drawdown(pontos);

  const retorno = pontos[pontos.length - 1].acumulado;
  const diasCorridos = (Date.parse(periodo.ate) - Date.parse(periodo.de)) / 86400000;
  const aoAno = anualizar(retorno, diasCorridos);
  // 252 pregões por ano é a convenção do metrics.js.
  const volatilidade = desvio(pontos.slice(1).map((p) => p.retorno)) * Math.sqrt(252);

  const curvaCdi = rascunho.resultado.cdi;
  const retornoCdi = curvaCdi ? curvaCdi[curvaCdi.length - 1] / 100 - 1 : null;
  const cdiAoAno = retornoCdi !== null ? anualizar(retornoCdi, diasCorridos) : null;
  const sharpe = volatilidade > 0 && cdiAoAno !== null ? (aoAno - cdiAoAno) / volatilidade : null;

  const indicador = (rotulo, valor, classe = '', nota = '') => `
    <div class="kpi">
      <span class="kpi-rotulo">${rotulo}</span>
      <span class="kpi-valor ${classe}">${valor}</span>
      ${nota ? `<span class="kpi-nota">${esc(nota)}</span>` : ''}
    </div>`;

  return `
  <div class="faixa-kpi">
    ${indicador('Retorno no período', pct(retorno), classeSinal(retorno), `${periodo.de} a ${periodo.ate}`)}
    ${indicador('Ao ano', pct(aoAno), classeSinal(aoAno), 'composto')}
    ${retornoCdi !== null ? indicador('vs CDI', pct(retorno - retornoCdi), classeSinal(retorno - retornoCdi), `CDI: ${pct(retornoCdi)}`) : ''}
    ${indicador('Volatilidade', pct(volatilidade, 1, false), '', 'anualizada')}
    ${indicador('Maior queda', pct(dd.maximo ?? 0), 'baixa', dd.fundo || '')}
    ${indicador('Sharpe', sharpe === null ? '–' : numero(sharpe, 2), classeSinal(sharpe ?? 0), 'prêmio sobre o CDI por risco')}
  </div>

  <div class="cartao">
    <div class="cartao-cabeca">
      <h3>Evolução comparada</h3>
      <span class="rotulo">todos partem do mesmo ponto${rascunho.carregando ? ' · recalculando…' : ''}</span>
    </div>
    <div class="cartao-corpo">
      <!-- O mesmo período do painel, ao lado do gráfico: é olhando a curva que
           dá vontade de encurtar a janela, não montando a carteira. -->
      <div class="segmento sim-periodo-grafico">
        ${PERIODOS.map(([v, r]) => `<button class="${rascunho.periodo === v ? 'ativo' : ''}" data-periodo="${v}">${r}</button>`).join('')}
      </div>
      ${rascunho.periodo === 'livre' ? `<div class="sim-datas sim-datas-grafico">
        <label class="campo"><span class="rotulo">De</span>
          <input class="entrada" type="date" data-data="de" value="${esc(rascunho.periodoLivre.de || limites.primeiro)}"
                 min="${limites.primeiro}" max="${limites.ultimo}"></label>
        <label class="campo"><span class="rotulo">Até</span>
          <input class="entrada" type="date" data-data="ate" value="${esc(rascunho.periodoLivre.ate || limites.ultimo)}"
                 min="${limites.primeiro}" max="${limites.ultimo}"></label>
      </div>` : ''}
      <div id="g-simulador"></div>
      <div class="legenda" id="sim-legenda"></div>
    </div>
  </div>

  <div class="cartao">
    <div class="cartao-cabeca">
      <h3>Lado a lado</h3>
      <span class="rotulo">Sharpe usa o CDI como taxa livre de risco</span>
    </div>
    <div class="cartao-corpo">
      <table class="tabela">
        <thead><tr><th>Série</th><th class="num">Retorno</th><th class="num">Ao ano</th><th class="num">Volatilidade</th><th class="num">Maior queda</th><th class="num">Sharpe</th></tr></thead>
        <tbody>
          ${series.map((s, i) => {
            const m = metricasDaSerie(rascunho.resultado.datas, s.indice, cdiAoAno);
            return `<tr>
              <td><span class="legenda-marca" style="background:${estilos[i].cor};display:inline-block;margin-right:7px"></span>${esc(s.nome)}</td>
              <td class="num ${classeSinal(m.retorno)}">${pct(m.retorno)}</td>
              <td class="num">${pct(m.aoAno)}</td>
              <td class="num rotulo">${pct(m.volatilidade, 1, false)}</td>
              <td class="num baixa">${pct(m.drawdown)}</td>
              <td class="num ${classeSinal(m.sharpe ?? 0)}">${m.sharpe === null ? '–' : numero(m.sharpe, 2)}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
  </div>

  ${proventos ? `<div class="cartao">
    <div class="cartao-cabeca">
      <h3>Proventos</h3>
      <span class="rotulo">contabilizados mesmo com o reinvestimento desligado</span>
    </div>
    <div class="cartao-corpo">
      <div class="faixa-kpi">
        <div class="kpi"><span class="kpi-rotulo">Recebido no período</span>
          <span class="kpi-valor">${moeda(proventos.total, true)}</span>
          <span class="kpi-nota">${pct(proventos.yieldAcumuladoSobreCusto / 100)} do capital inicial</span></div>
        <div class="kpi"><span class="kpi-rotulo">Yield sobre o custo</span>
          <span class="kpi-valor alta">${pct(proventos.yieldSobreCusto / 100)}</span>
          <span class="kpi-nota">12 meses sobre o capital inicial</span></div>
        <div class="kpi"><span class="kpi-rotulo">Yield sobre o patrimônio</span>
          <span class="kpi-valor">${pct(proventos.yieldSobrePatrimonio / 100)}</span>
          <span class="kpi-nota">12 meses sobre o valor de hoje</span></div>
      </div>
      ${proventos.porAno.length > 1 ? `<div id="g-sim-proventos" style="margin-top:14px"></div>
      ${proventos.porAno.some((a) => a.parcial) ? `<p class="rotulo" style="margin-top:8px">
        Anos marcados como parciais (${proventos.porAno.filter((a) => a.parcial).map((a) => a.ano).join(', ')})
        receberam provento de parte do calendário. Não compare com ano cheio.</p>` : ''}` : ''}
    </div>
  </div>` : ''}

  <div class="grade g-2">
    <div class="cartao">
      <div class="cartao-cabeca"><h3>Contribuição por ativo</h3><span class="rotulo">quanto cada papel somou</span></div>
      <div class="cartao-corpo">
        <table class="tabela">
          <thead><tr><th>Ativo</th><th class="num">Peso</th><th class="num">Contribuiu</th><th class="num">Papel</th><th class="num">Proventos</th><th class="num">Yield</th></tr></thead>
          <tbody>
            ${contribuicoes.map((c) => `<tr>
              <td class="mono">${esc(c.ticker)}</td>
              <td class="num rotulo">${numero(c.pesoAlvo, 0)}%</td>
              <td class="num ${classeSinal(c.contribuicao)}">${pct(c.contribuicao / 100)}</td>
              <td class="num ${classeSinal(c.retornoProprio)}">${pct(c.retornoProprio / 100)}</td>
              <td class="num rotulo">${c.proventos > 0 ? moeda(c.proventos, true) : '–'}</td>
              <td class="num ${c.yieldSobreCusto > 0 ? 'alta' : 'rotulo'}">${c.yieldSobreCusto > 0 ? pct(c.yieldSobreCusto / 100, 1) : '–'}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="cartao">
      <div class="cartao-cabeca"><h3>Retorno mês a mês</h3></div>
      <div class="cartao-corpo"><div id="g-sim-mensal"></div></div>
    </div>
  </div>

  ${avisos?.length ? `<div class="cartao">
    <div class="cartao-cabeca"><h3>O que a simulação ajustou</h3><span class="rotulo">ajuste em silêncio é como um backtest mente</span></div>
    <div class="cartao-corpo"><ul class="rotulo" style="line-height:1.9;padding-left:18px">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>
  </div>` : ''}

  <p class="rotulo" style="line-height:1.7;display:block">
    Preços do COTAHIST oficial da B3 e proventos do Fundamentus. Desdobramento e grupamento são
    detectados e ajustados, e o que foi ajustado aparece acima. Benchmark de índice entra pelo ETF
    que o replica. Não considera imposto, corretagem nem liquidez.
  </p>`;
}

export default {
  precisaCarteira: false,

  titulo: () => `<h1>Simulador</h1><span class="rotulo">carteira por peso</span>`,

  acoes: () => `<button class="btn btn-fantasma btn-icone" data-acao="atualizar" title="Recalcular">${icone('atualizar')}</button>`,

  async montar(raiz, ctx) {
    const limpezas = [];
    if (!rascunho) rascunho = estadoInicial();
    const importacao = sessionStorage.getItem('prisma.simulador.importacao');
    if (importacao) {
      try {
        const carteira = JSON.parse(importacao);
        if (Array.isArray(carteira.ativos) && carteira.ativos.length) {
          rascunho = estadoInicial();
          rascunho.nome = carteira.nome || 'Top Picks';
          rascunho.linhas = carteira.ativos.map(a => ({ ticker: a.ticker, peso: String(a.peso) }));
          rascunho.editandoId = null;
        }
      } finally { sessionStorage.removeItem('prisma.simulador.importacao'); }
    }

    // Catálogo e limites vêm uma vez por sessão.
    if (!catalogo.length) {
      try {
        const resposta = await fetch('/api/simular', { headers: await auth.cabecalho() });
        const corpo = await resposta.json();
        if (!resposta.ok) throw new Error(corpo.erro || `HTTP ${resposta.status}`);
        catalogo = corpo.ativos || [];
        fundos = rotular(corpo.fundos || []);
        indices = corpo.indices || {};
        limites = { primeiro: corpo.primeiro, ultimo: corpo.ultimo };
      } catch (erro) {
        raiz.innerHTML = `<div class="cartao"><div class="cartao-corpo">${estadoVazio({
          titulo: 'Base do simulador indisponível',
          texto: esc(erro.message),
        })}</div></div>`;
        return [];
      }
    }

    const migradas = sincronizarComServidor();
    if (migradas) {
      toast(`${migradas} carteira${migradas > 1 ? 's' : ''} deste navegador ${migradas > 1 ? 'foram enviadas' : 'foi enviada'} para o servidor.`, 'ok');
    }

    let agendado = null;
    /*
     * Montagem e resultado são desenhados separados de propósito.
     *
     * Redesenhar tudo a cada simulação destruía o campo em que a pessoa estava
     * digitando: digitava o ticker, 350ms depois a simulação rodava, o DOM ia
     * embora e o foco junto. Na prática era impossível preencher o formulário.
     */
    raiz.innerHTML = `<div class="grade g-principal alinha-topo">
      <div class="grade" id="sim-lateral"></div>
      <div class="grade">
        <div class="grade" id="sim-benchmark"></div>
        <div class="grade" id="sim-resultado"></div>
      </div>
    </div>`;

    const desenharMontagem = () => {
      $('#sim-lateral', raiz).innerHTML = painelMontagem();
      ligarEventos();
      atualizarSetores();
      atualizarBenchmark();
    };

    const desenharResultado = () => {
      $('#sim-resultado', raiz).innerHTML = painelResultado();
      ligarPeriodoDoGrafico();
      desenharGraficos();
      // A soma e o aviso de ticker inválido vivem na lateral e mudam com o
      // resultado; atualizados no lugar, sem recriar os campos.
      atualizarSoma();
      atualizarSalvar();
    };

    // Chamado pela simulação: só o lado direito muda.
    const redesenhar = () => desenharResultado();

    /**
     * O seletor de período existe em dois lugares, e os dois têm que continuar
     * dizendo a mesma coisa: mudar por cima do gráfico repinta a lateral também.
     */
    function ligarPeriodoDoGrafico() {
      const painel = $('#sim-resultado', raiz);
      if (!painel) return;

      painel.querySelectorAll('[data-periodo]').forEach((b) =>
        b.addEventListener('click', () => {
          rascunho.periodo = b.dataset.periodo;
          desenharMontagem();
          desenharResultado();
          if (rascunho.periodo !== 'livre') simularEmBreve();
        }));

      painel.querySelectorAll('[data-data]').forEach((campo) =>
        campo.addEventListener('change', (e) => {
          rascunho.periodoLivre[campo.dataset.data] = e.target.value;
          desenharMontagem();
          simularEmBreve();
        }));
    }

    /*
     * Estado do botão de salvar, atualizado no lugar.
     *
     * O botão mora no cabeçalho do cartão que está sendo editado, e digitar não
     * redesenha a lateral: redesenhar mataria o foco do campo. Então o estado é
     * ajustado aqui, junto da soma dos pesos, que muda pelo mesmo motivo.
     */
    function atualizarSalvar() {
      const botao = $('[data-salvar]', raiz);
      if (!botao) return;
      const pendente = temTrabalhoNaoSalvo();
      botao.disabled = !pendente;
      botao.textContent = rascunho.editandoId ? 'Salvar alterações' : 'Salvar carteira';
      const rotulo = $('.cartao-cabeca .rotulo', raiz);
      if (rotulo) rotulo.textContent = rotuloDoRascunho();
    }

    function atualizarSoma() {
      const soma = pesosValidos().reduce((t, p) => t + p.peso, 0);
      const alvo = $('.sim-soma', raiz);
      if (!alvo) return;
      alvo.textContent = `${numero(soma, 1)}%`;
      alvo.className = `sim-soma ${Math.abs(soma - 100) < 0.05 ? 'alta' : 'aviso'}`;
    }

    /**
     * O carimbo dos ativos sintéticos entra e sai enquanto a pessoa digita, e
     * digitar não redesenha a lateral: redesenhar mataria o foco do campo. Por
     * isso ele é trocado no lugar, como a soma.
     */
    /**
     * Reordena e devolve o cursor para onde a pessoa estava.
     *
     * Redesenhar troca os elementos do DOM, então o foco morre. Como a linha
     * mudou de posição, reencontrá-la pelo índice não serve: a busca é pelo
     * ticker, que é o que identifica a linha para quem está olhando.
     */
    function reordenarMantendoFoco() {
      // Quem está em foco tem que ser lido antes de ordenar: depois o índice do
      // DOM aponta para outra linha.
      const ativo = document.activeElement;
      const linhaAtiva = ativo?.closest?.('.sim-linha');
      const alvo = linhaAtiva
        ? { ticker: rascunho.linhas[Number(linhaAtiva.dataset.i)]?.ticker, campo: ativo.dataset.campo }
        : null;

      const antes = rascunho.linhas.map((l) => l.ticker);
      ordenarPorPeso();
      if (rascunho.linhas.every((l, k) => l.ticker === antes[k])) return;

      desenharMontagem();

      if (!alvo?.campo) return;
      const destino = rascunho.linhas.findIndex((l) => l.ticker === alvo.ticker);
      if (destino < 0) return;

      const campo = raiz.querySelector(`.sim-linha[data-i="${destino}"] [data-campo="${alvo.campo}"]`);
      if (!campo) return;
      campo.focus();
      campo.setSelectionRange(campo.value.length, campo.value.length);
    }

    /*
     * Composição setorial da carteira em montagem.
     *
     * Redesenhada no lugar, como a nota de sintéticos: recriar o painel a cada
     * tecla tiraria o foco do campo que está sendo digitado.
     *
     * O peso é o do rascunho, não o valor de mercado: aqui a carteira é uma
     * intenção, e é a intenção que se quer ver dividida por setor.
     */
    let limpezaSetores = null;
    function atualizarSetores() {
      const alvo = $('#g-sim-setores', raiz);
      if (!alvo) return;
      if (limpezaSetores) { try { limpezaSetores(); } catch { /* já desmontado */ } limpezaSetores = null; }

      const porSetor = new Map();
      const papeisDoSetor = new Map();
      let semFicha = 0;
      for (const p of pesosValidos()) {
        const ficha = catalogo.find((a) => a.ticker === p.ticker);
        const setor = ficha?.setor || (ficha?.sintetico ? 'Renda fixa' : null) || 'Não classificado';
        if (setor === 'Não classificado') semFicha += p.peso;
        else porSetor.set(setor, (porSetor.get(setor) || 0) + p.peso);
        if (!papeisDoSetor.has(setor)) papeisDoSetor.set(setor, []);
        papeisDoSetor.get(setor).push({ ticker: p.ticker, peso: p.peso, nome: ficha?.nome || '', subsetor: ficha?.subsetor || ficha?.segmento || '' });
      }
      if (semFicha > 0.001) porSetor.set('Não classificado', (porSetor.get('Não classificado') || 0) + semFicha);

      const cartao = $('#sim-cartao-setores', raiz);
      if (!porSetor.size) { cartao?.classList.add('esconde'); return; }
      cartao?.classList.remove('esconde');

      const CORES = visualNovo()
        // Visual novo: as seis séries da identidade, na ordem; sem classificação fica no neutro.
        ? ['--serie-1', '--serie-2', '--serie-3', '--serie-4', '--serie-5', '--serie-6'].map((v) => corDoTema(v))
        : ['#5c6bf5', '#35d6a4', '#4ea8f5', '#e3b341', '#ff6b7a', '#8b95f8', '#2ec7b8', '#c88fe0', '#f59b5c', '#7b86ad', '#4450bd'];
      const semClasse = visualNovo() ? corDoTema('--neutro') : '#5e6889';
      const itens = [...porSetor.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([nome, valor], i) => ({ nome, valor, cor: nome === 'Não classificado' ? semClasse : CORES[i % CORES.length] }));

      const total = itens.reduce((a, x) => a + x.valor, 0);
      limpezaSetores = rosca(alvo, {
        itens,
        altura: 210,
        formatar: (v) => `${numero(v, 1)}%`,
        centro: { valor: `${itens.length}`, rotulo: itens.length === 1 ? 'setor' : 'setores' },
        aoClicar: (item) => abrirSetor(item),
      });

      /* Clique na fatia ou na legenda: os papéis da carteira simulada naquele setor. */
      function abrirSetor(item) {
        const papeis = [...(papeisDoSetor.get(item.nome) || [])].sort((a, b) => b.peso - a.peso);
        const soma = papeis.reduce((t, x) => t + x.peso, 0);
        abrirModal({
          titulo: item.nome,
          corpo: `<div class="rotulo" style="margin-bottom:10px">${papeis.length} ${papeis.length === 1 ? 'papel' : 'papéis'} · ${numero(item.valor / total * 100, 1)}% da carteira simulada</div>
            <div class="tabela-envolve"><table class="tabela">
              <thead><tr><th class="txt">Papel</th><th>Peso</th><th>No setor</th></tr></thead>
              <tbody>${papeis.map((x) => `<tr>
                <td class="txt"><b>${esc(x.ticker)}</b>${x.nome ? ` <span class="mudo-2">${esc(x.nome)}</span>` : ''}${x.subsetor ? `<div class="mudo-2" style="font-size:11px">${esc(x.subsetor)}</div>` : ''}</td>
                <td>${numero(x.peso, 1)}%</td>
                <td>${soma > 0 ? numero(x.peso / soma * 100, 1) : '–'}%</td>
              </tr>`).join('')}</tbody>
            </table></div>`,
          pe: '<button class="btn" data-fechar-setor>Fechar</button>',
          aoMontar: (fundo) => fundo.querySelector('[data-fechar-setor]')?.addEventListener('click', fecharModal),
        });
      }

      const legenda = $('#sim-legenda-setores', raiz);
      legenda.onclick = (ev) => { const el = ev.target.closest('[data-setor]'); if (el) abrirSetor(itens[Number(el.dataset.setor)]); };
      legenda.innerHTML = itens.map((x, i) => `
        <span class="legenda-item" data-setor="${i}" style="justify-content:space-between;cursor:pointer" title="Ver os papéis deste setor">
          <span class="linha-flex" style="gap:7px;min-width:0">
            <span class="legenda-marca" style="background:${x.cor}"></span>
            <span class="corta">${esc(x.nome)}</span>
          </span>
          <b style="font-family:var(--mono)">${numero(x.valor / total * 100, 1)}%</b>
        </span>`).join('');
    }

    /*
     * Contra o benchmark, redesenhado no lugar a cada tecla, como a rosca de setores. Mora na coluna
     * da direita, onde não há campo de digitação para perder o foco, e não espera a simulação: a
     * composição é conta de peso, não de backtest.
     */
    function atualizarBenchmark() {
      const alvo = $('#sim-benchmark', raiz);
      if (!alvo) return;
      alvo.innerHTML = painelBenchmark();

      $('#sb-indice', alvo)?.addEventListener('change', (e) => {
        rascunho.benchmark.indice = e.target.value;
        rascunho.benchmark.setor = null;
        atualizarBenchmark();
      });
      alvo.querySelectorAll('[data-sb-filtro]').forEach((botao) => botao.addEventListener('click', () => {
        rascunho.benchmark.filtro = botao.dataset.sbFiltro;
        atualizarBenchmark();
      }));
      alvo.querySelectorAll('[data-sb-setor]').forEach((linha) => linha.addEventListener('click', () => {
        const setor = linha.dataset.sbSetor;
        rascunho.benchmark.setor = rascunho.benchmark.setor === setor ? null : setor;
        atualizarBenchmark();
      }));
      alvo.querySelector('[data-sb-limpar]')?.addEventListener('click', () => {
        rascunho.benchmark.setor = null;
        atualizarBenchmark();
      });
      alvo.querySelectorAll('[data-sb-adicionar]').forEach((botao) => botao.addEventListener('click', () => {
        const ticker = botao.dataset.sbAdicionar;
        if (rascunho.linhas.some((l) => l.ticker.trim().toUpperCase() === ticker)) return;
        // Linha vazia no fim é reaproveitada: é o que sobra de quem clicou em "Ativo" e não digitou.
        const vazia = rascunho.linhas.findIndex((l) => !l.ticker.trim() && !String(l.peso).trim());
        const linha = { ticker, peso: String(numero(Number(botao.dataset.sbPeso), 1)) };
        if (vazia >= 0) rascunho.linhas[vazia] = linha;
        else rascunho.linhas.push(linha);
        ordenarPorPeso();
        desenharMontagem();
        simularEmBreve();
        toast(`${ticker} entrou com ${linha.peso}%. A carteira agora soma ${numero(pesosValidos().reduce((t, p) => t + p.peso, 0), 1)}%.`, 'ok');
      }));
    }

    function atualizarNota() {
      const alvo = $('.sim-nota-sintetico', raiz);
      if (!alvo) return;
      alvo.innerHTML = notaDeSinteticos(pesosValidos());
    }

    const simularEmBreve = () => {
      clearTimeout(agendado);
      agendado = setTimeout(() => rodar(raiz, redesenhar), 350);
    };

    function desenharGraficos() {
      const alvo = $('#g-simulador', raiz);
      if (!alvo || !rascunho.resultado) return;

      const { datas, series } = rascunho.resultado;
      const estilos = estilosDasSeries(series);
      limpezas.push(graficoTempo(alvo, {
        datas,
        series: series.map((s, i) => ({
          id: s.chave,
          nome: s.nome,
          cor: estilos[i].cor,
          valores: paraFracao(s.indice),
          largura: i === 0 ? (visualNovo() ? 2 : 2.2) : (visualNovo() ? 1.5 : 1.4),
          tracejada: estilos[i].tracejada,
          // Visual novo: a carteira em foco ganha a área do preview.
          area: i === 0 && visualNovo(),
        })),
        altura: 330,
        zeroBase: true,
        formatar: (v) => pct(v),
        formatarEixo: (v) => pct(v, 0, false),
      }));

      $('#sim-legenda', raiz).innerHTML = series.map((s, i) => {
        const total = s.indice[s.indice.length - 1] / 100 - 1;
        return `<span class="legenda-item">
          <span class="legenda-marca${visualNovo() && estilos[i].tracejada ? ' ac-marca-tracejada' : ''}" style="background:${estilos[i].cor}"></span>
          ${esc(s.nome)}
          <span class="legenda-valor ${classeSinal(total)}">${pct(total)}</span>
        </span>`;
      }).join('');

      const alvoProventos = $('#g-sim-proventos', raiz);
      if (alvoProventos && rascunho.resultado.proventos?.porAno?.length) {
        limpezas.push(barras(alvoProventos, {
          itens: rascunho.resultado.proventos.porAno.map((a) => ({
            rotulo: a.parcial ? `${a.ano}*` : a.ano,
            valor: a.valor,
          })),
          altura: 200,
          cor: '#35d6a4',
          formatar: (v) => moeda(v, true),
        }));
      }

      const mensal = $('#g-sim-mensal', raiz);
      if (mensal) {
        limpezas.push(barras(mensal, {
          itens: retornosMensais(paraPontos(datas, rascunho.resultado.series[0].indice))
            .map((m) => ({ rotulo: m.mes.slice(5), valor: m.retorno })),
          altura: 300,
          formatar: (v) => pct(v, 1),
        }));
      }
    }

    function marcarInvalido(campo) {
      if (campo.dataset.campo !== 'ticker') return;
      const valor = campo.value.trim().toUpperCase();
      const invalido = valor && !catalogo.some((a) => a.ticker === valor);
      campo.classList.toggle('campo-erro', Boolean(invalido));
    }

    function ligarEventos() {
      $('#sim-nome', raiz)?.addEventListener('input', (e) => {
        rascunho.nome = e.target.value;
        // O índice padrão sai do nome ("Dividendos" → IDIV) enquanto ninguém escolheu outro.
        if (!rascunho.benchmark.indice) atualizarBenchmark();
      });

      raiz.querySelectorAll('.sim-linha').forEach((linha) => {
        const i = Number(linha.dataset.i);
        linha.querySelectorAll('[data-campo]').forEach((campo) => {
          campo.addEventListener('input', (e) => {
            rascunho.linhas[i][campo.dataset.campo] =
              campo.dataset.campo === 'ticker' ? e.target.value.toUpperCase() : e.target.value;
            // Sem redesenhar a lateral: o campo em foco tem que sobreviver.
            atualizarSoma();
            atualizarSalvar();
            atualizarNota();
            atualizarSetores();
            atualizarBenchmark();
            atualizarSalvar();
            marcarInvalido(campo);
            simularEmBreve();
          });
        });

        // Ao sair do peso a lista se reorganiza. No `change` e não no `input`
        // porque durante a digitação a linha fugiria do cursor.
        linha.querySelector('[data-campo="peso"]')?.addEventListener('change', () => {
          reordenarMantendoFoco();
        });
        linha.querySelector('[data-travar]')?.addEventListener('click', () => {
          rascunho.linhas[i].travado = !rascunho.linhas[i].travado;
          // Resultado antigo foi calculado com outras travas: some para não
          // ficar na tela dizendo o que já não vale.
          rascunho.otimizacao.resultado = null;
          desenharMontagem();
        });

        linha.querySelector('[data-remover]')?.addEventListener('click', () => {
          rascunho.linhas.splice(i, 1);
          if (!rascunho.linhas.length) rascunho.linhas.push({ ticker: '', peso: '' });
          desenharMontagem();
          simularEmBreve();
        });
      });

      raiz.querySelector('[data-nova]')?.addEventListener('click', async () => {
        if (temTrabalhoNaoSalvo()) {
          const ok = await confirmar('A carteira em edição tem alteração não salva. Começar uma nova descarta essa alteração.', {
            titulo: 'Nova carteira',
            textoOk: 'Descartar e começar',
          });
          if (!ok) return;
        }
        limpar();
        desenharMontagem();
        desenharResultado();
        $('#sim-nome', raiz)?.select();
      });

      raiz.querySelector('[data-add]')?.addEventListener('click', () => {
        rascunho.linhas.push({ ticker: '', peso: '' });
        desenharMontagem();
        // Foco na linha nova: quem clicou em "Ativo" quer digitar um.
        raiz.querySelectorAll('input[list="sim-catalogo"]')[rascunho.linhas.length - 1]?.focus();
      });

      raiz.querySelector('[data-igual]')?.addEventListener('click', () => {
        const validas = rascunho.linhas.filter((l) => l.ticker.trim());
        if (!validas.length) return;
        const cada = (100 / validas.length).toFixed(1);
        rascunho.linhas = rascunho.linhas.map((l) => (l.ticker.trim() ? { ...l, peso: cada } : l));
        ordenarPorPeso();
        desenharMontagem();
        simularEmBreve();
      });

      raiz.querySelector('[data-normalizar]')?.addEventListener('click', () => {
        const soma = pesosValidos().reduce((t, p) => t + p.peso, 0);
        if (!soma) return;
        rascunho.linhas = rascunho.linhas.map((l) => {
          const p = Number(String(l.peso).replace(',', '.'));
          return Number.isFinite(p) && p > 0 ? { ...l, peso: ((p / soma) * 100).toFixed(1) } : l;
        });
        ordenarPorPeso();
        desenharMontagem();
        simularEmBreve();
      });

      $('#sim-busca-fundo', raiz)?.addEventListener('change', (e) => {
        const escolhido = fundos.find((f) => f.rotulo === e.target.value.trim());
        if (!escolhido) return;

        const chave = `fundo:${escolhido.cnpj}`;
        if (!rascunho.comparar.includes(chave)) rascunho.comparar.push(chave);
        e.target.value = '';
        desenharMontagem();
        simularEmBreve();
      });

      $('#oti-objetivo', raiz)?.addEventListener('change', (e) => {
        rascunho.otimizacao.objetivo = e.target.value;
        // O resultado antigo é de outro objetivo: manter na tela confundiria.
        rascunho.otimizacao.resultado = null;
        desenharMontagem();
      });

      ['piso', 'teto'].forEach((campo) => {
        $(`#oti-${campo}`, raiz)?.addEventListener('input', (e) => {
          rascunho.otimizacao[campo] = e.target.value;
        });
      });

      raiz.querySelector('[data-otimizar]')?.addEventListener('click', () => otimizarPesos(desenharMontagem));

      raiz.querySelector('[data-aplicar]')?.addEventListener('click', () => {
        const r = rascunho.otimizacao.resultado;
        if (!r) return;

        // Só as linhas que entraram na otimização mudam. Linha em branco no meio
        // da lista continua em branco, no lugar dela.
        const porTicker = new Map(r.tickers.map((t, i) => [t, r.pesos[i]]));
        rascunho.linhas = rascunho.linhas.map((l) => {
          const peso = porTicker.get(l.ticker.trim().toUpperCase());
          return peso == null ? l : { ...l, peso: String(numero(peso, 1)) };
        });

        ordenarPorPeso();
        desenharMontagem();
        simularEmBreve();
      });

      raiz.querySelectorAll('[data-periodo]').forEach((b) =>
        b.addEventListener('click', () => {
          rascunho.periodo = b.dataset.periodo;
          desenharMontagem();
          // Sem datas escolhidas ainda, "Escolher" abre no período inteiro e
          // simular agora só repetiria o "Tudo".
          if (rascunho.periodo !== 'livre') simularEmBreve();
        }));

      ['de', 'ate'].forEach((lado) => {
        $(`#sim-${lado}`, raiz)?.addEventListener('change', (e) => {
          rascunho.periodoLivre[lado] = e.target.value;
          simularEmBreve();
        });
      });

      $('#sim-reb', raiz)?.addEventListener('change', (e) => {
        rascunho.rebalanceamento = e.target.value;
        simularEmBreve();
      });

      $('#sim-prov', raiz)?.addEventListener('change', (e) => {
        rascunho.comProventos = e.target.checked;
        simularEmBreve();
      });

      raiz.querySelectorAll('[data-comparar]').forEach((c) =>
        c.addEventListener('change', () => {
          const id = c.dataset.comparar;
          rascunho.comparar = c.checked
            ? [...rascunho.comparar, id]
            : rascunho.comparar.filter((x) => x !== id);
          simularEmBreve();
        }));

      raiz.querySelectorAll('[data-carregar]').forEach((b) =>
        b.addEventListener('click', (ev) => {
          ev.preventDefault();
          const c = carteirasSalvas().find((x) => x.id === b.dataset.carregar);
          if (!c) return;
          rascunho.nome = c.nome;
          rascunho.linhas = c.ativos.map((a) => ({ ticker: a.ticker, peso: String(a.peso) }));
          rascunho.rebalanceamento = c.rebalanceamento || 'mensal';
          rascunho.editandoId = c.id;
          desenharMontagem();
          simularEmBreve();
        }));

      raiz.querySelectorAll('[data-excluir]').forEach((b) =>
        b.addEventListener('click', (ev) => {
          ev.preventDefault();
          gravarCarteiras(carteirasSalvas().filter((c) => c.id !== b.dataset.excluir));
          if (rascunho.editandoId === b.dataset.excluir) rascunho.editandoId = null;
          desenharMontagem();
        }));

      raiz.querySelector('[data-salvar]')?.addEventListener('click', () => {
        const pesos = pesosValidos();
        if (!rascunho.nome.trim() || !pesos.length) {
          toast('Dê um nome e monte pelo menos um ativo.', 'erro');
          return;
        }
        const carteiras = [...carteirasSalvas()];
        const registro = {
          id: rascunho.editandoId || `sim-${Date.now()}`,
          nome: rascunho.nome.trim(),
          ativos: pesos,
          rebalanceamento: rascunho.rebalanceamento,
        };
        const existente = carteiras.findIndex((c) => c.id === registro.id);
        if (existente >= 0) carteiras[existente] = registro;
        else carteiras.push(registro);

        const recado = gravarCarteiras(carteiras);
        rascunho.editandoId = registro.id;
        toast(recado, 'ok');
        desenharMontagem();
      });
    }

    document.querySelector('[data-acao="atualizar"]')?.addEventListener('click', () => rodar(raiz, redesenhar));

    desenharMontagem();
    desenharResultado();
    simularEmBreve();

    limpezas.push(() => clearTimeout(agendado));
    limpezas.push(() => { if (limpezaSetores) try { limpezaSetores(); } catch { /* já desmontado */ } });
    return limpezas;
  },
};
