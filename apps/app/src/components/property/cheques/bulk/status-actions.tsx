"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"
import { useTranslations } from "next-intl"
import {
  BanIcon,
  CircleCheckIcon,
  LandmarkIcon,
  UndoIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  cancelCheque,
  markCleared,
  markDeposited,
  markReturned,
  restoreCheques,
} from "@/lib/cheques/actions"
import type { BulkResult, ChequeStatus } from "@/lib/cheques/schema"

import { BounceDialog } from "../bounce/bounce-dialog"

/**
 * The single-cheque status transitions (§8.16 "optimistic UI on the daily
 * actions", each an Undo toast not a confirm). Placed on a cheque row or its
 * detail page; which buttons appear follows the lifecycle (§8.2). The bounce and
 * replace steps open the shared dialog; the plain transitions run inline. Every
 * one paints the new status at once, then reconciles with the server and offers
 * Undo restoring the cheque to the exact status it held before.
 */
export const ChequeStatusActions = ({
  id,
  status,
  amountOmr,
  bankName,
  accountName,
  size = "sm",
}: {
  id: string
  status: ChequeStatus
  /** The cheque's amount in OMR, prefilled into a replacement. */
  amountOmr: string
  bankName?: string
  accountName?: string
  size?: "sm" | "default"
}) => {
  const t = useTranslations("property.cheques.actions")
  const router = useRouter()
  const [pending, start] = useTransition()

  const undo = (from: ChequeStatus) =>
    start(async () => {
      const result = await restoreCheques([{ id, status: from }])
      if (result.ok) {
        router.refresh()
        toast.success(t("restored"))
      } else {
        toast.error(t("failed"))
      }
    })

  const run = (
    action: (id: string) => Promise<BulkResult>,
    doneKey: string
  ) => {
    start(async () => {
      const result = await action(id)

      if (!result.ok) {
        toast.error(result.message === "readOnly" ? t("readOnly") : t("failed"))
        return
      }
      const row = result.rows[0]
      if (row?.outcome !== "updated") {
        router.refresh()
        toast.warning(t("notEligible"))
        return
      }
      router.refresh()
      toast.success(t(doneKey), {
        // Undo is the safety net that replaces a confirm dialog (§8.16), so give
        // it more than Sonner's 4s default to reach the mouse.
        duration: 10_000,
        action: {
          label: t("undo"),
          onClick: () => undo((row.from_status ?? "pending") as ChequeStatus),
        },
      })
    })
  }

  const bounce = (
    <BounceDialog
      id={id}
      mode="bounce"
      defaultAmountOmr={amountOmr}
      defaultBankName={bankName}
      defaultAccountName={accountName}
      triggerSize={size}
    />
  )

  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "pending" && (
        <>
          <Button
            variant="default"
            size={size}
            disabled={pending}
            onClick={() => run(markDeposited, "depositedToast")}
          >
            <LandmarkIcon aria-hidden />
            {t("deposit")}
          </Button>
          {bounce}
          <Button
            variant="outline"
            size={size}
            disabled={pending}
            onClick={() => run(markReturned, "returnedToast")}
          >
            <UndoIcon aria-hidden />
            {t("markReturned")}
          </Button>
          <Button
            variant="destructive"
            size={size}
            disabled={pending}
            onClick={() => run(cancelCheque, "cancelledToast")}
          >
            <BanIcon aria-hidden />
            {t("cancel")}
          </Button>
        </>
      )}

      {status === "deposited" && (
        <>
          <Button
            variant="default"
            size={size}
            disabled={pending}
            onClick={() => run(markCleared, "clearedToast")}
          >
            <CircleCheckIcon aria-hidden />
            {t("clear")}
          </Button>
          {bounce}
          <Button
            variant="outline"
            size={size}
            disabled={pending}
            onClick={() => run(markReturned, "returnedToast")}
          >
            <UndoIcon aria-hidden />
            {t("markReturned")}
          </Button>
        </>
      )}

      {status === "bounced" && (
        <BounceDialog
          id={id}
          mode="replace"
          defaultAmountOmr={amountOmr}
          defaultBankName={bankName}
          defaultAccountName={accountName}
          triggerSize={size}
        />
      )}
    </div>
  )
}
