"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { XIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

import {
  RAIL_BUTTON_SKIN,
  RAIL_FOOT_BUTTON,
  RAIL_FOOT_GLYPH_BOX,
  RAIL_FOOT_LABEL,
  RAIL_FOOT_LABEL_TEXT,
  RAIL_NAV_LABEL,
} from "./rail-metrics"
import { useDrawerControls } from "./mobile-drawer"
import { useRailTooltipSide, useSidebar } from "./sidebar-state"

/*
 * THE GUIDE — the question mark under the rail, and what it runs.
 *
 * The founder asked for "a semi tutorial guidance with tabs to choose options,
 * and it will point on the page itself what is this and what is that". That is
 * exactly the shape: the ? opens a small card of TOPICS; picking one walks a
 * sequence of STEPS, and each step finds its subject on the live page (any
 * element carrying data-tour="…"), scrolls it into view, cuts a spotlight
 * around it and says one plain thing about it beside it.
 *
 * A step whose subject is not on the current page is SKIPPED, not broken —
 * the same topic works from any screen, and a role that cannot see a control
 * simply never hears about it. Everything is measured from live rects in
 * physical coordinates, so Arabic runs identically with no mirroring math.
 */

type Step = { target: string; key: string }
type Topic = { key: string; steps: Step[] }

/** The topics, in the order they are offered. Copy lives under `tour.*`. */
const TOPICS: Topic[] = [
  {
    key: "navigate",
    steps: [
      { target: "rail", key: "rail" },
      { target: "scope", key: "scope" },
      { target: "search", key: "search" },
      { target: "create", key: "create" },
      { target: "bell", key: "bell" },
    ],
  },
  {
    key: "dashboard",
    steps: [
      { target: "kpis", key: "kpis" },
      { target: "scope", key: "scopeFilter" },
      { target: "create", key: "record" },
      { target: "rail", key: "deeper" },
    ],
  },
]

type Rect = { top: number; left: number; width: number; height: number }

