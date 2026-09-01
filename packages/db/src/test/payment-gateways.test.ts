import { randomUUID } from "node:crypto"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { asRole, expectDenied } from "../migrations"
import { createWorld, n, type World } from "./world"

/**
 * Step 14 (§8.5 online payments, §8.5.1 payment security) — the SQL backbone of
 * the pluggable payment-gateway layer. The gateway TABLES, their forced RLS,
 * owner-only policies and the column grants that withhold the encrypted blobs all
 * shipped in 0004/0006 and are exercised by the isolation suite already; this
 * file proves the STEP-14 additions in 0028 and the §8.5.1 invariants that stand
 * on them:
 *
 *   • OWNER-ONLY. Only the org owner may read or change a gateway connection —
 *     never a manager, never staff — and the encrypted credential columns are off
 *     every client grant, so even the owner reads only the fingerprint.
 *   • The owner-only WRITE PATH. save_gateway_credentials / clear_gateway_credentials
 *     restate the owner-and-writable gate in the body; a manager or staff caller
 *     is refused, and a new connection is born DISABLED (inert by default).
 *   • WEBHOOK REPLAY. The unique (provider, external_event_id) rejects a duplicate
 *     event.
 *   • IDEMPOTENCY + AMOUNT/CURRENCY. record_online_payment credits once per gateway
 *     session (a replayed webhook never double-credits), verifies currency against
 *     the organisation, and rejects overpayment so no baisa is invented.
 *   • NO-PLATFORM-FALLBACK. The webhook-safe credit RPC is service-role only and
 *     demands a real, named organisation — there is no ambient or platform account
 *     it can credit against. (The TypeScript checkout orchestrator enforces the
 *     other half by construction: createOnlineCheckout throws NoEnabledGatewayError
 *     when the org has no enabled decrypted connection, with no code path to a
 *     Lucent merchant account.)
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

const service = <R = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  asRole(world.db, { role: "service_role" }, (tx) => tx.query<R>(sql, params))

const isoDate = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10)

/** A dedicated contract in org A with one outstanding charge of a known amount,
 *  built through the service role so record_online_payment tests are isolated
 *  from the shared fixture rows. */
const makeContract = async (amount: number) => {
  const contractId = randomUUID()
  const chargeId = randomUUID()
  await service(
    `insert into public.contracts
       (id, org_id, unit_id, tenant_id, start_date, end_date, rent_baisa,
        payment_frequency, deposit_baisa, status)
     values ($1, $2, $3, $4, $5, $6, $7, 'monthly', 0, 'active')`,
    [contractId, world.a.id, world.a.unitId, world.a.tenant.entityId, isoDate(-200), isoDate(200), amount]
  )
  await service(
    `insert into public.rent_charges
       (id, org_id, contract_id, due_date, period_start, period_end,
        amount_baisa, amount_paid_baisa, status)
     values ($1, $2, $3, $4, $5, $6, $7, 0, 'due')`,
    [chargeId, world.a.id, contractId, isoDate(-5), isoDate(-35), isoDate(-5), amount]
  )
  return { contractId, chargeId }
}

// ── OWNER-ONLY access to a gateway connection ────────────────────────────────

describe("a gateway connection is the org owner's alone", () => {
  it("lets the owner read the fingerprint and status", async () => {
    const rows = await asRole(world.db, ownerA(), (tx) =>
      tx.query(
        `select provider, credentials_fingerprint, is_enabled
           from public.payment_gateway_connections where id = $1`,
        [world.a.gatewayId]
      )
    )
    expect(rows).toHaveLength(1)
    expect(String(rows[0].credentials_fingerprint)).toMatch(/^fp-/)
  })

  it("hides the encrypted credential columns from the owner too", async () => {
    // The blobs are off every client grant (0006): even the owner cannot select
    // them, so a secret can never leave the database through PostgREST.
    const credMsg = await expectDenied(
      world.db,
      ownerA(),
      `select credentials_encrypted from public.payment_gateway_connections where id = $1`,
      [world.a.gatewayId]
    )
    expect(credMsg).toMatch(/permission denied|credentials_encrypted/i)

    const secretMsg = await expectDenied(
      world.db,
      ownerA(),
      `select webhook_secret_encrypted from public.payment_gateway_connections where id = $1`,
      [world.a.gatewayId]
    )
    expect(secretMsg).toMatch(/permission denied|webhook_secret_encrypted/i)
  })

  it("shows a manager and staff nothing", async () => {
    for (const actor of [managerA(), staffA()]) {
      const rows = await asRole(world.db, actor, (tx) =>
        tx.query(`select id from public.payment_gateway_connections where id = $1`, [
          world.a.gatewayId,
        ])
      )
      expect(rows).toHaveLength(0)
    }
  })

  it("shows another office's owner nothing", async () => {
    const rows = await asRole(world.db, ownerB(), (tx) =>
      tx.query(`select id from public.payment_gateway_connections where id = $1`, [
        world.a.gatewayId,
      ])
    )
    expect(rows).toHaveLength(0)
  })

  it("refuses a manager's attempt to toggle it, leaving the row untouched", async () => {
    // The column grant lets any authenticated token name is_enabled, but the
    // owner_update policy admits only the owner, so a manager's UPDATE matches no
    // row.
    await asRole(world.db, managerA(), (tx) =>
      tx.query(
        `update public.payment_gateway_connections set is_enabled = false where id = $1`,
        [world.a.gatewayId]
      )
    )
    const rows = await asRole(world.db, ownerA(), (tx) =>
      tx.query(`select is_enabled from public.payment_gateway_connections where id = $1`, [
        world.a.gatewayId,
      ])
    )
    expect(rows[0].is_enabled).toBe(true)
  })

  it("refuses a client INSERT — a connection is born only server-side", async () => {
    const msg = await expectDenied(
      world.db,
      ownerA(),
      `insert into public.payment_gateway_connections (org_id, provider, currency)
         values ($1, 'tap', 'OMR')`,
      [world.a.id]
    )
    expect(msg).toMatch(/permission denied|policy/i)
  })
})

