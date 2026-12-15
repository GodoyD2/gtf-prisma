#!/bin/bash
# Atualiza as cotações e a plataforma de ações do Prisma e publica, todo dia útil depois que a B3
# libera o COTAHIST.
#
#   Agendado por ~/Library/LaunchAgents/com.gtf.prisma-cotacoes.plist: 21h30 e 23h30, seg a sex.
#   Rodar à mão:   bash scripts/cotacoes-diarias.sh
#   Ensaio:        DRY_RUN=1 bash scripts/cotacoes-diarias.sh   (tudo, menos o vercel e a marca
#                  de publicado)
#   Sem publicar as carteiras antes dos passos do site: SEM_ANTECIPADA=1 (RODADA_FILHA é só da própria rodada)
#   Só publicar:   SO_DEPLOY=1 bash scripts/cotacoes-diarias.sh (pula coleta e pacotes; sobe o que
#                  já está gerado. Junto com DRY_RUN=1 confere o deploy sem subir nada)
#   Só o site:     SO_SITE=abertura|fechamento bash scripts/cotacoes-diarias.sh (as rodadas do
#                  pregão, ver scripts/site-agendado.sh: research/dados.js com a cotação do dia da
#                  B3, publicado por cima do que já está no ar)
#   Log:           ~/Library/Logs/prisma-cotacoes.log
#
# Regras, nenhuma é enfeite:
# 1. Os coletores rodam EM SEQUÊNCIA: os dois leem o mesmo zip da B3 e em paralelo corrompem a leitura.
# 2. Só publica se apareceu pregão novo. Feriado, ou a B3 atrasada às 21h30, sai sem deploy, e a
#    rodada das 23h30 tenta de novo.
# 3. O deploy sai de uma cópia LIMPA do `main` (worktree em ~/gtf-prisma-deploy), nunca da pasta de
#    trabalho. Coletores e pacotes rodam aqui em ~/gtf-prisma, e para a cópia vão SÓ os arquivos
#    gerados (lista GERADOS abaixo). Código só chega a produção depois de commitado no main. Antes
#    de 10/11/2026 o deploy subia a pasta inteira, com o que estivesse pela metade nela, e a única
#    defesa era não publicar se houvesse código alterado na última hora.
# 4. Uma rodada por vez: o lock impede a das 23h30 de encavalar numa lenta das 21h30.
# 5. Toda rodada grava o batimento saude:cotacoes no Supabase (scripts/saude.mjs), com ok, início,
#    fim e o resumo. Falha do batimento não derruba nada.

# O node saiu do Homebrew para ~/.local/node em outubro de 2026 e a tarefa passou a morrer com
# "node: command not found" na primeira linha que o usa, sem publicar nada: a base ficou parada em
# 01/10 até alguém estranhar o preço das opções no dia 05. Os dois caminhos ficam, na ordem.
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
RAIZ="$HOME/gtf-prisma"
DEPLOY="$HOME/gtf-prisma-deploy"
ESCOPO="the-link-37ad8d02"
LOCK="/tmp/prisma-cotacoes.lock"
cd "$RAIZ" || exit 1

# Tudo que o deploy precisa e que NÃO sai do git como está no main. Os sete primeiros são
# versionados, mas a coleta da noite os regrava; os demais são ignorados pelo git de propósito
# (research de terceiros, PDFs dos relatórios) e só existem nesta pasta. Pacote novo gerado por
# script entra AQUI, senão produção fica com a versão do último commit, ou sem ele.
# api/_site-pago.js é o lado pago do pacote do site (recomendação, alvo, composição das carteiras): versionado
# só como casca vazia, regravado pelo site-dados.mjs a cada rodada e servido por /api/assinatura?acao=conteudo.
GERADOS="api/_dados-carteira.cjs api/_dados-simulador.cjs api/_ativo-dados.js api/_ativo-precos.js
api/_ativo-fundamentos.js api/_ativo-universo.js api/_ativo-fichas.js api/_research-dados.js
api/_agenda-dados.js research/dados.js api/_site-pago.js"
# historico: o preço desde 1995, um arquivo por papel (scripts/historico-precos.mjs), que o site e o
# Prisma baixam nas janelas 5A, 10A e Máx.
# api/_historico: o lado pago de historico/ (balanços, aluguel e opções, bancos lá fora), refeito por
# scripts/historico-pago.mjs logo antes de toda cópia de deploy; só sai por /api/assinatura?acao=arquivo.
GERADOS_PASTAS="api/_relatorios historico api/_historico api/_guias"

# Rodadas do pregão (de 30 em 30 min das 10h20 às 17h50, e 18h20): só o pacote do site, sobre a cópia que está no ar. Não coletam,
# não refazem pacote e não levam o main novo: o que as sessões commitam ou regeram de dia continua
# esperando a rodada da noite, como antes.
JOB=cotacoes
if [ -n "$SO_SITE" ]; then
  case "$SO_SITE" in abertura|fechamento|manha|panorama) ;; *) echo "SO_SITE=$SO_SITE: use abertura, fechamento, manha ou panorama"; exit 2;; esac
  SO_DEPLOY=1
  JOB=site
fi
# Commit e conteúdo dos gerados da cópia de deploy. Gravada depois de cada publicação: é o que prova,
# na rodada do pregão, que a cópia é a que está no ar (um DRY_RUN ou deploy que falhou a deixa diferente).
MARCA_NO_AR="$RAIZ/cache/.deploy-no-ar"
assinatura() {
  ( cd "$DEPLOY" && git rev-parse HEAD && shasum $GERADOS && find $GERADOS_PASTAS -type f -print0 | sort -z | xargs -0 shasum ) 2>/dev/null | shasum | cut -d' ' -f1
}

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
INICIO=$(date -u +%Y-%m-%dT%H:%M:%SZ)
RESUMO=""
AVISOS=""
aviso() { log "aviso: $*"; AVISOS="${AVISOS:+$AVISOS; }$*"; }
erro() { log "ERRO $*"; RESUMO="ERRO $*"; exit 1; }
[ -n "$DRY_RUN" ] && log "DRY_RUN: nada sobe para a Vercel nesta rodada"

# Trava com o PID de quem a tomou (08/12/2026): trava de processo que já morreu (Mac desligado no meio, processo
# morto) é retomada em vez de barrar todas as rodadas seguintes.
# RODADA_FILHA: a publicação antecipada das carteiras (abaixo), chamada pela própria rodada da noite, que já tem a
# trava e o batimento. Ela não toma a trava, não grava batimento e não marca o pregão como publicado.
if [ -n "$RODADA_FILHA" ]; then :
elif ! mkdir "$LOCK" 2>/dev/null; then
  dono=$(cat "$LOCK/pid" 2>/dev/null)
  if [ -n "$dono" ] && ! kill -0 "$dono" 2>/dev/null; then
    log "trava de uma rodada que já terminou (PID $dono), retomada"
  else
    log "outra rodada em andamento, saindo"; exit 0
  fi
