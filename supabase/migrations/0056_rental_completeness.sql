-- 0056_rental_completeness.sql
--
-- THE RENTAL PAGE, MADE TRUE (founder, 2026-10-02: "everything I told you,
-- ready"). The website's /rental page promises seven things the platform did
-- not yet do. This file is the database half of all seven:
--
--   1. Contract expiry alerts at 90, 60 and 30 days (and 7, kept from 0024).
--      0024 alerted at 60/30/7, on the exact day only, so a contract entered
--      with 20 days left was never announced at all.
--   2. Recurring expenses: an expense can repeat monthly, quarterly, every six
--      months or yearly, until a date or for good. Each occurrence is a real
--      expenses row, so the owner statement, the share split and the reports
--      take it exactly as they take one entered by hand.
--   3. Commercial leases: the tenant's CR number and its expiry; on the
--      contract, the municipality licence and its expiry, the permitted
--      activity, the signage rights and the fit-out period. Alerts before the
--      CR or the licence expires.
--   4. Ancillary income: billboards, parking let on its own, telecom antennas,
--      ATM and vending space (the unit types 0055 added). They are let with
--      contracts and post-dated cheques exactly like rent — that is the point —
--      but they are not homes or shops: they stay out of the building's unit
--      count, the occupancy figures, the vacancy queue and the monthly bill.
--      The pricing page defines a unit as "an apartment, villa, shop, office,
--      plot of land, or a unit in a developer's project"; a billboard is none.
--      Each can carry its municipality permit and expiry, with an alert.
--   5. The vacancy alert leaves out archived units (0051 retired them from
--      every other vacancy figure but this one) and income sources.
--
-- What is NOT here: the fit-out period's effect on rent. A fit-out is rent
-- free, so the contract's rent schedule starts the day after it ends; that is
-- the schedule generator's job (apps/app/src/lib/contracts), which already
-- writes whatever charges it is given. The column here records the term.
--
-- Idempotent: add column if not exists, drop constraint/trigger if exists
-- before re-adding, create or replace; grants restated beside each change.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. What counts as an income source
-- ═══════════════════════════════════════════════════════════════════════════
--
-- One definition, used by every count below and by the app (lib/units). A
-- text comparison rather than enum literals, so the function reads the same
-- whichever labels the enum holds.
create or replace function app.is_income_source(p_type public.unit_type)
  returns boolean
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select coalesce(p_type::text in ('billboard', 'parking', 'antenna', 'atm', 'vending'), false)
$fn$;

revoke all on function app.is_income_source(public.unit_type) from public, anon;
grant execute on function app.is_income_source(public.unit_type) to authenticated, service_role;

-- "in 45 days", "tomorrow", "today", in the two languages the notification
-- rows carry. Arabic counts its nouns: أيام for three to ten, يومًا above.
create or replace function app.days_phrase(p_days integer, p_lang text)
  returns text
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case
    when p_lang = 'ar' then
      case
        when p_days < 0  then 'منذ ' || abs(p_days) || case when abs(p_days) between 3 and 10 then ' أيام' else ' يومًا' end
        when p_days = 0  then 'اليوم'
        when p_days = 1  then 'غدًا'
        when p_days = 2  then 'خلال يومين'
        when p_days <= 10 then 'خلال ' || p_days || ' أيام'
        else 'خلال ' || p_days || ' يومًا'
      end
    else
      case
        when p_days < 0  then abs(p_days) || case when abs(p_days) = 1 then ' day ago' else ' days ago' end
        when p_days = 0  then 'today'
        when p_days = 1  then 'tomorrow'
        else 'in ' || p_days || ' days'
      end
  end
$fn$;

revoke all on function app.days_phrase(integer, text) from public, anon;
grant execute on function app.days_phrase(integer, text) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. A tenant's commercial registration
-- ═══════════════════════════════════════════════════════════════════════════
--
-- A company tenant's CR is a public business record, not personal data (it is
-- printed on the company's own letterhead), so it sits on the ordinary staff
-- grant beside the tenant's name rather than behind tenants_sensitive.
alter table public.tenants
  add column if not exists cr_number text
    check (cr_number is null or char_length(cr_number) <= 40),
  add column if not exists cr_expiry_date date;

grant select (cr_number, cr_expiry_date) on public.tenants to authenticated;
grant insert (cr_number, cr_expiry_date) on public.tenants to authenticated;
grant update (cr_number, cr_expiry_date) on public.tenants to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. The commercial terms of a lease
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The municipality licence belongs to the lease (it licenses that activity at
-- that address), so it lives on the contract with the activity it permits, the
-- signage the tenant may put up, and the fit-out period. A fit-out runs from
-- the contract's start to fit_out_until, inclusive, and must end before the
-- lease does.
alter table public.contracts
  add column if not exists licence_number text
    check (licence_number is null or char_length(licence_number) <= 60),
  add column if not exists licence_expiry_date date,
  add column if not exists permitted_activity text
    check (permitted_activity is null or char_length(permitted_activity) <= 300),
  add column if not exists signage_rights text
    check (signage_rights is null or char_length(signage_rights) <= 500),
  add column if not exists fit_out_until date;

alter table public.contracts drop constraint if exists contracts_fit_out_within_term;
alter table public.contracts add constraint contracts_fit_out_within_term
  check (fit_out_until is null or (fit_out_until >= start_date and fit_out_until < end_date));

grant select (
  licence_number, licence_expiry_date, permitted_activity, signage_rights, fit_out_until
) on public.contracts to authenticated;
grant insert (
  licence_number, licence_expiry_date, permitted_activity, signage_rights, fit_out_until
) on public.contracts to authenticated;
grant update (
  licence_number, licence_expiry_date, permitted_activity, signage_rights, fit_out_until
) on public.contracts to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  4. A municipality permit, for the things that need one
-- ═══════════════════════════════════════════════════════════════════════════
--
-- A billboard, an antenna or an ATM on the façade needs a municipality permit
-- with an expiry. Any unit may carry one; the alert below reads it wherever it
-- is set. A permit is displayed on the thing it permits, so it is not the
-- office's private relationship the way a utility account is: it joins the
-- ordinary units grants.
alter table public.units
  add column if not exists permit_number text
    check (permit_number is null or char_length(permit_number) <= 60),
  add column if not exists permit_expiry_date date;

grant select (permit_number, permit_expiry_date) on public.units to authenticated;
grant insert (permit_number, permit_expiry_date) on public.units to authenticated;
grant update (permit_number, permit_expiry_date) on public.units to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. Recurring expenses
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The expense the office enters is the TEMPLATE and the first occurrence: its
-- recurrence says how often it repeats, recurs_until when it stops (null: until
-- the template is removed). generate_recurring_expenses() writes each later
-- occurrence as an ordinary expenses row on its date, pointing back at the
-- template through recurrence_parent_id. An occurrence never recurs itself.
--
-- The unique index is deliberately NOT limited to live rows: an occurrence the
-- office removed (the cleaner did not come that month) still holds its date, so
-- the generator never puts it back.
alter table public.expenses
  add column if not exists recurrence text not null default 'none'
    check (recurrence in ('none', 'monthly', 'quarterly', 'semi_annual', 'annual')),
  add column if not exists recurs_until date,
  add column if not exists recurrence_parent_id uuid
    references public.expenses(id) on delete set null;

alter table public.expenses drop constraint if exists expenses_recurs_until_after_start;
alter table public.expenses add constraint expenses_recurs_until_after_start
  check (recurs_until is null or recurs_until >= expense_date);

alter table public.expenses drop constraint if exists expenses_occurrence_does_not_recur;
alter table public.expenses add constraint expenses_occurrence_does_not_recur
  check (recurrence_parent_id is null or recurrence = 'none');

create unique index if not exists expenses_recurrence_occurrence_idx
  on public.expenses (recurrence_parent_id, expense_date)
  where recurrence_parent_id is not null;

create index if not exists expenses_recurring_templates_idx
  on public.expenses (org_id)
  where recurrence <> 'none' and deleted_at is null;

-- The office sets how often; the generator alone sets which template an
-- occurrence came from, so recurrence_parent_id is on no client write list.
grant select (recurrence, recurs_until, recurrence_parent_id) on public.expenses to authenticated;
grant insert (recurrence, recurs_until) on public.expenses to authenticated;
grant update (recurrence, recurs_until) on public.expenses to authenticated;

-- Write every occurrence that has come due, for every office or for one.
--
-- Occurrences are anchored to the template's own date — date + k steps, never
-- the previous occurrence + 1 step — so a template on the 31st lands on the
-- last day of each shorter month and returns to the 31st after (Postgres
-- clamps date + interval the same way the rent generator does). Only dates
-- after the last occurrence already written are considered, so moving a
-- template's date does not back-fill a second series beside the first.
--
-- Idempotent: the unique index catches anything already written. Service role
-- only (the daily cron, and the expense form's server action for its own
-- office straight after a save).
create or replace function public.generate_recurring_expenses(
  p_today  date default null,
  p_org_id uuid default null
) returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Asia/Muscat')::date);
  v_tpl   record;
  v_step  integer;
  v_until date;
  v_after date;
  v_date  date;
  v_k     integer;
  v_n     integer;
  v_count integer := 0;
begin
  for v_tpl in
    select e.*
      from public.expenses e
     where e.deleted_at is null
       and e.recurrence <> 'none'
       and e.recurrence_parent_id is null
       and e.expense_date < v_today
       and (p_org_id is null or e.org_id = p_org_id)
  loop
    v_step := case v_tpl.recurrence
                when 'monthly'     then 1
                when 'quarterly'   then 3
                when 'semi_annual' then 6
                else 12
              end;
    v_until := least(v_today, coalesce(v_tpl.recurs_until, v_today));

    select coalesce(max(x.expense_date), v_tpl.expense_date)
      into v_after
      from public.expenses x
     where x.recurrence_parent_id = v_tpl.id;

    v_k := 1;
    loop
      v_date := (v_tpl.expense_date + make_interval(months => v_k * v_step))::date;
      exit when v_date > v_until or v_k > 1200;
      if v_date > v_after then
        insert into public.expenses (
          org_id, building_id, unit_id, category, amount_baisa, tax_baisa,
          expense_date, vendor, billable_to_owner, recurrence, recurrence_parent_id
        ) values (
          v_tpl.org_id, v_tpl.building_id, v_tpl.unit_id, v_tpl.category,
          v_tpl.amount_baisa, v_tpl.tax_baisa, v_date, v_tpl.vendor,
          v_tpl.billable_to_owner, 'none', v_tpl.id
        )
        on conflict (recurrence_parent_id, expense_date)
          where recurrence_parent_id is not null
        do nothing;
        get diagnostics v_n = row_count;
        v_count := v_count + v_n;
      end if;
      v_k := v_k + 1;
    end loop;
  end loop;

  return v_count;
end
$fn$;

revoke all on function public.generate_recurring_expenses(date, uuid) from public, anon, authenticated;
grant execute on function public.generate_recurring_expenses(date, uuid) to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  6. The notification sweep, restated
-- ═══════════════════════════════════════════════════════════════════════════
--
-- 0024's seven triggers, with three changes and three additions:
--
--   • contract_expiring: alerts at 90, 60, 30 and 7 days. A contract is at the
--     smallest stage its days-left fits under, so one entered late, or a day
--     the cron missed, still gets its alert — once per stage, by dedupe_key
--     (same key shape as 0024, so stages already announced are not repeated).
--     The title states the real days left.
--   • unit_vacant: archived units and income sources are left out.
--   • NEW cr_expiring: a current tenant's commercial registration, at 60 and
--     30 days, and once more if it has lapsed (within the last 30 days).
--   • NEW licence_expiring: the municipality licence on a live lease, same
--     stages.
--   • NEW permit_expiring: a unit's municipality permit, same stages.
--
-- The expiry date is part of each new key, so a renewed CR, licence or permit
-- with its new date is announced afresh.
create or replace function public.generate_notifications()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_cheque_due_7     bigint := 0;
  v_cheque_due_1     bigint := 0;
  v_cheque_bounced   bigint := 0;
  v_contract_exp     bigint := 0;
  v_unit_vacant      bigint := 0;
  v_maintenance      bigint := 0;
  v_payment          bigint := 0;
  v_cr_expiring      bigint := 0;
  v_licence_expiring bigint := 0;
  v_permit_expiring  bigint := 0;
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

  -- Trigger 3: cheque bounced.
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

  -- Trigger 4: contract expiring, at 90 / 60 / 30 / 7 days.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'contract_expiring',
         'Contract expiring ' || app.days_phrase(c.days_left, 'en'),
         'عقد ينتهي ' || app.days_phrase(c.days_left, 'ar'),
         'Contract ' || c.contract_number || ' expires on ' || c.end_date,
         'العقد ' || c.contract_number || ' ينتهي بتاريخ ' || c.end_date,
         'contract', c.id,
         'contract_expiring:' || c.id || ':' || c.stage || 'd'
    from (
      select ct.id, ct.org_id, ct.contract_number, ct.end_date,
             (ct.end_date - current_date) as days_left,
             case
               when ct.end_date - current_date <= 7  then 7
               when ct.end_date - current_date <= 30 then 30
               when ct.end_date - current_date <= 60 then 60
               else 90
             end as stage
        from public.contracts ct
       where ct.deleted_at is null
         and ct.status in ('active', 'expiring')
         and ct.end_date between current_date and current_date + 90
    ) c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_contract_exp = row_count;

  -- Trigger 5: unit vacant beyond 30 days — homes and shops only.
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
     and u.archived_at is null
     and not app.is_income_source(u.type)
     and u.status = 'vacant'
     and u.vacant_since is not null
     and u.vacant_since <= current_date - 30
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_unit_vacant = row_count;

  -- Trigger 6: maintenance request raised.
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

  -- Trigger 7: payment received.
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

  -- Trigger 8: a current tenant's CR expiring (60 / 30 days), or just lapsed.
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select t.org_id, r.id, 'cr_expiring',
         case when t.days_left < 0
              then 'Tenant CR expired'
              else 'Tenant CR expiring ' || app.days_phrase(t.days_left, 'en') end,
         case when t.days_left < 0
              then 'انتهى السجل التجاري للمستأجر'
              else 'السجل التجاري للمستأجر ينتهي ' || app.days_phrase(t.days_left, 'ar') end,
         'The CR of ' || t.name_en || coalesce(' (' || t.cr_number || ')', '')
           || case when t.days_left < 0 then ' expired on ' else ' expires on ' end || t.cr_expiry_date,
         'السجل التجاري لـ ' || coalesce(t.name_ar, t.name_en) || coalesce(' (' || t.cr_number || ')', '')
           || case when t.days_left < 0 then ' انتهى بتاريخ ' else ' ينتهي بتاريخ ' end || t.cr_expiry_date,
         'tenant', t.id,
         'cr_expiring:' || t.id || ':' || t.cr_expiry_date || ':' || t.stage
    from (
      select tn.id, tn.org_id, tn.name_en, tn.name_ar, tn.cr_number, tn.cr_expiry_date,
             (tn.cr_expiry_date - current_date) as days_left,
             case
               when tn.cr_expiry_date < current_date       then 'lapsed'
               when tn.cr_expiry_date - current_date <= 30 then '30d'
               else '60d'
             end as stage
        from public.tenants tn
       where tn.deleted_at is null
         and tn.cr_expiry_date between current_date - 30 and current_date + 60
         and exists (
           select 1 from public.contracts ct
            where ct.tenant_id = tn.id
              and ct.deleted_at is null
              and ct.status in ('active', 'expiring')
         )
    ) t
    join public.user_product_roles upr
      on upr.org_id = t.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = t.org_id and r.is_active
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_cr_expiring = row_count;

  -- Trigger 9: the municipality licence on a live lease (60 / 30 / lapsed).
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select c.org_id, r.id, 'licence_expiring',
         case when c.days_left < 0
              then 'Shop licence expired'
              else 'Shop licence expiring ' || app.days_phrase(c.days_left, 'en') end,
         case when c.days_left < 0
              then 'انتهت رخصة البلدية للمحل'
              else 'رخصة البلدية للمحل تنتهي ' || app.days_phrase(c.days_left, 'ar') end,
         'The licence' || coalesce(' ' || c.licence_number, '') || ' on contract '
           || c.contract_number
           || case when c.days_left < 0 then ' expired on ' else ' expires on ' end || c.licence_expiry_date,
         'الرخصة' || coalesce(' ' || c.licence_number, '') || ' في العقد ' || c.contract_number
           || case when c.days_left < 0 then ' انتهت بتاريخ ' else ' تنتهي بتاريخ ' end || c.licence_expiry_date,
         'contract', c.id,
         'licence_expiring:' || c.id || ':' || c.licence_expiry_date || ':' || c.stage
    from (
      select ct.id, ct.org_id, ct.contract_number, ct.licence_number, ct.licence_expiry_date,
             (ct.licence_expiry_date - current_date) as days_left,
             case
               when ct.licence_expiry_date < current_date       then 'lapsed'
               when ct.licence_expiry_date - current_date <= 30 then '30d'
               else '60d'
             end as stage
        from public.contracts ct
       where ct.deleted_at is null
         and ct.status in ('active', 'expiring')
         and ct.licence_expiry_date between current_date - 30 and current_date + 60
    ) c
    join public.user_product_roles upr
      on upr.org_id = c.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = c.org_id and r.is_active
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_licence_expiring = row_count;

  -- Trigger 10: a unit's municipality permit (60 / 30 / lapsed).
  insert into public.notifications
    (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
     entity_type, entity_id, dedupe_key)
  select u.org_id, r.id, 'permit_expiring',
         case when u.days_left < 0
              then 'Permit expired'
              else 'Permit expiring ' || app.days_phrase(u.days_left, 'en') end,
         case when u.days_left < 0
              then 'انتهى التصريح'
              else 'التصريح ينتهي ' || app.days_phrase(u.days_left, 'ar') end,
         'The permit' || coalesce(' ' || u.permit_number, '') || ' for ' || u.unit_number
           || case when u.days_left < 0 then ' expired on ' else ' expires on ' end || u.permit_expiry_date,
         'التصريح' || coalesce(' ' || u.permit_number, '') || ' لـ ' || u.unit_number
           || case when u.days_left < 0 then ' انتهى بتاريخ ' else ' ينتهي بتاريخ ' end || u.permit_expiry_date,
         'unit', u.id,
         'permit_expiring:' || u.id || ':' || u.permit_expiry_date || ':' || u.stage
    from (
      select un.id, un.org_id, un.unit_number, un.permit_number, un.permit_expiry_date,
             (un.permit_expiry_date - current_date) as days_left,
             case
               when un.permit_expiry_date < current_date       then 'lapsed'
               when un.permit_expiry_date - current_date <= 30 then '30d'
               else '60d'
             end as stage
        from public.units un
       where un.deleted_at is null
         and un.archived_at is null
         and un.permit_expiry_date between current_date - 30 and current_date + 60
    ) u
    join public.user_product_roles upr
      on upr.org_id = u.org_id and upr.product = 'property'
    join public.users r
      on r.id = upr.user_id and r.org_id = u.org_id and r.is_active
  on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
  do nothing;
  get diagnostics v_permit_expiring = row_count;

  return jsonb_build_object(
    'cheque_due_7', v_cheque_due_7,
    'cheque_due_1', v_cheque_due_1,
    'cheque_bounced', v_cheque_bounced,
    'contract_expiring', v_contract_exp,
    'unit_vacant', v_unit_vacant,
    'maintenance_raised', v_maintenance,
    'payment_received', v_payment,
    'cr_expiring', v_cr_expiring,
    'licence_expiring', v_licence_expiring,
    'permit_expiring', v_permit_expiring,
    'ran_at', now()
  );
end
$fn$;

revoke all on function public.generate_notifications() from public, anon, authenticated;
grant execute on function public.generate_notifications() to service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  7. Income sources leave the unit figures
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Four places count units: the building's own totals, the monthly count the
-- bill is raised from, the Overview's occupancy and the vacancy queue. Each is
-- 0051's (0053's for the count) restated with one more predicate. A unit whose
-- type moves into or out of the income kinds re-counts its building.

