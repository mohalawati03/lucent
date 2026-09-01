import Link from "next/link"

import { cn } from "@/lib/utils"

/**
 * THE DASHBOARD CARD — the one surface every widget on this page is drawn on,
 * exactly as the founder's Figma draws it.
 *
 * De-scaled from the 1087px export (÷ 0.754861): white, radius 27
 * (`--radius-card`), 28px of padding on a stat card and 24 on a list or chart
 * card, 18px of internal gap. Nothing here is a hex — the surface is `--card`,
 * so the same card is warm-white on the light canvas and a lifted slate at
 * night, and a re-themed office changes nothing about it (ruling 2: the
 * neutrals are fixed).
 *
 * It deliberately does NOT use `ui/card.tsx`: that primitive carries a shadow
 * and a 20px radius that the Figma's card does not have (its border is gone
 * now too — note 21), and it is owned by another surface of the app. A card
 * here is a plane, not a box — the warm canvas underneath is what separates
 * one card from the next, so there is no border and no shadow at all.
 */
export const DashCard = ({
  as: Tag = "div",
  pad = "md",
  className,
  children,
  ...rest
}: {
  as?: "div" | "section"
  /** `lg` = the Figma's 28px stat card, `md` = its 24px list and chart card. */
  pad?: "md" | "lg"
  className?: string
  children: React.ReactNode
} & React.HTMLAttributes<HTMLElement>) => (
  <Tag
    className={cn(
      "flex min-w-0 flex-col gap-4.5 rounded-card bg-card text-card-foreground",
      pad === "lg" ? "p-7" : "p-6",
      className
    )}
    {...rest}
  >
    {children}
  </Tag>
)

/**
 * A card's title row: the 20px/500 title on the inline-start and one quiet
 * control on the inline-end — the Figma's "See All", "See Details" or period
 * pill. One control, never two, and never a gear or a drag handle at rest
 * (§8's customisation rule): a card at rest shows its content and nothing else.
 */
export const DashCardHeader = ({
  title,
  id,
  action,
  className,
}: {
  title: string
  /** Set when the card is a landmark region, so it can be labelled by its title. */
  id?: string
  action?: React.ReactNode
  className?: string
}) => (
  <div
    className={cn(
      "flex flex-wrap items-center justify-between gap-x-4 gap-y-1",
      className
    )}
  >
    <h2 id={id} className="text-lg font-medium text-foreground">
      {title}
    </h2>
    {action}
  </div>
)

/**
 * The Figma's "See All" / "See Details": a small, QUIET, real link.
 *
 * NEUTRAL AND THEME-RELATIVE (founder note 31, superseding note 41's
 * faded-foreground round): the 70%-of-foreground rest read fine by day but at
 * night 70% of the warm porcelain composited to a BEIGE on the navy card —
 * exactly the cast the founder keeps sending back. So the rest ink is the
 * palette's own measured quiet rung, `--muted-foreground`: by day a grayish
 * tone clearly darker than the card it sits on (4.88 canvas / 5.83 card), by
 * night its lifted twin, lighter than the dark card (4.55 popover / 5.70
 * card) — theme-relative by token, never by opacity, so no compositing can
 * drift it warm again. The wake is the full foreground under the pointer or
 * the keyboard; a colour swap, not travel, so nothing here moves either way.
 * Quietness comes from the 2xs size, the corner position and the quiet rung —
 * never from an ink that fails the gate: both rest values are solid and
 * measured past 4.5:1.
 *
 * REST SITS AT 75% OPACITY (founder, note 27, second round: keep the new
 * gray AND fade it back at rest). The quiet rung alone still drew the eye
 * beside a card title, so rest adds opacity-75 and the wake — pointer or
 * keyboard — restores full opacity together with the foreground ink. This
 * knowingly spends the "never by opacity" clause above: the founder chose
 * deeper quiet at rest over the measured rest ink, and the WAKE state is
 * where the fully measured foreground still stands. motion-reduce drops the
 * 150ms colour/opacity ease; the state change itself is instant either way.
 *
 * 44px of touch target on a coarse pointer without disturbing the line it sits
 * on: the padding is negative-margined back out.
 */
export const SeeAll = ({ href, label }: { href: string; label: string }) => (
  <Link
    href={href}
    className="-m-2 rounded-chip p-2 text-2xs font-medium text-muted-foreground opacity-75 underline-offset-4 transition-[color,opacity] duration-150 motion-reduce:transition-none hover:text-foreground hover:opacity-100 focus-visible:text-foreground focus-visible:opacity-100 pointer-coarse:-my-3 pointer-coarse:py-3"
  >
    {label}
  </Link>
)

/** The count that sits where "See All" would, on a card with no single
 *  destination. The same solid neutral muted grey SeeAll now rests in
 *  (note 31) — but with no wake state, because the count is not a control.
 *  Same corner, same weight, each quiet in its own honest way. */
