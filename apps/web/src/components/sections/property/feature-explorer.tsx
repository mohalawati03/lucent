"use client"

import * as React from "react"
import Image from "next/image"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { AnimatePresence } from "motion/react"
import * as Motion from "motion/react-m"
import { useLocale, useTranslations } from "next-intl"

import { EASE } from "@/lib/motion"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { cn } from "@/lib/utils"

export type ExplorerItem = {
  key: string
  title: string
  /** Real capture of the workspace, 1728×1080. */
  src: string
  alt: string
  /** The path this capture actually lives at, shown in the chrome. */
  path: string
}

/** The demo workspace every capture was taken from. */
const DOMAIN = "almanara.lucentsuite.com"

/**
 * The captures' own size. 1728×1080 — exactly 16:10, a laptop's own aspect
 * (the founder's second note on these: 4:3 read as a tablet, "make them a
 * little longer from the sides") — while the height stays at the ~1040px the
 * workspace needs before it seats the full rail, Overview down to Guide. A
 * 16/10 card still shows the WHOLE screen: nothing cropped, no panning.
 */
const NATIVE = { w: 1728, h: 1080 }

/**
 * THE FAN, and every number in it.
 *
 * The founder's reference deck spread its cards roughly twice this far and
 * tilted them roughly twice this much; the brief was "less rounded, less
 * spread, neat and organized". So each rank away from centre steps by half
 * the reference: four degrees, six and a half percent of a card's width, a
 * twentieth of its size. Small numbers are not timidity here — these cards
 * are screenshots full of type, and past about six degrees the text inside
 * them starts to read as crooked rather than as fanned.
 */
const AUTO_MS = 5000 // founder: three seconds felt rushed - five per card now
const SIDE = 2 // ranks visible either side of the centre — five cards in all
const ROT_STEP = 4 // degrees per rank
const X_STEP = 6.5 // percent of a card's own width per rank
const Y_STEP = 8 // px per rank — a shallow arc, so the fan is not a flat row
const SCALE_STEP = 0.05
/** How present each rank is. The centre card is solid, its neighbours step
    back, the outer pair is a veil; anything past SIDE is simply not there. */
const RANK_OPACITY = [1, 0.85, 0.55]
/** The whole fan pivots a little BELOW its own bottom edge, the way a hand
    of cards pivots at the thumb. Rotation alone then arcs the cards apart;
    the x step only has to finish the job. */
const PIVOT = "50% 130%"

/** The cycle's calm: stiff enough to arrive without dawdling, damped to
    about 0.96 of critical so it settles with a hint of give and no bounce. */
const SPRING = { type: "spring", stiffness: 120, damping: 20, mass: 0.9 } as const

/**
 * The one line printed under the centred card. Six of the eight captures
 * are capabilities the features section already describes in a sentence, so
 * the fan says those exact words rather than minting a second copy that
 * could drift out of step with them; the two with no feature block of their
 * own (the tenant register, the new-request dialog) carry their line under
 * the explorer's own keys. Asking `has` first means a capture added later
 * with neither key simply shows no line instead of shouting a missing one.
 */
function useCardLine() {
  const t = useTranslations("property")
  return (key: string) => {
    const shared = `features.${key}.body`
    if (t.has(shared)) return t(shared)
    const own = `explorer.descriptions.${key}`
    return t.has(own) ? t(own) : ""
  }
}

/**
 * The interactive heart of a platform page: the real screens FANNED, like a
 * hand of cards laid on the table — the centre one upright and whole, its
 * neighbours tilted and stepped back behind it. No tab rail: the centred
 * card names itself underneath the fan, and the only controls are the row
 * the founder asked for — dots for position, a small chevron either side.
 *
 * It advances itself every five seconds (founder, retimed from three), as the
 * section is called "Watch it work" and an untouched deck showed one screen.
 * The moment anyone drives it — an arrow, a dot, an arrow key — the timer
 * stops for good: a deck that keeps dealing itself while someone is reading
 * the screen under it is the opposite of calm, and that objection is right
 * about a READER, which is why touching it is what settles the argument.
 *
 * Every shot is a genuine capture of the workspace, and no capture is ever
 * labelled as something it is not.
 */
