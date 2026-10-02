"use client"

import * as React from "react"
import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

import { DUR, EASE, STAGGER_CAP, VIEWPORT } from "@/lib/motion"

/**
 * Word-level "light coming into focus" for below-the-fold statements.
 * WORD-level only, never letters — Arabic ligatures forbid glyph splitting.
 * Words animate in DOM order (y/blur only), so RTL wrapping stays native.
 * Trailing joiner is a non-breaking space: a plain trailing space inside an
 * inline-block is stripped at line ends and words would run together.
 * Budget: at most one per section.
 */
export function TextBlurReveal({
  text,
  as: Tag = "h2",
  stagger = 0.05,
  className,
}: {
  text: string
  as?: "h1" | "h2" | "p"
  stagger?: number
  className?: string
}) {
  const reduced = useReducedMotionSafe()
  /* The blur is a real filter pass, and will-change: filter holds a promoted
     layer open for as long as it is set. Both are worth it for the second the
     words are focusing and worth nothing afterwards, so the last word to land
     retires them for the whole block. VIEWPORT is once:true, so this never
     needs to come back. */
  const [settled, setSettled] = React.useState(false)

  if (reduced) return <Tag className={className}>{text}</Tag>

  const words = text.split(" ")

  return (
    <Tag className={className} aria-label={text}>
      {words.map((word, index) => (
        <Motion.span
          key={index}
          aria-hidden="true"
          className="inline-block"
          style={settled ? { filter: "none", willChange: "auto" } : { willChange: "filter" }}
          initial={{ opacity: 0, y: 10, filter: "blur(8px)" }}
          whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          viewport={VIEWPORT}
          transition={{
            duration: DUR.reveal,
            delay: Math.min(index * stagger, STAGGER_CAP),
            ease: EASE,
          }}
          onAnimationComplete={
            index === words.length - 1 ? () => setSettled(true) : undefined
          }
        >
          {word}
          {index < words.length - 1 ? " " : ""}
        </Motion.span>
      ))}
    </Tag>
  )
}
