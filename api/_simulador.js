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
import { createRequire } from 'node:module';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');

// Lidos uma vez por instância: o arquivo é grande e o conteúdo é imutável.
let precos = null;
let proventos = null;
let cdi = null;
let eventos = null;
let fundos = null;
let setores = null;
let indices = null;

/*
 * Em produção `cache/` não sobe, e a base vem do bundle.
 *
 * Mesma razão do `_core.js`: a pasta inteira fica fora do deploy porque
 * arquivo na raiz vira estático público na Vercel. Sem este segundo caminho o
 * simulador respondia com a base vazia, sem erro nenhum.
 */
const exigir = createRequire(import.meta.url);
let doBundle;
function dadosDoBundle() {
  if (doBundle === undefined) {
    try { doBundle = exigir('./_dados-simulador.cjs'); } catch { doBundle = null; }
  }
  return doBundle;
}

function lerJson(arquivo, vazio, chave) {
  try {
    return JSON.parse(fs.readFileSync(path.join(CACHE, arquivo), 'utf8'));
  } catch {
    return dadosDoBundle()?.[chave] || vazio;
  }
}

function base() {
  if (!precos) precos = lerJson('simulador-precos.json', { datas: [], series: {} }, 'precos');
  if (!proventos) proventos = lerJson('simulador-proventos.json', { series: {} }, 'proventos');
  if (!cdi) cdi = lerJson('simulador-cdi.json', { d: [], t: [] }, 'cdi');
  if (!eventos) eventos = lerJson('simulador-eventos.json', { series: {} }, 'eventos');
  if (!fundos) fundos = lerJson('simulador-fundos.json', { series: {}, fundos: {} }, 'fundos');
  // Setor econômico por papel, para a tela desenhar a composição setorial.
  // Ausente é ausente: papel sem ficha vira "não classificado" na tela, e não
  // um balde inventado que some com o buraco.
  if (!setores) setores = lerJson('simulador-setores.json', { porTicker: {} }, 'setores');
  // Carteira teórica do dia dos índices de referência (npm run indices:simulador).
  if (!indices) indices = lerJson('simulador-indices.json', { indices: {} }, 'indices');
  return { precos, proventos, cdi, eventos, fundos, setores, indices };
}

/**
 * Fundos de ações disponíveis para comparação, do maior para o menor.
 *
 * A cota da CVM já é retorno total: líquida de taxa de administração e de
 * performance, e fundo não distribui, acumula. Então ela se compara direto com
 * a carteira simulada com proventos reinvestidos, sem nenhum ajuste.
 */
export function catalogoDeFundos() {
  const { precos, fundos: carteiraDeFundos } = base();
  return Object.entries(carteiraDeFundos.series)
    .map(([cnpj, s]) => ({
      cnpj,
      nome: carteiraDeFundos.fundos[cnpj]?.nome || cnpj,
      patrimonio: carteiraDeFundos.fundos[cnpj]?.pl ?? null,
      anbima: carteiraDeFundos.fundos[cnpj]?.anbima || null,
      desde: precos.datas[s.i],
    }))
    .sort((a, b) => (b.patrimonio ?? 0) - (a.patrimonio ?? 0));
}

/** Curva do fundo no eixo de datas da bolsa, em base 100 na primeira cota. */
export function curvaDeFundo(cnpj) {
  const { precos, fundos: carteiraDeFundos } = base();
  const s = carteiraDeFundos.series[String(cnpj).replace(/\D/g, '')];
  if (!s) return null;

  const curva = [];
  for (let k = 0; k < s.c.length; k++) {
    if (s.c[k] != null) curva.push({ dt: precos.datas[s.i + k], valor: s.c[k] });
  }
  return curva.length ? curva : null;
}

export function baseDisponivel() {
  const { precos } = base();
  return Boolean(precos.datas?.length);
}

