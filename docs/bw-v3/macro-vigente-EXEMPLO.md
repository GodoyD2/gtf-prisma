---
card_id: macro-vigente
versao: 2026-12
data_corte: 2026-11-27
vigencia_ate: 2027-01-31
cadencia: mensal
consumido_por: [Agente 4, Agente 6, Agente 7]
prevalece_sobre: consenso de mercado sobre ciclo de juros e posicionamento tático
cede_para: nada (é a própria Carta Macro do mês, nível N2)
derivado_de: "Carta Macro Dezembro 2026" (técnica, Comitê de DD/MM/2026)
politica_saa: 2026-12
classes: 11
status: VIGENTE
---

> **EXEMPLO DE FORMATO (Passo 3).** Números calculados pelo motor com os scores de novembro/2026 e
> Fundos Imobiliários = 50; a grade condicionada é fictícia. Não usar em cliente.

```json
{
  "versao": "2026-12",
  "politica_saa": "2026-12",
  "scores": {"RF Pós-fixada": 100, "RF Inflação": 60, "RF Pré": 30, "RF Exterior": 80, "Multimercados": 0,
    "RV Conservadora": 50, "RV Agressiva": 25, "Fundos Imobiliários": 50, "RV Exterior": 60, "Alternativos": 20, "Previdência": 0},
  "grades": [
    {"nome": "exemplo", "evento": "evento fictício para ilustrar o formato", "data": "2027-01-15", "status": "pendente",
      "scores": {"RF Pré": 50, "RV Agressiva": 45}}
  ]
}
```

# Cartão: Posicionamento Macro Vigente

> Gerado pelo Prisma a partir da edição de dezembro de 2026: scores do Comitê, pesos do motor de alocação BW
> (Híbrido, liquidez zero, política 2026-12) e painel macro. Não editar à mão; refazer pela carta.

**Tese do mês:** <tese aprovada>

## 1. REGRAS DURAS

| Classe | Score | Era | Posição | Ação do agente |
|---|---|---|---|---|
| RF Pós-fixada | 100 | 100 | Strong OW | Posicionar o alvo na faixa ALTA da banda do perfil |
| ... | | | | |
| Fundos Imobiliários | 50 | nova | Neutro | Alvo na meta neutra da banda; no Conservador, só Papel High Grade |
| ... | | | | |

| # | Regra | Parâmetro | Ação quando violada |
|---|---|---|---|
| R1 | RF Pré-fixada: posição alongada ativa só por diversificação | teto = máximo da banda do perfil: Conservador 15%, Moderado 12%, Arrojado 8,5%, Agressivo 7,5% | RF Pré acima do teto do perfil → T-ALO-04 (Alto) |
| R2 | Multimercados: alvo 0% em todos os perfis | teto 10% | MM > 10% → T-ALO-05; nunca propor entrada |
| R3 | Exposição internacional é redutora de risco (AV-01) | RV Exterior = 0% em Moderado ou acima | → T-ALO-03; corrigir com veículo UCITS Acc |
| R4 | Destino do rebalanceamento de RF: carrego em CDI e IPCA+ de qualidade | diretrizes da §2d | Ver `offshore.md` e `emissores-bancarios.md` para o veículo |
| R5 | Classe com banda 0 · 0 · 0 no perfil (hoje: RV Conservadora, RV Agressiva, RV Exterior e Alternativos no Conservador) | peso-alvo 0% | Posição existente → T-ALO-09 e plano de transição; nunca "vender tudo já" |
| R6 | Fundos Imobiliários no Conservador | só Papel High Grade, até 5% | FII de outra sub-classe → T-ALO-10 |

## 2. ALVO POR PERFIL (peso do motor, % do PL)

| Classe | Conservador | Moderado | Arrojado | Agressivo |
|---|---:|---:|---:|---:|
| RF Pós-fixada | 62,23 | 28,78 | 16,84 | 7,50 |
| RF Inflação | 14,02 | 14,97 | 16,93 | 5,50 |
| RF Pré | 9,47 | 8,83 | 5,33 | 4,00 |
| RF Exterior | 12,09 | 10,75 | 7,20 | 6,50 |
| Multimercados | 0,00 | 0,00 | 0,00 | 0,00 |
| RV Conservadora | 0,00 | 9,60 | 13,10 | 12,00 |
| RV Agressiva | 0,00 | 6,24 | 11,69 | 20,50 |
| Fundos Imobiliários | 2,19 | 7,20 | 7,02 | 6,00 |
| RV Exterior | 0,00 | 9,98 | 16,93 | 31,00 |
| Alternativos | 0,00 | 3,65 | 4,96 | 7,00 |
| Previdência | 0,00 | 0,00 | 0,00 | 0,00 |
| **RV Brasil (Cons. + Agr.)** | 0,00 | 15,84 | 24,79 | 32,50 |
| **Renda variável total (RV Brasil + FII + RV Exterior)** | 2,19 | 33,02 | 48,74 | 69,50 |
| **Exterior (RF + RV)** | 12,09 | 20,73 | 24,13 | 37,50 |

