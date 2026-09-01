import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * Route-level skeletons for the heavy sections' loading.tsx files (§18).
 * Shape-matched to the real pages: the same max-w container, the PageHeader
 * geometry to the pixel (notes 54/68: "match paddings so nothing jumps"), and
 * tables whose rows sit where the arriving rows will sit. Everything is logical
 * properties and flex, so RTL mirrors for free, and every tone is a semantic
 * token, so both palettes are right.
 *
 * Motion: the pulse the existing dashboard band skeletons already use —
 * breathing, not traveling — desynchronized with negative delays so the rows
 * ripple gently instead of blinking as one block. The global reduced-motion
 * kill-switch freezes it entirely. aria-hidden throughout, matching the
 * dashboard skeleton precedent: the arriving page announces itself.
 */

/** Start each row mid-cycle so neighbours never pulse in lockstep. */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

export const PageHeaderSkeleton = ({
  withTitle = true,
  /* Default FALSE since note 58: collection pages no longer render a context
     line at all (CollectionPage accepts and ignores `description`), so a
     skeleton drawing one would hand every list a bar the arriving header
     deletes — the exact jump this component exists to prevent. The pages that
     kept their description (profile, the reports hub — non-obvious info) pass
     `withDescription` explicitly. */
  withDescription = false,
  withAction = true,
}: {
  /**
   * False on a collection page, whose <h1> is `titleHidden` because the chrome
   * is already printing the section's name above it (shared/page-header.tsx).
   * A skeleton that draws a title bar the arriving page has no room for is the
   * layout shift a skeleton exists to prevent.
   */
  withTitle?: boolean
  withDescription?: boolean
  withAction?: boolean
}) => (
  /* PageHeader's own geometry, measure for measure (notes 54/68): gap-3 then
     pb-4, the titleHidden band held at min-h-11, a 44px action pill, and each
     grey bar seated inside a box the height of the text line it stands for —
     so the header neither grows nor drops when the real one lands. */
  <header className="flex flex-col gap-3 pb-4" aria-hidden>
    <div
      className={cn(
        "flex flex-wrap justify-between gap-3",
        withTitle ? "items-start" : "items-center"
      )}
    >
      <div className={cn("min-w-0", !withTitle && "flex min-h-11 items-center")}>
        {withTitle && (
          <div className="flex h-7 items-center">
            <Skeleton className="h-5 w-40" />
          </div>
        )}
        {withDescription && (
          <div className={cn("flex h-5 items-center", withTitle && "mt-1")}>
            <Skeleton className="h-4 w-64 max-w-full" />
          </div>
        )}
      </div>
      {withAction && <Skeleton className="h-11 w-32 rounded-pill" />}
    </div>
    {/* The rule is real, not a grey bar: it is the page's signature, drawn by
        every PageHeader, and it is not loading — keeping it lit through the
        swap is what makes the header feel continuous. */}
    <hr className="ledger-rule" />
  </header>
)

/**
 * A list page mid-load: header, a hint of the filter row, and a table whose
 * first column is the widest (the name column every section leads with).
 */
