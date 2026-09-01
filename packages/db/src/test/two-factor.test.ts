import { createHash } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * Migration 0029 — real TOTP two-factor, enforced in the AUTHORITY layer (§16).
 *
 * The one property this file defends is that the aal1 BYPASS is closed at the
 * DATABASE. Before 0029 the six admin mutation RPCs asserted only
 * app.is_platform_admin(), so an admin whose password was phished but who never
 * held the second factor — an aal1 session — could call supabase.rpc(...)
 * directly, past the app surface that refuses to render below aal2, and act
 * cross-org. 0029 moves the second lock into the RPC: each now asserts
 * app.is_platform_admin() AND app.session_is_aal2(), so a roster membership at
 * aal1 mutates nothing.
 *
 * Also here: the recovery-code store — single-use, hashed at rest, own-user
 * only, and with the hash off the client read grant entirely.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

/** A roster admin whose session carries the verified second factor (aal2). */
const aal2Admin = () => ({ userId: world.platformAdmin.authId, claims: { aal: "aal2" } })
/** The same admin, still on the roster, but at aal1 — the bypass this closes. */
const aal1Admin = () => ({ userId: world.platformAdmin.authId, claims: { aal: "aal1" } })
/** The same admin on a token with no aal claim at all — treated as aal1. */
const noClaimAdmin = () => ({ userId: world.platformAdmin.authId })

const svc = <T>(run: Parameters<typeof asRole<T>>[2]) =>
  asRole(world.db, { role: "service_role" }, run)

const sha256Hex = (raw: string) =>
  createHash("sha256").update(raw, "utf8").digest("hex")

// ═══════════════════════════════════════════════════════════════════════════
// 1. app.session_is_aal2() reads the JWT claim, and fails closed
// ═══════════════════════════════════════════════════════════════════════════

