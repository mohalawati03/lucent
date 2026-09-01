"use client"

import * as React from "react"
import { Label as LabelPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Label({
  className,
  children,
  required,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root> & {
  /** Renders the required marker. The mark is decorative — the CONTROL carries
   *  `required`/`aria-required`, which is what a screen reader announces, so
   *  this is the sighted reader's cue only and never the only signal. */
  required?: boolean
}) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        // leading-none clipped Arabic ascenders/marks; inherit the
        // direction-tuned --leading-ui from html instead (1.5 Latin, 1.85 ar).
        "flex items-center gap-2 text-sm font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className
      )}
      {...props}
    >
      {children}
      {required && (
        /* -ms-1 pulls the mark back off the flex gap so it sits against the
           word rather than floating a full 8px away from it, in both
           directions. */
        <span className="-ms-1 text-destructive-ink" aria-hidden>
          *
        </span>
      )}
    </LabelPrimitive.Root>
  )
}

export { Label }
