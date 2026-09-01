import "server-only"

import { randomUUID } from "node:crypto"

import type { SupabaseClient } from "@supabase/supabase-js"

import { decryptCredentials } from "./crypto"
import { getProvider } from "./registry"
import type { CheckoutSession, Currency } from "./types"

/**
 * The checkout orchestration (§8.5) and the home of the no-Lucent-account
 * invariant, enforced BY CONSTRUCTION rather than by convention.
 *
 * A checkout session can be created only through createOnlineCheckout, and that
 * function's first act is to load ONE organisation's gateway connection, require
 * it is enabled, and DECRYPT ITS OWN credentials. The provider adapter is then
 * constructed from those credentials and nothing else. There is no branch here
 * that falls back to a platform account, because there is no platform credential
 * anywhere in the codebase to fall back to: if the org has no enabled, decrypted
 * connection, this THROWS (NoEnabledGatewayError) before any provider method is
 * reached. The money settles to the client's own merchant wallet; Lucent is
 * never in the money path.
 *
 * Reads credentials_encrypted, which is off every client grant (0006), so it
 * runs under the admin (service-role) client. The CALLER is responsible for
 * authorising the payer against the contract first (the tenant pay action does
 * this under the tenant's own session); this orchestrator only turns an
 * already-authorised intent into a provider redirect.
 */

/** Thrown when an org has no usable enabled gateway. The absence of a fallback
 *  is the point: this is the only outcome when credentials are missing. */
export class NoEnabledGatewayError extends Error {
  constructor(orgId: string) {
    super(`organisation ${orgId} has no enabled payment gateway`)
    this.name = "NoEnabledGatewayError"
  }
}

/** Thrown when a connection's stored currency does not equal the org's own
 *  currency. save_gateway_credentials refuses to create such a row (§8.5.1), so
 *  this is the belt-and-suspenders that stops a pre-existing mismatched row from
 *  ever driving a checkout — an amount in the org's minor units must never be
 *  charged in a different currency at the provider. */
export class GatewayCurrencyMismatchError extends Error {
  constructor(orgId: string, connectionCurrency: string, orgCurrency: string) {
    super(
      `gateway connection currency ${connectionCurrency} does not match organisation ${orgId} currency ${orgCurrency}`
    )
    this.name = "GatewayCurrencyMismatchError"
  }
}

type ConnectionRow = {
  id: string
  provider: string
  currency: Currency
  is_enabled: boolean
  credentials_encrypted: string | null
}

/**
 * OUR payment reference: `${orgId}:${contractId}:${token}` where token is two
 * concatenated uuids (the share_links unguessable-token recipe, ~244 bits). The
 * token is what makes the reference unguessable, so the tenant redirect can
 * carry it without exposing any enumerable id; the org and contract ride along
 * so the signature-verified webhook can resolve them without a lookup table.
 */
export const buildPaymentReference = (
  orgId: string,
  contractId: string
): { reference: string; token: string } => {
  const token =
    randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "")
  return { reference: `${orgId}:${contractId}:${token}`, token }
}

/** Parse a reference produced by buildPaymentReference. Null on any malformed
 *  input, so a forged reference resolves to nothing rather than a wrong scope. */
export const parsePaymentReference = (
  reference: string | null | undefined
): { orgId: string; contractId: string; token: string } | null => {
  if (!reference) return null
  const parts = reference.split(":")
  if (parts.length !== 3) return null
  const [orgId, contractId, token] = parts
  if (!orgId || !contractId || !token) return null
  return { orgId, contractId, token }
}

/**
 * The org's enabled connection to use, preferring the default. Returns null when
 * there is none enabled with credentials present — the caller turns that into a
 * NoEnabledGatewayError (or hides the pay-online surface).
 */
