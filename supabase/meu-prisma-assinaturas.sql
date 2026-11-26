-- Prisma by The Link Research · assinaturas pagas (Digital Manager Guru).
--
-- Rode no SQL Editor do projeto Supabase meu-prisma (o do público, separado do da casa, o mesmo da tabela
-- meu_prisma_carteiras). Uma linha por assinatura da Guru, gravada pela rota /api/assinatura a cada aviso.
--
-- O RLS fica LIGADO e SEM nenhuma política, de propósito: nenhum navegador lê ou escreve esta tabela, nem
-- logado. Só a rota da Vercel, com a chave de serviço (MEUPRISMA_SUPABASE_SERVICE), lê e grava, e ela só
-- devolve a cada pessoa o plano dela.
create table if not exists public.assinaturas (
  guru_id text primary key,                 -- id da assinatura na Guru (sub_...)
  guru_ids text[] not null default '{}',    -- os três ids que a Guru usa (id, internal_id, subscription_code)
  email text not null default '',           -- e-mail do assinante na Guru, em minúsculas
  user_id uuid references auth.users (id) on delete set null,  -- conta do site, pelo src do link de compra
  plano text not null check (plano in ('investidor', 'pro')),
  status text not null,                     -- active, trial, pastdue, canceled, expired, inactive, started
  ate timestamptz,                          -- até quando vale o acesso (vazio: enquanto active ou trial)
  estornada boolean not null default false, -- reembolso ou estorno: sem acesso, para sempre
  cancela_no_fim boolean not null default false,
  produto jsonb,                            -- id, oferta e nome do produto na Guru
  proximo_produto jsonb,
  status_em timestamptz,                    -- data do status na Guru (aviso mais velho não passa por cima)
  ultimo_aviso text,                        -- X-Request-ID do último aviso aplicado
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists assinaturas_email on public.assinaturas (email);
create index if not exists assinaturas_user on public.assinaturas (user_id);
create index if not exists assinaturas_ids on public.assinaturas using gin (guru_ids);
alter table public.assinaturas enable row level security;
-- Sem "create policy": de propósito (ver o cabeçalho).

-- Painel de usuários do site (#/admin, api/_admin-site.js), desde 26/11/2026. Cortesia é uma linha desta tabela
-- com origem 'manual' e status 'cortesia'; bloqueada corta o acesso de uma assinatura da Guru sem mexer nela.
alter table public.assinaturas add column if not exists origem text not null default 'guru';
alter table public.assinaturas add column if not exists bloqueada boolean not null default false;
alter table public.assinaturas add column if not exists nota text;
alter table public.assinaturas add column if not exists por text;
-- Quem abre o painel. RLS ligado e sem política, como a de assinaturas: só a rota, com a chave de serviço.
create table if not exists public.site_admins (
  email text primary key,
  por text,
  criado_em timestamptz not null default now()
);
alter table public.site_admins enable row level security;

-- A chave de serviço precisa da permissão na tabela, e este projeto NÃO a dá sozinho a tabela nova (o padrão de
-- privilégios do projeto só concede REFERENCES, TRIGGER e TRUNCATE). Sem isto o PostgREST responde 403 a toda
-- consulta da rota: o painel dizia "não deu para conferir o acesso" e o webhook da Guru não gravaria nada.
-- Aplicado em 26/11/2026.
grant select, insert, update, delete on table public.site_admins to service_role;
grant select, insert, update, delete on table public.assinaturas to service_role;
