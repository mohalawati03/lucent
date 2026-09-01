"use client"

import * as React from "react"
import { Direction } from "radix-ui"

/* Radix reads direction from context rather than the DOM, so popovers, menus
   and tooltips only flip under rtl if the provider is told (§5). */
function DirectionProvider({
  dir,
  children,
}: React.ComponentProps<typeof Direction.DirectionProvider>) {
  return (
    <Direction.DirectionProvider dir={dir}>
      {children}
    </Direction.DirectionProvider>
  )
}

export { DirectionProvider }