fi
[ -n "$RODADA_FILHA" ] || echo $$ >"$LOCK/pid"
terminar() {
  local codigo=$1 estado=ok
  [ -n "$DERIVADOS_PID" ] && wait "$DERIVADOS_PID" 2>/dev/null
  rm -f "$LOCK/pid"; rmdir "$LOCK" 2>/dev/null
  [ "$codigo" -ne 0 ] && estado=falha
  local msg="${RESUMO:-código $codigo}${AVISOS:+ · avisos: $AVISOS}"
  [ -n "$DRY_RUN" ] && msg="DRY_RUN, sem deploy · $msg"
  # A rodada do pregão tem batimento próprio (saude:site) para não esconder o da noite.
  node "$RAIZ/scripts/saude.mjs" "$JOB" "$estado" "$INICIO" "$msg"
}
[ -n "$RODADA_FILHA" ] || trap 'terminar $?' EXIT
# O Mac não dorme no meio da rodada (despertar escuro deixa a rede parada e o deploy morre).
caffeinate -i -w $$ >/dev/null 2>&1 &

ultima() {
  node -e 'const j=JSON.parse(require("fs").readFileSync("cache/cotahist.json","utf8"));let m="";for(const v of Object.values(j.series)){const d=Array.isArray(v.d)?v.d.at(-1):Object.keys(v).sort().at(-1);if(d>m)m=d}console.log(m)'
}

PUBLICADA_ARQ="$RAIZ/cache/.cotacoes-publicadas"
publicada=$(cat "$PUBLICADA_ARQ" 2>/dev/null || echo "")
log "início · base local até $(ultima) · publicada até ${publicada:-desconhecido}"

if [ -z "$SO_DEPLOY" ]; then
  # Brazil Wealth: vem ANTES dos coletores da B3 de propósito, porque um erro ali sai com exit e
  # o painel macro não pode depender disso. Não faz deploy: publica a linha bw:macro no Supabase.
  # O arquivo da ANBIMA é o passo que não tem volta: ela só serve os últimos seis dias úteis, e
  # dia que não for guardado aqui some do histórico para sempre.
  node scripts/bw-anbima-arquivo.mjs >>"$HOME/Library/Logs/prisma-bw.log" 2>&1 || aviso "arquivo diário da ANBIMA falhou (ver prisma-bw.log)"
  node scripts/bw-macro.mjs --publicar >>"$HOME/Library/Logs/prisma-bw.log" 2>&1 && log "BW: painel macro publicado" || aviso "painel macro BW não publicou (ver prisma-bw.log)"
  # Renda fixa da BW (#/bw-rf): termômetro, radar e emissoras pela ANBIMA guardada acima e, com a pasta do Drive
  # sincronizada, a prateleira dos runs. Publica a linha bw:rf no Supabase; não faz deploy.
  node scripts/bw-rf.mjs --publicar >>"$HOME/Library/Logs/prisma-bw.log" 2>&1 && log "BW: renda fixa publicada" || aviso "renda fixa BW não publicou (ver prisma-bw.log)"

  npm run --silent cotahist >/dev/null 2>&1 || erro "no npm run cotahist"
  npm run --silent cotahist:simulador >/dev/null 2>&1 || erro "no npm run cotahist:simulador"
  npm run --silent cdi >/dev/null 2>&1 || aviso "CDI não atualizou (segue com o anterior)"
  npm run --silent cripto >/dev/null 2>&1 || aviso "bitcoin não atualizou (segue com a série anterior)"
  npm run --silent externas >/dev/null 2>&1 || aviso "LFTS11 não atualizou, o Yahoo recusou (segue com a série anterior)"
fi

depois=$(ultima)
log "base agora até $depois"

if [ -z "$SO_DEPLOY" ] && [ -n "$publicada" ] && [[ ! "$depois" > "$publicada" ]]; then
  RESUMO="sem pregão novo desde $publicada, nada a publicar"
  log "$RESUMO"
  exit 0
fi

# Carteiras no ar antes dos passos do site (08/12/2026, pedido do dono). Os passos abaixo levam horas, e com o Mac
# dormindo no meio a rodada de 07/12 só chegou ao deploy às 10h59 do dia seguinte: até lá as carteiras ficaram com o
# preço de 03/12, sem 04 e 07/12 no gráfico. Aqui sobe o pacote das carteiras (publicar:cache) com o main e os outros
# pacotes como estão; o deploy do fim continua, com tudo. Falhou: fica para o deploy do fim, com aviso.
if [ -z "$SO_DEPLOY" ] && [ -z "$SO_SITE" ] && [ -z "$DRY_RUN" ] && [ -z "$SEM_ANTECIPADA" ]; then
  if npm run --silent publicar:cache >/dev/null 2>&1 \
    && RODADA_FILHA=1 SO_DEPLOY=1 bash "$RAIZ/scripts/cotacoes-diarias.sh"; then
    log "carteiras publicadas com cotações até $depois, antes dos passos do site"
  else
    aviso "publicação antecipada das carteiras falhou (sobem no deploy do fim)"
  fi
fi