export const TablePageSkeleton = ({
  columns = 5,
  rows = 8,
  withFilters = false,
}: {
  columns?: number
  rows?: number
  withFilters?: boolean
}) => (
  <div className="mx-auto w-full max-w-6xl">
    <PageHeaderSkeleton />
    {withFilters && (
      /* The REAL toolbar's shapes (founder note 36: match the bands): the
         search pill at the control skin's h-11, then the inline-end cluster —
         funnel and sort as 44px icon pills, the view switcher as the wider
         h-11 pill — exactly where filter-bar.tsx seats them. Grey h-8 blocks
         here were the "close but not there yet" the founder named: the real
         controls landed 12px taller and pill-round, and the row visibly
         re-set itself. */
      <div className="flex flex-wrap items-center gap-2 pb-4" aria-hidden>
        <Skeleton className="h-11 w-64 max-w-full rounded-pill" />
        <div className="ms-auto flex items-center gap-2">
          <Skeleton className="size-11 rounded-pill" />
          <Skeleton className="size-11 rounded-pill" />
          <Skeleton className="h-11 w-40 rounded-pill" />
        </div>
      </div>
    )}
    <div
      className="overflow-hidden rounded-card bg-card px-3 py-4"
      aria-hidden
    >
      <div className="flex items-center gap-6 border-b border-hairline px-3 py-2.5">
        {Array.from({ length: columns }, (_, cell) => (
          <Skeleton
            key={cell}
            className={cell === 0 ? "h-3 flex-2" : "h-3 flex-1"}
          />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div
          key={row}
          className="flex items-center gap-6 border-b border-hairline px-3 py-2.5 last:border-0"
        >
          {Array.from({ length: columns }, (_, cell) => (
            <Skeleton
              key={cell}
              style={stagger(row)}
              className={cell === 0 ? "h-4 flex-2" : "h-4 flex-1"}
            />
          ))}
        </div>
      ))}
    </div>
  </div>
)

/** A picker-style card grid mid-load, at the reports hub's real card
 *  geometry (note 36): p-5 planes with gap-2, the size-10 icon CIRCLE, a
 *  text-lg title seated in its 28px line box, and two text-sm body bars. */
export const CardGridSkeleton = ({ cards = 6 }: { cards?: number }) => (
  <div className="mx-auto w-full max-w-5xl">
    <PageHeaderSkeleton withAction={false} />
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
      {Array.from({ length: cards }, (_, card) => (
        <div
          key={card}
          className="flex flex-col gap-2 rounded-card bg-card p-5"
        >
          <Skeleton style={stagger(card)} className="size-10 rounded-circle" />
          <div className="flex h-7 items-center">
            <Skeleton style={stagger(card)} className="h-4 w-28" />
          </div>
          <div className="flex flex-col gap-1">
            <Skeleton style={stagger(card)} className="h-3.5 w-full" />
            <Skeleton style={stagger(card)} className="h-3.5 w-3/4" />
          </div>
        </div>
      ))}
    </div>
  </div>
)

/**
 * The settings tab strip mid-load — the nav's own geometry (settings-tabs.tsx:
 * mb-8 under the strip, py-0.5 on the rail, px-3.5 py-2 text-sm tab boxes —
 * 36px, growing for a coarse pointer), so the strip neither jumps nor
 * thickens when the real tabs land. There is NO grey border rail to draw:
 * note 46 re-cut the tabs to ink text with a per-tab underline, so the only
 * line the real strip ever paints belongs to the selected tab — and which tab
 * that is is exactly what a skeleton does not know. Only the labels pulse.
 */
export const SettingsTabsSkeleton = ({ tabs = 5 }: { tabs?: number }) => (
  <nav
    aria-hidden
    className="mb-8 flex gap-1 overflow-x-auto overscroll-x-contain whitespace-nowrap py-0.5 lg:flex-wrap lg:justify-center lg:overflow-x-visible lg:whitespace-normal"
  >
    {Array.from({ length: tabs }, (_, tab) => (
      <div
        key={tab}
        className="flex h-9 shrink-0 items-center px-3.5 pointer-coarse:h-10"
      >
        <Skeleton style={stagger(tab)} className="h-4 w-16" />
      </div>
    ))}
  </nav>
)

/**
 * A settings surface mid-load: the card stack every tab resolves into — a form
 * card of label-over-field rows, then a shorter companion card — built from the
 * REAL Card at the settings pages' own p-6 spacing, so the planes, the shadow
 * and the rhythm are already right while the fields pulse. Neutral by intent:
 * one boundary stands in for nine differently-furnished tabs, and a shape that
 * guessed one tab's furniture would lie to the other eight.
 */
