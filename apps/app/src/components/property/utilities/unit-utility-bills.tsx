import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { PlusIcon } from "lucide-react"

import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { Button } from "@/components/ui/button"
import type { Locale } from "@/i18n/config"
import { createServerSupabase } from "@/lib/supabase/server"

import { UtilityBillsTable, type UtilityBillRow } from "./utility-bills-table"

/**
 * The unit page's "Utilities" section (§8.7, seam A). Step 2 left this an honest
 * deferred placeholder; it now shows this unit's real bills and an add
 * affordance. Staff-visible: reading and recording a bill is data entry (§2).
 * The tenant sees the same bills through the portal under its own period-overlap
 * policy (0006), which this office read does not touch.
 */
export const UnitUtilityBills = async ({
  unitId,
  locale,
  canWrite,
  canManage,
}: {
  unitId: string
  locale: Locale
  canWrite: boolean
  canManage: boolean
}) => {
  const t = await getTranslations("property.utilities")
  const supabase = await createServerSupabase()

  const { data, error } = await supabase
    .from("utility_bills")
    .select(
      "id, type, period_start, period_end, previous_reading, current_reading, amount_baisa, due_date, status, responsible"
    )
    .eq("unit_id", unitId)
    .is("deleted_at", null)
    .order("period_end", { ascending: false })
    .limit(24)

  if (error) console.error("[utilities:unit]", error.message)
  const bills = (data ?? []) as UtilityBillRow[]

  const addHref = `/utilities/new?unit=${unitId}`

  const add = canWrite ? (
    <Button asChild size="sm" variant="outline" className="print:hidden">
      <Link href={addHref}>
        <PlusIcon aria-hidden />
        {t("add")}
      </Link>
    </Button>
  ) : undefined

  /* The bills table is already a PLANE (surface="plane"), so it is not wrapped
     in a card — that would be a card inside a card. An empty section is, because
     a sentence alone on the warm canvas has no surface to sit on. */
  if (bills.length === 0) {
    return (
      <RecordCard as="section">
        <RecordCardHeader title={t("unitSectionTitle")} action={add} />
        <p className="text-sm text-muted-foreground">{t("unitEmpty")}</p>
      </RecordCard>
    )
  }

  return (
    <section className="flex flex-col gap-3">
      {add && <div className="flex justify-end">{add}</div>}
      <UtilityBillsTable
        rows={bills}
        locale={locale}
        canWrite={canWrite}
        canManage={canManage}
      />
    </section>
  )
}
