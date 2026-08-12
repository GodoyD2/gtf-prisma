// Otimização de peso por objetivo, com piso e teto por ativo.
//
// A busca roda num modelo analítico (média e covariância dos retornos diários),
// não no backtest: o backtest custa ~2ms e a busca faz milhares de avaliações.
// Os números que aparecem na tela, porém, vêm sempre do backtest de verdade,
// rodado sobre os pesos que a busca escolheu. Modelo escolhe, backtest reporta.
//
// SOBRE O QUE ISSO NÃO É. Otimizar peso em cima do passado é o jeito mais
// confiável de produzir uma carteira que parece brilhante e decepciona. Medido
// na carteira de dividendos sintéticos, treinando em 2021-2023 e medindo em
// 2024-2026:
//
//   objetivo                     Sharpe dentro   Sharpe fora
//   original (sem otimizar)          0,80            0,84
//   máximo Sharpe, teto 40%          1,08            0,58
//   máximo Sharpe, teto 20%          0,98            0,76
//   mínima variância, teto 20%       0,66            0,88
//
// A ordem se inverte: o melhor dentro da amostra é o pior fora. Por isso toda
// resposta daqui carrega as duas medidas, e a tela mostra as duas. Um número de
// dentro da amostra sozinho é propaganda, não medida.

import { retornosDiarios, simular, curvaCdi } from './_simulador.js';

const DIAS_NO_ANO = 252;

/** Média e covariância dos retornos diários, na ordem dos tickers. */
function momentos(tickers, retornos) {
  const n = tickers.length;
  const linhas = tickers.map((t) => retornos.get(t));
  const T = linhas[0].length;

  const media = linhas.map((r) => r.reduce((a, b) => a + b, 0) / T);

  const cov = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      let s = 0;
      for (let k = 0; k < T; k++) s += (linhas[i][k] - media[i]) * (linhas[j][k] - media[j]);
      cov[i][j] = cov[j][i] = s / (T - 1);
    }
  }

  return { media, cov };
}

/**
 * Projeta o vetor no conjunto viável: soma 100, cada peso entre piso e teto.
 *
 * Iterativo de propósito. Distribuir o excesso proporcionalmente ao peso
 * empurra ativo para fora do intervalo, e grampear de volta quebra a soma. Uma
 * coisa corrige a outra em poucas voltas.
 */
function projetar(w, piso, teto, fixos = []) {
  const travado = (i) => fixos[i] != null;

  // Peso travado é decisão de quem pediu, não variável: entra pelo valor
  // escolhido e o restante do caixa é o que sobra para os livres dividirem.
  const v = w.map((x, i) => (travado(i) ? fixos[i] : Math.min(teto, Math.max(piso, x))));
  const reservado = v.reduce((s, x, i) => s + (travado(i) ? x : 0), 0);
  const alvo = 100 - reservado;

  for (let volta = 0; volta < 80; volta++) {
    const soma = v.reduce((s, x, i) => s + (travado(i) ? 0 : x), 0);
    const erro = soma - alvo;
    if (Math.abs(erro) < 1e-9) break;

    // Só quem tem folga na direção certa absorve o ajuste.
    const folga = v.map((x, i) => (travado(i) ? 0 : erro > 0 ? x - piso : teto - x));
    const total = folga.reduce((a, b) => a + b, 0);
    if (total < 1e-12) break;

    for (let i = 0; i < v.length; i++) {
      if (travado(i)) continue;
      v[i] = Math.min(teto, Math.max(piso, v[i] - erro * (folga[i] / total)));
    }
  }

  return v;
}

const produto = (w, v) => w.reduce((s, x, i) => s + x * v[i], 0);

function variancia(w, cov) {
  let s = 0;
  for (let i = 0; i < w.length; i++) {
    for (let j = 0; j < w.length; j++) s += w[i] * w[j] * cov[i][j];
  }
  return s;
}

/** Objetivo em escala anual, sempre "maior é melhor". */
function avaliar(w, objetivo, media, cov, livreDeRisco) {
  const f = w.map((x) => x / 100);
  const ret = produto(f, media) * DIAS_NO_ANO;
  const vol = Math.sqrt(Math.max(variancia(f, cov), 0) * DIAS_NO_ANO);

  if (objetivo === 'variancia') return -vol;
  if (objetivo === 'retorno') return ret;
  return vol > 1e-12 ? (ret - livreDeRisco) / vol : -Infinity;
}

