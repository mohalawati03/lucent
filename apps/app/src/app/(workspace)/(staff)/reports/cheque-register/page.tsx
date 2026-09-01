import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { ReportPage } from "@/components/property/reports/report-page"

type Search = Record<string, string | string[] | undefined>

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.reports")
  return { title: t("hub.chequeRegister.title") }
}

export default function Page({ searchParams }: { searchParams: Promise<Search> }) {
  return <ReportPage reportKey="cheque-register" searchParams={searchParams} />
}
