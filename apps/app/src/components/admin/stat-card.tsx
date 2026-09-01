import { cn } from "@/lib/utils"

/**
 * One figure in the §11 metrics dashboard. Presentational: the page formats
 * every string (money through lib/format.ts). `headline` gives the units number
 * — the one Lucent grows on — its larger frame so it reads first.
 */
export const StatCard = ({
  label,
  value,
  hint,
  headline = false,
}: {
  label: string
  value: string
  hint?: string
  headline?: boolean
}) => (
  <div
    className={cn(
      "flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3.5",
      headline && "sm:col-span-2"
    )}
  >
    <span className="label-caps text-muted-foreground">{label}</span>
    <span
      className={cn(
        "numeric heading tabular-nums text-foreground",
        headline ? "text-4xl" : "text-2xl"
      )}
    >
      {value}
    </span>
    {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
  </div>
)
