#!/bin/bash
# Kit de recuperação: cópia de tudo que só existe neste Mac, toda noite, para fora dele.
#
#   Agendado por ~/Library/LaunchAgents/com.gtf.prisma-backup.plist (todo dia à 0h40, depois da rodada
#   das 23h30; com o Mac dormindo, roda ao acordar).
#   Rodar à mão:   bash scripts/backup-noturno.sh
#   Ensaio:        BACKUP_DESTINO=/algum/lugar BACKUP_SEM_PUSH=1 bash scripts/backup-noturno.sh
#   Log:           ~/Library/Logs/prisma-backup.log
#   Restaurar:     bash scripts/instalar-mac.sh   (passo a passo em scripts/RECUPERACAO.md)
#
# Pedido do dono (24/11/2026): as rodadas continuam no Mac, mas, se o Mac sumir, tudo tem de voltar a
# rodar no mesmo dia em outro. São duas cópias:
#
# 1. CÓDIGO: todo branch local vai para o GitHub em refs/backup/<branch>, com força. Fora de refs/heads de
#    propósito: push em branch dispara deploy de prévia na Vercel nos branches antigos (os de antes de
#    24/11/2026 não têm o "deploymentEnabled": false), e o main do GitHub tem de continuar igual ao que
#    está no ar (quem o move é o cotacoes-diarias.sh). refs/backup não aparece na tela do GitHub, mas
#    volta com: git fetch origin '+refs/backup/*:refs/remotes/backup/*'
#
# 2. DADOS: um .tgz por noite na pasta "Prisma-backup" do Meu Drive (Google Drive para Desktop, que este
#    Mac já usa: nenhuma credencial nova), com tudo da pasta de trabalho que o git não tem (arquivo fora
#    do git, ignorado ou alterado sem commit), o que há sem commit nas outras cópias de trabalho, os
#    agendamentos do launchd e a memória do projeto. Ficam as 7 últimas noites.
#    O que é pesado e muda devagar ou se refaz (cache/sellside-sync, historico/, prototipo/, os PDFs dos relatórios, cache/historico-*, dados/backups) vai num
#    pacote à parte, prisma-pesado-AAAA-MM-DD.tgz, uma vez por semana (ficam 2). Motivo: arquivo apagado
#    no Drive passa 30 dias na lixeira contando na cota; com tudo junto eram 305 MB por noite, uns 9 GB
#    de lixeira num Gmail de 15 GB.
#
# NÃO entram, e por quê:
#   - .env* (chaves): segredo não é copiado para lugar nenhum; ficam no gerenciador de senhas do dono.
#   - cache/*.zip (3,2 GB da B3 e da CVM), cache/sec e cache/bin: os coletores baixam ou refazem.
#   - node_modules e .git (o git já está no GitHub).
# A pasta do acervo sell-side no Drive nunca é tocada: o destino é uma pasta própria no Meu Drive.

export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
RAIZ="$HOME/gtf-prisma"
DEPLOY="$HOME/gtf-prisma-deploy"
MANTER=7
cd "$RAIZ" || exit 1
log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
INICIO=$(date -u +%Y-%m-%dT%H:%M:%SZ)
AVISOS=""
aviso() { log "AVISO: $*"; AVISOS="$AVISOS $*;"; }
fim() { # fim <ok|falha> <mensagem>
  # Ensaio (BACKUP_DESTINO) não grava batimento: a tela de saúde é da cópia de verdade.
  [ -n "$BACKUP_DESTINO" ] || node scripts/saude.mjs backup "$1" "$INICIO" "$2${AVISOS:+ · avisos:$AVISOS}" || true
  log "fim ($1): $2"
  rm -rf "$PREPARO"
  [ "$1" = ok ] && exit 0 || exit 1
}
caffeinate -i -w $$ >/dev/null 2>&1 &
log "início"

# ---------- 1. código ----------
if [ -z "$BACKUP_SEM_PUSH" ]; then
  if SAIDA=$(GIT_TERMINAL_PROMPT=0 git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 push -q --force origin 'refs/heads/*:refs/backup/*' 2>&1); then
    log "GitHub: $(git for-each-ref refs/heads | wc -l | tr -d ' ') branches em refs/backup"
  else
    aviso "branches não foram para o GitHub ($(echo "$SAIDA" | tail -1))"
  fi
fi

# ---------- 2. dados ----------
PREPARO="$HOME/Library/Caches/prisma-backup"
rm -rf "$PREPARO"; mkdir -p "$PREPARO/_extras/worktrees" "$PREPARO/_extras/launchd" "$PREPARO/_extras/memoria" || { PREPARO=""; fim falha "não criei a pasta de preparo"; }

