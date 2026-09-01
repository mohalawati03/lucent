import { cn } from "@/lib/utils"

/**
 * The Lucent mark: six kite-shaped diamonds radiating from an open center.
 * Drawn with rotational symmetry so it stays pixel-perfect at any size and
 * inherits `currentColor`, working on both light and dark surfaces.
 */
export function LucentMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      {[0, 60, 120, 180, 240, 300].map((angle) => (
        <polygon
          key={angle}
          points="50,4 59,26 50,42 41,26"
          transform={`rotate(${angle} 50 50)`}
        />
      ))}
    </svg>
  )
}

export function LucentWordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "font-heading text-sm font-medium uppercase tracking-[0.35em]",
        className
      )}
    >
      Lucent
    </span>
  )
}

export function LucentLogo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LucentMark className="animate-breathe size-6" />
      <LucentWordmark />
    </span>
  )
}
