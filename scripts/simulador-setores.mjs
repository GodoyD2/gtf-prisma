// Setor econômico de cada papel, da classificação oficial da B3.
//
//   npm run setores:simulador
//
// Por que existe: nem o COTAHIST nem a brapi (no plano em uso) trazem setor, e
// sem ele não dá para mostrar a divisão setorial de uma carteira. A B3 publica a
// taxonomia dela em `listedCompaniesProxy`, de graça, no mesmo proxy que o
// coletor de eventos já usa.
//
// A classificação vem como "Setor / Subsetor / Segmento". O primeiro nível é o
// que interessa para um gráfico de composição; os outros dois ficam guardados
// para quem quiser descer.
//
// Três coisas que custaram a descobrir:
//
//   1. `GetInitialCompanies` com `pageSize` acima de 100 devolve **HTTP 200 com
//      results vazio**, sem erro nenhum. Uma coleta com pageSize 200 termina
//      "com sucesso" e zero empresas.
//   2. `GetDetail` só aceita `codeCVM`. O prefixo do ticker não serve, então é
//      preciso montar o catálogo antes para traduzir PETR -> 9512.
//   3. A B3 corta o IP depois de algumas centenas de consultas e devolve erro de
//      rede, não 429. Como "falhou" e "não tem setor" produzem o mesmo silêncio,
//      este script **guarda a união com a rodada anterior** e sai com código de
//      erro se ninguém respondeu, igual ao simulador-eventos.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = path.join(RAIZ, 'cache', 'simulador-setores.json');
const PROXY = 'https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall';

/**
 * Setor dos BDR, escrito à mão.
 *
 * A B3 classifica quem ela lista, e o emissor de um BDR é uma empresa
 * estrangeira: dos 109 BDR da base, o proxy dá setor a três, de emissora com
 * raiz aqui (AURA33, INBR34, JBSS32), e "Não Classificados" à XP e à Eve. Sem
 * esta tabela a carteira de BDR aparece inteira como "não classificado", que é
 * pior do que não ter o gráfico. Cobre também os BDR do BDRX que não estão na
 * base de preços: não entram no simulador, mas pesam no cartão Contra o
 * benchmark.
 *
 * Os nomes seguem a taxonomia da própria B3, e não a GICS, para que uma carteira
 * misturando ação e BDR some no mesmo balde em vez de mostrar "Tecnologia" e
 * "Tecnologia da Informação" como setores diferentes. Por isso também o ponto
 * em "Petróleo. Gás": é como o proxy grafa o setor da PETR4.
 *
 * Conferida papel a papel em 13/11/2026 (havia Cloudflare em Materiais Básicos e
 * Costco em Petróleo): emissor pelo nome no COTAHIST, setor pela atividade
 * principal, no balde em que a B3 põe a brasileira do mesmo ramo (Uber em
 * transporte como a JSL, QuantumScape em autopeça como a Tupy); sem par
 * brasileiro, o setor GICS traduzido. O setor é o bloco e o nome fica ao lado do
 * ticker, para que papel fora do lugar salte à vista.
 */
