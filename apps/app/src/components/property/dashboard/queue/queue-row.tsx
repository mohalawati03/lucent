import Link from "next/link"
import { ArrowRightIcon } from "lucide-react"

import { cn } from "@/lib/utils"

import { CARD_WASH_FOCUS, CARD_WASH_HOVER } from "../shell/card"
import type { QueueMeta, QueueTone } from "./queue-meta"

/* Ink and plate per tone. The status ink/wash pairs are the measured sets in
   globals.css, so both palettes are legible for free, and the fixed semantics
   hold: bounced is the design's red, overdue its ochre, a cheque still waiting
   to be banked is `pending`, an expiring contract sits on the office's own
   brand wash, and the operational rows carry no tone at all — they are told
   apart by their glyph, which is the rule the whole page obeys (§8.4.1: status
   is never colour alone; every row here also states its problem in words). */
const TONE_CLASS: Record<QueueTone, string> = {
  bounced: "text-bounced",
  overdue: "text-overdue",
  pending: "text-pending",
  brand: "text-brand-ink",
  neutral: "text-muted-foreground",
}

const PLATE_CLASS: Record<QueueTone, string> = {
  bounced: "bg-bounced-surface",
  overdue: "bg-overdue-surface",
  pending: "bg-pending-surface",
  brand: "bg-brand-wash",
  neutral: "bg-muted",
}

/**
 * ONE ROW OF THE NEEDS-ATTENTION QUEUE, in the Figma's list-row anatomy:
 *
 *   ◯44  Plain-language problem, with its count      OMR 4,250.000
 *        Verb →
 *   ────────────────────────────────────────────────────────────── hairline
 *
 * The design's row is a round thumbnail, a title, a timestamp beneath it and an
 * amount at the inline-end in the brand colour. Every one of those slots is
 * carrying real work here: the thumbnail is the row's tinted status glyph (this
 * product has no photographs of a bounced cheque), the title is the problem in
 * plain language with its count, the line beneath it is THE VERB that resolves
 * the problem, and the amount is the money behind the count — manager and owner
 * only, null for staff at the data layer, not merely hidden here.
 *
 * The whole row is the click target and opens the filtered list behind the
 * count. A row whose destination the caller's role cannot open (staff and the
 * overdue-rent financial view) is not a link and shows no verb: it states the
 * count plainly rather than promising a screen that would refuse.
 *
 * Presentational and server-only: every string arrives translated, so counts
 * and money are formatted once, in one place, for every row.
 */
export const QueueRow = ({
  Icon,
  tone,
  problem,
  verb,
  money,
  href,
}: {
  Icon: QueueMeta["Icon"]
  tone: QueueTone
  problem: string
  verb: string
  money: string | null
  href: string | null
}) => {
  const body = (
    <>
      <span
        aria-hidden
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-circle",
          PLATE_CLASS[tone]
        )}
      >
        <Icon className={cn("size-6", TONE_CLASS[tone])} />
      </span>

      <span className="flex min-w-0 grow flex-col gap-2">
        <span className="text-base text-foreground">{problem}</span>
        {href && (
          <span className="inline-flex items-center gap-1 text-2xs font-medium text-brand-ink">
            {verb}
            <ArrowRightIcon className="size-3.5 rtl:-scale-x-100" aria-hidden />
          </span>
        )}
      </span>

      {money && (
        <span className="numeric shrink-0 text-lg font-semibold text-brand-ink tabular-nums">
          {money}
        </span>
      )}
    </>
  )

  const shared = "flex items-center gap-5 pointer-coarse:min-h-11"

  if (!href) {
    return <div className={shared}>{body}</div>
  }

  return (
    <Link
      href={href}
      // The hover breathes and nothing travels: the row takes the dashboard's
      // shared wool-tinted wash (CARD_WASH, note 39) — the same voice the stat
      // cards hover in — bled out to the card's padding so the whole line
      // lights rather than a strip inside it.
      className={cn(
        shared,
        "-mx-3 rounded-chip px-3 py-1 transition-colors duration-150",
        CARD_WASH_HOVER,
        CARD_WASH_FOCUS
      )}
    >
      {body}
    </Link>
  )
}
