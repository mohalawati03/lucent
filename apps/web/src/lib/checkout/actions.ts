"use server"

import { headers } from "next/headers"
import { redirect as externalRedirect } from "next/navigation"

import { getLocale } from "next-intl/server"

import { createClient } from "@supabase/supabase-js"

import { getPathname, redirect } from "@/i18n/navigation"
import { createCharge, gatewayMode } from "@/lib/checkout/gateway"
import { baisaToOmr, totalBaisa } from "@/lib/checkout/plan"
import { recordCheckoutRequest } from "@/lib/checkout/record-request"
import { checkoutRequestSchema, detailsSchema } from "@/lib/checkout/schema"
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
    subdomain: formData.get("subdomain"),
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
        subdomain: parsed.data.subdomain,
        contactName: parsed.data.contactName,
        email: parsed.data.email,
        phone: parsed.data.phone,
      },
    },
    locale,
  })
  return { status: "idle" } // unreachable — redirect() throws
}

export type SubdomainCheckResult = {
  state: "available" | "taken" | "reserved" | "format" | "unknown"
}

/**
 * The details form's live availability check. Format and reserved names are
 * answered locally from the shared schema; only a well-formed candidate
 * reaches the platform's read-only subdomain_is_available RPC. Every
 * failure past validation — missing env, the RPC not migrated yet (42883 /
 * PGRST202), an outage — collapses to "unknown", which the form treats as
 * NEUTRAL: the visitor is told availability will be confirmed with them,
 * and nothing blocks the submit (provisioning re-checks server-side
 * anyway). Only ever an advisory, never a gate.
 */
export async function checkSubdomain(slug: string): Promise<SubdomainCheckResult> {
  // Same brake pattern as the charge action — this is a public action that
  // reaches into the platform's database, so the casual replay loop meets
  // a ceiling long before the RPC does.
  const headerList = await headers()
  const ip = (headerList.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()
  if (isRateLimited(`slugcheck:${ip}`, { limit: 60, windowMs: 60 * 60 * 1000 })) {
    return { state: "unknown" }
  }

  const parsed = detailsSchema.shape.subdomain.safeParse(slug)
  if (!parsed.success) {
    const key = parsed.error.issues[0]?.message
    return { state: key === "subdomainReserved" ? "reserved" : "format" }
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) {
    return { state: "unknown" }
  }

  try {
    const supabase = createClient(url, key, { auth: { persistSession: false } })
    const { data, error } = await supabase.rpc("subdomain_is_available", {
      p_slug: parsed.data,
    })
    if (error) {
      // 42883 / PGRST202 while 0041 hasn't landed, or anything else — the
      // check simply isn't available yet.
      console.warn("[checkout] subdomain check failed:", error.code, error.message)
      return { state: "unknown" }
    }
    const result = data as { available?: boolean; reason?: string | null } | null
    if (result?.available) return { state: "available" }
    if (result?.reason === "taken") return { state: "taken" }
    if (result?.reason === "reserved") return { state: "reserved" }
    if (result?.reason === "format") return { state: "format" }
    return { state: "unknown" }
  } catch (caught) {
    console.warn("[checkout] subdomain check threw:", caught)
    return { state: "unknown" }
  }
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
    subdomain: formData.get("subdomain"),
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

  const { plan, units, officeName, subdomain, contactName, email, phone } =
    parsed.data

  /* Live mode must not be invisible to the founder's own data: without this
     row, the only record of a paying customer is Tap's dashboard. Same shape
     as the stub path — status is never sent (anon's column grant excludes
     it; the default fills 'requested' and the RLS check passes on that),
     and the row means "reached payment with these details": whether it
     settled is Tap's ledger to answer. Never throws; the id it returns
     (when the shaped insert landed) rides the charge metadata so the
     provisioner can mark this exact row processed. */
  const requestId = await recordCheckoutRequest(parsed.data, locale)

  let payUrl: string | null = null
  try {
    const charge = await createCharge({
      amountBaisa: totalBaisa(plan, units),
      description: `Lucent Property & Rentals — ${units} units, ${plan} plan`,
      customer: { name: contactName, email, phone },
      redirectUrl: SITE_URL + getPathname({ locale, href: "/subscribe/success" }),
      metadata: {
        office_name: officeName,
        subdomain,
        plan_cycle: plan,
        units: String(units),
        locale,
        // For the record: monthly = units x 0.650 OMR; annual = units x
        // 6.500 OMR for the year (10 months paid, 12 served).
        amount_omr: baisaToOmr(totalBaisa(plan, units)),
        ...(requestId ? { request_id: requestId } : {}),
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
        subdomain,
        contactName,
        email,
        phone,
        error: "payment",
      },
    },
    locale,
  })
}