if [ -z "$SO_DEPLOY" ]; then
  # Plataforma de ações (tela Ativo, busca avançada, setores): demonstrações, proventos e o universo
  # de indicadores. Tudo depois da trava do pregão novo, para não gastar a noite num dia sem
  # publicação, e nenhum passo derruba a publicação das cotações: se um coletor falha, o universo é
  # refeito com a base anterior dele, e o aviso fica no log.
  npm run --silent fundamentos >/dev/null 2>&1 || aviso "CVM não atualizou (segue com as demonstrações anteriores)"
  npm run --silent proventos >/dev/null 2>&1 || aviso "proventos não atualizaram (segue com a base anterior)"
  # Fundos da CVM (comparação do simulador): depende do calendário do cotahist:simulador e vai no
  # pacote do simulador, então roda antes do publicar:cache. Desde 10/11/2026; antes a base ficou
  # parada em 07/08 porque só rodava à mão.
  npm run --silent fundos:simulador >/dev/null 2>&1 || aviso "fundos da CVM não atualizaram (segue com a base anterior)"
  # Carteira teórica do dia dos índices (IBOV, IDIV, SMLL, IBXX, BDRX) para a comparação contra o
  # benchmark no simulador. Uma consulta por índice, cinco ao todo: não entra no rodízio dos
  # coletores por emissor. Índice que falha mantém a carteira anterior, com a data dela.
  npm run --silent indices:simulador >/dev/null 2>&1 || aviso "carteira teórica dos índices não atualizou (segue com a anterior)"
  # Aluguel de ações (BDI da B3, desde 17/11/2026): a B3 só serve cerca de um mês para trás, e o
  # histórico é o arquivo diário em dados/aluguel/. Cada rodada repesca os pregões que faltam, então
  # noite que falha não perde dia enquanto ele estiver na janela. Outro servidor que o da listagem
  # (arquivos.b3.com.br): não entra no rodízio dos coletores por emissor.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S')"; npm run --silent aluguel 2>&1; } >>"$HOME/Library/Logs/prisma-aluguel.log" \
    || aviso "aluguel de ações não atualizou (segue o anterior, ver prisma-aluguel.log)"
  # Opções sobre ações (desde 17/11/2026): cadastro e posições em aberto do BDI (~130 páginas, ~3 min) e
  # os preços do COTAHIST do ano que o cotahist acabou de baixar. As posições de D saem por volta da 1h de
  # D+1, então esta rodada lê as de D-1; o total em aberto por papel vai para dados/opcoes/. Não derruba nada.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') opções"; npm run --silent opcoes 2>&1; } >>"$HOME/Library/Logs/prisma-aluguel.log" \
    || aviso "opções não atualizaram (segue a grade anterior, ver prisma-aluguel.log)"

  # Os coletores que consultam a B3 um emissor por vez rodam UM por noite, o mais velho, e só se tiver
  # mais de 6 dias. A B3 corta o IP depois de algumas centenas de consultas (erro de rede, não 429), e
  # quantidade de ações, setor e evento societário mudam pouco: três seguidos na mesma noite
  # derrubariam os três.
  velho=""; idade_velho=0
  for par in "eventos:simulador:simulador-eventos.json" "acoes:acoes.json" "setores:simulador:simulador-setores.json"; do
    alvo="${par##*:}"; script="${par%:*}"
    arq="cache/$alvo"
    idade=$(( ( $(date +%s) - $(stat -f %m "$arq" 2>/dev/null || echo 0) ) / 86400 ))
    if [ "$idade" -gt 6 ] && [ "$idade" -gt "$idade_velho" ]; then velho="$script"; idade_velho=$idade; fi
  done
  if [ -n "$velho" ]; then
    npm run --silent "$velho" >/dev/null 2>&1 && log "B3: $velho atualizado (tinha $idade_velho dias)" \
      || aviso "$velho não atualizou (a B3 pode ter cortado o IP; tenta de novo amanhã)"
  fi

  # Sistema de valor (#/valor, desde 13/11/2026): juros e dólar do dia (Tesouro, PTAX e o DI do painel
  # da BW, que roda antes), o universo, a leitura dos relatórios novos pela API da Anthropic (só quem
  # tem relatório ou trimestre novo, teto de US$ 5 por semana conferido pelo próprio script) e o
  # universo de novo para levar a leitura. Nenhum passo derruba a publicação.
  npm run --silent valor:mercado >/dev/null 2>&1 || aviso "mercado do sistema de valor não atualizou (segue com o anterior)"
  # Balanços dos BDRs (cache/bdrs-sec.json, scripts/bdrs-sec.mjs): SEC, CVM para Inter, Aura e JBS, paridade
  # e consenso de lá; o universo lê no passo 8b. Companyfacts, cotação lá fora e consenso ficam guardados por
  # 6 dias, e a noite só busca a carteira do BDRX e a PTAX. Falhou, fica o da noite anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S')"; npm run --silent bdrs:sec 2>&1; } >>"$HOME/Library/Logs/prisma-bdrs.log" \
    || aviso "balanços dos BDRs não atualizaram (segue o anterior; ver prisma-bdrs.log)"
  npm run --silent universo >/dev/null 2>&1 || aviso "universo não foi refeito (publica o anterior)"
  if npm run --silent valor:analises >>"$HOME/Library/Logs/prisma-valor.log" 2>&1; then
    npm run --silent universo >/dev/null 2>&1 || aviso "universo não foi refeito depois da leitura dos relatórios"
  else
    aviso "leitura dos relatórios do sistema de valor falhou (segue com a anterior; ver prisma-valor.log)"
  fi

  # Histórico longo de preço desde 1995 (historico/precos/, as janelas 5A, 10A e Máx do site e do
  # Prisma): depois do COTAHIST do ano, dos eventos e do universo, que ele lê; uns 20 segundos. Nunca
  # derruba a publicação: o script só troca a pasta no fim, e falhou, sobe a da noite anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S')"; npm run --silent historico:precos 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "histórico longo não refeito (segue o da noite anterior; ver prisma-historico.log)"
  # Velas do gráfico avançado do site (historico/velas/): abertura, máxima, mínima e volume desde 2000, no
  # ajuste da série que o passo de cima acabou de refazer; uns 10 segundos. Falhou, fica a pasta anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') velas"; npm run --silent historico:velas 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "velas do gráfico avançado não refeitas (segue a pasta anterior; ver prisma-historico.log)"
  # Velas da ação lá fora de cada BDR (historico/velas-fora/, a chave BDR/ação do gráfico avançado): gráfico diário
  # do Yahoo, em dólares, das ações do cache/bdrs-sec.json; a noite só emenda os últimos dias (~1 minuto) e confere
  # cada uma contra o BDR das velas de cima antes de gravar. Falhou, fica o arquivo anterior de cada ação.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') velas lá fora"; npm run --silent historico:velas-fora 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "velas da ação lá fora dos BDRs não refeitas (seguem as anteriores; ver prisma-historico.log)"
  # Bancos lá fora (historico/bancos-fora/, a seção "Bancos lá fora" da página do BDR): a recomendação e o preço-alvo de
  # cada banco para a ação lá fora, do Yahoo pela pilha de rede do macOS (scripts/yahoo-apple.swift, compilado em
  # cache/bin: o Yahoo recusa o crumb ao Node), uns 2 minutos e meio. Falhou, ficam os arquivos anteriores.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') bancos lá fora"; npm run --silent bancos:fora 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "bancos lá fora dos BDRs não atualizaram (seguem os anteriores; ver prisma-historico.log)"

  # Meu Prisma (research/meu-prisma.js): FIIs, Fiagros, ETFs e ações fora do pacote do site, em
  # historico/consolidador.json, lidos da série que o passo de cima acabou de refazer; o rendimento de FII
  # vem do Fundamentus e fica guardado 6 dias (cache/consolidador-fundamentus.json). Nunca derruba a
  # publicação: grava num .parcial e troca no fim, e se falhar sobe o arquivo da noite anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') consolidador"; node scripts/consolidador-dados.mjs 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "papéis de fora do pacote do Meu Prisma não refeitos (segue o arquivo anterior; ver prisma-historico.log)"
  # FIIs do site (historico/fii/, research/fii.js): os informes da CVM (o mensal e o trimestral do ano, rebaixados com
  # mais de 20 horas), os rendimentos do consolidador de cima e a série de preço do site; ~5 s. Troca a pasta no fim:
  # falhou, sobe a da noite anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') fiis"; npm run --silent fii:dados 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "FIIs do site não refeitos (segue a pasta anterior; ver prisma-historico.log)"
  # Minha Carteira, renda fixa: preço dos títulos do Tesouro Direto (Tesouro Transparente) e IPCA mensal (SGS 433)
  # em historico/tesouro.json e historico/indices.json. Grava num .tmp e troca no fim; falhou, fica o da
  # noite anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') tesouro"; node scripts/tesouro-precos.mjs 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "preços do Tesouro Direto não refeitos (segue o arquivo anterior; ver prisma-historico.log)"

  # Balanços desde 2010 (historico/balancos/: a aba Resultados do Prisma e a seção de balanços do site),
  # por empresa, emendados na ficha do universo desta noite; ~1 s. O bruto da CVM desde 2010
  # (cache/historico-balancos.json, ~1 minuto) só é relido quando tem mais de 6 dias: exercício
  # fechado não muda, e o trecho recente vem da ficha. Nunca derruba a publicação.
  idade_balancos=$(( ( $(date +%s) - $(stat -f %m cache/historico-balancos.json 2>/dev/null || echo 0) ) / 86400 ))
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') balanços"; npm run --silent historico:balancos -- $([ "$idade_balancos" -gt 6 ] && echo --coletar) 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "balanços longos não refeitos (segue a pasta anterior; ver prisma-historico.log)"

  # Ibovespa no tempo (historico/ibov/ibov.json, página #/ibovespa do site): o índice oficial desde 1995, a linha
  # estimada "sem as maiores" e o P/L mês a mês da carteira de hoje, do histórico de preço e do bruto dos balanços
  # acima; ~1 s. Grava ao lado e troca no fim: falhou, sobe o arquivo da noite anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') ibovespa"; npm run --silent ibov:historico 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "Ibovespa no tempo não refeito (segue o arquivo anterior; ver prisma-historico.log)"

  # Perfil das empresas do site (historico/empresas/): fundação, atividade, controle e acionistas, só
  # dado da CVM (FCA e FRE). Os zips são rebaixados com mais de 6 dias; uns segundos. Nunca derruba nada.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') empresas"; npm run --silent historico:empresas 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "perfis das empresas não refeitos (segue a pasta anterior; ver prisma-historico.log)"
  # Marcas de evento do gráfico de cotação do site (historico/eventos/): fatos relevantes, resultados,
  # eventos de capital e datas com, dos zips da CVM que já estão em cache/ e do histórico de preço refeito
  # acima; ~2 s. Troca a pasta no fim: falhou, sobe a anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') eventos"; npm run --silent historico:eventos 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "marcas de evento do site não refeitas (segue a pasta anterior; ver prisma-historico.log)"
  # Aluguel e opções de cada papel do site (historico/derivados/, as seções Aluguel e Opções da página da
  # ação), dos dois coletores de cima e do universo desta noite; uns segundos. Troca a pasta no fim: falhou,
  # sobe a anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') derivados"; npm run --silent derivados 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "aluguel e opções do site não refeitos (segue a pasta anterior; ver prisma-historico.log)"
  # Mapas do S&P 500 e do Nasdaq-100 do site (historico/mapas/, página #/mapa/sp500): as empresas de cada
  # índice, o setor, o tamanho do bloco e um retrato das cotações, que a esta hora é o fechamento de lá. A
  # cotação do dia a página busca sozinha no navegador de quem abre; ~10 s. Cada arquivo é gravado ao lado e
  # trocado no fim, e base com cara de resposta parcial não sai: falhou, sobe a da noite anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') mapas dos EUA"; npm run --silent mapas:eua 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "mapas dos EUA não refeitos (segue a base anterior; ver prisma-historico.log)"
  # Criptomoedas do site (historico/cripto/, busca do topo e página #/cripto): as dez maiores por valor de mercado
  # na CoinGecko, sem stablecoin, e o fechamento diário em dólares de cada uma pelo Yahoo, ~25 s. Fonte que falha
  # deixa o arquivo da noite anterior; lista que não vem deixa a lista anterior (saída 3 avisa, sem derrubar nada).
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') criptomoedas"; npm run --silent historico:cripto 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "criptomoedas do site não refeitas por inteiro (segue o que havia; ver prisma-historico.log)"
  # ETFs do site (historico/etfs/lista.json, busca do topo e página #/etf): os das listas oficiais da B3 (renda
  # variável e cripto) com giro de página, com o cadastro da CVM e os rendimentos da B3, do universo desta noite;
  # a série é a do historico/precos/ refeito acima. Até 40 consultas de rendimento por noite (guardadas 7 dias), uns
  # 90 s no máximo. Grava ao lado e troca no fim: falhou, sobe a lista anterior (saída 3 avisa, sem derrubar nada).
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') ETFs"; npm run --silent etfs:dados 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "ETFs do site não refeitos por inteiro (segue o que havia; ver prisma-historico.log)"
  # ETFs de fora do site (historico/etfs/fora.json e historico/etfs/eua/, os grupos BDRs de ETF e EUA da página #/etf):
  # os BDRs de ETF da B3 com o ETF lá fora confirmado pelo preço, e os 60 maiores ETFs americanos por patrimônio
  # (filtro do Yahoo) com as velas desde 2000, que a noite só emenda; uma consulta ao Yahoo por segundo, e o primeiro
  # 429 para as da rodada. Uns 2 minutos. Falhou, ficam os arquivos anteriores (saída 3 avisa, sem derrubar nada).
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') ETFs de fora"; npm run --silent etfs:fora 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "ETFs de fora do site não refeitos por inteiro (segue o que havia; ver prisma-historico.log)"
  # ETFs de renda fixa e FI-Infra do site (historico/etfs/rf.json e historico/etfs/rf/, grupos da página #/etf): as listas
  # ETF-RF e FI-INFRA da B3 (guardadas pelo passo dos ETFs acima) com a série do Yahoo, que é a única: esses fundos não
  # estão no COTAHIST. Uma consulta por segundo, uns 2 minutos e meio. Falhou, fica a lista anterior (saída 3 avisa).
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') ETFs de renda fixa"; npm run --silent etfs:rf 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "ETFs de renda fixa do site não refeitos por inteiro (segue o que havia; ver prisma-historico.log)"
  # Logo de todo ticker do site (scripts/logos.mjs), depois das listas de FII, cripto e ETF: só procura para quem não tem
  # arquivo, e grava em historico/logos/. Nunca derruba nada.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') logos"; node scripts/logos.mjs 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "logos do site não conferidos (ver prisma-historico.log)"
  # Histórico das recomendações do site (historico/recomendacoes/, página #/historico-recomendacoes): o que o site mostra
  # de cada Guia, lido do Supabase (só leitura), comparado com o registro em dados/recomendacoes/ (no repositório), que
  # ganha uma linha quando a recomendação muda ou o alvo anda 1%; o retorno sai de historico/precos/. Uns segundos.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') histórico das recomendações"; npm run --silent site:recomendacoes 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "histórico das recomendações do site não refeito (segue o anterior; ver prisma-historico.log)"
  # Temporada de resultados do site (historico/resultados/temporada.json, página #/resultados): o trimestre mais novo,
  # quem já entregou (com o resumo de modelo fixo dos números) e quem vai entregar, dos balanços e das marcas de evento
  # refeitos acima e do pacote do site. Só lê arquivos; uns segundos.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') temporada de resultados"; npm run --silent site:temporada 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "temporada de resultados do site não refeita (segue a anterior; ver prisma-historico.log)"
  # Agenda corporativa do site (historico/agenda/corporativa.json, página #/agenda-corporativa): assembleias convocadas
  # e ofertas públicas recentes das empresas do site, da base IPE da CVM que a rodada do site baixa. Só lê arquivos; uns
  # segundos. Falhou, fica o arquivo anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') agenda corporativa"; npm run --silent site:agenda-corporativa 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "agenda corporativa do site não refeita (segue a anterior; ver prisma-historico.log)"
  # Juros e Economia do site (historico/macro/, páginas #/juros e #/economia): campos oficiais do painel macro
  # (cache/bw-macro.json, refeito no começo desta rodada), o DI guardado em dados/bw-di/ e as taxas do Tesouro do
  # cache/tesouro-precos.csv refeito acima. Só lê arquivos; ~1 s. Falhou, sobe a pasta anterior.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') juros e economia"; npm run --silent site:macro 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "juros e economia do site não refeitos (segue o que havia; ver prisma-historico.log)"
  # Mercados do site (historico/mercados/, página #/mercados): índices globais, câmbio, commodities e VIX pelo Yahoo,
  # os índices da B3 e a carteira teórica de cada um, e a PTAX do BCB. Uns 2 minutos e meio. Ativo que falha fica com o
  # arquivo da noite anterior (saída 3 avisa, sem derrubar nada).
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') mercados"; npm run --silent site:mercados 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "mercados do site não refeitos por inteiro (segue o que havia; ver prisma-historico.log)"
  # Prêmio de ADR e de BDR do site (historico/mercados/premios.json, página #/mercados/premios): as ADRs brasileiras pelo
  # Yahoo e os BDRs pelas velas lá fora, contra a B3, pelo dólar do passo de cima. Uns 25 s. Falhou, fica o arquivo
  # anterior (saída 3 avisa).
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') prêmios de ADR e BDR"; npm run --silent site:premios 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "prêmios de ADR e BDR do site não refeitos (segue o que havia; ver prisma-historico.log)"
  # Bancos emissores (números do IF.data, sem o nível do Research) e fundos de ações (cota da CVM do simulador) do site:
  # historico/rendafixa/bancos.json e historico/fundos/, páginas #/bancos e #/fundos. Lê só arquivos locais, uns 5 s.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') bancos e fundos"; npm run --silent site:rendafixa 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "bancos e fundos do site não refeitos (segue o que havia; ver prisma-historico.log)"
  # Movimentação de administradores e controladores (historico/insiders/, página #/insiders e seção da ação): formulários
  # do art. 11 da Resolução CVM 44, dados abertos, rebaixados com mais de 20 horas. Falhou, fica o que havia.
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') administradores e controladores"; npm run --silent site:insiders 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
    || aviso "movimentação de administradores do site não refeita (segue o que havia; ver prisma-historico.log)"
  # Passos das ideias do OpenBB (desde 30/11/2026), cada um independente: um que falha avisa e fica com o arquivo anterior.
  # etfs:composicao: as maiores posições, os setores e as classes dos ETFs americanos (Yahoo; cada ETF uma vez por semana).
  # site:rotacao: a rotação relativa dos setores (só arquivos locais e o dados.js da rodada anterior).
  # cripto:derivativos: DVOL, funding, futuros e opções de BTC e ETH (Deribit, API pública).
  # site:global: OCDE, FMI, curva do VIX e navios nos estreitos (o PortWatch falha muito e tenta 40 vezes).
  # sec:bdr: receita por segmento, 13F e Formulário 4 das companhias dos BDRs (SEC; sem SEC_CONTATO no .env.local, não faz nada).
  # site:cot: posições dos não comerciais (CFTC). vendidos:eua: short interest das ações dos BDRs (FINRA).
  # trader:varredura: a última vela de cada papel, para o painel "Quem mais se mexe" do modo Trader (só arquivos locais).
  # bancos:bacen: IF.data do Banco Central por banco listado (só vai à API por data-base nova ou recente).
  for passo in etfs:composicao site:rotacao cripto:derivativos site:cot vendidos:eua trader:varredura site:global sec:bdr bancos:bacen; do
    { echo "--- $(date '+%Y-%m-%d %H:%M:%S') $passo"; npm run --silent "$passo" 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log" \
      || aviso "$passo não refeito por inteiro (segue o que havia; ver prisma-historico.log)"
  done

  npm run --silent publicar:cache >/dev/null 2>&1 || erro "no publicar:cache"
  npm run --silent publicar:ativo >/dev/null 2>&1 || erro "no publicar:ativo"
fi

# Agenda (cartão da Início e #/agenda): calendários oficiais (IBGE, BCB, Fed, BLS pelo FRED, BEA e
# os Calendários de Eventos da CVM para balanços), buscados UMA vez por semana (mais de 6 dias desde
# a última busca, ou segunda-feira), mais o Agenda_Semanal_GTF_*.pdf de ~/Downloads quando houver
# um novo. Toda noite refaz api/_agenda-dados.js (a janela anda com a data). Nunca derruba a
# publicação: falhou, segue o pacote anterior. Batimento próprio: saude:agenda. A rodada do pregão
# não refaz: o pacote dela não sobe (só o do site), e o site lê a agenda já gravada.
if [ -z "$SO_SITE" ] && [ -z "$RODADA_FILHA" ]; then
  INICIO_AGENDA=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  SAIDA_AGENDA=$(node scripts/agenda.mjs 2>&1)
  codigo_agenda=$?
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S')"; echo "$SAIDA_AGENDA"; } >>"$HOME/Library/Logs/prisma-agenda.log"
  resumo_agenda=$(echo "$SAIDA_AGENDA" | grep '^resumo:' | tail -1 | sed 's/^resumo: //')
  if [ "$codigo_agenda" -eq 0 ]; then
    log "agenda: ${resumo_agenda:-pacote refeito}"
    node scripts/saude.mjs agenda ok "$INICIO_AGENDA" "${resumo_agenda:-pacote refeito}"
  else
    aviso "agenda não refeita (segue a anterior, ver prisma-agenda.log)"
    node scripts/saude.mjs agenda falha "$INICIO_AGENDA" "$(echo "$SAIDA_AGENDA" | tail -3 | tr '\n' ' ')"
  fi
  # Fonte oficial que falhou na busca semanal não derruba a agenda (fica a busca anterior), mas avisa.
  case "$resumo_agenda" in *falharam:*) aviso "agenda: ${resumo_agenda}";; esac
