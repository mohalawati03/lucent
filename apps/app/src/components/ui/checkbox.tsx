"use client"

import * as React from "react"
import { Checkbox as CheckboxPrimitive } from "radix-ui"
import { CheckIcon, MinusIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { Label } from "@/components/ui/label"

/**
 * The workspace checkbox. A real box, 20px, with the client's brand as the tick
 * fill — not `accent-color` on a native input, which is what eight files were
 * using: `accent-primary` paints the OS widget in the brand and leaves its
 * shape, its border and its focus ring to the operating system, so the same
 * form looked like three different products across Chrome, Safari and Windows,
 * and it cannot carry an indeterminate state that a table's header needs.
 *
 * At rest it is almost colourless — a --border-strong edge on the Cloud fill.
 * The brand appears only once it is CHECKED, which is the whole grammar of the
 * redesign: only a decision, or a problem, gets colour.
 *
 * THE HIT AREA. The box stays 20px in both palettes and at every width, because
 * desktop density is the point of this product; the 44px touch minimum is met
 * by a transparent ::before that reaches 12px past every edge on a coarse
 * primary pointer (20 + 24 = 44). A phone gets a real 44px target without the
 * box growing on the laptop the office actually works on.
 */
function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "group/checkbox peer relative flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-input bg-card text-primary-foreground outline-none transition-colors",
        "hover:border-ring/60",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "data-[state=checked]:border-primary data-[state=checked]:bg-primary",
        "data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary",
        "disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60",
        "aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20",
        /* The 44px touch target, invisible and pointer-only. An explicit 44px
           box centred on the control, NOT a negative inset off the box: the
           inset version measured 42px live (the border box is not always the
           20px the utility implies) and 2px under the floor is still under it. */
        "before:absolute before:start-1/2 before:top-1/2 before:hidden before:size-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-[''] pointer-coarse:before:block rtl:before:translate-x-1/2",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="flex items-center justify-center text-current"
      >
        {/* Both glyphs are always mounted and swapped by CSS on the Root's
            data-state. Branching on the `checked` prop instead would leave an
            UNCONTROLLED checkbox (defaultChecked, which four of the call sites
            use) unable to show its own indeterminate state. strokeWidth 3: a
            1.5px hairline tick inside a 20px box reads as a smudge at arm's
            length, which is the distance this reader sits at. */}
        <CheckIcon
          aria-hidden
          strokeWidth={3}
          className="size-3.5 group-data-[state=indeterminate]/checkbox:hidden"
        />
        <MinusIcon
          aria-hidden
          strokeWidth={3}
          className="hidden size-3.5 group-data-[state=indeterminate]/checkbox:block"
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

/**
 * The shape every call site actually wants: a box, its label, and an optional
 * second line. Replaces the hand-written
 * `<label className="flex items-center gap-2 …"><input type="checkbox" …/>text</label>`
 * that eight files each wrote slightly differently.
 *
 * The label is a real <label for>, so the WORD is part of the target — which on
 * a phone matters more than the box's own 44px, and which the raw markup only
 * got right when the author remembered to wrap the input.
 */
function CheckboxField({
  id,
  label,
  description,
  className,
  labelClassName,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root> & {
  label: React.ReactNode
  /** A quiet second line: what the box will actually do. */
  description?: React.ReactNode
  labelClassName?: string
}) {
  const generatedId = React.useId()
  const fieldId = id ?? generatedId
  const descriptionId = description ? `${fieldId}-description` : undefined

  return (
    <div
      data-slot="checkbox-field"
      /* items-start, not items-center: with a description the box belongs on
         the first line of the text, not floating in the middle of two. mt-px
         seats it optically against a 15px cap-height in both scripts. */
      className={cn("flex w-fit items-start gap-2.5", className)}
    >
      <Checkbox
        id={fieldId}
        aria-describedby={descriptionId}
        className="mt-px"
        {...props}
      />
      <div className="flex flex-col gap-0.5">
        <Label htmlFor={fieldId} className={cn("font-medium", labelClassName)}>
          {label}
        </Label>
        {description && (
          <p id={descriptionId} className="text-sm text-muted-foreground">
            {description}
          </p>
        )}
      </div>
    </div>
  )
}

export { Checkbox, CheckboxField }
