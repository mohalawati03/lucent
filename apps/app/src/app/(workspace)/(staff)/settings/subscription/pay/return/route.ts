import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import { NextResponse } from "next/server"

import { getSessionUser, hasProductRole } from "@/lib/auth"
import { sendAdminNotification } from "@/lib/billing/dispatch"
import { adminPaymentEvent } from "@/lib/billing/emails"
import { capturePayPalOrder, paypalConfigured } from "@/lib/billing/paypal"
import { paypalSettlement, recordSettlement, tapSettlement } from "@/lib/billing/settlement"
import {
  retrieveSubscriptionCharge,
  tapConfigured,
} from "@/lib/billing/subscription-tap"
import { requestOrigin } from "@/lib/env"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Where Tap sends the owner back after the hosted payment page (§11). Tap
 * sends DECLINED and CANCELLED customers to the SAME redirect as paid ones, so
 * the first act is to retrieve the charge and ask which story this is; only a
 * CAPTURED charge marks anything paid. The marking runs through
 * public.mark_subscription_invoice_paid under the SERVICE client — the
 * invoice ledger is on no client grant, and that RPC is also what rolls a
 * renewal period forward and re-activates a past_due org — with the tap_id as
 * the payment reference.
 *
 * The gates, in order: an owner session (a route handler re-checks, §15); the
 * charge really being ours (metadata kind + the org matching the session, so
 * a captured charge from some other context can never settle this org's
 * invoice). Every outcome lands back on the Subscription tab as a quiet
 * notice — including the one where money WAS captured but the marking RPC is
 * not deployed yet (pre-0041, Postgres 42883 / PostgREST PGRST202) or failed:
 * that says "payment received, being confirmed", never a false failure, and
 * the log line carries what reconciliation needs.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const rpcMissing = (error: { code?: string | null }): boolean =>
  error.code === "42883" || error.code === "PGRST202"

export const GET = async (request: Request) => {
  const user = await getSessionUser()
  if (!user || !hasProductRole(user, "property", "owner")) {
    return new NextResponse(null, { status: 404 })
  }

  const origin = requestOrigin(await headers())
  const back = (notice: string) =>
    NextResponse.redirect(`${origin}/settings/subscription?notice=${notice}`, 303)

  const search = new URL(request.url).searchParams
  if (search.get("provider") === "paypal") {
    return settlePayPal(search.get("token"), user.orgId, back)
  }

  if (!tapConfigured()) return back("payUnavailable")

  const tapId = new URL(request.url).searchParams.get("tap_id")
  if (!tapId) return back("payFailed")

  let charge
  try {
    charge = await retrieveSubscriptionCharge(tapId)
  } catch (caught) {
    console.error("[subscription:pay-return] retrieve failed", caught)
    return back("payFailed")
  }

  if (!charge.captured) return back("payFailed")

  const invoiceId = charge.metadata.invoice_id
  if (
    charge.metadata.kind !== "subscription_invoice" ||
    !invoiceId ||
    charge.metadata.org_id !== user.orgId
  ) {
    // A captured charge that is not this org's subscription invoice is not a
    // failure to invent a story for — log it whole and say nothing was marked.
    console.error(
      "[subscription:pay-return] captured charge with foreign metadata",
      tapId,
      charge.metadata
    )
    return back("payFailed")
  }

  const admin = createAdminClient()
  const { data, error } = await admin.rpc("mark_subscription_invoice_paid", {
    p_invoice_id: invoiceId,
    p_reference: tapId,
  })

  if (error) {
    // Money HAS been captured; whatever kept the marking from landing, the
    // honest answer is "received, being confirmed" plus a log line that names
    // the invoice and charge for hand reconciliation.
    const reason = rpcMissing(error) ? "rpc not deployed (pre-0041)" : error.message
    console.error(
      `[subscription:pay-return] captured but not marked: invoice ${invoiceId}, tap ${tapId} — ${reason}`
    )
    return back("paidPending")
  }

  if ((data as { already?: boolean } | null)?.already) {
    // The invoice was paid before this charge tried to settle it. Which story
    // is it? The stored reference says: the same tap_id is a benign replay of
    // the return URL (a refresh, a back button); a DIFFERENT one means the
    // owner was charged twice for one invoice and a refund is owed.
    const { data: paidRow } = await admin
      .from("subscription_invoices")
      .select("payment_reference, invoice_number, organizations(name_en)")
      .eq("id", invoiceId)
      .maybeSingle()
    const paid = paidRow as {
      payment_reference: string | null
      invoice_number: string | null
      organizations: { name_en: string } | null
    } | null
    const storedReference = paid?.payment_reference ?? null

    if (storedReference !== tapId) {
      console.error(
        `[subscription:pay-return] DOUBLE COLLECTION: invoice ${invoiceId} already paid with reference ${storedReference ?? "none"}, but charge ${tapId} also CAPTURED — refund owed`
      )
      try {
        await sendAdminNotification(
          adminPaymentEvent({
            orgName: paid?.organizations?.name_en ?? user.orgId,
            event: "DOUBLE COLLECTION — refund owed",
            amountBaisa: null,
            invoiceNumber: paid?.invoice_number ?? null,
            occurredAt: new Date().toISOString(),
            detail: `Invoice ${invoiceId} was already paid (reference ${storedReference ?? "none"}); a second Tap charge ${tapId} also captured. Refund the second charge from the Tap dashboard.`,
          })
        )
      } catch (caught) {
        console.error("[subscription:pay-return] double-collection notification threw", caught)
      }
      return back("paidPending")
    }
  }

  // What the charge netted Lucent (0047): an estimate from the Tap pricing,
  // recorded against the charge id the invoice was just marked paid with.
  const { data: settled } = await admin
    .from("subscription_invoices")
    .select("total_baisa")
    .eq("id", invoiceId)
    .maybeSingle()
  const total = Number((settled as { total_baisa?: unknown } | null)?.total_baisa ?? 0)
  if (total > 0) await recordSettlement(tapId, tapSettlement(total))

  revalidatePath("/settings/subscription")
  return back("paid")
}

