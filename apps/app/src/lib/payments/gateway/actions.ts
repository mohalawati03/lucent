"use server"

import { revalidatePath } from "next/cache"

import { requireProductRole } from "@/lib/auth"
import { isStepUpSatisfied } from "@/lib/auth/step-up"
import { getOrgContext } from "@/lib/org"
import { orgOwnerRecipients } from "@/lib/billing/dispatch"
import { resolveEmailChannel } from "@/lib/notifications/channel"
import { createAdminClient } from "@/lib/supabase/admin"
import { createServerSupabase } from "@/lib/supabase/server"

import { byteaToBuffer } from "./checkout"
import { decryptCredentials, encryptCredentials, encryptSecret, paymentsCryptoReady } from "./crypto"
import { getProvider } from "./registry"

/**
 * Owner-only server actions for gateway credentials (§8.5.1). Every write goes
 * through the definer RPCs in 0028 (save_gateway_credentials /
 * clear_gateway_credentials), which restate the owner-and-writable gate in the
 * database, so the app-layer requireProductRole('property','owner') here is
 * defence in depth, not the boundary. The plaintext secret is encrypted before
 * it leaves this module and is NEVER returned to the browser — the response
 * carries only the fingerprint and the verification stamps. Rotating and removing
 * are audited (by the RPC) and email the org owner (here).
 *
 * The secrets never touch a client grant: saving reads no ciphertext back, and
 * verifying reads the ciphertext under the admin client only to decrypt it in
 * memory for a provider ping.
 */

type SaveResult =
  | { ok: true; fingerprint: string }
  | {
      ok: false
      message: "readOnly" | "cryptoUnavailable" | "unknownProvider" | "server" | "twoFactor"
    }

/**
 * Save or rotate a gateway connection. `credentials` is the provider's secret
 * bundle (e.g. { secretKey, publishableKey }); `webhookSecret` is the signing
 * secret the provider will sign callbacks with. Both are encrypted here; the
 * fingerprint returned is all the UI ever shows. The connection is created
 * DISABLED (is_enabled defaults false in the RPC) — inert until the owner turns
 * it on.
 */
export async function saveGatewayConnection(input: {
  provider: string
  displayName?: string
  currency: string
  credentials: Record<string, string>
  webhookSecret: string
}): Promise<SaveResult> {
  await requireProductRole("property", "owner")
  // §16: writing a merchant credential is the owner surface the spec names —
  // require a stepped-up session (defence in depth over the owner-only RPC).
  if (!(await isStepUpSatisfied())) return { ok: false, message: "twoFactor" }
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  if (!getProvider(input.provider)) return { ok: false, message: "unknownProvider" }

  // Fail-closed: with no master key there is no safe way to store a secret, so
  // refuse rather than persist anything weak.
  if (!paymentsCryptoReady()) return { ok: false, message: "cryptoUnavailable" }

  let credsBlob: Buffer
  let fingerprint: string
  let webhookBlob: Buffer
  try {
    const enc = encryptCredentials(input.credentials)
    credsBlob = enc.blob
    fingerprint = enc.fingerprint
    webhookBlob = encryptSecret(input.webhookSecret)
  } catch (error) {
    console.error("[gateway:save:encrypt]", (error as Error).message)
    return { ok: false, message: "cryptoUnavailable" }
  }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("save_gateway_credentials", {
    p_provider: input.provider,
    p_display_name: input.displayName ?? null,
    p_currency: input.currency,
    // bytea over PostgREST accepts the `\x…` hex encoding.
    p_credentials_encrypted: `\\x${credsBlob.toString("hex")}`,
    p_credentials_fingerprint: fingerprint,
    p_webhook_secret_encrypted: `\\x${webhookBlob.toString("hex")}`,
  })
  if (error) {
    console.error("[gateway:save]", error.message)
    return { ok: false, message: "server" }
  }

  await notifyOwner(org?.id, "saved", input.provider)
  revalidatePath("/settings/gateways")
  return { ok: true, fingerprint }
}

