"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"

import { persistTheme } from "@/components/preferences/actions"
import { Button } from "@/components/ui/button"
import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

/**
 * The animated theme toggle, ported from the marketing site (§ founder taste:
 * the icon morphs — sun rays shrink and rotate away while the centre swells
 * into a mask-carved crescent — and the page floods to the new palette in a
 * circle expanding from the button, via the View Transitions API).
 *
 * Differences from the marketing original, on purpose:
 *
 *   - No next-themes and no motion/react (neither exists in apps/app). The
 *     theme model is the app's own — data-theme on <html>, stamped by the
 *     server and re-stamped optimistically here — and the morph is plain CSS
 *     transitions on transform/opacity and the SVG geometry properties, which
 *     the global reduced-motion kill-switch in globals.css already zeroes.
 *
 *   - Persistence is the redirect-free persistTheme action: cookie mirror +
 *     users.theme (0030) for staff, cookie only for portals. The page is
 *     already correct the frame the attribute changes, so nothing re-renders.
 *
 *   - The toggle is BINARY light↔dark from the resolved palette. The three-way
 *     system/light/dark choice lives on the surfaces that have no header of
 *     their own — the login and invite screens and the admin bar
 *     (PreferenceControls). Phase 6 (#4) took the duplicate copy out of the
 *     sidebar footer: this toggle is the workspace's one theme control, and it
 *     is where a person already looks for it, top-end beside the language.
 */

/*
 * True one frame after hydration — used to suppress the morph when the toggle
 * first adopts the real resolved palette (a "system" choice is unknowable
 * before the client can ask matchMedia). External-store pattern: no refs read
 * during render, no setState in effects.
 */
let settled = false
const settledSubscribe = (notify: () => void) => {
  if (!settled) {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        settled = true
        notify()
      })
    )
  }
  return () => {}
}
const useSettled = () =>
  React.useSyncExternalStore(
    settledSubscribe,
    () => settled,
    () => false
  )

/* ── soft switch-click (same construction as the marketing toggle) ────────── */
let audioContext: AudioContext | null = null
let clickBuffer: AudioBuffer | null = null

function getAudioContext() {
  if (!audioContext) {
    audioContext = new (window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext)()
  }
  if (audioContext.state === "suspended") void audioContext.resume()
  return audioContext
}

function getClickBuffer(context: AudioContext): AudioBuffer {
  if (clickBuffer && clickBuffer.sampleRate === context.sampleRate) return clickBuffer
  const rate = context.sampleRate
  const length = Math.floor(rate * 0.006)
  const buffer = context.createBuffer(1, length, rate)
  const channel = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) {
    const t = i / length
    const sine = Math.sin(2 * Math.PI * 3400 * t)
    const noise = Math.random() * 2 - 1
    channel[i] = (sine * 0.6 + noise * 0.4) * (1 - t) ** 3
  }
  clickBuffer = buffer
  return buffer
}

function playClick(lastPlayed: React.RefObject<number>) {
  const now = performance.now()
  if (now - lastPlayed.current < 80) return
  lastPlayed.current = now
  try {
    const context = getAudioContext()
    const source = context.createBufferSource()
    const gain = context.createGain()
    source.buffer = getClickBuffer(context)
    gain.gain.value = 0.08
    source.connect(gain)
    gain.connect(context.destination)
    source.start()
  } catch {
    /* silent */
  }
}

/** The palette actually on screen right now: the explicit attribute if the
 *  server (or a control) stamped one, the OS preference otherwise. */
const resolveIsDark = () => {
  const attr = document.documentElement.getAttribute("data-theme")
  if (attr === "dark") return true
  if (attr === "light") return false
  return window.matchMedia("(prefers-color-scheme: dark)").matches
}

