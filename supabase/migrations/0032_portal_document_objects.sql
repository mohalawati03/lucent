-- 0032_portal_document_objects.sql
--
-- UX phase 5, the portal download blocker. Since 0022 the `documents` bucket
-- exists and its objects are readable by OFFICE STAFF only: every policy on
-- storage.objects requires app.has_product_role('property','staff'), which a
-- portal identity — no public.users row — can never satisfy. Meanwhile the
-- METADATA policies documents_tenant_portal_select / documents_owner_portal_select
-- (0006) happily admit a shared document's row, so both portals LIST the
-- document and render a download link, and the signed-URL hop
-- (lib/storage/documents.ts signDocument, running under the CALLER's session,
-- §14 rule 9) is refused the object row and degrades to null → 404. 0022 said
-- it out loud: "Portal (tenant/owner) read of shared documents through storage
-- is a separate disclosure surface not opened here; those callers continue to
-- receive null from signDocument until a later step grants them a scoped
-- object-read policy." This is that later step.
--
-- MUST BE APPLIED TO LIVE. Idempotent (drop-then-create policies), applied by
-- the same packages/db migrate runner. It creates policies on storage.objects
-- only, so the connection role must be able to manage the storage schema (the
-- Supabase `postgres` role can). It adds no relation, type or function to
-- public or app — no grant widens anywhere — so the security invariants are
-- untouched; the file re-runs public.assert_security_invariants() at the end to
-- prove it, and the session pooler is sufficient (no 5432 needed).
--
-- ── what an object must prove before a portal caller may read it ─────────────
--
-- Exactly what its metadata row proves under 0006, no more and no less. A
-- documents row reaches the tenant portal only when
--
--   visible_to_tenant AND deleted_at is null
--   AND app.document_visible_to_tenant(entity_type, entity_id)
--
-- and the owner portal only when
--
--   visible_to_owner AND deleted_at is null
--   AND app.document_visible_to_owner(entity_type, entity_id)
--
-- so each policy below admits an object precisely when a documents row
-- satisfying that same predicate points at it. List and download therefore
-- agree by construction: un-tick the visibility box, soft-delete the document,
-- or end the tenancy/ownership that made the entity reachable, and the object
-- disappears from signing at the same instant the row disappears from the list.
--
-- ── the join from an object to its documents row ─────────────────────────────
--
-- 0022's convention: documents.file_url stores the object key PREFIXED WITH THE
-- BUCKET NAME — `documents/${org_id}/${entity_type}/${entity_id}/${uuid}.{ext}`
-- (lib/storage/documents.ts documentFileUrl; the seed follows it) — so the row
-- behind an object is the one whose file_url = 'documents/' || objects.name.
-- Belt and braces on top of the exact-match join: 0022's path convention makes
-- the FIRST path segment the org_id, and each policy pins that segment to the
-- documents row's own org_id. A hostile office B row that names an org-A key in
-- its file_url (file_url is free text; the entity check in documents_staff_insert
-- only covers entity_id) fails the prefix pin and discloses nothing.
--
-- The two app.* helpers are SECURITY DEFINER with execute granted to
-- authenticated (0006), and the subquery on public.documents runs under the
-- caller's own row security — for a portal caller that is the very 0006 policy
-- this predicate restates, so the storage answer can never be WIDER than the
-- metadata answer. Signing still runs under the caller's session, never the
-- service role (§14 rule 9): these policies are what that session's
-- createSignedUrl lookup now finds.
--
-- Staff read/write policies from 0022 are untouched; portals gain SELECT only —
-- no INSERT, UPDATE or DELETE, so the portal stays a read-only surface here.
--
-- The whole block is guarded on the storage schema existing: the packages/db
-- isolation suite applies every migration to PGlite, which has no storage
-- schema, so there the block is a no-op (portal-documents.test.ts then builds a
-- storage stand-in and re-applies this file — twice, proving idempotence — to
-- exercise the policies for real). All storage DDL runs through EXECUTE so
-- nothing is parsed against storage.* when that schema is absent.

do $do$
begin
  if not exists (
    select 1 from information_schema.schemata where schema_name = 'storage'
  ) then
    raise notice
      '0032: storage schema absent (PGlite test harness); skipping portal object policies.';
    return;
  end if;

  -- SELECT — a tenant may read exactly the objects whose documents row their
  -- portal already lists (backs signed-URL minting; anything else returns no
  -- row and no URL is produced).
  execute 'drop policy if exists documents_objects_tenant_portal_select on storage.objects';
  execute $sql$
    create policy documents_objects_tenant_portal_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'documents'
        and exists (
          select 1
            from public.documents d
           where d.file_url = 'documents/' || objects.name
             and (storage.foldername(objects.name))[1] = d.org_id::text
             and d.visible_to_tenant
             and d.deleted_at is null
             and app.document_visible_to_tenant(d.entity_type, d.entity_id)
        )
      )
  $sql$;

  -- SELECT — the landlord analog, on the owner visibility flag and the owner
  -- scope helper.
  execute 'drop policy if exists documents_objects_owner_portal_select on storage.objects';
  execute $sql$
    create policy documents_objects_owner_portal_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'documents'
        and exists (
          select 1
            from public.documents d
           where d.file_url = 'documents/' || objects.name
             and (storage.foldername(objects.name))[1] = d.org_id::text
             and d.visible_to_owner
             and d.deleted_at is null
             and app.document_visible_to_owner(d.entity_type, d.entity_id)
        )
      )
  $sql$;
end
$do$;

-- Nothing above added a relation or definer function to public or app, so this
-- still holds; re-running it proves the storage work did not disturb it.
select public.assert_security_invariants();
