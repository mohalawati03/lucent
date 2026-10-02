import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { BanknoteIcon, RefreshCwIcon, WalletIcon, XCircleIcon } from "lucide-react"

import { ActivateContract } from "@/components/property/contracts/activate-contract"
import { DeleteContract } from "@/components/property/contracts/delete-contract"
import {
  ChequeStatusBadge,
  ContractStatusBadge,
  RentStatusBadge,
} from "@/components/property/contracts/status-badges"
import { PrintButton } from "@/components/property/units/print-button"
import { FieldList, type Field } from "@/components/property/field-list"
import { PdfOptionsButton } from "@/components/shared/pdf-options-button"
import {
  RecordCard,
  RecordCardHeader,
  RecordPage,
  RecordPanel,
  RecordTabs,
  type RecordFact,
  type RecordStat,
  type RecordTab,
} from "@/components/shared/record-page"
import { Button } from "@/components/ui/button"
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { daysUntil, displayName, formatDate, formatMoney } from "@/lib/format"
import { isShortTermFrequency } from "@/lib/contracts"
import { createServerSupabase } from "@/lib/supabase/server"
import type {
  ContractFrequency,
  ContractStatus,
} from "@/components/property/contracts/schema"

type Params = { params: Promise<{ id: string }> }
type PageProps = Params & { searchParams: Promise<{ tab?: string }> }

type Contract = {
  id: string
  contract_number: string
  start_date: string
  end_date: string
  rent_baisa: number
  payment_frequency: ContractFrequency
  term_count: number | null
  term_start_time: string | null
  term_end_time: string | null
  deposit_baisa: number
  deposit_returned_baisa: number
  deposit_returned_at: string | null
  municipality_attested: boolean
  attestation_number: string | null
  attested_at: string | null
  status: ContractStatus
  balance_baisa: number
  terminated_at: string | null
  termination_reason: string | null
  renewed_from_contract_id: string | null
  licence_number: string | null
  licence_expiry_date: string | null
  permitted_activity: string | null
  signage_rights: string | null
  fit_out_until: string | null
  unit_id: string
  tenant_id: string
  units: {
    id: string
    unit_number: string
    building_id: string
    buildings: { id: string; name_en: string; name_ar: string | null } | null
  } | null
  tenants: { id: string; name_en: string; name_ar: string | null; phone: string | null } | null
}

type RentCharge = {
  id: string
  due_date: string
  period_start: string
  period_end: string
  amount_baisa: number
  amount_paid_baisa: number
  status: string
  cheque_id: string | null
}

type Cheque = {
  id: string
  cheque_number: string
  bank_name: string | null
  amount_baisa: number
  due_date: string
  status: string
}

/** The ledger and the cheques are financial surfaces (§2), so a staff session
 *  gets one section and no strip at all — a tab bar with a single tab on it is
 *  a control that does nothing. */
const ALL_TABS = ["overview", "ledger", "cheques"] as const
type Tab = (typeof ALL_TABS)[number]

