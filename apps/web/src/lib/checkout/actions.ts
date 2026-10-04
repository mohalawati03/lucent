"use server"

import { headers } from "next/headers"
import { redirect as externalRedirect } from "next/navigation"

import { getLocale } from "next-intl/server"

import { createClient } from "@supabase/supabase-js"

import { getPathname, redirect } from "@/i18n/navigation"
import {
  createCharge,
  createTokenCharge,
  gatewayMode,
  type ChargeInput,
} from "@/lib/checkout/gateway"
import { recordAndAttach } from "@/lib/checkout/attach"
import { createPayPalOrder, paypalConfigured } from "@/lib/checkout/paypal"
import { baisaToOmr, totalBaisa, type PlanCycle, type PlanKey } from "@/lib/checkout/plan"
import { provisionFreeWeek } from "@/lib/checkout/provision"
import {
  checkoutRequestSchema,
  detailsSchema,
  requestQuery,
  type CheckoutRequest,
} from "@/lib/checkout/schema"
import { SITE_URL } from "@/lib/metadata"
import { isRateLimited } from "@/lib/rate-limit"

export type DetailsActionState =
  | { status: "idle" }
  | { status: "error"; error: "validation"; fields: Record<string, string> }
  // 0071: the free week refused — this email has had one, or the brake held
  | { status: "error"; error: "trialUsed" | "busy" }

/** The form's fields, read the same way by every action that receives them. */
const requestFields = (formData: FormData) => ({
  plan: formData.get("plan"),
  cycle: formData.get("cycle"),
  trial: formData.get("trial"),
  officeName: formData.get("officeName"),
  subdomain: formData.get("subdomain"),
  contactName: formData.get("contactName"),
  email: formData.get("email"),
  phone: formData.get("phone"),
  ref: formData.get("ref") ?? undefined,
})

/** What a charge says it is for: "Lucent Property Management — monthly". */
const PLAN_NAMES = { sales: "Property Sales", rental: "Property Management" } as const
const chargeDescription = (plan: PlanKey, cycle: PlanCycle) =>
  `Lucent ${PLAN_NAMES[plan]} — ${cycle === "annual" ? "yearly (two months free)" : "monthly"}`

/**
 * Server half of the details step's validation (the client mirrors the same
 * zod schema on blur). On success the visitor is redirected onward to the
 * checkout step with the whole request carried in the URL — the flow keeps
 * no server session, so a refresh or a shared link lands on the same state.
 *
 * THE FREE WEEK (0071) ends here instead: the request is recorded and the
 * platform asked to open the office now — no card, no payment step. One
 * free week per email address (the platform's rule, said back here), and a
 * brake on how many one address can start in a day.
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

  const parsed = checkoutRequestSchema.safeParse(requestFields(formData))

  if (!parsed.success) {
    const fields: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "")
      if (field && !(field in fields)) fields[field] = issue.message
    }
    return { status: "error", error: "validation", fields }
  }

  if (parsed.data.trial) {
    const headerList = await headers()
    const ip = (headerList.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()
    if (isRateLimited(`trial:${ip}`, { limit: 5, windowMs: 24 * 60 * 60 * 1000 })) {
      return { status: "error", error: "busy" }
    }
    const requestId = await recordAndAttach(parsed.data, locale)
    const outcome = requestId ? await provisionFreeWeek(requestId) : "pending"
    if (outcome === "trialUsed") return { status: "error", error: "trialUsed" }
    // started, or recorded and on its way (the platform's hourly sweep):
    // either way the invitation is coming to the address they gave
    redirect({
      href: { pathname: "/subscribe/success", query: { trial: "1", subdomain: parsed.data.subdomain } },
      locale,
    })
  }

  redirect({
    href: { pathname: "/subscribe/checkout", query: requestQuery(parsed.data) },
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

/** Whatever getLocale() hands back is exactly what redirect() will take. */
type ActionLocale = Awaited<ReturnType<typeof getLocale>>

