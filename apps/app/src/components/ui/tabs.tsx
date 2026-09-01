"use client"

import * as React from "react"
import { Tabs as TabsPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

/**
 * TABS — the record pages' navigation (§6.2: Overview · Units · Payments ·
 * Documents · Activity).
 *
 * An UNDERLINE, not a pill track. A record page's tabs sit under its title and
 * above its content, and an underline is the one active marker that reads as part
 * of the page's structure rather than as a control floating on top of it — it is
 * the ledger rule with 1mm of the client's colour on the current section. The
 * Segmented control is the other half of this pair and does the other job: an
 * exclusive VIEW switch inside a panel (list ⇄ calendar), where a track is right.
 *
 * WHY IT IS NOT COLOUR ALONE. The current tab carries three signals: the 2px bar,
 * the ink stepping up from secondary to primary, and `aria-selected` for anyone
 * reading with a screen reader. A colour-blind reader still sees the bar and the
 * weight, and a printout still shows them (the bar is a background, and print
 * forces ink to black rather than dropping it).
 *
 * OVERFLOW is the requirement most tab strips get wrong. Five sections do not fit
 * on a 360px phone, and a strip that WRAPS turns into two ragged rows with an
 * underline halfway up the page. So the strip SCROLLS on its inline axis and never
 * wraps, the scrollbar is hidden (it is a 2px hairline on a hover-less device
 * anyway), and the active tab is scrolled into view on mount so a person who opens
 * "Payments" is not looking at "Overview" with no hint that they are on the wrong
 * end of a rail.
 *
 * RTL is free: Radix reads direction from the DirectionProvider in the root layout,
 * so Left/Right arrow keys mean previous/next the way the reader reads, and every
 * inset below is logical.
 */

const TabsRoot = ({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) => (
  <TabsPrimitive.Root
    data-slot="tabs"
    className={cn("flex flex-col gap-4", className)}
    {...props}
  />
)

const TabsList = ({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List>) => {
  const ref = React.useRef<HTMLDivElement>(null)

  /* Bring the current tab into view on mount, without scrolling the page: both
     axes are "nearest", so a strip that already fits does nothing at all and a
     strip that overflows lands on the section the reader is actually looking at.
     No smooth behaviour — this is a correction, not a movement to watch. */
  React.useEffect(() => {
    const active = ref.current?.querySelector<HTMLElement>('[data-state="active"]')
    active?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [])

  return (
    <TabsPrimitive.List
      ref={ref}
      data-slot="tabs-list"
      className={cn(
        /* THE LEDGER RULE as the strip's own bottom edge — the hairline the
           active tab's bar sits on. */
        "ledger-edge flex w-full flex-nowrap items-stretch gap-1 overflow-x-auto overflow-y-hidden",
        /* The scrollbar itself is noise on a strip this short. */
        "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className
      )}
      {...props}
    />
  )
}

const TabsTrigger = ({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) => (
  <TabsPrimitive.Trigger
    data-slot="tabs-trigger"
    className={cn(
      "group/tab relative shrink-0 cursor-pointer rounded-t-sm px-3 py-2 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none transition-colors",
      "pointer-coarse:min-h-11",
      /* font-medium at rest as well as active: a weight that changes on select
         would reflow the whole strip every time somebody moves along it. */
      "hover:text-foreground",
      /* The focus ring is the app-wide outline from globals.css, pulled flush to
         the tab's own edge. A scrolling strip is a scroll container on both axes
         whatever CSS asks for, so the default 2px OFFSET would be clipped away
         at the top and bottom of the rail — and an invisible focus ring on the
         one control a keyboard user navigates with is not a small loss. */
      "focus-visible:outline-offset-0",
      "data-[state=active]:text-foreground",
      "data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
      /* The bar. A pseudo-element rather than a border, so it can overlap the
         strip's hairline exactly (`-bottom-px`) instead of nudging the label up
         by a pixel; `inset-x-0` compiles to `inset-inline`, so it spans the tab
         in both directions. `bg-primary` is the CLIENT's colour — never a hex. */
      "after:absolute after:-bottom-px after:inset-x-0 after:h-0.5 after:rounded-full after:bg-primary after:opacity-0 after:transition-opacity",
      "data-[state=active]:after:opacity-100",
      className
    )}
    {...props}
  />
)

const TabsContent = ({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) => (
  <TabsPrimitive.Content
    data-slot="tabs-content"
    className={cn("min-w-0 outline-none", className)}
    {...props}
  />
)

export { TabsRoot as Tabs, TabsList, TabsTrigger, TabsContent }
