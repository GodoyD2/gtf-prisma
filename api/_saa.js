// Bandas SAA da Brazil Wealth: o `saa.json` do pacote BW-motores-v3 (Felipe Corleta, 12/11/2026), em módulo
// sem import de JSON. Cópia exata do arquivo; tests/motor.test.mjs confere contra tests/fixtures/saa.json.
// Versão nova = chave nova; versão publicada nunca é editada (REGRAS-DA-CASA §4). Fonte e regras:
// docs/bw-v3/REGRAS-DA-CASA.md.
//
// Mora em api/ com `_` de propósito: arquivo de app/ é estático PÚBLICO na Vercel, e as bandas eram
// privadas (estavam em api/_bw-motor.js) numa área fechada. A tela recebe as bandas pela API, com login
// (`/api/bw?acao=regras`, a alocação gravada na carta); o motor (app/js/motor.js) é só código e recebe a
// SAA como argumento.
export const SAA = {
  "_doc": "Bandas SAA da Brazil Wealth. [minimo, alvo, maximo] em % do patrimonio. Ordem das classes e dos perfis e fixa. Versao nova = chave nova; versao publicada nunca e editada.",
  "perfis": [
    "Conservador",
    "Moderado",
    "Arrojado",
    "Agressivo"
  ],
  "vigente": "2026-12",
  "versoes": {
    "2026-12": {
      "nome": "Revisao 2 do Comite (06/11/2026), revisada pelo estrategista Marco Harbich",
      "vale_para": "Cartas de dezembro/2026 em diante",
      "classes": [
        "RF Pós-fixada",
        "RF Inflação",
        "RF Pré",
        "RF Exterior",
        "Multimercados",
        "RV Conservadora",
        "RV Agressiva",
        "Fundos Imobiliários",
        "RV Exterior",
        "Alternativos",
        "Previdência"
      ],
      "bandas": {
        "RF Pós-fixada": [
          [
            51,
            61,
            71
          ],
          [
            20,
            25,
            30
          ],
          [
            12,
            15,
            18
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "RF Inflação": [
          [
            10,
            15,
            20
          ],
          [
            12,
            15,
            18
          ],
          [
            14.5,
            17.5,
            20.5
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "RF Pré": [
          [
            9,
            12,
            15
          ],
          [
            8,
            10,
            12
          ],
          [
            4.5,
            6.5,
            8.5
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "RF Exterior": [
          [
            9,
            12,
            15
          ],
          [
            8,
            10,
            12
          ],
          [
            4.5,
            6.5,
            8.5
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "Multimercados": [
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ]
        ],
        "RV Conservadora": [
          [
            0,
            0,
            0
          ],
          [
            8,
            10,
            12
          ],
          [
            12,
            14,
            16
          ],
          [
            9,
            12,
            15
          ]
        ],
        "RV Agressiva": [
          [
            0,
            0,
            0
          ],
          [
            5.5,
            7.5,
            9.5
          ],
          [
            11.5,
            13.5,
            15.5
          ],
          [
            19,
            22,
            25
          ]
        ],
        "Fundos Imobiliários": [
          [
            0,
            0,
            5
          ],
          [
            5,
            7.5,
            10
          ],
          [
            5,
            7.5,
            10
          ],
          [
            3,
            6,
            9
          ]
        ],
        "RV Exterior": [
          [
            0,
            0,
            0
          ],
          [
            8,
            10,
            12
          ],
          [
            14.5,
            17.5,
            20.5
          ],
          [
            25,
            30,
            35
          ]
        ],
        "Alternativos": [
          [
            0,
            0,
            0
          ],
          [
            3,
            5,
            7
          ],
          [
            4.5,
            6.5,
            8.5
          ],
          [
            5,
            10,
            15
          ]
        ],
        "Previdência": [
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ]
        ]
      },
      "notas": [
        "Alvos do Arrojado somam 104,5%. Decisao de 12/11/2026: mantem a tabela e o motor normaliza.",
        "Fundos Imobiliarios no Conservador e banda tatica (como Multimercados), so para FII de papel high grade. Sem visao da carta, score 0."
      ]
    },
    "2026-11-04": {
      "nome": "Revisao 1 do Comite (04/11/2026): Conservador sem RV e sem Alternativos",
      "vale_para": "Carta de novembro/2026 (republicada com esta versao)",
      "classes": [
        "RF Pós-fixada",
        "RF Inflação",
        "RF Pré",
        "RF Exterior",
        "Multimercados",
        "RV Conservadora",
        "RV Agressiva",
        "RV Exterior",
        "Alternativos",
        "Previdência"
      ],
      "bandas": {
        "RF Pós-fixada": [
          [
            51,
            61,
            71
          ],
          [
            20,
            25,
            30
          ],
          [
            12,
            15,
            18
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "RF Inflação": [
          [
            10,
            15,
            20
          ],
          [
            12,
            15,
            18
          ],
          [
            14.5,
            17.5,
            20.5
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "RF Pré": [
          [
            9,
            12,
            15
          ],
          [
            8,
            10,
            12
          ],
          [
            4.5,
            6.5,
            8.5
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "RF Exterior": [
          [
            9,
            12,
            15
          ],
          [
            8,
            10,
            12
          ],
          [
            4.5,
            6.5,
            8.5
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "Multimercados": [
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ]
        ],
        "RV Conservadora": [
          [
            0,
            0,
            0
          ],
          [
            9.5,
            12.5,
            15.5
          ],
          [
            14.5,
            17.5,
            20.5
          ],
          [
            10,
            15,
            20
          ]
        ],
        "RV Agressiva": [
          [
            0,
            0,
            0
          ],
          [
            9.5,
            12.5,
            15.5
          ],
          [
            14.5,
            17.5,
            20.5
          ],
          [
            20,
            25,
            30
          ]
        ],
        "RV Exterior": [
          [
            0,
            0,
            0
          ],
          [
            8,
            10,
            12
          ],
          [
            14.5,
            17.5,
            20.5
          ],
          [
            25,
            30,
            35
          ]
        ],
        "Alternativos": [
          [
            0,
            0,
            0
          ],
          [
            3,
            5,
            7
          ],
          [
            4.5,
            6.5,
            8.5
          ],
          [
            5,
            10,
            15
          ]
        ],
        "Previdência": [
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ]
        ]
      }
    },
    "2026": {
      "nome": "Politica original de 2026 (ate 03/11/2026)",
      "vale_para": "Cartas ate outubro/2026 e a primeira impressao de novembro/2026",
      "classes": [
        "RF Pós-fixada",
        "RF Inflação",
        "RF Pré",
        "RF Exterior",
        "Multimercados",
        "RV Conservadora",
        "RV Agressiva",
        "RV Exterior",
        "Alternativos",
        "Previdência"
      ],
      "bandas": {
        "RF Pós-fixada": [
          [
            35.5,
            40.5,
            45.5
          ],
          [
            20,
            25,
            30
          ],
          [
            12,
            15,
            18
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "RF Inflação": [
          [
            15,
            18,
            21
          ],
          [
            12,
            15,
            18
          ],
          [
            14.5,
            17.5,
            20.5
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "RF Pré": [
          [
            9,
            12,
            15
          ],
          [
            8,
            10,
            12
          ],
          [
            4.5,
            6.5,
            8.5
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "RF Exterior": [
          [
            9,
            12,
            15
          ],
          [
            8,
            10,
            12
          ],
          [
            4.5,
            6.5,
            8.5
          ],
          [
            2.5,
            5,
            7.5
          ]
        ],
        "Multimercados": [
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ]
        ],
        "RV Conservadora": [
          [
            3,
            5,
            7
          ],
          [
            9.5,
            12.5,
            15.5
          ],
          [
            14.5,
            17.5,
            20.5
          ],
          [
            10,
            15,
            20
          ]
        ],
        "RV Agressiva": [
          [
            3,
            5,
            7
          ],
          [
            9.5,
            12.5,
            15.5
          ],
          [
            14.5,
            17.5,
            20.5
          ],
          [
            20,
            25,
            30
          ]
        ],
        "RV Exterior": [
          [
            3,
            5,
            7
          ],
          [
            8,
            10,
            12
          ],
          [
            14.5,
            17.5,
            20.5
          ],
          [
            25,
            30,
            35
          ]
        ],
        "Alternativos": [
          [
            0.5,
            2.5,
            4.5
          ],
          [
            3,
            5,
            7
          ],
          [
            4.5,
            6.5,
            8.5
          ],
          [
            5,
            10,
            15
          ]
        ],
        "Previdência": [
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ],
          [
            0,
            0,
            10
          ]
        ]
      }
    }
  }
};

// Ordem canônica das 11 classes (REGRAS-DA-CASA §2) e das 10 das cartas até novembro/2026.
export const CLASSES = SAA.versoes['2026-12'].classes;
export const CLASSES_10 = CLASSES.filter((c) => c !== 'Fundos Imobiliários');
export const PERFIS = SAA.perfis;

/** Versão da SAA de uma carta: a gravada (`alocacao.politica`); sem ela, a 2026 (cartas de antes de existir a chave). */
export const POLITICA_SEM_REGISTRO = '2026';
export function politicaDaCarta(carta) {
  const p = carta?.alocacao?.politica;
  return typeof p === 'object' && p ? p.id : p || POLITICA_SEM_REGISTRO;
}
/** Versão de uma edição NOVA, pelo mês da carta: dezembro/2026 em diante, a Revisão 2; novembro, a Revisão 1 (republicada). */
export function politicaDoMes(mes) {
  if (String(mes) >= '2026-12') return SAA.vigente;
  if (String(mes) === '2026-11') return '2026-11-04';
  return '2026';
}
/** Classes de uma versão, na ordem dela (nunca pelas chaves de `bandas`: o jsonb do Supabase troca a ordem). */
export function classesDaPolitica(id) {
  const v = SAA.versoes[id];
  if (!v) throw new Error(`Versão SAA desconhecida: ${id}.`);
  return v.classes;
}
