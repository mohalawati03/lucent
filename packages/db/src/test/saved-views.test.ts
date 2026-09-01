import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * Saved views / workspace scope (0034) — the header's scope selector storage.
 *
 * The table is a per-user workspace preference over property data, so the whole
 * surface is own-row on the property ladder:
 *
 *   · a user reads, writes, renames and deletes ONLY their own rows, in their
 *     own org — a colleague, a manager and another office all see nothing;
 *   · every entity a scope references must live in the caller's own org
 *     (app.parent_in_current_org), so a saved view can never be pointed across
 *     the fence, and a foreign uuid cannot even be confirmed to exist;
 *   · at most one active scope and one implicit (name-less) scope row per
 *     person, so the header is never ambiguous about what is being looked at;
 *   · a portal identity (no users row, no product role) never reaches it;
 *   · deliberately NOT gated on org_is_writable: a read-only office still
 *     chooses what it is looking at (same decision as nps_responses, 0025).
 *
 * The world seeds one saved view per org, addressed to the org OWNER, so the
 * cross-org loop in cross-org.test.ts proves isolation rather than emptiness.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const ownerA = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const managerA = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const staffA = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const ownerB = () => ({ userId: world.b.owner.authId, email: world.b.owner.email })
const managerB = () => ({ userId: world.b.manager.authId, email: world.b.manager.email })
const landlordA = () => ({
  userId: world.a.landlord.authId,
  email: world.a.landlord.email,
})

/** Insert a named, building-scoped view as the actor's own row. */
const saveView = (
  actor: { userId: string; email: string },
  orgId: string,
  name: string,
  buildingId: string
) =>
  asRole(world.db, actor, (tx) =>
    tx.query<{ id: string }>(
      `insert into public.saved_views (org_id, user_id, name, scope_type, building_id)
       values ($1, $2, $3, 'building', $4) returning id`,
      [orgId, actor.userId, name, buildingId]
    )
  ).then((r) => r[0].id)

// ── the caller's own rows, and nobody else's ─────────────────────────────────

