"use client"

import { useMemo } from "react"
import { useTranslations } from "next-intl"

import {
  resolveBrandTheme,
  resolveCanvasTheme,
  type Palette,
} from "@/components/theme/contrast"

/**
 * The Branding section's live preview (§6, §8.12): a miniature workspace —
 * the rail, a dashboard card with a chart, a selected row, a primary button and
 * an accent chip — rendered TWICE, once per palette, through the same contrast
 * solver the workspace ships (resolveBrandTheme). What the owner sees here is
 * exactly what saving will paint, on both light and dark screens, before
 * anything is stored.
 *
 * ── the rail was wrong, and it was the whole point ──────────────────────────
 *
 * This drew a WHITE sidebar with a pale brand strip in it: the chrome from
 * before ruling 1, when the rail was a white pill. The rail has been a DEEP
 * FIELD IN THE OFFICE'S OWN COLOUR for a while — the single largest surface
 * their colour controls — so the one screen whose entire job is "this is what
 * you are choosing" was showing them a workspace that no longer exists, and
 * showing it at the exact moment they were choosing the colour that paints it.
 *
 * It is `theme.rail` now, with `theme.railInk` glyph marks, a porcelain active
 * circle carrying `theme.railActiveInk`, and `theme.railBorder` hairlines on
 * the resting ones — every value straight out of the same resolveRail() the
 * root layout writes into `--org-rail-*`. A maroon office sees a maroon rail
 * here because it will get a maroon rail there; a pale-yellow one sees the dark
 * bronze the solver gives it rather than an unreadable primrose.
 *
 * The NEUTRAL surfaces are fixed hexes mirroring globals.css: the preview must
 * show BOTH palettes regardless of which one the viewer is currently in, so it
 * cannot read the live tokens. They have drifted once before and are re-pinned
 * to the shipped values below — the wool canvas (--page IS --canvas now), the
 * pure-white paper card, and the two token greys. If the globals.css neutrals
 * move, move these too.
 *
 * THE GROUND IS NO LONGER ALWAYS THESE VALUES (note 30): when the office chose
 * its own background, resolveCanvasTheme() — the exact solver the layout
 * stamps --org-canvas from — replaces the canvas per palette, so the preview
 * shows the ground the workspace will actually stand on, not the wool it
 * replaced.
 */

const SURFACES: Record<
  Palette,
  { page: string; canvas: string; card: string; hairline: string; bar: string; barSoft: string }
> = {
  light: {
    /* --page = --canvas (wool) / --card (paper), --hairline, and two greys for
       the marks that stand for text: --border and --secondary. */
    page: "#f5f1ea",
    canvas: "#f5f1ea",
    card: "#ffffff",
    hairline: "#dbe2e8",
    bar: "#c8d9e6",
    barSoft: "#f3f7fa",
  },
  dark: {
    /* --dark-page = --dark-canvas / --dark-card / --dark-border, and two dark
       greys for the text marks. */
    page: "#0f1a2b",
    canvas: "#0f1a2b",
    card: "#182740",
    hairline: "#26374e",
    bar: "#33414f",
    barSoft: "#242e38",
  },
}

/** Colour changes breathe rather than snap; stilled for reduced motion. */
const EASE = "transition-colors duration-300 motion-reduce:transition-none"

/** The twelve-month collections shape, as a share of the tallest bar. Fixed,
 *  because this is a colour preview and a moving chart would read as data. */
const BARS = [0.45, 0.6, 0.38, 0.72, 0.55, 0.9, 0.66] as const

