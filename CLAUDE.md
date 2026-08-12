# PRISMA · GTF Capital

Painel de carteiras da GTF Capital: cadastro de carteiras, razão de transações,
rentabilidade time-weighted, proventos e comparação com benchmark.

Leia o `README.md` antes de mexer: ele documenta as fontes de dados, os limites
de cada uma e as convenções de cálculo. Este arquivo cobre só o que um agente
precisa saber para não quebrar nada.

## Stack

HTML/CSS/JavaScript puro com ES modules. **Sem build, sem framework, sem
dependência npm.** `server.js` é um servidor Node de ~130 linhas com zero
dependências que serve o estático e expõe as mesmas rotas `/api/*` que existem
como Functions na Vercel. Se precisar de uma biblioteca, pense duas vezes: o
projeto vive de não ter nenhuma.

## Arquitetura

```
server.js         desenvolvimento: estático + /api/*
api/_core.js      TODA a lógica de servidor mora aqui
api/*.js          Functions da Vercel, casca fina chamando o _core
app/js/main.js    roteador por hash + montagem do contexto de dados
app/js/engine.js  razão, preço médio, posições, série patrimonial diária
app/js/metrics.js TWR, XIRR, volatilidade, Sharpe, beta, drawdown
app/js/views/     uma tela por arquivo, com a mesma interface
api/_simulador.js backtest de carteira por peso (não usa transação)
```

`server.js` e `api/*.js` **não duplicam lógica**: os dois importam `api/_core.js`.
Mudança de comportamento de servidor vai no `_core`, sempre.

### Interface de uma tela

Cada arquivo em `app/js/views/` exporta um objeto:

```js
export default {
  precisaCarteira: true,        // se true, o roteador exige carteira selecionada
  titulo: (ctx, estado) => '',  // HTML da barra de topo, lado esquerdo
  acoes: (ctx, estado) => '',   // HTML da barra de topo, lado direito
  async montar(raiz, ctx, estado) {
    // devolve função (ou array de funções) de limpeza, chamadas na troca de tela
  },
};
```

`ctx` vem de `contextoDe(carteiraId)` no `main.js` e traz tudo pronto:
`consolidado`, `pontos` (série diária), `benchmarks`, `indicadores`, `proventos`,
`cotacoes`, `series`, `taxaInterna`. É cacheado por carteira. **Depois de mexer
em transação ou carteira, chame `invalidarContexto(carteiraId)`** ou a tela
mostra número velho.

## Armadilhas que já morderam

- **`Number(null)` é `0` e `Number.isFinite(0)` é `true`.** Em `store.normalizar`
  isso transformava "sem valor informado" em "valor zero" e zerava a carteira
  inteira. Use `numeroOuNulo()`. Mesma armadilha em qualquer campo opcional
  numérico.
- **SVG de ícone precisa de dimensão explícita.** Um `<use>` sem `width`/`height`
  herda o viewBox e ocupa a tela. Todo lugar que insere ícone precisa de regra
  CSS com tamanho (veja `.btn svg`, `.nav-item svg`, `.busca > svg`).
- **ETF de renda fixa não está no COTAHIST.** IMAB11, IRFM11, LFTS11, POSB11,
  LFTB11, B5P211 e FIXA11 não aparecem em nenhum tipo de mercado, não só no
  TPMERC 010 — a B3 publica renda fixa em arquivo separado. Reverificado em
  11/08/2026 varrendo o arquivo inteiro. Os de renda variável (BOVA11, SMAL11,
  DIVO11, IVVB11, XFIX11, NASD11, GOLD11, PIBB11, BOVV11) estão todos lá. No
  simulador o caso pós-fixado é coberto pelo ticker sintético `RENDAFIXA`.
- **Plano gratuito da brapi aceita 1 ticker por requisição.** `api.cotacoes()`
  tenta o lote primeiro e cai para requisições individuais quando falha. Não
  "otimize" removendo o fallback.
- **Cor da carteira pode colidir com a do benchmark.** A tela de rentabilidade
  reatribui a cor do benchmark quando isso acontece.
- **Cuidado ao alterar `store.js` com o app aberto.** Uma aba rodando código
  antigo regrava `data/db.json` no formato antigo. Recarregue a aba antes de
  validar.
- **O COTAHIST grava compacto e trabalha expandido.** O arquivo é
  `{d:[datas], c:[preços]}`, mas o parser usa mapa `data -> preço`. Copiar o
  compacto direto para o mapa injeta as chaves `"d"` e `"c"` como se fossem
  datas, e elas ordenam depois de qualquer ISO, envenenando o fim de toda série.
  Já aconteceu; por isso a compactação filtra por `/^\d{4}-\d{2}-\d{2}$/`.