/** Remove a gateway connection: nulls the secrets and disables it (audited by
 *  the RPC), then emails the owner. */
export async function removeGatewayConnection(
  provider: string
): Promise<{ ok: boolean }> {
  await requireProductRole("property", "owner")
  if (!(await isStepUpSatisfied())) return { ok: false }
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("clear_gateway_credentials", {
    p_provider: provider,
  })
  if (error) {
    console.error("[gateway:remove]", error.message)
    return { ok: false }
  }

  await notifyOwner(org?.id, "removed", provider)
  revalidatePath("/settings/gateways")
  return { ok: true }
}

type VerifyResult = { ok: boolean; message?: string }

/**
 * Ping the provider with the stored credentials and stamp last_verified_at /
 * last_error. Owner-gated: the connection is first read under the caller's own
 * session, which only the owner-select policy admits, so a non-owner sees no row
 * and is refused before the admin client ever touches the ciphertext.
 */
export async function verifyGatewayConnection(
  provider: string
): Promise<VerifyResult> {
  await requireProductRole("property", "owner")
  if (!(await isStepUpSatisfied())) return { ok: false, message: "twoFactor" }
  const org = await getOrgContext()
  if (!org) return { ok: false, message: "server" }

  // Owner visibility check under the session client (owner-only SELECT policy).
  const session = await createServerSupabase()
  const { data: visible } = await session
    .from("payment_gateway_connections")
    .select("id")
    .eq("provider", provider)
    .maybeSingle()
  if (!visible) return { ok: false, message: "notFound" }

  const admin = createAdminClient()
  const { data, error } = await admin
    .from("payment_gateway_connections")
    .select("id, provider, credentials_encrypted")
    .eq("org_id", org.id)
    .eq("provider", provider)
    .maybeSingle()
  if (error || !data?.credentials_encrypted) {
    return { ok: false, message: "notFound" }
  }

  let lastError: string | null = null
  try {
    const credentials = decryptCredentials(byteaToBuffer(data.credentials_encrypted as string))
    const factory = getProvider(provider)
    if (!factory) throw new Error("no adapter registered")
    // A light provider-side liveness call. The step-14 adapters are stubs, so
    // this records "not implemented" as last_error until an adapter ships — which
    // is the honest inert state, not a failure of this action.
    factory.create(credentials)
  } catch (e) {
    lastError = (e as Error).message.slice(0, 500)
  }

  await admin
    .from("payment_gateway_connections")
    .update({
      last_verified_at: lastError ? null : new Date().toISOString(),
      last_error: lastError,
    })
    .eq("org_id", org.id)
    .eq("provider", provider)

  return { ok: !lastError, message: lastError ?? undefined }
}

/**
 * Email every org owner that a gateway credential changed (§8.5.1: rotation and
 * removal are owner-notified). No-op without RESEND_API_KEY, like every other
 * notification in the app. Best-effort: a mail failure never fails the write.
 */
const notifyOwner = async (
  orgId: string | undefined,
  action: "saved" | "removed",
  provider: string
): Promise<void> => {
  if (!orgId) return
  try {
    const admin = createAdminClient()
    const recipients = await orgOwnerRecipients(admin, orgId, "en")
    if (recipients.length === 0) return
    const channel = resolveEmailChannel()
    for (const r of recipients) {
      const subject =
        r.locale === "ar"
          ? "تغيير في بوابة الدفع"
          : "Payment gateway change"
      const line =
        action === "saved"
          ? r.locale === "ar"
            ? `تم تحديث بيانات اعتماد بوابة الدفع (${provider}).`
            : `Your payment gateway credentials (${provider}) were updated.`
          : r.locale === "ar"
            ? `تمت إزالة بوابة الدفع (${provider}).`
            : `Your payment gateway (${provider}) was removed.`
      await channel.send({
        to: r.email,
        subject,
        html: `<p>${line}</p>`,
        text: line,
      })
    }
  } catch (error) {
    console.error("[gateway:notify]", (error as Error).message)
  }
}
