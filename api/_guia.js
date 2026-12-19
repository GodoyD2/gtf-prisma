// Guia de Ações e Guia de BDRs: a cobertura mensal da casa.
//
// A tabela é montada do universo de ações (cache/universo.json, o mesmo arquivo
// da área Estudo; na Vercel, o pacote api/_ativo-universo.js): preço, consenso
// das casas e indicadores são automáticos. O que a equipe decide é manual e mora
// num rascunho só: recomendação (não há regra automática), alvo próprio, nota
// interna, a marca de "conferida nesta edição" e os indicadores sobrepostos.
//
// São dois livros com o mesmo funcionamento (LIVROS, abaixo): o de ações e o de BDRs
// (desde 13/11/2026). Cada um tem o seu rascunho e as suas edições; o que muda entre
// eles é quem entra na cobertura e quais colunas cada linha traz.
//
//   GET  ?acao=guia                 rascunho (quem edita ou publica) ou a última edição (quem só lê)
//   GET  ?acao=guia&edicao=AAAA-MM  uma edição publicada, como foi congelada
//   GET  ?acao=guia-casas&ticker=X  o alvo de cada casa (12 meses) e as estatísticas do consenso
//   POST ?acao=guia-editar          { ops: [{ p, campo, valor, fonte? }] }, acrescenta ao registro
//   POST ?acao=guia-publicar        congela a edição (409 se já existe)
//   (o Guia de BDRs pelas mesmas ações com o prefixo guia-bdrs: guia-bdrs, guia-bdrs-casas, ...)
// (em produção por /api/data?acao=...; no server.js também por /api/<acao>)
//
// Onde mora (linhas do `sx_base`, como as permissões):
//   guia:rascunho                    { versao, config, papeis, log, salvoEm }, gravado condicionado
//                                    ao carimbo lido (PATCH atualizado_em=eq.<lido>): quem leu antes
//                                    de outra gravação não a desfaz.
//   guia:edicao:<AAAA-MM>[-rN]       a edição congelada. Só se INSERE (POST sem merge): id repetido
//                                    é 409 do próprio banco, e não existe caminho que altere ou apague.
//   guia-bdrs:rascunho, guia-bdrs:edicao:<AAAA-MM>[-rN]   o mesmo, para o Guia de BDRs.
// Sem Supabase configurado (servidor local), data/guia.json e data/guia-edicoes/<id>.json
// (data/guia-bdrs.json e data/guia-bdrs-edicoes/ no de BDRs).
//
// Formato do rascunho:
//   { versao, config, papeis: { TICKER: { rec, alvo: { v, em, por, fonte }, nota, conf, manual } },
//     log: [{ em, por, p, campo, de, para }], salvoEm }
//   `fonte` é a origem do alvo escolhido: { tipo: 'casa' | 'mediana' | 'media' | 'recente' |
//   'proprio', casa, dt, n }, conferida no acervo antes de gravar (ver conferirFontes).
//   `por` é sempre o e-mail do login conferido no token, nunca o que vem no corpo.
//
// Acesso (api/_permissoes.js, as três nascem fechadas): `guia` vê as edições publicadas,
// `guiaEditar` lê e edita o rascunho, `guiaPublicar` congela a edição. Administrador tem as três.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { usuarioDoToken, autenticacaoConfigurada } from './_core.js';
import { acessoDe } from './_permissoes.js';
import { consultarAtivo } from './_sellside.js';
import { serieDoAtivo } from './_precos-ativo.js';
import { diasEntre, mediana, fonteLimpa, mesmaFonte, fPreco } from '../app/js/guia-regras.js';
import { LIQUIDEZ_DO_SITE } from '../app/js/site-regras.js';
import { RECS, CAMPOS_MANUAIS, CAMPOS_MANUAIS_BDRS, ok, contagens, mudancas, agrupar, mesDaEdicao, mesSeguinte } from '../app/js/guia-regras.js';
import { nomeDaEmpresa } from '../app/js/nomes.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UNIVERSO = path.join(RAIZ, 'cache', 'universo.json');
// GUIA_DIR força o arquivo local (testes), para não gravar na pasta de verdade nem no Supabase.
const pasta = () => process.env.GUIA_DIR || path.join(RAIZ, 'data');
const arquivoDoRascunho = (L) => path.join(pasta(), L.arquivo);
const pastaDasEdicoes = (L) => path.join(pasta(), L.pastaEdicoes);
const nuvem = () => !process.env.GUIA_DIR && !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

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
  'Bancos': ['ITUB4', 'BBDC4', 'BBAS3', 'SANB11', 'BPAC11', 'ABCB4', 'BRSR6', 'PINE4', 'BMEB4', 'BMGB4', 'INBR34', 'ROXO34'],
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
/** Cobertura pedida pela equipe (11/11/2026): entram mesmo sem 2 casas com alvo em reais ou sem a liquidez mínima. */
const INCLUIR_SEMPRE = new Set(['VALE3', 'BRAP4', 'RAIZ4', 'AURA33', 'KLBN11', 'EMBJ3']);
/*
 * Fora da cobertura, mesmo passando nos cortes da regra automática (pedido do dono, 18/11/2026: "tira
 * itaúsa do stock guide"). Sair da lista fixa não basta: holding não é faixa substituída, e a Itaúsa
 * voltaria pela regra assim que uma segunda casa publicasse alvo.
 */
const FORA_DA_COBERTURA = new Set(['ITSA4']);

// ---------------------------------------------------------------- universo

let universoLido = null;
let carimboDoUniverso = null;
/*
 * O universo é regravado com o servidor de pé (`npm run universo`): relê quando o arquivo muda.
 * Na Vercel `cache/` não sobe, e o mesmo conteúdo vem do pacote da área de ações, que a
 * tarefa noturna republica junto (ver "Produção não lê cache/" no CLAUDE.md).
 */
