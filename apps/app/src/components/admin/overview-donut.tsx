import { Donut, type DonutSlice } from "@/components/property/dashboard/analytics/donut"

/**
 * A titled donut card for the command centre overview, wrapping the property
 * dashboard's server-rendered ring (analytics/donut.tsx) so BOTH surfaces spend
 * the same marks. The founder asked for visuals that are ALWAYS there — the bare
 * kit returns null when every slice is zero, and on a command centre whose only
 * workspace is the excluded demo that means the ring simply vanishes. So this
 * wrapper draws the ring when there is something to show and a quiet EMPTY RING —
 * a full neutral track with a centred zero and a one-line caption — when there is
 * not. It never renders nothing.
 *
 * The ring is not a new chart: the populated case is the house Donut untouched,
 * and the empty case is one stroked circle at the same R/stroke the Donut draws
 * its arcs on (R 46, stroke 18 in a 120-box), so the two states are the same
 * size and sit on the same baseline. The track wears the runtime --muted token
 * (never --color-*, which does not reach the browser), so it re-mixes for night
 * with the rest of the surface. Under RTL the ring is not mirrored — a clock
 * face reads the same in both languages, exactly as the kit documents — and the
 * caption beneath carries the reading order.
 */
export const OverviewDonut = ({
  title,
  slices,
  total,
  totalExact,
  totalUnit,
  totalLabel,
  summaryLabel,
  emptyCenter,
  emptyAria,
  emptyCaption,
}: {
  title: string
  /** The full slice set INCLUDING zero-value entries; the populated ring drops
   *  the zeros itself (a zero-width arc is a lie), the legend keeps them off by
   *  construction, and the total below still sums them all. */
  slices: DonutSlice[]
  total: string
  totalExact: string
  totalUnit: string
  totalLabel: string
  summaryLabel: string
  /** The centred figure of the empty ring — a localised zero. */
  emptyCenter: string
  /** The one line a screen reader hears in place of the empty ring. */
  emptyAria: string
  /** The caption under the empty ring: where these figures will come from. */
  emptyCaption: string
}) => {
  const sum = slices.reduce((acc, slice) => acc + slice.value, 0)

  return (
    <div className="flex flex-col gap-3">
      <h2 className="heading text-sm">{title}</h2>
      <div className="rounded-lg border border-border bg-card px-4 py-4">
        {sum > 0 ? (
          <Donut
            slices={slices.filter((slice) => slice.value > 0)}
            total={total}
            totalUnit={totalUnit}
            totalExact={totalExact}
            totalLabel={totalLabel}
            summaryLabel={summaryLabel}
          />
        ) : (
          <div className="flex flex-col items-center gap-3 py-2">
            <div className="relative size-34 shrink-0">
              <svg
                viewBox="0 0 120 120"
                className="size-full"
                role="img"
                aria-label={emptyAria}
              >
                {/* One full ring in the surface's quiet band — the same R and
                    stroke width the Donut lays its arcs on, so the empty state
                    is the very ring, unfilled. */}
                <circle
                  cx="60"
                  cy="60"
                  r="46"
                  fill="none"
                  stroke="var(--muted)"
                  strokeWidth="18"
                />
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                <p className="numeric text-lg leading-tight font-semibold text-foreground tabular-nums">
                  {emptyCenter}
                </p>
                <p className="numeric text-2xs text-tertiary-foreground">
                  {totalUnit}
                </p>
              </div>
            </div>
            <p className="max-w-prose text-center text-xs text-muted-foreground">
              {emptyCaption}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
