-- 0033_org_currency_and_avatars.sql
--
-- Lucent Property — UX phase 6, builder B (identity). Two unrelated-looking
-- pieces that are both about an office OWNING its workspace, and both need the
-- database before the UI can be honest about them:
--
--   1. public.set_org_currency() — the office may set its own ledger currency,
--      but ONLY while the ledger is still empty. After that it is frozen, and
--      the refusal says why.
--   2. the `user-avatars` storage bucket — every colleague may set their own
--      profile picture, self-write only, one object per person per office.
--
-- Idempotent throughout: create-or-replace on both functions, drop-policy-if-
-- exists before create, bucket upsert, revoke-before-grant on the new function.
-- Ends with select public.assert_security_invariants(), like every file from
-- 0006 on.
--
-- MUST BE APPLIED TO LIVE. The storage half is wrapped in the same do-block
-- guard 0019 uses, so the PGlite harness (which has no storage schema) skips it
-- and the currency half is exercised by packages/db/src/test/org-currency.test.ts.
--
--
-- ═══════════════════════════════════════════════════════════════════════════
-- PART 1 — THE LEDGER CURRENCY
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── why this was locked, and why it is not simply unlocked ──────────────────
--
-- Money in this system is an INTEGER of minor units — baisa for OMR — held
-- against organizations.currency and organizations.currency_exponent. The
-- integer carries no currency of its own. So `500000` is 500.000 OMR only
-- because the org row says OMR at exponent 3; relabel that row to AED at
-- exponent 2 and the very same integer silently becomes 5,000.00 AED. Nothing
-- in the ledger changed and every figure on every screen, every receipt already
-- printed and every owner statement already sent is now wrong. That is why
-- 0006 kept `currency` off the client column grant AND had
-- guard_organization_platform_columns() refuse it a second time.
--
-- What was wrong was not the lock, it was that the lock had no door. An office
-- that has just been created and has recorded NOTHING has no historical figure
-- to misstate: for them the currency is a setup choice, not a rewrite of the
-- past. So the rule this migration implements is exactly that, and no wider:
--
--     changeable while the office's ledger is empty; frozen the moment it is not.
--
-- ── how the trigger is opened, and why a client cannot open it ─────────────
--
-- The guard trigger is recreated below with ONE added exemption: it stands down
-- for `currency` / `currency_exponent` when the transaction-local setting
-- app.currency_change is 'on'. Only set_org_currency() ever sets it, with
-- set_config(..., true) so it dies with the transaction. A PostgREST client
-- cannot set it itself: set_config lives in pg_catalog and is not exposed on
-- the REST surface, and a client has no other way to run arbitrary SQL. slug,
-- custom_domain and every billing column stay refused unconditionally — the
-- exemption is one narrow pair of columns, not a general escape hatch.
--
-- ── why an RPC and not a column grant ──────────────────────────────────────
--
-- A column grant plus a policy could express "owner may write currency" but
-- NOT "…while the ledger is empty": RLS sees the organizations row alone and
-- cannot count payments. The emptiness test has to run server-side in one
-- statement with the write, or two clients could each pass the test and one of
-- them lands after the first payment. A SECURITY DEFINER function does both in
-- one transaction, re-reads authority from the session (never from an argument)
-- and is the only thing that can flip the trigger's exemption.

