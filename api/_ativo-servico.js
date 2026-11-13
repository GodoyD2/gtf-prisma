// Serviço da tela Ativo: uma resposta por modo, a mesma na Vercel e no server.js.
//
// `api/ativo.js` só confere o login e chama `responderAtivo`; o `server.js` chama
// a mesma função sem login, como sempre fez localmente. Antes as duas rotas
// montavam o payload cada uma do seu jeito, e foi assim que uma delas quase
// esqueceu o modo estrito do preço da classe (ver `precoDaClasse`).
//
// Os modos, pela ordem em que são decididos:
//
//   ?ticker=PETR4        a página do papel: o payload de antes + linha do
//                        universo, ficha, grupo setorial, benchmark e preço ajustado
//   ?comparar=A,B,C      até 6 papéis lado a lado (linha, anual e preço ajustado)
//   ?universo=1          todas as linhas em tabela compacta, para a busca avançada
//   ?setores=1           árvore setorial e linhas mínimas das empresas
//   (nada)               acervo, cobertos, busca de todas as empresas e rankings
//
// O universo e as fichas são calculados uma vez por dia por
// `scripts/universo.mjs`; aqui só se lê e recorta. Nenhum indicador é
// recalculado na requisição, senão a tela e o ranking poderiam discordar.
//
// Carga preguiçosa de propósito: o modo sem parâmetro é o da busca e é o mais
// chamado. Ele lê o acervo e o universo e NÃO toca em fichas, fundamentos nem
// na base de preço, que são os módulos pesados do bundle.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { consultarAtivo, listarCobertos, estadoDoAcervo } from './_sellside.js';
import { consultarFundamentos } from './_fundamentos.js';
import * as precosDoBundle from './_precos-ativo.js';
import { emissorNegociado } from './_precos-ativo.js';
import { multiplosDoAtivo } from './_multiplos.js';
import { paresDoSetor } from './_pares.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const fin = Number.isFinite;

/*
 * A base de preço também se rende quando a rodada diária a reescreve.
 *
 * `_precos-ativo.js` guarda o primeiro carregamento para sempre, e com o
 * `server.js` de pé a resposta do papel misturava dias: depois da rodada, a
 * linha do universo trazia a PETR4 a R$ 50,00 e a série, o preço ajustado e o
 * múltiplo continuavam em R$ 47,99. Quando o carimbo (data e tamanho) do
 * arquivo muda, o módulo é importado de novo, numa instância nova com a base do
 * dia; a antiga fica na memória do processo, uma por rodada, o que num servidor
 * de desenvolvimento é aceitável. Em produção `cache/` não existe, cada deploy
 * é processo novo, e vale o módulo do bundle.
 */
let precosAtuais = null;
let carimboDosPrecos = null;
async function precos() {
  let st = null;
  try { st = fs.statSync(path.join(RAIZ, 'cache', 'simulador-precos.json')); } catch { /* produção: sem cache/ */ }
  if (!st) return precosDoBundle;
  const atual = `${st.mtimeMs}|${st.size}`;
  if (!carimboDosPrecos) {
    carimboDosPrecos = atual;
    precosAtuais = precosDoBundle;
  } else if (carimboDosPrecos !== atual) {
    // Especificador montado em tempo de execução, como no teste de fumaça: o rastreador do bundle não o segue.
    const especificador = `${new URL('./_precos-ativo.js', import.meta.url).href}?base=${encodeURIComponent(atual)}`;
    precosAtuais = await import(especificador);
    carimboDosPrecos = atual;
  }
  return precosAtuais;
}
const serieDoAtivo = async (...args) => (await precos()).serieDoAtivo(...args);
const precoDaClasse = async (...args) => (await precos()).precoDaClasse(...args);

// ---------------------------------------------------------------------------
// Leitura: arquivo local primeiro, bundle quando ele não existe (Vercel)
// ---------------------------------------------------------------------------

/*
 * O leitor se rende quando o arquivo muda, como o índice do acervo.
 *
 * `npm run universo` reescreve o arquivo com o servidor de pé; sem conferir o
 * carimbo, a tela continuaria mostrando o ranking de ontem até alguém
 * reiniciar o `server.js`. Um `stat` por requisição é barato. O script grava
 * por renomeação, então nunca se lê um arquivo pela metade.
 */
function criarLeitor(arquivo, doBundle) {
  let valor = null;
  let carimbo = null;
  return async () => {
    const caminho = path.join(RAIZ, 'cache', arquivo);
    let st = null;
    try { st = fs.statSync(caminho); } catch { /* produção: sem cache/ */ }
    if (st) {
      const atual = `${st.mtimeMs}|${st.size}`;
      if (valor && carimbo === atual) return valor;
      try {
        valor = JSON.parse(fs.readFileSync(caminho, 'utf8'));
        carimbo = atual;
        return valor;
      } catch {
        if (valor) return valor;
      }
    }
    if (valor && carimbo === 'bundle') return valor;
    try { valor = await doBundle(); carimbo = 'bundle'; } catch { valor = null; }
    return valor;
  };
}

