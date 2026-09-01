"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"

import { BRAND_PRESETS } from "@/components/settings/palette-presets"
import { BrandPreview } from "@/components/settings/brand-preview"
import { DEFAULT_CANVAS } from "@/components/theme/contrast"
import { CONTROL_TRIGGER } from "@/components/ui/control"
import { Label } from "@/components/ui/label"
import type { ColourPair } from "@/lib/branding/extract-colours"
import { cn } from "@/lib/utils"

/**
 * The brand colour picker (§6, §8.14 step 4): colours found in the uploaded
 * logo offered first when there are any, six preset palettes as large swatches,
 * a custom picker for each of primary and accent, and — note 30 — the
 * BACKGROUND, so an office whose white-label identity is not warm beige can
 * bring its own ground. The live preview is the SAME contrast maths the
 * workspace ships — resolveBrandTheme and resolveCanvasTheme, rendered for both
 * palettes by BrandPreview — so what the owner sees is what the sidebar,
 * buttons and canvas will become. The row stores the RAW choices; the layout
 * re-fits them on every request exactly as the preview does.
 */

/**
 * The native colour input, dressed so the frame and the colour inside it agree
 * (founder note 30: "the color selector's edges are round but the color inside
 * is square — make both round so they match"). The control's own UA styles draw
 * the swatch as a padded rectangle inside whatever frame the page gives it, so
 * both halves are rounded together: the input is a circle, and the vendor
 * swatch pseudo-elements are stripped of their padding and border and rounded
 * to the same radius. The edge is `border-border` — the one quiet field
 * hairline note 32b unified every control on, so the swatch's frame matches
 * the inputs and selects standing around it instead of wearing the old heavy
 * blue-ish `border-input`.
 */
const SWATCH = cn(
  "size-7 shrink-0 cursor-pointer appearance-none overflow-hidden rounded-full",
  "border border-border bg-transparent p-0",
  "[&::-webkit-color-swatch-wrapper]:rounded-full [&::-webkit-color-swatch-wrapper]:p-0",
  "[&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0",
  "[&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-0"
)

/**
 * The pill the swatch and its hex readout sit in: the one control skin, the
 * same dress the dashboard's filter menus wear, so the pickers stop being a
 * one-off invention. The whole pill is a <label>, so the circle is not a
 * seven-millimetre target on its own — clicking anywhere on it opens the
 * native picker.
 */
const PICKER_PILL = cn(CONTROL_TRIGGER, "inline-flex w-fit cursor-pointer items-center gap-2.5")