-- ── the guard, restated with the one exemption ─────────────────────────────
--
-- Restated in full rather than patched: this is the same function 0006 ships,
-- with the currency pair moved out of the unconditional refusal list and into a
-- conditional one. Re-running 0006 after this file would revert the exemption
-- and only cost the currency feature, never security.
create or replace function public.guard_organization_platform_columns() returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  -- Lucent's own admin surface writes billing under service_role, and the
  -- migration owner writes it during a data fix. Neither is a PostgREST client
  -- role. Both signals are read and either one is enough to stay guarded: this
  -- trigger is not security definer, so current_user is the real invoking role,
  -- and auth.role() still reports the client if a definer function ever calls
  -- in. Bailing out needs both to say "not a client".
  if current_user not in ('anon', 'authenticated')
     and coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return new;
  end if;

  if app.is_platform_admin() then
    return new;
  end if;

  -- The hostname and the whole subscription/billing block are Lucent's, always.
  -- A client that could write slug or custom_domain could point a browser's
  -- hostname resolution at itself; the rest is Lucent's revenue.
  if (new.slug, new.custom_domain,
      new.subscription_status, new.billing_cycle, new.billed_units,
      new.unit_rate_baisa, new.trial_ends_at, new.current_period_start,
      new.current_period_end, new.grace_period_ends_at)
     is distinct from
     (old.slug, old.custom_domain,
      old.subscription_status, old.billing_cycle, old.billed_units,
      old.unit_rate_baisa, old.trial_ends_at, old.current_period_start,
      old.current_period_end, old.grace_period_ends_at) then
    raise exception 'subscription and hostname are set by Lucent, not by the organisation'
      using errcode = 'insufficient_privilege';
  end if;

  -- The currency pair moves only through public.set_org_currency(), which sets
  -- this transaction-local flag after proving the caller is the org owner, the
  -- workspace is writable, and the ledger is empty. A direct client UPDATE —
  -- which would also have to get past the column grant, where currency is still
  -- absent — never has the flag set and is refused here.
  if (new.currency, new.currency_exponent)
     is distinct from (old.currency, old.currency_exponent)
     and coalesce(current_setting('app.currency_change', true), '') <> 'on' then
    raise exception 'the ledger currency is changed through set_org_currency(), not by a direct update'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end
$fn$;

revoke all on function public.guard_organization_platform_columns() from public, anon, authenticated;

drop trigger if exists organizations_guard_platform_columns on public.organizations;
create trigger organizations_guard_platform_columns
  before update on public.organizations
  for each row execute function public.guard_organization_platform_columns();

-- ── does this office have money on its books? ───────────────────────────────
--
-- Read as: has anything been recorded whose meaning depends on the currency
-- label? Three groups.
--
--   the ledger proper       payments, payment_allocations, payment_submissions,
--                           rent_charges, cheques, expenses, utility_bills
--                           — any row at all counts, INCLUDING soft-deleted
--                           ones. A deleted payment still means money was once
--                           recorded, and its audit row still carries the
--                           figure. deleted_at is deliberately not filtered.
--
--   priced agreements       contracts (rent/deposit) and units (market rent)
--                           — only when the amount is actually non-zero. A unit
--                           captured during setup with no rent yet is not a
--                           money record, and refusing to unlock for it would
--                           make the feature unreachable for the exact office
--                           this is for: one still setting itself up.
--
--   NOT counted             subscription_invoices / _lines. Those are LUCENT
--                           billing the office, denominated in Lucent's own
--                           pricing (the columns are literally *_baisa and the
--                           table carries no currency column). They are not the
--                           office's ledger and re-labelling the office's
--                           currency does not touch them.
--
-- exists() short-circuits, so this is a handful of index probes, not counts.
--
-- IT TAKES NO ARGUMENT, deliberately, and that is the interesting part of its
-- signature. The obvious shape — org_has_money_records(p_org_id uuid) — is a
-- SECURITY DEFINER function that answers a question about whatever id it is
-- handed, which is precisely the shape the catalogue invariant suite refuses:
-- "resolves who is asking, rather than answering about whatever it is handed".
-- A boolean is a small leak and it is still a leak; a competitor could learn
-- from a public workspace whether a named office has started trading. The org
-- comes from the session through app.current_org_id() and from nowhere else,
-- so there is no id to pass and nothing to enumerate.
--
-- Definer so the answer cannot be softened later by a policy change on any one
-- of the nine tables; under the caller's own RLS the answer would be the same
-- today, because an office member may already read all nine.
create or replace function public.org_has_money_records()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  with me as (select app.current_org_id() as org_id)
  select
    (select org_id from me) is not null
    and (
      exists (select 1 from public.payments p, me where p.org_id = me.org_id)
      or exists (select 1 from public.payment_allocations p, me where p.org_id = me.org_id)
      or exists (select 1 from public.payment_submissions p, me where p.org_id = me.org_id)
      or exists (select 1 from public.rent_charges r, me where r.org_id = me.org_id)
      or exists (select 1 from public.cheques c, me where c.org_id = me.org_id)
      or exists (select 1 from public.expenses e, me where e.org_id = me.org_id)
      or exists (select 1 from public.utility_bills u, me where u.org_id = me.org_id)
      or exists (
        select 1 from public.contracts c, me
         where c.org_id = me.org_id
           and (coalesce(c.rent_baisa, 0) <> 0 or coalesce(c.deposit_baisa, 0) <> 0)
      )
      or exists (
        select 1 from public.units u, me
         where u.org_id = me.org_id
           and coalesce(u.market_rent_baisa, 0) <> 0
      )
    );