create or replace function public.sync_building_unit_counts() returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_ids uuid[];
  v_id  uuid;
begin
  if app.demo_cloning() then
    return null;
  end if;

  if tg_op = 'INSERT' then
    v_ids := array[new.building_id];
  elsif tg_op = 'DELETE' then
    v_ids := array[old.building_id];
  else
    v_ids := array[old.building_id, new.building_id];
  end if;

  foreach v_id in array v_ids loop
    update public.buildings b
       set total_units  = c.total,
           vacant_units = c.vacant
      from (
        select count(*) filter (where deleted_at is null and archived_at is null
                                  and not app.is_income_source(type)) as total,
               count(*) filter (where deleted_at is null and archived_at is null
                                  and not app.is_income_source(type)
                                  and status = 'vacant') as vacant
          from public.units
         where building_id = v_id
      ) c
     where b.id = v_id
       and (b.total_units, b.vacant_units) is distinct from (c.total::integer, c.vacant::integer);
  end loop;

  return null;
end
$fn$;

revoke all on function public.sync_building_unit_counts() from public, anon, authenticated;

drop trigger if exists units_sync_building_counts_upd on public.units;
create trigger units_sync_building_counts_upd
  after update on public.units
  for each row
  when (old.status is distinct from new.status
        or old.deleted_at is distinct from new.deleted_at
        or old.archived_at is distinct from new.archived_at
        or old.type is distinct from new.type
        or old.building_id is distinct from new.building_id)
  execute function public.sync_building_unit_counts();

