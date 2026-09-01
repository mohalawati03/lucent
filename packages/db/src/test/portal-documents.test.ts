import { readFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { join } from "node:path"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied, MIGRATIONS_DIR } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * The storage half of document sharing (§9, §10, §15), closed in 0032. The
 * METADATA policies documents_tenant_portal_select / documents_owner_portal_select
 * (0006) have always admitted a shared document's row to the right portal; the
 * OBJECT policies (0022) admitted staff only, so every portal download 404'd at
 * the signed-URL hop. 0032 adds two SELECT policies on storage.objects that
 * restate the 0006 predicates against the documents row an object's key points
 * at, so list and download agree by construction. This suite proves exactly
 * that agreement — visible ⇒ signable, everything else ⇒ refused — plus that
 * staff access is unchanged and portals gained no write path.
 *
 * PGlite has no storage schema, so 0013/0019/0021/0022/0032 all no-op under the
 * harness. Here we build the stand-in Supabase provides on live — the storage
 * schema, buckets/objects, storage.foldername(), and Supabase's client-role
 * grants (RLS is the gate there, not grants) — then re-apply 0022 and 0032 so
 * their DO-blocks run for real. 0032 is applied TWICE, which is the idempotence
 * proof the migration header promises.
 */

/** What Supabase ships: schema, tables, foldername(), and client-role grants. */
const STORAGE_STAND_IN = `
  create schema if not exists storage;

  create table if not exists storage.buckets (
    id                 text primary key,
    name               text not null,
    public             boolean not null default false,
    file_size_limit    bigint,
    allowed_mime_types text[]
  );

  create table if not exists storage.objects (
    id         uuid primary key default gen_random_uuid(),
    bucket_id  text references storage.buckets(id),
    name       text not null,
    created_at timestamptz not null default now()
  );

  -- Supabase's storage.foldername: every path segment except the last.
  create or replace function storage.foldername(name text) returns text[]
    language sql immutable as $fn$
      select (string_to_array(name, '/'))[1 : cardinality(string_to_array(name, '/')) - 1]
    $fn$;

  alter table storage.objects enable row level security;

  grant usage on schema storage to anon, authenticated, service_role;
  grant all on storage.buckets to authenticated, service_role;
  grant all on storage.objects to authenticated, service_role;
`

let world: World

/** 0022's key convention: org_id first, then entity type, id, and a fresh uuid. */
const key = (orgId: string, entityType: string, entityId: string) =>
  `${orgId}/${entityType}/${entityId}/${randomUUID()}.pdf`

/** 0022's file_url convention: the object key prefixed with the bucket name. */
const fileUrl = (objectKey: string) => `documents/${objectKey}`

type Keys = {
  tenantShared: string
  tenantUnshared: string
  tenantTwoShared: string
  tenantSharedDeleted: string
  ownerShared: string
  ownerUnshared: string
  ownerSharedOrgB: string
  spoofOrgB: string
}

const keys = {} as Keys

