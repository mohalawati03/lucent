import * as React from "react"

import { PageHeader } from "@/components/shared/page-header"
import { cn } from "@/lib/utils"

/**
 * THE COLLECTION PAGE (§6.1) — the shape every list in the product takes.
 *
 * Thirty-odd list pages each re-declare the same four bands today: a header, a
 * toolbar, the rows, and a way to get more rows. They agree by memory, which is
 * why the gap under the toolbar is 12px on some and 16px on others. This is that
 * shape, once, so a list page is a data query and four slots.
 *
 *   title + context line + primary action   ← the header, with the ledger rule
 *   filter bar                              ← `toolbar`
 *   content                                 ← children (table, cards, empty state)
 *   pagination                              ← `pagination`
 *
 * ── the API, which matters more than the looks ───────────────────────────────
 * Every slot is a ReactNode and nothing here is a client component, so a page
 * hands it whatever it already builds — <ListToolbar>, <TableScroller>,
 * <EmptyState>, a "Load more" <Button> — and pays no JavaScript for the wrapper.
 * `action` is separated from `secondaryActions` on purpose: the primary action
 * is the one the office does fifty times a day and it must be last in the row,
 * nearest the content, at every width and in both directions.
 *
 * WHAT IT DOES NOT DO. It does not fetch, filter, sort or paginate — filtering
 * and paging are the server's job through the query string (§7), and a wrapper
 * that reached for searchParams would be the first step toward doing it in the
 * browser.
 */

/** The content column's measure. `default` is the 6xl every list already uses. */
export type PageWidth = "default" | "wide" | "full"

export const pageWidthClass = (width: PageWidth = "default") =>
  width === "full" ? "max-w-none" : width === "wide" ? "max-w-7xl" : "max-w-6xl"

export const CollectionPage = ({
  title,
  // `description` deliberately not destructured: accepted by the type (see
  // below), rendered by no one.
  action,
  secondaryActions,
  toolbar,
  pagination,
  width = "default",
  hideTitle = false,
  rule = true,
  className,
  children,
}: {
  title: string
  /**
   * ACCEPTED BUT NO LONGER RENDERED (founder note 58). Every list page opened
   * on the same lonely sentence — "Every request across your buildings…" —
   * restating what the chrome's 32px section name already says, and the
   * founder called it redundant on every one of them. The prop stays in the
   * API so thirty call sites compile unchanged; the header simply does not
   * draw it. Descriptions live on where they carry non-obvious information —
   * PageHeader still renders them for record pages, settings tabs and the
   * import/export page, which pass it directly.
   */
  description?: string
  /** The one thing this page is for: "Add tenant". Rendered last in the row. */
  action?: React.ReactNode
  /** Export, print, an overflow menu. Rendered before the primary action. */
  secondaryActions?: React.ReactNode
  /** The filter bar. <ListToolbar> owns its own bottom spacing. */
  toolbar?: React.ReactNode
  /** "Load more", a keyset pager, a row count. Centred under the content. */
  pagination?: React.ReactNode
  width?: PageWidth
  /**
   * The chrome already prints this list's name at 32px (workspace/page-title).
   * On a collection page that makes the <h1> the same word twice, so a page
   * that is named above itself passes this: the heading stays in the outline
   * and leaves the screen. See shared/page-header.tsx.
   */
  hideTitle?: boolean
  /**
   * The ledger rule under the header. The founder's design separates its bands
   * with the canvas and nothing else, so a page on that language turns it off.
   */
  rule?: boolean
  className?: string
  children: React.ReactNode
}) => (
  <div className={cn("mx-auto w-full", pageWidthClass(width), className)}>
    <PageHeader
      title={title}
      titleHidden={hideTitle}
      rule={rule}
      actions={
        action || secondaryActions ? (
          <>
            {secondaryActions}
            {action}
          </>
        ) : undefined
      }
    />
    {toolbar}
    {/* min-w-0 so a wide table's own scroller does the panning (§ no horizontal
        page scroll at 1366), never the page. */}
    <div className="min-w-0">{children}</div>
    {/* no-print: a pager is a screen control; on paper the list is the
        document. */}
    {pagination && (
      <div className="no-print flex justify-center pt-4">{pagination}</div>
    )}
  </div>
)
