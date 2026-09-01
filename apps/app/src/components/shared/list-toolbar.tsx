"use client"

import * as React from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useTranslations } from "next-intl"
import {
  ArrowUpDownIcon,
  CheckIcon,
  FilterIcon,
  LayoutGridIcon,
  Table2Icon,
} from "lucide-react"
import { DropdownMenu, Popover } from "radix-ui"

import { popoverClampClass, popoverMotionClass } from "@/components/shared/overlay"
import {
  FilterChipRow,
  isChipActive,
  type ChipSpec,
} from "@/components/shared/filter-chips"
/* Type-only, so it is erased at build and the two toolbars do not become a
   runtime cycle (filter-bar already imports ListViewSwitcher from here). One
   definition of "an order" for both, which is the point. */
import type { SortChoice } from "@/components/shared/filter-bar"
import { useListView } from "@/components/shared/use-list-view"
import { Button } from "@/components/ui/button"
import {
  CONTROL_PANEL,
  CONTROL_TRIGGER_ON_CANVAS,
} from "@/components/ui/control"
import { cn } from "@/lib/utils"

/**
 * The one list toolbar every major list mounts (§12), above the table.
 *
 * ── What changed for founder notes 15 and 27, and why ─────────────────────────
 * Phase 6 spread every filter chip inline across this row, because phase 3 had
 * hidden them and the office reported the list as having no filters. Note 27
 * names the shape the office actually wants — "filter and sort icons on top
 * right of the table; clicking expands and shows options" — which is neither:
 * the CONTROLS fold into a funnel-opened panel at the inline end, and what
 * stays inline is only what is ACTIVE, as removable chips that state their own
 * value. Folded is safe now in a way it was not in phase 3, because the funnel
 * is a visible 44px pill in the control skin, not a quiet outline button, and
 * an applied filter never disappears with the panel.
 *
 * The mechanism under all of it is untouched: every control still only
 * rewrites the query string — the SAME param names as always, so links and
 * bookmarks survive — and the server re-fetches (§13), dropping the keyset
 * `after` cursor, which belongs to the previous result set.
 *
 * Nothing here invents query surface. The panel carries the fields each list
 * already filtered on, and the sort offers only the orders the page already
 * executes, so a control cannot show a reader a column their session may not
 * select.
 *
 * A list supplies its filters either as `chips` (descriptors, built here) or
 * as `filters` (its own component, which is itself a chip row and owns its
 * translations) — both land inside the panel. The `data-slot`
 * ="list-filter-panel" hook is the phase-3 one, kept because responsive.css
 * still reshapes whatever filter component the panel hosts into a
 * single-column stack of full-width controls without touching the component.
 */

/* useLayoutEffect measures DOM and has nothing to do on the server; the swap
   silences the SSR pass without changing client behaviour. Restated from
   ui/segmented.tsx (which does not export it) for the view switcher below. */
const useIsoLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

export type ListSort = {
  /**
   * The orders this list executes, each written out as one plain phrase
   * ("Newest first", "Name A to Z") rather than a field name the reader has to
   * multiply by a direction. See SortChoice in shared/filter-bar.tsx — the same
   * shape, because the two toolbars must not disagree about what a sort menu
   * is.
   *
   * REQUIRED (founder item 6). This type used to also accept a list of bare
   * FIELDS paired with a separate direction group; settings ▸ team was the last
   * surface on that shape, and with it converted the branch is gone. A sort
   * menu is one list of whole orders, everywhere, or it is not a sort menu.
   */
  choices: SortChoice[]
  value: string
  dir: "asc" | "desc"
  /** URL param carrying the field (default "sort"). */
  param?: string
  /** URL param carrying the direction (default "dir"). */
  dirParam?: string
  /** Which field is the page default, so the URL stays clean (default: the
   *  first choice's). */
  defaultValue?: string
  /** The page's default direction, so the URL stays clean (default "asc"). */
  defaultDir?: "asc" | "desc"
}

/* THE ONE CONTROL SKIN (ui/control.ts) for both panels this toolbar opens:
   the Select popover's own surface and its fade+zoom, clamped to the
   viewport. No re-invented entrance, no second surface.

   popoverMotionClass lands after it and is why these panels no longer blink
   out: CONTROL_PANEL writes the ENTRANCE in full but its closed half stops at
   `animate-out fade-out-0`, so the exit faded without ever zooming back. That
   one string restates both directions — fade and zoom, open and closed,
   stilled under motion-reduce. Both surfaces here are Radix (Popover.Content,
   DropdownMenu.Content), which already holds a closing node in the tree for as
   long as its animation runs, so the missing classes were the whole bug. */