beforeAll(async () => {
  world = await createWorld()

  // The storage stand-in, then the two storage migrations for real. 0022 once;
  // 0032 twice, because "idempotent" is a property to execute, not to read.
  await world.db.exec(STORAGE_STAND_IN)
  await world.db.exec(
    await readFile(join(MIGRATIONS_DIR, "0022_documents_storage.sql"), "utf8")
  )
  const migration32 = await readFile(
    join(MIGRATIONS_DIR, "0032_portal_document_objects.sql"),
    "utf8"
  )
  await world.db.exec(migration32)
  await world.db.exec(migration32)

  const a = world.a
  const b = world.b

  keys.tenantShared = key(a.id, "contract", a.contractId)
  keys.tenantUnshared = key(a.id, "contract", a.contractId)
  keys.tenantTwoShared = key(a.id, "contract", world.contractTwoId)
  keys.tenantSharedDeleted = key(a.id, "contract", a.contractId)
  keys.ownerShared = key(a.id, "building", world.soleBuildingId)
  keys.ownerUnshared = key(a.id, "building", world.soleBuildingId)
  keys.ownerSharedOrgB = key(b.id, "building", b.buildingId)
  // A hostile row: org B metadata claiming an org-A object key as its file_url.
  keys.spoofOrgB = key(a.id, "contract", a.contractId)

  type DocRow = {
    orgId: string
    entityType: string
    entityId: string
    objectKey: string
    fileName: string
    toTenant: boolean
    toOwner: boolean
    uploadedBy: string
    deleted?: boolean
  }
  const docs: DocRow[] = [
    // Org A, tenant one's contract: one shared, one private, one shared-then-deleted.
    { orgId: a.id, entityType: "contract", entityId: a.contractId, objectKey: keys.tenantShared, fileName: "tenancy.pdf", toTenant: true, toOwner: false, uploadedBy: a.staff.authId },
    { orgId: a.id, entityType: "contract", entityId: a.contractId, objectKey: keys.tenantUnshared, fileName: "office-note.pdf", toTenant: false, toOwner: false, uploadedBy: a.staff.authId },
    { orgId: a.id, entityType: "contract", entityId: a.contractId, objectKey: keys.tenantSharedDeleted, fileName: "superseded.pdf", toTenant: true, toOwner: false, uploadedBy: a.staff.authId, deleted: true },
    // Org A, tenant two's contract, shared with THAT tenant.
    { orgId: a.id, entityType: "contract", entityId: world.contractTwoId, objectKey: keys.tenantTwoShared, fileName: "tenancy-2.pdf", toTenant: true, toOwner: false, uploadedBy: a.staff.authId },
    // Org A, the building only the major landlord holds (the 25% co-landlord has
    // no share): one shared with the owner, one private.
    { orgId: a.id, entityType: "building", entityId: world.soleBuildingId, objectKey: keys.ownerShared, fileName: "title-deed.pdf", toTenant: false, toOwner: true, uploadedBy: a.staff.authId },
    { orgId: a.id, entityType: "building", entityId: world.soleBuildingId, objectKey: keys.ownerUnshared, fileName: "valuation.pdf", toTenant: false, toOwner: false, uploadedBy: a.staff.authId },
    // Org B's building, shared with org B's landlord.
    { orgId: b.id, entityType: "building", entityId: b.buildingId, objectKey: keys.ownerSharedOrgB, fileName: "deed-b.pdf", toTenant: false, toOwner: true, uploadedBy: b.staff.authId },
  ]

  await asRole(world.db, { role: "service_role" }, async (tx) => {
    for (const d of docs) {
      await tx.query(
        `insert into public.documents
           (org_id, entity_type, entity_id, file_url, file_name, category,
            visible_to_tenant, visible_to_owner, uploaded_by, deleted_at, deleted_by)
         values ($1, $2::public.document_entity_type, $3, $4, $5, 'other', $6, $7, $8,
                 $9::timestamptz, $10::uuid)`,
        [d.orgId, d.entityType, d.entityId, fileUrl(d.objectKey), d.fileName,
         d.toTenant, d.toOwner, d.uploadedBy,
         d.deleted ? new Date().toISOString() : null,
         d.deleted ? d.uploadedBy : null]
      )
    }
    // The spoof: an org-B document row, hung off org B's OWN contract (so the
    // entity check in documents_staff_insert would pass too) whose file_url
    // names an ORG-A object key. Shared with org B's tenant.
    await tx.query(
      `insert into public.documents
         (org_id, entity_type, entity_id, file_url, file_name, category,
          visible_to_tenant, visible_to_owner, uploaded_by)
       values ($1, 'contract', $2, $3, 'stolen.pdf', 'other', true, true, $4)`,
      [b.id, b.contractId, fileUrl(keys.spoofOrgB), b.staff.authId]
    )
    // Every key above gets real bytes' stand-in: one storage object per key.
    for (const objectKey of Object.values(keys)) {
      await tx.query(
        "insert into storage.objects (bucket_id, name) values ('documents', $1)",
        [objectKey]
      )
    }
  })
}, 180_000)

afterAll(async () => {
  await world.db.close()
})

const tenantOne = () => ({ userId: world.a.tenant.authId, email: world.a.tenant.email })
const tenantTwo = () => ({ userId: world.tenantTwo.authId, email: world.tenantTwo.email })
const tenantOrgB = () => ({ userId: world.b.tenant.authId, email: world.b.tenant.email })
const majorLandlord = () => ({ userId: world.a.landlord.authId, email: world.a.landlord.email })
const coLandlord = () => ({
  userId: world.a.coLandlord?.authId,
  email: world.a.coLandlord?.email,
})
const landlordOrgB = () => ({ userId: world.b.landlord.authId, email: world.b.landlord.email })
const staffA = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const staffB = () => ({ userId: world.b.staff.authId, email: world.b.staff.email })

/**
 * The read that backs signed-URL minting: createSignedUrl looks the object up
 * under the caller's session, so "one row" is signable and "no row" is the 404.
 */
const objectFor = (actor: { userId?: string; email?: string }, objectKey: string) =>
  asRole(world.db, actor, (tx) =>
    tx.query<{ name: string }>(
      "select name from storage.objects where bucket_id = 'documents' and name = $1",
      [objectKey]
    )
  )

