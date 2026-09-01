import { useTranslations } from "next-intl"

import { ReportTableSkeleton } from "@/components/shared/route-skeletons"

/**
 * The cheque register report mid-load (notes 54/68). Without this file the
 * route inherits the reports landing's fallback — summary band and picker grid
 * — and a picker flashed in and vanished where a filter bar and a dense table
 * were about to be; the summary route makes the same move for the same reason.
 *
 * The report's NAME and DESCRIPTION are real: the reader just clicked the hub
 * card carrying both, so only the exports, the filters, the key figures and
 * the rows pulse. SYNCHRONOUS, deliberately — see the note in
 * tenants/loading.tsx.
 */
export default function Loading() {
  const t = useTranslations("property.reports.hub")
  return (
    <ReportTableSkeleton
      title={t("chequeRegister.title")}
      description={t("chequeRegister.body")}
      columns={7}
    />
  )
}
