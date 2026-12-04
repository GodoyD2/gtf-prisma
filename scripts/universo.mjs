// Universo de ações e fichas: o cálculo diário que alimenta a plataforma de ações.
//
//   npm run universo
//
// Gera `cache/universo.json` (uma linha por empresa, a árvore setorial e os
// rankings) e `cache/fichas.json` (o que só a página da empresa usa: histórico,
// múltiplos no tempo, proventos, valuation, raio-X e scores completos). A API
// só lê e recorta os dois; nenhum indicador é recalculado na requisição, senão a
// página e o ranking poderiam dizer coisas diferentes sobre o mesmo P/L.
//
// Não há regra nova aqui. Cada número passa pelo módulo que já o decide:
// preço por `serieDoAtivo`, valor de mercado e EV pelas recusas de
// `multiplosDoAtivo`, demonstrações por `consultarFundamentos`, consenso por
// `consultarAtivo`, evento societário por `ajustarEventos` do simulador e toda
// fórmula por `api/_indicadores.js`. Este script só decide QUEM entra, em qual
// grupo, e junta.
//
// Roda no Mac (lê `cache/`), uma vez por dia, depois dos coletores. Em produção
// os dois arquivos entram pelo bundle (`npm run publicar:ativo`).

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

import { serieDoAtivo, precoDaClasse, emissorNegociado } from '../api/_precos-ativo.js';
import { consultarFundamentos } from '../api/_fundamentos.js';
import { indicadoresDoBdr, projecaoComPreco, dyDoBdr, cambioBcb, ateA } from './bdrs-sec.mjs';
import { multiplosDoAtivo } from '../api/_multiplos.js';
import { listarCobertos, consultarAtivo, listaDaEmpresa } from '../api/_sellside.js';
import { valorDaEmpresa } from '../api/_valor.js';
import { sinaisDasCasas, trimestreRecente, sensibilidade } from '../api/_valor-sinais.js';
import { ajustarEventos } from '../api/_simulador.js';
import { contagensDaCvm, acoesNoTempo, ANTECESSOR_COM_OUTRO_CNPJ, chaveCnpj } from './_acoes-no-tempo.mjs';
import {
  indicadoresDaEmpresa, historicoDeIndicadores, multiplosNoTempo, desempenho, piotroski, altmanZ,
  formulaMagica, rankingFormulaMagica, valuation, percentis, fatores, raioX, valoresParaFatores, menosMeses,
  CAMPOS_DE_PERCENTIL, PREMISSA_MULTIPLOS_NO_TEMPO, PREMISSAS_VALUATION, ALIQUOTA_ROIC, DEFINICOES, ROIC_GREENBLATT_MAXIMO,
} from '../api/_indicadores.js';
import {
  ajustesDoPapel, aplicarAjustes, proventosDoPapel, naEscalaDeHoje, ehDinheiro, ehRendimento,
  retornoTotalDe, indiceDoCdi, comPrecisao,
} from '../api/_ativo-servico.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(RAIZ, 'cache');
const SAIDA_UNIVERSO = path.join(CACHE, 'universo.json');
const SAIDA_FICHAS = path.join(CACHE, 'fichas.json');

/*
 * Ranking só com liquidez de verdade.
 *
 * O maior dividend yield da bolsa, sem corte, é quase sempre um papel que
 * negocia R$ 20 mil por dia e cujo último negócio foi há uma semana: número
 * certo e inútil para quem vai montar posição. R$ 1 milhão por dia na média de
 * dois meses (42 pregões, contando como zero o dia sem negócio) é o piso a
 * partir do qual a mesa consegue operar sem mover o preço. Vale para TODOS os
 * rankings e para a Fórmula Mágica; percentil e setor usam o universo inteiro,
 * porque ali a pergunta é "onde a empresa está", não "o que dá para comprar".
 */
const LIQUIDEZ_MINIMA = 1_000_000;
const TAMANHO_DO_RANKING = 20;
// Um preço-alvo só não é consenso: o potencial do ranking exige três casas.
const CASAS_MINIMAS_UPSIDE = 3;
// Mesmo corte do `_pares.js`: grupo com menos de três não é comparação.
const MINIMO_DO_GRUPO = 3;
const TIPOS_DE_EMPRESA = new Set(['acao', 'unit']);
/*
 * Classe sem cotação menor que isto do capital não torna o valor de mercado aproximado.
 *
 * A Vale tem 12 PN (a golden share da União) contra 4,4 bi de ON, e a Copel uma
 * PN só. Sem preço para a PN, `multiplosDoAtivo` cai na paridade e marca o valor
 * como aproximado, e as duas saíam com o aviso de que "uma classe sem cotação
 * entrou pela paridade" por R$ 849 em R$ 301 bi. Abaixo de 0,1% do capital o
 * erro possível da paridade é menor que o arredondamento do próprio número.
 */
const CLASSE_DESPREZIVEL = 0.001;
/*
 * Utilidade pública fora da Fórmula Mágica, como no livro: Greenblatt tira
 * financeira e utilidade pública. Aqui não é só tradição: saneamento, energia e
 * gás guardam o ativo que gera o EBIT em intangível de concessão e ativo de
 * contrato, que o capital empregado (capital de giro mais imobilizado) não vê,
 * e a Sanepar saía com retorno de 469% e a Sabesp com 1.134%. Rodovia é a mesma
 * concessão com outro setor na B3: a Motiva ficava com 145% e em 21º lugar, a
 * Ecorodovias com 530%. Retorno alto de quem tem pouco ativo de verdade
 * (software, agência de viagem, plano odontológico) fica: é o que o livro procura.
 */
const SETORES_FORA_DA_MAGICA = new Set(['Utilidade Pública']);
const SEGMENTOS_FORA_DA_MAGICA = new Set(['Exploração de Rodovias']);
const TIPOS_DO_UNIVERSO = new Set(['acao', 'unit', 'bdr', 'etf']);

const fin = Number.isFinite;
const agora = () => Date.now();

function ler(nome, vazio = null) {
  try { return JSON.parse(fs.readFileSync(path.join(CACHE, nome), 'utf8')); } catch { return vazio; }
}

/** Grava por renomeação: quem lê (o servidor de pé) nunca pega o arquivo pela metade. */
function gravar(arquivo, dados) {
  const texto = JSON.stringify(dados, comPrecisao(10));
  const parcial = `${arquivo}.parcial`;
  fs.writeFileSync(parcial, texto);
  fs.renameSync(parcial, arquivo);
  return Buffer.byteLength(texto);
}

const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

// ---------------------------------------------------------------------------
// Que papel é este: ação, unit, BDR, ETF ou fundo
// ---------------------------------------------------------------------------

/*
 * A terminação do ticker não basta para separar unit, ETF e fundo.
 *
 * Todos terminam em 11. O catálogo da B3 separa a unit (o prefixo é de um
 * emissor), mas ETF e FII ficam os dois de fora dele. Quem distingue é o
 * próprio COTAHIST, no código BDI de cada negócio: 02 com especificação UNT é
 * unit, 12 é FII, 13 é Fiagro, 14 é "certificado", que é onde a B3 põe o ETF e
 * também FIP, FI-Infra e fundo de cotas, e 22 é bônus de subscrição (o BEEF11
 * da Minerva entrava como unit pelo prefixo). Dentro do 14 o nome resumido do
 * papel separa o fundo do ETF ("FIP PERFIN", "FI ITAUINFRA", "SUNO FIC FI"),
 * e o que não se declara fundo fica como ETF. É heurística de nome e está
 * dita: um FI-Infra de nome comercial ("SPARTA CDII") passa como ETF, e o
 * custo disso é só o rótulo, porque ETF entra com preço e retorno apenas.
 *
 * O arquivo do ano tem 700 MB descompactado, mas a leitura para assim que todo
 * papel pedido apareceu, o que na prática é o primeiro pregão do ano. E a
 * classificação da rodada anterior é reaproveitada: FII não vira ação.
 */
const FUNDO_LISTADO = /^(FII|FIP|FIAGRO|FIRF|FIDC)\b|\b(FIC|FI)\b|INFRA|FIAGRO/;

function abrirZip(arquivo) {
  // Mesmo leitor do `simulador-cotahist.mjs`: o ZIP tem uma entrada só, e o
  // cabeçalho local diz onde começa o fluxo comprimido.
  const fd = fs.openSync(arquivo, 'r');
  const cabecalho = Buffer.alloc(30);
  fs.readSync(fd, cabecalho, 0, 30, 0);
  fs.closeSync(fd);
  if (cabecalho.readUInt32LE(0) !== 0x04034b50) throw new Error(`${path.basename(arquivo)} não parece um ZIP.`);
  const metodo = cabecalho.readUInt16LE(8);
  const inicio = 30 + cabecalho.readUInt16LE(26) + cabecalho.readUInt16LE(28);
  const bruto = fs.createReadStream(arquivo, { start: inicio });
  const fluxo = metodo === 0 ? bruto : bruto.pipe(zlib.createInflateRaw());
  return { fluxo, fechar: () => { bruto.destroy(); if (fluxo !== bruto) fluxo.destroy(); } };
}

