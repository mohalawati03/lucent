import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { updateExpense } from "@/components/property/expenses/actions"
import { ExpenseForm, type ExpenseDefaults, type ExpenseUnit } from "@/components/property/expenses/expense-form"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { baisaToOmrInput } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

const asString = (value: unknown) => (value == null ? "" : String(value))

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.expenses")
  return { title: t("editTitle") }
}

export default async function EditExpensePage({ params }: Params) {
  const { id } = await params
  await requireProductRole("property", "manager")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  if (org?.isReadOnly) redirect(`/expenses/${id}`)

  const t = await getTranslations("property.expenses")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const supabase = await createServerSupabase()

  const [expenseRes, buildingsRes, unitsRes] = await Promise.all([
    supabase
      .from("expenses")
      .select(
        "id, building_id, unit_id, category, amount_baisa, tax_baisa, expense_date, vendor, invoice_number, billable_to_owner, recurrence, recurs_until, recurrence_parent_id, notes"
      )
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase.from("buildings").select("id, name_en, name_ar").is("deleted_at", null),
    supabase.from("units").select("id, building_id, unit_number").is("deleted_at", null),
  ])

  const expense = expenseRes.data as Record<string, unknown> | null
  if (!expense) notFound()

  const invoiceRes = await supabase
    .from("documents")
    .select("file_name")
    .eq("entity_type", "expense")
    .eq("entity_id", id)
    .eq("category", "invoice")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  const currentInvoiceName = (invoiceRes.data as { file_name: string } | null)?.file_name ?? null

  const buildings = (
    (buildingsRes.data ?? []) as { id: string; name_en: string; name_ar: string | null }[]
  ).map((b) => ({ id: b.id, name: pick(b.name_en, b.name_ar) }))
  buildings.sort((a, b) => a.name.localeCompare(b.name))

  const units: ExpenseUnit[] = (
    (unitsRes.data ?? []) as { id: string; building_id: string; unit_number: string }[]
  ).map((u) => ({ id: u.id, building_id: u.building_id, label: u.unit_number }))

  const defaults: ExpenseDefaults = {
    building_id: asString(expense.building_id),
    unit_id: asString(expense.unit_id),
    category: asString(expense.category) || "maintenance",
    amount_omr: baisaToOmrInput(expense.amount_baisa as number),
    tax_omr: Number(expense.tax_baisa) > 0 ? baisaToOmrInput(expense.tax_baisa as number) : "",
    expense_date: asString(expense.expense_date),
    vendor: asString(expense.vendor),
    invoice_number: asString(expense.invoice_number),
    billable_to_owner: Boolean(expense.billable_to_owner),
    recurrence: asString(expense.recurrence) || "none",
    recurs_until: asString(expense.recurs_until),
    notes: asString(expense.notes),
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("editTitle")} description={t("editSubtitle")} />
      <ExpenseForm
        action={updateExpense.bind(null, id)}
        mode="edit"
        buildings={buildings}
        units={units}
        defaults={defaults}
        currentInvoiceName={currentInvoiceName}
        isOccurrence={expense.recurrence_parent_id != null}
        cancelHref={`/expenses/${id}`}
      />
    </div>
  )
}
