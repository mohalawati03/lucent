import { Parallax } from "@/components/motion/parallax"
import { cn } from "@/lib/utils"

const widths = {
  default: "max-w-6xl",
  narrow: "max-w-3xl",
  prose: "max-w-prose",
} as const

/** The site-wide breath: every standard section drifts this many px slower
    than the scroll and settles. One knob — set to 0 to revert sitewide. */
const DRIFT = 12

/**
 * The one source of horizontal/vertical rhythm for every page section.
 * Outer element carries backgrounds (aurora washes, grain); the inner
 * container carries measure and padding — and a gentle scroll drift.
 * Pass drift={false} for sections with absolutely-positioned backdrop
 * layers (a transformed wrapper would re-anchor them).
 */
export function Section({
  id,
  width = "default",
  className,
  innerClassName,
  drift = true,
  children,
}: {
  id?: string
  width?: keyof typeof widths
  className?: string
  innerClassName?: string
  drift?: boolean
  children: React.ReactNode
}) {
  const inner = (
    <div
      className={cn(
        "mx-auto w-full px-4 py-10 sm:px-6 sm:py-32",
        widths[width],
        innerClassName
      )}
    >
      {children}
    </div>
  )

  return (
    <section id={id} className={cn("relative", className)}>
      {drift && DRIFT > 0 ? <Parallax y={DRIFT}>{inner}</Parallax> : inner}
    </section>
  )
}
