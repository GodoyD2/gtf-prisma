#!/bin/bash
# Kit de recuperação: põe o Prisma para rodar num Mac novo a partir do GitHub e da cópia da noite.
#
#   git clone https://github.com/GodoyD2/gtf-prisma.git ~/gtf-prisma
#   bash ~/gtf-prisma/scripts/instalar-mac.sh
#
# Passo a passo, com o que fazer ANTES (contas, programas e chaves): scripts/RECUPERACAO.md.
# Pode rodar de novo quantas vezes precisar: cada passo confere o que já está feito.
#
#   --pacote=<arquivo.tgz>   usa este pacote em vez do mais novo do Meu Drive/Prisma-backup
#   --sem-agendar            restaura tudo e não instala os horários no launchd
#   --ensaio=<pasta>         restaura numa pasta qualquer (um clone do repositório) sem tocar em
#                            launchd, ~/.claude nem nas checagens de caminho: é o teste da cópia
#
# O que ele faz: confere os programas, restaura os arquivos que o git não tem (dados, históricos,
# pacotes gerados), traz os branches de trabalho de refs/backup, confere as chaves e o login da Vercel
# e recria os horários das rodadas. Chave nenhuma está na cópia: o .env.local é preenchido à mão, do
# gerenciador de senhas.

export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
PACOTE=""; AGENDAR=1; ENSAIO=""
for a in "$@"; do
  case "$a" in
    --pacote=*) PACOTE="${a#--pacote=}" ;;
    --sem-agendar) AGENDAR=0 ;;
    --ensaio=*) ENSAIO="${a#--ensaio=}"; AGENDAR=0 ;;
    *) echo "opção desconhecida: $a"; exit 2 ;;
  esac
done
RAIZ="${ENSAIO:-$HOME/gtf-prisma}"
ok() { echo "  ok    $*"; }
falta() { echo "  FALTA $*"; PENDENTE=$((PENDENTE + 1)); }
PENDENTE=0

echo; echo "1. Pasta e programas"
[ -d "$RAIZ/.git" ] || { echo "  $RAIZ não é um clone do repositório. Rode: git clone https://github.com/GodoyD2/gtf-prisma.git ~/gtf-prisma"; exit 1; }
cd "$RAIZ" || exit 1
# Os scripts agendados têm o caminho $HOME/gtf-prisma escrito: em outro lugar as rodadas não acham nada.
ok "pasta $RAIZ"
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' 2>/dev/null && ok "node $(node -v)" || falta "Node 22 ou mais novo no PATH (https://nodejs.org; os scripts procuram em ~/.local/node/bin, /opt/homebrew/bin e /usr/local/bin)"
for p in git unzip curl perl python3; do command -v $p >/dev/null && ok "$p" || falta "$p (vem com as ferramentas de linha de comando: xcode-select --install)"; done
command -v swiftc >/dev/null && ok "swiftc (PDFs da agenda e do acervo, Yahoo)" || falta "swiftc: xcode-select --install"
command -v vercel >/dev/null && ok "vercel" || falta "Vercel CLI: npm i -g vercel"
if [ -z "$ENSAIO" ]; then
  [ -d "/Applications/Google Drive.app" ] && ok "Google Drive para Desktop" || falta "Google Drive para Desktop, em modo streaming, com a conta do dono (acervo sell-side, runs de crédito e a cópia da noite)"
  [ -d "/Applications/Google Chrome.app" ] && ok "Google Chrome (PDFs)" || falta "Google Chrome (gera os PDFs dos relatórios e do guia de emissores)"
fi

echo; echo "2. Arquivos que o git não tem"
if [ -z "$PACOTE" ]; then
  PACOTE=$(ls "$HOME"/Library/CloudStorage/GoogleDrive-*/"Meu Drive"/Prisma-backup/prisma-2*.tgz 2>/dev/null | sort | tail -1)
fi
if [ -z "$PACOTE" ] || [ ! -f "$PACOTE" ]; then
  falta "o pacote da noite. Abra o Google Drive para Desktop, espere a pasta Meu Drive/Prisma-backup aparecer e rode de novo (ou baixe o prisma-AAAA-MM-DD.tgz mais novo pelo navegador e passe --pacote=<arquivo>)"
