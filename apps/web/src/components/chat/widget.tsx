"use client"

import * as React from "react"
import { AnimatePresence, motion } from "motion/react"
import { ArrowLeft, RotateCcw, X } from "lucide-react"
import { useTranslations } from "next-intl"

import { LucentMark } from "@/components/brand/logo"
import { company } from "@/content/company"
import { EASE } from "@/lib/motion"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { cn } from "@/lib/utils"

import { CHAT_TREE, ROOT_CHIPS, type ChatNodeId } from "./tree"
import { WHATSAPP_HREF, WhatsAppGlyph } from "./whatsapp"

/**
 * The guided chat — a live-chat-styled question tree, no AI and no network.
 * The visitor clicks a suggested question, the "bot" answers from the
 * messages files, and the tree in ./tree.ts decides which follow-ups to
 * offer next. Everything is logical-property RTL-safe, every animation is
 * guarded for reduced motion, and localStorage remembers only open/closed.
 *
 * Layering: the header is z-50, the mobile menu's overlay and panel are z-70
 * (a modal outranks a launcher — with the menu open the launcher used to sit
 * on top of its own call to action), the intro bloom and skip link are z-100 —
 * the widget sits at z-60, above every page surface, under the
 * skip UI.
 */

const STORAGE_KEY = "lucent-chat:open"

/**
 * The "thinking" beat before an answer — and, since round 15, the ONLY
 * time the visitor spends waiting.
 *
 * WHY THE TYPEWRITER IS GONE. The answer used to reveal itself a character
 * at a time, which reads as a machine performing thoughtfulness rather than
 * as somebody replying: the eye is dragged along at the widget's pace, a
 * long answer cannot be skimmed, and the transcript re-rendered on every
 * letter. The considered feeling belongs in the PAUSE, not in the delivery.
 * So the beat lengthened to 1400-1800ms — long enough to read as composing,
 * short enough not to feel stuck — and then the whole bubble arrives at
 * once on the same fade-and-rise every other bubble uses.
 *
 * The jitter is what sells it: a constant delay is still a metronome.
 */
const THINKING_MIN_MS = 1400
const THINKING_JITTER_MS = 400

/** One transcript line: who spoke, and which tree node (or the greeting). */
interface Entry {
  uid: number
  role: "bot" | "visitor"
  node: ChatNodeId | "greeting"
}

/**
 * Chips share ONE shape so the topic chips and the WhatsApp action sit on
 * the same baseline and lift by the same amount. Colour is the only thing
 * that varies — and it varies from the brand token chain (--lumen, which is
 * --primary on this site), never from a hardcoded hex, so a re-point of the
 * brand blue carries both.
 */
const chipShape =
  /* pointer-coarse: a thumb needs more chip than a cursor does — the rail
     trades a little density for targets nearer the 44px guideline, and only
     on touch screens so the desktop rail keeps its exact height */
  "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-start text-[0.8rem] font-medium leading-snug transition duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:translate-y-0 motion-reduce:transition-none motion-reduce:hover:translate-y-0 pointer-coarse:px-4 pointer-coarse:py-2.5"

/** The suggested questions: quiet, on the ice line. */
const chipQuiet =
  "border-ice-line bg-ice-veil text-foreground hover:border-ice hover:bg-rime/60"

/**
 * WhatsApp: the ONE solid brand fill in the rail, and since round 15 the
 * only human handoff the widget offers. A "Talk to a person" chip used to
 * sit beside it pointing at the contact form, which asked the visitor to
 * choose between two doors to the same room; WhatsApp is the instant one,
 * so it takes the fill and the other chip is gone. The quiet email line at
 * the foot of the panel remains as the unhurried alternative.
 *
 * Colour is the house `luminous` recipe verbatim: --lumen for the fill,
 * --lumen-contrast for the label (so the label travels with any re-point of
 * the brand), and a hover that steps the SAME hue toward white in both
 * themes rather than mixing in black, which dulled the button at night.
 */
