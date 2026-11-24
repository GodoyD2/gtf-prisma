// Nome de leitura das empresas: a fonte única para tela, PDF e servidor.
//
// O nome de pregão da B3 vem em caixa alta, abreviado e às vezes colado
// ("ITAUUNIBANCO", "BTGP BANCO", "TELEF BRASIL", "BRASIL" para o Banco do
// Brasil). Quem mostra nome de empresa chama `nomeDaEmpresa(ticker, nomeB3)`:
// primeiro o mapa curado, por prefixo (as quatro primeiras posições do código,
// que são do emissor: PETR3 e PETR4 são a mesma Petrobras), e depois a leitura
// automática do nome da B3, que acerta a caixa, tira o S.A. e desfaz as
// abreviações conhecidas.
//
// Módulo puro, sem DOM: o api/_guia.js importa daqui também.

/*
 * Mapa curado: o nome como a casa escreve. Cobre as ações e units do universo
 * (cache/universo.json, ~250 emissores), alguns prefixos aposentados que ainda
 * aparecem em carteira antiga e os BDRs mais negociados. Papel novo que ficar
 * fora daqui cai na leitura automática, que é boa o bastante para não doer.
 */
export const NOMES_DE_EMPRESA = {
  // ---- ações e units, do mais negociado para o menos
  PETR: 'Petrobras', VALE: 'Vale', ITUB: 'Itaú Unibanco', BBDC: 'Bradesco', BPAC: 'BTG Pactual', B3SA: 'B3',
  BBAS: 'Banco do Brasil', AXIA: 'Axia Energia', SBSP: 'Sabesp', RENT: 'Localiza', PRIO: 'PRIO', EMBJ: 'Embraer',
  WEGE: 'WEG', EQTL: 'Equatorial', ABEV: 'Ambev', ITSA: 'Itaúsa', VBBR: 'Vibra', SUZB: 'Suzano', UGPA: 'Ultrapar',
  MGLU: 'Magazine Luiza', CPLE: 'Copel', ENEV: 'Eneva', RDOR: "Rede D'Or", LREN: 'Lojas Renner', CYRE: 'Cyrela',
  MOTV: 'Motiva', BBSE: 'BB Seguridade', GGBR: 'Gerdau', CSMG: 'Copasa', ENGI: 'Energisa', ALOS: 'Allos',
  RADL: 'RD Saúde', MULT: 'Multiplan', RAIL: 'Rumo', SMFT: 'Smart Fit', TOTS: 'Totvs', ASAI: 'Assaí',
  VIVT: 'Telefônica Brasil', CMIG: 'Cemig', MOVI: 'Movida', CXSE: 'Caixa Seguridade', TIMS: 'TIM', CSAN: 'Cosan',
  CURY: 'Cury', ECOR: 'EcoRodovias', DIRR: 'Direcional', GOAU: 'Metalúrgica Gerdau', TEND: 'Tenda', FLRY: 'Fleury',
  CSNA: 'CSN', SANB: 'Santander Brasil', ISAE: 'ISA Energia', IGTI: 'Iguatemi', CEAB: 'C&A', COGN: 'Cogna',
  VAMO: 'Vamos', KLBN: 'Klabin', SAUD: 'Bradsaúde', HYPE: 'Hypera', PSSA: 'Porto Seguro', MBRF: 'MBRF',
  MRVE: 'MRV', CPFE: 'CPFL Energia', EGIE: 'Engie Brasil', TAEE: 'Taesa', GGPS: 'GPS', VIVA: 'Vivara',
  BEEF: 'Minerva', AZZA: 'Azzas 2154', POMO: 'Marcopolo', BRAP: 'Bradespar', USIM: 'Usiminas', SIMH: 'Simpar',
  NATU: 'Natura', SAPR: 'Sanepar', HAPV: 'Hapvida', ORVR: 'Orizon', BRAV: 'Brava Energia', YDUQ: 'Yduqs',
  AURE: 'Auren', EZTC: 'EZTEC', IRBR: 'IRB Re', JHSF: 'JHSF', ALUP: 'Alupar', SLCE: 'SLC Agrícola',
  MDNE: 'Moura Dubeux', PGMN: 'Pague Menos', CMIN: 'CSN Mineração', SBFG: 'Grupo SBF', BRSR: 'Banrisul',
  CBAV: 'CBA', ANIM: 'Ânima', ALPA: 'Alpargatas', SMTO: 'São Martinho', VULC: 'Vulcabras', GMAT: 'Grupo Mateus',
  DXCO: 'Dexco', RAPT: 'Randoncorp', TTEN: '3tentos', PLPL: 'Plano&Plano', BMOB: 'Bemobi', INTB: 'Intelbras',
  RECV: 'PetroRecôncavo', OPCT: 'OceanPact', CVCB: 'CVC', RIAA: 'Riachuelo', AUAU: 'Petz Cobasi', BRKM: 'Braskem',
  LOGG: 'Log CP', MILS: 'Mills', VTRU: 'Vitru', LWSA: 'LWSA', ABCB: 'ABC Brasil', PCAR: 'Pão de Açúcar',
  MDIA: 'M. Dias Branco', TGMA: 'Tegma', TUPY: 'Tupy', TFCO: 'Track&Field', JSLG: 'JSL', UNIP: 'Unipar',
  PINE: 'Pine', BHIA: 'Casas Bahia', PRNR: 'Priner', PNVL: 'Panvel', SEER: 'Ser Educacional', LAVV: 'Lavvi',
  LIGT: 'Light', TASA: 'Taurus', LEVE: 'Mahle Metal Leve', DESK: 'Desktop', KEPL: 'Kepler Weber', GRND: 'Grendene',
  BMGB: 'Banco BMG', AMER: 'Americanas', BRBI: 'BR Partners', MYPK: 'Iochpe-Maxion', ALLD: 'Allied',
  FIQE: 'Unifique', LJQQ: 'Quero-Quero', OBTC: 'OranjeBTC', QUAL: 'Qualicorp', RANI: 'Irani', CAML: 'Camil',
  FRAS: 'Frasle Mobility', PMAM: 'Paranapanema', AZEV: 'Azevedo & Travassos', ARML: 'Armac', ONCO: 'Oncoclínicas',
  CASH: 'Méliuz', FESA: 'Ferbasa', EVEN: 'Even', DASA: 'Dasa', HBSA: 'Hidrovias do Brasil', WIZC: 'Wiz Co',
  RAIZ: 'Raízen', SOJA: 'Boa Safra', AGRO: 'BrasilAgro', VLID: 'Valid', MLAS: 'Grupo Multi', POSI: 'Positivo Tecnologia',
  BLAU: 'Blau Farmacêutica', SHUL: 'Schulz', MTRE: 'Mitre Realty', JALL: 'Jalles Machado', HBOR: 'Helbor',
  CSED: 'Cruzeiro do Sul', ROMI: 'Romi', HBRE: 'HBR Realty', GFSA: 'Gafisa', TRIS: 'Trisul', CLSC: 'Celesc',
  BMEB: 'Banco Mercantil', SYNE: 'Syn', MELK: 'Melnick', MATD: 'Mater Dei', EUCA: 'Eucatex', PFRM: 'Profarma',
  VVEO: 'Viveo', AMOB: 'Automob', PTBL: 'Portobello', AZTE: 'AZT Energia', RCSL: 'Recrusul', ESPA: 'Espaçolaser',
  BRST: 'Brisanet', VITT: 'Vittia', CSUD: 'CSU Digital', DEXP: 'Dexxos', ENJU: 'Enjoei', ALPK: 'Estapar',
  LOGN: 'Log-In', AMBP: 'Ambipar', TPIS: 'Triunfo', LPSB: 'Lopes', ETER: 'Eternit', LAND: 'Terra Santa',
  TECN: 'Technos', BIOM: 'Biomm', CAMB: 'Cambuci', DOTZ: 'Dotz', MEAL: 'IMC', RSUL: 'Riosulense',
  BAZA: 'Banco da Amazônia', SCAR: 'São Carlos', COCE: 'Coelce', DMVF: 'd1000', AMAR: 'Marisa', SEQL: 'Sequoia',
  AALR: 'Alliar', IFCM: 'Infracommerce', CGRA: 'Grazziotin', CEBR: 'CEB', EMAE: 'EMAE', OFSA: 'Ourofino',
  SHOW: 'T4F', OIBR: 'Oi',

  // ---- prefixos aposentados ou fora do universo que ainda aparecem em carteira e histórico
  ELET: 'Eletrobras', GUAR: 'Guararapes', ODPV: 'Odontoprev', AFYA: 'Afya', PETZ: 'Petz', NEOE: 'Neoenergia',
  PASS: 'Compass', AZUL: 'Azul', CDGS: 'Copa Energia', CINT: 'CI&T', MRFG: 'Marfrig', BRFS: 'BRF', NTCO: 'Natura',
  STBP: 'Santos Brasil', AESB: 'AES Brasil', PORT: 'Wilson Sons', ZAMP: 'Zamp', SRNA: 'Serena', AEGP: 'Aegea',
  TCSA: 'Tecnisa', BPAN: 'Banco Pan', GOLL: 'Gol', EMBR: 'Embraer', CCRO: 'CCR', ARZZ: 'Arezzo', SOMA: 'Grupo Soma',
  CRFB: 'Carrefour Brasil', TRPL: 'ISA CTEEP', BRML: 'brMalls', SULA: 'SulAmérica', ENBR: 'EDP Brasil', CIEL: 'Cielo',
  GNDI: 'NotreDame Intermédica', LCAM: 'Locamerica', ENAT: 'Enauta', RRRP: '3R Petroleum', BIDI: 'Banco Inter',
  STNG: 'Stone', AGBK: 'Agibank', SNDA: 'Sonda', PAMP: 'Pampa Energia', TUPW: 'Tupi Energia', OCEA: 'Oceânica',
  JBSS: 'JBS',

  // ---- BDRs mais negociados
  XPBR: 'XP Inc.', ROXO: 'Nubank', MELI: 'Mercado Livre', NVDC: 'Nvidia', MUTC: 'Micron', INBR: 'Inter&Co',
  // BDRs e ações que entraram em 23/11/2026, com o nome do pregão cortado ("SPACE X", "TEXAS INC", "UNITED AIRLI").
  SPCX: 'SpaceX', A1KA: 'Akamai', TEXA: 'Texas Instruments', RYTT: 'RTX', SPGI: 'S&P Global', E1TN: 'Eaton',
  A1PH: 'Amphenol', TXSA: 'Ternium', A2FY: 'Afya', U1AL: 'United Airlines', PDGR: 'PDG Realty',
  TSLA: 'Tesla', AMZO: 'Amazon', GOGL: 'Alphabet', M1TA: 'Meta', MSFT: 'Microsoft', TSMC: 'TSMC', ITLC: 'Intel',
  AAPL: 'Apple', A1MD: 'AMD', M2ST: 'Strategy', ORCL: 'Oracle', STOC: 'StoneCo', P2LT: 'Palantir', AVGO: 'Broadcom',
  C2RW: 'CrowdStrike', M2RV: 'Marvell', LILY: 'Eli Lilly', BERK: 'Berkshire Hathaway', ASML: 'ASML', NFLX: 'Netflix',
  M1RN: 'Moderna', P2AN: 'Palo Alto Networks', BABA: 'Alibaba', JPMC: 'JPMorgan', N2ET: 'Cloudflare', C2OI: 'Coinbase',
  D1EL: 'Dell', D1DG: 'Datadog', W1DC: 'Western Digital', PAGS: 'PagSeguro', F1TN: 'Fortinet', COCA: 'Coca-Cola',
  BOAC: 'Bank of America', S1TX: 'Seagate', QCOM: 'Qualcomm', CTGP: 'Citigroup', A1MT: 'Applied Materials',
  FCXO: 'Freeport-McMoRan', U1BE: 'Uber', VISA: 'Visa', EXXO: 'ExxonMobil', GSGI: 'Goldman Sachs', NIKE: 'Nike',
  L1RC: 'Lam Research', BKNG: 'Booking', CHVX: 'Chevron', G1LW: 'Corning', S1NP: 'Synopsys', N1TA: 'NetApp',
  MSCD: 'Mastercard', S2NW: 'Snowflake', DISB: 'Disney', CATP: 'Caterpillar', WALM: 'Walmart', VERZ: 'Verizon',
  K1LA: 'KLA', A1NE: 'Arista Networks', C1DN: 'Cadence', MCDC: "McDonald's", WFCO: 'Wells Fargo', N1OW: 'ServiceNow',
  N1VO: 'Novo Nordisk', SSFO: 'Salesforce', V1ST: 'Vistra', JNJB: 'Johnson & Johnson', N1EM: 'Newmont', ADBE: 'Adobe',
  T1TW: 'Take-Two', PYPL: 'PayPal', UNHH: 'UnitedHealth', PEPB: 'PepsiCo', RGTI: 'Rigetti', V1RT: 'Vertiv',
  MRCK: 'Merck', AIRB: 'Airbnb', IBMB: 'IBM', BLAK: 'BlackRock', MSBR: 'Morgan Stanley', RIOT: 'Rio Tinto',
  G2EV: 'GE Vernova', S1PO: 'Spotify', S2EA: 'Sea', PGCO: 'Procter & Gamble', PFIZ: 'Pfizer', MOSC: 'Mosaic',
  DEEC: 'Deere', S2HO: 'Shopify', CSCO: 'Cisco', P1DD: 'PDD', BIDU: 'Baidu', A1PP: 'AppLovin', COWC: 'Costco',
  R2BL: 'Roblox', COPH: 'ConocoPhillips', OXYP: 'Occidental', Q2SC: 'QuantumScape', S1BS: 'Sibanye-Stillwater',
  M2PM: 'MP Materials', S2GM: 'Sigma Lithium', AURA: 'Aura Minerals',

  // ---- ETFs de nome torto
  BOVA: 'iShares Ibovespa', SMAL: 'iShares Small Cap', IVVB: 'iShares S&P 500', BOVV: 'It Now Ibovespa',
  DIVO: 'It Now IDIV', HASH: 'Hashdex Nasdaq Crypto',
};

