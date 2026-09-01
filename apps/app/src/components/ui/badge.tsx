import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

/**
 * A quiet pill. It carries a FILL, an ICON and a WORD, and the word is what
 * makes it work: roughly 8% of men have a colour vision deficiency and this
 * product's readers are mostly men in their fifties, so no state in the app may
 * ride on hue alone (§3). The fill is the fastest signal for the reader who can
 * see it and pure decoration for the reader who cannot; the icon and the label
 * are what actually carry the meaning.
 *
 * Badge is the GENERIC pill: a tag, a count, a lifecycle word. For the four
 * fixed payment statuses use StatusChip (components/ui/status-chip.tsx), which
 * takes the icon out of the caller's hands entirely so it cannot be forgotten.
 *
 * ── the geometry ─────────────────────────────────────────────────────────────
 * h-5 with rounded-md is not a compromise, it is a pill: the radius scale's
 * `md` step is 10px, which is exactly half of 20px, so the ends are already
 * fully round and the shape agrees with the rest of the system rather than
 * introducing a second radius vocabulary. 14px label (the type scale's
 * `tableHeader` step, which the founder's scale names for "table headers and
 * badges") over 12px icons, on the 4/8 spacing scale.
 *
 * `align-middle` is on the base because nearly every badge in the app sits in a
 * table cell beside a line of text, and four call sites were each adding it by
 * hand.
 */
const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 align-middle text-xs font-medium whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        /* The two quiet neutrals. A badge at rest is almost colourless (§6):
           these are the default, and a state only earns a tone when a person
           has to do something about it. */
        default: "bg-secondary text-secondary-foreground",
        outline: "border-border text-muted-foreground",
        /* The warm fill, in the role the brief names for it: a tag. Dune can
           never be a text colour (it cannot carry readable contrast), so it
           appears here as a background with the page's own ink on top — which
           is also why it survives the dark palette, where Dune becomes a warm
           near-black and the ink becomes a warm white. */
        dune: "bg-dune text-foreground",
        /* The four status tones are fixed and never follow the client's brand
           (§6). Each carries its own label, so the meaning survives for a
           reader who cannot separate the hues. */
        cleared: "bg-cleared-surface text-cleared",
        pending: "bg-pending-surface text-pending",
        bounced: "bg-bounced-surface text-bounced",
        overdue: "bg-overdue-surface text-overdue",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
