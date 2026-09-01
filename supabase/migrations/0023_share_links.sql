-- ═══════════════════════════════════════════════════════════════════════════
--  0023 — SHAREABLE DOCUMENT LINKS  (§8.15 point 3, step 11 half B)
--
--  "Share by WhatsApp, not email attachment": every owner statement (§8.9/§9)
--  and every payment receipt (§8.5) can be turned into a short, EXPIRING,
--  UNGUESSABLE link to a mobile-optimised, no-login view of that ONE document,
--  with a download option. The link is a GROWTH MECHANISM and a PUBLIC surface,
--  so the token is treated with the full care of a money surface:
--
--    · unguessable   — 64 hex chars / ~244 bits from pg_strong_random, minted
--                      server-side, the client never chooses it;
--    · hashed at rest — only sha256(token) is stored, the raw token is returned
--                      exactly ONCE at mint and exists in readable form nowhere
--                      else in the system (mirrors public.create_invitation);
--    · short-lived    — default 7 days, floor 1 hour, ceiling 30 days;
--    · revocable      — public.revoke_share_link() stamps revoked_at, terminal;
--    · scoped to ONE  — the row carries only that document's identifying params,
--      document        and the resolve path returns only them, never joined
--                      document data. A foreign / expired / revoked / unknown
--                      token resolves to zero rows → the public route 404s.
--
--  The isolation argument for the public view (no session, RLS bypassed by the
--  service role) is: the route hashes the raw token, calls resolve_share_link
--  under the service role, and regenerates the document from the STORED params
--  alone — never from anything on the query string. A receipt is read by its
--  stored payment_id; a statement is assembled by shared_statement_rows(), which
--  reads the owner_portal_* views scoped to the stored owner_id. Neither can be
--  steered to another document, because there is no document identifier on the
--  wire except the token, and the token maps to exactly one row.
-- ═══════════════════════════════════════════════════════════════════════════

-- Which document a link points at. Exactly two kinds ship in step 11.
do $do$ begin
  if not exists (select 1 from pg_type where typname = 'share_link_kind') then
    create type public.share_link_kind as enum ('statement', 'receipt');
  end if;
end $do$;

-- ── the table ───────────────────────────────────────────────────────────────
--
-- One row per minted link. The document is identified by TYPED columns, not a
-- free jsonb blob, so the check constraint below can prove at write time that a
-- statement carries an owner and a period and a receipt carries a payment —
-- there is no shape a resolve could be handed that names no document at all.
create table if not exists public.share_links (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  kind           public.share_link_kind not null,

  -- Never client-supplied. public.create_share_link() mints the token and stores
  -- only this hash; the column is on NO client grant, because whoever holds the
  -- token IS the capability — an office user who could read token_hash could
  -- replay every link ever minted.
  token_hash     text not null unique,

  -- The one document's identifying params, each scoped tight. Exactly the set
  -- the matching loader takes, and nothing more: a link leaks no more than the
  -- document it names.
  payment_id     uuid references public.payments(id)  on delete cascade,  -- receipt
  owner_id       uuid references public.owners(id)    on delete cascade,  -- statement
  building_id    uuid references public.buildings(id) on delete set null, -- statement scope (null = combined)
  period_from    date,                                                    -- statement
  period_to      date,                                                    -- statement
  -- The language the document was shared in, so the reader opens it in the tongue
  -- the office chose. null = follow the reader.
  locale         text,

  -- The office user who minted it, or null when a landlord shared their own
  -- statement from the portal (a portal identity has no public.users row).
  created_by     uuid references public.users(id) on delete set null,

  expires_at     timestamptz not null,
  revoked_at     timestamptz,
  last_viewed_at timestamptz,
  view_count     integer not null default 0,
  created_at     timestamptz not null default now(),
  -- Present for symmetry with every other customer table; a link is retired by
  -- revoked_at, and no client path deletes one.
  deleted_at     timestamptz,

  -- A row must name exactly the document its kind implies. A statement with no
  -- owner or no period, or a receipt with no payment, could never resolve to a
  -- document, so it is refused at the door rather than discovered at read time.
  constraint share_links_document_shape check (
    (kind = 'receipt'   and payment_id is not null
                        and owner_id is null and period_from is null and period_to is null)
    or
    (kind = 'statement' and owner_id is not null
                        and period_from is not null and period_to is not null
                        and payment_id is null)
  )
);