const lerUniverso = criarLeitor('universo.json', async () => (await import('./_ativo-universo.js')).universo);
const lerFichas = criarLeitor('fichas.json', async () => (await import('./_ativo-fichas.js')).fichas);
const lerEventos = criarLeitor('simulador-eventos.json', async () => (await import('./_ativo-precos.js')).eventos);
const lerProventos = criarLeitor('simulador-proventos.json', async () => (await import('./_ativo-precos.js')).proventos);
const lerCdi = criarLeitor('simulador-cdi.json', async () => (await import('./_ativo-precos.js')).cdi);

const UNIVERSO_VAZIO = { empresas: {}, setores: { arvore: [] }, mercado: { rankings: {}, amplitude: null }, dataPreco: null };
const universo = async () => (await lerUniverso()) || UNIVERSO_VAZIO;
const fichas = async () => (await lerFichas()) || {};

// ---------------------------------------------------------------------------
// Regras compartilhadas com scripts/universo.mjs
//
// Moram aqui, e não no script, porque a página de qualquer papel precisa delas
// na hora da requisição (o universo só guarda a série do papel principal). O
// script importa as mesmas funções: uma regra, dois lugares que a usam.
// ---------------------------------------------------------------------------

/*
 * Ajuste de evento no formato das fichas: [{ ate, fator }].
 *
 * `ate` é a data-limite da B3, o último pregão na escala antiga, e tudo até ela
 * é multiplicado pelo fator. É exatamente a regra do `ajustarEventos` do
 * simulador (desdobramento 2:1 = 0,5; grupamento 10:1 = 10), só que sobre a
 * série com data em vez do calendário global, para servir a qualquer papel. O
 * universo confere as duas contas uma contra a outra a cada rodada.
 */
export function ajustesDoPapel(eventosDoPapel) {
  return (eventosDoPapel || [])
    .filter((e) => e?.dt && fin(e.razao) && e.razao > 0)
    .map((e) => ({ ate: e.dt, fator: e.razao, descricao: e.descricao || null }))
    .sort((a, b) => (a.ate < b.ate ? -1 : a.ate > b.ate ? 1 : 0));
}

/** Série {d, c} trazida para a escala de hoje. */
export function aplicarAjustes(serie, ajustes) {
  const d = serie?.d || [];
  const c = serie?.c || [];
  if (!ajustes?.length) return { d: [...d], c: [...c] };
  const ordem = [...ajustes].sort((a, b) => (a.ate < b.ate ? 1 : -1));
  const saida = new Array(c.length);
  let fator = 1;
  let j = 0;
  // Do fim para o começo: o fator só cresce ao atravessar cada data-limite.
  for (let k = c.length - 1; k >= 0; k--) {
    while (j < ordem.length && d[k] <= ordem[j].ate) { fator *= ordem[j].fator; j++; }
    saida[k] = c[k] == null ? null : Number((c[k] * fator).toFixed(6));
  }
  return { d: [...d], c: saida };
}

/*
 * Provento do Fundamentus, uma linha por pagamento.
 *
 * O coletor junta na mesma data com o que foi declarado junto, e guarda as
 * linhas originais em `.x` quando há mais de uma: a Petrobras declara JCP e
 * dividendo com a mesma data com e paga em dias diferentes. Para a tabela de
 * proventos é a linha original que interessa; para o yield, a soma é a mesma.
 */
export function proventosDoPapel(serie, ticker) {
  const s = serie;
  if (!s?.d?.length) return [];
  const saida = [];
  for (let k = 0; k < s.d.length; k++) {
    const linhas = s.x?.[k] || s.x?.[String(k)];
    if (Array.isArray(linhas) && linhas.length) {
      for (const l of linhas) saida.push({ dataCom: s.d[k], valor: l.v, tipo: l.t ?? null, pagamento: l.p ?? null, ticker });
    } else {
      saida.push({ dataCom: s.d[k], valor: s.v[k], tipo: s.t?.[k] ?? null, pagamento: s.p?.[k] ?? null, ticker });
    }
  }
  return saida.filter((p) => fin(p.valor));
}

/*
 * O que conta como rendimento e o que conta como dinheiro no bolso.
 *
 * Subscrição não é provento: a CEBR3 (2014) e a AMER3 (2016) registram o PREÇO
 * da subscrição na lista, e somá-lo daria yield de dezenas por cento. Sai de
 * tudo. Restituição de capital é dinheiro pago ao acionista e o preço cai junto,
 * então entra no retorno total; mas é devolução do capital, não lucro
 * distribuído, e fica fora do dividend yield, do Bazin e do Gordon, como nas
 * plataformas que a mesa usa de referência.
 */
export const ehDinheiro = (tipo) => !/SUBSCRI/.test(String(tipo || ''));
export const ehRendimento = (tipo) => ehDinheiro(tipo) && !/REST\s*CAP/.test(String(tipo || ''));