/**
 * Busca por coordenada com passo decrescente.
 *
 * Com dez ativos e restrição de caixa não compensa trazer um solver de
 * programação quadrática: mexer um peso de cada vez, aceitando o que melhora e
 * encurtando o passo, chega no mesmo lugar em milissegundos e cabe em trinta
 * linhas sem dependência nenhuma.
 */
function buscar(inicial, piso, teto, objetivo, media, cov, livreDeRisco, fixos = []) {
  let w = projetar(inicial, piso, teto, fixos);
  let melhor = avaliar(w, objetivo, media, cov, livreDeRisco);

  for (let passo = 16; passo >= 0.05; passo /= 1.7) {
    let melhorou = true;
    while (melhorou) {
      melhorou = false;
      for (let i = 0; i < w.length; i++) {
        if (fixos[i] != null) continue;
        for (const direcao of [passo, -passo]) {
          const cand = projetar(w.map((x, k) => (k === i ? x + direcao : x)), piso, teto, fixos);
          const valor = avaliar(cand, objetivo, media, cov, livreDeRisco);
          if (valor > melhor + 1e-10) {
            w = cand;
            melhor = valor;
            melhorou = true;
          }
        }
      }
    }
  }

  return { pesos: w, valor: melhor };
}

/** Pontos de partida variados, para não parar no primeiro ótimo local. */
function partidas(n, atuais, piso, teto, fixos) {
  const livres = fixos.filter((x) => x == null).length || n;
  const disponivel = 100 - fixos.reduce((s, x) => s + (x ?? 0), 0);
  const lista = [atuais, new Array(n).fill(disponivel / livres)];
  for (let s = 0; s < 4; s++) {
    // Determinístico de propósito: mesma entrada, mesma resposta. Math.random
    // faria dois cliques iguais devolverem carteiras diferentes.
    lista.push(Array.from({ length: n }, (_, i) => piso + ((i * 7 + s * 13) % 11) * ((teto - piso) / 11)));
  }
  return lista;
}

/** Sharpe e retorno de uma curva, contra o CDI do mesmo período. */
function medir(curva) {
  const cdi = new Map(curvaCdi(curva[0].dt, curva[curva.length - 1].dt).map((p) => [p.dt, p.valor]));
  const excesso = [];

  for (let i = 1; i < curva.length; i++) {
    const carteira = curva[i].valor / curva[i - 1].valor - 1;
    const a = cdi.get(curva[i].dt);
    const b = cdi.get(curva[i - 1].dt);
    excesso.push(carteira - (a && b ? a / b - 1 : 0));
  }

  const m = excesso.reduce((a, b) => a + b, 0) / excesso.length;
  const dp = Math.sqrt(excesso.reduce((s, x) => s + (x - m) ** 2, 0) / (excesso.length - 1));
  const anos = excesso.length / DIAS_NO_ANO;
  const total = curva[curva.length - 1].valor / curva[0].valor - 1;

  return {
    sharpe: dp > 0 ? Number(((m / dp) * Math.sqrt(DIAS_NO_ANO)).toFixed(3)) : null,
    volatilidade: Number((dp * Math.sqrt(DIAS_NO_ANO)).toFixed(4)),
    retorno: Number(total.toFixed(4)),
    retornoAoAno: anos > 0 ? Number(((1 + total) ** (1 / anos) - 1).toFixed(4)) : null,
  };
}

function rodar(tickers, pesos, de, ate, rebalanceamento) {
  const r = simular({
    pesos: tickers.map((t, i) => ({ ticker: t, peso: pesos[i] })),
    de,
    ate,
    rebalanceamento,
    comProventos: true,
  });
  return medir(r.curva);
}

/** Data do pregão que separa treino de teste, na proporção pedida. */
function cortar(datas, fracao) {
  const i = Math.floor(datas.length * fracao);
  return datas[Math.min(Math.max(i, 1), datas.length - 2)];
}

/**
 * @param {{tickers: string[], pesosAtuais: number[], de: string, ate: string,
 *          objetivo: 'sharpe'|'variancia'|'retorno', piso: number, teto: number,
 *          rebalanceamento: string}} config
 */