export const CardCount = ({ children }: { children: React.ReactNode }) => (
  <p className="numeric text-2xs text-muted-foreground tabular-nums">{children}</p>
)

/**
 * THE CARD HOVER WASH (founder note 39). `hover:bg-accent` is a SKY-mixed
 * grey, and on the warm light palette a whole card flushing cool grey under
 * the cursor read as an off-brand smear. The wash instead mixes the wool
 * canvas into the card — the card leaning toward the ground it already sits
 * on — so light mode's hover stays in the palette's own warmth. Dark mode
 * keeps its current feel: `--dark-accent` is a coherent lifted slate there,
 * so the `dark:` arm simply preserves it.
 *
 * 60% canvas, one step up from 45% (founder note 39, second round: the wash
 * was still too subtle to read). The ceiling of this dial is the canvas
 * itself — a 100% wash would just BE the ground the card floats on — so 60%
 * is a deep lean toward it that still leaves the card unmistakably a card.
 * Both arms of the pair step together so pointer and keyboard read the same.
 *
 * Two spellings because the widgets need two states (pointer and keyboard);
 * both live here so a card can only diverge by refusing to import them.
 * Runtime tokens (--canvas/--card) on purpose: the mix tracks both palettes.
 */
export const CARD_WASH_HOVER =
  "hover:bg-[color-mix(in_oklab,var(--canvas)_60%,var(--card))] dark:hover:bg-accent"
export const CARD_WASH_FOCUS =
  "focus-visible:bg-[color-mix(in_oklab,var(--canvas)_60%,var(--card))] dark:focus-visible:bg-accent"

/**
 * THE LIST-ROW HOVER — the table pages' row hover, brought to the dashboard's
 * list rows (founder note 20: "the same animated hover the table pages use").
 *
 * app/interaction.css already owns that treatment, but it is keyed on
 * `tbody tr:where(.hover\:bg-accent\/50, …)` — a selector a `<li><a>` row can
 * never match — so this constant is that rule transcribed into utilities, at
 * the same values rather than at similar ones:
 *
 *   background-color → var(--accent)  (the full step, which is what
 *     interaction.css actually paints; the `/50` in the table's markup is only
 *     the opt-in string the amplifying rule looks for)
 *   the start edge  → inset 3px 0 0 var(--brand-ink), the sidebar's own
 *     "you are here" language, and BRAND: --brand-ink is the org chain
 *     (--org-ink / --org-ink-dark), so a re-themed office re-themes this edge.
 *   both            → 150ms ease, spelled as one arbitrary `transition` so the
 *     pair cannot drift apart the way two utilities would.
 *
 * This deliberately spends the light arm of CARD_WASH above (note 39's warm
 * mix): a row here now hovers exactly as a row on /buildings does, which is
 * the point of the note. The wash constants stay as they are for the PILLS and
 * the stat cards — whole surfaces, where note 39's "off-brand smear" reasoning
 * still stands — so only the list rows move.
 *
 * The edge is physical in CSS and logical by variant: `rtl:` re-signs the
 * offset so Arabic gets its edge on the right, exactly as interaction.css's
 * own `[dir="rtl"]` arm does. `motion-safe:` carries the transition, so under
 * reduced motion the state still changes — instantly, with no animation.
 */
export const ROW_HOVER = [
  "motion-safe:[transition:background-color_150ms_ease,box-shadow_150ms_ease]",
  "hover:bg-accent focus-visible:bg-accent",
  "hover:shadow-[inset_3px_0_0_var(--brand-ink)]",
  "focus-visible:shadow-[inset_3px_0_0_var(--brand-ink)]",
  "rtl:hover:shadow-[inset_-3px_0_0_var(--brand-ink)]",
  "rtl:focus-visible:shadow-[inset_-3px_0_0_var(--brand-ink)]",
].join(" ")

/**
 * THE LIST-ROW ZEBRA — the office's "Striped tables" preference (note 16),
 * honoured by the dashboard's list rows (founder note 18/19: "the rows must
 * respect the users table-stripes preference exactly like the real tables do").
 *
 * globals.css owns that stripe, but its rule is
 * `html:not([data-stripes="off"]) tbody tr:nth-child(2n)` — a selector a
 * `<li><a>` row can never match — so, exactly as ROW_HOVER does for the hover,
 * this is the same paint transcribed for a list:
 *
 *   the tint   → color-mix(in oklab, var(--foreground) 4%, transparent), the
 *     literal mix the zebra rule paints. --foreground and not --ink on purpose,
 *     because --foreground flips with the palette and keeps the stripe the same
 *     whisper by day and at night (globals.css's own reasoning, and the reason
 *     the profile page's StripeSample copies this exact string too).
 *   the parity → the CALLER applies it on `index % 2 === 1`, which is
 *     `nth-child(2n)` counted from zero: rows two, four, six and eight, the
 *     same rows a table tints.
 *   the switch → the caller reads readTableStripes(), the same cookie the root
 *     layout stamps `data-stripes` from, so one preference drives both and
 *     turning stripes off in My profile clears these rows with the tables.
 *
 * It sits on the ROW'S OWN BOX (the `<a>` that carries the hover), so the band
 * is exactly congruent with the hover wash — same width, same rounded corners —
 * and the hover always wins on top of it: `hover:bg-accent` carries a
 * pseudo-class and so outranks this plain utility, which is the same "a hovered
 * row must always paint the hover, stripe or no stripe" rule the CSS gets from
 * sitting inside :where().
 */
