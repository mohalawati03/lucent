import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { HandCoinsIcon, TagIcon, TrophyIcon } from "lucide-react"

import { StatCard } from "@/components/property/dashboard/kpi/stat-card"
import { DashCard, DashCardHeader, SeeAll } from "@/components/property/dashboard/shell/card"
import { StatusChip, type StatusTone } from "@/components/ui/status-chip"
import type { Locale } from "@/i18n/config"
import { displayName, formatDate, formatMoney } from "@/lib/format"
import { createServerSupabase } from "@/lib/supabase/server"

type ListingStatus = "for_sale" | "under_offer" | "sold" | "withdrawn"

type Listing = {
  id: string
  sale_number: string
  status: ListingStatus
  asking_price_baisa: number | string
  title_en: string | null
  title_ar: string | null
  units: {
    unit_number: string
    buildings: { name_en: string; name_ar: string | null; kind: string } | null
  } | null
}

type Buyer = {
  id: string
  name: string
  phone: string | null
  budget_max_baisa: number | string | null
  created_at: string
}

const TONE: Record<ListingStatus, StatusTone> = {
  for_sale: "neutral",
  under_offer: "pending",
  sold: "cleared",
  withdrawn: "neutral",
}

/** 00:00 on the 1st of this month in Muscat, as an instant. */
const muscatMonthStart = (): string => {
  const now = new Date(Date.now() + 4 * 3_600_000)
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 4 * 3_600_000).toISOString()
}

/**
 * THE OVERVIEW OF AN OFFICE THAT SELLS (0071). An office on the sales plan does
 * not see the rental side at all — no cheques, no collections, no occupancy —
 * so the workspace root is THIS: what is on the market, what sold this month,
 * the commissions still to collect, the newest listings and the buyers the
 * office is working. Every figure is a link into the list behind it, and RLS
 * decides what each person reads (an agent's commission lines are their own).
 */
export async function SalesOverview({ locale }: { locale: Locale }) {
  const [t, tStatus] = await Promise.all([
    getTranslations("sales.overview"),
    getTranslations("sales.listings.status"),
  ])
  const supabase = await createServerSupabase()

  const [open, sold, commissions, latest, buyers] = await Promise.all([
    supabase
      .from("unit_sale_listings")
      .select("status")
      .is("deleted_at", null)
      .in("status", ["for_sale", "under_offer"]),
    supabase
      .from("unit_sale_listings")
      .select("sold_price_baisa, asking_price_baisa")
      .is("deleted_at", null)
      .eq("status", "sold")
      .gte("sold_at", muscatMonthStart()),
    supabase.from("sale_commissions").select("amount_baisa").eq("status", "pending"),
    supabase
      .from("unit_sale_listings")
      .select(
        "id, sale_number, status, asking_price_baisa, title_en, title_ar, units(unit_number, buildings(name_en, name_ar, kind))"
      )
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("buyers")
      .select("id, name, phone, budget_max_baisa, created_at")
      .is("deleted_at", null)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(8),
  ])
  for (const r of [open, sold, commissions, latest, buyers]) {
    if (r.error) console.error("[sales:overview]", r.error.message)
  }

  const openRows = (open.data ?? []) as { status: ListingStatus }[]
  const underOffer = openRows.filter((r) => r.status === "under_offer").length
  const soldRows = (sold.data ?? []) as { sold_price_baisa: number | string | null; asking_price_baisa: number | string }[]
  const soldValue = soldRows.reduce((sum, r) => sum + Number(r.sold_price_baisa ?? r.asking_price_baisa), 0)
  const pending = ((commissions.data ?? []) as { amount_baisa: number | string }[]).reduce(
    (sum, r) => sum + Number(r.amount_baisa),
    0
  )
  const listings = (latest.data ?? []) as unknown as Listing[]
  const people = (buyers.data ?? []) as Buyer[]

  const property = (row: Listing) => {
    const title = locale === "ar" ? row.title_ar || row.title_en : row.title_en || row.title_ar
    if (title) return title
    const unit = row.units
    if (!unit) return row.sale_number
    const b = unit.buildings
    if (!b || b.kind === "standalone") return unit.unit_number
    return `${unit.unit_number} · ${displayName(b.name_en, b.name_ar, locale)}`
  }

  return (
    <div className="flex w-full flex-col gap-3 lg:gap-2.5">
      <div className="grid gap-3 md:grid-cols-3 lg:gap-2.5">
        <StatCard
          label={t("listed")}
          value={String(openRows.length)}
          href="/sales"
          Icon={TagIcon}
          tone="tosca"
          caption={t("underOffer", { count: underOffer })}
        />
        <StatCard
          label={t("soldThisMonth")}
          value={formatMoney(soldValue, locale)}
          href="/sales?view=sold"
          Icon={TrophyIcon}
          tone="green"
          caption={t("salesCount", { count: soldRows.length })}
        />
        <StatCard
          label={t("commissions")}
          value={formatMoney(pending, locale)}
          href="/commissions"
          Icon={HandCoinsIcon}
          tone="beige"
          caption={t("commissionsCaption")}
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-2 lg:gap-2.5">
        <DashCard as="section" aria-labelledby="sales-latest">
          <DashCardHeader id="sales-latest" title={t("latestTitle")} action={<SeeAll href="/sales" label={t("seeAll")} />} />
          {listings.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noListings")}</p>
          ) : (
            <ul className="flex flex-col">
              {listings.map((row) => (
                <li key={row.id} className="flex items-center gap-3 border-b border-hairline py-2.5 last:border-b-0">
                  <Link href={`/sales/${row.id}`} className="min-w-0 flex-1 truncate font-medium text-brand-ink hover:underline">
                    {property(row)}
                  </Link>
                  <span className="numeric shrink-0 text-sm text-muted-foreground">
                    {formatMoney(row.asking_price_baisa, locale)}
                  </span>
                  <StatusChip status={TONE[row.status]} label={tStatus(row.status)} />
                </li>
              ))}
            </ul>
          )}
        </DashCard>

        <DashCard as="section" aria-labelledby="sales-buyers">
          <DashCardHeader id="sales-buyers" title={t("buyersTitle")} action={<SeeAll href="/buyers" label={t("seeAll")} />} />
          {people.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noBuyers")}</p>
          ) : (
            <ul className="flex flex-col">
              {people.map((b) => (
                <li key={b.id} className="flex items-center gap-3 border-b border-hairline py-2.5 last:border-b-0">
                  <Link href={`/buyers/${b.id}`} className="min-w-0 flex-1 truncate font-medium text-brand-ink hover:underline">
                    {b.name}
                  </Link>
                  <span className="numeric shrink-0 text-sm text-muted-foreground">
                    {b.budget_max_baisa != null
                      ? t("budgetUpTo", { amount: formatMoney(b.budget_max_baisa, locale) })
                      : formatDate(b.created_at, locale)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DashCard>
      </div>
    </div>
  )
}
