"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { BellIcon, CheckCheckIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { popoverMotionClass, useOverlayExit } from "@/components/shared/overlay"
import type { Locale } from "@/i18n/config"
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/notifications/actions"
import { notificationMeta } from "@/lib/notifications/meta"
import { entityHref, type NotificationRow } from "@/lib/notifications/types"
import { cn } from "@/lib/utils"

/**
 * The in-app notification centre (§8.13): a bell in the workspace header carrying
 * the unread count, and a panel that lists notifications bilingually with a
 * relative time, marks them read (individually or all at once), and clicks
 * through to the entity. All reads and writes go through the self-scoped server
 * actions, so the panel never sees another person's rows.
 *
 * Reduced-motion-safe (no entrance animation beyond a fade the OS can disable)
 * and RTL-correct: the panel anchors to the inline-end of the bell, so it opens
 * leftward in English and rightward in Arabic without any direction branching.
 */

const relativeTime = (iso: string, locale: Locale): string => {
  // Force Latin (Western) digits in Arabic with the -u-nu-latn extension, the
  // same convention lib/format.ts applies everywhere else: the office reads
  // Western numerals, so "قبل ٣ أيام" (Eastern digits) would clash with the
  // Western-digit notification bodies beside it.
  const rtf = new Intl.RelativeTimeFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en", {
    numeric: "auto",
  })
  const diffMs = new Date(iso).getTime() - Date.now()
  const abs = Math.abs(diffMs)
  const min = 60_000
  const hour = 60 * min
  const dayMs = 24 * hour
  if (abs < hour) return rtf.format(Math.round(diffMs / min), "minute")
  if (abs < dayMs) return rtf.format(Math.round(diffMs / hour), "hour")
  return rtf.format(Math.round(diffMs / dayMs), "day")
}

