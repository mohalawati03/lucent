"use client"

import { UsersRound } from "lucide-react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { EASE, VIEWPORT } from "@/lib/motion"
import { cn } from "@/lib/utils"

/**
 * The office's group chat, reenacted — the strongest picture of "runs on
 * memory" is the place the memory actually lives. Four messages arrive the
 * way they do in life: staggered, quick, and never resolved. The last one is
 * the section's whole argument, so it lands last and reads urgent.
 *
 * A GENERIC messenger, deliberately: grey bubbles, no brand, no real app's
 * chrome — the point is the habit, not any product. Bubbles alternate sides
 * with `self-start/end` (logical), so Arabic mirrors correctly for free.
 */
export function ProblemChat({
  title,
  messages,
}: {
  title: string
  messages: { text: string; out?: boolean; urgent?: boolean }[]
}) {
  const reduced = useReducedMotionSafe()

  return (
    <div className="glass rounded-2xl p-5" aria-hidden="true">
      <div className="border-ice-line/60 flex items-center gap-2.5 border-b pb-3">
        <span className="bg-ice-veil text-ice flex size-8 items-center justify-center rounded-full">
          <UsersRound className="size-4" aria-hidden="true" />
        </span>
        <span className="text-sm font-medium">{title}</span>
      </div>
      <div className="mt-4 flex flex-col gap-2.5">
        {messages.map((message, index) => (
          <Motion.span
            key={index}
            initial={reduced ? false : { opacity: 0, y: 10, scale: 0.96 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={VIEWPORT}
            transition={{ duration: 0.4, delay: 0.5 + index * 0.55, ease: EASE }}
            className={cn(
              "max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
              message.out
                ? "bg-rime text-rime-foreground self-end rounded-ee-md"
                : "bg-ice-veil self-start rounded-es-md",
              message.urgent && "bg-destructive/12 text-destructive font-medium"
            )}
          >
            {message.text}
          </Motion.span>
        ))}
      </div>
    </div>
  )
}
