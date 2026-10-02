"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Command } from "cmdk"
import {
  BanknoteIcon,
  Building2Icon,
  ClockIcon,
  DoorOpenIcon,
  FileTextIcon,
  KeyRoundIcon,
  SearchIcon,
  UsersIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"

import { CommandPalette } from "@/components/search/command-palette"
import { useOverlayExit } from "@/components/shared/overlay"
import { CONTROL_PANEL } from "@/components/ui/control"
import {
  MIN_QUERY_LENGTH,
  type SearchGroup,
  type SearchKind,
  type SearchResult,
} from "@/lib/search/query"
import { pushRecent, readRecent } from "@/lib/search/recent"
import { cn } from "@/lib/utils"

/**
 * THE SEARCH FIELD — the header pill, now a field in fact and not only in
 * costume (founder, note 5: "when clicking the search bar, extend the search
 * bar so the user writes (on the same page, not popup), then the RESULT will
 * be a popup instead").
 *
 * The old pill was a BUTTON that opened the command palette dialog: honest
 * about being a launcher, but it looked exactly like a field, and a thing that
 * looks like a field and then hands you a modal to type into is answering a
 * click with a contradiction. So the costume became the fact. From sm up the
 * pill holds a real input; focusing it breathes the pill out — the resting
 * 18rem easing to 28rem (32 at lg) over one 250ms width transition — and
 * typing happens right there in the page.
 * Only the RESULTS get a surface of their own: an anchored panel hanging
 * under the field, dressed in CONTROL_PANEL like every other small panel in
 * the workspace, never a modal over the page.
 *
 * Growth is an explicit WIDTH on the field's own box, not a max-width cap.
 * The cap never fired at runtime: the header wraps this field in a
 * shrink-to-fit flex span, which sizes itself from the pill's CONTENT — so
 * the wrapper's 100% width resolved to the same 277px before and after focus
 * and the cap above it was never the constraining edge (measured, note 33).
 * An explicit width is what the span derives its own size from, so widening
 * it is the one change the whole chain must follow. The field sits at the
 * cluster's inline start, so it still extends toward the page's inline start
 * in both scripts with no direction fix; min-w-0 keeps it able to shrink
 * when a cramped header squeezes the row.
 *
 * ── what did NOT change ─────────────────────────────────────────────────────
 *
 * The QUERY path is the palette's, untouched: the same /api/search endpoint in
 * front of the same INVOKER RPC (the caller's RLS decides what comes back),
 * the same MIN_QUERY_LENGTH, the same 200ms debounce with the in-flight
 * request aborted on the next keystroke, the same recents store, the same
 * groups in the same order. cmdk still owns the keyboard — arrows move, Enter
 * opens, Escape dismisses — it simply does it from an inline combobox instead
 * of a dialog, so nothing that was reachable stopped being reachable.
 *
 * ── the phone keeps the dialog ──────────────────────────────────────────────
 *
 * Below sm the header is a phone bar and search is a 44px circle: there is no
 * field to extend, and an inline panel would fight the soft keyboard for the
 * same three hundred visible pixels. The circle still opens the existing
 * CommandPalette, whose phone layout (pinned to the top, list sized to what
 * the keyboard leaves) is already the right shape for that screen. One
 * search, two doors; the shortcuts pick whichever door is actually on screen
 * (offsetParent is null for the display:none one).
 *
 * ── the magnifier's swing ───────────────────────────────────────────────────
 *
 * The founder wants the magnifier to answer focus with the NOTIFICATION
 * BELL's exact gesture (note 33, retiring the translated `search-nudge`):
 * the same `bell-swing` keyframe from globals.css — one decaying rotation,
 * 450ms, run once each time the field takes focus. Rotation has no side to
 * mirror, so RTL reads it identically, and reduced motion stills it twice
 * over: the global kill-switch and the explicit animate-none.
 */

/* These three tables mirror the command palette's own (module-private there):
   the phone dialog and this panel are two doors to one search, and a tenant
   row must look the same through either. If a seventh kind ever lands, the
   SearchKind union makes the compiler flag both files. */
const KIND_ICON: Record<SearchKind, React.ComponentType<{ className?: string }>> = {
  tenant: UsersIcon,
  unit: DoorOpenIcon,
  building: Building2Icon,
  owner: KeyRoundIcon,
  contract: FileTextIcon,
  cheque: BanknoteIcon,
}

/** Labels that are themselves numbers (unit / contract / cheque) get tabular figures. */
const NUMERIC_LABEL: Record<SearchKind, boolean> = {
  tenant: false,
  unit: true,
  building: false,
  owner: false,
  contract: true,
  cheque: true,
}

/** Sublabels that are phone numbers (tenant / owner) are LTR runs and must be
 *  bidi-isolated in the Arabic UI — "+968 7707 5197" otherwise renders reversed
 *  — exactly as the tenants and owners tables isolate their phone columns. The
 *  other kinds carry names, which follow the page direction untouched. */
const LTR_SUBLABEL: Record<SearchKind, boolean> = {
  tenant: true,
  unit: false,
  building: false,
  owner: true,
  contract: false,
  cheque: false,
}

export const HeaderSearch = () => {
  const t = useTranslations("property.search")
  const router = useRouter()

  const [paletteOpen, setPaletteOpen] = React.useState(false)
  const [open, setOpen] = React.useState(false)
  const [input, setInput] = React.useState("")
  const [groups, setGroups] = React.useState<SearchGroup[]>([])
  // The query the groups actually answer. While it trails `trimmed` a fetch is
  // owed or in flight, which is what the spinner and the quiet "Searching" line
  // key on — a plain boolean flips to false during the debounce gap and briefly
  // claims "no matches" for a query nothing has looked at yet.
  const [settledFor, setSettledFor] = React.useState("")
  const [recent, setRecent] = React.useState<SearchResult[]>([])
  const [modKey, setModKey] = React.useState<string | null>(null)

  const inputRef = React.useRef<HTMLInputElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  /* The panel is shown and hidden with the `hidden` attribute rather than
     unmounted, which is what restarts its entrance on every focus — but
     display:none lands the INSTANT `open` goes false, so the exit had nothing
     to paint and the results cut out. Driving `hidden` from the exit hook keeps
     the box displayed for exactly one animation; `open` still drives the state
     attribute, so the same class pair that plays it in plays it out. */
  const exit = useOverlayExit(open)

  const trimmed = input.trim()
  const searching = trimmed.length >= MIN_QUERY_LENGTH
  const pending = searching && settledFor !== trimmed
  // Groups only ever belong to a real query; below the threshold the panel
  // shows recents, so stale results are simply not displayed.
  const results = searching ? groups : []

  React.useEffect(() => {
    // The modifier symbol is a property of the client platform, read once after
    // mount so the server and client first paint agree (both render nothing).
    const detectModKey = () =>
      setModKey(/mac/i.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl")
    detectModKey()

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const inField =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)

      // Both shortcuts summon whichever search door is on screen: the inline
      // field where it exists (its offsetParent is null while display:none
      // hides it below sm), the phone dialog otherwise. ⌘K keeps its old
      // toggle meaning against the field too — focused, it stands down.
      const summon = () => {
        const el = inputRef.current
        if (!el || el.offsetParent === null) return false
        if (document.activeElement === el) {
          el.blur()
        } else {
          el.focus()
          el.select()
        }
        return true
      }

      if ((event.key === "k" || event.key === "K") && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        if (!summon()) setPaletteOpen((prev) => !prev)
        return
      }
      // "/" to search (§8.16), but not while typing into a field — which also
      // keeps it out of the way once the caret is in the search input itself.
      if (event.key === "/" && !event.metaKey && !event.ctrlKey && !inField) {
        event.preventDefault()
        if (!summon()) setPaletteOpen(true)
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  // Debounced, cancellable fetch — the palette's contract verbatim. Every
  // setState happens inside the timer's async callback (never synchronously in
  // the effect body), and the cleanup aborts the previous request the instant a
  // new keystroke arrives, so a result for "moh" can never overwrite one for
  // "moham".
  React.useEffect(() => {
    if (!searching) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        const data = res.ok ? await res.json() : { groups: [] }
        if (controller.signal.aborted) return
        setGroups((data.groups ?? []) as SearchGroup[])
        setSettledFor(trimmed)
      } catch {
        if (!controller.signal.aborted) {
          setGroups([])
          setSettledFor(trimmed)
        }
      }
    }, 200)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [trimmed, searching])

  const go = (item: SearchResult) => {
    pushRecent(item)
    setInput("")
    // Blurring is what closes the panel (the wrapper watches focus leave), so
    // the field is at rest again by the time the destination paints.
    inputRef.current?.blur()
    router.push(item.href)
  }

  const hint = modKey ? `${t("label")} (${modKey}+K)` : t("label")

  const renderItem = (item: SearchResult) => {
    const Icon = KIND_ICON[item.kind]
    return (
      <Command.Item
        key={`${item.kind}:${item.id}`}
        value={`${item.kind}:${item.id}`}
        onSelect={() => go(item)}
        /* One row recipe for every kind: an icon chip naming the kind, a
           primary line, a quiet secondary line, all truncating instead of
           wrapping. cmdk paints hover and keyboard position through the same
           aria-selected, so the pointer and the arrows light one style. */
        className="group/item flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm outline-none aria-selected:bg-accent aria-selected:text-accent-foreground pointer-coarse:min-h-11"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground group-aria-selected/item:bg-card group-aria-selected/item:text-brand-ink">
          <Icon className="size-4" aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn("truncate font-medium", NUMERIC_LABEL[item.kind] && "numeric")}>
            {item.label}
          </span>
          {item.sublabel && (
            <span className="numeric truncate text-xs text-muted-foreground">
              {LTR_SUBLABEL[item.kind] ? (
                <bdi dir="ltr">{item.sublabel}</bdi>
              ) : (
                item.sublabel
              )}
            </span>
          )}
        </span>
      </Command.Item>
    )
  }

  return (
    <>
      {/* THE PHONE DOOR: below sm there is no pill, only the brand circle the
          old design collapsed to — and it still opens the top-pinned dialog,
          which is the right shape against a soft keyboard. */}
      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        aria-label={hint}
        aria-keyshortcuts="Meta+K Control+K"
        title={hint}
        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors duration-150 hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none sm:hidden"
      >
        <SearchIcon className="size-6 shrink-0" aria-hidden />
      </button>

      {/* THE FIELD, sm up. The wrapper owns the breath (an explicit width is
          the thing that moves — see the doc comment: a max-width cap on a
          shrink-to-fit chain never constrained anything) and anchors the
          results panel, so panel and pill share one width story. Focus is
          watched here rather than on the input so a press inside the panel
          below never counts as leaving.

          SIZING (staff layout, tablet pass): the floor is sm:min-w-28
          (112px), down from 40, because this pill is the controls row's
          ONE flexible item — the scope pill and the four circles beside
          it are all shrink-0 — and the layout's 768px width budget
          leaves it 140px when the scope label runs to its max-w-56 cap.
          The old 160px floor was the overflow itself: it is what pushed
          language and theme past the viewport. Default flex-shrink stays
          on (no shrink-0 here, and the layout's wrapper span is
          min-w-0), so the pill gives width back first and takes it back
          the moment the row breathes. */}
      <div
        className="group relative hidden min-w-0 transition-[width] duration-[250ms] ease-out motion-reduce:transition-none sm:block sm:w-72 sm:min-w-28 sm:focus-within:w-[28rem] lg:w-52 xl:w-72 lg:focus-within:w-[32rem]"
        onFocus={() => {
          // Recents are re-read on every arrival, so the panel's "recently
          // viewed" includes whatever the office just navigated to.
          setRecent(readRecent())
          setOpen(true)
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setOpen(false)
          }
        }}
      >
        <Command shouldFilter={false} loop label={t("label")} className="w-full min-w-0">
          {/* The pill: the Figma's field, 56px tall (70 from lg), holding the
              real input and the brand circle at the inline end. The whole
              surface reads as one field, so a press anywhere on it — padding,
              circle — hands focus to the input instead of swallowing it.

              BORDERLESS, like every other header chip (founder, note 33). The
              old dress answered focus with a 2px full-opacity ring — and a
              text input matches :focus-visible on a plain click, so every
              click drew a hard outline around the whole pill and it read as a
              bordered form field, not a chip. The ring is gone; what marks
              focus now is quiet and twofold — the pill breathing wider, and a
              hairline brand-hue ring at a whisper of opacity (the soft shadow
              it used to settle is gone with the shadow sweep), which keeps a
              visible affordance for
              keyboard arrivals without redrawing the outline. */}
          <div
            onMouseDown={(event) => {
              if (event.target !== inputRef.current) {
                event.preventDefault()
                inputRef.current?.focus()
              }
            }}
            className="flex h-14 w-full cursor-text items-center gap-3 rounded-full bg-card ps-5 pe-1.5 transition-shadow duration-[250ms] ease-out focus-within:ring-1 focus-within:ring-ring/30 motion-reduce:transition-none lg:h-[4.375rem] lg:ps-[1.375rem] lg:pe-[0.4375rem]"
          >
            {/* THE HINT IS DRAWN, NOT NATIVE (founder, 2026-10-02: text cut
                mid-word on laptops and iPads). A native placeholder cannot
                change with the room it has, and on a 1024–1279px screen the
                pill is narrower than "Search by name, phone, or number", so it
                was sliced mid-word. The input keeps a blank placeholder only so
                `:placeholder-shown` can tell this overlay when the field is
                empty; the overlay says the full hint from xl up, a short one
                below, and ends on an ellipsis if even that will not fit. */}
            <div className="relative flex min-w-0 flex-1 items-center">
              <Command.Input
                ref={inputRef}
                value={input}
                onValueChange={setInput}
                onKeyDown={(event) => {
                  // Escape stands the field down; the blur is what folds the
                  // panel and lets the pill exhale back to its resting width.
                  if (event.key === "Escape") {
                    event.preventDefault()
                    event.currentTarget.blur()
                  }
                }}
                placeholder=" "
                aria-label={hint}
                aria-keyshortcuts="Meta+K Control+K"
                title={hint}
                className="peer min-w-0 flex-1 bg-transparent text-base text-foreground outline-none"
              />
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 hidden items-center text-base text-muted-foreground peer-placeholder-shown:flex"
              >
                <span className="truncate xl:hidden">{t("placeholderShort")}</span>
                <span className="truncate max-xl:hidden">{t("placeholder")}</span>
              </span>
            </div>
            {pending && (
              <span
                role="status"
                aria-label={t("loading")}
                className="size-4 shrink-0 animate-spin rounded-full border-2 border-muted border-t-brand-ink motion-reduce:animate-none"
              />
            )}
            {/* THE SEARCH CIRCLE is the BRAND (`bg-primary`), which is the
                founder's own hierarchy applied literally: Deep Blue is brand
                and action, and the one filled mark in the field is the action.
                It is the same value the rail and the primary button wear, it
                recolours with the office, and both states arrive measured from
                contrast.ts — the fill clears 3:1 on the page and the glyph
                4.5:1 on the fill, at rest and under the pointer alike. The
                magnifier answers focus with the bell's own swing — the same
                bell-swing keyframe (globals.css) at the same 450ms, per
                note 33. */}
            <span
              aria-hidden
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors duration-150 group-hover:bg-primary-hover motion-reduce:transition-none lg:size-14"
            >
              <SearchIcon className="size-6 shrink-0 group-focus-within:animate-[bell-swing_450ms_ease-in-out] motion-reduce:animate-none" />
            </span>
          </div>

          {/* THE RESULTS PANEL — the popup the founder asked to keep, worn as
              the workspace's one panel dress (CONTROL_PANEL) rather than a
              modal. Anchored to the pill's end edge and matching its width, it
              grows toward the page (min-width guard included) instead of off
              the viewport when the header is cramped. It stays mounted and
              toggles `hidden`, because display:none → shown restarts the
              CSS entrance, so the fade+zoom plays on every focus for free. */}
          <div
            data-state={exit.state}
            hidden={!exit.mounted}
            onMouseDown={(event) => {
              // A press inside the panel must not blur the field — except on
              // the list element itself, whose own surface is its scrollbar:
              // cancelling that press would freeze thumb-dragging.
              if (event.target !== listRef.current) event.preventDefault()
            }}
            className={cn(
              CONTROL_PANEL,
              /* 32rem tracks the pill's own focused cap at lg, so the panel
                 never renders narrower than the field it hangs from. */
              "absolute end-0 top-full z-50 mt-2 w-full min-w-[22rem] max-w-[min(32rem,calc(100vw-2rem))] overflow-hidden",
              /* On its way out it is a picture, not a target: a press must
                 reach the page underneath, not a row that is already leaving. */
              exit.closing && "pointer-events-none"
            )}
          >
            <Command.List
              ref={listRef}
              label={t("resultsLabel")}
              className="max-h-[min(24rem,60svh)] overflow-y-auto overscroll-contain p-2"
            >
              {!searching && recent.length > 0 && (
                <Command.Group
                  heading={
                    <span className="flex items-center gap-1.5 px-3 pb-1 pt-2 text-2xs font-medium text-tertiary-foreground">
                      <ClockIcon className="size-3.5" aria-hidden />
                      {t("recent")}
                    </span>
                  }
                >
                  {recent.map(renderItem)}
                </Command.Group>
              )}

              {/* Each empty shape is ONE quiet line: the invitation before
                  anything is typed, the wait while a query is out, the plain
                  no-matches after it comes back. Never an empty white box. */}
              {!searching && recent.length === 0 && (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                  {t("hint")}
                </p>
              )}

              {searching && results.length === 0 && (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                  {pending ? t("loading") : t("empty")}
                </p>
              )}

              {searching &&
                results.map((group) => (
                  <Command.Group
                    key={group.kind}
                    heading={
                      <span className="block px-3 pb-1 pt-2 text-2xs font-medium text-tertiary-foreground">
                        {t(`groups.${group.kind}`)}
                      </span>
                    }
                  >
                    {group.items.map(renderItem)}
                  </Command.Group>
                ))}
            </Command.List>
          </div>
        </Command>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </>
  )
}
