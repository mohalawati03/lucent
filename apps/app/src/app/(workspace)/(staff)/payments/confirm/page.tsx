import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { ConfirmQueue, type QueueItem } from "@/components/property/payments/confirm/confirm-queue"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { displayName, formatDate, formatMoney } from "@/lib/format"
import { signTransferReceipts } from "@/lib/storage/transfer-receipts"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.payments.confirm")
  return { title: t("title") }
}

type Row = {
  id: string
  amount_baisa: number | string
  reference: string | null
  submitted_at: string
  payee_kind: string
  receipt_image_key: string | null
  tenants: { name_en: string | null; name_ar: string | null } | null
  rent_charges: { due_date: string } | null
  contracts: {
    units: {
      unit_number: string
      buildings: { name_en: string | null; name_ar: string | null } | null
    } | null
  } | null
}

/**
 * The office confirmation queue (§8.5.1). Staff+ (matching record_payment's floor;
 * a self-managing landlord is an org owner and confirms here through the workspace,
 * which is why the landlord portal stays read-only). Reads every PENDING submission
 * of the office under RLS (payment_submissions_staff_select), mints a short-lived
 * signed URL for each receipt image, and hands the queue to the client card, where
 * confirming applies the money through the definer RPC and rejecting records a
 * reason. The charge due-date resolves only for managers (staff hold no read on
 * rent_charges after 0011), so it is shown when available and omitted otherwise.
 */
export default async function ConfirmTransfersPage() {
  await requireProductRole("property", "staff")
  const [locale, t] = await Promise.all([
    resolveLocale(),
    getTranslations("property.payments.confirm"),
  ])

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("payment_submissions")
    .select(
      "id, amount_baisa, reference, submitted_at, payee_kind, receipt_image_key, " +
        "tenants(name_en, name_ar), rent_charges(due_date), " +
        "contracts(units(unit_number, buildings(name_en, name_ar)))"
    )
    .eq("status", "pending")
    .is("deleted_at", null)
    .order("submitted_at", { ascending: true })

  if (error) console.error("[payments:confirm]", error.message)
  const rows = (data ?? []) as unknown as Row[]

  const receiptUrls = await signTransferReceipts(rows.map((r) => r.receipt_image_key))

  const items: QueueItem[] = rows.map((r) => {
    const unit = r.contracts?.units
    const building = unit?.buildings
    const unitLabel = unit
      ? `${displayName(building?.name_en, building?.name_ar, locale)} · ${unit.unit_number}`.trim()
      : t("unitUnknown")
    return {
      id: r.id,
      amountLabel: formatMoney(r.amount_baisa, locale),
      reference: r.reference,
      submittedLabel: formatDate(r.submitted_at, locale),
      tenantName: displayName(r.tenants?.name_en, r.tenants?.name_ar, locale) || t("tenantUnknown"),
      unitLabel,
      chargeDueLabel: r.rent_charges?.due_date
        ? t("dueOn", { date: formatDate(r.rent_charges.due_date, locale) })
        : null,
      payeeLabel: r.payee_kind === "owner" ? t("payeeOwner") : t("payeeOrg"),
      receiptUrl: r.receipt_image_key ? receiptUrls.get(r.receipt_image_key) ?? null : null,
    }
  })

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-5">
      <PageHeader title={t("title")} description={t("subtitle")} />
      {items.length === 0 ? (
        <EmptyState title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        <ConfirmQueue items={items} />
      )}
    </section>
  )
}
