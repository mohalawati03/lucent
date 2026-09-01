import { useTranslations } from "next-intl"

import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"
import { TableSkeleton } from "@/components/shared/table-skeleton"
import { TableHead } from "@/components/ui/table"

/**
 * The landlord's shared documents mid-load (note 68): the collection page's own
 * band — a title-less header holding the pill row's height, exactly as the live
 * page's `titleHidden` header does — then the register at its real widths, its
 * real column names and its real surface, so no row moves when the data lands.
 *
 * Sync; aria-hidden inside the skeleton primitives; breathing pulse under the
 * global reduced-motion kill-switch.
 */
export default function Loading() {
  const t = useTranslations("portal.owner")

  const columns = [
    { bar: "w-48" },
    { width: "9rem", bar: "w-20", align: "end" as const },
    { width: "8rem", bar: "w-16", align: "end" as const },
  ]

  return (
    <div className="flex w-full flex-col">
      <PageHeaderSkeleton withTitle={false} withAction={false} />

      <TableSkeleton
        className="min-w-0"
        surface="plane"
        columns={columns}
        rows={4}
        label={t("documents.title")}
        heads={
          <>
            <TableHead>{t("documents.cols.document")}</TableHead>
            <TableHead numeric className="md:w-36 max-sm:hidden">
              {t("documents.cols.uploaded")}
            </TableHead>
            <TableHead align="end" className="w-16 sm:w-32">
              <span className="sr-only">{t("documents.download")}</span>
            </TableHead>
          </>
        }
      />
    </div>
  )
}
