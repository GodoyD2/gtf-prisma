---
card_id: emissoras-credito
versao: 0.1-anbima-2026-11-19
data_corte: 2026-11-19
cadencia: mensal (proposta)
autor: The Link Research
responsavel: a definir pela The Link Research
status: rascunho
fonte: ANBIMA (debêntures, taxa indicativa; títulos públicos), de 2026-10-26 a 2026-11-19; CVM pelo universo do Prisma (balanço do grupo)
---
# Cartão: emissoras-credito (rascunho, só fatos)

> 388 emissoras e 1258 séries de debêntures marcadas pela ANBIMA em 19/11/2026; 147 ligadas a um grupo listado. Sem nível de risco: os cortes são do Research.

- IPCA+: taxa indicativa da ANBIMA menos a da NTN-B de referência que a própria ANBIMA indica para o papel, no mesmo dia. DI+: a taxa indicativa, que já é o prêmio sobre o DI. Mediana das séries da emissora.
- Mediana da mudança do prêmio das MESMAS séries entre o primeiro e o último dia do arquivo, em pontos percentuais.
- Dívida líquida sobre EBITDA de 12 meses do grupo listado, pela CVM (universo do Prisma). Subsidiária ("grupo") leva o balanço do grupo, não o dela. Financeira não tem essa conta.
- Tabela conferida à mão (api/_rf-grupos.js), sem casamento por semelhança de nome; emissora fora dela fica sem grupo.
- Este rascunho NÃO classifica: os cortes (o que é Tier 1, 2 ou 3) são decisão do Research.

## As 60 emissoras com mais séries

