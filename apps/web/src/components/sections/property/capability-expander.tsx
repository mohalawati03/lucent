"use client"

import * as React from "react"
import { useMotionValueEvent, useScroll } from "motion/react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { cn } from "@/lib/utils"

export type Capability = {
  key: string
  title: string
  eyebrow: string
  body: string
  points: string[]
  /** One line for the open card — the body is for the stacked rendering. */
  short: string
  /** The capability's own diagram, server-rendered. */
  vignette: React.ReactNode
  /** The rail glyph, server-rendered. */
  icon: React.ReactNode
}

/**
 * "Everything a property business runs on", as ONE section instead of six —
 * the founder's call: the five capability sections that used to queue down
 * the page now live INSIDE the five cards, and scrolling through the section
 * expands each card in turn to tell its part.
 *
 * ── how the scroll drives it ────────────────────────────────────────────────
 *
 * The section wraps a tall runway (one viewport of travel per capability)
 * around a STICKY stage. useScroll reads progress along the runway and the
 * active index is simply which fifth the reader is in — no thresholds to
 * tune, and scrolling back re-runs it in reverse for free. The stage itself
 * never moves; only the cards' flex-grow does (with each card's inner
 * content cross-fading), so the whole act is one layout transition the
 * browser can do at full frame rate.
 *
 * A card can also simply be CLICKED — the pointer must never be worse than
 * the scroll — which jumps the runway to that card's fifth.
 *
 * Under reduced motion there is no runway and nothing is sticky: the five
 * cards stack, each fully open. Below lg the same stack plays as a pancake
 * pile — each card sticks near the top and the next one slides up over it —
 * so the phone gets its own version of the scroll story without the runway.
 */
