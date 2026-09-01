/**
 * THE ONE CONTROL SKIN (founder, notes batch 2026-08-23, items 12/15/20/33):
 * every small control in the workspace — select triggers, filter pills, view
 * switchers, sort buttons, segmented options, pagination, page-size, header
 * action buttons — wears the SAME dress the dashboard's "Last 12 months" and
 * "All buildings" menus wear: a white h-11 pill, no border, quiet text, calm
 * radius. The founder kept catching one-off inventions page by page; this
 * module is the single place the dress is defined, so a control can only look
 * different by refusing to import it.
 *
 * ── THE RADIUS VOCABULARY (founder, note 19: "why are some buttons round and
 *    some not?") ─────────────────────────────────────────────────────────────
 *
 * Four rungs, and every corner in the workspace is one of them. The rule is
 * about WHAT A THING IS, not about how big it is, which is why it can be
 * applied without measuring anything:
 *
 *   1. ANYTHING YOU PRESS IS A CAPSULE. Buttons at every size, select and
 *      filter triggers, the search field, segmented options, the view
 *      switcher, pagination and its page-size choices, toggles, chips, the
 *      rail's circular destinations: `rounded-pill` (or `rounded-full` where
 *      the box is already square and the two are the same shape). There is no
 *      such thing as a slightly-rounded control here — that was the drift the
 *      founder was seeing, and one-off bracket radii like `rounded-[1rem]` are
 *      how it happened, so they are not used for controls.
 *   2. A ROW INSIDE A PANEL is `rounded-md` (12). A menu item, a saved-view
 *      row, a highlighted option: it is a band of a list, not a control
 *      standing on a surface, and a capsule there reads as a stray pill.
 *   3. A PANEL OR MENU is `rounded-lg` (20) — see CONTROL_PANEL below.
 *   4. A CARD is `rounded-card` (27) and the canvas is `rounded-canvas` (32).
 *
 * If a new control does not fit rung 1, the question to ask is whether it is
 * really a control.
 */

/** The pill trigger itself — the dashboard filters' exact dress. */
export const CONTROL_TRIGGER =
  /* NO TINT AND NO SHADOW AT REST (founder, note 31, superseding note 35's
     92/8 tonal step): the pill is EXACTLY the card's own fill — plain
     bg-card, full stop — because uniformity with the surface it stands on
     outranks separation from it. Rest rides the runtime --card token, so
     both palettes and every re-branded office track for free. HOVER alone
     may still tint: the 82/18 lean toward the wool canvas stays as the
     pressed-into-the-ground feedback — a color-mix on the runtime
     --card/--canvas tokens (never --color-*), no ring, no shadow. */
  "h-11 w-auto max-w-full rounded-pill border-0 bg-card px-4 text-2xs transition-colors duration-150 hover:bg-[color-mix(in_oklab,var(--card)_82%,var(--canvas))]"

/**
 * The same pill on a page whose cards sit on the canvas. Use TRIGGER inside
 * cards, TRIGGER_ON_CANVAS when the control stands on the page ground.
 *
 * NO LIFT ANY MORE (founder note 16b: "remove all shadows on the table pages —
 * the toolbar buttons, the search field and the table surface itself must be
 * flat"). It carried `shadow-[0_1px_8px_rgb(0_0_0/0.04)]`, and that string was
 * wrong twice over: it was the last raised object left on a page whose table,
 * cards and canvas are all flat, and it was a HARDCODED BLACK — a decorative
 * colour owing nothing to the org tokens, so it stayed the same grey smudge on
 * every branded office and in both palettes. What separates the pill from the
 * ground now is exactly what separates the table plane from it: the runtime
 * --card fill on the warm --canvas, which every office repaints for free.
 *
 * The pill is otherwise identical to CONTROL_TRIGGER; the two names stay apart
 * because the on-canvas one deliberately takes no hover tint (its ground is the
 * page, not a card it must be pressed into).
 */
export const CONTROL_TRIGGER_ON_CANVAS =
  "h-11 w-auto max-w-full rounded-pill border-0 bg-card px-4 text-2xs"

/**
 * The panel every one of those triggers opens: the Select's own popover dress
 * and its fade+zoom entrance (the founder's "same animation as the Last 12
 * months dropdown", batch 1 note). Hand-rolled panels import this instead of
 * re-inventing the entrance.
 *
 * BOTH DIRECTIONS, written here. This string used to open with fade AND zoom
 * but close on a bare fade — `zoom-out-95` was simply absent — so a panel
 * faded without ever shrinking back to the shape it grew from, and against a
 * busy page a bare fade reads as a cut rather than a close. Five surfaces wore
 * this dress WITHOUT also composing `popoverMotionClass` (the chip menus, both
 * language switchers, the calendar, the header search results) and every one of
 * them had that half-exit. The pair belongs on the dress itself: a call site
 * should not have to import a second string to get the close its open implies.
 *
 * `duration-200` is here for the same reason. interaction.css reads
 * `var(--tw-duration, ...)`, so a panel that names no duration fell back to
 * 180ms in and 150ms out while its siblings ran 200 both ways — two panels
 * opening at two speeds is the drift the founder's note names. Surfaces that
 * also compose `popoverMotionClass` already declare 200; tailwind-merge folds
 * the duplicate away.
 */
export const CONTROL_PANEL =
  "rounded-lg border border-border bg-popover text-popover-foreground shadow-md duration-200 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 motion-reduce:animate-none"

/**
 * THE SEGMENTED PAIR AS A PANEL ROW wears one extra restatement of the
 * brand-colour law: the chosen option is `--primary` on a full capsule, said
 * on BOTH elements that can carry the fill — the track's sliding pill (reached
 * as its first span, because ui/segmented renders the pill before the items)
 * and the pressed item's own aria-pressed fallback (what the server paint and
 * a no-JS post show). ui/segmented already says the same thing, so this is a
 * restatement rather than an override, and it is stated HERE rather than in
 * one panel file because more than one surface now needs the identical
 * spelling: the PDF options popover's three rows and the share surfaces'
 * language row. Two copies of a class string in two files is exactly how the
 * founder's "why does this one look different?" starts.
 */
export const CONTROL_SEGMENT_TRACK =
  "[&>span:first-child]:bg-primary [&>span:first-child]:rounded-pill"
export const CONTROL_SEGMENT_ITEM =
  "rounded-pill aria-pressed:bg-primary aria-pressed:text-primary-foreground"
