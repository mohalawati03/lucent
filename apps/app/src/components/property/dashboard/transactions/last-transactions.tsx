import Link from "next/link"
import { getTranslations } from "next-intl/server"
import { BanknoteIcon } from "lucide-react"

import { resolveLocale } from "@/i18n/locale"
import type { Locale } from "@/i18n/config"
import { displayName, formatMoney } from "@/lib/format"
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
 * LAST TRANSACTIONS — the first of the reference's two list cards: the most
 * recent payments, newest first, each row a name, a receipt line, a date and
 * the amount at the inline-end in the brand colour.
 *
 * THE ROW IS A TABLE ROW (founder note 18/19, superseding the reference's
 * stacked anatomy). The reference draws the receipt-and-date line BENEATH the
 * name, and two lines of body copy in this app's leading cannot be a table
 * row's height in either script — so the line became a COLUMN beside the name,
 * and the row now takes TableCell's own py-3 around a single text line.
 * Nothing the card said is gone; the pitch fell from ~106px to the table's
 * own, which is what lets eight rows stand where five did.
 *
 * The read is the payments LIST's own select, cut to the newest handful — the
 * same columns, the same joins, the same soft-delete filter, ordered by
 * (received_at, id) exactly as the list's keyset is — so this card can never
 * disagree with the page "See all" opens. No thumbnail is invented: the
 * reference's rows carry product photos, this ledger has none, so the slot
 * holds the payment glyph on the neutral plate (the same treatment the
 * next-30-days card used for its rows).
 *
 * Manager+ only — the page mounts it in the manager column, keeping the
 * dashboard's standing rule that staff see no money on this screen even where
 * RLS would let the rows through (staff hold SELECT on payments for data
 * entry; the payments LIST is still theirs).
 */

type Row = {
  id: string
  receipt_number: string
  received_at: string
  amount_baisa: number | string
  contracts: {
    units: { unit_number: string } | null
    tenants: { name_en: string; name_ar: string | null } | null
  } | null
}

/**
 * EIGHT ROWS, not five (founder note 18/19). The card's height has not changed
 * — it still takes its grid track and scrolls its own list — so the extra three
 * rows are paid for entirely by the row rhythm below, which is now the table's
 * rather than the card's.
 */
const LIMIT = 8

const dayLabel = (iso: string, locale: Locale): string => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Intl.DateTimeFormat(
    locale === "ar" ? "ar-OM-u-nu-latn-ca-gregory" : "en-GB",
    { day: "numeric", month: "short", year: "numeric" }
  ).format(d)
}