const loadContract = async (id: string) => {
  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("contracts")
    .select(
      "id, contract_number, start_date, end_date, rent_baisa, payment_frequency, term_count, term_start_time, term_end_time, deposit_baisa, deposit_returned_baisa, deposit_returned_at, municipality_attested, attestation_number, attested_at, status, balance_baisa, terminated_at, termination_reason, renewed_from_contract_id, licence_number, licence_expiry_date, permitted_activity, signage_rights, fit_out_until, unit_id, tenant_id, units(id, unit_number, building_id, buildings(id, name_en, name_ar)), tenants(id, name_en, name_ar, phone)"
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  return { supabase, contract: (data as unknown as Contract | null) ?? null }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params
  const { contract } = await loadContract(id)
  return contract ? { title: contract.contract_number } : {}
}

export default async function ContractDetailPage({ params, searchParams }: PageProps) {
  const { id } = await params
  const { tab: tabParam } = await searchParams
  const user = await requireProductRole("property", "staff")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  const t = await getTranslations("property.contracts")
  const tp = await getTranslations("property")
  const tFreq = await getTranslations("property.paymentFrequency")

  const { supabase, contract } = await loadContract(id)
  if (!contract) notFound()

  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const canWrite = !org?.isReadOnly
  const isManager = hasProductRole(user, "property", "manager")
  // §2: the ledger, cheque amounts and the balance are financial surfaces,
  // managers and owners only. Staff see the contract's own facts and its parties.
  const showFinancial = isManager
  const isDraft = contract.status === "draft"
  const isLive = contract.status === "active" || contract.status === "expiring"
  // A short stay (#9) is booked, stayed and settled; renewal is a recurring-
  // lease concept, so the affordance is hidden and a new booking is a new
  // contract. Times read back "HH:MM:SS"; the clock face is enough.
  const isShortTerm = isShortTermFrequency(contract.payment_frequency)
  const clock = (value: string | null) => (value ? value.slice(0, 5) : null)

  const [chargesRes, chequesRes] = await Promise.all([
    showFinancial
      ? supabase
          .from("rent_charges")
          .select("id, due_date, period_start, period_end, amount_baisa, amount_paid_baisa, status, cheque_id")
          .eq("contract_id", id)
          .is("deleted_at", null)
          .order("due_date", { ascending: true })
      : Promise.resolve({ data: [] as RentCharge[] }),
    showFinancial
      ? supabase
          .from("cheques")
          .select("id, cheque_number, bank_name, amount_baisa, due_date, status")
          .eq("contract_id", id)
          .is("deleted_at", null)
          .order("due_date", { ascending: true })
      : Promise.resolve({ data: [] as Cheque[] }),
  ])

  const charges = (chargesRes.data ?? []) as RentCharge[]
  const cheques = (chequesRes.data ?? []) as Cheque[]

  const unit = contract.units
  const tenant = contract.tenants
  const building = unit?.buildings ?? null
  const daysLeft = daysUntil(contract.end_date)
  const depositHeld = contract.deposit_baisa - contract.deposit_returned_baisa

  const termValue = `${formatDate(contract.start_date, locale)} ${t("to")} ${formatDate(contract.end_date, locale)}`
  const remainingValue =
    contract.status === "terminated"
      ? t("terminatedOn", { date: formatDate(contract.terminated_at, locale) })
      : daysLeft != null && daysLeft >= 0
        ? t("daysLeft", { days: daysLeft })
        : t("ended")

  const tabKeys = ALL_TABS.filter((key) => key === "overview" || showFinancial)
  const tab: Tab = (tabKeys as readonly string[]).includes(tabParam ?? "")
    ? (tabParam as Tab)
    : "overview"
  const tabHref = (key: Tab) =>
    key === "overview" ? `/contracts/${id}` : `/contracts/${id}?tab=${key}`
  const tabs: RecordTab[] = tabKeys.map((key) => ({
    key,
    label: t(`tabs.${key}`),
    href: tabHref(key),
    current: tab === key,
    count:
      key === "ledger" ? charges.length : key === "cheques" ? cheques.length : undefined,
  }))

  const facts: RecordFact[] = [
    {
      label: t("cols.unit"),
      value: unit ? (
        <Link href={`/units/${unit.id}`} className="text-brand-ink hover:underline">
          <span className="numeric">{unit.unit_number}</span>
          {building && ` · ${pick(building.name_en, building.name_ar)}`}
        </Link>
      ) : (
        "–"
      ),
    },
    {
      label: t("cols.tenant"),
      value: tenant ? (
        <Link href={`/tenants/${tenant.id}`} className="text-brand-ink hover:underline">
          {displayName(tenant.name_en, tenant.name_ar, locale)}
        </Link>
      ) : (
        "–"
      ),
    },
    { label: t("term"), value: termValue },
    {
      label: t("cols.frequency"),
      value:
        isShortTerm && contract.term_count != null
          ? `${tFreq(contract.payment_frequency)} · ${t(
              `termLength.${contract.payment_frequency}`,
              { count: contract.term_count }
            )}`
          : tFreq(contract.payment_frequency),
    },
    ...(isShortTerm && contract.term_start_time && contract.term_end_time
      ? [
          {
            label: t("hoursLabel"),
            value: `${clock(contract.term_start_time)} – ${clock(contract.term_end_time)}`,
          } satisfies RecordFact,
        ]
      : []),
  ]

  // Deposit (§8.3): held, or returned/withheld with a date once settled.
  const depositFacts: Field[] = [
    { label: t("depositHeld"), value: formatMoney(depositHeld, locale), numeric: true },
    {
      label: t("depositReturned"),
      value:
        contract.deposit_returned_baisa > 0
          ? `${formatMoney(contract.deposit_returned_baisa, locale)}${
              contract.deposit_returned_at
                ? ` · ${formatDate(contract.deposit_returned_at, locale)}`
                : ""
            }`
          : t("notReturned"),
      numeric: true,
      muted: contract.deposit_returned_baisa === 0,
    },
  ]

  // Municipality attestation (§8.3).
  const attestationFacts: Field[] = [
    {
      label: t("attested"),
      value: contract.municipality_attested ? t("yes") : t("no"),
      muted: !contract.municipality_attested,
    },
    {
      label: t("attestationNumber"),
      value: contract.attestation_number || "–",
      numeric: true,
      muted: !contract.attestation_number,
    },
    {
      label: t("attestedAt"),
      value: contract.attested_at ? formatDate(contract.attested_at, locale) : "–",
      numeric: true,
      muted: !contract.attested_at,
    },
  ]

  // A commercial lease's own terms (0056), shown only when the lease has any.
  const hasCommercial = Boolean(
    contract.licence_number ||
      contract.licence_expiry_date ||
      contract.permitted_activity ||
      contract.signage_rights ||
      contract.fit_out_until
  )
  const today = new Date().toISOString().slice(0, 10)
  const commercialFacts: Field[] = [
    {
      label: t("licenceNumber"),
      value: contract.licence_number || "–",
      numeric: true,
      muted: !contract.licence_number,
    },
    {
      label: t("licenceExpiry"),
      value: contract.licence_expiry_date
        ? contract.licence_expiry_date < today
          ? t("lapsedOn", { date: formatDate(contract.licence_expiry_date, locale) })
          : formatDate(contract.licence_expiry_date, locale)
        : "–",
      numeric: true,
      muted: !contract.licence_expiry_date,
    },
    {
      label: t("permittedActivity"),
      value: contract.permitted_activity || "–",
      muted: !contract.permitted_activity,
    },
    {
      label: t("signageRights"),
      value: contract.signage_rights || "–",
      muted: !contract.signage_rights,
    },
    {
      label: t("fitOutUntil"),
      value: contract.fit_out_until
        ? t("rentFreeUntil", { date: formatDate(contract.fit_out_until, locale) })
        : "–",
      muted: !contract.fit_out_until,
    },
  ]

  const stats: RecordStat[] = [
    {
      label: isShortTerm ? t("rate") : t("rent"),
      value: isShortTerm
        ? `${formatMoney(contract.rent_baisa, locale)} ${t(`perPeriod.${contract.payment_frequency}`)}`
        : formatMoney(contract.rent_baisa, locale),
    },
    // The balance is the trigger-maintained figure, never a client sum (§13),
    // and it is manager+ like the ledger it summarises.
    ...(showFinancial
      ? [{ label: t("balance"), value: formatMoney(contract.balance_baisa, locale) } satisfies RecordStat]
      : []),
    { label: t("depositTitle"), value: formatMoney(depositHeld, locale) },
    { label: t("daysRemaining"), value: remainingValue },
  ]

  return (
    <RecordPage
      back={{ href: "/contracts", label: t("backToList") }}
      title={<span className="numeric">{contract.contract_number}</span>}
      status={
        <ContractStatusBadge
          status={contract.status}
          label={tp(`contractStatus.${contract.status}`)}
        />
      }
      description={
        contract.renewed_from_contract_id ? (
          <Link
            href={`/contracts/${contract.renewed_from_contract_id}`}
            className="hover:underline"
          >
            {t("renewedFrom")}
          </Link>
        ) : undefined
      }
      facts={facts}
      stats={stats}
      tabs={tabs.length > 1 ? <RecordTabs label={t("sections")} tabs={tabs} /> : undefined}
      actions={
        <>
          {isDraft && canWrite && <ActivateContract id={id} />}
          {isLive && canWrite && isManager && !isShortTerm && (
            <Button asChild variant="outline">
              <Link href={`/contracts/${id}/renew`}>
                <RefreshCwIcon aria-hidden />
                {t("renew")}
              </Link>
            </Button>
          )}
          {/* The tenancy contract PDF (§8.3): a real, shareable URL served by the
              node-runtime route. Manager+ only, because the document carries the
              rent schedule and the tenant's civil ID (§2, §15); staff never see
              the button. Available in read-only mode, as any export is. */}
          {isManager && (
            <PdfOptionsButton
              kind="contract"
              /* The contract is the office's own paper before it is anybody
                 else's, and its route defaults to the viewer's locale; the
                 language row opens on that and the reader moves it when the
                 copy is for a tenant who reads the other language. */
              defaultLang={locale}
              primary={{ href: `/contracts/${id}/pdf`, label: t("downloadPdf") }}
            />
          )}
        </>
      }
      menu={
        <>
          <PrintButton asMenuItem />
          {/* Recording a payment is data entry, so it is staff-visible (§2). */}
          {canWrite && (
            <DropdownMenuItem asChild icon={<BanknoteIcon aria-hidden />}>
              <Link href={`/payments/new?contract=${id}`}>{t("recordPayment")}</Link>
            </DropdownMenuItem>
          )}
          {/* Depositing a cheque is the cheque module (step 4): the row opens
              this contract's cheques, manager+ because that route is. A short
              stay carries no cheques, so no row. */}
          {isManager && !isShortTerm && (
            <DropdownMenuItem asChild icon={<WalletIcon aria-hidden />}>
              <Link href={`/cheques?contract=${id}`}>{t("depositCheque")}</Link>
            </DropdownMenuItem>
          )}
          {isLive && canWrite && isManager && (
            <DropdownMenuItem asChild icon={<XCircleIcon aria-hidden />}>
              <Link href={`/contracts/${id}/terminate`}>{t("terminate")}</Link>
            </DropdownMenuItem>
          )}
          {canWrite && isManager && (
            <>
              <DropdownMenuSeparator />
              <DeleteContract id={id} redirectTo="/contracts" asMenuItem />
            </>
          )}
        </>
      }
    >
      {/* A permanent, printable page (§8.16): the office chrome falls away and
          the contract fills the sheet — every section of it, since RecordPanel
          prints the ones the screen is hiding. Scoped here so it touches no
          other route. */}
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

      {/* ── OVERVIEW ─────────────────────────────────────────────────────── */}
      <RecordPanel active={tab === "overview"}>
        <div className="grid gap-3 lg:grid-cols-2">
          <RecordCard as="section">
            <RecordCardHeader title={t("depositTitle")} />
            <FieldList fields={depositFacts} className="sm:grid-cols-1" />
          </RecordCard>
          <RecordCard as="section">
            <RecordCardHeader title={t("attestationTitle")} />
            <FieldList fields={attestationFacts} className="sm:grid-cols-1" />
          </RecordCard>
          {hasCommercial && (
            <RecordCard as="section" className="lg:col-span-2">
              <RecordCardHeader title={t("commercialTitle")} />
              <FieldList fields={commercialFacts} />
            </RecordCard>
          )}
        </div>

        {contract.status === "terminated" && contract.termination_reason && (
          <RecordCard as="section">
            <RecordCardHeader title={t("terminationReason")} />
            <p className="max-w-prose text-sm whitespace-pre-line">
              {contract.termination_reason}
            </p>
          </RecordCard>
        )}

        {/* §2: a staff session is told plainly that the money is not theirs to
            see, rather than shown an empty ledger. */}
        {!showFinancial && (
          <RecordCard as="section">
            <RecordCardHeader title={t("ledgerTitle")} />
            <p className="text-sm text-muted-foreground">{t("financialHidden")}</p>
          </RecordCard>
        )}
      </RecordPanel>

      {/* ── LEDGER ── the rent charges. Manager+ only (§2). */}
      {showFinancial && (
        <RecordPanel active={tab === "ledger"}>
          {charges.length === 0 ? (
            <RecordCard as="section">
              <RecordCardHeader title={t("ledgerTitle")} />
              <p className="text-sm text-muted-foreground">
                {isDraft ? t("ledgerDraft") : t("ledgerEmpty")}
              </p>
            </RecordCard>
          ) : (
            <Table label={t("ledgerTitle")} minWidth="42rem" surface="plane">
              <TableHeader>
                <TableRow interactive={false}>
                  <TableHead>{t("ledger.period")}</TableHead>
                  <TableHead>{t("ledger.due")}</TableHead>
                  <TableHead money>{t("ledger.amount")}</TableHead>
                  <TableHead money>{t("ledger.paid")}</TableHead>
                  <TableHead>{t("cols.status")}</TableHead>
                  {/* aria-label, not an sr-only span: sr-only is absolutely
                      positioned and its containing block sits outside the
                      scroller's overflow clip, so at phone width it widened the
                      document (677px at 390). */}
                  {canWrite && (
                    <TableHead className="w-px" align="end" aria-label={t("recordPayment")} />
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {charges.map((c) => {
                  // Only a charge still owed money can take a payment; paid and
                  // waived charges show none (§8.5).
                  const settleable =
                    c.status === "due" ||
                    c.status === "overdue" ||
                    c.status === "partially_paid" ||
                    c.status === "upcoming"
                  return (
                    <TableRow key={c.id}>
                      <TableCell numeric>
                        {formatDate(c.period_start, locale)} {t("to")}{" "}
                        {formatDate(c.period_end, locale)}
                      </TableCell>
                      <TableCell numeric>{formatDate(c.due_date, locale)}</TableCell>
                      <TableCell money>{formatMoney(c.amount_baisa, locale)}</TableCell>
                      <TableCell money>{formatMoney(c.amount_paid_baisa, locale)}</TableCell>
                      <TableCell>
                        <RentStatusBadge status={c.status} label={t(`rentStatus.${c.status}`)} />
                      </TableCell>
                      {canWrite && (
                        <TableCell align="end">
                          {settleable && (
                            <Link
                              href={`/payments/new?contract=${id}&charge=${c.id}`}
                              className="whitespace-nowrap text-brand-ink hover:underline"
                            >
                              {t("recordPayment")}
                            </Link>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </RecordPanel>
      )}

      {/* ── CHEQUES ── the linked cheques. Manager+ only (§2). */}
      {showFinancial && (
        <RecordPanel active={tab === "cheques"}>
          <div className="no-print flex flex-wrap items-center justify-end gap-2">
            {/* The cheque module (step 4): manage this contract's cheques in the
                list, scoped to it. The rows below link into each cheque's own
                record. */}
            <Button asChild variant="outline" size="sm">
              <Link href={`/cheques?contract=${id}`}>{t("manageCheques")}</Link>
            </Button>
          </div>
          {cheques.length === 0 ? (
            <RecordCard as="section">
              <RecordCardHeader title={t("chequesTitle")} />
              <p className="text-sm text-muted-foreground">{t("chequesEmpty")}</p>
            </RecordCard>
          ) : (
            <Table label={t("chequesTitle")} minWidth="42rem" surface="plane">
              <TableHeader>
                <TableRow interactive={false}>
                  <TableHead>{t("cheque.number")}</TableHead>
                  <TableHead>{t("cheque.bank")}</TableHead>
                  <TableHead>{t("cheque.due")}</TableHead>
                  <TableHead money>{t("cheque.amount")}</TableHead>
                  <TableHead>{t("cols.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cheques.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell numeric>
                      <Link
                        href={`/cheques/${c.id}`}
                        className="font-medium text-brand-ink hover:underline"
                      >
                        {c.cheque_number}
                      </Link>
                    </TableCell>
                    <TableCell muted>{c.bank_name || "–"}</TableCell>
                    <TableCell numeric>{formatDate(c.due_date, locale)}</TableCell>
                    <TableCell money>{formatMoney(c.amount_baisa, locale)}</TableCell>
                    <TableCell>
                      <ChequeStatusBadge
                        status={c.status}
                        label={t(`chequeStatus.${c.status}`)}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </RecordPanel>
      )}
    </RecordPage>
  )
}
