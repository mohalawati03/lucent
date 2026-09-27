import { getTranslations } from "next-intl/server"

import { DemoBar } from "@/components/demo/demo-bar"
import { portalChrome } from "@/components/portal/shell/chrome"
import { PORTAL_HOME, resolvePortalShell } from "@/components/portal/shell/identity"
import { portalTitleRoutes } from "@/components/portal/shell/nav"
import { PortalSidebar } from "@/components/portal/shell/portal-sidebar"
import { PORTAL_MEASURE } from "@/components/portal/surface"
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
import { resolveLocale } from "@/i18n/locale"
import { requirePortalSession } from "@/lib/auth"
import { requireOrgContext } from "@/lib/org"

/**
 * THE PORTALS' SHELL — the office's own shell, worn by the two portals.
 *
 * The founder's report was plain: "why the building-owner portal doesn't match
 * the other themes and layout... I want a unified layout, sidebar, with
 * everything original in the other portal." So this file no longer describes a
 * shell of its own. It composes the SAME pieces (staff)/layout.tsx composes, in
 * the same order, with the same classes — the ground and its viewport lock, the
 * skip link, the app-canvas, the rail in its drawer, the header band, the
 * page's own scroller, the footer signature — and differs only in WHICH
 * destinations the rail lists and what a portal person is allowed to see.
 *
 * The mobile-first band this replaced was not wrong when it was written; it was
 * written before the workspace had a shell worth sharing. Everything it carried
 * is still here and has simply moved to where the office's own copy of it
 * lives: the org mark to the head of the rail, language and theme to the header
 * circles, sign-out to the rail's foot beside the person (still a plain form
 * posted to the server action, so it works with JavaScript off), and the pill
 * strip each inner layout used to add to the rail's rows.
 *
 * ── what a portal does NOT get, and why ─────────────────────────────────────
 *
 * No impersonation banner, no scope selector, no command palette, no create
 * menu, no notification bell, no quick-add, no guide, and no read-only notice.
 * Every one of them reads staff data or offers a staff affordance, and a portal
 * user is not staff (lib/auth: they have no public.users row at all). The
 * read-only notice is the subtlest of the six: `org.isReadOnly` means the
 * OFFICE's subscription has lapsed and its workspace refuses writes, which is
 * the office's business and not a tenant's — and the portals are read-only by
 * design, so the banner would be a false alarm about a permanent condition.
 *
 * ── the guard is exactly where it was ───────────────────────────────────────
 *
 * requirePortalSession() is still the outer floor: it proves the caller is
 * signed in as somebody, enough that these URLs are not world-readable. The
 * real per-portal guards are still requirePortalTenant()/requirePortalOwner()
 * in the inner layouts, and the RLS-scoped portal views are still the security
 * boundary beneath them. resolvePortalShell() below is NOT a guard — it only
 * decides what the chrome should say — and it reads nothing those guards would
 * refuse: the two resolvers it calls are the guards' own, cache()d, host-scoped
 * and null-returning for anyone they do not match.
 */
