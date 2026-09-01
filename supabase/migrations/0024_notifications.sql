-- 0024_notifications.sql
--
-- Step 12, §8.13: the notification engine. The public.notifications table itself
-- already exists (0003) with its RLS and grants (0006) — a member reads only
-- their own rows (notifications_self_select), the client may only address itself,
-- and everything the product GENERATES arrives from server-side code under
-- service_role, which bypasses RLS. So this migration does NOT re-create the
-- table. It adds the three things the engine needs on top of the existing shape:
--
--   1. dedupe_key + a partial unique index, so the daily sweep is idempotent: a
--      cheque falling due, a contract expiring at 30 days, a payment received —
--      each produces exactly one row per recipient, forever, no matter how many
--      times the cron runs. "on conflict do nothing" against this index is what
--      makes re-running the job free of duplicates AND free of re-sends.
--
--   2. emailed_at, so the daily digest is idempotent the same way: a
--      notification is emailed at most once. A digest already sent is never
--      re-sent because its rows now carry emailed_at, and the next run selects
--      only the rows still null.
--
--   3. public.notifications generation as ONE service_role-only SECURITY DEFINER
--      sweep, covering all seven §8.13 triggers. The sweep is the single code
--      path (rather than inline inserts at each action point) so the whole engine
--      lives behind one function the cron route calls — and dedupe_key makes that
--      choice safe regardless of how often it runs or whether a run was missed.
--
-- Per-USER email preferences (§8.13: "Per-user preferences for what is emailed")
-- live in a new jsonb column on public.users, reusing users_self_select /
-- users_self_update — no new table, no new RLS, no new catalogue registration.
--
-- Must go to live: the notification centre, the settings preferences page and the
-- cron digest all depend on this migration.

-- ── 1. dedupe + digest bookkeeping on the existing table ─────────────────────

alter table public.notifications
  add column if not exists dedupe_key text;

alter table public.notifications
  add column if not exists emailed_at timestamptz;

-- One row per (org, user, dedupe_key). Partial so the self-written reminders the
-- client may still insert (dedupe_key null) are never forced unique against each
-- other — only the machine-generated rows, which always carry a key, are deduped.
create unique index if not exists notifications_dedupe_idx
  on public.notifications (org_id, user_id, dedupe_key)
  where dedupe_key is not null;

-- The digest picks up only rows still awaiting an email; this index keeps that
-- per-user scan cheap.
create index if not exists notifications_undigested_idx
  on public.notifications (org_id, user_id, created_at)
  where emailed_at is null;

-- ── 2. per-user email preferences ────────────────────────────────────────────
--
-- Keyed by the notification `type` value: { "cheque_due": true, "payment_received": false, … }.
-- Default '{}' means "not configured", which the app reads as "email on" — every
-- trigger is opt-out, so a brand-new user is emailed everything until they turn a
-- type off. Stored on the users row the person already owns and already edits.
alter table public.users
  add column if not exists notification_email_prefs jsonb not null default '{}'::jsonb;

-- users already has select + a column-scoped update grant and the users_self_update
-- policy (0006). Widen the column list by exactly one so a person may edit their
-- own preference and nothing new besides. Every other withheld column stays
-- withheld.
grant update (
  name, phone, email, language, avatar_url, last_seen_at, is_active,
  notification_email_prefs, updated_at
) on public.users to authenticated;

-- ── 3. the generation sweep ──────────────────────────────────────────────────
--
-- SECURITY DEFINER, service_role-only, idempotent by dedupe_key. Recipients are
-- the office's own active property team (owner, manager, staff) — the people the
-- product speaks to. A notification is awareness; clicking through to the entity
-- is still gated by that reader's own RLS, so addressing the whole team leaks
-- nothing a member could not otherwise reach.
--
-- Modelled on run_contract_transitions() (0010): one function of bounded,
-- date-driven statements, safe to run twice in a day because every row it would
-- write is caught by the dedupe index the second time.
create or replace function public.generate_notifications()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_cheque_due_7   bigint := 0;
  v_cheque_due_1   bigint := 0;
  v_cheque_bounced bigint := 0;
  v_contract_exp   bigint := 0;
  v_unit_vacant    bigint := 0;
  v_maintenance    bigint := 0;
  v_payment        bigint := 0;
