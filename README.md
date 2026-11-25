# PRISMA · GTF Capital

Painel de carteiras da GTF. Cadastra carteiras, guarda todo o histórico de
transações, calcula rentabilidade, proventos e compara com benchmark.

Um prisma separa o que chega inteiro. É o que o painel faz com o retorno de uma
carteira: quanto veio de preço, quanto veio de provento, quanto veio de câmbio,
e quanto sobra depois de descontar o benchmark.

## Perdeu o Mac? Recuperar num Mac novo

O roteiro completo está em [scripts/RECUPERACAO.md](scripts/RECUPERACAO.md): o que existe fora do Mac
(GitHub, Drive, Supabase, Vercel), as chaves que ficam no gerenciador de senhas e o passo a passo.
Em resumo: `git clone` para `~/gtf-prisma`, criar o `.env.local` e rodar `bash scripts/instalar-mac.sh`.
Uma cópia do roteiro também fica na pasta `Prisma-backup` do Meu Drive, como `COMO-RECUPERAR.md`.

## Rodar

```bash
npm run dev
```

Abre em http://localhost:5173. Sem build, sem dependência, sem `npm install`.

Para ver funcionando com dados de verdade antes de cadastrar qualquer coisa:

```bash
node scripts/exemplo.mjs && npm run cotahist
```

## As fontes de dados

O painel cruza várias fontes porque nenhuma sozinha resolve.

| | fonte | serve para | limite |
|---|---|---|---|
| **Cotação** | brapi.dev | preço do dia, busca de ativo, proventos anunciados | token obrigatório; plano gratuito: 15.000 req/mês, **1 ticker por requisição**, histórico de **3 meses** |
| **Histórico** | B3 COTAHIST | fechamento de todos os pregões, anos de série | só ações, units, ETFs de renda variável e FIIs |
| **Macro** | Banco Central (SGS) | CDI, Selic, IPCA, IGP-M, poupança, dólar | público, sem token, sem limite |
| **Evento societário** | B3, empresas listadas | desdobramento, grupamento e bonificação, com data e fator | público; corta o IP depois de algumas centenas de consultas |
| **Provento** | Fundamentus | dividendo e JCP por ação, por data com | página HTML em ISO-8859-1, sem contrato de API |
| **Fundos** | CVM, informe diário | cota diária de fundo de ações, para comparar com carteira | público; arquivos em ISO-8859-1 e ~700 MB para baixar a série toda |

### Token da brapi