// ── the owner-only WRITE PATH (save_gateway_credentials) ─────────────────────

describe("saving gateway credentials is owner-only and inert by default", () => {
  it("refuses a manager and staff", async () => {
    for (const actor of [managerA(), staffA()]) {
      const msg = await expectDenied(
        world.db,
        actor,
        `select * from public.save_gateway_credentials(
           'tap', 'Tap', 'OMR', decode('01020304','hex'), 'fp-tap', decode('0506','hex'))`
      )
      expect(msg).toMatch(/owner|insufficient_privilege|permitted/i)
    }
  })

  it("lets the owner save a NEW provider, created disabled, ciphertext stored", async () => {
    const rows = await asRole(world.db, ownerA(), (tx) =>
      tx.query<{ out_is_enabled: boolean; out_credentials_fingerprint: string }>(
        `select out_is_enabled, out_credentials_fingerprint
           from public.save_gateway_credentials(
             'tap', 'Tap', 'OMR', decode('0a0b0c0d','hex'), 'fp-tap-new', decode('0e0f','hex'))`
      )
    )
    expect(rows).toHaveLength(1)
    // Inert by default: a freshly-saved gateway collects nothing until enabled.
    expect(rows[0].out_is_enabled).toBe(false)
    expect(rows[0].out_credentials_fingerprint).toBe("fp-tap-new")

    // The ciphertext is really stored (read under service_role, which bypasses
    // the grant that hides it from clients).
    const stored = await service<{ len: number }>(
      `select length(credentials_encrypted) as len
         from public.payment_gateway_connections where org_id = $1 and provider = 'tap'`,
      [world.a.id]
    )
    expect(n(stored[0].len)).toBe(4)
  })

  it("writes a redacted audit row that never carries the ciphertext", async () => {
    const audit = await service<{ action: string; after_json: Record<string, unknown> }>(
      `select action, after_json from public.audit_log
        where org_id = $1 and entity_type = 'payment_gateway_connections'
        order by created_at desc limit 1`,
      [world.a.id]
    )
    expect(audit.length).toBeGreaterThan(0)
    expect(audit[0].action).toMatch(/payment_gateway_connections\.(created|updated)/)
    expect(audit[0].after_json).toHaveProperty("credentials_fingerprint")
    expect(JSON.stringify(audit[0].after_json)).not.toContain("credentials_encrypted")
  })

  it("removes a connection: nulls the secrets and disables it", async () => {
    await asRole(world.db, ownerA(), (tx) =>
      tx.query(`select public.clear_gateway_credentials('tap')`)
    )
    const row = await service<{
      credentials_encrypted: string | null
      is_enabled: boolean
    }>(
      `select credentials_encrypted, is_enabled
         from public.payment_gateway_connections where org_id = $1 and provider = 'tap'`,
      [world.a.id]
    )
    expect(row[0].credentials_encrypted).toBeNull()
    expect(row[0].is_enabled).toBe(false)
  })
})

// ── a connection collects only in the org's own currency (§8.5.1) ────────────