fi

# Aluguel e opções do pregão anterior já de manhã (15/12/2026, pedido do dono: "n tem como deixar esse gráfico com
# menos delay?"). A B3 publica o aluguel e as posições em aberto de D por volta da 1h de D+1, e a rodada da noite (21h30
# de D) só alcança D-1: o gráfico do site ficava dois pregões atrás. Nas rodadas do site, se o arquivo diário não tem o
# último pregão antes de hoje, busca aqui, em paralelo com o pacote do site, e refaz historico/derivados/, que sobe na
# primeira rodada do site depois de pronto (abaixo). No máximo 3 tentativas por pregão (cache/.derivados-cedo), para a
# B3 atrasada não custar 3 min de opções a cada 30 min.
derivados_cedo() {
  local alvo ult_alug ult_opc marca="$RAIZ/cache/.derivados-cedo" tent
  alvo=$(node -e 'const hoje=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});const d=JSON.parse(require("fs").readFileSync("cache/simulador-precos.json","utf8")).datas.filter(x=>x<hoje);console.log(d.at(-1)||"")') || return 0
  [ -n "$alvo" ] || return 0
  ult_alug=$(ls dados/aluguel 2>/dev/null | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.json$' | sort | tail -1); ult_alug=${ult_alug%.json}
  ult_opc=$(ls dados/opcoes 2>/dev/null | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.json$' | sort | tail -1); ult_opc=${ult_opc%.json}
  [[ "$ult_alug" < "$alvo" || "$ult_opc" < "$alvo" ]] || return 0
  tent=$(awk -v a="$alvo" '$1==a{print $2}' "$marca" 2>/dev/null); tent=${tent:-0}
  [ "$tent" -lt 3 ] || return 0
  echo "$alvo $((tent + 1))" >"$marca"
  if [[ "$ult_alug" < "$alvo" ]]; then
    { echo "--- $(date '+%Y-%m-%d %H:%M:%S') (rodada do site, pregão $alvo)"; npm run --silent aluguel 2>&1; } >>"$HOME/Library/Logs/prisma-aluguel.log"
  fi
  if [[ "$ult_opc" < "$alvo" ]]; then
    { echo "--- $(date '+%Y-%m-%d %H:%M:%S') opções (rodada do site, pregão $alvo)"; npm run --silent opcoes 2>&1; } >>"$HOME/Library/Logs/prisma-aluguel.log"
  fi
  [ -e "dados/aluguel/$alvo.json" ] || [ -e "dados/opcoes/$alvo.json" ] || return 0
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') derivados (rodada do site)"; npm run --silent derivados 2>&1; } >>"$HOME/Library/Logs/prisma-historico.log"
}
DERIVADOS_PID=""
if [ -n "$SO_SITE" ] && [ -z "$DRY_RUN" ]; then derivados_cedo & DERIVADOS_PID=$!; fi

# Site público Prisma by The Link Research (research/, desde 13/11/2026): o pacote do dia em
# research/dados.js, depois do universo, das leituras do Sistema de valor e da agenda, que ele lê.
# Lê do Supabase o Guia de Ações (só recomendação, alvo da equipe e faixa), as regras do Sistema de
# valor e as três carteiras da casa; baixa a base de comunicados da CVM (semanal) e as manchetes.
# Nunca derruba a publicação: falhou, sobe o pacote anterior. Na rodada do pregão o pacote é a
# publicação inteira: sem cotação do dia (código 3: feriado, B3 fora, base sem o pregão anterior) a
# rodada termina sem deploy.
if [ -z "$SO_DEPLOY" ] || [ -n "$SO_SITE" ]; then
  # Textos do Claude (scripts/site-textos.mjs): a manhã redige a abertura (sem cotação do dia, que
  # ainda não existe), o fechamento e a noite redigem o fechamento (a noite só se o das 18h20 faltou).
  case "$SO_SITE" in
    manha) ARGS_SITE="--redigir=abertura" ;;
    # Dia sem pregão (scripts/site-panorama.mjs): o panorama do turno, com o exterior na hora.
    panorama) ARGS_SITE="--panorama" ;;
    abertura) ARGS_SITE="--ao-vivo=abertura" ;;
    fechamento) ARGS_SITE="--ao-vivo=fechamento --redigir=fechamento" ;;
    # A rodada da noite que escorrega para a manhã (Mac dormindo, deploy lento; 08 e 09/12/2026) redige também a
    # abertura de hoje, ou leva a que já está no cache: antes ela publicava o site sem a abertura do dia.
    *) ARGS_SITE="--redigir=fechamento"; [ "$(date +%H)" -lt 13 ] && ARGS_SITE="--redigir=fechamento,abertura" ;;
  esac
  SAIDA_SITE=$(node scripts/site-dados.mjs $ARGS_SITE 2>&1)
  codigo_site=$?
  # Sem cotação do dia na abertura (09/12/2026: às 10h24 a B3 ainda não tinha cotado nenhuma ação), publica o pacote
  # da manhã, sem o preço do dia, para a abertura redigida não esperar a próxima rodada.
  if [ "$SO_SITE" = abertura ] && [ "$codigo_site" -eq 3 ] && [ "$(date +%H)" -lt 13 ]; then
    { echo "--- $(date '+%Y-%m-%d %H:%M:%S') (abertura sem cotação do dia)"; echo "$SAIDA_SITE"; } >>"$HOME/Library/Logs/prisma-site.log"
    SAIDA_SITE=$(node scripts/site-dados.mjs --redigir=abertura 2>&1)
    codigo_site=$?
  fi
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S')${SO_SITE:+ ($SO_SITE)}"; echo "$SAIDA_SITE"; } >>"$HOME/Library/Logs/prisma-site.log"
  if [ "$codigo_site" -eq 0 ]; then
    log "site: $(echo "$SAIDA_SITE" | grep '^research/dados.js' | tail -1)"
    avisos_site=$(echo "$SAIDA_SITE" | grep -c '^aviso:' || true)
    [ "$avisos_site" -eq 0 ] || aviso "site: $avisos_site avisos (ver prisma-site.log)"
  elif [ -n "$SO_SITE" ] && [ "$codigo_site" -eq 3 ]; then
    RESUMO="$SO_SITE sem publicar: $(echo "$SAIDA_SITE" | tail -1)"
    log "$RESUMO"
    exit 0
  elif [ -n "$SO_SITE" ]; then
    erro "site público não refeito na rodada $SO_SITE (ver prisma-site.log)"
  else
    aviso "site público não refeito (segue o pacote anterior, ver prisma-site.log)"
  fi
