-- Lead capture for the Lucent marketing site.
-- Run in the Supabase SQL Editor (or `supabase db push` once the CLI is set up).
-- A fresh database needs 0002_rename_systems.sql too — the enum below still
-- carries the pre-rename 'hotel'/'therapy' labels that 0002 renames.

create type public.system_interest as enum
  ('school','daycare','gym','hotel','dental','therapy','retail','property','other');

create table public.leads (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  name            text not null check (char_length(name) between 1 and 200),
  organization    text          check (char_length(organization) <= 200),
  email           text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 320),
  phone           text          check (char_length(phone) <= 40),
  system_interest public.system_interest not null default 'school',
  message         text          check (char_length(message) <= 2000),
  locale          text not null check (locale in ('en','ar')),
  source_page     text not null check (char_length(source_page) <= 200)
);

alter table public.leads enable row level security;

-- anon may ONLY insert; no select/update/delete policies exist, so RLS denies them.
create policy "anon_insert_leads" on public.leads
  for insert to anon with check (true);

-- belt-and-braces: strip PostgREST's default table grants beyond insert.
revoke all on public.leads from anon, authenticated;
grant insert on public.leads to anon;
