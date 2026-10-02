"use client"

import * as Motion from "motion/react-m"

import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

import { DUR, EASE } from "@/lib/motion"

const presets = {
  fade: {
    hidden: { opacity: 0 },
    visible: { opacity: 1 },
  },
  rise: {
    hidden: { opacity: 0, y: 16 },
    visible: { opacity: 1, y: 0 },
  },
  // "light coming into focus" — reserved for headlines and the price figure
  lucent: {
    hidden: { opacity: 0, y: 12, filter: "blur(8px)" },
    visible: { opacity: 1, y: 0, filter: "blur(0px)" },
  },
} as const

export function Reveal({
  children,
  preset = "rise",
  delay = 0,
  className,
}: {
  children: React.ReactNode
  preset?: keyof typeof presets
  delay?: number
  className?: string
}) {
  const reduced = useReducedMotionSafe()
  const variants = reduced ? presets.fade : presets[preset]

  return (
    <Motion.div
      initial="hidden"
      whileInView="visible"
      variants={variants}
      viewport={{ once: true, margin: "-80px" }}
      transition={{
        duration: reduced ? 0.3 : DUR.reveal,
        delay: reduced ? 0 : delay,
        ease: EASE,
      }}
      className={className}
    >
      {children}
    </Motion.div>
  )
}

export { Reveal as FadeIn }
