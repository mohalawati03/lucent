import { createHmac } from "node:crypto"

import { afterEach, describe, expect, it, vi } from "vitest"

// The adapter is a server module (`import "server-only"`), which has no runtime
// implementation outside Next's bundler and no types outside Next. Mock it for the
// runtime graph and declare it for tsc so this pure-logic unit test can import the
// real adapter without pulling in the whole app runtime.
vi.mock("server-only", () => ({}))

import {
  mapRefundStatus,
  mapThawaniStatus,
  thawaniProvider,
} from "../../../../apps/app/src/lib/payments/gateway/providers/thawani"

/**
 * Thawani adapter unit tests (§8.5). Proves the two things that must not regress:
 *
 *   1. verifyWebhook accepts a correctly-signed body and rejects a tampered one
 *      (body OR signature), timing-safe HMAC-SHA256 over the raw bytes.
 *   2. Amounts are treated as BAISA end to end — no ×100 / ÷100 anywhere: the
 *      webhook's total_amount lands verbatim in amountMinorUnits, and
 *      createCheckoutSession forwards amountMinorUnits verbatim as Thawani's
 *      unit_amount.
 *
 * Also pins the no-env-fallback invariant (credentials come only from the injected
 * bundle) and the OMR-only currency guard. No network: fetch is stubbed.
 */

const WEBHOOK_SECRET = "whsec_thawani_test"

/** Sign a raw body the way the adapter expects: hex HMAC-SHA256 over the bytes. */
const sign = (raw: Buffer, secret = WEBHOOK_SECRET): string =>
  createHmac("sha256", secret).update(raw).digest("hex")

const webhookBody = (over: Record<string, unknown> = {}): Buffer =>
  Buffer.from(
    JSON.stringify({
      event_type: "checkout.completed",
      event_id: "evt_thw_1",
      data: {
        session_id: "checkout_sess_123",
        client_reference_id: "org:contract:token",
        payment_status: "paid",
        total_amount: 300_000, // 300 OMR expressed in baisa
        currency: "OMR",
        ...over,
      },
    }),
    "utf8"
  )

