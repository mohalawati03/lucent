"use client"

import * as React from "react"
import { Palette } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * The same six white-label palettes the home page's brand studio offers,
 * kept in step by hand — the two stages tell one story ("your color, not
 * ours"), so a palette added or tuned there is added or tuned here. The
 * values are used only inside the mock.
 */
const PALETTES = [
  { key: "sapphire", main: "oklch(0.55 0.16 255)", soft: "oklch(0.93 0.03 250)", ink: "oklch(0.32 0.09 255)" },
  { key: "violet", main: "oklch(0.55 0.19 295)", soft: "oklch(0.93 0.035 295)", ink: "oklch(0.33 0.11 295)" },
  { key: "emerald", main: "oklch(0.6 0.13 165)", soft: "oklch(0.94 0.03 165)", ink: "oklch(0.34 0.07 165)" },
  { key: "amber", main: "oklch(0.72 0.14 70)", soft: "oklch(0.95 0.04 80)", ink: "oklch(0.4 0.09 60)" },
  { key: "rose", main: "oklch(0.62 0.17 15)", soft: "oklch(0.94 0.03 15)", ink: "oklch(0.37 0.1 15)" },
  { key: "graphite", main: "oklch(0.4 0.02 260)", soft: "oklch(0.93 0.005 260)", ink: "oklch(0.28 0.015 260)" },
] as const

type PaletteKey = (typeof PALETTES)[number]["key"]

export type BrandVignetteLabels = {
  initial: string
  office: string
  action: string
  caption: string
  hint: string
  paletteLabel: string
  paletteNames: Record<PaletteKey, string>
}

/**
 * The white-label vignette made interactive, on the home brand studio's
 * mechanism: the visitor picks a palette and the workspace mock puts it on,
 * colors gliding via CSS transitions on the changing values — breathing, not
 * traveling. Only the mock is aria-hidden; the swatches are real buttons and
 * speak for themselves.
 */
export function BrandVignetteStudio({ labels }: { labels: BrandVignetteLabels }) {
  const [paletteKey, setPaletteKey] = React.useState<PaletteKey>("sapphire")
  const palette = PALETTES.find((p) => p.key === paletteKey) ?? PALETTES[0]

  return (
    <div className="mx-auto max-w-xl">
      <div aria-hidden="true" className="glass rounded-2xl p-6">
        <div className="flex items-center gap-3">
          <span
            className="flex size-9 items-center justify-center rounded-full text-sm font-semibold text-white transition-colors duration-700"
            style={{ backgroundColor: palette.main }}
          >
            {labels.initial}
          </span>
          <span className="font-heading text-base font-medium">{labels.office}</span>
          <span className="text-muted-foreground ms-auto text-xs" dir="ltr">
            youroffice.com
          </span>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3">
          {[0, 1, 2].map((cell) => (
            <div
              key={cell}
              className="rounded-lg p-3 transition-colors duration-700"
              style={{ backgroundColor: palette.soft }}
            >
              <span
                className="block h-1.5 w-8 rounded-full transition-colors duration-700"
                style={{ backgroundColor: palette.main, opacity: 0.8 }}
              />
              <span
                className="mt-2 block h-2.5 w-12 max-w-full rounded-full transition-colors duration-700"
                style={{ backgroundColor: palette.ink, opacity: 0.4 }}
              />
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <span
            className="h-2 w-24 rounded-full transition-colors duration-700"
            style={{ backgroundColor: palette.main, opacity: 0.7 }}
          />
          <span
            className="rounded-full px-3.5 py-1.5 text-xs font-medium text-white transition-colors duration-700"
            style={{ backgroundColor: palette.main }}
          >
            {labels.action}
          </span>
        </div>
        <p className="text-muted-foreground mt-5 flex items-center justify-center gap-2 text-xs">
          <Palette className="text-ice size-3.5" />
          {labels.caption}
        </p>
      </div>

      <p className="text-muted-foreground mt-6 text-center text-sm text-balance">{labels.hint}</p>
      <div
        role="group"
        aria-label={labels.paletteLabel}
        className="mt-3 flex flex-nowrap items-center justify-center gap-1 sm:flex-wrap sm:gap-1.5"
      >
        {PALETTES.map((p) => {
          const active = p.key === paletteKey
          return (
            <button
              key={p.key}
              type="button"
              onClick={() => setPaletteKey(p.key)}
              aria-pressed={active}
              aria-label={labels.paletteNames[p.key]}
              className={cn(
                /* size-11 keeps a 44px touch target — this row lives on phones too */
                "flex size-10 items-center justify-center rounded-full transition-all duration-200 sm:size-11",
                active
                  ? "ring-2 ring-[var(--ice)] ring-offset-2 ring-offset-[var(--background)]"
                  : "hover:scale-110 motion-reduce:hover:scale-100"
              )}
            >
              <span
                className="size-6 rounded-full"
                style={{ backgroundColor: p.main }}
                aria-hidden="true"
              />
            </button>
          )
        })}
      </div>
    </div>
  )
}