begin
  -- Trigger 1: cheque due in 7 days.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'cheque_due',
         'Cheque due in 7 days', 'شيك مستحق خلال 7 أيام',
         'Cheque ' || c.cheque_number || ' is due on ' || c.due_date,
         'الشيك ' || c.cheque_number || ' مستحق بتاريخ ' || c.due_date,
         'cheque', c.id,
         'cheque_due:' || c.id || ':7d'
    from public.cheques c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
   where c.deleted_at is null
     and c.status in ('pending', 'deposited')
     and c.due_date = current_date + 7
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_cheque_due_7 = row_count;

  -- Trigger 2: cheque due tomorrow.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'cheque_due',
         'Cheque due tomorrow', 'شيك مستحق غدا',
         'Cheque ' || c.cheque_number || ' is due on ' || c.due_date,
         'الشيك ' || c.cheque_number || ' مستحق بتاريخ ' || c.due_date,
         'cheque', c.id,
         'cheque_due:' || c.id || ':1d'
    from public.cheques c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
   where c.deleted_at is null
     and c.status in ('pending', 'deposited')
     and c.due_date = current_date + 1
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_cheque_due_1 = row_count;

  -- Trigger 3: cheque bounced. Recent window bounds the scan; dedupe_key makes
  -- correctness independent of the window (a bounce is announced exactly once).
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'cheque_bounced',
         'Cheque bounced', 'شيك مرتجع',
         'Cheque ' || c.cheque_number || ' has bounced',
         'الشيك ' || c.cheque_number || ' ارتد',
         'cheque', c.id,
         'cheque_bounced:' || c.id
    from public.cheques c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
   where c.deleted_at is null
     and c.status = 'bounced'
     and c.bounced_at is not null
     and c.bounced_at >= now() - interval '7 days'
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_cheque_bounced = row_count;

  -- Trigger 4: contract expiring at 60 / 30 / 7 days. One insert; the stage the
  -- row is at drives both the message and the dedupe suffix, so each stage is a
  -- distinct once-only notification.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'contract_expiring',
         'Contract expiring in ' || c.stage || ' days',
         'عقد ينتهي خلال ' || c.stage || ' أيام',
         'Contract ' || c.contract_number || ' expires on ' || c.end_date,
         'العقد ' || c.contract_number || ' ينتهي بتاريخ ' || c.end_date,
         'contract', c.id,
         'contract_expiring:' || c.id || ':' || c.stage || 'd'
    from (
      select ct.id, ct.org_id, ct.contract_number, ct.end_date,
             case ct.end_date - current_date
               when 60 then 60 when 30 then 30 when 7 then 7 end as stage
        from public.contracts ct
       where ct.deleted_at is null
         and ct.status in ('active', 'expiring')
         and ct.end_date in (current_date + 60, current_date + 30, current_date + 7)
    ) c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_contract_exp = row_count;

  -- Trigger 5: unit vacant beyond 30 days. vacant_since is in the dedupe key so a
  -- unit that is re-let and falls vacant again earns a fresh notification.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select u.org_id, r.id, 'unit_vacant',
         'Unit vacant over 30 days', 'وحدة شاغرة لأكثر من 30 يوما',
         'Unit ' || u.unit_number || ' has been vacant since ' || u.vacant_since,
         'الوحدة ' || u.unit_number || ' شاغرة منذ ' || u.vacant_since,
         'unit', u.id,
         'unit_vacant:' || u.id || ':' || u.vacant_since
    from public.units u
    join public.user_product_roles upr
      on upr.org_id = u.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = u.org_id and r.is_active
   where u.deleted_at is null
     and u.status = 'vacant'
     and u.vacant_since is not null
     and u.vacant_since <= current_date - 30
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_unit_vacant = row_count;

  -- Trigger 6: maintenance request raised. Recent window bounds the scan.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select m.org_id, r.id, 'maintenance_raised',
         'New maintenance request', 'طلب صيانة جديد',
         m.title, m.title,
         'maintenance', m.id,
         'maintenance_raised:' || m.id
    from public.maintenance_requests m
    join public.user_product_roles upr
      on upr.org_id = m.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = m.org_id and r.is_active
   where m.deleted_at is null
     and m.created_at >= now() - interval '7 days'
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_maintenance = row_count;

  -- Trigger 7: payment received. Recent window bounds the scan.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select p.org_id, r.id, 'payment_received',
         'Payment received', 'تم استلام دفعة',
         'Receipt ' || p.receipt_number,
         'إيصال ' || p.receipt_number,
         'payment', p.id,
         'payment_received:' || p.id
    from public.payments p
    join public.user_product_roles upr
      on upr.org_id = p.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = p.org_id and r.is_active
   where p.deleted_at is null
     and p.created_at >= now() - interval '7 days'
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_payment = row_count;

  return jsonb_build_object(
    'cheque_due_7', v_cheque_due_7,
    'cheque_due_1', v_cheque_due_1,
    'cheque_bounced', v_cheque_bounced,
    'contract_expiring', v_contract_exp,
    'unit_vacant', v_unit_vacant,
    'maintenance_raised', v_maintenance,
    'payment_received', v_payment,
    'ran_at', now()
  );
end
$fn$;

-- §14 rule 9 / the security invariants: a SECURITY DEFINER function must never be
-- executable by PUBLIC. Only the service role (the cron caller) sweeps the whole
-- estate; no client triggers an org-wide generation.
revoke all on function public.generate_notifications() from public, anon, authenticated;
grant execute on function public.generate_notifications() to service_role;

-- Schedule it in-database when pg_cron is present, exactly as 0010 does; where the
-- extension is absent (live), the Vercel-cron route drives the same function.
do $do$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    begin
      perform cron.schedule(
        'lucent-generate-notifications',
        '0 6 * * *',
        'select public.generate_notifications();'
      );
    exception when others then
      raise notice 'pg_cron present but scheduling failed: %', sqlerrm;
    end;
  else
    raise notice 'pg_cron not installed; drive generate_notifications() from the app cron route';
  end if;
end
$do$;

-- Every migration from 0006 on ends here: forced RLS intact, no definer function
-- executable by PUBLIC, no grant widened past its column list.
select public.assert_security_invariants();
