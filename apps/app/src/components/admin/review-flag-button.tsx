"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { CheckIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

import { reviewAccountFlag } from "./actions"

/** "تمت المراجعة": one tap, and a legitimate account stops reappearing (0066). */
export function ReviewFlagButton({ orgId, flag, metric }: { orgId: string; flag: string; metric: number }) {
  const t = useTranslations("admin.review")
  const router = useRouter()
  const [pending, start] = useTransition()

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await reviewAccountFlag(orgId, flag, metric)
          if (!result.ok) {
            toast.error(t("failed"))
            return
          }
          toast.success(t("done"))
          router.refresh()
        })
      }
    >
      <CheckIcon aria-hidden />
      {t("reviewed")}
    </Button>
  )
}
