-- A sala do dia do Trading Floor (03/12/2026). Rodar uma vez no SQL Editor do Supabase do Prisma (projeto sextante).
-- Mesmo desenho das últimas notícias: a tabela não tem acesso público; o site grava e lê só pelas duas funções,
-- com a chave pública e o SALA_DB_TOKEN, do qual o banco guarda só o sha256.
-- Antes de rodar, troque COLE_AQUI_O_SHA256 pelo sha256 do token:  printf %s "$SALA_DB_TOKEN" | shasum -a 256

create extension if not exists pgcrypto;
create schema if not exists sala_privado;
revoke all on schema sala_privado from public, anon, authenticated;

create table if not exists sala_privado.config (id int primary key default 1 check (id = 1), token_sha256 text not null);
insert into sala_privado.config (id, token_sha256) values (1, 'COLE_AQUI_O_SHA256')
  on conflict (id) do update set token_sha256 = excluded.token_sha256;

create table if not exists public.sala_ao_vivo (
  webinar     text not null,
  inicio      timestamptz not null,
  inscricao   text not null check (inscricao ~ '^https://([a-z0-9-]+\.)?zoom\.us/webinar/register/WN_[A-Za-z0-9_-]+$'),
  recebido_em timestamptz not null default now(),
  primary key (webinar, inicio) -- o webinar tem o mesmo número todo dia
);
alter table public.sala_ao_vivo enable row level security;
revoke all on public.sala_ao_vivo from anon, authenticated;
create index if not exists sala_ao_vivo_inicio on public.sala_ao_vivo (inicio);

create or replace function public.sala_gravar(p_token text, p_webinar text, p_inicio timestamptz, p_inscricao text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  if encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') is distinct from (select token_sha256 from sala_privado.config where id = 1) then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  insert into public.sala_ao_vivo (webinar, inicio, inscricao) values (p_webinar, p_inicio, p_inscricao)
    on conflict (webinar, inicio) do update set inscricao = excluded.inscricao, recebido_em = now();
  return true;
end $$;

create or replace function public.sala_proxima(p_token text, p_desde timestamptz)
returns table (webinar text, inicio timestamptz, inscricao text) language plpgsql security definer set search_path = public, extensions as $$
begin
  if encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') is distinct from (select token_sha256 from sala_privado.config where id = 1) then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  return query select s.webinar, s.inicio, s.inscricao from public.sala_ao_vivo s where s.inicio >= p_desde order by s.inicio limit 1;
end $$;

revoke all on function public.sala_gravar(text, text, timestamptz, text) from public;
revoke all on function public.sala_proxima(text, timestamptz) from public;
grant execute on function public.sala_gravar(text, text, timestamptz, text) to anon;
grant execute on function public.sala_proxima(text, timestamptz) to anon;
