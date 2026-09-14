-- Lucent Property — the CUSTOMER LIFECYCLE: checkout → provision → renew →
-- cancel, self-served end to end.
--
-- ── what this migration is ──────────────────────────────────────────────────
--
-- 0038 built the funnel's front half: an anonymous visitor asks to buy and a
-- checkout_requests row records it. Everything after that row was a founder
-- with a SQL editor. This file is the back half — the request learns which
-- subdomain the customer wants, a payment webhook turns it into a live
-- organisation with a paid first invoice and an owner invitation, the owner
-- renews and cancels from their own billing screen, and a cron retires the
-- cancellations that have run their term. Nothing here changes what anything
-- costs: the arithmetic is 0038's, reached through the same functions.
--
--   1. checkout_requests grows the lifecycle columns (requested_slug,
--      notified_at, provisioned_org_id, processed_at) and a platform-admin
--      read, so the follow-up queue is an admin screen instead of a psql
--      session.
--   2. public.subdomain_is_available() — the checkout form's live slug check.
--      THIS IS THE FIRST anon-EXECUTABLE SECURITY DEFINER FUNCTION IN THE
--      SCHEMA, and that is deliberate rather than drift: it answers one yes/no
--      question about namespace availability (plus which rule refused) and
--      returns no row data, no counts, nothing an org owns — the same class of
--      fact a browser learns anyway by trying https://{slug}.lucentsuite.com.
--      assert_security_invariants() forbids PUBLIC execute on definers, not a
--      deliberate, named anon grant; the revoke-then-grant below keeps that
--      distinction exact.
--   3. invitation_role gains 'owner', app.can_reach_invitation() refuses the
--      new value to every client session, and accept_invitation() learns to
--      mint the org owner — the one person provisioning must seat before
--      anybody exists to grant roles from the team screen.
--   4. The invoice generator splits into an app.-internal core and its public
--      guard, so provisioning and the owner's renewal button can share the
--      proven body (0027's, re-priced by 0038) without widening who may call
--      the public RPC.
--   5. public.provision_subscription() — the payment webhook's one call:
--      organisation + settings + product + paid first invoice + owner
--      invitation, atomically, idempotent under webhook retries.
--   6. public.mark_subscription_invoice_paid() — a renewal payment rolls the
--      billing period forward and re-activates.
--   7. organizations grows cancel_at_period_end / cancellation_requested_at /
--      cancellation_reason, the platform-columns guard learns to protect them,
--      and org_billing shows the owner their own pending cancellation.
--   8. Three owner-session RPCs: generate the renewal invoice, request
--      cancellation, resume. The owner acts on their own subscription and on
--      nothing else — org from the session, never from an argument.
--   9. public.run_pending_cancellation_sweep() — the daily cron that turns
--      "cancel at period end" into 0027's cancel_subscription() when the
--      period ends.
--  10. public.admin_dismiss_checkout_request() — a request that came to
--      nothing is closed, admin + aal2, the 0029 shape.
--
-- Idempotent throughout: create-or-replace functions, add-column-if-not-
-- exists, drop-and-recreate policies and constraints, revoke-before-grant on
-- every new object. Ends, like every migration from 0006 on, with
-- select public.assert_security_invariants().

-- ═══════════════════════════════════════════════════════════════════════════
--  1. checkout_requests — the funnel row learns its lifecycle
-- ═══════════════════════════════════════════════════════════════════════════
--
-- requested_slug is the subdomain the visitor picked at checkout — nullable
-- because 0038's rows predate the field and because the form degrades to not
-- asking when this migration has not landed yet. Same shape as
-- organizations.slug so nothing unclaimable is ever requested.
-- notified_at / processed_at / provisioned_org_id are Lucent's bookkeeping:
-- when the founder was told, when the request left 'requested', and which
-- organisation a provisioned request became. Status values in use from here
-- on: 'requested' | 'provisioned' | 'dismissed'.
alter table public.checkout_requests add column if not exists requested_slug text;
alter table public.checkout_requests add column if not exists notified_at timestamptz;
alter table public.checkout_requests
  add column if not exists provisioned_org_id uuid references public.organizations(id) on delete set null;
alter table public.checkout_requests add column if not exists processed_at timestamptz;

alter table public.checkout_requests
  drop constraint if exists checkout_requests_requested_slug_check;
alter table public.checkout_requests
  add constraint checkout_requests_requested_slug_check check (
    requested_slug is null
    or (requested_slug ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'
        and char_length(requested_slug) between 2 and 63)
  );

-- The anon INSERT grant, re-issued with two more columns. requested_slug is
-- obvious — the visitor authors it. `id` is not: the site needs to KNOW the
-- row it created, because the payment that follows must carry the request id
-- through the gateway and back, and the anon role deliberately cannot read
-- this table to look its own row up afterwards. Supplying the primary key at
-- insert is the one way an insert-only writer can hold a reference to what it
-- wrote. Column-named as before — never table-wide — and status/created_at
-- stay the defaults' alone.
grant insert (
  id, requested_slug, office_name, contact_name, email, phone, plan_cycle, units, locale
) on public.checkout_requests to anon;

-- 0038 said "no client reads it" because no client surface existed; the admin
-- checkout queue is that surface now. Table-wide SELECT is safe to grant
-- because the policy scopes it to the platform roster — a signed-in customer
-- holds the grant and reads zero rows. The anon insert policy is untouched.
grant select on public.checkout_requests to authenticated;

drop policy if exists checkout_requests_admin_select on public.checkout_requests;
create policy checkout_requests_admin_select on public.checkout_requests
  for select to authenticated
  using (app.is_platform_admin());

-- ═══════════════════════════════════════════════════════════════════════════
--  2. subdomain_is_available() — the checkout form's live answer
-- ═══════════════════════════════════════════════════════════════════════════
--
-- {available boolean, reason 'format' | 'reserved' | 'taken' | null}. The
-- reserved list is DUPLICATED from RESERVED_SUBDOMAINS in
-- apps/app/src/lib/supabase/org-lookup.ts — that file enforces it on the way
-- into the app, this function enforces it on the way into the namespace, and
-- THE TWO LISTS MUST BE KEPT IN SYNC BY HAND because the database cannot read
-- TypeScript. organizations.custom_domain is deliberately NOT probed here:
-- custom domains are full hostnames on the customer's own apex
-- (office.example.com), so no {slug}.lucentsuite.com can collide with one by
-- label equality, and probing them would leak which hostnames exist.
--
-- SECURITY DEFINER because organizations is RLS-forced and an anonymous
-- visitor may read no row of it — this function reads only the EXISTENCE of a
-- slug and reports a boolean, which is the same fact the browser learns by
-- visiting the subdomain. See the header for why the anon grant is safe; the
-- revoke strips PUBLIC first so the definer invariant holds.
create or replace function public.subdomain_is_available(p_slug text)
  returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_slug text := lower(btrim(coalesce(p_slug, '')));
begin
  if char_length(v_slug) not between 2 and 63
     or v_slug !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$' then
    return jsonb_build_object('available', false, 'reason', 'format');
  end if;

  -- KEEP IN SYNC with RESERVED_SUBDOMAINS in apps/app/src/lib/supabase/org-lookup.ts.
  if v_slug = any (array[
    'admin', 'api', 'app', 'assets', 'auth', 'cdn', 'mail', 'static', 'status', 'www'
  ]) then
    return jsonb_build_object('available', false, 'reason', 'reserved');
  end if;

  if exists (select 1 from public.organizations o where o.slug = v_slug) then
    return jsonb_build_object('available', false, 'reason', 'taken');
  end if;

  return jsonb_build_object('available', true, 'reason', null);
end
$fn$;

revoke all on function public.subdomain_is_available(text) from public, anon;
grant execute on function public.subdomain_is_available(text) to anon, authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  3. The 'owner' invitation — provisioning's way of seating the first person
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Adding the value and referencing it later in this same file LOOKS like the
-- classic "unsafe use of new enum value in the same transaction" error, and it
-- is not: every reference below lives inside a plpgsql function BODY, which is
-- stored as text at CREATE and only evaluates its enum literals when the
-- function first runs — after this transaction has committed. The one
-- SQL-language body below compares as text for exactly this reason (its
-- comment says why), so no statement in this file evaluates
-- 'owner'::public.invitation_role.
--
-- THE VALUE MUST BE REFUSED TO CLIENTS THE MOMENT IT EXISTS. Left alone, the
-- new value would be an escalation ladder for any property manager:
-- create_invitation() (0006) has no role whitelist — its gate is
-- app.can_reach_invitation(), whose office arm a manager passes — so a manager
-- could mint an 'owner' invitation, receive the raw token, redeem it onto any
-- identity they control, and the owner branch below would seat that identity
-- as full org owner. Nor would a whitelist inside create_invitation() alone
-- close the ladder: invitations_manager_update's WITH CHECK evaluates the same
-- can_reach_invitation() on the NEW row, and `role` sits on the client update
-- column grant, so a manager could mint a legitimate 'staff' invitation and
-- UPDATE its role to 'owner'. Both rungs run through one function, so the
-- refusal lives there: can_reach_invitation() below answers false for 'owner'
-- before it considers anything else, and accept_invitation() adds a
-- belt-and-braces provenance check on top.
alter type public.invitation_role add value if not exists 'owner';

-- app.can_reach_invitation, restated from 0006 with ONE new first arm and the
-- other arms byte-identical: 'owner' is false, for everybody, always.
--
--   (a) An 'owner' invitation is minted only by provision_subscription()
--       directly, below — no client session may mint one, reach one, or
--       re-shape another invitation into one. Because create_invitation() and
--       the invitations_manager_update policy's WITH CHECK both gate on this
--       function, the one arm closes BOTH the direct mint and the
--       staff-to-'owner' role-walk at once.
--   (b) p_role::text = 'owner', not the enum literal: a SQL-language body is
--       analyzed at CREATE, and this file adds the enum value in the same
--       transaction — a text comparison defers the new value to run time,
--       after commit, where a literal would trip over it here.
create or replace function app.can_reach_invitation(
  p_role    public.invitation_role,
  p_product public.product
) returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select case
    when p_role::text = 'owner' then false
    when app.invitation_product(p_role) is not null
      then app.can_reach_portal_invitation(p_role)
    else app.can_reach_office_invitation(p_product)
  end
$fn$;

-- accept_invitation, restated from 0006 with ONE addition: the 'owner' role,
-- guarded by the provenance check described on it below.
-- A manager/staff invitee arrives holding no product role on purpose — someone
-- who runs the product grants one on the team screen. An 'owner' invitee IS
-- that someone: provisioning mints their invitation into an organisation where
-- nobody exists yet, so if they too arrived holding nothing there would be
-- nobody to grant anything to anybody, ever. So the owner branch writes the
-- users row AND the ('property', 'owner') user_product_roles row, mirroring
-- exactly what the seed gives the demo owner (granted_by null — nobody granted
-- it, the purchase did). Every guard 0006 shipped — email binding, row lock,
-- subscription lock, the no-eviction rules — is kept byte for byte.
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

  -- The row lock is what stops one token being redeemed twice concurrently and
  -- minting two memberships from a single invitation.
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

  -- ── redemption binds to the invited identity (R5-1c) ──────────────────────
  --
  -- Holding the token is half the consent and being the addressee is the other
  -- half. Case-insensitively, because an email address is not case-sensitive in
  -- the half that matters here; btrim for the same reason. An invitation
  -- carrying no email cannot be bound to anybody and is refused.
  if v_inv.email is null or btrim(v_inv.email) = '' then
    raise exception 'this invitation names no email address, so nothing can be bound to it'
      using errcode = 'invalid_authorization_specification';
  end if;

  if v_auth_email is null
     or lower(btrim(v_auth_email)) <> lower(btrim(v_inv.email)) then
    raise exception 'this invitation was addressed to somebody else'
      using errcode = 'invalid_authorization_specification';
  end if;

  -- ── redemption respects the subscription lock (R5-6) ──────────────────────
  --
  -- §11: read_only and cancelled mean nothing is editable. Redemption writes a
  -- users row or a portal_user_id, so it is a write like every other and stops
  -- with them. app.org_is_writable() is no use here — it resolves the caller
  -- from auth.uid(), and this function runs under service_role with no user —
  -- so the organisation named on the invitation is read directly.
  if not exists (
    select 1 from public.organizations o
     where o.id = v_inv.org_id
       and o.subscription_status not in ('read_only', 'cancelled')
  ) then
    raise exception 'this organisation may not be written to'
      using errcode = 'insufficient_privilege';
  end if;

  -- A portal invitation is a write against a PRODUCT, so the product's own lock
  -- applies too, exactly as app.product_is_writable() applies it everywhere else.
  if app.invitation_product(v_inv.role) is not null and not exists (
    select 1 from public.org_products op
     where op.org_id = v_inv.org_id
       and op.product = app.invitation_product(v_inv.role)
       and op.status not in ('read_only', 'cancelled')
  ) then
    raise exception 'this product may not be written to'
      using errcode = 'insufficient_privilege';
  end if;

  if v_inv.role in ('manager', 'staff', 'owner') then
    insert into public.users (id, org_id, name, email, phone)
    values (
      p_user_id,
      v_inv.org_id,
      coalesce(nullif(btrim(p_name), ''), v_inv.email, v_inv.phone, 'New member'),
      v_inv.email,
      v_inv.phone
    )
    on conflict (id) do nothing;

    -- An identity that already works for another office cannot be pulled into
    -- this one by redeeming a token: users.org_id is single-valued, and the
    -- conflict clause above would otherwise silently report success.
    if not exists (
      select 1 from public.users u where u.id = p_user_id and u.org_id = v_inv.org_id
    ) then
      raise exception 'identity % already belongs to another organisation', p_user_id
        using errcode = 'unique_violation';
    end if;

    -- Manager and staff arrive holding no product role on purpose — the grant
    -- is a separate, explicit act on the team screen under the per-product
    -- ladder. The OWNER cannot wait for that act, because in a freshly
    -- provisioned organisation there is nobody to perform it: this row is the
    -- office's first authority, the same ('property', 'owner') row the demo
    -- seed gives its owner. granted_by stays null — the purchase granted it,
    -- not a person — and the conflict clause makes a re-redeemed token a no-op
    -- rather than an error.
    if v_inv.role = 'owner' then
      -- Belt and braces beneath app.can_reach_invitation()'s refusal. A
      -- provisioning-minted owner invitation always carries product null AND
      -- invited_by null: provision_subscription() names neither column, and
      -- the actor-stamp trigger leaves invited_by null for a non-client
      -- caller — while anything a client session minted or touched carries
      -- one or both. Such a row should be impossible now; if one arrives
      -- anyway it is refused, and the raise unwinds the users row written
      -- above along with everything else.
      if v_inv.product is not null or v_inv.invited_by is not null then
        raise exception 'an owner invitation is minted by provisioning alone'
          using errcode = 'insufficient_privilege';
      end if;

      insert into public.user_product_roles (org_id, user_id, product, role)
      values (v_inv.org_id, p_user_id, 'property', 'owner')
      on conflict (org_id, user_id, product) do nothing;
    end if;

  -- ── a live portal identity is never repointed by accepting a token ────────
  --
  -- Re-pointing a live portal identity is an explicit revoke-then-reinvite,
  -- never a side effect of somebody accepting a token. Redeeming onto the
  -- identity that is already there is allowed and is a no-op.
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

-- ═══════════════════════════════════════════════════════════════════════════
--  4. The invoice generator, split — one body, two doors
-- ═══════════════════════════════════════════════════════════════════════════
--
-- 0027's generate_subscription_invoice is exactly right and now has THREE
-- callers with three different guards: the billing jobs (is_billing_caller),
-- provisioning below (same guard, mid-function), and the owner's own renewal
-- button (owner-session guard, §8). Rather than triplicate the body or widen
-- the public RPC's guard, the body moves — verbatim, guard removed, nothing
-- else touched — into app.generate_subscription_invoice_core(), and each door
-- states its own guard before delegating. The idempotency (a second call for
-- the same live period returns the existing invoice), the race-safe
-- trigger-assigned invoice number, and the 0038 arithmetic all travel with it.
create or replace function app.generate_subscription_invoice_core(
  p_org_id       uuid,
  p_period_start date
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

-- Internal: the public wrapper below and the owner RPC in §8 are the doors, so
-- no client role calls the core by name. service_role keeps it for server-side
-- jobs; a definer caller reaches it as the owner regardless.
revoke all on function app.generate_subscription_invoice_core(uuid, date)
  from public, anon, authenticated;
grant execute on function app.generate_subscription_invoice_core(uuid, date) to service_role;

-- The public RPC, exact 0027 signature, now guard + delegate. Every existing
-- caller keeps working and keeps its guard.
create or replace function public.generate_subscription_invoice(
  p_org_id       uuid,
  p_period_start date default current_date
) returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  if not app.is_billing_caller() then
    raise exception 'invoice generation is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;
  return app.generate_subscription_invoice_core(p_org_id, p_period_start);
end
$fn$;

revoke all on function public.generate_subscription_invoice(uuid, date) from public, anon;
grant execute on function public.generate_subscription_invoice(uuid, date) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  5. provision_subscription() — a paid checkout becomes a live organisation
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The payment webhook's one call, and the whole of it: organisation, settings
-- row, property product, first invoice generated AND marked paid (the customer
-- paid at checkout — an unpaid 'sent' invoice would immediately read as owed),
-- and the owner invitation whose raw token this function returns EXACTLY once
-- — the same one-moment-of-existence rule create_invitation() states, with the
-- same token construction, so https://{slug}.{root}/invite/{token} verifies
-- against the same sha256 the accept flow computes.
--
-- IDEMPOTENT UNDER WEBHOOK RETRIES: the request row is locked first, and a
-- request already provisioned returns {already: true} with a NULL token — the
-- token existed once, on the first call, and is not re-mintable; re-inviting
-- is an explicit admin act. A plpgsql function body is atomic — any raise
-- rolls back everything it wrote — so a half-provisioned organisation cannot
-- exist.
create or replace function public.provision_subscription(
  p_request_id        uuid,
  p_slug              text,
  p_name_en           text,
  p_name_ar           text,
  p_owner_email       text,
  p_units             integer,
  p_cycle             public.billing_cycle,
  p_language          public.language_code,
  p_payment_reference text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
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
       'active', p_cycle, p_units, 650,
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
    (v_org, 'property', 'active', p_units, 650, p_cycle,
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
$fn$;

revoke all on function public.provision_subscription(
  uuid, text, text, text, text, integer, public.billing_cycle, public.language_code, text
) from public, anon;
grant execute on function public.provision_subscription(
  uuid, text, text, text, text, integer, public.billing_cycle, public.language_code, text
) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  6. mark_subscription_invoice_paid() — a renewal payment lands
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The webhook's second verb. Paying the QUEUED RENEWAL invoice — one whose
-- period starts on or after the org's current period end — is what rolls the
-- subscription forward: organizations and the property org_products row take
-- the invoice's period, status returns to 'active', and any grace window
-- closes, which is the recovery path out of past_due. Paying any other open
-- invoice (a mid-term add) just marks it paid. Webhook-retry safe: an invoice
-- already paid returns {already: true} untouched; a void one is refused — void
-- means the charge was withdrawn, and money arriving for it is a dispute for a
-- human, not a state to write.
create or replace function public.mark_subscription_invoice_paid(
  p_invoice_id uuid,
  p_reference  text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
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
$fn$;

revoke all on function public.mark_subscription_invoice_paid(uuid, text) from public, anon;
grant execute on function public.mark_subscription_invoice_paid(uuid, text) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  7. Cancellation state on organizations — columns, guard, owner's view
-- ═══════════════════════════════════════════════════════════════════════════
--
-- "Cancel at period end" is a STANDING INTENT, not a status: the org stays
-- 'active' and fully writable to the end of the paid term (§11), and the sweep
-- in §9 performs the actual cancellation when the term ends. Three columns
-- carry the intent, who-asked-when, and why.
alter table public.organizations
  add column if not exists cancel_at_period_end boolean not null default false;
alter table public.organizations
  add column if not exists cancellation_requested_at timestamptz;
alter table public.organizations
  add column if not exists cancellation_reason text;

-- The platform-columns guard, restated in full per the 0033 precedent — same
-- unconditional list, same currency exemption, ONE new conditional block. The
-- cancellation trio is client-write-protected the same way currency is: absent
-- from every client column grant, refused by this trigger, and movable only
-- through the two owner RPCs in §8, which set a transaction-local flag after
-- proving the caller is the org owner. The owner REQUESTS cancellation through
-- a door that voids the queued renewal invoice and writes an audit row; a
-- direct UPDATE would flip the flag with neither, so it stays refused.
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
$fn$;

revoke all on function public.guard_organization_platform_columns() from public, anon, authenticated;

drop trigger if exists organizations_guard_platform_columns on public.organizations;
create trigger organizations_guard_platform_columns
  before update on public.organizations
  for each row execute function public.guard_organization_platform_columns();

-- org_billing, re-created with the two columns the owner's billing screen
-- shows (cancellation_reason stays server-side — the owner wrote it and the
-- screen has no use for echoing it). create-or-replace APPENDS columns and
-- preserves the view's grants; the readers and the WHERE are byte-identical to
-- 0006's, and the revoke/grant pair is restated below anyway so a re-run of
-- this file alone leaves the grants exactly right.
create or replace view public.org_billing
with (security_barrier = true, security_invoker = false) as
select
  o.id, o.slug, o.custom_domain, o.subscription_status, o.billing_cycle,
  o.billed_units, o.unit_rate_baisa, o.trial_ends_at, o.current_period_start,
  o.current_period_end, o.grace_period_ends_at,
  o.cancel_at_period_end, o.cancellation_requested_at
from public.organizations o
where (o.id = app.current_org_id() and app.has_org_role('owner'))
   or app.is_platform_admin();

revoke all on public.org_billing from anon, authenticated;
grant select on public.org_billing to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  8. The owner's three verbs — renew, request cancellation, resume
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner-session RPCs: the organisation comes from app.current_org_id() and
-- NEVER from an argument, and app.has_org_role('owner') is asserted in-body —
-- §2 and §7 give billing to the org owner and to nobody below. SECURITY
-- DEFINER because the writes cross the column grants and the RLS a client
-- token holds; the guard is the gate the grant cannot express, exactly as the
-- billing RPCs state it. Each writes an audit row under the owner's own id.

-- The owner pays their renewal by generating the next term's invoice and
-- settling it — the invoice this mints is precisely the "queued renewal" that
-- mark_subscription_invoice_paid() rolls the period forward for. Refused when
-- a cancellation is pending (the term is ending on purpose) and outside
-- active/past_due (a read_only or cancelled org's path back runs through
-- Lucent, not through self-service). Idempotent via the core generator: asked
-- twice, it returns the same invoice.
create or replace function public.owner_generate_renewal_invoice()
  returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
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
$fn$;

revoke all on function public.owner_generate_renewal_invoice() from public, anon;
grant execute on function public.owner_generate_renewal_invoice() to authenticated, service_role;

-- Request cancellation: the intent is recorded, the queued unpaid renewal
-- invoices (period_start on or after the current term's end, still
-- sent/overdue) are voided so nothing keeps demanding money for a term the
-- customer declined, and access runs untouched to the end of the paid term.
-- Idempotent — asking again refreshes nothing and loses nothing.
create or replace function public.request_subscription_cancellation(
  p_reason text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user   uuid := auth.uid();
  v_org_id uuid := app.current_org_id();
  v_org    public.organizations;
begin
  if v_org_id is null or not app.has_org_role('owner') then
    raise exception 'cancellation is the org owner''s alone'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_org
    from public.organizations
   where id = v_org_id
     for update;

  if v_org.subscription_status = 'cancelled' then
    raise exception 'this subscription is already cancelled'
      using errcode = 'check_violation';
  end if;

  -- Transaction-local, dropped at commit or rollback either way — the same
  -- narrow door set_org_currency() opens for the currency pair.
  perform set_config('app.cancellation_change', 'on', true);

  update public.organizations
     set cancel_at_period_end      = true,
         cancellation_requested_at = coalesce(cancellation_requested_at, now()),
         cancellation_reason       = coalesce(nullif(btrim(coalesce(p_reason, '')), ''),
                                              cancellation_reason)
   where id = v_org_id;

  perform set_config('app.cancellation_change', 'off', true);

  -- The queued renewal is money asked for a term that will now never start.
  if v_org.current_period_end is not null then
    update public.subscription_invoices
       set status = 'void'
     where org_id = v_org_id
       and status in ('sent', 'overdue')
       and period_start >= v_org.current_period_end::date;
  end if;

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    v_org_id, v_user, 'subscription_cancellation_requested', 'organization', v_org_id,
    jsonb_build_object(
      'reason', nullif(btrim(coalesce(p_reason, '')), ''),
      'ends_on', v_org.current_period_end
    ),
    app.request_ip(), app.request_user_agent()
  );

  return jsonb_build_object('ends_on', v_org.current_period_end);
end
$fn$;

revoke all on function public.request_subscription_cancellation(text) from public, anon;
grant execute on function public.request_subscription_cancellation(text) to authenticated, service_role;

-- Resume: the owner changes their mind before the term ends, and the standing
-- intent is simply erased — reason and timestamp too, because a resumed
-- subscription carries no half-cancelled residue. The audit row keeps the
-- history the columns no longer do. The renewal invoice the request voided is
-- NOT resurrected: the owner mints a fresh one with the renewal button.
create or replace function public.resume_subscription()
  returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_user   uuid := auth.uid();
  v_org_id uuid := app.current_org_id();
  v_org    public.organizations;
begin
  if v_org_id is null or not app.has_org_role('owner') then
    raise exception 'resuming a subscription is the org owner''s alone'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_org
    from public.organizations
   where id = v_org_id
     for update;

  -- Once the sweep has run, the intent columns are the record of how the
  -- cancellation came about — erasing them here would report {resumed: true}
  -- while the subscription stayed cancelled. Same guard shape as the request.
  if v_org.subscription_status = 'cancelled' then
    raise exception 'this subscription is already cancelled; reinstatement runs through Lucent'
      using errcode = 'check_violation';
  end if;

  perform set_config('app.cancellation_change', 'on', true);

  update public.organizations
     set cancel_at_period_end      = false,
         cancellation_requested_at = null,
         cancellation_reason       = null
   where id = v_org_id;

  perform set_config('app.cancellation_change', 'off', true);

  insert into public.audit_log
    (org_id, user_id, action, entity_type, entity_id, after_json, ip_address, user_agent)
  values (
    v_org_id, v_user, 'subscription_cancellation_resumed', 'organization', v_org_id,
    jsonb_build_object('resumed_at', now()),
    app.request_ip(), app.request_user_agent()
  );

  return jsonb_build_object('resumed', true);
end
$fn$;

revoke all on function public.resume_subscription() from public, anon;
grant execute on function public.resume_subscription() to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  9. run_pending_cancellation_sweep() — intent becomes cancellation
-- ═══════════════════════════════════════════════════════════════════════════
--
-- The daily cron beside run_billing_grace_sweep(): every organisation whose
-- owner asked to cancel and whose paid term has now ended goes through 0027's
-- cancel_subscription() — refund window, retention deadline and audit row
-- included, nothing re-implemented. Its is_billing_caller() guard passes for
-- the same caller this one admits. Idempotent: cancel_subscription sets
-- 'cancelled', and the filter excludes cancelled orgs, so a second run finds
-- nothing. The flag itself is left standing as the record of how the
-- cancellation came about.
create or replace function public.run_pending_cancellation_sweep()
  returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_ids uuid[] := array[]::uuid[];
  r     record;
begin
  if not app.is_billing_caller() then
    raise exception 'the cancellation sweep is a billing job (platform admin or service role)'
      using errcode = 'insufficient_privilege';
  end if;

  for r in
    select o.id, o.cancellation_reason
      from public.organizations o
     where o.cancel_at_period_end
       and o.subscription_status <> 'cancelled'
       and o.current_period_end is not null
       and o.current_period_end <= now()
     order by o.current_period_end
  loop
    perform public.cancel_subscription(
      r.id,
      coalesce(r.cancellation_reason, 'requested by owner'),
      now()
    );
    v_ids := v_ids || r.id;
  end loop;

  return jsonb_build_object('cancelled_org_ids', to_jsonb(v_ids));
end
$fn$;

revoke all on function public.run_pending_cancellation_sweep() from public, anon;
grant execute on function public.run_pending_cancellation_sweep() to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════════════════
--  10. admin_dismiss_checkout_request() — closing a request that went nowhere
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Platform admin AND aal2, the 0029 shape: dismissing a purchase request is an
-- admin mutation like suspending an organisation. No audit_log row, stated
-- rather than forgotten: audit_log.org_id is NOT NULL by design and a
-- dismissed request never became an organisation, so there is no org to file
-- under — the request row itself (status, processed_at, and who may read it)
-- is the trail. Idempotent: dismissing twice is a no-op; dismissing a
-- PROVISIONED request is refused, because that customer exists and their exit
-- is a cancellation, not a queue clean-up.
create or replace function public.admin_dismiss_checkout_request(p_request_id uuid)
  returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_req public.checkout_requests;
begin
  if not app.is_platform_admin() then
    raise exception 'platform admin only' using errcode = 'insufficient_privilege';
  end if;
  if not app.session_is_aal2() then
    raise exception 'two-factor authentication is required to dismiss a checkout request'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_req
    from public.checkout_requests
   where id = p_request_id
     for update;
  if v_req.id is null then
    raise exception 'no such checkout request %', p_request_id
      using errcode = 'foreign_key_violation';
  end if;

  if v_req.status = 'dismissed' then
    return;  -- already closed; nothing to redo
  end if;
  if v_req.status = 'provisioned' then
    raise exception 'checkout request % became an organisation; cancel the subscription instead',
      p_request_id using errcode = 'check_violation';
  end if;

  update public.checkout_requests
     set status       = 'dismissed',
         processed_at = now()
   where id = p_request_id;
end
$fn$;

revoke all on function public.admin_dismiss_checkout_request(uuid) from public, anon;
grant execute on function public.admin_dismiss_checkout_request(uuid) to authenticated, service_role;

-- ── self-check ──────────────────────────────────────────────────────────────
-- Forced RLS on every table, a policy on each, PUBLIC execute revoked from
-- every definer (subdomain_is_available's grant is to anon BY NAME, which is
-- the distinction the check draws), no table-wide client write grant
-- (checkout_requests' anon INSERT stays column-named), the schema owner still
-- bypasses row security.
select public.assert_security_invariants();
