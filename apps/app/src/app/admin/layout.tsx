import { getTranslations } from "next-intl/server"

import { AdminSidebar } from "@/components/admin/admin-sidebar"
import { EnrollmentFlow } from "@/components/auth/mfa/enrollment-flow"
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
import { requirePlatformAdmin } from "@/lib/admin"
import { listFactors } from "@/lib/auth/mfa"

/**
 * THE SHELL FOR LUCENT'S OWN LEVEL-1 ADMIN SURFACE (spec §11) — the workspace
 * shell now, worn by the platform desk. It composes the SAME pieces the staff
 * and portal layouts compose, in the same order, with the same classes — the
 * ground and its viewport lock, the skip link, the app-canvas, the rail in its
 * drawer, the header band, the page's own scroller, the footer signature — and
 * differs only in WHICH destinations the rail lists and whose name stands at
 * its foot. The old tab strip each page mounted (admin-nav.tsx) is retired:
 * navigation lives in the rail, language and theme in the header circles, and
 * the admin's email in the user menu's name block.
 *
 * There is still no client org here: the root layout already stamped Lucent's
 * own default palette (orgThemeVars with a null org), so bg-page, the canvas
 * and the rail tokens all resolve to the product's own dress.
 *
 * It is reachable only through the proxy's admin-host rewrite (a customer host
 * is refused before it ever gets here), and the gate below is the second lock:
 * a non-admin gets a plain 404, and an admin who has not cleared 2FA is
 * blocked with a reason rather than waved through.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const gate = await requirePlatformAdmin()
  const t = await getTranslations("adminAuth")

  if (!gate.ok) {
    // Reaching here means the caller IS a platform admin (requirePlatformAdmin
    // 404s a non-admin) but has not cleared aal2 this session. The whole /admin
    // subtree sits under this gated layout, so this block is the ONLY place an
    // admin can reach to step up — it hosts the enrolment/step-up flow inline,
    // and it KEEPS the simple centred card: no rail, no canvas, nothing of the
    // surface is dressed for a caller who has not finished proving themselves.
    // On success the flow refreshes; the gate then passes and the shell loads.
    // The session is definitionally aal1 here (the gate refused aal2), so the
    // only thing to learn is whether a factor already exists: enrol vs. step up.
    const factors = await listFactors()
    const hasVerified = factors.some((f) => f.status === "verified")

    return (
      <div className="mx-auto flex min-h-svh w-full max-w-xl flex-col justify-center gap-6 px-6 py-12">
        <div className="flex flex-col gap-2 text-center">
          <h1 className="text-xl font-semibold">{t("twoFactorRequiredTitle")}</h1>
          <p className="text-muted-foreground">{t("twoFactorRequiredBody")}</p>
        </div>
        <EnrollmentFlow
          factors={factors}
          steppedUp={false}
          hasVerified={hasVerified}
          variant="admin"
        />
      </div>
    )
  }

  const [tChrome, tNav, sidebarExpanded] = await Promise.all([
    getTranslations("chrome"),
    getTranslations("admin.nav"),
    // The rail's expand preference: the same host-scoped cookie the other two
    // shells read, so the choice survives between the desks.
    readSidebarExpanded(),
  ])

  // The header's "where you are" line, built from the rail's own list — the
  // same four sections, the same admin.nav words — so the header can never
  // name a place the rail does not go.
  const titleRoutes = [
    { href: "/admin", label: tNav("overview"), exact: true },
    { href: "/admin/prospects", label: tNav("prospects") },
    { href: "/admin/map", label: tNav("map") },
    { href: "/admin/organizations", label: tNav("organizations") },
    { href: "/admin/cancellations", label: tNav("cancellations") },
    { href: "/admin/review", label: tNav("review") },
    { href: "/admin/subscribers", label: tNav("subscribers") },
    { href: "/admin/affiliates", label: tNav("affiliates") },
    { href: "/admin/notifications", label: tNav("notifications") },
  ]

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
            {tChrome("skipToContent")}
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
              <AdminSidebar brand={t("brand")} email={gate.admin.email} />
            </DrawerPanel>

            <div className="flex min-w-0 flex-1 flex-col gap-6 py-5 lg:min-h-0 [@media(min-height:1100px)]:gap-8 [@media(min-height:1100px)]:py-11">
              {/* THE HEADER. The staff band with its middle taken out, exactly
                  as the portals wear it: no scope, no search, no create, no
                  bell — the title block at the inline-start and the two
                  preference circles at the end, ONE shrink-0 cluster so a wrap
                  moves them whole instead of tearing language from theme. */}
              <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-4 max-lg:w-full xl:flex-1">
                  <DrawerToggle className="lg:hidden" />
                  <PageTitle
                    routes={titleRoutes}
                    // No greeting on this desk: the person here is Lucent, and
                    // the brand line beneath the section name says whose desk
                    // it is on every page including the overview.
                    greeting={null}
                    greetingSubtitle={t("brand")}
                    fallback={t("brand")}
                    rootHref="/admin"
                  />
                </div>
                {/* The SAME two controls the office's header carries and the
                    same actions behind them. A platform admin has no users
                    row to hold either preference, so both fall to the cookie —
                    exactly what resolveThemeChoice and setLanguagePreference
                    already do for such a caller. */}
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