/*
 * Provento na escala de hoje, com a MESMA tabela de ajuste do preço.
 *
 * O Fundamentus não ajusta o provento histórico por desdobramento: conferido na
 * VIVT3 (2:1 em abril de 2025), na EGIE3 (bonificação de 40%) e na BBAS3 (2:1
 * em 2024), o valor é o anunciado, na escala de ações da data com. Contra o
 * preço ajustado ele precisa do mesmo fator, senão o yield de antes do evento
 * sai multiplicado. `_indicadores.js` tem a mesma regra; aqui ela é repetida
 * sem a marca `fatorAplicado` só porque a tabela de proventos guarda o fator
 * com outro nome.
 */
export function naEscalaDeHoje(proventos, ajustes) {
  if (!ajustes?.length) return proventos.map((p) => ({ ...p }));
  return proventos.map((p) => {
    let fator = 1;
    for (const a of ajustes) if (p.dataCom <= a.ate) fator *= a.fator;
    return fator === 1 ? { ...p } : { ...p, valor: p.valor * fator, fator };
  });
}

/*
 * Retorno total: provento reinvestido no primeiro pregão EX.
 *
 * Quem tinha o papel no fechamento da data com recebe; o preço cai no pregão
 * seguinte. Então o provento entra no primeiro pregão com data posterior à data
 * com, e a conta do dia é (preço + provento) / preço da véspera. O simulador
 * credita na própria data com, um dia antes da queda: na janela de um ano a
 * diferença some, mas aqui a série também alimenta o retorno de um mês.
 *
 * Não usa o `retornosDiarios` do simulador porque ele credita o provento BRUTO
 * sobre o preço ajustado: provento anterior a desdobramento sai multiplicado
 * pelo inverso do fator (VIVT3 recebe 69% a mais de 2021 a 2026, BBAS3 62%).
 * Aqui o provento chega já na escala de hoje.
 */
export function retornoTotalDe(ajustada, proventosNaEscala) {
  const d = ajustada?.d || [];
  const c = ajustada?.c || [];
  if (!d.length) return { d: [], c: [] };
  const lista = (proventosNaEscala || []).filter((p) => fin(p.valor) && p.dataCom).sort((a, b) => (a.dataCom < b.dataCom ? -1 : 1));
  const saida = new Array(c.length).fill(null);
  let j = 0;
  while (j < lista.length && lista[j].dataCom < d[0]) j++;
  saida[0] = c[0];
  for (let i = 1; i < c.length; i++) {
    let provento = 0;
    while (j < lista.length && lista[j].dataCom < d[i]) { provento += lista[j].valor; j++; }
    const antes = c[i - 1];
    saida[i] = fin(antes) && antes > 0 && fin(c[i]) && fin(saida[i - 1])
      ? saida[i - 1] * ((c[i] + provento) / antes)
      : saida[i - 1];
  }
  return { d: [...d], c: saida.map((x) => (fin(x) ? Number(x.toFixed(6)) : null)) };
}

/** CDI do Banco Central como índice base 100, na convenção de `serieDoCdi` do simulador. */
export function indiceDoCdi(cdi) {
  const d = cdi?.d || [];
  const t = cdi?.t || [];
  const c = [];
  let nivel = 100;
  for (let i = 0; i < d.length; i++) {
    if (i > 0) nivel *= 1 + (fin(t[i]) ? t[i] : 0);
    c.push(Number(nivel.toFixed(6)));
  }
  return { d: [...d], c };
}

/** Valor da série de referência em cada data pedida, repetindo o último conhecido. */
export function alinhar(ref, datas) {
  const saida = new Array(datas.length).fill(null);
  if (!ref?.d?.length) return saida;
  let j = -1;
  for (let i = 0; i < datas.length; i++) {
    while (j + 1 < ref.d.length && ref.d[j + 1] <= datas[i]) j++;
    saida[i] = j >= 0 && fin(ref.c[j]) ? ref.c[j] : (j >= 0 ? saida[i - 1] ?? null : null);
  }
  return saida;
}

/*
 * Número com precisão que ninguém lê, e que pesa no bundle.
 *
 * Razão de ponto flutuante sai com dezessete algarismos; dez significativos
 * são mil vezes mais do que qualquer tela mostra e cortam um terço do arquivo.
 * Inteiro (valor em reais da CVM) passa intacto.
 */
export function comPrecisao(digitos) {
  return (_chave, v) => (typeof v === 'number' && !Number.isInteger(v) && fin(v) ? Number(v.toPrecision(digitos)) : v);
}
const enxugar = (obj, digitos) => JSON.parse(JSON.stringify(obj, comPrecisao(digitos)));

// ---------------------------------------------------------------------------
// Validação
// ---------------------------------------------------------------------------

/*
 * O parâmetro vem da URL e é tratado como hostil.
 *
 * Papel da B3 tem de quatro a sete posições alfanuméricas (PETR, PETR4,
 * TAEE11, ROXO34); qualquer outra coisa é recusada antes de virar chave de
 * busca em mapa. O limite de seis na comparação é o da tela, e sem ele uma URL
 * pediria a base inteira de uma vez.
 */
