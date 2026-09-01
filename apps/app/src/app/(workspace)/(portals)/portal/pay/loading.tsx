import { useTranslations } from "next-intl"

import { PortalTableSkeleton } from "@/components/portal/tenant/list-skeleton"
import { PageHeaderSkeleton } from "@/components/shared/route-skeletons"

/**
 * The pay surface mid-load (note 68). It draws the INDEX state — the header
 * band, the "choose a charge" heading (a known string) and the table of
 * payable charges — because which state the page resolves to (index vs. one
 * selected charge) depends on the query and the data, and the index is both
 * the common entry and the shape the submit view grows out of.
 *
 * No title bar; the chrome prints "Pay rent" at 32px over every state of this
 * route. Sync, like every loading.tsx here; breathing pulse under the global
 * reduced-motion kill-switch.
 */
export default function Loading() {
  const t = useTranslations("portal.tenant.pay")

  return (
    <div className="flex w-full flex-col">
      <PageHeaderSkeleton withTitle={false} withAction={false} />

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium text-foreground">{t("chooseTitle")}</h2>
        <PortalTableSkeleton
          label={t("chooseTitle")}
          minWidth="26rem"
          rows={3}
          columns={[
            { label: t("cols.due"), bar: "w-20" },
            { label: t("cols.amount"), money: true, bar: "w-20" },
            { label: t("cols.status"), bar: "w-16" },
          ]}
        />
      </section>
    </div>
  )
}