const panelSurface = cn(
  CONTROL_PANEL,
  popoverClampClass,
  popoverMotionClass,
  "no-print z-50"
)

const menuItem =
  "relative flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none transition-colors data-[highlighted]:bg-brand-wash data-[highlighted]:text-brand-ink pointer-coarse:py-2.5"

const menuLabel = "label-caps px-2 pt-1.5 pb-1 text-muted-foreground"

/** One key for one order, so a single radio group carries both halves of it.
 *  Local twin of the helper in shared/filter-bar.tsx; the key never reaches the
 *  URL, which still receives the two params separately as it always has. */
const choiceKey = (value: string, dir: "asc" | "desc") => `${value} ${dir}`

/** The dimension a choice sorts on — its declared group, or the field itself.
 *  Local twin of the helper in shared/filter-bar.tsx, for the same reason
 *  choiceKey is one: the two toolbars must not disagree about what a sort menu
 *  is, and a runtime import between them would close a cycle. Read only to
 *  decide where the menu breathes; see SortChoice.group. */
const sortGroup = (choice: SortChoice) => choice.group ?? choice.value

const Indicator = () => (
  <span className="flex size-3.5 shrink-0 items-center justify-center">
    <DropdownMenu.ItemIndicator>
      <CheckIcon className="size-3.5" aria-hidden />
    </DropdownMenu.ItemIndicator>
  </span>
)

/**
 * THE LINE BETWEEN TWO DIMENSIONS. Local twin of the divider in
 * shared/filter-bar.tsx, for the same reason `choiceKey` and `sortGroup` are
 * local twins: the two toolbars must not disagree about what a sort menu is,
 * and a runtime import between them would close a cycle.
 *
 * "The line shouldn't expand to full width" (founder, this session): `mx-2`
 * holds it 8px inside the menu's own `p-1`, so it begins and ends exactly
 * where a row's label lane does — 12px clear of the panel's edge on either
 * side — and it reads as a rule BETWEEN two rows rather than a band cutting
 * the panel in half. A symmetric inset is direction-neutral and owes no RTL
 * variant. No block margin: the rows hold one rhythm now, so the only height a
 * change of dimension costs is this hairline's own pixel, drawn in the runtime
 * token every rule in the app uses.
 *
 * A REAL Radix separator, not an aria-hidden div: separators stay OUT of the
 * item collection that roving arrow keys, typeahead and single selection walk,
 * so the menu is still ONE RadioGroup of menuitemradio rows in DOM order.
 */
const SortDivider = () => (
  <DropdownMenu.Separator className="mx-2 h-px bg-hairline" />
)

/**
 * THE VIEW SWITCHER (note 15): table ⇄ cards in the control dress. The track
 * is the same white on-canvas pill every trigger in this row wears — imported,
 * not restated — and the chosen option is a pill of the org PRIMARY with its
 * measured foreground (founder note 49: active fills use the colour chosen in
 * "Primary colour", never black). No recessed grey track, no icy accent; the
 * unchosen option is quiet text that names the other view, and `aria-pressed`
 * says the chosen one to a screen reader, so the state never rides on hue
 * alone.
 *
 * THE FILL SLIDES (note 56), on ui/segmented.tsx's own mechanism: ONE
 * aria-hidden primary pill is measured onto the chosen option and travels between
 * the two over 200ms, instead of each option repainting its fill in place.
 * The buttons keep aria-pressed exactly as before and keep their own ink as
 * the server-paint fallback, surrendering it (via the track's `data-ready`)
 * only once the pill has actually been measured into place, so there is never
 * a frame with no chosen state visible. Motion-reduce lands the pill
 * instantly, as note 56 asks.
 */
