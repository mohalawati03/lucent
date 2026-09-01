import { getTranslations } from "next-intl/server"

import { Badge } from "@/components/ui/badge"
import { resolveLocale } from "@/i18n/locale"
import { formatDate } from "@/lib/format"

/**
 * The tenant's own maintenance requests, read-only after submit (§10: the office
 * assigns and resolves in step 10; the tenant only watches). Presentational and
 * server-rendered: the page reads the rows under the tenant's RLS and signs the
 * photo keys, and hands them here already scoped.
 *
 * ── the dress ───────────────────────────────────────────────────────────────
 * A request is not a table row — it carries free text and photographs, and the
 * office reads the same request as a record, not as a line. So this stays a
 * stack of cards, and the cards are now the WORKSPACE's card: `rounded-card`
 * (27px), borderless, on the canvas that separates them, at the record card's
 * own padding (24px, 20 under sm) — the same plane shared/record-card.tsx
 * draws, spelled here because these are <li> elements in a server list rather
 * than a card component's mount.
 *
 * The meta line moved to the quiet tertiary rung the record card's own
 * description line uses, so a request's priority and date read as annotation
 * rather than as a second sentence.
 */

export type MaintenanceRow = {
  id: string
  title: string
  description: string | null
  priority: "low" | "normal" | "urgent"
  status: "open" | "assigned" | "in_progress" | "resolved" | "closed"
  createdAt: string
  /** Signed, short-lived photo URLs, already scoped to this tenant. */
  photoUrls: string[]
}

/* The four status tones are fixed and never follow the office brand (§6); each
   also carries its own word, so the meaning survives without the colour. */
const STATUS_VARIANT: Record<MaintenanceRow["status"], "pending" | "cleared" | "outline"> = {
  open: "pending",
  assigned: "pending",
  in_progress: "pending",
  resolved: "cleared",
  closed: "outline",
}

export const RequestList = async ({ requests }: { requests: MaintenanceRow[] }) => {
  const [t, locale] = await Promise.all([
    getTranslations("portal.tenant.maintenance"),
    resolveLocale(),
  ])

  return (
    <ul className="flex flex-col gap-3">
      {requests.map((r) => (
        <li
          key={r.id}
          className="flex min-w-0 flex-col gap-3 rounded-card bg-card p-6 text-card-foreground max-sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <div className="min-w-0">
              <h3 className="text-base font-medium break-words">{r.title}</h3>
              <p className="flex flex-wrap items-center gap-x-2 pt-0.5 text-2xs text-tertiary-foreground">
                <span>{t(`priority.${r.priority}`)}</span>
                <span aria-hidden>·</span>
                <span className="numeric">{formatDate(r.createdAt, locale)}</span>
              </p>
            </div>
            <Badge variant={STATUS_VARIANT[r.status]} className="shrink-0">
              {t(`status.${r.status}`)}
            </Badge>
          </div>

          {r.description && (
            <p className="text-sm whitespace-pre-wrap text-muted-foreground">
              {r.description}
            </p>
          )}

          {r.photoUrls.length > 0 && (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {r.photoUrls.map((url, i) => (
                <li
                  key={url}
                  // The muted plate is edge enough on the white card; a border
                  // here would be the one box in a borderless product.
                  className="aspect-square overflow-hidden rounded-md bg-muted"
                >
                  {/* Short-lived signed URL to a private object; a plain img keeps
                      next/image out of a remote-host allowlist for a URL that
                      expires within the hour. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={t("photoAlt", { n: i + 1 })}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}