# Tudo que o git da pasta de trabalho não tem: fora do git, ignorado, ou alterado sem commit.
git ls-files -z --others --modified | perl -0 -lne '
  next unless -f $_ || -l $_;
  next if m{^(node_modules/|\.env|cache/[^/]*\.zip$|cache/sec/|cache/bin/)}i;
  next if m{^\.vercel/} && $_ ne ".vercel/project.json";
  next if m{(^|/)\.DS_Store$};
  print' > "$PREPARO/tudo"
PESADO='^(cache/sellside-sync/|historico/|prototipo/|cache/historico-|cache/ibov-carteiras/|api/_relatorios/|dados/relatorios/|dados/backups/)'
perl -0 -lne "print unless m{$PESADO}" < "$PREPARO/tudo" > "$PREPARO/lista"
perl -0 -lne "print if m{$PESADO}" < "$PREPARO/tudo" > "$PREPARO/lista-pesado"
QTD=$(tr -cd '\0' < "$PREPARO/lista" | wc -c | tr -d ' ')
QTD_PESADO=$(tr -cd '\0' < "$PREPARO/lista-pesado" | wc -c | tr -d ' ')
[ "$QTD" -gt 100 ] || fim falha "lista de arquivos com cara de erro ($QTD arquivos)"

# O que há sem commit nas outras cópias de trabalho (uma por thread): o que já tem commit foi no passo 1.
git worktree list --porcelain | sed -n 's/^worktree //p' | while read -r wt; do
  [ "$wt" = "$RAIZ" ] || [ "$wt" = "$DEPLOY" ] || [ ! -d "$wt" ] && continue
  nome=$(basename "$wt")
  # Sem os pacotes e as bases que as rodadas geram (176 MB de diff binário em 24/11/2026): o que vale deles
  # é o da pasta de trabalho, que já está na lista.
  git -C "$wt" diff HEAD --binary -- . ':(exclude)api/_ativo-*.js' ':(exclude)api/_dados-*.cjs' ':(exclude)api/_agenda-dados.js' \
    ':(exclude)api/_research-dados.js' ':(exclude)api/_relatorios' ':(exclude)research/dados.js' ':(exclude)cache' ':(exclude)historico' \
    ':(exclude)dados' ':(exclude)data' > "$PREPARO/_extras/worktrees/$nome.patch" 2>/dev/null
  [ -s "$PREPARO/_extras/worktrees/$nome.patch" ] || rm -f "$PREPARO/_extras/worktrees/$nome.patch"
  git -C "$wt" ls-files -z --others --exclude-standard | perl -0 -lne 'next if m{(^|/)(\.env|\.DS_Store)} || m{^(cache|historico|dados|data|node_modules)/}; print' > "$PREPARO/novos"
  [ -s "$PREPARO/novos" ] && tar -czf "$PREPARO/_extras/worktrees/$nome-novos.tgz" -C "$wt" --null -T "$PREPARO/novos" 2>/dev/null
done
rm -f "$PREPARO/novos"

cp -p "$HOME"/Library/LaunchAgents/com.gtf.prisma-*.plist "$PREPARO/_extras/launchd/" 2>/dev/null
cp -Rp "$HOME/.claude/projects/-Users-arthurgodoy-gtf-prisma/memory/." "$PREPARO/_extras/memoria/" 2>/dev/null
cp -p "$HOME/.claude/CLAUDE.md" "$PREPARO/_extras/CLAUDE-global.md" 2>/dev/null
{
  echo "Cópia do Prisma de $(date '+%Y-%m-%d %H:%M:%S')"
  echo "main: $(git rev-parse main)"
  echo "arquivos da pasta de trabalho: $QTD no pacote da noite, $QTD_PESADO no pacote pesado da semana"
  echo; echo "Branches (também no GitHub, em refs/backup):"; git for-each-ref --format='  %(refname:short) %(objectname:short) %(committerdate:short)' refs/heads
  echo; echo "Cópias de trabalho:"; git worktree list
  echo; echo "Para restaurar: bash scripts/instalar-mac.sh (ver scripts/RECUPERACAO.md)"
} > "$PREPARO/_extras/MANIFESTO.txt"

ARQ="prisma-$(date +%Y-%m-%d).tgz"
# O tar do macOS só aceita opção antes do primeiro nome: a lista vai primeiro, os extras são acrescentados depois.
{ tar -cf "$PREPARO/pacote.tar" -C "$RAIZ" --null -T "$PREPARO/lista" && tar -rf "$PREPARO/pacote.tar" -C "$PREPARO" _extras \
  && gzip -c "$PREPARO/pacote.tar" > "$PREPARO/$ARQ"; } 2>"$PREPARO/erros-tar" \
  || aviso "tar reclamou de $(wc -l < "$PREPARO/erros-tar" | tr -d ' ') arquivo(s), em geral os que mudaram no meio"
