import { useTranslations } from "next-intl"

import { PortalTableSkeleton } from "@/components/portal/tenant/list-skeleton"
import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"

/**
 * The payment history mid-load (note 68): the header band at its real height,
 * then the register's own table — the column names are known and stay words,
 * only the cells pulse, and the columns hide at exactly the breakpoints the
 * arriving table hides them at, so nothing re-lays out when the rows land.
 *
 * No title bar: the chrome prints "Payments" at 32px above this page and the
 * page's own <h1> is off screen. Sync, like every loading.tsx here.
 */
export default function Loading() {
  const t = useTranslations("portal.tenant")

  return (
    <div className="flex w-full flex-col">
      <PageHeaderSkeleton withTitle={false} withAction={false} />

      <PortalTableSkeleton
        label={t("payments.title")}
        minWidth="38rem"
        rows={6}
        columns={[
          { label: t("payments.cols.receipt"), bar: "w-24" },
          { label: t("payments.cols.date"), className: "max-md:hidden", bar: "w-20" },
          { label: t("payments.cols.method"), className: "max-md:hidden", bar: "w-20" },
          {
            label: t("payments.cols.amount"),
            money: true,
            className: "max-sm:hidden",
            bar: "w-20",
          },
          {
            label: t("payments.cols.reference"),
            className: "max-lg:hidden",
            bar: "w-16",
          },
          { ariaLabel: t("payments.receipt"), className: "w-px", bar: "w-16" },
        ]}
      />
    </div>
  )
}
