-- ROLLBACK for 0071_two_plans.sql — back to the per-unit price list (0064/0066/0068).
--
-- Run BY HAND, only if 0071 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md). Generated from the
-- catalogue: every object below is restored exactly as 0070 left it, and the
-- round trip (0071, this file, 0071 again) is checked against a 0070 database.
--
-- RESTORED: the unit meter and its helpers, the brackets, floor and cap, the
-- ramp-up, the archive events and review flags, sign-in events, unit
-- snapshots, subscription adjustments, the per-unit invoice line columns,
-- generate_billing_notices, the 0066 archive guard and every function 0071
-- restated — each as 0070 left it.
--
-- DROPPED (0071 created them): the two plans' columns on org_products, the
-- plan price trigger, the plan and free-week columns on checkout requests,
-- the invoice line's plan and cycle, the prospect's plan_interest (folded back
-- into interest), and the plan, price, trial and business-summary functions.
--
-- NOT RECOVERABLE (0071 deleted them): the rows of the five dropped tables,
-- the per-unit rates, counts, ramp-ups and floor/cap of every office, and the
-- per-unit working on past invoice lines — the columns come back with their
-- defaults. Negotiated per-unit rates must be re-entered by hand.
--
-- LEFT AS IS, on purpose: checkout_requests.units stays nullable — requests
-- made on the flat plans carry no unit count, and none is invented for them.
--
-- BEFORE RUNNING: deploy the app and website from before 0071 in the same
-- release.

-- ── views that read the plan columns ────────────────────────────────────────

drop view if exists public.org_product_billing;
drop view if exists public.org_billing;

-- ── triggers and policies 0071 added or changed ─────────────────────────────

drop trigger if exists org_products_price on public.org_products;
drop policy if exists checkout_requests_anon_insert on public.checkout_requests;

-- ── the free-week notifications the older kind check refuses ────────────────

delete from public.admin_notifications where kind in ('trial_started', 'trial_day_5', 'trial_day_7');

-- ── the per-unit tables, empty ──────────────────────────────────────────────

create table if not exists public.unit_count_snapshots (
  id uuid default gen_random_uuid() not null,
  org_id uuid not null,
  counted_at timestamp with time zone default now() not null,
  unit_count integer not null,
  note text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  archived_count integer default 0 not null,
  earning_count integer
);
create table if not exists public.unit_archive_events (
  id uuid default gen_random_uuid() not null,
  org_id uuid not null,
  unit_id uuid not null,
  action text not null,
  reason text,
  rule text,
  actor uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);
create table if not exists public.sign_in_events (
  id uuid default gen_random_uuid() not null,
  user_id uuid not null,
  signed_in_at timestamp with time zone default now() not null
);
create table if not exists public.subscription_adjustments (
  id uuid default gen_random_uuid() not null,
  org_id uuid not null,
  kind text not null,
  unit_id uuid,
  units integer not null,
  rate_baisa bigint not null,
  amount_baisa bigint not null,
  period_from date not null,
  period_to date not null,
  invoice_id uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);