export const HelpTour = ({ railRow = false }: { railRow?: boolean } = {}) => {
  const t = useTranslations("tour")
  const side = useRailTooltipSide()
  const { expanded } = useSidebar()
  /* On phones and tablets this launcher lives INSIDE the drawer — a tour
     that starts while the drawer is still open points at a covered page
     (founder: "it starts guiding while the sidebar is open, which is
     confusing"). Opening the guide closes the drawer first. */
  const drawer = useDrawerControls()

  const [open, setOpen] = React.useState(false)
  const [topic, setTopic] = React.useState<Topic | null>(null)
  const [index, setIndex] = React.useState(0)
  const [rect, setRect] = React.useState<Rect | null>(null)
  /* the rail tooltip's own bit: the tooltip is mounted at BOTH rail widths now
     and silenced by state, never by unmounting — see the return below */
  const [tipOpen, setTipOpen] = React.useState(false)
  const cardRef = React.useRef<HTMLDivElement>(null)

  /* the steps of the running topic that exist on THIS page, resolved fresh at
     start so a topic never counts controls the page does not have */
  const [liveSteps, setLiveSteps] = React.useState<Step[]>([])

  const close = React.useCallback(() => {
    setOpen(false)
    setTopic(null)
    setIndex(0)
    setRect(null)
  }, [])

  const start = React.useCallback((picked: Topic) => {
    /* A step's subject must EXIST and be findable on screen. Existence
       alone lied on phones: the rail lives in the (now closed) drawer,
       translated off-canvas — its rect sits entirely outside the viewport
       horizontally, and spotlighting it dimmed the page around nothing.
       Vertical off-screen is fine (the step scrolls to it); horizontal
       off-screen or zero-size means "not on this device's screen". */
    const present = picked.steps.filter((step) => {
      const el = document.querySelector(`[data-tour="${step.target}"]`)
      if (!el) return false
      const r = el.getBoundingClientRect()
      if (r.width < 4 || r.height < 4) return false
      if (r.right <= 0 || r.left >= window.innerWidth) return false
      return true
    })
    if (!present.length) return
    setTopic(picked)
    setLiveSteps(present)
    setIndex(0)
  }, [])

  /* measure the current step's subject, and keep measuring while the page
     moves under it — scroll, resize, the rail expanding */
  React.useEffect(() => {
    if (!topic) return
    const step = liveSteps[index]
    if (!step) return
    const el = document.querySelector(`[data-tour="${step.target}"]`)
    if (!el) {
      setRect(null)
      return
    }
    el.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior })
    let raf = 0
    const measure = () => {
      const r = el.getBoundingClientRect()
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height })
    }
    measure()
    const onMove = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measure)
    }
    window.addEventListener("scroll", onMove, true)
    window.addEventListener("resize", onMove)
    cardRef.current?.focus()
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("scroll", onMove, true)
      window.removeEventListener("resize", onMove)
    }
  }, [topic, index, liveSteps])

  React.useEffect(() => {
    if (!open && !topic) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, topic, close])

  const step = topic ? liveSteps[index] : null

  /* the explainer card sits under its subject when there is room, above it
     otherwise, and never leaves the viewport on the inline axis */
  const cardPos = (() => {
    if (!rect) return null
    const vw = window.innerWidth
    const vh = window.innerHeight
    const width = Math.min(340, vw - 24)
    const below = rect.top + rect.height + 14
    const top = below + 180 < vh ? below : Math.max(12, rect.top - 194)
    const left = Math.min(Math.max(12, rect.left), vw - width - 12)
    return { top, left, width }
  })()

  const overlay =
    typeof document === "undefined"
      ? null
      : createPortal(
          <>
            {/* the topic picker */}
            {open && !topic ? (
              <div
                role="dialog"
                aria-modal="true"
                aria-label={t("title")}
                className="fixed inset-0 z-[100] flex items-center justify-center bg-[oklch(0.15_0.02_250/45%)] p-4"
                onClick={close}
              >
                <div
                  className="bg-popover text-popover-foreground w-full max-w-md rounded-2xl p-6 shadow-xl"
                  onClick={(event) => event.stopPropagation()}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h2 className="text-lg font-semibold">{t("title")}</h2>
                      <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                        {t("intro")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={close}
                      aria-label={t("closeLabel")}
                      className="text-muted-foreground hover:text-foreground -m-1 flex rounded-full p-1 pointer-coarse:-m-2 pointer-coarse:size-11 pointer-coarse:items-center pointer-coarse:justify-center pointer-coarse:p-0"
                    >
                      <XIcon className="size-5" aria-hidden />
                    </button>
                  </div>
                  <div className="mt-5 grid gap-2.5">
                    {TOPICS.map((candidate) => (
                      <button
                        key={candidate.key}
                        type="button"
                        onClick={() => start(candidate)}
                        className="border-border hover:bg-accent rounded-xl border px-4 py-3 text-start transition-colors"
                      >
                        <span className="block text-sm font-medium">
                          {t(`topics.${candidate.key}.label`)}
                        </span>
                        <span className="text-muted-foreground mt-0.5 block text-xs leading-relaxed">
                          {t(`topics.${candidate.key}.blurb`)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {/* the walk itself: spotlight + explainer */}
            {topic && step && rect && cardPos ? (
              <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label={t("title")}>
                {/* one box, its shadow is the dimmed page: the cutout can never
                    drift out of register with the subject it frames.
                    THE RING IS THE ORG PRIMARY (brand-colour law). It was a
                    hardcoded #c8d9e6 — the light palette's border hex — which
                    is a highlight no office chose and which, being pinned to
                    one palette, sat at barely 1.5:1 on the dimmed dark page.
                    --primary is measured against both palettes and repaints
                    with Branding, and pointing at something is exactly the
                    job the office's own colour should do. */}
                <div
                  aria-hidden
                  className="absolute rounded-xl ring-2 ring-primary"
                  style={{
                    top: rect.top - 6,
                    left: rect.left - 6,
                    width: rect.width + 12,
                    height: rect.height + 12,
                    boxShadow: "0 0 0 100vmax oklch(0.15 0.02 250 / 52%)",
                  }}
                />
                <div
                  ref={cardRef}
                  tabIndex={-1}
                  className="bg-popover text-popover-foreground absolute rounded-xl p-4 shadow-xl outline-none"
                  style={cardPos}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-semibold">
                      {t(`topics.${topic.key}.steps.${step.key}.title`)}
                    </p>
                    <button
                      type="button"
                      onClick={close}
                      aria-label={t("closeLabel")}
                      className="text-muted-foreground hover:text-foreground -m-1 flex rounded-full p-1 pointer-coarse:-m-2 pointer-coarse:size-11 pointer-coarse:items-center pointer-coarse:justify-center pointer-coarse:p-0"
                    >
                      <XIcon className="size-4" aria-hidden />
                    </button>
                  </div>
                  <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">
                    {t(`topics.${topic.key}.steps.${step.key}.body`)}
                  </p>
                  <div className="mt-4 flex items-center justify-between gap-3">
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {t("stepOf", { current: index + 1, total: liveSteps.length })}
                    </span>
                    <span className="flex gap-2">
                      {index > 0 ? (
                        <button
                          type="button"
                          onClick={() => setIndex((v) => v - 1)}
                          className="border-border hover:bg-accent rounded-full border px-3.5 py-1.5 text-xs font-medium"
                        >
                          {t("back")}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() =>
                          index + 1 < liveSteps.length ? setIndex((v) => v + 1) : close()
                        }
                        className="bg-primary text-primary-foreground rounded-full px-3.5 py-1.5 text-xs font-medium"
                      >
                        {index + 1 < liveSteps.length ? t("next") : t("done")}
                      </button>
                    </span>
                  </div>
                </div>
              </div>
            ) : null}
          </>,
          document.body
        )

  /* railRow: dressed exactly like a NavLink row, for a launcher that lives
     INSIDE the navy pill among the destinations (the founder's placement —
     beneath Settings, at the pill's foot). The default dress is the foot
     cluster's 48px circle, kept for any other surface that mounts this. */
  /* The guide is a bare question mark among the circled destinations —
     quieter than a door, because it is not one — but its BOX is a NavLink's
     to the pixel (founder, notes 34/35: the founder measures the hover
     circle's distance to the pill edges by eye, so "almost the same" reads
     as wrong). The row wears the same RAIL_BUTTON_SKIN with the same
     hover-moved-to-the-circle overrides, the same h-full slot in the same
     fixed h-14 li, and the circle span carries NavLink's exact
     aspect-square h-full max-h-15 recipe — one geometry, so the two hover
     circles are concentric with the pill column by construction. The click
     wiggle note 46 asked for is gone (the founder reversed it). */
  const button = railRow ? (
    <button
      type="button"
      onClick={() => {
        drawer?.setOpen(false)
        setOpen(true)
      }}
      aria-label={t("openLabel")}
      className={cn(
        RAIL_BUTTON_SKIN,
        "group hover:bg-transparent focus-visible:bg-transparent",
        "h-full min-h-0 w-full",
        "group-data-[expanded]/rail:justify-start group-data-[expanded]/rail:gap-1"
      )}
    >
      {/* shrink-0 + the mounted label: NavLink's note-15 geometry to the
          pixel, because the founder measures this circle against the rows
          above it by eye. */}
      <span
        data-rail-circle
        className="flex aspect-square h-full max-h-15 min-h-0 shrink-0 items-center justify-center rounded-full group-hover:bg-rail-accent group-focus-visible:bg-rail-accent"
      >
        <span aria-hidden className="font-heading text-xl leading-none font-medium">
          ?
        </span>
      </span>
      <span className={cn(RAIL_NAV_LABEL, "group-data-[expanded]/rail:pe-4")}>
        {t("openLabel")}
      </span>
    </button>
  ) : (
    <button
      type="button"
      onClick={() => {
        drawer?.setOpen(false)
        setOpen(true)
      }}
      aria-label={t("openLabel")}
      className={cn(
        RAIL_BUTTON_SKIN,
        RAIL_FOOT_BUTTON,
        "group-data-[expanded]/rail:w-full group-data-[expanded]/rail:justify-start group-data-[expanded]/rail:gap-1"
      )}
    >
      <span className={RAIL_FOOT_GLYPH_BOX}>
        <span aria-hidden className="font-heading text-xl leading-none font-medium">?</span>
      </span>
      {/* note 15: mounted and animated both ways, never `hidden` */}
      <span aria-hidden className={RAIL_FOOT_LABEL}>
        <span className={RAIL_FOOT_LABEL_TEXT}>{t("openLabel")}</span>
      </span>
    </button>
  )

  return (
    <>
      {/* ONE TREE AT BOTH WIDTHS (founder, note 14). This was
          `expanded ? button : <Tooltip>{button}</Tooltip>`, and swapping the
          element TYPE at a position makes React delete the button and mount a
          replacement — a brand-new node has no previous computed style, so its
          label's opacity transition had nothing to run from and the guide row
          snapped shut with the rest of the rail. The tooltip stays mounted and
          is silenced by state instead; nav-link.tsx carries the full note. */}
      <Tooltip
        content={t("openLabel")}
        side={side}
        open={!expanded && tipOpen}
        onOpenChange={(next) => setTipOpen(!expanded && next)}
      >
        {button}
      </Tooltip>
      {overlay}
    </>
  )
}
