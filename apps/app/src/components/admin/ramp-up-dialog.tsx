"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { grantRampUp } from "./actions"

const field = cn(
  "w-full rounded-md border border-input bg-card px-2.5 py-2 text-sm",
  "outline-none transition-colors placeholder:text-muted-foreground",
  "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
  "aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20"
)

/**
 * Grant the ramp-up offer (عرض البداية, 0066): a closing tool for a client who
 * hesitates over paying for vacant units — for 1–6 months (3 by default) only
 * the units actually earning are billed. Once per office, ever, with the
 * reason required; a permanent discount belongs in the agreed rate instead.
 * The same native <dialog> as the other admin dialogs.
 */
export function RampUpDialog({ orgId, today }: { orgId: string; today: string }) {
  const t = useTranslations("admin.ramp")
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [months, setMonths] = useState(3)
  const [start, setStart] = useState(today)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const open = () => {
    setMonths(3)
    setStart(today)
    setReason("")
    setError(null)
    dialogRef.current?.showModal()
  }
  const close = () => dialogRef.current?.close()

  const save = () =>
    startTransition(async () => {
      const result = await grantRampUp(orgId, months, start, reason)
      if (!result.ok) {
        setError(
          result.error === "reason"
            ? t("errors.reason")
            : result.error === "already"
              ? t("errors.already")
              : result.error === "months"
                ? t("errors.months")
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
        {t("grant")}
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
            save()
          }}
        >
          <div className="flex flex-col gap-1.5">
            <h2 className="heading text-base">{t("title")}</h2>
            <p className="text-sm text-muted-foreground">{t("body")}</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="ramp-months" className="text-sm font-medium">
                {t("monthsLabel")}
              </label>
              <select
                id="ramp-months"
                value={months}
                onChange={(event) => setMonths(Number(event.target.value))}
                className={cn(field, "numeric")}
              >
                {[1, 2, 3, 4, 5, 6].map((m) => (
                  <option key={m} value={m}>
                    {t("months", { count: m, n: String(m) })}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="ramp-start" className="text-sm font-medium">
                {t("startLabel")}
              </label>
              <input
                id="ramp-start"
                type="date"
                dir="ltr"
                value={start}
                onChange={(event) => setStart(event.target.value)}
                className={cn(field, "numeric")}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ramp-reason" className="text-sm font-medium">
              {t("reasonLabel")}
            </label>
            <textarea
              id="ramp-reason"
              value={reason}
              rows={2}
              maxLength={500}
              placeholder={t("reasonPlaceholder")}
              onChange={(event) => setReason(event.target.value)}
              className={cn(field, "resize-y")}
              required
            />
            <p className="text-xs text-muted-foreground">{t("onceNote")}</p>
          </div>

          {error && (
            <p role="alert" className="text-xs text-destructive-ink">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={close} disabled={pending}>
              {t("cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? t("saving") : t("confirm")}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  )
}
