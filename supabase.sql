-- Sextante · persistência opcional no Supabase.
-- Só é necessário para a base ficar no servidor quando o app roda na Vercel.
-- Localmente o padrão é o arquivo data/db.json e nada disso precisa existir.
--
-- Rode no SQL Editor do projeto Supabase.

create table if not exists sx_base (
  id            text primary key,
  payload       jsonb not null,
  atualizado_em timestamptz not null default now()
);

-- RLS ligado e sem policy: nenhum cliente anônimo lê ou escreve.
-- Só a service_role (que fica na variável de ambiente do servidor) tem acesso.
alter table sx_base enable row level security;

-- Linha única onde o app grava tudo.
insert into sx_base (id, payload)
values ('default', '{"versao":1,"carteiras":[],"transacoes":[],"preferencias":{}}'::jsonb)
on conflict (id) do nothing;

-- Depois, na Vercel:
--   vercel env add SUPABASE_URL
--   vercel env add SUPABASE_SERVICE_ROLE_KEY
--   vercel env add BRAPI_TOKEN
