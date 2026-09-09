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
        /* border-transparent, deliberately: the mask needs the border's
           GEOMETRY to cut the ring, but the container's own border used to
           paint currentcolor - a dark line over the whole edge the moment
           the beam mounted (founder: "only the BLUE part, NOT ALL"). Now
           nothing shows except the light itself. */
        "border-[length:var(--border-width)] border-transparent ![mask-clip:padding-box,border-box]",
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
          /* THE EXPANSION IS THE LIGHT ITSELF (founder: "make that blue
             light expand to the border"): the radial grows until its blue
             reaches around the whole ring - brightest where the light was,
             softening with distance, no flat ring painted over it. */
          width: expanded ? Math.max(perimeter * 2.2, 2200) : lightWidth,
        }}
        transition={{
          offsetDistance: { duration, repeat: Infinity, ease: "linear" },
          width: { duration: 0.9, ease: EASE },
        }}
      />
    </div>
  )
}
