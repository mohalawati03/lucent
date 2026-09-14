"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import {
  generateRenewalInvoice,
  requestCancellation,
  resumeSubscription,
  type SubscriptionActionResult,
} from "@/app/(workspace)/(staff)/settings/subscription/actions"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Modal } from "@/components/ui/modal"
import { Textarea } from "@/components/ui/textarea"

/**
 * The owner's subscription controls — the client islands on a page that is
 * otherwise a server component. Two exports: the actions row (renew early +
 * cancel-with-dialog) and the lone Resume button the pending-cancellation
 * band shows inline. Both speak the same toast grammar: success is a word,
 * "unavailable" is the QUIET toast (nothing is wrong — the migration simply
 * has not landed, so no red), and everything else is the plain error.
 */

const useSubscriptionAct = () => {
  const t = useTranslations("property.settings.subscription")
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  const act = (
    run: () => Promise<SubscriptionActionResult>,
    successMessage: string,
    onDone?: () => void
  ) => {
    startTransition(async () => {
      const result = await run()
      if (result.ok) {
        toast.success(successMessage)
        onDone?.()
        router.refresh()
        return
      }
      if (result.error === "unavailable") {
        // Neutral on purpose: the feature is not broken, it is not there yet.
        toast(t("toasts.unavailable"))
        return
      }
      toast.error(
        result.error === "readOnly" ? t("toasts.readOnly") : t("toasts.error")
      )
    })
  }

  return { t, pending, act }
}

/**
 * Renew early and Cancel subscription. `canRenew` is decided by the server
 * component (status active or past_due, and no cancellation pending), so this
 * island holds no billing rules of its own. The cancel dialog states the three
 * consequences before asking — access to {date}, 90 days of retention after,
 * resumable until then — because §10's answer to a destructive act is an
 * informed one, and this one is scheduled rather than immediate.
 */
export const SubscriptionActions = ({
  canRenew,
  periodEndLabel,
}: {
  canRenew: boolean
  periodEndLabel: string
}) => {
  const { t, pending, act } = useSubscriptionAct()
  const [cancelOpen, setCancelOpen] = useState(false)
  const reasonRef = useRef<HTMLTextAreaElement>(null)

  const confirmCancel = () => {
    const reason = reasonRef.current?.value ?? null
    act(() => requestCancellation(reason), t("cancelDialog.done"), () =>
      setCancelOpen(false)
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canRenew && (
        <Button
          type="button"
          variant="outline"
          loading={pending && !cancelOpen}
          onClick={() => act(generateRenewalInvoice, t("toasts.renewed"))}
        >
          {t("renew")}
        </Button>
      )}
      <Button
        type="button"
        variant="destructive"
        onClick={() => setCancelOpen(true)}
      >
        {t("cancel")}
      </Button>

      <Modal
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={t("cancelDialog.title")}
        description={t("cancelDialog.body", { date: periodEndLabel })}
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setCancelOpen(false)}
            >
              {t("cancelDialog.keep")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              loading={pending}
              onClick={confirmCancel}
            >
              {t("cancelDialog.confirm")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 py-1">
          <p className="text-sm text-muted-foreground">
            {t("cancelDialog.retention")}
          </p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cancel-reason">{t("cancelDialog.reasonLabel")}</Label>
            <Textarea
              id="cancel-reason"
              ref={reasonRef}
              rows={3}
              maxLength={1000}
              placeholder={t("cancelDialog.reasonPlaceholder")}
            />
          </div>
        </div>
      </Modal>
    </div>
  )
}

/** The one button inside the pending-cancellation band. */
export const ResumeButton = () => {
  const { t, pending, act } = useSubscriptionAct()

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      loading={pending}
      onClick={() => act(resumeSubscription, t("toasts.resumed"))}
    >
      {t("resume")}
    </Button>
  )
}