const Panel = ({
  palette,
  primary,
  accent,
  background,
  label,
  buttonLabel,
  accentLabel,
  chartLabel,
  selectedLabel,
}: {
  palette: Palette
  primary: string
  accent: string
  background?: string
  label: string
  buttonLabel: string
  accentLabel: string
  chartLabel: string
  selectedLabel: string
}) => {
  const s = SURFACES[palette]
  const theme = useMemo(
    () => resolveBrandTheme(primary, accent, palette, background),
    [primary, accent, palette, background]
  )
  /* The chosen ground, contrast-fitted per palette by the same solver the
     layout stamps from; null (nothing chosen, or the wool itself) keeps the
     shipped surfaces. --page follows --canvas in both palettes, so one value
     paints both planes here exactly as one token does there. */
  const ground = useMemo(() => {
    const canvas = resolveCanvasTheme(background)
    if (!canvas) return null
    return palette === "light" ? canvas.light : canvas.dark
  }, [background, palette])

  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <figcaption className="text-2xs font-medium text-muted-foreground">{label}</figcaption>
      {/* The ground, and the canvas floating on it: the workspace's own three
          planes, at one sixth scale. h-54 now: note 42 stepped the ground
          p-2.5→p-3.5, the canvas p-2→p-3 and the mini card p-3.5→p-4, and
          note 41 asks the COLLECTIONS CARD itself for more inner room still,
          so the mini card steps p-4→p-5 below — the frame grows by the 8px
          that step spends, because note 73b already taught this card what
          happens when the fixed content stack stands taller than its frame:
          the overflow eats the padding it was given. */}
      <div
        className={`overflow-hidden rounded-xl p-3.5 ${EASE}`}
        style={{ backgroundColor: ground ?? s.page }}
      >
        <div
          className={`flex h-54 gap-2 rounded-lg p-3 ${EASE}`}
          style={{ backgroundColor: ground ?? s.canvas }}
        >
          {/* THE RAIL: a deep pill in the office's own colour, the office's mark
              on top, then circular destinations — the lit one a porcelain circle
              carrying a dark glyph, the resting ones hairline outlines. */}
          <div
            className={`flex w-10 shrink-0 flex-col items-center gap-1.5 rounded-2xl py-2 ${EASE}`}
            style={{ backgroundColor: theme.rail }}
          >
            <div
              className={`size-5 rounded-md ${EASE}`}
              style={{ backgroundColor: theme.railInk }}
            />
            <div
              className={`flex size-6 items-center justify-center rounded-full ${EASE}`}
              style={{ backgroundColor: theme.railInk }}
            >
              <div
                className={`size-2.5 rounded-[3px] ${EASE}`}
                style={{ backgroundColor: theme.railActiveInk }}
              />
            </div>
            <div
              className={`size-6 rounded-full border ${EASE}`}
              style={{ borderColor: theme.railBorder }}
            />
            <div
              className={`size-6 rounded-full border ${EASE}`}
              style={{ borderColor: theme.railBorder }}
            />
          </div>

          {/* Content. Everything the founder asked to see re-theme, in one
              frame: a DASHBOARD CHART whose series is the brand accent, a
              SELECTED table row on the brand wash, the primary button, and a
              badge. These are not decorative stand-ins — each one is painted
              from the very token the real surface reads (charts.tsx uses
              var(--brand-accent), nav-link and the table hover use
              --brand-wash, Button default uses --primary), so if a colour
              looks wrong here it will look wrong there. */}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {/* p-5: a miniature card still keeps a card's manners — content
                stands back from the edge (note 73b), stepped again for note
                41: the founder asked the Collections card in this preview for
                more inner room, so the pad rises p-4→p-5 and the frame above
                absorbs the growth. */}
            <div
              className="flex min-h-0 flex-1 flex-col gap-2 rounded-xl p-5"
              style={{ backgroundColor: s.card }}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[9px] font-medium tracking-wide text-muted-foreground uppercase">
                  {chartLabel}
                </span>
                {/* rounded-full (note 42): the Accent chip wears fully rounded
                    smooth edges, here and in the swatch row below. */}
                <span
                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[9px] font-medium ${EASE}`}
                  style={{ backgroundColor: theme.wash, color: theme.ink }}
                >
                  {accentLabel}
                </span>
              </div>

              {/* The chart series. One rule, one hue, both palettes. */}
              <div className="flex h-9 items-end gap-1">
                {BARS.map((height, index) => (
                  <span
                    key={index}
                    className={`flex-1 rounded-t-[2px] ${EASE}`}
                    style={{
                      height: `${Math.round(height * 100)}%`,
                      backgroundColor: theme.accent,
                    }}
                  />
                ))}
              </div>

              {/* A table with one row selected: the state the founder called
                  out by name, and the one that used to stay neutral grey. The
                  hairline above it is the row divider every table in the app
                  draws. px-2 py-1 on the rows (note 75): the marks used to sit
                  a pixel off the table's edge, and the founder asked for more
                  breath between the content and the edge it stands in. */}
              <span className="h-px w-full" style={{ backgroundColor: s.hairline }} />
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2 rounded px-2 py-1">
                  <span className="h-1.5 flex-1 rounded-full" style={{ backgroundColor: s.barSoft }} />
                  <span className="h-1.5 w-6 rounded-full" style={{ backgroundColor: s.barSoft }} />
                </div>
                <div
                  className={`flex items-center gap-2 rounded px-2 py-1 ${EASE}`}
                  style={{ backgroundColor: theme.wash }}
                  title={selectedLabel}
                >
                  <span className={`h-1.5 flex-1 rounded-full ${EASE}`} style={{ backgroundColor: theme.ink }} />
                  <span className={`h-1.5 w-6 rounded-full ${EASE}`} style={{ backgroundColor: theme.ink }} />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex h-6 items-center rounded-md px-2.5 text-[11px] font-medium ${EASE}`}
                style={{ backgroundColor: theme.primary, color: theme.primaryForeground }}
              >
                {buttonLabel}
              </span>
              {/* rounded-full (note 42): the Accent chip's fully rounded
                  smooth edges — the button beside it keeps its own radius, so
                  the two stay tellable apart. */}
              <span
                className={`inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-medium ${EASE}`}
                style={{ backgroundColor: theme.accent, color: theme.accentForeground }}
              >
                {accentLabel}
              </span>
              {/* The focus ring is --org-ink; a pale brand that cannot carry a
                  visible ring is the failure resolveBrandTheme exists to catch,
                  so it is shown rather than described. A 1px edge now (note
                  75): at border-2 the chip shouted louder than the button
                  beside it, and an outline's job here is to be present, not
                  loud. */}
              <span
                className={`inline-flex h-6 items-center rounded-md border px-2 text-[11px] ${EASE}`}
                style={{ borderColor: theme.ink, color: theme.ink }}
              >
                {selectedLabel}
              </span>
            </div>
          </div>
        </div>
      </div>
    </figure>
  )
}

export const BrandPreview = ({
  primary,
  accent,
  background,
}: {
  primary: string
  accent: string
  /** The chosen ground (note 30); omitted, the shipped wool/navy pair shows. */
  background?: string
}) => {
  const t = useTranslations("property.settings.branding")

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Panel
        palette="light"
        primary={primary}
        accent={accent}
        background={background}
        label={t("previewLight")}
        buttonLabel={t("previewButton")}
        accentLabel={t("previewAccent")}
        chartLabel={t("previewChart")}
        selectedLabel={t("previewSelected")}
      />
      <Panel
        palette="dark"
        primary={primary}
        accent={accent}
        background={background}
        label={t("previewDark")}
        buttonLabel={t("previewButton")}
        accentLabel={t("previewAccent")}
        chartLabel={t("previewChart")}
        selectedLabel={t("previewSelected")}
      />
    </div>
  )
}
