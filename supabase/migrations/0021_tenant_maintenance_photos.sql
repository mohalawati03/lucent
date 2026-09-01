-- 0021_tenant_maintenance_photos.sql
--
-- Step 8, the tenant portal (§10, §8.15, §15). A tenant reporting a fault may
-- attach photos of it. This adds the one storage surface and the one write path
-- that lets them, and nothing else — the request row itself is already written
-- by the tenant through maintenance_requests_tenant_portal_insert (0006), which
-- PINS photo_urls to '{}': a tenant may not hand the office and the landlord a
-- raw array of URLs to render from a client token. So the photos reach the row
-- the same way a cheque image reaches a cheque — server-side, after validation —
-- and this file is the two pieces that were missing for the portal side:
--
--   1. a PRIVATE storage bucket `maintenance-photos`, scoped by an object-key
--      convention the storage RLS enforces, so a tenant may write and read only
--      their OWN request's photos and the office may read its own org's;
--   2. public.attach_maintenance_photos(request, keys) — a SECURITY DEFINER
--      writer that stamps photo_urls onto a request the caller actually owns,
--      once, while it is still open, from keys under that request's own prefix.
--
-- MUST BE APPLIED TO LIVE. It is idempotent (bucket upsert, drop-then-create
-- policies, create-or-replace function) and applied by the same packages/db
-- migrate runner as 0003..0019. It creates policies on storage.objects and a row
-- in storage.buckets, so the connection role must manage the storage schema (the
-- Supabase `postgres` role can). It adds one definer function in `public`, so it
-- re-runs public.assert_security_invariants() at the foot to prove the security
-- floor still holds.
--
-- ── the object-key convention the policies enforce ──────────────────────────
--
--   ${org_id}/${tenant_id}/${request_id}/${n}.jpg
--
-- The FIRST segment is the org_id and the SECOND is the tenant_id, because
-- Supabase Storage RLS cannot join an object to a maintenance row — isolation
-- rides on the path. A portal user has no app.current_org_id() (no public.users
-- row), so the tenant policies key on app.portal_org_ids() and
-- app.tenant_ids_for_current_user() instead, exactly the helpers the request's
-- own insert policy uses. One tenant's photos live under their own
-- org_id/tenant_id prefix and neither helper answers about anybody else, so a
-- tenant of another office — or another tenant of the same office — is refused
-- SELECT, INSERT and DELETE on every object that is not theirs. The office reads
-- its own org's objects through the staff branch of the SELECT policy so step 10
-- can show the office the photos; the office never writes here (it attends the
-- fault, it does not re-report it).

do $do$
begin
  if not exists (
    select 1 from information_schema.schemata where schema_name = 'storage'
  ) then
    raise notice
      '0021: storage schema absent (PGlite test harness); skipping bucket and policies.';
    return;
  end if;

  -- The private bucket, size- and MIME-capped at the store itself as defence in
  -- depth behind the server action's own sniff/strip. 5 MiB and image/jpeg only,
  -- mirroring MAX_IMAGE_BYTES and the client compressor in lib/storage.
  execute $sql$
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('maintenance-photos', 'maintenance-photos', false, 5242880, array['image/jpeg'])
    on conflict (id) do update
      set public             = excluded.public,
          file_size_limit    = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types
  $sql$;

  -- SELECT — a tenant reads only objects under their own org_id/tenant_id
  -- prefix; the office reads any object under its own org_id prefix (step 10).
  -- Both branches back short-lived signed-URL minting: a key that is not the
  -- caller's returns no row and no URL is produced.
  execute 'drop policy if exists maintenance_photos_select on storage.objects';
  execute $sql$
    create policy maintenance_photos_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'maintenance-photos'
        and (
          (
            (storage.foldername(name))[1] in (select app.portal_org_ids()::text)
            and (storage.foldername(name))[2] in (select app.tenant_ids_for_current_user()::text)
          )
          or (
            (storage.foldername(name))[1] = app.current_org_id()::text
            and app.has_product_role('property', 'staff')
          )
        )
      )
  $sql$;

  -- INSERT — a tenant writes only under their own org_id/tenant_id prefix, and
  -- only into an organisation whose property product is still writable (§11).
  execute 'drop policy if exists maintenance_photos_insert on storage.objects';
  execute $sql$
    create policy maintenance_photos_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'maintenance-photos'
        and (storage.foldername(name))[1] in (select app.portal_org_ids()::text)
        and (storage.foldername(name))[2] in (select app.tenant_ids_for_current_user()::text)
        and app.portal_product_is_writable(
              ((storage.foldername(name))[1])::uuid, 'property')
      )
  $sql$;

  -- DELETE — the caller may reclaim an object under their own prefix, so a
  -- server action that uploaded a photo and then failed before attaching it can
  -- clean up after itself rather than leaving an orphan. Own prefix only.
  execute 'drop policy if exists maintenance_photos_delete on storage.objects';
  execute $sql$
    create policy maintenance_photos_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'maintenance-photos'
        and (storage.foldername(name))[1] in (select app.portal_org_ids()::text)
        and (storage.foldername(name))[2] in (select app.tenant_ids_for_current_user()::text)
      )
  $sql$;