export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // The floor first, so an anonymous visitor is sent to sign in before the
  // office's name, logo and colours are assembled for them.
  await requirePortalSession()

  const [locale, org, sidebarExpanded, shell] = await Promise.all([
    resolveLocale(),
    requireOrgContext(),
    // The rail's expand preference: a host-scoped cookie, not a users row, so
    // it works identically for a person the staff tables have never heard of.
    readSidebarExpanded(),
    resolvePortalShell(),
  ])

  const chrome = portalChrome(org, shell.identity, shell.kind, locale)
  const [t, tPortal] = await Promise.all([
    getTranslations("chrome"),
    getTranslations(`portal.${chrome.kind}`),
  ])

  // The header's "where you are" line, built from the rail's own list so it can
  // never name a section this portal does not have. Translated here, on the
  // server: the client component that matches the path holds no catalogue.
  const titleRoutes = portalTitleRoutes(chrome.kind, tPortal)

  /* The greeting is a first name, the workspace's own rule: "Hello, Nasser!" is
     how the office speaks, and a three-part name at 32px would wrap the header.
     FSI … PDI around it because half these readers are Arabic and half this
     interface may be English, so the string routinely mixes scripts on one line
     and without an isolate the trailing "!" joins the Arabic run and lands on
     the wrong side of the name. */
  const firstName = chrome.personName?.trim().split(/\s+/)[0] || null
  const greeting = firstName ? t("greeting", { name: `⁨${firstName}⁩` }) : null

  return (
    <DrawerProvider>
      <SidebarProvider defaultExpanded={sidebarExpanded}>
        {/* THE GROUND, and the viewport lock at lg+ — the staff shell's own,
            class for class. Below lg the lock is off and the page scrolls
            normally, because a phone drawer over a frozen shell would trap the
            reader behind whatever fits above the fold. */}
        <div className="flex min-h-svh flex-col bg-page sm:p-4 lg:h-svh lg:overflow-hidden lg:p-6">
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:shadow-md"
          >
            {t("skipToContent")}
          </a>

          {/* THE CANVAS. `app-canvas` carries the fill, the radius, the shadow
              and the 40/48 inline padding, and flattens itself below 40rem.
              lg:min-h-0 is the lock's plumbing: a flex child's min-height is
              auto, so without it the canvas would grow past the frozen shell
              instead of letting <main> below do the scrolling. */}
          <div className="app-canvas flex min-w-0 flex-1 flex-col lg:min-h-0 lg:flex-row lg:gap-10">
            {/* Below lg the rail rides in the drawer; at lg+ the panel
                dissolves and this is the rail, inside the canvas at the
                inline-start — so it mirrors to the right in Arabic with no
                direction fix. */}
            <DrawerPanel>
              <PortalSidebar chrome={chrome} />
            </DrawerPanel>

            <div className="flex min-w-0 flex-1 flex-col gap-6 py-5 lg:min-h-0 [@media(min-height:1100px)]:gap-8 [@media(min-height:1100px)]:py-11">
              {/* THE HEADER. The staff band with its middle taken out: a portal
                  has no scope, no search, no create and no bell, so what is
                  left is the title block at the inline-start and the two
                  circles at the end. They stay ONE shrink-0 cluster for the
                  same reason the office's four do — a wrap must move them as a
                  unit rather than tear language away from theme. */}
              <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-4 max-lg:w-full xl:flex-1">
                  <DrawerToggle className="lg:hidden" />
                  <PageTitle
                    routes={titleRoutes}
                    greeting={greeting}
                    greetingSubtitle={tPortal("chrome.greetingSubtitle")}
                    fallback={chrome.orgName}
                    /* This shell's home is not the origin: the tenant's is
                       /portal and the landlord's /owner, and without saying so
                       the greeting would never fire on either. */
                    rootHref={PORTAL_HOME[chrome.kind]}
                  />
                </div>
                {/* Note 69 and §7: the language circle and the light/dark
                    toggle, the SAME two controls the office's header carries
                    and the same actions behind them, so the portal and the
                    workspace can never disagree about either preference.
                    Persistence falls to the cookie here, which is exactly what
                    resolveThemeChoice and setLanguagePreference already do for
                    a caller with no users row. */}
                <div className="flex shrink-0 items-center gap-3 max-lg:w-full max-lg:justify-end">
                  <HeaderLanguage />
                  <HeaderThemeToggle />
                </div>
              </header>

              {/* THE PAGE'S OWN SCROLLER at lg+: every page ends where the
                  screen ends and what does not fit scrolls in here while the
                  rail and the header hold still. The 8px negative-margin bleed
                  is the staff shell's — a scroll container clips at its padding
                  edge, and without it a focus ring on a card touching this edge
                  would lose its outer pixels. Visually a wash. */}
              <main
                id="main"
                className="min-w-0 flex-1 lg:-mx-2 lg:-my-2 lg:min-h-0 lg:overflow-y-auto lg:px-2 lg:py-2"
              >
                {/* THE MEASURE SURVIVES THE MOVE. Every portal page is a
                    mobile-first single column written for a reading width, and
                    the office's own pages are not — stretching a two-item list
                    across a 1440px canvas is not "matching the workspace", it
                    is losing the one thing the portal had right. So the column
                    stays, centred in the canvas, and the chrome around it is
                    the workspace's. See components/portal/surface.ts. */}
                <div className={PORTAL_MEASURE}>{children}</div>
              </main>

              <AppFooter />
            </div>
          </div>
          {/* The live demo's pill (0046): only inside a visitor's private copy. */}
          <DemoBar org={org} />
        </div>
      </SidebarProvider>
    </DrawerProvider>
  )
}