describe("a scope row is private to the one user who wrote it", () => {
  it("round-trips a named building view for its author", async () => {
    const id = await saveView(managerA(), world.a.id, "Al Khuwair tower", world.a.buildingId)
    const rows = await asRole(world.db, managerA(), (tx) =>
      tx.query<{ id: string; name: string; scope_type: string; building_id: string }>(
        "select id, name, scope_type, building_id from public.saved_views where id = $1",
        [id]
      )
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].name).toBe("Al Khuwair tower")
    expect(rows[0].scope_type).toBe("building")
    expect(rows[0].building_id).toBe(world.a.buildingId)
  })

  it("an unfiltered read returns only the caller's own rows", async () => {
    const rows = await asRole(world.db, managerA(), (tx) =>
      tx.query<{ user_id: string; org_id: string }>(
        "select user_id, org_id from public.saved_views"
      )
    )
    expect(rows.length).toBeGreaterThan(0)
    expect(
      rows.filter((r) => r.user_id !== world.a.manager.authId || r.org_id !== world.a.id)
    ).toHaveLength(0)
  })

  it("a colleague in the same office cannot read your views", async () => {
    const id = await saveView(managerA(), world.a.id, "Manager private view", world.a.buildingId)
    const rows = await asRole(world.db, staffA(), (tx) =>
      tx.query("select id from public.saved_views where id = $1", [id])
    )
    expect(rows).toHaveLength(0)
  })

  it("the org owner cannot read a colleague's views either — there is no ladder here", async () => {
    const id = await saveView(managerA(), world.a.id, "Not the owner's business", world.a.buildingId)
    const rows = await asRole(world.db, ownerA(), (tx) =>
      tx.query("select id from public.saved_views where id = $1", [id])
    )
    expect(rows).toHaveLength(0)
  })

  it("a user cannot address a scope row to a colleague", async () => {
    const message = await expectDenied(
      world.db,
      managerA(),
      `insert into public.saved_views (org_id, user_id, name, scope_type, building_id)
       values ($1, $2, 'Planted on staff', 'building', $3)`,
      [world.a.id, world.a.staff.authId, world.a.buildingId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("a user can neither rewrite nor delete a colleague's view", async () => {
    const id = await saveView(managerA(), world.a.id, "Immovable", world.a.buildingId)
    const updated = await asRole(world.db, staffA(), (tx) =>
      tx.query("update public.saved_views set name = 'Hijacked' where id = $1 returning id", [id])
    )
    expect(updated).toHaveLength(0)
    const deleted = await asRole(world.db, staffA(), (tx) =>
      tx.query("delete from public.saved_views where id = $1 returning id", [id])
    )
    expect(deleted).toHaveLength(0)
    const [row] = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ name: string }>("select name from public.saved_views where id = $1", [id])
    )
    expect(row.name).toBe("Immovable")
  })

  it("the author renames and deletes their own view", async () => {
    const id = await saveView(managerA(), world.a.id, "Old name", world.a.buildingId)
    const renamed = await asRole(world.db, managerA(), (tx) =>
      tx.query<{ name: string }>(
        "update public.saved_views set name = 'New name' where id = $1 returning name",
        [id]
      )
    )
    expect(renamed[0].name).toBe("New name")
    const deleted = await asRole(world.db, managerA(), (tx) =>
      tx.query("delete from public.saved_views where id = $1 returning id", [id])
    )
    expect(deleted).toHaveLength(1)
  })
})

// ── the org fence: rows and references both stay inside ─────────────────────

describe("scope rows never cross the org boundary", () => {
  it("org B's owner reads none of org A's rows", async () => {
    const rows = await asRole(world.db, ownerB(), (tx) =>
      tx.query("select id from public.saved_views where org_id = $1", [world.a.id])
    )
    expect(rows).toHaveLength(0)
  })

  it("org B cannot plant a row stamped with org A's id", async () => {
    const message = await expectDenied(
      world.db,
      managerB(),
      `insert into public.saved_views (org_id, user_id, name, scope_type, building_id)
       values ($1, $2, 'Cross-org plant', 'building', $3)`,
      [world.a.id, world.b.manager.authId, world.b.buildingId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("a view cannot reference another org's building", async () => {
    // The FK proves org B's building exists; app.parent_in_current_org is what
    // refuses it — otherwise saving a view against a guessed uuid would confirm
    // the building's existence across the fence.
    const message = await expectDenied(
      world.db,
      managerA(),
      `insert into public.saved_views (org_id, user_id, name, scope_type, building_id)
       values ($1, $2, 'Foreign building', 'building', $3)`,
      [world.a.id, world.a.manager.authId, world.b.buildingId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("a view cannot reference another org's owner", async () => {
    const message = await expectDenied(
      world.db,
      managerA(),
      `insert into public.saved_views (org_id, user_id, name, scope_type, owner_id)
       values ($1, $2, 'Foreign landlord', 'owner', $3)`,
      [world.a.id, world.a.manager.authId, world.b.landlord.entityId]
    )
    expect(message).toMatch(/row-level security/i)
  })

  it("an update cannot repoint an existing view across the fence", async () => {
    const id = await saveView(managerA(), world.a.id, "Repoint target", world.a.buildingId)
    const message = await expectDenied(
      world.db,
      managerA(),
      "update public.saved_views set building_id = $2 where id = $1",
      [id, world.b.buildingId]
    )
    expect(message).toMatch(/row-level security/i)
  })
})

// ── one active scope, one implicit row, unambiguous names ────────────────────

describe("the header is never ambiguous about the active scope", () => {
  it("allows at most one active scope per person", async () => {
    const first = await saveView(staffA(), world.a.id, "Active one", world.a.buildingId)
    await asRole(world.db, staffA(), (tx) =>
      tx.query("update public.saved_views set is_active = true where id = $1", [first])
    )
    const message = await expectDenied(
      world.db,
      staffA(),
      `insert into public.saved_views (org_id, user_id, name, scope_type, building_id, is_active)
       values ($1, $2, 'Active two', 'building', $3, true)`,
      [world.a.id, world.a.staff.authId, world.a.buildingId]
    )
    expect(message).toMatch(/duplicate key|unique/i)
  })

  it("switching scope deactivates before it activates", async () => {
    const next = await saveView(staffA(), world.a.id, "The next scope", world.a.buildingId)
    await asRole(world.db, staffA(), async (tx) => {
      await tx.query("update public.saved_views set is_active = false where user_id = $1", [
        world.a.staff.authId,
      ])
      await tx.query("update public.saved_views set is_active = true where id = $1", [next])
    })
    const active = await asRole(world.db, staffA(), (tx) =>
      tx.query<{ id: string }>("select id from public.saved_views where is_active")
    )
    expect(active).toHaveLength(1)
    expect(active[0].id).toBe(next)
  })

  it("keeps a single implicit current-scope row per person", async () => {
    await asRole(world.db, staffA(), (tx) =>
      tx.query(
        `insert into public.saved_views (org_id, user_id, scope_type, building_id)
         values ($1, $2, 'building', $3)`,
        [world.a.id, world.a.staff.authId, world.a.buildingId]
      )
    )
    const message = await expectDenied(
      world.db,
      staffA(),
      `insert into public.saved_views (org_id, user_id, scope_type)
       values ($1, $2, 'all')`,
      [world.a.id, world.a.staff.authId]
    )
    expect(message).toMatch(/duplicate key|unique/i)
    // The header's real move is update-in-place, which stays legal.
    const widened = await asRole(world.db, staffA(), (tx) =>
      tx.query<{ scope_type: string }>(
        `update public.saved_views set scope_type = 'all', building_id = null
         where user_id = $1 and name is null returning scope_type`,
        [world.a.staff.authId]
      )
    )
    expect(widened).toHaveLength(1)
    expect(widened[0].scope_type).toBe("all")
  })

  it("refuses two saved views wearing one name", async () => {
    await saveView(managerA(), world.a.id, "Twice named", world.a.buildingId)
    const message = await expectDenied(
      world.db,
      managerA(),
      `insert into public.saved_views (org_id, user_id, name, scope_type, building_id)
       values ($1, $2, 'Twice named', 'building', $3)`,
      [world.a.id, world.a.manager.authId, world.a.buildingId]
    )
    expect(message).toMatch(/duplicate key|unique/i)
  })

  it("a scope that names a kind must carry the matching reference", async () => {
    const noBuilding = await expectDenied(
      world.db,
      managerA(),
      `insert into public.saved_views (org_id, user_id, name, scope_type)
       values ($1, $2, 'Kindless', 'building')`,
      [world.a.id, world.a.manager.authId]
    )
    expect(noBuilding).toMatch(/check|constraint|violat/i)

    const unknownKind = await expectDenied(
      world.db,
      managerA(),
      `insert into public.saved_views (org_id, user_id, name, scope_type)
       values ($1, $2, 'Bogus kind', 'galaxy')`,
      [world.a.id, world.a.manager.authId]
    )
    expect(unknownKind).toMatch(/check|constraint|violat/i)
  })
})

// ── who reaches the table at all ─────────────────────────────────────────────

describe("the selector is a staff-workspace instrument", () => {
  it("a portal identity reads nothing and writes nothing", async () => {
    // The landlord holds a Supabase session but no users row and no product
    // role: the property-ladder policies leave the table invisible to them.
    const rows = await asRole(world.db, landlordA(), (tx) =>
      tx.query("select id from public.saved_views")
    )
    expect(rows).toHaveLength(0)

    const message = await expectDenied(
      world.db,
      landlordA(),
      `insert into public.saved_views (org_id, user_id, scope_type)
       values ($1, $2, 'all')`,
      [world.a.id, world.a.landlord.authId]
    )
    expect(message).toMatch(/row-level security|violates foreign key/i)
  })

  it("a read-only office still chooses what it is looking at", async () => {
    // Like nps_responses: the scope is the individual's own UI preference, not
    // a mutation of the business records §11 freezes.
    const actor = {
      userId: world.readOnly.manager.authId,
      email: world.readOnly.manager.email,
    }
    const id = await saveView(actor, world.readOnly.id, "Read-only scope", world.readOnly.buildingId)
    const rows = await asRole(world.db, actor, (tx) =>
      tx.query("select id from public.saved_views where id = $1", [id])
    )
    expect(rows).toHaveLength(1)
  })

  it("anon cannot read the table", async () => {
    const message = await expectDenied(
      world.db,
      { role: "anon" },
      "select * from public.saved_views"
    )
    expect(message).toMatch(/permission denied/i)
  })
})
