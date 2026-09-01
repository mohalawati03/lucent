import * as React from "react"
import { ChevronDownIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { inputVariants } from "@/components/ui/input"
import { CONTROL_TRIGGER } from "@/components/ui/control"

/**
 * DEPRECATED for new work. The CANONICAL select of the workspace is
 * `SelectMenu` (and `Combobox` for a long list) in ui/select-menu.tsx.
 * Reach for this file only for the two cases the popover genuinely cannot
 * serve, and name the reason at the call site:
 *
 *   1. a select rendered from a SERVER component (the popover is a client
 *      component and needs the caller to hold the value);
 *   2. a long MACHINE list where the operating system's own picker really is
 *      the better instrument — the CSV column mapper is the one instance.
 *
 * Everything else should migrate: see the P1 migration note. Nothing new should
 * import `selectClass`.
 *
 * ── The bug this file shipped ──────────────────────────────────────────────
 * `selectClass` was `cn(inputVariants(), "appearance-none")` — it removed the
 * operating system's disclosure arrow and put nothing in its place, so every
 * select in nine files was a text field the reader had no reason to believe
 * would open. `appearance-none` is still right (the native arrow is a grey OS
 * chrome that owes nothing to the palette), so the arrow is drawn here instead,
 * from the same icon set and the same --text-secondary token as every other
 * disclosure in the app.
 *
 * `selectClass` is left exactly as it was, chevron-less, because nine files
 * still spread it onto their own raw <select> elements and a padding change
 * there would open a gap none of them has an icon to fill. Use the component.
 *
 * ── The edge (founder note 32b) ────────────────────────────────────────────
 * Nothing here spells a border: `selectClass` is `inputVariants()` plus
 * `appearance-none`, so the quiet `border-border` hairline that replaced the
 * heavier blue-ish `border-input` in ui/input.tsx arrives here for free — which
 * is what re-dresses the CSV column mapper's native selects, the one import
 * control that still spreads the raw class.
 *
 * ── The dress (founder notes 12 and 15) ────────────────────────────────────
 * The COMPONENT wears the control pill out of `ui/control.ts` — the dashboard
 * filters' own dress — so the two legitimate native selects do not stand out
 * as strangers beside the SelectMenu pills around them. The dress lands after
 * `selectClass` and before the caller's `className`, so it is the default and
 * a dense layout can still opt out by restating the input geometry. The raw
 * `selectClass` spreads named above keep the old input skin until their pages
 * migrate to the component; that drift is theirs to close, not this file's to
 * force. */
const selectClass = cn(inputVariants(), "appearance-none")

function Select({
  className,
  wrapperClassName,
  children,
  ...props
}: React.ComponentProps<"select"> & {
  /** Width/layout for the field's box (`w-auto` in a filter row). The select
   *  itself keeps `className`. */
  wrapperClassName?: string
}) {
  return (
    <span
      data-slot="select-field"
      className={cn("relative flex w-full min-w-0 items-center", wrapperClassName)}
    >
      <select
        data-slot="select"
        className={cn(
          selectClass,
          /* The pill dress replaces the input skin it inherits from
             selectClass; a native select posts and focuses exactly as before,
             only the box the reader sees changes. */
          CONTROL_TRIGGER,
          /* Width is layout, not the dress: a form column stays full width,
             and a filter row passes w-auto as it always did. */
          "w-full",
          /* The dress's 2xs type is 15px; a coarse pointer must stay at 16 or
             iOS zooms the viewport when the picker opens — the same guard
             inputVariants carries for text fields. */
          "pointer-coarse:text-base",
          /* pe-9 clears the chevron's lane on the logical end, so a long
             option label truncates before it reaches the arrow in both
             directions. */
          "pe-9",
          className
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon
        aria-hidden
        /* end-4 matches the SelectMenu pill, whose flex-placed caret sits at
           the px-4 padding edge — the two selects must be twins closed. */
        className="pointer-events-none absolute end-4 size-4 shrink-0 text-muted-foreground"
      />
    </span>
  )
}

export { Select, selectClass }
