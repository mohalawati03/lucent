import { useSyncExternalStore } from "react"

/**
 * Whether the reader asked for reduced motion. The server snapshot is true so
 * the very first render never animates before the media query is read (a flash
 * of motion is itself the thing the setting exists to prevent), then it settles
 * to the real value and follows changes. Respected everywhere in the wizard,
 * including the step-4 theme morph (§8.14, §12).
 *
 * useSyncExternalStore rather than useState + effect on purpose: React renders
 * the HYDRATION pass from the server snapshot, so the first client render emits
 * exactly the markup the server sent (no "attributes didn't match" on anything
 * whose className branches on this), and only re-renders with the live
 * matchMedia answer once hydration is done.
 */
const QUERY = "(prefers-reduced-motion: reduce)"

const subscribe = (notify: () => void) => {
  const query = window.matchMedia(QUERY)
  query.addEventListener("change", notify)
  return () => query.removeEventListener("change", notify)
}

const getSnapshot = () => window.matchMedia(QUERY).matches
const getServerSnapshot = () => true

export const useReducedMotion = (): boolean =>
  useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
