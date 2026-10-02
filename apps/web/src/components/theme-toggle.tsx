"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import * as Motion from "motion/react-m"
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

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTheme(next)
      return
    }

    /* NO VIEW TRANSITIONS IS NOT AN EXCUSE TO SNAP (founder: "why is the
       change so fast? make it the platform's speed"). Browsers without
       startViewTransition used to fall through to an instant swap - which IS
       the fast change he was seeing, since the animated path already runs the
       platform's exact 650ms curve. The fallback now sweeps an ordinary fixed
       element from the icon at the same duration and easing, painted in the
       INCOMING theme's own ground, and flips the theme underneath at the end
       - the swap lands beneath a surface of exactly the colour it is swapping
       to. Every browser gets the platform's tempo; only reduced-motion stays
       instant, deliberately. */
    if (!document.startViewTransition) {
      const rect = event.currentTarget.getBoundingClientRect()
      const cx = rect.left + rect.width / 2
      const cy = rect.top + rect.height / 2
      const vw = document.documentElement.clientWidth
      const vh = document.documentElement.clientHeight
      const rad = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy))
      const veil = document.createElement("div")
      veil.setAttribute("aria-hidden", "true")
      veil.style.cssText = [
        "position:fixed", "inset:0", "z-index:200", "pointer-events:none",
        // the incoming ground, spelled here because the CSS token still holds
        // the OUTGOING theme at this instant: Wool #faf8f4 / night #0f1a2b.
        `background:${next === "dark" ? "#0f1a2b" : "#faf8f4"}`,
        `clip-path:circle(0px at ${cx}px ${cy}px)`,
      ].join(";")
      document.body.appendChild(veil)
      const sweep = veil.animate(
        { clipPath: [`circle(0px at ${cx}px ${cy}px)`, `circle(${rad}px at ${cx}px ${cy}px)`] },
        { duration: 650, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }
      )
      const land = () => {
        setTheme(next)
        requestAnimationFrame(() => requestAnimationFrame(() => veil.remove()))
      }
      sweep.finished.then(land).catch(land)
      return
    }

    /* PERCENTAGES, NOT PIXELS — that is the whole fix (founder, three times).

       The reveal drives `::view-transition-new(root)`, which is painted into
       the SNAPSHOT CONTAINING BLOCK. On a desktop that block is the viewport
       and pixel coordinates measured against the viewport land exactly right,
       which is why this always looked correct there. On a phone the two are
       different boxes — the snapshot block ignores the retractable browser
       chrome that the layout viewport counts — so the same pixel numbers landed
       somewhere else entirely, near a corner.

       Percentages are resolved by the browser AGAINST THE BOX IT IS PAINTING
       INTO, whichever box that turns out to be. Handing it 92% / 88% instead of
       358px / 744px means we never have to know: the circle opens from the same
       relative point on every device, and the disagreement about pixel frames
       stops mattering. This is why the earlier attempt to pick a better
       viewport property could not have worked — no pixel is correct in both
       frames at once.

       The radius is a percentage too. For circle(), 100% is the reference box's
       diagonal over root two, so a corner needs about 141%; 150% clears it with
       room to spare at every aspect ratio.

       View Transitions are back because they reveal the REAL incoming page. The
       element-based veil this replaces was predictable but showed a flat sheet
       of the new ground and only then the content — "all the page becomes the
       colour of the background, THEN it shows the changes". */
    const { top, left, width, height } = event.currentTarget.getBoundingClientRect()
    /* The percentages must be fractions OF THE SNAPSHOT BLOCK, and the
       layout viewport is only an approximation of it: on a phone the block
       is the LARGE viewport - the one behind the retracted URL bar - so
       fractions of clientHeight ran a few percent hot and the circle opened
       a whisker off the icon. 100lvh IS that block, and a throwaway probe
       measures it in the same pixels the rect uses, page zoom included.
       Where lv* units are unknown the probe collapses and the old
       clientWidth/Height stands in. */
    const probe = document.createElement("div")
    probe.style.cssText =
      "position:fixed;top:0;left:0;width:100lvw;height:100lvh;visibility:hidden;pointer-events:none"
    document.body.appendChild(probe)
    const viewW = probe.offsetWidth || document.documentElement.clientWidth
    const viewH = probe.offsetHeight || document.documentElement.clientHeight
    probe.remove()
    const xPct = ((left + width / 2) / viewW) * 100
    const yPct = ((top + height / 2) / viewH) * 100
    /* the exact percentage at which the circle meets the farthest corner:
       circle()'s 100% is the reference box's diagonal over root two, so the
       sweep used to reach full coverage ~6% before the animation ended and
       read a beat quicker than the platform's pixel-exact version. Now the
       final frame IS the covering frame, the platform's own tempo. */
    const cornerPx = Math.hypot(
      Math.max(left + width / 2, viewW - (left + width / 2)),
      Math.max(top + height / 2, viewH - (top + height / 2))
    )
    const rPct = (cornerPx / (Math.hypot(viewW, viewH) / Math.SQRT2)) * 100

    const transition = document.startViewTransition(() => {
      flushSync(() => setTheme(next))
    })

    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0% at ${xPct}% ${yPct}%)`,
              `circle(${rPct}% at ${xPct}% ${yPct}%)`,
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
      <Motion.svg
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
          <Motion.circle
            initial={false}
            animate={{ cx: isDark ? 17 : 33, cy: isDark ? 8 : 0 }}
            transition={spring}
            r="9"
            fill="black"
          />
        </mask>

        <Motion.circle
          cx="12"
          cy="12"
          fill="currentColor"
          stroke="none"
          mask={`url(#${maskId})`}
          initial={false}
          animate={{ r: isDark ? 9 : 5 }}
          transition={spring}
        />

        <Motion.g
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
        </Motion.g>
      </Motion.svg>
    </Button>
  )
}
