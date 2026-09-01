import { createHmac } from "node:crypto"

import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Unit tests for the Tap adapter (apps/app/src/lib/payments/gateway/providers/tap.ts).
 * Tap is the multi-currency GCC gateway and the ONE adapter where the minor-unit
 * exponent matters — OMR/KWD/BHD are 1000, AED/SAR/QAR are 100 — so these tests
 * pin both directions of the conversion (no cross-exponent bug) and prove the
 * webhook signature is accepted for a correct vector and rejected for a tampered
 * one. The adapter is server-only; the one test runner in the repo is packages/db's
 * vitest, so we stub the server-only guard and import the module directly.
 */
vi.mock("server-only", () => ({}))

// eslint import order is not enforced in packages/db; import after the mock so the
// server-only guard is neutralised before the module graph loads.
import {
  buildTapHashDigest,
  decimalToMinorUnits,
  minorToDecimalString,
  tapProvider,
  tapStatusToPaymentStatus,
} from "../../../../apps/app/src/lib/payments/gateway/providers/tap"

const SECRET = "sk_test_hashkey_0123456789"

/** Independently compute what Tap would put in the `hashstring` header, using the
 *  documented digest ordering, so the assertion is not circular with the adapter's
 *  own signer. */
const sign = (digest: string) =>
  createHmac("sha256", SECRET).update(digest, "utf8").digest("hex")

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// ── minor-unit conversion, both directions, per currency ─────────────────────

describe("minor units convert per currency exponent, never assuming 1000", () => {
  it("formats OMR (exponent 3) minor units to a 3-decimal amount", () => {
    expect(minorToDecimalString(300_000, "OMR")).toBe("300.000")
    expect(minorToDecimalString(1_000, "OMR")).toBe("1.000")
    expect(minorToDecimalString(1, "OMR")).toBe("0.001")
  })

  it("formats AED (exponent 2) minor units to a 2-decimal amount", () => {
    expect(minorToDecimalString(1_050, "AED")).toBe("10.50")
    expect(minorToDecimalString(5, "AED")).toBe("0.05")
    expect(minorToDecimalString(100, "AED")).toBe("1.00")
  })

  it("parses OMR amounts back to 1000-per-unit minor units", () => {
    expect(decimalToMinorUnits("1.000", "OMR")).toBe(1_000)
    expect(decimalToMinorUnits("300", "OMR")).toBe(300_000)
    expect(decimalToMinorUnits(0.001, "OMR")).toBe(1)
  })

  it("parses AED amounts back to 100-per-unit minor units", () => {
    expect(decimalToMinorUnits("10.50", "AED")).toBe(1_050)
    expect(decimalToMinorUnits(10.5, "AED")).toBe(1_050)
    expect(decimalToMinorUnits("1", "AED")).toBe(100)
  })

  it("does NOT cross exponents — 1050 AED minor units are 10.50, not 1.050", () => {
    // The cross-exponent bug this guards: treating AED as 1000-per-unit would make
    // 1050 minor units render "1.050" and round-trip to 105 minor units.
    const asAed = minorToDecimalString(1_050, "AED") // "10.50"
    expect(decimalToMinorUnits(asAed, "AED")).toBe(1_050)
    const asOmr = minorToDecimalString(1_050, "OMR") // "1.050"
    expect(asOmr).toBe("1.050")
    expect(decimalToMinorUnits(asOmr, "OMR")).toBe(1_050)
    // Same integer, different currency → different major amount.
    expect(asAed).not.toBe(asOmr)
  })
})

describe("Tap status maps to our lifecycle", () => {
  it("maps the terminal states", () => {
    expect(tapStatusToPaymentStatus("CAPTURED")).toBe("paid")
    expect(tapStatusToPaymentStatus("FAILED")).toBe("failed")
    expect(tapStatusToPaymentStatus("DECLINED")).toBe("failed")
    expect(tapStatusToPaymentStatus("CANCELLED")).toBe("cancelled")
    expect(tapStatusToPaymentStatus("ABANDONED")).toBe("expired")
    expect(tapStatusToPaymentStatus("INITIATED")).toBe("pending")
    expect(tapStatusToPaymentStatus("REFUNDED")).toBe("refunded")
  })
})

// ── verifyWebhook: known-good vector accepted, tampered rejected ─────────────

const provider = tapProvider.create({ secretKey: SECRET })

const aedCharge = {
  id: "chg_TSaed01",
  status: "CAPTURED",
  amount: 10.5,
  currency: "AED",
  transaction: { url: "https://pay.tap/x", created: "1699999999999" },
  reference: { transaction: "org1:contract1:tok", payment: "pay_ref_1", gateway: "gw_1" },
  metadata: { reference: "org1:contract1:tok" },
}

const rawOf = (obj: unknown) => Buffer.from(JSON.stringify(obj), "utf8")
const headersOf = (hash: string) => new Headers({ hashstring: hash })

