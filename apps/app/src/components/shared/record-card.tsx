import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * THE PLANE every card on a record page is drawn on — the dashboard's card, in
 * the dashboard's geometry: Porcelain, radius 27 (`--radius-card`), 24px of
 * padding (28 on `lg`), an 18px internal gap, and NO border and NO shadow. The
 * canvas underneath is what separates one card from the next.
 *
 * It deliberately does not use `ui/card.tsx`: that primitive carries a border, a
 * shadow and a 20px radius that this design does not have, and it belongs to the
 * app's older surfaces.
 *
 * ── why it is its own file ──────────────────────────────────────────────────
 * Two of its call sites are CLIENT components (the documents card, the unit's
 * sections), and `shared/record-page.tsx` pulls in the actions menu, the page
 * header and next/link. Importing the card from there would drag all of that
 * into the browser bundle for the sake of a div with four classes. This module
 * imports nothing but `cn`; record-page re-exports both names, so a server page
 * can keep importing them from the wrapper it already imports.
 */
export const RecordCard = ({
  as: Tag = "section",
  pad = "md",
  className,
  children,
  ...rest
}: {
  as?: "div" | "section"
  /** `lg` = 28px, for the card that is the page's centrepiece. */
  pad?: "md" | "lg"
  className?: string
  children: React.ReactNode
} & React.HTMLAttributes<HTMLElement>) => (
  <Tag
    className={cn(
      "flex min-w-0 flex-col gap-4.5 rounded-card bg-card text-card-foreground",
      pad === "lg" ? "p-7 max-sm:p-5" : "p-6 max-sm:p-5",
      className
    )}
    {...rest}
  >
    {children}
  </Tag>
)

/**
 * A card's title row: the 20px/500 title on the inline-start and one quiet
 * control on the inline-end. One control, never two, and never a gear at rest.
 */
export const RecordCardHeader = ({
  title,
  id,
  description,
  action,
  className,
}: {
  title: string
  /** Set when the card is a labelled region, so it can be named by its title. */
  id?: string
  description?: string
  action?: React.ReactNode
  className?: string
}) => (
  <div
    className={cn(
      "flex flex-wrap items-start justify-between gap-x-4 gap-y-1",
      className
    )}
  >
    <div className="min-w-0">
      <h2 id={id} className="text-lg font-medium text-foreground">
        {title}
      </h2>
      {description && (
        <p className="pt-0.5 text-2xs text-tertiary-foreground">{description}</p>
      )}
    </div>
    {action}
  </div>
)
