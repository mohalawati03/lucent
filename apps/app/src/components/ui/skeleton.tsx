import { cn } from "@/lib/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      // Not plain --muted (Phase 5): a flat grey box read as unfinished UI.
      // Half the org's brand wash mixed into the muted grey keeps every
      // placeholder quietly on-brand in both themes — same tokens, no new one.
      className={cn(
        "animate-pulse rounded-md bg-[color-mix(in_oklab,var(--brand-wash)_50%,var(--muted))]",
        className
      )}
      {...props}
    />
  )
}

export { Skeleton }
