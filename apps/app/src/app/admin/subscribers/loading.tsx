import { useTranslations } from "next-intl"

import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * The subscribers page mid-load (note 68): the admin nav with its real labels
 * (this tab active), the real PageHeader, then the page's two registers —
 * checkout requests and subscriptions — each under its real heading and
 * description (known strings), each a bordered table at the page's own
 * min-w-[52rem] and px-3 py-2.5 cells. Bordered planes are the backbone
 * shell's own dress (§11), echoed deliberately. Sync; aria-hidden on the
 * pulsing parts; breathing pulse under the global reduced-motion kill-switch.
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

const TableEcho = ({ rows }: { rows: number }) => (
  <div className="overflow-x-auto rounded-lg border border-border" aria-hidden>
    <div className="min-w-[52rem]">
      <div className="flex items-center gap-6 border-b border-border px-3 py-2">
        {[0, 1, 2, 3, 4, 5, 6].map((cell) => (
          <Skeleton
            key={cell}
            className={cn("h-3 opacity-70", cell === 0 ? "flex-2" : "flex-1")}
          />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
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
)

export default function Loading() {
  const t = useTranslations("admin.subscribers")

  return (
    <>
      <NavEcho active="subscribers" />
      <PageHeader title={t("title")} description={t("description")} />

      <div className="flex flex-col gap-10">
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="heading text-base">{t("requestsTitle")}</h2>
            <p className="pt-1 text-sm text-muted-foreground">{t("requestsDescription")}</p>
          </div>
          <TableEcho rows={3} />
        </section>

        <section className="flex flex-col gap-3">
          <div>
            <h2 className="heading text-base">{t("subsTitle")}</h2>
            <p className="pt-1 text-sm text-muted-foreground">{t("subsDescription")}</p>
          </div>
          <TableEcho rows={5} />
        </section>
      </div>
    </>
  )
}
