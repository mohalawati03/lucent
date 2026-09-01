/**
 * THE RAIL'S AND THE HEADER'S MEASUREMENTS, in one place.
 *
 * Every number here is the founder's Figma, de-scaled from the 1087px export by
 * ÷ 0.754861: a 76px column, a white pill at radius 54, 60px circular buttons
 * carrying 24px glyphs, a 56px logo above and 48px circles below; in the header,
 * a 70px search pill holding a 56px near-black circle, and 70px white circles
 * carrying 36px glyphs.
 *
 * ── 1366×768 IS THE SIZE THESE NUMBERS HAVE TO BE RIGHT AT ──────────────────
 *
 * They used to be gated behind `min-height:900px`, which meant the founder's own
 * review size — a 768px-tall laptop — never saw the design: 48px rail buttons
 * instead of 60, a 56px search pill instead of 70, 24px header glyphs instead of
 * 36. The ladders below are keyed on WIDTH now (and one modest height floor for
 * the rail button), so 1366×768 gets the Figma's proportions and only a genuinely
 * small screen steps down.
 *
 * ── the one thing that genuinely does not fit, stated plainly ───────────────
 *
 * FOURTEEN 60px buttons are 840px of pill. A 768px-tall viewport gives the rail
 * 720px, of which the office's mark, the foot cluster and the column's own
 * padding claim 284 — so the pill is 436px and holds seven. Nothing is dropped
 * and nothing is shrunk to fake a fit: the pill SCROLLS, its overflowing edge
 * fades so it never reads as a finished shape (rail-nav.tsx), and the lit button
 * scrolls itself clear of that fade. The arithmetic is in the report.
 *
 * These are plain strings rather than a CSS layer because the rail is half
 * server-rendered (the office's nav, the sign-out form) and half client (the
 * expand toggle, the travelling indicator) and both halves must draw the same
 * circle.
 */

/** The rail column: 76px wide icon-only, 256px with labels. */
/* 84, not 76. The founder read the column as "too narrow": at 76 a 60px
   circle leaves 8px a side, and with the scrollbar gutter that used to sit
   there it read as cramped and off-centre at once. 84 gives the circle 12 a
   side, which is what the reference's proportions actually look like. */
export const RAIL_WIDTH_ICON = "lg:w-21"
export const RAIL_WIDTH_LABELS = "lg:w-64"

/** Block padding on the rail column: 44px, tightened to 20px on a short screen. */
/* 8px on a short laptop, the design's 44 once there is room. The tighter
   floor is what lets all fourteen rows sit in the pill at 768 without a
   scrollbar; nothing above 900px tall is affected. */
export const RAIL_PAD_BLOCK = "py-2 [@media(min-height:820px)]:py-6 [@media(min-height:900px)]:py-11"

/** The gap between the logo, the pill and the foot cluster: 36px → 20px short. */
export const RAIL_GAP = "gap-5 [@media(min-height:900px)]:gap-9"

/** The office's mark at the head of the column: 56px, 48px on a short screen. */
export const RAIL_LOGO = "size-12 [@media(min-height:900px)]:size-14"

/**
 * THE NAV BLOCK's own inline padding: 14px — note 27's equal-edges number —
 * at BOTH rail widths now (founder, note 20). It used to be 8 collapsed and
 * 14 expanded; the RESTING circle stood 14px off the pill's edge either way
 * (8 of padding + 6 of centring slack collapsed), but the switch was keyed on
 * the expand attribute and flipped the instant the toggle was clicked — 200ms
 * before the width transition landed — which is half of why the icons lurched
 * during the collapse. At px-3.5 the collapsed content box is exactly the
 * 56px circle (84 − 2×14), so nothing about the resting design moves, and one
 * CONSTANT padding plus start-justified rows (rail-nav.tsx, the other half of
 * note 20) is what pins the icon column through every frame of the width
 * ride, in both directions.
 *
 * The block itself paints nothing: the rail surface lives on the wrapper in
 * sidebar.tsx (white by day per the founder's notes 12/14, the office's deep
 * field by night), and a second fill here would be a rectangle drawn on a
 * rectangle. This keeps the padding, which was always the part doing the
 * centring.
 */
