import { useLocale } from "next-intl"

import { cn } from "@/lib/utils"

/**
 * THE HEADLINE ACCENT — two or three words inside an otherwise plain
 * headline, set apart so the line reads as designed rather than typed.
 * Used on a handful of headlines only; the restraint is the device.
 *
 * LATIN: Instrument Serif italic against the Jost display sans. Jost is a
 * geometric monoline; Instrument Serif is a high-contrast display serif
 * with a genuine (drawn, not slanted) italic — so the accent differs in
 * stroke modulation, axis and rhythm all at once, which is what makes the
 * pairing read at a glance. Its weight is reset to 400 because the display
 * headlines run extralight and the serif ships in a single weight.
 *
 * ARABIC HAS NO ITALIC, and a synthetic slant on Arabic looks broken to a
 * native reader — so the accent is expressed instead the way Arabic
 * typography marks emphasis: the same words in Lumen, one step lighter
 * than the line around them. `font-weight: lighter` is relative to the
 * inherited weight, so the accent stays one step down whatever headline it
 * lands in.
 *
 * The element is <em> in both locales, so the emphasis survives for screen
 * readers even where it is not drawn as an italic.
 */
export function Accent({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  const arabic = useLocale() === "ar"

  return (
    <em
      className={cn(
        arabic
          ? "text-lumen not-italic [font-weight:lighter]"
          : "font-[family-name:var(--font-serif-accent)] text-[1.06em] leading-[0.95] font-normal italic",
        className
      )}
    >
      {children}
    </em>
  )
}
