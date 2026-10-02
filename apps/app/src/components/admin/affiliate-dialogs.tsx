"use client"

import { useId, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import type { ActionResult } from "./actions"

/*
 * The two referral-programme admin acts that need more than a reason (0047):
 * correcting what a payment actually netted, and recording a payout. Same
 * native <dialog>, same dress and the same reason-first rule as ReasonDialog —
 * the reason is what lands in the programme's trail.
 */

const fieldClass = cn(
  "w-full rounded-md border border-input bg-card px-2.5 py-2 text-sm outline-none transition-colors",
  "placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
)

const errorText = (t: (key: string) => string, error: string | undefined) =>
  error === "reason"
    ? t("reasonRequired")
    : error === "amount"
      ? t("amountInvalid")
      : error === "selection"
        ? t("selectionRequired")
        : error === "twoFactor"
          ? t("twoFactor")
          : t("error")

export function NetDialog({
  triggerLabel,
  currentNetOmr,
  grossOmr,
  labels,
  action,
}: {
  triggerLabel: string
  currentNetOmr: string
  grossOmr: string
  labels: { title: string; body: string; net: string; reason: string }
  action: (netOmr: string, reason: string) => Promise<ActionResult>
}) {
  const t = useTranslations("admin.actions")
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [net, setNet] = useState(currentNetOmr)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const submit = () =>
    start(async () => {
      const result = await action(net, reason)
      if (!result.ok) {
        setError(errorText(t, result.error))
        return
      }
      dialogRef.current?.close()
      router.refresh()
    })

  return (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={() => { setError(null); dialogRef.current?.showModal() }}>
        {triggerLabel}
      </Button>
      <dialog
        ref={dialogRef}
        className="m-auto w-[min(30rem,92vw)] rounded-lg border border-border bg-card p-0 text-start text-card-foreground shadow-lg backdrop:bg-foreground/40"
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
            <h2 className="heading text-base">{labels.title}</h2>
            <p className="text-sm text-muted-foreground">{labels.body}</p>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium" htmlFor={`${id}-net`}>
            {labels.net}
            <input
              id={`${id}-net`}
              inputMode="decimal"
              dir="ltr"
              value={net}
              onChange={(event) => setNet(event.target.value)}
              className={fieldClass}
              aria-describedby={`${id}-gross`}
            />
            <span id={`${id}-gross`} className="text-xs font-normal text-muted-foreground" dir="ltr">
              ≤ {grossOmr} OMR
            </span>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium" htmlFor={`${id}-reason`}>
            {labels.reason}
            <textarea
              id={`${id}-reason`}
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className={cn(fieldClass, "resize-y")}
            />
          </label>
          {error ? (
            <p role="alert" className="text-xs text-destructive-ink">
              {error}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => dialogRef.current?.close()} disabled={pending}>
              {t("cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? t("saving") : labels.title}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  )
}

export function PayoutDialog({
  triggerLabel,
  commissions,
  labels,
  action,
}: {
  triggerLabel: string
  commissions: { id: string; label: string; amount: string }[]
  labels: {
    title: string
    body: string
    method: string
    methods: Record<"bank_transfer" | "cash" | "other", string>
    reference: string
    reason: string
    total: string
  }
  action: (
    ids: string[],
    method: "bank_transfer" | "cash" | "other",
    reference: string,
    reason: string
  ) => Promise<ActionResult>
}) {
  const t = useTranslations("admin.actions")
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [selected, setSelected] = useState<string[]>(commissions.map((c) => c.id))
  const [method, setMethod] = useState<"bank_transfer" | "cash" | "other">("bank_transfer")
  const [reference, setReference] = useState("")
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const submit = () =>
    start(async () => {
      const result = await action(selected, method, reference, reason)
      if (!result.ok) {
        setError(errorText(t, result.error))
        return
      }
      dialogRef.current?.close()
      router.refresh()
    })

  return (
    <>
      <Button
        type="button"
        size="sm"
        onClick={() => {
          setError(null)
          setSelected(commissions.map((c) => c.id))
          dialogRef.current?.showModal()
        }}
        disabled={commissions.length === 0}
      >
        {triggerLabel}
      </Button>
      <dialog
        ref={dialogRef}
        className="m-auto w-[min(34rem,92vw)] rounded-lg border border-border bg-card p-0 text-start text-card-foreground shadow-lg backdrop:bg-foreground/40"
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
            <h2 className="heading text-base">{labels.title}</h2>
            <p className="text-sm text-muted-foreground">{labels.body}</p>
          </div>
          <fieldset className="flex max-h-52 flex-col gap-1.5 overflow-y-auto rounded-md border border-border p-2">
            {commissions.map((commission) => (
              <label key={commission.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selected.includes(commission.id)}
                    onChange={(event) =>
                      setSelected((current) =>
                        event.target.checked
                          ? [...current, commission.id]
                          : current.filter((x) => x !== commission.id)
                      )
                    }
                  />
                  <span className="truncate">{commission.label}</span>
                </span>
                <span className="numeric shrink-0 tabular-nums" dir="ltr">
                  {commission.amount}
                </span>
              </label>
            ))}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium" htmlFor={`${id}-method`}>
              {labels.method}
              <select
                id={`${id}-method`}
                value={method}
                onChange={(event) => setMethod(event.target.value as typeof method)}
                className={fieldClass}
              >
                {(["bank_transfer", "cash", "other"] as const).map((m) => (
                  <option key={m} value={m}>
                    {labels.methods[m]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium" htmlFor={`${id}-reference`}>
              {labels.reference}
              <input
                id={`${id}-reference`}
                dir="ltr"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                className={fieldClass}
              />
            </label>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium" htmlFor={`${id}-reason`}>
            {labels.reason}
            <textarea
              id={`${id}-reason`}
              rows={2}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className={cn(fieldClass, "resize-y")}
            />
          </label>
          {error ? (
            <p role="alert" className="text-xs text-destructive-ink">
              {error}
            </p>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {labels.total}: {selected.length}
            </span>
            <span className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => dialogRef.current?.close()} disabled={pending}>
                {t("cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={pending || selected.length === 0}>
                {pending ? t("saving") : labels.title}
              </Button>
            </span>
          </div>
        </form>
      </dialog>
    </>
  )
}