export const RAIL_PILL_PAD = "px-3.5 py-1 [@media(min-height:900px)]:py-1.5"

/** A button in the foot cluster (expand, sign out, the person): 48px. */
export const RAIL_FOOT_BUTTON = "size-11 shrink-0 [@media(min-height:900px)]:size-12"

/** The gap between the foot's buttons: 20px, 12px on a short screen. */
export const RAIL_FOOT_GAP = "gap-3 [@media(min-height:900px)]:gap-5"

/** The design's glyph, at every step. */
/* 20px on a short laptop, the design's 24 once the column has room. The
   glyph is the row's intrinsic floor, so this is what finally lets all
   fourteen rows sit in the pill at 768 with no scrollbar. */
export const RAIL_GLYPH = "size-5 shrink-0 [@media(min-height:820px)]:size-6"

/**
 * The square a glyph sits in inside a FOOT control. Collapsed it is the button
 * itself, so the glyph is centred in the circle; expanded it becomes the same
 * 60px square the nav's buttons use, so every icon in the labelled rail — the
 * fourteen destinations, the expand toggle, sign out and the person's face —
 * stands in ONE column and the labels beside them start on one line.
 */
export const RAIL_FOOT_GLYPH_BOX =
  "flex w-full shrink-0 items-center justify-center group-data-[expanded]/rail:w-15"

/**
 * The shared interaction skin for every circular control in the rail.
 *
 * ALL OF IT LIVES ON THE RAIL'S OWN TOKENS, which is what lets one skin serve
 * two rails: by day (founder, notes 12/14) the rail is WHITE and the quiet
 * glyph is Stellar's text tone (5.83:1 on the pill); by night the rail is the
 * card's own lifted navy and the quiet tone is that office's measured hue
 * (≥4.5:1 either way). Still 150ms, the fast end of the band the brief allows.
 *
 * NO HOVER FILL LIVES HERE ANY MORE (founder, note 22): the foot rows — the
 * expand toggle, sign out and the person — were washing pale blue under the
 * cursor, and the founder's ruling is that those rows change TONE and nothing
 * else. The wash is gone from the skin rather than overridden per row, because
 * the only controls that were still painting it are exactly the three the note
 * names: every row inside the pill (nav-link, rail-cluster, help-tour's rail
 * row) already opted out and paints its hover on its own circle span instead,
 * so the pill's behaviour is untouched by the removal. What is left is the
 * cursor, a quiet ink-to-foreground lift, and the focus ring — which is what
 * carries focus now that the focus wash is gone too.
 */
export const RAIL_BUTTON_SKIN = [
  // Tailwind v4's preflight stopped supplying cursor:pointer, and a rail row is
  // as much a button as anything in the app.
  "flex cursor-pointer items-center justify-center rounded-full text-rail-muted-foreground",
  "transition-colors duration-150 motion-reduce:transition-none",
  "hover:text-rail-foreground",
  "focus-visible:text-rail-foreground",
  "focus-visible:ring-2 focus-visible:ring-rail-foreground focus-visible:outline-none",
].join(" ")

