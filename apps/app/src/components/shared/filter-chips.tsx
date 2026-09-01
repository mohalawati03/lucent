"use client"

import * as React from "react"
import { DropdownMenu, Popover } from "radix-ui"
import { useTranslations } from "next-intl"
import {
  CheckIcon,
  ChevronDownIcon,
  PlusIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react"

import { popoverClampClass } from "@/components/shared/overlay"
import { useSetParam } from "@/components/shared/use-set-param"
import { CONTROL_PANEL } from "@/components/ui/control"
import { cn } from "@/lib/utils"

/**
 * The visible filter row every list wears above its table.
 *
 * Why it exists: the filters were never missing — `ListToolbar` has carried
 * them on nine lists since phase 3 — but they lived behind a quiet outline
 * button, so the office never found them and reported them as absent.
 * Visibility is the whole feature. Each filter is now a CHIP that states its
 * own name while unset ("+ Building") and its own VALUE while set
 * ("Building | Al Manara ×"), so the current view of a list is legible without
 * opening anything.
 *
 * Nothing about the data path changed (§13): a chip only rewrites the query
 * string through `useSetParam` and the server re-fetches. No list is filtered
 * in the browser, and a chip can only ever offer values the page already
 * passed it — which are themselves the RLS-scoped reads that page performed,
 * so a chip cannot widen what its holder may see.
 *
 * The menus are Radix `DropdownMenu`s, not bare <select>s: real keyboard
 * navigation and typeahead, a visible selected check, brand-hued highlight,
 * and correct RTL anchoring through the root `DirectionProvider` (§5).
 */

/** The four fixed semantic tones (§6), for a status chip's coloured dot. */
export type ChipTone = "cleared" | "pending" | "bounced" | "overdue"

export type ChipOption = {
  value: string
  label: string
  /** Draws the semantic dot beside the option and on the chip when chosen. */
  tone?: ChipTone
}

export type ChipSpec =
  | {
      kind?: "select"
      /** The URL param this chip owns. */
      key: string
      /** The chip's name, shown alone as "+ Name" while unset. */
      label: string
      /** Current value from the URL; "" means unset. */
      value: string
      options: ChipOption[]
      /** The "no filter" entry at the top of the menu (default: "All"). */
      allLabel?: string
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
      kind: "search"
      key: string
      label: string
      value: string
      placeholder?: string
    }

/* ── shared chip skin ─────────────────────────────────────────────────────
   A pill, deliberately not a Button: chips are a state display first and a
   control second, and the rounded-full shell is what separates the filter row
   from the action row above it. Height matches Button size="sm" (h-7) so the
   row lines up with the sort control beside it, and takes the same
   pointer-coarse 44px bump on touch. */
const chipShell =
  "inline-flex h-7 shrink-0 items-center rounded-full border transition-colors pointer-coarse:h-11"

const chipIdle =
  "border-dashed border-border text-muted-foreground hover:border-brand-ink/40 hover:text-foreground"

const chipActive = "border-brand-ink/30 bg-brand-wash text-brand-ink"

const chipTrigger =
  "inline-flex h-full cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background pointer-coarse:px-3.5 pointer-coarse:text-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5"

/** The × that clears one chip. Sits inside the shell, after the trigger. */
const chipClear =
  "inline-flex h-full cursor-pointer items-center rounded-e-full pe-2 ps-1 text-brand-ink/70 outline-none transition-colors hover:text-brand-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background pointer-coarse:pe-3"

/* The one popover dress and entrance (components/ui/control) — a chip's menu
   opens exactly like every other small-control panel in the workspace. */
const menuContent = cn(CONTROL_PANEL, "z-50 min-w-[11rem] p-1", popoverClampClass)

const menuItem =
  "relative flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none transition-colors data-[highlighted]:bg-brand-wash data-[highlighted]:text-brand-ink pointer-coarse:py-2.5"

const toneDot: Record<ChipTone, string> = {
  cleared: "bg-cleared",
  pending: "bg-pending",
  bounced: "bg-bounced",
  overdue: "bg-overdue",
}

const Dot = ({ tone }: { tone?: ChipTone }) =>
  tone ? (
    <span
      aria-hidden
      className={cn("size-1.5 shrink-0 rounded-full", toneDot[tone])}
    />
  ) : null

/* ── date presets ─────────────────────────────────────────────────────────
   Built in LOCAL time on purpose: `new Date().toISOString()` would roll a
   Muscat afternoon back to the previous day for anyone west of UTC, and the
   office types these dates off a paper ledger. */
const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`

type DatePreset = { key: string; from: string; to: string }

const datePresets = (): DatePreset[] => {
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
    {
      key: "lastMonth",
      from: isoDate(new Date(y, m - 1, 1)),
      to: isoDate(new Date(y, m, 0)),
    },
    { key: "last30", from: back(29), to: today },
    { key: "last90", from: back(89), to: today },
    { key: "thisYear", from: isoDate(new Date(y, 0, 1)), to: today },
  ]
}

/**
 * False during server render and the hydration pass, true afterwards. Used by
 * the date chip, whose preset names can only be resolved against the READER's
 * today — which the server does not know. Written with useSyncExternalStore
 * rather than a setState-in-effect so there is no cascading render.
 */
const noop = () => () => {}
const useHydrated = () =>
  React.useSyncExternalStore(
    noop,
    () => true,
    () => false
  )

/** True when this chip is narrowing the list right now. */
export const isChipActive = (chip: ChipSpec): boolean =>
  chip.kind === "dateRange"
    ? Boolean(chip.from || chip.to)
    : Boolean(chip.value)

/** Every URL key a chip owns, so "Clear all" clears filters and nothing else. */
const chipKeys = (chip: ChipSpec): string[] =>
  chip.kind === "dateRange" ? [chip.fromKey, chip.toKey] : [chip.key]

/* ── one chip ─────────────────────────────────────────────────────────── */

const SelectChip = ({
  chip,
  set,
}: {
  chip: Extract<ChipSpec, { kind?: "select" }>
  set: (entries: Record<string, string>) => void
}) => {
  const t = useTranslations("property.lists")
  const active = Boolean(chip.value)
  const chosen = chip.options.find((o) => o.value === chip.value)
  // A value in the URL with no matching option (a stale link, or a building
  // this caller may no longer read) still shows as active rather than
  // silently reading "unfiltered" — the list really is narrowed.
  const shownValue = chosen?.label ?? chip.value

  return (
    <div className={cn(chipShell, active ? chipActive : chipIdle)}>
      {/* Non-modal (note 55): the modal default's dismiss layer eats the first
          outside click, so it closed the menu but never reached its target. */}
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger
          className={cn(chipTrigger, active && "rounded-e-none pe-1.5")}
        >
          {active ? (
            <>
              <span className="text-brand-ink/70">{chip.label}</span>
              <Dot tone={chosen?.tone} />
              <span className="max-w-32 truncate">{shownValue}</span>
            </>
          ) : (
            <>
              <PlusIcon aria-hidden />
              {chip.label}
            </>
          )}
          <ChevronDownIcon aria-hidden className="opacity-60" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={6}
            className={menuContent}
          >
            <DropdownMenu.RadioGroup
              value={chip.value}
              onValueChange={(v) => set({ [chip.key]: v })}
            >
              <DropdownMenu.RadioItem value="" className={menuItem}>
                <span className="flex size-3.5 shrink-0 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <CheckIcon className="size-3.5" aria-hidden />
                  </DropdownMenu.ItemIndicator>
                </span>
                {chip.allLabel ?? t("chipAll")}
              </DropdownMenu.RadioItem>
              {chip.options.map((o) => (
                <DropdownMenu.RadioItem
                  key={o.value}
                  value={o.value}
                  className={menuItem}
                >
                  <span className="flex size-3.5 shrink-0 items-center justify-center">
                    <DropdownMenu.ItemIndicator>
                      <CheckIcon className="size-3.5" aria-hidden />
                    </DropdownMenu.ItemIndicator>
                  </span>
                  <Dot tone={o.tone} />
                  {o.label}
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      {active && (
        <button
          type="button"
          className={chipClear}
          onClick={() => set({ [chip.key]: "" })}
          aria-label={t("chipClearOne", { name: chip.label })}
        >
          <XIcon className="size-3" aria-hidden />
        </button>
      )}
    </div>
  )
}

const DateChip = ({
  chip,
  set,
}: {
  chip: Extract<ChipSpec, { kind: "dateRange" }>
  set: (entries: Record<string, string>) => void
}) => {
  const t = useTranslations("property.lists")
  const active = Boolean(chip.from || chip.to)
  // Which preset the current range matches can only be known against "today",
  // and the server's today may not be the reader's. So the chip renders the
  // literal dates during SSR and upgrades to the preset name after mount —
  // never a hydration mismatch, never a wrong month name.
  const mounted = useHydrated()

  const presets = React.useMemo(() => (mounted ? datePresets() : []), [mounted])
  const matched = presets.find(
    (p) => p.from === chip.from && p.to === chip.to
  )

  const literal = chip.from && chip.to ? `${chip.from} → ${chip.to}` : chip.from || chip.to

  return (
    <div className={cn(chipShell, active ? chipActive : chipIdle)}>
      <Popover.Root>
        <Popover.Trigger
          className={cn(chipTrigger, active && "rounded-e-none pe-1.5")}
        >
          {active ? (
            <>
              <span className="text-brand-ink/70">{chip.label}</span>
              <span className="numeric max-w-44 truncate">
                {matched ? t(`datePreset.${matched.key}`) : literal}
              </span>
            </>
          ) : (
            <>
              <PlusIcon aria-hidden />
              {chip.label}
            </>
          )}
          <ChevronDownIcon aria-hidden className="opacity-60" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={6}
            className={cn(menuContent, "w-64 p-2")}
          >
            <div className="flex flex-col gap-0.5">
              {presets.map((p) => {
                const on = p.from === chip.from && p.to === chip.to
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() =>
                      set({ [chip.fromKey]: p.from, [chip.toKey]: p.to })
                    }
                    className={cn(
                      menuItem,
                      "w-full text-start hover:bg-brand-wash hover:text-brand-ink",
                      on && "text-brand-ink"
                    )}
                  >
                    <span className="flex size-3.5 shrink-0 items-center justify-center">
                      {on && <CheckIcon className="size-3.5" aria-hidden />}
                    </span>
                    {t(`datePreset.${p.key}`)}
                  </button>
                )
              })}
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-border pt-2">
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                {t("dateFrom")}
                <input
                  type="date"
                  value={chip.from}
                  onChange={(e) => set({ [chip.fromKey]: e.target.value })}
                  className="h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                {t("dateTo")}
                <input
                  type="date"
                  value={chip.to}
                  onChange={(e) => set({ [chip.toKey]: e.target.value })}
                  className="h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11"
                />
              </label>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {active && (
        <button
          type="button"
          className={chipClear}
          onClick={() => set({ [chip.fromKey]: "", [chip.toKey]: "" })}
          aria-label={t("chipClearOne", { name: chip.label })}
        >
          <XIcon className="size-3" aria-hidden />
        </button>
      )}
    </div>
  )
}

const SearchChip = ({
  chip,
  set,
}: {
  chip: Extract<ChipSpec, { kind: "search" }>
  set: (entries: Record<string, string>) => void
}) => {
  const t = useTranslations("property.lists")
  // Locally controlled so keystrokes render instantly; the URL write trails by
  // the debounce, so typing a receipt number is one navigation, not six.
  const [value, setValue] = React.useState(chip.value)
  const ref = React.useRef<HTMLInputElement>(null)
  const timer = React.useRef<number | null>(null)
  const active = Boolean(chip.value)

  React.useEffect(() => {
    if (document.activeElement !== ref.current) setValue(chip.value)
  }, [chip.value])

  React.useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    []
  )

  const onChange = (next: string) => {
    setValue(next)
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => set({ [chip.key]: next.trim() }), 300)
  }

  return (
    <div
      className={cn(
        chipShell,
        active ? chipActive : "border-border text-muted-foreground",
        "gap-1.5 ps-2.5 focus-within:border-brand-ink/40"
      )}
    >
      <SearchIcon className="size-3.5 shrink-0 opacity-70" aria-hidden />
      <input
        ref={ref}
        type="search"
        value={value}
        aria-label={chip.label}
        placeholder={chip.placeholder ?? chip.label}
        onChange={(e) => onChange(e.target.value)}
        className="h-full w-28 min-w-0 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground focus:w-40 pointer-coarse:text-sm [&::-webkit-search-cancel-button]:hidden"
      />
      {active ? (
        <button
          type="button"
          className={chipClear}
          onClick={() => {
            if (timer.current !== null) window.clearTimeout(timer.current)
            setValue("")
            set({ [chip.key]: "" })
          }}
          aria-label={t("chipClearOne", { name: chip.label })}
        >
          <XIcon className="size-3" aria-hidden />
        </button>
      ) : (
        <span className="pe-2.5" />
      )}
    </div>
  )
}

const Chip = ({
  chip,
  set,
}: {
  chip: ChipSpec
  set: (entries: Record<string, string>) => void
}) => {
  if (chip.kind === "dateRange") return <DateChip chip={chip} set={set} />
  if (chip.kind === "search") return <SearchChip chip={chip} set={set} />
  return <SelectChip chip={chip} set={set} />
}

/* ── the row ──────────────────────────────────────────────────────────── */

export const FilterChipRow = ({
  chips,
  drop = ["after"],
  inlineLimit = 5,
  className,
}: {
  chips: ChipSpec[]
  /** Keys that ride with the old result set (keyset cursor, alert chips). */
  drop?: string[]
  /** How many chips stay inline before the rest fold into "More filters". */
  inlineLimit?: number
  className?: string
}) => {
  const t = useTranslations("property.lists")
  const { setParams } = useSetParam(drop)

  const visible = chips.filter((c, i) => i < inlineLimit || isChipActive(c))
  // An ACTIVE filter is never hidden behind "More filters": the row's whole
  // job is to state what is narrowing the list.
  const overflow = chips.filter((c, i) => i >= inlineLimit && !isChipActive(c))
  const activeCount = chips.filter(isChipActive).length

  const clearAll = () => {
    const entries: Record<string, string> = {}
    for (const c of chips) for (const k of chipKeys(c)) entries[k] = ""
    // Only the chips' own keys — sort, direction and view survive a clear.
    setParams(entries)
  }

  if (chips.length === 0) return null

  return (
    <div
      className={cn(
        // no-print: filters are a screen control; on paper the list is the
        // document and the chip row is noise (§8.16).
        "no-print flex flex-wrap items-center gap-2",
        className
      )}
    >
      {visible.map((chip) => (
        <Chip
          key={chip.kind === "dateRange" ? chip.fromKey : chip.key}
          chip={chip}
          set={setParams}
        />
      ))}

      {overflow.length > 0 && (
        <Popover.Root>
          <Popover.Trigger className={cn(chipShell, chipIdle, chipTrigger)}>
            <SlidersHorizontalIcon aria-hidden />
            {t("moreFilters")}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="start"
              sideOffset={6}
              className={cn(menuContent, "flex w-64 flex-col items-start gap-2 p-3")}
            >
              {overflow.map((chip) => (
                <Chip
                  key={chip.kind === "dateRange" ? chip.fromKey : chip.key}
                  chip={chip}
                  set={setParams}
                />
              ))}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}

      {activeCount > 0 && (
        <button
          type="button"
          onClick={clearAll}
          className={cn(
            chipShell,
            chipTrigger,
            "border-transparent text-muted-foreground hover:text-foreground hover:underline"
          )}
        >
          <XIcon aria-hidden />
          {t("clearAll")}
        </button>
      )}
    </div>
  )
}
