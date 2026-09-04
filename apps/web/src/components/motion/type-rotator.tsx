"use client"

import * as React from "react"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { cn } from "@/lib/utils"

const TYPE_MS = 75
const DELETE_MS = 42
const HOLD_MS = 2300
const GAP_MS = 380

/**
 * A calm typewriter: cycles through `words`, typing each in and deleting it
 * before the next. Server-renders the first word in full (hydration-safe,
 * LCP-safe); the loop starts only after mount. Under reduced motion the
 * first word simply stays. Works for Arabic — substrings of an Arabic word
 * re-shape correctly on every keystroke.
 *
 * ── THE BOX NEVER CHANGES SIZE (founder, phone pass) ──────────────────────
 *
 * On a phone the hero line has almost no slack, and a rotator that is only as
 * wide as the letters currently typed changes width on EVERY keystroke. The
 * line then re-wraps mid-word: the word jumps to the second line, the next
 * keystroke pulls it back up, and the whole page shudders — "flog and glitch"
 * was the founder's word for it, and on a narrow screen it is the most
 * noticeable thing on the page.
 *
 * The fix is not to measure and branch. It is to make the rotator's box a
 * fixed size — the size of the LONGEST word it will ever hold — so the line
 * break is decided ONCE, by the browser, at the width the box will always be.
 * If the longest word fits beside the prefix, every word does, and the line
 * never breaks. If it does not fit, the box wraps to the second line and STAYS
 * there for all of them, which is exactly the founder's rule: work out the
 * longest word, and if it will land on the second line, put them all there.
 *
 * Every word is rendered invisibly in the same grid cell as the visible one,
 * so the cell takes the width of the widest — measured by the browser in the
 * real font, at the real size, in whichever language is loaded. No character
 * counting, no font metrics, nothing to drift when the copy is rewritten: a
 * translator can add a longer word and the reservation grows by itself.
 */
export function TypeRotator({
  words,
  className,
}: {
  words: string[]
  className?: string
}) {
  const reduced = useReducedMotionSafe()
  const [display, setDisplay] = React.useState(words[0] ?? "")

  React.useEffect(() => {
    if (reduced || words.length < 2) return

    let index = 0
    let pos = words[0].length
    let deleting = true
    let wait = HOLD_MS
    let last = performance.now()
    let raf = 0

    /* rAF, NOT setTimeout (founder: "still stuttering", third report — and
       the instrumentation finally caught it). A 42ms timer lands mid-frame:
       at 60Hz the painted keystrokes alternate 2 and 3 frames apart, a
       visible 33/50/33/50ms limp that no geometry probe registers because
       nothing moves — TIME judders, not space. Committing from the frame
       callback quantises every interval to the SAME whole number of frames
       on any refresh rate (50ms is exactly 3 frames at 60Hz, 6 at 120Hz),
       and the loop pauses for free when the tab is hidden. */
    const step = (now: number) => {
      raf = requestAnimationFrame(step)
      if (now - last < wait) return
      last = now
      if (deleting) {
        pos -= 1
        setDisplay(words[index].slice(0, pos))
        if (pos === 0) {
          deleting = false
          index = (index + 1) % words.length
          wait = GAP_MS
        } else {
          wait = DELETE_MS
        }
      } else {
        pos += 1
        setDisplay(words[index].slice(0, pos))
        if (pos === words[index].length) {
          deleting = true
          wait = HOLD_MS
        } else {
          wait = TYPE_MS
        }
      }
    }

    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [reduced, words])

  return (
    /* inline-grid, one cell, everything stacked in it: the cell is as wide as
       its widest child and as tall as its tallest, so the sizers below hold
       the box open at the longest word's width for the whole cycle.
       align-bottom keeps it sitting on the prefix's baseline rather than
       hanging off the line box's bottom edge, which is what an inline-grid
       does by default. */
    /* text-start, and it is load-bearing (founder: the word "starts and ends
       in the middle" instead of right after "your"). The hero line is centred,
       and `text-align` inherits — so inside a box held open at the LONGEST
       word's width, every shorter word centred itself in that box. A four-letter
       word floated a comfortable gap away from the prefix, a nine-letter one
       nearly touched it, and each keystroke nudged the whole word leftward as
       it grew. Reserving the width fixed the line breaking and left this second
       drift behind it. Anchoring the cell to its start edge is what makes the
       word begin at the same point every time: immediately after the prefix,
       growing to the end, exactly as typing does. */
    <span className={cn("inline-grid text-start align-bottom", className)}>
      {/* THE SIZERS. Invisible, un-announced, and never re-rendered by the
          loop — their only job is to be measured. `invisible` keeps them in
          layout (unlike `hidden`), which is the entire point. */}
      {words.map((word) => (
        <span
          key={word}
          aria-hidden="true"
          className="invisible col-start-1 row-start-1 whitespace-nowrap"
        >
          {word}
        </span>
      ))}

      {/* The live word, in the same cell, so it is laid over the reservation
          rather than adding to it. It is the only child that is read out. */}
      <span className="col-start-1 row-start-1 whitespace-nowrap">
        {/* the caret hangs OFF layout (founder: "altering stutter"). It used
            to sit in flow after the text, so whenever the word being typed was
            the WIDEST one, text+caret out-measured every sizer and the cell
            grew by a caret’s width - and since the hero line is centred, the
            whole line shimmied ~3px side to side on each longest word
            (measured alternating at 412px). Absolutely positioned at the text
            run’s inline end, it still rides the letters but weighs nothing. */}
        <span className="relative">
          {/* the zero-width space is the line box's heartbeat: with display
              empty the wrapper used to collapse and the caret's top-0
              re-anchored 5px higher for the gap between words - a rhythmic
              hop the founder could see and the box probes could not. */}
          {display === "" ? "\u200B" : display}
          {reduced ? null : (
            <span className="type-caret absolute start-full top-0" aria-hidden="true" />
          )}
        </span>
      </span>
    </span>
  )
}