rm -f "$PREPARO/pacote.tar"
DENTRO=$(tar -tzf "$PREPARO/$ARQ" 2>/dev/null | wc -l | tr -d ' ')
[ "$DENTRO" -ge "$QTD" ] || fim falha "o pacote saiu com $DENTRO entradas para $QTD arquivos"
TAM=$(stat -f %z "$PREPARO/$ARQ")

# ---------- destino ----------
if [ -n "$BACKUP_DESTINO" ]; then
  DESTINO="$BACKUP_DESTINO"
else
  # Com o Google Drive para Desktop fechado, a pasta continua de pé mas nada sobe (ver sellside-agendado.sh).
  if ! pgrep -x "Google Drive" >/dev/null; then
    log "Google Drive para Desktop estava fechado; abrindo."
    open -a "Google Drive"; sleep 120
    pgrep -x "Google Drive" >/dev/null || fim falha "Google Drive para Desktop não abriu; a cópia de dados NÃO saiu do Mac"
  fi
  MEU=$(ls -d "$HOME"/Library/CloudStorage/GoogleDrive-*/"Meu Drive" 2>/dev/null | head -1)
  [ -n "$MEU" ] || fim falha "não achei o Meu Drive em ~/Library/CloudStorage"
  DESTINO="$MEU/Prisma-backup"
fi
mkdir -p "$DESTINO" || fim falha "não criei $DESTINO"
cp "$PREPARO/$ARQ" "$DESTINO/.$ARQ.parcial" && mv -f "$DESTINO/.$ARQ.parcial" "$DESTINO/$ARQ" || fim falha "não copiei o pacote para $DESTINO"
[ "$(stat -f %z "$DESTINO/$ARQ" 2>/dev/null)" = "$TAM" ] || fim falha "o pacote no destino não tem o tamanho do original"
cp -p "$PREPARO/_extras/MANIFESTO.txt" "$DESTINO/ULTIMA-COPIA.txt" 2>/dev/null
# O roteiro vai junto, legível pelo navegador: num Mac novo é a primeira coisa que se procura.
cp "$RAIZ/scripts/RECUPERACAO.md" "$DESTINO/COMO-RECUPERAR.md" 2>/dev/null

# Ficam as $MANTER noites mais novas (o nome tem a data, então a ordem do nome é a do tempo).
ls "$DESTINO" | grep -E '^prisma-[0-9]{4}-[0-9]{2}-[0-9]{2}\.tgz$' | sort -r | tail -n +$((MANTER + 1)) | while read -r velho; do
  rm -f "$DESTINO/$velho" && log "apagado o pacote antigo $velho"
done

# Pacote pesado: quando o mais novo do destino tem 7 dias ou mais (ou não existe). Falha aqui é aviso:
# o pacote da noite, que é o que não se refaz, já saiu.
ULTIMO_PESADO=$(ls "$DESTINO" | grep -E '^prisma-pesado-[0-9]{4}-[0-9]{2}-[0-9]{2}\.tgz$' | sort | tail -1)
LIMITE=$(date -v-7d +%Y-%m-%d)
RESUMO_PESADO="pesado de ${ULTIMO_PESADO:14:10}"
if [ -z "$ULTIMO_PESADO" ] || [ ! "${ULTIMO_PESADO:14:10}" \> "$LIMITE" ]; then
  ARQP="prisma-pesado-$(date +%Y-%m-%d).tgz"
  tar -czf "$PREPARO/$ARQP" -C "$RAIZ" --null -T "$PREPARO/lista-pesado" 2>/dev/null
  DENTROP=$(tar -tzf "$PREPARO/$ARQP" 2>/dev/null | wc -l | tr -d ' ')
  TAMP=$(stat -f %z "$PREPARO/$ARQP" 2>/dev/null || echo 0)
  if [ "$DENTROP" -ge "$QTD_PESADO" ] && cp "$PREPARO/$ARQP" "$DESTINO/.$ARQP.parcial" && mv -f "$DESTINO/.$ARQP.parcial" "$DESTINO/$ARQP" \
     && [ "$(stat -f %z "$DESTINO/$ARQP" 2>/dev/null)" = "$TAMP" ]; then
    RESUMO_PESADO="pesado novo com $QTD_PESADO arquivos e $((TAMP / 1048576)) MB"
    ls "$DESTINO" | grep -E '^prisma-pesado-[0-9]{4}-[0-9]{2}-[0-9]{2}\.tgz$' | sort -r | tail -n +3 | while read -r velho; do
      rm -f "$DESTINO/$velho" && log "apagado o pacote pesado antigo $velho"
    done
  else
    aviso "o pacote pesado da semana não saiu ($DENTROP de $QTD_PESADO arquivos)"
  fi
fi

fim ok "$ARQ com $QTD arquivos e $((TAM / 1048576)) MB em $(basename "$DESTINO"); $RESUMO_PESADO"
