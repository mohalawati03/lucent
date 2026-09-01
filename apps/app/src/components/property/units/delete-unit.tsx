"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { DropdownMenuItem } from "@/components/ui/dropdown"

import { restoreUnit, softDeleteUnit } from "./actions"

/** Soft delete behind an Undo toast (§8.16, §7). Manager and up only. */
export const DeleteUnit = ({
  id,
  redirectTo,
  asMenuItem = false,
}: {
  id: string
  redirectTo?: string
  /** Render as a row in the record page actions menu rather than a button. */
  asMenuItem?: boolean
}) => {
  const t = useTranslations("property.units")
  const router = useRouter()
  const [pending, start] = useTransition()

  const onDelete = () =>
    start(async () => {
      const result = await softDeleteUnit(id)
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
              const undo = await restoreUnit(id)
              if (undo.ok) {
                toast.success(t("restoredToast"))
                router.refresh()
              } else toast.error(t("deleteFailed"))
            }),
        },
      })
    })

  if (asMenuItem) {
    return (
      <DropdownMenuItem
        variant="destructive"
        disabled={pending}
        icon={<Trash2Icon aria-hidden />}
        /* preventDefault holds the menu open while the action is in flight, so
           the transition finishes on a mounted tree; the redirect that follows
           takes the whole page away anyway. */
        onSelect={(event) => {
          event.preventDefault()
          onDelete()
        }}
      >
        {t("delete")}
      </DropdownMenuItem>
    )
  }
  return (
    <Button type="button" variant="destructive" onClick={onDelete} disabled={pending}>
      <Trash2Icon aria-hidden />
      {t("delete")}
    </Button>
  )
}
