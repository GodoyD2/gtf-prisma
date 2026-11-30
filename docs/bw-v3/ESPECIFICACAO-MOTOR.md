# Motor de alocação: especificação (Passo 2)

**Versão:** 1.0 · 12/11/2026 · aprovada por Felipe Corleta
**Depende de:** `1-regras-da-casa/` (bandas no `saa.json`, classes e régua única).

**Arquivos desta pasta**

| Arquivo | O que é |
|---|---|
| `ESPECIFICACAO-MOTOR.md` | este documento |
| `motor.js` | o motor, módulo ESM puro, sem dependência. Pronto para entrar em `api/` (servidor) e `app/js/` (tela) |
| `motor.test.mjs` | 6 testes `node:test`; todos passam (`node --test motor.test.mjs`) |
| `casos_teste_proposta.json` | 6 casos de proposta com o alvo esperado em R$ |
| `gerar_casos.mjs` | script que gerou os casos (só para refazer se a regra mudar) |

---

## 1. O que muda

| | Hoje no Prisma | Passa a ser |
|---|---|---|
| Carta | `_bw-motor.js` com bandas no código | `motor.js` com bandas do `saa.json`. A conta é a mesma; a carta continua Híbrida, com liquidez zero |
| Proposta | `bwp-alvo.js`: pesos da carta para o perfil, com Multimercados e Previdência tolerados por cima | `propostaDoMotor()`: o motor roda **para o cliente**, com patrimônio, liquidez de 12 meses, discricionariedade, restrições e posições mantidas |
| Restrições e posições a manter | Registradas no Bloco 0, sem efeito no alvo | Viram `multiplicadores` e pisos. Fecha a pendência "restrições não travam o motor" |
| Cenários | Não existem | Carta integral, Proposta, Restrição total (quando houver restrição parcial) e grades condicionadas da carta |

Princípio que não muda: **peso nunca é digitado nem sai de IA.** Tudo que entra no motor é dado do Bloco 0, da carteira selada ou da carta publicada.

---

## 2. Pipeline (ordem fixa)

| Passo | O que faz | Fórmula |
|---|---|---|
| 0 | Validação | liquidez ≤ patrimônio; scores de 0 a 100 para **todas** as classes da versão (11 na `2026-12`); Multimercados e Previdência ausentes valem 0 |
| 1 | Imunização LDI | capital de risco = patrimônio − necessidade de liquidez de 12 meses |
| 2 | Governança | Híbrido: banda original. Delegador: `[alvo − (alvo − mín) × 0,5; alvo + (máx − alvo) × 0,5]`. Participativo: `[máx(0; alvo − (alvo − mín) × 1,5); alvo + (máx − alvo) × 1,5]` |
| 3 | Interpolação linear | `bruto = mín + (máx − mín) × score / 100` |
| 4 | Normalização | `tático = bruto / Σ bruto` |
| 4b | Ajustes do cliente | multiplicadores e classes fixadas (§4 e §5) |
| 5 | Consolidação | `valor = capital de risco × tático`; a liquidez volta inteira em RF Pós-fixada |
| 6 | Saída | `peso final = valor / patrimônio` |

No passo 4b, o capital livre (capital de risco − soma das fixadas) é dividido entre as classes não fixadas na proporção de `tático × multiplicador`. O teste "classe livre mantém a proporção do motor" garante isso.

---

## 3. Necessidade de liquidez de 12 meses (`liquidez12m`)

Sai do campo `necessidadeCaixa` do Bloco 0, que o Prisma já tem. A data-base é o mês da análise.

| `necessidadeCaixa.tipo` | Liquidez de 12 meses |
|---|---|
| `mensal` | valor × número de retiradas entre a data-base e os 12 meses seguintes (se começar em jan/2027 e a base for nov/2026, são 10) |
| `evento` | valor, se a data cai nos próximos 12 meses; senão 0 |
| `nenhuma` | 0 |
| `não_declarado` | retirada líquida observada no extrato nos últimos 12 meses, se houver histórico; senão 0. Nos dois casos, marca `[PRELIMINAR]` |

