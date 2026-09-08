"use server"

import { headers } from "next/headers"
import { redirect as externalRedirect } from "next/navigation"

import { getLocale } from "next-intl/server"

import { getPathname, redirect } from "@/i18n/navigation"
import { createCharge, gatewayMode } from "@/lib/checkout/gateway"
import { baisaToOmr, totalBaisa } from "@/lib/checkout/plan"
import { recordCheckoutRequest } from "@/lib/checkout/record-request"
import { checkoutRequestSchema } from "@/lib/checkout/schema"
import { SITE_URL } from "@/lib/metadata"
import { isRateLimited } from "@/lib/rate-limit"

export type DetailsActionState =
  | { status: "idle" }
  | { status: "error"; error: "validation"; fields: Record<string, string> }

/**
 * Server half of the details step's validation (the client mirrors the same
 * zod schema on blur). On success the visitor is redirected onward to the
 * checkout step with the whole request carried in the URL — the flow keeps
 * no server session, so a refresh or a shared link lands on the same state.
 */
export async function submitDetails(
  _prev: DetailsActionState,
  formData: FormData
): Promise<DetailsActionState> {
  const locale = await getLocale()

  // Honeypot: bots fill the hidden "website" field. Accept silently, discard.
  if (formData.get("website")) {
    redirect({ href: "/subscribe/success", locale })
  }

  const parsed = checkoutRequestSchema.safeParse({
    plan: formData.get("plan"),
    units: formData.get("units"),
    officeName: formData.get("officeName"),
    contactName: formData.get("contactName"),
    email: formData.get("email"),
    phone: formData.get("phone"),
  })

  if (!parsed.success) {
    const fields: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "")
      if (field && !(field in fields)) fields[field] = issue.message
    }
    return { status: "error", error: "validation", fields }
  }

  redirect({
    href: {
      pathname: "/subscribe/checkout",
      query: {
        plan: parsed.data.plan,
        units: String(parsed.data.units),
        officeName: parsed.data.officeName,
        contactName: parsed.data.contactName,
        email: parsed.data.email,
        phone: parsed.data.phone,
      },
    },
    locale,
  })
  return { status: "idle" } // unreachable — redirect() throws
}

/**
 * The LIVE-gateway payment action: re-validates the request from the form's
 * hidden fields, opens a Tap charge, and hands the visitor to Tap's hosted
 * page. Only reachable when TAP_SECRET_KEY exists — the checkout page renders
 * the stub card instead of this form while the gateway is stubbed.
 */
export async function beginCharge(formData: FormData): Promise<void> {
  const locale = await getLocale()

  const parsed = checkoutRequestSchema.safeParse({
    plan: formData.get("plan"),
    units: formData.get("units"),
    officeName: formData.get("officeName"),
    contactName: formData.get("contactName"),
    email: formData.get("email"),
    phone: formData.get("phone"),
  })

  // Hidden fields only fail if the form was tampered with — start over.
  if (!parsed.success || gatewayMode() !== "live") {
    redirect({ href: "/subscribe", locale })
    return
  }

  /* The one public action that creates real gateway objects gets the same
     brake as the contact form (a replay loop would otherwise mint unbounded
     Tap charges): 10 attempts an hour covers every honest retry. */
  const headerList = await headers()
  const ip = (headerList.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()
  if (isRateLimited(`charge:${ip}`, { limit: 10, windowMs: 60 * 60 * 1000 })) {
    redirect({ href: "/subscribe", locale })
    return
  }

  const { plan, units, officeName, contactName, email, phone } = parsed.data

  /* Live mode must not be invisible to the founder's own data: without this
     row, the only record of a paying customer is Tap's dashboard. Same shape
     as the stub path — the RLS insert policy admits only status='requested',
     which is fine: the row means "reached payment with these details", and
     whether it settled is Tap's ledger to answer. Never throws. */
  await recordCheckoutRequest(parsed.data, locale)

  let payUrl: string | null = null
  try {
    const charge = await createCharge({
      amountBaisa: totalBaisa(plan, units),
      description: `Lucent Property & Rentals — ${units} units, ${plan} plan`,
      customer: { name: contactName, email, phone },
      redirectUrl: SITE_URL + getPathname({ locale, href: "/subscribe/success" }),
      metadata: {
        office_name: officeName,
        plan_cycle: plan,
        units: String(units),
        locale,
        // For the record: monthly = units x 0.650 OMR; annual = units x
        // 6.500 OMR for the year (10 months paid, 12 served).
        amount_omr: baisaToOmr(totalBaisa(plan, units)),
      },
    })
    payUrl = charge.url
  } catch (caught) {
    // Gateway declined or unreachable — nothing was charged. Fall through
    // to the calm retry note on the checkout page.
    console.error("[checkout] createCharge failed:", caught)
  }

  if (payUrl) {
    externalRedirect(payUrl)
  }

  redirect({
    href: {
      pathname: "/subscribe/checkout",
      query: {
        plan,
        units: String(units),
        officeName,
        contactName,
        email,
        phone,
        error: "payment",
      },
    },
    locale,
  })
}