$fn$;

revoke all on function public.org_has_money_records() from public, anon;
-- Callable by a signed-in member so the settings page can render the right
-- state in one round trip. It discloses one boolean about the CALLER'S OWN
-- office and there is no way to ask it about another.
grant execute on function public.org_has_money_records() to authenticated;

-- ── the one door ───────────────────────────────────────────────────────────
--
-- Authority comes from the session, never from an argument: the org is
-- app.current_org_id(), the role test is app.has_org_role('owner') — the same
-- test organizations_owner_update makes — and app.org_is_writable() keeps a
-- suspended workspace read-only. The exponent is DERIVED from the currency by
-- ISO 4217 rather than accepted from the caller: an office cannot be handed a
-- form that lets it say "AED at exponent 3", which would misprice everything it
-- records from then on.
create or replace function public.set_org_currency(p_currency public.currency_code)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org      uuid := app.current_org_id();
  v_exponent smallint;
begin
  if v_org is null then
    raise exception 'no organisation in session' using errcode = 'insufficient_privilege';
  end if;

  if not app.has_org_role('owner') then
    raise exception 'the ledger currency is the organisation owner''s to set'
      using errcode = 'insufficient_privilege';
  end if;

  if not app.org_is_writable() then
    raise exception 'this workspace is read-only' using errcode = 'insufficient_privilege';
  end if;

  -- The authority on the lock. The settings page runs the same probe to decide
  -- what to render, but that answer can be stale by the time this call lands —
  -- a colleague may have recorded the office's first payment in between — so it
  -- is re-asked here, inside the writing transaction.
  if public.org_has_money_records() then
    raise exception
      'this office already has money recorded in its current currency; changing it now would misstate every historical figure'
      using errcode = 'check_violation';
  end if;

  -- ISO 4217 minor units for the six GCC currencies the enum admits.
  v_exponent := case p_currency
    when 'OMR' then 3
    when 'KWD' then 3
    when 'BHD' then 3
    else 2
  end;

  -- Transaction-local, dropped at commit or rollback either way. This is the
  -- only place in the database that sets it.
  perform set_config('app.currency_change', 'on', true);

  update public.organizations
     set currency          = p_currency,
         currency_exponent = v_exponent,
         updated_at        = now()
   where id = v_org;

  perform set_config('app.currency_change', 'off', true);
end
$fn$;

revoke all on function public.set_org_currency(public.currency_code) from public, anon;
grant execute on function public.set_org_currency(public.currency_code) to authenticated;


