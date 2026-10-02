"use client"

import * as React from "react"
import { useScroll, useSpring, useTransform, type MotionValue } from "motion/react"
import * as Motion from "motion/react-m"
import { useTranslations } from "next-intl"

import { Reveal } from "@/components/motion/reveal"
import { ServerGlobe } from "@/components/motion/server-globe"
import { Section } from "@/components/shared/section"
import { useReducedMotionSafe } from "@/lib/use-reduced-motion-safe"
import { SPRING_SCRUB } from "@/lib/motion"

/* Each word owns a slice of the scroll progress and inks in over it. */
function Word({
  progress,
  index,
  total,
  children,
}: {
  progress: MotionValue<number>
  index: number
  total: number
  children: string
}) {
  const start = (index / total) * 0.75
  const opacity = useTransform(progress, [start, start + 0.25], [0.16, 1])

  return (
    <>
      <Motion.span style={{ opacity }}>{children}</Motion.span>{" "}
    </>
  )
}

/**
 * The network statement — a single sentence whose words fill with ink one
 * after another as the visitor scrolls toward it (and drain scrolling
 * back). Scroll is the reading; words brighten in reading order, so RTL
 * inks right-to-left for free.
 */
const subscribeNever = () => () => {}

export function PropertyCreed() {
  const t = useTranslations("property.creed")
  const ref = React.useRef<HTMLParagraphElement>(null)
  const reduced = useReducedMotionSafe()
  /* SSR/no-JS ships the plain sentence at full ink; the scrubbed word
     spans (which start dim) take over only after hydration */
  const mounted = React.useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false
  )

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 95%", "center 58%"],
  })
  const progress = useSpring(scrollYProgress, SPRING_SCRUB)

  const words = t("statement").split(" ")

  return (
    <Section>
      <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
        {/* the words — inking in as the visitor arrives */}
        <div>
          <Reveal>
            <p className="text-eyebrow text-lumen">{t("eyebrow")}</p>
            <hr className="rule-shimmer mt-4 w-16" aria-hidden="true" />
          </Reveal>

          <p ref={ref} className="text-h2 mt-8 leading-snug text-balance">
            {!mounted || reduced
              ? t("statement")
              : words.map((word, index) => (
                  <Word key={index} progress={progress} index={index} total={words.length}>
                    {word}
                  </Word>
                ))}
          </p>

          <Reveal>
            <p className="text-muted-foreground mt-6 max-w-xl leading-relaxed">
              {t("body")}
            </p>
            {/* /70 measured 3.28:1 on Frost — under the 4.5 gate. Raised along its
                own hue (Ice, alpha only) to 5.10:1; still a step quieter than
                the paragraph above it. */}
            <p className="text-muted-foreground mt-6 text-sm">{t("note")}</p>
          </Reveal>
        </div>

        {/* the network — every region pulsing, one line traveling it.
            min-w-0: a grid item's min-width:auto would let the canvas's
            fixed pixel width blow the column (and the page) out sideways
            on narrow screens. */}
        <Reveal className="min-w-0">
          <ServerGlobe />
        </Reveal>
      </div>
    </Section>
  )
}
