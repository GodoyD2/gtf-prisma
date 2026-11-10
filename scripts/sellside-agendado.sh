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

export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
# A varredura limita as leituras a 12; disponibiliza threads para o File Provider.
export UV_THREADPOOL_SIZE=16
cd "$HOME/gtf-prisma" || exit 1
echo "$(date '+%Y-%m-%d %H:%M:%S') início"
INICIO=$(date -u +%Y-%m-%dT%H:%M:%SZ)

# Batimento no Supabase (linha saude:sellside), lido pela tela de saúde. Nunca derruba a rodada.
batimento() { node scripts/saude.mjs sellside "$1" "$INICIO" "$2" || true; }

# Com o Google Drive para Desktop fechado, a pasta do Drive no Mac continua de pé mostrando a
# ÚLTIMA lista de arquivos que ele conhecia, e a varredura terminava "ok" sem nada novo. Foi assim
# de 28/10 a 04/11/2026: 66 relatórios de novembro e ~800 de outubro ficaram fora do Prisma. Agora
# o app é aberto antes, e com tempo para ele trazer a lista nova; se não subir, a rodada para.
if ! pgrep -x "Google Drive" >/dev/null; then
  echo "Google Drive para Desktop estava fechado; abrindo e esperando a lista de arquivos atualizar."
  open -a "Google Drive"
  sleep 180
  if ! pgrep -x "Google Drive" >/dev/null; then
    echo "Google Drive para Desktop não abriu: sincronização NÃO feita, para não publicar acervo parado."
    echo "$(date '+%Y-%m-%d %H:%M:%S') fim (código 2)"
    batimento falha "Google Drive para Desktop não abriu; sincronização não feita"
    exit 2
  fi
fi
# caffeinate -i: às 7h o Mac costuma estar em despertar escuro e volta a dormir no meio da rodada,
# com a rede parada; foi a causa provável dos "aborted due to timeout" de 06 a 10/11/2026.
SAIDA=$(caffeinate -i node scripts/sincronizar-sellside.mjs 2>&1); CODIGO=$?
echo "$SAIDA" | tail -6
echo "$(date '+%Y-%m-%d %H:%M:%S') fim (código $CODIGO)"
if [ "$CODIGO" -eq 0 ]; then batimento ok "$(echo "$SAIDA" | tail -1)"
else batimento falha "código $CODIGO: $(echo "$SAIDA" | tail -1)"; fi
exit "$CODIGO"
