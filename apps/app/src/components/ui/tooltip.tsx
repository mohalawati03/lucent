"use client"

import * as React from "react"
import { Tooltip as TooltipPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

/**
 * TOOLTIP — a small clarification on a delay, and NEVER the only place a fact
 * lives.
 *
 * The rule matters more than the styling, so it is first: a tooltip is unreachable
 * on a touch device (there is no hover to hover), it is invisible on paper, and it
 * is gone the moment the pointer moves. So it may only ever REPEAT or EXPAND
 * something already on the screen — the full form of a truncated name, the exact
 * timestamp behind "2 days ago", what a column heading means. If a person would
 * have to find it to do their job, it is not a tooltip; it is a label, a hint under
 * a field, or a line in the empty state.
 *
 * Because of that, `content` is `React.ReactNode` and there is deliberately no
 * `<InfoIcon>`-with-a-tooltip convenience component here: an icon whose entire
 * purpose is to hide a sentence is exactly the pattern this rule exists to
 * prevent.
 *
 * KEYBOARD. Radix opens it on focus as well as hover and closes it on Escape, so a
 * person tabbing through a toolbar gets the same clarification a person with a
 * mouse gets. The trigger must therefore be focusable — pass a button, not a span.
 *
 * DELAY. 400ms: long enough that crossing a dense toolbar does not set off a
 * cascade of tooltips, short enough that pausing on something feels answered. Radix
 * then drops the delay for 300ms after one closes, so reading along a row of icons
 * is instant after the first.
 *
 * THE SURFACE is solid, not glass. A popover surface is one of the three places
 * blur is allowed, but a tooltip is small, it is often over a table, and what it
 * most often carries is a NUMBER or a date — a figure a reader has to be certain
 * of never sits on a transparency.
 *
 * Each `<Tooltip>` brings its own Provider, so a call site can drop one anywhere
 * with no root wiring. Wrap a group in `<TooltipProvider>` when several tooltips in
 * one toolbar should share the skip-delay window.
 */

const TooltipProvider = ({
  delayDuration = 400,
  skipDelayDuration = 300,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) => (
  <TooltipPrimitive.Provider
    delayDuration={delayDuration}
    skipDelayDuration={skipDelayDuration}
    {...props}
  />
)

const TooltipRoot = TooltipPrimitive.Root
const TooltipTrigger = TooltipPrimitive.Trigger

const TooltipContent = ({
  className,
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) => (
  <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content
      data-slot="tooltip-content"
      sideOffset={sideOffset}
      className={cn(
        /* THE ONE POPUP DRESS (founder, note 17): the unit tile's hover card
           on the building page is the square every info popup in the workspace
           now speaks — popover surface on a hairline, the lg panel radius, the
           md shadow, px-2.5/py-1.5, 15px type (still the body floor: a tooltip
           that has to be squinted at is worse than no tooltip). max-w keeps it
           a clarification rather than a paragraph. */
        "no-print z-50 max-w-64 rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md",
        /* Radix stamps `delayed-open`/`instant-open` rather than `open` here, so
           the shared motion string does not apply. The entrance is the square's
           own — a fade with a small settle of scale, breathing in place — at
           150ms, the fast end of the brief's band, because this one appears
           under the pointer. */
        "duration-150 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-[state=instant-open]:animate-in data-[state=instant-open]:fade-in-0 data-[state=instant-open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 motion-reduce:animate-none",
        className
      )}
      {...props}
    />
  </TooltipPrimitive.Portal>
)

type TooltipProps = {
  /** The clarification. It must also be readable somewhere that is not here. */
  content: React.ReactNode
  /** The thing being explained. Must be focusable — a button, not a span. */
  children: React.ReactNode
  side?: React.ComponentProps<typeof TooltipPrimitive.Content>["side"]
  align?: React.ComponentProps<typeof TooltipPrimitive.Content>["align"]
  delayDuration?: number
  /** Controlled use, for a tooltip that has to answer to something else. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  className?: string
}

const Tooltip = ({
  content,
  children,
  side = "top",
  align = "center",
  delayDuration,
  open,
  onOpenChange,
  className,
}: TooltipProps) => (
  <TooltipProvider delayDuration={delayDuration}>
    <TooltipRoot open={open} onOpenChange={onOpenChange}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align={align} className={className}>
        {content}
      </TooltipContent>
    </TooltipRoot>
  </TooltipProvider>
)

export { Tooltip, TooltipProvider, TooltipRoot, TooltipTrigger, TooltipContent }
