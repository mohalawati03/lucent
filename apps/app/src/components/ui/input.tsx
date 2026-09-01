import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { CircleAlertIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * The workspace text field. A Cloud (--surface-raised) field on the Parchment
 * page, a quiet --border hairline edge, and 15px type — the body floor,
 * because the reader is 35 to 60 and sits with this for an hour at a time.
 *
 * ── THE EDGE (founder note 32b) ────────────────────────────────────────────
 * It was `border-input` (--input → --grey-400 by day, the #5f89ad blue by
 * night): a heavy, distinctly blue line chosen for a 3:1 field-edge ratio. The
 * founder picked the ORGANISATION FORM'S DEFAULT-LANGUAGE FIELD out of the
 * settings page and asked for its border everywhere that wore the heavier
 * blue-ish one. That field's border is `border-border` (--border: #c8d9e6 on
 * the light palette, #26374e on the dark), so `border-border` is the token,
 * and it lands HERE because `inputVariants` is what the Select, the SelectMenu
 * trigger and the DatePicker field all size themselves from — one edit and
 * every field on the settings, import and export surfaces agrees.
 *
 * What that costs, stated plainly: --border is a lighter line than --input, so
 * the resting edge no longer clears 3:1 against the card. The focus state is
 * unchanged (--ring border plus a 2px ring), the error state is unchanged
 * (border + ring + icon), and a disabled field still fills with --muted — so
 * every state a reader must not miss is still carried by more than the edge.
 *
 * `inputVariants` is exported and consumed by three other primitives (the
 * native Select, the SelectMenu trigger, the DatePicker field) so that a text
 * field, a select and a date standing in one form row are the same height
 * without any of them restating it. Nothing wrapper-dependent belongs in the
 * cva base for that reason.
 */
const inputVariants = cva(
  [
    "w-full min-w-0 rounded-md border border-border bg-card text-foreground transition-colors outline-none",
    "file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
    "placeholder:text-muted-foreground",
    "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30",
    "disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70",
    /* The error state is a BORDER, a RING and an ICON (below) — never the hue
       on its own. Eight percent of men have a colour vision deficiency and this
       user base is mostly men in their fifties, so a red edge is the weakest of
       the three signals, not the signal. `pe-9` clears the icon's lane on the
       logical end, so a value never runs under it in either direction. */
    "aria-invalid:border-destructive aria-invalid:pe-9 aria-invalid:ring-2 aria-invalid:ring-destructive/20",
  ].join(" "),
  {
    variants: {
      /* Not `size`: <input size> is already a number attribute in HTML, and
         shadowing it would take a valid prop away from the caller. */
      inputSize: {
        /* A filter row or a dense inline edit — the height of `Button size="sm"`
           so the two align when they sit side by side. */
        sm: "h-7 px-2 py-0.5 text-base pointer-fine:md:text-sm pointer-coarse:h-11 pointer-coarse:px-3",
        /* The form default, and the height of `Button size="default"`.
           The workspace is a dense data-entry tool, so a form row is short —
           but only under a fine pointer. On a coarse primary pointer (phone,
           tablet) the field rises to the 44px touch minimum, and the type stays
           16px there (`pointer-fine:md:text-sm` rather than `md:text-sm`) so
           iOS never zooms the viewport on focus. A desktop mouse at any width
           keeps h-8/15px exactly as it was. */
        md: "h-8 px-2.5 py-1 text-base pointer-fine:md:text-sm pointer-coarse:h-11 pointer-coarse:px-3",
        /* `default` is `md` under its original name. It stays because
           `inputVariants()` is called bare in three other files and because
           every existing call site that passes nothing must not move by 4px;
           new code should ask for `md`. */
        default:
          "h-8 px-2.5 py-1 text-base pointer-fine:md:text-sm pointer-coarse:h-11 pointer-coarse:px-3",
        /* The 48px target the sign-in and onboarding screens are specified
           around, matching the button's `xl`. */
        xl: "h-12 px-3 text-base",
      },
    },
    defaultVariants: {
      inputSize: "default",
    },
  }
)

function Input({
  className,
  wrapperClassName,
  type,
  inputSize = "default",
  ...props
}: React.ComponentProps<"input"> &
  VariantProps<typeof inputVariants> & {
    /** Width/layout for the field's box. The input itself keeps `className`. */
    wrapperClassName?: string
  }) {
  return (
    /* The wrapper is UNCONDITIONAL and the icon is hidden by CSS rather than
       unmounted. A field that grew a wrapper the moment it became invalid would
       remount its <input> mid-keystroke and drop focus and the caret — the last
       thing a data-entry tool may do. It reproduces the input's own box model
       (`w-full min-w-0`), so a field in a flex row behaves exactly as the bare
       input did before it was wrapped. */
    <span
      data-slot="input-field"
      className={cn("relative flex w-full min-w-0 items-center", wrapperClassName)}
    >
      <input
        type={type}
        data-slot="input"
        data-size={inputSize}
        className={cn("peer", inputVariants({ inputSize, className }))}
        {...props}
      />
      {/* aria-hidden: the message itself is the field's error text, rendered and
          announced beneath the control by the caller's field wrapper. This mark
          is the non-colour cue at the control, not a second announcement. */}
      <CircleAlertIcon
        aria-hidden
        className="pointer-events-none absolute end-2.5 hidden size-4 text-destructive-ink peer-aria-invalid:block"
      />
    </span>
  )
}

export { Input, inputVariants }
