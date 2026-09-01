"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"

export type SettingsTab = { href: string; label: string; exact?: boolean }

/**
 * The horizontal tab strip across the settings surface (§8.12). Exact matching
 * for the index tab (Team), prefix matching for the rest, so opening a sub-page
 * does not light two tabs at once. Owner-only tabs are simply not passed in for
 * a manager, so the strip never advertises a page the reader cannot open.
 *
 * THE DRESS, re-cut to the founder's words (note 46: "selected and hovered
 * must not be gray — selected is ink text with an ink underline; hover is ink
 * text"). The wash pill the strip wore last round is gone: the SELECTED tab
 * is the measured brand ink at medium weight over a short brand-ink underline
 * bar seated at the tab's own foot, and HOVER brings a resting tab's text to
 * the same ink — colour only, no grey surface, nothing travels (the
 * founder's motion taste: state changes breathe in place). Rest stays the
 * page's softened foreground so the one lit tab reads as "here" in the
 * office's own colour. The underline is an ::after bar inside the tab box
 * (inset-x-3.5 matches the label's own padding), so it needs no full-width
 * grey rail under the strip and mirrors for free under RTL — inset-x is
 * symmetric. aria-current carries the same fact to a screen reader, so the
 * state never rides on colour alone.
 */
export const SettingsTabs = ({ tabs }: { tabs: SettingsTab[] }) => {
  const pathname = usePathname()

  return (
    // Below lg the strip scrolls horizontally (phase 2) so every tab is
    // reachable on a phone without wrapping into a tall block; at lg+ it wraps
    // and CENTRES (note 79): nine tabs break into two lines there, and two
    // start-aligned lines read as a ragged toolbar while two centred ones read
    // as one balanced object. Centring stays lg-up only, because inside a
    // scroll container justify-center puts the first tabs beyond the
    // reachable edge. justify-center is symmetric, so RTL needs no mirror.
    // mb-8 rather than mb-6 (note 29): the strip is the ceiling of every
    // settings page, and the extra breath under it is the first thing that
    // makes the tabs feel like the overview instead of a toolbar.
    <nav className="mb-8 flex gap-1 overflow-x-auto overscroll-x-contain whitespace-nowrap py-0.5 lg:flex-wrap lg:justify-center lg:overflow-x-visible lg:whitespace-normal">
      {tabs.map((tab) => {
        const active = tab.exact
          ? pathname === tab.href
          : pathname === tab.href || pathname.startsWith(`${tab.href}/`)
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative shrink-0 rounded-pill px-3.5 py-2 text-sm transition-colors pointer-coarse:py-2.5",
              "motion-reduce:transition-none",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              active
                ? /* Selected (note 46): brand-ink text over a brand-ink
                     underline bar at the tab's foot — never a grey pill. */
                  "font-medium text-brand-ink after:absolute after:inset-x-3.5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand-ink"
                : /* Hover (note 46): the text takes the ink, and only the
                     text — no wash, no grey surface. Rest is the measured
                     neutral muted rung (founder, brown hunt): the old
                     foreground/70 composited to a warm tan on the night
                     canvas — the same beige cast note 31 already chased off
                     the SeeAll links — and a token, never an opacity, is what
                     keeps it neutral in both palettes. */
                  "text-muted-foreground hover:text-brand-ink"
            )}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
