# Regras da casa vigentes (Brazil Wealth)

**Versão:** 1.0 · 12/11/2026 · aprovada por Felipe Corleta (Diretor Executivo)
**Público:** desenvolvedor do Prisma. Este documento basta para implementar; não depende de nenhuma skill, conversa ou arquivo da conta do Felipe.

**Arquivos desta pasta**

| Arquivo | O que é |
|---|---|
| `REGRAS-DA-CASA.md` | este documento: classes, bandas, régua única, travas e o que muda no Prisma |
| `saa.json` | as bandas das três versões da política, como dado (substitui `POLITICAS` e `BANDAS_MANDATO`) |
| `motor_referencia.py` | motor de referência em Python, só para conferência; lê o `saa.json` |
| `casos_teste_motor.json` | 14 casos com o resultado esperado (tolerância de 0,01 pp e R$ 1) |

---

## 0. Precedência das fontes

Quando duas fontes discordarem, vale a de cima:

1. Este documento e o `saa.json`.
2. A Carta Macro publicada do mês (scores, definição das classes, diretrizes qualitativas).
3. Os cartões de universo vigentes (ações, FIIs, offshore, emissores), que serão entregues no Passo 5.
4. O código atual do Prisma (`regrasPadrao()`, `_bwp-cartoes.js`).
5. Os .md da pasta `5-instrucoes-md` do zip de 12/11 (skill v2 de agosto). Eles foram a origem do código, mas estão **superados** onde este documento diz outra coisa.

---

## 1. Vocabulário

| Termo | Definição |
|---|---|
| SAA | *Strategic Asset Allocation*. Política de longo prazo: para cada perfil e classe, uma banda [mínimo, alvo, máximo] em % do patrimônio |
| Versão da SAA | Conjunto de bandas com id (`2026`, `2026-11-04`, `2026-12`). Versão publicada nunca é editada; mudança gera id novo |
| Score | Visão tática mensal do Comitê, de 0 a 100 por classe, publicada na Carta Macro. 0 põe a classe no mínimo da banda, 100 no máximo |
| Motor | Cálculo determinístico que transforma bandas + scores (+ dados do cliente) em pesos. Nunca IA, nunca peso digitado |
| Perfil | Conservador, Moderado, Arrojado ou Agressivo, nesta ordem fixa |
| Discricionariedade | Delegador, Híbrido (padrão) ou Participativo. Muda a largura da banda, nunca o alvo |

---

## 2. As 11 classes (ordem canônica, vale de dezembro/2026 em diante)

A ordem é fixa em tela, PDF, JSON e arrays. Nunca ordenar por `Object.keys` (o jsonb do Supabase devolve em outra ordem).

| # | Classe | O que entra |
|---|---|---|
| 1 | RF Pós-fixada | Tudo indexado a CDI/Selic: LFT, CDB/LCI/LCA/LF pós, debênture e CRI/CRA em CDI, fundos DI e de crédito pós. Carrega a caixa de liquidez do cliente |
| 2 | RF Inflação | Indexado a IPCA: NTN-B, títulos bancários e privados IPCA+, FI-Infra listados (KDIF11, CPTI11, JURO11 e similares) |
| 3 | RF Pré | Prefixados: LTN, NTN-F, títulos bancários e privados pré |
| 4 | RF Exterior | Treasuries, bonds IG, ETFs de RF no exterior, money market em dólar |
| 5 | Multimercados | Fundos multimercado. Classe tática: alvo neutro zero |
| 6 | RV Conservadora | Ações brasileiras blue chip e defensivas; fundos de ações com mandato de dividendos ou defensivo |
| 7 | RV Agressiva | Small e mid caps, cíclicas; demais fundos de ações Brasil |
| 8 | **Fundos Imobiliários** | **Classe nova (Revisão 2, 06/11/2026).** Todo FII e Fiagro listado, com sub-classe obrigatória (§3) |
| 9 | RV Exterior | Ações e REITs no exterior, BDRs, ETFs de ações no exterior |
| 10 | Alternativos | Ouro, cripto, private equity (FIP), COE e nota estruturada, fundo cambial, derivativos, ativo não identificado |
| 11 | Previdência | PGBL e VGBL, qualquer que seja o fundo por trás. Classe de registro: alvo neutro zero |

Se a Carta Macro do mês trouxer definição diferente para alguma classe, a carta prevalece (precedência §0).

### 2.1 Cartas até novembro/2026 (10 classes)

A carta de novembro não tem Fundos Imobiliários. Proposta que use a carta de novembro (válida até 31/12/2026) classifica FII assim, **registrando a sub-classe desde já** para não reclassificar quando a carta de dezembro entrar:

