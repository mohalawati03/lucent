-- Two systems in the portfolio were replaced:
--   hotel   (Hotel Management)         -> furniture (Furniture & Upholstery)
--   therapy (Therapy & Rehabilitation) -> training  (Training Institutes)
--
-- Renaming the enum labels in place is safe ONLY while `leads` holds no rows
-- for the old systems: any existing 'hotel' row would silently start reading
-- as 'furniture' (an unrelated business). If leads already exist, do not run
-- this — add the new values instead and reclassify the old rows by hand.
-- Run after 0001_leads.sql; a fresh database needs both files, in order.

do $$
begin
  if exists (
    select 1 from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'system_interest' and e.enumlabel = 'hotel'
  ) then
    alter type public.system_interest rename value 'hotel' to 'furniture';
  end if;

  if exists (
    select 1 from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    where t.typname = 'system_interest' and e.enumlabel = 'therapy'
  ) then
    alter type public.system_interest rename value 'therapy' to 'training';
  end if;
end $$;
