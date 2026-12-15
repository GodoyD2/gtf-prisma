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
- **A cotação do dia tem reserva na B3** (`/api/cotacao-b3`, `cotacoesDaB3` no
  `_core.js`). A brapi tem cota mensal por token e ela acaba: em 28/09/2026 um em
  cada quatro papéis voltava com 429 e a tela mostrava "fechamento de 25/09" com
  o pregão aberto. O que a brapi não entrega vai para o endpoint público da B3,
  sem token, que só vale em dia útil com negócio no dia; fora disso fica o
  fechamento do COTAHIST. Junto, o rodízio de tokens passou a tentar a lista
  inteira quando a instância não tem nenhum livre: antes ela tentava só o
  principal, que era justamente o de cota estourada.
- **brapi: os ranges dependem do plano.** No plano em uso só valem `1d, 5d, 1mo,
  3mo`; `6mo` e `1y` são recusados. Não presuma range longo.
- **Filtro de liquidez por total de pregões pune quem trocou de ticker.** O
  BHIA3 negocia R$ 9 milhões por dia e ficava fora da base do simulador porque
  só existe com esse nome desde 2023 e o corte exigia 900 pregões. A ALOS3, de
  R$ 138 milhões por dia, pelo mesmo motivo. O critério certo é presença na
  janela recente mais volume financeiro mediano: presença sozinha não basta,
  porque BDR não patrocinada tem cotação todo dia e gira R$ 23 mil.
- **Presença contada sobre 250 pregões deixava de fora todo papel recém-listado (23/11/2026, o dono:
  "pq caralhos não temos space x?").** O SPCX34 (SpaceX) estreou em 12/06/2026 e girava R$ 72 milhões
  por dia na mediana, mas tinha 113 pregões contra o mínimo de 120 e presença de 113 em 250; o ANTH34
  (Anthropic, 2 pregões, R$ 460 milhões), a PASS3 (Compass) e a AZUL3 caíam igual, e BDR que ficou
  líquido agora (Okta, Akamai, Zscaler, S&P Global) caía pela mediana do ano. Desde então, em
  `simulador-cotahist.mjs`:
  - a presença conta desde a estreia, e o mínimo de 120 pregões só vale para quem estreou antes da janela;
  - média de dois meses (`media2m`) de R$ 200 mil por dia também passa no corte de volume;
  - quem só entra por essas regras vai em `soPlataforma`: tem página, e o catálogo do simulador
    (`catalogo()` no `_simulador.js`) continua sem ele, porque série curta trunca a simulação.
  Foram 108 papéis a mais (662 para 770), nenhum saiu, e as séries antigas ficaram idênticas.
  Ensaio: `SIMULADOR_SAIDA=<arquivo>` e `SIMULADOR_SEM_BAIXAR=1` (usa o zip do disco). Com menos de 6
  meses de vida, `desempenho` (`_indicadores.js`) deixa nulas a distância da máxima de 52 semanas e a queda
  máxima: elas entram nos percentis e no fator de momento, e o ANTH34 saía com momento 75,8 com 2 pregões.
  Mínima e máxima ficam, para a tela.
- **A B3 corta o IP depois de algumas centenas de consultas** ao proxy de
  empresas listadas, e devolve erro de rede em vez de 429. Como "falhou" e "não
  tem evento" produzem o mesmo silêncio, uma rodada bloqueada apagou a
  bonificação de 10% do BBDC4 e mudou o retorno do papel em 8 pontos
  percentuais, sem nenhum sinal na tela. Por isso `simulador-eventos.mjs` grava
  a união com a rodada anterior e sai com código de erro se alguma empresa nunca
  respondeu.
- **Produção não lê `cache/`, e o sintoma disso é uma série curta, não um
  erro.** A pasta está inteira no `.vercelignore`. Quem precisa de dado de lá em
  produção tem que ter um segundo caminho pelo bundle, como `_core.js`,
  `_simulador.js`, `_sellside.js`, `_fundamentos.js`, `_precos-ativo.js` e
  `_multiplos.js` têm. Sem esse caminho o app não quebra: ele silenciosamente
  mostra menos história, porque o cliente completa com a brapi, que no plano em
  uso só entrega três meses.

- **O "mês" é a janela entre dois rebalanceamentos, não o calendário.** A
  carteira é remontada no fechamento do primeiro pregão e é essa composição que
  vive o mês; de 1º a 31 os primeiros pregões ainda são da carteira anterior. A
  janela leva o nome do mês em que COMEÇA: agosto de 2026 vai de 03/08 a 01/09.
  Em agosto de 2026 a diferença entre as duas leituras foi de 2,9pp nos BDR.
  `retornosPorRebalanceamento` no metrics.js, e o benchmark usa as MESMAS
  janelas via `retornosDaSeriePorJanela`. O composto das janelas bate com o
  acumulado do motor nas três carteiras.
  A janela em curso termina em HOJE nos dois lados: a carteira é marcada pela
  cotação ao vivo e ganha um ponto em hoje, e o benchmark de ETF também
  (`comCotacaoDoDia` no benchmarks.js), senão a célula comparava a carteira de
  hoje com o benchmark de ontem e parecia erro de fronteira. A data do ponto é
  a de Brasília: `regularMarketTime` vem em UTC e depois das 21h já é amanhã.
  **Só as três carteiras da casa usam a janela de giro** (`CARTEIRAS_COM_GIRO_MENSAL` em
  `views/rentabilidade.js`). As demais (cliente, proposta) não têm giro mensal obrigatório, e nelas
  os retornos mensais são de calendário (`retornosPorCalendario`, mesmo formato de janela, então
  benchmark e decomposição servem iguais). O relatório mensal continua por data de giro.
- **A decomposição do mês (`contribuicaoPorAtivo`) tem de FECHAR.** A soma das
  contribuições bate com o retorno do período até a quarta casa; quando não
  bate, a diferença é declarada na tela como "não explicado", nunca diluída nas
  linhas. O encadeamento é geométrico (cada dia multiplicado pelo fator
  acumulado até a véspera), não soma de peso vezes retorno: em mês volátil os
  dois divergem. Segue as mesmas duas regras do `serieDiaria`, e é isso que faz
  os números baterem: composição do fechamento anterior, e preço trazido para a
  escala de hoje antes de multiplicar pela quantidade. O evento societário é
  aplicado ANTES de medir o dia, dividindo o preço da véspera pelo fator; sem
  isso o 25:1 da Dell produzia 4,95pp de resíduo em agosto de 2026.
  O resíduo residual das outras duas carteiras (0,25pp na Agressiva em out/2025,
  1,14pp nos BDR em mai/2025) não é bug: são os lançamentos registrados a preço
  diferente do fechamento, e a tela os expõe.
- **O fluxo do dia entra no FECHAMENTO, não na abertura.** O retorno diário é
  `(valor + saídas - entradas) / patrimônio anterior - 1`. A conta antiga punha
  a compra no denominador, supondo o papel comprado presente desde a abertura;
  como o rebalanceamento executa no encerramento do pregão, a composição que
  viveu o dia é a ANTIGA. Num giro neutro de caixa isso inflava os dois lados da
  razão e empurrava o retorno do dia para zero: em 03/08/2026 a Agressiva rendeu
  1,70% e o motor registrava 1,37%, com R$ 28 mil girando dentro da carteira.
  Conferido dia a dia, agosto inteiro batia na segunda casa **menos** esse dia.
  A troca mexe em todo mês que teve rebalanceamento, até 1,5pp num caso.
- **Preço médio do Prisma não é o da corretora, e não deveria ser.** O histórico
  daqui é reconstruído dos pesos publicados a cada mês, em cotas fracionárias
  sobre um valor nocional; a conta real executa em lote inteiro e, na prática,
  zera e recompra a carteira toda no fechamento. As duas coisas são
  economicamente idênticas e produzem preço médio diferente. Conferido: com o
  motor corrigido, registrar o mês como ajuste parcial ou como recompra total dá
  **exatamente o mesmo retorno mensal**; com o motor antigo os dois divergiam em
  até 0,3pp. Comparar preço médio contra extrato é reconciliação de custo, não
  de rentabilidade, e vai divergir sempre.
- **`retornoPorAtivo` precisa do fator do evento, não só da quantidade.** O
  motor multiplica a quantidade no dia do desdobramento e a carteira fica
  correta, mas o retorno por papel é calculado sobre o preço bruto: sem trazer o
  preço de volta à escala da véspera, o dia do evento vira queda. O BDR da Dell
  desdobrou 25:1 em 24/08/2026 e o papel aparecia com **-96%** na tela de
  rentabilidade com a posição intacta; a CrowdStrike, 4:1 em julho, aparecia com
  -72%. Lançar a transação de desdobramento corrige a posição e **não** corrige
  esse gráfico: os dois ajustes são separados.

- **O acumulado de anos esconde o mês, e o mês é o assunto do documento.** Em
  agosto de 2026 a Agressiva caiu 8 pontos até o dia 18 e devolveu tudo: o olho
  lê "forte alta no fim" na curva e o número diz -0,48%. As duas coisas são
  verdade. `linhaAcumulada` aceita `janela: { de, ate }` e desenha a faixa do
  período com uma horizontal tracejada NO NÍVEL em que ele começou, então
  terminar abaixo dela é o mês negativo sem ler número. Um quadro extra com
  uma barra por janela de rebalanceamento foi testado e descartado: a marca na
  própria curva já resolve, e a barra do mês do documento pode ser a menor de
  todas. `janelas` desenha os meses como faixas alternadas com a virada
  pontilhada e o nome embaixo de cada uma, no lugar das sete datas espalhadas
  por igual, que não diziam onde um mês começa nem onde acaba. A rotulagem
  usa um passo único para o eixo inteiro, contado do fim para o começo: todo
  mês, ou de dois em dois, ou de três em três. Descartar por colisão, um a um,
  produzia buraco irregular (as faixas têm larguras diferentes) e alguém leu
  "dez/25, fev/26" e perguntou, com razão, cadê janeiro. Contar do fim garante
  que o sacrificado nunca seja o mês do relatório.

- **Nome de empresa que SAIU não está na composição.** A lista de saídas era
  batida contra `d.composicao`, que é a carteira nova, e saía só com o código
  enquanto as entradas vinham com o nome. `d.nomeDoTicker(ticker)` cobre os
  dois lados, lendo primeiro o texto cadastrado (escrito quando o papel entrou)
  e depois o razão.

- **`tfoot` repete a cada fragmento em mídia paginada.** A linha "Total 100,0%"
  aparecia embaixo das doze primeiras posições da tabela quebrada, que somam
  92,5%: número errado impresso com cara de certo. `display: table-row-group`
  no tfoot faz o rodapé sair uma vez só, no fim.

- **Papel que entrou hoje não tem transação de evento, e a página dele desenha
  o ano anterior.** O ajuste de escala do relatório vinha só das transações de
  desdobramento e grupamento da carteira; quem entrou depois do evento não tem
  nenhuma, e a série bruta da B3 mostrava o ServiceNow caindo 80% em dezembro
  de 2025, a Sabesp 80% em abril de 2026 e a Axia 22% na bonificação de
  dezembro de 2025. Agora `/api/historico` devolve os eventos oficiais do
  `cache/simulador-eventos.json` já na convenção do motor (data do PRIMEIRO
  pregão na escala nova, fator multiplicador de quantidade), e
  `ajustarSeriesPorEvento` os funde com os das transações, com a transação
  valendo quando as duas existem para a mesma data. Quem gera o PDF por script
  lê o mesmo `lerHistoricoLocal`, então tela e script não divergem.

- **O Safari imprime no papel do diálogo, não no `@page` do documento.** O
  botão "Salvar em PDF" injeta `@page { size: 13.333in 7.5in }` e o Chromium
  obedece; o Safari não implementa `size` e usa o papel do diálogo, A4 em pé
  por padrão: o slide de 1280 px sai encolhido no alto de uma folha em pé com
  metade em branco, nas 25 páginas. Ele respeita o papel ESCOLHIDO, e um papel
  personalizado de 33,87 x 19,05 cm (960 x 540 pt), margens 0, orientação
  Horizontal, produz página por página o mesmo PDF do Chrome. Conferido em
  01/09/2026 com `scripts/webkit-print.swift`, que usa o motor do Safari fora
  do diálogo: mesmo texto nas 25 páginas, fundo sai mesmo com "Imprimir fundos"
  desmarcado (o CSS pede `print-color-adjust: exact`), redimensionamento em
  100% serve, e em Vertical o motor vira o papel e sai 540 x 960. Não existe
  jeito de o documento escolher o papel, então `impressao.js` explica o
  cadastro num modal antes de abrir o diálogo. Todo formato 16:9 (relatório,
  comercial, trade ideas) passa por esse mesmo `imprimirPaginas`.

## Celular e Safari (desde 29/09/2026)

`app/css/celular.css` (carregado por último) e `app/js/celular.js`. Abaixo de 600 px:
- o trilho lateral vira **barra de abas no rodapé** (Carteiras, Resumo, Transações, Ações e
  Menu); o Menu abre a lista completa numa folha por cima. A grade `.app` continua presa a
  `100dvh`, só ganha uma linha;
- **tabela com 6 colunas ou mais vira cartão**: `celular.js` observa o DOM, marca `.em-cartoes`
  e copia o nome da coluna para `data-rotulo` de cada célula. Tabela que deve continuar
  rolando de lado leva `.sem-cartoes`. O rótulo é aplicado por `setTimeout`, não por
  `requestAnimationFrame`, que fica pausado em aba em segundo plano;
- campo com letra de 16 px: abaixo disso o Safari dá zoom ao focar e a página fica ampliada;
- `viewport-fit=cover` com `env(safe-area-inset-*)` na barra de baixo.
Os gráficos usam `pointermove`/`pointerdown` e `touch-action: pan-y`: arrastar o dedo na
horizontal percorre a série e na vertical rola a página. Com `mousemove`, o toque não mostrava
valor nenhum.

**Conferir no motor do Safari sem Xcode:** um WKWebView em Swift com user agent de iPhone
renderiza a página a 390 px e tira print (`swiftc` das ferramentas de linha de comando basta).
O simulador de iOS exige o Xcode completo, que este Mac não tem. Desde 20/11/2026 isso é o
`scripts/webkit-ler.swift`: abre uma URL (local ou no ar) com o User-Agent que se quiser, espera,
devolve o que uma expressão JavaScript ler na página e, se pedida, salva a foto da tela.

## Identidade: a entrada pública e o que ela NÃO pode tocar

`app/css/marca.css` traz a identidade nova: Quantico em caixa alta para título e
rótulo, ciano `#15BCDF` como acento e o canto chanfrado como assinatura
geométrica. O arquivo é carregado **por último** no `index.html`, e isso não é
arrumação: a regra que devolve a fonte antiga aos documentos só ganha se vier
depois do `relatorio.css`.

**Documento de cliente não entra no rebranding, e a proteção é nominal.** O
relatório 16:9 e a nota já circularam com a tipografia da casa. O documento de
trade idea é a exceção, por pedido da mesa: usa a identidade nova, escopo `.td-`. A
fonte do corpo (`--fonte`, Outfit) continua intacta em `:root`, então o
documento fica correto por herança; só três classes reestilizadas pela interface
também aparecem dentro dele (`rotulo`, `cartao-cabeca`, `btn`) e cada uma é
devolvida por nome. **Não se usa `.rel-pagina *` aqui**: esse seletor teria força
para atropelar a fonte monoespaçada de uma linha de número, e o estrago sairia
impresso em vez de aparecer na tela. Conferido elemento a elemento: interface em
Quantico, documento em Outfit, número do documento em JetBrains Mono.

**A entrada é a `telaDeLogin`, não uma página nova.** Não há rota nova nem
mudança de roteamento: o mesmo lugar que mostrava o formulário agora mostra a
apresentação, e o formulário entra por cima quando alguém clica em ENTRAR. Quem
barra continua sendo o `/api/data`, com o token conferido no servidor; a mudança
é de primeira impressão, não de segurança.

Armadilhas que já morderam nessa tela:

- **O `.porta` antigo era um cartão centralizado.** `app.css` o define como flex
  centralizado com `padding: 24px` e um gradiente radial. Trocar só o `display`
  deixava o padding de pé, a seção nascia 24px para dentro e o título saía do
  lugar. Cada propriedade herdada é desfeita nominalmente.
- **`mix-blend-mode: hue` não tinge peça cinza.** O modo empresta o matiz e
  MANTÉM a saturação do fundo; num vídeo quase sem cor, saturação zero continua
  zero e o resultado é idêntico ao original. É `color` com 38% de opacidade que
  produz o tingimento da referência.
- **O vídeo foi produzido em estúdio claro.** Sobre o `#F2F1F0` do tema claro ele
  encosta e some; sobre o azul-marinho do tema escuro vira um retângulo branco
  com cara de buraco. No escuro a borda esquerda entra por máscara e o brilho
  cai; no claro o corte reto da referência fica como é.
- **No celular a marca ficava por cima da metade clara do vídeo**, branco sobre
  branco. O vídeo desce para depois do cabeçalho e a barra ganha fundo sólido.
- **Autoplay é recusado sem `muted`**, e mesmo com ele o Safari rejeita a
  promessa quando a aba abre em segundo plano. `insistirNoVideo` tenta de
  segundo em segundo e no primeiro toque, engolindo a rejeição, que é esperada.
- **Quem já tinha sessão nunca via a entrada.** O `iniciar()` só mostrava a
  porta quando faltava sessão, então a mesa abria o domínio e o roteador
  escrevia `#/gtf-dividendos/resumo` sozinho: a apresentação passava batido.
  Forçar a entrada em todo carregamento também não serve, porque quebraria
  marcador e link compartilhado, que é como a mesa navega. **O critério é o
  hash**: sem hash a pessoa digitou o domínio e a entrada é o destino, com hash
  ela pediu uma tela e o destino é aquela tela. Com sessão de pé o ENTRAR não
  pede senha de novo, chama o `abrirPainel` direto.

Os dois vídeos moram em `app/midia/` e são servidos pelo próprio projeto. Não
ficam apontados para o CDN de onde vieram: origem de terceiro pode sumir sem
aviso e deixaria a entrada sem fundo.

**O material chegou em HEVC 1080p, e as duas coisas eram problema.**

O codec, primeiro: o Chrome no Windows só decodifica HEVC com apoio do hardware
e o Firefox não decodifica nada. A entrada abriria **sem fundo e sem erro na
tela** para quem não estivesse num Mac. Tudo foi reconvertido para H.264.

A resolução, depois: numa tela Retina o vídeo do topo é exibido com cerca de
2.500 pixels de dispositivo, e o master de 1920 era esticado 1,3 vez pelo
navegador, com filtro simples. A cópia agora chega em 2560, ampliada fora do
navegador com lanczos e realce leve. **Isso não inventa detalhe que o master não
tem**, só troca uma interpolação ruim por uma boa, e o ganho aparece nas linhas
finas do wireframe e nas paredes do labirinto. O teto continua sendo 1080p: se
um dia aparecer um master maior, é só trocar o arquivo.

Há duas cópias do topo e a escolha é por largura de tela (`videoDoTopo`), porque
no celular a mesma peça é exibida com menos de 900 pixels e os 4,5 MB da versão
grande seriam dado jogado fora. **Largura zero não conta como celular**: aba
escondida e painel ainda sem layout reportam zero, e cair na peça pequena por
causa disso deixaria o desktop borrado.

## Rebalanceamento do mês (`scripts/rebalancear.mjs`)

```bash
node scripts/rebalancear.mjs 2026-09-01 --previa   # ordens com o último fechamento, não grava
node scripts/rebalancear.mjs 2026-09-01            # grava em data/db.json e api/_base.js
```

Ordem do mês: registrar a composição nova em `dados/gtf-composicoes.json` (na
mesma chave que o importador lê), `python3 scripts/proventos.py` para trazer as
datas com do período, `npm run cotahist` com os papéis que entram, e só então o
script. Depois, publicar, porque produção lê o Supabase:

```bash
node scripts/publicar-producao.mjs --conferir   # mostra o que seria somado
node scripts/publicar-producao.mjs              # pede a senha do Prisma e grava
```

**A chave de serviço do Supabase não vem pelo `vercel env pull`**: está gravada
como sensível e o pull devolve o valor vazio. Desde outubro de 2026 ela está no
`.env.local` desta máquina (`SUPABASE_SERVICE_ROLE_KEY`), que não entra no git
nem no deploy, e é por ela que o `lancar.mjs` grava. Script que a usa carrega o
arquivo e nunca imprime o valor.
O `publicar-producao.mjs` entra com o login de quem usa o Prisma, lê a base de
produção pelo `/api/data` e grava de volta a SOMA: só transações cujo id ainda
não existe lá. Tese de relatório e ajuste feitos pela tela ficam como estão.

Para gerar o relatório no mesmo dia, antes de a B3 publicar o COTAHIST,
`node scripts/cotahist-hoje.mjs` acrescenta o pregão de hoje ao cache com o
último negócio da própria B3; o `npm run cotahist` da noite regrava tudo com o
fechamento oficial.

**Não use o `importar-gtf.mjs` para o mês novo.** Ele regenera o histórico
inteiro a partir das composições, e a base tem lançamentos corrigidos à mão
depois da importação (data e preço conferidos com o extrato). O rebalancear.mjs
parte da posição que está na base e lança só o mês pedido, com a mesma conta.

**O preço é o fechamento do próprio dia**, e a B3 só publica o COTAHIST do dia
por volta das 20h50. Para não esperar, `--agora` usa a cotação ao vivo da
própria B3 (`cotacao.b3.com.br/mds/api/v1/instrumentQuotation/TICKER`, sem
token) e anota na observação da transação que o preço é o último negócio, não
o fechamento publicado: o after-market pode deixar alguns centavos de
diferença, que aparecem como "não explicado" na decomposição do mês. O script
para se faltar preço de qualquer papel do universo, e para se houver salto de
preço com cara de evento societário sem transação de evento na base. A brapi
não serve para isso: o token local estourou a cota mensal no dia do
rebalanceamento de setembro de 2026.

### Lançar operação direto no Supabase (`scripts/lancar.mjs`, desde 05/10/2026)

```bash
node scripts/lancar.mjs privada-c1 --listar          # últimas operações
node scripts/lancar.mjs privada-c1 --posicao
node scripts/lancar.mjs privada-c1 ordens.csv        # CONFERE, não grava
node scripts/lancar.mjs privada-c1 ordens.csv --confirmar
```

Para carteira criada pela tela (a C1), que só existe na linha `default` do
`sx_base` e nenhum script de publicação alcança. O CSV é o do botão Importar:
`data;tipo;ativo;quantidade;preco;taxas;obs`, só compra e venda.

- **A linha `default` é uma só para todas as carteiras e é regravada inteira.**
  A gravação é condicional ao carimbo lido (`atualizado_em=eq.<lido>` no PATCH):
  se alguém lançou pela tela no intervalo, volta zero registros, nada é gravado
  e o script manda rodar de novo. O carimbo novo é o que faz a aba aberta com a
  versão velha levar 409 em vez de sobrescrever.
- **Cópia do payload em `dados/backups/` antes de gravar.**
- **A contrapartida em CAIXA é refeita aqui**, com a mesma conta e o mesmo id
  (`<id>-caixa`) do `contrapartida()` do `store.js`. Mudou lá, muda aqui.
- **Repetida se conta por quantas existem**, não por existir: duas ordens
  idênticas no mesmo dia são legítimas (duas de 25.000 MOTVK168 a 1,03 em
  29/09/2026). Rodar o mesmo CSV de novo não lança nada.
- Venda maior que a posição é recusada (`--forcar` passa por cima).
- Não enxerga carteira que esteja numa linha `privado:<usuário>`.

Sem `--confirmar` só mostra o que entraria, e termina sem erro: é a mesma
armadilha do `publicar-trade-idea.mjs`. Testes em `tests/lancar.test.mjs`.

### PDF pronto para download na tela Relatório (desde 02/10/2026)

```bash
node scripts/relatorio-pdf.mjs && npm run publicar:relatorios   # e depois o deploy
```

`publicar-relatorios.mjs` lê `dados/relatorios/` e grava cada PDF das três carteiras da casa como
módulo em `api/_relatorios/` (base64, nome com `_`), mais o `_indice.js` com um `import()` literal
por arquivo. Ficam os 4 últimos fechamentos de cada carteira. O arquivo só sai por
`/api/data?acao=relatorio-pdf&chave=<carteira>_<corte>_<formato>`, que confere login, bloqueio e
`podeVerCarteira`; `acao=relatorios` devolve a lista do que a pessoa pode baixar. Na tela, o botão
"Baixar PDF" aparece quando existe arquivo para o fechamento e o formato escolhidos, e o de
impressão vira "Imprimir".

- **PDF solto na raiz ou em `app/` viraria estático público**, e `dados/` não sobe. Por isso o
  caminho é o bundle da função.
- **`api/_relatorios-pdf.js` é importado só pelo `api/data.js` e pelo `server.js`**, nunca pelo
  `_core.js`: toda Function importa o `_core`, e os 32 MB iriam para o bundle de todas.
- **O macOS grava nome de arquivo decomposto (NFD)**: o script normaliza para NFC antes de casar
  "Relatório" e "Apresentação".
- **Data de elaboração é exigência da autorregulação (SSA, out/2026).** Relatório e nota trazem
  "Relatório elaborado em DD/MM/AAAA" na capa e "elaborado em DD/MM/AAAA" no disclaimer, sempre a
  data do corte (o giro do primeiro dia útil). Não remover: a supervisão do analista cobrou a falta.
  O disclaimer dos dois é o texto COMPLETO da compliance (`disclaimerCompleto` no relatorio.js,
  usado também pela nota), sem resumo nem omissão; só a data e o plural de "companhias" foram adaptados.
- **Assinatura CNPI-T, do fechamento de 01/12/2026 em diante (pedidos do dono de 27 e 29/11/2026).** Quem assina as
  três carteiras da casa é o Arthur Godoy Bezerra de Souza, CNPI-T (análise técnica; nome confirmado por ele em 30/11); até ali era o Eduardo Augusto Stumpp Curvo, CNPI.
  **O formato é escolhido pela data do corte do relatório** (`FORMATO_TECNICO_DESDE` e `formatoTecnico(corte)` no
  relatorio.js; o nome por `analistaDe(corte)` e `assinaturaDe(corte)`): a tela Relatório redesenha qualquer
  fechamento antigo com o código de hoje, e em 29/11 o dono pediu "os antigos você deve deixar como estavam antes".
  Até o de 03/11/2026 sai byte a byte como saía (conferido nas três carteiras, nos três formatos, em set, out e nov:
  Eduardo, CNPI, página "Tese", sem leitura técnica, narrativa fundamentalista no comercial). No formato novo, cada
  página de ativo é "Tese e leitura técnica": médias móveis de 50 e 200 pregões no gráfico, tendência, IFR 14 e
  suporte e resistência de 3 meses, pela regra fixa de `app/js/leitura-tecnica.js` (`CRITERIO_TECNICO` é o texto e a
  conta ao mesmo tempo), e o racional da tese ganha sempre o argumento técnico de compra (`argumentoTecnico`, deck e
  nota). "Mais informações" ganha o bloco "Critério técnico", o público-alvo deixa de dizer "com base em análise
  fundamentalista", o comercial troca a narrativa pela regra técnica (`NARRATIVA_TECNICA`, por cima da `NARRATIVA`)
  e o disclaimer ganha o parágrafo da credencial. Testes em `tests/leitura-tecnica.test.mjs`, com as duas datas. O
  histórico da companhia e o racional escrito continuam: se o CNPI-T pode assiná-los é pergunta do compliance, não
  do código. PDFs que já circularam ficam como saíram. Trade ideas continuam com o analista antigo (fora do pedido).
  `miniLinha` sem médias sai como saía antes delas: é isso que deixa o gráfico dos fechamentos antigos idêntico.
- O PDF baixado é o que a mesa gerou no fechamento. Tese editada pela tela depois disso só entra
  no arquivo gerando e publicando de novo; a tela e o "Imprimir" mostram sempre o texto atual.

- **O Sharpe dos PDFs gerados por script saiu sem descontar o CDI até setembro de 2026.**
  `relatorio-pdf.mjs` passava a série do CDI vazia ao `indicadores`, e o número impresso ao lado
  de "excesso sobre o CDI" era retorno sobre volatilidade: Dividendos 1,14 no arquivo de outubro
  contra 0,27 no site. Agora `montarRelatorio` mede o risco ele mesmo, até o corte, com
  `ctx.livreRisco` (script, de `cache/simulador-cdi.json`) ou `benchmarks.cdi` (tela), e sem CDI o
  Sharpe sai em branco. Os PDFs de 03/08 e 01/09 que circularam trazem o número antigo.

## Acervo de research e fundamentos (tela `ativo`)

```bash
npm run empresas       # catálogo da B3: ticker, CNPJ, código CVM  (rode primeiro)
npm run fundamentos    # DFP e ITR da CVM, 6 anos
npm run sellside       # indexa o acervo de relatórios do Drive
```

A tela `ativo` responde "o que as casas dizem sobre esta ação" com duas fontes:
o acervo de research da casa e as demonstrações oficiais da CVM.

### O acervo é SOMENTE LEITURA. Não se escreve nele, nunca.

Os relatórios são material de terceiros e a pasta do Drive é a fonte, não um
diretório de trabalho. **Nenhum código deste projeto pode criar, alterar,
mover, renomear ou apagar arquivo dentro dela**, e isso vale também para
"organizar", "converter" ou "corrigir o nome" de arquivo: o acervo tem 50
arquivos com nome trocado e a resposta a isso é a trava de conferência de nome,
nunca renomear o original.

Como está hoje, conferido chamada por chamada: tudo que toca o caminho do
acervo em `scripts/sellside.mjs` e `api/_relatorio-sellside.js` é
`readdirSync`, `readFileSync`, `existsSync` e `statSync`. As únicas escritas do
indexador são `cache/sellside.json`, `cache/sellside-registro.json` e
`cache/sellside-progresso.txt`, todas dentro do projeto. A rota que abre o
relatório serve o PDF e não tem caminho de escrita.

**A garantia de verdade não é o código, é a permissão do Drive.** Se a conta que
sincroniza a pasta tiver acesso de leitor, nada nesta máquina consegue alterar
os arquivos, independentemente do que rode. O aplicativo não tem credencial de
Drive nenhuma: em produção o botão "abrir" redireciona para a busca do Drive e
quem abre é a conta de quem clicou, com as permissões dela.

### O acervo mora no Drive e é lido do disco, não pela API

A pasta "Consolidação SellSide" tem três ramos: `SellSide/` com os PDFs,
`SellSide-Texto/` com o MESMO acervo já em texto, e `Valuation-Modelagem/` com
planilhas dos analistas. **A ingestão usa só o ramo de texto**: são 4% do
tamanho e trazem tudo que interessa (rating, preço-alvo, preço, projeções por
ano, riscos, metodologia). Em agosto de 2026 o acervo tinha 10.940 relatórios.

**A paginação do conector do Drive não é confiável.** Numa pasta com mais de
100 itens, a segunda página devolveu 60 arquivos repetidos da primeira e omitiu
outros que existem; o mesmo mês contado pelo conector deu 373 e pelo disco 522.
Serve para amostra, nunca para varrer. Por isso o pipeline exige a pasta
sincronizada pelo **Google Drive para Desktop em modo streaming** (o atalho tem
de ser adicionado ao "Meu Drive", senão pasta compartilhada não sincroniza) e
lê o caminho local, que é exato.

**Duas armadilhas de desempenho, ambas medidas.** Um `stat` por arquivo na
varredura custava mais de 20 minutos só para montar a lista de 10.940 nomes,
porque cada chamada é uma ida ao servidor: `withFileTypes` resolve sem custo e
a data de modificação é buscada uma vez, na hora de decidir se relê. E a
leitura é feita por 24 trabalhadores concorrentes, porque o gargalo é latência
(1,27s por arquivo de 90 KB), não banda: em fila única a primeira varredura
levaria quase 4 horas.

### Sincronização agendada (desde 28/09/2026)

**Ao reconectar o Drive no macOS, ignore a pasta interna `.Encrypted`.** Ela
repete parte da árvore do File Provider, mas não contém o acervo completo. Em
14/10/2026 a busca recursiva encontrou essa camada antes de
`.shortcut-targets-by-id`, e outubro do BBI tinha uma entrada ali contra 117 no
alvo visível. `sincronizar-sellside.mjs` exclui `.Encrypted` da descoberta; os
atalhos antigos no cache continuam apontando para o alvo visível do Drive.

`~/Library/LaunchAgents/com.gtf.prisma-sellside.plist` roda
`scripts/sellside-agendado.sh` **uma vez por dia, às 7h** (se o Mac estiver dormindo, roda ao acordar), que chama
`scripts/sincronizar-sellside.mjs`: lê o Drive, extrai até 500 PDFs sem texto e
publica o índice `research:acervo` no Supabase. **Não faz deploy.** Log em
`~/Library/Logs/prisma-sellside.log`.

**Só sobe o que mudou (desde 10/11/2026).** De 06 a 10/11/2026 toda rodada morreu com "The
operation was aborted due to timeout": cada uma baixava e regravava os dois índices inteiros
(~4,5 MB cada) com limite de 30 a 60 s, e às 7h o Mac está em despertar escuro, com a rede lenta.
Agora a rodada lê do Supabase só o carimbo (`payload->>hashConteudo` e `payload->>qtd`), compara
com o hash do índice novo e não sobe o que for igual; cada pedido tem 180 s e duas novas
tentativas, e o script roda sob `caffeinate -i`. **O indexador devolve os itens em ordem diferente a
cada rodada** (24 leitores concorrentes), por isso o hash é sobre a lista ORDENADA; sem isso tudo
parecia mudança. Consequência: o "Drive sincronizado em" da tela é a última vez que o acervo MUDOU;
a última conferência está no batimento `saude:sellside`. Os payloads continuam numa linha cada,
sem partir em pedaços: subir 4,4 MB levou 5 s medido à tarde, o problema era repetir sem precisar. Antes disso quem disparava era uma
automação do Codex, que parou em silêncio: a tela ficou em 23/09 e um lock
órfão de 26/09 ficou em `cache/sellside-sync/lock.json` (o lock é por PID, então
órfão não trava).

**Há planilhas Excel salvas com extensão `.pdf` no Drive** (setoriais do BTG,
entre outras). O PDFKit não abre, e como a falha não era registrada as mesmas
~460 voltavam à frente de todo lote e a fila andava 39 por rodada. Falha agora
fica em `pdf-registro.json` como `falha:<tamanho>:<mtime>` e só volta se o
arquivo mudar; conta em `sincronizacao.ilegiveisPdf`, separada de
`pendentesPdf`.

**Google Drive para Desktop fechado congela o acervo em silêncio.** A pasta em
`~/Library/CloudStorage` continua montada e mostra a última lista de arquivos que o app conhecia;
a varredura lia essa cópia, não via nada novo e terminava "ok". De 28/10 a 04/11/2026 o app ficou
fechado e cerca de 800 relatórios (de 22/10 a 03/11) ficaram fora do Prisma, e a pasta parecia
"parada em 21/10". Agora o `sellside-agendado.sh` abre o app e espera 3 minutos quando ele está
fechado, e o `sincronizar-sellside.mjs` recusa rodar sem o processo `Google Drive` vivo.
Antes de dizer que a pasta não tem nada novo, confira `pgrep -x "Google Drive"`.

**Tarefa do launchd só lê o Drive com `MaterializeDatalessFiles` no plist (23/11/2026).** No modo
streaming, pasta e arquivo novos chegam ao Mac só com o nome (`dataless`) e o conteúdo desce quando alguém
lê. Processo do launchd segue a política padrão do sistema (`man setiopolicy_np`), que NÃO manda baixar: a
leitura volta com o erro 11, EDEADLK, que o Node mostra como "Unknown system error -11". De 20 a 23/11/2026 a
rodada das 7h morreu assim nas subpastas "Macro" que apareceram nas casas em 19/11, e 1.554 PDFs ficaram de
fora; antes passava porque as pastas já tinham sido abertas por uma rodada feita à mão, e numa sessão aberta
à mão o download acontece. Provado com duas tarefas de teste lendo o mesmo PDF que estava só na nuvem: sem a
chave, -11; com ela, o arquivo inteiro. A chave está em `com.gtf.prisma-sellside` e em
`com.gtf.prisma-cotacoes`, a da noite, que também lê o Drive (os textos do acervo no `valor-analises`, que já
tinha caído com o -11, e os runs no `bw-rf`); `launchctl print gui/$(id -u)/<label>` mostra "dataless file
mode" nas propriedades. Plist novo que leia o Drive leva a mesma chave. `ls -lO` mostra `dataless` na coluna
de flags de pasta ou arquivo que ainda não desceu.

**Nome com acento estragado vindo do Drive.** Em outubro de 2026 quem alimenta a pasta criou
`SellSide-Texto/2026-10/ItaÃº BBA` ao lado de `Itaú BBA`, e 168 textos de vários meses têm nome
assim ("AssaÃ­", "dâ€™"). O PDF tem o nome certo. `consertarMojibake` (`_sellside-arquivos.mjs`)
desfaz isso no NOME ao indexar (o arquivo nunca é tocado) e o índice junta o que fica com a mesma
chave: eram 206 duplicatas, porque o PDF parecia sem texto e era extraído de novo. "VISÃO" em
caixa alta é grafia certa e não é tocado.

**"Sincronizou" não é "tem relatório novo".** Em 28/09 o relatório mais
recente da própria pasta do Drive era de 18/09: quem alimenta a Consolidação
SellSide parou, e isso é fora do Prisma.

### Extração: nome do arquivo primeiro, texto depois

O nome segue `<Alvo> - <Casa> - DD-MM-AA.txt` e já entrega empresa, casa e
data. O ticker vem do texto quando a casa o imprime (`BBG: CYRE3 BZ` no BTG,
`Ticker (local) KLBN11` no Itaú BBA) e, quando não vem, é deduzido do nome pelo
catálogo da B3. A origem fica anotada em `tickerDe`, porque ticker lido no
documento e ticker deduzido não valem a mesma coisa.

- **O nome da casa aparece de dois jeitos**: `Itaú BBA` na pasta e `Itau BBA`
  no arquivo. Sem canonizar, o extrator dedicado não é encontrado e o
  relatório cai no genérico sem erro nenhum.
- **O genérico exige marcador de moeda colado no número.** Sem isso,
  `Target Price – BRL (YE26) 21.50` casava com o **26** do ano e o Klabin saía
  valendo R$ 26 em vez de R$ 21,50.
- **Versão do extrator por casa** no registro: subir a versão de uma casa refaz
  só os relatórios dela, sem reprocessar o acervo inteiro nem deixar registro
  velho gerado por regra que já se sabe errada.
- Relatório que não resolve ticker ou preço-alvo vira **pendência declarada**,
  nunca número chutado.
- **Recomendação só do quadro da casa** (desde 24/11/2026, `scripts/_sellside-recomendacao.mjs`). Safra, UBS, XP e
  Morgan Stanley caíam no genérico, que pegava a primeira palavra de recomendação em qualquer lugar do texto: "agreed to
  sell SulAmérica" virava venda da Rede D'Or pela Safra (o quadro dizia Outperform), "CEO Roundtable with Sell Side
  Analysts" e "Agreement to Sell German Steel Asset" vendiam B3 e CSN pela XP, "Sell-out rose" vendia Azzas pela UBS, e
  a Safra tinha 743 leituras em minúsculas. O Santander pegava a primeira palavra com maiúscula, às vezes a do título
  ("Neutral October 2026 Traffic Figures" numa Motiva Outperform). Agora vale, nesta ordem:
  - o anúncio de mudança no título ou no primeiro parágrafo ("Upgrading to Outperform": o quadro do PDF da Auren de
    19/03/2026 ficou com Neutral), desde que não nomeie outra empresa entre o verbo e o "to" (no diário da Safra salvo
    como Alpargatas, "upgrading RADL to Outperform" era da RD Saúde) e que os quadros não sejam de duas empresas;
  - o quadro (Safra "Rating Outperform" e as siglas OP, N e UP, gravadas por extenso; UBS "12-month rating"; XP a linha
    logo acima de "Target Price (R$/sh.)"; Morgan Stanley "Stock Rating"; Santander a palavra sozinha debaixo do título);
  - a tabela de cobertura, só na linha do próprio papel (o setorial da XP traz o bloco de cada empresa longe do começo);
  - a frase da casa ("We reiterate our Neutral rating", "reinforcing our Buy rating") nos primeiros 8 mil caracteres, se
    todas concordarem.

  **"Safra view. Neutral for the shares." é a leitura do resultado, não a nota.** Quadro com ticker de outra empresa da
  B3 nunca vale (o setorial da XP é salvo com o nome de cada empresa, e a Track&Field recebia o Buy do Mercado Libre);
  ticker de fora da B3 no quadro ("ORA" da Aura, "ERJ" da Embraer) não contradiz. O ticker deduzido do nome entra com o
  papel da `PAPEL_DA_EMPRESA` (o acervo diz BTGH, o quadro diz BPAC11). BTG, BBI e Itaú BBA leem a nota de um rótulo
  fixo no próprio extrator e não mudaram. Medido em 24/11/2026 nos relatórios de empresa, correções de verdade: 258 na
  Safra (124 com ticker), 34 na XP (20), 24 na UBS (24), 4 no Santander (3) e 3 no Morgan Stanley; mais 44 relatórios
  que só mudaram porque estavam vazios (ver abaixo). Nos 932 pares casa x empresa com palavra em 12 meses, a última nota
  muda em 36, e os 6 que ficam sem nota são "Restricted", "Under review" ou "Not rated" no próprio relatório. O Guia e
  o consenso da página do ativo leem o Supabase e mudam com a publicação; o Sistema de valor vem do universo, na rodada
  da noite seguinte. Testes em `tests/sellside-recomendacao.test.mjs`.
- **Ensaio do indexador**: `SELLSIDE_SAIDA=<arquivo.json> node scripts/sellside.mjs --pasta=cache/sellside-sync` grava
  o índice e o registro ao lado do arquivo, lendo o registro de verdade (só relê o que mudou de versão) sem gravá-lo.
  Índice e registro andam juntos: registro novo ao lado de índice velho faria a rodada das 7h achar que já releu tudo.
  Reler as cinco casas acima levou 19 s com os textos já baixados; frios, eles descem a uns 2 s cada com 24 leitores.
- **Texto que não desceu do Drive não vira registro** (desde 24/11/2026). O Drive em modo streaming entrega o arquivo
  que ainda não baixou como erro ou vazio, e o item feito disso sai sem moeda, ticker, alvo nem nota. Antes ele ia para o
  registro com a data do arquivo e nunca mais era relido: em outubro de 2026 foram 391. Agora fica o item que o registro
  já tinha (relido na rodada seguinte), item novo entra vazio no índice e fora do registro, e a rodada diz quantos foram.
  A subida de versão de 24/11 releu os 181 vazios de Safra, Santander, UBS e XP; **os 210 de BTG e BBI (70 de empresa)
  continuam vazios** até alguém mandar relê-los (item com `moeda` nula no registro).

### CVM: quatro armadilhas, todas silenciosas

1. **O plano de contas muda por setor e o CÓDIGO muda junto.** Patrimônio
   líquido é `2.03` na Petrobras e `2.08` no Itaú; lucro é `3.11`, `3.09` e
   `3.13` conforme a empresa. Mapeando por código, o Itaú saía com "patrimônio
   líquido" de R$ 2.350 bilhões, que é a conta de passivos financeiros ao custo
   amortizado. **A descrição é estável entre os planos; o código não é.**
2. **Nem a descrição é uniforme.** Bradesco escreve "Lucro ou Prejuízo Líquido
   Consolidado" e "Receitas **de** Intermediação"; Itaú escreve "Lucro/Prejuízo
   Consolidado" e "**da** Intermediação". Os padrões toleram as duas formas.
3. **Holding não publica consolidado.** Taesa e outras 184 empresas só têm
   demonstração individual. A individual entra como reserva, carimbada em
   `consolidado: false`, em vez de a empresa sumir da tela.
4. **A B3 devolve o CNPJ sem o zero à esquerda** (13 dígitos) e a CVM com 14.
   Toda empresa com CNPJ iniciado em zero era descartada sem aviso: o
   casamento parava em 319 das 438 companhias. Com o zero completado, 597.

**O ITR traz o trimestre E o acumulado do ano, com a mesma data final.** No
2T26 a Petrobras aparece duas vezes: 01/01 a 30/06 com R$ 293,2 bi e 01/04 a
30/06 com R$ 169,5 bi. Chaveando só pela data final as duas colidiam e ficava a
última lida, por acaso. Vence sempre a janela mais curta, que é o trimestre
isolado. **A CVM não publica ITR do quarto trimestre**: ele é derivado do anual
menos os três, e sai marcado como derivado. E **28 das 626 companhias só
publicam o acumulado**; nessas o trimestre é isolado por subtração, senão o 3T
delas somaria nove meses ao lado do 3T de quem publica três.

**Banco não tem EBIT e trimestre não tem ROE comparável.** "Resultado antes do
resultado financeiro" não existe no plano de banco, onde o resultado financeiro
É a operação. E ROE de trimestre isolado mede lucro de três meses contra
patrimônio de um instante: ao lado do ROE anual, engana. As duas colunas somem
em vez de aparecer erradas.

**Receita de banco e de seguradora fica em campo separado.** "Receita de Venda
de Bens" e "Receitas de Intermediação Financeira" não são a mesma grandeza e
não podem cair na mesma linha do gráfico. Cada período sai carimbado com o
plano, e a tela troca o rótulo da coluna conforme ele.

### O roteador tem um módulo próprio, e é por causa disto

`app/js/rotas.js` existe porque a leitura da rota morava dentro do `main.js`,
onde não dava para exercitar sem navegador, e foi ali que passou um erro
silencioso: a regra genérica de "rota conhecida" vinha ANTES do caso do
`#/ativo/PETR4`, então o PETR4 era lido como **id de carteira**, o ticker
chegava nulo e a tela do ativo abria sempre na busca, sem erro nenhum no
console. Rota com alvo próprio agora é resolvida primeiro, e `ROTAS_COM_ALVO`
é onde se declara a próxima. O módulo não toca no DOM justamente para poder ser
testado em Node.

### Publicar em produção

```bash
npm run sellside && npm run publicar:ativo
SO_DEPLOY=1 bash scripts/cotacoes-diarias.sh   # sobe o main commitado + os pacotes gerados
```

Desde 10/11/2026 o deploy sai da cópia limpa `~/gtf-prisma-deploy` (ver "Tarefa automática"). Desde 24/11/2026 o
commit que sobe vai também para o main do GitHub (`origin`, GodoyD2/gtf-prisma, privado), no fim do deploy de código
(`SO_DEPLOY` e a rodada da noite; a do pregão não muda o commit): o GitHub fica igual ao que está no ar. Só avança, sem
força; falha vira aviso e não derruba a publicação. De 05 a 24/11 ninguém enviava, e o GitHub ficou 329 commits atrás.
**O GitHub NÃO publica** (`"git": { "deploymentEnabled": false }` no vercel.json, 24/11/2026): o projeto da Vercel
continua ligado ao repositório, e cada push no main virava um deploy de produção feito do GitHub, que não tem os
GERADOS (`research/dados.js` e `historico/` estão no .gitignore; os pacotes de `api/` lá são os da última vez que foram
commitados). Em 24/11/2026 o primeiro push depois de 19 dias derrubou o site (dados.js 404) por uns minutos, até o
`vercel promote` do deploy feito pela linha de comando. Não religar: quem publica é o `cotacoes-diarias.sh`.
`vercel --prod --cwd ~/gtf-prisma` ainda funciona, mas sobe a pasta de trabalho com o que estiver
pela metade nela: evite.

**A pasta `cache/` inteira está no `.vercelignore`, e isso derrubou a produção
uma vez.** Arquivo na raiz do projeto vira estático PÚBLICO na Vercel, e
`cache/sellside.json` ficaria baixável em `/cache/sellside.json`, entregando
research de terceiros a quem soubesse a URL. Só que **o COTAHIST e a base do
simulador moram na mesma pasta**: excluir tudo levou os dois junto, sem erro
nenhum. `lerHistoricoLocal` passou a devolver `{ series: {} }`, o cliente caiu
no fallback de TRÊS MESES da brapi (é o único range que o plano em uso aceita)
e a carteira de dividendos, montada em 02/06/2025, apareceu na tela começando em
05/06/2026. O simulador respondia com a base vazia pelo mesmo motivo.

O conserto é `npm run publicar:cache`, que grava `api/_dados-carteira.cjs`
(COTAHIST e eventos societários) e `api/_dados-simulador.cjs` (a base do
backtest). **CommonJS de propósito**: `lerHistoricoLocal` e o `base()` do
simulador são síncronos e estão no caminho de várias telas; `createRequire`
mantém isso síncrono, enquanto `import()` obrigaria a tornar assíncrona uma
cadeia inteira de chamadas. Como qualquer arquivo em `api/` começando com `_`,
eles entram no bundle e não são servidos: conferido depois do deploy, os dois
devolvem 404 de verdade, com corpo `NOT_FOUND`.

**Toda vez que um coletor rodar, republique o bundle correspondente.** São três
e é fácil esquecer o do meio:

```bash
npm run publicar:cache    # cotahist, eventos, base do simulador
npm run publicar:ativo    # acervo de research, fundamentos, ações, setores, universo e fichas
node scripts/publicar-producao.mjs   # transações, que moram no Supabase
```

Em produção os dados entram por `api/_ativo-dados.js`, que por estar dentro de
`api/` e começar com `_` vai para o bundle da função e não é servido. Conferido
depois do deploy: os três caminhos devolvem 404 de verdade, com corpo
`NOT_FOUND` e não o `index.html` do fallback de SPA.

O módulo publicado é **enxuto**: só os registros atribuídos a uma empresa (5.256
dos 10.940), mais as contagens por tipo. Setorial e macro entram como número,
porque a tela os soma no tamanho do acervo e nunca os consulta. São 5,7 MB.

Os leitores tentam o arquivo de `cache/` primeiro e caem no bundle quando ele
não existe, que é o caso da Vercel. `estadoDoAcervo` calcula a quebra por tipo
quando ela não vem pronta, senão o resumo apareceria em produção e sumiria no
desenvolvimento.

### Consenso é a foto de hoje

`api/_sellside.js` agrupa por EMPRESA (o prefixo do ticker), não por papel: um
relatório da Petrobras vale para PETR3 e PETR4, e agrupar por papel partiria o
consenso pela classe da ação. O consenso usa **a última palavra de cada casa**,
e casa que não fala há mais de um ano sai dele e fica só na cobertura.

**Mesma empresa, mesma casa, mesma data vira um registro só.** O acervo tem o
mesmo relatório em português e em inglês, variantes com `#2` no nome e versões
`ERRATUM`. Sem juntar, quem publica em dois idiomas entra duas vezes e enviesa
o preço-alvo mediano; vence o registro mais completo e, no empate, a errata.

**Moeda não se mistura.** Casa que cobre a ADR publica em dólar: o Santander
escreve `Target Price US$24.00 / R$60.00` na mesma linha e o Itaú deu à Vale
alvo 18 contra preço 13,78, que são dólares de Nova York. Só alvo em real entra
na mediana e no gráfico; a linha continua na tabela, marcada "ADR" e esmaecida,
porque a opinião vale e só não se soma com as outras.

**O preço vem da base do simulador, não do cotahist.** `cache/cotahist.json`
tem os 163 papéis das carteiras; das 212 empresas com research, a maioria abria
sem cotação por isso. `cache/simulador-precos.json` tem 646 papéis desde 2020 e
cobre 180 delas. `api/_precos-ativo.js` resolve emissor em papel negociado
(o acervo às vezes só sabe "PETR"), segue papel renomeado pela tabela
`herdados` (ODPV3 vira SAUD3, PETZ3 vira AUAU3) e aceita ticker com dígito no
prefixo, porque **B3SA3 não casa com "quatro letras mais número"** e a B3, uma
das mais cobertas do acervo, abria sem gráfico. As 32 sem preço são em geral
empresas que as casas cobrem mas que não negociam na B3 (Nu Holdings, Afya,
StoneCo, Globant).

**O último preço é o de D-1, e a data vai na tela.** O COTAHIST só sai depois
do fechamento e relatório de research é sempre mais antigo que o pregão
corrente. Comparar preço-alvo com preço sem dizer de quando ele é faz o
potencial parecer de agora.

**A busca aceita nome de empresa, não só ticker.** Ninguém guarda que a Rede
D'Or é RDOR3 ou que o Inter é INBR32. O nome vem do catálogo da B3, que tem um
nome por emissor, e não do acervo, que escreve de oito jeitos diferentes.

**Preço-alvo fora de escala do papel é atribuição errada, não opinião.** A
trava de nome não pega tudo: "Rede D'Or - Safra" é um relatório da CSN e passou
porque a palavra "rede" aparece solta no texto. Cinco variantes de casamento de
nome foram medidas contra os 6.019 relatórios de empresa e todas barravam
material legítimo (frase inteira: 365; só cabeçalho: 113; palavra inteira: 19),
então a defesa mudou de lugar: o sintoma inconfundível é alvo de R$ 8,30 num
papel a R$ 47. A faixa aceita (0,25 a 6) saiu da distribuição real de 4.132
pares alvo/preço, cujo percentil 0,1% é 0,36 e o 99,9% é 3,98; a chamada
baixista mais extrema de verdade é 0,33 (Raízen pela UBS) e a otimista 5,0
(Armac pelo Santander). O registro não some: sai do consenso e do gráfico e é
contado à parte.

**O acervo tem arquivo com o nome trocado, e são 50.** "Petrobras - Safra -
04-05-26.txt" é um relatório da Bradsaúde e cita "Petrobras" zero vezes; o
preço-alvo de R$ 13,50 dela entrava no consenso de uma empresa que negocia a
R$ 47. "Klabin - Itaú BBA" é um setorial de celulose e "Movida - Itaú BBA" é um
índice de preços de carros. Por isso o nome do arquivo só serve para deduzir a
empresa quando alguma palavra dele aparece no próprio documento; quando não
aparece, vira pendência em vez de atribuição errada.

**O gráfico de preço-alvo é em degrau.** Ligar duas publicações com uma reta
inventaria uma trajetória que a casa nunca disse; o degrau mostra o que ela
sustentava em cada dia, que é o último número publicado até publicar outro.

### Múltiplos: P/L e EV/EBITDA (`api/_multiplos.js`)

**A base é os últimos DOZE MESES, não o último exercício.** P/L sobre o ano
fechado pode estar oito meses atrasado. Quatro trimestres seguidos acompanham o
que a empresa já publicou; só cai no anual quando não há quatro. Dívida e caixa
são foto, valem os do balanço mais recente e não a soma.

**EBITDA é EBIT mais depreciação, e a depreciação vem da DVA.** A DRE não a
isola. Sem a âncora `valor adicionado total a distribuir`, DVA vazia é
indistinguível de empresa que não deprecia, e o EBITDA sairia igual ao EBIT.
Os quatro trimestres de 2025 da Petrobras somam exatamente os R$ 230,0 bi do
anual; antes do casamento de vão por campo davam R$ 349,6 bi, porque a DRE vem
isolada e a DVA vem acumulada no mesmo arquivo.

**Valor de mercado de empresa com duas classes tem quatro caminhos, nessa
ordem.** As duas classes com preço próprio: soma direta. Só a unit negociando:
`total x preço da unit / ações por unit`. Uma classe só: a outra entra pela razão
de provento entre elas. Nada disso: paridade, marcada como aproximada na tela.
A ordem não é preferência estética, é quanta suposição cada caminho carrega.

**A composição da unit é derivada do DIVIDENDO, não de tabela escrita à mão.**
Não existe campo na B3 dizendo que a ENGI11 é uma ON mais quatro PN, mas o
provento é publicado por ISIN e o da unit é a soma do que as ações dentro dela
recebem: a Energisa paga 0,10 na ON, 0,10 na PN e 0,50 na unit. Conferido nos
casos em que as três pontas negociam, o valor de mercado calculado pela unit bate
com o calculado classe a classe em 0,4% no Santander e exatamente na Klabin.

**Três erros que essa ordem corrigiu, todos medidos contra o mercado:**

| papel | antes | depois | causa |
| --- | --- | --- | --- |
| ENGI11 | R$ 119,5 bi | R$ 23,9 bi | cada uma das 2,5 bi de ações precificada pela unit inteira |
| TFCO4 | R$ 12,0 bi | R$ 2,0 bi | ON e PN tratadas como equivalentes, e a PN paga 10x mais |
| IGTI11 | R$ 3,7 bi | R$ 9,7 bi | o inverso: unit lida como ação solta |

**A causa raiz dos três era `serieDoAtivo` sendo usada como teste de
existência.** Ela é tolerante de propósito, porque a busca da tela pede "PETR" e
quer o papel mais negociado da empresa. O cálculo de valor de mercado pergunta
outra coisa, "a classe ENGI3 tem preço próprio?", e a tolerância respondia SIM
com o preço da ENGI11. Por isso existe `serieDoAtivo(t, { estrito: true })`, e
`precoDaClasse` mora no módulo de preço em vez de ser remontada no `server.js` e
no `api/ativo.js`, onde uma das duas podia esquecer o modo estrito.

**O erro da paridade foi medido, não estimado.** Onde as duas classes negociam:
GOAU4 vale 1,10 vez a GOAU3 e BRAP4 vale 1,18 vez a BRAP3, as duas com dividendo
igual. É um desvio de dez a vinte por cento sobre a fatia NÃO negociada, que na
Cyrela são 15% do capital e valem 3% do valor de mercado. Recusar o número
custaria mais do que esse erro. O caso perigoso, a classe que vale dez vezes a
outra, é justamente o que o provento revela e o passo anterior já resolveu.

**Empresa financeira não tem EV, e o plano de contas não basta para saber
disso.** A dívida líquida subtrai "aplicações financeiras" do endividamento, o
que faz sentido numa indústria, onde aplicação é caixa sobrando, e é falso num
banco, onde é a carteira. A BR Partners escritura pelo plano industrial e saía
com R$ 1,2 bi de caixa líquido sobre R$ 17 bi de aplicações e EV/EBITDA de 174
vezes; a Porto Seguro, com R$ 14,5 bi de caixa líquido que são reservas técnicas.
Quem separa é a classificação setorial da B3: intermediário financeiro,
seguradora e resseguradora perdem EV e EV/EBITDA. O arquivo de setores é chaveado
pelo **emissor**, não pelo papel.

**Um trimestre extraordinário sequestra o múltiplo dos doze meses.** A Klabin
perdeu R$ 497 milhões de câmbio num trimestre e aparece a 43 vezes lucro; a
Vitru ganhou R$ 795 milhões e aparece a 1,9; a Usiminas está a 48 vezes EBITDA
por um trimestre de impairment. Os números estão aritmeticamente certos e nenhum
descreve a empresa. O cálculo não muda: a tela declara quando um trimestre
responde por mais de 60% (ou menos de -20%) do lucro ou do EBIT do período. São
33 das 212 empresas, o que mostra que não é caso de exceção.

**Valor de mercado não depende da CVM.** Trinta e uma empresas do acervo não têm
demonstração na CVM porque o emissor é de fora (Nu Holdings, StoneCo, Afya). Sair
cedo por falta de balanço apagava também o valor de mercado delas, que só precisa
de preço e quantidade de ações.

**A quantidade de ações vem da B3, nunca da CVM** (`npm run acoes`). O
suplemento do emissor devolve `numberCommonShares` e `numberPreferredShares`
sempre em unidades. O arquivo de composição de capital da CVM tem a mesma
informação **sem coluna de escala**: metade digita em milhares, e a MESMA
companhia troca entre trimestres (Bradesco em 2024, Petrobras entre o 1T e o 2T
de 2021). Errar isso não gera erro visível, gera P/L de 0,02 ou de 20.000. A CVM
entra só para a ação em tesouraria, que a B3 não publica, e a escala dela é
resolvida contra o número da B3, que é a única âncora. Tesouraria acima de 15%
do capital é erro de digitação e é ignorada com aviso.

Lucro negativo não produz P/L, produz número sem significado. Conferido: PETR4 a
4,4x lucro e 3,3x EBITDA, CYRE3 a 4,3x, Itaú sem EBITDA, WEG com caixa líquido.

**O coletor de ações grava a UNIÃO com a rodada anterior.** Mesmo motivo do
coletor de eventos: a B3 corta o IP depois de algumas centenas de consultas e
devolve erro de rede, não 429. Sem isso uma rodada estrangulada gravaria um
arquivo menor sem nenhum sinal, e as empresas perdidas ficariam sem valor de
mercado na tela. Perda acima de 10% dos emissores sai com código de erro.

### P/L projetado sai do lucro por ação das casas

A tabela de projeções do relatório é lida por **alinhamento de coluna**, não por
ordem de aparição: o fim de cada número é casado com o fim da coluna do ano mais
próxima (tolerância de 9 caracteres) e a linha só é aceita com 60% das colunas
preenchidas. Ler em sequência embaralhava ano com valor em qualquer tabela que
tivesse célula vazia. Cobertura: Santander 100%, UBS 92%, BTG 89%; Itaú BBA, BBI
e XP não publicam a tabela em texto e não têm nenhuma.

O múltiplo projetado é preço dividido pela **mediana do lucro por ação** daquele
ano entre as casas, só em real, uma projeção por casa (a mais recente). CYRE3
sai a 5,2x para 2026 com LPA de R$ 4,56, que é o número da tabela do BTG.

**Em papel cotado por unit, o lucro por ação das casas é POR UNIT.** Conferido
pelo produto do LPA com o P/E que elas mesmas publicam: ele reproduz o preço da
unit em ENGI11, KLBN11, SANB11, BPAC11, ALUP11 e TAEE11, com razão entre 0,98 e
1,09. Então dividir o preço da unit pelo LPA está certo, e não se corrige por
ações por unit.

**Mas nem toda casa usa a mesma base, e a mediana entre bases não quer dizer
nada.** Na Energisa a Santander publica LPA 0,78 com P/E 16,4, o que implica um
papel a R$ 12,79 quando ele negocia a R$ 47,50. Misturado com a UBS, isso punha
o P/L 2026 da Energisa em 21,6 vezes contra 11,1 do corrente. O teste é o
produto do LPA pelo P/E da própria casa contra o fechamento da B3 na data: erro
acima de 30% é outra base ou extração ruim, e fica fora. Quem não publica P/E
entra, porque não dá para conferir e barrar custaria as casas que publicam
menos. Depois do filtro, a razão entre o P/L corrente e o de 2026 tem mediana
1,06 nas 130 empresas que têm os dois.

**Ano já fechado não é projeção.** `projetado` marca o ano contra a data DO
RELATÓRIO, então um documento de 2025 traz 2025 como estimativa e ele continuava
sendo o primeiro cartão da tela: vinte empresas exibiam "P/L 2025E" em setembro
de 2026.

**A tabela de anos que vale para uma linha é a última ACIMA dela, não a última
do documento.** Relatório com duas caixas (a da empresa e a de um par, ou uma em
real e outra em dólar) fazia as linhas da primeira serem lidas contra as colunas
da segunda. 37% dos relatórios com projeção têm mais de uma caixa. O produto
LPA vezes P/E confere: 98% no BTG, 90% no Santander.

**O preço que a casa imprime perde para o fechamento da B3.** Medido no acervo:
95,2% dos relatórios com preço em real batem com o fechamento do dia dentro de
10%, e os 4,8% restantes são erro de extração, não divergência de fonte. A UBS
erra 9 das 11 vezes em que imprime preço em real (o extrator genérico dela quase
nunca acha o número, e quando acha erra). O estrago aparecia na coluna
"Potencial": alvo de R$ 25 sobre um preço lido como R$ 3,90 virava +541%. O
potencial da tabela por casa passou a ser medido contra o fechamento, que é o
mesmo número que a trava de escala já usava. O preço do documento sobra só onde
não existe série, que é o caso das empresas de fora.

### O acervo resolve a empresa errada, e o sintoma é mudo

O nome do arquivo é casado contra o catálogo da B3, e o catálogo só tem emissor
brasileiro. **"Nubank" casa exatamente com o pregão `NUBANK`, que é a NU
FINANCEIRA**, a subsidiária de crédito: os 26 relatórios da Nu Holdings ficavam
arquivados numa empresa que não negocia, e a tela abria sem preço, sem gráfico e
sem múltiplo, como se a companhia não existisse na bolsa. O preço da ROXO34
estava na base o tempo todo, com 766 fechamentos desde 2023.

`PAPEL_DA_EMPRESA`, em `api/_precos-ativo.js`, desfaz isso, e `emissorNegociado`
é o único lugar que traduz. Preço, quantidade de ações, setor e CVM passam todos
por ele; sem isso cada consulta remendaria o prefixo do seu jeito. São dez
empresas e 80 relatórios recuperados:

| acervo | empresa | papel |
| --- | --- | --- |
| NUFN | Nubank | ROXO34 |
| AUGO | Aura Minerals | AURA33 |
| CAWP | C&A | CEAB3 |
| MTSM | Grupo Mateus | GMAT3 |
| INTR | Banco Inter | INBR32 |
| BTGH | BTG Pactual (holding) | BPAC11 |
| MTPN | Multiplan | MULT3 |
| ADAG | Adecoagro | AGRO3 |
| CPFS | CPFL | CPFE3 |
| BRFS | BRF | MBRF3 |

**A tabela é escrita à mão pelo mesmo motivo da `SUCESSOES`**: não existe chave
que ligue "BTGHOLDING" a `BPAC11` sem alguém decidir que são a mesma coisa. Cada
linha foi conferida contra a base de preço antes de entrar, e empresa que de
fato não negocia mais fica de fora de propósito: Guararapes, Neoenergia, Azul,
Tecnisa, Serena e as estrangeiras sem BDR ativo (Stone, Afya, Arcos Dorados,
Globant, CI&T, BYMA). Para essas a ausência é a resposta certa, e são 22.

### Pares do setor (`api/_pares.js`)

Múltiplo sozinho não diz se está caro: o Itaú a 10 vezes lucro só significa
alguma coisa ao lado do Bradesco a 7 e do BTG a 14. A tabela põe o grupo na
mesma régua, marca a mediana e destaca a empresa aberta.

**Cada par passa pelo MESMO `multiplosDoAtivo`**, com as mesmas recusas. Nada é
buscado em outra fonte para "completar" a tabela: par que não fecha aparece com
traço, e é assim que o INBR32 aparece sem P/L no meio dos bancos, coerente com a
regra de BDR.

O recorte é o **segmento** da B3, que é como a mesa compara: "Bancos" não se
compara com "Seguradoras" mesmo os dois sendo Financeiro. Mas 19 dos 54
segmentos do acervo têm uma empresa só, então o grupo sobe para subsetor e
depois para setor quando fica com menos de três, e a tela diz qual recorte está
mostrando. Grupo grande é cortado pelos mais cobertos pelo acervo, com a empresa
aberta entrando sempre.

**P/VP entrou junto e é o motivo de a tabela funcionar para banco.** EV/EBITDA
não existe em intermediário financeiro, então sem ele a comparação de bancos
seria uma coluna de traços. A coluna de EV/EBITDA some quando o grupo inteiro é
financeiro. Conferido contra o mercado: Itaú 2,15x, Bradesco 0,99x, Banco do
Brasil 0,68x, BTG 2,92x, WEG 10,94x.

### BDR não tem valor de mercado a partir da B3

Para uma linha de BDR o suplemento responde com o registro do **programa**, não
com a companhia: `stockCapital` volta como `1,00` e o segmento como `BOLSA`. O
`totalNumberShares` de lá não é o capital do emissor estrangeiro, e multiplicá-lo
pelo preço do BDR produz um valor de mercado plausível e errado.

O sintoma apareceu no cruzamento entre corrente e projetado: o JBSS32 saía a 6,7
vezes lucro corrente contra 17,2 projetado, que é exatamente o que se espera de
uma base de ações contada a menos. Terminação 31 a 35 perde valor de mercado,
P/L e EV/EBITDA pelo caminho das ações daqui; desde 15/11/2026 eles vêm da seção
abaixo. A unit (terminação 11) não entra nessa regra, que é papel comum de
companhia brasileira.

### BDR: balanço da companhia lá fora (desde 15/11/2026)

`scripts/bdrs-sec.mjs` (`npm run bdrs:sec`, toda noite antes do universo) grava
`cache/bdrs-sec.json` (gitignored), e o universo põe os números na linha do BDR
no **passo 8b**, depois dos percentis e dos fatores (com as americanas no meio,
o percentil de ROE e de margem de toda ação brasileira mudaria; os rankings são
só de ação e unit). Pedido do dono: "BDRs como Nvidia, e seus dados... pra
calcularmos também quantas x lucro".

- **Balanço**: SEC, `data.sec.gov` (companyfacts, o XBRL do 10-K, do 10-Q e do
  20-F), aceita nome de cliente genérico no User-Agent. O `www.sec.gov` exige
  e-mail de contato e não é usado. A tabela `TICKER_LA_FORA` liga BDR a ticker,
  escrita à mão (o nome do pregão vem abreviado, "TAIWANSMFAC"); o CIK vem da
  busca da EDGAR (`efts.sec.gov`) e é conferido pela lista de tickers do próprio
  CIK. Conceito por campo em ordem de preferência, us-gaap e ifrs-full;
  trimestre isolado pela diferença dos acumulados (o 10-Q traz o fluxo de caixa
  só acumulado); trimestre de até 125 dias (o quarto da Pepsi tem 16 semanas);
  período de um ano dentro do 10-Q é doze meses corridos (Amazon), não exercício.
  A ExxonMobil virou holding em 2026: o histórico vem junto do CIK antigo.
  BDR novo na tabela: o ticker lá fora conferido na busca da EDGAR pelo nome do pregão, a olho. Em 23/11/2026
  entraram 26 (SpaceX SPCX, Anthropic ANT, SK hynix SKHY, Okta, Akamai, Boeing, Home Depot...), e a busca
  automática errava cinco (S&P Global dava Spire, AT&T dava Attovia, TEXAS INC dava Entergy Texas, Applied
  Digital dava Apollomics, Santander dava o do Chile). SpaceX, Anthropic e SK hynix ainda não têm demonstração
  estruturada na SEC: a página sai com preço e o motivo no lugar do múltiplo. O setor vem do `BDR_POR_SETOR`
  (simulador-setores.mjs) e o nome do `NOMES_DE_EMPRESA` (app/js/nomes.js): o do pregão vem cortado.
- **Inter, Aura e JBS N.V.** entregam ITR à CVM, em real: passam pela mesma
  conta das ações daqui (`indicadoresDaEmpresa`), com as ações da composição do
  capital no ITR, sem tesouraria.
- **Paridade** (BDRs por ação lá fora): fechamento atrasado da CBOE
  (`cdn-api.cboe.com`, JSON público, só para isso) x PTAX / fechamento do BDR no
  mesmo pregão, arredondada para o número limpo. A carteira do BDRX da B3 confere:
  a quantidade teórica é ações x paridade / 100 (NVDC34: 24,2 bilhões x 48 / 100).
  Perto da cotação (4%), vale a do BDRX, que erra menos (AVGO34 70); longe, a B3
  contou outra base e a coincidência engana (Meta: com as duas classes dá 24
  redondo, e a B3 conta só a classe A, paridade 28). A carteira do BDRX ficou com
  a paridade velha em DISB34, JNJB34, PEPB34 e MSBR34 depois do ajuste de julho
  de 2026. ROXO34 vale 1/6 de ação. Um pregão só pode cair no meio de duas paridades (FTNT dava 11,50
  em 13/11/2026, com o BDR 4% acima no dia): aí vale a mediana de ~50 pregões, com o fechamento de lá
  pela Nasdaq (`quote/<T>/historical`) e a PTAX de cada dia (FTNT: 12,03, paridade 12).
- **Indicadores**: valor de mercado = preço do BDR x paridade x ações / câmbio
  (PTAX do BCB, Olinda: USD, EUR, DKK, CAD); os múltiplos não dependem da moeda e
  os valores vão em reais. Banco, corretora, seguradora e, desde 16/11/2026, as credenciadoras com
  banco (StoneCo e PagSeguro: a despesa financeira é o custo de antecipar recebíveis, e somada de volta
  dava EV/EBITDA de 3) sem EV e dívida/EBITDA; no site, a alavancagem (ativo sobre patrimônio) no lugar.
  Doze meses de até 16 meses atrás valem, com a data na tela
  (quem só entrega o 20-F anual, e a Citi, com os trimestres de 2026 fora da API).
- **Doze meses do mesmo período** (16/11/2026): cada campo tem de terminar no fim do lucro. Conceito
  que a companhia deixou de usar ficava com o último valor, de anos atrás, e a conta misturava épocas:
  margem bruta da Amazon de 0,7% (lucro bruto de 2009), EV/EBITDA da KLA de 200 (operacional de 2015),
  payout da Qualcomm com os dividendos de 2013. Vale o primeiro conceito da lista com os doze meses do
  lucro; senão, exercício + acumulado do ano - acumulado do ano anterior (Disney); nenhum, o campo fica
  vazio (`velhos` nos avisos). Dividendos pagos também em `PaymentsOfOrdinaryDividends` (Alphabet,
  Qualcomm, ASML, Occidental, desde 2024). Sem o operacional: lucro antes do imposto + despesa de juros,
  o "EBIT" da Nasdaq (bate ao centavo na Chevron, J&J e KLA), menos em banco. Sem o lucro bruto: receita
  - custo das vendas, só a 2 pontos da margem bruta da Nasdaq (`lucroBrutoDe`: a da UnitedHealth dava
  88%, com o custo só de produtos, contra 31,5%; Chevron e ConocoPhillips também ficam sem).
- **Ações**: a contagem da capa (dei) da SEC. Sem ela, ou só com a média diluída do período,
  divergindo mais de 3%, vale a da Nasdaq (valor de mercado / último preço, as classes somadas): a média
  diluída da Coinbase dava 17% a mais. A Visa, que publica só por classe, sai pelos dividendos pagos
  sobre o dividendo por ação (`acoesPeloDividendo`): 1,93 bilhão de ações equivalentes à classe A, a base
  do lucro por ação dela, contra 1,80 da Nasdaq, que soma as classes sem a conversão (o P/L subiu de 32,8
  para 34,6). A Berkshire continua pela Nasdaq. Quem reporta fora do
  dólar negocia ADR lá fora, e a contagem tem de ser em ADR (TSMC 1 ADR = 5 ações; sem isso, R$ 58
  trilhões de valor de mercado). Varredura de 16/11/2026: o valor de mercado implícito de todos os
  BDRs fica a menos de 7% do MarketCap da Nasdaq (a diferença é o preço de segunda de manhã).
- **Dívida bruta, que falha fechada** (`dividaBrutaEm`): a total (LongTermDebt + curto prazo, ou a
  inteira, DebtLongtermAndShorttermCombinedAmount e o Borrowings do IFRS, sozinha); sem total, só com
  o longo prazo presente. Somar o que aparecesse dava 0,7 bilhão de dólar à Chevron (só o curto
  prazo, contra 33,5) e caixa líquido onde há US$ 20 bi de dívida líquida. Cada companhia marca de um
  jeito (a Qualcomm chama de LongTermDebt só o não circulante, o "combinado" do Walmart deixa de fora
  10,5 bi de curto prazo, P&G e Cisco dão o curto prazo inteiro em DebtCurrent): as composições
  possíveis (`COMPOSICOES_DE_DIVIDA`) são escolhidas pela **tabela trimestral da Nasdaq**
  (`company/<T>/financials?frequency=2`, guardada 6 dias em `cache/sec/nasdaq-trimestres.json`),
  usada só se o trimestre for o mesmo do balanço da SEC e o lucro dele bater (2%). Vale a composição
  da SEC mais perto da Nasdaq (até 15%); nenhuma perto, fica a padrão (a Nasdaq soma o dinheiro de
  clientes do PayPal e do Airbnb e o arrendamento da Micron); sem a padrão, a da Nasdaq (Caterpillar,
  que só marca por segmento; Oracle), e só com a de longo prazo presente e o curto prazo não maior que
  ela (`dividaSoNasdaqServe`: o "curto prazo" da PDD, 15,4 bi de dólares, é o que ela deve a lojistas).
  As composições com o arrendamento financeiro (`arrend*`) só preenchem quem não tem a padrão (Exxon,
  Coca-Cola, Mosaic); onde a dívida financeira existe, ela fica. A escolhida vale também no histórico
  do EV/EBITDA. Nasdaq um trimestre atrás da SEC (Exxon em 16/11/2026): a composição é escolhida no
  último trimestre das duas, conferido pelo lucro, e vale no novo pelo nome (`composicoesEm`). As
  escolhas ficam no cache (`escolhas`) e valem quando a SEC tem trimestre novo antes da Nasdaq; o que a
  Nasdaq dava sozinha fica de fora até ela publicar o trimestre. Sem a padrão, mais duas (16/11/2026):
  o saldo dos títulos (`instrumentos`, DebtInstrumentCarryingAmount: Western Digital, 0,79 bi) e as
  peças por instrumento (`pecas`, `pecasDeDivida`: conversíveis, empréstimos de banco, notas, em curto e
  longo), conferidas pelo longo prazo da Nasdaq (15%) com o curto não acima do dela, que leva o que se
  deve a lojistas e clientes. Linha que some do balanço zera: a entrega que traz a linha numa data e o
  balanço da data seguinte sem ela (a PDD quitou os conversíveis, a Rigetti o empréstimo). Sea: 1,8 bi
  (conversíveis, banco e dívida garantida); PDD e Rigetti, dívida zero.
- **Quem entrega 20-F e está em dia na SEC** (Alibaba, Spotify, Sea, PDD): a tabela anual da Nasdaq do
  mesmo exercício (`frequency=1`), na moeda da companhia pelo dólar do fim do exercício, conferida pelo
  lucro ou pelo patrimônio (2%), com as regras do trimestre. A dívida só pela Nasdaq também tem de
  ficar acima das peças que a SEC marca por instrumento (`pisoDivida`: na Alibaba, 221 bi de yuans de
  empréstimos, notas e conversíveis). Na reserva da Nasdaq (TSMC, StoneCo, PagSeguro), o EBITDA do
  exercício novo só vale se, no ano em comum, o da Nasdaq bater com o da SEC a 15% (TSMC: 4,8%, com
  depreciação e amortização do IFRS somadas por `depreciacaoDoAnoIfrs`); StoneCo e PagSeguro não têm
  o operacional na SEC e ficam sem.
- **Depreciação** (EBITDA, `escolherDepreciacao`, 16/11/2026): a Nasdaq confere, mas soma outras
  amortizações, e a escolha é entre as da SEC, nesta ordem: a padrão perto da Nasdaq (15%); a
  alternativa mais perto (`DEPRECIACAO_ALTERNATIVAS`, também sem a padrão: Microsoft, Alphabet, Oracle,
  Broadcom ganharam o histórico do EV/EBITDA assim); a diferença explicada por linhas que a SEC marca à
  parte e a Nasdaq soma (`DEPRECIACAO_EXTRAS`, a 5%: custo de contratos na Fortinet, Cloudflare, Cisco e
  Salesforce, arrendamento operacional na PepsiCo e na PDD, baixa contábil na Novo Nordisk); a linha
  inteira da SEC, não menor que a depreciação do imobilizado nem que a amortização de intangíveis
  (Netflix, sem o conteúdo, 0,4 contra 17,9; Mastercard; Uber; Freeport); a da Nasdaq quando a SEC só
  tem a depreciação do imobilizado e ela fica até 1,5 vez acima (Tesla, que marca a linha do fluxo num
  conceito próprio), ou quando a SEC não tem nenhuma e ela é pequena perto do operacional (até 10%:
  Spotify, Airbnb). Senão, sem EBITDA: CrowdStrike (a Nasdaq soma 0,45 bi de contratos a uma depreciação
  que a SEC não dá), Merck e Rigetti. O IFRS ganhou AdjustmentsForDepreciationAndAmortisationExpense (Rio
  Tinto: 6,6 bi; o conceito com a baixa contábil, que ela usa para outra coisa, dava 0,6).
- **DY do BDR** (`dyDoBdr`): o que a B3 pagou ao BDR nos 12 meses até o preço (data-com na janela)
  sobre o preço do BDR, já sem o imposto retido lá fora: fica em 0,6 a 0,7 do yield bruto da SEC
  nas americanas. A conta da SEC (dividendos pagos / valor de mercado) pegava só as preferenciais do
  Bank of America e zerava quem entrega 20-F em IFRS; vale só sem a consulta da B3 (GOGL34, com as
  duas classes misturadas no mesmo código). **Zero é "não pagou"**, e só com a B3 tendo achado o
  emissor: código que ela não conhece volta no mesmo formato, sem provento, com `codeCVM` "0"
  (`achou` no `cache/bdrs-proventos.json`). A consulta cobre todos os BDRs da tabela, não só os
  líquidos, porque o DY entra no prisma entre os BDRs. Duas classes no mesmo código (GOGL34 e GOGL35):
  com o mesmo valor por BDR em cada pagamento, é um provento só; valor diferente, "misturado". Yield de 12 meses de 5% ou mais num pagamento
  só sai na tela como "Um pagamento", não "Alto" (StoneCo: R$ 11,85 em abril de 2026, 26,6%).
- **Proventos pagos ao BDR**: `GetListedSupplementCompany` da B3 (o JSON vem dentro de uma string),
  uns 12 meses por consulta, somados em `cache/bdrs-proventos.json` (gitignored). **A B3 publica na
  unidade do BDR da data-com**, e muitos foram desdobrados em 2026 (Seagate 55:1, Dell 25:1, Booking
  25:1, KLA 10:1 e 5:1; Nike com grupamento 5:1): a data-com antes do evento leva a razão dele, a
  mesma do preço (`cache/simulador-eventos.json`), e o publicado fica em `valorPublicado`. Sem isso
  o pagamento de junho da Seagate saía 55 vezes o de setembro.
- **P/L projetado**: consenso Zacks publicado pela Nasdaq
  (`api.nasdaq.com/api/analyst/<T>/earnings-forecast`), em dólar por ação listada
  lá fora. O forward mais usado lá fora é o dos próximos 12 meses (NTM, soma dos
  quatro próximos trimestres); vão junto os dois anos fiscais seguintes. Cartão "Consenso lá fora"
  do site (16/11/2026, conferido na NVIDIA pelo dono): ano fiscal que não fecha em dezembro vai pelo mês
  do fim (jan/27, não "2027": o da NVIDIA vai de fev/26 a jan/27 e ficava com P/L acima do dos 12 meses);
  os 12 meses com a data do fim ("12 meses até jul/27": são os quatro trimestres ainda não divulgados, e
  em novembro o de out/26 da NVIDIA ainda conta); ano depois do segundo só com 5 estimativas ou mais (o
  jan/30 tinha 3 e era a barra em destaque); e nada do P/L contábil ao lado do projetado. O lucro da
  Zacks é o dos analistas e muda de critério por companhia: na NVIDIA, sem itens não recorrentes (US$
  6,90 por ação em 12 meses, contra 8,00 do contábil); na CrowdStrike, perto do contábil. Na página
  do Ativo aparece quando as casas daqui não projetam (Inter fica com as daqui).
- **20-F que a SEC não estruturou: o exercício pela Nasdaq** (16/11/2026, pedido do dono: ROXO34 e
  XPBR31 "completos, como os outros"). Nu, XP, Stone e PagSeguro entregam o 20-F em IFRS, e a API
  estruturada da SEC (companyfacts) parou no exercício de 2024 para todas: a XP protocolou o 20-F de
  2025 com XBRL em 29/04/2026 e a API segue em 31/12/2024. O arquivo original fica no www.sec.gov,
  que exige e-mail de contato e não é usado. Com o balanço da SEC velho (mais de 16 meses),
  `reservaNasdaq` lê a tabela anual da Nasdaq (`company/<T>/financials?frequency=1`, milhares de
  dólares, lucro já do acionista da companhia) e usa o exercício mais novo **só se o ano em comum
  bater com a SEC** (lucro e patrimônio a menos de 1,5%): a Nu bate ao dólar; quem reporta em real
  volta pela PTAX do fim do exercício e fica de 0,2% a 0,3% da SEC. As ações (as classes somadas) são
  o valor de mercado da Nasdaq dividido pelo último preço dela, conta conferida na NVIDIA (dá as
  24,1 bilhões da capa do 10-Q, exatas); o "Total Shares Outstanding" da Nasdaq conta só a classe
  listada (Nu: 3,8 contra 4,86 bilhões). `fonte: 'SEC e Nasdaq'` no cache e no universo, com o aviso
  do exercício. Sem EBIT (EV/EBITDA fica de fora) e sem dividendos pagos (DY fica de fora). Em
  16/11/2026: ROXO34 a 22,2x o lucro de 2025 (12,7x o projetado), XPBR31 a 8,8x, PAGS34 a 6,2x,
  STOC34 a 4,7x.
- **Trimestres de quem só entrega o 20-F** (25/11/2026, pergunta do dono: "por que não tem balanços trimestrais da
  TSM?"). A SEC só estrutura o balanço ANUAL do emissor estrangeiro (20-F); o trimestre sai em 6-K, comunicado sem
  dado estruturado, e a tabela trimestral da Nasdaq volta vazia para eles: 19 BDRs com `soAnual` ficavam sem trimestre
  nenhum. Agora vêm do Yahoo (`fundamentals-timeseries`, pelo `jsonDoYahoo`; `scripts/_trimestres-yahoo.mjs`, puro,
  testes em `tests/trimestres-yahoo.test.mjs`), na moeda da companhia, e só entram com os EXERCÍCIOS do Yahoo batendo
  com os da SEC a 1,5% nos anos em comum (o exercício que veio da Nasdaq não serve de gabarito). O lucro é a linha do
  Yahoo que bate (do acionista comum; o líquido na Alibaba, na Baidu e no Santander); a receita é conferida à parte e
  sai vazia se não bater (Nu, StoneCo, Santander). Em 25/11/2026: 16 com trimestres; ficam sem, com o motivo no
  relatório (`semTrimestres`), Rio Tinto e Sibanye (divulgam por semestre) e Sigma Lithium (o Yahoo em dólar, a SEC em
  dólar canadense). O Yahoo só devolve cinco trimestres: os conferidos ficam em `cache/sec/yahoo-trimestres.json` e a
  união faz o histórico crescer e segura a noite sem resposta; se o Yahoo responder e NÃO bater, o guardado sai.
  **É só o que a tela mostra**: o bloco fica no fim do laço de cada BDR, e `soAnual`, os doze meses, o balanço e os
  múltiplos continuam os do exercício (o P/L da TSMC segue sobre o lucro de 2025). Na página, a coluna de 12 meses
  desses BDRs leva a data ("12 meses até 3T26") e a nota diz a fonte (`trimestralFonte` no cache, `triFonte` no
  pacote). `BDRS_SEM_YAHOO=1` ensaia sem o Yahoo. Passar os múltiplos para os 12 meses é decisão à parte.
- **P/L e P/VP no tempo** (`multiplosNoTempoSec`): o preço do BDR volta à escala de hoje pelos
  eventos do BDR (sem isso a NVIDIA saía a 606x em dez/22), o balanço vale da entrega (ou fim + 45
  dias), e a série só sai se o último ponto fechar com o P/L e o P/VP de hoje (2%). Quem só entrega
  o anual (TSMC, ASML, Spotify, Rio Tinto, PagSeguro) entra pelos exercícios, cada um a partir da
  entrega do relatório (ou fim + 120 dias), sem EV/EBITDA, com o câmbio da moeda dela dia a dia
  (`fxLongo`: PTAX do euro e da coroa; dólar de Taiwan, yuan e rand pelo FRED cruzado com a PTAX).
  Contagem de hoje vinda da Nasdaq: a série da SEC vai para a escala de hoje só com escala
  explicável (perto de 1, ou razão de ADR redonda a 5%) e com o lucro por ação implícito sobre o
  publicado constante entre exercícios (6%), na mesma base da série (básica ou diluída), o teste que
  não depende da escala. A série (`acoesNoTempoSec`, 16/11/2026): a capa atual (a da Tesla conta as
  ações restritas do plano do Musk, e é ela que dá o valor de hoje), sem o último ponto que despenca sem
  a média acompanhar (a da Alibaba de 2026 veio dez vezes menor); capa velha não vale (a do Mastercard
  parou em 2010, a da Nike em 2015, só a classe B); sem capa, a média ponderada na base de hoje (diluída
  para quem tem a contagem pela média diluída, senão a básica, que na Coinbase não pula com as
  conversíveis), do trimestre, do exercício, do IFRS (PagSeguro, XP, Nu); por último, pelo dividendo
  (Visa). Erro de escala da SEC volta para a escala da entrega mais nova (a PDD deu as ações em milhares
  no 20-F de 2024; a PagSeguro, mil vezes a mais até 2024). 100 BDRs com a série em 16/11/2026; ficam
  sem a Berkshire (nenhuma contagem na SEC desde 2015) e a StoneCo (a recompra de 2025 não está na SEC).
- **Receita trimestral da Nu pelo 6-K** (30/11/2026, pedido do dono): o TotalRevenue do Yahoo para a Nu é juros líquidos mais
  tarifas (US$ 5.632 mi em 2023, contra 8.029 da receita total do 20-F), e nenhuma linha dele bate. `scripts/_trimestres-6k.mjs`
  (puro, testes) lê a DRE do balanço em HTML (`nufs<n>q<aa>_6k.htm`), pelo `bdrs-sec.mjs`, com o SEC_CONTATO; documento lido fica em
  `cache/sec/6k-NU.json`. O 4T é o exercício menos os nove meses, e o ano só vale se os trimestres fecham com o acumulado e a
  soma bate com o exercício a 1,5%. Em 2025 a soma é 0,8% menor que o exercício da base (15.775 contra 15.905, da Nasdaq). StoneCo e
  Santander ficam sem: a SEC não dá a receita anual deles, e não há gabarito.
- **Múltiplo do BDR além dos 5 anos** (26/11/2026, pedido do dono: "n tem como aumentar o histórico do p/l das empresa
  lá de fora?"; as janelas 10A e Máx do gráfico ficavam apagadas). O BDR quase nunca existia antes de 2020, mas a ação lá
  fora e o balanço da SEC sim (desde 2009). `multiplosNoTempoSec` faz a mesma conta com o preço DELA
  (`historico/velas-fora`, último fechamento do mês, já na escala de hoje), levado à moeda do balanço (`porDolarLongo`:
  FRED, PTAX do dólar ou PTAX do dólar sobre a da moeda), e `emendaDoLongo` põe os meses de antes do primeiro mês do
  BDR na frente da série de 5 anos, que fica intacta. Três travas, todas com o motivo no relatório
  (`semMultiploLongo`): a série de lá tem de reproduzir a do BDR nos meses em comum (mediana de 4%, 12 comparações);
  sem degrau no mês da emenda (20%: a Amphenol tinha o começo da série do BDR no dobro); e **só até onde os
  desdobramentos conferem** (`limiteDosSaltos`): a contagem de ações da SEC vai à escala de hoje por saltos de razão
  redonda, sem saber se houve desdobramento, e os saltos são casados com os do Yahoo (`events=split`, guardados 7 dias
  em `cache/sec/yahoo-splits.json`); no primeiro que não casa, o passado para ali. Foi essa conferência que nasceu do
  primeiro ensaio: o 7 por 1 da Apple (2014) não estava na lista de razões e o P/L de 2010 saía 3,0 no lugar de 21,1
  (o 7 entrou em `REDONDOS`). Sai em `historico/bdrs/<BDR>.json` (gravado pelo próprio `bdrs-sec.mjs`, pasta de troca
  em `cache/`; em ensaio, `<BDRS_SAIDA>-longos/`), que a página do BDR baixa para o gráfico; tabela e lente continuam
  com os 5 anos do pacote. A nota do gráfico diz até quando o múltiplo é pelo preço da ação lá fora. Conferido:
  Apple 21,1 em dez/2010, Microsoft 11,6, JPMorgan 10,5. Quem só entrega o 20-F vai até onde há exercícios (TSMC e
  ASML desde 2017). P/L de 70 da Coca-Cola e de 224 da J&J em dez/2018 são o lucro contábil da reforma tributária
  americana, não erro. Testes em `tests/bdrs-multiplo-longo.test.mjs`. Com a cobrança ligada, a pasta ainda é pública
  (não entrou no `historico-pago`).
- O Guia de BDRs ganhou valor de mercado e múltiplos (conjunto Valuation); o
  Completo continua igual ao PDF.
- **Página do BDR no site público** (`research/#/acao/<BDR>`, 16/11/2026, pedido do dono: "os BDRs tão
  praticamente sem dados algum"). Campos do pacote em `extrasDoBdr` (site-dados): cadastro da SEC
  (`data.sec.gov/submissions`: sede, atividade, bolsas, fim do exercício), paridade e ações lá fora,
  `triLaFora` (o trimestre de lá contra um ano antes, ou o exercício), `lucroAnos` (exercícios em reais
  ao câmbio do dia), e nos três da CVM (Inter, Aura, JBS N.V.) os trimestres isolados do
  `consultarFundamentos` (`mesesDoFluxo` 3, o 4T pela DFP), num campo só por companhia, o da base do
  lucro do universo: misturar controladores e consolidado entre trimestres tirava a JBS de 9,17 para
  8,68 bi. Entram só se os quatro últimos somarem o lucro de 12 meses da tela (0,5%); fora isso,
  `projLaFora`, `retLaFora` (12 meses do BDR = ação lá fora x dólar) e `provB3` (a B3 achou o emissor).
  Na tela: o consenso lá fora no lugar do Sistema de valor (quem espera prejuízo mostra o lucro por
  ação, não P/L); sem recomendação da equipe o cartão dela sai (`.visao-2`); lente "Dólar no retorno"
  no lugar da sensibilidade a juros; Valor sem a série de 5 anos mostra o P/L de hoje e, só no texto,
  o do consenso (sem barras lado a lado, ver o cartão abaixo); BDR em prejuízo usa a régua do P/VP; Endividamento sem EBITDA mostra o caixa ou a
  dívida líquida; "Voltou ao lucro" quando o exercício foi prejuízo e os 12 meses mais novos, lucro
  (só em quem não tem trimestre). No lugar do traço, o motivo (`semMultiplo`, 16/11/2026): "prejuízo"
  no P/L, "EBITDA negativo", "PL negativo" no P/VP e no ROE (McDonald's, Booking, Dell: a lente de
  rentabilidade mostra o ROA), "sem histórico" na mediana de 5 anos (que exige 12 meses na série); a
  lente de lucro sem a variação mostra o resultado do último trimestre; a financeira, a alavancagem; e a
  linha de par sem número nenhum (a Raízen) sai da tabela. **Notícias**: os comunicados à SEC dos últimos 90 dias (`comunicadosSec`, o mesmo arquivo do
  cadastro baixado uma vez por dia: 8-K pelo assunto do item, os três 6-K mais novos e os balanços
  entregues, com o link do documento) e a imprensa pelo coletor do projeto (`api/_noticias-fontes.js`),
  num passe à parte com cache próprio (`cache/site-imprensa-bdrs.json`, a cada 3 horas, 2 minutos no
  máximo), só para a página do BDR (nem home, nem #/noticias): só veículo brasileiro, só com o nome no
  título. Nome que é palavra comum (Visa, Moderna, Stone, Inter) só com contexto de empresa no título
  (`REGRAS_BDR`; "Arte Moderna" e o Inter do futebol ficam de fora); banco lá fora e a XP só com notícia
  deles e sem verbo de recomendação ou de projeção (`CASAS_DE_ANALISE`: "JPMorgan mantém Embraer entre
  preferidas" fica de fora). Até 16/11/2026, Visa, Moderna e os bancos ficavam sem.
  O prisma compara valor, qualidade, crescimento e dividendos entre os BDRs com balanço
  (`fatoresEntre: 'bdrs'` no universo). Varredura das 67 páginas em 16/11/2026: 206 traços (eram
  3.315 no ar), nenhuma frase quebrada, nenhum cartão em branco, nenhum erro de JavaScript.
- **Resultados do BDR no site: o período vale pelo mês que ele representa** (`research/periodos.js`, 23/11/2026,
  pedido do dono no gráfico da Micron: "aparece 2 barras pra cada ano"). Exercício de 52 ou 53 semanas fecha nos
  primeiros dias do mês seguinte (Micron em 03/09/2026 depois de três agostos, Disney em 01 a 03/10, Cadence em
  02/01/2021): com o dia até 10, vale o mês anterior, a regra que o rótulo do trimestre (`trim`) já usava. Pelo mês da
  data, a grade de colunas (`colunasRes`) desencontrava e cada ano ganhava uma coluna vazia ao lado, com o rótulo
  repetido ("2025" e "2025 sem dado"); 13 dos 102 BDRs das fichas tinham isso. Período a um mês da grade entra nela
  (trimestre de 12 semanas da PepsiCo em 06/09, de 16 da Costco em 01/09). O "12 meses" também conta os trimestres
  seguidos pelo mês do período, com a mesma folga: Coca-Cola (03/04), Dell (01/05) e Marvell ficavam sem ele, porque o
  fim do trimestre cruzava para o mês seguinte e parecia buraco. As demonstrações da CVM fecham no último dia do mês e saem
  iguais: conferido nos 226 arquivos de `historico/balancos/`. Testes em `tests/periodos.test.mjs`.
- **Nasdaq fora do ar**: a contagem de ações e a tabela anual dela ficam em
  `cache/sec/nasdaq-guardado.json` e valem até 30 dias quando a consulta falha; fora do dólar, sem
  contagem da Nasdaq nem guardada, o BDR fica sem indicador (nunca com a contagem da SEC, que pode
  estar em ações comuns: a TSMC voltava a R$ 58 trilhões). A paridade que dependia da mediana dos
  pregões (Fortinet) fica a da coleta anterior, se não houve evento. `BDRS_SEM_NASDAQ=1` ensaia a
  rodada sem a Nasdaq: em 16/11/2026, nenhum dos 103 BDRs mudou de número nem perdeu indicador.
- **Ensaio sem tocar no que vai ao ar**: as rodadas do site de 30 em 30 minutos rodam o `site-dados`
  da pasta de trabalho e sobem o pacote por cima do código no ar, então cache regerado aqui vai ao ar
  na rodada seguinte, mesmo sem commit. Para ensaiar: `BDRS_SAIDA=<arquivo> node scripts/bdrs-sec.mjs`
  e `SITE_SAIDA=<arquivo> node scripts/site-dados.mjs`, e o cache de verdade só depois de comparar.

### Biblioteca de relatórios (desde 16/10/2026)

`#/research`, item **Relatórios** da seção Estudo do menu (era aba de Ações até 04/11/2026), pesquisa por empresa, ticker,
tema, setor, casa, tipo e período. `/api/ativo?relatorios=1` usa o mesmo login e
permissão da área de ações; resultados paginados, sem enviar o catálogo inteiro
ao navegador. A classificação setorial das empresas vem da B3; relatórios
setoriais usam os assuntos explícitos do título.

`research:catalogo` no Supabase contém os metadados de TODOS os documentos,
inclusive setorial, macro e empresas sem ticker resolvido. É separado de
`research:acervo`, que continua sendo a fonte do consenso. O sincronizador
publica os dois. `npm run publicar:research` gera somente `api/_research-dados.js`,
reserva do catálogo em produção, sem incluir PDFs ou textos de relatórios.

O botão de abertura consulta `/api/relatorio-sellside?formato=json&chave=...`
com Bearer antes de navegar: um `<a>` direto para a API não leva o login. A
chave precisa pertencer ao catálogo e aceita apenas a estrutura mês/casa/arquivo
ou mês/casa/Macro/arquivo. Em produção o botão abre a busca pelo título exato
no Drive; a conta Google do usuário precisa ter acesso ao arquivo. Localmente
o PDF pode ser servido com o mesmo cabeçalho autenticado. Nunca leve token na
URL nem publique os originais como estáticos.

### Localização dos PDFs

O índice guarda a chave do arquivo de TEXTO e o PDF tem exatamente o mesmo nome
no ramo `SellSide/`. `/api/relatorio-sellside?chave=...` serve o PDF direto
quando o Drive para Desktop está montado, e **redireciona para a busca do Drive
pelo nome** quando não está, que é o caso da Vercel.

**O PDF não é servido a partir da Vercel, e isso é deliberado.** O acervo é
research de terceiros: no redirecionamento quem abre é o Drive, com a conta de
quem clicou, respeitando o acesso à pasta. A chave vem da URL e é tratada como
hostil: passa por um padrão exato (mês, casa, arquivo `.txt`, sem `..` e sem
caminho absoluto) e ainda por uma checagem de contenção com `path.resolve`.


## Plataforma de ações (desde 28/09/2026)

A tela `ativo` deixou de ser só o acervo de research: toda ação, unit, BDR e ETF com preço na
base do simulador tem página, e a plataforma tem busca avançada, setores e comparador. O
cálculo é feito uma vez por dia no Mac e servido pronto.

```bash
npm run fundamentos   # CVM: DRE, balanço, DFC e DVA ampliados (ver campos em scripts/fundamentos.mjs)
npm run proventos     # Fundamentus: valor, tipo (.t), pagamento (.p), linhas de várias parcelas (.x)
npm run universo      # cache/universo.json (linha por empresa) e cache/fichas.json (detalhe)
npm run publicar:ativo
node --test tests/*.test.mjs
```

**Camadas, cada uma num arquivo, e nenhuma regra repetida:**

| arquivo | faz |
| --- | --- |
| `scripts/fundamentos.mjs` | extrai e CONFERE as demonstrações (identidades da DRE, escala, sinal) |
| `api/_fundamentos.js` | isola trimestre, deriva 4T, deriva margens, EBITDA, dívida, FCF |
| `api/_multiplos.js` | valor de mercado e EV, com as recusas de sempre |
| `api/_indicadores.js` | PURO: todos os indicadores, histórico, múltiplos no tempo, desempenho, scores, valuation, percentis, fatores, raio-X |
| `scripts/universo.mjs` | aplica tudo a cada empresa, percentis de setor e de mercado, rankings, árvore setorial |
| `api/_ativo-servico.js` | `responderAtivo(query)`: modos sem parâmetro, `ticker`, `universo=1`, `setores=1`, `comparar=A,B` |

`api/ativo.js` e a rota do `server.js` só chamam `responderAtivo`; a lógica não é mais
duplicada entre os dois.

**Cinco módulos de bundle, carregados sob demanda** (`scripts/publicar-ativo.mjs`):
`_ativo-dados.js` (research enxuto, nomes, ações, setores), `_ativo-precos.js` (base COMPLETA
do simulador, eventos, proventos, CDI: qualquer empresa tem página agora),
`_ativo-fundamentos.js`, `_ativo-universo.js` e `_ativo-fichas.js`. O hub e a busca avançada
carregam só os dois primeiros; a página da empresa carrega os cinco (cerca de 0,3 s a frio e
400 MB, a função tem 1024 MB). Cada um é `JSON.parse` de uma string, que carrega mais rápido que
literal de objeto. O `publicar:ativo` refaz o universo quando ele está mais velho que as bases.

**Armadilhas da CVM que a extração ampliada revelou, todas medidas:**
- Consolidado entregue TODO zerado não é consolidado: 151 demonstrativos. E a marca de "tem
  consolidado" é por empresa e data, não pela rodada inteira; antes, quem publicou consolidado
  uma vez e depois só individual parava no tempo (Assaí em 2021, Bradespar em 2023).
- A linha do controlador vem zerada, com o sinal do minoritário invertido ou sem fechar a
  identidade em 1.888 períodos de 254 empresas. A Klabin saía a 42x lucro quando o do acionista
  dava 127x. O coletor confere controlador + minoritário = lucro, corrige sinal pela identidade e,
  em quem tem histórico de bater, busca o controlador na DRE individual (`origens`).
- O Santander zerou o IR no 2T26 e o "lucro" gravado era o lucro ANTES do IR.
- Escala declarada errada: documento em UNIDADE com valores em milhares, ancorado pelo ativo
  total de outros documentos da mesma data (35 documentos).
- 4T derivado subtrai ITRs de perímetro antigo quando a DFP reapresenta operação descontinuada: a
  Raízen aparecia com lucro de R$ 15,6 bi num 4T de prejuízo de R$ 2,5 bi. O 4T usa o exercício
  FISCAL (Jalles, Camil, São Martinho, Raízen fecham em março) e só adota o comparativo
  reapresentado quando há sinal de mudança de perímetro.
- Capex e dividendos pagos são texto livre do DFC: são SOMA de linhas, marcados em `estimados`.
  Capex inclui ativo de contrato de concessão (CPC 47), senão o FCF de distribuidora troca de
  sinal; dividendo pago vem do DFC individual, sem o que as controladas pagam aos minoritários.

**Definições que diferem do Fundamentus e do Status Invest, de propósito:** banco pela
demonstração consolidada IFRS (eles usam a individual BRGAAP, e é daí que vem a diferença de
P/L do BB e de P/VP do Santander: a tela avisa); EBIT como a conta 3.05 da CVM, com o EBIT deles
em `ebitOperacional12m`; DY sem restituição de capital (`dyComRestituicao` ao lado); P/L e ROE
pelo lucro dos controladores quando a identidade fecha. A média histórica de P/L, P/VP e
EV/EBITDA é HARMÔNICA: aritmética de uma série com um mês a 3.000x virava preço justo absurdo.

**Provento do Fundamentus NÃO é ajustado por desdobramento.** Valor na escala de ações da data
com (VIVT3, EGIE3, BBAS3 conferidos). DY histórico, Bazin e retorno total multiplicam pelas
razões de `simulador-eventos.json` posteriores à data com (`proventosNaEscalaDeHoje`), e o
simulador também, desde 14/11/2026 (`proventosAlinhados`): antes ele creditava o provento bruto
sobre a quantidade na escala de hoje, e com a base de eventos completa a CMIG4 de 2020 a 2026
receberia R$ 160 mil de dividendos onde o certo é R$ 111 mil. Subscrição (CEBR3, AMER3) sai de tudo.

**Múltiplos no tempo** usam o valor de mercado de hoje vezes a razão de preço ajustado vezes a razão
de ações (a quantidade da época, desde 15/11/2026: ver "Quantidade de ações no tempo" no histórico longo)
e só demonstrações já PUBLICÁVEIS em cada mês: fim + 45 dias no ITR e + 90 na DFP. Sem isso a
Petrobras aparecia a 70x lucro em 2021, lendo o exercício de 2020. **O ponto de hoje é a exceção**
(17/11/2026): usa toda demonstração da base, que já foi entregue, como o P/L de 12 meses da tela. Com o
prazo também nele, entre a entrega e o prazo o último ponto lia o trimestre anterior: simulando 06/11/2026
com a base de hoje, o "atual" da série discordava do P/L da tela em 153 das 186 líquidas (nenhuma depois),
e o teste de fumaça da ITUB falhou até 14/11. Com a DFP, a janela iria até 31/03. Nenhum mês passado muda.

**Interface** (`app/js/ativo/`): `comum.js` (fetch com cache, favoritos, recentes, busca,
setores por caminho de slug), `catalogo.js` (TODO rótulo, formato, direção e explicação de
indicador sai daqui; nenhuma tela escreve rótulo à mão), `graficos.js` (radar, campo de futebol,
barras agrupadas, faixa de 52 semanas). A página da empresa (`pagina.js`) tem abas em módulos
`aba-*.js` com o contrato `{id, rotulo, disponivel, html, montar}`. Telas: `#/ativo` (hub),
`#/ativo/PETR4`, `#/acoes` (busca avançada), `#/setores/<setor>/<subsetor>/<segmento>`,
`#/comparar/A,B`. Classes CSS novas com prefixo `ac-`, em `app/css/ativo-*.css`.

**Visão geral e Indicadores no formato do Investidor10 (30/09/2026).** A Visão geral abre com
uma faixa de cartões (Cotação com o selo do dia, Variação 12M, P/L, P/VP, DY). Ao lado do P/L
vai "2026: X,XXx" só quando `d.ativo.projecoes` tem o ano corrente: é preço sobre a mediana do
LPA das casas (`plProjetadoDoAno` em `aba-visao.js`, mesma conta do cartão da aba Research), e
nada é estimado quando falta. A aba Indicadores virou grupos com filete e ladrilhos; o botão de
gráfico abre o histórico no painel do grupo. A tabela "Histórico dos indicadores" usa só o que a
resposta traz: `ficha.historico.anual`, o último mês do ano de `ficha.multiplosNoTempo` para os
múltiplos de preço e `ficha.dyPorAno` para o DY (a base tem 6 exercícios, então o 10A mostra 6).
O "?" de explicação é `ajudaHtml` + `ligarAjudas` (comum.js): balão único preso à janela, que
funciona no toque, onde o `title` não aparece.

Para conferir a interface localmente sem login, suba o `server.js` escondendo o `.env.local` do
`carregarEnv` (um wrapper que faz `fs.existsSync` devolver false para ele): com login ligado a
tela pede senha, e credencial nunca se digita.

**ROIC pelo lado do ativo** (ativo total - caixa - aplicações - fornecedores), igual ao
Fundamentus, e a Fórmula Mágica usa o mesmo capital. Por PL + dívida líquida, empresa que se
financia com dinheiro do cliente e tem prejuízo acumulado quase não tem capital: a CVC saía com
ROIC de 30,5% dando prejuízo e em PRIMEIRO na Fórmula Mágica (retorno de 176%). Agora 5,8%,
contra 5,9% no Fundamentus.

**Rankings só com liquidez média de 2 meses de R$ 1 mi/dia**, e os que ordenam por lucro ou
EBIT tiram quem tem um trimestre respondendo pelo campo; os critérios vão no próprio arquivo
(`mercado.criterios`). Concessionária sai da Fórmula Mágica (o ativo de concessão não é
imobilizado e o ROIC passa de 1.000%).

## Sistema de valor (#/valor, desde 13/11/2026)

Menu Estudo · Sistema de valor, área `ativo`. A bolsa inteira (ação e unit líquidas com demonstração
da CVM) separada em **Compra, Cenário A, Armadilha e Sem desconto**, no cenário de juros e dólar do
dia. Nasceu do estudo "As 34 ações e BDRs mais baratas contra a própria história" (GTF Research,
12/11/2026) e do método dele em duas frases: **"armadilha é lucro"** (o desconto está certo porque o
lucro cai) e **"cenário A é juro"** (o lucro se sustenta, mas a reprecificação depende de a curva
devolver). A primeira versão (fase 1, mesma data) era só o ranking de P/L contra a história, e o
dono rejeitou: "tem ação que nem se compara dessa forma". Por isso a régua é por tipo de empresa e o
veredito sai de lucro, juros e da leitura dos relatórios.

**Camadas, cada uma num arquivo:**

| arquivo | faz |
| --- | --- |
| `scripts/valor-mercado.mjs` (`npm run valor:mercado`) | `cache/valor-mercado.json`: prefixado de 5 anos e IPCA+ de 10 anos interpolados do Tesouro Transparente e PTAX do SGS 1, dia a dia desde 2021; a foto de hoje (DI futuro por vencimento, Selic e dólar) vem do painel da BW (`cache/bw-macro.json`) |
| `api/_valor.js` | múltiplo de FIM de exercício (P/L, P/VP, EV/EBITDA de 5 anos) e o LPA mediano das casas |
| `api/_valor-sinais.js` | `sinaisDasCasas` (consenso, revisão de alvo e de lucro do ano e do seguinte em 90 dias, mudanças de recomendação, últimos documentos), `trimestreRecente` (CVM, contra o mesmo trimestre do ano anterior) e `sensibilidade` (regressão semanal) |
| `scripts/valor-analises.mjs` (`npm run valor:analises`) + `api/_valor-leitura.js` | leitura dos relatórios pelo Claude, com a conferência dos números; grava `cache/valor-analises.json` |
| `scripts/universo.mjs` | junta tudo em `linha.valor` ({ historia, proj, casas, trimestre, sensibilidade, analise }) e a foto do mercado em `universo.valorMercado` |
| `app/js/valor-regras.js` | PURO, tela + servidor + testes: desconto composto, sinais de lucro, cenários, veredito sugerido |
| `api/_valor-regras.js` | regras gravadas em `valor:regras` no sx_base (GET/POST `?acao=valor-regras`, condicionado ao carimbo, com histórico) |
| `app/js/views/valor.js` + `app/css/valor.css` | tela: painel de cenário, abas por veredito, ficha completa da empresa, edição das regras |

**As contas que decidem, e por que são assim:**
- **Desconto composto, não P/L sozinho.** Média ponderada dos descontos das réguas do grupo contra a
  própria história (P/L projetado, P/VP, EV/EBITDA de fim de exercício) e do alvo mediano das casas,
  que entra como desconto equivalente (potencial de 50% vale −33%). Pesos por grupo, editáveis: P/L
  60/EV 15/alvo 25 no padrão; bancos P/VP 50/P/L 25/alvo 25; commodities EV/EBITDA 60/P/L 15/alvo 25;
  utilidade pública P/L 45/EV 30/alvo 25. A régua principal do grupo precisa existir. Abaixo de 15% de
  desconto: "sem desconto".
- **Lucro de outro patamar.** Quando o lucro de 12 meses passa de 2,5 vezes o lucro mediano dos
  exercícios, a mediana só vale com exercícios de lucro comparável (pelo menos 40% do de hoje).
  Nenhum comparável: sai da régua (a SAUD3, Odontoprev até a fusão com a Bradesco Saúde, aparecia em
  1º com P/L de 10x contra uma "história" de 59x, que era o valor de mercado de hoje sobre o lucro da
  empresa antiga). Alguns mas menos de 3: fica a mediana inteira, com aviso (DIRR3, MDNE3, RIAA3 e
  MOTV3, que cresceram de verdade e o estudo manteve). Com 5 exercícios, quem dispara o aviso nunca
  tem 3 comparáveis; o ramo "mediana só dos comparáveis" vale quando a equipe baixa `anosMinimos`.
- **Revisão é por CASA**: a palavra de hoje contra a que a mesma casa sustentava no começo da janela
  de 90 dias (até 15 meses antes). A mediana de hoje contra a de 90 dias atrás mistura revisão com
  entrada e saída de cobertura. Lucro quando as duas palavras têm, senão LPA; mesma trava de base do
  `projecoesDoAtivo` (LPA vezes o P/E da própria casa contra o preço da data); variação acima de 80%
  é troca de base e fica fora, contada. Consenso pela última RECOMENDAÇÃO de cada casa em 12 meses:
  uma nota sem recomendação (prévia, comentário) não apaga a de três semanas antes.
- **Sinais de lucro** (contra/a favor): revisão do lucro do ano seguinte (−5%, forte −10% com 2 casas
  ou mais; +3% a favor), trimestre da CVM (−20%, forte −35%, prejuízo novo é forte; +10% a +100% a
  favor, acima disso é base fraca), alvo cortado em 10%, saldo de rebaixamentos e a leitura dos
  relatórios (armadilha com confiança alta é forte). **Armadilha**: um forte, ou dois contra que
  superam os a favor, ou a leitura apontando armadilha (confiança média ou alta) sem nada a favor.
- **Sensibilidade**: regressão do retorno SEMANAL do papel sobre a variação do prefixado de 5 anos (pp)
  e o retorno do dólar, juntos, 156 semanas; semana com retorno acima de 40% é evento não explicado e
  sai. Medido em 13/11/2026 nas 185 líquidas: mediana de −5,8% por ponto de juros, 138 com t abaixo
  de −2; NENHUMA ganha com dólar com significância (no estresse a bolsa toda cai). "Depende do A":
  cai mais de 6% por ponto, com t abaixo de −2. O impacto em cada cenário é a reação aplicada ao
  choque (DI do cenário menos o de hoje, ln do dólar): reação típica, não preço-alvo.
- **Veredito sugerido**: sem desconto → armadilha → (depende do A e a leitura diz cenário A, ou o
  lucro não confirma) cenário A → compra. O **veredito da equipe** (`papeis`, os 30 do estudo de 12/11
  entram assim) vence o sugerido, e a divergência fica marcada na linha e no filtro "Onde o sistema
  discorda". Na ficha, quem edita o Guia grava o veredito e a nota direto.
- **Cenários** (`regras.cenarios`, editáveis): A com o DI jan/31 a 14,44% ou menos; C com DI acima de
  17% E dólar acima de R$ 6; B no resto. A equipe pode fixar o vigente. O DI é o da B3 pelo painel da
  BW (último negócio), só desde 04/11/2026; por isso a SENSIBILIDADE usa o prefixado do Tesouro, que
  tem história, e o choque do cenário é aplicado 1 para 1.

**Leitura dos relatórios (Claude, pago, decisão do dono em 13/11/2026):**
- Para cada ação líquida com research: a última palavra de até 4 casas dos últimos 150 dias, lida do
  texto sincronizado do Drive (`cache/sellside-sync/SellSide-Texto`), recortada em ~11 mil caracteres
  (começo do relatório e os parágrafos de resultado, guidance, risco, dívida, juros), mais o bloco de
  DADOS desta tela. Sonnet 5.5 em esforço baixo, saída em JSON (veredito, confiança, tese, por que
  está barata, o que o trimestre mostrou, o que as casas dizem, juros e dólar, riscos, sinais de
  armadilha, gatilhos, fontes literais).
- **Todo número do texto é conferido** contra os relatórios, o bloco de dados e o próprio sistema
  (mercado do dia e gatilhos): frase com número que não está nas fontes sai do texto e fica em
  `conferencia.removidas`; citação que não está no relatório, letra por letra (sem acento e
  pontuação), é recusada. A resposta crua fica em `bruta`, para refazer a conferência sem pagar.
  Primeira rodada: 164 empresas, 4.618 números, todos conferidos depois de incluir o texto do
  sistema nas fontes (a primeira conferência barrou 62 frases que citavam o DI de hoje e o gatilho do
  A, que vinham do prompt).
- **Custo medido**: ~US$ 0,045 por empresa; primeira rodada US$ 7,17 (teto de US$ 20 aprovado). Depois,
  **US$ 5 por semana**, conferido antes de cada chamada; a primeira rodada (`--primeira`) não conta na
  semana. Só relê quem tem relatório novo, trimestre novo na CVM ou leitura com mais de 45 dias.
  `--previa` mostra a fila e o custo sem chamar a API. Roda na tarefa noturna (log em
  `~/Library/Logs/prisma-valor.log`), entre dois `universo`.
- **O acervo atrasa e o trimestre da CVM também.** Em 13/11 o acervo ia até 03/11 (quem alimenta a
  Consolidação SellSide parou) e só 69 das 186 líquidas tinham o 3T26 na CVM. O prompt diz até onde
  vai o acervo; a ficha diz de quando é cada coisa. Divergência entre o sistema e a equipe nos papéis
  do estudo vem quase toda daí: o estudo leu os releases de 04 a 12/11.

- Conferido contra o estudo (fase 1): mediana 2021-25 CURY3 10,2 contra 10,0; RENT3 27,5 contra 28,0;
  TOTS3 26,1 contra 26,4; PNVL3 17,5 contra 17,1. Fica ACIMA onde o estudo usou preço ajustado por
  dividendo: DIRR3 11,7 contra 9,0, LREN3 13,9 contra 10,2.
- **RIAA3 era GUAR3 até 04/02/2026** (conferido no COTAHIST): `SUCESSOES` do simulador ganhou a linha.
- Testes: `tests/valor.test.mjs` (réguas, desconto composto, sinais, cenários, regras) e
  `tests/valor-sinais.test.mjs` (revisão por casa, trimestre, regressão, conferência dos números).

## Guia de emissores bancários (The Link Research, desde 17/11/2026)

De quem comprar CDB, LCI, LCA e LF: cada banco b1 e b2 do IF.data em Tier 1 (comprar), Tier 2 (comprar até
o limite do FGC), Tier 3 (não comprar) ou sem dados. Metodologia do Felipe Corleta (skill
`guia-emissores-bancarios`, 17/11/2026), passada para cá sem mudar regra: Tier 3 com Basileia abaixo de
11% ou imobilização acima de 50%; Tier 1 se S1, ou ativo de R$ 50 bi ou mais com Basileia de 13% ou mais;
Tier 2 o resto com dado; sem dados sem Basileia. Cortes em `CORTES` (`api/_emissores.js`), calibráveis
pela mesa. Pedido do dono: virar produto do Research, rodando a cada atualização do IF.data.

```bash
node scripts/research-emissores.mjs                      # a data-base mais recente da API
node scripts/research-emissores.mjs --data-base 2026-06  # uma exata (--refazer gera de novo)
EMISSORES_ARQUIVO=tests/fixtures/ifdata-resumo-2026-06.json EMISSORES_SAIDA=/tmp/x node scripts/research-emissores.mjs  # ensaio sem a API
```

Sai em `dados/research/emissores/<AAAA-MM>/`: `guia.json`, o cartão `emissores-bancarios` no formato do
contrato da The Link Research (`status: rascunho`: publicar é do Research), as mudanças contra a
data-base anterior, a comparação com o cartão que a proposta usa hoje e o PDF (Chrome headless, marca
"PRÉVIA · NÃO DISTRIBUIR" até `--final`, que espera o jurídico, pendência P7 do pacote BW-motores-v3).

- **Fonte: a API do IF.data (Olinda), sem o CSV do portal** que a skill pedia para baixar à mão.
  Conglomerados Prudenciais e Instituições Independentes (TipoInstituicao 1), relatório Resumo, e o
  cadastro da data-base. Reproduz o PDF de 06/2026 do Corleta exatamente: 129 instituições, 23/97/5/4.
- **Na API, reais e fração**: o CSV traz R$ mil e percentual (0,1535 é Basileia de 15,35%).
- **O lucro do IF.data é o acumulado no SEMESTRE** (COSIF): três meses em março e setembro, seis em
  junho e dezembro. Itaú: R$ 12,15 bi em 03/2026 e R$ 24,67 bi em 06/2026. O PDF de 06/2026 chamava
  de "lucro tri." o semestre; o daqui diz o período ("lucro no semestre", "prejuízo no semestre").
- **O `fetch` do Node não serve para a Olinda**: ele codifica a aspa de `@Relatorio='1'` (`%27`) e a
  API responde 500, sempre (o curl, com a aspa crua, passa). O pedido sai por `node:https` com o
  caminho como está (`obterCru`). Com `$select` a resposta voltou 500 nas tentativas de 17/11/2026, mas a
  API estava instável naquela noite (o cadastro sem `$select` também caiu): por ora a resposta vai inteira
  (~6 MB, uns 15 MB na de setembro de 2025).
- **A Olinda cai e responde erro dentro do corpo** (`/*{"codigo":500,...}*/`, às vezes com HTTP 200):
  é erro, nunca "data-base sem dado", e guia vazio não sai. Cinco tentativas; a rodada agendada tenta
  de novo no dia seguinte.
- **Nome do extrato contra o guia**: cada instituição leva chaves (`chavesDoEmissor`: apelidos da casa,
  como "bb", "banco do brasil", "bv", "pagbank", e o núcleo do nome sem "Bco", "S.A.", "Brasil").
  `tierPeloGuia` usa a chave MAIS LONGA que aparece no nome; o `tierDoEmissor` pega a primeira
  que casar, e "Banco Caixa Geral" sairia como a Caixa Econômica (Tier 1): a proposta e a prateleira passam
  antes por `tiersSemFalsos` (desde 24/11/2026 na proposta). Desde 24/11/2026 a comparação do script daqui
  (`listado` no `research-emissores.mjs`) usa a mesma exceção; a de 06/2026 foi refeita só no
  `comparacao-cartao-em-uso.json`, sem a Caixa Geral (o cartão não a lista).
- **`tierDoEmissor` não casava chave começando por "banco"** até 17/11/2026: o replace deixava espaço
  duplo ("  banco  do brasil") e "Banco do Brasil" e "Banco do Nordeste" saíam sem dados, com o
  T-CRED-02 falso na proposta. Corrigido em `_bwp-cartoes.js`, com teste.
- **Agendamento** (instalado em 17/11/2026 com o aval do dono): `~/Library/LaunchAgents/com.gtf.prisma-emissores.plist`
  roda `scripts/emissores-agendado.sh` todo dia às 10h30 (log em `~/Library/Logs/prisma-emissores.log`;
  desligar: `launchctl bootout gui/$(id -u)/com.gtf.prisma-emissores`). O script
  roda com `--se-houver-nova`: data-base nova gera tudo; a mais recente é conferida de novo por 60 dias
  (`hashConteudo`), e revisão do Bacen regera, guarda a anterior (`guia-antes-da-revisao-*.json`) e lista as
  mudanças. Guia com cara de resposta parcial não sai (`conferirGuia`: menos de 50 instituições, queda de
  10% contra a data-base anterior, mais de 20% sem Basileia, código sem cadastro). Batimento
  `saude:emissores` e aviso no Mac quando sai data-base nova ou revisada. Não publica cartão nem faz deploy.
- **Desde 19/11/2026 o cadastro da Olinda não traz a linha dos conglomerados prudenciais** (código C...,
  onde estão todos os b1 e b2 do guia), em nenhuma data-base (conferido em 06/2026, 03/2026 e 12/2025); os
  valores do Resumo continuam chaveados por eles. De 19 a 23/11 a rodada caiu em "nenhuma instituição b1 ou
  b2". `conglomeradoPelosMembros` monta a linha pelos membros (`CodConglomeradoPrudencial` e
  `CnpjInstituicaoLider` de cada instituição): tipo B1 se algum membro é B1, senão B2 se algum é B2, senão o
  do líder (só pelo líder, 7 das 129 de 06/2026 saíam, grupos liderados por financeira, instituição de
  pagamento ou corretora com banco dentro); controle, segmento, UF e CNPJ do líder; nome do último guia
  (`nomesDosGuias` no script), porque é dele que saem as chaves e os apelidos do extrato, e o do líder para
  grupo que nunca entrou num guia. Conferido com a API de 23/11/2026: o guia de 06/2026 sai idêntico ao
  gerado em 18/11, mesmo hash e nenhuma diferença em 15 campos das 129. Se a Olinda voltar a trazer a linha,
  ela vale (o cadastro direto vem antes). `cadastroPelosMembros` no guia diz quantas foram montadas.
- **Período do lucro conferido em quatro data-bases** (Itaú): 11,77 bi em 09/2025, 24,09 bi em 12/2025,
  12,15 bi em 03/2026 e 24,67 bi em 06/2026. Setembro e março: trimestre; junho e dezembro: semestre.
- Basileia e imobilização sem dado vêm `null` na API (os quatro "sem dados" de 06/2026). Imobilização de
  PagSeguro e PicPay vem 0 (no CSV do portal, NI): o guia mostra 0,00%; o nível não muda.
- Testes: `tests/emissores.test.mjs`, com o IF.data de 06/2026 das 129 instituições em
  `tests/fixtures/ifdata-resumo-2026-06.json`.

## Banco Central na página do banco (seção `#s-bacen`, desde 30/11/2026)

Pedido do dono: "inadimplência em todos os bancos", dados mais profundos, e por que Nubank e Inter não tinham trimestre.
`npm run bancos:bacen` (`scripts/bancos-bacen.mjs`; contas puras em `_bancos-bacen.mjs`, testes em `tests/bancos-bacen.test.mjs`)
grava `historico/bancos-bacen/<TICKER>.json` (15 bancos, 23 papéis, até 50 trimestres desde 03/2014) no laço da noite.
`research/bancos-bacen.js` desenha. Só vai à API por data-base nova e, por 60 dias, pela mais recente; o resto sai do
`cache/bancos-bacen.json` (fora do git). Aberto ao visitante, só fato. Medido na API em 30/11/2026:

- **Inadimplência** é a conta 148834 do relatório 16 ("carteira ativa inadimplida arrastada"), sobre o Total Geral menos o
  Exterior (é nessa base que C1 a C5 fecham); só existe desde 03/2025. A descrição não diz 90 dias, e a tela também não. Na
  soma do sistema dá 4,78%, contra 4,59% da SGS 21082. "Vencido há 15 dias" (relatórios 11 e 13) é só o valor vencido.
- **O crédito muda de lugar em 03/2025**: até 12/2024 só no conglomerado FINANCEIRO (TipoInstituicao 2, outro código) e depois
  no prudencial (1). No Nu o financeiro deixa a instituição de pagamento de fora (65,5 bi contra 135,4): abaixo de 80% o
  crédito antigo sai, com o motivo (Nu, BMG, BR Partners). 12/2024 sai para todos: a carteira por modalidade salta até 77% e volta no trimestre seguinte.
- As contas de ativo, passivo e DRE trocam em 03/2025 (4.966); as de capital e de modalidade não. E-H só até 2024, problemáticos
  só depois. `Saldo` nulo não é zero. DRE acumulada no semestre, isolada aqui.
- `$filter=CodInst eq 'A' or ...` funciona e reproduz a resposta inteira (~150 MB por data-base sem ele).
- Papel -> banco pelo CNPJ base (B1 ou B2) ou pela `A_MAO`; CNPJ "0" (XP na B3) não é o Banco do Brasil. StoneCo e PagSeguro
  ficam fora: a carteira do SCR delas é recebível de lojista (0,02% de atraso).
- **No Comparar** (30/11/2026): com banco na lista, crédito, capital e composição da carteira por modalidade, todos na MESMA
  data-base (`comparar` no `bancos-bacen.js`), e as barras empilhadas. Fora do ranking; a composição não tem direção.
- **Balanço da CVM nos BDRs** (Inter, Aura, JBS N.V.): `BDRS_DA_CVM` no `historico-balancos.mjs`, com o CNPJ conferido; a página
  usa pelo `fonteBalanco.prefixoCvm` e só se o arquivo disser `bdr` igual. O Inter preencheu o plano de indústria até o 1T24:
  receita e resultado desses anos ficam vazios, e os do 2T24 e 4T24 também (troca de plano). JBS N.V. só desde o 2T25.

## Renda fixa da BW (#/bw-rf, desde 23/11/2026)

Menu Brazil Wealth · Renda fixa, área `bw` (fechada). Pedido do dono depois de o Corleta passar a guardar os runs de
crédito privado (Safra, Ágora, BTG) numa pasta do Drive: "faça isso tudo aí". A tela mostra fato, nunca veredito: taxa,
prêmio, mudança e balanço do grupo; quem recomenda é a equipe.

| arquivo | faz |
| --- | --- |
| `api/_rf-anbima.js` | PURO: lê os arquivos da ANBIMA (debêntures, títulos públicos, curva zero) e faz termômetro, radar e emissoras |
| `api/_rf-grupos.js` | emissora da ANBIMA -> papel do grupo na bolsa, conferido à mão (147 em 23/11/2026) |
| `scripts/bw-rf.mjs` | monta `cache/rf/bw-rf.json` e, com `--publicar`, a linha `bw:rf` do sx_base; roda na tarefa noturna depois do arquivo da ANBIMA |
| `api/_bw-rf.js` | `/api/data?acao=bw-rf`: confere a área `bw` e entrega (local o arquivo, na Vercel o Supabase) |
| `app/js/views/bw-rf.js` + `app/css/bw-rf.css` | tela: Prateleira, Termômetro, Radar, Debêntures, Emissoras (prefixo `rf-`) |

- **Fonte: o arquivo que `bw-anbima-arquivo.mjs` guarda desde 26/10/2026.** A ANBIMA só serve seis dias úteis;
  tudo aqui depende desse arquivo continuar sendo guardado toda noite.
- **Prêmio.** IPCA+: taxa indicativa menos a NTN-B de referência que a PRÓPRIA ANBIMA indica na linha do papel (coluna
  "Referência NTN-B"), lida no arquivo de títulos públicos do mesmo dia; sem ela, a ETTJ IPCA na duration (2 papéis em
  19/11). DI+: a própria taxa. % do DI: taxa menos 100. Prefixado: contra a ETTJ pré na duration. A duration da ANBIMA é
  em DIAS ÚTEIS. Preço estimado por -Dmod·Δy, Dmod = (du/252)/(1+y): estimativa, não o PU da ANBIMA.
- **Variação é sempre da MESMA amostra** (mediana da mudança de cada papel presente nos dois dias). A mediana do dia
  mistura papel que entra e sai do arquivo. O termômetro não diz "caro" nem "barato": 18 dias não são história.
- **A marcação das debêntures anda menos que a NTN-B.** Em 06/11/2026 a NTN-B caiu 10 bps, as debêntures ficaram e o
  prêmio mediano subiu 10. O prêmio mexe ao contrário da NTN-B por um ou dois dias em dia de movimento forte; a tela diz.
- **Radar mede o PRÊMIO, não a taxa**: com a NTN-B subindo, toda IPCA+ sobe junto e isso não diz nada da empresa.
- **Emissoras: só fatos, sem nível de risco.** Os cortes de um guia de emissoras corporativas ficam com o Research.
- **Grupo só pela tabela conferida à mão, nunca por semelhança de nome.** 81 são a própria companhia listada (razão social
  igual depois de normalizar, conferidas uma a uma) e 66 são subsidiárias (Energisa Mato Grosso -> ENGI11, Corsan ->
  AEGP). O balanço mostrado é o do GRUPO, e a tela marca "grupo". Emissora fora da tabela fica com traço. Algumas
  linhas do universo são emissoras só de dívida, sem ação (AEGP, TUPW, CDGS): têm balanço da CVM e sem preço.
- **CRI e CRA não têm referência da ANBIMA aqui.** A ANBIMA publica a taxa deles, mas só no ANBIMA Data (aplicativo em
  JavaScript sobre Firebase), sem arquivo diário como o de debêntures; o ANBIMA Feed é pago. Não raspar o aplicativo.
- **`cache/rf/` está no `.gitignore`** (e `cache/` no `.vercelignore`): nem o run nem o derivado dele vão para o
  repositório. Testes: `tests/rf-anbima.test.mjs` e `tests/rf-runs.test.mjs` (este com arquivos FICTÍCIOS no formato dos
  reais: o run é material de uso interno dos distribuidores, "Uso interno e exclusivo" no rodapé do PDF da Safra).

### Prateleira: os runs dos distribuidores

| arquivo | faz |
| --- | --- |
| `api/_rf-runs.js` | PURO: porte do `_sistema/parse_runs.py` do Corleta, com o MESMO esquema de colunas (o CSV dele vira o gabarito) |
| `scripts/rf-runs.mjs` | lê `Meu Drive/Runs de Crédito/Originais/AAAA-MM/` SOMENTE LEITURA; `node scripts/rf-runs.mjs` mostra o que leu |
| `api/_rf-prateleira.js` | PURO: cada oferta contra a ANBIMA da véspera, a curva, o nível do banco, o FGC e o balanço do grupo |
| `api/_rf-nomes.js` | `BANCOS` (nome da Cetip -> nome que o lookup entende) e `DEVEDORES` (devedor de CRI/CRA -> ticker), à mão |
| `api/_pdf-texto.js` | PURO: texto de PDF pela posição de cada letra, sem dependência (o leitor do PDF da Safra) |

- **A pasta só aparece no Mac com o atalho no Meu Drive** (pasta só compartilhada não sincroniza; o Gmail do Arthur é
  EDITOR dela, então a garantia de não escrever é o código: só `readdirSync`/`readFileSync`). Com o Google Drive para
  Desktop fechado a leitura nem começa (a pasta mostraria a lista velha). Sem a pasta, fica a prateleira da rodada
  anterior com o aviso, ou a tela explica o atalho. Erro na leitura dos runs (pasta ilegível, arquivo que não desceu do
  Drive) também: `prateleiraSegura` mantém a anterior com o aviso, e termômetro, radar, debêntures e emissoras, que
  saem do mesmo `bw:rf`, são publicados normalmente. O atalho foi posto em 23/11/2026 (aponta para
  `.shortcut-targets-by-id/<id da pasta>/`) e os originais começam em 13/11; a base da planilha do Corleta vai a 03/11.
- **PDF pelo leitor próprio (`api/_pdf-texto.js`), NÃO pelo PDFKit.** O run da Safra vem do Chrome (Skia/PDF) com fontes
  Type3: cada letra é um `Td`/`Tj` próprio e a fonte troca no meio da palavra. O PDFKit devolvia as letras fora de ordem
  ("Imobi / iario", "2 / 0 / 29"), a posição que ele dá a cada letra também não batia (`characterBounds` e
  `selectionsByLine` saem igualmente embaralhados) e a primeira leitura real deu ZERO linhas nos cinco PDFs. O leitor
  posiciona cada letra pela matriz de texto e remonta a linha pela altura; é estreito de propósito (xref clássica,
  FlateDecode, Type3, fontes de um byte, Type0 Identity-H, ToUnicode) e o que ele não cobre vira aviso, nunca texto fora
  do lugar. Teste com PDF fictício montado no próprio teste (`tests/pdf-texto.test.mjs`). O nome do papel vai até o ano
  do vencimento ("CRA BRF 2029") e o setor vem depois; em Tributados e Curto Prazo o índice vem no fim do setor. **Cada
  seção do PDF diz quantos ativos tem ("◆ IPCA Isento 97 ativos"), e é a conferência**: seção que não fecha vira aviso.
- **ANBIMA da VÉSPERA**: o run sai de manhã, e o último fechamento que existia era o do dia útil anterior. Só se compara
  com índice igual; diferente vira alerta (em novembro de 2026 uma debênture apareceu na seção "PRE Isento" seis pontos
  abaixo da curva pré, com cara de IPCA+ na seção errada: prefixado muito abaixo da curva também vira alerta). Número de
  run não entra aqui nem em teste: o material é de uso interno dos distribuidores.
- **Nível do banco: a MESMA lista que a proposta da BW usa** (`regrasVigentes().universo.emissores`, com `tierDoEmissor`),
  para a prateleira e a proposta não discordarem do mesmo banco; o guia do IF.data vai embaixo como segunda opinião. A
  Safra escreve o emissor no código da Cetip (PARANABM, PACTUALBM) e nenhum casava: `BANCOS` traduz (INTERMEDIUMBM é o
  Banco Inter, OURINVEST é o Ouribank). O aviso da tela lista só o nome que ninguém entende: sem tradução, sem nível na
  casa E sem instituição no guia; banco que o guia reconhece e a casa não classificou ("Banco Fator") é decisão da casa.
  **"Banco Caixa Geral Brasil" (Ágora) saía Tier 1**: o `tierDoEmissor` devolve a PRIMEIRA chave que aparece no nome, e
  "caixa" é a da Caixa Econômica; o guia o põe em Tier 2. Na prateleira `tiersSemFalsos` (`FALSOS_DA_CASA` no
  `_rf-nomes.js`) tira essa chave para esse nome. Desde 24/11/2026 a proposta da BW usa a mesma exceção (aval do dono,
  ver "Proposta comercial"): a Caixa Geral sai "sem dados" nas duas, até o cartão classificá-la.
- **A planilha do Corleta é o gabarito, e bate.** Em 23/11/2026 as 6.502 linhas dos 24 arquivos (13 a 23/11) foram
  comparadas com a aba Base da "Runs RF 2026-11", arquivo por arquivo e campo a campo (produto, emissor, código, índice,
  taxa, isenção, vencimento, duration, prazo): iguais. Diferenças só de forma: o emissor do CPR sem o "CPR F" (de
  propósito, para ligar ao grupo), a duration "ND" da Ágora vira vazio, e o prazo em dias arredonda meio para o PAR como o
  `round()` do Python dele ("2,5 anos" = 912, não 913). A planilha pelo conector do Drive só devolve uma amostra; a
  comparação inteira foi feita no navegador, pela exportação gviz da própria planilha, sem baixar arquivo.
- **Cada loja com a data da última entrega** (a Ágora não manda todo dia; o BTG é semanal). No BTG a `taxa` é a máxima;
  a sugerida tem o ROA do canal, e (máxima − sugerida) × duration bate com o ROA do material.
- `cache/rf/runs-base.json` guarda todas as linhas lidas, nas colunas do CSV do Corleta, para conferir uma base contra a outra.
- **A primeira prateleira real só vai ao ar depois de conferida.** O leitor foi escrito sem nenhum arquivo real (só
  fictícios) e um erro de escala (a Ágora em fração, a Safra em pontos) ou de layout do PDF iria direto à tela de escolher
  produto. Sem o marcador `cache/rf/prateleira-conferida`, a rodada grava `cache/rf/prateleira-ensaio.json` (contagem por
  arquivo e ofertas), publica a prateleira ANTERIOR (ou nenhuma) e a tela diz que os runs estão em conferência. Conferir
  as contagens e algumas taxas contra a planilha do Corleta e só então criar `cache/rf/prateleira-conferida`. **A trava
  pegou o que devia**: na primeira leitura real (23/11/2026) o PDF da Safra saiu com zero linhas, e nada foi ao ar. Com o
  leitor novo e a conferência acima, o marcador foi criado em 23/11/2026 (o arquivo diz o que foi conferido) e a
  prateleira publicada: 1.595 ofertas. Apagar o marcador põe a prateleira de volta em ensaio.
- **Na proposta da BW, só no "Detalhe técnico para a mesa"** (`app/js/rf-comparar.js`, chamado por `preencherPrateleira`
  no `bw-propostas.js`): cada posição de renda fixa contra o mesmo índice, isenção e prazo (um ano para cada lado) da
  prateleira, com a data dela. FORA do `analisarCarteira` de propósito: a análise é selada e conferida contra o gabarito,
  e a prateleira muda todo dia. Banco só de Tier 1 e 2 da lista da casa (os outros são contados). Crédito privado vai por
  prazo mais próximo, nunca pela maior taxa (que poria no topo o devedor mais arriscado), com o grupo e a alavancagem;
  é referência para a mesa, porque a casa não tem universo de crédito. A taxa da posição sem `taxa` gravada sai do nome
  pelo mesmo `lerTaxa` da proposta; vencimento só com mês ("2028-06") vale o dia 15.
- **Carlos: ferramenta `renda_fixa`** (área `bw`, `consultarRendaFixa` no `_bw-rf.js`): mercado pela ANBIMA e a
  prateleira filtrada, com o risco em cada linha (nível do banco na casa e no guia, ANBIMA, grupo) e a nota de uso interno. Banco vem só de Tier 1 e 2 da lista
  da casa (com `incluirBancoSemNivel` a pedido) e pela taxa; crédito vem pelo VENCIMENTO, nunca pela taxa; a resposta diz
  quantas ficaram de fora (`foraPorNivel`, `cortadas`).

### Guia de emissoras de crédito (rascunho para o Research, desde 23/11/2026)

`node scripts/research-emissoras-credito.mjs` grava `dados/research/emissoras-credito/<AAAA-MM>/` (`guia.json` e o
cartão `emissoras-credito`, `status: rascunho`, no formato do de bancos). SÓ FATOS: séries, prêmio mediano (IPCA+
sobre a NTN-B, DI+ sobre o DI), mudança nas mesmas séries desde o início do arquivo e a alavancagem do grupo listado.
**Nenhum nível de risco**: os cortes são do Research (Corleta), como foram os do guia de bancos. Só dado público (ANBIMA e
CVM pelo universo); o script NÃO importa nada dos runs. Antes de distribuir, conferir os termos de uso da ANBIMA.

## Aprender (#/aprender, desde 04/11/2026)

Item próprio da seção Estudo do menu (nasceu como aba de Ações e saiu dela no mesmo dia), com 40 tópicos em 10 módulos (demonstrativos, margens, rentabilidade,
endividamento, valuation, proventos, crescimento, scores, risco, bancos). Texto e contas em
`app/js/ativo/aprender-conteudo.js`, desenho em `app/js/views/aprender.js`, estilo em
`app/css/aprender.css` (prefixo `ap-`). Rota com alvo `slug`: `#/aprender/divLiqEbitda`.

- **A conta de exemplo usa a DFP do último exercício** (`ficha.historico.anual`) e a última
  linha mostra o número do Prisma, de 12 meses. Os dois diferem, e o tópico "12 meses ou
  exercício?" ensina por quê. Não "corrija" o exemplo para bater com o do Prisma.
- **A interface continua sem recalcular indicador oficial**: a conta do Aprender é didática,
  feita na frente do leitor, e o número oficial vem pronto de `/api/ativo`.
- **Faixas de leitura são referência geral**, e o texto diz isso em cada régua. A cor da barra
  do histórico não julga (negativo pode ser bom: caixa líquido); quem julga é a régua.
- **Banco**: tópico com `financeira` mostra o aviso no lugar da conta quando o exemplo é
  financeiro; a DRE de banco tem cascata própria (intermediação, IR, lucro).
- **Celular**: o SVG tem `min-width: 600px` e rola dentro da seção. Encolhido para 300 px o texto
  dele ficava com menos de 5 px.
- Conferido rodando os 40 tópicos com WEGE3, PETR4, TAEE11, MGLU3 e ITUB4: sem NaN, undefined ou
  tópico vazio; traço só onde o indicador não existe, com o motivo escrito.

## Brazil Wealth (#/bw, desde 04/11/2026)

Área da Brazil Wealth dentro do Prisma: painel macro com os números da Carta Macro, da fonte
oficial. Próximas etapas combinadas: renda fixa e fundos (ANBIMA e CVM) e o gerador da Carta a
partir da transcrição do comitê (Claude pela API; a chave entra por `vercel env add`, nunca pelo chat).
Os pesos por perfil partem dos da carta de novembro e mudam conforme as cartas.

- **Área `bw` nasce FECHADA** (`api/_permissoes.js`): o padrão das outras áreas é liberado, e esta
  é confidencial do comitê. Administrador vê; os demais só se liberados em Acessos.
- `scripts/bw-macro.mjs [AAAA-MM-DD] [--publicar]` monta `cache/bw-macro.json` e publica a linha
  `bw:macro` do sx_base; `api/_bw.js` entrega por `/api/data?acao=bw-macro`. Roda na tarefa das
  21h30, antes dos coletores da B3, com log em `~/Library/Logs/prisma-bw.log`.
- **A ANBIMA só serve os últimos SEIS dias úteis** (curva zero, títulos públicos, debêntures).
  `scripts/bw-anbima-arquivo.mjs` guarda o bruto em `dados/bw-anbima/` todo dia; o arquivo começa
  em 26/10/2026 e o que não foi guardado não volta. A comparação de curvas mês contra mês da carta
  só existe a partir daí.
- **Validado contra a Carta de novembro** (referência 30/10): 64 dos 74 números batem; os outros
  são erro ou dado velho da carta (IPCA 12m de setembro é 4,58% no IBGE, não 4,57%; primário usado
  de julho com setembro já publicado; Tesouro de 23/10 estimado pela imprensa) ou fonte diferente
  (Treasuries do TradingView contra o Tesouro americano).
- **Brent é o FUTURO, primeiro contrato não vencido** (a carta usa TVC:UKOIL; USOIL é o WTI, não o
  Brent). O contrato do mês M vence no último dia útil de M-2, e no dia do vencimento já vale o
  seguinte: em 30/10/2026 venceu o de dezembro, e o de jan/27 fechou 113,43 contra 113,41 da carta.
  Fonte: Yahoo, Brent da NYMEX (BZ), que difere da ICE em centavos e às vezes em até US$ 1 (dado da
  ICE é pago). O à vista da EIA no FRED chegou a US$ 10 acima do futuro em outubro e não serve.
- Armadilhas: o FRED não responde com User-Agent de navegador; o SGS recusa `ultimos/N` acima de
  20; o SGS 5793 é NECESSIDADE de financiamento (o primário é o sinal trocado); a ETTJ escreve o
  prazo com ponto de milhar ("1.008" dias úteis).

- **Painel aprofundado** (05/11/2026), seções novas na tela e fatos novos no catálogo da carta:
  qualidade da inflação (núcleos MS 4466, MA 11426, EX0 11427 e DP 16122 em 12 meses, serviços
  10844, livres 11428, monitorados 4449, difusão 21379, IGP-M 189, IPCA esperado 12 meses do Focus
  suavizado), juro real EX-ANTE (Selic e pré de 1 ano contra a inflação esperada), P/L do Ibovespa
  e prêmio da bolsa sobre a NTN-B de 10 anos, atividade e crédito (IBC-Br 24364 e 24363, PNAD da
  tabela 6381, inadimplência PF 21084, endividamento 29037, comprometimento 29034, crédito/PIB
  20622, juro médio 20714, spread 20783), fiscal completo (DLSP 4513, nominal 5727, juros = 5727 −
  5793), contas externas (23079, reservas 13621, balança 22707), condições globais pelo FRED (HY,
  IG e crédito emergente OAS, breakevens, TIPS, prêmio de prazo Kim-Wright, NFCI, dólar amplo,
  balanço do Fed, seguro-desemprego, JOLTS, Michigan, BCE, Bund) e commodities pelo Yahoo (minério
  TIO=F, cobre, soja).
  - **Todo código de série foi conferido contra o título oficial** (catálogo de dados abertos do
    BCB, metadados do IPEA, cabeçalho do SIDRA) e o último valor. Os pares que enganam: 24363 é o
    IBC-Br SEM ajuste e 24364 o COM; 21082 é a inadimplência total e 21084 a de PF; 5727 é o
    resultado nominal e 5793 a necessidade primária.
  - **Contas da casa num módulo só** (`app/js/bw-contas.js`): a tela e o catálogo importam a mesma
    fórmula. Juro real ex-ante é contra a inflação ESPERADA; o CDI real ex-post continua no catálogo.
  - **P/L do Ibovespa**: carteira teórica do dia da B3 (`GetPortfolioDay`) e o P/L de cada empresa
    do universo; o lucro sobre preço do índice é a média ponderada pelo peso, com prejuízo entrando
    NEGATIVO (sumir com ele deixaria o índice mais barato do que é). `lpa × ações / valor de mercado`
    errava nas units (TAEE11 com 35,9% de lucro sobre preço para P/L de 8,4). A carteira é a de
    hoje: refazer uma data antiga não refaz o P/L, e o coletor nem tenta com data pedida.
  - **IPCA esperado 12 meses não se compara com a semana anterior**: a janela vira no fim do mês e a
    mediana salta sem mudança de opinião (29/10/2026 4,57%, 30/10 4,96%).
  - **Lacunas sem fonte oficial gratuita, declaradas e não estimadas**: risco-país (o EMBI+ do IPEA
    está inativo desde 08/2024), CDS de 5 anos, PMI/ISM, confiança da FGV.
  - O catálogo da carta cresceu de ~104 mil para ~112 mil caracteres (só o último ponto de cada
    série nova entra).

### Gerador da Carta Macro (#/bw-carta/<AAAA-MM>, desde 04/11/2026)

**Custo e fluxo (decisão do dono, 04/11/2026, depois de US$ 16 gastos sem uma carta pronta):**
- **Um botão, "Gerar carta"**, faz tudo no navegador, uma chamada curta por vez: pesquisa (fatos
  entram ACEITOS), proposta (tese, scores e projeções APLICADOS, marcados `decisoesPeloModelo`),
  alocação pelo motor e as seis partes. A equipe confere o produto final; os ajustes (scores, tese,
  fontes) ficam recolhidos e "Salvar ajustes" refaz só a redação. Amarelo não trava publicação;
  vermelho trava.
- **Modelos:** proposta e redação no Opus 5.5 em esforço BAIXO (`MODELO_REDACAO`); pesquisa no
  Sonnet 5.5, esforço baixo, 6 buscas. Medido: pesquisa US$ 0,36, proposta US$ 0,66, cada parte ~US$ 0,15 sem regravar o cache; cerca de US$ 2 por carta.
- **Teto de US$ 5 por edição** (`PRISMA_BW_TETO_USD`, subido de 4 pelo dono): cada chamada paga
  grava o custo (`custos` na edição, `custo` em cada grupo, pelo `usage` da própria API).
  `exigirOrcamento` recusa com 402 o que PASSARIA do teto (gasto + `PREVISAO_USD` da etapa), e a
  tela confere o orçamento das seis partes antes de soltá-las, porque em paralelo cada uma só vê o
  gasto anterior a ela. Com a trava antiga (só "já passou") a carta de teste chegou a US$ 4,29.
- **O bloco cacheado é idêntico na proposta e na redação** (`montarInsumos`; as decisões vão no
  fim do pedido, `decisoesParaTarefa`). A proposta grava o cache (~124 mil tokens, ~US$ 0,62 no
  Opus) e as seis partes só leem (~US$ 0,03 cada). No teste de 04/11/2026 quatro partes regravaram
  o cache porque saíram 8 s depois da primeira, antes de ela gravar: US$ 1,90 jogados fora. Em
  "Refazer só a redação" a primeira parte termina antes das outras saírem.
- **Agente não roda chamada paga à API sem pedir ao dono.** Teste é com a API simulada
  (`tests/bw-carta.test.mjs`).

`api/_bw-carta.js` (ações, gravação), `api/_bw-prompts.js` (prompts e esquemas, para o research
revisar sem abrir código), `api/_bw-fatos.js` (catálogo do painel), `api/_bw-verificar.js`
(conferência), `api/_claude.js` (API da Anthropic por `fetch`, sem SDK, porque o projeto não tem
dependência npm), Function `api/bw.js` (maxDuration 300), tela `app/js/views/bw-carta.js`.
Testes: `tests/bw-carta.test.mjs`, com a foto do painel de 30/10 em `tests/fixtures/`.

Caminho: criar (fotografa o painel na edição) → transcrição (.docx do Meet, lido sem biblioteca)
e notas → **propor** (modelo propõe 2 ou 3 teses candidatas, scores e projeções, com trecho
literal da transcrição) → **decisões** (o Comitê escolhe a tese e confirma scores e projeções; a
alocação por perfil é CALCULADA pelo motor, `api/_bw-motor.js`) → **redigir** (6 grupos em
paralelo) → revisão → publicar.

Regras vindas da "BW Plataforma · Especificação técnica" (Felipe, 04/11/2026), que descreve o
sistema irmão `bw-plataforma` (Next.js + Neon):
- **Motor** (seções 6.2 e 6.3): peso = mín + (máx − mín) × score/100, normalizado, bandas da
  versão SAA da edição por perfil (desde o pacote BW-motores-v3, as do `saa.json`; ver "BW v3"
  abaixo); o caso da carta é Híbrido com liquidez zero. Peso por perfil nunca
  é digitado nem editável. Arredondamento da carta: cada classe a duas casas e o centésimo que
  sobra vai para RF Pós-fixada; com isso os 40 pesos e as 40 variações (contra outubro) da carta
  de novembro saem iguais ao impresso (`tests/bw-carta.test.mjs`). Versão nova = chave nova no
  `saa.json`, nunca edição da vigente.
- **Checagens de coerência dos scores** (5.3, `checarScores`): IPCA 12m acima do teto com RF
  Inflação < 40, Selic ≥ 13% com RF Pós < 40, curva pré inclinada com RF Pré < 40, Multimercados ou
  Previdência ≠ 0, mais de 4 classes numa faixa extrema. Alertam, não bloqueiam. A checagem
  tese × score por LLM ficou de fora (custo).
- **Voz BW** (8.3, `verificarVoz`): termo vetado (lista `TERMOS_VETADOS`, a mesma injetada no
  prompt) e número fora do padrão pt-BR bloqueiam a publicação; parágrafo com mais de cinco linhas
  pede revisão. Não há reescrita automática: a correção é pela tela.
- **Tese** (etapa 2): só vale com escolha explícita; sem tese, as decisões não se confirmam.
- **A variação do mês parte dos pesos IMPRESSOS na edição anterior** (`anterior.pesos`; na
  importada, os lidos do PDF), não do motor rodado de novo nos scores antigos. A carta de
  setembro/2026 arredondou o Agressivo tirando o centavo de RV Exterior (30,28%) e não de RF Pós
  (7,21%), e a de outubro imprimiu −0,59 e −1,44 contra esses números. Com essa regra o motor
  reproduz as duas cartas técnicas (outubro e novembro) ao centésimo: 80 pesos, 80 variações e as
  linhas de total "Exterior (RF + RV)" e "RV Brasil (Cons. + Agr.)" (`agregados`, ids
  `alocacao.<perfil>.Exterior (RF + RV)` para o modelo citar).
- **Padrão das cartas (mapeamento de ago a nov/2026)** está nos prompts: a cadeia "fato →
  mecanismo → reenquadramento → classe e score → instrumento → gatilho" e os enquadramentos da casa
  (custo de oportunidade contra o CDI, limiar de 8% de juro real, implícita contra o teto, causa do
  movimento, dólar como hedge, ponto de duration, casa × Focus, cenários com resposta em scores,
  r − g e dominância em fase 1 / fase 2). As contas desses enquadramentos são feitas em código e
  entram no catálogo como `casa.*` (CDI real, Selic − Fed, pico do juro real e distância a 8%,
  implícita menos teto, inclinação da pré, primário que estabiliza a dívida). Mais de 80% dos
  números da carta de novembro NÃO estavam na reunião: daí o painel ampliado e a pesquisa.
- **Painel ampliado** (`scripts/bw-macro.mjs`, 04/11/2026): CPI e núcleo, payroll, desemprego,
  PIB dos EUA, hipoteca de 30 anos, Nasdaq, VIX, dólar à vista (Fed H.10, não a PTAX), mediana do
  dot plot, Treasury de 30 anos, spread 10 − 2 e bitcoin pelo FRED; ouro pelo Yahoo (COMEX);
  **DI futuro por vencimento** pelo endpoint público da B3, último negócio do dia, guardado em
  `dados/bw-di/` (o histórico de ajustes da B3 virou página dinâmica; o arquivo começa em
  04/11/2026). Séries de apoio entram no catálogo com janela diária de 15 dias, para o catálogo não
  pesar em toda chamada (~112 mil caracteres).
- **Levantamento com busca na web** (etapa 1 da especificação, ação `levantar`):
  - Usa a busca BÁSICA (`web_search_20250305`). A variante com filtragem dinâmica (20260209)
    processa os resultados em código e devolve o texto final sem citação nenhuma (conferido em
    04/11/2026), o que torna o fato inconferível.
  - O fato é o parágrafo com todas as fontes citadas nele. Só o que alguém confirma na tela entra
    nos insumos, e a origem "pesquisa" é conferida contra o TRECHO da fonte (`cited_text`), nunca
    contra o resumo do modelo.
  - Primeiro teste real: 43 fatos com fonte, 12 buscas, 102 s, ~424 mil tokens de entrada (os
    resultados são reenviados a cada passo), cerca de US$ 2. `PRISMA_BW_BUSCAS` limita as buscas.
  - O modelo às vezes usa fonte secundária e avisa no texto; por isso a confirmação é fato a fato.
- **PDF da carta** (botão "Baixar PDF", `app/js/bw-documento.js` e `app/css/bw-documento.css`):
  documento A4 em pé pelo `imprimirPaginas`. A4 em pé porque é o papel padrão do Safari, então sai
  igual nos dois navegadores sem o cadastro de papel dos slides. Tabelas (grid, alocação com totais,
  BW × Focus, Focus, Tesouro) e curvas saem do dado. **Ordem de perfis e classes é sempre a fixa**
  (`PERFIS`, `CLASSES`): o Supabase guarda em jsonb, que devolve as chaves na ordem dele, e a tabela
  de alocação saiu com Arrojado antes de Conservador. Nunca usar `Object.keys` para ordenar.
- **Context Pack (`macro-vigente.md`), a versão Máquina da carta** (`api/_bw-contexto.js`, botão
  "Context Pack", `/api/bw?acao=contexto`): o cartão que a skill `bw-analise-carteira` consome
  (documentos da casa "Padrão das duas versões" e "Precedência e anti-vieses", ago/2026). Sai da
  edição sem chamada ao modelo (scores, pesos do motor, painel) e é gravado NA MESMA publicação do
  texto (`carta.contextPack`): publicar uma sem a outra é o que faz a IA aplicar algo que a casa
  não disse. `conferirContextPack` roda a parte testável do checklist de aceite.
  - **Conflito de bandas: resolvido pela decisão D3 (12/11/2026).** As bandas de mandato da skill v2
    (SKILL.md §Agente 4) deixaram de existir; carta e proposta usam a mesma SAA, da versão da carta.
    Até lá o pack declarava o conflito na linha R1a; no formato novo do pack (Etapa 2 do pacote) ela sai.
  - **Revisão do motor (Felipe, 03/11/2026):** o motor daqui é o mesmo da reimplementação dele
    (bandas iguais, MM e Previdência lineares de 0 a 10%). Dos oito pontos em aberto, dois viraram
    leitura automática, sem mudar peso nenhum: o efeito cruzado da normalização (`efeitoCruzado`:
    classe com score parado que mudou de peso, ex. Alternativos +0,05 a +0,45 pp em novembro), que
    vai para o PDF ("Leitura do motor"), para o pack e para as decisões do modelo; e o peso final
    fora da banda (`foraDaBanda`: Agressivo com RF Pós 7,57% contra teto de 7,5% em novembro).
    As metas do Arrojado somam 104,5% nas três versões do `saa.json`, e a tabela fica assim: o motor
    normaliza (decisão D2). A correção caseira `2026b` (05/11/2026) saiu do código (D4); nenhuma carta
    publicada a usou. Carta sem `alocacao.politica` gravada é lida como 2026.
  - A visão da casa do cartão 00 (exterior redutor de risco, ciclo por CDI e IPCA+ e não por pré,
    MM alvo 0, sem "acreditamos que") entrou no `REGRAS` dos prompts: a carta é a fonte N2 que os
    agentes de carteira aplicam, então não pode contradizê-la.
- **PDF no padrão gráfico das cartas** (reescrito em 04/11/2026 depois de o dono achar a primeira
  versão muito abaixo): capa e fechamento escuros (`@page escura`, injetada DEPOIS da regra geral,
  senão o Chrome aplica a margem também à capa), rodapé por caixas de margem do `@page`
  (`dentroDaPagina` no `imprimirPaginas`), Fraunces itálica no lugar da Larken comercial. O reset
  do documento é `:where()`: com especificidade normal ele vencia os rótulos em caixa alta.
  O Focus não entra (pedido do dono). Conferido página a página contra a carta de novembro impressa
  pelo Chrome headless.
  - **Espaço em branco (05/11/2026, 23 para 17 páginas):** cada seção é uma PÁGINA NOMEADA do
    `@page` (`paginasNomeadas`): logo (SVG em data URL) e sobretítulo saem nas caixas de margem de
    toda folha, e o texto corre de uma folha para a outra. Antes o cabeçalho estava no HTML e cada
    bloco abria folha nova. Página nomeada nova sempre quebra folha, por isso Doméstico e Política
    dividem uma (`s04`) e Classes e Riscos outra (`s06`), com filete (`.continua`). Gráfico vai no
    FIM da subseção: posto antes das caixas, empurrava o título para o pé da folha (18 páginas).
  - **Gráficos que saem do painel, sem modelo:** Brent em barras mensais, Treasuries 2 e 10 anos,
    ouro e bitcoin, Ibovespa e dólar, mapa de calor do primário que estabiliza a dívida
    (s* = (r − g)/(1 + g) × dívida, juro real da ETTJ contra PIB do Focus), primário de 12 meses e
    cartões fiscais. Cada um é casado com a subseção pelo TÍTULO e, sem título que case, pela frase;
    os essenciais (`sempre`) que nenhuma pediu vão para o apêndice da seção. A caixa de implicação
    cujo título nomeia uma classe ganha o cartão de score da carta (score, posição, "era X").
- **Pauta do mês: a estrutura da carta se adapta (05/11/2026).** Mapeamento das cartas de ago a
  nov/2026: FIXO é capa, sumário, resumo, posicionamento, alocação, visão por classe, riscos e
  fechamento; FLEXÍVEL é a lista de subseções de internacional, doméstico, economia e política, e
  o tema extra do mês. A proposta (mesma chamada, sem custo a mais) devolve `pauta`: leitura do que
  mudou de regime, subseções de cada seção flexível com título e foco, uma seção ESPECIAL quando um
  tema domina o mês e muda mais de uma classe (ex.: IA quebra e o fluxo vai para commodities), e
  gráficos extras escolhidos do cardápio de séries do painel (`app/js/bw-series.js`: uma série ou
  de duas a quatro em base 100). `sanearPauta` tira gráfico de série que o painel não tem. A
  redação segue a pauta com os títulos exatos; o grupo `especial` só é redigido e cobrado quando a
  pauta o pede, e entra no PDF como "Em foco", sem número, antes dos cenários, para não renumerar as
  seções fixas. A equipe ajusta em "Ajustar estrutura" (uma subseção por linha,
  `Título | foco | serie+serie 12m`) e refaz a redação. Minério, cobre e soja passaram a guardar a
  série no painel (`scripts/bw-macro.mjs`) para poderem virar gráfico.
- Há duas cartas por mês: a técnica do Comitê (confidencial, 13 a 20 páginas, com pesos, a que o
  gerador produz) e a versão ao cliente (7 páginas, linguagem simples, sem pesos). A técnica de
  outubro trouxe a **segunda etapa condicionada** (grades de alternância e continuidade para
  depois do 2º turno), que o gerador ainda não modela. A carta publicada vira a "carta anterior" da seguinte; a primeira entra por
"Importar carta publicada (PDF)".

- **Todo número do texto é conferido, e o modelo não tem origem "memória".** O catálogo dá um id a
  cada número do painel (`td.ipca2032@2026-10-30`, `focus.IPCA.2027.hoje`, `ibov.max`). O modelo
  declara a origem de cada número: id do painel, conta sobre ids (avaliada aqui), decisão do
  comitê, trecho LITERAL da transcrição ou das notas, trecho da carta anterior (amarelo: pode ter
  envelhecido) ou contagem. Sem origem, escreve `[VERIFICAR: ...]`. Bloqueado ou amarelo não
  conferido trava a publicação. Rodado contra a carta de novembro, pega os erros que passaram nela:
  Tesouro IPCA+ 2032 de 23/10 era 6,76% (não 6,72%), então a alta foi de 113 bps (não 117), e o
  IPCA 12 meses de setembro é 4,58%.
- **Número corrigido à mão herda a origem do que estava na mesma posição** (`herdarDeclaracoes`) e é
  conferido de novo: corrigir o valor não exige redeclarar, e corrigir para um valor que a origem
  não sustenta continua bloqueado.
- **Sinal só conta colado no número**: em "IPCA + 7,89%" o + é da fórmula. Traço entre dois números
  ("3,75-4,00%") é faixa, não negativo. Ano solto, data, ordinal, "01" de numeração e nome com
  número (S&P 500) não são dado.
- **As regras vão como `system` idêntico em todas as chamadas e os insumos (catálogo, decisões,
  transcrição, notas, carta anterior) como primeiro bloco com cache**; só a tarefa do grupo muda no
  fim. "Redigir tudo" dispara o primeiro grupo e os outros 8 s depois, para reaproveitar o cache.
- Cada grupo grava numa linha própria (`bw:carta:<mês>:<grupo>`): as cinco redações paralelas não
  disputam a versão da edição (`bw:carta:<mês>`). Local: `data/bw.json` (`PRISMA_BW_ARQUIVO` nos testes).
- Chave: `ANTHROPIC_API_KEY` só no servidor (`vercel env add`); sem ela, criar, decidir, editar e
  revisar funcionam, e propor, redigir e importar respondem 503 com o recado.
- A tabela do Focus, o grid, a alocação, o Tesouro Direto e as curvas são desenhados a partir do
  dado (as funções da tela do painel), nunca reescritos pelo modelo.
- **Primeiro teste real (04/11/2026, comitê de 28/10, Opus 5.5 esforço alto; desde então o padrão é médio (`ESFORCO`)):**
  - **Proposta (89 s):** acertou a direção dos movimentos de pré, RV Agressiva e RF Exterior, mas
    não a intensidade. Não moveu RF Pós, RF Inflação nem RV Conservadora, e listou as três como
    dúvida. A transcrição não diz número de score, por isso a confirmação humana é obrigatória.
  - **Redação:** cada grupo grava ~93 mil tokens de insumo no cache; o primeiro grava e os outros
    só leem.
  - **Precisão:** nas partes refeitas, 273 números conferidos e 5 bloqueios, todos legítimos
    (dado que não está em insumo nenhum).
  - **Tempo:** o "Cenário doméstico" inteiro estourou 32 mil tokens de saída em 277 s, perto dos
    300 s da Function, e foi dividido em `domestico` (mercado e juros) e `economia` (inflação,
    atividade, fiscal). Com seis grupos, cada um levou de 131 a 206 s. Grupo novo que crescer
    precisa ser dividido de novo, não ganhar mais `maxTokens`.
- **Score mudado pela equipe perde a justificativa da proposta.** Sem isso as decisões iam ao modelo
  como "90 -> 60 · Mantido em Strong OW", e ele travava o texto em [VERIFICAR], com razão.
- **Ids das decisões vão escritos por extenso** (`score.RF Pré = 30`, `alocacao.Moderado.RF Pré = 8,87`,
  `projecao.Selic (fim).2027 = 15`): o modelo não pode adivinhar o formato.
- Meta de inflação (3,00% / 4,50% / 1,50%) e o limiar de 8% de juro real estão no catálogo como
  `meta.*` e `limiar.juroreal`. Conta aceita o resultado com cada parcela arredondada como a carta
  a exibe (4,62 − 4,20 = 0,42 pp, mesmo que os valores cheios deem 0,43).

## Proposta comercial: análise de carteira BW (desde 05/11/2026, só o motor)

Segundo produto da Brazil Wealth, separado da Carta: carteira do cliente + transcrição da call →
R1 (consolidação comparada à carta) → R2 (apresentação com as premissas da reunião). A proposta é
por CLASSE, não por ativo. Fonte: skill `bw-analise-carteira` v2 (cartões em `cards/`, Pedro
Cultrera, ago/2026) e a "Especificação técnica" do Felipe, §7.

- `api/_bwp-cartoes.js`: os cartões de universo como DADO (ações, FIIs, offshore, emissores, com
  vigência). Nenhuma regra deles pode ser redigitada num prompt (especificação, §4).
- `api/_bwp-analise.js`: agentes 2 a 6 em código (tributação, liquidez, alocação, custos, produtos),
  o catálogo de gatilhos T-CRED a T-EST e a Dor Primária. Não chama API.
- `tests/bw-proposta.test.mjs` com `api/_bwp-exemplo.js`: o Caso Sintético 01
  e a Variante B. Os 30 IDs que devem disparar disparam, os 21 proibidos não, e a Dor Primária
  (T-CRED-01, R$ 180 mil) e as secundárias (T-LIQ-02; T-TRIB-05 + T-PROD-06) batem.
- **O gabarito tem seis erros, e o código segue a regra, não o exemplo** (lista no fim do teste):
  BMG acima do FGC também dispara T-CRED-03, A01 vence em 652 dias e entra em T-TRIB-03 e no bucket
  Médio, T-PROD-08 também acusa KNCR11, a gestora e os setores, a corretagem incide sobre R$ 910 mil
  e os buckets do gabarito somam R$ 3,26 MM para um patrimônio de R$ 3,2 MM. Avisar o dono do caso
  antes de "corrigir" o código para bater com ele.
- **Banco cujo nome contém a chave de outro: exceção à mão, não chave mais longa** (24/11/2026, aval do
  dono). A lista da casa vale pela PRIMEIRA chave que casar, e "Banco Caixa Geral Brasil" (Ágora) saía Tier 1
  pela chave "caixa" da Caixa Econômica. O `tierDoEmissor` do `_bwp-analise.js`, por onde passam os três usos
  do nível no motor (FGC, aderência ao cartão e T-CRED-06), aplica antes `tiersSemFalsos` (`FALSOS_DA_CASA`
  no `_rf-nomes.js`, a mesma lista da prateleira). O cartão não lista a Caixa Geral, então ela sai "sem
  dados": T-CRED-02 (Alto), deixa de aderir e o excedente do FGC passa de Médio a Crítico. Classificá-la (o
  guia do IF.data de 06/2026 a põe em Tier 2) fica para a atualização do cartão, decisão do dono; com a
  exceção, uma chave "caixa geral" passa a valer. Chave mais longa sozinha não resolvia (a lista não tem
  "caixa geral"). Conferido: análise do Caso 01 e da Variante B idêntica byte a byte, e dos 335 nomes de
  banco conhecidos (guia, prateleira, runs) só as quatro grafias da Caixa Geral mudam. A fórmula do T-CRED-02
  diz "sem dados no IF.data" também para banco que o guia classifica: aqui "sem dados" é "fora da lista da
  casa". Exceção nova da mesma espécie vai em `FALSOS_DA_CASA`.
- **Bandas: régua única (D3, 12/11/2026).** T-ALO-01/02 medem a carteira contra a banda SAA do perfil
  na versão da carta em que a proposta se apoia; T-ALO-04 usa o máximo da banda de RF Pré do perfil
  (15 · 12 · 8,5 · 7,5), não 10% fixo. `BANDAS_MANDATO` e `mandato.bandas` saíram. No caso sintético 01
  isso troca os T-ALO-02 do gabarito (antes e depois no teste; revisar com o dono do caso, P8).
- **Duas leituras minhas onde o cartão não fixa a regra:** secundárias são uma por família, a mais
  severa, na ordem com a promoção do objetivo, juntando gatilhos sobre as mesmas posições; e
  T-LIQ-06 dispara com necessidade de caixa declarada e cota marcada a mercado no bucket Curto (a
  Variante B mantém o gatilho mesmo sem mês descoberto).
- **Cartão de universo vencido nunca bloqueia (decisão D13 do Felipe Corleta, 17/11/2026; pacote
  BW-motores-v3, Etapa 0).** A proposta usa a última versão publicada; `alertasDosCartoes` (api/_bwp-cartoes.js)
  dá um alerta ao consultor na tela da proposta e no detalhe técnico (atenção até 45 dias, alto depois, com o
  pedido de republicação à The Link Research). O alerta não é gatilho (o T-EST-05 saiu do catálogo), não entra
  na Dor Primária e não vai à apresentação. `semCompra` fica sempre vazio. Até 17/11, o cartão vencido há mais
  de 45 dias suspendia a compra nas classes dele, e os quatro cartões de universo (vigência 30/09) travavam a
  renda fixa inteira desde 15/11.
- **Tela `#/bw-propostas/<id>`** (menu Brazil Wealth · Propostas, área `bw`, fechada), sem API:
  Bloco 0 em formulário, posições numa tabela editável (nome, classe, tipo, emissor, quantidade,
  preço médio, valor atual, P/L, vencimento, liquidez; o resto em "Mais"), com "Colar do Excel"
  para acrescentar linhas (cabeçalho com os nomes de `COLUNAS`). Aplicado = quantidade × preço
  médio quando a fonte não traz o aplicado. SELO-1, perguntas da Fase 1 e o
  diagnóstico (Dor Primária, Bloco 7, alocação contra a banda e contra o alvo da carta publicada,
  liquidez, FGC, custos). "Abrir o caso de teste" cria uma proposta com o Caso Sintético 01.
  Servidor: `api/_bwp.js`, pela mesma Function e rota da carta (`/api/bw?acao=proposta*`, desviado
  no começo de `executarBwCarta`). Linha `bw:proposta:<id>` no sx_base; a gravação da BW mudou para
  `api/_bw-registros.js`, compartilhada pelas duas.
  - **Os agentes só rodam com o Bloco 1 selado** e o SELO-1 fechando (soma dentro de 0,5% do
    patrimônio declarado). Salvar posições desfaz o selo: o selado é imutável.
  - Classe fora das 11 é recusada com o erro na tela, não adivinhada.
- **Leitura do extrato (Agente 1, `api/_bwp-leitura.js`, botão "Enviar extratos")**: PDF de
  corretora, print, .xlsx ou CSV, UM arquivo por chamada (a Function recusa corpo acima de 4,5 MB;
  limite de 3,2 MB por arquivo). Sonnet em esforço baixo, cerca de US$ 0,10 a 0,20 por arquivo
  (estimado, não medido em chamada real). Teto por proposta `PRISMA_BWP_TETO_USD` (padrão US$ 1),
  conferido ANTES de chamar com previsão de US$ 0,30. As posições lidas se SOMAM às da tabela, a
  custódia entra no Bloco 0 como não reconciliada, e o selo cai.
  - **Excel vai como TEXTO** (`api/_planilha.js`, leitor de .xlsx sem biblioteca): custa uma fração
    do PDF e deixa conferir cada número. Valor que não aparece na planilha ganha [A CONFIRMAR];
    soma lida contra o total da própria fonte acima de 0,5% vira aviso. No PDF não há texto para
    conferir: o que vale é o selo contra o total do extrato. .xls antigo é recusado (salvar como .xlsx).
  - FII e Fiagro são **Fundos Imobiliários** (Revisão 2, 06/11/2026) e a leitura devolve a sub-classe
    (`subclasseFii`: Tijolo, Papel High Grade, Papel High Yield, Híbrido, FoF ou Fiagro) só quando a
    fonte diz; sem ela, `[A CONFIRMAR]` e pergunta na Fase 1. Ver "BW v3" abaixo.
  - Total do extrato vira o patrimônio declarado quando o consultor não digitou outro
    (`patrimonioOrigem: 'fonte'`).
  - **Excel da XP ("Posição Consolidada") é lido em CÓDIGO** (`api/_bwp-xp.js`): custo zero e exato.
    Conferido em 05/11/2026 num arquivo real: quatro posições, soma igual ao patrimônio da XP ao
    centavo. A categoria da XP ("Renda Fixa > Pós-Fixada") nunca vira classe: a classe é a BW, pela
    regra da SKILL. Seção que o leitor não conhece devolve null e o arquivo vai para o modelo. O
    Excel da XP prefixa toda tag (`<x:row>`), e o leitor de .xlsx tira o prefixo; sem isso ele dizia
    "nenhuma célula preenchida". Teste com arquivo FICTÍCIO no mesmo formato
    (`tests/fixtures/bwp-xp-consolidada-ficticia.xlsx`): dado de cliente não entra no repositório.
  - **PDF da XP pelo modelo: US$ 0,05 e 14 s, medido** (3 leituras reais em 05/11/2026, com
    autorização do dono). O texto do PDF sai picotado pelo PDFKit ("R$ 1 . 082. 984 ,76"), então
    não há leitor em código para ele. As regras do prompt que a leitura real pediu: indexador só
    CDI%/CDI+/IPCA+/Pré, cotização de fundo só se a fonte disser (o modelo deduzia D+0 de coluna
    zerada), [A CONFIRMAR] só para valor ou identidade duvidosa (data incoerente da corretora é
    aviso), e aviso só de problema.
  - Avenue: o print vai como imagem. Símbolo .XLON e ISIN IE = UCITS irlandês, ISIN LU = Luxemburgo,
    money market em dólar = RF Exterior. Ainda não testado com print real.
  - O Banco XP não está no lookup do cartão de emissores: sai "sem dados" e dispara T-CRED-02. É a
    regra (nunca inferir tier por marca); quem resolve é a atualização do cartão.
- **Posição em dólar (Avenue e conta lá fora)**: cada custódia tem o checkmark "Em dólar", que já
  nasce marcado para nome de corretora no exterior (`RE_CORRETORA_EXTERIOR` em `api/_bwp.js`:
  Avenue, Interactive Brokers, Schwab, Nomad...). Posição em US$ guarda o número DIGITADO como
  original (`valorOriginal`, `aplicadoOriginal`, preço médio em US$) e o `valor` em reais sai de
  `converterMoeda` com o USD/BRL do Bloco 0, gravado em `cambio`. Trocar o câmbio reconverte tudo e
  derruba o selo; marcar ou desmarcar "Em dólar" reinterpreta o número digitado da custódia. Sem
  câmbio a posição fica zerada com [A CONFIRMAR] e uma pergunta, e o SELO não fecha. A leitura do
  extrato devolve a moeda da fonte e NÃO converte: quem converte é o Prisma.
- **Fase 3, a reunião (R2)** (`api/_bwp-call.js`, cartão "Fase 3 · Reunião com o cliente"): a
  transcrição (colada, .docx, .txt, .vtt) vira premissas tema · o que ficou definido · trecho
  literal · ajuste num campo do Bloco 0 (perfil, objetivo, horizonte, necessidade de caixa,
  titularidade, residência, qualificado, restrição, posições a manter, ou só registro). Sonnet em
  esforço baixo: **US$ 0,02 e 7 s, medido** com uma call fictícia em 05/11/2026.
  - **O trecho é conferido no código** contra a transcrição (sem acento, caixa e pontuação):
    premissa sem fala que a sustente fica "não aplicável" e não entra nem selecionada.
  - Nada se aplica sem clique. Aplicar guarda o Bloco 0 anterior em `historico` e sobe a revisão
    (R1 → R2, "Proposta de fechamento"). A call NUNCA muda posição: número dito que diverge do
    extrato vira pergunta [A CONFIRMAR] (`divergenciasCall`), e o selo do Bloco 1 continua de pé.
  - O primeiro teste real mostrou que o modelo juntava "viver de renda" à retirada e não criava a
    premissa de objetivo; o prompt agora pede o objetivo como premissa própria.
  - Restrições e posições a manter ficam registradas no Bloco 0; o motor ainda não as aplica como
    trava (a especificação prevê `fator` e `travar_valor`).
- **Apresentação (Agente 7)** (`api/_bwp-apresentacao.js` no servidor, `app/js/bwp-apresentacao.js`
  e `app/css/bwp-apresentacao.css`, prefixo `bwa-`): 16:9 na identidade da carta, de 15 a 18
  slides na ordem da SKILL.md §Agente 7, com PDF pelo `imprimirPaginas` (13,333 x 7,5 pol.) e
  Markdown para o Claude Design (`# SLIDE N — TÍTULO`, `**Agente:**`, `**Gatilhos:**`).
  - **Tabela, KPI e gráfico saem do código; o modelo escreve só título-achado e pontos.** Todo
    número do texto passa por `conferirFrase` contra `fatosDaProposta` (valores da análise,
    números das fórmulas dos gatilhos e das descrições das posições): número sem origem, termo
    vetado ou formato fora do pt-BR derruba o trecho, e a tela usa o título de reserva. Medido em
    05/11/2026 com o caso sintético: **US$ 0,06, 19 s, 132 números conferidos**. Na primeira rodada
    o modelo somou C6 e BMG (R$ 220 mil) por conta própria; a conferência barrou.
  - **Trava da especificação: sem Carta Macro PUBLICADA o Agente 7 não roda** (409). A carta de
    novembro de 2026 que está publicada no Prisma é a edição de TESTE do gerador (publicada em
    05/11, política 2026, scores diferentes dos impressos); a regravação com a 2026-11-04 espera a
    decisão do Felipe (P3).
  - `movimentosPropostos`: alvo da carta (motor, perfil do cliente) contra o atual, em R$.
    Multimercado e previdência cortam só o excesso acima do teto da banda (AV-11, AV-12): a
    primeira versão mandava resgatar o VGBL inteiro. Compra em classe com cartão vencido sai
    "suspensa"; em RV Agressiva, "fora do mandato". `trocasDeterminadas` nomeia o substituto do
    cartão (SPY → CSPX) e pula o que o cliente pediu para manter.
- **Taxa contratada** (`app/js/taxa.js`, compartilhado entre servidor e tela): `indexador` (CDI%,
  CDI+, IPCA+, Pré) e `taxa` (o número naquele indexador). Lida da coluna Taxa do Excel da XP, do
  modelo na leitura, do campo "Taxa" da tabela ("110% CDI", "IPCA+7,5") ou, na falta, do nome da
  posição ("CDB C6 105% CDI"); só número colado a % ou + conta, senão "TESOURO IPCA+ 2035" virava
  taxa de 2035. Isento de PF mostra o equivalente bruto a 15% de IR (só % do CDI e prefixado, em que
  a conta é direta). Na apresentação: coluna Taxa na composição, e nos movimentos a referência do
  Tesouro Direto que a carta fotografou (`referenciasDaCarta`, vértices de 1 a 7 anos).
- **Linguagem de cliente na apresentação (05/11/2026)**: AID, código de gatilho (T-CRED-03),
  marca entre colchetes, "Tier", "cartão" e "mesa" não saem no slide. A tradução é uma só,
  `app/js/bwp-linguagem.js` (nome e tema de cada achado, prioridade em palavras, o que é só para a
  mesa em `SO_PARA_A_MESA`), e `conferirFrase` recusa o texto do modelo que traga código ou data
  ISO. O renderizador também filtra texto gravado antes dessa trava. Estrutura dos slides tirada
  do deck de referência da casa (proposta Leonardo Zortea, out/2026): capa, alinhamento e
  ressalvas (A confirmar, Preliminar, Definido), perfil e objetivos, carteira atual, composição,
  diagnóstico, pontos de atenção, cenário do Comitê, alocação proposta, implementação por classe,
  posições a trocar, tributação, liquidez, custos e proposta comercial (0,50% a.a.), execução e
  próximos passos. O anexo de gatilhos saiu do deck: o detalhe técnico fica na tela.
- **Alvo da proposta fecha em 100%** (`app/js/bwp-alvo.js`, usado pelo servidor e pelo slide):
  multimercado e previdência tolerados até o teto da banda saem das outras classes na proporção
  da carta. Antes a tolerância ia por cima dos pesos da carta e o caso sintético somava 117,6%,
  com compras maiores que as vendas.
- **Tela em etapas** (Cliente, Carteira, Diagnóstico, Reunião, Apresentação), uma de cada vez. O
  diagnóstico abre no resumo em palavras; Dor Primária, gatilhos e blocos ficam em "Detalhe técnico
  para a mesa". A Carta Macro tem a mesma régua (Insumos, Gerar, Revisar, Publicar).
- **Assistente da BW** (`api/_bw-assistente.js`): o cardápio de alterações de proposta (classe,
  tipo, nome, emissor, taxa, vencimento, liquidez, quantidade, preço médio; perfil, objetivo,
  horizonte, titularidade) e de carta (trocar trecho exato, mudar score), as validações e o MANUAL
  técnico montado com as constantes do código. Quem conversa é o assistente global (abaixo); a
  aplicação continua nas rotas da BW (`proposta-assistente-aplicar`, `assistente-aplicar`), que
  conferem cada ação de novo. Nada muda sem o clique, valor de extrato não se edita conversando,
  carta publicada não recebe mudança.
- Falta: as travas de restrição no motor.

## Regras do motor da BW como dado (#/bw-regras, desde 05/11/2026)

Bandas SAA (a régua única da carta e da proposta), reserva mínima, custos, garantias, listas da casa (ações, FIIs,
gestoras, ETFs, substitutos, bancos por tier), validade dos cartões, a TABELA DE TIPOS DE ATIVO e
instruções livres a cada modelo moram na linha `bw:regras` do sx_base (`api/_bw-regras.js`); cada
gravação cria `bw:regras:v<n>` com quem, quando e por quê. Sem nada gravado vale `regrasPadrao()`,
que é exatamente o que o código fazia. Qualquer login da área `bw` edita (decisão do dono).

- **A análise lê as regras vigentes** (`analisar` no `_bwp.js`, `analisarCarteira(dossie, { regras })`):
  a troca é síncrona no começo da análise, então duas análises não se misturam.
- **Tela:** "Motor ao vivo" roda a análise de uma proposta (ou do caso de teste) e mostra cada
  decisão por posição (tipo, classe, tributação, prazo, tier, universo, achados); com rascunho, roda
  vigente contra rascunho e lista o que entra, sai e muda ANTES de salvar (`regras-simular`).
  Histórico com diferença de cada versão e "Restaurar" (grava versão nova igual à escolhida).
- **Bandas da carta editadas viram política nova** (`regras-v<n>`); a carta grava as bandas que usou
  em `alocacao.bandas`, então editar não muda carta feita.
- **Tabela de tipos de ativo** (`TIPOS_PADRAO`, 40 tipos: bancária, crédito, fundos pelas classes da
  CVM 175, RV, exterior, previdência, COE, cripto): classe BW fixa, "pela taxa" (indexador) ou "pelo
  mandato" (classes permitidas), tributação, FGC, cota e crédito. A leitura do extrato escolhe o
  TIPO e `classePelaTabela` aplica a classe por código, com aviso quando troca: Fiagro com meta
  IPCA+ é Fundos Imobiliários, nunca RF Inflação. A tabela também decide o que o FGC cobre: **Letra Financeira e LIG
  não têm FGC**, e até 05/11/2026 o motor contava a LF.
- **Metas da SAA que não somam 100% são aviso, não trava**: o Arrojado soma 104,5% e o motor normaliza
  (D2). As bandas de mandato (que somavam 95% no Conservador e no Moderado) saíram com a D3.
- **Regra gravada antes da Revisão 2** (`normalizarRegras`): política SAA sem a lista de classes é de
  10 classes e não vale para carta nova, então cai na vigente do `saa.json`; `mandato.bandas` some.
- **O cartão "macro vigente" é a Carta publicada**: vale da publicação até o fim do mês seguinte ao da
  carta. Antes contava como vencido desde 30/06 e suspendia compra em RF e multimercados.
- **Instruções da casa** (leitura, apresentação, carta, Carlos) entram no fim das instruções de cada
  etapa; na carta vão na tarefa, fora do bloco em cache.
- **Pelo Carlos:** ferramenta `regras_do_motor` (o que está gravado, com o caminho de cada regra) e
  ação `regra` (caminho e valor), conferida por `aplicarCaminho` e aplicada pela rota
  `regras-aplicar`, que grava versão nova com o motivo "Pedido ao Carlos".
- **Teste de estresse do Carlos** (perguntas do Pedro, 05/11/2026, US$ 0,21 por rodada): ele não
  inventou regra, mas a primeira rodada mostrou cinco buracos, fechados no mesmo dia. (1) Os regimes
  de tributação passaram a ter o texto da regra (`regimes`, editável). (2) Os tipos de fundo ganharam
  os nomes do mercado (`aliases`: FIC, Referenciado DI, Curto Prazo, FOF, Fundo de índice). (3) O
  spread de cada título agora é calculado contra a referência de mesmo prazo (`rendaFixa` na
  análise: % do CDI contra 100%, IPCA+ e pré contra a ETTJ da Carta, isento pelo equivalente bruto).
  Antes só havia a premissa de spread de balcão. (4) Rebate estimado por tipo
  (`custos.rebateSobreTaxaAdm`), nulo de fábrica: é número da casa, e sem ele só entra o rebate
  informado. (5) As decisões de manter, comprar ou vender, que estão em código, passaram a ser
  descritas no texto das regras que o Carlos lê. Para refazer o teste, rode as mesmas oito perguntas.
- Testes: `tests/bw-regras.test.mjs` e os de tabela de tipos, LF, spread e rebate em
  `tests/bw-proposta.test.mjs`.

## BW v3: pacote BW-motores-v3 (Felipe Corleta, 12/11/2026; em andamento no branch `bw-v3`)

Documentos em `docs/bw-v3/` (fora do deploy pelo `.vercelignore`). Decisões D1 a D16 em
`docs/bw-v3/DECISOES.md`; a regra do Felipe é chamar antes de adaptar o que não fecha com o código.

- **SAA como dado:** `api/_saa.js` é o `saa.json` do pacote, cópia exata (o teste confere). Fica em
  `api/` com `_` de propósito: arquivo em `app/` é estático público, e as bandas eram privadas numa área
  fechada. Três versões: `2026` (cartas até outubro e a primeira impressão de novembro), `2026-11-04`
  (Revisão 1, novembro republicado: Conservador sem RV e sem Alternativos) e `2026-12` (Revisão 2,
  vigente: 11 classes). O motor é o do pacote (`app/js/motor.js`, só código, recebe a SAA como argumento);
  `api/_bw-motor.js` é a casca e **exige a versão** (`versaoDa` lança erro sem ela): o padrão antigo, a
  vigente, virou outra régua quando a vigente passou a ter 11 classes.
- **Classes:** `app/js/bw-classes.js` tem a ordem canônica das 11 (Fundos Imobiliários entre RV Agressiva
  e RV Exterior), sem banda nenhuma, para a tela e o servidor. Cada carta mostra só as da versão dela.
- **Versão da edição:** escolhida pelo mês no `criar` e no `importar` (`politicaDoMes`): até outubro a
  2026, novembro a 2026-11-04, dezembro em diante a vigente (ou a política editada em `#/bw-regras`, com
  as 11 classes). Gravada em `alocacao.politica`; `politicaDaEdicao` (em `_bw-motor.js`) é quem lê, e a
  proposta usa a versão da carta em que se apoia (`cartaVigente` devolve `politica` e `classes`).
- **Primeira edição com FII (D11):** a linha de Fundos Imobiliários nasce `nova` (a carta anterior não a
  tem), sem score e sem anterior; `grade.confirmada` só vira true com toque humano na linha
  (`confirmadoPor`, PUT decisoes mexendo no score ou com `confirmar: true`). A proposta do modelo
  reescrevendo o score apaga a confirmação. O "Gerar carta" para antes da redação quando os scores não
  estão confirmados (`fiiPendente` na resposta). Variação de FII em dezembro: "nova", não zero.
- **Grades condicionadas (Etapa 2):** `c.grades` com nome, evento, data, scores que mudam e confirmação
  por grade; o motor calcula os pesos de cada grade confirmada (`pesosDaGrade`); ids `grade.<nome>.*`
  nas decisões. O status (materializada ou descartada, com fonte) só muda pela ação `grade-status`,
  depois da data, e vale com a carta publicada: refaz o Context Pack, o texto não muda.
- **Score de Multimercados e Previdência:** a tela e o servidor seguem limitando a 10 (`scoreMaximo`);
  o pacote fala em 0 a 100. Pendência levada ao Felipe; a resposta muda uma linha.
- **FII na proposta:** a posição guarda a sub-classe (`subclasseFii`) e a análise lê a classe na régua da
  carta usada (`classeNaVersao`): na de 11, Fundos Imobiliários; na de 10 (D5), Tijolo em RV
  Conservadora, papel, híbrido e FoF em RV Agressiva, Fiagro em Alternativos. Sem sub-classe, a de 10
  deixa onde estava (Alternativos): a regra não diz, pendência levada ao Felipe. O dossiê selado não
  muda; a tela mostra "na carta: <classe>" quando difere. FII de papel em RV Agressiva tem cartão, então
  não entra no T-PROD-09.

## Assistente do Prisma, o Carlos (o robozinho, desde 05/11/2026)

Um painel só para o app inteiro (`app/js/assistente.js`, montado no login pelo `main.js`; boneco em
pixel art em `app/js/bw-boneco.js`, estilo `bwi-` em `app/css/bw.css`). Cada pergunta leva a tela
atual (rota, carteira, papel ou proposta aberta) para `POST /api/assistente` (Function própria,
`maxDuration` 120, porque carrega as bases de ações e pode fazer várias rodadas).

- **O modelo busca o dado por ferramentas** (`api/_assistente.js`): `listar_carteiras`, `carteira`
  (retorno do mês, do ano e desde o início contra o benchmark, risco, maiores posições, quem mais
  contribuiu e tirou no último mês FECHADO), `ativo`, `buscar_ativo`, `explicar_indicador`
  (catálogo da tela e tópicos do Aprender), `macro_e_carta`, `trade_ideas` e, só em proposta ou
  carta da BW, `tela_bw`. O laço é `conversarComFerramentas` no `_claude.js`, sem SDK; na última
  rodada só a ferramenta `responder` é permitida, para nunca sair sem resposta.
- **Acesso é o do login de quem pergunta.** Carteira vem do `lerBase` (que já filtra), área fechada
  devolve `semAcesso` à ferramenta e o modelo diz isso em vez de responder.
- **Os números saem do mesmo motor da tela** (engine, metrics, `responderAtivo`), com a mesma
  janela de giro nas três carteiras da casa e a cotação do dia da B3 (`cotacoesDaB3`), também no
  benchmark. Sem a cotação ao vivo o assistente dizia 12,99% onde a tela mostrava 12,40%: a base
  repete o fechamento anterior no dia corrente. Sem cotação do dia, a resposta diz a data do último
  pregão.
- Sonnet em esforço baixo, até 6 rodadas (`PRISMA_ASSISTENTE_RODADAS`). Testes com a API simulada em
  `tests/assistente.test.mjs`; o teste passa `cotar` vazio para não ir à B3.

## Limitador de IA (`api/_ia-limite.js`, desde 16/11/2026, pedido do dono)

Toda chamada à Anthropic (`chamarClaude`, `pesquisarNaWeb`, `conversarComFerramentas` no `_claude.js`)
passa por `comLimite`: confere o teto antes e grava o custo medido pela API depois, numa linha por
chamada (`ia:uso:<AAAA-MM-DD>:<hora>-<sorteio>` no sx_base; contador único perderia incremento nas
chamadas em paralelo da Carta). Limites padrão (`LIMITES_PADRAO`): **US$ 60 por mês para tudo** e,
no Carlos, **US$ 1 e 40 perguntas por pessoa por dia** (dia e mês de Brasília). Mudar sem deploy:
gravar a linha `ia:limites` no sx_base com as mesmas chaves (`tetoMesUsd`, `carlosTetoDiaUsd`,
`carlosPerguntasDia`; lida a cada minuto) ou as variáveis `PRISMA_IA_TETO_MES_USD`,
`PRISMA_CARLOS_TETO_DIA_USD`, `PRISMA_CARLOS_PERGUNTAS_DIA`. Passou do teto: 429 com o recado, que o
Carlos e as telas mostram; os textos do site caem no automático. Cada chamada leva `rotulo: { origem,
usuario }` ('carlos' com o e-mail, 'bw-carta', 'bw-proposta', 'bw-assistente', 'site-textos',
'valor-leitura'): chamada nova precisa do rótulo, senão conta como 'outro'. `resumoDoUso()` dá o mês por
origem. Supabase fora: a chamada SEGUE, com aviso no log. Com `fetchFn` simulado ou dentro do
`node --test` não confere nem grava. A conta só começa em 16/11/2026 (o gasto anterior do mês não
está nela); chamada que falha no meio não tem custo medido. Os tetos próprios continuam valendo por
cima: US$ 5 por edição da Carta, US$ 1 por proposta, US$ 5 por semana na leitura dos relatórios.

## Manter as bases de preço em dia

São **duas** bases de preço, com donos diferentes, e as duas envelhecem em
silêncio:

| base | quem usa | comando |
| --- | --- | --- |
| `cache/cotahist.json` | rentabilidade, resumo, relatório | `npm run cotahist` |
| `cache/simulador-precos.json` | tela `ativo` e simulador | `npm run cotahist:simulador` |

**O zip do ano corrente é renovado pela data de publicação da B3, e zip quebrado nunca vale**
(`baixarAno` em `scripts/cotahist.mjs`, 29/09/2026). Três falhas no mesmo dia: a regra de "no
máximo duas vezes por dia" manteve um zip das 19h41 e a rodada das 21h30 não viu o pregão; a B3
publicou às 20h33 um zip SEM o diretório central (76 MB contra 80 do dia anterior) e ele substituiu
o bom; e depois, com a data local mais nova que a da B3, o quebrado continuava sendo reusado. Agora
a comparação é com o `Last-Modified` da B3, o download que não tem o fim do zip é recusado (o
anterior fica), e zip local quebrado é tratado como inexistente. O `cotahist` lê também as carteiras
da linha `default` do Supabase: carteira criada pela tela (a C1) só existe lá. E os papéis da
composição mais recente de `dados/gtf-composicoes.json`: a composição do mês seguinte é registrada
na véspera do giro, e sem isso a rodada da noite derrubava a série de quem ia entrar.

**Os dois coletores compartilham o mesmo zip da B3 e NÃO podem rodar ao mesmo
tempo.** Ambos baixam `cache/COTAHIST_A<ano>.ZIP`; rodando em paralelo, um lê o
arquivo enquanto o outro o substitui, e o sintoma não parece disputa: o primeiro
morre com `invalid literal/length/distance code`, que tem cara de download
corrompido, e o segundo com `ENOENT` no rename do `.parcial`. O zip em disco
fica íntegro (`unzip -t` passa), o que despista ainda mais. Rode em sequência.

**Depois de coletar, republique**, senão produção continua com o número velho:
`npm run publicar:cache` para as carteiras e `npm run publicar:ativo` para o
estudo. Foi exatamente isso que deixou a tela `ativo` mostrando preço de 27 de
agosto no dia 9 de setembro.

**A tela avisa quando a base passa de três pregões de atraso.** O potencial, os
múltiplos e o P/L projetado saem todos do último fechamento, e antes o único
sinal era a data em letra miúda ao lado do preço, que tem cara de carimbo normal.
Passando da tolerância, `avisoDePreco` põe um filete dizendo há quantos pregões
a base parou e qual comando resolve.

### Tarefa automática (desde 28/09/2026)

`scripts/cotacoes-diarias.sh`, agendado por
`~/Library/LaunchAgents/com.gtf.prisma-cotacoes.plist` às 21h30 e 23h30 de
segunda a sexta (a B3 publica o COTAHIST por volta das 20h50). Roda os dois
coletores e o CDI em sequência e, havendo pregão novo em relação a
`cache/.cotacoes-publicadas`, atualiza a plataforma de ações (CVM, proventos, um coletor da B3
por noite entre eventos, ações e setores, o mais velho e só com mais de 6 dias, e o universo),
republica os pacotes e faz o deploy. Coletor da plataforma que falha não derruba a publicação:
o universo é refeito com a base anterior e o aviso fica no log. Os fundos da CVM
(`npm run fundos:simulador`) rodam aqui desde 10/11/2026, como passo que não derruba nada.

**O deploy sai de uma cópia limpa do `main`, nunca da pasta de trabalho (desde 10/11/2026).**
`~/gtf-prisma-deploy` é um `git worktree` destacado no commit do `main` (o script cria se não
existir). A cada rodada ele leva `reset --hard main` e `clean -fdx` (só `.vercel/` fica), recebe
da pasta de trabalho SÓ os arquivos gerados (lista `GERADOS` no script: `api/_dados-carteira.cjs`,
`api/_dados-simulador.cjs`, os cinco `api/_ativo-*.js` de dados, `api/_research-dados.js` e a
pasta `api/_relatorios/`) e o `.vercel/project.json`, e sobe com
`vercel --prod --cwd ~/gtf-prisma-deploy --scope the-link-37ad8d02 --yes`. Antes o deploy subia
`~/gtf-prisma` inteiro, com o que houvesse pela metade, e a única defesa era não publicar com
código alterado na última hora (essa trava saiu). Consequências:
- **Código só chega a produção depois de commitado no `main`** (local; não precisa de push).
- **Pacote novo gerado por script tem de entrar em `GERADOS`**, senão produção fica com a versão do
  último commit, ou sem o arquivo se ele for ignorado pelo git (`_research-dados.js` e
  `_relatorios/` são). A cópia confere que nada fora da lista difere do commit.
- Os pacotes são gerados pelos scripts da pasta de trabalho, inclusive os não commitados: mudança
  de FORMATO de pacote precisa ir para o `main` junto com o leitor.
- Não publica se o `main` tiver na raiz um `dev-*` que o `.vercelignore` não cubra.
- Deploy com três tentativas e espera de 60 s e 180 s (de 05 a 06/11/2026 morreu várias vezes com
  `Error: fetch failed`), cada uma precedida do `vercel whoami` que renova o token.
- Não mexa à mão em `~/gtf-prisma-deploy`: tudo nele é apagado na rodada seguinte.

**As carteiras sobem logo depois da coleta (desde 08/12/2026).** Passada a trava do pregão novo, a rodada roda o
`publicar:cache` e uma publicação filha (`RODADA_FILHA=1 SO_DEPLOY=1`, a mesma cópia limpa do `main` com os pacotes da
pasta de trabalho), que não toma a trava, não grava batimento e não marca o pregão. O deploy do fim continua com tudo.
Motivo: a rodada de 07/12 dormiu com o Mac no meio dos passos do site e só publicou às 10h59 do dia seguinte; as
carteiras ficaram com o preço de 03/12, sem 04 e 07/12 no gráfico. Cuidado: a filha sobe o `main` do momento com os
pacotes da véspera, então mudança de FORMATO de pacote commitada de dia vai ao ar antes do pacote novo.
`SEM_ANTECIPADA=1` desliga a filha.

Modos: `DRY_RUN=1` faz tudo menos o `vercel` e a marca em `cache/.cotacoes-publicadas`;
`SO_DEPLOY=1` pula coleta e pacotes e sobe o que já está gerado (republicar depois de um commit);
`DRY_RUN=1 SO_DEPLOY=1 bash scripts/cotacoes-diarias.sh` monta a cópia e para antes de subir.
**`SO_DEPLOY` grava a marca do pregão publicado com a data de `cache/cotahist.json`** (`ultima`). Se a rodada
da noite caiu e alguém rodou o `npm run cotahist` à mão, a base já está no pregão novo: um `SO_DEPLOY` nessa hora
marcaria o dia como publicado com os pacotes da véspera, e a rodada das 23h30 sairia com "sem pregão novo". Nesse
caso rode a rodada inteira (`bash scripts/cotacoes-diarias.sh`; o lock impede encavalar). Foi o que se fez em
17/11/2026, quando a das 21h30 caiu no download do COTAHIST.

**Rodadas do pregão do site público (desde 13/11/2026).** `scripts/site-agendado.sh`, agendado por
`~/Library/LaunchAgents/com.gtf.prisma-site.plist` de segunda a sexta (8h30 e 8h50 é a manhã, ver "Quem redige" nos textos do site), de 30 em 30 minutos das 10h20 às
17h50 e às 18h20 (desde 16/11/2026, pedido do dono: antes eram só 10h20 e 18h20, e o site passava o
dia com o preço de cinco minutos depois da abertura; cada rodada leva uns 4 min e o lock impede que
encavalem), chama este
script com `SO_SITE=abertura|fechamento` (o modo sai do relógio: a partir das 18h20 é fechamento,
porque o launchd roda ao acordar a tarefa perdida com o Mac dormindo). Só refaz `research/dados.js`
com `site-dados.mjs --ao-vivo` e sobe **por cima da cópia que está no ar**: sem coleta, sem agenda,
sem pacote, sem `reset` para o main. Commit e pacote regerado de dia continuam esperando a noite.
- A prova de que a cópia é a do ar é `cache/.deploy-no-ar` (fora do git): hash do commit e dos
  `GERADOS` da cópia, gravado depois de todo deploy bem-sucedido. Não bateu (um `DRY_RUN` ou
  `SO_DEPLOY` que montou a cópia sem subir, deploy que falhou), a rodada não publica e o site
  espera a noite. Batimento próprio, `saude:site`; log em `~/Library/Logs/prisma-site.log`.
- Não grava `cache/.cotacoes-publicadas`: os pacotes no ar continuam os da última noite, e gravar
  faria a noite seguinte achar que já publicou o pregão.
- Sem cotação do dia (fim de semana, antes das 10h, feriado, base local sem o pregão anterior), o
  `site-dados.mjs` sai com código 3 sem gravar nada e a rodada termina sem deploy. Dia sem pregão tem o
  PANORAMA no lugar (`SO_SITE=panorama`, ver "Panorama" nos textos do site, desde 20/11/2026).
- Ensaio: `DRY_RUN=1 bash scripts/site-agendado.sh` gera o pacote, confere a marca e para antes de
  subir, sem tocar na cópia. Desligar: `launchctl bootout gui/$(id -u)/com.gtf.prisma-site`.
- **Comunicados à CVM no site** (card de Notícias, home e página da ação, desde 17/11/2026): a base
  aberta do IPE da CVM é SEMANAL (remontada aos domingos às 7h, com a entrega até a sexta), conferida
  pelo `Last-Modified` a cada 6 horas (`cache/cvm_ipe_<ano>.zip`); os dias depois dela vêm do plantão de
  notícias da B3 (`ListarTitulosNoticias`, agência 18, até 30 dias por consulta), a cada rodada. O título
  da B3 traz o prefixo do ticker e a categoria, não o assunto; o link do documento na CVM sai da página
  do item, uma vez (`cache/b3-plantao.json`). Aviso "(C)" cancela a publicação anterior do mesmo título;
  o reenvio do mesmo documento entra uma vez. Antes, o card ficou "até 06/11" em 17/11.

**Batimento no Supabase** (desde 10/11/2026): no fim de toda rodada, inclusive sem pregão novo,
bloqueada ou com erro, `scripts/saude.mjs` grava a linha `saude:cotacoes` do `sx_base` com
`{job, ok, inicio, fim, msg}` (o resumo e os avisos da noite). A rodada das 7h grava
`saude:sellside`. Batimento que falha só avisa: nunca derruba a tarefa. É o que a tela de saúde
lê. As duas tarefas rodam sob `caffeinate -i`, para o Mac não voltar a dormir no meio.
**O script tem PATH fixo**: quando o node mudou de lugar em outubro de 2026 as
duas tarefas agendadas morreram com `node: command not found` por três dias sem
aviso. Depois de trocar de máquina ou de node, olhe o log. Log em `~/Library/Logs/prisma-cotacoes.log`. Só roda com o Mac
ligado; se estava dormindo, roda ao acordar. Desligar:
`launchctl bootout gui/$(id -u)/com.gtf.prisma-cotacoes`.

## Histórico longo de preço, desde 1995 (`npm run historico:precos`, desde 14/11/2026)

Etapa 1 do histórico longo (pedido do dono: "os dados mais antigos, assertivos e diretos
possíveis"). `scripts/historico-precos.mjs` lê o COTAHIST anual de 1995 até hoje (os zips de 1995 a
2019 ficam em `cache/`, 705 MB com os recentes; o ano corrente é do coletor da noite) e grava
`cache/historico-precos.json` (por papel da base: `b` preço por ação como negociado, `c` ajustado
por desdobramento, grupamento e bonificação, no calendário de 7.895 pregões) e
`cache/historico-precos-relatorio.json`. Roda em ~20 s com ~1,4 GB de memória, toda noite no
`cotacoes-diarias.sh` (depois do universo; falhou, fica a pasta da noite anterior, log em
`~/Library/Logs/prisma-historico.log`). Antes de 1995 o preço está em moeda velha; balanço
estruturado na CVM só existe desde 2010 (DFP) e 2011 (ITR), e é a etapa 2.

**Nas telas (desde 14/11/2026).** O script também grava `historico/precos/` (gitignored, ~10 MB,
665 arquivos, no deploy pela lista `GERADOS_PASTAS`): `datas.json` (o calendário), um
`<TICKER>.json` por papel da base (`{t, i, c, h}`: índice do primeiro pregão no calendário, preço
ajustado com 6 algarismos e, se houver, de que papel vem o trecho herdado, `{t, de, ate}`),
`IBOV.json` (o índice da B3 por ano, `indexStatisticsProxy`; anos fechados guardados em
`cache/historico-ibov.json`) e `CDI.json` (SGS 12, índice 100 em 1995). Grava numa pasta ao lado e
troca no fim. As telas só baixam esses arquivos quando alguém escolhe uma janela longa:
- Site: 5A, 10A e Máx no gráfico da página da ação e no comparador (`research/app.js`,
  `emendar`). Até 3A o gráfico usa o pacote do dia; nas longas, do primeiro pregão de `P.datas` em
  diante continua a série curta (com o preço do dia) e antes vem o arquivo, multiplicado pela razão
  entre os dois no primeiro pregão em comum. O Ibovespa das longas é o índice até o último pregão do
  arquivo (emendar o BOVA11 três anos antes punha o "desde 1995" 1,5 ponto acima do índice). A
  janela começa no último pregão até N meses antes, a régua do servidor: o 5A do gráfico dá o mesmo
  número do "5 anos" do topo.
- Prisma interno: 10A e Máx no cartão de preço da Visão geral (`aba-visao.js`, `serieLonga`), com
  emenda no começo da janela de 5A, não no da base (2020): antes disso vale o arquivo longo, que
  tinha as bonificações e os desdobramentos de BDR que faltaram na base até 14/11/2026 (com emenda
  em 2020, a NVDC34 caía 92% num dia; hoje as duas ajustam igual, e a emenda pode ficar onde está).
  "Com proventos" fica desligado nas longas.
- Sem o arquivo (404, deploy sem a pasta), a janela longa desenha os três anos e diz "desde".

**A base de 2020+ e o histórico ajustam igual desde 14/11/2026.** `divergenciasComABase`, no
relatório, lista os papéis em que a base do app (`simulador-eventos.json`) e o histórico ajustam
diferente: eram 41 e são zero. O que a lista da B3 não traz entra na base pela tabela conferida
`scripts/_eventos-conferidos.mjs` (ver "Evento societário vem da B3, não de palpite", no
simulador), e a mesma tabela diz onde o salto é mercado e o histórico não infere evento
(`NAO_SAO_EVENTOS`: o rali da Gafisa em jan/2023, o pedido de proteção da Oi em 02/02/2023, o
colapso da Ambipar em out/2025, o dividendo de R$ 57,92 da CEB, oscilação de centavo) e onde o
formulário de referência não vale (`FRE_DESCARTADOS`: AURA33, BDR). Divergência nova é pauta:
evento que falta na base, inferência falsa aqui ou a B3 mudando a lista. A conferência achou
também data ex errada na escolha do melhor pregão em 180 dias do formulário, quase sempre com
dividendo no mesmo dia (Cemig, Romi, SLC, Raia, Odontoprev; Localiza em 28/05/2020, cinco meses
depois do ex de 23/12/2019): com o evento na base, o formulário é pulado ("já na lista") e vale a
data conferida.

Armadilhas, todas tratadas no script e explicadas nele:
- **Fator de cotação** (FATCOT): em 1995, 50 mil das 57 mil cotações eram por lote de mil ações, e
  a troca para cotação por ação se concentra em 2003 a 2008. Preço por ação = PREULT / FATCOT. Os
  coletores de 2020 em diante ignoram o fator, e lá ele é sempre 1 (conferido).
- **Código mudou de formato**: "PET 4" e "VAL 3" até 1998. A série segue o ISIN; linha com código
  antigo da B3 no lugar do ISIN ("PETRACPN") herda o ISIN que o mesmo código usou no ano.
- **Sucessões**: a tabela da noite saiu para `scripts/_sucessoes.mjs` (os dois scripts usam a
  mesma) e ganhou `SUCESSOES_LONGAS`, de antes de 2020, com data de corte e relação de troca
  (ABEV3 herda a AMBV4 a 0,2; WEGE3 a WEGE4 até a conversão de 2007), cada uma conferida pela
  razão de preço na emenda. O relatório lista os candidatos que ainda faltam (`semPassado`).
- **A lista de eventos da B3 é incompleta e tem erro**: operação em duas linhas na mesma data
  (desdobramento 20:1 + grupamento 10:1), evento que o preço não mostra (ITUB4 "100:1" em 2011, que
  criava salto falso de 100 vezes) e, sobretudo, evento que falta: antes de 2020 quase nada (o
  Bradesco bonificou em 2010, 2013, 2015 a 2021 e a lista não traz nenhuma), o 4:1 da Petrobras em
  2005, os 8:1 da Magazine Luiza, os grupamentos junto da cotação por ação. `reconciliar()`, nesta
  ordem: confere cada data da lista contra o preço (corrige a data ou descarta); acrescenta o
  **Formulário de Referência** da CVM (`cache/cvm_fre_<ano>.zip`, desde 2010, cobre desde ~2007:
  ações antes e depois por classe, o fator exato), com a data ex achada no preço até 180 dias
  depois da aprovação e sem repetir o que a lista já tem (unit fica de fora: o fator é por ação);
  e infere o resto pelo preço: fator de 4 vezes ou mais direto; fator pequeno (2:1, 3:1,
  bonificação de 50%) só com comunicado da empresa à CVM (base IPE, `cache/cvm_ipe_<ano>.zip`,
  desde 2003) e mercado calmo no dia, porque tombo de verdade se parece com bonificação (ENEV3 na
  recuperação judicial, HAPV3 em 2023, AXIA3 +49% na privatização). Bonificação pequena de antes
  de 2007 (fora do formulário) não dá para separar de um dia de mercado e fica sem ajuste.
- **Fator oficial não se corrige pelo preço** de 2020 em diante, nem antes quando o formulário de
  referência traz o mesmo fator: o preço que mexe além dele no dia é o mercado (IRB 30:1 em
  24/01/2023 caiu 21% na estreia agrupada; Panvel 30:1 em 20/03/2020; Americanas 100:1 a R$ 0,05,
  onde um centavo é 20%). A correção pelo preço ficou para a lista velha sem formulário (VALE3
  1996: lista 10:1, preço 125:1). Linhas que se anulam têm limiar de 0,05%, não 1% (a bonificação de
  1% da Klabin em 2025 saía como neutra). De 2024 em diante o formulário da CVM não traz mais a
  tabela de desdobramento.
- **26/10/2026 não é erro**: o COTAHIST da B3 mostra o BOVA11 caindo 14,5% e as domésticas de 34%
  a 60% no pregão depois do segundo turno. Nada a corrigir.

Conferência de 14/11/2026: na sobreposição com a base do simulador (2020 em diante) os 876.996
preços são iguais; entre as 80 ações mais líquidas sobram 13 saltos acima de 50% entre pregões
seguidos, todos explicados (crises de 1998, 2014, 2020 e 2023, a distribuição de ações da Vale pela
Bradespar em 2021, e quatro de antes de 2003 sem base para conferir). Preço ajustado, sem
provento: PETR4 34,5 vezes desde 1995, VALE3 22,2, ITUB4 110 (com a ITAU4), BBDC4 12,1 (era 3,9
antes do formulário de referência). O Ibovespa foi de ~4.300 para ~172 mil pontos no período.

**O gráfico começa no primeiro pregão com preço da janela** (15/11/2026): papel que estreou depois
do começo dela (VBBR3 no 10A) não deixa os anos de antes em branco à esquerda, e no comparador vale
o primeiro pregão com preço de todas. Parte dos papéis "novos" é sucessão que falta na tabela
(VBBR3 era BRDT3, DXCO3 era DTEX3, SYNE3 era SSBR3, IGTI11 era IGTA3): `semPassado`, no relatório.

## Histórico longo de balanços, desde 2010 (`npm run historico:balancos`, desde 15/11/2026)

Etapa 2 do histórico longo: resultados e balanço desde 2010 (DFP) e 2011 (ITR), que é o começo dos
dados abertos estruturados da CVM. Duas peças:
- **Bruto**: `node scripts/fundamentos.mjs 2010 <ano> --saida=cache/historico-balancos.json` (o exercício de 2009, que só
  existe como comparativo da DFP de 2010, fica de fora e vai à parte com `--so-anterior`, só para o P/L do Ibovespa), o
  MESMO coletor do app com as mesmas regras (conta por descrição, plano de banco e seguradora,
  escala conferida, consolidado ou individual, comparativo reapresentado). `--saida` existe para isso:
  o `cache/fundamentos.json` do app fica com os anos dele (DFP 2020+, ITR 2023+) e não muda. São
  ~47 MB, 648 empresas e 28 mil períodos, com os zips da CVM de 2010 a 2019 em `cache/` (~430 MB).
- **Por empresa**: `scripts/historico-balancos.mjs` passa cada empresa da ficha pelo mesmo
  `consultarFundamentos` (com `{ base }`, que troca o arquivo lido) e pelo mesmo
  `historicoDeIndicadores`, e grava `historico/balancos/<PREFIXO>.json` (`{ geradoEm, prefixo,
  periodo, emenda, financeira, anual, trimestral }`, os campos de `ficha.historico`) e `indice.json`.
  **Emenda**: do primeiro período da ficha em diante vale a própria ficha (`cache/fichas.json`); o
  longo só completa o passado. Na sobreposição os dois concordam em 99,85% dos números; o que difere
  é o lucro do controlador preenchido pela DRE individual em 40 empresas de 2020 em diante
  (`controladorPelaIndividual` exige que o histórico INTEIRO prove a igualdade, e com dezesseis anos
  uma prova velha falha). Antes de 2020 só um balanço consolidado ficou sem o lucro do controlador.
  O `geradoEm` só muda quando os números da empresa mudam: o deploy não sobe 226 arquivos à toa.

Rotina: toda noite, depois do universo (~1 s); o bruto só é relido com mais de 6 dias (exercício
fechado não muda e o recente vem da ficha), e CVM fora do ar mantém o bruto anterior. Log em
`~/Library/Logs/prisma-historico.log`. As pastas de troca dos dois scripts ficam em
`cache/.historico-*`, fora de `historico/`, para carga que cai no meio não ir no deploy.

Telas: a aba Resultados do Prisma baixa o arquivo ao abrir; a janela padrão continua a que a aba
previa (10 exercícios, que agora existem, e 12 trimestres) e "Desde 2010"/"Desde 1T11" mostra
tudo. Trimestre que não tem três meses (26 de 11 mil: quem só publicou o semestre) sai marcado com
os meses. O site lê os mesmos arquivos (seção de balanços da sessão do site público).

Conferência de 15/11/2026: Petrobras 2010 com receita de R$ 213,3 bi e lucro do controlador de
R$ 35,19 bi, 2015 com prejuízo de R$ 34,8 bi; Vale 2010 R$ 30,07 bi e 2015 −R$ 44,2 bi; WEG 2010
R$ 4,39 bi de receita e R$ 0,52 bi de lucro; Renner 2010 R$ 0,31 bi. Itaú 2010 sai R$ 11,7 bi
porque é o consolidado IFRS (o BRGAAP divulgado foi R$ 13,3 bi), a mesma régua do app para banco.
Saltos de escala entre exercícios: 106, e os 8 em empresa com liquidez são fatos (PRIO começando a
produzir em 2014, a Ambev S.A. casca em 2012, aumento de capital da Ecorodovias em 2021); os outros
98 são de empresas sem liquidez e não foram conferidos um a um. Há trimestres faltando no meio (o 4T
de bancos médios até 2021): a tela compara por data, nunca por posição.

**Múltiplos mês a mês desde 2011 (etapa 3, 15/11/2026).** Cada arquivo traz `multiplos` (null sem
preço ou sem valor de mercado; 215 das 226): `d` (último pregão do mês, desde o primeiro com
demonstração publicável, em geral mar/2011), `pl`, `pvp`, `evEbitda`, `basePl`, `distorcaoPl` e
`estatisticas` (média harmônica, banda e percentil da série inteira, pela mesma `estatisticas`).
A conta é o `multiplosNoTempo` do app sobre o balanço longo e o preço longo do papel principal,
com `comDistorcao` (opção que só o histórico pede): em cada mês, o trimestre que sequestra o lucro de
12 meses do P/L (`[fim, fatia]`, a regra de `trimestreDominante`, acima de 60% ou abaixo de −20%). A
ALLD3 vai de 8,8x em out/25 a 2,2x em nov/25 com o 3T25 a 74% do lucro, e o gráfico avisa. Sem DY:
os proventos da base começam em 2020.
- **Quantidade de ações no tempo (decisão do dono, 15/11/2026).** Valor de mercado do passado = o de
  hoje × razão do preço ajustado × ações na data / ações de hoje, nas três contas: `multiplosNoTempo`
  (cartão de 5 anos, Valuation, este histórico) e `historicoDeFimDeExercicio` (Sistema de valor), pela
  mesma `razaoDeAcoes` (`api/_indicadores.js`: o degrau vale para o mês inteiro em que cai, porque a
  composição de 31/12 é a do último pregão do ano, 30/12). Até então valia a quantidade de hoje no
  passado inteiro, e das 186 líquidas 80 mudaram mais de 10% só desde 2020. A série sai de
  `scripts/_acoes-no-tempo.mjs` (`acoesNoTempo`), a MESMA função no universo (preço de 2020 em
  diante) e aqui (preço desde 1995); `multiplos.acoes` é a série que entrou na conta. Fontes: composição
  do capital do ITR e da DFP de 2020 em diante (total menos tesouraria) e, antes, o capital
  integralizado do formulário de referência; a contagem de hoje é a da B3. Sem composição na CVM, fica
  a quantidade de hoje, e a premissa diz isso. Impacto medido na troca: o P/L médio de 5 anos mudou mais
  de 10% em 25 das 186 (Cosan de 20,5 para 9,7, Odontoprev/Bradesco Saúde de 61,6 para 13,7) e cinco
  vereditos do Sistema de valor mudaram (AUAU3, FLRY3 e EGIE3 deixaram de ser compra, ALOS3 saiu do
  cenário A, B3SA3 entrou em compra). Armadilhas da série, todas medidas:
  - **A CVM troca unidade por milhar no meio da série** (71 saltos de mil vezes entre trimestres nas
    líquidas). A escala é escolhida por continuidade, do ponto mais novo para o mais velho, ancorada
    na B3. Escolher cada ponto contra a contagem de hoje falha em quem diluiu mais de 30 vezes: a
    Azevedo & Travassos saía mil vezes acima de 2020 a 2023, e um filtro de faixa (0,05 a 20) jogava
    fora a Americanas de 2021 a 2024, com 0,045 das ações de hoje. Não ponha faixa estreita de volta.
  - **A B3 a mais de 10% do último ponto da CVM é capital que mudou depois do último ITR** e vira o
    último degrau (em 15/11/2026, a contagem da B3 era 11 vezes a do ITR de setembro na Paranapanema e 4
    vezes na Viveo); até 10% é definição (tesouraria). O passado sai certo de um jeito ou de outro, porque
    é preço vezes contagem da CVM: só o ponto de hoje depende da B3. Formulário aprovado depois da última
    composição também entra (Gafisa, 30/09/2026).
  - **Formulário com a data velha e a contagem nova**: a Odontoprev repete a aprovação de 2010 com as
    ações do desdobramento de 2012 (a série dava 2,4 em vez de 0,2 até 2019). A data ex vale quando a
    mudança é o fator de um evento do preço (a regra antiga) ou quando ela faz a contagem bater com o
    ponto seguinte; sem trava, o aumento de capital de 2,1 vezes da Vulcabras em 2013 virava o
    grupamento de 4 para 1 de 2016.
  - **Bonificação na contagem antes da data ex** (Bradesco em todo 31 de março, 10% acima; Romi em
    2022, 2023 e 2024): pico de 3% ou mais que se desfaz no trimestre seguinte e bate com o fator de um
    evento sai. Patamar de dois ou três trimestres que se desfaz também sai, só na composição: a Automob
    digitou as ações de jun e set/2025 cem vezes acima, fora da escala de unidade e milhar. No formulário
    não, porque lá o vizinho é que pode estar errado (a Marfrig de 2012 tem a contagem de anos depois).
  - **Antes de 2020 o formulário conta o total, com tesouraria**, e a composição de 2020 em diante conta
    sem ela, então o histórico longo de antes de 2020 pode sair acima pela fatia em tesouraria. Medido
    contra as ações do LPA da DFP (17/11/2026), quase não aparece: mediana de +0,09% antes de 2020 e 0,00%
    depois (707 e 714 exercícios); só a cauda abre (p90 de +3,2% contra +1,7%), em quem guardava muita
    ação em tesouraria.
  - **Sucessão que troca de CNPJ** (`ANTECESSOR_COM_OUTRO_CNPJ`, escrita à mão como a `SUCESSOES`): a
    NATU3 de 2019 a 2025 era a Natura Cosméticos, subsidiária integral da holding (P/L histórico 32%
    abaixo, artificial), a AUAU3 antes da fusão era um veículo e não a Petz, a TIMS3 dava 17,8 vezes
    antes de incorporar a TIM Participações. Sucessão nova com outro CNPJ precisa de linha ali.
  - **Formulário com erro de preenchimento** (`FORMULARIO_CONFERIDO`, escrita à mão como a de cima, aplicada
    em `contagensDaCvm`): linha que sai (`null`) ou contagem certa na escala da data de aprovação, com
    `diluicao: true` quando o salto de mais de 10 vezes contra o ponto anterior aconteceu (a regra que
    descarta o formulário mais velho a mais de dez vezes do seguinte jogaria fora todo o passado). A Eneva
    (18/11/2026, pedido do dono) tinha em 2013 a quantidade igual ao valor do capital em reais e em 2015 a
    contagem já na escala do grupamento de 100 para 1 de 2016: a escala de milhar ganhava a continuidade e a
    série dava 8 a 30 vezes as ações de hoje de 2009 a 2015 (P/VP de 1.892 em jun/2013, 84% do Ibovespa no
    P/L do índice); corrigida, 0,9% a 1,8% até 2014, e o P/VP de jun/2013 é 1,9. Teste em
    `tests/acoes-no-tempo.test.mjs`. Data que o formulário não tem entra como linha nova (a Oi de 2014).
  - **Composição com erro** (`COMPOSICAO_CONFERIDA`, mesma forma, por data de referência do ITR/DFP): `null`
    tira o trimestre; `{ diluicao: true }` diz que o salto contra o trimestre anterior aconteceu, e o de antes
    fica na escala em que veio, sem a escolha de unidade ou milhar pela continuidade.
  - **Âncora da B3**: o trimestre mais novo com o total igual ao da B3 de hoje (0,2%, escala de hoje) diz que o
    capital não mudou desde ele, e trimestre posterior a mais de 3 vezes dela sai. Sem isso, um trimestre
    errado no fim da série decidia a escala de todos os de antes (a IMC, abaixo). A faixa aceita desceu para
    1e-5 das ações de hoje (a Sequoia tinha 0,0001 em 2021, e é verdade).
  - **Varredura de 19/11/2026 (pedido do dono, "as outras empresas com o mesmo problema")**, nas 215 do
    histórico: ações implícitas no LPA da DFP contra a média da série em cada ano, P/VP mês a mês fora de 0,08
    a 25 ou saltando 2,5 vezes num mês, formulário aprovado até 10 dias antes de um evento com a série na
    escala da aprovação, trimestre da composição a 3 vezes dos dois vizinhos, e escala de milhar onde o
    formulário confirma a unidade. Oito corrigidas, cada uma conferida no dado bruto: Technos 2011-13 (a linha
    de 2012 era só uma emissão de 268 mil ações: 4,5 contra 1,3 vez as de hoje), Usiminas 2010-16 e Trisul
    2018-19 (contagem já com o desdobramento de 2 para 1 e a aprovação na véspera da data ex: o dobro), Oi de
    maio de 2014 a fevereiro de 2015 (o aumento de capital de R$ 13,96 bilhões sem linha: um quinto), IMC
    desde 2015 (ITRs desde dez/2025 com 10 a 110 vezes as ações, o milhar descia a série: 2%, P/VP de 0,005),
    Sequoia até 2025 (diluição real de 521 vezes lida como milhar: mil vezes acima, P/VP de 53 mil), BTG no 3T21
    (ITR com o desdobramento antes da data ex e a contagem antiga como tesouraria: 4 vezes, P/VP de 17,6) e
    Infracommerce no 3T26 (um décimo). No histórico longo só essas oito mudaram; no Ibovespa, os meses de
    Usiminas e BTG (P/L de jun/2021 de 14,6 para 13,9; o de hoje igual). O LPA não decide sozinho: ele também vem errado (mil vezes
    num ano em ITUB, ENGI, EVEN; a metade das ações da MPX em 2013 e 2014 contra o formulário; GMAT, CBAV), e o
    que sobra de P/VP absurdo é balanço, não ação: o mês do IPO ou do aumento de capital usa o patrimônio de
    antes com as ações de depois (OBTC a 20.637 em out/2025, IFCM e Méliuz em 2021), e patrimônio perto de
    zero (Recrusul, Braskem, Marisa). A Irani tem fator de 30 no desdobramento de 2012 e o formulário dá 20
    nas duas classes, mas preço e contagem usam o mesmo fator e o valor de mercado sai certo.
  - Conferido contra as ações implícitas no LPA básico da DFP (lucro do controlador ÷ LPA, na base de
    ações da publicação, porque a IAS 33 refaz o LPA para desdobramento até ela): dentro de 20% em
    91,8% dos anos antes de 2020 e 93,9% depois, contra 86,2% e 92,5% da versão anterior da série.
- **O app passou a ler ITR desde o mesmo ano da DFP** (`fundamentos.mjs`, `ITR_DESDE = ANO_FIM - 6`,
  era −3). O `multiplosNoTempo` olha cinco anos e precisa dos doze meses de cada mês: com ITR só de
  três anos, 21 dos 60 meses do P/L de 5 anos saíam nulos (ALLD3, PETR4, ITUB4, WEGE3, VALE3). Com
  a janela nova os 5 anos da ficha batem com a série longa em 99,74% dos números; o
  `cache/fundamentos.json` vai de ~18 para ~25 MB.
- Telas: no Prisma, o cartão "Contra a própria história" da Valuation ganhou "5 anos | Desde 2011"
  (aparece quando o longo começa antes da ficha; o DY fica nos 5 anos; o preço justo pelo P/L médio
  continua com as estatísticas de 5 anos da ficha). No site, o desenho do `#g-multiplo` é da sessão
  do site público (linha que quebra onde não há múltiplo, aviso do trimestre e das ações). O
  carregador é um só (`baixarHistoricoLongo` no `comum.js`) para Resultados e Valuation.

## Ibovespa no tempo (`#/ibovespa` do site, `npm run ibov:historico`, desde 18/11/2026)

Pedido do dono: "um gráfico de ibov, podendo tirar as maiores, como petro, vale, e também gráfico de P/L do ibov, com
média ou mediana; ambos com o máximo de tempo possível". `scripts/ibov-historico.mjs` grava `historico/ibov/ibov.json`
(~790 KB, na GERADOS_PASTAS por estar em `historico/`), toda noite no `cotacoes-diarias.sh` depois do
`historico:balancos`. A página (`research/app.js`, bloco "IBOVESPA NO TEMPO", CSS `.ib-*`) funciona sem o arquivo
(aviso) e tem link no cartão do Ibovespa da home e na busca (PAGINAS). Ensaio: `IBOV_SAIDA=<arquivo>`; um mês do P/L
aberto por empresa: `IBOV_MES=AAAA-MM`; a cobertura de cada mês: `IBOV_COBERTURA=1`.

- **O Ibovespa é o oficial da B3**, um ponto por pregão desde 02/01/1995 (`historico/precos/IBOV.json`).
- **"Sem as maiores" é o resto do índice, desde 30/12/2003** (pedido do dono em 19/11/2026: "sem a valorização da
  petrobras, pq às vezes um papel puxa muito a bolsa enquanto os outros ficaram parados"; e "puxe dados mais antigos
  possíveis"): r_sem = (r_ibov − Σ peso × r) / (1 − Σ peso), com o peso no fechamento anterior e r de retorno total
  (o Ibovespa é índice de retorno total; proventos do `simulador-proventos.json` no pregão ex, na escala de hoje, JCP
  líquido). É o "S&P 493" daqui: o que as outras empresas fizeram. Em 2022 o Ibovespa subiu 4,7% e sem a Petrobras
  caiu 0,8%; em 2007, 43,6% contra 33,7%.
  - **Peso das CARTEIRAS PUBLICADAS pela B3** (até 18/11/2026 era a carteira de hoje levada ao passado, e a linha só
    começava em 2019). `scripts/ibov-carteiras.mjs` (roda à mão; `IBOV_CARTEIRAS_SEM_REDE=1` relê sem rede) lê as
    cópias do Internet Archive da página da carteira teórica (Bovespa até 2008, BM&FBovespa até mar/2021, quando a B3
    congelou a página; depois, cinco respostas da API da página nova com a carteira inteira, de 2023 a 2025) e grava
    `dados/ibov-carteiras.json` (66 carteiras em 44 de 69 quadrimestres; as cópias brutas em
    `cache/ibov-carteiras/`, fora do git) e `dados/ibov-papeis-antigos.json` (preço do COTAHIST de VALE5, ELET6,
    EMBR4 e outros papéis de empresa de hoje sem série no histórico longo: a VALE5 chegou a valer 0,80 da VALE3 e a
    ELET6 1,75 da ELET3). A rodada da noite nunca chama o Internet Archive. Antes de 2004 não sobrou cópia.
  - **Página de quadrimestre x página do dia**: a do quadrimestre (2004 a 2009 só há ela) dá a participação no
    começo da carteira, mas de 0 a 5 pregões depois (a de jan/2019 bate com 04/01, não com 28/12; a nota "(2)" dela
    traz data envelhecida, como 02/05/2007 numa carteira de 2008); a do dia dá a da abertura do pregão. Onde o
    quadrimestre tem a do dia, fica só ela.
  - **Rolagem** (`rolarPeso`): participação × retorno do papel / retorno do índice, de cada carteira até o pregão.
    Retorno TOTAL até 2013 (a B3 reinvestia o provento na própria ação: "quantidade teórica sujeita a alterações no
    caso de distribuição de proventos") e PREÇO de 2014 em diante (o provento vai para o redutor). Escolhido medindo
    pares de páginas do mesmo quadrimestre: Vale 2012 publicada 10,38, pelo total 10,23, pelo preço 9,91; Itaú 2016
    publicado 11,36, pelo preço 11,25, pelo total 11,56. Quadrimestre sem carteira (`planoDasCarteiras`): as vizinhas,
    a anterior para a frente e a seguinte para trás, com fração pela distância. Conferência a cada rodada
    (`sem.conferencia`, no log): no mesmo quadrimestre, mediana de 0,00 ponto e máximo de 0,19; quadrimestre que tem
    carteira previsto como se não tivesse, mediana de 0,14, p90 de 0,89 e até 5 pontos antes de 2014, quando a B3
    pesava pela liquidez (a Petrobras foi de ~23% para 16% na troca de jan/2008). Contra as notícias (`CONFERENCIA`):
    ago/2018 e jan/2019 a até 0,5 ponto; jan/2026, num quadrimestre sem carteira, Vale 12,55 contra 11,42.
  - De 30/12/2003 a 18/11/2026: Ibovespa +653%, sem Petrobras +514%, sem Petrobras e Vale +442%.
- **P/L do Ibovespa, mês a mês desde mar/2010** (era mar/2012; mar/2011 de 19 a 23/11/2026): soma do valor de mercado sobre soma do lucro contábil
  de 12 meses (prejuízo negativo) das empresas da carteira de hoje, as duas no free float de hoje (`plAgregado`;
  φ = peso oficial de hoje / valor de hoje). Valor e lucro de cada mês são os do P/L de cada ação: `multiplosNoTempo`
  com a opção `comBases` (devolve `vm` e `lucro`, inclusive negativo; desligada, nada muda). Hoje é o mesmo número do
  painel da BW (Σ peso × lucro/valor com os pesos oficiais): 9,78 com o fechamento de 18/11/2026, 9,95 no painel com
  o de 17/11. Antes de 2009 não há balanço estruturado na CVM.
  - **O exercício de 2009** (pedido do dono em 23/11/2026: "leve o P/L até abr/2010"): só existe como o comparativo
    (PENÚLTIMO) da DFP de 2010. `fundamentos.mjs 2010 <ano> --so-anterior --saida=cache/historico-balancos-anterior.json`
    lê esse comparativo com as regras de sempre (escala contra os documentos vizinhos, identidade do controlador sobre
    a lista inteira) e grava SÓ 2009 (~0,6 MB, 315 prefixos; gerado uma vez em ~75 s, e o `ibov-historico` o refaz se
    faltar). `comExercicioAnterior` o junta à base por prefixo e CNPJ. Fica FORA do histórico longo de propósito: com
    2009 dentro dele, `controladorPelaIndividual` e `unificarFonteDoDividendo`, que olham a lista inteira, podiam
    mudar números de 2010 em diante nas telas, e o "Desde 2010" está escrito no app, no site e no texto dos planos.
    Conferido: nenhum mês de mar/2011 em diante mudou.
  - **Até fev/2011 o índice inteiro está sobre o lucro de 2009**: a base não tem o ITR de 2010, e o exercício de 2009
    chega a 14 meses de idade num ano de lucro muito maior (Vale R$ 10,3 bi em 2009 e R$ 30,1 bi em 2010). O P/L
    desses 12 meses (14,5 a 17,8) cai para 11,8 em mar/2011, quando o lucro de 2010 entra. Eles ficam marcados no
    gráfico (faixa "Lucro de 2009") e FORA da média, da mediana e do percentil (`pl.lucroAnterior`, quantos meses do
    começo; `pl.estatisticasDesde`): com eles, a mediana ia de 13,8 para 14,4.
  - **Último exercício quando falta a base de 12 meses** (`lucroDoUltimoExercicio`, 19/11/2026, pedido do dono: "pq
    tem tanto buraco?"): a conta de cada ação só aceita base de até 6 meses, e Bradesco e Banco do Brasil (até 2023),
    Itaú (até 2013) e BTG (2017 a 2023) entregavam o trimestre só na demonstração individual, sem o 4T, que nasce do
    exercício consolidado menos os trimestres. Eles ficavam FORA do P/L de julho a fevereiro de todo ano, o que fazia
    o buraco de jul/2013 a fev/2014 e metade do de nov/2015 a fev/2017 (sem o lucro dos bancos, a soma dava
    negativa). Agora entram com o lucro do último exercício publicável (até 15 meses depois do fim dele), e todas as
    empresas de jul/2011 a fev/2012, quando o ITR de 2011 ainda não fechava quatro trimestres. `pl.exercicio` diz
    quanto da carteira entrou assim. Medido: trocar os 12 meses pelo último exercício em TODAS as empresas muda o P/L
    2,3% na mediana dos meses (p90 de 18,8%).
  - A conta por peso de preço com lucro/valor de cada empresa (a primeira versão) punha a Eletrobras de 2013 com
    −147% (o valor de mercado do passado sai da quantidade de ações no tempo, e onde ela erra o lucro/valor erra
    junto) e um papel de 1% mexia o P/L do mês em um terço; na soma, o erro de quantidade só mexe no peso.
  - **Trava**: empresa com mais de 5 vezes o peso de hoje no mês (e mais de 30%) sai, contra erro de quantidade de
    ações no tempo (a Eneva até 2015 saía com 84%, formulário da CVM corrigido em `_acoes-no-tempo.mjs`,
    `FORMULARIO_CONFERIDO`). Era de 3 vezes e 15% e tirava a Vale de jul/2011 sem erro nenhum (28% da carteira de
    hoje a preço de 2011); com 5 vezes e 30% não dispara em mês nenhum.
  - **Troca de CNPJ** (`ANTECESSOR_COM_OUTRO_CNPJ`: Ambev, TIM, Rumo, Natura, Petz): a empresa fica fora até seis
    meses depois da troca, porque antes dela o lucro do CNPJ de hoje é o da casca (a Ambev S.A. de 2012 lucrou quase
    nada e levava o P/L de abr/2013 de 12,8 para 20,5).
  - Mês sem número: só mar a out/2016, com o lucro somado negativo (as baixas da Petrobras, da Vale e da Eletrobras);
    de nov/2016 a fev/2017 o P/L passa de 70 vezes (119 a 133) e fica fora da escala. Na página os dois trechos são
    faixas com o porquê escrito (`faixas` com `rotulo` no `G.linha`), em vez de espaço em branco. `pl.motivo` diz o
    motivo de cada mês. Começa no primeiro mês em que nove dos doze seguintes passam de 70% de cobertura
    (`inicioDoPl`).
  - "Média ou mediana" virou uma linha de referência com troca: média HARMÔNICA (12,4) e mediana (13,8), pela mesma
    `estatisticas` do P/L de cada ação, e o percentil de hoje.
- Testes em `tests/ibov-historico.test.mjs`, com dados fictícios.

## Página da ação do site: indicadores ano a ano e perfil da empresa (15/11/2026)

Pedido do dono, com prints do Investidor10 (CURY3): "Lucro x cotação", payout, o histórico de
indicadores e um resumo de cada empresa. Seção `#s-indicadores` e bloco "Sobre a empresa" em
`research/app.js` (`colunasIndicadores`, `tabelaIndicadores`, `sobreHtml`, `acionistasHtml`).

- **Indicadores de cada exercício com o preço do último pregão do ano**, a partir de dois arquivos que a
  página já baixa (`historico/balancos/` e `historico/precos/`). Valor de mercado no fim do ano = o de
  hoje × razão do preço ajustado × razão de ações (`multiplos.acoes`, mesma regra da `razaoDeAcoes`).
  LPA e VPA na quantidade de ações de HOJE. A coluna Atual é o pacote do dia; as contas de balanço dela
  só saem quando o arquivo longo tem o balanço da mesma data dos 12 meses (pode estar um trimestre atrás).
- **Patrimônio dos controladores** (PL menos não controladores) em P/VP, VPA, dívida bruta/patrimônio e
  patrimônio/ativos; passivo = ativo menos o patrimônio inteiro. Conferido na CURY3 contra o Investidor10:
  P/L 2025 10,18, PSR 1,84, P/VP 7,19, EV/EBITDA 7,38, EV/EBIT 7,58, P/Capital de giro 6,76, VPA 4,49,
  dívida bruta/patrimônio 1,07, passivos/ativos 0,71, iguais. Diferem de propósito: payout (aqui o
  declarado sobre o lucro, lá o pago), ROIC (aqui pelo lado do ativo) e DY (proventos com data-com no ano).
  "P/Ativo circulante líquido" ficou de fora: a definição deles não fecha com o balanço (−4,06 contra −12,7).
- **Lucro e cotação em base 100**, não em dois eixos como no Investidor10: dois eixos com escalas próprias
  fazem qualquer par de linhas parecer correlacionado. Lucro POR AÇÃO, para emissão não parecer crescimento.
- **Perfil só com dado da CVM** (decisão do dono; nada escrito por modelo): `scripts/historico-empresas.mjs`
  (`npm run historico:empresas`, toda noite depois dos balanços) lê o FCA (fundação, atividade, controle,
  site) e o FRE (acionistas do primeiro nível, ações em circulação, número de acionistas, empregados) e
  grava `historico/empresas/<PREFIXO>.json` (gitignored, sobe pela `GERADOS_PASTAS`). A `Data_Referencia`
  do FRE é o fim do exercício do formulário (31/12/2026 em novembro), não a data da posição: vale a última
  `Data_Ultima_Alteracao`. BDR fica de fora das duas seções (o prefixo cruza com o daqui: JBSS32 x JBSS3).

## Marcas de evento no gráfico de cotação (`npm run historico:eventos`, desde 18/11/2026)

Pedido do dono: as marquinhas do TradingView, "com o quarto tipo e empilhando". Faixa própria embaixo do
gráfico da página da ação, botão "Eventos" ao lado de Ibovespa e CDI (ligado de saída), dica com os eventos
quando o ponteiro passa NA faixa (no gráfico a dica do preço não muda) e, ao clicar ou tocar, a lista no pé
do cartão com o documento na CVM.

- **Tipos, só dado oficial:** F fato relevante (base IPE da CVM, desde 2003); R resultado (primeira entrega
  do ITR e da DFP, desde 2010; o release da IPE com a mesma data de referência dá o link e a data, quando sai
  até 15 dias antes); C evento de capital (aumento de capital em aviso aos acionistas ou comunicado ao
  mercado da IPE, e desdobramento, grupamento e bonificação na data ex); D data com (base do simulador, valor
  na escala de ações de hoje). Imprensa fica de fora (dias de histórico e manchete com recomendação de outra
  casa), e comunicado ao mercado também (mediana de 19 por empresa por ano; PETR4, 99).
- **Arquivo:** `scripts/historico-eventos.mjs` grava `historico/eventos/<PREFIXO>.json` (gitignored, sobe
  pela `GERADOS_PASTAS`), toda noite depois dos perfis; pasta de troca em `cache/.historico-eventos-*`, e o
  `geradoEm` fica o de antes quando nada mudou. ~2 s, 7 MB, 227 empresas; BDR fica de fora (não entrega à
  CVM, e o prefixo cruza com o daqui). Lê só zips que já estão em `cache/`: não baixa nada.
- **Desdobramento, grupamento e bonificação saem do AJUSTE do histórico de preço** (`cache/historico-precos.json`:
  o preço ajustado sobre o negociado salta no dia ex). É o evento que o gráfico aplicou, desde 1995, com o
  fator certo, e marca o dia ex (a lista da B3 dá a MGLU3 em 13/10/2020; o ajuste, em 14/10). Razão que não é
  redonda (inteiro ou meio no desdobramento, meio ponto percentual na bonificação) fica fora, e salto a menos
  de 10 dias do fim de um trecho herdado também: é a relação de troca com o papel antigo (ABEV3 e AMBV4 em 2013).
- **Data em fim de semana vai para o primeiro pregão seguinte**: o pedido de recuperação da Casas Bahia saiu
  no domingo 16/08/2026 e marca 17/08; a dica e a lista mostram a data de entrega.
- **O site completa o arquivo da noite** com o pacote: comunicados depois da base semanal da IPE (`e.cvm`,
  com o plantão da B3: fato relevante, e aviso com "aumento de capital" no assunto) e datas com de `e.prov`
  que a noite ainda não pegou.
- **Desenho** (`G.linha` com `marcas` e `aoMarca`, `research/graficos.js`): grupo por proximidade (22 px a
  partir da primeira marca do grupo, sem encadear), uma marca por tipo empilhada na ordem F, R, C, D, com a
  conta ao lado quando o tipo se repete; a faixa cresce com a pilha mais alta da janela (PETR4 no Máx: quatro
  andares). `marcas: []` reserva a faixa enquanto o arquivo carrega, para o gráfico não mudar de altura.
  Cores: F `--e5` com letra escura, R `--e1`, C `--cmp-5`, D `--e4`; verde e vermelho ficam para variação.
- **De 5 anos para cima, só F e C** (pedido do dono, 18/11/2026, depois de ver o Máx da PETR4 com quatro andares):
  resultado e provento, quatro ou mais por ano cada, aparecem até 3 anos; a legenda diz isso nas janelas longas.
- Medido na Casas Bahia em 18/11/2026: das quatro maiores quedas de 10 pregões no ano, três têm marca dentro
  (1T26 em 13/05, pedido de recuperação em 16/08, deferimento em 21/10). A de julho (−29%) só tinha o aviso de
  aumento de capital de 17/07, e é por ela que o tipo C existe. Em maio a queda começou uma semana antes do
  balanço: marca é "o que saiu no período", nunca causa.
- Testes: `tests/historico-eventos.test.mjs` (rótulos, ajuste, emenda).

## Gráfico avançado da página da ação (botão no cartão de cotação, desde 23/11/2026)

Pedido do dono: "leva pra dentro do site, na página de cada ação (sendo ativável, não por default)", depois do
protótipo em `prototipo/grafico/` (fora do git e do deploy). Velas no diário, semanal e mensal, volume, médias
(MME 9 e 21, MMS 50 e 200), Bollinger, IFR 14, MACD, escala log, janelas de 1M a Tudo, as marcas F/R/C/D da
página e desenhos (tendência, horizontal, Fibonacci, ímã, desfazer, apagar; Alt+T, Alt+H, Alt+F, Esc, Cmd/Ctrl+Z).

- **Desligado por padrão.** O botão "Gráfico avançado" do `.ctl` do cartão troca o gráfico de linha pelo
  avançado e esconde os botões que são do de linha (Eventos, Ibovespa, CDI, janela). A escolha fica no
  navegador de quem clicou (`prisma.site.graficoAvancado`); as preferências do gráfico em `prisma.site.ga.prefs`
  e os desenhos em `prisma.site.ga.desenhos:<PAPEL>`. Na conta do assinante, só quando houver login.
- **Nada desce sem o clique**: `carregarGraficoAvancado` (app.js) põe o CSS, o motor e
  `research/grafico-avancado.js`; quem não liga não baixa nenhum dos três.
- **Motor: TradingView Lightweight Charts 5.2.1**, a primeira biblioteca de fora do site, COPIADA para
  `research/vendor/` (do pacote npm, integridade sha512 conferida com a do registro), com a LICENSE (Apache 2.0)
  e o NOTICE ao lado. A licença pede, na página, o aviso do NOTICE e um link para o tradingview.com; pelo README
  do motor, o logo no gráfico (`attributionLogo`) é só um dos jeitos de cumprir o link. **Desde 24/11/2026 os
  gráficos não têm o logo** (pedido do dono: "remova isso"), nem os dos painéis do Pro: o aviso inteiro com o link
  (`AVISO_TV`: "Gráfico: TradingView Lightweight Charts™, © 2025 TradingView, Inc.") fica no pé do cartão e, no Pro,
  que não tem pé, num canto do gráfico (`.ga-credito`; o painel do gráfico não sai do layout). Não tirar o
  aviso: sem ele (e sem o logo), a página fica fora da licença.
- **Velas: `historico/velas/<PAPEL>.json`** (`npm run historico:velas`, `scripts/historico-velas.mjs`, na tarefa
  da noite logo depois do `historico:precos`; ~10 s, 662 papéis, ~45 MB, vai pelo GERADOS_PASTAS). O ajuste NÃO
  é refeito: o fator de cada dia é o fechamento ajustado dividido pelo bruto da série do site
  (`cache/historico-precos.json`), e abertura, máxima e mínima levam o mesmo fator (o volume, o inverso). A
  linha do COTAHIST é a do código de hoje ou a do antecessor de `_sucessoes.mjs`, a que bater com o bruto a 0,5%
  (com a relação de troca, 1 AMBV4 = 5 ABEV3). Papel com mais de 1% de pregões sem linha que bata fica sem
  arquivo e o site cai na linha do fechamento (historico/precos/); em 23/11/2026, nenhum. Formato igual ao de
  historico/precos/ (`i` no `datas.json`, null no dia sem negócio).
- **Vela de hoje antes do arquivo da noite** (23/11/2026, pedido do dono: "o pregão já fechou tem horas, e a
  última vela é do dia 19"). As rodadas do site (`--ao-vivo`) gravam em cada empresa do pacote `vela`: abertura,
  máxima, mínima e último da B3 (`instrumentQuotation`) e o fechamento anterior que ela usa; `comVelaDoDia`
  (app.js) põe a vela de `P.aoVivo.dia` depois da última do arquivo. No pregão, a cada atualização do preço do
  topo (de 5 em 5 minutos, `atualizarAoVivo`), o navegador grava `velaViva` com a abertura, a máxima e a mínima
  que o `/api/cotacao-b3` passou a devolver (`regularMarketOpen`, `regularMarketDayHigh`, `regularMarketDayLow`);
  a mais nova das duas vale, e o gráfico aberto recebe a vela refeita por `op.controles({ novosDados })`, sem
  remontar (24/11/2026, pedido do dono). Só entra com o fechamento anterior da B3 a 1% da última vela do arquivo
  (arquivo no pregão anterior e na mesma escala; desdobramento no dia fica de fora) e sem volume, que chega com o
  COTAHIST. A ação lá fora do BDR não recebe vela do dia.
  Em 23/11 o arquivo parou em 19/11 porque o anual da B3 saiu no meio da rodada das 21h30: o `cotahist` (base
  das carteiras, que decide "pregão novo") viu o zip velho e o `cotahist:simulador`, segundos depois, o novo.
- **`grep -F -f` com centenas de códigos é lento demais no macOS** (minutos POR ANO, medido): o gerador filtra
  as linhas do mercado à vista com uma expressão só (`^01.{22}010`) e o código no Node.
- **Armadilhas do motor, todas tratadas no grafico-avancado.js:** `setData` dentro do evento do mouse dispara
  o evento de novo (a prévia do desenho virou laço sem fim; agora vai para o quadro seguinte e só quando o ponto
  muda); painel criado depois herda a escala log do primeiro (o MACD virou onda quadrada; o modo vai painel a
  painel, `aplicarEscala`); a janela pedida só vale no quadro seguinte e a largura chega depois
  (`lockVisibleTimeRangeOnResize` e janela, marcas e legendas refeitas depois do primeiro desenho); o segundo
  clique dentro de 500 ms só vira duplo clique a menos de 5 px do primeiro (30 px no toque) e, mais longe, NÃO
  vira nada: o motor descarta. O duplo clique vale como clique, e o clique que o motor não entregou é refeito pelo
  `pointerup` (o desenho com a última posição do mouse, a caixa do evento com a posição do ponteiro);
  `minBarSpacing` padrão não deixava ver os 26 anos no "Tudo"; os canvas usam z-index 1 e 2 (a legenda precisa
  de camada acima).
- **A caixa do evento abre só no clique na marca** (23/11/2026, pedido do dono, que via a caixa cobrir o gráfico ao
  passar o mouse: "n precisa mostrar isso, só se clicarmos"). Clique em outro lugar do gráfico, o x e o Esc fecham;
  sobre a marca o cursor vira a mão. O acerto é pela posição (`marcaNoPonto`), com a conta da biblioteca para marca
  embaixo da vela: círculo do tamanho do espaço entre velas (de 12 a 30 px), margem e a letra, uma marca por tipo
  empilhada a partir da mínima, e 6 px de folga. O acerto do próprio motor é o círculo exato (raio de 7 a 14 px),
  pequeno para o dedo.
- **`.comp` e `.seg` têm display próprio, e o atributo `hidden` não os esconde**: o liga e desliga usa
  `style.display`. E o `$$('.comp')` dos botões de comparação passou a `$$('.comp[data-comp]')`: o botão novo
  também é `.comp` e ganhava o clique deles.
- Cores e fontes saem das variáveis do site, relidas quando o tema muda (MutationObserver no `data-tema`).
  No celular o diário abre em 6 meses e a linha das médias da legenda some.
- **Editar e apagar desenhos** (23/11/2026, pedido do dono: "editar os desenhos clicando nele, por exemplo a
  angulação, etc. também apagá-lo"). Com a cruz, o clique num desenho o seleciona (mais grosso, pontas maiores e
  "nome · Apagar" no canto de cima); arrastar uma ponta muda a inclinação, arrastar a linha (ou um nível do
  Fibonacci) move o desenho inteiro e a horizontal muda de preço, com o ímã valendo. Delete, o "Apagar" e a lixeira
  apagam o selecionado (a lixeira sem seleção apaga todos, com confirmação); Esc ou clique fora tiram a seleção. O
  desfazer volta qualquer mudança da visita (desenho novo, edição, apagar). Acerto por pixel (`parteNoPonto`: 7 px no
  mouse, 14 no toque, a ponta com 3 a mais). **O motor escuta mousedown e touchstart, não pointer events**: o
  `pointerdown` em captura pega o desenho e segura os dois, senão o gráfico andaria junto. Uma ponta não cai na vela
  da outra (a linha sumiria). Gráfico aberto aceita velas novas por `op.controles({ novosDados })` (desenho em curso
  e arrasto esperam; a janela fica).
- **Régua de medida com Shift** (23/11/2026, pedido do dono: "aquela opção do trading view q vc clica shift e ele
  ativa um modo q vc consegue ver a rentabilidade pra cima ou pra baixo, a partir daquele preço q vc estava com o
  mouse em cima"). Shift com o mouse no painel das velas crava o ponto de partida; mexendo o mouse, a caixa (verde
  subindo, vermelha caindo) e o rótulo mostram a variação em % e em preço, as velas (pregões, semanas ou meses) e
  os dias corridos; um clique fixa, outro clique ou Esc apaga. Shift+clique, o gesto do TradingView, dá no mesmo,
  e sem teclado há o botão da régua (dois toques). Não é desenho: não grava nem entra no desfazer, e some ao trocar
  o período das velas ou o tema (o tema redesenha a página e remonta o gráfico).
  - **Camada do motor** (`criarCamada`, series primitive presa à série principal em `prenderCamada`, a cada
    `montarSeries`): o motor a repinta em todo quadro, então a caixa acompanha arrastar, zoom, eixo de preço e
    log sem evento daqui. O rótulo é HTML (`[data-ga="regua"]`), reposicionado na mesma pintura, com os dois
    pontos nos `data-*`. É nela que entram os desenhos que o LineSeries não faz.
  - **O preço sai só do y e a vela é a mais próxima** (`pontoEm`): depois da última vela o motor não dá data, e a
    régua pararia de medir ali. **O Shift só vale com o ponteiro no painel das velas agora** (`ponteiro`, do
    `pointermove`): o `ultimoMouse` do motor nunca é apagado e cravaria um ponto velho.
  - **Dois caminhos de clique**, o do motor e o refeito no `pointerup`: os dois passam por `cliqueNaRegua` antes
    de tudo, e com a régua em jogo (ou Shift apertado) o `aoApertarDesenho` não pega desenho. Shift solto sem
    mexer nem clicar não deixa medida; o clique em cima do ponto de partida (o do Shift+clique) só confirma.
  - **Conferir com mouse e teclado de verdade** (eventos do protocolo do Chrome): `nativeVirtualKeyCode` no
    `Input.dispatchKeyEvent` do Shift, no macOS, é outra tecla (16 é o Y) e deixa cada evento de mouse seguinte
    esperando 5 s por um quadro que não vem. Perfil novo do Chrome abre também a aba "Sobre o Chrome": o teste
    tem de pegar a aba em branco. Contas puras em `tests/grafico-desenhos.test.mjs`.
- **Sete tipos novos de desenho** (24/11/2026, pedido do dono: "também adicione outros tipos de desenho"):
  semirreta, reta estendida, seta, linha vertical (Alt+V), semirreta horizontal (Alt+J), retângulo e canal paralelo
  (três cliques: dois na base, um na largura). São pintados na camada do motor (a da régua), porque a série de
  linha não passa da última vela, não faz vertical nem preenche área; selecionar, arrastar, apagar e desfazer são
  os mesmos dos outros desenhos. Tipo novo entra na tabela `FERRAMENTAS` (pontos, camada, grupo, dicas), em
  `formaDaCamada` (a forma em pixels: `segs` são os traços, onde o clique acerta, e `pontas` as alças por nome) e,
  se arrastar diferente, em `moverDesenho`. `parteNoPonto` usa os `segs` no lugar do segmento de a até b (a
  semirreta passa de b, o retângulo não tem diagonal) e, na vertical, só o x.
  - **Barra em grupos** (linhas e formas): com dez tipos de desenho e a régua, a barra não cabia nos 440 px do
    celular (o `.ga-corpo` corta o que passa). O botão do grupo liga a última ferramenta usada nele
    (`prefs.grupos`) e abre a lista das outras (`.ga-voo`), por cima do gráfico e dentro da `.ga-area`. No
    computador o primeiro clique no gráfico fecha a lista e já é o primeiro ponto; no celular a lista cobre o painel
    das velas inteiro, e o caminho é tocar no item.
  - O canal grava o terceiro ponto como foi clicado; a paralela fica à distância VERTICAL que ele tem da base
    (`paralelaDoCanal`), como no TradingView, e a alça da largura é desenhada no meio da paralela. O retângulo se
    pega pela borda: o miolo continua sendo do gráfico (arrastar o gráfico por dentro de uma caixa grande). A
    semirreta horizontal e a vertical põem etiqueta no eixo (`priceAxisViews` e `timeAxisViews` da camada).
- **Arrastar o gráfico nas duas direções** (24/11/2026, pedido do dono: "eu só consigo mexer de forma vertical se eu
  der um clique uma vez na escala de preços... faça com que eu consiga mexer das duas formas"). O motor só move o
  preço com a escala fora do automático. E mais: ele só grava o ponto de partida do arrasto do preço se o automático
  já estava desligado no começo do arrasto (`f_` da escala), e só o encerra com o automático desligado (`v_`):
  encerrado com ele ligado, o ponto fica velho e o arrasto seguinte pula. Por isso, com o mouse no painel das velas
  e o automático ligado, o `pointerdown` desliga o automático, e `direcaoDoArrasto` decide no meio do arrasto: para
  cima ou para baixo (6 px, e pelo menos metade do que andou para o lado) fica livre; para o lado (12 px, quase
  reto) religa o automático, e as velas seguem encaixadas como antes. Ao soltar sem ter ficado livre, o automático
  fica desligado até o `mouseup` do motor (que escuta no document) e religa logo depois. Janela, Ajustar, D/S/M e
  duplo clique na escala religam o automático. O arrasto de desenho e a régua não passam por aqui. O motor só
  começa a arrastar depois de 5 px (soma das distâncias) do toque do botão.
  - **Com o dedo também** (24/11/2026, pedido do dono: "fazer no celular"; antes, o dedo na vertical sobre o gráfico
    não mexia nem o gráfico nem a página, e a página continua sem rolar por ali). Mesma regra, e o fim do arrasto do
    preço vem no `touchend`. Duas exceções, em que o preço volta ao automático: o toque longo (o motor marca 240 ms no
    `touchstart` e, sem `touchmove` antes disso, entra no modo da cruz; o navegador só manda o primeiro `touchmove`
    depois de uns 15 px, por isso quem decide é a hora dele, em `aoPrimeiroToque`) e dois dedos (a pinça, o zoom do
    motor), mesmo com o gráfico já solto. Conferir com toque de verdade (`Input.dispatchTouchEvent`): cada evento
    leva uns 33 ms, e com passos pequenos o dedo "para" 240 ms e vira toque longo; use uns 8 px por evento.
  - **Remontar as séries e trocar o Log com o preço solto guardam a faixa à vista** (`restaurarPreco`). Tirar todas
    as séries esvaziava a escala, e a nova voltava ao automático (ao ligar um indicador; no pregão, a cada vela do
    dia). Fora do automático o motor não converte a faixa entre normal e log: desligar o Log com o gráfico arrastado
    deixava o eixo de 6,0 a 6,1 numa ação de R$ 100. E o `setVisibleRange` grava a faixa como está: na log, vai na
    conta do motor, log10(preço + Nl) + Ol (Ol 4 e Nl 0,0001 com faixa de 1 real ou mais; menor, Ol cresce com os
    dígitos da faixa). Passar para normal, gravar e voltar para log não serve (o eixo saía com 30 dígitos). A faixa
    gravada é conferida pelo `getVisibleRange`; não bateu, o gráfico volta ao automático.
- Testes: `tests/grafico-avancado.test.mjs` (médias, IFR contra o exemplo clássico de Wilder, Bollinger,
  MACD, velas semanais e mensais, leitura dos arquivos, linha do COTAHIST, escolha da vela com antecessor e as contas
  do perfil de opções).
- **Marcas do Prisma e o modo Pro** (24/11/2026, quando o gráfico do Pro passou a ser este; ver "Modo Pro do site").
  `op.prisma` = `{ alvo: { preco, rotulo, nome }, faixa52: { max, min }, opcoes: { linhas, venc } }`: cada marca que
  vem ganha uma linha no grupo "Do Prisma" da lista de Indicadores, desligada por padrão. O alvo é uma linha tracejada
  com o potencial e a escala abre para caber nele; as 52 semanas, duas pontilhadas; as opções, o `PerfilOpcoes`
  (primitiva da série) com as contas `vencPrincipal`, `porStrike` e `perfilDeOpcoes`, exportadas (o Pro e a página
  usam as mesmas). Na página da ação (`prismaGa` no app.js): **o alvo da equipe só na visão de assinante** (no site
  ele está atrás da trava), e o "Ver como" trocado com o gráfico aberto tira ou põe a linha; o perfil de opções
  chega com o arquivo de derivados, às vezes depois do gráfico, e entra por `controles.definirPrisma`, sem remontar.
  Outras opções do `montar` para o Pro: `prefs` (chave das escolhas), `indPadrao`, `semPe` e `notaDoDia`,
  `podeTeclar`; e `controles` entrega também `trocarTf`.
  - **A janela pedida só vale no quadro seguinte, e "manter a janela" lia a do motor**: no Pro, a vela do dia chega
    logo depois de o gráfico abrir e refaz as séries mantendo a janela, que ainda era a do motor (a largura dividida
    pelo espaço padrão entre velas, uns 5 meses) e não o ano pedido. Até valer, vale a pedida (`pedida`,
    `pedirJanela`). E largura zero não é celular: painel ainda sem layout não abre o diário em 6 meses.
- **Velas de 5 min e de 1 h** (24/11/2026, pedido do dono: "nos gráficos do prisma pro, dê a opção de 60min (1h) e 5min
  se possível"). Botões "5min" e "1h" antes do D/S/M só onde a página dá `op.intradiario(intervalo)` (hoje, o Pro: o
  papel da B3 e a ação lá fora do BDR). Fonte: o gráfico do Yahoo pela mesma Function do `/api/cotacao-b3`
  (`?intradiario=PETR4&intervalo=5m`, ou `60m`; `&lafora=1` para a ação lá fora; `cotacoesIntradiarias` no
  `_core.js`): 5 min nos últimos 60 pregões, 1 h em uns três anos, com o atraso de uns 15 minutos da B3 (tempo real é
  contrato de dados com a B3). Erro não entra no cache da Vercel; resposta boa fica 1 minuto na memória e 2 na Vercel.
  - **O tempo da vela é o número do motor na hora da bolsa escrita como UTC** (`horaDaBolsa`): a vela das 10h00 da B3
    fica em 10h00 no eixo, e a de Nova York às 9h30 dos dois lados do horário de verão (o `gmtoffset` do Yahoo é só o
    de hoje; o fuso vem de `exchangeTimezoneName`, por `Intl`). O diário, o semanal e o mensal continuam com a data
    'AAAA-MM-DD': o que lia data e agora pode ler número passa por `diaDoTempo` e `rotuloDeTempo`, e a chave do evento
    do motor por `chaveDoTempo` (o `iso()` levava o número ao dia).
  - **A vela em curso vem fora da grade** (o horário do último negócio): vai para o começo da vela dela e junta com a
    que já existe; vela sem preço e tempo que não anda para frente saem, senão o motor recusa e o gráfico fica em branco.
    Depois do fechamento o Yahoo troca a vela das 17h pelo leilão (PETR4 em 24/11/2026: 40,69 virou 40,52, sem volume).
  - **A escala é conferida contra o diário ajustado** (`cortarPelaEscala`): o Yahoo não ajusta toda bonificação, e as
    velas de 1 h da CYRE3 de antes de 30/12/2025 (bonificação de 18,96%) ficavam 19% acima. Medido em 24/11/2026 em 14
    papéis com evento desde 2023 (desdobramentos de 2026 em BDR, SBSP3, ORVR3, bonificações de SLCE3, COGN3, BLAU3,
    VITT3, MGLU3, ITUB4): só a CYRE3 diverge. O teste é a máxima E a mínima do dia, as duas a mais de 3% e na mesma
    razão: o fechamento do Yahoo erra o leilão e varia 1% a 2% em BDR e papel pouco líquido, e pelo fechamento o ruído
    cortaria séries boas. As velas até o último dia fora de escala saem, e a legenda diz desde quando.
  - Eventos na primeira vela do dia (ou do pregão seguinte), e os de antes da primeira vela baixada ficam de fora; a
    régua em velas e, no mesmo dia, em horas e minutos; os desenhos das velas de 5 min e de 1 h ficam à parte dos do
    diário (`prisma.site.ga.desenhos:<PAPEL>@intradiario`, os dois intervalos juntos: o tempo é o mesmo). A janela abre
    nos últimos 2 pregões (5 min) e 20 (1 h). As velas são baixadas de novo de 5 em 5 minutos com a aba à vista (o relógio
    para ao trocar de período e ao desmontar); a vela do dia que a página manda no diário só é guardada.
  - O período fica nas escolhas do Pro: o gráfico abre nele, esperando 350 ms antes de pedir (descer a lista do Pro com
    as setas monta um gráfico por papel, e só o último vai ao Yahoo). Sem velas, fica no período de antes com um aviso
    (e, ao abrir, no diário). A página da ação não tem os botões (não passa `op.intradiario`). Testes:
    `tests/intradiario.test.mjs`.
- **Indicadores configuráveis, desenho à mão livre, mais períodos e Comparar (24 e 25/11/2026, pedidos do dono).**
  - Cada indicador é uma instância (`estado.lista`: período, cor da paleta do site, espessura, preço base), gravada a cada
    mudança nas escolhas do gráfico e válida para qualquer papel; o nome na legenda abre a configuração. VWAP (só no 5min,
    15min, 30min e 1h), Estocástico 14 3 3, ATR e OBV são contas puras exportadas e testadas.
  - Lápis (P; no Trader, Alt+P), texto (Alt+N), borracha e a lixeira com confirmação na página. A lista de Linhas e Formas
    só abre no segundo clique do botão do grupo: aberta no primeiro, ela cobria o canto do gráfico e comia o primeiro
    ponto do desenho. A vela do clique sai do x do próprio clique (`velaNoX`), não da cruz, que anda um quadro atrasada.
  - 15min e 30min são as velas de 5min agrupadas, e 4h as de 1h de quatro em quatro dentro do pregão (`agregarIntra`):
    o Yahoo não tem 4h e o 15 e o 30 dele cobrem o mesmo que o 5. A legenda diz até quando vai o dado.
  - Comparar (até 3: Ibovespa e CDI de `historico/precos/`, dólar da PTAX do pacote, só um ano, e qualquer papel): a série
    é levada à escala do papel no primeiro ponto à vista (`baseDaComparacao`) e o eixo passa a mostrar a variação em %;
    zoom e rolagem refazem a base. O papel continua em preço por dentro, então indicadores, desenhos e marcas seguem só
    dele. Vale no D, no S e no M.
- **Indicadores de estrutura (30/11/2026, pedido do dono)**, grupo "Estrutura" da lista de Indicadores (com um "?" que
  explica cada um), todos desligados de fábrica e nas duas páginas, do 5min ao mensal: estrutura (topos, fundos, BOS e
  CHoCH), liquidez (swings que o preço ainda não tocou), blocos de ordem (OB), lacunas (FVG), perfil de volume das velas à
  vista com o POC e a Banda de tendência (ATR), a conta do SuperTrend. **Só visual: nada de alvo, TP, seta de compra ou
  venda, nem sinal** (só a equipe recomenda), e nada em inglês na tela além de sigla (o nome em inglês só vai na busca).
  - **Licença**: a lógica de swing, quebra, OB e FVG foi portada de joshyattridge/smart-money-concepts (MIT, "Copyright (c)
    2020 NeuralNine"; texto em `research/vendor/LICENSE-smart-money-concepts.txt` e crédito no código). Nada é dependência.
  - **Difere da biblioteca de propósito, para não redesenhar o passado**: ela inventa um swing na primeira e na última
    vela, decide o BOS pelos quatro swings seguintes e força alternância de topo e fundo. Aqui o swing só existe confirmado
    n velas depois (nenhum nas n últimas) e a quebra é o FECHAMENTO além do último swing já confirmado: no sentido da
    anterior é BOS, no contrário CHoCH. O bloco de ordem não usa volume. O teste compara a série cortada com a inteira.
  - OB morre quando o preço o atravessa; FVG, quando o preço volta a tocá-la. Aparecem só os mais recentes de cada lado
    (a liquidez, os mais perto do preço): em vinte anos de diário sobram dezenas de zonas velhas.
  - Contas puras em `PrismaGraficoEstrutura`; `montarEstrutura` calcula uma vez por `montarSeries` e pinta numa primitiva
    da série (`camadaDeEstrutura`), em índice de vela (`logicalToCoordinate`), por isso vale em todo período. O perfil é
    refeito no próprio desenho, com memória da janela; com o de opções ligado, vai para a esquerda dele. Volume em ações,
    espalhado entre a mínima e a máxima de cada vela. Papel sem volume ou só com fechamento diz o motivo na legenda.
  - A cor destes não é trocada pela regra da cor livre (`instanciaNova`): o par para cima e para baixo é igual em todos.
- **Tirar o indicador no próprio painel** (24/11/2026, pedido do dono: "dê a opção de remover o volume, no próprio
  indicador e não apenas lá em cima"): um × na legenda do Volume, do IFR e do MACD (`data-tirar`), como no
  TradingView. É o caminho do Indicadores: desliga, refaz as séries na mesma janela, desmarca a caixa de lá e grava a
  escolha. A camada das legendas não recebe o mouse (a cruz e o arrasto passam por baixo); só o botão recebe, e no
  dedo a área de toque vai a 28 px com margens negativas, sem mudar a linha. A legenda é refeita a cada movimento da
  cruz, mas com o ponteiro em cima do botão o motor não recebe o movimento, e o clique não se perde.
- **Ação lá fora do BDR** (23/11/2026, pedido do dono: "a opção de ver o gráfico não só de todas as BDRs lá, mas
  também de suas respectivas stocks, no preço lá fora"). Na página de BDR com `us`, a chave `#ga-fontes`, ao lado do
  botão, troca o BDR (B3, R$) pela ação na bolsa de lá (US$). Abre sempre no BDR; a troca remonta o gráfico (`opGa`
  no app.js), e os desenhos ficam separados pela chave do código (`prisma.site.ga.desenhos:NVDA`). `op.sub` põe
  "Nasdaq · US$" na legenda e `op.pe` troca o texto do pé (o link do TradingView fica). O gráfico de linha continua
  só do BDR.
  - Velas: `historico/velas-fora/<TICKER>.json` (`npm run historico:velas-fora`, `scripts/historico-velas-fora.mjs`,
    na tarefa da noite depois do `historico:velas`; as 108 ações do `cache/bdrs-sec.json`, ~18 MB, desde 2000). Fonte:
    gráfico diário do Yahoo, OHLC de `indicators.quote`, ajustado por desdobramento e não por dividendo (o
    `adjclose` não é usado). Cada arquivo leva o calendário de lá (`d0` e `dd`, dias desde a anterior): o
    `datas.json` da B3 não serve, porque 20/11/2026 foi feriado aqui e pregão lá.
  - A noite baixa só os últimos ~25 dias e emenda. Trecho em comum fora de 0,5% (desdobramento, correção) baixa
    tudo de novo; tudo de novo também a cada 30 dias. **A vela do último pregão chega com o fechamento vazio por
    horas** (em 23/11/2026, ainda às 23h17 de Brasília, cinco horas depois do fim; e quem publica nos dias normais é a
    rodada das 21h30): com o pregão encerrado e o preço parado há 20 minutos, vale o `regularMarketPrice` (165,05 na
    NVDA, igual ao fechamento que o Yahoo preencheu depois). Fora isso, fechamento nulo sai, nunca vira zero. Rodada à
    mão com o pregão de lá aberto: a vela do dia (preço do momento) também sai.
  - Conferência antes de gravar: fechamento de lá x PTAX / paridade contra o fechamento do BDR (velas do site), na
    MEDIANA dos últimos 10 pregões em comum, com a PTAX de cada dia (`cache/valor-mercado.json`), a 10%; não passou,
    fica o arquivo anterior. Um dia só não serve: em 19/11/2026 a PDD subiu 11% lá no resultado e o P1DD34, de pouco
    negócio, fechou no preço da véspera (12,4% naquele dia; mediana 0,2%). Em 24/11/2026 os 108 passaram (maior
    mediana 5,5%, NET). Cruzada com a PTAX diária desde 2021, a razão fica na paridade em todos, fora
    poucos dias de BDR sem negócio e duas CISÕES que o Yahoo ajusta no histórico e a série do BDR não: Dell
    (VMware, nov/2021) e WDC (SanDisk, fev/2025). Nelas o gráfico de lá é contínuo e o do BDR tem o degrau.
  - **A vela de hoje** (24/11/2026, pedido do dono: "MU ainda não tá com o preço de agora no gráfico.. não abriu vela
    hoje"). O arquivo é da noite, e com a bolsa de lá aberta o gráfico ficava no pregão anterior. `/api/cotacao-b3?fora=MU`
    (`cotacoesLaFora` e `velasDoDiaDoYahoo` no `_core.js`, na mesma Function, sem criar outra) devolve as velas dos
    últimos cinco pregões de lá pelo gráfico diário do Yahoo, a de hoje aberta, com `aberta` e a hora do último preço.
    O dia é o da bolsa de lá (`gmtoffset`); duas linhas no mesmo dia viram uma; a vela de hoje sem fechamento leva o
    `regularMarketPrice`. **O Yahoo responde 429 ao User-Agent completo de navegador e aceita o curto (`Mozilla/5.0`,
    o mesmo da rodada da noite)**; query1 e query2 se alternam. A página (`comVelaDeFora` no app.js) junta ao arquivo
    o que vier depois do último dia dele, só se o fechamento desse dia bater com o do Yahoo em 1% (a trava da vela do
    dia da B3), e refaz a vela de 5 em 5 minutos sem remontar (`aoPrecoFora`, por relógio próprio: o preço de lá anda
    até as 18h de Brasília, depois do fim do ao vivo da B3). O `aoPreco` da B3 não mexe no gráfico com a ação lá fora
    na tela (sem essa trava, a vela do BDR iria parar no gráfico em dólar). O pé diz que a vela está aberta e o horário
    do último preço. Cache da Vercel de 4 minutos com `site=1`.
  - Testes: `tests/historico-velas-fora.test.mjs` e `tests/cotacao-fora.test.mjs`.

## Aluguel de ações e opções (desde 17/11/2026)

Pedido do dono: cotação de opções "de forma automática, como fazemos das cotações", e "uma análise de
papeis alugados daquela ação, e taxa. pra saber o float". Tudo de dado público da B3, sem token.

### Aluguel (`npm run aluguel`, `scripts/aluguel.mjs`)

- **Fonte: Boletim Diário da B3** (BDI, `arquivos.b3.com.br/bdi`): `BTBLendingOpenPosition` (saldo em
  aberto por papel e mercado) e `BTBLoanBalance` (empréstimos registrados no dia, com as taxas mínima,
  média e máxima). `POST /bdi/table/<tabela>/<data>/<data>/<página>/1000`, corpo `{}` e
  `Content-Type: application/json`. GET devolve a casca do site com 200; `take` acima de 1000 dá 400.
  `GET /bdi/table/classifications` lista as tabelas. `BTBTrade` traz nome de corretora: não usar.
- **A B3 só serve cerca de um mês para trás** (em 17/11/2026, de 16/10 em diante). O histórico é o
  arquivo diário `dados/aluguel/<data>.json` (versionado, como o da ANBIMA; ~200 KB por pregão), e cada
  rodada busca os pregões que faltam depois do primeiro arquivado. Noite que falha não perde dia
  enquanto ele estiver na janela; o que sai dela não volta.
- **A posição tem uma linha "Total" por papel** além dos mercados (Registro, Neg. Eletrônica D+0 e D+1):
  vale a Total; sem ela, a soma. Somar tudo contaria em dobro.
- **Taxa em fração ao ano** (0,0615 = 6,15% a.a.), a mesma em todas as linhas de mercado do papel; a do
  doador e a do tomador coincidem. Dia sem empréstimo registrado fica sem taxa (nulo, não zero).
- **Free float por classe**, do Formulário de Referência da CVM (`fre_cia_aberta_distribuicao_capital`:
  ON e PN em circulação, e PNA/PNB quando declaradas), o documento mais recente por companhia
  (`DT_RECEB`, depois a versão). Unit em ações equivalentes: (ON + PN) / ações por unit
  (`cache/acoes.json`); a TAEE11 dá 218.568.247 contra 218.568.234 da quantidade teórica no Ibovespa.
  PETR4 e BBAS3 batem exatos com o Ibovespa; a PETR3 não (2,44 bi lá, 3,48 bi no FRE: o índice usa outro
  critério na ON). O `emCirculacao` do `cache/acoes.json` é total menos tesouraria, não é o float.
  BDR e ETF ficam sem float.
- **O universo guarda o CNPJ sem o zero à esquerda** ("191" no Banco do Brasil): `cnpj14` completa os 14
  dígitos dos dois lados; sem isso BBAS3 e TAEE11 ficavam sem float (190 papéis em vez de 240).
- `cache/aluguel.json` (gitignored, ~1,4 MB): por papel a série `[data, saldo, taxa média, quantidade
  nova]` e o último pregão (saldo, valor, taxa, contratos, float, `pctFloat`). Conferido em 16/11/2026:
  PETR4 com 4,6% do float alugado a 0,08% a.a., MGLU3 17,8% a 6,15%, BHIA3 32,6% a 40,99%, CSNA3 18,7% a
  31,41%; nenhum papel acima de 100%.
- **Sai de manhã, não só à noite** (15/12/2026, pedido do dono: "n tem como deixar esse gráfico com menos delay?"): a B3
  publica o aluguel e as posições de opções de D por volta da 1h de D+1, e a rodada da noite só alcançava D-1. As rodadas
  do site (`SO_SITE`, a partir das 8h30) buscam o pregão anterior que faltar (`derivados_cedo` no cotacoes-diarias.sh, em
  paralelo com o pacote, até 3 tentativas por pregão em `cache/.derivados-cedo`) e sobem `historico/derivados/` e
  `api/_historico/` junto com o pacote quando o `ranking-aluguel.json` mudou. O atraso que fica é o da B3: o pregão de
  hoje só existe amanhã de madrugada.
- Ensaio: `ALUGUEL_SAIDA=<arquivo> npm run aluguel`. Na tarefa noturna, depois do `indices:simulador`,
  como passo que não derruba nada (log em `~/Library/Logs/prisma-aluguel.log`). Testes em
  `tests/aluguel.test.mjs`.

### Opções (`npm run opcoes`, `scripts/opcoes.mjs`)

- **Três fontes, juntas pelo código da série**: o cadastro do BDI (`InstrumentsEquities`) dá o papel-objeto
  (`Asst` = PETR4, a classe exata), tipo, vencimento, estilo e o strike EM VIGOR (a B3 ajusta o strike pelos
  proventos; série sem negócio desde o ajuste ficaria com o velho em outra fonte); o COTAHIST do ano dá os
  preços, ofertas, negócios e volume de quem negociou (TPMERC 070 e 080) e o fechamento do objeto (010); as
  posições em aberto do BDI (`OpenPositionsEquities`) dão total = coberto + travado + descoberto, titulares
  (`BrrwrQty`) e lançadores (`LndrQty`). Leitor comum das tabelas em `scripts/_bdi.mjs`.
- **Horários (lastUpdateDate, 17/11/2026)**: cadastro de D durante o próprio D; posições em aberto e aluguel de
  D por volta da 1h de D+1. A rodada das 21h30 de D grava preço de D e posições de D-1, com as duas datas.
- Entra na grade a série que vence depois do pregão e negociou ou tem posição: em 16/11/2026, 203 papéis e
  42.432 séries (de 70.926 listadas), PETR4 com 1.926. Strike do COTAHIST igual ao do cadastro em todas as
  negociadas. Opções de Ibovespa (IBOV*) não estão nesse cadastro e ficam de fora (o aviso de "sem cadastro").
- `cache/opcoes.json` (gitignored, ~4 MB, colunas em `colunas`); `dados/opcoes/<data>.json` guarda só o total
  em aberto por papel, compra e venda, que a B3 não serve depois de um mês. Ensaio: `OPCOES_SAIDA=<arquivo>`.

### No site: seções Aluguel e Opções da página da ação (`npm run derivados`)

- `scripts/derivados.mjs` grava `historico/derivados/<TICKER>.json` (gitignored, sobe pela `GERADOS_PASTAS`)
  para os papéis do pacote do site (a regra `doSite` do site-dados), com o aluguel (inclusive dias para
  cobrir = saldo x preço / liquidez média de dois meses do universo) e a grade de opções. Grava ao lado e
  troca no fim; na tarefa noturna, depois dos perfis das empresas.
- `research/app.js` (`baixarDerivados`, `aluguelHtml`, `opcoesHtml`, `montarOpcoes`): as duas seções e as
  abas entram antes das Notícias quando o arquivo chega, e `religar` refaz a lista do subnav (seção
  escondida no HTML desde o início confundiria a marcação da aba, que mede o topo de cada seção). Papel sem
  arquivo fica sem elas. Abertas ao visitante. A grade abre no vencimento de maior volume do dia, com os
  strikes a até 15% do preço ("Todas" mostra o resto), a linha do fechamento entre os strikes e as séries
  dentro do dinheiro sombreadas.
- **Coberto, travado e descoberto (18/11/2026, pedido do dono)**: a seção Opções mostra o em aberto pelo lado de quem
  VENDEU a opção (é assim que a B3 divide: coberto com a ação em garantia, travado com opções compradas do mesmo ativo,
  descoberto sem nenhum dos dois; quem comprou não tem essa divisão). Quadro com barras de compra e venda somadas em
  todos os vencimentos (`posicaoLancada`, `lancadasHtml`) e três colunas na grade. As partes somam o em aberto de cada
  série (1.924 séries da PETR4 conferidas); a put nunca tem coberto (zero nos 175 papéis) e mostra só travado e
  descoberto. Vem das colunas que o `opcoes.mjs` já gravava; nenhum script mudou.
- **Gráfico do em aberto e do descoberto (18/11/2026, pedido do dono: "como o de ações alugadas", com a troca call
  ou put)**: cartão entre a divisão do dia e a grade, duas linhas (em aberto, com área, e descoberto), em milhões ou
  milhares conforme o papel (`historicoOpcoesHtml`, `desenharHistOpcoes`). Vem de `opcoes.hist` no arquivo do papel
  (`historicoDasOpcoes` no derivados.mjs: [data, em aberto e descoberto da compra, em aberto e descoberto da venda]),
  que lê o arquivo diário `dados/opcoes/<data>.json`. Desde 18/11/2026 o dia guarda `COLUNAS_DIA` (em aberto,
  séries, coberto, travado, descoberto), gravado pelo `opcoes.mjs` com o cadastro do próprio dia (exato).
  **O passado foi reconstituído** por `scripts/opcoes-historico.mjs` (a B3 serve cerca de um mês): a tabela de
  posições traz só a raiz do ativo (`Asst` = PETR), então a classe vem do cadastro de hoje e a série já vencida vai
  para a classe dominante da raiz (só importa nas nove raízes com duas classes; em 18/11/2026 a menor era PETR3 com
  2,3%, BBDC3 com 8,5%). O dia reconstituído leva `origem: 'reconstituido'` e `pelaRaiz`; o script nunca passa por
  cima de um dia exato, e o `opcoes.mjs` passa por cima do reconstituído. Roda à mão (`--refazer` refaz a janela).
- **Mais alugadas (`#/alugadas`, desde 18/11/2026, pedido do dono)**: ranking aberto ao visitante, no item Ações
  do menu, com link no cabeçalho da busca avançada, na seção Aluguel de cada ação, no rodapé e na busca do
  topo. O `derivados.mjs` grava `historico/derivados/ranking-aluguel.json` (`rankingDoAluguel`, ~19 KB) DENTRO
  da pasta nova, antes da troca. Uma linha por empresa (ação ou unit do site com free float; BDR e ETF ficam
  de fora), com os números do `arquivoDoPapel`, os mesmos da página da ação (teste em
  `tests/derivados.test.mjs`). Papel com evento societário depois da data do free float sai do ranking (o
  float estaria em outra escala, e o erro iria para o topo). A variação é em PONTOS do free float contra o
  último pregão até um mês antes (`ref`; sem ele, o primeiro do arquivo): em % do saldo, base pequena explode.
  Evento no meio da janela deixa a variação em branco. Como a seção da ação, só número, data e definição.
  Na home, o quadro "Mais alugadas" (as cinco primeiras) é o sétimo das Listas da bolsa (`#home-alugadas`,
  preenchido no `montar` do Mercado; escondido enquanto o arquivo não chega ou se ele faltar). Acima de
  1.020 px, onde a grade tem três colunas, vira faixa na largura toda (`.hl-larga`), para não sobrar um
  quadro sozinho na última linha; abaixo, é um quadro como os outros (coluna única ou carrossel).

## Conferir cotação de fora (`npm run cotacoes:conferir`)

```bash
node scripts/conferir-cotacoes.mjs planilha.csv --carteira=gtf-dividendos
```

Compara uma tabela de preços de outra fonte (Profit, corretora, planilha) com a
série da B3, papel a papel. Aceita formato longo e largo, separador `,` `;` ou
tab, data em ISO ou dd/mm/aaaa, e decimal com vírgula ou ponto.

O valor está na coluna de leitura, que classifica o TIPO de divergência:

- **ajuste de evento** — razão mediana longe de 1 e quase sem dispersão. A outra
  fonte dividiu a série inteira por um desdobramento. **Não muda rentabilidade**,
  porque retorno é razão entre dois dias e o fator se cancela.
- **pregão isolado diverge** — quase tudo bate e um dia não. Feriado tratado
  diferente, leilão, ou dado faltando.
- **deriva de X% no período** — a razão sobe devagar e sem parar. É série de
  retorno total contra série de preço puro. **Esta muda rentabilidade**, e o
  tamanho da deriva é o tamanho do erro.

A distinção importa: preço diferente nem sempre é rentabilidade diferente, e
sem separar os três casos a conversa vira opinião.

## Desempenho (11/11/2026)

- **As funções rodam em `iad1` (Washington) de propósito** (`regions` no `vercel.json`). O Supabase
  está nos EUA: de São Paulo (`gru1`) cada consulta custava ~250 ms de rede (o banco responde em
  2 ms) e o `/api/data` passou de 0,6 s para 2 s. Não mude a região sem mudar o banco junto.
- **Cotação: B3 primeiro, num pedido só; brapi só para o que a B3 não trouxe** (`cotacoes` em
  `app/js/api.js`). A brapi do plano em uso aceita um papel por pedido e a Início fazia ~100 em fila.
  Opção nunca vai à brapi (404 sempre). Pedido repetido à brapi na mesma sessão reaproveita a resposta.
- **`modulepreload` no `index.html`**, gerado por `node scripts/modulepreload.mjs` (o teste
  `tests/modulepreload.test.mjs` acusa quando um import novo deixa a lista velha). Sem ele os ~64
  módulos chegavam em escadinha e a primeira chamada à API saía 1,2 s depois da página.
- **Acervo e catálogo de research** (~4,5 MB cada no Supabase) são renovados por trás e só baixados
  quando o `hashConteudo` muda (`api/_nuvem-renovavel.js`); antes a cada minuto alguém esperava o
  download inteiro (a lista de relatórios da Início levava 4,8 s).

## O que mexeu no dia (clique no gráfico do Resumo, desde 08/12/2026)

Pedido do dono: clicar num dia da "Evolução do patrimônio" e ver o que puxou a carteira. `app/js/dia-detalhe.js`
(`decomporDia`, `htmlDoDia`, testes em `tests/dia-detalhe.test.mjs`) usa o `contribuicaoPorAtivo` com o período de um
pregão, do ponto anterior ao clicado. O motor commitado não devolve `resultado` em reais nem aceita `precosAtuais`: o
resultado é contribuição vezes o patrimônio anterior (fator 1 num pregão), e a cotação de agora entra como último ponto da
série, como no gráfico. Câmbio APROXIMADO: exposição do fechamento anterior vezes a variação da PTAX (SGS crua, pelo
`serieBcb`; o `carregarBenchmarks` reindexa e repetiria a de ontem num dia sem PTAX), só nos papéis da lista
`DOLARIZADOS` e nos BDRs 34, 35 e 39. Papel sem preço do dia sai marcado ("preço de DD/MM"): foi assim que 04/12 e 07/12
repetiam valor quando a publicação atrasou. Só na tela nova (`resumo-v5.js`); a `resumo.js` antiga não tem.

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
- **Reserva de token da brapi**: `BRAPI_TOKEN_2` até `_5`. A cota é por token e
  acaba no meio do mês; o proxy passa para o próximo quando o atual recusa por
  cota ou permissão, e guarda o queimado por meia hora para não redescobrir isso
  a cada requisição. Recusa por parâmetro não troca de token, senão a reserva
  seria gasta repetindo um erro que ela também vai dar.
- Nunca commitar `.env.local`, `data/db.json` ou chave em texto claro.
- Em produção, variável vai por `vercel env add`.
- O proxy da brapi valida o caminho por regex antes de montar a URL. Não
  transformar em proxy aberto.

## Testar

`node --test tests/*.test.mjs` (no Node 26 o diretório sozinho, `node --test tests/`, não acha os
arquivos). Para validar o motor das carteiras depois de mexer nele, rode o cálculo em Node contra
a carteira de exemplo e confira as identidades:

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
npm run indices:simulador   # carteira teórica do dia dos índices (independente das outras)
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

**Mas a lista da B3 é incompleta e anda** (conferência de 14/11/2026 contra o histórico longo).
Para a maioria das empresas ela só traz os eventos de 2025 em diante e alguns antigos soltos:
faltavam as bonificações do Bradesco de 2020 e 2021, as da Itaúsa de 2021 a 2024, a de 10% do Itaú
em 18/03/2025, Cemig, Klabin, Marcopolo, Alupar, a troca de paridade dos BDRs de 22/10/2020, Apple
e Tesla em 31/08/2020 e grupamentos de micro caps. E ela é uma janela que anda: evento antigo some
da resposta quando a empresa ganha evento novo (de agosto a novembro de 2026 a coleta perdeu assim
sete que a própria B3 tinha listado, como o 3:1 do BSOX39 de 2024 quando entrou o de 2026). Daí:
- **`scripts/_eventos-conferidos.mjs`**, escrita à mão como a `SUCESSOES`. Critério para entrar:
  salto no pregão seguinte à data com (descontado o mercado e o provento do mesmo dia) e documento
  (fato relevante, aviso, ata, formulário de referência) ou, no BDR, o evento da empresa lá fora.
  Fator e data vêm do documento; o preço só confirma a data ex. Onde o formulário mistura
  cancelamento de tesouraria (Bradesco 2021, Itaúsa 2022, Odontoprev 2022), vale a proporção
  anunciada. Entra no fim de toda coleta marcado `fonte: 'conferido'` e cede à B3 se ela passar a
  listar o evento (até 10 dias). `DESCARTADOS` tira da lista o que o preço não mostra (BTAG11,
  grupamento 7:1 em 07/02/2025: o Fiagro nunca saltou 7 vezes, e a base fabricava queda de 86%).
- **A coleta mantém o que a B3 já listou e tirou da resposta** (`manterDaRodadaAnterior`), salvo o
  mesmo evento numa data nova (até 30 dias) ou o que a tabela descarta.
- `node scripts/simulador-eventos.mjs --so-conferidos` refunde a tabela sem consultar a B3 e sem
  mexer na data do arquivo, que é o relógio do rodízio dos coletores na tarefa da noite.

Impacto medido em 14/11/2026 (79 eventos em 54 papéis): retorno de 5 anos da ITSA4 de +36% para
+73%, ITUB4 de +89% para +108%, CMIG4 de +3% para +34%, KEPL3 de −57% para +28%; o K1LA34 aparecia
com −86% em 12 meses e é +35%. As carteiras não mudam: a quantidade vem só das transações, e nenhum
evento novo cai nas janelas dos relatórios. Candidato sem documento fica de fora até alguém
conferir (BDIV11 −66% em 28/10/2024, M1RN34 +171% em 19/08/2026), e número redondo não basta: a
DASA3 caiu 50,0% em 07/04/2021 no follow-on a R$ 58, sem desdobramento nenhum.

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

### Setor de cada papel (`cache/simulador-setores.json`)

`npm run setores:simulador` coleta a classificação setorial oficial da B3 pelo
mesmo proxy do coletor de eventos, e é o que alimenta a rosca de composição
setorial do simulador. Três armadilhas:

1. **`GetInitialCompanies` com `pageSize` acima de 100 devolve HTTP 200 com
   `results` vazio**, sem erro nenhum. Uma coleta com 200 termina "com sucesso"
   e zero empresas.
2. **`GetDetail` só aceita `codeCVM`.** O prefixo do ticker não serve, então o
   catálogo tem de ser montado antes para traduzir `PETR` em `9512`.
3. **A B3 não classifica BDR**, porque o emissor é empresa estrangeira: dos 109
   BDR da base, o proxy dá setor a três, de emissora com raiz aqui (AURA33,
   INBR34, JBSS32), e "Não Classificados" à XP e à Eve. A tabela `SETOR_DOS_BDR`
   no próprio script cobre isso à mão, usando os nomes da taxonomia da B3 e não
   da GICS, para que carteira com ação e BDR some no mesmo balde em vez de exibir
   "Tecnologia" e "Tecnologia da Informação" como setores distintos ("Petróleo.
   Gás" leva ponto porque é a grafia do proxy). A tabela vence o "Não
   Classificados" da B3, que é resposta e não setor.

**A tabela foi conferida papel a papel em 13/11/2026** e tinha 25 BDR em setor trocado (Cloudflare
em Materiais Básicos, Costco em Petróleo, ServiceNow em Utilidade Pública). Papel novo vai no bloco
do setor em `BDR_POR_SETOR`, com o nome da empresa ao lado; ticker em dois setores derruba o script.

Cobertura atual: 376 dos 662 papéis (57%), com os 109 BDR da base, e **100% dos papéis das três
carteiras da casa**. Papel sem ficha aparece como "não classificado" na tela,
nunca redistribuído em silêncio.

### Contra o benchmark (desde 12/11/2026)

Uso real da equipe: o simulador MONTA as carteiras recomendadas do mês, e montar é comparar com o
benchmark (Agressiva contra o Ibovespa, Dividendos contra o IDIV). O cartão "Contra o benchmark",
no topo da coluna da direita, responde de relance onde a carteira está acima e abaixo do índice,
por setor e por empresa agrupada. Não espera o backtest: é conta de peso, redesenhada a cada tecla
como a rosca de setores.

- **Fonte: carteira teórica do dia da B3** (`GetPortfolioDay`, a mesma do P/L do Ibovespa da BW).
  `scripts/simulador-indices.mjs` (`npm run indices:simulador`) grava `cache/simulador-indices.json`
  com IBOV, IDIV, SMLL, IBXX e BDRX; roda na tarefa noturna antes do `publicar:cache` e vai no
  `_dados-simulador.cjs` (chave `indices`). Índice que falha mantém a carteira anterior com a data
  dela, e carteira que não soma 100% ou vem com poucos papéis é recusada. **É a carteira de HOJE**:
  a B3 não serve a de data passada por esse caminho, e a tela carimba a data.
- **O setor é resolvido no servidor** (`indicesDeReferencia` no `_simulador.js`): `porTicker` e,
  na falta, o emissor (`setores[prefixo]`). Os cinco índices têm setor em 100% dos papéis desde
  13/11/2026: o `porTicker` leva também os BDR da `SETOR_DOS_BDR` fora da base de preços (50 do
  BDRX, 8,8% do índice). BDR que entrar no BDRX depois aparece como não classificado, com o peso
  dito na nota, até ir para a tabela.
- **Agrupamento por empresa** (`app/js/simulador-benchmark.js`, módulo puro, testado em
  `tests/simulador-benchmark.test.mjs`): mesmo prefixo é a mesma empresa (ON, PN, unit, GOGL34 e
  GOGL35), e `MESMA_EXPOSICAO`, escrita à mão como a `SUCESSOES`, junta holding que é a mesma
  exposição: ITSA no Itaú, GOAU na Gerdau, BRAP na Vale (mais ELET→AXIA e TRPL→ISAE, nomes
  antigos). Ficam de fora de propósito Cosan, Simpar, BB Seguridade e CSN Mineração: juntar
  holding diversificada ou controlada com negócio próprio esconderia uma aposta. **Tudo é medido
  no grupo**, inclusive o setor (o da empresa que dá nome ao grupo) e o active share: por papel,
  ITUB4 na carteira contra ITUB4 + ITSA4 no índice apareceria como aposta sem haver nenhuma.
- **ETF de índice é aberto** (`abrirEtfs`, `ETF_DO_INDICE`): BOVA11, BOVV11, BOVB11, BOVX11 pelo
  IBOV, DIVO11 pelo IDIV, SMAL11 pelo SMLL, BRAX11 pelo IBXX. 10% de BOVA11 é 10% de índice, e
  contado como "empresa fora do índice" viraria aposta. Outro ETF ou FII (terminação 11 sem setor
  da B3) cai em "ETFs e fundos", não em não classificado: na Agressiva de nov/2026 o IVVB11 era 12,5%.
- **Medidas**: active share (metade da soma das diferenças absolutas por grupo), em comum (= 100 −
  active share), fora do índice e índice sem posição. A carteira é reescalada para 100% antes de
  comparar; peso negativo (venda) não entra, como no resto do simulador.
- **Tela**: setores do maior sobrepeso ao maior subpeso com barra divergente (acima em acento,
  abaixo em neutro: sobrepeso não é bom nem ruim, então nada de verde e vermelho); clique no setor
  filtra as empresas. Empresas em "Maiores diferenças" (8 de cada lado, com corte tracejado), "Na
  carteira", "Fora da carteira" (por peso no índice) e "Todas"; cada linha diz do que o peso é
  feito ("carteira ITUB4 10,0 · índice ITUB4 9,3 + ITSA4 3,4"). O "+" põe a empresa do índice na
  carteira com o peso do índice em múltiplo de 0,5. O índice padrão sai do nome da carteira
  (`indicePadrao`: "Dividendos" → IDIV, "BDR" → BDRX), e o seletor fixa outro.
- **BDR**: o benchmark da carteira de BDRs é o S&P 500, cuja composição a B3 não publica. O BDRX é
  o mais perto que há de fonte oficial, e a nota diz isso.
- Medido em 12/11/2026 com as composições de 03/11: Agressiva contra o IBOV com active share de
  58,1% (Financeiro −5,3 pp, Vale −10,1 pp, IVVB11 +12,5 pp); Dividendos contra o IDIV com 42,5%
  (Financeiro −8,9 pp, Utilidade Pública +4,8 pp).
- O catálogo do `GET /api/simular` passou a trazer `subsetor` e `segmento` do emissor: a janela da
  rosca de setores pedia `ficha.subsetor` e nunca recebia. Só quando o setor do papel é o da ficha
  (`niveisDoEmissor`): a XP é Financeiro pela tabela e "Não Classificados" na B3.

### Duas lacunas conhecidas da base do simulador

**BDR entra sem provento.** A fonte de dividendo é o Fundamentus, que cobre ação
brasileira: dos 105 BDR na base de preços, exatamente **um** tem provento
registrado (AURA33, que é BDR de empresa brasileira). Backtest de carteira de
BDR sai, portanto, só com o preço, e o erro não é uniforme: penaliza os
defensivos de yield alto (Chevron, Verizon, J&J) e quase não toca nos de
crescimento. Ao comparar carteira de BDR contra o S&P no simulador, some o yield
de cabeça antes de concluir qualquer coisa.

**Papel líquido o bastante para estudo, ilíquido para posição grande, precisa de
exceção explícita.** `EXCECOES_DE_LIQUIDEZ` em `scripts/simulador-cotahist.mjs`
libera nomes específicos do corte de R$ 100 mil de giro mediano. O corte geral
continua valendo e segue descartando as centenas de papéis para os quais foi
criado; a lista é escrita à mão porque "não cabe 10% da carteira" é diferente de
"não existe", e barrado o papel some do simulador antes mesmo de dar para medir
quanto ele diversifica. Primeiro caso: VERZ34, R$ 67 mil/dia na mediana.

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

**Roda na tarefa noturna desde 10/11/2026**, e por isso o coletor passou a renovar o que a CVM
ainda está mudando: o informe mensal é baixado de novo (no máximo a cada 20 h) até 15 dias depois
do fim do mês, e o cadastro uma vez por semana. Antes todo zip baixado valia para sempre e o de
agosto, baixado em 11/08, congelou a base em 07/08. Download que falha mantém o arquivo anterior,
e perda de mais de 10% dos fundos sai com erro sem gravar.

## Limpeza visual (29/09/2026)

Layout: `.app` prende a linha da grade à altura da janela (`grid-template-rows: minmax(0, 1fr)`,
`100dvh`) e as colunas têm `min-height: 0`. Sem isso o menu lateral, que cresceu com a plataforma
de ações, empurrava a página para 984 px numa janela de 700 e o fim da tela ficava inalcançável
(o `body` não rola). O menu rola dentro dele. No menu, Ações, Busca avançada, Setores e Comparador
viraram um item "Ações" com abas internas (`comAbasDeAcoes` em `app/js/ativo/comum.js`); as rotas
antigas continuam. O rodapé de status da lateral só aparece com problema. Resumo: posições em
Tabela ou Blocos (escolha no localStorage `prisma.resumo.posicoes`, nunca em `store.pref`, que grava
na base compartilhada), a alocação em Rosca (padrão, o dono pediu de volta) ou Mapa, com a legenda
curta (oito maiores e "outros", localStorage `prisma.resumo.alocacao`), e volatilidade e drawdown no
pé do cartão do patrimônio.

## Carteiras privadas (desde 29/09/2026)

Carteira com `privada: true` mora na linha `sx_base` de id `privado:<id do usuário no Supabase
Auth>`, junto com as transações e os textos do relatório dela. `lerBase` junta a linha
compartilhada (`default`) com a do usuário do token; `gravarBase` separa de novo pela flag. O id
vem do token conferido no servidor, nunca do corpo, então não existe pedido que leia a linha de
outra pessoa. Uma flag dentro da linha compartilhada não serviria: todo login recebe a linha
inteira. Consequências: carteira privada não entra nas notícias por carteira (que leem só a
`default`) nem em `scripts/publicar-producao.mjs`. Teste: `tests/carteiras-privadas.test.mjs`.

**Duas travas contra a privada vazar para a compartilhada, as duas aprendidas no mesmo dia.**
A linha privada tem carimbo próprio (`atualizadoEmPrivada`, conferido como o da compartilhada):
aba carregada antes de uma mudança feita por fora recebe 409 em vez de regravar a linha inteira
com a versão dela. E a privacidade é pegajosa: carteira que já está na linha privada só sai dela
com `privada: false` EXPLÍCITO, que é o que o botão do cadeado manda; marca ausente (código velho,
normalização que perdeu o campo) mantém privada. Por isso `store.normalizar` preserva `privada`
booleano dos dois jeitos. Tornar compartilhada e liberar para alguém em Acessos é o caminho para
mostrar uma carteira a um login específico (C1 para o Artur, a proposta para o cliente).

**Carteira de entrada** (`inicial` na regra do login, campo "Ao entrar no site" em Acessos): quem
abre o endereço sem hash cai direto nela, se puder vê-la; link para outra tela continua valendo.
No Resumo, Blocos e Rosca são o padrão; a troca fica no localStorage.

### Ativos fora da B3 na carteira: `CDI` e `BTC` (desde 29/09/2026)

Caixinha CDI e bitcoin direto viram SÉRIE DE PREÇO no `lerHistoricoLocal` (`api/_sinteticos.js`),
então o motor trata os dois como qualquer papel. `CDI` é uma cota base 1,00 em 02/01/2020 que
rende o CDI diário do BC (`cache/simulador-cdi.json`); os dias que o BC ainda não publicou
repetem a última taxa até o último pregão. `BTC` é o fechamento diário em reais
(`npm run cripto`, `cache/cripto.json`), só dias úteis e sem o candle do dia, que ainda
está aberto. **Fonte desde 10/11/2026: Binance, par BTCBRL** (com o espelho
`data-api.binance.vision`), e CoinGecko como reserva (só o último ano, ~0,5% de diferença por ser
média de bolsas). O Mercado Bitcoin, fonte até 30/10/2026, passou a responder HTTP 403 do
Cloudflare a qualquer pedido e ficou por último na lista. **O coletor só ACRESCENTA dias**: o
histórico gravado não é refeito por outra fonte, para trocar de fonte não mexer em rentabilidade
passada; `cripto.json` guarda os `trechos` (fonte e período de cada uma). `--completo` refaz tudo. O cliente não pede cotação ao vivo nem provento desses dois (`FORA_DA_B3` em
`app/js/api.js`) e não os conta como "preço de fechamento". Os dois entram no bundle da carteira
pelo `publicar:cache`, e o `cripto` roda na tarefa noturna. O `cotahist` agora também lê os papéis
das carteiras privadas no Supabase, senão papel que só existe numa privada perdia a série.

### Saldo em conta, opções e placar de operações (desde 29/09/2026, carteira C1)

- **`CAIXA`** é o saldo em conta na corretora: cota fixa de R$ 1,00 (`api/_sinteticos.js`).
  Carteira com `caixaAutomatico: true` gera, no `store`, a contrapartida em CAIXA de cada
  compra, venda e provento (`par` aponta para a transação de origem; editar ou apagar refaz ou
  apaga a contrapartida). Assim compra com o próprio saldo não vira aporte novo. **CAIXA pode
  ficar negativo** (`razao` e `serieDiaria` não travam a venda nele): a corretora deixa comprar
  antes de liquidar, e a C1 passou três dias de junho com R$ 515 mil a descoberto; travar deixava
  o saldo final R$ 515 mil acima do extrato. Venda de CAIXA a preço ZERO é custo (corretagem,
  emolumentos): vira perda, não retirada.
- **Opção no COTAHIST** é TPMERC 070 (call) e 080 (put); o `cotahist.mjs` lê os dois além do 010.
- **Série externa** (`cache/series-externas.json`, `npm run externas`) cobre papel da B3 fora do
  COTAHIST: hoje o LFTS11, do gráfico diário do Yahoo. Roda na tarefa noturna e grava a união com
  o que já existe, então noite de 429 não apaga série. Até 05/10/2026 era cópia manual do site
  antigo da C1 (`carteira-c1`, aposentado nesse dia) e ficou duas semanas parada sem aviso.
- **Tela Operações** (`#/<carteira>/operacoes`, `operacoesDeTrading` no engine): cada VENDA é
  uma operação contra o preço médio da posição, inclusive venda parcial, que é o placar que o
  cliente da C1 já conhece. `rendaFixa` da carteira e o CAIXA ficam fora. Conferido contra o site
  da C1 em 29/09/2026: realizado -R$ 132.829,60, 11 acertos em 17, saldo R$ 455.352,84,
  patrimônio R$ 6.372.256,84, todos iguais. A C1 é carteira privada do asouza
  (`privada-c1`), importada de `carteira-c1/api/_clientes/c1.js`.

### Venda a descoberto (desde 29/10/2026)

Transação `venda` com `descoberto: true` abre ou aumenta posição VENDIDA (quantidade negativa,
preço médio = preço médio de venda). Sem a marca, a venda continua travada na posição existente:
venda maior que a posição é erro de lançamento, não short. A compra sobre posição negativa COBRE
o vendido (`cobre: true`) e realiza `pm × qtd − pago`.

**Modelo de garantia, não de caixa.** O recebido na venda a descoberto é garantia e NÃO entra no
saldo: o vendido vale o seu RESULTADO (`valorMercado = qtd × preço − custo`, com `exposicao` ao
lado), e venda a descoberto, cobertura e o crédito do resultado no saldo (`semFluxo: true`) não
são aporte nem retirada (`semFluxo()` no engine, também na TIR). A primeira versão creditava o
recebido no caixa e a carteira de R$ 100 mil aparecia com R$ 200 mil de caixa contra -R$ 100 mil
de papel: a conta fechava, mas ninguém lê short assim. Com `caixaAutomatico`, o store não gera
contrapartida na venda a descoberto e, na cobertura, credita só o resultado. `store.normalizar`
preserva `descoberto`, `cobre` e `semFluxo`: uma tela aberta com o código antigo apagou a marca
das seis vendas em 29/10/2026 e a carteira virou só caixa (restaurada pelo backup). A alocação do
Resumo mostra o vendido pelo tamanho da exposição, em grupo "(vendido)". **A marca é `aDescoberto`, nunca `vendido`**: a posição do engine já
tem `vendido` (total vendido em reais), e de 29/10 a 04/11/2026 todo papel com venda parcial saía
"(vendido)" na legenda das carteiras da casa. Conferido que as
carteiras existentes dão exatamente os mesmos números. Primeira carteira: `vendida-20261029`.

## Permissões por login (desde 29/09/2026)

`api/_permissoes.js`, linha `sx_base` de id `permissoes` (local: `data/permissoes.json`). Por
e-mail: bloqueado, administrador, carteiras compartilhadas (`'todas'` ou lista de ids), editar,
criar, e as áreas (`carteiras`, `ativo`, `noticias`, `gerador`, `simulador`, `tradeIdeas`, e as
fechadas por padrão `bw`, `guia`, `guiaEditar`, `guiaPublicar`). Quem
não tem regra própria recebe o `padrao`, que começa liberado para o deploy não trancar ninguém.
`asouza@brazilwealth.com.br` é administrador FIXO (`ADMINS_FIXOS`): a tela não o restringe, senão
um clique errado trancaria a única pessoa capaz de destrancar. Tela: `#/acessos`, só admin;
endpoint `/api/data?acao=acessos` (mesma Function, para não criar outra na Vercel).

**O servidor decide, o menu só acompanha.** `lerBase` não entrega carteira que o login não vê
(nem transações nem textos dela) e marca `somenteLeitura` as que ele vê sem editar.
`gravarBase` de quem não é admin parte da base GUARDADA e troca só o que ele pode editar: sem
isso, quem vê três carteiras apagaria as outras ao salvar, e quem só lê desfaria o trabalho de um
editor. Quem vê só algumas e cria uma nova passa a ver a nova (a lista dele é atualizada). Cada
endpoint de área chama `barrarArea` (inclusive `/api/relatorio-sellside`, que antes não pedia
login). Falha ao ler a lista NÃO vira "liberado". Testes em `tests/carteiras-privadas.test.mjs`.

**Ajustes só mostra ações de base inteira para administrador** (02/10/2026): fontes de dados,
benchmarks padrão, backup e a zona de perigo somem para os demais. O servidor já ignorava o
"Apagar tudo" de quem não pode editar (`tests/zona-de-perigo.test.mjs`), mas um login de leitura
via o botão na tela.

**Donut da alocação (visual novo; na tela o nome é "Donut", no código `rosca`, e é o padrão)**:
oito cores de setor cheias (`--setor-1` a `8`), e cada papel do setor ganha uma variação por
posição (`DEGRAUS_DA_FATIA`: matiz até 24 graus para cada lado e luminosidade alternada, via
`oklch(from ...)`, com mistura à superfície como reserva). Pelo peso relativo, papéis de peso
parecido saíam com a mesma cor. O setor vem de `/api/ativo?setoresDe=T1,T2`, que pede login mas
NÃO a área de ações: login que só vê uma carteira ficava sem setor nenhum e a rosca saía toda
grafite (era a causa do "cinza" na C1 vista pelo login do cliente). Todo setor leva cor, inclusive
"Outros" e "Caixa"; a lista ao lado é por peso, as fatias seguem agrupadas por setor. Opção herda o setor do papel de origem e ETF sem setor vira "ETFs".

## Agenda (cartão da Início e #/agenda, fontes oficiais desde 11/11/2026)

`scripts/agenda.mjs` monta a agenda e `scripts/agenda-fontes.mjs` tem os leitores (puros, testados
em `tests/agenda.test.mjs` com trechos salvos em `tests/fixtures/agenda/`). Roda na tarefa noturna;
a BUSCA nas fontes é semanal (mais de 6 dias ou segunda-feira; `--forcar` busca agora), o pacote
`api/_agenda-dados.js` (em `GERADOS`) é refeito toda noite com 6 semanas até a corrente e 4 à
frente. Batimento `saude:agenda`, log em `~/Library/Logs/prisma-agenda.log`.

- **Fontes:** IBGE (API do calendário, horário em UTC), BCB (os `.ics` oficiais de
  `bcb.gov.br/acessoinformacao/calendariobc_ics`: reuniões e atas do Copom, Focus, IBC-Br), Fed (HTML
  do fomccalendars; ata sem data publicada = decisão + 21 dias, marcada `estimado`), BEA (`.ics`),
  Jackson Hole fixo. **O bls.gov recusa robô (403)** e aqui não se finge navegador: CPI, PPI e payroll
  vêm do calendário de divulgações do FRED, em horário CENTRAL. Investing.com não entra (403 e termos).
- **Balanços: Calendário de Eventos Corporativos da CVM** (dataset IPE, um PDF por companhia no
  formulário do Empresas.NET, lido pelo `agenda-pdf.swift`). O calendário do ano costuma ser entregue
  em DEZEMBRO do ano anterior (Itaú, Ambev, B3): sem o zip do ano anterior, 60 das 186 empresas
  ficavam de fora. O PDFKit parte palavras ("Inform ações T rim estrais"): rótulo é procurado sem
  espaço. É a data PROGRAMADA (às vezes o prazo); o horário vem do PDF do Research. Cobertura: ações e
  units com liquidez de R$ 1 mi/dia e os papéis das carteiras da casa. Só documento novo é baixado
  (`dados/agenda/fontes/cvm.json`). Nome de exibição pela tabela `NOME_DE` (o pregão da B3 é
  "BRASIL", "TELEF BRASIL").
- **Balanços lá fora: calendário de resultados da Nasdaq** (desde 24/11/2026, pedido do dono: "no calendário também
  era pra ter os balanços lá fora"; `lerNasdaqBalancos` no agenda-fontes.mjs, fonte `nasdaq` no agenda.mjs):
  `api.nasdaq.com/api/calendar/earnings?date=AAAA-MM-DD`, um pedido por dia útil da janela. Só as companhias com BDR de
  liquidez de R$ 1 mi/dia (`coberturaLaFora`: o `tickerEua` de cache/bdrs-sec.json, 75 em 24/11/2026), com o BDR como
  `ticker` (logo, página e o "Próximo balanço" da página do BDR), o código de lá em `us`, `pais: 'US'`, a hora de Nova
  York (`time-pre-market` antes da abertura, `time-after-hours` após o fechamento) e o trimestre fiscal de lá
  (`periodo`: "trimestre até out/26"). A Nasdaq só tem as datas já marcadas (umas 3 a 4 semanas à frente) e, depois do
  dia, devolve sem horário. **É buscada TODA noite** (as companhias confirmam as datas ao longo da semana), fora da
  busca semanal: só ela, sem trocar o `buscadoEm` (senão a semanal seria pulada), com `parcialEm`;
  `node scripts/agenda.mjs --fonte=nasdaq` faz isso na hora. Metade dos dias sem resposta é Nasdaq fora do ar: fica a
  busca anterior. As companhias lá fora entram na lista de empresas do `juntarSemana`, então o balanço delas no PDF do
  Research junta com o da Nasdaq. No site: a linha "Balanços · EUA" do cartão da agenda e a lista da página Mercado; a
  arte da abertura continua só com os daqui.
- **PDF do Research é complemento:** junta sem repetir (indicador pela chave e dia; balanço pela
  empresa na SEMANA, e o do PDF vence). Fonte que falha mantém a busca anterior; sem nenhuma, Copom,
  FOMC e Focus têm reserva (tabela 2026-2027 e a regra de segunda às 8h25).
- **Tela `#/agenda`** (`app/js/views/agenda.js`, `app/css/agenda.css`, prefixo `ag-`, tokens do
  bento): semana em colunas, setas entre as semanas do pacote, hoje marcado. Item "Agenda" da área
  Hoje; mesmo acesso da Início. `/api/data?acao=agenda&semana=AAAA-MM-DD|atual`.

## Guia de Ações (#/guia, em produção desde 10/11/2026)

A cobertura mensal da casa: tabela montada do universo de ações (preço, consenso, indicadores) com
a parte manual da equipe por cima (recomendação, alvo próprio, nota interna, conferida). Servidor em
`api/_guia.js`, entrando por `/api/data?acao=guia|guia-casas|guia-editar|guia-publicar` (mesma
Function; o `server.js` aceita também `/api/guia*`). Tela `app/js/views/guia.js`, regras puras em
`app/js/guia-regras.js`, PDF no navegador por `app/js/guia-pdf.js` + `imprimirPaginas` (A4 deitado).
Testes: `tests/guia.test.mjs`.

- **Onde mora:** `guia:rascunho` no sx_base, gravado condicionado ao carimbo lido (PATCH
  `atualizado_em=eq.<lido>`; a primeira gravação é POST SEM merge, então criação concorrente leva
  409). Se outra sessão gravou no meio, `editar` relê e reaplica as operações (até 3 vezes) antes de
  devolver 409: cada operação é "passe a ser X", então ninguém desfaz o outro. Edição publicada é
  `guia:edicao:<AAAA-MM>` (ou `-rN`, revisão da última, na sequência) e **só se insere**: POST sem
  `merge-duplicates`, id repetido é 409 do banco, e não existe caminho de PATCH ou DELETE. Sem
  Supabase (local), `data/guia.json` e `data/guia-edicoes/` (fora do git); na Vercel sem Supabase, 503.
- **Universo em produção** vem do pacote `api/_ativo-universo.js` (o mesmo da área de ações, na lista
  `GERADOS` do deploy); local, `cache/universo.json`. Alvos por casa (`guia-casas`) usam
  `consultarAtivo`, que em produção lê o acervo `research:acervo` do Supabase.
- **Cobertura**: listas fixas por setor (`LISTA_FIXA`) e, nos demais, a regra automática (liquidez,
  duas casas com alvo, R$ 1 bi de valor de mercado). Para tirar um papel, ele sai da lista fixa e entra
  em `FORA_DA_COBERTURA`, que barra a regra: a Itaúsa (ITSA4) saiu de Bancos em 18/11/2026, pedido do
  dono, e só pela lista voltaria como "Holdings Diversificadas" com a segunda casa com alvo.
- **Três áreas, todas fechadas por padrão** (`api/_permissoes.js`): `guia` vê as edições publicadas
  (sem nota interna, sem registro e sem e-mail de quem editou); `guiaEditar` lê e edita o rascunho;
  `guiaPublicar` congela a edição (e lê o rascunho, sem editar se não tiver `guiaEditar`).
  Administrador e o dono têm as três. `abas.guia` liga para quem tem qualquer uma. Quem só lê e abre
  `#/guia` recebe a última edição publicada (404 `semEdicao` enquanto não houver nenhuma).
- **`por` do registro e do alvo é o e-mail do token**, nunca o corpo do pedido.
- `_casca.js` importa `./_guia.js` com texto fixo: é o que leva o módulo (e acervo, preços e universo)
  para o bundle do `/api/data`. Import com nome em variável não é seguido pelo empacotador.

### Guia de BDRs (#/guia-bdrs, desde 13/11/2026)

Item "Guia de BDRs" logo abaixo do Guia de Ações no menu Estudo. É o MESMO código com outro livro
(`LIVROS` em `api/_guia.js`, na tela `app/js/views/guia.js` e `DOC` no `guia-pdf.js`): rascunho
`guia-bdrs:rascunho`, edições `guia-bdrs:edicao:<AAAA-MM>` (local: `data/guia-bdrs.json` e
`data/guia-bdrs-edicoes/`), ações `guia-bdrs`, `guia-bdrs-casas`, `guia-bdrs-editar` e
`guia-bdrs-publicar` pelo `/api/data`. As permissões são as três áreas do Guia de Ações: quem cuida
de um cuida do outro. Testes no fim de `tests/guia.test.mjs`.

- **Cobertura: todo BDR com página no site** (desde 25/11/2026, pedido do dono: "incluir os BDRs importantes que
  não estão lá"): `tipo` bdr no universo com volume médio de 2 meses de R$ 200 mil por dia (`LIQUIDEZ_DO_SITE`, que
  passou a morar em `app/js/site-regras.js` porque `scripts/` não sobe no deploy; `scripts/_site-regras.mjs` só
  reexporta). Fora os que o Guia de Ações já cobre (XPBR31, ROXO34, AURA33, INBR34: `noGuiaDeAcoes`), para a mesma
  empresa não ter duas recomendações. Em 25/11/2026: 122 linhas, 72 novas (Disney, Mastercard, Walmart, J&J, SpaceX,
  Anthropic...), que entram sem recomendação até a equipe preencher; o site só conta e mostra linha com recomendação
  ou alvo (`guiaPor` no site-dados). Até então era a lista fixa dos 50 mais negociados em 12/11/2026, fixa para a
  cobertura não mudar no meio do mês com recomendação dada. Essa garantia agora é `temPosicao`: BDR com
  recomendação, alvo ou nota no rascunho fica no guia mesmo com o volume abaixo do piso. Por isso `L.linhas` recebe
  o rascunho inteiro, não só a `config`.
- **Fora por decisão do dono** (`FORA_DO_GUIA_DE_BDRS`, 25/11/2026, olhando a lista automática: "aqui não precisa"):
  ServiceNow, Cadence, Synopsys, Datadog, Zscaler, Okta, Akamai, Rapid7, Fortinet, Cloudflare, Snowflake, Eve, United
  Airlines, Vertiv, Eaton, RTX, Corning, Nokia, NetApp, Applied Digital, Rigetti, Amphenol, Santander (BCSA34), FMC
  e, numa segunda leva, Baidu, Ternium, Freeport, MP Materials, Newmont, Sigma Lithium e American Express.
  Vence o piso e a posição gravada: Datadog, Fortinet, Cloudflare e Freeport tinham recomendação e saíram com ela
  (91 linhas no guia). No histórico das recomendações (`site-recomendacoes.mjs`), papel que sai do guia ou fica sem
  recomendação ganha `fim` na última entrada (`encerrar`), nos dois guias; antes seguia "vigente" para sempre.
- **Faixas e código lá fora escritos à mão** (`BDRS_POR_FAIXA`, 17 faixas, todos os BDRs do universo de 25/11/2026):
  a B3 não classifica BDR. BDR novo que passar do piso entra sozinho, com a faixa pelo setor do universo
  (`FAIXA_DO_SETOR`) e o código lá fora do balanço (`fonteBalanco.tickerLaFora`), até ganhar a linha na tabela.
- **Colunas: preço, volume, 1 mês, no ano, 12 meses, volatilidade e distância da máxima**, todas da
  B3 e em reais (o desempenho carrega o câmbio). Sem valor de mercado, lucro e múltiplos: para BDR a
  B3 descreve o programa, não a companhia lá fora. Nenhum indicador aceita valor digitado
  (`CAMPOS_MANUAIS_BDRS` vazio): múltiplo da empresa lá fora digitado sem fonte envelheceria calado.
- Alvo é por BDR, em reais. Quase nenhum tem casa com alvo em reais no acervo (a JBSS32 tem): o
  normal é o alvo próprio da equipe.

## FIIs do site (#/fii e #/fii/<TICKER>, desde 24/11/2026)

Pedido do dono: "crie também uma sessão completa de FIIs. Com análise. Como tem em ações, como funds explorer".
`scripts/fii-dados.mjs` (`npm run fii:dados`, na tarefa da noite depois do consolidador) grava `historico/fii/lista.json`
e um arquivo por fundo; `research/fii.js` e `fii.css` (prefixo `fii-`) desenham a lista (tipos, segmentos, destaques e
a tabela que ordena) e a página de cada fundo (cotação com e sem os rendimentos, Raio-X, rendimentos mês a mês, P/VP
e VP mês a mês, cotistas, composição do ativo, imóveis, cadastro e os parecidos). Ganchos no app.js iguais aos do ETF:
`VIEWS.fii`, a página na lista e o grupo "FIIs" na busca (o código inteiro ou "fii" sobem o grupo).

- **Quem entra:** os FIIs (BDI 12) com série de preço no site, os que giram uns R$ 100 mil por dia na mediana do ano
  (144 em 24/11/2026; conferido no COTAHIST de 2026, nenhum acima disso fica de fora). Fiagro e FI-Infra, depois.
- **Fontes:** preço, giro e velas do site (COTAHIST); rendimentos do `historico/consolidador.json` (os da Minha
  Carteira, já na escala de hoje); o fundo pelos informes da CVM em `cache/cvm_fii_mensal_<ano>.zip` (desde 2016) e
  `cache/cvm_fii_trimestral_<ano>.zip` (o ano e o anterior), o corrente rebaixado com mais de 20 horas. Os arquivos
  antigos chamam a coluna de `CNPJ_Fundo` e os de depois da Resolução 175 de `CNPJ_Fundo_Classe`: `lerCsvCvm` junta.
  Vale a maior `Versao` de cada CNPJ e mês; `Data_Referencia` é o primeiro dia do mês do informe. Percentuais, vacância
  e fatia da receita vêm em fração (a receita, em alguns fundos, em percentual: `normalizarReceitas`).
- **Código -> CNPJ:** o ISIN do COTAHIST contra o do informe; sem ele, o prefixo `BR<código>CTF` com um CNPJ só (série
  do ISIN trocada numa emissão); sem os dois, `CNPJ_A_MAO` (fundo que trocou de código e a CVM tem o ISIN antigo:
  PMLL11 era MALL11, PCIP11 era CVBI11, PSEC11 era RVBI11, TVRI11 era BBPO11). **A CVM tem ISIN declarado por dois
  fundos** (o TRXF11 e um fundo novo com VP de R$ 0,75; o HSAF11 e um fundo de balcão; o KISU11): `escolherPeloPreco`
  fica com o VP mais perto do preço, e só entre 0,05 e 5 vezes. Nunca por nome parecido.
- **Tipo pela composição do ativo**, não pelo segmento declarado: 100 dos 134 declaravam "Multicategoria" ou "Outros" e
  o MXRF11, de recebíveis, "Logística". Tijolo, papel ou fundo de fundos com 60% do investido; senão híbrido; tijolo
  com metade dos imóveis em terreno, obra ou venda é desenvolvimento. Segmento do tijolo: `SEGMENTO_A_MAO` (20 fundos,
  cada um conferido pelos imóveis do trimestral), o declarado específico, o nome dos imóveis com 70% da área, senão
  "Multissegmento". O nome do imóvel é muitas vezes cidade ou inquilino ("Ribeirão Preto", "Sam's Club"), por isso a
  tabela; o setor do inquilino no informe vem quase todo como "Setor1"/"SetorN" e não serve.
- **P/VP:** o do mês é o fechamento BRUTO do fim do mês (`cache/historico-precos.json`) sobre o VP do informe, os dois
  na cota da época; o de hoje leva o VP à escala de hoje pelo fator da série. O gráfico do VP usa `vpAj` (escala de
  hoje): o 1 para 10 da HGLG11 em 2018 aparecia como queda de R$ 1.100 para R$ 110. Fundo com P/VP de 0,09 a 0,3
  (HCTR11, DEVA11, URPR11, CACR11, TGAR11) é preço de crise, não erro: o VP segue em R$ 90 a 107 mês a mês.
- **"Com rendimentos" é só o que caiu na janela, e só onde o histórico cobre** (24/11/2026): (cota do fim + pagamentos
  com data com do primeiro pregão, inclusive, ao último, exclusive) / cota do começo, sem reinvestir. A primeira versão
  (d651bc1) dividia uma série base 1, que conta o rendimento sobre a cota do começo da SÉRIE, não da janela. Restituição
  de capital entra: é dinheiro devolvido e sai do preço (TMPS11 devolveu R$ 12,50 em abril e caiu R$ 12,18 no pregão
  seguinte; sem ela, −6% em 12 meses no lugar de +18%). O histórico de rendimentos do consolidador começa em
  `consolidador.desde` (03/11/2023, `rendDesde` na lista): janela que começa antes fica sem a linha (somar parte mostraria
  menos do que o cotista teve) e o gráfico de rendimentos começa no primeiro mês INTEIRO (dez/23). Fora do consolidador
  (CACR11, MFII11 e VIUR11 por salto de preço sem evento, VPPR11 sem rendimentos na fonte): sem o botão e "sem dado de
  rendimentos", nunca zero. A mesma conta no gerador (`recebidosEntre`, o `ret12Total` da lista) e na página
  (`rendimentosAcumulados`, `retornoTotal`), com teste. DY e P/VP do topo são os do fechamento, os do Raio-X e da lista.
- **Análise é fato, nunca compra ou venda** (a The Link Research não cobre FIIs): o Raio-X compara o fundo com o
  segmento (cinco ou mais) ou o tipo, em renda, regularidade, preço e patrimônio, imóveis, dívida e tamanho, e a régua
  é neutra (`.fii-raiox .regua-trilho`): a do site é verde a vermelha, herdada do Sistema de valor. A NTN-B de 10 anos
  (`cache/valor-mercado.json`) entra como comparação, com a ressalva de que o rendimento do fundo não tem correção
  garantida.
- **Conferido em 24/11/2026 contra o Funds Explorer**: HGLG11 (DY 9,58% e P/VP 0,85 nos dois), MXRF11 (14,30%; 0,91 e
  0,90) e HFOF11 (13,8%; 0,70 e 0,68). O VP deles fica 1% a 3% acima: usam um mês mais novo que o arquivo aberto da
  CVM, que em 24/11 ia até outubro.
- Pendências: histórico de preço dos que trocaram de código começa no código novo (falta a sucessão no `_sucessoes.mjs`
  e na série longa); Fiagro, FI-Infra, IFIX, comparador e os comunicados da FundosNet na página (hoje é o link).
- Testes: `tests/fii-dados.test.mjs`.

## Site público: Prisma by The Link Research (/research/, desde 13/11/2026)

`gtf-prisma.vercel.app/research/`: o research da casa para o público, com a cara de TradeMap,
Status Invest e Investidor10 e a marca The Link Research. Mora na pasta `research/` (HTML, CSS e JS
puros, sem build, como o resto) e não toca no Prisma interno. Liberado por enquanto (pedido do dono):
não há cobrança, e o controle "Ver como: Visitante | Investidor | Black" mostra os lados. **Desde 26/11/2026 o
"Ver como" é só de administrador logado** (ver "Painel de usuários do site"): para os demais a barra não aparece e
o site abre como ele é (Black, com a cobrança desligada), ignorando `?ver=` e `prisma.site.ver`. A trava de assinante é
só visual: tudo que está em `research/dados.js` é público. `noindex` até o dono decidir.

- **Endereço público: `prismabythelink.vercel.app`** (16/11/2026, escolha do dono; o
  `gtf-prisma.vercel.app/research/` continua valendo). É domínio do mesmo projeto na Vercel, e a raiz
  desse host serve `research/index.html` por `routes` com `has` de host no `vercel.json`; `/research/`
  nesse host volta para `/` (308), porque o dono não quer o `/research/` na barra. `rewrites` não serve:
  o `index.html` do Prisma interno na raiz passa na frente dele. **`routes` não convive com `rewrites`,
  `redirects`, `headers`, `cleanUrls` nem `trailingSlash`**: a Vercel recusa o deploy inteiro (e a
  rotina da noite para). Precisou de cabeçalho ou redirecionamento, escreva como mais uma entrada de
  `routes`.
- **Tema: o do aparelho, até a pessoa escolher** (23/11/2026, pedido do dono). O botão da lua some abaixo
  de 640 px e o site não lia `prefers-color-scheme`: no celular ninguém via o escuro. Ordem (script no
  `<head>` do `index.html`): `?tema=escuro|claro` no link, a escolha do botão (`prisma.site.tema`,
  "escuro" ou "claro") e o aparelho. Com a página aberta, `seguirAparelho` (app.js) acompanha a troca do
  aparelho e refaz a página, porque os gráficos leem as cores ao desenhar; com um campo em foco só o CSS
  troca. No escuro o cobalto clareia (#7c97ff): texto sobre ele é #050608, nunca branco (2,7:1), como em
  `.btn-cobalto`, `.pill-pro`, `.conta`, `.hp-data.hoje`, `.msg-usuario` e `.mp-rf-rf`. Para conferir: o
  painel do Claude escondido pausa a página e não dispara a troca; uma cópia do `webkit-ler` com
  `webView.appearance = NSAppearance(named: .darkAqua)` dispara.
- **Faixas do gráfico de linha (`G.linha`, `faixas[].dica`): o porquê vai na dica do mês** (23/11/2026).
  A área de captura fica por cima dos retângulos, e o `<title>` deles nunca aparecia; no mês sem número
  (P/L do Ibovespa em 2016) a dica mostrava só a data e caía sobre o eixo. A largura da dica é medida
  para não passar da borda do gráfico.
- **O Sistema de valor no site é leitura, não recomendação** (16/11/2026, pedido do dono: "diz que é
  compra, e no mesmo lugar diz que é armadilha.. o cliente vai endoidar"). A única recomendação do
  site é a do Guia (Compra, Neutro, Venda, no selo cheio `.rec`). O Sistema aparece como fato, num
  selo de contorno com ponto de cor (`.chip-v`): Desconto confirmado, Depende do juro, Lucro piorando
  (âmbar, não o vermelho da venda) e Sem desconto (`VER` no `app.js`). E o site mostra o CÁLCULO do
  Sistema (`sugerido`), não o veredito que a equipe grava por cima na tela `#/valor`: o do estudo de
  12/11 dizia armadilha em ações que o Guia recomenda comprar (LREN3, MDNE3, LAVV3, RIAA3), e o
  título "lucro piorando" saía ao lado de "o lucro subiu 28%". Contagem das abas pelo mesmo
  `sugerido` (`resumoPublico` no `site-dados.mjs`). Armadilha sem trimestre ruim (revisão, leitura
  dos relatórios) diz "a expectativa para o lucro à frente piorou", sem citar casa.
- **Minha Carteira, o consolidador** (era "Meu Prisma" até 17/11/2026, quando o dono pediu o nome novo;
  pedidos de 16/11/2026: "cadastrar seus preços médios e acompanhar ela no dia a dia... uma feature do
  research" e, sobre a primeira versão, "tá simples de forma exagerada... tem que ficar algo completo, meio
  como é o design nas carteiras internas do prisma"). `research/meu-prisma.js` e `.css` (os arquivos, as
  chaves `prisma.site.meu-prisma*` do navegador, a tabela `meu_prisma_carteiras` e a rota de configuração
  continuam com o nome antigo: trocar apagaria a carteira de quem já usa), rota `#/minha-carteira`, e o
  `#/meu-prisma` antigo redireciona (`rotear` no app.js). **Liberado para todos em 16/11/2026** (pedido do
  dono: só aparecia no navegador dele, nem no celular nem em janela anônima). Antes ficava atrás de `?beta=1`
  (chave por navegador em `prisma.site.beta`); `MEU_PRISMA_ABERTO = false` no app.js volta a esconder e a
  chave volta a valer. No celular o item vem logo depois de Mercado (a barra rola de lado e, antes de Planos,
  ficava fora da tela), e a barra rola até o item da página aberta. O site segue igual se o arquivo não vier.
  - **Estrutura das carteiras internas, visual do site:** Resumo (patrimônio, período, TIR, proventos em
    12 meses, resultado, dia; evolução do patrimônio; posições com a recomendação e o alvo da equipe e a
    leitura do Sistema; alocação; prisma da carteira; agenda; encerradas), Rentabilidade (acumulada contra
    CDI, Ibovespa, IDIV, small caps e S&P em reais; indicadores; mês a mês; drawdown; retorno por ativo),
    Proventos, Operações e Lançamentos, com período (Completo, 3M, 6M, 1A, No ano).
  - **A conta é a do Prisma interno:** `app/js/engine.js` e `app/js/metrics.js` entram por `import()`
    dinâmico (são módulos sem dependência, servidos em produção). O `meu-prisma.js` é só o adaptador: NÃO
    mude a assinatura dessas funções sem conferir o site. Conferido contra a carteira Dividendos da casa:
    retorno 16,17% x 16,14% e TIR 10,74% x 10,71% na tela interna.
  - **Regras do adaptador:** (1) escala de hoje: a série do pacote já vem ajustada, a compra antiga vai para
    ela pelo `ev` de cada empresa ([data-limite, fator, descrição], `ajustesDoPapel` no `site-dados.mjs`), e o
    motor nunca recebe lançamento de evento; (2) posição inicial = o que a pessoa TINHA na data, quantidade e
    preço médio daquele dia (data padrão: hoje), levada à escala de hoje pelo `ev` como qualquer lançamento;
    preço médio e resultado pelo preço dela, rentabilidade e TIR pelo fechamento do dia (pelo preço médio, o
    motor contaria anos de ganho como um dia); compras e vendas depois dela somam, então "o que tenho hoje" é
    a posição inicial com a data de hoje; (3) proventos saem do `pv`
    ([data-com, valor na escala de hoje, pagamento, natureza]), pela quantidade no FIM da data-com (regra
    da B3; a casa usa o começo do dia porque rebalanceia no fechamento), lançados na data-com como a casa, e
    o que não foi pago aparece como a receber; JCP LÍQUIDO do IR na fonte, 15% até 2025 e 17,5% desde
    1º/01/2026 (LC 224/2025, art. 8º; estimado pela data-com), também na rentabilidade, então a paridade com a
    casa (que lança bruto) é a da conta com JCP bruto; (4) datas a partir de
    `P.datas[0]`; (5) o livro inteiro é conferido (`conferirLivro`) ao lançar, editar, excluir e restaurar:
    posição inicial antes de tudo e nenhuma venda além do que a carteira tinha. O `prov` da tela não serve:
    guarda os 12 últimos, um ano num pagador mensal. O gráfico começa no dia do primeiro lançamento, mesmo
    com poucos pregões: nada de rentabilidade de antes da carteira existir (a "carteira de hoje no passado"
    foi retirada em 16/11/2026 a pedido do dono).
  - **Data estimada (17/11/2026, pedido do dono: "se não tiver colocado uma data em específico, deixe
    automaticamente a última data que aquele ativo atingiu aquele preço, como o de entrada, pra pelo menos
    criar algum gráfico, deixando um aviso"):** na posição inicial a data é opcional. Em branco,
    `estimarData` põe a posição no último pregão em que o fechamento cruzou o preço médio (ou fechou nele),
    antes das compras e vendas do papel; sem cruzamento desde o começo do histórico, no fechamento mais perto
    do PM, e a mensagem diz isso. O lançamento leva `est: 1` e os números dele são os da corretora agora, na
    escala de hoje: `fatorDo` não aplica o `ev` a ele (aplicar dobraria o ajuste de um desdobramento depois
    da data). Aviso no Resumo ("Data de entrada estimada"), "data estimada" na posição e "≈" na aba
    Lançamentos; na edição a data volta em branco (estima de novo pelo PM) ou recebe a real, que tira o `est`.
  - **Editar posições (mesmo pedido: "excluir, mudar a ordem delas"):** botão no cartão de posições. Setas
    sobem e descem (a ordem fica em `ordem`, os códigos, guardada e sincronizada com a carteira; sem ela, por
    valor; "Ordem por valor" desfaz), ✎ abre a posição inicial (quando o papel só tem ela) ou a aba
    Lançamentos só com o papel (`filtroLanc`), × exclui todos os lançamentos do papel, com confirmação.
  - **Guarda:** `localStorage` (`prisma.site.meu-prisma`), versão 2 = `lancamentos` (inicial, compra,
    venda), `nome` e `ordem`; a versão 1 (`movimentos` saldo/compra/venda) é convertida na leitura, e a carteira que
    uma página v1 em cache pôs de lado na chave `.ilegivel` volta sozinha. Cópia em arquivo.
  - **Conta (login com Google, 16/11/2026):** projeto Supabase `meu-prisma` (ref `ysodezqxggapbhorovwn`, São
    Paulo), SEPARADO do da casa para nenhuma conta do público chegar perto de carteira de cliente. Uma linha
    por pessoa em `public.meu_prisma_carteiras` (`user_id` = `auth.uid()`, `dados` jsonb, `atualizado_em`),
    RLS com as políticas "dono le/cria/altera/apaga". Site URL `https://prismabythelink.vercel.app`, Redirect
    URLs `https://prismabythelink.vercel.app/**` e `http://localhost:5173/**`. Fluxo PKCE sem SDK
    (`entrar`, `trocarCodigo`, `sessaoValida` no `meu-prisma.js`); o cabeçalho `apikey` leva a chave pública
    e o `Authorization` só o token da pessoa, o que serve tanto à `sb_publishable_` quanto à `anon` antiga.
    Ao entrar, carteira do navegador diferente da conta pergunta qual vale; depois, cada gravação sobe.
    - **Google:** projeto "Prisma by The Link" (`prisma-by-the-link`) no Google Cloud da conta pessoal do
      dono, cliente OAuth "Meu Prisma (Supabase)" (aplicativo da Web; origem o site; redirecionamento
      `https://ysodezqxggapbhorovwn.supabase.co/auth/v1/callback`). A tela de consentimento está **em teste**:
      só os usuários de teste de Público-alvo entram (hoje só o dono). A chave secreta só aparece ao criar;
      perdida, "Adicionar chave secreta" no cliente e colar no Supabase (Authentication, Sign In / Providers,
      Google). O Google mostra o domínio `supabase.co` na tela de login; trocar pelo do site exige domínio
      próprio no Supabase (pago) ou o botão do Google no próprio site com `grant_type=id_token`.
    - **Vercel:** `MEUPRISMA_SUPABASE_URL` e `MEUPRISMA_SUPABASE_ANON` (a chave pública; quem cadastra é o
      dono, pelo `vercel env add`), lidas por `api/meu-prisma-config.js`. Sem as duas a página fica sem login
      e guarda só no navegador. Variável nova só vale a partir do deploy seguinte. A rota entrega a chave a
      qualquer visitante, então só sai `sb_publishable_` ou JWT de papel `anon`: a secreta ou a `service_role`
      colada por engano passaria por cima do RLS; aí a página fica sem login e a rota responde `semLogin`.
    - **Login aberto a todos desde 26/11/2026** (o app do Google foi publicado; pedido do dono). De 17 a 26/11 ele
      esteve em teste: só quem abriu a página uma vez com `?login=1` (chave `prisma.site.meu-prisma.login-teste`;
      `?login=0` desliga) recebia a configuração (`?teste=1`). Hoje é o padrão do código, sem variável;
      `MEUPRISMA_LOGIN_ABERTO=0` na Vercel volta ao modo de teste (a configuração e o `login` de
      `/api/assinatura?acao=config` só saem com `?teste=1`).
  - **Importação (17/11/2026, pedido do dono: "com conexões com open finance talvez, corretoras, b3...
    deixe completo")**, botão Importar: `research/importar.js` (módulo puro, `import()` na hora, testes em
    `tests/importar-carteira.test.mjs` com arquivos fictícios montados no próprio teste). Lê no navegador,
    sem enviar nada: o extrato da Área do Investidor da B3 em Excel (Negociação, Posição e Movimentação, de
    todas as corretoras), a Posição Consolidada da XP (quantidade e preço médio de renda variável) e planilhas
    (Status Invest, Investidor10, Kinvo, a do `lancar.mjs`), em .xlsx (zip lido pelo diretório central e
    inflado com `DecompressionStream`, a leitura do `api/_planilha.js` no navegador) ou CSV/texto colado.
    Caminho: arquivo → linhas normalizadas → plano por papel → conferência na tela → aplicar → desfazer
    (`prisma.site.meu-prisma.antes-importacao` guarda a carteira de antes).
    - **Conexão automática não existe sem contrato**: a B3 licencia as APIs da Área Logada do Investidor a
      empresas (contrato, certificado, autorização de cada investidor) e o Open Finance de investimentos vem
      por agregador autorizado (Pluggy, Belvo), pago. Decisão do dono. Nunca pedir a senha da B3 do
      investidor (há serviços que fazem login com CPF, senha e 2FA no lugar dele: não é o caminho).
    - **Negócio vira lançamento; evento e provento não** (o `ev` e o `pv` do pacote já aplicam: lançar de
      novo contaria duas vezes). Na Movimentação, "Transferência - Liquidação" é o mesmo negócio na liquidação;
      ela só explica diferenças na conferência (bonificação, subscrição, transferência).
    - **Antes da janela do site** (P.datas[0]): os negócios viram uma posição inicial no primeiro pregão dela,
      com a quantidade e o custo médio acumulados (taxas no custo), na escala do dia. Por isso o `ev` do
      pacote leva TODOS os eventos da base (site-dados) e o do consolidador os desde 2018: a conta depende
      dos eventos entre o negócio e a janela.
    - **Conferência por papel contra a posição da B3** (até a data dela, que vem do nome do arquivo):
      venda além do que havia põe o papel em quarentena (não entra); soma diferente da posição, o padrão é
      não importar (a pessoa pode importar assim mesmo ou entrar só com a posição, com o preço médio que
      digitar); sobra de menos de uma ação é a fração de bonificação ou grupamento que a B3 vende em leilão
      (entra, com aviso). Papel só na posição pede o preço médio (o da XP vem preenchido) e entra como
      posição com data estimada, a mesma regra da posição inicial sem data.
    - **Nada duplica**: cada negócio conta pelo número de vezes que já está na carteira (dois iguais no mesmo
      dia valem), e o mesmo negócio em dois arquivos (extratos sobrepostos) conta uma vez. Papel que já
      tinha lançamento digitado: com a posição da B3 batendo, o padrão é trocar pelos do arquivo; sem ela,
      manter.
    - **Códigos**: fracionário (PETR4F) é o papel; código antigo de troca de nome sem relação de troca vem
      da `SUCESSOES` invertida (`CODIGO_DE_HOJE`; o teste confere que as duas batem); opção, termo, futuro,
      direito de subscrição, Tesouro e renda fixa nos negócios ficam de fora, listados com o motivo (o Tesouro
      e a renda fixa da Posição entram como aplicação, pelo item da importação de renda fixa abaixo).
    - Os lançamentos importados guardam `orig` (b3, xp, planilha) e `inst` (a corretora); a carteira guarda
      `custodia` (a última posição da B3 por corretora), que dá o cartão "Por corretora" do Resumo, ao lado
      do "Por classe". Carteira com `v` acima de `VERSAO` (gravada por versão mais nova) não é lida nem
      sobrescrita, nem no navegador nem na conta.
  - **Metas e aporte (17/11/2026)**, aba própria: meta de cada papel em % (`cart.metas`), distância de hoje,
    por classe, e quanto comprar de cada um com o próximo aporte (`research/carteira-metas.js`, testes em
    `tests/carteira-metas.test.mjs`): só compra, em quantidade inteira, primeiro para quem está abaixo da meta
    e o troco uma a uma; ou rebalanceamento com vendas. Metas que não somam 100 são lidas na proporção.
  - **Imposto de renda (17/11/2026)**, aba própria (`research/carteira-ir.js`, testes em
    `tests/carteira-ir.test.mjs`, cada número conferido à mão). Regras de 2026, conferidas em 17/11/2026 (a
    MP 1303/2025 caiu sem votação; nada mudou na renda variável): ações 15% com isenção no mês de vendas de
    ações até R$ 20 mil (units entram como ações; a soma inclui o day trade, leitura conservadora); ETF
    (Cosit 145/2021) e BDR (Cosit 39/2022) 15% sem isenção; FII e Fiagro 20%; day trade 20%; prejuízo
    compensa o do mesmo grupo nos meses seguintes, inclusive o de mês isento (leitura da IN RFB 1.585/2015);
    IRRF estimado (0,005% das vendas comuns, 1% do lucro do day trade); DARF 6015 até o último dia útil do
    mês seguinte, abaixo de R$ 10 acumula. A declaração anual sai dos mesmos números: bens e direitos (03-01
    ações e units, 04-04 BDR, 07-03 FII; ETF 07-09 e Fiagro 07-02 marcados "confira", porque os guias
    divergem), dividendos (09), rendimentos de FII (26, "confira"), JCP líquido (10, exclusiva), ganhos
    isentos (20) e dividendos de BDR como tributáveis do exterior (carnê-leão, não calculado). Limites
    declarados na tela: o custo atribuído das bonificações não está nos dados (o preço médio fiscal fica
    abaixo), feriado no vencimento não é descontado, opções e termo não entram. É estimativa e diz isso.
  - **Renda fixa e outros (17/11/2026, "faz a renda fixa agora")**, cartão no Resumo e botão "+ Renda
    fixa": `cart.rf` (VERSAO 3; aba velha não lê nem sobrescreve), conta em `research/carteira-rf.js` (testes
    em `tests/carteira-rf.test.mjs`). Cada aplicação vira um papel `rf<n>` para o motor, com série de valor por
    unidade, e assim entra no patrimônio, na rentabilidade, na TIR e na alocação sem mexer no engine.js:
    Tesouro Direto pelo PU de venda da manhã (`historico/tesouro.json`, de `scripts/tesouro-precos.mjs` na
    tarefa da noite, só desde o começo da janela do site; compra antes dela entra, na rentabilidade, pelo
    primeiro preço); CDB, LCI, LCA, LC, RDB, LF, CRI, CRA, debênture e conta remunerada pela taxa contratada,
    pregão a pregão (% do CDI e CDI + pela série longa `historico/precos/CDI.json`; IPCA + pelo IPCA do mês em
    `historico/indices.json`, espalhado nos dias úteis, e o mês sem IPCA pelo último publicado); fundo,
    previdência, cripto e outros pelo valor informado (cota: "↻" remarca, aporte e resgate mudam as cotas).
    Resgate e vencimento viram venda; cupom de título com juros semestrais pela queda do PU no dia (mais de
    1,5%). IR estimado pela tabela regressiva sobre o rendimento (LCI, LCA, CRI, CRA e debênture incentivada
    isentos; sem IOF e sem come-cotas), e FGC por emissor (R$ 250 mil). A renda fixa fica fora das metas e do
    IR da renda variável. LIG e LCD entraram em 17/11/2026 (isentas; FGC só na LCD, a regra da tabela de tipos
    da BW). Bancário ou de crédito SEM `ix` anda pelo valor informado, como fundo (`pelaCota`): o modo é decidido
    por ter ou não indexador, não pelo tipo, para o CDB sem taxa continuar CDB (classe, FGC, isenção).
  - **Importação do Tesouro e da renda fixa da B3 (17/11/2026, "faz a importação do Tesouro e renda fixa da
    B3")**: as abas "Tesouro Direto" e "Renda Fixa" da Posição (ou "Posição - Tesouro Direto" e "Posição - Renda
    Fixa" do relatório consolidado mensal e anual, cuja data é o fim do mês pelo nome do arquivo) saem em `rf` no
    `research/importar.js` (`rfDaAba`) e o plano é o `research/importar-rf.js` (testes em
    `tests/importar-rf.test.mjs`, arquivos fictícios montados por `tests/_xlsx-ficticio.mjs`). VERSAO 4 da
    carteira: `cod` (código da B3, ISIN no Tesouro), `orig: 'b3'`, `qb3` (quantidade na B3) e `est` (Tesouro com
    data estimada) em cada aplicação.
    - **O formato não foi visto com dado**: o cabeçalho da aba do Tesouro saiu de uma planilha real sem linhas
      (fixture de um leitor aberto) e o da renda fixa de um leitor aberto do relatório consolidado. Só produto,
      quantidade e uma coluna de valor são exigidos; o resto é casado por nome tolerante, e aba de Tesouro ou
      renda fixa ilegível vai para "não entram" com a coluna que faltou. Com o primeiro arquivo real, conferir.
    - **A posição é uma fotografia**: sem data da compra e sem taxa contratada. Tesouro: título casado com o
      preço do Tesouro pelo tipo EXATO e pelo vencimento (Prefixado e Prefixado com Juros Semestrais vencem no
      mesmo dia); preço médio = Valor Aplicado / quantidade; data estimada pelo último pregão em que o PU de
      compra cruzou o preço médio (a regra da ação sem data); valor do dia pelo preço do Tesouro contra o da B3,
      mais de 5% longe = título errado, fica de fora até a pessoa confirmar. Bancários (CDB, LCI, LCA, LC, RDB,
      LF, LIG, LCD) com a taxa digitada: data = emissão da B3 (suposta, a tela pede para conferir) e o aplicado
      sai da curva de trás para a frente a partir do "Valor Atualizado CURVA" (MTM na falta). Sem a taxa, e
      sempre em debênture, CRI e CRA (cupom e amortização não cabem na curva acumulada; compra no secundário),
      entra pelo valor de hoje, sem `ix`. Prefixo desconhecido (CPR, CCB...) entra como "Outro", igual.
    - **Importar de novo**: Tesouro com outra quantidade vira compra (custo = Δ do aplicado, o aporte de Tesouro
      com `qtd` guarda o preço pago) ou resgate na data da posição; pelo valor de hoje, `valor` + resgate ou
      aporte da diferença de quantidade (quantidade menor é resgate, não perda); pela taxa, resgate da fração e
      conferência da curva contra o valor novo da B3 (mais de 1% avisa: taxa ou data erradas). Importada e
      ausente da posição nova: opção de resgatar. Lançada à mão parecida: fica a da pessoa.
    - **A movimentação não monta nada**: nenhuma linha de Tesouro ou renda fixa dela foi vista para conferir o
      formato; as linhas aparecem ao lado da aplicação, como informação.
    - **Data da posição depois do último pregão do pacote** (arquivo baixado no fim de semana): a série da
      carteira vai até a última data da renda fixa também (`calcular`), senão a aplicação e o ajuste ficavam
      fora da rentabilidade e da TIR. Aba de Tesouro ou renda fixa presente e vazia (`abasRf`) também oferece o
      resgate do que foi importado antes.
    - O nome do Educa+ e do Renda+ em `historico/tesouro.json` leva o ano do VENCIMENTO ("Educa+ 2033" é o
      Educa+ 2029 do mercado); a importação casa pelo vencimento e guarda o nome da B3, então não depende disso.
  - **Importação da renda fixa da Posição Consolidada da XP (18/11/2026, "faz a importação da renda fixa da XP
    agora")**: `rfDaLinhaXp` no `research/importar.js` (seções "Renda Fixa" e "Tesouro" do Excel da XP) e
    `linhaXpRf`/`linhaXpTd` no `research/importar-rf.js`. VERSAO 5 da carteira: `orig: 'xp'` e `qxp` (o valor
    aplicado na XP, que faz o papel da quantidade na aplicação que entrou pelo valor de hoje).
    - **Conferido num arquivo real** (05/11/2026, só a subseção Pós-Fixada: uma LCI de 85% e um CDB de 100% do
      CDI): com a data ("Aplicação"), a taxa e o "Valor aplicado" da XP, a curva daqui chega à "Posição" da XP a
      0,003%, e o IR estimado do CDB fica a R$ 2 da diferença entre a posição e o valor líquido dela. Então o
      bancário com a taxa lida entra com os três, sem conta de trás para a frente. "Disponível" NÃO é a
      quantidade (no CDB vinha igual ao aplicado; na LCI, 1,00) e não é usado. As subseções Inflação e Prefixada
      e as linhas de título público não foram vistas: colunas por nome, e o indexador sai da taxa ou, sem ele no
      texto ("12,50%"), da subseção. Subseção de Tesouro vale só para as linhas dela, não para as que vêm depois. Taxa por `taxaDaColuna` (IGP-M e Selic ficam fora; % do CDI abaixo de 10 é
      leitura errada).
    - Curva daqui a mais de 1% da posição da XP (outra convenção no IPCA+ ou no prefixado, taxa lida errado): a
      linha nasce "Importar pelo valor de hoje" (`pelovalor`), com aviso, e a pessoa pode escolher a taxa. Sem a
      data da aplicação, também. Debênture, CRI, CRA, IGP-M e o tipo desconhecido: pelo valor de hoje, como na B3.
    - **Tesouro na XP** (formato suposto): quantidade da coluna, se houver; senão o valor aplicado dividido pelo
      PU de compra do dia da aplicação, e a conferência dos 5% decide. A data é a da aplicação (sem `est`). "LFT"
      e "NTN-B" mostram o nome do título no Tesouro; nome que já começa por "Tesouro" fica o da XP.
    - **Importar de novo**: achada pelo tipo e vencimento e então pela data da aplicação, pelo emissor como a XP
      escreve e pela taxa, afrouxando nessa ordem (cada passada em todas as linhas), com desempate pelo valor. Só
      pela data, dois CDBs do mesmo dia e vencimento em bancos diferentes (dividir pelo FGC) trocavam de lugar e a
      reimportação do MESMO arquivo dava resgate falso (pego na revisão, 18/11/2026, corrigido no mesmo dia; teste
      com o arquivo em ordem diferente da carteira). Valor aplicado menor com a posição nova ainda na curva é resgate da
      fração (a suposição: a XP baixa o aplicado na proporção do resgate); fora da curva, aviso. O arquivo da XP
      é a conta inteira: o que veio da XP e sumiu de um arquivo mais novo pode ser resgatado (padrão: manter).
    - **XP e B3 juntas sem contar duas vezes**: a B3 traz o que está custodiado na XP. A mesma aplicação é casada
      pelo tipo e vencimento (título, no Tesouro), custódia na XP e valor perto na mesma data (`casar`: 2%, mais
      1,5% por mês quando o valor é foto), NUNCA pelo texto do emissor ("CEF" contra "CAIXA ECONOMICA FEDERAL").
      Várias da XP podem somar uma linha da B3. No mesmo envio, a linha da B3 sai e a da XP leva o código, a
      instituição e a quantidade da B3; na carteira, a que entrou primeiro fica (a da B3 é trocada pela da XP
      por padrão quando a XP melhora a data ou a taxa e a aplicação não tem resgate lançado), e a aplicação da
      XP com o código da B3 é achada pelo código na posição seguinte. Valor que não fecha vira aviso e "não
      importar", nunca some calado. Testado nas três ordens (XP e depois B3, B3 e depois XP, as duas juntas).
    - **Fundos da XP (18/11/2026, "faz os fundos da XP também")**: `fundoDaLinhaXp` lê a seção "Fundos de
      Investimento" (cabeçalho do arquivo real: Data cota, Valor cota, Qtd. cotas, Em cotização, Posição, Valor
      líquido; dois fundos). Sem data da aplicação, sem valor aplicado e sem CNPJ: tipo FUNDO pelo valor de hoje
      (`pelaCota`), com o nome do fundo e as cotas em `qxp`. Na importação seguinte, a cota nova remarca o valor das
      cotas que havia e a diferença de cotas é aplicação ou resgate: a alta da cota vira rendimento, não aporte
      (conferido na tela: 115,73 cotas de 162,29 para 162,40 dão R$ 12,73 de rendimento, e as 14,27 cotas novas
      entram como aplicação). Sem a coluna de cotas, só o valor anda. Achado pelo nome (60 letras), depois pelo
      nome parecido (sem as palavras de todo fundo: "FIC", "Multimercado", "RF"...) e por último pelas mesmas cotas:
      o nome editado no ✎ (que o exige) ou trocado pela XP não pode virar fundo novo com o velho "fora" (dupla
      contagem nos padrões). Sem achar e com fundo da XP sobrando na carteira, o novo vem com aviso. O lançado à mão
      com nome parecido fica o da pessoa. "Em cotização" não entra e vira nota.
      - **Come-cotas** (último dia de semana de maio e de novembro, `comeCotasEntre`; o próximo é 30/11/2026): o
        imposto sai em cotas. Até 3% de cotas a menos com um come-cotas entre a última importação e a posição, fora
        fundo de ações (subseção ou nome com "Ações"/"FIA"), é imposto: só o valor muda, e o rendimento sai líquido.
        Lançado como resgate, o imposto contaria como dinheiro devolvido e inflaria a TIR. "Lançar como resgate"
        continua na lista (`movsPorAcao`). Queda maior com o come-cotas no meio é resgate, com nota. No arquivo real da XP em Downloads, a conta inteira entra (renda fixa e
      fundos somam R$ 34,79 a menos que o patrimônio da XP, a curva dos dois títulos) e "não entram" fica vazio.
      Renda fixa sem o "Valor aplicado" não leva quantidade (`qxp`): o valor de hoje no lugar dela faria a
      valorização virar aplicação na importação seguinte. Previdência, COE e cripto da XP continuam em "não entram".
  - **Papéis fora das 254 do pacote** (FIIs, Fiagros, ETFs e ações menos líquidas): `historico/consolidador.json`,
    de `scripts/consolidador-dados.mjs`, que a rodada da noite roda logo depois do `historico:precos` (pasta
    `historico/`, que o deploy leva inteira; o `historico-precos.mjs`
    só troca a subpasta `precos`). Tipo e nome pelo COTAHIST do ano (BDI 12 = FII; no 14, o nome separa
    Fiagro, FI-Infra e ETF); evento pela razão ajustado/bruto do `cache/historico-precos.json`, a mesma da
    série publicada; rendimento de FII e Fiagro pelo Fundamentus (`fii_proventos.php`, valor nominal levado à
    escala da série), ação pela ficha. A série é a longa (`historico/precos/<T>.json`), baixada só para os
    papéis da carteira: preço de fechamento, sem pregão e sem variação do dia. Ficam de fora, com o motivo no
    arquivo: FI-Infra (sem histórico de rendimentos; a B3 só dá 12 meses), BDR fora dos 67, ação sem ficha e
    papel com salto de preço sem evento. O Fundamentus arredonda o rendimento em duas casas (MXRF11: 0,10
    onde a B3 diz 0,095), então os 12 meses da B3 (`GetListedSupplementFunds`, só o ISIN `BR<código>CTF` da
    cota, sem os recibos de subscrição) trocam o valor e acrescentam o anúncio recente
    (`cache/consolidador-b3.json`, 7 dias): até 40 fundos por noite (`CONSOLIDADOR_B3_MAX`), 2 s entre
    consultas, e a primeira falha para a rodada sem apagar nada. Fiagro vai primeiro na fila. O que a B3
    já mostrou fica guardado (`unirB3`): o mês que sai da janela dela continua com o número exato.
    **O Fundamentus parou de atualizar os Fiagros entre junho e outubro de 2025** (os 19; FII está em dia)
    e nunca teve o BTAG11: o meio, do último dele (ou do primeiro pregão) ao primeiro da B3, vem do aviso
    oficial na FundosNet (`fnet.bmfbovespa.com.br`, busca por ticker na categoria 14, tipo 41, "Rendimentos
    e Amortizações", e o XML de cada mês: `DataBase`, `ValorProvento`, `DataPagamento`), guardado em
    `cache/consolidador-fundosnet.json` para sempre. Em 16/11/2026: 70 rendimentos em 19 Fiagros, 37 meses
    seguidos no BTAG11. A busca às vezes leva 30 s (prazo de 60 s e uma nova tentativa). Buraco que nem
    ela fecha tira o fundo da cobertura com o motivo, em vez de mostrar provento faltando.
    A B3 é filtrada pelo ISIN do ticker no COTAHIST (`isin` em `cache/consolidador-tipos.json`): o GZIT11
    tem duas séries de cota `CTF` na mesma lista e o mês saía somado. O Fundamentus guarda aviso cancelado
    ao lado do reenviado (BCIA11 em 30/12/2025: 0,90 cancelado na FundosNet e 0,86 valendo): mesma data, tipo
    e valor com pagamento até 7 dias depois, ou com o ano trocado, é um aviso só (`semReenvio`); valor
    diferente na mesma data fica até a B3 decidir (MANA11 em jan/2026, 1,13 e 0,11, ainda sem a B3).
    `CONSOLIDADOR_SAIDA=<arquivo>` ensaia sem tocar no que vai ao ar.
  - **Compliance:** `MOSTRAR_EQUIPE` no topo do `meu-prisma.js` tira a coluna Equipe (recomendação e alvo
    do Guia ao lado da posição de cada pessoa) se o compliance não aprovar; o aviso legal das posições é o
    do rodapé do site.
  - **Antes de liberar:** o aval do compliance e, no Google, completar o Branding (página inicial e política
    de privacidade) e "Publicar app" em Público-alvo; com escopos básicos (e-mail e perfil) não há revisão.
    Sem publicar, quem não é usuário de teste recebe "acesso bloqueado" ao entrar.
- **O que entra (regra do dono):** dados oficiais (B3, CVM, BCB, IBGE, Tesouro), o Sistema de valor,
  a recomendação e o alvo do Guia de Ações (qualquer origem do alvo: quem decidiu foi a equipe),
  abertura e fechamento montados dos números do dia, manchetes só com título, veículo e link, e as
  três carteiras da casa. **Nunca** o relatório (PDF, título, trecho, chave do arquivo), nota interna
  do Guia, ou carteira de cliente. Frase do raio-X ou da leitura que cite casa ou consenso continua
  cortada (`deTerceiro`): texto livre tirado de relatório é conteúdo do relatório.
- **As casas de análise do acervo SAÍRAM do site em 24/11/2026, no mesmo dia em que entraram.** O
  bloco "Casas de análise" da página da ação e a página `#/casas` (recomendação e alvo de cada casa daqui,
  o que mudou em 7 e 30 dias e as manchetes de casa) foram retirados a pedido do dono: "não precisa ter
  essa sessão 'casas'.. tá errado isso, não quero. Oq eu queria era pros papéis lá fora, aparecer sla,
  goldman tem alvo tal, ubs tem alvo tal, under ou overweight? neutro?". Não recolocar sem ele pedir. A
  versão inteira (`api/_casas.js`, `scripts/_casas-site.mjs`, `research/casas.js`, `tests/casas.test.mjs`,
  o passo no `site-dados.mjs`) está no commit 8187c94; o primeiro passe da confirmação no texto, que levou
  dezenas de minutos, ficou em `cache/casas-confirmacao.json`. **O que vale para o Guia interno, medido
  naquele dia:** o extrator do acervo lê palavra do meio do texto (a Safra "rebaixava" a Rede D'Or para
  venda pelo "agreed to sell SulAmérica", com o relatório mantendo Outperform; em 90 dias, 20 de 1.695
  leituras que passavam no vocabulário não estavam em cabeçalho nenhum), e o Guia e o consenso do Prisma
  leem as mesmas palavras.
- **Bancos lá fora na página do BDR (desde 24/11/2026)**, o que o dono queria no lugar das casas: seção "Bancos
  lá fora" logo depois de "Nossa visão" (aba "Bancos"), com a recomendação e o preço-alvo de cada banco para a
  ação lá fora (`e.us`), em dólares, com a data de cada um, o resumo (compra, neutro e venda, alvo mediano, faixa)
  aberto e a tabela banco a banco atrás da trava de assinante, como a das casas era. Fora de "Nossa visão", sem
  `recChip` e sem as cores de compra e venda, com "Não é a recomendação da The Link Research".
  - **Arquivos:** `scripts/bancos-fora.mjs` (`npm run bancos:fora`, coletor, na tarefa da noite depois das velas
    lá fora; `BANCOS_FORA_SAIDA=<pasta>` ensaia e `BANCOS_FORA_SO=MU,NVDA` limita), `scripts/_bancos-fora.mjs`
    (regras, PURO), `scripts/yahoo-apple.swift` (o buscador), `research/bancos-fora.js` (a seção; o app.js só
    baixa e encaixa) e `tests/bancos-fora.test.mjs`. Sai um arquivo por ação em `historico/bancos-fora/<US>.json`,
    baixado só quando a página do BDR abre (não pesa no `research/dados.js`); relatório em
    `cache/bancos-fora-relatorio.json`. Em 24/11/2026: 133 das 134 ações (a ANT, da Anthropic, não existe no
    Yahoo), uns 4 KB cada, 2 min 17 s.
  - **Fonte: Yahoo Finance, pela pilha de rede do macOS.** O histórico de recomendações (quoteSummary,
    `upgradeDowngradeHistory`: banco, nota de antes e de agora, tipo e o alvo de antes e de agora) precisa de crumb, e
    o Yahoo responde 429 "Too Many Requests" ao getcrumb vindo do Node e do curl, com o mesmo User-Agent do Safari;
    pelo URLSession, 200. A diferença é a pilha TLS/HTTP. Por isso `yahoo-apple.swift`, compilado em `cache/bin/` (fora
    do git; o coletor recompila quando o .swift muda), lê uma lista de "arquivo, url" e grava as respostas. Testado
    rodando pelo launchd, com a compilação. Na mesma tarde o Node passou a levar 429 também no gráfico (v8/chart),
    e a pedido do dono ("Sim, passe") as **velas lá fora e as criptos também vão pelo buscador** desde 24/11/2026.
    O módulo comum é `scripts/_yahoo-apple.mjs`: `pedirPeloMacOS` (um lote numa chamada, o crumb aberto uma vez) e
    `jsonDoYahoo` (um pedido com novas tentativas alternando query1 e query2; 404 é definitivo; sem o buscador, que
    não compilou ou não rodou, cai no fetch do Node, e `caminhoDoYahoo()` diz por onde foi, no relatório das velas e no
    log das criptos). Ensaio de 24/11: as velas lá fora pelo buscador, 134 de 134 ações em 108 s. No mesmo dia, de
    novo com o aval do dono, **o painel da BW e as séries externas** também: o Brent (os contratos e o BZ=F), o ouro, o
    minério, o cobre e a soja do `bw-macro.mjs` (ensaio com a data de 23/11: os pontos em comum com o painel guardado,
    iguais em todas as cinco séries) e o LFTS11 do `series-externas.mjs` (o papel da C1 que não sai no COTAHIST).
    Ensaio sem tocar no que é usado: `BW_MACRO_SAIDA=<arquivo>` com uma data pedida (sem data, o DI do dia ainda vai
    para `dados/bw-di/`; `--publicar` é ignorado) e `SERIES_EXTERNAS_SAIDA=<arquivo>`. Por último, também com o aval
    dele, o S&P 500 da faixa do topo (`sp500` no `site-dados.mjs`, com o FRED do painel de reserva) e o exterior dos
    textos do site (`cotarYahoo` no `site-textos.mjs`, que o `site-panorama.mjs` também usa). Os ETFs de fora
    (`etfs-fora.mjs`) também, desde 24/11/2026: gráfico, busca e a cotação que refaz a lista; só o filtro dos maiores, um
    POST, segue pelo Node (ver ETFs no Site público). As Functions na Vercel (`api/_core.js`) saem de outro IP e
    continuam pelo Node; CoinGecko e Binance, nas criptos, também.
  - **O 429 do gráfico foi passageiro; o do crumb, não.** O Node voltou a ler o v8/chart às 17h45 de 24/11 (o bloqueio
    durou cerca de uma hora), e o getcrumb pelo Node seguia em 429. Os bancos lá fora precisam do buscador; nos outros
    ele é a garantia contra a próxima vez, e sem ele cada um cai no fetch do Node sozinho (`jsonDoYahoo`).
  - **Regras (`_bancos-fora.mjs`), medidas na MU e na NVDA:** vale a linha MAIS NOVA de cada banco, com até 12
    meses (o histórico do Yahoo tem buracos: a última linha do BNP Paribas na MU era de 2024, com o banco em
    Outperform até 24/11/2026); o alvo é o dessa linha e, sem alvo nela, o banco fica sem alvo, nunca com o de uma
    linha anterior (a KeyBanc foi a Sector Weight sem alvo na NVDA); **o Yahoo não ajusta o alvo antigo por
    desdobramento** (os alvos de maio de 2024 da NVDA vão de 1.000 a 1.400), então alvo de antes de um desdobramento do
    gráfico (`events=split`, da mesma rodada) é dividido pelo fator (Booking 25 por 1, KLA 10 por 1, CrowdStrike 4 por
    1 na janela) e tem de caber em 0,25 a 6 vezes o fechamento do dia dele, senão o banco fica sem alvo (o GLJ na
    Tesla, US$ 24,86 contra US$ 344, saiu assim). A nota mostrada é a palavra do banco; compra, neutro e venda só
    contam, por tabela exata (`CLASSES`: "Perform" está dentro de "Outperform" e "Underperform"), e a palavra fora da
    tabela vai para o relatório (nenhuma em 24/11). Contagem, mediana e faixa saem só das linhas mostradas: o resumo do
    próprio Yahoo e o da Nasdaq juntam outras fontes. As grafias do mesmo banco viram uma (`APELIDOS`: "B of A
    Securities", "JP Morgan", "Citigroup"). Na tela, os grandes bancos globais primeiro (`GRANDES` no
    `bancos-fora.js`: na MU, pela data, o Goldman era o 16º e o UBS o 23º) e as outras casas pela data; o que mudou
    em 30 dias (elevou, rebaixou, iniciou, alvo; manter e o "Adjusts" do desdobramento não contam).
  - Datas pelo dia em Nova York (o Yahoo dá o instante). O potencial é contra o preço de lá da mesma rodada, com a data.
  - **Licença:** é dado de terceiros repassado pelo Yahoo; vai na lista de lançamento do site, com o compliance.
- **O Guia entra pelo próprio módulo** (`coberturaPublica` em `api/_guia.js`): vale a última edição
  PUBLICADA e, enquanto não houver nenhuma, o rascunho. Devolve só recomendação, alvo e faixa. **O
  alvo é o que o Guia mostra e o PDF imprime** (decisão do dono, 14/11/2026: "se a gente colocou um
  alvo, o alvo é nosso"): o gravado pela equipe ou, sem ele e com recomendação, a mediana das casas
  que o Guia exibe na coluna (`a`), com a data do relatório mais recente. Antes só ia o gravado, e
  58 das 107 ações com recomendação saíam sem alvo no site. Mediana defasada (potencial acima de
  80%, preço acima do alvo) aparece no site como no Guia: quem corrige é a fila "A revisar".
- **`scripts/site-dados.mjs` (`npm run site:dados`)** grava `research/dados.js` (fora do git, na
  lista `GERADOS` do deploy). Roda na tarefa noturna depois da agenda; falhou, sobe o pacote
  anterior (log em `~/Library/Logs/prisma-site.log`). Lê do Supabase o Guia, `valor:regras` e as
  carteiras da casa (linha `default`, filtrada às três `gtf-*`); baixa a base IPE da CVM uma vez
  por semana (`cache/cvm_ipe_<ano>.zip`) e as manchetes pelo coletor do Prisma (até 3 min;
  `SITE_SEM_IMPRENSA=1` pula). O que vem de rede tem cópia em `cache/site-*.json` para a noite em
  que falhar.
- **Página da carteira: proventos de 12 meses** (17/11/2026, pedido do dono). `prov12` em cada
  carteira do pacote: dividend yield (proventos sobre o patrimônio de hoje, a régua do relatório da
  casa), mês a mês e por papel, na MESMA janela do número do topo (365 dias pela data com), e as somas
  fecham com ele. Meses do calendário não servem: de 01/12/2025 a 16/11/2026 a Dividendos cairia de
  R$ 9.229 para R$ 8.258, porque o fim de novembro de 2025 teve R$ 971 em data com. Por isso as duas
  pontas do gráfico são meses incompletos, com asterisco. Quem pagou fica com os assinantes, como a
  composição; carteira sem provento na base (a de BDRs) fica sem o bloco.
- **Abertura e fechamento são automáticos** e a página diz isso ("texto automático"). Os números são
  do pacote; a agenda é a oficial (`dados/agenda/`). A abertura é a do pregão seguinte ao último
  fechamento: na noite de sexta já é a de segunda.
- **Na home eles são notícias** (pedido do dono, 13/11/2026): abertura e fechamento entram no
  quadro de notícias da home junto com a imprensa e os fatos relevantes, com a etiqueta do tipo. Não
  voltar a chamá-los de "Abertura e fechamento" como seção à parte.
- **Estante de relatórios na home (desde 24/11/2026, pedido do dono: "uma área, perto do início, que tenha um
  atalho pros nossos relatórios. Como por exemplo o stock guide, guias setoriais")**: dos três cenários do protótipo
  (`prototipo/relatorios-home/`, fora do git) ele escolheu a estante. `research/estante.js` e `estante.css` (prefixo
  `est-`), entre a `.home-faixa` e o resto da home, montada pelo `window.PRISMA`: Guia de Ações e Guia de BDRs (mês e
  cobertura do Guia, para `#/ideias/equipe`), Guias setoriais ("Em breve", sem link: ainda não há arquivo de setorial no
  site), Carteiras recomendadas e o post da vez, pela MESMA regra do carrossel (`postDaVez` = `slidesDaHome`): a abertura
  de amanhã sai na véspera com a data de amanhã, e até as 7h vale o fechamento de hoje. Selo "Assinantes" só com
  `body.gratuito`. No celular a estante rola de lado até a borda, com o recuo do `.wrap` (20 e 16 px): maior que ele, a
  página rolaria de lado. Testes em `tests/estante.test.mjs`.
  - **Capa própria de cada relatório (27/11/2026, pedido do dono: no vídeo de divulgação as capas ganharam desenho, e
    as do site eram "muito genérico e igual um ao outro"; "faltou você atualizar os relatórios também no próprio site").**
    A tinta e o desenho moram em `research/capas-arte.js` (`PrismaCapas`, script comum, no site e no Node): velas e a
    linha que sobe no azul (Guia de Ações), o globo e a rota no verde-água (Guia de BDRs), a rosca de setores no âmbar
    (Guias setoriais). É só desenho: os números da capa (mês, empresas, compras) continuam vindo do pacote. A mesma arte
    abre o PDF dos dois guias (ver "Guias em PDF no site"). Os Guias setoriais deixaram de ser "Em breve" e levam à
    página `#/setores`, aberta (sem o selo de assinante); sem ela registrada (`deps.setores` falso), volta o "Em breve".
    Os guias abrem `#/guia/acoes` e `#/guia/bdrs`. Carteiras e o post do dia seguem com a capa de antes.
- **Home (desde 15/11/2026, pedido do dono: "o cliente precisa entrar e já ter os gatilhos de
  curiosidade para explorar; tem texto exagerado, com pouca informação útil")**. Referências:
  TradeMap, Investidor10, Status Invest e Google Finance. Segunda versão no mesmo dia ("passa a
  informação, mas não é bonito nem chama atenção"; "notícias no começo, um quadrado só que muda de
  notícia"; "o site mais bonito e premium"):
  - **Primeira tela é uma faixa escura** (`.home-faixa`) que continua o cabeçalho: luz da marca
    (cobalto e violeta difusos, grade fina que some nas bordas, o espectro no pé) e cartões de vidro
    (`.hf-card`). Dentro: "Vistos por você" (localStorage `prisma.vistos`, gravado na página da
    ação, só quando há), o **quadro de notícias** e o **Ibovespa** (número, variação, janela 1M/6M/1A,
    gráfico com brilho, quantas subiram, ficaram estáveis e caíram em barra segmentada, distância da
    máxima e % das ações acima da média de 200 dias). O `G.linha` lê grade, eixo e superfície do
    próprio contêiner (`css(nome, el)`), e a faixa redefine os três: sem isso o eixo saía escuro no
    fundo escuro.
  - **Quadro de notícias** (`slidesDaHome`, `ligarCarrossel`): uma notícia por vez, todas
    empilhadas na mesma célula (o quadro tem a altura da maior e não pula). Ordem: abertura e
    fechamento da casa, o mais novo na frente (no domingo, a abertura de segunda, com data
    adiante); até quatro manchetes de empresas diferentes e até dois fatos relevantes, dos últimos
    4 dias. **A frente segue um ciclo pelo relógio de Brasília**: do fechamento até as 7h do dia
    seguinte, o fechamento (o pacote da noite já traz a abertura do dia seguinte); das 7h ao
    meio-dia, o post mais novo; do meio-dia até sair o fechamento do dia (sem pregão, até a
    meia-noite), as notícias de HOJE, na ordem em que estavam, com as de dias anteriores no fim
    (pedido do dono, 18/11/2026). Na prática, à tarde quem vai para a frente são as manchetes: o
    fato relevante do dia vem do plantão da B3 sem assunto, e o quadro só mostra fato relevante com
    assunto. **A empresa da manchete é a citada no título** (`empresaDaManchete`: primeiro ticker
    escrito, ou o nome da empresa marcada pela coleta, sem palavra genérica), porque a marcação da
    coleta é larga ("Inteligência climática..." vinha com CPLE3; a manchete da Magazine Luiza, com
    BBAS3) e a ilustração é da empresa. Toda notícia tem ilustração: abertura e fechamento usam a
    `capa`; manchete e fato relevante, a `capaNoticia` (logo, preço do pregão, variação e 3 meses
    de preço com o dia da notícia marcado). Embaixo, a fonte e a hora (a etiqueta do tipo já está
    na ilustração), P/L, DY, 12 meses e valor de mercado da empresa e o link para ela.
  - **Capas numa família só** (`moldura` no `app.js`, terceira versão no mesmo dia: a capa antiga
    da abertura "está muito feia", e a diagonal dela cortava os balanços): etiqueta e data no alto,
    a informação principal à esquerda, painel de vidro à direita, três números no pé e o espectro.
    **Abertura, quarta versão (17/11/2026, pedido do dono: "mais cara de notícia, e agenda, do que
    AI", e o painel "Nenhum balanço previsto" deixava um buraco): é uma agenda, de fundo liso (sem a
    luz: `moldura(..., { luz: false })`).** HOJE à esquerda e PRÓXIMOS DIAS (os quatro dias úteis
    seguintes, cada um como folhinha) à direita, com tudo o que mexe com a bolsa na mesma lista, em
    ordem: banco central, indicador em destaque, balanço (os de hoje e os que saíram na noite
    anterior), outro indicador, data-com e pagamento de provento (`P.proventos`, só ação daqui, o valor
    alinhado à direita, dois da mesma empresa no mesmo dia numa linha só) e o dia sem pregão
    (`P.semPregao`, de `_feriados-b3.mjs`, em coral). O que não cabe vira "+N". Hoje com menos de 3
    linhas: as manchetes da noite e da manhã completam a coluna (NO NOTICIÁRIO, veículo e hora, em
    Source Serif), para nunca sobrar espaço vazio. Só manchete em que a home confia (`empresaDaManchete`),
    publicada até as 8h30 do dia da abertura (a arte é redesenhada do pacote do dia), as que já são slide
    próprio por último, e **nunca chamada de casa** (`CHAMADA_DE_CASA`: rebaixa, alvo, recomenda,
    "favorita entre analistas", "XP mantém avaliação", nome de casa), porque a arte sai assinada pelo
    Prisma e se baixa. Sem manchete nenhuma, os destaques do último pregão (altas e baixas do fechamento). Letras pensadas para a arte exibida a ~640 px no
    quadro da home (etiqueta 15 px, título 22 a 26 px na escala de 1.200). O pé é o último pregão.
    O texto automático (a reserva do Claude e o que aparece à noite) é manchete de fato: "Ibovespa
    caiu 1,8% ontem e fechou abaixo dos 170 mil pontos; ata do Fed sai na quarta" (nível redondo de 5
    mil cruzado, e o destaque de hoje ou dos próximos dias), e a linha fina diz o que acontece hoje e
    nos próximos dias, sem repetir os números da arte; o corpo ganhou os próximos dias e os proventos.
    O pacote do Claude também recebe os próximos dias, o dia sem pregão e os proventos.
    **Os números da capa são os do pregão do post (`post.mercado`, 17/11/2026),** nunca `M`: no pregão, as
    rodadas do site (`aplicarCotacaoDoDia`) e o navegador (cotação de 5 em 5 minutos) trocam `M` pelo de
    hoje, ao vivo, e a capa do fechamento de segunda saiu com o Ibovespa de terça (+0,46%) debaixo do título
    "Ibovespa cai 1,83%". `numerosDoPregao()` guarda Ibovespa, DI, dólar, amplitude e os últimos 60 pregões
    da série na hora em que cada post é montado; pacote sem isso cai no `M`.
    Fechamento: a variação grande, 50 pregões, ações que subiram e caíram,
    DI, dólar e as maiores altas e baixas. Com `marca` (padrão: a imagem de baixar, a página do
    texto e Notícias) leva a assinatura do Prisma; no quadro da home, `marca: false` e a barra de
    64°, porque o cabeçalho do site já assina. Cor do dólar e do DI segue a faixa de cotações:
    dólar subindo em verde, juro caindo em verde.
  - **Foto do assunto no quadro da home (18/11/2026, pedido do dono: "uma que comunique com a notícia;
    por exemplo do Fed, uma nota de dólar").** No quadro, abertura e fechamento saem com `capaFoto`; a
    `capa` com a agenda continua na página do texto e na imagem de baixar. A foto ocupa a arte inteira, sem
    escurecer, com o selo no alto e uma legenda embaixo: na abertura, o evento que puxa o dia
    (`principalDoDia`); no fechamento, o Ibovespa. O tema sai de `TEMAS_FOTO` pelo evento principal ou pelo
    título: Copom, Fed, inflação, emprego, petróleo, minério, China, agro, atividade, fiscal, dólar,
    balanços e proventos; nada casando, a tela de cotações.
    As 13 fotos são do Unsplash (licença livre, inclusive comercial, sem atribuição obrigatória). Ficam em
    `research/fotos/<tema>.jpg`, em 1600 x 840, recortadas pelo centro; os ids estão em `FOTOS`. O recorte
    por detalhe deixou a nota de 100 dólares só com os olhos do Franklin, e o dono pediu outro enquadramento.
    Foto nova precisa se ler em qualquer corte, com a legenda no canto de baixo à esquerda.
    Duas opções foram recusadas antes desta: a foto no lugar do quadro "Próximos dias", e a foto escurecida
    ao fundo com a agenda por cima.
  - **Linha fina mais longa (18/11/2026, mesmo pedido).** O quadro mostra 4 linhas (6 no celular).
    - A automática da abertura vai até cerca de 380 caracteres: o pregão anterior com dólar e DI, o dia,
      e os próximos dias em ordem de data.
    - A do fechamento ganhou a amplitude e as maiores alta e queda.
    - O Claude escreve de 260 a 380 caracteres; a conferência aceita até 440.
  - **Movimento**: nada de zoom na imagem (o dono achou o logo "dando zoom" estranho). Quando a
    notícia abre, a ilustração se monta: classes `an` (sobe e aparece em sequência, `--d` é o
    atraso), `an-logo`, `an-traco` (a linha se desenha, `pathLength="1"`), `an-area` e `an-ponto`
    (o último pregão acende no fim). Fora do quadro as classes não fazem nada e a imagem baixada é o
    estado final. O gráfico do Ibovespa se desenha do mesmo jeito (`animar` no `G.linha`), a barra
    de amplitude enche, e a luz da faixa anda devagar (22 s). Tudo para com menos movimento. Troca sozinha a cada 8 s: quem marca o tempo é a animação da barra
    de progresso da notícia aberta (`animationend`), então pausar a animação pausa o quadro; pausa
    com o ponteiro em cima, com foco dentro, com a aba escondida e com o quadro fora da tela;
    desliza com o dedo e anda pelas setas do teclado; quem pede menos movimento troca só pelos
    botões. Notícia fora da tela leva `inert`. No celular as barras ficam embaixo da ilustração
    (`52.5cqw`), porque a capa pequena tinha o logo dela embaixo das barras.
  - **Mapa do Ibovespa: uma empresa por bloco** (`empresasDoIbov`; pedido do dono: "não gostei de ter
    duas Petrobras"): as classes do mesmo emissor somam o peso e o bloco leva o papel de maior peso,
    com a variação dele, que é a do resto do site; o balão mostra a outra classe. Período Dia,
    Semana (5 pregões), Mês e Ano, cada um com o seu limite de cor (±3%, ±6%, ±10%, ±30%:
    `G.corVariacao(v, lim)`); cabeçalho de setor com a variação ponderada pelo peso no índice; balão
    próprio (`dica` no `G.mapa`) com variação, outra classe, contribuição, peso e preço; no pé, a
    legenda e o Ibovespa no período. Blocos com 2 px de vão e canto arredondado.
  - **Quem puxou o índice** (aba dos Destaques): peso x variação x fechamento anterior do índice, em
    pontos, somando as classes. Conferido em 13/11/2026: a soma dá 1.133,6 pontos contra 1.134,2 da
    variação do Ibovespa. Quatro que mais puxaram para cima e quatro para baixo.
  - **BDR fica fora das listas e dos destaques da home** (`daBolsa`): o pacote traz os BDRs desde
    15/11/2026, mas fechamento, amplitude e setores são da bolsa daqui, e a ROXO34 aparecia entre as
    maiores altas do pregão.
  - Abaixo da faixa: o mapa do Ibovespa ao lado dos Destaques do pregão (altas, baixas e quem puxou
    o índice, as duas primeiras entre as que giram mais de R$ 5 mi/dia); seis listas com ícone e uma barra por linha
    (maiores dividend yields, abaixo da própria história, menores P/L, maiores altas em 12 meses,
    mais longe da máxima de 52 semanas e a compra da equipe com mais potencial, esta só para
    assinante); proventos a pagar e agenda; carteiras; faixa de assinatura.
  - **Proventos e agenda são duas listas cronológicas com a mesma linha** (dia em destaque na
    primeira linha de cada data, `linhasDoCalendario`), e o encaixe as deixa do mesmo tamanho. A
    agenda em blocos por dia abria vãos numa semana de poucos eventos. Dividendo e JCP da mesma
    empresa no mesmo dia são uma linha, com o yield somado.
  - Regras: nada repete a faixa de cotações do cabeçalho; título curto e sem parágrafo de
    apresentação; as listas que ordenam por lucro tiram a empresa com um trimestre fora da curva
    (`lucroDistorcido`, a regra do app sobre os quatro últimos trimestres do pacote: a Light, a
    Allied e a Vitru abriam o menor P/L); "mais longe da máxima" é preço sobre `risco.max52`
    (`daMaxima52`), nunca `risco.dd` (queda desde a máxima da série inteira, que dava -100% na
    AMER3). O link de cada lista abre a busca avançada já ordenada pela mesma coluna (`data-ord`);
    a busca ganhou a coluna "Da máxima" para isso. No celular as listas deslizam de lado.
- **Sem branco dentro de cartão** (pedido do dono, 13/11/2026). Numa linha da grade todos os cartões
  esticam até o mais alto, e o de altura fixa sobrava em branco embaixo. Mapa e gráfico ao lado de
  tabela ou lista usam `.card.encher` (desenho na altura do contêiner: `altura: 'encher'` no
  `G.linha`/`G.barras`, redesenho quando a altura muda). Lista ao lado de cartão de altura própria
  usa `.card.encaixe` + `encaixar()` no `app.js`: mostra só os itens que cabem (só listas na linha,
  manda a mais curta inteira), e a que não enche nem inteira vira `.curto` e não estica. Cartão
  que ficaria sem desenho sai e o vizinho ocupa a linha (`semCartao`). Botões dos posts no pé;
  notícias da ação numa lista só, em duas colunas. Conferir medindo, em 1440 px, a distância do
  último conteúdo ao pé de cada `.card` nas páginas todas, inclusive as 187 de ação.
- **Comparar (`#/comparar/A,B,C`, desde 14/11/2026)**: até seis ações do site lado a lado (`MAX_CMP`; eram
  quatro até 18/11/2026, pedido do dono: "também desse pra adicionar mais 2 empresas"), com a
  lista no endereço (ticker que o site não tem ou repetido sai, e o endereço é regravado). Chegam
  pelo botão Comparar da ação (ela e dois pares), pelo link do cartão Pares (ela e três), pelo
  cabeçalho da página Ações e pela busca. Gráfico de desempenho com todas a partir do primeiro
  pregão em que todas têm preço (ação recente não é posta ao lado de outra medida desde antes) e
  tabela única com o melhor de cada linha em destaque (`GRUPOS_CMP`: `dir` diz se maior ou menor é
  melhor, `pos` tira P/L de prejuízo, `naFin` marca n/a em banco e seguradora). Recomendação, alvo e
  Sistema de valor são de assinante: linhas `tr.so-pro`, borradas para visitante, como o resto do
  site. Alvo só o do Guia, como no resto do site. Mexer na lista redesenha sem voltar ao topo
  (`history.replaceState` + `rotear()`). As janelas 1M, 6M e 1A dos gráficos (comparar e página da
  ação) são de calendário (`inicioDaJanela`): contar 253 pregões levava o "1 ano" a uma semana antes.
- **Comparar: o cabeçalho das empresas fica parado (18/11/2026, pedido do dono: "temos que subir tudo
  de novo pra conferir qual é a empresa daquela coluna")**. Ele mora numa faixa própria (`#cmp-topo`,
  sticky em `top: var(--fixo)`) FORA da `.tabela-envolve`: ela rola de lado, e um sticky lá dentro se
  prende a ela e nunca à página (era por isso que o cabeçalho sumia ao descer). Faixa e corpo são duas
  tabelas com as mesmas classes e o mesmo colgroup, então as colunas batem; o `montar()` copia o
  `scrollLeft` do corpo para a faixa (celular). O `thead` de dentro ficou só para leitor de tela, com
  altura zero. A sombra de "grudado" vem de um IntersectionObserver no próprio cabeçalho, com limites
  0 e 1: uma linha-vigia acima dele não via o pulo direto para o meio da tabela. O conteúdo cabe sempre
  na coluna (`.cmp-cel` é o container da medida): nome com reticências e, em coluna com menos de
  134 px (quatro ações no celular), só a cor e o ticker; antes vazava para baixo da coluna vizinha e
  saía cortado no celular ("CM" no lugar de CMIN3).
- **Comparar: o título do grupo também fica parado na rolagem lateral (18/11/2026, pedido do dono)**. A
  linha `tr.sep` é uma célula só, com `colspan` da tabela inteira: o sticky da primeira coluna não a
  segura, e no celular "Múltiplos", "Rentabilidade" e os outros sumiam para a esquerda com a tabela. O
  texto vai num `span.cmp-grupo` com `position: sticky; left: 22px` (o recuo da primeira coluna), junto
  com a pílula "Assinantes" do visitante. Largura máxima de `100vw - 68px`, para a pílula descer de linha
  em celular de 320 px; os 68 incluem os 12 px do espaço à direita da célula: com 64, o título mais
  largo escorregava 4 px no fim da rolagem, preso ao limite da célula.
- **Comparar com cinco e seis ações (18/11/2026)**. A 5ª e a 6ª cor (`--cmp-5` magenta, `--cmp-6` oliva)
  ficam fora do espectro da marca de propósito: violeta e azul-céu, as duas que sobravam nele, estão a 10
  e 13 de ΔE (CIEDE2000) do cobalto e se confundem com ele num gráfico de seis linhas; as escolhidas
  ficam a 28 ou mais de todas as outras e da linha do Ibovespa, nos dois temas. A largura mínima da
  tabela cresce com a conta (`--cmp-n`, posto pelo JS nas duas tabelas): cada coluna com pelo menos
  104 px, e passou disso rola de lado (no celular os rótulos têm 146 px fixos: em 26% de uma tabela de
  seis cobririam 200 px da tela). Célula de texto (`td.quebra`: selo, régua, "sem recomendação") quebra
  linha em coluna estreita; número não. A "Régua" ("EV/EBITDA 12 meses 7,3x") já vazava com três ações
  no celular.
- **Comparar: ranking pelos indicadores (18/11/2026, pedido do dono: "uma espécie de ranking entre essas
  empresas comparadas (talvez puxando dos próprios números que estão na tela)")**. Quadro entre o gráfico
  e a tabela. A conta mora em `research/comparar-ranking.js`, script comum carregado antes do app.js
  (`window.PrismaRanking`), sem `import` nem `export` para o teste importá-lo pelo efeito
  (`tests/comparar-ranking.test.mjs`). Em cada linha com `dir` dos grupos `rank` do `GRUPOS_CMP` (cotação,
  múltiplos, rentabilidade, dívida e crescimento, risco: 16 linhas), a melhor das comparadas leva 100, a
  pior 0 e as do meio ficam em degraus iguais; a nota é a média das linhas em que a empresa entrou, todas
  com o mesmo peso (por grupo, a volatilidade sozinha valeria um quinto). As posições saem da nota já
  arredondada: duas mostrando 55 dividem o lugar.
  - **Uma regra só para o verde da tabela e para o ranking** (`filaDaLinha`): o `melhoresDaLinha` do
    app.js virou casca dela. Mudou um caso com isso: linha de múltiplo em que só uma empresa tem lucro
    agora destaca essa uma (antes, sem dois valores positivos, não destacava ninguém).
  - **Prejuízo vai para o fim da fila, não para fora dela.** O pacote manda P/L nulo para quem tem prejuízo
    (43 das 255 em 18/11/2026); pulando a linha, a empresa no vermelho ficava na frente de quem tem lucro
    e múltiplo alto. `fim` na linha diz quando o nulo é por prejuízo (`lucro12m <= 0`), patrimônio
    negativo (`vpa <= 0`) ou EBITDA negativo (`ebitda12m <= 0`); nulo por falta de dado continua fora,
    sem punição.
  - **Fica de fora, de propósito:** a recomendação da equipe e o Sistema de valor (são de assinante, e um
    ranking feito com eles entregaria ao visitante as linhas borradas; além disso só a equipe recomenda)
    e os percentis do Prisma (repetem os mesmos temas, e o de BDR é medido entre BDRs). O quadro diz a
    regra, mostra a posição por grupo ao lado da nota e a cobertura ("em 11 dos 16 indicadores" num banco)
    e não chama a primeira de melhor ação. É igual para visitante e assinante. Menos de 5 indicadores:
    sem nota; menos de duas empresas com nota: sem quadro.
- **Preço do dia (`--ao-vivo`, rodadas de 30 em 30 min no pregão, ver "Tarefa automática")**: o último
  negócio da B3 (cotacao.b3.com.br, 15 min de atraso) entra no preço, na variação e nos retornos
  (os de prazo compostos com o dia), no valor de mercado, no potencial do alvo, no mapa do Ibovespa,
  nos setores, na amplitude, no Ibovespa e no DI de jan/31 (contra o último negócio do painel da BW,
  que é a mesma medida), mais a PTAX do dia do SGS 1 (sai por volta das 13h) e um ponto de hoje
  em todas as séries. Indicadores, Sistema de valor e carteiras ficam no COTAHIST (`dataPreco`).
  Na abertura os textos continuam os do último fechamento; no fechamento passam a ser os do dia
  (`dataPregao`) e a abertura vira a do pregão seguinte. A tela carimba o preço com `aoVivo`
  ("Cotação de 16/11 às 10h20, com atraso de 15 min" ou "Fechamento de 13/11"). A trava contra
  feriado e base atrasada é a referência da B3 (preço / (1 + variação)): tem de bater com o nosso
  último fechamento em 70% das ações, e se metade delas vier com o preço de ontem é feriado.
- **Abertura e fechamento redigidos pelo Claude (desde 16/11/2026, pedido e custo aprovados pelo dono:
  "conteúdo real e o que realmente vai mover naquele dia", ~US$ 10 por mês)**: `scripts/site-textos.mjs`,
  chamado pelo `site-dados.mjs` com `--redigir=abertura|fechamento`. Monta um PACOTE FECHADO de fatos
  em texto (B3, juros e câmbio, exterior pelo Yahoo na hora, agenda, CVM, manchetes por empresa e RSS
  gerais do Valor, InfoMoney, Money Times, Estadão e Bloomberg Línea), o Opus 5.5 (`MODELO_REDACAO`,
  esforço médio) escreve título, linha fina e 4 a 6 parágrafos, e `conferir` recusa número, ticker ou
  NOME PRÓPRIO que não esteja no pacote e termo de recomendação. Uma segunda tentativa com os erros;
  falhou, fica o texto automático (o modelo fixo de antes). Resultado em `cache/site-textos.json` pelo
  id do post, reaproveitado por todas as rodadas; no máximo 4 tentativas por id. Quem redige: a rodada
  da manhã (`SO_SITE=manha`, sem cotação do dia) a abertura, às 8h30, com repescagem às 8h50 que só roda
  se a abertura do dia não saiu redigida e publicada (desde 17/11/2026, pedido do dono: "deveria sair 8:45,
  não 10 e pouca"; era uma rodada só, às 8h15, e a de 17/11 esgotou o tempo e só saiu às 10h01); a das
  18h20 e, se ela faltou, a da noite o fechamento. A página do texto lista as manchetes usadas (`fontes`). Medido no primeiro
  teste: US$ 0,17 por texto, 1 tentativa. O primeiro teste pegou "Dario Durigan Moretti" onde a
  manchete dizia "Moretti": daí a conferência de nomes. Ensaios sem gravar:
  `SITE_SEM_IMPRENSA=1 SITE_TEXTOS_PREVIA=1 node scripts/site-dados.mjs --redigir=abertura` (só o
  pacote, em `cache/site-textos-pacote-<tipo>.txt`, sem API) e `SITE_TEXTOS_TESTE=1` (chama a API e
  mostra o texto sem gravar). Os dois regravam `research/dados.js` sem o preço do dia.
  **Tempo esgotado tenta de novo na mesma rodada (17/11/2026).** A chamada (por streaming, com o prazo valendo
  para a resposta inteira) tinha 290 s; às 8h18 desse dia ela esgotou, o código só repetia quando a conferência
  recusava o texto, e como só a rodada da manhã redige a abertura, o automático ficou no ar até as 10h08. A mesma
  redação refeita às 9h59 levou menos de um minuto e meio por tentativa: lentidão daquele momento, não o
  conteúdo. Agora erro de rede ou de tempo ganha uma segunda tentativa 10 s depois, e cada tentativa tem até 7
  minutos (`PRISMA_CLAUDE_TEMPO_MS` posto pelo `site-textos.mjs` só no processo local; os 290 s são limite
  das Functions da Vercel, que param aos 300 s, e continuam valendo nelas). Para refazer à mão a abertura que falhou: `SITE_SAIDA=<arquivo> node scripts/site-dados.mjs
  --redigir=abertura` grava o texto no cache sem tocar no pacote, e a rodada seguinte publica.
  **O automático é notícia, não lista (mesmo dia; o dono leu a reserva e perguntou se "essa bosta" era IA).**
  Lide com o pregão anterior (variação, nível redondo e "pela primeira vez desde", só com 20 pregões ou mais
  de distância, pela série do Ibovespa do pacote), a agenda do dia e o destaque da semana (com o feriado), as
  empresas (balanços, último dia com direito a provento, pagamentos), o Sistema de valor e as maiores altas e
  baixas. `SITE_SEM_TEXTOS=1` ensaia o automático sem trocar pelo texto do cache.
  Feriado da B3 em dia útil: a rodada da manhã ainda redige uma abertura (não há lista de feriados aqui).
- **Panorama: um texto novo também em dia sem pregão (desde 20/11/2026, pedido do dono no feriado da Consciência
  Negra: "lá fora o mercado tá sendo massacrado.. dólar subindo... e n estamos noticiando isso. O ideal seria ter
  uma notícia nova todos os dias")**: `scripts/site-panorama.mjs`. Até ali, dia sem pregão não tinha rodada e a home
  ficava com a abertura do pregão seguinte, escrita na véspera. Agora o `site-agendado.sh` pergunta
  `node scripts/site-panorama.mjs --turno` e roda `SO_SITE=panorama` (`site-dados.mjs --panorama`, sem cotação do
  dia, publica só o `research/dados.js` como as rodadas do pregão): no feriado em dia útil, manhã (8h30), tarde
  (13h) e noite (18h20, depois do fechamento de Nova York); no sábado a partir das 10h (a semana que passou) e no
  domingo a partir das 17h (a semana que vem). Uma vez por turno (`turno` em `cache/site-textos.json`, id
  `panorama-AAAA-MM-DD`): cada turno REESCREVE o texto do dia com o que surgiu, e as outras rodadas do launchd saem
  sem fazer nada. O plist ganhou sábado 10h05 e 12h e domingo 17h30, 18h20 e 20h; para tirar o fim de semana,
  apague as cinco entradas de Weekday 6 e 0 e recarregue (`launchctl bootout` e `bootstrap`).
  - Pacote: o último pregão da B3, o exterior do Yahoo na hora em grupos (Nova York com os futuros e o VIX, Europa,
    Ásia, Treasury em pontos-base, DXY, commodities, bitcoin) e o **Brasil lá fora**: dólar negociado no exterior
    (`BRL=X`), EWZ e os ADRs (PBR, VALE, ITUB, BBD, NU, EMBJ, ABEV, SBS; o da Embraer é EMBJ, ERJ não responde mais),
    as notícias das 40 maiores empresas e as manchetes gerais de 30 horas, a agenda de hoje e do próximo pregão. No
    fim de semana, a semana na B3 (Ibovespa e maiores altas e baixas em cinco pregões) e cinco sessões lá fora. O
    pacote diz se Nova York está aberta, fechada ou ainda não abriu, e o prompt só deixa escrever "fechou" com ela
    fechada. Mesma conferência da abertura (número, ticker e nome do pacote).
  - Falhou duas vezes: fica a versão anterior do dia; sem nenhuma, um texto automático só com os números
    (`automatico`, com as três manchetes mais novas como fontes). Medido: US$ 0,25 no primeiro (uma recusa
    por "Frankfurt", nome fora do pacote) e US$ 0,18 no de notícia. Uns US$ 3 por mês com os fins de semana.
  - **É notícia, não boletim de cotações (mesmo dia; o dono leu a primeira versão: "tem que ter alguma imagem.. tem
    que ter as notícias e acontecimentos. Não só tacação de número.. tá louco?")**. A primeira tinha capa de números
    (o S&P 500 grande e o exterior em lista), a tabela "Lá fora" com 36 linhas e uma linha fina de cotações. Agora o
    pacote começa pelas manchetes; o prompt manda cada parágrafo abrir por um acontecimento, com um ou dois números de
    apoio e nada de cotações em série; a redação devolve também `capaKicker` e `capaTitulo` (a legenda da foto) e
    `fotos` (três ids do catálogo, ver "Fotos das capas" abaixo; até as 18h20 de 20/11/2026 era `tema`, uma de 13). "Por que importa" só quando a manchete diz: a primeira redação
    escreveu "serve de alerta para o setor de IA", leitura dela.
  - Na tela: tipo `Panorama` em `P.posts` (o mais novo do cache, se for de depois do último pregão, vai em toda
    rodada), selo PANORAMA, a FOTO com o acontecimento por cima (como a abertura), na home e na página
    (`capaFoto`; o "Baixar imagem" leva a foto dentro do SVG), "Ler o panorama"; o de hoje abre o quadro da home a
    qualquer hora, o de antes vai depois da abertura e do fechamento. Na página, ao lado do texto, 12 cotações da hora
    dele e a agenda do próximo pregão. VIX e Treasury com a cor ao contrário (subir é ruim para a bolsa).
  - **Sem "Os fatos do dia"** (22/11/2026, pedido do dono: "n precisa colocar essas coisas nas nossas notícias"): de
    20 a 22/11 a página do panorama abria com 3 a 5 cartões de acontecimentos, cada um com o veículo, a hora e o link
    "Ler a reportagem". Saíram da página e da redação (`destaques` no esquema, na conferência e no automático); o
    panorama guardado de antes ainda tem o campo, e o site o ignora. A lista "Fontes" no pé do texto continua.
  - Ensaio sem API: `SITE_TEXTOS_PREVIA=1 SITE_SAIDA=<arquivo> node scripts/site-dados.mjs --panorama` (pacote em
    `cache/site-textos-pacote-panorama.txt`); refazer o turno à mão: `SITE_PANORAMA_FORCAR=1`. Testes em
    `tests/site-panorama.test.mjs`.
- **Fotos das capas: 54, escolhidas pela redação (desde 20/11/2026, pedido do dono: "seja mais criativo nas fotos
  das matérias")**. Eram 13, uma por tema, escolhidas por palavra do título; quase todo dia caía na tela de cotações
  ("bolsa"), e a home mostrava a mesma foto em duas ou três matérias seguidas.
  - Catálogo em `research/fotos-capa.js` (script comum: `window.FotosSite` no site, carregado antes do app.js, e
    `globalThis.FotosSite` nos scripts de Node, como o `comparar-ranking.js`): id, foto do Unsplash, o que mostra,
    quando usar e grupo. As 41 novas foram baixadas do Unsplash em 20/11/2026 com o aval do dono (licença livre,
    1600 x 840, 8,1 MB): Wall Street, Fed, Casa Branca, chips, data center, ouro, bitcoin, petroleiro, plataforma,
    posto, contêineres, Europa, Japão, real, São Paulo, bancos, Três Poderes, STF, siderurgia, celulose, gado, cana,
    energia, hidrelétrica, construção, aviação, varejo, saúde, indústria, supermercado, mineração, colheita,
    impostos, negócios, ferrovia, pagamentos e a bolsa em queda e em alta. Foto nova entra no catálogo E na pasta,
    com o mesmo nome (`tests/fotos-capa.test.mjs` confere os dois lados); o nome tem hífen, e o "Baixar imagem"
    casa `[a-z0-9-]`.
  - A foto é escolhida numa chamada À PARTE, depois de o texto passar na conferência (`escolherFotos` em
    `site-textos.mjs`: título, legenda, linha fina e primeiro parágrafo mais o catálogo; Sonnet em esforço baixo;
    medido US$ 0,002 a 0,009 e 3 s): `fotos`, três ids, da mais específica para a mais geral. Falhou, sai sem `fotos`.
    Prazo próprio de 30 s (`tempoMs` no `chamarClaude`, que aborta o pedido): o texto só é gravado depois dela.
    **Não volte o catálogo para o prompt da redação**: na primeira versão ele ia junto, e o panorama da noite de
    20/11/2026 foi recusado duas vezes pela conferência, a segunda por "Washington", nome que só estava na descrição
    da foto da Casa Branca (US$ 0,29 sem texto novo; ficou a versão das 18h20).
  - A abertura devolve também `capaKicker` e `capaTitulo`, a legenda da foto na home, para foto e legenda contarem o
    mesmo fato. A legenda é conferida à parte (`legendaDaCapa`): recusada, o texto fica e a legenda volta a ser o
    evento principal da agenda (`principalDoDia`), como antes. Sem a legenda da redação, a foto segue a da agenda
    (`opcoesDeFoto` põe as fotos do evento antes das escolhidas pela redação): nada de petroleiro sob "Boletim Focus".
  - Sem `fotos` (texto de antes, automático): `porTexto`, pelas palavras da legenda, do título e da linha fina:
    assunto específico primeiro, na ordem em que aparece, e só depois o genérico (bolsa, dólar). Sigla e nome que
    em minúscula são palavra comum (IA, Vale, Lula, STF) só casam em maiúscula. No fechamento, a foto da bolsa
    segue o dia: velas vermelhas na queda de 0,5% ou mais, verdes na alta.
  - A home não repete foto: o carrossel passa as já usadas (`usadas`), e cada matéria fica com a primeira opção
    livre, depois outra do grupo (as três da bolsa, as quatro do petróleo), depois uma das gerais.
- **Seguir, Focus do dia, hora real e feriados (16/11/2026, pedido do dono)**: "Seguir" (ação) e
  "Seguir carteira" guardam no navegador (`prisma.seguindo`, `prisma.seguindo.carteiras`); as ações
  seguidas abrem a faixa do topo da home, antes das vistas. "Alerta" e "Avisar no rebalanceamento"
  dizem que o e-mail chega com as assinaturas (`data-assinar`), porque não há login nem envio. O Focus
  vem do BCB a cada rodada do site (`scripts/_focus.mjs`, o mesmo do `bw-macro`), não só na da noite:
  o boletim de segunda sai às 8h30. A hora do post redigido pelo Claude é a da redação. Calendário da
  B3 em `scripts/_feriados-b3.mjs` (nacionais, 20/11, 24/12, 31/12, Carnaval, Sexta-feira Santa,
  Corpus Christi; `EXTRAS` para o que mudar): o `site-agendado.sh` não roda em dia sem pregão e o
  próximo pregão do site-dados pula feriado.
- **Gráficos interativos e evolução de um indicador (desde 16/11/2026, pedido do dono)**: `G.barras`
  mostra a dica (categoria e valor) ao passar o mouse ou tocar, com área de toque na coluna inteira
  (sem `<title>`); `G.linha` usa eventos de ponteiro (tocar mostra o valor). Na página da ação, linha das
  demonstrações (`tr[data-evo]` no `tabelaRes`), dos indicadores ano a ano e os indicadores do cartão de
  valuation (`[data-ia]`, chave do `IA_LINHAS`) abrem `abrirEvolucao`: barras da própria linha (sem conta
  nova), último, contra o período anterior (de lucro para prejuízo não vira %), crescimento médio ao ano
  ou média, máximo e mínimo, e a coluna de 12 meses/Atual à parte. **Visitante vê só os períodos que a
  tabela mostra a ele** (quem chama corta pelo `RES_VISIVEL`); "Ver como" e troca de rota fecham a janela.
  P/L, P/VP e EV/EBITDA da tabela de múltiplos trocam o gráfico mês a mês (`regAtivo`).
- **Preço do dia no navegador (desde 16/11/2026, pedido do dono)**: entre as rodadas, a página pede
  de 5 em 5 minutos, no pregão (10h05 às 18h30, e não depois da rodada do fechamento), o último negócio
  da B3 pelo `/api/cotacao-b3?site=1` (cache de 4 min na Vercel, `s-maxage`: a B3 recebe no máximo um
  pedido por lista a cada 4 min, com qualquer número de visitantes). Só os papéis marcados na tela
  (`data-vp` preço, `data-vd`/`data-vds`/`data-vpill` variação, `data-vq` carimbo): Ibovespa e ações da
  faixa, cartão do Ibovespa e vistos da home, topo da página da ação. Troca `preco` e `ret.d1` em
  `EMP` e `M.ibovNivel`/`M.ibovD1`; indicadores, retornos de prazo, valor de mercado e potencial
  seguem os do pacote. Trava (`REF`): o fechamento anterior da B3 (preço / (1 + variação)) tem de
  bater em 1% com o nosso, medido antes da primeira troca; feriado devolve o pregão anterior e nada muda.
  Papel novo marcado na tela? Basta o atributo; o roteador chama `atualizarAoVivo(true)` a cada página.
- **Resultados completos na página da ação (desde 15/11/2026, pedido do dono: "os dados devem ser
  completos")**: DRE, balanço, fluxo de caixa e indicadores, anual e trimestral, de todos os períodos
  que a companhia entregou à CVM (desde 2010 e 2011). A página baixa `historico/balancos/<PREFIXO>.json`
  (etapa 2 do histórico longo, o mesmo arquivo do Prisma interno; ver a seção dela) e, sem ele, desenha
  o resumo do `dados.js`. Colunas do mais novo para o mais velho numa grade contínua: trimestre que a
  companhia não entregou vira coluna vazia ("não entregou"), em vez de o 3T sair colado no 1T seguinte;
  trimestre com `mesesDoFluxo` diferente de 3 fica de fora. No anual, a primeira coluna é a de 12
  meses (os quatro últimos trimestres seguidos somados, com o balanço do último). Linha sem número
  diferente de zero em período nenhum some (banco sem lucro bruto, empresa sem operação
  descontinuada), e caixa livre não aparece para banco e seguradora (`nao`). Visitante vê os 5
  últimos exercícios e os 8 últimos trimestres (`RES_VISIVEL`; o resto desfocado, `.res-pro`) e não
  baixa a planilha; assinante baixa CSV para o Excel (ponto e vírgula, vírgula decimal, R$ mil, fonte
  na última linha). Linhas e rótulos em `DEMONSTRACOES` no `research/app.js`. O `G.barras` deixa o
  número só na barra destacada quando não cabe (a dica de cada barra tem o valor) e, no trimestral,
  rotula o eixo em múltiplo de 4 (sempre o mesmo trimestre de cada ano).
- **O `G.linha` do site quebra a linha onde o valor é vazio** (pedido do dono, 15/11/2026): mês sem
  múltiplo (prejuízo, lucro de 12 meses que não fecha) não vira reta ligando os dois lados, como a
  ALLD3 de jul/22 a fev/23 no "P/L nos últimos 5 anos". Cada trecho tem a sua linha e a sua área, e
  ponto solto entre dois vazios vira pontinho. Série de preço não tem vazio no meio (o pacote repete o
  último preço), então os gráficos de cotação seguem inteiros.
- **Múltiplo mês a mês na página da ação (15/11/2026)**: o cartão do múltiplo da régua (P/L, P/VP ou
  EV/EBITDA) tem janelas 5A, 10A e Máx e lê `multiplos` do arquivo de balanços (etapa 3 do histórico
  longo: `{d, pl, pvp, evEbitda, basePl, distorcaoPl, acoes}`, desde 2011), que não tem os buracos do
  `e.mt` do pacote (ITR antes de 2023). Sem o arquivo, fica o `e.mt` e só o 5A. Quando ele chega, a
  tabela "Múltiplos e indicadores" e a lente "Valor" passam à mesma série de 5 anos do gráfico, para os
  três números da página baterem (`janelaDoMt`, `multLinhasHtml`, `lenteDeValor`). No P/L, os meses de
  `distorcaoPl` (um trimestre acima de 60% do lucro dos quatro, ou um resultado negativo abaixo de
  -20%, a regra do app) ficam sombreados em âmbar (`faixas` do `G.linha`), com a nota de qual
  trimestre e quanto. E quando, na janela, a quantidade de ações (`acoes`, degrau) se afasta mais de
  10% da de hoje, a nota diz o ano e quanto, e que o múltiplo de cada mês usa a quantidade daquela
  data (Vale com 1,26 vez em 2011; Localiza com 0,65 a 0,70 antes da Unidas).
- **Segundas classes no site (24/11/2026, mesmo pedido: a PETR3 girava R$ 835 milhões por dia sem página).**
  O universo é uma linha por empresa, a do papel mais líquido. Agora ele calcula também cada outra ação ou
  unit da empresa e grava em `cache/universo-classes.json` (gitignored). Esse arquivo fica fora de
  `empresas`, para percentil, ranking e setor contarem a empresa uma vez só.
  - **É da classe:** preço, retornos, risco, proventos, DY e DY por ano, e LPA e VPA por papel.
  - **É da empresa:** valor de mercado, balanços, múltiplos (o P/L é o mesmo nas duas classes, valor de
    mercado sobre lucro) e fatores. Os fatores levam `fatDe`, o papel pelo qual foram medidos.
  - **Não passa de uma classe para a outra:** o consenso das casas, o Sistema de valor e o raio-X.
  - **Montagem no site-dados:** `montarEntrada` monta a página nos dois casos. A classe mostra "A equipe
    cobre a PETR4" e "O Sistema lê a PETR4", com link; a página tem o chip da classe (ON, PN, Unit) e
    "Também negocia como".
  - **Não se repete:** a outra classe não entra como par, e comunicados à CVM e proventos da abertura
    saem uma vez por empresa.
  - **Em 24/11/2026:** 32 classes, entre elas PETR3, BBDC3, ITUB3, KLBN4, SAPR4, CYRE4 e RENT4. CYRE4 e
    RENT4 são PN do Novo Mercado vindas de bonificação; as ON estão "EB" no COTAHIST. O site ficou com 373
    páginas e 4,9 MB.
- **BDRs no site (desde 15/11/2026, pedido do dono: "é pra eles estarem no Research, como as outras
  ações")**: entram pelo mesmo corte das ações (`doSite`, em `scripts/_site-regras.mjs`, a regra única do
  site-dados e do derivados: giro de R$ 1 milhão por dia até 23/11/2026, R$ 200 mil desde então, pedido do
  dono: "todos os BDRs e stocks da bolsa, os que tenham liquidez minimamente decente"; 341 páginas em
  23/11/2026, eram 255; ranking, mapa, amplitude e setores do dia seguem com R$ 1 milhão; segundas classes abaixo), 67 em
  15/11/2026, com `tipo: 'bdr'`, o nome do `app/js/nomes.js`, o código lá fora (`us`, do
  `cache/bdrs-sec.json`), os indicadores da companhia lá fora (passo 8b do universo, SEC) e o resumo do
  balanço dela (`laFora`, da `ficha.historicoLaFora`, em USD). A recomendação vem do Guia de BDRs
  (`coberturaPublica('bdrs')`, `guia.livro`), os quatro BDRs do Guia de Ações (ROXO34, INBR34, XPBR31,
  AURA33) seguem com a dele. O fechamento, a amplitude e os setores do dia continuam só com a bolsa
  brasileira (`tipo !== 'bdr'`): conferido que os textos e números do mercado saem idênticos com e
  sem os BDRs. Sem Sistema de valor (é só CVM) nem comunicados da CVM. Na página do BDR: selo "BDR de
  NVDA" no topo; o rodapé da Nossa visão diz de qual guia vem a recomendação (`guia.livro`) e, sem ela,
  não cita guia (os BDRs do Guia de Ações sem recomendação, como INBR34, não são do Guia de BDRs); as
  demonstrações são o `laFora` na moeda dele (`moedaRes`/`emMoeda`: US$ na maioria, € na ASML34, R$
  na XP), com a SEC como fonte na nota, no subtítulo e na planilha. BDR sem `laFora` (12 em 15/11)
  diz que o balanço lá fora ainda não está na base, e a página não busca `historico/balancos/` para
  BDR: o arquivo é da CVM, e o prefixo do BDR pode cruzar com o de uma companhia daqui (JBSS32 x JBSS3).
- **Busca grande no topo (17/11/2026, pedido do dono: "o botão de procurar ações deve ser maior, é um
  foco do site")**: o topo são três faixas IRMÃS no `index.html`, não mais um `header` só: a linha do
  logo e da busca (`.topo`), o menu (`.topo-menu`, com o `#nav` do computador e o `#nav-movel`) e a
  faixa (`.fita`). A busca (`#abrir-busca`) é o maior elemento da primeira linha, no meio, com até
  680 px (eram 177 px, 14% da barra, com o texto cortado, porque o menu de sete itens dividia a linha);
  a grade tem as pontas com pelo menos a largura do conteúdo e quem cede no aperto é a busca. Grudar
  é por faixa: gruda a primeira linha e a faixa embaixo dela (`top: var(--topo)`), e o menu sobe com
  a página, em todas as larguras. No computador o topo fixo continua com os 102 px de antes; no
  celular, onde o menu em pílulas também era fixo, ele caiu de 144 para 102 px (pedido do dono no
  mesmo dia, depois de ver que com as abas da página da ação o fixo somava 193 px; agora soma 151).
  O menu se alcança voltando ao topo, pelo logo ou pela busca, que lista as páginas. No celular o
  logo é só o símbolo (até 640 px) e a busca fica com o resto
  (255 px a 375). O campo é um botão: `abrirBusca` posiciona a caixa de busca por cima dele, na mesma
  largura (campo de 420 px ou mais; abaixo disso a caixa abre no meio, como antes). Sem nada
  digitado, a caixa mostra "Vistos por você" e "Mais negociadas" (`maisNegociadas`, pela liquidez
  média): a lista fixa de cinco tickers com o título "Mais buscadas" saiu, aqui e no campo do
  comparador, porque o site não mede busca.
- **Altura do topo fixo é `--fixo`, nunca um número** (17/11/2026): a linha do logo mais a faixa, 100
  px em todas as larguras. Tudo que gruda embaixo usa a variável (`.subnav-envolve`, `.acompanha`, o
  `scroll-padding-top` do `html`), e o JS lê a mesma régua por `topoFixo()` (o recuo do `html` menos
  60) para o clique nas abas, a aba ativa, a miniatura presa e o `?rolar=`. Antes eram 100, 150, 190
  e 120 escritos à mão, e enquanto o menu do celular foi fixo (topo de 144 px) as abas de seção da
  página da ação grudavam a 100 px e ficavam escondidas atrás dele. Se alguma faixa voltar a ser fixa
  numa largura, é o `--fixo` dessa largura que muda, e o resto acompanha. Quando a seção muda, a aba
  dela rola para dentro da tela (as abas rolam de lado no celular).
- **Ação e cripto cabem em celular de 320 px (24/11/2026; iPhone SE, Galaxy pequeno)**: a página rolava de lado.
  Medido no `webkit-ler` a 320, passavam: os sete períodos do gráfico (`#faixas`, `#cr-faixas`: 291 px), a chave
  "Resultado | Balanço | Fluxo de caixa | Indicadores" (`#res-dem`, 305; 321 num celular de verdade), os três
  botões do topo (298, e 317 com "Seguindo", de quem segue) e "5 anos | 10 anos | Desde 2010" (`#ia-janela`), que
  ficava ao lado do título e ia até 357 px também a 360, com cada botão quebrado em duas linhas. Até 360 px os
  períodos e a chave levam 7 px de cada lado em cada botão (o mesmo do `#etf-faixas`, em `etf.css`), e os botões
  do topo 6 px de folga e de espaço (`estilo.css`; a fileira da cripto em `cripto.css`); até 640 px o cabeçalho
  de `#s-indicadores` quebra linha e a janela desce para baixo do título, inteira. Conferido a 320, 360 e 375 em 12
  páginas de ação (com BDR e segunda classe) e 4 de cripto: nada passa do `clientWidth`, fora o gráfico de linha.
  - **O gráfico de linha tem no mínimo 280 px** (`Math.max(280, el.clientWidth)` no `G.linha`, `graficos.js`): a
    320 ele começa em 39 e vai até 319. No `webkit-ler`, com a barra de rolagem fixa de 17 px (`clientWidth` 303),
    isso marca 16 px a mais; num celular de verdade (320, sem barra) termina dentro da tela, e os números do eixo
    ficam dentro do cartão. Não é o gráfico desenhado antes de a barra aparecer.
  - **No `webkit-ler` a regra de até 360 px também vale a 375**: a barra de 17 px entra na conta da `@media`
    (375 vira 358). Num celular de 375 ela não vale, e tudo cabe sem ela.
  - O "Fluxo de caixa" continua quebrando em duas linhas abaixo de uns 390 px (três a 320): é como a chave cabe.
    Grade 2 x 2 ou rolagem de lado são escolha de desenho, não feitas.
- **Mapas do S&P 500 e do Nasdaq-100 (`#/mapa/sp500` e `#/mapa/nasdaq100`, desde 20/11/2026, pedido do
  dono: "adicionar um SP500 heatmap também, e um da nasdaq")**: `research/mapas.js` e `research/mapas.css`
  (prefixo `me-`), desenhados pelo `G.mapa` do Ibovespa, sem mudança nele. Chega-se pelo seletor do
  mapa da home (ver abaixo) e pela busca. São duas peças:
  - **A base** (`scripts/mapas-eua.mjs`, `npm run mapas:eua`, na rodada da noite depois dos derivados,
    ~10 s): `historico/mapas/<índice>.json` com empresa, setor, tamanho do bloco e um retrato das
    cotações. S&P 500: carteira diária do ETF SPY da State Street (o PESO no índice) e o setor pelos onze
    ETFs setoriais da mesma casa, que juntos têm exatamente as empresas do índice. Nasdaq-100: lista e
    valor de mercado da própria Nasdaq (`api.nasdaq.com/api/quote/list-type/nasdaq100`), e o bloco é o
    VALOR DE MERCADO, não o peso (o índice limita o peso das maiores, e a carteira do QQQ da Invesco
    respondeu 406). Por isso a média do mapa do Nasdaq fica a uns décimos do índice (-4,03% contra -4,25%
    em 20/11/2026) e a do S&P 500 bate (-2,47% contra -2,48%): é a conferência que o script imprime.
    Base com cara de resposta parcial não é gravada (`conferirBase`), e fica a da noite anterior.
  - **A cotação do dia** vem da CNBC direto no navegador de quem abre (`quote.cnbc.com`, as 503 do S&P
    500 numa chamada de 53 KB, `access-control-allow-origin: *`), de 2 em 2 minutos com a aba visível.
    As rodadas do site não servem para isso: sobem só o pacote da B3, e em feriado daqui rodam três
    vezes com a bolsa de lá aberta (o pedido nasceu num feriado assim). Sem resposta, ou com menos de
    80% das empresas, fica o retrato da base, com a data dele na frase.
  - **O retrato da base não aparece antes da cotação de agora** (pedido do dono, 23/11/2026: o mapa mostrava
    as cotações de dias anteriores e, segundos depois, as novas; "tem que mostrar apenas o corrente"). O
    `ligar` segura o "Carregando" até a primeira resposta da CNBC; o retrato só entra se ela falhar ou passar
    do prazo (10 s, `prazoMs`, que vale para toda consulta: antes uma CNBC pendurada travava o laço com
    `buscando` verdadeiro). A última cotação ao vivo de cada índice fica guardada: voltar a ele em menos de
    2 minutos (a home e a página do mapa usam o mesmo `ligar`) mostra a de agora na hora. Medido no Chrome
    em 23/11/2026: menos de 1 s de "Carregando" e, na volta ao mesmo índice, 31 ms.
  - **A CNBC devolve 403 ao navegador do preview do Claude** (User-Agent com `Claude/`) e ao curl sem
    User-Agent de navegador, e o console mostra isso como erro de CORS. Não é: Chrome, Safari, Firefox e
    os navegadores de dentro do Instagram, do Facebook e do Telegram recebem 200. Para ver a cotação ao
    vivo no preview, use o tamanho de celular (preset `mobile`), que troca o User-Agent; para conferir
    no motor do Safari, com User-Agent de iPhone ou de computador, `scripts/webkit-ler.swift` (foi
    assim que o site no ar foi conferido em 20/11/2026, nas duas larguras).
  - **O pedido tem de continuar simples** (GET sem cabeçalho próprio): a CNBC responde 403 ao OPTIONS.
  - **Classes da mesma empresa viram um bloco** (Alphabet, Fox, News Corp). No S&P 500 os pesos somam;
    na lista da Nasdaq cada classe já vem com o valor de mercado da empresa INTEIRA, e vale o maior,
    nunca a soma.
  - **O setor da tabela de ações da Nasdaq não é o GICS** (dava 42,5% do S&P 500 em tecnologia): só
    entra para as ~15 empresas do Nasdaq-100 que não estão no S&P 500.
  - **Só a variação do dia**: semana, mês e ano de 500 empresas não têm fonte gratuita (o Yahoo
    respondeu 429).
  - Formato da CNBC: `change_pct` vem "UNCH" para quem não mexeu, os números têm vírgula de milhar e a
    hora vem com o fuso sem dois-pontos ("-0500"), que a página normaliza antes de ler.
  - **O estado e a hora do pregão vêm das AÇÕES, não do índice.** Depois do fechamento de 20/11/2026 a
    CNBC seguiu dando o S&P 500 e o Nasdaq-100 como `REG_MKT` (25 minutos depois ainda dava), com a
    hora andando junto com o relógio, e a página dizia "Pregão aberto"; as ações já estavam em
    `POST_MKT`, com a hora do fechamento. Vale o estado mais comum das ações e a cotação mais nova do
    dia mais comum entre elas (`lerCotacoes` na página, `cotacoesDaCnbc` no script, que por isso grava
    "Retrato de 20/11 às 18h05" e não a hora em que rodou; o dia mais comum é para uma ação com
    negócio fora de hora não mudar o pregão das outras). "Pregão aberto" pede `REG_MKT` e cotação com
    menos de meia hora; qualquer outro estado é "Bolsa fechada · pregão de DD/MM". Os estados de antes
    da abertura e do fim de semana ainda não foram vistos. A hora é sempre a da cotação, nunca a de
    agora. O preço das ações ainda muda uns 15 minutos depois do fechamento (a Apple foi de 342,85 às
    16h00 de lá para 342,56 às 16h15, o fechamento oficial): retrato tirado antes disso fica a
    centésimos do número final.
  - Clicar num bloco não sai da página: mostra a empresa no quadro embaixo do mapa (no celular não há
    balão) e troca o endereço para `#/mapa/<índice>/<TICKER>`. Empresa com BDR no site (`e.us`) ganha o
    logo, o nome daqui e o botão "Ver o BDR".
  - **Na home, o cartão do mapa troca de índice** (20/11/2026, pedido do dono: "substituir pelo do ibov,
    apertando um botão"): seletor Ibovespa | S&P 500 | Nasdaq-100 no cartão do mapa
    (`Mercado.estado.mapaDe`, que vale enquanto a página não é recarregada; o padrão é sempre o
    Ibovespa). Com um índice de lá somem os períodos (só há o dia), o subtítulo vira a frase das
    cotações e o pé ganha a variação do índice e o link para a página do mapa; o clique num bloco leva
    a essa página, com a empresa escolhida. O que não pode quebrar: há um laço de cotação só
    (`VIEWS.mapa.ligar`, o mesmo da página), e cada troca desliga o anterior antes de ligar o seguinte,
    porque o seletor não passa pela limpeza do roteador; a base que chega depois de a pessoa voltar ao
    Ibovespa não pinta nada; a home não pede a base nem a CNBC enquanto ninguém escolhe um índice de
    lá; e os seletores ficam numa linha só deles, embaixo do título, porque ao lado dele o do índice
    mudava de lugar quando o do período sumia, embaixo do dedo de quem tinha acabado de clicar.
  - **No cartão da home, só as maiores, e todo quadrado com o nome** (22/11/2026, pedidos do dono, com o print das
    500: "metade disso aí n dá p nem p ler o nome... remova as que tenha pouco peso"): `legivel` no `ligar` e no
    `G.mapa` (research/graficos.js, `soOsLegiveis`) desenha as N maiores, com N o maior em que TODOS os blocos mostram
    o ticker, pela régua do próprio desenho (`arrumarBloco`) e no tamanho de agora; o subtítulo diz "as 38 maiores de
    500". Medido com os pesos de 20/11/2026: S&P 500 com 38 empresas no cartão de 660 x 512 (tela de 1440), 23 no de
    501 x 461 (1024) e 18 no celular; Nasdaq-100 com 25 e 18. A régua mudou três vezes no dia, pelo que ele viu:
    variação em 90% dos blocos e logo em 80% deu 12 a 23 empresas ("aí eu acho que vc aloprou.. dá pra colocar mais
    empresas aí"); ticker em 85% deu 36 a 84, com um bloco em sete sem nome ("eu preciso saber AO MENOS, o nome de
    todos os quadrados.. se n, n tem lógica colocar"); ficou ticker em todos. A conta não piora sempre com N, por
    isso a busca vai de 1 em 1 e para depois de 15 tentativas seguidas sem todos os nomes. A página do mapa continua
    com todas. **O mapa do Ibovespa do cartão também** ("o mesmo se aplica ao ibov", mesma data), em todos os
    períodos; ele não tem página com todas.
  - **Ticker em pé** (mesma data, "n mas aí da pra colocar mais ações.. bote um pouco mais"): com todo quadrado com
    nome, o limite era o bloco alto e estreito (o RAIL3 com 30 x 94 px, e o ticker deitado pede 40 de largura). No
    cartão (`logoPequeno`), bloco mais alto que largo em que o ticker deitado não cabe leva o ticker de lado, de baixo
    para cima (`.tm-txt.em-pe`, writing-mode vertical e giro de 180°), sem variação nem logo. Medido com os dados de
    20/11/2026: Ibovespa de 26 para 41 empresas em tela larga, de 23 para 32 na intermediária e de 13 para 25 no
    celular; em tela larga, S&P 500 de 38 para 72 e Nasdaq-100 de 25 para 35. Letra de 8 px e menos folga entre os
    setores também foram medidas e não mudavam a tela larga: o que segurava era a largura do bloco, não a letra.
  - **Logo no cartão da home**: com `legivel`, logo de 16 px nos blocos médios, onde o de 22 não cabe, e, se o logo
    não cabe junto com a variação, o bloco fica com logo e nome (a variação segue na cor e no balão); o dono pediu
    "nome e logo da grande maioria". **Logos das maiores sem página de BDR no site** (`LOGO_LA_FORA` em
    research/mapas.js, "pode baixar os logos que faltam", mesma data): 27 ícones da brapi pelo código do BDR
    (JNJB34, COWC34, PGCO34, CSCO34, HOME34...), conferidos um a um numa folha renderizada; ficaram de fora a
    PepsiCo (o PEPB34 da brapi é um globo que não é o logo dela), a Linde (o L1NE34 é outra empresa) e a ARM (sem
    ícone). São as que faltavam entre as 60 maiores do S&P 500 e as 40 do Nasdaq-100; abaixo disso o bloco do
    cartão não tem lugar para logo. Teste em `tests/mapas-eua.test.mjs` (arquivo existe, SVG sem script).
  - **A variação só aparece se couber na largura do bloco** (`cabeSub`, mesma data): o "-13,3%" da AMD saía
    cortado no bloco estreito do celular. Conferido com os dados do Ibovespa de 20/11/2026 nos três tamanhos:
    nenhum bloco do mapa dele mudou. Testes: `tests/mapa-legivel.test.mjs` (o graficos.js num contexto do vm).
  - **Em feriado da B3 a base não é refeita**: a rodada da noite sai em "sem pregão novo" antes do
    passo, e o retrato fica o da última noite com pregão aqui. A cotação ao vivo não depende disso.
  - Pendência de lançamento, junto com a B3 e os logos: o uso dos nomes dos índices, das carteiras e
    das cotações (S&P, Nasdaq, State Street, CNBC) entra na conferência jurídica.
  - Testes: `tests/mapas-eua.test.mjs`, com dado fictício e sem rede (as contas, a base e o laço de
    cotação, que roda com a rede e a página de mentira).
- **Criptomoedas (`#/cripto` e `#/cripto/<SÍMBOLO>`, desde 24/11/2026, pedido do dono: "adicionar as principais
  criptos também pra conseguirmos pesquisar e ver gráfico. bota top 10 marketcap")**: `research/cripto.js` e
  `research/cripto.css` (prefixo `cr-`), no molde dos mapas; o app.js só registra a rota, a busca e a lista.
  - **As 50 maiores desde 25/11/2026** (bloco 7 das melhorias; eram 10, `QUANTAS`, `CRIPTO_QUANTAS` no ensaio). Moeda sem
    série no Yahoo nem na Binance (Mantle, Rain em 25/11/2026) fica na lista com o retrato da CoinGecko e a página diz por que
    não tem gráfico. A faixa do topo pede as 40 maiores; a página pede pelos ids as que ficaram sem preço de agora.
  - **Base** (`scripts/historico-cripto.mjs`, `npm run historico:cripto`, na rodada da noite depois dos mapas, ~25 s):
    `historico/cripto/lista.json` e um `<SÍMBOLO>.json` por moeda (`d`, `c`, `fonte`). A LISTA sai do valor de
    mercado da CoinGecko (`/coins/markets`), nunca à mão: as dez maiores sem stablecoin (a categoria "stablecoins"
    da própria CoinGecko, mais as conhecidas para a noite em que ela recusar) e sem token de outro ativo (`FORA`:
    embrulhado, em staking, ouro, o empréstimo tokenizado Figure Heloc), a regra que a faixa do topo já seguia; a
    categoria de ativos reais da CoinGecko não serve, tem Chainlink e Stellar. Em 24/11/2026: BTC, ETH, BNB, XRP,
    SOL, TRX, HYPE, ZEC, XMR, DOGE (fora USDT, USDC e Figure Heloc). A posição é na lista: a Hyperliquid é a 7ª
    aqui e a 10ª na CoinGecko, e a página diz as duas.
  - **Série: Yahoo Finance `<SÍMBOLO>-USD`**, em dólares, com o cabeçalho de pedido do `historico-velas-fora.mjs`
    (`User-Agent: Mozilla/5.0`: o de Chrome completo levou 429). É a mais longa grátis: o bitcoin desde 2014, as
    outras desde 09/11/2017 (Solana 2020). A CoinGecko grátis só dá 365 dias e a CryptoCompare pede chave. Código
    que o Yahoo não conhece sai da busca dele (a Hyperliquid é `HYPE32196-USD`; a busca também devolve ETFs
    tokenizados com o tipo de cripto), e só vale cripto em USD com o preço de agora a 8% do da CoinGecko; o código
    achado fica na lista. Fonte que falha deixa o arquivo da noite anterior (não troca de fonte no meio: a série
    viraria USDT e mudaria de começo). A Binance (contra USDT) só para moeda nova sem arquivo: o XMRUSDT parou em
    20/02/2024, quando ela tirou o Monero, e o HYPEUSDT só existe desde 24/09/2026. Só dia UTC fechado (21h de
    Brasília): o último ponto do Yahoo é o preço de agora. Em feriado e fim de semana a rodada da noite não chega ao
    passo, e a série fica até o último dia útil (o gráfico emenda o preço de agora no fim).
  - **Na tela**: preço de agora pela CoinGecko que a faixa do topo já pede (`receberVivas`), pedida de novo se tiver
    mais de 3 minutos e de 2 em 2 minutos com a aba visível; sem ela, a Binance da moeda aberta (ticker de hoje, a
    15% do último fechamento); sem nenhuma, o último fechamento com a data. Mesmos períodos das ações (`FAIXAS`,
    `inicioDaJanela`); moeda mais nova que a janela diz "desde". Fonte e datas escritas embaixo do gráfico. Busca:
    símbolo, nome ou id da CoinGecko; "cripto" traz as dez; símbolo ou nome inteiro põe o grupo antes das ações,
    para o Enter abrir a moeda. Em dólar, como a faixa. Testes: `tests/cripto-site.test.mjs`.
  - **Logo** (24/11/2026, pedido do dono: "coloca os logos das criptos também"): a cópia do site em
    `research/logos/<SÍMBOLO>.svg`, o PNG da CoinGecko reduzido a 128 px dentro de um SVG, conferido em fundo claro
    e escuro (o do XRP é um X preto num quadrado branco). Moeda que entrar na lista depois fica com o endereço da
    CoinGecko (`data-reserva` no `logoCripto`) até ganhar o arquivo; sem os dois, o símbolo. A faixa do topo usa
    o arquivo do BTC e do ETH.
  - **Velas e gráfico avançado** (24/11/2026, pedido do dono: "pq não tem gráfico de vela pras criptos? o gráfico
    avançado?"): o arquivo de cada moeda traz `o`, `h`, `l` e `v` (volume em dólares; na Binance, o oitavo campo,
    em USDT) alinhados com `d`, da mesma chamada ao Yahoo, e a página tem o botão "Gráfico avançado" da página da
    ação (`carregarGraficoAvancado` e `IC` vão do app.js para o `pagina` do cripto.js). O diário é o
    `diarioDaMoeda`: arquivo de antes das velas vira a linha do fechamento; a vela do dia UTC aberto
    (`velaDeHoje`) é a da Binance (`klines` de 1 dia) fechando no preço de agora, e sem ela (Monero) a abertura no
    último fechamento. Refeita sem remontar quando o preço de agora muda. A escolha do botão é a mesma chave da
    página da ação (`prisma.site.graficoAvancado`).
- **ETFs (`#/etf` e `#/etf/<TICKER>`, desde 24/11/2026, pedido do dono: "conseguimos colocar ETFs não? no Prisma. Os
  da bolsa do Brasil pelo menos")**: `research/etf.js` e `research/etf.css` (prefixo `etf-`), no molde das criptos; o
  app.js só registra a rota, a busca e a página na lista. Item ETFs no menu, depois de Ações. O Prisma interno já tinha
  a página de ETF (a tela Ativo); faltava o site. **Fica fora da regra das ações (`doSite`)** de propósito: ela alimenta
  o derivados, a rodada da cotação do dia e o `empresas` do pacote, que conta amplitude, destaques, setores e o
  fechamento (todo filtro `tipo !== 'bdr'` passaria a contar ETF como bolsa).
  - **Base** (`scripts/etfs-dados.mjs`, `npm run etfs:dados`, na rodada da noite depois das criptos):
    `historico/etfs/lista.json`. Entra a linha `etf` do universo que está numa lista OFICIAL de ETFs da B3 (renda
    variável ou cripto, `fundsListedProxy/Search/GetListFunds`, typeFund `ETF` e `ETF-CRIPTO`; páginas de 60, 200 volta
    vazio) e gira o piso de página (`LIQUIDEZ_DO_SITE`). O tipo `etf` do universo é dedução (BDI 14) e erra: os FI-Infra
    "ISENTO" e o CDII11 caem nele, e os BDRs de ETF americano (terminação 39) também. Em 24/11/2026: 108 páginas (91 de
    renda variável, 17 de cripto); de fora, com o motivo em `fora`, 39 BDRs de ETF, 8 FI-Infra, 4 fora das listas da B3
    (XFIX11, USDB11, BNDX11, GOAT11) e 4 abaixo do piso.
  - **ETF de renda fixa não tem página**: os 78 da lista `ETF-RF` da B3 não têm uma linha no COTAHIST (B5P211, IMAB11,
    LFTS11, FIXA11 e BDAP11 conferidos no de 2026, contra 222 pregões do BOVA11). A página diz isso e quantos são.
  - **Cadastro da CVM** (`cache/cvm_registro.zip`, o que o simulador-fundos rebaixa por semana): CNPJ, gestora,
    administradora, custodiante, situação e patrimônio com a data. ETF é classe `FIIM` e NÃO entrega o informe diário
    (nem cota nem patrimônio diário: o `inf_diario_fi` só tem FIF). O casamento é pelo NOME OFICIAL inteiro (o da B3
    igual ao da classe ou do fundo na CVM, sem acento, pontuação e espaço), nunca por nome parecido: os 108 casaram com
    um CNPJ só, e o CNPJ que a B3 dá (`GetDetailFund`) bateu em BOVA11, IVVB11, HASH11 e NDIV11. O `Data_Inicio` da
    classe é a adaptação à CVM 175 (2025), não o começo do fundo: "negocia desde" é o primeiro pregão do
    `historico/precos/`. O nome de exibição sai do oficial por regra (`nomeDeExibicao`: "iShares Ibovespa", "It Now
    IDIV"); o oficial da B3 e da CVM vem cortado em 100 letras.
  - **Rendimentos** (`GetListedSupplementFunds`, os 12 meses que a B3 mostra, só a cota negociada pelo ISIN):
    `cache/etfs-b3-rendimentos.json`, cada fundo guardado 7 dias, até `ETFS_B3_MAX` (40) consultas por rodada, 2 s
    entre elas, e a primeira falha para a rodada (é o host que corta o IP). **Com `Accept: application/json` a B3 devolve
    o JSON dentro de uma string** (o mesmo do suplemento dos BDRs): `pedirJson` lê de novo. Em 24/11/2026, 13 dos 108
    distribuem (SPYI11, QQQI11, NDIV11, DIVD11, COIN11...). Soma de 12 meses pela data com, a régua do site (365 dias):
    o SPYI11 pagou 13 vezes nela (25/11/2025 e 17/11/2026 entram). `rend: null` é "ainda não consultado" ou fundo que
    a B3 não reconhece (`nada` no cache, contado no log: nunca vira "não pagou"); consultado e sem pagamento, a ficha diz
    "nenhum nos 12 meses que a B3 mostra". A B3 publica o valor na unidade da cota da data com: `escalaNaData` o leva à
    escala de hoje pela razão ajustado/bruto do preço (`cache/historico-precos.json`), como o provento dos BDRs; em
    24/11/2026 nenhum dos 13 teve evento na janela. As datas que a página imprime são as de Brasília (`diaSp`): pelo
    UTC, a rodada das 21h30 carimbava o dia seguinte. **O valor é BRUTO**: o rendimento distribuído por ETF tem 15% de IR
    retido na fonte (Lei 14.754/2023, art. 24 e 26, conferido no texto da Câmara em 24/11/2026), e o cartão diz isso.
  - **BDRs de ETF e ETFs americanos** (24/11/2026, pedidos do dono: "Sim, coloque" e "eu quero também os ETFs lá de
    fora em si, como QQQ, IVV.. ou ao menos os maiores"): `scripts/etfs-fora.mjs` (`npm run etfs:fora`, na noite depois
    do `etfs:dados`) grava `historico/etfs/fora.json` e `historico/etfs/eua/<TICKER>.json`. **Arquivos à parte da
    `lista.json` de propósito**: `historico/` sobe a cada 30 minutos, antes do código, e uma página velha leria tudo como
    reais da B3. A página junta as duas (`juntar`); sem a de fora, fica a da B3.
    - **BDRs de ETF** (grupo `bdr`): a linha `etf` do universo terminada em 39, com giro de página; fora quem tem salto
      de preço sem evento (`saltoSemEvento`, 35% num pregão). Em 24/11/2026: 37 (SIVR39 e ARGT39 abaixo do piso). O ETF
      lá fora NÃO é escrito à mão: candidato pelo nome (`chaveDeEtf`: "ISHARES BITCOIN TRUST" = "iShares Bitcoin Trust
      ETF"), na lista dos 500 maiores ou na busca do Yahoo, e só fica ligado se o preço de lá vezes a PTAX sobre o do BDR
      for estável nos últimos 60 pregões (`ligacaoPelaParidade`, 5% da mediana). 35 ligados, com razões redondas (40 BDRs
      por cota do IVV, 4 do IAU, 3 do IBIT); TBIL39 (sem nome igual no Yahoo) e BSHV39 (razão a 5,1%) ficam sem a
      ligação. Dividendos pelo complemento do emissor (`GetListedSupplementCompany`, só `codeCVM` maior que zero conta: a
      B3 devolve um nome qualquer para código inexistente), por BDR e já sem o imposto retido nos EUA, na escala de hoje
      pelo `escalaNaData`. Conferido à mão no desdobramento de 3:1 do BSOX39 (05/11/2026): a B3 NÃO corrige o valor
      antigo (R$ 0,0281 por BDR antigo em 14/09/2026 = US$ 0,325 por cota do SOXX / 39,5 x dólar x 70%), e a escala de 1/3
      está certa.
    - **ETFs americanos** (grupo `eua`, em DÓLARES): os 60 maiores por patrimônio (`ETFS_EUA_N`) no filtro do Yahoo
      (todos os ETFs dos EUA por `fundnetassets`, 500 guardados em `cache/etfs-eua-lista.json`, refeita com mais de 20
      horas), mais os que têm BDR ligado: 89 em 24/11/2026. O filtro é um POST com cookie de `fc.yahoo.com` e o "crumb" e
      vai pelo Node (com o User-Agent de Chrome inteiro deu 429; com `Mozilla/5.0` passou na tarde de 24/11/2026).
      **Recusado, a lista guardada é refeita pela cotação de hoje** (`v7/finance/quote`, GET com `{crumb}`, 100 por
      pedido, pelo buscador do macOS; `listaDaCotacao`): os mesmos campos e, no mesmo dia, os mesmos valores (500 de 500
      iguais e os mesmos 60 maiores no ensaio de 24/11/2026), na ordem do patrimônio de hoje, com a data do filtro em
      `filtroEm`; sem as duas, fica a anterior. Quem não volta na cotação fica com os números guardados: só o filtro tira
      um ETF da lista, porque as velas de quem sai são apagadas. **O filtro recusado não para o Yahoo da rodada**: é
      prevenção (o filtro passou pelo Node na tarde de 24/11/2026, mas no mesmo dia o crumb foi recusado ao Node com o
      User-Agent do Safari, e até então a recusa pararia também as velas). Taxa e dividend yield vêm em pontos
      percentuais do Yahoo e ficam em fração. Velas desde 2000 (`velasDoYahoo`, `codificar` e `emendar` do historico-velas-fora.mjs, sem mexer
      nele), ~14,7 MB nos 89; a noite emenda 25 dias e a cada 30 baixa tudo. Gráfico e busca vão pelo buscador do macOS
      (`jsonDoYahoo` do `scripts/_yahoo-apple.mjs`, com o fetch do Node de reserva), uma consulta por segundo, e o 429
      que sobra das novas tentativas para o Yahoo na rodada (ensaio de 24/11: os 89 em 2 min 30 s). Cotação do dia: a CNBC no navegador
      (`urlDasCotacoes` e `lerCotacoes` do mapas.js), com a trava do último fechamento das velas a 1% (a CNBC devolve 403
      ao preview do Claude; com o tamanho de celular, que troca o User-Agent, responde).
    - **Orçamento da B3 dividido**: os dois scripts somam as consultas do dia (data de Brasília) em
      `cache/etfs-b3-orcamento.json`, até 40.
  - **Na tela**: lista com Na B3 (os três grupos daqui), Renda variável, Cripto, BDRs de ETF e EUA, filtro por código,
    nome e gestora e colunas que ordenam (reais e dólares nunca na mesma ordem: EUA é aba própria); a página tem cotação,
    gráfico (com Ibovespa e CDI nos daqui: os arquivos `IBOV.json` e `CDI.json` do mesmo calendário), gráfico avançado
    (`velasDoPapel` do app.js nos daqui, as velas do Yahoo nos de lá, e a vela de hoje), giro, volatilidade, rendimentos
    ou dividendos, o cadastro (CVM, BDR ou Yahoo) e os outros do grupo. **O retorno é só do preço** e a página diz isso.
    O preço do dia é o `/api/cotacao-b3?site=1` (até 80 papéis por pedido), com a trava do topo das ações (fechamento
    anterior da B3 a 1% do último do arquivo, e só depois dele) e mais uma: em feriado a B3 devolve o pregão anterior,
    que passa na de 1% quando mexeu menos que isso; preço idêntico ao último fechamento com variação é cotação velha e
    não entra (a regra dos "parados" do site-dados). A lista (~100 KB) desce na primeira busca ou ao abrir a
    página. **Logo da gestora** (24/11/2026, aval do dono: "Sim, coloque"), em `research/logos/etf/` (153 arquivos,
    210 KB): nos daqui e nos BDRs de ETF, o SVG do icons.brapi.dev do próprio código (já é a marca: iShares, It Now,
    Trend, Investo, Hashdex...), e os seis sem logo lá (VTBR11, VTUS11, S1BK11, XVAL11, REAL11, TUDO11) levam o mais
    comum da mesma gestora; nos americanos, um por marca (`marca-<nome>.svg`, pelo começo do nome, `MARCAS_EUA`): iShares,
    VanEck, Global X, Schwab e State Street do brapi (os dois últimos pelo BDR da empresa, SCHW34 e S1TT34), Invesco e
    Dimensional do ícone do próprio site num quadrado branco, e a Vanguard com o "V" recortado do logotipo oficial
    (Wikimedia Commons, File:Vanguard.svg) por uma diagonal rente à perna direita, porque o site dela só tem o favicon
    de 32 px. Conferidos numa folha, os 234; nenhum tem script nem link externo. Marca nova sem arquivo (um ETF da
    JPMorgan que entrar entre os maiores, por exemplo) fica com o código num quadrado na cor do grupo.
  - Ensaio: `ETFS_SAIDA=<arquivo>` e `ETFS_FORA_SAIDA=<pasta>` (os caches em `cache/` são gravados igual: não vão ao
    ar), `ETFS_SEM_B3=1`, `ETFS_SEM_REDE=1` e `ETFS_SEM_FILTRO=1` (a rodada com o filtro do Yahoo recusado). Testes:
    `tests/etfs-dados.test.mjs` e `tests/etfs-fora.test.mjs`.
- Logos das empresas em `research/logos/` (SVG do icons.brapi.dev, sem script; AUAU3 usa o da PETZ3
  e NATU3 o da NTCO3; 27 de empresas americanas sem página de BDR aqui, pelo código do BDR, para o mapa dos EUA:
  `LOGO_LA_FORA`) e a marca em `research/marca/`. Endereços absolutos (`/research/...`). O site acha o arquivo
  pelo ticker (`LOGOS` no app.js é a lista do pacote, das carteiras e do Ibovespa) e, sem arquivo, mostra as
  iniciais. Em 24/11/2026 entraram mais 67, das empresas e dos BDRs que chegaram à lista, conferidos um a um numa
  folha (pedido do dono: "baixe o logo de todas as empresas novas que chegaram"). O INBR34 usa o do INBR32,
  porque a brapi não tem o código novo.
  **Nenhum ticker fica sem logo, e nada é à mão (30/11/2026, pedido do dono).** `npm run logos` (`scripts/logos.mjs`, regras
  em `_logos.mjs`) monta a lista de tudo que o site mostra e procura para quem não tem arquivo: outra classe da empresa,
  brapi, Financial Modeling Prep pelo código lá fora (PEPB34, SKHY34, ANTH34), CoinGecko e, no FII, a mesma gestora pelo CNPJ
  e o ícone do site dela (endereço do cadastro de gestores da CVM, com o favicon do Google de reserva), e por último a
  administradora. Roda toda noite depois dos ETFs e grava em `historico/logos/` (sem fonte fica em `sem-fonte.json`, com nova
  tentativa em 7 dias); com `--repo` grava em `research/logos`, para commitar. O front tenta `research/logos`, depois
  `historico/logos`, e só então as letras. Ícone errado visto na tela entra por hash em `RECUSADOS` (favicon padrão do
  Next.js no site da Urca, o da B3 no RZLC11). SVG de site de gestora é rasterizado: vem sem fundo e some num dos temas.
- O `server.js` abre o `index.html` de uma pasta que tenha um (o `research/`), como a Vercel. As
  demais rotas desconhecidas continuam caindo no app.
- Protótipo e estudo de origem: `prototipo/site` e `prototipo/estudo` (fora do git e do deploy).

## Páginas novas do site: o molde (desde 25/11/2026, melhorias da plataforma)

Juros, Economia, Mercados (e prêmio ADR/BDR), Aprender, Encontrar ações, Simulador, Agenda corporativa, Histórico das
recomendações, Guias setoriais, Temporada de resultados, Bancos emissores, Fundos de ações e Administradores e
controladores. Cada uma é um script comum em `research/<nome>.js` que deixa `window.Prisma<Nome>` e é registrado no
`app.js` como `VIEWS[rota]`; os dados saem prontos de `historico/<pasta>/` por um `scripts/site-*.mjs` na rodada da noite
(passo que não derruba os outros), com a fonte em `docs/fontes-e-licencas.md`. O molde que toda página nova segue:
- **Fonte e data no próprio cartão** (`.mq-fonte`): de onde vem o número e de quando é ("cotas até 06/11", "data-base
  06/2026", "fechamento de 24/11"). Número sem data não sai.
- **Uma voz só.** Quem recomenda é a equipe (Guia); o que o sistema calcula é fato, nunca compra ou venda: Bancos sem o
  nível do Research (ainda rascunho), Administradores sem ler intenção, Temporada em frases de modelo fixo.
- **Sell-side nunca sai**, e o Research não cita a The Link Investimentos.
- **Conferido a 390 px** sem rolagem lateral: tabela larga dentro de `.tabela-envolve`; fileira de botões que não cabe
  rola de lado (`#ac-filtro`, `#in-mes`).
- CSS com prefixo próprio em `research/mercados.css` (`mq-`, `ap-`, `en-`, `si-`, `ac-`, `gs-`, `tr-`, `rc-`); `mk-` já é
  das marcas de evento do gráfico.

## Ideias do OpenBB no site (desde 30/11/2026)

Pedido do dono ("adicione tudo") sobre o repositório OpenBB (Apache 2.0): nada dele é instalado; fontes e contas são
reescritas aqui, com a origem no comentário do arquivo. Passos na rodada da noite, num laço só no `cotacoes-diarias.sh`
(`for passo in ...`), cada um independente. Fontes em `docs/fontes-e-licencas.md`.

- **Composição dos ETFs americanos** (`npm run etfs:composicao`, `historico/etfs/composicao/`, `research/composicao.js`,
  cartão na página do ETF americano e do BDR de ETF ligado, cada ETF uma vez por semana). A Nasdaq que o OpenBB usa
  devolveu as linhas nulas (QQQ, SPY, IVV); vale o `topHoldings` do Yahoo pelo buscador do macOS. Ele não dá países nem a
  data da carteira, e nenhum dos dois é deduzido (sufixo do código não serve: `ITUB4` vem sem `.SA`). Ouro, prata, bitcoin
  e SGOV voltam zerados e ficam sem cartão (83 de 88 em 30/11/2026); setor só em fundo com metade em ações (o BNDX dizia
  100% num setor). Pasta à parte: `fora.json` e `eua/` sobem antes do código.

- **Rotação dos setores** (`npm run site:rotacao`, `historico/rotacao/rotacao.json`, `research/rotacao.js`, `#/rotacao`, com
  link em Mercados e Guias setoriais): força e impulso semanais contra o índice, em z-score das 52 semanas ANTERIORES a
  cada ponto. O `relative_rotation.py` usa z-score da amostra inteira (o passado desenhado muda a cada semana) e momento
  12 meses menos 1; aqui o impulso é a mudança da força em 4 semanas. Não usar na tela os nomes de marca (RRG, JdK). Três
  grupos: cestas de pesos iguais dos setores da B3 COM proventos (o Ibovespa é de retorno total; preço puro empurraria
  todo setor para trás), índices setoriais da B3, e ações dos BDRs em dólar contra o S&P (os dois só preço). As cestas são
  as empresas de hoje, e a página diz. Precisa de 112 semanas: a janela do pacote (três anos) basta por pouco.
- **Regime (tendência ou lateral)** no gráfico avançado e no Trader (`adx`, `choppiness`, `regime` em
  `grafico-avancado.js`): a barra é o ADX e a cor, a classificação do `signals/regime.py`, na mesma ordem de testes.

- **Derivativos de BTC e ETH** (`npm run cripto:derivativos`, `historico/cripto-derivativos/`, `research/deribit.js`, seção em
  `#/cripto/BTC` e `#/cripto/ETH`): API pública da Deribit, com CORS. DVOL desde 24/03/2021 (1.000 pontos por pedido, com
  `continuation`) e funding (744 horas por pedido, 180 dias na primeira rodada) vêm da noite; a foto da curva e das opções
  é pedida também no navegador e montada pela MESMA função `resumo`. Futuro e perpétuo são inversos (em aberto em
  DÓLARES), opção é em MOEDA: não somar. O `funding_8h` do resumo é de um instante e não é usado. A taxa ao ano do futuro
  só sai a uma semana do vencimento ou mais. Em fim de semana e feriado a noite não roda e o DVOL para no último dia útil.

- **Posições em futuros** (`npm run site:cot`, `historico/posicoes/`, `research/posicoes.js`, `#/posicoes`): COT da CFTC, 16
  contratos, dez anos, não comerciais. Tudo vem como texto; a data é a da TERÇA e o relatório sai na sexta (em 30/11/2026 o
  último era de 17/11, por causa do feriado americano). Código de contrato conferido pelo NOME no dataset: WTI é 067651,
  e há uma dúzia de contratos de WTI. A variação só sai contra a semana imediatamente anterior.
- **Vendidos a descoberto nos EUA** (`npm run vendidos:eua`, `historico/vendidos-eua/`, seção da página do BDR): FINRA,
  todas as bolsas. A da Nasdaq, que o OpenBB usa, só tem papel listado nela (JPM, TSM e NU voltam vazias). Série na escala
  de hoje pelos desdobramentos de `cache/sec/yahoo-splits.json` (Booking 25:1, KLA 10:1, Netflix 10:1). BRK-B é `BRKB`.
  Fatia sobre as ações da companhia, nunca "do float"; companhia de 20-F conta ações comuns e a FINRA conta ADRs (a
  Ternium dava 0,02%), então ela só tem fatia com a contagem em ADR. De assinante, como o aluguel (decisão do dono,
  30/11/2026): trava na tela e `vendidos-eua` em `PASTAS_PAGAS` (`_historico-pago.mjs` e `_assinaturas.js`).

- **Risco de cada posição** (`research/risco.js`, aba Rentabilidade da Minha Carteira e página das carteiras da casa):
  decomposição de Euler com os pesos de HOJE e os retornos de até 252 pregões (só preço), com `covariancia` e `desvio` do
  `metrics.js` sem mudar nada nele. Roda SEMPRE no navegador: a composição das carteiras da casa é conteúdo pago, e um
  arquivo com o risco por papel a entregaria na vitrine (sem composição, o cartão nem existe). O papel mais novo encurta
  a janela de todos; com menos de 60 pregões, ou preço parado há mais de dez, sai da conta e é listado.

- **Economia global** (`npm run site:global`, `historico/global/`, `research/global.js`, `#/global`, link em Mercados e
  Economia): quatro partes, cada uma com o seu arquivo e a sua falha; a que falta não aparece. A OCDE responde 500 ao
  `Accept-Language: *` que o fetch do Node manda (o cabeçalho vai escrito). O FMI é o `api.imf.org`; o datamapper antigo
  responde 403 a robô. Futuros do VIX pelo CSV de ajuste da Cboe, só os mensais (as semanais repetem o preço do mensal);
  `cdn-api.cboe.com` está bloqueado por Cloudflare para robô. **PortWatch**: o serviço da ArcGIS alterna entre responder
  e "Invalid URL" por períodos de minutos (cada conexão fica presa a um servidor: pedido com `agent: false`), até 40
  tentativas, 6 minutos por noite; cada rota é gravada
  por si, a mais velha primeiro, e a que falha fica com o dado anterior.

- **SEC na página do BDR** (`npm run sec:bdr`, `historico/sec-bdr/`, `research/sec-bdr.js`): receita por segmento, produto e
  região (dados estruturados do último 10-K), gestoras do 13F e compras e vendas do Formulário 4 em 12 meses. O
  `www.sec.gov` exige contato no User-Agent: variável `SEC_CONTATO`, SÓ no `.env.local`, nunca em código, teste, log ou
  commit; sem ela o passo termina sem fazer nada. Armadilhas medidas:
  - no mesmo eixo a companhia publica os produtos e os grupos deles: `quebraQueFecha` acha o maior conjunto que soma o
    total com a folga do arredondamento (com 0,5% a Oracle fechava com o grupo e as partes juntos), e o eixo que não fecha não sai
    (32 a 37 das 134 ficam sem: 20-F sem divisão, eliminações, um produto só);
    fatia da companhia só com a contagem da capa ou em ADR (GOOGL e BRK-B têm duas classes). Os segmentos às vezes trazem o eixo de consolidação junto;
  - Formulário 4: só P e S; exercício, imposto, doação e prêmio ficam fora. Formulário lido não muda e fica em
    `cache/sec/form4/`; a primeira carga pediu uns 8 mil arquivos (meia hora a uma hora) e a noite só busca os novos (`SEC_BDR_MAX`, 2.500);
  - 13F: zip trimestral de 100 MB, lido por `unzip -p` e apagado. O CUSIP vem do nome e do PREÇO do fim do trimestre (valor
    sobre quantidade a 1% do fechamento, na escala da época), porque tabela de CUSIP é paga. O nome vem invertido
    ("DISNEY WALT CO"); papel com menos de 40 gestoras é CUSIP errado e fica sem o cartão. Emenda RESTATEMENT troca o
    relatório, NEW HOLDINGS soma;
  - 403 ou 429 param a rodada. Fatores de risco: só o link do 10-K (traduzir ou resumir pede IA, que é paga);
  - de assinante, como os vendidos (30/11/2026): trava na tela e `sec-bdr` em `PASTAS_PAGAS`, nos dois arquivos.

## Relatório automático por empresa (seção Relatório da página da ação, desde 26/11/2026)

Pedido do dono depois da comparação com a Parla Research ("Sim" à primeira das três lacunas): o relatório escrito por
empresa que a Parla vende, só que automático. `scripts/site-relatorios.mjs` (`npm run site:relatorios`, na rodada da
noite depois do pacote do site, log em `~/Library/Logs/prisma-relatorios.log`) grava `historico/relatorios/<PREFIXO>.json`
e `indice.json`; `research/relatorio-empresa.js` (`window.PrismaRelatorio`, CSS `re-` no `estilo.css`) põe a seção logo
depois de Nossa visão, com a aba "Relatório". BDR fica de fora (o balanço é da SEC e o pacote não tem a CVM dele).

- **Pacote fechado, em texto** (`montarPacote` em `scripts/_relatorio-empresa.mjs`, puro): o perfil da CVM
  (`historico/empresas/`), o último trimestre contra o mesmo de um ano antes e o anterior, os doze meses, o balanço, os
  cinco exercícios, os indicadores e a bolsa do pacote do site (múltiplos contra a mediana mês a mês desde 2011 de
  `historico/balancos/`) e os comunicados à CVM de 180 dias, só o assunto, com id [C1]... Variações e margens já vêm
  calculadas: o modelo não faz conta. Ficam fora de propósito o crescimento médio de 5 anos (o da Petrobras dava 73% ao
  ano contra +3,2% no total dos exercícios do pacote) e o DY por ano; aviso da B3 sem assunto vira só a contagem.
- **A mesma conferência dos textos do site** (`errosDeConteudo`, exportada do `site-textos.mjs` para os dois): número,
  ticker e nome próprio fora do pacote recusam, e mais o veto de recomendação (`VETADO_RELATORIO`: barata, oportunidade,
  deve subir, preço-alvo, The Link...). Uma segunda tentativa com os erros; recusada, fica o texto anterior. Sonnet em
  esforço baixo, rótulo `site-relatorios` no limitador de IA.
- **Uma voz só**: o texto descreve fatos e diz que não é recomendação; o "Sobre a empresa" continua só com o dado da CVM
  (decisão de 15/11/2026). Sell-side e imprensa não entram no pacote (a marcação de empresa da imprensa é larga).
- **Quando reescreve** (`montarFila`): empresa sem relatório, pela liquidez; chave mudou (trimestre ou exercício novo na
  CVM, ou fato relevante novo, `chaveDe`), a mais recente primeiro, e mudança só de fato relevante espera 7 dias desde o
  último texto; texto com mais de 45 dias.
- **Orçamento do dono (26/11/2026)** (`orcamento`): US$ 12 na primeira rodada, no máximo US$ 4 por noite, enquanto houver
  empresa sem relatório; depois US$ 5 por semana. Sempre US$ 12 abaixo do teto mensal de IA de tudo (`FOLGA_DO_MES`),
  para não tirar a vez dos textos do site. Gasto por chamada em `cache/relatorios-custos.json`. Não subir sem ele pedir.
- Ensaio: `RELATORIOS_PREVIA=1` grava os pacotes de 5 empresas (ou as de `RELATORIOS_SO=WEGE,PETR`) em
  `cache/relatorios-pacotes/` sem chamar a API; `RELATORIOS_SAIDA=<pasta>` escreve fora do que vai ao ar;
  `PRISMA_RAIZ_DADOS=<pasta>` lê os dados de outra cópia. Testes em `tests/relatorio-empresa.test.mjs`.
- **PDF com a marca, micro e macro (desde 26/11/2026, pedido do dono: "um PDF e não um texto enorme; a pessoa baixa e
  lê se quiser; tem que ser um relatório muito bom, com micro, macro e nossa marca")**. `historico/relatorios/<PREFIXO>.pdf`,
  A4 de 5 a 6 páginas: capa escura com a manchete, números da capa, destaques e o preço contra o índice; depois A empresa,
  O último resultado, Balanço e caixa, Na bolsa, Setor e pares, Cenário econômico, comunicados e "Sobre este relatório".
  - **A foto dos números** (`montarDados` em `scripts/_relatorio-dados.mjs`, puro) vai no JSON (`dados`) e é o que o PDF
    desenha. Pares: o segmento da B3, subindo para subsetor e setor com menos de três (`paresDe`, sem BDR nem segunda
    classe). Cenário: Selic, IPCA, Focus (este ano e o seguinte), curva da ANBIMA, DI de jan/31, dólar, PIB, Treasury e
    Fed, de `cache/bw-macro.json` e do pacote do site. Commodity só onde o painel tem o preço que move o setor
    (`commodityDoSetor`: Brent, minério, ouro, soja); celulose, boi e açúcar não estão lá, e pôr outra no lugar seria
    inventar a relação. Sensibilidade ao juro e beta como medida do passado; o dólar fica de fora (sem significância).
  - **O texto ganhou Setor e pares e Cenário econômico** (`VERSAO_TEXTO = 2`): `textoDoContexto` entra no pacote fechado e
    a conferência é a mesma. O Focus é sempre "o mercado espera, segundo o Focus", nunca previsão do Prisma. Relatório da
    versão 1 entra na fila logo depois das empresas sem relatório (`antigos`) e conta como primeira rodada no orçamento.
  - **Desenho** em `scripts/_relatorio-pdf.mjs` (`htmlDoRelatorio`, puro; `VERSAO_PDF`): gráficos em SVG escritos ali,
    rodapé e número de página por caixas de margem do `@page`, `.abre` segurando o título da seção junto do primeiro bloco
    (sem isso o "Comunicados" ficava sozinho no pé da página). Impresso pelo Chrome sem tela no Mac (`imprimirPdfs`),
    sem API: toda rodada imprime quem não tem PDF, tem desenho de versão mais velha ou teve o texto reescrito
    (`precisaDePdf`); PDF com menos de 10 KB é recusado. Relatório da versão 1 sem `dados` ganha a foto do dia na
    primeira impressão. `RELATORIOS_SO_PDF=1` só imprime. Mudou o desenho: suba `VERSAO_PDF` e todos saem de novo.
  - **Preço do pregão em andamento** (`carimboDoPreco`, 26/11/2026): nas rodadas do pregão o pacote do site traz o
    preço e as variações do momento (`P.aoVivo`) e os múltiplos do último fechamento. O pacote do texto e o PDF dizem as
    duas datas ("cotação de 26/11/2026 às 15h45, com o pregão em andamento"; múltiplos no fechamento de 25/11); antes os
    dois saíam como "fechamento de 25/11" com o preço das 15h45. Foto sem `carimbo` num texto da versão 1 é refeita.
  - **Na página**: com `pdf` no JSON, a seção é um cartão com a capa em miniatura, os destaques e "Baixar o relatório
    (PDF)"; o texto fica na página, fechado ("Ler aqui"). Sem PDF, o texto aberto de antes.

## Guias em PDF no site (#/guia/acoes e #/guia/bdrs, desde 26/11/2026)

Pedido do dono: "quando abrir o guia de ações e guia de BDRs, já abrir direto pra aquele PDF, nem q seja um rascunho".
Os cartões do Guia de Ações e do Guia de BDRs da estante da home, a busca e os botões no topo de Ideias abrem o
documento do mês; a tabela interativa continua em `#/ideias/equipe`, com link na própria página.

- **É o PDF do Guia interno**, o mesmo `paginasDoGuia` e `folhasHtml` de `app/js/guia-pdf.js` (A4 deitado, com o
  `guia.css`), impresso pelo Chrome sem janela em `scripts/site-guias-pdf.mjs` (`npm run site:guias-pdf`). Vale a última
  edição PUBLICADA do livro e, sem ela, o rascunho, com a marca RASCUNHO e o aviso na página (`documentoDoGuia` em
  `api/_guia.js`, que tira a nota interna e o e-mail de quem editou, como o leitor do Guia).
- **Não é estático**: o PDF traz recomendação e alvo. Vai em `api/_guias/<livro>.js` (base64) com `_indice.js` (um
  `import()` literal por livro, como o `api/_relatorios/`), fora do git e em `GERADOS_PASTAS`, e sai por
  `/api/assinatura?acao=guia-pdf&livro=acoes|bdrs`: cobrança desligada, para qualquer um; ligada, Investidor ou Black
  (ou o login da casa com `casa=1`). `?acao=guias` dá o mês, o estado, a data dos preços e as páginas, sem o PDF.
- Roda toda noite e em todo `SO_DEPLOY` (não custa nada), log em `prisma-site.log`. Guia que falha fica com o PDF
  anterior; o script só sai com erro se os dois falharem. `GUIAS_PDF_SAIDA=<pasta>` ensaia sem tocar em `api/_guias/`.
- Na página (`research/guias.js`, CSS `gp-` no `mercados.css`): PDF dentro da página no computador; no celular, botão
  "Abrir o PDF" (o Safari do iPhone só mostra a primeira folha de um PDF embutido). Testes em `tests/guias-pdf.test.mjs`.
- **O PDF do site abre na capa do relatório; o Guia interno, não (27/11/2026).** `site-guias-pdf.mjs` chama
  `paginasDoGuia` com `capa: 'livro'` e `arte: { svg, fundo }` (de `research/capas-arte.js`, a arte da estante da home):
  uma folha escura na tinta do relatório, com o mês, o título, a data de elaboração, a data dos preços, a cobertura e a
  distribuição das recomendações (`.gui-capa-l` no `guia.css`; título em Archivo, que só o gerador do site carrega).
  `MARCA.comCapa` segue `false`: a aba PDF do Prisma interno continua abrindo na tabela, como a equipe pediu em
  11/11/2026. A arte entra como dado para o `guia-pdf.js` não ganhar import (ele é módulo do app, com `modulepreload`).
  O número de páginas do índice passou a contar a capa. A capa não leva a assinatura da casa (`peC(false)`).
  **Filho direto de `.gui-capa-l` ganha `position: relative`** (para ficar acima da arte): o que é absoluto ali (a marca
  d'água do rascunho, a luz, a arte) precisa dizer `position: absolute` de novo, senão entra no fluxo e empurra o logo
  para o meio da folha.

## Funil de assinatura do site (desde 24/11/2026, vale quando a cobrança ligar)

Hoje a cobrança está desligada (`PRISMA_COBRANCA` diferente de `1` na Vercel) e o site segue liberado, com o "Ver
como" mostrando os dois lados. Tudo abaixo foi feito para não mudar nada com ela desligada e passar a valer
sozinho quando ela ligar. Assinaturas: `api/_assinaturas.js` (webhook da Guru, plano de quem está logado).

- **Lado pago fora do pacote público.** `scripts/_site-separar.mjs` (`separar`, puro) parte a saída do
  `site-dados.mjs` em dois: o lado pago (recomendação e preço-alvo da equipe de cada papel, composição das
  carteiras recomendadas e proventos por papel delas) é gravado SEMPRE em `api/_site-pago.js`, que entra no
  bundle da Function e não é servido; o `research/dados.js` só vira vitrine com a cobrança ligada: `guia` nulo
  e `guiaV: { livro, alvo: true|false }` (existe recomendação, sem dizer qual), carteiras com `composicao: []`
  e `composicaoN`, `prov12.papeis: []` e `papeisN`, e `vitrine: true` no pacote. `guia` vira nulo de propósito:
  todo leitor do site já trata "papel sem recomendação". Desligada, o pacote sai campo a campo como sempre
  (teste de igualdade em `tests/site-separar.test.mjs`).
- **O gerador sabe se a cobrança está ligada sozinho** (`cobrancaLigada`): `PRISMA_COBRANCA` no `.env.local` do
  Mac ('1' ou '0') vale primeiro; sem ela, pergunta ao site no ar (`/api/assinatura?acao=config`,
  `PRISMA_SITE_URL` troca o endereço) e guarda a resposta em `cache/site-cobranca.json`; sem resposta, a última
  guardada; sem nenhuma, desligada. Ligar na Vercel basta: a rodada seguinte do site já sai em vitrine.
- **`api/_site-pago.js` no repositório é só a casca** (`export default null`). O gerador o regrava na pasta de
  trabalho a cada rodada, ele está em `GERADOS` e a rodada do pregão o copia junto com o `dados.js`. Não
  commitar a versão gerada. **No dia em que este código chegar ao `main`, as rodadas do pregão param até a noite**
  (a marca `.deploy-no-ar` foi feita com a lista antiga de `GERADOS`): fazer o merge depois das 18h20.
- **Rota** (mesma Function, `api/assinatura.js`): `GET ?acao=conteudo` entrega o lado pago pelo plano de quem
  pede (token do Supabase do público, opcional). Cobrança desligada: tudo, a qualquer um. Ligada: Essencial
  nada, Investidor a recomendação e o alvo, Pro também as carteiras; token inválido, banco fora ou erro é
  Essencial (nunca libera na dúvida). `POST ?acao=raiox` com `{ papeis }` devolve só números (quantos têm
  recomendação, quantas compras, neutros e vendas) e, com menos de 3 cobertos (`RAIOX_MINIMO`), nem a divisão.
  Com a cobrança ligada conta só a carteira guardada na conta (ver as decisões de 25/11).
- **No navegador, `research/plano.js`** (`window.PrismaPlano`, carregado depois do `dados.js` no site e no
  modo Trader): lê a configuração; com a cobrança ligada ou o pacote em vitrine, busca o conteúdo com o token
  e o encaixa no `window.PRISMA`; dispara `prisma:plano`, e o `app.js` aplica o plano real como TETO do "Ver
  como" (esconde o controle para quem é Essencial) e refaz a página no lugar. Com a cobrança desligada e o
  pacote completo: uma leitura da configuração, nenhum redesenho. A sessão é a da Minha Carteira
  (`window.MeuPrisma.token`, um renovador só na página; no Trader, que não a carrega, o `plano.js` renova e
  grava na mesma chave, e a Minha Carteira relê a mais nova).
- **Vitrine trancada**: na página do papel o bloco da equipe diz "A equipe tem recomendação e preço-alvo para
  PETR4", com enchimento neutro borrado (`.rec-oculta`, "R$ 00,00", nunca um rótulo plausível) e o botão
  Assinar; carteiras e Ideias têm o mesmo cuidado (`linhasOcultas`). `pro(html, titulo, texto, nivel, op)`
  aceita `op = { botao, origem, x }`.
- **Origem do clique**: todo link para `#/planos` marca de onde saiu (`data-origem` da trava, ou a rota:
  papel, carteiras, raio-x, relatorio para Ideias e a estante da home, comparar, home, trader), em `sessionStorage`, por duas horas. Com a cobrança
  ligada, o botão do plano abre o link de compra da Guru (`checkoutPorPeriodo` da configuração) com
  `utm_source=prisma`, `utm_medium=site`, `utm_campaign=<origem>`, `utm_content=<papel ou carteira>` e, para
  quem está logado, `source=<id da conta>`, que é o `source.source` que o `_assinaturas.js` lê como `src`.
  **Os nomes desses parâmetros no link da Guru ainda não foram conferidos num checkout real.**
- **Raio-X da Minha Carteira** (`raioXHtml` no `meu-prisma.js`): "A equipe tem recomendação para X dos seus Y
  papéis: A compras, B neutros e C vendas"; quais são, só para quem assina. Sem o lado pago no navegador, X
  sai do `guiaV` e a divisão vem da rota. `MOSTRAR_EQUIPE = false` tira o bloco.
- **Conta grátis**: convite discreto no topo da Minha Carteira para quem não entrou e tem o login disponível
  ("Agora não" fecha neste navegador); só aparece com a conta obrigatória desligada (ver as decisões de 25/11).
- **Alertas, sem envio**: `scripts/_alertas.mjs` (puro) e `node scripts/alertas.mjs [--carteira=arquivo |
  --papeis=A,B] [--anterior=guia.json] [--guardar]` imprimem em JSON os alertas do dia de cada carteira
  (mudança de recomendação ou de alvo entre a foto anterior do Guia e a de hoje, alvo atingido, fato
  relevante, data com). Lê as carteiras das contas só com `MEUPRISMA_SUPABASE_SERVICE` no `.env.local`.
  Falta o provedor de e-mail, que é decisão do dono.
- **Decisões do dono de 25/11/2026** ("o login deve ser necessário", raio-X e aluguel e opções "do jeito que
  você quiser"):
  - **Login antes da compra.** Com a cobrança ligada, o botão do plano de quem não entrou guarda a compra por
    meia hora (`prisma.site.compra-pendente`), leva à Minha Carteira para entrar e, nascida a sessão, vai sozinho
    ao link da Guru com o `source` da conta (`PrismaPlano.aposLogin`). Com o login indisponível, o aviso de que as
    assinaturas ainda não abriram. Sair da conta com a cobrança ligada recarrega a página (`aposSair`).
  - **Minha Carteira pede a conta só com a cobrança ligada** (`PRISMA_COBRANCA=1`; desde 26/11/2026, quando o login
    abriu a todos: exigir a conta antes trancaria quem já usa a Minha Carteira sem conta). Com a cobrança desligada
    a conta é convite. `MEUPRISMA_EXIGIR_CONTA=1` exige sempre, `=0` nunca.
  - **Raio-X**: com a cobrança ligada a rota exige a conta e conta SÓ a carteira guardada nela, lida com o token
    da própria pessoa (RLS); a lista do corpo é ignorada. Fecha a descoberta do rótulo comparando duas listas.
    Desligada, conta a lista do corpo, como antes.
  - **Sistema de valor**: a LEITURA (`veredito`, `explicacao`, `lucro`, `fora`, em `LEITURA_DO_SISTEMA`) sai de
    `v` na vitrine, fica `v.vV: true` e volta pela rota para Investidor e Pro (`pago.valor`). A régua, o múltiplo
    e a mediana, o desconto, o trimestre e a sensibilidade a juros e dólar continuam públicos, porque alimentam
    a lista "abaixo da própria história" da home, as lentes do Raio-X e o comparador. As contagens de
    `mercado.resumoValor` também ficam.
  - **Aluguel e opções são do Investidor**, como a tabela de planos já dizia: as duas seções da página do papel
    ficam atrás da trava para o visitante. A trava é visual (os arquivos de `historico/derivados/` seguem
    públicos); o ranking Mais alugadas e o quadro da home continuam abertos, como vitrine.
- **Planos na vitrine e cupom do Black (25/11/2026, pedidos do dono).** A tela mostra DOIS planos pagos, Investidor e
  Black ("senão vai ficar muita assinatura pro cara escolher"); o grátis saiu dos cartões e da tabela (fica uma linha
  para a Minha Carteira). **Só o nome mudou**: o Black é o plano `pro` do servidor e da Guru (com o Desafio de opções), e
  o nível continua `pro` no código; `NOME_DO_TOPO` no app.js é o nome na tela (travas, Ver como, planos). O
  `proSemDesafio` é a linha "Já é aluno do Desafio?" embaixo do cartão do Black (`PLANO_DO_BOTAO`). Preço por período
  em `PRECO_POR_MES` (centavos por mês), não mais por percentual; o semestral entrou no lugar do trimestral
  (`GURU_CHECKOUT_<PLANO>_SEMESTRAL`). O Black parte do Desafio a R$ 250 por mês em 2027: fica acima dele e abaixo da
  soma com o resto, e só tem semestral e anual (com o período em Mensal, o cartão mostra o semestral e diz isso;
  `periodoDoPlano`). Ele tem "Resgatar cupom": o preço de tela é o que paga quem não resgata, e o cupom (10%) vale na
  assinatura inteira, renovações também, então na Guru ele tem de ser recorrente. Com a cobrança ligada o botão só aparece se a rota de configuração informar o cupom
  (`GURU_CUPOM_BLACK`, `GURU_CUPOM_BLACK_DESCONTO` e, se o nome do parâmetro do link não for `coupon`,
  `GURU_CUPOM_PARAMETRO`), que tem de existir na Guru com o mesmo código e desconto; desligada, vale o da prévia
  (`CUPOM_DA_PREVIA`). O resgate fica na sessão do navegador e vai no link de compra e na compra guardada para depois
  do login. **O nome do parâmetro de cupom da Guru não foi conferido num checkout real.**
- **Arquivos pagos de `historico/` (25/11/2026)**: balanços desde 2010 (`historico/balancos/`), aluguel e opções
  (`historico/derivados/`) e bancos lá fora (`historico/bancos-fora/`) eram estáticos públicos com a trava só na
  tela. Regras em `scripts/_historico-pago.mjs` (puro), testes em `tests/historico-pago.test.mjs`.
  - **Lado pago no bundle**: `scripts/historico-pago.mjs` gera `api/_historico/` (um módulo por arquivo, com o
    JSON como texto, e `_indice.js` com um `import()` literal por arquivo, como o `api/_relatorios/`). São ~730
    arquivos e 38 MB, só no bundle da Function de assinatura, e cada pedido carrega um arquivo. Roda antes de toda
    cópia de deploy (rodada da noite e `SO_DEPLOY`), está em `GERADOS_PASTAS` e fora do git. Sem uma das três
    pastas em `historico/`, mantém o `api/_historico/` anterior.
  - **Vitrine na CÓPIA de deploy**: `--aparar=<cópia>/historico` troca cada arquivo pago pela versão do visitante
    quando a cobrança está ligada (a mesma `cobrancaLigada` do site-dados); desligada, não toca em nada. Balanços:
    os 6 últimos exercícios, 9 trimestres e 60 meses de múltiplos, sem as estatísticas da série inteira, com
    `vitrine: { anual, trimestral, meses, desde }`. Derivados: `{ t, vitrine: { aluguel, opcoes } }`, sem número.
    Bancos lá fora: o resumo, sem `bancos` nem `mudancas`. **A pasta de trabalho nunca é aparada** (o script
    recusa): ela é a fonte do lado pago. `ranking-aluguel.json` e `indice.json` seguem abertos.
  - **Rota**: `GET /api/assinatura?acao=arquivo&pasta=...&nome=...` devolve o JSON como texto. Cobrança
    desligada: a qualquer um. Ligada: Investidor ou Pro (token do público) ou, com `casa=1`, o login da casa com a
    área de ações (`barrarArea`), porque o Prisma interno lê os mesmos balanços (`baixarHistoricoLongo`). Sem o
    plano é 403 antes do 404: quem não tem não descobre o que existe.
  - **Leitores**: todos leem o estático como sempre e só vão à rota se o arquivo vier com `vitrine`
    (`PrismaPlano.completar` no site e no Trader; `comum.js` no Prisma interno). Com a cobrança desligada nenhum
    pedido novo acontece. O visitante vê Aluguel, Opções e o banco a banco trancados, com enchimento, e as travas
    de Resultados e Indicadores ficam à mostra mesmo sem coluna a mais no arquivo.
  - `--forcar-vitrine` apara uma cópia com a cobrança desligada, para ensaio. Análise com IA, setoriais e links da sala ainda não existem no
  site (os links já saem só para o Pro em `/api/assinatura`).
- **Cadastro e login do site (`research/conta.js`, 26/11/2026)**: o ponto único de entrada na conta
  (`window.PrismaConta`), carregado antes do `meu-prisma.js`. Testes em `tests/conta-site.test.mjs`.
  - **A chave**: aberta por padrão desde 26/11/2026 (sai como `login` em `/api/assinatura?acao=config`, que o
    `plano.js` já lê); `MEUPRISMA_LOGIN_ABERTO=0` na Vercel fecha, e aí só vale `?login=1` no navegador de teste. Desligada: nenhum pedido novo, topo igual, `#/entrar`
    diz que a conta abre em breve. Ligada: "Entrar" no topo e no menu do celular (`body.com-login`), e o selo com
    as iniciais leva a `#/conta`.
  - **Entrar**: Google (PKCE, como era) ou e-mail SEM senha. O e-mail usa `/auth/v1/otp` sem `code_challenge`, de
    propósito: o link abre em outra aba ou outro aparelho, onde o verificador do PKCE não existe. O link devolve a
    sessão no fragmento (`#access_token=`) e o código digitado vale por `/auth/v1/verify`. Recuperar o acesso é o
    mesmo caminho. **O código só chega se o modelo de e-mail do Supabase tiver `{{ .Token }}`** (os modelos
    "Magic Link" e "Confirm signup" padrão só trazem o link).
  - **A volta do login** (`lerVolta`): `?code=` (Google), `#access_token=` (link) e erro na query ou no fragmento
    (`error_code=otp_expired`: link vencido). O conta.js trata a volta antes de o roteador ler o endereço e leva a
    `#/entrar`; o `meu-prisma.js` não vê mais o `?code=`.
  - **Termos e privacidade (LGPD)**: caixa de aceite antes de entrar; o aceite fica na conta (`user_metadata.termos`
    = `TERMOS_VERSAO`, e `termos_em`). Sem o aceite a sessão não nasce: quem chega pelo link em outro aparelho, com
    conta antiga sem aceite, vê "Falta um passo". A caixa nunca vem marcada, e o aceite guardado no navegador
    (para atravessar a ida ao Google) é apagado quando vai para a conta e ao sair.
  - **O link do e-mail só entra direto no navegador que pediu aquele e-mail** (`pedidoConfere`, uma hora). Em
    outro, a tela pergunta "Entrar como fulano?" e espera o clique: sem isso, um link montado com a sessão de
    outra pessoa logaria quem clicasse na conta dela, e a Minha Carteira subiria a carteira local para lá. Mudou o texto de um jeito que pede novo aceite: subir
    `TERMOS_VERSAO`. Os textos de `#/termos` e `#/privacidade` são base, marcados "em revisão jurídica", com os
    campos `[A DEFINIR PELO JURÍDICO]`.
  - **Sessão**: continua na chave da Minha Carteira e renovada por ela ou pelo `plano.js`. Cada entrada ou saída
    dispara `prisma:conta`; a Minha Carteira escuta e larga a sessão em memória. Sair chama `/auth/v1/logout`.
  - **Compra**: o botão do plano sem sessão guarda a compra e leva a `#/entrar`; depois do login o `seguir()` chama
    `PrismaPlano.aposLogin()`, que vai ao link da Guru com `source=<id da conta>` e, se `GURU_CHECKOUT_PARAMETRO_EMAIL`
    estiver na Vercel, o e-mail nesse parâmetro. O vínculo por e-mail confirmado quando o `source` não volta já
    existia (`daPessoa` no `_assinaturas.js`).
  - **Supabase do público pausa sozinho no plano grátis** (26/11/2026: o endereço sumiu do DNS depois de uma semana
    sem uso, e o login inteiro parou sem aviso). Antes de lançar, plano pago ou uso diário garantido.
  - Ensaio: `scratchpad/supabase-falso.mjs` da sessão não fica no repositório; para refazer, um servidor que responda
    `authorize`, `token`, `otp`, `verify`, `user`, `logout` e `rest/v1/meu_prisma_carteiras`, com
    `MEUPRISMA_SUPABASE_URL` apontando para ele e `MEUPRISMA_LOGIN_ABERTO=1` no `server.js`.
- Ensaio local: `PORT=5181 PRISMA_COBRANCA=1 node server.js` com um `research/dados.js` de vitrine e o
  `api/_site-pago.js` gerados por `separar` (o `server.js` responde `/api/assinatura` e `/api/meu-prisma-config`).

## Painel de usuários do site (#/admin, desde 26/11/2026)

Pedido do dono: "um gerenciador de usuários para mim... ter liberdade de dar acessos e ver os usuários com acesso e
assinaturas vigentes". É o espelho da tela de Acessos do Prisma interno, no projeto Supabase do público (meu-prisma).
`api/_admin-site.js` (servidor, pela mesma Function de `/api/assinatura`, `?acao=admin-*`, desviado no começo do
`executarAssinatura`), `research/admin.js` e `admin.css` (prefixo `adm-`). Sem item no menu: só pelo endereço.

- **Quem entra:** conta do site com e-mail CONFIRMADO que está na tabela `site_admins` (RLS sem política, só a chave de
  serviço) ou em `MEUPRISMA_ADMINS` (fixos, a tela não remove). O resto recebe 403. Ninguém tira o próprio acesso.
- **Lista:** contas do Auth (`/auth/v1/admin/users`) juntadas às linhas de `assinaturas` pelo `user_id` ou pelo e-mail
  confirmado, a regra do `daPessoa`; quem comprou na Guru sem ter conta aparece como "sem conta no site".
- **Dar acesso** é uma linha da MESMA tabela `assinaturas`: `origem: 'manual'`, guru_id `cortesia-<uuid>`, status
  `cortesia` (que o `temAcesso` aceita), prazo opcional até o fim do dia em Brasília, `nota` e `por`. Vale para o
  e-mail mesmo antes de a conta existir. Encerrar põe `revogada` e `ate` agora, sem apagar.
- **Assinatura da Guru não se edita daqui:** `bloqueada: true` corta o acesso (o `temAcesso` a recusa) e o aviso
  seguinte da Guru não a desfaz (o upsert só grava as colunas que manda). A cobrança continua: cancelar é na Guru.
- A tabela `assinaturas` não existia no Supabase até 26/11/2026 (o webhook da Guru falharia): criada junto, com o SQL
  de `supabase/meu-prisma-assinaturas.sql`. Testes: `tests/admin-site.test.mjs`.
- **"Ver como" só para administrador** (26/11/2026, pedido do dono, que via a barra numa aba anônima):
  `?acao=admin-eu` devolve SEMPRE `{ admin }` com 200 e `private, no-store` (sem token, sem banco, token inválido ou
  falha: `false`, sem dizer por quê), com a mesma regra de quem entra no painel. O `plano.js` pergunta ao abrir a
  página, depois do login e ao sair (`conferirAdmin`, evento `prisma:admin`, `PrismaPlano.ehAdmin()`). O `app.js`
  abre sempre em `pro` e só com a confirmação põe `body.ver-admin` (a barra `.previa` some sem ela, por CSS com
  `!important`, porque o JS mexe no `style.display` dela) e aplica o modo de `?ver=` ou `prisma.site.ver`. No modo
  Trader a trava por `?ver=` também só vale para administrador; a do plano real continua.
- **Acesso ao painel** (26/11/2026, "e o painel cadê?"): link "Painel" na barra do "Ver como" e botão "Painel de
  usuários" na página Minha conta (`#/conta`), os dois com `data-so-admin`, escondidos por CSS sem `body.ver-admin`.
  `#/admin` aberto sem login mostra "Entre com uma conta de administrador" com Entrar (pela `PrismaConta.entrar`, que
  guarda a volta); conta que não é administradora recebe o recado e "Minha conta"; falha do servidor diz que é dele.
- **A chave de serviço precisa de GRANT nas tabelas.** Este projeto do Supabase não dá SELECT, INSERT, UPDATE e DELETE
  ao `service_role` em tabela criada por SQL (só REFERENCES, TRIGGER e TRUNCATE), e o PostgREST respondia 403 a
  `site_admins`: o painel dizia "não deu para conferir o acesso agora" com o dono logado e na lista, e o webhook da
  Guru também não gravaria em `assinaturas`. Concedido em 26/11/2026 (fim de `supabase/meu-prisma-assinaturas.sql`).
  Tabela nova lida pela chave de serviço leva o mesmo `grant`.

## Últimas notícias e a faixa escura da home (desde 02/12/2026)

Veio do site de teste (`~/prisma-plataforma`), com o aval do dono: a lista "Últimas notícias" dentro do quadro de
notícias da faixa escura da home, o receptor das notícias e o desenho novo da faixa.

- **Arquivos:** `api/ultimas.mjs` (casca da Function, a 19ª), `api/_ultimas.mjs` (toda a lógica: leitura tolerante do
  corpo, dedução por id ou conteúdo, banco e a rota), `research/plataforma.js` e `plataforma.css` (o cartão e a faixa),
  `tests/ultimas.test.mjs`. O `server.js` responde `/api/ultimas` chamando o mesmo módulo.
- **Rota:** `GET /api/ultimas?acao=lista` é aberta (só os campos limpos, sem o bruto, sem as de `tipo: teste`); `POST`
  com o segredo grava; `GET` com o segredo responde `{ok:true}`. Sem segredo, 401.
- **Variáveis (só os nomes):** `NOTICIAS_WEBHOOK_SECRET` (aceito em `Authorization: Bearer`, `X-Webhook-Secret`,
  `?token=` ou HMAC-SHA256 do corpo), `NOTICIAS_DB_TOKEN`, `SUPABASE_URL` e a chave pública (`SUPABASE_PUBLISHABLE_KEY`
  ou, aqui, a `SUPABASE_ANON_KEY` que o app já usa). Mesmos valores do site de teste, no `.env.local` e na Vercel.
- **Banco:** tabela `noticias_recebidas` no Supabase do Prisma (projeto `sextante`), sem acesso público. Grava e lê só
  pelas funções `noticias_gravar` e `noticias_listar`, com a chave pública e o `NOTICIAS_DB_TOKEN`, cujo sha256 fica em
  `noticias_privado.config`. Trocar o token: valor novo na Vercel e o sha256 dele nessa tabela. Sem banco (Mac sem as
  variáveis, testes), guarda em memória; na Vercel sem banco, 503.
- **Nada leva o nome da marca do TC** (dono, 02/12/2026), nem arquivo, variável, tabela ou texto. `MARCA_PROIBIDA` em
  `api/_ultimas.mjs` é a trava, e fica: na lista pública, fonte e categoria com esse nome saem vazias e a etiqueta
  `[TAG]` do título sai. A rota e o cabeçalho antigos (`LEGADO`) existem só no site de teste e NÃO vêm para cá.
- **O robô do Corleta continua mandando para o site de teste até o lançamento.** Os dois gravam na mesma tabela, então
  o site daqui já mostra as mesmas notícias. Licença do Broadcast (o conteúdo das notícias) ainda pendente: se o dono
  pedir para esperar, a lista sai escondida.
- **Altura da faixa:** de 1.630 px de largura para cima, a faixa acompanha a altura da janela
  (`clamp(566px, 100svh - 246px - Vistos, 690px)`, `--hf-alt` e `--hf-e` no `plataforma.css`), deixando a ponta dos
  cursos à vista; de 1.366 a 1.629 px, a sala e o Desafio abrem a seção de baixo.

## Modo Pro do site, hoje "Trader" (research/pro.html, desde 24/11/2026)

**O nome na tela é Trader desde 24/11/2026** (pedido do dono: "troque o nome modo Pro por Trader"): o botão "Modo
Trader" no topo do site, a marca "Prisma Trader" e a chave "Clássico | Trader" no topo do modo, o título da aba e os
avisos ("O modo Trader é do plano Pro"). O plano de assinatura continua Pro (Ver como, trava, preços). Arquivos,
classes (`.topo-pro`, `.selo-pro`), chaves guardadas (`prisma.site.pro.*`) e a URL (`/research/pro.html`) continuam
"pro", para não quebrar link nem escolha guardada; abaixo, "Pro" é o nome antigo do modo.

O terminal em tela cheia do site público, para quem é do plano Pro. Pedido do dono em 23/11/2026 ("um modo
Pro... uma espécie de TradingView completo, só que com todas as nossas informações complementares... ocupar
mais da tela"). Dos três conceitos de `prototipo/modo-pro/` (Terminal, Mesa, Sala), ele escolheu o Terminal:
"gostei mais do primeiro, sem dúvidas". Entra pelo botão "Modo Pro" do topo do site (só no computador);
"Clássico" volta ao site e "Página completa" abre o papel no site.

| arquivo | faz |
| --- | --- |
| `research/pro.html` | a casca: topo, lista, gráfico, doca e trilho; os avisos do plano e de tela pequena |
| `research/pro-base.js` | `window.PP`: dados, formatos, rótulos, o `Grafico` (a casca do gráfico avançado), os blocos (equipe, Sistema, indicadores, opções, aluguel) e o preço ao vivo |
| `research/pro.js` | o Terminal: lista, barra do gráfico, doca, trilho e atalhos (↑ ↓ trocam o papel; D, S, M a vela) |
| `research/pro-layout.js` | `PP.layout`: o lugar e o tamanho de cada painel, as divisórias e a edição do layout |
| `research/pro-paineis.js` | `PP.PAINEIS`: os painéis do mercado que a pessoa põe no Terminal (vieram dos conceitos Mesa e Sala) |
| `research/pro.css` | o tema escuro do Pro |

- **Nenhum número escrito à mão**: tudo vem de `research/dados.js` e de `historico/` (velas, calendário, eventos,
  derivados). Velas e indicadores são os do gráfico avançado (`PrismaGraficoAvancado`, carregado pela página: uma
  conta só). A vela do dia (`comVelaDoDia`), as marcas F/R/C/D (`marcasDaAcao`) e o preço ao vivo
  (`atualizarAoVivo`: `/api/cotacao-b3` de 5 em 5 minutos no pregão, com a trava do fechamento anterior em 1%) são
  cópias das regras do `research/app.js`, que não exporta nada: **mudou lá, muda aqui**.
- **O gráfico do Pro É o gráfico avançado da página da ação** (24/11/2026, pedido do dono: "faça o gráfico do PRO já
  ser o gráfico que é utilizado no avançado da ação. Tem coisa que dá pra fazer em um que não dá pra fazer em
  outro"). O `Grafico` do pro-base.js é só a casca do `PrismaGraficoAvancado.montar`: barra dele em cima (D/S/M,
  Indicadores, Log, Ajustar, tela cheia), desenhos e régua com Shift, arrasto nas duas direções, caixa do evento no
  clique. O que era só do Pro passou para o `montar` e vale nas duas páginas (ver "Marcas do Prisma" na seção do
  gráfico avançado): o alvo da equipe, a máxima e a mínima de 52 semanas e o perfil de opções (em aberto de calls e
  puts por strike do vencimento com mais contratos, junto da escala, strikes vizinhos somados para a barra nunca
  ficar com menos de 3 px), com a nota do strike mais cheio de cada lado na legenda. A casca passa ao `montar`: as
  escolhas guardadas à parte das do site (`prisma.site.pro.grafico`), o que abre ligado (só o volume), `semPe` (sem os
  botões de janela e sem o pé; a nota da vela de hoje vai para a legenda, e a da ação lá fora com o texto do Yahoo),
  `podeTeclar` (os atalhos calam com o layout em edição) e recebe `trocarTf` (as teclas D, S e M do Terminal) e
  `novosDados` (a vela do dia). Saíram do Pro: a faixa de eventos embaixo do painel de preço e a caixa de eventos ao
  passar o mouse (as marcas F/R/C/D ficam embaixo das velas e abrem a caixa no clique, como na página) e a linha
  tracejada do preço do pacote (a vela do dia já é desenhada com ele). Os desenhos são os mesmos da página da ação
  (por papel, no navegador). Desde a mesma tarde, velas de 5 min e de 1 h (botões antes do D/S/M; ver "Velas de 5 min e de 1 h" na
  seção do gráfico avançado), do Yahoo, com atraso de uns 15 minutos na B3.
  - **O painel do gráfico corta com `overflow: clip`**, não `hidden` (`#p-grafico`): com `hidden` ele ainda é área de
    rolagem, e o foco na última linha da lista de indicadores, que passava da borda, rolava o painel e escondia o
    cabeçalho sem barra para voltar. A lista também passou a caber: aberta dentro de um ancestral que corta, ela
    rola por dentro (`caberPainel`).
- **Uma voz só**: no cabeçalho a recomendação vai num selo marcado "Equipe"; o Sistema fica só no
  raio-x, com os rótulos de fato do site (`VER`), nunca como recomendação.
- **A data de cada dado fica no próprio painel**: a vela na legenda do gráfico, o preço no topo, opções (o em
  aberto e os negócios têm datas diferentes) e aluguel na doca. O rodapé saiu a pedido do dono (24/11/2026); o
  aviso do TradingView, com o link, fica num canto do gráfico (o logo saiu no mesmo dia, também a pedido
  dele; ver "Motor" no gráfico avançado). Traço no em aberto da grade é série sem posição no
  arquivo da B3 daquele dia.
- **Ajustes do dono (24/11/2026)**: o nome do papel é o link para a página completa (sem botão à parte); sem os
  botões de janela (1M, 3M...), o gráfico aproxima e afasta com o mouse e abre em um ano; indicadores desligados
  ao abrir, só o volume ligado; sem o bloco de altas e baixas em cima da lista. Na mesma manhã, as marcas do
  Prisma (alvo, 52 semanas, eventos e opções) também passaram a abrir desligadas ("Por default, deixe isso
  desativado"): cada uma liga na lista de Indicadores do gráfico, no grupo "Do Prisma", que só mostra a marca que o
  papel tem.
- **Listas** (`prisma.site.pro.listas`, versão 1; versão mais nova gravada por outra página não é lida nem
  sobrescrita): as prontas (Ibovespa, compras da equipe, BDRs, maiores variações e a Minha Carteira deste
  navegador, pelos papéis com posição) e as da pessoa, com divisores que ela mesma nomeia ("Ações", "BDRs"),
  arrastar para ordenar, "+ Lista" no cabeçalho e "Copiar para uma lista minha" nas prontas.
- **O topo anda**: o Ibovespa e o DI de jan/31 (`DI1F31`, a mesma consulta que o pacote faz na B3) com o preço ao
  vivo de 5 em 5 minutos; dólar, S&P e o resto relendo o pacote do site a cada 15 minutos no pregão (as rodadas o
  refazem de 30 em 30), sem desfazer o preço que o ao vivo trouxe há menos de 10 minutos.
- **Trava do plano**: a do "Ver como" do site (`prisma.site.ver`), visual como no resto do site enquanto não há
  login nem cobrança; fora do Pro a página mostra o aviso com "Ver planos". Abaixo de 1.100 px de largura ela manda
  para o site (o Terminal precisa da tela inteira). Só tema escuro. O papel aberto fica em `prisma.site.pro.papel`.
- **Uma linha só em cima do gráfico** (14/12/2026, pedido do dono: "dê um merge nessas duas linhas pra ficar só uma mais
  fina"). O papel (`#cab`) mora no começo da `.ga-barra` do próprio gráfico: o `montar` refaz a barra a cada papel e o
  `pintarBarra` devolve o `#cab` a ela. `ajustarBarra` (pro.js) mede o que cabe e tira um degrau por vez (`.ap1` a `.ap13` no
  pro.css); largura fixa não serve, porque o preço do BTC e a chave R$ | US$ subiam no código do papel. No degrau 7 os
  períodos recolhem para o da vez, e o clique abre os oito na barra. Saíram da linha o tipo, o setor e o peso no Ibovespa
  (no título do código) e o selo do Sistema (fica no raio-x). O aviso do TradingView com o link foi para um canto do
  gráfico (`.ga-credito` dentro da `.ga-area`): continua à vista, é exigência da licença.
- **Layout da pessoa** (pedido do dono, 24/11/2026: "dar liberdade pro usuário ajustar o tamanho das features,
  largura, comprimento, como também trocar features que ele não queira, por outras"). O Terminal é uma fila de
  colunas, e cada coluna uma pilha de painéis (`#tm > .tm-col > [data-painel]`, com `.sp-v` e `.sp-h` entre eles):
  - as divisórias se arrastam sempre (e andam pelas setas com o foco nelas). A coluna do gráfico é a que estica
    com a janela; as outras guardam a largura em px, e dentro da coluna cada painel guarda a fração da altura.
    Nenhum painel passa do mínimo dele (`minW`, `minH`);
  - o botão Layout, no topo, abre a edição: em cada painel, trocar por outro, pôr outro embaixo, mover (setas;
    na ponta, vira coluna nova) e tirar; na barra de baixo, nova coluna, voltar ao padrão e concluir. O gráfico
    não sai nem é trocado. Mudança que não cabe na janela é recusada com o motivo, antes de aplicar;
  - os painéis que dá para pôr: os quatro do Terminal (listas, gráfico, a doca de opções e o raio-x) e os onze de
    `pro-paineis.js` (Ibovespa, mapa, curva de juros, DI futuro, setores, altas e baixas, Sistema de valor, agenda
    e notícias, chamadas da equipe, carteiras recomendadas, abertura e fechamento), criados na primeira vez que
    entram na tela. Repintam no evento `vivo`, que o `pro.js` emite a cada preço ao vivo ou releitura do pacote. O
    painel tirado vai para `#estoque` (escondido) e continua vivo; o `pro.js` não precisa saber onde está. A data
    de cada número vai no subtítulo do painel: mapa, setores e altas e baixas são do pacote do site (`P.aoVivo`); o
    nível do Ibovespa, do preço ao vivo;
  - fica no navegador (`prisma.site.pro.layout`, versão 1; versão mais nova não é lida nem sobrescrita). Sem nada
    gravado vale o padrão, que reproduz o Terminal de antes (276, 356 e doca de 300 px; 250, 330 e 262 até 1.600 px
    de largura e 960 de altura). Só grava o que mudou: clique numa divisória sem arrastar não transforma o padrão
    num layout gravado. **Layout gravado que não cabe na janela** (montado num monitor maior) dá lugar ao padrão com
    um aviso, sem ser apagado, e volta quando a janela crescer; mexer no padrão nessa hora grava por cima, e o aviso
    diz isso. O gráfico que muda de coluna leva junto a coluna que estica: a que fica passa a ter a largura do
    destino (ou 360 px, se ele foi para uma coluna nova), senão ficaria com a largura que o gráfico ocupava;
  - na edição, a camada de cada painel é um contêiner de consulta (`container-type: size`), e a consulta mede a
    caixa de CONTEÚDO: o painel menos 32 px de margem e borda. Com 330 px de limite, o raio-x de 356 já ficava só
    com os ícones.
- **A ação lá fora no gráfico** (pedido do dono, 24/11/2026: "põe a vela ao vivo no modo Pro também"). A vela do dia
  do papel da B3 o Pro já tinha (`comVelaDoDia`, refeita a cada preço ao vivo). No BDR, a chave "MUTC34 R$ | MU US$" na
  barra do gráfico abre a ação na bolsa de lá (`Grafico.abrirFora`): as velas de `historico/velas-fora` e a de hoje pelo
  Yahoo (`/api/cotacao-b3?fora=`, as mesmas `cotacaoDeFora` e `comVelaDeFora` do `research/app.js`, copiadas no
  `pro-base.js`), refeita de 5 em 5 minutos por relógio próprio (o preço de lá anda até as 18h de Brasília). Sem as
  marcas do Prisma, que são do BDR em reais; a doca e o raio-x continuam os do BDR. Trocar de papel volta ao BDR.
  Com a ação lá fora na tela, o `atualizarVelaDoDia` do preço ao vivo da B3 refaz a vela de lá (a última cotação do
  Yahoo), e não a do BDR: sem isso a vela em dólar sumiria a cada atualização. BDR sem o arquivo de lá (26 de 127 em
  24/11/2026) mostra o aviso no gráfico.
- **Cores**: as do gráfico avançado, lidas das variáveis do site, que o `pro.css` declara com as cores do Pro (os
  valores do tema escuro do site); calls em azul e puts em âmbar (`--call` e `--put`, com o mesmo azul e âmbar de
  antes como reserva).
- **Atalhos do Trader (25/11/2026)**: letra fora de campo abre a busca de papel com ela; 1 a 8 trocam o período na
  ordem dos botões; ↑ ↓ andam na lista; ? (ou o botão "?" do topo) lista os atalhos. Por isso, no Trader, lápis e log são
  Alt+P e Alt+L (`atalhosComAlt` no `montar`); na página da ação continuam P e L. D, S e M deixaram de trocar o período.
- **Arrastar da lista para o gráfico (14/12/2026, pedido do dono)**: papel de qualquer lista (pronta ou da pessoa) solto em
  `#p-grafico` abre nele, com o realce `.solta` por cima. É o arrasto nativo do navegador, o mesmo da ordem dentro das
  listas da pessoa; divisor não entra no gráfico. Com um arrasto em curso (`noAr`), `pintarLista` espera o fim: refeita
  pelo preço ao vivo, a linha na mão sairia da página.
- **FIIs e ETFs no Trader** (`research/pro-fundos.js`, desde 24/11/2026; pedido do dono: "pq tem papéis que não estão no
  modo trader? etfs e fiis", e "não precisa tirar do painel as coisas, é só quando for FIIs, substituir por outra coisa
  automaticamente.. vacância, etc."). Eles não estão no pacote do dia: entram no MESMO `EMP` depois de lidas as listas das
  seções do site (`historico/fii/lista.json`, `historico/etfs/lista.json` e os BDRs de ETF do `fora.json`; os ETFs
  americanos, em dólar, não), com `tipo` 'fii' ou 'etf' e a linha da lista em `fundo`. Busca ("fii" e "etf" trazem os
  mais negociados), listas prontas FIIs e ETFs, gráfico e preço ao vivo seguem o caminho das ações. Quando o papel é
  fundo, o trilho e a doca trocam de conteúdo sozinhos: o FII mostra o Raio-X da página dele (`PrismaFii.analise`, o
  `fii.js` é carregado pelo `pro.html` para isso) e na doca rendimentos, imóveis, VP e P/VP, composição e ficha; o ETF,
  fundo, retornos, risco e rendimentos. Três armadilhas:
  - **Lista da pessoa não pode perder o fundo**: `lerListas` apagava o papel fora do `EMP`, e o FII só entra depois;
    agora o papel desconhecido fica guardado e só não é desenhado.
  - **O papel pedido é lido antes da primeira escolha** (`papelPedido`): escolher a PETR4 enquanto as listas chegam
    gravaria a PETR4 no lugar do FII aberto da última vez.
  - **A referência do preço ao vivo** do fundo é o fechamento da lista dele (`precoEm`), não o do pacote de hoje.
  A linha fina do mês sai de `historico/precos/<T>.json`, só das 40 primeiras linhas da lista aberta.
- **ETFs dos EUA e criptomoedas no Trader** (29/11/2026, pedido do dono: "todos os ativos do prisma no modo trader... tentei
  entrar em um ETF lá de fora, não consegui"). O `pro-fundos.js` lê também `historico/etfs/fora.json` (os ETFs americanos,
  `g: 'eua'`) e `historico/cripto/lista.json`, e cada um entra no `EMP` com `moeda: 'USD'` e `ext` (arquivo de velas,
  formato `fora` ou `cripto`, código do Yahoo). Listas prontas "ETFs dos EUA" e "Criptos"; preço em US$ (`precoCurto`).
  O gráfico abre pela ação lá fora (`abrirExt`: velas do arquivo, a de hoje pelo Yahoo de 5 em 5 minutos, 5min e 1h com
  `lafora`), sem eventos nem marcas do Prisma; o preço ao vivo da B3 não pede esses papéis. Trilho e doca mostram o fundo
  (patrimônio, taxa, dividendos) ou a moeda (posição e valor de mercado), e os retornos e o risco da série (365 dias na cripto).

### Ferramentas do Trader (desde 30/11/2026)

Três painéis do catálogo do Layout (fora do layout padrão), no fim do `pro-paineis.js`; contas puras em
`research/pro-ferramentas.js` (`PrismaFerramentas`), testes em `tests/pro-ferramentas.test.mjs`. É FATO, nunca sinal: nada
de compra, venda, oportunidade, sobrevendido ou alvo, e a casa não sugere regra nem parâmetro. Médias e IFR são os do
gráfico avançado (`GA.sma`, `GA.ema`, `GA.rsi`), chamados, não copiados.
- **Quem mais se mexe** (`mexe`): ações e units do Ibovespa com giro de R$ 5 milhões. Amplitude (máxima menos mínima, sobre
  a abertura) da vela do preço ao vivo, da do pacote (`e.vela`) ou, fora do pregão, de `historico/trader/varredura.json`
  (`npm run trader:varredura`, na rodada da noite: a última vela de cada papel, ~39 KB, para não baixar 16 MB de velas).
  Um dia só por vez: papel sem a vela do dia fica sem amplitude. Volatilidade de 20 sobre a de 250 pregões, das séries do
  pacote, só com pregões encerrados.
- **Varredura técnica** (`varredura`): IFR 14 abaixo de 30 ou acima de 70, cruzamento da média de 200 nos últimos 5
  pregões, máxima e mínima de 52 semanas (252 pregões, pelo fechamento), no Ibovespa ou na lista aberta (`PP.listaAberta`,
  evento `lista`). Séries de `P.series`, com o preço ao vivo no último ponto, marcado; FII e ETF pela série longa; ETF dos
  EUA e cripto ficam de fora, contados. Conferido: IFR e média de 200 iguais aos das velas do gráfico nas 76 do Ibovespa.
- **Testar uma regra** (`regra`): cruzamento de médias, IFR 14 ou rompimento, no papel aberto, sobre as velas do gráfico
  até o último pregão encerrado. Só comprado, entrada e saída no fechamento do evento; médias usam a história de antes do
  período; a janela do rompimento não inclui o próprio pregão; custo uma vez por operação e uma vez no comprar e segurar;
  operação aberta no fim entra no acumulado e fica fora dos acertos. Preço sem proventos, e a tela diz. Nenhuma regra vem
  escolhida, trocar de papel limpa o resultado, e não há busca da melhor regra.
- **O pacote do pregão repete o preço anterior no dia de quem ainda não negociou** (papel sem `vela`): a varredura descarta
  esse ponto. E a referência do preço ao vivo (`refDe`) desses papéis é o próprio preço: antes eles falhavam na trava de 1%
  e ficavam sem preço ao vivo (18 das 76 do Ibovespa na manhã de 30/11/2026). O `research/app.js` ainda tem a regra antiga.
- Com um dos dois primeiros painéis na tela, o preço ao vivo pede o Ibovespa inteiro (`PP.papeisDosPaineis`); o corte dos
  80 papéis por pedido vem antes da ordem alfabética, com Ibovespa, DI e o papel aberto na frente.

## Trade Ideas: acesso para usuários com login

Tela `trade-ideas`, fora do fluxo de carteira. Monta o documento de operação
recomendada (long e short, só compra ou só venda) no modelo de PowerPoint da
casa, com uma diferença: o gráfico nasce da série de preço, não de print colado.

**O servidor valida o login.** Qualquer usuário autenticado pode ler e gravar.
O `/api/trade-ideas` devolve 401 sem um token válido, tanto na leitura quanto
na gravação. A visibilidade do menu acompanha o resultado de `/api/data`.

**As ideias moram numa linha própria do `sx_base` (`id='trade-ideas'`), e não
dentro da base das carteiras.** O GET de `/api/data` devolve o payload inteiro
para qualquer pessoa logada; a linha separada mantém a persistência e o fluxo
da área independentes. Nenhuma migração foi necessária, a tabela já é chaveada
por id.

A resposta de `/api/data` carrega `abas: { tradeIdeas: bool }` para mostrar o
item a toda sessão aceita. Forjar essa flag no navegador não abre o endpoint
sem login.

Armadilhas registradas:

- **`box-sizing` na página do documento.** A regra do `relatorio.css` é
  `.rel-pagina *`, que pega os filhos e **não** a própria página. Uma capa com
  `padding: 0 84px` virou 1448 px de largura, e o Chrome encolheu a folha
  inteira em 88% para caber nas 13,333 polegadas do `@page`: o sintoma foi uma
  faixa branca no pé da capa, a 84 px de distância da causa.
- **`gravarTradeIdeas` sem Supabase configurado escreve `data/trade-ideas.json`.**
  É o espelho do `gravarBase` e está certo, mas um teste de gate rodado em Node
  com `SUPABASE_URL` definido e sem `SERVICE_ROLE_KEY` cai nesse caminho e
  sobrescreve o arquivo local. Já aconteceu.
- **O arquivo local é ignorado pelo git de propósito.** Em produção as
  operações moram no Supabase; versionar a área restrita entregaria no
  repositório justamente o que a aba existe para restringir.
- **Um nível atingido é decidido pelo fechamento, e o stop ganha do alvo no
  mesmo pregão.** Sem essa ordem o acompanhamento vira o histórico mais
  otimista possível.
- **A mesa pode sobrepor a inferência, e a sobreposição sempre vence.**
  `perna.fechamento` fecha a operação; `perna.manterAberta` a mantém de pé
  ignorando o nível que a série viu; `ideia.resultado` guarda o total de um long
  e short, que não se reparte entre as pontas. O botão de nível registra o preço
  do NÍVEL, não o fechamento que o disparou: clicar em "Stop" afirma que a ordem
  executou. A diferença é real, o stop do MDNE3 dá -10,3% pela ordem e -13,0%
  pelo fechamento que a furou.

Gerar em PDF sem abrir o navegador:

```bash
npm run trade-ideas
```

### O documento da operação

O conteúdo é o do deck de PowerPoint da casa, página por página: capa, operação
recomendada, racional, um resumo por ativo e disclaimer, para long, short e long
e short. A roupa é a identidade Prisma: capa escura com a peça do prisma
(`app/img/trade-ideas/capa-prisma.jpg`, refeita por
`scripts/capa-trade-idea.swift` a partir do `hero.mp4`), páginas de leitura
claras, Quantico em caixa alta, ciano, canto chanfrado e número em mono. As
cores são locais ao documento (`--td-*`), não os tokens do tema: o PDF sai igual
com o painel no escuro ou no claro. CSS com prefixo `td-`.

Em 14/09/2026 o documento chegou a reproduzir o deck ao pixel, com as fotos e a
Plus Jakarta Sans do `.pptx`; no mesmo dia a mesa pediu a identidade nova com o
mesmo conteúdo. O que ficou daquela rodada:

- **O resumo usa gráfico da B3, não print do TradingView.** Print colado é o que
  deixava passar erro: o PDF da UGPA3 de 07/08/2026 saiu com "Ativo: B3SA3" e
  entrada de R$ 31,30, enquanto o cadastro tem R$ 31,70, e o deck de MDNE3 levou
  gráfico de POMO4 e de CXSE3. Aqui a tabela, a recomendação e o resumo leem o
  mesmo campo.
- **Ficaram de fora as páginas que o deck não tem**: fichas com risco e retorno,
  curva do spread e acompanhamento. O payoff segue no editor, e o
  acompanhamento, na tela e no placar.
- **A letra encolhe medindo, não estimando** (`ajustarTextosDoDocumento`).
  Estimar pelo número de caracteres errava no texto longo, e a caixa cortava o
  fim sem aviso. O dobro do texto dos decks reais ainda cabe; com duas vezes e
  meia o editor diz qual caixa não coube e não gera o PDF. O script de PDF
  injeta a mesma função na página antes de imprimir, e ela não usa nada de fora
  de si por isso.
- **O disclaimer é o texto da compliance, como está**, numerado de (I) a (IV). O
  placar usa o mesmo texto (`disclaimerDoPlacar`), não uma versão reescrita.
- **Classe do documento leva prefixo, sempre.** O nível de entrada saiu com a
  classe `entrada`, que é o input do app.css sem escopo, e o rótulo apareceu
  numa caixa preta. Pelo mesmo motivo de isolamento o logo é desenhado no
  próprio documento: o PDF por script abre fora do app e não tem o sprite.
- **A capa é imagem composta, não máscara de CSS.** Com `mask-image` e `filter`
  a arte se fundia no fundo na tela, mas no PDF o Chrome rasterizou a máscara
  em blocos e a emenda apareceu como um retângulo claro sobre a esfera. Com o
  véu composto na própria imagem o PDF ainda caiu de 1,6 MB para 0,4 MB.

### Apresentar para cliente (botão "Apresentar")

A tela da mesa foi feita para operar: botões de desfecho, R/R, "stop acionado",
pregões e uma soma de resultados. Nada disso serve para cliente. "Apresentar"
troca a tela por uma visão limpa, e "Salvar em PDF" imprime o mesmo conteúdo
em 16:9, com a moldura e o disclaimer das trade ideas.

**Tela e PDF saem do mesmo `resumoDoPlacar`**, em `app/js/trade-ideas.js`. É a
mesma regra da tela de cada operação: o cliente nunca recebe um número que a
tela não mostra.

- **Todas as encerradas entram, ordenadas e não filtradas.** Mostrar só as que
  deram certo seria material de venda, não resultado.
- **Sem "soma dos resultados".** Somar porcentagem de operações independentes
  não é retorno de nada. No lugar ficam taxa de acerto, resultado médio, ganho
  médio e perda média: são as quatro coisas que dizem se o método funciona, e
  a frase de leitura (`leituraDoPlacar`) as repete sem adjetivo.
- **O acumulado vai em reais, com o ticket escrito do lado.** O painel da mesa
  soma as porcentagens; a apresentação desenha a mesma curva em reais, com
  R$ 10.000 em cada recomendação (`TICKET_DO_PLACAR`, e em cada ponta nos long e
  short). O desenho é idêntico, só muda a régua, e em reais a soma é verdadeira.
  "+39%" leria como rentabilidade e não é a de ninguém, porque as operações
  ficaram abertas ao mesmo tempo: por isso `notaDoAcumulado` diz também o pico
  de posições abertas juntas (8 em setembro de 2026). A curva é por data de
  saída, em degrau no calendário. Em 2026 ela subiu até R$ 8,0 mil em 18/06 e
  devolveu metade até o fim de agosto, e é assim que ela tem de aparecer.
- **A rosca de acertos é a mesma do painel**: lucro contra prejuízo, taxa no
  centro. No PDF os dois gráficos saem em SVG escrito no modelo
  (`donutDoPlacar`, `graficoDoAcumulado`), na página "Acertos e lucro
  acumulado"; na tela saem do `charts.js`, cujo `graficoTempo` ganhou
  `formatarData` porque série diária de poucos meses repetia o mesmo mês no eixo.
- **Linguagem de cliente**: `DESFECHO_SIMPLES` troca "Stop acionado" por "Saiu no
  stop" e "Alvo inicial atingido" por "Atingiu o alvo".
- **Saída não registrada leva asterisco.** Sem registro da mesa, a tela infere a
  saída pelo fechamento que rompeu o nível, e esse fechamento costuma estar além
  do stop. Antes de mandar o PDF, registre as saídas: aí vale o preço real.
- **O disclaimer nomeia o Eduardo como analista**, e o histórico já tem
  recomendações do Artur Horta (BEEF3, MUTC34, ASML34, ORCL34). Confira com
  compliance antes de distribuir o PDF.

**O estado é da operação inteira, não da primeira perna** (`itemDoPlacar`). A
lista lia só a perna de índice zero: num long e short a operação fechava quando
a ponta comprada saía, e a data de saída era a dela. ITLC34 contra MSFT34
aparecia encerrada em 19/08, e a MSFT34 só saiu em 28/08. O painel passou a usar
o mesmo helper, e os números do placar da mesa não mudaram com isso.

O histórico do painel ordena por "Mais recentes", "Maior lucro" e "Maior
perda"; operação sem resultado apurável vai para o fim nas duas ordens por
valor. O CSS novo está no fim do `trade-ideas.css`, com prefixo `tp-`, e nenhuma
regra existente foi alterada: o documento de cada trade idea sai igual.

### Acrescentar operação em produção (`scripts/publicar-trade-idea.mjs`)

```bash
node scripts/publicar-trade-idea.mjs --arquivo=data/trade-idea-x.json --conferir
node scripts/publicar-trade-idea.mjs --arquivo=data/trade-idea-x.json
```

Mesmo caminho do `publicar-producao.mjs`: entra com a senha de quem usa o Prisma,
digitada no terminal sem eco, e grava pelo `/api/trade-ideas`. **Acrescenta por
padrão**: id que já existe em produção não é tocado. Recusa stop ou alvo do lado
errado da entrada, aceita arquivo com uma ideia ou uma lista, e guarda em `data/`
uma cópia do que havia antes. Os arquivos `data/trade-idea-*.json` ficam fora do
git: são conteúdo da área restrita.

- **Rodar só com `--conferir` não grava nada**, e o terminal termina sem erro.
  Já aconteceu de a conferência passar três vezes e ninguém perceber que faltava
  o segundo comando.
- **Saída já executada entra como `fechamento` registrado**, com o preço real da
  venda, para a tela não inferir nada pela série.
- **`observacao` guarda o que a tela não mostra e não pode se perder.** A data de
  entrada da ASML34 é estimada (a mensagem de compra não foi localizada), a da
  ORCL34 é inferida (o print não mostrava o cabeçalho do dia), e os dois
  registros dizem isso e como se chegou à data.
- **Correção de registro publicado é explícita e deixa rastro.** Ideia com
  `substitui: [ids]` troca esses registros e só roda com `--corrigir`; exige
  `fonte` e os mesmos papéis, e a fonte e o registro trocado, inteiro, vão para
  `correcoes` dentro do que fica. Rodar o mesmo lote de novo não empilha rastro.
  Para manter um registro sem preço e tirar a duplicata, o arquivo repete o
  registro como está em produção: a validação aceita a falta de entrada e stop
  só nesse caso. `--base=data/trade-ideas-producao-X.json` roda o plano contra
  uma cópia salva, sem senha e sem gravar.
- **Encerrar operação aberta também passa pelo `--corrigir`**, com o próprio id
  em `substitui` e o `fechamento` preenchido do mesmo jeito que o botão da tela
  grava. A BEEF3 foi encerrada assim em 11/09/2026 sem mensagem de saída com
  preço: vale o último negócio da B3 depois do leilão de fechamento, e o
  registro diz isso em `observacao`.
- **As operações encerradas até julho de 2026 foram lançadas sem preço**, só com
  o percentual, e três delas batem de data com mensagens do grupo e não de
  resultado: AVGO34 (+4,50% no Prisma, +8,90% na mensagem), RIOT34 (+3,10%
  contra +1,24%) e CXSE3 (a de 09/06 com +5,00%, contra uma de 11/06 com
  +20,24%). Em 11/09/2026 a mesa decidiu que vale o Prisma nas três: as versões
  das mensagens não entram e a CXSE3 de 11/06 sai. **A regra escolhida vale para
  o conjunto, nunca operação a operação pelo resultado**: pegar em cada caso a
  versão que ganhou mais é montar histórico para cliente.

## Ideias para o próximo passo

- Consolidado de todas as carteiras numa tela só.
- Exportar relatório em PDF para o cliente.
- Cotação intradiária com atualização automática (hoje é sob demanda).
- Imposto de renda: apuração mensal de swing trade e o limite de isenção.
- Multiusuário com Supabase Auth, como no Dashboard de Operações.

## Trade Idea e Início de cobertura no formato nota (The Link Research, desde 10/12/2026)

Pedido do dono: dois documentos A4 retrato, no formato da Nota das carteiras, com a marca The Link Research. O Trade
Idea é análise técnica (assina Arthur Godoy, CNPI-T; no disclaimer o nome do registro, Arthur Godoy Bezerra de Souza)
e o Início de cobertura é fundamentalista (assina Sandra Peres, CNPI). Por ora só os modelos; o motor automático vem
depois, por isso a separação é: o JSON do analista (`dados/research/modelos/*.json`) traz opinião, níveis, premissas e
textos, e os números saem da base.

```bash
node scripts/doc-research.mjs dados/research/modelos/trade-idea-EMBJ3.json   # PDF em dados/research/documentos/
node scripts/doc-research.mjs dados/research/modelos/cobertura-TOTS3.json --saida=/tmp/x --html
```

- `scripts/_doc-research.mjs`: marca, CSS, gráficos em SVG (velas com níveis, linhas, barras com margem, P/L em banda),
  quem assina (`ANALISTAS`) e o disclaimer completo da compliance. Primeira folha desenhada (altura fixa); o resto corre,
  com cabeçalho e rodapé pelas caixas de margem do `@page`. Impresso pelo Chrome sem janela.
- `scripts/_doc-trade-idea.mjs`: velas de `historico/velas`, médias, IFR e suporte e resistência pela `leitura-tecnica.js`,
  ATR 14, volume, desempenho contra o Ibovespa e o pano de fundo do universo e dos balanços. Níveis (entrada, stop,
  alvos) vêm do JSON; percentuais e retorno/risco são calculados.
- `scripts/_doc-cobertura.mjs`: histórico da CVM, projeção e fluxo de caixa descontado (FCFF, Gordon) a partir das
  premissas; **o preço-alvo é o resultado do modelo**, nunca digitado. Data do alvo: dezembro do segundo ano projetado.
  Dívida líquida e minoritários do balanço mais recente, não do último exercício. Os textos aceitam marcadores
  `{alvo}`, `{potencial}`, `{preco}`, `{pl1}`, `{plMediana}`, `{anoAlvo}`, para não sobrar número que o modelo mudou.
- `exemplo: true` no JSON põe a marca "Exemplo de diagramação" no topo. Os exemplos de 10/12/2026 (EMBJ3 e TOTS3) têm
  tese, níveis e premissas escritos para testar a diagramação, não recomendação dos analistas.
- **Capa (10/12/2026, terceira volta do dono)**: sem frase-manchete na capa (o campo `manchete` do JSON não é desenhado). Primeira página: faixa com a marca, bloco do papel (setor, ticker grande, preço, valor de mercado, liquidez) com a caixa da recomendação na cor dela, faixa de números (níveis no Trade Idea; alvo, potencial e múltiplos no início de cobertura) e o "Racional da recomendação" em três pontos. O estilo dos bancos lá fora vale para o racional, não para o documento inteiro.
- **Visual de nota de banco (10/12/2026, pedido do dono: "mais institucional, tá com muita cara de AI")**: folha branca, faixa com a marca e filete marinho, título na fonte da marca (Inter; a serifa foi recusada pelo dono), coluna lateral com recomendação, níveis ou preço-alvo e dados da ação, figuras numeradas com fonte. Sem capa escura, sem selos, cartões arredondados ou gradiente. Velas numa cor só (alta vazada, baixa cheia), níveis em linha fina com o nome na margem. O P/L no tempo deixa em branco os meses acima de 1,5x o topo da faixa (lucro deprimido): cortar no teto desenhava um platô falso.
- **Visual atual (10/12/2026, quinta volta: o dono pediu para recomeçar, "design premium")**: identidade do site (Archivo nos títulos e números grandes, Inter no texto, tinta #0b0d12 e cobalto #2450f0). Primeira página: faixa da marca, nome da empresa grande, cartão escuro da recomendação e faixa de números; seções com número e título numa coluna à esquerda e o texto à direita (`secao`, `.sec`), tabelas de linhas finas (sem cabeçalho preto), "Nossa visão" em bloco escuro. No gráfico de velas a operação é desenhada à frente do último pregão (faixa verde até o alvo, vermelha até o stop, etiquetas coloridas no eixo). O Trade Idea não tem seção de fundamentos: os números ficam em "A companhia". **Tabela dentro da grade da seção não pode quebrar de página** (o Chrome não conta o cabeçalho repetido e a linha seguinte sobrepõe a tabela): tabela vai em `.inteiro`. O filete da seção é dividido entre o título e o primeiro bloco, para não sobrar sozinho no pé da página.
- O parágrafo técnico do disclaimer saiu sem a referência a "Mais informações", que existe só no relatório das carteiras.
- Testes: `tests/doc-research.test.mjs`.