// ------------------------------------------------------------------ leitura automática

/** Partículas descem para minúscula no meio do nome ("Banco do Brasil"). */
const PARTICULAS = new Set(['de', 'do', 'da', 'dos', 'das', 'e', 'em', 'of', 'and']);

/*
 * Siglas que ficam em caixa alta mesmo tendo vogal. Palavra sem vogal (JHSF,
 * BTGP, CSN) e de até duas letras (BB, BR, XP) já ficam sem estar aqui.
 */
const SIGLAS = new Set([
  'WEG', 'TIM', 'GPS', 'MRV', 'IRB', 'BTG', 'ABC', 'CVC', 'LWSA', 'PRIO', 'CEB', 'EMAE', 'IMC', 'BMG', 'CPFL',
  'SLC', 'SBF', 'HBR', 'CSU', 'AZT', 'T4F', 'ISA', 'CBA', 'JSL', 'BRF', 'CCR', 'AES', 'EDP', 'ETF', 'BDR', 'IBOV',
  'IDIV', 'IFIX', 'SMLL', 'USA', 'EUA', 'AMD', 'IBM', 'ASML', 'TSMC', 'KLA', 'PDD', 'CTEEP', 'CI&T', 'MSCI', 'ACWI',
]);

/* Palavras que a B3 grava sem acento (ou abreviadas) e que se leem certo com ele. */
const PALAVRAS = {
  SAO: 'São', ACUCAR: 'Açúcar', AGRICOLA: 'Agrícola', AGRICOLAS: 'Agrícolas', ENERGETICA: 'Energética',
  ELETRICA: 'Elétrica', EDUCACAO: 'Educação', EDUCACIONAL: 'Educacional', PARTICIPACOES: 'Participações',
  SAUDE: 'Saúde', LOGISTICA: 'Logística', SERVICOS: 'Serviços', INDUSTRIA: 'Indústria', COMERCIO: 'Comércio',
  MINERACAO: 'Mineração', DISTRIBUICAO: 'Distribuição', IMOBILIARIOS: 'Imobiliários', IMOBILIARIO: 'Imobiliário',
  METALURGICA: 'Metalúrgica', PETROLEO: 'Petróleo', ITAU: 'Itaú', ITAUSA: 'Itaúsa', AMAZONIA: 'Amazônia',
  ANIMA: 'Ânima', MELIUZ: 'Méliuz', ASSAI: 'Assaí', RAIZEN: 'Raízen', ONCOCLINICAS: 'Oncoclínicas',
  FARMACEUTICA: 'Farmacêutica', TELECOMUNICACOES: 'Telecomunicações', ALUMINIO: 'Alumínio', SIDERURGICA: 'Siderúrgica',
  LOCACAO: 'Locação', ENGENHARIA: 'Engenharia', BRASILIA: 'Brasília', SEGURANCA: 'Segurança',
  // abreviações do nome de pregão
  BCO: 'Banco', CIA: 'Cia.', MAGAZ: 'Magazine', TELEF: 'Telefônica', SID: 'Siderúrgica', EMPREEND: 'Empreendimentos',
  EDUCA: 'Educação', TECHN: 'Technology', ISHARES: 'iShares', ISHARE: 'iShares', CEA: 'C&A', BTGP: 'BTG',
};

