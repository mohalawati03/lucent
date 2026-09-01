"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { DropdownMenuItem } from "@/components/ui/dropdown"

import { restoreBuilding, softDeleteBuilding } from "./actions"

/**
 * Delete is a soft delete behind Undo, not an "are you sure" dialog (§8.16):
 * faster for the confident user, safer for the nervous one. The toast holds the
 * restore for ten seconds; the row is stamped, never removed (§7).
 */
export const DeleteBuilding = ({
  id,
  redirectTo,
  asMenuItem = false,
}: {
  id: string
  redirectTo?: string
  /** Render as a row in the record page actions menu rather than a button. */
  asMenuItem?: boolean
}) => {
  const t = useTranslations("property.buildings")
  const router = useRouter()
  const [pending, start] = useTransition()

  const onDelete = () =>
    start(async () => {
      const result = await softDeleteBuilding(id)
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
              const undo = await restoreBuilding(id)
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
