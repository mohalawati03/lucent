"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import type { ActionResult } from "./actions"

type Variant =
  | "default"
  | "secondary"
  | "outline"
  | "ghost"
  | "destructive"
  | "link"

/**
 * The reason-first confirm dialog behind every platform-admin write (§11, §4).
 * Suspend, reactivate, a product toggle and an impersonation all pass through
 * here, because each RPC (0026) refuses a blank reason and records it — so the
 * surface must collect one, not fake one. A native <dialog> gives the focus
 * trap and Escape-to-close for free; the reason field takes focus on open, and
 * the whole thing carries no motion beyond the browser's own.
 *
 * `action` is a server action already bound to its target (org id, product, …),
 * so the only argument left is the typed reason. Some actions redirect instead
 * of returning (impersonation leaves for the customer host); that resolves to
 * `undefined` here, which is treated as success.
 */
export function ReasonDialog({
  triggerLabel,
  triggerVariant = "outline",
  triggerSize = "sm",
  triggerClassName,
  triggerDisabled,
  title,
  body,
  confirmLabel,
  confirmVariant = "default",
  reasonLabel,
  reasonPlaceholder,
  notice,
  action,
}: {
  triggerLabel: string
  triggerVariant?: Variant
  triggerSize?: "sm" | "default" | "lg"
  triggerClassName?: string
  triggerDisabled?: boolean
  title: string
  body: string
  confirmLabel: string
  confirmVariant?: Variant
  reasonLabel: string
  reasonPlaceholder: string
  notice?: string
  action: (reason: string) => Promise<ActionResult | void>
}) {
  const t = useTranslations("admin.actions")
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const open = () => {
    setError(null)
    setReason("")
    dialogRef.current?.showModal()
    // The textarea is always mounted (the dialog only toggles visibility), so a
    // one-shot autoFocus would fire only on first open. Focus explicitly each
    // time, after the browser has shown the modal.
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  const close = () => dialogRef.current?.close()

  const submit = () => {
    if (reason.trim() === "") {
      setError(t("reasonRequired"))
      textareaRef.current?.focus()
      return
    }
    setError(null)
    startTransition(async () => {
      const result = await action(reason.trim())
      if (result && result.ok === false) {
        setError(
          result.error === "reason"
            ? t("reasonRequired")
            : result.error === "window"
              ? t("refundWindow")
              : t("error")
        )
        return
      }
      close()
      router.refresh()
    })
  }

  return (
    <>
      <Button
        type="button"
        variant={triggerVariant}
        size={triggerSize}
        className={triggerClassName}
        disabled={triggerDisabled}
        onClick={open}
      >
        {triggerLabel}
      </Button>

      <dialog
        ref={dialogRef}
        className={cn(
          "m-auto w-[min(30rem,92vw)] rounded-lg border border-border bg-card p-0",
          // text-start: these dialogs live in end-aligned table cells and
          // would otherwise inherit that alignment for every line inside
          "text-start text-card-foreground shadow-lg backdrop:bg-foreground/40"
        )}
        onClose={() => {
          setReason("")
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
            <h2 className="heading text-base">{title}</h2>
            <p className="text-sm text-muted-foreground">{body}</p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="reason-dialog-reason"
              className="text-sm font-medium"
            >
              {reasonLabel}
            </label>
            <textarea
              ref={textareaRef}
              id="reason-dialog-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={reasonPlaceholder}
              rows={3}
              aria-invalid={error ? true : undefined}
              className={cn(
                "w-full resize-y rounded-md border border-input bg-card px-2.5 py-2 text-sm",
                "outline-none transition-colors placeholder:text-muted-foreground",
                "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
                "aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20"
              )}
            />
            {notice && (
              <p className="text-xs text-muted-foreground">{notice}</p>
            )}
            {error && (
              <p role="alert" className="text-xs text-destructive-ink">
                {error}
              </p>
            )}
          </div>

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
            <Button
              type="submit"
              variant={confirmVariant}
              size="sm"
              disabled={pending}
            >
              {pending ? t("saving") : confirmLabel}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  )
}