const chipPrimary =
  "border-transparent bg-[var(--lumen)] text-[var(--lumen-contrast)] hover:bg-[color-mix(in_oklch,var(--lumen)_76%,white)] dark:hover:bg-[color-mix(in_oklch,var(--lumen)_72%,white)]"

/**
 * The one IMPURE read this widget needs — the jitter on the thinking beat —
 * lives out here at module scope, beside the constants it reads, for the
 * same reason the theme toggle's click synth does: written inside the
 * component body it is a call the compiler must assume could run during
 * render, and it is right to refuse it. Out here it is plainly what it is,
 * a thing a click handler calls.
 */
const thinkingDelay = () =>
  THINKING_MIN_MS + Math.random() * THINKING_JITTER_MS

const quietControl =
  "inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-muted-foreground transition-colors duration-200 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none pointer-coarse:px-3 pointer-coarse:py-2"

export function ChatWidget() {
  const t = useTranslations("chat")
  const reduced = useReducedMotionSafe()

  const [open, setOpen] = React.useState(false)
  const [entries, setEntries] = React.useState<Entry[]>([
    { uid: 0, role: "bot", node: "greeting" },
  ])
  const [chips, setChips] = React.useState<readonly ChatNodeId[]>(ROOT_CHIPS)
  const [typing, setTyping] = React.useState(false)
  const [history, setHistory] = React.useState<readonly ChatNodeId[][]>([])

  const uidRef = React.useRef(1)
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const launcherRef = React.useRef<HTMLButtonElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const scrollRef = React.useRef<HTMLDivElement>(null)

  const persist = (value: boolean) => {
    try {
      localStorage.setItem(STORAGE_KEY, value ? "1" : "0")
    } catch {
      /* private mode — the widget simply forgets */
    }
  }

  /* Reopen where the visitor left it — open/closed is ALL that is stored.
     Restored in a rAF callback so the server-rendered (closed) markup
     hydrates untouched and the effect body itself sets no state. */
  React.useEffect(() => {
    const raf = requestAnimationFrame(() => {
      try {
        if (localStorage.getItem(STORAGE_KEY) === "1") setOpen(true)
      } catch {
        /* ignore */
      }
    })
    return () => cancelAnimationFrame(raf)
  }, [])

  /* Escape closes and hands focus back to the launcher. */
  const closePanel = React.useCallback(() => {
    setOpen(false)
    try {
      localStorage.setItem(STORAGE_KEY, "0")
    } catch {
      /* ignore */
    }
    launcherRef.current?.focus()
  }, [])

  React.useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open, closePanel])

  /* Focus moves into the dialog when it opens. */
  React.useEffect(() => {
    if (!open) return
    const raf = requestAnimationFrame(() =>
      panelRef.current?.focus({ preventScroll: true })
    )
    return () => cancelAnimationFrame(raf)
  }, [open])

  /* The transcript follows the conversation down. Whole bubbles arrive at
     once now, so there is exactly one scroll per turn and it can afford to
     be smooth — the streaming special case that used to pin the view
     instantly went with the typewriter. */
  React.useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({
      top: el.scrollHeight,
      behavior: reduced ? "auto" : "smooth",
    })
  }, [entries, typing, reduced])

  React.useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    []
  )

  const cancelTyping = React.useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setTyping(false)
  }, [])

  const toggle = () => {
    const next = !open
    setOpen(next)
    persist(next)
  }

  const choose = (id: ChatNodeId) => {
    /* the bot is mid-thought — a second question would talk over it */
    if (typing) return
    const node = CHAT_TREE[id]
    setHistory((h) => [...h, [...chips]])
    setEntries((e) => [
      ...e,
      { uid: uidRef.current++, role: "visitor", node: id },
    ])
    setChips([])

    /* answer and follow-ups land together: the bubble is complete the
       instant it appears, so there is nothing to wait for afterwards.
       A leaf never dead-ends, it reopens onto the four root topics. */
    const land = () => {
      setTyping(false)
      timerRef.current = null
      setEntries((e) => [
        ...e,
        { uid: uidRef.current++, role: "bot", node: id },
      ])
      setChips(node.next?.length ? node.next : ROOT_CHIPS)
    }

    if (reduced) {
      land()
      return
    }
    setTyping(true)
    timerRef.current = setTimeout(land, thinkingDelay())
  }

  const goBack = () => {
    if (history.length === 0) return
    cancelTyping()
    setChips(history[history.length - 1])
    setHistory(history.slice(0, -1))
  }

  const startOver = () => {
    cancelTyping()
    setEntries([{ uid: uidRef.current++, role: "bot", node: "greeting" }])
    setHistory([])
    setChips(ROOT_CHIPS)
  }

  const explored = history.length > 0
  /* Distinct chip sets get distinct keys, so AnimatePresence runs the
     collapse/expand height transition exactly once per swap. */
  const chipsKey = chips.join("|") || "none"

  return (
    <>
      {/* ── Launcher ──────────────────────────────────────────────────── */}
      <button
        ref={launcherRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="lucent-chat-panel"
        aria-label={open ? t("launcher.close") : t("launcher.open")}
        className="cta-pulse fixed! bottom-6 end-6 z-60 flex size-14 items-center justify-center rounded-full bg-[var(--lumen)] text-[var(--lumen-contrast)] shadow-lg shadow-black/15 transition-transform duration-200 hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none motion-reduce:hover:scale-100"
      >
        {/* the flower crossfades and counter-rotates into the close mark */}
        <span
          aria-hidden="true"
          className={cn(
            "absolute transition-all duration-300 ease-out motion-reduce:transition-none",
            open
              ? "-rotate-90 scale-50 opacity-0"
              : "rotate-0 scale-100 opacity-100"
          )}
        >
          <LucentMark className="size-6" />
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "absolute transition-all duration-300 ease-out motion-reduce:transition-none",
            open
              ? "rotate-0 scale-100 opacity-100"
              : "rotate-90 scale-50 opacity-0"
          )}
        >
          <X className="size-6" />
        </span>
      </button>

      {/* ── Panel ─────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {open && (
          <motion.div
            key="panel"
            id="lucent-chat-panel"
            role="dialog"
            aria-label={t("panelLabel")}
            ref={panelRef}
            tabIndex={-1}
            initial={
              reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 12 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={
              reduced
                ? { opacity: 0, transition: { duration: 0.1 } }
                : {
                    opacity: 0,
                    scale: 0.92,
                    y: 12,
                    transition: { duration: 0.2, ease: EASE },
                  }
            }
            transition={{ duration: 0.32, ease: EASE }}
            /* A FLOATING CARD ON EVERY SCREEN, not a full-bleed sheet on
               small ones. The panel used to be pinned to inset-x-0 bottom-0
               with only its top corners rounded, which reads as the phone
               swallowing the page: no ground showing, the launcher buried
               underneath it, and the visitor's only way out the small X in
               the header.

               Now the mobile panel is inset by the same 0.75rem on both
               sides (inset-x-6 - 24px each side, the founder rejected 12px as still edge-to-edge; logical and so RTL-safe on its own) and
               lifted to bottom-23 = 5.75rem, which is exactly the launcher's
               own bottom-6 (1.5rem) plus its size-14 (3.5rem) plus a 0.75rem
               breath. So the launcher stays visible BELOW the card and keeps
               working as the close control, echoing the desktop layout where
               sm:bottom-24 already clears it. No width class is needed: the
               two insets give the fixed element its width.

               Height is now ONE class for both breakpoints. 100svh minus 8rem
               leaves 5.75rem under the card and 2.25rem of headroom above it,
               so on the shortest phone in circulation the card is still about
               34rem tall. 85svh is gone because 85svh + 5.75rem overflows the
               top of a small viewport. */
            className="border-border bg-background fixed inset-x-6 bottom-23 z-60 flex h-[min(37.5rem,calc(100svh-8rem))] origin-bottom flex-col overflow-hidden rounded-3xl border shadow-2xl shadow-black/20 outline-none sm:inset-x-auto sm:end-6 sm:bottom-24 sm:w-[23.75rem] sm:origin-bottom-right sm:rtl:origin-bottom-left"
          >
            {/* header — quiet, on the ledger line */}
            <div className="border-border-subtle flex shrink-0 items-center gap-3 border-b px-5 py-4">
              <span className="bg-ice-veil text-ice flex size-9 shrink-0 items-center justify-center rounded-full">
                <LucentMark className="size-4.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-heading text-sm font-medium tracking-[0.18em] uppercase rtl:tracking-normal">
                  {t("header.title")}
                </p>
                <p className="text-muted-foreground truncate text-xs">
                  {t("header.subtitle")}
                </p>
              </div>
              <button
                type="button"
                onClick={closePanel}
                aria-label={t("launcher.close")}
                className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring flex size-8 items-center justify-center rounded-full transition-colors duration-200 focus-visible:outline-2 motion-reduce:transition-none pointer-coarse:size-10"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            {/* transcript. The bar itself is the site's own — globals.css
                dresses every ::-webkit-scrollbar with a track that IS the
                ground and a thumb one step off it, and the panel is
                bg-background, so the channel disappears into the panel with
                nothing to declare here. The gutter is the one local decision:
                a transcript grows a message at a time and crosses into
                scrolling mid-conversation, so reserving the 8px up front means
                the bubbles never step sideways under the reader. Logical by
                construction — the gutter follows the bar to the inline start
                under RTL, the same way the px-4 beside it mirrors. */}
            <div
              ref={scrollRef}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-gutter:stable]"
            >
              <div className="flex flex-col gap-2.5" aria-live="polite">
                {entries.map((entry) => {
                  const text =
                    entry.node === "greeting"
                      ? t("greeting")
                      : entry.role === "visitor"
                        ? t(`tree.${entry.node}.q`)
                        : t(`tree.${entry.node}.a`)
                  return (
                    /* The bubble arrives whole — no sr-only twin, no caret,
                       no per-character slice. aria-live gets one complete
                       sentence to announce, which is what a screen reader
                       wanted all along. */
                    <motion.div
                      key={entry.uid}
                      initial={
                        reduced ? false : { opacity: 0, y: 8, scale: 0.98 }
                      }
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ duration: 0.3, ease: EASE }}
                      className={cn(
                        "max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
                        entry.role === "visitor"
                          ? "self-end rounded-ee-md bg-[var(--lumen)] text-[var(--lumen-contrast)]"
                          : "bg-ice-veil self-start rounded-es-md"
                      )}
                    >
                      {text}
                    </motion.div>
                  )
                })}
                {typing && <TypingDots label={t("typing")} />}
              </div>
            </div>

            {/* ── Chip rail ───────────────────────────────────────────────
                The horizontal padding lives on the CHILDREN, not on this
                container. The topic chips need an overflow-hidden wrapper
                for their height animation, and while that wrapper hugged
                the chips exactly it clipped their 2px hover lift and their
                focus ring against the divider above — the founder's "the
                first chip slides behind the line". Now the wrapper spans
                the full width with the padding INSIDE it, so the lift and
                the ring travel inside their own layer with room to spare,
                and no negative margin or z-index is needed to rescue them. */}
            {/* pb-4 at every width now. The safe-area floor this used to
                carry belonged to the full-bleed sheet, whose foot sat on
                the viewport edge and under the home indicator; the card is
                lifted 5.75rem clear of both, so the extra padding would
                only leave dead space under the last chip. */}
            <div className="border-border-subtle shrink-0 border-t pb-4">
              {explored && (
                <div className="flex items-center justify-between gap-2 px-4 pt-2.5">
                  <button
                    type="button"
                    onClick={goBack}
                    className={quietControl}
                  >
                    <ArrowLeft
                      className="size-3.5 rtl:-scale-x-100"
                      aria-hidden="true"
                    />
                    {t("controls.back")}
                  </button>
                  <button
                    type="button"
                    onClick={startOver}
                    className={quietControl}
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    {t("controls.startOver")}
                  </button>
                </div>
              )}

              {/* The suggested questions. The tree now caps every rail at
                  five chips, so the ceiling below is a safety net rather
                  than the daily case — it exists only so an unusually long
                  pair of Arabic chips wraps into a scroller instead of
                  eating the transcript. pt-2.5 inside it is the hover
                  lift's headroom at rest. */}
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={chipsKey}
                  initial={reduced ? false : { height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={
                    reduced
                      ? { opacity: 0, transition: { duration: 0 } }
                      : {
                          height: 0,
                          opacity: 0,
                          transition: { duration: 0.18, ease: EASE },
                        }
                  }
                  transition={{ duration: 0.26, ease: EASE }}
                  className="overflow-hidden"
                >
                  {chips.length > 0 && (
                    <div className="flex max-h-[8.5rem] flex-wrap gap-2 overflow-y-auto overscroll-contain px-4 pt-2.5 pb-1.5">
                      {chips.map((id, index) => (
                        <motion.button
                          key={id}
                          type="button"
                          onClick={() => choose(id)}
                          initial={reduced ? false : { opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.25,
                            ease: EASE,
                            /* five chips at most, so the cascade finishes
                               inside 0.2s — the cap is belt and braces */
                            delay: reduced
                              ? 0
                              : Math.min(0.3, 0.06 + index * 0.03),
                          }}
                          className={cn(chipShape, chipQuiet)}
                        >
                          {t(`tree.${id}.q`)}
                        </motion.button>
                      ))}
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>

              {/* The way out to a human — ALWAYS on screen, including while
                  the bot is thinking. Nothing in the tree can hide it, and
                  the rail never empties. One door, not two: WhatsApp is the
                  instant channel, and the email line below is the quiet
                  alternative for anyone who would rather write. */}
              <div className="flex flex-wrap gap-2 px-4 pt-1.5">
                <a
                  href={WHATSAPP_HREF}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("whatsapp.action")}
                  className={cn(chipShape, chipPrimary)}
                >
                  <WhatsAppGlyph className="size-3.5 shrink-0" />
                  {t("whatsapp.label")}
                </a>
              </div>

              <p className="text-muted-foreground mt-2.5 px-4 text-center text-xs">
                {t.rich("controls.email", {
                  email: company.email,
                  mail: (chunks) => (
                    <a
                      href={`mailto:${company.email}`}
                      className="hover:text-foreground underline underline-offset-2 transition-colors duration-200 motion-reduce:transition-none"
                    >
                      {chunks}
                    </a>
                  ),
                })}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

/**
 * The "thinking" beat before an answer — three dots breathing in sequence.
 * It now carries the whole wait on its own (1400-1800ms), which is why the
 * dots breathe rather than march: a travelling animation would count the
 * time down, a breathing one just says somebody is there. Rendered only
 * when motion is allowed; reduced-motion visitors get the answer at once.
 */
function TypingDots({ label }: { label: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: EASE }}
      className="bg-ice-veil self-start rounded-2xl rounded-es-md px-4 py-3"
    >
      <span className="sr-only">{label}</span>
      <span className="flex gap-1" aria-hidden="true">
        {[0, 1, 2].map((dot) => (
          <motion.span
            key={dot}
            className="bg-ice size-1.5 rounded-full"
            animate={{ opacity: [0.25, 1, 0.25] }}
            transition={{
              duration: 0.9,
              repeat: Infinity,
              delay: dot * 0.15,
              ease: "easeInOut",
            }}
          />
        ))}
      </span>
    </motion.div>
  )
}
