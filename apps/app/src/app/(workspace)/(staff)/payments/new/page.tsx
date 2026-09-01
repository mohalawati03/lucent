import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"

import {
  PaymentForm,
  type ChargeOption,
  type ContractOption,
} from "@/components/property/payments/payment-form"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { displayName, formatDate, formatMoney } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("property.payments")
  return { title: t("recordTitle") }
}

type ContractRow = {
  id: string
  contract_number: string
  rent_baisa: number
  status: string
  unit_id: string
  units: {
    unit_number: string
    buildings: { name_en: string; name_ar: string | null } | null
  } | null
  tenants: { name_en: string; name_ar: string | null } | null
}

type ChargeRow = {
  id: string
  due_date: string
  period_start: string
  period_end: string
  amount_baisa: number
  amount_paid_baisa: number
  status: string
}

const CONTRACT_SELECT =
  "id, contract_number, rent_baisa, status, unit_id, units(unit_number, buildings(name_en, name_ar)), tenants(name_en, name_ar)"

// Charges a payment can still settle: everything but fully paid and waived.
const OPEN_CHARGE_STATUS = ["upcoming", "due", "overdue", "partially_paid"]
// Contracts money is still expected against.
const LIVE_CONTRACT_STATUS = ["active", "expiring"]

export default async function NewPaymentPage({
  searchParams,
}: {
  searchParams: Promise<{ contract?: string; unit?: string; charge?: string }>
}) {
  const user = await requireProductRole("property", "staff")
  const [org, locale, params] = await Promise.all([
    getOrgContext(),
    resolveLocale(),
    searchParams,
  ])
  if (org?.isReadOnly) redirect("/payments")

  const t = await getTranslations("property.payments")
  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const isManager = hasProductRole(user, "property", "manager")

  const supabase = await createServerSupabase()

  const contractLabel = (c: ContractRow): string => {
    const unit = c.units
    const building = unit?.buildings ? pick(unit.buildings.name_en, unit.buildings.name_ar) : ""
    const tenant = c.tenants ? displayName(c.tenants.name_en, c.tenants.name_ar, locale) : ""
    const parts = [c.contract_number]
    if (unit) parts.push(building ? `${unit.unit_number} · ${building}` : unit.unit_number)
    if (tenant) parts.push(tenant)
    return parts.join(" · ")
  }

  // Resolve the fixed contract: from ?contract directly, or the live contract on
  // ?unit (the unit page's record-payment affordance, §8.4.2).
  let lockedContract: ContractOption | undefined
  let defaultAmountBaisa: number | null = null
  let contractIdForCharges: string | null = null

  if (params.contract) {
    const { data } = await supabase
      .from("contracts")
      .select(CONTRACT_SELECT)
      .eq("id", params.contract)
      .is("deleted_at", null)
      .maybeSingle()
    const c = data as unknown as ContractRow | null
    if (c) {
      lockedContract = { id: c.id, label: contractLabel(c) }
      defaultAmountBaisa = Number(c.rent_baisa)
      contractIdForCharges = c.id
    }
  } else if (params.unit) {
    const { data } = await supabase
      .from("contracts")
      .select(CONTRACT_SELECT)
      .eq("unit_id", params.unit)
      .in("status", LIVE_CONTRACT_STATUS)
      .is("deleted_at", null)
      .order("start_date", { ascending: false })
      .limit(1)
      .maybeSingle()
    const c = data as unknown as ContractRow | null
    if (c) {
      lockedContract = { id: c.id, label: contractLabel(c) }
      defaultAmountBaisa = Number(c.rent_baisa)
      contractIdForCharges = c.id
    }
  }

  // Charges to apply against, manager-only (staff hold no SELECT on rent_charges,
  // §2/0011): the selector prefills the amount with each charge's outstanding.
  let charges: ChargeOption[] = []
  if (isManager && contractIdForCharges) {
    const { data } = await supabase
      .from("rent_charges")
      .select("id, due_date, period_start, period_end, amount_baisa, amount_paid_baisa, status")
      .eq("contract_id", contractIdForCharges)
      .in("status", OPEN_CHARGE_STATUS)
      .is("deleted_at", null)
      .order("due_date", { ascending: true })
    charges = ((data ?? []) as ChargeRow[]).map((c) => {
      const outstanding = Math.max(0, Number(c.amount_baisa) - Number(c.amount_paid_baisa))
      return {
        id: c.id,
        outstandingBaisa: outstanding,
        label: `${formatDate(c.due_date, locale)} · ${formatMoney(outstanding, locale)}`,
      }
    })
  }

  // No fixed contract: a quick-add. Offer the live contracts to record against.
  let contracts: ContractOption[] = []
  if (!lockedContract) {
    const { data } = await supabase
      .from("contracts")
      .select(CONTRACT_SELECT)
      .in("status", LIVE_CONTRACT_STATUS)
      .is("deleted_at", null)
      .order("contract_number", { ascending: true })
    contracts = ((data ?? []) as unknown as ContractRow[]).map((c) => ({
      id: c.id,
      label: contractLabel(c),
    }))

    if (contracts.length === 0) {
      return (
        <div className="mx-auto w-full max-w-2xl">
          <PageHeader title={t("recordTitle")} />
          <EmptyState
            title={t("noContractsTitle")}
            body={t("noContractsBody")}
            action={
              <Button asChild size="sm">
                <Link href="/contracts/new">{t("noContractsAction")}</Link>
              </Button>
            }
          />
        </div>
      )
    }
  }

  const today = new Date().toISOString().slice(0, 10)
  const cancelHref = lockedContract
    ? `/contracts/${lockedContract.id}`
    : "/payments"

  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader title={t("recordTitle")} description={t("recordSubtitle")} />
      <PaymentForm
        lockedContract={lockedContract}
        contracts={contracts}
        charges={charges}
        preselectedChargeId={params.charge ?? null}
        defaultAmountBaisa={defaultAmountBaisa}
        defaultReceivedAt={today}
        cancelHref={cancelHref}
      />
    </div>
  )
}
