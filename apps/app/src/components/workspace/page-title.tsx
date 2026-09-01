"use client"

import { usePathname } from "next/navigation"

/**
 * THE HEADER'S TITLE BLOCK — the Figma's greeting, generalised so it is honest
 * on all fifty-eight pages rather than only on the dashboard.
 *
 * Two lines, at the design's sizes: a 32px medium line and a 20px muted one
 * beneath it, 8px apart.
 *
 *   on the workspace root   "Hello, {name}!" over the design's own subtitle
 *   everywhere else         the SECTION's name over the office's name
 *
 * The second form is the old PageTitle, promoted from a 15px span in a sticky
 * bar to the header's own block. It still names the SECTION, not the record: on
 * /tenants it reads "Tenants", and on /tenants/8f2… it still reads "Tenants"
 * while the page's own <h1> carries the tenant's name. That is deliberate — a
 * bar that repeated the record's name would say the same thing twice on one
 * screen, and the useful thing to state next to a person's name is which part
 * of the product it belongs to.
 *
 * It is a <p>, not a heading: the page already owns the document's h1, and a
 * second heading in the chrome would put a competing level above it in every
 * screen reader's outline. The chrome is a label; the page is the document.
 *
 * The routes come from the rail's own list, filtered by the same role, so a
 * section a person cannot reach can never be named at them. A path that matches
 * nothing falls back to the office's name rather than printing a wrong one or
 * leaving a hole where the design has a block.
 */
export const PageTitle = ({
  routes,
  greeting,
  greetingSubtitle,
  fallback,
  rootHref = "/",
}: {
  /** href → label, already translated and role-filtered by the layout. */
  routes: { href: string; label: string; exact?: boolean }[]
  /** "Hello, {name}!", already built by the server. Null for a nameless user. */
  greeting: string | null
  greetingSubtitle: string
  /** The office's name: the second line everywhere but the root. */
  fallback: string
  /**
   * WHICH ROUTE IS "HOME" for this shell. The staff workspace's is "/", and it
   * stays the default; the tenant portal's is "/portal" and the landlord's is
   * "/owner". Without it a portal would never greet anybody, because the one
   * page that should say hello is not at the origin.
   */
  rootHref?: string
}) => {
  const pathname = usePathname()

  // Longest match wins, so /settings/team resolves to Settings rather than to
  // the root item, and an `exact` entry (the dashboard at "/") only ever
  // matches its own route.
  const match = routes
    .filter((route) =>
      route.exact
        ? pathname === route.href
        : pathname === route.href || pathname.startsWith(`${route.href}/`),
    )
    .sort((a, b) => b.href.length - a.href.length)[0]

  const isRoot = pathname === rootHref
  const title = isRoot
    ? (greeting ?? match?.label ?? fallback)
    : (match?.label ?? fallback)
  const secondary = isRoot ? greetingSubtitle : fallback

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="truncate text-2xl font-medium text-foreground sm:text-3xl">{title}</p>
      {/* Hidden below sm: at 390px the header is already carrying the drawer
          toggle and three controls, and a second line of 20px copy under them
          costs the phone a scroll before any content.

          It WRAPS rather than truncates. The first line is a name and truncating
          a name is a lie; the second is a sentence, and a sentence that ends in
          an ellipsis on a 1366px laptop is a sentence nobody finished reading. */}
      <p className="text-lg tracking-[0.03em] text-muted-foreground max-sm:hidden">
        {secondary}
      </p>
    </div>
  )
}
