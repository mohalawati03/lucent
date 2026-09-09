import { cn } from "@/lib/utils"

/**
 * The funnel's quiet compass: three dots joined by hairlines — plan,
 * details, payment. Steps already walked keep their ice; the current one
 * carries the ink; what's ahead stays faint. Flex row + logical props, so
 * the same markup walks right-to-left under Arabic untouched.
 */
export function SubscribeSteps({
  current,
  labels,
}: {
  /** 1 = plan, 2 = details, 3 = payment/confirmation */
  current: 1 | 2 | 3
  labels: readonly [string, string, string]
}) {
  return (
    <ol className="flex items-center justify-center gap-3 sm:gap-4">
      {labels.map((label, index) => {
        const step = index + 1
        const done = step < current
        const active = step === current
        return (
          <li key={label} className="flex items-center gap-3 sm:gap-4">
            {index > 0 ? (
              <span
                aria-hidden="true"
                className={cn(
                  "h-px w-6 sm:w-10",
                  done || active ? "bg-ice-line" : "bg-border/60"
                )}
              />
            ) : null}
            <span
              className={cn(
                "flex items-center gap-2 text-xs sm:text-sm",
                active
                  ? "text-foreground font-medium"
                  : done
                    ? "text-muted-foreground"
                    : "text-muted-foreground"
              )}
              aria-current={active ? "step" : undefined}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 rounded-full",
                  /* the current step is a lit point — lumen with a breath
                     of the brand's glow; walked steps keep their ice */
                  active
                    ? "bg-lumen shadow-[0_0_10px_1px_var(--glow-1)]"
                    : done
                      ? "bg-ice/60"
                      : "bg-border"
                )}
              />
              {label}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
