import { NextResponse, type NextRequest } from "next/server"

import { getPathname } from "@/i18n/navigation"
import type { Locale } from "@/i18n/routing"
import { capturePayPalOrder, paypalConfigured } from "@/lib/checkout/paypal"
import { nudgeProvision } from "@/lib/checkout/provision"
import { SITE_URL } from "@/lib/metadata"

/**
 * Where PayPal sends the payer after they approve (0047). PayPal appends
 * ?token=<order id>&PayerID=…; the checkout's own fields ride the same URL so
 * a failure lands back on the payment step exactly as it was.
 *
 * THIS is the moment the money moves: the order is CAPTURED here, server to
 * server, and only a completed capture goes on — to the platform's
 * provisioning nudge and the welcome page. A declined, cancelled or
 * unreachable capture goes back to the payment step with the calm note; the
 * hourly sweep on the platform finishes any capture whose nudge was lost.
 */
export const dynamic = "force-dynamic"

const FIELDS = ["plan", "cycle", "officeName", "subdomain", "contactName", "email", "phone", "ref"] as const

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ locale: string }> }
) {
  const { locale: raw } = await params
  const locale = (raw === "ar" ? "ar" : "en") as Locale
  const search = request.nextUrl.searchParams

  const fields = new URLSearchParams()
  for (const key of FIELDS) {
    const value = search.get(key)
    if (value) fields.set(key, value)
  }
  const back = () => {
    fields.set("error", "payment")
    return NextResponse.redirect(
      `${SITE_URL}${getPathname({ locale, href: "/subscribe/checkout" })}?${fields.toString()}`,
      303
    )
  }

  const orderId = search.get("token")
  if (!paypalConfigured() || !orderId) return back()

  let completed = false
  try {
    const order = await capturePayPalOrder(orderId)
    completed = order.completed
    if (!completed) console.warn("[checkout] PayPal order not completed after capture:", orderId, order.status)
  } catch (caught) {
    console.error("[checkout] PayPal capture failed:", orderId, caught)
  }
  if (!completed) return back()

  await nudgeProvision({ paypal_order_id: orderId })

  return NextResponse.redirect(
    `${SITE_URL}${getPathname({ locale, href: "/subscribe/success" })}?paypal_order=${encodeURIComponent(orderId)}`,
    303
  )
}
