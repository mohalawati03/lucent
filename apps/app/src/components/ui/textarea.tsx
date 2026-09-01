import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { CircleAlertIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * The multi-line field, speaking exactly the Input's language: the same Cloud
 * fill, the same quiet --border hairline edge (founder note 32b — the border
 * the organisation form's default-language field wears, now the one field edge
 * in the app; ui/input.tsx carries the full note), the same focus ring, the
 * same 15px body floor, the same error grammar (border + ring + icon, never
 * hue alone).
 *
 * It is NOT `cn(inputVariants(), "h-auto py-2")`, which is what six forms were
 * each writing by hand: a fixed-height variant coaxed into being tall carries
 * the input's `h-8` in the class string, so any later utility ordering could
 * collapse it, and it never gained a min-height, a resize rule or the error
 * icon. Those six call sites become `<Textarea rows={3} />`.
 *
 * `resize-y` only. Horizontal resize would let a reader drag a notes field past
 * its column and break the form's grid, and it is meaningless in a stacked
 * layout; vertical is the one axis a long note actually needs.
 */
const textareaVariants = cva(
  [
    "w-full min-w-0 resize-y rounded-md border border-border bg-card text-foreground transition-colors outline-none",
    "placeholder:text-muted-foreground",
    "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
    "disabled:cursor-not-allowed disabled:resize-none disabled:bg-muted disabled:opacity-70",
    /* `pe-9` clears the icon's lane on the logical end so the first line of a
       note never runs under the mark, in either direction. */
    "aria-invalid:border-destructive aria-invalid:pe-9 aria-invalid:ring-2 aria-invalid:ring-destructive/20",
  ].join(" "),
  {
    variants: {
      textareaSize: {
        /* The padding pairs with `Input inputSize="sm"`. */
        sm: "min-h-16 px-2 py-1.5 text-base pointer-fine:md:text-sm",
        /* The padding pairs with `Input inputSize="md"`; the min-height is two
           lines of Arabic at its taller leading, so the box never opens
           shorter than the text it is about to hold. */
        md: "min-h-20 px-2.5 py-2 text-base pointer-fine:md:text-sm",
      },
    },
    defaultVariants: {
      textareaSize: "md",
    },
  }
)

function Textarea({
  className,
  wrapperClassName,
  textareaSize = "md",
  rows = 3,
  ...props
}: React.ComponentProps<"textarea"> &
  VariantProps<typeof textareaVariants> & {
    /** Width/layout for the field's box. The textarea keeps `className`. */
    wrapperClassName?: string
  }) {
  return (
    /* Unconditional wrapper, CSS-hidden icon — same reasoning as Input: a
       wrapper that appeared with the error would remount the control and throw
       away a half-typed note. */
    <span
      data-slot="textarea-field"
      className={cn("relative flex w-full min-w-0", wrapperClassName)}
    >
      <textarea
        data-slot="textarea"
        data-size={textareaSize}
        rows={rows}
        className={cn("peer", textareaVariants({ textareaSize, className }))}
        {...props}
      />
      {/* Pinned to the first line rather than centred: a six-line note would
          otherwise carry its mark somewhere in the middle of the prose. */}
      <CircleAlertIcon
        aria-hidden
        className="pointer-events-none absolute end-2.5 top-2 hidden size-4 text-destructive-ink peer-aria-invalid:block"
      />
    </span>
  )
}

export { Textarea, textareaVariants }