describe("saving a gateway connection is pinned to the org's currency", () => {
  // Org A bills in OMR (organizations.currency defaults to OMR, 0003). A
  // connection saved in any other currency would charge the org's minor-unit
  // amount interpreted in the wrong currency at the provider (an overcharge) and
  // then orphan the settlement webhook against record_online_payment's
  // org-currency check — so save_gateway_credentials refuses it outright.
  it("rejects a currency that is not the organisation's own", async () => {
    const msg = await expectDenied(
      world.db,
      ownerA(),
      `select * from public.save_gateway_credentials(
         'paymob', 'Paymob', 'AED', decode('01020304','hex'), 'fp-paymob-aed', decode('0506','hex'))`
    )
    expect(msg).toMatch(/currency|does not match/i)

    // The mismatch aborted before any row was born — nothing was written.
    const rows = await service<{ c: number }>(
      `select count(*)::int as c from public.payment_gateway_connections
         where org_id = $1 and provider = 'paymob'`,
      [world.a.id]
    )
    expect(n(rows[0].c)).toBe(0)
  })

  it("accepts a currency that matches the organisation's own", async () => {
    const rows = await asRole(world.db, ownerA(), (tx) =>
      tx.query<{ out_is_enabled: boolean; out_credentials_fingerprint: string }>(
        `select out_is_enabled, out_credentials_fingerprint
           from public.save_gateway_credentials(
             'paymob', 'Paymob', 'OMR', decode('0a0b0c0d','hex'), 'fp-paymob-ok', decode('0e0f','hex'))`
      )
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].out_is_enabled).toBe(false)
    expect(rows[0].out_credentials_fingerprint).toBe("fp-paymob-ok")

    // The stored row really carries the org's own currency.
    const stored = await service<{ currency: string }>(
      `select currency from public.payment_gateway_connections
         where org_id = $1 and provider = 'paymob'`,
      [world.a.id]
    )
    expect(stored[0].currency).toBe("OMR")
  })
})

// ── record_online_payment: idempotency, currency, overpayment, no-fallback ───

