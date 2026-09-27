import { headers } from "next/headers"
import { NextResponse } from "next/server"
import { getTranslations } from "next-intl/server"

import { getSessionUser, hasProductRole } from "@/lib/auth"
import {
  createSubscriptionCharge,
  tapConfigured,
} from "@/lib/billing/subscription-tap"
import { requestOrigin } from "@/lib/env"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * "Pay online" for one subscription invoice (§11): the owner clicks the row's
 * button, this route creates a Tap charge on LUCENT's own account and sends
 * them to Tap's hosted page; Tap sends them back to ../../pay/return, which is
 * where the invoice actually gets marked paid. Card data never touches this
 * server — the redirect is the whole of it.
 *
 * A route handler is not wrapped by the (staff) layout's gate, so it re-checks
 * authority itself (§15): owner or a plain 404 that never confirms the URL.
 * The invoice loads under the SESSION client, so RLS (the owner-select policy
 * on subscription_invoices) means an id from another org resolves to no row.
 * Only a sent or overdue invoice is chargeable; anything else walks back to
 * the Subscription tab with a quiet notice, as does stub mode (TAP_SECRET_KEY
 * absent) and a gateway failure — the owner is never dropped on an error page
 * over a payment button.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ id: string }> }

type InvoiceRow = {
  id: string
  org_id: string
  invoice_number: string | null
  status: string
  total_baisa: number | string | null
}

export const GET = async (_request: Request, { params }: Params) => {
  const user = await getSessionUser()
  if (!user || !hasProductRole(user, "property", "owner")) {
    return new NextResponse(null, { status: 404 })
  }

  const origin = requestOrigin(await headers())
  const back = (notice: string) =>
    NextResponse.redirect(`${origin}/settings/subscription?notice=${notice}`, 303)

  const { id } = await params
  const supabase = await createServerSupabase()

  // .eq("org_id") on top of RLS: the platform-admin SELECT policy would let an
  // admin session resolve another org's invoice here, and this route must only
  // ever charge the session's own org.
  const { data } = await supabase
    .from("subscription_invoices")
    .select("id, org_id, invoice_number, status, total_baisa")
    .eq("id", id)
    .eq("org_id", user.orgId)
    .maybeSingle()
  const invoice = data as InvoiceRow | null
  if (!invoice) return new NextResponse(null, { status: 404 })

  if (invoice.status !== "sent" && invoice.status !== "overdue") {
    return back("notPayable")
  }

  const amountBaisa = Math.trunc(Number(invoice.total_baisa ?? 0))
  if (!Number.isFinite(amountBaisa) || amountBaisa <= 0) return back("notPayable")

  // A demo office never reaches a real payment page (0046): everything else in
  // the visitor's copy is theirs to try, but money is not pretend.
  if ((await getOrgContext())?.isDemo) return back("demoPay")

  if (!tapConfigured()) return back("payUnavailable")

  const t = await getTranslations("property.settings.subscription")

  try {
    const { url } = await createSubscriptionCharge({
      amountBaisa,
      description: t("chargeDescription", {
        number: invoice.invoice_number ?? invoice.id,
      }),
      customer: { name: user.name || user.email, email: user.email },
      redirectUrl: `${origin}/settings/subscription/pay/return`,
      // Carried through to the return route and reconciliation. kind is what
      // lets a mixed Tap account tell a subscription payment from anything else.
      metadata: {
        kind: "subscription_invoice",
        invoice_id: invoice.id,
        org_id: invoice.org_id,
      },
    })
    return NextResponse.redirect(url, 303)
  } catch (caught) {
    console.error("[subscription:pay]", caught)
    return back("payFailed")
  }
}
