"use client"

import * as React from "react"
import { RadioGroup as RadioGroupPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { Label } from "@/components/ui/label"

/**
 * The workspace radio, the Checkbox's twin: same 20px circle, same near
 * colourless rest state, same brand only once chosen, same transparent 44px
 * ::before on a coarse pointer.
 *
 * The group, not the input, is the primitive. A radio on its own is meaningless
 * and a hand-rolled set of them is where keyboard behaviour goes wrong: Radix's
 * RadioGroup gives the set ONE tab stop with the arrows moving between choices
 * (which is what a screen reader and a keyboard user expect of a radio group,
 * and what a row of bare <input type="radio"> never does correctly once it is
 * wrapped in flex containers), and it reads direction from the app's
 * DirectionProvider so the arrows run the right way in Arabic with no branch
 * here.
 *
 * When to use it rather than a Select: three or four choices that a reader
 * should be able to COMPARE without opening anything. More than that, or a list
 * that grows with the data (buildings, owners), is a Select.
 */
function RadioGroup({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return (
    <RadioGroupPrimitive.Root
      data-slot="radio-group"
      className={cn("flex flex-col gap-2.5", className)}
      {...props}
    />
  )
}

function Radio({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio"
      className={cn(
        "peer relative flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-input bg-card outline-none transition-colors",
        "hover:border-ring/60",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "data-[state=checked]:border-primary",
        "disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60",
        "aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20",
        /* The 44px touch target, invisible and pointer-only. */
        "before:absolute before:-inset-3 before:hidden before:content-[''] pointer-coarse:before:block",
        className
      )}
      {...props}
    >
      {/* A filled dot inside a ringed circle rather than a solid disc: the ring
          stays visible when chosen, so the shape says "one of a set" at rest
          and when picked. The dot is 10px — half the box, the ratio that still
          reads at a glance on a 1366x768 laptop. */}
      <RadioGroupPrimitive.Indicator
        data-slot="radio-indicator"
        className="size-2.5 rounded-full bg-primary"
      />
    </RadioGroupPrimitive.Item>
  )
}

/**
 * One choice with its label and optional explanation — the shape a settings
 * screen or a mode picker wants. The label is a real <label for>, so the words
 * are part of the target.
 */
function RadioField({
  id,
  value,
  label,
  description,
  className,
  labelClassName,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Item> & {
  value: string
  label: React.ReactNode
  description?: React.ReactNode
  labelClassName?: string
}) {
  const generatedId = React.useId()
  const fieldId = id ?? generatedId
  const descriptionId = description ? `${fieldId}-description` : undefined

  return (
    <div
      data-slot="radio-field"
      className={cn("flex w-fit items-start gap-2.5", className)}
    >
      <Radio
        id={fieldId}
        value={value}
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

export { RadioGroup, Radio, RadioField }
