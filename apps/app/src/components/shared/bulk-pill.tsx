"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { useTranslations } from "next-intl"
import { XIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * The floating bulk-action pill: while rows are selected it rises at the
 * bottom centre of the viewport carrying the count, the running summary and
 * the actions, and it leaves the moment the selection is cleared.
 *
 * It replaces a sticky bar at the TOP of the list, which had two problems: it
 * pushed the rows down (so checking a box moved the row you were aiming at),
 * and it scrolled to the top of a long list, away from the hand. A fixed
 * bottom pill is always the same distance from the cursor no matter how far
 * down the list the office has read.
 *
 * ── The pill is deep in BOTH themes, and the depth is the OFFICE'S COLOUR ──
 * It is a transient action surface floating over the page, the same class of
 * object as a toast, and it has to read as "over" rather than "in" the list —
 * so it does NOT flip with the palette the way a card does. That much was
 * always right. What was wrong is how it got there: two fixed literals in a
 * navy-neutral family nobody chose, which meant the one bar the office sees
 * every time it selects rows was the one surface that never repainted when it
 * changed its Primary Colour in Branding (founder, notes 30/31).
 *
 * The chain is intact now: DB primary_color → --org-primary / --org-primary-dark
 * (contrast.ts) → --primary → this fill. It is the office's own primary sunk
 * into --ink, the app's fixed neutral content ink — a token, and the one kind
 * of colour the white-label law exempts — so the HUE is always the client's and
 * only the lightness is spent on making it a deep floating object.
 *
 * WHY 30% AND NOT MORE. The mix has to be deep for EVERY brand, including one
 * whose primary is already light (contrast.ts only walks a fill until it clears
 * 3:1 on the page, so a bright brand arrives bright). At 30% the palest primary
 * this product can produce still lands the pill near --ink's own depth, which
 * is what keeps the porcelain label and the destructive tone legible on it
 * whatever colour the office picked; the shipped default (Deep Blue) measures
 * essentially where the old literal did. The label is --paper — neutral ink on
 * a deep ground, never a brand tone, because --primary-foreground is measured
 * against --primary and not against this deeper mix of it.
 *
 * ── z-index contract with the quick-add FAB ───────────────────────────────
 * The FAB sits at `z-40 bottom-5 end-5`. The pill takes z-30, so on the rare
 * overlap the FAB stays on top and reachable, and below `sm` the row reserves
 * a 5rem inline-end gutter (logical, so it mirrors in Arabic) which keeps the
 * pill clear of the FAB on a 390px phone instead of hiding under it. 5rem, not
 * 4: the FAB is a 3rem button inset 1.25rem, so it ends at 4.25rem and a 4rem
 * gutter still slid 4px under it — measured at 390px in both directions.
 *
 * ── Why it is portalled to <body> ─────────────────────────────────────────
 * The route-transition wrapper the pages animate in with carries a transform,
 * and ANY transform on an ancestor (even the identity matrix an `animate-in`
 * leaves behind) makes that ancestor the containing block for `position:
 * fixed`. Rendered in place, the pill pinned itself to the bottom of the
 * TABLE rather than the viewport and floated in the middle of the screen on a
 * short list. A portal to <body> is the only placement that cannot be broken
 * by a wrapper this component does not own.
 */

/* Runtime tokens only — never `var(--color-*)`, which are compile-time aliases
   and cannot follow a re-brand. See the header note for the 30% step. */
const PILL_SURFACE =
  "bg-[color-mix(in_oklab,var(--primary)_30%,var(--ink))] text-[var(--paper)]"

/** False during SSR and hydration; true after. Portals need a live document. */
const noop = () => () => {}
const useHydrated = () =>
  React.useSyncExternalStore(
    noop,
    () => true,
    () => false
  )

export const BulkPill = ({
  count,
  onClear,
  summary,
  label,
  children,
}: {
  /** Rows currently selected. At 0 the pill unmounts entirely. */
  count: number
  onClear: () => void
  /** Optional running total or subtitle, shown beside the count. */
  summary?: React.ReactNode
  /** Accessible name for the region (each list names its own rows). */
  label: string
  /** The list's bulk actions, composed with <BulkAction>. */
  children?: React.ReactNode
}) => {
  const t = useTranslations("property.lists")
  const hydrated = useHydrated()
  // The rise is a mount transition, not an animation loop: one frame after the
  // pill exists it settles into place, and reduced motion collapses it to a
  // plain appearance (§4).
  const [settled, setSettled] = React.useState(false)
  React.useEffect(() => {
    const id = requestAnimationFrame(() => setSettled(true))
    return () => cancelAnimationFrame(id)
  }, [])

  // A selection only ever exists after hydration (it starts from a click), so
  // gating the portal on it costs nothing and keeps the server HTML clean.
  if (count === 0 || !hydrated) return null

  return createPortal(
    <div
      // no-print: a selection is a screen state, never part of the document.
      className="no-print pointer-events-none fixed inset-x-0 bottom-5 z-30 flex justify-center px-4 max-sm:pe-20"
    >
      <div
        role="region"
        aria-label={label}
        className={cn(
          // Below sm it WRAPS rather than scrolls. A horizontally scrolling
          // pill hid the count — the one thing it exists to state — behind its
          // own start edge on a 390px phone, so the office saw "…elected OMR
          // 1,065.000" and had to swipe inside a floating bar to learn how many
          // rows it was about to act on. Wrapped, the count keeps the first
          // line and the actions take the second; from sm up it is the single
          // rounded-full bar again.
          "pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl px-3 py-2 ring-1 ring-white/10",
          "sm:flex-nowrap sm:rounded-full sm:py-1.5 sm:ps-4 sm:pe-1.5",
          PILL_SURFACE,
          "transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none",
          settled ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
        )}
      >
        <span className="flex shrink-0 items-baseline gap-2 text-sm whitespace-nowrap">
          <span className="numeric font-semibold">{count}</span>
          <span className="opacity-80">{t("selected")}</span>
          {summary && (
            <span className="numeric opacity-70">{summary}</span>
          )}
        </span>

        {/* The rule only separates a single line; on the wrapped layout the
            line break is the separation. */}
        <span
          aria-hidden
          className="mx-1 hidden h-5 w-px shrink-0 bg-white/15 sm:block"
        />

        {children}

        <button
          type="button"
          onClick={onClear}
          aria-label={t("clearSelection")}
          className="ms-1 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/70 outline-none transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60 pointer-coarse:size-11"
        >
          <XIcon className="size-4" aria-hidden />
        </button>
      </div>
    </div>,
    document.body
  )
}

/**
 * One action inside the pill. The app's <Button> variants are measured against
 * the PAGE's palette and would be unreadable on this deep surface, so the three
 * tones here are measured against PILL_SURFACE instead: `default` is neutral
 * ink at 85%, `primary` is the office's own accent with the accent's own
 * measured foreground, and `destructive` is the palette's red.
 *
 * THE RED IS A TOKEN NOW, NOT A LITERAL. It used to be a raw
 * `oklch(0.78 0.13 25)` written in two places; it is --dark-destructive — the
 * palette's own night red, defined unconditionally on :root, so it is
 * available in both themes on a surface that is deep in both — lifted 45%
 * toward --paper because the pill got lighter when it stopped being near-black
 * and a red measured on near-black would not survive a pale brand. Status
 * colour, so it deliberately does NOT follow the office (§6): a maroon-branded
 * client still needs red to mean destructive.
 */
export const BulkAction = ({
  tone = "default",
  className,
  ...props
}: React.ComponentProps<"button"> & {
  tone?: "default" | "primary" | "destructive"
}) => (
  <button
    type="button"
    className={cn(
      "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm font-medium whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/60 disabled:pointer-events-none disabled:opacity-40 pointer-coarse:h-11 pointer-coarse:px-4 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
      tone === "primary" &&
        "bg-brand-accent text-brand-accent-foreground hover:opacity-90",
      tone === "default" && "text-white/85 hover:bg-white/10 hover:text-white",
      tone === "destructive" &&
        "text-[color-mix(in_oklab,var(--dark-destructive)_55%,var(--paper))] hover:bg-[color-mix(in_oklab,var(--dark-destructive)_15%,transparent)]",
      className
    )}
    {...props}
  />
)
