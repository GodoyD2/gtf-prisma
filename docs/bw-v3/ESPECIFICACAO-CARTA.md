# Carta Macro: o que muda (Passo 3)

**Versão:** 1.0 · 12/11/2026 · aprovada por Felipe Corleta
**Depende de:** `1-regras-da-casa/` (11 classes, `saa.json`) e `2-motor/` (`motor.js`).
**Prazo:** no ar antes do comitê de dezembro/2026, a primeira carta com 11 classes.

**Arquivos desta pasta**

| Arquivo | O que é |
|---|---|
| `ESPECIFICACAO-CARTA.md` | este documento |
| `_bw-prompts.js` | **substitui** `api/_bw-prompts.js`. Mesmas exportações e imports; só acrescenta (`CLASSES_10`, `DEFINICOES_CLASSES`, `SUBCLASSES_FII`) |
| `_bw-prompts.diff` | o que mudou contra o arquivo de 12/11, linha a linha, para o research revisar |
| `termos-vetados.js` | lista nova de `TERMOS_VETADOS` para `api/_bw-verificar.js` |
| `macro-vigente-EXEMPLO.md` | como o Context Pack deve sair a partir de dezembro (estrutura; números ilustrativos) |

O fluxo da carta (painel → pesquisa → proposta → decisões → alocação → redação → conferência → publicação) **não muda**. Mudam a régua (11 classes, SAA nova), três regras da casa que os prompts ainda não tinham e o contrato com a análise de carteira (Context Pack).

---

## 1. Prompts (`_bw-prompts.js`)

| Trecho | Mudança | Por quê |
|---|---|---|
| `CLASSES` | 11 classes, Fundos Imobiliários entre RV Agressiva e RV Exterior; `CLASSES_10` para cartas até novembro | Revisão 2 do Comitê |
| `DEFINICOES_CLASSES` (novo) | O que entra em cada classe, em texto fixo | A análise de carteira classifica pela definição da carta vigente; sai do código, nunca do modelo |
| `REGRAS` §6, voz | O guia de voz da casa inteiro, embutido: frase curta, número antes de adjetivo, vocabulário técnico, sem primeira pessoa, sem metáfora, sem adjetivo enfático, sem conectivo retórico, formato de incerteza, analista citado pela instituição, título com achado | Antes o Prisma tinha a versão curta e dependia de uma skill fora dele. Agora roda sem ela |
| `REGRAS`, visão da casa | Teto de RF Pré passa a ser o máximo da banda do perfil (15 · 12 · 8,5 · 7,5%), não "10% do mandato" | As bandas de mandato deixaram de existir (Passo 1) |
| `REGRAS`, visão da casa | Conservador sem RV e sem Alternativos (Revisão 1); Fundos Imobiliários como classe própria, com a leitura de risco por sub-classe | Revisões 1 e 2 |
| `REGRAS`, enquadramentos | Grade condicionada vira compromisso escrito: evento, data, scores, o que fazer até lá | A carta de outubro teve segunda etapa condicionada que o gerador não modelava |
| `TIPOS_DE_BLOCO` | Novo tipo `grade` | Bloco da grade condicionada na seção de alocação |
| `ESQUEMA_PROPOSTA` | Campo `grades` (nome, evento, data, só as classes que mudam, citações literais) | O modelo propõe a grade a partir da transcrição; o Comitê confirma |
| `promptProposta` | 11 classes; regra da primeira edição de FII (sem score anterior: propõe com citação ou 50 com pendência); lembra que score 50 em MM e Previdência já põe ~5% e que FII 50 dá ~2% no Conservador | Evitar score de FII "herdado" do nada e o erro clássico de score 50 em banda assimétrica |
| Grupo `posicionamento` | Linha de total "Renda variável total (RV Brasil + FII + RV Exterior)"; bloco `grade` por grade aprovada; diretriz de FII obrigatória por sub-classe; texto de transição na primeira edição | A proposta usa a diretriz de sub-classe para implementar FII |
| Grupo `politica` | Risco com grade aprovada aponta para ela; calendário inclui as datas das grades | Não ter duas respostas em scores para o mesmo evento |
| `promptImportacao` | Aceita 10 ou 11 classes; não inventa score de classe que a edição não tem | Importar novembro (10) e dezembro (11) com o mesmo prompt |
| `promptLevantamento` | Item novo: IFIX, P/VP de papel e tijolo, emissões e evento de crédito em CRI/FII | A classe nova precisa de fato do mês |

O `REGRAS` cresceu ~3 mil caracteres. Vai no `system` em cache, então o custo por carta muda centavos.

---

## 2. Decisões e alocação (`_bw-carta.js` e tela)

