#!/bin/bash
# Guia de Renda Fixa · Emissores bancários (The Link Research): confere todo dia se o Bacen publicou
# data-base nova do IF.data e, se publicou, gera o guia, o cartão e as mudanças de nível.
#
#   Agendado por ~/Library/LaunchAgents/com.gtf.prisma-emissores.plist (todo dia às 10h30).
#   Rodar à mão:   bash scripts/emissores-agendado.sh
#   Log:           ~/Library/Logs/prisma-emissores.log
#
# O IF.data é trimestral (março, junho, setembro e dezembro) e sai uns dois meses depois do fim do
# trimestre, sem dia marcado: por isso a conferência é diária e barata (uma consulta pequena à API).
# NÃO publica nada: o cartão sai como rascunho e quem publica é o Research. Não faz deploy.

export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
cd "$HOME/gtf-prisma" || exit 1
echo "$(date '+%Y-%m-%d %H:%M:%S') início"
INICIO=$(date -u +%Y-%m-%dT%H:%M:%SZ)
batimento() { node scripts/saude.mjs emissores "$1" "$INICIO" "$2" || true; }

SAIDA=$(caffeinate -i node scripts/research-emissores.mjs --se-houver-nova 2>&1); CODIGO=$?
echo "$SAIDA" | tail -8
RESULTADO=$(echo "$SAIDA" | grep '^RESULTADO:' | tail -1 | sed 's/^RESULTADO: //')
if [ $CODIGO -ne 0 ]; then
  # A API do Bacen cai de vez em quando: a rodada de amanhã tenta de novo.
  batimento falha "$(echo "$SAIDA" | grep '^ERRO' | tail -1)"
  echo "$(date '+%Y-%m-%d %H:%M:%S') fim (código $CODIGO)"
  exit $CODIGO
fi
batimento ok "${RESULTADO:-sem resultado}"
case "$RESULTADO" in
  nova*)
    # Data-base nova: avisa no Mac. O Research revisa o PDF e o cartão em dados/research/emissores/.
    osascript -e "display notification \"$RESULTADO. Guia e cartão em dados/research/emissores, aguardando o Research.\" with title \"IF.data: data-base nova\"" >/dev/null 2>&1 || true
    ;;
esac
echo "$(date '+%Y-%m-%d %H:%M:%S') fim"