export const ColourPicker = ({
  initialPrimary,
  initialAccent,
  initialBackground = DEFAULT_CANVAS,
  extracted = [],
  onPairChange,
  onBackgroundChange,
}: {
  initialPrimary: string
  initialAccent: string
  /** The chosen canvas, or the wool default when the office never chose one. */
  initialBackground?: string
  /** Primary/accent pairs sampled from the logo, offered ahead of the presets. */
  extracted?: ColourPair[]
  /** Reports every change so the form can morph the workspace on save. */
  onPairChange?: (pair: ColourPair) => void
  /** Same contract for the ground: the form morphs the canvas tokens too. */
  onBackgroundChange?: (background: string) => void
}) => {
  const t = useTranslations("property.settings.branding")
  const [primary, setPrimaryState] = useState(initialPrimary)
  const [accent, setAccentState] = useState(initialAccent)
  const [background, setBackgroundState] = useState(initialBackground)

  const setPair = (nextPrimary: string, nextAccent: string) => {
    setPrimaryState(nextPrimary)
    setAccentState(nextAccent)
    onPairChange?.({ primary: nextPrimary, accent: nextAccent })
  }

  const setBackground = (next: string) => {
    setBackgroundState(next)
    onBackgroundChange?.(next)
  }

  const isPair = (pair: ColourPair) =>
    pair.primary.toLowerCase() === primary.toLowerCase() &&
    pair.accent.toLowerCase() === accent.toLowerCase()

  const activePreset = BRAND_PRESETS.find(isPair)
  const backgroundIsDefault =
    background.toLowerCase() === DEFAULT_CANVAS.toLowerCase()

  return (
    <div className="flex flex-col gap-6">
      {/* The raw choices; the row stores these and the layout fits them live.
          background_color always posts — the action decides whether the row
          can carry it yet (0037), never this form. */}
      <input type="hidden" name="primary_color" value={primary} />
      <input type="hidden" name="accent_color" value={accent} />
      <input type="hidden" name="background_color" value={background} />

      {extracted.length > 0 && (
        <div className="flex flex-col gap-2.5">
          <Label>{t("fromLogo")}</Label>
          <div className="flex flex-wrap gap-2">
            {extracted.map((pair, index) => {
              const selected = isPair(pair)
              return (
                <button
                  key={`extracted-${index}`}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`${pair.primary} / ${pair.accent}`}
                  onClick={() => setPair(pair.primary, pair.accent)}
                  className={cn(
                    "flex h-12 w-20 items-stretch overflow-hidden rounded-md border-2 transition-colors",
                    selected ? "border-brand-ink ring-2 ring-ring" : "border-border hover:border-muted-foreground"
                  )}
                >
                  <span className="flex-[2]" style={{ backgroundColor: pair.primary }} />
                  <span className="flex-1" style={{ backgroundColor: pair.accent }} />
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2.5">
        <Label>{t("presets")}</Label>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {BRAND_PRESETS.map((preset) => {
            const selected = activePreset?.key === preset.key
            return (
              <button
                key={preset.key}
                type="button"
                aria-pressed={selected}
                aria-label={t(`presetNames.${preset.key}`)}
                onClick={() => setPair(preset.primary, preset.accent)}
                className={cn(
                  "flex h-12 items-center justify-center gap-1 rounded-md border transition-colors",
                  selected ? "border-brand-ink ring-2 ring-ring" : "border-border"
                )}
              >
                <span
                  className="size-5 rounded-full"
                  style={{ backgroundColor: preset.primary }}
                />
                <span
                  className="size-5 rounded-full"
                  style={{ backgroundColor: preset.accent }}
                />
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="primary-pick">{t("primary")}</Label>
          <label className={PICKER_PILL}>
            <input
              id="primary-pick"
              type="color"
              value={primary}
              onChange={(e) => setPair(e.target.value, accent)}
              className={SWATCH}
            />
            <span className="font-mono text-2xs text-muted-foreground" dir="ltr">
              {primary.toUpperCase()}
            </span>
          </label>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="accent-pick">{t("accent")}</Label>
          <label className={PICKER_PILL}>
            <input
              id="accent-pick"
              type="color"
              value={accent}
              onChange={(e) => setPair(primary, e.target.value)}
              className={SWATCH}
            />
            <span className="font-mono text-2xs text-muted-foreground" dir="ltr">
              {accent.toUpperCase()}
            </span>
          </label>
        </div>
        {/* The ground itself (note 30). Its reset is a quiet text action rather
            than a fourth swatch: "back to Lucent's wool" is an undo, not a
            colour in the office's palette. */}
        <div className="flex flex-col gap-2">
          <Label htmlFor="background-pick">{t("background")}</Label>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <label className={PICKER_PILL}>
              <input
                id="background-pick"
                type="color"
                value={background}
                onChange={(e) => setBackground(e.target.value)}
                className={SWATCH}
              />
              <span className="font-mono text-2xs text-muted-foreground" dir="ltr">
                {background.toUpperCase()}
              </span>
            </label>
            {!backgroundIsDefault && (
              <button
                type="button"
                onClick={() => setBackground(DEFAULT_CANVAS)}
                className="text-xs text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
              >
                {t("backgroundReset")}
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t("backgroundHint")}</p>

      {/* Live preview: the whole miniature workspace, on both palettes, through
          the shipping contrast solver — seen BEFORE saving (§12), the chosen
          ground included. */}
      <div className="flex flex-col gap-2.5">
        <Label>{t("preview")}</Label>
        <BrandPreview primary={primary} accent={accent} background={background} />
        <p className="text-xs text-muted-foreground">{t("contrastNote")}</p>
      </div>
    </div>
  )
}