describe("verifyWebhook accepts a correct Tap vector", () => {
  it("verifies the documented hashstring digest and returns the settled figures", () => {
    const digest = buildTapHashDigest(aedCharge)
    // Pin the exact digest ordering/format the adapter signs.
    expect(digest).toBe(
      "x_idchg_TSaed01x_amount10.50x_currencyAEDx_gateway_referencegw_1x_payment_referencepay_ref_1x_statusCAPTUREDx_created1699999999999"
    )
    const header = sign(digest)

    const result = provider.verifyWebhook(rawOf(aedCharge), headersOf(header), SECRET)
    expect(result.verified).toBe(true)
    if (!result.verified) return
    expect(result.sessionId).toBe("chg_TSaed01")
    expect(result.eventId).toBe("chg_TSaed01:paid")
    expect(result.reference).toBe("org1:contract1:tok")
    expect(result.status).toBe("paid")
    // AED 10.50 → 1050 minor units (exponent 2), NOT 10500.
    expect(result.amountMinorUnits).toBe(1_050)
    expect(result.currency).toBe("AED")
  })

  it("verifies an OMR (1000-per-unit) charge and returns 1000 minor units", () => {
    const omrCharge = {
      id: "chg_TSomr01",
      status: "CAPTURED",
      amount: "1.000",
      currency: "OMR",
      transaction: { url: "https://pay.tap/y", created: "1700000000000" },
      reference: { transaction: "orgA:contractA:t2", payment: "pay_2", gateway: "" },
      metadata: { reference: "orgA:contractA:t2" },
    }
    const header = sign(buildTapHashDigest(omrCharge))
    const result = provider.verifyWebhook(rawOf(omrCharge), headersOf(header), SECRET)
    expect(result.verified).toBe(true)
    if (!result.verified) return
    // OMR 1.000 → 1000 minor units (exponent 3).
    expect(result.amountMinorUnits).toBe(1_000)
    expect(result.currency).toBe("OMR")
  })
})

describe("verifyWebhook rejects anything unsigned or tampered", () => {
  it("rejects a tampered amount — the header no longer matches the body", () => {
    const header = sign(buildTapHashDigest(aedCharge)) // signed for 10.50
    const tampered = { ...aedCharge, amount: 20.5 } // attacker doubles it
    const result = provider.verifyWebhook(rawOf(tampered), headersOf(header), SECRET)
    expect(result.verified).toBe(false)
    if (result.verified) return
    expect(result.reason).toMatch(/mismatch/i)
  })

  it("rejects a missing hashstring header", () => {
    const result = provider.verifyWebhook(rawOf(aedCharge), new Headers(), SECRET)
    expect(result.verified).toBe(false)
  })

  it("rejects a signature made with the wrong secret", () => {
    const header = createHmac("sha256", "sk_test_WRONG")
      .update(buildTapHashDigest(aedCharge), "utf8")
      .digest("hex")
    const result = provider.verifyWebhook(rawOf(aedCharge), headersOf(header), SECRET)
    expect(result.verified).toBe(false)
  })

  it("rejects an unparseable body without throwing", () => {
    const result = provider.verifyWebhook(
      Buffer.from("not json", "utf8"),
      headersOf("deadbeef"),
      SECRET
    )
    expect(result.verified).toBe(false)
  })
})

// ── createCheckoutSession: outbound amount conversion, per currency ──────────

describe("createCheckoutSession sends Tap the correct decimal amount per currency", () => {
  const captureBody = () => {
    // The mock carries fetch's parameter signature so mock.calls is typed as
    // [input, init?][] — an argless vi.fn() types calls[0] as the empty tuple
    // and every body assertion below fails to compile.
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => ({
      ok: true,
      json: async () => ({ id: "chg_new", transaction: { url: "https://pay.tap/session" } }),
    }))
    vi.stubGlobal("fetch", fetchMock)
    return fetchMock
  }

  it("converts OMR 300000 minor units to amount 300 (3-decimal currency)", async () => {
    const fetchMock = captureBody()
    const session = await provider.createCheckoutSession({
      amountMinorUnits: 300_000,
      currency: "OMR",
      reference: "o:c:t",
      idempotencyKey: "o:c:t",
      successUrl: "https://app/success",
      cancelUrl: "https://app/cancel",
    })
    expect(session.sessionId).toBe("chg_new")
    expect(session.redirectUrl).toBe("https://pay.tap/session")

    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))
    expect(body.amount).toBe(300) // 300000 / 1000
    expect(body.currency).toBe("OMR")
    expect(body.reference.transaction).toBe("o:c:t")
    expect(body.metadata.reference).toBe("o:c:t")
  })

  it("converts AED 1050 minor units to amount 10.5 (2-decimal currency)", async () => {
    const fetchMock = captureBody()
    await provider.createCheckoutSession({
      amountMinorUnits: 1_050,
      currency: "AED",
      reference: "o:c:t",
      idempotencyKey: "o:c:t",
      successUrl: "https://app/success",
      cancelUrl: "https://app/cancel",
    })
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))
    expect(body.amount).toBe(10.5) // 1050 / 100, NOT 1.05
    expect(body.currency).toBe("AED")
  })

  it("carries the Bearer secret key and never an ambient/env key", async () => {
    const fetchMock = captureBody()
    await provider.createCheckoutSession({
      amountMinorUnits: 100,
      currency: "AED",
      reference: "o:c:t",
      idempotencyKey: "o:c:t",
      successUrl: "https://app/success",
      cancelUrl: "https://app/cancel",
    })
    const init = fetchMock.mock.calls[0]![1] as RequestInit
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${SECRET}`)
  })

  it("throws when built with no injected secret — no Lucent account to fall back to", async () => {
    const noCreds = tapProvider.create({})
    await expect(
      noCreds.createCheckoutSession({
        amountMinorUnits: 100,
        currency: "AED",
        reference: "o:c:t",
        idempotencyKey: "o:c:t",
        successUrl: "https://app/success",
        cancelUrl: "https://app/cancel",
      })
    ).rejects.toThrow(/missing secretKey/i)
  })
})
