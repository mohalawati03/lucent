import { useTranslations } from "next-intl"

import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * One organisation mid-load (note 68): the admin nav with its real labels
 * (organisations stays the active tab — this page lives under it), the back
 * line, then the record's own order — name-and-status header beside its two
 * action pills, the metric tile grid, the workspace block, the invoices
 * table. The name, every figure and the section headings scoped to this org
 * pulse; the nav does not, because it is known. Bordered planes are the
 * backbone shell's own dress (§11), echoed deliberately. Sync; aria-hidden on
 * the pulsing parts; breathing pulse under the global reduced-motion
 * kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

const NAV_KEYS = ["overview", "organizations", "cancellations", "subscribers"] as const

function NavEcho({ active }: { active: (typeof NAV_KEYS)[number] }) {
  const t = useTranslations("admin.nav")
  return (
    <nav className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
      <ul className="flex flex-wrap items-center gap-1">
        {NAV_KEYS.map((key) => (
          <li key={key}>
            <span
              className={cn(
                "inline-flex h-8 items-center rounded-md px-3 text-sm font-medium",
                key === active
                  ? "bg-secondary text-secondary-foreground"
                  : "text-muted-foreground"
              )}
            >
              {t(key)}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-1" aria-hidden>
        <Skeleton className="h-8 w-16 rounded-md" />
        <Skeleton className="size-8 rounded-md" />
      </div>
    </nav>
  )
}

export default function Loading() {
  return (
    <>
      <NavEcho active="organizations" />

      <div aria-hidden>
        {/* the back-to-register line */}
        <div className="mb-4 flex h-5 items-center">
          <Skeleton className="h-4 w-36" />
        </div>

        <header className="flex flex-wrap items-start justify-between gap-4 pb-6">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex h-7 items-center">
                <Skeleton className="h-5 w-48 max-w-full" />
              </div>
              <Skeleton className="h-6 w-16 rounded-pill" />
            </div>
            <div className="flex h-5 items-center">
              <Skeleton className="h-4 w-56 max-w-full" />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-28 rounded-md" />
            <Skeleton className="h-9 w-28 rounded-md" />
          </div>
        </header>

        <div className="flex flex-col gap-8">
          {/* the metric tiles */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((tile) => (
              <div
                key={tile}
                className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3"
              >
                <div className="flex h-4 items-center">
                  <Skeleton style={stagger(tile)} className="h-3 w-20" />
                </div>
                <div className="flex h-5 items-center">
                  <Skeleton style={stagger(tile)} className="h-4 w-24" />
                </div>
              </div>
            ))}
          </div>

          {/* the owner-contact block: heading, context line, the card of
              stacked contact lines */}
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex h-6 items-center">
                <Skeleton className="h-4 w-32" />
              </div>
              <div className="flex h-5 items-center">
                <Skeleton className="h-4 w-64 max-w-full" />
              </div>
            </div>
            <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card px-4 py-3">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-4 w-56 max-w-full" />
              <Skeleton className="h-4 w-32 max-w-full" />
            </div>
          </section>

          {/* the workspace block: heading, context line, one status row */}
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex h-6 items-center">
                <Skeleton className="h-4 w-32" />
              </div>
              <div className="flex h-5 items-center">
                <Skeleton className="h-4 w-64 max-w-full" />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
              <Skeleton className="h-6 w-20 rounded-pill" />
              <Skeleton className="h-9 w-28 rounded-md" />
            </div>
          </section>

          {/* the invoices register */}
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex h-6 items-center">
                <Skeleton className="h-4 w-28" />
              </div>
              <div className="flex h-5 items-center">
                <Skeleton className="h-4 w-56 max-w-full" />
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-border">
              <div className="min-w-[40rem]">
                <div className="flex items-center gap-6 border-b border-border px-3 py-2">
                  {[0, 1, 2, 3, 4].map((cell) => (
                    <Skeleton
                      key={cell}
                      className={cn("h-3 opacity-70", cell === 0 ? "flex-2" : "flex-1")}
                    />
                  ))}
                </div>
                {[0, 1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="flex items-center gap-6 border-b border-border px-3 py-2.5 last:border-0"
                  >
                    {[0, 1, 2, 3, 4].map((cell) => (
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
          </section>
        </div>
      </div>
    </>
  )
}