async function codigosDaB3(tickers, anos) {
  const faltam = new Set(tickers);
  const achados = {};
  for (const ano of anos) {
    if (!faltam.size) break;
    const arquivo = path.join(CACHE, `COTAHIST_A${ano}.ZIP`);
    if (!fs.existsSync(arquivo)) continue;
    const { fluxo, fechar } = abrirZip(arquivo);
    const linhas = readline.createInterface({ input: fluxo, crlfDelay: Infinity });
    try {
      for await (const l of linhas) {
        // TIPREG 01 (cotação) e TPMERC 010 (à vista), como no coletor.
        if (l.charCodeAt(0) !== 48 || l.charCodeAt(1) !== 49 || l.slice(24, 27) !== '010') continue;
        const t = l.slice(12, 24).trim();
        if (!faltam.has(t)) continue;
        achados[t] = { codbdi: l.slice(10, 12), nome: l.slice(27, 39).trim(), especi: l.slice(39, 49).trim(), ano };
        faltam.delete(t);
        if (!faltam.size) break;
      }
    } finally {
      linhas.close();
      fechar();
    }
  }
  return { achados, faltam: [...faltam] };
}

function classificar(ticker, info, catalogo) {
  const m = ticker.match(/^([A-Z][A-Z0-9]{3})(\d{1,2})$/);
  if (!m) return 'outro';
  const n = m[2];
  if (['3', '4', '5', '6', '7', '8'].includes(n)) return 'acao';
  if (['31', '32', '33', '34', '35'].includes(n)) return 'bdr';
  // BDR de ETF (código BDI 36): economicamente é o fundo de índice lá de fora.
  if (n === '39') return 'etf';
  if (n !== '11') return 'outro';
  if (!info) return catalogo.has(m[1]) ? 'unit' : 'desconhecido';
  if (info.codbdi === '02' && /^UNT/.test(info.especi)) return 'unit';
  if (info.codbdi === '12') return 'fii';
  if (info.codbdi === '13') return 'fiagro';
  if (info.codbdi === '14') return FUNDO_LISTADO.test(info.nome) ? 'fundo' : 'etf';
  return 'outro';
}

// ---------------------------------------------------------------------------
// Estatística pequena
// ---------------------------------------------------------------------------