| Sub-classe | Classe na carta de 10 classes |
|---|---|
| Tijolo | RV Conservadora |
| Papel High Grade, Papel High Yield, Híbrido, FoF | RV Agressiva |
| Fiagro | Alternativos |

Hoje o Prisma põe todo FII em Alternativos. Isso muda (ver §8).

---

## 3. Sub-classes de Fundos Imobiliários

A sub-classe define o risco lido pelo Agente 6 e a implementação dentro da classe. Critério para o código, na ordem:

| Sub-classe | Critério |
|---|---|
| Fiagro | Registro CVM como Fiagro (qualquer lastro) |
| FoF | Mais de 2/3 do PL em cotas de outros FIIs |
| Tijolo | Mais de 2/3 do PL em imóveis físicos (logística, lajes, shopping, renda urbana) |
| Papel High Grade | Mais de 2/3 do PL em CRI, com carteira classificada como high grade pela gestora **ou** rating médio dos CRIs ≥ A−, devedor máximo ≤ 15% do PL |
| Papel High Yield | Mais de 2/3 do PL em CRI e não atende ao critério de High Grade (inclui CRI pulverizado e residencial de incorporação) |
| Híbrido | Nenhum dos anteriores |

Sem dado para decidir: sub-classe `[A CONFIRMAR]` e pergunta na Fase 1. Nunca inferir pelo nome do fundo.

Leitura da casa por sub-classe: Papel High Grade se comporta perto de renda fixa (crédito indexado a CDI ou IPCA); Tijolo carrega vacância, revisão de aluguel e sensibilidade a juro longo; Papel High Yield carrega cauda de crédito.

**Regra do Conservador:** a banda de Fundos Imobiliários (0 · 0 · 5) só aceita Papel High Grade. FII de outra sub-classe na carteira de um Conservador é alerta e entra no plano de transição.

> **[A VALIDAR COM O MARCO]** Os cortes de 2/3 e o critério de High Grade acima são a proposta para virar código; a Revisão 2 definiu as sub-classes, não os cortes. Até a validação, o Prisma implementa assim e a tela mostra o critério usado.

---

## 4. SAA: bandas vigentes

**Vigente: `2026-12` (Revisão 2 do Comitê, 06/11/2026, revisada pelo estrategista Marco Harbich).** Vale da Carta de dezembro/2026 em diante. [mínimo · alvo · máximo] em %:

| Classe | Conservador | Moderado | Arrojado | Agressivo |
|---|---|---|---|---|
| RF Pós-fixada | 51 · 61 · 71 | 20 · 25 · 30 | 12 · 15 · 18 | 2,5 · 5 · 7,5 |
| RF Inflação | 10 · 15 · 20 | 12 · 15 · 18 | 14,5 · 17,5 · 20,5 | 2,5 · 5 · 7,5 |
| RF Pré | 9 · 12 · 15 | 8 · 10 · 12 | 4,5 · 6,5 · 8,5 | 2,5 · 5 · 7,5 |
| RF Exterior | 9 · 12 · 15 | 8 · 10 · 12 | 4,5 · 6,5 · 8,5 | 2,5 · 5 · 7,5 |
| Multimercados | 0 · 0 · 10 | 0 · 0 · 10 | 0 · 0 · 10 | 0 · 0 · 10 |
| RV Conservadora | 0 · 0 · 0 | 8 · 10 · 12 | 12 · 14 · 16 | 9 · 12 · 15 |
| RV Agressiva | 0 · 0 · 0 | 5,5 · 7,5 · 9,5 | 11,5 · 13,5 · 15,5 | 19 · 22 · 25 |
| Fundos Imobiliários | 0 · 0 · 5 | 5 · 7,5 · 10 | 5 · 7,5 · 10 | 3 · 6 · 9 |
| RV Exterior | 0 · 0 · 0 | 8 · 10 · 12 | 14,5 · 17,5 · 20,5 | 25 · 30 · 35 |
| Alternativos | 0 · 0 · 0 | 3 · 5 · 7 | 4,5 · 6,5 · 8,5 | 5 · 10 · 15 |
| Previdência | 0 · 0 · 10 | 0 · 0 · 10 | 0 · 0 · 10 | 0 · 0 · 10 |

### 4.1 Histórico (versões anteriores continuam no `saa.json`, para reproduzir cartas antigas)

