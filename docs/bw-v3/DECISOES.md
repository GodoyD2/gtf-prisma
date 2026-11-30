# Decisões e pendências · 12/11/2026, atualizado em 17/11/2026

Decisões tomadas com Felipe Corleta (Diretor Executivo) na revisão de 12/11/2026. Cada uma diz onde
está implementada. Mudar uma decisão é mudar o documento indicado e o teste correspondente.

## Decisões

| # | Decisão | Onde |
|---|---|---|
| D1 | SAA oficial: Revisão 2 do Comitê (06/11/2026), revisada pelo estrategista Marco Harbich, vigente a partir da carta de dezembro/2026. Novembro usa a Revisão 1 (04/11) | `saa.json`; Regras §4 |
| D2 | Os alvos do Arrojado somam 104,5%; a tabela fica e o motor normaliza | `saa.json` notas; Regras §4.2 |
| D3 | Uma régua só: as bandas de mandato da skill v2 deixam de existir | Regras §6 |
| D4 | Correção caseira do Arrojado (política `2026b`) descontinuada | Regras §4.1 |
| D5 | Carta de 10 classes: FII tijolo em RV Conservadora; papel, híbrido e FoF em RV Agressiva; Fiagro em Alternativos. Sub-classe registrada sempre | Regras §2.1 |
| D6 | Gatilhos novos T-ALO-09 (classe fora da SAA do perfil), T-ALO-10 (FII não high grade no Conservador), T-LIQ-08 (vencimentos concentrados); T-ALO-04 com teto por perfil | `cards/01` v3 |
| D7 | Posição mantida é piso, não trava | Motor §5 |
| D8 | Liquidez não declarada: zero, com `[PRELIMINAR]`; retirada observada no extrato quando houver histórico | Motor §3 |
| D9 | Multimercados e Previdência tolerados até o teto da banda; só o excesso sai | Motor §5 |
| D10 | Classe fora da SAA do perfil fica em transição (piso) até o consultor desligar | Motor §5 |
| D11 | Score de FII na primeira edição exige confirmação humana na tela | Carta §2 |
| D12 | Carta Macro e carteiras recomendadas: autoria da The Link Research, distribuição exclusiva da Brazil Wealth. Conteúdo atual dos cartões mantido | Contrato §1 e §5 |
| D13 | Cartão de universo vencido **nunca bloqueia**: só alerta ao consultor; a proposta usa a última versão publicada (17/11/2026; substitui a suspensão de compra) | Contrato §4 |
| D14 | Taxa BW sobre o patrimônio total sob consultoria, piso de R$ 600/mês (confirmada em 17/11; a alternativa de agosto, patrimônio menos isentos, está descartada) | SKILL v3, Agente 5 |
| D15 | Divisão de papéis: visão de mercado e seleção de ativos com o Research; SAA, gatilhos, motor e taxa com a BW (que deixa de editar listas de ativos no Prisma). Confirmada em 17/11 | Contrato §1 |
| D16 | Nome da research: **The Link Research** (17/11/2026). Valor de `research.nome` | Contrato §6 |

## Pendências

| # | Pendência | Responsável | Prazo |
|---|---|---|---|
| P1 | Republicar os quatro cartões com vigência nova (mesmo conteúdo) | The Link Research | sem prazo; até lá, alerta na tela |
| P2 | Tirar o bloqueio de compra por cartão vencido (Etapa 0) | Dev | imediato |
| P3 | Regravar a carta de novembro com a política `2026-11-04` | Dev | antes de publicar |
| P4 | Validar os cortes de sub-classe de FII (2/3 do PL; high grade com rating ≥ A−) | Marco Harbich | antes de dezembro |
| P5 | Confirmar sub-classe de KNSC11, BTCI11 e VCJR11 | The Link Research | primeira publicação |
| P6 | Decidir o score de Fundos Imobiliários da carta de dezembro, sabendo que 50 põe 2,19% no Conservador | Comitê | comitê de dezembro |
| P7 | Validar a separação research (CVM 20) e consultoria (CVM 19), os avisos obrigatórios e a divulgação de grupo | Jurídico | antes da primeira publicação do Research |
| P8 | Revisar o gabarito do caso sintético 01 com a régua nova | Dev + dono do caso | Etapa 4 |
| P9 | Versão da carta ao cliente | a definir | depois do roteiro |