export const NotificationCenter = ({
  initialItems,
  initialUnread,
  locale,
}: {
  initialItems: NotificationRow[]
  initialUnread: number
  locale: Locale
}) => {
  const t = useTranslations("notifications")
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  /* THE PANEL LEAVES THE WAY IT ARRIVED. It was a bare `{open && <div/>}`
     carrying entrance-only classes (`motion-safe:animate-in fade-in-0
     zoom-in-95`), so the bell's panel grew open and then was simply cut. The
     hook holds the SAME node for one full exit and stamps `data-state`, which
     is what lets one class string play both directions. */
  const exit = useOverlayExit(open)
  const [items, setItems] = React.useState(initialItems)
  const [unread, setUnread] = React.useState(initialUnread)
  const [pending, startTransition] = React.useTransition()
  const rootRef = React.useRef<HTMLDivElement>(null)

  // Refresh the list from the server when the panel opens, so a notification
  // generated since the page loaded appears without a full reload.
  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    listNotifications().then((res) => {
      if (cancelled) return
      setItems(res.items)
      setUnread(res.unread)
    })
    return () => {
      cancelled = true
    }
  }, [open])

  // Close on outside click and on Escape.
  React.useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("pointerdown", onPointer)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("pointerdown", onPointer)
      window.removeEventListener("keydown", onKey)
    }
  }, [open])

  const onItemClick = (item: NotificationRow) => {
    if (!item.read_at) {
      setItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, read_at: new Date().toISOString() } : n))
      )
      setUnread((u) => Math.max(0, u - 1))
      startTransition(() => {
        void markNotificationRead(item.id)
      })
    }
    setOpen(false)
    router.push(entityHref(item.entity_type, item.entity_id))
  }

  const onMarkAll = () => {
    setItems((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })))
    setUnread(0)
    startTransition(async () => {
      await markAllNotificationsRead()
      router.refresh()
    })
  }

  const title = (n: NotificationRow) => (locale === "ar" ? n.title_ar : n.title_en)
  const body = (n: NotificationRow) => (locale === "ar" ? n.body_ar : n.body_en)

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t("bellLabel", { count: unread })}
        aria-haspopup="dialog"
        aria-expanded={open}
        /* Keyed on the primary pointer like Button's icon size: the original
           size-8 under a mouse at any width, 44px on a coarse pointer — so an
           iPad in landscape matches the search field and sign-out beside it. */
        className="relative flex size-8 items-center justify-center rounded-md border border-input bg-card text-muted-foreground transition-colors hover:border-ring hover:text-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none pointer-coarse:size-11"
      >
        <BellIcon className="size-4" aria-hidden />
        {/* #15: the unread bubble — small, crisp, brand-filled, ringed so it
            reads cleanly against the glassy header in both palettes. A fixed
            4-height box with tabular digits and a 9+ cap keeps its size steady
            as the count moves; absolute positioning (logical -end-, so RTL
            mirrors free) means the count can never shift the layout. */}
        {unread > 0 && (
          <span
            aria-hidden
            /* Contained on touch (the 44px button has room to carry it inside
               its own box, so it can never poke past the header edge); the
               original overhang on the mouse's tighter 32px button. Keyed on
               the pointer with the button size it rides on. */
            className="numeric pointer-events-none absolute -top-1.5 -end-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.625rem] font-semibold leading-none text-primary-foreground ring-2 ring-background pointer-coarse:top-0.5 pointer-coarse:end-0.5"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {exit.mounted && (
        <div
          role="dialog"
          aria-label={t("panelTitle")}
          /* The live state, not a pinned one: "open" on mount fires the
             entrance, "closed" on the SAME node restarts the animation as the
             exit, and useOverlayExit keeps the node in the tree long enough
             for that exit to paint. */
          data-state={exit.state}
          /* Phone: a fixed sheet pinned just under the sticky h-12 header, inset
             a small margin from BOTH viewport edges — anchoring to the bell there
             could push the panel past the start edge. sm+: the exact anchored
             panel the laptop has (absolute, inline-end of the bell). inset-x-2
             is logical in Tailwind v4, so it mirrors under RTL by construction. */
          className={cn(
            "fixed inset-x-2 top-14 z-40 overflow-hidden rounded-lg border border-border bg-card shadow-lg sm:absolute sm:inset-x-auto sm:end-0 sm:top-auto sm:mt-2 sm:w-80 sm:max-w-[calc(100vw-2rem)]",
            /* The shared both-directions motion replaces the entrance-only
               `motion-safe:` trio this panel used to spell inline: same fade
               and same 95% settle, now with the closed half written too, and
               stilled by motion-reduce exactly as before. */
            popoverMotionClass,
            /* Still fading out is still not clickable: a mark-all or a row
               under the pointer must not fire on a panel that is leaving. */
            exit.closing && "pointer-events-none"
          )}
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-sm font-medium">{t("panelTitle")}</span>
            {unread > 0 && (
              <button
                type="button"
                onClick={onMarkAll}
                disabled={pending}
                className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50 pointer-coarse:min-h-11"
              >
                <CheckCheckIcon className="size-3.5" aria-hidden />
                {t("markAllRead")}
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t("empty")}</p>
            ) : (
              <ul className="divide-y divide-border">
                {items.map((n) => {
                  /* #10 asked for a face on every row that has a person. A
                     notification has none — public.notifications carries the
                     RECIPIENT and no actor, and every row is raised by a
                     trigger or the nightly sweep — so the row wears the type's
                     own mark instead, the same one the Overview timeline uses,
                     rather than a face that would misattribute the event. */
                  const meta = notificationMeta(n.type)
                  const { Icon } = meta
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => onItemClick(n)}
                        className={cn(
                          "flex w-full gap-2.5 px-3 py-2.5 text-start transition-colors hover:bg-muted/60",
                          !n.read_at && "bg-primary/5"
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
                            meta.plate
                          )}
                        >
                          <Icon className={cn("size-3.5", meta.ink)} aria-hidden />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex items-center gap-2">
                            {!n.read_at && (
                              <span
                                className="size-1.5 shrink-0 rounded-full bg-primary"
                                aria-hidden
                              />
                            )}
                            <span className="flex-1 text-sm font-medium text-foreground">
                              {title(n)}
                            </span>
                          </span>
                          {body(n) && (
                            <span className="line-clamp-2 text-xs text-muted-foreground">
                              {body(n)}
                            </span>
                          )}
                          <span className="text-xs text-muted-foreground">
                            {relativeTime(n.created_at, locale)}
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