| Emissora | Grupo na bolsa | Séries | Prêmio IPCA+ (pp) | Desde 26/10/2026 | Prêmio DI+ (pp) | Desde 26/10/2026 | Dív. líq./EBITDA |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ISA ENERGIA BRASIL S.A. | ISAE4 | 23 | 0,57 | +15 bps | 0,55 | -2 bps | 3,2 |
| ENERGISA MATO GROSSO - DISTRIBUIDORA DE ENERGIA S.A. | ENGI11 (grupo) | 21 | 0,77 | +7 bps | 0,65 | -3 bps | 3,6 |
| ENERGISA S/A | ENGI11 | 21 | 0,65 | +9 bps | 0,60 | +0 bps | 3,6 |
| CIA. DE SANEAMENTO BÁSICO DO ESTADO DE SP - SABESP | SBSP3 | 19 | 0,46 | +31 bps | 0,69 | -1 bps | 2,3 |
| REDE DOR SÃO LUIZ S/A | RDOR3 | 18 | – | – | 1,02 | -3 bps | 0,5 |
| ENEVA S.A. | ENEV3 | 17 | 0,89 | +19 bps | 0,75 | -2 bps | 3,0 |
| LOCALIZA RENT A CAR | RENT3 | 17 | 1,82 | +36 bps | 1,31 | -1 bps | 2,2 |
| CENTRAIS ELETRICAS BRASILEIRAS S/A ELETROBRAS | AXIA3 | 16 | 0,49 | +18 bps | 0,72 | -4 bps | 2,2 |
| ENGIE BRASIL ENERGIA S.A. | EGIE3 | 16 | 0,34 | +10 bps | 0,68 | +4 bps | 3,1 |
| CEMIG DISTRIBUIÇÃO S/A | CMIG4 (grupo) | 14 | 0,80 | +30 bps | 0,58 | -2 bps | 2,0 |
| EQUATORIAL GOIAS DISTRIBUIDORA DE ENERGIA S.A. | EQTL3 (grupo) | 13 | 0,88 | +26 bps | 0,77 | +1 bps | 4,6 |
| TRANSMISSORA ALIANÇA DE ENERGIA ELÉTRICA S.A. | TAEE11 | 13 | 0,01 | -3 bps | 0,37 | -4 bps | 4,3 |
| CIA DE SANEAMENTO DE M.GERAIS COPASA MG | CSMG3 | 12 | 0,95 | +11 bps | 0,72 | -3 bps | 2,7 |
| COSAN S.A. | CSAN3 | 12 | 2,49 | +43 bps | 2,63 | +73 bps | 7,0 |
| NOVA TRANSPORTE DO SUDESTE S.A. - NTS | – | 12 | 0,46 | +30 bps | 2,82 | +155 bps | – |
| VLI MULTIMODAL S/A | – | 12 | 0,62 | -4 bps | – | – | – |
| COPEL DISTRIBUICAO S/A | CPLE3 (grupo) | 11 | 0,31 | -6 bps | 0,55 | +0 bps | 2,6 |
| LOCALIZA FLEET S.A. | RENT3 (grupo) | 11 | – | – | 1,21 | -4 bps | 2,2 |
| RUMO MALHA PAULISTA S/A | RAIL3 (grupo) | 11 | 1,45 | +5 bps | – | – | – |
| COMPANHIA ESTADUAL DE DISTRIBUICAO DE ENERGIA ELETRICA - CEEE D | EQTL3 (grupo) | 10 | 0,80 | +14 bps | 0,83 | -1 bps | 4,6 |
| COMPANHIA PIRATININGA DE FORÇA E LUZ | CPFE3 (grupo) | 10 | 0,28 | -18 bps | 0,49 | +1 bps | 2,0 |
| COPEL GERAÇÃO E TRANSMISSÃO S/A | CPLE3 (grupo) | 10 | 0,56 | +11 bps | 0,57 | -2 bps | 2,6 |
| RUMO S/A | RAIL3 | 10 | 1,30 | +18 bps | – | – | – |
| SMARTFIT ESCOLA DE GINASTICA E DANCA S/A | SMFT3 | 10 | – | – | 0,78 | -1 bps | 1,2 |
| VAMOS LOCACAO DE CAMINHOES, MAQUINAS E EQUIPAMENTOS S.A. | VAMO3 | 10 | 6,65 | +40 bps | 4,39 | +107 bps | 3,0 |
| AEGEA SANEAMENTO E PARTICIPAÇÕES S/A | AEGP | 9 | – | – | 4,17 | +133 bps | 4,4 |
| CIA DE ELETRICIDADE DO ESTADO DA BAHIA - COELBA | NEOE3 (grupo) | 9 | 0,39 | -4 bps | 0,66 | +0 bps | 3,4 |
| COMPANHIA DE GAS DE SÃO PAULO - COMGAS | PASS3 (grupo) | 9 | 0,32 | -11 bps | 0,67 | 0 bps | 2,5 |
| ELEKTRO REDES S.A. | NEOE3 (grupo) | 9 | 0,56 | +7 bps | 0,61 | 0 bps | 3,4 |
| ENERGISA MATO GROSSO DO SUL - DISTRIBUIDORA DE ENERGIA S.A. | ENGI11 (grupo) | 9 | 0,95 | +27 bps | 0,61 | -8 bps | 3,6 |
| ENERGISA PARAIBA - DISTR.DE ENERGIA S/A | ENGI11 (grupo) | 9 | 0,91 | -4 bps | 0,69 | -8 bps | 3,6 |
| MRS LOGÍSTICA S/A | – | 9 | 0,54 | +18 bps | – | – | – |
| RGE SUL DISTRIBUIDORA DE ENERGIA S/A | CPFE3 (grupo) | 9 | 0,33 | -12 bps | 0,49 | +3 bps | 2,0 |
| TRANS. ALIANÇA DE ENERGIA ELÉTRICA S/A | TAEE11 | 9 | -0,10 | -4 bps | 0,41 | -1 bps | 4,3 |
| COMPANHIA PAULISTA DE FORÇA E LUZ | CPFE3 (grupo) | 8 | 0,43 | -7 bps | 0,49 | -1 bps | 2,0 |
| CPFL TRANSMISSAO S.A | CPFE3 (grupo) | 8 | 0,34 | -8 bps | 0,52 | +0 bps | 2,0 |
| MOVIDA PARTICIPACOES S/A | MOVI3 | 8 | 6,05 | +30 bps | 2,25 | +17 bps | 3,1 |
| OMEGA GERAÇÃO S/A | SRNA3 (grupo) | 8 | 0,96 | +3 bps | 1,77 | +14 bps | 4,9 |
| PRIO FORTE S.A | PRIO3 (grupo) | 8 | 0,90 | +3 bps | 1,19 | -2 bps | 1,1 |
| SENDAS DISTRIBUIDORA S/A | ASAI3 | 8 | – | – | 2,37 | +40 bps | 1,7 |
| VALE S/A | VALE3 | 8 | -0,17 | +17 bps | – | – | 1,6 |
| CEMIG GERAÇÃO E TRANSMISSÃO S/A | CMIG4 (grupo) | 7 | 0,90 | +31 bps | 0,56 | -2 bps | 2,0 |
| CENTRAIS ELETRICAS DO NORTE DO BRASIL S/A - ELETRONORTE | AXIA3 (grupo) | 7 | 0,28 | +16 bps | 0,67 | +0 bps | 2,2 |
| COMPANHIA DE SANEAMENTO DO PARANA - SANEPAR | SAPR11 | 7 | 0,03 | +19 bps | 0,73 | 0 bps | 0,8 |
| COMPANHIA ENERGÉTICA DE PERNAMBUCO - CELPE | NEOE3 (grupo) | 7 | 0,48 | -1 bps | – | – | 3,4 |
| COMPANHIA ENERGÉTICA DO R. G. N. - COSERN | NEOE3 (grupo) | 7 | 0,40 | -5 bps | 0,72 | -2 bps | 3,4 |
| COMPANHIA SIDERÚRGICA NACIONAL | CSNA3 | 7 | – | – | 18,17 | +46 bps | 7,6 |
| ECORODOVIAS CONCESSÕES E SERVIÇOS S/A | ECOR3 (grupo) | 7 | 1,84 | +58 bps | 1,45 | +11 bps | 4,5 |
| LM TRANSPORTES INTERESTADUAIS SERVIÇOS E COMÉRCIOS S.A. | – | 7 | – | – | 1,76 | +8 bps | – |
| SUZANO S.A. | SUZB3 | 7 | -0,03 | -9 bps | 0,55 | -3 bps | 3,4 |
| UNIPAR CARBOCLORO S/A | UNIP6 | 7 | – | – | 1,89 | +36 bps | 2,9 |
| VERO S.A. | – | 7 | – | – | – | – | – |
| ALGAR TELECOM S/A | – | 6 | 1,46 | +35 bps | 1,01 | -19 bps | – |
| ARTERIS S/A | – | 6 | 4,00 | +71 bps | 3,42 | +74 bps | – |
| BRK AMBIENTAL PARTICIPACOES S/A | – | 6 | 2,78 | +5 bps | 2,58 | -6 bps | – |
| CELESC DISTRIBUIÇÃO S/A | CLSC4 (grupo) | 6 | 0,07 | +12 bps | 0,79 | 0 bps | 2,6 |
| CENTRAIS ELETRICAS DE RONDONIA S/A CERON | ENGI11 (grupo) | 6 | 1,02 | -4 bps | 0,82 | -3 bps | 3,6 |
| COMPANHIA RIOGRANDENSE DE SANEAMENTO - CORSAN | AEGP (grupo) | 6 | 2,09 | +24 bps | 2,35 | -1 bps | 4,4 |
| DIAGNÓSTICOS DA AMÉRICA S/A | DASA3 | 6 | – | – | 2,72 | +13 bps | 3,3 |
| EDP ESPIRITO SANTO DISTRIBUICAO DE ENERGIA SA | – | 6 | 0,26 | -5 bps | 0,52 | -6 bps | – |

A lista inteira está em `guia.json`, na mesma pasta.
