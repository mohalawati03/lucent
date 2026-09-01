import { CircleCheckIcon } from "lucide-react"

import type { StatusTone } from "@/components/ui/status-chip"

/**
 * utility_bill_status → the tone its chip wears.
 *
 * ONLY PROBLEMS GET COLOUR. A bill that has been paid is finished business: it
 * is the most common row on this list by far (85 of the first 100 in the demo
 * office), and dressing every one of them in a settled green turned the whole
 * table into a colour field with nothing to read in it. Paid is therefore the
 * QUIET tone — the outline pill — and it keeps a tick, so nothing is lost: the
 * chip still carries a fill, a glyph and a word, and the greyscale test still
 * passes.
 *
 * What is left carrying colour is what an office has to do something about: a
 * bill still owed (pending, warm) and a bill in dispute (overdue).
 *
 * NOTE for whoever owns the tenant portal: the portal keeps its own map, and it
 * still paints a paid bill in the cleared tone. The two sides of the same fact
 * now read differently. The portal shows a tenant their own handful of bills,
 * where a settled green is a reassurance rather than a field of noise, so this
 * may well be right — but it is a divergence, and it should be a decision
 * rather than an accident.
 */
export const billStatusTone = (status: string): StatusTone => {
  switch (status) {
    case "paid":
      return "neutral"
    case "disputed":
      return "overdue"
    default:
      // unpaid
      return "pending"
  }
}

/**
 * The sharper glyph for a state whose tone does not imply it. A paid bill is
 * quiet, but it is not "unknown", so it takes the tick rather than the neutral
 * tone's dashed circle.
 */
export const billStatusIcon = (status: string) =>
  status === "paid" ? CircleCheckIcon : undefined
