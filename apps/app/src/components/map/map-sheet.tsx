"use client"

import { useEffect, type ReactNode } from "react"
import { useTranslations } from "next-intl"
import { XIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * The map's panels. On a phone, a sheet over the lower part of the screen
 * that leaves the map above it alive (no scrim: a moving car needs the map);
 * from lg up, a floating panel at the inline end, so the review work on a
 * laptop keeps the map beside it. Escape closes either.
 */
export function MapSheet({
  open,
  onClose,
  title,
  children,
  footer,
  className,
  tall = false,
}: {
  open: boolean
  onClose: () => void
  title?: ReactNode
  children: ReactNode
  footer?: ReactNode
  className?: string
  /** take most of the phone's height (the detail sheet, search) */
  tall?: boolean
}) {
  const t = useTranslations("admin.map")

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-label={typeof title === "string" ? title : undefined}
      className={cn(
        "map-sheet fixed inset-x-0 bottom-0 z-[70] flex flex-col rounded-t-[1.5rem] border border-border bg-card text-card-foreground shadow-[0_-12px_40px_-12px_rgba(15,23,42,0.35)]",
        tall ? "max-h-[82svh]" : "max-h-[68svh]",
        "lg:inset-x-auto lg:end-4 lg:top-20 lg:bottom-4 lg:max-h-none lg:w-[27rem] lg:rounded-[1.5rem]",
        className
      )}
    >
      <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-border lg:hidden" aria-hidden />
      {title !== undefined && (
        <header className="flex shrink-0 items-center justify-between gap-3 px-5 pt-3 pb-2">
          <div className="min-w-0 text-base font-semibold">{title}</div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
            aria-label={t("close")}
          >
            <XIcon className="size-5" aria-hidden />
          </button>
        </header>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
      {footer && <div className="shrink-0 border-t border-border px-5 py-3">{footer}</div>}
    </section>
  )
}
