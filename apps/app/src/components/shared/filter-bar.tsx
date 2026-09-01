"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { DropdownMenu, Popover } from "radix-ui"
import { useLocale, useTranslations } from "next-intl"
import {
  ArrowUpDownIcon,
  BookmarkIcon,
  CheckIcon,
  ChevronDownIcon,
  FilterIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"

import { popoverClampClass, popoverMotionClass } from "@/components/shared/overlay"
import { ListViewSwitcher } from "@/components/shared/list-toolbar"
import { useSetParam } from "@/components/shared/use-set-param"
import { Button } from "@/components/ui/button"
import { CONTROL_PANEL, CONTROL_TRIGGER_ON_CANVAS } from "@/components/ui/control"
import { DatePicker } from "@/components/ui/date-picker"
import { inputVariants } from "@/components/ui/input"
import { SearchInput } from "@/components/ui/search-input"
import { SelectMenu } from "@/components/ui/select-menu"
import { Toggle } from "@/components/ui/toggle"
import type { Locale } from "@/i18n/config"
import { cn } from "@/lib/utils"

/**
 * THE FILTER BAR (§7.2) — one control strip every collection page wears.
 *
 * ── the shape, third pass (founder notes batch 2026-08-23, item 27) ─────────
 * The bar has been through three shapes. Phase 3 hid everything behind an
 * outline button and the office reported the filters as missing; phase 6
 * spread every control inline across the row, and the founder's verdict on
 * THAT was a row of selects nobody could tell from form fields. Note 27 names
 * the shape the office actually wants: "filter and sort icons on top right of
 * the table; clicking expands and shows options".
 *
 * So the bar is now three quiet objects at the table's inline-end top — a
 * FUNNEL that opens the filter panel, a SORT glyph that opens the ordering
 * menu, and the table ⇄ cards switch — all wearing THE ONE CONTROL SKIN
 * (ui/control.ts): the same white h-11 pills the dashboard's "Last 12 months"
 * and "All buildings" wear, and both panels open in the CONTROL_PANEL dress
 * with its fade+zoom. Discoverability is not lost with the controls folded
 * away, because what is ACTIVE never folds: every applied filter stays on the
 * row below as a removable chip stating its own value, with the count beside
 * it. The search field alone stays inline — a thing you type into is not an
 * option you pick, and folding it away would cost a keystroke every time.
 *
 * ── the data rule (unchanged, and the reason the rework is safe) ────────────
 * Nothing here filters, sorts or counts anything. Every control rewrites the
 * query string through `useSetParam` — SAME param names as before, so links
 * and bookmarks survive — and the SERVER re-fetches (§7). The bar is handed
 * values already in the URL and options the page already read under the
 * caller's own session, so it can never offer a row its holder may not see.
 *
 * ── saved views are storage-agnostic ────────────────────────────────────────
 * The bar knows how to NAME the current query and how to go back to one; it
 * knows nothing about where a name is kept. The page passes `savedViews` with
 * the list and two callbacks (units wires them to the `saved_views` table);
 * a page with no persistence omits the prop and the control disappears.
 */

/* ── the shapes a page describes its filters in ───────────────────────────── */

export type FilterOption = {
  value: string
  label: string
  /** A quiet trailing note in the menu — a count, a code. */
  hint?: string
}

export type FilterDef =
  | {
      kind?: "select"
      /** The URL param this filter owns. */
      key: string
      /** The control's name in the panel, and the chip's prefix once set. */
      label: string
      /** Current value from the URL; "" means unset. */
      value: string
      options: FilterOption[]
      /** The "no filter" row at the top of the menu (default: "All"). */
      allLabel?: string
      /** Adds a search field over the list, for options that grow with the
       *  data (buildings, owners) rather than with the product. */
      searchable?: boolean
      className?: string
    }
  | {
      kind: "dateRange"
      label: string
      fromKey: string
      toKey: string
      from: string
      to: string
    }
  | {
      kind: "flag"
      /** The URL param, written as `on` when set and removed when cleared. */
      key: string
      label: string
      value: boolean
      /** What the param reads while on (default "1"). */
      on?: string
      /**
       * Extra params to write when this flag is CLEARED. A flag that narrows
       * an existing filter ("vacant over 30 days" narrows "vacant") has to
       * widen back to that filter rather than to everything.
       */
      clearWith?: Record<string, string>
      /**
       * Historical: whether the flag offered a control in the inline bar.
       * Every flag is a switch in the panel now — a panel of options is
       * exactly where "filter as you wish" (note 27) says it belongs — so the
       * field is kept only so existing pages compile unchanged.
       */
      control?: boolean
    }

/**
 * ONE ORDER, NAMED THE WAY A PERSON WOULD SAY IT.
 *
 * A column name and a direction are two halves of a machine's sentence, and the
 * office has to assemble them: "Period" + "Descending" is a puzzle whose answer
 * is "newest first". The founder read the utilities menu and asked "wtf is
 * direction sort?", which is the correct question — nothing on that menu was
 * about anything he wanted. So a choice is the WHOLE order, written out:
 * "Newest first", "Rent: high to low", "Name A to Z".
 *
 * It still writes the same two params the page has always read, so every
 * bookmark and every server predicate is untouched — the only thing that
 * changed is that the reader picks the sentence instead of building it.
 */
export type SortChoice = {
  /** The value this order writes into the sort param. */
  value: string
  dir: "asc" | "desc"
  /** The whole order as one plain phrase. Never a bare field name. */
  label: string
  /**
   * WHICH DIMENSION THIS ORDER SORTS ON — for the menu's eye alone.
   *
   * With whole orders spelled out, a register offers eight to ten of them, and
   * the founder read that list as one wall: "what's the same, such as due date,
   * make together, then a little space, then the similar one". So the menu
   * keeps choices that share a dimension flush against each other and breathes
   * where the dimension changes.
   *
   * Defaults to `value`, because the field IS the dimension: every list already
   * declares its ascending/descending twins adjacently on one field, so the
   * blocks fall out with nothing to restate at the call sites. Name a group
   * only to make two DIFFERENT fields read as one block.
   *
   * Presentation only. This never reaches the URL — the same two params are
   * written exactly as before, so bookmarks, saved views and every server
   * predicate are untouched.
   */
  group?: string
}

export type FilterSort = {
  /**
   * The orders the SERVER actually executes, each as one readable phrase — see
   * SortChoice.
   *
   * REQUIRED (founder item 6). This type used to also accept a list of bare
   * FIELDS paired with a separate direction control; settings ▸ team was the
   * last surface on that shape, and with it converted the branch is gone. A
   * sort menu is one list of whole orders, everywhere, or it is not one.
   */
  choices: SortChoice[]
  value: string
  dir: "asc" | "desc"
  /** URL param carrying the field (default "sort"). */
  param?: string
  /** URL param carrying the direction (default "dir"). */
  dirParam?: string
  /** The page's default field and direction, kept out of the URL. */
  defaultValue?: string
  defaultDir?: "asc" | "desc"
}

export type SavedFilterView = {
  id: string
  name: string
  /** The query string this view restores, without a leading "?". */
  query: string
}

export type SavedViewsConfig = {
  views: SavedFilterView[]
  /** Persist the current query under a name. */
  onSave: (
    name: string,
    query: string
  ) => Promise<{ ok: boolean; id?: string; reason?: "duplicate" }>
  onDelete: (id: string) => Promise<{ ok: boolean }>
}

/* ── helpers over a filter description ───────────────────────────────────── */

const ALL = "__all"

export const isFilterActive = (filter: FilterDef): boolean =>
  filter.kind === "dateRange"
    ? Boolean(filter.from || filter.to)
    : filter.kind === "flag"
      ? filter.value
      : Boolean(filter.value)

const filterKeys = (filter: FilterDef): string[] =>
  filter.kind === "dateRange" ? [filter.fromKey, filter.toKey] : [filter.key]

/** Everything one chip's × writes: its own keys emptied, plus any widening. */
const clearEntries = (filter: FilterDef): Record<string, string> => {
  const entries: Record<string, string> = {}
  for (const key of filterKeys(filter)) entries[key] = ""
  if (filter.kind === "flag" && filter.clearWith) {
    Object.assign(entries, filter.clearWith)
  }
  return entries
}

/* ── date presets ─────────────────────────────────────────────────────────
   Built in LOCAL time on purpose: `new Date().toISOString()` rolls a Muscat
   afternoon back to the previous day for anyone west of UTC, and these dates
   are typed off a paper ledger. */
const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`

const datePresets = (): { key: string; from: string; to: string }[] => {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  const today = isoDate(now)
  const back = (days: number) => {
    const d = new Date(now)
    d.setDate(d.getDate() - days)
    return isoDate(d)
  }
  return [
    { key: "thisMonth", from: isoDate(new Date(y, m, 1)), to: today },
    { key: "lastMonth", from: isoDate(new Date(y, m - 1, 1)), to: isoDate(new Date(y, m, 0)) },
    { key: "last30", from: back(29), to: today },
    { key: "last90", from: back(89), to: today },
    { key: "thisYear", from: isoDate(new Date(y, 0, 1)), to: today },
  ]
}

/**
 * False during server render and the hydration pass, true afterwards. The date
 * presets can only be named against the READER's today, which the server does
 * not know; written with useSyncExternalStore so there is no cascading render.
 */
const noop = () => () => {}
const useHydrated = () =>
  React.useSyncExternalStore(
    noop,
    () => true,
    () => false
  )

/**
 * Figures with the numbering system pinned to `latn`, like every other number
 * in the product (§5): an Arabic office reads Western digits, and a bare ICU
 * `{n}` argument would hand them Arabic-Indic ones. The count is formatted here
 * and interpolated as a STRING, exactly as the pagination bar does it.
 */
const numberFor = (locale: string) =>
  new Intl.NumberFormat(locale === "ar" ? "ar-OM-u-nu-latn" : "en-OM")

/* ── the panel and menu dress ─────────────────────────────────────────────
   CONTROL_PANEL is the Select popover's own surface and its fade+zoom — "the
   same animation as the Last 12 months dropdown". Nothing here re-invents an
   entrance; the clamp keeps a long panel inside the viewport and scrolling
   inside itself.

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

const Indicator = () => (
  <span className="flex size-3.5 shrink-0 items-center justify-center">
    <DropdownMenu.ItemIndicator>
      <CheckIcon className="size-3.5" aria-hidden />
    </DropdownMenu.ItemIndicator>
  </span>
)

/**
 * THE LINE BETWEEN TWO DIMENSIONS in a sort menu (founder, this session — the
 * reverse of the first cut, where the dimensions were separated by a gap).
 *
 * "The line shouldn't expand to full width." `mx-2` holds it 8px inside the
 * menu's own `p-1`, so it begins and ends exactly where a row's label lane
 * does — 12px clear of the panel's edge on either side — and it reads as a
 * rule BETWEEN two rows rather than a band cutting the panel in half. The
 * inset is symmetric, so it is direction-neutral and owes no RTL variant.
 *
 * It carries NO block margin, which is the other half of the note: every
 * option sits the same distance from its neighbour now, and the only height a
 * change of dimension costs is this hairline's own pixel. `bg-hairline` is the
 * runtime token every rule in the app is drawn with — never a painted shade,
 * and never a heavy border.
 *
 * A REAL Radix separator, not an aria-hidden div: Radix keeps separators OUT
 * of the item collection that roving arrow keys, typeahead and single
 * selection walk, so the menu is still ONE RadioGroup of menuitemradio rows in
 * DOM order and the keyboard behaves exactly as it did with the margin.
 */
const SortDivider = () => (
  <DropdownMenu.Separator className="mx-2 h-px bg-hairline" />
)

/* ── the controls the panel hosts ─────────────────────────────────────────── */

/** One dimension in the panel: its name in quiet caps, its control under it. */
const PanelField = ({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) => (
  <div className="flex flex-col gap-1.5">
    <span className="label-caps text-muted-foreground">{label}</span>
    {children}
  </div>
)

const SelectFilter = ({
  filter,
  set,
}: {
  filter: Extract<FilterDef, { kind?: "select" }>
  set: (entries: Record<string, string>) => void
}) => {
  const t = useTranslations("ui.filter")

  return (
    <PanelField label={filter.label}>
      <SelectMenu
        aria-label={filter.label}
        value={filter.value || ALL}
        onValueChange={(next) => set({ [filter.key]: next === ALL ? "" : next })}
        searchable={filter.searchable}
        searchPlaceholder={filter.label}
        options={[
          { value: ALL, label: filter.allLabel ?? t("all") },
          ...filter.options,
        ]}
        /* The one control skin. Its soft lift is gone (note 16b flattened
           CONTROL_TRIGGER_ON_CANVAS), and the lift was the only thing keeping
           this pill from vanishing into the panel's own white — a card-fill
           control standing on a card-fill surface — so it gains the hairline
           instead: --border, the same edge every field on the settings and
           import surfaces wears (ui/input.tsx), and a runtime token rather than
           a painted-on shade. Flat AND legible, which the shadow was not.
           w-full: in a stacked panel the controls rag-right as a column. */
        className={cn(
          CONTROL_TRIGGER_ON_CANVAS,
          "w-full border border-border",
          filter.className
        )}
      />
    </PanelField>
  )
}

/**
 * The date range, laid out flat inside the panel: the five presets as rows and
 * the two typed date fields under them. Flat on purpose — the panel is already
 * the disclosure the funnel opened, and a popover inside a popover to reach
 * "This month" is machinery the office should never have to operate.
 */
const DateRangeFilter = ({
  filter,
  set,
}: {
  filter: Extract<FilterDef, { kind: "dateRange" }>
  set: (entries: Record<string, string>) => void
}) => {
  const t = useTranslations("ui.filter")
  const mounted = useHydrated()
  const presets = React.useMemo(() => (mounted ? datePresets() : []), [mounted])

  return (
    <PanelField label={filter.label}>
      <div className="flex flex-col gap-0.5">
        {presets.map((preset) => {
          const on = preset.from === filter.from && preset.to === filter.to
          return (
            <button
              key={preset.key}
              type="button"
              onClick={() =>
                set({ [filter.fromKey]: preset.from, [filter.toKey]: preset.to })
              }
              className={cn(
                "relative flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm outline-none transition-colors hover:bg-brand-wash hover:text-brand-ink focus-visible:bg-brand-wash focus-visible:text-brand-ink pointer-coarse:min-h-11",
                on && "font-medium text-brand-ink"
              )}
            >
              <span className="flex size-4 shrink-0 items-center justify-center">
                {on && <CheckIcon className="size-4" aria-hidden />}
              </span>
              {t(`datePreset.${preset.key}`)}
            </button>
          )
        })}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-2xs text-muted-foreground">
          {t("dateFrom")}
          <DatePicker
            value={filter.from}
            onValueChange={(value) => set({ [filter.fromKey]: value })}
            aria-label={t("dateFrom")}
            inputSize="sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-2xs text-muted-foreground">
          {t("dateTo")}
          <DatePicker
            value={filter.to}
            onValueChange={(value) => set({ [filter.toKey]: value })}
            aria-label={t("dateTo")}
            inputSize="sm"
          />
        </label>
      </div>
    </PanelField>
  )
}

/**
 * A flag is a SWITCH in the panel. It used to have no control at all unless a
 * page opted in — it arrived from a dashboard queue link and only its chip
 * could remove it — but note 27 asks for every way the server can narrow this
 * list to be offered here, and a boolean's honest control is a switch, not a
 * pretend select. Clearing through the switch honours `clearWith`, exactly as
 * the chip does, so "vacant over 30 days" still widens back to "vacant".
 */
const FlagFilter = ({
  filter,
  set,
}: {
  filter: Extract<FilterDef, { kind: "flag" }>
  set: (entries: Record<string, string>) => void
}) => (
  <div className="flex min-h-11 items-center justify-between gap-3">
    <span className="text-sm">{filter.label}</span>
    <Toggle
      checked={filter.value}
      aria-label={filter.label}
      onCheckedChange={(checked) =>
        set(checked ? { [filter.key]: filter.on ?? "1" } : clearEntries(filter))
      }
    />
  </div>
)

/* ── the funnel ───────────────────────────────────────────────────────────── */

/**
 * The funnel pill and the panel it opens (note 27's "filter icon on top
 * right"). The pill is the workspace's own 44px icon control — Button's
 * secondary variant IS the on-canvas control skin — and the one mark it may
 * carry is the count of applied filters, in plain ink: a filter is a choice,
 * not a problem, so no status hue (§6). The chips row below the bar remains
 * the readout; this is only the door.
 */
const FilterPanel = ({
  filters,
  set,
  activeCount,
  onClearAll,
}: {
  filters: FilterDef[]
  set: (entries: Record<string, string>) => void
  activeCount: number
  onClearAll: () => void
}) => {
  const t = useTranslations("ui.filter")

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
          {activeCount > 0 && (
            /* aria-hidden: the chips row already states each filter in words;
               this disc only keeps the closed funnel honest at a glance.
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
          className={cn(panelSurface, "w-80 p-4")}
        >
          {/* THE PANEL SAYS WHAT IT IS (founder item 6b iii). A funnel opening
              onto four unlabelled selects asks the reader to infer that this
              floating box is the filter set; one quiet word settles it, and it
              is the same word the trigger's own tooltip uses. The fields keep
              their own 16px column so the title costs nothing but its 12px. */}
          <p className="label-caps mb-3 text-muted-foreground">{t("filters")}</p>
          <div className="flex flex-col gap-4">
            {filters.map((filter) =>
              filter.kind === "dateRange" ? (
                <DateRangeFilter key={filter.fromKey} filter={filter} set={set} />
              ) : filter.kind === "flag" ? (
                <FlagFilter key={filter.key} filter={filter} set={set} />
              ) : (
                <SelectFilter key={filter.key} filter={filter} set={set} />
              )
            )}

            {activeCount > 0 && (
              <>
                <div className="ledger-rule" />
                <button
                  type="button"
                  onClick={onClearAll}
                  /* rounded-full: rung 1 of the radius vocabulary (ui/control.ts,
                     founder note 19) — it is a control, so its focus ring is a
                     capsule like every other control's. */
                  className="flex cursor-pointer items-center gap-1.5 self-start rounded-full text-sm text-muted-foreground outline-none transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
                >
                  <XIcon className="size-3.5" aria-hidden />
                  {t("clearAll")}
                </button>
              </>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/* ── the active-filter chip ──────────────────────────────────────────────── */

/**
 * One fact about the current view, and the control that removes it. A chip is
 * never a menu here: it says "Status · Vacant" and it has an ×, which is the
 * whole of its job. The brand wash is the app's decision surface — a filter is
 * something a person chose, not something wrong — so no status hue appears.
 */
const ActiveChip = ({
  name,
  value,
  onRemove,
  removeLabel,
}: {
  name: string
  value?: string
  onRemove: () => void
  removeLabel: string
}) => (
  <span className="inline-flex h-7 max-w-full shrink-0 items-center rounded-full border border-brand-ink/30 bg-brand-wash text-xs text-brand-ink pointer-coarse:h-11 pointer-coarse:text-sm">
    <span className="flex min-w-0 items-center gap-1.5 ps-2.5">
      <span className="text-brand-ink/70">{name}</span>
      {value && <span className="min-w-0 truncate font-medium">{value}</span>}
    </span>
    <button
      type="button"
      onClick={onRemove}
      aria-label={removeLabel}
      title={removeLabel}
      className="inline-flex h-full cursor-pointer items-center rounded-e-full pe-2 ps-1.5 text-brand-ink/70 outline-none transition-colors hover:text-brand-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background pointer-coarse:pe-3"
    >
      <XIcon className="size-3.5" aria-hidden />
    </button>
  </span>
)

/* ── sort ────────────────────────────────────────────────────────────────── */

/**
 * ONE key for one order, so a single radio group can carry both halves of it.
 * A space is a safe joiner: a sort field is a bare identifier the page already
 * validates against a fixed list. The key never reaches the URL anyway — the
 * two params are still written separately, exactly as before.
 */
const choiceKey = (value: string, dir: "asc" | "desc") => `${value} ${dir}`

/**
 * The dimension a choice sorts on: its declared group, or — on every list we
 * have — the field itself. Read only to decide where the menu breathes; see
 * SortChoice.group.
 */
const sortGroup = (choice: SortChoice) => choice.group ?? choice.value

/**
 * The ordering control: the sort glyph at the inline end (note 27's second
 * icon), opening the orders the server actually executes. It stays even where
 * columns sort on click, because the cards view has no header row and a narrow
 * viewport may have shed the column.
 *
 * ── one list, not two (founder item 6b) ──────────────────────────────────────
 * It used to open a field list and, under it, a "Direction" group offering
 * "Ascending" / "Descending" — two controls the reader had to multiply
 * together, and on a list with ONE field the field group disappeared and the
 * whole menu was a bare direction. That is the menu the founder read as "wtf is
 * direction sort?". A page now hands over `choices`: whole orders, each named
 * the way somebody would say it out loud, in ONE group under "Sort by". Picking
 * one writes the field AND the direction in a single navigation, so the server
 * sees exactly the query it always did.
 *
 * There is no second shape any more: the field+direction pair this menu used
 * to fall back to lived for settings ▸ team alone, and that surface now speaks
 * the same grammar as every register.
 */
const SortMenu = ({ sort, drop }: { sort: FilterSort; drop: string[] }) => {
  const t = useTranslations("ui.filter")
  const { setParams } = useSetParam(drop)

  const param = sort.param ?? "sort"
  const dirParam = sort.dirParam ?? "dir"
  const defaultValue = sort.defaultValue ?? sort.choices[0]?.value
  const defaultDir = sort.defaultDir ?? "asc"

  /* Both params in ONE setParams, so one pick is one RSC round trip and the
     two halves of an order can never land on the server separately. A value or
     a direction that IS the page's default is written as "" — i.e. removed —
     so the common view keeps a clean, shareable URL. */
  const setChoice = (key: string) => {
    const choice = sort.choices.find((c) => choiceKey(c.value, c.dir) === key)
    if (!choice) return
    setParams({
      [param]: choice.value === defaultValue ? "" : choice.value,
      [dirParam]: choice.dir === defaultDir ? "" : choice.dir,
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
              /* A LINE, NOT A GAP (founder, this session). The blocks used to
                 BREATHE: the row opening each new dimension carried 8px of
                 nothing above it, and no divider at all. The founder read the
                 uneven rhythm rather than the grouping — "equal spacing
                 between all of the options, and a thin line between the groups
                 instead; the line shouldn't expand to full width". So the
                 extra margin is gone, every row now sits the same distance
                 from its neighbour, and the change of dimension is DRAWN by
                 the inset hairline above it (SortDivider).

                 What was true of the margin is still true of the rule: nothing
                 about the ORDER, the values, the labels or the two URL params
                 moves, and the menu stays one radio group. */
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

/* ── saved views ─────────────────────────────────────────────────────────── */

/**
 * "Overdue in Al Khuwair", in one click, tomorrow morning.
 *
 * A view is the QUERY STRING, named. That is the whole model: applying one is a
 * navigation to `?<query>`, and the view that is "on" is the one whose query the
 * URL currently is — read from the URL rather than remembered, so a filter
 * changed by hand immediately stops claiming to be the saved view.
 */
const viewQueryMatches = (query: string, current: string) => {
  const normalise = (raw: string) => {
    const params = new URLSearchParams(raw)
    // The keyset cursor is a position inside a result set, never part of the
    // view's identity: page 2 of a saved view is still that view.
    params.delete("after")
    params.delete("before")
    const entries = [...params.entries()].filter(([, value]) => value !== "")
    entries.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])))
    return entries.map(([key, value]) => `${key}=${value}`).join("&")
  }
  return normalise(query) === normalise(current)
}

const SavedViewsMenu = ({
  config,
  currentQuery,
  canSave,
}: {
  config: SavedViewsConfig
  currentQuery: string
  canSave: boolean
}) => {
  const t = useTranslations("ui.filter")
  const [open, setOpen] = React.useState(false)
  const [naming, setNaming] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [views, setViews] = React.useState(config.views)
  const pathname = usePathname()

  /* Local state exists only so a save or a delete lands before the server
     refresh does; the SERVER list wins the moment it changes. Compared by the
     ids it contains, not by array identity — the page rebuilds that array on
     every render — and adjusted during render rather than in an effect, which
     is what React prescribes for state derived from props. */
  const signature = config.views.map((view) => view.id).join("|")
  const [lastSignature, setLastSignature] = React.useState(signature)
  if (signature !== lastSignature) {
    setLastSignature(signature)
    setViews(config.views)
  }

  const active = views.find((view) => viewQueryMatches(view.query, currentQuery))

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim()
    if (name === "" || busy) return
    setBusy(true)
    setError(null)
    const result = await config.onSave(name, currentQuery)
    setBusy(false)
    if (!result.ok) {
      setError(result.reason === "duplicate" ? t("duplicateName") : t("saveError"))
      return
    }
    setViews((prev) => [...prev, { id: result.id ?? name, name, query: currentQuery }])
    setNaming(false)
  }

  const remove = async (view: SavedFilterView) => {
    setViews((prev) => prev.filter((item) => item.id !== view.id))
    const result = await config.onDelete(view.id)
    if (!result.ok) {
      setViews((prev) => [...prev, view])
      setError(t("deleteError"))
    }
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) {
          setNaming(false)
          setError(null)
        }
      }}
    >
      <Popover.Trigger asChild>
        {/* The one named pill in the cluster: a saved view's NAME is its whole
            value, so unlike filter and sort this control cannot be a glyph. */}
        <Button type="button" variant="outline" className="font-normal">
          <BookmarkIcon aria-hidden className="opacity-60" />
          <span className={cn("max-w-40 truncate", active && "font-medium text-brand-ink")}>
            {active ? active.name : t("views")}
          </span>
          <ChevronDownIcon aria-hidden className="size-4 opacity-60" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} className={cn(panelSurface, "w-72 p-1")}>
          {views.length === 0 && !naming && (
            <p className="px-2 py-3 text-sm text-muted-foreground">{t("noViews")}</p>
          )}

          <ul>
            {views.map((view) => {
              const on = active?.id === view.id
              return (
                <li key={view.id} className="flex items-center gap-0.5">
                  {/* A real link, so a view is middle-clickable and shareable;
                      applying one replaces the whole query string, cursor
                      included, which is what "go back to this view" means. */}
                  <Link
                    href={view.query ? `${pathname}?${view.query}` : pathname}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "relative flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md py-2 ps-2 pe-2 text-sm outline-none transition-colors hover:bg-brand-wash hover:text-brand-ink focus-visible:bg-brand-wash focus-visible:text-brand-ink pointer-coarse:min-h-11",
                      on && "font-medium text-brand-ink"
                    )}
                  >
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      {on && <CheckIcon className="size-4" aria-hidden />}
                    </span>
                    <span className="min-w-0 truncate">{view.name}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => remove(view)}
                    aria-label={t("deleteView", { name: view.name })}
                    title={t("deleteView", { name: view.name })}
                    /* rounded-full: a square icon button is rung 1 of the
                       radius vocabulary (ui/control.ts, founder note 19), and
                       its hover wash should read as a circle like every other
                       icon control in the workspace. */
                    className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-overdue-surface hover:text-overdue focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11"
                  >
                    <Trash2Icon className="size-4" aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>

          {(views.length > 0 || naming) && canSave && <div className="ledger-rule my-1" />}

          {canSave &&
            (naming ? (
              <form className="flex items-center gap-1 p-1" onSubmit={submit}>
                <input
                  name="name"
                  autoFocus
                  maxLength={80}
                  placeholder={t("namePlaceholder")}
                  className={cn(inputVariants({ inputSize: "sm" }), "min-w-0 flex-1")}
                />
                <Button type="submit" size="icon-sm" variant="ghost" aria-label={t("save")} loading={busy}>
                  <CheckIcon aria-hidden />
                </Button>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("cancel")}
                  onClick={() => setNaming(false)}
                >
                  <XIcon aria-hidden />
                </Button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setNaming(true)}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-start text-sm text-muted-foreground outline-none transition-colors hover:bg-brand-wash hover:text-brand-ink focus-visible:bg-brand-wash focus-visible:text-brand-ink pointer-coarse:min-h-11"
              >
                <PlusIcon className="size-4 shrink-0" aria-hidden />
                {t("saveCurrent")}
              </button>
            ))}

          {error && (
            <p role="alert" className="px-2 py-1.5 text-2xs text-destructive-ink">
              {error}
            </p>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/* ── the bar ─────────────────────────────────────────────────────────────── */

export const FilterBar = ({
  search,
  filters = [],
  sort,
  count,
  savedViews,
  view,
  drop = ["after", "before"],
  className,
}: {
  /** The search field. Debounced by the SearchInput primitive (200ms). */
  search?: { key: string; value: string; label: string; placeholder?: string }
  filters?: FilterDef[]
  sort?: FilterSort
  /** "Showing 24 of 312". `total` is what the current filters match. */
  count?: { shown: number; total?: number }
  savedViews?: SavedViewsConfig
  /** The table ⇄ cards switch, under this list's own stored preference. */
  view?: { listKey: string }
  /** Params that ride with the old result set, dropped on every change. */
  drop?: string[]
  className?: string
}) => {
  const t = useTranslations("ui.filter")
  const locale = useLocale() as Locale
  const nf = numberFor(locale)
  const { setParams } = useSetParam(drop)
  const params = useSearchParams()
  /** The current view's identity: the query string without its page position. */
  const currentQuery = React.useMemo(() => {
    const query = new URLSearchParams(params.toString())
    query.delete("after")
    query.delete("before")
    return query.toString()
  }, [params])

  const activeFilters = filters.filter(isFilterActive)

  const clearAll = () => {
    const entries: Record<string, string> = {}
    for (const filter of filters) Object.assign(entries, clearEntries(filter))
    if (search) entries[search.key] = ""
    // Only what narrows the list: sort, direction and page size survive.
    setParams(entries)
  }

  const chipFor = (filter: FilterDef) => {
    if (filter.kind === "dateRange") {
      const value =
        filter.from && filter.to
          ? `${filter.from} → ${filter.to}`
          : filter.from || filter.to
      return { name: filter.label, value }
    }
    if (filter.kind === "flag") return { name: filter.label, value: undefined }
    // A value with no matching option (a stale link, a building this caller may
    // no longer read) still shows as active: the list really is narrowed.
    const chosen = filter.options.find((option) => option.value === filter.value)
    return { name: filter.label, value: chosen?.label ?? filter.value }
  }

  const searchActive = Boolean(search?.value)
  const anythingActive = activeFilters.length > 0 || searchActive

  return (
    <section
      aria-label={t("region")}
      data-slot="filter-bar"
      /* no-print: filters are a screen control; on paper the list is the
         document and the bar is noise (§8.16). */
      className={cn("no-print flex flex-col gap-3 pb-4", className)}
    >
      <div className="flex flex-wrap items-center gap-2">
        {search && (
          <SearchInput
            value={search.value}
            onValueChange={(next) => setParams({ [search.key]: next.trim() })}
            aria-label={search.label}
            placeholder={search.placeholder ?? search.label}
            /* ONLY the field's own needs here, and NOT the control skin any
               more (founder note 16, third report). CONTROL_TRIGGER_ON_CANVAS
               opens with `h-11 w-auto`, and a caller's className is the last
               word in SearchInput's tailwind-merge — so passing the skin here
               was what pinned the <input> to `width: auto`, i.e. to its ~190px
               intrinsic size, no matter how wide the wrapper below grew. The
               primitive already wears the identical pill (it applies
               CONTROL_TRIGGER itself at this size), so nothing is lost but the
               width clamp. What stays is the two icon lanes (px-4 would eat the
               magnifier's room) and the body text size — a 12px input is under
               the type floor and would invite iOS to zoom the page on focus. */
            className="ps-9 pe-9 text-sm"
            /* VISIBLY SEARCH, first in the row (founder note 38: "I still
               cannot find search", then "dull and short", then note 24 and now
               note 16 for the THIRD time: LONGER, and it must actually open
               under the caret). A pill — magnifier, card surface and all —
               always on the toolbar row itself, never folded into the funnel
               panel.
               THIS ELEMENT CARRIES THE WIDTH: the wrapper <div> SearchInput
               draws (data-slot="search-field"). The input inside is `w-full` of
               it — see the note on the className above for the `w-auto` that
               used to win instead and made all three of these ladders invisible.
               THE LADDER, and why each rung is where it is. Every rung is a
               step past the last report's, because "longer" was asked three
               times and 320/384 was still being read as short:
                 · below sm the field takes the row's whole width — a phone has
                   no room for a resting/expanded pair;
                 · sm rests at 22rem (352), lg at 26rem (416), xl at 30rem
                   (480). The toolbar's other controls are three 44px pills
                   pinned to the inline end by `ms-auto`, so everything between
                   them and the field is empty canvas and the field is what
                   should be spending it;
                 · FOCUS opens a further 6-8rem at every rung — 26rem at sm,
                   28rem at md, 32rem at lg, 36rem at xl — never so far that the
                   trailing pills wrap onto a second line, because a field that
                   grows by moving the page has not opened, it has shoved.
               Every focus rung outranks every resting rung by SPECIFICITY (a
               focus-within utility carries one extra pseudo-class), so
               `sm:focus-within:*` beats `xl:w-[30rem]` without depending on
               stylesheet order, which is the fragile way.
               THE TRANSITION FIRES because the WIDTH ITSELF changes on this
               element (transition-[width] names the property that moves), and
               it is RTL-safe by construction: width is axis-free, and the field
               grows toward the row's inline end in both directions because the
               controls beside it are pushed by a logical `ms-auto`.
               Motion-reduce lands the wide box instantly. focus-within, not
               focus: the clear button inside the field must not collapse it
               while it is being clicked. */
            /* The matching min-w rungs are not decoration: this wrapper is a
               flex item carrying `min-w-0`, so a tight row could otherwise
               SHRINK the field back below its resting width and the founder
               would be looking at a short box again for reasons no class in the
               ladder would explain. With a floor, a row that runs out of space
               wraps the trailing pills instead — the field stays long, which is
               the thing that was asked for three times. */
            wrapperClassName="w-full transition-[width] duration-200 ease-out motion-reduce:transition-none sm:w-[22rem] sm:min-w-[22rem] lg:w-[26rem] lg:min-w-[26rem] xl:w-[30rem] sm:focus-within:w-[26rem] md:focus-within:w-[28rem] lg:focus-within:w-[32rem] xl:focus-within:w-[36rem]"
          />
        )}

        {/* Everything that OPENS sits at the inline end, over the table's own
            corner — "filter and sort icons on top right" (note 27) — and the
            row reads "what is shown" (chips below) then "how it is shown". */}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {savedViews && (
            <SavedViewsMenu
              config={savedViews}
              currentQuery={currentQuery}
              canSave={anythingActive}
            />
          )}

          {filters.length > 0 && (
            <FilterPanel
              filters={filters}
              set={setParams}
              activeCount={activeFilters.length}
              onClearAll={clearAll}
            />
          )}

          {sort && <SortMenu sort={sort} drop={drop} />}

          {view && <ListViewSwitcher listKey={view.listKey} />}
        </div>
      </div>

      {(anythingActive || count) && (
        <div className="flex flex-wrap items-center gap-2">
          {searchActive && search && (
            <ActiveChip
              name={search.label}
              value={search.value}
              onRemove={() => setParams({ [search.key]: "" })}
              removeLabel={t("clearOne", { name: search.label })}
            />
          )}

          {activeFilters.map((filter) => {
            const chip = chipFor(filter)
            return (
              <ActiveChip
                key={filterKeys(filter)[0]}
                name={chip.name}
                value={chip.value}
                onRemove={() => setParams(clearEntries(filter))}
                removeLabel={t("clearOne", { name: chip.name })}
              />
            )
          })}

          {anythingActive && (
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:text-sm"
            >
              <XIcon className="size-3.5" aria-hidden />
              {t("clearAll")}
            </button>
          )}

          {count && (
            <p className="numeric ms-auto text-sm text-muted-foreground">
              {count.total === undefined
                ? t("showingSoFar", { shown: nf.format(count.shown) })
                : t("showing", {
                    shown: nf.format(count.shown),
                    total: nf.format(count.total),
                  })}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
