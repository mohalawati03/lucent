/**
 * Per-band skeletons (§8.1, §13): the needs-attention card renders while the
 * charts are still loading, so each band streams behind its own Suspense
 * boundary with a skeleton of roughly its own shape. Motion is near zero (§12);
 * the faint pulse is the only movement and it stops entirely under
 * prefers-reduced-motion (globals.css).
 *
 * These three names are also the route-level fallback's vocabulary
 * (app/(workspace)/(staff)/loading.tsx), so they keep their names while their
 * shapes follow the redesign: white cards on the warm canvas, 27px radius, no
 * borders.
 */

const Block = ({ className }: { className?: string }) => (
  <div className={`rounded bg-muted ${className ?? ""}`} />
)

const Panel = ({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) => (
  <div
    className={`flex animate-pulse flex-col gap-4.5 rounded-card bg-card p-6 ${
      className ?? ""
    }`}
  >
    {children}
  </div>
)

/** The three-card stat row. */
export const KpiStripSkeleton = () => (
  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-hidden>
    {[0, 1, 2].map((i) => (
      <div key={i} className="flex animate-pulse flex-col gap-4.5 rounded-card bg-card p-7">
        <div className="flex items-center gap-4">
          <Block className="size-12 shrink-0 rounded-full" />
          <Block className="h-4 w-32" />
        </div>
        {/* Figure over comparison, the shape the card settles into. */}
        <div className="flex flex-col gap-2">
          <Block className="h-9 w-40 max-w-full" />
          <Block className="h-4 w-52 max-w-full" />
        </div>
      </div>
    ))}
  </div>
)

/** The needs-attention card. */
export const QueueSkeleton = () => (
  <Panel className="min-w-0">
    <Block className="h-5 w-40" />
    {[0, 1, 2, 3].map((i) => (
      <div key={i} className="flex items-center gap-5">
        <Block className="size-11 shrink-0 rounded-full" />
        <div className="flex grow flex-col gap-2">
          <Block className="h-4 w-56 max-w-full" />
          <Block className="h-3 w-20" />
        </div>
        <Block className="h-5 w-24 shrink-0" />
      </div>
    ))}
  </Panel>
)

/** Any other card-shaped band on the page. */
export const BandSkeleton = ({ className }: { className?: string }) => (
  <Panel className={className}>
    <Block className="h-5 w-40" />
    <Block className="h-44 w-full" />
  </Panel>
)
