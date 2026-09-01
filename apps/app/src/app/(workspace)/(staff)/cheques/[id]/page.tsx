import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { ArrowLeftIcon } from "lucide-react"

import { ChequeImageSlot } from "@/components/property/cheques/detail/cheque-image-slot"
import {
  ReplacementChain,
  type ChainLink,
} from "@/components/property/cheques/detail/replacement-chain"
import { ChequeStatusTimeline } from "@/components/property/cheques/detail/status-timeline"
import { ChequeStatusBadge } from "@/components/property/contracts/status-badges"
import { PrintButton } from "@/components/property/units/print-button"
import { FieldList, type Field } from "@/components/property/field-list"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { baisaToOmrInput, displayName, formatDate, formatMoney } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"
import { ChequeStatusActions } from "@/components/property/cheques/bulk/status-actions"
import type { ChequeStatus } from "@/lib/cheques/schema"

type Params = { params: Promise<{ id: string }> }

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>

type Cheque = {
  id: string
  cheque_number: string
  bank_name: string | null
  account_name: string | null
  amount_baisa: number
  due_date: string
  status: string
  deposited_at: string | null
  cleared_at: string | null
  bounced_at: string | null
  bounce_reason: string | null
  replaced_by_cheque_id: string | null
  image_url: string | null
  notes: string | null
  created_at: string | null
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

const SELECT =
  "id, cheque_number, bank_name, account_name, amount_baisa, due_date, status, deposited_at, cleared_at, bounced_at, bounce_reason, replaced_by_cheque_id, image_url, notes, created_at, contract_id, contracts(id, contract_number, unit_id, tenant_id, units(id, unit_number, buildings(id, name_en, name_ar)), tenants(id, name_en, name_ar))"

const loadCheque = async (id: string) => {
  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("cheques")
    .select(SELECT)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  return { supabase, cheque: (data as unknown as Cheque | null) ?? null }
}

type ChainRow = {
  id: string
  cheque_number: string
  status: string
  due_date: string
  amount_baisa: number
  replaced_by_cheque_id: string | null
}

const CHAIN_SELECT = "id, cheque_number, status, due_date, amount_baisa, replaced_by_cheque_id"
const MAX_CHAIN = 24

/**
 * Build the full replacement chain (§8.2), origin → final, around the current
 * cheque. Walk backward via the row that points AT us, forward via our own
 * replaced_by_cheque_id. Bounded loops so a malformed cycle can never spin.
 * Chains are short (a handful of links), so these are a few indexed lookups, not
 * an N+1 over a list (§13); the index cheques_replaced_by_idx backs the backward
 * step.
 */
const buildChain = async (
  supabase: Supabase,
  current: { id: string; cheque_number: string; status: string; due_date: string; amount_baisa: number; replaced_by_cheque_id: string | null }
): Promise<ChainLink[]> => {
  const seen = new Set<string>([current.id])

  // Backward: find who was replaced BY the id we currently hold.
  const before: ChainLink[] = []
  let cursorId = current.id
  for (let i = 0; i < MAX_CHAIN; i++) {
    const { data } = await supabase
      .from("cheques")
      .select(CHAIN_SELECT)
      .eq("replaced_by_cheque_id", cursorId)
      .is("deleted_at", null)
      .maybeSingle()
    const row = data as ChainRow | null
    if (!row || seen.has(row.id)) break
    seen.add(row.id)
    before.unshift({
      id: row.id,
      cheque_number: row.cheque_number,
      status: row.status,
      due_date: row.due_date,
      amount_baisa: row.amount_baisa,
    })
    cursorId = row.id
  }

  const self: ChainLink = {
    id: current.id,
    cheque_number: current.cheque_number,
    status: current.status,
    due_date: current.due_date,
    amount_baisa: current.amount_baisa,
  }

  // Forward: follow our replaced_by pointer to the end.
  const after: ChainLink[] = []
  let nextId = current.replaced_by_cheque_id
  for (let i = 0; i < MAX_CHAIN && nextId; i++) {
    if (seen.has(nextId)) break
    const { data } = await supabase
      .from("cheques")
      .select(CHAIN_SELECT)
      .eq("id", nextId)
      .is("deleted_at", null)
      .maybeSingle()
    const row = data as ChainRow | null
    if (!row) break
    seen.add(row.id)
    after.push({
      id: row.id,
      cheque_number: row.cheque_number,
      status: row.status,
      due_date: row.due_date,
      amount_baisa: row.amount_baisa,
    })
    nextId = row.replaced_by_cheque_id
  }

  return [...before, self, ...after]
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params
  const { cheque } = await loadCheque(id)
  return cheque ? { title: cheque.cheque_number } : {}
}

export default async function ChequeDetailPage({ params }: Params) {
  const { id } = await params
  await requireProductRole("property", "manager")
  const [locale, org] = await Promise.all([resolveLocale(), getOrgContext()])
  const t = await getTranslations("property.cheques")

  const { supabase, cheque } = await loadCheque(id)
  if (!cheque) notFound()

  const pick = (en: string, ar: string | null) => (locale === "ar" ? ar || en : en)
  const canWrite = !org?.isReadOnly

  const contract = cheque.contracts
  const unit = contract?.units ?? null
  const building = unit?.buildings ?? null
  const tenant = contract?.tenants ?? null

  const chain = await buildChain(supabase, cheque)

  const facts: Field[] = [
    { label: t("cols.bank"), value: cheque.bank_name || "–" },
    {
      label: t("detail.accountName"),
      value: cheque.account_name || "–",
      muted: !cheque.account_name,
    },
    { label: t("cols.amount"), value: formatMoney(cheque.amount_baisa, locale), numeric: true },
    { label: t("cols.due"), value: formatDate(cheque.due_date, locale), numeric: true },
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
      label: t("cols.unit"),
      value: unit ? (
        <Link href={`/units/${unit.id}`} className="text-brand-ink hover:underline">
          <span className="numeric">{unit.unit_number}</span>
          {building && ` · ${pick(building.name_en, building.name_ar)}`}
        </Link>
      ) : (
        "–"
      ),
      numeric: true,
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
  ]

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 print:max-w-none">
      {/* A permanent, printable page (§8.16), the same scoped print rule the
          contract detail uses: the office chrome falls away and the cheque record
          fills the sheet. A bounced cheque's printed record is evidence (§8.2). */}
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
            <h1 className="heading flex items-center gap-3 text-xl">
              <span className="numeric">{cheque.cheque_number}</span>
              <ChequeStatusBadge status={cheque.status} label={t(`status.${cheque.status}`)} />
            </h1>
            <p className="pt-1 text-sm text-muted-foreground">{t("detail.subtitle")}</p>
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button asChild variant="outline">
              <Link href="/cheques">
                <ArrowLeftIcon className="rtl:-scale-x-100" aria-hidden />
                {t("backToList")}
              </Link>
            </Button>
            <PrintButton />
          </div>
        </header>

        <FieldList fields={facts} />
      </div>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("detail.timelineTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ChequeStatusTimeline
              status={cheque.status}
              createdAt={cheque.created_at}
              depositedAt={cheque.deposited_at}
              clearedAt={cheque.cleared_at}
              bouncedAt={cheque.bounced_at}
              bounceReason={cheque.bounce_reason}
              locale={locale}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("detail.imageTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            {/* Image capture + full-res signed display, manager+ (§8.2, §15). */}
            <ChequeImageSlot
              chequeId={cheque.id}
              imageKey={cheque.image_url}
              chequeNumber={cheque.cheque_number}
              canWrite={canWrite}
            />
          </CardContent>
        </Card>
      </section>

      {chain.length >= 2 && (
        <section className="flex flex-col gap-3">
          <h2 className="heading text-base">{t("detail.replacementTitle")}</h2>
          <p className="max-w-prose text-sm text-muted-foreground">{t("detail.replacementNote")}</p>
          <ReplacementChain chain={chain} currentId={cheque.id} locale={locale} />
        </section>
      )}

      {cheque.notes && (
        <section className="flex flex-col gap-1.5">
          <h2 className="label-caps text-muted-foreground">{t("detail.notes")}</h2>
          <p className="max-w-prose text-sm whitespace-pre-line">{cheque.notes}</p>
        </section>
      )}

      {/* ── BOUNCE-FLOW + STATUS ACTIONS (§8.2, §8.16) ────────────────────────
          The cheque's lifecycle actions: deposit / clear / mark returned /
          cancel for an open cheque, the bounce flow (reason + linked replacement
          cheque, preserving the chain) for a pending or deposited one, and record
          the replacement for a bounced one. Each is an optimistic Undo-toast
          action, not a confirm. Manager+, write-gated: a read-only org sees the
          note instead, and the server refuses the write regardless. Which buttons
          appear follows the status, so a terminal cheque shows none. */}
      <section className="flex flex-wrap gap-2 print:hidden">
        {canWrite ? (
          <ChequeStatusActions
            id={cheque.id}
            status={cheque.status as ChequeStatus}
            amountOmr={baisaToOmrInput(cheque.amount_baisa)}
            bankName={cheque.bank_name ?? undefined}
            accountName={cheque.account_name ?? undefined}
          />
        ) : (
          <p className="self-center text-xs text-muted-foreground">{t("detail.readOnlyNote")}</p>
        )}
      </section>
    </div>
  )
}