export const ROW_STRIPE = "bg-[color-mix(in_oklab,var(--foreground)_4%,transparent)]"

/**
 * THE PADDING OF A LIST CARD — the dashboard's answer to "the lists sit
 * tighter to the card edges than the real tables do" (founder, this round).
 *
 * A list-page table and a dashboard list card are the same picture at two
 * scales, so a reader moving between them feels any disagreement about the
 * lane. The table's geometry is set in shared/table-scroller.tsx: the `plane`
 * surface frames its rows with a 12px TRANSPARENT BORDER, and each cell adds
 * its own px-3. So on /payments the row's hover wash starts 12px in from the
 * card edge and the row's TEXT starts at 12 + 12 = 24.
 *
 * These cards were built at p-5 and came out 4px tighter on both counts. The
 * row link bleeds -mx-3 past the list and pads the same 12 back, so:
 *
 *              card pad   wash lane        row text
 *   before     20 (p-5)   20 − 12 =  8     8 + 12 = 20
 *   after      24 (px-6)  24 − 12 = 12     12 + 12 = 24   ← the table, exactly
 *
 * The whole correction is the CARD's horizontal padding: the row link keeps
 * its px-3, because that 12 is the table CELL's own padding and raising it
 * would overshoot the thing we are matching. The header moves with the card
 * and lands at 24 too, which is where a table's header cell text sits.
 *
 * VERTICAL IS DELIBERATELY UNTOUCHED (py-5, the old p-5's own 20). The
 * dashboard is height-locked — it must not scroll at 1440×900 — so the space
 * is spent sideways. Nothing here can grow the page even if it wanted to (the
 * cards are `lg:h-full` in a `lg:flex-1` track), but the list inside would pay
 * for any extra vertical padding in rows, and eight rows is the founder's
 * count. The list actually gains nothing and loses 4px to LIST_FOOT below,
 * which follows the side lane out to 12.
 *
 * One constant rather than two literals so the pair cannot drift, and so
 * LIST_FOOT's arithmetic has something to be the arithmetic OF.
 */
export const LIST_CARD_PAD = "px-6 py-5"

