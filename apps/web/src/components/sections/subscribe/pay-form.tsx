"use client"

import { useFormStatus } from "react-dom"

import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { beginCharge } from "@/lib/checkout/actions"
import type { CheckoutRequest } from "@/lib/checkout/schema"

function PayButton() {
  const { pending } = useFormStatus()
  const t = useTranslations("subscribe.checkout.pay")
  return (
    <Button type="submit" variant="luminous" size="xl" className="w-full" disabled={pending}>
      {pending ? t("processing") : t("cta")}
    </Button>
  )
}

/**
 * The LIVE-gateway half of the checkout: one form whose hidden fields carry
 * the validated request back to the beginCharge action, which re-validates
 * and hands the visitor to Tap's hosted payment page. Rendered only when
 * TAP_SECRET_KEY exists — the stub card stands here until then.
 */
export function PayForm({ request }: { request: CheckoutRequest }) {
  const t = useTranslations("subscribe.checkout.pay")

  return (
    <form action={beginCharge}>
      <input type="hidden" name="plan" value={request.plan} />
      <input type="hidden" name="units" value={request.units} />
      <input type="hidden" name="officeName" value={request.officeName} />
      <input type="hidden" name="subdomain" value={request.subdomain} />
      <input type="hidden" name="contactName" value={request.contactName} />
      <input type="hidden" name="email" value={request.email} />
      <input type="hidden" name="phone" value={request.phone} />
      <PayButton />
      {/* the reassurance rides UNDER the button — the explanation of what
          happens next now sits mid-card, above it, where the eye lands */}
      <p className="text-muted-foreground mt-4 text-center text-xs leading-relaxed">
        {t("note")}
      </p>
    </form>
  )
}