export function catalogo() {
  const { precos, proventos, setores } = base();
  // Papel que entrou na base só pela estreia recente ou pela liquidez de agora (`soPlataforma`, 23/11/2026)
  // tem página na plataforma, mas não entra no catálogo: série curta trunca a simulação inteira.
  const soPlataforma = new Set(precos.soPlataforma || []);
  const acoes = Object.entries(precos.series).filter(([ticker]) => !soPlataforma.has(ticker)).map(([ticker, s]) => {
    let ultimo = s.c.length - 1;
    while (ultimo >= 0 && s.c[ultimo] == null) ultimo--;
    return {
      ticker,
      desde: precos.datas[s.i],
      preco: s.c[ultimo] ?? 0,
      temProventos: Boolean(proventos.series[ticker]?.d?.length),
      // Ticker antigo cujo histórico foi emendado neste. Quem simula AXIA3
      // desde 2020 está olhando Eletrobras na maior parte do período.
      herdouDe: precos.herdados?.[ticker] || null,
      setor: setores.porTicker?.[ticker] || null,
      // Subsetor e segmento são do emissor; o porTicker só guarda o primeiro nível.
      ...niveisDoEmissor(setores, ticker, setores.porTicker?.[ticker]),
    };
  });

  const posFixado = serieDoCdi();
  if (posFixado) {
    const primeiro = posFixado.findIndex((v) => v != null);
    acoes.push({
      ticker: TICKER_POS_FIXADO,
      desde: precos.datas[primeiro],
      preco: posFixado[posFixado.length - 1] ?? 0,
      temProventos: false,
      sintetico: 'CDI do Banco Central, proxy de ETF de LFT (LFTS11, POSB11, LFTB11).',
    });
  }

  return acoes.sort((a, b) => a.ticker.localeCompare(b.ticker));
}

function fichaDoEmissor(setores, ticker) {
  const m = String(ticker).match(/^([A-Z0-9]{3}[A-Z])\d/);
  return m ? setores.setores?.[m[1]] || null : null;
}

/**
 * Subsetor e segmento da ficha da B3 só quando o setor do papel é o dela. A XP é "Não
 * Classificados" na B3 e Financeiro pela tabela dos BDR: juntar os dois daria Financeiro com
 * subsetor "Não Classificado".
 */
function niveisDoEmissor(setores, ticker, setor) {
  const ficha = fichaDoEmissor(setores, ticker);
  const vale = ficha && (!setor || ficha.setor === setor);
  return { subsetor: vale ? ficha.subsetor || null : null, segmento: vale ? ficha.segmento || null : null };
}

/**
 * Carteira teórica dos índices de referência, com o setor da B3 em cada papel.
 *
 * O setor é resolvido aqui, e não no coletor, porque as duas bases envelhecem em ritmos
 * diferentes: o índice muda todo dia, o setor uma vez por semana. Papel do índice fora da base de
 * preços (há BDR do BDRX nessa situação) ainda tem setor pelo emissor; BDR sem ficha fica sem
 * setor e a tela o mostra como não classificado.
 */
export function indicesDeReferencia() {
  const { setores, indices: arquivo } = base();
  const saida = {};
  for (const [codigo, ind] of Object.entries(arquivo.indices || {})) {
    saida[codigo] = {
      codigo,
      nome: ind.nome,
      data: ind.data,
      papeis: (ind.papeis || []).map((p) => {
        const setor = setores.porTicker?.[p.ticker] || fichaDoEmissor(setores, p.ticker)?.setor || null;
        return {
          ticker: p.ticker,
          nome: p.nome,
          peso: p.peso,
          setor,
          subsetor: niveisDoEmissor(setores, p.ticker, setor).subsetor,
        };
      }),
    };
  }
  return saida;
}

export function calendario() {
  return base().precos.datas;
}

/**
 * Renda fixa pós-fixada, como se fosse um papel.
 *
 * LFTS11, POSB11 e LFTB11 são ETFs de LFT e seguem a Selic, mas nenhum deles
 * está no COTAHIST: a B3 publica ETF de renda fixa fora da série de ações
 * (conferido papel por papel no arquivo de 2026). O que existe de graça e com
 * histórico completo é a série do CDI no Banco Central.
 *
 * Virar preço em vez de virar caso especial é o que faz o resto do motor
 * funcionar sem saber da diferença: rebalanceamento, otimizador e métricas
 * tratam isso como qualquer outro ativo.
 *
 * É proxy, não o ETF. Falta a taxa de administração (0,20% ao ano no LFTS11) e
 * o resíduo entre a LFT e o CDI. A tela carimba isso.
 */