export function ThemeToggle({
  /** What the server resolved, so the first paint of the icon is already right
   *  for an explicit choice. "system" starts on the sun and snaps (unanimated)
   *  to the truth one frame after hydration. */
  initialTheme = "system",
  sound = true,
  className,
  glyphClassName,
  tooltip,
  tooltipSide = "bottom",
}: {
  initialTheme?: "system" | "light" | "dark"
  sound?: boolean
  /**
   * The button's own chrome. Supplied, the toggle drops the shared <Button>
   * skin and wears exactly these classes instead — which is how it becomes one
   * of the workspace header's 70px white circles beside Create and
   * Notifications, rather than a 32px ghost icon that happens to be next to
   * them. The login screen, the two-factor screen and the portal header pass
   * nothing and are unchanged.
   */
  className?: string
  /** The morphing sun/moon's own size. 16px when nothing is said. */
  glyphClassName?: string
  /** A clarification for a control that is a glyph alone. */
  tooltip?: boolean
  tooltipSide?: "top" | "right" | "bottom" | "left"
}) {
  const t = useTranslations("theme")
  const router = useRouter()
  const [isDark, setIsDark] = React.useState(initialTheme === "dark")
  const isSettled = useSettled()
  const lastSound = React.useRef(0)
  const rawId = React.useId()
  const maskId = `theme-morph${rawId.replace(/:/g, "")}`

  // Track the truth: the OS preference (for "system") and the attribute other
  // controls may stamp (the three-way ChoiceGroup on the auth screens and the
  // admin bar writes it too).
  React.useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const sync = () => setIsDark(resolveIsDark())
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    })
    media.addEventListener("change", sync)
    return () => {
      observer.disconnect()
      media.removeEventListener("change", sync)
    }
  }, [])

  const toggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    const next = resolveIsDark() ? "light" : "dark"
    if (sound) playClick(lastSound)

    const apply = () => {
      document.documentElement.setAttribute("data-theme", next)
      /* THE ICON HAS TO COMMIT IN *THIS* FLUSH, not in the microtask after it
         (founder: "there is a bug in the light transitioning in the icon").
         This used to stamp the attribute alone and leave the glyph to the
         MutationObserver above. That observer's callback is a microtask queued
         AFTER this callback returns, so React had not committed the new glyph
         when the browser captured `::view-transition-new(root)` — and because
         globals.css stills both pseudos with `animation: none`, that capture
         is a STATIC image for the whole 650ms reveal. The result was that the
         expanding circle revealed a night-coloured page still wearing the SUN,
         the 360ms morph played invisibly underneath the snapshot where nobody
         could see it, and the moon appeared in a single hard cut at teardown.
         Setting the state here puts the finished glyph in the snapshot, so the
         icon arrives already correct and the morph is no longer a jump cut.
         The observer stays: it is what syncs this control when something ELSE
         stamps the attribute (the auth screens' three-way group, the admin
         bar), and a second identical setIsDark is a no-op React bails out of. */
      setIsDark(next === "dark")
    }

    if (
      !document.startViewTransition ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      apply()
    } else {
      const { top, left, width, height } =
        event.currentTarget.getBoundingClientRect()
      const x = left + width / 2
      const y = top + height / 2
      const radius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      )

      const transition = document.startViewTransition(() => {
        flushSync(apply)
      })

      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${radius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 650,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              pseudoElement: "::view-transition-new(root)",
            }
          )
        })
        .catch(() => {})
    }

    // Persist behind the paint: cookie + users.theme, no redirect, no
    // revalidate — the page is already in the new palette. THEN refresh the
    // server tree so everything rendered from the server-resolved theme (the
    // Toaster's palette prop, the sidebar ChoiceGroup's pressed state) catches
    // up; by the time the refetch lands the circle animation is done, and the
    // re-render is visually identical because the attribute already flipped.
    // (What the refresh catches up is anything the SERVER rendered from the
    // resolved theme — the Toaster's palette prop, the ChoiceGroups on the auth
    // screens — not the sidebar, which no longer carries a copy of this.)
    React.startTransition(async () => {
      await persistTheme(next)
      router.refresh()
    })
  }

  /* A gentle overshoot stands in for the marketing site's spring. Durations
     stay in the fast band (§12: data entry never waits on motion); the global
     reduced-motion rule zeroes them for anyone who asked. */
  const dur = isSettled ? "360ms" : "0ms"
  const ease = "cubic-bezier(0.34, 1.35, 0.64, 1)"
  const move = (props: string[]) =>
    props.map((p) => `${p} ${dur} ${ease}`).join(", ")

  const glyph = (
      <svg
        className={cn("size-4", glyphClassName)}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
        style={{
          overflow: "visible",
          transform: isDark ? "rotate(270deg)" : "rotate(0deg)",
          transition: move(["transform"]),
        }}
      >
        <mask id={maskId}>
          <rect x="0" y="0" width="100%" height="100%" fill="white" />
          {/* The crescent carver. Geometry properties (cx/cy) transition as CSS
              in every modern engine; the attributes carry the same values so an
              engine that cannot is simply unanimated, never wrong. */}
          <circle
            cx={isDark ? 17 : 33}
            cy={isDark ? 8 : 0}
            r="9"
            fill="black"
            style={{
              cx: isDark ? 17 : 33,
              cy: isDark ? 8 : 0,
              transition: move(["cx", "cy"]),
            }}
          />
        </mask>

        {/* The core: a small sun disc that swells into the masked moon. */}
        <circle
          cx="12"
          cy="12"
          r={isDark ? 9 : 5}
          fill="currentColor"
          stroke="none"
          mask={`url(#${maskId})`}
          style={{ r: isDark ? 9 : 5, transition: move(["r"]) }}
        />

        {/* The rays: shrink, fade and rotate away as night falls. */}
        <g
          style={{
            opacity: isDark ? 0 : 1,
            transform: isDark ? "scale(0) rotate(-30deg)" : "scale(1) rotate(0deg)",
            transformOrigin: "12px 12px",
            transition: move(["transform", "opacity"]),
          }}
        >
          <line x1="12" y1="1" x2="12" y2="3" />
          <line x1="12" y1="21" x2="12" y2="23" />
          <line x1="1" y1="12" x2="3" y2="12" />
          <line x1="21" y1="12" x2="23" y2="12" />
          <line x1="5.64" y1="5.64" x2="4.22" y2="4.22" />
          <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
          <line x1="5.64" y1="18.36" x2="4.22" y2="19.78" />
          <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
        </g>
      </svg>
  )

  /* Two skins, one toggle. Without `className` this is byte-for-byte the button
     the login screen, the two-factor screen and the portal header already have.
     With it, the shared <Button> steps out of the way entirely — a 70px white
     circle in the workspace header cannot be reached by overriding a 32px ghost
     icon's size, radius, border, ring offset and press-scale one at a time. */
  const button = className ? (
    <button type="button" aria-label={t("toggle")} onClick={toggle} className={className}>
      {glyph}
    </button>
  ) : (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={t("toggle")}
      onClick={toggle}
    >
      {glyph}
    </Button>
  )

  return tooltip ? (
    <Tooltip content={t("toggle")} side={tooltipSide}>
      {button}
    </Tooltip>
  ) : (
    button
  )
}
