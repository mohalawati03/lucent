import { cookies } from "next/headers"
import { cache } from "react"

/**
 * Whether tables paint their zebra stripes (founder, note 16): default ON.
 *
 * The stripe itself is one CSS rule in globals.css keyed off
 * `html:not([data-stripes="off"])`, so this preference is nothing but the
 * attribute's absence or presence — the root layout reads the cookie before it
 * renders a byte and stamps <html> accordingly, exactly as the theme does, so
 * the first paint is already right and no table flashes striped-then-plain.
 *
 * A COOKIE and not a users column, the sidebar-width precedent: the database
 * stays untouched, and the preference follows the browser rather than the
 * person. Only the literal value "off" turns the stripes off — any other
 * value, a tampered cookie included, lands on the default rather than writing
 * a third state nobody defined.
 */
export const STRIPES_COOKIE = "table-stripes"

const OFF = "off"

/** Cached per request: the root layout stamps the attribute and the profile
 *  toggle renders its pressed state from the same answer. */
export const readTableStripes = cache(async (): Promise<boolean> => {
  try {
    return (await cookies()).get(STRIPES_COOKIE)?.value !== OFF
  } catch {
    // A table stripe is never worth failing a render over.
    return true
  }
})

export const stripesCookieValue = (striped: boolean) => (striped ? "on" : OFF)