const TICKER = /^[A-Z0-9]{4,7}$/;
const MAXIMO_COMPARAR = 6;

function lerParametros(query) {
  const q = query || {};
  const texto = (v) => (Array.isArray(v) ? v[0] : v);
  const ligado = (v) => ['1', 'true', 'sim'].includes(String(texto(v) ?? '').toLowerCase());

  const ticker = texto(q.ticker);
  if (ticker != null && String(ticker).trim() !== '') {
    const t = String(ticker).trim().toUpperCase();
    if (!TICKER.test(t)) return { erro: 'Ticker inválido: use de 4 a 7 letras e números, como PETR4.' };
    return { modo: 'ticker', ticker: t };
  }

  const comparar = texto(q.comparar);
  if (comparar != null && String(comparar).trim() !== '') {
    const lista = [...new Set(String(comparar).split(',').map((x) => x.trim().toUpperCase()).filter(Boolean))];
    if (!lista.length) return { erro: 'Informe ao menos um papel para comparar.' };
    if (lista.length > MAXIMO_COMPARAR) return { erro: `Compare no máximo ${MAXIMO_COMPARAR} papéis de uma vez.` };
    const invalido = lista.find((t) => !TICKER.test(t));
    if (invalido) return { erro: `Ticker inválido na comparação: ${invalido.slice(0, 12)}.` };
    return { modo: 'comparar', tickers: lista };
  }

  if (ligado(q.universo)) return { modo: 'universo' };
  if (ligado(q.valor)) return { modo: 'valor' };
  if (ligado(q.setores)) return { modo: 'setores' };
  return { modo: 'inicial' };
}

// ---------------------------------------------------------------------------
// Peças da resposta
// ---------------------------------------------------------------------------

const prefixoDoTicker = (t) => String(t || '').toUpperCase().replace(/\d+$/, '');

/*
 * A linha do universo é chaveada pelo emissor que NEGOCIA (ver
 * `emissorNegociado`): NUFN vira ROXO, BTGH vira BPAC. Papel de BDR ou ETF cujo
 * prefixo colide com o de uma empresa brasileira fica sob o ticker inteiro, e
 * por isso a busca tenta os dois.
 */
function linhaDo(u, ticker) {
  const t = String(ticker || '').toUpperCase();
  const emissor = emissorNegociado(prefixoDoTicker(t));
  const direta = u.empresas?.[t];
  if (direta && (direta.tickers || []).includes(t)) return { chave: t, linha: direta };
  const linha = u.empresas?.[emissor] || null;
  /*
   * Ticker aposentado (ELET6, ODPV3) abre a empresa que ele virou: a série de
   * preço já vem do sucessor por `serieDoAtivo`, e a linha e a ficha precisam
   * ser as mesmas, senão a página mostraria o preço da Axia com a ficha vazia
   * da Eletrobras.
   */
  if (linha?.sucedidaPor && u.empresas?.[linha.sucedidaPor]) return { chave: linha.sucedidaPor, linha: u.empresas[linha.sucedidaPor] };
  return { chave: emissor, linha };
}

/** Nó do grupo setorial da empresa, com as medianas, sem a árvore de filhos. */
function noDoGrupo(u, linha) {
  const g = linha?.grupoSetorial;
  if (!g?.caminho?.length) return null;
  let nos = u.setores?.arvore || [];
  let no = null;
  for (const nome of g.caminho) {
    no = nos.find((x) => x.nome === nome) || null;
    if (!no) return null;
    nos = no.filhos || [];
  }
  if (!no) return null;
  const { filhos, ...resto } = no;
  const prefixos = no.prefixos || coletarPrefixos(no);
  return { ...resto, prefixos };
}

function coletarPrefixos(no) {
  if (no.prefixos) return no.prefixos;
  return (no.filhos || []).flatMap(coletarPrefixos);
}

/*
 * Preço ajustado e retorno total de QUALQUER papel da base.
 *
 * O universo só guarda o papel principal de cada empresa; a página de PETR3,
 * de um FII ou de um papel fora do universo precisa da série do papel pedido.
 * Os eventos e os proventos vêm das mesmas bases que o universo usa.
 */
async function precoAjustadoDe(serie, u) {
  if (!serie?.ticker || !serie.d?.length) return null;
  const eventos = await lerEventos();
  const ajustes = ajustesDoPapel(eventos?.series?.[serie.ticker]);
  const ajustada = aplicarAjustes(serie, ajustes);
  /*
   * O Fundamentus só cobre ação brasileira: para BDR, ETF e FII, ausente ali é
   * "não sei", não "não pagou". Sem a série, o retorno total desses fica nulo
   * em vez de sair igual ao de preço, que diria que o papel não distribuiu
   * nada. Ação e unit sem série foram consultadas e não pagaram.
   */
  const base = await lerProventos();
  const doPapel = base?.series?.[serie.ticker];
  const tipo = u?.papeis?.[serie.ticker]?.tipo || null;
  const coberto = tipo === 'acao' || tipo === 'unit';
  let total = null;
  if (doPapel || coberto) {
    const lista = naEscalaDeHoje(proventosDoPapel(doPapel, serie.ticker), ajustes).filter((p) => ehDinheiro(p.tipo));
    total = retornoTotalDe(ajustada, lista).c;
  }
  return { ticker: serie.ticker, d: ajustada.d, c: ajustada.c, total, ajustes };
}

