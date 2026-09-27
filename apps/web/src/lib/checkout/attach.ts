import "server-only"

import { cookies, headers } from "next/headers"

import { recordCheckoutRequest, type RequestExtras } from "@/lib/checkout/record-request"
import type { CheckoutRequest } from "@/lib/checkout/schema"
import {
  REF_COOKIE,
  VISITOR_COOKIE,
  attachReferral,
  resolveReferral,
  type Referral,
} from "@/lib/referral"

/**
 * Who referred this checkout, and from where (0047): the partner link's
 * first-touch cookie if there is one, the code typed at signup otherwise,
 * with the visitor's address and device for the platform's fraud checks.
 */
export async function referralContext(typed: string | null | undefined): Promise<{
  referral: Referral | null
  ip: string
  visitorId: string | null
}> {
  const [jar, headerList] = await Promise.all([cookies(), headers()])
  return {
    referral: resolveReferral(jar.get(REF_COOKIE)?.value, typed),
    ip: (headerList.get("x-forwarded-for") ?? "unknown").split(",")[0].trim(),
    visitorId: jar.get(VISITOR_COOKIE)?.value ?? null,
  }
}

/**
 * Record the request (with its referral and payment extras) and attach the
 * referral on the platform. Every checkout that reaches payment comes through
 * here — the stub card, the hosted page, the embedded card and PayPal — so a
 * referral appears the moment a referred client reaches payment, whichever
 * way they pay.
 */
export async function recordAndAttach(
  request: CheckoutRequest,
  locale: string,
  extras: RequestExtras = {}
): Promise<string | null> {
  const context = await referralContext(request.ref)
  const requestId = await recordCheckoutRequest(request, locale, {
    ...extras,
    referral: context.referral,
  })
  if (requestId && context.referral) {
    await attachReferral({
      requestId,
      referral: context.referral,
      ip: context.ip,
      visitorId: context.visitorId,
    })
  }
  return requestId
}
