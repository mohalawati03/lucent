import { useTranslations } from "next-intl"

import { PortalTableSkeleton } from "@/components/portal/tenant/list-skeleton"
import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"

/**
 * The utility bills mid-load (note 68): the header band at its real height,
 * then the bills table — real column names over pulsing cells, hiding at the
 * same breakpoints the arriving table hides them at. No title bar; the chrome
 * prints "Utilities" at 32px above the page. Sync, like every loading.tsx here.
 */
export default function Loading() {
  const t = useTranslations("portal.tenant")

  return (
    <div className="flex w-full flex-col">
      <PageHeaderSkeleton withTitle={false} withAction={false} />

      <PortalTableSkeleton
        label={t("bills.title")}
        minWidth="36rem"
        rows={5}
        columns={[
          { label: t("bills.cols.type"), bar: "w-24" },
          { label: t("bills.cols.period"), className: "max-md:hidden", bar: "w-32" },
          { label: t("bills.cols.amount"), money: true, bar: "w-20" },
          { label: t("bills.cols.status"), bar: "w-16" },
          {
            label: t("bills.cols.responsible"),
            className: "max-lg:hidden",
            bar: "w-20",
          },
        ]}
      />
    </div>
  )
}
