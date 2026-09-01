/**
 * Motion standards for the whole site. Reveals move on y/scale only —
 * vertical motion is direction-neutral, so ltr and rtl are identical
 * by construction. Cap cumulative stagger delay at 0.6s.
 */
export const EASE = [0.22, 1, 0.36, 1] as const

export const DUR = {
  micro: 0.18,
  reveal: 0.55,
  section: 0.7,
  hero: 1.1,
} as const

export const STAGGER = 0.07

/** Card grids stagger slightly tighter than text. */
export const STAGGER_CARD = 0.05

/** Max cumulative stagger delay — items past it land together. */
export const STAGGER_CAP = 0.35

/** Silk lag for every scroll-linked value. */
export const SPRING_SCRUB = { stiffness: 90, damping: 24, mass: 0.5 } as const

export const VIEWPORT = { once: true, margin: "-80px" } as const
