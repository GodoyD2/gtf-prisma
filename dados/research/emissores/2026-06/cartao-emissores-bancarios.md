---
card_id: emissores-bancarios
versao: 3.0-ifdata-2026-06
data_corte: 2026-06-30
vigencia_ate: 2027-01-31
cadencia: trimestral
autor: The Link Research
responsavel: a definir pela The Link Research
publicado_em: 2026-11-18
status: rascunho
fonte: BCB IF.data, data-base 06/2026
---
# Cartão: emissores-bancarios

> Guia de Renda Fixa · Emissores bancários, data-base 06/2026: 129 instituições, 23 para comprar, 97 para comprar até o limite do FGC, 5 para não comprar e 4 sem dados. Triagem de solvência e porte a partir do IF.data; não substitui rating, inadimplência, liquidez nem o rating interno da mesa.

```json
{
  "tiers": [
    [
      1,
      [
        "itau",
        "itau unibanco",
        "bb",
        "banco do brasil",
        "caixa",
        "cef",
        "caixa economica",
        "caixa economica federal",
        "bradesco",
        "santander",
        "btg",
        "btg pactual",
        "xp",
        "banco xp",
        "safra",
        "sicredi",
        "banco cooperativo sicredi",
        "cooperativo sicredi",
        "sicoob",
        "bancoob",
        "banrisul",
        "citibank",
        "citi",
        "votorantim",
        "bv",
        "banco bv",
        "jp morgan",
        "jpmorgan",
        "j p morgan",
        "jp morgan chase",
        "banco inter",
        "inter",
        "banco do nordeste",
        "banco do nordeste do brasil",
        "bnb",
        "nordeste",
        "pagseguro",
        "pagbank",
        "abc brasil",
        "abc",
        "banco da amazonia",
        "basa",
        "amazonia",
        "rabobank",
        "picpay",
        "bnp paribas",
        "agibank"
      ]
    ],
    [
      2,
      [
        "c6",
        "c6 bank",
        "daycoval",
        "volkswagen",
        "bmg",
        "mercantil do brasil",
        "mercantil",
        "banestes",
        "bofa merrill lynch",
        "pine",
        "bocom",
        "stellantis",
        "classico",
        "goldman sachs",
        "fibra",
        "cnh industrial capital",
        "morgan stanley",
        "csf",
        "bank of china",
        "deutsche",
        "banpara",
        "banco do estado do para",
        "bco do est do pa",
        "mercedes benz",
        "credit agricole",
        "honda",
        "br partners",
        "sofisa",
        "gm",
        "scotiabank",
        "hsbc",
        "volvo",
        "ubs",
        "mizuho",
        "scania",
        "inbursa",
        "parana banco",
        "parana",
        "banese",
        "banco do estado de sergipe",
        "bco do est de se",
        "toyota",
        "mufg",
        "bs2",
        "sumitomo mitsui",
        "crefisa",
        "banco industrial do brasil",
        "industrial do brasil",
        "paccar",
        "societe generale",
        "omni",
        "haitong",
        "traton",
        "caterpillar",
        "rodobens",
        "rendimento",
        "triangulo",
        "yamaha motor",
        "luso brasileiro",
        "cargill",
        "andbank",
        "intesa sanpaolo",
        "ouribank",
        "randon",
        "bbva",
        "kdb",
        "bbc",
        "abn amro clearing",
        "bari",
        "banco paulista",
        "paulista",
        "senffnet",
        "topazio",
        "state street",
        "caixa geral",
        "ribeirao preto",
        "icbc",
        "moneo",
        "komatsu",
        "keb",
        "banco b3",
        "b3",
        "ibm",
        "semear",
        "bny mellon",
        "xcmg",
        "travelex",
        "tricury",
        "vr",
        "fator",
        "woori bank",
        "deutsche sparkassen leasing",
        "ebury",
        "braza bank",
        "stonex",
        "western union",
        "la provincia b aires bce",
        "sany",
        "la nacion argentina",
        "induscred",
        "rnx",
        "cedula",
        "finaxis",
        "intex bank",
        "moneycorp",
        "porto real",
        "social bank"
      ]
    ],
    [
      3,
      [
        "lage landen",
        "digimais",
        "genial",
        "afinz",
        "arbi"
      ]
    ],
    [
      "sem dados",
      [
        "original",
        "novo continental",
        "brb",
        "guanabara"
      ]
    ]
  ],
  "fgc": {
    "tetoPorInstituicao": 250000
  },
  "ambiguas": [],
  "metodologia": {
    "cortes": {
      "basileiaMinima": 0.11,
      "imobilizacaoMaxima": 0.5,
      "ativoTier1": 50000000000,
      "basileiaTier1": 0.13,
      "capitalFino": [
        0.11,
        0.13
      ]
    },
    "ordem": "Tier 3 (Basileia abaixo do mínimo ou imobilização acima do máximo), Tier 1 (S1, ou ativo e Basileia acima dos cortes), Tier 2 (demais com dados), sem dados (Basileia não informada)",
    "periodoDoLucro": "semestre"
  },
  "instituicoes": [
    {
      "cod": "C0080099",
      "nome": "Itaú",
      "tier": 1,
      "sr": "S1",
      "controle": "Priv. Nac.",
      "ativoBi": 2846.4,
      "plBi": 249.8,
      "basileia": 15.35,
      "imobilizacao": 18.22,
      "lucroMi": 24670,
      "sinais": [],
      "chaves": [
        "itau",
        "itau unibanco"
      ]
    },
    {
      "cod": "C0080329",
      "nome": "BB",
      "tier": 1,
      "sr": "S1",
      "controle": "Público",
      "ativoBi": 2583.6,
      "plBi": 181.8,
      "basileia": 13.91,
      "imobilizacao": 21.68,
      "lucroMi": 6551,
      "sinais": [],
      "chaves": [
        "bb",
        "banco do brasil"
      ]
    },
    {
      "cod": "C0080738",
      "nome": "Caixa Econômica Federal",
      "tier": 1,
      "sr": "S1",
      "controle": "Público",
      "ativoBi": 2386,
      "plBi": 118.8,
      "basileia": 15.45,
      "imobilizacao": 10.73,
      "lucroMi": 6586,
      "sinais": [],
      "chaves": [
        "caixa",
        "cef",
        "caixa economica",
        "caixa economica federal"
      ]
    },
    {
      "cod": "C0080075",
      "nome": "Bradesco",
      "tier": 1,
      "sr": "S1",
      "controle": "Priv. Nac.",
      "ativoBi": 2015.2,
      "plBi": 185.2,
      "basileia": 15.56,
      "imobilizacao": 31.61,
      "lucroMi": 12113,
      "sinais": [],
      "chaves": [
        "bradesco"
      ]
    },
    {
      "cod": "C0080185",
      "nome": "Santander",
      "tier": 1,
      "sr": "S1",
      "controle": "Estrang.",
      "ativoBi": 1314.9,
      "plBi": 106.7,
      "basileia": 15.34,
      "imobilizacao": 14.88,
      "lucroMi": 7728,
      "sinais": [],
      "chaves": [
        "santander"
      ]
    },
    {
      "cod": "C0080336",
      "nome": "BTG Pactual",
      "tier": 1,
      "sr": "S1",
      "controle": "Priv. Nac.",
      "ativoBi": 858.4,
      "plBi": 84.3,
      "basileia": 16.04,
      "imobilizacao": 29.66,
      "lucroMi": 9472,
      "sinais": [],
      "chaves": [
        "btg",
        "btg pactual"
      ]
    },
    {
      "cod": "C0082475",
      "nome": "XP",
      "tier": 1,
      "sr": "S2",
      "controle": "Priv. Nac.",
      "ativoBi": 305.3,
      "plBi": 12.5,
      "basileia": 13.28,
      "imobilizacao": 47.07,
      "lucroMi": 366,
      "sinais": [],
      "chaves": [
        "xp",
        "banco xp"
      ]
    },
    {
      "cod": "C0080109",
      "nome": "Safra",
      "tier": 1,
      "sr": "S2",
      "controle": "Priv. Nac.",
      "ativoBi": 273.6,
      "plBi": 18.7,
      "basileia": 18.14,
      "imobilizacao": 8.89,
      "lucroMi": 1912,
      "sinais": [],
      "chaves": [
        "safra"
      ]
    },
    {
      "cod": "C0080745",
      "nome": "Bco Cooperativo Sicredi",
      "tier": 1,
      "sr": "S2",
      "controle": "Priv. Nac.",
      "ativoBi": 235.3,
      "plBi": 5.5,
      "basileia": 20.16,
      "imobilizacao": 1.58,
      "lucroMi": 163,
      "sinais": [],
      "chaves": [
        "sicredi",
        "banco cooperativo sicredi",
        "cooperativo sicredi"
      ]
    },
    {
      "cod": "C0080879",
      "nome": "Banco Sicoob",
      "tier": 1,
      "sr": "S2",
      "controle": "Priv. Nac.",
      "ativoBi": 223.4,
      "plBi": 7,
      "basileia": 20.29,
      "imobilizacao": 9.76,
      "lucroMi": 460,
      "sinais": [],
      "chaves": [
        "sicoob",
        "bancoob"
      ]
    },
    {
      "cod": "C0080154",
      "nome": "Banrisul",
      "tier": 1,
      "sr": "S2",
      "controle": "Público",
      "ativoBi": 172.6,
      "plBi": 11.6,
      "basileia": 15.91,
      "imobilizacao": 12.97,
      "lucroMi": 547,
      "sinais": [],
      "chaves": [
        "banrisul"
      ]
    },
    {
      "cod": "C0080192",
      "nome": "Citibank",
      "tier": 1,
      "sr": "S2",
      "controle": "Estrang.",
      "ativoBi": 169.1,
      "plBi": 11.2,
      "basileia": 15.37,
      "imobilizacao": 2.45,
      "lucroMi": 1279,
      "sinais": [],
      "chaves": [
        "citibank",
        "citi"
      ]
    },
    {
      "cod": "C0080484",
      "nome": "Votorantim",
      "tier": 1,
      "sr": "S2",
      "controle": "Priv. Nac.",
      "ativoBi": 154.3,
      "plBi": 13,
      "basileia": 15.88,
      "imobilizacao": 3.93,
      "lucroMi": 962,
      "sinais": [],
      "chaves": [
        "votorantim",
        "bv",
        "banco bv"
      ]
    },
    {
      "cod": "C0080116",
      "nome": "JP Morgan Chase",
      "tier": 1,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 102.1,
      "plBi": 12.3,
      "basileia": 21.69,
      "imobilizacao": 1.93,
      "lucroMi": 1059,
      "sinais": [],
      "chaves": [
        "jp morgan",
        "jpmorgan",
        "j p morgan",
        "jp morgan chase"
      ]
    },
    {
      "cod": "C0080996",
      "nome": "Inter",
      "tier": 1,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 101.3,
      "plBi": 7.5,
      "basileia": 14.4,
      "imobilizacao": 8.39,
      "lucroMi": 721,
      "sinais": [],
      "chaves": [
        "banco inter",
        "inter"
      ]
    },
    {
      "cod": "C0081593",
      "nome": "Bco Do Nordeste Do Brasil S.A.",
      "tier": 1,
      "sr": "S2",
      "controle": "Público",
      "ativoBi": 81.1,
      "plBi": 16.9,
      "basileia": 15.14,
      "imobilizacao": 2.4,
      "lucroMi": 1078,
      "sinais": [],
      "chaves": [
        "banco do nordeste",
        "banco do nordeste do brasil",
        "bnb",
        "nordeste"
      ]
    },
    {
      "cod": "C0084813",
      "nome": "PagSeguro",
      "tier": 1,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 77.1,
      "plBi": 8.6,
      "basileia": 15.04,
      "imobilizacao": 0,
      "lucroMi": 998,
      "sinais": [],
      "chaves": [
        "pagseguro",
        "pagbank"
      ]
    },
    {
      "cod": "C0080312",
      "nome": "ABC-Brasil",
      "tier": 1,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 69.6,
      "plBi": 7.3,
      "basileia": 16.18,
      "imobilizacao": 0.37,
      "lucroMi": 493,
      "sinais": [],
      "chaves": [
        "abc brasil",
        "abc"
      ]
    },
    {
      "cod": "C0081249",
      "nome": "Bco Da Amazonia S.A.",
      "tier": 1,
      "sr": "S3",
      "controle": "Público",
      "ativoBi": 67.4,
      "plBi": 7.3,
      "basileia": 13.02,
      "imobilizacao": 2.56,
      "lucroMi": 353,
      "sinais": [],
      "chaves": [
        "banco da amazonia",
        "basa",
        "amazonia"
      ]
    },
    {
      "cod": "C0081555",
      "nome": "Bco Rabobank Intl Brasil S.A.",
      "tier": 1,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 54.7,
      "plBi": 5.7,
      "basileia": 14.21,
      "imobilizacao": 2.66,
      "lucroMi": 271,
      "sinais": [],
      "chaves": [
        "rabobank"
      ]
    },
    {
      "cod": "C0088022",
      "nome": "Picpay",
      "tier": 1,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 51.6,
      "plBi": 7.3,
      "basileia": 15.93,
      "imobilizacao": 0,
      "lucroMi": 361,
      "sinais": [],
      "chaves": [
        "picpay"
      ]
    },
    {
      "cod": "C0080673",
      "nome": "BNP Paribas",
      "tier": 1,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 50.9,
      "plBi": 4.7,
      "basileia": 16.58,
      "imobilizacao": 1.21,
      "lucroMi": 87,
      "sinais": [],
      "chaves": [
        "bnp paribas"
      ]
    },
    {
      "cod": "C0083694",
      "nome": "Agibank",
      "tier": 1,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 50.4,
      "plBi": 8,
      "basileia": 13.89,
      "imobilizacao": 46.89,
      "lucroMi": 168,
      "sinais": [],
      "chaves": [
        "agibank"
      ]
    },
    {
      "cod": "C0084844",
      "nome": "Banco C6",
      "tier": 2,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 170.6,
      "plBi": 7,
      "basileia": 12.57,
      "imobilizacao": 11.76,
      "lucroMi": 1256,
      "sinais": [
        "CAPITAL FINO"
      ],
      "chaves": [
        "c6",
        "c6 bank"
      ]
    },
    {
      "cod": "C0081744",
      "nome": "Bco Daycoval S.A",
      "tier": 2,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 107.7,
      "plBi": 7.7,
      "basileia": 12.84,
      "imobilizacao": 16.53,
      "lucroMi": 902,
      "sinais": [
        "CAPITAL FINO"
      ],
      "chaves": [
        "daycoval"
      ]
    },
    {
      "cod": "C0080202",
      "nome": "Volkswagen",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 60.9,
      "plBi": 8.5,
      "basileia": 12.49,
      "imobilizacao": 0.12,
      "lucroMi": -203,
      "sinais": [
        "PREJUÍZO NO SEMESTRE",
        "CAPITAL FINO"
      ],
      "chaves": [
        "volkswagen"
      ]
    },
    {
      "cod": "C0080178",
      "nome": "BMG",
      "tier": 2,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 49,
      "plBi": 4.3,
      "basileia": 13.32,
      "imobilizacao": 31.52,
      "lucroMi": 305,
      "sinais": [],
      "chaves": [
        "bmg"
      ]
    },
    {
      "cod": "C0080123",
      "nome": "Mercantil Do Brasil",
      "tier": 2,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 42.7,
      "plBi": 3.1,
      "basileia": 17.22,
      "imobilizacao": 31.65,
      "lucroMi": 549,
      "sinais": [],
      "chaves": [
        "mercantil do brasil",
        "mercantil"
      ]
    },
    {
      "cod": "C0080147",
      "nome": "Banestes",
      "tier": 2,
      "sr": "S3",
      "controle": "Público",
      "ativoBi": 42.6,
      "plBi": 2.5,
      "basileia": 14.89,
      "imobilizacao": 26.39,
      "lucroMi": 226,
      "sinais": [],
      "chaves": [
        "banestes"
      ]
    },
    {
      "cod": "C0080556",
      "nome": "BofA Merrill Lynch",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 41.2,
      "plBi": 7.5,
      "basileia": 26.72,
      "imobilizacao": 1.97,
      "lucroMi": 597,
      "sinais": [],
      "chaves": [
        "bofa merrill lynch"
      ]
    },
    {
      "cod": "C0080374",
      "nome": "Pine",
      "tier": 2,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 37.6,
      "plBi": 1.8,
      "basileia": 14.31,
      "imobilizacao": 8.39,
      "lucroMi": 314,
      "sinais": [],
      "chaves": [
        "pine"
      ]
    },
    {
      "cod": "C0084624",
      "nome": "Bocom",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 35.8,
      "plBi": 1.8,
      "basileia": 17.21,
      "imobilizacao": 0.42,
      "lucroMi": 258,
      "sinais": [],
      "chaves": [
        "bocom"
      ]
    },
    {
      "cod": "C0087298",
      "nome": "Stellantis",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 35.1,
      "plBi": 8.9,
      "basileia": 15.06,
      "imobilizacao": 0.15,
      "lucroMi": 433,
      "sinais": [],
      "chaves": [
        "stellantis"
      ]
    },
    {
      "cod": "C0081665",
      "nome": "Bco Classico S.A.",
      "tier": 2,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 35,
      "plBi": 21.6,
      "basileia": 22.01,
      "imobilizacao": 1.58,
      "lucroMi": 53,
      "sinais": [],
      "chaves": [
        "classico"
      ]
    },
    {
      "cod": "C0080714",
      "nome": "Goldman Sachs",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 33.6,
      "plBi": 5.9,
      "basileia": 29.79,
      "imobilizacao": 1.75,
      "lucroMi": 686,
      "sinais": [],
      "chaves": [
        "goldman sachs"
      ]
    },
    {
      "cod": "C0081483",
      "nome": "Bco Fibra S.A.",
      "tier": 2,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 26.9,
      "plBi": 1.5,
      "basileia": 11.23,
      "imobilizacao": 17.33,
      "lucroMi": 155,
      "sinais": [
        "CAPITAL FINO"
      ],
      "chaves": [
        "fibra"
      ]
    },
    {
      "cod": "C0081407",
      "nome": "Banco CNH Industrial Capital S.A",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 24.2,
      "plBi": 2.6,
      "basileia": 15.75,
      "imobilizacao": 0.07,
      "lucroMi": -99,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "cnh industrial capital"
      ]
    },
    {
      "cod": "C0080628",
      "nome": "Morgan Stanley",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 24.1,
      "plBi": 7.3,
      "basileia": 28.73,
      "imobilizacao": 1.51,
      "lucroMi": 455,
      "sinais": [],
      "chaves": [
        "morgan stanley"
      ]
    },
    {
      "cod": "C0081610",
      "nome": "Bco CSF S.A.",
      "tier": 2,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 23.8,
      "plBi": 3.4,
      "basileia": 15.68,
      "imobilizacao": 7.16,
      "lucroMi": 300,
      "sinais": [],
      "chaves": [
        "csf"
      ]
    },
    {
      "cod": "C0080295",
      "nome": "Bank Of China (Brasil)",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 22.3,
      "plBi": 1.9,
      "basileia": 15.32,
      "imobilizacao": 1.56,
      "lucroMi": 1,
      "sinais": [],
      "chaves": [
        "bank of china"
      ]
    },
    {
      "cod": "C0080532",
      "nome": "Deutsche",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 21.7,
      "plBi": 3.1,
      "basileia": 17.91,
      "imobilizacao": 1.39,
      "lucroMi": 101,
      "sinais": [],
      "chaves": [
        "deutsche"
      ]
    },
    {
      "cod": "C0081586",
      "nome": "Bco Do Est. Do Pa S.A.",
      "tier": 2,
      "sr": "S3",
      "controle": "Público",
      "ativoBi": 21.4,
      "plBi": 2.2,
      "basileia": 16.74,
      "imobilizacao": 5.5,
      "lucroMi": 101,
      "sinais": [],
      "chaves": [
        "banpara",
        "banco do estado do para",
        "bco do est do pa"
      ]
    },
    {
      "cod": "C0080563",
      "nome": "Mercedes-Benz",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 20.8,
      "plBi": 2.4,
      "basileia": 13.08,
      "imobilizacao": 0.37,
      "lucroMi": 39,
      "sinais": [],
      "chaves": [
        "mercedes benz"
      ]
    },
    {
      "cod": "C0080491",
      "nome": "Credit Agricole",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 20.2,
      "plBi": 4.3,
      "basileia": 28.85,
      "imobilizacao": 0.23,
      "lucroMi": 138,
      "sinais": [],
      "chaves": [
        "credit agricole"
      ]
    },
    {
      "cod": "C0080611",
      "nome": "Honda",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 19.7,
      "plBi": 7,
      "basileia": 19.63,
      "imobilizacao": 0.29,
      "lucroMi": 353,
      "sinais": [],
      "chaves": [
        "honda"
      ]
    },
    {
      "cod": "C0080934",
      "nome": "BR Partners",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 18.2,
      "plBi": 0.6,
      "basileia": 21.59,
      "imobilizacao": 1.51,
      "lucroMi": -5,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "br partners"
      ]
    },
    {
      "cod": "C0080271",
      "nome": "Sofisa",
      "tier": 2,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 18.1,
      "plBi": 1.2,
      "basileia": 16.5,
      "imobilizacao": 8.15,
      "lucroMi": 40,
      "sinais": [],
      "chaves": [
        "sofisa"
      ]
    },
    {
      "cod": "C0080848",
      "nome": "GM",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 17.8,
      "plBi": 2.9,
      "basileia": 19.43,
      "imobilizacao": 1.15,
      "lucroMi": 277,
      "sinais": [],
      "chaves": [
        "gm"
      ]
    },
    {
      "cod": "C0081452",
      "nome": "Scotiabank Brasil",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 16.8,
      "plBi": 3.3,
      "basileia": 32.29,
      "imobilizacao": 1.04,
      "lucroMi": 157,
      "sinais": [],
      "chaves": [
        "scotiabank"
      ]
    },
    {
      "cod": "C0084741",
      "nome": "Banco HSBC",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 16.7,
      "plBi": 1.6,
      "basileia": 23.36,
      "imobilizacao": 1.61,
      "lucroMi": 92,
      "sinais": [],
      "chaves": [
        "hsbc"
      ]
    },
    {
      "cod": "C0080769",
      "nome": "Volvo",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 16.4,
      "plBi": 4.2,
      "basileia": 24.97,
      "imobilizacao": 7.75,
      "lucroMi": 198,
      "sinais": [],
      "chaves": [
        "volvo"
      ]
    },
    {
      "cod": "C0080219",
      "nome": "UBS (Brasil)",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 15.6,
      "plBi": 4.7,
      "basileia": 35.86,
      "imobilizacao": 3.94,
      "lucroMi": -230,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "ubs"
      ]
    },
    {
      "cod": "C0080697",
      "nome": "Mizuho",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 15,
      "plBi": 1.3,
      "basileia": 21.26,
      "imobilizacao": 0.25,
      "lucroMi": 40,
      "sinais": [],
      "chaves": [
        "mizuho"
      ]
    },
    {
      "cod": "C0080776",
      "nome": "Scania",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 14.9,
      "plBi": 1.7,
      "basileia": 12.87,
      "imobilizacao": 1.02,
      "lucroMi": -23,
      "sinais": [
        "PREJUÍZO NO SEMESTRE",
        "CAPITAL FINO"
      ],
      "chaves": [
        "scania"
      ]
    },
    {
      "cod": "C0081335",
      "nome": "Bco Inbursa S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 14.6,
      "plBi": 1.4,
      "basileia": 13.42,
      "imobilizacao": 0.06,
      "lucroMi": 50,
      "sinais": [],
      "chaves": [
        "inbursa"
      ]
    },
    {
      "cod": "C0080233",
      "nome": "Paraná Banco",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 14.4,
      "plBi": 1.3,
      "basileia": 15.69,
      "imobilizacao": 7.94,
      "lucroMi": 64,
      "sinais": [],
      "chaves": [
        "parana banco",
        "parana"
      ]
    },
    {
      "cod": "C0081634",
      "nome": "Bco Do Est. De Se S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Público",
      "ativoBi": 13.9,
      "plBi": 1,
      "basileia": 13.35,
      "imobilizacao": 12.62,
      "lucroMi": 63,
      "sinais": [],
      "chaves": [
        "banese",
        "banco do estado de sergipe",
        "bco do est de se"
      ]
    },
    {
      "cod": "C0081562",
      "nome": "Bco Toyota Do Brasil S.A.",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 13,
      "plBi": 1.4,
      "basileia": 13.01,
      "imobilizacao": 5.93,
      "lucroMi": 138,
      "sinais": [],
      "chaves": [
        "toyota"
      ]
    },
    {
      "cod": "C0081713",
      "nome": "Bco MUFG Brasil S.A.",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 12,
      "plBi": 1.7,
      "basileia": 34.56,
      "imobilizacao": 1.05,
      "lucroMi": 44,
      "sinais": [],
      "chaves": [
        "mufg"
      ]
    },
    {
      "cod": "C0080422",
      "nome": "BS2",
      "tier": 2,
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 10.3,
      "plBi": 1.1,
      "basileia": 13.98,
      "imobilizacao": 29.77,
      "lucroMi": 48,
      "sinais": [],
      "chaves": [
        "bs2"
      ]
    },
    {
      "cod": "C0081720",
      "nome": "Bco Sumitomo Mitsui Brasil S.A.",
      "tier": 2,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 9.3,
      "plBi": 2,
      "basileia": 27.8,
      "imobilizacao": 1.53,
      "lucroMi": 25,
      "sinais": [],
      "chaves": [
        "sumitomo mitsui"
      ]
    },
    {
      "cod": "C0083632",
      "nome": "Crefisa S.A. CFI",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 9.2,
      "plBi": 6.9,
      "basileia": 49.08,
      "imobilizacao": 0.87,
      "lucroMi": 91,
      "sinais": [],
      "chaves": [
        "crefisa"
      ]
    },
    {
      "cod": "C0080477",
      "nome": "Industrial Do Brasil",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 8.3,
      "plBi": 0.8,
      "basileia": 17.11,
      "imobilizacao": 15.83,
      "lucroMi": 45,
      "sinais": [],
      "chaves": [
        "banco industrial do brasil",
        "industrial do brasil"
      ]
    },
    {
      "cod": "C0084899",
      "nome": "Banco Paccar",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 8.3,
      "plBi": 2.9,
      "basileia": 35.74,
      "imobilizacao": 0.01,
      "lucroMi": 35,
      "sinais": [],
      "chaves": [
        "paccar"
      ]
    },
    {
      "cod": "C0080264",
      "nome": "Societe Generale",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 8.1,
      "plBi": 1.8,
      "basileia": 30.09,
      "imobilizacao": 0.31,
      "lucroMi": 59,
      "sinais": [],
      "chaves": [
        "societe generale"
      ]
    },
    {
      "cod": "C0080460",
      "nome": "Omni",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 7.1,
      "plBi": 0.9,
      "basileia": 14.63,
      "imobilizacao": 4.76,
      "lucroMi": 3,
      "sinais": [],
      "chaves": [
        "omni"
      ]
    },
    {
      "cod": "C0080666",
      "nome": "Haitong",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 7,
      "plBi": 0.5,
      "basileia": 23.82,
      "imobilizacao": 3.25,
      "lucroMi": -20,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "haitong"
      ]
    },
    {
      "cod": "C0088534",
      "nome": "Banco Traton Brasil S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 6.7,
      "plBi": 1.5,
      "basileia": 23.4,
      "imobilizacao": 0.39,
      "lucroMi": 27,
      "sinais": [],
      "chaves": [
        "traton"
      ]
    },
    {
      "cod": "C0081397",
      "nome": "Bco Caterpillar S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 5.9,
      "plBi": 1.3,
      "basileia": 19.2,
      "imobilizacao": 1.19,
      "lucroMi": 22,
      "sinais": [],
      "chaves": [
        "caterpillar"
      ]
    },
    {
      "cod": "C0080855",
      "nome": "Rodobens",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 5.2,
      "plBi": 1.5,
      "basileia": 15.75,
      "imobilizacao": 16.82,
      "lucroMi": 235,
      "sinais": [],
      "chaves": [
        "rodobens"
      ]
    },
    {
      "cod": "C0080659",
      "nome": "Rendimento",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 4.9,
      "plBi": 0.6,
      "basileia": 13.28,
      "imobilizacao": 11.96,
      "lucroMi": 77,
      "sinais": [],
      "chaves": [
        "rendimento"
      ]
    },
    {
      "cod": "C0081438",
      "nome": "Bco Triangulo S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 4.4,
      "plBi": 0.5,
      "basileia": 14.5,
      "imobilizacao": 7.85,
      "lucroMi": 7,
      "sinais": [],
      "chaves": [
        "triangulo"
      ]
    },
    {
      "cod": "C0080721",
      "nome": "Yamaha Motor",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 4.3,
      "plBi": 0.6,
      "basileia": 17.17,
      "imobilizacao": 0.6,
      "lucroMi": 44,
      "sinais": [],
      "chaves": [
        "yamaha motor"
      ]
    },
    {
      "cod": "C0081706",
      "nome": "Bco Luso Brasileiro S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 4.2,
      "plBi": 0.3,
      "basileia": 18.22,
      "imobilizacao": 12.11,
      "lucroMi": 11,
      "sinais": [],
      "chaves": [
        "luso brasileiro"
      ]
    },
    {
      "cod": "C0081414",
      "nome": "Bco Cargill S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 4.2,
      "plBi": 1,
      "basileia": 201.06,
      "imobilizacao": 0,
      "lucroMi": 37,
      "sinais": [],
      "chaves": [
        "cargill"
      ]
    },
    {
      "cod": "C0081256",
      "nome": "Andbank",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 4.1,
      "plBi": 0.3,
      "basileia": 12.21,
      "imobilizacao": 1.07,
      "lucroMi": -13,
      "sinais": [
        "PREJUÍZO NO SEMESTRE",
        "CAPITAL FINO"
      ],
      "chaves": [
        "andbank"
      ]
    },
    {
      "cod": "C0084057",
      "nome": "Intesa Sanpaolo Brasil S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 4,
      "plBi": 1.2,
      "basileia": 39.02,
      "imobilizacao": 0.3,
      "lucroMi": 41,
      "sinais": [],
      "chaves": [
        "intesa sanpaolo"
      ]
    },
    {
      "cod": "C0081012",
      "nome": "Ouribank",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 4,
      "plBi": 0.5,
      "basileia": 17.56,
      "imobilizacao": 0.79,
      "lucroMi": 178,
      "sinais": [],
      "chaves": [
        "ouribank"
      ]
    },
    {
      "cod": "C0080800",
      "nome": "Randon",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 3.4,
      "plBi": 0.6,
      "basileia": 13.85,
      "imobilizacao": 0.84,
      "lucroMi": 59,
      "sinais": [],
      "chaves": [
        "randon"
      ]
    },
    {
      "cod": "C0081366",
      "nome": "BBVA Brasil BI S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 3.3,
      "plBi": 1.9,
      "basileia": 68.53,
      "imobilizacao": 1.35,
      "lucroMi": -7,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "bbva"
      ]
    },
    {
      "cod": "C0081603",
      "nome": "Bco KDB Brasil S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 3.1,
      "plBi": 0.6,
      "basileia": 40.07,
      "imobilizacao": 0.38,
      "lucroMi": 26,
      "sinais": [],
      "chaves": [
        "kdb"
      ]
    },
    {
      "cod": "C0084480",
      "nome": "BBC S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 3,
      "plBi": 0.3,
      "basileia": 11.31,
      "imobilizacao": 2.33,
      "lucroMi": -1,
      "sinais": [
        "PREJUÍZO NO SEMESTRE",
        "CAPITAL FINO"
      ],
      "chaves": [
        "bbc"
      ]
    },
    {
      "cod": "C0081579",
      "nome": "Bco ABN AMRO Clearing",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 2.9,
      "plBi": 0.6,
      "basileia": 65.16,
      "imobilizacao": 0.63,
      "lucroMi": 23,
      "sinais": [],
      "chaves": [
        "abn amro clearing"
      ]
    },
    {
      "cod": "C0080893",
      "nome": "Banco Bari De Investimento E Financi.",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 2.6,
      "plBi": 0.2,
      "basileia": 20.98,
      "imobilizacao": 1.7,
      "lucroMi": 30,
      "sinais": [],
      "chaves": [
        "bari"
      ]
    },
    {
      "cod": "C0080381",
      "nome": "Banco Paulista",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 2.2,
      "plBi": 0.1,
      "basileia": 12.29,
      "imobilizacao": 1.67,
      "lucroMi": -27,
      "sinais": [
        "PREJUÍZO NO SEMESTRE",
        "CAPITAL FINO"
      ],
      "chaves": [
        "banco paulista",
        "paulista"
      ]
    },
    {
      "cod": "C0083670",
      "nome": "Senffnet IP",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 2.1,
      "plBi": 0.4,
      "basileia": 14.91,
      "imobilizacao": 4.11,
      "lucroMi": 20,
      "sinais": [],
      "chaves": [
        "senffnet"
      ]
    },
    {
      "cod": "C0081517",
      "nome": "Banco Topázio S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 2,
      "plBi": 0.3,
      "basileia": 23.45,
      "imobilizacao": 4.89,
      "lucroMi": -4,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "topazio"
      ]
    },
    {
      "cod": "C0081627",
      "nome": "State Street Brasil",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 1.9,
      "plBi": 0.7,
      "basileia": 228.42,
      "imobilizacao": 0.22,
      "lucroMi": 7,
      "sinais": [],
      "chaves": [
        "state street"
      ]
    },
    {
      "cod": "C0080927",
      "nome": "Caixa Geral",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 1.8,
      "plBi": 0.3,
      "basileia": 21.52,
      "imobilizacao": 1.05,
      "lucroMi": -11,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "caixa geral"
      ]
    },
    {
      "cod": "C0084349",
      "nome": "Banco Ribeirão Preto",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 1.8,
      "plBi": 0.2,
      "basileia": 16.28,
      "imobilizacao": 5.86,
      "lucroMi": 18,
      "sinais": [],
      "chaves": [
        "ribeirao preto"
      ]
    },
    {
      "cod": "C0081830",
      "nome": "ICBC do Brasil BM S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 1.8,
      "plBi": 0.1,
      "basileia": 77.12,
      "imobilizacao": 0.18,
      "lucroMi": -14,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "icbc"
      ]
    },
    {
      "cod": "C0081500",
      "nome": "Banco Moneo S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 1.7,
      "plBi": 0.3,
      "basileia": 18.63,
      "imobilizacao": 0.09,
      "lucroMi": 24,
      "sinais": [],
      "chaves": [
        "moneo"
      ]
    },
    {
      "cod": "C0084576",
      "nome": "Banco Komatsu Do Brasil",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 1.5,
      "plBi": 0.5,
      "basileia": 32.62,
      "imobilizacao": 0.13,
      "lucroMi": 20,
      "sinais": [],
      "chaves": [
        "komatsu"
      ]
    },
    {
      "cod": "C0081232",
      "nome": "Bco KEB Do Brasil Sa",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 1.5,
      "plBi": 0.2,
      "basileia": 62.21,
      "imobilizacao": 0.51,
      "lucroMi": 3,
      "sinais": [],
      "chaves": [
        "keb"
      ]
    },
    {
      "cod": "C0081225",
      "nome": "Banco B3",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 1.5,
      "plBi": 0.2,
      "basileia": 139.87,
      "imobilizacao": 0.66,
      "lucroMi": 38,
      "sinais": [],
      "chaves": [
        "banco b3",
        "b3"
      ]
    },
    {
      "cod": "C0081689",
      "nome": "Banco IBM S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 1.2,
      "plBi": 0.5,
      "basileia": 58.46,
      "imobilizacao": 0.02,
      "lucroMi": 12,
      "sinais": [],
      "chaves": [
        "ibm"
      ]
    },
    {
      "cod": "C0081380",
      "nome": "Banco Semear",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 1.1,
      "plBi": 0.1,
      "basileia": 13.31,
      "imobilizacao": 2.66,
      "lucroMi": -2,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "semear"
      ]
    },
    {
      "cod": "C0080910",
      "nome": "BNY Mellon",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 1.1,
      "plBi": 0.4,
      "basileia": 36.83,
      "imobilizacao": 8.95,
      "lucroMi": -211,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "bny mellon"
      ]
    },
    {
      "cod": "C0085300",
      "nome": "Banco XCMG Brasil",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 0.9,
      "plBi": 0.3,
      "basileia": 29.01,
      "imobilizacao": 0.07,
      "lucroMi": 9,
      "sinais": [],
      "chaves": [
        "xcmg"
      ]
    },
    {
      "cod": "C0080783",
      "nome": "Banco Travelex",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 0.8,
      "plBi": 0.3,
      "basileia": 12.88,
      "imobilizacao": 7.9,
      "lucroMi": 4,
      "sinais": [
        "CAPITAL FINO"
      ],
      "chaves": [
        "travelex"
      ]
    },
    {
      "cod": "C0081696",
      "nome": "Bco Tricury S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0.8,
      "plBi": 0.2,
      "basileia": 45.95,
      "imobilizacao": 0.12,
      "lucroMi": 19,
      "sinais": [],
      "chaves": [
        "tricury"
      ]
    },
    {
      "cod": "C0080408",
      "nome": "VR",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0.8,
      "plBi": 0.1,
      "basileia": 51.16,
      "imobilizacao": 0.03,
      "lucroMi": 4,
      "sinais": [],
      "chaves": [
        "vr"
      ]
    },
    {
      "cod": "C0080350",
      "nome": "Fator",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0.7,
      "plBi": 0.2,
      "basileia": 18.94,
      "imobilizacao": 13.05,
      "lucroMi": 15,
      "sinais": [],
      "chaves": [
        "fator"
      ]
    },
    {
      "cod": "C0081823",
      "nome": "Bco Woori Bank Do Brasil S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 0.7,
      "plBi": 0.1,
      "basileia": 51.4,
      "imobilizacao": 0.66,
      "lucroMi": -8,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "woori bank"
      ]
    },
    {
      "cod": "C0084545",
      "nome": "Deutsche Sparkassen Leasing Do Brasil",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 0.7,
      "plBi": 0.1,
      "basileia": 15.21,
      "imobilizacao": 0.93,
      "lucroMi": -3,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "deutsche sparkassen leasing"
      ]
    },
    {
      "cod": "C0080862",
      "nome": "Ebury Banco De Câmbio",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 0.4,
      "plBi": 0.2,
      "basileia": 15.55,
      "imobilizacao": 14.77,
      "lucroMi": 13,
      "sinais": [],
      "chaves": [
        "ebury"
      ]
    },
    {
      "cod": "C0081294",
      "nome": "Braza Bank Bco Câmbio",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0.4,
      "plBi": 0.1,
      "basileia": 14.82,
      "imobilizacao": 19.76,
      "lucroMi": 5,
      "sinais": [],
      "chaves": [
        "braza bank"
      ]
    },
    {
      "cod": "C0084088",
      "nome": "Stonex DTVM",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 0.3,
      "plBi": 0.2,
      "basileia": 73.32,
      "imobilizacao": 0.57,
      "lucroMi": 20,
      "sinais": [],
      "chaves": [
        "stonex"
      ]
    },
    {
      "cod": "C0080886",
      "nome": "Western Union",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 0.3,
      "plBi": 0.2,
      "basileia": 39.69,
      "imobilizacao": 9.11,
      "lucroMi": 4,
      "sinais": [],
      "chaves": [
        "western union"
      ]
    },
    {
      "cod": "C0081263",
      "nome": "Bco La Provincia B Aires Bce",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 0.2,
      "plBi": 0.1,
      "basileia": 234.25,
      "imobilizacao": 0.26,
      "lucroMi": 3,
      "sinais": [],
      "chaves": [
        "la provincia b aires bce"
      ]
    },
    {
      "cod": "C0088510",
      "nome": "Banco Sany Brasil",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 0.1,
      "plBi": 0.1,
      "basileia": 190.38,
      "imobilizacao": 0.78,
      "lucroMi": 0,
      "sinais": [],
      "chaves": [
        "sany"
      ]
    },
    {
      "cod": "C0081270",
      "nome": "Bco La Nacion Argentina",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 0.1,
      "plBi": 0,
      "basileia": 43.8,
      "imobilizacao": 46.3,
      "lucroMi": -2,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "la nacion argentina"
      ]
    },
    {
      "cod": "C0081342",
      "nome": "Bco Induscred De Investim. S/A",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0.1,
      "plBi": 0.1,
      "basileia": 311.51,
      "imobilizacao": 0.09,
      "lucroMi": -1,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "induscred"
      ]
    },
    {
      "cod": "C0081775",
      "nome": "Banco RNX S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0.1,
      "plBi": 0,
      "basileia": 25.11,
      "imobilizacao": 0.43,
      "lucroMi": 0,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "rnx"
      ]
    },
    {
      "cod": "C0081469",
      "nome": "Bco Cedula S.A.",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0.1,
      "plBi": 0.1,
      "basileia": 133.28,
      "imobilizacao": 0.25,
      "lucroMi": 0,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "cedula"
      ]
    },
    {
      "cod": "C0080790",
      "nome": "Finaxis",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0.1,
      "plBi": 0,
      "basileia": 25.46,
      "imobilizacao": 14.85,
      "lucroMi": -3,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "finaxis"
      ]
    },
    {
      "cod": "C0081885",
      "nome": "Intex Bank Bco Câmbio",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0.1,
      "plBi": 0,
      "basileia": 18.39,
      "imobilizacao": 9.53,
      "lucroMi": 1,
      "sinais": [],
      "chaves": [
        "intex bank"
      ]
    },
    {
      "cod": "C0082028",
      "nome": "Moneycorp",
      "tier": 2,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 0,
      "plBi": 0,
      "basileia": 23.95,
      "imobilizacao": 3.83,
      "lucroMi": 1,
      "sinais": [],
      "chaves": [
        "moneycorp"
      ]
    },
    {
      "cod": "C0081359",
      "nome": "Banco Porto Real De Invest.S.A",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0,
      "plBi": 0,
      "basileia": 210.36,
      "imobilizacao": 0.05,
      "lucroMi": 1,
      "sinais": [],
      "chaves": [
        "porto real"
      ]
    },
    {
      "cod": "C0081641",
      "nome": "Social Bank Banco Multiplo",
      "tier": 2,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0,
      "plBi": 0,
      "basileia": 273.63,
      "imobilizacao": 0,
      "lucroMi": -1,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "social bank"
      ]
    },
    {
      "cod": "C0081421",
      "nome": "Bco De Lage Landen Brasil S.A.",
      "tier": 3,
      "sr": "S3",
      "controle": "Estrang.",
      "ativoBi": 12.7,
      "plBi": 1.5,
      "basileia": 9.08,
      "imobilizacao": 7.22,
      "lucroMi": -82,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "lage landen"
      ]
    },
    {
      "cod": "C0081799",
      "nome": "Banco Digimais",
      "tier": 3,
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 9.9,
      "plBi": 0.3,
      "basileia": -4.62,
      "imobilizacao": 1295.64,
      "lucroMi": -581,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "digimais"
      ]
    },
    {
      "cod": "C0080941",
      "nome": "Genial",
      "tier": 3,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 5.5,
      "plBi": 0.1,
      "basileia": 7.82,
      "imobilizacao": 36.31,
      "lucroMi": -73,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "genial"
      ]
    },
    {
      "cod": "C0083539",
      "nome": "Banco Afinz BM",
      "tier": 3,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 3.3,
      "plBi": 0.1,
      "basileia": 8.68,
      "imobilizacao": 1.49,
      "lucroMi": -93,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "afinz"
      ]
    },
    {
      "cod": "C0081201",
      "nome": "Bco Arbi S.A.",
      "tier": 3,
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 1.5,
      "plBi": 0.1,
      "basileia": 8.94,
      "imobilizacao": 19.29,
      "lucroMi": -7,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "arbi"
      ]
    },
    {
      "cod": "C0080903",
      "nome": "Original",
      "tier": "sem dados",
      "sr": "S3",
      "controle": "Priv. Nac.",
      "ativoBi": 39.4,
      "plBi": 2.3,
      "basileia": 0,
      "imobilizacao": 0,
      "lucroMi": 156,
      "sinais": [],
      "chaves": [
        "original"
      ]
    },
    {
      "cod": "C0081768",
      "nome": "Novo Bco Continental S.A. - BM",
      "tier": "sem dados",
      "sr": "S4",
      "controle": "Estrang.",
      "ativoBi": 4.9,
      "plBi": 0.3,
      "basileia": 0,
      "imobilizacao": 0,
      "lucroMi": -15,
      "sinais": [
        "PREJUÍZO NO SEMESTRE"
      ],
      "chaves": [
        "novo continental"
      ]
    },
    {
      "cod": "C0080288",
      "nome": "BRB",
      "tier": "sem dados",
      "sr": "S3",
      "controle": "Público",
      "ativoBi": 0,
      "plBi": 0,
      "basileia": 0,
      "imobilizacao": 0,
      "lucroMi": 0,
      "sinais": [],
      "chaves": [
        "brb"
      ]
    },
    {
      "cod": "C0081672",
      "nome": "Bco Guanabara S.A.",
      "tier": "sem dados",
      "sr": "S4",
      "controle": "Priv. Nac.",
      "ativoBi": 0,
      "plBi": 0,
      "basileia": 0,
      "imobilizacao": 0,
      "lucroMi": 0,
      "sinais": [],
      "chaves": [
        "guanabara"
      ]
    }
  ]
}
```