-- ═══════════════════════════════════════════════════════════════════════════
-- PART 2 — PROFILE PICTURES
-- ═══════════════════════════════════════════════════════════════════════════
--
-- public.users has carried `avatar_url` since 0003 and 0006 already granted it
-- on the self-update column list, so the COLUMN needs nothing here. What was
-- missing is somewhere to put the file: org-logos is the wrong bucket, its
-- policies require app.has_org_role('owner') and its key convention is one
-- object per office.
--
-- ── the bucket ─────────────────────────────────────────────────────────────
--
--   id / name            user-avatars
--   public               true   -- an avatar renders in the sidebar, on the team
--                                  roster and on notification rows, all of which
--                                  are read far more often than they are written;
--                                  a signed URL per row per render is a cost with
--                                  no payer. A profile picture is the person's
--                                  own chosen public face and carries no customer
--                                  data. (Contrast 0013's cheque images, which are
--                                  private because a cheque IS customer data.)
--   file_size_limit      1048576   -- 1 MiB; an avatar is small and the cap is a
--                                     security ceiling (§15), not the expected size
--   allowed_mime_types   {image/png, image/jpeg, image/webp}
--                                  -- raster only. SVG is executable markup and an
--                                     avatar renders on the sidebar of every page,
--                                     so it is never accepted.
--
-- ── the object-key convention the policies enforce ─────────────────────────
--
--   ${org_id}/${user_id}          one object per person per office
--
-- The FIRST segment stays the org_id, exactly as 0013, 0019 and 0022 do, so the
-- org test reads identically everywhere. The SECOND is auth.uid(), which is what
-- makes this bucket self-write: no role test at all, because setting your own
-- picture is nobody's privilege to grant. A manager cannot overwrite a
-- colleague's face, and an owner cannot either.

do $do$
begin
  if not exists (
    select 1 from information_schema.schemata where schema_name = 'storage'
  ) then
    raise notice
      '0033: storage schema absent (PGlite test harness); skipping bucket and policies.';
    return;
  end if;

  execute $sql$
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('user-avatars', 'user-avatars', true, 1048576,
            array['image/png', 'image/jpeg', 'image/webp'])
    on conflict (id) do update
      set public             = excluded.public,
          file_size_limit    = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types
  $sql$;

  -- SELECT — world-readable, as the bucket note above explains.
  execute 'drop policy if exists user_avatars_public_select on storage.objects';
  execute $sql$
    create policy user_avatars_public_select on storage.objects
      for select to anon, authenticated
      using (bucket_id = 'user-avatars')
  $sql$;

  -- INSERT — your own object, under your own office's prefix, and only while
  -- the workspace is writable. No role test: every colleague may set their own
  -- picture, and none may set anyone else's.
  execute 'drop policy if exists user_avatars_self_insert on storage.objects';
  execute $sql$
    create policy user_avatars_self_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'user-avatars'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and (storage.foldername(name))[2] = auth.uid()::text
        and app.org_is_writable()
      )
  $sql$;

  -- UPDATE — the upsert path when a picture is replaced in place. Both the row
  -- being replaced and the incoming one must be the caller's own.
  execute 'drop policy if exists user_avatars_self_update on storage.objects';
  execute $sql$
    create policy user_avatars_self_update on storage.objects
      for update to authenticated
      using (
        bucket_id = 'user-avatars'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and (storage.foldername(name))[2] = auth.uid()::text
        and app.org_is_writable()
      )
      with check (
        bucket_id = 'user-avatars'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and (storage.foldername(name))[2] = auth.uid()::text
        and app.org_is_writable()
      )
  $sql$;

  -- DELETE — removing your own picture.
  execute 'drop policy if exists user_avatars_self_delete on storage.objects';
  execute $sql$
    create policy user_avatars_self_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'user-avatars'
        and (storage.foldername(name))[1] = app.current_org_id()::text
        and (storage.foldername(name))[2] = auth.uid()::text
        and app.org_is_writable()
      )
  $sql$;
end
$do$;

-- Forced RLS everywhere, no table-wide client write grants, every definer
-- pinned to a fixed search_path: both new functions are `set search_path =
-- public, pg_temp` and neither adds a table, so the standing invariants hold.
select public.assert_security_invariants();
