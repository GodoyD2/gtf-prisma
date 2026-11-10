// Guia de Ações: a cobertura mensal da casa (prévia local).
//
// A tabela é montada do universo de ações (cache/universo.json, o mesmo arquivo
// da área Estudo): preço, consenso das casas e indicadores são automáticos. O
// que a equipe decide é manual e mora num rascunho só, em data/guia.json:
// recomendação (não há regra automática), alvo próprio, nota interna, a marca
// de "conferida nesta edição" e os indicadores sobrepostos.
//
//   GET  /api/guia                 linhas da cobertura já com o rascunho por cima
//   GET  /api/guia?edicao=AAAA-MM  uma edição publicada, como foi congelada
//   GET  /api/guia-casas?ticker=X  o alvo de cada casa (12 meses) e as estatísticas do consenso
//   POST /api/guia-editar          { ops: [{ p, campo, valor, fonte? }] }, acrescenta ao registro
//   POST /api/guia-publicar        congela data/guia-edicoes/<AAAA-MM>.json (409 se já existe)
//
// Formato do rascunho:
//   { versao, config, papeis: { TICKER: { rec, alvo: { v, em, por, fonte }, nota, conf, manual } },
//     log: [{ em, por, p, campo, de, para }], salvoEm }
//   `fonte` é a origem do alvo escolhido: { tipo: 'casa' | 'mediana' | 'media' | 'recente' |
//   'proprio', casa, dt, n }, conferida no acervo antes de gravar (ver conferirFontes).
//
// Edição publicada não muda mais: o arquivo é criado com `wx` (falha se existir)
// e somente leitura. O rascunho segue vivo para o mês seguinte.
//
// PRÉVIA: grava em arquivo local. Em produção `data/` não existe e o lugar disso
// é uma linha do `sx_base`, como as permissões; fica para quando a tela sair da prévia.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { usuarioDoToken, autenticacaoConfigurada } from './_core.js';
import { acessoDe } from './_permissoes.js';
import { consultarAtivo } from './_sellside.js';
import { serieDoAtivo } from './_precos-ativo.js';
import { diasEntre, mediana, fonteLimpa, mesmaFonte, fPreco } from '../app/js/guia-regras.js';
import { RECS, CAMPOS_MANUAIS, ok, contagens, mudancas, agrupar, mesDaEdicao, mesSeguinte } from '../app/js/guia-regras.js';
import { nomeDaEmpresa } from '../app/js/nomes.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UNIVERSO = path.join(RAIZ, 'cache', 'universo.json');
// GUIA_DIR existe para o teste de publicação não congelar edição na pasta de verdade.
const pasta = () => process.env.GUIA_DIR || path.join(RAIZ, 'data');
const arquivoDoRascunho = () => path.join(pasta(), 'guia.json');
const pastaDasEdicoes = () => path.join(pasta(), 'guia-edicoes');

