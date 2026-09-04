"use client"

import * as React from "react"
import { PanelLeftIcon } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"

import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

import { useIsDesktop } from "./mobile-drawer"
import {
  RAIL_BUTTON_SKIN,
  RAIL_FOOT_BUTTON,
  RAIL_FOOT_GLYPH_BOX,
  RAIL_FOOT_LABEL,
  RAIL_FOOT_LABEL_TEXT,
  RAIL_GAP,
  RAIL_GLYPH,
  RAIL_PAD_BLOCK,
} from "./rail-metrics"
import { setSidebarExpanded } from "./sidebar-actions"

/**
 * THE RAIL'S ONE PIECE OF STATE (§5: a collapsible sidebar whose state is
 * persisted).
 *
 * The sidebar itself stays a SERVER component — it reads the org, the person
 * and the translations, and none of that should ship to the browser. So the
 * state lives in this thin client shell around it: a provider that owns the
 * bit, an <aside> that wears it, and the toggle that flips it.
 *
 * ── the polarity, after the redesign ────────────────────────────────────────
 *
 * The design's rail is icon-only, and the founder's ruling is that the DEFAULT
 * is Figma-exact. The brief also demands that a 55-year-old can operate it
 * untrained, and the two are resolved rather than compromised: every button
 * carries a Tooltip that opens on FOCUS as well as hover (so it is reachable
 * from the keyboard, not only from a mouse), and this toggle widens the whole
 * rail to show the labels permanently, persisted in the same cookie the
 * collapse used to live in.
 *
 * The expanded flag is published TWICE, on purpose:
 *
 *   - as `data-expanded` on the rail, which is how the SERVER-rendered children
 *     inside it react (the office's name, a nav label, the foot cluster) —
 *     `group-data-[expanded]/rail:` variants, no JavaScript, no props drilled
 *     through three components;
 *   - as context, which is how the CLIENT children react where CSS cannot do
 *     the job (a nav link's tooltip is redundant once its label is on screen,
 *     and an attribute cannot un-write one).
 *
 * Both come from the same value, so they cannot disagree.
 *
 * Widening is DESKTOP-only in the sense that it is the desktop's CHOICE: below
 * lg this aside is the mobile drawer's content, where an icon-only column
 * inside an overlay panel is nobody's idea of navigation, so the drawer always
 * renders the labelled rail. `useIsDesktop` (the drawer's own media query,
 * exported so there is one of them) decides, and it answers true on the server
 * so the laptop's first paint is never wrong.
 */

const SidebarContext = React.createContext<{
  expanded: boolean
  toggle: () => void
}>({
  // A default rather than a throw: a future call site that mounts one of these
  // pieces outside the rail should render the design's own icon rail, not
  // crash a workspace.
  expanded: false,
  toggle: () => {},
})

export const useSidebar = () => React.useContext(SidebarContext)

/**
 * Which way a rail tooltip opens. The rail sits at the inline-START, so it is
 * at the LEFT of the viewport in English and at the RIGHT in Arabic, and the
 * tooltip has to lean away from it either way. Radix's `side` is physical
 * (there is no "inline-end"), so this is the one place the direction is read
 * explicitly rather than expressed logically.
 */
export const useRailTooltipSide = (): "left" | "right" =>
  useLocale() === "ar" ? "left" : "right"

export const SidebarProvider = ({
  defaultExpanded,
  children,
}: {
  /** The cookie, read by the layout on the server. */
  defaultExpanded: boolean
  children: React.ReactNode
}) => {
  const [preferred, setPreferred] = React.useState(defaultExpanded)
  const isDesktop = useIsDesktop()
  const [, startTransition] = React.useTransition()

  // Below lg the aside IS the drawer, and a drawer shows its labels.
  const expanded = preferred || !isDesktop

  const toggle = React.useCallback(() => {
    // Optimistic, like the scope selector: the rail moves in the same frame as
    // the click and the cookie catches up. A failed write costs a preference,
    // never the interaction.
    const next = !preferred
    setPreferred(next)
    startTransition(async () => {
      await setSidebarExpanded(next)
    })
  }, [preferred])

  const value = React.useMemo(() => ({ expanded, toggle }), [expanded, toggle])

  return <SidebarContext.Provider value={value}>{children}</SidebarContext.Provider>
}

/**
 * The rail itself.
 *
 * TRANSPARENT at lg+, and that is the design, not an omission: in the Figma the
 * white is the PILL inside this column, not the column — the logo above it and
 * the person below it sit directly on the warm canvas. Below lg the same aside
 * is the drawer's sliding panel, which is a surface of its own and therefore
 * paints.
 *
 * No blur and no gradient. The previous skin lit this column from the top with
 * a 4% white wash; the Figma has a white pill on a warm panel and needs no help
 * separating them.
 */