/**
 * PayPal's return trip (0047). PayPal appends ?token=<order id>. The order is
 * CAPTURED here — this is the moment the money moves — and only an order whose
 * custom_id names an invoice of the signed-in owner's own office settles
 * anything. Same honesty as the Tap path: money taken but not marked is
 * "received, being confirmed", never a false failure.
 */
const settlePayPal = async (
  orderId: string | null,
  orgId: string,
  back: (notice: string) => NextResponse
): Promise<NextResponse> => {
  if (!paypalConfigured()) return back("payUnavailable")
  if (!orderId) return back("payFailed")

  let order
  try {
    order = await capturePayPalOrder(orderId)
  } catch (caught) {
    console.error("[subscription:pay-return:paypal] capture failed", orderId, caught)
    return back("payFailed")
  }
  if (!order.completed) return back("payFailed")

  const invoiceId = order.customId?.startsWith("inv:") ? order.customId.slice(4) : null
  const admin = createAdminClient()
  const { data: invoiceRow } = invoiceId
    ? await admin.from("subscription_invoices").select("id, org_id").eq("id", invoiceId).maybeSingle()
    : { data: null }
  if (!invoiceRow || (invoiceRow as { org_id: string }).org_id !== orgId) {
    console.error("[subscription:pay-return:paypal] captured order names no invoice of this office", orderId, order.customId)
    return back("paidPending")
  }

  const reference = order.captureId ?? order.orderId
  const { error } = await admin.rpc("mark_subscription_invoice_paid", {
    p_invoice_id: invoiceId,
    p_reference: reference,
  })
  if (error) {
    console.error(`[subscription:pay-return:paypal] captured but not marked: invoice ${invoiceId}, capture ${reference} — ${error.message}`)
    return back("paidPending")
  }

  await recordSettlement(reference, paypalSettlement(order))
  revalidatePath("/settings/subscription")
  return back("paid")
}