-- Restate every building's totals once, so a building that already holds an
-- income source drops it from its count now rather than at its next change.
update public.buildings b
   set total_units  = c.total,
       vacant_units = c.vacant
  from (
    select building_id,
           count(*) filter (where deleted_at is null and archived_at is null
                              and not app.is_income_source(type))::integer as total,
           count(*) filter (where deleted_at is null and archived_at is null
                              and not app.is_income_source(type)
                              and status = 'vacant')::integer as vacant
      from public.units
     group by building_id
  ) c
 where b.id = c.building_id
   and (b.total_units, b.vacant_units) is distinct from (c.total, c.vacant);

-- 0053's monthly count, with income sources left out of both figures.
create or replace function public.take_unit_snapshot(p_now timestamptz default now())
  returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_inserted integer;
begin
  if not app.is_billing_caller() then
    raise exception 'unit snapshots are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  insert into public.unit_count_snapshots (org_id, counted_at, unit_count, archived_count, note)
  select o.id, p_now, coalesce(u.active, 0), coalesce(u.archived, 0), 'monthly'
    from public.organizations o
    left join (
      select org_id,
             count(*) filter (where archived_at is null)::integer     as active,
             count(*) filter (where archived_at is not null)::integer as archived
        from public.units
       where deleted_at is null
         -- 0056: a billboard, a parking space or an antenna is income, not a
         -- unit (the pricing page's own definition of one)
         and not app.is_income_source(type)
       group by org_id
    ) u on u.org_id = o.id
   where not exists (
     select 1
       from public.unit_count_snapshots s
      where s.org_id = o.id
        and date_trunc('month', s.counted_at at time zone 'Asia/Muscat')
          = date_trunc('month', p_now at time zone 'Asia/Muscat')
   );

  get diagnostics v_inserted = row_count;
  return v_inserted;
end
$fn$;

revoke all on function public.take_unit_snapshot(timestamptz) from public, anon;
grant execute on function public.take_unit_snapshot(timestamptz) to authenticated, service_role;

-- 0051's Overview cache, with income sources out of the occupancy figure and
-- its trend. Their money still counts: what a billboard earns is collected,
-- expected and outstanding like any rent, and stays in every money band.
create or replace function public.refresh_dashboard_metrics(p_org_id uuid default null)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org record;
  v_count integer := 0;

  v_month_start date := date_trunc('month', current_date)::date;
  v_last_month_start date := (date_trunc('month', current_date) - interval '1 month')::date;

  v_collected_month      bigint;
  v_collected_last_month bigint;
  v_collected_prev_year  bigint;
  v_collected_last_month_to_date bigint;
  v_lm_same_day          date;
  v_outstanding          bigint;
  v_occupied             integer;
  v_total                integer;
  v_due_week_count       integer;
  v_due_week_baisa       bigint;

  v_occupied_prev        integer;
  v_outstanding_prev     bigint;

  v_collections_series jsonb;
  v_occupancy_series   jsonb;
  v_income_by_building jsonb;
  v_due_week_series    jsonb;
begin
  for v_org in
    select o.id from public.organizations o
     where p_org_id is null or o.id = p_org_id
  loop
    select coalesce(sum(amount_baisa), 0) into v_collected_month
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= v_month_start
       and received_at <  (v_month_start + interval '1 month');

    select coalesce(sum(amount_baisa), 0) into v_collected_last_month
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= (v_month_start - interval '1 month')
       and received_at <  v_month_start;

    select coalesce(sum(amount_baisa), 0) into v_collected_prev_year
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= (v_month_start - interval '1 year')
       and received_at <  (v_month_start - interval '1 year' + interval '1 month');

    select coalesce(sum(amount_baisa - amount_paid_baisa), 0) into v_outstanding
      from public.rent_charges
     where org_id = v_org.id and deleted_at is null
       and status in ('due', 'overdue', 'partially_paid');

    -- Occupancy from live units: archived units (0051) and income sources
    -- (0056) are neither stock nor vacancies.
    select count(*) filter (where status = 'occupied'), count(*)
      into v_occupied, v_total
      from public.units
     where org_id = v_org.id and deleted_at is null and archived_at is null
       and not app.is_income_source(type);

    v_lm_same_day := least(
      v_last_month_start + (current_date - v_month_start),
      v_month_start - 1
    );
    select coalesce(sum(amount_baisa), 0) into v_collected_last_month_to_date
      from public.payments
     where org_id = v_org.id and deleted_at is null
       and received_at >= v_last_month_start
       and received_at <  (v_lm_same_day + 1);

    select
      (select count(*) from public.cheques
        where org_id = v_org.id and deleted_at is null
          and status in ('pending', 'deposited')
          and due_date between current_date and current_date + 6)
      + (select count(*) from public.rent_charges
          where org_id = v_org.id and deleted_at is null
            and status in ('due', 'overdue', 'partially_paid')
            and due_date between current_date and current_date + 6),
      (select coalesce(sum(amount_baisa), 0) from public.cheques
        where org_id = v_org.id and deleted_at is null
          and status in ('pending', 'deposited')
          and due_date between current_date and current_date + 6)
      + (select coalesce(sum(amount_baisa - amount_paid_baisa), 0) from public.rent_charges
          where org_id = v_org.id and deleted_at is null
            and status in ('due', 'overdue', 'partially_paid')
            and due_date between current_date and current_date + 6)
      into v_due_week_count, v_due_week_baisa;

    with months as (
      select (v_month_start - (interval '1 month' * gs))::date as m
        from generate_series(0, 11) gs
    ),
    expected as (
      select date_trunc('month', due_date)::date as m, sum(amount_baisa) as expected
        from public.rent_charges
       where org_id = v_org.id and deleted_at is null and status <> 'waived'
         and due_date >= (v_month_start - interval '11 months')
       group by 1
    ),
    collected as (
      select date_trunc('month', received_at)::date as m, sum(amount_baisa) as collected
        from public.payments
       where org_id = v_org.id and deleted_at is null
         and received_at >= (v_month_start - interval '11 months')
       group by 1
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'month', to_char(months.m, 'YYYY-MM'),
               'expected_baisa', coalesce(expected.expected, 0),
               'collected_baisa', coalesce(collected.collected, 0)
             ) order by months.m
           ), '[]'::jsonb)
      into v_collections_series
      from months
      left join expected  on expected.m  = months.m
      left join collected on collected.m = months.m;

    -- Occupancy trend (approximated, as 0015 documents): units holding a
    -- contract that overlaps each month, income sources left out.
    with months as (
      select (v_month_start - (interval '1 month' * gs))::date as m
        from generate_series(0, 11) gs
    ),
    occ as (
      select months.m,
             (select count(distinct c.unit_id)
                from public.contracts c
                join public.units u on u.id = c.unit_id
               where c.org_id = v_org.id and c.deleted_at is null
                 and not app.is_income_source(u.type)
                 and c.start_date <  (months.m + interval '1 month')
                 and c.end_date   >= months.m) as occupied
        from months
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'month', to_char(occ.m, 'YYYY-MM'),
               'occupancy_percent',
                 case when v_total > 0
                      then round(100.0 * least(occ.occupied, v_total) / v_total)
                      else 0 end
             ) order by occ.m
           ), '[]'::jsonb)
      into v_occupancy_series
      from occ;

    select coalesce(jsonb_agg(
             jsonb_build_object(
               'building_id', t.building_id,
               'name_en', b.name_en,
               'name_ar', b.name_ar,
               'collected_baisa', t.collected
             ) order by t.collected desc
           ), '[]'::jsonb)
      into v_income_by_building
      from (
        select u.building_id, sum(p.amount_baisa) as collected
          from public.payments p
          join public.contracts c on c.id = p.contract_id and c.deleted_at is null
          join public.units u     on u.id = c.unit_id     and u.deleted_at is null
         where p.org_id = v_org.id and p.deleted_at is null
           and p.received_at >= (v_month_start - interval '11 months')
         group by u.building_id
      ) t
      join public.buildings b on b.id = t.building_id and b.deleted_at is null;

    with days as (
      select (current_date + gs)::date as d from generate_series(0, 6) gs
    )
    select coalesce(jsonb_agg(
             jsonb_build_object(
               'date', to_char(days.d, 'YYYY-MM-DD'),
               'baisa',
                 coalesce((select sum(amount_baisa) from public.cheques ch
                            where ch.org_id = v_org.id and ch.deleted_at is null
                              and ch.status in ('pending', 'deposited')
                              and ch.due_date = days.d), 0)
               + coalesce((select sum(amount_baisa - amount_paid_baisa) from public.rent_charges rc
                            where rc.org_id = v_org.id and rc.deleted_at is null
                              and rc.status in ('due', 'overdue', 'partially_paid')
                              and rc.due_date = days.d), 0)
             ) order by days.d
           ), '[]'::jsonb)
      into v_due_week_series
      from days;

    select occupied_units, outstanding_baisa
      into v_occupied_prev, v_outstanding_prev
      from public.dashboard_metric_daily
     where org_id = v_org.id and metric_date <= current_date - 28
     order by metric_date desc
     limit 1;

    insert into public.dashboard_metric_daily
      (org_id, metric_date, occupied_units, total_units, outstanding_baisa)
    values
      (v_org.id, current_date, v_occupied, v_total, v_outstanding)
    on conflict (org_id, metric_date) do update
      set occupied_units    = excluded.occupied_units,
          total_units       = excluded.total_units,
          outstanding_baisa = excluded.outstanding_baisa;

    insert into public.dashboard_org_metrics (
      org_id,
      collected_this_month_baisa, collected_last_month_baisa, collected_prev_year_month_baisa,
      collected_last_month_to_date_baisa,
      outstanding_baisa, outstanding_prev_baisa,
      occupied_units, total_units, occupied_units_prev,
      due_week_count, due_week_baisa,
      collections_series, occupancy_series, occupancy_series_approximated,
      income_by_building, due_week_series, refreshed_at
    ) values (
      v_org.id,
      v_collected_month, v_collected_last_month, v_collected_prev_year,
      v_collected_last_month_to_date,
      v_outstanding, v_outstanding_prev,
      v_occupied, v_total, v_occupied_prev,
      v_due_week_count, v_due_week_baisa,
      v_collections_series, v_occupancy_series, true,
      v_income_by_building, v_due_week_series, now()
    )
    on conflict (org_id) do update set
      collected_this_month_baisa      = excluded.collected_this_month_baisa,
      collected_last_month_baisa      = excluded.collected_last_month_baisa,
      collected_prev_year_month_baisa = excluded.collected_prev_year_month_baisa,
      collected_last_month_to_date_baisa = excluded.collected_last_month_to_date_baisa,
      outstanding_baisa               = excluded.outstanding_baisa,
      outstanding_prev_baisa          = excluded.outstanding_prev_baisa,
      occupied_units                  = excluded.occupied_units,
      total_units                     = excluded.total_units,
      occupied_units_prev             = excluded.occupied_units_prev,
      due_week_count                  = excluded.due_week_count,
      due_week_baisa                  = excluded.due_week_baisa,
      collections_series              = excluded.collections_series,
      occupancy_series                = excluded.occupancy_series,
      occupancy_series_approximated   = excluded.occupancy_series_approximated,
      income_by_building              = excluded.income_by_building,
      due_week_series                 = excluded.due_week_series,
      refreshed_at                    = excluded.refreshed_at;

    v_count := v_count + 1;
  end loop;

  return v_count;
