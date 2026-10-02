import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowLeftIcon, PaperclipIcon, PencilIcon } from "lucide-react"

import { DeleteExpense } from "@/components/property/expenses/delete-expense"
import { ExpenseCategoryBadge } from "@/components/property/expenses/category-badge"
import type { ExpenseCategory } from "@/components/property/expenses/schema"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { formatDate, formatMoney } from "@/lib/format"
import { signDocument } from "@/lib/storage/documents"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

type Expense = {
  id: string
  expense_date: string
  category: ExpenseCategory
  building_id: string
  unit_id: string | null
  amount_baisa: number
  tax_baisa: number
  vendor: string | null
  invoice_number: string | null
  billable_to_owner: boolean
  recurrence: string
  recurs_until: string | null
  recurrence_parent_id: string | null
  notes: string | null
}

const loadExpense = async (id: string) => {
  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("expenses")
    .select(
      "id, expense_date, category, building_id, unit_id, amount_baisa, tax_baisa, vendor, invoice_number, billable_to_owner, recurrence, recurs_until, recurrence_parent_id, notes"
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  return { supabase, expense: (data as Expense | null) ?? null }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params
  const { expense } = await loadExpense(id)
  const t = await getTranslations("property.expenses")
  return expense ? { title: t("detailTitle") } : {}
}

export default async function ExpenseDetailPage({ params }: Params) {
  const { id } = await params
  await requireProductRole("property", "manager")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  const t = await getTranslations("property.expenses")
  const tCategory = await getTranslations("property.expenses.category")
  const tRecurrence = await getTranslations("property.expenses.recurrence")

  const { supabase, expense } = await loadExpense(id)
  if (!expense) notFound()

  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const canWrite = !org?.isReadOnly

  const [buildingRes, unitRes, invoiceRes] = await Promise.all([
    supabase
      .from("buildings")
      .select("id, name_en, name_ar")
      .eq("id", expense.building_id)
      .maybeSingle(),
    expense.unit_id
      ? supabase.from("units").select("id, unit_number").eq("id", expense.unit_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("documents")
      .select("id, file_name, file_url")
      .eq("entity_type", "expense")
      .eq("entity_id", id)
      .eq("category", "invoice")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  const building = buildingRes.data as { id: string; name_en: string; name_ar: string | null } | null
  const unit = unitRes.data as { id: string; unit_number: string } | null
  const invoice = invoiceRes.data as { id: string; file_name: string; file_url: string } | null
  // The download is a short-lived signed URL (§15), minted under this manager's
  // session. Null when the store has no bytes (the demo bucket) or the object is
  // out of scope; the invoice then shows as attached with the download disabled.
  const invoiceUrl = invoice ? await signDocument(invoice.file_url) : null

  const gross = Number(expense.amount_baisa) + Number(expense.tax_baisa)

  const facts: { label: string; value: React.ReactNode }[] = [
    { label: t("cols.date"), value: formatDate(expense.expense_date, locale) },
    {
      label: t("cols.category"),
      value: <ExpenseCategoryBadge category={expense.category} label={tCategory(expense.category)} />,
    },
    {
      label: t("cols.building"),
      value: building ? (
        <Link
          href={`/buildings/${building.id}`}
          className="text-brand-ink hover:underline"
        >
          {pick(building.name_en, building.name_ar)}
        </Link>
      ) : (
        "–"
      ),
    },
    {
      label: t("cols.unit"),
      value: unit ? (
        <Link href={`/units/${unit.id}`} className="numeric text-brand-ink hover:underline">
          {unit.unit_number}
        </Link>
      ) : (
        <span className="text-muted-foreground">{t("buildingLevel")}</span>
      ),
    },
    { label: t("cols.vendor"), value: expense.vendor || "–" },
    {
      label: t("cols.invoiceNumber"),
      value: expense.invoice_number ? (
        <span className="numeric" dir="ltr">
          {expense.invoice_number}
        </span>
      ) : (
        "–"
      ),
    },
    { label: t("amountLabel"), value: formatMoney(expense.amount_baisa, locale) },
    { label: t("taxLabel"), value: formatMoney(expense.tax_baisa, locale) },
    {
      label: t("totalLabel"),
      value: <span className="font-medium">{formatMoney(gross, locale)}</span>,
    },
    // 0056: a template says how often it comes back; a repeat says where from.
    ...(expense.recurrence !== "none"
      ? [
          {
            label: t("repeatsLabel"),
            value: expense.recurs_until
              ? t("repeatsUntil", {
                  every: tRecurrence(expense.recurrence),
                  date: formatDate(expense.recurs_until, locale),
                })
              : t("repeatsOpen", { every: tRecurrence(expense.recurrence) }),
          },
        ]
      : []),
    ...(expense.recurrence_parent_id
      ? [
          {
            label: t("repeatOf"),
            value: (
              <Link
                href={`/expenses/${expense.recurrence_parent_id}`}
                className="text-brand-ink hover:underline"
              >
                {t("viewOriginal")}
              </Link>
            ),
          },
        ]
      : []),
    {
      label: t("billable"),
      value: expense.billable_to_owner ? (
        <Badge variant="cleared">{t("billableYes")}</Badge>
      ) : (
        <Badge variant="outline">{t("billableNo")}</Badge>
      ),
    },
  ]

  const actions = (
    <>
      <Button asChild variant="outline">
        <Link href="/expenses">
          <ArrowLeftIcon className="rtl:-scale-x-100" aria-hidden />
          {t("backToList")}
        </Link>
      </Button>
      {canWrite && (
        <Button asChild variant="outline">
          <Link href={`/expenses/${id}/edit`}>
            <PencilIcon aria-hidden />
            {t("edit")}
          </Link>
        </Button>
      )}
      {canWrite && <DeleteExpense id={id} redirectTo="/expenses" />}
    </>
  )

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
      <PageHeader
        title={t("detailTitle")}
        description={building ? pick(building.name_en, building.name_ar) : undefined}
        actions={actions}
      />

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
        {facts.map((f) => (
          <div key={f.label} className="flex flex-col gap-0.5">
            <dt className="label-caps text-muted-foreground">{f.label}</dt>
            <dd className="numeric text-sm">{f.value}</dd>
          </div>
        ))}
      </dl>

      {expense.billable_to_owner && (
        <p className="max-w-prose text-sm text-muted-foreground">{t("ownerStatementNote")}</p>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="heading text-base">{t("invoice")}</h2>
        {invoice ? (
          <div className="flex items-center justify-between gap-3 rounded-md bg-card px-3 py-2 text-sm">
            <span className="flex items-center gap-2">
              <PaperclipIcon className="size-4 text-muted-foreground" aria-hidden />
              <span className="truncate">{invoice.file_name}</span>
            </span>
            {invoiceUrl ? (
              <Button asChild size="sm" variant="outline">
                <a href={invoiceUrl} target="_blank" rel="noreferrer">
                  {t("downloadInvoice")}
                </a>
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">{t("downloadUnavailable")}</span>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("invoiceNone")}</p>
        )}
      </section>

      {expense.notes && (
        <section className="flex flex-col gap-2">
          <h2 className="heading text-base">{t("form.notes")}</h2>
          <p className="max-w-prose text-sm whitespace-pre-line text-muted-foreground">
            {expense.notes}
          </p>
        </section>
      )}
    </div>
  )
}
