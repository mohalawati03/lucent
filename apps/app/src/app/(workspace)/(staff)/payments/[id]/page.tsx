import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowLeftIcon } from "lucide-react"

import { PaymentMethodBadge } from "@/components/property/payments/method-badge"
import { VoidPayment } from "@/components/property/payments/void-payment"
import type { PaymentMethod } from "@/components/property/payments/schema"
import { RentStatusBadge } from "@/components/property/contracts/status-badges"
import { PrintButton } from "@/components/property/units/print-button"
import { ShareReceiptButton } from "@/components/share/share-receipt-button"
import { FieldList, type Field } from "@/components/property/field-list"
import { PdfOptionsButton } from "@/components/shared/pdf-options-button"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { displayName, formatDate, formatMoney } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

type Payment = {
  id: string
  receipt_number: string
  amount_baisa: number
  method: PaymentMethod
  reference: string | null
  received_at: string
  received_by: string | null
  rent_charge_id: string | null
  contract_id: string
  contracts: {
    id: string
    contract_number: string
    unit_id: string
    tenant_id: string
    units: {
      id: string
      unit_number: string
      buildings: { id: string; name_en: string; name_ar: string | null } | null
    } | null
    tenants: { id: string; name_en: string; name_ar: string | null } | null
  } | null
}

// notes is deliberately absent from the payments SELECT grant (0006): the office
// records a note but it is not read back on this staff-visible screen. Selecting
// it would fail the grant and the whole row would read as missing.
const SELECT =
  "id, receipt_number, amount_baisa, method, reference, received_at, received_by, rent_charge_id, contract_id, contracts(id, contract_number, unit_id, tenant_id, units(id, unit_number, buildings(id, name_en, name_ar)), tenants(id, name_en, name_ar))"

const loadPayment = async (id: string) => {
  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("payments")
    .select(SELECT)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  return { supabase, payment: (data as unknown as Payment | null) ?? null }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params
  const { payment } = await loadPayment(id)
  return payment ? { title: payment.receipt_number } : {}
}

