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
