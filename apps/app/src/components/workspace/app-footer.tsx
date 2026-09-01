import { getTranslations } from "next-intl/server"

import { LucentMark } from "@/components/auth/lucent-signature"

/**
 * Lucent appears in exactly three places (§6): this line, the login page, and
 * the footer of generated PDFs. Never on the dashboard. If a fourth ever
 * seems necessary, it is not.
 *
 * It sits INSIDE the canvas now, at the foot of the content column, so it takes
 * the column's own inline padding rather than carrying a second set of its own.
 * The rule above it is the redesign's plain hairline — the ledger rule's 1rem
 * inset retired with the rest of the previous skin.
 *
 * PLAIN TEXT, NOT A LINK (founder note n): the line used to open the Lucent
 * marketing site in a new tab, which from inside a client's workspace read as
 * a random departure — a signature is not a doorway. The anchor is gone
 * entirely; the small flower mark stands beside the words instead, the same
 * mark the sign-in screen carries, so the signature is recognisable without
 * asking for a click. No hover, no focus ring: there is nothing to operate.
 *
 * The line whispers by design — quiet ink at 60% — but the INK changed hands
 * (founder, note 80): the tertiary rung is the warm grey, and warm grey over
 * the canvas read as BROWN — a tan smudge where a signature should be. The
 * line wears the muted foreground now, the cool neutral rung, in both
 * palettes; same whisper, right temperature. Dark keeps its lift (note 22):
 * 60% over the navy canvas is a smudge in any hue, so it stays at 80%, which
 * lands the muted grey near 6.2:1 — still the quietest thing on the page, and
 * legible. Light stays at the approved 60%. The mark inherits currentColor,
 * so it whispers at exactly the words' own tone.
 */
export const AppFooter = async () => {
  const t = await getTranslations("chrome")

  return (
    <footer className="mt-auto border-t border-hairline pt-4">
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground opacity-60 dark:opacity-80">
        <LucentMark className="size-3.5 shrink-0" />
        {t("poweredBy")}
      </span>
    </footer>
  )
}
