"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

import { restoreExpense, softDeleteExpense } from "./actions"

/** Soft delete behind an Undo toast (§8.16, §7). Manager and up only. */
export const DeleteExpense = ({
  id,
  redirectTo,
}: {
  id: string
  redirectTo?: string
}) => {
  const t = useTranslations("property.expenses")
  const router = useRouter()
  const [pending, start] = useTransition()

  const onDelete = () =>
    start(async () => {
      const result = await softDeleteExpense(id)
      if (!result.ok) {
        toast.error(t("deleteFailed"))
        return
      }
      if (redirectTo) router.push(redirectTo)
      else router.refresh()
      toast.success(t("deletedToast"), {
        duration: 10_000,
        action: {
          label: t("undo"),
          onClick: () =>
            start(async () => {
              const undo = await restoreExpense(id)
              if (undo.ok) {
                toast.success(t("restoredToast"))
                router.refresh()
              } else toast.error(t("deleteFailed"))
            }),
        },
      })
    })

  return (
    <Button type="button" variant="destructive" onClick={onDelete} disabled={pending}>
      <Trash2Icon aria-hidden />
      {t("delete")}
    </Button>
  )
}