fi

# Relatório automático por empresa (historico/relatorios/, seção Relatório da página da ação, desde 26/11/2026): Claude
# escreve o perfil e o último resultado de quem soltou ITR, DFP ou fato relevante, ou de quem tem texto com mais de 45
# dias, a partir do pacote do site e dos arquivos de historico/ refeitos acima; cada número é conferido. Orçamento do
# dono: US$ 12 na primeira rodada (US$ 4 por noite) e depois US$ 5 por semana, sempre US$ 12 abaixo do teto mensal de IA.
# Só na rodada da noite (nem SO_DEPLOY nem DRY_RUN: são chamadas pagas); falhou, ficam os textos anteriores.
if [ -z "$SO_SITE" ] && [ -z "$SO_DEPLOY" ] && [ -z "$DRY_RUN" ]; then
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') relatórios"; npm run --silent site:relatorios 2>&1; } >>"$HOME/Library/Logs/prisma-relatorios.log" \
    || aviso "relatórios por empresa não refeitos (seguem os anteriores; ver prisma-relatorios.log)"
fi

# Guia de Ações e Guia de BDRs em PDF (api/_guias/, #/guia/acoes e #/guia/bdrs do site, desde 26/11/2026): o mesmo
# documento que o Guia interno imprime, da última edição publicada ou, sem ela, do rascunho, pelo Chrome sem janela.
# Também no SO_DEPLOY (não custa nada e o deploy de código sai com o PDF do dia); falhou, fica o PDF anterior.
if [ -z "$SO_SITE" ] && [ -z "$RODADA_FILHA" ]; then
  { echo "--- $(date '+%Y-%m-%d %H:%M:%S') guias em PDF"; npm run --silent site:guias-pdf 2>&1; } >>"$HOME/Library/Logs/prisma-site.log" \
    || aviso "PDF dos guias não refeito (segue o anterior; ver prisma-site.log)"
