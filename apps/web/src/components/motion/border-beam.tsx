"use client"

import React, { CSSProperties, useEffect, useRef, useState } from "react"
import { motion } from "motion/react"

import { cn } from "@/lib/utils"
import { EASE } from "@/lib/motion"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

interface BorderBeamProps {
  lightWidth?: number
  duration?: number
  lightColor?: string
  borderWidth?: number
  /** When true, the traveling light swells until the WHOLE border is lit —
   *  the chosen state, expanding from wherever the beam happens to be. */
  expanded?: boolean
  className?: string
  [key: string]: unknown
}

/**
 * The founder's border light, worn two ways by the subscribe cards: on
 * HOVER a beam of lumen-white travels the card's edge; on SELECTION the
 * same light expands from wherever it is until the whole border glows -
 * the mounted instance persists across the hover-to-click moment, so the
 * growth genuinely starts where the beam was. Differences from the
 * reference implementation: brand light instead of bare white (invisible
 * on wool), no second resting border (the glass edge is the track), no
 * pointer events, and under reduced motion nothing renders at all - the
 * still edge and glow already mark the chosen card.
 */
export function BorderBeam({
  lightWidth = 200,
  duration = 7,
  lightColor = "color-mix(in oklab, var(--lumen) 70%, white)",
  borderWidth = 1.5,
  expanded = false,
  className,
  ...props
}: BorderBeamProps) {
  const pathRef = useRef<HTMLDivElement>(null)
  const [perimeter, setPerimeter] = useState(0)
  const reduced = useReducedMotionSafe()

  useEffect(() => {
    if (reduced) return
    const updatePath = () => {
      if (pathRef.current) {
        const div = pathRef.current
        div.style.setProperty(
          "--path",
          `path("M 0 0 H ${div.offsetWidth} V ${div.offsetHeight} H 0 V 0")`
        )
        setPerimeter(2 * (div.offsetWidth + div.offsetHeight))
      }
    }
    updatePath()
    window.addEventListener("resize", updatePath)
    return () => {
      window.removeEventListener("resize", updatePath)
    }
  }, [reduced])

  if (reduced) return null

  return (
    <div
      style={
        {
          "--duration": duration,
          "--border-width": `${borderWidth}px`,
        } as CSSProperties
      }
      ref={pathRef}
      aria-hidden="true"
      className={cn(
        `pointer-events-none absolute inset-0 z-0 h-full w-full rounded-[inherit]`,
        `after:absolute after:inset-[var(--border-width)] after:rounded-[inherit] after:content-['']`,
        "border-[length:var(--border-width)] ![mask-clip:padding-box,border-box]",
        "![mask-composite:intersect] [mask:linear-gradient(transparent,transparent),linear-gradient(red,red)]",
        className
      )}
      {...props}
    >
      <motion.div
        className="absolute inset-0 aspect-square bg-[radial-gradient(ellipse_at_center,var(--light-color),transparent,transparent)]"
        style={
          {
            "--light-color": lightColor,
            offsetPath: "var(--path)",
          } as CSSProperties
        }
        animate={{
          offsetDistance: ["0%", "100%"],
          /* the swell: wide enough that the radial's bright core reaches
             every point of the ring at once */
          width: expanded ? Math.max(perimeter * 1.5, 1200) : lightWidth,
        }}
        transition={{
          offsetDistance: { duration, repeat: Infinity, ease: "linear" },
          width: { duration: 0.7, ease: EASE },
        }}
      />
      {/* the settled full ring: a steady band of the same light fading in
          under the swelling beam, so the lit border holds perfectly even
          once the expansion lands */}
      <motion.div
        className="absolute inset-0 rounded-[inherit]"
        style={{ background: "var(--light-color)", "--light-color": lightColor } as CSSProperties}
        initial={false}
        animate={{ opacity: expanded ? 1 : 0 }}
        transition={{ duration: 0.7, ease: EASE, delay: expanded ? 0.15 : 0 }}
      />
    </div>
  )
}
