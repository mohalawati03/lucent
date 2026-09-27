import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { LucentMark } from "@/components/auth/lucent-signature"
import { HeaderLanguage } from "@/components/theme/language-switcher"
import { HeaderThemeToggle } from "@/components/workspace/header-theme"
import { getPartnerPortal } from "@/lib/partners"

import { partnerSignOut } from "./actions"
import { PartnerNav } from "./partner-nav"

export const metadata: Metadata = {
  title: "Lucent Partners",
  robots: { index: false, follow: false },
}

/**
 * THE PARTNER PORTAL'S SHELL (0047) — partners.<root>. Lucent's own dress,
 * with no office anywhere in it: the root layout already stamped Lucent's
 * default palette (there is no org on this host, exactly as on the admin
 * host). One band across the top — the mark and the programme's name, the
 * partner's two pages once signed in, the language and theme circles every
 * Lucent surface carries, and the way out — and the page beneath it.
 */
export default async function PartnersLayout({ children }: { children: React.ReactNode }) {
  const [t, portal] = await Promise.all([getTranslations("partners"), getPartnerPortal()])

  return (
    <div className="flex min-h-svh flex-col bg-canvas">
      <header className="border-b border-hairline bg-card/60">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8">
          <a href="/partners" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <LucentMark className="size-6 text-foreground" />
            <span>{t("brand")}</span>
          </a>
          <div className="flex items-center gap-3">
            {portal ? (
              <PartnerNav
                links={[
                  { href: "/partners", label: t("nav.dashboard") },
                  { href: "/partners/profile", label: t("nav.profile") },
                ]}
              />
            ) : null}
            <HeaderLanguage />
            <HeaderThemeToggle />
            {portal ? (
              <form action={partnerSignOut}>
                <button
                  type="submit"
                  className="h-9 rounded-full px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {t("nav.signOut")}
                </button>
              </form>
            ) : null}
          </div>
        </div>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
    </div>
  )
}
