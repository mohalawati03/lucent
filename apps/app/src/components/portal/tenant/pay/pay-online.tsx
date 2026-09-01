"use client"

import { useTransition } from "react"
import { useTranslations } from "next-intl"
import { CreditCardIcon, Loader2Icon, ShieldCheckIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

import { startOnlineCheckout } from "./pay-online-actions"

/**
 * The tenant's "pay by card" surface (§8.5). Rendered only when the office has an
 * enabled gateway (the page gates it). Pressing pay opens the org's own hosted
 * checkout — card details never touch this office's servers — and the webhook, not
 * this redirect, credits the charge. The amount is fixed to the charge outstanding
 * and re-derived server-side, so nothing the client sends chooses what is paid.
 * Dressed as the portal's borderless white card (founder note 77).
 */
export const PayOnline = ({
  chargeId,
  amountLabel,
}: {
  chargeId: string
  amountLabel: string
}) => {
  const t = useTranslations("payments")
  const [pending, start] = useTransition()

  const onPay = () =>
    start(async () => {
      const result = await startOnlineCheckout(chargeId)
      if (!result.ok) {
        const key =
          result.message === "unavailable"
            ? "unavailable"
            : result.message === "rateLimited"
              ? "rateLimited"
              : "failed"
        toast.error(t(key))
        return
      }
      // Leave for the provider's hosted checkout; on return the page shows status.
      window.location.assign(result.redirectUrl)
    })

  return (
    <div className="flex flex-col gap-3 rounded-card bg-card p-6 text-card-foreground max-sm:p-5">
      <div className="flex items-center gap-2">
        <CreditCardIcon className="size-4 text-muted-foreground" aria-hidden />
        <span className="text-sm font-semibold text-foreground">{t("payOnline")}</span>
      </div>

      <div className="flex items-baseline justify-between">
        <span className="text-sm text-muted-foreground">{t("amountDue")}</span>
        <span className="numeric text-base font-semibold text-foreground">{amountLabel}</span>
      </div>

      <Button type="button" size="xl" onClick={onPay} disabled={pending}>
        {pending ? (
          <>
            <Loader2Icon className="animate-spin" aria-hidden />
            {t("redirecting")}
          </>
        ) : (
          t("payNow")
        )}
      </Button>

      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <ShieldCheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {t("securedBy")}
      </p>
    </div>
  )
}
