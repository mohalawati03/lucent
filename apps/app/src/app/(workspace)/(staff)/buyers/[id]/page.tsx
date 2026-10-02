import type { Metadata } from "next"
import Link from "next/link"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { ArrowLeftIcon, MessageCircleIcon, PencilIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { BuyerActivityForm, BuyerMatches, type PropertyMatch } from "@/components/sales/buyer-panels"
import { PageHeader } from "@/components/shared/page-header"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { Button } from "@/components/ui/button"
import { StatusChip } from "@/components/ui/status-chip"
import { resolveLocale } from "@/i18n/locale"
import { requireProductRole } from "@/lib/auth"
import { requestOrigin } from "@/lib/env"
import { displayName, formatDate, formatMoney } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

type Buyer = {
  id: string
  name: string
  phone: string | null
  email: string | null
  purpose: string
  wants_types: string[]
  areas: string[]
  budget_min_baisa: number | null
  budget_max_baisa: number | null
  bedrooms_min: number | null
  source: string
  status: "active" | "won" | "lost"
  notes: string | null
  created_at: string
  agent: { name: string; name_ar: string | null } | null
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sales.buyers")
  return { title: t("detailTitle") }
}

/**
 * ONE CUSTOMER: what they want, the properties that fit — each one tap away on
 * their WhatsApp — and everything the office has done with them, in order.
 */
export default async function BuyerPage({ params }: Params) {
  const { id } = await params
  await requireProductRole("property", "staff")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  const t = await getTranslations("sales.buyers")
  const tType = await getTranslations("property.units.type")
  const tSource = await getTranslations("sales.sources")
  const tStatus = await getTranslations("sales.buyerStatus")
  const tKind = await getTranslations("sales.listing.activity")
  const tOutcome = await getTranslations("sales.outcomes")
  const canWrite = !org?.isReadOnly

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("buyers")
    .select(
      "id, name, phone, email, purpose, wants_types, areas, budget_min_baisa, budget_max_baisa, bedrooms_min, source, status, notes, created_at, agent:users!buyers_agent_user_id_fkey(name, name_ar)"
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  const buyer = data as unknown as Buyer | null
  if (!buyer) notFound()

  const [matchesRes, historyRes] = await Promise.all([
    buyer.status === "active"
      ? supabase.rpc("match_listings_for_buyer", { p_buyer_id: id })
      : Promise.resolve({ data: [] }),
    supabase
      .from("buyer_activities")
      .select("id, kind, body, outcome, occurred_at, listing_id, unit_sale_listings(sale_number, title_en, title_ar)")
      .eq("buyer_id", id)
      .order("occurred_at", { ascending: false })
      .limit(100),
  ])

  const origin = requestOrigin(await headers())
  type MatchRow = {
    listing_id: string
    sale_number: string
    unit_number: string
    unit_type: string
    building_name_en: string
    building_name_ar: string | null
    area: string | null
    asking_price_baisa: number
    last_shown_at: string | null
  }
  const matches: PropertyMatch[] = ((matchesRes.data ?? []) as MatchRow[]).map((m) => ({
    listingId: m.listing_id,
    title: `${tType(m.unit_type)} · ${m.area ?? displayName(m.building_name_en, m.building_name_ar, locale)} · ${formatMoney(m.asking_price_baisa, locale)}`,
    meta: m.sale_number,
    url: `${origin}/listings/${encodeURIComponent(m.sale_number)}`,
    lastShown: m.last_shown_at ? formatDate(m.last_shown_at, locale) : null,
  }))

  type History = {
    id: string
    kind: string
    body: string | null
    outcome: string | null
    occurred_at: string
    listing_id: string | null
    unit_sale_listings: { sale_number: string; title_en: string | null; title_ar: string | null } | null
  }
  const history = (historyRes.data ?? []) as unknown as History[]

  const digits = (buyer.phone ?? "").replace(/\D/g, "")
  const wa = digits.length >= 8 ? `https://wa.me/${digits.length === 8 ? `968${digits}` : digits}` : null

  const wants: { label: string; value: string }[] = [
    { label: t("purpose"), value: buyer.purpose === "invest" ? t("purposeInvest") : t("purposeLive") },
    { label: t("types"), value: buyer.wants_types.length ? buyer.wants_types.map((w) => tType(w)).join(", ") : t("anything") },
    { label: t("areas"), value: buyer.areas.length ? buyer.areas.join(", ") : t("anything") },
    {
      label: t("budget"),
      value:
        buyer.budget_min_baisa != null && buyer.budget_max_baisa != null
          ? `${formatMoney(buyer.budget_min_baisa, locale)} – ${formatMoney(buyer.budget_max_baisa, locale)}`
          : buyer.budget_max_baisa != null
            ? t("upTo", { amount: formatMoney(buyer.budget_max_baisa, locale) })
            : buyer.budget_min_baisa != null
              ? t("from", { amount: formatMoney(buyer.budget_min_baisa, locale) })
              : t("anything"),
    },
    { label: t("bedrooms"), value: buyer.bedrooms_min != null ? t("atLeast", { n: buyer.bedrooms_min }) : t("anything") },
    { label: t("source"), value: tSource(buyer.source) },
    { label: t("agent"), value: buyer.agent ? displayName(buyer.agent.name, buyer.agent.name_ar, locale) : "–" },
    { label: t("since"), value: formatDate(buyer.created_at, locale) },
  ]

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/buyers">
            <ArrowLeftIcon className="rtl:-scale-x-100" aria-hidden />
            {t("back")}
          </Link>
        </Button>
      </div>
      <PageHeader
        title={buyer.name}
        description={buyer.phone ?? buyer.email ?? undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={buyer.status === "won" ? "cleared" : "neutral"} label={tStatus(buyer.status)} />
            {wa && (
              <Button asChild variant="outline" size="sm">
                <a href={wa} target="_blank" rel="noreferrer">
                  <MessageCircleIcon aria-hidden />
                  {t("whatsapp")}
                </a>
              </Button>
            )}
            {canWrite && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/buyers/${id}/edit`}>
                  <PencilIcon aria-hidden />
                  {t("edit")}
                </Link>
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-3 lg:grid-cols-2">
        <RecordCard as="section">
          <RecordCardHeader title={t("wantsTitle")} />
          <dl className="flex flex-col text-sm">
            {wants.map((w) => (
              <div key={w.label} className="flex justify-between gap-4 border-t border-hairline py-2.5 first:border-0 first:pt-0">
                <dt className="text-tertiary-foreground">{w.label}</dt>
                <dd className="text-end">{w.value}</dd>
              </div>
            ))}
          </dl>
          {buyer.notes && <p className="text-sm whitespace-pre-line text-muted-foreground">{buyer.notes}</p>}
        </RecordCard>

        <RecordCard as="section">
          <RecordCardHeader
            title={matches.length > 0 ? t("matchesTitle", { n: matches.length }) : t("matchesTitleNone")}
            description={t("matchesHint")}
          />
          <BuyerMatches buyerId={id} phone={buyer.phone} matches={matches} canSend={canWrite} />
        </RecordCard>
      </div>

      <RecordCard as="section">
        <RecordCardHeader title={t("historyTitle")} />
        {canWrite && <BuyerActivityForm buyerId={id} />}
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("historyNone")}</p>
        ) : (
          <ol className="flex flex-col text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-hairline py-2.5">
                <span className="min-w-0">
                  <span className="font-medium">{tKind(h.kind)}</span>
                  {h.outcome && <span className="text-muted-foreground"> · {tOutcome(h.outcome)}</span>}
                  {h.unit_sale_listings && h.listing_id && (
                    <>
                      {" · "}
                      <Link href={`/sales/${h.listing_id}`} className="text-brand-ink hover:underline">
                        {(locale === "ar" ? h.unit_sale_listings.title_ar : h.unit_sale_listings.title_en) ??
                          h.unit_sale_listings.sale_number}
                      </Link>
                    </>
                  )}
                  {h.body && <span className="block whitespace-pre-line text-muted-foreground">{h.body}</span>}
                </span>
                <span className="numeric text-xs text-muted-foreground">{formatDate(h.occurred_at, locale)}</span>
              </li>
            ))}
          </ol>
        )}
      </RecordCard>
    </div>
  )
}
