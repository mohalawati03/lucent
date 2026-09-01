"use client"

import * as React from "react"
import { Switch as SwitchPrimitive } from "radix-ui"
import { useTranslations } from "next-intl"
import { CheckIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { Label } from "@/components/ui/label"

/**
 * The settings boolean: something that takes effect the moment it is thrown, as
 * opposed to a Checkbox, which is an answer inside a form that a Save button
 * commits. Choosing between the two is that question and nothing else.
 *
 * READABLE WITHOUT COLOUR — three signals, only one of which is hue:
 *   1. the KNOB'S POSITION (start edge = off, end edge = on), which is a shape,
 *      not a colour, and which mirrors correctly in Arabic;
 *   2. a TICK inside the knob when it is on;
 *   3. the state in WORDS beside it, which `ToggleField` renders by default.
 * A colour-blind reader, or a manager glancing at a printout, can read every
 * one of them.
 *
 * The 44px touch target is a transparent ::before reaching 10px above and below
 * the 24px track (24 + 20 = 44) on a coarse primary pointer, so the control
 * stays the quiet 44x24 rail it should be on the laptop.
 */
function Toggle({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="toggle"
      className={cn(
        "peer relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent p-0.5 outline-none transition-colors",
        /* Off is the sunken neutral with a visible edge — a recess, not a
           colour. On is the client's brand, because a switch that is on is a
           decision the reader made. */
        "border-input bg-muted",
        "data-[state=checked]:border-primary data-[state=checked]:bg-primary",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "disabled:cursor-not-allowed disabled:opacity-60",
        "before:absolute before:inset-x-0 before:-inset-y-2.5 before:hidden before:content-[''] pointer-coarse:before:block",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="toggle-thumb"
        className={cn(
          /* The knob carries a hairline of its own. On paper the Cloud fill
             already separates it from the sunken track, but at night --card and
             --muted are two neighbouring darks and the knob vanished into the
             rail — which would have made POSITION, the signal this control
             leans on hardest, unreadable in the dark palette. A 1px border
             costs nothing and works in both. */
          "group/toggle-thumb pointer-events-none flex size-5 items-center justify-center rounded-full border border-border bg-card transition-transform duration-200 motion-reduce:transition-none",
          /* A transform cannot be written logically, so the RTL travel is the
             one direction-aware line in this file — the same single override the
             workspace drawer needs, for the same reason. */
          "translate-x-0 data-[state=checked]:translate-x-5 rtl:data-[state=checked]:-translate-x-5",
          /* The knob keeps the Cloud fill in both states, so the moving part is
             always the same object and the eye tracks it. */
          "text-primary"
        )}
      >
        {/* The tick is the second, non-positional signal that the switch is
            thrown. It keys on the THUMB's own data-state (Radix stamps it on
            both parts), so a bare <Toggle> outside a ToggleField shows it
            too. */}
        <CheckIcon
          aria-hidden
          strokeWidth={3}
          className="size-3 opacity-0 transition-opacity group-data-[state=checked]/toggle-thumb:opacity-100 motion-reduce:transition-none"
        />
      </SwitchPrimitive.Thumb>
    </SwitchPrimitive.Root>
  )
}

/**
 * A labelled setting row: the words on the reading side, the switch and its
 * state on the far side, which is how a settings list scans as a column of
 * decisions rather than a column of controls.
 */
function ToggleField({
  id,
  label,
  description,
  checked,
  className,
  labelClassName,
  showState = true,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  label: React.ReactNode
  description?: React.ReactNode
  labelClassName?: string
  /** The state in words beside the switch. On by default — it is the signal
   *  that survives a colour vision deficiency, a greyscale print and a glance
   *  from across the desk. */
  showState?: boolean
}) {
  const t = useTranslations("ui.form")
  const generatedId = React.useId()
  const fieldId = id ?? generatedId
  const descriptionId = description ? `${fieldId}-description` : undefined

  return (
    <div
      data-slot="toggle-field"
      data-state={checked ? "checked" : "unchecked"}
      className={cn(
        "group/toggle-field flex items-start justify-between gap-4",
        className
      )}
    >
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
      <div className="flex shrink-0 items-center gap-2">
        {showState && (
          /* aria-hidden: the switch itself already announces its state to a
             screen reader, so this word is the SIGHTED reader's cue and must not
             be read out twice. */
          <span
            aria-hidden
            className="text-sm text-muted-foreground group-data-[state=checked]/toggle-field:text-foreground"
          >
            {checked ? t("on") : t("off")}
          </span>
        )}
        <Toggle
          id={fieldId}
          checked={checked}
          aria-describedby={descriptionId}
          {...props}
        />
      </div>
    </div>
  )
}

export { Toggle, ToggleField }
