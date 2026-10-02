"use client"

import * as React from "react"
import { Lock } from "lucide-react"
import { AnimatePresence } from "motion/react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { cn } from "@/lib/utils"

const EASE = [0.16, 1, 0.3, 1] as const

/* "Arabic and English as equals" — the two scripts trade places. */
function LanguageDemo() {
  const reduced = useReducedMotionSafe()
  const [latin, setLatin] = React.useState(true)

  React.useEffect(() => {
    if (reduced) return
    const id = window.setInterval(() => setLatin((v) => !v), 2600)
    return () => window.clearInterval(id)
  }, [reduced])

  return (
    <div className="flex h-16 items-center justify-center">
      <AnimatePresence mode="wait" initial={false}>
        <Motion.span
          key={latin ? "latin" : "arabic"}
          initial={{ opacity: 0, y: 10, filter: "blur(6px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -10, filter: "blur(6px)" }}
          transition={{ duration: 0.5, ease: EASE }}
          className="font-heading text-lumen text-4xl font-light"
        >
          {latin ? "Aa" : "أب"}
        </Motion.span>
      </AnimatePresence>
    </div>
  )
}

/* "Your data, owned by you" — three locks close, one by one. */
function OwnershipDemo() {
  const reduced = useReducedMotionSafe()
  const [lit, setLit] = React.useState(0)

  React.useEffect(() => {
    if (reduced) return
    const id = window.setInterval(() => setLit((v) => (v >= 3 ? 0 : v + 1)), 850)
    return () => window.clearInterval(id)
  }, [reduced])

  const shown = reduced ? 3 : lit

  return (
    <div className="flex h-16 items-center justify-center gap-2.5">
      {[0, 1, 2].map((i) => (
        <Motion.span
          key={i}
          animate={{ scale: shown > i ? 1.08 : 1 }}
          transition={{ duration: 0.3, ease: EASE }}
          className={cn(
            "flex size-9 items-center justify-center rounded-lg transition-colors duration-300",
            shown > i
              ? "bg-ice-veil text-ice"
              : /* the SAME light, unlit (founder, after two greys read as
                   grey-brown beside the glass): the resting chip is the lit
                   chip's own tokens at a whisper, so selection reads as one
                   lamp warming up rather than two different materials. */
                "bg-ice-veil/35 text-ice/35"
          )}
        >
          <Lock className="size-4" aria-hidden="true" />
        </Motion.span>
      ))}
    </div>
  )
}

/* "Designed to last decades" — the structure rearranges, nothing is lost. */
const LAYOUTS = ["grid-cols-2", "grid-cols-3", "grid-cols-1"] as const

function LastingDemo() {
  const reduced = useReducedMotionSafe()
  const [layout, setLayout] = React.useState(0)

  React.useEffect(() => {
    if (reduced) return
    const id = window.setInterval(() => setLayout((v) => (v + 1) % LAYOUTS.length), 2600)
    return () => window.clearInterval(id)
  }, [reduced])

  return (
    <div className="flex h-16 items-center justify-center">
      <Motion.div
        layout
        className={cn("grid w-full max-w-[8.5rem] gap-1.5", LAYOUTS[reduced ? 0 : layout])}
      >
        {[0, 1, 2].map((i) => (
          <Motion.div
            key={i}
            layout
            transition={{ duration: 0.55, ease: EASE }}
            className="bg-ice-veil h-4 rounded-md"
          />
        ))}
      </Motion.div>
    </div>
  )
}

const DEMOS = {
  language: LanguageDemo,
  ownership: OwnershipDemo,
  lasting: LastingDemo,
} as const

export type CredoDemoKind = keyof typeof DEMOS

/** The living vignette at the top of each credo tile. */
export function CredoDemo({ kind }: { kind: CredoDemoKind }) {
  const Demo = DEMOS[kind]
  return (
    <div aria-hidden="true" className="w-full">
      <Demo />
    </div>
  )
}
