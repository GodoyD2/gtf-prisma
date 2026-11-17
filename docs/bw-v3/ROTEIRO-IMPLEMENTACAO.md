# Roteiro de implementação

Em ordem de dependência. Cada etapa tem prazo e critério de pronto. Não começar uma etapa sem a
anterior pronta, exceto onde marcado.

---

## Etapa 0 · Tirar o bloqueio por cartão vencido · imediata

Os quatro cartões de universo têm vigência até 30/09/2026 (`_bwp-cartoes.js`, linhas 13 a 16).
Pela regra atual (`_bwp-analise.js`, linhas 536 e 537), desde 15/11 o Prisma suspende compra nas
classes deles, inclusive toda a renda fixa doméstica. Decisão de 17/11: **cartão vencido só gera
alerta, nunca bloqueia.**

1. `_bwp-analise.js`, linha 537: `semCompra` passa a ser sempre `[]` (ou sai, junto com as marcas
   "compra suspensa" em `movimentosPropostos` e `trocasDeterminadas`).
2. `_bwp-analise.js`, linha 441: o T-EST-05 deixa de ser gatilho. Vira um alerta na tela da
   proposta e no "Detalhe técnico para a mesa" ("cartão X vencido há N dias; a proposta usa esta
   versão"), fora da Dor Primária e fora da apresentação.
3. Não precisa mexer nas regras gravadas no banco: sem `semCompra`, as classes dos cartões deixam
   de ter efeito.

**Pronto quando:** uma proposta com `dataAnalise = 2026-11-17` recomenda compra em todas as
classes, sem "compra suspensa", e a tela mostra os quatro alertas.

## Etapa 1 · Régua nova · antes do comitê de dezembro

O comitê de novembro foi em 28/10; se o calendário se repetir, o de dezembro é no fim de novembro.
A carta de dezembro é a primeira com 11 classes.

1. `api/saa.json` (Passo 1) e `_bw-motor.js` lendo as bandas dele; remover `2026b`.
2. **Edição de novembro:** regravar com a política `2026-11-04` antes de publicar (hoje está com
   `2026`, que ainda dá RV ao Conservador).
3. `CLASSES` com 11 itens em todo o código; `TIPOS_PADRAO` com FII e Fiagro em Fundos
   Imobiliários e `subclasse`; regra de transição para carta de 10 classes.
4. Remover `BANDAS_MANDATO` e `mandato.bandas`; T-ALO pela SAA; T-ALO-04 com teto por perfil.

**Pronto quando:** `tests/` roda os casos C1 a C3 de `casos_teste_motor.json` pelo `_bw-motor.js`
do Prisma e bate ao centésimo; a carta de novembro reproduz RF Pós do Conservador em 63,61%.

## Etapa 2 · Carta Macro · antes do comitê de dezembro (depende da 1)

1. Substituir `api/_bw-prompts.js`; trocar `TERMOS_VETADOS`.
2. `_bw-carta.js` e tela: grid de 11 scores; toque humano obrigatório no score de FII na primeira
   edição; grades condicionadas (bloco, ids `grade.*`, status depois do evento).
3. `_bw-verificar.js`: ids `grade.*`, três alertas novos em `checarScores`.
4. `bw-documento.js`: 11 linhas, tabela de definições, linha "Renda variável total", quadro da grade.
5. `_bw-contexto.js`: Context Pack no formato de `macro-vigente-EXEMPLO.md`.
6. `bw-macro.mjs` e `bw-series.js`: série IFIX.

**Pronto quando:** uma carta de teste de dezembro gera, confere e publica com 11 classes; o Context
Pack passa em `conferirContextPack` com o bloco JSON e §2d preenchida.

## Etapa 3 · Motor na proposta (depende da 1; pode correr junto com a 2)

1. `api/motor.js` e `tests/motor.test.mjs`.
2. `_bw-motor.js` vira casca do `motor.js`; `bwp-alvo.js` sai.
3. Bloco 0: `discricionariedade`, `restricoes` estruturadas, `transicao`, `taxaAtual`, `dataBase`;
   migração das propostas gravadas.
4. `movimentosPropostos` e `fatosDaProposta` pelo `propostaDoMotor()`.
5. Tela: cenários, desvio contra a carta com motivo, nota de caixa na RF Pós.

**Pronto quando:** `motor.test.mjs` passa no repositório; o caso PR2 aparece na tela com RF Inflação
fixada em 24,00% e o aviso de teto.

## Etapa 4 · Análise de carteira v3 (depende da 3)

1. Skill v3 e cartões 00/01 v3 em `5-instrucoes-md/`.
2. `_bwp-analise.js`: T-ALO-09, T-ALO-10, T-LIQ-08, bucket Offshore, LFT líquida por prazo,
   compensação de prejuízo, comparativo de taxa.
3. Os três prompts (`PROMPTS-PROPOSTA.md`).
4. Slides `premissas`, `exterior`, `sucessao`, `rebalanceamento`; execução em três fases.
5. Caso sintético 01 nas duas versões de SAA (combinar o gabarito com o dono do caso).

**Pronto quando:** o caso sintético 01 roda nas versões `2026-11-04` e `2026-12` com o gabarito
revisado; uma R2 gerada a partir de premissas da call mostra o slide de premissas.

## Etapa 5 · Cartões da The Link Research (pode começar depois da 0; fecha depois da 4)

1. Área `research` com permissões; tela `#/research/publicacoes`.
2. `api/cartoes.js`; publicar os quatro cartões legados.
3. `_bwp-analise.js` com `universoParaAnalise` e os `alertas` de vigência.
4. Tirar de `#/bw-regras` as listas de conteúdo do Research.
5. Gerador da carta movido para a área `research`; publicação do Context Pack.

**Pronto quando:** `cartoes.test.mjs` passa no repositório; uma proposta mostra, no detalhe técnico,
a versão e o autor de cada cartão.

---

## Fora deste roteiro

- Versão da carta ao cliente (7 páginas, sem pesos).
- Itens pendentes de outras pessoas: ver `DECISOES.md`, seção Pendências.