export const SidebarRail = ({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) => {
  const { expanded } = useSidebar()

  return (
    <aside
      id="workspace-rail"
      aria-label={label}
      data-expanded={expanded || undefined}
      className={cn(
        /* THE DEEP FIELD (ruling 1). The fill used to live on the nav's white
           pill and the column itself was transparent; the founder's ruling is
           that the SIDEBAR is Deep Blue, so the field is the whole column now —
           the office's mark above the nav and the foot cluster below it are on
           the navy too, which is what makes the rail read as one object rather
           than as a tablet floating in a beige gutter.

           `bg-rail` is the CLIENT's colour, walked deep enough by contrast.ts to
           carry porcelain (ruling 2); `rounded-rail` is the Figma's radius 54,
           which on an 84px column clamps to a stadium end and on the expanded
           256px one is the rounded rectangle the export draws. The drawer keeps
           square edges because it is a full-height panel against the viewport. */
        /* At lg+ the FIELD no longer covers the whole column: the founder's
           note is that the boxed sidebar should END at Settings, with the foot
           cluster standing beneath it on the canvas. So from lg up this aside
           is pure layout and the rounded field (white by day, the office's deep colour at night) is an inner wrapper in
           sidebar.tsx around the mark and the nav only. The DRAWER keeps the
           full-height navy: it is a panel against the viewport, and a floating
           navy box inside a white sheet is not a drawer. */
        "group/rail flex h-full flex-col items-center",
        "max-lg:bg-rail max-lg:text-rail-foreground",
        RAIL_PAD_BLOCK,
        RAIL_GAP,
        // The drawer's own plane, below lg only.
        "max-lg:h-svh max-lg:w-full max-lg:items-stretch max-lg:px-3 max-lg:shadow-[0_2px_10px_rgb(0_0_0/0.03)]", /* matched to the lg sidebar's softened whisper */
        /* The rail used to be sticky here so it could ride out a long page.
           The shell is VIEWPORT-LOCKED at lg+ now (note 18: pages scroll
           inside <main>), so the canvas never scrolls and sticky had nothing
           left to do — it is gone. The explicit height stays: the viewport
           minus the shell's two lg:p-6 margins IS the canvas height, so the
           foot cluster — sign out and the person — always ends exactly at the
           panel's bottom edge. */
        "lg:h-[calc(100svh-3rem)] lg:shrink-0 lg:self-start",
        /* Width is the only thing that moves, it moves once per click, and it
           moves inside the 150-250ms band the brief allows for a surface
           opening or closing. Reduced motion gets the new width instantly.

           BOTH widths live in this one always-present ruleset, switched by
           the aside's own data-expanded attribute rather than by swapping
           class strings per render (founder: expanding animated, collapsing
           snapped). One attribute toggling against one static declaration
           means the collapse direction rides the exact same transition as
           the expand by construction — there is no second class list for it
           to miss. Written literally rather than from RAIL_WIDTH_* because
           Tailwind generates from source text, and these are the same w-21
           and w-64 those constants carry (rail-metrics.ts). */
        "lg:w-21 lg:data-[expanded]:w-64",
        /* ASYMMETRIC ON PURPOSE (founder, fourth report: collapsing still
           read as sudden). A CSS transition takes the duration of the state it
           is moving TO, so the base value below is the COLLAPSE and the
           data-expanded value is the EXPAND. They were both 200ms, but the two
           directions are not perceived equally: expanding reads as 340ms of
           motion because the labels fade in AFTER the rail opens (140ms delay
           + 200ms fade), while collapsing finished in a flat 200ms with the
           words already gone. Giving the collapse 320ms, and an ease that
           leaves slowly, makes the two directions feel like one gesture. */
        "lg:transition-[width] lg:duration-[320ms] lg:ease-[cubic-bezier(0.32,0.72,0,1)]",
        "lg:data-[expanded]:duration-200 lg:data-[expanded]:ease-out",
        "motion-reduce:lg:transition-none",
      )}
    >
      {children}
    </aside>
  )
}

/**
 * THE EXPAND AFFORDANCE — the answer to "icon-only is the design, but an
 * untrained 55-year-old has to operate it".
 *
 * It is the first control in the rail's foot cluster, drawn in the same 48px
 * circle as sign-out and the person beside it, so it belongs to the design
 * rather than sitting on top of it. It states what it does in three places at
 * once: an aria-label, a tooltip that opens on focus as well as hover, and —
 * once the rail is open — a visible word beside it.
 *
 * The glyph is a panel, not a chevron: it says WHAT it acts on rather than
 * which way it will travel, which is the one thing a chevron gets wrong in a
 * mirrored layout. It flips under RTL so the shaded edge stays the edge the
 * rail actually lives on.
 */
export const SidebarExpandToggle = ({ className }: { className?: string }) => {
  const { expanded, toggle } = useSidebar()
  const t = useTranslations("chrome")
  const label = t(expanded ? "sidebarCollapse" : "sidebarExpand")
  const side = useRailTooltipSide()

  return (
    <Tooltip content={label} side={side}>
      <button
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-expanded={expanded}
        aria-controls="workspace-rail"
        className={cn(
          RAIL_BUTTON_SKIN,
          RAIL_FOOT_BUTTON,
          /* No tone override any more: RAIL_BUTTON_SKIN carries the rail's own
             quiet tone, and --tertiary-foreground is a warm grey for a beige
             page that measured 2.4:1 on the navy this now sits on. */
          "group-data-[expanded]/rail:w-full group-data-[expanded]/rail:justify-start group-data-[expanded]/rail:gap-1",
          className,
        )}
      >
        {/* The same square the pill's buttons use, so this glyph is in the one
            icon column with them once the labels are on. */}
        <span className={RAIL_FOOT_GLYPH_BOX}>
          <PanelLeftIcon className={cn(RAIL_GLYPH, "rtl:-scale-x-100")} aria-hidden />
        </span>
        {/* Mounted at both widths and animated in BOTH directions (founder,
            note 15): `hidden` is what made the collapse go BOOM while the
            expand looked gradual. The accessible name is the aria-label at
            every width, so this span stays aria-hidden either way. */}
        <span aria-hidden className={RAIL_FOOT_LABEL}>
          <span className={RAIL_FOOT_LABEL_TEXT}>{label}</span>
        </span>
      </button>
    </Tooltip>
  )
}