export const TICKER_POS_FIXADO = 'RENDAFIXA';

function serieDoCdi() {
  const { precos, cdi } = base();
  const taxa = new Map(cdi.d.map((d, i) => [d, cdi.t[i]]));
  if (!taxa.size) return null;

  const saida = new Array(precos.datas.length).fill(null);
  let fator = 1;
  let comecou = false;

  for (let i = 0; i < precos.datas.length; i++) {
    const doDia = taxa.get(precos.datas[i]);
    if (doDia == null && !comecou) continue;
    if (comecou) fator *= 1 + (doDia ?? 0);
    comecou = true;
    saida[i] = Number((100 * fator).toFixed(6));
  }

  return comecou ? saida : null;
}

/** Preços do papel alinhados ao calendário global, com null onde não há. */
function serieAlinhada(ticker) {
  const { precos } = base();
  const nome = String(ticker).toUpperCase();
  if (nome === TICKER_POS_FIXADO) return serieDoCdi();

  const s = precos.series[nome];
  if (!s) return null;

  const saida = new Array(precos.datas.length).fill(null);
  for (let k = 0; k < s.c.length; k++) saida[s.i + k] = s.c[k];
  return saida;
}

/**
 * Provento por ação em cada índice do calendário, pela data com, na escala de hoje.
 *
 * O Fundamentus guarda o provento na escala de ações da data com, e a quantidade
 * da simulação sai do preço ajustado, que está na escala de hoje. Sem o fator,
 * todo provento anterior a um evento entrava multiplicado por ele: com a base de
 * eventos completa (14/11/2026), a CMIG4 de 2020 a 2026 creditava R$ 160 mil de
 * dividendos onde o certo é R$ 111 mil. A conta é a do `naEscalaDeHoje` do
 * `_ativo-servico.js`: as razões dos eventos com data igual ou posterior à data com.
 */
