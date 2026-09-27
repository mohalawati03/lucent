import { getTranslations } from "next-intl/server"

import { HeaderLanguage } from "@/components/theme/language-switcher"
import { AppFooter } from "@/components/workspace/app-footer"
import { HeaderThemeToggle } from "@/components/workspace/header-theme"
import {
  DrawerPanel,
  DrawerProvider,
  DrawerToggle,
} from "@/components/workspace/mobile-drawer"
import { PageTitle } from "@/components/workspace/page-title"
import { readSidebarExpanded } from "@/components/workspace/sidebar-preference"
import { SidebarProvider } from "@/components/workspace/sidebar-state"
import { requirePartner } from "@/lib/partners"

import { PartnerSidebar } from "./partner-sidebar"

/**
 * THE PARTNER PORTAL'S SHELL — the workspace's own shell, worn by the referral
 * programme (founder, 2026-09-27: the portal looked "different than the
 * aesthetics of the overall website and platform"). It used to be a band of
 * its own across the top; it now composes the SAME pieces the staff, portal
 * and admin layouts compose, in the same order, with the same classes — the
 * ground and its viewport lock, the skip link, the app-canvas, the rail in its
 * drawer, the header band with the greeting and the two preference circles,
 * the page's own scroller, the footer signature — and differs only in WHICH
 * destinations the rail lists and whose name stands at its foot.
 *
 * There is no office here: partners.<root> has no org, so the root layout
 * stamped Lucent's own default palette and the Lucent flower heads the rail,
 * exactly as on the platform desk.
 *
 * The guard is the partner guard: anyone without an affiliates row is sent to
 * the partner sign-in before any of this is assembled.
 */
export default async function PartnerPortalLayout({ children }: { children: React.ReactNode }) {
  const portal = await requirePartner()
  const [t, tChrome, sidebarExpanded] = await Promise.all([
    getTranslations("partners"),
    getTranslations("chrome"),
    // The rail's expand preference: the same host-scoped cookie every shell reads.
    readSidebarExpanded(),
  ])

  /* A first name, the workspace's own rule, isolated (FSI … PDI) so a mixed
     Arabic/English line keeps its "!" on the right side of the name. */
  const firstName = portal.profile.full_name.trim().split(/\s+/)[0] || null
  const greeting = firstName ? tChrome("greeting", { name: `⁨${firstName}⁩` }) : null

  // The header's "where you are" line, from the rail's own list.
  const titleRoutes = [
    { href: "/partners", label: t("nav.dashboard"), exact: true },
    { href: "/partners/referrals", label: t("nav.referrals") },
    { href: "/partners/payouts", label: t("nav.payouts") },
    { href: "/partners/profile", label: t("nav.profile") },
  ]

  return (
    <DrawerProvider>
      <SidebarProvider defaultExpanded={sidebarExpanded}>
        {/* THE GROUND, and the viewport lock at lg+ — the staff shell's own,
            class for class. Below lg the page scrolls normally. */}
        <div className="flex min-h-svh flex-col bg-page sm:p-4 lg:h-svh lg:overflow-hidden lg:p-6">
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:shadow-md"
          >
            {tChrome("skipToContent")}
          </a>

          {/* THE CANVAS — `app-canvas` carries the fill, radius and padding. */}
          <div className="app-canvas flex min-w-0 flex-1 flex-col lg:min-h-0 lg:flex-row lg:gap-10">
            <DrawerPanel>
              <PartnerSidebar name={portal.profile.full_name} />
            </DrawerPanel>

            <div className="flex min-w-0 flex-1 flex-col gap-6 py-5 lg:min-h-0 [@media(min-height:1100px)]:gap-8 [@media(min-height:1100px)]:py-11">
              {/* THE HEADER: the title block at the inline-start, the two
                  preference circles at the end, one shrink-0 cluster. */}
              <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-4 max-lg:w-full xl:flex-1">
                  <DrawerToggle className="lg:hidden" />
                  <PageTitle
                    routes={titleRoutes}
                    greeting={greeting}
                    greetingSubtitle={t("dashboard.subtitle")}
                    fallback={t("brand")}
                    rootHref="/partners"
                  />
                </div>
                <div className="flex shrink-0 items-center gap-3 max-lg:w-full max-lg:justify-end">
                  <HeaderLanguage />
                  <HeaderThemeToggle />
                </div>
              </header>

              {/* THE PAGE'S OWN SCROLLER at lg+, with the staff shell's 8px
                  bleed so a focus ring at the edge keeps its outer pixels. */}
              <main
                id="main"
                className="min-w-0 flex-1 lg:-mx-2 lg:-my-2 lg:min-h-0 lg:overflow-y-auto lg:px-2 lg:py-2"
              >
                {children}
              </main>

              <AppFooter />
            </div>
          </div>
        </div>
      </SidebarProvider>
    </DrawerProvider>
  )
}