async function lerUniverso() {
  let st = null;
  try { st = fs.statSync(UNIVERSO); } catch { /* produção: sem cache/ */ }
  if (st) {
    const carimbo = `${st.mtimeMs}|${st.size}`;
    if (universoLido && carimbo === carimboDoUniverso) return universoLido;
    try {
      universoLido = JSON.parse(fs.readFileSync(UNIVERSO, 'utf8'));
      carimboDoUniverso = carimbo;
      return universoLido;
    } catch { if (universoLido) return universoLido; /* gravação pela metade: vale a leitura anterior */ }
  }
  if (universoLido && carimboDoUniverso === 'pacote') return universoLido;
  try {
    universoLido = (await import('./_ativo-universo.js')).universo || null;
    carimboDoUniverso = universoLido ? 'pacote' : null;
  } catch { universoLido = null; }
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
    if ([e.ticker, ...(e.tickers || [])].some((t) => FORA_DA_COBERTURA.has(t))) continue;
    const forcada = INCLUIR_SEMPRE.has(e.ticker) || (e.tickers || []).some((t) => INCLUIR_SEMPRE.has(t));
    if (!forcada && (!['acao', 'unit'].includes(e.tipo) || !(e.liquidez >= config.liquidezMinima) || !((research.comPrecoAlvo || 0) >= config.casasComAlvo))) continue;
    if (!forcada && !(e.valorDeMercado >= VALOR_MINIMO) && !MANTIDAS_ABAIXO_DO_CORTE.has(e.ticker)) continue;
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
      dle: num(ind.divLiqEbitda),
      dbp: num(ind.divBrutaPl),
      ev: num(ind.evEbitda),
      dy: num(ind.dy),
      ytd: num(ret.ytd),
      a1: num(ret.a1),
    });
  }
  return saida.sort((a, b) => a.t.localeCompare(b.t));
}

// ------------------------------------------------------------ Guia de BDRs

/*
 * Cobertura do Guia de BDRs: todo BDR com página no site (o mesmo piso, `LIQUIDEZ_DO_SITE`, volume médio
 * de 2 meses), menos os que o Guia de Ações já cobre (XPBR31, ROXO34, AURA33 e INBR34), para a mesma
 * empresa não ter duas recomendações.
 *
 * Até 25/11/2026 era uma lista fixa dos 50 mais negociados em 12/11/2026, e ficavam de fora Disney,
 * Mastercard, Walmart, Johnson & Johnson, Salesforce, SpaceX, Anthropic e dezenas de outros (pedido do dono:
 * "incluir os BDRs importantes que não estão lá"). A lista era fixa para a cobertura não mudar no meio do
 * mês com recomendação já dada; essa garantia agora é a segunda regra: BDR com recomendação, alvo ou nota
 * gravados no rascunho continua no guia mesmo se o volume cair abaixo do piso.
 *
 * A faixa e o código lá fora são escritos aqui (`BDRS_POR_FAIXA`) porque a B3 não classifica BDR. BDR novo
 * que passar do piso entra sozinho: a faixa sai do setor do universo (`FAIXA_DO_SETOR`) e o código lá fora
 * do balanço (`fonteBalanco.tickerLaFora`), até alguém pôr a linha dele na tabela.
 */
const BDRS_POR_FAIXA = {
  'Semicondutores': [['NVDC34', 'NVDA'], ['TSMC34', 'TSM'], ['AVGO34', 'AVGO'], ['MUTC34', 'MU'], ['A1MD34', 'AMD'], ['ASML34', 'ASML'],
    ['ITLC34', 'INTC'], ['QCOM34', 'QCOM'], ['A1MT34', 'AMAT'], ['L1RC34', 'LRCX'], ['M2RV34', 'MRVL'], ['SKHY34', 'SKHY'], ['K1LA34', 'KLAC'],
    ['TEXA34', 'TXN'], ['T2ER34', 'TER']],
  'Software e segurança digital': [['MSFT34', 'MSFT'], ['ORCL34', 'ORCL'], ['P2LT34', 'PLTR'], ['C2RW34', 'CRWD'], ['P2AN34', 'PANW'],
    ['N2ET34', 'NET'], ['F1TN34', 'FTNT'], ['D1DG34', 'DDOG'], ['ANTH34', 'ANT'], ['O1KT34', 'OKTA'], ['S1NP34', 'SNPS'], ['A1KA34', 'AKAM'],
    ['S2NW34', 'SNOW'], ['Z2SC34', 'ZS'], ['C1DN34', 'CDNS'], ['N1OW34', 'NOW'], ['SSFO34', 'CRM'], ['ADBE34', 'ADBE'], ['R2PD34', 'RPD'],
    ['IBMB34', 'IBM'], ['A1PP34', 'APP'], ['S2HO34', 'SHOP']],
  'Hardware e armazenamento': [['AAPL34', 'AAPL'], ['D1EL34', 'DELL'], ['W1DC34', 'WDC'], ['S1TX34', 'STX'], ['A1NE34', 'ANET'], ['N1TA34', 'NTAP'],
    ['G1LW34', 'GLW'], ['CSCO34', 'CSCO'], ['A1PH34', 'APH'], ['NOKI34', 'NOK'], ['A1PL34', 'APLD'], ['RGTI34', 'RGTI']],
  'Internet e mídia': [['GOGL34', 'GOOGL'], ['M1TA34', 'META'], ['NFLX34', 'NFLX'], ['DISB34', 'DIS'], ['T1TW34', 'TTWO'], ['S1PO34', 'SPOT'],
    ['BIDU34', 'BIDU']],
  'Telecomunicações': [['VERZ34', 'VZ'], ['ATTB34', 'T']],
  'Comércio eletrônico': [['AMZO34', 'AMZN'], ['MELI34', 'MELI'], ['BABA34', 'BABA'], ['S2EA34', 'SE'], ['P1DD34', 'PDD']],
  'Consumo e mobilidade': [['TSLA34', 'TSLA'], ['U1BE34', 'UBER'], ['BKNG34', 'BKNG'], ['NIKE34', 'NKE'], ['MCDC34', 'MCD'], ['HOME34', 'HD'],
    ['AIRB34', 'ABNB'], ['A2FY34', 'AFYA']],
  'Alimentos e bebidas': [['JBSS32', 'JBS'], ['COCA34', 'KO'], ['PEPB34', 'PEP']],
  'Varejo e consumo básico': [['WALM34', 'WMT'], ['COWC34', 'COST'], ['PGCO34', 'PG']],
  'Bancos': [['JPMC34', 'JPM'], ['BOAC34', 'BAC'], ['CTGP34', 'C'], ['GSGI34', 'GS'], ['WFCO34', 'WFC'], ['MSBR34', 'MS'], ['BCSA34', 'SAN']],
  'Serviços financeiros': [['BERK34', 'BRK.B'], ['VISA34', 'V'], ['STOC34', 'STNE'], ['PAGS34', 'PAGS'], ['MSCD34', 'MA'], ['SPGI34', 'SPGI'],
    ['PYPL34', 'PYPL'], ['BLAK34', 'BLK'], ['AXPB34', 'AXP']],
  'Cripto': [['M2ST34', 'MSTR'], ['C2OI34', 'COIN']],
  'Saúde': [['LILY34', 'LLY'], ['M1RN34', 'MRNA'], ['JNJB34', 'JNJ'], ['UNHH34', 'UNH'], ['N1VO34', 'NVO'], ['MRCK34', 'MRK'], ['PFIZ34', 'PFE'], ['I1SR34', 'ISRG']],
  'Petróleo e mineração': [['EXXO34', 'XOM'], ['CHVX34', 'CVX'], ['FCXO34', 'FCX'], ['N1EM34', 'NEM'], ['RIOT34', 'RIO'], ['S2GM34', 'SGML'],
    ['TXSA34', 'TX'], ['M2PM34', 'MP'], ['S1BS34', 'SBSW'], ['COPH34', 'COP'], ['OXYP34', 'OXY']],
  'Indústria, defesa e transporte': [['SPCX34', 'SPCX'], ['CATP34', 'CAT'], ['RYTT34', 'RTX'], ['BOEI34', 'BA'], ['E1TN34', 'ETN'], ['V1RT34', 'VRT'],
    ['U1AL34', 'UAL'], ['AALL34', 'AAL'], ['EVEB31', 'EVEX'], ['Q2SC34', 'QS'], ['ARNC34', 'HWM']],
  'Energia elétrica': [['V1ST34', 'VST'], ['NEXT34', 'NEE'], ['G2EV34', 'GEV'], ['FSLR34', 'FSLR']],
  'Agronegócio': [['DEEC34', 'DE'], ['F1MC34', 'FMC'], ['MOSC34', 'MOS']],
};
/*
 * Fora do Guia de BDRs por decisão do dono (25/11/2026, olhando a lista automática: "aqui não precisa"). Vence o
 * piso de volume e a posição gravada: Datadog, Fortinet e Cloudflare tinham recomendação e saíram com ela.
 * As linhas continuam em `BDRS_POR_FAIXA`, para o papel voltar com faixa e código se sair daqui.
 */