fi

# ---- Cópia limpa para o deploy ---------------------------------------------------------------
# Worktree destacado no commit do main: o main pode continuar aberto na pasta de trabalho, e o
# reset + clean a cada rodada garante que nada além do commit e dos GERADOS sobe.
if [ -n "$SO_SITE" ]; then
  # Rodada do pregão: a cópia fica como a última publicação deixou e só o pacote do site é trocado.
  # Se ela não for a que está no ar (DRY_RUN, deploy que falhou), o site espera a rodada da noite.
  [ -e "$DEPLOY/.git" ] || erro "sem a cópia de deploy em $DEPLOY; o site fica para a rodada da noite"
  [ -s "$MARCA_NO_AR" ] && [ "$(assinatura)" = "$(cat "$MARCA_NO_AR")" ] \
    || erro "a cópia de deploy não é a que está no ar; o site fica para a rodada da noite"
  if [ -n "$DRY_RUN" ]; then
    log "DRY_RUN: subiria research/dados.js sobre a cópia no ar (main $(git -C "$DEPLOY" rev-parse --short HEAD))"
  else
    cp -p "$RAIZ/research/dados.js" "$DEPLOY/research/dados.js" || erro "não copiei research/dados.js"
    # O lado pago do pacote (scripts/_site-separar.mjs) anda junto: o potencial do alvo muda com o preço do dia.
    cp -p "$RAIZ/api/_site-pago.js" "$DEPLOY/api/_site-pago.js" || erro "não copiei api/_site-pago.js"
    # Aluguel e opções da manhã (derivados_cedo, acima): historico/derivados/ e o lado pago sobem com o pacote quando
    # mudaram desde a última publicação e a busca já terminou (senão, na rodada seguinte). A vitrine (cobrança ligada) é
    # aplicada numa pasta à parte, nunca na cópia inteira, que já está aparada.
    if { [ -z "$DERIVADOS_PID" ] || ! kill -0 "$DERIVADOS_PID" 2>/dev/null; } \
      && ! cmp -s "$RAIZ/historico/derivados/ranking-aluguel.json" "$DEPLOY/historico/derivados/ranking-aluguel.json"; then
      palco=$(mktemp -d)
      if cp -Rp "$RAIZ/historico/derivados" "$palco/derivados" \
        && node scripts/historico-pago.mjs --aparar="$palco" >>"$HOME/Library/Logs/prisma-historico.log" 2>&1 \
        && node scripts/historico-pago.mjs >>"$HOME/Library/Logs/prisma-historico.log" 2>&1; then
        rm -rf "$DEPLOY/historico/derivados" "$DEPLOY/api/_historico" \
          && cp -Rp "$palco/derivados" "$DEPLOY/historico/derivados" && cp -Rp "$RAIZ/api/_historico" "$DEPLOY/api/_historico" \
          || erro "não copiei historico/derivados para a cópia de deploy"
        log "aluguel e opções até $(ls "$RAIZ/dados/aluguel" | sort | tail -1 | sed 's/\.json$//') sobem com o pacote"
      else
        aviso "aluguel e opções novos não subiram (ficam para a próxima rodada; ver prisma-historico.log)"
      fi
      rm -rf "$palco"
    fi
  fi
