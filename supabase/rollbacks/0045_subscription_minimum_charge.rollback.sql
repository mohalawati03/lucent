-- ROLLBACK for 0045_subscription_minimum_charge.sql
--
-- Run BY HAND, only if 0045 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- What this file does, object by object:
--
-- RESTORED TO ITS 0038 FORM:
--   app.subscription_line_baisa(integer, public.billing_cycle) — recreated
--     verbatim from 0038_founder_pricing_and_checkout.sql §1, with the same
--     signature, volatility, search_path and grants. Reverting it removes the
--     5 OMR / 50 OMR floor, so a one-unit office bills 0.650 a month again.
--
-- DROPPED OUTRIGHT (0045 created it; nothing older to restore):
--   app.subscription_floor_baisa(public.billing_cycle)
--
-- ORDER: the line function is restored to a body that no longer calls the
-- floor function BEFORE the floor function is dropped, so nothing is ever
-- left depending on a missing object.
--
-- BEFORE RUNNING: the TypeScript mirrors still apply the floor
-- (apps/app/src/lib/billing/pricing.ts, apps/web/src/lib/checkout/plan.ts) and
-- the website still says the minimum out loud. Revert those together with this
-- file, or the QUOTE and the INVOICE will disagree for offices under 8 units.

-- ── app.subscription_line_baisa, restored verbatim from 0038 ────────────────
--
-- One product line's charge for a full term, to the founder's terms:
--   monthly: units × 650
--   annual:  units × 6500  (650 × 10 — never 542 × 12)
create or replace function app.subscription_line_baisa(
  p_units integer,
  p_cycle public.billing_cycle
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_cycle
           when 'annual' then greatest(p_units, 0)::bigint * app.annual_unit_year_baisa()
           else greatest(p_units, 0)::bigint
                * app.subscription_unit_rate_baisa(p_cycle)
                * app.subscription_cycle_months(p_cycle)
         end
$fn$;

revoke all on function app.subscription_line_baisa(integer, public.billing_cycle) from public, anon;
grant execute on function app.subscription_line_baisa(integer, public.billing_cycle) to authenticated, service_role;

-- ── the floor function ──────────────────────────────────────────────────────

drop function if exists app.subscription_floor_baisa(public.billing_cycle);

-- The security self-check still holds with the floor gone: nothing here adds a
-- table, a policy or a grant.
select public.assert_security_invariants();
