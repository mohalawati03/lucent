import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"

import { HeaderLanguage } from "@/components/theme/language-switcher"
import { HeaderThemeToggle } from "@/components/workspace/header-theme"
import { resolveLocale } from "@/i18n/locale"
import { getOrgContext, orgDisplayName } from "@/lib/org"

/**
 * THE OFFICE'S PUBLIC LISTINGS WEBSITE (the website's /sales page: "Public,
 * bilingual and open without a login, in your logo and colours"). It lives on
 * the office's own address — its subdomain or its own domain — and the root
 * layout already paints it in the office's colours. No session, no workspace
 * chrome: the office's name, its listings, and a way to reach its agents.
 *
 * Unlike the workspace, these pages are meant to be found: they are indexed.
 */
export async function generateMetadata(): Promise<Metadata> {
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  const t = await getTranslations("publicSite")
  const name = org ? orgDisplayName(org, locale) : "Lucent"
  return {
    title: { default: t("metaTitle", { office: name }), template: `%s · ${name}` },
    description: t("metaDescription", { office: name }),
    robots: { index: true, follow: true },
  }
}

export default async function ListingsLayout({ children }: { children: React.ReactNode }) {
  const [org, locale] = await Promise.all([getOrgContext(), resolveLocale()])
  if (!org) notFound()
  const t = await getTranslations("publicSite")
  const name = orgDisplayName(org, locale)
  const digits = (org.phone ?? "").replace(/\D/g, "")
  const wa = digits.length >= 8 ? `https://wa.me/${digits.length === 8 ? `968${digits}` : digits}` : null

  return (
    <div className="flex min-h-svh flex-col bg-page">
      <header className="sticky top-0 z-20 border-b border-hairline bg-background/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/listings" className="flex min-w-0 items-center gap-3">
            {org.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- the office's own public logo
              <img src={org.logoUrl} alt={name} className="h-9 w-auto max-w-40 object-contain" />
            ) : null}
            <span className="truncate text-base font-semibold">{name}</span>
          </Link>
          <div className="flex shrink-0 items-center gap-3">
            {wa && (
              <a
                href={wa}
                target="_blank"
                rel="noreferrer"
                className="hidden rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground sm:inline-flex"
              >
                {t("whatsappOffice")}
              </a>
            )}
            <HeaderLanguage />
            <HeaderThemeToggle />
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
        {children}
      </main>
      <footer className="border-t border-hairline">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-muted-foreground sm:px-6">
          <span>
            {name}
            {org.phone && (
              <>
                {" · "}
                <bdi dir="ltr" className="numeric">
                  {org.phone}
                </bdi>
              </>
            )}
          </span>
          <span>{t("poweredBy")}</span>
        </div>
      </footer>
    </div>
  )
}
