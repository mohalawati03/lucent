import type { LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"

import { PORTAL_CARD } from "./surface"

/**
 * The portal's pastel stat chip (founder note 77): the dashboard stat card's
 * anatomy at phone scale — a tinted circle carrying a glyph, beside a quiet
 * label over the figure. The tints are the product's fixed categorical ramp
 * (ruling 2), never the office's brand: a tint says WHICH figure this is
 * (green = money in, beige = money owed, tosca = money out), and it carries no
 * judgement. Where a figure does carry one — an unpaid balance — the judgement
 * arrives separately as status ink on the number itself, beside a label a
 * reader who cannot separate the hues still gets.
 */
export type StatTone = "green" | "beige" | "tosca" | "purple"

const TONE: Record<StatTone, { plate: string; ink: string }> = {
  green: { plate: "bg-chip-green", ink: "text-chip-green-ink" },
  beige: { plate: "bg-chip-beige", ink: "text-chip-beige-ink" },
  tosca: { plate: "bg-chip-tosca", ink: "text-chip-tosca-ink" },
  purple: { plate: "bg-chip-purple", ink: "text-chip-purple-ink" },
}

export const StatChip = ({
  label,
  value,
  Icon,
  tone,
  sub,
  valueClassName,
  className,
}: {
  label: string
  value: string
  Icon: LucideIcon
  tone: StatTone
  /** A small qualifier after the figure — "monthly", "of 3 units". */
  sub?: string
  /** Status ink for the figure itself (text-overdue on a real debt). */
  valueClassName?: string
  className?: string
}) => (
  <div className={cn(PORTAL_CARD, "flex min-w-0 items-center gap-3 p-4", className)}>
    <span
      aria-hidden
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-circle",
        TONE[tone].plate
      )}
    >
      <Icon className={cn("size-5", TONE[tone].ink)} />
    </span>
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        className={cn(
          "numeric text-lg font-semibold text-foreground tabular-nums",
          valueClassName
        )}
      >
        {value}
        {sub && (
          <span className="ps-1 text-xs font-normal text-muted-foreground">{sub}</span>
        )}
      </span>
    </div>
  </div>
)
