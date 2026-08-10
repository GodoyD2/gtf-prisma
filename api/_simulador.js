// Simulador de carteiras: backtest de alocação por peso.
//
// Diferente do resto do Prisma, que parte das transações que aconteceram, aqui
// a carteira é uma intenção — pesos alvo. Serve para responder "e se eu mudar
// esse percentual" antes de mexer na carteira de verdade.
//
// Roda no servidor porque a base de preços tem 7,6 MB: mandar isso para o
// navegador seria pior do que a ida e volta da requisição. Volta só a curva.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');

// Lidos uma vez por instância: o arquivo é grande e o conteúdo é imutável.
let precos = null;
let proventos = null;
let cdi = null;

function lerJson(arquivo, vazio) {
  try {
    return JSON.parse(fs.readFileSync(path.join(CACHE, arquivo), 'utf8'));
  } catch {
    return vazio;
  }
}

function base() {
  if (!precos) precos = lerJson('simulador-precos.json', { datas: [], series: {} });
  if (!proventos) proventos = lerJson('simulador-proventos.json', { series: {} });
  if (!cdi) cdi = lerJson('simulador-cdi.json', { d: [], t: [] });
  return { precos, proventos, cdi };
}

export function baseDisponivel() {
  const { precos } = base();
  return Boolean(precos.datas?.length);
}

export function catalogo() {
  const { precos, proventos } = base();
  return Object.entries(precos.series)
    .map(([ticker, s]) => {
      let ultimo = s.c.length - 1;
      while (ultimo >= 0 && s.c[ultimo] == null) ultimo--;
      return {
        ticker,
        desde: precos.datas[s.i],
        preco: s.c[ultimo] ?? 0,
        temProventos: Boolean(proventos.series[ticker]?.d?.length),
      };
    })
    .sort((a, b) => a.ticker.localeCompare(b.ticker));
}

export function calendario() {
  return base().precos.datas;
}

/** Preços do papel alinhados ao calendário global, com null onde não há. */
function serieAlinhada(ticker) {
  const { precos } = base();
  const s = precos.series[String(ticker).toUpperCase()];
  if (!s) return null;

  const saida = new Array(precos.datas.length).fill(null);
  for (let k = 0; k < s.c.length; k++) saida[s.i + k] = s.c[k];
  return saida;
}

/** Provento por ação em cada índice do calendário, pela data com. */
function proventosAlinhados(ticker) {
  const { precos, proventos } = base();
  const saida = new Array(precos.datas.length).fill(0);
  const s = proventos.series[String(ticker).toUpperCase()];
  if (!s) return saida;

  const indice = new Map(precos.datas.map((d, i) => [d, i]));
  for (let k = 0; k < s.d.length; k++) {
    const i = indice.get(s.d[k]);
    if (i != null) saida[i] += s.v[k];
  }
  return saida;
}

// ---------------------------------------------------------------------------
// Evento societário
//
// O COTAHIST traz o preço como foi negociado, sem ajustar desdobramento. A
// CPLE3 caiu de R$ 60,82 para R$ 6,29 em 12/03/2021 por um desdobramento 10:1 —
// sem tratar, o backtest registra −89,7% que nunca existiram.
// ---------------------------------------------------------------------------