/**
 * THE LABEL BESIDE A GLYPH, AND WHY THERE ARE TWO OF THEM (founder, note 15:
 * "collapsing must animate like expanding does").
 *
 * Expanding always LOOKED gradual and collapsing always went BOOM, and the
 * asymmetry was never in the timing — it was that the label was switched off
 * with `sr-only`/`hidden` the instant the toggle was clicked. On the way OUT
 * that hides the word in frame 1 while the rail spends 200ms narrowing around
 * the hole; on the way IN the word is switched on immediately and then
 * REVEALED by the widening box, which is the gradual thing everyone was
 * seeing. So the fix is not a second animation: it is to stop switching, keep
 * the label mounted at every width, and let one always-present ruleset —
 * toggled by the rail's own data-expanded attribute, the same construction
 * sidebar-state.tsx uses for the width — carry it both ways. The duration and
 * the easing are the aside's own (200ms, ease-out), so label and column land
 * in the same frame in both directions.
 *
 * Two recipes, because the two places clip differently.
 *
 * INSIDE THE PILL the label is a plain flex item that shrinks to nothing: the
 * collapsed content box IS the 56px circle, so there is exactly no room left
 * for the word, and the nav's own overflow-x-hidden eats whatever is mid-ride.
 * The word is therefore squeezed out by the same width transition that closes
 * the rail and can never paint outside the white pill.
 */
export const RAIL_NAV_LABEL = [
  "min-w-0 flex-1 truncate text-start text-sm",
  /* STAGGERED BOTH WAYS (founder: collapsing still read as a break). The
     word and the rail were fading and squeezing over the same 200ms, so the
     text was still visible while its own box was being crushed. Now the two
     take turns: COLLAPSING the label leaves first and fast (120ms, no delay)
     so the rail narrows over empty space; EXPANDING it waits for the rail to
     finish opening (140ms delay) and then fades in over 200ms. Same grammar
     the foot cluster uses, so the whole sidebar breathes as one. */
  "opacity-0 transition-opacity duration-[120ms] ease-out motion-reduce:transition-none",
  "group-data-[expanded]/rail:opacity-100 group-data-[expanded]/rail:delay-[140ms] group-data-[expanded]/rail:duration-200",
].join(" ")

/**
 * IN THE FOOT CLUSTER there is no pill to clip against and the button is a
 * fixed 44px circle, so a plain flex label would be squashed to zero the
 * moment the attribute flips — BOOM again. This one animates its OWN box
 * instead: a one-column grid riding 0fr↔1fr, the auto-width transition CSS
 * cannot do on width itself, with the inner span clipping the text mid-ride.
 * `shrink-0` while collapsed is what lets the outgoing label keep the width
 * its own transition is spending; expanded it hands shrinking back so a long
 * name still truncates instead of pushing the rail open. The label rides out
 * over the canvas the foot cluster already stands on, so nothing escapes onto
 * a surface it does not belong to.
 */
export const RAIL_FOOT_LABEL = [
  "grid shrink-0 grid-cols-[0fr] opacity-0",
  "transition-[grid-template-columns,opacity] duration-200 ease-out motion-reduce:transition-none",
  "group-data-[expanded]/rail:min-w-0 group-data-[expanded]/rail:shrink",
  "group-data-[expanded]/rail:grid-cols-[1fr] group-data-[expanded]/rail:opacity-100",
].join(" ")

/** The text inside a RAIL_FOOT_LABEL: the half that actually clips. */
export const RAIL_FOOT_LABEL_TEXT = "min-w-0 overflow-hidden truncate text-start text-sm"

/**
 * The header's white circles (create, notifications, the theme toggle): the
 * Figma's 70px from lg up — where the design's own three-column header exists at
 * all — 56px on a tablet and 44px on a phone bar.
 */
export const HEADER_CIRCLE = "size-11 shrink-0 sm:size-14 lg:size-[4.375rem]"

/** The glyph inside one of those circles: the Figma's 36px, 24px below lg. */
export const HEADER_GLYPH = "size-6 shrink-0 lg:size-9"

/* The search pill (70px tall, holding a 56px near-black circle) spells its own
   classes literally in header-search.tsx, and the notification circle does the
   same in header-bell.tsx. Tailwind generates from the source TEXT, so a class
   name a call site assembles out of a constant Tailwind cannot statically read
   is a class name that does not exist. Both files say so where they do it. */
