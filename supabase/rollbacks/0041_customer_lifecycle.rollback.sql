-- ROLLBACK for 0041_customer_lifecycle.sql
--
-- Run BY HAND, only if 0041 has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- What this file does, object by object:
--
-- DROPPED OUTRIGHT (0041 created them; nothing older to restore):
--   public.subdomain_is_available(text)
--   public.provision_subscription(uuid, text, text, text, text, integer,
--     public.billing_cycle, public.language_code, text)
--   public.mark_subscription_invoice_paid(uuid, text)
--   public.owner_generate_renewal_invoice()
--   public.request_subscription_cancellation(text)
--   public.resume_subscription()
--   public.run_pending_cancellation_sweep()
--   public.admin_dismiss_checkout_request(uuid)
--   app.generate_subscription_invoice_core(uuid, date)
--   policy checkout_requests_admin_select, the authenticated SELECT grant on
--   checkout_requests, and the anon INSERT grant on its id/requested_slug
--   columns.
--
-- RESTORED TO THEIR PRE-0041 DEFINITIONS (pasted verbatim from the migration
-- files that last shipped them):
--   public.generate_subscription_invoice(uuid, date)  — 0027's definition
--     (guard back in-body; 0038 never touched this function, only the pricing
--     functions it calls, so 0027's text IS the pre-0041 state).
--   public.accept_invitation(text, uuid, text)        — 0006's definition
--     (the 'owner' branch removed).
--   app.can_reach_invitation(public.invitation_role, public.product)
--     — 0006's definition (the false-for-'owner' arm removed). ORDER MATTERS:
--     accept_invitation is restored FIRST, so no moment exists in which a
--     client session could reach an 'owner' invitation (the arm gone) while
--     an accept flow still willing to seat an owner (the branch present) is
--     live. Once both are restored, an 'owner' invitation a manager minted
--     would fall through to the tenant branch and raise — reachable, but
--     never redeemable.
--   public.guard_organization_platform_columns()      — 0033's definition
--     (the cancellation-trio block removed; the currency exemption kept).
--   public.org_billing                                — 0006's definition.
--     DROPPED and re-created rather than create-or-replace, because a replace
--     cannot remove the two columns 0041 appended; a view holds no data, so
--     the drop loses nothing, and the grants are restated right after.
--
-- LEFT IN PLACE, DELIBERATELY:
--   invitation_role value 'owner' — Postgres cannot drop an enum value. With
--     the restored accept_invitation() an open 'owner' token falls through to
--     the tenant branch and RAISES ('the tenant this invitation points at is
--     gone', linked_entity_id being null), so it cannot be redeemed as
--     anything — it errors until it expires. Revoke any open ones by hand
--     (set revoked_at) if the noise matters.
--   checkout_requests.requested_slug / notified_at / provisioned_org_id /
--     processed_at (and the requested_slug check) — dropping a column destroys
--     whatever the forward migration wrote (which subdomain a paying customer
--     asked for, which org a request became). The columns are harmless data at
--     rest with 0041's functions gone.
--   organizations.cancel_at_period_end / cancellation_requested_at /
--     cancellation_reason — same reasoning: a standing cancellation intent is
--     customer data, not schema debris. No client column grant ever named
--     them, so with the RPCs dropped nothing can write them from a client
--     token even though the restored 0033 guard no longer lists them.
--   Organisations, invoices and invitations already provisioned by 0041 —
--     they are customers, not migration artefacts.

-- ── the functions 0041 created ──────────────────────────────────────────────

drop function if exists public.subdomain_is_available(text);
drop function if exists public.provision_subscription(
  uuid, text, text, text, text, integer, public.billing_cycle, public.language_code, text
);
drop function if exists public.mark_subscription_invoice_paid(uuid, text);
drop function if exists public.owner_generate_renewal_invoice();
drop function if exists public.request_subscription_cancellation(text);
drop function if exists public.resume_subscription();
drop function if exists public.run_pending_cancellation_sweep();
drop function if exists public.admin_dismiss_checkout_request(uuid);

-- ── checkout_requests: back to insert-only, no client read ──────────────────

drop policy if exists checkout_requests_admin_select on public.checkout_requests;
revoke select on public.checkout_requests from authenticated;
revoke insert (id, requested_slug) on public.checkout_requests from anon;

-- ── generate_subscription_invoice: 0027's definition, guard in-body ─────────
-- Restored BEFORE the core is dropped so no moment exists in which the public
-- RPC delegates to a function that is gone.

create or replace function public.generate_subscription_invoice(
  p_org_id       uuid,
  p_period_start date default current_date
) returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_invoice_id  uuid;
  v_subtotal    bigint := 0;
  v_period_end  date := p_period_start;
  v_has_line    boolean := false;
  r             record;
begin
  if not app.is_billing_caller() then
    raise exception 'invoice generation is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  if not exists (select 1 from public.organizations where id = p_org_id) then
    raise exception 'no such organisation %', p_org_id using errcode = 'foreign_key_violation';
  end if;

  -- Idempotency: never a second live invoice for the same org and period.
  select id into v_invoice_id
    from public.subscription_invoices
   where org_id = p_org_id
     and period_start = p_period_start
     and status <> 'void'
   limit 1;
  if v_invoice_id is not null then
    return v_invoice_id;
  end if;

  -- The invoice period spans the longest product term on it (annual lines run 12
  -- months, monthly lines 1), so a mixed-cycle org's invoice covers to the last
  -- expiry. Compute the totals and the far period end before inserting.
  for r in
    select op.product,
           op.billed_quantity,
           op.billing_cycle,
           app.subscription_unit_rate_baisa(op.billing_cycle) as rate,
           app.subscription_cycle_months(op.billing_cycle)    as months,
           app.subscription_line_baisa(op.billed_quantity, op.billing_cycle) as amount
      from public.org_products op
     where op.org_id = p_org_id
       and op.status = 'active'
       and op.billed_quantity > 0
     order by op.product
  loop
    v_subtotal := v_subtotal + r.amount;
    v_period_end := greatest(
      v_period_end,
      (p_period_start + make_interval(months => r.months))::date
    );
    v_has_line := true;
  end loop;

  if not v_has_line then
    return null;  -- nothing active to bill
  end if;

  -- The header. invoice_number omitted → trigger assigns it. gross-and-net:
  -- tax_baisa 0, total_baisa = subtotal − discount (no discount today).
  insert into public.subscription_invoices
    (org_id, period_start, period_end, subtotal_baisa, discount_baisa,
     tax_baisa, total_baisa, status, issued_at, due_at)
  values
    (p_org_id, p_period_start, v_period_end, v_subtotal, 0,
     0, v_subtotal, 'sent', now(), p_period_start::timestamptz)
  returning id into v_invoice_id;

  -- One line per active product, denormalised org_id like every customer table.
  for r in
    select op.product,
           op.billed_quantity,
           op.billing_cycle,
           app.subscription_unit_rate_baisa(op.billing_cycle) as rate,
           app.subscription_cycle_months(op.billing_cycle)    as months,
           app.subscription_line_baisa(op.billed_quantity, op.billing_cycle) as amount
      from public.org_products op
     where op.org_id = p_org_id
       and op.status = 'active'
       and op.billed_quantity > 0
     order by op.product
  loop
    insert into public.subscription_invoice_lines
      (org_id, invoice_id, product, quantity, unit_rate_baisa,
       period_start, period_end, amount_baisa, tax_baisa, description)
    values
      (p_org_id, v_invoice_id, r.product, r.billed_quantity, r.rate,
       p_period_start, (p_period_start + make_interval(months => r.months))::date,
       r.amount, 0,
       'Lucent ' || initcap(r.product::text)
         || ' - ' || r.billed_quantity || ' units × '
         || r.rate || ' baisa/mo'
         || case when r.months > 1 then ' × ' || r.months || ' months' else '' end);
  end loop;

  return v_invoice_id;
end
$fn$;

revoke all on function public.generate_subscription_invoice(uuid, date) from public, anon;
grant execute on function public.generate_subscription_invoice(uuid, date) to authenticated, service_role;

drop function if exists app.generate_subscription_invoice_core(uuid, date);

-- ── accept_invitation: 0006's definition, no 'owner' branch ─────────────────

create or replace function public.accept_invitation(
  p_token_hash text,
  p_user_id    uuid,
  p_name       text default null
) returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_inv        public.invitations;
  v_auth_email text;
  v_holder     uuid;
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated')
     or current_user in ('anon', 'authenticated') then
    raise exception 'accept_invitation runs server-side, never from a client token'
      using errcode = 'insufficient_privilege';
  end if;

  if p_token_hash is null or btrim(p_token_hash) = '' or p_user_id is null then
    raise exception 'accept_invitation needs a token and an identity'
      using errcode = 'check_violation';
  end if;

  select * into v_inv
    from public.invitations i
   where i.token_hash = p_token_hash
     and i.accepted_at is null
     and i.revoked_at is null
     and i.expires_at > now()
     for update;

  if v_inv.id is null then
    raise exception 'no open invitation for that token'
      using errcode = 'invalid_authorization_specification';
  end if;

  select au.email into v_auth_email from auth.users au where au.id = p_user_id;
  if not found then
    raise exception 'no such identity %', p_user_id using errcode = 'foreign_key_violation';
  end if;

  if v_inv.email is null or btrim(v_inv.email) = '' then
    raise exception 'this invitation names no email address, so nothing can be bound to it'
      using errcode = 'invalid_authorization_specification';
  end if;

  if v_auth_email is null
     or lower(btrim(v_auth_email)) <> lower(btrim(v_inv.email)) then
    raise exception 'this invitation was addressed to somebody else'
      using errcode = 'invalid_authorization_specification';
  end if;

  if not exists (
    select 1 from public.organizations o
     where o.id = v_inv.org_id
       and o.subscription_status not in ('read_only', 'cancelled')
  ) then
    raise exception 'this organisation may not be written to'
      using errcode = 'insufficient_privilege';
  end if;

  if app.invitation_product(v_inv.role) is not null and not exists (
    select 1 from public.org_products op
     where op.org_id = v_inv.org_id
       and op.product = app.invitation_product(v_inv.role)
       and op.status not in ('read_only', 'cancelled')
  ) then
    raise exception 'this product may not be written to'
      using errcode = 'insufficient_privilege';
  end if;

  if v_inv.role in ('manager', 'staff') then
    insert into public.users (id, org_id, name, email, phone)
    values (
      p_user_id,
      v_inv.org_id,
      coalesce(nullif(btrim(p_name), ''), v_inv.email, v_inv.phone, 'New member'),
      v_inv.email,
      v_inv.phone
    )
    on conflict (id) do nothing;

    if not exists (
      select 1 from public.users u where u.id = p_user_id and u.org_id = v_inv.org_id
    ) then
      raise exception 'identity % already belongs to another organisation', p_user_id
        using errcode = 'unique_violation';
    end if;

    -- No role row is created here on purpose: which product the new colleague
    -- works on is a separate, explicit decision made on the team screen.

  elsif v_inv.role = 'owner_portal' then
    select o.portal_user_id into v_holder
      from public.owners o
     where o.id = v_inv.linked_entity_id
       and o.org_id = v_inv.org_id
       and o.deleted_at is null
       for update;
    if not found then
      raise exception 'the landlord this invitation points at is gone'
        using errcode = 'foreign_key_violation';
    end if;
    if v_holder is not null and v_holder <> p_user_id then
      raise exception 'this landlord already has a portal identity; revoke it before re-inviting'
        using errcode = 'unique_violation';
    end if;

    update public.owners
       set portal_user_id = p_user_id
     where id = v_inv.linked_entity_id;

  else
    select t.portal_user_id into v_holder
      from public.tenants t
     where t.id = v_inv.linked_entity_id
       and t.org_id = v_inv.org_id
       and t.deleted_at is null
       for update;
    if not found then
      raise exception 'the tenant this invitation points at is gone'
        using errcode = 'foreign_key_violation';
    end if;
    if v_holder is not null and v_holder <> p_user_id then
      raise exception 'this tenant already has a portal identity; revoke it before re-inviting'
        using errcode = 'unique_violation';
    end if;

    update public.tenants
       set portal_user_id = p_user_id
     where id = v_inv.linked_entity_id;
  end if;

  update public.invitations set accepted_at = now() where id = v_inv.id;

  return v_inv.org_id;
end
$fn$;

revoke all on function public.accept_invitation(text, uuid, text) from public, anon, authenticated;
grant execute on function public.accept_invitation(text, uuid, text) to service_role;

-- ── can_reach_invitation: 0006's definition, no false-for-'owner' arm ───────
-- Restored AFTER accept_invitation above, per the header: the arm may only
-- come off once the owner-seating branch is already gone. 0006 issued no
-- revoke/grant for this app.-schema helper, so none is restated here.

create or replace function app.can_reach_invitation(
  p_role    public.invitation_role,
  p_product public.product
) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select case
    when app.invitation_product(p_role) is not null
      then app.can_reach_portal_invitation(p_role)
    else app.can_reach_office_invitation(p_product)
  end
$fn$;

-- ── guard_organization_platform_columns: 0033's definition ──────────────────
-- The cancellation trio drops off the guard; see the header for why the
-- columns themselves stay and why that is safe.

create or replace function public.guard_organization_platform_columns() returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if current_user not in ('anon', 'authenticated')
     and coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return new;
  end if;

  if app.is_platform_admin() then
    return new;
  end if;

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

-- ── org_billing: 0006's definition ──────────────────────────────────────────

drop view if exists public.org_billing;

create view public.org_billing
with (security_barrier = true, security_invoker = false) as
select
  o.id, o.slug, o.custom_domain, o.subscription_status, o.billing_cycle,
  o.billed_units, o.unit_rate_baisa, o.trial_ends_at, o.current_period_start,
  o.current_period_end, o.grace_period_ends_at
from public.organizations o
where (o.id = app.current_org_id() and app.has_org_role('owner'))
   or app.is_platform_admin();

revoke all on public.org_billing from anon, authenticated;
grant select on public.org_billing to authenticated, service_role;

-- ── self-check ──────────────────────────────────────────────────────────────
select public.assert_security_invariants();