export default async function PaymentDetailPage({ params }: Params) {
  const { id } = await params
  const user = await requireProductRole("property", "staff")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  const t = await getTranslations("property.payments")
  const tMethod = await getTranslations("property.payments.method")
  const tRent = await getTranslations("property.contracts.rentStatus")

  const { supabase, payment } = await loadPayment(id)
  if (!payment) notFound()

  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const canWrite = !org?.isReadOnly
  const isManager = hasProductRole(user, "property", "manager")

  const contract = payment.contracts
  const unit = contract?.units ?? null
  const building = unit?.buildings ?? null
  const tenant = contract?.tenants ?? null

  // The colleague who recorded it, org-wide readable (§8.12). The charge it
  // settled is manager-only (staff hold no SELECT on rent_charges, §2/0011).
  const [receiverRes, chargeRes] = await Promise.all([
    payment.received_by
      ? supabase.from("users").select("name, email").eq("id", payment.received_by).maybeSingle()
      : Promise.resolve({ data: null }),
    isManager && payment.rent_charge_id
      ? supabase
          .from("rent_charges")
          .select("id, due_date, period_start, period_end, amount_baisa, status")
          .eq("id", payment.rent_charge_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const receiver = receiverRes.data as { name: string | null; email: string | null } | null
  const charge = chargeRes.data as {
    id: string
    due_date: string
    period_start: string
    period_end: string
    amount_baisa: number
    status: string
  } | null

  const facts: Field[] = [
    { label: t("cols.amount"), value: formatMoney(payment.amount_baisa, locale), numeric: true },
    {
      label: t("cols.method"),
      value: <PaymentMethodBadge method={payment.method} label={tMethod(payment.method)} />,
    },
    { label: t("cols.date"), value: formatDate(payment.received_at, locale), numeric: true },
    {
      label: t("cols.reference"),
      value: payment.reference || "–",
      numeric: true,
      muted: !payment.reference,
    },
    {
      label: t("receivedBy"),
      value: receiver?.name || receiver?.email || "–",
      muted: !receiver,
    },
  ]

  const partyFacts: Field[] = [
    {
      label: t("cols.contract"),
      value: contract ? (
        <Link
          href={`/contracts/${contract.id}`}
          className="numeric text-brand-ink hover:underline"
        >
          {contract.contract_number}
        </Link>
      ) : (
        "–"
      ),
      numeric: true,
    },
    {
      label: t("cols.tenant"),
      value:
        tenant && contract ? (
          <Link
            href={`/tenants/${tenant.id}`}
            className="text-brand-ink hover:underline"
          >
            {displayName(tenant.name_en, tenant.name_ar, locale)}
          </Link>
        ) : (
          "–"
        ),
    },
    {
      label: t("cols.unit"),
      value: unit ? (
        <Link
          href={`/units/${unit.id}`}
          className="text-brand-ink hover:underline"
        >
          <span className="numeric">{unit.unit_number}</span>
          {building && ` · ${pick(building.name_en, building.name_ar)}`}
        </Link>
      ) : (
        "–"
      ),
      numeric: true,
    },
  ]

  // The charge this payment settled (manager-only). Shows what the payment was
  // applied to, and where the charge stands now.
  const chargeFacts: Field[] | null = charge
    ? [
        {
          label: t("charge.period"),
          value: `${formatDate(charge.period_start, locale)} ${t("charge.to")} ${formatDate(charge.period_end, locale)}`,
          numeric: true,
        },
        { label: t("charge.due"), value: formatDate(charge.due_date, locale), numeric: true },
        {
          label: t("charge.amount"),
          value: formatMoney(charge.amount_baisa, locale),
          numeric: true,
        },
        {
          label: t("charge.status"),
          value: <RentStatusBadge status={charge.status} label={tRent(charge.status)} />,
        },
      ]
    : null

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 print:max-w-none">
      <style
        dangerouslySetInnerHTML={{
          __html:
            "@media print{aside[aria-label]{display:none!important}" +
            "footer{display:none!important}" +
            "main{padding:0!important}" +
            "[role=status]{display:none!important}" +
            ".print\\:hidden{display:none!important}}",
        }}
      />

      <div>
        <header className="flex flex-wrap items-start justify-between gap-3 pb-5">
          <div className="min-w-0">
            <h1 className="heading text-xl">
              <span className="numeric">{payment.receipt_number}</span>
            </h1>
            <p className="pt-1 text-sm text-muted-foreground">{t("detailSubtitle")}</p>
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button asChild variant="outline">
              <Link href="/payments">
                <ArrowLeftIcon className="rtl:-scale-x-100" aria-hidden />
                {t("backToList")}
              </Link>
            </Button>
            <PrintButton />
            {/* The numbered PDF receipt (§8.5), served by the receipt route. A
                document the office issues, so it is readable to staff, opened in a
                new tab so this page is kept. */}
            <PdfOptionsButton
              kind="receipt"
              /* §8.5 issues the receipt in THE TENANT'S language, and the
                 route says so — but a tenant has no stored language anywhere
                 in the schema (public.tenants has no `language` column; only
                 users and organizations do), so the route's own fallback is
                 the viewer's locale and this row opens on exactly what the
                 route would have chosen. That is why the row matters here
                 more than anywhere else: it is the only place the office can
                 say "this one is for a tenant who reads Arabic" without a
                 column that does not exist. */
              defaultLang={locale}
              primary={{
                href: `/payments/${id}/receipt`,
                label: t("downloadReceipt"),
              }}
            />
            {isManager && canWrite && (
              <VoidPayment id={id} redirectTo="/payments" />
            )}
          </div>
        </header>

        <FieldList fields={facts} />

        {/* Share by WhatsApp, not an email attachment (§8.15): mint a short,
            expiring, unguessable link to a mobile view of this receipt. */}
        <div className="max-w-md pt-5 print:hidden">
          <ShareReceiptButton paymentId={id} />
        </div>
      </div>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("partyTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <FieldList fields={partyFacts} className="sm:grid-cols-1" />
          </CardContent>
        </Card>
        {chargeFacts && (
          <Card>
            <CardHeader>
              <CardTitle>{t("chargeTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <FieldList fields={chargeFacts} className="sm:grid-cols-1" />
            </CardContent>
          </Card>
        )}
      </section>

    </div>
  )
}