export function FeatureExplorer({ items }: { items: ExplorerItem[] }) {
  const t = useTranslations("property.explorer")
  const line = useCardLine()
  const reduced = useReducedMotionSafe()
  const [active, setActive] = React.useState(0)

  /* motion writes PHYSICAL x/rotate values, so the fan mirrors itself by
     hand: the locale decides the direction (it cannot change without a full
     navigation) and flips every inline-axis number in RTL, so "next" always
     lies toward the inline-end and the fan opens the way the page reads. */
  const rtl = useLocale() === "ar"
  /* the full five-card hand on every width (founder’s pick) - but a
     phone fans them TIGHTER: at the desktop spread the outer ranks poked
     the screen edges, and the founder wants the deck clean inside them.
     Same cards, smaller angles and steps. */
  const side = SIDE
  const phone = React.useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia("(max-width: 639px)")
      mq.addEventListener("change", cb)
      return () => mq.removeEventListener("change", cb)
    },
    () => window.matchMedia("(max-width: 639px)").matches,
    () => false
  )
  const xStep = phone ? 2.9 : X_STEP
  const rotStep = phone ? 1.9 : ROT_STEP
  const yStep = phone ? 5 : Y_STEP
  const f = rtl ? -1 : 1

  const count = items.length
  const current = items[active] ?? items[0]

  const goTo = (index: number) => setActive(((index % count) + count) % count)
  const step = (delta: 1 | -1) => goTo(active + delta)

  /* IT TURNS BY ITSELF (founder: "make a timer every 3 seconds to change the
     image displayed"). The deck was only ever advanced by hand, so a visitor
     who did not think to touch it saw one screen and moved on — the section is
     called "Watch it work", and it was not working unless you worked it.
     Every 5s the fan advances one card, wrapping at the end.

     TOUCHING IT STOPS IT, permanently. `paused` is set by the arrows, the dots
     and the keyboard alike, and is never unset: once a reader has said which
     screen they want to look at, taking it away from them three seconds later
     is the rudest thing this component could do. The carousel exists to start
     a conversation, not to win it.

     Off under reduced motion, where the deck does not animate at all, and the
     interval is cleared on unmount and re-armed whenever `active` changes so a
     manual step always gets a full 5s before the next automatic one. */
  const [paused, setPaused] = React.useState(false)

  React.useEffect(() => {
    if (reduced || paused || count < 2) return
    const id = window.setTimeout(() => {
      setActive((i) => (i + 1) % count)
    }, AUTO_MS)
    return () => window.clearTimeout(id)
  }, [reduced, paused, count, active])

  /* Every manual control routes through this rather than calling goTo/step
     directly, so there is one place that knows a human has taken over. */
  const take = (run: () => void) => {
    setPaused(true)
    run()
  }

  /* Where a card sits relative to the centre, on the SHORT way round the
     ring: the last card is at -1 from the first, not at +7, so cycling past
     the end never drags a card the whole width of the deck. */
  const offsetOf = (index: number) => {
    const raw = ((index - active) % count + count) % count
    return raw > count / 2 ? raw - count : raw
  }

  /* motion-reduce: the fan re-poses instantly — same arrangement, zero
     travel, so the deck still reads as a deck without anything moving. */
  const deckTransition = reduced
    ? { duration: 0 }
    : { ...SPRING, opacity: { duration: 0.32, ease: EASE } }
  const textTransition = reduced ? { duration: 0 } : { duration: 0.18, ease: EASE }

  /* ArrowRight means the card lying to the right, which in Arabic is the
     PREVIOUS one — the keys follow the eye, not the array index. */
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault()
      take(() => step(rtl ? -1 : 1))
    } else if (event.key === "ArrowLeft") {
      event.preventDefault()
      take(() => step(rtl ? 1 : -1))
    }
  }

  /* One address chrome per card — each card is a whole little window, so the
     fan shows its neighbours' chrome edges the way stacked windows would.
     Plain helpers, NOT nested components: a component declared inside render
     gets a fresh identity every pass and React would remount (and re-decode)
     every capture on every advance. */
  const renderChrome = (item: ExplorerItem) => (
    <div className="glass flex items-center gap-2 rounded-t-xl border-b border-[var(--glass-border)] px-3 py-2.5 sm:px-4">
      <span aria-hidden="true" className="bg-border size-2.5 shrink-0 rounded-full" />
      <span aria-hidden="true" className="bg-border size-2.5 shrink-0 rounded-full" />
      <span aria-hidden="true" className="bg-border size-2.5 shrink-0 rounded-full" />
      <span
        dir="ltr"
        className="bg-background/60 text-muted-foreground mx-auto max-w-full min-w-0 truncate rounded-full px-3 py-1 text-[0.6875rem] sm:px-4 sm:text-xs"
      >
        {DOMAIN}
        <span className="text-lumen">
          {/* the workspace root shows as the bare domain, the way an address
              bar renders it — a lone "/" reads as a stray mark */}
          {item.path === "/" ? "" : item.path}
        </span>
      </span>
    </div>
  )

  const renderShot = (item: ExplorerItem, isCentre: boolean) => (
    /* 16/10, the captures' own ratio, so object-cover crops exactly nothing
       — the whole screen is on show at every width */
    <div className="border-border/50 bg-ice-veil/30 relative aspect-[16/10] overflow-hidden rounded-b-xl border border-t-0">
      <Image
        src={item.src}
        alt={isCentre ? item.alt : ""}
        width={NATIVE.w}
        height={NATIVE.h}
        sizes="(min-width: 1024px) 48rem, 92vw"
        /* eager, not priority: the whole deck decodes before anyone deals
           it, so a card entering the fan never pops from placeholder to
           pixels mid-spring (founder: "glitching when switching"). */
        loading="eager"
        priority={false}
        aria-hidden={isCentre ? undefined : true}
        className="pointer-events-none size-full object-cover object-top"
      />
    </div>
  )

  return (
    /* the handler sits on the whole block, so the arrow keys work while the
       fan itself has focus AND while focus is on any of its buttons */
    <div className="w-full" onKeyDown={onKeyDown}>
      {/* transforms count toward the page's scrollable overflow, so the
          outermost cards would poke a horizontal scrollbar on a phone. This
          wrapper clips the x axis ONLY (visible pairs legally with clip),
          leaving the y axis open for the tilt; the negative margin buys the
          fan its sideways breathing room before the cut, and the vertical
          padding leaves room for the corners the rotation lifts. */}
      <div className="-mx-4 overflow-x-clip px-4 py-10 sm:-mx-6 sm:px-6">
        {/* THE STAGE IS DELIBERATELY NARROWER THAN THE CLIP. A card at the
            outer rank leans about 145px past the centre card's edge, and the
            clip cuts at this wrapper's padding box — so the deck keeps a
            column of its own with room either side, and the fan spreads into
            that room instead of being sheared off at full width. */}
        <div
          role="group"
          aria-label={t("deck")}
          tabIndex={0}
          className="relative mx-auto w-full max-w-[48rem] rounded-xl focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-[var(--ring)]"
        >
          {/* THE HEIGHT FLOOR: every card is absolute so the fan can overlap
              itself, which leaves the stage with no height of its own. This
              invisible chrome + screen skeleton is exactly one centre card
              tall by construction (the transparent border matches the shot
              frame's), so the deck never collapses and nothing below it
              jumps. Every other card is scaled DOWN, so none can exceed it. */}
          <div aria-hidden="true" className="invisible px-3 sm:px-0">
            {renderChrome(current)}
            <div className="aspect-[16/10] border border-t-0 border-transparent" />
          </div>

          {items.map((item, index) => {
            const offset = offsetOf(index)
            const beyond = Math.abs(offset) > side
            /* cards past the visible fan park at the outermost pose and wait
               there at zero opacity — they never sweep across the middle */
            const parked = Math.max(-side, Math.min(side, offset))
            const rank = Math.abs(parked)
            const isCentre = offset === 0
            return (
              <Motion.div
                key={item.key}
                /* only the centred card is in the accessibility tree — the
                   leaning neighbours are the same screens again, and a
                   reader that met all eight of them at once would be read
                   the whole deck before reaching the controls */
                aria-hidden={isCentre ? undefined : true}
                initial={false}
                animate={{
                  x: `${parked * xStep * f}%`,
                  y: rank * yStep,
                  rotate: parked * rotStep * f,
                  scale: 1 - rank * SCALE_STEP,
                  opacity: beyond ? 0 : RANK_OPACITY[rank],
                }}
                transition={deckTransition}
                /* the stack order is set, not animated: a card coming
                   forward must be in front the instant it starts moving, or
                   it slides THROUGH the card it is meant to replace */
                style={{ transformOrigin: PIVOT, zIndex: SIDE + 1 - rank }}
                /* pointer-events-none: the cards are pictures; every
                   interaction lives in the dots and the two chevrons */
                /* will-change-transform: on phones the compositor was
                   promoting and demoting card layers mid-spring during fast
                   paging, which flashed as a glitch — pinning the layers
                   keeps rapid switches smooth (founder) */
                className="shadow-ink/10 pointer-events-none absolute inset-x-3 top-0 rounded-xl shadow-lg will-change-transform sm:inset-x-0"
              >
                {renderChrome(item)}
                {renderShot(item, isCentre)}
              </Motion.div>
            )
          })}
        </div>
      </div>

      {/* the centred card names itself — the label that used to sit in the
          tab rail, now under the fan with its one line. The block reserves
          its height so the controls beneath never shift as cards change,
          and it announces politely so a keyboard visitor hears what landed. */}
      <div
        aria-live="polite"
        className="relative mt-6 min-h-[8rem] text-center sm:min-h-[5.5rem] [&>*]:absolute [&>*]:inset-x-0 [&>*]:top-0"
      >
        {/* CROSSFADE, not wait-then-enter: with mode="wait" the old title
            finished fading before the new one began, and that empty beat
            mid-spring read as a stutter. Both captions overlap inside the
            reserved block now; absolute positioning keeps the swap from
            ever moving the ground. */}
        <AnimatePresence initial={false}>
          <Motion.div
            key={current.key}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            /* exits clear FAST: rapid paging used to stack three or four
               departing captions in the reserved block at once, and the
               pile-up flashed as a glitch (founder, phone pass) */
            exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }}
            transition={textTransition}
          >
            <h3 className="font-heading text-lg font-medium sm:text-xl">
              {current.title}
            </h3>
            <p className="text-muted-foreground mx-auto mt-2 max-w-[34rem] text-sm leading-relaxed text-balance">
              {line(current.key)}
            </p>
          </Motion.div>
        </AnimatePresence>
      </div>

      {/* WHERE THE VISITOR IS, AND THE TWO WAYS OUT OF IT — dots between the
          chevrons, as asked. The row is laid out in source order, so it
          mirrors itself in Arabic without a single physical class. */}
      <div className="mt-2 flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={() => take(() => step(-1))}
          aria-label={t("previous")}
          /* pointer-coarse: the chevron grows to the 44px guideline on touch
             screens; the desktop keeps its 36px glass button */
          className="glass inline-flex size-9 cursor-pointer items-center justify-center rounded-full transition-[translate] duration-250 hover:-translate-y-[2px] motion-reduce:transition-none motion-reduce:hover:translate-y-0 pointer-coarse:size-11"
        >
          {/* the chevron flips with the writing direction — "previous"
              points at the card lying on the side it came from */}
          <ChevronLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
        </button>

        <div className="flex items-center gap-2">
          {items.map((item, index) => {
            const isActive = index === active
            return (
              <button
                key={item.key}
                type="button"
                aria-label={item.title}
                aria-current={isActive ? "true" : undefined}
                onClick={() => take(() => goTo(index))}
                /* a taller and wider invisible hit area than the mark itself
                   (36px tall, 16px+ wide — the gap supplies the rest of the
                   WCAG 24px spacing), so the target is pressable without
                   growing the mark */
                className="flex h-9 min-w-4 cursor-pointer items-center justify-center"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 rounded-full transition-all duration-300 motion-reduce:transition-none",
                    /* THE ACTIVE MARK PAINTS FROM THE PRIMARY CHAIN — never
                       an ink, never a gray. Re-point --primary and every
                       current-position dot on the site follows it. */
                    isActive ? "bg-primary w-6" : "bg-ice-line w-1.5"
                  )}
                />
              </button>
            )
          })}
        </div>

        <button
          type="button"
          onClick={() => take(() => step(1))}
          aria-label={t("next")}
          className="glass inline-flex size-9 cursor-pointer items-center justify-center rounded-full transition-[translate] duration-250 hover:-translate-y-[2px] motion-reduce:transition-none motion-reduce:hover:translate-y-0 pointer-coarse:size-11"
        >
          <ChevronRight aria-hidden="true" className="size-4 rtl:rotate-180" />
        </button>
      </div>
    </div>
  )
}
