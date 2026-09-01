"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Command } from "cmdk"
import { Dialog } from "radix-ui"
import {
  BanknoteIcon,
  Building2Icon,
  ClockIcon,
  CornerDownLeftIcon,
  DoorOpenIcon,
  FileTextIcon,
  KeyRoundIcon,
  SearchIcon,
  UsersIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"

import { cn } from "@/lib/utils"
import {
  MIN_QUERY_LENGTH,
  type SearchGroup,
  type SearchKind,
  type SearchResult,
} from "@/lib/search/query"
import { pushRecent, readRecent } from "@/lib/search/recent"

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

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * The Cmd/Ctrl+K palette (§8.11). The dialog shell lives here; the stateful body
 * is a child mounted only while the palette is open, so closing it discards the
 * query and results with no reset effect to write. Radix reads direction from the
 * provider in the root layout, so the whole thing flips under RTL.
 */
export const CommandPalette = ({ open, onOpenChange }: Props) => {
  const t = useTranslations("property.search")

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none" />
        <Dialog.Content
          aria-label={t("label")}
          /* Phone: pinned to the very top with a small inset, so the input sits
             above the soft keyboard and the list gets the height the keyboard
             leaves. sm+: the exact centred palette the laptop already has.
             inset-x-2 is logical (inset-inline) in Tailwind v4, so RTL mirrors. */
          className="fixed inset-x-2 top-2 z-50 overflow-hidden rounded-xl border border-border bg-card shadow-2xl outline-none sm:inset-x-auto sm:start-1/2 sm:top-[12svh] sm:w-[min(40rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:rtl:translate-x-1/2"
        >
          <Dialog.Title className="sr-only">{t("label")}</Dialog.Title>
          <Dialog.Description className="sr-only">{t("hint")}</Dialog.Description>
          <PaletteBody onClose={() => onOpenChange(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/**
 * The searching part. Mounted fresh each time the palette opens, so `recent` is
 * read once on mount and the field always opens empty. Search is server-side
 * (the INVOKER RPC decides what the caller may see), debounced at 200 ms with the
 * in-flight request aborted on the next keystroke (§13); cmdk owns the keyboard
 * (arrows move, Enter opens, Escape closes). Recently viewed shows first (§8.16).
 */
const PaletteBody = ({ onClose }: { onClose: () => void }) => {
  const t = useTranslations("property.search")
  const router = useRouter()

  const [input, setInput] = React.useState("")
  const [groups, setGroups] = React.useState<SearchGroup[]>([])
  const [loading, setLoading] = React.useState(false)
  const [recent] = React.useState<SearchResult[]>(readRecent)

  const trimmed = input.trim()
  const searching = trimmed.length >= MIN_QUERY_LENGTH
  // Groups only ever belong to the current query; when the field drops below the
  // threshold we show recents, so stale results are simply not displayed.
  const results = searching ? groups : []

  // Debounced, cancellable fetch. Every setState happens inside the timer's async
  // callback (never synchronously in the effect body), and the cleanup aborts the
  // previous request the instant a new keystroke arrives, so a result for "moh"
  // can never overwrite one for "moham".
  React.useEffect(() => {
    if (!searching) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        const data = res.ok ? await res.json() : { groups: [] }
        if (controller.signal.aborted) return
        setGroups((data.groups ?? []) as SearchGroup[])
      } catch {
        if (!controller.signal.aborted) setGroups([])
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 200)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [trimmed, searching])

  const go = (item: SearchResult) => {
    pushRecent(item)
    onClose()
    router.push(item.href)
  }

  const renderItem = (item: SearchResult) => {
    const Icon = KIND_ICON[item.kind]
    return (
      <Command.Item
        key={`${item.kind}:${item.id}`}
        value={`${item.kind}:${item.id}`}
        onSelect={() => go(item)}
        className="group/item flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm outline-none aria-selected:bg-accent aria-selected:text-accent-foreground pointer-coarse:min-h-11"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground group-aria-selected/item:bg-card group-aria-selected/item:text-brand-ink">
          <Icon className="size-4" />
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
        <CornerDownLeftIcon
          className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-aria-selected/item:opacity-100 rtl:-scale-x-100"
          aria-hidden
        />
      </Command.Item>
    )
  }

  return (
    <Command shouldFilter={false} loop label={t("label")} className="flex flex-col">
      <div className="flex items-center gap-2.5 border-b border-border px-3">
        <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <Command.Input
          value={input}
          onValueChange={setInput}
          placeholder={t("placeholder")}
          className="h-12 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
        {searching && loading && (
          <span
            role="status"
            aria-label={t("loading")}
            className="size-4 shrink-0 animate-spin rounded-full border-2 border-muted border-t-brand-ink motion-reduce:animate-none"
          />
        )}
      </div>

      <Command.List
        label={t("resultsLabel")}
        className="max-h-[min(24rem,60svh)] overflow-y-auto overscroll-contain p-2"
      >
        {!searching && recent.length > 0 && (
          <Command.Group
            heading={
              <span className="flex items-center gap-1.5 px-2 pb-1 pt-1 text-xs font-medium text-muted-foreground">
                <ClockIcon className="size-3.5" aria-hidden />
                {t("recent")}
              </span>
            }
          >
            {recent.map(renderItem)}
          </Command.Group>
        )}

        {!searching && recent.length === 0 && (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t("hint")}</p>
        )}

        {searching && !loading && results.length === 0 && (
          <Command.Empty className="px-3 py-8 text-center text-sm text-muted-foreground">
            {t("empty")}
          </Command.Empty>
        )}

        {searching &&
          results.map((group) => (
            <Command.Group
              key={group.kind}
              heading={
                <span className="label-caps px-2 pb-1 pt-2 text-muted-foreground">
                  {t(`groups.${group.kind}`)}
                </span>
              }
            >
              {group.items.map(renderItem)}
            </Command.Group>
          ))}
      </Command.List>

      <div className="hidden items-center gap-4 border-t border-border px-3 py-2 text-xs text-muted-foreground md:flex">
        <KeyHint keys="↑ ↓" label={t("kbd.navigate")} />
        <KeyHint keys="↵" label={t("kbd.open")} />
        <KeyHint keys="esc" label={t("kbd.close")} />
      </div>
    </Command>
  )
}

const KeyHint = ({ keys, label }: { keys: string; label: string }) => (
  <span className="flex items-center gap-1.5">
    <kbd className="numeric rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-xs leading-none">
      {keys}
    </kbd>
    {label}
  </span>
)