create index if not exists share_links_token_hash_idx on public.share_links (token_hash);
create index if not exists share_links_org_idx on public.share_links (org_id) where deleted_at is null;

-- ── grants: the hard-won hygiene ─────────────────────────────────────────────
--
-- A NEW public table inherits Supabase's default grants for anon and
-- authenticated. Revoke them BEFORE granting anything back, or the live
-- assert_security_invariants() rightly refuses the table (PGlite has no such
-- defaults, so its tests would never catch a missing revoke). anon holds nothing
-- anywhere in this schema; authenticated gets a COLUMN-scoped SELECT (never
-- token_hash) so the office can list and revoke its own links, and NOTHING else
-- — every mint, resolve and revoke is a SECURITY DEFINER function.
revoke all on public.share_links from anon, authenticated;

alter table public.share_links enable row level security;
alter table public.share_links force row level security;

-- Column SELECT, deliberately omitting token_hash. A manager+ may read the links
-- their own office minted (to show expiry and revoke them); nobody may read the
-- hash, and no client role may write the table at all.
grant select (
  id, org_id, kind, payment_id, owner_id, building_id, period_from, period_to,
  locale, created_by, expires_at, revoked_at, last_viewed_at, view_count,
  created_at, deleted_at
) on public.share_links to authenticated;

grant all on public.share_links to service_role;

-- The office may LIST the links it minted: same org, manager+, live rows only.
-- This is an office surface (has_product_role), never a portal one, so it names
-- no portal resolver and stays off the portal-ladder walk. The write side has no
-- policy because it has no grant: links are minted and revoked only through the
-- definer functions below.
drop policy if exists share_links_office_select on public.share_links;
create policy share_links_office_select on public.share_links
  for select to authenticated
  using (
    deleted_at is null
    and org_id = app.current_org_id()
    and app.has_product_role('property', 'manager')
  );

-- ── mint ─────────────────────────────────────────────────────────────────────
--
-- public.create_share_link(kind, params…, expires_in) — SECURITY DEFINER, so it
-- runs as the table owner and does not evaluate share_links' policies; every
-- check they would make is therefore restated in the body. It validates that the
-- caller may actually SEE the exact document before minting, so a link can only
-- ever be produced for a document the caller could already open:
--
--   · a RECEIPT is an office document (§8.5), mintable by property staff+ of the
--     org the payment belongs to;
--   · a STATEMENT is the landlord's own money (§9), mintable by that landlord
--     (owner_ids_for_current_user) OR by a property manager+ of the owner's org.
--
-- The org is NOT taken from the client. For a receipt it is app.current_org_id()
-- (an office user always has one). For a statement it is read from the owner row,
-- because a landlord signs in through the portal and has no public.users row, so
-- app.current_org_id() is null for them — the owner they are permitted to share
-- is the anchor, and owner_ids_for_current_user() is what proves it is theirs.
--
-- gen_random_uuid() twice (not gen_random_bytes): pgcrypto is absent from the
-- PGlite harness, and this is exactly public.create_invitation's proven token.
create or replace function public.create_share_link(
  p_kind        public.share_link_kind,
  p_payment_id  uuid     default null,
  p_owner_id    uuid     default null,
  p_building_id uuid     default null,
  p_period_from date     default null,
  p_period_to   date     default null,
  p_locale      text     default null,
  p_expires_in  interval default interval '7 days'
) returns table (share_id uuid, token text)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org        uuid;
  v_token      text;
  v_id         uuid;
  v_created_by uuid := (select u.id from public.users u where u.id = auth.uid());