/** Ibovespa (BOVA11 ajustado) e CDI nas datas do papel, para o gráfico comparar sem reamostrar. */
async function benchNoCalendario(datas) {
  if (!datas?.length) return null;
  const bova = await serieDoAtivo('BOVA11', { estrito: true });
  const eventos = await lerEventos();
  const ibov = aplicarAjustes(bova, ajustesDoPapel(eventos?.series?.BOVA11));
  const cdi = indiceDoCdi(await lerCdi());
  return {
    ibov: alinhar(ibov, datas),
    cdi: alinhar(cdi, datas),
    // Níveis, não retornos: o gráfico divide pelo valor da data em que começa.
    fontes: { ibov: 'BOVA11 (COTAHIST, ajustado por evento)', cdi: 'CDI diário do Banco Central, índice base 100 no primeiro dia da base' },
  };
}

/** Payload que a página já consumia antes do universo existir. */
async function payloadDoPapel(ticker, sucessor = null) {
  const serie = await serieDoAtivo(ticker);
  /*
   * Preço, ações, setor e CVM seguem o emissor que NEGOCIA.
   *
   * O acervo resolve o nome contra o catálogo da B3 e às vezes acerta outra
   * empresa: "Nubank" casa com a Nu Financeira, e os relatórios são da Nu
   * Holdings, que negocia como ROXO34. `emissorNegociado` desfaz isso num lugar
   * só, senão cada consulta remendaria o prefixo do seu jeito.
   *
   * Ticker aposentado vai além: a série de ELET6 já vem da AXIA3 pela tabela
   * de sucessão, e sem seguir o sucessor aqui a mesma resposta traria o preço
   * da Axia com "sem demonstrações" da Eletrobras. Os relatórios continuam os
   * do ticker pedido, porque é deles que a página fala.
   */
  const emissor = sucessor || emissorNegociado(prefixoDoTicker(ticker));
  const fundamentos = await consultarFundamentos(emissor);
  const multiplos = await multiplosDoAtivo({
    prefixo: emissor,
    ticker: serie.ticker, preco: serie.c[serie.c.length - 1], fundamentos, precoDe: precoDaClasse,
  });
  return {
    serie,
    emissor,
    corpo: {
      multiplos,
      acervo: await estadoDoAcervo(),
      // A série entra na consulta para o preço-alvo fora de escala ser marcado.
      ativo: await consultarAtivo(ticker, { serie }),
      fundamentos,
      precos: serie,
      pares: await paresDoSetor(emissor),
    },
  };
}

/*
 * Um P/L por empresa na mesma resposta.
 *
 * `multiplosDoAtivo` e `paresDoSetor` são anteriores ao universo e somam o
 * lucro consolidado dos quatro últimos trimestres sobre o PL total, enquanto a
 * linha do universo segue o contrato: lucro dos controladores, quatro
 * trimestres SEGUIDOS, PL menos minoritários. Na mesma resposta a Equatorial
 * saía com P/L de 28,25 no bloco de múltiplos e na tabela de pares contra 52,10
 * na linha; a Metalúrgica Gerdau com 6,27 contra 17,92; e 40 das 213 empresas
 * divergiam mais de 5%. A tela mostrava um número, e a mediana setorial, o
 * raio-X e os rankings usavam o outro. Quando a empresa tem linha no universo,
 * o bloco de múltiplos e cada par passam a ler dela; sem linha (papel fora do
 * universo), fica o cálculo de antes, marcado em `fonte`.
 */
function multiplosDaLinha(multiplos, linha) {
  if (!multiplos || !linha?.indicadores) return multiplos ? { ...multiplos, fonte: 'multiplosDoAtivo' } : multiplos;
  const i = linha.indicadores;
  return {
    ...multiplos,
    fonte: 'universo',
    valorDeMercado: linha.valorDeMercado ?? multiplos.valorDeMercado,
    mercadoAproximado: !!linha.mercadoAproximado,
    baseDoMultiplo: linha.baseIndicadores?.tipo || multiplos.baseDoMultiplo,
    periodoBase: linha.baseIndicadores?.fim || multiplos.periodoBase,
    baseDoLucro: linha.baseDoLucro || null,
    lucro12m: i.lucro12m ?? null,
    patrimonio: i.patrimonio ?? null,
    pl: i.pl ?? null,
    pvp: i.pvp ?? null,
    ebitda: i.ebitda12m ?? null,
    dividaLiquida: i.dividaLiquida ?? null,
    ev: i.ev ?? null,
    evEbitda: i.evEbitda ?? null,
    lucroDistorcido: linha.distorcoes?.lucro || null,
    ebitDistorcido: linha.distorcoes?.ebit || null,
  };
}

