"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { PaletteIcon, RefreshCwIcon, XIcon } from "lucide-react"

import { signOut } from "@/app/(auth)/actions"
import { morphTheme, snapshotThemeVars, themeVarsFor } from "@/components/onboarding/theme-morph"
import { useReducedMotion } from "@/components/onboarding/use-reduced-motion"

import { applyDemoBrand } from "./demo-brand-actions"

import {
  answerOtherTabs,
  askOwnerTab,
  demoFarewell,
  demoSignal,
  readTicket,
  wipeDevice,
  writeTicket,
} from "./tab-ticket"

/** Heartbeat while the page is open: well inside the ten-minute grace the
    server gives a farewell, so a second tab closing never ends a copy the
    first is still using. */
const HEARTBEAT_MS = 4 * 60 * 1000

type Colours = { primary: string; accent: string }

type Props = {
  sandboxId: string
  joinUrl: string
  /** The copy's colours now, and the ones the demo office was made with. */
  colours: { current: Colours; original: Colours }
  /** The Branding tab's six palettes, one tap each. */
  presets: (Colours & { key: string; name: string })[]
  labels: {
    badge: string
    note: string
    switchRole: string
    join: string
    brand: string
    brandTitle: string
    brandBody: string
    primary: string
    accent: string
    apply: string
    applying: string
    reset: string
    close: string
    failed: string
  }
}

const ColourField = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-xs text-muted-foreground">{label}</span>
    <span className="flex items-center gap-2 rounded-xl bg-muted px-2 py-1.5">
      <input
        type="color"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="size-8 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0"
      />
      <span className="numeric text-sm uppercase" dir="ltr">
        {value}
      </span>
    </span>
  </label>
)

/**
 * The demo's one piece of chrome: a small pill floating at the bottom centre
 * of every workspace and portal page inside a visitor's private copy. It FLOATS
 * rather than taking a row, because the staff shell is viewport-locked to one
 * screen (founder, note 18) and a banner row would push the dashboard past it.
 *
 * It also runs the tab's side of the lifetime contract (see tab-ticket.ts):
 * confirm this tab owns the copy (or adopt it from the tab that does), keep it
 * alive while open, and say goodbye on the way out.
 */