Para o cliente, o alvo **não** é esta tabela: é o motor rodado com a liquidez de 12 meses, a discricionariedade, as
restrições e as posições mantidas dele (Passo 2). Esta tabela é o caso Híbrido com liquidez zero, que a carta publica.

## 2b. GRADES CONDICIONADAS

**Grade "exemplo"** · evento: evento fictício para ilustrar o formato · data: 15/01/2027 · **status: pendente**

| Classe | Score | Conservador | Moderado | Arrojado | Agressivo |
|---|---:|---:|---:|---:|---:|
| RF Pré | 50 | 10,41 | 9,45 | 5,99 | 4,89 |
| RV Agressiva | 45 | 0,00 | 6,90 | 12,26 | 21,23 |
| RF Pós-fixada | 100 | 61,57 | 28,36 | 16,60 | 7,35 |

Enquanto `pendente`: executar a parte da proposta que não depende da grade; classes que a grade muda entram por último.
Depois da data: o status passa a `materializada` (a proposta roda com estes scores) ou `descartada`.

## 2c. O QUE ENTRA EM CADA CLASSE

| Classe | Definição |
|---|---|
| RF Pós-fixada | Indexado a CDI ou Selic: LFT, CDB, LCI, LCA e LF pós, debênture e CRI/CRA em CDI, fundos DI e de crédito pós. Carrega a caixa de liquidez do cliente. |
| ... | (as 11 linhas de `DEFINICOES_CLASSES`) |

## 2d. DIRETRIZES DE IMPLEMENTAÇÃO (texto da carta, sem edição)

| Classe | Diretriz |
|---|---|
| RF Inflação | <bloco "diretriz" da carta> |
| Fundos Imobiliários | <bloco "diretriz" da carta: preferência entre Papel High Grade, Tijolo, Papel High Yield, Híbrido, FoF e Fiagro; limite de High Yield> |
| ... | |

## 3. LEITURAS DE MERCADO (data de corte: 27/11/2026)

(igual à versão atual, mais a linha do IFIX)

## 4. GATILHOS QUE ESTE CARD ALIMENTA

| ID | Parâmetro fornecido |
|---|---|
| T-ALO-01 / T-ALO-02 | bandas da `politica_saa` e direção do alvo pelo score |
| T-ALO-03 | exterior como redutor de risco (R3) |
| T-ALO-04 | teto de RF Pré por perfil (R1) |
| T-ALO-05 | alvo 0% em Multimercados (R2) |
| T-ALO-09 | classes fora da SAA do perfil (R5) |
| T-ALO-10 | sub-classe de FII no Conservador (R6) |

## 5. ANTI-VIESES DESTE TEMA

| # | Viés genérico | Posição BW | Consequência operacional |
|---|---|---|---|
| AV-05 | "A Selic vai cair, travar pré longo é a jogada." | O ciclo é capturado por IPCA+ de qualidade e carrego CDI, não por duration pré. | RF Pré acima do teto do perfil dispara T-ALO-04 mesmo que a tese de queda esteja correta. |
| AV-11 | "Todo cliente precisa de multimercado para descorrelacionar." | Alvo 0% em todos os perfis; teto 10%. | Nunca propor entrada em MM. |
| AV-01 | "Exterior é agressivo; conservador fica fora." | Exterior é redutor de risco. No Conservador, entra por RF Exterior. | O perfil decide a composição do offshore, não se ele existe. |
| AV-13 | "Conservador precisa de um pouco de bolsa." | Revisão 1 (04/11/2026): Conservador sem RV e sem Alternativos. | Posição existente vai para a transição (R5), não para o alvo. |
| novo | "FII é renda variável" ou "FII de papel é renda fixa." | Classe própria; o risco é lido pela sub-classe. | Classificar pela sub-classe; no Conservador, só Papel High Grade. |
| novo | "Mudou o peso, mudou a visão." | Pela normalização, classe com score parado também muda de peso. | Ler a visão pelo score (§1), não pela variação do peso. |

## 6. NARRATIVA PRONTA (Agente 7)

- "<tese>"
- "<manchetes de posicionamento, alocação e classes>"

## 7. LIMITES

- **Bandas:** `saa.json`, versão `2026-12`. O alvo do cliente sai do motor com os dados dele.
- **Não cobre:** seleção de ativo (cartões de universo), emissor bancário, veículo offshore, curto prazo intramês.
- **Vencimento:** depois de 31/01/2027, a proposta continua usando este pack com alerta ao consultor; a regra de Carta Macro do mês para gerar a apresentação continua valendo.
- **Fora do mandato:** necessidade que a §1 não cobre → `FORA DO MANDATO BW, encaminhar à mesa`.
