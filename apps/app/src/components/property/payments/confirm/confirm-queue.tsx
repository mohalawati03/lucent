"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { CheckIcon, Loader2Icon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

import { confirmSubmission, rejectSubmission } from "./confirm-actions"

export type QueueItem = {
  id: string
  amountLabel: string
  reference: string | null
  submittedLabel: string
  tenantName: string
  unitLabel: string
  chargeDueLabel: string | null
  payeeLabel: string
  receiptUrl: string | null
}

/**
 * The "transfers awaiting confirmation" queue (§8.5.1). One card per pending
 * submission: the tenant, the unit, the amount, the charge it settles, and the
 * receipt image the tenant uploaded. Confirming applies it through the step-5 path
 * (a numbered receipt is issued) and clears it; rejecting records a reason. Both go
 * through the definer RPCs, so a submission can never be double-applied and nothing
 * lands on the ledger without this confirm.
 */
const QueueCard = ({ item }: { item: QueueItem }) => {
  const t = useTranslations("property.payments.confirm")
  const router = useRouter()
  const [pending, start] = useTransition()
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState("")

  const messageFor = (m: string): string => t(`errors.${m}`)

  const onConfirm = () =>
    start(async () => {
      const result = await confirmSubmission(item.id)
      if (!result.ok) {
        toast.error(messageFor(result.message))
        return
      }
      toast.success(
        result.receiptNumber ? t("confirmedWithReceipt", { receipt: result.receiptNumber }) : t("confirmed")
      )
      router.refresh()
    })

  const onReject = () =>
    start(async () => {
      const result = await rejectSubmission(item.id, reason)
      if (!result.ok) {
        toast.error(t("errors.server"))
        return
      }
      toast.success(t("rejected"))
      setRejecting(false)
      setReason("")
      router.refresh()
    })

  return (
    <li className="flex flex-col gap-3 rounded-lg bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{item.tenantName}</p>
          <p className="pt-0.5 text-xs text-muted-foreground">{item.unitLabel}</p>
        </div>
        <span className="numeric text-base font-semibold text-foreground">{item.amountLabel}</span>
      </div>

      <dl className="flex flex-col gap-1 text-xs text-muted-foreground">
        <div className="flex justify-between gap-3">
          <dt>{t("payee")}</dt>
          <dd className="text-foreground">{item.payeeLabel}</dd>
        </div>
        {item.chargeDueLabel && (
          <div className="flex justify-between gap-3">
            <dt>{t("charge")}</dt>
            <dd className="text-foreground">{item.chargeDueLabel}</dd>
          </div>
        )}
        {item.reference && (
          <div className="flex justify-between gap-3">
            <dt>{t("reference")}</dt>
            <dd className="numeric text-foreground" dir="ltr">
              {item.reference}
            </dd>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt>{t("submitted")}</dt>
          <dd>{item.submittedLabel}</dd>
        </div>
      </dl>

      {item.receiptUrl ? (
        <a
          href={item.receiptUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="block overflow-hidden rounded-md border border-border bg-muted"
        >
          {/* Signed, short-lived URL to a private object; a plain img is right here. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={item.receiptUrl} alt={t("receiptAlt")} className="max-h-56 w-full object-contain" />
        </a>
      ) : (
        <Badge variant="outline">{t("noReceipt")}</Badge>
      )}

      {rejecting ? (
        <div className="flex flex-col gap-2">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            placeholder={t("reasonPlaceholder")}
            autoFocus
          />
          <div className="flex gap-2">
            <Button type="button" variant="destructive" size="sm" onClick={onReject} disabled={pending || reason.trim() === ""}>
              {pending && <Loader2Icon className="animate-spin" aria-hidden />}
              {t("confirmReject")}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setRejecting(false)} disabled={pending}>
              {t("cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button type="button" size="sm" onClick={onConfirm} disabled={pending}>
            {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <CheckIcon aria-hidden />}
            {t("confirm")}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setRejecting(true)} disabled={pending}>
            <XIcon aria-hidden />
            {t("reject")}
          </Button>
        </div>
      )}
    </li>
  )
}

export const ConfirmQueue = ({ items }: { items: QueueItem[] }) => (
  <ul className="flex flex-col gap-3">
    {items.map((item) => (
      <QueueCard key={item.id} item={item} />
    ))}
  </ul>
)
