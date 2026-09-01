"use client"

import { useTransition } from "react"
import { DownloadIcon, Loader2Icon } from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { downloadXlsx } from "@/components/property/download"
import { exportEntity } from "@/lib/export/actions"
import type { ExportEntity, ExportView } from "@/lib/export/entities"
import { cn } from "@/lib/utils"

/**
 * The Excel export control every list view drops in (§8.10). Render it only for
 * manager+, staff hold no export (§2), the caller decides visibility and the
 * server action enforces the role again underneath. The work happens on the
 * server; this only asks for the bytes and hands them to the browser.
 */
export const ExportButton = ({
  entity,
  view,
  label,
  variant = "outline",
  size = "sm",
  className,
}: {
  entity: ExportEntity
  /** The list's current filter/sort, so the file matches what is on screen. */
  view?: ExportView
  label?: string
  variant?: "outline" | "secondary" | "ghost"
  size?: "sm" | "default"
  /** Surface adjustments a call site owes its ground (e.g. a lift on a card). */
  className?: string
}) => {
  const t = useTranslations("property.export")
  const [pending, startTransition] = useTransition()

  const run = () =>
    startTransition(async () => {
      try {
        const file = await exportEntity(entity, view)
        downloadXlsx(file.fileName, file.base64)
      } catch {
        toast.error(t("failed"))
      }
    })

  return (
    <Button
      variant={variant}
      size={size}
      onClick={run}
      disabled={pending}
      /* FLAT IS NOW THE DEFAULT DRESS (founder note 16b: no shadows on the
         table pages, and this pill is the one sitting in the header of every
         one of them, beside the flat toolbar controls and above the flat table
         plane). It carried a two-part `rgb(0 0 0 / 0.04)` lift, restated for
         dark — a hardcoded black, so it was the same grey smudge for every
         branded office in both palettes, which the colour law does not allow
         for decoration. Button's own `outline` variant already gives the pill
         the runtime --card fill on the --canvas ground, and that is what
         separates it from the page now. The caller's className still lands
         last, so a surface that genuinely owes the pill an edge can say so. */
      className={cn("shadow-none", className)}
    >
      {pending ? (
        <Loader2Icon aria-hidden className="animate-spin" />
      ) : (
        <DownloadIcon aria-hidden />
      )}
      {label ?? (pending ? t("preparing") : t("exportExcel"))}
    </Button>
  )
}
