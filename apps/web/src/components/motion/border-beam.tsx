"use client"

import React, { CSSProperties, useEffect, useRef } from "react"
import { motion } from "motion/react"

import { cn } from "@/lib/utils"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"

interface BorderBeamProps {
  lightWidth?: number
  duration?: number
  lightColor?: string
  borderWidth?: number
  className?: string
  [key: string]: unknown
}

/**
 * A single beam of light traveling the card's border (the founder chose
 * this exact mechanism for the SELECTED subscribe card): a radial glow
 * riding an offset-path traced around the element, masked so only the
 * border ring ever shows. Differences from the reference implementation it
 * came from: the light defaults to the brand's own lumen-white rather than
 * bare white (invisible on wool), there is no resting track border (the
 * glass edge underneath is the track), it never eats pointer events, and
 * under reduced motion it renders nothing - the still glass edge and glow
 * already mark the chosen card.
 */
export function BorderBeam({
  lightWidth = 200,
  duration = 7,
  lightColor = "color-mix(in oklab, var(--lumen) 70%, white)",
  borderWidth = 1.5,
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
            "--light-width": `${lightWidth}px`,
            width: "var(--light-width)",
            offsetPath: "var(--path)",
          } as CSSProperties
        }
        animate={{
          offsetDistance: ["0%", "100%"],
        }}
        transition={{
          duration: duration,
          repeat: Infinity,
          ease: "linear",
        }}
      />
    </div>
  )
}
