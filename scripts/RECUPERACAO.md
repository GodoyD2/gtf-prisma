# Recuperar o Prisma num Mac novo

O site e os dados em produção não dependem do Mac: a Vercel serve o que foi publicado por último e o
Supabase guarda carteiras, Guia, cartas e acervo. O que o Mac faz é ATUALIZAR (cotações, textos, bases).
Sem ele o site fica no ar com o último dado. Este roteiro põe as rodadas de volta em outro Mac no mesmo dia.

Este arquivo fica em `scripts/` de propósito: arquivo na raiz do projeto vira página pública na Vercel.

## O que existe fora do Mac

| o quê | onde | quem mantém |
| --- | --- | --- |
| código no ar | GitHub, `main` | `cotacoes-diarias.sh`, a cada publicação de código |
| todos os branches, inclusive o `main` local | GitHub, `refs/backup/<branch>` | `backup-noturno.sh`, toda noite |
| dados fora do git, trabalho sem commit, agendamentos, memória do Claude | Meu Drive, pasta `Prisma-backup`, um `prisma-AAAA-MM-DD.tgz` por noite (7 últimas, uns 36 MB cada) | `backup-noturno.sh`, toda noite à 0h40 |
| o que é pesado e se refaz ou muda devagar: acervo em texto, `historico/`, protótipos, PDFs dos relatórios | mesma pasta, `prisma-pesado-AAAA-MM-DD.tgz`, um por semana (2 últimos, uns 230 MB cada) | o mesmo script |
| carteiras, Guia, cartas, acervo, permissões | Supabase | o próprio app |
| variáveis de ambiente de produção | Vercel | ficam lá |
| chaves do `.env.local` | gerenciador de senhas do dono | o dono, uma vez (lista abaixo) |

A cópia da noite grava o batimento `saude:backup` no Supabase e o log em `~/Library/Logs/prisma-backup.log`.
Não entram nela, porque se refazem: os zips da B3 e da CVM (`cache/*.zip`, 3,2 GB), `cache/sec` e `cache/bin`.

## O que guardar no gerenciador de senhas (uma vez)

O conteúdo do arquivo `~/gtf-prisma/.env.local`, inteiro, numa nota segura. São estas chaves:

- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (a de serviço não vem pelo `vercel env pull`)
- `BRAPI_TOKEN` (e `BRAPI_TOKEN_2` a `_5`, se houver)
- `ANTHROPIC_API_KEY`

E o acesso a estas contas, com a segunda etapa de login num lugar que não seja só o Mac:

- GitHub (`GodoyD2`): o push usa um token guardado nas Chaves do macOS; num Mac novo cria-se outro.
- Vercel (time `the-link-37ad8d02`, projeto `gtf-prisma`).
- Supabase: o projeto do Prisma e o `meu-prisma` (login do site público).
- Google: a conta do Drive (acervo sell-side, runs de crédito, `Prisma-backup`) e o projeto `prisma-by-the-link` no Google Cloud.
- Anthropic (console da API) e brapi.dev.
- O login de administrador do próprio Prisma.

Todas as chaves do `.env.local` podem ser copiadas de novo dos painéis dessas contas. A nota só poupa tempo;
o que não pode faltar é conseguir entrar nas contas.

## Passo a passo

1. Instale: ferramentas de linha de comando (`xcode-select --install`), Node 22 ou mais novo, Vercel CLI
   (`npm i -g vercel`), Google Chrome e Google Drive para Desktop (modo streaming, com a conta do Drive).
   No Drive, confira que os atalhos "Consolidação SellSide" e "Runs de Crédito" estão no Meu Drive.
2. Baixe o código, na pasta com este nome exato (os scripts têm o caminho escrito):

   ```bash
   git clone https://github.com/GodoyD2/gtf-prisma.git ~/gtf-prisma
   ```

3. Crie `~/gtf-prisma/.env.local` com o conteúdo da nota do gerenciador de senhas.
4. Entre na Vercel: `vercel login`.
5. Rode o instalador:

   ```bash
   bash ~/gtf-prisma/scripts/instalar-mac.sh
   ```

   Ele confere os programas, restaura o pacote mais novo do `Prisma-backup`, traz os branches de trabalho,
   confere chaves e login e recria os horários. Cada pendência sai numa linha `FALTA` com o que fazer; resolva
   e rode de novo. Os horários só são instalados quando não falta nada.
6. Confira sem publicar: `DRY_RUN=1 bash scripts/cotacoes-diarias.sh`. A primeira rodada baixa de novo os
   arquivos da B3 e da CVM e demora mais que os 35 minutos de costume.

## Depois

- O trabalho que estava sem commit nas outras cópias fica em `~/gtf-prisma-sem-commit/`: um `.patch` e um
  `-novos.tgz` por cópia. Para retomar: `git worktree add ../gtf-prisma-<nome> <branch>`, e dentro dela
  `git apply` do patch e `tar -xzf` dos novos.
- Se o instalador avisar que o `main` da cópia difere do `main` do GitHub, havia commit ainda não publicado:
  `git merge --ff-only backup/main`.
- No macOS, a primeira rodada agendada que ler o Drive pode pedir permissão de acesso à pasta: aceite.

## O que foi testado e o que não foi

Testado em 24/11/2026: a cópia (28.495 arquivos nos dois pacotes, 36 MB e 231 MB, 30 s), a restauração num clone
novo em outra pasta, comparada arquivo a arquivo com a pasta de trabalho, e uma busca do valor de cada chave do
`.env.local` dentro dos dois pacotes (nenhuma). Não testado, porque exige um Mac vazio: a instalação dos
programas, a primeira rodada completa baixando os arquivos antigos da B3 e da CVM, e as permissões do macOS
para o launchd ler o Drive.