| Versão | Vale para | O que mudou |
|---|---|---|
| `2026` | Cartas até outubro/2026 e a primeira impressão da de novembro | Política original. Conservador: RF Pós 35,5 · 40,5 · 45,5; RF Inflação 15 · 18 · 21; RV Cons., RV Agr. e RV Ext. 3 · 5 · 7; Alternativos 0,5 · 2,5 · 4,5 |
| `2026-11-04` | Carta de novembro/2026 **republicada** | Revisão 1 (04/11): Conservador sem RV e sem Alternativos; RF Pós 51 · 61 · 71 e RF Inflação 10 · 15 · 20 para fechar 100% |
| `2026-12` | Dezembro/2026 em diante | Revisão 2 (06/11): classe Fundos Imobiliários; Moderado, Arrojado e Agressivo cedem RV para ela |
| ~~`2026b`~~ | **Descontinuada** | Correção do Arrojado feita no Prisma em 05/11 (RV em 13 · 16 · 19). Não foi aprovada pelo Comitê; sai do código. Nenhuma carta publicada usa |

### 4.2 Regras sobre as bandas

1. **Alvos do Arrojado somam 104,5%** nas três versões. Decisão de 12/11/2026: a tabela fica como está e o motor normaliza. Consequência para a tela: no Arrojado, score 50 em todas as classes **não** devolve exatamente o alvo da tabela; devolve o alvo dividido por 1,045. Não "corrigir" no código.
2. **Banda 0 · 0 · 0:** a classe está fora da carteira-alvo do perfil; peso 0% para qualquer score. Hoje: RV Conservadora, RV Agressiva, RV Exterior e Alternativos no Conservador. Posição existente do cliente nessas classes não vira "vender 100% já": entra no plano de transição como classe fixada (§5, passo 4b).
3. **Bandas assimétricas** (Multimercados e Previdência 0 · 0 · 10 em todos os perfis; Fundos Imobiliários 0 · 0 · 5 no Conservador): como a interpolação é linear do mínimo ao máximo, score 50 dá metade do teto, não o alvo zero. Por isso **o padrão sem visão do Comitê é score 0**, nunca 50. Exemplo do `casos_teste_motor.json` (C3-FII50): Conservador com Fundos Imobiliários = 50 recebe 2,19%.
4. **Uma carta grava a versão que usou** (`alocacao.politica`), e a proposta usa a versão da carta em que se apoia. Carta sem versão gravada é lida como `2026`.
5. **A política vem do `saa.json`**, editável pela tela `#/bw-regras` como versão nova com autor, data e motivo. Editar a vigente é proibido.

---

## 5. Motor (resumo; a especificação completa é o Passo 2)

Ordem fixa: 0 validação · 1 imunização LDI (capital de risco = patrimônio − necessidade de liquidez de 12 meses) · 2 governança (Delegador encolhe a banda 50% em torno do alvo; Participativo expande 50%, com piso zero) · 3 interpolação **linear** `bruto = mín + (máx − mín) × score/100` · 4 normalização · 4b ajustes de implementação (`multiplicadores` e `classes_fixas_rs`) · 5 consolidação (a liquidez volta em RF Pós-fixada) · 6 peso final sobre o patrimônio total.

- **Na carta:** Híbrido, liquidez zero, duas casas por classe, e o centésimo que sobra vai para RF Pós-fixada. Conferido: com os scores de novembro, a `2026-11-04` reproduz a carta republicada (Conservador RF Pós 63,61%, Moderado RF Pós 28,94%) e a `2026` reproduz a primeira impressão (Conservador RF Pré 10,34%).
- **Na proposta:** o motor roda para o cliente, com patrimônio, liquidez de 12 meses, discricionariedade e os ajustes do passo 4b. Isso substitui o `bwp-alvo.js` atual (pesos da carta com tolerância de MM e Previdência) e resolve a pendência "restrições não travam o motor":
  - `multiplicadores`: restrição pessoal ou instrução do consultor. 0 zera a classe, 0,5 corta à metade; o peso liberado vai para as classes não fixadas, na proporção dos pesos táticos.
  - `classes_fixas_rs`: posição que o cliente decidiu manter, título travado até o vencimento ou classe fora da SAA em transição. O valor fica fixo; o resto do capital de risco se redistribui. Classe fixada acima do teto é permitida quando a decisão é do cliente, com o desvio declarado.

---

## 6. Uma régua só

As **bandas de mandato** da skill v2 (`BANDAS_MANDATO` em `_bwp-analise.js`, `mandato.bandas` em `_bw-regras.js`) **deixam de existir**. A pendência "bandas da carta × bandas do mandato no Conservador" está resolvida: vale a SAA da versão da carta, para a carta e para a proposta.

Consequências nos gatilhos de alocação:

