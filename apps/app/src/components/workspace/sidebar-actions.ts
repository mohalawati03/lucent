"use server"

import { cookies } from "next/headers"

import { preferenceCookieOptions } from "@/lib/preferences"

import { SIDEBAR_COOKIE, sidebarCookieValue } from "./sidebar-preference"

/**
 * Persist whether the rail shows its labels (§5). Called from the toggle in a
 * transition AFTER the rail has already moved, so this never blocks the
 * interaction and a failure costs the person nothing worse than a rail that
 * opens icon-only next time.
 *
 * §15: every server entry point is parsed before it is trusted. There is
 * exactly one bit here, and `=== true` is that parse — a caller sending a
 * string, a number or nothing at all lands on the Figma-exact icon rail rather
 * than writing an arbitrary value into the person's cookie jar. No
 * revalidation: the client holds the state for this page load and the cookie
 * only has to be right for the next one.
 */
export async function setSidebarExpanded(expanded: boolean): Promise<void> {
  const jar = await cookies()
  jar.set(SIDEBAR_COOKIE, sidebarCookieValue(expanded === true), preferenceCookieOptions)
}
