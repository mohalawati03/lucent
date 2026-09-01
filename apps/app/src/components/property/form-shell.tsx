import * as React from "react"

import { RecordCard, RecordCardHeader } from "@/components/shared/record-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * THE FORM SHELL — the three pieces every create/edit screen in the workspace is
 * built from, so a form reads as the same product as the dashboard beside it.
 *
 * Before this, nine forms were a bare `<form className="flex max-w-2xl flex-col
 * gap-6">` holding `<section className="grid gap-4 sm:grid-cols-2">` — no titles,
 * no plane, a two-column grid applied to every field whether or not the pair
 * belonged together, and a submit row that was three buttons on the page ground.
 * A long form (the contract form: eighteen fields) was a wall of inputs.
 *
 * ── the plane ───────────────────────────────────────────────────────────────
 * `FormSection` is drawn on `RecordCard`, the SAME surface the record pages use:
 * Porcelain, radius 27, 24px of padding, an 18px internal gap, no border and no
 * shadow — the canvas underneath separates one section from the next. A form and
 * the record it writes to are then literally the same geometry, which is what
 * "every page must look like it belongs beside the dashboard" means in practice.
 * It is NOT `ui/card.tsx`: that primitive's border, shadow and 20px radius belong
 * to the app's older surfaces.
 *
 * ── one column ──────────────────────────────────────────────────────────────
 * A section stacks its fields in ONE column. Two columns are opted into, per
 * pair, with `FieldPair`, and only where the two fields are genuinely one thing:
 * a name in both scripts, a period's start and end, a latitude and a longitude,
 * a figure and its tax. Everything else gets a row of its own, so the reading
 * order down a form is a single line rather than a zig-zag — and so a field's
 * label is never orphaned above a control on the far side of a gap.
 */
export const FormSection = ({
  title,
  description,
  id,
  children,
  className,
  contentClassName,
}: {
  title: string
  /** A quiet second line under the title: what this group of fields is for. */
  description?: string
  id?: string
  children: React.ReactNode
  className?: string
  contentClassName?: string
}) => (
  <RecordCard className={className}>
    <RecordCardHeader title={title} description={description} id={id} />
    <div className={cn("flex flex-col gap-4", contentClassName)}>{children}</div>
  </RecordCard>
)

/**
 * The ONE two-column construct in the forms. Two genuinely paired short fields
 * side by side from `sm` up, stacked below it. Nothing else may open a second
 * column: if a field does not have a twin, it takes the full row.
 */
export const FieldPair = ({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) => (
  <div className={cn("grid gap-4 sm:grid-cols-2", className)}>{children}</div>
)

/**
 * THE ACTION BAR. Sticky to the bottom of the viewport on every form, at every
 * width — `position: sticky` costs nothing on a form that already fits, because
 * a sticky box only leaves the flow once its container overflows, so the short
 * forms look exactly as they did while the long ones keep Save in reach without
 * a scroll to the end. It replaces the `.sticky-submit` class, which only stuck
 * below `lg`: the contract form is 1600px tall on a 1366x768 laptop, which is
 * precisely where the office actually works.
 *
 * It is drawn on the same Porcelain plane as the sections above it, so the row
 * that scrolls under it is covered rather than showing through.
 *
 * ORDER: quiet action first, commit last, both at the inline END — the house
 * rule the modal footer and the forms showcase already state. In Arabic the pair
 * moves to the left with the reading order and the primary stays the last thing
 * the eye reaches.
 *
 * NO DOUBLE SUBMIT: `loading` on the Button disables it, marks it aria-busy and
 * keeps its label beside the spinner, so a second click during the round trip
 * lands on a disabled control rather than posting the form twice.
 */
export const FormActions = ({
  submitLabel,
  savingLabel,
  pending,
  cancelLabel,
  onCancel,
  variant = "default",
  children,
}: {
  submitLabel: string
  savingLabel: string
  pending: boolean
  cancelLabel: string
  onCancel: () => void
  /** `destructive` for the one form that ends something (terminate). */
  variant?: "default" | "destructive"
  /** An extra note that belongs with the actions, e.g. a top-level error. */
  children?: React.ReactNode
}) => (
  <div
    className={cn(
      "sticky bottom-0 z-20 flex flex-col gap-3 rounded-card bg-card p-6 max-sm:p-5",
      /* THE EDGE. The bar is the same Porcelain as the sections it covers, so
         without a line the two fills merge and the row reads as floating in a
         card rather than sitting on top of one. An INSET hairline, which is the
         same device the stuck table header uses (responsive.css) and the only
         one that follows a 27px radius instead of squaring it off. */
      "shadow-[inset_0_1px_0_var(--hairline)]",
      /* A phone with a home indicator keeps its own gap under the row. */
      "pb-[max(1.5rem,env(safe-area-inset-bottom))] max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]"
    )}
  >
    {children}
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
        {cancelLabel}
      </Button>
      <Button type="submit" variant={variant} loading={pending}>
        {pending ? savingLabel : submitLabel}
      </Button>
    </div>
  </div>
)
