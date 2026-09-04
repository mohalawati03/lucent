/**
 * Contrast maths for client-chosen brand colours (§6), on both palettes.
 *
 * A client picks their colour from a picker and can pick pale yellow. Every
 * fill, every foreground and every brand tone used for text here is therefore
 * measured against the real WCAG relative-luminance formula and adjusted until
 * it passes, rather than trusted.
 *
 * Since the workspace has a dark palette as well as a light one, that rule has
 * to hold on two backgrounds. The same colour cannot serve both: a navy is a
 * button on paper and an invisible smudge on a dark page, and a pale yellow is
 * fine on a dark page but needs the opposite ink from the one it needs on
 * paper. So every tone is resolved twice, once per palette, and the client's
 * HUE is what survives the adjustment, the colour they chose, moved along its
 * own lightness axis until it can be seen, never replaced with another colour.
 */

import { LUCENT_ACCENT, LUCENT_PRIMARY } from "@/lib/brand"

type Rgb = { r: number; g: number; b: number }
type Hsl = { h: number; s: number; l: number }

/** Ink candidates for text sitting on a brand fill. */
const INK_LIGHT: Rgb = { r: 255, g: 255, b: 255 }
const INK_DARK: Rgb = { r: 16, g: 19, b: 24 }

/**
 * The far ends of the two ink axes. An ink is only ever walked toward one of
 * these, and neither is used as a label colour unless nothing short of it
 * passes: pure black on a mid grey is harsh, and unreadable is worse.
 */
const BLACK: Rgb = { r: 0, g: 0, b: 0 }
const WHITE: Rgb = INK_LIGHT

/** WCAG AA for normal text. */
const MIN_TEXT_RATIO = 4.5
/** WCAG AA for large text, icons, borders and filled controls. */
const MIN_UI_RATIO = 3

const parseHex = (value: string): Rgb | null => {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim())
  if (!match) return null

  const int = Number.parseInt(match[1], 16)
  return { r: (int >> 16) & 255, g: (int >> 8) & 255, b: int & 255 }
}

/**
 * Round to the eight-bit channels the colour will actually be written as.
 * Every candidate below is quantised BEFORE it is measured, because a colour
 * that clears 3:1 as a float and is then rounded on its way into a hex string
 * can land at 2.997, passing the test and failing the page. Measure what
 * ships, not what was computed.
 */
const quantise = (color: Rgb): Rgb => ({
  r: Math.round(Math.min(255, Math.max(0, color.r))),
  g: Math.round(Math.min(255, Math.max(0, color.g))),
  b: Math.round(Math.min(255, Math.max(0, color.b))),
})

