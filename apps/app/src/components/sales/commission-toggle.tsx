"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

import { setCommissionStatus } from "./buyer-actions"

/** A manager marks a commission share collected, or puts it back to pending. */
export const CommissionToggle = ({ id, collected }: { id: string; collected: boolean }) => {
  const t = useTranslations("sales.commissions")
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await setCommissionStatus(id, !collected)
          if (result.ok) {
            toast.success(collected ? t("reopened") : t("collectedToast"))
            router.refresh()
          } else toast.error(t("failed"))
        })
      }
    >
      {collected ? t("markPending") : t("markCollected")}
    </Button>
  )
}