A liquidez não declarada **não** vira estimativa de 6 meses de despesa: sem dado, o motor não inventa. A reserva mínima do perfil (15 · 10 · 8 · 8%) continua sendo checada pelo Agente 3, separada do motor.

Na apresentação, a linha de RF Pós-fixada leva a nota "inclui R$ X de caixa para as necessidades dos próximos 12 meses". Sem essa nota, a RF Pós parece inflada.

---

## 4. Restrições do cliente → `multiplicadores`

Hoje a restrição é texto livre (`bloco0.restricoes`). Passa a ter estrutura, preenchida **por clique do consultor** a partir da premissa da call ou do formulário:

```js
bloco0.restricoes = [
  { tipo: 'classe', classe: 'RV Agressiva', fator: 0, texto: 'não quer small caps', trecho: '...' },
  { tipo: 'classe', classe: 'Alternativos', fator: 0.5, texto: 'cripto só um pouco', trecho: '...' },
  { tipo: 'ativo', alvo: 'PETR4', efeito: 'não comprar', texto: 'não quer estatal' },   // não entra no motor
  { tipo: 'setor', alvo: 'estatais', efeito: 'não comprar', texto: '...' },               // não entra no motor
];
```

- Só `tipo: 'classe'` entra no motor, como `multiplicadores[classe] = fator` (0 zera, 0,5 corta à metade; aceita de 0 a 1).
- Restrição de ativo ou setor vai para o Agente 6 (filtro do universo de compra), não para o motor.
- O modelo da call (`_bwp-call.js`) continua devolvendo a restrição em texto com trecho literal; quem escolhe classe e fator é o consultor. O modelo nunca escolhe o fator.

## 5. Pisos da carteira atual (`pisosDaCarteira`)

Três situações impõem um **piso** em R$ a uma classe:

| Origem | Piso |
|---|---|
| Posições que o cliente decidiu manter (`bloco0.manter`, AIDs) | soma dessas posições na classe |
| Multimercados e Previdência (AV-11, AV-12: alvo zero, tolerados) | `mín(atual; teto da banda × patrimônio)`. Só o excesso acima do teto é cortado; não há resgate reflexo |
| Classe fora da SAA do perfil (banda 0 · 0 · 0) com posição, ex. ações num Conservador | o valor atual, enquanto durar a transição. O consultor desliga com `transicao: false` e a classe vai a zero |

**Regra do piso (`alvoDoCliente`):** o piso só vira classe fixada quando o motor daria **menos** que ele. Se o motor já põe mais na classe, nada muda. A fixação redistribui o resto, então o cálculo repete até nenhuma classe livre ficar abaixo do piso. Termina em no máximo 11 voltas. Classe fixada acima do teto da banda gera o aviso `fixada-acima-do-teto` (desvio declarado na apresentação).

Diferença para o Prisma de hoje: "manter" deixa de travar a classe inteira no valor atual. Um cliente que mantém uma NTN-B de R$ 200 mil numa classe em que o motor quer R$ 750 mil continua comprando os R$ 550 mil restantes.

Exemplo (caso PR2): Moderado, R$ 5 MM, mantém NTN-B de R$ 1,2 MM, tem VGBL de R$ 700 mil e multimercado de R$ 300 mil. Resultado: RF Inflação fixada em 24,00% (acima do teto de 18%, com aviso), Previdência cortada para 10,00% (R$ 500 mil), Multimercados mantido em 6,00%. As demais classes se dividem o resto na proporção do motor.

## 6. Cenários (`propostaDoMotor().cenarios`)

| Cenário | Quando aparece | O que é |
|---|---|---|
| Restrição total | Só se houver multiplicador entre 0 e 1 | Restrições parciais levadas a zero |
| Carta integral | Sempre | Motor sem ajuste nenhum: o que a casa recomenda para o perfil, com a liquidez do cliente |
| Proposta | Sempre | Restrições e pisos aplicados. É o alvo dos movimentos |
| Grade condicionada | Se a carta trouxer grade alternativa (ex.: "alternância" depois de um evento) | Proposta com os scores da grade. Mostra a sensibilidade ao evento |