const toHex = (color: Rgb) => {
  const { r, g, b } = quantise(color)
  return "#" + [r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("")
}

/** sRGB companding, exactly as WCAG 2.2 defines it. */
const linearise = (channel: number) => {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export const relativeLuminance = (color: Rgb) =>
  0.2126 * linearise(color.r) +
  0.7152 * linearise(color.g) +
  0.0722 * linearise(color.b)

export const contrastRatio = (a: Rgb, b: Rgb) => {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  const lighter = Math.max(la, lb)
  const darker = Math.min(la, lb)
  return (lighter + 0.05) / (darker + 0.05)
}

const mix = (from: Rgb, to: Rgb, amount: number): Rgb => ({
  r: from.r + (to.r - from.r) * amount,
  g: from.g + (to.g - from.g) * amount,
  b: from.b + (to.b - from.b) * amount,
})

/**
 * Which way the ink on this fill runs, and how far it may go.
 *
 * The direction is judged against BLACK and WHITE rather than against the two
 * inks, because it decides which axis the tuning below is allowed to walk. A
 * fill in the narrow band around 18% luminance, a mid grey, exactly what a
 * client picks when they hand over their logo's neutral, clears 4.5 with
 * neither white nor near-black, and only the room black has behind near-black
 * gets it there. Judging by the inks would send it up the white axis, which
 * has no room left at all, and it would come back at 4.3.
 */
const inkAxisFor = (fill: Rgb): { ink: Rgb; limit: Rgb } =>
  contrastRatio(fill, WHITE) >= contrastRatio(fill, BLACK)
    ? { ink: INK_LIGHT, limit: WHITE }
    : { ink: INK_DARK, limit: BLACK }

/**
 * HSL, because it is the space the colour picker the client used speaks, and
 * because moving along L in it leaves H and S untouched, the whole point of
 * the adjustment below is that a navy comes back a navy.
 */
const toHsl = (color: Rgb): Hsl => {
  const r = color.r / 255
  const g = color.g / 255
  const b = color.b / 255

  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const delta = max - min

  if (delta === 0) return { h: 0, s: 0, l }

  const sixth =
    max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4

  return {
    h: ((sixth * 60) % 360 + 360) % 360,
    s: delta / (1 - Math.abs(2 * l - 1)),
    l,
  }
}

const fromHsl = ({ h, s, l }: Hsl): Rgb => {
  const chroma = (1 - Math.abs(2 * l - 1)) * s
  const second = chroma * (1 - Math.abs(((h / 60) % 2) - 1))
  const base = l - chroma / 2

  const [r, g, b] =
    h < 60
      ? [chroma, second, 0]
      : h < 120
        ? [second, chroma, 0]
        : h < 180
          ? [0, chroma, second]
          : h < 240
            ? [0, second, chroma]
            : h < 300
              ? [second, 0, chroma]
              : [chroma, 0, second]

  return { r: (r + base) * 255, g: (g + base) * 255, b: (b + base) * 255 }
}

/** Fine enough that the smallest passing step is within a percent of ideal. */
const LIGHTNESS_STEPS = 48

/**
 * Move a brand colour along its own lightness axis, away from the surface it
 * will sit on, until it clears `minRatio` against that surface. Hue and
 * saturation are held: the office that chose navy gets a lighter navy on the
 * dark palette, not a blue somebody else picked.
 *
 * Lightness is monotonic in luminance, so walking one step at a time and
 * stopping at the first pass is also the smallest change that works, the
 * colour is never moved further from the client's choice than it has to be.
 */
const fit = (color: Rgb, surface: Rgb, minRatio: number): Rgb => {
  const start = quantise(color)
  if (contrastRatio(start, surface) >= minRatio) return start

  const hsl = toHsl(start)
  // Away from the surface: darken on a light page, lighten on a dark one.
  const target = relativeLuminance(surface) > 0.5 ? 0 : 1
  let best = start

  for (let step = 1; step <= LIGHTNESS_STEPS; step += 1) {
    best = quantise(
      fromHsl({ ...hsl, l: hsl.l + (target - hsl.l) * (step / LIGHTNESS_STEPS) })
    )
    if (contrastRatio(best, surface) >= minRatio) break
  }

  return best
}

/** Fine enough that the ink is never darkened past the first step that reads. */
const INK_STEPS = 24

/**
 * Walk an ink along its own axis, toward black or toward white, until it clears
 * `minRatio` against the fill it will sit on. Used only for the label on a
 * brand fill, where there is no client hue to keep, the fill carries the
 * brand and the label only has to be readable on it.
 */
const tune = (ink: Rgb, limit: Rgb, fill: Rgb, minRatio: number): Rgb => {
  if (contrastRatio(ink, fill) >= minRatio) return ink

  for (let step = 1; step <= INK_STEPS; step += 1) {
    const candidate = quantise(mix(ink, limit, step / INK_STEPS))
    if (contrastRatio(candidate, fill) >= minRatio) return candidate
  }

  return limit
}

/** The readable label for a brand fill: right axis, then far enough along it. */
const inkOn = (fill: Rgb): Rgb => {
  const { ink, limit } = inkAxisFor(fill)
  return tune(ink, limit, fill, MIN_TEXT_RATIO)
}

/**
 * One ink that reads on every fill it is given. A button at rest and the same
 * button under the cursor are one button to the person reading it, so the ink
 * has to clear 4.5 on both, and the two fills may not agree on which axis they
 * want, so both are tried before either is given up on.
 */
const inkOnAll = (fills: Rgb[]): Rgb | null => {
  for (const { ink, limit } of [
    { ink: INK_LIGHT, limit: WHITE },
    { ink: INK_DARK, limit: BLACK },
  ]) {
    for (let step = 0; step <= INK_STEPS; step += 1) {
      const candidate = step === 0 ? ink : quantise(mix(ink, limit, step / INK_STEPS))
      if (fills.every((fill) => contrastRatio(candidate, fill) >= MIN_TEXT_RATIO)) {
        return candidate
      }
    }
  }
  return null
}

/**
 * How far the hover state moves, largest first. A hover has to be seen, so the
 * widest step that still leaves one readable label wins; the smallest is about
 * the least separation anyone would notice.
 */
const HOVER_STEPS = [0.14, 0.11, 0.08, 0.055]

/**
 * How far the fill itself may be nudged, in `fit`'s own lightness steps, to buy
 * the label room. Small: this is the client's colour and it has already been
 * moved once.
 */
const NUDGE_STEPS = 8

/**
 * The button at rest, the same button under the cursor, and the one label that
 * reads on both.
 *
 * The hover moves AWAY from the page, darker on paper, lighter on a dark page.
 * That is the direction `fit` was already travelling, so it cannot cost the fill
 * its own 3:1 against the surface behind it; and it is the opposite of what a
 * naive "one step darker" does, which mixes the fill toward its label and dims
 * the very contrast the label was measured for. A button that passes at rest and
 * fails under the cursor fails exactly when it is being read.
 *
 * A fill can still land where no label serves both states: around 18% relative
 * luminance neither white nor black clears 4.5 with any room to spare, and a
 * fill sitting there has none to give. Two things are tried, in this order, and
 * both are checked rather than assumed. The hover turns back TOWARD the surface,
 * which is where the 3:1 guard below earns its keep, it is the one direction
 * that can cost the fill its own separation from the page. Then the fill itself
 * is nudged further from the surface, same hue and the same walk `fit` uses,
 * until a label exists for the pair.
 */
const withHover = (
  fitted: Rgb,
  surface: Rgb
): { fill: Rgb; hover: Rgb; foreground: Rgb } => {
  const onPaper = relativeLuminance(surface) > 0.5
  const hsl = toHsl(fitted)
  const target = onPaper ? 0 : 1

  for (let nudge = 0; nudge <= NUDGE_STEPS; nudge += 1) {
    const fill =
      nudge === 0
        ? fitted
        : quantise(
            fromHsl({ ...hsl, l: hsl.l + (target - hsl.l) * (nudge / LIGHTNESS_STEPS) })
          )

    for (const toward of [onPaper ? BLACK : WHITE, onPaper ? WHITE : BLACK]) {
      for (const amount of HOVER_STEPS) {
        const hover = quantise(mix(fill, toward, amount))
        if (contrastRatio(hover, surface) < MIN_UI_RATIO) continue
        // A hover the eye cannot find is not a hover state.
        if (hover.r === fill.r && hover.g === fill.g && hover.b === fill.b) continue

        const foreground = inkOnAll([fill, hover])
        if (foreground) return { fill, hover, foreground }
      }
    }
  }

  // The label is the part that has to be readable, so the hover gives way and
  // the state is carried by the focus ring and the cursor alone.
  return { fill: fitted, hover: fitted, foreground: inkOn(fitted) }
}

export type BrandTheme = {
  primary: string
  /** The same button under the cursor. Its label is `primaryForeground` too. */
  primaryHover: string
  primaryForeground: string
  accent: string
  accentForeground: string
  /** The brand, tuned to be legible as text and rings on the page surface. */
  ink: string
  /** The faint brand wash behind an active navigation item. `ink` reads on it. */
  wash: string
  /** The accent, tuned the same way. */
  accentInk: string

  /* ── THE RAIL (ruling 1) ───────────────────────────────────────────────────
     A deep field in the office's own colour, not a white pill. Every tone here
     is measured against `rail` rather than against the page, because the rail is
     the surface they sit on, and it is the one surface in the workspace whose
     colour the client chose. */

  /** The rail's surface: the brand, walked deep enough to carry porcelain. */
  rail: string
  /** Porcelain: the glyphs, the labels, the focus ring, the active circle. */
  railInk: string
  /** The quiet tone the inactive glyphs wear — the office's Stellar Blue. */
  railMuted: string
  /** The rail's own hover. Not `wash`: a pale wash on a deep field is a smear. */
  railHover: string
  /** A hairline inside the rail. */
  railBorder: string
  /** The dark glyph inside the active porcelain circle: the rail's own colour. */
  railActiveInk: string
}

export type Palette = "light" | "dark"

/**
 * The surface each palette's brand tones are judged against.
 *
 * A brand tone fails by being too close to what is behind it, and the fitting
 * above always moves it AWAY from the surface, darker on paper, lighter on a
 * dark page. So the hardest surface is the one furthest along the direction the
 * tone is travelling: on paper the darkest neutral, on a dark page the lightest.
 *
 * On paper the darkest surface a brand tone sits on is PEARL BEIGE (#EAE6DE) —
 * the canvas, the warm panel the whole workspace lives inside — and everything
 * else in the light palette is lighter than it by construction, so clearing the
 * canvas clears the porcelain card, the popover, the hover and the muted band.
 * On a dark page the lightest is the POPOVER (#2B3743).
 *
 * THE RAIL IS NO LONGER EITHER OF THESE. It used to be white — the same value a
 * card is — so the light rule above covered it. It is now a deep field in the
 * client's own colour (ruling 1), a surface the neutral fitting cannot reason
 * about, so it is resolved separately in `resolveRail` below and every tone that
 * sits on it is measured against it there.
 *
 * These are the resolved values of `--canvas` and `--dark-popover` in
 * globals.css. They are hexes here because this file measures luminance and
 * oklch() is not a thing it can read; if either token moves, move it here too.
 * (The light value moved once already — the canvas deepened onto Wool when the
 * founder found the white cards vanishing into the paler beige — and this file
 * is kept on the shipped value, per its own rule.)
 */
const BRAND_SURFACE: Record<Palette, string> = {
  light: "#f0ebe5", /* the kept wool, 2026-09-04 - derivations must measure against the REAL ground */
  dark: "#22334d",
}

/**
 * The canvas itself, per palette — the plane the rail is laid ON.
 *
 * In light this is the same value as BRAND_SURFACE, because the canvas IS the
 * darkest light surface. In dark it is not: the dark canvas is nearly the
 * darkest thing on screen, and the rail has to be told apart from THAT rather
 * than from the popover. Two named constants, so a later edit to one cannot
 * silently change the meaning of the other.
 */
const CANVAS_SURFACE: Record<Palette, string> = {
  light: "#f0ebe5", /* the kept wool, 2026-09-04 - derivations must measure against the REAL ground */
  dark: "#0f1a2b",
}

/**
 * The two canvases again, exported by the names the rest of the app reasons
 * with. DEFAULT_CANVAS is Wool — the ground every organisation stands on until
 * it chooses its own (0037's background_color, NULL by default) — and the value
 * a picker treats as "the Lucent default": the branding action stores NULL
 * rather than this hex when the owner picks it, so a future move of the default
 * cascades instead of being frozen into rows.
 */
export const DEFAULT_CANVAS = CANVAS_SURFACE.light
export const DEFAULT_CANVAS_DARK = CANVAS_SURFACE.dark

/**
 * The chrome the brand wash is laid over: `--card` and `--dark-card`.
 *
 * The wash is the hover of everything raised and colourless — a secondary
 * button, a header circle, a table row — and all of those are PORCELAIN. It used
 * to be measured against `--sidebar`, which was the same white a card is, so the
 * two agreed and nobody had to choose. They no longer agree: the rail is a deep
 * brand field now, and a pale wash laid over it would be a smear. The rail has
 * its own hover (`railHover`, a lift of the rail itself) and the wash is pinned
 * explicitly to the card it actually paints on. The light card is `--paper`,
 * pure white, since the Pearl Beige identity landed.
 */
const CHROME_SURFACE: Record<Palette, string> = {
  light: "#ffffff",
  dark: "#182740",
}

/** How much of the brand is in the wash behind an active navigation item. */
const WASH_AMOUNT = 0.1

/**
 * The brand as text, and the faint wash of itself it sits on when a navigation
 * item is the current page.
 *
 * These have to be solved together, because the wash is MADE of the ink: fit
 * the ink against the flat surface beside it, tint the chrome with the result,
 * and the ink is now on a surface darker than the one it was measured against
 * and half a point short. Every step of the ink rebuilds the wash beneath it
 * and both are checked before the walk stops, so the pair that ships is a pair
 * that was measured against each other.
 */
const withWash = (brand: Rgb, surface: Rgb, chrome: Rgb): { ink: Rgb; wash: Rgb } => {
  const hsl = toHsl(quantise(brand))
  const target = relativeLuminance(surface) > 0.5 ? 0 : 1
  let ink = quantise(brand)
  let wash = quantise(mix(chrome, ink, WASH_AMOUNT))

  for (let step = 0; step <= LIGHTNESS_STEPS; step += 1) {
    ink =
      step === 0
        ? quantise(brand)
        : quantise(fromHsl({ ...hsl, l: hsl.l + (target - hsl.l) * (step / LIGHTNESS_STEPS) }))
    wash = quantise(mix(chrome, ink, WASH_AMOUNT))

    if (
      contrastRatio(ink, surface) >= MIN_TEXT_RATIO &&
      contrastRatio(ink, wash) >= MIN_TEXT_RATIO
    ) {
      break
    }
  }

  return { ink, wash }
}

/**
 * PORCELAIN — the light circle on the rail, and the glyphs and labels it
 * carries. A fixed palette colour rather than a client one: the rail SURFACE
 * carries the brand, and the thing written on it only has to be readable. The
 * same value in both palettes, because a porcelain circle on a deep field is the
 * highest-contrast mark on the screen either way, which is what made it read as
 * "you are here" in the first place.
 */
const RAIL_INK: Rgb = { r: 250, g: 248, b: 243 }

/**
 * How deep the rail has to be (ruling 1).
 *
 * Porcelain must clear this much against it — well past the 4.5 a label needs,
 * and deliberately so. A rail that only just cleared 4.5 would leave NO room
 * below porcelain for the quiet tone the inactive glyphs wear: rest and hover
 * would collapse onto each other and all fourteen destinations would shout at
 * once. At 8.5 there is a full rung left to spend, which is what the founder's
 * own pairing spends — porcelain on Deep Blue is 15.88 and Stellar Blue on Deep
 * Blue is 4.58, a rail with three legible rungs on it.
 *
 * It is also the thing that darkens a pale brand. An office that picks pale
 * yellow does not get an unreadable rail; it gets its own hue walked down its
 * lightness axis until porcelain sits on it, which is a dark bronze that is
 * still theirs.
 */
const MIN_RAIL_INK_RATIO = 8.5

/**
 * How far the rail has to stand off the canvas behind it.
 *
 * On paper it is a dark plane on a warm one and clears 3:1 comfortably. At night
 * both are dark and the ratios compress: a rail DEEPER than a near-black canvas
 * cannot be separated from it by any amount of arithmetic, so the dark rail is a
 * RAISED brand plane instead — the same move a card makes — and 1.32 is the lift
 * that reads as a distinct plane rather than as a rendering artefact.
 */
const MIN_RAIL_PLANE_LIGHT = 3
const MIN_RAIL_PLANE_DARK = 1.32

/** The hover, and the hairline inside the rail: how far each stands off it. */
const MIN_RAIL_HOVER_RATIO = 1.22
const MIN_RAIL_BORDER_RATIO = 1.5

/**
 * Stellar Blue's chroma (#70889E is h 209, s 19.2%), as the CEILING on the
 * chroma of the quiet tone the inactive glyphs are drawn in.
 *
 * The brief names Stellar Blue for those glyphs, and Stellar Blue is what this
 * produces for the default brand: the walk below lands on #72889F, two points
 * off the founder's own hex, measuring 4.61:1 where theirs measures 4.58. For
 * any other office it produces THEIR Stellar Blue — their hue, held at this
 * chroma, walked until it reads. Taking the brand's own saturation instead would
 * hand a vivid mid-blue to the navy office and a vivid mid-red to the maroon
 * one, and the whole point of this tone is that it is quiet. `min` rather than a
 * flat value, so an office that picked a near-grey is not given saturation it
 * never chose.
 */
const STELLAR_SATURATION = 0.192

/** Fine enough that the rail is never moved further than it has to be. */
const RAIL_STEPS = 96

/**
 * Walk a colour along its own lightness axis, NEAREST FIRST in both directions,
 * to the closest value that is acceptable.
 *
 * `fit` above only ever walks away from a surface, because that is the only
 * direction that can help a tone which is too close to it. The rail is a
 * two-sided problem — deep enough to carry porcelain, yet separated from the
 * canvas — so the nearest acceptable lightness can lie on either side, and
 * searching outward from the client's own colour is what keeps the answer the
 * smallest change that works.
 *
 * `prefer` breaks the tie at equal distance, and the two callers want opposite
 * things. The rail SURFACE prefers to deepen: it is being asked to become a deep
 * field, and given the choice between two equally small moves the darker one is
 * the one that means it. Its hover prefers to LIFT, because a lit step is what a
 * hover reads as on any surface — it only deepens when lifting would cost
 * porcelain the 4.5 it was measured for, which happens on a rail already sitting
 * near the top of its own window.
 */
const walkLightness = (
  color: Rgb,
  accept: (candidate: Rgb) => boolean,
  prefer: -1 | 1 = -1
): Rgb => {
  const start = quantise(color)
  if (accept(start)) return start

  const hsl = toHsl(start)
  for (let step = 1; step <= RAIL_STEPS; step += 1) {
    for (const direction of [prefer, -prefer as -1 | 1]) {
      const l = hsl.l + (direction * step) / RAIL_STEPS
      if (l < 0 || l > 1) continue

      const candidate = quantise(fromHsl({ ...hsl, l }))
      if (accept(candidate)) return candidate
    }
  }

  // Nothing on the axis served; a deep value at least keeps porcelain legible.
  return quantise(fromHsl({ ...hsl, l: 0.05 }))
}

/* ── THE CANVAS, WHITE-LABELLED (founder note 30) ────────────────────────────
   An office may not want the wool: background_color on the organisations row
   (0037) is their own ground. Like every other colour they hand us, it is a
   request rather than a promise — the workspace's fixed text rungs still have
   to read on whatever ground is chosen, so the hex is walked along its own
   lightness axis, hue and saturation held, until the SAME worst-case pairs the
   wool was measured against pass on it. A navy office asking for a navy ground
   gets a pale navy-tinted canvas by day and a deep navy one by night: their
   hue, both times, never their exact unreadable hex. */

/** The two light text rungs measured on the canvas in globals.css: the quiet
 *  blue rung (--muted-foreground, 4.88 on wool) and its warm twin
 *  (--tertiary-foreground, 4.77). The canvas is the darkest light surface any
 *  text sits on, so a candidate that carries BOTH still carries everything. */
const LIGHT_MUTED_INK: Rgb = { r: 69, g: 104, b: 138 }
const LIGHT_WARM_INK: Rgb = { r: 108, g: 102, b: 90 }

/** The quiet rung of the dark ladder (--dark-muted-foreground): if it reads on
 *  the candidate, every louder dark tone reads too. */
const DARK_MUTED_INK: Rgb = { r: 162, g: 189, b: 214 }

/** `--dark-card`: the plane that has to keep floating ON the dark canvas. */
const DARK_CARD: Rgb = { r: 24, g: 39, b: 64 }

/**
 * How far a light canvas must sit below the pure-white card. The wool itself
 * measures 1.13:1 and the founder chose it precisely because the paler beige
 * let the white cards vanish — so a chosen ground may not be so pale that the
 * borderless cards stop reading as raised. The dark bound mirrors the shipped
 * ladder: the dark card lifts 1.17:1 off the dark canvas, and 1.15 is the
 * least of that lift that still reads as a plane rather than an artefact.
 */
const MIN_CANVAS_CARD_LIFT_LIGHT = 1.1
const MIN_CANVAS_CARD_LIFT_DARK = 1.15

export type CanvasTheme = {
  /** The light palette's ground: replaces `--canvas` (and `--page`, which
   *  follows it) when an organisation chose its own. */
  light: string
  /** The same hue at night, walked deep enough to sit under the dark cards. */
  dark: string
}

/**
 * Resolve a chosen background into the pair of canvases that actually ship,
 * or null when nothing was chosen (the defaults in globals.css stand).
 *
 * Both walks search NEAREST FIRST from the office's own hex, because the
 * answer should be the smallest change that works. The light canvas prefers to
 * lift — a canvas is a pale idea, and most choices arrive too dark for their
 * own text — and is bounded on the pale side by the card lift, the exact
 * failure the founder caught on the old beige. The dark canvas prefers to
 * deepen and must stay BELOW the dark card, because at night the card is the
 * figure and the canvas is the ground.
 *
 * Should a walk find nothing on the axis (a fully desaturated extreme can
 * pinch the window shut), the shipped default for that palette stands: an
 * unreadable ground is the one thing this function exists to never return.
 */
export const resolveCanvasTheme = (
  backgroundColor: string | null | undefined
): CanvasTheme | null => {
  const chosen = parseHex(backgroundColor ?? "")
  if (!chosen) return null

  /* Choosing the wool is choosing the default, and the default is the ABSENCE
     of a choice: null here keeps the shipped pair — including the navy dark
     canvas, which is not the wool's own hue walked deep and must not become
     it just because a picker round-tripped the default hex. */
  if (toHex(chosen) === DEFAULT_CANVAS) return null

  const paper = WHITE
  const acceptLight = (candidate: Rgb) =>
    contrastRatio(LIGHT_MUTED_INK, candidate) >= MIN_TEXT_RATIO &&
    contrastRatio(LIGHT_WARM_INK, candidate) >= MIN_TEXT_RATIO &&
    contrastRatio(candidate, paper) >= MIN_CANVAS_CARD_LIFT_LIGHT

  const acceptDark = (candidate: Rgb) =>
    contrastRatio(DARK_MUTED_INK, candidate) >= MIN_TEXT_RATIO &&
    contrastRatio(DARK_CARD, candidate) >= MIN_CANVAS_CARD_LIFT_DARK &&
    /* Below the card, never beside it: a canvas lighter than the cards on it
       would invert the whole dark ladder, not just fail a ratio. */
    relativeLuminance(candidate) < relativeLuminance(DARK_CARD)

  const light = walkLightness(chosen, acceptLight, 1)
  const dark = walkLightness(chosen, acceptDark, -1)

  return {
    light: acceptLight(light) ? toHex(light) : DEFAULT_CANVAS,
    dark: acceptDark(dark) ? toHex(dark) : DEFAULT_CANVAS_DARK,
  }
}

/**
 * THE RAIL, resolved from the client's colour (rulings 1 and 2 together).
 *
 * The founder's rail is a deep navy field against a warm beige page, carrying
 * porcelain glyphs, with a quiet tone on the destinations that are not the
 * current page and a LIGHT circle — not a dark one — on the destination that is.
 * None of that is navy-specific. Every tone below is derived from whatever
 * colour the office chose and measured against the rail that colour actually
 * produced, so a maroon office gets a maroon rail, and a pale-yellow one gets a
 * dark bronze rail rather than an unreadable one.
 *
 * `canvasOverride` is the white-label ground (note 30): the rail is separated
 * from the canvas BEHIND it, so when the office chose its own canvas the rail
 * has to be measured against that one, not against the wool it replaced.
 */
const resolveRail = (brand: Rgb, palette: Palette, canvasOverride?: Rgb) => {
  const canvas = canvasOverride ?? parseHex(CANVAS_SURFACE[palette]) ?? INK_LIGHT
  const onPaper = palette === "light"

  const surface = walkLightness(
    brand,
    (candidate) =>
      contrastRatio(RAIL_INK, candidate) >= MIN_RAIL_INK_RATIO &&
      (onPaper
        ? contrastRatio(candidate, canvas) >= MIN_RAIL_PLANE_LIGHT
        : contrastRatio(candidate, canvas) >= MIN_RAIL_PLANE_DARK &&
          /* Raised, never sunken: at the dark end the only direction with any
             separation left in it is up, and a rail that dived under the canvas
             would come back a hair darker and read as nothing at all. */
          relativeLuminance(candidate) > relativeLuminance(canvas))
  )

  const brandHsl = toHsl(quantise(brand))
  const surfaceHsl = toHsl(surface)

  /* The inactive glyph: the office's hue at Stellar Blue's chroma, lifted off
     the rail until it clears 4.5 — the quietest tone on the rail that is still a
     readable LABEL, since the expanded rail puts the section's name in it. */
  let muted = RAIL_INK
  for (let step = 1; step <= RAIL_STEPS; step += 1) {
    const candidate = quantise(
      fromHsl({
        h: brandHsl.h,
        s: Math.min(brandHsl.s, STELLAR_SATURATION),
        l: surfaceHsl.l + step / RAIL_STEPS,
      })
    )
    if (contrastRatio(candidate, surface) >= MIN_TEXT_RATIO) {
      muted = candidate
      break
    }
  }

  /* The hover and the hairline are the rail's own colour moved off itself — a
     lift where the rail has room for one, a deepening where it does not, and
     porcelain re-measured on the result either way, because the glyph that sits
     on a hovered button is the same porcelain glyph that sat on it at rest. */
  const step = (minRatio: number) =>
    walkLightness(
      surface,
      (candidate) =>
        contrastRatio(candidate, surface) >= minRatio &&
        contrastRatio(RAIL_INK, candidate) >= MIN_TEXT_RATIO,
      1
    )

  return {
    rail: toHex(surface),
    railInk: toHex(RAIL_INK),
    railMuted: toHex(muted),
    railHover: toHex(step(MIN_RAIL_HOVER_RATIO)),
    railBorder: toHex(step(MIN_RAIL_BORDER_RATIO)),
    /* The glyph inside the active porcelain circle is THE RAIL'S OWN COLOUR,
       punched out of it. It needs no fitting: the surface was already walked
       until porcelain cleared 8.5 against it, and this is that same pair
       measured the other way round. */
    railActiveInk: toHex(surface),
  }
}

/**
 * `backgroundColor`, when the office chose one (0037), moves the worst-case
 * surfaces the brand tones are judged against. In LIGHT the canvas IS the
 * darkest light surface by construction, so the chosen canvas replaces the
 * wool as the judging surface — a button fitted against the wool could sit at
 * 2.9:1 on a deeper chosen ground, and the whole point of this file is that
 * nothing ships unmeasured. In DARK the judging surface stays the popover: the
 * chosen dark canvas is walked BELOW the dark card, so the popover remains the
 * lightest dark surface and the existing worst case still covers it. The rail
 * is separated from the canvas itself, so it is re-measured in both palettes.
 */
export const resolveBrandTheme = (
  primaryColor: string | null | undefined,
  accentColor: string | null | undefined,
  palette: Palette = "light",
  backgroundColor?: string | null
): BrandTheme => {
  const canvasTheme = resolveCanvasTheme(backgroundColor)
  const canvasOverride = canvasTheme
    ? parseHex(palette === "light" ? canvasTheme.light : canvasTheme.dark) ?? undefined
    : undefined
  const surface =
    (palette === "light" ? canvasOverride : undefined) ??
    parseHex(BRAND_SURFACE[palette]) ??
    INK_LIGHT
  const chrome = parseHex(CHROME_SURFACE[palette]) ?? INK_LIGHT
  const primary = parseHex(primaryColor ?? "") ?? parseHex(LUCENT_PRIMARY)!
  const accent = parseHex(accentColor ?? "") ?? parseHex(LUCENT_ACCENT)!

  /* A filled button is a UI component rather than text, so 3:1 against the
     surface behind it is the bar, and it is a bar the fill itself has to
     clear, not only its label. Untouched, a near-white brand is an invisible
     button on paper and a navy one is an invisible button on a dark page. */
  const primaryFill = fit(primary, surface, MIN_UI_RATIO)
  const accentFill = fit(accent, surface, MIN_UI_RATIO)

  /* Measured against the ADJUSTED fill, not the one the client typed: the ink
     has to read on the button that actually renders, in both of its states. */
  const primaryStates = withHover(primaryFill, surface)
  const inkStates = withWash(primary, surface, chrome)

  return {
    primary: toHex(primaryStates.fill),
    primaryHover: toHex(primaryStates.hover),
    primaryForeground: toHex(primaryStates.foreground),
    accent: toHex(accentFill),
    accentForeground: toHex(inkOn(accentFill)),
    ink: toHex(inkStates.ink),
    wash: toHex(inkStates.wash),
    accentInk: toHex(fit(accent, surface, MIN_UI_RATIO)),
    /* From the colour the client TYPED, not from `primaryFill`: the fill was
       already moved once to clear 3:1 on the page, and the rail has its own,
       stricter idea of how deep it needs to be. Fitting an already-fitted colour
       walks the office further from its own brand than the maths requires. */
    ...resolveRail(primary, palette, canvasOverride),
  }
}
