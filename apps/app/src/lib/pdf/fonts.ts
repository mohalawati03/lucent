import { Font } from "@react-pdf/renderer"

import { PLEX_AR_REGULAR_B64, PLEX_AR_SEMIBOLD_B64 } from "./fonts-data"

/**
 * One font family for both documents. IBM Plex Sans Arabic is the Arabic face
 * the spec picks (§5, §12) and it ships Latin glyphs drawn to pair with it, so
 * it also carries the Latin names, unit numbers and "OMR" figures inside an
 * Arabic contract, exactly as the app's root layout uses it for on-screen
 * Arabic. Registering a real Arabic OpenType font is what makes react-pdf shape
 * Arabic correctly: fontkit runs the font's GSUB/GPOS tables to join and
 * contextualise the letters, and react-pdf's textkit runs Unicode bidi to
 * order the run right-to-left. Without a shaping-capable font you get reversed,
 * disconnected glyphs, which is the failure §5 warns about.
 *
 * The bytes are embedded (fonts-data.ts) rather than read from disk so the font
 * always travels inside the server bundle; a filesystem path under src/ is not
 * guaranteed to be traced into a serverless function.
 */
export const PDF_FONT_FAMILY = "PlexArabic"

const asDataUrl = (b64: string) => `data:font/ttf;base64,${b64}`

let registered = false

/**
 * Idempotent: Font.register mutates a module-level store in @react-pdf/renderer,
 * so it must run once per process, not once per render. Called at the top of a
 * render before the document is built.
 */
export const registerPdfFonts = (): void => {
  if (registered) return

  Font.register({
    family: PDF_FONT_FAMILY,
    fonts: [
      { src: asDataUrl(PLEX_AR_REGULAR_B64), fontWeight: 400 },
      { src: asDataUrl(PLEX_AR_SEMIBOLD_B64), fontWeight: 600 },
    ],
  })

  // react-pdf otherwise hyphenates on layout, which for Arabic would try to
  // break inside a word and defeat the shaping. Keep every word whole and let
  // the line breaker fall on spaces only.
  Font.registerHyphenationCallback((word) => [word])

  registered = true
}