end
$fn$;

revoke all on function public.refresh_dashboard_metrics(uuid) from public, anon, authenticated;
grant execute on function public.refresh_dashboard_metrics(uuid) to service_role;

-- 0051's queue, with income sources out of the vacant-30-days count.
create or replace function public.dashboard_queue_counts()
returns table (
  bounced_cheques    integer,
  overdue_rent       integer,
  ready_to_deposit   integer,
  contracts_expiring integer,
  maintenance_open   integer,
  units_vacant       integer
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.has_product_role('property', 'staff') then
    raise exception 'not permitted to read the dashboard queue for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    (select count(*)::integer from public.cheques
      where org_id = v_org and deleted_at is null and status = 'bounced'),
    (select count(*)::integer from public.rent_charges
      where org_id = v_org and deleted_at is null and status = 'overdue'),
    (select count(*)::integer from public.cheques
      where org_id = v_org and deleted_at is null
        and status = 'pending' and due_date <= current_date),
    (select count(*)::integer from public.contracts
      where org_id = v_org and deleted_at is null
        and (status = 'expiring'
             or (status = 'active'
                 and end_date >= current_date
                 and end_date <= current_date + 30))),
    (select count(*)::integer from public.maintenance_requests
      where org_id = v_org and deleted_at is null
        and status in ('open', 'assigned', 'in_progress')),
    (select count(*)::integer from public.units
      where org_id = v_org and deleted_at is null and archived_at is null
        and not app.is_income_source(type)
        and status = 'vacant' and vacant_since <= current_date - 30);
end
$fn$;

revoke all on function public.dashboard_queue_counts() from public, anon;
grant execute on function public.dashboard_queue_counts() to authenticated, service_role;

select public.assert_security_invariants();
