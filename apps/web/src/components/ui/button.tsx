import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline:
          /* Round 7, the founder: round 5's 1.5px hairline read too thin and
             round 6's border-2 too heavy — he wants the rung BETWEEN them, so
             the width lands on 1.75px and NOTHING else moves.
             WHY THE WIDTH AND NOT A COLOUR STEP. The other way to split the
             difference is 1.5px painted stronger, and that is the one move
             this variant is not allowed to make: round 4 tried a darker edge
             (the --input rung) and the founder rejected the pair outright,
             then round 5 restored these exact colours. Touching the colour
             re-opens a question he has already closed twice; touching only
             the width leaves every settled decision standing.
             The colours are therefore round 5's restoration untouched: the
             quiet --border ice in daylight, the text's own light at 35% at
             night. The dark edge stays keyed off --foreground rather than a
             fixed white so band scopes that flip the ground flip this edge
             with it. */
          "rounded-full border-[1.75px] border-border bg-transparent hover:bg-secondary/60 hover:text-foreground aria-expanded:bg-secondary aria-expanded:text-foreground dark:border-foreground/35",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
        /* The primary CTA is literally the brand blue (§4.1 names Lumen as the
           buttons colour). It used to hard-code oklch(0.41 0.1 258), which
           rendered #254A80 — near Lumen, not Lumen. Hover is a color-mix off
           the same token, so the pair can never drift apart again. */
        luminous:
          /* the label reads --lumen-contrast rather than hard-coding "white in
           light, dark at night": the band scopes re-point --lumen (Sky on a
           night band, Slate on the page), and only a token that travels WITH
           lumen can keep the label legible in every scope. */
          /* hover lifts toward the light in BOTH themes. The dark hover used
             to mix 12% black into Sky, so the footer CTA (always inside the
             dark scope) dimmed under the pointer — the founder read it as
             dull. An ice lift instead: the same brand hue stepped toward
             white, so the button brightens on approach the way every other
             light on the site does. */
          "rounded-full bg-[var(--lumen)] text-[var(--lumen-contrast)] hover:bg-[color-mix(in_oklch,var(--lumen)_76%,white)] active:scale-[0.99] dark:hover:bg-[color-mix(in_oklch,var(--lumen)_72%,white)]",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pe-2 has-data-[icon=inline-start]:ps-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pe-1.5 has-data-[icon=inline-start]:ps-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pe-1.5 has-data-[icon=inline-start]:ps-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pe-2 has-data-[icon=inline-start]:ps-2",
        /* sentence case like every other size — and no letter-spacing,
           which would break Arabic letter joining under rtl */
        xl: "h-11 gap-2 rounded-full px-8 text-sm font-medium",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