/* Palavras que a B3 cola ou corta além do conserto: viram o nome inteiro. */
const GRUDADAS = {
  ITAUUNIBANCO: 'Itaú Unibanco', BBSEGURIDADE: 'BB Seguridade', RAIADROGASIL: 'Raia Drogasil',
  CSNMINERACAO: 'CSN Mineração', PLANOEPLANO: 'Plano&Plano', IRBBRASIL: 'IRB Brasil', JALLESMACHAD: 'Jalles Machado',
  ESPACOLASER: 'Espaçolaser', PETZCOBASI: 'Petz Cobasi', VITRUEDUCA: 'Vitru Educação', TERRASANTAPA: 'Terra Santa',
  PETRORECSA: 'PetroRecôncavo', ORANJEBTC: 'OranjeBTC', BRASILAGRO: 'BrasilAgro', ECORODOVIAS: 'EcoRodovias',
  OCEANPACT: 'OceanPact', BRADSAUDE: 'Bradsaúde', RANDONCORP: 'Randoncorp', D1000VFARMA: 'd1000',
  ALIBABAGR: 'Alibaba', COINBASEGLOB: 'Coinbase', GOLDMANSACHS: 'Goldman Sachs', PALANTIRTECH: 'Palantir',
  TAIWANSMFAC: 'TSMC', MERCADOLIBRE: 'Mercado Livre', INVESTOUTIL: 'Investo UTIL',
};

