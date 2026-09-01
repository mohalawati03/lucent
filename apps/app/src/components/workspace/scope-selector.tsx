"use client"

import * as React from "react"
import { usePathname, useSearchParams } from "next/navigation"
import {
  Building2Icon,
  CheckIcon,
  ChevronDownIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"

import { popoverMotionClass, useOverlayExit } from "@/components/shared/overlay"
import { useSetParam } from "@/components/shared/use-set-param"
import { inputVariants } from "@/components/ui/input"
import { cn } from "@/lib/utils"

import {
  activateView as activateViewAction,
  deleteView as deleteViewAction,
  renameView as renameViewAction,
  saveView as saveViewAction,
  setScope as persistScope,
  type ScopeInput,
} from "./scope-actions"

/**
 * The workspace scope selector (§4's product switcher, replaced): one control
 * in the staff header that narrows the whole workspace to one building or a
 * saved view, and widens it back to "All properties" in one click. Owner
 * scoping is fully wired underneath but not OFFERED in the panel (note 23,
 * see the comment at the owners section below).
 *
 * It drives the pages through the query params they ALREADY accept (§13
 * server-side filtering: a scope change only rewrites the URL and the page
 * re-fetches) — `building` on the dashboard and the list pages, `owner` on
 * cheques — and it follows the reader across sections by re-applying the
 * active scope when a scope-driven page arrives without the param. A param the
 * page carries explicitly is always respected: the selector fills silence, it
 * never overrules a filter someone set by hand.
 *
 * Persistence is per user (saved_views, 0034) and OPTIMISTIC: the header moves
 * at once, the server action follows, and a persistence failure degrades to
 * "the scope lasts this session" rather than to a broken header — an explicit
 * save/rename/delete is the only thing that reports failure, because there the
 * person asked for an artifact and would otherwise believe it exists.
 *
 * RLS honesty: the lists are read server-side under the caller's own session
 * (scope-control.tsx), so the selector offers exactly the buildings and owners
 * the caller's existing pages already show them, and nothing more.
 */

export type ScopeOption = { id: string; name: string }

export type SavedViewItem = {
  id: string
  name: string
  scopeType: "all" | "building" | "owner" | "custom"
  buildingId: string | null
  ownerId: string | null
}

export type ActiveScope =
  | { kind: "all" }
  | { kind: "building"; buildingId: string }
  | { kind: "owner"; ownerId: string }
  | { kind: "view"; viewId: string }

/** The routes whose pages already read `building` from the query string. */
const BUILDING_PARAM_ROUTES = new Set([
  "/",
  "/units",
  "/utilities",
  "/owners",
  "/tenants",
  "/contracts",
  "/maintenance",
  "/cheques",
  "/payments",
  "/expenses",
])

/** The routes whose pages already read `owner`. Cheques alone, today. */
const OWNER_PARAM_ROUTES = new Set(["/cheques"])

type Editing =
  | { mode: "create"; name: string }
  | { mode: "rename"; id: string; name: string }
  | null

/** The inline name field a view is created or renamed through. */
const NameEditor = ({
  defaultValue,
  placeholder,
  saveLabel,
  cancelLabel,
  onSubmit,
  onCancel,
}: {
  defaultValue: string
  placeholder: string
  saveLabel: string
  cancelLabel: string
  onSubmit: (name: string) => void
  onCancel: () => void
}) => (
  <form
    className="flex items-center gap-1 px-1 py-1"
    onSubmit={(event) => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      onSubmit(String(data.get("name") ?? ""))
    }}
  >
    <input
      name="name"
      defaultValue={defaultValue}
      placeholder={placeholder}
      maxLength={80}
      autoFocus
      className={cn(inputVariants(), "min-w-0 flex-1")}
    />
    <button
      type="submit"
      aria-label={saveLabel}
      title={saveLabel}
      className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-brand-wash hover:text-brand-ink pointer-coarse:size-11"
    >
      <CheckIcon className="size-4" aria-hidden />
    </button>
    <button
      type="button"
      onClick={onCancel}
      aria-label={cancelLabel}
      title={cancelLabel}
      className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground pointer-coarse:size-11"
    >
      <XIcon className="size-4" aria-hidden />
    </button>
  </form>
)

