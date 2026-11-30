# Cartões e Carta Macro publicados pela The Link Research (Passo 5)

**Versão:** 1.0 · 12/11/2026 · aprovada por Felipe Corleta
**Decisão de origem (12/11/2026):** a Carta Macro e as carteiras recomendadas passam a ser produzidas
pela **The Link Research**, research independente do grupo, e distribuídas **exclusivamente pela
Brazil Wealth**. O Prisma deixa de ter o conteúdo dos cartões no código: ele **acha** a versão
publicada e a usa. O conteúdo atual dos cartões fica como está até a próxima publicação do Research.

**Arquivos desta pasta**

| Arquivo | O que é |
|---|---|
| `CONTRATO-CARTOES.md` | este documento |
| `cartoes.js` | módulo puro: lê o cartão publicado, confere, escolhe a versão da data e devolve as estruturas que `_bwp-analise.js` já usa |
| `cartoes.test.mjs` | 6 testes; todos passam (`node --test cartoes.test.mjs`) |
| `publicacoes/*@2.0-legado.md` | os quatro cartões de hoje no formato publicado, **com o conteúdo idêntico** ao `_bwp-cartoes.js` (o teste 2 confere item a item) |
| `migrar_cartoes.mjs` | o script que fez a migração |
| `_bwp-cartoes-12nov.mjs` | cópia do arquivo do Prisma de 12/11, usada só pelo teste de migração |

---

## 1. Quem decide o quê

| Conteúdo | Autor | Onde mora no Prisma |
|---|---|---|
| Carta Macro: tese, scores, projeções, grades condicionadas | **The Link Research** | edição da carta (Passo 3) |
| Cartões de universo: ações, FIIs, offshore, emissores bancários | **The Link Research** | publicações (§2) |
| Política de alocação por perfil (SAA), gatilhos, precedência, motor, taxa | **Brazil Wealth** | regras da casa (Passos 1, 2 e 4) |
| Proposta ao cliente, suitability, recomendação final | **Brazil Wealth** | proposta |

A régua de corte: **visão de mercado e seleção de ativos são do Research; adequação ao cliente é
da BW.** A BW não edita conteúdo do Research. Se discordar, o caminho é pedir nova publicação.
Na hierarquia do cartão 00, Research é N2 (carta) e N3 (cartões); BW é N4 (regras).

## 2. Onde o Prisma acha

1. **Área nova `research`** no Prisma, separada da `bw`. Quem é do Research publica; quem é da BW
   só lê. Mesmo padrão de permissão das áreas atuais (fechada; administrador libera em Acessos).
2. **Publicar cartão:** tela `#/research/publicacoes`, botão "Publicar cartão", upload do `.md`.
   O Prisma roda `conferirCartao`; com problema, recusa e mostra a lista; sem problema, grava
   `research:cartao:<card_id>:<versao>`. Publicação é **imutável**: correção é versão nova.
3. **Carta Macro:** o gerador do Passo 3 passa a morar na área `research`. Publicar a carta grava
   também o Context Pack como publicação `macro-vigente@AAAA-MM` (mesma regra: imutável, conferido
   por `conferirContextPack`).
4. **Na proposta:** `cartoesNaData(publicacoes, dataBase)` escolhe, por cartão, a versão aceita de
   maior `publicado_em` **até a data da análise**. Refazer uma proposta antiga usa o que valia no
   dia dela. `universoParaAnalise()` entrega as listas no formato que `_bwp-analise.js` já usa.
5. A tela da proposta mostra, no "Detalhe técnico para a mesa", qual versão de cada cartão entrou,
   o autor e a situação de vigência.

## 3. Formato do cartão publicado

