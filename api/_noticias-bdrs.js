// Mapa BDR (B3) -> ticker da ação original nos EUA.
// Não existe regra determinística: o sufixo 34/35 identifica o BDR, mas as 4 letras
// da frente são arbitrárias (A1MD34 = AMD, ITLC34 = INTC). Por isso, tabela.
// Se um BDR novo entrar na carteira e não estiver aqui, o dashboard deixa você
// preencher o campo "US" na mão — é só isso que essa tabela alimenta.

// Nomes usados pela imprensa, distintos da razão social do cadastro da B3.
export const NOMES_BDR = {
  M1TA34:['Meta','Meta Platforms','Facebook'],
  GOGL34:['Google','Alphabet'], GOGL35:['Google','Alphabet'],
  DISB34:['Disney','Walt Disney'], NVDC34:['Nvidia'],
  MSFT34:['Microsoft'], AAPL34:['Apple'], AMZO34:['Amazon'],
  TSLA34:['Tesla'], NFLX34:['Netflix'], ORCL34:['Oracle'],
};

// "Meta" também é objetivo. Só aceitamos a marca com contexto corporativo,
// mantendo fora títulos como "Meta de inflação" e "meta de vendas da empresa".
export function mencionaMetaEmpresa(texto) {
  const s=String(texto||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  return /\bMeta\b(?!\s+(?:de|do|da|dos|das|para|fiscal|inflacionaria)\b)/.test(s)
    && (/\b(?:Meta Platforms|Zuckerberg|Facebook|Instagram|WhatsApp)\b/i.test(s)
      || /\bMeta\s+(?:anuncia|lanca|compra|adquire|investe|apresenta|reporta|divulga|demite|contrata|fecha|aprova|sobe|cai|avanca|recua|dispara|lucra|registra|preve|tem)\b/i.test(s));
}

export const BDR_US = {
  P2LT34: 'PLTR', // Palantir (cadastro vigente do Prisma)
  SSFO34: 'CRM',  // Salesforce
  N1OW34: 'NOW',  // ServiceNow
  // Carteira de BDR's e Agressiva (julho/2026)
  TSMC34: 'TSM',   // Taiwan Semiconductor
  A1MD34: 'AMD',   // Advanced Micro Devices
  ASML34: 'ASML',  // ASML Holding
  CHVX34: 'CVX',   // Chevron
  CTGP34: 'C',     // Citigroup
  ITLC34: 'INTC',  // Intel
  LILY34: 'LLY',   // Eli Lilly
  MUTC34: 'MU',    // Micron Technology
  UNHH34: 'UNH',   // UnitedHealth Group
  A1MT34: 'AMAT',  // Applied Materials
  A1NE34: 'ANET',  // Arista Networks
  C2RW34: 'CRWD',  // CrowdStrike
  D1EL34: 'DELL',  // Dell Technologies
  GSGI34: 'GS',    // Goldman Sachs
  RIOT34: 'RIO',   // Rio Tinto

  // Saíram em julho, mas voltam com frequência
  AAPL34: 'AAPL',  // Apple
  QCOM34: 'QCOM',  // Qualcomm
  GOGL34: 'GOOGL', // Alphabet
  MSFT34: 'MSFT',  // Microsoft
  AMZO34: 'AMZN',  // Amazon
  NVDC34: 'NVDA',  // NVIDIA
  M1TA34: 'META',  // Meta Platforms
  TSLA34: 'TSLA',  // Tesla
  NFLX34: 'NFLX',  // Netflix
  JPMC34: 'JPM',   // JPMorgan Chase
  BOAC34: 'BAC',   // Bank of America
  JNJB34: 'JNJ',   // Johnson & Johnson
  PGCO34: 'PG',    // Procter & Gamble
  COCA34: 'KO',    // Coca-Cola
  WALM34: 'WMT',   // Walmart
  DISB34: 'DIS',   // Disney
  ORCL34: 'ORCL',  // Oracle
  SBUB34: 'SBUX',  // Starbucks
  MCDC34: 'MCD',   // McDonald's
  PFIZ34: 'PFE',   // Pfizer
  ABTT34: 'ABT',   // Abbott
  MRCK34: 'MRK',   // Merck
  EXXO34: 'XOM',   // Exxon Mobil
  BERK34: 'BRK.B', // Berkshire Hathaway
  VISA34: 'V',     // Visa
  MSCD34: 'MA',    // Mastercard
  PYPL34: 'PYPL',  // PayPal
  ADBE34: 'ADBE',  // Adobe
  CSCO34: 'CSCO',  // Cisco
  IBMB34: 'IBM',   // IBM
  HOME34: 'HD',    // Home Depot
  NIKE34: 'NKE',   // Nike
  BOEI34: 'BA',    // Boeing
  CATP34: 'CAT',   // Caterpillar
  HONB34: 'HON',   // Honeywell
  ROXO34: 'NU',    // Nu Holdings
  SHOP34: 'SHOP',  // Shopify
  UBER34: 'UBER',  // Uber
  ABBV34: 'ABBV',  // AbbVie
  TMOS34: 'TMO',   // Thermo Fisher
  DEEC34: 'DE',    // Deere
  LMTB34: 'LMT',   // Lockheed Martin
  SCHW34: 'SCHW',  // Charles Schwab
  MSBR34: 'MS',    // Morgan Stanley
  WFCO34: 'WFC',   // Wells Fargo
  BLAK34: 'BLK',   // BlackRock
  COPH34: 'COP',   // ConocoPhillips
  P1LT34: 'PLTR',  // Palantir
  ARMT34: 'ARM',   // Arm Holdings
  BABA34: 'BABA',  // Alibaba
  V1RT34: 'VRT',   // Vertiv
  L1RC34: 'LRCX',  // Lam Research
  K1LA34: 'KLAC',  // KLA Corporation
  T1XN34: 'TXN',   // Texas Instruments
  QRVO34: 'QRVO',  // Qorvo
  BRDG34: 'AVGO',  // Broadcom
};

// BDR e ações estrangeiras terminam em 34/35 (patrocinado/não patrocinado).
export function ehBDR(ticker) {
  return /(?:34|35)$/.test(String(ticker || '').toUpperCase());
}

export function tickerUS(ativo) {
  if (ativo?.us) return String(ativo.us).toUpperCase();
  return BDR_US[String(ativo?.ticker || '').toUpperCase()] || null;
}
