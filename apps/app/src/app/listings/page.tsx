import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { resolveLocale } from "@/i18n/locale"
import { formatMoney, formatNumber } from "@/lib/format"
import { getOrgContext, orgDisplayName } from "@/lib/org"
import { unitPhotoUrl } from "@/lib/sales/photos"
import { SALE_TYPES } from "@/lib/sales/vocab"
import { createAdminClient } from "@/lib/supabase/admin"

export const dynamic = "force-dynamic"

type Card = {
  listing_id: string
  sale_number: string
  status: "for_sale" | "under_offer"
  title_en: string | null
  title_ar: string | null
  asking_price_baisa: number
  unit_type: string
  bedrooms: number | null
  bathrooms: number | null
  area_sqm: number | null
  area: string | null
  governorate: string | null
  cover_path: string | null
  photo_count: number
  yield_percent: number | null
}

export async function generateMetadata(): Promise<Metadata> {
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  const t = await getTranslations("publicSite")
  if (!org) return {}
  const name = orgDisplayName(org, locale)
  return {
    title: t("listTitle"),
    openGraph: { title: t("metaTitle", { office: name }), description: t("metaDescription", { office: name }), type: "website" },
  }
}

/**
 * Every property the office has published, newest first, with the four
 * filters a buyer actually uses: what kind, where, how much, how many rooms.
 * The server reads them through public_listings — published, open, never the
 * owner — and the filters are a plain GET form, so the page works with no
 * JavaScript on any phone.
 */
export default async function PublicListingsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; area?: string; max?: string; beds?: string }>
}) {
  const [org, locale, params] = await Promise.all([getOrgContext(), resolveLocale(), searchParams])
  if (!org) notFound()
  const t = await getTranslations("publicSite")
  const tType = await getTranslations("property.units.type")

  const admin = createAdminClient()
  const { data, error } = await admin.rpc("public_listings", { p_org_id: org.id })
  if (error) console.error("[listings:public]", error.message)
  const all = (data ?? []) as Card[]

  const type = (SALE_TYPES as readonly string[]).includes(params.type ?? "") ? params.type! : ""
  const area = (params.area ?? "").trim().toLowerCase()
  const max = Number(params.max) > 0 ? Number(params.max) * 1000 : null
  const beds = Number(params.beds) > 0 ? Number(params.beds) : null
  const areas = [...new Set(all.map((c) => c.area).filter((a): a is string => Boolean(a)))].sort()
  const cards = all.filter(
    (c) =>
      (!type || c.unit_type === type) &&
      (!area || (c.area ?? "").toLowerCase() === area) &&
      (max == null || Number(c.asking_price_baisa) <= max) &&
      (beds == null || (c.bedrooms ?? 0) >= beds)
  )

  const title = (c: Card) =>
    (locale === "ar" ? c.title_ar || c.title_en : c.title_en || c.title_ar) ||
    `${tType(c.unit_type)}${c.area ? ` · ${c.area}` : ""}`

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold sm:text-3xl">{t("listTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("listLede", { n: all.length })}</p>
      </header>

      <form method="get" className="grid grid-cols-2 gap-2 rounded-2xl bg-card p-3 sm:grid-cols-5" aria-label={t("filters")}>
        <select name="type" defaultValue={type} className="h-10 rounded-lg border border-input bg-background px-2 text-sm" aria-label={t("type")}>
          <option value="">{t("anyType")}</option>
          {SALE_TYPES.map((v) => (
            <option key={v} value={v}>
              {tType(v)}
            </option>
          ))}
        </select>
        <select name="area" defaultValue={params.area ?? ""} className="h-10 rounded-lg border border-input bg-background px-2 text-sm" aria-label={t("area")}>
          <option value="">{t("anyArea")}</option>
          {areas.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <input
          name="max"
          inputMode="numeric"
          defaultValue={params.max ?? ""}
          placeholder={t("maxPrice")}
          aria-label={t("maxPrice")}
          className="numeric h-10 rounded-lg border border-input bg-background px-2 text-sm"
          dir="ltr"
        />
        <select name="beds" defaultValue={params.beds ?? ""} className="h-10 rounded-lg border border-input bg-background px-2 text-sm" aria-label={t("bedrooms")}>
          <option value="">{t("anyBeds")}</option>
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {t("bedsAtLeast", { n })}
            </option>
          ))}
        </select>
        <button type="submit" className="col-span-2 h-10 rounded-lg bg-primary text-sm font-medium text-primary-foreground sm:col-span-1">
          {t("search")}
        </button>
      </form>

      {cards.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground">{all.length === 0 ? t("noneYet") : t("noMatch")}</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((c) => {
            const cover = unitPhotoUrl(c.cover_path)
            return (
              <li key={c.listing_id}>
                <Link
                  href={`/listings/${encodeURIComponent(c.sale_number)}`}
                  className="group flex h-full flex-col overflow-hidden rounded-2xl bg-card transition-shadow hover:shadow-md"
                >
                  <div className="relative aspect-[4/3] bg-muted">
                    {cover ? (
                      // eslint-disable-next-line @next/next/no-img-element -- public listing photo
                      <img src={cover} alt="" className="size-full object-cover" loading="lazy" />
                    ) : (
                      <div className="flex size-full items-center justify-center text-sm text-muted-foreground">{t("noPhoto")}</div>
                    )}
                    <div className="absolute start-3 top-3 flex flex-wrap gap-1.5">
                      {c.status === "under_offer" && (
                        <span className="rounded-full bg-background/90 px-2.5 py-1 text-xs font-medium">{t("underOffer")}</span>
                      )}
                      {c.yield_percent != null && (
                        <span className="rounded-full bg-background/90 px-2.5 py-1 text-xs font-medium">
                          {t("tenantedYield", { yield: formatNumber(Number(c.yield_percent), locale, 1) })}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col gap-1 p-4">
                    <span className="numeric text-lg font-semibold">{formatMoney(c.asking_price_baisa, locale)}</span>
                    <span className="line-clamp-2 font-medium">{title(c)}</span>
                    <span className="numeric text-sm text-muted-foreground">
                      {[
                        c.bedrooms != null ? t("beds", { n: c.bedrooms }) : null,
                        c.bathrooms != null ? t("baths", { n: c.bathrooms }) : null,
                        c.area_sqm != null ? t("sqm", { n: formatNumber(Number(c.area_sqm), locale) }) : null,
                        c.area,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
