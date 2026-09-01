import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * An empty state is an INSTRUCTION, not a decoration (§12): it says what is
 * missing and what to do about it, in that order, with one action. No
 * illustration — a drawing of an empty box tells an office manager nothing he
 * did not already know, and it costs him the line of text that would have.
 *
 * ── the two empties are not the same fact ────────────────────────────────────
 * "There are no tenants" and "no tenants match this filter" look identical on
 * screen and lead to opposite actions: the first wants a tenant added, the
 * second wants the filter cleared. Conflating them is how a person concludes
 * their data is gone. So the case is a required decision at the call site:
 *
 *   variant="empty"     nothing has been created yet. Dashed edge — a place
 *                       where content will arrive.
 *   variant="filtered"  rows exist, a filter is hiding them. Solid edge on a
 *                       sunken surface — a real, populated container whose
 *                       contents are currently excluded, so the reader reads
 *                       "hidden", not "missing".
 *
 * Neither carries colour: an empty list is not a problem (§6).
 *
 * ── what `bare` may and may not drop ─────────────────────────────────────────
 * `bare` used to short-circuit BOTH halves of that distinction, and since
 * TableEmpty always passes it, the two cases were pixel-identical everywhere
 * they matter most — inside a table, which is where an office manager actually
 * meets an empty list. The variant was inert exactly where §7.3 requires it to
 * read. So `bare` now drops only the EDGE, the half it was introduced for (a
 * dashed rectangle drawn inside the table's own border reads as broken
 * layout); the SURFACE stays, and a filtered-empty is still the sunken plane a
 * populated-but-hidden container should be. Copy alone was not enough to keep:
 * the two messages are read at a glance and differ by a few words, while the
 * sunken band is legible before a word of it is.
 */
export const EmptyState = ({
  title,
  body,
  action,
  variant = "empty",
  bare = false,
  className,
}: {
  title: string
  body?: string
  /** One primary action. The instruction's verb, as a button or a link. */
  action?: React.ReactNode
  /**
   * Which empty this is. Defaults to `empty` so the 20-odd call sites that
   * predate the distinction keep the shape they were reviewed with.
   */
  variant?: "empty" | "filtered"
  /**
   * Drop the EDGE, for an empty that is already inside one — a table's own
   * body above all, where the table's border is the container and a second
   * dashed rectangle inside it reads as a broken layout. The variant's surface
   * survives, so the two empties stay two empties; see the note above.
   */
  bare?: boolean
  className?: string
}) => (
  <div
    data-slot="empty-state"
    data-variant={variant}
    className={cn(
      "flex flex-col items-start gap-2",
      bare ? "px-4 py-12" : "rounded-lg border px-4 py-8",
      /* The surface is the variant's, bare or not. Off the sunken plane a
         filtered-empty would be indistinguishable from a list with nothing in
         it, which is how a person concludes their data is gone. Bare takes the
         surface at FULL strength (1.23:1 against the card it sits on, against
         1.08:1 at 40%): with an edge the tint only has to agree with the solid
         border, and without one it is carrying the whole distinction. */
      variant === "filtered"
        ? cn(bare ? "bg-muted" : "border-border bg-muted/40")
        : cn(!bare && "border-dashed border-border bg-card"),
      className
    )}
  >
    {/* text-base, not the 15px body size: this is the heading of the region it
        replaces, and at the body size it read as one more sentence. */}
    <h2 className="heading text-base">{title}</h2>
    {body && (
      <p className="max-w-prose text-sm text-muted-foreground">{body}</p>
    )}
    {action && <div className="flex flex-wrap gap-2 pt-2">{action}</div>}
  </div>
)
