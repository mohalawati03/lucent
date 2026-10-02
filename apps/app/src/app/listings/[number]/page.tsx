import type { Metadata } from "next"
import Link from "next/link"
import { headers } from "next/headers"
import { notFound } from "next/navigation"
import { ArrowLeftIcon, MessageCircleIcon, PhoneIcon } from "lucide-react"
import { getTranslations } from "next-intl/server"

import { resolveLocale } from "@/i18n/locale"
import type { Locale } from "@/i18n/config"
import { requestOrigin } from "@/lib/env"
import { displayName, formatMoney, formatNumber } from "@/lib/format"
import { getOrgContext, orgDisplayName } from "@/lib/org"
import { presentAttributes } from "@/lib/sales/attributes"
import { unitPhotoUrl } from "@/lib/sales/photos"
import { createAdminClient } from "@/lib/supabase/admin"

import { EnquiryForm } from "../enquiry-form"

export const dynamic = "force-dynamic"

type Params = { params: Promise<{ number: string }> }

type Listing = {
  listing_id: string
  sale_number: string
  status: "for_sale" | "under_offer"
  title_en: string | null
  title_ar: string | null
  description_en: string | null
  description_ar: string | null
  asking_price_baisa: number
  unit_type: string
  bedrooms: number | null
  bathrooms: number | null
  area_sqm: number | null
  floor: number | null
  furnished: boolean
  attributes: Record<string, unknown>
  area: string | null
  governorate: string | null
  yield_percent: number | null
  photos: { path: string }[]
  agent: { name: string; name_ar: string | null; phone: string | null; avatar_url: string | null } | null
}

const load = async (number: string): Promise<Listing | null> => {
  const org = await getOrgContext()
  if (!org) return null
  const admin = createAdminClient()
  const { data, error } = await admin.rpc("public_listing", { p_org_id: org.id, p_sale_number: number })
  if (error) {
    console.error("[listings:one]", error.message)
    return null
  }
  return (data as Listing | null) ?? null
}

const titleOf = (l: Listing, locale: Locale, typeLabel: string) =>
  (locale === "ar" ? l.title_ar || l.title_en : l.title_en || l.title_ar) || `${typeLabel}${l.area ? ` · ${l.area}` : ""}`

/**
 * The preview a WhatsApp paste shows — the website's own words: "shareable on
 * WhatsApp with a proper preview". The cover photo IS the preview image (a
 * real photo of the property beats any generated card), with the price and
 * the title as its text.
 */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { number } = await params
  const [listing, locale, org] = await Promise.all([load(decodeURIComponent(number)), resolveLocale(), getOrgContext()])
  if (!listing || !org) return {}
  const tType = await getTranslations("property.units.type")
  const title = `${titleOf(listing, locale, tType(listing.unit_type))} · ${formatMoney(listing.asking_price_baisa, locale)}`
  const description =
    (locale === "ar" ? listing.description_ar || listing.description_en : listing.description_en || listing.description_ar)?.slice(
      0,
      180
    ) ?? orgDisplayName(org, locale)
  const cover = unitPhotoUrl(listing.photos[0]?.path)
  const url = `${requestOrigin(await headers())}/listings/${encodeURIComponent(listing.sale_number)}`
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type: "website",
      siteName: orgDisplayName(org, locale),
      images: cover ? [{ url: cover, width: 1200, height: 900 }] : undefined,
    },
    twitter: { card: cover ? "summary_large_image" : "summary", title, description, images: cover ? [cover] : undefined },
  }
}

