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

# Dia sem pregão na B3 (feriado em dia útil, calendário em scripts/_feriados-b3.mjs): nenhuma rodada,
# nem a abertura redigida da manhã (16/11/2026).
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
if ! sem=$(node "$HOME/gtf-prisma/scripts/_feriados-b3.mjs"); then echo "$(date '+%Y-%m-%d %H:%M:%S') $sem: rodada do site pulada"; exit 0; fi

# Antes das 10h é a manhã (8h15): sem cotação do dia, o pacote do pregão anterior com a abertura
# redigida pelo Claude (scripts/site-textos.mjs), com o exterior da madrugada e as notícias da noite.
agora=$(( 10#$(date +%H) * 60 + 10#$(date +%M) ))
if [ "$agora" -ge $(( 18 * 60 + 20 )) ]; then modo=fechamento; elif [ "$agora" -lt $(( 10 * 60 )) ]; then modo=manha; else modo=abertura; fi
SO_SITE=$modo exec /bin/bash "$HOME/gtf-prisma/scripts/cotacoes-diarias.sh"