describe("app.session_is_aal2()", () => {
  const level = async (actor: Parameters<typeof asRole>[1]) =>
    asRole(world.db, actor, (tx) =>
      tx.query<{ v: boolean }>("select app.session_is_aal2() as v")
    ).then((r) => r[0].v)

  it("is true only for a session whose aal claim is aal2", async () => {
    expect(await level(aal2Admin())).toBe(true)
  })

  it("is false at aal1, and false when the claim is absent (fail closed)", async () => {
    expect(await level(aal1Admin())).toBe(false)
    expect(await level(noClaimAdmin())).toBe(false)
    // A non-admin at aal2 reads the level fine too — the level is about the
    // session, not the role; authority is the AND of the two.
    expect(
      await level({ userId: world.a.owner.authId, claims: { aal: "aal1" } })
    ).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 2. The bypass is closed: an aal1 platform admin mutates nothing cross-org
// ═══════════════════════════════════════════════════════════════════════════

describe("an aal1 platform admin calling a mutation RPC directly", () => {
  it("is refused by every one of the six, with insufficient_privilege", async () => {
    for (const actor of [aal1Admin(), noClaimAdmin()]) {
      expect(
        await expectDenied(world.db, actor, "select public.start_impersonation($1, $2, null)", [
          "support ticket",
          world.b.id,
        ])
      ).toMatch(/two-factor|insufficient/i)

      expect(
        await expectDenied(world.db, actor, "select public.end_impersonation($1)", [world.a.id])
      ).toMatch(/two-factor|insufficient/i)

      expect(
        await expectDenied(world.db, actor, "select public.admin_create_organization($1, $2, $3)", [
          "Ghost Estates",
          "شركة",
          "ghost-estates",
        ])
      ).toMatch(/two-factor|insufficient/i)

      expect(
        await expectDenied(world.db, actor, "select public.admin_suspend_organization($1, $2)", [
          world.b.id,
          "unpaid",
        ])
      ).toMatch(/two-factor|insufficient/i)

      expect(
        await expectDenied(world.db, actor, "select public.admin_reactivate_organization($1, $2)", [
          world.b.id,
          "paid",
        ])
      ).toMatch(/two-factor|insufficient/i)

      expect(
        await expectDenied(
          world.db,
          actor,
          "select public.admin_set_product_status($1, 'property', 'read_only', $2)",
          [world.b.id, "toggle"]
        )
      ).toMatch(/two-factor|insufficient/i)
    }
  })

  it("moved nothing: no ghost org, and org B is untouched", async () => {
    const [org] = await svc((tx) =>
      tx.query<{ subscription_status: string }>(
        "select subscription_status from public.organizations where id = $1",
        [world.b.id]
      )
    )
    expect(org.subscription_status).toBe("active")

    const ghost = await svc((tx) =>
      tx.query("select 1 from public.organizations where slug = 'ghost-estates'")
    )
    expect(ghost).toHaveLength(0)

    const [product] = await svc((tx) =>
      tx.query<{ status: string }>(
        "select status from public.org_products where org_id = $1 and product = 'property'",
        [world.b.id]
      )
    )
    expect(product.status).toBe("active")
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 3. The same admin at aal2 is allowed through each RPC
// ═══════════════════════════════════════════════════════════════════════════

describe("the same admin stepped up to aal2", () => {
  it("may create, suspend, reactivate and re-price, and open and close an impersonation", async () => {
    // create
    const orgId = await asRole(world.db, aal2Admin(), (tx) =>
      tx
        .query<{ id: string }>("select public.admin_create_organization($1, $2, $3) as id", [
          "Sur Estates",
          "صور العقارية",
          "sur-estates-2fa",
        ])
        .then((r) => r[0].id)
    )
    expect(orgId).toBeTruthy()

    // suspend + reactivate org B
    await asRole(world.db, aal2Admin(), (tx) =>
      tx.query("select public.admin_suspend_organization($1, $2)", [world.b.id, "billing hold"])
    )
    let [org] = await svc((tx) =>
      tx.query<{ subscription_status: string }>(
        "select subscription_status from public.organizations where id = $1",
        [world.b.id]
      )
    )
    expect(org.subscription_status).toBe("read_only")

    await asRole(world.db, aal2Admin(), (tx) =>
      tx.query("select public.admin_reactivate_organization($1, $2)", [world.b.id, "cleared"])
    )
    ;[org] = await svc((tx) =>
      tx.query<{ subscription_status: string }>(
        "select subscription_status from public.organizations where id = $1",
        [world.b.id]
      )
    )
    expect(org.subscription_status).toBe("active")

    // product toggle
    await asRole(world.db, aal2Admin(), (tx) =>
      tx.query("select public.admin_set_product_status($1, 'property', 'active', $2)", [
        world.b.id,
        "resumed",
      ])
    )

    // impersonation open + close
    const sessionId = await asRole(world.db, aal2Admin(), (tx) =>
      tx
        .query<{ id: string }>("select public.start_impersonation($1, $2, null) as id", [
          "reproducing a bug",
          world.b.id,
        ])
        .then((r) => r[0].id)
    )
    expect(sessionId).toBeTruthy()

    await asRole(world.db, aal2Admin(), (tx) =>
      tx.query("select public.end_impersonation($1)", [sessionId])
    )
    const [session] = await svc((tx) =>
      tx.query<{ ended_at: string | null }>(
        "select ended_at from public.impersonation_sessions where id = $1",
        [sessionId]
      )
    )
    expect(session.ended_at).not.toBeNull()
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 4. Recovery codes: single-use, hashed at rest, own-user only, hash unreadable
// ═══════════════════════════════════════════════════════════════════════════

describe("recovery codes", () => {
  const mint = (userId: string) =>
    asRole(world.db, { userId }, (tx) =>
      tx.query<{ mint_recovery_codes: string }>("select public.mint_recovery_codes()")
    ).then((rows) => rows.map((r) => r.mint_recovery_codes))

  it("mints ten raw codes and stores only their sha256 hashes", async () => {
    const user = world.a.owner.authId
    const codes = await mint(user)
    expect(codes).toHaveLength(10)

    // Every stored row is the hash of a returned code — never the code itself.
    const stored = await svc((tx) =>
      tx.query<{ code_hash: string }>(
        "select code_hash from public.mfa_recovery_codes where user_id = $1 and used_at is null",
        [user]
      )
    ).then((rows) => rows.map((r) => r.code_hash))

    expect(stored).toHaveLength(10)
    for (const hash of stored) {
      expect(hash).toMatch(/^[0-9a-f]{64}$/)
      expect(codes).not.toContain(hash) // the plaintext is not what is stored
    }
    // Each raw code's hash is present, proving the at-rest form is the hash.
    for (const code of codes) {
      expect(stored).toContain(sha256Hex(code))
    }
  })

  it("consumes a code exactly once", async () => {
    const user = world.b.owner.authId
    const codes = await mint(user)
    const code = codes[0]

    const first = await asRole(world.db, { userId: user }, (tx) =>
      tx.query<{ v: boolean }>("select public.consume_recovery_code($1) as v", [code])
    ).then((r) => r[0].v)
    expect(first).toBe(true)

    const second = await asRole(world.db, { userId: user }, (tx) =>
      tx.query<{ v: boolean }>("select public.consume_recovery_code($1) as v", [code])
    ).then((r) => r[0].v)
    expect(second).toBe(false)

    // The consumed row is stamped, not deleted — the audit of a spend.
    const [row] = await svc((tx) =>
      tx.query<{ used_at: string | null }>(
        "select used_at from public.mfa_recovery_codes where user_id = $1 and code_hash = $2",
        [user, sha256Hex(code)]
      )
    )
    expect(row.used_at).not.toBeNull()
  })

  it("is own-user only: one user cannot consume another's code", async () => {
    const owner = world.a.owner.authId
    const stranger = world.a.staff.authId
    const codes = await mint(owner)

    // The staff member holds a valid-looking code string but it is not theirs.
    const stolen = await asRole(world.db, { userId: stranger }, (tx) =>
      tx.query<{ v: boolean }>("select public.consume_recovery_code($1) as v", [codes[1]])
    ).then((r) => r[0].v)
    expect(stolen).toBe(false)

    // …and the owner's code is still spendable, proving the stranger's attempt
    // touched nothing.
    const mine = await asRole(world.db, { userId: owner }, (tx) =>
      tx.query<{ v: boolean }>("select public.consume_recovery_code($1) as v", [codes[1]])
    ).then((r) => r[0].v)
    expect(mine).toBe(true)
  })

  it("shows a user only their own code rows, and never the hash column", async () => {
    const owner = world.a.owner.authId
    const other = world.b.owner.authId
    await mint(owner)
    await mint(other)

    // Own rows: readable through the self-select policy.
    const ownRows = await asRole(world.db, { userId: owner }, (tx) =>
      tx.query("select id, user_id, used_at, created_at from public.mfa_recovery_codes")
    )
    expect(ownRows.length).toBeGreaterThan(0)
    expect(
      ownRows.every((r) => (r as { user_id: string }).user_id === owner),
      "a user saw another user's recovery-code rows"
    ).toBe(true)

    // The hash column is in no client grant — selecting it is refused.
    const denied = await expectDenied(
      world.db,
      { userId: owner },
      "select code_hash from public.mfa_recovery_codes"
    )
    expect(denied).toMatch(/permission denied/i)
  })

  it("mints and consumes only for a signed-in session, never anon", async () => {
    expect(
      await expectDenied(world.db, { role: "anon" }, "select public.mint_recovery_codes()")
    ).toMatch(/permission denied|insufficient/i)
    expect(
      await expectDenied(world.db, { role: "anon" }, "select public.consume_recovery_code($1)", [
        "ABCDEF0123",
      ])
    ).toMatch(/permission denied|insufficient/i)
  })
})
