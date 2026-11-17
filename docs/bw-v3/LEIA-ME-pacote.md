# BW Motores v3 · 12/11/2026

Atualização das regras, instruções e contexto da **Carta Macro** e da **Proposta de carteira** no
Prisma, para o sistema rodar sem depender das skills e do contexto da conta do Felipe. Responde ao
zip `BW-motores-2026-11-12` que o dev enviou. Aprovado por Felipe Corleta em 12/11/2026; decisões finais em 17/11/2026.

**Ordem de leitura:** este LEIA-ME → `ROTEIRO-IMPLEMENTACAO.md` → `DECISOES.md` → a pasta de cada passo.

**Testes:** `./rodar-testes.sh` (Node 18+ e Python 3). Hoje: 14/14 no motor de referência, 6/6 no
motor JS, 6/6 nos cartões.

---

## O que mudou, em uma tela

| Tema | Prisma hoje | v3 |
|---|---|---|
| Bandas | Duas réguas: SAA na carta, bandas de mandato da skill v2 na proposta. Conservador ainda com RV | Uma régua: SAA da casa, em `saa.json`, versão gravada na carta. Revisão 2 (06/11) vigente a partir de dezembro |
| Classes | 10; FII em Alternativos | 11: Fundos Imobiliários como classe própria, com sub-classe |
| Alvo da proposta | Pesos da carta para o perfil | Motor rodado para o cliente: liquidez de 12 meses, discricionariedade, restrições (multiplicadores), posições mantidas (pisos), cenários |
| Restrições do cliente | Registradas, sem efeito | Travam o motor (pendência fechada) |
| Conflito de bandas no Conservador | Pendente no Comitê | Resolvido: vale a SAA (pendência fechada) |
| Carta Macro | 10 classes, voz resumida | 11 classes, guia de voz completo embutido, grades condicionadas, Context Pack novo |
| Skill de análise | v2 (ago/2026) | v3: arquitetura da v2 + regras praticadas de set a nov |
| Cartões de universo | Escritos no código | Publicados pela The Link Research; o Prisma acha a versão vigente na data |
| Cartão vencido | Depois de 45 dias, suspende compra nas classes do cartão (emissores suspende toda a RF doméstica) | Só alerta ao consultor; nunca bloqueia |

## Mapa de arquivos → destino no repositório

| Arquivo do pacote | Destino no Prisma | Ação |
|---|---|---|
| `1-regras-da-casa/REGRAS-DA-CASA.md` | `docs/` | ler; fonte das regras |
| `1-regras-da-casa/saa.json` | `api/saa.json` | novo; substitui `POLITICAS` e `BANDAS_MANDATO` |
| `1-regras-da-casa/motor_referencia.py`, `casos_teste_motor.json` | `tests/fixtures/` | conferência |
| `2-motor/motor.js` | `api/motor.js` (e `app/js/` para a tela) | novo; substitui o miolo de `_bw-motor.js` e o `bwp-alvo.js` |
| `2-motor/motor.test.mjs`, `casos_teste_proposta.json` | `tests/` | novo |
| `2-motor/ESPECIFICACAO-MOTOR.md` | `docs/` | ler |
| `3-carta-macro/_bw-prompts.js` | `api/_bw-prompts.js` | substituir (`_bw-prompts.diff` mostra o que mudou) |
| `3-carta-macro/termos-vetados.js` | `api/_bw-verificar.js` | trocar a constante `TERMOS_VETADOS` |
| `3-carta-macro/ESPECIFICACAO-CARTA.md`, `macro-vigente-EXEMPLO.md` | `docs/` | ler; mudanças em `_bw-carta.js`, `_bw-contexto.js`, `bw-documento.js`, `bw-macro.mjs` |
| `4-analise-carteira/SKILL.md`, `cards/00`, `cards/01` | `5-instrucoes-md/skill-bw-analise-carteira/` | substituir v2 (mover v2 para `historico/`) |
| `4-analise-carteira/PROMPTS-PROPOSTA.md` | `api/_bwp-leitura.js`, `_bwp-call.js`, `_bwp-apresentacao.js` | aplicar os trechos |
| `4-analise-carteira/ESPECIFICACAO-ANALISE.md` | `docs/` | ler; mudanças em `_bwp-analise.js`, `_bwp.js` e tela |
| `5-cartoes-research/cartoes.js` | `api/cartoes.js` | novo; substitui as listas de `_bwp-cartoes.js` |
| `5-cartoes-research/publicacoes/*.md` | carga inicial da área `research` | publicar os quatro cartões legados |
| `5-cartoes-research/cartoes.test.mjs`, `_bwp-cartoes-12nov.mjs` | `tests/` | novo |
| `5-cartoes-research/CONTRATO-CARTOES.md` | `docs/` | ler |

## Princípios que não mudaram

Peso nunca é digitado nem sai de IA. Número do texto sempre conferido contra a origem. Diagnóstico
por regra, sem modelo. Nada da call muda a carteira sem clique. Sem Carta Macro publicada, não há
apresentação.