describe("the fixture is a real population", () => {
  it("holds one object per fixture key, visible to the connection role", async () => {
    const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ count: number }>(
        "select count(*)::int as count from storage.objects where bucket_id = 'documents'"
      )
    )
    expect(Number(rows[0].count)).toBe(Object.keys(keys).length)
  })

  it("applied 0032 twice and holds exactly one policy of each name", async () => {
    const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ polname: string }>(
        `select p.polname from pg_policy p
          join pg_class c on c.oid = p.polrelid
          join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'storage' and c.relname = 'objects'
           and p.polname like 'documents_objects_%portal%'
         order by p.polname`
      )
    )
    expect(rows.map((r) => r.polname)).toEqual([
      "documents_objects_owner_portal_select",
      "documents_objects_tenant_portal_select",
    ])
  })
})

describe("tenant portal object read", () => {
  it("hands the tenant the object behind a document shared with them", async () => {
    expect(await objectFor(tenantOne(), keys.tenantShared)).toHaveLength(1)
  })

  it("refuses the object behind an unshared document on their own contract", async () => {
    expect(await objectFor(tenantOne(), keys.tenantUnshared)).toHaveLength(0)
  })

  it("refuses another tenant's shared object, and hands that tenant their own", async () => {
    expect(await objectFor(tenantOne(), keys.tenantTwoShared)).toHaveLength(0)
    expect(await objectFor(tenantTwo(), keys.tenantTwoShared)).toHaveLength(1)
  })

  it("refuses a soft-deleted document's object even with the flag still on", async () => {
    expect(await objectFor(tenantOne(), keys.tenantSharedDeleted)).toHaveLength(0)
  })

  it("refuses a tenant an owner-shared object", async () => {
    expect(await objectFor(tenantOne(), keys.ownerShared)).toHaveLength(0)
  })

  it("discloses nothing through a foreign office's metadata naming this org's key", async () => {
    // The org-B spoof row is visible_to_tenant and hangs off org B's own
    // contract, but its file_url names an org-A key: the org-prefix pin in the
    // policy refuses org B's tenant the org-A object.
    expect(await objectFor(tenantOrgB(), keys.spoofOrgB)).toHaveLength(0)
  })
})

describe("owner portal object read", () => {
  it("hands the landlord the object behind a document shared to their building", async () => {
    expect(await objectFor(majorLandlord(), keys.ownerShared)).toHaveLength(1)
  })

  it("refuses the object behind an unshared document on that same building", async () => {
    expect(await objectFor(majorLandlord(), keys.ownerUnshared)).toHaveLength(0)
  })

  it("refuses a co-landlord holding no share of the building", async () => {
    expect(await objectFor(coLandlord(), keys.ownerShared)).toHaveLength(0)
  })

  it("refuses a landlord of another organisation, both ways", async () => {
    expect(await objectFor(landlordOrgB(), keys.ownerShared)).toHaveLength(0)
    expect(await objectFor(majorLandlord(), keys.ownerSharedOrgB)).toHaveLength(0)
    expect(await objectFor(landlordOrgB(), keys.ownerSharedOrgB)).toHaveLength(1)
  })

  it("refuses a landlord a tenant-shared object", async () => {
    expect(await objectFor(majorLandlord(), keys.tenantShared)).toHaveLength(0)
  })

  it("discloses nothing through the foreign spoof row to org B's landlord either", async () => {
    expect(await objectFor(landlordOrgB(), keys.spoofOrgB)).toHaveLength(0)
  })
})

describe("what 0032 did not change", () => {
  it("leaves staff reading their own office's objects, shared or not", async () => {
    expect(await objectFor(staffA(), keys.tenantShared)).toHaveLength(1)
    expect(await objectFor(staffA(), keys.tenantUnshared)).toHaveLength(1)
    expect(await objectFor(staffA(), keys.ownerUnshared)).toHaveLength(1)
  })

  it("leaves staff of another office refused, as 0022 had it", async () => {
    expect(await objectFor(staffB(), keys.tenantShared)).toHaveLength(0)
    expect(await objectFor(staffB(), keys.ownerShared)).toHaveLength(0)
  })

  it("gives a portal identity no write path into the bucket", async () => {
    // SELECT is all 0032 grants: a tenant writing under their own org prefix is
    // still refused INSERT (0022's insert policy is staff-only), and the shared
    // object they may read is not theirs to remove or rename.
    await expectDenied(
      world.db,
      tenantOne(),
      "insert into storage.objects (bucket_id, name) values ('documents', $1)",
      [key(world.a.id, "contract", world.a.contractId)]
    )
    const updated = await asRole(world.db, tenantOne(), (tx) =>
      tx.query<{ name: string }>(
        "update storage.objects set name = name where bucket_id = 'documents' and name = $1 returning name",
        [keys.tenantShared]
      )
    )
    expect(updated).toHaveLength(0)
    const deleted = await asRole(world.db, tenantOne(), (tx) =>
      tx.query<{ name: string }>(
        "delete from storage.objects where bucket_id = 'documents' and name = $1 returning name",
        [keys.tenantShared]
      )
    )
    expect(deleted).toHaveLength(0)
  })
})