1. **Grid com 11 scores** quando a política da edição for `2026-12`. A versão vem gravada na edição (`alocacao.politica`), escolhida pelo mês: dezembro/2026 em diante, `2026-12`.
2. **Score de FII na primeira edição exige toque humano.** Em dezembro, `grade.confirmada` só vira `true` se alguém mexeu ou confirmou explicitamente a linha de Fundos Imobiliários (marca `confirmadoPor` na linha). Proposta do modelo sozinha não basta.
3. **Variação contra o mês anterior:** Fundos Imobiliários mostra "nova" em dezembro (score e pesos). As outras classes comparam com os pesos **impressos** na carta de novembro republicada (`2026-11-04`), como hoje.
4. **Grades condicionadas** ganham bloco próprio na tela de decisões: nome, evento, data, classes que mudam. O Comitê confirma cada uma. Para cada grade confirmada, o motor (`pesosDaCarta` do Passo 2) calcula os pesos da grade, e as decisões vão ao modelo com ids por extenso:
   `grade.<nome>.evento`, `grade.<nome>.data`, `grade.<nome>.score.<classe> = N`, `grade.<nome>.alocacao.<perfil>.<classe> = N`.
5. **Status da grade depois do evento.** Passada a data, a tela pede o resultado: `materializada` ou `descartada`, com uma linha de fonte. A carta publicada não muda; o status vive no Context Pack e é o que a análise de carteira lê (§5). Enquanto o status for `pendente` e a data já tiver passado, a proposta mostra as duas grades e avisa.
6. **`_bw-motor.js` passa a usar o `motor.js`** (Passo 2). `agregados` ganha a linha "Renda variável total (RV Brasil + FII + RV Exterior)", com id `alocacao.<perfil>.Renda variável total`.

## 3. Conferência (`_bw-verificar.js`)

| Item | Mudança |
|---|---|
| `TERMOS_VETADOS` | Trocar pela lista de `termos-vetados.js`: entram os conectivos retóricos e adjetivos enfáticos do guia de voz ("operacionalmente", "em síntese", "historicamente baixo", "estruturalmente forte", "canal de transmissão", "nossa leitura" e outros). "Âncora" e "ponte" ficam de fora da trava (falso positivo em "ancora as expectativas"); o prompt continua desencorajando |
| Origem `comite` | Aceita os ids `grade.*` |
| `checarScores` | Três alertas novos (não bloqueiam): FII com score > 0 informa o peso que vai para o Conservador; grade com data anterior à data do comitê ("evento já ocorreu: grade ou decisão?"); grade que muda mais de cinco classes ("é grade ou é outra carta?") |

## 4. PDF (`bw-documento.js`)

- Tabelas de alocação, grid e cartões de score com 11 linhas, na ordem fixa.
- Seção "Visão por Classe" abre com a tabela "O que entra em cada classe", de `DEFINICOES_CLASSES`.
- Linha nova de total na alocação: Renda variável total.
- Quadro "Grade condicionada" (evento, data, scores que mudam e pesos por perfil) na seção de alocação, quando houver.
- No cartão de score de Fundos Imobiliários do Conservador: nota "banda 0 · 0 · 5, só Papel High Grade".

## 5. Context Pack (`_bw-contexto.js`)

O Context Pack é o contrato com a análise de carteira (Passo 4). Estrutura nova no `macro-vigente-EXEMPLO.md`. Mudanças:

| Seção | Mudança |
|---|---|
| Front-matter | `politica_saa` com o id novo; `classes: 11` |
| Bloco JSON (novo, logo após o front-matter) | `{ versao, politica_saa, scores, grades: [{ nome, evento, data, status, scores }] }`: o que a proposta usa para rodar o motor sem ler tabela |
| §1 Regras duras | R1 RF Pré: teto **por perfil** pela banda; **R1a removida** (o conflito de bandas acabou). Novas: R5 classes com banda 0 · 0 · 0 no perfil → plano de transição, não venda imediata (T-ALO-09); R6 FII no Conservador só Papel High Grade (T-ALO-10) |
| §2 Alvo por perfil | 11 classes; linhas de total; nota de que o alvo do cliente sai do motor com os dados dele (Passo 2), não desta tabela |
| §2b Grades condicionadas (nova) | Uma tabela por grade com evento, data, **status** e pesos por perfil |
| §2c O que entra em cada classe (nova) | `DEFINICOES_CLASSES` |
| §2d Diretrizes de implementação (nova) | O texto dos blocos `diretriz` da carta, classe a classe, sem edição. Inclui a preferência de sub-classe de FII |
| §5 Anti-vieses | AV-05 com o teto por perfil; novo: "Conservador precisa de um pouco de bolsa" → posição BW: Revisão 1 tirou RV do Conservador; consequência: posição existente vai para transição |
| §7 Limites | Sai o texto sobre bandas de mandato. Entra: "bandas: `saa.json`, versão no front-matter; alvo do cliente: motor com liquidez, restrições e pisos" |
| `conferirContextPack` | Exige o bloco JSON, 11 linhas em §2 quando a política for `2026-12`, e §2d com uma diretriz por classe |

## 6. Painel (`bw-macro.mjs`)

- Série nova: **IFIX** diário, pelo mesmo endpoint público da B3 usado no Ibovespa, guardada no painel e no catálogo (`ifix@AAAA-MM-DD`), com entrada no cardápio de gráficos (`bw-series.js`).
- P/VP de FII não tem fonte oficial gratuita: fica como lacuna declarada e entra pela pesquisa, com fonte.

## 7. Fora deste passo

- **Versão ao cliente** (7 páginas, sem pesos). O gerador continua produzindo só a técnica. Fica para depois do Passo 6.
- **Cortes de sub-classe de FII**: dependem da validação do Marco (Passo 1, §3).
