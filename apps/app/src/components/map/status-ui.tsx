"use client"

import { useTranslations } from "next-intl"

import { STATUS_COLORS, type MapStatus } from "@/lib/map/types"
import { cn } from "@/lib/utils"

/** The pin's own colour, as a dot — the legend and every list use it. */
export function StatusDot({ status, hollow = false, className }: { status: MapStatus; hollow?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-3 shrink-0 rounded-full", className)}
      style={
        hollow
          ? { boxShadow: `inset 0 0 0 2px ${STATUS_COLORS[status]}` }
          : { backgroundColor: STATUS_COLORS[status], boxShadow: "0 0 0 1.5px #fff, 0 0 0 2.5px rgba(15,23,42,0.12)" }
      }
    />
  )
}

export function StatusLabel({ status, className }: { status: MapStatus; className?: string }) {
  const t = useTranslations("admin.map.status")
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <StatusDot status={status} />
      <span>{t(status)}</span>
    </span>
  )
}

/** A choice chip: big enough for a thumb in a car (44px), quiet until chosen. */
export function ChoiceChip({
  selected,
  onClick,
  children,
  className,
  disabled,
}: {
  selected: boolean
  onClick: () => void
  children: React.ReactNode
  className?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-[15px] transition-colors disabled:opacity-50",
        selected
          ? "border-transparent bg-ink text-ink-foreground"
          : "border-border bg-card text-foreground hover:bg-muted",
        className
      )}
    >
      {children}
    </button>
  )
}