export const ScopeSelector = ({
  buildings,
  owners,
  views: initialViews,
  initialScope,
}: {
  buildings: ScopeOption[]
  owners: ScopeOption[]
  views: SavedViewItem[]
  initialScope: ActiveScope
}) => {
  const t = useTranslations("scope")
  const pathname = usePathname()
  // A scope change resets the keyset cursor riding on the old result set,
  // exactly as the filter bars do (filter-chips defaults to the same drop).
  const { setParams } = useSetParam(["after"])

  const [open, setOpen] = React.useState(false)
  /* THE PANEL GETS ITS EXIT BACK. It was a bare `{open && <div/>}` wearing
     entrance-only classes, so the scope panel grew open and then was cut. The
     hook keeps the SAME node mounted for one full exit and stamps the live
     `data-state`, so one class string plays both directions. */
  const exit = useOverlayExit(open)
  const [scope, setScope] = React.useState<ActiveScope>(initialScope)
  const [views, setViews] = React.useState<SavedViewItem[]>(initialViews)
  const [editing, setEditing] = React.useState<Editing>(null)
  const [, startTransition] = React.useTransition()
  const rootRef = React.useRef<HTMLDivElement>(null)
  // Optimistic rows need an id before the server has issued one; a counter in
  // a ref stays pure under the compiler's rules where Date.now() would not.
  const tempSeq = React.useRef(0)

  /** What a scope filters by, with a view resolved to its stored entities. */
  const underlying = React.useCallback(
    (s: ActiveScope, list: SavedViewItem[]): { buildingId: string | null; ownerId: string | null } => {
      if (s.kind === "building") return { buildingId: s.buildingId, ownerId: null }
      if (s.kind === "owner") return { buildingId: null, ownerId: s.ownerId }
      if (s.kind === "view") {
        const view = list.find((v) => v.id === s.viewId)
        return { buildingId: view?.buildingId ?? null, ownerId: view?.ownerId ?? null }
      }
      return { buildingId: null, ownerId: null }
    },
    []
  )

  const label = (() => {
    if (scope.kind === "building") {
      return buildings.find((b) => b.id === scope.buildingId)?.name ?? t("allProperties")
    }
    if (scope.kind === "owner") {
      return owners.find((o) => o.id === scope.ownerId)?.name ?? t("allProperties")
    }
    if (scope.kind === "view") {
      return views.find((v) => v.id === scope.viewId)?.name ?? t("allProperties")
    }
    return t("allProperties")
  })()

  const scoped = scope.kind !== "all"

  // The trigger is a factual claim about what is on screen, and it must not
  // lie: "applied" means the current URL actually carries the scope's value.
  // A filter cleared on the page, or a page the scope cannot drive at all,
  // renders the trigger hollow (dashed) instead of washed — so a manager can
  // never read whole-portfolio figures under a pill naming one building.
  // Choosing the scope again from the panel re-applies it to the page.
  const searchParams = useSearchParams()
  const applied = (() => {
    if (scope.kind === "all") return true
    const { buildingId, ownerId } = underlying(scope, views)
    if (buildingId) {
      return (
        BUILDING_PARAM_ROUTES.has(pathname) && searchParams.get("building") === buildingId
      )
    }
    if (ownerId) {
      return OWNER_PARAM_ROUTES.has(pathname) && searchParams.get("owner") === ownerId
    }
    return true
  })()

  // Close on outside click and on Escape, the notification centre's grammar.
  React.useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
        setEditing(null)
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false)
        setEditing(null)
      }
    }
    window.addEventListener("pointerdown", onPointer)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("pointerdown", onPointer)
      window.removeEventListener("keydown", onKey)
    }
  }, [open])

  /** Rewrite the CURRENT page's params for a just-chosen scope. */
  const applyToUrl = (next: ActiveScope, list: SavedViewItem[]) => {
    const { buildingId, ownerId } = underlying(next, list)
    const entries: Record<string, string> = {}
    if (BUILDING_PARAM_ROUTES.has(pathname)) entries.building = buildingId ?? ""
    if (OWNER_PARAM_ROUTES.has(pathname)) entries.owner = ownerId ?? ""
    if (Object.keys(entries).length > 0) setParams(entries)
  }

  // The scope FOLLOWS the reader across sections: when navigation lands on a
  // scope-driven page whose URL does not carry the param, the active scope
  // fills it in. Only ever when ABSENT — a param already in the URL (a link
  // into a specific building, a hand-set filter) is somebody's explicit
  // choice, and clearing a filter on the page is respected until the next
  // navigation. Keyed on pathname alone for exactly that reason.
  const followRef = React.useRef({ scope, views })
  React.useEffect(() => {
    followRef.current = { scope, views }
  })
  React.useEffect(() => {
    const { scope: current, views: list } = followRef.current
    if (current.kind === "all") return
    const { buildingId, ownerId } = underlying(current, list)
    const present = new URLSearchParams(window.location.search)
    const entries: Record<string, string> = {}
    if (buildingId && BUILDING_PARAM_ROUTES.has(pathname) && !present.has("building")) {
      entries.building = buildingId
    }
    if (ownerId && OWNER_PARAM_ROUTES.has(pathname) && !present.has("owner")) {
      entries.owner = ownerId
    }
    if (Object.keys(entries).length > 0) setParams(entries)
    // setParams and underlying are stable per render purpose; re-running this
    // effect on their identity (or on scope changes, which applyToUrl already
    // handled) would re-inject a param the reader just cleared.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  /** Optimistic scope move + quiet persistence (see file comment). */
  const choose = (next: ActiveScope) => {
    setScope(next)
    setOpen(false)
    setEditing(null)
    applyToUrl(next, views)
    startTransition(async () => {
      if (next.kind === "view") {
        await activateViewAction(next.viewId)
        return
      }
      const input: ScopeInput =
        next.kind === "building"
          ? { type: "building", buildingId: next.buildingId }
          : next.kind === "owner"
            ? { type: "owner", ownerId: next.ownerId }
            : { type: "all" }
      await persistScope(input)
    })
  }

  const submitCreate = (name: string) => {
    const trimmed = name.trim()
    const { buildingId, ownerId } = underlying(scope, views)
    if (trimmed === "" || (!buildingId && !ownerId)) return
    const input: ScopeInput = buildingId
      ? { type: "building", buildingId }
      : { type: "owner", ownerId }
    tempSeq.current += 1
    const tempId = `pending-${tempSeq.current}`
    const temp: SavedViewItem = {
      id: tempId,
      name: trimmed,
      scopeType: input.type,
      buildingId: buildingId ?? null,
      ownerId: ownerId ?? null,
    }
    setViews((prev) => [...prev, temp])
    setScope({ kind: "view", viewId: tempId })
    setEditing(null)
    startTransition(async () => {
      const res = await saveViewAction(trimmed, input)
      if (res.ok && res.id) {
        const realId = res.id
        setViews((prev) => prev.map((v) => (v.id === tempId ? { ...v, id: realId } : v)))
        setScope((s) => (s.kind === "view" && s.viewId === tempId ? { kind: "view", viewId: realId } : s))
      } else {
        setViews((prev) => prev.filter((v) => v.id !== tempId))
        // The slice being looked at is unchanged; only the NAME failed to take.
        setScope((s) =>
          s.kind === "view" && s.viewId === tempId
            ? buildingId
              ? { kind: "building", buildingId }
              : { kind: "owner", ownerId: ownerId as string }
            : s
        )
        toast.error(t("saveError"))
      }
    })
  }

  const submitRename = (id: string, name: string) => {
    const trimmed = name.trim()
    const previous = views.find((v) => v.id === id)
    if (trimmed === "" || !previous || previous.name === trimmed) {
      setEditing(null)
      return
    }
    setViews((prev) => prev.map((v) => (v.id === id ? { ...v, name: trimmed } : v)))
    setEditing(null)
    startTransition(async () => {
      const res = await renameViewAction(id, trimmed)
      if (!res.ok) {
        setViews((prev) => prev.map((v) => (v.id === id ? { ...v, name: previous.name } : v)))
        toast.error(t("renameError"))
      }
    })
  }

  const removeView = (view: SavedViewItem) => {
    const wasActive = scope.kind === "view" && scope.viewId === view.id
    setViews((prev) => prev.filter((v) => v.id !== view.id))
    if (wasActive) {
      // Deleting the NAME keeps the person looking at the same slice: the
      // scope survives as the unnamed current-scope row.
      setScope(
        view.buildingId
          ? { kind: "building", buildingId: view.buildingId }
          : view.ownerId
            ? { kind: "owner", ownerId: view.ownerId }
            : { kind: "all" }
      )
    }
    startTransition(async () => {
      const res = await deleteViewAction(view.id)
      if (!res.ok) {
        setViews((prev) => [...prev, view])
        toast.error(t("deleteError"))
        return
      }
      if (wasActive && (view.buildingId || view.ownerId)) {
        await persistScope(
          view.buildingId
            ? { type: "building", buildingId: view.buildingId }
            : { type: "owner", ownerId: view.ownerId }
        )
      }
    })
  }

  const rowClass = (active: boolean) =>
    cn(
      "relative flex w-full cursor-pointer items-center rounded-md py-1.5 ps-2 pe-7 text-start text-sm transition-colors hover:bg-brand-wash hover:text-brand-ink focus-visible:bg-brand-wash focus-visible:text-brand-ink focus-visible:outline-none pointer-coarse:min-h-11",
      active && "font-medium"
    )

  const tick = <CheckIcon className="absolute end-2 size-4 text-brand-ink" aria-hidden />

  const heading = (text: string) => (
    <h3 className="label-caps px-2 pt-2 pb-1 text-muted-foreground">{text}</h3>
  )

  return (
    /* The redesign moved the control back into the HEADER: a 76px rail of icon
       circles cannot hold a named selector, and the header is where the
       workspace states what it is showing. Only its geometry changed — it is a
       white pill beside the search now — and none of its logic, its params or
       its server actions did. */
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t(applied ? "active" : "notApplied", { name: label })}
        title={t(applied ? "active" : "notApplied", { name: label })}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          /* The header's pill vocabulary: white, fully round, 70px tall beside
             the search on a tall screen and stepping down with it. Below sm it
             folds to the glyph alone — the phone header has the drawer toggle,
             the title and three controls already. */
          "flex size-11 shrink-0 items-center justify-center gap-2 rounded-full bg-card text-base text-muted-foreground transition-colors duration-150 hover:bg-brand-wash hover:text-brand-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none",
          // The Figma has one bar height across the header cluster: 70px from lg
          // up, where the design's three-column header exists at all.
          "sm:h-14 sm:w-auto sm:max-w-56 sm:justify-start sm:px-5 lg:h-[4.375rem]",
          // The narrowed state is VISIBLE from across the room: the trigger
          // wears the brand wash and its measured ink while a scope is on —
          // but only while the page's data actually honours it. Diverged, it
          // goes hollow: dashed border, no wash, same ink.
          scoped &&
            (applied
              ? "bg-brand-wash text-brand-ink hover:text-brand-ink"
              : "border border-dashed border-brand-ink/60 text-brand-ink hover:text-brand-ink")
        )}
      >
        <Building2Icon className="size-6 shrink-0" aria-hidden />
        <span className="hidden min-w-0 flex-1 truncate text-start sm:block">
          {label}
        </span>
        <ChevronDownIcon
          className={cn(
            "hidden size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none sm:block",
            open && "rotate-180"
          )}
          aria-hidden
        />
      </button>

      {exit.mounted && (
        <div
          role="dialog"
          aria-label={t("panelTitle")}
          /* "open" on mount fires the entrance; "closed" on the SAME node
             restarts the animation as the exit, which useOverlayExit keeps
             mounted long enough to paint. */
          data-state={exit.state}
          /* Anchored to the trigger's logical start at every width now that the
             trigger lives in the rail: it opens rightward in English and
             leftward in Arabic by construction, and it is never wider than the
             viewport it has to fit inside. The phone's fixed sheet under the top
             bar went with the control that used to be up there. Same plane,
             radius and shadow as the notification centre. */
          className={cn(
            "absolute start-0 top-full z-40 mt-1 w-72 max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl",
            /* The shared both-directions motion, replacing the entrance-only
               `motion-safe:` trio spelled here before: same fade and same 95%
               settle in, and now the closed half as well. */
            popoverMotionClass,
            /* A panel on its way out must not eat the click that reopens the
               trigger under it. */
            exit.closing && "pointer-events-none"
          )}
        >
          <div className="max-h-[min(24rem,70svh)] overflow-y-auto overscroll-contain p-1.5">
            <button
              type="button"
              onClick={() => choose({ kind: "all" })}
              className={rowClass(scope.kind === "all")}
            >
              <span className="min-w-0 flex-1 truncate">{t("allProperties")}</span>
              {scope.kind === "all" && tick}
            </button>

            {buildings.length > 0 && (
              <section>
                {heading(t("buildings"))}
                <ul>
                  {buildings.map((building) => {
                    const active =
                      scope.kind === "building" && scope.buildingId === building.id
                    return (
                      <li key={building.id}>
                        <button
                          type="button"
                          onClick={() =>
                            choose({ kind: "building", buildingId: building.id })
                          }
                          className={rowClass(active)}
                        >
                          <span className="min-w-0 flex-1 truncate">{building.name}</span>
                          {active && tick}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}

            {/* THE OWNERS GROUP IS DELIBERATELY NOT RENDERED (founder, note 23:
                owner-scoping's necessity is in question). Everything beneath it
                is intact — the `owners` prop still arrives, the owner branches
                of ActiveScope, the saved-view actions and the ?owner= URL
                plumbing all still work, and a saved view that names an owner
                still applies — so re-enabling is exactly the buildings section
                above, mapped over `owners` with kind: "owner". */}

            {(views.length > 0 || scoped) && (
              <section>
                {heading(t("views"))}
                <ul>
                  {views.map((view) => {
                    const active = scope.kind === "view" && scope.viewId === view.id
                    if (editing?.mode === "rename" && editing.id === view.id) {
                      return (
                        <li key={view.id}>
                          <NameEditor
                            defaultValue={view.name}
                            placeholder={t("namePlaceholder")}
                            saveLabel={t("save")}
                            cancelLabel={t("cancel")}
                            onSubmit={(name) => submitRename(view.id, name)}
                            onCancel={() => setEditing(null)}
                          />
                        </li>
                      )
                    }
                    return (
                      <li key={view.id} className="group flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => choose({ kind: "view", viewId: view.id })}
                          className={cn(rowClass(active), "flex-1 pe-7")}
                        >
                          <span className="min-w-0 flex-1 truncate">{view.name}</span>
                          {active && tick}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditing({ mode: "rename", id: view.id, name: view.name })
                          }
                          aria-label={t("renameLabel", { name: view.name })}
                          title={t("renameLabel", { name: view.name })}
                          className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-brand-wash hover:text-brand-ink pointer-coarse:size-11"
                        >
                          <PencilIcon className="size-3.5" aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeView(view)}
                          aria-label={t("deleteLabel", { name: view.name })}
                          title={t("deleteLabel", { name: view.name })}
                          className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-overdue-surface hover:text-overdue pointer-coarse:size-11"
                        >
                          <Trash2Icon className="size-3.5" aria-hidden />
                        </button>
                      </li>
                    )
                  })}
                </ul>

                {/* Naming what is being looked at only makes sense while
                    something IS: hidden on "All properties". */}
                {scoped &&
                  scope.kind !== "view" &&
                  (editing?.mode === "create" ? (
                    <NameEditor
                      defaultValue=""
                      placeholder={t("namePlaceholder")}
                      saveLabel={t("save")}
                      cancelLabel={t("cancel")}
                      onSubmit={submitCreate}
                      onCancel={() => setEditing(null)}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditing({ mode: "create", name: "" })}
                      className="flex w-full cursor-pointer items-center gap-1.5 rounded-md py-1.5 ps-2 pe-2 text-start text-sm text-muted-foreground transition-colors hover:bg-brand-wash hover:text-brand-ink pointer-coarse:min-h-11"
                    >
                      <PlusIcon className="size-4 shrink-0" aria-hidden />
                      {t("saveCurrent")}
                    </button>
                  ))}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
