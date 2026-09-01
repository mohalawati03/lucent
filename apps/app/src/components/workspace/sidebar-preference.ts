import { cookies } from "next/headers"
import { cache } from "react"

/**
 * Whether this person keeps the rail EXPANDED, i.e. showing labels beside the
 * glyphs (§5: "collapsible, with the state persisted").
 *
 * ── the polarity flipped with the redesign ──────────────────────────────────
 *
 * The Figma's rail is a 76px white pill of icon-only circles, and the founder's
 * ruling is that the DEFAULT state is Figma-exact. So the default is now the
 * narrow rail and the stored preference is the widening, where before the
 * default was the 240px labelled column and the preference was the collapse.
 *
 * The COOKIE and its two values are unchanged (`lucent_sidebar`, "expanded" /
 * "collapsed"), because they still say exactly what they always said — only the
 * absence of a cookie means something different now. A person who had already
 * chosen "expanded" keeps their labels; a person who had chosen "collapsed",
 * and everyone who never touched it, lands on the design's own rail.
 *
 * A COOKIE, read by the server before it renders a byte — the same reasoning as
 * the theme and the language in lib/preferences: a rail whose width is decided
 * after hydration is a layout shift on every single page load, which is the one
 * failure this shell refuses. It is httpOnly because nothing in the browser
 * needs to read it (the client holds its own optimistic copy from the moment
 * the toggle is pressed) and it is scoped to the office's own subdomain by the
 * browser's default, so a person can keep the rail open in one workspace and
 * shut in another.
 *
 * It is NOT a users column: the brief's constraint is that the database is
 * untouched, and users.sidebar_expanded would be a migration. The practical
 * difference is that the preference follows the browser rather than the person
 * to a second machine, exactly as the theme did before 0030 gave it a row.
 */
export const SIDEBAR_COOKIE = "lucent_sidebar"

const EXPANDED = "expanded"
const COLLAPSED = "collapsed"

/** Cached per request: the layout reads it and hands it to the rail. */
export const readSidebarExpanded = cache(async (): Promise<boolean> => {
  try {
    return (await cookies()).get(SIDEBAR_COOKIE)?.value === EXPANDED
  } catch {
    // A rail width is never worth failing a render over.
    return false
  }
})

export const sidebarCookieValue = (expanded: boolean) => (expanded ? EXPANDED : COLLAPSED)