- **Preço da B3 não é ajustado por evento societário.** Desdobramento e
  grupamento aparecem como salto de preço. Em carteira reconstruída isso vira
  perda fantasma. `importar-gtf.mjs` detecta razão redonda e lança a transação;
  qualquer salto grande sem razão redonda sai avisado no log em vez de ser
  corrigido no escuro.
- **`.campo` é o embrulho, `.entrada` é o input.** `.campo` é um `div` flex em
  coluna que contém `<label>` + campo. Pôr `class="campo"` no próprio `<input>`
  dá a ele `display:flex`, tira todo o estilo de campo e no Safari o input fica
  impossível de digitar. Já aconteceu no simulador.
- **`fmt.pct()` recebe fração, não ponto percentual.** `pct(0.15)` é "15,00%".
  Passar 15 devolve "1.500,00%". O mesmo vale para os pontos de série: em
  `engine.serieDiaria`, `retorno` e `acumulado` são fração. E `retornosMensais()`
  usa `ponto.retorno`, não `acumulado` — ponto sem `retorno` devolve NaN.
- **brapi: os ranges dependem do plano.** No plano em uso só valem `1d, 5d, 1mo,
  3mo`; `6mo` e `1y` são recusados. Não presuma range longo.
- **Filtro de liquidez por total de pregões pune quem trocou de ticker.** O
  BHIA3 negocia R$ 9 milhões por dia e ficava fora da base do simulador porque
  só existe com esse nome desde 2023 e o corte exigia 900 pregões. A ALOS3, de
  R$ 138 milhões por dia, pelo mesmo motivo. O critério certo é presença na
  janela recente mais volume financeiro mediano: presença sozinha não basta,
  porque BDR não patrocinada tem cotação todo dia e gira R$ 23 mil.
- **A B3 corta o IP depois de algumas centenas de consultas** ao proxy de
  empresas listadas, e devolve erro de rede em vez de 429. Como "falhou" e "não
  tem evento" produzem o mesmo silêncio, uma rodada bloqueada apagou a
  bonificação de 10% do BBDC4 e mudou o retorno do papel em 8 pontos
  percentuais, sem nenhum sinal na tela. Por isso `simulador-eventos.mjs` grava
  a união com a rodada anterior e sai com código de erro se alguma empresa nunca
  respondeu.

## Convenções de código

- Tudo em pt-BR: interface, nomes de função, variáveis, comentários, commits.
- Números por `Intl.NumberFormat('pt-BR')`, sempre via `app/js/fmt.js`.
- Datas ISO (`YYYY-MM-DD`) internamente, `DD/MM/AAAA` na tela.
- Fonte mono (JetBrains Mono) e `font-variant-numeric: tabular-nums` em qualquer
  número de tabela. Alinhamento decimal não é enfeite.
- Cores só das variáveis CSS. Não introduzir cor nova sem necessidade clara.
- Comentário explica **por que**, não o que. Se o código precisa de comentário
  para dizer o que faz, reescreva o código.

## Convenções editoriais

Contexto profissional de assessoria de investimentos:

- **Sem em-dash (—) no texto de interface.** Ponto ou vírgula.
- Sem emoji.
- Tom direto, sem rodeio marketeiro. "Sem cotação de PETR4" e não "Ops! Parece
  que não conseguimos encontrar...".
- Recado operacional (token faltando, preço estimado) vai em filete discreto, não
  em banner gritando.
- Número estimado ou defasado sempre carimbado com a data de onde veio.

## Segurança

- `BRAPI_TOKEN` só no servidor, via `.env.local`. O navegador chama `/api/brapi`.
- Nunca commitar `.env.local`, `data/db.json` ou chave em texto claro.
- Em produção, variável vai por `vercel env add`.
- O proxy da brapi valida o caminho por regex antes de montar a URL. Não
  transformar em proxy aberto.

## Testar

Não há suíte automatizada. Para validar o motor depois de mexer nele, rode o
cálculo em Node contra a carteira de exemplo e confira as identidades:

```bash
node scripts/exemplo.mjs
node --input-type=module -e "
import { consolidar } from './app/js/engine.js';
// patrimônio − fluxo de caixa deve dar exatamente o rendimento
"
```

A conferência que sempre vale: `patrimônio − fluxoCaixa === rendimento`, e
`fluxoCaixa === compras − vendas − proventos`.

