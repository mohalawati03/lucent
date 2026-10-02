-- 0054 · Daily backups, kept for 30 days (Service Availability & Support)
--
-- The SLA published with the Oct 2026 website says: "Your records are backed
-- up every day, and each backup is kept for 30 days." Supabase's own plan
-- backups depend on the plan (Pro keeps 7 days), so Lucent keeps its own:
-- a nightly job (apps/app /api/cron/backup) exports every table in the public
-- schema, gzips it, writes it to the private `backups` bucket as
-- daily/YYYY-MM-DD.json.gz, and deletes the files older than 30 days.
--
-- What this migration adds:
--   • the private bucket — no client policy at all, so only the service role
--     (which bypasses storage RLS) can read or write it;
--   • public.backup_tables() and public.backup_table_json(text) — the export,
--     EXECUTE for the service role only. The table name is checked against
--     the catalogue (a base table in public) and quoted with %I, so the
--     function can read nothing but a public table, whole.
--
-- Not in the export: the auth schema (Supabase-managed, holds password
-- hashes; covered by Supabase's own backups) and the bytes of uploaded files
-- (they live in Storage, which is replicated, not in tables).
--
-- Idempotent: if-not-exists bucket, create or replace.

do $do$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    raise notice '0054: storage schema absent (PGlite test harness); skipping the bucket.';
    return;
  end if;

  execute $sql$
    insert into storage.buckets (id, name, public)
    values ('backups', 'backups', false)
    on conflict (id) do update set public = false
  $sql$;
end
$do$;

-- The tables a backup covers: every base table in public, by name.
create or replace function public.backup_tables() returns text[]
language sql stable security definer set search_path = public, pg_temp
as $fn$
  select coalesce(array_agg(c.relname order by c.relname), array[]::text[])
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p')
$fn$;

revoke all on function public.backup_tables() from public, anon, authenticated;
grant execute on function public.backup_tables() to service_role;

-- One table, whole, as a JSON array of its rows.
create or replace function public.backup_table_json(p_table text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $fn$
declare
  v_rows jsonb;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'backups are the service role''s job' using errcode = 'insufficient_privilege';
  end if;
  if not exists (
    select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname = p_table
  ) then
    raise exception 'not a public table: %', p_table using errcode = 'invalid_parameter_value';
  end if;

  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t', p_table)
    into v_rows;
  return v_rows;
end
$fn$;

revoke all on function public.backup_table_json(text) from public, anon, authenticated;
grant execute on function public.backup_table_json(text) to service_role;

select public.assert_security_invariants();
