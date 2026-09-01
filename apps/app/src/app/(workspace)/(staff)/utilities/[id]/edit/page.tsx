import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { updateUtilityBill } from "@/components/property/utilities/actions"
import {
  UtilityBillForm,
  type UtilityBillDefaults,
} from "@/components/property/utilities/utility-bill-form"
import { PageHeader } from "@/components/shared/page-header"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { baisaToOmrInput } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

const asString = (value: unknown) => (value == null ? "" : String(value))

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.utilities")
  return { title: t("editTitle") }
}

type BillJoined = {
  id: string
  unit_id: string
  type: string
  period_start: string
  period_end: string
  previous_reading: number | string | null
  current_reading: number | string | null
  amount_baisa: number | string
  tax_baisa: number | string
  due_date: string | null
  status: string
  responsible: string
  bill_number: string | null
  units: { unit_number: string } | null
}

export default async function EditUtilityBillPage({ params }: Params) {
  const { id } = await params
  await requireProductRole("property", "staff")
  const org = await getOrgContext()

  const supabase = await createServerSupabase()
  const [baseRes, internalRes] = await Promise.all([
    supabase
      .from("utility_bills")
      .select(
        "id, unit_id, type, period_start, period_end, previous_reading, current_reading, amount_baisa, tax_baisa, due_date, status, responsible, bill_number, units(unit_number)"
      )
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle(),
    // notes is withheld from the base-table select grant, so it is read back
    // through the staff-gated internal view (0006, R5-3 sweep).
    supabase.from("utility_bills_internal").select("notes").eq("id", id).maybeSingle(),
  ])

  const base = baseRes.data as unknown as BillJoined | null
  if (!base) notFound()
  if (org?.isReadOnly) redirect(`/units/${base.unit_id}`)

  const internal = (internalRes.data ?? {}) as { notes?: string | null }
  const t = await getTranslations("property.utilities")

  const defaults: UtilityBillDefaults = {
    unit_id: base.unit_id,
    type: asString(base.type) || "electricity",
    period_start: asString(base.period_start),
    period_end: asString(base.period_end),
    previous_reading: asString(base.previous_reading),
    current_reading: asString(base.current_reading),
    amount_omr: baisaToOmrInput(base.amount_baisa as number),
    tax_omr: Number(base.tax_baisa) ? baisaToOmrInput(base.tax_baisa as number) : "",
    due_date: asString(base.due_date),
    status: asString(base.status) || "unpaid",
    responsible: asString(base.responsible) || "tenant",
    bill_number: asString(base.bill_number),
    notes: asString(internal.notes),
  }

  const unitLabel = base.units?.unit_number ?? "–"

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("editTitle")} description={unitLabel} />
      <UtilityBillForm
        action={updateUtilityBill.bind(null, id)}
        mode="edit"
        lockedUnit={{ id: base.unit_id, label: unitLabel }}
        defaults={defaults}
        returnTo={`/units/${base.unit_id}`}
      />
    </div>
  )
}