function proventosAlinhados(ticker) {
  const { precos, proventos, eventos } = base();
  const saida = new Array(precos.datas.length).fill(0);
  const s = proventos.series[String(ticker).toUpperCase()];
  if (!s) return saida;

  const lista = eventos.series?.[String(ticker).toUpperCase()] || [];
  const indice = new Map(precos.datas.map((d, i) => [d, i]));
  for (let k = 0; k < s.d.length; k++) {
    const i = indice.get(s.d[k]);
    if (i == null) continue;
    let fator = 1;
    for (const e of lista) if (s.d[k] <= e.dt) fator *= e.razao;
    saida[i] += s.v[k] * fator;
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

/**
 * Salto grande que sobrou depois de aplicar os eventos oficiais.
 *
 * Serve só para avisar, nunca para corrigir: papel com salto inexplicado tem
 * histórico que o backtest não sabe ler.
 */
const SALTO_INEXPLICADO = 0.45;

/** Os rótulos da B3 vêm em caixa alta e abreviados. Em tela, por extenso. */
const NOME_DA_DISTRIBUICAO = {
  'REST CAP ACOES': 'restituição de capital em ações',
  'RESG TOTAL RV': 'resgate total',
  'CIS RED CAP': 'cisão com redução de capital',
  CISAO: 'cisão',
  INCORPORACAO: 'incorporação',
};

/**
 * Abaixo disto a cotação não descreve mais o valor do papel.
 *
 * A B3 cota em duas casas e o mínimo é R$ 0,01. Uma ação que vale menos que um
 * centavo fica presa no piso: o PDGR3 passou meses em R$ 0,01 e, ao sair, foi a
 * R$ 1,12 num dia. Não foi grupamento (a quantidade negociada nem mudou) nem
 * valorização de 11.100%: foi a grade de preço deixando de conseguir
 * representar o ativo. Backtest com esse papel não significa nada.
 */
const PISO_DE_PRECO = 0.10;

/**
 * Traz a série para a escala de hoje usando a lista oficial da B3.
 *
 * O `dt` do evento é a data-limite: último pregão em que o papel negocia na
 * escala antiga. Tudo até ali é multiplicado pela razão, o que preserva o
 * retorno e mata o salto.
 */
export function ajustarEventos(serie, ticker, proventosDoPapel, referencia) {
  const { precos, eventos: oficiais } = base();
  const datas = precos.datas;
  const ajustada = [...serie];
  const eventos = [];

  for (const evento of oficiais.series?.[String(ticker).toUpperCase()] || []) {
    // Índice do último pregão com a escala antiga. Busca o dia igual ou anterior
    // à data-limite, porque ela pode cair em pregão sem negócio no papel.
    let corte = -1;
    for (let i = 0; i < datas.length && datas[i] <= evento.dt; i++) corte = i;
    if (corte < 0) continue;

    for (let k = 0; k <= corte; k++) {
      if (ajustada[k] != null) ajustada[k] = Number((ajustada[k] * evento.razao).toFixed(6));
    }
    eventos.push({ indice: corte + 1, descricao: evento.descricao });
  }

  return { serie: ajustada, eventos, restantes: saltosRestantes(ajustada, proventosDoPapel, referencia) };
}

/**
 * Salto que os eventos oficiais não explicam.
 *
 * Não corrige: 476 dos 925 papéis não têm ficha no proxy da B3, e adivinhar
 * neles foi exatamente o que produziu 213 eventos inventados contra 190 certos.
 * Quem decide o que fazer com o papel é a simulação, com o aviso na mão.
 */
function saltosRestantes(serie, proventosDoPapel, referencia) {
  const achados = [];
  let anterior = null;
  let iAnterior = -1;

  for (let i = 0; i < serie.length; i++) {
    const atual = serie[i];
    if (atual == null) continue;

    if (anterior != null && Math.abs(atual / anterior - 1) >= SALTO_INEXPLICADO) {
      // Descontar o índice separa evento de dia de mercado: sem isso o crash da
      // covid entrava na lista em dezenas de papéis.
      let relativa = atual / anterior;
      const refHoje = referencia?.[i];
      const refAntes = referencia?.[iAnterior];
      if (refHoje != null && refAntes != null && refAntes > 0) relativa /= refHoje / refAntes;

      const provento = proventosDoPapel?.[i] ?? 0;
      const quedaDeProvento = provento > 0 && provento / anterior > 0.15;

      if (!quedaDeProvento && Math.abs(relativa - 1) >= SALTO_INEXPLICADO) {
        achados.push({ indice: i, razao: Number(relativa.toFixed(4)) });
      }
    }

    anterior = atual;
    iAnterior = i;
  }

  return achados;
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
 * Retorno total diário de cada papel, já ajustado por evento e com provento
 * reinvestido na data com. É a matéria-prima do otimizador, que precisa de
 * média e covariância e não da carteira montada.
 *
 * @returns {{datas: string[], retornos: Map<string, number[]>}}
 */
export function retornosDiarios(tickers, de, ate) {
  const { precos } = base();
  const datas = precos.datas;
  const indiceRef = serieAlinhada('BOVA11') ?? undefined;

  const ajustadas = new Map();
  let inicio = indiceDesde(datas, de);

  for (const ticker of tickers) {
    const bruta = serieAlinhada(ticker);
    if (!bruta) throw new Error(`Não tenho histórico de ${ticker} na base da B3.`);

    const p = proventosAlinhados(ticker);
    const { serie } = ajustarEventos(bruta, ticker, p, indiceRef);
    ajustadas.set(ticker, { precos: repetirUltimo(serie), proventos: p });

    // Todos partem juntos: papel que estreou depois manda na data de início.
    let primeiro = 0;
    const cheia = ajustadas.get(ticker).precos;
    while (primeiro < cheia.length && cheia[primeiro] == null) primeiro++;
    if (primeiro > inicio) inicio = primeiro;
  }

  const fim = Math.min(indiceDesde(datas, ate), datas.length - 1);
  if (fim <= inicio) throw new Error('O período escolhido não tem pregões suficientes.');

  const retornos = new Map();
  for (const ticker of tickers) {
    const { precos: serie, proventos: p } = ajustadas.get(ticker);
    const linha = [];
    for (let i = inicio + 1; i <= fim; i++) {
      const antes = serie[i - 1];
      linha.push(antes > 0 ? (serie[i] + (p[i] || 0)) / antes - 1 : 0);
    }
    retornos.set(ticker, linha);
  }

  return { datas: datas.slice(inicio + 1, fim + 1), retornos };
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
  const brutas = new Map();
  const prov = new Map();
  const eventosPorPapel = new Map();
  const inexplicados = new Map();

  for (const { ticker } of pesos) {
    const bruta = serieAlinhada(ticker);
    if (!bruta) throw new Error(`Não tenho histórico de ${ticker} na base da B3.`);

    const p = proventosAlinhados(ticker);
    const ajuste = ajustarEventos(bruta, ticker, p, indiceRef);
    brutas.set(ticker, bruta);
    series.set(ticker, repetirUltimo(ajuste.serie));
    prov.set(ticker, p);
    eventosPorPapel.set(ticker, ajuste.eventos);
    inexplicados.set(ticker, ajuste.restantes);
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

  // Recusa em vez de devolver número sem sentido.
  //
  // O teste roda no preço BRUTO, não no ajustado: o grupamento 200:1 do PDGR3
  // multiplica os R$ 0,01 por 200 e some com o sintoma, mas o erro de
  // arredondamento vem junto e vira R$ 1,00 de incerteza sobre R$ 2,00.
  const noPiso = [];
  for (const { ticker } of pesos) {
    const serie = brutas.get(ticker);
    let menor = Infinity;
    for (let i = inicio; i <= fim; i++) if (serie[i] != null && serie[i] < menor) menor = serie[i];
    if (menor < PISO_DE_PRECO) noPiso.push({ ticker, menor });
  }
  if (noPiso.length) {
    const lista = noPiso.map((p) => `${p.ticker} (mínimo de R$ ${p.menor.toFixed(2)})`).join(', ');
    throw new Error(
      `Não dá para simular ${lista}. A B3 cota em duas casas e o mínimo é R$ 0,01, ` +
      'então nesse patamar a variação percentual reflete o arredondamento, não o ativo. ' +
      'Tire esse papel da carteira ou escolha um período em que ele valia mais.',
    );
  }

  // Salto que a lista da B3 não explica, dentro da janela simulada. Vira aviso e
  // não correção: quase metade dos papéis não tem ficha no proxy, e chutar neles
  // foi o que produziu mais evento inventado do que evento certo.
  const { eventos: fichaB3 } = base();

  for (const [ticker, saltos] of inexplicados) {
    const naJanela = saltos.filter((s) => s.indice >= inicio && s.indice <= fim);
    if (!naJanela.length) continue;

    // Um papel bagunçado gera dezenas de saltos. Listar todos vira ruído: basta
    // o maior e a contagem para a pessoa saber que não deve confiar no número.
    const maior = naJanela.reduce((a, b) => (Math.abs(Math.log(b.razao)) > Math.abs(Math.log(a.razao)) ? b : a));
    const variacao = maior.razao > 1 ? `${maior.razao.toFixed(1)}x` : `${((1 - maior.razao) * 100).toFixed(0)}%`;
    const resto = naJanela.length > 1 ? ` (e mais ${naJanela.length - 1} salto${naJanela.length > 2 ? 's' : ''})` : '';
    const quando = datas[maior.indice];

    /*
     * Restituição de capital, cisão e resgate não mudam a escala do preço, mas
     * devolvem valor ao acionista. A Bradespar distribuiu ações da Vale em
     * 16/12/2021 e a BRAP4 caiu 58% num dia: quem tinha o papel recebeu esse
     * valor, e o backtest não credita nada. Dizer "não consta na B3" nesses
     * casos seria falso, e mandaria procurar no lugar errado.
     */
    const perto = (fichaB3.distribuicoes?.[ticker] || []).find((d) => {
      const i = datas.findIndex((x) => x >= d.dt);
      return i >= 0 && Math.abs(i - maior.indice) <= 3;
    });

    avisos.push(
      perto
        ? `${ticker} caiu ${variacao} em ${quando}${resto}, que a B3 registra como ` +
          `${NOME_DA_DISTRIBUICAO[perto.label] || perto.label.toLowerCase()}. O acionista recebeu essa ` +
          'distribuição, mas o backtest ' +
          'não credita o que foi entregue: o retorno desse papel está subestimado.'
        : `${ticker} teve um salto de ${variacao} em ${quando}${resto} que não consta na ` +
          'lista de eventos societários da B3. Se for desdobramento ou grupamento não publicado, ' +
          'o retorno desse papel está errado.',
    );
  }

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
  // Provento por data: alimenta o dividend yield, que existe mesmo quando o
  // reinvestimento está desligado. Quem quer medir renda quer ver quanto o
  // arranjo paga, não só quanto ele valoriza.
  const proventoPorData = [];

  for (let i = inicio; i <= fim; i++) {
    let proventoNoDia = 0;

    if (i > inicio) {
      for (const { ticker } of pesos) {
        const porAcao = prov.get(ticker)[i];
        if (!porAcao) continue;
        const preco = series.get(ticker)[i];
        if (!preco) continue;

        const dinheiro = qtd.get(ticker) * porAcao;
        recebidos.set(ticker, recebidos.get(ticker) + dinheiro);
        proventoNoDia += dinheiro;

        // Só o reinvestimento é opcional. O recebimento sempre aconteceu.
        if (config.comProventos) qtd.set(ticker, qtd.get(ticker) + dinheiro / preco);
      }
    }

    if (proventoNoDia > 0) proventoPorData.push({ dt: datas[i], valor: proventoNoDia });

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
      // Sobre o que foi posto no papel na largada: é o "yield on cost" que
      // interessa a quem monta carteira para viver de renda.
      yieldSobreCusto: (recebidos.get(ticker) / investido.get(ticker)) * 100,
    };
  }).sort((a, b) => b.contribuicao - a.contribuicao);

  for (const { ticker } of pesos) {
    for (const evento of eventosPorPapel.get(ticker)) {
      if (evento.indice >= inicio && evento.indice <= fim) {
        avisos.push(`${ticker}: ${evento.descricao} em ${datas[evento.indice]}. O histórico foi ajustado.`);
      }
    }
  }

  return {
    curva,
    contribuicoes,
    proventos: resumoDeProventos(proventoPorData, capital, curva),
    avisos,
    de: datas[inicio],
    ate: datas[fim],
  };
}

/**
 * Dividend yield da carteira.
 *
 * Duas leituras, porque respondem perguntas diferentes: o yield sobre o custo
 * diz quanto o dinheiro investido lá atrás paga hoje, e o yield sobre o
 * patrimônio diz quanto a carteira paga para quem entrasse agora.
 */
function resumoDeProventos(porData, capital, curva) {
  const total = porData.reduce((soma, p) => soma + p.valor, 0);
  const primeiro = curva[0]?.dt || '';
  const ultimo = curva[curva.length - 1]?.dt || '';
  const patrimonioFinal = curva[curva.length - 1]?.valor || capital;

  const fim = curva[curva.length - 1]?.dt;
  const corte = fim ? new Date(Date.parse(fim) - 365 * 86400000).toISOString().slice(0, 10) : null;
  const ultimos12m = corte
    ? porData.filter((p) => p.dt > corte).reduce((soma, p) => soma + p.valor, 0)
    : total;

  const porAno = new Map();
  for (const p of porData) porAno.set(p.dt.slice(0, 4), (porAno.get(p.dt.slice(0, 4)) ?? 0) + p.valor);

  // Patrimônio no fim de cada ano, para o yield anual não comparar provento de
  // uma carteira grande com o tamanho que ela tinha no começo.
  const patrimonioNoAno = new Map();
  for (const ponto of curva) patrimonioNoAno.set(ponto.dt.slice(0, 4), ponto.valor);

  return {
    total,
    ultimos12m,
    yieldSobreCusto: (ultimos12m / capital) * 100,
    yieldSobrePatrimonio: (ultimos12m / patrimonioFinal) * 100,
    yieldAcumuladoSobreCusto: (total / capital) * 100,
    porAno: [...porAno.entries()].sort().map(([ano, valor]) => ({
      ano,
      valor,
      yield: (valor / (patrimonioNoAno.get(ano) || capital)) * 100,
      // Ano que não começa em janeiro ou não termina em dezembro recebeu
      // provento de parte do calendário só. Comparar com ano cheio engana.
      parcial: ano === primeiro.slice(0, 4) ? !primeiro.endsWith('-01-01') || primeiro > `${ano}-01-05`
        : ano === ultimo.slice(0, 4) ? ultimo < `${ano}-12-25`
        : false,
    })),
  };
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
