import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2Icon } from "lucide-react"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

/**
 * THE BUTTON SYSTEM (§ actions).
 *
 * The brief names four variants — primary, secondary, ghost, danger — and three
 * sizes. That is what a reader meets, and those four names are the canonical
 * spelling from here on. The set below is longer than four for two reasons, both
 * of them call sites rather than taste:
 *
 *   - `default`, `outline` and `destructive` are the SAME variants under the
 *     names 122, 8 and 15 existing call sites already pass. They are aliases,
 *     not extra designs: `primary` and `default` emit the identical class
 *     string, as do `secondary`/`outline` and `danger`/`destructive`. Nothing in
 *     the app moves, and new code has one obvious spelling.
 *   - `link` (5 call sites) and `segment` (the Segmented control's own item) are
 *     kept because they are not buttons in the brief's sense at all: one is
 *     inline prose, the other is one choice inside a track. Deleting either
 *     would break real pages to make a list shorter.
 *
 * There is no `luminous` variant here to remove — that one belongs to the
 * marketing site's Button (apps/web), which is a different file with a different
 * job; the workspace's copy never had it.
 *
 * WHAT MOVED, and why:
 *   - THE SHAPE IS NOW THE PILL. The founder kept measuring every button against
 *     the dashboard's "Last 12 months" and "All buildings" controls — the h-11
 *     fully-round white pills defined once in ui/control.ts — and everything
 *     that was not that shape read as cheap beside them (founder notes 20/33:
 *     the maintenance page's New request, the payment page's action row, the
 *     pager under every table). So the button wears the same dress: rounded-pill
 *     at every size, h-11 for the default, and surfaces that are fills and
 *     shadows rather than hairlines. The control skin's own constants are not
 *     imported here because they carry the trigger's height, padding and type
 *     size in one string, and those belong to this file's SIZE axis — but the
 *     values below are the skin's values, and a drift between the two files is
 *     a bug in this one.
 *   - The default height is 44px, which is the touch minimum on ANY pointer, so
 *     the default/lg/xl/icon sizes no longer need a `pointer-coarse:` bump; only
 *     `sm` (36px, for dense table rows) keeps one. Buttons no longer share the
 *     text field's 32px rest height — a field is a place to read back what was
 *     typed, a button is a thing to press, and the founder's design gives the
 *     press the bigger target.
 *   - `size="sm"` type stays at 15px, the body floor, from the earlier lift.
 *   - `loading` exists (below). Nine call sites had each hand-written a spinner,
 *     a disabled and a label swap.
 */
