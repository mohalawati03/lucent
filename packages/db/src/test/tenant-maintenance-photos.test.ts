import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * Spec §10 and §15: a tenant may attach photos to a fault THEY reported, and to
 * nothing else. maintenance_requests_tenant_portal_insert (0006) pins
 * photo_urls to '{}', so public.attach_maintenance_photos (0021) is the only
 * path that fills it. It is SECURITY DEFINER and runs as its owner, so its whole
 * authorisation lives in its body; this proves that body holds under the same
 * foreign-scope probes every other id-taking definer in this suite carries.
 *
 * maintenanceTwoId is tenantTwo's request in org A. tenantOne is another tenant
 * of the SAME office; world.b.tenant is a tenant of another office entirely.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const tenantTwo = () => ({ userId: world.tenantTwo.authId, email: world.tenantTwo.email })
const tenantOne = () => ({ userId: world.a.tenant.authId, email: world.a.tenant.email })
const tenantOtherOrg = () => ({ userId: world.b.tenant.authId, email: world.b.tenant.email })

const keyFor = (org: string, tenant: string, request: string, n = 0) =>
  `${org}/${tenant}/${request}/${n}.jpg`

const ownKeys = () => [keyFor(world.a.id, world.tenantTwo.entityId, world.maintenanceTwoId)]

const photosOf = (requestId: string) =>
  asRole(world.db, tenantTwo(), (tx) =>
    tx.query<{ photo_urls: string[] }>(
      "select photo_urls from public.maintenance_requests where id = $1",
      [requestId]
    )
  )

describe("attach_maintenance_photos", () => {
  it("refuses another tenant of the same office", async () => {
    await expectDenied(world.db, tenantOne(), "select public.attach_maintenance_photos($1, $2)", [
      world.maintenanceTwoId,
      ownKeys(),
    ])
    // and left the row untouched
    expect((await photosOf(world.maintenanceTwoId))[0].photo_urls).toEqual([])
  })

  it("refuses a tenant of another office", async () => {
    await expectDenied(
      world.db,
      tenantOtherOrg(),
      "select public.attach_maintenance_photos($1, $2)",
      [world.maintenanceTwoId, ownKeys()]
    )
  })

  it("refuses keys that do not sit under the request's own prefix", async () => {
    // The caller owns the request but hands a key under another org/tenant/id.
    await expectDenied(world.db, tenantTwo(), "select public.attach_maintenance_photos($1, $2)", [
      world.maintenanceTwoId,
      [keyFor(world.b.id, world.tenantTwo.entityId, world.maintenanceTwoId)],
    ])
    await expectDenied(world.db, tenantTwo(), "select public.attach_maintenance_photos($1, $2)", [
      world.maintenanceTwoId,
      [keyFor(world.a.id, world.a.tenant.entityId, world.maintenanceTwoId)],
    ])
    expect((await photosOf(world.maintenanceTwoId))[0].photo_urls).toEqual([])
  })

  it("refuses an id that is not a request of theirs", async () => {
    await expectDenied(world.db, tenantTwo(), "select public.attach_maintenance_photos($1, $2)", [
      world.a.maintenanceId, // tenantOne's request, same org
      [keyFor(world.a.id, world.tenantTwo.entityId, world.a.maintenanceId)],
    ])
  })

  it("lets the owning tenant attach once, then refuses a second attach", async () => {
    await asRole(world.db, tenantTwo(), (tx) =>
      tx.query("select public.attach_maintenance_photos($1, $2)", [
        world.maintenanceTwoId,
        ownKeys(),
      ])
    )
    expect((await photosOf(world.maintenanceTwoId))[0].photo_urls).toEqual(ownKeys())

    // Photos are a report-time attachment: once set, not the tenant's to rewrite.
    await expectDenied(world.db, tenantTwo(), "select public.attach_maintenance_photos($1, $2)", [
      world.maintenanceTwoId,
      ownKeys(),
    ])
  })
})