/**
 * THE FOOT OF A LIST CARD (founder, item 8, and the CURVED CLIP this round):
 * the last row's lane, its closing corners, and the curve the SCROLLING list
 * is cut on — so the two list cards cannot answer the note differently.
 *
 * Same complaint as the tables, same fix, arrived at by this card's own
 * arithmetic. The two list cards are px-6 py-5, and their rows bleed -mx-3 to
 * give the hover wash room, so the wash sits 24 − 12 = 12px from the card's
 * side edges — while 20px of bare card was left UNDER the final row. That is
 * the imbalance the founder saw.
 *
 *   -mb-2  drops the list's box by 8, so the lane below the last row is
 *          20 − 8 = 12px: the same 12 the wash keeps at the sides, which is
 *          also the table plane's own lane. It was -mb-3 against the old p-5
 *          card, when both lanes were 8; the CARD moved outward this round
 *          (see the two list cards' own note), so the foot follows it rather
 *          than staying behind at 8. Nothing moves up: the rows are
 *          `lg:flex-1` and simply take an even share of the strip (the same
 *          share-the-strip rule that lets eight rows fill the card), and on a
 *          phone the list is auto-height so the card's own padding closes 8px
 *          nearer. The list is its own scroll container on lg, and its clip
 *          edge lands exactly on the last row's foot, so a scrolled list is cut
 *          on the line the resting one ends on — and, since the radius below,
 *          on the same CURVE rather than on a straight line.
 *
 *   rounded-b-[0.9375rem] IS THAT CURVE, and it sits on the SCROLLER ITSELF
 *          (founder, this round: "last item SHOWING in the table ends in a
 *          sharp edge, i dont like that — i want it to end with a rounded
 *          edge"). On lg the list IS the scroll container, and a scroll
 *          container clips its content at its own padding box; give that box a
 *          bottom radius and the clip line stops being a straight cut and
 *          becomes an arc. Whatever row sits at the scroll boundary is then
 *          geometrically cut on the curve, and so is the final row when the
 *          list is not scrolled.
 *
 *          GEOMETRY, NEVER PAINT. A bottom fade mask lived on this box once
 *          and the founder threw it out: a mask fades everything inside the
 *          box — ink, stripe and the row's own hover wash alike — so hovering
 *          the last visible row made the highlight read as see-through. Any
 *          overlay over that strip, even one mounted on the CARD in the card's
 *          own colour, is that bug by another route. A radius adds nothing on
 *          top of the rows; it only decides where the box ends, so the wash
 *          under the cursor stays the full-strength wash right into the corner.
 *
 *          IT ROUNDS THE WIDENED BOX, WHICH IS THE WASH'S BOX. The list bleeds
 *          -mx-3 and pads the same 12 back, and each row's link bleeds -mx-3
 *          off the list's content edge — so the link's box and this list's
 *          padding box are the SAME box, the 12px lane. The radius therefore
 *          falls exactly where the row's own corners fall instead of shearing
 *          across them, and the bleed itself is untouched: rounding the wide
 *          box is what keeps the wash's corners round, the very thing the
 *          bleed was introduced to protect.
 *
 *          BOTTOM PAIR ONLY. The list continues up into the card, so its top
 *          edge is not an edge at all and must stay square. `rounded-b-*` is
 *          both bottom corners, so — like the row corner below — there is no
 *          RTL arm to owe. Inert below lg, where nothing overflows and the
 *          last row's own corner is what closes the list.
 *
 *   0.9375rem (15px) is the CONCENTRIC corner: the card's 27px radius minus
 *          the 12px lane the row now sits in — the very number the table plane
 *          derives for itself from its 12px transparent border (see
 *          shared/table-scroller.tsx: "27 − 12 = 15 on the plane"), which is
 *          the point: the same lane has to close on the same curve. An inner
 *          corner inside a padded round one has to be the outer radius MINUS
 *          the lane, or it bulges past the curve or reads as a square dropped
 *          into a circle. ONE number, spent twice: the scroller's clip above
 *          and the last row's own fill here, on boxes that coincide, so a
 *          resting list and a scrolled one close on the identical arc. Only
 *          the BOTTOM pair, and on the rows only the last one — every other
 *          corner of every row stays the 8px chip, because only this one meets
 *          the card's edge. Written as two literals rather than one
 *          interpolated constant because Tailwind reads SOURCE TEXT: a class
 *          assembled in a template string is a class that never gets
 *          generated. And a literal at all because --radius-card lives under
 *          `@theme inline` and never reaches the browser; if the card radius
 *          moves, both numbers move with it.
 *
 * The scrollbar is unharmed by the curve. globals.css dresses every scroller
 * in one declaration — an 8px bar on a FULLY TRANSPARENT track — so the corner
 * has no track fill to cut a notch out of; the card's own colour shows through
 * the arc as it does beside the rows. At full scroll the thumb's last couple
 * of pixels are shaved by the same arc, which is the bar following the box it
 * rides in, and it is identical under RTL, where the bar moves to the other
 * side of a symmetric pair of corners.
 */
export const LIST_FOOT = [
  "-mb-2",
  "rounded-b-[0.9375rem]",
  "[&>li:last-child>a]:rounded-b-[0.9375rem]",
  /* NO BAR ON THESE TWO LISTS (founder, this round: "there is a scrollbar on
     the Collections and Maintenance requests in overview page, i dont want
     that"). The list still scrolls — only its bar is hidden.

     THE PAIR IS THE IDIOM, not a belt-and-braces flourish: globals.css says
     out loud that the scrollers which deliberately hide their bar "pair
     [scrollbar-width:none] with [&::-webkit-scrollbar]:hidden, and it is that
     second utility this engine reads". Chromium takes the pseudo-element,
     Firefox takes the standard property, and the `* { scrollbar-width: auto
     !important }` reset a few lines below it in globals.css is exactly why the
     first half cannot be dropped as redundant. The rail and the tab strips
     already wear this same pair, so these lists are joining a convention
     rather than inventing one.

     WHAT PAYS FOR THE AFFORDANCE. The old note here argued the bar WAS the
     honest signal that more lay below, after the founder rejected the fade
     mask that used to say it. That job now belongs to the curve above: a row
     cut on the 15px arc reads as continuing under the edge, where a row cut
     on a straight line read as a row that had simply been sheared. The bar is
     no longer carrying the message on its own, which is what makes hiding it
     a design choice rather than a loss. Keyboard and wheel scrolling are
     untouched, and the rows keep their own focus treatment. */
  "[scrollbar-width:none]",
  "[&::-webkit-scrollbar]:hidden",
].join(" ")