export const DemoBarClient = ({ sandboxId, joinUrl, colours, presets, labels }: Props) => {
  const ending = useRef(false)
  const [brandOpen, setBrandOpen] = useState(false)
  const [primary, setPrimary] = useState(colours.current.primary)
  const [accent, setAccent] = useState(colours.current.accent)
  const [brandFailed, setBrandFailed] = useState(false)
  const [applying, startApplying] = useTransition()
  const reduced = useReducedMotion()

  /* "Your colours" (founder, 3 Oct 2026): the white label is the point of the
     product, so a visitor tries it from wherever they are in the demo, as any
     persona. The copy repaints for every page and portal; Reset brings back
     the colours the demo office was made with. */
  const paint = (next: Colours) =>
    startApplying(async () => {
      setBrandFailed(false)
      const result = await applyDemoBrand(next.primary, next.accent)
      if (!result.ok) {
        setBrandFailed(true)
        return
      }
      setBrandOpen(false)
      // Repaint the page in place, exactly as the Branding tab does: the same
      // --org-* set the root layout writes, morphed over 400ms (instant under
      // reduced motion). Every later page renders the new colours from the
      // server, which the action's revision cookie keeps current.
      const to = themeVarsFor(next.primary, next.accent)
      morphTheme(snapshotThemeVars(Object.keys(to)), to, { reduced })
      // The revision stamp stampOrgRevision() would set (ORG_REVISION_COOKIE in
      // lib/supabase/org-lookup.ts: "lucent_org_rev", 5 minutes, readable on
      // purpose), set here so the save itself stays a plain, fast action.
      document.cookie = `lucent_org_rev=${Date.now()}; path=/; max-age=300; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`
    })

  useEffect(() => {
    let cancelled = false
    const stopAnswering = answerOtherTabs()

    const endHere = async () => {
      if (ending.current) return
      ending.current = true
      await demoSignal("end")
      wipeDevice()
      window.location.replace("/login?ended=1")
    }

    const confirmOwnership = async () => {
      const mine = readTicket()
      if (mine?.id === sandboxId) {
        void demoSignal("alive", mine)
        return
      }
      // Not this tab's copy on record: a link opened in a new tab (same visit —
      // the owning tab hands its ticket over), or a tab reopened after closing
      // (nobody answers — the visit is over).
      const adopted = await askOwnerTab(sandboxId)
      if (cancelled) return
      if (adopted) {
        writeTicket(adopted)
        void demoSignal("alive", adopted)
      } else {
        await endHere()
      }
    }
    void confirmOwnership()

    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === "visible") void demoSignal("alive", readTicket())
    }, HEARTBEAT_MS)

    const onHide = () => {
      if (!ending.current) demoFarewell(readTicket())
    }
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) void demoSignal("alive", readTicket())
    }
    window.addEventListener("pagehide", onHide)
    window.addEventListener("pageshow", onShow)

    return () => {
      cancelled = true
      stopAnswering()
      window.clearInterval(heartbeat)
      window.removeEventListener("pagehide", onHide)
      window.removeEventListener("pageshow", onShow)
    }
  }, [sandboxId])

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex flex-col items-center gap-2 px-4 print:hidden">
      {brandOpen && (
        <div
          role="dialog"
          aria-label={labels.brandTitle}
          onKeyDown={(event) => {
            if (event.key === "Escape") setBrandOpen(false)
          }}
          className="pointer-events-auto w-full max-w-sm rounded-2xl bg-card p-4 text-sm text-card-foreground shadow-lg ring-1 ring-border"
        >
          <div className="flex items-start justify-between gap-3">
            <p className="font-medium">{labels.brandTitle}</p>
            <button
              type="button"
              onClick={() => setBrandOpen(false)}
              aria-label={labels.close}
              className="-me-1 -mt-1 inline-flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              <XIcon aria-hidden className="size-4" />
            </button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{labels.brandBody}</p>
          <div className="mt-3 grid grid-cols-6 gap-1.5">
            {presets.map((preset) => {
              const selected =
                preset.primary.toLowerCase() === primary.toLowerCase() && preset.accent.toLowerCase() === accent.toLowerCase()
              return (
                <button
                  key={preset.key}
                  type="button"
                  aria-pressed={selected}
                  aria-label={preset.name}
                  title={preset.name}
                  disabled={applying}
                  onClick={() => {
                    setPrimary(preset.primary)
                    setAccent(preset.accent)
                    paint(preset)
                  }}
                  className={
                    "flex h-10 items-center justify-center gap-0.5 rounded-lg border transition-colors disabled:opacity-60 " +
                    (selected ? "border-brand-ink ring-2 ring-ring" : "border-border hover:bg-muted")
                  }
                >
                  <span className="size-3.5 rounded-full" style={{ backgroundColor: preset.primary }} />
                  <span className="size-3.5 rounded-full" style={{ backgroundColor: preset.accent }} />
                </button>
              )
            })}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <ColourField label={labels.primary} value={primary} onChange={setPrimary} />
            <ColourField label={labels.accent} value={accent} onChange={setAccent} />
          </div>
          {brandFailed && (
            <p role="alert" className="mt-2 text-xs text-destructive-ink">
              {labels.failed}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              disabled={applying}
              onClick={() => {
                setPrimary(colours.original.primary)
                setAccent(colours.original.accent)
                paint(colours.original)
              }}
              className="inline-flex h-9 items-center rounded-full px-4 font-medium text-muted-foreground transition-colors hover:bg-muted disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-ring"
            >
              {labels.reset}
            </button>
            <button
              type="button"
              disabled={applying}
              onClick={() => paint({ primary, accent })}
              className="inline-flex h-9 items-center rounded-full bg-primary px-4 font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {applying ? labels.applying : labels.apply}
            </button>
          </div>
        </div>
      )}
      <div
        role="region"
        aria-label={labels.badge}
        className="pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-card py-1.5 ps-4 pe-1.5 text-sm text-card-foreground shadow-lg ring-1 ring-border"
      >
        <span className="flex shrink-0 items-center gap-2 font-medium">
          <span aria-hidden className="size-2 rounded-full bg-primary" />
          {labels.badge}
        </span>
        <span className="hidden truncate text-muted-foreground md:inline">{labels.note}</span>
        <button
          type="button"
          onClick={() => setBrandOpen((open) => !open)}
          aria-expanded={brandOpen}
          aria-label={labels.brand}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-muted px-3 font-medium text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:px-4"
        >
          <PaletteIcon aria-hidden className="size-3.5" />
          <span className="hidden sm:inline">{labels.brand}</span>
        </button>
        <form action={signOut} className="shrink-0">
          <button
            type="submit"
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-muted px-4 font-medium text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <RefreshCwIcon aria-hidden className="size-3.5" />
            {labels.switchRole}
          </button>
        </form>
        <a
          href={joinUrl}
          className="inline-flex h-9 shrink-0 items-center rounded-full bg-primary px-4 font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {labels.join}
        </a>
      </div>
    </div>
  )
}
