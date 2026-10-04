-- 0068_minimum_15.sql
--
-- THE MONTHLY MINIMUM IS 15 OMR (founder, 2026-10-04) — the figure the pricing
-- brief first set, which was raised to 25 on the day 0064 shipped and is now
-- put back. A year charges ten months, so the annual minimum is 150. The
-- maximum (250 a month, 2,500 a year) and every rate are unchanged.
--
-- Two places hold the minimum:
--   • app.subscription_floor_baisa — the LIST minimum, quoted at checkout and
--     used when a subscription is provisioned;
--   • org_products.floor_baisa — each subscription's own minimum, which every
--     invoice, the meter, the outlook and the admin read.
-- Every subscription still on the old default (25000) moves to 15000; a floor
-- Lucent ever set by hand to any other figure is left exactly as it is.
--
-- A lower minimum only ever lowers a bill, so no notice period applies (the
-- 60 days' notice in the refund policy is for increases). Invoices already
-- issued keep the floor they were issued under — their lines snapshot it.
--
-- Idempotent: re-running finds nothing left at 25000 and changes nothing.

create or replace function app.subscription_floor_baisa(p_cycle public.billing_cycle)
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_cycle when 'annual' then 150000::bigint else 15000::bigint end
$fn$;

revoke all on function app.subscription_floor_baisa(public.billing_cycle) from public, anon;
grant execute on function app.subscription_floor_baisa(public.billing_cycle) to authenticated, service_role;

alter table public.org_products alter column floor_baisa set default 15000;

update public.org_products
   set floor_baisa = 15000
 where floor_baisa = 25000;

select public.assert_security_invariants();