export const loadEnabledConnection = async (
  admin: SupabaseClient,
  orgId: string,
  provider?: string
): Promise<ConnectionRow | null> => {
  let q = admin
    .from("payment_gateway_connections")
    .select("id, provider, currency, is_enabled, credentials_encrypted")
    .eq("org_id", orgId)
    .eq("is_enabled", true)
    .not("credentials_encrypted", "is", null)
  if (provider) q = q.eq("provider", provider)

  const { data, error } = await q
    .order("is_default", { ascending: false })
    .limit(1)
  if (error) {
    console.error("[gateway:checkout:connection]", error.message)
    return null
  }
  const rows = (data as ConnectionRow[] | null) ?? []
  return rows[0] ?? null
}

export type CreateCheckoutParams = {
  orgId: string
  contractId: string
  amountMinorUnits: number
  currency: Currency
  successUrl: string
  cancelUrl: string
  customer?: { name?: string; email?: string; phone?: string }
  /** Pin a specific provider; otherwise the org's default enabled one is used. */
  provider?: string
}

export type CreateCheckoutResult = CheckoutSession & { reference: string; token: string }

/**
 * Turn an authorised payment intent into a hosted-checkout redirect, against the
 * ORG'S OWN credentials. Throws NoEnabledGatewayError if none is enabled (the
 * no-fallback guarantee), and throws if the decrypt fails (fail-closed crypto)
 * or the provider does not support the currency.
 */
export const createOnlineCheckout = async (
  admin: SupabaseClient,
  params: CreateCheckoutParams
): Promise<CreateCheckoutResult> => {
  const connection = await loadEnabledConnection(admin, params.orgId, params.provider)
  if (!connection || !connection.credentials_encrypted) {
    // No enabled connection → no session. This is the whole invariant: without an
    // org's own decrypted credentials there is nowhere for the money to go, and
    // there is deliberately no platform account to borrow.
    throw new NoEnabledGatewayError(params.orgId)
  }

  // Belt-and-suspenders on the currency invariant (save_gateway_credentials
  // enforces it at write time): the connection must collect in the org's own
  // currency, or a mismatched row could charge the org's minor-unit amount in the
  // wrong currency at the provider. Read the org's currency and refuse otherwise.
  const { data: orgRow, error: orgErr } = await admin
    .from("organizations")
    .select("currency")
    .eq("id", params.orgId)
    .maybeSingle()
  if (orgErr || !orgRow) {
    throw new Error(`organisation ${params.orgId} is not available for checkout`)
  }
  const orgCurrency = String((orgRow as { currency: string }).currency)
  if (String(connection.currency) !== orgCurrency) {
    throw new GatewayCurrencyMismatchError(
      params.orgId,
      String(connection.currency),
      orgCurrency
    )
  }

  const factory = getProvider(connection.provider)
  if (!factory) {
    throw new Error(`no adapter registered for provider ${connection.provider}`)
  }
  if (!factory.supportedCurrencies.includes(params.currency)) {
    throw new Error(
      `provider ${connection.provider} does not support ${params.currency}`
    )
  }

  // bytea comes back from PostgREST as a hex string `\x...`; decode to a Buffer
  // before decrypting. The decrypt throws (fail-closed) if the master key is
  // absent, so a session cannot be created against unreadable credentials.
  const blob = byteaToBuffer(connection.credentials_encrypted)
  const credentials = decryptCredentials(blob)

  const provider = factory.create(credentials)
  const { reference, token } = buildPaymentReference(params.orgId, params.contractId)

  const session = await provider.createCheckoutSession({
    amountMinorUnits: params.amountMinorUnits,
    currency: params.currency,
    reference,
    idempotencyKey: reference,
    successUrl: params.successUrl,
    cancelUrl: params.cancelUrl,
    customer: params.customer,
  })

  return { ...session, reference, token }
}

/** Decode PostgREST's `\x…` bytea hex representation (or a base64 fallback) to a
 *  Buffer. */
export const byteaToBuffer = (value: string): Buffer => {
  if (value.startsWith("\\x")) return Buffer.from(value.slice(2), "hex")
  return Buffer.from(value, "base64")
}