const medianaDe = (v) => {
  const o = v.filter(fin).sort((a, b) => a - b);
  if (!o.length) return null;
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};

function paresDaLinha(pares, u) {
  if (!pares?.pares?.length) return pares;
  const lista = pares.pares.map((par) => {
    const { linha } = linhaDo(u, par.ticker || par.prefixo);
    if (!linha?.indicadores) return { ...par, fonte: 'multiplosDoAtivo' };
    const i = linha.indicadores;
    return {
      ...par,
      fonte: 'universo',
      valorDeMercado: linha.valorDeMercado ?? par.valorDeMercado,
      pl: i.pl ?? null,
      pvp: i.pvp ?? null,
      evEbitda: i.evEbitda ?? null,
      distorcido: !!(linha.distorcoes?.lucro || linha.distorcoes?.ebit),
    };
  });
  return {
    ...pares,
    pares: lista,
    mediana: {
      ...pares.mediana,
      pl: medianaDe(lista.map((p) => p.pl)),
      pvp: medianaDe(lista.map((p) => p.pvp)),
      evEbitda: medianaDe(lista.map((p) => p.evEbitda)),
    },
  };
}

async function respostaDoTicker(ticker) {
  const u = await universo();
  const { chave, linha } = linhaDo(u, ticker);
  const pedida = u.empresas?.[emissorNegociado(prefixoDoTicker(ticker))];
  const { serie, corpo } = await payloadDoPapel(ticker, pedida?.sucedidaPor && linha ? chave : null);
  const ficha = linha ? (await fichas())[chave] || null : null;
  corpo.multiplos = multiplosDaLinha(corpo.multiplos, linha);
  corpo.pares = paresDaLinha(corpo.pares, u);
  return {
    ...corpo,
    dataPreco: u.dataPreco || null,
    universoGeradoEm: u.geradoEm || null,
    linha,
    ficha,
    setor: noDoGrupo(u, linha),
    bench: await benchNoCalendario(serie.d),
    precoAjustado: await precoAjustadoDe(serie, u),
  };
}

async function respostaDaComparacao(tickers) {
  const u = await universo();
  const todas = await fichas();
  const itens = [];
  for (const pedido of tickers) {
    const serie = await serieDoAtivo(pedido);
    const { chave, linha } = linhaDo(u, pedido);
    itens.push({
      pedido,
      ticker: serie.ticker,
      prefixo: chave,
      encontrado: !!(linha || serie.ticker),
      linha,
      anual: todas[chave]?.historico?.anual || [],
      precoAjustado: await precoAjustadoDe(serie, u),
    });
  }
  return { dataPreco: u.dataPreco || null, universoGeradoEm: u.geradoEm || null, itens };
}

/*
 * Tabela compacta: cabeçalho uma vez, linhas como vetor.
 *
 * São quase quinhentas linhas e mais de oitenta colunas; como objeto, cada nome
 * de campo se repetiria quinhentas vezes. Seis algarismos significativos bastam
 * para filtrar e ordenar, e a página do papel mostra o número inteiro. Linha de
 * ticker aposentado fica fora, como na busca.
 */
const COLUNAS = [
  ['p', (l) => l.prefixo], ['t', (l) => l.ticker], ['n', (l) => l.nome], ['tipo', (l) => l.tipo],
  ['setor', (l) => l.setor], ['subsetor', (l) => l.subsetor], ['segmento', (l) => l.segmento],
  ['financeira', (l) => l.financeira], ['preco', (l) => l.preco], ['dataPreco', (l) => l.dataPreco],
  ['liquidez', (l) => l.liquidez], ['vm', (l) => l.valorDeMercado],
  ...['dy', 'pl', 'pvp', 'evEbitda', 'evEbit', 'pEbitda', 'pEbit', 'psr', 'pAtivo', 'pCapGiro', 'pAtivoCircLiq',
    'lpa', 'vpa', 'peg', 'ev', 'dividaLiquida', 'divLiqPl', 'divLiqEbitda', 'divLiqEbit', 'plAtivos',
    'passivosAtivos', 'liquidezCorrente', 'margemBruta', 'margemEbitda', 'margemEbit', 'margemLiquida',
    'roe', 'roa', 'roic', 'giroAtivos', 'cagrReceita5', 'cagrLucro5', 'payout', 'proventos12m',
    'receita12m', 'ebitda12m', 'ebit12m', 'lucro12m', 'patrimonio', 'ativoTotal']
    .map((c) => [c, (l) => l.indicadores?.[c] ?? null]),
  ...['d1', 'm1', 'm3', 'm6', 'ytd', 'a1', 'a2', 'a5'].map((c) => [c, (l) => l.retornos?.[c] ?? null]),
  ['a1Total', (l) => l.retornosTotais?.a1 ?? null],
  ...['vol1a', 'beta1a', 'drawdownMax5a', 'drawdownAtual', 'distMax52', 'acimaMm200'].map((c) => [c, (l) => l.risco?.[c] ?? null]),
  ['piotroski', (l) => l.scores?.piotroski ?? null], ['piotroskiMax', (l) => l.scores?.piotroskiMax ?? null],
  ['altman', (l) => l.scores?.altman ?? null], ['altmanZona', (l) => l.scores?.altmanZona ?? null],
  ['ey', (l) => l.scores?.ey ?? null], ['roicG', (l) => l.scores?.roicG ?? null], ['magicRank', (l) => l.scores?.magicRank ?? null],
  ...['valor', 'qualidade', 'crescimento', 'dividendos', 'momento', 'risco'].map((c) => [`fator${c[0].toUpperCase()}${c.slice(1)}`, (l) => l.fatores?.[c] ?? null]),
  ['casas', (l) => l.research?.casas ?? null], ['alvoMediano', (l) => l.research?.alvoMediano ?? null],
  ['upside', (l) => l.research?.upside ?? null],
  ['temFundamentos', (l) => !!l.temFundamentos], ['temResearch', (l) => !!l.temResearch],
];