/** [depois, antes]: quantas ações passa a ter. O preço se ajusta pelo inverso. */
const EVENTOS = [
  [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [8, 1], [10, 1], [20, 1], [50, 1], [100, 1],
  [3, 2], [4, 3], [5, 2], [5, 3], [10, 3],
  [1, 2], [1, 3], [1, 4], [1, 5], [1, 10], [1, 20], [1, 50], [1, 100],
];

const VARIACAO_MINIMA = 0.24;

/**
 * A tolerância varia com o tamanho do evento, e isso não é capricho: 5:1 divide
 * o preço por cinco e não se confunde com nada, mas 4:3 mexe os mesmos 25% de
 * um pregão de pânico.
 */
const toleranciaDe = (fator) => (Math.abs(1 - fator) < 0.35 ? 0.02 : 0.05);

function identificar(razao) {
  for (const [depois, antes] of EVENTOS) {
    const fator = antes / depois;
    if (Math.abs(razao / fator - 1) > toleranciaDe(fator)) continue;
    return {
      fator,
      descricao: depois > antes ? `desdobramento ${depois}:${antes}` : `grupamento ${antes}:${depois}`,
    };
  }
  return null;
}

export function ajustarEventos(serie, proventosDoPapel, referencia) {
  const ajustada = [...serie];
  const eventos = [];
  let anterior = null;
  let iAnterior = -1;

  for (let i = 0; i < ajustada.length; i++) {
    const atual = ajustada[i];
    if (atual == null) continue;

    if (anterior != null && Math.abs(atual / anterior - 1) >= VARIACAO_MINIMA) {
      const razao = atual / anterior;

      /*
       * Descontar o movimento do índice antes de procurar a proporção redonda é
       * o que separa evento de mercado. Testando a razão bruta, o crash da covid
       * virava "desdobramento 3:2" na PRIO e na CVC.
       */
      let relativa = razao;
      if (referencia && iAnterior >= 0) {
        const refHoje = referencia[i];
        const refAntes = referencia[iAnterior];
        if (refHoje != null && refAntes != null && refAntes > 0) relativa = razao / (refHoje / refAntes);
      }

      const evento = identificar(relativa);
      const provento = proventosDoPapel?.[i] ?? 0;
      const quedaDeProvento = provento > 0 && provento / anterior > 0.15;

      if (evento && !quedaDeProvento) {
        for (let k = 0; k <= iAnterior; k++) {
          if (ajustada[k] != null) ajustada[k] = Number((ajustada[k] * evento.fator).toFixed(6));
        }
        eventos.push({ indice: i, descricao: evento.descricao });
      }
    }

    anterior = atual;
    iAnterior = i;
  }

  return { serie: ajustada, eventos };
}

// ---------------------------------------------------------------------------
// Simulação
// ---------------------------------------------------------------------------

const repetirUltimo = (serie) => {
  const cheio = [...serie];
  for (let i = 1; i < cheio.length; i++) if (cheio[i] == null) cheio[i] = cheio[i - 1];
  return cheio;
};

function indiceDesde(datas, data) {
  let baixo = 0;
  let alto = datas.length - 1;
  let resposta = datas.length;
  while (baixo <= alto) {
    const meio = (baixo + alto) >> 1;
    if (datas[meio] >= data) { resposta = meio; alto = meio - 1; } else baixo = meio + 1;
  }
  return resposta;
}

function ehRebalanceamento(anterior, atual, regra) {
  if (regra === 'nunca') return false;
  const [anoA, mesA] = anterior.split('-').map(Number);
  const [anoB, mesB] = atual.split('-').map(Number);
  if (anoA === anoB && mesA === mesB) return false;

  if (regra === 'mensal') return true;
  const passo = regra === 'trimestral' ? 3 : regra === 'semestral' ? 6 : 12;
  return (mesB - 1) % passo === 0;
}

/**
 * @param {{pesos: {ticker: string, peso: number}[], de: string, ate: string,
 *          rebalanceamento: string, comProventos: boolean}} config
 */
export function simular(config) {
  const { precos } = base();
  const datas = precos.datas;
  const capital = config.capitalInicial ?? 100000;
  const avisos = [];

  const pesos = (config.pesos || []).filter((p) => p?.ticker && Number(p.peso) > 0);
  if (!pesos.length) throw new Error('Informe pelo menos um ativo com peso maior que zero.');

  const soma = pesos.reduce((t, p) => t + Number(p.peso), 0);
  if (Math.abs(soma - 100) > 0.01) {
    avisos.push(`Os pesos somam ${soma.toFixed(1)}%. A simulação normalizou para 100% mantendo a proporção.`);
  }

  // O índice arbitra o que é evento societário e o que foi dia de mercado.
  const indiceRef = serieAlinhada('BOVA11') ?? undefined;

  const series = new Map();
  const prov = new Map();
  const eventosPorPapel = new Map();

  for (const { ticker } of pesos) {
    const bruta = serieAlinhada(ticker);
    if (!bruta) throw new Error(`Não tenho histórico de ${ticker} na base da B3.`);

    const p = proventosAlinhados(ticker);
    const { serie, eventos } = ajustarEventos(bruta, p, indiceRef);
    series.set(ticker, repetirUltimo(serie));
    prov.set(ticker, p);
    eventosPorPapel.set(ticker, eventos);
  }

  let inicio = indiceDesde(datas, config.de);
  for (const { ticker } of pesos) {
    const s = series.get(ticker);
    let primeiro = 0;
    while (primeiro < s.length && s[primeiro] == null) primeiro++;
    if (primeiro > inicio) {
      inicio = primeiro;
      avisos.push(`${ticker} só tem histórico a partir de ${datas[primeiro]}, e a simulação começa aí.`);
    }
  }

  let fim = Math.min(indiceDesde(datas, config.ate), datas.length - 1);
  if (fim <= inicio) throw new Error('O período escolhido não tem pregões suficientes.');

  const qtd = new Map();
  const recebidos = new Map();
  const investido = new Map();

  const alocar = (i, patrimonio) => {
    for (const { ticker, peso } of pesos) {
      qtd.set(ticker, ((Number(peso) / soma) * patrimonio) / series.get(ticker)[i]);
    }
  };

  alocar(inicio, capital);
  for (const { ticker, peso } of pesos) {
    investido.set(ticker, (Number(peso) / soma) * capital);
    recebidos.set(ticker, 0);
  }

  const curva = [];
  for (let i = inicio; i <= fim; i++) {
    // Provento entra na data com e é reinvestido no próprio papel.
    if (config.comProventos && i > inicio) {
      for (const { ticker } of pesos) {
        const porAcao = prov.get(ticker)[i];
        if (!porAcao) continue;
        const preco = series.get(ticker)[i];
        if (!preco) continue;

        const dinheiro = qtd.get(ticker) * porAcao;
        recebidos.set(ticker, recebidos.get(ticker) + dinheiro);
        qtd.set(ticker, qtd.get(ticker) + dinheiro / preco);
      }
    }

    let patrimonio = 0;
    for (const { ticker } of pesos) patrimonio += qtd.get(ticker) * (series.get(ticker)[i] ?? 0);

    if (i > inicio && ehRebalanceamento(datas[i - 1], datas[i], config.rebalanceamento)) {
      alocar(i, patrimonio);
    }

    curva.push({ dt: datas[i], valor: patrimonio, acumulado: (patrimonio / capital - 1) * 100 });
  }

  const contribuicoes = pesos.map(({ ticker, peso }) => {
    const s = series.get(ticker);
    return {
      ticker,
      pesoAlvo: (Number(peso) / soma) * 100,
      contribuicao: ((qtd.get(ticker) * (s[fim] ?? 0) - investido.get(ticker)) / capital) * 100,
      retornoProprio: (s[fim] / s[inicio] - 1) * 100,
      proventos: recebidos.get(ticker),
    };
  }).sort((a, b) => b.contribuicao - a.contribuicao);

  for (const { ticker } of pesos) {
    for (const evento of eventosPorPapel.get(ticker)) {
      if (evento.indice >= inicio && evento.indice <= fim) {
        avisos.push(`${ticker}: ${evento.descricao} em ${datas[evento.indice]}. O histórico foi ajustado.`);
      }
    }
  }

  return { curva, contribuicoes, avisos, de: datas[inicio], ate: datas[fim] };
}

/** Curva do CDI no mesmo período, para entrar como benchmark. */
export function curvaCdi(de, ate, capital = 100000) {
  const { precos, cdi } = base();
  const taxa = new Map(cdi.d.map((d, i) => [d, cdi.t[i]]));
  const inicio = indiceDesde(precos.datas, de);
  const fim = Math.min(indiceDesde(precos.datas, ate), precos.datas.length - 1);

  const curva = [];
  let fator = 1;
  for (let i = inicio; i <= fim; i++) {
    if (i > inicio) fator *= 1 + (taxa.get(precos.datas[i]) ?? 0);
    curva.push({ dt: precos.datas[i], valor: capital * fator, acumulado: (fator - 1) * 100 });
  }
  return curva;
}
