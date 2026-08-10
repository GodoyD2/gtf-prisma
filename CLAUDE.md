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
- **ETF de renda fixa não está no COTAHIST.** IMAB11, IRFM11, LFTS11, B5P211 e
  FIXA11 não aparecem na série de ações (TPMERC 010) — a B3 publica renda fixa
  em arquivo separado. Verificado em 06/08/2026. Os de renda variável (BOVA11,
  SMAL11, DIVO11, IVVB11, XFIX11, NASD11, GOLD11, PIBB11, BOVV11) estão todos lá.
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

Roda no servidor (`/api/simular`) porque a base tem 7,6 MB. Base própria em
`cache/simulador-*.json`: 925 papéis desde 2020 do COTAHIST, proventos de 285
papéis do Fundamentus e CDI do Banco Central. Atualizar com `npm run cotahist`,
`npm run proventos` e `npm run cdi`.

Por que base separada do `cache/cotahist.json`: aquele arquivo guarda data como
string em cada ponto, o que é ótimo para 127 papéis e insustentável para 925.
O do simulador usa calendário global mais índice, e fica 3x menor.

**A detecção de evento societário aqui é mais rigorosa que a do
`importar-gtf.mjs`.** Duas diferenças que vieram de erro real:

1. A razão só é testada **depois de descontado o movimento do índice**. Testando
   a razão bruta, o crash da covid virava "desdobramento 3:2" na PRIO e na CVC.
2. A tolerância varia com o tamanho: 5:1 divide o preço por cinco e não se
   confunde com nada, mas 4:3 mexe os mesmos 25% de um pregão de pânico. Com
   tolerância fixa em 2%, o desdobramento 10:1 da CPLE3 (razão real 0,1034)
   passava batido; com 5% fixo, crash virava evento.

## Ideias para o próximo passo

- Consolidado de todas as carteiras numa tela só.
- Exportar relatório em PDF para o cliente.
- Cotação intradiária com atualização automática (hoje é sob demanda).
- Imposto de renda: apuração mensal de swing trade e o limite de isenção.
- Multiusuário com Supabase Auth, como no Dashboard de Operações.
