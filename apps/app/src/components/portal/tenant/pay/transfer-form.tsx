"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { CameraIcon, CheckIcon, CopyIcon, ImagePlusIcon, Loader2Icon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { ResolvedPayee } from "@/lib/payments/submissions"
import { MAX_SOURCE_BYTES } from "@/lib/storage/limits"

import { compressReceipt } from "./compress"
import { submitTransfer, type SubmitTransferState } from "./pay-actions"

/**
 * The tenant's bank-transfer form (§8.5, §8.15 mobile-first). Single column, big
 * tap targets, built for a phone. It shows the resolved PAYEE's bank details to
 * transfer to (copyable), the amount owed (fixed to the charge outstanding, so no
 * client-chosen figure reaches the ledger), an optional reference, and a required
 * receipt image that is compressed and EXIF-stripped on the client before it is
 * sent. The submission is recorded PENDING; the office confirms it before any money
 * touches the account.
 */
type PayeeLine = { label: string; value: string; copyable?: boolean }

const CopyRow = ({ line }: { line: PayeeLine }) => {
  const t = useTranslations("portal.tenant.pay")
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line.value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error(t("copyFailed"))
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-xs text-muted-foreground">{line.label}</span>
      <span className="flex items-center gap-2">
        <span className="numeric text-sm font-medium text-foreground" dir="ltr">
          {line.value}
        </span>
        {line.copyable && (
          <button
            type="button"
            onClick={copy}
            aria-label={t("copy")}
            className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground pointer-coarse:size-11"
          >
            {copied ? (
              <CheckIcon className="size-3.5 text-cleared" aria-hidden />
            ) : (
              <CopyIcon className="size-3.5" aria-hidden />
            )}
          </button>
        )}
      </span>
    </div>
  )
}

export const TransferForm = ({
  chargeId,
  amountLabel,
  payee,
}: {
  chargeId: string
  amountLabel: string
  payee: ResolvedPayee
}) => {
  const t = useTranslations("portal.tenant.pay")
  const router = useRouter()
  const [pending, start] = useTransition()
  const [receipt, setReceipt] = useState<{ blob: Blob; url: string } | null>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const lines: PayeeLine[] = [
    payee.bankName ? { label: t("bank"), value: payee.bankName } : null,
    payee.accountName ? { label: t("accountName"), value: payee.accountName } : null,
    payee.accountNumber ? { label: t("accountNumber"), value: payee.accountNumber, copyable: true } : null,
    payee.iban ? { label: t("iban"), value: payee.iban, copyable: true } : null,
  ].filter((l): l is PayeeLine => l !== null)

  const onPick = (files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    if (file.size > MAX_SOURCE_BYTES) {
      toast.error(t("receiptTooLarge"))
      return
    }
    start(async () => {
      try {
        const blob = await compressReceipt(file)
        setReceipt((prev) => {
          if (prev) URL.revokeObjectURL(prev.url)
          return { blob, url: URL.createObjectURL(blob) }
        })
      } catch {
        toast.error(t("receiptFailed"))
      }
    })
  }

  const clearReceipt = () =>
    setReceipt((prev) => {
      if (prev) URL.revokeObjectURL(prev.url)
      return null
    })

  const messageFor = (m: SubmitTransferState["message"]): string => t(`errors.${m ?? "server"}`)

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!receipt) {
      toast.error(t("errors.receiptRequired"))
      return
    }
    const form = event.currentTarget
    const data = new FormData(form)
    data.set("charge_id", chargeId)
    data.append("receipt", receipt.blob, "receipt.jpg")

    start(async () => {
      const result = await submitTransfer({ ok: false }, data)
      if (!result.ok) {
        toast.error(messageFor(result.message))
        return
      }
      toast.success(t("submitted"))
      clearReceipt()
      form.reset()
      router.push("/portal/pay")
      router.refresh()
    })
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files)
          e.target.value = ""
        }}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files)
          e.target.value = ""
        }}
      />

      <div className="rounded-card bg-card p-6 text-card-foreground max-sm:p-5">
        <div className="flex items-baseline justify-between pb-2">
          <span className="text-sm text-muted-foreground">{t("amountDue")}</span>
          <span className="numeric text-base font-semibold text-foreground">{amountLabel}</span>
        </div>
        <p className="pb-1 text-xs font-medium text-foreground">
          {payee.payeeKind === "owner" ? t("payTo.owner") : t("payTo.org")}
        </p>
        <div className="divide-y divide-hairline">
          {lines.map((line) => (
            <CopyRow key={line.label} line={line} />
          ))}
        </div>
        <p className="pt-2 text-xs text-muted-foreground">{t("instructions")}</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reference">{t("referenceLabel")}</Label>
        <Input
          id="reference"
          name="reference"
          inputSize="xl"
          dir="ltr"
          maxLength={140}
          autoComplete="off"
          placeholder={t("referencePlaceholder")}
        />
        <p className="text-xs text-muted-foreground">{t("referenceHint")}</p>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">{t("receiptLabel")}</span>
        {receipt ? (
          <div className="relative w-full overflow-hidden rounded-md bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={receipt.url} alt="" className="max-h-64 w-full object-contain" />
            <button
              type="button"
              onClick={clearReceipt}
              aria-label={t("receiptRemove")}
              className="absolute end-1 top-1 grid size-7 place-items-center rounded-full bg-background/85 text-foreground pointer-coarse:size-11"
            >
              <XIcon className="size-4" aria-hidden />
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => cameraRef.current?.click()} disabled={pending}>
              <CameraIcon aria-hidden />
              {t("receiptCamera")}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={pending}>
              <ImagePlusIcon aria-hidden />
              {t("receiptUpload")}
            </Button>
          </div>
        )}
        <p className="text-xs text-muted-foreground">{t("receiptHint")}</p>
      </div>

      <Button type="submit" size="xl" disabled={pending || !receipt}>
        {pending && <Loader2Icon className="animate-spin" aria-hidden />}
        {pending ? t("submitting") : t("submit")}
      </Button>
    </form>
  )
}