const FORA_DO_GUIA_DE_BDRS = new Set([
  'N1OW34', 'C1DN34', 'S1NP34', 'D1DG34', 'Z2SC34', 'O1KT34', 'A1KA34', 'R2PD34', 'F1TN34', 'N2ET34', 'S2NW34', // software e segurança
  'G1LW34', 'NOKI34', 'N1TA34', 'A1PL34', 'RGTI34', 'A1PH34', // hardware e redes
  'EVEB31', 'U1AL34', 'V1RT34', 'E1TN34', 'RYTT34', // indústria
  'BCSA34', 'F1MC34', // Santander e FMC
  'BIDU34', 'TXSA34', 'FCXO34', 'M2PM34', 'N1EM34', 'S2GM34', 'AXPB34', // segunda leva, no mesmo dia (Freeport tinha recomendação)
]);

const DO_BDR = new Map(Object.entries(BDRS_POR_FAIXA).flatMap(([faixa, papeis]) => papeis.map(([t, us]) => [t, { faixa, us }])));

/** BDR fora da tabela: a faixa pelo setor do universo (taxonomia da B3, da tabela conferida do simulador). */
const FAIXA_DO_SETOR = {
  'Tecnologia da Informação': 'Software e segurança digital',
  'Comunicações': 'Internet e mídia',
  'Consumo Cíclico': 'Consumo e mobilidade',
  'Consumo não Cíclico': 'Varejo e consumo básico',
  'Financeiro': 'Serviços financeiros',
  'Saúde': 'Saúde',
  'Petróleo. Gás e Biocombustíveis': 'Petróleo e mineração',
  'Materiais Básicos': 'Petróleo e mineração',
  'Bens Industriais': 'Indústria, defesa e transporte',
  'Utilidade Pública': 'Energia elétrica',
};

/** BDRs que o Guia de Ações cobre: lá só entram pela lista fixa ou pela de inclusão forçada (a regra automática é de ação e unit). */
const noGuiaDeAcoes = (e) => [e.ticker, ...(e.tickers || [])].some((t) => FAIXA_FIXA[t] || INCLUIR_SEMPRE.has(t));

/** A equipe já se posicionou no papel (recomendação, alvo ou nota no rascunho): ele não sai por volume. */
const temPosicao = (rascunho, t) => { const m = rascunho?.papeis?.[t]; return !!(m && typeof m === 'object' && (m.rec || m.alvo || m.nota)); };

/*
 * Linha do BDR: preço, volume e desempenho da B3, em reais (o desempenho inclui o câmbio). Valor de
 * mercado, lucro e múltiplos são os da companhia lá fora (desde 15/11/2026): balanço da SEC, ou da
 * CVM para Inter, Aura e JBS N.V., com o preço do BDR e a paridade (scripts/bdrs-sec.mjs e o passo
 * 8b do universo). `plf` é o P/L dos próximos 12 meses pelo consenso de lá (Zacks, pela Nasdaq).
 */
function linhasDeBdrs(universo, rascunho) {
  const saida = [];
  for (const e of Object.values(universo?.empresas || {})) {
    const t = e.ticker;
    if (e.tipo !== 'bdr' || e.sucedidaPor || noGuiaDeAcoes(e) || FORA_DO_GUIA_DE_BDRS.has(t)) continue;
    if (!((e.liquidez || 0) >= LIQUIDEZ_DO_SITE) && !temPosicao(rascunho, t)) continue;
    const faixa = DO_BDR.get(t)?.faixa || FAIXA_DO_SETOR[e.setor] || 'Outros';
    const us = DO_BDR.get(t)?.us || e.fonteBalanco?.tickerLaFora || null;
    const research = e.research || {};
    const ret = e.retornos || {};
    const risco = e.risco || {};
    saida.push({
      t,
      n: e.nome,
      nome: nomeDaEmpresa(t, e.nome) || t,
      s: faixa,
      ss: '',
      seg: '',
      faixa,
      us,
      p: num(e.preco),
      dp: e.dataPreco || null,
      a: num(research.alvoMediano),
      nc: research.comPrecoAlvo || 0,
      ult: research.ultimo || null,
      vm: num(e.valorDeMercado),
      liq: num(e.liquidez),
      l: num(e.indicadores?.lucro12m),
      roe: num(e.indicadores?.roe),
      pvp: num(e.indicadores?.pvp),
      pl: num(e.indicadores?.pl),
      plf: num(e.projecaoLaFora?.ntm?.pl),
      ev: num(e.indicadores?.evEbitda),
      dy: num(e.indicadores?.dy),
      m1: num(ret.m1),
      ytd: num(ret.ytd),
      a1: num(ret.a1),
      vol: num(risco.vol1a),
      dmax: num(risco.distMax52),
    });
  }
  return saida.sort((a, b) => a.t.localeCompare(b.t));
}

