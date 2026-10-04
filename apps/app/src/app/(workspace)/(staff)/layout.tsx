import { Suspense } from "react"
import { getTranslations } from "next-intl/server"

import { ImpersonationBanner } from "@/components/admin/impersonation-banner"
import { DemoBar } from "@/components/demo/demo-bar"
import { HeaderLanguage } from "@/components/theme/language-switcher"
import { Skeleton } from "@/components/ui/skeleton"
import { AppFooter } from "@/components/workspace/app-footer"
import { workspaceChrome } from "@/components/workspace/context"
import { CreateMenu } from "@/components/workspace/create-menu"
import { WorkspaceEnhancements } from "@/components/workspace/enhancements"
import { HeaderBell } from "@/components/workspace/header-bell"
import { HeaderSearch } from "@/components/workspace/header-search"
import { HeaderThemeToggle } from "@/components/workspace/header-theme"
import {
  DrawerPanel,
  DrawerProvider,
  DrawerToggle,
} from "@/components/workspace/mobile-drawer"
import { navFor, propertyNav } from "@/components/workspace/nav"
import { PageTitle } from "@/components/workspace/page-title"
import { ScopeControl } from "@/components/workspace/scope-control"
import { readSidebarExpanded } from "@/components/workspace/sidebar-preference"
import { SidebarProvider } from "@/components/workspace/sidebar-state"
import { WorkspaceSidebar } from "@/components/workspace/sidebar"
import { resolveLocale } from "@/i18n/locale"
import { requireSessionUser } from "@/lib/auth"
import { orgDisplayName, requireOrgContext } from "@/lib/org"

