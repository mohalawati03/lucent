-- 0045_subscription_minimum_charge.sql
--
-- A MINIMUM MONTHLY CHARGE of 5 OMR under every subscription line.
--
-- ── why ─────────────────────────────────────────────────────────────────────
--
-- The checkout's unit range was widened to 1–10000, so an office with a single
-- unit could subscribe. At 0038's one rate — 650 baisa per unit per month —
-- that office bills 0.650 OMR a month, which is LESS than the payment-gateway
-- fees on collecting it: Lucent would lose money on every invoice it issued to
-- its smallest customers, and lose more the longer they stayed. The founder
-- set a floor: no subscription line is ever worth less than 5 OMR a month.
--
-- ── the figures, and why the annual one is 50 and not 60 ────────────────────
--
--   • MONTHLY floor: 5000 baisa (5.000 OMR).
--   • ANNUAL floor: 50000 baisa (50.000 OMR) — TEN monthly floors, because the
--     annual cycle CHARGES ten months (0038's pay-10-use-12). Twelve would
--     quietly withdraw the two free months from exactly the customers least
--     able to notice; ten keeps the same deal at the floor as above it.
--
-- The boundary that follows is the same in both cycles, since both scale by
-- the same ten: 1–7 units pay the floor (7 × 650 = 4.550 a month), and from 8
-- units up (8 × 650 = 5.200) the per-unit arithmetic decides, exactly as
-- today. Nothing an existing customer pays changes — every org on the books
-- is far above 8 units.
--
-- ── where the floor does and does NOT apply ─────────────────────────────────
--
-- It applies to app.subscription_line_baisa, the one function 0027's
-- generate_subscription_invoice prices every line through, so the floor
-- reaches the invoice by the same path the rate does.
--
-- It deliberately does NOT apply to app.prorate_increase_baisa: a mid-term
-- unit add is an INCREMENT on a subscription that already pays the floor, not
-- a subscription line of its own, and flooring it would charge 5 OMR to add a
-- single unit mid-term. The §11 threshold (app.midterm_is_billable) is what
-- keeps small adds off an invoice; that is untouched here.
--
-- A NON-POSITIVE unit count still bills nothing. There is no subscription line
-- to put a minimum under, 0027's invoice builder already filters
-- `billed_quantity > 0` so no such line is ever priced in production, and the
-- app's period-amount display reads a trial workspace's 0 billed units — which
-- must read 0.000, not a phantom 5 OMR.
--
-- ── mirrors ─────────────────────────────────────────────────────────────────
--
-- The TypeScript mirrors of this arithmetic are apps/app/src/lib/billing/
-- pricing.ts (subscriptionLineBaisa, MIN_MONTHLY_BAISA, MIN_ANNUAL_BAISA) and
-- apps/web/src/lib/checkout/plan.ts (totalBaisa), and the website says the
-- minimum out loud on the plan chooser and the order summary so it is never a
-- surprise at payment. Change all three together or the QUOTE and the INVOICE
-- disagree. packages/db proves the SQL and the mirrors agree.
--
-- Idempotent: one create-or-replace function and one create-or-replace of an
-- existing function, both with their grants restated. Signature, volatility
-- and grants of app.subscription_line_baisa are exactly 0038's.

-- ═══════════════════════════════════════════════════════════════════════════
--  1. The floor itself — one function, one place to re-price it
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Literal baisa, like app.subscription_unit_rate_baisa's 650: these are the
-- founder's two figures, not a derivation, and a reader of an invoice should
-- be able to find the number they were charged written here in full.
create or replace function app.subscription_floor_baisa(p_cycle public.billing_cycle)
  returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_cycle
           when 'annual' then 50000::bigint  -- ten monthly floors: the annual cycle charges ten months
           else 5000::bigint                 -- 5.000 OMR, the least a month of Lucent can cost
         end
$fn$;

revoke all on function app.subscription_floor_baisa(public.billing_cycle) from public, anon;
grant execute on function app.subscription_floor_baisa(public.billing_cycle) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  2. The subscription line, floored
-- ═══════════════════════════════════════════════════════════════════════════
--
-- 0038's arithmetic verbatim inside a greatest() against the floor. The
-- signature is unchanged, so generate_subscription_invoice (0027) and every
-- other caller pick the floor up without being touched — the same way they
-- picked 0038's re-pricing up.
--
-- The non-positive case is answered BEFORE the greatest(): an absent or
-- zeroed unit count is not a subscription, so it is not floored to 5 OMR.
create or replace function app.subscription_line_baisa(
  p_units integer,
  p_cycle public.billing_cycle
) returns bigint
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case
           when greatest(p_units, 0) = 0 then 0::bigint  -- no line, nothing to floor
           else greatest(
                  case p_cycle
                    when 'annual' then greatest(p_units, 0)::bigint * app.annual_unit_year_baisa()
                    else greatest(p_units, 0)::bigint
                         * app.subscription_unit_rate_baisa(p_cycle)
                         * app.subscription_cycle_months(p_cycle)
                  end,
                  app.subscription_floor_baisa(p_cycle)
                )
         end
$fn$;

revoke all on function app.subscription_line_baisa(integer, public.billing_cycle) from public, anon;
grant execute on function app.subscription_line_baisa(integer, public.billing_cycle) to authenticated, service_role;

-- ── self-check ──────────────────────────────────────────────────────────────
-- Forced RLS on every table, a policy on each, PUBLIC execute revoked from
-- every definer, no table-wide client write grant, the schema owner still
-- bypasses row security.
select public.assert_security_invariants();