Markdown com **front-matter** e **um bloco ```json com os dados**. O texto em volta (tese, anti-vieses,
narrativa) é livre e serve à leitura humana; o Prisma usa só o front-matter e o JSON.

**Front-matter obrigatório**

| Campo | Exemplo | Regra |
|---|---|---|
| `card_id` | `fiis-recomendados` | um de: `acoes-conservadoras`, `fiis-recomendados`, `offshore`, `emissores-bancarios` |
| `versao` | `3.0` | nova a cada publicação |
| `data_corte` | `2026-09-30` | data dos dados, AAAA-MM-DD |
| `vigencia_ate` | `2027-01-31` | não pode ser anterior à data de corte |
| `cadencia` | `trimestral` | mensal, trimestral ou semestral |
| `autor` | `The Link Research` | |
| `responsavel` | nome do analista responsável | |
| `publicado_em` | `2026-11-13` | data em que passa a valer |

**JSON por tipo**

| `card_id` | Campos | Conferência |
|---|---|---|
| `acoes-conservadoras` | `acoes[{ ticker, empresa, setor, peso }]`, `mandato{ capPorAcao, capPorSetor, minimo, maximo }` | pesos somam 100; nenhum ticker repetido; peso ≤ cap por ação; setor ≤ cap por setor; número de ações dentro de mínimo e máximo |
| `fiis-recomendados` | `gestoras[]`, `fiis[{ ticker, gestora, sleeve, subclasse, peso, soQualificado? }]`, `filtro{ plMinimoMM, volumeMinimoMM, historicoMinimoMeses, concentracaoDevedorMax }`, `mandato{ capPorFii, capPorGestora, minimo, maximo }` | pesos somam 100; gestora de cada FII está na lista de elegíveis; sub-classe preenchida (uma das seis ou `[A CONFIRMAR]`); caps e contagem |
| `offshore` | `universo[]`, `substitutos{ tickerUS: tickerUCITS \| null }`, `estateTax{ isencaoUsd, aliquotaMax }` | todo substituto está no universo; `null` = sem substituto, escalar à mesa |
| `emissores-bancarios` | `tiers[[tier, [nomes]]]`, `fgc{ tetoPorInstituicao }` | tier é 1, 2, 3 ou "sem dados"; nenhum emissor em dois tiers |

## 4. Vigência

**Cartão vencido nunca bloqueia a proposta** (decisão de 17/11/2026). A análise usa a última
versão publicada e a tela mostra um alerta ao consultor:

| Situação na data da análise | Alerta (só na tela e no detalhe técnico para a mesa) |
|---|---|
| Vigente | nenhum |
| Vencido há até 45 dias | atenção: "cartão X vencido há N dias" |
| Vencido há mais de 45 dias | alto: o mesmo texto, em destaque, com "pedir republicação à The Link Research" |
| Ausente (nenhuma publicação) | alto: a proposta não nomeia ativos das classes do cartão, por falta de lista |

O alerta **não é gatilho**: não entra na Dor Primária, não muda severidade de nada e não vai ao
cliente. `universoParaAnalise()` devolve `alertas` e não devolve mais lista de compra suspensa.

## 5. Situação dos cartões hoje

Os quatro cartões têm vigência até 30/09/2026 (`_bwp-cartoes.js`, linhas 13 a 16). Em 17/11 estão
vencidos há 48 dias: a proposta sai normalmente, com o alerta alto. O Research republica quando
quiser; enquanto isso, vale o conteúdo atual.

Na migração, a sub-classe de cada FII foi preenchida pela descrição da estratégia: nove saíram
direto (quatro Papel High Grade, cinco Tijolo) e três ficaram `[A CONFIRMAR]` (KNSC11, BTCI11 e
VCJR11, papel misto ou premium). O Research confirma na primeira publicação.

## 6. Autoria na Carta Macro e nos documentos ao cliente

- Capa e rodapé da carta: autor (The Link Research), analista responsável e "Distribuição exclusiva
  Brazil Wealth". O nome fica num campo das regras (`research.nome`), com o valor
  "The Link Research" (definido em 17/11/2026).
- Nos prompts (Passo 3), "o Comitê" passa a significar o Comitê de Investimentos do Research.
  O texto continua sem primeira pessoa; a voz é a mesma.
- Context Pack e cartões levam `autor` e `responsavel` no front-matter.
- Na apresentação ao cliente, a origem dos cenários e das listas é "The Link Research", e a
  recomendação de alocação é da Brazil Wealth.
- **Conformidade:** a separação entre research (Resolução CVM 20) e consultoria (Resolução CVM 19),
  os avisos obrigatórios no relatório de research e a divulgação de que as duas empresas são do
  mesmo grupo precisam ser validados pelo jurídico antes da primeira publicação.

## 7. O que muda no código do Prisma

| Arquivo | Mudança |
|---|---|
| `api/_bwp-cartoes.js` | Saem as listas (`ACOES_CONSERVADORAS`, `FIIS_RECOMENDADOS`, `TIERS`...) e `CARTOES`. Ficam as funções que recebem a lista como parâmetro (`gestoraElegivel`, `chavesDeGestoras`, `tierDoEmissor`) |
| `api/cartoes.js` (novo) | este módulo |
| `api/_bwp-analise.js` | `analisarCarteira` recebe `universoParaAnalise(cartoesNaData(...))` no lugar das constantes. Sai o `semCompra` e o T-EST-05 vira alerta (§4) |
| `api/_bw-regras.js` e `#/bw-regras` | Saem de `universo.*` as listas de conteúdo do Research (ações, FIIs, gestoras, ETFs, substitutos, bancos por tier, vigências): a BW deixa de editá-las. Ficam as regras da BW |
| `_bw-assistente.js` | O assistente lê os cartões publicados e não pode alterá-los |
| Área `research` | permissões, tela de publicações, gerador da carta movido para lá |
| `5-instrucoes-md/skill-bw-analise-carteira/cards/` | Os quatro cartões de universo saem daqui; a fonte passa a ser a publicação |
