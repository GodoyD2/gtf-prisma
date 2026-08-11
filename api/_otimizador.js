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
function projetar(w, piso, teto) {
  let v = w.map((x) => Math.min(teto, Math.max(piso, x)));

  for (let volta = 0; volta < 80; volta++) {
    const soma = v.reduce((a, b) => a + b, 0);
    const erro = soma - 100;
    if (Math.abs(erro) < 1e-9) break;

    // Só quem tem folga na direção certa absorve o ajuste.
    const folga = v.map((x) => (erro > 0 ? x - piso : teto - x));
    const total = folga.reduce((a, b) => a + b, 0);
    if (total < 1e-12) break;

    v = v.map((x, i) => Math.min(teto, Math.max(piso, x - erro * (folga[i] / total))));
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
function buscar(inicial, piso, teto, objetivo, media, cov, livreDeRisco) {
  let w = projetar(inicial, piso, teto);
  let melhor = avaliar(w, objetivo, media, cov, livreDeRisco);

  for (let passo = 16; passo >= 0.05; passo /= 1.7) {
    let melhorou = true;
    while (melhorou) {
      melhorou = false;
      for (let i = 0; i < w.length; i++) {
        for (const direcao of [passo, -passo]) {
          const cand = projetar(w.map((x, k) => (k === i ? x + direcao : x)), piso, teto);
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
function partidas(n, atuais, piso, teto) {
  const lista = [atuais, new Array(n).fill(100 / n)];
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

  if (n < 2) throw new Error('Otimizar peso precisa de pelo menos dois ativos.');
  if (piso * n > 100.0001) {
    throw new Error(`Piso de ${piso}% em ${n} ativos exige ${(piso * n).toFixed(0)}%. Baixe o piso.`);
  }
  if (teto * n < 99.9999) {
    throw new Error(`Teto de ${teto}% em ${n} ativos alcança no máximo ${(teto * n).toFixed(0)}%. Suba o teto.`);
  }

  /*
   * Restrição sem folga devolve a entrada de volta, e sem dizer nada isso parece
   * defeito. Cinco ativos com teto de 20% somam exatamente 100: o único ponto
   * viável é 20% em cada, e não há o que otimizar.
   */
  const avisos = [];
  const folga = Math.min(teto * n - 100, 100 - piso * n);
  if (folga < 0.5) {
    avisos.push(
      `Piso de ${piso}% e teto de ${teto}% em ${n} ativos não deixam margem: ` +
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
    for (const inicio of partidas(n, atuais, piso, teto)) {
      const r = buscar(inicio, piso, teto, objetivo, media, cov, livreDeRisco);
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
    avisos,
    periodo: { de: datas[0], ate: datas[datas.length - 1] },
    resultado: rodar(tickers, pesos, config.de, config.ate, rebalanceamento),
    atual: rodar(tickers, atuais, config.de, config.ate, rebalanceamento),
    // Cada linha treinada só na primeira parte e medida na segunda.
    validacao: {
      corte,
      linhas: [
        comparar('Pesos atuais', atuais),
        comparar('Pesos iguais', projetar(new Array(n).fill(100 / n), piso, teto).map((x) => Number(x.toFixed(2)))),
        comparar('Otimizada', pesosTreino),
      ],
    },
  };
}
