import { createHash } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, type World } from "./world"

/**
 * Step 11 half B, the shareable-document link (0023, §8.15 point 3). The token is
 * the ONLY capability behind a public, no-login view of one owner statement or
 * one receipt, so it is held to the care of a money surface:
 *
 *   · it resolves to EXACTLY its own document, and to nothing else;
 *   · a wrong, expired, revoked or unknown token resolves to nothing;
 *   · a link for org A's document cannot be minted by org B;
 *   · the public resolve path cannot be steered onto another document;
 *   · minting is gated to the role that can see the document (receipt: office
 *     staff+; statement: the landlord themselves, or a property manager+).
 *
 * This file also carries the hand-written foreign-scope probe that
 * catalogue-invariants.test.ts requires for create_share_link (its arguments are
 * an enum plus uuids, dates, text and an interval, so the generic all-uuid probe
 * cannot construct a call). PROBED_BY_HAND names this file, and the invariant
 * fails if the probe stops mentioning create_share_link.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const sha256Hex = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex")

const managerA = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })
const staffA = () => ({ userId: world.a.staff.authId, email: world.a.staff.email })
const ownerA = () => ({ userId: world.a.owner.authId, email: world.a.owner.email })
const landlordA = () => ({ userId: world.a.landlord.authId, email: world.a.landlord.email })
const managerB = () => ({ userId: world.b.manager.authId, email: world.b.manager.email })
const landlordB = () => ({ userId: world.b.landlord.authId, email: world.b.landlord.email })

/** The public route's own move: hash the raw token, resolve under service_role. */
const resolve = (rawToken: string) =>
  asRole(world.db, { role: "service_role" }, (tx) =>
    tx.query<{
      org_id: string
      kind: string
      payment_id: string | null
      owner_id: string | null
      building_id: string | null
      period_from: string | null
      period_to: string | null
      locale: string | null
    }>("select * from public.resolve_share_link($1)", [sha256Hex(rawToken)])
  )

type MintRow = { share_id: string; token: string }

const mintStatement = (
  actor: Parameters<typeof asRole>[1],
  ownerId: string,
  opts: { buildingId?: string | null; from?: string; to?: string; expiresIn?: string } = {}
) =>
  asRole(world.db, actor, (tx) =>
    tx.query<MintRow>(
      `select * from public.create_share_link(
         'statement', null, $1, $2, $3::date, $4::date, 'en', $5::interval)`,
      [
        ownerId,
        opts.buildingId ?? null,
        opts.from ?? "2026-01-01",
        opts.to ?? "2026-01-31",
        opts.expiresIn ?? "7 days",
      ]
    )
  )

const mintReceipt = (actor: Parameters<typeof asRole>[1], paymentId: string) =>
  asRole(world.db, actor, (tx) =>
    tx.query<MintRow>(
      "select * from public.create_share_link('receipt', $1, null, null, null, null, 'en', '7 days'::interval)",
      [paymentId]
    )
  )

// ── the token resolves to exactly its own document ──────────────────────────

describe("a live token resolves to exactly its own document", () => {
  it("mints a statement link and resolves it to that owner and period only", async () => {
    const [minted] = await mintStatement(managerA(), world.a.landlord.entityId, {
      from: "2026-02-01",
      to: "2026-02-28",
    })
    expect(minted.token).toHaveLength(64)
    expect(/^[0-9a-f]{64}$/.test(minted.token)).toBe(true)

    const rows = await resolve(minted.token)
    expect(rows).toHaveLength(1)
    expect(rows[0].kind).toBe("statement")
    expect(rows[0].org_id).toBe(world.a.id)
    expect(rows[0].owner_id).toBe(world.a.landlord.entityId)
    expect(rows[0].payment_id).toBeNull()
    // PGlite hands a `date` column back as a Date; compare the calendar day.
    const iso = (v: unknown) => new Date(v as string).toISOString().slice(0, 10)
    expect(iso(rows[0].period_from)).toBe("2026-02-01")
    expect(iso(rows[0].period_to)).toBe("2026-02-28")
  })

  it("mints a receipt link and resolves it to that payment only", async () => {
    const [minted] = await mintReceipt(staffA(), world.a.paymentId)
    const rows = await resolve(minted.token)
    expect(rows).toHaveLength(1)
    expect(rows[0].kind).toBe("receipt")
    expect(rows[0].org_id).toBe(world.a.id)
    expect(rows[0].payment_id).toBe(world.a.paymentId)
    expect(rows[0].owner_id).toBeNull()
  })

  it("stores only the hash — the raw token is nowhere in the row", async () => {
    const [minted] = await mintReceipt(staffA(), world.a.paymentId)
    const stored = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ token_hash: string }>(
        "select token_hash from public.share_links where id = $1",
        [minted.share_id]
      )
    )
    expect(stored[0].token_hash).toBe(sha256Hex(minted.token))
    expect(stored[0].token_hash).not.toContain(minted.token)
  })

  it("bumps the view counter every time it resolves, and not otherwise", async () => {
    const [minted] = await mintReceipt(staffA(), world.a.paymentId)
    const count = () =>
      asRole(world.db, { role: "service_role" }, (tx) =>
        tx.query<{ view_count: number }>(
          "select view_count from public.share_links where id = $1",
          [minted.share_id]
        )
      ).then((r) => Number(r[0].view_count))

    expect(await count()).toBe(0)
    await resolve(minted.token)
    expect(await count()).toBe(1)
    await resolve(minted.token)
    expect(await count()).toBe(2)
    // A miss never counts.
    await resolve("deadbeef".repeat(8))
    expect(await count()).toBe(2)
  })
})

