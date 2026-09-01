-- Lucent Property — share-adjusted read surface for the landlord portal (§9).
--
-- ── Threat model these views defend against ─────────────────────────────────
--
-- 1. A part-owner seeing the whole building's money. §9: an heir with 25% of a
--    building sees 25% of its income, 25% of its expenses, and a statement for
--    their portion only. Row level security decides WHICH ROWS are visible; it
--    cannot multiply a column by a share, and no policy in 0006 pretends
--    otherwise. That is why a landlord has no policy at all on payments,
--    rent_charges, cheques, expenses or contracts — the only route to a figure
--    of income or cost is through these views, and these views never expose the
--    unadjusted amount alongside the adjusted one. (units.market_rent_baisa is
--    reachable on the base table and is the one documented exception; 0006
--    records why at units_owner_portal_select.)
--
-- 2. A statement for a past period being computed with today's shares. §9
--    calls this out as the bug that puts a wrong number in front of a
--    landlord. Every money view joins building_owners on the share that was IN
--    FORCE on the row's own date — received_at for a payment, due_date for a
--    rent charge, expense_date for an expense — never on ended_at is null.
--    owner_portal_buildings is the one view that uses today's shares, because
--    it answers "what do I own now".
--
-- 3. Tenant PII reaching a landlord. §9 shows the landlord who is renting each
--    unit; a tenants row also carries civil ID, passport, employer and
--    emergency contacts. A policy cannot hide a column, so the landlord gets
--    no row access to tenants at all and owner_portal_units projects the two
--    name columns and nothing else (§15).
--
-- 4. A landlord reaching another landlord's building through a view. Every
--    view is filtered by app.can_read_owner_scope, which resolves the caller's
--    owners rows from portal_user_id. It is a security_barrier view, so the
--    predicate is applied before any user-supplied qual can see a row.
--
-- ── How these views are meant to be read ────────────────────────────────────
--
-- They are read-only by construction (no insert/update/delete rule, no grant
-- beyond select) and they serve two callers: the landlord portal at
-- /property/owner, and the office itself when it produces an owner statement
-- (§8.9), which needs exactly the same share-adjusted numbers. Hence the
-- predicate admits either the owner themselves or a property manager in the
-- owning organisation.
--
-- security_invoker is deliberately off: the views project columns that the
-- caller has no row access to, which is the entire point. They run with the
-- privileges of the role that owns them, and they are correct only while that
-- role bypasses row security — postgres on Supabase (BYPASSRLS), the superuser
-- in the PGlite harness. That is the same assumption the app.* definer helpers
-- make, and it is the reason the FORCE ROW LEVEL SECURITY in 0006 is not what
-- keeps the owner honest: a bypassing role ignores FORCE, and these views would
-- return nothing if it did not. 0006's self-check asserts the assumption, so a
-- change of owner fails the migration rather than quietly changing how much
-- every landlord sees. If it ever did change, these views return no rows rather
-- than too many — closed, not open.

-- ── who may read an owner's figures ─────────────────────────────────────────

create or replace function app.can_read_owner_scope(
  p_org_id   uuid,
  p_owner_id uuid
) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select p_owner_id in (select app.owner_ids_for_current_user())
      or (p_org_id = app.current_org_id()
          and app.has_product_role('property', 'manager'))
$fn$;

revoke all on function app.can_read_owner_scope(uuid, uuid) from public;
grant execute on function app.can_read_owner_scope(uuid, uuid) to authenticated, service_role;

-- ── portfolio ───────────────────────────────────────────────────────────────
-- Today's shares: this view answers "what do I own now", and it is the landing
-- screen of the portal (§9 portfolio view).

create or replace view public.owner_portal_buildings
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
  b.id                            as building_id,
  b.name_en                       as building_name_en,
  b.name_ar                       as building_name_ar,
  b.address_en,
  b.address_ar,
  b.area,
  b.governorate,
  b.latitude,
  b.longitude,
  b.total_units,
  b.vacant_units,
  b.total_units - b.vacant_units  as occupied_units,
  bo.share_percent,
  bo.is_primary,
  bo.started_at                   as share_started_at,
  o.management_fee_percent