function mediana(valores) {
  const v = valores.filter(fin).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Retorno do grupo ponderado pelo valor de mercado: o que o grupo rendeu, não a média das empresas. */
function ponderado(linhas, campo) {
  let soma = 0;
  let peso = 0;
  for (const l of linhas) {
    const r = l.retornos?.[campo];
    if (fin(r) && fin(l.valorDeMercado) && l.valorDeMercado > 0) { soma += r * l.valorDeMercado; peso += l.valorDeMercado; }
  }
  return peso > 0 ? soma / peso : null;
}

const MEDIANAS = ['pl', 'pvp', 'evEbitda', 'dy', 'roe', 'margemLiquida', 'divLiqEbitda'];

function estatisticaDoGrupo(linhas) {
  const medianas = {};
  for (const c of MEDIANAS) medianas[c] = mediana(linhas.map((l) => l.indicadores?.[c]));
  const vms = linhas.map((l) => l.valorDeMercado).filter((v) => fin(v) && v > 0);
  return {
    empresas: linhas.length,
    valorDeMercado: vms.length ? vms.reduce((a, b) => a + b, 0) : null,
    medianas,
    retornos: { m1: ponderado(linhas, 'm1'), a1: ponderado(linhas, 'a1') },
  };
}

const obter = (obj, caminho) => caminho.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

// ---------------------------------------------------------------------------
// Proventos por ano
// ---------------------------------------------------------------------------

/*
 * Dividend yield de cada ano: proventos com data com no ano sobre o fechamento
 * do último pregão do ano, os dois na escala de hoje. Provento e preço
 * ajustados pelo MESMO fator, senão o ano de um desdobramento sai com o yield
 * dobrado. O ano corrente e o ano da estreia do papel são parciais, e dizem.
 */
/*
 * A restituição de capital vai ao lado, não dentro: é dinheiro pago ao
 * acionista, mas devolução do capital, e o DY da plataforma não a conta (ver
 * `ehRendimento`). O ano da VIVT3 de 2026 tem R$ 1,25 de restituição que, sem
 * a coluna, simplesmente não aparecia.
 */
function dyPorAnoDe(proventos, ajustada, hoje, restituicoes = []) {
  if (!Array.isArray(proventos) || !ajustada?.d?.length) return [];
  const primeiro = Number(ajustada.d[0].slice(0, 4));
  const ultimo = Number(hoje.slice(0, 4));
  const doAno = (lista, ano) => lista.filter((p) => p.dataCom.startsWith(String(ano)) && p.dataCom <= hoje).reduce((t, p) => t + p.valor, 0);
  const saida = [];
  for (let ano = primeiro; ano <= ultimo; ano++) {
    const valor = doAno(proventos, ano);
    const restituicao = doAno(restituicoes || [], ano);
    let k = -1;
    for (let i = 0; i < ajustada.d.length && ajustada.d[i] <= `${ano}-12-31`; i++) if (fin(ajustada.c[i])) k = i;
    const preco = k >= 0 && ajustada.d[k].startsWith(String(ano)) ? ajustada.c[k] : null;
    saida.push({
      ano,
      valor,
      dy: fin(preco) && preco > 0 ? valor / preco : null,
      restituicao,
      dyComRestituicao: fin(preco) && preco > 0 ? (valor + restituicao) / preco : null,
      preco,
      parcial: ano === ultimo || (ano === primeiro && ajustada.d[0] > `${ano}-01-15`),
    });
  }
  return saida;
}

const dataBr = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const reais = (v) => `R$ ${v.toFixed(2).replace('.', ',')}`;
const pct1 = (v) => `${(v * 100).toFixed(1).replace('.', ',')}%`;

// ---------------------------------------------------------------------------
// Principal
// ---------------------------------------------------------------------------

async function principal() {
  const t0 = agora();
  const precos = ler('simulador-precos.json');
  if (!precos?.datas?.length) {
    console.error('\n  Falta cache/simulador-precos.json. Rode `npm run cotahist:simulador` antes.\n');
    process.exit(1);
  }
  const baseProventos = ler('simulador-proventos.json', { series: {} });
  const baseEventos = ler('simulador-eventos.json', { series: {} });
  const baseCdi = ler('simulador-cdi.json', { d: [], t: [] });
  const baseSetores = ler('simulador-setores.json', { setores: {}, porTicker: {} });
  const catalogo = ler('empresas-b3.json', { empresas: [] });
  const acoesB3 = ler('acoes.json', { emissores: {} });
  const anterior = ler('universo.json', null);
  // Sistema de valor (#/valor): juros e dólar desde 2021 (npm run valor:mercado) e a leitura dos
  // relatórios de cada empresa (npm run valor:analises). Sem eles a tela funciona sem a coluna.
  const valorMercado = ler('valor-mercado.json', null);
  const valorAnalises = ler('valor-analises.json', { empresas: {} });
  // Quantidade de ações no tempo (scripts/_acoes-no-tempo.mjs): as contagens da CVM, lidas uma vez.
  // Zip ausente é ano sem contagem; sem nenhuma, os múltiplos do passado ficam com a quantidade de hoje.
  const cvmAcoes = contagensDaCvm({ cache: CACHE });
  let comAcoesNoTempo = 0;

  const dataPreco = precos.datas[precos.datas.length - 1];
  const avisos = [];

  const doCatalogo = new Map();
  for (const e of catalogo.empresas || []) if (e.prefixo && !doCatalogo.has(e.prefixo)) doCatalogo.set(e.prefixo, e);

  // ---- 1. Classificação dos papéis da base.
  const tickers = Object.keys(precos.series).filter((t) => precos.series[t]?.c?.length);
  const papeisAnteriores = anterior?.papeis || {};
  const conhecidos = {};
  for (const t of tickers) if (papeisAnteriores[t]?.codbdi) conhecidos[t] = papeisAnteriores[t];
  const pedir = tickers.filter((t) => !conhecidos[t]);
  let lidos = { achados: {}, faltam: pedir };
  const t1 = agora();
  if (pedir.length) {
    const ano = Number(dataPreco.slice(0, 4));
    try {
      lidos = await codigosDaB3(pedir, [ano, ano - 1]);
    } catch (erro) {
      avisos.push(`Classificação pelo COTAHIST falhou (${erro.message}); units pelo catálogo, ETF e FII sem separação.`);
    }
  }
  const papeis = {};
  for (const t of tickers) {
    const info = conhecidos[t] || lidos.achados[t] || null;
    papeis[t] = { tipo: classificar(t, info, doCatalogo), nome: info?.nome || null, codbdi: info?.codbdi || null, especi: info?.especi || null };
  }
  const contagemTipos = Object.values(papeis).reduce((m, p) => ({ ...m, [p.tipo]: (m[p.tipo] || 0) + 1 }), {});
  console.log('');
  console.log(`  ${tickers.length} papéis na base até ${dataPreco} · classificação em ${((agora() - t1) / 1000).toFixed(1)} s`
    + ` (${pedir.length} lidos do COTAHIST, ${lidos.faltam.length} sem negócio no ano)`);
  console.log(`  ${Object.entries(contagemTipos).map(([k, v]) => `${k} ${v}`).join(' · ')}`);

  // ---- 2. Emissores: cada empresa uma linha, com todos os seus papéis.
  const liquidez = (t) => precos.liquidez?.[t]?.media2m ?? null;
  const emissores = new Map();
  const empresaDe = new Map();
  for (const t of tickers) {
    const tipo = papeis[t].tipo;
    if (!TIPOS_DO_UNIVERSO.has(tipo)) continue;
    const prefixo = emissorNegociado(t.replace(/\d+$/, ''));
    if (TIPOS_DE_EMPRESA.has(tipo)) empresaDe.set(prefixo, true);
  }
  for (const t of tickers) {
    const tipo = papeis[t].tipo;
    if (!TIPOS_DO_UNIVERSO.has(tipo)) continue;
    const prefixo = emissorNegociado(t.replace(/\d+$/, ''));
    // BDR e ETF com o prefixo de uma empresa brasileira ficam sob o ticker inteiro.
    const chave = !TIPOS_DE_EMPRESA.has(tipo) && empresaDe.has(prefixo) ? t : prefixo;
    if (!emissores.has(chave)) emissores.set(chave, { chave, tickers: [], coberto: null });
    emissores.get(chave).tickers.push(t);
  }
  const cobertos = await listarCobertos();
  for (const c of cobertos) {
    if (!emissores.has(c.prefixo)) emissores.set(c.prefixo, { chave: c.prefixo, tickers: [], coberto: c });
    else emissores.get(c.prefixo).coberto = c;
  }

  // ---- 3. Referências de mercado: Ibovespa (BOVA11) e CDI.
  const calendario = new Map(precos.datas.map((d, i) => [d, i]));
  const alinharAoCalendario = (serie) => {
    const saida = new Array(precos.datas.length).fill(null);
    for (let k = 0; k < serie.d.length; k++) {
      const i = calendario.get(serie.d[k]);
      if (i != null) saida[i] = serie.c[k];
    }
    return saida;
  };
  const bovaBruta = await serieDoAtivo('BOVA11', { estrito: true, ate: dataPreco });
  const bovaAlinhada = alinharAoCalendario(bovaBruta);
  const ibov = aplicarAjustes(bovaBruta, ajustesDoPapel(baseEventos.series?.BOVA11));
  const cdi = indiceDoCdi(baseCdi);
  const bench = { ibov, cdi };

  /*
   * Preço ajustado pelo `ajustarEventos` do simulador, que é a regra da casa, e
   * conferido contra a conta que a API faz na hora para qualquer papel
   * (`aplicarAjustes`). Se as duas divergirem, a página e o universo mostrariam
   * retornos diferentes do mesmo papel; o aviso sai no fim da rodada.
   */
  let divergenciasDeAjuste = 0;
  function precoAjustadoDo(bruta, ticker, proventosNaEscala) {
    const alinhados = new Array(precos.datas.length).fill(0);
    for (const p of proventosNaEscala || []) {
      const i = calendario.get(p.dataCom);
      if (i != null) alinhados[i] += p.valor;
    }
    const { serie, restantes } = ajustarEventos(alinharAoCalendario(bruta), ticker, alinhados, bovaAlinhada);
    const c = bruta.d.map((dt) => serie[calendario.get(dt)] ?? null);
    const conferida = aplicarAjustes(bruta, ajustesDoPapel(baseEventos.series?.[ticker]));
    for (let k = 0; k < c.length; k++) {
      if (fin(c[k]) && fin(conferida.c[k]) && Math.abs(c[k] / conferida.c[k] - 1) > 1e-4) { divergenciasDeAjuste++; break; }
    }
    return { ajustada: { d: [...bruta.d], c }, saltos: restantes.map((s) => ({ dt: precos.datas[s.indice], razao: s.razao })) };
  }

  // ---- 4. Primeira passada: tudo o que é da própria empresa.
  const t2 = agora();
  const linhas = {};
  const fichas = {};
  // Segundas classes da empresa (PETR3 ao lado da PETR4): o que é do papel, calculado aqui, e o resto da
  // linha principal, juntado no fim (ver `classes` antes de gravar).
  const porClasse = {};
  const internos = {};
  for (const em of emissores.values()) {
    const chave = em.chave;
    const ordenados = [...em.tickers].sort((a, b) => (liquidez(b) ?? -1) - (liquidez(a) ?? -1)
      || precos.series[b].c.length - precos.series[a].c.length);
    const principalTicker = ordenados[0] || em.coberto?.principal || chave;
    /*
     * Sem papel na base, o tipo sai do ticker que o acervo conhece e, sem
     * ele, é 'acao': quem entra aqui sem cotação é empresa coberta pelo
     * research (a StoneCo, a Afya, a Gol com o GOLL54 que a casa escreve), e
     * o contrato não tem tipo nulo. `semCotacao` diz o resto.
     */
    const tipo = ordenados.length ? papeis[principalTicker].tipo
      : /^[A-Z][A-Z0-9]{3}11$/.test(principalTicker) ? 'unit'
        : /^[A-Z][A-Z0-9]{3}3[1-5]$/.test(principalTicker) ? 'bdr' : 'acao';
    const ehEmpresa = !ordenados.length || TIPOS_DE_EMPRESA.has(tipo);

    const bruta = ordenados.length
      ? await serieDoAtivo(principalTicker, { estrito: true, ate: dataPreco })
      : { ticker: null, d: [], c: [], ultimaData: null };
    const preco = bruta.c.length ? bruta.c[bruta.c.length - 1] : null;

    // Ajuste de evento de cada papel da empresa, no formato das fichas.
    const ajustes = {};
    for (const t of ordenados) {
      const a = ajustesDoPapel(baseEventos.series?.[t]);
      if (a.length) ajustes[t] = a.map(({ ate, fator, descricao }) => ({ ate, fator, descricao }));
    }
    const ajustesPrincipal = ajustes[principalTicker] || [];

    /*
     * `null` é "não sei" e `[]` é "não pagou" (`indicadoresDaEmpresa`). O
     * coletor consulta todos os papéis da base, mas o Fundamentus só cobre
     * ação brasileira: papel de ação sem série não pagou; BDR e ETF sem série
     * simplesmente não foram medidos.
     */
    const listaDo = (t) => {
      const s = baseProventos.series?.[t];
      if (s) return proventosDoPapel(s, t);
      return TIPOS_DE_EMPRESA.has(papeis[t]?.tipo) ? [] : null;
    };
    const brutosPrincipal = ordenados.length ? listaDo(principalTicker) : null;
    const naEscala = Array.isArray(brutosPrincipal) ? naEscalaDeHoje(brutosPrincipal, ajustesPrincipal) : null;
    const provRendimento = naEscala ? naEscala.filter((p) => ehRendimento(p.tipo)) : null;
    const provDinheiro = naEscala ? naEscala.filter((p) => ehDinheiro(p.tipo)) : null;
    // Restituição de capital: dinheiro, mas não rendimento (ver `dyPorAnoDe` e o DY com restituição abaixo).
    const provRestituicao = naEscala ? naEscala.filter((p) => ehDinheiro(p.tipo) && !ehRendimento(p.tipo)) : null;

    const { ajustada, saltos } = bruta.d.length
      ? precoAjustadoDo(bruta, principalTicker, provDinheiro)
      : { ajustada: { d: [], c: [] }, saltos: [] };
    const total = provDinheiro && ajustada.d.length ? retornoTotalDe(ajustada, provDinheiro) : null;

    // ---- Demonstrações e mercado (só empresa: BDR e ETF entram com preço).
    const fundamentos = ehEmpresa ? await consultarFundamentos(chave) : null;
    const temFundamentos = !!fundamentos?.encontrado;
    const multiplos = ehEmpresa
      ? await multiplosDoAtivo({ prefixo: chave, ticker: bruta.ticker || principalTicker, preco: preco ?? undefined, fundamentos, precoDe: precoDaClasse })
      : null;
    const financeira = !!multiplos?.financeira;
    // Golden share (Vale, Copel): a classe sem preço é desprezível e a paridade não aproxima nada (ver `CLASSE_DESPREZIVEL`).
    let mercadoAproximado = !!multiplos?.mercadoAproximado;
    if (mercadoAproximado && /^paridade/.test(multiplos?.metodoDoMercado || '')) {
      const e = acoesB3.emissores?.[chave];
      if (e?.on > 0 && e?.pn > 0 && e?.total > 0) {
        const semPreco = fin(await precoDaClasse(`${chave}3`)) ? e.pn : e.on;
        if (semPreco / e.total < CLASSE_DESPREZIVEL) mercadoAproximado = false;
      }
    }
    const mercado = {
      valorDeMercado: multiplos?.valorDeMercado ?? null,
      acoes: multiplos?.acoes ?? null,
      financeira,
      preco,
      precoEm: bruta.ultimaData || null,
      mercadoAproximado,
      motivoSemMercado: multiplos?.motivoSemMercado || null,
      // O tipo do papel decide se LPA e VPA são por unit (ver `indicadoresDaEmpresa`), não o tamanho de k.
      tipo,
      metodoDoMercado: multiplos?.metodoDoMercado || null,
    };

    const ind = ehEmpresa ? indicadoresDaEmpresa({ fundamentos, mercado, proventos: provRendimento, hoje: dataPreco }) : null;
    /*
     * DY com a restituição de capital ao lado, e aviso quando ela existe.
     *
     * O DY daqui deixa a restituição de fora (é devolução de capital, não lucro
     * distribuído), e o Fundamentus põe dentro: a VIVT3 tem R$ 1,14 de JCP e R$
     * 1,25 de restituição em maio de 2026, e sai com 3,8% aqui contra 7,9% lá. Os
     * dois números estão certos pela própria definição, e a diferença dobra o
     * yield, então a linha diz os dois.
     */
    if (ind && Array.isArray(provRestituicao) && fin(preco) && preco > 0) {
      const de = menosMeses(dataPreco, 12);
      const dentro = provRestituicao.filter((p) => p.dataCom > de && p.dataCom <= dataPreco);
      const restituicao = dentro.reduce((t, p) => t + p.valor, 0);
      ind.valores.dyComRestituicao = fin(ind.valores.proventos12m) ? (ind.valores.proventos12m + restituicao) / preco : null;
      if (restituicao > 0 && fin(ind.valores.dy)) {
        const datas = [...new Set(dentro.map((p) => dataBr(p.dataCom)))].join(', ');
        ind.avisos.push(`DY de ${pct1(ind.valores.dy)} sem a restituição de capital de ${reais(restituicao)} por ação (data-com ${datas}); com ela, ${pct1(ind.valores.dyComRestituicao)}.`);
      }
    }
    // O payout de cada exercício sai da DVA ou, quando ela não abre a distribuição, dos proventos do ano.
    const hist = temFundamentos
      ? historicoDeIndicadores(fundamentos, { financeira, proventos: provRendimento, acoesDoPapel: ind?.componentes?.acoesDoPapel ?? null })
      : null;
    /*
     * Quantidade de ações da época para o valor de mercado do passado (cartão de 5 anos, Valuation e
     * Sistema de valor), a MESMA série do histórico longo (scripts/historico-balancos.mjs), aqui com o
     * preço de 2020 em diante: a composição do capital da CVM, a contagem da B3 de hoje como âncora.
     */
    const cnpjDaEmpresa = doCatalogo.get(chave)?.cnpj || fundamentos?.cnpj || null;
    const acoes = temFundamentos && ajustada.d.length && fin(mercado.acoes) && cnpjDaEmpresa
      ? acoesNoTempo({
        cnpj: chaveCnpj(cnpjDaEmpresa), preco: { d: bruta.d, b: bruta.c, c: ajustada.c }, acoesHoje: mercado.acoes,
        cvm: cvmAcoes, ref: mercado.precoEm, antecessor: ANTECESSOR_COM_OUTRO_CNPJ[principalTicker] || null,
      })
      : null;
    if (acoes) comAcoesNoTempo += 1;
    const noTempo = temFundamentos && ajustada.d.length
      ? multiplosNoTempo({
        fundamentos,
        mercadoHoje: { valorDeMercado: mercado.valorDeMercado, precoEm: mercado.precoEm, financeira },
        precoAjustado: ajustada, proventos: provRendimento, anos: 5, acoes,
      })
      : null;
    const desemp = desempenho({ precoAjustado: ajustada, retornoTotal: total, bench, hoje: dataPreco });
    const pio = temFundamentos ? piotroski(fundamentos, { financeira }) : null;
    const alt = temFundamentos ? altmanZ(fundamentos, { financeira }) : null;
    const magica = ind ? formulaMagica(ind) : null;

    // ---- Research: o consenso de hoje, pela última palavra de cada casa.
    const ativo = em.coberto ? await consultarAtivo(chave, { serie: bruta.d.length ? bruta : null }) : null;
    const cons = ativo?.encontrado ? ativo.consenso : null;
    const research = cons ? {
      casas: cons.casas,
      comPrecoAlvo: cons.comPrecoAlvo,
      alvoMediano: cons.alvoMediano,
      upside: fin(cons.alvoMediano) && fin(preco) && preco > 0 ? cons.alvoMediano / preco - 1 : null,
      compra: cons.compra,
      neutro: cons.neutro,
      venda: cons.venda,
      ultimo: ativo.cobertura?.ultimo || null,
      documentos: ativo.cobertura?.documentos || 0,
    } : null;

    // ---- Valor contra a própria história (tela "Mais baratas", api/_valor.js): múltiplo de fim
    // dos últimos exercícios e o lucro por ação das casas. As regras ficam na tela.
    const valorBase = temFundamentos
      ? valorDaEmpresa({
        anuais: fundamentos.anuais, ajustada, valorDeMercado: mercado.valorDeMercado, precoEm: mercado.precoEm,
        financeira, projecoes: ativo?.encontrado ? ativo.projecoes : null, acoes,
      })
      : null;
    // Sinais (api/_valor-sinais.js): o que as casas mudaram em 90 dias, o último trimestre da CVM e
    // a reação a juros e dólar. Só ação e unit com demonstração: é o universo da tela.
    let valor = valorBase;
    if (temFundamentos && TIPOS_DE_EMPRESA.has(tipo)) {
      const casas = ativo?.encontrado
        ? sinaisDasCasas(await listaDaEmpresa(chave, { serie: bruta.d.length ? bruta : null }), { hoje: dataPreco, preco })
        : null;
      const trimestre = trimestreRecente(fundamentos.trimestrais, { hoje: dataPreco });
      const sens = valorMercado && ajustada.d.length ? sensibilidade(ajustada, valorMercado) : null;
      const lida = valorAnalises.empresas?.[chave] || null;
      if (valorBase || casas || trimestre || sens || lida) {
        valor = {
          historia: valorBase?.historia || [], proj: valorBase?.proj || [],
          casas, trimestre, sensibilidade: sens,
          analise: lida?.analise ? { ...lida.analise, em: lida.em, modelo: lida.modelo, conferencia: lida.conferencia || null, documentos: lida.base?.documentos || [] } : null,
        };
      }
    }

    // ---- Identificação.
    const cat = doCatalogo.get(chave);
    const setorB3 = baseSetores.setores?.[chave] || null;
    const doTicker = ordenados.length ? baseSetores.porTicker?.[principalTicker] : null;
    // "Não Classificados" é resposta da B3, não setor: a XP e a Eve ficavam nele com setor na
    // tabela dos BDR, que o porTicker já traz. Subsetor e segmento só da B3 quando o setor é dela.
    const daB3 = setorB3?.setor && !(setorB3.setor === 'Não Classificados' && doTicker && doTicker !== setorB3.setor);
    const nome = cat?.pregao || em.coberto?.nome || papeis[principalTicker]?.nome
      || ativo?.documentos?.[0]?.alvo || '';

    const linha = {
      prefixo: chave,
      ticker: bruta.ticker || principalTicker,
      tickers: ordenados,
      nome,
      razao: cat?.razao || fundamentos?.razao || null,
      cnpj: cat?.cnpj || fundamentos?.cnpj || null,
      setor: (daB3 ? setorB3.setor : doTicker) || null,
      subsetor: daB3 ? setorB3.subsetor || null : null,
      segmento: daB3 ? setorB3.segmento || null : null,
      tipo,
      financeira,
      // Sem demonstração não há plano de contas: o 'industrial' do cálculo é só o padrão.
      plano: temFundamentos ? ind?.componentes?.plano || null : null,
      preco,
      dataPreco: bruta.ultimaData || null,
      // R$/dia: média dos últimos 42 pregões do papel principal, dia sem negócio conta zero.
      liquidez: liquidez(principalTicker),
      valorDeMercado: mercado.valorDeMercado,
      acoes: mercado.acoes,
      mercadoAproximado: mercado.mercadoAproximado,
      indicadores: ind ? ind.valores : null,
      baseIndicadores: ind?.base || null,
      // Lucro de P/L, LPA e ROE: dos controladores ou o consolidado (ver `campoDoLucro`), para a tela dizer qual.
      baseDoLucro: ind?.base ? (ind.componentes.lucroBase === 'lucroControladores' ? 'controladores' : 'consolidado') : null,
      /*
       * Trimestre que responde por mais de 60% (ou menos de -20%) do lucro ou
       * do EBIT de doze meses. Vai na linha, e não só no texto dos avisos,
       * porque ranking e filtro precisam dele: a Allied, a Vitru e a Light
       * encabeçavam o "menor P/L" com 72%, 73% e 117% do lucro num trimestre.
       */
      distorcoes: ind?.componentes?.distorcoes || { lucro: null, ebit: null },
      // De onde saiu o payout: DVA do exercício ou proventos com data-com nele.
      payout: ind?.componentes?.payout || null,
      retornos: desemp.retornos,
      retornosTotais: desemp.retornosTotais,
      risco: desemp.risco,
      scores: {
        piotroski: pio ? pio.pontos : null,
        piotroskiMax: pio ? pio.maximo : null,
        altman: alt ? alt.z : null,
        altmanZona: alt ? alt.zona : null,
        ey: magica?.earningsYield ?? null,
        roicG: magica?.roicGreenblatt ?? null,
        magicRank: null,
      },
      fatores: null,
      percentisSetor: {},
      percentisMercado: {},
      grupoSetorial: null,
      research,
      valor,
      avisos: [
        ...(ind?.avisos || []),
        ...(desemp.avisos || []),
        ...saltos.slice(0, 2).map((s) => `Salto de ${((s.razao - 1) * 100).toFixed(0)}% em ${s.dt} sem evento na lista da B3: se foi desdobramento não publicado, o retorno está errado.`),
        ...(ordenados.length ? [] : ['Sem cotação na base da B3: a empresa não negocia aqui ou está fora do corte de liquidez.']),
      ],
      temFundamentos,
      temResearch: !!ativo?.encontrado,
      semCotacao: !ordenados.length,
    };
    linhas[chave] = linha;

    /*
     * A tabela de proventos da ficha traz todos os papéis da empresa, com o
     * valor como foi anunciado (escala da data com, que é o que o acionista
     * recebeu) e, quando houve evento depois, o fator e o valor na escala de
     * hoje, que é o que se compara com o preço ajustado.
     */
    const tabela = [];
    for (const t of ordenados) {
      const lista = listaDo(t);
      if (!lista?.length) continue;
      const escalada = naEscalaDeHoje(lista, ajustes[t] || []);
      for (let k = 0; k < lista.length; k++) {
        const item = { dataCom: lista[k].dataCom, valor: lista[k].valor, tipo: lista[k].tipo, pagamento: lista[k].pagamento, ticker: t };
        if (escalada[k].fator) { item.fator = escalada[k].fator; item.valorAjustado = escalada[k].valor; }
        tabela.push(item);
      }
    }
    tabela.sort((a, b) => (a.dataCom < b.dataCom ? -1 : a.dataCom > b.dataCom ? 1 : a.ticker < b.ticker ? -1 : 1));

    fichas[chave] = {
      historico: hist,
      multiplosNoTempo: noTempo,
      proventos: tabela,
      dyPorAno: dyPorAnoDe(provRendimento, ajustada, dataPreco, provRestituicao),
      valuation: null,
      raioX: [],
      piotroski: pio,
      altman: alt,
      ajustes,
      motivos: { ...(ind?.motivos || {}), ...(magica?.motivo ? { roicGreenblatt: magica.motivo } : {}) },
    };
    internos[chave] = { ind, hist, noTempo, provRendimento, magica };

    /*
     * Segundas classes (24/11/2026, pedido do dono: "todos os BDRs e stocks da bolsa"): a PETR3 girava
     * R$ 835 milhões por dia e não tinha página, porque o universo é uma linha por empresa, a do papel
     * mais líquido. Cada outra ação ou unit da empresa ganha aqui o que é DELA: preço, retornos, risco,
     * proventos, DY por ano e os indicadores que dependem do preço da classe (DY, LPA e VPA por papel).
     * Valor de mercado, balanços e múltiplos da empresa vêm da linha principal; consenso das casas e
     * Sistema de valor não (o alvo é do papel que a casa escreveu). Fica fora de `linhas`: percentil,
     * ranking e setor contam a empresa uma vez só.
     */
    for (const t2 of ehEmpresa ? ordenados.slice(1) : []) {
      if (!TIPOS_DE_EMPRESA.has(papeis[t2]?.tipo)) continue;
      const bruta2 = await serieDoAtivo(t2, { estrito: true, ate: dataPreco });
      if (!bruta2.c.length) continue;
      const preco2 = bruta2.c[bruta2.c.length - 1];
      const brutos2 = listaDo(t2);
      const escala2 = Array.isArray(brutos2) ? naEscalaDeHoje(brutos2, ajustes[t2] || []) : null;
      const rend2 = escala2 ? escala2.filter((p) => ehRendimento(p.tipo)) : null;
      const din2 = escala2 ? escala2.filter((p) => ehDinheiro(p.tipo)) : null;
      const rest2 = escala2 ? escala2.filter((p) => ehDinheiro(p.tipo) && !ehRendimento(p.tipo)) : null;
      const { ajustada: aj2 } = precoAjustadoDo(bruta2, t2, din2);
      const total2 = din2 && aj2.d.length ? retornoTotalDe(aj2, din2) : null;
      const ind2 = indicadoresDaEmpresa({ fundamentos, mercado: { ...mercado, preco: preco2, precoEm: bruta2.ultimaData || null, tipo: papeis[t2].tipo }, proventos: rend2, hoje: dataPreco });
      if (ind2 && Array.isArray(rest2) && fin(preco2) && preco2 > 0) {
        const de = menosMeses(dataPreco, 12);
        const restituicao = rest2.filter((p) => p.dataCom > de && p.dataCom <= dataPreco).reduce((t, p) => t + p.valor, 0);
        ind2.valores.dyComRestituicao = fin(ind2.valores.proventos12m) ? (ind2.valores.proventos12m + restituicao) / preco2 : null;
      }
      const desemp2 = desempenho({ precoAjustado: aj2, retornoTotal: total2, bench, hoje: dataPreco });
      porClasse[t2] = {
        chave,
        linha: {
          ticker: t2, principal: linha.ticker, tipo: papeis[t2].tipo, especi: papeis[t2].especi || null,
          preco: preco2, dataPreco: bruta2.ultimaData || null, liquidez: liquidez(t2),
          indicadores: ind2 ? ind2.valores : null, baseIndicadores: ind2?.base || null,
          retornos: desemp2.retornos, retornosTotais: desemp2.retornosTotais, risco: desemp2.risco,
          research: null, valor: null, percentisSetor: {}, percentisMercado: {},
          avisos: [...(ind2?.avisos || []), ...(desemp2.avisos || [])],
          dyPorAno: dyPorAnoDe(rend2, aj2, dataPreco, rest2),
        },
      };
    }
  }
  const tPassada1 = agora() - t2;

  /*
   * Empresa que trocou de ticker aparece duas vezes: a linha nova, com preço,
   * e a velha, só com os relatórios escritos antes da troca (o acervo guarda
   * "ELET6", "ODPV3", "PETZ3" como a casa escreveu). A tabela de sucessão da
   * base de preço diz quem virou quem; a linha velha fica, porque a página do
   * ticker antigo ainda abre os relatórios dela, mas aponta para a nova e sai
   * da busca, senão a Eletrobras apareceria sem cotação ao lado da Axia.
   */
  const sucessorDoTicker = new Map();
  for (const [novo, antigos] of Object.entries(precos.herdados || {})) for (const velho of antigos) sucessorDoTicker.set(velho, novo);
  for (const [p, l] of Object.entries(linhas)) {
    if (l.tickers.length) continue;
    const candidatos = [l.ticker, ...['3', '4', '5', '6', '11'].map((n) => p + n)];
    const novo = candidatos.map((t) => sucessorDoTicker.get(t)).find(Boolean);
    const destino = novo ? emissorNegociado(novo.replace(/\d+$/, '')) : null;
    if (!destino || !linhas[destino] || destino === p) continue;
    l.sucedidaPor = destino;
    l.avisos = [`Negocia hoje como ${linhas[destino].ticker}: preço, valor de mercado e demonstrações estão na linha de ${destino}.`, ...l.avisos.filter((a) => !a.startsWith('Sem cotação'))];
  }

  /*
   * ---- 5. Percentis de mercado: o universo inteiro, cada campo na sua direção.
   *
   * Só quem negocia. Linha sem papel na base é empresa que saiu da bolsa ou
   * que nunca esteve nela (Petz, Neoenergia, Azul, Serena), com a última
   * demonstração de quando negociava: ela entrava na distribuição de ROE,
   * margem e crescimento do mercado ao lado da sucessora (a Petz com a
   * Petlove/AUAU). Fica sem percentil, sem fator e fora da árvore setorial.
   */
  const negociadas = Object.fromEntries(Object.entries(linhas).filter(([, l]) => !l.semCotacao));
  const valores = Object.fromEntries(Object.entries(negociadas).map(([p, l]) => [p, valoresParaFatores(l)]));
  /*
   * Margem líquida de financeira só contra financeira.
   *
   * No banco a receita da base é o resultado bruto da intermediação, outra
   * grandeza que a receita de venda (o CLAUDE.md não deixa as duas caírem na
   * mesma linha), e a margem sobre ela não se compara com a da indústria: a
   * Banco da Amazônia tinha margem de 721% (dois trimestres de margem financeira
   * negativa) e percentil 100 do mercado, que alimentava o fator qualidade. O
   * percentil de mercado da margem é calculado em dois grupos, financeiras e as
   * outras, e o fator qualidade do banco continua tendo o componente. PSR e
   * giro já saem nulos para financeira (`indicadoresDaEmpresa`).
   */
  const PERCENTIL_POR_CLASSE = new Set(['margemLiquida']);
  const pctMercado = {};
  for (const [campo, menorEhMelhor] of Object.entries(CAMPOS_DE_PERCENTIL)) {
    const de = (filtro) => Object.fromEntries(Object.entries(valores).filter(([p]) => filtro(negociadas[p])).map(([p, v]) => [p, v[campo]]));
    pctMercado[campo] = PERCENTIL_POR_CLASSE.has(campo)
      ? { ...percentis(de((l) => !l.financeira), { menorEhMelhor }), ...percentis(de((l) => l.financeira), { menorEhMelhor }) }
      : percentis(de(() => true), { menorEhMelhor });
  }
  for (const [p, l] of Object.entries(negociadas)) {
    for (const campo of Object.keys(CAMPOS_DE_PERCENTIL)) {
      const x = pctMercado[campo][p];
      if (fin(x)) l.percentisMercado[campo] = x;
    }
  }

  // ---- 6. Árvore setorial da B3 (ação e unit; a B3 não classifica BDR).
  const arvore = new Map();
  const semSetor = [];
  for (const l of Object.values(negociadas)) {
    if (!TIPOS_DE_EMPRESA.has(l.tipo)) continue;
    if (!l.setor || !l.subsetor || !l.segmento) { semSetor.push(l.prefixo); continue; }
    if (!arvore.has(l.setor)) arvore.set(l.setor, new Map());
    const subs = arvore.get(l.setor);
    if (!subs.has(l.subsetor)) subs.set(l.subsetor, new Map());
    const segs = subs.get(l.subsetor);
    if (!segs.has(l.segmento)) segs.set(l.segmento, []);
    segs.get(l.segmento).push(l);
  }
  const porValor = (a, b) => (b.valorDeMercado || 0) - (a.valorDeMercado || 0) || (a.nome < b.nome ? -1 : 1);
  const nosDaArvore = [];
  const grupos = [];
  for (const [setor, subs] of arvore) {
    const doSetor = [...subs.values()].flatMap((segs) => [...segs.values()].flat());
    const noSetor = { nome: setor, nivel: 'setor', ...estatisticaDoGrupo(doSetor), filhos: [] };
    grupos.push({ nivel: 'setor', caminho: [setor], linhas: doSetor, no: noSetor });
    for (const [subsetor, segs] of subs) {
      const doSub = [...segs.values()].flat();
      const noSub = { nome: subsetor, nivel: 'subsetor', ...estatisticaDoGrupo(doSub), filhos: [] };
      grupos.push({ nivel: 'subsetor', caminho: [setor, subsetor], linhas: doSub, no: noSub });
      for (const [segmento, doSeg] of segs) {
        const noSeg = {
          nome: segmento, nivel: 'segmento', ...estatisticaDoGrupo(doSeg),
          prefixos: [...doSeg].sort(porValor).map((l) => l.prefixo),
        };
        grupos.push({ nivel: 'segmento', caminho: [setor, subsetor, segmento], linhas: doSeg, no: noSeg });
        noSub.filhos.push(noSeg);
      }
      noSub.filhos.sort(porValor);
      noSetor.filhos.push(noSub);
    }
    noSetor.filhos.sort(porValor);
    nosDaArvore.push(noSetor);
  }
  nosDaArvore.sort(porValor);

  /*
   * O grupo de comparação começa no segmento e sobe quando fica pequeno, como
   * na tabela de pares: 19 dos 54 segmentos do acervo têm uma empresa só, e
   * percentil entre duas não quer dizer nada. O nível usado vai na linha para
   * a tela dizer contra quem a empresa está sendo medida.
   */
  const grupoDe = new Map();
  const acharGrupo = (caminho) => grupos.find((g) => g.caminho.length === caminho.length && g.caminho.every((x, i) => x === caminho[i]));
  for (const l of Object.values(negociadas)) {
    if (!TIPOS_DE_EMPRESA.has(l.tipo) || !l.setor || !l.subsetor || !l.segmento) continue;
    const candidatos = [[l.setor, l.subsetor, l.segmento], [l.setor, l.subsetor], [l.setor]].map(acharGrupo);
    const g = candidatos.find((x) => x && x.linhas.length >= MINIMO_DO_GRUPO) || candidatos[2];
    grupoDe.set(l.prefixo, g);
    l.grupoSetorial = { nivel: g.nivel, nome: g.caminho[g.caminho.length - 1], caminho: g.caminho, empresas: g.linhas.length };
  }
  const pctPorGrupo = new Map();
  for (const g of new Set(grupoDe.values())) {
    const porCampo = {};
    for (const [campo, menorEhMelhor] of Object.entries(CAMPOS_DE_PERCENTIL)) {
      porCampo[campo] = percentis(Object.fromEntries(g.linhas.map((l) => [l.prefixo, valores[l.prefixo][campo]])), { menorEhMelhor });
    }
    pctPorGrupo.set(g, porCampo);
  }
  for (const [p, g] of grupoDe) {
    const porCampo = pctPorGrupo.get(g);
    for (const campo of Object.keys(CAMPOS_DE_PERCENTIL)) {
      if (fin(porCampo[campo][p])) linhas[p].percentisSetor[campo] = porCampo[campo][p];
    }
  }

  /*
   * ---- 7. Fórmula Mágica: só entre as líquidas, como todo ranking, e sem
   * quem tem o EBIT de doze meses sequestrado por um trimestre (a Allied era a
   * quarta com 71% do EBIT num trimestre). O ranking ordena pelo EBIT; a
   * distorção só no lucro não mexe nele.
   */
  const liquida = (l) => TIPOS_DE_EMPRESA.has(l.tipo) && fin(l.liquidez) && l.liquidez >= LIQUIDEZ_MINIMA;
  const paraMagica = {};
  for (const [p, l] of Object.entries(linhas)) {
    if (SETORES_FORA_DA_MAGICA.has(l.setor) || SEGMENTOS_FORA_DA_MAGICA.has(l.segmento)) continue;
    if (liquida(l) && internos[p].magica && !l.distorcoes?.ebit) paraMagica[p] = internos[p].magica;
  }
  const posto = rankingFormulaMagica(paraMagica);
  for (const [p, r] of Object.entries(posto)) linhas[p].scores.magicRank = r;

  // ---- 8. Fatores, valuation e raio-X: dependem do mercado e do setor.
  for (const [p, l] of Object.entries(linhas)) {
    l.fatores = l.semCotacao ? null : fatores(l, l.percentisMercado);
    const g = grupoDe.get(p);
    const setor = g ? { nome: g.no.nome, nivel: g.nivel, empresas: g.linhas.length, medianas: g.no.medianas } : null;
    const { ind, hist, noTempo, provRendimento } = internos[p];
    if (ind) {
      fichas[p].valuation = valuation({
        indicadores: ind, proventos: provRendimento, hoje: dataPreco,
        consenso: l.research ? { alvoMediano: l.research.alvoMediano, casas: l.research.comPrecoAlvo } : null,
        historico: noTempo, setor,
      });
    }
    /*
     * A frase de research diz "mediano entre N casas", e a mediana é só entre
     * as que publicaram alvo em real: na Petrobras são 7 casas falando e 3 com
     * alvo. Para o raio-X, `casas` é quem entrou na conta.
     */
    const paraRaioX = l.research ? { ...l, research: { ...l.research, casas: l.research.comPrecoAlvo } } : l;
    fichas[p].raioX = raioX({ linha: paraRaioX, setor, historico: hist, multiplos: noTempo });
  }

  /*
   * ---- 8b. BDR com o balanço da companhia lá fora (cache/bdrs-sec.json, scripts/bdrs-sec.mjs, desde
   * 15/11/2026). Entra depois dos percentis e dos fatores, e os rankings são só de ação e unit: o BDR
   * ganha P/L e os outros indicadores sem mexer na régua das ações daqui (com as americanas no meio,
   * o percentil de ROE e de margem de toda ação brasileira mudaria).
   *
   * SEC: a demonstração vem na moeda da companhia, e o valor de mercado é o preço do BDR de hoje x
   * paridade x ações / câmbio do BCB; os múltiplos não dependem da moeda e os valores (lucro, dívida,
   * valor de mercado) vão em reais pela PTAX. Inter, Aura e JBS N.V. entregam ITR à CVM, em real, e
   * passam pela mesma conta das ações daqui (`indicadoresDaEmpresa`). O P/L projetado é o do consenso
   * de lá (Zacks, publicado pela Nasdaq), com o preço do BDR de hoje.
   */
  const bdrsSec = ler('bdrs-sec.json');
  // PTAX do dia do preço, para o P/L projetado (sem resposta do BC, fica o dólar da coleta do consenso).
  const dolarDoPreco = ateA(await cambioBcb('USD', dataPreco).catch(() => null), dataPreco)?.[1] ?? null;
  let bdrsComBalanco = 0;
  for (const [chave, l] of Object.entries(linhas)) {
    const b = l.tipo === 'bdr' ? bdrsSec?.bdrs?.[l.ticker] : null;
    if (!b || !fin(l.preco)) continue;
    l.paridade = b.paridade?.valor ?? null;
    l.projecaoLaFora = projecaoComPreco(b, l.preco, dolarDoPreco);
    const vazio = Object.fromEntries(Object.keys(l.indicadores || {}).map((k) => [k, null]));
    // 'SEC e Nasdaq': o exercício seguinte pela tabela anual da Nasdaq quando a SEC parou de estruturar o
    // 20-F (Nu, XP, Stone, PagSeguro), conferido contra a SEC no ano em comum (reservaNasdaq).
    if ((b.fonte === 'SEC' || b.fonte === 'SEC e Nasdaq') && b.doze && !b.defasado && b.cambio && l.paridade && fin(b.acoes?.valor)) {
      const v = indicadoresDoBdr(b, { precoBdr: l.preco, cambio: b.cambio.valor, dataPreco: l.dataPreco });
      l.indicadores = { ...vazio, ...v };
      l.valorDeMercado = v.valorDeMercado;
      l.acoes = b.acoes.valor * l.paridade;
      l.baseIndicadores = { tipo: b.doze.base === '4 trimestres' ? '12 meses' : 'exercício', fim: b.doze.fim };
      l.baseDoLucro = 'controladores';
      l.financeira = !!b.financeira;
      l.temFundamentos = true;
      l.fonteBalanco = { fonte: b.fonte, moeda: b.moeda, cambio: b.cambio, cik: b.cik, tickerLaFora: b.tickerEua, nome: b.nome, ...(b.nasdaq ? { exercicioNasdaq: b.nasdaq.exercicio, acoes: b.acoes?.fonte } : {}) };
      fichas[chave] = { ...(fichas[chave] || {}), historicoLaFora: { moeda: b.moeda, anual: b.anual, trimestral: b.trimestral, ...(b.trimestralFonte ? { trimestralFonte: b.trimestralFonte } : {}) } };
      bdrsComBalanco += 1;
    } else if (b.fonte === 'CVM' && b.prefixoCvm && l.paridade && fin(b.acoes?.valor)) {
      const fundamentos = await consultarFundamentos(b.prefixoCvm);
      if (fundamentos?.encontrado) {
        const mercado = {
          valorDeMercado: l.preco * l.paridade * b.acoes.valor, acoes: b.acoes.valor * l.paridade, financeira: !!b.financeira,
          preco: l.preco, precoEm: l.dataPreco, mercadoAproximado: false, motivoSemMercado: null, tipo: 'bdr',
          metodoDoMercado: 'preço do BDR x paridade x ações em circulação (composição do capital no ITR)',
        };
        const ind = indicadoresDaEmpresa({ fundamentos, mercado, proventos: null, hoje: dataPreco });
        // Proventos do BDR pela B3 (Inter, Aura, JBS N.V.), como nos da SEC: o que chegou ao BDR em 12 meses.
        l.indicadores = { ...vazio, ...ind.valores, dy: dyDoBdr(b, { precoBdr: l.preco, dataPreco: l.dataPreco }) ?? ind.valores?.dy ?? null };
        l.valorDeMercado = mercado.valorDeMercado;
        l.acoes = mercado.acoes;
        l.baseIndicadores = ind.base || null;
        l.baseDoLucro = ind.base ? (ind.componentes.lucroBase === 'lucroControladores' ? 'controladores' : 'consolidado') : null;
        l.distorcoes = ind.componentes?.distorcoes || l.distorcoes;
        l.financeira = !!b.financeira;
        l.plano = ind.componentes?.plano || null;
        l.temFundamentos = true;
        l.fonteBalanco = { fonte: 'CVM', moeda: 'BRL', tickerLaFora: b.tickerEua };
        bdrsComBalanco += 1;
      }
    }
    for (const a of b.avisos || []) l.avisos.push(`BDR: ${a}`);
  }
  /*
   * Prisma do BDR (pedido do dono, 16/11/2026: "os BDRs tão praticamente sem dados"): os quatro fatores
   * de balanço (valor, qualidade, crescimento, dividendos) em percentil ENTRE os BDRs com balanço, pelas
   * mesmas regras do mercado (CAMPOS_DE_PERCENTIL, FATORES, margem de financeira só contra financeira);
   * momento e risco seguem os do mercado, que saem do preço. As ações daqui não mudam: o BDR não entra na
   * régua delas.
   */
  const bdrsComBal = Object.entries(linhas).filter(([, l]) => l.tipo === 'bdr' && l.temFundamentos && fin(l.preco));
  if (bdrsComBal.length >= 10) {
    const vb = Object.fromEntries(bdrsComBal.map(([k, l]) => [k, valoresParaFatores(l)]));
    const pctBdr = {};
    for (const [campo, menorEhMelhor] of Object.entries(CAMPOS_DE_PERCENTIL)) {
      const de = (filtro) => Object.fromEntries(bdrsComBal.filter(([, l]) => filtro(l)).map(([k]) => [k, vb[k][campo]]));
      pctBdr[campo] = PERCENTIL_POR_CLASSE.has(campo)
        ? { ...percentis(de((l) => !l.financeira), { menorEhMelhor }), ...percentis(de((l) => l.financeira), { menorEhMelhor }) }
        : percentis(de(() => true), { menorEhMelhor });
    }
    for (const [k, l] of bdrsComBal) {
      const proprio = {};
      for (const campo of Object.keys(CAMPOS_DE_PERCENTIL)) if (fin(pctBdr[campo][k])) proprio[campo] = pctBdr[campo][k];
      const f = fatores({ ...l, temFundamentos: true }, proprio);
      l.fatores = { ...(l.fatores || {}), valor: f.valor, qualidade: f.qualidade, crescimento: f.crescimento, dividendos: f.dividendos };
      l.fatoresEntre = 'bdrs';
    }
  }
  if (bdrsSec?.bdrs) console.log(`  BDRs: ${bdrsComBalanco} com balanço (SEC ou CVM), ${Object.values(linhas).filter((l) => l.projecaoLaFora?.ntm?.pl > 0).length} com P/L projetado, ${bdrsComBal.length} com o prisma entre os BDRs`);

  // ---- 9. Rankings e amplitude.
  const RANKINGS = {
    maioresDy: { campo: 'indicadores.dy', ordem: 'desc', aceita: (v) => v > 0, descricao: 'dividend yield de 12 meses (dividendos, JCP e rendimentos; sem restituição de capital)' },
    /*
     * Nos rankings que ordenam pelo LUCRO de doze meses, quem tem um trimestre
     * respondendo pelo lucro fica de fora: o número está certo e não descreve
     * a empresa, e no topo de um ranking ele é a primeira coisa que se lê. A
     * linha continua com o P/L e o aviso; só não encabeça a lista.
     */
    menoresPl: { campo: 'indicadores.pl', ordem: 'asc', semDistorcao: 'lucro', descricao: 'P/L de 12 meses, só com lucro positivo, sem quem tem um trimestre respondendo por mais de 60% (ou menos de -20%) do lucro' },
    maioresRoe: { campo: 'indicadores.roe', ordem: 'desc', semDistorcao: 'lucro', descricao: 'ROE de 12 meses sobre o patrimônio dos controladores (consolidado quando o lucro é consolidado), sem lucro sequestrado por um trimestre' },
    /*
     * Margem líquida acima de 100% não é margem de negócio: é lucro que não
     * veio da receita (equivalência patrimonial da Itaúsa, 215%; reavaliação
     * de imóvel da Log, 145%). O número fica na linha da empresa; o ranking de
     * "maiores margens" é de quem vende e lucra sobre o que vende.
     */
    /*
     * Sem financeira: a margem do banco é sobre a margem financeira, não sobre
     * venda, e ocupava 7 das 20 posições (ABC 73,8%, BTG 62,2%, BR Partners
     * 47,7%) num ranking que se lê como "quem lucra mais sobre o que vende".
     */
    maioresMargens: { campo: 'indicadores.margemLiquida', ordem: 'desc', semDistorcao: 'lucro', aceita: (v) => v <= 1, exige: (l) => !l.financeira, descricao: 'margem líquida de 12 meses, até 100% (acima disso o lucro não vem da receita: holding ou ganho não operacional), sem financeiras (a receita delas é margem financeira) e sem lucro sequestrado por um trimestre' },
    maioresAltasDia: { campo: 'retornos.d1', ordem: 'desc', aceita: (v) => v > 0, noPregao: true, descricao: 'variação no último pregão' },
    maioresBaixasDia: { campo: 'retornos.d1', ordem: 'asc', aceita: (v) => v < 0, noPregao: true, descricao: 'variação no último pregão' },
    maioresAltasAno: { campo: 'retornos.ytd', ordem: 'desc', aceita: (v) => v > 0, descricao: 'retorno no ano, desde o último fechamento do ano anterior (preço ajustado por evento, sem proventos)' },
    maioresBaixasAno: { campo: 'retornos.ytd', ordem: 'asc', aceita: (v) => v < 0, descricao: 'retorno no ano, desde o último fechamento do ano anterior (preço ajustado por evento, sem proventos)' },
    maioresValor: { campo: 'valorDeMercado', ordem: 'desc', descricao: 'valor de mercado' },
    maisCobertos: { campo: 'research.casas', ordem: 'desc', aceita: (v) => v > 0, descricao: 'casas com relatório nos últimos 12 meses no acervo' },
    maiorUpside: {
      campo: 'research.upside', ordem: 'desc', exige: (l) => (l.research?.comPrecoAlvo || 0) >= CASAS_MINIMAS_UPSIDE,
      descricao: `potencial do preço-alvo mediano sobre o fechamento, com pelo menos ${CASAS_MINIMAS_UPSIDE} casas com alvo em real`,
    },
    formulaMagica: { campo: 'scores.magicRank', ordem: 'asc', descricao: `Fórmula Mágica de Greenblatt: posto no earnings yield (EBIT/EV) mais posto no retorno sobre capital (EBIT/(capital de giro operacional + imobilizado + propriedade para investimento)); fora financeiras, utilidade pública e rodovias (como no livro: o ativo da concessão não está no imobilizado), quem tem retorno sobre capital acima de ${ROIC_GREENBLATT_MAXIMO * 100}% (ativo fora do imobilizado) e quem tem um trimestre respondendo por mais de 60% do EBIT` },
  };
  const elegiveis = Object.values(linhas).filter(liquida);
  const rankings = {};
  for (const [nome, r] of Object.entries(RANKINGS)) {
    const lista = elegiveis
      .filter((l) => (!r.noPregao || l.dataPreco === dataPreco) && (!r.exige || r.exige(l)) && (!r.semDistorcao || !l.distorcoes?.[r.semDistorcao]))
      .map((l) => ({ p: l.prefixo, v: obter(l, r.campo), documentos: l.research?.documentos || 0 }))
      .filter((x) => fin(x.v) && (!r.aceita || r.aceita(x.v)))
      .sort((a, b) => (r.ordem === 'asc' ? a.v - b.v : b.v - a.v) || b.documentos - a.documentos || (a.p < b.p ? -1 : 1));
    rankings[nome] = lista.slice(0, TAMANHO_DO_RANKING).map((x) => x.p);
  }

  /*
   * Amplitude do mercado no último pregão, entre as mesmas líquidas: quantas
   * subiram, caíram e ficaram paradas (variação exatamente zero), e quantas
   * estão acima da média de 200 pregões. Papel que não negociou no pregão não
   * entra, senão a variação dele seria a de outro dia.
   */
  const noPregao = elegiveis.filter((l) => l.dataPreco === dataPreco && fin(l.retornos?.d1));
  const comMm = elegiveis.filter((l) => typeof l.risco?.acimaMm200 === 'boolean');
  const amplitude = {
    data: dataPreco,
    papeis: noPregao.length,
    altas: noPregao.filter((l) => l.retornos.d1 > 0).length,
    baixas: noPregao.filter((l) => l.retornos.d1 < 0).length,
    estaveis: noPregao.filter((l) => l.retornos.d1 === 0).length,
    acimaMm200Pct: comMm.length ? comMm.filter((l) => l.risco.acimaMm200).length / comMm.length : null,
  };

  const criterios = {
    liquidezMinima: LIQUIDEZ_MINIMA,
    medidaDeLiquidez: 'média dos últimos 42 pregões do volume financeiro (VOLTOT do COTAHIST) do papel principal, dia sem negócio conta zero',
    tipos: [...TIPOS_DE_EMPRESA],
    tamanho: TAMANHO_DO_RANKING,
    elegiveis: elegiveis.length,
    rankings: Object.fromEntries(Object.entries(RANKINGS).map(([k, r]) => [k, { campo: r.campo, ordem: r.ordem, descricao: r.descricao, semDistorcao: r.semDistorcao || null }])),
    percentis: 'percentil de mercado sobre o universo que negocia (ação, unit, BDR e ETF com o dado; empresa sem papel na base fica fora); a margem líquida em dois grupos, financeiras contra financeiras e as demais contra as demais, porque a receita do banco é margem financeira; PSR e giro não existem para financeira; de setor sobre o segmento da B3, subindo a subsetor e a setor quando o grupo tem menos de 3 empresas; 100 é sempre o melhor para o acionista',
    premissas: { multiplosNoTempo: PREMISSA_MULTIPLOS_NO_TEMPO, valuation: PREMISSAS_VALUATION, aliquotaRoic: ALIQUOTA_ROIC },
    // Onde a definição daqui diverge do Fundamentus e do Status Invest, e por quê (para o rótulo da tela).
    definicoes: DEFINICOES,
  };

  // ---- 10. Avisos da rodada.
  if (divergenciasDeAjuste) avisos.push(`${divergenciasDeAjuste} papéis com preço ajustado diferente entre o simulador e a API.`);
  const idadeProventos = baseProventos.geradoEm ? Math.round((Date.parse(`${dataPreco}T12:00:00Z`) - Date.parse(baseProventos.geradoEm)) / 864e5) : null;
  if (idadeProventos != null && idadeProventos > 7) avisos.push(`Base de proventos de ${baseProventos.geradoEm.slice(0, 10)}, ${idadeProventos} dias antes do último pregão: rode npm run proventos.`);

  const universo = {
    geradoEm: new Date().toISOString(),
    dataPreco,
    fonte: 'COTAHIST da B3 (preço, liquidez e classificação), eventos societários da B3, proventos do Fundamentus, '
      + 'DFP e ITR da CVM, quantidade de ações e setores da B3, CDI do Banco Central e acervo de research da casa '
      + '(só consenso de relatórios de empresa).',
    versao: 1,
    empresas: linhas,
    setores: { arvore: nosDaArvore, semSetor },
    mercado: { rankings, amplitude, criterios },
    // Foto do mercado para os cenários do sistema de valor (DI futuro, Selic, dólar, pre5, real10).
    valorMercado: valorMercado ? { geradoEm: valorMercado.geradoEm, fontes: valorMercado.fontes, agora: valorMercado.agora, desde: valorMercado.diario?.datas?.[0] || null } : null,
    valorAnalises: valorAnalises?.atualizadoEm ? { atualizadoEm: valorAnalises.atualizadoEm, empresas: Object.keys(valorAnalises.empresas || {}).length, acervoAte: valorAnalises.acervoAte || null } : null,
    papeis,
    avisos,
  };

  const tamanhoUniverso = gravar(SAIDA_UNIVERSO, universo);
  const tamanhoFichas = gravar(SAIDA_FICHAS, fichas);
  // Segundas classes com o resto da linha da empresa (balanços, valor de mercado, múltiplos, fatores, que
  // são da empresa e vão marcados em `fatoresDe`), num arquivo à parte: o site lê, o universo não conta.
  const classes = {};
  for (const [t2, { chave, linha: o }] of Object.entries(porClasse)) {
    const l = linhas[chave];
    if (!l || l.sucedidaPor) continue;
    classes[t2] = { ...l, ...o, fatoresDe: l.ticker };
  }
  const tamanhoClasses = gravar(path.join(CACHE, 'universo-classes.json'), { geradoEm: universo.geradoEm, dataPreco, classes });

  // ---- Resumo.
  const todas = Object.values(linhas);
  const conta = (f) => todas.filter(f).length;
  console.log(`  ${todas.length} linhas no universo: ${Object.entries(todas.reduce((m, l) => ({ ...m, [l.tipo || 'sem tipo']: (m[l.tipo || 'sem tipo'] || 0) + 1 }), {})).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  console.log(`  ${conta((l) => l.temFundamentos)} com demonstrações da CVM · ${conta((l) => l.temResearch)} com research · ${conta((l) => fin(l.valorDeMercado))} com valor de mercado · ${conta((l) => fin(l.preco))} com preço`);
  console.log(`  ${comAcoesNoTempo} com a quantidade de ações no tempo (CVM) no valor de mercado do passado`);
  console.log(`  ${elegiveis.length} líquidas (>= R$ ${(LIQUIDEZ_MINIMA / 1e6).toFixed(0)} mi/dia) · ${Object.keys(posto).length} na Fórmula Mágica · ${nosDaArvore.length} setores · ${semSetor.length} sem setor (${semSetor.join(', ')})`);
  console.log(`  amplitude em ${dataPreco}: ${amplitude.altas} altas, ${amplitude.baixas} baixas, ${amplitude.estaveis} estáveis · ${(amplitude.acimaMm200Pct * 100).toFixed(0)}% acima da MM200`);
  for (const a of avisos) console.log(`  AVISO: ${a}`);
  console.log(`  Gravado cache/universo.json (${mb(tamanhoUniverso)}) e cache/fichas.json (${mb(tamanhoFichas)})`);
  console.log(`  ${Object.keys(classes).length} segundas classes (cache/universo-classes.json, ${mb(tamanhoClasses)})`);
  console.log(`  Tempo: ${((agora() - t0) / 1000).toFixed(1)} s (empresas ${(tPassada1 / 1000).toFixed(1)} s)`);
  console.log('');
}

principal().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