create table if not exists public.account_flag_reviews (
  id uuid default gen_random_uuid() not null,
  subject_org_id uuid not null,
  flag text not null,
  metric_at_review numeric default 0 not null,
  reviewed_by uuid,
  reviewed_at timestamp with time zone default now() not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

-- ── the per-unit columns, at their defaults ─────────────────────────────────

alter table public.organizations add column if not exists billed_units integer default 0 not null;
alter table public.organizations add column if not exists unit_rate_baisa bigint default 650 not null;
alter table public.org_products add column if not exists billed_quantity integer default 0 not null;
alter table public.org_products add column if not exists unit_rate_baisa bigint default 950 not null;
alter table public.org_products add column if not exists archived_quantity integer default 0 not null;
alter table public.org_products add column if not exists custom_rate_baisa bigint;
alter table public.org_products add column if not exists custom_rate_until date;
alter table public.org_products add column if not exists floor_baisa bigint default 15000 not null;
alter table public.org_products add column if not exists cap_baisa bigint default 250000 not null;
alter table public.org_products add column if not exists ramp_up_months integer default 0 not null;
alter table public.org_products add column if not exists ramp_up_started_at date;
alter table public.org_products add column if not exists ramp_up_ends_at date;
alter table public.org_products add column if not exists ramp_up_granted_by uuid;
alter table public.org_products add column if not exists ramp_up_reason text;
alter table public.org_products add column if not exists earning_quantity integer;
alter table public.prospects add column if not exists interest text;
alter table public.subscription_invoice_lines add column if not exists line_kind text default 'subscription'::text not null;
alter table public.subscription_invoice_lines add column if not exists active_units integer;
alter table public.subscription_invoice_lines add column if not exists archived_units integer;
alter table public.subscription_invoice_lines add column if not exists counted_at timestamp with time zone;
alter table public.subscription_invoice_lines add column if not exists bracket_rate_baisa bigint;
alter table public.subscription_invoice_lines add column if not exists rate_source text;
alter table public.subscription_invoice_lines add column if not exists monthly_subtotal_baisa bigint;
alter table public.subscription_invoice_lines add column if not exists floor_baisa bigint;
alter table public.subscription_invoice_lines add column if not exists cap_baisa bigint;
alter table public.subscription_invoice_lines add column if not exists floor_applied boolean default false not null;
alter table public.subscription_invoice_lines add column if not exists cap_applied boolean default false not null;
alter table public.subscription_invoice_lines add column if not exists paid_months integer;
alter table public.subscription_invoice_lines add column if not exists ramp_up_active boolean default false not null;
alter table public.subscription_invoice_lines add column if not exists earning_units integer;
alter table public.subscription_invoice_lines add column if not exists total_active_units integer;
alter table public.subscription_invoice_lines add column if not exists ramp_up_saving_baisa bigint;

-- ── the prospect's interest, from its plan ──────────────────────────────────

update public.prospects
   set interest = case plan_interest when 'sales' then 'sales' when 'rental' then 'rental' end
 where interest is null;

-- ── constraints 0071 added or changed ───────────────────────────────────────

alter table public.org_products drop constraint if exists org_products_custom_price_baisa_check;
alter table public.org_products drop constraint if exists org_products_discount_reason_required;
alter table public.org_products drop constraint if exists org_products_legacy_price_check;
alter table public.org_products drop constraint if exists org_products_plan_check;
alter table public.org_products drop constraint if exists org_products_price_baisa_check;
alter table public.checkout_requests drop constraint if exists checkout_requests_plan_check;
alter table public.admin_notifications drop constraint if exists admin_notifications_kind_check;
alter table public.prospects drop constraint if exists prospects_plan_interest_check;
alter table public.subscription_invoice_lines drop constraint if exists subscription_invoice_lines_plan_check;

-- ── the columns 0071 added ──────────────────────────────────────────────────

alter table public.org_products drop column if exists plan;
alter table public.org_products drop column if exists price_baisa;
alter table public.org_products drop column if exists custom_price_baisa;
alter table public.org_products drop column if exists both_modules;
alter table public.org_products drop column if exists trial_started_at;
alter table public.org_products drop column if exists decision_call_on;
alter table public.org_products drop column if exists converted_at;
alter table public.org_products drop column if exists legacy_price_baisa;
alter table public.org_products drop column if exists legacy_price_until;
alter table public.checkout_requests drop column if exists plan;
alter table public.checkout_requests drop column if exists trial;
alter table public.prospects drop column if exists plan_interest;
alter table public.subscription_invoice_lines drop column if exists plan;
alter table public.subscription_invoice_lines drop column if exists billing_cycle;

-- ── columns both have, as 0070 had them ─────────────────────────────────────


-- ── constraints and indexes as 0070 had them ────────────────────────────────

alter table public.unit_count_snapshots add constraint unit_count_snapshots_archived_count_check CHECK ((archived_count >= 0));
alter table public.unit_count_snapshots add constraint unit_count_snapshots_earning_count_check CHECK (((earning_count IS NULL) OR (earning_count >= 0)));
alter table public.unit_count_snapshots add constraint unit_count_snapshots_pkey PRIMARY KEY (id);
alter table public.unit_count_snapshots add constraint unit_count_snapshots_unit_count_check CHECK ((unit_count >= 0));
alter table public.unit_archive_events add constraint unit_archive_events_action_check CHECK ((action = ANY (ARRAY['archived'::text, 'restored'::text])));
alter table public.unit_archive_events add constraint unit_archive_events_pkey PRIMARY KEY (id);
alter table public.unit_archive_events add constraint unit_archive_events_reason_check CHECK (((reason IS NULL) OR (char_length(reason) <= 500)));
alter table public.sign_in_events add constraint sign_in_events_pkey PRIMARY KEY (id);
alter table public.subscription_adjustments add constraint subscription_adjustments_amount_baisa_check CHECK ((amount_baisa >= 0));
alter table public.subscription_adjustments add constraint subscription_adjustments_check CHECK ((period_to > period_from));
alter table public.subscription_adjustments add constraint subscription_adjustments_kind_check CHECK ((kind = ANY (ARRAY['restored'::text, 'midterm'::text, 'ramp_credit'::text])));
alter table public.subscription_adjustments add constraint subscription_adjustments_pkey PRIMARY KEY (id);
alter table public.subscription_adjustments add constraint subscription_adjustments_rate_baisa_check CHECK ((rate_baisa >= 0));
alter table public.subscription_adjustments add constraint subscription_adjustments_units_check CHECK ((units > 0));
alter table public.account_flag_reviews add constraint account_flag_reviews_flag_check CHECK ((flag = ANY (ARRAY['archive_ratio'::text, 'bulk_archive'::text, 'archived_activity'::text, 'dormant_heavy_use'::text, 'floor_with_scale'::text, 'relisting'::text])));
alter table public.account_flag_reviews add constraint account_flag_reviews_pkey PRIMARY KEY (id);
alter table public.account_flag_reviews add constraint account_flag_reviews_subject_org_id_flag_key UNIQUE (subject_org_id, flag);
alter table public.organizations add constraint organizations_billed_units_check CHECK ((billed_units >= 0));
alter table public.organizations add constraint organizations_unit_rate_baisa_check CHECK ((unit_rate_baisa >= 0));
alter table public.org_products add constraint org_products_archived_quantity_check CHECK ((archived_quantity >= 0));
alter table public.org_products add constraint org_products_billed_quantity_check CHECK ((billed_quantity >= 0));
alter table public.org_products add constraint org_products_cap_baisa_check CHECK ((cap_baisa > 0));
alter table public.org_products add constraint org_products_custom_rate_baisa_check CHECK (((custom_rate_baisa IS NULL) OR (custom_rate_baisa >= 0)));
alter table public.org_products add constraint org_products_discount_reason_required CHECK (((custom_rate_baisa IS NULL) OR ((discount_reason IS NOT NULL) AND (btrim(discount_reason) <> ''::text))));
alter table public.org_products add constraint org_products_earning_quantity_check CHECK (((earning_quantity IS NULL) OR (earning_quantity >= 0)));
alter table public.org_products add constraint org_products_floor_baisa_check CHECK ((floor_baisa >= 0));
alter table public.org_products add constraint org_products_floor_within_cap CHECK ((floor_baisa <= cap_baisa));
alter table public.org_products add constraint org_products_ramp_up_complete CHECK (((ramp_up_months = 0) OR ((ramp_up_started_at IS NOT NULL) AND (ramp_up_ends_at IS NOT NULL) AND (ramp_up_ends_at >= ramp_up_started_at) AND (ramp_up_reason IS NOT NULL) AND (btrim(ramp_up_reason) <> ''::text))));
alter table public.org_products add constraint org_products_ramp_up_months_check CHECK (((ramp_up_months >= 0) AND (ramp_up_months <= 6)));
alter table public.org_products add constraint org_products_ramp_up_reason_check CHECK (((ramp_up_reason IS NULL) OR (char_length(ramp_up_reason) <= 500)));
alter table public.org_products add constraint org_products_unit_rate_baisa_check CHECK ((unit_rate_baisa >= 0));
alter table public.admin_notifications add constraint admin_notifications_kind_check CHECK ((kind = ANY (ARRAY['affiliate_signup'::text, 'referral_signup'::text, 'referral_converted'::text, 'commission_eligible'::text, 'affiliate_suspicious'::text, 'payout_recorded'::text, 'prospect_new'::text])));
alter table public.prospects add constraint prospects_interest_check CHECK (((interest IS NULL) OR (interest = ANY (ARRAY['rental'::text, 'sales'::text, 'both'::text]))));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_active_units_check CHECK (((active_units IS NULL) OR (active_units >= 0)));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_archived_units_check CHECK (((archived_units IS NULL) OR (archived_units >= 0)));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_bracket_rate_baisa_check CHECK (((bracket_rate_baisa IS NULL) OR (bracket_rate_baisa >= 0)));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_cap_baisa_check CHECK (((cap_baisa IS NULL) OR (cap_baisa >= 0)));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_earning_units_check CHECK (((earning_units IS NULL) OR (earning_units >= 0)));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_floor_baisa_check CHECK (((floor_baisa IS NULL) OR (floor_baisa >= 0)));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_line_kind_check CHECK ((line_kind = ANY (ARRAY['subscription'::text, 'restored'::text, 'midterm'::text])));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_monthly_subtotal_baisa_check CHECK (((monthly_subtotal_baisa IS NULL) OR (monthly_subtotal_baisa >= 0)));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_paid_months_check CHECK (((paid_months IS NULL) OR (paid_months > 0)));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_ramp_up_saving_baisa_check CHECK (((ramp_up_saving_baisa IS NULL) OR (ramp_up_saving_baisa >= 0)));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_rate_source_check CHECK (((rate_source IS NULL) OR (rate_source = ANY (ARRAY['bracket'::text, 'custom'::text]))));
alter table public.subscription_invoice_lines add constraint subscription_invoice_lines_total_active_units_check CHECK (((total_active_units IS NULL) OR (total_active_units >= 0)));
alter table public.unit_count_snapshots add constraint unit_count_snapshots_org_id_fkey FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;
alter table public.unit_archive_events add constraint unit_archive_events_actor_fkey FOREIGN KEY (actor) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table public.unit_archive_events add constraint unit_archive_events_org_id_fkey FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;
alter table public.unit_archive_events add constraint unit_archive_events_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE;
alter table public.sign_in_events add constraint sign_in_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
alter table public.subscription_adjustments add constraint subscription_adjustments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES subscription_invoices(id) ON DELETE SET NULL;
alter table public.subscription_adjustments add constraint subscription_adjustments_org_id_fkey FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;
alter table public.subscription_adjustments add constraint subscription_adjustments_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE SET NULL;
alter table public.account_flag_reviews add constraint account_flag_reviews_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table public.account_flag_reviews add constraint account_flag_reviews_subject_org_id_fkey FOREIGN KEY (subject_org_id) REFERENCES organizations(id) ON DELETE CASCADE;
alter table public.org_products add constraint org_products_ramp_up_granted_by_fkey FOREIGN KEY (ramp_up_granted_by) REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX unit_count_snapshots_counted_at_idx ON public.unit_count_snapshots USING btree (counted_at);
CREATE INDEX unit_count_snapshots_org_counted_idx ON public.unit_count_snapshots USING btree (org_id, counted_at DESC);
CREATE INDEX unit_archive_events_org_time_idx ON public.unit_archive_events USING btree (org_id, created_at DESC);
CREATE INDEX unit_archive_events_unit_idx ON public.unit_archive_events USING btree (unit_id, created_at DESC);
CREATE INDEX sign_in_events_user_time_idx ON public.sign_in_events USING btree (user_id, signed_in_at DESC);
CREATE INDEX subscription_adjustments_org_pending_idx ON public.subscription_adjustments USING btree (org_id) WHERE (invoice_id IS NULL);
CREATE INDEX subscription_adjustments_invoice_idx ON public.subscription_adjustments USING btree (invoice_id);

-- ── functions 0071 created ──────────────────────────────────────────────────

drop function if exists app.plan_price_baisa(p_plan text, p_cycle billing_cycle);
drop function if exists app.org_products_price();
drop function if exists app.subscription_price_baisa(p_op org_products, p_on date);
drop function if exists app.subscription_mrr_baisa(p_op org_products, p_on date);
drop function if exists public.provision_subscription(p_request_id uuid, p_slug text, p_name_en text, p_name_ar text, p_owner_email text, p_plan text, p_cycle billing_cycle, p_language language_code, p_payment_reference text, p_trial boolean);
drop function if exists public.admin_extend_trial(p_org_id uuid, p_days integer, p_reason text);
drop function if exists public.admin_set_decision_call(p_org_id uuid, p_on date);
drop function if exists public.admin_set_plan(p_org_id uuid, p_plan text, p_cycle billing_cycle, p_both_modules boolean, p_reason text);
drop function if exists public.admin_set_custom_price(p_org_id uuid, p_price_baisa bigint, p_reason text);
drop function if exists public.admin_business_summary(p_now timestamp with time zone);
drop function if exists app.unit_archive_blocker(p_unit_id uuid);
drop function if exists public.admin_metrics_summary();
drop function if exists public.admin_revenue_summary();

-- ── functions as 0070 left them ─────────────────────────────────────────────

set check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.guard_organization_platform_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  -- hostname resolution at itself; the rest is Lucent's revenue. is_demo joined
  -- in 0043 and demo_sandbox in 0046: whether a workspace counts as a client,
  -- and whether it is a visitor's throwaway copy, are Lucent's calls.
  if (new.slug, new.custom_domain,
      new.subscription_status, new.billing_cycle, new.billed_units,
      new.unit_rate_baisa, new.trial_ends_at, new.current_period_start,
      new.current_period_end, new.grace_period_ends_at, new.is_demo,
      new.demo_sandbox)
     is distinct from
     (old.slug, old.custom_domain,
      old.subscription_status, old.billing_cycle, old.billed_units,
      old.unit_rate_baisa, old.trial_ends_at, old.current_period_start,
      old.current_period_end, old.grace_period_ends_at, old.is_demo,
      old.demo_sandbox) then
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

  -- The cancellation trio moves only through request_subscription_cancellation()
  -- and resume_subscription(), which set this flag after proving the caller is
  -- the org owner — the same one-narrow-door shape as the currency exemption
  -- above, and no wider.
  if (new.cancel_at_period_end, new.cancellation_requested_at, new.cancellation_reason)
     is distinct from
     (old.cancel_at_period_end, old.cancellation_requested_at, old.cancellation_reason)
     and coalesce(current_setting('app.cancellation_change', true), '') <> 'on' then
    raise exception 'cancellation moves through its own RPCs, not by a direct update'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end
$function$;
revoke all on function public.guard_organization_platform_columns() from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app.can_read_audit_entity(p_entity_type text, p_row jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
    when p_entity_type in (
      'owners', 'tenants', 'buildings', 'building_owners', 'units', 'contracts',
      'cheques', 'rent_charges', 'payments', 'expenses', 'utility_bills',
      'maintenance_requests', 'documents'
    ) then app.has_product_role('property', 'manager')

    -- Gateway credentials, the events that gateway sends, and Lucent's own
    -- billing are the owner's surface on the base tables (§8.5.1, §2), and a
    -- copy of the row is still the row.
    when p_entity_type in (
      'payment_gateway_connections', 'payment_webhook_events',
      'subscription_invoices', 'subscription_invoice_lines',
      'unit_count_snapshots'
    ) then app.has_org_role('owner')

    -- The row-dependent ladders, each delegating to the same helper its base
    -- table's SELECT policy calls.
    when p_entity_type = 'invitations' then
      p_row is not null
      and app.can_reach_invitation(
            (p_row ->> 'role')::public.invitation_role,
            (p_row ->> 'product')::public.product
          )

    when p_entity_type = 'user_product_roles' then
      p_row is not null
      and app.can_read_product_roles((p_row ->> 'product')::public.product)

    -- ── where the trail is NARROWER than the base table, deliberately ────────
    --
    -- Two of these base tables hand a row to its own SUBJECT and to nobody else
    -- below the manager rung: user_product_roles_self_select gives you sight of
    -- your own role, notifications_self_select gives you your own notifications.
    -- Read as "exactly the actors who may read the row", that would put a slice
    -- of audit_log in front of every member of the office — and it did: with the
    -- subject admitted, a property STAFF member read the audit row of their own
    -- role grant, and a user whose one role was ('gym', 'owner') on a product the
    -- office has not bought — who ranks as nothing, holds no credential anywhere,
    -- and is the subject of the whole cross-product suite — read one out of
    -- audit_log. Both are surfaces the role ladder has asserted closed since
    -- round 1.
    --
    -- The rule this function enforces is a CEILING, not an equality: an audit row
    -- may never be readable by somebody the witnessed row is not. Narrower is
    -- always safe, and it is right here — audit_log is §14 rule 6's record of
    -- what the OFFICE did, held for the office to inspect and to prove things
    -- with. It is not a per-person feed, and nobody loses anything they need:
    -- the current row is still theirs to read on the base table.
    --
    -- So user_product_roles above stops at app.can_read_product_roles(), which
    -- is that product's managers and the org owner, and notifications is closed
    -- outright rather than left to fall through to the org-manager branch below,
    -- which is what it used to do (R6-3). It carries no trigger today; the entry
    -- is here so that adding one is not the day this reopens.
    when p_entity_type = 'notifications' then false

    -- Shared across products (§4): the organisation, its people and its
    -- settings. 'organization' is what app.begin_support_session records.
    when p_entity_type in (
      'organization', 'organizations', 'org_settings', 'org_products', 'users'
    ) then app.has_org_role('manager')

    else false
  end
$function$;
revoke all on function app.can_read_audit_entity(p_entity_type text, p_row jsonb) from public, anon, authenticated, service_role;
grant execute on function app.can_read_audit_entity(p_entity_type text, p_row jsonb) to authenticated;
grant execute on function app.can_read_audit_entity(p_entity_type text, p_row jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.admin_metrics_summary()
 RETURNS TABLE(mrr_baisa bigint, arr_baisa bigint, units_under_management bigint, orgs_total bigint, orgs_trial bigint, orgs_active bigint, orgs_past_due bigint, orgs_read_only bigint, orgs_cancelled bigint, churn_rate_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  with money as (
    -- The money reconciles with invoicing BY CONSTRUCTION: it reads the very
    -- org_products rows generate_subscription_invoice() bills, at the SAME
    -- per-unit-per-MONTH rate app.subscription_unit_rate_baisa() charges (650
    -- monthly, 542 annual), so the dashboard MRR cannot drift from what is
    -- actually invoiced. An annual line contributes its monthly rate to MRR and
    -- 12× that to ARR — exactly the 12-months-upfront the invoice draws. "Active"
    -- is every product still owed on: active / past_due / read_only (a read-only
    -- org is unpaid, not unbilled). Never reads organizations.billed_units.
    -- Excluding demo workspaces (0043): a showroom's units are not revenue. The
    -- organisation filter is what retires a leaver, fleet's wording exactly:
    -- cancel_subscription() flips subscription_status and never touches
    -- org_products, so without it a cancelled org's still-'active' product row
    -- would sit in MRR forever.
    select
      -- 0064: each subscription's month from the meter (rate or negotiated
      -- rate, floor, cap), an annual term's two free months spread over the
      -- year — so MRR is what actually arrives, not units × a list rate.
      coalesce(sum(app.product_mrr_baisa(op, current_date)), 0) as mrr,
      -- Units under management is a PROPERTY concept, so it sums billed_quantity
      -- over the 'property' product only — the same basis admin_units_growth
      -- reconciles to through the unit_count_snapshots it reads.
      coalesce(sum(op.billed_quantity::bigint)
                 filter (where op.product = 'property'), 0)                  as units
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.status in ('active', 'past_due', 'read_only')
       and not o.is_demo
       and o.subscription_status <> 'cancelled'
  ),
  orgs as (
    -- Excluding demo workspaces (0043) — from EVERY count, so the churn
    -- denominator moves with the total: a demo that can never cancel was
    -- diluting the rate.
    select
      count(*)                                                            as total,
      count(*) filter (where subscription_status = 'trial')              as t_trial,
      count(*) filter (where subscription_status = 'active')             as t_active,
      count(*) filter (where subscription_status = 'past_due')           as t_past_due,
      count(*) filter (where subscription_status = 'read_only')          as t_read_only,
      count(*) filter (where subscription_status = 'cancelled')          as t_cancelled
    from public.organizations o
    where not o.is_demo
  )
  -- sum() over bigint returns numeric, so the money/unit totals are cast back to
  -- bigint to match the declared result type; the counts are already bigint.
  select
    money.mrr::bigint,
    (money.mrr * 12)::bigint,
    money.units::bigint,
    orgs.total,
    orgs.t_trial,
    orgs.t_active,
    orgs.t_past_due,
    orgs.t_read_only,
    orgs.t_cancelled,
    case when orgs.total = 0 then 0::numeric
         else round(orgs.t_cancelled::numeric * 100 / orgs.total, 2) end
  from money, orgs;
end
$function$;
revoke all on function public.admin_metrics_summary() from public, anon, authenticated, service_role;
grant execute on function public.admin_metrics_summary() to authenticated;
grant execute on function public.admin_metrics_summary() to service_role;

CREATE OR REPLACE FUNCTION public.admin_units_growth(p_months integer DEFAULT 12)
 RETURNS TABLE(bucket_month date, units bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  with latest as (
    select distinct on (s.org_id, date_trunc('month', s.counted_at at time zone 'Asia/Muscat'))
           s.org_id,
           date_trunc('month', s.counted_at at time zone 'Asia/Muscat')::date as m,
           s.unit_count
      from public.unit_count_snapshots s
      join public.organizations o on o.id = s.org_id
     where s.counted_at >= (date_trunc('month', now() at time zone 'Asia/Muscat')
                            - make_interval(months => greatest(p_months, 1) - 1)) at time zone 'Asia/Muscat'
       and not o.is_demo
     order by s.org_id, date_trunc('month', s.counted_at at time zone 'Asia/Muscat'), s.counted_at desc
  )
  select m, sum(unit_count)::bigint
    from latest
   group by m
   order by m;
end
$function$;
revoke all on function public.admin_units_growth(p_months integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_units_growth(p_months integer) to authenticated;
grant execute on function public.admin_units_growth(p_months integer) to service_role;

CREATE OR REPLACE FUNCTION public.admin_set_product_status(p_org_id uuid, p_product product, p_status subscription_status, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_admin uuid := auth.uid();
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  if not app.session_is_aal2() then
    raise exception 'two-factor authentication required' using errcode = 'insufficient_privilege';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a product-status change needs a stated reason' using errcode = 'check_violation';
  end if;

  update public.org_products
     set status = p_status,
         activated_at = case
                          when p_status in ('active', 'trial') and activated_at is null then now()
                          else activated_at
                        end,
         cancelled_at = case when p_status = 'cancelled' then now() else null end
   where org_id = p_org_id
     and product = p_product;
  if not found then
    raise exception 'organisation % has no % product row', p_org_id, p_product
      using errcode = 'foreign_key_violation';
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'platform_product_status_set', 'organization', p_org_id,
    jsonb_build_object('product', p_product, 'status', p_status, 'reason', btrim(p_reason)),
    app.request_ip(), app.request_user_agent()
  );
end
$function$;
revoke all on function public.admin_set_product_status(p_org_id uuid, p_product product, p_status subscription_status, p_reason text) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_product_status(p_org_id uuid, p_product product, p_status subscription_status, p_reason text) to authenticated;
grant execute on function public.admin_set_product_status(p_org_id uuid, p_product product, p_status subscription_status, p_reason text) to service_role;

CREATE OR REPLACE FUNCTION app.subscription_unit_rate_baisa(p_cycle billing_cycle)
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select 950::bigint
$function$;
revoke all on function app.subscription_unit_rate_baisa(p_cycle billing_cycle) from public, anon, authenticated, service_role;
grant execute on function app.subscription_unit_rate_baisa(p_cycle billing_cycle) to authenticated;
grant execute on function app.subscription_unit_rate_baisa(p_cycle billing_cycle) to service_role;

CREATE OR REPLACE FUNCTION app.subscription_line_baisa(p_units integer, p_cycle billing_cycle)
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select app.subscription_month_baisa(
           p_units,
           app.subscription_bracket_rate_baisa(p_units),
           app.subscription_floor_baisa('monthly'),
           app.subscription_cap_baisa('monthly')
         ) * app.subscription_paid_months(p_cycle)
$function$;
revoke all on function app.subscription_line_baisa(p_units integer, p_cycle billing_cycle) from public, anon, authenticated, service_role;
grant execute on function app.subscription_line_baisa(p_units integer, p_cycle billing_cycle) to authenticated;
grant execute on function app.subscription_line_baisa(p_units integer, p_cycle billing_cycle) to service_role;

CREATE OR REPLACE FUNCTION app.midterm_is_billable(p_added_units integer, p_prorated_baisa bigint)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(p_prorated_baisa, 0) > 20000
$function$;
revoke all on function app.midterm_is_billable(p_added_units integer, p_prorated_baisa bigint) from public, anon, authenticated, service_role;
grant execute on function app.midterm_is_billable(p_added_units integer, p_prorated_baisa bigint) to authenticated;
grant execute on function app.midterm_is_billable(p_added_units integer, p_prorated_baisa bigint) to service_role;

CREATE OR REPLACE FUNCTION public.take_unit_snapshot(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_inserted integer;
begin
  if not app.is_billing_caller() then
    raise exception 'unit snapshots are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  insert into public.unit_count_snapshots
    (org_id, counted_at, unit_count, archived_count, earning_count, note)
  select o.id, p_now, coalesce(u.active, 0), coalesce(u.archived, 0),
         coalesce(u.earning, 0), 'monthly'
    from public.organizations o
    left join (
      select org_id,
             count(*) filter (where archived_at is null)::integer     as active,
             count(*) filter (where archived_at is not null)::integer as archived,
             count(*) filter (where archived_at is null
                                and app.unit_is_earning(id))::integer as earning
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
$function$;
revoke all on function public.take_unit_snapshot(p_now timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.take_unit_snapshot(p_now timestamp with time zone) to authenticated;
grant execute on function public.take_unit_snapshot(p_now timestamp with time zone) to service_role;

CREATE OR REPLACE FUNCTION public.run_billing_grace_sweep(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_admin uuid := auth.uid();
  v_count integer := 0;
  r       record;
begin
  if not app.is_billing_caller() then
    raise exception 'the grace sweep is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    update public.organizations
       set subscription_status = 'read_only'
     where subscription_status = 'past_due'
       and grace_period_ends_at is not null
       and grace_period_ends_at <= p_now
    returning id
  loop
    v_count := v_count + 1;
    insert into public.audit_log
      (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
    values (
      r.id, v_admin, 'subscription_read_only', 'organization', r.id,
      jsonb_build_object('reason', 'grace_period_elapsed'),
      app.request_ip(), app.request_user_agent()
    );
  end loop;

  return v_count;
end
$function$;
revoke all on function public.run_billing_grace_sweep(p_now timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.run_billing_grace_sweep(p_now timestamp with time zone) to authenticated;
grant execute on function public.run_billing_grace_sweep(p_now timestamp with time zone) to service_role;

CREATE OR REPLACE FUNCTION public.cancel_subscription(p_org_id uuid, p_reason text, p_now timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_admin        uuid := auth.uid();
  v_created      timestamptz;
  v_access_until timestamptz;
  v_refund       boolean;
  v_retain_until timestamptz := p_now + interval '90 days';
  v_result       jsonb;
begin
  if not app.is_billing_caller() then
    raise exception 'cancellation is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a cancellation needs a stated reason' using errcode = 'check_violation';
  end if;

  select created_at, current_period_end
    into v_created, v_access_until
    from public.organizations
   where id = p_org_id;
  if not found then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  -- Full refund if cancelled inside the first 30 days of the subscription (§11).
  v_refund := (p_now - v_created) <= interval '30 days';

  update public.organizations
     set subscription_status = 'cancelled'
   where id = p_org_id;

  v_result := jsonb_build_object(
    'reason',        btrim(p_reason),
    'refund_due',    v_refund,
    'access_until',  v_access_until,
    'retain_until',  v_retain_until
  );

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, v_admin, 'subscription_cancelled', 'organization', p_org_id,
    v_result, app.request_ip(), app.request_user_agent()
  );

  return v_result;
end
$function$;
revoke all on function public.cancel_subscription(p_org_id uuid, p_reason text, p_now timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.cancel_subscription(p_org_id uuid, p_reason text, p_now timestamp with time zone) to authenticated;
grant execute on function public.cancel_subscription(p_org_id uuid, p_reason text, p_now timestamp with time zone) to service_role;

CREATE OR REPLACE FUNCTION app.annual_unit_year_baisa()
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select app.subscription_unit_rate_baisa('monthly') * 10  -- pay for 10 months → 6500
$function$;
revoke all on function app.annual_unit_year_baisa() from public, anon, authenticated, service_role;
grant execute on function app.annual_unit_year_baisa() to authenticated;
grant execute on function app.annual_unit_year_baisa() to service_role;

CREATE OR REPLACE FUNCTION app.generate_subscription_invoice_core(p_org_id uuid, p_period_start date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_invoice_id  uuid;
  v_subtotal    bigint := 0;
  v_credit      bigint := 0;
  v_period_end  date := p_period_start;
  v_has_line    boolean := false;
  r             record;
begin
  -- The two doors, and no third (0041's guard, unchanged).
  if not (
    coalesce(app.is_billing_caller(), false)
    or coalesce(app.current_org_id() = p_org_id and app.has_org_role('owner'), false)
  ) then
    raise exception 'invoice generation is a billing job or the org owner''s own renewal'
      using errcode = 'insufficient_privilege';
  end if;

  if not exists (select 1 from public.organizations where id = p_org_id) then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  select id into v_invoice_id
    from public.subscription_invoices
   where org_id = p_org_id
     and period_start = p_period_start
     and status <> 'void'
   limit 1;
  if v_invoice_id is not null then
    return v_invoice_id;
  end if;

  -- THE COUNT DECIDES THE QUANTITIES (0051), the earning count with them (0066).
  update public.org_products op
     set billed_quantity   = s.unit_count,
         archived_quantity = s.archived_count,
         earning_quantity  = s.earning_count
    from (
      select distinct on (org_id) org_id, counted_at, unit_count, archived_count, earning_count
        from public.unit_count_snapshots
       where org_id = p_org_id
         and counted_at <= now()
       order by org_id, counted_at desc
    ) s
   where op.org_id = p_org_id
     and op.status = 'active'
     and s.counted_at >= coalesce(op.activated_at, '-infinity'::timestamptz)
     and (op.billed_quantity, op.archived_quantity, op.earning_quantity)
         is distinct from (s.unit_count, s.archived_count, s.earning_count);

  -- One line per active product, with its whole working. A MONTHLY ramp bills
  -- the earning count (never more than the full count would cost); an annual
  -- term is billed whole and its ramp saving credited at the renewal.
  for r in
    select x.*,
           x.billed::bigint * x.rate                                         as subtotal,
           app.subscription_month_baisa(x.billed, x.rate, x.floor_b, x.cap_b) as month_amount
      from (
        select y.*,
               app.product_rate_baisa(y.op, y.billed, p_period_start)        as rate,
               app.product_ladder_rate_baisa(y.op, y.billed)                 as bracket,
               app.custom_rate_applies((y.op).custom_rate_baisa, (y.op).custom_rate_until,
                                       p_period_start)                      as custom,
               app.product_month_baisa(y.op, y.total, p_period_start)        as full_month
          from (
            select op                                                         as op,
                   op.product,
                   op.billing_cycle,
                   op.billed_quantity                                         as total,
                   op.archived_quantity                                       as archived,
                   op.floor_baisa                                             as floor_b,
                   op.cap_baisa                                               as cap_b,
                   app.subscription_paid_months(op.billing_cycle)             as paid,
                   app.subscription_cycle_months(op.billing_cycle)            as months,
                   (op.billing_cycle = 'monthly'
                      and app.ramp_applies(op, p_period_start))               as ramp,
                   case
                     when op.billing_cycle = 'monthly' and app.ramp_applies(op, p_period_start)
                          and app.product_month_baisa(
                                op, least(coalesce(op.earning_quantity, op.billed_quantity),
                                          op.billed_quantity), p_period_start)
                              < app.product_month_baisa(op, op.billed_quantity, p_period_start)
                       then least(coalesce(op.earning_quantity, op.billed_quantity), op.billed_quantity)
                     else op.billed_quantity
                   end                                                        as billed,
                   (select max(s.counted_at)
                      from public.unit_count_snapshots s
                     where s.org_id = op.org_id
                       and s.counted_at <= now()
                       and s.counted_at >= coalesce(op.activated_at, '-infinity'::timestamptz)
                   )                                                          as counted_at
              from public.org_products op
             where op.org_id = p_org_id
               and op.status = 'active'
          ) y
      ) x
     order by x.product
  loop
    if not v_has_line then
      insert into public.subscription_invoices
        (org_id, period_start, period_end, subtotal_baisa, discount_baisa,
         tax_baisa, total_baisa, status, issued_at, due_at)
      values
        (p_org_id, p_period_start, p_period_start + 1, 0, 0,
         0, 0, 'sent', now(), p_period_start::timestamptz)
      returning id into v_invoice_id;
      v_has_line := true;
    end if;

    v_subtotal := v_subtotal + r.month_amount * r.paid;
    v_period_end := greatest(v_period_end, (p_period_start + make_interval(months => r.months))::date);

    insert into public.subscription_invoice_lines
      (org_id, invoice_id, product, quantity, unit_rate_baisa,
       period_start, period_end, amount_baisa, tax_baisa, description,
       line_kind, active_units, archived_units, counted_at, bracket_rate_baisa,
       rate_source, monthly_subtotal_baisa, floor_baisa, cap_baisa,
       floor_applied, cap_applied, paid_months,
       ramp_up_active, earning_units, total_active_units, ramp_up_saving_baisa)
    values
      (p_org_id, v_invoice_id, r.product, r.billed, r.rate,
       p_period_start, (p_period_start + make_interval(months => r.months))::date,
       r.month_amount * r.paid, 0,
       'Lucent ' || initcap(r.product::text)
         || ' - ' || r.billed
         || case when r.ramp and r.billed < r.total
                 then ' earning units of ' || r.total || ' active' else ' active units' end
         || ' × ' || r.rate || ' baisa/mo'
         || case when r.archived > 0
                 then ' · ' || r.archived || ' archived units free' else '' end
         || case when r.months > 1
                 then ' × ' || r.paid || ' months paid for ' || r.months else '' end
         || case when r.subtotal < r.floor_b
                 then ' (monthly minimum applied: ' || to_char(r.floor_b / 1000.0, 'FM999999990.000') || ' OMR)'
                 when r.subtotal > r.cap_b
                 then ' (monthly maximum applied: ' || to_char(r.cap_b / 1000.0, 'FM999999990.000') || ' OMR)'
                 else '' end
         || case when r.ramp
                 then ' · ramp-up offer, saving '
                      || to_char(greatest(r.full_month - r.month_amount, 0) / 1000.0, 'FM999999990.000') || ' OMR'
                 else '' end,
       'subscription', r.total, r.archived, r.counted_at, r.bracket,
       case when r.custom then 'custom' else 'bracket' end,
       r.subtotal, r.floor_b, r.cap_b,
       r.subtotal < r.floor_b, r.subtotal > r.cap_b, r.paid,
       r.ramp,
       case when r.ramp then r.billed end,
       case when r.ramp then r.total end,
       case when r.ramp then greatest(r.full_month - r.month_amount, 0) end);
  end loop;

  if not v_has_line then
    return null;  -- nothing active to bill
  end if;

  -- Money owed since the last invoice rides on this one (restored units, an
  -- annual addition); an annual ramp's saving comes off it.
  for r in
    select a.*
      from public.subscription_adjustments a
     where a.org_id = p_org_id
       and a.invoice_id is null
     order by a.created_at
  loop
    if r.kind = 'ramp_credit' then
      v_credit := v_credit + r.amount_baisa;
    elsif r.amount_baisa > 0 then
      insert into public.subscription_invoice_lines
        (org_id, invoice_id, product, quantity, unit_rate_baisa,
         period_start, period_end, amount_baisa, tax_baisa, description, line_kind)
      values
        (p_org_id, v_invoice_id, 'property', r.units, r.rate_baisa,
         r.period_from, r.period_to, r.amount_baisa, 0,
         case r.kind
           when 'restored' then 'Restored from the archive mid-month: ' || r.units
                                || ' unit(s), ' || r.period_from || ' to ' || r.period_to || ' (pro rata)'
           else 'Units added mid-term: ' || r.units || ' unit(s), '
                || r.period_from || ' to ' || r.period_to
         end,
         r.kind);
      v_subtotal := v_subtotal + r.amount_baisa;
    end if;
    update public.subscription_adjustments
       set invoice_id = v_invoice_id, updated_at = now()
     where id = r.id;
  end loop;

  v_credit := least(v_credit, v_subtotal);
  update public.subscription_invoices
     set period_end     = v_period_end,
         subtotal_baisa = v_subtotal,
         discount_baisa = v_credit,
         total_baisa    = v_subtotal - v_credit
   where id = v_invoice_id;

  return v_invoice_id;
end
$function$;
revoke all on function app.generate_subscription_invoice_core(p_org_id uuid, p_period_start date) from public, anon, authenticated, service_role;
grant execute on function app.generate_subscription_invoice_core(p_org_id uuid, p_period_start date) to service_role;

CREATE OR REPLACE FUNCTION public.provision_subscription(p_request_id uuid, p_slug text, p_name_en text, p_name_ar text, p_owner_email text, p_units integer, p_cycle billing_cycle, p_language language_code, p_payment_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_admin   uuid := auth.uid();
  v_req     public.checkout_requests;
  v_avail   jsonb;
  v_slug    text := lower(btrim(coalesce(p_slug, '')));
  v_email   text := lower(btrim(coalesce(p_owner_email, '')));
  v_org     uuid;
  v_end     timestamptz;
  v_invoice uuid;
  v_token   text;
begin
  if not app.is_billing_caller() then
    raise exception 'provisioning is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  -- The request row first, locked: the idempotency anchor for a retried
  -- payment webhook. Two concurrent retries serialise here and the second one
  -- sees 'provisioned'.
  select * into v_req
    from public.checkout_requests
   where id = p_request_id
     for update;
  if v_req.id is null then
    raise exception 'no such checkout request %', p_request_id
      using errcode = 'foreign_key_violation';
  end if;

  if v_req.status = 'provisioned' and v_req.provisioned_org_id is not null then
    return jsonb_build_object(
      'org_id', v_req.provisioned_org_id, 'invite_token', null, 'already', true
    );
  end if;

  if v_req.status = 'dismissed' then
    raise exception 'checkout request % was dismissed; it is not provisionable', p_request_id
      using errcode = 'check_violation';
  end if;

  if p_units is null or p_units <= 0 then
    raise exception 'a subscription needs a positive unit count'
      using errcode = 'check_violation';
  end if;
  if v_email = '' then
    raise exception 'a subscription needs the owner email that will redeem the invitation'
      using errcode = 'check_violation';
  end if;

  -- Format and reserved re-checked in SQL — the checkout form's own check ran
  -- in a browser and proves nothing here. 'taken' can still race between this
  -- probe and the insert, so the unique index stays the arbiter below.
  v_avail := public.subdomain_is_available(v_slug);
  if not (v_avail ->> 'available')::boolean then
    raise exception 'subdomain % is not available (%)', v_slug, v_avail ->> 'reason'
      using errcode = case when v_avail ->> 'reason' = 'taken'
                           then 'unique_violation' else 'check_violation' end;
  end if;

  v_end := case p_cycle
             when 'annual' then current_date + interval '12 months'
             else current_date + interval '1 month'
           end;

  begin
    insert into public.organizations
      (name_en, name_ar, slug, default_language,
       subscription_status, billing_cycle, billed_units, unit_rate_baisa,
       current_period_start, current_period_end)
    values
      (btrim(p_name_en), btrim(p_name_ar), v_slug, p_language,
       'active', p_cycle, p_units, 950,
       current_date, v_end)
    returning id into v_org;
  exception when unique_violation then
    raise exception 'subdomain % was claimed while this request was being provisioned', v_slug
      using errcode = 'unique_violation';
  end;

  insert into public.org_settings (org_id) values (v_org)
    on conflict (org_id) do nothing;

  insert into public.org_products
    (org_id, product, status, billed_quantity, unit_rate_baisa, billing_cycle,
     activated_at, current_period_start, current_period_end)
  values
    (v_org, 'property', 'active', p_units, 950, p_cycle,
     now(), current_date, v_end);

  -- The first invoice, through the shared core, immediately marked paid: the
  -- money already moved at checkout and p_payment_reference is the gateway's
  -- receipt of that fact.
  v_invoice := app.generate_subscription_invoice_core(v_org, current_date);
  update public.subscription_invoices
     set status            = 'paid',
         paid_at           = now(),
         payment_reference = nullif(btrim(coalesce(p_payment_reference, '')), '')
   where id = v_invoice;

  -- The owner invitation, minted exactly the way create_invitation() mints one
  -- — two gen_random_uuid()s, hyphens stripped (~244 bits, no pgcrypto
  -- dependency), sha256 hex stored, raw token returned once. create_invitation
  -- itself cannot be called here: it reads the org and the inviter from a
  -- session this webhook does not have. invited_by is not named — nobody
  -- invited the owner, the purchase did — and the actor-stamp trigger leaves it
  -- null for a non-client caller. Fourteen days, per the contract: onboarding
  -- email delays should not strand a paying customer over a weekend.
  v_token := replace(gen_random_uuid()::text, '-', '')
          || replace(gen_random_uuid()::text, '-', '');

  insert into public.invitations (org_id, email, role, token_hash, expires_at)
  values (
    v_org,
    v_email,
    'owner',
    encode(sha256(convert_to(v_token, 'utf8')), 'hex'),
    now() + interval '14 days'
  );

  update public.checkout_requests
     set status             = 'provisioned',
         provisioned_org_id = v_org,
         processed_at       = now()
   where id = p_request_id;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    v_org, v_admin, 'subscription_provisioned', 'organization', v_org,
    jsonb_build_object(
      'request_id', p_request_id,
      'slug', v_slug,
      'units', p_units,
      'cycle', p_cycle,
      'owner_email', v_email,
      'invoice_id', v_invoice,
      'payment_reference', nullif(btrim(coalesce(p_payment_reference, '')), '')
    ),
    app.request_ip(), app.request_user_agent()
  );

  return jsonb_build_object('org_id', v_org, 'invite_token', v_token, 'already', false);
end
$function$;
revoke all on function public.provision_subscription(p_request_id uuid, p_slug text, p_name_en text, p_name_ar text, p_owner_email text, p_units integer, p_cycle billing_cycle, p_language language_code, p_payment_reference text) from public, anon, authenticated, service_role;
grant execute on function public.provision_subscription(p_request_id uuid, p_slug text, p_name_en text, p_name_ar text, p_owner_email text, p_units integer, p_cycle billing_cycle, p_language language_code, p_payment_reference text) to authenticated;
grant execute on function public.provision_subscription(p_request_id uuid, p_slug text, p_name_en text, p_name_ar text, p_owner_email text, p_units integer, p_cycle billing_cycle, p_language language_code, p_payment_reference text) to service_role;

CREATE OR REPLACE FUNCTION public.mark_subscription_invoice_paid(p_invoice_id uuid, p_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_admin   uuid := auth.uid();
  v_inv     public.subscription_invoices;
  v_org_end timestamptz;
  v_renewed boolean := false;
begin
  if not app.is_billing_caller() then
    raise exception 'invoice settlement is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_inv
    from public.subscription_invoices
   where id = p_invoice_id
     for update;
  if v_inv.id is null then
    raise exception 'no such invoice %', p_invoice_id using errcode = 'foreign_key_violation';
  end if;

  if v_inv.status = 'paid' then
    return jsonb_build_object('invoice_id', v_inv.id, 'already', true, 'renewed', false);
  end if;
  if v_inv.status = 'void' then
    raise exception 'invoice % is void; a payment against it needs a human, not a status flip',
      p_invoice_id using errcode = 'check_violation';
  end if;

  update public.subscription_invoices
     set status            = 'paid',
         paid_at           = now(),
         payment_reference = coalesce(nullif(btrim(coalesce(p_reference, '')), ''),
                                      payment_reference)
   where id = v_inv.id;

  select current_period_end into v_org_end
    from public.organizations
   where id = v_inv.org_id
     for update;

  -- The renewal test. A null current_period_end (an org that never got its
  -- period stamped) also rolls: the paid invoice is then the only statement of
  -- what period the customer holds, and adopting it is strictly better than
  -- leaving the org dateless.
  if v_org_end is null or v_inv.period_start >= v_org_end::date then
    update public.organizations
       set current_period_start = v_inv.period_start,
           current_period_end   = v_inv.period_end,
           subscription_status  = 'active',
           grace_period_ends_at = null
     where id = v_inv.org_id;

    update public.org_products
       set current_period_start = v_inv.period_start,
           current_period_end   = v_inv.period_end,
           status               = 'active'
     where org_id = v_inv.org_id
       and product = 'property';

    v_renewed := true;
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    v_inv.org_id, v_admin, 'subscription_invoice_paid', 'subscription_invoice', v_inv.id,
    jsonb_build_object(
      'reference', nullif(btrim(coalesce(p_reference, '')), ''),
      'renewed', v_renewed,
      'period_start', v_inv.period_start,
      'period_end', v_inv.period_end
    ),
    app.request_ip(), app.request_user_agent()
  );

  return jsonb_build_object('invoice_id', v_inv.id, 'already', false, 'renewed', v_renewed);
end
$function$;
revoke all on function public.mark_subscription_invoice_paid(p_invoice_id uuid, p_reference text) from public, anon, authenticated, service_role;
grant execute on function public.mark_subscription_invoice_paid(p_invoice_id uuid, p_reference text) to authenticated;
grant execute on function public.mark_subscription_invoice_paid(p_invoice_id uuid, p_reference text) to service_role;

CREATE OR REPLACE FUNCTION public.owner_generate_renewal_invoice()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user    uuid := auth.uid();
  v_org_id  uuid := app.current_org_id();
  v_org     public.organizations;
  v_invoice uuid;
begin
  if v_org_id is null or not app.has_org_role('owner') then
    raise exception 'renewal invoicing is the org owner''s alone'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_org
    from public.organizations
   where id = v_org_id
     for update;

  if v_org.cancel_at_period_end then
    raise exception 'a cancellation is pending; resume the subscription before renewing'
      using errcode = 'check_violation';
  end if;
  if v_org.subscription_status not in ('active', 'past_due') then
    raise exception 'a % subscription is renewed through Lucent, not self-service',
      v_org.subscription_status using errcode = 'check_violation';
  end if;
  if v_org.current_period_end is null then
    raise exception 'this organisation has no renewal date to invoice against'
      using errcode = 'check_violation';
  end if;

  v_invoice := app.generate_subscription_invoice_core(v_org_id, v_org.current_period_end::date);

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    v_org_id, v_user, 'subscription_renewal_invoiced', 'subscription_invoice', v_invoice,
    jsonb_build_object('period_start', v_org.current_period_end::date),
    app.request_ip(), app.request_user_agent()
  );

  return jsonb_build_object('invoice_id', v_invoice);
end
$function$;
revoke all on function public.owner_generate_renewal_invoice() from public, anon, authenticated, service_role;
grant execute on function public.owner_generate_renewal_invoice() to authenticated;
grant execute on function public.owner_generate_renewal_invoice() to service_role;

CREATE OR REPLACE FUNCTION public.admin_revenue_summary()
 RETURNS TABLE(collected_month_baisa bigint, due_month_baisa bigint, expected_month_baisa bigint, locked_in_month_baisa bigint, at_risk_month_baisa bigint, monthly_orgs bigint, annual_orgs bigint, monthly_units bigint, annual_units bigint, new_orgs_month bigint, pending_cancellations bigint, cancelled_month bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_month timestamptz := date_trunc('month', now());
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  with collected as (
    -- collected_month: paid subscription invoices whose payment landed this
    -- month. paid_at, not period_start — this is cash movement, not coverage.
    -- The organizations join is the 0043 quarantine: a demo invoice is not
    -- cash.
    select coalesce(sum(si.total_baisa), 0)::bigint as amount
      from public.subscription_invoices si
      join public.organizations o on o.id = si.org_id
     where si.status = 'paid'
       and si.paid_at >= v_month
       and not o.is_demo
  ),
  due as (
    -- due_month: open invoices (sent/overdue) due before next month begins.
    -- No lower bound on purpose — an overdue invoice from March is still
    -- money expected in September. Demo excluded: nobody expects a showroom
    -- to pay.
    select coalesce(sum(si.total_baisa), 0)::bigint as amount
      from public.subscription_invoices si
      join public.organizations o on o.id = si.org_id
     where si.status in ('sent', 'overdue')
       and si.due_at < (v_month + interval '1 month')
       and not o.is_demo
  ),
  locked_annual as (
    -- The prepaid-annual arm of locked_in_month: live annual property terms
    -- at their monthly equivalent, admitted only when a PAID invoice actually
    -- covers today — an annual row whose year was never settled is a promise,
    -- not a lock. The rate comes from app.subscription_unit_rate_baisa so a
    -- re-price moves this number the day it moves the invoices. The
    -- organizations join is 0043's symmetry with collected/due — a demo could
    -- never reach here without a paid invoice, but the exclusion does not
    -- lean on that.
    -- 0064: the term's monthly equivalent from the meter (month × 10 / 12).
    select coalesce(sum(app.product_mrr_baisa(op, current_date)), 0)::bigint as amount
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.billing_cycle = 'annual'
       and op.status in ('active', 'past_due', 'read_only')
       and op.current_period_end > now()
       and not o.is_demo
       and exists (
         select 1
           from public.subscription_invoices si
          where si.org_id = op.org_id
            and si.status = 'paid'
            and si.period_start <= current_date
            and si.period_end > current_date
       )
  ),
  at_risk as (
    -- at_risk_month, per organisation: the same open invoices as due, kept
    -- only when their org FAILS locked_annual's probe — no live annual
    -- property term with a paid invoice covering today. Intersected per org
    -- rather than subtracted as buckets, because the bucket arithmetic let
    -- one org's prepaid year hide another org's unpaid invoice. A subset of
    -- due by construction, so the sum needs no clamp — and the 0043 join
    -- keeps it one: demo invoices left due, and they leave at_risk with it.
    -- The not-exists probe stays PER ORG, untouched.
    select coalesce(sum(si.total_baisa), 0)::bigint as amount
      from public.subscription_invoices si
      join public.organizations o on o.id = si.org_id
     where si.status in ('sent', 'overdue')
       and si.due_at < (v_month + interval '1 month')
       and not o.is_demo
       and not exists (
         select 1
           from public.org_products op
          where op.org_id = si.org_id
            and op.product = 'property'
            and op.billing_cycle = 'annual'
            and op.status in ('active', 'past_due', 'read_only')
            and op.current_period_end > now()
            and exists (
              select 1
                from public.subscription_invoices paid
               where paid.org_id = op.org_id
                 and paid.status = 'paid'
                 and paid.period_start <= current_date
                 and paid.period_end > current_date
            )
       )
  ),
  fleet as (
    -- The billable property fleet by cycle. Same "still owed on" statuses as
    -- 0026's MRR: a read-only org is unpaid, not unbilled — no
    -- current_period_end guard on purpose. The organisations join is what
    -- retires an org: cancel_subscription() flips subscription_status and
    -- never touches org_products, so without it a cancelled org's
    -- still-'active' product row would sit in these counts forever. The same
    -- join now also drops the demo workspace (0043).
    select
      count(distinct op.org_id) filter (where op.billing_cycle = 'monthly') as m_orgs,
      count(distinct op.org_id) filter (where op.billing_cycle = 'annual')  as a_orgs,
      coalesce(sum(op.billed_quantity::bigint)
                 filter (where op.billing_cycle = 'monthly'), 0)            as m_units,
      coalesce(sum(op.billed_quantity::bigint)
                 filter (where op.billing_cycle = 'annual'), 0)             as a_units
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.status in ('active', 'past_due', 'read_only')
       and o.subscription_status <> 'cancelled'
       and not o.is_demo
  ),
  orgs as (
    -- Excluding demo workspaces (0043) from every count: a showroom is never
    -- a new customer, never a pending cancellation, never churn.
    select
      count(*) filter (where o.created_at >= v_month) as new_month,
      count(*) filter (where o.cancel_at_period_end
                         and o.subscription_status <> 'cancelled') as pending,
      -- cancelled_month's single signal, per the definition above: the
      -- cancel_subscription() audit row inside the month, and nothing else —
      -- org_products.cancelled_at is a tidy-up stamp, not a cancellation.
      count(*) filter (
        where o.subscription_status = 'cancelled'
          and exists (
            select 1 from public.audit_log al
             where al.org_id = o.id
               and al.action = 'subscription_cancelled'
               and al.created_at >= v_month
          )
      ) as cancelled
      from public.organizations o
     where not o.is_demo
  )
  -- sum() over bigint returns numeric, so the money/unit totals are cast back
  -- to bigint to match the declared result type, the 0026 precedent.
  select
    collected.amount,
    due.amount,
    (collected.amount + due.amount)::bigint,
    (collected.amount + locked_annual.amount)::bigint,
    at_risk.amount,
    fleet.m_orgs::bigint,
    fleet.a_orgs::bigint,
    fleet.m_units::bigint,
    fleet.a_units::bigint,
    orgs.new_month::bigint,
    orgs.pending::bigint,
    orgs.cancelled::bigint
  from collected, due, locked_annual, at_risk, fleet, orgs;
end
$function$;
revoke all on function public.admin_revenue_summary() from public, anon, authenticated, service_role;
grant execute on function public.admin_revenue_summary() to authenticated;
grant execute on function public.admin_revenue_summary() to service_role;

CREATE OR REPLACE FUNCTION app.subscription_floor_baisa(p_cycle billing_cycle)
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case p_cycle when 'annual' then 150000::bigint else 15000::bigint end
$function$;
revoke all on function app.subscription_floor_baisa(p_cycle billing_cycle) from public, anon, authenticated, service_role;
grant execute on function app.subscription_floor_baisa(p_cycle billing_cycle) to authenticated;
grant execute on function app.subscription_floor_baisa(p_cycle billing_cycle) to service_role;

CREATE OR REPLACE FUNCTION public.demo_clone_organization(p_template uuid, p_org uuid, p_slug text, p_users jsonb, p_personas jsonb, p_expires_at timestamp with time zone, p_entry_secret_hash text, p_ip_hash text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_tpl    public.organizations;
  v_rows   integer := 0;
  v_suffix text := upper(substr(replace(p_org::text, '-', ''), 1, 6));
  v_mapped text := 'exists (select 1 from pg_temp.demo_map mm where mm.old = s.%I)';
  v_token  text := 'encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, ''utf8'')), ''hex'')';
  v_portal text := '(select mm.new from pg_temp.demo_map mm where mm.old = s.portal_user_id)';
  v_table  text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'the demo clone is started by Lucent''s server, not by a client'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_tpl from public.organizations where id = p_template;
  if v_tpl.id is null or not v_tpl.is_demo or v_tpl.demo_sandbox then
    raise exception 'organisation % is not a demo template', p_template
      using errcode = 'check_violation';
  end if;
  if p_org is null or exists (select 1 from public.organizations where id = p_org) then
    raise exception 'the sandbox needs a fresh organisation id' using errcode = 'check_violation';
  end if;
  if coalesce(p_slug, '') !~ '^demo-[a-f0-9]{8,32}$' then
    raise exception 'a sandbox slug reads demo-<hex>' using errcode = 'check_violation';
  end if;
  if p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '1 day' then
    raise exception 'a sandbox lives between now and one day from now' using errcode = 'check_violation';
  end if;
  if coalesce(p_entry_secret_hash, '') !~ '^[a-f0-9]{64}$' then
    raise exception 'the entry secret arrives hashed (sha256 hex)' using errcode = 'check_violation';
  end if;
  if jsonb_typeof(p_users) is distinct from 'object' or p_users = '{}'::jsonb then
    raise exception 'the sandbox needs its users' using errcode = 'check_violation';
  end if;

  perform set_config('lucent.demo_clone', 'on', true);

  create temp table if not exists demo_map (old uuid primary key, new uuid not null) on commit drop;
  truncate pg_temp.demo_map;

  insert into pg_temp.demo_map (old, new) values (p_template, p_org);
  -- Only the users the app minted an auth user for. A users row IS an auth
  -- user (users.id references auth.users), so an unmapped one cannot be copied.
  insert into pg_temp.demo_map (old, new)
    select key::uuid, value::uuid from jsonb_each_text(p_users);

  foreach v_table in array array[
    'org_products', 'user_product_roles', 'owners', 'tenants', 'buildings',
    'building_owners', 'units', 'contracts', 'cheques', 'rent_charges',
    'payments', 'payment_allocations', 'payment_submissions', 'expenses',
    'utility_bills', 'maintenance_requests', 'unit_sale_listings',
    'unit_sale_offers', 'unit_sale_installments', 'documents', 'notifications',
    'invitations', 'share_links', 'saved_views', 'unit_count_snapshots',
    'subscription_invoices', 'subscription_invoice_lines', 'audit_log',
    -- 0057-0062: the unit holdings, the sales side and the developers
    'unit_owners', 'unit_availability_log', 'unit_photos', 'sale_commissions',
    'buyers', 'buyer_activities', 'developers', 'developer_buildings'
  ] loop
    perform app.demo_map_ids(v_table, p_template);
  end loop;

  -- The office itself: a fresh address, no custom domain, marked a sandbox.
  v_rows := v_rows + app.demo_clone_rows('organizations', 'id', p_template, jsonb_build_object(
    'slug', quote_literal(p_slug),
    'custom_domain', 'null',
    'is_demo', 'true',
    'demo_sandbox', 'true'
  ));
  v_rows := v_rows + app.demo_clone_rows('org_settings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('org_products', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('users', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'id'));
  v_rows := v_rows + app.demo_clone_rows('user_product_roles', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'user_id'));
  v_rows := v_rows + app.demo_clone_rows('owners', 'org_id', p_template,
    jsonb_build_object('portal_user_id', v_portal));
  v_rows := v_rows + app.demo_clone_rows('tenants', 'org_id', p_template,
    jsonb_build_object('portal_user_id', v_portal));
  v_rows := v_rows + app.demo_clone_rows('buildings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('building_owners', 'org_id', p_template);
  -- 0062: the developers and the buildings each may see. Their logins are
  -- auth accounts of their own and are never copied, so no developer's
  -- session can resolve into a visitor's copy.
  v_rows := v_rows + app.demo_clone_rows('developers', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('developer_buildings', 'org_id', p_template);
  -- Three references point forward (or at their own table), so they land in a
  -- second pass once every row they could name exists.
  v_rows := v_rows + app.demo_clone_rows('units', 'org_id', p_template,
    jsonb_build_object('sale_listing_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('contracts', 'org_id', p_template,
    jsonb_build_object('renewed_from_contract_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('cheques', 'org_id', p_template,
    jsonb_build_object('replaced_by_cheque_id', 'null'));
  v_rows := v_rows + app.demo_clone_rows('rent_charges', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payments', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payment_allocations', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('payment_submissions', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('expenses', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('utility_bills', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('maintenance_requests', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_listings', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_offers', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_sale_installments', 'org_id', p_template);
  -- 0057/0059/0060: who holds each unit, its photos (the copy shows the
  -- template's files; the bucket's delete policy keys on the caller's own
  -- office folder, so a visitor can never remove them), the availability
  -- record, the commission book, and the buyers with their history.
  v_rows := v_rows + app.demo_clone_rows('unit_owners', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_photos', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('unit_availability_log', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('sale_commissions', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('buyers', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('buyer_activities', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('documents', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('notifications', 'org_id', p_template,
    jsonb_build_object('dedupe_key', 'app.demo_remap_text(s.dedupe_key)'),
    format(v_mapped, 'user_id'));
  -- Tokens are never copied: each gets a fresh random hash, so no link minted
  -- for the template (or for another sandbox) opens anything in this one.
  v_rows := v_rows + app.demo_clone_rows('invitations', 'org_id', p_template,
    jsonb_build_object('token_hash', v_token));
  v_rows := v_rows + app.demo_clone_rows('share_links', 'org_id', p_template,
    jsonb_build_object('token_hash', v_token));
  v_rows := v_rows + app.demo_clone_rows('saved_views', 'org_id', p_template, '{}'::jsonb,
    format(v_mapped, 'user_id'));
  v_rows := v_rows + app.demo_clone_rows('unit_count_snapshots', 'org_id', p_template);
  -- Invoice numbers are unique across ALL of Lucent, so the copy's carry a
  -- suffix naming the sandbox.
  v_rows := v_rows + app.demo_clone_rows('subscription_invoices', 'org_id', p_template,
    jsonb_build_object('invoice_number', format('s.invoice_number || %L', '-D' || v_suffix)));
  v_rows := v_rows + app.demo_clone_rows('subscription_invoice_lines', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('dashboard_org_metrics', 'org_id', p_template, jsonb_build_object(
    'collections_series', 'app.demo_remap_text(s.collections_series::text)::jsonb',
    'occupancy_series', 'app.demo_remap_text(s.occupancy_series::text)::jsonb',
    'income_by_building', 'app.demo_remap_text(s.income_by_building::text)::jsonb',
    'due_week_series', 'app.demo_remap_text(s.due_week_series::text)::jsonb'
  ));
  v_rows := v_rows + app.demo_clone_rows('dashboard_metric_daily', 'org_id', p_template);
  v_rows := v_rows + app.demo_clone_rows('audit_log', 'org_id', p_template);

  -- The second pass: the forward and self references, re-pointed at the twins.
  update public.units d
     set sale_listing_id = ml.new
    from public.units s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map ml on ml.old = s.sale_listing_id
   where s.org_id = p_template
     and d.id = mi.new;

  update public.contracts d
     set renewed_from_contract_id = mr.new
    from public.contracts s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map mr on mr.old = s.renewed_from_contract_id
   where s.org_id = p_template
     and d.id = mi.new;

  update public.cheques d
     set replaced_by_cheque_id = mr.new
    from public.cheques s
    join pg_temp.demo_map mi on mi.old = s.id
    join pg_temp.demo_map mr on mr.old = s.replaced_by_cheque_id
   where s.org_id = p_template
     and d.id = mi.new;

  insert into public.demo_sandboxes
    (sandbox_org_id, template_org_id, auth_user_ids, personas, entry_secret_hash,
     ip_hash, expires_at)
  values (
    p_org,
    p_template,
    (select coalesce(array_agg(value::uuid), '{}') from jsonb_each_text(p_users)),
    coalesce(p_personas, '{}'::jsonb),
    p_entry_secret_hash,
    nullif(btrim(coalesce(p_ip_hash, '')), ''),
    p_expires_at
  );

  perform set_config('lucent.demo_clone', 'off', true);

  return jsonb_build_object('org_id', p_org, 'rows', v_rows);
end
$function$;
revoke all on function public.demo_clone_organization(p_template uuid, p_org uuid, p_slug text, p_users jsonb, p_personas jsonb, p_expires_at timestamp with time zone, p_entry_secret_hash text, p_ip_hash text) from public, anon, authenticated, service_role;
grant execute on function public.demo_clone_organization(p_template uuid, p_org uuid, p_slug text, p_users jsonb, p_personas jsonb, p_expires_at timestamp with time zone, p_entry_secret_hash text, p_ip_hash text) to service_role;

CREATE OR REPLACE FUNCTION app.subscription_paid_months(p_cycle billing_cycle)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case p_cycle when 'annual' then 10 else 1 end
$function$;
revoke all on function app.subscription_paid_months(p_cycle billing_cycle) from public, anon, authenticated, service_role;
grant execute on function app.subscription_paid_months(p_cycle billing_cycle) to authenticated;
grant execute on function app.subscription_paid_months(p_cycle billing_cycle) to service_role;

CREATE OR REPLACE FUNCTION public.unarchive_unit(p_unit_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org  uuid := app.current_org_id();
  v_unit public.units;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to restore units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_unit from public.units
   where id = p_unit_id and org_id = v_org and deleted_at is null
   for update;
  if v_unit.id is null then
    raise exception 'unit % is not available to this caller', p_unit_id
      using errcode = 'foreign_key_violation';
  end if;
  if v_unit.archived_at is null then
    return;  -- already active
  end if;

  update public.units
     set archived_at = null, archive_reason = null, archived_by_rule = null
   where id = p_unit_id;

  perform app.record_unit_restored(p_unit_id, v_unit.archived_at, now());
end
$function$;
revoke all on function public.unarchive_unit(p_unit_id uuid) from public, anon, authenticated, service_role;
grant execute on function public.unarchive_unit(p_unit_id uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.prospect_submit(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_name     text := app.prospect_text(p, 'name', 200);
  v_office   text := app.prospect_text(p, 'office_name', 200);
  v_phone    text := app.prospect_text(p, 'phone', 40);
  v_email    text := lower(app.prospect_text(p, 'email', 320));
  v_area     text := app.prospect_text(p, 'area', 120);
  v_message  text := app.prospect_text(p, 'message', 2000);
  v_units    integer;
  v_interest text := app.prospect_text(p, 'interest', 20);
  v_system   text := app.prospect_text(p, 'current_system', 20);
  v_source   text := coalesce(app.prospect_text(p, 'source', 20), 'website');
  v_locale   text := app.prospect_text(p, 'locale', 2);
  v_page     text := app.prospect_text(p, 'source_page', 200);
  v_existing uuid;
  v_id       uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'prospects arrive through the website''s server only'
      using errcode = 'insufficient_privilege';
  end if;

  if v_name is null then
    raise exception 'a name is required' using errcode = 'check_violation';
  end if;
  if v_phone is null and v_email is null then
    raise exception 'a phone number or an email is required' using errcode = 'check_violation';
  end if;

  if (p ->> 'unit_count') ~ '^\s*\d{1,7}\s*$' then
    v_units := least(btrim(p ->> 'unit_count')::integer, 1000000);
  end if;
  if v_interest not in ('rental', 'sales', 'both') then v_interest := null; end if;
  if v_system not in ('excel', 'notebook', 'software', 'nothing') then v_system := null; end if;
  -- the website names only these two; anything else is the website itself
  if v_source not in ('website', 'instagram') then v_source := 'website'; end if;
  if v_locale not in ('en', 'ar') then v_locale := null; end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_email := null; end if;
  if v_phone is null and v_email is null then
    raise exception 'a phone number or an email is required' using errcode = 'check_violation';
  end if;

  if v_phone is not null and char_length(app.phone_digits(v_phone)) >= 7 then
    select id into v_existing
      from public.prospects
     where phone is not null
       and app.phone_digits(phone) = app.phone_digits(v_phone)
       and created_at > now() - interval '24 hours'
     order by created_at desc
     limit 1;
  end if;

  if v_existing is not null then
    update public.prospects
       set office_name    = coalesce(office_name, v_office),
           email          = coalesce(email, v_email),
           area           = coalesce(area, v_area),
           unit_count     = coalesce(unit_count, v_units),
           interest       = coalesce(interest, v_interest),
           current_system = coalesce(current_system, v_system),
           message        = case
                              when v_message is null or v_message = message then message
                              when message is null then v_message
                              else left(message || E'\n\n' || v_message, 2000)
                            end
     where id = v_existing;
    return jsonb_build_object('id', v_existing, 'duplicate', true);
  end if;

  insert into public.prospects
    (name, office_name, phone, email, area, unit_count, interest, current_system,
     message, source, stage, next_action_date, locale, source_page)
  values
    (v_name, v_office, v_phone, v_email, v_area, v_units, v_interest, v_system,
     v_message, v_source, 'lead', (now() at time zone 'Asia/Muscat')::date + 1, v_locale, v_page)
  returning id into v_id;

  perform app.notify_admin(
    'prospect_new',
    'New demo request: ' || v_name || coalesce(' — ' || v_office, ''),
    'طلب عرض توضيحي جديد: ' || v_name || coalesce(' — ' || v_office, ''),
    concat_ws(' · ',
      v_phone, v_email,
      case when v_units is not null then v_units || ' units' end,
      case v_interest when 'rental' then 'rental' when 'sales' then 'sales' when 'both' then 'rental and sales' end,
      v_area),
    concat_ws(' · ',
      v_phone, v_email,
      case when v_units is not null then v_units || ' وحدة' end,
      case v_interest when 'rental' then 'الإيجارات' when 'sales' then 'المبيعات' when 'both' then 'الإيجارات والمبيعات' end,
      v_area),
    '/admin/prospects?open=' || v_id,
    'prospect:' || v_id
  );

  return jsonb_build_object('id', v_id, 'duplicate', false);
end
$function$;
revoke all on function public.prospect_submit(p jsonb) from public, anon, authenticated, service_role;
grant execute on function public.prospect_submit(p jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.admin_prospect_save(p_id uuid, p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_name     text := app.prospect_text(p, 'name', 200);
  v_phone    text := app.prospect_text(p, 'phone', 40);
  v_email    text := lower(app.prospect_text(p, 'email', 320));
  v_units    integer;
  v_interest text := app.prospect_text(p, 'interest', 20);
  v_system   text := app.prospect_text(p, 'current_system', 20);
  v_source   text := coalesce(app.prospect_text(p, 'source', 20), 'other');
  v_stage    text := coalesce(app.prospect_text(p, 'stage', 20), 'lead');
  v_next     date;
  v_id       uuid;
begin
  perform app.require_affiliate_admin(true);

  if v_name is null then
    raise exception 'a name is required' using errcode = 'check_violation';
  end if;
  if v_phone is null and v_email is null then
    raise exception 'a phone number or an email is required' using errcode = 'check_violation';
  end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'that email address is not valid' using errcode = 'check_violation';
  end if;
  if (p ->> 'unit_count') ~ '^\s*\d{1,7}\s*$' then
    v_units := least(btrim(p ->> 'unit_count')::integer, 1000000);
  end if;
  if (p ->> 'next_action_date') ~ '^\d{4}-\d{2}-\d{2}$' then
    v_next := (p ->> 'next_action_date')::date;
  end if;
  if v_interest not in ('rental', 'sales', 'both') then v_interest := null; end if;
  if v_system not in ('excel', 'notebook', 'software', 'nothing') then v_system := null; end if;
  if v_source not in ('website', 'instagram', 'call_in', 'whatsapp', 'referral', 'walk_in', 'other', 'field_map') then
    raise exception 'unknown source' using errcode = 'check_violation';
  end if;
  if v_stage not in ('lead', 'contacted', 'demo', 'proposal', 'won', 'lost') then
    raise exception 'unknown stage' using errcode = 'check_violation';
  end if;

  if p_id is null then
    insert into public.prospects
      (name, office_name, phone, email, area, unit_count, interest, current_system,
       message, source, stage, next_action_date, notes)
    values
      (v_name, app.prospect_text(p, 'office_name', 200), v_phone, v_email,
       app.prospect_text(p, 'area', 120), v_units, v_interest, v_system,
       app.prospect_text(p, 'message', 2000), v_source, v_stage,
       coalesce(v_next, (now() at time zone 'Asia/Muscat')::date + 1),
       app.prospect_text(p, 'notes', 4000))
    returning id into v_id;
    return v_id;
  end if;

  update public.prospects
     set name             = v_name,
         office_name      = app.prospect_text(p, 'office_name', 200),
         phone            = v_phone,
         email            = v_email,
         area             = app.prospect_text(p, 'area', 120),
         unit_count       = v_units,
         interest         = v_interest,
         current_system   = v_system,
         source           = v_source,
         stage            = v_stage,
         next_action_date = v_next,
         notes            = app.prospect_text(p, 'notes', 4000)
   where id = p_id
  returning id into v_id;

  if v_id is null then
    raise exception 'no such prospect' using errcode = 'foreign_key_violation';
  end if;
  return v_id;
end
$function$;
revoke all on function public.admin_prospect_save(p_id uuid, p jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_prospect_save(p_id uuid, p jsonb) to authenticated;
grant execute on function public.admin_prospect_save(p_id uuid, p jsonb) to service_role;

CREATE OR REPLACE FUNCTION app.subscription_bracket_rate_baisa(p_active integer)
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
           when coalesce(p_active, 0) <= 100 then 950::bigint
           when p_active <= 250             then 850::bigint
           when p_active <= 500             then 750::bigint
           else                                  650::bigint
         end
$function$;
revoke all on function app.subscription_bracket_rate_baisa(p_active integer) from public, anon, authenticated, service_role;
grant execute on function app.subscription_bracket_rate_baisa(p_active integer) to authenticated;
grant execute on function app.subscription_bracket_rate_baisa(p_active integer) to service_role;

CREATE OR REPLACE FUNCTION app.subscription_cap_baisa(p_cycle billing_cycle)
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case p_cycle when 'annual' then 2500000::bigint else 250000::bigint end
$function$;
revoke all on function app.subscription_cap_baisa(p_cycle billing_cycle) from public, anon, authenticated, service_role;
grant execute on function app.subscription_cap_baisa(p_cycle billing_cycle) to authenticated;
grant execute on function app.subscription_cap_baisa(p_cycle billing_cycle) to service_role;

CREATE OR REPLACE FUNCTION app.subscription_month_baisa(p_active integer, p_rate bigint, p_floor bigint, p_cap bigint)
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select least(
           greatest(greatest(coalesce(p_active, 0), 0)::bigint * p_rate, p_floor),
           greatest(p_cap, p_floor)
         )
$function$;
revoke all on function app.subscription_month_baisa(p_active integer, p_rate bigint, p_floor bigint, p_cap bigint) from public, anon, authenticated, service_role;
grant execute on function app.subscription_month_baisa(p_active integer, p_rate bigint, p_floor bigint, p_cap bigint) to authenticated;
grant execute on function app.subscription_month_baisa(p_active integer, p_rate bigint, p_floor bigint, p_cap bigint) to service_role;

CREATE OR REPLACE FUNCTION app.custom_rate_applies(p_custom_rate bigint, p_until date, p_on date)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select p_custom_rate is not null and (p_until is null or p_on < p_until)
$function$;
revoke all on function app.custom_rate_applies(p_custom_rate bigint, p_until date, p_on date) from public, anon, authenticated, service_role;
grant execute on function app.custom_rate_applies(p_custom_rate bigint, p_until date, p_on date) to authenticated;
grant execute on function app.custom_rate_applies(p_custom_rate bigint, p_until date, p_on date) to service_role;

CREATE OR REPLACE FUNCTION app.product_rate_baisa(p_op org_products, p_active integer, p_on date)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
           when app.custom_rate_applies((p_op).custom_rate_baisa, (p_op).custom_rate_until, p_on)
             then (p_op).custom_rate_baisa
           else app.product_ladder_rate_baisa(p_op, p_active)
         end
$function$;
revoke all on function app.product_rate_baisa(p_op org_products, p_active integer, p_on date) from public, anon, authenticated, service_role;
grant execute on function app.product_rate_baisa(p_op org_products, p_active integer, p_on date) to service_role;

CREATE OR REPLACE FUNCTION app.product_month_baisa(p_op org_products, p_active integer, p_on date)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select app.subscription_month_baisa(
           p_active,
           app.product_rate_baisa(p_op, p_active, p_on),
           (p_op).floor_baisa,
           (p_op).cap_baisa
         )
$function$;
revoke all on function app.product_month_baisa(p_op org_products, p_active integer, p_on date) from public, anon, authenticated, service_role;
grant execute on function app.product_month_baisa(p_op org_products, p_active integer, p_on date) to service_role;

CREATE OR REPLACE FUNCTION app.product_mrr_baisa(p_op org_products, p_on date)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select round(
           (case
              when (p_op).billing_cycle = 'monthly' and app.ramp_applies(p_op, p_on)
                then least(
                       app.product_month_baisa(
                         p_op,
                         least(coalesce((p_op).earning_quantity, (p_op).billed_quantity),
                               (p_op).billed_quantity),
                         p_on),
                       app.product_month_baisa(p_op, (p_op).billed_quantity, p_on))
              else app.product_month_baisa(p_op, (p_op).billed_quantity, p_on)
            end)::numeric
             * app.subscription_paid_months((p_op).billing_cycle)
             / app.subscription_cycle_months((p_op).billing_cycle)
         )::bigint
$function$;
revoke all on function app.product_mrr_baisa(p_op org_products, p_on date) from public, anon, authenticated, service_role;
grant execute on function app.product_mrr_baisa(p_op org_products, p_on date) to service_role;

CREATE OR REPLACE FUNCTION app.unit_archive_blocker(p_unit_id uuid, p_month_start date)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
    when exists (
      select 1
        from public.units u
        join public.contracts c on c.unit_id = u.id
       where u.id = p_unit_id
         and app.is_income_source(u.type)
         and c.deleted_at is null
         and c.status in ('active', 'expiring')
    ) then 'ancillary_contract'
    when exists (
      select 1 from public.contracts c
       where c.unit_id = p_unit_id and c.deleted_at is null
         and c.status in ('active', 'expiring')
    ) then 'live_tenancy'
    when exists (
      select 1
        from public.cheques ch
        join public.contracts c on c.id = ch.contract_id
       where c.unit_id = p_unit_id and ch.deleted_at is null
         and ch.status in ('pending', 'deposited')
    ) then 'scheduled_cheque'
    when exists (
      select 1
        from public.unit_sale_installments i
        join public.unit_sale_listings l on l.id = i.listing_id
       where l.unit_id = p_unit_id and l.deleted_at is null
         and i.deleted_at is null
         and i.status in ('due', 'partially_paid')
    ) then 'scheduled_instalment'
    when exists (
      select 1
        from public.rent_charges rc
        join public.contracts c on c.id = rc.contract_id
       where c.unit_id = p_unit_id and rc.deleted_at is null
         and rc.status in ('upcoming', 'due', 'partially_paid', 'overdue')
    ) then 'scheduled_payment'
    when exists (
      select 1
        from public.rent_charges rc
        join public.contracts c on c.id = rc.contract_id
       where c.unit_id = p_unit_id and rc.deleted_at is null
         and (rc.due_date >= p_month_start
              or (rc.created_at at time zone 'Asia/Muscat')::date >= p_month_start)
    ) then 'charge_this_month'
    when exists (
      select 1 from public.unit_sale_listings l
       where l.unit_id = p_unit_id and l.deleted_at is null
         and l.published
         and l.status in ('for_sale', 'under_offer')
    ) then 'published_listing'
    when exists (
      select 1 from public.unit_sale_listings l
       where l.unit_id = p_unit_id and l.deleted_at is null
         and l.status in ('for_sale', 'under_offer')
    ) then 'open_listing'
    when exists (
      select 1 from public.units u
       where u.id = p_unit_id
         and (u.status = 'reserved' or u.availability = 'reserved')
    ) then 'reserved'
    -- the unit's last tenant still signs in to the portal to read it: a tenant
    -- with portal access whose most recent tenancy is this unit's
    when exists (
      select 1
        from public.contracts c
        join public.tenants t on t.id = c.tenant_id
       where c.unit_id = p_unit_id and c.deleted_at is null
         and t.deleted_at is null and t.portal_user_id is not null
         and not exists (
           select 1 from public.contracts c2
            where c2.tenant_id = t.id and c2.deleted_at is null
              and c2.unit_id <> p_unit_id and c2.start_date > c.start_date
         )
    ) then 'tenant_portal'
  end
$function$;
revoke all on function app.unit_archive_blocker(p_unit_id uuid, p_month_start date) from public, anon, authenticated, service_role;
grant execute on function app.unit_archive_blocker(p_unit_id uuid, p_month_start date) to service_role;

CREATE OR REPLACE FUNCTION app.unit_archive_blocker_message(p_code text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case p_code
    when 'ancillary_contract'   then 'a unit with an active ancillary contract cannot be archived'
    when 'live_tenancy'         then 'a unit with a live tenancy cannot be archived'
    when 'scheduled_cheque'     then 'a unit with cheques still to clear cannot be archived'
    when 'scheduled_instalment' then 'a unit with sale instalments still to collect cannot be archived'
    when 'scheduled_payment'    then 'a unit with rent still scheduled or owed cannot be archived'
    when 'charge_this_month'    then 'a unit with a charge this month cannot be archived'
    when 'published_listing'    then 'a unit on the office''s public listings site cannot be archived'
    when 'open_listing'         then 'a unit listed for sale cannot be archived'
    when 'reserved'             then 'a reserved unit cannot be archived'
    when 'tenant_portal'        then 'a unit whose tenant still has portal access cannot be archived'
    else 'this unit cannot be archived'
  end
$function$;
revoke all on function app.unit_archive_blocker_message(p_code text) from public, anon, authenticated, service_role;
grant execute on function app.unit_archive_blocker_message(p_code text) to service_role;

CREATE OR REPLACE FUNCTION public.archive_unit(p_unit_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org         uuid := app.current_org_id();
  v_month_start date := date_trunc('month', now() at time zone 'Asia/Muscat')::date;
  v_reason      text := nullif(btrim(coalesce(p_reason, '')), '');
  v_unit        public.units;
  v_blocker     text;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to archive units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  if v_reason is null then
    raise exception 'archiving a unit needs a reason'
      using errcode = 'check_violation', hint = 'reason_required';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'an archive reason is at most 500 characters'
      using errcode = 'check_violation', hint = 'reason_too_long';
  end if;

  select * into v_unit from public.units
   where id = p_unit_id and org_id = v_org and deleted_at is null
   for update;
  if v_unit.id is null then
    raise exception 'unit % is not available to this caller', p_unit_id
      using errcode = 'foreign_key_violation';
  end if;
  if v_unit.archived_at is not null then
    return;  -- already archived: nothing to do
  end if;

  v_blocker := app.unit_archive_blocker(p_unit_id, v_month_start);
  if v_blocker is not null then
    raise exception '%', app.unit_archive_blocker_message(v_blocker)
      using errcode = 'check_violation',
            hint    = v_blocker,
            detail  = app.unit_archive_blocker_count(p_unit_id, v_blocker)::text;
  end if;

  update public.units
     set archived_at = now(), archive_reason = v_reason, archived_by_rule = null
   where id = p_unit_id;
end
$function$;
revoke all on function public.archive_unit(p_unit_id uuid, p_reason text) from public, anon, authenticated, service_role;
grant execute on function public.archive_unit(p_unit_id uuid, p_reason text) to authenticated;

CREATE OR REPLACE FUNCTION app.record_unit_restored(p_unit_id uuid, p_archived_at timestamp with time zone, p_now timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_today       date := (p_now at time zone 'Asia/Muscat')::date;
  v_month_start date := date_trunc('month', v_today)::date;
  v_next_month  date := (date_trunc('month', v_today) + interval '1 month')::date;
  v_org         uuid;
  v_op          public.org_products;
  v_base        integer;
  v_before      bigint;
  v_after       bigint;
  v_amount      bigint;
begin
  select org_id into v_org from public.units where id = p_unit_id;
  if v_org is null
     or p_archived_at is null
     or (p_archived_at at time zone 'Asia/Muscat')::date >= v_month_start then
    return;  -- counted on the 1st: this month is paid for already
  end if;
  if exists (select 1 from public.organizations o
              where o.id = v_org and (o.is_demo or o.demo_sandbox)) then
    return;  -- a showroom is never billed
  end if;

  select * into v_op from public.org_products
   where org_id = v_org and product = 'property'
     and status = 'active' and billing_cycle = 'monthly';
  if v_op.id is null or app.ramp_applies(v_op, v_month_start) then
    return;
  end if;

  select coalesce(
           (select s.unit_count
              from public.unit_count_snapshots s
             where s.org_id = v_org
               and s.counted_at >= (v_month_start::timestamp at time zone 'Asia/Muscat')
             order by s.counted_at desc
             limit 1),
           v_op.billed_quantity)
         + coalesce((select sum(a.units)::integer
                       from public.subscription_adjustments a
                      where a.org_id = v_org and a.kind = 'restored'
                        and a.period_from >= v_month_start), 0)
    into v_base;

  v_before := app.product_month_baisa(v_op, v_base, v_today);
  v_after  := app.product_month_baisa(v_op, v_base + 1, v_today);
  v_amount := round(
                greatest(v_after - v_before, 0)::numeric
                  * (v_next_month - v_today) / (v_next_month - v_month_start)
              )::bigint;

  insert into public.subscription_adjustments
    (org_id, kind, unit_id, units, rate_baisa, amount_baisa, period_from, period_to)
  values
    (v_org, 'restored', p_unit_id, 1,
     app.product_rate_baisa(v_op, v_base + 1, v_today), v_amount, v_today, v_next_month);
end
$function$;
revoke all on function app.record_unit_restored(p_unit_id uuid, p_archived_at timestamp with time zone, p_now timestamp with time zone) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.run_unit_archive_rules(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_today       date := (p_now at time zone 'Asia/Muscat')::date;
  v_month_start date := date_trunc('month', (p_now at time zone 'Asia/Muscat'))::date;
  v_count       integer := 0;
  r             record;
begin
  if not app.is_billing_caller() then
    raise exception 'the archive rules are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    select u.id, d.due_on, d.rule
      from public.units u
      join public.unit_sale_listings l
        on l.id = u.sale_listing_id and l.unit_id = u.id
      join public.organizations o on o.id = u.org_id
      cross join lateral app.unit_auto_archive_due(l.id, l.sold_at, l.management_continues) d
     where u.deleted_at is null
       and u.archived_at is null
       and u.sold_at is not null
       and l.status = 'sold'
       and l.deleted_at is null
       and not o.is_demo
       and not o.demo_sandbox
       and d.due_on <= v_today
  loop
    if app.unit_archive_blocker(r.id, v_month_start) is null then
      update public.units
         set archived_at = p_now, archived_by_rule = r.rule, archive_reason = null
       where id = r.id and archived_at is null;
      v_count := v_count + found::integer;
    end if;
  end loop;

  return v_count;
end
$function$;
revoke all on function public.run_unit_archive_rules(p_now timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.run_unit_archive_rules(p_now timestamp with time zone) to authenticated;
grant execute on function public.run_unit_archive_rules(p_now timestamp with time zone) to service_role;

CREATE OR REPLACE FUNCTION public.unit_archive_outlook(p_unit_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org     uuid := app.current_org_id();
  v_unit    public.units;
  v_listing public.unit_sale_listings;
  v_due     date;
  v_rule    text;
begin
  if v_org is null or not app.has_product_role('property', 'staff') then
    raise exception 'not permitted to read units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_unit from public.units
   where id = p_unit_id and org_id = v_org and deleted_at is null;
  if v_unit.id is null then
    raise exception 'unit % is not available to this caller', p_unit_id
      using errcode = 'foreign_key_violation';
  end if;

  if v_unit.archived_at is null and v_unit.sold_at is not null then
    select * into v_listing from public.unit_sale_listings
     where id = v_unit.sale_listing_id and unit_id = v_unit.id
       and status = 'sold' and deleted_at is null;
    if v_listing.id is not null then
      select d.due_on, d.rule into v_due, v_rule
        from app.unit_auto_archive_due(v_listing.id, v_listing.sold_at,
                                       v_listing.management_continues) d;
    end if;
  end if;

  return jsonb_build_object(
    'archived', v_unit.archived_at is not null,
    'archive_reason', v_unit.archive_reason,
    'archived_by_rule', v_unit.archived_by_rule,
    'auto_archive_on', v_due,
    'auto_archive_rule', v_rule,
    'management_continues', v_listing.management_continues,
    'blocker', case when v_unit.archived_at is null
                    then app.unit_archive_blocker(
                           p_unit_id,
                           date_trunc('month', now() at time zone 'Asia/Muscat')::date)
               end
  );
end
$function$;
revoke all on function public.unit_archive_outlook(p_unit_id uuid) from public, anon, authenticated, service_role;
grant execute on function public.unit_archive_outlook(p_unit_id uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.run_midterm_billing(p_now timestamp with time zone DEFAULT now())
 RETURNS TABLE(invoice_id uuid, org_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_today   date := (p_now at time zone 'Asia/Muscat')::date;
  v_months  integer;
  v_count   integer;
  v_charge  bigint;
  v_invoice uuid;
  v_renewal date;
  r         public.org_products;
begin
  if not app.is_billing_caller() then
    raise exception 'mid-term billing is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    select op.*
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.status = 'active'
       and op.billing_cycle = 'annual'
       and op.current_period_end is not null
       and op.current_period_end > p_now
       and not o.is_demo
       and not o.demo_sandbox
       and o.subscription_status in ('active', 'past_due')
     for update of op
  loop
    -- this month's count, taken after the term began
    select s.unit_count into v_count
      from public.unit_count_snapshots s
     where s.org_id = r.org_id
       and s.counted_at <= p_now
       and s.counted_at >= coalesce(r.current_period_start, r.activated_at, '-infinity'::timestamptz)
       and date_trunc('month', s.counted_at at time zone 'Asia/Muscat')
         = date_trunc('month', p_now at time zone 'Asia/Muscat')
     order by s.counted_at desc
     limit 1;
    continue when v_count is null or v_count <= r.billed_quantity;

    v_renewal := (r.current_period_end at time zone 'Asia/Muscat')::date;
    v_months :=
        (extract(year  from v_renewal)::integer - extract(year  from v_today)::integer) * 12
      + (extract(month from v_renewal)::integer - extract(month from v_today)::integer)
      + case when extract(day from v_renewal)::integer > extract(day from v_today)::integer
             then 1 else 0 end;
    continue when v_months <= 1;  -- the renewal is days away and counts them
    v_months := least(v_months, 10);

    v_charge := greatest(
                  app.product_month_baisa(r, v_count, v_today)
                    - app.product_month_baisa(r, r.billed_quantity, v_today),
                  0) * v_months;
    continue when v_charge <= 20000;  -- rolled to the renewal

    -- never a second mid-term invoice for the same month
    continue when exists (
      select 1 from public.subscription_adjustments a
       where a.org_id = r.org_id and a.kind = 'midterm' and a.period_from = v_today
    );

    insert into public.subscription_invoices
      (org_id, period_start, period_end, subtotal_baisa, discount_baisa,
       tax_baisa, total_baisa, status, issued_at, due_at)
    values
      (r.org_id, v_today, v_renewal, v_charge, 0,
       0, v_charge, 'sent', p_now, p_now + interval '14 days')
    returning id into v_invoice;

    insert into public.subscription_adjustments
      (org_id, kind, units, rate_baisa, amount_baisa, period_from, period_to, invoice_id)
    values
      (r.org_id, 'midterm', v_count - r.billed_quantity,
       app.product_rate_baisa(r, v_count, v_today), v_charge, v_today, v_renewal, v_invoice);

    insert into public.subscription_invoice_lines
      (org_id, invoice_id, product, quantity, unit_rate_baisa,
       period_start, period_end, amount_baisa, tax_baisa, description,
       line_kind, active_units, counted_at, bracket_rate_baisa, rate_source,
       floor_baisa, cap_baisa, paid_months)
    values
      (r.org_id, v_invoice, 'property', v_count - r.billed_quantity,
       app.product_rate_baisa(r, v_count, v_today),
       v_today, v_renewal, v_charge, 0,
       'Units added mid-term: ' || (v_count - r.billed_quantity) || ' unit(s), '
         || r.billed_quantity || ' → ' || v_count || ' active, × '
         || v_months || ' months to renewal',
       'midterm', v_count,
       (select max(s.counted_at) from public.unit_count_snapshots s
         where s.org_id = r.org_id and s.counted_at <= p_now),
       app.subscription_bracket_rate_baisa(v_count),
       case when app.custom_rate_applies(r.custom_rate_baisa, r.custom_rate_until, v_today)
            then 'custom' else 'bracket' end,
       r.floor_baisa, r.cap_baisa, v_months);

    update public.org_products set billed_quantity = v_count where id = r.id;

    invoice_id := v_invoice;
    org_id := r.org_id;
    return next;
  end loop;
end
$function$;
revoke all on function public.run_midterm_billing(p_now timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.run_midterm_billing(p_now timestamp with time zone) to authenticated;
grant execute on function public.run_midterm_billing(p_now timestamp with time zone) to service_role;

CREATE OR REPLACE FUNCTION app.subscription_outlook(p_org_id uuid, p_now timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_today        date := (p_now at time zone 'Asia/Muscat')::date;
  v_month_start  date := date_trunc('month', v_today)::date;
  v_next_count   date := (date_trunc('month', v_today) + interval '1 month')::date;
  v_op           public.org_products;
  v_snap         public.unit_count_snapshots;
  v_this_month   boolean;
  v_total_basis  integer;
  v_earn_basis   integer;
  v_basis        integer;
  v_live         integer;
  v_live_arch    integer;
  v_live_earning integer;
  v_ramp_now     boolean;
  v_ramp_next    boolean;
  v_full_from    date;
  v_next_basis   integer;
  v_rate_now     bigint;
  v_rate_next    bigint;
  v_custom_now   boolean;
  v_custom_next  boolean;
  v_month_now    bigint;
begin
  select * into v_op from public.org_products
   where org_id = p_org_id and product = 'property';
  if v_op.id is null then
    return null;
  end if;

  select * into v_snap from public.unit_count_snapshots
   where org_id = p_org_id and counted_at <= p_now
   order by counted_at desc
   limit 1;
  v_this_month := v_snap.id is not null
                  and (v_snap.counted_at at time zone 'Asia/Muscat')::date >= v_month_start;

  v_total_basis := case when v_this_month then v_snap.unit_count else v_op.billed_quantity end;
  v_earn_basis  := least(
                     coalesce(case when v_this_month then v_snap.earning_count end,
                              v_op.earning_quantity, v_total_basis),
                     v_total_basis);

  select count(*) filter (where archived_at is null)::integer,
         count(*) filter (where archived_at is not null)::integer,
         count(*) filter (where archived_at is null and app.unit_is_earning(id))::integer
    into v_live, v_live_arch, v_live_earning
    from public.units
   where org_id = p_org_id and deleted_at is null
     and not app.is_income_source(type);

  v_full_from := app.ramp_full_price_from(v_op);
  v_ramp_now  := v_op.billing_cycle = 'monthly' and app.ramp_applies(v_op, v_month_start);
  v_ramp_next := v_op.billing_cycle = 'monthly' and app.ramp_applies(v_op, v_next_count);

  v_basis      := case when v_ramp_now then v_earn_basis else v_total_basis end;
  v_next_basis := case when v_ramp_next then v_live_earning else v_live end;

  v_custom_now  := app.custom_rate_applies(v_op.custom_rate_baisa, v_op.custom_rate_until, v_today);
  v_custom_next := app.custom_rate_applies(v_op.custom_rate_baisa, v_op.custom_rate_until, v_next_count);
  v_rate_now    := app.product_rate_baisa(v_op, v_basis, v_today);
  v_rate_next   := app.product_rate_baisa(v_op, v_next_basis, v_next_count);
  v_month_now   := app.product_month_baisa(v_op, v_basis, v_today);

  return jsonb_build_object(
    'status', v_op.status,
    'cycle', v_op.billing_cycle,
    'list_rate_baisa', app.subscription_unit_rate_baisa(v_op.billing_cycle),
    'counted_at', v_snap.counted_at,
    'counted_active', v_snap.unit_count,
    'counted_archived', v_snap.archived_count,
    'counted_earning', v_snap.earning_count,
    'basis_active', v_basis,
    'billed_active', v_op.billed_quantity,
    'billed_archived', v_op.archived_quantity,
    'live_active', v_live,
    'live_archived', v_live_arch,
    'live_earning', v_live_earning,
    'rate_baisa', v_rate_now,
    'rate_source', case when v_custom_now then 'custom' else 'bracket' end,
    'next_rate_baisa', v_rate_next,
    'next_rate_source', case when v_custom_next then 'custom' else 'bracket' end,
    'custom_rate_baisa', v_op.custom_rate_baisa,
    'custom_rate_until', v_op.custom_rate_until,
    'floor_baisa', v_op.floor_baisa,
    'cap_baisa', v_op.cap_baisa,
    'paid_months', app.subscription_paid_months(v_op.billing_cycle),
    'month_baisa', v_month_now,
    'next_month_baisa', app.product_month_baisa(v_op, v_next_basis, v_next_count),
    'next_count_on', v_next_count,
    -- the cliff in reverse, within the same pricing: never across the ramp's end
    'rate_rise', (not v_custom_now and not v_custom_next
                  and v_ramp_now = v_ramp_next and v_rate_next > v_rate_now),
    -- the ramp-up (granted, running, and what full price will be)
    'ramp_granted', v_op.ramp_up_months > 0,
    'ramp_active', app.ramp_applies(v_op, v_month_start),
    'ramp_months', v_op.ramp_up_months,
    'ramp_started_at', v_op.ramp_up_started_at,
    'ramp_full_price_from', v_full_from,
    'ramp_days_left', case when app.ramp_applies(v_op, v_month_start) then v_full_from - v_today end,
    'ramp_month_now', case when app.ramp_applies(v_op, v_month_start)
                           then app.product_month_baisa(v_op, least(v_live_earning, v_live), v_today) end,
    'ramp_month_after', case when app.ramp_applies(v_op, v_month_start)
                             then app.product_month_baisa(v_op, v_live, coalesce(v_full_from, v_today)) end,
    'ramp_saving_baisa', case when app.ramp_applies(v_op, v_month_start)
                              then greatest(app.product_month_baisa(v_op, v_live, v_today)
                                            - app.product_month_baisa(v_op, least(v_live_earning, v_live), v_today), 0) end
  );
end
$function$;
revoke all on function app.subscription_outlook(p_org_id uuid, p_now timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function app.subscription_outlook(p_org_id uuid, p_now timestamp with time zone) to service_role;

CREATE OR REPLACE FUNCTION public.subscription_meter()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := app.current_org_id();
begin
  if v_org is null or not app.has_org_role('owner') then
    raise exception 'the subscription is the org owner''s alone'
      using errcode = 'insufficient_privilege';
  end if;
  return app.subscription_outlook(v_org, now());
end
$function$;
revoke all on function public.subscription_meter() from public, anon, authenticated, service_role;
grant execute on function public.subscription_meter() to authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_custom_rate(p_org_id uuid, p_rate_baisa bigint, p_reason text, p_until date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_before jsonb;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  if p_rate_baisa is not null then
    if p_rate_baisa < 0 then
      raise exception 'a rate is a non-negative number of baisa' using errcode = 'check_violation';
    end if;
    if v_reason is null then
      raise exception 'a negotiated rate needs its reason'
        using errcode = 'check_violation', hint = 'reason_required';
    end if;
    if char_length(v_reason) > 500 then
      raise exception 'a reason is at most 500 characters' using errcode = 'check_violation';
    end if;
    if p_until is not null and p_until <= (now() at time zone 'Asia/Muscat')::date then
      raise exception 'a negotiated rate ends on a future day' using errcode = 'check_violation';
    end if;
  end if;

  select jsonb_build_object(
           'custom_rate_baisa', custom_rate_baisa,
           'discount_reason', discount_reason,
           'custom_rate_until', custom_rate_until)
    into v_before
    from public.org_products
   where org_id = p_org_id and product = 'property';
  if v_before is null then
    raise exception 'organisation % has no property subscription', p_org_id
      using errcode = 'foreign_key_violation';
  end if;

  update public.org_products
     set custom_rate_baisa = p_rate_baisa,
         discount_reason   = case when p_rate_baisa is null then null else v_reason end,
         custom_rate_until = case when p_rate_baisa is null then null else p_until end,
         updated_at        = now()
   where org_id = p_org_id and product = 'property';

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, before_json, after_json, ip_address, user_agent)
  values (
    p_org_id, auth.uid(), 'subscription_rate_set', 'organization', p_org_id,
    v_before,
    jsonb_build_object(
      'custom_rate_baisa', p_rate_baisa,
      'discount_reason', case when p_rate_baisa is null then null else v_reason end,
      'custom_rate_until', case when p_rate_baisa is null then null else p_until end),
    app.request_ip(), app.request_user_agent()
  );
end
$function$;
revoke all on function public.admin_set_custom_rate(p_org_id uuid, p_rate_baisa bigint, p_reason text, p_until date) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_custom_rate(p_org_id uuid, p_rate_baisa bigint, p_reason text, p_until date) to authenticated;
grant execute on function public.admin_set_custom_rate(p_org_id uuid, p_rate_baisa bigint, p_reason text, p_until date) to service_role;

CREATE OR REPLACE FUNCTION public.admin_subscription_meters()
 RETURNS TABLE(org_id uuid, slug text, name_en text, name_ar text, status text, cycle text, basis_active integer, live_active integer, rate_baisa bigint, rate_source text, month_baisa bigint, mrr_baisa bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  select o.id,
         o.slug,
         o.name_en,
         o.name_ar,
         op.status::text,
         op.billing_cycle::text,
         (x.outlook ->> 'basis_active')::integer,
         (x.outlook ->> 'live_active')::integer,
         (x.outlook ->> 'rate_baisa')::bigint,
         x.outlook ->> 'rate_source',
         (x.outlook ->> 'month_baisa')::bigint,
         app.product_mrr_baisa(op, current_date)
    from public.org_products op
    join public.organizations o on o.id = op.org_id
    cross join lateral (select app.subscription_outlook(op.org_id, now()) as outlook) x
   where op.product = 'property'
     and op.status in ('active', 'past_due', 'read_only')
     and o.subscription_status <> 'cancelled'
     and not o.is_demo
     and not o.demo_sandbox
   order by (x.outlook ->> 'live_active')::integer desc, o.slug;
end
$function$;
revoke all on function public.admin_subscription_meters() from public, anon, authenticated, service_role;
grant execute on function public.admin_subscription_meters() to authenticated;
grant execute on function public.admin_subscription_meters() to service_role;

CREATE OR REPLACE FUNCTION app.product_ladder_rate_baisa(p_op org_products, p_active integer)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
           when exists (
             select 1 from public.organizations o
              where o.id = (p_op).org_id and o.is_demo
           )
             then app.subscription_unit_rate_baisa('monthly')
           else app.subscription_bracket_rate_baisa(p_active)
         end
$function$;
revoke all on function app.product_ladder_rate_baisa(p_op org_products, p_active integer) from public, anon, authenticated, service_role;
grant execute on function app.product_ladder_rate_baisa(p_op org_products, p_active integer) to service_role;

CREATE OR REPLACE FUNCTION app.guard_unit_archive()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_code text;
begin
  if app.demo_cloning() then
    return new;
  end if;
  if new.archived_at is null
     or (tg_op = 'UPDATE' and old.archived_at is not null) then
    return new;
  end if;

  v_code := app.unit_archive_blocker(
              new.id,
              date_trunc('month', now() at time zone 'Asia/Muscat')::date);
  if v_code is not null then
    raise exception '%', app.unit_archive_blocker_message(v_code)
      using errcode = 'check_violation',
            hint    = v_code,
            detail  = app.unit_archive_blocker_count(new.id, v_code)::text;
  end if;
  return new;
end
$function$;
revoke all on function app.guard_unit_archive() from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app.record_unit_archive_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_actor uuid := auth.uid();
begin
  if app.demo_cloning() then
    return null;
  end if;
  if v_actor is not null and not exists (select 1 from auth.users au where au.id = v_actor) then
    v_actor := null;
  end if;
  if tg_op = 'INSERT' then
    if new.archived_at is not null then
      insert into public.unit_archive_events (org_id, unit_id, action, reason, rule, actor)
      values (new.org_id, new.id, 'archived', new.archive_reason, new.archived_by_rule, v_actor);
    end if;
  elsif old.archived_at is null and new.archived_at is not null then
    insert into public.unit_archive_events (org_id, unit_id, action, reason, rule, actor)
    values (new.org_id, new.id, 'archived', new.archive_reason, new.archived_by_rule, v_actor);
  elsif old.archived_at is not null and new.archived_at is null then
    insert into public.unit_archive_events (org_id, unit_id, action, actor)
    values (new.org_id, new.id, 'restored', v_actor);
  end if;
  return null;
end
$function$;
revoke all on function app.record_unit_archive_event() from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.archive_units(p_unit_ids uuid[], p_reason text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org         uuid := app.current_org_id();
  v_month_start date := date_trunc('month', now() at time zone 'Asia/Muscat')::date;
  v_reason      text := nullif(btrim(coalesce(p_reason, '')), '');
  v_count       integer := 0;
  v_blocker     text;
  r             record;
begin
  if v_org is null or not app.can_write_product('property', 'manager') then
    raise exception 'not permitted to archive units for this organisation'
      using errcode = 'insufficient_privilege';
  end if;
  if v_reason is null then
    raise exception 'archiving units needs a reason'
      using errcode = 'check_violation', hint = 'reason_required';
  end if;
  if coalesce(array_length(p_unit_ids, 1), 0) = 0 then
    return 0;
  end if;
  if exists (
    select 1 from unnest(p_unit_ids) as x(id)
     where not exists (
       select 1 from public.units u
        where u.id = x.id and u.org_id = v_org and u.deleted_at is null)
  ) then
    raise exception 'a unit in the batch is not available to this caller'
      using errcode = 'foreign_key_violation';
  end if;

  for r in
    select u.id, u.unit_number
      from public.units u
     where u.id = any(p_unit_ids) and u.org_id = v_org
       and u.deleted_at is null and u.archived_at is null
     order by u.unit_number
       for update
  loop
    v_blocker := app.unit_archive_blocker(r.id, v_month_start);
    if v_blocker is not null then
      raise exception 'unit %: %', r.unit_number, app.unit_archive_blocker_message(v_blocker)
        using errcode = 'check_violation',
              hint    = v_blocker,
              detail  = r.unit_number;
    end if;
    update public.units
       set archived_at = now(), archive_reason = v_reason, archived_by_rule = null
     where id = r.id;
    v_count := v_count + 1;
  end loop;

  return v_count;
end
$function$;
revoke all on function public.archive_units(p_unit_ids uuid[], p_reason text) from public, anon, authenticated, service_role;
grant execute on function public.archive_units(p_unit_ids uuid[], p_reason text) to authenticated;

CREATE OR REPLACE FUNCTION public.record_sign_in()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not exists (select 1 from public.users where id = v_user) then
    return;  -- a portal identity or no session: not a workspace sign-in
  end if;
  if exists (
    select 1 from public.sign_in_events
     where user_id = v_user and signed_in_at > now() - interval '1 minute'
  ) then
    return;
  end if;
  insert into public.sign_in_events (user_id) values (v_user);
end
$function$;
revoke all on function public.record_sign_in() from public, anon, authenticated, service_role;
grant execute on function public.record_sign_in() to authenticated;

CREATE OR REPLACE FUNCTION app.unit_is_earning(p_unit_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (
           select 1 from public.contracts c
            where c.unit_id = p_unit_id and c.deleted_at is null
              and c.status in ('active', 'expiring'))
      or exists (
           select 1
             from public.unit_sale_installments i
             join public.unit_sale_listings l on l.id = i.listing_id
            where l.unit_id = p_unit_id and l.deleted_at is null and l.status = 'sold'
              and i.deleted_at is null and i.status in ('due', 'partially_paid'))
      or exists (
           select 1 from public.unit_sale_listings l
            where l.unit_id = p_unit_id and l.deleted_at is null
              and l.status = 'under_offer')
      or exists (
           select 1 from public.units u
            where u.id = p_unit_id
              and (u.status = 'reserved' or u.availability = 'reserved'))
$function$;
revoke all on function app.unit_is_earning(p_unit_id uuid) from public, anon, authenticated, service_role;
grant execute on function app.unit_is_earning(p_unit_id uuid) to service_role;

CREATE OR REPLACE FUNCTION app.ramp_full_price_from(p_op org_products)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
           when (p_op).ramp_up_months > 0 and (p_op).ramp_up_ends_at is not null
             then (date_trunc('month', (p_op).ramp_up_ends_at) + interval '1 month')::date
         end
$function$;
revoke all on function app.ramp_full_price_from(p_op org_products) from public, anon, authenticated, service_role;
grant execute on function app.ramp_full_price_from(p_op org_products) to service_role;

CREATE OR REPLACE FUNCTION app.ramp_applies(p_op org_products, p_on date)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(
           (p_op).ramp_up_months > 0
           and (p_op).ramp_up_started_at is not null
           and p_on >= date_trunc('month', (p_op).ramp_up_started_at)::date
           and p_on < app.ramp_full_price_from(p_op),
           false)
$function$;
revoke all on function app.ramp_applies(p_op org_products, p_on date) from public, anon, authenticated, service_role;
grant execute on function app.ramp_applies(p_op org_products, p_on date) to service_role;

CREATE OR REPLACE FUNCTION public.run_ramp_credits(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_month   date := date_trunc('month', p_now at time zone 'Asia/Muscat')::date;
  v_next    date := (date_trunc('month', p_now at time zone 'Asia/Muscat') + interval '1 month')::date;
  v_count   integer := 0;
  v_total   integer;
  v_earning integer;
  v_saving  bigint;
  r         public.org_products;
begin
  if not app.is_billing_caller() then
    raise exception 'ramp-up credits are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    select op.*
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.status = 'active'
       and op.billing_cycle = 'annual'
       and not o.is_demo
       and not o.demo_sandbox
       and o.subscription_status in ('active', 'past_due')
  loop
    continue when not app.ramp_applies(r, v_month);
    continue when exists (
      select 1 from public.subscription_adjustments a
       where a.org_id = r.org_id and a.kind = 'ramp_credit' and a.period_from = v_month
    );

    select s.unit_count, coalesce(s.earning_count, s.unit_count)
      into v_total, v_earning
      from public.unit_count_snapshots s
     where s.org_id = r.org_id
       and date_trunc('month', s.counted_at at time zone 'Asia/Muscat') = v_month
     order by s.counted_at desc
     limit 1;
    continue when v_total is null;

    v_saving := greatest(
                  app.product_month_baisa(r, v_total, v_month)
                    - app.product_month_baisa(r, least(v_earning, v_total), v_month),
                  0);
    continue when v_saving = 0;

    insert into public.subscription_adjustments
      (org_id, kind, units, rate_baisa, amount_baisa, period_from, period_to)
    values
      (r.org_id, 'ramp_credit', greatest(v_total - least(v_earning, v_total), 1),
       app.product_rate_baisa(r, v_total, v_month), v_saving, v_month, v_next);
    v_count := v_count + 1;
  end loop;

  return v_count;
end
$function$;
revoke all on function public.run_ramp_credits(p_now timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.run_ramp_credits(p_now timestamp with time zone) to authenticated;
grant execute on function public.run_ramp_credits(p_now timestamp with time zone) to service_role;

CREATE OR REPLACE FUNCTION public.generate_billing_notices(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_count integer := 0;
  v_rows  integer;
  v_out   jsonb;
  v_stage integer;
  v_days  integer;
  r       record;
begin
  if not app.is_billing_caller() then
    raise exception 'billing notices are a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    select op.org_id
      from public.org_products op
      join public.organizations o on o.id = op.org_id
     where op.product = 'property'
       and op.status in ('active', 'past_due')
       and o.subscription_status in ('active', 'past_due')
       and not o.is_demo
       and not o.demo_sandbox
  loop
    v_out := app.subscription_outlook(r.org_id, p_now);
    continue when v_out is null;

    if coalesce((v_out ->> 'rate_rise')::boolean, false) then
      insert into public.notifications
        (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
         entity_type, entity_id, dedupe_key)
      select r.org_id, u.id, 'billing_rate_rise',
             'Your per-unit rate changes on ' || (v_out ->> 'next_count_on'),
             'سعر الوحدة يتغير في ' || (v_out ->> 'next_count_on'),
             'Your active units dropped to ' || (v_out ->> 'live_active')
               || ' — the rate will be recalculated to ' || (v_out ->> 'next_rate_baisa')
               || ' baisa on ' || (v_out ->> 'next_count_on') || '.',
             'تنبيه: عدد وحداتك النشطة انخفض إلى ' || (v_out ->> 'live_active')
               || ' — سيُعاد حساب السعر إلى ' || (v_out ->> 'next_rate_baisa')
               || ' بيسة في ' || (v_out ->> 'next_count_on'),
             'organization', r.org_id,
             'billing_rate_rise:' || (v_out ->> 'next_count_on') || ':' || (v_out ->> 'next_rate_baisa')
        from public.user_product_roles upr
        join public.users u on u.id = upr.user_id and u.org_id = upr.org_id and u.is_active
       where upr.org_id = r.org_id and upr.product = 'property' and upr.role = 'owner'
      on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
      do nothing;
      get diagnostics v_rows = row_count;
      v_count := v_count + v_rows;
    end if;

    v_days := (v_out ->> 'ramp_days_left')::integer;
    if coalesce((v_out ->> 'ramp_active')::boolean, false) and v_days is not null and v_days <= 30 then
      v_stage := case when v_days <= 3 then 3 when v_days <= 14 then 14 else 30 end;
      insert into public.notifications
        (org_id, user_id, type, title_en, title_ar, body_en, body_ar,
         entity_type, entity_id, dedupe_key)
      select r.org_id, u.id, 'billing_ramp_ending',
             'Your ramp-up offer ends on ' || (v_out ->> 'ramp_full_price_from'),
             'ينتهي عرض البداية في ' || (v_out ->> 'ramp_full_price_from'),
             'Your ramp-up offer ends on ' || (v_out ->> 'ramp_full_price_from')
               || ' — your bill will be '
               || to_char(coalesce((v_out ->> 'ramp_month_after')::bigint, 0) / 1000.0, 'FM999999990.000')
               || ' OMR instead of '
               || to_char(coalesce((v_out ->> 'ramp_month_now')::bigint, 0) / 1000.0, 'FM999999990.000')
               || ' OMR.',
             'ينتهي عرض البداية في ' || (v_out ->> 'ramp_full_price_from')
               || ' — ستصبح فاتورتك '
               || to_char(coalesce((v_out ->> 'ramp_month_after')::bigint, 0) / 1000.0, 'FM999999990.000')
               || ' ر.ع. بدلًا من '
               || to_char(coalesce((v_out ->> 'ramp_month_now')::bigint, 0) / 1000.0, 'FM999999990.000')
               || ' ر.ع.',
             'organization', r.org_id,
             'billing_ramp_ending:' || (v_out ->> 'ramp_full_price_from') || ':' || v_stage
        from public.user_product_roles upr
        join public.users u on u.id = upr.user_id and u.org_id = upr.org_id and u.is_active
       where upr.org_id = r.org_id and upr.product = 'property' and upr.role = 'owner'
      on conflict (org_id, user_id, dedupe_key) where dedupe_key is not null
      do nothing;
      get diagnostics v_rows = row_count;
      v_count := v_count + v_rows;
    end if;
  end loop;

  return v_count;
end
$function$;
revoke all on function public.generate_billing_notices(p_now timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.generate_billing_notices(p_now timestamp with time zone) to service_role;

CREATE OR REPLACE FUNCTION public.admin_grant_ramp_up(p_org_id uuid, p_months integer, p_reason text, p_start date DEFAULT NULL::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_start  date := coalesce(p_start, (now() at time zone 'Asia/Muscat')::date);
  v_months integer := coalesce(p_months, 3);
  v_op     public.org_products;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;
  if v_months < 1 or v_months > 6 then
    raise exception 'a ramp-up runs 1 to 6 months; longer is an agreed rate'
      using errcode = 'check_violation', hint = 'months';
  end if;
  if v_reason is null then
    raise exception 'a ramp-up needs its reason'
      using errcode = 'check_violation', hint = 'reason_required';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'a reason is at most 500 characters' using errcode = 'check_violation';
  end if;

  select * into v_op from public.org_products
   where org_id = p_org_id and product = 'property'
   for update;
  if v_op.id is null then
    raise exception 'organisation % has no property subscription', p_org_id
      using errcode = 'foreign_key_violation';
  end if;
  if v_op.ramp_up_months > 0 or v_op.ramp_up_started_at is not null then
    raise exception 'this office has had its ramp-up; it is granted once'
      using errcode = 'check_violation', hint = 'already_granted';
  end if;

  update public.org_products
     set ramp_up_months     = v_months,
         ramp_up_started_at = v_start,
         ramp_up_ends_at    = (v_start + make_interval(months => v_months) - interval '1 day')::date,
         ramp_up_granted_by = auth.uid(),
         ramp_up_reason     = v_reason,
         updated_at         = now()
   where id = v_op.id;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    p_org_id, auth.uid(), 'subscription_ramp_up_granted', 'organization', p_org_id,
    jsonb_build_object('months', v_months, 'start', v_start, 'reason', v_reason),
    app.request_ip(), app.request_user_agent()
  );
end
$function$;
revoke all on function public.admin_grant_ramp_up(p_org_id uuid, p_months integer, p_reason text, p_start date) from public, anon, authenticated, service_role;
grant execute on function public.admin_grant_ramp_up(p_org_id uuid, p_months integer, p_reason text, p_start date) to authenticated;
grant execute on function public.admin_grant_ramp_up(p_org_id uuid, p_months integer, p_reason text, p_start date) to service_role;

CREATE OR REPLACE FUNCTION public.admin_ramp_ups()
 RETURNS TABLE(org_id uuid, slug text, name_en text, name_ar text, cycle text, months integer, started_at date, full_price_from date, reason text, state text, saving_baisa bigint, retained boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_today date := (now() at time zone 'Asia/Muscat')::date;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  select o.id,
         o.slug,
         o.name_en,
         o.name_ar,
         op.billing_cycle::text,
         op.ramp_up_months,
         op.ramp_up_started_at,
         app.ramp_full_price_from(op),
         op.ramp_up_reason,
         case
           when v_today >= app.ramp_full_price_from(op) then 'ended'
           when v_today < op.ramp_up_started_at then 'upcoming'
           else 'active'
         end,
         case
           when v_today < app.ramp_full_price_from(op) and v_today >= op.ramp_up_started_at
             then (app.subscription_outlook(o.id, now()) ->> 'ramp_saving_baisa')::bigint
         end,
         case
           when v_today >= app.ramp_full_price_from(op)
             then o.subscription_status not in ('cancelled', 'read_only')
                  and exists (
                    select 1 from public.subscription_invoices si
                     where si.org_id = o.id and si.status = 'paid'
                       and si.period_start >= app.ramp_full_price_from(op))
         end
    from public.org_products op
    join public.organizations o on o.id = op.org_id
   where op.product = 'property'
     and op.ramp_up_months > 0
     and not o.is_demo
     and not o.demo_sandbox
   order by app.ramp_full_price_from(op), o.slug;
end
$function$;
revoke all on function public.admin_ramp_ups() from public, anon, authenticated, service_role;
grant execute on function public.admin_ramp_ups() to authenticated;
grant execute on function public.admin_ramp_ups() to service_role;

CREATE OR REPLACE FUNCTION public.admin_account_flags()
 RETURNS TABLE(org_id uuid, slug text, name_en text, name_ar text, flag text, metric numeric, detail jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;

  return query
  with orgs as (
    select o.id, o.slug, o.name_en, o.name_ar
      from public.organizations o
     where not o.is_demo and not o.demo_sandbox
       and o.subscription_status <> 'cancelled'
  ),
  counts as (
    select u.org_id,
           count(*) filter (where u.archived_at is null)::numeric     as active,
           count(*) filter (where u.archived_at is not null)::numeric as archived
      from public.units u
     where u.deleted_at is null and not app.is_income_source(u.type)
     group by u.org_id
  ),
  raised as (
    -- archived > 10 × active, and archived > 50
    select o.id as oid, 'archive_ratio'::text as f, c.archived as m,
           jsonb_build_object('active', c.active, 'archived', c.archived) as d
      from orgs o join counts c on c.org_id = o.id
     where c.archived > 50 and c.archived > 10 * c.active
    union all
    -- 20+ units archived within 24 hours
    select o.id, 'bulk_archive', count(*)::numeric,
           jsonb_build_object('archived_24h', count(*))
      from orgs o join public.unit_archive_events e on e.org_id = o.id
     where e.action = 'archived' and e.created_at > now() - interval '24 hours'
     group by o.id
    having count(*) >= 20
    union all
    -- documents uploaded, or owner/tenant records edited, on archived units in 30 days
    select o.id, 'archived_activity', (coalesce(dd.n, 0) + coalesce(ee.n, 0))::numeric,
           jsonb_build_object('documents', coalesce(dd.n, 0), 'record_edits', coalesce(ee.n, 0))
      from orgs o
      left join lateral (
        select count(*) as n
          from public.documents doc
          join public.units au on au.id = doc.entity_id and au.archived_at is not null
         where doc.org_id = o.id and doc.entity_type = 'unit' and doc.deleted_at is null
           and doc.created_at > now() - interval '30 days'
      ) dd on true
      left join lateral (
        select count(*) as n
          from public.audit_log al
         where al.org_id = o.id and al.action = 'updated'
           and al.created_at > now() - interval '30 days'
           and (
             (al.entity_type = 'tenants' and exists (
                select 1 from public.contracts c join public.units au on au.id = c.unit_id
                 where c.tenant_id = al.entity_id and au.archived_at is not null))
             or (al.entity_type = 'owners' and exists (
                select 1 from public.unit_owners uo join public.units au on au.id = uo.unit_id
                 where uo.owner_id = al.entity_id and au.archived_at is not null))
           )
      ) ee on true
     where coalesce(dd.n, 0) + coalesce(ee.n, 0) > 0
    union all
    -- 15+ sign-ins in 30 days while 95%+ of units are archived
    select o.id, 'dormant_heavy_use', s.n::numeric,
           jsonb_build_object('sign_ins_30d', s.n, 'active', c.active, 'archived', c.archived)
      from orgs o
      join counts c on c.org_id = o.id
      join lateral (
        select count(*) as n
          from public.sign_in_events se
          join public.users usr on usr.id = se.user_id
         where usr.org_id = o.id and se.signed_in_at > now() - interval '30 days'
      ) s on true
     where s.n >= 15 and c.archived + c.active > 0
       and c.archived >= 0.95 * (c.archived + c.active)
    union all
    -- billed at the minimum while holding 200+ archived units
    select o.id, 'floor_with_scale', c.archived,
           jsonb_build_object('archived', c.archived, 'active', c.active)
      from orgs o join counts c on c.org_id = o.id
     where c.archived >= 200
       and exists (
         select 1 from public.subscription_invoice_lines l
          where l.org_id = o.id and l.line_kind = 'subscription' and l.floor_applied
            and l.created_at = (select max(l2.created_at) from public.subscription_invoice_lines l2
                                 where l2.org_id = o.id and l2.line_kind = 'subscription'))
    union all
    -- a unit archived and restored more than twice in 6 months
    select o.id, 'relisting', count(*)::numeric,
           jsonb_build_object('units', count(*))
      from orgs o
      join lateral (
        select e.unit_id
          from public.unit_archive_events e
         where e.org_id = o.id and e.action = 'restored'
           and e.created_at > now() - interval '6 months'
         group by e.unit_id
        having count(*) > 2
      ) rl on true
     group by o.id
  )
  select o.id, o.slug, o.name_en, o.name_ar, r.f, r.m, r.d
    from raised r
    join orgs o on o.id = r.oid
    left join public.account_flag_reviews fr on fr.subject_org_id = r.oid and fr.flag = r.f
   where fr.id is null or r.m >= 2 * greatest(fr.metric_at_review, 1)
   order by o.slug, r.f;
end
$function$;
revoke all on function public.admin_account_flags() from public, anon, authenticated, service_role;
grant execute on function public.admin_account_flags() to authenticated;
grant execute on function public.admin_account_flags() to service_role;

CREATE OR REPLACE FUNCTION public.admin_review_account_flag(p_org_id uuid, p_flag text, p_metric numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;
  insert into public.account_flag_reviews (subject_org_id, flag, metric_at_review, reviewed_by)
  values (p_org_id, p_flag, coalesce(p_metric, 0), auth.uid())
  on conflict (subject_org_id, flag) do update
    set metric_at_review = excluded.metric_at_review,
        reviewed_by      = excluded.reviewed_by,
        reviewed_at      = now(),
        updated_at       = now();
end
$function$;
revoke all on function public.admin_review_account_flag(p_org_id uuid, p_flag text, p_metric numeric) from public, anon, authenticated, service_role;
grant execute on function public.admin_review_account_flag(p_org_id uuid, p_flag text, p_metric numeric) to authenticated;
grant execute on function public.admin_review_account_flag(p_org_id uuid, p_flag text, p_metric numeric) to service_role;

CREATE OR REPLACE FUNCTION public.map_convert_to_prospect(p_kind text, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_prospect uuid;
  v_linked   boolean := false;
  v_phone    text;
  v_email    text;
  v_person   text;
  v_label    text;
  v_people   text;
  b          public.map_buildings;
  o          public.map_offices;
begin
  perform app.require_affiliate_admin(true);

  if p_kind = 'office' then
    select * into o from public.map_offices where id = p_id and deleted_at is null for update;
    if o.id is null then
      raise exception 'office % is not on the map', p_id using errcode = 'foreign_key_violation';
    end if;
    if o.prospect_id is not null then
      return jsonb_build_object('id', o.prospect_id, 'linked', true);
    end if;
    v_phone := coalesce(o.phone, o.phone_2);
    v_label := concat_ws(' — ', coalesce(o.name, 'مكتب عقاري'), coalesce(o.area, o.wilayat));
  else
    select * into b from public.map_buildings where id = p_id and deleted_at is null for update;
    if b.id is null then
      raise exception 'pin % is not on the map', p_id using errcode = 'foreign_key_violation';
    end if;
    if b.prospect_id is not null then
      return jsonb_build_object('id', b.prospect_id, 'linked', true);
    end if;
    v_phone := coalesce(b.sign_phone, b.sign_phone_2);
    v_label := concat_ws(' — ', coalesce(b.name, 'مبنى بدون اسم'), coalesce(b.area, b.wilayat),
                         case when b.units_estimate is not null then b.units_estimate || ' وحدة' end);
  end if;

  -- the pin's contacts: the first number and the first email, the first
  -- name, and everyone listed for the notes
  select coalesce(v_phone, (array_agg(coalesce(c.phone, c.phone_2) order by c.created_at)
                              filter (where coalesce(c.phone, c.phone_2) is not null))[1]),
         (array_agg(c.email order by c.created_at) filter (where c.email is not null))[1],
         (array_agg(c.name order by c.created_at) filter (where c.name is not null))[1],
         string_agg(concat_ws(' · ', c.name, nullif(c.role, 'unknown'), c.phone, c.phone_2, c.email),
                    E'\n' order by c.created_at)
    into v_phone, v_email, v_person, v_people
    from public.map_contacts c
   where c.deleted_at is null
     and ((p_kind = 'office' and c.office_id = p_id) or (coalesce(p_kind, 'building') <> 'office' and c.building_id = p_id));

  if v_phone is null and v_email is null then
    raise exception 'a prospect needs a number or an email to reach' using errcode = 'check_violation', hint = 'no_phone';
  end if;

  if v_phone is not null and char_length(app.phone_digits(v_phone)) >= 7 then
    select p.id into v_prospect
      from public.prospects p
     where p.phone is not null
       and app.phone_digits(p.phone) = app.phone_digits(v_phone)
     order by p.created_at
     limit 1;
  end if;
  if v_prospect is null and v_email is not null then
    select p.id into v_prospect from public.prospects p where lower(p.email) = v_email order by p.created_at limit 1;
  end if;

  if v_prospect is not null then
    v_linked := true;
    update public.prospects
       set notes = left(concat_ws(E'\n', notes, '+ ' || v_label), 4000)
     where id = v_prospect;
  elsif p_kind = 'office' then
    insert into public.prospects
      (name, office_name, phone, email, area, unit_count, interest, source, stage, next_action_date, notes, locale)
    values (
      coalesce(o.contact_name, v_person, o.name, 'مكتب عقاري'), o.name, v_phone, v_email,
      left(coalesce(o.area, o.wilayat), 120), o.buildings_claimed,
      case o.business_type when 'rental' then 'rental' when 'sales' then 'sales'
                           when 'both' then 'both' end,
      'field_map', 'lead', (now() at time zone 'Asia/Muscat')::date + 1,
      left(concat_ws(E'\n', v_label, o.address_note, o.notes, v_people), 4000), 'ar')
    returning id into v_prospect;
  else
    insert into public.prospects
      (name, office_name, phone, email, area, unit_count, interest, source, stage, next_action_date, notes, locale)
    values (
      coalesce(b.contact_name, v_person, b.company_name, b.name, 'مبنى بدون اسم'), b.company_name, v_phone, v_email,
      left(coalesce(b.area, b.wilayat), 120), b.units_estimate,
      case b.offers when 'rent' then 'rental' when 'sale' then 'sales' when 'both' then 'both' end,
      'field_map', 'lead', (now() at time zone 'Asia/Muscat')::date + 1,
      left(concat_ws(E'\n', v_label, b.address_note, b.sign_text, b.notes, v_people), 4000), 'ar')
    returning id into v_prospect;
  end if;

  if p_kind = 'office' then
    update public.map_offices set prospect_id = v_prospect, updated_at = now() where id = p_id;
  else
    update public.map_buildings set prospect_id = v_prospect, updated_at = now() where id = p_id;
  end if;
  return jsonb_build_object('id', v_prospect, 'linked', v_linked);
end
$function$;
revoke all on function public.map_convert_to_prospect(p_kind text, p_id uuid) from public, anon, authenticated, service_role;
grant execute on function public.map_convert_to_prospect(p_kind text, p_id uuid) to authenticated;
grant execute on function public.map_convert_to_prospect(p_kind text, p_id uuid) to service_role;
reset check_function_bodies;

-- ── views as 0070 had them ──────────────────────────────────────────────────

create view public.org_billing with (security_barrier=true, security_invoker=false) as
 SELECT id,
    slug,
    custom_domain,
    subscription_status,
    billing_cycle,
    billed_units,
    unit_rate_baisa,
    trial_ends_at,
    current_period_start,
    current_period_end,
    grace_period_ends_at,
    cancel_at_period_end,
    cancellation_requested_at,
    cancellation_reason
   FROM organizations o
  WHERE id = app.current_org_id() AND app.has_org_role('owner'::product_role) OR app.is_platform_admin() AND NOT demo_sandbox;
revoke all on table public.org_billing from public, anon, authenticated, service_role;
grant select on table public.org_billing to authenticated;
grant select on table public.org_billing to service_role;
create view public.org_product_billing with (security_barrier=true, security_invoker=false) as
 SELECT id,
    org_id,
    product,
    status,
    billed_quantity,
    unit_rate_baisa,
    billing_cycle,
    activated_at,
    current_period_start,
    current_period_end,
    cancelled_at,
    archived_quantity,
    custom_rate_baisa,
    custom_rate_until,
    floor_baisa,
    cap_baisa,
        CASE
            WHEN app.is_platform_admin() THEN discount_reason
            ELSE NULL::text
        END AS discount_reason
   FROM org_products p
  WHERE org_id = app.current_org_id() AND app.has_org_role('owner'::product_role) OR app.is_platform_admin() AND NOT (EXISTS ( SELECT 1
           FROM organizations o
          WHERE o.id = p.org_id AND o.demo_sandbox));
revoke all on table public.org_product_billing from public, anon, authenticated, service_role;
grant select on table public.org_product_billing to authenticated;
grant select on table public.org_product_billing to service_role;

-- ── triggers and policies as 0070 had them ──────────────────────────────────

CREATE TRIGGER unit_count_snapshots_touch_updated_at BEFORE UPDATE ON public.unit_count_snapshots FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER unit_archive_events_touch_updated_at BEFORE UPDATE ON public.unit_archive_events FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER subscription_adjustments_touch_updated_at BEFORE UPDATE ON public.subscription_adjustments FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER account_flag_reviews_touch_updated_at BEFORE UPDATE ON public.account_flag_reviews FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER units_record_archive_event AFTER INSERT OR UPDATE OF archived_at ON public.units FOR EACH ROW EXECUTE FUNCTION app.record_unit_archive_event();
alter table public.unit_count_snapshots enable row level security;
alter table public.unit_count_snapshots force row level security;
create policy unit_count_snapshots_owner_select on public.unit_count_snapshots as permissive for select to authenticated using (((org_id = app.current_org_id()) AND app.has_org_role('owner'::product_role)));
create policy unit_count_snapshots_platform_select on public.unit_count_snapshots as permissive for select to authenticated using (app.is_platform_admin());
create policy unit_count_snapshots_platform_insert on public.unit_count_snapshots as permissive for insert to authenticated with check (app.is_platform_admin());
alter table public.unit_archive_events enable row level security;
alter table public.unit_archive_events force row level security;
create policy unit_archive_events_manager_select on public.unit_archive_events as permissive for select to authenticated using (((org_id = app.current_org_id()) AND app.has_product_role('property'::product, 'manager'::product_role)));
create policy unit_archive_events_platform_select on public.unit_archive_events as permissive for select to authenticated using (app.has_support_session(org_id));
alter table public.sign_in_events enable row level security;
alter table public.sign_in_events force row level security;
create policy sign_in_events_platform_select on public.sign_in_events as permissive for select to authenticated using (app.is_platform_admin());
alter table public.subscription_adjustments enable row level security;
alter table public.subscription_adjustments force row level security;
create policy subscription_adjustments_owner_select on public.subscription_adjustments as permissive for select to authenticated using (((org_id = app.current_org_id()) AND app.has_org_role('owner'::product_role)));
create policy subscription_adjustments_platform_select on public.subscription_adjustments as permissive for select to authenticated using (app.is_platform_admin());
alter table public.account_flag_reviews enable row level security;
alter table public.account_flag_reviews force row level security;
create policy account_flag_reviews_platform_select on public.account_flag_reviews as permissive for select to authenticated using (app.is_platform_admin());
create policy checkout_requests_anon_insert on public.checkout_requests as permissive for insert to anon with check (((status = 'requested'::text) AND (plan_cycle = ANY (ARRAY['monthly'::text, 'annual'::text])) AND (units > 0)));

-- ── grants as 0070 had them ─────────────────────────────────────────────────

revoke all on table public.unit_count_snapshots from public, anon, authenticated, service_role;
grant select on table public.unit_count_snapshots to authenticated;
grant all on table public.unit_count_snapshots to service_role;
grant insert (id) on table public.unit_count_snapshots to authenticated;
grant insert (org_id) on table public.unit_count_snapshots to authenticated;
grant insert (counted_at) on table public.unit_count_snapshots to authenticated;
grant insert (unit_count) on table public.unit_count_snapshots to authenticated;
grant insert (note) on table public.unit_count_snapshots to authenticated;
grant insert (created_at) on table public.unit_count_snapshots to authenticated;
grant insert (updated_at) on table public.unit_count_snapshots to authenticated;
revoke all on table public.unit_archive_events from public, anon, authenticated, service_role;
grant all on table public.unit_archive_events to service_role;
grant select (id) on table public.unit_archive_events to authenticated;
grant select (org_id) on table public.unit_archive_events to authenticated;
grant select (unit_id) on table public.unit_archive_events to authenticated;
grant select (action) on table public.unit_archive_events to authenticated;
grant select (reason) on table public.unit_archive_events to authenticated;
grant select (rule) on table public.unit_archive_events to authenticated;
grant select (actor) on table public.unit_archive_events to authenticated;
grant select (created_at) on table public.unit_archive_events to authenticated;
grant select (updated_at) on table public.unit_archive_events to authenticated;
revoke all on table public.sign_in_events from public, anon, authenticated, service_role;
grant all on table public.sign_in_events to service_role;
grant select (id) on table public.sign_in_events to authenticated;
grant select (user_id) on table public.sign_in_events to authenticated;
grant select (signed_in_at) on table public.sign_in_events to authenticated;
revoke all on table public.subscription_adjustments from public, anon, authenticated, service_role;
grant all on table public.subscription_adjustments to service_role;
grant select (id) on table public.subscription_adjustments to authenticated;
grant select (org_id) on table public.subscription_adjustments to authenticated;
grant select (kind) on table public.subscription_adjustments to authenticated;
grant select (unit_id) on table public.subscription_adjustments to authenticated;
grant select (units) on table public.subscription_adjustments to authenticated;
grant select (rate_baisa) on table public.subscription_adjustments to authenticated;
grant select (amount_baisa) on table public.subscription_adjustments to authenticated;
grant select (period_from) on table public.subscription_adjustments to authenticated;
grant select (period_to) on table public.subscription_adjustments to authenticated;
grant select (invoice_id) on table public.subscription_adjustments to authenticated;
grant select (created_at) on table public.subscription_adjustments to authenticated;
grant select (updated_at) on table public.subscription_adjustments to authenticated;
revoke all on table public.account_flag_reviews from public, anon, authenticated, service_role;
grant all on table public.account_flag_reviews to service_role;
grant select (id) on table public.account_flag_reviews to authenticated;
grant select (subject_org_id) on table public.account_flag_reviews to authenticated;
grant select (flag) on table public.account_flag_reviews to authenticated;
grant select (metric_at_review) on table public.account_flag_reviews to authenticated;
grant select (reviewed_by) on table public.account_flag_reviews to authenticated;
grant select (reviewed_at) on table public.account_flag_reviews to authenticated;
grant select (created_at) on table public.account_flag_reviews to authenticated;
grant select (updated_at) on table public.account_flag_reviews to authenticated;
grant insert (billed_units) on table public.organizations to authenticated;
grant insert (unit_rate_baisa) on table public.organizations to authenticated;
grant insert (billed_quantity), update (billed_quantity) on table public.org_products to authenticated;
grant insert (unit_rate_baisa), update (unit_rate_baisa) on table public.org_products to authenticated;

select public.assert_security_invariants();