/**
 * Everything the two payment actions do IDENTICALLY before a charge exists:
 * re-validate the whole request from the form's hidden fields (the browser
 * is never trusted with the plan, the cycle or the price), take the
 * same brake, record the same row, and build the same charge body.
 *
 * Returns null when the attempt must start over — the CALLER redirects,
 * because redirect() works by throwing and may never sit inside a try.
 */
/**
 * Re-validate the whole request from a payment form's hidden fields and take
 * the one shared brake. Null when the attempt must start over.
 */
async function validatePayment(formData: FormData): Promise<CheckoutRequest | null> {
  const parsed = checkoutRequestSchema.safeParse(requestFields(formData))

  // Hidden fields only fail if the form was tampered with — start over.
  if (!parsed.success) return null
  // Paying is never a free week, whatever a field says.
  parsed.data.trial = false

  /* The public actions that create real gateway objects get the same brake
     as the contact form (a replay loop would otherwise mint unbounded
     charges and orders): 10 attempts an hour covers every honest retry. All
     three doors — hosted page, embedded card and PayPal — share the one
     counter, so moving between them cannot buy a fresh allowance. */
  const headerList = await headers()
  const ip = (headerList.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()
  if (isRateLimited(`charge:${ip}`, { limit: 10, windowMs: 60 * 60 * 1000 })) {
    return null
  }
  return parsed.data
}

async function prepareCharge(
  formData: FormData,
  locale: ActionLocale
): Promise<{ request: CheckoutRequest; charge: ChargeInput } | null> {
  if (gatewayMode() !== "live") return null
  const request = await validatePayment(formData)
  if (!request) return null
  const parsed = { data: request }

  const { plan, cycle, officeName, subdomain, contactName, email, phone } =
    parsed.data

  /* Live mode must not be invisible to the founder's own data: without this
     row, the only record of a paying customer is Tap's dashboard. Same shape
     as the stub path — status is never sent (anon's column grant excludes
     it; the default fills 'requested' and the RLS check passes on that),
     and the row means "reached payment with these details": whether it
     settled is Tap's ledger to answer. Never throws; the id it returns
     (when the shaped insert landed) rides the charge metadata so the
     provisioner can mark this exact row processed. */
  const requestId = await recordAndAttach(parsed.data, locale, { paymentProvider: "tap" })

  return {
    request: parsed.data,
    charge: {
      amountBaisa: totalBaisa(plan, cycle),
      description: chargeDescription(plan, cycle),
      customer: { name: contactName, email, phone },
      redirectUrl: SITE_URL + getPathname({ locale, href: "/subscribe/success" }),
      metadata: {
        office_name: officeName,
        subdomain,
        plan,
        plan_cycle: cycle,
        locale,
        // For the record (0071): the plan's flat price for one period — a
        // year is ten months' price for twelve.
        amount_omr: baisaToOmr(totalBaisa(plan, cycle)),
        ...(requestId ? { request_id: requestId } : {}),
        ...(parsed.data.ref ? { referral_code: parsed.data.ref } : {}),
      },
    },
  }
}


/** Back to the payment step with every field intact and the calm note up. */
function retryHref(request: CheckoutRequest, error = "payment") {
  return {
    pathname: "/subscribe/checkout",
    query: { ...requestQuery(request), error },
  }
}

/**
 * The PAYPAL door (0047). PayPal does not settle in Omani rial, so the order
 * is in US dollars at the fixed peg (1 OMR = 2.6008 USD) — the checkout says
 * the dollar figure out loud before the visitor clicks. The request id is
 * minted FIRST, because the order must name it (custom_id) and the request
 * row must name the order (payment_order_id): the return route captures and
 * provisions, and the hourly sweep finishes any payment whose return trip
 * was lost — trusting only what PayPal itself reports about the order.
 */
export async function beginPayPal(formData: FormData): Promise<void> {
  const locale = await getLocale()

  const request = paypalConfigured() ? await validatePayment(formData) : null
  if (!request) {
    redirect({ href: "/subscribe", locale })
    return
  }

  const requestId = crypto.randomUUID()
  const query = new URLSearchParams(requestQuery(request)).toString()
  const localized = (path: string) => SITE_URL + getPathname({ locale, href: path })

  let approveUrl: string | null = null
  try {
    const order = await createPayPalOrder({
      amountBaisa: totalBaisa(request.plan, request.cycle),
      description: chargeDescription(request.plan, request.cycle),
      customId: requestId,
      referenceId: request.subdomain,
      returnUrl: `${localized("/subscribe/paypal")}?${query}`,
      cancelUrl: `${localized("/subscribe/checkout")}?${query}&error=paypal`,
      requestId: `order-${requestId}`,
    })
    await recordAndAttach(request, locale, {
      id: requestId,
      paymentProvider: "paypal",
      paymentOrderId: order.id,
    })
    approveUrl = order.approveUrl
  } catch (caught) {
    console.error("[checkout] PayPal order failed:", caught)
  }

  if (approveUrl) {
    externalRedirect(approveUrl)
  }
  redirect({ href: retryHref(request), locale })
}

/**
 * The HOSTED-page payment action: opens a Tap charge against src_all and
 * hands the visitor to Tap's own page. Since the card SDK landed this is
 * the FALLBACK door — the checkout renders it when the SDK cannot load, or
 * when a visitor asks for it by name — and it stays deliberately intact.
 * Only reachable when TAP_SECRET_KEY exists.
 */
export async function beginCharge(formData: FormData): Promise<void> {
  const locale = await getLocale()

  const prepared = await prepareCharge(formData, locale)
  if (!prepared) {
    redirect({ href: "/subscribe", locale })
    return
  }

  let payUrl: string | null = null
  try {
    const charge = await createCharge(prepared.charge)
    payUrl = charge.url
  } catch (caught) {
    // Gateway declined or unreachable — nothing was charged. Fall through
    // to the calm retry note on the checkout page.
    console.error("[checkout] createCharge failed:", caught)
  }

  if (payUrl) {
    externalRedirect(payUrl)
  }

  redirect({ href: retryHref(prepared.request), locale })
}

/**
 * Tap's token ids read "tok_xxx". The shape check is a guard, not a
 * parser: the value is about to be interpolated into a charge body, and
 * only Tap's own id alphabet may travel.
 */
const TOKEN_PATTERN = /^[a-zA-Z0-9_]{1,64}$/

/**
 * The EMBEDDED-card payment action: the card never touched this process —
 * Tap's Card SDK tokenised it in the browser — so all that arrives is a
 * tok_xxx beside the same hidden fields the hosted form carries. The
 * request is re-validated and re-priced here exactly as before; the token
 * is only ever a source id.
 *
 * Three ways out, and redirect() throws, so all three stand OUTSIDE the try:
 *   settled  -> the success page, which re-verifies the charge with Tap
 *               and fires the provisioning handoff (no special case: a
 *               token charge's id is an ordinary chg_xxx)
 *   3-D Secure -> Tap's challenge page, which returns the customer to this
 *               charge's own redirect url — the same success page
 *   declined / unreachable -> back to the payment step with the calm note
 */
export async function chargeWithToken(formData: FormData): Promise<void> {
  const locale = await getLocale()

  const token = String(formData.get("token") ?? "")
  const prepared = TOKEN_PATTERN.test(token)
    ? await prepareCharge(formData, locale)
    : null
  if (!prepared) {
    redirect({ href: "/subscribe", locale })
    return
  }

  let settledId: string | null = null
  let secureUrl: string | null = null
  try {
    const charge = await createTokenCharge({ ...prepared.charge, tokenId: token })
    if (charge.settled) {
      settledId = charge.id
    } else if (charge.transactionUrl) {
      secureUrl = charge.transactionUrl
    } else {
      // A declined card is a normal answer, not an exception — but it is
      // the one the founder will want to see a reason for in the logs.
      console.error("[checkout] token charge unsettled:", charge.id, charge.status)
    }
  } catch (caught) {
    console.error("[checkout] createTokenCharge failed:", caught)
  }

  if (settledId) {
    redirect({
      href: { pathname: "/subscribe/success", query: { tap_id: settledId } },
      locale,
    })
  }

  if (secureUrl) {
    externalRedirect(secureUrl)
  }

  redirect({ href: retryHref(prepared.request), locale })
}
