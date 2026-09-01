import type { CSSProperties } from "react"

import { resolveBrandTheme, resolveCanvasTheme } from "./contrast"

/**
 * The organisation's colours reach the interface as custom properties on the
 * root element, set once after the org is resolved (§6). Components read the
 * properties and never a colour, so a client changing their brand recolours
 * the whole workspace without touching a single component.
 *
 * Both palettes are written on every request. An inline style attribute cannot
 * answer `prefers-color-scheme`, and the theme is chosen without JavaScript, so
 * the layout hands over the two resolved sets and globals.css decides which one
 * is live. The cost is a couple of dozen properties on one element; the
 * alternative is a blocking script, which is the flash this design exists to
 * avoid.
 *
 * THE RAIL TRAVELS THIS ROAD TOO (ruling 1). It is a deep field in the office's
 * own colour rather than a white pill, which means its surface, its glyphs, its
 * quiet tone and its hover are all client-themed and none of them can be a
 * constant in globals.css. They are resolved per palette exactly as the button
 * is, and for the same reason: a navy that is a rail on paper is too dark to be
 * told from the canvas at night, so the dark rail is the same hue lifted.
 *
 * Status colours are deliberately absent: cleared, pending, bounced and
 * overdue are semantic and live in globals.css, out of the client's reach.
 *
 * THE CANVAS TRAVELS IT TOO, when the office chose one (0037's
 * background_color, founder note 30). --org-canvas and its dark twin are
 * stamped ONLY when a background was actually chosen: absence is the signal
 * that the defaults in globals.css stand, the same absence-is-default grammar
 * the theme attribute uses. The binding contract is the one every other org
 * var already lives by — globals.css, not this inline attribute, decides which
 * variant is live, by pointing the light --canvas at var(--org-canvas, wool)
 * and the dark blocks' at var(--org-canvas-dark, var(--dark-canvas)); an
 * inline --canvas could never switch with the palette, which is exactly why
 * these are -org- properties and not the token itself. The brand tones above
 * are re-judged against the chosen ground inside resolveBrandTheme, so a
 * button that ships onto a re-grounded workspace was measured on the ground it
 * actually stands on.
 */
export const orgThemeVars = (
  primaryColor: string | null,
  accentColor: string | null,
  backgroundColor: string | null = null
): CSSProperties => {
  const light = resolveBrandTheme(primaryColor, accentColor, "light", backgroundColor)
  const dark = resolveBrandTheme(primaryColor, accentColor, "dark", backgroundColor)
  const canvas = resolveCanvasTheme(backgroundColor)

  return {
    ...(canvas
      ? { "--org-canvas": canvas.light, "--org-canvas-dark": canvas.dark }
      : {}),
    "--org-primary": light.primary,
    "--org-primary-hover": light.primaryHover,
    "--org-primary-foreground": light.primaryForeground,
    "--org-accent": light.accent,
    "--org-accent-foreground": light.accentForeground,
    "--org-ink": light.ink,
    "--org-wash": light.wash,
    "--org-accent-ink": light.accentInk,
    "--org-rail": light.rail,
    "--org-rail-ink": light.railInk,
    "--org-rail-muted": light.railMuted,
    "--org-rail-hover": light.railHover,
    "--org-rail-border": light.railBorder,
    "--org-rail-active-ink": light.railActiveInk,

    "--org-primary-dark": dark.primary,
    "--org-primary-hover-dark": dark.primaryHover,
    "--org-primary-foreground-dark": dark.primaryForeground,
    "--org-accent-dark": dark.accent,
    "--org-accent-foreground-dark": dark.accentForeground,
    "--org-ink-dark": dark.ink,
    "--org-wash-dark": dark.wash,
    "--org-accent-ink-dark": dark.accentInk,
    "--org-rail-dark": dark.rail,
    "--org-rail-ink-dark": dark.railInk,
    "--org-rail-muted-dark": dark.railMuted,
    "--org-rail-hover-dark": dark.railHover,
    "--org-rail-border-dark": dark.railBorder,
    "--org-rail-active-ink-dark": dark.railActiveInk,
  } as CSSProperties
}