// ------------------------------------------------------------------ livros

/*
 * O que separa um guia do outro. Tudo o mais (rascunho condicionado ao carimbo, registro,
 * edição que só se insere, fila de revisão, alvos das casas) é o mesmo código para os dois.
 */
const LIVROS = {
  acoes: {
    id: 'acoes', nome: 'Guia de Ações', rascunho: 'guia:rascunho', edicao: 'guia:edicao:',
    arquivo: 'guia.json', pastaEdicoes: 'guia-edicoes', campos: CAMPOS_MANUAIS,
    linhas: (universo, rascunho) => linhasDoUniverso(universo, rascunho.config),
  },
  bdrs: {
    id: 'bdrs', nome: 'Guia de BDRs', rascunho: 'guia-bdrs:rascunho', edicao: 'guia-bdrs:edicao:',
    arquivo: 'guia-bdrs.json', pastaEdicoes: 'guia-bdrs-edicoes', campos: CAMPOS_MANUAIS_BDRS,
    linhas: (universo, rascunho) => linhasDeBdrs(universo, rascunho),
  },
};
const livroDe = (id) => LIVROS[id] || LIVROS.acoes;

// ---------------------------------------------------------- armazenamento

const TEMPO_DO_BANCO = 15000;
const conflito = (mensagem) => Object.assign(new Error(mensagem), { status: 409 });
const falhaDoBanco = (mensagem) => Object.assign(new Error(mensagem), { status: 502 });
const cabecalhoDoBanco = (extra = {}) => ({
  apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
  ...extra,
});
const noBanco = (consulta) => `${process.env.SUPABASE_URL}/rest/v1/sx_base?${consulta}`;
const MSG_CONFLITO = 'O rascunho do guia foi alterado em outra sessão. Recarregue a página.';

/** Na Vercel sem Supabase não há onde gravar: `data/` não sobe e o disco da Function some. */
function semOndeGravar() {
  return !nuvem() && !process.env.GUIA_DIR && !!process.env.VERCEL;
}

/** Carimbo novo, sempre depois do lido: dois relógios iguais não podem produzir o mesmo carimbo. */
const carimboDepois = (lido) => new Date(Math.max(Date.now(), (Date.parse(lido || '') || 0) + 1)).toISOString();

// ---------------------------------------------------------------- rascunho

const rascunhoVazio = () => ({ versao: 1, config: { ...CONFIG_PADRAO }, papeis: {}, log: [], salvoEm: null });

