import { cn } from "@/lib/utils"

/**
 * THE LEDGER RULE — Lucent's shape signature, shared with the workspace app.
 *
 * One geometric rule, repeated: a hairline that begins 1rem in from the
 * surface's inline-start edge and runs flush to its end. Never centred,
 * never full-bleed, never a different inset. The inset is a
 * `margin-inline-start`, so it mirrors under RTL by construction.
 *
 * The look lives in the `ledger-rule` utility in globals.css. This wrapper
 * exists so every instance on the site is the same element with the same
 * a11y treatment, and so the signature can be found in one grep.
 *
 * Its companion, the `ledger-edge` utility, is a bare class rather than a
 * component: it turns a block that already exists (a window's chrome bar, a
 * card's header band) into the same hairline without adding an element.
 *
 * Where the site uses it — under section headings; under the titles of the
 * two largest card families; under image frames; and separating the
 * photograph from its caption in the home bento.
 */
export function LedgerRule({ className }: { className?: string }) {
  return <hr aria-hidden="true" className={cn("ledger-rule", className)} />
}
