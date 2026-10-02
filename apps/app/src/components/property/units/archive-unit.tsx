"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { ArchiveIcon, ArchiveRestoreIcon } from "lucide-react"
import { toast } from "sonner"

import { DropdownMenuItem } from "@/components/ui/dropdown"

import { archiveUnit, unarchiveUnit } from "./actions"

/**
 * Archive or restore a unit, from the record page's menu (0051). An archived
 * unit is one the office no longer manages day to day — sold, or its
 * management ended — kept with its whole history and billed at 100 baisa a
 * month instead of 650. When the database refuses (a live tenancy, an open
 * sale listing, a charge this month), the toast says which, so the office
 * knows what to finish first.
 */
export const ArchiveUnit = ({ id, archived }: { id: string; archived: boolean }) => {
  const t = useTranslations("property.units.archive")
  const router = useRouter()
  const [pending, start] = useTransition()

  const run = () =>
    start(async () => {
      if (archived) {
        const result = await unarchiveUnit(id)
        if (!result.ok) {
          toast.error(t("failed"))
          return
        }
        toast.success(t("restored"))
      } else {
        const result = await archiveUnit(id)
        if (!result.ok) {
          toast.error(t(`refused.${result.reason}`))
          return
        }
        toast.success(t("archived"))
      }
      router.refresh()
    })

  return (
    <DropdownMenuItem
      disabled={pending}
      icon={archived ? <ArchiveRestoreIcon aria-hidden /> : <ArchiveIcon aria-hidden />}
      onSelect={(event) => {
        event.preventDefault()
        run()
      }}
    >
      {archived ? t("restore") : t("archive")}
    </DropdownMenuItem>
  )
}