async function respostaDoUniverso() {
  const u = await universo();
  const linhas = Object.values(u.empresas || {}).filter((l) => !l.sucedidaPor).map((l) => COLUNAS.map(([, f]) => f(l)));
  return enxugar({
    dataPreco: u.dataPreco || null,
    geradoEm: u.geradoEm || null,
    criterios: u.mercado?.criterios || null,
    campos: COLUNAS.map(([nome]) => nome),
    linhas,
  }, 6);
}

/*
 * Valor contra a própria história (tela #/valor): toda empresa com demonstrações da CVM, com o
 * bloco `valor` do universo (api/_valor.js) e os indicadores que as regras usam. As regras
 * (corte, régua, exclusões, liquidez mínima) são aplicadas na tela por app/js/valor-regras.js.
 */
async function respostaDoValor() {
  const u = await universo();
  const empresas = [];
  for (const l of Object.values(u.empresas || {})) {
    if (l.sucedidaPor || !l.temFundamentos || !(l.tipo === 'acao' || l.tipo === 'unit')) continue;
    const i = l.indicadores || {};
    empresas.push({
      prefixo: l.prefixo, ticker: l.ticker, nome: l.nome, tipo: l.tipo,
      setor: l.setor, subsetor: l.subsetor, segmento: l.segmento, financeira: !!l.financeira,
      preco: l.preco, liquidez: l.liquidez, valorDeMercado: l.valorDeMercado,
      pl: i.pl ?? null, pvp: i.pvp ?? null, evEbitda: i.evEbitda ?? null, roe: i.roe ?? null,
      lucro12m: i.lucro12m ?? null, divLiqEbitda: i.divLiqEbitda ?? null,
      distorcaoLucro: l.distorcoes?.lucro ?? null,
      dy: i.dy ?? null, margemLiquida: i.margemLiquida ?? null,
      casas: l.research?.casas ?? 0, upside: l.research?.upside ?? null,
      historia: l.valor?.historia || [], proj: l.valor?.proj || [],
      // Sistema de valor: sinais das casas, trimestre, sensibilidade e a leitura dos relatórios.
      sinais: l.valor?.casas || null, trimestre: l.valor?.trimestre || null,
      sensibilidade: l.valor?.sensibilidade || null, analise: l.valor?.analise || null,
      retornos: l.retornos ? { m1: l.retornos.m1 ?? null, m3: l.retornos.m3 ?? null, a1: l.retornos.a1 ?? null } : null,
    });
  }
  return enxugar({
    dataPreco: u.dataPreco || null, geradoEm: u.geradoEm || null,
    mercado: u.valorMercado || null, analises: u.valorAnalises || null, empresas,
  }, 6);
}

async function respostaDosSetores() {
  const u = await universo();
  const empresas = {};
  for (const [p, l] of Object.entries(u.empresas || {})) {
    // Só quem está na árvore: BDR tem setor escrito à mão, mas a B3 não o classifica em subsetor nem segmento.
    if (!l.grupoSetorial) continue;
    const i = l.indicadores || {};
    const r = l.retornos || {};
    empresas[p] = {
      t: l.ticker, n: l.nome, tipo: l.tipo, setor: l.setor, subsetor: l.subsetor, segmento: l.segmento,
      vm: l.valorDeMercado, liquidez: l.liquidez,
      pl: i.pl ?? null, pvp: i.pvp ?? null, evEbitda: i.evEbitda ?? null, dy: i.dy ?? null, roe: i.roe ?? null,
      margemLiquida: i.margemLiquida ?? null, divLiqEbitda: i.divLiqEbitda ?? null,
      d1: r.d1 ?? null, m1: r.m1 ?? null, a1: r.a1 ?? null,
    };
  }
  return enxugar({ dataPreco: u.dataPreco || null, geradoEm: u.geradoEm || null, arvore: u.setores?.arvore || [], semSetor: u.setores?.semSetor || [], empresas }, 6);
}

