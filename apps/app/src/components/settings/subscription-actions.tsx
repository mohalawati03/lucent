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
import { RadioField, RadioGroup } from "@/components/ui/radio"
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
 * The exit-survey codes, frozen by the admin side: its cancellations screen
 * parses the stored reason with ^(price|features|switching|closing|service|
 * other)( — (.*))?$, so these spellings and that em-dash separator are a
 * contract, not a style choice. Six radios rather than a Select, past the
 * radio primitive's usual four: the founder wants every reason SEEN at a
 * glance and picked in one tap, and the list can never grow.
 */
const CANCEL_REASON_CODES = [
  "price",
  "features",
  "switching",
  "closing",
  "service",
  "other",
] as const

type CancelReasonCode = (typeof CANCEL_REASON_CODES)[number]

/**
 * Fold the optional code and the optional free text into the one reason
 * string the RPC already takes. The free text is sliced FIRST (well under the
 * server's 1000-char cap) so a long note can never push the code prefix past
 * the server's own slice, and its newlines become spaces because the admin's
 * anchored parse reads a single line — a reason that spilled onto line two
 * would otherwise demote the whole entry to "other".
 */
const composeCancelReason = (
  code: CancelReasonCode | null,
  rawText: string
): string | null => {
  const text = rawText.replace(/\s+/g, " ").trim().slice(0, 900)
  if (code && text) return `${code} — ${text}`
  if (code) return code
  return text === "" ? null : text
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
  canSubscribe = false,
  canCancel = true,
  periodEndLabel,
}: {
  canRenew: boolean
  /** A free week, running or run out (0071): the first invoice, then pay it. */
  canSubscribe?: boolean
  /** A free week has no paid period to end: there is nothing to cancel. */
  canCancel?: boolean
  periodEndLabel: string
}) => {
  const { t, pending, act } = useSubscriptionAct()
  const [cancelOpen, setCancelOpen] = useState(false)
  // The picked survey code. Null is a first-class answer: the confirm button
  // never waits on the survey — a cancellation is not hostage to it.
  const [reasonCode, setReasonCode] = useState<CancelReasonCode | null>(null)
  const reasonRef = useRef<HTMLTextAreaElement>(null)

  const confirmCancel = () => {
    const reason = composeCancelReason(
      reasonCode,
      reasonRef.current?.value ?? ""
    )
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
      {canSubscribe && (
        <Button
          type="button"
          loading={pending && !cancelOpen}
          onClick={() => act(generateRenewalInvoice, t("toasts.subscribed"))}
        >
          {t("subscribe")}
        </Button>
      )}
      {canCancel && (
        <Button
          type="button"
          variant="destructive"
          onClick={() => {
            // A fresh opening starts a fresh survey — the textarea already
            // remounts empty, so the picked code must not outlive it.
            setReasonCode(null)
            setCancelOpen(true)
          }}
        >
          {t("cancel")}
        </Button>
      )}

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
          <div className="flex flex-col gap-2">
            {/* No "(optional)" on the picker on purpose: it should feel like
                part of leaving. Technically it is optional — confirm works
                with nothing picked, and the code is simply absent. */}
            <p className="text-sm font-medium text-foreground">
              {t("cancelDialog.reasonPickerLabel")}
            </p>
            <RadioGroup
              value={reasonCode ?? ""}
              onValueChange={(value) =>
                setReasonCode(value as CancelReasonCode)
              }
              aria-label={t("cancelDialog.reasonPickerLabel")}
            >
              {CANCEL_REASON_CODES.map((code) => (
                <RadioField
                  key={code}
                  value={code}
                  label={t(`cancelDialog.reasons.${code}`)}
                  labelClassName="font-normal"
                />
              ))}
            </RadioGroup>
          </div>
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