const BDR_POR_SETOR = {
  'Tecnologia da Informação': {
    AAPL34: 'Apple', MSFT34: 'Microsoft', NVDC34: 'Nvidia', ORCL34: 'Oracle', ADBE34: 'Adobe',
    CSCO34: 'Cisco', IBMB34: 'IBM', ITLC34: 'Intel', A1MD34: 'AMD', ASML34: 'ASML', TSMC34: 'TSMC',
    MUTC34: 'Micron', QCOM34: 'Qualcomm', AVGO34: 'Broadcom', A1NE34: 'Arista Networks',
    A1MT34: 'Applied Materials', K1LA34: 'KLA', L1RC34: 'Lam Research', M2RV34: 'Marvell',
    D1EL34: 'Dell', W1DC34: 'Western Digital', S1TX34: 'Seagate', N1TA34: 'NetApp', G1LW34: 'Corning',
    RGTI34: 'Rigetti', C2RW34: 'CrowdStrike', P2LT34: 'Palantir', S1NP34: 'Synopsys',
    C1DN34: 'Cadence', A1PP34: 'AppLovin', S2NW34: 'Snowflake', N1OW34: 'ServiceNow',
    D1DG34: 'Datadog', N2ET34: 'Cloudflare', S2HO34: 'Shopify', M2ST34: 'Strategy',
    A1PL34: 'Applied Digital', SSFO34: 'Salesforce', P2AN34: 'Palo Alto Networks', F1TN34: 'Fortinet',
    HPQB34: 'HP', U2ST34: 'Unity', T2TD34: 'The Trade Desk', B2HI34: 'BILL', K2CG34: 'Kingsoft Cloud',
    // 23/11/2026: os que entraram com a base nova (estreia recente ou liquidez de agora).
    O1KT34: 'Okta', A1KA34: 'Akamai', Z2SC34: 'Zscaler', R2PD34: 'Rapid7', A1PH34: 'Amphenol',
    TEXA34: 'Texas Instruments', SKHY34: 'SK Hynix', ANTH34: 'Anthropic', NOKI34: 'Nokia',
  },
  'Comunicações': {
    GOGL34: 'Alphabet', GOGL35: 'Alphabet', M1TA34: 'Meta', BIDU34: 'Baidu', NFLX34: 'Netflix',
    DISB34: 'Disney', S1PO34: 'Spotify', T1TW34: 'Take-Two', R2BL34: 'Roblox', VERZ34: 'Verizon',
    ATTB34: 'AT&T', V1OD34: 'Vodafone', L1MN34: 'Lumen', B1IL34: 'Bilibili',
  },
  'Consumo Cíclico': {
    AMZO34: 'Amazon', MELI34: 'Mercado Livre', BABA34: 'Alibaba', P1DD34: 'PDD (Temu)',
    S2EA34: 'Sea (Shopee)', TSLA34: 'Tesla', NIKE34: 'Nike', MCDC34: "McDonald's",
    BKNG34: 'Booking', AIRB34: 'Airbnb', HOME34: 'Home Depot', A1AP34: 'Advance Auto Parts',
    TMCO34: 'Toyota', GMCO34: 'General Motors', FDMO34: 'Ford', JDCO34: 'JD.com', T1AL34: 'TAL Education',
    A2FY34: 'Afya',
  },
  'Consumo não Cíclico': {
    COCA34: 'Coca-Cola', PEPB34: 'PepsiCo', PGCO34: 'Procter & Gamble', WALM34: 'Walmart',
    COWC34: 'Costco', JBSS32: 'JBS', COLG34: 'Colgate-Palmolive', KHCB34: 'Kraft Heinz',
    DEOP34: 'Diageo', B1TI34: 'British American Tobacco',
  },
  'Saúde': {
    JNJB34: 'Johnson & Johnson', LILY34: 'Eli Lilly', PFIZ34: 'Pfizer', MRCK34: 'Merck',
    N1VO34: 'Novo Nordisk', M1RN34: 'Moderna', UNHH34: 'UnitedHealth', ABBV34: 'AbbVie',
    A1ZN34: 'AstraZeneca', B1NT34: 'BioNTech',
  },
  'Financeiro': {
    JPMC34: 'JPMorgan', BOAC34: 'Bank of America', WFCO34: 'Wells Fargo', CTGP34: 'Citigroup',
    GSGI34: 'Goldman Sachs', MSBR34: 'Morgan Stanley', BLAK34: 'BlackRock', BERK34: 'Berkshire Hathaway',
    VISA34: 'Visa', MSCD34: 'Mastercard', PYPL34: 'PayPal', PAGS34: 'PagSeguro', STOC34: 'StoneCo',
    ROXO34: 'Nubank', XPBR31: 'XP', INBR32: 'Inter', INBR34: 'Inter', C2OI34: 'Coinbase',
    H1SB34: 'HSBC', BCSA34: 'Santander', L1YG34: 'Lloyds', C2OL34: 'Cibest (Bancolombia)',
    AXPB34: 'American Express', N1DA34: 'Nasdaq', U2PS34: 'Upstart', SPGI34: 'S&P Global',
    // REIT fica aqui, como Multiplan e LOG na B3 (Exploração de Imóveis), inclusive o de
    // data center e o de torre.
    P1LD34: 'Prologis', S2TA34: 'STAG Industrial', SIMN34: 'Simon Property', R1IN34: 'Realty Income',
    M2PT34: 'Medical Properties Trust', EQIX34: 'Equinix', T1OW34: 'American Tower',
  },
  'Petróleo. Gás e Biocombustíveis': {
    EXXO34: 'ExxonMobil', CHVX34: 'Chevron', COPH34: 'ConocoPhillips', OXYP34: 'Occidental',
    B1PP34: 'BP', E1QN34: 'Equinor', E1CO34: 'Ecopetrol', RIGG34: 'Transocean',
  },
  'Materiais Básicos': {
    RIOT34: 'Rio Tinto', FCXO34: 'Freeport-McMoRan', N1EM34: 'Newmont', S1BS34: 'Sibanye-Stillwater',
    S2GM34: 'Sigma Lithium', M2PM34: 'MP Materials', MOSC34: 'Mosaic', ARMT34: 'ArcelorMittal',
    F2NV34: 'Franco-Nevada', G1FI34: 'Gold Fields', A1LB34: 'Albemarle', TXSA34: 'Ternium', F1MC34: 'FMC',
  },
  'Bens Industriais': {
    CATP34: 'Caterpillar', DEEC34: 'Deere', V1RT34: 'Vertiv', G2EV34: 'GE Vernova', U1BE34: 'Uber',
    Q2SC34: 'QuantumScape', EVEB31: 'Eve (Embraer)', GEOO34: 'GE Aerospace', MMMC34: '3M',
    AALL34: 'American Airlines', S2ED34: 'SolarEdge',
    BOEI34: 'Boeing', U1AL34: 'United Airlines', E1TN34: 'Eaton', RYTT34: 'RTX', SPCX34: 'SpaceX',
    FSLR34: 'First Solar',
  },
  'Utilidade Pública': {
    V1ST34: 'Vistra', NEXT34: 'NextEra Energy',
  },
};

