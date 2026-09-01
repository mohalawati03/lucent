import { RecordCard } from "@/components/shared/record-card"
import { STATUS_TONE_ICONS, type StatusTone } from "@/components/ui/status-chip"
import { cn } from "@/lib/utils"

/**
 * THE LANDLORD'S FIGURE TILE — the office's own, not a second drawing of it.
 *
 * The portal used to set its money on `portal/stat-chip.tsx`: a pastel circle
 * beside an 18px figure, invented when the portal wore a band shell of its own.
 * Now that the landlord reads inside the WORKSPACE canvas, a figure here has to
 * be the same object a figure is on a record page — `shared/record-page.tsx`'s
 * stat strip — or the two surfaces disagree about what a number looks like the
 * moment somebody puts them side by side. So this is that cell, verbatim: the
 * porcelain plane, the 12px tertiary label, the 24px semibold tabular figure,
 * and the quiet hint line under it.
 *
 * 24px and NOT stepping up at xl, for the record page's own reason: an Omani
 * money string is "OMR 12,450.000", and at the 32px rung it breaks inside the
 * number — the one place a line may never wrap.
 *
 * ONLY PROBLEMS GET COLOUR (§6). `tone` is optional and its default is no
 * colour at all: a landlord whose rent is all collected reads a page of plain
 * ink. When a tone IS set it arrives with the tone's glyph, because a red
 * figure with no icon and no word is a state told in hue alone (§3).
 */

const TONE_CLASS: Record<StatusTone, string> = {
  cleared: "text-cleared",
  pending: "text-pending",
  overdue: "text-overdue",
  bounced: "text-bounced",
  neutral: "text-foreground",
}

export const OwnerStat = ({
  label,
  value,
  hint,
  tone,
  className,
}: {
  label: string
  /** Already formatted and localised by the caller. */
  value: string
  /** The quiet line under the figure: what it is measured over. */
  hint?: string
  /** Set ONLY when this number is something to act on. */
  tone?: StatusTone
  className?: string
}) => {
  const Icon = tone ? STATUS_TONE_ICONS[tone] : null

  return (
    <RecordCard as="div" className={cn("gap-1", className)}>
      <span className="text-2xs text-tertiary-foreground">{label}</span>
      <span
        className={cn(
          "numeric flex min-w-0 items-center gap-1.5 text-2xl leading-tight font-semibold tabular-nums",
          tone ? TONE_CLASS[tone] : "text-foreground"
        )}
      >
        {Icon && <Icon className="size-5 shrink-0" aria-hidden />}
        {/* No break-words: a figure wraps at its spaces or not at all. */}
        <span className="min-w-0">{value}</span>
      </span>
      {hint && <span className="text-2xs text-tertiary-foreground">{hint}</span>}
    </RecordCard>
  )
}
