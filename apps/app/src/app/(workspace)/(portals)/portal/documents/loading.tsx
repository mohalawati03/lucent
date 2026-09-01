import { useTranslations } from "next-intl"

import { PortalTableSkeleton } from "@/components/portal/tenant/list-skeleton"
import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"

/**
 * The shared documents mid-load (note 68): the header band at its real height,
 * then the file table — real column names over pulsing cells, at the arriving
 * table's own widths and breakpoints. No title bar; the chrome prints
 * "Documents" at 32px above the page. Sync, like every loading.tsx here.
 */
export default function Loading() {
  const t = useTranslations("portal.tenant")

  return (
    <div className="flex w-full flex-col">
      <PageHeaderSkeleton withTitle={false} withAction={false} />

      <PortalTableSkeleton
        label={t("documents.title")}
        minWidth="34rem"
        rows={5}
        columns={[
          { label: t("documents.cols.file"), bar: "w-40" },
          {
            label: t("documents.cols.category"),
            className: "max-md:hidden",
            bar: "w-20",
          },
          { label: t("documents.cols.added"), className: "max-md:hidden", bar: "w-20" },
          { ariaLabel: t("documents.download"), className: "w-px", bar: "w-16" },
        ]}
      />
    </div>
  )
}
