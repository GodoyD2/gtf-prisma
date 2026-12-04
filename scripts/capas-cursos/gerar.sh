#!/bin/bash
# Capas dos cursos do site (research/unidades/<id>.jpg, 648 x 848), desde 04/12/2026.
# Cada capa é a página capa.html#<id>, fotografada pelo Chrome sem janela e gravada em JPG. Precisa de internet (fontes).
# Os recortes dos mentores (recortes/*.png) saíram das capas antigas da Memberkit com recortar.swift (Vision do macOS);
# o do Desafio passou depois por barras-desafio.swift (as barras do gráfico na frente da camiseta), o das Aulas Mensais
# por limpar-mensais.swift (um pedaço do calendário no alto da cabeça) e o do Trading Floor por dupla-tf.swift (só
# Corleta e Sanita, os dois da esquerda: o da direita saiu da equipe).
# Uso: bash scripts/capas-cursos/gerar.sh [ids...]   (sem ids, todas)
set -euo pipefail
cd "$(dirname "$0")"
CH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
DEST=../../research/unidades
TMP=$(mktemp -d)
for id in ${@:-tf desafio zero sanita brondi mensais}; do
  "$CH" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files --force-device-scale-factor=1 \
    --window-size=648,848 --virtual-time-budget=10000 --screenshot="$TMP/$id.png" "file://$PWD/capa.html#$id" 2>/dev/null
  sips -s format jpeg -s formatOptions 84 "$TMP/$id.png" --out "$DEST/$id.jpg" >/dev/null
  echo "$DEST/$id.jpg"
done
rm -rf "$TMP"
