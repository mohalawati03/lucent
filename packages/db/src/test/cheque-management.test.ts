import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * Step 4's client-callable RPC public.replace_cheque (migration 0012): the
 * bounce/replace flow (§8.2). It runs SECURITY INVOKER under the caller's own
 * session, resolving the original cheque against app.current_org_id() so the
 * whole act — insert the replacement, flip the original to `replaced`, link the
 * chain, repoint the rent charge — either lands for a cheque the caller's own
 * office holds or is refused before a single row is written.
 *
 * This file carries the HAND-WRITTEN foreign-scope probe that
 * catalogue-invariants.test.ts requires for replace_cheque (its arguments are a
 * uuid id plus text/date/bigint, so the generic all-uuid probe there cannot
 * construct a call). The manager-of-another-office case below is that probe:
 * PROBED_BY_HAND names this file, and the invariant fails if the probe stops
 * mentioning replace_cheque.
 *
 * The cheque surface is manager+ after 0011, so the actors here are managers.
 */

let world: World

beforeAll(async () => {
  world = await createWorld()
}, 120_000)

afterAll(async () => {
  await world.db.close()
})

const managerA = () => ({ userId: world.a.manager.authId, email: world.a.manager.email })

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

type ChequeRow = {
  id: string
  status: string
  amount_baisa: string
  replaced_by_cheque_id: string | null
  bounce_reason: string | null
  bounced_at: string | null
}

const chequeById = (id: string) =>
  service<ChequeRow>(
    `select id, status, amount_baisa, replaced_by_cheque_id, bounce_reason, bounced_at
       from public.cheques where id = $1`,
    [id]
  ).then((rows) => rows[0])

describe("a manager records a bounce and its replacement on their own cheque", () => {
  it("inserts the replacement, flips the original to replaced, links the chain, repoints the charge", async () => {
    // The control. Without a working same-office replace, the cross-org refusal
    // below is also true of a function that refuses everybody.
    const [{ replace_cheque: newId }] = await asRole(world.db, managerA(), (tx) =>
      tx.query<{ replace_cheque: string }>(
        `select public.replace_cheque($1, $2, $3, $4, $5, $6, $7) as replace_cheque`,
        [
          world.a.chequeId,
          "orga-CHQ-9001",
          "2027-03-01",
          500_000,
          "Bank Muscat",
          "Khalid Al Rawahi",
          "insufficient funds",
        ]
      )
    )
    expect(newId).toBeTruthy()

    const original = await chequeById(world.a.chequeId)
    expect(original.status).toBe("replaced")
    expect(original.replaced_by_cheque_id).toBe(newId)
    // The bounce evidence is stamped, never lost (§8.2: legal evidence in Oman).
    expect(original.bounce_reason).toBe("insufficient funds")
    expect(original.bounced_at).not.toBeNull()

    const replacement = await chequeById(newId)
    expect(replacement.status).toBe("pending")
    expect(n(replacement.amount_baisa)).toBe(500_000)
    expect(replacement.replaced_by_cheque_id).toBeNull()

    // The rent charge the original covered now expects the live replacement.
    const [charge] = await service<{ cheque_id: string }>(
      "select cheque_id from public.rent_charges where id = $1",
      [world.a.rentChargeId]
    )
    expect(charge.cheque_id).toBe(newId)
  })
})

describe("a manager cannot replace a cheque held by another office", () => {
  it("is refused with a check_violation, and org B's cheque and ledger are untouched", async () => {
    // The foreign-scope probe catalogue-invariants.test.ts names. Manager A hands
    // replace_cheque org B's cheque id and a fully-formed replacement. The
    // original resolves against app.current_org_id() = org A, so org B's cheque
    // is no row and the whole transaction raises before anything is written.
    const before = await chequeById(world.b.chequeId)
    expect(before.status, "org B's cheque did not start open").toBe("pending")
    expect(before.replaced_by_cheque_id).toBeNull()

    const message = await expectDenied(
      world.db,
      managerA(),
      `select public.replace_cheque($1, $2, $3, $4, $5, $6, $7)`,
      [
        world.b.chequeId,
        "orgb-FORGED-0001",
        "2027-03-01",
        400_000,
        "Bank Muscat",
        "Khalid Al Rawahi",
        "cross-org attempt",
      ]
    )
    expect(message).toMatch(/is not available to replace/i)

    // Org B's cheque is exactly as it was: not replaced, no forward link, no
    // stray bounce evidence.
    const after = await chequeById(world.b.chequeId)
    expect(after.status).toBe("pending")
    expect(after.replaced_by_cheque_id).toBeNull()
    expect(after.bounce_reason).toBeNull()
    expect(after.bounced_at).toBeNull()

    // No replacement row was inserted, in either office, and org B's rent charge
    // still points at its own cheque rather than a forged replacement.
    const [{ forged }] = await service<{ forged: string }>(
      "select count(*)::text as forged from public.cheques where cheque_number = 'orgb-FORGED-0001'"
    )
    expect(n(forged)).toBe(0)

    const [charge] = await service<{ cheque_id: string }>(
      "select cheque_id from public.rent_charges where id = $1",
      [world.b.rentChargeId]
    )
    expect(charge.cheque_id).toBe(world.b.chequeId)
  })
})
