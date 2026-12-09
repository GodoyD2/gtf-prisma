#!/bin/bash
# Site público (research/) com a cotação do dia da B3, na abertura e no fechamento do pregão.
#
#   Agendado por ~/Library/LaunchAgents/com.gtf.prisma-site.plist, seg a sex: de 30 em 30 minutos das
#   10h20 às 17h50 (abertura, preço do pregão em andamento) e às 18h20 (fechamento). Até 16/11/2026
#   eram só 10h20 e 18h20, e o site passava o dia com o preço de cinco minutos depois da abertura.
#   Rodar à mão:   bash scripts/site-agendado.sh   (o modo sai do relógio, como na tarefa)
#   Ensaio:        DRY_RUN=1 bash scripts/site-agendado.sh
#   Log:           ~/Library/Logs/prisma-site.log
#
# Quem faz o trabalho é o cotacoes-diarias.sh com SO_SITE: gera research/dados.js com o último
# negócio da B3 (site-dados.mjs --ao-vivo) e publica só ele, por cima da cópia que está no ar.
#
# O modo sai da hora, e não de cada horário do plist, porque o launchd roda a tarefa perdida quando
# o Mac acorda. Até 18h20 é abertura: preço do pregão em andamento, textos do último fechamento. Depois
# é fechamento: o pregão já fechou (18h no horário de inverno americano, 17h no de verão, e a cotação
# vem com 15 minutos de atraso) e os textos passam a ser os do dia. Fim de semana, feriado ou base
# sem o pregão anterior terminam sem publicar.

# Dia sem pregão na B3 (feriado em dia útil e fim de semana, calendário em scripts/_feriados-b3.mjs): nem
# abertura nem cotação do dia (16/11/2026), mas o PANORAMA (scripts/site-panorama.mjs, desde 20/11/2026, pedido do
# dono: "lá fora o mercado tá sendo massacrado... e n estamos noticiando isso"): no feriado, manhã (8h30), tarde
# (13h) e noite (18h20); no sábado a partir das 10h e no domingo a partir das 17h. Uma vez por turno: as outras
# rodadas do dia saem sem fazer nada.
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
if ! sem=$(node "$HOME/gtf-prisma/scripts/_feriados-b3.mjs"); then
  if turno=$(node "$HOME/gtf-prisma/scripts/site-panorama.mjs" --turno); then
    echo "$(date '+%Y-%m-%d %H:%M:%S') $sem: panorama ($turno)"
    SO_SITE=panorama exec /bin/bash "$HOME/gtf-prisma/scripts/cotacoes-diarias.sh"
  fi
  echo "$(date '+%Y-%m-%d %H:%M:%S') $sem: rodada do site pulada ($turno)"; exit 0
fi

# Antes das 10h é a manhã: sem cotação do dia, o pacote do pregão anterior com a abertura redigida pelo
# Claude (scripts/site-textos.mjs), com o exterior da madrugada e as notícias da noite. Às 8h30, com
# repescagem às 8h50 (pedido do dono, 17/11/2026: a abertura "deveria sair 8:45, não 10 e pouca"; a das
# 8h18 de 17/11 esgotou o tempo da redação, ficou o texto automático, e a redigida só saiu às 10h01,
# refeita à mão). Até 17/11 era uma rodada só, às 8h15. Desde 09/12/2026 (pedido do dono: "tente de 15 em 15 min")
# a manhã também roda às 9h05, 9h20, 9h35 e 9h50: cada uma redige se faltar e publica se ainda não saiu.
agora=$(( 10#$(date +%H) * 60 + 10#$(date +%M) ))
if [ "$agora" -ge $(( 18 * 60 + 20 )) ]; then modo=fechamento; elif [ "$agora" -lt $(( 10 * 60 )) ]; then modo=manha; else modo=abertura; fi
# A repescagem (manhã depois das 8h45) só roda se a abertura de hoje não saiu redigida E publicada: com a
# redação de hoje no cache (cache/site-textos.json, abertura-AAAA-MM-DD com ok) e uma publicação da manhã
# no log depois dela, não há o que refazer. Redigida e não publicada (deploy que falhou), ela publica.
if [ "$modo" = manha ] && [ "$agora" -ge $(( 8 * 60 + 45 )) ] && node -e '
  const fs = require("fs");
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const t = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))[`abertura-${hoje}`];
  if (!t?.ok) process.exit(1);
  const em = new Date(t.em).toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" });
  // Qualquer publicação do site depois da redação vale (a da manhã, a do pregão ou a da noite que escorregou).
  const linhas = [process.argv[2], process.argv[3]].flatMap((f) => { try { return fs.readFileSync(f, "utf8").split("\n"); } catch { return []; } });
  const pub = linhas.filter((l) => l.startsWith(hoje) && (l.includes("site publicado") || l.includes("publicado em produção")));
  process.exit(pub.some((l) => l.slice(0, 19) >= em) ? 0 : 1);
' "$HOME/gtf-prisma/cache/site-textos.json" "$HOME/Library/Logs/prisma-site.log" "$HOME/Library/Logs/prisma-cotacoes.log" 2>/dev/null; then
  echo "$(date '+%Y-%m-%d %H:%M:%S') repescagem da manhã pulada: a abertura de hoje já saiu redigida e publicada"; exit 0
fi
# Abertura redigida FORA da trava (08/12/2026). A rodada da noite de 07/12 ficou presa das 22h às 9h29 com o Mac
# dormindo e segurou a trava a manhã inteira: as rodadas das 8h30, 8h50 e 10h20 saíram em "outra rodada em
# andamento" e o automático ficou no ar. Agora, sem a abertura de hoje redigida no cache, ela é redigida aqui só para
# o cache (SITE_SAIDA: o research/dados.js e o lado pago não mudam): na manhã quando a trava está tomada, e nas
# rodadas do pregão até as 13h (segunda chance, se a manhã falhou ou não rodou). A primeira rodada que publicar leva o
# texto. Tentativas por dia limitadas pelo site-textos.mjs.
abertura_ok() {
  node -e '
    const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    try { const t = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[`abertura-${hoje}`]; process.exit(t?.ok || (t?.tentativasTotal || 0) >= 6 ? 0 : 1); } catch { process.exit(1); }
  ' "$HOME/gtf-prisma/cache/site-textos.json"
}
if { [ "$modo" = manha ] && [ -d /tmp/prisma-cotacoes.lock ]; } || { [ "$modo" = abertura ] && [ "$agora" -lt $(( 13 * 60 )) ]; }; then
  if ! abertura_ok; then
    tmp=$(mktemp -t prisma-abertura)
    cd "$HOME/gtf-prisma" && { echo "--- $(date '+%Y-%m-%d %H:%M:%S') (abertura fora da trava, só o texto)"; SITE_SAIDA="$tmp" node scripts/site-dados.mjs --redigir=abertura 2>&1 | grep -E "^texto|aviso: texto|ERRO|Error" ; } >>"$HOME/Library/Logs/prisma-site.log"
    rm -f "$tmp" "$tmp.pago.js"
  fi
fi
SO_SITE=$modo exec /bin/bash "$HOME/gtf-prisma/scripts/cotacoes-diarias.sh"
