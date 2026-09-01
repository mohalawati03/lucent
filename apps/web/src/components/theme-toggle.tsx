"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import { motion } from "motion/react"
import { useTranslations } from "next-intl"
import { useTheme } from "@/components/theme-provider"

import { Button } from "@/components/ui/button"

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

    if (
      !document.startViewTransition ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setTheme(next)
      return
    }

    /* THE CIRCLE HAS TO OPEN FROM THE ICON (founder, phone pass: "the change
       is not initiated from the icon itself, it's in another place").

       Both numbers below have to be stated in the SAME box, and they were not.
       `getBoundingClientRect()` measures against the layout viewport, but
       `window.innerWidth/innerHeight` is the visual one — and on a phone those
       two differ by the height of the retractable browser chrome, which is why
       this only ever looked wrong on a phone. The reveal opened from a point
       roughly a URL-bar above the icon the thumb had just touched.

       `document.documentElement.clientWidth/clientHeight` is the layout
       viewport: the same box the rect is measured in, and the same box
       `::view-transition-new(root)` is painted into. Stating the origin and
       the radius in one frame is the whole fix. It also drops the classic
       scrollbar overshoot on desktop, where innerWidth counts a scrollbar that
       a fixed inset does not. */
    const { top, left, width, height } = event.currentTarget.getBoundingClientRect()
    const viewW = document.documentElement.clientWidth
    const viewH = document.documentElement.clientHeight
    const x = left + width / 2
    const y = top + height / 2
    const radius = Math.hypot(Math.max(x, viewW - x), Math.max(y, viewH - y))

    const transition = document.startViewTransition(() => {
      flushSync(() => setTheme(next))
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
