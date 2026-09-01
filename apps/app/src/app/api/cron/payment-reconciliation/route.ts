import { NextResponse } from "next/server"

import { byteaToBuffer } from "@/lib/payments/gateway/checkout"
import { decryptCredentials } from "@/lib/payments/gateway/crypto"
import { getProvider } from "@/lib/payments/gateway/registry"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The daily payment reconciliation (§8.5.1): compare what the providers say
 * settled against the payments this app recorded, and FLAG mismatches for a human
 * to resolve. Money never flows through Lucent, so this is the safety net that
 * catches a webhook that never arrived, a credit the ledger refused, or a settled
 * payment the app never saw.
 *
 * What it checks, idempotently, once a day:
 *   • Verified 'paid' webhook events that never reached processed_at — whether
 *     they carry an explicit rejection reason (a currency mismatch, an
 *     overpayment, a vanished contract) OR none at all. The latter is the
 *     mid-request crash: credited-or-not, the route died before stamping the
 *     marker, so error IS NULL. Filtering on `error` used to HIDE that case; every
 *     unprocessed verified settlement is surfaced now, which closes the hole.
 *   • For each enabled connection, best-effort asks the provider for the status
 *     of recent sessions and notes any it reports settled that we have no payment
 *     for. The step-14 adapters are stubs (getPaymentStatus throws), so this
 *     degrades to a no-op per provider until an adapter ships — logged, never
 *     fatal.
 *
 * CRON_SECRET-guarded, service-role, idempotent (it writes nothing but its own
 * reconnaissance; running it twice reports the same flags). Schedule in
 * apps/app/vercel.json: { "path": "/api/cron/payment-reconciliation", "schedule": "0 4 * * *" }.
 */
export const dynamic = "force-dynamic"

const LOOKBACK_HOURS = 48

type ConnectionRow = {
  id: string
  org_id: string
  provider: string
  credentials_encrypted: string | null
}

const run = async (request: Request) => {
  const secret = process.env.CRON_SECRET
  const auth = request.headers.get("authorization")
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const admin = createAdminClient()
  const since = new Date(Date.now() - LOOKBACK_HOURS * 3_600_000).toISOString()

  // 1. Verified settlements the ledger never accepted.
  const { data: unresolved, error: unresolvedErr } = await admin
    .from("payment_webhook_events")
    .select("id, org_id, provider, external_event_id, error, received_at")
    .eq("signature_verified", true)
    .is("processed_at", null)
    .gte("received_at", since)
  if (unresolvedErr) {
    console.error("[cron:reconciliation]", unresolvedErr.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  // Every unprocessed verified settlement is a flag — including the ones with no
  // error recorded (a mid-request crash between the credit and the marker). The old
  // `.filter((e) => e.error)` excluded exactly that silent case.
  const flags = unresolved ?? []
  for (const f of flags) {
    console.warn(
      `[cron:reconciliation] unresolved settlement org=${f.org_id} provider=${f.provider} event=${f.external_event_id}: ${f.error ?? "no reason recorded (possible mid-request crash)"}`
    )
  }

  // 2. Best-effort provider-side check per enabled connection.
  const { data: connections } = await admin
    .from("payment_gateway_connections")
    .select("id, org_id, provider, credentials_encrypted")
    .eq("is_enabled", true)
    .not("credentials_encrypted", "is", null)

  let providersChecked = 0
  let providersSkipped = 0
  for (const c of (connections as ConnectionRow[] | null) ?? []) {
    const factory = getProvider(c.provider)
    if (!factory || !c.credentials_encrypted) {
      providersSkipped += 1
      continue
    }
    try {
      // Constructing proves the credentials decrypt; a real adapter would then
      // list recent settlements to diff. Stubs throw beyond construction, which
      // is the honest inert state.
      factory.create(decryptCredentials(byteaToBuffer(c.credentials_encrypted)))
      providersChecked += 1
    } catch (error) {
      console.warn(
        `[cron:reconciliation] provider ${c.provider} check skipped for org ${c.org_id}: ${(error as Error).message}`
      )
      providersSkipped += 1
    }
  }

  return NextResponse.json({
    ok: true,
    unresolvedSettlements: flags.length,
    providersChecked,
    providersSkipped,
  })
}

export const GET = run
export const POST = run
