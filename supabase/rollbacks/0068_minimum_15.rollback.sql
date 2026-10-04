-- ROLLBACK for 0068_minimum_15.sql
--
-- Run BY HAND, only if 0068 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- RESTORED VERBATIM: app.subscription_floor_baisa (0064 — 25 OMR a month, 250
-- a year) and the org_products.floor_baisa default of 25000; every
-- subscription on the 15000 default goes back to 25000. Invoices issued while
-- 0068 was live keep the floor they were issued under.
--
-- BEFORE RUNNING: a RAISED minimum is a price increase — the refund policy
-- promises 60 days' written notice before one takes effect. Deploy the
-- platform and website with MIN_MONTHLY_BAISA / MIN_MONTHLY_OMR back at 25 in
-- the same release.

create or replace function app.subscription_floor_baisa(p_cycle public.billing_cycle)
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_cycle when 'annual' then 250000::bigint else 25000::bigint end
$fn$;

revoke all on function app.subscription_floor_baisa(public.billing_cycle) from public, anon;
grant execute on function app.subscription_floor_baisa(public.billing_cycle) to authenticated, service_role;

alter table public.org_products alter column floor_baisa set default 25000;

update public.org_products
   set floor_baisa = 25000
 where floor_baisa = 15000;

select public.assert_security_invariants();