| Gatilho | Hoje | Passa a ser |
|---|---|---|
| T-ALO-01 / 02 | Desvio contra a banda de mandato | Desvio contra a banda SAA do perfil, na versão da carta usada |
| T-ALO-04 | RF Pré acima de 10% fixo | RF Pré acima do **máximo da banda SAA** do perfil (Conservador 15%, Moderado 12%, Arrojado 8,5%, Agressivo 7,5%) |
| T-ALO-05 | Multimercados acima de 10% fixo | Mantém 10% (é o máximo da banda em todos os perfis), lido do `saa.json` |
| T-ALO-03 | RV Exterior 0% em Moderado, Arrojado, Agressivo | Sem mudança |
| Novo: T-ALO-09 | Não existe | Posição em classe com banda 0 · 0 · 0 no perfil (ex.: ações em carteira de Conservador). Severidade Alta; destino é o plano de transição, não venda imediata |
| Novo: T-ALO-10 | Não existe | FII fora de Papel High Grade em carteira de Conservador. Severidade Média |

O alerta "metas do mandato somam 95%" some junto com as bandas de mandato.

---

## 7. Parâmetros da casa que não mudam neste passo

| Parâmetro | Valor | Onde está hoje no Prisma |
|---|---|---|
| Reserva mínima em liquidez imediata | Conservador 15% · Moderado 10% · Arrojado 8% · Agressivo 8% | `mandato.reservaMinima` (mantém) |
| Teto do FGC | R$ 250 mil por CPF por instituição (LF e LIG sem FGC) | `FGC` (mantém) |
| Validade da Carta Macro como fonte | Da publicação até o fim do mês seguinte | mantém |
| Taxa BW | 0,50% a.a., piso R$ 600/mês | `custos.taxaBw` (a base de cálculo é revisada no Passo 4) |

---

## 8. O que muda no código do Prisma (Passo 1)

| Arquivo | Mudança |
|---|---|
| `1-carta-macro/_bw-prompts.js` | `CLASSES` com 11 itens na ordem do §2; `BANDA_ASSIMETRICA` passa a ser lida do `saa.json` (classe com mínimo e alvo zero), o que inclui Fundos Imobiliários no Conservador |
| `1-carta-macro/_bw-motor.js` | `POLITICAS` sai do código e passa a vir do `saa.json`. `POLITICA_VIGENTE = '2026-12'`. Remover `2026b`. As funções passam a iterar as classes **da versão** (10 ou 11), não uma constante global |
| `1-carta-macro/_bw-carta.js` e tela | Edição de dezembro em diante pede 11 scores. A coluna de variação contra o mês anterior mostra "nova" para Fundos Imobiliários em dezembro (novembro não tem a classe); as demais classes comparam com os pesos **impressos** na carta de novembro republicada |
| Edição de novembro no Prisma | Está em rascunho com a política `2026`. Regravar com `2026-11-04` (é a versão republicada) antes de publicar; senão a proposta compara o cliente com um Conservador que tem bolsa |
| `1-carta-macro/_bw-contexto.js` | Context Pack com 11 classes; a linha R1a ("conflito de bandas") sai |
| `1-carta-macro/bw-documento.js` | Tabela de alocação e cartões de score com 11 linhas |
| `3-comum/_bw-regras.js` | `TIPOS_PADRAO`: FII e Fiagro com classe "Fundos Imobiliários" e campo novo `subclasse`; regra de transição do §2.1 quando a carta usada for de 10 classes. Remover `mandato.bandas`. A tela `#/bw-regras` passa a editar o `saa.json` (versão nova) |
| `2-proposta-carteira/_bwp-analise.js` | Remover `BANDAS_MANDATO`; T-ALO pela SAA da versão da carta (§6); novos T-ALO-09 e T-ALO-10 |
| `2-proposta-carteira/bwp-alvo.js` | Substituído pela chamada ao motor com os dados do cliente (§5) |
| `2-proposta-carteira/_bwp-leitura.js` e `_bwp-xp.js` | Extrato devolve FII com sub-classe (§3) ou `[A CONFIRMAR]` |
| `3-comum/_bw-assistente.js` | Manual do assistente lê as bandas do `saa.json`; texto sobre bandas de mandato sai |
| `4-testes/` | Incluir `casos_teste_motor.json` como teste do motor (todos os casos com tolerância de 0,01 pp e R$ 1). O teste atual da carta de novembro passa a rodar com `2026-11-04` (republicada) e com `2026` (primeira impressão) |

**Prazo:** a carta de dezembro é a primeira com 11 classes. Este passo precisa estar no ar antes do comitê de dezembro.

---

## 9. Pendências abertas

| # | Pendência | Dono |
|---|---|---|
| 1 | Validar os cortes de sub-classe de FII (§3) | Marco |
| 2 | Cartões de universo vencidos (ações e offshore de maio, FIIs do 2T, emissores IF.data 03/2026); pela regra atual, compra nessas classes fica suspensa depois de 14/11 | Research (Passo 5) |
| 3 | Grades condicionadas a evento (a "segunda etapa" das cartas de outubro e novembro) ainda não modeladas | Passo 3 |