else
  EXTRAS=$(mktemp -d)
  # Arquivo que o clone já tem com outro conteúdo é o alterado sem commit na noite da cópia (pacotes
  # gerados, bases): vale o do pacote, que é o que estava no Mac.
  # O pesado da semana (acervo em texto, históricos, protótipos) vai primeiro; o da noite, por cima.
  PESADO=$(ls "$(dirname "$PACOTE")"/prisma-pesado-*.tgz 2>/dev/null | sort | tail -1)
  if [ -n "$PESADO" ] && tar -xzf "$PESADO" -C "$RAIZ"; then
    ok "restaurado $(basename "$PESADO") ($(tar -tzf "$PESADO" | wc -l | tr -d ' ') entradas)"
  else
    echo "        aviso: sem pacote pesado ao lado do da noite; o acervo em texto e os históricos são refeitos pelas rodadas (o acervo leva dias)"
  fi
  if tar -xzf "$PACOTE" -C "$RAIZ" --exclude '_extras' && tar -xzf "$PACOTE" -C "$EXTRAS" _extras; then
    ok "restaurado $(basename "$PACOTE") ($(tar -tzf "$PACOTE" | wc -l | tr -d ' ') entradas)"
    sed -n '1,3p' "$EXTRAS/_extras/MANIFESTO.txt" | sed 's/^/        /'
    # O pacote é da noite; o clone pode ser de um commit mais novo ou mais velho que o da cópia.
    DA_COPIA=$(sed -n 's/^main: //p' "$EXTRAS/_extras/MANIFESTO.txt")
    [ "$(git rev-parse HEAD)" = "$DA_COPIA" ] || echo "        aviso: o clone está em $(git rev-parse --short HEAD) e a cópia foi feita em ${DA_COPIA:0:7}; os pacotes gerados são refeitos na primeira rodada da noite"
    if [ -z "$ENSAIO" ]; then
      MEM="$HOME/.claude/projects/-Users-$(id -un)-gtf-prisma/memory"
      [ -d "$MEM" ] || { mkdir -p "$MEM" && cp -Rp "$EXTRAS/_extras/memoria/." "$MEM/" && ok "memória do projeto do Claude em $MEM"; }
      [ -f "$HOME/.claude/CLAUDE.md" ] || { cp -p "$EXTRAS/_extras/CLAUDE-global.md" "$HOME/.claude/CLAUDE.md" 2>/dev/null && ok "instruções globais do Claude"; }
    fi
    if ls "$EXTRAS/_extras/worktrees/"* >/dev/null 2>&1; then
      GUARDA="${RAIZ}-sem-commit"
      mkdir -p "$GUARDA" && cp -p "$EXTRAS/_extras/worktrees/"* "$GUARDA/" \
        && ok "trabalho sem commit das outras cópias guardado em $GUARDA (um .patch e um -novos.tgz por cópia; aplicar com git apply no branch de mesmo nome)"
    fi
  else
    falta "o pacote $PACOTE não abriu inteiro"
  fi
  rm -rf "$EXTRAS"
fi

echo; echo "3. Branches de trabalho"
if GIT_TERMINAL_PROMPT=0 git fetch -q origin '+refs/backup/*:refs/remotes/backup/*' 2>/dev/null; then
  novos=0
  for r in $(git for-each-ref --format='%(refname:short)' refs/remotes/backup); do
    b="${r#backup/}"
    git show-ref -q --verify "refs/heads/$b" || { git branch -q "$b" "$r" && novos=$((novos + 1)); }
  done
  ok "$(git for-each-ref refs/remotes/backup | wc -l | tr -d ' ') branches em refs/backup, $novos criados aqui"
  # O main do GitHub é o que está no ar; o da cópia pode ter commit que ainda não tinha sido publicado.
  if git show-ref -q --verify refs/remotes/backup/main && [ "$(git rev-parse main)" != "$(git rev-parse backup/main)" ]; then
    echo "        aviso: o main da cópia (backup/main, $(git rev-parse --short backup/main)) difere do main do GitHub ($(git rev-parse --short main)). Para ficar com o da cópia: git merge --ff-only backup/main"
  fi
else
  falta "não li refs/backup do GitHub (sem rede ou sem login do git; o primeiro git push pede o token)"
fi

echo; echo "4. Chaves e logins"
if [ -f .env.local ]; then
  for v in SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY SUPABASE_ANON_KEY BRAPI_TOKEN ANTHROPIC_API_KEY; do
    grep -q "^$v=." .env.local && ok "$v" || falta "$v no .env.local"
  done
else
  falta ".env.local: crie o arquivo na raiz com as chaves do gerenciador de senhas (lista em scripts/RECUPERACAO.md)"
fi
[ -f .vercel/project.json ] && ok "vínculo com o projeto da Vercel" || falta ".vercel/project.json: rode vercel link --scope the-link-37ad8d02 e escolha o projeto gtf-prisma"
if [ -z "$ENSAIO" ]; then
  vercel whoami >/dev/null 2>&1 && ok "login da Vercel" || falta "login da Vercel: rode vercel login"
fi

echo; echo "5. Horários das rodadas"
if [ "$AGENDAR" = 0 ]; then
  echo "  pulado (--sem-agendar ou --ensaio)"
elif [ "$PENDENTE" -gt 0 ]; then
  echo "  NÃO instalados: resolva os $PENDENTE itens marcados FALTA e rode de novo. Rodada agendada sem chave ou sem dado publicaria site vazio."
else
  mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
  for modelo in scripts/launchd/com.gtf.prisma-*.plist; do
    nome=$(basename "$modelo" .plist); destino="$HOME/Library/LaunchAgents/$nome.plist"
    sed "s#__HOME__#$HOME#g" "$modelo" > "$destino"
    launchctl bootout "gui/$(id -u)/$nome" 2>/dev/null
    launchctl bootstrap "gui/$(id -u)" "$destino" && ok "$nome" || falta "launchctl não carregou $nome"
  done
fi

echo
if [ "$PENDENTE" -gt 0 ]; then
  echo "Faltam $PENDENTE itens (linhas FALTA acima). Resolva e rode de novo."
  exit 1
fi
echo "Pronto. Para conferir sem publicar nada:  DRY_RUN=1 bash scripts/cotacoes-diarias.sh"
echo "A primeira rodada da noite baixa de novo os arquivos da B3 e da CVM (uns 3 GB) e demora mais."
