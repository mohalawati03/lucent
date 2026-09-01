-- Lucent Property — full-text and trigram search support for the Cmd/Ctrl+K
-- palette (§8.11). Office staff answer the phone and must find a tenant by
-- name, phone or unit number in under two seconds.
--
-- Why the 'simple' text search configuration: Postgres ships no Arabic
-- stemmer and no Arabic stop-word list, so 'arabic' is not a valid regconfig
-- and 'english' would stem Latin names wrongly ("Ali" is not "ali" plus a
-- suffix rule anyone wants applied). 'simple' lower-cases and splits on word
-- boundaries and nothing else, which is exactly right for proper nouns in
-- either script — it is the same treatment for Arabic and English, and it is
-- prefix-searchable via to_tsquery(..., 'foo:*').
--
-- Names are not the whole story though: nobody types a full name to find a
-- tenant, they type four digits of a phone number or a unit number. Trigram
-- matching covers that, and covers Arabic spelling variants (ه/ة, ي/ى) that
-- token matching misses.

-- pg_trgm is contrib, present on Supabase and on any normal Postgres 17, but
-- the PGlite harness in packages/db boots without contrib modules. Rather than
-- fail the whole migration there, install it if we can and make the trigram
-- indexes conditional. Full-text search below has no such dependency and is
-- always created.
do $$
begin
  create extension if not exists pg_trgm;
exception
  when others then
    raise notice 'pg_trgm unavailable (%), trigram indexes will be skipped', sqlerrm;
end
$$;

-- ── full-text vectors ───────────────────────────────────────────────────────
-- Stored generated columns rather than trigger-maintained ones: to_tsvector
-- with a literal configuration is immutable, so Postgres keeps these in step
-- with no code to forget.

alter table public.tenants
  add column if not exists search_tsv tsvector
  generated always as (
    to_tsvector('simple',
      coalesce(name_en, '') || ' ' ||
      coalesce(name_ar, '') || ' ' ||
      coalesce(phone, '') || ' ' ||
      coalesce(email, '') || ' ' ||
      coalesce(civil_id, '') || ' ' ||
      coalesce(passport_number, '')
    )
  ) stored;

alter table public.owners
  add column if not exists search_tsv tsvector
  generated always as (
    to_tsvector('simple',
      coalesce(name_en, '') || ' ' ||
      coalesce(name_ar, '') || ' ' ||
      coalesce(phone, '') || ' ' ||
      coalesce(email, '') || ' ' ||
      coalesce(civil_id, '') || ' ' ||
      coalesce(cr_number, '')
    )
  ) stored;

alter table public.buildings
  add column if not exists search_tsv tsvector
  generated always as (
    to_tsvector('simple',
      coalesce(name_en, '') || ' ' ||
      coalesce(name_ar, '') || ' ' ||
      coalesce(address_en, '') || ' ' ||
      coalesce(address_ar, '') || ' ' ||
      coalesce(area, '') || ' ' ||
      coalesce(municipality_number, '') || ' ' ||
      coalesce(plot_number, '')
    )
  ) stored;

alter table public.units
  add column if not exists search_tsv tsvector
  generated always as (
    to_tsvector('simple',
      coalesce(unit_number, '') || ' ' ||
      coalesce(electricity_account, '') || ' ' ||
      coalesce(water_account, '')
    )
  ) stored;

alter table public.contracts
  add column if not exists search_tsv tsvector
  generated always as (
    to_tsvector('simple',
      coalesce(contract_number, '') || ' ' ||
      coalesce(attestation_number, '')
    )
  ) stored;

alter table public.cheques
  add column if not exists search_tsv tsvector
  generated always as (
    to_tsvector('simple',
      coalesce(cheque_number, '') || ' ' ||
      coalesce(bank_name, '') || ' ' ||
      coalesce(account_name, '')
    )
  ) stored;

create index if not exists tenants_search_idx on public.tenants using gin (search_tsv);
create index if not exists owners_search_idx on public.owners using gin (search_tsv);
create index if not exists buildings_search_idx on public.buildings using gin (search_tsv);
create index if not exists units_search_idx on public.units using gin (search_tsv);
create index if not exists contracts_search_idx on public.contracts using gin (search_tsv);
create index if not exists cheques_search_idx on public.cheques using gin (search_tsv);

-- ── trigram indexes ─────────────────────────────────────────────────────────
-- Phone numbers, unit numbers and document numbers, which staff type
-- partially. Skipped entirely when pg_trgm is absent.

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_trgm') then
    execute 'create index if not exists tenants_phone_trgm_idx
               on public.tenants using gin (phone gin_trgm_ops)';
    execute 'create index if not exists tenants_name_ar_trgm_idx
               on public.tenants using gin (name_ar gin_trgm_ops)';
    execute 'create index if not exists tenants_name_en_trgm_idx
               on public.tenants using gin (name_en gin_trgm_ops)';
    execute 'create index if not exists owners_phone_trgm_idx
               on public.owners using gin (phone gin_trgm_ops)';
    execute 'create index if not exists owners_name_ar_trgm_idx
               on public.owners using gin (name_ar gin_trgm_ops)';
    execute 'create index if not exists owners_name_en_trgm_idx
               on public.owners using gin (name_en gin_trgm_ops)';
    execute 'create index if not exists units_number_trgm_idx
               on public.units using gin (unit_number gin_trgm_ops)';
    execute 'create index if not exists cheques_number_trgm_idx
               on public.cheques using gin (cheque_number gin_trgm_ops)';
    execute 'create index if not exists contracts_number_trgm_idx
               on public.contracts using gin (contract_number gin_trgm_ops)';
  else
    raise notice 'pg_trgm not installed, trigram indexes skipped';
  end if;
end
$$;