// ── a wrong / expired / revoked / unknown token resolves to nothing ─────────

describe("a token that should not work resolves to nothing", () => {
  it("an unknown token resolves to zero rows", async () => {
    expect(await resolve("00".repeat(32))).toHaveLength(0)
  })

  it("a malformed hash resolves to zero rows, never an error", async () => {
    const rows = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query("select * from public.resolve_share_link($1)", ["not-a-hash"])
    )
    expect(rows).toHaveLength(0)
  })

  it("an expired token resolves to nothing", async () => {
    // Mint at the one-hour floor, then push expires_at into the past to model a
    // link that has aged out (create_share_link refuses a sub-hour interval, so
    // the ageing is done to the row, not through the mint).
    const [minted] = await mintReceipt(staffA(), world.a.paymentId)
    await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query("update public.share_links set expires_at = now() - interval '1 minute' where id = $1", [
        minted.share_id,
      ])
    )
    expect(await resolve(minted.token)).toHaveLength(0)
  })

  it("a revoked token resolves to nothing", async () => {
    const [minted] = await mintReceipt(staffA(), world.a.paymentId)
    expect(await resolve(minted.token)).toHaveLength(1)
    await asRole(world.db, staffA(), (tx) =>
      tx.query("select public.revoke_share_link($1)", [minted.share_id])
    )
    expect(await resolve(minted.token)).toHaveLength(0)
  })
})

// ── org A's document cannot be minted or reached by org B ───────────────────

describe("a link cannot cross the org boundary", () => {
  it("org B's manager cannot mint a statement for org A's owner", async () => {
    const message = await expectDenied(
      world.db,
      managerB(),
      "select * from public.create_share_link('statement', null, $1, null, '2026-01-01'::date, '2026-01-31'::date, 'en', '7 days'::interval)",
      [world.a.landlord.entityId]
    )
    expect(message).toMatch(/may not share|not in this office|no such owner/i)
  })

  it("org B's manager cannot mint a receipt for org A's payment", async () => {
    const message = await expectDenied(
      world.db,
      managerB(),
      "select * from public.create_share_link('receipt', $1, null, null, null, null, 'en', '7 days'::interval)",
      [world.a.paymentId]
    )
    expect(message).toMatch(/not one this office may share/i)
  })

  it("org B's landlord cannot mint a statement for org A's owner", async () => {
    const message = await expectDenied(
      world.db,
      landlordB(),
      "select * from public.create_share_link('statement', null, $1, null, '2026-01-01'::date, '2026-01-31'::date, 'en', '7 days'::interval)",
      [world.a.landlord.entityId]
    )
    expect(message).toMatch(/may not share this statement/i)
  })

  it("org B's manager cannot revoke org A's seeded link", async () => {
    // The share_links fixture row for org A is invisible-then-untouched to B.
    const before = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ revoked_at: string | null }>(
        "select revoked_at from public.share_links where id = $1",
        [world.a.shareLinkId]
      )
    )
    expect(before[0].revoked_at).toBeNull()
    // A manager of B revoking A's link is a no-op (unknown to them), not a write.
    await asRole(world.db, managerB(), (tx) =>
      tx.query("select public.revoke_share_link($1)", [world.a.shareLinkId])
    )
    const after = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ revoked_at: string | null }>(
        "select revoked_at from public.share_links where id = $1",
        [world.a.shareLinkId]
      )
    )
    expect(after[0].revoked_at).toBeNull()
  })
})

// ── the public resolve path cannot be coerced onto another document ─────────

describe("the public resolve path returns only the token's document", () => {
  it("a statement token never yields a payment id, and a receipt token never an owner id", async () => {
    const [stmt] = await mintStatement(managerA(), world.a.landlord.entityId)
    const [rcpt] = await mintReceipt(staffA(), world.a.paymentId)

    const s = (await resolve(stmt.token))[0]
    expect(s.payment_id).toBeNull()
    expect(s.owner_id).toBe(world.a.landlord.entityId)

    const r = (await resolve(rcpt.token))[0]
    expect(r.owner_id).toBeNull()
    expect(r.payment_id).toBe(world.a.paymentId)
  })

  it("resolve is not callable by an office session — only service_role holds it", async () => {
    // A manager cannot call resolve_share_link even with the correct hash: the
    // public path runs under the admin client alone, so a leaked hash in an
    // office context buys nothing.
    const message = await expectDenied(
      world.db,
      managerA(),
      "select * from public.resolve_share_link($1)",
      [sha256Hex("whatever")]
    )
    expect(message).toMatch(/permission denied|not.*exist|function/i)
  })

  it("shared_statement_rows returns exactly the token's owner figures, no other owner's", async () => {
    // Mint against org A's landlord, then confirm the assembled payload names
    // that owner and carries the office branding — and that a receipt token
    // yields nothing from the statement path.
    const [stmt] = await mintStatement(managerA(), world.a.landlord.entityId, {
      from: "2020-01-01",
      to: "2030-12-31",
    })
    const payload = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ rows: { owner_id: string; org_id: string; org: { name_en: string } } }>(
        "select public.shared_statement_rows($1) as rows",
        [sha256Hex(stmt.token)]
      )
    )
    const rows = payload[0].rows
    expect(rows.owner_id).toBe(world.a.landlord.entityId)
    expect(rows.org_id).toBe(world.a.id)
    expect(rows.org.name_en).toBeTruthy()

    const [rcpt] = await mintReceipt(staffA(), world.a.paymentId)
    const none = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ rows: unknown }>("select public.shared_statement_rows($1) as rows", [
        sha256Hex(rcpt.token),
      ])
    )
    expect(none[0].rows).toBeNull()
  })
})

