"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { dismissCheckoutRequest } from "./actions"

/**
 * Close a checkout request that came to nothing. A confirm, not a form: the
 * RPC (0041) needs no reason — the dismissed row itself, with who may read it,
 * is the trail — so unlike ReasonDialog there is nothing to type, only the
 * plain question. Native <dialog> like every admin confirm; the database
 * re-asserts admin + aal2 and refuses to dismiss a provisioned request.
 */
export function DismissRequestDialog({ requestId }: { requestId: string }) {
  const t = useTranslations("admin.dismiss")
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const open = () => {
    setError(null)
    dialogRef.current?.showModal()
  }
  const close = () => dialogRef.current?.close()

  const confirm = () => {
    setError(null)
    startTransition(async () => {
      const result = await dismissCheckoutRequest(requestId)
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
      <Button type="button" variant="ghost" size="sm" onClick={open}>
        {t("trigger")}
      </Button>

      <dialog
        ref={dialogRef}
        className={cn(
          "m-auto w-[min(26rem,92vw)] rounded-lg border border-border bg-card p-0",
          "text-card-foreground shadow-lg backdrop:bg-foreground/40"
        )}
        onClose={() => setError(null)}
      >
        <div className="flex flex-col gap-4 p-5">
          <div className="flex flex-col gap-1.5">
            <h2 className="heading text-base">{t("title")}</h2>
            <p className="text-sm text-muted-foreground">{t("body")}</p>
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
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={confirm}
              disabled={pending}
            >
              {pending ? t("working") : t("confirm")}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  )
}