Pegue em [brapi.dev/dashboard](https://brapi.dev/dashboard), abra `.env.local` na
raiz do projeto e preencha:

```
BRAPI_TOKEN=seu_token_aqui
```

Reinicie o servidor. O token fica **só no servidor**: o navegador chama
`/api/brapi` e quem coloca o `Authorization: Bearer` é o `server.js`. Nunca
coloque o token no código nem no front.

A cota da brapi é por token e acaba no meio do mês. Para não ter que trocar a
variável na mão quando isso acontece, dá para cadastrar reservas:

```
BRAPI_TOKEN=principal
BRAPI_TOKEN_2=reserva
BRAPI_TOKEN_3=outra_reserva
```

Quando a brapi recusa por cota ou permissão (401, 402, 403, 429, ou mensagem
falando em cota), o proxy marca aquele token e passa para o próximo da lista, na
mesma requisição. O token queimado fica de molho meia hora e depois volta a ser
testado, caso a recusa tenha sido passageira. Erro de parâmetro não queima token
nenhum: repetir com a reserva só gastaria a cota dela à toa. Vale até
`BRAPI_TOKEN_5`, e o mesmo mecanismo serve o `scripts/renda-fixa.mjs`.

Sem token o painel continua funcionando: os ativos são marcados pelo último
fechamento do COTAHIST em vez do preço ao vivo, e o aviso no topo do Resumo diz
de que dia é o preço.

### Histórico completo

O plano gratuito da brapi entrega 3 meses. Para anos:

```bash
npm run cotahist              # últimos 6 anos, tickers das carteiras + benchmarks
node scripts/cotahist.mjs 2019 2026
node scripts/cotahist.mjs --tickers=PETR4,VALE3
```

Baixa a série histórica oficial da B3 (`COTAHIST_A<ano>.ZIP`, ~70 MB por ano),
extrai só os tickers que interessam e grava em `cache/cotahist.json`. Pública,
sem cadastro, sem limite de requisição. Rode de novo quando entrar ticker novo
na carteira. Preço passado é imutável: baixa uma vez, fica guardado.

### Base do simulador

O simulador de carteiras usa uma base própria e mais ampla, em
`cache/simulador-*.json`. Atualize nesta ordem, que é a de dependência:

```bash
npm run cotahist:simulador && npm run eventos:simulador && npm run proventos && npm run cdi && npm run fundos:simulador
```

O universo são os papéis que dá para negociar de verdade hoje: presença em pelo
menos 70% dos últimos 250 pregões **e** giro mediano de R$ 100 mil por dia. Os
dois critérios são necessários. Só presença deixa entrar BDR não patrocinada,
que tem cotação todo pregão e gira R$ 23 mil. E o critério antigo, total de
pregões, punia quem trocou de ticker: o BHIA3 gira R$ 9 milhões por dia e ficava
de fora por só existir com esse nome desde 2023.

O `eventos:simulador` pode sair com erro dizendo que faltaram empresas. É a B3
cortando o IP depois de algumas centenas de consultas. O que já veio fica
gravado; espere alguns minutos e rode de novo até completar.

O `fundos:simulador` baixa ~700 MB de informe diário da CVM na primeira vez e
guarda os ZIPs em `cache/`, então rodar de novo é rápido. Ele depende do `unzip`
do sistema, que já vem no macOS.

### Empresa que trocou de ticker

Quando uma empresa muda de nome, a B3 dá um ticker novo e a série recomeça do
zero. A **AXIA3** tinha 184 pregões porque a Eletrobras virou Axia Energia em
novembro de 2025, e um estudo de cinco anos perdia a empresa inteira.

A base emenda o histórico do ticker antigo no novo. Hoje isso vale para AXIA3
(ex-ELET3), EMBJ3 (ex-EMBR3), NATU3 (ex-NTCO3), MOTV3 (ex-CCRO3), ISAE4 e ISAE3
(ex-TRPL4 e TRPL3), MBRF3 (ex-MRFG3), AZZA3 (ex-ARZZ3), BRAV3 (ex-RRRP3), AUAU3
(ex-PETZ3), BHIA3 (ex-VIIA3), ALOS3 (ex-ALSO3) e SAUD3 (ex-ODPV3). O simulador
avisa na tela quando um papel da carteira tem histórico emendado.

Coincidir a data não basta para entrar na lista: a NEOE3 parou de negociar no
mesmo pregão que a ODPV3 e casaria com a SAUD3 por adjacência, mas a razão de
preço na junção (0,471 contra 1,061) mostra que não é a mesma ação.

Em incorporação, o histórico é o da **incorporadora**: MBRF3 carrega a Marfrig,
que incorporou a BRF, e não a soma das duas.

A lista é mantida à mão em `scripts/simulador-cotahist.mjs`. Se aparecer uma
troca nova, é lá que se acrescenta.

### Renda fixa na carteira

Digite **`RENDAFIXA`** como ativo para alocar em pós-fixado. Ele usa a série do
CDI do Banco Central e serve de proxy para os ETFs de LFT (LFTS11, POSB11,
LFTB11), que **não existem no COTAHIST**: a B3 publica ETF de renda fixa fora da
série de ações.

Não desconta a taxa do ETF, de cerca de 0,20% ao ano, e ignora o resíduo entre a
LFT e o CDI. A tela avisa isso quando o ativo está na carteira.

Vale sobretudo no otimizador: sem um ativo de risco baixo, ele é obrigado a
ficar 100% em bolsa. Com 30% de pós-fixado disponível, a mínima variância
derrubou a volatilidade da carteira de dividendos de 19,6% para 12,6%.

IMAB11 e IRFM11 (IPCA+ e prefixado) continuam de fora: seguem outros índices e
precisariam de outra fonte de dados.

### Otimizar pesos

O simulador propõe pesos por três objetivos: máximo Sharpe, mínima variância e
máximo retorno, respeitando um mínimo e um máximo por ativo.

**Toda otimização vem com um teste fora da amostra do lado**, e vale entender
por quê. Otimizar peso em cima do passado é o jeito mais confiável de produzir
uma carteira que parece brilhante no gráfico e decepciona depois. Treinando na
carteira de dividendos sintéticos em 2021-2023 e medindo em 2024-2026, o máximo
Sharpe subiu de 0,80 para **1,08** dentro da amostra e caiu para **0,58** fora,
abaixo da carteira original sem otimização nenhuma. A mínima variância fez o
oposto: pior número dentro, melhor fora.

A coluna "dentro" mede o quanto o otimizador decorou o período. A coluna "fora"
é a única que diz alguma coisa sobre o futuro.

**Travar um peso.** O cadeado ao lado de cada ativo fixa aquele percentual: a
otimização não mexe nele e redistribui só o que sobra. Serve para "quero 10% de
ITUB4 de todo jeito, ajuste o resto". O piso e o teto passam a valer apenas para
os ativos livres, e a tela recusa combinação impossível em vez de devolver
número torto.

**Período.** Atalhos de 3M, 6M, 1A, 2A, 3A, 5A e Tudo, mais "Escolher" para um
intervalo livre com data de início e de fim. O mesmo seletor aparece acima do
gráfico, porque é olhando a curva que dá vontade de encurtar a janela. Em
janelas curtas o otimizador recusa: abaixo de 120 pregões a covariância não se
sustenta.

**Comparar com as carteiras da GTF.** As carteiras cadastradas entram como linha
de referência no gráfico, usando a rentabilidade real delas, time-weighted, das
transações. Elas não são simuláveis por peso: têm aporte e resgate no meio, e o
time-weighted é justamente o número comparável com uma carteira de pesos fixos.

Elas quase sempre são mais novas que a janela simulada, e por isso o nome na
legenda leva a data de estreia: "Dividendos (desde 06/2025)". Sem isso, a
legenda mostraria +155% ao lado de +19% como se fossem o mesmo período.

## Benchmarks

Índice de bolsa não tem série histórica gratuita e longa. ETF que replica o
índice tem: negocia na B3, entra no COTAHIST e cobre anos. Por isso o Ibovespa
aqui é o BOVA11, o small caps é o SMAL11, e assim por diante. A diferença de
tracking é pequena e o histórico é real.

| grupo | disponíveis |
|---|---|
| Bolsa | Ibovespa (BOVA11), IBrX-50 (PIBB11), Small Caps (SMAL11), IDIV (DIVO11), IFIX (XFIX11) |
| Exterior | S&P 500 em reais (IVVB11), Nasdaq 100 (NASD11), Ouro (GOLD11), Dólar (BCB) |
| Renda fixa | CDI, Selic, Poupança (BCB), IMA-B (IMAB11), IRF-M (IRFM11) |
| Inflação | IPCA, IGP-M (BCB) |
| Meta | IPCA + X% a.a., CDI + X% a.a., X% do CDI — spread configurável |

Dá para sobrepor quantos quiser no gráfico e ligar/desligar clicando na legenda.
Configuração por carteira em **Rentabilidade → Benchmarks**, e o padrão de
carteira nova em **Ajustes**.

ETF de renda fixa (IMAB11, IRFM11, LFTS11) **não** entra na série de ações do
COTAHIST — a B3 publica em arquivo separado. Esses dois dependem da brapi e no
plano gratuito trazem só 3 meses.

## Como as contas são feitas

**Preço médio** é média ponderada, padrão brasileiro. Custos entram no preço
médio na compra e reduzem o resultado na venda. Venda não altera o preço médio.
Desdobramento e grupamento mexem na quantidade e no PM, não no custo total.

**Fluxo de caixa** é o capital líquido que saiu do bolso: `compras − vendas −
proventos`. **Rendimento bruto** é `patrimônio − fluxo de caixa`.

**Rentabilidade** é time-weighted (TWR), calculada dia a dia:

```
retorno_t = (patrimônio_t + saídas_t) / (patrimônio_t-1 + entradas_t) − 1
```

Compras entram no denominador, vendas e proventos voltam no numerador. É o único
jeito honesto de comparar com benchmark: neutraliza o efeito de aporte e resgate.
Por isso o número de "Retorno no período" é diferente de "Retorno sobre o
capital" — o segundo é simplesmente lucro dividido por capital investido.

**TIR anualizada** é o retorno do dinheiro (XIRR), considerando quando cada
aporte entrou. Serve para responder "quanto rendeu ao ano", que o TWR não
responde.

**Indicadores** usam base 252 pregões e o CDI como livre de risco: volatilidade,
Sharpe, Sortino, beta, alfa de Jensen, Treynor, tracking error, information
ratio, correlação, % do CDI e drawdown.

O patrimônio considera só os ativos. Não há saldo em caixa: dinheiro parado não
entra na conta.

## Estrutura

```
server.js              servidor local: estático + as mesmas rotas /api que a Vercel
api/_core.js           núcleo compartilhado (brapi, BCB, cache, persistência)
api/*.js               Functions da Vercel, casca fina em volta do _core
scripts/cotahist.mjs   importador da série histórica da B3
scripts/exemplo.mjs    carteira de teste
app/js/engine.js       razão, preço médio, posições, série patrimonial
app/js/metrics.js      TWR, XIRR, volatilidade, Sharpe, beta, drawdown
app/js/benchmarks.js   catálogo e normalização das séries de referência
app/js/charts.js       gráficos em SVG, escritos à mão
app/js/views/          uma tela por arquivo
data/db.json           a base (não vai pro git — exporte backup pelos Ajustes)
cache/                 COTAHIST e séries do BCB (reconstrutível)
```

## Onde os dados ficam

### Gerador de carteiras e Top Picks

O menu **Gerador de carteiras** (`#/gerador`) reúne a ferramenta antes hospedada
em The Link · Carteiras: recomendações, teses, classificação setorial, preferência
por setor/segmento, limites, carteira anterior e proposta, PDF, PPTX e painéis de
clientes. **Ajustes**, dentro do gerador, abre recomendações, universo e parâmetros.

O Stock picking usa o login e a navegação do Prisma. `app/js/views/gerador.js`
monta os módulos de `app/gerador/` no DOM da aplicação, sem iframe. O CSS fica
limitado a `.stock-picking` e `.sp-cliente`; a identidade dos documentos é
preservada. Os endereços antigos do módulo redirecionam para as rotas nativas.

A entrada é **Stock picking**, com um resumo dos setores em duas colunas. Cada
setor abre uma lista compacta com ordem e elegibilidade para Top Picks. Tese,
argumentos, DY e potencial de alta são editados no diálogo da ação; busca e filtro
setorial permitem encontrar um papel sem percorrer a lista completa. A prioridade das ações dentro do setor e dos
setores/segmentos pode ser alterada por arraste ou pelos botões ↑/↓. Os argumentos
selecionados acompanham os Top Picks; cada proposta pode editar seu próprio texto
pela opção **Editar argumentos**, recolhida por padrão na montagem.
A aba **Montagem** permite aplicar pesos setoriais mantendo a proporção entre as
ações de cada setor e mostra a validação dos limites. O botão **Gerar PDF da
carteira** fica no topo da montagem, ao lado de **Salvar carteira**. Apresentações
PPTX e escolha da capa ficam em **Apresentações e capa**. Links antigos de
Documentos abrem Montagem. **Clientes**, **Carteiras da casa**, **Regras** e
**Universo** permanecem em abas.

**Carteiras da casa** lê a mesma base, cotações e consolidação de **Carteiras**,
incluindo nomes, ativos e pesos atuais. Não usa a cópia antiga de modelos mensais.
É possível usar uma carteira inteira ou combinar participações somando 100%;
ativos repetidos são consolidados e o arredondamento preserva o total. A composição
fica recolhida por padrão. Alterações na base atualizam essa visão, e propostas
geradas continuam editáveis sem modificar as posições da carteira de origem.
Pesos setoriais são alterações da proposta, não da configuração compartilhada.

**Carregar posições** traz uma posição atual do Prisma para uma nova proposta,
sem alterar o razão. **Simular no Prisma** leva os tickers e percentuais para o
Simulador; exige pesos somando 100% e ativos com ticker. Posições de renda fixa
com nome livre continuam no gerador e nas exportações.

A API autenticada `/api/gerador` persiste em registros `gerador:*` da tabela
`sx_base`: configuração, cada proposta e cada cliente com histórico. Esses
registros são independentes de `default` e das trade ideas. O registro legado de
carteiras da casa é preservado no backup, mas a tela usa a base principal do Prisma.
Gravações usam o carimbo lido anteriormente, comparado no mesmo PATCH: uma aba
desatualizada recebe 409, preserva seu rascunho e pede recarregamento.
No ambiente local sem banco, o arquivo é `data/gerador.json`. Dados e backups
nunca são publicados como arquivos estáticos ou incluídos no git.

**Salvar carteira** grava a proposta para a equipe. **Exportar rascunho** baixa
o trabalho aberto; **Backup completo** inclui também propostas salvas, parâmetros,
recomendações, clientes e históricos. Contas e senhas antigas não são copiadas:
o acesso ao módulo é pelo login do Prisma.

A migração inicial usa snapshots privados de `shared_config`, `portfolios`,
clientes e carteiras da casa. `scripts/migrar-gerador.mjs --snapshot=<pasta>`
prepara o arquivo local; acrescente `--publicar` para criar os registros ausentes
no banco e conferir cada payload após a gravação. Execuções posteriores preservam
registros já existentes. A base antiga e o razão do Prisma não são sobrescritos.

Validação de autenticação, persistência e concorrência:
`node --test tests/gerador*.test.mjs`.

Local: arquivo `data/db.json`, gravado de forma atômica a cada mudança. Não vai
para o git. Exporte backup em **Ajustes → Exportar backup**.

Na Vercel, sem Supabase configurado não há onde gravar no servidor e o app cai
para o `localStorage` do navegador, avisando na tela. Para a base ficar no
servidor, crie a tabela e configure as variáveis:

```sql
create table sx_base (
  id text primary key,
  payload jsonb not null,
  atualizado_em timestamptz default now()
);
alter table sx_base enable row level security;
-- sem policy: só a service_role lê e escreve
```

```bash
vercel env add SUPABASE_URL
vercel env add SUPABASE_SERVICE_ROLE_KEY
vercel env add BRAPI_TOKEN
vercel env add BRAPI_TOKEN_2   # opcional, reserva para quando a cota acabar
```

Nunca cole chave no chat nem no código.

## Deploy

```bash
vercel --prod
```

`vercel.json` já mapeia `api/*.js` como Functions. O front é estático.

Uma coisa muda em produção: o `cache/cotahist.json` fica no repositório local e
não é enviado (está no `.gitignore`). Para ter histórico longo no ar, tire
`cache/cotahist.json` do `.gitignore` e comite o arquivo — ele tem uns poucos MB
quando filtrado pelos tickers das carteiras.

## Carteiras recomendadas da GTF

As carteiras Dividendos, Agressiva e BDR's não são um extrato: são definidas por
**peso**, com rebalanceamento periódico e patrimônio simulado de R$ 100.000. Não
existe compra e venda registrada em lugar nenhum. Para o Prisma calcular a
rentabilidade a partir do razão, as transações são reconstruídas:

```bash
python3 scripts/gtf_composicoes.py ~/Downloads/BDRs ~/Downloads/Dividendos ~/Downloads/Agressiva
node scripts/cotahist.mjs 2025 2026 --tickers=...   # preços da B3
python3 scripts/proventos.py                        # dividendos e JCP
node scripts/importar-gtf.mjs                       # composição -> transações
node scripts/conferir-gtf.mjs                       # confere com o publicado
node scripts/importar-gtf.mjs --limpar              # desfaz
```

Os PDFs mensais podem chegar aos poucos: cada rodada soma ao que já está em
`dados/gtf-composicoes.json`. Nome de arquivo varia bastante ("GTF Capital",
"The Link Investimentos", data `05.01.26`) e o parser aguenta; quando não há
data no nome, ele lê a data do rebalanceamento de dentro do PDF.

Em cada rebalanceamento o importador calcula a quantidade alvo de cada papel
(`peso × patrimônio ÷ fechamento do dia`) e lança a diferença contra a posição
anterior como compra ou venda. Nada de número pronto: o Prisma calcula tudo.

**Conferido contra o histórico oficial das planilhas** (`node scripts/conferir-gtf.mjs`).
A conferência foi feita em três camadas, em 07/08/2026:

1. **Preço.** A aba Composição das planilhas traz o preço base de cada papel no
   rebalanceamento. Os **45 preços batem ao centavo** com o fechamento da B3 que
   o Prisma usa. A fonte de preço está descartada como causa de divergência.
2. **Composição.** A extração dos PDFs foi conferida linha a linha contra o
   documento de origem. Confere.
3. **Método.** A planilha mede **só variação de preço**. Está provado: em
   nov/2025 a Dividendos recebeu R$ 2.533 de provento (2,3% da carteira) e ainda
   assim o cálculo sem provento reproduz o número publicado com **0,00pp** de
   diferença. Rodando `importar-gtf.mjs --sem-proventos`, 6 dos 14 períodos da
   Dividendos e 7 dos 14 da Agressiva batem em 0,00pp.

O Prisma mede **retorno total**, que inclui dividendo e JCP, e por isso lê acima
do publicado. É o número certo: o dinheiro entrou.

### O que ainda não fecha, e por quê

As planilhas têm **5 períodos em que discordam de si mesmas**: a coluna de
retorno do período não fecha com a variação da coluna de acumulado. A
conferência aponta cada um. Um exemplo: na Dividendos, abr/2026 aparece como
-5,41% na coluna mensal, mas o acumulado salta de 31,10% para 23,54%, o que
implica -5,77%. O Prisma calcula -5,72%, ou seja, concorda com o acumulado.

A planilha dos **BDR's é a única internamente coerente**, e é justamente a que o
Prisma reproduz melhor: +26,12% contra +25,85%, com 13 dos 16 períodos dentro de
0,1pp.

Nos demais períodos divergentes a causa mais provável é alteração de composição
feita fora do rebalanceamento, que o PDF do mês não registra. Foi descartado que
seja fronteira de data: nenhuma data final alternativa reproduz os números de
forma consistente.

## Importar transações

**Transações → Importar** aceita CSV ou colagem de planilha, com ponto e
vírgula, vírgula ou tabulação. Colunas reconhecidas: `data`, `tipo`, `ativo`,
`quantidade`, `preco`, `taxas`, `total`, `natureza`, `obs`. Tipos aceitos:
compra, venda, provento, bonificação, desdobramento, grupamento, subscrição e
amortização.

**Proventos → Buscar anunciados** consulta a brapi, cruza cada anúncio com a
quantidade que a carteira tinha na data com e propõe os lançamentos que faltam.
Confira antes de aceitar: a brapi nem sempre traz o IR do JCP descontado.

## Notícias no Prisma

A aba **Notícias** (`#/noticias`) reúne blue chips e as carteiras da casa. Os
ativos das carteiras vêm das posições abertas calculadas pelo mesmo motor de
Carteiras; compras e vendas atualizam a seleção sem importar PDFs ou manter
outro cadastro. Blue chips tem uma lista inicial editável, compartilhada pela equipe.

O fluxo é escolher o grupo e período, gerar, revisar e copiar para WhatsApp.
São até seis headlines, em português simples, com até 12 palavras e 90 caracteres,
sem parágrafos de resumo. Links e veículos vêm da coleta; a IA só escolhe o
candidato e escreve a headline. A prova literal da menção à empresa é conferida
no servidor. Notícias fora do período ou com data futura são descartadas.

A integração usa a Responses API com **`gpt-5.6-terra`**, raciocínio baixo,
saída estruturada e `store:false`. **OPENAI_API_KEY permanece vazia por solicitação
do usuário.** Sem ela, geração manual fica indisponível e a rotina automática
retorna pendência sem chamar a OpenAI. Para ativar, configure essa variável na
produção da Vercel e publique novamente. A chave nunca vai para o navegador.
Referência: https://developers.openai.com/api/docs/models/gpt-5.6-terra

O cron de `vercel.json` chama `/api/noticias?acao=cron` às 10h UTC, 7h de Brasília,
nos dias úteis, autenticado por `CRON_SECRET`. A rotina inclui blue chips e todas
as carteiras com posições abertas. Segunda-feira cobre 78h, demais dias 30h.
A tela permite ampliar para sete dias. Falhas de coleta/modelo não apagam uma
edição anterior; lock por grupo evita gerações concorrentes, e edição do texto
usa versão para evitar sobrescrever outra sessão.

Configuração e novas edições ficam em registros `noticias:*` da tabela `sx_base`,
separados da base de carteiras. No ambiente local usa `data/noticias.json` (ou
`PRISMA_NOTICIAS_ARQUIVO` para testes isolados). A consulta, geração, lista de blue
chips e edição da mensagem exigem o login do Prisma. Mensagens podem ser copiadas,
baixadas como texto ou ajustadas antes do compartilhamento. A tela não envia
mensagens automaticamente a nenhum contato.

O coletor e o mapa de BDRs foram adaptados do projeto `gtf-noticias-carteiras`.
O site antigo e seu histórico não foram apagados; a nova aba armazena suas próprias
edições. Não há dependência das chaves Anthropic nem da senha do site antigo.

Validação: `node --test tests/noticias.test.mjs`. Os testes cobrem sincronização
de posições, limites da headline, prova por empresa, links, estrutura da chamada
Terra, falha das fontes, datas, concorrência e autenticação. A chamada real à IA
somente pode ser verificada após cadastrar a chave.

### Assessoria patrimonial e pesquisa sincronizada

`#/gerador` abre a assessoria em quatro etapas: cliente, patrimônio atual,
nova alocação e apresentação. As propostas preservam seus campos anteriores.
Renda fixa e outros ativos podem ser cadastrados manualmente com instituição,
carteira, emissor, taxa, vencimento e liquidez. Na realocação parcial, transferências
não liberam caixa; vendas, resgates e reduções alimentam as origens dos recursos.
PDF e PPTX usam o mesmo modelo editorial em `app/gerador/proposta.js`.

`node scripts/sincronizar-sellside.mjs` atualiza o acervo usando o Drive Desktop.
O processo cria somente arquivos locais em `cache/sellside-sync`, extrai PDFs
com PDFKit, reaproveita textos existentes e publica `research:acervo` na tabela
privada `sx_base`. Não modifica o Drive e não precisa republicar o site.
Requer macOS, Swift/PDFKit, Drive sincronizando e as variáveis Supabase já
configuradas no `.env.local`. Roda todo dia às 7h pelo launchd
(`com.gtf.prisma-sellside`, log em `~/Library/Logs/prisma-sellside.log`); Mac e Drive
precisam estar funcionando. O último índice continua
acessível durante indisponibilidade. PDFs sem texto legível ficam pendentes.
`PRISMA_SYNC_LOTE` controla o lote (padrão 500); `PRISMA_SELLSIDE_PASTA` permite
informar uma pasta de origem diferente. Nunca exponha a chave de serviço.