begin
  -- A bearer credential with no meaningful expiry is a standing key; one that
  -- expires before it can be read is a support ticket. Same bounds as an
  -- invitation.
  if p_expires_in is null
     or p_expires_in < interval '1 hour'
     or p_expires_in > interval '30 days' then
    raise exception 'a share link lasts between an hour and thirty days'
      using errcode = 'check_violation';
  end if;

  if p_kind = 'receipt' then
    if p_payment_id is null then
      raise exception 'a receipt link must name a payment'
        using errcode = 'check_violation';
    end if;

    v_org := app.current_org_id();
    if v_org is null or not app.has_product_role('property', 'staff') then
      raise exception 'only the office may share a receipt'
        using errcode = 'insufficient_privilege';
    end if;

    -- The payment must belong to the caller's own office. Definer bypasses RLS,
    -- so this org test IS the boundary a session read would have enforced.
    if not exists (
      select 1 from public.payments p
       where p.id = p_payment_id and p.org_id = v_org and p.deleted_at is null
    ) then
      raise exception 'that payment is not one this office may share'
        using errcode = 'check_violation';
    end if;

    -- Null out every statement-only field so the row cannot carry a second
    -- document's identity alongside the receipt.
    p_owner_id := null; p_building_id := null; p_period_from := null; p_period_to := null;

  elsif p_kind = 'statement' then
    if p_owner_id is null or p_period_from is null or p_period_to is null then
      raise exception 'a statement link must name an owner and a period'
        using errcode = 'check_violation';
    end if;
    if p_period_from > p_period_to then
      raise exception 'the statement period starts after it ends'
        using errcode = 'check_violation';
    end if;

    -- The org is the owner's, never the client's.
    select o.org_id into v_org
      from public.owners o
     where o.id = p_owner_id and o.deleted_at is null;
    if v_org is null then
      raise exception 'no such owner' using errcode = 'check_violation';
    end if;

    -- The caller must be able to read this owner's statement: the landlord
    -- themselves, or a property manager+ of the owner's office. This is the
    -- owner-scope predicate the owner_portal_* views enforce, restated because a
    -- definer skips them. has_product_role is the PRODUCT ladder, not the
    -- org-wide one, so this stays clean of the portal-ladder rule.
    if not (
      p_owner_id in (select app.owner_ids_for_current_user())
      or (v_org = app.current_org_id() and app.has_product_role('property', 'manager'))
    ) then
      raise exception 'you may not share this statement'
        using errcode = 'insufficient_privilege';
    end if;

    -- A named building must belong to the same office; an unknown or foreign one
    -- is refused rather than silently widening the statement's scope.
    if p_building_id is not null and not exists (
      select 1 from public.buildings b
       where b.id = p_building_id and b.org_id = v_org and b.deleted_at is null
    ) then
      raise exception 'that building is not in this office'
        using errcode = 'check_violation';
    end if;

    p_payment_id := null;

  else
    raise exception 'unknown share link kind' using errcode = 'check_violation';
  end if;

  v_token := replace(gen_random_uuid()::text, '-', '')
          || replace(gen_random_uuid()::text, '-', '');

  insert into public.share_links
    (org_id, kind, payment_id, owner_id, building_id, period_from, period_to,
     locale, created_by, token_hash, expires_at)
  values (
    v_org, p_kind, p_payment_id, p_owner_id, p_building_id, p_period_from, p_period_to,
    nullif(btrim(coalesce(p_locale, '')), ''),
    v_created_by,
    encode(sha256(convert_to(v_token, 'utf8')), 'hex'),
    now() + p_expires_in
  )
  returning id into v_id;

  return query select v_id, v_token;
end
$fn$;

revoke all on function public.create_share_link(
  public.share_link_kind, uuid, uuid, uuid, date, date, text, interval
) from public, anon;
grant execute on function public.create_share_link(
  public.share_link_kind, uuid, uuid, uuid, date, date, text, interval
) to authenticated, service_role;

