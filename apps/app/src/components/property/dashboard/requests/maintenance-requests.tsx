import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { WrenchIcon } from "lucide-react"

import { ACTIVE_STATUSES } from "@/components/property/maintenance/schema"
import { resolveLocale } from "@/i18n/locale"
import { displayName } from "@/lib/format"
import { readTableStripes } from "@/lib/stripes-preference"
import { createServerSupabase } from "@/lib/supabase/server"
import { cn } from "@/lib/utils"

import {
  DashCard,
  DashCardHeader,
  LIST_CARD_PAD,
  LIST_FOOT,
  ROW_HOVER,
  ROW_STRIPE,
  SeeAll,
} from "../shell/card"

/**
 * MAINTENANCE REQUESTS — the second of the reference's two list cards: the
 * open maintenance queue itself, newest first, each row a leading icon chip,
 * the title, the identifying line and the requester.
 *
 * THE ROW IS A TABLE ROW (founder note 18/19, superseding the reference's
 * stacked anatomy). The reference draws the identifying line BENEATH the
 * title, and two lines of body copy in this app's leading cannot be a table
 * row's height in either script — so the line became a COLUMN beside the
 * title, and the row now takes TableCell's own py-3 around a single text line.
 * Nothing the card said is gone; the pitch fell from ~106px to the table's
 * own, which is what lets eight rows stand where five did.
 *
 * The read is the maintenance LIST's own select cut to the newest handful of
 * ACTIVE rows — the same columns, the same joins, the same three "open"
 * statuses the queue RPC counts (0015) — so "See all" opens exactly the set
 * this card samples. The reference's "#12345" line has no honest equivalent
 * here (requests carry no human-readable number, and eight characters of a
 * UUID identify nothing), so the identifying line is the unit and building —
 * how this office actually names a request out loud.
 *
 * Every role sees this card: requests are operational, not financial, and the
 * maintenance list has always been staff work. Colour stays out of it
 * (§8.4.1: an open request is work, not an alarm) — the chip is neutral, told
 * apart by its glyph like the operational rows of the old queue.
 */

type Row = {
  id: string
  title: string
  created_at: string
  units: {
    unit_number: string
    buildings: { name_en: string; name_ar: string | null } | null
  } | null
  tenants: { name_en: string; name_ar: string | null } | null
}

/**
 * EIGHT ROWS, not five (founder note 18/19). The card's height is unchanged —
 * it still takes its grid track and scrolls its own list — so the three extra
 * rows are paid for by the row rhythm below, which is the table's now.
 */
const LIMIT = 8