export function CapabilityExpander({ items, title }: { items: Capability[]; title: string }) {
  const reduced = useReducedMotionSafe()
  const wrapRef = React.useRef<HTMLDivElement>(null)
  const [active, setActive] = React.useState(0)

  const { scrollYProgress } = useScroll({
    target: wrapRef,
    offset: ["start start", "end end"],
  })

  useMotionValueEvent(scrollYProgress, "change", (value) => {
    const index = Math.min(items.length - 1, Math.floor(value * items.length))
    setActive((prev) => (prev === index ? prev : index))
  })

  const jumpTo = (index: number) => {
    const wrap = wrapRef.current
    if (!wrap) return
    const rect = wrap.getBoundingClientRect()
    const top = rect.top + window.scrollY
    const runway = wrap.offsetHeight - window.innerHeight
    window.scrollTo({
      top: top + (runway * (index + 0.5)) / items.length,
      behavior: reduced ? "auto" : "smooth",
    })
  }

  /* ── the stacked fallback: phones, and reduced motion at any width ────── */
  /* the same v3 grammar the open card wears, one screen at a time: icon and
     title on one line, the short line under them, the diagram full width —
     no bodies, no bullet lists (founder: fast readers, phones especially).
     On phones the stack is a PANCAKE (founder): each card sticks a little
     lower than the one before, so scrolling slides the next card up OVER
     the last and the pile of visited titles stays pinned at the top. The
     soft top shadow is what makes the covering edge read as a new card
     arriving rather than the page tearing. Under reduced motion nothing
     sticks — the cards are a plain stack. */
  const stacked = (
    /* max-w-2xl: a phone fills it edge to edge, but a tablet (and a
       reduced-motion desktop) reads the pancake as a centred column instead
       of cards stretched across the whole measure */
    <div
      className={cn(
        "mx-auto flex w-full max-w-2xl flex-col",
        reduced ? "gap-10" : "lg:hidden"
      )}
    >
      {items.map((item, index) => (
        <article
          key={item.key}
          className={cn(
            "glass rounded-2xl p-6 sm:p-7",
            !reduced && "sticky mb-6 shadow-[0_-8px_24px_rgb(0_0_0/0.06)]"
          )}
          /* THE PIN LADDER, 1rem a rung (founder, three times, finally in
             capitals: "the upper edge of the second card is closer to the
             upper edge of the first"). At 2.5rem a rung the fourth card
             pinned 11.5rem down the screen and the card being read kept
             losing its bottom to the next one's arrival. Tight rungs make
             the pinned set read as one neat deck of title strips AND hand
             the active card the tallest window the pattern can give. The
             earlier -mt runway overlap is gone for the same reason: it
             sent the next card over this one's content mid-read, which is
             the exact burying he was pointing at. */
          style={reduced ? undefined : { top: `calc(4.5rem + ${index} * 1rem)` }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="bg-ice-veil text-ice flex size-10 shrink-0 items-center justify-center rounded-xl">
              {item.icon}
            </span>
            <h3 className="font-heading min-w-0 text-lg font-medium">{item.title}</h3>
          </div>
          <p className="text-muted-foreground mt-3 text-sm">{item.short}</p>
          <div className="mt-6 [&>*]:w-full">{item.vignette}</div>
        </article>
      ))}
    </div>
  )

  if (reduced) return stacked

  return (
    <>
      {stacked}

      {/* ── the runway and its sticky stage, lg up ──────────────────────── */}
      <div
        ref={wrapRef}
        className="hidden lg:block"
        style={{ height: `${items.length * 80}svh` }}
      >
        {/* the heading rides the STAGE, so there is no dead viewport between
            the title and the cards it introduces (founder) */}
        <div className="sticky top-0 flex h-svh flex-col justify-center">
          <h2 className="text-h2 mb-8 text-center">{title}</h2>
          <div className="flex h-[62svh] max-h-[42rem] gap-4">
            {items.map((item, index) => {
              const isActive = index === active
              return (
                <Motion.article
                  key={item.key}
                  onClick={() => (isActive ? undefined : jumpTo(index))}
                  layout={false}
                  className={cn(
                    "glass relative min-w-0 overflow-hidden rounded-2xl",
                    /* the founder read the old 600ms quint as a jolt, not a
                       glide: flex-grow is a LAYOUT animation, so the levers
                       for smoothness are travel time and take-off — 700ms on
                       the gentler easeOutCubic moves less per frame and
                       starts without the lunge */
                    "transition-[flex-grow] duration-[700ms] ease-[cubic-bezier(0.33,1,0.68,1)]",
                    isActive ? "grow-[5]" : "grow-[0.62] cursor-pointer"
                  )}
                  style={{ flexBasis: 0 }}
                >
                  {/* the closed face: glyph up top, the name reading down the
                      spine — present on every card, fading out on the open one */}
                  <div
                    aria-hidden={isActive || undefined}
                    className={cn(
                      "absolute inset-0 flex flex-col items-center gap-5 p-5 transition-opacity duration-300",
                      isActive ? "pointer-events-none opacity-0" : "opacity-100 delay-150"
                    )}
                  >
                    <span className="bg-ice-veil text-ice flex size-11 shrink-0 items-center justify-center rounded-xl">
                      {item.icon}
                    </span>
                    <span className="font-heading text-muted-foreground text-base font-medium [writing-mode:vertical-rl]">
                      {item.title}
                    </span>
                  </div>

                  {/* the open face: the whole former section, inside the card */}
                  <div
                    aria-hidden={!isActive || undefined}
                    className={cn(
                      /* v3, the founder's layout: the TITLE slides in across
                         the card's top with one short line beside it, and the
                         diagram takes the whole width beneath — nothing shares
                         a column with the picture any more. */
                      "flex h-full flex-col p-8 xl:p-10",
                      /* THE SNAP behind "not smooth": translate-y-* sets the
                         separate `translate` property in Tailwind v4, so the
                         old transition-[opacity,transform] never animated the
                         slide — the copy JUMPED into place mid-grow while
                         only its opacity eased. Naming `translate` puts the
                         slide back on the curve; will-change keeps the face
                         on its own layer while the card is still doing
                         layout; delay 200 + 500 lands with the grow's 700ms. */
                      "transition-[opacity,translate] duration-[500ms] ease-[cubic-bezier(0.33,1,0.68,1)] will-change-[opacity,translate]",
                      isActive
                        ? "translate-y-0 opacity-100 delay-[200ms]"
                        : "pointer-events-none translate-y-3 opacity-0"
                    )}
                  >
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-6 gap-y-1">
                      <h3 className="text-h3 xl:text-h2">{item.title}</h3>
                      <p className="text-muted-foreground min-w-0 text-sm">{item.short}</p>
                    </div>
                    <div className="mt-6 flex w-full min-w-0 flex-1 items-center [&>*]:w-full">
                      {item.vignette}
                    </div>
                  </div>
                </Motion.article>
              )
            })}
          </div>

          {/* where the reader is, in five quiet marks — and each mark is a
              door: clicking one drives the runway to its capability, the
              same jump a click on a closed card makes */}
          <div className="mt-6 flex justify-center gap-2">
            {items.map((item, index) => (
              <button
                key={item.key}
                type="button"
                aria-label={item.title}
                aria-current={index === active ? "true" : undefined}
                onClick={() => jumpTo(index)}
                /* a taller and wider invisible hit area than the 6px mark
                   itself, so the target is pressable without growing it */
                className="flex h-9 min-w-4 cursor-pointer items-center justify-center"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 rounded-full transition-all duration-300",
                    index === active ? "bg-lumen w-6" : "bg-ice-line w-1.5"
                  )}
                />
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