from public.building_owners bo
join public.buildings b on b.id = bo.building_id and b.deleted_at is null
join public.owners    o on o.id = bo.owner_id    and o.deleted_at is null
where bo.ended_at is null
  and bo.started_at <= current_date
  and app.can_read_owner_scope(bo.org_id, bo.owner_id);

-- ── unit list ───────────────────────────────────────────────────────────────
-- rent_baisa is the contract's full rent, not a share of it, because §9 asks
-- this view for "who is renting, at what rent, until when" — a fact about the
-- tenancy rather than a figure of the landlord's income. Everything that is
-- income appears share-adjusted in the views below.

create or replace view public.owner_portal_units
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
  b.id                as building_id,
  b.name_en           as building_name_en,
  b.name_ar           as building_name_ar,
  u.id                as unit_id,
  u.unit_number,
  u.floor,
  u.type,
  u.bedrooms,
  u.area_sqm,
  u.status,
  u.vacant_since,
  bo.share_percent,
  c.id                as contract_id,
  c.start_date        as contract_start_date,
  c.end_date          as contract_end_date,
  c.rent_baisa,
  c.payment_frequency,
  t.name_en           as tenant_name_en,
  t.name_ar           as tenant_name_ar
from public.building_owners bo
join public.buildings b on b.id = bo.building_id and b.deleted_at is null
join public.units     u on u.building_id = b.id  and u.deleted_at is null
left join lateral (
  select cc.*
    from public.contracts cc
   where cc.unit_id = u.id
     and cc.deleted_at is null
     and cc.status in ('active', 'expiring')
   order by cc.start_date desc
   limit 1
) c on true
left join public.tenants t on t.id = c.tenant_id and t.deleted_at is null
where bo.ended_at is null
  and bo.started_at <= current_date
  and app.can_read_owner_scope(bo.org_id, bo.owner_id);

-- ── income ──────────────────────────────────────────────────────────────────
-- The unadjusted amount_baisa is not selected. A view that exposed both would
-- put the full building's money one column away from the landlord's own.

create or replace view public.owner_portal_income
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
  b.id           as building_id,
  b.name_en      as building_name_en,
  b.name_ar      as building_name_ar,
  u.id           as unit_id,
  u.unit_number,
  p.id           as payment_id,
  p.received_at,
  p.method,
  p.receipt_number,
  bo.share_percent,
  round(p.amount_baisa * bo.share_percent / 100)::bigint as share_amount_baisa
from public.payments p
join public.contracts  c on c.id = p.contract_id  and c.deleted_at is null
join public.units      u on u.id = c.unit_id      and u.deleted_at is null
join public.buildings  b on b.id = u.building_id  and b.deleted_at is null
join public.building_owners bo
  on bo.building_id = b.id
 and bo.started_at <= p.received_at::date
 and (bo.ended_at is null or bo.ended_at > p.received_at::date)
where p.deleted_at is null
  and app.can_read_owner_scope(bo.org_id, bo.owner_id);

-- ── expected rent and what is still outstanding ─────────────────────────────
-- Waived charges are excluded, matching the contract balance trigger in 0004:
-- the office has decided they are not owed, so counting them would overstate
-- what the landlord is waiting for.

create or replace view public.owner_portal_rent_charges
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
  b.id      as building_id,
  b.name_en as building_name_en,
  b.name_ar as building_name_ar,
  u.id      as unit_id,
  u.unit_number,
  rc.id     as rent_charge_id,
  rc.due_date,
  rc.period_start,
  rc.period_end,
  rc.status,
  bo.share_percent,
  round(rc.amount_baisa * bo.share_percent / 100)::bigint      as share_amount_baisa,
  round(rc.amount_paid_baisa * bo.share_percent / 100)::bigint as share_paid_baisa,
  round((rc.amount_baisa - rc.amount_paid_baisa) * bo.share_percent / 100)::bigint
                                                               as share_outstanding_baisa
from public.rent_charges rc
join public.contracts c on c.id = rc.contract_id and c.deleted_at is null
join public.units     u on u.id = c.unit_id      and u.deleted_at is null
join public.buildings b on b.id = u.building_id  and b.deleted_at is null
join public.building_owners bo
  on bo.building_id = b.id
 and bo.started_at <= rc.due_date
 and (bo.ended_at is null or bo.ended_at > rc.due_date)