export const LastTransactions = async () => {
  const [t, locale, striped, supabase] = await Promise.all([
    getTranslations("property.dashboard.transactions"),
    resolveLocale(),
    // The office's own "Striped tables" preference (note 16), read from the
    // very cookie the root layout stamps `data-stripes` from — see ROW_STRIPE.
    readTableStripes(),
    createServerSupabase(),
  ])

  const { data, error } = await supabase
    .from("payments")
    .select(
      "id, receipt_number, received_at, amount_baisa, contracts(units(unit_number), tenants(name_en, name_ar))"
    )
    .is("deleted_at", null)
    .order("received_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(LIMIT)

  // §13: one card never takes the dashboard down. A failed read renders the
  // same quiet empty state a young ledger gets.
  if (error) console.error("[dashboard:transactions]", error.message)
  const rows = (data ?? []) as unknown as Row[]

  return (
    <DashCard
      as="section"
      aria-labelledby="transactions-heading"
      /* same frame as the maintenance card: fill the track, let the list
         scroll. LIST_CARD_PAD is the shared lane (24 horizontal, 20 vertical)
         that puts this card's rows on the table's own inset — see shell/card.tsx
         for the arithmetic; it is a constant so the two list cards cannot
         answer the founder's spacing note differently. */
      className={cn(LIST_CARD_PAD, "lg:h-full lg:min-h-0")}
    >
      <DashCardHeader
        id="transactions-heading"
        title={t("title")}
        action={
          rows.length > 0 ? <SeeAll href="/payments" label={t("seeAll")} /> : undefined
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
           maintenance card cannot drift apart. */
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
             notch — is still the honest affordance. */
          className={cn(
            "-mx-3 flex flex-col px-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto",
            LIST_FOOT
          )}
        >
          {rows.map((row, index) => {
            const tenant = row.contracts?.tenants
            const name = tenant
              ? displayName(tenant.name_en, tenant.name_ar, locale)
              : row.receipt_number
            // The quiet identifying line: the receipt, the unit when the join
            // carries one, and the date — the ways an office actually names a
            // payment. It used to sit UNDER the name; it is a column beside it
            // now (see the row note below), which is what buys the row height.
            const detail = [
              row.receipt_number,
              row.contracts?.units?.unit_number ?? null,
            ]
              .filter(Boolean)
              .join(" · ")
            const meta = `${tenant ? `${detail} · ` : ""}${dayLabel(row.received_at, locale)}`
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
                  href={`/payments/${row.id}`}
                  /* THE ROW IS A TABLE ROW NOW (founder note 18/19).
                     Height: py-3 is TableCell's own 12px, and every box on the
                     line is smaller than the 16px text line it sits on (the
                     chip is 24, the figure is text-base), so what sets this
                     row's height is the SAME thing that sets a `<td>`'s — one
                     line of body text in the live leading. That lands it on
                     48px in Latin and on the Arabic 1.85 leading's own taller
                     row in Arabic, matching /payments in BOTH directions
                     rather than in one. It was ~106px of pitch (py-2 around a
                     44px chip, plus pb-5 and gap-5), which is why five rows
                     filled the card.
                     Anatomy: the identifying line stopped being a second LINE
                     and became a COLUMN — a table's low-priority column, which
                     steps out below md exactly as the collection pages step
                     theirs out — so nothing the card used to say is gone, it
                     is beside the name instead of beneath it.
                     Hover: unchanged (ROW_HOVER) — the same accent wash and
                     3px brand-ink start edge a /payments row grows.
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
                    className="flex size-6 shrink-0 items-center justify-center rounded-circle bg-chip-green"
                  >
                    <BanknoteIcon className="size-3.5 text-chip-green-ink" />
                  </span>
                  <span className="min-w-0 grow truncate text-base text-foreground">
                    {name}
                  </span>
                  {/* The low-priority column: present from md, truncating with
                      its full text in `title`, the same courtesy a table cell
                      pays. A share of the row rather than a fixed width, so a
                      wide card shows the whole receipt line and a narrow one
                      gives it up first (note 18's own rule for the cap). */}
                  <span
                    title={meta}
                    className="numeric hidden min-w-0 max-w-[40%] shrink truncate text-2xs text-tertiary-foreground tabular-nums md:block"
                  >
                    {meta}
                  </span>
                  {/* text-base, not the old text-lg: a 20px figure would set a
                      30px line and push the row past the table's height, which
                      is the one thing this pass is buying. The brand ink and
                      the weight still make it the row's loudest thing. */}
                  <span className="numeric shrink-0 text-base font-semibold text-brand-ink tabular-nums">
                    {formatMoney(row.amount_baisa, locale)}
                  </span>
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
export const LastTransactionsSkeleton = () => (
  <div
    aria-hidden
    className={cn("flex animate-pulse flex-col gap-4.5 rounded-card bg-card", LIST_CARD_PAD)}
  >
    <div className="h-5 w-40 rounded bg-muted" />
    <div className="flex flex-col">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex items-center gap-4 py-3">
          <div className="size-6 shrink-0 rounded-circle bg-muted" />
          <div className="h-4 grow rounded bg-muted" />
          <div className="h-4 w-24 shrink-0 rounded bg-muted" />
        </div>
      ))}
    </div>
  </div>
)
