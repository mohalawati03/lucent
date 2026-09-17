import { useTranslations } from "next-intl"

import { PageHeader } from "@/components/shared/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * The subscribers page mid-load (note 68): the page's own shape inside the
 * workspace shell — the shell (layout.tsx) holds the rail and header still,
 * so this echoes only the page: the real PageHeader, then the two registers —
 * checkout requests and subscriptions — each under its real heading and
 * description (known strings), each a bordered table at its own page's measure
 * (min-w-[64rem] for requests, min-w-[52rem] for subscriptions) and px-3
 * py-2.5 cells. Sync; aria-hidden on the pulsing parts; breathing pulse under
 * the global reduced-motion kill-switch.
 */
const stagger = (index: number) => ({ animationDelay: `${index * -140}ms` })

const TableEcho = ({
  rows,
  minWidthClass,
}: {
  rows: number
  minWidthClass: string
}) => (
  <div className="overflow-x-auto rounded-lg border border-border" aria-hidden>
    <div className={minWidthClass}>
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
      <PageHeader title={t("title")} description={t("description")} />

      <div className="flex flex-col gap-10">
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="heading text-base">{t("requestsTitle")}</h2>
            <p className="pt-1 text-sm text-muted-foreground">{t("requestsDescription")}</p>
          </div>
          <TableEcho rows={3} minWidthClass="min-w-[64rem]" />
        </section>

        <section className="flex flex-col gap-3">
          <div>
            <h2 className="heading text-base">{t("subsTitle")}</h2>
            <p className="pt-1 text-sm text-muted-foreground">{t("subsDescription")}</p>
          </div>
          <TableEcho rows={5} minWidthClass="min-w-[52rem]" />
        </section>
      </div>
    </>
  )
}
