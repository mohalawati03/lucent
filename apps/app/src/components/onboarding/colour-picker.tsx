"use client"

import { useId } from "react"

import { cn } from "@/lib/utils"

/**
 * Step 4's chooser: six preset palettes as large swatches, a custom picker, and
 * the colours pulled from his logo offered first when there are any ("we found
 * these in your logo", §8.14). Selecting anything calls onPick, and the parent
 * runs the 400ms morph and persists. Presentational only: no theme is applied
 * here, so the swatches show the palettes themselves rather than the live theme.
 */

export type ColourPair = { primary: string; accent: string }

/** Six distinct professional palettes. contrast.ts fits each to both grounds, so
 *  the hexes here are the office's brand, not the tuned tokens. */
export const PRESET_PALETTES: ColourPair[] = [
  { primary: "#0F766E", accent: "#14B8A6" },
  { primary: "#3730A3", accent: "#6366F1" },
  { primary: "#065F46", accent: "#10B981" },
  { primary: "#1E3A5F", accent: "#2563EB" },
  { primary: "#7F1D1D", accent: "#DC2626" },
  { primary: "#78350F", accent: "#D97706" },
]

const samePair = (a: ColourPair | null, b: ColourPair) =>
  a != null &&
  a.primary.toLowerCase() === b.primary.toLowerCase() &&
  a.accent.toLowerCase() === b.accent.toLowerCase()

type Props = {
  selected: ColourPair | null
  onPick: (pair: ColourPair) => void
  extracted: ColourPair[]
  presetLabel: string
  extractedLabel: string
  customLabel: string
  primaryLabel: string
  accentLabel: string
}

const Swatch = ({
  pair,
  active,
  onClick,
}: {
  pair: ColourPair
  active: boolean
  onClick: () => void
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    className={cn(
      "flex h-14 min-w-14 flex-1 items-stretch overflow-hidden rounded-lg border-2 transition-colors",
      active ? "border-foreground" : "border-border hover:border-muted-foreground"
    )}
  >
    <span className="flex-[2]" style={{ backgroundColor: pair.primary }} />
    <span className="flex-1" style={{ backgroundColor: pair.accent }} />
  </button>
)

export const ColourPicker = ({
  selected,
  onPick,
  extracted,
  presetLabel,
  extractedLabel,
  customLabel,
  primaryLabel,
  accentLabel,
}: Props) => {
  const primaryId = useId()
  const accentId = useId()
  const custom = selected ?? PRESET_PALETTES[0]

  return (
    <div className="flex flex-col gap-5">
      {extracted.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="label-caps text-muted-foreground">{extractedLabel}</p>
          <div className="flex flex-wrap gap-2">
            {extracted.map((pair, index) => (
              <Swatch
                key={`extracted-${index}`}
                pair={pair}
                active={samePair(selected, pair)}
                onClick={() => onPick(pair)}
              />
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <p className="label-caps text-muted-foreground">{presetLabel}</p>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {PRESET_PALETTES.map((pair, index) => (
            <Swatch
              key={`preset-${index}`}
              pair={pair}
              active={samePair(selected, pair)}
              onClick={() => onPick(pair)}
            />
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="label-caps text-muted-foreground">{customLabel}</p>
        <div className="flex flex-wrap items-center gap-4">
          <label htmlFor={primaryId} className="flex items-center gap-2 text-sm">
            <input
              id={primaryId}
              type="color"
              value={custom.primary}
              onChange={(event) =>
                onPick({ primary: event.target.value, accent: custom.accent })
              }
              className="h-10 w-14 cursor-pointer rounded-md border border-border bg-card pointer-coarse:h-11 pointer-coarse:w-16"
            />
            {primaryLabel}
          </label>
          <label htmlFor={accentId} className="flex items-center gap-2 text-sm">
            <input
              id={accentId}
              type="color"
              value={custom.accent}
              onChange={(event) =>
                onPick({ primary: custom.primary, accent: event.target.value })
              }
              className="h-10 w-14 cursor-pointer rounded-md border border-border bg-card pointer-coarse:h-11 pointer-coarse:w-16"
            />
            {accentLabel}
          </label>
        </div>
      </div>
    </div>
  )
}