## Simulador de carteiras

Tela `simulador`, fora do fluxo de carteira: em vez de partir das transações que
aconteceram, parte de pesos alvo e responde "e se eu mudar esse percentual".

Roda no servidor (`/api/simular`) porque a base é grande. Base própria em
`cache/simulador-*.json`: 646 papéis desde 2020 do COTAHIST, proventos do
Fundamentus, CDI do Banco Central e eventos societários da B3. Atualizar nesta
ordem, que é a de dependência:

```bash
npm run cotahist:simulador && npm run eventos:simulador && npm run proventos && npm run cdi && npm run fundos:simulador
```

Por que base separada do `cache/cotahist.json`: aquele arquivo guarda data como
string em cada ponto, o que é ótimo para 127 papéis e insustentável para
centenas. O do simulador usa calendário global mais índice.

### Evento societário vem da B3, não de palpite

Desdobramento e grupamento aparecem como salto de preço no COTAHIST. Até
2026-08-10 isso era resolvido procurando razão redonda no salto, como ainda faz
o `importar-gtf.mjs`. Medido contra a lista oficial, o palpite **errava mais do
que acertava**: 190 acertos, 186 eventos reais perdidos e 213 inventados.

A lista de verdade está no proxy de empresas listadas da B3, de graça, e é o que
`scripts/simulador-eventos.mjs` coleta. Três coisas que custaram a descobrir:

1. **O `factor` tem unidade diferente por rótulo.** Em `GRUPAMENTO` ele já é o
   multiplicador de quantidade (0,05 = 20 ações viram 1). Em `DESDOBRAMENTO` e
   `BONIFICACAO` é o percentual de ações **novas** (900 = 9 novas por 1, ou seja
   10:1). Isso não está escrito em lugar nenhum da B3.
2. **`RESG TOTAL RV` e `REST CAP ACOES` vêm na mesma lista e não mexem no
   preço.** O da CPLE3 tem fator 100; tratar como evento dividiria a série por
   cem.
3. **A consulta é por empresa, não por papel.** O mesmo desdobramento volta uma
   vez por classe de ação, e evento na mesma data se compõe multiplicando
   (VIVT3: desdobramento 80:1 com grupamento 40:1 dá 0,5, observado 0,4992).

O que a B3 não explica vira **aviso, nunca correção**: 373 dos 646 papéis não
têm ficha no proxy, e adivinhar neles foi o que produziu os 213 inventados.

**O piso de preço é testado no preço bruto, não no ajustado.** O grupamento
200:1 do PDGR3 multiplica os R$ 0,01 por 200 e some com o sintoma, mas o erro de
arredondamento vem junto: vira R$ 1,00 de incerteza sobre R$ 2,00.

### Otimizador de peso (`api/_otimizador.js`)

Três objetivos: máximo Sharpe, mínima variância e máximo retorno, com piso e
teto por ativo. A busca roda num modelo analítico (média e covariância dos
retornos diários) e não no backtest, porque o backtest custa ~2ms e a busca faz
milhares de avaliações. **Os números da tela vêm sempre do backtest de verdade**,
rodado sobre os pesos que a busca escolheu: modelo escolhe, backtest reporta.

**Toda resposta carrega o teste fora da amostra, e isso não é opcional.**
Otimizar peso no passado é o jeito mais confiável de produzir carteira que
parece brilhante e decepciona. Na carteira de dividendos sintéticos, treinando
em 2021-2023 e medindo em 2024-2026:

| objetivo | Sharpe dentro | Sharpe fora |
| --- | --- | --- |
| original, sem otimizar | 0,80 | 0,84 |
| máximo Sharpe, teto 40% | **1,08** | **0,58** |
| máximo Sharpe, teto 20% | 0,98 | 0,76 |
| mínima variância, teto 20% | 0,66 | **0,88** |

A ordem se inverte: o melhor dentro da amostra é o pior fora. Reproduzido em
três carteiras diferentes. Se algum dia alguém quiser "limpar" a tela tirando a
coluna de fora, é essa tabela que explica por que ela existe.

**Os pesos propostos são múltiplos de 0,5%**, porque é o que a mesa executa.
Arredondar no fim não serve: a soma deixa de fechar em 100 e o erro tem que ir
para algum lugar. Então a busca faz duas etapas — contínua para achar a região,
depois caminhando na grade por transferência de 0,5 entre pares de ativos, o que
mantém a soma exata por construção. Peso travado que não seja múltiplo de 0,5 é
recusado com a conta na mensagem, porque nenhuma soma de meios pontos fecha os
89,7% que um travamento em 10,3% deixaria.