where rc.deleted_at is null
  and rc.status <> 'waived'
  and app.can_read_owner_scope(bo.org_id, bo.owner_id);

-- ── expenses charged against the building ───────────────────────────────────

create or replace view public.owner_portal_expenses
with (security_barrier = true, security_invoker = false) as
select
  bo.org_id,
  bo.owner_id,
  b.id      as building_id,
  b.name_en as building_name_en,
  b.name_ar as building_name_ar,
  u.id      as unit_id,
  u.unit_number,
  e.id      as expense_id,
  e.category,
  e.expense_date,
  e.vendor,
  e.invoice_number,
  e.billable_to_owner,
  bo.share_percent,
  round(e.amount_baisa * bo.share_percent / 100)::bigint as share_amount_baisa
from public.expenses e
join public.buildings b on b.id = e.building_id and b.deleted_at is null
left join public.units u on u.id = e.unit_id and u.deleted_at is null
join public.building_owners bo
  on bo.building_id = b.id
 and bo.started_at <= e.expense_date
 and (bo.ended_at is null or bo.ended_at > e.expense_date)
where e.deleted_at is null
  and app.can_read_owner_scope(bo.org_id, bo.owner_id);

-- ── monthly rollup ──────────────────────────────────────────────────────────
-- What the portfolio charts and the owner statement both start from. It reads
-- the three views above, so it inherits their share arithmetic and their
-- access predicate rather than restating either.

create or replace view public.owner_portal_monthly
with (security_barrier = true, security_invoker = false) as
select
  x.org_id,
  x.owner_id,
  x.building_id,
  x.month,
  sum(x.collected_share_baisa)::bigint   as collected_share_baisa,
  sum(x.expected_share_baisa)::bigint    as expected_share_baisa,
  sum(x.outstanding_share_baisa)::bigint as outstanding_share_baisa,
  sum(x.expenses_share_baisa)::bigint    as expenses_share_baisa
from (
  select org_id, owner_id, building_id,
         date_trunc('month', received_at)::date as month,
         share_amount_baisa as collected_share_baisa,
         0::bigint          as expected_share_baisa,
         0::bigint          as outstanding_share_baisa,
         0::bigint          as expenses_share_baisa
    from public.owner_portal_income
  union all
  select org_id, owner_id, building_id,
         date_trunc('month', due_date)::date,
         0::bigint,
         share_amount_baisa,
         share_outstanding_baisa,
         0::bigint
    from public.owner_portal_rent_charges
  union all
  select org_id, owner_id, building_id,
         date_trunc('month', expense_date)::date,
         0::bigint,
         0::bigint,
         0::bigint,
         share_amount_baisa
    from public.owner_portal_expenses
) x
group by x.org_id, x.owner_id, x.building_id, x.month;

-- ── grants ──────────────────────────────────────────────────────────────────
-- Read only, and never to anon. A landlord signs in with a magic link, so
-- there is no anonymous path into the portal at all.

do $do$
declare
  v_view  text;
  v_views text[] := array[
    'owner_portal_buildings', 'owner_portal_units', 'owner_portal_income',
    'owner_portal_rent_charges', 'owner_portal_expenses', 'owner_portal_monthly'
  ];
begin
  foreach v_view in array v_views loop
    execute format('revoke all on public.%I from anon, authenticated', v_view);
    execute format('grant select on public.%I to authenticated, service_role', v_view);
  end loop;
end
$do$;

-- ── the invariants, re-asserted over everything this file added ─────────────
--
-- 0006 defines public.assert_security_invariants() and calls it at its own foot,
-- which proves nothing about the objects created here: app.can_read_owner_scope
-- and six views that project columns their callers have no grant on. Migrations
-- run in order, so a check that runs before an object exists never sees it.
--
-- Every migration from here on ends with this line. It is the one thing that
-- keeps the checks alive through build steps 2 to 14 — a table added without
-- RLS, a grant widened back to table-wide, a SECURITY DEFINER function created
-- without its revoke, or an `or app.has_org_role('owner')` put back beside a
-- portal helper will fail the migration that introduces it, rather than being
-- found by an audit afterwards.
select public.assert_security_invariants();
