"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { Dialog } from "radix-ui"
import { BanIcon } from "lucide-react"
import { toast } from "sonner"

import { Button, buttonVariants } from "@/components/ui/button"
import { dialogContentVariants, overlayScrimClass } from "@/components/shared/overlay"
import { cn } from "@/lib/utils"
import { submitBounce } from "@/lib/cheques/actions"

import { BounceForm, type BounceMode } from "./bounce-form"

type Props = {
  id: string
  mode: BounceMode
  defaultAmountOmr: string
  defaultBankName?: string
  defaultAccountName?: string
  /** Optional custom trigger label; defaults to "Bounce" / "Record replacement". */
  triggerLabel?: string
  triggerVariant?: "default" | "outline" | "destructive" | "ghost"
  triggerSize?: "sm" | "default"
}

/**
 * The bounce/replace flow behind a modal (§8.2). Opened from a cheque row or its
 * detail page; on success it closes, refreshes the route so the new status and
 * the replacement cheque appear, and toasts what happened. Manager+ only, so the
 * trigger is only ever placed in a manager-gated tree.
 */
export const BounceDialog = ({
  id,
  mode,
  defaultAmountOmr,
  defaultBankName,
  defaultAccountName,
  triggerLabel,
  triggerVariant = mode === "replace" ? "outline" : "destructive",
  triggerSize = "sm",
}: Props) => {
  const t = useTranslations("property.cheques.bounce")
  const router = useRouter()
  const [open, setOpen] = useState(false)

  const action = submitBounce.bind(null, id)

  const onDone = (newId?: string) => {
    setOpen(false)
    router.refresh()
    toast.success(newId ? t("replacedToast") : t("bouncedToast"))
  }

  const label = triggerLabel ?? (mode === "replace" ? t("triggerReplace") : t("triggerBounce"))

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        className={cn(buttonVariants({ variant: triggerVariant, size: triggerSize }))}
      >
        <BanIcon aria-hidden />
        {label}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayScrimClass} />
        {/* Shared overlay positioning (phase 2): near-fullscreen below sm, the
            same centred max-w-lg card from sm up. */}
        <Dialog.Content
          className={dialogContentVariants()}
          aria-describedby={undefined}
        >
          <div className="flex flex-col gap-1">
            <Dialog.Title className="text-base font-semibold">
              {mode === "replace" ? t("titleReplace") : t("title")}
            </Dialog.Title>
            <Dialog.Description className="text-sm text-muted-foreground">
              {mode === "replace" ? t("subtitleReplace") : t("subtitle")}
            </Dialog.Description>
          </div>
          <BounceForm
            action={action}
            mode={mode}
            defaultAmountOmr={defaultAmountOmr}
            defaultBankName={defaultBankName}
            defaultAccountName={defaultAccountName}
            onDone={onDone}
            onCancel={() => setOpen(false)}
          />
          <Dialog.Close asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("close")}
              className="absolute end-2 top-2"
            >
              <span aria-hidden>×</span>
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