export const ListViewSwitcher = ({
  listKey,
  className,
}: {
  /** Stable key for the per-list view preference (e.g. "units"). */
  listKey: string
  className?: string
}) => {
  const t = useTranslations("property.lists")
  const [view, setView] = useListView(listKey)
  const trackRef = React.useRef<HTMLDivElement | null>(null)
  const pillRef = React.useRef<HTMLSpanElement | null>(null)
  /* `ready` flips AFTER the first paint (segmented's pattern): the first
     placement happens pre-paint in the layout effect below, and only then do
     the buttons surrender their fallback fill and the pill gain its
     transition — which is also what keeps the mount from animating in. */
  const [ready, setReady] = React.useState(false)

  useIsoLayoutEffect(() => {
    const track = trackRef.current
    const pill = pillRef.current
    if (!track || !pill) return

    const place = () => {
      const chosen = track.querySelector<HTMLElement>('[aria-pressed="true"]')
      if (!chosen) {
        pill.style.opacity = "0"
        return
      }
      /* PHYSICAL left anchor + PHYSICAL offsetLeft + PHYSICAL translateX, on
         purpose and as one system (segmented's RTL rule): offsetLeft is
         measured from the track's left edge in both directions, so anchoring
         the pill `left-0` and translating by that measurement lands on the
         chosen option under RTL exactly as under LTR — the buttons themselves
         are laid out logically, and the measurement simply follows them.
         Mirroring any one of the three (an `rtl:` variant, a logical
         `start-0`) would break the pair. */
      pill.style.opacity = "1"
      pill.style.width = `${chosen.offsetWidth}px`
      pill.style.transform = `translateX(${chosen.offsetLeft}px)`
    }

    place()
    /* The state lives on the buttons as aria-pressed, so following the
       attribute keeps the pill honest however the choice gets flipped. */
    const moves = new MutationObserver(place)
    moves.observe(track, {
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-pressed"],
    })
    /* Re-measure when the track or a button changes size — a breakpoint, a
       web font arriving late, a label swapping locale. */
    const sizes = new ResizeObserver(place)
    sizes.observe(track)
    for (const item of Array.from(track.children))
      if (item !== pill) sizes.observe(item)
    return () => {
      moves.disconnect()
      sizes.disconnect()
    }
  }, [])

  React.useEffect(() => {
    /* Deferred to a frame callback so the flip genuinely lands after the
       first paint (and stays out of the effect body for the lint rule). */
    const frame = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(frame)
  }, [])

  const options = [
    { value: "table", Icon: Table2Icon, label: t("viewTable") },
    { value: "cards", Icon: LayoutGridIcon, label: t("viewCards") },
  ] as const

  return (
    <div
      ref={trackRef}
      role="group"
      aria-label={t("view")}
      data-ready={ready ? "" : undefined}
      className={cn(
        CONTROL_TRIGGER_ON_CANVAS,
        /* THE INSET, re-measured a third time (founder note 38: "more inset
           space between the buttons and the group edge"): the track is the
           control pill's h-11 = 44px; `p-1.5` now holds a 6px lane on every
           side; the options below are h-8 = 32px, which is exactly
           44 − 6 − 6, so the chosen fill floats CONCENTRIC in the track —
           6px of white above, below, and at either end (the first option's
           offsetLeft IS the 6px padding, and the sliding pill inherits it
           through that measurement). `relative` is the sliding pill's
           positioning context — offsetLeft above is measured against exactly
           this box. */
        "group/viewswitch relative inline-flex shrink-0 items-center gap-1 p-1.5",
        className
      )}
    >
      {/* THE ONE CHOSEN PILL that slides between the two views (note 56).
          Positioned under the buttons (they are `relative`, so they paint
          above it) and inert to the pointer; `inset-y-1.5` is note 38's 6px
          lane — 44px track − 2×6px = the 32px the h-8 buttons stand at, so
          the travelling fill is exactly the static fill's box. Its fill is
          the org PRIMARY token (founder note 49: the active option fill is
          the colour chosen in "Primary colour", never black). 200ms is the
          motion brief's calm band, and motion-reduce swaps the glide for an
          instant landing — the ARIA state waits on neither. */}
      <span
        ref={pillRef}
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-1.5 left-0 rounded-pill bg-primary opacity-0",
          ready &&
            "transition-[transform,width] duration-200 motion-reduce:transition-none"
        )}
      />
      {options.map(({ value, Icon, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => setView(value)}
          className={cn(
            /* `relative` lifts the label above the sliding pill (a positioned
               element paints over an earlier positioned sibling); the colour
               transition matches the pill's 200ms so the label's ink
               crossfades while the fill travels. */
            /* h-8 = the track's 44px minus the p-1.5 lane on each side (note
               38): the button IS the lane's full height, so fill and lane can
               never disagree. */
            "relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-pill px-3.5 text-2xs whitespace-nowrap outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none [&_svg]:size-3.5 [&_svg]:shrink-0 before:absolute before:inset-x-0 before:-inset-y-1.5 before:hidden before:content-[''] pointer-coarse:before:block",
            view === value
              ? /* The static fill stays as the first-paint fallback and steps
                   aside once the measured pill is in place (data-ready). The
                   pair is the org PRIMARY and its measured foreground (note
                   49: the chosen option wears the office's own colour, never
                   black). */
                "bg-primary text-primary-foreground group-data-[ready]/viewswitch:bg-transparent"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Icon aria-hidden />
          <span className="max-sm:sr-only">{label}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * The funnel pill and its panel. The pill is the workspace's 44px icon
 * control — Button's secondary variant IS the on-canvas control skin — and it
 * may carry one mark: the count of applied filters, in plain ink, because a
 * filter is a choice, not a problem (§6). The panel hosts the list's own
 * filter controls; active chips stay OUTSIDE it, on the toolbar row, so
 * closing the panel never hides what is narrowing the list.
 */
const FilterPanelPill = ({
  activeCount,
  children,
}: {
  activeCount?: number
  children: React.ReactNode
}) => {
  const t = useTranslations("property.lists")

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("filters")}
          title={t("filters")}
          className="relative"
        >
          <FilterIcon aria-hidden className="opacity-70" />
          {activeCount !== undefined && activeCount > 0 && (
            /* aria-hidden: the chip row already states each filter in words.
               bg-primary (note 49): an active-state mark wears the org's own
               colour, never the near-black fill — a filter is a choice the
               office made, and the office's colour is what says so. */
            <span
              aria-hidden
              className="numeric absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-2xs leading-none text-primary-foreground"
            >
              {activeCount}
            </span>
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          data-slot="list-filter-panel"
          className={cn(panelSurface, "w-80 p-3")}
        >
          {/* THE PANEL SAYS WHAT IT IS (founder item 6b iii). A <p>, not a
              <div>, on purpose: responsive.css restacks `[data-slot=
              "list-filter-panel"] > div` into a single column of full-width
              controls, and a title is not a control — as a <div> it would be
              handed a grid cell and a 12px gap it does not want. */}
          <p className="label-caps mb-2 px-1 text-muted-foreground">
            {t("filters")}
          </p>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/**
 * The ordering control: the sort glyph (note 27's second icon), opening ONE
 * list of whole orders under "Sort by". There is no "Direction" group and no
 * bare field name: the direction lives inside each phrase, where the office
 * already keeps it ("Recently active first", not "Last seen" × "Descending").
 */
const SortControl = ({ sort }: { sort: ListSort }) => {
  const t = useTranslations("property.lists")
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()

  const replaceParams = (mutate: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(params.toString())
    mutate(next)
    // A sort change re-orders the result set; any keyset cursor is stale.
    next.delete("after")
    router.replace(next.toString() ? `${pathname}?${next}` : pathname)
  }

  /* ONE PICK, BOTH PARAMS, ONE NAVIGATION (founder item 6b). The field and the
     direction are two halves of the same sentence, so they are written inside a
     single replaceParams — never as two navigations the server would answer
     twice. Either half that IS the page's default is deleted rather than
     written, so the ordinary view keeps a clean URL. */
  const setChoice = (key: string) => {
    const choice = sort.choices.find((c) => choiceKey(c.value, c.dir) === key)
    if (!choice) return
    const param = sort.param ?? "sort"
    const dirParam = sort.dirParam ?? "dir"
    const defaultValue = sort.defaultValue ?? sort.choices[0]?.value
    const defaultDir = sort.defaultDir ?? "asc"
    replaceParams((next) => {
      if (choice.value === defaultValue) next.delete(param)
      else next.set(param, choice.value)
      if (choice.dir === defaultDir) next.delete(dirParam)
      else next.set(dirParam, choice.dir)
    })
  }

  return (
    // Non-modal (note 55): the modal default's dismiss layer eats the first
    // outside click, so it closed the menu but never reached its target.
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("sortBy")}
          title={t("sortBy")}
        >
          <ArrowUpDownIcon aria-hidden className="opacity-70" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className={cn(panelSurface, "min-w-[13rem] p-1")}
        >
          <div className={menuLabel}>{t("sortBy")}</div>
          <DropdownMenu.RadioGroup
            value={choiceKey(sort.value, sort.dir)}
            onValueChange={setChoice}
          >
            {sort.choices.map((choice, index) => {
              /* A LINE, NOT A GAP — the register menus' rule, restated here so
                 settings ▸ team groups its orders exactly the way the ten list
                 pages do (founder, this session: "equal spacing between all of
                 the options, and a thin line between the groups instead; the
                 line shouldn't expand to full width"). The 8px margin that
                 opened each new dimension is gone, so the rows hold ONE
                 rhythm, and the inset hairline above (SortDivider) draws the
                 change instead.

                 Nothing about the order, the values, the labels or the two URL
                 params moves, and the menu remains one radio group of
                 menuitemradio rows in DOM order. */
              const previous = index > 0 ? sort.choices[index - 1] : undefined
              const opensGroup = Boolean(
                previous && sortGroup(previous) !== sortGroup(choice)
              )
              return (
                <React.Fragment key={choiceKey(choice.value, choice.dir)}>
                  {opensGroup && <SortDivider />}
                  <DropdownMenu.RadioItem
                    value={choiceKey(choice.value, choice.dir)}
                    className={menuItem}
                  >
                    <Indicator />
                    {choice.label}
                  </DropdownMenu.RadioItem>
                </React.Fragment>
              )
            })}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

export const ListToolbar = ({
  listKey,
  chips,
  drop,
  filters,
  sort,
  viewSwitcher = true,
  className,
}: {
  /** Stable key for the per-list view preference (e.g. "units"). */
  listKey: string
  /** The list's filters as descriptors. Controls open in the panel; the
   *  ACTIVE ones stay inline as chips stating their own value. */
  chips?: ChipSpec[]
  /** Keys that ride with the old result set (default: the keyset cursor). */
  drop?: string[]
  /**
   * The list's own filter component, hosted inside the funnel panel. Being an
   * opaque node, its active state cannot be lifted out onto the row the way
   * `chips` are — a list that wants the inline readout describes itself as
   * descriptors instead.
   */
  filters?: React.ReactNode
  sort?: ListSort
  /**
   * Whether to offer the table ⇄ cards switch. False for a list that ships
   * only a table (utilities): a switch that changes nothing is worse than no
   * switch.
   */
  viewSwitcher?: boolean
  className?: string
}) => {
  const hasFilters = Boolean(filters) || Boolean(chips && chips.length > 0)
  const activeChips = chips?.filter(isChipActive) ?? []

  return (
    <div
      className={cn(
        // no-print: filter/sort/view-switcher are screen controls; on paper
        // (§8.16) the list itself is the document and the toolbar is noise.
        "no-print flex flex-wrap items-center gap-2 pb-3",
        className
      )}
    >
      {/* What is NARROWING the list, always visible: each active chip states
          its own value and carries its own ×. */}
      {activeChips.length > 0 && <FilterChipRow chips={activeChips} drop={drop} />}

      {/* Everything that OPENS sits at the inline end, over the table's own
          corner (note 27): funnel, then sort, then how it is shown. */}
      <div className="ms-auto flex flex-wrap items-center gap-2">
        {hasFilters && (
          <FilterPanelPill
            activeCount={chips ? activeChips.length : undefined}
          >
            {chips && chips.length > 0 && (
              <FilterChipRow chips={chips} drop={drop} />
            )}
            {filters}
          </FilterPanelPill>
        )}

        {sort && <SortControl sort={sort} />}

        {viewSwitcher && <ListViewSwitcher listKey={listKey} />}
      </div>
    </div>
  )
}

/**
 * The two views of one list. Both arrive server-rendered from the SAME row
 * array (so the card view can never widen what the table shows); the inactive
 * one is `hidden` rather than unmounted, which keeps the switch instant and
 * the server HTML intact. The default (and server) view is the table.
 */
export const ListViewPanes = ({
  listKey,
  table,
  cards,
}: {
  listKey: string
  table: React.ReactNode
  cards: React.ReactNode
}) => {
  const [view] = useListView(listKey)
  return (
    <>
      <div hidden={view !== "table"}>{table}</div>
      <div hidden={view !== "cards"}>{cards}</div>
    </>
  )
}
