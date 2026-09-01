-- 0040 — a portal reader's action must not be attributed to a staff account
--
-- THE BUG THIS FIXES, stated plainly: the landlord's "share this statement"
-- button has never once worked. Not for any landlord, not since it shipped.
-- The evidence is in the table itself — every row in public.share_links is a
-- receipt link minted by office staff, and there is not a single statement
-- link, because every attempt raised and the portal showed nothing.
--
-- WHY. A landlord signs in against auth.users and deliberately has NO
-- public.users row — that is the architecture, stated out loud in
-- 0004_property_core.sql:16 and relied on by every owner_portal_* view. Every
-- `created_by`-shaped column in this schema, share_links.created_by included,
-- is a foreign key into public.users, i.e. into the OFFICE's staff directory.
--
-- public.create_share_link() already knew this. It computes
--
--     v_created_by uuid := (select u.id from public.users u where u.id = auth.uid());
--
-- which is precisely NULL for a landlord — "no staff member did this" — and
-- inserts that. But the BEFORE INSERT trigger stamp_actor_column() then threw
-- that carefully-chosen NULL away and overwrote it with the raw auth.uid(),
-- which for a landlord is an id that exists in auth.users and NOWHERE in
-- public.users. The foreign key refused it, the insert raised, the definer
-- function returned no row, and the server action reported a generic failure.
-- The function's own intent was correct all along; the trigger outranked it.
--
-- THE FIX. stamp_actor_column() now stamps the actor only when the actor IS a
-- public.users row, and NULL otherwise. NULL is not a loss of attribution here
-- — it is the honest answer to "which member of the office did this", when the
-- answer is "none of them, the landlord did it themselves", and the row still
-- records WHO the link is for in owner_id. Nothing else can supply that
-- attribution, because a portal reader has no staff identity to record.
--
-- BLAST RADIUS, measured rather than assumed. Seven tables carry this trigger
-- (documents, invitations, payment_gateway_connections, payments,
-- platform_admins, share_links, user_product_roles). None of them grants INSERT
-- to `authenticated`, and no INSERT policy on any of them names a portal
-- identity, so the only way a portal session's auth.uid() ever reaches this
-- trigger is through a SECURITY DEFINER function — and share_links is the only
-- such path that exists today. For every staff write, auth.uid() IS a
-- public.users row, so the lookup succeeds and the stamped value is byte-for-
-- byte what it was before. This migration changes behaviour in exactly one
-- case: the one that is currently broken.
--
-- WHAT IS NOT RELAXED. The caller still cannot choose its own attribution: a
-- client-supplied value that differs from the session's actor is still refused,
-- and the column is still write-once on UPDATE. Both guards are restated below
-- unchanged. This migration adds no grant, no policy, and no column.
--
-- Idempotent: create or replace only.

create or replace function public.stamp_actor_column()
returns trigger
language plpgsql
as $function$
declare
  v_column text := tg_argv[0];
  v_new    jsonb;
  v_sent   uuid;
  v_prev   uuid;
  -- THE ONE CHANGED LINE. auth.uid() is the SESSION; the actor is that session
  -- only if it is a member of the office. A landlord or a tenant signs in
  -- against auth.users with no public.users row, so for them this is NULL —
  -- which is what every column this trigger writes is declared to accept, and
  -- what the FK into public.users requires. Reading it through public.users
  -- also means the value can never be an id that column cannot hold.
  v_actor  uuid := (select u.id from public.users u where u.id = auth.uid());
begin
  if not app.attribution_is_client() then
    return new;
  end if;

  v_new  := to_jsonb(new);
  v_sent := nullif(v_new ->> v_column, '')::uuid;

  if tg_op = 'INSERT' then
    -- Unchanged: attribution is recorded from the session, never chosen by the
    -- caller. A client that sends a value must send its own, and a portal
    -- session (v_actor null) may therefore send none at all.
    if v_sent is not null and v_sent is distinct from v_actor then
      raise exception '%.% is recorded from the session, not chosen by the caller',
        tg_table_name, v_column
        using errcode = 'insufficient_privilege';
    end if;
    return jsonb_populate_record(new, jsonb_build_object(v_column, v_actor));
  end if;

  -- Unchanged: write-once. The column is set when the row is created and never
  -- edited afterwards.
  v_prev := nullif(to_jsonb(old) ->> v_column, '')::uuid;
  if v_sent is distinct from v_prev then
    raise exception '%.% is recorded once, when the row is created',
      tg_table_name, v_column
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end
$function$;

select public.assert_security_invariants();