export const MaintenanceRequests = async () => {
  const [t, locale, striped, supabase] = await Promise.all([
    getTranslations("property.dashboard.maintenance"),
    resolveLocale(),
    // The office's own "Striped tables" preference (note 16), read from the
    // very cookie the root layout stamps `data-stripes` from — see ROW_STRIPE.
    readTableStripes(),
    createServerSupabase(),
  ])

  const { data, error } = await supabase
    .from("maintenance_requests")
    .select(
      "id, title, created_at, units(unit_number, buildings(name_en, name_ar)), tenants(name_en, name_ar)"
    )
    .is("deleted_at", null)
    .in("status", ACTIVE_STATUSES as unknown as string[])
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(LIMIT)

  // §13: one card never takes the dashboard down. A failed read renders the
  // same quiet empty state a clear queue gets.
  if (error) console.error("[dashboard:maintenance]", error.message)
  const rows = (data ?? []) as unknown as Row[]

  return (
    <DashCard
      as="section"
      aria-labelledby="maintenance-heading"
      /* the page must not scroll (founder) — this card takes its grid track's
         height and its LIST does the scrolling when the rows outgrow it.
         LIST_CARD_PAD is the shared lane (24 horizontal, 20 vertical) that puts
         this card's rows on the table's own inset, and it is HORIZONTAL-only by
         design for exactly the reason on the line above: see shell/card.tsx. */
      className={cn(LIST_CARD_PAD, "lg:h-full lg:min-h-0")}
    >
      <DashCardHeader
        id="maintenance-heading"
        title={t("title")}
        action={
          rows.length > 0 ? (
            // ?status=active: the queue's own filter, so the list opens on
            // exactly the counted set rather than on everything ever closed.
            <SeeAll href="/maintenance?status=active" label={t("seeAll")} />
          ) : undefined
        }
      />

      {rows.length === 0 ? (
        <p className="py-6 text-base text-muted-foreground">{t("empty")}</p>
      ) : (
        /* -mx-3/px-3 is THE ROUNDED-CORNER FIX (founder note d): each row's
           hover wash sits on its Link, which bleeds -mx-3 past this list so
           the wash can be wider than the text. On lg the list is a scroll
           container (overflow-y-auto), and a scroll container clips at its
           PADDING edge — so the bleed was sheared off flat and the wash's
           rounded-chip corners rendered square. Widening the list by the same
           3 and padding it back keeps every row exactly where it was while
           moving the clip line 12px out, past the wash's corners.

           NO GAP (founder note 18/19). The 20px gap plus the 20px pb under
           every row was the CARD rhythm, and it is what capped this list at five:
           "the row height should match the normal table row height rather than
           the taller card rhythm". Rows touch now and a hairline parts them,
           exactly as tbody rows do.

           LIST_FOOT closes it (founder item 8): the lane under the final row
           was 20px against the lane the wash keeps at the sides, and the row
           ended on square corners inside a 27px card. It now follows the wider
           card out — 12px under the last row, 12px beside it, closing on the
           15px concentric corner the table plane derives for the same lane —
           and it puts that same 15 on THIS BOX's bottom pair, which is what
           makes the scroll clip below a curve. See shell/card.tsx — the whole
           mechanism and its arithmetic live there, so this card and the
           transactions card cannot drift apart. */
        <ol
          /* THE CLIP LINE IS A CURVE, AND IT IS GEOMETRY — NOT A MASK
             (founder, this round: "last item SHOWING in the table ends in a
             sharp edge… i want it to end with a rounded edge").

             This <ol> is the scroll container on lg, and a scroll container
             clips its content at its own padding box — so LIST_FOOT's
             rounded-b-[0.9375rem] on THIS box is the whole fix: the cut stops
             being a straight line and becomes the card's own concentric 15px
             arc, and whichever row sits at the boundary — the eighth, or the
             fifth on a short screen — ends on that arc. The last row's fill
             carries the same 15 for the unscrolled case, which is also what
             closes the list below lg, where nothing overflows and this radius
             is inert.

             A MASK WAS TRIED HERE AND REJECTED, and this is not that. The old
             `lg:[mask-image:linear-gradient(...)]` faded EVERYTHING inside the
             box — the row's ink, its stripe and its hover wash alike — so
             hovering the last visible row made the wash read as see-through
             rather than as a highlight; any overlay over that strip, even one
             mounted on the CARD in the card's own colour, is the same bug by
             another route. A radius paints nothing over anything. It only says
             where the box ends, so the wash under the cursor is still the
             full-strength wash as it meets the corner.

             The bleed above is what makes the arc land right: the row link's
             -mx-3 puts its box exactly on this list's padding box, so the
             curve and the wash's own corners are the same corners rather than
             one shearing the other. Every row is still parted by a hairline,
             so a partly-visible row reads as "more below", and the scrollbar
             — 8px on a transparent track, so the arc has no track fill to
             notch — is still the honest affordance. The transactions card
             carries the identical treatment, so the two list cards cannot
             answer this note differently. */
          className={cn(
            "-mx-3 flex flex-col px-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto",
            LIST_FOOT
          )}
        >
          {rows.map((row, index) => {
            const where = [
              row.units?.unit_number ?? null,
              row.units?.buildings
                ? displayName(
                    row.units.buildings.name_en,
                    row.units.buildings.name_ar,
                    locale
                  )
                : null,
            ]
              .filter(Boolean)
              .join(" · ")
            const requester = row.tenants
              ? displayName(row.tenants.name_en, row.tenants.name_ar, locale)
              : null
            return (
              <li
                key={row.id}
                // TableRow's own separator string: the hairline under every row
                // but the last, so the list ends rather than being cut off.
                //
                // EIGHT ROWS FILL THE CARD (founder, round 10): at the locked
                // dashboard height the eight table-rhythm rows left a strip of
                // bare card under the last one. Each row now GROWS an even
                // share of that strip — capped at max-h-15 so a short list
                // can never balloon into banner rows — and the link stretches
                // with it (lg:grow), so wash, stripe and hairline cover the
                // grown row. Internal scroll is untouched: a flex item never
                // shrinks below its content, so when the rows outgrow the
                // card the overflow-y-auto list takes over exactly as before.
                className="border-b border-hairline last:border-0 lg:flex lg:max-h-15 lg:flex-1 lg:flex-col"
              >
                <Link
                  href={`/maintenance/${row.id}`}
                  /* THE ROW IS A TABLE ROW NOW (founder note 18/19).
                     Height: py-3 is TableCell's own 12px, and every box on the
                     line is smaller than the 16px text line it sits on (the
                     chip is 24px), so what sets this row's height is the SAME
                     thing that sets a `<td>`'s — one line of body text in the
                     live leading. That lands it on 48px in Latin and on the
                     Arabic 1.85 leading's own taller row in Arabic, matching
                     /maintenance in BOTH directions rather than in one. It was
                     ~106px of pitch (py-2 around a 44px chip, plus pb-5 and
                     gap-5), which is why five rows filled the card.
                     Anatomy: the identifying line stopped being a second LINE
                     and became a COLUMN, a table's low-priority column that
                     steps out below md exactly as the collection pages step
                     theirs out — nothing the card said is gone, it is beside
                     the title instead of beneath it.
                     Hover: unchanged (ROW_HOVER) — the same accent wash and
                     3px brand-ink start edge a /maintenance row grows.
                     Stripe: ROW_STRIPE on the even rows, `index % 2 === 1`
                     being nth-child(2n) counted from zero, and only when the
                     office has stripes on. */
                  className={cn(
                    "-mx-3 flex items-center gap-4 rounded-chip px-3 py-3 lg:grow",
                    striped && index % 2 === 1 && ROW_STRIPE,
                    ROW_HOVER,
                    "pointer-coarse:min-h-11"
                  )}
                >
                  <span
                    aria-hidden
                    className="flex size-6 shrink-0 items-center justify-center rounded-circle bg-muted"
                  >
                    <WrenchIcon className="size-3.5 text-muted-foreground" />
                  </span>
                  <span className="min-w-0 grow truncate text-base text-foreground">
                    {row.title}
                  </span>
                  {where && (
                    /* The low-priority column, present from md and truncating
                       with its full text in `title` — the same courtesy a
                       table cell pays. */
                    <span
                      title={where}
                      className="numeric hidden min-w-0 max-w-[32%] shrink truncate text-2xs text-tertiary-foreground tabular-nums md:block"
                    >
                      {where}
                    </span>
                  )}
                  {requester && (
                    /* THE CAP IS A SHARE OF THE ROW, NOT A NUMBER (founder
                       note 18). max-w-36 was 144px at every width, so a wide
                       card with room to spare still cut "Abdulrahman Al
                       Balushi" mid-name. A SHARE of the row instead: on a wide
                       screen that is 200px+ and the whole name stands, on a
                       narrow one it is small and the name truncates — the
                       same graceful end, now sized by the space that exists.
                       28% and not the original 35% because the identifying
                       line is a column beside it now: the two quiet columns
                       together take 60% at their widest, which still leaves
                       the title — the thing the reader is scanning for — the
                       larger half of every row.
                       min-w-0 is what lets it: a flex item's automatic
                       minimum is its content, and a min beats a max, so
                       without this the percentage would never bite. shrink-0
                       stays, so the title beside it (grow, min-w-0) is what
                       gives way first. title: the full name for anyone who
                       meets the truncation, the same courtesy a table cell
                       pays. */
                    <span
                      title={requester}
                      className="hidden min-w-0 max-w-[28%] shrink-0 truncate text-2xs text-tertiary-foreground sm:block"
                    >
                      {requester}
                    </span>
                  )}
                </Link>
              </li>
            )
          })}
        </ol>
      )}
    </DashCard>
  )
}

/** Suspense fallback in the LOADED card's shape — the card's own LIST_CARD_PAD
 *  (so the bars start on the same 24px lane the real rows do), and single-line
 *  rows on the table rhythm, so the swap moves nothing. */
export const MaintenanceRequestsSkeleton = () => (
  <div
    aria-hidden
    className={cn("flex animate-pulse flex-col gap-4.5 rounded-card bg-card", LIST_CARD_PAD)}
  >
    <div className="h-5 w-48 rounded bg-muted" />
    <div className="flex flex-col">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex items-center gap-4 py-3">
          <div className="size-6 shrink-0 rounded-circle bg-muted" />
          <div className="h-4 grow rounded bg-muted" />
          <div className="h-4 w-20 shrink-0 rounded bg-muted" />
        </div>
      ))}
    </div>
  </div>
)