// ── mint gating: the role that can see the document ─────────────────────────

describe("minting is gated to the role that can see the document", () => {
  it("office staff may mint a receipt", async () => {
    const rows = await mintReceipt(staffA(), world.a.paymentId)
    expect(rows[0].token).toHaveLength(64)
  })

  it("office staff may NOT mint a statement (financial, manager+)", async () => {
    const message = await expectDenied(
      world.db,
      staffA(),
      "select * from public.create_share_link('statement', null, $1, null, '2026-01-01'::date, '2026-01-31'::date, 'en', '7 days'::interval)",
      [world.a.landlord.entityId]
    )
    expect(message).toMatch(/may not share this statement/i)
  })

  it("a property manager may mint a statement", async () => {
    const rows = await mintStatement(managerA(), world.a.landlord.entityId)
    expect(rows[0].token).toHaveLength(64)
  })

  it("the landlord may mint their OWN statement", async () => {
    const rows = await mintStatement(landlordA(), world.a.landlord.entityId)
    expect(rows[0].token).toHaveLength(64)
    const resolved = await resolve(rows[0].token)
    expect(resolved[0].owner_id).toBe(world.a.landlord.entityId)
  })

  it("a landlord may not mint another landlord's statement in the same office", async () => {
    // Org A has a co-landlord on the shared building; the primary landlord must
    // not be able to mint the co-landlord's statement.
    const coId = world.a.coLandlord?.entityId
    if (!coId) return
    const message = await expectDenied(
      world.db,
      landlordA(),
      "select * from public.create_share_link('statement', null, $1, null, '2026-01-01'::date, '2026-01-31'::date, 'en', '7 days'::interval)",
      [coId]
    )
    expect(message).toMatch(/may not share this statement/i)
  })

  it("the expiry is bounded: under an hour and over thirty days are both refused", async () => {
    const tooShort = await expectDenied(
      world.db,
      staffA(),
      "select * from public.create_share_link('receipt', $1, null, null, null, null, 'en', '30 minutes'::interval)",
      [world.a.paymentId]
    )
    expect(tooShort).toMatch(/between an hour and thirty days/i)

    const tooLong = await expectDenied(
      world.db,
      staffA(),
      "select * from public.create_share_link('receipt', $1, null, null, null, null, 'en', '60 days'::interval)",
      [world.a.paymentId]
    )
    expect(tooLong).toMatch(/between an hour and thirty days/i)
  })

  it("the default lifetime is seven days", async () => {
    const [minted] = await asRole(world.db, staffA(), (tx) =>
      tx.query<MintRow>(
        // Omit the interval so the default applies.
        "select * from public.create_share_link('receipt', $1)",
        [world.a.paymentId]
      )
    )
    const row = await asRole(world.db, { role: "service_role" }, (tx) =>
      tx.query<{ days: number }>(
        "select extract(day from (expires_at - created_at))::int as days from public.share_links where id = $1",
        [minted.share_id]
      )
    )
    expect(Number(row[0].days)).toBe(7)
  })
})

// ── the office may list its own links; token_hash is never readable ─────────

describe("the office read grant", () => {
  it("a manager lists their org's links but not the hash", async () => {
    await mintReceipt(staffA(), world.a.paymentId)
    const rows = await asRole(world.db, managerA(), (tx) =>
      tx.query<{ id: string; kind: string }>(
        "select id, kind from public.share_links where org_id = $1",
        [world.a.id]
      )
    )
    expect(rows.length).toBeGreaterThan(0)

    // token_hash is off the column grant: selecting it is refused.
    const denied = await expectDenied(
      world.db,
      managerA(),
      "select token_hash from public.share_links where org_id = $1",
      [world.a.id]
    )
    expect(denied).toMatch(/permission denied|token_hash/i)
  })

  it("staff hold no read on share_links (financial surface, manager+)", async () => {
    const rows = await asRole(world.db, staffA(), (tx) =>
      tx.query("select id from public.share_links where org_id = $1", [world.a.id])
    )
    expect(rows).toHaveLength(0)
  })
})