-- ── revoke ───────────────────────────────────────────────────────────────────
--
-- Terminal, and the correct answer to a link that may have leaked. Gated exactly
-- like mint — whoever could mint the link, or read the document, may retire it —
-- so a landlord can revoke their own statement link and the office can revoke any
-- link in its org. An unknown id is a no-op, never an error, so the surface
-- leaks nothing about which ids exist. Returns void: the generic foreign-scope
-- probe calls this with another org's ids and must never get a `true` back.
create or replace function public.revoke_share_link(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org     uuid;
  v_kind    public.share_link_kind;
  v_owner   uuid;
begin
  select s.org_id, s.kind, s.owner_id
    into v_org, v_kind, v_owner
    from public.share_links s
   where s.id = p_id and s.deleted_at is null;

  -- Unknown, already gone, or not the caller's to touch: a silent no-op, never a
  -- raise. A raise here would be an existence oracle — it would tell a stranger
  -- which share-link ids are real — so a caller who may not revoke this link is
  -- indistinguishable from a link that does not exist. Whoever could mint the
  -- link, or read the document behind it, may retire it: a landlord their own
  -- statement, the office any link in its org.
  if v_org is null then
    return;
  end if;

  if v_kind = 'statement' then
    if not (
      v_owner in (select app.owner_ids_for_current_user())
      or (v_org = app.current_org_id() and app.has_product_role('property', 'manager'))
    ) then
      return;
    end if;
  else
    if not (v_org = app.current_org_id() and app.has_product_role('property', 'staff')) then
      return;
    end if;
  end if;

  update public.share_links
     set revoked_at = now()
   where id = p_id and revoked_at is null;
end
$fn$;

revoke all on function public.revoke_share_link(uuid) from public, anon;
grant execute on function public.revoke_share_link(uuid) to authenticated, service_role;

-- ── resolve (the public, no-login path) ──────────────────────────────────────
--
-- The ONLY thing the public route calls to turn a token into a document. It is
-- granted to service_role ALONE — no authenticated or anon execute — because the
-- route runs it with the admin client, having hashed the raw token itself so the
-- raw token never reaches a query that might log. It takes the HASH, never the
-- raw token.
--
-- It returns the document's identifying params and org, and ONLY when the link
-- is live: not revoked, not deleted, not expired. Any other token — foreign,
-- expired, revoked, unknown, malformed hash — matches no row, so zero rows come
-- back and the route shows the clean "expired" page. It never returns joined
-- document data; regenerating the document is the route's job, from these params.
--
-- The same statement that reads the row bumps its view counter, so a resolve is
-- recorded whether it ends in a page view or a download, and a link that never
-- resolves is never counted.
create or replace function public.resolve_share_link(p_token_hash text)
returns table (
  org_id      uuid,
  kind        public.share_link_kind,
  payment_id  uuid,
  owner_id    uuid,
  building_id uuid,
  period_from date,
  period_to   date,
  locale      text
)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
begin
  if p_token_hash is null or btrim(p_token_hash) = '' then
    return;
  end if;

  return query
    update public.share_links s
       set view_count = s.view_count + 1,
           last_viewed_at = now()
     where s.token_hash = p_token_hash
       and s.revoked_at is null
       and s.deleted_at is null
       and s.expires_at > now()
    returning s.org_id, s.kind, s.payment_id, s.owner_id, s.building_id,
              s.period_from, s.period_to, s.locale;
end
$fn$;

revoke all on function public.resolve_share_link(text) from public, anon, authenticated;
grant execute on function public.resolve_share_link(text) to service_role;

-- ── statement figures for the public view ────────────────────────────────────
--
-- A receipt regenerates cleanly under the service role: it reads base tables
-- (payments, contracts, tenants, units, buildings) whose only boundary is RLS,
-- which the service role bypasses, so the stored payment_id is enough. A
-- STATEMENT does not: the owner_portal_* views (0007) filter every row through
-- app.can_read_owner_scope, which answers about auth.uid() — and the service role
-- has none, so those views return nothing to it.
--
-- Rather than re-derive §9's period-correct share arithmetic (the views are its
-- single source of truth), this function resolves the token, then enters the
-- owner's scope for the remainder of its OWN transaction by setting the request
-- claims to a property manager+ of the owner's office. can_read_owner_scope then
-- passes, and the views are read with an EXPLICIT owner_id filter, so the reader
-- sees exactly the token's one owner and no other — the impersonation unlocks the
-- predicate, the filter is what scopes the read. service_role only, HASH only; it
-- does not bump the counter (resolve_share_link already did on this request).
create or replace function public.shared_statement_rows(p_token_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org      uuid;
  v_owner    uuid;
  v_building uuid;
  v_from     date;
  v_to       date;
  v_uid      uuid;
  v_result   jsonb;
begin
  select s.org_id, s.owner_id, s.building_id, s.period_from, s.period_to
    into v_org, v_owner, v_building, v_from, v_to
    from public.share_links s
   where s.token_hash = p_token_hash
     and s.kind = 'statement'
     and s.revoked_at is null
     and s.deleted_at is null
     and s.expires_at > now();

  if v_owner is null then
    return null;
  end if;

  -- A property manager+ of the owner's office, to satisfy the view predicate.
  select u.id into v_uid
    from public.users u
    join public.user_product_roles r
      on r.user_id = u.id and r.org_id = u.org_id and r.product = 'property'
   where u.org_id = v_org
     and u.is_active
     and app.role_rank(r.role) >= app.role_rank('manager')
   order by app.role_rank(r.role) desc
   limit 1;

  if v_uid is null then
    return null; -- an office with no manager cannot have produced this document
  end if;

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_uid, 'role', 'authenticated')::text,
    true
  );

  select jsonb_build_object(
    'org_id', v_org,
    'owner_id', v_owner,
    'building_id', v_building,
    'period_from', v_from,
    'period_to', v_to,
    'buildings', (
      select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) from (
        select building_id, building_name_en, building_name_ar,
               share_percent, management_fee_percent
          from public.owner_portal_buildings
         where owner_id = v_owner
           and (v_building is null or building_id = v_building)
      ) b
    ),
    'income', (
      select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) from (
        select building_id, building_name_en, building_name_ar, unit_number,
               received_at, receipt_number, method, share_amount_baisa
          from public.owner_portal_income
         where owner_id = v_owner
           and received_at >= v_from
           and received_at < (v_to + 1)
           and (v_building is null or building_id = v_building)
         order by received_at
      ) i
    ),
    'charges', (
      select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) from (
        select building_id, building_name_en, building_name_ar, unit_number,
               due_date, share_outstanding_baisa
          from public.owner_portal_rent_charges
         where owner_id = v_owner
           and due_date >= v_from
           and due_date <= v_to
           and (v_building is null or building_id = v_building)
         order by due_date
      ) c
    ),
    'expenses', (
      select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) from (
        select building_id, building_name_en, building_name_ar, unit_number,
               expense_date, category, vendor, billable_to_owner, share_amount_baisa
          from public.owner_portal_expenses
         where owner_id = v_owner
           and expense_date >= v_from
           and expense_date <= v_to
           and (v_building is null or building_id = v_building)
         order by expense_date
      ) e
    ),
    'owner', (
      select jsonb_build_object(
        'name_en', o.name_en, 'name_ar', o.name_ar,
        'management_fee_percent', o.management_fee_percent
      )
      from public.owners o where o.id = v_owner
    ),
    'org', (
      select jsonb_build_object(
        'name_en', g.name_en, 'name_ar', g.name_ar,
        'primary_color', g.primary_color, 'cr_number', g.cr_number,
        'vat_number', g.vat_number, 'phone', g.phone, 'email', g.email,
        'address', g.address, 'logo_url', g.logo_url
      )
      from public.organizations g where g.id = v_org
    )
  ) into v_result;

  return v_result;
end
$fn$;

revoke all on function public.shared_statement_rows(text) from public, anon, authenticated;
grant execute on function public.shared_statement_rows(text) to service_role;

-- Every migration from 0006 on ends here: the one line that fails the migration
-- the moment a table lands without forced RLS, a grant widens back to table-wide,
-- a definer function is created without its revoke, or a portal path picks up the
-- org-wide ladder.
select public.assert_security_invariants();