/* O que sobra no fim do nome de pregão e não é nome: forma jurídica e classe. */
const SUFIXO = /(?:[\s,-]+(?:S\/A|S\.\s?A\.?|SA|LTDA|PART|PARTICIPACOES|ON|PN|UNT|INC\.?|CORP\.?|HOLD|N\.V\.))+\s*$/i;

const temVogal = (s) => /[AEIOUYÀ-Ýaeiouyà-ý]/.test(s);

// Depois de hífen a palavra curta é sílaba, não sigla: "Fras-le", "Log-In".
function palavraDeLeitura(palavra, primeira, aposHifen) {
  const cima = palavra.toUpperCase();
  if (GRUDADAS[cima]) return GRUDADAS[cima];
  if (PALAVRAS[cima]) return PALAVRAS[cima];
  const baixo = palavra.toLowerCase();
  if (!primeira && PARTICULAS.has(baixo)) return baixo;
  if (aposHifen && cima.length <= 2) return cima[0] + baixo.slice(1);
  if (SIGLAS.has(cima) || cima.length <= 2 || !temVogal(cima)) return cima;
  return cima[0] + baixo.slice(1);
}

/**
 * Nome de pregão da B3 em nome de leitura, sem mapa: caixa de título, partículas
 * em minúscula, siglas preservadas, S.A. e classe fora, acentos e abreviações
 * conhecidas consertados. Nome que já vem em caixa mista só perde o S.A.
 */