end
$do$;

-- ── attaching photos to a request the caller owns ───────────────────────────
--
-- maintenance_requests_tenant_portal_insert pins photo_urls to '{}', so the
-- tenant cannot write it directly and this is the only path that fills it. It is
-- SECURITY DEFINER because it must write a column no client grant covers, and it
-- runs as its owner (which bypasses row security), so every authorisation check
-- has to live in the body:
--
--   * the request must exist, be undeleted, and belong to the CALLER — its
--     tenant_id is in app.tenant_ids_for_current_user(), which resolves from
--     auth.uid() (the caller's, not the owner's: SECURITY DEFINER does not move
--     auth.uid());
--   * it must still be `open` and still carry no photos, so photos land once, at
--     report time, and never overwrite what a later flow put there;
--   * every key must sit under THIS request's own ${org}/${tenant}/${id}/
--     prefix, which is the same prefix the storage INSERT policy admits — so the
--     keys name objects the caller could actually have written and nothing else.
--
-- The keys are validated as strings, not looked up in storage.objects, so the
-- function is identical under the PGlite test harness (no storage schema) and
-- against live: the storage RLS already proved the caller could only have
-- created objects under their own prefix, and this proves the keys handed back
-- are under this request's prefix. Together a tenant cannot smuggle a foreign
-- URL, an off-prefix key, or another tenant's request id past either gate.
create or replace function public.attach_maintenance_photos(
  p_request_id uuid,
  p_keys       text[]
) returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_org    uuid;
  v_tenant uuid;
  v_status public.maintenance_status;
  v_photos text[];
  v_prefix text;
  v_key    text;
begin
  if p_request_id is null then
    raise exception 'a request id is required'
      using errcode = 'check_violation';
  end if;

  -- A fault with no photo is the common case; this function simply is not called
  -- then. Called, it is called with at least one and at most a handful — the
  -- ceiling is a guard on a client that loops, not an expected shape.
  if p_keys is null or array_length(p_keys, 1) is null then
    raise exception 'no photo keys supplied'
      using errcode = 'check_violation';
  end if;
  if array_length(p_keys, 1) > 6 then
    raise exception 'a request carries at most six photos'
      using errcode = 'check_violation';
  end if;

  select m.org_id, m.tenant_id, m.status, m.photo_urls
    into v_org, v_tenant, v_status, v_photos
    from public.maintenance_requests m
   where m.id = p_request_id
     and m.deleted_at is null
     for update;

  -- The request is gone, or it is not the caller's. One answer to both, so this
  -- never confirms the existence of a request the caller may not touch.
  if v_tenant is null
     or v_tenant not in (select app.tenant_ids_for_current_user()) then
    raise exception 'no maintenance request of yours has that id'
      using errcode = 'insufficient_privilege';
  end if;

  -- Photos are a report-time attachment. Once the office has taken the request
  -- past `open`, or once photos are already on it, this is not the caller's to
  -- change — the office owns the workflow after that (§10).
  if v_status <> 'open' then
    raise exception 'photos may only be attached while the request is open'
      using errcode = 'check_violation';
  end if;
  if v_photos is not null and array_length(v_photos, 1) is not null then
    raise exception 'this request already has photos'
      using errcode = 'check_violation';
  end if;

  -- Every key must name an object under this exact request's prefix — the same
  -- prefix the storage INSERT policy admitted the upload under.
  v_prefix := v_org::text || '/' || v_tenant::text || '/' || p_request_id::text || '/';
  foreach v_key in array p_keys loop
    if v_key is null or left(v_key, length(v_prefix)) <> v_prefix then
      raise exception 'a photo key does not belong to this request'
        using errcode = 'check_violation';
    end if;
  end loop;

  update public.maintenance_requests
     set photo_urls = p_keys
   where id = p_request_id;
end
$fn$;

-- A SECURITY DEFINER function keeps `create function`'s default EXECUTE-to-PUBLIC
-- unless it is revoked, which would offer the owner's rights to every role
-- (assert_security_invariants fails the migration if any definer in public/app
-- still carries it). Revoke, then grant only the caller and the server.
revoke all on function public.attach_maintenance_photos(uuid, text[]) from public, anon;
grant execute on function public.attach_maintenance_photos(uuid, text[])
  to authenticated, service_role;

-- Proves the new definer carries its revoke and the floor is otherwise intact.
select public.assert_security_invariants();