function normalizarRascunho(dados) {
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

/**
 * O rascunho e o carimbo com que foi lido. Carimbo `null` = ainda não existe: a primeira
 * gravação INSERE, e quem chegar junto leva 409 do banco em vez de sobrescrever.
 */
async function lerRascunho(L) {
  if (nuvem()) {
    const r = await fetch(noBanco(`id=eq.${encodeURIComponent(L.rascunho)}&select=payload,atualizado_em`), {
      headers: cabecalhoDoBanco(), signal: AbortSignal.timeout(TEMPO_DO_BANCO),
    });
    if (!r.ok) throw falhaDoBanco(`Supabase HTTP ${r.status} ao ler o rascunho do guia.`);
    const linha = (await r.json())?.[0] || null;
    return { rascunho: normalizarRascunho(linha?.payload), carimbo: linha ? linha.atualizado_em : null };
  }
  let st = null;
  try { st = fs.statSync(arquivoDoRascunho(L)); } catch { return { rascunho: rascunhoVazio(), carimbo: null }; }
  let dados = null;
  try { dados = JSON.parse(fs.readFileSync(arquivoDoRascunho(L), 'utf8')); } catch { dados = null; }
  return { rascunho: normalizarRascunho(dados), carimbo: `${st.mtimeMs}|${st.size}` };
}

/** Grava se ninguém gravou desde `carimbo`; senão lança 409. Devolve o carimbo novo. */
async function gravarRascunho(L, rascunho, carimbo) {
  if (nuvem()) {
    const linha = { id: L.rascunho, payload: rascunho, atualizado_em: carimboDepois(carimbo) };
    const r = carimbo
      ? await fetch(noBanco(`id=eq.${encodeURIComponent(L.rascunho)}&atualizado_em=eq.${encodeURIComponent(carimbo)}`), {
        method: 'PATCH', headers: cabecalhoDoBanco({ Prefer: 'return=representation' }), body: JSON.stringify(linha), signal: AbortSignal.timeout(TEMPO_DO_BANCO),
      })
      // Sem `resolution=merge-duplicates`: se outra sessão criou a linha no intervalo, o banco recusa com 409.
      : await fetch(noBanco(''), {
        method: 'POST', headers: cabecalhoDoBanco({ Prefer: 'return=representation' }), body: JSON.stringify(linha), signal: AbortSignal.timeout(TEMPO_DO_BANCO),
      });
    if (r.status === 409) throw conflito(MSG_CONFLITO);
    if (!r.ok) throw falhaDoBanco(`Supabase HTTP ${r.status} ao gravar o rascunho do guia.`);
    const gravadas = await r.json().catch(() => []);
    // PATCH que não casou o carimbo devolve lista vazia: alguém gravou depois da nossa leitura.
    if (!Array.isArray(gravadas) || !gravadas.length) throw conflito(MSG_CONFLITO);
    return gravadas[0].atualizado_em || linha.atualizado_em;
  }
  if (semOndeGravar()) throw Object.assign(new Error('O banco do guia não está configurado neste servidor.'), { status: 503 });
  // Local: a conferência e a gravação ficam no mesmo passo síncrono, sem espera entre elas.
  let atual = null;
  try { const st = fs.statSync(arquivoDoRascunho(L)); atual = `${st.mtimeMs}|${st.size}`; } catch { atual = null; }
  if (atual !== carimbo) throw conflito(MSG_CONFLITO);
  fs.mkdirSync(pasta(), { recursive: true });
  const destino = arquivoDoRascunho(L);
  // Grava por renomeação: quem lê nunca pega o arquivo pela metade.
  fs.writeFileSync(`${destino}.tmp`, JSON.stringify(rascunho, null, 2));
  fs.renameSync(`${destino}.tmp`, destino);
  const st = fs.statSync(destino);
  return `${st.mtimeMs}|${st.size}`;
}

const manualVazio = () => ({ rec: null, alvo: null, nota: '', conf: false, manual: {} });
function manualDe(rascunho, ticker, L) {
  const e = rascunho.papeis[ticker];
  if (!e || typeof e !== 'object') return manualVazio();
  return {
    rec: RECS.includes(e.rec) ? e.rec : null,
    // Alvo gravado antes de existir fonte é o digitado pela equipe.
    alvo: ok(e.alvo?.v) && e.alvo.v > 0 ? { v: e.alvo.v, em: e.alvo.em || null, por: e.alvo.por || null, fonte: fonteLimpa(e.alvo.fonte) || { tipo: 'proprio' } } : null,
    nota: typeof e.nota === 'string' ? e.nota : '',
    conf: e.conf === true,
    manual: Object.fromEntries(Object.entries(e.manual || {}).filter(([c, v]) => L.campos.includes(c) && ok(v))),
  };
}
const ehVazio = (e) => !e.rec && !e.alvo && !e.nota && !e.conf && !Object.keys(e.manual).length;

/** A linha automática com a parte manual por cima. */
function juntar(linha, e) {
  return { ...linha, rec: e.rec, alvoProprio: e.alvo, nota: e.nota, conf: e.conf, manual: e.manual };
}

// ----------------------------------------------------------------- edições

/** AAAA-MM, ou AAAA-MM-rN (N de 2 em diante) para a revisão de uma edição já publicada. */
const ID_DE_EDICAO = /^\d{4}-(0[1-9]|1[0-2])(-r([2-9]|[1-9]\d))?$/;
const mesBase = (id) => String(id).slice(0, 7);
const revisaoDe = (id) => Number(String(id).match(/-r(\d+)$/)?.[1] || 1);
/** Ordem das edições: pelo mês e, no mesmo mês, pela revisão (r10 depois de r9, não antes de r2). */
const compararEdicoes = (a, b) => (mesBase(a) < mesBase(b) ? -1 : mesBase(a) > mesBase(b) ? 1 : revisaoDe(a) - revisaoDe(b));

async function lerEdicao(L, id) {
  if (!ID_DE_EDICAO.test(String(id))) return null;
  if (nuvem()) {
    const r = await fetch(noBanco(`id=eq.${encodeURIComponent(L.edicao + id)}&select=payload`), {
      headers: cabecalhoDoBanco(), signal: AbortSignal.timeout(TEMPO_DO_BANCO),
    });
    if (!r.ok) throw falhaDoBanco(`Supabase HTTP ${r.status} ao ler a edição ${id} do guia.`);
    return (await r.json())?.[0]?.payload || null;
  }
  try { return JSON.parse(fs.readFileSync(path.join(pastaDasEdicoes(L), `${id}.json`), 'utf8')); } catch { return null; }
}

const cabecalhoDaEdicao = (id, e) => ({
  id, mes: mesDaEdicao(id), publicadaEm: e?.publicadaEm || null, por: e?.por || null,
  companhias: e?.resumo?.companhias ?? e?.linhas?.length ?? 0, mudancas: e?.resumo?.mudancas ?? e?.diff?.total ?? null,
});

/** Edições publicadas, da mais antiga para a mais nova. Só o cabeçalho de cada uma. */
async function listarEdicoes(L) {
  if (nuvem()) {
    // Só o cabeçalho: cada edição traz a tabela inteira e o registro do mês.
    const campos = 'id,publicadaEm:payload->>publicadaEm,por:payload->>por,resumo:payload->resumo';
    const r = await fetch(noBanco(`id=like.${encodeURIComponent(`${L.edicao}*`)}&select=${campos}&limit=1000`), {
      headers: cabecalhoDoBanco(), signal: AbortSignal.timeout(TEMPO_DO_BANCO),
    });
    if (!r.ok) throw falhaDoBanco(`Supabase HTTP ${r.status} ao listar as edições do guia.`);
    return ((await r.json()) || [])
      .map((l) => ({ ...l, id: String(l.id || '').slice(L.edicao.length) }))
      .filter((l) => ID_DE_EDICAO.test(l.id))
      .sort((a, b) => compararEdicoes(a.id, b.id))
      .map((l) => cabecalhoDaEdicao(l.id, l));
  }
  let nomes = [];
  try { nomes = fs.readdirSync(pastaDasEdicoes(L)); } catch { return []; }
  const lista = [];
  for (const nome of nomes) {
    const id = nome.replace(/\.json$/, '');
    if (!nome.endsWith('.json') || !ID_DE_EDICAO.test(id)) continue;
    const e = await lerEdicao(L, id);
    if (e) lista.push(cabecalhoDaEdicao(id, e));
  }
  return lista.sort((a, b) => compararEdicoes(a.id, b.id));
}

/** Congela. Só insere: edição que já existe é 409, e não há caminho que a altere ou apague. */
async function inserirEdicao(L, id, edicao) {
  const repetida = () => conflito(`A edição ${mesDaEdicao(id)} já foi publicada e não muda mais.`);
  if (nuvem()) {
    const r = await fetch(noBanco(''), {
      // Sem `resolution=merge-duplicates`: com ele o POST viraria upsert e reescreveria a edição.
      method: 'POST', headers: cabecalhoDoBanco({ Prefer: 'return=minimal' }),
      body: JSON.stringify({ id: L.edicao + id, payload: edicao, atualizado_em: edicao.publicadaEm }),
      signal: AbortSignal.timeout(TEMPO_DO_BANCO),
    });
    if (r.status === 409) throw repetida();
    if (!r.ok) throw falhaDoBanco(`Supabase HTTP ${r.status} ao publicar a edição ${id} do guia.`);
    return;
  }
  if (semOndeGravar()) throw Object.assign(new Error('O banco do guia não está configurado neste servidor.'), { status: 503 });
  fs.mkdirSync(pastaDasEdicoes(L), { recursive: true });
  try {
    // `wx`: falha se o arquivo existir. Edição publicada não se sobrescreve, nem por corrida.
    fs.writeFileSync(path.join(pastaDasEdicoes(L), `${id}.json`), JSON.stringify(edicao, null, 2), { flag: 'wx', mode: 0o444 });
  } catch (erro) {
    if (erro.code === 'EEXIST') throw repetida();
    throw erro;
  }
}

/** O rascunho é sempre a edição seguinte à última publicada, nunca antes do mês corrente. */
function idDoRascunho(publicadas, hoje) {
  const atual = hoje.slice(0, 7);
  const ultima = publicadas.length ? mesBase(publicadas[publicadas.length - 1].id) : null;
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
 * Três áreas, todas fechadas por padrão (api/_permissoes.js): `guia` vê as edições
 * publicadas; `guiaEditar` lê e edita o rascunho; `guiaPublicar` congela a edição. Quem
 * edita ou publica também vê. Administrador (e o dono, `fixo`) tem as três. Sem login
 * configurado (servidor local) não há quem restringir, e quem grava assina como "preview".
 */
export function podeNoGuia(acesso) {
  if (!acesso || acesso.bloqueado) return { ver: false, rascunho: false, editar: false, publicar: false };
  const todas = !!(acesso.admin || acesso.fixo);
  const a = acesso.areas || {};
  const editar = todas || !!a.guiaEditar;
  const publicar = todas || !!a.guiaPublicar;
  return { ver: todas || !!a.guia || editar || publicar, rascunho: editar || publicar, editar, publicar };
}

async function quemPede(token, L) {
  if (!autenticacaoConfigurada()) {
    return { papel: 'publicador', por: 'preview', local: true, pode: { ver: true, rascunho: true, editar: true, publicar: true } };
  }
  const usuario = await usuarioDoToken(token);
  if (!usuario) return { erro: { status: 401, body: { erro: 'Faça login no Prisma.', precisaLogin: true } } };
  let acesso;
  try { acesso = await acessoDe(usuario); } catch (e) { return { erro: { status: 502, body: { erro: e.message } } }; }
  if (acesso.bloqueado) return { erro: { status: 403, body: { erro: 'Seu acesso ao Prisma está suspenso. Fale com o administrador.' } } };
  // As mesmas três áreas valem para os dois guias: quem cuida do de ações cuida do de BDRs.
  const pode = podeNoGuia(acesso);
  if (!pode.ver) return { erro: { status: 403, body: { erro: `Você não tem acesso ao ${L.nome}.`, semAcesso: 'guia' } } };
  // O nome de quem grava sai do token conferido no Supabase Auth, nunca do corpo do pedido.
  return { papel: pode.publicar ? 'publicador' : pode.editar ? 'editor' : 'leitor', por: usuario.email || usuario.id, local: false, pode };
}

// ------------------------------------------------------------------ leitura

async function montarRascunho(L) {
  const universo = await lerUniverso();
  if (!universo) return null;
  const [{ rascunho, carimbo }, publicadas] = await Promise.all([lerRascunho(L), listarEdicoes(L)]);
  const hoje = hojeEmBrasilia();
  const linhas = L.linhas(universo, rascunho).map((l) => juntar(l, manualDe(rascunho, l.t, L)));
  const id = idDoRascunho(publicadas, hoje);
  const anterior = publicadas.length ? resumoDaAnterior(await lerEdicao(L, publicadas[publicadas.length - 1].id)) : null;
  return { universo, rascunho, carimbo, hoje, linhas, publicadas, id, anterior };
}

const SEM_UNIVERSO = { status: 503, body: { erro: 'O universo de ações não está neste servidor. Rode `npm run universo` e `npm run publicar:ativo`.' } };

async function responderRascunho(L, quem) {
  // Quem só lê vê o que foi publicado: o rascunho tem notas internas e o registro de quem mexeu.
  if (!quem.pode.rascunho) {
    const publicadas = await listarEdicoes(L);
    if (!publicadas.length) return { status: 404, body: { erro: 'Nenhuma edição do guia foi publicada ainda.', semEdicao: true } };
    return responderEdicao(L, publicadas[publicadas.length - 1].id, quem, publicadas);
  }
  const m = await montarRascunho(L);
  if (!m) return SEM_UNIVERSO;
  return {
    status: 200,
    body: {
      livro: L.id,
      estado: 'rascunho',
      edicao: { id: m.id, mes: mesDaEdicao(m.id) },
      hoje: m.hoje,
      precosDe: m.universo.dataPreco || null,
      universoDe: m.universo.geradoEm || null,
      salvoEm: m.rascunho.salvoEm,
      papel: quem.papel,
      pode: quem.pode,
      local: quem.local,
      config: m.rascunho.config,
      linhas: m.linhas,
      log: m.rascunho.log,
      anterior: m.anterior,
      edicoes: m.publicadas,
    },
  };
}

/** Para quem só lê: sem a nota interna e sem o e-mail de quem definiu cada alvo. */
function linhaParaLeitor(r) {
  const { nota, ...resto } = r;
  return { ...resto, nota: '', alvoProprio: r.alvoProprio ? { ...r.alvoProprio, por: null } : r.alvoProprio };
}

async function responderEdicao(L, id, quem, publicadas = null) {
  const e = await lerEdicao(L, id);
  if (!e) return { status: 404, body: { erro: `A edição ${id} não foi publicada.` } };
  const interno = quem.pode.rascunho;
  return {
    status: 200,
    body: {
      livro: L.id,
      estado: 'publicada',
      edicao: { id: e.id, mes: mesDaEdicao(e.id), publicadaEm: e.publicadaEm, por: e.por },
      hoje: e.elaboradoEm,
      precosDe: e.precosDe,
      salvoEm: e.publicadaEm,
      papel: quem.papel,
      pode: quem.pode,
      local: quem.local,
      config: e.config,
      linhas: interno ? e.linhas : (e.linhas || []).map(linhaParaLeitor),
      log: interno ? e.log || [] : [],
      anterior: e.anterior || null,
      diff: e.diff || null,
      edicoes: publicadas || await listarEdicoes(L),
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

async function responderCasas(L, query) {
  const ticker = String(query.ticker || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(ticker)) return { status: 400, body: { erro: 'Informe o papel: /api/guia-casas?ticker=ITUB4.' } };
  const universo = await lerUniverso();
  if (!universo) return SEM_UNIVERSO;
  const linha = L.linhas(universo, (await lerRascunho(L)).rascunho).find((l) => l.t === ticker);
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
function aplicar(e, linha, op, quando, por, L) {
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
    if (!L.campos.includes(c)) throw new Error(`${linha.t}: o indicador "${c}" não aceita valor digitado.`);
    const para = op.valor === null || op.valor === '' || op.valor === undefined ? null : Number(op.valor);
    if (para !== null && !ok(para)) throw new Error(`${linha.t}: valor inválido para ${c}.`);
    const de = c in e.manual ? e.manual[c] : null;
    if (de === para) return null;
    if (para === null) delete e.manual[c]; else e.manual[c] = para;
    return entrada(de, para, { auto: linha[c] });
  }

  throw new Error(`Campo "${campo}" não existe no guia.`);
}


/** Tentativas de gravar o rascunho quando outra sessão gravou no meio: as operações são reaplicadas sobre o novo. */
const TENTATIVAS = 3;

async function editar(L, body, quem) {
  if (!quem.pode.editar) return { status: 403, body: { erro: 'Seu acesso ao guia não inclui editar o rascunho.' } };
  const pedidas = Array.isArray(body?.ops) ? body.ops : null;
  if (!pedidas || !pedidas.length) return { status: 400, body: { erro: 'Envie { ops: [{ p, campo, valor }] }.' } };
  if (pedidas.length > 600) return { status: 400, body: { erro: 'Operações demais numa chamada só.' } };

  const universo = await lerUniverso();
  if (!universo) return SEM_UNIVERSO;
  // Conferir no acervo a origem de cada alvo vem antes de ler o rascunho: é a espera mais longa.
  let ops;
  try { ops = await conferirFontes(pedidas, hojeEmBrasilia()); } catch (erro) { return { status: 400, body: { erro: erro.message } }; }

  /*
   * Lê com carimbo, aplica e grava condicionado a ele. Se outra sessão gravou no intervalo,
   * o banco recusa e as operações são reaplicadas sobre o rascunho novo: cada uma é um
   * "passe a ser X", então a reaplicação não perde a gravação do outro, e o "de" do registro
   * sai do que estava de fato gravado.
   */
  for (let tentativa = 1; ; tentativa++) {
    const { rascunho, carimbo } = await lerRascunho(L);
    const cobertura = new Map(L.linhas(universo, rascunho).map((l) => [l.t, l]));
    const quando = new Date().toISOString();
    const tocados = new Map();
    const novos = [];
    let mudou = false;
    try {
      for (const op of ops) {
        const ticker = String(op?.p || '').trim().toUpperCase();
        const linha = cobertura.get(ticker);
        if (!linha) throw new Error(`${ticker || '?'}: fora da cobertura do guia.`);
        if (!tocados.has(ticker)) tocados.set(ticker, manualDe(rascunho, ticker, L));
        const entrada = aplicar(tocados.get(ticker), linha, op, quando, quem.por, L);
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
    if (!mudou) return { status: 200, body: { ok: true, alteradas: 0, salvoEm: rascunho.salvoEm, papeis, log: [] } };
    // O registro guarda o mais recente primeiro, como a tela mostra.
    rascunho.log = [...novos.reverse(), ...rascunho.log].slice(0, MAX_LOG);
    rascunho.salvoEm = quando;
    try {
      await gravarRascunho(L, rascunho, carimbo);
    } catch (erro) {
      if (erro.status === 409 && tentativa < TENTATIVAS) continue;
      return { status: erro.status || 500, body: { erro: erro.message } };
    }
    return { status: 200, body: { ok: true, alteradas: novos.length, salvoEm: rascunho.salvoEm, papeis, log: novos } };
  }
}

// -------------------------------------------------------------- publicação

async function publicar(L, body, quem) {
  if (!quem.pode.publicar) return { status: 403, body: { erro: 'Só quem tem acesso de publicador congela a edição.' } };
  const m = await montarRascunho(L);
  if (!m) return SEM_UNIVERSO;
  const id = body?.id ? String(body.id) : m.id;
  if (!ID_DE_EDICAO.test(id)) return { status: 400, body: { erro: 'A edição é identificada por AAAA-MM (ou AAAA-MM-rN para revisar a última).' } };
  const ultima = m.publicadas.length ? m.publicadas[m.publicadas.length - 1].id : null;
  if (ultima && compararEdicoes(id, ultima) < 0) return { status: 409, body: { erro: `Já existe uma edição mais nova (${mesDaEdicao(ultima)}): não dá para publicar ${mesDaEdicao(id)} depois dela.` } };
  // Revisão só da última edição e na sequência (r2 depois da original, r3 depois da r2).
  if (revisaoDe(id) > 1 && !(ultima && mesBase(ultima) === mesBase(id) && revisaoDe(id) === revisaoDe(ultima) + 1)) {
    return { status: 409, body: { erro: `A revisão ${id} não segue a última edição publicada${ultima ? ` (${ultima})` : ''}.` } };
  }

  const quando = new Date().toISOString();
  const diff = mudancas(m.linhas, m.anterior);
  const edicao = {
    versao: 1,
    livro: L.id,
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
    diff,
    log: m.rascunho.log,
    // O que a lista de edições mostra, sem baixar a tabela inteira de cada uma.
    resumo: { companhias: m.linhas.length, mudancas: diff.total },
  };

  try {
    await inserirEdicao(L, id, edicao);
  } catch (erro) {
    return { status: erro.status || 500, body: { erro: erro.message, ...(erro.status === 409 ? { edicao: id } : {}) } };
  }

  /*
   * O rascunho segue para o mês seguinte: recomendações, alvos e notas ficam; a marca de
   * "conferida nesta edição" e o registro recomeçam. Se alguém gravou entre a leitura e
   * aqui, o que ele gravou não entrou na edição e o registro dele fica para a próxima.
   */
  let aviso = null;
  let { rascunho, carimbo } = m;
  const congelados = edicao.log.length;
  for (let tentativa = 1; ; tentativa++) {
    if (tentativa > 1) ({ rascunho, carimbo } = await lerRascunho(L));
    for (const ticker of Object.keys(rascunho.papeis)) {
      const e = manualDe(rascunho, ticker, L);
      e.conf = false;
      if (ehVazio(e)) delete rascunho.papeis[ticker]; else rascunho.papeis[ticker] = e;
    }
    rascunho.log = tentativa > 1 ? rascunho.log.slice(0, Math.max(0, rascunho.log.length - congelados)) : [];
    rascunho.salvoEm = quando;
    try {
      await gravarRascunho(L, rascunho, carimbo);
      break;
    } catch (erro) {
      if (erro.status === 409 && tentativa < TENTATIVAS) continue;
      // A edição já está congelada; o que falhou foi só limpar a marca de conferida.
      aviso = `Edição publicada, mas o rascunho não foi reiniciado: ${erro.message}`;
      break;
    }
  }

  return { status: 200, body: { ok: true, edicao: { id, mes: edicao.mes, publicadaEm: quando, por: quem.por }, companhias: edicao.linhas.length, mudancas: diff.total, proxima: mesSeguinte(mesBase(id)), ...(aviso ? { aviso } : {}) } };
}

// ------------------------------------------------------------------ entrada

/**
 * `acao`: 'ler' | 'casas' | 'editar' | 'publicar'; `livro`: 'acoes' (padrão) | 'bdrs'.
 * Devolve { status, body }, como os outros módulos.
 */
export async function executarGuia({ acao, livro = 'acoes', method = 'GET', query = {}, body = null, token = null }) {
  const L = livroDe(livro);
  const esperado = acao === 'ler' || acao === 'casas' ? 'GET' : 'POST';
  if (method !== esperado) return { status: 405, body: { erro: 'Método não permitido' } };
  const quem = await quemPede(token, L);
  if (quem.erro) return quem.erro;
  try {
    if (acao === 'ler') return query.edicao ? await responderEdicao(L, String(query.edicao), quem) : await responderRascunho(L, quem);
    if (acao === 'casas') return await responderCasas(L, query);
    if (acao === 'editar') return await editar(L, body, quem);
    if (acao === 'publicar') return await publicar(L, body, quem);
  } catch (erro) {
    return { status: erro.status || 500, body: { erro: erro.message } };
  }
  return { status: 404, body: { erro: 'Rota não encontrada' } };
}

/** A linha que o site público pode mostrar (ver coberturaPublica): recomendação, alvo e faixa. */
function paraOPublico(r) {
  const rec = RECS.includes(r.rec) ? r.rec : null;
  const gravado = ok(r.alvoProprio?.v) && r.alvoProprio.v > 0 ? r.alvoProprio.v : null;
  const daMediana = !gravado && rec && ok(r.a) && r.a > 0 ? r.a : null;
  return {
    t: r.t, faixa: r.faixa || null, rec,
    alvo: gravado ?? daMediana,
    alvoEm: gravado ? (r.alvoProprio.em ? String(r.alvoProprio.em).slice(0, 10) : null) : daMediana && r.ult ? String(r.ult).slice(0, 10) : null,
  };
}

/**
 * Todas as edições publicadas de um guia, da mais antiga para a mais nova, com as linhas no formato público. Para o
 * histórico das recomendações do site (scripts/site-recomendacoes.mjs). Só leitura.
 */
export async function edicoesPublicas(livro = 'acoes') {
  const L = livroDe(livro);
  const out = [];
  for (const cab of await listarEdicoes(L)) {
    const e = await lerEdicao(L, cab.id);
    if (e) out.push({ id: e.id, mes: mesDaEdicao(e.id), em: e.publicadaEm || null, linhas: (e.linhas || []).map(paraOPublico) });
  }
  return out;
}

/*
 * O que o site público (research/, scripts/site-dados.mjs) pode mostrar de um guia: a recomendação,
 * o alvo que a equipe escolheu (de qualquer origem: quem decidiu foi a equipe) e a faixa. Nunca a
 * nota interna, o registro, quem editou, nem o consenso automático das casas.
 *
 * Vale a última edição PUBLICADA; enquanto não existir nenhuma, o rascunho (e `fonte` diz qual).
 * Script do servidor, sem token: quem chama já está na máquina que tem a chave do banco.
 */
export async function coberturaPublica(livro = 'acoes') {
  const L = livroDe(livro);
  /*
   * O alvo é o que o Guia mostra e o PDF imprime: o que a equipe gravou ou, sem isso, a mediana das
   * casas que o Guia exibe na coluna e a equipe deixou valer (pedido do dono, 14/11/2026: "se a
   * gente colocou um alvo, o alvo é nosso"). Antes só ia o gravado, e 58 das 107 ações com
   * recomendação saíam no site sem alvo. A mediana só conta com recomendação: sem ela a equipe não
   * se posicionou. A data é a do alvo gravado ou a do relatório mais recente da mediana.
   */
  const publicadas = await listarEdicoes(L);
  if (publicadas.length) {
    const e = await lerEdicao(L, publicadas[publicadas.length - 1].id);
    if (e) return { livro: L.id, fonte: 'edicao', id: e.id, mes: mesDaEdicao(e.id), em: e.publicadaEm || null, linhas: (e.linhas || []).map(paraOPublico) };
  }
  const universo = await lerUniverso();
  const { rascunho } = await lerRascunho(L);
  const id = idDoRascunho(publicadas, hojeEmBrasilia());
  const linhas = universo ? L.linhas(universo, rascunho).map((l) => juntar(l, manualDe(rascunho, l.t, L))) : [];
  return { livro: L.id, fonte: 'rascunho', id, mes: mesDaEdicao(id), em: rascunho.salvoEm || null, linhas: linhas.map(paraOPublico) };
}

/*
 * O documento do guia para o site público (scripts/site-guias-pdf.mjs): as mesmas folhas que a aba PDF da tela
 * imprime (app/js/guia-pdf.js), com a última edição PUBLICADA e, enquanto não houver nenhuma, o rascunho, que sai
 * com a marca d'água (pedido do dono, 26/11/2026: "nem que seja um rascunho do que temos atualmente"). Sem a nota
 * interna e sem quem definiu cada alvo, como para quem só lê. Script do servidor, sem token.
 */
export async function documentoDoGuia(livro = 'acoes') {
  const L = livroDe(livro);
  const publicadas = await listarEdicoes(L);
  if (publicadas.length) {
    const e = await lerEdicao(L, publicadas[publicadas.length - 1].id);
    if (e) {
      const linhas = (e.linhas || []).map(linhaParaLeitor);
      return {
        livro: L.id, nome: L.nome, estado: 'publicada', rascunho: false,
        edicao: { id: e.id, mes: mesDaEdicao(e.id), publicadaEm: e.publicadaEm || null },
        hoje: e.elaboradoEm, precosDe: e.precosDe, anterior: e.anterior || null,
        mudancas: e.diff || mudancas(linhas, e.anterior || null), linhas,
      };
    }
  }
  const m = await montarRascunho(L);
  if (!m) return null;
  const linhas = m.linhas.map(linhaParaLeitor);
  return {
    livro: L.id, nome: L.nome, estado: 'rascunho', rascunho: true,
    edicao: { id: m.id, mes: mesDaEdicao(m.id) },
    hoje: m.hoje, precosDe: m.universo.dataPreco || null, anterior: m.anterior,
    mudancas: mudancas(linhas, m.anterior), linhas,
  };
}
