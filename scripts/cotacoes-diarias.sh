#!/bin/bash
# Atualiza as cotações e a plataforma de ações do Prisma e publica, todo dia útil depois que a B3
# libera o COTAHIST.
#
#   Agendado por ~/Library/LaunchAgents/com.gtf.prisma-cotacoes.plist: 21h30 e 23h30, seg a sex.
#   Rodar à mão:   bash scripts/cotacoes-diarias.sh
#   Log:           ~/Library/Logs/prisma-cotacoes.log
#
# Regras, nenhuma é enfeite:
# 1. Os coletores rodam EM SEQUÊNCIA: os dois leem o mesmo zip da B3 e em paralelo corrompem a leitura.
# 2. Só publica se apareceu pregão novo. Feriado, ou a B3 atrasada às 21h30, sai sem deploy, e a
#    rodada das 23h30 tenta de novo.
# 3. O deploy sobe a pasta inteira, então não publica se alguém está mexendo no código (arquivo de
#    código alterado na última hora) nem se há `dev-*` na raiz que o .vercelignore não cubra, que
#    viraria página pública.
# 4. Uma rodada por vez: o lock impede a das 23h30 de encavalar numa lenta das 21h30.

# O node saiu do Homebrew para ~/.local/node em outubro de 2026 e a tarefa passou a morrer com
# "node: command not found" na primeira linha que o usa, sem publicar nada: a base ficou parada em
# 01/10 até alguém estranhar o preço das opções no dia 05. Os dois caminhos ficam, na ordem.
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
RAIZ="$HOME/gtf-prisma"
LOCK="/tmp/prisma-cotacoes.lock"
cd "$RAIZ" || exit 1

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

if ! mkdir "$LOCK" 2>/dev/null; then log "outra rodada em andamento, saindo"; exit 0; fi
trap 'rmdir "$LOCK"' EXIT

ultima() {
  node -e 'const j=JSON.parse(require("fs").readFileSync("cache/cotahist.json","utf8"));let m="";for(const v of Object.values(j.series)){const d=Array.isArray(v.d)?v.d.at(-1):Object.keys(v).sort().at(-1);if(d>m)m=d}console.log(m)'
}

PUBLICADA_ARQ="$RAIZ/cache/.cotacoes-publicadas"
publicada=$(cat "$PUBLICADA_ARQ" 2>/dev/null || echo "")
log "início · base local até $(ultima) · publicada até ${publicada:-desconhecido}"

# Brazil Wealth: vem ANTES dos coletores da B3 de propósito, porque um erro ali sai com exit e
# o painel macro não pode depender disso. Não faz deploy: publica a linha bw:macro no Supabase.
# O arquivo da ANBIMA é o passo que não tem volta: ela só serve os últimos seis dias úteis, e
# dia que não for guardado aqui some do histórico para sempre.
node scripts/bw-anbima-arquivo.mjs >>"$HOME/Library/Logs/prisma-bw.log" 2>&1 || log "aviso: arquivo diário da ANBIMA falhou (ver prisma-bw.log)"
node scripts/bw-macro.mjs --publicar >>"$HOME/Library/Logs/prisma-bw.log" 2>&1 && log "BW: painel macro publicado" || log "aviso: painel macro BW não publicou (ver prisma-bw.log)"

npm run --silent cotahist >/dev/null 2>&1 || { log "ERRO no npm run cotahist"; exit 1; }
npm run --silent cotahist:simulador >/dev/null 2>&1 || { log "ERRO no npm run cotahist:simulador"; exit 1; }
npm run --silent cdi >/dev/null 2>&1 || log "aviso: CDI não atualizou (segue com o anterior)"
npm run --silent cripto >/dev/null 2>&1 || log "aviso: bitcoin não atualizou (segue com a série anterior)"
npm run --silent externas >/dev/null 2>&1 || log "aviso: LFTS11 não atualizou, o Yahoo recusou (segue com a série anterior)"

depois=$(ultima)
log "base agora até $depois"

if [ -n "$publicada" ] && [[ ! "$depois" > "$publicada" ]]; then
  log "sem pregão novo desde a última publicação ($publicada), nada a publicar"
  exit 0
fi

# Trava do deploy: ninguém editando código agora.
# Só bloqueia o dev-* que o .vercelignore NÃO cobre. Ele já tira dev-*.html e dev-*.json do deploy
# (conferido em 05/10/2026: os três harness de 30/09 devolvem 404 em produção), e bloquear por eles
# deixava a base de preços parada por dias à espera de alguém apagar um arquivo que nunca subiria.
expostos=$(ls -d dev-* 2>/dev/null | grep -vE '\.(html|json)$')
if [ -n "$expostos" ]; then
  log "BLOQUEADO: há dev-* na raiz que o .vercelignore não cobre, não publico:"
  echo "$expostos" | sed 's/^/    /'
  exit 2
fi
recentes=$(find app api index.html server.js vercel.json -type f -mmin -60 \
  ! -name '_dados-carteira.cjs' ! -name '_dados-simulador.cjs' ! -name '_ativo-dados.js' \
  ! -name '_ativo-precos.js' ! -name '_ativo-fundamentos.js' ! -name '_ativo-universo.js' ! -name '_ativo-fichas.js' 2>/dev/null)
if [ -n "$recentes" ]; then
  log "BLOQUEADO: código alterado na última hora, não publico para não subir trabalho pela metade:"
  echo "$recentes" | sed 's/^/    /'
  exit 2
fi

# Plataforma de ações (tela Ativo, busca avançada, setores): demonstrações, proventos e o universo
# de indicadores. Tudo depois da trava do deploy, para não gastar a noite num dia sem publicação,
# e nenhum passo derruba a publicação das cotações: se um coletor falha, o universo é refeito com
# a base anterior dele, e o aviso fica no log.
npm run --silent fundamentos >/dev/null 2>&1 || log "aviso: CVM não atualizou (segue com as demonstrações anteriores)"
npm run --silent proventos >/dev/null 2>&1 || log "aviso: proventos não atualizaram (segue com a base anterior)"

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
    || log "aviso: $velho não atualizou (a B3 pode ter cortado o IP; tenta de novo amanhã)"
fi

npm run --silent universo >/dev/null 2>&1 || log "aviso: universo não foi refeito (publica o anterior)"

npm run --silent publicar:cache >/dev/null 2>&1 || { log "ERRO no publicar:cache"; exit 1; }
npm run --silent publicar:ativo >/dev/null 2>&1 || { log "ERRO no publicar:ativo"; exit 1; }

# O CLI da Vercel (62 em diante) usa token que vence em 8 horas. A chamada que encontra o token
# vencido falha com "Not authorized" e só ENTÃO o renova, sem tentar de novo: em 05/10/2026 a
# rodada das 23h30 coletou e republicou tudo e morreu exatamente aqui. O `whoami` renova antes, e
# o deploy tem segunda tentativa para o caso de a renovação acontecer no meio.
vercel whoami --scope the-link-37ad8d02 >/dev/null 2>&1

publicou=""
for tentativa in 1 2; do
  if vercel --prod --cwd "$RAIZ" --scope the-link-37ad8d02 --yes >/tmp/prisma-cotacoes-deploy.txt 2>&1; then publicou=1; break; fi
  log "deploy falhou na tentativa $tentativa:"; tail -3 /tmp/prisma-cotacoes-deploy.txt | sed 's/^/    /'
  sleep 20
done
if [ -n "$publicou" ]; then
  echo "$depois" > "$PUBLICADA_ARQ"
  log "publicado em produção com cotações até $depois"
else
  log "ERRO no deploy, desisti depois de duas tentativas"; exit 1
fi
