#!/bin/bash
# Sincroniza o acervo de research do Drive com o Prisma, uma vez por dia (7h).
#
#   Agendado por ~/Library/LaunchAgents/com.gtf.prisma-sellside.plist (todo dia às 7h).
#   Rodar à mão:   bash scripts/sellside-agendado.sh
#   Log:           ~/Library/Logs/prisma-sellside.log
#
# Só LÊ o Drive (o acervo é somente leitura) e publica o índice no Supabase: não faz deploy.
# Cada rodada extrai até 500 PDFs; o acúmulo vai sendo vencido nas rodadas seguintes.
# O próprio sincronizar-sellside.mjs tem lock por PID, então rodada lenta não encavala.

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
cd "$HOME/gtf-prisma" || exit 1
echo "$(date '+%Y-%m-%d %H:%M:%S') início"
node scripts/sincronizar-sellside.mjs 2>&1 | tail -5
echo "$(date '+%Y-%m-%d %H:%M:%S') fim (código ${PIPESTATUS[0]})"