export function nomeDeLeitura(nomeB3) {
  const texto = String(nomeB3 ?? '').replace(/\s+/g, ' ').trim();
  if (!texto) return '';
  const limpo = texto.replace(SUFIXO, '').trim() || texto;
  if (limpo !== limpo.toUpperCase()) return limpo;
  if (GRUDADAS[limpo]) return GRUDADAS[limpo];
  let primeira = true;
  return limpo.replace(/[A-ZÀ-Ý0-9&]+/g, (palavra, posicao) => {
    const saida = palavraDeLeitura(palavra, primeira, limpo[posicao - 1] === '-');
    primeira = false;
    return saida;
  });
}

/** O prefixo do emissor: "PETR4" vira "PETR", "M1TA34" vira "M1TA". */
export function prefixoDoTicker(ticker) {
  return String(ticker ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

/**
 * O nome que vai na tela. `ticker` pode ser o código (PETR4) ou o prefixo
 * (PETR); `nomeB3` é o nome de pregão, usado quando o mapa não tem o emissor.
 * Sem nenhum dos dois, devolve texto vazio (quem chama decide o que mostrar).
 */
export function nomeDaEmpresa(ticker, nomeB3) {
  const prefixo = prefixoDoTicker(ticker);
  if (prefixo.length === 4 && NOMES_DE_EMPRESA[prefixo]) return NOMES_DE_EMPRESA[prefixo];
  return nomeDeLeitura(nomeB3);
}