const buttonVariants = cva(
  // --ring is bound to the measured --org-ink; at full opacity it clears WCAG
  // 3:1 against the page in both palettes. The /60 the ring shipped at was an
  // unmeasured modifier applied on top of a measured token, which dropped every
  // brand below 3:1 (worst 2.38), so no alpha here.
  // cursor-pointer: Tailwind v4 preflight stopped supplying it, and asChild
  // renders non-button elements that never had it. The press settles the
  // button in place (scale, a compositor property) — momentary feedback, not
  // an animation, so it reads instantly at data-entry speed.
  // rounded-pill, not rounded-md: the one shape every small control in the
  // workspace wears (ui/control.ts). The transparent border stays in the box so
  // aria-invalid can colour it without the button growing a pixel.
  "group/button inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-pill border border-transparent text-sm leading-tight font-medium whitespace-nowrap transition-[color,background-color,border-color,text-decoration-color,fill,stroke,scale] outline-none select-none active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        /* PRIMARY — the client's brand, never a hex (§ every office sets its
           own, and a red-branded client must still work). This is the SAME fill
           the header's search circle paints (workspace/header-search), which is
           why on the near-black demo brand the primary button reads as the ink
           circle the founder points at — the shape carries the resemblance, the
           token carries the office's colour. Both states arrive measured from
           contrast.ts: the hover step moves away from the page rather than
           toward the label, and the label was chosen to clear 4.5 on both
           fills. Mixing here instead is how a button ends up AA at rest and
           3.6:1 under the cursor. */
        primary: "bg-primary text-primary-foreground hover:bg-primary-hover",
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        /* SECONDARY — a card-family pill, quiet and colourless at rest
           (§ only problems get colour). This is the workhorse, and it is
           the variant 122 call sites spell `outline`.

           NO TINT, NO SHADOW, NO HAIRLINE AT REST (founder, note 31,
           superseding note 35's 92/8 tonal step): the pill is EXACTLY the
           card surface — plain bg-card, full stop, the same dress
           CONTROL_TRIGGER wears (ui/control.ts; a drift between the two
           files is a bug in this one) — because uniformity with the card it
           stands on outranks separation from it. Rest rides the runtime
           --card token, so night and every re-branded office follow without
           a dark: arm. HOVER alone may still tint: the 82/18 lean toward
           the wool canvas stays as the pressed-into-the-ground feedback.
           The one approved shadow — the ON_CANVAS trigger's soft lift —
           stays where it lives, in ui/control.ts. */
        secondary:
          "bg-card hover:bg-[color-mix(in_oklab,var(--card)_82%,var(--canvas))]",
        outline:
          "bg-card hover:bg-[color-mix(in_oklab,var(--card)_82%,var(--canvas))]",
        /* GHOST — nothing at rest, the brand wash under the cursor. A
           dismissal, a row action, an icon button in a toolbar. */
        ghost: "hover:bg-brand-wash hover:text-brand-ink",
        /* DANGER — --destructive, as a wash with its measured ink on top, never
           a red block. The label reads ON the wash, not against it:
           --destructive-ink clears 4.5:1 on the 10%/15% fills in both palettes,
           the same wash-and-ink pairing the status colours use. The old form
           set text and fill to one colour and moved hover toward the label,
           failing exactly under the cursor.

           Colour is never the only signal (§ 8% of men here have a colour
           vision deficiency): every call site pairs this with an icon and a
           verb, and the undo toast — not this button — is what actually
           protects the data (§10, undo not confirm). */
        danger: "bg-destructive/10 text-destructive-ink hover:bg-destructive/15",
        destructive:
          "bg-destructive/10 text-destructive-ink hover:bg-destructive/15",
        /* Not a button in the brief's sense: a link inside prose that happens to
           be actionable. Kept for its 5 call sites. */
        link: "text-brand-ink underline-offset-4 hover:underline",
        /* One choice inside a Segmented track. The pressed state used to be a
           PLANE rather than a colour — a raised card on the track's recess —
           on the argument that a segmented control should not compete with the
           brand beside it. THE BRAND-COLOUR LAW OVERRULES THAT: a chosen
           segment is a selected state, and every selected state in this
           workspace paints from the org's Primary Colour and rethemes with
           Branding. `bg-primary` with its measured `--primary-foreground` is a
           full luminance inversion, so the signal is stronger than the raised
           plane was AND still owes nothing to hue — it survives a colour
           vision deficiency and a greyscale print exactly as the plane did.
           The radius joins the family too (founder, note 19: "why are some
           buttons round and some not?"): rounded-sm was the last square corner
           in the control vocabulary. */
        segment:
          "rounded-pill text-muted-foreground hover:text-foreground aria-pressed:border-transparent aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:shadow-none focus-visible:ring-offset-0",
      },
      /* THREE SIZES (sm / default / lg). The DEFAULT is the control skin's own
         h-11 — the height of the dashboard's filter pills, the header's circular
         chrome and the restyled select triggers — so a button standing in a
         toolbar beside any of them lines up without restating anything, and a
         44px default is already the touch minimum, so only `sm` still needs a
         `pointer-coarse:` bump (it keeps 36px for dense table rows and grows on
         a device whose PRIMARY pointer is a finger).

         The paddings step 16/20/24 with the heights: a pill's round ends eat
         into the label's room, so the box breathes more than the old
         rectangle's 8/12/16 did — this is most of what "spacy" means. */
      size: {
        sm: "h-9 px-4 pointer-coarse:h-11",
        /* `md` is `default` under the brief's name, the same way inputVariants
           carries both; `default` stays because it is the cva default and every
           call site that passes nothing lands on it. */
        md: "h-11 px-5",
        default: "h-11 px-5",
        lg: "h-12 px-6",
        /* The 48px target the sign-in and onboarding screens are specified
           around (§8.14), matching `inputVariants({ inputSize: "xl" })`. The
           same box as `lg` now that the whole family stands taller; it keeps
           its name because the auth screens are specified against it. */
        xl: "h-12 px-6 text-base",
        /* An icon button is a SHAPE, not a fourth size: a square of the same
           height as the size it stands next to — at the default height that is
           the 44px circle the workspace header's own icon buttons are drawn
           at. */
        icon: "size-11",
        "icon-sm": "size-9 pointer-coarse:size-11",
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
  loading = false,
  disabled,
  children,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /**
     * Something is in flight. Adds the spinner, disables the button and marks
     * it aria-busy, and KEEPS THE LABEL — a button that becomes a bare spinner
     * has thrown away the one thing that says what is happening, and this
     * reader is submitting a tenant's rent, not admiring a loader.
     *
     * Under `prefers-reduced-motion` the global kill-switch stops the spinner
     * turning; it stays as a static mark, and the disabled state is what
     * actually carries "wait" for that reader.
     *
     * Ignored when `asChild` is set: Slot takes exactly one child, so a caller
     * rendering a <Link> owns its own pending affordance.
     */
    loading?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"
  const showSpinner = loading && !asChild

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      data-loading={loading ? "" : undefined}
      aria-busy={loading || undefined}
      disabled={disabled || (loading && !asChild) || undefined}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    >
      {showSpinner ? (
        <>
          <Loader2Icon aria-hidden className="animate-spin" />
          {children}
        </>
      ) : (
        children
      )}
    </Comp>
  )
}

export { Button, buttonVariants }