const FUSO = 'America/Sao_Paulo';
const hojeEmBrasilia = () => new Intl.DateTimeFormat('sv-SE', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/**
 * Quem entra na cobertura: ação com giro (R$ por dia) e com alvo de pelo menos duas casas.
 * Os limiares da fila de revisão (90 dias, 80%) são regra da tela e moram em guia-regras.js.
 */
const CONFIG_PADRAO = { liquidezMinima: 1e6, casasComAlvo: 2 };
const MAX_LOG = 5000;
const MAX_NOTA = 2000;

// ------------------------------------------------------------------ nomes

// Nome de leitura: o módulo único da tela e do servidor (mapa curado por prefixo
// e leitura automática do nome de pregão da B3), app/js/nomes.js.

// ------------------------------------------------------------------ faixas

/*
 * Os segmentos da B3 agrupados em faixas de leitura (25 na cobertura de hoje).
 *
 * A classificação da B3 separa demais para comparar pares ("Acessórios" e
 * "Calçados" são setores diferentes) e junta o que não se compara ("Automóveis
 * e Motocicletas" tem autopeça e locadora). A regra é por segmento; o que a B3
 * classifica de um jeito que a leitura não acompanha vai na lista por papel.
 */
const FAIXA_DO_SEGMENTO = {
  'Agricultura': 'Agronegócio', 'Açucar e Alcool': 'Agronegócio',
  'Alimentos Diversos': 'Alimentos e bebidas', 'Carnes e Derivados': 'Alimentos e bebidas', 'Cervejas e Refrigerantes': 'Alimentos e bebidas',
  'Laticínios': 'Alimentos e bebidas', 'Café': 'Alimentos e bebidas',
  'Bancos': 'Bancos',
  'Material Rodoviário': 'Bens de capital', 'Motores . Compressores e Outros': 'Bens de capital',
  'Automóveis e Motocicletas': 'Bens de capital', 'Máq. e Equip. Industriais': 'Bens de capital',
  'Material Aeronáutico e de Defesa': 'Bens de capital', 'Armas e Munições': 'Bens de capital',
  'Exploração de Rodovias': 'Concessões e transporte', 'Transporte Ferroviário': 'Concessões e transporte', 'Transporte Hidroviário': 'Concessões e transporte',
  'Transporte Aéreo': 'Concessões e transporte', 'Serviços de Apoio e Armazenagem': 'Concessões e transporte',
  'Incorporações': 'Construção e incorporação',
  'Serviços Educacionais': 'Educação',
  'Energia Elétrica': 'Energia elétrica',
  'Medicamentos e Outros Produtos': 'Farmácias e medicamentos',
  'Aluguel de carros': 'Locação e logística', 'Transporte Rodoviário': 'Locação e logística',
  'Minerais Metálicos': 'Mineração e siderurgia', 'Siderurgia': 'Mineração e siderurgia', 'Artefatos de Ferro e Aço': 'Mineração e siderurgia',
  'Artefatos de Cobre': 'Mineração e siderurgia',
  'Tecidos. Vestuário e Calçados': 'Moda e calçados', 'Acessórios': 'Moda e calçados', 'Calçados': 'Moda e calçados', 'Vestuário': 'Moda e calçados',
  'Fios e Tecidos': 'Moda e calçados',
  'Embalagens': 'Papel, celulose e madeira', 'Madeira': 'Papel, celulose e madeira', 'Papel e Celulose': 'Papel, celulose e madeira',
  'Distribuição de Combustíveis': 'Petróleo, gás e combustíveis', 'Equipamentos e Serviços': 'Petróleo, gás e combustíveis',
  'Exploração. Refino e Distribuição': 'Petróleo, gás e combustíveis', 'Gás': 'Petróleo, gás e combustíveis',
  'Petroquímicos': 'Química', 'Químicos Diversos': 'Química', 'Fertilizantes e Defensivos': 'Química',
  'Água e Saneamento': 'Saneamento',
  'Serv.Méd.Hospit..Análises e Diagnósticos': 'Saúde', 'Equipamentos': 'Saúde',
  'Resseguradoras': 'Seguros e serviços financeiros', 'Seguradoras': 'Seguros e serviços financeiros',
  'Serviços Financeiros Diversos': 'Seguros e serviços financeiros', 'Corretoras de Seguros e Resseguros': 'Seguros e serviços financeiros',
  'Gestão de Recursos e Investimentos': 'Seguros e serviços financeiros', 'Soc. Crédito e Financiamento': 'Seguros e serviços financeiros',
  'Serviços Diversos': 'Serviços industriais',
  'Exploração de Imóveis': 'Shoppings e propriedades',
  'Alimentos': 'Supermercados',
  'Computadores e Equipamentos': 'Tecnologia', 'Programas e Serviços': 'Tecnologia',
  'Telecomunicações': 'Telecomunicações',
  'Eletrodomésticos': 'Varejo e consumo', 'Produtos Diversos': 'Varejo e consumo', 'Produtos de Uso Pessoal': 'Varejo e consumo',
  'Utilidades Domésticas': 'Varejo e consumo', 'Móveis': 'Varejo e consumo', 'Programas de Fidelização': 'Varejo e consumo',
  'Atividades Esportivas': 'Viagens e lazer', 'Viagens e Turismo': 'Viagens e lazer', 'Hotéis e Restaurantes': 'Viagens e lazer',
  'Restaurante e Similares': 'Viagens e lazer', 'Produção de Eventos e Shows': 'Viagens e lazer',
};
/** Onde a regra por segmento erra: a B3 põe a Automob com as autopeças e a Simpar como holding. */
const FAIXA_DO_PAPEL = { AMOB3: 'Locação e logística', SIMH3: 'Locação e logística' };

/** Segmento que ninguém mapeou vira faixa com o próprio nome, em vez de sumir num "Outros". */
function faixaDe(ticker, segmento) {
  return FAIXA_DO_PAPEL[ticker] || FAIXA_DO_SEGMENTO[segmento]
    || String(segmento || 'Outros').replace(/\s*\.\s*/g, ', ').replace(/,\s*$/, '');
}


// ------------------------------------------------------- cobertura fixa
/*
 * Setores com lista definida pela equipe (10/11/2026): só estes papéis entram,
 * na ordem e na faixa dadas. Os demais setores seguem a regra automática, sem
 * as empresas pequenas (valor de mercado abaixo de VALOR_MINIMO).
 */
const LISTA_FIXA = {
  'Saneamento': ['SBSP3', 'SAPR11', 'CSMG3', 'ORVR3'],
  'Telecomunicações': ['VIVT3', 'TIMS3', 'BRST3'],
  'Energia elétrica': ['AXIA3', 'EQTL3', 'CPLE3', 'CMIG4', 'EGIE3', 'CPFE3', 'ENGI11', 'ENEV3', 'AURE3', 'TAEE11', 'ISAE4', 'ALUP11', 'LIGT3'],
  'Construção civil': ['CYRE3', 'EZTC3', 'MRVE3', 'DIRR3', 'CURY3', 'TEND3', 'EVEN3', 'JHSF3', 'MDNE3', 'LAVV3', 'TRIS3', 'PLPL3', 'MELK3'],
  'Material de construção': ['DXCO3'],
  'Bancos': ['ITUB4', 'BBDC4', 'BBAS3', 'SANB11', 'BPAC11', 'ITSA4', 'ABCB4', 'BRSR6', 'PINE4', 'BMEB4', 'BMGB4', 'INBR34', 'ROXO34'],
  'Seguradoras': ['BBSE3', 'PSSA3', 'CXSE3', 'IRBR3', 'WIZC3'],
  'Serviços financeiros': ['B3SA3', 'BRBI11', 'XPBR31'],
  'Concessões': ['MOTV3', 'ECOR3'],
  'Logística e transportes': ['RAIL3', 'JSLG3', 'SIMH3'],
  'Aluguel de veículos': ['RENT3', 'MOVI3', 'VAMO3'],
  'Autopeças': ['LEVE3', 'TUPY3', 'FRAS3', 'RAPT4', 'MYPK3', 'POMO4'],
};
const FAIXA_FIXA = Object.fromEntries(Object.entries(LISTA_FIXA).flatMap(([f, ts]) => ts.map((t) => [t, f])));
/** Faixas automáticas que as listas fixas substituem por inteiro. */
const FAIXAS_SUBSTITUIDAS = new Set(['Saneamento', 'Telecomunicações', 'Energia elétrica', 'Construção e incorporação', 'Bancos',
  'Seguros e serviços financeiros', 'Concessões e transporte', 'Locação e logística']);
/** Segmentos de autopeça dentro de "Bens de capital e autopeças": saem, a lista fixa cobre. */
const SEGMENTOS_SUBSTITUIDOS = new Set(['Material Rodoviário', 'Automóveis e Motocicletas']);
const VALOR_MINIMO = 1e9;
/** Abaixo do corte, mas mantidas pela equipe (10/11/2026). */
const MANTIDAS_ABAIXO_DO_CORTE = new Set(['QUAL3', 'CASH3', 'CVCB3', 'JALL3', 'BHIA3', 'SOJA3', 'ANIM3']);

// ---------------------------------------------------------------- universo

let universoLido = null;
let carimboDoUniverso = null;
/** O universo é regravado com o servidor de pé (`npm run universo`): relê quando o arquivo muda. */
function lerUniverso() {
  let st = null;
  try { st = fs.statSync(UNIVERSO); } catch { return null; }
  const carimbo = `${st.mtimeMs}|${st.size}`;
  if (universoLido && carimbo === carimboDoUniverso) return universoLido;
  try {
    universoLido = JSON.parse(fs.readFileSync(UNIVERSO, 'utf8'));
    carimboDoUniverso = carimbo;
  } catch { /* gravação pela metade: vale a leitura anterior */ }
  return universoLido;
}

const num = (v) => (ok(v) ? v : null);

function linhasDoUniverso(universo, config) {
  const saida = [];
  const empresas = Object.values(universo?.empresas || {});
  const porTicker = new Map();
  for (const e of empresas) for (const t of [e.ticker, ...(e.tickers || [])]) porTicker.set(t, e);
  const escolhidas = [];
  for (const [t, f] of Object.entries(FAIXA_FIXA)) {
    const e = porTicker.get(t);
    if (e) escolhidas.push({ e: { ...e, ticker: t }, faixa: f });
  }
  for (const e of empresas) {
    const research = e.research || {};
    if (FAIXA_FIXA[e.ticker] || (e.tickers || []).some((t) => FAIXA_FIXA[t])) continue;
    if (e.tipo !== 'acao' || !(e.liquidez >= config.liquidezMinima) || !((research.comPrecoAlvo || 0) >= config.casasComAlvo)) continue;
    if (!(e.valorDeMercado >= VALOR_MINIMO) && !MANTIDAS_ABAIXO_DO_CORTE.has(e.ticker)) continue;
    const faixa = faixaDe(e.ticker, e.segmento);
    if (FAIXAS_SUBSTITUIDAS.has(faixa) || SEGMENTOS_SUBSTITUIDOS.has(e.segmento)) continue;
    escolhidas.push({ e, faixa });
  }
  for (const { e, faixa: faixaEscolhida } of escolhidas) {
    const research = e.research || {};
    const ind = e.indicadores || {};
    const ret = e.retornos || {};
    saida.push({
      t: e.ticker,
      n: e.nome,
      nome: nomeDaEmpresa(e.ticker, e.nome) || e.ticker,
      s: e.setor || '',
      ss: e.subsetor || '',
      seg: e.segmento || '',
      faixa: faixaEscolhida,
      p: num(e.preco),
      dp: e.dataPreco || null,
      a: num(research.alvoMediano),
      nc: research.comPrecoAlvo || 0,
      ult: research.ultimo || null,
      vm: num(e.valorDeMercado),
      liq: num(e.liquidez),
      l: num(ind.lucro12m),
      roe: num(ind.roe),
      pvp: num(ind.pvp),
      // LPA por papel cotado: com duas classes de preço diferente é ele que conversa com o P/L.
      lpa: num(ind.lpaPapel) ?? num(ind.lpa),
      pl: num(ind.pl),
      ev: num(ind.evEbitda),
      dy: num(ind.dy),
      ytd: num(ret.ytd),
      a1: num(ret.a1),
    });
  }
  return saida.sort((a, b) => a.t.localeCompare(b.t));
}

// ---------------------------------------------------------------- rascunho

const rascunhoVazio = () => ({ versao: 1, config: { ...CONFIG_PADRAO }, papeis: {}, log: [], salvoEm: null });

function lerRascunho() {
  let dados = null;
  try { dados = JSON.parse(fs.readFileSync(arquivoDoRascunho(), 'utf8')); } catch { dados = null; }
  const base = rascunhoVazio();
  if (!dados || typeof dados !== 'object') return base;
  return {
    versao: 1,
    config: {
      liquidezMinima: ok(dados.config?.liquidezMinima) ? dados.config.liquidezMinima : base.config.liquidezMinima,
      casasComAlvo: ok(dados.config?.casasComAlvo) ? dados.config.casasComAlvo : base.config.casasComAlvo,
    },
    papeis: dados.papeis && typeof dados.papeis === 'object' ? dados.papeis : {},
    log: Array.isArray(dados.log) ? dados.log : [],
    salvoEm: dados.salvoEm || null,
  };
}

/** Grava por renomeação: quem lê nunca pega o arquivo pela metade. */
function gravarRascunho(rascunho) {
  fs.mkdirSync(pasta(), { recursive: true });
  const destino = arquivoDoRascunho();
  fs.writeFileSync(`${destino}.tmp`, JSON.stringify(rascunho, null, 2));
  fs.renameSync(`${destino}.tmp`, destino);
}

const manualVazio = () => ({ rec: null, alvo: null, nota: '', conf: false, manual: {} });
function manualDe(rascunho, ticker) {
  const e = rascunho.papeis[ticker];
  if (!e || typeof e !== 'object') return manualVazio();
  return {
    rec: RECS.includes(e.rec) ? e.rec : null,
    // Alvo gravado antes de existir fonte é o digitado pela equipe.
    alvo: ok(e.alvo?.v) && e.alvo.v > 0 ? { v: e.alvo.v, em: e.alvo.em || null, por: e.alvo.por || null, fonte: fonteLimpa(e.alvo.fonte) || { tipo: 'proprio' } } : null,
    nota: typeof e.nota === 'string' ? e.nota : '',
    conf: e.conf === true,
    manual: Object.fromEntries(Object.entries(e.manual || {}).filter(([c, v]) => CAMPOS_MANUAIS.includes(c) && ok(v))),
  };
}
const ehVazio = (e) => !e.rec && !e.alvo && !e.nota && !e.conf && !Object.keys(e.manual).length;

/** A linha automática com a parte manual por cima. */
function juntar(linha, e) {
  return { ...linha, rec: e.rec, alvoProprio: e.alvo, nota: e.nota, conf: e.conf, manual: e.manual };
}

// ----------------------------------------------------------------- edições

const ID_DE_EDICAO = /^\d{4}-(0[1-9]|1[0-2])$/;

function lerEdicao(id) {
  if (!ID_DE_EDICAO.test(String(id))) return null;
  try { return JSON.parse(fs.readFileSync(path.join(pastaDasEdicoes(), `${id}.json`), 'utf8')); } catch { return null; }
}

/** Edições publicadas, da mais antiga para a mais nova. Só o cabeçalho de cada uma. */
function listarEdicoes() {
  let nomes = [];
  try { nomes = fs.readdirSync(pastaDasEdicoes()); } catch { return []; }
  const lista = [];
  for (const nome of nomes.sort()) {
    const id = nome.replace(/\.json$/, '');
    if (!nome.endsWith('.json') || !ID_DE_EDICAO.test(id)) continue;
    const e = lerEdicao(id);
    if (!e) continue;
    lista.push({ id, mes: mesDaEdicao(id), publicadaEm: e.publicadaEm || null, por: e.por || null, companhias: e.linhas?.length || 0, mudancas: e.diff?.total ?? null });
  }
  return lista;
}

/** O rascunho é sempre a edição seguinte à última publicada, nunca antes do mês corrente. */
function idDoRascunho(publicadas, hoje) {
  const atual = hoje.slice(0, 7);
  const ultima = publicadas.length ? publicadas[publicadas.length - 1].id : null;
  return ultima && ultima >= atual ? mesSeguinte(ultima) : atual;
}

/** O que a comparação precisa da edição anterior: recomendação e alvo próprio de cada papel. */
function resumoDaAnterior(edicao) {
  if (!edicao) return null;
  const papeis = {};
  for (const r of edicao.linhas || []) papeis[r.t] = { nome: r.nome, rec: r.rec || null, alvo: ok(r.alvoProprio?.v) ? r.alvoProprio.v : null };
  return { id: edicao.id, mes: mesDaEdicao(edicao.id), publicadaEm: edicao.publicadaEm || null, papeis };
}

// ------------------------------------------------------------------ acesso

/*
 * A área é a mesma de Ações e research (`ativo`). Dentro dela, o papel na tela:
 * administrador publica; quem edita carteira edita o rascunho; o resto só lê.
 * Sem login configurado (servidor local) não há quem restringir, e quem grava
 * assina como "preview".
 */
async function quemPede(token) {
  if (!autenticacaoConfigurada()) return { papel: 'publicador', por: 'preview', local: true };
  const usuario = await usuarioDoToken(token);
  if (!usuario) return { erro: { status: 401, body: { erro: 'Faça login no Prisma.', precisaLogin: true } } };
  let acesso;
  try { acesso = await acessoDe(usuario); } catch (e) { return { erro: { status: 502, body: { erro: e.message } } }; }
  if (acesso.bloqueado) return { erro: { status: 403, body: { erro: 'Seu acesso ao Prisma está suspenso. Fale com o administrador.' } } };
  if (!acesso.admin && !acesso.areas?.ativo) return { erro: { status: 403, body: { erro: 'Você não tem acesso a esta área do Prisma.', semAcesso: 'ativo' } } };
  return { papel: acesso.admin ? 'publicador' : acesso.editar ? 'editor' : 'leitor', por: usuario.email || usuario.id, local: false };
}

// ------------------------------------------------------------------ leitura

function montarRascunho() {
  const universo = lerUniverso();
  if (!universo) return null;
  const rascunho = lerRascunho();
  const hoje = hojeEmBrasilia();
  const linhas = linhasDoUniverso(universo, rascunho.config).map((l) => juntar(l, manualDe(rascunho, l.t)));
  const publicadas = listarEdicoes();
  const id = idDoRascunho(publicadas, hoje);
  const anterior = publicadas.length ? resumoDaAnterior(lerEdicao(publicadas[publicadas.length - 1].id)) : null;
  return { universo, rascunho, hoje, linhas, publicadas, id, anterior };
}

function responderRascunho(quem) {
  const m = montarRascunho();
  if (!m) return { status: 503, body: { erro: 'O universo de ações não está nesta máquina. Rode `npm run universo`.' } };
  return {
    status: 200,
    body: {
      estado: 'rascunho',
      edicao: { id: m.id, mes: mesDaEdicao(m.id) },
      hoje: m.hoje,
      precosDe: m.universo.dataPreco || null,
      universoDe: m.universo.geradoEm || null,
      salvoEm: m.rascunho.salvoEm,
      papel: quem.papel,
      local: quem.local,
      config: m.rascunho.config,
      linhas: m.linhas,
      log: m.rascunho.log,
      anterior: m.anterior,
      edicoes: m.publicadas,
    },
  };
}

function responderEdicao(id, quem) {
  const e = lerEdicao(id);
  if (!e) return { status: 404, body: { erro: `A edição ${id} não foi publicada.` } };
  return {
    status: 200,
    body: {
      estado: 'publicada',
      edicao: { id: e.id, mes: mesDaEdicao(e.id), publicadaEm: e.publicadaEm, por: e.por },
      hoje: e.elaboradoEm,
      precosDe: e.precosDe,
      salvoEm: e.publicadaEm,
      papel: quem.papel,
      local: quem.local,
      config: e.config,
      linhas: e.linhas,
      log: e.log || [],
      anterior: e.anterior || null,
      diff: e.diff || null,
      edicoes: listarEdicoes(),
    },
  };
}

// --------------------------------------------------------- alvos das casas

const centavos = (v) => Math.round(v * 100) / 100;

/*
 * A palavra mais recente de cada casa sobre a empresa, nos últimos 12 meses.
 *
 * É a mesma consulta da página da empresa (`consultarAtivo`), com a série de
 * preço junto para o alvo fora de escala sair marcado. Só alvo em real e dentro
 * da escala `conta`: é o que entra em mediana, média, mínimo e máximo, e o que
 * a tela deixa escolher. Alvo em dólar (ADR) e alvo fora de escala aparecem na
 * lista, sem potencial e sem entrar em conta nenhuma.
 */
async function casasDoPapel(ticker, preco, hoje) {
  const serie = await serieDoAtivo(ticker);
  const a = await consultarAtivo(ticker, { meses: 12, serie });
  const casas = (a.encontrado ? a.porCasa : []).map((c) => {
    const moeda = c.moeda || 'BRL';
    const alvo = ok(c.precoAlvo) && c.precoAlvo > 0 ? c.precoAlvo : null;
    const conta = alvo !== null && moeda === 'BRL' && !c.foraDeEscala;
    return {
      casa: c.casa,
      dt: c.dt,
      dias: diasEntre(c.dt, hoje),
      rec: c.rating || null,
      recBruta: c.ratingBruto || null,
      alvo,
      moeda,
      conta,
      pot: conta && ok(preco) && preco > 0 ? alvo / preco - 1 : null,
      fora: c.foraDeEscala ? { razao: c.foraDeEscala.razao, precoNaData: c.foraDeEscala.precoNaData } : null,
      chave: c.chave || null,
    };
  }).sort((x, y) => (x.dt < y.dt ? 1 : x.dt > y.dt ? -1 : String(x.casa).localeCompare(String(y.casa), 'pt-BR')));

  const validas = casas.filter((c) => c.conta);
  const alvos = validas.map((c) => c.alvo);
  const ultima = validas.length ? validas[0].dt : null;
  const daUltima = validas.filter((c) => c.dt === ultima);
  const conta = (rec) => casas.filter((c) => c.rec === rec).length;
  return {
    ticker,
    p: num(preco),
    encontrado: !!a.encontrado,
    acervoDe: a.geradoEm || null,
    // O acervo agrupa por empresa: quando as casas cobrem outra classe (PETR4 para a PETR3), a tela avisa.
    principal: a.principal || null,
    casas,
    consenso: {
      casas: casas.length,
      comAlvo: validas.length,
      mediana: mediana(alvos),
      media: alvos.length ? centavos(alvos.reduce((x, y) => x + y, 0) / alvos.length) : null,
      minimo: alvos.length ? Math.min(...alvos) : null,
      maximo: alvos.length ? Math.max(...alvos) : null,
      ultima,
      // Duas casas no mesmo dia: não existe "a mais recente", e a escolha é pela tabela.
      recente: daUltima.length === 1 ? { casa: daUltima[0].casa, dt: daUltima[0].dt, alvo: daUltima[0].alvo } : null,
      empatadas: daUltima.length > 1 ? daUltima.map((c) => c.casa) : [],
      emOutraMoeda: casas.filter((c) => c.alvo !== null && c.moeda !== 'BRL').length,
      foraDeEscala: casas.filter((c) => c.fora).length,
      compra: conta('compra'),
      neutro: conta('neutro'),
      venda: conta('venda'),
    },
  };
}

async function responderCasas(query) {
  const ticker = String(query.ticker || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(ticker)) return { status: 400, body: { erro: 'Informe o papel: /api/guia-casas?ticker=ITUB4.' } };
  const universo = lerUniverso();
  if (!universo) return { status: 503, body: { erro: 'O universo de ações não está nesta máquina. Rode `npm run universo`.' } };
  const linha = linhasDoUniverso(universo, lerRascunho().config).find((l) => l.t === ticker);
  if (!linha) return { status: 404, body: { erro: `${ticker}: fora da cobertura do guia.` } };
  const d = await casasDoPapel(ticker, linha.p, hojeEmBrasilia());
  // `consensoDaTabela` é o que a linha do guia usa (universo da noite): a tela avisa se o acervo já andou.
  return { status: 200, body: { ...d, nome: linha.nome, dp: linha.dp, hoje: hojeEmBrasilia(), consensoDaTabela: { a: linha.a, nc: linha.nc, ult: linha.ult } } };
}

/*
 * A origem do alvo é conferida no acervo antes de ir para o rascunho.
 *
 * A tela manda "R$ 54, da BTG"; o que fica gravado é o que o acervo confirma
 * (a casa, a data do relatório, quantas casas na média). Valor que a fonte não
 * sustenta é recusado: o registro não pode dizer "BTG" num número que a BTG
 * não publicou. Alvo digitado não tem o que conferir e entra como 'proprio'.
 */
async function conferirFontes(ops, hoje) {
  const consultas = new Map();
  const saida = [];
  for (const op of ops) {
    if (String(op?.campo || '') !== 'alvo') { saida.push(op); continue; }
    const ticker = String(op?.p || '').trim().toUpperCase();
    if (op.valor === null || op.valor === '' || op.valor === undefined) { saida.push({ ...op, fonte: null }); continue; }
    const pedida = fonteLimpa(op.fonte);
    if (op.fonte != null && !pedida) throw new Error(`${ticker || '?'}: origem do alvo não reconhecida.`);
    if (!pedida || pedida.tipo === 'proprio') { saida.push({ ...op, fonte: { tipo: 'proprio' } }); continue; }

    const v = Number(op.valor);
    if (!consultas.has(ticker)) consultas.set(ticker, await casasDoPapel(ticker, null, hoje));
    const d = consultas.get(ticker);
    const c = d.consenso;
    const bate = (x) => ok(x) && Math.abs(x - v) < 0.005;
    const recusa = (oQue, x) => new Error(`${ticker}: ${oQue} no acervo é R$ ${fPreco(x)}, não R$ ${fPreco(v)}. Recarregue os alvos das casas.`);
    let fonte = null;
    if (pedida.tipo === 'casa') {
      const linha = d.casas.find((x) => x.conta && x.casa === pedida.casa);
      if (!linha) throw new Error(`${ticker}: ${pedida.casa || 'a casa'} não tem alvo em reais nos últimos 12 meses.`);
      if (!bate(linha.alvo)) throw recusa(`o alvo de ${linha.casa}`, linha.alvo);
      fonte = { tipo: 'casa', casa: linha.casa, dt: linha.dt };
    } else if (pedida.tipo === 'recente') {
      if (!c.recente) throw new Error(`${ticker}: ${c.empatadas.length ? `${c.empatadas.join(' e ')} revisaram no mesmo dia; escolha a casa` : 'nenhuma casa com alvo em reais nos últimos 12 meses'}.`);
      if (!bate(c.recente.alvo)) throw recusa(`o alvo mais recente (${c.recente.casa})`, c.recente.alvo);
      fonte = { tipo: 'recente', casa: c.recente.casa, dt: c.recente.dt };
    } else {
      const x = pedida.tipo === 'media' ? c.media : c.mediana;
      if (!ok(x)) throw new Error(`${ticker}: nenhuma casa com alvo em reais nos últimos 12 meses.`);
      if (!bate(x)) throw recusa(pedida.tipo === 'media' ? 'a média das casas' : 'a mediana das casas', x);
      fonte = { tipo: pedida.tipo, n: c.comAlvo, dt: c.ultima };
    }
    saida.push({ ...op, fonte });
  }
  return saida;
}

// ------------------------------------------------------------------ edição

const textoDaRec = (v) => {
  const s = String(v ?? '').trim().toUpperCase();
  if (!s) return null;
  return { C: 'COMPRA', N: 'NEUTRO', V: 'VENDA' }[s] || s;
};

const SEM_REGISTRO = Symbol('mudou sem registro');

/**
 * Aplica uma operação num papel. Devolve a entrada do registro, `SEM_REGISTRO`
 * quando mudou algo que não se registra, `null` quando nada mudou, ou lança com
 * a mensagem do que está errado.
 */
function aplicar(e, linha, op, quando, por) {
  const campo = String(op.campo || '');
  const entrada = (de, para, extra = {}) => ({ em: quando, por, p: linha.t, campo, de, para, ...extra });

  if (campo === 'rec') {
    const para = textoDaRec(op.valor);
    if (para && !RECS.includes(para)) throw new Error(`${linha.t}: recomendação "${op.valor}" não existe. Use COMPRA, NEUTRO ou VENDA.`);
    if (e.rec === para) return null;
    const de = e.rec;
    e.rec = para;
    return entrada(de, para);
  }

  if (campo === 'alvo') {
    const para = op.valor === null || op.valor === '' || op.valor === undefined ? null : Number(op.valor);
    if (para !== null && !(ok(para) && para > 0 && para < 1e7)) throw new Error(`${linha.t}: preço-alvo inválido.`);
    const de = e.alvo ? e.alvo.v : null;
    // A fonte chega conferida (conferirFontes). Mesmo valor com outra origem é mudança e entra no registro.
    const fonte = para === null ? null : fonteLimpa(op.fonte) || { tipo: 'proprio' };
    const fonteAntes = e.alvo ? fonteLimpa(e.alvo.fonte) || { tipo: 'proprio' } : null;
    if (de === para && mesmaFonte(fonteAntes, fonte)) return null;
    e.alvo = para === null ? null : { v: para, em: quando, por, fonte };
    // O consenso do momento vai junto: o registro diz "de consenso R$ X" e o X muda com o tempo.
    return entrada(de, para, { cons: linha.a, ...(fonte ? { fonte } : {}), ...(fonteAntes ? { fonteDe: fonteAntes } : {}) });
  }

  if (campo === 'nota') {
    const para = String(op.valor ?? '').slice(0, MAX_NOTA).trim();
    if (e.nota === para) return null;
    const de = e.nota;
    e.nota = para;
    // O texto da nota é interno e não vai para o registro: só o fato.
    return entrada(de ? 'com nota' : '', !para ? 'nota removida' : de ? 'nota editada' : 'nota adicionada');
  }

  if (campo === 'conf') {
    const para = op.valor === true;
    if (e.conf === para) return null;
    e.conf = para;
    // Marca de trabalho da fila, não decisão: muda o rascunho sem entrar no registro.
    return SEM_REGISTRO;
  }

  if (campo.startsWith('manual.')) {
    const c = campo.slice(7);
    if (!CAMPOS_MANUAIS.includes(c)) throw new Error(`${linha.t}: o indicador "${c}" não aceita valor digitado.`);
    const para = op.valor === null || op.valor === '' || op.valor === undefined ? null : Number(op.valor);
    if (para !== null && !ok(para)) throw new Error(`${linha.t}: valor inválido para ${c}.`);
    const de = c in e.manual ? e.manual[c] : null;
    if (de === para) return null;
    if (para === null) delete e.manual[c]; else e.manual[c] = para;
    return entrada(de, para, { auto: linha[c] });
  }

  throw new Error(`Campo "${campo}" não existe no guia.`);
}

async function editar(body, quem) {
  if (quem.papel === 'leitor') return { status: 403, body: { erro: 'Seu acesso ao guia é de leitura.' } };
  const pedidas = Array.isArray(body?.ops) ? body.ops : null;
  if (!pedidas || !pedidas.length) return { status: 400, body: { erro: 'Envie { ops: [{ p, campo, valor }] }.' } };
  if (pedidas.length > 600) return { status: 400, body: { erro: 'Operações demais numa chamada só.' } };

  const universo = lerUniverso();
  if (!universo) return { status: 503, body: { erro: 'O universo de ações não está nesta máquina.' } };
  // A única espera fica antes da leitura do rascunho: conferir no acervo a origem de cada alvo.
  let ops;
  try { ops = await conferirFontes(pedidas, hojeEmBrasilia()); } catch (erro) { return { status: 400, body: { erro: erro.message } }; }
  // Lê, aplica e grava no mesmo passo síncrono: duas chamadas não se atropelam.
  const rascunho = lerRascunho();
  const cobertura = new Map(linhasDoUniverso(universo, rascunho.config).map((l) => [l.t, l]));
  const quando = new Date().toISOString();
  const tocados = new Map();
  const novos = [];
  let mudou = false;
  try {
    for (const op of ops) {
      const ticker = String(op?.p || '').trim().toUpperCase();
      const linha = cobertura.get(ticker);
      if (!linha) throw new Error(`${ticker || '?'}: fora da cobertura do guia.`);
      if (!tocados.has(ticker)) tocados.set(ticker, manualDe(rascunho, ticker));
      const entrada = aplicar(tocados.get(ticker), linha, op, quando, quem.por);
      if (entrada) mudou = true;
      if (entrada && entrada !== SEM_REGISTRO) novos.push(entrada);
    }
  } catch (erro) {
    return { status: 400, body: { erro: erro.message } };
  }

  const papeis = {};
  for (const [ticker, e] of tocados) {
    if (ehVazio(e)) delete rascunho.papeis[ticker]; else rascunho.papeis[ticker] = e;
    papeis[ticker] = { rec: e.rec, alvoProprio: e.alvo, nota: e.nota, conf: e.conf, manual: e.manual };
  }
  if (mudou) {
    // O registro guarda o mais recente primeiro, como a tela mostra.
    rascunho.log = [...novos.reverse(), ...rascunho.log].slice(0, MAX_LOG);
    rascunho.salvoEm = quando;
    gravarRascunho(rascunho);
  }
  return { status: 200, body: { ok: true, alteradas: novos.length, salvoEm: rascunho.salvoEm, papeis, log: novos } };
}

// -------------------------------------------------------------- publicação

function publicar(body, quem) {
  if (quem.papel !== 'publicador') return { status: 403, body: { erro: 'Só quem tem acesso de publicador congela a edição.' } };
  const m = montarRascunho();
  if (!m) return { status: 503, body: { erro: 'O universo de ações não está nesta máquina.' } };
  const id = body?.id ? String(body.id) : m.id;
  if (!ID_DE_EDICAO.test(id)) return { status: 400, body: { erro: 'A edição é identificada por AAAA-MM.' } };
  const ultima = m.publicadas.length ? m.publicadas[m.publicadas.length - 1].id : null;
  if (ultima && id < ultima) return { status: 409, body: { erro: `Já existe uma edição mais nova (${mesDaEdicao(ultima)}): não dá para publicar ${mesDaEdicao(id)} depois dela.` } };

  const quando = new Date().toISOString();
  const edicao = {
    versao: 1,
    id,
    mes: mesDaEdicao(id),
    publicadaEm: quando,
    por: quem.por,
    elaboradoEm: m.hoje,
    precosDe: m.universo.dataPreco || null,
    config: m.rascunho.config,
    linhas: m.linhas,
    faixas: agrupar(m.linhas).map((g) => ({ nome: g.nome, companhias: g.linhas.length })),
    contagens: contagens(m.linhas, m.hoje),
    anterior: m.anterior ? { id: m.anterior.id, mes: m.anterior.mes, publicadaEm: m.anterior.publicadaEm, papeis: m.anterior.papeis } : null,
    diff: mudancas(m.linhas, m.anterior),
    log: m.rascunho.log,
  };

  fs.mkdirSync(pastaDasEdicoes(), { recursive: true });
  const destino = path.join(pastaDasEdicoes(), `${id}.json`);
  try {
    // `wx`: falha se o arquivo existir. Edição publicada não se sobrescreve, nem por corrida.
    fs.writeFileSync(destino, JSON.stringify(edicao, null, 2), { flag: 'wx', mode: 0o444 });
  } catch (erro) {
    if (erro.code === 'EEXIST') return { status: 409, body: { erro: `A edição ${mesDaEdicao(id)} já foi publicada e não muda mais.`, edicao: id } };
    throw erro;
  }

  // O rascunho segue para o mês seguinte: recomendações, alvos e notas ficam;
  // a marca de "conferida nesta edição" e o registro recomeçam.
  const rascunho = m.rascunho;
  for (const ticker of Object.keys(rascunho.papeis)) {
    const e = manualDe(rascunho, ticker);
    e.conf = false;
    if (ehVazio(e)) delete rascunho.papeis[ticker]; else rascunho.papeis[ticker] = e;
  }
  rascunho.log = [];
  rascunho.salvoEm = quando;
  gravarRascunho(rascunho);

  return { status: 200, body: { ok: true, edicao: { id, mes: edicao.mes, publicadaEm: quando, por: quem.por }, companhias: edicao.linhas.length, mudancas: edicao.diff.total, proxima: mesSeguinte(id) } };
}

// ------------------------------------------------------------------ entrada

/** `acao`: 'ler' | 'casas' | 'editar' | 'publicar'. Devolve { status, body }, como os outros módulos. */
export async function executarGuia({ acao, method = 'GET', query = {}, body = null, token = null }) {
  const esperado = acao === 'ler' || acao === 'casas' ? 'GET' : 'POST';
  if (method !== esperado) return { status: 405, body: { erro: 'Método não permitido' } };
  const quem = await quemPede(token);
  if (quem.erro) return quem.erro;
  if (acao === 'ler') return query.edicao ? responderEdicao(String(query.edicao), quem) : responderRascunho(quem);
  if (acao === 'casas') return responderCasas(query);
  if (acao === 'editar') return editar(body, quem);
  if (acao === 'publicar') return publicar(body, quem);
  return { status: 404, body: { erro: 'Rota não encontrada' } };
}
