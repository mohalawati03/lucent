import { orgThemeVars } from "@/components/theme/org-theme"

/**
 * The step-4 theme change (§8.14): "the one deliberately noticeable animation in
 * the whole product." The office's chosen colours reach the interface as the
 * --org-* custom properties on <html> (§6). The root layout writes them per
 * request from the server; here, mid-wizard and before anything is persisted, we
 * write them from the client and animate the crossing.
 *
 * Custom properties do not transition on their own without @property
 * registration, and there are sixteen of them feeding two palettes, so the morph
 * is driven in JavaScript: parse each hex, walk it frame by frame over ~400ms,
 * write it back. Both light and dark sets are animated together, so whichever
 * palette the reader is in shows the change. prefers-reduced-motion collapses it
 * to a single apply, no animation (§8.14, §12).
 *
 * The exact same contrast maths the server uses (orgThemeVars → resolveBrandTheme)
 * produces the endpoints, so the colours he watches settle on are the colours the
 * next server render paints.
 */

export type ThemeVars = Record<string, string>

const MORPH_MS = 400

/** The full --org-* set for a colour pair, both palettes, as the layout writes it. */
export const themeVarsFor = (primary: string, accent: string): ThemeVars =>
  orgThemeVars(primary, accent) as unknown as ThemeVars

type Rgb = { r: number; g: number; b: number }

const parseHex = (value: string): Rgb | null => {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim())
  if (!match) return null
  const int = Number.parseInt(match[1], 16)
  return { r: (int >> 16) & 255, g: (int >> 8) & 255, b: int & 255 }
}

const toHex = ({ r, g, b }: Rgb): string =>
  "#" +
  [r, g, b]
    .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
    .join("")

const lerp = (from: number, to: number, t: number) => from + (to - from) * t

/** Write a full var set onto <html> in one pass. Used for the instant apply and
 *  for each animation frame. */
export const applyThemeVars = (vars: ThemeVars): void => {
  const root = document.documentElement
  for (const [name, value] of Object.entries(vars)) {
    root.style.setProperty(name, value)
  }
}

/** Read the current values of a set of vars off <html>, so they can be restored
 *  if he leaves the wizard before choosing (the org's real theme returns). */
export const snapshotThemeVars = (keys: string[]): ThemeVars => {
  const root = document.documentElement
  const computed = getComputedStyle(root)
  const snapshot: ThemeVars = {}
  for (const key of keys) {
    snapshot[key] = (root.style.getPropertyValue(key) || computed.getPropertyValue(key)).trim()
  }
  return snapshot
}

/**
 * Animate from one var set to another over ~400ms, or apply instantly when the
 * reader asked for reduced motion. Returns a cancel function so a component that
 * unmounts mid-morph does not keep writing to a detached document.
 */
export const morphTheme = (
  from: ThemeVars,
  to: ThemeVars,
  options: { reduced: boolean; onDone?: () => void } = { reduced: false }
): (() => void) => {
  if (options.reduced) {
    applyThemeVars(to)
    options.onDone?.()
    return () => {}
  }

  // Pre-parse the endpoints once; any var that is not a plain hex (none are, but
  // be safe) is written straight to its target and not interpolated.
  const channels: { name: string; from: Rgb; to: Rgb }[] = []
  for (const [name, target] of Object.entries(to)) {
    const a = parseHex(from[name] ?? "")
    const b = parseHex(target)
    if (a && b) {
      channels.push({ name, from: a, to: b })
    } else {
      document.documentElement.style.setProperty(name, target)
    }
  }

  let raf = 0
  let cancelled = false
  const start = performance.now()

  const tick = (now: number) => {
    if (cancelled) return
    const t = Math.min(1, (now - start) / MORPH_MS)
    // easeOutCubic: quick to settle, matching the wizard's own slide easing.
    const eased = 1 - Math.pow(1 - t, 3)
    const root = document.documentElement
    for (const channel of channels) {
      root.style.setProperty(
        channel.name,
        toHex({
          r: lerp(channel.from.r, channel.to.r, eased),
          g: lerp(channel.from.g, channel.to.g, eased),
          b: lerp(channel.from.b, channel.to.b, eased),
        })
      )
    }
    if (t < 1) {
      raf = requestAnimationFrame(tick)
    } else {
      options.onDone?.()
    }
  }

  raf = requestAnimationFrame(tick)
  return () => {
    cancelled = true
    cancelAnimationFrame(raf)
  }
}
