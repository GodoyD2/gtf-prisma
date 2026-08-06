# PRISMA · GTF Capital

Painel de carteiras da GTF. Cadastra carteiras, guarda todo o histórico de
transações, calcula rentabilidade, proventos e compara com benchmark.

Um prisma separa o que chega inteiro. É o que o painel faz com o retorno de uma
carteira: quanto veio de preço, quanto veio de provento, quanto veio de câmbio,
e quanto sobra depois de descontar o benchmark.

## Rodar

```bash
npm run dev
```

Abre em http://localhost:5173. Sem build, sem dependência, sem `npm install`.

Para ver funcionando com dados de verdade antes de cadastrar qualquer coisa:

```bash
node scripts/exemplo.mjs && npm run cotahist
```

## As três fontes de dados

O painel cruza três fontes porque nenhuma sozinha resolve.

| | fonte | serve para | limite |
|---|---|---|---|
| **Cotação** | brapi.dev | preço do dia, busca de ativo, proventos anunciados | token obrigatório; plano gratuito: 15.000 req/mês, **1 ticker por requisição**, histórico de **3 meses** |
| **Histórico** | B3 COTAHIST | fechamento de todos os pregões, anos de série | só ações, units, ETFs de renda variável e FIIs |
| **Macro** | Banco Central (SGS) | CDI, Selic, IPCA, IGP-M, poupança, dólar | público, sem token, sem limite |

### Token da brapi

Pegue em [brapi.dev/dashboard](https://brapi.dev/dashboard), abra `.env.local` na
raiz do projeto e preencha:

```
BRAPI_TOKEN=seu_token_aqui
```

Reinicie o servidor. O token fica **só no servidor**: o navegador chama
`/api/brapi` e quem coloca o `Authorization: Bearer` é o `server.js`. Nunca
coloque o token no código nem no front.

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

**Conferido contra o histórico oficial das planilhas** (`conferir-gtf.mjs`). Nos
BDR's o acumulado fecha em +26,12% contra +25,85% publicado, com 14 dos 16
períodos dentro de 0,2pp.

Uma diferença é de método, não de erro: **a planilha da GTF mede só variação de
preço; o Prisma mede retorno total, com dividendo e JCP**. Isso está provado:
rodando `importar-gtf.mjs --sem-proventos`, cinco períodos da Dividendos batem
casa a casa com o publicado (Jun/26 +2,90% contra +2,90%, Jul/26 +2,12% contra
+2,12%), inclusive períodos em que houve provento. Com provento a carteira de
Dividendos acumula 23,54% no lugar dos 20,62% publicados, e o número certo é o
maior: o dinheiro entrou de verdade.

O que sobra de divergência em alguns períodos isolados vem de alteração de
composição feita fora do rebalanceamento mensal, que o PDF do mês não mostra.

Três coisas que o importador resolve sozinho e que quebrariam a conta:

- **Evento societário.** O COTAHIST dá preço bruto, sem ajuste. O C2RW34 fez 4:1
  em 02/07/2026 e sem tratar isso os BDR's "perdiam" 4 pontos que não perderam.
  Salto acima de 25% num pregão com razão redonda (2:1, 4:1, 1:10) vira
  transação de desdobramento. Razão que não é redonda fica como movimento de
  mercado e sai avisada no log, para conferência.
- **ETF de renda fixa.** LFTS11 e afins não existem na série de ações da B3 e a
  brapi quase não tem histórico deles. Como são só acúmulo de taxa, a série é
  reconstruída a partir da Selic do Banco Central. Sem isso o peso deles sumiria
  e a carteira começaria descapitalizada.
- **Ticker quebrado no PDF.** A fonte do PDF injeta espaço de kerning no meio do
  código (`LIL Y34`) e do percentual (`7 ,5%`). O parser remonta.

Para cobrir desde a criação de cada carteira é preciso um PDF por
rebalanceamento. Cada rodada do `gtf_composicoes.py` soma ao que já existe em
`dados/gtf-composicoes.json`, então dá para ir completando aos poucos.

## Importar transações

**Transações → Importar** aceita CSV ou colagem de planilha, com ponto e
vírgula, vírgula ou tabulação. Colunas reconhecidas: `data`, `tipo`, `ativo`,
`quantidade`, `preco`, `taxas`, `total`, `natureza`, `obs`. Tipos aceitos:
compra, venda, provento, bonificação, desdobramento, grupamento, subscrição e
amortização.

**Proventos → Buscar anunciados** consulta a brapi, cruza cada anúncio com a
quantidade que a carteira tinha na data com e propõe os lançamentos que faltam.
Confira antes de aceitar: a brapi nem sempre traz o IR do JCP descontado.