export default async function PublicListingPage({ params }: Params) {
  const { number } = await params
  const [listing, locale, org] = await Promise.all([load(decodeURIComponent(number)), resolveLocale(), getOrgContext()])
  if (!listing || !org) notFound()
  const t = await getTranslations("publicSite")
  const tType = await getTranslations("property.units.type")
  const tAttr = await getTranslations("sales.attributes")
  const tUnits = await getTranslations("sales.units")

  const title = titleOf(listing, locale, tType(listing.unit_type))
  const description = locale === "ar" ? listing.description_ar || listing.description_en : listing.description_en || listing.description_ar
  const url = `${requestOrigin(await headers())}/listings/${encodeURIComponent(listing.sale_number)}`
  const photos = listing.photos.map((p) => unitPhotoUrl(p.path)).filter((u): u is string => Boolean(u))

  const agentDigits = (listing.agent?.phone ?? org.phone ?? "").replace(/\D/g, "")
  const agentWa = agentDigits.length >= 8 ? (agentDigits.length === 8 ? `968${agentDigits}` : agentDigits) : null
  const waText = t("waMessage", { title, number: listing.sale_number, url })

  const facts: { label: string; value: string }[] = [{ label: t("type"), value: tType(listing.unit_type) }]
  if (listing.bedrooms != null) facts.push({ label: t("bedrooms"), value: String(listing.bedrooms) })
  if (listing.bathrooms != null) facts.push({ label: t("bathrooms"), value: String(listing.bathrooms) })
  if (listing.area_sqm != null) facts.push({ label: t("size"), value: t("sqm", { n: formatNumber(Number(listing.area_sqm), locale) }) })
  if (listing.floor != null) facts.push({ label: t("floor"), value: String(listing.floor) })
  if (listing.furnished) facts.push({ label: t("furnished"), value: t("yes") })
  for (const { field, value } of presentAttributes(listing.unit_type, listing.attributes)) {
    if (field.key === "annual_income_omr") continue
    facts.push({
      label: tAttr(field.key),
      value:
        field.kind === "bool"
          ? t("yes")
          : field.kind === "choice"
            ? tAttr(`${field.key}_${value}`)
            : field.unit
              ? tUnits(field.unit, { n: formatNumber(Number(value), locale) })
              : String(value),
    })
  }
  if (listing.area) facts.push({ label: t("area"), value: [listing.area, listing.governorate].filter(Boolean).join(", ") })

  return (
    <article className="flex flex-col gap-6">
      <Link href="/listings" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4 rtl:-scale-x-100" aria-hidden />
        {t("allListings")}
      </Link>

      {photos.length > 0 ? (
        <div className="-mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0" aria-label={t("photos")}>
          {photos.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- public listing photos
            <img
              key={src}
              src={src}
              alt={i === 0 ? title : ""}
              className="aspect-[4/3] w-[85%] shrink-0 snap-center rounded-2xl object-cover sm:w-[60%] lg:w-[48%]"
              loading={i === 0 ? "eager" : "lazy"}
            />
          ))}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <header className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              {listing.status === "under_offer" && (
                <span className="rounded-full bg-card px-3 py-1 text-xs font-medium">{t("underOffer")}</span>
              )}
              {listing.yield_percent != null && (
                <span className="rounded-full bg-card px-3 py-1 text-xs font-medium">
                  {t("tenantedYield", { yield: formatNumber(Number(listing.yield_percent), locale, 1) })}
                </span>
              )}
            </div>
            <h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1>
            <p className="numeric text-2xl font-semibold text-primary">{formatMoney(listing.asking_price_baisa, locale)}</p>
            <p className="numeric text-xs text-muted-foreground">{t("reference", { number: listing.sale_number })}</p>
          </header>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-2xl bg-card p-4 sm:grid-cols-3">
            {facts.map((f) => (
              <div key={f.label} className="flex flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">{f.label}</dt>
                <dd className="numeric text-sm font-medium">{f.value}</dd>
              </div>
            ))}
          </dl>

          {description && <p className="max-w-prose text-sm leading-relaxed whitespace-pre-line">{description}</p>}

          {listing.yield_percent != null && <p className="text-sm text-muted-foreground">{t("investmentNote")}</p>}
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
          <section className="flex flex-col gap-3 rounded-2xl bg-card p-4">
            <h2 className="text-sm font-medium text-muted-foreground">{t("agentTitle")}</h2>
            <div className="flex items-center gap-3">
              {listing.agent?.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element -- the agent's own public avatar
                <img src={listing.agent.avatar_url} alt="" className="size-12 rounded-full object-cover" />
              ) : (
                <span className="flex size-12 items-center justify-center rounded-full bg-brand-wash text-lg font-semibold">
                  {(listing.agent?.name ?? orgDisplayName(org, locale)).slice(0, 1)}
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate font-semibold">
                  {listing.agent ? displayName(listing.agent.name, listing.agent.name_ar, locale) : orgDisplayName(org, locale)}
                </p>
                <p className="text-xs text-muted-foreground">{t("agentRole")}</p>
              </div>
            </div>
            {agentWa && (
              <a
                href={`https://wa.me/${agentWa}?text=${encodeURIComponent(waText)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground"
              >
                <MessageCircleIcon className="size-4" aria-hidden />
                {t("whatsappAgent")}
              </a>
            )}
            {agentDigits.length >= 8 && (
              <a
                href={`tel:+${agentWa}`}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-input text-sm font-medium"
              >
                <PhoneIcon className="size-4" aria-hidden />
                {t("call")}
              </a>
            )}
            <p className="text-xs text-muted-foreground">{t("ownerNote")}</p>
          </section>

          <section className="flex flex-col gap-3 rounded-2xl bg-card p-4">
            <h2 className="text-sm font-medium">{t("askTitle")}</h2>
            <EnquiryForm listingId={listing.listing_id} />
          </section>
        </aside>
      </div>
    </article>
  )
}