describe("crediting an online payment through the webhook-safe RPC", () => {
  it("is service-role only — a client token cannot call it", async () => {
    const msg = await expectDenied(
      world.db,
      ownerA(),
      `select * from public.record_online_payment(
         $1, $2, 500000, 'OMR', 'sess-client', 'evt-client', 'paid')`,
      [world.a.id, world.a.contractId]
    )
    expect(msg).toMatch(/permission denied/i)
  })

  it("credits the contract once and writes an allocation", async () => {
    const { contractId, chargeId } = await makeContract(300_000)
    const rows = await service<{ payment_id: string }>(
      `select payment_id from public.record_online_payment(
         $1, $2, 300000, 'OMR', 'sess-1', 'evt-1', 'paid')`,
      [world.a.id, contractId]
    )
    expect(rows).toHaveLength(1)

    const charge = await service<{ amount_paid_baisa: number; status: string }>(
      `select amount_paid_baisa, status from public.rent_charges where id = $1`,
      [chargeId]
    )
    expect(n(charge[0].amount_paid_baisa)).toBe(300_000)
    expect(charge[0].status).toBe("paid")

    const alloc = await service<{ c: number }>(
      `select count(*)::int as c from public.payment_allocations where payment_id = $1`,
      [rows[0].payment_id]
    )
    expect(n(alloc[0].c)).toBe(1)

    const method = await service<{ method: string }>(
      `select method from public.payments where id = $1`,
      [rows[0].payment_id]
    )
    expect(method[0].method).toBe("online")
  })

  it("is idempotent on the gateway session — a replayed webhook never double-credits", async () => {
    const { contractId, chargeId } = await makeContract(200_000)
    const first = await service<{ payment_id: string }>(
      `select payment_id from public.record_online_payment(
         $1, $2, 200000, 'OMR', 'sess-dup', 'evt-a', 'paid')`,
      [world.a.id, contractId]
    )
    const second = await service<{ payment_id: string }>(
      `select payment_id from public.record_online_payment(
         $1, $2, 200000, 'OMR', 'sess-dup', 'evt-b', 'paid')`,
      [world.a.id, contractId]
    )
    // Same payment back, and only one row exists for that session.
    expect(second[0].payment_id).toBe(first[0].payment_id)

    const count = await service<{ c: number }>(
      `select count(*)::int as c from public.payments
        where org_id = $1 and gateway_session_id = 'sess-dup' and deleted_at is null`,
      [world.a.id]
    )
    expect(n(count[0].c)).toBe(1)

    // The charge was credited exactly once.
    const charge = await service<{ amount_paid_baisa: number }>(
      `select amount_paid_baisa from public.rent_charges where id = $1`,
      [chargeId]
    )
    expect(n(charge[0].amount_paid_baisa)).toBe(200_000)

    // That idempotency is enforced by construction, not just by the SELECT: a
    // second payments row for the same (org_id, gateway_session_id) is physically
    // impossible (payments_gateway_session_uidx), so two genuinely concurrent
    // deliveries cannot both insert.
    const dupMsg = await expectDenied(
      world.db,
      { role: "service_role" },
      `insert into public.payments (org_id, contract_id, amount_baisa, method, gateway_session_id)
         values ($1, $2, 200000, 'online', 'sess-dup')`,
      [world.a.id, contractId]
    )
    expect(dupMsg).toMatch(/duplicate key|unique/i)
  })

  it("re-crediting a voided session returns the one payment and leaves no phantom charge credit", async () => {
    // Exercises the RPC's concurrency backstop deterministically: void the first
    // online payment so the fast-path SELECT (deleted_at is null) MISSES it, then
    // re-credit the same session. The insert now trips payments_gateway_session_uidx
    // (which ignores deleted_at), the subtransaction rolls the whole credit back,
    // and the handler returns the existing (voided) payment — a session settles
    // exactly once, ever, and the aborted attempt applies nothing to the charge.
    const { contractId, chargeId } = await makeContract(120_000)
    const first = await service<{ payment_id: string }>(
      `select payment_id from public.record_online_payment(
         $1, $2, 120000, 'OMR', 'sess-void', 'evt-v1', 'paid')`,
      [world.a.id, contractId]
    )
    await service(`update public.payments set deleted_at = now() where id = $1`, [
      first[0].payment_id,
    ])
    // As a void would, reverse the credit the payment made on the charge.
    await service(
      `update public.rent_charges set amount_paid_baisa = 0, status = 'due' where id = $1`,
      [chargeId]
    )

    const again = await service<{ payment_id: string }>(
      `select payment_id from public.record_online_payment(
         $1, $2, 120000, 'OMR', 'sess-void', 'evt-v2', 'paid')`,
      [world.a.id, contractId]
    )
    // The one, already-existing (voided) payment comes back — no new row, no error.
    expect(again[0].payment_id).toBe(first[0].payment_id)

    const count = await service<{ c: number }>(
      `select count(*)::int as c from public.payments
        where org_id = $1 and gateway_session_id = 'sess-void'`,
      [world.a.id]
    )
    expect(n(count[0].c)).toBe(1)

    // Critically: the aborted re-credit left NO phantom credit on the charge — the
    // subtransaction rolled its charge update back to zero.
    const charge = await service<{ amount_paid_baisa: number }>(
      `select amount_paid_baisa from public.rent_charges where id = $1`,
      [chargeId]
    )
    expect(n(charge[0].amount_paid_baisa)).toBe(0)
  })

  it("rejects a currency that is not the organisation's", async () => {
    const { contractId } = await makeContract(100_000)
    const msg = await expectDenied(
      world.db,
      { role: "service_role" },
      `select * from public.record_online_payment(
         $1, $2, 100000, 'AED', 'sess-cur', 'evt-cur', 'paid')`,
      [world.a.id, contractId]
    )
    expect(msg).toMatch(/currency/i)
  })

  it("rejects an amount larger than the contract owes, inventing no baisa", async () => {
    const { contractId } = await makeContract(100_000)
    const msg = await expectDenied(
      world.db,
      { role: "service_role" },
      `select * from public.record_online_payment(
         $1, $2, 250000, 'OMR', 'sess-over', 'evt-over', 'paid')`,
      [world.a.id, contractId]
    )
    expect(msg).toMatch(/exceeds the outstanding/i)
  })

  it("has no platform account to credit — an unknown organisation is refused", async () => {
    const { contractId } = await makeContract(100_000)
    const msg = await expectDenied(
      world.db,
      { role: "service_role" },
      `select * from public.record_online_payment(
         $1, $2, 100000, 'OMR', 'sess-noorg', 'evt-noorg', 'paid')`,
      [randomUUID(), contractId]
    )
    expect(msg).toMatch(/organisation .* is not available|not available/i)
  })
})

// ── webhook replay protection at the table ───────────────────────────────────

describe("a duplicate webhook event is rejected by the unique key", () => {
  it("refuses a second row with the same provider and external_event_id", async () => {
    await service(
      `insert into public.payment_webhook_events
         (org_id, provider, external_event_id, payload_json, signature_verified)
       values ($1, 'thawani', 'evt-replay', '{}'::jsonb, true)`,
      [world.a.id]
    )
    const msg = await expectDenied(
      world.db,
      { role: "service_role" },
      `insert into public.payment_webhook_events
         (org_id, provider, external_event_id, payload_json, signature_verified)
       values ($1, 'thawani', 'evt-replay', '{}'::jsonb, true)`,
      [world.a.id]
    )
    expect(msg).toMatch(/duplicate key|unique/i)
  })
})