else
  if [ ! -e "$DEPLOY/.git" ]; then
    [ -e "$DEPLOY" ] && erro "$DEPLOY existe e não é worktree deste repositório; não mexo nele"
    git -C "$RAIZ" worktree add --detach "$DEPLOY" main >/dev/null 2>&1 || erro "não consegui criar o worktree $DEPLOY"
    log "worktree de deploy criado em $DEPLOY"
  fi
  comum=$(cd "$DEPLOY" && git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
  [ "$comum" = "$RAIZ/.git" ] || erro "$DEPLOY não é worktree de $RAIZ ($comum)"
  [ "$(cd "$DEPLOY" && pwd -P)" != "$(cd "$RAIZ" && pwd -P)" ] || erro "a pasta de deploy é a própria pasta de trabalho"
  git -C "$DEPLOY" checkout -q --detach -f main && git -C "$DEPLOY" reset -q --hard main \
    && git -C "$DEPLOY" clean -q -fdx -e /.vercel || erro "não consegui limpar $DEPLOY"

  # Lado pago de historico/ no bundle da Function de assinatura, do que está na pasta de trabalho agora (~2 s).
  # Falhou com a pasta já existindo: sobe a anterior, com aviso.
  node scripts/historico-pago.mjs >>"$HOME/Library/Logs/prisma-historico.log" 2>&1 \
    || aviso "lado pago de historico/ não refeito (segue o api/_historico anterior; ver prisma-historico.log)"
  for f in $GERADOS; do
    [ -s "$RAIZ/$f" ] || erro "falta $f na pasta de trabalho; não publico sem ele"
    cp -p "$RAIZ/$f" "$DEPLOY/$f" || erro "não copiei $f"
  done
  for d in $GERADOS_PASTAS; do
    [ -d "$RAIZ/$d" ] || erro "falta a pasta $d na pasta de trabalho; não publico sem ela"
    rm -rf "${DEPLOY:?}/$d" && cp -Rp "$RAIZ/$d" "$DEPLOY/$d" || erro "não copiei $d"
  done
  # Com a cobrança ligada, os arquivos pagos da CÓPIA viram a versão de vitrine (a pasta de trabalho fica
  # inteira). Desligada, o script não toca em nada. Não conseguiu aparar: não publica.
  node scripts/historico-pago.mjs --aparar="$DEPLOY/historico" >>"$HOME/Library/Logs/prisma-historico.log" 2>&1 \
    || erro "não aparei os arquivos pagos da cópia de deploy (ver prisma-historico.log)"
  mkdir -p "$DEPLOY/.vercel" && cp -p "$RAIZ/.vercel/project.json" "$DEPLOY/.vercel/project.json" \
    || erro "não copiei o vínculo .vercel/project.json"
fi

# Conferência: na cópia, a única diferença para o commit pode ser algum dos GERADOS.
estranhos=$(git -C "$DEPLOY" status --porcelain --untracked-files=all | awk '{print $NF}' \
  | grep -vxF -f <(echo "$GERADOS" | tr ' ' '\n' | grep .))
[ -z "$estranhos" ] || erro "a cópia de deploy tem arquivo fora da lista GERADOS: $(echo $estranhos)"
# dev-* commitado e fora do .vercelignore viraria página pública (dev-*.html e dev-*.json ficam fora).
expostos=$(cd "$DEPLOY" && ls -d dev-* 2>/dev/null | grep -vE '\.(html|json)$')
if [ -n "$expostos" ]; then
  RESUMO="BLOQUEADO: dev-* no main que o .vercelignore não cobre: $(echo $expostos)"
  log "$RESUMO"; exit 2
fi
commit=$(git -C "$DEPLOY" rev-parse --short HEAD)
log "cópia de deploy pronta: main em $commit + $(echo $GERADOS | wc -w | tr -d ' ') pacotes e $GERADOS_PASTAS"

if [ -n "$DRY_RUN" ]; then
  RESUMO="ensaio ok: subiria main $commit com cotações até $depois"
  log "DRY_RUN: pulei o vercel --prod --cwd $DEPLOY --scope $ESCOPO --yes"
  exit 0
fi

# O CLI da Vercel (62 em diante) usa token que vence em 8 horas. A chamada que encontra o token
# vencido falha com "Not authorized" e só ENTÃO o renova, sem tentar de novo: em 05/10/2026 a
# rodada das 23h30 coletou e republicou tudo e morreu exatamente aqui. O `whoami` renova antes.
# Três tentativas com espera de 60 s e 180 s: de 05 a 06/11/2026 o deploy morreu várias vezes com
# "Error: fetch failed" e duas tentativas a 20 s de distância caíam na mesma instabilidade.
SAIDA_DEPLOY=/tmp/prisma-cotacoes-deploy.txt
publicou=""
for tentativa in 1 2 3; do
  vercel whoami --scope "$ESCOPO" >/dev/null 2>&1
  if vercel --prod --cwd "$DEPLOY" --scope "$ESCOPO" --yes >"$SAIDA_DEPLOY" 2>&1; then publicou=1; break; fi
  log "deploy falhou na tentativa $tentativa de 3:"; tail -3 "$SAIDA_DEPLOY" | sed 's/^/    /'
  if [ "$tentativa" -lt 3 ]; then
    espera=$([ "$tentativa" -eq 1 ] && echo 60 || echo 180)
    log "nova tentativa em ${espera}s"; sleep "$espera"
  fi
done
if [ -n "$publicou" ]; then
  assinatura > "$MARCA_NO_AR"
  if [ -n "$SO_SITE" ]; then
    # Só o site subiu: os pacotes no ar são os da última rodada da noite, e a marca do pregão
    # publicado fica com ela (gravar aqui faria a noite achar que já publicou).
    RESUMO="site publicado ($SO_SITE$([ "$SO_SITE" = panorama ] || echo ', cotação do dia')) sobre a cópia no ar (main $commit)"
  elif [ -n "$RODADA_FILHA" ]; then
    RESUMO="carteiras publicadas (main $commit) com cotações até $depois"
  else
    echo "$depois" > "$PUBLICADA_ARQ"
    RESUMO="publicado em produção (main $commit) com cotações até $depois"
  fi
  log "$RESUMO"
  # GitHub igual ao que está no ar (pedido do dono, 24/11/2026: "do github igual ao q está no ar"): o commit que acabou
  # de subir vai para o main do GitHub. De 05 a 24/11/2026 ninguém enviou e o GitHub ficou 329 commits atrás, com o
  # site em dia. Só quando sobe código (a rodada do pregão troca só o pacote, sobre o commit que já foi). Só avança, sem
  # força: GitHub com commit que este não tem vira aviso. Nunca derruba a publicação; sem a senha no Chaves do macOS o
  # git não pergunta (GIT_TERMINAL_PROMPT=0), e envio parado desiste em 60 s.
  if [ -z "$SO_SITE" ]; then
    commit_inteiro=$(git -C "$DEPLOY" rev-parse HEAD)
    if SAIDA_PUSH=$(GIT_TERMINAL_PROMPT=0 git -C "$RAIZ" -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 push -q origin "${commit_inteiro}:refs/heads/main" 2>&1); then
      log "GitHub: main em $commit"
    else
      aviso "o GitHub não recebeu o main $commit: $(echo "$SAIDA_PUSH" | tail -1)"
    fi
  fi
else
  erro "no deploy, desisti depois de três tentativas"
fi
