"use client"

import React, { CSSProperties, useEffect, useRef } from "react"
import * as Motion from "motion/react-m"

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
  lightWidth = 300,
  duration = 7,
  lightColor = "color-mix(in oklab, var(--lumen) 88%, white)",
  borderWidth = 1.5,
  expanded = false,
  className,
  ...props
}: BorderBeamProps) {
  const pathRef = useRef<HTMLDivElement>(null)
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
    /* UNMASKED wrapper: the ring mask lives one level down, because the
       chosen state's GLOW must bleed a few px beyond the border line and a
       mask on this root would clip it to nothing (the founder kept seeing
       "no full border" for exactly that reason - a 1.5px lit line with no
       bloom does not read as a covered border at arm's length). */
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
        "pointer-events-none absolute inset-0 z-0 h-full w-full rounded-[inherit]",
        className
      )}
      {...props}
    >
      <div
        className={cn(
          `absolute inset-0 rounded-[inherit]`,
          `after:absolute after:inset-[var(--border-width)] after:rounded-[inherit] after:content-['']`,
          /* border-transparent, deliberately: the mask needs the border's
             GEOMETRY to cut the ring, but the container's own border used to
             paint currentcolor - a dark line over the whole edge the moment
             the beam mounted (founder: "only the BLUE part, NOT ALL"). Now
             nothing shows except the light itself. */
          "border-[length:var(--border-width)] border-transparent ![mask-clip:padding-box,border-box]",
          "![mask-composite:intersect] [mask:linear-gradient(transparent,transparent),linear-gradient(red,red)]"
        )}
      >
        <Motion.div
          className="absolute inset-0 aspect-square bg-[radial-gradient(ellipse_at_center,var(--light-color),transparent,transparent)]"
          style={
            {
              "--light-color": lightColor,
              "--light-width": `${lightWidth}px`,
              width: "var(--light-width)",
              offsetPath: "var(--path)",
            } as CSSProperties
          }
          animate={{
            offsetDistance: ["0%", "100%"],
            /* once chosen, the RUNNER retires (founder: "the moving border
               should be gone" on select) - only the settled ring remains */
            opacity: expanded ? 0 : 1,
          }}
          transition={{
            offsetDistance: { duration, repeat: Infinity, ease: "linear" },
            opacity: { duration: 0.4, ease: EASE },
          }}
        />
        {/* the ring FILL: the beam's core light, full strength, at the
            beam's own thickness, around the whole border */}
        <Motion.div
          className="absolute inset-0 rounded-[inherit]"
          style={{ background: lightColor }}
          initial={false}
          animate={{ opacity: expanded ? 1 : 0 }}
          transition={{ duration: 0.6, ease: EASE }}
        />
      </div>
      {/* the ring's BLOOM, outside the mask: the light breathing a few px
          past the line so the chosen border reads COVERED, dialed back a
          step at the founder's word ("less shiny a little") */}
      <Motion.div
        className="absolute inset-0 rounded-[inherit]"
        style={{
          boxShadow: `0 0 0 1px color-mix(in oklab, ${lightColor} 80%, transparent), 0 0 8px 1px color-mix(in oklab, ${lightColor} 35%, transparent), inset 0 0 6px 0 color-mix(in oklab, ${lightColor} 22%, transparent)`,
        }}
        initial={false}
        animate={{ opacity: expanded ? 1 : 0 }}
        transition={{ duration: 0.6, ease: EASE }}
      />
    </div>
  )
}