Cuidado ao mexer em `refinarNaGrade`: os dois limites têm que ser conferidos
**dentro** do laço interno. Checar só na entrada deixava o mesmo ativo doar 0,5
várias vezes na mesma passada e produziu peso de −1%.

### Troca de ticker: tabela `SUCESSOES`

Empresa que muda de nome ganha ticker novo e a série recomeça do zero. A AXIA3
tinha 184 pregões porque a Eletrobras virou Axia em novembro de 2025; qualquer
estudo de prazo longo perdia a empresa inteira. A tabela `SUCESSOES` em
`scripts/simulador-cotahist.mjs` emenda o histórico do antecessor antes de os
filtros rodarem (o ticker velho parou de negociar e seria descartado por
presença, levando a série junto).

**A tabela é escrita à mão de propósito.** Detectar automaticamente por
adjacência foi testado e devolveu mais de cem pares, quase todos FII coincidindo
por acaso: o BCFF11 casou com quatro sucessores diferentes. Não existe chave
para isso no COTAHIST — o ISIN muda junto (`BRELETACNOR6` vira `BRAXIAACNOR0`) e
a B3 apaga o ticker aposentado do cadastro, então nem o `codeCVM` resolve.

Critério para acrescentar: negociação emendada no pregão seguinte, preço
contínuo na junção e sucessão de uma empresa só. Em incorporação o histórico é o
da **incorporadora**, não o da soma: MBRF3 herda a Marfrig e não a BRF.

Os dois coletores dependentes leem `herdados` do arquivo de preços e consultam
também o ticker antigo, senão o dividendo e o desdobramento do período herdado
somem. No de eventos a atribuição é **mesclada**, porque um ticker recebe a
ficha da empresa nova e a do antecessor.

### Renda fixa pós-fixada é sintética (`RENDAFIXA`)

**ETF de renda fixa não existe no COTAHIST.** LFTS11, POSB11, LFTB11, IMAB11,
IRFM11, B5P211 e FIXA11 foram procurados papel por papel no arquivo de 2026 e
não aparecem em nenhum tipo de mercado. A B3 publica renda fixa fora da série de
ações, e as saídas testadas não servem: o download em bloco do portal de
arquivos devolve 504, a ANBIMA só publica o dia corrente, o Yahoo responde 429 e
a brapi não entrega histórico longo no plano em uso.

O ticker `RENDAFIXA` resolve o caso pós-fixado, que é o que a maioria desses
ETFs faz: `serieDoCdi()` transforma a série do CDI num vetor de preço base 100 e
devolve pelo `serieAlinhada()`. **Virar preço em vez de virar caso especial é o
que importa**: rebalanceamento, otimizador, piso de preço e métricas tratam como
qualquer outro ativo, sem saber da diferença. Conferido: 100% em `RENDAFIXA`
devolve exatamente o retorno do CDI no mesmo período.

É proxy: falta a taxa do ETF (0,20% ao ano no LFTS11) e o resíduo entre a LFT e
o CDI. A tela carimba isso sempre que o ativo está na carteira, e o carimbo é
atualizado no lugar (`atualizarNota()`) porque digitar não redesenha a lateral.

**IPCA+ e prefixado continuam fora.** IMAB11 e IRFM11 seguem IMA-B e IRF-M, que
precisariam de outra fonte.

### Fundos de investimento (CVM)

`cache/simulador-fundos.json` traz a cota diária dos ~400 fundos de ações com
patrimônio acima de R$ 300 milhões. A cota **já é retorno total**: líquida de
taxa de administração e performance, e fundo não distribui, acumula. Compara
direto com carteira simulada com proventos reinvestidos, sem ajuste nenhum.

Duas armadilhas do coletor: a CVM publica em **ISO-8859-1** (lido como UTF-8,
"Ações" vira byte inválido e o filtro de classificação seleciona zero fundos), e
o **layout mudou com a lei 175** — o histórico traz `CNPJ_FUNDO` e os arquivos
recentes `CNPJ_FUNDO_CLASSE`, com duas colunas a mais antes da data. Por isso o
parser mapeia coluna por nome de cabeçalho, nunca por posição.

## Ideias para o próximo passo

- Consolidado de todas as carteiras numa tela só.
- Exportar relatório em PDF para o cliente.
- Cotação intradiária com atualização automática (hoje é sob demanda).
- Imposto de renda: apuração mensal de swing trade e o limite de isenção.
- Multiusuário com Supabase Auth, como no Dashboard de Operações.
