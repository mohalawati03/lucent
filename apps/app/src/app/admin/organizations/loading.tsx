import { useTranslations } from "next-intl"

import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * The organisations register mid-load (note 68): the admin nav at its real
 * geometry with its real labels (this tab wearing the active fill), the real
 * PageHeader with a bar where the create button will stand, the count line,
 * then the bordered table at the page's own measures — min-w-[52rem], px-3
 * py-2.5 cells, the name column widest — so the arriving rows sit where the
 * bars were. Bordered planes are the backbone shell's own dress (§11), echoed
 * deliberately. Sync; aria-hidden on the pulsing parts; breathing pulse under
 * the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

const NAV_KEYS = ["overview", "organizations", "subscribers"] as const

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
  const t = useTranslations("admin.orgs")

  return (
    <>
      <NavEcho active="organizations" />
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={<Skeleton className="h-9 w-32 rounded-md" aria-hidden />}
      />

      <div className="flex flex-col gap-3" aria-hidden>
        <div className="flex h-5 items-center">
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="overflow-x-auto rounded-lg border border-border">
          <div className="min-w-[52rem]">
            <div className="flex items-center gap-6 border-b border-border px-3 py-2">
              {[0, 1, 2, 3, 4, 5, 6].map((cell) => (
                <Skeleton
                  key={cell}
                  className={cn("h-3 opacity-70", cell === 0 ? "flex-2" : "flex-1")}
                />
              ))}
            </div>
            {[0, 1, 2, 3, 4, 5, 6, 7].map((row) => (
              <div
                key={row}
                className="flex items-center gap-6 border-b border-border px-3 py-2.5 last:border-0"
              >
                {[0, 1, 2, 3, 4, 5, 6].map((cell) => (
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
    </>
  )
}
