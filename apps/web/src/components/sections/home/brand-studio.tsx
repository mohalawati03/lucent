"use client"

import * as React from "react"
import { motion } from "motion/react"
import { Building2 } from "lucide-react"

import { Parallax } from "@/components/motion/parallax"
import { cn } from "@/lib/utils"

const EASE = [0.16, 1, 0.3, 1] as const

/**
 * Curated white-label palettes. Deliberately not all Lucent-ice — the whole
 * point of this stage is that the visitor's brand, whatever its color,
 * carries the product. Values are used only inside the preview mock.
 */
const PALETTES = [
  /* the DEFAULT is Lucent's own family (founder): lumen for the brand,
     the pastel veil for the soft surfaces, the family ink — so the resting
     preview is literally this site's palette until the visitor plays. */
  { key: "sapphire", main: "oklch(0.478 0.128 262.6)", soft: "oklch(0.905 0.028 262.6)", ink: "oklch(0.30 0.055 262.6)" },
  { key: "violet", main: "oklch(0.55 0.19 295)", soft: "oklch(0.93 0.035 295)", ink: "oklch(0.33 0.11 295)" },
  { key: "emerald", main: "oklch(0.6 0.13 165)", soft: "oklch(0.94 0.03 165)", ink: "oklch(0.34 0.07 165)" },
  { key: "amber", main: "oklch(0.72 0.14 70)", soft: "oklch(0.95 0.04 80)", ink: "oklch(0.4 0.09 60)" },
  { key: "rose", main: "oklch(0.62 0.17 15)", soft: "oklch(0.94 0.03 15)", ink: "oklch(0.37 0.1 15)" },
  { key: "graphite", main: "oklch(0.4 0.02 260)", soft: "oklch(0.93 0.005 260)", ink: "oklch(0.28 0.015 260)" },
] as const

export type StudioLabels = {
  hint: string
  paletteLabel: string
  paletteNames: Record<(typeof PALETTES)[number]["key"], string>
  productName: string
  domain: string
}

/**
 * The white-label studio, single-product edition: the platform's preview
 * sits on the start side; the visitor picks a palette on the end side and
 * the branded mock morphs with the choice — colors glide via CSS
 * transitions on the changing values. All copy arrives localized from the
 * server.
 */
export function BrandStudio({ labels }: { labels: StudioLabels }) {
  const [paletteKey, setPaletteKey] = React.useState<(typeof PALETTES)[number]["key"]>("sapphire")

  const palette = PALETTES.find((p) => p.key === paletteKey) ?? PALETTES[0]

  return (
    <div className="grid items-center gap-10 lg:grid-cols-12">
      {/* the preview — their platform, their color, their name; a quiet
          scroll drift gives the mock depth while the picker column stays still */}
      <Parallax y={18} className="lg:col-span-7">
        <div className="glass overflow-hidden rounded-2xl">
          {/* browser chrome */}
          <div className="border-border/60 flex items-center gap-3 border-b px-4 py-3">
            <span className="flex gap-1.5" aria-hidden="true">
              <i className="bg-border size-2.5 rounded-full" />
              <i className="bg-border size-2.5 rounded-full" />
              <i className="bg-border size-2.5 rounded-full" />
            </span>
            <span
              dir="ltr"
              className="bg-secondary text-muted-foreground mx-auto flex items-center gap-1.5 rounded-full px-4 py-1 text-xs"
            >
              <span
                className="size-1.5 rounded-full transition-colors duration-700"
                style={{ backgroundColor: palette.main }}
                aria-hidden="true"
              />
              {labels.domain}
            </span>
          </div>

          {/* the mock app */}
          <div className="flex" aria-hidden="true">
            {/* sidebar */}
            <div
              className="hidden w-40 shrink-0 flex-col gap-3 p-4 transition-colors duration-700 sm:flex"
              style={{ backgroundColor: palette.soft }}
            >
              <div className="flex items-center gap-2">
                <span
                  className="flex size-7 items-center justify-center rounded-lg text-white transition-colors duration-700"
                  style={{ backgroundColor: palette.main }}
                >
                  <Building2 className="size-4" />
                </span>
                <span
                  className="h-2 w-16 rounded-full transition-colors duration-700"
                  style={{ backgroundColor: palette.ink, opacity: 0.55 }}
                />
              </div>
              <div className="mt-3 space-y-2.5">
                {[0.9, 0.7, 0.8, 0.6, 0.75].map((w, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span
                      className="size-1.5 rounded-full transition-colors duration-700"
                      style={{ backgroundColor: palette.main, opacity: i === 0 ? 1 : 0.35 }}
                    />
                    <span
                      className="h-1.5 rounded-full transition-colors duration-700"
                      style={{
                        width: `${w * 4.5}rem`,
                        backgroundColor: palette.ink,
                        opacity: i === 0 ? 0.5 : 0.22,
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* main pane */}
            <div className="bg-background/60 min-h-64 flex-1 p-5">
              {/* dark mode swaps the deep ink for the palette's soft tint —
                  ink lightness (~0.3) vanishes on the dark pane */}
              <p
                className="font-heading text-(--studio-ink) dark:text-(--studio-ink-dark) text-sm font-medium transition-colors duration-700"
                style={
                  {
                    "--studio-ink": palette.ink,
                    "--studio-ink-dark": palette.soft,
                  } as React.CSSProperties
                }
              >
                {labels.productName}
              </p>

              <div className="mt-4 grid grid-cols-3 gap-3">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="rounded-lg p-3 transition-colors duration-700"
                    style={{ backgroundColor: palette.soft }}
                  >
                    <span
                      className="block h-1.5 w-8 rounded-full transition-colors duration-700"
                      style={{ backgroundColor: palette.main, opacity: 0.8 }}
                    />
                    <span
                      className="mt-2 block h-2.5 w-12 rounded-full transition-colors duration-700"
                      style={{ backgroundColor: palette.ink, opacity: 0.4 }}
                    />
                  </div>
                ))}
              </div>

              <div className="border-border/50 mt-4 rounded-lg border p-4">
                <div className="flex items-end gap-2.5" style={{ height: "5.5rem" }}>
                  {[0.45, 0.7, 0.55, 0.9, 0.65, 0.8, 0.5, 0.72].map((h, i) => (
                    <motion.span
                      key={i}
                      animate={{ height: `${h * 100}%` }}
                      transition={{ duration: 0.6, ease: EASE, delay: i * 0.03 }}
                      className="flex-1 rounded-t-md transition-colors duration-700"
                      style={{
                        backgroundColor: palette.main,
                        opacity: 0.25 + h * 0.65,
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </Parallax>

      {/* the choice */}
      <div className="lg:col-span-5">
        <p className="text-muted-foreground max-w-sm text-balance">{labels.hint}</p>
        <p className="text-eyebrow text-lumen mt-8">{labels.paletteLabel}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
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
                  /* size-11 keeps a 44px touch target — the same swatch the
                     platform page's brand vignette ships, so the two stages
                     press identically under a thumb */
                  "flex size-11 items-center justify-center rounded-full transition-all duration-200",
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
    </div>
  )
}
