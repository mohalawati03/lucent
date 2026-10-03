import type { Metadata } from "next"
import Link from "next/link"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { ArrowLeftIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { CompleteSaleDialog } from "@/components/property/sales/sale-dialogs"
import { UnitSalesSection } from "@/components/property/sales/unit-sales-section"
import { AvailabilityControl } from "@/components/sales/availability-control"
import { ListingBar } from "@/components/sales/listing-bar"
import { MatchingCustomers, type Match } from "@/components/sales/matching-customers"
import { PhotoManager } from "@/components/sales/photo-manager"
import { PageHeader } from "@/components/shared/page-header"
import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { Button } from "@/components/ui/button"
import { StatusChip, type StatusTone } from "@/components/ui/status-chip"
import { resolveLocale } from "@/i18n/locale"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { requestOrigin } from "@/lib/env"
import { displayName, formatDate, formatMoney, formatNumber, formatPercent } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { presentAttributes } from "@/lib/sales/attributes"
import { loadColleagues } from "@/lib/sales/colleagues"
import { loadListingSales } from "@/lib/sales/data"
import { unitPhotoUrl } from "@/lib/sales/photos"
import { annualRentFromMonthly } from "@/lib/sales/pricing"
import type { Availability } from "@/lib/sales/vocab"
import { createServerSupabase } from "@/lib/supabase/server"

type Params = { params: Promise<{ id: string }> }

type Listing = {
  id: string
  sale_number: string
  status: "for_sale" | "under_offer" | "sold" | "withdrawn"
  asking_price_baisa: number
  sold_price_baisa: number | null
  title_en: string | null
  title_ar: string | null
  description_en: string | null
  description_ar: string | null
  published: boolean
  agent_user_id: string | null
  closing_agent_user_id: string | null
  commission_percent: number | null
  listing_share_percent: number
  notes: string | null
  unit_id: string
  units: {
    id: string
    unit_number: string
    type: string
    bedrooms: number | null
    bathrooms: number | null
    area_sqm: number | null
    floor: number | null
    attributes: Record<string, unknown> | null
    availability: Availability
    sold_at: string | null
    buildings: {
      id: string
      name_en: string
      name_ar: string | null
      area: string | null
      governorate: string | null
      kind: string
    } | null
  } | null
}

const TONE: Record<Listing["status"], StatusTone> = {
  for_sale: "neutral",
  under_offer: "pending",
  sold: "cleared",
  withdrawn: "neutral",
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sales.listing")
  return { title: t("metaTitle") }
}

/**
 * ONE LISTING (the website's /sales page, every promise on one screen): the
 * property and its photos; the agent responsible (who alone, with a manager,
 * edits it); its availability; the customers it matches, each a tap away on
 * WhatsApp; the enquiries the public site brought in; its offers and payment
 * plan; and, once sold, the commission split.
 */
export default async function ListingPage({ params }: Params) {
  const { id } = await params
  const user = await requireProductRole("property", "staff")
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  const t = await getTranslations("sales.listing")
  const tType = await getTranslations("property.units.type")
  const tAttr = await getTranslations("sales.attributes")
  const tUnits = await getTranslations("sales.units")
  const isManager = hasProductRole(user, "property", "manager")

  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("unit_sale_listings")
    .select(
      "id, sale_number, status, asking_price_baisa, sold_price_baisa, title_en, title_ar, description_en, description_ar, published, agent_user_id, closing_agent_user_id, commission_percent, listing_share_percent, notes, unit_id, units(id, unit_number, type, bedrooms, bathrooms, area_sqm, floor, attributes, availability, sold_at, buildings(id, name_en, name_ar, area, governorate, kind))"
    )
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  const listing = data as unknown as Listing | null
  if (!listing || !listing.units) notFound()
  const unit = listing.units
  const building = unit.buildings

  const canWrite = !org?.isReadOnly
  const canEdit = canWrite && (isManager || listing.agent_user_id === user.id)
  const open = listing.status === "for_sale" || listing.status === "under_offer"

  const [photosRes, matchesRes, activityRes, commissionsRes, contractRes, ownersRes, colleagues, sales, agentRes] =
    await Promise.all([
      supabase
        .from("unit_photos")
        .select("id, path")
        .eq("unit_id", unit.id)
        .order("position", { ascending: true })
        .order("created_at", { ascending: true }),
      open ? supabase.rpc("match_buyers_for_listing", { p_listing_id: id }) : Promise.resolve({ data: [] }),
      supabase
        .from("buyer_activities")
        .select("id, kind, body, occurred_at, buyer_id, buyers(name, phone)")
        .eq("listing_id", id)
        .order("occurred_at", { ascending: false })
        .limit(25),
      supabase
        .from("sale_commissions")
        .select("id, agent_user_id, role, share_percent, amount_baisa, status")
        .eq("listing_id", id),
      supabase
        .from("contracts")
        .select("rent_baisa, payment_frequency")
        .eq("unit_id", unit.id)
        .is("deleted_at", null)
        .in("status", ["active", "expiring"])
        .order("start_date", { ascending: false })
        .limit(1)
        .maybeSingle(),
      isManager ? supabase.from("owners").select("id, name_en, name_ar").is("deleted_at", null) : Promise.resolve({ data: [] }),
      isManager ? loadColleagues(locale) : Promise.resolve([]),
      loadListingSales(supabase, id),
      listing.agent_user_id
        ? supabase.from("users").select("name, name_ar, phone").eq("id", listing.agent_user_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ])

  // 0064: a unit the office has ever let is a rental unit — completing its
  // sale asks whether the office keeps managing it for the new owner.
  const { count: leaseCount } = isManager
    ? await supabase
        .from("contracts")
        .select("id", { count: "exact", head: true })
        .eq("unit_id", unit.id)
        .is("deleted_at", null)
    : { count: 0 }

  const title =
    (locale === "ar" ? listing.title_ar || listing.title_en : listing.title_en || listing.title_ar) ||
    (building && building.kind !== "standalone"
      ? `${unit.unit_number} · ${displayName(building.name_en, building.name_ar, locale)}`
      : unit.unit_number)
  const publicUrl = `${requestOrigin(await headers())}/listings/${encodeURIComponent(listing.sale_number)}`
  const priceText = formatMoney(listing.asking_price_baisa, locale)
  const shareText = `${title} · ${priceText}`

  const photos = ((photosRes.data ?? []) as { id: string; path: string }[]).map((p) => ({
    id: p.id,
    url: unitPhotoUrl(p.path) ?? "",
  }))

  type MatchRow = { buyer_id: string; name: string; phone: string | null; budget_max_baisa: number | null; areas: string[]; last_shown_at: string | null }
  const matches: Match[] = ((matchesRes.data ?? []) as MatchRow[]).map((m) => ({
    buyerId: m.buyer_id,
    name: m.name,
    phone: m.phone,
    meta: [
      m.budget_max_baisa != null ? t("upTo", { amount: formatMoney(m.budget_max_baisa, locale) }) : null,
      m.areas?.length ? m.areas.join(", ") : null,
    ]
      .filter(Boolean)
      .join(" · "),
    lastShown: m.last_shown_at ? formatDate(m.last_shown_at, locale) : null,
  }))

  type ActivityRow = { id: string; kind: string; body: string | null; occurred_at: string; buyer_id: string; buyers: { name: string; phone: string | null } | null }
  const activity = (activityRes.data ?? []) as unknown as ActivityRow[]

  type CommissionRow = { id: string; agent_user_id: string | null; role: string; share_percent: number; amount_baisa: number; status: string }
  const commissions = (commissionsRes.data ?? []) as CommissionRow[]

  const contract = contractRes.data as { rent_baisa: number; payment_frequency: string } | null
  const recurring = contract && ["monthly", "quarterly", "semi_annual", "annual"].includes(contract.payment_frequency)
  // 0063: a whole building sold as one property carries its own rent roll; it
  // is the yield's basis when no single contract covers the unit.
  const rentRoll = unit.type === "building" ? Number(unit.attributes?.annual_income_omr ?? 0) : 0
  const annualRent = recurring
    ? annualRentFromMonthly(Number(contract.rent_baisa))
    : Number.isFinite(rentRoll) && rentRoll > 0
      ? Math.round(rentRoll * 1000)
      : 0
  const yieldPct = annualRent > 0 && listing.asking_price_baisa > 0 ? (annualRent * 100) / listing.asking_price_baisa : null

  const agent = agentRes.data as { name: string; name_ar: string | null; phone: string | null } | null
  const owners = ((ownersRes.data ?? []) as { id: string; name_en: string; name_ar: string | null }[]).map((o) => ({
    id: o.id,
    nameEn: o.name_en,
    nameAr: o.name_ar,
  }))
  const colleagueName = new Map((colleagues as { id: string; label: string }[]).map((c) => [c.id, c.label]))

  const facts: { label: string; value: React.ReactNode }[] = [
    { label: t("type"), value: tType(unit.type) },
    {
      label: t("location"),
      value: [building?.area, building?.governorate].filter(Boolean).join(", ") || "–",
    },
    { label: t("price"), value: <span className="numeric font-medium">{priceText}</span> },
    {
      label: t("agent"),
      value: agent ? displayName(agent.name, agent.name_ar, locale) : t("noAgent"),
    },
  ]
  if (listing.commission_percent != null) {
    facts.push({
      label: t("commission"),
      value: (
        <span className="numeric">
          {formatPercent(listing.commission_percent, locale, 2)} ·{" "}
          {t("splitLine", { share: formatNumber(listing.listing_share_percent, locale, 0) })}
        </span>
      ),
    })
  }
  if (unit.bedrooms != null) facts.push({ label: tAttr("bedrooms"), value: <span className="numeric">{unit.bedrooms}</span> })
  if (unit.bathrooms != null) facts.push({ label: tAttr("bathrooms"), value: <span className="numeric">{unit.bathrooms}</span> })
  if (unit.area_sqm != null)
    facts.push({ label: tAttr("area_sqm"), value: <span className="numeric">{tUnits("sqm", { n: formatNumber(unit.area_sqm, locale) })}</span> })
  for (const { field, value } of presentAttributes(unit.type, unit.attributes)) {
    const shown =
      field.kind === "bool"
        ? t("yes")
        : field.kind === "choice"
          ? tAttr(`${field.key}_${value}`)
          : field.unit
            ? tUnits(field.unit, { n: formatNumber(Number(value), locale) })
            : typeof value === "number"
              ? formatNumber(value, locale)
              : String(value)
    facts.push({ label: tAttr(field.key), value: <span className="numeric">{shown}</span> })
  }
  if (yieldPct != null) {
    facts.push({ label: t("yield"), value: <span className="numeric font-medium">{formatPercent(yieldPct, locale, 1)}</span> })
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/sales">
            <ArrowLeftIcon className="rtl:-scale-x-100" aria-hidden />
            {t("back")}
          </Link>
        </Button>
      </div>
      <PageHeader
        title={title}
        description={`${listing.sale_number}${listing.published ? ` · ${t("onPublicSite")}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={TONE[listing.status]} label={t(`status.${listing.status}`)} />
            {open && canWrite && isManager && (
              <CompleteSaleDialog
                listingId={id}
                unitId={unit.id}
                askingPriceBaisa={listing.asking_price_baisa}
                owners={owners}
                colleagues={colleagues as { id: string; label: string }[]}
                askKeepManaging={(leaseCount ?? 0) > 0}
                locale={locale}
              />
            )}
          </div>
        }
      />
      <ListingBar
        listingId={id}
        publicUrl={publicUrl}
        shareText={shareText}
        published={listing.published}
        open={open}
        canEdit={canEdit}
      />

      <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <RecordCard as="section">
          <RecordCardHeader title={t("photosTitle")} description={canEdit ? t("photosHint") : undefined} />
          <PhotoManager unitId={unit.id} photos={photos} canEdit={canEdit && listing.status !== "sold"} />
        </RecordCard>

        <RecordCard as="section">
          <RecordCardHeader title={t("detailsTitle")} />
          <dl className="flex flex-col text-sm">
            {facts.map((f) => (
              <div key={f.label} className="flex justify-between gap-4 border-t border-hairline py-2.5 first:border-0 first:pt-0">
                <dt className="text-tertiary-foreground">{f.label}</dt>
                <dd className="text-end">{f.value}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-col gap-2 border-t border-hairline pt-3">
            <span className="text-xs text-tertiary-foreground">{t("availability")}</span>
            <AvailabilityControl
              unitId={unit.id}
              value={unit.availability}
              canEdit={canWrite}
              locked={Boolean(unit.sold_at)}
            />
          </div>
          {building && building.kind !== "standalone" && (
            <p className="text-xs text-muted-foreground">
              <Link href={`/units/${unit.id}`} className="text-brand-ink hover:underline">
                {t("openUnit")}
              </Link>
            </p>
          )}
        </RecordCard>
      </div>

      {(listing.description_ar || listing.description_en) && (
        <RecordCard as="section">
          <RecordCardHeader title={t("descriptionTitle")} />
          <p className="max-w-prose text-sm whitespace-pre-line">
            {locale === "ar" ? listing.description_ar || listing.description_en : listing.description_en || listing.description_ar}
          </p>
        </RecordCard>
      )}

      {open && (
        <RecordCard as="section">
          <RecordCardHeader
            title={matches.length > 0 ? t("matchesTitle", { n: matches.length }) : t("matchesTitleNone")}
            description={t("matchesHint")}
          />
          <MatchingCustomers
            listingId={id}
            message={`${shareText}\n${publicUrl}`}
            matches={matches}
            canSend={canWrite}
          />
        </RecordCard>
      )}

      <RecordCard as="section">
        <RecordCardHeader title={t("activityTitle")} />
        {activity.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("activityNone")}</p>
        ) : (
          <ul className="flex flex-col text-sm">
            {activity.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-hairline py-2.5 first:border-0 first:pt-0">
                <span className="min-w-0">
                  <Link href={`/buyers/${a.buyer_id}`} className="font-medium text-brand-ink hover:underline">
                    {a.buyers?.name ?? "–"}
                  </Link>{" "}
                  <span className="text-muted-foreground">· {t(`activity.${a.kind}`)}</span>
                  {a.body && <span className="block text-muted-foreground">{a.body}</span>}
                </span>
                <span className="numeric text-xs text-muted-foreground">{formatDate(a.occurred_at, locale)}</span>
              </li>
            ))}
          </ul>
        )}
      </RecordCard>

      {sales.listing && (
        <UnitSalesSection
          unitId={unit.id}
          locale={locale}
          canManage={canWrite && isManager}
          canWrite={canWrite}
          listing={sales.listing}
          offers={sales.offers}
          installments={sales.installments}
          owners={owners}
          annualRentBaisa={annualRent}
          colleagues={colleagues as { id: string; label: string }[]}
          hideSummary
        />
      )}

      {commissions.length > 0 && (
        <RecordCard as="section">
          <RecordCardHeader title={t("commissionTitle")} />
          <ul className="flex flex-col text-sm">
            {commissions.map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-2 border-t border-hairline py-2.5 first:border-0 first:pt-0">
                <span>
                  {c.agent_user_id ? colleagueName.get(c.agent_user_id) ?? t("agentLabel") : t("office")}{" "}
                  <span className="text-muted-foreground">
                    · {t(`role.${c.role}`)} {formatPercent(c.share_percent, locale, 0)}
                  </span>
                </span>
                <span className="numeric font-medium">
                  {formatMoney(c.amount_baisa, locale)}{" "}
                  <span className="text-xs text-muted-foreground">· {t(`commissionStatus.${c.status}`)}</span>
                </span>
              </li>
            ))}
          </ul>
        </RecordCard>
      )}

      {listing.notes && (
        <RecordCard as="section">
          <RecordCardHeader title={t("notesTitle")} />
          <p className="max-w-prose text-sm whitespace-pre-line text-muted-foreground">{listing.notes}</p>
        </RecordCard>
      )}
    </div>
  )
}