export function otimizar(config) {
  const tickers = config.tickers;
  const n = tickers.length;
  const piso = Number(config.piso) || 0;
  const teto = Number(config.teto) || 100;
  const objetivo = config.objetivo || 'sharpe';
  const rebalanceamento = config.rebalanceamento || 'mensal';

  // Peso travado sai da otimização e come parte do caixa: o piso e o teto
  // valem só para quem sobra, e é contra o que sobra que a conta tem que fechar.
  const fixos = config.fixos?.length === n ? config.fixos.map((x) => (x == null ? null : Number(x))) : new Array(n).fill(null);
  const livres = fixos.filter((x) => x == null).length;
  const reservado = fixos.reduce((s, x) => s + (x ?? 0), 0);
  const disponivel = 100 - reservado;

  if (n < 2) throw new Error('Otimizar peso precisa de pelo menos dois ativos.');
  if (!livres) throw new Error('Todos os pesos estão travados. Destrave pelo menos um para haver o que otimizar.');
  if (reservado > 100.0001) {
    throw new Error(`Os pesos travados somam ${reservado.toFixed(1)}%. Não sobra nada para os outros.`);
  }
  if (piso * livres > disponivel + 0.0001) {
    throw new Error(
      `Sobram ${disponivel.toFixed(1)}% para ${livres} ativos livres, e o piso de ${piso}% exige ` +
      `${(piso * livres).toFixed(1)}%. Baixe o piso ou destrave algum peso.`,
    );
  }
  if (teto * livres < disponivel - 0.0001) {
    throw new Error(
      `Sobram ${disponivel.toFixed(1)}% para ${livres} ativos livres, e o teto de ${teto}% alcança no ` +
      `máximo ${(teto * livres).toFixed(1)}%. Suba o teto ou destrave algum peso.`,
    );
  }

  /*
   * Restrição sem folga devolve a entrada de volta, e sem dizer nada isso parece
   * defeito. Cinco ativos com teto de 20% somam exatamente 100: o único ponto
   * viável é 20% em cada, e não há o que otimizar.
   */
  const avisos = [];
  const folga = Math.min(teto * livres - disponivel, disponivel - piso * livres);
  if (folga < 0.5) {
    avisos.push(
      `Piso de ${piso}% e teto de ${teto}% em ${livres} ativos livres não deixam margem: ` +
      'só existe uma combinação possível. Afrouxe um dos dois para haver o que otimizar.',
    );
  }

  const { datas, retornos } = retornosDiarios(tickers, config.de, config.ate);
  if (datas.length < 120) throw new Error('Período curto demais para otimizar: menos de 120 pregões.');

  const atuais = config.pesosAtuais?.length === n ? config.pesosAtuais : new Array(n).fill(100 / n);

  // CDI médio do período, em taxa anual, para o Sharpe do modelo.
  const cdi = curvaCdi(datas[0], datas[datas.length - 1]);
  const anos = datas.length / DIAS_NO_ANO;
  const livreDeRisco = cdi.length > 1 ? (cdi[cdi.length - 1].valor / cdi[0].valor) ** (1 / anos) - 1 : 0;

  const resolver = (janela) => {
    const { media, cov } = momentos(tickers, janela);
    let campeao = null;
    for (const inicio of partidas(n, atuais, piso, teto, fixos)) {
      const r = buscar(inicio, piso, teto, objetivo, media, cov, livreDeRisco, fixos);
      if (!campeao || r.valor > campeao.valor) campeao = r;
    }
    return campeao.pesos.map((x) => Number(x.toFixed(2)));
  };

  // Otimização final: usa o período inteiro, que é o que a pessoa vai levar.
  const pesos = resolver(retornos);

  // Teste honesto: treina na primeira parte, mede na segunda, sem nunca ver o
  // futuro. É o único número aqui que diz alguma coisa sobre desempenho futuro.
  const corte = cortar(datas, 0.6);
  const treino = new Map();
  const iCorte = datas.indexOf(corte);
  for (const t of tickers) treino.set(t, retornos.get(t).slice(0, iCorte));

  const pesosTreino = resolver(treino);
  const seguinte = datas[iCorte + 1];

  const comparar = (nome, w) => ({
    nome,
    pesos: w,
    dentro: rodar(tickers, w, config.de, corte, rebalanceamento),
    fora: rodar(tickers, w, seguinte, config.ate, rebalanceamento),
  });

  return {
    pesos,
    objetivo,
    piso,
    teto,
    fixos,
    avisos,
    periodo: { de: datas[0], ate: datas[datas.length - 1] },
    resultado: rodar(tickers, pesos, config.de, config.ate, rebalanceamento),
    atual: rodar(tickers, atuais, config.de, config.ate, rebalanceamento),
    // Cada linha treinada só na primeira parte e medida na segunda.
    validacao: {
      corte,
      linhas: [
        comparar('Pesos atuais', atuais),
        comparar('Pesos iguais', projetar(new Array(n).fill(100 / n), piso, teto, fixos).map((x) => Number(x.toFixed(2)))),
        comparar('Otimizada', pesosTreino),
      ],
    },
  };
}
