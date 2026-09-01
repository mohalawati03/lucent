"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

import { restoreUtilityBill, softDeleteUtilityBill } from "./actions"

/** Soft delete behind an Undo toast (§8.16, §7). Manager and up only: the staff
 *  update policy pins deleted_at null on both sides (0006). */
export const DeleteUtilityBill = ({ id }: { id: string }) => {
  const t = useTranslations("property.utilities")
  const router = useRouter()
  const [pending, start] = useTransition()

  const onDelete = () =>
    start(async () => {
      const result = await softDeleteUtilityBill(id)
      if (!result.ok) {
        toast.error(t("deleteFailed"))
        return
      }
      router.refresh()
      toast.success(t("deletedToast"), {
        duration: 10_000,
        action: {
          label: t("undo"),
          onClick: () =>
            start(async () => {
              const undo = await restoreUtilityBill(id)
              if (undo.ok) {
                toast.success(t("restoredToast"))
                router.refresh()
              } else toast.error(t("deleteFailed"))
            }),
        },
      })
    })

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={onDelete}
      disabled={pending}
      title={t("delete")}
      // Destructive colour is a warning, not a decoration (Phase 5): a red
      // trash can on every row made the whole list shout. The icon rests
      // muted and only goes red — over a destructive wash — under the cursor
      // or keyboard focus, when deleting is actually being considered.
      className="hover:bg-destructive/10 focus-visible:bg-destructive/10"
    >
      <Trash2Icon
        className="text-muted-foreground transition-colors group-hover/button:text-destructive-ink group-focus-visible/button:text-destructive-ink"
        aria-hidden
      />
      <span className="sr-only">{t("delete")}</span>
    </Button>
  )
}