export const SettingsCardsSkeleton = () => (
  <div className="flex flex-col gap-6" aria-hidden>
    <Card className="[--card-spacing:--spacing(6)]">
      <CardHeader>
        <Skeleton className="h-4 w-36" />
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex flex-col gap-2">
            <Skeleton style={stagger(row)} className="h-4 w-28" />
            <Skeleton style={stagger(row)} className="h-11 w-full max-w-sm" />
          </div>
        ))}
      </CardContent>
    </Card>
    <Card className="[--card-spacing:--spacing(6)]">
      <CardHeader>
        <Skeleton className="h-4 w-32" />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Skeleton className="h-4 w-full max-w-md" />
        <Skeleton className="h-4 w-3/4 max-w-sm" />
      </CardContent>
    </Card>
  </div>
)

/**
 * A §8.9 report page mid-load, in ReportPage's own order: header, filter bar,
 * meta line, the key-figure planes, then the dense table.
 *
 * The NAME and the DESCRIPTION are real, passed by each report's loading.tsx
 * from the hub messages: the reader just clicked a card carrying both, and a
 * grey bar where a known title belongs would un-answer a question the page had
 * already answered. They render in PageHeader's exact type and rhythm (heading
 * xl, pt-1 description, the ledger rule) so the real header replaces this one
 * without a shiver. Everything below the rule pulses: two export pills at the
 * sm button's 36px, the filter controls, four key-figure planes at the
 * overview's p-5, and the rows.
 */
export const ReportTableSkeleton = ({
  title,
  description,
  columns = 6,
  rows = 10,
}: {
  title: string
  description: string
  columns?: number
  rows?: number
}) => (
  <div className="mx-auto w-full max-w-7xl">
    <header className="flex flex-col gap-3 pb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="heading break-words text-xl">{title}</h1>
          <p className="pt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-wrap gap-3" aria-hidden>
          <Skeleton className="h-9 w-28 rounded-pill" />
          <Skeleton className="h-9 w-28 rounded-pill" />
        </div>
      </div>
      <hr className="ledger-rule" />
    </header>

    <div className="flex flex-col gap-3" aria-hidden>
      {/* The filter row is a CHIP row now (report-filters.tsx → FilterChipRow):
          h-7 rounded-full chips, not the h-8 select rectangles this skeleton
          used to promise — note 36's "match the bands". */}
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-7 w-36 rounded-full" />
        <Skeleton className="h-7 w-32 rounded-full" />
        <Skeleton className="h-7 w-32 rounded-full" />
      </div>
      {/* the meta line: one line of text-sm, seated at its own height */}
      <div className="flex h-5 items-center">
        <Skeleton className="h-4 w-56" />
      </div>

      <div className="flex flex-col gap-6">
        {/* the key figures: ReportView's borderless planes, label over figure */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, tile) => (
            <div
              key={tile}
              className="flex min-w-0 flex-col rounded-card bg-card p-5"
            >
              <div className="flex h-4 items-center">
                <Skeleton style={stagger(tile)} className="h-3 w-24" />
              </div>
              <div className="mt-1 flex h-8 items-center">
                <Skeleton style={stagger(tile)} className="h-6 w-28 max-w-full" />
              </div>
            </div>
          ))}
        </div>

        {/* the dense table on its plane; first column widest, as every report
            leads with the name or the number */}
        <div className="overflow-hidden rounded-card bg-card px-3 py-4">
          <div className="flex items-center gap-6 border-b border-hairline px-3 py-2.5">
            {Array.from({ length: columns }, (_, cell) => (
              <Skeleton
                key={cell}
                className={cn("h-3 opacity-70", cell === 0 ? "flex-2" : "flex-1")}
              />
            ))}
          </div>
          {Array.from({ length: rows }, (_, row) => (
            <div
              key={row}
              className="flex items-center gap-6 border-b border-hairline px-3 py-2.5 last:border-0"
            >
              {Array.from({ length: columns }, (_, cell) => (
                <Skeleton
                  key={cell}
                  style={stagger(row)}
                  className={cn("h-4", cell === 0 ? "flex-2" : "flex-1")}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
)