const SETOR_DOS_BDR = {};
for (const [setor, papeis] of Object.entries(BDR_POR_SETOR)) {
  for (const ticker of Object.keys(papeis)) {
    // Na tabela antiga o C2OI34 estava em dois setores e o último vencia calado.
    if (SETOR_DOS_BDR[ticker]) throw new Error(`${ticker} aparece em ${SETOR_DOS_BDR[ticker]} e em ${setor}.`);
    SETOR_DOS_BDR[ticker] = setor;
  }
}

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function chamar(rota, params, tentativas = 3) {
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetch(`${PROXY}/${rota}/${b64(params)}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'prisma-gtf/0.1' },
        signal: AbortSignal.timeout(25000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      let j = await r.json();
      if (typeof j === 'string') j = JSON.parse(j);   // a B3 às vezes embrulha em string
      return j;
    } catch (erro) {
      if (i === tentativas - 1) return null;
      await dormir(1200 * (i + 1));
    }
  }
  return null;
}

/** Catálogo de todas as empresas listadas: prefixo do ticker -> codeCVM. */
async function catalogo() {
  const mapa = new Map();
  // 100 é o teto real: acima disso a resposta volta vazia sem dizer nada.
  const TAMANHO = 100;
  const primeira = await chamar('GetInitialCompanies', { language: 'pt-br', pageNumber: 1, pageSize: TAMANHO });
  if (!primeira?.results?.length) throw new Error('A B3 não devolveu o catálogo de empresas.');
  const paginas = primeira.page.totalPages;
  const junta = (lista) => { for (const c of lista) if (c.issuingCompany) mapa.set(c.issuingCompany.trim().toUpperCase(), c.codeCVM); };
  junta(primeira.results);

  for (let p = 2; p <= paginas; p++) {
    const j = await chamar('GetInitialCompanies', { language: 'pt-br', pageNumber: p, pageSize: TAMANHO });
    if (j?.results?.length) junta(j.results);
    process.stdout.write(`\r  catálogo: página ${p}/${paginas}, ${mapa.size} empresas`);
    await dormir(150);
  }
  process.stdout.write('\n');
  return mapa;
}

async function principal() {
  console.log('\n  Setores da B3 para a base do simulador\n');

  const base = JSON.parse(fs.readFileSync(path.join(RAIZ, 'cache', 'simulador-precos.json'), 'utf8'));
  const tickers = Object.keys(base.papeis || base.series || {});
  const prefixos = [...new Set(tickers.map((t) => t.replace(/\d+$/, '').toUpperCase()))].sort();

  const mapa = await catalogo();
  const comFicha = prefixos.filter((p) => mapa.has(p));
  console.log(`  ${tickers.length} papéis · ${prefixos.length} prefixos · ${comFicha.length} com ficha na B3\n`);

  let anterior = {};
  try { anterior = JSON.parse(fs.readFileSync(SAIDA, 'utf8')).setores || {}; } catch { /* primeira rodada */ }

  const setores = { ...anterior };
  let novos = 0; let falhas = 0; let respondeu = 0;

  for (let i = 0; i < comFicha.length; i++) {
    const prefixo = comFicha[i];
    // Já coletado numa rodada anterior: não gasta consulta com o que não muda.
    if (setores[prefixo]) continue;

    const j = await chamar('GetDetail', { codeCVM: mapa.get(prefixo), language: 'pt-br' });
    const o = Array.isArray(j) ? j[0] : j;
    if (o) respondeu++;
    const bruto = o?.industryClassification;
    if (bruto) {
      const partes = String(bruto).split('/').map((x) => x.trim()).filter(Boolean);
      setores[prefixo] = { setor: partes[0] || 'Não classificado', subsetor: partes[1] || '', segmento: partes[2] || '', empresa: o.companyName || '' };
      novos++;
    } else {
      falhas++;
    }
    if (i % 25 === 0) process.stdout.write(`\r  fichas: ${i + 1}/${comFicha.length} · ${novos} novas · ${falhas} sem setor`);
    await dormir(220);
  }
  process.stdout.write('\n');

  /*
   * Falha fechada: se nenhuma consulta respondeu, o IP foi cortado e gravar
   * agora congelaria uma base pela metade como se fosse completa.
   */
  if (respondeu === 0 && novos === 0 && comFicha.some((p) => !anterior[p])) {
    console.error('\n  Nenhuma ficha respondeu. A B3 provavelmente cortou o IP; rode de novo mais tarde.\n');
    process.exit(1);
  }

  // Expande de prefixo para ticker, que é como o app consulta. Os BDR da tabela
  // fora da base entram também: o BDRX tem dezenas, e o cartão Contra o benchmark
  // os mostrava como não classificados.
  const porTicker = {};
  for (const t of new Set([...tickers, ...Object.keys(SETOR_DOS_BDR)])) {
    const f = setores[t.replace(/\d+$/, '').toUpperCase()];
    // A tabela dos BDR complementa; a B3 tem prioridade onde ela responde com um
    // setor. "Não Classificados" é resposta, não setor: a XP e a Eve ficavam nele
    // mesmo estando na tabela.
    const daB3 = f?.setor === 'Não Classificados' && SETOR_DOS_BDR[t] ? undefined : f?.setor;
    porTicker[t] = daB3 || SETOR_DOS_BDR[t] || undefined;
    if (!porTicker[t]) delete porTicker[t];
  }

  fs.writeFileSync(SAIDA, JSON.stringify({
    geradoEm: new Date().toISOString(),
    fonte: 'B3 · listedCompaniesProxy/CompanyCall/GetDetail (industryClassification)',
    aviso: 'Primeiro nível da classificação setorial da B3. Papel sem ficha no proxy fica de fora e a tela mostra como não classificado.',
    setores,
    porTicker,
  }, null, 0));

  const cobertura = tickers.filter((t) => porTicker[t]).length;
  const foraDaBase = Object.keys(porTicker).length - cobertura;
  console.log(`\n  ${Object.keys(setores).length} empresas classificadas · ${cobertura} dos ${tickers.length} papéis cobertos (${(cobertura / tickers.length * 100).toFixed(0)}%) · mais ${foraDaBase} BDR fora da base, pela tabela`);
  const contagem = {};
  for (const t of tickers) if (porTicker[t]) contagem[porTicker[t]] = (contagem[porTicker[t]] || 0) + 1;
  console.log('\n  setores encontrados:');
  for (const [s, n] of Object.entries(contagem).sort((a, b) => b[1] - a[1])) console.log(`   ${String(n).padStart(4)}  ${s}`);
  console.log(`\n  gravado em ${path.relative(RAIZ, SAIDA)}\n`);
}

principal().catch((erro) => { console.error('\n  Falhou:', erro.message, '\n'); process.exit(1); });
