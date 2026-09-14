"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

import { markInvoicePaid } from "./actions"

/**
 * Record money that arrived outside the gateway — the bank transfer an office
 * made against a sent or overdue subscription invoice (§11). The reference
 * field is OPTIONAL, unlike ReasonDialog's reason: the RPC
 * (mark_subscription_invoice_paid, 0041) takes it as the transfer's slip
 * number when there is one and coalesces an empty one away. The same RPC is
 * what rolls a renewal period forward, so marking the queued renewal paid here
 * re-activates the org with no further admin act.
 */
export function MarkPaidDialog({
  orgId,
  invoiceId,
  invoiceNumber,
}: {
  orgId: string
  invoiceId: string
  invoiceNumber: string | null
}) {
  const t = useTranslations("admin.markPaid")
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [reference, setReference] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const open = () => {
    setError(null)
    setReference("")
    dialogRef.current?.showModal()
  }
  const close = () => dialogRef.current?.close()

  const submit = () => {
    setError(null)
    startTransition(async () => {
      const result = await markInvoicePaid(orgId, invoiceId, reference)
      if (!result.ok) {
        setError(result.error === "unavailable" ? t("unavailable") : t("error"))
        return
      }
      close()
      router.refresh()
    })
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={open}>
        {t("trigger")}
      </Button>

      <dialog
        ref={dialogRef}
        className={cn(
          "m-auto w-[min(28rem,92vw)] rounded-lg border border-border bg-card p-0",
          "text-card-foreground shadow-lg backdrop:bg-foreground/40"
        )}
        onClose={() => {
          setReference("")
          setError(null)
        }}
      >
        <form
          method="dialog"
          className="flex flex-col gap-4 p-5"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <div className="flex flex-col gap-1.5">
            <h2 className="heading text-base">
              {invoiceNumber
                ? t("titleNumbered", { number: invoiceNumber })
                : t("title")}
            </h2>
            <p className="text-sm text-muted-foreground">{t("body")}</p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`mark-paid-ref-${invoiceId}`} className="text-sm font-medium">
              {t("reference")}
            </label>
            <Input
              id={`mark-paid-ref-${invoiceId}`}
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder={t("referencePlaceholder")}
              dir="ltr"
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">{t("referenceHint")}</p>
          </div>

          {error && (
            <p role="alert" className="text-xs text-destructive-ink">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={close}
              disabled={pending}
            >
              {t("cancel")}
            </Button>
            <Button type="submit" variant="default" size="sm" disabled={pending}>
              {pending ? t("working") : t("confirm")}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  )
}
