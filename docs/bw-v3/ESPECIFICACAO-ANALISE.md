# Análise de carteira: o que muda no código (Passo 4)

**Versão:** 1.0 · 12/11/2026 · aprovada por Felipe Corleta
**Depende de:** Passos 1 (regras e SAA), 2 (motor) e 3 (Context Pack novo).

**Arquivos desta pasta**

| Arquivo | O que é |
|---|---|
| `SKILL.md` | **v3** da skill `bw-analise-carteira`. Substitui o `SKILL.md` v2 em `5-instrucoes-md/skill-bw-analise-carteira/` e o `BWSKILLv2.md` dos documentos da casa |
| `cards/00-precedencia-e-antivieses.md` | **v3**: bandas SAA no lugar das de mandato; AV-01, AV-05, AV-13 corrigidos; AV-16 (FII) e AV-17 (manter é piso) novos |
| `cards/01-gatilhos.md` | **v3**: T-ALO-01/02 pela SAA; T-ALO-04 com teto por perfil; T-ALO-09, T-ALO-10 e T-LIQ-08 novos; fórmula de T-ALO contra o alvo do motor |
| `PROMPTS-PROPOSTA.md` | trechos exatos a trocar nos prompts de leitura, call e apresentação |
| `ESPECIFICACAO-ANALISE.md` | este documento |

O que **não** muda: dossiê, AIDs, `SELO-1`, regra da Dor Primária, conferência de número contra o
catálogo de fatos, linguagem de cliente (`bwp-linguagem.js`), custo e teto por proposta.

---

## 1. `_bwp-analise.js` (agentes 2 a 6 e gatilhos)

| Item | Mudança |
|---|---|
| `CLASSES` | As da versão SAA da carta usada (10 ou 11), do `saa.json` |
| `BANDAS_MANDATO` | Removido. T-ALO-01/02 usam a banda SAA do perfil |
| T-ALO-04 | Teto = máximo da banda de RF Pré do perfil (15 · 12 · 8,5 · 7,5) |
| T-ALO-05 | Teto lido do `saa.json` (10% hoje) |
| **T-ALO-09** (novo) | Posição em classe com banda 0 · 0 · 0 no perfil. Sev A. `principal` = valor na classe |
| **T-ALO-10** (novo) | Conservador com FII de sub-classe ≠ Papel High Grade (inclui `[A CONFIRMAR]`). Sev M |
| **T-LIQ-08** (novo) | Vencimentos em até 90 dias da `dataBase` somando > 20% do PL, sem destino no Bloco 0. Sev A |
| Bucket `Offshore` | Posição com domicílio fora do BR sai dos buckets de prazo e vai para Offshore; não conta na reserva |
| Agente 2 | Tabela de LFT líquida por prazo (SKILL §4, Agente 2) na fórmula de T-TRIB-01; `compensacao` (prejuízo usado, IR evitado, saldo) por mercado, sobre as vendas que o motor propõe |
| Agente 4 | Chama `propostaDoMotor()` e grava a saída inteira no Bloco 4 |
| Agente 5 | Comparativo com `taxaAtual` quando houver; base da taxa BW = patrimônio sob consultoria (padrão: PL do `SELO-1`) |
| `PROMOCAO` e ajuste por perfil | Texto do Conservador conforme `cards/01` v3 |
| Matriz `AV-*` no texto das regras (`regrasEmTexto`) | AV-13 nova redação; AV-16 e AV-17 |

Testes: o caso sintético 01 (Moderado, R$ 3,2 MM) muda em três pontos. (1) Os três FIIs (MCCI11,
KNCR11, XPTO11, R$ 240 mil) saem de Alternativos e vão para Fundos Imobiliários quando o caso rodar
com carta de 11 classes, então os T-ALO de Alternativos e da classe nova mudam. Rodar o caso nas
duas versões (`2026-11-04` e `2026-12`). (2) T-ALO-04 continua disparando: RF Pré em 12,5% contra
o teto de 12% do Moderado (antes, contra 10%). (3) Os movimentos saem do motor. Os seis erros do
gabarito que o dev já listou continuam valendo; avisar o dono do caso antes de corrigir.

## 2. `_bwp.js` (Bloco 0 e rotas)

- Campos novos do Bloco 0 (SKILL §6): `discricionariedade`, `restricoes` estruturadas, `transicao`,
  `taxaAtual`, `dataBase`. Migração das propostas gravadas: `restricoes` em texto viram
  `{ tipo: 'ativo', texto }` (sem efeito no motor até o consultor reclassificar); `discricionariedade`
  = Híbrido com origem "padrão"; `transicao` = true; `dataBase` = mês de criação.
- Aplicar premissa da call de restrição abre a escolha de classe e fator; sem escolha, fica como
  restrição de ativo ou setor.
- Bloco 1: `subclasseFii` por posição, editável na tabela até o selo.

## 3. Tela da proposta

- **Cliente:** discricionariedade, restrições estruturadas (classe + fator, ou ativo/setor),
  posições a manter (lista do Bloco 1), interruptor "Plano de transição".
- **Diagnóstico:** tabela atual × alvo com coluna "desvio contra a carta" e motivo; tabela de
  cenários; bucket Offshore; camadas de liquidez.
- **Reunião:** premissas de discricionariedade, taxa atual e evento de vida.
- **Apresentação:** slides novos (`premissas`, `exterior`, `sucessao`, `rebalanceamento` com fontes
  e usos e IR evitado); execução em três fases com a data da grade condicionada, quando houver.

## 4. Documentos da casa no zip

`5-instrucoes-md/` passa a ter a v3. Os arquivos v2 vão para `5-instrucoes-md/historico/` (não
apagar: o código cita a origem das regras). O `templates/context-pack-TEMPLATE.md` é substituído
pelo `3-carta-macro/macro-vigente-EXEMPLO.md`.
