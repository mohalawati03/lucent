"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { setCustomRate } from "./actions"

const field = cn(
  "w-full rounded-md border border-input bg-card px-2.5 py-2 text-sm",
  "outline-none transition-colors placeholder:text-muted-foreground",
  "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
  "aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20"
)

/**
 * The negotiated rate on a client's subscription (0064 §3.5): a per-unit rate
 * outside the private ladder, the REQUIRED reason, and an optional last day.
 * Clearing it returns the client to the list price and its brackets. The same
 * native <dialog> as ReasonDialog, so the admin's dialogs behave alike.
 */
export function CustomRateDialog({
  orgId,
  currentRateOmr,
  currentReason,
  currentUntil,
}: {
  orgId: string
  /** The agreed rate now in force, as "0.850"; empty when none. */
  currentRateOmr: string
  currentReason: string
  currentUntil: string
}) {
  const t = useTranslations("admin.rate")
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [rate, setRate] = useState(currentRateOmr)
  const [reason, setReason] = useState(currentReason)
  const [until, setUntil] = useState(currentUntil)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const open = () => {
    setRate(currentRateOmr)
    setReason(currentReason)
    setUntil(currentUntil)
    setError(null)
    dialogRef.current?.showModal()
  }
  const close = () => dialogRef.current?.close()

  const save = (clear: boolean) =>
    startTransition(async () => {
      const result = await setCustomRate(orgId, clear ? "" : rate, clear ? "" : reason, clear ? "" : until)
      if (!result.ok) {
        setError(
          result.error === "reason"
            ? t("errors.reason")
            : result.error === "rate"
              ? t("errors.rate")
              : result.error === "until"
                ? t("errors.until")
                : t("errors.failed")
        )
        return
      }
      close()
      router.refresh()
    })

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={open}>
        {currentRateOmr ? t("change") : t("set")}
      </Button>

      <dialog
        ref={dialogRef}
        className={cn(
          "m-auto w-[min(30rem,92vw)] rounded-lg border border-border bg-card p-0",
          "text-start text-card-foreground shadow-lg backdrop:bg-foreground/40"
        )}
      >
        <form
          method="dialog"
          className="flex flex-col gap-4 p-5"
          onSubmit={(event) => {
            event.preventDefault()
            save(false)
          }}
        >
          <div className="flex flex-col gap-1.5">
            <h2 className="heading text-base">{t("title")}</h2>
            <p className="text-sm text-muted-foreground">{t("body")}</p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="custom-rate" className="text-sm font-medium">
              {t("rateLabel")}
            </label>
            <input
              id="custom-rate"
              inputMode="decimal"
              dir="ltr"
              value={rate}
              placeholder="0.850"
              onChange={(event) => setRate(event.target.value)}
              className={cn(field, "numeric")}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="custom-rate-reason" className="text-sm font-medium">
              {t("reasonLabel")}
            </label>
            <textarea
              id="custom-rate-reason"
              value={reason}
              rows={2}
              maxLength={500}
              placeholder={t("reasonPlaceholder")}
              onChange={(event) => setReason(event.target.value)}
              className={cn(field, "resize-y")}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="custom-rate-until" className="text-sm font-medium">
              {t("untilLabel")}
            </label>
            <input
              id="custom-rate-until"
              type="date"
              dir="ltr"
              value={until}
              onChange={(event) => setUntil(event.target.value)}
              className={cn(field, "numeric")}
            />
            <p className="text-xs text-muted-foreground">{t("untilHint")}</p>
          </div>

          {error && (
            <p role="alert" className="text-xs text-destructive-ink">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            {currentRateOmr ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => save(true)} disabled={pending}>
                {t("clear")}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={close} disabled={pending}>
                {t("cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={pending}>
                {pending ? t("saving") : t("save")}
              </Button>
            </div>
          </div>
        </form>
      </dialog>
    </>
  )
}