const headersWith = (signature: string | null): Headers => {
  const h = new Headers()
  if (signature !== null) h.set("thawani-signature", signature)
  return h
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("thawani verifyWebhook — signature", () => {
  // verifyWebhook takes the secret as an argument, so it needs no credentials —
  // exactly how the webhook route calls it (factory.create({})).
  const provider = thawaniProvider.create({})

  it("accepts a correctly-signed body and returns the safe projection", () => {
    const raw = webhookBody()
    const result = provider.verifyWebhook(raw, headersWith(sign(raw)), WEBHOOK_SECRET)

    expect(result.verified).toBe(true)
    if (!result.verified) return
    expect(result.eventId).toBe("evt_thw_1")
    expect(result.sessionId).toBe("checkout_sess_123")
    expect(result.reference).toBe("org:contract:token")
    expect(result.status).toBe("paid")
    expect(result.currency).toBe("OMR")
    // The load-bearing assertion: 300000 baisa in, 300000 out — no scaling.
    expect(result.amountMinorUnits).toBe(300_000)
  })

  it("rejects a tampered body (signature was over the original)", () => {
    const original = webhookBody()
    const goodSignature = sign(original)
    // The amount is inflated after signing; the signature no longer matches.
    const tampered = webhookBody({ total_amount: 999_000 })
    const result = provider.verifyWebhook(
      tampered,
      headersWith(goodSignature),
      WEBHOOK_SECRET
    )
    expect(result.verified).toBe(false)
    if (result.verified) return
    expect(result.reason).toMatch(/signature/i)
  })

  it("rejects a tampered signature over a genuine body", () => {
    const raw = webhookBody()
    const good = sign(raw)
    // Flip the last hex nibble.
    const bad = good.slice(0, -1) + (good.endsWith("0") ? "1" : "0")
    const result = provider.verifyWebhook(raw, headersWith(bad), WEBHOOK_SECRET)
    expect(result.verified).toBe(false)
  })

  it("rejects a body signed under a different secret", () => {
    const raw = webhookBody()
    const result = provider.verifyWebhook(
      raw,
      headersWith(sign(raw, "some_other_secret")),
      WEBHOOK_SECRET
    )
    expect(result.verified).toBe(false)
  })

  it("rejects a missing signature header without throwing", () => {
    const raw = webhookBody()
    const result = provider.verifyWebhook(raw, headersWith(null), WEBHOOK_SECRET)
    expect(result.verified).toBe(false)
    if (result.verified) return
    expect(result.reason).toMatch(/missing signature/i)
  })

  it("rejects a malformed (non-JSON) body even if the signature matches", () => {
    const raw = Buffer.from("not json at all", "utf8")
    const result = provider.verifyWebhook(raw, headersWith(sign(raw)), WEBHOOK_SECRET)
    expect(result.verified).toBe(false)
    if (result.verified) return
    expect(result.reason).toMatch(/malformed/i)
  })

  it("rejects a currency other than OMR", () => {
    const raw = webhookBody({ currency: "AED" })
    const result = provider.verifyWebhook(raw, headersWith(sign(raw)), WEBHOOK_SECRET)
    expect(result.verified).toBe(false)
  })

  it("maps an unpaid event to a non-crediting status", () => {
    const raw = webhookBody({ payment_status: "unpaid" })
    const result = provider.verifyWebhook(raw, headersWith(sign(raw)), WEBHOOK_SECRET)
    expect(result.verified).toBe(true)
    if (!result.verified) return
    expect(result.status).toBe("pending")
  })
})

describe("thawani createCheckoutSession — baisa passthrough & no env fallback", () => {
  it("forwards amountMinorUnits verbatim as unit_amount (baisa, no scaling)", async () => {
    let capturedBody: Record<string, unknown> = {}
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      capturedBody = JSON.parse(String(init.body))
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, code: 2000, data: { session_id: "sess_new" } }),
      } as unknown as Response
    })
    vi.stubGlobal("fetch", fetchMock)

    const provider = thawaniProvider.create({
      secretKey: "sk_test",
      publishableKey: "pk_test",
      environment: "uat",
    })
    const session = await provider.createCheckoutSession({
      amountMinorUnits: 300_000,
      currency: "OMR",
      reference: "org:contract:token",
      idempotencyKey: "org:contract:token",
      successUrl: "https://x/success",
      cancelUrl: "https://x/cancel",
    })

    expect(session.sessionId).toBe("sess_new")
    // Redirect points at Thawani's hosted checkout with the publishable key.
    expect(session.redirectUrl).toContain("/pay/sess_new")
    expect(session.redirectUrl).toContain("key=pk_test")

    const products = capturedBody.products as Array<{ unit_amount: number }>
    // 300000 baisa in → 300000 unit_amount out. A ×100 bug would read 30000000.
    expect(products[0].unit_amount).toBe(300_000)
    expect(capturedBody.client_reference_id).toBe("org:contract:token")

    // The secret key rode in the header, never the body.
    const call = fetchMock.mock.calls[0]
    const headers = (call[1] as RequestInit).headers as Record<string, string>
    expect(headers["thawani-api-key"]).toBe("sk_test")
    expect(String(call[1]!.body)).not.toContain("sk_test")
  })

  it("has no env fallback — a missing secretKey throws even when an env key exists", async () => {
    const prev = process.env.THAWANI_SECRET_KEY
    process.env.THAWANI_SECRET_KEY = "sk_from_env_should_be_ignored"
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network must not be reached")
      })
    )
    try {
      const provider = thawaniProvider.create({}) // no injected credentials
      await expect(
        provider.createCheckoutSession({
          amountMinorUnits: 1_000,
          currency: "OMR",
          reference: "r",
          idempotencyKey: "r",
          successUrl: "https://x/s",
          cancelUrl: "https://x/c",
        })
      ).rejects.toThrow(/missing secretKey/i)
    } finally {
      if (prev === undefined) delete process.env.THAWANI_SECRET_KEY
      else process.env.THAWANI_SECRET_KEY = prev
    }
  })

  it("refuses a non-OMR currency before any network call", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const provider = thawaniProvider.create({ secretKey: "sk", publishableKey: "pk" })
    await expect(
      provider.createCheckoutSession({
        amountMinorUnits: 1_000,
        // deliberately outside supportedCurrencies to prove the guard
        currency: "AED" as "OMR",
        reference: "r",
        idempotencyKey: "r",
        successUrl: "https://x/s",
        cancelUrl: "https://x/c",
      })
    ).rejects.toThrow(/only OMR/i)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("thawani status maps", () => {
  it("maps payment statuses to the shared lifecycle", () => {
    expect(mapThawaniStatus("paid")).toBe("paid")
    expect(mapThawaniStatus("unpaid")).toBe("pending")
    expect(mapThawaniStatus("cancelled")).toBe("cancelled")
    expect(mapThawaniStatus(undefined)).toBe("pending")
  })

  it("maps refund statuses", () => {
    expect(mapRefundStatus("refunded")).toBe("succeeded")
    expect(mapRefundStatus("failed")).toBe("failed")
    expect(mapRefundStatus(undefined)).toBe("pending")
  })
})