/**
 * THE OFFICE'S SHELL, rebuilt to the founder's Figma.
 *
 * ── the canvas ──────────────────────────────────────────────────────────────
 *
 * The whole workspace sits INSIDE a rounded warm-grey panel floating on the
 * page: #EAE9E3 at radius 32 under a very large, very soft shadow, with 40px of
 * inline-start padding and 48px of inline-end (the export's own asymmetry —
 * the rail lives in the start padding and needs less room beside it than the
 * content does at the far edge). All of that is the `app-canvas` utility, which
 * the token layer already carries; this file only decides what goes in it and
 * how much air surrounds it.
 *
 * BELOW sm THE PANEL GOES FULL-BLEED. A rounded card with margins does not work
 * at 390px — the radius eats the corners of every table inside it and the
 * margins cost 32px of a 358px content width — so `app-canvas` flattens itself
 * under 40rem (radius 0, no shadow, 16px of inline padding) and this wrapper
 * drops its own margin to match. It prints flat too.
 *
 * The block padding is on the COLUMNS, not on the canvas, exactly as the export
 * has it: the rail and the content column each carry 44px, so the canvas's own
 * top edge is flush and the two columns line up at the top.
 *
 * ── the header ──────────────────────────────────────────────────────────────
 *
 * The greeting block at the inline-start; at the inline-end the scope pill, the
 * search pill and the two circles. Every one of them is wired to something that
 * already existed: the search opens the SAME command palette (Cmd/Ctrl+K and
 * "/" still work), the second circle IS the notification centre, and the first
 * circle is the create menu that used to sit in the rail. The Figma's other
 * circle is a messages button; this app has no messaging and none was invented.
 *
 * Language and theme both stand in the header now: the theme toggle in its
 * white circle, and at its inline-start the language circle (founder, note 69
 * — "language moves out of menus"), a compact glyph control opening the same
 * options the settings page offers, through the same action. The user menu at
 * the foot of the rail keeps the appearance radio group, because it is the one
 * place the three-way choice including "System" can still be expressed.
 */
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  // requireSessionUser, not getSessionUser: the office's name, its logo and the
  // list of systems it pays for are not things an anonymous visitor may see.
  const [locale, org, user, sidebarExpanded] = await Promise.all([
    resolveLocale(),
    requireOrgContext(),
    requireSessionUser(),
    readSidebarExpanded(),
  ])
  const chrome = workspaceChrome(org, user, locale)
  const [t, tProperty] = await Promise.all([
    getTranslations("chrome"),
    getTranslations("property"),
  ])

  // The header's "where you are" line, built from the rail's own list under the
  // same role filter, so it can never name a section this person cannot reach.
  // Translated here, on the server: the client component that matches the path
  // holds no message catalogue of its own.
  const titleRoutes: { href: string; label: string; exact?: boolean }[] = [
    ...navFor(propertyNav, chrome.propertyRole, chrome.modules).map((item) => ({
      href: item.href,
      label: tProperty(item.key),
      exact: item.exact,
    })),
    // Not a nav destination, but it is a place a person lands and the header
    // should not fall back to the office's name when they do.
    { href: "/profile", label: tProperty("profile.title") },
  ]

  // The same test the quick-add "+" and the "n" shortcut already apply: a
  // property role on a writable organisation. A read-only workspace (§11) keeps
  // every page it had and loses only the ways to add to them.
  const canCreate = !!chrome.propertyRole && !chrome.isReadOnly
  // Manager and owner only, the dashboard-filters precedent: staff surfaces are
  // unfiltered by design, so staff get no dead control.
  const canScope = chrome.propertyRole === "manager" || chrome.propertyRole === "owner"

  // The greeting is a first name, not a full legal one: "Hello, Nasser!" is
  // how the office speaks, and a three-part name at 32px would wrap the header.
  const firstName = chrome.userName?.trim().split(/\s+/)[0] || null
  /* FSI … PDI around the name. Half this office is Arabic and half the
     interface may be English, so "Hello, {name}!" routinely mixes scripts on
     one line — and without an isolate the trailing "!" joins the Arabic run and
     lands on the wrong side of the name. Unicode rather than <bdi> because this
     same value is also a plain string inside a title attribute. */
  const greeting = firstName ? t("greeting", { name: `⁨${firstName}⁩` }) : null

  return (
    <DrawerProvider>
      <SidebarProvider defaultExpanded={sidebarExpanded}>
        {/* The GROUND the canvas floats on. `--page` is a step lighter than the
            canvas in the light palette and a step darker in the dark one, which
            is what makes the panel read as lifted in both. */}
        {/* VIEWPORT-LOCKED at lg+ (founder, note 18): the shell is exactly one
            screen tall and pages scroll INSIDE <main>, so the rail and the
            header never move. Below lg the lock is off and the page scrolls
            normally — a phone drawer over a frozen shell would trap the reader
            behind whatever fits above the fold. */}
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
            {/* Below lg the rail rides in the drawer (fixed, off-canvas at the
                logical start); at lg+ the panel dissolves and this is the rail,
                sitting INSIDE the canvas at the inline-start — so it mirrors to
                the right in Arabic with no direction fix. */}
            <DrawerPanel>
              <WorkspaceSidebar chrome={chrome} support />
            </DrawerPanel>

            <div className="flex min-w-0 flex-1 flex-col gap-6 py-5 lg:min-h-0 [@media(min-height:1100px)]:gap-8 [@media(min-height:1100px)]:py-11">
              {/* §4/§11: when a Lucent platform admin is acting as one of this
                  office's users, the workspace says so unmistakably and offers
                  the one control that ends it. Renders nothing otherwise. */}
              <ImpersonationBanner user={user} orgName={orgDisplayName(org, locale)} />

              {/* THE HEADER. It WRAPS rather than truncates, and below xl the
                  wrap is DETERMINISTIC (founder, tablet pass): the title block
                  keeps the FIRST row — full width, on top ("better on top,
                  header under it") — and the controls (scope, search, create,
                  bell, language, theme) take the row BENEATH, one cluster at
                  the inline-end, the side they already hold at xl+. The seam
                  sits at xl, not lg, because the founder's overflow lives at
                  1024–1180: from lg the rail (84px) and its 40px gap come out
                  of the row, and the controls at their lg sizes either left
                  the flex-1 title ~50px ("Buil…", 1180) or, a notch narrower,
                  wrapped as one shrink-0 block wider than the row and clipped
                  language and theme past the viewport edge (1024). Flex
                  alignment is logical, so the Arabic header mirrors with no
                  direction fix.

                  WIDTH BUDGET for the controls row, worst case — scope pill
                  at its max-w-56 cap, search pill squeezed to its floor (the
                  row's one flexible item; see header-search.tsx):
                    at  768: content = 768 − 32 outer sm:p-4 − 88 canvas = 648
                             row = scope 224 + gap 12 + search ≥112 + gap 12
                                 + cluster (4×56 + 3×12 = 260) = 620 ≤ 648 ✓
                             (a classic 17px scrollbar still leaves 631 ✓)
                    at 1024: content = 1024 − 48 outer lg:p-6 − 88 canvas
                                 − 84 collapsed rail − 40 rail gap = 764
                             row = scope 224 + gap 12 + search ≥112 + gap 12
                                 + cluster (4×70 + 3×12 = 316) = 676 ≤ 764 ✓
                  834 (714 available at the sm sizes), 1112 (852) and 1180
                  (920) only add slack; the search rests at w-72 = 288 and is
                  the first to give width back, so the budget holds without
                  the wrap below ever firing at those widths. */}
              <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-4 max-lg:w-full xl:flex-1">
                  <DrawerToggle className="lg:hidden" />
                  <PageTitle
                    routes={titleRoutes}
                    greeting={greeting}
                    greetingSubtitle={t("greetingSubtitle")}
                    fallback={chrome.orgName}
                  />
                </div>
                {/* max-xl:flex-wrap is the SAFETY, not the layout: under the
                    budget above the row fits one line at every width from md
                    up, and the wrap fires only outside it — the 640–767px
                    band, or the 256px expanded rail at 1024 — folding the
                    icon cluster to a second end-aligned line, whole, instead
                    of clipping it at the viewport. */}
                <div className="flex min-w-0 items-center gap-3 max-lg:w-full max-lg:flex-wrap max-lg:justify-end lg:shrink-0">
                  {/* The workspace scope (saved_views, 0034): narrow everything
                      to one building, one owner or a saved view, and back to All
                      in one click. Its own Suspense, so the header never waits
                      on a database round trip and an environment without 0034
                      fails soft inside it rather than taking the shell down. */}
                  {canScope && (
                    <Suspense
                      fallback={
                        <Skeleton className="size-11 rounded-full sm:h-14 sm:w-40 lg:h-[4.375rem]" />
                      }
                    >
                      <span data-tour="scope" className="flex min-w-0"><ScopeControl /></span>
                    </Suspense>
                  )}
                  {chrome.propertyRole && (
                    <span data-tour="search" className="flex min-w-0">
                      <HeaderSearch />
                    </span>
                  )}
                  {/* ONE shrink-0 cluster for the four circles, so the safety
                      wrap above can only ever move them as a unit — the
                      founder's clip was exactly this cluster tearing:
                      language and theme cut off past the viewport while the
                      bell stayed on screen. */}
                  <div className="flex shrink-0 items-center gap-3">
                    {canCreate && (
                      <span data-tour="create" className="flex">
                        <CreateMenu modules={chrome.modules} />
                      </span>
                    )}
                    {chrome.propertyRole && (
                      <span data-tour="bell" className="flex">
                        <HeaderBell />
                      </span>
                    )}
                    {/* Note 69: the language circle, immediately at the theme
                        toggle's inline-start — the same options the settings
                        page offers, through the same action, so the two can
                        never disagree. See language-switcher.tsx. */}
                    <HeaderLanguage />
                    {/* §7: the light/dark toggle, back beside its sibling
                        circles and at their size. The SAME component the
                        login screen and the portal header use, and the same
                        one the marketing site ships — see header-theme.tsx. */}
                    <HeaderThemeToggle />
                  </div>
                </div>
              </header>

              {/* §11: a lapsed subscription never locks the office out of its own
                  data, so the workspace says plainly that it has gone read-only
                  rather than letting every save fail one by one. */}
              {chrome.isReadOnly && (
                <p
                  role="status"
                  className="rounded-card bg-overdue-surface px-5 py-3 text-sm text-overdue"
                >
                  {t("readOnly")}
                </p>
              )}

              {/* The floating "+" that this padding used to clear is gone (§6):
                  Create lives in the header, so the last rows of a table are no
                  longer under a button and the phone gets its 96px back. */}
              {/* THE PAGE'S OWN SCROLLER at lg+ (note 18): every page ends where
                  the screen ends, and what does not fit scrolls in here while
                  the rail and header hold still. The 8px negative-margin bleed
                  exists because a scroll container clips at its padding edge —
                  without it the focus ring on a card touching this edge would
                  lose its outer pixels. Visually a wash: the padding puts back
                  exactly what the margin takes. */}
              <main
                id="main"
                className="min-w-0 flex-1 lg:-mx-2 lg:-my-2 lg:min-h-0 lg:overflow-y-auto lg:px-2 lg:py-2"
              >
                {children}
              </main>

              <AppFooter />
            </div>
          </div>

          {/* §8.16 interaction polish, mounted once above every page: Quick-add "+",
              the "n"/"?" keyboard shortcuts and the help overlay. Quick-add only
              reaches people who hold a property role on a writable org. */}
          <WorkspaceEnhancements canQuickAdd={canCreate} />
          {/* The live demo's pill (0046): renders only inside a visitor's
              private copy, floating so the one-screen shell never grows. */}
          <DemoBar org={org} />
        </div>
      </SidebarProvider>
    </DrawerProvider>
  )
}
