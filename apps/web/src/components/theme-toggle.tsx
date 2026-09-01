"use client"

import * as React from "react"
import { motion } from "motion/react"
import { useTranslations } from "next-intl"
import { useTheme } from "@/components/theme-provider"

import { Button } from "@/components/ui/button"

/**
 * The two page grounds, spelled here because the reveal needs the INCOMING
 * theme's colour while the outgoing one is still applied — a token read off
 * the document would give the wrong half of the pair. These are Wool and
 * Night from globals.css (--frost / the dark --background); if either ever
 * moves, this pair moves with it.
 */
const THEME_GROUND: Record<string, string> = {
  light: "#faf8f4",
  dark: "#0f1a2b",
}

const emptySubscribe = () => () => {}

/*
 * True one frame after hydration — used to suppress the morph animation when
 * the toggle first adopts the stored theme. External-store pattern: no refs
 * read during render, no setState in effects.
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

/* ── soft switch-click (adapted from the founder's AnimatedThemeToggler) ── */
let audioContext: AudioContext | null = null
let clickBuffer: AudioBuffer | null = null

function getAudioContext() {
  if (!audioContext) {
    audioContext = new (window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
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

/**
 * Theme control: the icon morphs (sun rays shrink and rotate away, the
 * center swells into a mask-carved crescent, springs throughout) while the
 * page itself floods to the new theme in a circle expanding from the button
 * (View Transitions). A soft switch-click marks the toggle.
 */
export function ThemeToggle({ sound = true }: { sound?: boolean }) {
  const t = useTranslations("common")
  const { resolvedTheme, setTheme } = useTheme()
  const mounted = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  )
  const rawId = React.useId()
  const maskId = `theme-morph${rawId.replace(/:/g, "")}`
  const lastSound = React.useRef(0)
  const isSettled = useSettled()

  const isDark = mounted && resolvedTheme === "dark"
  const spring = isSettled
    ? { type: "spring" as const, stiffness: 380, damping: 30 }
    : { duration: 0 }

  const toggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    const next = resolvedTheme === "dark" ? "light" : "dark"
    if (sound) playClick(lastSound)

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTheme(next)
      return
    }

    /* THE CIRCLE OPENS FROM THE ICON, ON EVERY DEVICE (founder, twice: "the
       change should START from IT, not top left on mobile").

       This used to drive `::view-transition-new(root)` with a pixel clip-path.
       The arithmetic was right — measured on a phone viewport the origin lands
       exactly on the icon — but the pseudo-element is painted into the SNAPSHOT
       CONTAINING BLOCK, and a mobile browser does not agree with the layout
       viewport about where that box is or how big it is. Pixel coordinates
       handed across that boundary land somewhere else, and no amount of picking
       a better viewport property fixes it: the two frames are simply not the
       same. Twice now it has been reported opening from the wrong corner.

       So the reveal no longer crosses that boundary. It is an ordinary fixed
       element in the page's own coordinate space, clipped to a circle that
       grows from the button. Nothing to disagree about: the same numbers that
       measured the button position the circle.

       The overlay is painted in the INCOMING theme's own ground, so when it has
       covered the screen it is pixel-identical to the page about to appear
       underneath it. The theme flips at that moment and the overlay is removed
       on the next frame — the swap happens under a surface of exactly the
       colour it is swapping to, so there is nothing to see. The trade against
       View Transitions is that the growing circle shows the new GROUND rather
       than the new page; over 620ms, against a hero that is mostly ground, that
       reads as the light arriving, which is the effect this was always for. */
    const { top, left, width, height } = event.currentTarget.getBoundingClientRect()
    const x = left + width / 2
    const y = top + height / 2
    const viewW = document.documentElement.clientWidth
    const viewH = document.documentElement.clientHeight
    const radius = Math.hypot(Math.max(x, viewW - x), Math.max(y, viewH - y))

    const veil = document.createElement("div")
    veil.setAttribute("aria-hidden", "true")
    veil.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:200",
      "pointer-events:none",
      // THE_GROUNDS below, not a token: --background is still the OUTGOING
      // theme at this instant, so reading it would paint the veil the colour
      // we are leaving and the screen would flash.
      `background:${THEME_GROUND[next]}`,
      `clip-path:circle(0px at ${x}px ${y}px)`,
    ].join(";")
    document.body.appendChild(veil)

    const animation = veil.animate(
      {
        clipPath: [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${radius}px at ${x}px ${y}px)`,
        ],
      },
      { duration: 620, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }
    )

    const settle = () => {
      setTheme(next)
      // One frame with the veil still up: the theme lands under a surface of
      // its own colour, so the swap itself is invisible.
      requestAnimationFrame(() => requestAnimationFrame(() => veil.remove()))
    }
    animation.finished.then(settle).catch(settle)
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      /* pointer-coarse: taller thumb target; width stays on the bar's budget */
      className="pointer-coarse:h-10"
      aria-label={t("toggleTheme")}
      onClick={toggle}
    >
      <motion.svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        initial={false}
        animate={{ rotate: isDark ? 270 : 0 }}
        transition={spring}
        style={{ overflow: "visible" }}
        aria-hidden="true"
      >
        <mask id={maskId}>
          <rect x="0" y="0" width="100%" height="100%" fill="white" />
          <motion.circle
            initial={false}
            animate={{ cx: isDark ? 17 : 33, cy: isDark ? 8 : 0 }}
            transition={spring}
            r="9"
            fill="black"
          />
        </mask>

        <motion.circle
          cx="12"
          cy="12"
          fill="currentColor"
          stroke="none"
          mask={`url(#${maskId})`}
          initial={false}
          animate={{ r: isDark ? 9 : 5 }}
          transition={spring}
        />

        <motion.g
          initial={false}
          animate={{
            opacity: isDark ? 0 : 1,
            scale: isDark ? 0 : 1,
            rotate: isDark ? -30 : 0,
          }}
          transition={spring}
          style={{ transformOrigin: "12px 12px" }}
        >
          <line x1="12" y1="1" x2="12" y2="3" />
          <line x1="12" y1="21" x2="12" y2="23" />
          <line x1="1" y1="12" x2="3" y2="12" />
          <line x1="21" y1="12" x2="23" y2="12" />
          <line x1="5.64" y1="5.64" x2="4.22" y2="4.22" />
          <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
          <line x1="5.64" y1="18.36" x2="4.22" y2="19.78" />
          <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
        </motion.g>
      </motion.svg>
    </Button>
  )
}
