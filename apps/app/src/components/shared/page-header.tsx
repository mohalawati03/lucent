import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * The top of every page in the app — fifty-eight of them — which makes it the
 * most-seen use of the ledger rule, and the reason the rule is now part of the
 * component instead of a line each page remembered to draw for itself.
 *
 * Title, an optional context line, an actions slot at the inline end, and THE
 * LEDGER RULE beneath: a hairline 1rem in from the inline-start edge, running
 * flush to the end, mirroring in Arabic without a second declaration. It is the
 * shape a reader learns without noticing, and this is where they meet it first.
 *
 * ── saying the page's name once ──────────────────────────────────────────────
 * The chrome's header (workspace/page-title.tsx) already prints the SECTION's
 * name at 32px on every page: "Tenants" over the office's name. On a RECORD
 * page that is useful — "Tenants" over the tenant's own name — but on the
 * COLLECTION page underneath it, this header's <h1> is the same word again,
 * forty pixels lower and smaller, which is the one thing the dashboard is
 * careful never to do (its greeting band does not say hello twice).
 *
 * `titleHidden` resolves that without costing the document its outline: the
 * <h1> is still rendered, still first, still the page's heading for every
 * screen reader and every outline tool — it is only taken off the screen, for
 * the reader who can already see it in the chrome. It is NOT display:none and
 * it is not a <div>; the heading level is the thing that must not move.
 *
 * ── the double-rule guard ────────────────────────────────────────────────────
 * A handful of pages already draw their own `<hr className="ledger-rule" />`
 * immediately after this header, from before the rule lived here, and two
 * hairlines 1px apart look like a mistake rather than a signature. So the header
 * hides ITS OWN rule when it is immediately followed by another one:
 * `:has(+ hr.ledger-rule)`. Adopting the retrofit therefore cannot double-rule
 * any existing page, and those pages can drop their manual <hr> whenever their
 * owner gets to them, with no visual change at either moment.
 */
export const PageHeader = ({
  title,
  description,
  actions,
  rule = true,
  titleHidden = false,
  className,
}: {
  title: string
  /** The context line: what this page is, or which record it belongs to. */
  description?: string
  actions?: React.ReactNode
  /** The signature. Off only for a header nested inside another ruled block. */
  rule?: boolean
  /**
   * Keep the <h1> in the outline, off the screen. For a page whose name the
   * chrome is already printing above it — see the note above.
   */
  titleHidden?: boolean
  className?: string
}) => (
  <header
    data-slot="page-header"
    className={cn(
      "flex flex-col gap-3 pb-4",
      "[&:has(+hr.ledger-rule)>hr]:hidden",
      className
    )}
  >
    {/* With the title on screen the row hangs from the top line as it always
        has. With the title OFF screen the visible band is one small context
        line beside a row of 44px pills, and top-aligning those two leaves the
        line floating at the corner — the "lonely" header the founder named on
        buildings. So a titleHidden header centres the line against the pills
        and holds the band at the pill row's height even on a page with no
        actions, so every collection page opens at the same measure. */}
    <div
      className={cn(
        "flex flex-wrap justify-between gap-3",
        titleHidden ? "items-center" : "items-start"
      )}
    >
      <div className={cn("min-w-0", titleHidden && "flex min-h-11 items-center")}>
        {/* break-words: a title is user data (a 200-char legal name is valid);
            an unbreakable run must wrap inside the column, not widen the page. */}
        <h1
          className={cn(
            "heading break-words text-xl",
            titleHidden && "sr-only"
          )}
        >
          {title}
        </h1>
        {description && (
          <p
            className={cn(
              "text-sm text-muted-foreground",
              !titleHidden && "pt-1"
            )}
          >
            {description}
          </p>
        )}
      </div>
      {/* gap-3: the actions row is a row of round pills now (ui/button), and
          pills need the page showing between them to read as separate buttons.
          The primary action a page passes last is the brand-filled pill — the
          maintenance page's "New request" is the case the founder named. */}
      {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
    </div>
    {rule && <hr className="ledger-rule" />}
  </header>
)