Cada cenário traz os 11 pesos e duas linhas de total: **Renda variável** (RV Conservadora + RV Agressiva + Fundos Imobiliários + RV Exterior) e **Exterior** (RF Exterior + RV Exterior). O slide de alocação mostra a tabela dos cenários lado a lado.

A grade condicionada vem da carta (Passo 3). Até lá, o campo `gradesAlternativas` fica vazio.

## 7. Saída e arredondamento

`propostaDoMotor(V, entrada)` devolve:

| Campo | Conteúdo |
|---|---|
| `alvo` | 11 classes com `valor` (R$ com centavos) e `final` (%). Somam o patrimônio exato: o centavo que sobra vai para RF Pós-fixada |
| `desvioContraCarta` | pp de cada classe contra o cenário Carta integral; todo desvio diferente de zero precisa de motivo no slide (restrição, piso ou transição) |
| `movimentos` | por classe: atual, alvo e delta em R$ |
| `pisos`, `fixadas`, `avisos` | rastro de cada ajuste, para o "Detalhe técnico para a mesa" |
| `cenarios` | §6 |
| `liquidez` | valor usado no LDI |

Ids novos no catálogo de fatos (`fatosDaProposta`), para o texto do modelo poder citar: `alvo.<classe>.pct`, `alvo.<classe>.rs`, `mov.<classe>.delta`, `desvio.<classe>.pp`, `cenario.<nome>.<classe>`, `cenario.<nome>.rv`, `cenario.<nome>.exterior`, `liquidez12m`.

---

## 8. Mudanças no código do Prisma

| Arquivo | Mudança |
|---|---|
| `api/_bw-motor.js` | Vira uma casca sobre `motor.js`: `pesosExatos` e `pesosArredondados` passam a chamar `rodar` e `pesosDaCarta`. `efeitoCruzado` e `foraDaBanda` ficam (são leituras do resultado) |
| `app/js/bwp-alvo.js` | Removido. Quem chama `alvoDaProposta` passa a chamar `propostaDoMotor` |
| `api/_bwp-apresentacao.js` | `movimentosPropostos` usa `propostaDoMotor(...).movimentos`; a marca "sem universo" continua por cima; a de "compra suspensa" por cartão vencido sai (cartão vencido só gera alerta). `fatosDaProposta` ganha os ids do §7 |
| `api/_bwp.js` (Bloco 0) | Campo novo `discricionariedade` (Delegador, Híbrido, Participativo; padrão Híbrido com `discricionariedadeOrigem: 'padrão'`). `restricoes` passa à estrutura do §4. Campo novo `transicao` (padrão `true`). Campo `dataBase` (mês da análise) |
| `api/_bwp-call.js` | `CAMPOS` ganha `discricionariedade`. A premissa `restricao` continua em texto; a tela pede classe e fator antes de aplicar |
| Tela da proposta, etapa Diagnóstico | Tabela de cenários; coluna "desvio contra a carta" com o motivo; nota de caixa de liquidez na RF Pós |
| `tests/` | Entram `motor.test.mjs` e `casos_teste_proposta.json`. O teste do caso sintético que contava com a tolerância antiga de MM e Previdência por cima dos pesos da carta precisa ser refeito com o motor novo |

---

## 9. Regras de bolso (para o assistente e para a tela)

1. O motor roda por código. Nunca calcular à mão nem usar os pesos arredondados da carta como alvo do cliente.
2. A versão da SAA é a da carta em que a proposta se apoia.
3. Liquidez de 12 meses volta inteira em RF Pós-fixada.
4. Restrição de classe é multiplicador; restrição de ativo ou setor é filtro de compra.
5. Manter uma posição é piso, não trava.
6. Multimercados e Previdência: só o excesso acima do teto sai.
7. Classe fora da SAA do perfil: fica na transição até o consultor desligar.
8. Todo desvio contra a carta integral aparece com o motivo.
