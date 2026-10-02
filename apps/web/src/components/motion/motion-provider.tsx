"use client"

import { LazyMotion, MotionConfig } from "motion/react"

/* The animation engine arrives after the page has painted. Every animated
   element on the site is a lightweight <Motion.*> (motion/react-m) that
   renders its first frame from the server HTML; the features that drive it —
   springs, gestures, layout — load here, asynchronously, instead of riding in
   the JavaScript a phone has to run before it can show anything (the Oct 2026
   spec's mobile Lighthouse target). Nothing animates differently: it starts a
   moment later, after the first paint rather than before it. */
const loadFeatures = () => import("./motion-features").then((module) => module.default)

export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={loadFeatures}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  )
}