const obter = (obj, caminho) => String(caminho || '').split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

/*
 * Linhas curtas dos rankings: prefixo, papel, nome e o número que ordenou.
 *
 * O universo guarda só a ordem (lista de prefixos) e, nos critérios, o campo
 * de cada ranking; o número sai da própria linha, então o ranking e a página
 * da empresa não têm como mostrar valores diferentes.
 */
function rankingsResolvidos(u) {
  const r = u.mercado?.rankings || {};
  const campos = u.mercado?.criterios?.rankings || {};
  const saida = {};
  for (const [nome, lista] of Object.entries(r)) {
    saida[nome] = (lista || []).map((p) => {
      const l = u.empresas?.[p];
      const v = l && campos[nome]?.campo ? obter(l, campos[nome].campo) : null;
      /*
       * `d` marca a linha com um trimestre respondendo pelo lucro ou pelo EBIT
       * de doze meses. Os rankings que ordenam por eles já a tiram (ver
       * `semDistorcao` nos critérios); nos outros ela fica, e a marca deixa a
       * tela dizer isso ao lado do número.
       */
      return { p, t: l?.ticker || null, n: l?.nome || '', v: fin(v) ? v : null, d: !!(l?.distorcoes?.lucro || l?.distorcoes?.ebit) };
    });
  }
  return saida;
}

async function respostaInicial() {
  const u = await universo();
  // Linha de ticker aposentado sai da busca: a empresa aparece uma vez, pelo nome de hoje.
  const busca = Object.values(u.empresas || {}).filter((l) => !l.sucedidaPor).map((l) => ({
    p: l.prefixo, t: l.ticker, n: l.nome || '', s: l.setor || null, r: !!l.temResearch, vm: l.valorDeMercado ?? null,
    // O tipo separa, na lista, a empresa brasileira do BDR e do ETF de mesmo nome.
    k: l.tipo || null,
  }));
  return enxugar({
    acervo: await estadoDoAcervo(),
    cobertos: await listarCobertos(),
    busca,
    mercado: {
      rankings: rankingsResolvidos(u),
      amplitude: u.mercado?.amplitude || null,
      criterios: u.mercado?.criterios || null,
    },
    dataPreco: u.dataPreco || null,
    universoGeradoEm: u.geradoEm || null,
  }, 10);
}

/**
 * Resposta de `/api/ativo` para a query da URL.
 * @returns {Promise<{status: number, body: object}>}
 */
/**
 * Setor de uma lista de papéis, para colorir a alocação da carteira.
 *
 * Fica fora da barreira da área de ações de propósito: quem só vê uma carteira
 * (login de cliente) também precisa do setor dos papéis DELA, e a classificação
 * da B3 não é conteúdo restrito. Antes a tela lia o hub inteiro, que exige a
 * área, e nesses logins a rosca saía toda grafite. Devolve só o que foi pedido.
 */
export async function setoresDosPapeis(pedido) {
  const tickers = [...new Set(String(pedido || '').toUpperCase().split(',').map((t) => t.trim()).filter((t) => /^[A-Z0-9]{4,12}$/.test(t)))].slice(0, 300);
  const u = await universo();
  const porTicker = new Map();
  const porEmissor = new Map();
  for (const l of Object.values(u.empresas || {})) {
    if (l.sucedidaPor || !l.ticker) continue;
    if (l.setor) {
      porTicker.set(l.ticker, l.setor);
      if (l.prefixo && !porEmissor.has(l.prefixo)) porEmissor.set(l.prefixo, l.setor);
    } else if (l.tipo === 'etf') porTicker.set(l.ticker, 'ETFs');
  }
  const setores = {};
  for (const t of tickers) {
    // Outra classe da mesma empresa (PETR3) e opção (BEEFJ449) herdam o setor do emissor.
    const achado = porTicker.get(t) || (/^[A-Z0-9]{4}(\d{1,2}|[A-X]\d{2,4})$/.test(t) ? porEmissor.get(t.slice(0, 4)) : null);
    if (achado) setores[t] = achado;
  }
  return { status: 200, body: { setores } };
}

export async function responderAtivo(query) {
  if (['1', 'true', 'sim'].includes(String(query?.relatorios || '').toLowerCase())) {
    const { buscarRelatorios } = await import('./_research.js');
    return buscarRelatorios(query);
  }
  const q = lerParametros(query);
  if (q.erro) return { status: 400, body: { erro: q.erro } };
  if (q.modo === 'ticker') return { status: 200, body: await respostaDoTicker(q.ticker) };
  if (q.modo === 'comparar') return { status: 200, body: await respostaDaComparacao(q.tickers) };
  if (q.modo === 'universo') return { status: 200, body: await respostaDoUniverso() };
  if (q.modo === 'valor') return { status: 200, body: await respostaDoValor() };
  if (q.modo === 'setores') return { status: 200, body: await respostaDosSetores() };
  return { status: 200, body: await respostaInicial() };
}
