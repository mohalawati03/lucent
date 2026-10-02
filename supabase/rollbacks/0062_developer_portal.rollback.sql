-- ROLLBACK for 0062_developer_portal.sql
--
-- Run BY HAND, only if 0062_developer_portal has to be reverted. Never place this file in
-- supabase/migrations/ (see supabase/rollbacks/README.md).
--
-- RESTORED VERBATIM: app.invitation_product and app.invitation_link_valid
-- (0006), public.accept_invitation (0041).
-- DROPPED: the four developer doors, app.developer_ids_for_current_user,
-- app.developer_building_ids, and the tables developer_members,
-- developer_buildings, developers. Every developer login stops working; the
-- availability log keeps its rows (developer_id is cleared).
-- Revoke any open 'developer_portal' invitations first: after this, 0041's
-- accept_invitation would treat one as a tenant invitation and refuse it.
--
-- BEFORE RUNNING: deploy app code from before 0062.
--
begin;


create or replace function app.invitation_product(p_role public.invitation_role)
  returns public.product
language sql
immutable
set search_path = public, pg_temp
as $fn$
  select case p_role
           when 'owner_portal'  then 'property'::public.product
           when 'tenant_portal' then 'property'::public.product
           else null::public.product
         end
$fn$;

create or replace function app.invitation_link_valid(
  p_role      public.invitation_role,
  p_entity_id uuid,
  p_product   public.product
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select case p_role
    when 'owner_portal' then app.can_reach_invitation(p_role, p_product) and exists (
      select 1 from public.owners o
       where o.id = p_entity_id
         and o.org_id = app.current_org_id()
         and o.deleted_at is null
    )
    when 'tenant_portal' then app.can_reach_invitation(p_role, p_product) and exists (
      select 1 from public.tenants t
       where t.id = p_entity_id
         and t.org_id = app.current_org_id()
         and t.deleted_at is null
    )
    -- A manager or staff invitation joins the office itself, so there is no
    -- entity to link and a value here could only be an attempt to smuggle one.
    else p_entity_id is null
  end
$fn$;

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

drop function if exists public.developer_recent_changes(uuid);
drop function if exists public.developer_set_availability(uuid, text, text);
drop function if exists public.developer_grid(uuid);
drop function if exists public.developer_portal_home();
drop function if exists app.developer_building_ids();
drop function if exists app.developer_ids_for_current_user();
alter table public.unit_availability_log drop constraint if exists unit_availability_log_developer_fk;
update public.unit_availability_log set developer_id = null where developer_id is not null;
drop table if exists public.developer_members;
drop table if exists public.developer_buildings;
drop table if exists public.developers;

select public.assert_security_invariants();

commit;
