import type { Metadata } from "next"
import Link from "next/link"
import { getTranslations } from "next-intl/server"

import { AvailabilityGrid } from "@/components/sales/availability-grid"
import { loadGrid } from "@/components/sales/grid-actions"
import { resolveLocale } from "@/i18n/locale"
import { requirePortalDeveloper } from "@/lib/auth"
import { displayName } from "@/lib/format"
import { cn } from "@/lib/utils"

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("portal.developer")
  return { title: t("nav.availability") }
}

/**
 * THE DEVELOPER'S SCREEN (the website's /developers page): the buildings the
 * office shares with them, and the live grid of the one they pick — built for
 * a phone on site. What they see is availability and, only if the office
 * chose to show it, the asking price. Nothing else about the office reaches
 * this page, because nothing else is returned to it.
 */
export default async function DeveloperHomePage({ searchParams }: { searchParams: Promise<{ b?: string }> }) {
  const developer = await requirePortalDeveloper()
  const [locale, params] = await Promise.all([resolveLocale(), searchParams])
  const t = await getTranslations("portal.developer")

  if (developer.buildings.length === 0) {
    return (
      <div className="flex flex-col gap-2 py-10 text-center">
        <h1 className="text-lg font-semibold">{t("noneTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("noneBody")}</p>
      </div>
    )
  }

  const selected = developer.buildings.find((b) => b.id === params.b) ?? developer.buildings[0]
  const snapshot = await loadGrid(selected.id, "developer")

  return (
    <div className="flex flex-col gap-5">
      {developer.buildings.length > 1 && (
        <nav aria-label={t("buildings")} className="flex flex-wrap gap-2">
          {developer.buildings.map((b) => (
            <Link
              key={b.id}
              href={`/developer?b=${b.id}`}
              aria-current={b.id === selected.id ? "page" : undefined}
              className={cn(
                "rounded-2xl px-3 py-2 text-sm transition-colors",
                b.id === selected.id ? "bg-primary text-primary-foreground" : "bg-card hover:bg-brand-wash"
              )}
            >
              <span className="block font-medium">{displayName(b.nameEn, b.nameAr, locale)}</span>
              <span className="numeric block text-xs opacity-80">
                {t("counts", { available: b.available, reserved: b.reserved, sold: b.sold })}
              </span>
            </Link>
          ))}
        </nav>
      )}
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{displayName(selected.nameEn, selected.nameAr, locale)}</h1>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
      </header>
      {snapshot ? (
        <AvailabilityGrid buildingId={selected.id} side="developer" initial={snapshot} canEdit locale={locale} />
      ) : (
        <p className="text-sm text-muted-foreground">{t("failed")}</p>
      )}
    </div>
  )
}
