import { cn } from "@/lib/utils"

/**
 * Lucent's own mark — six kite diamonds radiating from an open centre, the
 * marketing site's logo redrawn here so the two products carry ONE identity. It
 * inherits `currentColor`, so it is the rail's quiet tone on a branded field and
 * the muted ink on a page, and it is never given a colour of its own.
 */
export const LucentMark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 100 100" fill="currentColor" aria-hidden className={className}>
    {[0, 60, 120, 180, 240, 300].map((angle) => (
      <polygon key={angle} points="50,4 59,26 50,42 41,26" transform={`rotate(${angle} 50 50)`} />
    ))}
  </svg>
)

/**
 * THE ONE LUCENT SIGNATURE the product is allowed (§6): small, quiet, and
 * BENEATH the office's own identity — never beside it and never above it. The
 * office's logo owns these screens; this says who built them.
 *
 * It is the existing "Powered by Lucent" link with the mark it always should
 * have had: same href, same string, same outward-only direction. Both are
 * passed in rather than read here, because this renders inside the onboarding
 * wizard too, which is a client component.
 */
export const LucentSignature = ({
  href,
  label,
  className,
}: {
  href: string
  label: string
  className?: string
}) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className={cn(
      "inline-flex items-center gap-2 rounded-md text-2xs transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-current focus-visible:outline-none motion-reduce:transition-none pointer-coarse:min-h-11",
      className
    )}
  >
    <LucentMark className="size-3.5 shrink-0" />
    {label}
  </a>
)
